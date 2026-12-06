import { encodeFunctionData, erc20Abi, parseUnits, type Hex } from 'viem';
import { HttpError, readJson, withErrors } from './http.js';
import { authenticate, privy, requireWallet, walletAuthorization } from './privy.js';

const API = 'https://api.layerswap.io/api/v2';
const STARKNET = 'STARKNET_MAINNET';
const HYPERLIQUID = 'HYPERLIQUID_MAINNET';
const ARBITRUM = 'ARBITRUM_MAINNET';
const ARBITRUM_CAIP2 = 'eip155:42161';

type SendCallsInput = Parameters<ReturnType<ReturnType<ReturnType<typeof privy>['wallets']>['ethereum']>['sendCalls']>[1];

const ROUTES = {
  deposit: { source_network: STARKNET, source_token: 'USDC', destination_network: HYPERLIQUID, destination_token: 'USDC' },
  withdraw: { source_network: ARBITRUM, source_token: 'USDC', destination_network: STARKNET, destination_token: 'USDC' },
} as const;
type Direction = keyof typeof ROUTES;

interface DepositAction {
  type: string;
  to_address: string;
  call_data: string;
  amount_in_base_units: string;
  token: { symbol: string; contract: string; decimals: number };
}

interface CreatedSwap {
  swap: { id: string; status: string; requested_amount: number; source_token: { contract: string; decimals: number } };
  deposit_actions: DepositAction[];
  quote: Record<string, unknown>;
}

async function layerswap<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body) headers.set('Content-Type', 'application/json');
  if (process.env.LAYERSWAP_API_KEY) headers.set('X-LS-APIKEY', process.env.LAYERSWAP_API_KEY);

  const response = await fetch(`${API}${path}`, { ...init, headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const message = body?.error?.message ?? `Bridge request failed (${response.status})`;
    throw new HttpError(response.status >= 500 ? 502 : 400, message);
  }
  return body.data as T;
}

function parseDirection(value: unknown): Direction {
  if (value !== 'deposit' && value !== 'withdraw') throw new HttpError(400, 'direction must be deposit or withdraw');
  return value;
}

function parseAmount(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'amount must be a positive number');
  return amount;
}

export const handleBridgeQuote = withErrors(async (request) => {
  const body = await readJson(request);
  const route = ROUTES[parseDirection(body.direction)];
  const query = new URLSearchParams(route);
  const limits = await layerswap<{ min_amount: number; max_amount: number }>(`/limits?${query}`);
  if (body.amount === undefined) return { limits };

  const amount = parseAmount(body.amount);
  if (amount < limits.min_amount || amount > limits.max_amount) return { limits, quote: null };
  query.set('amount', String(amount));
  const { quote } = await layerswap<{ quote: Record<string, unknown> }>(`/quote?${query}`);
  return { limits, quote };
});

export const handleBridgeDeposit = withErrors(async (request) => {
  const { userId } = await authenticate(request);
  const amount = parseAmount((await readJson(request)).amount);
  const [starknet, trading] = await Promise.all([
    requireWallet(userId, 'starknet'),
    requireWallet(userId, 'ethereum'),
  ]);

  const created = await layerswap<CreatedSwap>('/swaps', {
    method: 'POST',
    body: JSON.stringify({
      ...ROUTES.deposit,
      amount,
      source_address: starknet.address,
      destination_address: trading.address,
      refund_address: starknet.address,
      reference_id: `perpl-deposit-${userId}-${Date.now()}`,
    }),
  });

  const action = created.deposit_actions.find((a) => a.call_data);
  if (!action) throw new HttpError(502, 'Bridge returned no deposit instructions');
  const calls: unknown = JSON.parse(action.call_data);
  if (!Array.isArray(calls) || calls.length === 0) throw new HttpError(502, 'Bridge returned an invalid deposit');
  return { swapId: created.swap.id, calls, quote: created.quote };
});

export const handleBridgeWithdraw = withErrors(async (request) => {
  const { userId } = await authenticate(request);
  const amount = parseAmount((await readJson(request)).amount);
  const [starknet, trading] = await Promise.all([
    requireWallet(userId, 'starknet'),
    requireWallet(userId, 'ethereum'),
  ]);

  const created = await layerswap<CreatedSwap>('/swaps', {
    method: 'POST',
    body: JSON.stringify({
      ...ROUTES.withdraw,
      amount,
      source_address: trading.address,
      destination_address: starknet.address,
      refund_address: trading.address,
      use_depository: true,
      reference_id: `perpl-withdraw-${userId}-${Date.now()}`,
    }),
  });

  const action = created.deposit_actions.find((a) => a.type.toLowerCase().includes('transfer'));
  if (!action) throw new HttpError(502, 'Bridge returned no deposit instructions');
  const required = parseUnits(String(created.swap.requested_amount), action.token.decimals);
  const calls = [
    {
      to: action.token.contract,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [action.to_address as Hex, required],
      }),
      value: '0x0',
    },
    { to: action.to_address, data: action.call_data, value: `0x${BigInt(action.amount_in_base_units).toString(16)}` },
  ];

  // Sponsored so the trading wallet never needs ETH on Arbitrum; requires Privy gas sponsorship.
  const result = await privy()
    .wallets()
    .ethereum()
    .sendCalls(trading.id, {
      caip2: ARBITRUM_CAIP2,
      sponsor: true,
      params: { calls },
      authorization_context: walletAuthorization(),
    } as SendCallsInput);
  return { swapId: created.swap.id, transactionId: result.transaction_id };
});

export const handleBridgeStatus = withErrors(async (request) => {
  const swapId = (await readJson(request)).swapId;
  if (typeof swapId !== 'string' || !/^[\w-]{8,64}$/.test(swapId)) throw new HttpError(400, 'Invalid swap id');
  const { swap } = await layerswap<{ swap: Record<string, unknown> }>(
    `/swaps/${swapId}?exclude_deposit_actions=true`,
  );
  return {
    status: swap.status,
    failReason: swap.fail_reason ?? null,
    requestedAmount: swap.requested_amount,
    transactions: swap.transactions ?? [],
  };
});

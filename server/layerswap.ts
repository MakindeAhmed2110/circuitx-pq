import { createPublicClient, encodeFunctionData, erc20Abi, http, parseUnits, type Hex } from 'viem';
import { arbitrum as arbitrumChain } from 'viem/chains';
import { HttpError, readJson, withErrors } from './http.js';
import { authenticate, privy, requireStarknetAddress, requireWallet, walletAuthorization, type Session } from './privy.js';

const API = 'https://api.layerswap.io/api/v2';
const STARKNET = 'STARKNET_MAINNET';
const HYPERLIQUID = 'HYPERLIQUID_MAINNET';
const ARBITRUM = 'ARBITRUM_MAINNET';
const SOLANA = 'SOLANA_MAINNET';
const ARBITRUM_CAIP2 = 'eip155:42161';
const SOLANA_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const ARBITRUM_CHAIN_ID = 42161;
const APPROVAL_TIMEOUT_MS = 60_000;

type SendTransactionInput = Parameters<
  ReturnType<ReturnType<ReturnType<typeof privy>['wallets']>['ethereum']>['sendTransaction']
>[1];

const arbitrum = createPublicClient({
  chain: arbitrumChain,
  transport: http(process.env.ARBITRUM_RPC_URL ?? 'https://arb1.arbitrum.io/rpc'),
});

function isNativeToken(contract: string | null | undefined) {
  return !contract || /^0x0+$/.test(contract);
}

async function sendArbitrumTransaction(walletId: string, transaction: { to: string; data: Hex; value: Hex }) {
  try {
    const { hash } = await privy()
      .wallets()
      .ethereum()
      .sendTransaction(walletId, {
        caip2: ARBITRUM_CAIP2,
        params: { transaction: { ...transaction, chain_id: ARBITRUM_CHAIN_ID } },
        authorization_context: walletAuthorization(),
      } as SendTransactionInput);
    return hash as Hex;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/insufficient funds/i.test(message)) {
      throw new HttpError(400, 'Not enough ETH on Arbitrum in your trading account to pay bridge gas');
    }
    throw new HttpError(502, message);
  }
}

const ROUTES = {
  deposit: { source_network: STARKNET, source_token: 'USDC', destination_network: HYPERLIQUID, destination_token: 'USDC' },
  deposit_solana: {
    source_network: SOLANA,
    source_token: 'USDC',
    destination_network: HYPERLIQUID,
    destination_token: 'USDC',
  },
  withdraw: { source_network: ARBITRUM, source_token: 'USDC', destination_network: STARKNET, destination_token: 'USDC' },
  withdraw_eth: { source_network: ARBITRUM, source_token: 'ETH', destination_network: STARKNET, destination_token: 'ETH' },
  withdraw_solana: {
    source_network: ARBITRUM,
    source_token: 'USDC',
    destination_network: SOLANA,
    destination_token: 'USDC',
  },
} as const;

type Direction = 'deposit' | 'withdraw' | 'deposit_solana' | 'withdraw_solana';
type BridgeAsset = 'USDC' | 'ETH';

function parseAsset(value: unknown): BridgeAsset {
  if (value === undefined || value === null || value === 'USDC') return 'USDC';
  if (value === 'ETH') return 'ETH';
  throw new HttpError(400, 'asset must be USDC or ETH');
}

function withdrawRoute(asset: BridgeAsset) {
  return asset === 'ETH' ? ROUTES.withdraw_eth : ROUTES.withdraw;
}

interface DepositAction {
  type: string;
  to_address: string;
  call_data: string;
  amount?: number;
  amount_in_base_units: string;
  token: { symbol: string; contract: string; decimals: number };
}

interface CreatedSwap {
  swap: {
    id: string;
    status: string;
    requested_amount: number;
    source_token: { contract: string; decimals: number };
    destination_address?: string;
  };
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
  if (
    value !== 'deposit' &&
    value !== 'withdraw' &&
    value !== 'deposit_solana' &&
    value !== 'withdraw_solana'
  ) {
    throw new HttpError(400, 'direction must be deposit, withdraw, deposit_solana, or withdraw_solana');
  }
  return value;
}

function parseAmount(value: unknown): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'amount must be a positive number');
  return amount;
}

function requireSolanaAddress(session: Session): string {
  if (session.kind !== 'solana') {
    throw new HttpError(400, 'Solana bridging is only available when signed in with a Solana wallet');
  }
  return session.address;
}

function routeFor(direction: Direction, asset: BridgeAsset) {
  if (direction === 'deposit') return ROUTES.deposit;
  if (direction === 'deposit_solana') return ROUTES.deposit_solana;
  if (direction === 'withdraw_solana') return ROUTES.withdraw_solana;
  return withdrawRoute(asset);
}

export const handleBridgeQuote = withErrors(async (request) => {
  const body = await readJson(request);
  const direction = parseDirection(body.direction);
  const asset = parseAsset(body.asset);
  if (asset === 'ETH' && direction !== 'withdraw') {
    throw new HttpError(400, 'ETH bridging is only supported from Arbitrum to Starknet');
  }
  if ((direction === 'deposit_solana' || direction === 'withdraw_solana') && asset !== 'USDC') {
    throw new HttpError(400, 'Solana bridging currently supports USDC only');
  }
  const route = routeFor(direction, asset);
  const query = new URLSearchParams(route);
  const limits = await layerswap<{ min_amount: number; max_amount: number }>(`/limits?${query}`);
  if (body.amount === undefined) return { limits, asset, direction };

  const amount = parseAmount(body.amount);
  if (amount < limits.min_amount || amount > limits.max_amount) return { limits, quote: null, asset, direction };
  query.set('amount', String(amount));
  const { quote } = await layerswap<{ quote: Record<string, unknown> }>(`/quote?${query}`);
  return { limits, quote, asset, direction };
});

export const handleBridgeDeposit = withErrors(async (request) => {
  const session = await authenticate(request);
  const body = await readJson(request);
  const amount = parseAmount(body.amount);
  const via = body.via === 'solana' ? 'solana' : 'starknet';

  if (via === 'solana') {
    const solanaAddress = requireSolanaAddress(session);
    const trading = await requireWallet(session, 'ethereum');
    const created = await layerswap<CreatedSwap>('/swaps', {
      method: 'POST',
      body: JSON.stringify({
        ...ROUTES.deposit_solana,
        amount,
        source_address: solanaAddress,
        destination_address: trading.address,
        refund_address: solanaAddress,
        use_deposit_address: true,
        reference_id: `circuitx-sol-deposit-${session.userId}-${Date.now()}`,
      }),
    });

    const action =
      created.deposit_actions.find((a) => a.to_address) ??
      created.deposit_actions[0];
    if (!action?.to_address) throw new HttpError(502, 'Bridge returned no Solana deposit address');

    return {
      swapId: created.swap.id,
      via: 'solana' as const,
      deposit: {
        toAddress: action.to_address,
        amount: action.amount ?? created.swap.requested_amount,
        amountInBaseUnits: action.amount_in_base_units,
        tokenMint: action.token?.contract || SOLANA_USDC_MINT,
        decimals: action.token?.decimals ?? 6,
        symbol: action.token?.symbol ?? 'USDC',
      },
      quote: created.quote,
    };
  }

  const [starknetAddress, trading] = await Promise.all([
    requireStarknetAddress(session),
    requireWallet(session, 'ethereum'),
  ]);

  const created = await layerswap<CreatedSwap>('/swaps', {
    method: 'POST',
    body: JSON.stringify({
      ...ROUTES.deposit,
      amount,
      source_address: starknetAddress,
      destination_address: trading.address,
      refund_address: starknetAddress,
      reference_id: `perpl-deposit-${session.userId}-${Date.now()}`,
    }),
  });

  const action = created.deposit_actions.find((a) => a.call_data);
  if (!action) throw new HttpError(502, 'Bridge returned no deposit instructions');
  const calls: unknown = JSON.parse(action.call_data);
  if (!Array.isArray(calls) || calls.length === 0) throw new HttpError(502, 'Bridge returned an invalid deposit');
  return { swapId: created.swap.id, via: 'starknet' as const, calls, quote: created.quote };
});

export const handleBridgeWithdraw = withErrors(async (request) => {
  const session = await authenticate(request);
  const body = await readJson(request);
  const amount = parseAmount(body.amount);
  const asset = parseAsset(body.asset);
  const via = body.via === 'solana' ? 'solana' : 'starknet';

  if (via === 'solana') {
    if (asset !== 'USDC') throw new HttpError(400, 'Solana withdrawals support USDC only');
    const solanaAddress = requireSolanaAddress(session);
    const trading = await requireWallet(session, 'ethereum');
    const created = await layerswap<CreatedSwap>('/swaps', {
      method: 'POST',
      body: JSON.stringify({
        ...ROUTES.withdraw_solana,
        amount,
        source_address: trading.address,
        destination_address: solanaAddress,
        refund_address: trading.address,
        use_depository: true,
        reference_id: `circuitx-sol-withdraw-${session.userId}-${Date.now()}`,
      }),
    });

    const action = created.deposit_actions.find((a) => a.type.toLowerCase().includes('transfer'));
    if (!action) throw new HttpError(502, 'Bridge returned no deposit instructions');
    const required = parseUnits(String(created.swap.requested_amount), action.token.decimals);
    const ethBalance = await arbitrum.getBalance({ address: trading.address as Hex });
    if (ethBalance === 0n) {
      throw new HttpError(
        400,
        `Send a little ETH on Arbitrum to your trading account (${trading.address}) to cover bridge gas`,
      );
    }

    const approval = await sendArbitrumTransaction(trading.id, {
      to: action.token.contract,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [action.to_address as Hex, required] }),
      value: '0x0',
    });
    const receipt = await arbitrum.waitForTransactionReceipt({ hash: approval, timeout: APPROVAL_TIMEOUT_MS });
    if (receipt.status !== 'success') throw new HttpError(502, 'USDC approval failed on Arbitrum');

    const hash = await sendArbitrumTransaction(trading.id, {
      to: action.to_address,
      data: (action.call_data || '0x') as Hex,
      value: '0x0',
    });
    return { swapId: created.swap.id, transactionId: hash, asset, via: 'solana' as const };
  }

  const route = withdrawRoute(asset);
  const [starknetAddress, trading] = await Promise.all([
    requireStarknetAddress(session),
    requireWallet(session, 'ethereum'),
  ]);

  const created = await layerswap<CreatedSwap>('/swaps', {
    method: 'POST',
    body: JSON.stringify({
      ...route,
      amount,
      source_address: trading.address,
      destination_address: starknetAddress,
      refund_address: trading.address,
      use_depository: true,
      reference_id: `perpl-withdraw-${asset.toLowerCase()}-${session.userId}-${Date.now()}`,
    }),
  });

  const action = created.deposit_actions.find((a) => a.type.toLowerCase().includes('transfer'));
  if (!action) throw new HttpError(502, 'Bridge returned no deposit instructions');
  const required = parseUnits(String(created.swap.requested_amount), action.token.decimals);
  const ethBalance = await arbitrum.getBalance({ address: trading.address as Hex });
  const native = isNativeToken(action.token.contract);

  if (ethBalance === 0n || (native && ethBalance <= BigInt(action.amount_in_base_units))) {
    throw new HttpError(
      400,
      `Send a little ETH on Arbitrum to your trading account (${trading.address}) to cover the bridge${native ? ' amount and gas' : ' gas'}`,
    );
  }

  if (!native) {
    const approval = await sendArbitrumTransaction(trading.id, {
      to: action.token.contract,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [action.to_address as Hex, required] }),
      value: '0x0',
    });
    const receipt = await arbitrum.waitForTransactionReceipt({ hash: approval, timeout: APPROVAL_TIMEOUT_MS });
    if (receipt.status !== 'success') throw new HttpError(502, 'USDC approval failed on Arbitrum');
  }

  const hash = await sendArbitrumTransaction(trading.id, {
    to: action.to_address,
    data: (action.call_data || '0x') as Hex,
    value: native ? `0x${BigInt(action.amount_in_base_units).toString(16)}` : '0x0',
  });
  return { swapId: created.swap.id, transactionId: hash, asset, via: 'starknet' as const };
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

import { mainnetTokens, type Call, type Token, type WalletInterface } from 'starkzap';
import { callApi, type AccessToken } from './api';
import { AVNU_SLIPPAGE, buildAvnuSwapCalls, getAvnuQuote } from './avnuSwap';
import { prepareAccount, type GasPlan } from '../lib/starknetFees';

export type DepositAsset = 'USDC' | 'STRK';

export const STARKNET_TOKENS: Record<DepositAsset, Token> = {
  USDC: mainnetTokens.USDC,
  STRK: mainnetTokens.STRK,
};

export interface BridgeLimits {
  min_amount: number;
  max_amount: number;
}

export interface BridgeQuote {
  receive_amount: number;
  total_fee: number;
  total_fee_in_usd?: number;
  avg_completion_time?: string;
}

export interface DepositPreview {
  usdcIn: number;
  receive: number | null;
  fee: number | null;
  limits: BridgeLimits;
  eta: string | null;
}

export type BridgeStatus =
  | 'user_transfer_pending'
  | 'ls_transfer_pending'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'refunded'
  | 'cancelled'
  | string;

export type BridgeAsset = 'USDC' | 'ETH';

export type BridgeDirection = 'deposit' | 'withdraw' | 'deposit_solana' | 'withdraw_solana';

export async function getBridgeQuote(direction: BridgeDirection, amount?: number, asset: BridgeAsset = 'USDC') {
  return callApi<{ limits: BridgeLimits; quote?: BridgeQuote | null; asset?: BridgeAsset; direction?: BridgeDirection }>(
    '/api/bridge/quote',
    {
      direction,
      amount,
      asset,
    },
  );
}

export interface SolanaDepositInstructions {
  toAddress: string;
  amount: number;
  amountInBaseUnits: string;
  tokenMint: string;
  decimals: number;
  symbol: string;
}

/** Create a Solana USDC → Hyperliquid trading deposit. User sends USDC from Phantom to `deposit.toAddress`. */
export async function createSolanaDeposit(amount: number, accessToken: AccessToken) {
  const rounded = Math.floor(amount * 1e6) / 1e6;
  return callApi<{
    swapId: string;
    via: 'solana';
    deposit: SolanaDepositInstructions;
    quote: BridgeQuote | Record<string, unknown>;
  }>('/api/bridge/deposit', { amount: rounded, via: 'solana' }, accessToken);
}

export async function previewSolanaDeposit(amount: number): Promise<DepositPreview> {
  const usdcIn = Number(amount);
  const { limits, quote } = await getBridgeQuote('deposit_solana', usdcIn);
  return {
    usdcIn,
    receive: quote?.receive_amount ?? null,
    fee: quote?.total_fee ?? null,
    limits,
    eta: eta(quote?.avg_completion_time),
  };
}

/** Phantom / Solflare deep link for an SPL USDC transfer to the Layerswap deposit address. */
export function solanaPayUrl(deposit: SolanaDepositInstructions): string {
  const params = new URLSearchParams({
    amount: String(deposit.amount),
    'spl-token': deposit.tokenMint,
    label: 'CircuitX',
    message: 'Deposit USDC to trading',
  });
  return `solana:${deposit.toAddress}?${params}`;
}

async function quoteStrkToUsdc(wallet: WalletInterface, amount: string) {
  const quote = await getAvnuQuote({
    sell: 'STRK',
    buy: 'USDC',
    sellAmount: amount,
    takerAddress: wallet.address,
  });
  // Bridge the slippage floor so the deposit transfer never exceeds what the swap delivers.
  const floor = quote.buyOut * (1 - AVNU_SLIPPAGE);
  return { quoteId: quote.quoteId, quoted: quote.buyOut, floor };
}

function eta(value?: string): string | null {
  if (!value) return null;
  const [h = '0', m = '0', s = '0'] = value.split('.')[0].split(':');
  const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  return seconds < 60 ? `~${Math.max(seconds, 5)}s` : `~${Math.round(seconds / 60)} min`;
}

export async function previewDeposit(
  wallet: WalletInterface,
  asset: DepositAsset,
  amount: string,
): Promise<DepositPreview> {
  const usdcIn = asset === 'USDC' ? Number(amount) : (await quoteStrkToUsdc(wallet, amount)).floor;
  const { limits, quote } = await getBridgeQuote('deposit', usdcIn);
  return {
    usdcIn,
    receive: quote?.receive_amount ?? null,
    fee: quote?.total_fee ?? null,
    limits,
    eta: eta(quote?.avg_completion_time),
  };
}

/** Funds the user's trading account from Starknet in a single multicall. */
export async function deposit(
  wallet: WalletInterface,
  asset: DepositAsset,
  amount: string,
  accessToken: AccessToken,
  gas: GasPlan,
): Promise<{ swapId: string; txHash: string; explorerUrl: string }> {
  const calls: Call[] = [];
  let usdc = Number(amount);
  if (asset === 'STRK') {
    const swap = await quoteStrkToUsdc(wallet, amount);
    const swapCalls = await buildAvnuSwapCalls({
      quoteId: swap.quoteId,
      takerAddress: wallet.address,
      slippage: AVNU_SLIPPAGE,
    });
    calls.push(...swapCalls);
    usdc = swap.floor;
  }

  const bridge = await callApi<{ swapId: string; calls: Call[] }>(
    '/api/bridge/deposit',
    { amount: Math.floor(usdc * 1e6) / 1e6 },
    accessToken,
  );
  calls.push(...bridge.calls);

  await prepareAccount(wallet, gas);
  const tx = await wallet.execute(calls, { feeMode: gas.feeMode });
  return { swapId: bridge.swapId, txHash: tx.hash, explorerUrl: tx.explorerUrl };
}

export async function bridgeToStarknet(amount: number, accessToken: AccessToken, asset: BridgeAsset = 'USDC') {
  const rounded = asset === 'ETH' ? Math.floor(amount * 1e8) / 1e8 : Math.floor(amount * 1e6) / 1e6;
  return callApi<{ swapId: string; transactionId: string | null; asset?: BridgeAsset; via?: string }>(
    '/api/bridge/withdraw',
    { amount: rounded, asset, via: 'starknet' },
    accessToken,
  );
}

/** Bridge USDC from the Arbitrum trading wallet to the logged-in Solana address. */
export async function bridgeToSolana(amount: number, accessToken: AccessToken) {
  const rounded = Math.floor(amount * 1e6) / 1e6;
  return callApi<{ swapId: string; transactionId: string | null; asset?: BridgeAsset; via?: string }>(
    '/api/bridge/withdraw',
    { amount: rounded, asset: 'USDC', via: 'solana' },
    accessToken,
  );
}

export async function getBridgeStatus(swapId: string) {
  return callApi<{ status: BridgeStatus; failReason: string | null }>('/api/bridge/status', { swapId });
}

export const TERMINAL_STATUSES = new Set(['completed', 'failed', 'expired', 'refunded', 'cancelled']);

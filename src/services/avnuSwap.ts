import { Amount, mainnetTokens, type Call, type Token, type WalletInterface } from 'starkzap';
import { prepareAccount, type GasPlan } from '../lib/starknetFees';
import { avnuSpotAsset } from '../lib/avnuSpot';

const AVNU_SWAP = 'https://starknet.api.avnu.fi/swap/v3';
const SLIPPAGE = 0.01; // 1%

export type AvnuSellSymbol = 'USDC' | 'USDT' | 'WBTC' | 'STRK';
export type AvnuSwapSymbol = AvnuSellSymbol | 'EKUBO' | 'STRKBTC' | 'LAUNCHY' | 'CUIT' | 'DREAMS';

export const AVNU_SELL_TOKENS: Record<AvnuSellSymbol, Token> = {
  USDC: mainnetTokens.USDC,
  USDT: mainnetTokens.USDT,
  WBTC: mainnetTokens.WBTC,
  STRK: mainnetTokens.STRK,
};

export function avnuSwapToken(symbol: string): Token {
  if (symbol in AVNU_SELL_TOKENS) return AVNU_SELL_TOKENS[symbol as AvnuSellSymbol];
  const asset = avnuSpotAsset(symbol);
  if (!asset) throw new Error(`Unknown swap token ${symbol}`);
  return asset.token;
}

export interface AvnuQuote {
  quoteId: string;
  sellAmount: string;
  buyAmount: string;
  sellAmountInUsd: number;
  buyAmountInUsd: number;
  sellTokenPriceInUsd?: number;
  buyTokenPriceInUsd?: number;
  estimatedSlippage?: number;
  gasFeesInUsd?: number;
}

interface BuildResponse {
  calls: Array<{ contractAddress: string; entrypoint: string; calldata: string[] }>;
}

function toHexAmount(amount: string, token: Token): string {
  const raw = Amount.parse(amount, token).toBase();
  return `0x${raw.toString(16)}`;
}

function fromHexAmount(hex: string, token: Token): number {
  const raw = BigInt(hex);
  return Number(Amount.fromRaw(raw, token).toUnit());
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; error?: string };
    return body.message ?? body.error ?? response.statusText;
  } catch {
    return response.statusText;
  }
}

/** Best AVNU quote for a Starknet spot swap. */
export async function getAvnuQuote(params: {
  sell: string;
  buy: string;
  sellAmount: string;
  takerAddress: string;
}): Promise<AvnuQuote & { sellOut: number; buyOut: number }> {
  const sellToken = avnuSwapToken(params.sell);
  const buyToken = avnuSwapToken(params.buy);
  if (!(Number(params.sellAmount) > 0)) throw new Error('Enter an amount');

  const query = new URLSearchParams({
    sellTokenAddress: sellToken.address,
    buyTokenAddress: buyToken.address,
    sellAmount: toHexAmount(params.sellAmount, sellToken),
    takerAddress: params.takerAddress,
    size: '1',
    integratorName: 'CircuitX',
  });
  const response = await fetch(`${AVNU_SWAP}/quotes?${query}`);
  if (!response.ok) throw new Error(await readError(response));
  const quotes = (await response.json()) as AvnuQuote[];
  const quote = quotes[0];
  if (!quote) throw new Error('No AVNU route for this pair');
  return {
    ...quote,
    sellOut: fromHexAmount(quote.sellAmount, sellToken),
    buyOut: fromHexAmount(quote.buyAmount, buyToken),
  };
}

export async function buildAvnuSwapCalls(params: {
  quoteId: string;
  takerAddress: string;
  slippage?: number;
}): Promise<Call[]> {
  const response = await fetch(`${AVNU_SWAP}/build`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteId: params.quoteId,
      takerAddress: params.takerAddress,
      slippage: params.slippage ?? SLIPPAGE,
      includeApprove: true,
    }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const built = (await response.json()) as BuildResponse;
  const calls: Call[] = built.calls.map((call) => ({
    contractAddress: call.contractAddress,
    entrypoint: call.entrypoint,
    calldata: call.calldata,
  }));
  if (!calls.length) throw new Error('AVNU returned no calls');
  return calls;
}

export async function executeAvnuSwap(params: {
  wallet: WalletInterface;
  quoteId: string;
  gas: GasPlan;
}): Promise<{ txHash: string; explorerUrl: string }> {
  const calls = await buildAvnuSwapCalls({
    quoteId: params.quoteId,
    takerAddress: params.wallet.address,
  });

  await prepareAccount(params.wallet, params.gas);
  const tx = await params.wallet.execute(calls, { feeMode: params.gas.feeMode });
  return { txHash: tx.hash, explorerUrl: tx.explorerUrl };
}

export { SLIPPAGE as AVNU_SLIPPAGE };

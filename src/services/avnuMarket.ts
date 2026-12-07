import { Amount, mainnetTokens } from 'starkzap';
import type { BookLevel, OrderBook, Trade } from '../hooks/useMarketData';
import type { Candle } from '../hooks/useMarketData';

const IMPULSE = 'https://starknet.impulse.avnu.fi/v3';
const SWAP = 'https://starknet.api.avnu.fi/swap/v3';

export const STRK_ADDRESS = mainnetTokens.STRK.address;
export const USDC_ADDRESS = mainnetTokens.USDC.address;

const DEPTH_USDC = [50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];
const DEPTH_STRK = [500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000];

function toHex(amount: string, token: typeof mainnetTokens.USDC): string {
  return `0x${Amount.parse(amount, token).toBase().toString(16)}`;
}

function fromHex(hex: string, token: typeof mainnetTokens.USDC): number {
  return Number(Amount.fromRaw(BigInt(hex), token).toUnit());
}

async function quote(sell: typeof mainnetTokens.USDC, buy: typeof mainnetTokens.USDC, sellAmount: string) {
  const params = new URLSearchParams({
    sellTokenAddress: sell.address,
    buyTokenAddress: buy.address,
    sellAmount: toHex(sellAmount, sell),
    size: '1',
  });
  const response = await fetch(`${SWAP}/quotes?${params}`);
  if (!response.ok) throw new Error(`AVNU quote ${response.status}`);
  const quotes = (await response.json()) as Array<{
    sellAmount: string;
    buyAmount: string;
    sellAmountInUsd: number;
    buyAmountInUsd: number;
  }>;
  const q = quotes[0];
  if (!q) throw new Error('No AVNU quote');
  const sellOut = fromHex(q.sellAmount, sell);
  const buyOut = fromHex(q.buyAmount, buy);
  // Price always as USDC per STRK for the STRK/USDC pair.
  const buyingStrk = buy.address === mainnetTokens.STRK.address;
  const px = buyingStrk ? (buyOut > 0 ? sellOut / buyOut : 0) : sellOut > 0 ? buyOut / sellOut : 0;
  return { sellOut, buyOut, px, usd: q.sellAmountInUsd };
}

function cumulative(levels: { px: number; sz: number }[]): BookLevel[] {
  let total = 0;
  return levels.map((level) => {
    total += level.sz;
    return { px: level.px, sz: level.sz, total };
  });
}

/** Aggregator depth by quoting increasing sizes on both sides (USDC↔STRK). */
export async function fetchAvnuOrderBook(): Promise<OrderBook> {
  const [buyQuotes, sellQuotes] = await Promise.all([
    Promise.allSettled(DEPTH_USDC.map((usd) => quote(mainnetTokens.USDC, mainnetTokens.STRK, String(usd)))),
    Promise.allSettled(DEPTH_STRK.map((strk) => quote(mainnetTokens.STRK, mainnetTokens.USDC, String(strk)))),
  ]);

  // Asks = buy STRK with USDC (what you'd pay per STRK at that depth).
  const asksRaw: { px: number; sz: number }[] = [];
  let prevBuyStrk = 0;
  for (const result of buyQuotes) {
    if (result.status !== 'fulfilled') continue;
    const { sellOut: usdcIn, buyOut: strkOut } = result.value;
    const px = strkOut > 0 ? usdcIn / strkOut : 0;
    const sz = Math.max(0, strkOut - prevBuyStrk);
    prevBuyStrk = strkOut;
    if (sz > 0 && px > 0) asksRaw.push({ px, sz });
  }

  // Bids = sell STRK for USDC (what you'd receive per STRK at that depth).
  const bidsRaw: { px: number; sz: number }[] = [];
  let prevSellStrk = 0;
  for (const result of sellQuotes) {
    if (result.status !== 'fulfilled') continue;
    const { sellOut: strkIn, buyOut: usdcOut } = result.value;
    const px = strkIn > 0 ? usdcOut / strkIn : 0;
    const sz = Math.max(0, strkIn - prevSellStrk);
    prevSellStrk = strkIn;
    if (sz > 0 && px > 0) bidsRaw.push({ px, sz });
  }

  asksRaw.sort((a, b) => a.px - b.px);
  bidsRaw.sort((a, b) => b.px - a.px);
  const asks = cumulative(asksRaw.slice(0, 11));
  const bids = cumulative(bidsRaw.slice(0, 11));
  const bestBid = bids[0]?.px ?? 0;
  const bestAsk = asks[0]?.px ?? 0;
  const spread = bestBid && bestAsk ? bestAsk - bestBid : 0;
  return { bids, asks, spread, spreadPct: bestAsk ? (spread / bestAsk) * 100 : 0 };
}

export async function fetchAvnuMid(): Promise<number> {
  const q = await quote(mainnetTokens.USDC, mainnetTokens.STRK, '100');
  return q.px;
}

/** Live AVNU “prints” — each poll that moves the mid becomes a buy/sell tick. */
export function midToTrade(prev: number | null, mid: number, sizeUsd = 100): Trade | null {
  if (!(mid > 0) || prev == null || prev === mid) return null;
  const side = mid > prev ? 'buy' : 'sell';
  return {
    id: Date.now(),
    side,
    px: mid,
    sz: sizeUsd / mid,
    time: Date.now(),
  };
}

const CANDLE_RES: Record<string, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
};

/** AVNU impulse OHLCV — used when CoinMarketCap is unavailable. */
export async function fetchAvnuCandles(interval: string, lookbackMs: number): Promise<Candle[]> {
  const end = new Date();
  const start = new Date(end.getTime() - lookbackMs);
  const resolution = CANDLE_RES[interval] ?? '15';
  const params = new URLSearchParams({
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    resolution,
  });
  const response = await fetch(`${IMPULSE}/tokens/${STRK_ADDRESS}/prices/candle?${params}`);
  if (!response.ok) throw new Error(`AVNU candles ${response.status}`);
  const rows = (await response.json()) as Array<{
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  return rows.map((c) => ({
    time: Date.parse(c.date),
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume ?? 0,
  }));
}

export async function fetchAvnuTokenStats() {
  const response = await fetch(`${IMPULSE}/tokens/${STRK_ADDRESS}`);
  if (!response.ok) throw new Error(`AVNU token ${response.status}`);
  return (await response.json()) as {
    starknet: {
      usd: number;
      usdPriceChange24h: number;
      usdPriceChangePercentage24h: number | null;
      usdTradingVolume24h: number;
    };
  };
}

import { Amount, mainnetTokens, type Token } from 'starkzap';
import type { BookLevel, OrderBook, Trade } from '../hooks/useMarketData';
import type { Candle } from '../hooks/useMarketData';
import { avnuSpotAsset } from '../lib/avnuSpot';

const IMPULSE = 'https://starknet.impulse.avnu.fi/v3';
const SWAP = 'https://starknet.api.avnu.fi/swap/v3';

export const STRK_ADDRESS = mainnetTokens.STRK.address;
export const USDC_ADDRESS = mainnetTokens.USDC.address;

const DEPTH_USD = [50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];

function assetOf(symbol: string) {
  const asset = avnuSpotAsset(symbol);
  if (!asset) throw new Error(`Unknown Starknet spot market ${symbol}`);
  return asset;
}

function amountString(value: number, decimals: number): string {
  const places = Math.min(Math.max(decimals, 0), 12);
  const fixed = value.toFixed(places);
  return fixed.replace(/\.?0+$/, '') || '0';
}

function toHex(amount: string, token: Token): string {
  return `0x${Amount.parse(amount, token).toBase().toString(16)}`;
}

function fromHex(hex: string, token: Token): number {
  return Number(Amount.fromRaw(BigInt(hex), token).toUnit());
}

async function quote(sell: Token, buy: Token, sellAmount: string) {
  const params = new URLSearchParams({
    sellTokenAddress: sell.address,
    buyTokenAddress: buy.address,
    sellAmount: toHex(sellAmount, sell),
    size: '1',
    integratorName: 'CircuitX',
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
  return {
    sellOut: fromHex(q.sellAmount, sell),
    buyOut: fromHex(q.buyAmount, buy),
    usd: q.sellAmountInUsd,
  };
}

function cumulative(levels: { px: number; sz: number }[]): BookLevel[] {
  let total = 0;
  return levels.map((level) => {
    total += level.sz;
    return { px: level.px, sz: level.sz, total };
  });
}

function bookFromQuotes(
  buys: Array<{ sellOut: number; buyOut: number } | undefined>,
  sells: Array<{ sellOut: number; buyOut: number } | undefined>,
): OrderBook {
  const asksRaw: { px: number; sz: number }[] = [];
  let prevBuy = 0;
  for (const result of buys) {
    if (!result) continue;
    const { sellOut: usdcIn, buyOut: tokenOut } = result;
    const px = tokenOut > 0 ? usdcIn / tokenOut : 0;
    const sz = Math.max(0, tokenOut - prevBuy);
    prevBuy = tokenOut;
    if (sz > 0 && px > 0) asksRaw.push({ px, sz });
  }

  const bidsRaw: { px: number; sz: number }[] = [];
  let prevSell = 0;
  for (const result of sells) {
    if (!result) continue;
    const { sellOut: tokenIn, buyOut: usdcOut } = result;
    const px = tokenIn > 0 ? usdcOut / tokenIn : 0;
    const sz = Math.max(0, tokenIn - prevSell);
    prevSell = tokenIn;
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

/** Aggregator depth by quoting increasing USD sizes on both sides against USDC. */
export async function fetchAvnuOrderBook(
  symbol = 'STRK',
  opts: { knownMid?: number; onPartial?: (book: OrderBook) => void } = {},
): Promise<OrderBook> {
  const asset = assetOf(symbol);
  const token = asset.token;
  const buys: Array<{ sellOut: number; buyOut: number } | undefined> = DEPTH_USD.map(() => undefined);
  const sells: Array<{ sellOut: number; buyOut: number } | undefined> = DEPTH_USD.map(() => undefined);

  const publish = () => {
    if (!opts.onPartial) return;
    const book = bookFromQuotes(buys, sells);
    if (book.bids.length && book.asks.length) opts.onPartial(book);
  };

  const midPromise =
    opts.knownMid && opts.knownMid > 0 ? Promise.resolve(opts.knownMid) : fetchAvnuMid(symbol);

  const buyJobs = DEPTH_USD.map((usd, index) =>
    quote(mainnetTokens.USDC, token, String(usd))
      .then((result) => {
        buys[index] = result;
        publish();
      })
      .catch(() => undefined),
  );

  const mid = await midPromise.catch(() => 0);
  const sellJobs =
    mid > 0
      ? DEPTH_USD.map((usd, index) => {
          const size = usd / mid;
          return quote(token, mainnetTokens.USDC, amountString(size, token.decimals))
            .then((result) => {
              sells[index] = result;
              publish();
            })
            .catch(() => undefined);
        })
      : [];

  await Promise.all([...buyJobs, ...sellJobs]);
  const book = bookFromQuotes(buys, sells);
  if (!book.bids.length && !book.asks.length) throw new Error('AVNU depth unavailable');
  return book;
}

export async function fetchAvnuMid(symbol = 'STRK'): Promise<number> {
  const token = assetOf(symbol).token;
  const q = await quote(mainnetTokens.USDC, token, '100');
  return q.buyOut > 0 ? q.sellOut / q.buyOut : 0;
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

function candlesFromLine(
  points: Array<{ date: string; value: number }>,
  lookbackMs: number,
): Candle[] {
  const cutoff = Date.now() - lookbackMs;
  const rows = points
    .map((p) => ({ time: Date.parse(p.date), price: p.value }))
    .filter((p) => Number.isFinite(p.time) && p.price > 0 && p.time >= cutoff)
    .sort((a, b) => a.time - b.time);
  return rows.map((p, i) => {
    const open = rows[i - 1]?.price ?? p.price;
    const close = p.price;
    return {
      time: p.time,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 0,
    };
  });
}

async function fetchAvnuPriceLine(symbol: string, lookbackMs: number): Promise<Candle[]> {
  const response = await fetch(`${IMPULSE}/tokens/${assetOf(symbol).token.address}`);
  if (!response.ok) throw new Error(`AVNU token ${response.status}`);
  const body = (await response.json()) as { linePriceFeedInUsd?: Array<{ date: string; value: number }> };
  return candlesFromLine(body.linePriceFeedInUsd ?? [], lookbackMs);
}

/** AVNU impulse OHLCV — used when CoinMarketCap is unavailable. */
export async function fetchAvnuCandles(interval: string, lookbackMs: number, symbol = 'STRK'): Promise<Candle[]> {
  const end = new Date();
  const start = new Date(end.getTime() - lookbackMs);
  const resolution = CANDLE_RES[interval] ?? '15';
  const params = new URLSearchParams({
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    resolution,
  });
  try {
    const response = await fetch(`${IMPULSE}/tokens/${assetOf(symbol).token.address}/prices/candle?${params}`);
    if (response.ok) {
      const rows = (await response.json()) as Array<{
        date: string;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }>;
      const candles = rows.map((c) => ({
        time: Date.parse(c.date),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume ?? 0,
      }));
      if (candles.length) return candles;
    }
  } catch {
    // Impulse candles are unavailable for some intervals; use the hourly price line.
  }

  if (interval === '1d') {
    try {
      const daily = new URLSearchParams({
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        resolution: '1D',
      });
      const response = await fetch(`${IMPULSE}/tokens/${assetOf(symbol).token.address}/prices/candle?${daily}`);
      if (response.ok) {
        const rows = (await response.json()) as Array<{
          date: string;
          open: number;
          high: number;
          low: number;
          close: number;
          volume: number;
        }>;
        if (rows.length) {
          return rows.map((c) => ({
            time: Date.parse(c.date),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume ?? 0,
          }));
        }
      }
    } catch {
      // Fall through to the price line.
    }
  }

  return fetchAvnuPriceLine(symbol, lookbackMs);
}

export async function fetchAvnuTokenStats(symbol = 'STRK') {
  const response = await fetch(`${IMPULSE}/tokens/${assetOf(symbol).token.address}`);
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

import type { BookLevel, Candle, OrderBook, Trade } from '../hooks/useMarketData';
import { AVNU_SPOT_ASSETS, avnuSpotAsset } from '../lib/avnuSpot';
import { fetchAvnuCandles, fetchAvnuTokenStats, USDC_ADDRESS } from './avnuMarket';
import { fetchCmcCandles } from './cmc';

const DEX = 'https://api.dexscreener.com/token-pairs/v1/starknet';
const EKUBO = 'https://prod-api.ekubo.org';
const SN_MAIN = '23448594291968334';
const STRK = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const DEPTH_USD = [50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000];
const TRADE_HISTORY = 60;

const BOOK_KEY = 'circuitx.spot.book.';
const TRADE_KEY = 'circuitx.spot.trades.';

const bookMem = new Map<string, OrderBook>();
const tradeMem = new Map<string, Trade[]>();
const pairMem = new Map<string, { at: number; pairs: DexPair[] }>();
const inflight = new Map<string, Promise<unknown>>();

interface DexPair {
  dexId?: string;
  priceUsd?: string;
  priceNative?: string;
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  baseToken?: { address?: string; symbol?: string };
  quoteToken?: { address?: string; symbol?: string };
}

const QUOTE_DECIMALS = new Map<string, number>(
  (
    [
      ['0x033068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb', 6],
      ['0x053c91253bc9682c04929ca02ed00b3e423f6710d2ee7e0d5ebb06f3ecf368a8', 6],
      ['0x068f5c6a61780768455de69077e07e89787839bf8166decfbf92b645209c0fb8', 6],
      ['0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d', 18],
      ['0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7', 18],
      ['0x075afe6402ad5a5c20dd25e10ec3b3986acaa647b77e4ae24b0cbc9a54a27a87', 18],
      ['0x03fe2b97c1fd336e750087d68b9b867997fd64a2661ff3ca5a7c771641e8e7ac', 8],
      ['0x04daa17763b286d1e59b97c283c0b8c949994c361e426a28f743c67bdfe9a32f', 18],
      ['0x03663d816450fa6d639d9d3e0b72187007d733266d70fc507a20671c32a7bfd1', 18],
      ['0x055a95cc3931a0cbc5ec3dbab8e453e2154843d1f3b4ff707edb0af2dba36c07', 18],
      ['0x0787150e306e6eae6e3f79dea881770e8bbff2c1b8eb490f969669ee945b3135', 8],
      ['0x04fcaf2a7b4a072fe57c59beee807322d34ed65000d78611c909a46fead07fb1', 6],
    ] as Array<[string, number]>
  ).map(([address, decimals]) => [norm(address), decimals]),
);

function norm(address: string): string {
  try {
    return `0x${BigInt(address).toString(16)}`;
  } catch {
    return address.toLowerCase();
  }
}

function units(raw: string, decimals: number): number {
  const value = BigInt(raw);
  const sign = value < 0n ? -1 : 1;
  const abs = value < 0n ? -value : value;
  const base = 10n ** BigInt(Math.max(decimals, 0));
  return sign * (Number(abs / base) + Number(abs % base) / Number(base));
}

function cumulative(levels: { px: number; sz: number }[]): BookLevel[] {
  let total = 0;
  return levels.map((level) => {
    total += level.sz;
    return { px: level.px, sz: level.sz, total };
  });
}

/** Depth snapshot from a mid price and available liquidity, used until AVNU quotes return. */
export function bookFromPrice(mid: number, liquidityUsd: number): OrderBook | null {
  if (!(mid > 0) || !Number.isFinite(mid)) return null;
  const liq = Math.max(liquidityUsd, 2_000);
  const asks: { px: number; sz: number }[] = [];
  const bids: { px: number; sz: number }[] = [];
  let prev = 0;
  for (const usd of DEPTH_USD) {
    const slice = usd - prev;
    prev = usd;
    const impact = Math.min(0.012, usd / liq / 8);
    const askPx = mid * (1 + 0.0008 + impact);
    const bidPx = mid * Math.max(0.00000001, 1 - 0.0008 - impact);
    asks.push({ px: askPx, sz: slice / askPx });
    bids.push({ px: bidPx, sz: slice / bidPx });
  }
  const bidLevels = cumulative(bids);
  const askLevels = cumulative(asks);
  const bestBid = bidLevels[0]?.px ?? 0;
  const bestAsk = askLevels[0]?.px ?? 0;
  const spread = bestBid && bestAsk ? bestAsk - bestBid : 0;
  return { bids: bidLevels, asks: askLevels, spread, spreadPct: bestAsk ? (spread / bestAsk) * 100 : 0 };
}

export function bookMid(book: OrderBook | null | undefined): number {
  const bid = book?.bids[0]?.px ?? 0;
  const ask = book?.asks[0]?.px ?? 0;
  if (bid > 0 && ask > 0) return (bid + ask) / 2;
  return bid || ask || 0;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable; memory cache still covers the session.
  }
}

export function readCachedBook(symbol: string): OrderBook | null {
  const key = symbol.toUpperCase();
  const mem = bookMem.get(key);
  if (mem) return mem;
  const stored = readJson<OrderBook>(BOOK_KEY + key);
  if (stored?.bids?.length || stored?.asks?.length) {
    bookMem.set(key, stored);
    return stored;
  }
  return null;
}

export function writeCachedBook(symbol: string, book: OrderBook) {
  if (!book.bids.length && !book.asks.length) return;
  const key = symbol.toUpperCase();
  bookMem.set(key, book);
  writeJson(BOOK_KEY + key, book);
}

export function readCachedTrades(symbol: string): Trade[] {
  const key = symbol.toUpperCase();
  const mem = tradeMem.get(key);
  if (mem) return mem;
  const stored = readJson<Trade[]>(TRADE_KEY + key);
  if (stored?.length) {
    tradeMem.set(key, stored);
    return stored;
  }
  return [];
}

export function writeCachedTrades(symbol: string, trades: Trade[]) {
  if (!trades.length) return;
  const key = symbol.toUpperCase();
  const next = trades.slice(0, TRADE_HISTORY);
  tradeMem.set(key, next);
  writeJson(TRADE_KEY + key, next);
}

async function fetchDexPairs(symbol: string): Promise<DexPair[]> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return [];
  const key = asset.symbol;
  const cached = pairMem.get(key);
  if (cached && Date.now() - cached.at < 8_000) return cached.pairs;
  const response = await fetch(`${DEX}/${asset.token.address}`);
  if (!response.ok) throw new Error(`DexScreener ${response.status}`);
  const body = (await response.json()) as DexPair[] | { pairs?: DexPair[] };
  const pairs = Array.isArray(body) ? body : (body.pairs ?? []);
  pairMem.set(key, { at: Date.now(), pairs });
  return pairs;
}

function pairPriceUsd(pair: DexPair, token: string): number {
  const priceUsd = Number(pair.priceUsd);
  const priceNative = Number(pair.priceNative);
  if (!(priceUsd > 0)) return 0;
  const base = pair.baseToken?.address ? norm(pair.baseToken.address) : '';
  if (base === token) return priceUsd;
  const quote = pair.quoteToken?.address ? norm(pair.quoteToken.address) : '';
  if (quote === token && priceNative > 0) return priceUsd / priceNative;
  return 0;
}

function bookFromPairs(pairs: DexPair[], token: string): OrderBook | null {
  const priced = pairs
    .map((pair) => ({ pair, px: pairPriceUsd(pair, token), liq: Number(pair.liquidity?.usd) || 0 }))
    .filter((row) => row.px > 0)
    .sort((a, b) => b.liq - a.liq);
  const best = priced[0];
  if (!best) return null;
  const liquidity = priced.reduce((sum, row) => sum + row.liq, 0);
  return bookFromPrice(best.px, liquidity);
}

async function fetchCmcQuote(symbol: string): Promise<{ price: number; volume: number } | null> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return null;
  const params = new URLSearchParams();
  if (asset.cmcId) params.set('id', String(asset.cmcId));
  else params.set('symbol', asset.display);
  const response = await fetch(`/api/cmc/quote?${params}`);
  if (!response.ok) return null;
  const body = (await response.json()) as { price?: number; volume?: number };
  if (!(Number(body.price) > 0)) return null;
  return { price: Number(body.price), volume: Number(body.volume) || 0 };
}

/** Paint a book from DexScreener liquidity, then CoinMarketCap. AVNU stats fill gaps only. */
export async function fetchFastBooks(
  symbol: string,
  onBook: (book: OrderBook, rank: number) => void,
): Promise<void> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return;
  const token = norm(asset.token.address);
  let painted = false;
  await Promise.allSettled([
    fetchDexPairs(symbol).then((pairs) => {
      const book = bookFromPairs(pairs, token);
      if (book) {
        painted = true;
        onBook(book, 2);
      }
    }),
    fetchCmcQuote(symbol).then((quote) => {
      if (!quote) return;
      const book = bookFromPrice(quote.price, Math.max(quote.volume / 48, 4_000));
      if (book) onBook(book, 1.5);
    }),
  ]);
  if (painted) return;
  try {
    const stats = await fetchAvnuTokenStats(symbol);
    const book = bookFromPrice(
      stats.starknet.usd,
      Math.max(stats.starknet.usdTradingVolume24h / 48, 4_000),
    );
    if (book) onBook(book, 1);
  } catch {
    // DexScreener and CoinMarketCap already had a chance to paint.
  }
}

export interface SpotMarketStats {
  px: number;
  change24h: number;
  volume: number;
  prevDayPx: number;
}

/** DexScreener price, 24h change, and volume for a Starknet spot market. */
export async function fetchDexMarketStats(symbol: string): Promise<SpotMarketStats | null> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return null;
  const token = norm(asset.token.address);
  const pairs = await fetchDexPairs(symbol);
  const ranked = pairs
    .map((pair) => ({
      pair,
      px: pairPriceUsd(pair, token),
      liq: Number(pair.liquidity?.usd) || 0,
    }))
    .filter((row) => row.px > 0)
    .sort((a, b) => b.liq - a.liq);
  const best = ranked[0];
  if (!best) return null;
  const change24h = Number(best.pair.priceChange?.h24) || 0;
  const volume = ranked.reduce((sum, row) => sum + (Number(row.pair.volume?.h24) || 0), 0);
  const prevDayPx = change24h !== -100 ? best.px / (1 + change24h / 100) : best.px;
  return { px: best.px, change24h, volume, prevDayPx };
}

const CANDLE_SEC: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14_400,
  '1d': 86_400,
};

function candlesFromPrices(points: Array<{ time: number; price: number }>): Candle[] {
  const rows = points
    .filter((point) => Number.isFinite(point.time) && point.price > 0)
    .sort((a, b) => a.time - b.time);
  return rows.map((point, index) => {
    const open = rows[index - 1]?.price ?? point.price;
    const close = point.price;
    return {
      time: point.time,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 0,
    };
  });
}

async function fetchUsdHistory(address: string, interval: string, lookbackMs: number) {
  const bucket = CANDLE_SEC[interval] ?? 900;
  const duration = Math.min(2_592_000, bucket * 120, Math.max(bucket * 8, Math.ceil(lookbackMs / 1000)));
  const response = await fetch(
    `${EKUBO}/tokens/${SN_MAIN}/${address}/price-history?interval=${bucket}&duration=${duration}`,
  );
  if (!response.ok) return [] as Array<{ time: number; price: number }>;
  const body = (await response.json()) as { data?: Array<{ start?: string; price?: number }> };
  return (body.data ?? [])
    .map((row) => ({ time: Date.parse(row.start ?? ''), price: Number(row.price) }))
    .filter((row) => Number.isFinite(row.time) && row.price > 0);
}

function priceAt(series: Array<{ time: number; price: number }>, time: number): number {
  let chosen = series[0]?.price ?? 0;
  for (const point of series) {
    if (point.time > time) break;
    chosen = point.price;
  }
  return chosen;
}

async function fetchPairCandles(
  base: string,
  quote: string,
  interval: string,
  lookbackMs: number,
): Promise<Candle[]> {
  const bucket = CANDLE_SEC[interval] ?? 900;
  const end = Math.floor(Date.now() / 1000);
  const start = end - Math.min(bucket * 119, Math.max(bucket * 8, Math.ceil(lookbackMs / 1000)));
  const response = await fetch(
    `${EKUBO}/price/${SN_MAIN}/${base}/${quote}/ohlc?interval=${bucket}&start=${start}&end=${end}`,
  );
  if (!response.ok) return [];
  const body = (await response.json()) as {
    data?: Array<{ start?: string; open?: number; high?: number; low?: number; close?: number; swap_count?: number }>;
  };
  return (body.data ?? [])
    .map((row) => ({
      time: Date.parse(row.start ?? ''),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.swap_count) || 0,
    }))
    .filter((row) => Number.isFinite(row.time) && row.close > 0)
    .sort((a, b) => a.time - b.time);
}

/** Mark, change, and volume from pair history when AVNU stats and DexScreener are unavailable. */
export async function fetchHistoryMarketStats(symbol: string): Promise<SpotMarketStats | null> {
  const candles = await fetchSpotHistoryCandles(symbol, '1h', 24 * 3_600_000);
  const px = candles.at(-1)?.close ?? 0;
  if (!(px > 0)) return null;
  const prevDayPx = candles[0]?.close || px;
  const change24h = prevDayPx ? ((px - prevDayPx) / prevDayPx) * 100 : 0;
  return { px, change24h, volume: 0, prevDayPx };
}

/** Pair price history used when CoinMarketCap and AVNU candles are unavailable. */
export async function fetchSpotHistoryCandles(
  symbol: string,
  interval: string,
  lookbackMs: number,
): Promise<Candle[]> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return [];
  const address = asset.token.address;
  const usd = candlesFromPrices(await fetchUsdHistory(address, interval, lookbackMs));
  if (usd.length) return usd;

  const pair = await fetchPairCandles(address, STRK, interval, lookbackMs);
  if (!pair.length) return [];
  const strk = await fetchUsdHistory(STRK, interval, lookbackMs);
  if (!strk.length) return [];
  return pair
    .map((candle) => {
      const fx = priceAt(strk, candle.time);
      return {
        ...candle,
        open: candle.open * fx,
        high: candle.high * fx,
        low: candle.low * fx,
        close: candle.close * fx,
      };
    })
    .filter((candle) => candle.close > 0);
}

function tradeId(hash: string, stamp: string, size: number): number {
  let h = 2166136261;
  const text = `${hash}:${stamp}:${size}`;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0 || 1;
}

interface PairEvent {
  type?: number;
  timestamp?: string;
  transaction_hash?: string;
  delta0?: string;
  delta1?: string;
}

function decimalsOf(address: string, market: string, marketDecimals: number): number | null {
  if (address === market) return marketDecimals;
  return QUOTE_DECIMALS.get(address) ?? null;
}

function tradesFromEvents(
  events: PairEvent[],
  market: string,
  marketDecimals: number,
  quote: string,
  pair: DexPair | undefined,
): Trade[] {
  const marketIsToken0 = BigInt(market) < BigInt(quote);
  const quoteDecimals = decimalsOf(quote, market, marketDecimals);
  if (quoteDecimals == null) return [];
  const marketDecimalsUsed = decimalsOf(market, market, marketDecimals) ?? marketDecimals;
  const priceUsd = pair ? Number(pair.priceUsd) : 0;
  const priceNative = pair ? Number(pair.priceNative) : 0;
  const marketIsBase = pair?.baseToken?.address ? norm(pair.baseToken.address) === market : true;
  const quoteUsd =
    priceUsd > 0 && priceNative > 0
      ? marketIsBase
        ? priceUsd / priceNative
        : priceUsd
      : 0;

  const trades: Trade[] = [];
  for (const event of events) {
    if (event.type !== 0 || !event.delta0 || !event.delta1 || !event.timestamp) continue;
    const marketDelta = units(marketIsToken0 ? event.delta0 : event.delta1, marketDecimalsUsed);
    const quoteDelta = units(marketIsToken0 ? event.delta1 : event.delta0, quoteDecimals);
    const size = Math.abs(marketDelta);
    const quoteSize = Math.abs(quoteDelta);
    if (!(size > 0) || !(quoteSize > 0)) continue;
    let px = 0;
    if (quoteUsd > 0) px = (quoteSize / size) * quoteUsd;
    else if (priceUsd > 0 && priceNative > 0) px = (quoteSize / size) * (priceUsd / priceNative);
    if (!(px > 0) || !Number.isFinite(px)) continue;
    const reference = marketIsBase ? priceUsd : priceUsd > 0 && priceNative > 0 ? priceUsd / priceNative : 0;
    if (reference > 0 && (px / reference > 8 || reference / px > 8)) continue;
    const time = Date.parse(event.timestamp);
    if (!Number.isFinite(time)) continue;
    trades.push({
      id: tradeId(event.transaction_hash ?? '', event.timestamp, size),
      // A negative pool delta means the market token left the pool, so the taker bought it.
      side: marketDelta < 0 ? 'buy' : 'sell',
      px,
      sz: size,
      time,
    });
  }
  return trades;
}

function findPair(pairs: DexPair[], market: string, quote: string): DexPair | undefined {
  return pairs.find((pair) => {
    const base = pair.baseToken?.address ? norm(pair.baseToken.address) : '';
    const other = pair.quoteToken?.address ? norm(pair.quoteToken.address) : '';
    return (base === market && other === quote) || (base === quote && other === market);
  });
}

async function fetchPairEvents(market: string, quote: string): Promise<PairEvent[]> {
  const response = await fetch(`${EKUBO}/tokens/${SN_MAIN}/${market}/${quote}/events`);
  if (!response.ok) return [];
  const body = (await response.json()) as { data?: PairEvent[] };
  return body.data ?? [];
}

function tradesFromCandles(candles: Candle[]): Trade[] {
  const trades: Trade[] = [];
  for (let i = candles.length - 1; i > 0 && trades.length < 24; i--) {
    const candle = candles[i];
    const prev = candles[i - 1];
    if (!candle || !prev || !(candle.close > 0) || candle.close === prev.close) continue;
    const notional = candle.volume > 0 ? Math.min(Math.abs(candle.volume), 25_000) : 100;
    trades.push({
      id: candle.time + trades.length,
      side: candle.close > prev.close ? 'buy' : 'sell',
      px: candle.close,
      sz: notional / candle.close,
      time: candle.time,
    });
  }
  return trades;
}

async function candleTrades(symbol: string): Promise<Trade[]> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return [];
  try {
    const cmc = await fetchCmcCandles('1m', {
      id: asset.cmcId,
      symbol: asset.cmcId ? undefined : asset.display,
    });
    const trades = tradesFromCandles(cmc.candles);
    if (trades.length) return trades;
  } catch {
    // CoinMarketCap is a backup; AVNU price history is next.
  }
  try {
    const candles = await fetchSpotHistoryCandles(symbol, '1h', 24 * 3_600_000);
    const trades = tradesFromCandles(candles);
    if (trades.length) return trades;
  } catch {
    // Fall through to AVNU price history.
  }
  try {
    const candles = await fetchAvnuCandles('1m', 6 * 3_600_000, symbol);
    return tradesFromCandles(candles);
  } catch {
    return [];
  }
}

/** Recent swaps for the trade tape, with CoinMarketCap and AVNU history as backups. */
export async function fetchBackupTrades(symbol: string): Promise<Trade[]> {
  const asset = avnuSpotAsset(symbol);
  if (!asset) return [];
  const market = norm(asset.token.address);
  let pairs: DexPair[] = [];
  try {
    pairs = await fetchDexPairs(symbol);
  } catch {
    pairs = [];
  }

  const quotes = new Set<string>([norm(USDC_ADDRESS), norm(STRK)]);
  const ranked = [...pairs].sort((a, b) => (Number(b.liquidity?.usd) || 0) - (Number(a.liquidity?.usd) || 0));
  for (const pair of ranked.slice(0, 4)) {
    const base = pair.baseToken?.address ? norm(pair.baseToken.address) : '';
    const quote = pair.quoteToken?.address ? norm(pair.quoteToken.address) : '';
    if (base && base !== market) quotes.add(base);
    if (quote && quote !== market) quotes.add(quote);
  }

  const batches = await Promise.all(
    [...quotes].map(async (quote) => {
      try {
        const events = await fetchPairEvents(market, quote);
        return tradesFromEvents(events, market, asset.token.decimals, quote, findPair(pairs, market, quote));
      } catch {
        return [] as Trade[];
      }
    }),
  );

  const seen = new Set<number>();
  const swaps = batches
    .flat()
    .sort((a, b) => b.time - a.time)
    .filter((trade) => {
      if (seen.has(trade.id)) return false;
      seen.add(trade.id);
      return true;
    })
    .slice(0, TRADE_HISTORY);

  if (swaps.length) return swaps;
  return candleTrades(symbol);
}

function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const pending = run().finally(() => inflight.delete(key));
  inflight.set(key, pending);
  return pending;
}

/** Warm books and trades for every Starknet spot market so the panel can paint immediately. */
export function prefetchAvnuSpotMarkets() {
  for (const asset of AVNU_SPOT_ASSETS) {
    void once(`book:${asset.symbol}`, async () => {
      let rank = 0;
      await fetchFastBooks(asset.symbol, (book, next) => {
        if (next < rank) return;
        rank = next;
        writeCachedBook(asset.symbol, book);
      });
    });
    void once(`trades:${asset.symbol}`, async () => {
      const trades = await fetchBackupTrades(asset.symbol);
      if (trades.length) writeCachedTrades(asset.symbol, trades);
    });
  }
}

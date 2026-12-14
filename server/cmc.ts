import { HttpError } from './http.js';

const CMC_PRO = 'https://pro-api.coinmarketcap.com';
const CMC_DATA = 'https://api.coinmarketcap.com/data-api/v3';
/** Starknet (STRK) on CoinMarketCap. */
export const CMC_STRK_ID = 22691;

const INTERVAL_MAP: Record<string, string> = {
  '1m': '15m',
  '5m': '15m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

/** data-api historical range interval codes. */
const DATA_API_RANGE: Record<string, { range: string; interval: string }> = {
  '1m': { range: '1D', interval: '5m' },
  '5m': { range: '1D', interval: '5m' },
  '15m': { range: '7D', interval: '15m' },
  '1h': { range: '1M', interval: '1h' },
  '4h': { range: '3M', interval: '4h' },
  '1d': { range: '1Y', interval: '1d' },
};

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'public, max-age=30' } });
}

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

function parseProRows(payload: { data?: unknown }): Candle[] {
  const rows = Array.isArray(payload.data)
    ? (payload.data as unknown[])
    : Array.isArray((payload.data as { quotes?: unknown })?.quotes)
      ? ((payload.data as { quotes: unknown[] }).quotes)
      : [];

  return rows.flatMap((row) => {
    if (Array.isArray(row) && row.length >= 7) {
      const [open, high, low, close, volume, , openTime] = row as [
        number,
        number,
        number,
        number,
        number,
        number,
        string,
      ];
      const time = Date.parse(openTime);
      if (!Number.isFinite(time)) return [];
      return [{ time, open, high, low, close, volume: volume ?? 0 }];
    }
    if (row && typeof row === 'object' && 'quote' in row) {
      const q = row as {
        time_open?: string;
        quote?: { USD?: { open: number; high: number; low: number; close: number; volume: number } };
      };
      const usd = q.quote?.USD;
      const time = q.time_open ? Date.parse(q.time_open) : NaN;
      if (!usd || !Number.isFinite(time)) return [];
      return [{ time, open: usd.open, high: usd.high, low: usd.low, close: usd.close, volume: usd.volume ?? 0 }];
    }
    return [];
  });
}

async function fetchProOhlcv(interval: string, count: number, id: string): Promise<Candle[]> {
  const key = process.env.CMC_API_KEY ?? process.env.COINMARKETCAP_API_KEY;
  if (!key) throw new HttpError(401, 'CMC_API_KEY not set');

  const cmcInterval = INTERVAL_MAP[interval] ?? '1h';
  const params = new URLSearchParams({
    id,
    interval: cmcInterval,
    count: String(Math.min(Math.max(count, 10), 500)),
    convert_id: '2781',
  });
  const response = await fetch(`${CMC_PRO}/v2/cryptocurrency/ohlcv/historical?${params}`, {
    headers: { Accept: 'application/json', 'X-CMC_PRO_API_KEY': key },
  });
  const body = (await response.json()) as {
    status?: { error_message?: string };
    data?: unknown;
  };
  if (!response.ok) {
    throw new HttpError(response.status, body.status?.error_message ?? `CMC ${response.status}`);
  }

  // v2: { data: { "<id>": { quotes: [...] } } } or { data: { quotes: [...] } }
  const data = body.data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const byId = (data as Record<string, unknown>)[id] ?? data;
    return parseProRows({ data: byId });
  }
  return parseProRows(body);
}

/** Keyless CoinMarketCap website data-api (same source as cmc.com charts). */
async function fetchDataApiOhlcv(interval: string, id: string): Promise<Candle[]> {
  const map = DATA_API_RANGE[interval] ?? DATA_API_RANGE['15m'];
  const params = new URLSearchParams({
    id,
    range: map.range,
    interval: map.interval,
    convertId: '2781',
  });
  const response = await fetch(`${CMC_DATA}/cryptocurrency/detail/chart?${params}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 CircuitX',
    },
  });
  if (!response.ok) throw new HttpError(response.status, `CMC data-api ${response.status}`);
  const body = (await response.json()) as {
    data?: { points?: Record<string, { v?: number[]; c?: number[] }> };
  };
  const points = body.data?.points ?? {};
  // data-api chart points: v = [price, volume, marketCap, …] (no separate OHLC).
  const sorted = Object.entries(points)
    .map(([ts, point]) => {
      const time = Number(ts) * 1000;
      const v = point.v ?? point.c;
      const price = Array.isArray(v) ? Number(v[0]) : NaN;
      const volume = Array.isArray(v) && v.length > 1 ? Number(v[1]) : 0;
      return { time, price, volume };
    })
    .filter((p) => Number.isFinite(p.time) && p.price > 0)
    .sort((a, b) => a.time - b.time);

  return sorted.map((p, i) => {
    const prev = sorted[i - 1]?.price ?? p.price;
    const open = prev;
    const close = p.price;
    return {
      time: p.time,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: p.volume || 0,
    };
  });
}

const CMC_LOGO = 'https://s2.coinmarketcap.com/static/img/coins/64x64';
/** symbol → CMC id (highest-ranked listing wins for shared tickers). */
const logoIds = new Map<string, number>();
let logoMapPromise: Promise<void> | null = null;

async function ensureLogoMap(): Promise<void> {
  if (logoIds.size > 0) return;
  if (!logoMapPromise) {
    logoMapPromise = (async () => {
      // Top ~2k by market cap covers almost all HL crypto tickers without a Pro API key.
      for (let start = 1; start <= 2001; start += 200) {
        const params = new URLSearchParams({
          start: String(start),
          limit: '200',
          sortBy: 'market_cap',
          sortType: 'desc',
          convert: 'USD',
          cryptoType: 'all',
          tagType: 'all',
        });
        const response = await fetch(`${CMC_DATA}/cryptocurrency/listing?${params}`, {
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) break;
        const body = (await response.json()) as {
          data?: { cryptoCurrencyList?: Array<{ id: number; symbol?: string }> };
        };
        const rows = body.data?.cryptoCurrencyList ?? [];
        if (rows.length === 0) break;
        for (const row of rows) {
          const symbol = row.symbol?.trim().toUpperCase();
          if (!symbol || logoIds.has(symbol)) continue;
          logoIds.set(symbol, row.id);
        }
      }
    })().catch((error) => {
      logoMapPromise = null;
      throw error;
    });
  }
  await logoMapPromise;
}

/** GET → CoinMarketCap PNG logo for a ticker (HL SVG backup). */
export async function handleCmcLogo(request: Request): Promise<Response> {
  try {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const symbol = new URL(request.url).searchParams.get('symbol')?.trim().toUpperCase();
    if (!symbol || !/^[\w.-]{1,32}$/.test(symbol)) return json({ error: 'Invalid symbol' }, 400);

    await ensureLogoMap();
    const id = logoIds.get(symbol);
    if (!id) return json({ error: 'Logo not found' }, 404);

    const upstream = await fetch(`${CMC_LOGO}/${id}.png`, { headers: { Accept: 'image/*' } });
    if (!upstream.ok) return json({ error: 'Logo upstream failed' }, 502);
    const bytes = await upstream.arrayBuffer();
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'image/png',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    });
  } catch (error) {
    console.error(error);
    return json({ error: 'CMC logo request failed' }, 502);
  }
}

/** GET → CoinMarketCap spot price used when a Starknet book is still loading. */
export async function handleCmcQuote(request: Request): Promise<Response> {
  try {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const url = new URL(request.url);
    let id = url.searchParams.get('id') ?? '';
    const symbol = url.searchParams.get('symbol')?.trim().toUpperCase() ?? '';
    if (!id && symbol) {
      await ensureLogoMap();
      const found = logoIds.get(symbol) ?? logoIds.get(symbol.replace(/^STRK/, 'STRK'));
      if (found) id = String(found);
    }
    if (!id) return json({ price: 0, volume: 0 });

    const response = await fetch(`${CMC_DATA}/cryptocurrency/detail/lite?id=${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 CircuitX' },
    });
    if (!response.ok) return json({ error: `CMC quote ${response.status}` }, 502);
    const body = (await response.json()) as {
      data?: { statistics?: { price?: number }; volume?: number };
    };
    return json({
      id: Number(id),
      price: Number(body.data?.statistics?.price) || 0,
      volume: Number(body.data?.volume) || 0,
    });
  } catch (error) {
    console.error(error);
    return json({ error: 'CMC quote failed' }, 502);
  }
}

/** GET/POST → CoinMarketCap OHLCV for STRK. */
export async function handleCmcOhlcv(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    let interval = url.searchParams.get('interval') ?? '15m';
    let count = Number(url.searchParams.get('count') ?? 200);
    let id = url.searchParams.get('id') ?? '';
    const symbol = url.searchParams.get('symbol')?.trim().toUpperCase() ?? '';

    if (request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.interval === 'string') interval = body.interval;
      if (typeof body.count === 'number') count = body.count;
      if (typeof body.id === 'string' || typeof body.id === 'number') id = String(body.id);
    } else if (request.method !== 'GET') {
      return json({ error: 'Method not allowed' }, 405);
    }

    if (!id && symbol) {
      await ensureLogoMap();
      const found = logoIds.get(symbol);
      if (!found) return json({ source: 'coinmarketcap', interval, candles: [] });
      id = String(found);
    }
    if (!id) id = String(CMC_STRK_ID);

    let candles: Candle[] = [];
    let source = 'coinmarketcap';

    try {
      candles = await fetchProOhlcv(interval, count, id);
    } catch {
      candles = await fetchDataApiOhlcv(interval, id);
      source = 'coinmarketcap';
    }

    return json({
      source,
      interval: INTERVAL_MAP[interval] ?? interval,
      candles: candles.filter((c) => Number.isFinite(c.time) && c.close > 0),
    });
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'CMC request failed' }, 502);
  }
}

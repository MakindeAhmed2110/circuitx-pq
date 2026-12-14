import type { Candle, CandleInterval } from '../hooks/useMarketData';

const LOOKBACK_MS: Record<CandleInterval, number> = {
  '1m': 6 * 3_600_000,
  '5m': 24 * 3_600_000,
  '15m': 3 * 86_400_000,
  '1h': 14 * 86_400_000,
  '4h': 60 * 86_400_000,
  '1d': 365 * 86_400_000,
};

export async function fetchCmcCandles(
  interval: CandleInterval,
  opts: { id?: number; symbol?: string } = {},
): Promise<{ source: string; candles: Candle[] }> {
  const count = Math.min(400, Math.ceil(LOOKBACK_MS[interval] / intervalMs(interval)) + 5);
  const params = new URLSearchParams({ interval, count: String(count) });
  if (opts.id) params.set('id', String(opts.id));
  else if (opts.symbol) params.set('symbol', opts.symbol);
  else params.set('id', '22691');
  const response = await fetch(`/api/cmc/ohlcv?${params}`);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `CMC ${response.status}`);
  }
  const body = (await response.json()) as { source: string; candles: Candle[] };
  return { source: body.source, candles: body.candles.filter((c) => Number.isFinite(c.time) && c.close > 0) };
}

function intervalMs(interval: CandleInterval): number {
  switch (interval) {
    case '1m':
      return 60_000;
    case '5m':
      return 300_000;
    case '15m':
      return 900_000;
    case '1h':
      return 3_600_000;
    case '4h':
      return 14_400_000;
    case '1d':
      return 86_400_000;
  }
}

export { LOOKBACK_MS as CMC_LOOKBACK_MS };

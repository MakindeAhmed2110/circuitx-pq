import type { Candle, CandleInterval } from '../hooks/useMarketData';

const LOOKBACK_MS: Record<CandleInterval, number> = {
  '1m': 6 * 3_600_000,
  '5m': 24 * 3_600_000,
  '15m': 3 * 86_400_000,
  '1h': 14 * 86_400_000,
  '4h': 60 * 86_400_000,
  '1d': 365 * 86_400_000,
};

export async function fetchCmcCandles(interval: CandleInterval): Promise<{ source: string; candles: Candle[] }> {
  const count = Math.min(400, Math.ceil(LOOKBACK_MS[interval] / intervalMs(interval)) + 5);
  const response = await fetch(`/api/cmc/ohlcv?interval=${interval}&count=${count}&id=22691`);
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

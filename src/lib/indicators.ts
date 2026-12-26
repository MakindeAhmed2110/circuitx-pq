import type { Candle } from '../hooks/useMarketData';

export interface LinePoint {
  time: number;
  value: number;
}

export interface HistPoint {
  time: number;
  value: number;
  color: string;
}

const timeOf = (candle: Candle) => candle.time / 1000;

export function sma(candles: Candle[], period: number): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) out.push({ time: timeOf(candles[i]), value: sum / period });
  }
  return out;
}

export function ema(candles: Candle[], period: number): LinePoint[] {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += candles[i].close;
  prev /= period;
  const out: LinePoint[] = [{ time: timeOf(candles[period - 1]), value: prev }];
  for (let i = period; i < candles.length; i++) {
    prev = candles[i].close * k + prev * (1 - k);
    out.push({ time: timeOf(candles[i]), value: prev });
  }
  return out;
}

/** UTC daily VWAP: typical price × volume, reset at midnight UTC. */
export function vwap(candles: Candle[]): LinePoint[] {
  const out: LinePoint[] = [];
  let pv = 0;
  let vol = 0;
  let day = '';
  for (const candle of candles) {
    const utcDay = new Date(candle.time).toISOString().slice(0, 10);
    if (utcDay !== day) {
      day = utcDay;
      pv = 0;
      vol = 0;
    }
    const typical = (candle.high + candle.low + candle.close) / 3;
    pv += typical * candle.volume;
    vol += candle.volume;
    out.push({ time: timeOf(candle), value: vol ? pv / vol : candle.close });
  }
  return out;
}

export function bollinger(candles: Candle[], period = 20, mult = 2): { upper: LinePoint[]; mid: LinePoint[]; lower: LinePoint[] } {
  const mid: LinePoint[] = [];
  const upper: LinePoint[] = [];
  const lower: LinePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = candles[j].close - mean;
      variance += d * d;
    }
    const sd = Math.sqrt(variance / period);
    const time = timeOf(candles[i]);
    mid.push({ time, value: mean });
    upper.push({ time, value: mean + mult * sd });
    lower.push({ time, value: mean - mult * sd });
  }
  return { upper, mid, lower };
}

/** Wilder RSI. */
export function rsi(candles: Candle[], period = 14): LinePoint[] {
  if (candles.length <= period) return [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  gain /= period;
  loss /= period;
  const out: LinePoint[] = [];
  const push = (i: number) => {
    const rs = loss === 0 ? 100 : gain / loss;
    out.push({ time: timeOf(candles[i]), value: 100 - 100 / (1 + rs) });
  };
  push(period);
  for (let i = period + 1; i < candles.length; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    const up = delta > 0 ? delta : 0;
    const down = delta < 0 ? -delta : 0;
    gain = (gain * (period - 1) + up) / period;
    loss = (loss * (period - 1) + down) / period;
    push(i);
  }
  return out;
}

export function macd(
  candles: Candle[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): { macd: LinePoint[]; signal: LinePoint[]; hist: HistPoint[] } {
  const fastEma = ema(candles, fast);
  const slowEma = ema(candles, slow);
  if (!fastEma.length || !slowEma.length) return { macd: [], signal: [], hist: [] };
  const slowByTime = new Map(slowEma.map((p) => [p.time, p.value]));
  const macdLine: LinePoint[] = [];
  for (const point of fastEma) {
    const slowValue = slowByTime.get(point.time);
    if (slowValue == null) continue;
    macdLine.push({ time: point.time, value: point.value - slowValue });
  }
  if (macdLine.length < signalPeriod) return { macd: macdLine, signal: [], hist: [] };
  const k = 2 / (signalPeriod + 1);
  let prev = 0;
  for (let i = 0; i < signalPeriod; i++) prev += macdLine[i].value;
  prev /= signalPeriod;
  const signal: LinePoint[] = [{ time: macdLine[signalPeriod - 1].time, value: prev }];
  for (let i = signalPeriod; i < macdLine.length; i++) {
    prev = macdLine[i].value * k + prev * (1 - k);
    signal.push({ time: macdLine[i].time, value: prev });
  }
  const signalByTime = new Map(signal.map((p) => [p.time, p.value]));
  const hist: HistPoint[] = [];
  for (const point of macdLine) {
    const sig = signalByTime.get(point.time);
    if (sig == null) continue;
    const value = point.value - sig;
    hist.push({
      time: point.time,
      value,
      color: value >= 0 ? 'rgba(16, 237, 191, 0.55)' : 'rgba(246, 60, 107, 0.55)',
    });
  }
  return { macd: macdLine, signal, hist };
}

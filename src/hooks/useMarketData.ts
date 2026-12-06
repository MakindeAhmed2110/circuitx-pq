import { useEffect, useState } from 'react';
import { info, subscriptions } from '../lib/hyperliquid';
import { num } from '../lib/format';
import { useSubscription } from './useSubscription';

export interface BookLevel {
  px: number;
  sz: number;
  total: number;
}

export interface OrderBook {
  bids: BookLevel[];
  asks: BookLevel[];
  spread: number;
  spreadPct: number;
}

export interface Trade {
  id: number;
  side: 'buy' | 'sell';
  px: number;
  sz: number;
  time: number;
}

export interface AssetCtx {
  markPx: number;
  oraclePx: number;
  midPx: number;
  prevDayPx: number;
  dayNtlVlm: number;
  openInterest: number;
  funding: number;
  premium: number;
}

export type CandleInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const BOOK_DEPTH = 11;
const TRADE_HISTORY = 60;

const INTERVAL_MS: Record<CandleInterval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

function cumulative(levels: { px: string; sz: string }[]): BookLevel[] {
  let total = 0;
  return levels.slice(0, BOOK_DEPTH).map((level) => {
    const sz = num(level.sz);
    total += sz;
    return { px: num(level.px), sz, total };
  });
}

function fromBookEvent(event: { levels: [{ px: string; sz: string }[], { px: string; sz: string }[]] }): OrderBook {
  const [bids, asks] = event.levels;
  const bestBid = num(bids[0]?.px);
  const bestAsk = num(asks[0]?.px);
  const spread = bestBid && bestAsk ? bestAsk - bestBid : 0;
  return {
    bids: cumulative(bids),
    asks: cumulative(asks),
    spread,
    spreadPct: bestAsk ? (spread / bestAsk) * 100 : 0,
  };
}

export function useAssetCtx(coin: string): AssetCtx | null {
  const [ctx, setCtx] = useState<AssetCtx | null>(null);
  useEffect(() => setCtx(null), [coin]);
  useSubscription(
    () =>
      subscriptions.activeAssetCtx({ coin }, (event) => {
        if (!('funding' in event.ctx)) return;
        const c = event.ctx;
        setCtx({
          markPx: num(c.markPx),
          oraclePx: num(c.oraclePx),
          midPx: num(c.midPx ?? c.markPx),
          prevDayPx: num(c.prevDayPx),
          dayNtlVlm: num(c.dayNtlVlm),
          openInterest: num(c.openInterest),
          funding: num(c.funding),
          premium: num(c.premium),
        });
      }),
    [coin],
  );
  return ctx;
}

export function useOrderBook(coin: string, nSigFigs: 2 | 3 | 4 | 5): OrderBook | null {
  const [book, setBook] = useState<OrderBook | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBook(null);
    info
      .l2Book({ coin, nSigFigs })
      .then((snap) => {
        if (!cancelled && snap?.levels) setBook(fromBookEvent(snap));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [coin, nSigFigs]);

  useSubscription(
    () => subscriptions.l2Book({ coin, nSigFigs }, (event) => setBook(fromBookEvent(event))),
    [coin, nSigFigs],
  );
  return book;
}

export function useTrades(coin: string): Trade[] {
  const [trades, setTrades] = useState<Trade[]>([]);

  useEffect(() => {
    let cancelled = false;
    setTrades([]);
    info
      .recentTrades({ coin })
      .then((recent) => {
        if (cancelled) return;
        setTrades((live) => mergeTrades(live, recent.map(toTrade)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [coin]);

  useSubscription(
    () => subscriptions.trades({ coin }, (event) => setTrades((prev) => mergeTrades(event.map(toTrade), prev))),
    [coin],
  );
  return trades;
}

function toTrade(t: { tid: number; side: 'B' | 'A'; px: string; sz: string; time: number }): Trade {
  return { id: t.tid, side: t.side === 'B' ? 'buy' : 'sell', px: num(t.px), sz: num(t.sz), time: t.time };
}

function mergeTrades(newer: Trade[], older: Trade[]): Trade[] {
  const seen = new Set<number>();
  return [...newer, ...older]
    .filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)))
    .sort((a, b) => b.time - a.time)
    .slice(0, TRADE_HISTORY);
}

export function useCandles(coin: string, interval: CandleInterval) {
  const [history, setHistory] = useState<Candle[] | null>(null);
  const [latest, setLatest] = useState<Candle | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setLatest(null);
    const endTime = Date.now();
    info
      .candleSnapshot({ coin, interval, startTime: endTime - INTERVAL_MS[interval] * 400, endTime })
      .then((candles) => !cancelled && setHistory(candles.map(toCandle)))
      .catch(() => !cancelled && setHistory([]));
    return () => {
      cancelled = true;
    };
  }, [coin, interval]);

  useSubscription(() => subscriptions.candle({ coin, interval }, (c) => setLatest(toCandle(c))), [coin, interval]);
  return { history, latest };
}

function toCandle(c: { t: number; o: string; h: string; l: string; c: string; v: string }): Candle {
  return { time: c.t, open: num(c.o), high: num(c.h), low: num(c.l), close: num(c.c), volume: num(c.v) };
}

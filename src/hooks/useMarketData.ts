import { useEffect, useMemo, useState } from 'react';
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

/** Hyperliquid's l2Book WebSocket can go many seconds between pushes, so the REST snapshot is polled too. */
const BOOK_POLL_MS = 700;
/** Hyperliquid prices carry at most 5 significant figures, so only at 5 do raw bbo prices line up with book levels. */
const RAW_SIG_FIGS = 5;

interface RawLevel {
  px: number;
  sz: number;
}

interface RawBook {
  time: number;
  bids: RawLevel[];
  asks: RawLevel[];
}

interface Bbo {
  time: number;
  bid: RawLevel | null;
  ask: RawLevel | null;
}

type WireLevel = { px: string; sz: string };

function toRawBook(event: { time: number; levels: [WireLevel[], WireLevel[]] }): RawBook {
  const parse = (levels: WireLevel[]) => levels.map((l) => ({ px: num(l.px), sz: num(l.sz) }));
  return { time: event.time, bids: parse(event.levels[0]), asks: parse(event.levels[1]) };
}

function cumulative(levels: RawLevel[]): BookLevel[] {
  let total = 0;
  return levels.slice(0, BOOK_DEPTH).map((level) => {
    total += level.sz;
    return { px: level.px, sz: level.sz, total };
  });
}

/** Replaces the top of one side with the newer best price, dropping levels it has crossed. */
function withTop(levels: RawLevel[], top: RawLevel | null, side: 'bid' | 'ask'): RawLevel[] {
  if (!top) return levels;
  const behind = levels.filter((l) => (side === 'bid' ? l.px < top.px : l.px > top.px));
  return [top, ...behind];
}

function composeBook(raw: RawBook, bbo: Bbo | null): OrderBook {
  const fresh = bbo && bbo.time >= raw.time ? bbo : null;
  const bids = cumulative(withTop(raw.bids, fresh?.bid ?? null, 'bid'));
  const asks = cumulative(withTop(raw.asks, fresh?.ask ?? null, 'ask'));
  const bestBid = bids[0]?.px ?? 0;
  const bestAsk = asks[0]?.px ?? 0;
  const spread = bestBid && bestAsk ? bestAsk - bestBid : 0;
  return { bids, asks, spread, spreadPct: bestAsk ? (spread / bestAsk) * 100 : 0 };
}

export function useAssetCtx(coin: string): AssetCtx | null {
  const [ctx, setCtx] = useState<AssetCtx | null>(null);
  useEffect(() => setCtx(null), [coin]);
  useSubscription(
    () =>
      subscriptions.activeAssetCtx({ coin }, (event) => {
        if (!coin) return;
        const c = event.ctx;
        const perp = 'funding' in c;
        setCtx({
          markPx: num(c.markPx),
          oraclePx: perp ? num(c.oraclePx) : num(c.markPx),
          midPx: num(c.midPx ?? c.markPx),
          prevDayPx: num(c.prevDayPx),
          dayNtlVlm: num(c.dayNtlVlm),
          openInterest: perp ? num(c.openInterest) : 0,
          funding: perp ? num(c.funding) : 0,
          premium: perp ? num(c.premium) : 0,
        });
      }),
    [coin],
  );
  return ctx;
}

export function useOrderBook(coin: string, nSigFigs: 2 | 3 | 4 | 5): OrderBook | null {
  const [raw, setRaw] = useState<RawBook | null>(null);
  const [bbo, setBbo] = useState<Bbo | null>(null);
  const keep = (next: RawBook) => setRaw((current) => (current && current.time > next.time ? current : next));

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    setRaw(null);
    setBbo(null);

    const poll = async () => {
      if (document.visibilityState === 'visible') {
        controller = new AbortController();
        try {
          const snap = await info.l2Book({ coin, nSigFigs }, controller.signal);
          if (!cancelled && snap?.levels) keep(toRawBook(snap));
        } catch {
          // A missed poll is covered by the next one and by the WebSocket feeds.
        }
      }
      if (!cancelled) timer = window.setTimeout(poll, BOOK_POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      controller?.abort();
      window.clearTimeout(timer);
    };
  }, [coin, nSigFigs]);

  useSubscription(() => subscriptions.l2Book({ coin, nSigFigs }, (event) => keep(toRawBook(event))), [coin, nSigFigs]);

  useSubscription(
    nSigFigs === RAW_SIG_FIGS
      ? () =>
          subscriptions.bbo({ coin }, (event) => {
            const [bid, ask] = event.bbo;
            setBbo({
              time: event.time,
              bid: bid ? { px: num(bid.px), sz: num(bid.sz) } : null,
              ask: ask ? { px: num(ask.px), sz: num(ask.sz) } : null,
            });
          })
      : null,
    [coin, nSigFigs],
  );

  return useMemo(() => (raw ? composeBook(raw, nSigFigs === RAW_SIG_FIGS ? bbo : null) : null), [raw, bbo, nSigFigs]);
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
    if (!coin) {
      setHistory(null);
      setLatest(null);
      return;
    }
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

  useSubscription(
    coin ? () => subscriptions.candle({ coin, interval }, (c) => setLatest(toCandle(c))) : null,
    [coin, interval],
  );
  return { history, latest };
}

function toCandle(c: { t: number; o: string; h: string; l: string; c: string; v: string }): Candle {
  return { time: c.t, open: num(c.o), high: num(c.h), low: num(c.l), close: num(c.c), volume: num(c.v) };
}

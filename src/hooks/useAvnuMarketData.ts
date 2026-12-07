import { useEffect, useRef, useState } from 'react';
import type { OrderBook, Trade } from './useMarketData';
import type { Candle, CandleInterval } from './useMarketData';
import { fetchAvnuCandles, fetchAvnuMid, fetchAvnuOrderBook, midToTrade } from '../services/avnuMarket';
import { CMC_LOOKBACK_MS, fetchCmcCandles } from '../services/cmc';

const BOOK_MS = 8_000;
const TRADE_POLL_MS = 4_000;
const TRADE_HISTORY = 60;

export function useAvnuOrderBook(): OrderBook | null {
  const [book, setBook] = useState<OrderBook | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchAvnuOrderBook()
        .then((next) => !cancelled && setBook(next))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, BOOK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return book;
}

/** AVNU mid-derived buys/sells — aggregator has no public trade tape. */
export function useAvnuTrades(): Trade[] {
  const [avnuTrades, setAvnuTrades] = useState<Trade[]>([]);
  const prevMid = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchAvnuMid()
        .then((mid) => {
          if (cancelled) return;
          const print = midToTrade(prevMid.current, mid);
          prevMid.current = mid;
          if (print) {
            setAvnuTrades((prev) => [print, ...prev].slice(0, TRADE_HISTORY));
          }
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, TRADE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return avnuTrades;
}

export function useStrkCandles(
  interval: CandleInterval,
  enabled = true,
): {
  history: Candle[] | null;
  latest: Candle | null;
  source: 'coinmarketcap' | 'avnu' | null;
} {
  const [history, setHistory] = useState<Candle[] | null>(null);
  const [latest, setLatest] = useState<Candle | null>(null);
  const [source, setSource] = useState<'coinmarketcap' | 'avnu' | null>(null);

  useEffect(() => {
    if (!enabled) {
      setHistory(null);
      setLatest(null);
      setSource(null);
      return;
    }
    let cancelled = false;
    setHistory(null);
    setLatest(null);
    setSource(null);

    const load = async () => {
      try {
        const cmc = await fetchCmcCandles(interval);
        if (cancelled) return;
        if (cmc.candles.length) {
          setHistory(cmc.candles);
          setLatest(cmc.candles.at(-1) ?? null);
          setSource('coinmarketcap');
          return;
        }
      } catch {
        // Fall through to AVNU impulse candles.
      }
      try {
        const candles = await fetchAvnuCandles(interval, CMC_LOOKBACK_MS[interval]);
        if (cancelled) return;
        setHistory(candles);
        setLatest(candles.at(-1) ?? null);
        setSource('avnu');
      } catch {
        if (!cancelled) setHistory([]);
      }
    };

    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [interval, enabled]);

  return { history, latest, source };
}

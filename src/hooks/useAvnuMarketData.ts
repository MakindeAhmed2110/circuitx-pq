import { useEffect, useState } from 'react';
import type { OrderBook, Trade } from './useMarketData';
import type { Candle, CandleInterval } from './useMarketData';
import { fetchAvnuCandles, fetchAvnuOrderBook } from '../services/avnuMarket';
import { CMC_LOOKBACK_MS, fetchCmcCandles } from '../services/cmc';
import {
  bookMid,
  fetchBackupTrades,
  fetchFastBooks,
  fetchSpotHistoryCandles,
  readCachedBook,
  readCachedTrades,
  writeCachedBook,
  writeCachedTrades,
} from '../services/spotBackup';
import { avnuSpotAsset } from '../lib/avnuSpot';

const BOOK_MS = 8_000;
const TRADE_POLL_MS = 4_000;
const TRADE_HISTORY = 60;

export function useAvnuOrderBook(symbol: string): OrderBook | null {
  const [book, setBook] = useState<OrderBook | null>(() => readCachedBook(symbol));
  useEffect(() => {
    let cancelled = false;
    let rank = readCachedBook(symbol) ? 0.5 : 0;
    setBook(readCachedBook(symbol));

    const publish = (next: OrderBook, nextRank: number) => {
      if (cancelled || nextRank < rank) return;
      if (!next.bids.length && !next.asks.length) return;
      rank = nextRank;
      writeCachedBook(symbol, next);
      setBook(next);
    };

    void fetchFastBooks(symbol, (next, nextRank) => publish(next, nextRank));

    const load = () =>
      fetchAvnuOrderBook(symbol, {
        knownMid: bookMid(readCachedBook(symbol)),
        onPartial: (next) => publish(next, 3),
      })
        .then((next) => publish(next, 3))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, BOOK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbol]);
  return book;
}

/** Recent spot prints from pair swaps, with CoinMarketCap and AVNU history as backups. */
export function useAvnuTrades(symbol: string): Trade[] {
  const [trades, setTrades] = useState<Trade[]>(() => readCachedTrades(symbol));

  useEffect(() => {
    let cancelled = false;
    setTrades(readCachedTrades(symbol));

    const load = () =>
      fetchBackupTrades(symbol)
        .then((next) => {
          if (cancelled || !next.length) return;
          setTrades((prev) => {
            const seen = new Set(next.map((trade) => trade.id));
            const merged = [...next, ...prev.filter((trade) => !seen.has(trade.id))]
              .sort((a, b) => b.time - a.time)
              .slice(0, TRADE_HISTORY);
            writeCachedTrades(symbol, merged);
            return merged;
          });
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, TRADE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbol]);

  return trades;
}

export function useStrkCandles(
  interval: CandleInterval,
  enabled = true,
  symbol = 'STRK',
): {
  history: Candle[] | null;
  latest: Candle | null;
  source: 'coinmarketcap' | 'avnu' | 'history' | null;
} {
  const [history, setHistory] = useState<Candle[] | null>(null);
  const [latest, setLatest] = useState<Candle | null>(null);
  const [source, setSource] = useState<'coinmarketcap' | 'avnu' | 'history' | null>(null);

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

    const apply = (candles: Candle[], nextSource: 'coinmarketcap' | 'avnu' | 'history') => {
      setHistory(candles);
      setLatest(candles.at(-1) ?? null);
      setSource(nextSource);
    };

    const load = async () => {
      const asset = avnuSpotAsset(symbol);
      if (asset?.cmcId) {
        try {
          const cmc = await fetchCmcCandles(interval, { id: asset.cmcId });
          if (cancelled) return;
          if (cmc.candles.length) {
            apply(cmc.candles, 'coinmarketcap');
            return;
          }
        } catch {
          // Fall through to AVNU impulse candles.
        }
      }
      try {
        const candles = await fetchAvnuCandles(interval, CMC_LOOKBACK_MS[interval], symbol);
        if (cancelled) return;
        if (candles.length) {
          apply(candles, 'avnu');
          return;
        }
      } catch {
        // AVNU candles are rate-limited at times; pair history is the backup.
      }
      try {
        const candles = await fetchSpotHistoryCandles(symbol, interval, CMC_LOOKBACK_MS[interval]);
        if (cancelled) return;
        if (candles.length) {
          apply(candles, 'history');
          return;
        }
      } catch {
        // Keep the last good chart if every source is empty.
      }
      if (!cancelled) {
        setHistory((prev) => (prev?.length ? prev : []));
      }
    };

    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [interval, enabled, symbol]);

  return { history, latest, source };
}

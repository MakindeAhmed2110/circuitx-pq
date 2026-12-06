import { createContext, useContext } from 'react';

export type MarketCategory = 'crypto' | 'stocks' | 'tradfi';

export interface Market {
  /** Hyperliquid coin id; builder-deployed markets are prefixed with their dex, e.g. `xyz:TSLA`. */
  coin: string;
  /** Ticker without the dex prefix. */
  symbol: string;
  dex: string;
  category: MarketCategory;
  /** Asset id used by the exchange API. */
  index: number;
  szDecimals: number;
  maxLeverage: number;
  onlyIsolated: boolean;
  markPx: number;
  midPx: number;
  oraclePx: number;
  prevDayPx: number;
  change24h: number;
  dayNtlVlm: number;
  openInterestUsd: number;
  funding: number;
}

export interface MarketsState {
  markets: Market[];
  byCoin: Map<string, Market>;
  loading: boolean;
  error: string | null;
}

export const MarketsContext = createContext<MarketsState | null>(null);

export function useMarkets(): MarketsState {
  const state = useContext(MarketsContext);
  if (!state) throw new Error('useMarkets must be used inside <MarketsProvider>');
  return state;
}

import { createContext, useContext } from 'react';

export type MarketCategory = 'crypto' | 'stocks' | 'tradfi';
export type Product = 'perp' | 'spot';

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

export type SpotVenue = 'hyperliquid' | 'avnu';

/** Spot pair: Hyperliquid CLOB or Starknet AVNU spot. */
export interface SpotMarket {
  /** Order-book coin: `PURR/USDC` / `@<index>` on HL, or `avnu:STRK` on Starknet. */
  coin: string;
  /** Base ticker, e.g. `HYPE` or `STRK`. AVNU route keys are uppercase (`STRKBTC`). */
  symbol: string;
  /** UI ticker when it differs from the route key, e.g. `strkBTC`. */
  display?: string;
  base: string;
  quote: string;
  venue: SpotVenue;
  /** Exchange asset id (`10000 + spotInfo.index`). Unused for AVNU. */
  index: number;
  baseToken: number;
  szDecimals: number;
  markPx: number;
  midPx: number;
  prevDayPx: number;
  change24h: number;
  dayNtlVlm: number;
}

export interface MarketsState {
  markets: Market[];
  byCoin: Map<string, Market>;
  spotMarkets: SpotMarket[];
  spotByCoin: Map<string, SpotMarket>;
  loading: boolean;
  error: string | null;
}

export const MarketsContext = createContext<MarketsState | null>(null);

export function useMarkets(): MarketsState {
  const state = useContext(MarketsContext);
  if (!state) throw new Error('useMarkets must be used inside <MarketsProvider>');
  return state;
}

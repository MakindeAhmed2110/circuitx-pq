import { useCallback, useEffect, useState } from 'react';
import { mainnetTokens, type Token, type WalletInterface } from 'starkzap';
import { useMarkets } from '../markets/context';
import { num } from '../lib/format';

export type WalletSymbol = 'USDC' | 'WBTC' | 'STRK' | 'USDT';

export interface WalletToken {
  symbol: WalletSymbol;
  name: string;
  token: Token;
  /** Hyperliquid coin used for the USD price; stablecoins are valued at $1. */
  priceCoin: string | null;
  icon: string;
  displayDecimals: number;
}

export const WALLET_TOKENS: WalletToken[] = [
  { symbol: 'USDC', name: 'USD Coin', token: mainnetTokens.USDC, priceCoin: null, icon: 'USDC', displayDecimals: 2 },
  { symbol: 'WBTC', name: 'Wrapped BTC', token: mainnetTokens.WBTC, priceCoin: 'BTC', icon: 'BTC', displayDecimals: 6 },
  { symbol: 'STRK', name: 'Starknet', token: mainnetTokens.STRK, priceCoin: 'STRK', icon: 'STRK', displayDecimals: 2 },
  { symbol: 'USDT', name: 'Tether USD', token: mainnetTokens.USDT, priceCoin: null, icon: 'USDT', displayDecimals: 2 },
];

const REFRESH_MS = 15_000;

export type Balances = Record<WalletSymbol, number | null>;

const EMPTY: Balances = { USDC: null, WBTC: null, STRK: null, USDT: null };

export function useStarknetBalances(wallet: WalletInterface | null) {
  const { byCoin } = useMarkets();
  const [balances, setBalances] = useState<Balances>(EMPTY);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!wallet) {
      setBalances(EMPTY);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const results = await Promise.allSettled(WALLET_TOKENS.map((t) => wallet.balanceOf(t.token)));
      if (cancelled) return;
      setBalances((previous) => {
        const next = { ...previous };
        WALLET_TOKENS.forEach((t, i) => {
          const result = results[i];
          if (result.status === 'fulfilled') next[t.symbol] = num(result.value.toUnit());
        });
        return next;
      });
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [wallet, tick]);

  const priceOf = useCallback(
    (t: WalletToken) => (t.priceCoin ? (byCoin.get(t.priceCoin)?.midPx ?? 0) : 1),
    [byCoin],
  );

  const totalUsd = WALLET_TOKENS.reduce((sum, t) => sum + (balances[t.symbol] ?? 0) * priceOf(t), 0);
  const loaded = WALLET_TOKENS.some((t) => balances[t.symbol] !== null);

  return { balances, refresh, priceOf, totalUsd, loaded };
}

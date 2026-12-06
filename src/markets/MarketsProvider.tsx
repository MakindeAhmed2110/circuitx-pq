import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { info, subscriptions } from '../lib/hyperliquid';
import { num } from '../lib/format';
import { useSubscription } from '../hooks/useSubscription';
import { MarketsContext, type Market } from './context';

const REFRESH_MS = 15_000;

type MetaAndCtxs = Awaited<ReturnType<typeof info.metaAndAssetCtxs>>;

function buildMarkets([meta, ctxs]: MetaAndCtxs): Market[] {
  return meta.universe.flatMap((asset, index) => {
    const ctx = ctxs[index];
    if (!ctx || asset.isDelisted) return [];
    const markPx = num(ctx.markPx);
    const prevDayPx = num(ctx.prevDayPx);
    return [
      {
        coin: asset.name,
        index,
        szDecimals: asset.szDecimals,
        maxLeverage: asset.maxLeverage,
        onlyIsolated: Boolean(asset.marginMode ?? asset.onlyIsolated),
        markPx,
        midPx: num(ctx.midPx ?? ctx.markPx),
        oraclePx: num(ctx.oraclePx),
        prevDayPx,
        change24h: prevDayPx ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0,
        dayNtlVlm: num(ctx.dayNtlVlm),
        openInterestUsd: num(ctx.openInterest) * markPx,
        funding: num(ctx.funding),
      },
    ];
  });
}

export function MarketsProvider({ children }: { children: ReactNode }) {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [mids, setMids] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      info
        .metaAndAssetCtxs()
        .then((data) => {
          if (cancelled) return;
          setMarkets(buildMarkets(data));
          setError(null);
        })
        .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useSubscription(() => subscriptions.allMids((event) => setMids(event.mids)), []);

  const value = useMemo(() => {
    const live = markets.map((market) => {
      const mid = mids[market.coin];
      return mid ? { ...market, midPx: num(mid) } : market;
    });
    return {
      markets: live,
      byCoin: new Map(live.map((market) => [market.coin, market])),
      loading: markets.length === 0 && !error,
      error,
    };
  }, [markets, mids, error]);

  return <MarketsContext.Provider value={value}>{children}</MarketsContext.Provider>;
}

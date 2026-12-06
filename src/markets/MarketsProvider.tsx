import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { info, subscriptions } from '../lib/hyperliquid';
import { num } from '../lib/format';
import { useSubscription } from '../hooks/useSubscription';
import { MarketsContext, type Market, type MarketCategory } from './context';

const REFRESH_MS = 15_000;

/** Builder-deployed (HIP-3) dex listing stocks, indices, commodities and FX; asset ids start at 100000 + 10000 × its perpDexs index. */
const XYZ_DEX = { name: 'xyz', assetOffset: 110_000 };

const TRADFI_SYMBOLS = new Set([
  'XYZ100', 'SP500', 'JP225', 'KR200', 'NIFTY', 'IBOV', 'DXY', 'VIX', 'VOL',
  'GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM', 'COPPER', 'ALUMINIUM', 'URANIUM',
  'CL', 'BRENTOIL', 'NATGAS', 'HO', 'TTF', 'CORN', 'WHEAT',
  'JPY', 'EUR', 'GBP', 'KRW',
]);

type MetaAndCtxs = Awaited<ReturnType<typeof info.metaAndAssetCtxs>>;

function categoryOf(dex: string, symbol: string): MarketCategory {
  if (!dex) return 'crypto';
  return TRADFI_SYMBOLS.has(symbol) ? 'tradfi' : 'stocks';
}

function buildMarkets([meta, ctxs]: MetaAndCtxs, dex = '', assetOffset = 0): Market[] {
  return meta.universe.flatMap((asset, index) => {
    const ctx = ctxs[index];
    if (!ctx || asset.isDelisted) return [];
    const markPx = num(ctx.markPx);
    const prevDayPx = num(ctx.prevDayPx);
    const symbol = dex ? asset.name.slice(dex.length + 1) : asset.name;
    return [
      {
        coin: asset.name,
        symbol,
        dex,
        category: categoryOf(dex, symbol),
        index: assetOffset + index,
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
  const [builderMids, setBuilderMids] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      Promise.all([
        info.metaAndAssetCtxs(),
        // Builder markets are additive; the crypto list must not fail with them.
        info.metaAndAssetCtxs({ dex: XYZ_DEX.name }).catch(() => null),
      ])
        .then(([main, xyz]) => {
          if (cancelled) return;
          setMarkets([
            ...buildMarkets(main),
            ...(xyz ? buildMarkets(xyz, XYZ_DEX.name, XYZ_DEX.assetOffset) : []),
          ]);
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
  useSubscription(() => subscriptions.allMids({ dex: XYZ_DEX.name }, (event) => setBuilderMids(event.mids)), []);

  const value = useMemo(() => {
    const live = markets.map((market) => {
      const mid = (market.dex ? builderMids : mids)[market.coin];
      return mid ? { ...market, midPx: num(mid) } : market;
    });
    return {
      markets: live,
      byCoin: new Map(live.map((market) => [market.coin, market])),
      loading: markets.length === 0 && !error,
      error,
    };
  }, [markets, mids, builderMids, error]);

  return <MarketsContext.Provider value={value}>{children}</MarketsContext.Provider>;
}

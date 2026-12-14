import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { info, subscriptions } from '../lib/hyperliquid';
import { num } from '../lib/format';
import { useSubscription } from '../hooks/useSubscription';
import { MarketsContext, type Market, type MarketCategory, type SpotMarket } from './context';
import { AVNU_SPOT_ASSETS, isAvnuSpotSymbol } from '../lib/avnuSpot';
import { fetchAvnuTokenStats } from '../services/avnuMarket';
import { fetchDexMarketStats, fetchHistoryMarketStats, prefetchAvnuSpotMarkets } from '../services/spotBackup';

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
type SpotMetaAndCtxs = Awaited<ReturnType<typeof info.spotMetaAndAssetCtxs>>;

/** Spot orders use `10000 + universe[].index`. https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/asset-ids */
const SPOT_ASSET_OFFSET = 10_000;

function buildSpotMarkets([meta, ctxs]: SpotMetaAndCtxs): SpotMarket[] {
  const tokens = new Map(meta.tokens.map((token) => [token.index, token]));
  return meta.universe.flatMap((pair) => {
    const ctx = ctxs[pair.index];
    const base = tokens.get(pair.tokens[0]);
    const quote = tokens.get(pair.tokens[1]);
    if (!ctx || !base || quote?.name !== 'USDC') return [];
    const markPx = num(ctx.markPx);
    const prevDayPx = num(ctx.prevDayPx);
    return [
      {
        coin: pair.name,
        symbol: base.name,
        base: base.name,
        quote: 'USDC',
        venue: 'hyperliquid' as const,
        index: SPOT_ASSET_OFFSET + pair.index,
        baseToken: base.index,
        szDecimals: base.szDecimals,
        markPx,
        midPx: num(ctx.midPx ?? ctx.markPx),
        prevDayPx,
        change24h: prevDayPx ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0,
        dayNtlVlm: num(ctx.dayNtlVlm),
      },
    ];
  });
}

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
  const [spotMarkets, setSpotMarkets] = useState<SpotMarket[]>([]);
  const [mids, setMids] = useState<Record<string, string>>({});
  const [builderMids, setBuilderMids] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [avnuStats, setAvnuStats] = useState<
    Record<string, { px: number; change24h: number; volume: number; prevDayPx: number }>
  >({});

  useEffect(() => {
    prefetchAvnuSpotMarkets();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      Promise.allSettled(
        AVNU_SPOT_ASSETS.map(async (asset) => {
          try {
            const stats = await fetchAvnuTokenStats(asset.symbol);
            const px = stats.starknet.usd;
            if (!(px > 0)) throw new Error('AVNU stats empty');
            const pct = stats.starknet.usdPriceChangePercentage24h ?? 0;
            const prevDayPx = pct !== -100 && px > 0 ? px / (1 + pct / 100) : px;
            return {
              symbol: asset.symbol,
              px,
              change24h: pct,
              volume: stats.starknet.usdTradingVolume24h,
              prevDayPx,
            };
          } catch {
            const backup = (await fetchDexMarketStats(asset.symbol)) ?? (await fetchHistoryMarketStats(asset.symbol));
            if (!backup) throw new Error('Spot stats unavailable');
            return { symbol: asset.symbol, ...backup };
          }
        }),
      ).then((results) => {
        if (cancelled) return;
        setAvnuStats((prev) => {
          const next = { ...prev };
          for (const result of results) {
            if (result.status !== 'fulfilled') continue;
            next[result.value.symbol] = result.value;
          }
          return next;
        });
      });
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      Promise.all([
        info.metaAndAssetCtxs(),
        // Builder markets are additive; the crypto list must not fail with them.
        info.metaAndAssetCtxs({ dex: XYZ_DEX.name }).catch(() => null),
        info.spotMetaAndAssetCtxs().catch(() => null),
      ])
        .then(([main, xyz, spot]) => {
          if (cancelled) return;
          setMarkets([
            ...buildMarkets(main),
            ...(xyz ? buildMarkets(xyz, XYZ_DEX.name, XYZ_DEX.assetOffset) : []),
          ]);
          if (spot) setSpotMarkets(buildSpotMarkets(spot));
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
    // Seed STRK spot from the HL STRK perp as a reference mid until AVNU stats load.
    const strk = live.find((m) => m.coin === 'STRK');
    const avnuSpot: SpotMarket[] = AVNU_SPOT_ASSETS.map((asset) => {
      const stats = avnuStats[asset.symbol];
      const seed = asset.symbol === 'STRK' ? strk : undefined;
      return {
        coin: `avnu:${asset.symbol}`,
        symbol: asset.symbol,
        display: asset.display,
        base: asset.display,
        quote: 'USDC',
        venue: 'avnu' as const,
        index: -1,
        baseToken: -1,
        szDecimals: asset.token.decimals,
        markPx: stats?.px ?? seed?.markPx ?? 0,
        midPx: stats?.px ?? seed?.midPx ?? 0,
        prevDayPx: stats?.prevDayPx ?? seed?.prevDayPx ?? 0,
        change24h: stats?.change24h ?? seed?.change24h ?? 0,
        dayNtlVlm: stats?.volume ?? seed?.dayNtlVlm ?? 0,
      };
    });
    const liveSpot = [
      ...avnuSpot,
      ...spotMarkets
        .filter((market) => !isAvnuSpotSymbol(market.symbol) && market.symbol !== 'strkBTC')
        .map((market) => {
          const mid = mids[market.coin];
          return mid ? { ...market, midPx: num(mid) } : market;
        }),
    ];
    return {
      markets: live,
      byCoin: new Map(live.map((market) => [market.coin, market])),
      spotMarkets: liveSpot,
      spotByCoin: new Map(liveSpot.map((market) => [market.coin, market])),
      loading: markets.length === 0 && !error,
      error,
    };
  }, [markets, spotMarkets, mids, builderMids, error, avnuStats]);

  return <MarketsContext.Provider value={value}>{children}</MarketsContext.Provider>;
}

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import caretDown from '../../assets/icons/caret-down.svg';
import type { Market, SpotMarket } from '../../markets/context';
import type { AssetCtx } from '../../hooks/useMarketData';
import { fetchAvnuTokenStats } from '../../services/avnuMarket';
import { fetchDexMarketStats, fetchHistoryMarketStats } from '../../services/spotBackup';
import { avnuSpotDisplay } from '../../lib/avnuSpot';
import { formatCompactUsd, formatCountdown, formatPercent, formatPrice } from '../../lib/format';
import { CoinIcon } from '../CoinIcon';
import { Flash } from '../Flash';
import { MarketSelector } from './MarketSelector';

interface Stat {
  label: string;
  value: string;
  tone?: 'up' | 'down';
  flash?: number;
  /** Dropped at narrower widths, where the bar shares its row with the asset title. */
  optional?: boolean;
}

function useFundingCountdown(): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const nextHour = Math.ceil(now / 3_600_000) * 3_600_000;
  return formatCountdown(nextHour - now);
}

function StatGroup({ stats }: { stats: Stat[] }) {
  return (
    <div className="stat-group">
      {stats.map((s) => (
        <div key={s.label} className={s.optional ? 'stat optional' : 'stat'}>
          <span className="t-b2 muted">{s.label}</span>
          {s.flash != null ? (
            <Flash value={s.flash} className={`t-h3 ${s.tone ?? ''}`}>
              {s.value}
            </Flash>
          ) : (
            <span className={`t-h3 ${s.tone ?? ''}`}>{s.value}</span>
          )}
        </div>
      ))}
    </div>
  );
}

export function MarketHeader({
  market,
  spot,
  ctx,
}: {
  market: Market | undefined;
  spot?: SpotMarket;
  ctx: AssetCtx | null;
}) {
  const [picking, setPicking] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const countdown = useFundingCountdown();
  const coin = spot?.symbol ?? market?.coin ?? '-';
  const symbol = spot?.display ?? (spot ? avnuSpotDisplay(spot.symbol) : market?.symbol) ?? coin;

  useEffect(() => {
    if (!picking) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setPicking(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setPicking(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [picking]);

  const [avnuVol, setAvnuVol] = useState<number | null>(null);
  const [avnuChangePct, setAvnuChangePct] = useState<number | null>(null);
  const [avnuChangeAbs, setAvnuChangeAbs] = useState<number | null>(null);
  const [avnuPx, setAvnuPx] = useState<number | null>(null);

  useEffect(() => {
    if (spot?.venue !== 'avnu') {
      setAvnuVol(null);
      setAvnuChangePct(null);
      setAvnuChangeAbs(null);
      setAvnuPx(null);
      return;
    }
    let cancelled = false;
    setAvnuVol(null);
    setAvnuChangePct(null);
    setAvnuChangeAbs(null);
    setAvnuPx(null);
    const apply = (px: number, pct: number | null, volume: number) => {
      const abs = pct != null && Number.isFinite(pct) && px > 0 ? px - px / (1 + pct / 100) : null;
      setAvnuPx(px);
      setAvnuVol(volume);
      setAvnuChangePct(pct);
      setAvnuChangeAbs(abs);
    };
    const load = () =>
      fetchAvnuTokenStats(spot.symbol)
        .then((stats) => {
          if (cancelled) return;
          const px = stats.starknet.usd;
          if (!(px > 0)) throw new Error('AVNU stats empty');
          // Impulse `usdPriceChange24h` is the prior mark, not Δ — derive absolute change from %.
          apply(px, stats.starknet.usdPriceChangePercentage24h, stats.starknet.usdTradingVolume24h);
        })
        .catch(() =>
          fetchDexMarketStats(spot.symbol)
            .then((stats) => stats ?? fetchHistoryMarketStats(spot.symbol))
            .then((stats) => {
              if (cancelled || !stats) return;
              apply(stats.px, stats.change24h, stats.volume);
            }),
        )
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [spot?.venue, spot?.symbol]);

  const mark = avnuPx ?? spot?.midPx ?? ctx?.markPx ?? market?.markPx ?? 0;
  const prev = spot?.prevDayPx ?? ctx?.prevDayPx ?? market?.prevDayPx ?? 0;
  const change = avnuChangePct ?? (prev ? ((mark - prev) / prev) * 100 : 0);
  const changeAbs = avnuChangeAbs ?? mark - prev;
  const funding = (ctx?.funding ?? market?.funding ?? 0) * 100;
  const volume = avnuVol ?? spot?.dayNtlVlm ?? ctx?.dayNtlVlm ?? market?.dayNtlVlm ?? 0;

  const marketStats: Stat[] = [
    { label: 'Mark', value: formatPrice(mark), flash: mark },
    { label: 'Oracle', value: formatPrice(ctx?.oraclePx ?? market?.oraclePx), optional: true },
    {
      label: '24h change',
      value: `${formatPrice(changeAbs)}/${formatPercent(change)}`,
      tone: change >= 0 ? 'up' : 'down',
    },
    { label: '24h volume', value: formatCompactUsd(volume), optional: true },
    {
      label: 'Open interest',
      value: formatCompactUsd((ctx?.openInterest ?? 0) * mark || market?.openInterestUsd),
      optional: true,
    },
  ];
  const fundingStats: Stat[] = [
    { label: 'Funding / 1h', value: formatPercent(funding, 4), tone: funding >= 0 ? 'up' : 'down' },
    { label: 'Next funding', value: countdown },
    { label: 'Max leverage', value: market ? `${market.maxLeverage}x` : '-' },
  ];

  return (
    <div className="asset-bar">
      <div className="asset-select" ref={ref}>
        <button
          className="asset-trigger"
          aria-haspopup="listbox"
          aria-expanded={picking}
          onClick={() => setPicking((v) => !v)}
        >
          <CoinIcon coin={spot?.symbol ?? coin} size={48} />
          <span className="asset-titles">
            <span className="asset-title">
              <span className="t-h2">{spot ? `${symbol}-USDC` : `${symbol}-USD`}</span>
              <img src={caretDown} alt="" className={picking ? 'caret open' : 'caret'} />
            </span>
            <span className="asset-sub">
              <span className="t-b3">{symbol}</span>
              <span className="t-b3 muted">{spot?.venue === 'avnu' ? 'Spot · AVNU' : spot ? 'Spot' : 'Perpetual'}</span>
            </span>
          </span>
        </button>
        <AnimatePresence>
          {picking && <MarketSelector current={spot?.coin ?? market?.coin ?? ''} product={spot ? 'spot' : 'perp'} onClose={() => setPicking(false)} />}
        </AnimatePresence>
      </div>

      <div className="stats-scroll">
        <div className="stats-bar">
          <StatGroup stats={spot ? marketStats.filter((s) => s.label !== 'Oracle' && s.label !== 'Open interest') : marketStats} />
          {!spot && (
            <>
              <span className="stats-divider" aria-hidden />
              <StatGroup stats={fundingStats} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

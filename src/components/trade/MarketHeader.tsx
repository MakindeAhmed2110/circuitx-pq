import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import caretDown from '../../assets/icons/caret-down.svg';
import type { Market } from '../../markets/context';
import type { AssetCtx } from '../../hooks/useMarketData';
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

export function MarketHeader({ market, ctx }: { market: Market | undefined; ctx: AssetCtx | null }) {
  const [picking, setPicking] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const countdown = useFundingCountdown();
  const coin = market?.coin ?? '—';
  const symbol = market?.symbol ?? coin;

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

  const mark = ctx?.markPx ?? market?.markPx ?? 0;
  const prev = ctx?.prevDayPx ?? market?.prevDayPx ?? 0;
  const change = prev ? ((mark - prev) / prev) * 100 : 0;
  const funding = (ctx?.funding ?? market?.funding ?? 0) * 100;

  const marketStats: Stat[] = [
    { label: 'Mark', value: formatPrice(mark), flash: mark },
    { label: 'Oracle', value: formatPrice(ctx?.oraclePx ?? market?.oraclePx), optional: true },
    {
      label: '24h change',
      value: `${formatPrice(mark - prev)}/${formatPercent(change)}`,
      tone: change >= 0 ? 'up' : 'down',
    },
    { label: '24h volume', value: formatCompactUsd(ctx?.dayNtlVlm ?? market?.dayNtlVlm), optional: true },
    {
      label: 'Open interest',
      value: formatCompactUsd((ctx?.openInterest ?? 0) * mark || market?.openInterestUsd),
      optional: true,
    },
  ];
  const fundingStats: Stat[] = [
    { label: 'Funding / 1h', value: formatPercent(funding, 4), tone: funding >= 0 ? 'up' : 'down' },
    { label: 'Next funding', value: countdown },
    { label: 'Max leverage', value: market ? `${market.maxLeverage}x` : '—' },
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
          <CoinIcon coin={coin} size={48} />
          <span className="asset-titles">
            <span className="asset-title">
              <span className="t-h2">{symbol}-USD</span>
              <img src={caretDown} alt="" className={picking ? 'caret open' : 'caret'} />
            </span>
            <span className="asset-sub">
              <span className="t-b3">{symbol}</span>
              <span className="t-b3 muted">Perpetual · Hyperliquid</span>
            </span>
          </span>
        </button>
        <AnimatePresence>{picking && <MarketSelector current={coin} onClose={() => setPicking(false)} />}</AnimatePresence>
      </div>

      <div className="stats-scroll">
        <div className="stats-bar">
          <StatGroup stats={marketStats} />
          <span className="stats-divider" aria-hidden />
          <StatGroup stats={fundingStats} />
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import caretDown from '../../assets/icons/caret-down.svg';
import type { Market } from '../../markets/context';
import { useMarkets } from '../../markets/context';
import type { AssetCtx } from '../../hooks/useMarketData';
import { coinToMarket } from '../../lib/hyperliquid';
import { formatCompactUsd, formatCountdown, formatPercent, formatPrice } from '../../lib/format';
import { CoinIcon } from '../CoinIcon';
import { Flash } from '../Flash';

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

function MarketPicker({ current, onClose }: { current: string; onClose: () => void }) {
  const { markets } = useMarkets();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const filtered = useMemo(
    () =>
      markets
        .filter((m) => m.coin.toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => b.dayNtlVlm - a.dayNtlVlm)
        .slice(0, 60),
    [markets, query],
  );

  return (
    <motion.div
      className="market-picker"
      role="listbox"
      initial={{ opacity: 0, y: -4, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.98 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      <input
        autoFocus
        className="picker-search"
        placeholder="Search markets"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="picker-list">
        {filtered.map((m) => (
          <button
            key={m.coin}
            role="option"
            aria-selected={m.coin === current}
            className={m.coin === current ? 'picker-row active' : 'picker-row'}
            onClick={() => {
              navigate(`/trade/${coinToMarket(m.coin)}`);
              onClose();
            }}
          >
            <CoinIcon coin={m.coin} size={28} />
            <span className="picker-name">
              <span className="t-h4">{m.coin}-USD</span>
              <span className="t-b3 muted">
                {m.maxLeverage}x · {formatCompactUsd(m.dayNtlVlm)} vol
              </span>
            </span>
            <span className="picker-price">
              <span className="t-b3">{formatPrice(m.midPx)}</span>
              <span className={`t-b3 ${m.change24h >= 0 ? 'up' : 'down'}`}>{formatPercent(m.change24h)}</span>
            </span>
          </button>
        ))}
      </div>
    </motion.div>
  );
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
              <span className="t-h2">{coin}-USD</span>
              <img src={caretDown} alt="" className={picking ? 'caret open' : 'caret'} />
            </span>
            <span className="asset-sub">
              <span className="t-b3">{coin}</span>
              <span className="t-b3 muted">Perpetual · Hyperliquid</span>
            </span>
          </span>
        </button>
        <AnimatePresence>{picking && <MarketPicker current={coin} onClose={() => setPicking(false)} />}</AnimatePresence>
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

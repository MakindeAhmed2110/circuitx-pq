import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { motion } from 'motion/react';
import { useMarkets, type Market, type MarketCategory } from '../markets/context';
import { CoinIcon } from '../components/CoinIcon';
import { Tabs } from '../components/Tabs';
import { Flash } from '../components/Flash';
import { MarketsHeatmap } from '../components/markets/MarketsHeatmap';
import { coinToMarket, spotToMarket } from '../lib/hyperliquid';
import { formatCompactUsd, formatPercent, formatPrice } from '../lib/format';

type SortKey = 'coin' | 'midPx' | 'change24h' | 'dayNtlVlm' | 'openInterestUsd' | 'funding';
type ViewTab = 'list' | 'heatmap';
type CategoryTab = 'all' | MarketCategory | 'spot';

/** `wide` columns are dropped below the mobile/tablet breakpoint (≤1023px). */
const COLUMNS: { key: SortKey; label: string; wide?: boolean }[] = [
  { key: 'coin', label: 'Market' },
  { key: 'midPx', label: 'Price' },
  { key: 'change24h', label: '24h change' },
  { key: 'dayNtlVlm', label: '24h volume', wide: true },
  { key: 'openInterestUsd', label: 'Open interest', wide: true },
  { key: 'funding', label: 'Funding (1h)', wide: true },
];

const VIEW_TABS: { value: ViewTab; label: string }[] = [
  { value: 'list', label: 'Overview' },
  { value: 'heatmap', label: 'Heatmap' },
];

const CATEGORY_TABS: { value: CategoryTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'crypto', label: 'Crypto' },
  { value: 'stocks', label: 'Stocks' },
  { value: 'tradfi', label: 'TradFi' },
  { value: 'spot', label: 'Spot' },
];

function toCategoryTab(value: string | null): CategoryTab {
  return CATEGORY_TABS.some((t) => t.value === value) ? (value as CategoryTab) : 'all';
}

function toViewTab(value: string | null): ViewTab {
  return value === 'heatmap' ? 'heatmap' : 'list';
}

function toHeatCategory(value: string | null): MarketCategory {
  if (value === 'stocks' || value === 'tradfi' || value === 'crypto') return value;
  return 'crypto';
}

export function MarketsPage() {
  const { markets, spotMarkets, loading } = useMarkets();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = toViewTab(params.get('view'));
  const category = toCategoryTab(params.get('category'));
  const heatCategory = toHeatCategory(params.get('heat') ?? params.get('category'));
  const spotMode = category === 'spot';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'dayNtlVlm', desc: true });

  const setView = (next: ViewTab) => {
    const nextParams = new URLSearchParams(params);
    if (next === 'list') nextParams.delete('view');
    else nextParams.set('view', next);
    if (next === 'heatmap') {
      nextParams.delete('category');
      if (!nextParams.get('heat')) nextParams.set('heat', heatCategory);
    }
    setParams(nextParams, { replace: true });
  };

  const setCategory = (value: CategoryTab) => {
    const nextParams = new URLSearchParams(params);
    nextParams.delete('view');
    if (value === 'all') nextParams.delete('category');
    else nextParams.set('category', value);
    setParams(nextParams, { replace: true });
  };

  const setHeatCategory = (value: MarketCategory) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set('view', 'heatmap');
    nextParams.set('heat', value);
    nextParams.delete('category');
    setParams(nextParams, { replace: true });
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = (category === 'spot' ? [] : markets).filter(
      (m) => (category === 'all' || m.category === category) && m.symbol.toLowerCase().includes(q),
    );
    const dir = sort.desc ? -1 : 1;
    return filtered.sort((a: Market, b: Market) =>
      sort.key === 'coin' ? a.symbol.localeCompare(b.symbol) * dir : (a[sort.key] - b[sort.key]) * dir,
    );
  }, [markets, category, query, sort]);

  const spotRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dir = sort.desc ? -1 : 1;
    const value = (m: (typeof spotMarkets)[number]) =>
      sort.key === 'midPx' || sort.key === 'change24h' || sort.key === 'dayNtlVlm' ? m[sort.key] : 0;
    const sorted = spotMarkets
      .filter((m) => m.symbol.toLowerCase().includes(q) || (m.display ?? '').toLowerCase().includes(q))
      .sort((a, b) => (sort.key === 'coin' ? a.symbol.localeCompare(b.symbol) * dir : (value(a) - value(b)) * dir));
    return [...sorted.filter((m) => m.symbol === 'CUIT'), ...sorted.filter((m) => m.symbol !== 'CUIT')];
  }, [spotMarkets, query, sort]);

  const totals = useMemo(
    () => ({
      volume: (spotMode ? spotMarkets : markets).reduce((sum, m) => sum + m.dayNtlVlm, 0),
      oi: markets.reduce((sum, m) => sum + m.openInterestUsd, 0),
      count: spotMode ? spotMarkets.length : markets.length,
    }),
    [markets, spotMarkets, spotMode],
  );

  return (
    <div className="page">
      <div className="page-head markets-head">
        <div>
          <h1 className="page-title">Markets</h1>
          <p className="muted markets-summary">
            <span>
              {totals.count} markets · {formatCompactUsd(totals.volume)} vol
            </span>
            {!spotMode && (
              <span className="markets-summary-extra">
                {' '}
                · {formatCompactUsd(totals.oi)} open interest
              </span>
            )}
          </p>
        </div>
        {view === 'list' && (
          <input
            className="search"
            placeholder="Search markets"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search markets"
          />
        )}
      </div>

      <Tabs id="markets-view" className="markets-view-tabs" fill={false} tabs={VIEW_TABS} value={view} onChange={setView} />

      {view === 'heatmap' ? (
        <MarketsHeatmap markets={markets} category={heatCategory} onCategoryChange={setHeatCategory} />
      ) : (
        <>
          <Tabs
            id="markets-category"
            className="markets-tabs"
            fill={false}
            tabs={CATEGORY_TABS}
            value={category}
            onChange={setCategory}
          />

          <div className="markets-list">
            <table className="data-table markets-table">
              <thead>
                <tr>
                  {COLUMNS.map((col) => (
                    <th
                      key={col.key}
                      className={`sortable ${sort.key === col.key ? 'active' : ''} ${col.wide ? 'col-wide' : ''}`}
                      onClick={() =>
                        setSort((s) => ({ key: col.key, desc: s.key === col.key ? !s.desc : col.key !== 'coin' }))
                      }
                    >
                      {col.label}
                      {sort.key === col.key && <span className="sort-arrow">{sort.desc ? '↓' : '↑'}</span>}
                    </th>
                  ))}
                  <th className="col-wide" />
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 12 }, (_, i) => (
                    <tr key={i}>
                      <td colSpan={7}>
                        <div className="shimmer row-skeleton" />
                      </td>
                    </tr>
                  ))}
                {spotMode
                  ? spotRows.map((m, i) => (
                      <motion.tr
                        key={m.coin}
                        className="clickable"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 20) * 0.015 }}
                        onClick={() => navigate(`/trade/${spotToMarket(m.symbol)}`)}
                      >
                        <td>
                          <span className="asset-cell">
                            <CoinIcon coin={m.symbol} size={22} />
                            <strong>{m.display ?? m.symbol}-USDC</strong>
                            {m.venue === 'avnu' && <span className="lev-chip">AVNU</span>}
                          </span>
                        </td>
                        <td>
                          <Flash value={m.midPx}>{formatPrice(m.midPx)}</Flash>
                        </td>
                        <td>
                          <span className={`markets-change ${m.change24h >= 0 ? 'up' : 'down'}`}>
                            {formatPercent(m.change24h)}
                          </span>
                          <span className="markets-vol-mobile muted">{formatCompactUsd(m.dayNtlVlm)} vol</span>
                        </td>
                        <td className="col-wide">{formatCompactUsd(m.dayNtlVlm)}</td>
                        <td className="col-wide">—</td>
                        <td className="col-wide">—</td>
                        <td className="col-wide">
                          <span className="row-btn">Trade</span>
                        </td>
                      </motion.tr>
                    ))
                  : rows.map((m, i) => (
                      <motion.tr
                        key={m.coin}
                        className="clickable"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 20) * 0.015 }}
                        onClick={() => navigate(`/trade/${coinToMarket(m.coin)}`)}
                      >
                        <td>
                          <span className="asset-cell">
                            <CoinIcon coin={m.coin} size={22} />
                            <strong>{m.symbol}-USD</strong>
                            <span className="lev-chip">{m.maxLeverage}x</span>
                          </span>
                        </td>
                        <td>
                          <Flash value={m.midPx}>{formatPrice(m.midPx)}</Flash>
                        </td>
                        <td>
                          <span className={`markets-change ${m.change24h >= 0 ? 'up' : 'down'}`}>
                            {formatPercent(m.change24h)}
                          </span>
                          <span className="markets-vol-mobile muted">{formatCompactUsd(m.dayNtlVlm)} vol</span>
                        </td>
                        <td className="col-wide">{formatCompactUsd(m.dayNtlVlm)}</td>
                        <td className="col-wide">{formatCompactUsd(m.openInterestUsd)}</td>
                        <td className={`col-wide ${m.funding >= 0 ? 'up' : 'down'}`}>{formatPercent(m.funding * 100, 4)}</td>
                        <td className="col-wide">
                          <span className="row-btn">Trade</span>
                        </td>
                      </motion.tr>
                    ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

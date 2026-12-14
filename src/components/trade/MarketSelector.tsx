import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import searchIcon from '../../assets/icons/magnifying-glass.svg';
import starIcon from '../../assets/icons/star.svg';
import starFilledIcon from '../../assets/icons/star-filled.svg';
import caretUpDown from '../../assets/icons/caret-up-down.svg';
import { useMarkets, type Market, type MarketCategory, type Product, type SpotMarket } from '../../markets/context';
import { coinToMarket, spotToMarket } from '../../lib/hyperliquid';
import { formatCompactUsd, formatPercent, formatPrice } from '../../lib/format';
import { CoinIcon } from '../CoinIcon';
import { Flash } from '../Flash';

type Tab = 'favourites' | 'all' | MarketCategory;
type SortKey = 'symbol' | 'midPx' | 'change24h' | 'dayNtlVlm';

const TABS: { id: Tab; label: string }[] = [
  { id: 'favourites', label: 'Favourites' },
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'tradfi', label: 'TradFi' },
];

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'symbol', label: 'Market' },
  { key: 'midPx', label: 'Mark price' },
  { key: 'change24h', label: '24h change' },
  { key: 'dayNtlVlm', label: '24h volume' },
];

const FAVOURITES_KEY = 'circuitx.favourites';

const usd = (value: number) => (value ? `$${formatPrice(value)}` : '$0');
const EASE = [0.22, 1, 0.36, 1] as const;

function useFavourites() {
  const [favourites, setFavourites] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FAVOURITES_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = useCallback((coin: string) => {
    setFavourites((current) => {
      const next = new Set(current);
      if (!next.delete(coin)) next.add(coin);
      localStorage.setItem(FAVOURITES_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);
  return { favourites, toggle };
}

function Star({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <motion.button
      type="button"
      className="ms-star"
      aria-pressed={on}
      aria-label={on ? `Remove ${label} from favourites` : `Add ${label} to favourites`}
      whileTap={{ scale: 0.8 }}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.img
          key={on ? 'on' : 'off'}
          src={on ? starFilledIcon : starIcon}
          alt=""
          initial={{ scale: 0.4, rotate: -45, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 22 }}
        />
      </AnimatePresence>
    </motion.button>
  );
}

function MarketRow({
  market,
  spot,
  active,
  favourite,
  order,
  onSelect,
  onToggleFavourite,
}: {
  market: Market | SpotMarket;
  spot: boolean;
  active: boolean;
  favourite: boolean;
  order: number;
  onSelect: () => void;
  onToggleFavourite: () => void;
}) {
  const change = market.midPx - market.prevDayPx;
  const changePct = market.prevDayPx ? (change / market.prevDayPx) * 100 : 0;
  return (
    <motion.div
      role="option"
      tabIndex={0}
      aria-selected={active}
      className={active ? 'ms-row active' : 'ms-row'}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE, delay: Math.min(order, 14) * 0.022 }}
      onClick={onSelect}
      onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onSelect()}
    >
      <span className="ms-market">
        <Star on={favourite} onToggle={onToggleFavourite} label={market.symbol} />
        <CoinIcon coin={spot ? market.symbol : market.coin} size={19} />
        <span className="ms-name">
          {spot ? `${('display' in market && market.display) || market.symbol}-USDC` : `${market.symbol}-PERP`}
        </span>
        {spot && 'venue' in market && market.venue === 'avnu' && <span className="ms-lev">AVNU</span>}
        {!spot && 'maxLeverage' in market && <span className="ms-lev">{market.maxLeverage}x</span>}
      </span>
      <Flash value={market.midPx} className="ms-cell">
        {usd(market.midPx)}
      </Flash>
      <span className={`ms-cell ${change >= 0 ? 'up' : 'down'}`}>
        {change < 0 && '-'}
        {usd(Math.abs(change))}/{formatPercent(changePct, 2, false)}
      </span>
      <span className="ms-cell">{formatCompactUsd(market.dayNtlVlm)}</span>
    </motion.div>
  );
}

export function MarketSelector({ current, product = 'perp', onClose }: { current: string; product?: Product; onClose: () => void }) {
  const { markets, spotMarkets, loading } = useMarkets();
  const navigate = useNavigate();
  const { favourites, toggle } = useFavourites();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'dayNtlVlm', desc: true });

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dir = sort.desc ? -1 : 1;
    const by = <T extends { symbol: string; midPx: number; change24h: number; dayNtlVlm: number }>(list: T[]) =>
      [...list]
        .filter((m) => !q || m.symbol.toLowerCase().includes(q) || ('display' in m && String(m.display ?? '').toLowerCase().includes(q)))
        .sort((a, b) => (sort.key === 'symbol' ? a.symbol.localeCompare(b.symbol) * dir : (a[sort.key] - b[sort.key]) * dir));
    const list: (Market | SpotMarket)[] =
      product === 'spot'
        ? (() => {
            const sorted = by(spotMarkets.filter((m) => tab !== 'favourites' || favourites.has(m.coin)));
            const pinned = sorted.filter((m) => m.symbol === 'CUIT');
            return [...pinned, ...sorted.filter((m) => m.symbol !== 'CUIT')];
          })()
        : by(
            markets.filter((m) => {
              if (tab === 'favourites' && !favourites.has(m.coin)) return false;
              if (tab !== 'favourites' && tab !== 'all' && m.category !== tab) return false;
              return true;
            }),
          );
    return list;
  }, [markets, spotMarkets, favourites, query, tab, sort, product]);

  const select = (market: Market | SpotMarket) => {
    navigate(product === 'spot' ? `/trade/${spotToMarket(market.symbol)}` : `/trade/${coinToMarket(market.coin)}`);
    onClose();
  };

  return (
    <motion.div
      className="market-selector"
      role="dialog"
      aria-label="Select market"
      initial={{ opacity: 0, y: -8, scale: 0.98, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: -6, scale: 0.98, filter: 'blur(4px)' }}
      transition={{ duration: 0.26, ease: EASE }}
    >
      <label className="ms-search">
        <input
          autoFocus
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <img src={searchIcon} alt="" />
      </label>

      <div className="ms-tabs" role="tablist">
        {(product === 'spot' ? TABS.filter((t) => t.id === 'favourites' || t.id === 'all') : TABS).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-label={t.id === 'favourites' ? t.label : undefined}
            className={tab === t.id ? 'ms-tab active' : 'ms-tab'}
            onClick={() => setTab(t.id)}
          >
            {tab === t.id && (
              <motion.span
                layoutId="ms-tab-indicator"
                className="ms-tab-indicator"
                transition={{ type: 'spring', stiffness: 480, damping: 38 }}
              />
            )}
            <span className="ms-tab-label">
              {t.id === 'favourites' ? <img src={tab === t.id ? starFilledIcon : starIcon} alt="" /> : t.label}
            </span>
          </button>
        ))}
      </div>

      <div className="ms-head">
        {COLUMNS.map((col) => (
          <button
            key={col.key}
            type="button"
            className={sort.key === col.key ? 'ms-sort active' : 'ms-sort'}
            onClick={() =>
              setSort((s) => ({ key: col.key, desc: s.key === col.key ? !s.desc : col.key !== 'symbol' }))
            }
          >
            {col.label}
            <img
              src={caretUpDown}
              alt=""
              className={sort.key === col.key ? (sort.desc ? 'desc' : 'asc') : undefined}
            />
          </button>
        ))}
      </div>

      <div className="ms-list" role="listbox">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.18, ease: EASE }}
          >
            {loading &&
              Array.from({ length: 8 }, (_, i) => <div key={i} className="shimmer ms-skeleton" />)}
            {!loading && rows.length === 0 && (
              <p className="ms-empty">
                {tab === 'favourites' && !query
                  ? 'No favourites yet. Star a market to pin it here.'
                  : 'No markets match your search.'}
              </p>
            )}
            {rows.map((m, i) => (
              <MarketRow
                key={m.coin}
                market={m}
                order={i}
                active={m.coin === current || ('symbol' in m && product === 'spot' && m.symbol === current)}
                favourite={favourites.has(m.coin)}
                spot={product === 'spot'}
                onSelect={() => select(m)}
                onToggleFavourite={() => toggle(m.coin)}
              />
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import caretDown from '../../assets/icons/caret-down.svg';
import caretRight from '../../assets/icons/caret-right.svg';
import { Tabs } from '../Tabs';
import { useOrderBook, useTrades, type BookLevel, type Trade } from '../../hooks/useMarketData';
import { formatPrice, formatSize } from '../../lib/format';
import { coinSymbol } from '../../lib/hyperliquid';

type View = 'book' | 'trades';
type Unit = 'coin' | 'usd';

const SIG_FIGS = [5, 4, 3, 2] as const;
const TRADE_ROWS = 14;

function tickFor(price: number, sigFigs: number): number {
  if (!price) return 0;
  return 10 ** (Math.floor(Math.log10(price)) - sigFigs + 1);
}

function formatTick(tick: number): string {
  return tick >= 1 ? tick.toLocaleString('en-US') : tick.toFixed(Math.min(8, Math.ceil(-Math.log10(tick))));
}

function Row({
  level,
  side,
  max,
  unit,
  onPick,
}: {
  level: BookLevel;
  side: 'bid' | 'ask';
  max: number;
  unit: Unit;
  onPick: (px: number) => void;
}) {
  const ask = side === 'ask';
  const previous = useRef(level.sz);
  const [flash, setFlash] = useState<{ id: number; grew: boolean } | null>(null);

  useEffect(() => {
    if (level.sz === previous.current) return;
    setFlash((f) => ({ id: (f?.id ?? 0) + 1, grew: level.sz > previous.current }));
    previous.current = level.sz;
  }, [level.sz]);

  const size = unit === 'usd' ? level.sz * level.px : level.sz;
  const total = unit === 'usd' ? level.total * level.px : level.total;
  const depth = max ? Math.max(2, Math.min(100, (level.total / max) * 100)) : 0;

  return (
    <button className={`book-row ${side}`} onClick={() => onPick(level.px)}>
      <span className="depth-bar" style={{ width: `${depth}%` }} aria-hidden />
      {flash && (
        <span key={flash.id} className={`book-flash ${flash.grew === ask ? 'down' : 'up'}`} aria-hidden />
      )}
      <span className="book-cell t-h4 book-price">{formatPrice(level.px)}</span>
      <span className="book-cell t-h4">{unit === 'usd' ? formatSize(size, 0) : formatSize(size)}</span>
      <span className="book-cell t-h4 end">{unit === 'usd' ? formatSize(total, 0) : formatSize(total)}</span>
    </button>
  );
}

function Spread({ mid, spread, spreadPct }: { mid: number | null; spread: number; spreadPct: number }) {
  const previous = useRef<number | null>(null);
  const [direction, setDirection] = useState<'up' | 'down' | null>(null);

  useEffect(() => {
    if (mid == null) return;
    if (previous.current != null && mid !== previous.current) setDirection(mid > previous.current ? 'up' : 'down');
    previous.current = mid;
  }, [mid]);

  return (
    <div className="book-spread">
      <span className={`t-h4 spread-mid ${direction ?? ''}`}>
        <span className={`spread-arrow ${direction ?? ''}`} aria-hidden>
          ▲
        </span>
        {mid == null ? '—' : formatPrice(mid)}
      </span>
      <span className="t-b2 muted">
        Spread: {mid == null ? '—' : `${formatPrice(spread)} (${spreadPct.toFixed(4)}%)`}
      </span>
    </div>
  );
}

function Book({ coin, refPrice, onPick }: { coin: string; refPrice: number; onPick: (px: number) => void }) {
  const [sigFigs, setSigFigs] = useState<(typeof SIG_FIGS)[number]>(5);
  const [unit, setUnit] = useState<Unit>('coin');
  const [tickOpen, setTickOpen] = useState(false);
  const book = useOrderBook(coin, sigFigs);

  const max = useMemo(
    () => Math.max(book?.bids.at(-1)?.total ?? 0, book?.asks.at(-1)?.total ?? 0),
    [book],
  );
  const asks = useMemo(() => [...(book?.asks ?? [])].reverse(), [book]);
  const bestBid = book?.bids[0]?.px;
  const bestAsk = book?.asks[0]?.px;
  const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : null;

  return (
    <div className="book-body">
      <div className="book-controls">
        <div className="dropdown">
          <button className="dropdown-trigger" onClick={() => setTickOpen((v) => !v)}>
            <span className="t-b1">{formatTick(tickFor(refPrice, sigFigs))}</span>
            <img src={caretDown} alt="" className={tickOpen ? 'caret open' : 'caret'} />
          </button>
          <AnimatePresence>
            {tickOpen && (
              <motion.div
                className="dropdown-menu"
                initial={{ opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
              >
                {SIG_FIGS.map((n) => (
                  <button
                    key={n}
                    className={n === sigFigs ? 'active' : ''}
                    onClick={() => {
                      setSigFigs(n);
                      setTickOpen(false);
                    }}
                  >
                    {formatTick(tickFor(refPrice, n))}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <button className="dropdown-trigger" onClick={() => setUnit((u) => (u === 'coin' ? 'usd' : 'coin'))}>
          <span className="t-b1">{unit === 'coin' ? coin : 'USD'}</span>
          <img src={caretDown} alt="" className="caret" />
        </button>
      </div>

      <div className="glass-head">
        <span className="t-b2 muted">Price</span>
        <span className="t-b2 muted">Size</span>
        <span className="t-b2 muted end">Total</span>
      </div>

      {!book ? (
        <div className="book-empty">
          <span className="t-b2 muted pulse">Connecting to {coinSymbol(coin)}-USD…</span>
        </div>
      ) : (
        <>
          <div className="book-side asks">
            {asks.map((level) => (
              <Row key={level.px} level={level} side="ask" max={max} unit={unit} onPick={onPick} />
            ))}
          </div>
          <Spread mid={mid} spread={book.spread} spreadPct={book.spreadPct} />
          <div className="book-side bids">
            {book.bids.map((level) => (
              <Row key={level.px} level={level} side="bid" max={max} unit={unit} onPick={onPick} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Trades({ coin }: { coin: string }) {
  const trades = useTrades(coin);
  const seen = useRef<Set<number> | null>(null);
  const [fresh, setFresh] = useState<Set<number>>(new Set());

  useEffect(() => {
    seen.current = null;
  }, [coin]);

  useEffect(() => {
    if (!trades.length) return;
    if (!seen.current) {
      seen.current = new Set(trades.map((t) => t.id));
      return;
    }
    const known = seen.current;
    const added = trades.filter((t) => !known.has(t.id)).map((t) => t.id);
    added.forEach((id) => known.add(id));
    if (added.length) setFresh(new Set(added));
  }, [trades]);

  const visible: Trade[] = trades.slice(0, TRADE_ROWS);

  return (
    <div className="book-body">
      <div className="trades-meta">
        <span className="t-b3 muted">{coinSymbol(coin)}-USD</span>
        <span className="live">
          <span className="live-dot">
            <span className={trades.length ? 'live-ping' : ''} />
          </span>
          <span className="t-b3 up">Live</span>
        </span>
      </div>
      <div className="glass-head">
        <span className="t-b2 muted">Price</span>
        <span className="t-b2 muted">Size</span>
        <span className="t-b2 muted end">Time (UTC)</span>
      </div>
      {visible.length === 0 ? (
        <div className="book-empty">
          <span className="t-b2 muted pulse">Waiting for trades…</span>
        </div>
      ) : (
        <div className="trades-list">
          {visible.map((trade) => (
            <div key={trade.id} className={`trade-row ${trade.side}`}>
              {fresh.has(trade.id) && <span className={`book-flash ${trade.side === 'buy' ? 'up' : 'down'}`} aria-hidden />}
              <span className="book-cell t-h4 book-price">{formatPrice(trade.px)}</span>
              <span className="book-cell t-h4">{formatSize(trade.sz)}</span>
              <span className="book-cell t-b2 muted end">{new Date(trade.time).toISOString().slice(11, 19)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function OrderBookPanel({
  coin,
  refPrice,
  onPickPrice,
  collapsed,
  collapsible,
  onToggle,
}: {
  coin: string;
  refPrice: number;
  onPickPrice: (px: number) => void;
  collapsed: boolean;
  /** Beside the chart the book has a fixed width and can fold away; elsewhere it fills its row. */
  collapsible: boolean;
  onToggle: () => void;
}) {
  const [view, setView] = useState<View>('book');
  return (
    <section className={`book-panel ${collapsible ? 'beside' : ''} ${collapsed ? 'collapsed' : ''}`}>
      <div className="book-inner" inert={collapsed}>
        <Tabs
          id="book"
          className="book-tabs"
          tabs={[
            { value: 'book', label: 'Order book' },
            { value: 'trades', label: 'Trades' },
          ]}
          value={view}
          onChange={setView}
        />
        {view === 'book' ? <Book coin={coin} refPrice={refPrice} onPick={onPickPrice} /> : <Trades coin={coin} />}
      </div>
      {collapsible && (
        <button
          className="book-toggle"
          aria-label={collapsed ? 'Show order book' : 'Hide order book'}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <img src={caretRight} alt="" className={collapsed ? 'flipped' : ''} />
        </button>
      )}
    </section>
  );
}

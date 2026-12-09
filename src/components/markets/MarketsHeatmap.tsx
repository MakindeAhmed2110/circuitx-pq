import { useMemo, useRef, useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router';
import type { Market, MarketCategory } from '../../markets/context';
import { squarify } from '../../lib/treemap';
import { coinToMarket } from '../../lib/hyperliquid';
import { formatCompactUsd, formatPercent, formatPrice } from '../../lib/format';
import { CoinIcon } from '../CoinIcon';
import { Tabs } from '../Tabs';

const HEAT_TABS: { value: MarketCategory; label: string }[] = [
  { value: 'crypto', label: 'Crypto' },
  { value: 'stocks', label: 'Stocks' },
  { value: 'tradfi', label: 'TradFi' },
];

const MAX_TILES = 48;
const GAP = 2;

function heatColor(change: number): string {
  // Clamp to ±8% for the color ramp (matches typical crypto day moves).
  const t = Math.max(-1, Math.min(1, change / 8));
  if (t >= 0) {
    const g = Math.round(40 + t * 90);
    return `rgb(${20 + Math.round((1 - t) * 20)}, ${g}, ${55 + Math.round((1 - t) * 20)})`;
  }
  const u = -t;
  const r = Math.round(70 + u * 110);
  return `rgb(${r}, ${28 + Math.round((1 - u) * 18)}, ${40 + Math.round((1 - u) * 20)})`;
}

function weightOf(m: Market): number {
  return Math.max(m.openInterestUsd, m.dayNtlVlm, m.midPx > 0 ? 1 : 0);
}

export function MarketsHeatmap({
  markets,
  category,
  onCategoryChange,
}: {
  markets: Market[];
  category: MarketCategory;
  onCategoryChange: (value: MarketCategory) => void;
}) {
  const navigate = useNavigate();
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const sync = () => setSize({ w: node.clientWidth, h: node.clientHeight });
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const filtered = useMemo(() => {
    return markets
      .filter((m) => m.category === category)
      .map((m) => ({ ...m, id: m.coin, weight: weightOf(m) }))
      .filter((m) => m.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, MAX_TILES);
  }, [markets, category]);

  const totals = useMemo(() => {
    const volume = filtered.reduce((sum, m) => sum + m.dayNtlVlm, 0);
    const oi = filtered.reduce((sum, m) => sum + m.openInterestUsd, 0);
    const avg =
      filtered.length === 0
        ? 0
        : filtered.reduce((sum, m) => sum + m.change24h, 0) / filtered.length;
    return { volume, oi, avg, count: filtered.length };
  }, [filtered]);

  const rects = useMemo(() => {
    if (!size.w || !size.h) return [];
    return squarify(filtered, size.w, size.h);
  }, [filtered, size]);

  const label = category === 'crypto' ? 'Crypto' : category === 'stocks' ? 'Stocks' : 'TradFi';

  return (
    <div className="markets-heatmap">
      <div className="markets-heatmap-toolbar">
        <Tabs
          id="markets-heatmap-cat"
          className="markets-heatmap-slider"
          fill={false}
          tabs={HEAT_TABS}
          value={category}
          onChange={onCategoryChange}
        />
        <span className="markets-heatmap-window t-b3 muted">24H</span>
      </div>

      <div className="markets-heatmap-meta">
        <div>
          <span className="t-b3 muted">{label.toUpperCase()} · OPEN INTEREST</span>
          <strong className="markets-heatmap-cap">{formatCompactUsd(totals.oi || totals.volume)}</strong>
        </div>
        <span className={`markets-heatmap-avg ${totals.avg >= 0 ? 'up' : 'down'}`}>
          {formatPercent(totals.avg)}
        </span>
      </div>

      <div className="markets-heatmap-frame" ref={frame}>
        <AnimatePresence mode="wait">
          <motion.div
            key={category}
            className="markets-heatmap-canvas"
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.99 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {rects.length === 0 ? (
              <div className="markets-heatmap-empty muted">No {label.toLowerCase()} markets yet</div>
            ) : (
              rects.map(({ item, x, y, w, h }, i) => {
                const tileW = Math.max(0, w - GAP);
                const tileH = Math.max(0, h - GAP);
                const showPrice = tileW > 110 && tileH > 64;
                const showChange = tileW > 56 && tileH > 36;
                const showIcon = tileW >= 52 && tileH >= 40;
                const iconSize = tileW > 140 && tileH > 90 ? 22 : tileW > 90 ? 18 : 14;
                return (
                  <motion.button
                    key={item.coin}
                    type="button"
                    className="markets-heatmap-tile"
                    style={{
                      left: x,
                      top: y,
                      width: tileW,
                      height: tileH,
                      background: heatColor(item.change24h),
                    }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: Math.min(i, 24) * 0.012, duration: 0.28 }}
                    onClick={() => navigate(`/trade/${coinToMarket(item.coin)}`)}
                    title={`${item.symbol} ${formatPercent(item.change24h)} · ${formatPrice(item.midPx)}`}
                  >
                    <span className="markets-heatmap-head">
                      {showIcon && <CoinIcon coin={item.coin} size={iconSize} />}
                      <span className="markets-heatmap-symbol">{item.symbol}</span>
                    </span>
                    {showChange && (
                      <span className="markets-heatmap-change">{formatPercent(item.change24h)}</span>
                    )}
                    {showPrice && <span className="markets-heatmap-price">{formatPrice(item.midPx)}</span>}
                  </motion.button>
                );
              })
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="markets-heatmap-legend">
        <span className="down">-8%</span>
        <div className="markets-heatmap-scale" aria-hidden />
        <span className="up">+8%</span>
        <span className="muted markets-heatmap-legend-note">Size = open interest · color = 24h change</span>
      </div>
    </div>
  );
}

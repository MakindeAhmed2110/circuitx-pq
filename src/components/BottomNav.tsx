import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { motion } from 'motion/react';
import type { MarketCategory } from '../markets/context';

type Icon = (props: { active: boolean }) => ReactNode;

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const PerpsIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <path d="M6 3v3M6 16v5M18 3v5M18 18v3M12 5v4M12 17v2" {...stroke} />
    <rect x="3.8" y="6" width="4.4" height="10" rx="1" {...stroke} fill={active ? 'currentColor' : 'none'} />
    <rect x="9.8" y="9" width="4.4" height="8" rx="1" {...stroke} />
    <rect x="15.8" y="8" width="4.4" height="10" rx="1" {...stroke} fill={active ? 'currentColor' : 'none'} />
  </svg>
);

const MarketsIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="12" r="8.5" {...stroke} />
    <path d="M3.5 12h3.2l2-4.5 3.3 9 2.2-6 1.4 1.5h4.9" {...stroke} />
    {active && <circle cx="12" cy="12" r="2" fill="currentColor" opacity="0.35" />}
  </svg>
);

const StocksIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <path d="M3.5 20.5h17" {...stroke} />
    <path d="M6 20.5v-5M10.5 20.5v-8M15 20.5V14M19.5 20.5V9" {...stroke} strokeWidth={active ? 2.4 : 1.6} />
    <path d="M4.5 11.5 9.5 7l4 3.5 6-6.5" {...stroke} />
    <path d="M16 4h3.5v3.5" {...stroke} />
  </svg>
);

const TradFiIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <path d="M3.5 9.5 12 4l8.5 5.5z" {...stroke} fill={active ? 'currentColor' : 'none'} />
    <path d="M5.5 10.5v7M9.8 10.5v7M14.2 10.5v7M18.5 10.5v7M3.5 20h17" {...stroke} />
  </svg>
);

const AccountIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <rect x="4" y="3.5" width="16" height="17" rx="3" {...stroke} />
    <circle cx="12" cy="10" r="2.8" {...stroke} fill={active ? 'currentColor' : 'none'} />
    <path d="M7.5 17c.9-2 2.5-3 4.5-3s3.6 1 4.5 3" {...stroke} />
  </svg>
);

const DocsIcon: Icon = ({ active }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
    <path d="M7 3.5h7.5L19 8v12.5H7z" {...stroke} fill={active ? 'currentColor' : 'none'} fillOpacity={active ? 0.12 : 0} />
    <path d="M14.5 3.5V8H19" {...stroke} />
    <path d="M10 12h6M10 15.5h6M10 19h3.5" {...stroke} />
  </svg>
);

interface Item {
  id: string;
  label: string;
  to: string;
  Icon: Icon;
  isActive: (section: string, category: string | null, spot: boolean) => boolean;
}

const marketsTab = (category: MarketCategory) => (section: string, current: string | null) =>
  section === 'markets' && current === category;

const ITEMS: Item[] = [
  { id: 'perps', label: 'Perps', to: '/trade', Icon: PerpsIcon, isActive: (s, _c, spot) => (s === 'trade' || s === '') && !spot },
  { id: 'spot', label: 'Spot', to: '/trade/STRK-USDC', Icon: MarketsIcon, isActive: (_s, _c, spot) => spot },
  {
    id: 'markets',
    label: 'Markets',
    to: '/markets',
    Icon: MarketsIcon,
    isActive: (s, c) => s === 'markets' && (c === null || c === 'crypto' || c === 'spot'),
  },
  { id: 'stocks', label: 'Stocks', to: '/markets?category=stocks', Icon: StocksIcon, isActive: marketsTab('stocks') },
  { id: 'tradfi', label: 'TradFi', to: '/markets?category=tradfi', Icon: TradFiIcon, isActive: marketsTab('tradfi') },
  { id: 'docs', label: 'Docs', to: '/docs', Icon: DocsIcon, isActive: (s) => s === 'docs' },
  { id: 'account', label: 'Account', to: '/portfolio', Icon: AccountIcon, isActive: (s) => s === 'portfolio' },
];

export function BottomNav() {
  const { pathname, search } = useLocation();
  const section = pathname.split('/')[1] ?? '';
  const category = new URLSearchParams(search).get('category');
  const spot = /-USDC$/i.test(pathname);

  return (
    <nav className="bottom-nav" aria-label="Primary">
      {ITEMS.map(({ id, label, to, Icon, isActive }) => {
        const active = isActive(section, category, spot);
        return (
          <Link key={id} to={to} className={active ? 'bn-item active' : 'bn-item'} aria-current={active ? 'page' : undefined}>
            {active && (
              <motion.span
                layoutId="bottom-nav-glow"
                className="bn-glow"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            <motion.span
              className="bn-icon"
              animate={{ y: active ? -2 : 0, scale: active ? 1.08 : 1 }}
              whileTap={{ scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 500, damping: 28 }}
            >
              <Icon active={active} />
            </motion.span>
            <span className="bn-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

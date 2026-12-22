import { useCallback, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { BottomNav } from '../components/BottomNav';
import { ConnectButton } from '../components/ConnectButton';
import { SupportModal } from '../components/SupportModal';
import { TermsModal } from '../components/TermsModal';
import { Toaster } from '../components/Toaster';
import { useMarkets } from '../markets/context';

const NAV = [
  { to: '/trade', label: 'Perps' },
  { to: '/trade/STRK-USDC', label: 'Spot' },
  { to: '/markets', label: 'Markets' },
  { to: '/portfolio', label: 'Portfolio' },
  { to: '/referrals', label: 'Referrals' },
  { to: '/tokenomics', label: 'Tokenomics' },
  { to: '/docs', label: 'Docs' },
];

function Footer({ onSupport }: { onSupport: () => void }) {
  const { error, loading } = useMarkets();
  const online = !error && !loading;
  return (
    <footer className="footer">
      <span className={online ? 'status-badge' : 'status-badge offline'}>
        <span className="status-dot" />
        <span className="t-b3">{online ? 'online' : loading ? 'syncing' : 'offline'}</span>
      </span>
      <span className="footer-links">
        <Link to="/markets" className="t-b3 muted">
          Markets
        </Link>
        <Link to="/portfolio" className="t-b3 muted">
          Portfolio
        </Link>
        <Link to="/referrals" className="t-b3 muted">
          Referrals
        </Link>
        <Link to="/tokenomics" className="t-b3 muted">
          Tokenomics
        </Link>
        <Link to="/docs" className="t-b3 muted">
          Docs
        </Link>
        <Link to="/terms" className="t-b3 muted">
          Terms
        </Link>
        <Link to="/privacy" className="t-b3 muted">
          Privacy
        </Link>
        <button type="button" className="t-b3 muted footer-support" onClick={onSupport}>
          Support
        </button>
        <span className="t-b2 muted">Powered by CircuitX v1.0</span>
      </span>
    </footer>
  );
}

export function RootLayout() {
  const { pathname } = useLocation();
  const section = pathname.split('/')[1] ?? '';
  const spot = /-USDC$/i.test(pathname);
  const [supportOpen, setSupportOpen] = useState(false);
  const openSupport = useCallback(() => setSupportOpen(true), []);
  const closeSupport = useCallback(() => setSupportOpen(false), []);

  return (
    <div className="layout">
      <header className="topnav">
        <div className="topnav-start">
          <Link to="/" className="brand" aria-label="CircuitX home">
            <img src="/favicon-512.png" alt="" className="brand-mark" />
            <span className="brand-name">CircuitX</span>
          </Link>
          <nav className="nav">
            {NAV.map(({ to, label }) => {
              const active =
                label === 'Spot'
                  ? spot
                  : label === 'Perps'
                    ? section === 'trade' && !spot
                    : label === 'Markets'
                      ? section === 'markets'
                      : label === 'Portfolio'
                        ? section === 'portfolio'
                        : label === 'Referrals'
                          ? section === 'referrals'
                          : label === 'Tokenomics'
                            ? section === 'tokenomics'
                            : label === 'Docs'
                            ? section === 'docs'
                            : false;
              return (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => ((active ?? isActive) ? 'nav-link t-b2 active' : 'nav-link t-b2')}
              >
                {() => (
                  <>
                    {label}
                    {active && (
                      <motion.span layoutId="nav-underline" className="nav-underline" transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
                    )}
                  </>
                )}
              </NavLink>
            );
            })}
          </nav>
        </div>
        <div className="topnav-end">
          <ConnectButton />
        </div>
      </header>
      <motion.main
        key={section}
        className={section === 'trade' || section === 'spot' || section === '' ? 'main fixed' : 'main'}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <Outlet />
      </motion.main>
      <Footer onSupport={openSupport} />
      <BottomNav />
      <SupportModal open={supportOpen} onClose={closeSupport} />
      <TermsModal />
      <Toaster />
    </div>
  );
}

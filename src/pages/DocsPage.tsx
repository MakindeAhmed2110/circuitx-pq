import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { SUPPORT_EMAIL, SUPPORT_MAILTO, SUPPORT_X_HANDLE, SUPPORT_X_URL } from '../lib/support';

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'getting-started', label: 'Getting started' },
  { id: 'deposit', label: 'Deposit' },
  { id: 'trading', label: 'Trading' },
  { id: 'markets', label: 'Markets' },
  { id: 'withdraw', label: 'Withdraw' },
  { id: 'roadmap', label: 'Post-quantum' },
  { id: 'support', label: 'Support' },
] as const;

export function DocsPage() {
  const [active, setActive] = useState<string>(SECTIONS[0].id);

  useEffect(() => {
    document.title = 'Docs · CircuitX';
    const nodes = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    if (!nodes.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target.id) setActive(visible.target.id);
      },
      { rootMargin: '-20% 0px -60% 0px', threshold: [0.1, 0.4, 0.7] },
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, []);

  const jump = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="page docs-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Docs</h1>
          <p className="muted">How to use CircuitX — deposits, trading, and what is coming next.</p>
        </div>
      </div>

      <div className="docs-layout">
        <aside className="docs-sidebar glass-card">
          <p className="docs-sidebar-title t-b2 muted">On this page</p>
          <nav className="docs-side-nav" aria-label="Docs sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={active === s.id ? 'docs-side-link active' : 'docs-side-link'}
                onClick={() => jump(s.id)}
              >
                {s.label}
              </button>
            ))}
          </nav>
        </aside>

        <div className="docs-body">
          <section id="overview" className="docs-section glass-card">
            <h2>Overview</h2>
            <p>
              CircuitX is a perpetual futures and spot trading app. Deposit USDC from Starknet, trade crypto,
              stocks, and TradFi perps, or buy and sell spot pairs, then withdraw back to Starknet.
            </p>
            <p>
              The product is built toward post-quantum foundations on Starknet. A native post-quantum Starknet
              testnet deployment is coming soon.
            </p>
          </section>

          <section id="getting-started" className="docs-section glass-card">
            <h2>Getting started</h2>
            <ol>
              <li>
                Open CircuitX and click <strong>Connect wallet</strong>.
              </li>
              <li>
                Sign in with email, an EVM wallet, a Solana wallet, or a Starknet wallet (Bramble, OKX, Ready,
                Braavos, Argent). Starknet-wallet login keeps your existing Starknet address as the funds wallet. Email,
                EVM, and Solana logins generate a new Starknet funds wallet plus a pegged trading account — if
                your Starknet account already lives in OKX, choose <strong>Starknet wallet</strong>, not EVM.
                Solana logins can deposit USDC from Solana into trading via Layerswap and withdraw back to the
                same Solana wallet.
              </li>
              <li>
                Keep a little <strong>STRK</strong> on Starknet for network fees.
              </li>
              <li>
                Fund your account with <strong>USDC</strong> from your Starknet wallet (see Deposit).
              </li>
              <li>
                Open <Link to="/trade">Perps</Link> or <Link to="/trade/STRK-USDC">Spot</Link> (STRK via AVNU) and place a trade.
              </li>
            </ol>
          </section>

          <section id="deposit" className="docs-section glass-card">
            <h2>Deposit</h2>
            <p>
              Deposits move USDC from your Starknet wallet into your CircuitX trading balance so you can open
              positions.
            </p>
            <ol>
              <li>
                Go to <Link to="/portfolio">Portfolio</Link>.
              </li>
              <li>Open the Deposit card.</li>
              <li>Enter the USDC amount and confirm in your wallet.</li>
              <li>Wait for the bridge to complete. Your trading equity updates when funds arrive.</li>
            </ol>
            <p className="muted">
              STRK stays in your Starknet wallet for gas. It is not used as trading collateral.
            </p>
          </section>

          <section id="trading" className="docs-section glass-card">
            <h2>Trading</h2>
            <ul>
              <li>
                <strong>Long</strong> profits if price rises. <strong>Short</strong> profits if price falls.
              </li>
              <li>Choose Market, Limit, or Trigger orders from the order ticket.</li>
              <li>Set size in USD (or coin) and adjust leverage with the slider.</li>
              <li>The order book and trades update in real time.</li>
              <li>Open positions, orders, and balances live under the chart on the trade page.</li>
            </ul>
            <p className="muted">Higher leverage means higher liquidation risk. Size carefully.</p>
          </section>

          <section id="markets" className="docs-section glass-card">
            <h2>Markets</h2>
            <p>
              CircuitX lists crypto perps plus stocks and TradFi markets (indices, commodities, FX), Hyperliquid
              spot pairs, and Starknet STRK spot via AVNU.
            </p>
            <ul>
              <li>
                Browse everything on <Link to="/markets">Markets</Link>, or filter by Crypto, Stocks, TradFi, and Spot.
              </li>
              <li>Use the market selector on the trade page to search, favorite, and sort by volume or change.</li>
              <li>
                <strong>STRK spot</strong> (default) buys on Starknet through AVNU with USDC, USDT, or WBTC in your
                Starknet wallet. The chart uses CoinMarketCap candles; the book is AVNU depth. Bridge USDC from your
                trading wallet with Layerswap when needed.
              </li>
              <li>Hyperliquid spot buys spend the HL spot USDC balance. Deposits land on perps; move USDC to HL spot from the order ticket or Balances.</li>
              <li>On mobile, Spot, Stocks, and TradFi are also available from the bottom navigation.</li>
            </ul>
          </section>

          <section id="withdraw" className="docs-section glass-card">
            <h2>Withdraw</h2>
            <ol>
              <li>
                Open <Link to="/portfolio">Portfolio</Link> and use the Withdraw card.
              </li>
              <li>Enter an amount up to your withdrawable balance.</li>
              <li>Confirm the transaction. Funds return to your Starknet address after bridging completes.</li>
            </ol>
            <p className="muted">Withdrawals may include a network fee. Check the quote before confirming.</p>
          </section>

          <section id="roadmap" className="docs-section glass-card">
            <h2>Post-quantum on Starknet</h2>
            <p>
              CircuitX will go live natively on Starknet when the post-quantum testnet ships — native accounts,
              native settlement, and post-quantum foundations.
            </p>
            <p>
              Until then, CircuitX remains available on current rails. Network details and testnet access will be
              announced when the testnet is public.
            </p>
          </section>

          <section id="support" className="docs-section glass-card">
            <h2>Support</h2>
            <p>
              Reach out by email at <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>, or send a direct message on X to{' '}
              <a href={SUPPORT_X_URL} target="_blank" rel="noreferrer">
                @{SUPPORT_X_HANDLE}
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

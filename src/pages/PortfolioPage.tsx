import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../wallet/context';
import { useAccount } from '../hooks/useAccount';
import { useTransfers } from '../hooks/useTransfers';
import { useStarknetBalances } from '../hooks/useStarknetBalances';
import { arbitrumEthBalance, arbitrumUsdcBalance } from '../lib/arbitrum';
import { formatDateTime, formatUsd, shorten } from '../lib/format';
import { CopyButton } from '../components/CopyButton';
import { DepositCard } from '../components/portfolio/DepositCard';
import { SolanaDepositCard } from '../components/portfolio/SolanaDepositCard';
import { WithdrawCard } from '../components/portfolio/WithdrawCard';
import { StarknetWalletCard } from '../components/portfolio/StarknetWalletCard';
import { ArbitrumTransitCard } from '../components/portfolio/ArbitrumTransitCard';
import { BridgeModal } from '../components/portfolio/BridgeModal';
import type { LoginMethod } from '../wallet/context';

const BALANCE_REFRESH_MS = 20_000;

type WalletTag = 'email' | 'external' | 'embedded';

function authTag(method: LoginMethod | null): { label: string; kind: WalletTag } | null {
  if (!method) return null;
  if (method === 'email') return { label: 'Email', kind: 'email' };
  return { label: 'External wallet', kind: 'external' };
}

function walletTagLabel(tag: WalletTag): string {
  if (tag === 'email') return 'Email';
  if (tag === 'external') return 'External wallet';
  return 'Embedded';
}

const STATUS_LABELS: Record<string, string> = {
  user_transfer_pending: 'Waiting for transfer',
  ls_transfer_pending: 'Bridging',
  completed: 'Completed',
  failed: 'Failed',
  expired: 'Expired',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

const EASE = [0.22, 1, 0.36, 1] as const;

interface AccountEntry {
  id: string;
  label: string;
  network: string;
  address: string | null;
  explorer?: string;
  note: string;
  tag: WalletTag;
}

function AccountSwitcher({ accounts }: { accounts: AccountEntry[] }) {
  const [activeId, setActiveId] = useState(accounts[0]?.id ?? '');
  const active = accounts.find((a) => a.id === activeId) ?? accounts[0];
  if (!active) return null;

  return (
    <motion.div
      className="glass-card account-switcher"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.1, duration: 0.3, ease: EASE }}
    >
      <div className="account-switch" role="tablist">
        {accounts.map((account) => (
          <button
            key={account.id}
            role="tab"
            aria-selected={account.id === active.id}
            className={account.id === active.id ? 'account-switch-option active' : 'account-switch-option'}
            onClick={() => setActiveId(account.id)}
          >
            {account.id === active.id && (
              <motion.span
                layoutId="account-switch-thumb"
                className="account-switch-thumb"
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="t-b3">{account.label}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={active.id}
          className="account-detail"
          initial={{ opacity: 0, x: 8 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -8 }}
          transition={{ duration: 0.2, ease: EASE }}
        >
          <span className="network-chip">{active.network}</span>
          <span className={`wallet-kind-chip ${active.tag}`}>{walletTagLabel(active.tag)}</span>
          <span className="account-address mono" title={active.address ?? undefined}>
            {active.address ? shorten(active.address, 10, 8) : <span className="shimmer line-skeleton" />}
          </span>
          {active.address && <CopyButton value={active.address} />}
          <span className="account-note t-b3 muted">{active.note}</span>
          {active.address && active.explorer && (
            <a className="aqua-link t-b3" href={active.explorer} target="_blank" rel="noreferrer">
              Explorer ↗
            </a>
          )}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}

export function PortfolioPage() {
  const { status, login, address, tradingAddress, evmAddress, solanaAddress, wallet, loginMethod } = useWallet();
  const solanaUser = loginMethod === 'solana';
  const account = useAccount();
  const { transfers, add } = useTransfers(address);
  const starknet = useStarknetBalances(wallet);
  const [arbitrumUsdc, setArbitrumUsdc] = useState<number | null>(null);
  const [arbitrumEth, setArbitrumEth] = useState<number | null>(null);
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [tick, setTick] = useState(0);
  const refreshStarknet = starknet.refresh;
  const refresh = useCallback(() => {
    setTick((n) => n + 1);
    refreshStarknet();
  }, [refreshStarknet]);

  useEffect(() => {
    if (!tradingAddress) return;
    let cancelled = false;
    const load = () => {
      arbitrumUsdcBalance(tradingAddress)
        .then((value) => !cancelled && setArbitrumUsdc(value))
        .catch(() => undefined);
      arbitrumEthBalance(tradingAddress)
        .then((value) => !cancelled && setArbitrumEth(value))
        .catch(() => undefined);
    };
    void load();
    const timer = window.setInterval(load, BALANCE_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tradingAddress, tick]);

  if (status === 'signed-out') {
    return (
      <div className="page-message">
        <h1>Your portfolio</h1>
        <p className="muted">Connect to get a Starknet account and a trading account in one step.</p>
        <button className="btn-connect" onClick={login}>
          Connect wallet
        </button>
      </div>
    );
  }

  const unrealized = account.positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  const summary = [
    { label: 'Equity', value: formatUsd(account.accountValue) },
    { label: 'Withdrawable', value: formatUsd(account.withdrawable) },
    { label: 'Margin in use', value: formatUsd(account.marginUsed) },
    { label: 'Unrealized P&L', value: formatUsd(unrealized), tone: unrealized >= 0 ? 'up' : 'down' },
  ];
  const signedInAs = authTag(loginMethod);
  const starknetTag: WalletTag = loginMethod === 'starknet' ? 'external' : 'embedded';

  return (
    <div className="page portfolio">
      <div className="page-head">
        <div>
          <div className="portfolio-title-row">
            <h1 className="page-title">Portfolio</h1>
            {signedInAs && (
              <span className={`wallet-kind-chip ${signedInAs.kind}`} title="How you signed in">
                {signedInAs.label}
              </span>
            )}
          </div>
          <p className="muted">
            {solanaUser
              ? 'Fund from Solana USDC into trading, trade perpetuals, withdraw back to Solana.'
              : 'Fund from Starknet, trade perpetuals, withdraw back, all from one account.'}
          </p>
        </div>
      </div>

      <div className="summary-grid">
        {summary.map((item, i) => (
          <motion.div
            key={item.label}
            className="glass-card summary-card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.05 }}
          >
            <span className="muted">{item.label}</span>
            <span className={`summary-value ${item.tone ?? ''}`}>{item.value}</span>
          </motion.div>
        ))}
      </div>

      <AccountSwitcher
        accounts={[
          {
            id: 'starknet',
            label: 'Starknet',
            network: 'Starknet',
            address,
            explorer: address ? `https://voyager.online/contract/${address}` : undefined,
            tag: starknetTag,
            note:
              loginMethod === 'starknet'
                ? 'Connected Starknet extension wallet'
                : solanaUser
                  ? 'Embedded Starknet funds wallet (also usable for Starknet spot)'
                  : 'Embedded Starknet funds wallet — deposit from and withdraw to this account',
          },
          {
            id: 'trading',
            label: 'Trading',
            network: 'EVM',
            address: tradingAddress,
            explorer: tradingAddress ? `https://app.hyperliquid.xyz/explorer/address/${tradingAddress}` : undefined,
            tag: 'embedded',
            note: 'Embedded trading wallet — holds your margin and positions',
          },
          ...(evmAddress
            ? [
                {
                  id: 'login',
                  label: 'Login',
                  network: 'EVM',
                  address: evmAddress,
                  tag: 'external' as const,
                  note: 'External wallet you signed in with',
                },
              ]
            : []),
          ...(solanaAddress
            ? [
                {
                  id: 'login-sol',
                  label: 'Login',
                  network: 'Solana',
                  address: solanaAddress,
                  tag: 'external' as const,
                  note: solanaUser
                    ? 'External Solana wallet — fund trading with USDC via Layerswap'
                    : 'External Solana wallet you signed in with',
                },
              ]
            : []),
        ]}
      />

      {solanaUser && (
        <div className="glass-card">
          <div className="card-head">
            <h2>Deposit from Solana</h2>
          </div>
          <SolanaDepositCard
            onDeposited={() => {
              refresh();
              account.refresh();
            }}
            onSubmitted={add}
          />
        </div>
      )}

      <StarknetWalletCard
        balances={starknet.balances}
        priceOf={starknet.priceOf}
        totalUsd={starknet.totalUsd}
        loaded={starknet.loaded}
        onChanged={refreshStarknet}
        onBridge={() => setBridgeOpen(true)}
        depositToTrading={
          solanaUser ? (
            <SolanaDepositCard
              onDeposited={() => {
                refresh();
                account.refresh();
              }}
              onSubmitted={add}
            />
          ) : (
            <DepositCard
              balances={starknet.balances}
              onDeposited={() => {
                refresh();
                account.refresh();
              }}
              onSubmitted={add}
            />
          )
        }
        withdrawFromTrading={<WithdrawCard arbitrumUsdc={arbitrumUsdc} arbitrumEth={arbitrumEth} onChanged={refresh} onSubmitted={add} />}
      />

      <ArbitrumTransitCard
        usdc={arbitrumUsdc}
        eth={arbitrumEth}
        onChanged={refresh}
        onSubmitted={add}
        onOpenBridge={() => setBridgeOpen(true)}
      />

      <BridgeModal
        open={bridgeOpen}
        onClose={() => setBridgeOpen(false)}
        balances={starknet.balances}
        arbitrumUsdc={arbitrumUsdc}
        arbitrumEth={arbitrumEth}
        onChanged={refresh}
        onSubmitted={add}
      />
      {transfers.length > 0 && (
        <div className="glass-card">
          <div className="card-head">
            <h2>Recent transfers</h2>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {transfers.map((t) => (
                <tr key={t.id}>
                  <td className="muted">{formatDateTime(t.createdAt)}</td>
                  <td>{t.direction === 'deposit' ? 'Deposit' : 'Withdrawal'}</td>
                  <td>
                    {t.amount} {t.asset}
                  </td>
                  <td>
                    <span className={`status-pill ${t.status}`}>{STATUS_LABELS[t.status] ?? t.status}</span>
                  </td>
                  <td>
                    {t.txUrl && (
                      <a href={t.txUrl} target="_blank" rel="noreferrer">
                        Tx ↗
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../wallet/context';
import { useAccount } from '../hooks/useAccount';
import { useStarknetBalances } from '../hooks/useStarknetBalances';
import { useQuantumStatus } from '../hooks/useQuantumStatus';
import { formatUsd, shorten } from '../lib/format';
import { quantumLabel } from '../lib/quantumAccount';
import { CopyButton } from './CopyButton';
import { QuantumBadge } from './QuantumBadge';

export function ConnectButton() {
  const { status, address, tradingAddress, wallet, login, logout } = useWallet();
  const { accountValue } = useAccount();
  const starknet = useStarknetBalances(wallet);
  const quantum = useQuantumStatus();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  switch (status) {
    case 'loading':
    case 'signed-out':
    case 'connecting':
    case 'error':
      return (
        <button className="btn-connect" onClick={login}>
          Connect wallet
        </button>
      );
    case 'ready':
      return (
        <div className="account-menu" ref={ref}>
          <button className="account-pill" onClick={() => setOpen((v) => !v)}>
            <span className="account-dot" />
            <span className="account-value" title="Starknet wallet + trading account">
              {formatUsd(accountValue + starknet.totalUsd)}
            </span>
            <span className="account-address">{address && shorten(address)}</span>
            {quantum && <QuantumBadge status={quantum} compact />}
          </button>
          <AnimatePresence>
            {open && (
              <motion.div
                className="account-dropdown"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
              >
                <div className="dropdown-row">
                  <span className="muted">Starknet wallet · {formatUsd(starknet.totalUsd)}</span>
                  <span className="mono">
                    {address && shorten(address, 8, 6)} {address && <CopyButton value={address} />}
                  </span>
                </div>
                {quantum && (
                  <div className="dropdown-row">
                    <span className="muted">Quantum protection</span>
                    <span className="quantum-text">{quantumLabel(quantum)}</span>
                  </div>
                )}
                <div className="dropdown-row">
                  <span className="muted">Trading account · {formatUsd(accountValue)}</span>
                  <span className="mono">
                    {tradingAddress && shorten(tradingAddress, 8, 6)}{' '}
                    {tradingAddress && <CopyButton value={tradingAddress} />}
                  </span>
                </div>
                <Link className="dropdown-link" to="/portfolio" onClick={() => setOpen(false)}>
                  Deposit &amp; withdraw
                </Link>
                <Link className="dropdown-link" to="/referrals" onClick={() => setOpen(false)}>
                  Referrals
                </Link>
                <button className="dropdown-link danger" onClick={() => void logout()}>
                  Log out
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
  }
}

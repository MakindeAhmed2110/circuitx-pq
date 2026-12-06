import { useState } from 'react';
import { motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import { bridgeToStarknet, STARKNET_TOKENS } from '../../services/bridge';
import { formatSize, formatUsd, shorten } from '../../lib/format';
import { toast } from '../Toaster';
import { CopyButton } from '../CopyButton';
import { TokenLogo } from '../TokenLogo';
import { MIN_BRIDGE, MIN_GAS_ETH } from './WithdrawCard';
import type { Transfer } from '../../hooks/useTransfers';

const EASE = [0.22, 1, 0.36, 1] as const;
/** Dust below this is not worth surfacing. */
const MIN_VISIBLE_USDC = 0.01;

export function ArbitrumTransitCard({
  usdc,
  eth,
  onChanged,
  onSubmitted,
}: {
  usdc: number | null;
  eth: number | null;
  onChanged: () => void;
  onSubmitted: (transfer: Omit<Transfer, 'createdAt' | 'status'>) => void;
}) {
  const { accessToken, tradingAddress } = useWallet();
  const [busy, setBusy] = useState(false);
  if (!tradingAddress || usdc === null || usdc < MIN_VISIBLE_USDC) return null;

  const canBridge = usdc >= MIN_BRIDGE && eth !== null && eth >= MIN_GAS_ETH;

  const bridge = async () => {
    if (!canBridge) return;
    setBusy(true);
    try {
      const result = await bridgeToStarknet(usdc, accessToken);
      onSubmitted({ id: result.swapId, direction: 'withdraw', amount: usdc, asset: 'USDC' });
      toast('success', 'Bridging to Starknet', 'USDC will arrive in your Starknet wallet shortly.');
      onChanged();
    } catch (error) {
      toast('error', 'Bridge failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.section
      className="glass-card arbitrum-wallet"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      <div className="sw-head">
        <div className="sw-title">
          <span className="address-label">Arbitrum wallet</span>
          <span className="network-chip">Arbitrum</span>
        </div>
        <div className="sw-address">
          <span className="mono">{shorten(tradingAddress, 10, 8)}</span>
          <CopyButton value={tradingAddress} />
          <a
            className="aqua-link t-b3"
            href={`https://arbiscan.io/address/${tradingAddress}`}
            target="_blank"
            rel="noreferrer"
          >
            Arbiscan ↗
          </a>
        </div>
      </div>

      <div className="sw-token arbitrum-token">
        <TokenLogo address={STARKNET_TOKENS.USDC.address} fallback="USDC" size={28} />
        <span className="sw-token-name">
          <span className="t-h4">USDC</span>
          <span className="t-b3 muted">USD Coin</span>
        </span>
        <span className="sw-token-amount">
          <span className="t-h4">{formatSize(usdc, 2)}</span>
          <span className="t-b3 muted">{formatUsd(usdc)}</span>
        </span>
        <motion.button
          className="sw-action arbitrum-bridge"
          disabled={!canBridge || busy}
          title={canBridge ? undefined : 'Needs a little ETH on Arbitrum for gas'}
          onClick={() => void bridge()}
          whileTap={{ scale: 0.96 }}
        >
          {busy ? <span className="spinner" /> : <span className="sw-action-icon">→</span>}
          <span className="t-b2">Bridge to Starknet</span>
        </motion.button>
      </div>
    </motion.section>
  );
}

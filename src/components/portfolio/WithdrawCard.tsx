import { useState } from 'react';
import { motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import { useAccount } from '../../hooks/useAccount';
import { withdrawToArbitrum } from '../../services/exchange';
import { bridgeToSolana, bridgeToStarknet } from '../../services/bridge';
import { formatUsd, num, shorten } from '../../lib/format';
import { toast } from '../Toaster';
import { CopyButton } from '../CopyButton';
import type { Transfer } from '../../hooks/useTransfers';

const HYPERLIQUID_WITHDRAW_FEE = 1;
const MIN_WITHDRAW = 2;
export const MIN_BRIDGE = 2;
/** Comfortably covers an approve plus a bridge deposit on Arbitrum. */
export const MIN_GAS_ETH = 0.00002;

export function WithdrawCard({
  arbitrumUsdc,
  arbitrumEth,
  onChanged,
  onSubmitted,
}: {
  arbitrumUsdc: number | null;
  arbitrumEth: number | null;
  onChanged: () => void;
  onSubmitted: (transfer: Omit<Transfer, 'createdAt' | 'status'>) => void;
}) {
  const { accessToken, tradingAddress, loginMethod, solanaAddress } = useWallet();
  const toSolana = loginMethod === 'solana';
  const destinationLabel = toSolana ? 'Solana' : 'Starknet';
  const needsGas = arbitrumEth !== null && arbitrumEth < MIN_GAS_ETH;
  const account = useAccount();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState<'withdraw' | 'bridge' | null>(null);

  const value = num(amount);
  let blocker: string | null = null;
  if (!value) blocker = 'Enter an amount';
  else if (value < MIN_WITHDRAW) blocker = `Minimum is ${formatUsd(MIN_WITHDRAW)}`;
  else if (value > account.withdrawable) blocker = 'Exceeds withdrawable balance';

  const withdraw = async () => {
    if (blocker) return;
    setBusy('withdraw');
    try {
      await withdrawToArbitrum(value, accessToken);
      toast(
        'success',
        'Withdrawal started',
        `USDC lands in about 5 minutes, then bridge it to ${destinationLabel} below.`,
      );
      setAmount('');
      account.refresh();
      onChanged();
    } catch (error) {
      toast('error', 'Withdrawal failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const bridge = async () => {
    if (!arbitrumUsdc) return;
    setBusy('bridge');
    try {
      const result = toSolana
        ? await bridgeToSolana(arbitrumUsdc, accessToken)
        : await bridgeToStarknet(arbitrumUsdc, accessToken);
      onSubmitted({ id: result.swapId, direction: 'withdraw', amount: arbitrumUsdc, asset: 'USDC' });
      toast(
        'success',
        `Bridging to ${destinationLabel}`,
        toSolana
          ? `USDC will arrive in your Solana wallet${solanaAddress ? ` (${shorten(solanaAddress, 6, 4)})` : ''} shortly.`
          : 'USDC will arrive in your Starknet account shortly.',
      );
      onChanged();
    } catch (error) {
      toast('error', 'Bridge failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="transfer-panel">
      <p className="modal-sub">
        Move USDC from your trading balance back to your {destinationLabel} wallet
        {toSolana && solanaAddress ? ` (${shorten(solanaAddress, 6, 4)})` : ''}.
      </p>

      <ol className="steps">
        <li className="step">
          <div className="step-head">
            <span className="step-index">1</span>
            <span>Release from trading balance</span>
          </div>
          <label className="field big">
            <span className="field-label">Amount (USD)</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => {
                const next = event.target.value.replace(',', '.');
                if (/^\d*\.?\d*$/.test(next)) setAmount(next);
              }}
            />
            <button
              type="button"
              className="field-suffix"
              disabled={!account.withdrawable}
              onClick={() => setAmount(String(Math.floor(account.withdrawable * 100) / 100))}
            >
              Max
            </button>
          </label>
          <div className="form-row">
            <span className="muted">Withdrawable</span>
            <span>{formatUsd(account.withdrawable)}</span>
          </div>
          <div className="form-row">
            <span className="muted">Fee</span>
            <span>{formatUsd(HYPERLIQUID_WITHDRAW_FEE)}</span>
          </div>
          <motion.button
            className="btn-secondary"
            disabled={Boolean(blocker) || busy !== null}
            onClick={() => void withdraw()}
            whileTap={{ scale: 0.98 }}
          >
            {busy === 'withdraw' ? <span className="spinner" /> : (blocker ?? 'Withdraw')}
          </motion.button>
        </li>

        <li className="step">
          <div className="step-head">
            <span className="step-index">2</span>
            <span>Bridge to {destinationLabel}</span>
          </div>
          <div className="form-row">
            <span className="muted">Ready to bridge</span>
            <span className={arbitrumUsdc ? 'up' : ''}>{arbitrumUsdc === null ? '-' : formatUsd(arbitrumUsdc)}</span>
          </div>
          <div className="form-row">
            <span className="muted">Gas (ETH on Arbitrum)</span>
            <span className={needsGas ? 'down' : ''}>
              {arbitrumEth === null ? '-' : arbitrumEth.toLocaleString('en-US', { maximumFractionDigits: 6 })}
            </span>
          </div>
          {needsGas && tradingAddress && (
            <div className="wallet-warning caution">
              <span>
                Send a little ETH on <strong>Arbitrum</strong> (about $0.50 is plenty) to your trading account to pay
                bridge gas:
              </span>
              <span className="mono">
                {tradingAddress} <CopyButton value={tradingAddress} />
              </span>
            </div>
          )}
          <motion.button
            className="btn-place"
            disabled={!arbitrumUsdc || arbitrumUsdc < MIN_BRIDGE || needsGas || busy !== null}
            onClick={() => void bridge()}
            whileTap={{ scale: 0.98 }}
          >
            {busy === 'bridge' ? (
              <span className="spinner dark" />
            ) : arbitrumUsdc && arbitrumUsdc >= MIN_BRIDGE ? (
              `Bridge ${formatUsd(arbitrumUsdc)} to ${destinationLabel}`
            ) : (
              'Nothing to bridge yet'
            )}
          </motion.button>
        </li>
      </ol>
    </div>
  );
}

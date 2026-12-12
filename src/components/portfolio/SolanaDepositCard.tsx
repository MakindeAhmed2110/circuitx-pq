import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import {
  createSolanaDeposit,
  previewSolanaDeposit,
  solanaPayUrl,
  type DepositPreview,
  type SolanaDepositInstructions,
} from '../../services/bridge';
import { formatUsd, num, shorten } from '../../lib/format';
import { toast } from '../Toaster';
import { CopyButton } from '../CopyButton';
import type { Transfer } from '../../hooks/useTransfers';

const PREVIEW_DEBOUNCE_MS = 450;
const DEPOSIT_PRESETS = [50, 100, 500] as const;

export function SolanaDepositCard({
  onDeposited,
  onSubmitted,
}: {
  onDeposited: () => void;
  onSubmitted: (transfer: Omit<Transfer, 'createdAt' | 'status'>) => void;
}) {
  const { accessToken, solanaAddress, loginMethod } = useWallet();
  const [amount, setAmount] = useState('');
  const [preview, setPreview] = useState<DepositPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deposit, setDeposit] = useState<SolanaDepositInstructions | null>(null);
  const [swapId, setSwapId] = useState<string | null>(null);

  useEffect(() => {
    setPreview(null);
    setPreviewError(null);
    if (!num(amount)) {
      setQuoting(false);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    const timer = window.setTimeout(() => {
      previewSolanaDeposit(num(amount))
        .then((result) => !cancelled && setPreview(result))
        .catch((error) => !cancelled && setPreviewError(error instanceof Error ? error.message : String(error)))
        .finally(() => !cancelled && setQuoting(false));
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [amount]);

  let blocker: string | null = null;
  if (loginMethod !== 'solana' || !solanaAddress) blocker = 'Sign in with a Solana wallet';
  else if (!num(amount)) blocker = 'Enter an amount';
  else if (quoting) blocker = 'Fetching quote…';
  else if (previewError) blocker = 'Quote unavailable';
  else if (preview && preview.usdcIn < preview.limits.min_amount)
    blocker = `Minimum deposit is ${formatUsd(preview.limits.min_amount)}`;
  else if (preview && preview.usdcIn > preview.limits.max_amount)
    blocker = `Maximum deposit is ${formatUsd(preview.limits.max_amount)}`;

  const create = async (usdc: number) => {
    if (!(usdc > 0) || loginMethod !== 'solana' || !solanaAddress || submitting) return;
    setAmount(String(usdc));
    setSubmitting(true);
    try {
      const result = await createSolanaDeposit(usdc, accessToken);
      setDeposit(result.deposit);
      setSwapId(result.swapId);
      onSubmitted({
        id: result.swapId,
        direction: 'deposit',
        amount: result.deposit.amount,
        asset: 'USDC',
      });
      toast('success', 'Send USDC from Solana', 'Transfer the exact amount to the deposit address from Phantom.');
      onDeposited();
    } catch (error) {
      toast('error', 'Deposit failed', error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  const openWallet = () => {
    if (!deposit) return;
    window.location.href = solanaPayUrl(deposit);
  };

  const selectedPreset = DEPOSIT_PRESETS.find((value) => num(amount) === value) ?? null;
  const canOneTap = loginMethod === 'solana' && Boolean(solanaAddress) && !submitting;
  const bridgeLabel = num(amount) ? `Bridge ${formatUsd(num(amount))}` : 'Bridge USDC';

  return (
    <div className="transfer-panel">
      <p className="modal-sub">
        Bridge USDC from your Solana wallet ({solanaAddress ? shorten(solanaAddress, 6, 4) : '—'}) into your trading
        balance via Layerswap. Tap a preset to start instantly.
      </p>

      {!deposit ? (
        <>
          <div className="deposit-presets" role="group" aria-label="Deposit presets">
            {DEPOSIT_PRESETS.map((value) => (
              <motion.button
                key={value}
                type="button"
                className={`deposit-preset ${selectedPreset === value ? 'active' : ''}`}
                disabled={!canOneTap}
                whileTap={{ scale: 0.97 }}
                onClick={() => void create(value)}
              >
                <span className="deposit-preset-label">Bridge</span>
                <span className="deposit-preset-amount">${value}</span>
              </motion.button>
            ))}
          </div>

          <label className="field big">
            <span className="field-label">Or custom amount (USDC)</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(event) => {
                const next = event.target.value.replace(',', '.');
                if (/^\d*\.?\d*$/.test(next)) setAmount(next);
              }}
            />
          </label>

          <AnimatePresence initial={false}>
            {(preview || previewError) && (
              <motion.div
                className="quote-box collapse"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
              >
                {previewError ? (
                  <span className="down">{previewError}</span>
                ) : (
                  preview && (
                    <>
                      <div className="form-row">
                        <span className="muted">You receive</span>
                        <span className="up">{preview.receive !== null ? formatUsd(preview.receive) : '-'}</span>
                      </div>
                      <div className="form-row">
                        <span className="muted">Network fee</span>
                        <span>{preview.fee !== null ? formatUsd(preview.fee, 4) : '-'}</span>
                      </div>
                      <div className="form-row">
                        <span className="muted">Arrives in</span>
                        <span>{preview.eta ?? '~1–3 min'}</span>
                      </div>
                    </>
                  )
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            className="btn-place"
            disabled={Boolean(blocker) || submitting}
            onClick={() => void create(num(amount))}
            whileTap={{ scale: 0.98 }}
          >
            {submitting ? <span className="spinner dark" /> : (blocker && num(amount) ? blocker : bridgeLabel)}
          </motion.button>
        </>
      ) : (
        <>
          <div className="quote-box">
            <div className="form-row">
              <span className="muted">Send exactly</span>
              <span className="up">{formatUsd(deposit.amount)} USDC</span>
            </div>
            <div className="form-row">
              <span className="muted">Network</span>
              <span>Solana</span>
            </div>
            <div className="form-row">
              <span className="muted">To address</span>
              <span className="mono">{shorten(deposit.toAddress, 8, 8)}</span>
            </div>
            <div className="form-row end">
              <CopyButton value={deposit.toAddress} />
            </div>
            {swapId && (
              <div className="form-row">
                <span className="muted">Swap</span>
                <span className="mono">{shorten(swapId, 6, 4)}</span>
              </div>
            )}
          </div>

          <motion.button className="btn-place" onClick={openWallet} whileTap={{ scale: 0.98 }}>
            Open Phantom / wallet
          </motion.button>
          <button
            className="link-btn"
            onClick={() => {
              setDeposit(null);
              setSwapId(null);
            }}
          >
            Start over
          </button>
          <p className="fine-print">
            Send only Solana USDC to this address. Funds credit your Hyperliquid trading balance when Layerswap
            completes.
          </p>
        </>
      )}
    </div>
  );
}

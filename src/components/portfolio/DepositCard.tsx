import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import { deposit, previewDeposit, STARKNET_TOKENS, type DepositAsset, type DepositPreview } from '../../services/bridge';
import { formatUsd, num } from '../../lib/format';
import { toast } from '../Toaster';
import { TokenLogo } from '../TokenLogo';
import { gasPlan, gasReserve, NO_GAS_MESSAGE } from '../../lib/starknetFees';
import type { Transfer } from '../../hooks/useTransfers';

const PREVIEW_DEBOUNCE_MS = 450;

export function DepositCard({
  balances,
  onDeposited,
  onSubmitted,
}: {
  balances: Record<DepositAsset, number | null>;
  onDeposited: () => void;
  onSubmitted: (transfer: Omit<Transfer, 'createdAt' | 'status'>) => void;
}) {
  const { wallet, accessToken, refreshDeployed } = useWallet();
  const [asset, setAsset] = useState<DepositAsset>('USDC');
  const [amount, setAmount] = useState('');
  const [preview, setPreview] = useState<DepositPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setPreview(null);
    setPreviewError(null);
    if (!wallet || !num(amount)) return;
    let cancelled = false;
    setQuoting(true);
    const timer = window.setTimeout(() => {
      previewDeposit(wallet, asset, amount)
        .then((result) => !cancelled && setPreview(result))
        .catch((error) => !cancelled && setPreviewError(error instanceof Error ? error.message : String(error)))
        .finally(() => !cancelled && setQuoting(false));
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [wallet, asset, amount]);

  const balance = balances[asset];
  const gas = gasPlan(balances);
  const spendable = balance === null ? null : Math.max(0, balance - gasReserve(gas, asset));
  let blocker: string | null = null;
  if (!num(amount)) blocker = 'Enter an amount';
  else if (!gas) blocker = NO_GAS_MESSAGE;
  else if (spendable !== null && num(amount) > spendable) blocker = `Insufficient ${asset}`;
  else if (quoting) blocker = 'Fetching quote…';
  else if (previewError) blocker = 'Quote unavailable';
  else if (preview && preview.usdcIn < preview.limits.min_amount)
    blocker = `Minimum deposit is ${formatUsd(preview.limits.min_amount)}`;
  else if (preview && preview.usdcIn > preview.limits.max_amount)
    blocker = `Maximum deposit is ${formatUsd(preview.limits.max_amount)}`;

  const submit = async () => {
    if (!wallet || blocker || !gas) return;
    setSubmitting(true);
    try {
      const result = await deposit(wallet, asset, amount, accessToken, gas);
      onSubmitted({ id: result.swapId, direction: 'deposit', amount: num(amount), asset, txUrl: result.explorerUrl });
      toast('success', 'Deposit submitted', 'Funds usually arrive in your trading balance within a minute.');
      setAmount('');
      onDeposited();
      void refreshDeployed();
    } catch (error) {
      toast('error', 'Deposit failed', error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="transfer-panel">
      <p className="modal-sub">Move funds from your Starknet wallet into your trading balance.</p>

      <div className="asset-switch">
        {(['USDC', 'STRK'] as const).map((value) => (
          <button key={value} className={asset === value ? 'active' : ''} onClick={() => setAsset(value)}>
            {asset === value && <motion.span layoutId="deposit-asset" className="asset-switch-bg" />}
            <TokenLogo address={STARKNET_TOKENS[value].address} fallback={value} size={18} />
            <span>{value}</span>
          </button>
        ))}
      </div>

      <label className="field big">
        <span className="field-label">Amount</span>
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
          disabled={!spendable}
          onClick={() => spendable && setAmount(String(Math.floor(spendable * 1e4) / 1e4))}
        >
          Max
        </button>
      </label>
      <div className="form-row">
        <span className="muted">Wallet balance</span>
        <span>{balance === null ? '-' : `${balance.toLocaleString('en-US', { maximumFractionDigits: 4 })} ${asset}`}</span>
      </div>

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
                  {asset === 'STRK' && (
                    <div className="form-row">
                      <span className="muted">Converted to</span>
                      <span>{formatUsd(preview.usdcIn)} USDC (min.)</span>
                    </div>
                  )}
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
                    <span>{preview.eta ?? '~1 min'}</span>
                  </div>
                </>
              )
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        className="btn-place"
        disabled={Boolean(blocker) || submitting || !wallet}
        onClick={() => void submit()}
        whileTap={{ scale: 0.98 }}
      >
        {submitting ? <span className="spinner dark" /> : (blocker ?? `Deposit ${asset}`)}
      </motion.button>
      <p className="fine-print">
        One signature on Starknet. {asset === 'STRK' ? 'STRK is swapped to USDC and ' : 'USDC is '}credited to your
        trading balance as USDC. Gas is paid in {gas?.token ?? 'STRK'} from your account.
      </p>
    </div>
  );
}

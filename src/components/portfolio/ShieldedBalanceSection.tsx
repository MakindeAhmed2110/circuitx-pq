import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { WalletInterface } from 'starkzap';
import {
  SHIELDED_TOKENS,
  Strk20Error,
  activatePrivateBalances,
  fetchStrk20AccountStatus,
  fetchStrk20Balances,
  shieldToken,
  type Strk20AccountStatus,
  supportsStrk20,
  unshieldToken,
  type ShieldedBalances,
  type ShieldedSymbol,
} from '../../lib/strk20';
import { notifyStarknetBalances, type Balances, type WalletToken } from '../../hooks/useStarknetBalances';
import { formatSize, formatUsd, num } from '../../lib/format';
import { Tabs } from '../Tabs';
import { TokenLogo } from '../TokenLogo';
import { toast } from '../Toaster';

const EASE = [0.22, 1, 0.36, 1] as const;

type ModalMode = 'shield' | 'unshield';

function ActivateButton({ wallet, onActivated }: { wallet: WalletInterface; onActivated: () => void }) {
  const [busy, setBusy] = useState(false);
  const activate = async () => {
    setBusy(true);
    try {
      const txHash = await activatePrivateBalances(wallet);
      toast('success', 'Private balances activated', txHash ? `Tx ${txHash.slice(0, 10)}…` : undefined);
      onActivated();
    } catch (error) {
      toast('error', 'Activation failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className="row-btn" disabled={busy} onClick={() => void activate()}>
      {busy ? 'Activating…' : 'Activate private balances'}
    </button>
  );
}

const MODAL_TABS = [
  { value: 'shield', label: 'Shield' },
  { value: 'unshield', label: 'Unshield' },
] as const;

function ShieldModal({
  mode: initialMode,
  wallet,
  address,
  publicBalances,
  shieldedBalances: initialShielded,
  onClose,
  onSuccess,
}: {
  mode: ModalMode;
  wallet: WalletInterface;
  address: string;
  publicBalances: Balances;
  shieldedBalances: ShieldedBalances | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [symbol, setSymbol] = useState<ShieldedSymbol>('STRK');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [shielded, setShielded] = useState<ShieldedBalances | null>(initialShielded);
  const [loadingShielded, setLoadingShielded] = useState(false);
  const [needsActivation, setNeedsActivation] = useState(false);
  const [status, setStatus] = useState<Strk20AccountStatus | null>(null);

  useEffect(() => {
    setShielded(initialShielded);
  }, [initialShielded]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const next = await fetchStrk20AccountStatus(address);
      if (cancelled) return;
      setStatus(next);
      if (next !== 'registered') timer = setTimeout(() => void check(), 6000);
    };
    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [address]);

  // Unregistered accounts are not blocked: Ready registers inside the first deposit; Bramble needs a separate register.
  const blocked = status === 'undeployed';
  const showActivate = status !== 'registered' && status !== 'undeployed' && needsActivation;
  const firstShield = status === 'unregistered' && !needsActivation;

  useEffect(() => {
    if (mode !== 'unshield' || shielded !== null) return;
    let cancelled = false;
    setLoadingShielded(true);
    void fetchStrk20Balances(wallet).then((res) => {
      if (cancelled) return;
      if (res.status === 'ready') setShielded(res.balances);
      setLoadingShielded(false);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, shielded, wallet]);

  const token = SHIELDED_TOKENS.find((t) => t.symbol === symbol) ?? SHIELDED_TOKENS[0];
  const available = mode === 'shield' ? (publicBalances[symbol] ?? 0) : (shielded?.[symbol] ?? 0);
  const parsed = num(amount);
  const canSubmit = !busy && !blocked && parsed > 0 && (mode === 'shield' || shielded === null ? true : parsed <= available) && (mode === 'shield' ? parsed <= available : true);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      const txHash =
        mode === 'shield'
          ? await shieldToken(wallet, token, parsed)
          : await unshieldToken(wallet, token, parsed, address);
      toast(
        'success',
        mode === 'shield' ? `Shielded ${amount} ${symbol}` : `Unshielded ${amount} ${symbol}`,
        txHash ? `Tx ${txHash.slice(0, 10)}…` : undefined,
      );
      notifyStarknetBalances();
      onSuccess();
      onClose();
    } catch (error) {
      if (error instanceof Strk20Error && error.needsActivation) setNeedsActivation(true);
      toast('error', `${mode === 'shield' ? 'Shield' : 'Unshield'} failed`, error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <motion.div
        className="modal manage-modal"
        role="dialog"
        aria-modal="true"
        aria-label="STRK20 private balance"
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: 0.25, ease: EASE }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-glow" />
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 className="modal-title">{mode === 'shield' ? 'Shield to STRK20' : 'Unshield to public'}</h2>
        <p className="modal-sub">
          {mode === 'shield'
            ? 'Move tokens from your public Starknet balance into the encrypted STRK20 privacy pool.'
            : 'Withdraw tokens from your STRK20 privacy pool back to your public Starknet address.'}
        </p>

        <form className="manage-body" onSubmit={(e) => void submit(e)}>
          <Tabs id="strk20-mode" tabs={MODAL_TABS} value={mode} onChange={(v) => { setMode(v); setAmount(''); }} />

          <div className="manage-steps" role="group" aria-label="Token">
            {SHIELDED_TOKENS.map((t) => (
              <button
                key={t.symbol}
                type="button"
                className={t.symbol === symbol ? 'manage-step active' : 'manage-step'}
                onClick={() => { setSymbol(t.symbol as ShieldedSymbol); setAmount(''); }}
              >
                {t.symbol}
              </button>
            ))}
          </div>

          <label className="field">
            <span className="field-label">Amount ({symbol})</span>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <button
              type="button"
              className="row-btn"
              onClick={() => setAmount(available > 0 ? String(available) : '')}
            >
              Max
            </button>
          </label>

          <div className="manage-rows">
            <div className="manage-row">
              <span className="muted">Available ({mode === 'shield' ? 'public' : 'shielded'})</span>
              <span>
                {mode === 'unshield' && loadingShielded
                  ? 'Loading…'
                  : `${formatSize(available, token.displayDecimals)} ${symbol}`}
              </span>
            </div>
          </div>

          {status === 'undeployed' && (
            <div className="sw-shielded-prompt">
              <span className="t-b3 muted">
                Your Starknet account is not deployed yet. Deploy it from your wallet (any first transaction does it), then come back to shield.
              </span>
            </div>
          )}

          {firstShield && (
            <p className="manage-note muted">
              First private transaction on this account: your wallet will also register your viewing key, so it may ask for one extra approval.
            </p>
          )}

          {showActivate && (
            <div className="sw-shielded-prompt">
              <span className="t-b3 muted">
                Your wallet didn't activate private balances during this shield. Activate them below, or use <strong>Shield</strong>{' '}
                once inside your wallet (Bramble activates there automatically). This unlocks as soon as the registration is on-chain.
              </span>
              <ActivateButton wallet={wallet} onActivated={() => setNeedsActivation(false)} />
            </div>
          )}

          {status === null && <p className="manage-note muted">Checking private balance status…</p>}

          <p className="manage-note muted">
            Your wallet will generate a SNIP-36 zero-knowledge proof before submitting, so confirmation may take a few seconds.
          </p>

          <button className="btn-place" type="submit" disabled={!canSubmit}>
            {busy ? 'Generating proof…' : mode === 'shield' ? `Shield ${symbol}` : `Unshield ${symbol}`}
          </button>
        </form>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

export function ShieldedBalanceSection({
  wallet,
  address,
  publicBalances,
  priceOf,
}: {
  wallet: WalletInterface | null;
  address: string | null;
  publicBalances: Balances;
  priceOf: (t: WalletToken) => number;
}) {
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'ready'; balances: ShieldedBalances }
    | { kind: 'not_registered' }
    | { kind: 'unsupported' }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });
  const [hidden, setHidden] = useState(false);
  const [modal, setModal] = useState<ModalMode | null>(null);

  if (!wallet || !address || !supportsStrk20(wallet)) return null;
  if (state.kind === 'unsupported') return null;

  const load = async () => {
    setState({ kind: 'loading' });
    const res = await fetchStrk20Balances(wallet);
    if (res.status === 'ready') setState({ kind: 'ready', balances: res.balances });
    else if (res.status === 'not_registered') setState({ kind: 'not_registered' });
    else if (res.status === 'unsupported') setState({ kind: 'unsupported' });
    else setState({ kind: 'error', message: res.message });
  };

  const totalUsd =
    state.kind === 'ready'
      ? SHIELDED_TOKENS.reduce((sum, t) => sum + (state.balances[t.symbol as ShieldedSymbol] ?? 0) * priceOf(t), 0)
      : 0;

  return (
    <div className="sw-shielded">
      <div className="sw-shielded-head">
        <div className="sw-shielded-title">
          <span className="address-label">Private balances</span>
          <span className="strk20-chip">STRK20</span>
        </div>
        <div className="sw-shielded-controls">
          <button type="button" className="row-btn" onClick={() => setModal('shield')}>
            Shield
          </button>
          <button type="button" className="row-btn" onClick={() => setModal('unshield')}>
            Unshield
          </button>
          {state.kind === 'ready' && (
            <>
              <button type="button" className="row-btn" onClick={() => setHidden((v) => !v)}>
                {hidden ? 'Show' : 'Hide'}
              </button>
              <button type="button" className="row-btn" onClick={() => void load()}>
                ↻
              </button>
            </>
          )}
        </div>
      </div>

      {state.kind === 'idle' && (
        <div className="sw-shielded-prompt">
          <span className="t-b3 muted">
            View encrypted STRK20 balances held in your wallet's privacy pool.
          </span>
          <button type="button" className="row-btn" onClick={() => void load()}>
            Reveal private balances
          </button>
        </div>
      )}

      {state.kind === 'loading' && (
        <div className="sw-shielded-prompt">
          <span className="t-b3 muted">Reading STRK20 balances from wallet…</span>
        </div>
      )}

      {state.kind === 'not_registered' && (
        <div className="sw-shielded-prompt">
          <span className="t-b3 muted">
            Private balances are not activated on this account yet. Activation is a one-time on-chain registration.{' '}
            <a className="aqua-link" href="https://bramble.fi/docs/#private-balances" target="_blank" rel="noreferrer">
              Learn more ↗
            </a>
          </span>
          <ActivateButton wallet={wallet} onActivated={() => void load()} />
        </div>
      )}

      {state.kind === 'error' && (
        <div className="sw-shielded-prompt">
          <span className="t-b3 down">{state.message}</span>
          <button type="button" className="row-btn" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {state.kind === 'ready' && (
        <>
          <div className="sw-shielded-total">
            <span className="t-b3 muted">Total shielded</span>
            <span className="t-h4">{hidden ? '••••' : formatUsd(totalUsd)}</span>
          </div>
          <div className="sw-tokens">
            {SHIELDED_TOKENS.map((t) => {
              const amount = state.balances[t.symbol as ShieldedSymbol] ?? 0;
              return (
                <div key={`shielded-${t.symbol}`} className="sw-token">
                  <TokenLogo address={t.token.address} fallback={t.icon} size={24} />
                  <span className="sw-token-name">
                    <span className="t-h4">{t.symbol}</span>
                    <span className="t-b3 muted">Shielded</span>
                  </span>
                  <span className="sw-token-amount">
                    <span className="t-h4">{hidden ? '••••' : formatSize(amount, t.displayDecimals)}</span>
                    <span className="t-b3 muted">{hidden ? '••••' : formatUsd(amount * priceOf(t))}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}

      <AnimatePresence>
        {modal && (
          <ShieldModal
            mode={modal}
            wallet={wallet}
            address={address}
            publicBalances={publicBalances}
            shieldedBalances={state.kind === 'ready' ? state.balances : null}
            onClose={() => setModal(null)}
            onSuccess={() => void load()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

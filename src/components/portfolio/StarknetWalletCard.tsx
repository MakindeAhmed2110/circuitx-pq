import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Amount, fromAddress, type Address, type WalletInterface } from 'starkzap';
import { useWallet } from '../../wallet/context';
import { exportPrivateKey } from '../../services/wallet';
import { gasPlan, gasReserve, NO_GAS_MESSAGE, prepareAccount, type GasPlan } from '../../lib/starknetFees';
import { WALLET_TOKENS, type Balances, type WalletSymbol, type WalletToken } from '../../hooks/useStarknetBalances';
import { formatSize, formatUsd, num, shorten } from '../../lib/format';
import { lastStarknetWalletName } from '../../lib/externalStarknetWallet';
import { useQuantumStatus } from '../../hooks/useQuantumStatus';
import { CopyButton } from '../CopyButton';
import { QuantumBadge } from '../QuantumBadge';
import { ShieldedBalanceSection } from './ShieldedBalanceSection';
import { QrCode } from '../QrCode';
import { Tabs } from '../Tabs';
import { TokenLogo } from '../TokenLogo';
import { toast } from '../Toaster';

const EASE = [0.22, 1, 0.36, 1] as const;
const STARKNET_ADDRESS = /^0x[0-9a-fA-F]{1,64}$/;
const RECEIVE_POLL_MS = 5_000;
const KEY_VISIBLE_MS = 60_000;
const DEPLOY_POLL_MS = 3_000;
const DEPLOY_POLL_ATTEMPTS = 20;

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const cleaned = message.replace(/^Error:\s*/, '');
  if (/TOKEN_NOT_SUPPORTED/i.test(cleaned)) {
    return 'Gas token was rejected by the network paymaster. Add a little STRK for fees, then try Activate again.';
  }
  if (cleaned.length > 240) return `${cleaned.slice(0, 240)}…`;
  return cleaned;
}

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        >
          <motion.div
            className="modal wallet-modal"
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            <div className="modal-glow" />
            <button className="modal-close" onClick={onClose} aria-label="Close">
              ×
            </button>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function SuccessMark() {
  return (
    <div className="success-mark">
      <motion.span
        className="success-ring"
        initial={{ scale: 0.6, opacity: 0.8 }}
        animate={{ scale: 1.8, opacity: 0 }}
        transition={{ duration: 1.2, ease: 'easeOut', repeat: Infinity, repeatDelay: 0.4 }}
      />
      <motion.svg
        viewBox="0 0 52 52"
        className="success-svg"
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 18 }}
      >
        <circle cx="26" cy="26" r="24" />
        <motion.path
          d="M15 27 l7 7 l15 -16"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ delay: 0.25, duration: 0.45, ease: EASE }}
        />
      </motion.svg>
    </div>
  );
}

function Success({ title, detail, link, onDone }: { title: string; detail: ReactNode; link?: string; onDone: () => void }) {
  return (
    <motion.div
      key="success"
      className="wallet-success"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      <SuccessMark />
      <h2 className="modal-title">{title}</h2>
      <p className="modal-sub">{detail}</p>
      {link && (
        <a className="aqua-link t-b2" href={link} target="_blank" rel="noreferrer">
          View on Voyager ↗
        </a>
      )}
      <button className="btn-place" onClick={onDone}>
        Done
      </button>
    </motion.div>
  );
}

const VIEW_MOTION = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.25, ease: EASE },
} as const;

function WalletTokenLogo({ token, size }: { token: WalletToken; size: number }) {
  return <TokenLogo address={token.token.address} fallback={token.icon} size={size} />;
}

function CopyAddress({ address, label = 'Copy address' }: { address: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      className={copied ? 'btn-secondary copied' : 'btn-secondary'}
      onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={copied ? 'copied' : 'copy'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>
          {copied ? '✓ Copied' : label}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

function ReceiveView({ token, address, onBack }: { token: WalletToken; address: string; onBack: () => void }) {
  return (
    <motion.div key={`receive-${token.symbol}`} className="wallet-modal-body" {...VIEW_MOTION}>
      <button className="modal-back t-b1" onClick={onBack}>
        ← Receive {token.symbol}
      </button>
      <motion.div
        className="qr-frame"
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.05, duration: 0.35, ease: EASE }}
      >
        <QrCode value={address} />
        <span className="qr-badge">
          <WalletTokenLogo token={token} size={36} />
        </span>
      </motion.div>
      <div className="receive-address mono">{address}</div>
      <CopyAddress address={address} />
      <p className="wallet-warning caution t-b3">
        Only send <strong>{token.symbol} on Starknet</strong> to this address. Tokens sent from other chains or other
        assets may be lost.
      </p>
      <div className="connect-note">
        <span className="spinner" /> Watching for incoming {token.symbol}
      </div>
    </motion.div>
  );
}

type DepositMode = 'wallet' | 'trading';
const DEPOSIT_TABS = [
  { value: 'wallet', label: 'To Starknet wallet' },
  { value: 'trading', label: 'To trading account' },
] as const;

function DepositModal({
  open,
  onClose,
  address,
  balances,
  onPoll,
  toTrading,
}: {
  open: boolean;
  onClose: () => void;
  address: string;
  balances: Balances;
  onPoll: () => void;
  toTrading: ReactNode;
}) {
  const [mode, setMode] = useState<DepositMode>('wallet');
  const [symbol, setSymbol] = useState<WalletSymbol | null>(null);
  const [received, setReceived] = useState<{ symbol: WalletSymbol; amount: number } | null>(null);
  const before = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode('wallet');
    setSymbol(null);
    setReceived(null);
  }, [open]);

  useEffect(() => {
    if (!symbol || received) return;
    const timer = window.setInterval(onPoll, RECEIVE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [symbol, received, onPoll]);

  const choose = (next: WalletSymbol) => {
    before.current = balances[next];
    setSymbol(next);
  };

  useEffect(() => {
    if (!symbol || received) return;
    const now = balances[symbol];
    if (before.current === null) before.current = now;
    else if (now !== null && now > before.current) setReceived({ symbol, amount: now - before.current });
  }, [symbol, balances, received]);

  const token = WALLET_TOKENS.find((t) => t.symbol === symbol);

  return (
    <Sheet open={open} onClose={onClose}>
      <AnimatePresence mode="wait" initial={false}>
        {received ? (
          <Success
            title="Funds received"
            detail={
              <>
                <strong>
                  +{formatSize(received.amount, 6)} {received.symbol}
                </strong>{' '}
                landed in your Starknet wallet.
              </>
            }
            onDone={onClose}
          />
        ) : token ? (
          <ReceiveView token={token} address={address} onBack={() => setSymbol(null)} />
        ) : (
          <motion.div key="deposit" className="wallet-modal-body" {...VIEW_MOTION}>
            <h2 className="modal-title">Deposit</h2>
            <Tabs id="deposit-mode" tabs={DEPOSIT_TABS} value={mode} onChange={setMode} />
            <AnimatePresence mode="wait" initial={false}>
              {mode === 'wallet' ? (
                <motion.div key="wallet" className="wallet-modal-body" {...VIEW_MOTION}>
                  <p className="modal-sub">Choose an asset to receive on Starknet.</p>
                  <div className="asset-list">
                    {WALLET_TOKENS.map((t, i) => (
                      <motion.button
                        key={t.symbol}
                        className="asset-row"
                        onClick={() => choose(t.symbol)}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.04 * i, duration: 0.3, ease: EASE }}
                        whileTap={{ scale: 0.98 }}
                      >
                        <WalletTokenLogo token={t} size={32} />
                        <span className="sw-token-name">
                          <span className="t-h4">{t.symbol}</span>
                          <span className="t-b3 muted">{t.name}</span>
                        </span>
                        <span className="sw-token-amount">
                          <span className="t-h4">
                            {balances[t.symbol] === null ? '-' : formatSize(balances[t.symbol] ?? 0, t.displayDecimals)}
                          </span>
                          <span className="t-b3 muted">In wallet</span>
                        </span>
                        <span className="asset-row-caret">›</span>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              ) : (
                <motion.div key="trading" {...VIEW_MOTION}>
                  {toTrading}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}

type SendState =
  | { step: 'form' }
  | { step: 'sending'; label: string }
  | { step: 'done'; amount: string; symbol: WalletSymbol; to: string; url: string }
  | { step: 'error'; message: string };

function parseRecipient(value: string): Address | null {
  if (!STARKNET_ADDRESS.test(value)) return null;
  try {
    return fromAddress(value);
  } catch {
    return null;
  }
}

async function sendToken(
  wallet: WalletInterface,
  token: WalletToken,
  to: Address,
  amount: string,
  gas: GasPlan,
  onStep: (label: string) => void,
) {
  await prepareAccount(wallet, gas, onStep);
  onStep('Sending');
  const tx = await wallet.transfer(token.token, [{ to, amount: Amount.parse(amount, token.token) }], { feeMode: gas.feeMode });
  onStep('Confirming on Starknet');
  await tx.wait();
  return tx;
}

type WithdrawMode = 'wallet' | 'trading';
const WITHDRAW_TABS = [
  { value: 'wallet', label: 'From Starknet wallet' },
  { value: 'trading', label: 'From trading account' },
] as const;

function WithdrawModal({
  open,
  onClose,
  wallet,
  balances,
  onSent,
  fromTrading,
}: {
  open: boolean;
  onClose: () => void;
  wallet: WalletInterface;
  balances: Balances;
  onSent: () => void;
  fromTrading: ReactNode;
}) {
  const { refreshDeployed } = useWallet();
  const [mode, setMode] = useState<WithdrawMode>('wallet');
  const [symbol, setSymbol] = useState<WalletSymbol>('USDC');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [state, setState] = useState<SendState>({ step: 'form' });
  const token = WALLET_TOKENS.find((t) => t.symbol === symbol)!;
  const balance = balances[symbol] ?? 0;

  useEffect(() => {
    if (!open) return;
    setMode('wallet');
    setState({ step: 'form' });
    setAmount('');
  }, [open]);

  const gas = gasPlan(balances);
  const max = Math.max(0, balance - gasReserve(gas, symbol));
  const recipient = parseRecipient(to.trim());

  let blocker: string | null = null;
  if (!to.trim()) blocker = 'Enter a recipient';
  else if (!recipient) blocker = 'Invalid Starknet address';
  else if (BigInt(recipient) === BigInt(wallet.address)) blocker = 'That is your own address';
  else if (!num(amount)) blocker = 'Enter an amount';
  else if (!gas) blocker = NO_GAS_MESSAGE;
  else if (num(amount) > max) blocker = `Insufficient ${symbol}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocker || !recipient || !gas) return;
    try {
      setState({ step: 'sending', label: 'Preparing' });
      const tx = await sendToken(wallet, token, recipient, amount, gas, (label) => setState({ step: 'sending', label }));
      setState({ step: 'done', amount, symbol, to: recipient, url: tx.explorerUrl });
      onSent();
      void refreshDeployed();
    } catch (error) {
      setState({ step: 'error', message: errorText(error) });
    }
  };

  const busy = state.step === 'sending';

  return (
    <Sheet open={open} onClose={busy ? () => undefined : onClose}>
      <AnimatePresence mode="wait" initial={false}>
        {state.step === 'done' ? (
          <Success
            title="Withdrawal sent"
            detail={
              <>
                <strong>
                  {state.amount} {state.symbol}
                </strong>{' '}
                is on its way to <strong>{shorten(state.to, 8, 6)}</strong>.
              </>
            }
            link={state.url}
            onDone={onClose}
          />
        ) : (
          <motion.div key="withdraw" className="wallet-modal-body" {...VIEW_MOTION}>
            <h2 className="modal-title">Withdraw</h2>
            <Tabs id="withdraw-mode" tabs={WITHDRAW_TABS} value={mode} onChange={(next) => !busy && setMode(next)} />
            <AnimatePresence mode="wait" initial={false}>
              {mode === 'trading' ? (
                <motion.div key="trading" {...VIEW_MOTION}>
                  {fromTrading}
                </motion.div>
              ) : (
                <motion.form key="wallet" className="wallet-modal-body" onSubmit={submit} {...VIEW_MOTION}>
                  <p className="modal-sub">Send tokens from your Starknet wallet to any Starknet address.</p>

                  <div className="token-picker">
                    {WALLET_TOKENS.map((t) => (
                      <button
                        type="button"
                        key={t.symbol}
                        className={t.symbol === symbol ? 'token-chip active' : 'token-chip'}
                        onClick={() => {
                          setSymbol(t.symbol);
                          setAmount('');
                        }}
                        disabled={busy}
                      >
                        {t.symbol === symbol && (
                          <motion.span layoutId="token-chip" className="token-chip-bg" transition={{ duration: 0.35, ease: EASE }} />
                        )}
                        <WalletTokenLogo token={t} size={18} />
                        <span className="t-b2">{t.symbol}</span>
                      </button>
                    ))}
                  </div>

                  <label className="glass-field">
                    <span className="t-b3 muted">To</span>
                    <input
                      className="mono"
                      placeholder="0x…"
                      spellCheck={false}
                      value={to}
                      disabled={busy}
                      onChange={(event) => setTo(event.target.value)}
                    />
                  </label>

                  <label className="glass-field">
                    <span className="t-b3 muted">Amount</span>
                    <input
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amount}
                      disabled={busy}
                      onChange={(event) => {
                        const next = event.target.value.replace(',', '.');
                        if (/^\d*\.?\d*$/.test(next)) setAmount(next);
                      }}
                    />
                    <button
                      type="button"
                      className="field-suffix t-b2"
                      disabled={busy || !max}
                      onClick={() => setAmount(String(Number(max.toFixed(Math.min(6, token.token.decimals)))))}
                    >
                      Max
                    </button>
                  </label>
                  <div className="form-row">
                    <span className="t-b3 muted">Available</span>
                    <span className="t-h4">
                      {formatSize(balance, token.displayDecimals)} {symbol}
                    </span>
                  </div>
                  <p className="t-b3 muted">Network fee is paid in {gas?.token ?? 'STRK'}.</p>

                  <AnimatePresence>
                    {state.step === 'error' && (
                      <motion.p className="connect-error-text" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        {state.message}
                      </motion.p>
                    )}
                  </AnimatePresence>

                  <button className="btn-place" disabled={Boolean(blocker) || busy}>
                    {busy ? (
                      <>
                        <span className="spinner dark" /> <span className="btn-label">{state.label}…</span>
                      </>
                    ) : (
                      (blocker ?? `Withdraw ${amount} ${symbol}`)
                    )}
                  </button>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </Sheet>
  );
}

function PrivateKey() {
  const { accessToken, loginMethod } = useWallet();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [privateKey, setPrivateKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!privateKey) return;
    const timer = window.setTimeout(() => setPrivateKey(null), KEY_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [privateKey]);

  if (loginMethod === 'starknet') return null;

  const reveal = async () => {
    setError(null);
    setLoading(true);
    try {
      const { privateKey } = await exportPrivateKey(accessToken);
      setPrivateKey(privateKey);
      setConfirming(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="private-key">
      <AnimatePresence mode="wait" initial={false}>
        {privateKey ? (
          <motion.div
            key="key"
            className="private-key-confirm"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <div className="private-key-value mono">{privateKey}</div>
            <div className="private-key-actions">
              <CopyAddress address={privateKey} label="Copy key" />
              <button className="btn-secondary" onClick={() => setPrivateKey(null)}>
                Hide
              </button>
            </div>
            <p className="t-b3 muted private-key-note">Hidden automatically after 60 seconds.</p>
          </motion.div>
        ) : confirming ? (
          <motion.div
            key="confirm"
            className="private-key-confirm"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <p className="wallet-warning t-b3">
              Anyone with this key controls your Starknet wallet. Never share it or paste it into a website.
            </p>
            <div className="private-key-actions">
              <button className="btn-secondary" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="btn-secondary danger" disabled={loading} onClick={() => void reveal()}>
                {loading ? <span className="spinner" /> : 'Reveal key'}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="show"
            className="private-key-toggle t-b3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setConfirming(true)}
          >
            ⚿ Show private key
          </motion.button>
        )}
      </AnimatePresence>
      {error && <p className="connect-error-text">{error}</p>}
    </div>
  );
}

async function waitForDeployment(wallet: WalletInterface) {
  for (let i = 0; i < DEPLOY_POLL_ATTEMPTS; i++) {
    if (await wallet.isDeployed()) return;
    await new Promise((resolve) => window.setTimeout(resolve, DEPLOY_POLL_MS));
  }
}

function ActivateAccount({ wallet, balances }: { wallet: WalletInterface; balances: Balances }) {
  const { refreshDeployed } = useWallet();
  const [busy, setBusy] = useState(false);
  const gas = gasPlan(balances);

  const activate = async () => {
    if (!gas) return;
    setBusy(true);
    try {
      await wallet.ensureReady({ deploy: 'if_needed', feeMode: gas.feeMode });
      await waitForDeployment(wallet);
      await refreshDeployed();
      toast('success', 'Account activated', 'Your Starknet account is live on mainnet.');
    } catch (error) {
      const detail = errorText(error);
      toast(
        'error',
        'Activation failed',
        /STRK for fees/i.test(detail)
          ? detail
          : `${detail} If you only hold USDC, keep ~0.5 USDC for fees or add a little STRK.`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.button
      className="sw-activate t-b3"
      onClick={() => void activate()}
      disabled={busy || !gas}
      title={gas ? `Deploys your account contract. Gas is paid in ${gas.token}.` : NO_GAS_MESSAGE}
      whileTap={{ scale: 0.96 }}
    >
      {busy ? (
        <>
          <span className="spinner" /> Activating…
        </>
      ) : (
        'Activate account'
      )}
    </motion.button>
  );
}

export function StarknetWalletCard({
  balances,
  priceOf,
  totalUsd,
  loaded,
  onChanged,
  depositToTrading,
  withdrawFromTrading,
  onBridge,
}: {
  balances: Balances;
  priceOf: (t: WalletToken) => number;
  totalUsd: number;
  loaded: boolean;
  onChanged: () => void;
  depositToTrading: ReactNode;
  withdrawFromTrading: ReactNode;
  onBridge?: () => void;
}) {
  const { wallet, address, deployed, tradingAddress, loginMethod } = useWallet();
  const [modal, setModal] = useState<'deposit' | 'withdraw' | null>(null);
  const quantum = useQuantumStatus();
  const usesBramble = loginMethod === 'starknet' && /bramble/i.test(lastStarknetWalletName() ?? '');

  return (
    <motion.section
      className="glass-card starknet-wallet"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      <div className="sw-head">
        <div className="sw-title">
          <span className="address-label">Starknet wallet</span>
          <span className="network-chip">Starknet</span>
          <span className={deployed ? 'sw-status live' : 'sw-status'}>
            <span className="status-dot" />
            <span className="t-b3">{deployed ? 'Active' : 'Not activated'}</span>
          </span>
          {!deployed && wallet && <ActivateAccount wallet={wallet} balances={balances} />}
          {quantum && <QuantumBadge status={quantum} />}
          {!quantum && deployed && usesBramble && (
            <a className="aqua-link t-b3" href="https://bramble.fi/docs/" target="_blank" rel="noreferrer">
              Turn on quantum protection in Bramble ↗
            </a>
          )}
        </div>
        <div className="sw-address">
          <span className="mono">{address ? shorten(address, 10, 8) : '-'}</span>
          {address && <CopyButton value={address} />}
          {address && (
            <a className="aqua-link t-b3" href={`https://voyager.online/contract/${address}`} target="_blank" rel="noreferrer">
              Voyager ↗
            </a>
          )}
        </div>
      </div>

      <div className="sw-hero">
        <div className="sw-total">
          <span className="t-b2 muted">Total balance</span>
          {loaded ? (
            <motion.span key={Math.round(totalUsd * 100)} className="sw-total-value" initial={{ opacity: 0.4, y: 4 }} animate={{ opacity: 1, y: 0 }}>
              {formatUsd(totalUsd)}
            </motion.span>
          ) : (
            <span className="shimmer sw-total-skeleton" />
          )}
        </div>
        <div className="sw-actions">
          <motion.button className="sw-action" whileTap={{ scale: 0.96 }} onClick={() => setModal('deposit')} disabled={!address}>
            <span className="sw-action-icon">↓</span>
            <span className="t-b2">Deposit</span>
          </motion.button>
          <motion.button
            className="sw-action sw-action-bridge"
            whileTap={{ scale: 0.96 }}
            onClick={() => onBridge?.()}
            disabled={!onBridge || !tradingAddress}
          >
            <span className="sw-action-icon">↔</span>
            <span className="t-b2">Bridge</span>
          </motion.button>
          <motion.button className="sw-action" whileTap={{ scale: 0.96 }} onClick={() => setModal('withdraw')} disabled={!wallet}>
            <span className="sw-action-icon">↑</span>
            <span className="t-b2">Withdraw</span>
          </motion.button>
        </div>
      </div>

      <div className="sw-tokens">
        {WALLET_TOKENS.map((t, i) => {
          const amount = balances[t.symbol];
          return (
            <motion.div
              key={t.symbol}
              className="sw-token"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.3, ease: EASE }}
            >
              <WalletTokenLogo token={t} size={28} />
              <span className="sw-token-name">
                <span className="t-h4">{t.symbol}</span>
                <span className="t-b3 muted">{t.name}</span>
              </span>
              <span className="sw-token-amount">
                {amount === null ? (
                  <span className="shimmer sw-amount-skeleton" />
                ) : (
                  <>
                    <span className="t-h4">{formatSize(amount, t.displayDecimals)}</span>
                    <span className="t-b3 muted">{formatUsd(amount * priceOf(t))}</span>
                  </>
                )}
              </span>
            </motion.div>
          );
        })}
      </div>

      <ShieldedBalanceSection wallet={wallet} address={address} publicBalances={balances} priceOf={priceOf} />

      {address && <PrivateKey />}

      {address && (
        <DepositModal
          open={modal === 'deposit'}
          onClose={() => setModal(null)}
          address={address}
          balances={balances}
          onPoll={onChanged}
          toTrading={depositToTrading}
        />
      )}
      {wallet && (
        <WithdrawModal
          open={modal === 'withdraw'}
          onClose={() => setModal(null)}
          wallet={wallet}
          balances={balances}
          onSent={onChanged}
          fromTrading={withdrawFromTrading}
        />
      )}
    </motion.section>
  );
}

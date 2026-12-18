import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useLogin, useLoginWithEmail, usePrivy } from '@privy-io/react-auth';
import { useStarknetProvider } from '@starknet-io/get-starknet-ui';
import { useWallet, type SetupStage } from '../wallet/context';
import { loginWithStarknetWallet } from '../lib/starknetLogin';
import type { SelectedStarknetWallet } from '../lib/externalStarknetWallet';
import { loginWithSolanaWallet } from '../lib/solanaLogin';
import { shorten } from '../lib/format';
import starknetLogo from '../assets/icons/starknet.png';
import evmLogo from '../assets/icons/evm.png';
import solanaLogo from '../assets/icons/solana.png';

type View = 'choose' | 'starknet' | 'code' | 'setup';

function installUrl(downloads?: Record<string, string>): string | null {
  if (!downloads) return null;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const order = /Firefox/i.test(ua)
    ? ['firefox', 'chrome', 'edge', 'safari']
    : /Edg/i.test(ua)
      ? ['edge', 'chrome', 'firefox', 'safari']
      : /Safari/i.test(ua) && !/Chrome/i.test(ua)
        ? ['safari', 'chrome', 'firefox', 'edge']
        : ['chrome', 'firefox', 'edge', 'safari'];
  for (const key of order) {
    const url = downloads[key];
    if (url && /^https:\/\//i.test(url)) return url;
  }
  return Object.values(downloads).find((url) => /^https:\/\//i.test(url)) ?? null;
}

const STEPS: { stage: SetupStage; label: string }[] = [
  { stage: 'accounts', label: 'Creating your accounts' },
  { stage: 'starknet', label: 'Linking your Starknet account' },
  { stage: 'done', label: 'Ready to trade' },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLOSE_AFTER_READY_MS = 1100;

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error:\s*/, '');
}

function Steps() {
  const { stage, status, error, retry, address } = useWallet();
  const activeIndex = status === 'ready' ? STEPS.length : STEPS.findIndex((s) => s.stage === stage);

  return (
    <div className="connect-steps">
      {STEPS.map((step, i) => {
        const state = i < activeIndex ? 'done' : i === activeIndex ? (error ? 'failed' : 'active') : 'todo';
        return (
          <motion.div
            key={step.stage}
            className={`connect-step ${state}`}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.08 }}
          >
            <span className="connect-step-icon">
              {state === 'done' ? '✓' : state === 'failed' ? '!' : state === 'active' ? <span className="spinner" /> : ''}
            </span>
            <span>{step.label}</span>
          </motion.div>
        );
      })}
      {status === 'ready' && address && (
        <motion.p className="connect-note" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          Starknet account {shorten(address, 8, 6)}
        </motion.p>
      )}
      {error && (
        <motion.div className="connect-error" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
          <span>{error}</span>
          <button className="btn-connect" onClick={retry}>
            Try again
          </button>
        </motion.div>
      )}
    </div>
  );
}

export function ConnectModal({
  open,
  onClose,
  onAuthenticated,
}: {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
}) {
  const { authenticated, user } = usePrivy();
  const {
    status,
    logout,
    beginStarknetSession,
    beginSolanaSession,
    loginMethod,
    starknetLoginAddress,
    evmAddress,
    solanaAddress,
  } = useWallet();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const { login: openWalletLogin } = useLogin();
  const { wallets: starknetWallets } = useStarknetProvider();
  const [view, setView] = useState<View>('choose');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [connectingWallet, setConnectingWallet] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const wasAuthenticated = useRef(authenticated);

  useEffect(() => {
    if (!open) {
      setConnectingWallet(null);
      setEmailBusy(false);
      return;
    }
    setError(null);
    if (status === 'connecting' || status === 'ready') {
      setView('setup');
      return;
    }
    setView('choose');
    // A leftover Privy session must not skip the login choice; drop it so the user signs in again.
    if (authenticated) void logout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const justLoggedIn = authenticated && !wasAuthenticated.current;
    wasAuthenticated.current = authenticated;
    if (open && justLoggedIn) {
      setView('setup');
      onAuthenticated();
    }
  }, [open, authenticated, onAuthenticated]);

  const loginLabel =
    loginMethod === 'starknet' && starknetLoginAddress
      ? shorten(starknetLoginAddress, 8, 6)
      : loginMethod === 'solana' && solanaAddress
        ? shorten(solanaAddress, 6, 4)
        : (user?.email?.address ??
          (evmAddress
            ? shorten(evmAddress, 6, 4)
            : solanaAddress
              ? shorten(solanaAddress, 6, 4)
              : user?.wallet?.address
                ? shorten(user.wallet.address, 6, 4)
                : null));

  useEffect(() => {
    if (!open || view !== 'setup' || status !== 'ready') return;
    const timer = window.setTimeout(onClose, CLOSE_AFTER_READY_MS);
    return () => window.clearTimeout(timer);
  }, [open, view, status, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const submitEmail = async (event: FormEvent) => {
    event.preventDefault();
    if (!EMAIL.test(email.trim())) return setError('Enter a valid email address');
    setEmailBusy(true);
    setError(null);
    try {
      await sendCode({ email: email.trim() });
      setCode('');
      setView('code');
      window.setTimeout(() => codeInput.current?.focus(), 50);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setEmailBusy(false);
    }
  };

  const submitCode = async (value: string) => {
    if (value.length !== 6) return;
    setEmailBusy(true);
    setError(null);
    try {
      await loginWithCode({ code: value });
    } catch (err) {
      setError(errorText(err));
      setCode('');
    } finally {
      setEmailBusy(false);
    }
  };

  const connectStarknetWallet = async (selected: SelectedStarknetWallet, name: string) => {
    setError(null);
    setConnectingWallet(name);
    try {
      const result = await loginWithStarknetWallet(selected);
      setView('setup');
      beginStarknetSession({
        sessionToken: result.sessionToken,
        loginAddress: result.loginAddress,
        tradingAddress: result.trading.address,
        wallet: result.wallet,
      });
    } catch (err) {
      const message = errorText(err);
      if (!/user rejected|cancelled|canceled|refused|USER_REFUSED|no starknet wallet selected/i.test(message)) {
        setError(message);
      }
    } finally {
      setConnectingWallet(null);
    }
  };

  const submitSolana = async () => {
    setError(null);
    setEmailBusy(true);
    try {
      const result = await loginWithSolanaWallet();
      setView('setup');
      beginSolanaSession({
        sessionToken: result.sessionToken,
        loginAddress: result.loginAddress,
        tradingAddress: result.trading.address,
      });
    } catch (err) {
      const message = errorText(err);
      if (!/user rejected|cancelled|canceled|refused/i.test(message)) {
        setError(message);
      }
      setView('choose');
    } finally {
      setEmailBusy(false);
    }
  };

  const title =
    view === 'setup'
      ? 'Setting up'
      : view === 'code'
        ? 'Check your email'
        : view === 'starknet'
          ? 'Connect Starknet wallet'
          : 'Connect to CircuitX';

  const installedStarknet = starknetWallets.filter((w) => w.state === 'available');
  const otherStarknet = starknetWallets.filter((w) => w.state === 'unavailable');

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
            className="modal connect-modal"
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
            <div className="connect-brand">
              <img src="/favicon-512.png" alt="" />
            </div>
            <h2 className="modal-title">{title}</h2>

            <AnimatePresence mode="wait" initial={false}>
              {view === 'choose' && (
                <motion.div
                  key="choose"
                  className="connect-body"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <p className="modal-sub">Trade perpetuals with your Starknet balance. One account, no bridging.</p>
                  <form onSubmit={submitEmail} className="connect-form">
                    <input
                      className="connect-input"
                      type="email"
                      placeholder="you@email.com"
                      autoFocus
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                    <button className="btn-place" disabled={emailBusy}>
                      {emailBusy ? <span className="spinner dark" /> : 'Continue with email'}
                    </button>
                  </form>
                  <div className="connect-divider">
                    <span>or</span>
                  </div>
                  <button
                    className="connect-option"
                    disabled={emailBusy}
                    onClick={() => {
                      setError(null);
                      setView('starknet');
                    }}
                  >
                    <span className="connect-option-icon">
                      <img src={starknetLogo} alt="" width={32} height={32} />
                    </span>
                    <span className="connect-option-text">
                      <strong>Starknet wallet</strong>
                      <span className="muted">Bramble, OKX, Ready, Braavos</span>
                    </span>
                    <span className="muted">→</span>
                  </button>
                  <button
                    className="connect-option"
                    disabled={emailBusy}
                    onClick={() => {
                      setError(null);
                      openWalletLogin({ loginMethods: ['wallet'], walletChainType: 'ethereum-only' });
                    }}
                  >
                    <span className="connect-option-icon">
                      <img src={evmLogo} alt="" width={32} height={32} />
                    </span>
                    <span className="connect-option-text">
                      <strong>EVM wallet</strong>
                      <span className="muted">MetaMask, Rabby, Coinbase, WalletConnect</span>
                    </span>
                    <span className="muted">→</span>
                  </button>
                  <p className="connect-hint t-b3 muted">
                    Already have a Starknet account in OKX? Use <strong>Starknet wallet</strong> above so CircuitX
                    keeps that address. EVM login creates a new Starknet funds wallet.
                  </p>
                  <button className="connect-option" disabled={emailBusy} onClick={() => void submitSolana()}>
                    <span className="connect-option-icon">
                      <img src={solanaLogo} alt="" width={32} height={32} />
                    </span>
                    <span className="connect-option-text">
                      <strong>Solana wallet</strong>
                      <span className="muted">Phantom, Solflare</span>
                    </span>
                    <span className="muted">→</span>
                  </button>
                </motion.div>
              )}

              {view === 'starknet' && (
                <motion.div
                  key="starknet"
                  className="connect-body"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <p className="modal-sub">Choose a Starknet wallet to connect and keep your existing address.</p>
                  <div className="connect-wallet-list">
                    {installedStarknet.map((item) => {
                      const icon = item.wallet.icon || item.info?.icon || starknetLogo;
                      const busy = connectingWallet === item.name;
                      return (
                        <button
                          key={item.name}
                          type="button"
                          className="connect-option"
                          disabled={Boolean(connectingWallet)}
                          onClick={() => void connectStarknetWallet(item.wallet, item.name)}
                        >
                          <span className="connect-option-icon">
                            <img src={icon} alt="" width={28} height={28} />
                          </span>
                          <span className="connect-option-text">
                            <strong>{item.name}</strong>
                            <span className="muted">Installed</span>
                          </span>
                          <span className="muted">{busy ? <span className="spinner" /> : '→'}</span>
                        </button>
                      );
                    })}
                    {otherStarknet.map((item) => {
                      const href = installUrl(item.info.downloads as Record<string, string>);
                      if (!href) return null;
                      return (
                        <a
                          key={item.info.id}
                          className="connect-option"
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <span className="connect-option-icon">
                            <img src={item.info.icon || starknetLogo} alt="" width={28} height={28} />
                          </span>
                          <span className="connect-option-text">
                            <strong>{item.name}</strong>
                            <span className="muted">Install extension</span>
                          </span>
                          <span className="muted">↗</span>
                        </a>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={Boolean(connectingWallet)}
                    onClick={() => {
                      setError(null);
                      setView('choose');
                    }}
                  >
                    ← Back
                  </button>
                </motion.div>
              )}

              {view === 'code' && (
                <motion.div
                  key="code"
                  className="connect-body"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  <p className="modal-sub">
                    Enter the 6-digit code sent to <strong>{email}</strong>
                  </p>
                  <div className="otp" onClick={() => codeInput.current?.focus()}>
                    {Array.from({ length: 6 }, (_, i) => (
                      <span key={i} className={`otp-cell ${i === code.length ? 'current' : ''} ${code[i] ? 'filled' : ''}`}>
                        {code[i] ?? ''}
                      </span>
                    ))}
                    <input
                      ref={codeInput}
                      className="otp-input"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={code}
                      disabled={emailBusy}
                      onChange={(event) => {
                        const next = event.target.value.replace(/\D/g, '').slice(0, 6);
                        setCode(next);
                        if (next.length === 6) void submitCode(next);
                      }}
                    />
                  </div>
                  {emailBusy && (
                    <div className="connect-note">
                      <span className="spinner" /> Verifying
                    </div>
                  )}
                  <button className="link-btn" onClick={() => setView('choose')}>
                    Use a different email
                  </button>
                </motion.div>
              )}

              {view === 'setup' && (
                <motion.div
                  key="setup"
                  className="connect-body"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                >
                  {loginLabel && (
                    <p className="modal-sub">
                      {loginMethod === 'starknet' ? (
                        <>
                          Linking a trading account to your Starknet wallet <strong>{loginLabel}</strong>. Connect the
                          same wallet next time to keep the same trading account.
                        </>
                      ) : loginMethod === 'solana' ? (
                        <>
                          Generating your Starknet and trading accounts, pegged to Solana wallet{' '}
                          <strong>{loginLabel}</strong>. Connect the same wallet next time to keep the same accounts.
                        </>
                      ) : (
                        <>
                          Generating your Starknet and trading accounts, linked to <strong>{loginLabel}</strong>. Log
                          in the same way next time to get the same accounts.
                        </>
                      )}
                    </p>
                  )}
                  <Steps />
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {error && (
                <motion.p className="connect-error-text" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  {error}
                </motion.p>
              )}
            </AnimatePresence>

            <p className="modal-foot">
              {loginMethod === 'starknet'
                ? 'Secured with Starknet signature'
                : loginMethod === 'solana'
                  ? 'Secured with Solana signature'
                  : 'Secured by Privy'}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import { useAccount } from '../../hooks/useAccount';
import { withdrawToArbitrum } from '../../services/exchange';
import { bridgeToSolana, bridgeToStarknet, getBridgeQuote, type BridgeAsset } from '../../services/bridge';
import { formatUsd, num } from '../../lib/format';
import { toast } from '../Toaster';
import { CopyButton } from '../CopyButton';
import { Tabs } from '../Tabs';
import { Sheet } from './StarknetWalletCard';
import { DepositCard } from './DepositCard';
import { SolanaDepositCard } from './SolanaDepositCard';
import { MIN_BRIDGE, MIN_GAS_ETH } from './WithdrawCard';
import type { Transfer } from '../../hooks/useTransfers';
import type { Balances } from '../../hooks/useStarknetBalances';

const EASE = [0.22, 1, 0.36, 1] as const;
const MIN_WITHDRAW = 2;
const WITHDRAW_FEE = 1;
/** Keep this much ETH on Arbitrum after an ETH bridge so the tx can still pay gas. */
const ETH_GAS_RESERVE = 0.00005;
const MIN_ETH_BRIDGE = 0.0001;

type Direction = 'to_starknet' | 'to_trading';
type Phase = 'form' | 'working' | 'success';

function directionTabs(solanaUser: boolean) {
  return [
    { value: 'to_starknet' as const, label: solanaUser ? 'To Solana' : 'To Starknet' },
    { value: 'to_trading' as const, label: solanaUser ? 'From Solana' : 'To trading' },
  ];
}

function formatEth(value: number) {
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 6 })} ETH`;
}

export function BridgeModal({
  open,
  onClose,
  balances,
  arbitrumUsdc,
  arbitrumEth,
  onChanged,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  balances: Balances;
  arbitrumUsdc: number | null;
  arbitrumEth: number | null;
  onChanged: () => void;
  onSubmitted: (transfer: Omit<Transfer, 'createdAt' | 'status'>) => void;
}) {
  const { accessToken, tradingAddress, loginMethod } = useWallet();
  const solanaUser = loginMethod === 'solana';
  const account = useAccount();
  const [direction, setDirection] = useState<Direction>('to_starknet');
  const [asset, setAsset] = useState<BridgeAsset>('USDC');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>('form');
  const [successDetail, setSuccessDetail] = useState('');
  const [receive, setReceive] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  const [eta, setEta] = useState<string | null>(null);

  const readyUsdc = arbitrumUsdc ?? 0;
  const readyEth = arbitrumEth ?? 0;
  const spendableEth = Math.max(0, readyEth - ETH_GAS_RESERVE);
  const needsGasForUsdc = asset === 'USDC' && arbitrumEth !== null && arbitrumEth < MIN_GAS_ETH;
  const value = num(amount);

  useEffect(() => {
    if (solanaUser && asset === 'ETH') setAsset('USDC');
  }, [solanaUser, asset]);

  useEffect(() => {
    if (!open) {
      setPhase('form');
      setBusy(false);
      setSuccessDetail('');
      setAmount('');
      setAsset('USDC');
      setReceive(null);
      setFee(null);
      setEta(null);
    }
  }, [open]);

  useEffect(() => {
    setAmount('');
    setReceive(null);
    setFee(null);
    setEta(null);
  }, [asset, direction]);

  useEffect(() => {
    if (direction !== 'to_starknet') return;
    const quoteAmount = asset === 'USDC' ? (readyUsdc >= MIN_BRIDGE ? readyUsdc : 0) : value;
    if (!quoteAmount || (asset === 'ETH' && quoteAmount < MIN_ETH_BRIDGE)) {
      setReceive(null);
      setFee(null);
      setEta(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getBridgeQuote('withdraw', quoteAmount, asset)
        .then(({ quote }) => {
          if (cancelled) return;
          setReceive(quote?.receive_amount ?? null);
          setFee(quote?.total_fee ?? null);
          const raw = quote?.avg_completion_time;
          if (!raw) setEta(null);
          else {
            const [h = '0', m = '0', s = '0'] = raw.split('.')[0].split(':');
            const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
            setEta(seconds < 60 ? `~${Math.max(seconds, 5)}s` : `~${Math.round(seconds / 60)} min`);
          }
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [direction, asset, readyUsdc, value]);

  let withdrawBlocker: string | null = null;
  if (!value) withdrawBlocker = 'Enter an amount';
  else if (value < MIN_WITHDRAW) withdrawBlocker = `Minimum is ${formatUsd(MIN_WITHDRAW)}`;
  else if (value > account.withdrawable) withdrawBlocker = 'Exceeds withdrawable balance';

  let ethBlocker: string | null = null;
  if (!value) ethBlocker = 'Enter an amount';
  else if (value < MIN_ETH_BRIDGE) ethBlocker = `Minimum is ${MIN_ETH_BRIDGE} ETH`;
  else if (value > spendableEth) ethBlocker = 'Exceeds spendable ETH (gas reserve)';
  else if (readyEth < MIN_GAS_ETH) ethBlocker = 'Need more ETH for gas';

  const release = async () => {
    if (withdrawBlocker) return;
    setBusy(true);
    setPhase('working');
    try {
      await withdrawToArbitrum(value, accessToken);
      setAmount('');
      account.refresh();
      onChanged();
      setSuccessDetail(`${formatUsd(value)} is releasing from trading. Bridge USDC once it lands.`);
      setPhase('success');
      toast('success', 'Withdrawal started', 'Funds will be ready to bridge shortly.');
    } catch (error) {
      setPhase('form');
      toast('error', 'Withdrawal failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const bridgeUsdc = async () => {
    if (!readyUsdc || readyUsdc < MIN_BRIDGE || needsGasForUsdc) return;
    setBusy(true);
    setPhase('working');
    try {
      const result = solanaUser
        ? await bridgeToSolana(readyUsdc, accessToken)
        : await bridgeToStarknet(readyUsdc, accessToken, 'USDC');
      onSubmitted({ id: result.swapId, direction: 'withdraw', amount: readyUsdc, asset: 'USDC' });
      onChanged();
      const dest = solanaUser ? 'Solana' : 'Starknet';
      setSuccessDetail(`${formatUsd(readyUsdc)} USDC is bridging to your ${dest} wallet.`);
      setPhase('success');
      toast('success', `Bridging to ${dest}`, `USDC will arrive in your ${dest} account shortly.`);
    } catch (error) {
      setPhase('form');
      toast('error', 'Bridge failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const bridgeEth = async () => {
    if (ethBlocker) return;
    setBusy(true);
    setPhase('working');
    try {
      const result = await bridgeToStarknet(value, accessToken, 'ETH');
      onSubmitted({ id: result.swapId, direction: 'withdraw', amount: value, asset: 'ETH' });
      onChanged();
      setSuccessDetail(`${formatEth(value)} is bridging to your Starknet wallet.`);
      setPhase('success');
      setAmount('');
      toast('success', 'Bridging ETH to Starknet', 'ETH will arrive in your Starknet account shortly.');
    } catch (error) {
      setPhase('form');
      toast('error', 'Bridge failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="wallet-modal-body bridge-modal">
        <AnimatePresence mode="wait" initial={false}>
          {phase === 'success' ? (
            <motion.div
              key="success"
              className="wallet-success"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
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
              <h2 className="modal-title">On the way</h2>
              <p className="modal-sub">{successDetail}</p>
              <motion.button className="btn-place" whileTap={{ scale: 0.98 }} onClick={onClose}>
                Done
              </motion.button>
              {readyUsdc >= MIN_BRIDGE && !needsGasForUsdc && successDetail.includes('releasing') && (
                <motion.button className="btn-secondary" whileTap={{ scale: 0.98 }} onClick={() => setPhase('form')}>
                  Bridge when ready
                </motion.button>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="form"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
              <h2 className="modal-title">Bridge</h2>
              <p className="modal-sub">
                {solanaUser
                  ? 'Move USDC between Solana and your trading balance via Layerswap.'
                  : 'Move USDC or ETH from Arbitrum to Starknet, or fund trading from Starknet.'}
              </p>

              <div className="bridge-route">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={direction}
                    className="bridge-route-track"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: EASE }}
                  >
                    <span className="bridge-pill">
                      {direction === 'to_starknet' ? 'Trading' : solanaUser ? 'Solana' : 'Starknet'}
                    </span>
                    <motion.span
                      className="bridge-arrow"
                      animate={{ x: [0, 4, 0] }}
                      transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                    >
                      ↔
                    </motion.span>
                    <span className="bridge-pill accent">
                      {direction === 'to_starknet' ? (solanaUser ? 'Solana' : 'Starknet') : 'Trading'}
                    </span>
                  </motion.div>
                </AnimatePresence>
              </div>

              <Tabs
                id="bridge-direction"
                className="bridge-tabs"
                tabs={directionTabs(solanaUser)}
                value={direction}
                onChange={setDirection}
              />

              <AnimatePresence mode="wait" initial={false}>
                {direction === 'to_trading' ? (
                  <motion.div
                    key="to-trading"
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.25, ease: EASE }}
                  >
                    {solanaUser ? (
                      <SolanaDepositCard
                        onDeposited={() => {
                          onChanged();
                          account.refresh();
                        }}
                        onSubmitted={onSubmitted}
                      />
                    ) : (
                      <DepositCard
                        balances={balances}
                        onDeposited={() => {
                          onChanged();
                          account.refresh();
                        }}
                        onSubmitted={onSubmitted}
                      />
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="to-starknet"
                    className="transfer-panel bridge-panel"
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ duration: 0.25, ease: EASE }}
                  >
                    <div className="bridge-balances">
                      <div className="bridge-balance">
                        <span className="t-b3 muted">Trading USDC</span>
                        <strong>{formatUsd(account.withdrawable)}</strong>
                      </div>
                      <div className="bridge-balance">
                        <span className="t-b3 muted">Arb USDC</span>
                        <strong className={readyUsdc ? 'up' : ''}>
                          {arbitrumUsdc === null ? '—' : formatUsd(readyUsdc)}
                        </strong>
                      </div>
                      <div className="bridge-balance">
                        <span className="t-b3 muted">Arb ETH</span>
                        <strong className={readyEth ? 'up' : ''}>
                          {arbitrumEth === null ? '—' : formatEth(readyEth)}
                        </strong>
                      </div>
                    </div>

                    <div className="bridge-asset-row">
                      <button
                        type="button"
                        className={asset === 'USDC' ? 'bridge-asset active' : 'bridge-asset'}
                        onClick={() => setAsset('USDC')}
                      >
                        <span className="bridge-asset-dot usdc" />
                        USDC
                      </button>
                      {!solanaUser && (
                        <button
                          type="button"
                          className={asset === 'ETH' ? 'bridge-asset active' : 'bridge-asset'}
                          onClick={() => setAsset('ETH')}
                        >
                          <span className="bridge-asset-dot eth" />
                          ETH
                        </button>
                      )}
                    </div>

                    {asset === 'USDC' ? (
                      readyUsdc >= MIN_BRIDGE ? (
                        <>
                          <AnimatePresence>
                            {(receive !== null || fee !== null) && (
                              <motion.div
                                className="quote-box"
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                              >
                                <div className="form-row">
                                  <span className="muted">You receive</span>
                                  <span>{receive === null ? '—' : formatUsd(receive)}</span>
                                </div>
                                <div className="form-row">
                                  <span className="muted">Bridge fee</span>
                                  <span>{fee === null ? '—' : formatUsd(fee)}</span>
                                </div>
                                {eta && (
                                  <div className="form-row">
                                    <span className="muted">ETA</span>
                                    <span>{eta}</span>
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {needsGasForUsdc && tradingAddress && (
                            <div className="wallet-warning caution">
                              <span>
                                Send a little <strong>ETH on Arbitrum</strong> (~$0.50) for gas, or bridge ETH after you
                                top up:
                              </span>
                              <span className="mono">
                                {tradingAddress} <CopyButton value={tradingAddress} />
                              </span>
                            </div>
                          )}

                          <motion.button
                            className="btn-place"
                            disabled={needsGasForUsdc || busy}
                            onClick={() => void bridgeUsdc()}
                            whileTap={{ scale: 0.98 }}
                          >
                            {busy ? <span className="spinner dark" /> : `Bridge ${formatUsd(readyUsdc)} USDC`}
                          </motion.button>
                        </>
                      ) : (
                        <>
                          <p className="modal-sub bridge-hint">
                            Release USDC from trading first. When it lands on Arbitrum, bridge it here.
                          </p>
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
                            <span className="muted">Release fee</span>
                            <span>{formatUsd(WITHDRAW_FEE)}</span>
                          </div>
                          <motion.button
                            className="btn-place"
                            disabled={Boolean(withdrawBlocker) || busy}
                            onClick={() => void release()}
                            whileTap={{ scale: 0.98 }}
                          >
                            {busy ? <span className="spinner dark" /> : (withdrawBlocker ?? 'Release from trading')}
                          </motion.button>
                        </>
                      )
                    ) : (
                      <>
                        <p className="modal-sub bridge-hint">
                          Bridge ETH from your trading account on Arbitrum to Starknet. A small reserve stays for gas.
                        </p>
                        <label className="field big">
                          <span className="field-label">Amount (ETH)</span>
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
                            disabled={spendableEth <= 0}
                            onClick={() => setAmount(String(Math.floor(spendableEth * 1e6) / 1e6))}
                          >
                            Max
                          </button>
                        </label>
                        <div className="form-row">
                          <span className="muted">Spendable</span>
                          <span>{formatEth(spendableEth)}</span>
                        </div>
                        <div className="form-row">
                          <span className="muted">Gas reserve</span>
                          <span>{formatEth(ETH_GAS_RESERVE)}</span>
                        </div>
                        <AnimatePresence>
                          {(receive !== null || fee !== null) && (
                            <motion.div
                              className="quote-box"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                            >
                              <div className="form-row">
                                <span className="muted">You receive</span>
                                <span>{receive === null ? '—' : formatEth(receive)}</span>
                              </div>
                              <div className="form-row">
                                <span className="muted">Bridge fee</span>
                                <span>{fee === null ? '—' : formatEth(fee)}</span>
                              </div>
                              {eta && (
                                <div className="form-row">
                                  <span className="muted">ETA</span>
                                  <span>{eta}</span>
                                </div>
                              )}
                            </motion.div>
                          )}
                        </AnimatePresence>
                        {spendableEth <= 0 && tradingAddress && (
                          <div className="wallet-warning caution">
                            <span>
                              Send <strong>ETH on Arbitrum</strong> to your trading account, then bridge it to Starknet:
                            </span>
                            <span className="mono">
                              {tradingAddress} <CopyButton value={tradingAddress} />
                            </span>
                          </div>
                        )}
                        <motion.button
                          className="btn-place"
                          disabled={Boolean(ethBlocker) || busy}
                          onClick={() => void bridgeEth()}
                          whileTap={{ scale: 0.98 }}
                        >
                          {busy ? <span className="spinner dark" /> : (ethBlocker ?? `Bridge ${formatEth(value || 0)}`)}
                        </motion.button>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Sheet>
  );
}

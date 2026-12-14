import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { motion } from 'motion/react';
import swapIcon from '../../assets/icons/swap.svg';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import type { SpotMarket } from '../../markets/context';
import { useAccount } from '../../hooks/useAccount';
import { useWallet } from '../../wallet/context';
import { useStarknetBalances, WALLET_TOKENS, type WalletSymbol } from '../../hooks/useStarknetBalances';
import { useTransfers } from '../../hooks/useTransfers';
import { Sheet } from '../portfolio/StarknetWalletCard';
import { WithdrawCard, MIN_BRIDGE, MIN_GAS_ETH } from '../portfolio/WithdrawCard';
import { executeAvnuSwap, getAvnuQuote } from '../../services/avnuSwap';
import { avnuSpotDisplay } from '../../lib/avnuSpot';
import { gasPlan, gasReserve, NO_GAS_MESSAGE } from '../../lib/starknetFees';
import { arbitrumEthBalance, arbitrumUsdcBalance } from '../../lib/arbitrum';
import { formatPrice, formatSize, formatUsd, num } from '../../lib/format';

type Side = 'buy' | 'sell';
type PayWith = Extract<WalletSymbol, 'USDC' | 'USDT' | 'WBTC'>;

const PAY_OPTIONS: PayWith[] = ['USDC', 'USDT', 'WBTC'];
const MIN_NOTIONAL = 1;
const EASE = [0.22, 1, 0.36, 1] as const;

function Field({
  label,
  value,
  onChange,
  suffix,
  onSuffix,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  suffix?: ReactNode;
  onSuffix?: () => void;
}) {
  return (
    <label className="glass-field">
      <span className="t-b3 muted">{label}</span>
      <input
        inputMode="decimal"
        placeholder="0.00"
        value={value}
        onChange={(event) => {
          const next = event.target.value.replace(',', '.');
          if (/^\d*\.?\d*$/.test(next)) onChange(next);
        }}
      />
      {suffix && (
        <button type="button" className="field-suffix t-b2" onClick={onSuffix} disabled={!onSuffix}>
          {suffix}
          {onSuffix && <img src={swapIcon} alt="" />}
        </button>
      )}
    </label>
  );
}

export function StarknetSpotOrderForm({ market }: { market: SpotMarket }) {
  const { status, login, wallet, address, tradingAddress } = useWallet();
  const account = useAccount();
  const starknet = useStarknetBalances(wallet);
  const { add: addTransfer } = useTransfers(address);
  const [side, setSide] = useState<Side>('buy');
  const [payWith, setPayWith] = useState<PayWith>('USDC');
  const [amount, setAmount] = useState('');
  const [quoteOut, setQuoteOut] = useState<number | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [funding, setFunding] = useState(false);
  const [arbUsdc, setArbUsdc] = useState<number | null>(null);
  const [arbEth, setArbEth] = useState<number | null>(null);

  const isBuy = side === 'buy';
  const assetSymbol = market.symbol as WalletSymbol;
  const display = market.display ?? avnuSpotDisplay(market.symbol);
  const sellSymbol: WalletSymbol = isBuy ? payWith : assetSymbol;
  const buySymbol: WalletSymbol = isBuy ? assetSymbol : 'USDC';
  const sellToken = WALLET_TOKENS.find((t) => t.symbol === sellSymbol);
  const buyToken = WALLET_TOKENS.find((t) => t.symbol === buySymbol);
  const available = starknet.balances[sellSymbol] ?? 0;
  const plan = gasPlan(starknet.balances);
  const spendable = Math.max(0, available - gasReserve(plan, sellSymbol));
  const value = num(amount);
  const mid = market.midPx || 0;
  const notional = isBuy
    ? payWith === 'USDC' || payWith === 'USDT'
      ? value
      : value * (sellToken ? starknet.priceOf(sellToken) : 0)
    : value * mid;

  useEffect(() => {
    if (!tradingAddress) {
      setArbUsdc(null);
      setArbEth(null);
      return;
    }
    let cancelled = false;
    const load = () =>
      Promise.all([arbitrumUsdcBalance(tradingAddress as `0x${string}`), arbitrumEthBalance(tradingAddress as `0x${string}`)])
        .then(([usdc, eth]) => {
          if (cancelled) return;
          setArbUsdc(usdc);
          setArbEth(eth);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tradingAddress]);

  useEffect(() => {
    if (!address || !(value > 0) || value > spendable) {
      setQuoteOut(null);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    const timer = window.setTimeout(() => {
      void getAvnuQuote({ sell: sellSymbol, buy: buySymbol, sellAmount: amount, takerAddress: address })
        .then((q) => {
          if (!cancelled) setQuoteOut(q.buyOut);
        })
        .catch(() => {
          if (!cancelled) setQuoteOut(null);
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [address, amount, value, spendable, sellSymbol, buySymbol, market.symbol]);

  const fundingHint = useMemo(() => {
    if (!isBuy && (starknet.balances[assetSymbol] ?? 0) > 0) return null;
    if ((starknet.balances.USDC ?? 0) > 0 || (starknet.balances.USDT ?? 0) > 0 || (starknet.balances.WBTC ?? 0) > 0) {
      return null;
    }
    if (account.withdrawable > 0 || (arbUsdc ?? 0) >= MIN_BRIDGE) {
      return 'Move USDC from your trading wallet to Starknet to buy STRK';
    }
    return 'Deposit USDC to Starknet, or bridge from your trading wallet';
  }, [starknet.balances, account.withdrawable, arbUsdc, isBuy, assetSymbol]);

  let blocker: string | null = null;
  if (!wallet || !address) blocker = 'Connect wallet';
  else if (!value) blocker = 'Enter an amount';
  else if (notional < MIN_NOTIONAL) blocker = `Minimum is about $${MIN_NOTIONAL}`;
  else if (value > spendable) blocker = `Not enough ${sellSymbol}`;
  else if (!plan) blocker = NO_GAS_MESSAGE;

  const submit = async () => {
    if (!wallet || !address || !plan || blocker) return;
    setSubmitting(true);
    try {
      const quote = await getAvnuQuote({
        sell: sellSymbol,
        buy: buySymbol,
        sellAmount: amount,
        takerAddress: address,
      });
      const result = await executeAvnuSwap({ wallet, quoteId: quote.quoteId, gas: plan });
      toast(
        'success',
        isBuy ? `Bought ${display}` : `Sold ${display}`,
        `${formatSize(quote.buyOut, buyToken?.displayDecimals ?? 4)} ${isBuy ? display : buySymbol} · ${result.txHash.slice(0, 10)}…`,
      );
      setAmount('');
      setQuoteOut(null);
      starknet.refresh();
    } catch (error) {
      toast('error', 'Swap failed', error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  let action;
  if (status !== 'ready') {
    action = (
      <button className="btn-place" onClick={login}>
        Connect wallet
      </button>
    );
  } else if (fundingHint && isBuy && spendable <= 0) {
    action = (
      <button className="btn-place" onClick={() => setFunding(true)}>
        {fundingHint.includes('trading') ? 'Bridge from trading wallet' : 'Fund Starknet wallet'}
      </button>
    );
  } else {
    action = (
      <motion.button
        className={`btn-place ${isBuy ? 'long' : 'short'}`}
        disabled={Boolean(blocker) || submitting || quoting}
        onClick={() => void submit()}
        whileTap={{ scale: 0.98 }}
      >
        {submitting ? (
          <span className="spinner dark" />
        ) : (
          (blocker ?? `${isBuy ? 'Buy' : 'Sell'} ${display} via AVNU`)
        )}
      </motion.button>
    );
  }

  return (
    <div className="order-panel">
      <div className="order-head">
        <Tabs
          id="avnu-side"
          className="order-tabs"
          tabs={[
            { value: 'buy', label: 'Buy' },
            { value: 'sell', label: 'Sell' },
          ]}
          value={side}
          onChange={setSide}
        />
        <span className="hr" aria-hidden />
        <div className="order-meta">
          <span className="t-b3 muted">Starknet · AVNU</span>
        </div>
      </div>

      {isBuy && (
        <div className="order-group">
          <p className="t-b2 muted">Pay with</p>
          <div className="side-toggle">
            {PAY_OPTIONS.map((symbol) => (
              <button
                key={symbol}
                type="button"
                className={`side-btn long ${payWith === symbol ? 'active' : ''}`}
                aria-pressed={payWith === symbol}
                onClick={() => setPayWith(symbol)}
              >
                {payWith === symbol && (
                  <motion.span layoutId="avnu-pay-active" className="side-active long" transition={{ duration: 0.35, ease: EASE }} />
                )}
                <span className="side-label">
                  <span className="side-title">{symbol}</span>
                  <span className="side-detail">{formatSize(starknet.balances[symbol] ?? 0, WALLET_TOKENS.find((t) => t.symbol === symbol)?.displayDecimals ?? 2)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="glass-box">
        <span className="glass-box-col">
          <span className="t-b3 muted">{display} price</span>
          <span className={`t-h3 ${isBuy ? 'up' : 'down'}`}>{mid ? `$${formatPrice(mid)}` : '—'}</span>
        </span>
        <span className="glass-box-col end">
          <span className="t-b3 muted">Available</span>
          <span className="t-h4">
            {formatSize(spendable, sellToken?.displayDecimals ?? 4)} {isBuy ? sellSymbol : display}
          </span>
        </span>
      </div>

      <div className="order-group">
        <Field
          label={`You ${isBuy ? 'pay' : 'sell'}`}
          value={amount}
          onChange={setAmount}
          suffix={isBuy ? sellSymbol : display}
          onSuffix={() => setAmount(String(Math.floor(spendable * 1e6) / 1e6))}
        />
        <div className="form-row">
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              type="button"
              className="margin-mode"
              disabled={!spendable}
              onClick={() => setAmount(String(Math.floor(spendable * pct * 1e4) / 1e6))}
            >
              <span className="t-b2">{pct}%</span>
            </button>
          ))}
        </div>
      </div>

      {action}

      <div className="order-summary">
        {[
          ['You receive:', quoting ? 'Quoting…' : quoteOut != null ? `${formatSize(quoteOut, buyToken?.displayDecimals ?? 4)} ${isBuy ? display : buySymbol}` : '—'],
          ['Est. value:', notional ? formatUsd(notional) : '—'],
          ['Route:', 'AVNU aggregator'],
          ['Gas:', plan ? (plan.token === 'STRK' ? 'STRK' : 'USDC paymaster') : '—'],
        ].map(([label, value]) => (
          <div className="form-row" key={label}>
            <span className="t-b2 muted">{label}</span>
            <span className="t-h4">{value}</span>
          </div>
        ))}
        {(account.withdrawable > 0 || (arbUsdc ?? 0) > 0) && (
          <button type="button" className="aqua-link t-b3" onClick={() => setFunding(true)}>
            Bridge USDC from trading wallet (Layerswap) →
          </button>
        )}
        <Link className="aqua-link t-b3" to="/portfolio">
          Portfolio &amp; balances →
        </Link>
      </div>

      <Sheet open={funding} onClose={() => setFunding(false)}>
        <div className="wallet-modal-body">
          <h2 className="modal-title">Fund Starknet for STRK</h2>
          <p className="modal-sub">
            Your Hyperliquid trading wallet is on Arbitrum. Withdraw USDC there, then Layerswap bridges it to your
            Starknet wallet for AVNU buys.
          </p>
          {(arbEth ?? 0) < MIN_GAS_ETH && (
            <p className="t-b3 muted">Keep a little ETH on the trading address for Arbitrum gas before bridging.</p>
          )}
          <WithdrawCard
            arbitrumUsdc={arbUsdc}
            arbitrumEth={arbEth}
            onChanged={() => {
              account.refresh();
              if (tradingAddress) {
                void arbitrumUsdcBalance(tradingAddress as `0x${string}`).then(setArbUsdc);
                void arbitrumEthBalance(tradingAddress as `0x${string}`).then(setArbEth);
              }
            }}
            onSubmitted={(transfer) => {
              addTransfer(transfer);
              starknet.refresh();
            }}
          />
          <Link className="aqua-link t-b3" to="/portfolio" onClick={() => setFunding(false)}>
            Open full portfolio →
          </Link>
        </div>
      </Sheet>
    </div>
  );
}

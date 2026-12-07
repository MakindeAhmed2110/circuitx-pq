import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { motion } from 'motion/react';
import swapIcon from '../../assets/icons/swap.svg';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import type { SpotMarket } from '../../markets/context';
import { useAccount } from '../../hooks/useAccount';
import { useWallet } from '../../wallet/context';
import { useStarknetBalances } from '../../hooks/useStarknetBalances';
import { useTransfers } from '../../hooks/useTransfers';
import { DepositCard } from '../portfolio/DepositCard';
import { Sheet } from '../portfolio/StarknetWalletCard';
import { placeSpotOrder, transferUsdc } from '../../services/exchange';
import { formatSize, formatUsd, num } from '../../lib/format';

type Kind = 'market' | 'limit';
type Side = 'buy' | 'sell';

const MIN_NOTIONAL = 10;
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

export function SpotOrderForm({
  market,
  pickedPrice,
}: {
  market: SpotMarket | undefined;
  pickedPrice: { px: number } | null;
}) {
  const { status, login, accessToken, wallet, address } = useWallet();
  const account = useAccount();
  const starknet = useStarknetBalances(wallet);
  const { add: addTransfer } = useTransfers(address);
  const [funding, setFunding] = useState(false);
  const [moving, setMoving] = useState(false);
  const [kind, setKind] = useState<Kind>('market');
  const [side, setSide] = useState<Side>('buy');
  const [sizeInput, setSizeInput] = useState('');
  const [unit, setUnit] = useState<'usd' | 'coin'>('usd');
  const [price, setPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const base = market?.base ?? '';
  const baseBalance = account.spotBalances.find((b) => b.coin === base);
  const usdc = account.spotUsdc;

  useEffect(() => {
    if (!pickedPrice) return;
    setKind('limit');
    setPrice(String(pickedPrice.px));
  }, [pickedPrice]);

  const refPrice = kind === 'market' ? (market?.midPx ?? 0) : num(price) || (market?.midPx ?? 0);
  const sizeCoins = unit === 'usd' ? (refPrice ? num(sizeInput) / refPrice : 0) : num(sizeInput);
  const notional = sizeCoins * refPrice;
  const isBuy = side === 'buy';
  const available = isBuy ? usdc : (baseBalance?.available ?? 0);
  const maxCoins = isBuy ? (refPrice ? (usdc * 0.995) / refPrice : 0) : available;
  const sizePercent = maxCoins ? Math.min(100, Math.round((sizeCoins / maxCoins) * 100)) : 0;

  const setFromPercent = (percent: number) => {
    const coins = (maxCoins * percent) / 100;
    if (!percent) return setSizeInput('');
    setSizeInput(unit === 'usd' ? (coins * refPrice).toFixed(2) : formatSize(coins, market?.szDecimals ?? 4));
  };

  const toggleUnit = () => {
    if (!refPrice || !sizeInput) {
      setUnit((u) => (u === 'usd' ? 'coin' : 'usd'));
      return;
    }
    if (unit === 'usd') {
      setSizeInput(String(Number((num(sizeInput) / refPrice).toFixed(market?.szDecimals ?? 4))));
      setUnit('coin');
    } else {
      setSizeInput((num(sizeInput) * refPrice).toFixed(2));
      setUnit('usd');
    }
  };

  let blocker: string | null = null;
  if (!market) blocker = 'Loading market';
  else if (!sizeCoins) blocker = 'Enter a size';
  else if (notional < MIN_NOTIONAL) blocker = `Minimum order is $${MIN_NOTIONAL}`;
  else if (kind === 'limit' && !num(price)) blocker = 'Enter a limit price';
  else if (isBuy && notional > usdc) blocker = 'Not enough spot USDC';
  else if (!isBuy && sizeCoins > (baseBalance?.available ?? 0)) blocker = `Not enough ${base}`;

  const moveFromPerps = async () => {
    if (!accessToken || account.withdrawable <= 0) return;
    setMoving(true);
    try {
      await transferUsdc(Math.floor(account.withdrawable * 100) / 100, true, accessToken);
      toast('success', 'Moved to spot', `${formatUsd(account.withdrawable)} USDC is now on spot`);
      account.refresh();
    } catch (error) {
      toast('error', 'Transfer failed', error instanceof Error ? error.message : String(error));
    } finally {
      setMoving(false);
    }
  };

  const submit = async () => {
    if (!market || !accessToken || blocker) return;
    setSubmitting(true);
    try {
      const result = await placeSpotOrder(
        {
          market,
          isBuy,
          size: sizeCoins,
          kind,
          limitPx: kind === 'limit' ? num(price) : undefined,
        },
        accessToken,
      );
      const detail =
        typeof result === 'object' && result.filled
          ? `Filled ${result.filled.totalSz} ${base} @ ${result.filled.avgPx}`
          : typeof result === 'object' && result.resting
            ? `Resting order #${result.resting.oid}`
            : 'Order submitted';
      toast('success', `${isBuy ? 'Buy' : 'Sell'} ${base}`, detail);
      setSizeInput('');
      account.refresh();
    } catch (error) {
      toast('error', 'Order failed', error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  };

  let action;
  if (status !== 'ready' || !accessToken) {
    action = (
      <button className="btn-place" onClick={login}>
        Connect wallet
      </button>
    );
  } else if (account.ready && usdc === 0 && account.withdrawable > 0 && isBuy) {
    action = (
      <button className="btn-place" disabled={moving} onClick={() => void moveFromPerps()}>
        {moving ? <span className="spinner dark" /> : `Move ${formatUsd(account.withdrawable)} from perps to spot`}
      </button>
    );
  } else if (account.ready && account.accountValue === 0 && usdc === 0) {
    const starkUsdc = starknet.balances.USDC ?? 0;
    action = (
      <button className="btn-place" onClick={() => setFunding(true)}>
        {starkUsdc > 0 ? `Move ${formatUsd(starkUsdc)} USDC from Starknet to trade` : 'Deposit to trade'}
      </button>
    );
  } else {
    action = (
      <motion.button
        className={`btn-place ${isBuy ? 'long' : 'short'}`}
        disabled={Boolean(blocker) || submitting}
        onClick={() => void submit()}
        whileTap={{ scale: 0.98 }}
      >
        {submitting ? <span className="spinner dark" /> : (blocker ?? `${isBuy ? 'Buy' : 'Sell'} ${base} · ${notional ? formatUsd(notional) : base}`)}
      </motion.button>
    );
  }

  return (
    <div className="order-panel">
      <div className="order-head">
        <Tabs
          id="spot-order-kind"
          className="order-tabs"
          tabs={[
            { value: 'market', label: 'Market' },
            { value: 'limit', label: 'Limit' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <span className="hr" aria-hidden />
        <div className="order-meta">
          <span className="t-b3 muted">
            {isBuy ? `USDC ${formatUsd(usdc)}` : `${base} ${formatSize(baseBalance?.available ?? 0, market?.szDecimals ?? 4)}`}
          </span>
        </div>
      </div>

      <div className="order-group">
        <p className="t-b2 muted">Side</p>
        <div className="side-toggle">
          <span className="toggle-glow" aria-hidden />
          {(['buy', 'sell'] as const).map((value) => (
            <button
              key={value}
              className={`side-btn ${value === 'buy' ? 'long' : 'short'} ${side === value ? 'active' : ''}`}
              aria-pressed={side === value}
              onClick={() => setSide(value)}
            >
              {side === value && (
                <motion.span
                  layoutId="spot-side-active"
                  className={`side-active ${value === 'buy' ? 'long' : 'short'}`}
                  transition={{ duration: 0.45, ease: EASE }}
                />
              )}
              <span className="side-label">
                <span className="side-title">{value === 'buy' ? 'Buy' : 'Sell'}</span>
                <span className="side-detail">
                  {value === 'buy' ? 'Spend USDC' : `Sell ${base || '-'}`}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="glass-box">
        <span className="glass-box-col">
          <span className="t-b3 muted">Price</span>
          <span className={`t-h3 ${isBuy ? 'up' : 'down'}`}>{market ? formatUsd(market.midPx).replace('$', '') : '-'}</span>
        </span>
        <span className="glass-box-col end">
          <span className="t-b3 muted">Spot balance</span>
          <span className="t-h4">{baseBalance ? `${formatSize(baseBalance.total)} ${base}` : '-'}</span>
        </span>
      </div>

      <div className="order-group">
        {kind === 'limit' && (
          <Field label="Limit price" value={price} onChange={setPrice} suffix="Mid" onSuffix={() => market && setPrice(String(market.midPx))} />
        )}
        <Field label="Size" value={sizeInput} onChange={setSizeInput} suffix={unit === 'usd' ? 'USDC' : base} onSuffix={toggleUnit} />
        <div className="form-row">
          {[25, 50, 75, 100].map((pct) => (
            <button key={pct} type="button" className="margin-mode" onClick={() => setFromPercent(pct)} disabled={!available}>
              <span className="t-b2">{pct}%</span>
            </button>
          ))}
          <span className="t-b3 muted">{sizePercent}%</span>
        </div>
      </div>

      {action}

      <Sheet open={funding} onClose={() => setFunding(false)}>
        <div className="wallet-modal-body">
          <h2 className="modal-title">Fund trading account</h2>
          <DepositCard
            balances={starknet.balances}
            onDeposited={() => {
              starknet.refresh();
              account.refresh();
              setFunding(false);
            }}
            onSubmitted={addTransfer}
          />
          <p className="t-b3 muted">Deposits land on perps. Move USDC to spot before buying.</p>
          <Link className="aqua-link t-b3" to="/portfolio" onClick={() => setFunding(false)}>
            Other assets and transfer history →
          </Link>
        </div>
      </Sheet>

      <div className="order-summary">
        {[
          ['Order value:', notional ? formatUsd(notional) : '-'],
          ['You pay:', isBuy ? (notional ? formatUsd(notional) : '-') : sizeCoins ? `${formatSize(sizeCoins)} ${base}` : '-'],
          ['Fees (taker):', notional ? formatUsd(notional * 0.0007, 4) : '0.070%'],
        ].map(([label, value]) => (
          <div className="form-row" key={label}>
            <span className="t-b2 muted">{label}</span>
            <span className="t-h4">{value}</span>
          </div>
        ))}
        {account.withdrawable > 0 && (
          <button type="button" className="aqua-link t-b3" disabled={moving} onClick={() => void moveFromPerps()}>
            Move perps USDC to spot →
          </button>
        )}
      </div>
    </div>
  );
}

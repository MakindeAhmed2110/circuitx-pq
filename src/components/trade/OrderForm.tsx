import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import swapIcon from '../../assets/icons/swap.svg';
import knob from '../../assets/icons/slider-knob.svg';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import type { Market } from '../../markets/context';
import type { AssetCtx } from '../../hooks/useMarketData';
import { useAccount } from '../../hooks/useAccount';
import { useWallet } from '../../wallet/context';
import { useStarknetBalances } from '../../hooks/useStarknetBalances';
import { useTransfers } from '../../hooks/useTransfers';
import { DepositCard } from '../portfolio/DepositCard';
import { Sheet } from '../portfolio/StarknetWalletCard';
import { placeOrder, updateLeverage } from '../../services/exchange';
import { formatCompactUsd, formatPercent, formatPrice, formatSize, formatUsd, num } from '../../lib/format';

type Kind = 'market' | 'limit' | 'trigger';
type Side = 'long' | 'short';

const MIN_NOTIONAL = 10;
const SLIDER_TICKS = 6;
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

function Slider({
  value,
  min,
  max,
  onChange,
  label,
  readout,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  readout: ReactNode;
  disabled?: boolean;
}) {
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return (
    <div className={disabled ? 'slider disabled' : 'slider'}>
      <div className="slider-rail">
        <div className="slider-track">
          <span className="slider-fill" style={{ width: `${ratio * 100}%` }} />
          {Array.from({ length: SLIDER_TICKS }, (_, i) => (
            <span key={i} className="slider-tick" />
          ))}
        </div>
        <img src={knob} alt="" className="slider-knob" style={{ left: `calc(${ratio} * (100% - 19px))` }} />
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      <span className="slider-readout">{readout}</span>
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="box" />
      <span className="t-b2">{children}</span>
    </label>
  );
}

export function OrderForm({
  market,
  pickedPrice,
}: {
  market: Market | undefined;
  pickedPrice: { px: number } | null;
}) {
  const { status, login, accessToken, wallet, address } = useWallet();
  const account = useAccount();
  const starknet = useStarknetBalances(wallet);
  const { add: addTransfer } = useTransfers(address);
  const [funding, setFunding] = useState(false);
  const [kind, setKind] = useState<Kind>('market');
  const [side, setSide] = useState<Side>('long');
  const [sizeInput, setSizeInput] = useState('');
  const [unit, setUnit] = useState<'usd' | 'coin'>('usd');
  const [price, setPrice] = useState('');
  const [leverage, setLeverage] = useState(10);
  const [isolated, setIsolated] = useState(false);
  const [reduceOnly, setReduceOnly] = useState(false);
  const [tpsl, setTpsl] = useState(false);
  const [tpPx, setTpPx] = useState('');
  const [slPx, setSlPx] = useState('');
  const [tpMovePct, setTpMovePct] = useState('');
  const [slMovePct, setSlMovePct] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const applied = useRef(new Map<string, string>());

  const coin = market?.coin ?? '';
  const position = account.positions.find((p) => p.coin === coin);
  const maxLeverage = market?.maxLeverage ?? 1;
  const mustIsolate = market?.onlyIsolated ?? false;

  useEffect(() => {
    if (!market) return;
    setLeverage((current) => Math.min(position?.leverage ?? current, maxLeverage));
    if (position) setIsolated(position.leverageType === 'isolated');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coin, maxLeverage, position?.leverage, position?.leverageType]);

  useEffect(() => {
    if (!pickedPrice) return;
    setKind((current) => (current === 'market' ? 'limit' : current));
    setPrice(String(pickedPrice.px));
  }, [pickedPrice]);

  const refPrice = kind === 'market' ? (market?.midPx ?? 0) : num(price) || (market?.midPx ?? 0);
  const sizeCoins = unit === 'usd' ? (refPrice ? num(sizeInput) / refPrice : 0) : num(sizeInput);
  const notional = sizeCoins * refPrice;
  const margin = notional / leverage;
  const isLong = side === 'long';
  const maintenance = 1 / (2 * maxLeverage);
  const liquidation = notional
    ? refPrice * (isLong ? 1 - 1 / leverage + maintenance : 1 + 1 / leverage - maintenance)
    : 0;
  const available = account.withdrawable;
  const maxNotional = available * leverage * 0.98;
  const sizePercent = maxNotional ? Math.min(100, Math.round((notional / maxNotional) * 100)) : 0;

  const tpGain = useMemo(() => {
    const tp = num(tpPx);
    return tp && refPrice ? ((tp - refPrice) / refPrice) * 100 * leverage * (isLong ? 1 : -1) : 0;
  }, [tpPx, refPrice, leverage, isLong]);
  const slLoss = useMemo(() => {
    const sl = num(slPx);
    return sl && refPrice ? ((refPrice - sl) / refPrice) * 100 * leverage * (isLong ? 1 : -1) : 0;
  }, [slPx, refPrice, leverage, isLong]);
  const rewardRisk = tpGain > 0 && slLoss > 0 ? tpGain / slLoss : 0;

  const setTpByMovePct = (value: string) => {
    setTpMovePct(value);
    const move = num(value);
    if (!move || !refPrice) {
      if (!value) setTpPx('');
      return;
    }
    const px = refPrice * (1 + ((isLong ? 1 : -1) * move) / 100);
    setTpPx(String(Number(px.toPrecision(8))));
  };
  const setSlByMovePct = (value: string) => {
    setSlMovePct(value);
    const move = num(value);
    if (!move || !refPrice) {
      if (!value) setSlPx('');
      return;
    }
    const px = refPrice * (1 - ((isLong ? 1 : -1) * move) / 100);
    setSlPx(String(Number(px.toPrecision(8))));
  };

  const setFromPercent = (percent: number) => {
    const usd = (maxNotional * percent) / 100;
    if (!percent) return setSizeInput('');
    setSizeInput(unit === 'usd' ? usd.toFixed(2) : refPrice ? formatSize(usd / refPrice, market?.szDecimals ?? 4) : '');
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
  else if (notional < MIN_NOTIONAL && !reduceOnly) blocker = `Minimum order is $${MIN_NOTIONAL}`;
  else if (kind !== 'market' && !num(price)) blocker = kind === 'limit' ? 'Enter a limit price' : 'Enter a trigger price';
  else if (!reduceOnly && margin > available) blocker = 'Insufficient margin';

  const submit = async () => {
    if (!market || blocker) return;
    setSubmitting(true);
    try {
      const marginMode = mustIsolate || isolated;
      const leverageKey = `${leverage}:${marginMode}`;
      const current = position ? `${position.leverage}:${position.leverageType === 'isolated'}` : undefined;
      if (applied.current.get(coin) !== leverageKey && current !== leverageKey) {
        await updateLeverage(market.index, leverage, !marginMode, accessToken);
        applied.current.set(coin, leverageKey);
      }
      const result = await placeOrder(
        {
          market,
          isBuy: isLong,
          size: sizeCoins,
          kind,
          limitPx: kind === 'limit' ? num(price) : undefined,
          triggerPx: kind === 'trigger' ? num(price) : undefined,
          reduceOnly,
          takeProfitPx: tpsl && num(tpPx) ? num(tpPx) : undefined,
          stopLossPx: tpsl && num(slPx) ? num(slPx) : undefined,
        },
        accessToken,
      );
      const detail =
        typeof result === 'object' && result.filled
          ? `Filled ${result.filled.totalSz} ${coin} @ ${formatPrice(result.filled.avgPx)}`
          : typeof result === 'object' && result.resting
            ? `Resting order #${result.resting.oid}`
            : 'Order submitted';
      toast('success', `${isLong ? 'Long' : 'Short'} ${coin}`, detail);
      setSizeInput('');
      account.refresh();
    } catch (error) {
      toast('error', 'Order failed', error instanceof Error ? error.message : String(error));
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
  } else if (account.ready && account.accountValue === 0) {
    const usdc = starknet.balances.USDC ?? 0;
    action = (
      <button className="btn-place" onClick={() => setFunding(true)}>
        {usdc > 0 ? `Move ${formatUsd(usdc)} USDC from Starknet to trade` : 'Deposit to trade'}
      </button>
    );
  } else {
    action = (
      <motion.button
        className={`btn-place ${isLong ? 'long' : 'short'}`}
        disabled={Boolean(blocker) || submitting}
        onClick={() => void submit()}
        whileTap={{ scale: 0.98 }}
      >
        {submitting ? (
          <span className="spinner dark" />
        ) : (
          (blocker ?? `${isLong ? 'Buy / long' : 'Sell / short'} · ${notional ? formatUsd(notional) : coin}`)
        )}
      </motion.button>
    );
  }

  const marginLabel = mustIsolate || isolated ? 'Isolated' : 'Cross';

  return (
    <div className="order-panel">
      <div className="order-head">
        <Tabs
          id="order-kind"
          className="order-tabs"
          tabs={[
            { value: 'market', label: 'Market' },
            { value: 'limit', label: 'Limit' },
            { value: 'trigger', label: 'Trigger' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <span className="hr" aria-hidden />
        <div className="order-meta">
          <button
            className="margin-mode"
            onClick={() => !mustIsolate && setIsolated((v) => !v)}
            title={mustIsolate ? 'This market only supports isolated margin' : 'Switch margin mode'}
          >
            <span className="t-b2">{marginLabel}</span>
            <img src={swapIcon} alt="" />
          </button>
          <span className="t-b3 muted">Avail. {formatUsd(available)}</span>
        </div>
      </div>

      <div className="order-group">
        <p className="t-b2 muted">Direction</p>
        <div className="side-toggle">
          <span className="toggle-glow" aria-hidden />
          {(['long', 'short'] as const).map((value) => (
            <button
              key={value}
              className={`side-btn ${value} ${side === value ? 'active' : ''}`}
              aria-pressed={side === value}
              onClick={() => setSide(value)}
            >
              {side === value && (
                <motion.span layoutId="side-active" className={`side-active ${value}`} transition={{ duration: 0.45, ease: EASE }} />
              )}
              <span className="side-label">
                <span className="side-title">{value === 'long' ? 'Long (bullish)' : 'Short (bearish)'}</span>
                <span className="side-detail">
                  {value === 'long' ? 'Buy' : 'Sell'} {coin || '-'}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="glass-box">
        <span className="glass-box-col">
          <span className="t-b3 muted">Mark price</span>
          <span className={`t-h3 ${isLong ? 'up' : 'down'}`}>{formatPrice(market?.markPx)}</span>
        </span>
        <span className="glass-box-col end">
          <span className="t-b3 muted">Current position</span>
          <span className={`t-h4 ${position ? (position.size > 0 ? 'up' : 'down') : ''}`}>
            {position ? `${formatSize(position.size)} ${coin}` : '-'}
          </span>
        </span>
      </div>

      <div className="order-group">
        <AnimatePresence initial={false}>
          {kind !== 'market' && (
            <motion.div
              key="price"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="collapse"
            >
              <Field
                label={kind === 'limit' ? 'Limit price' : 'Trigger price'}
                value={price}
                onChange={setPrice}
                suffix="Mid"
                onSuffix={() => market && setPrice(String(market.midPx))}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <Field label="Size" value={sizeInput} onChange={setSizeInput} suffix={unit === 'usd' ? 'USD' : coin} onSuffix={toggleUnit} />
        <Slider
          label="Size as a share of buying power"
          value={sizePercent}
          min={0}
          max={100}
          onChange={setFromPercent}
          disabled={!available}
          readout={
            <>
              <span className="muted">{sizePercent}</span>%
            </>
          }
        />
      </div>

      <div className="order-group">
        <div className="form-row">
          <span className="t-b2 muted">Leverage</span>
          <span className="t-h4">{leverage}x</span>
        </div>
        <Slider
          label="Leverage"
          value={leverage}
          min={1}
          max={maxLeverage}
          onChange={setLeverage}
          readout={
            <>
              <span className="muted">{maxLeverage}</span>x
            </>
          }
        />
      </div>

      <div className="form-checks">
        <Check checked={reduceOnly} onChange={setReduceOnly}>
          Reduce only
        </Check>
        {kind !== 'trigger' && (
          <Check checked={tpsl} onChange={setTpsl}>
            TP / SL
          </Check>
        )}
      </div>

      <AnimatePresence initial={false}>
        {tpsl && kind !== 'trigger' && (
          <motion.div
            key="tpsl"
            className="tpsl-grid collapse"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <Field label="TP price" value={tpPx} onChange={(value) => { setTpPx(value); setTpMovePct(''); }} />
            <div className="tpsl-readout">
              <span className="t-b3 muted">Gain</span>
              <span className={`t-h4 ${tpGain >= 0 ? 'up' : 'down'}`}>{tpGain ? `${tpGain.toFixed(1)}%` : '-'}</span>
            </div>
            <Field label="SL price" value={slPx} onChange={(value) => { setSlPx(value); setSlMovePct(''); }} />
            <div className="tpsl-readout">
              <span className="t-b3 muted">Loss</span>
              <span className="t-h4 down">{slLoss ? `${slLoss.toFixed(1)}%` : '-'}</span>
            </div>
            <Field label="TP move %" value={tpMovePct} onChange={setTpByMovePct} />
            <div className="tpsl-readout">
              <span className="t-b3 muted">R : R</span>
              <span className="t-h4">{rewardRisk ? `${rewardRisk.toFixed(2)}R` : '-'}</span>
            </div>
            <Field label="SL move %" value={slMovePct} onChange={setSlByMovePct} />
            <div className="tpsl-readout">
              <span className="t-b3 muted">Scale out</span>
              <span className="t-b3 muted">After open → Manage</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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
          <Link className="aqua-link t-b3" to="/portfolio" onClick={() => setFunding(false)}>
            Other assets and transfer history →
          </Link>
        </div>
      </Sheet>

      <div className="order-summary">
        {[
          ['Est. liquidation:', liquidation ? formatPrice(liquidation) : '-'],
          ['Order value:', notional ? formatUsd(notional) : '-'],
          ['Margin required:', margin ? formatUsd(margin) : '-'],
          ['Fees (taker):', notional ? formatUsd(notional * 0.00045, 4) : '0.045%'],
        ].map(([label, value]) => (
          <div className="form-row" key={label}>
            <span className="t-b2 muted">{label}</span>
            <span className="t-h4">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MarketStats({ market, ctx }: { market: Market | undefined; ctx: AssetCtx | null }) {
  const mark = ctx?.markPx ?? market?.markPx ?? 0;
  const prev = ctx?.prevDayPx ?? market?.prevDayPx ?? 0;
  const change = prev ? ((mark - prev) / prev) * 100 : 0;
  const funding = (ctx?.funding ?? market?.funding ?? 0) * 100;
  const premium = (ctx?.premium ?? 0) * 100;

  const grids = [
    [
      { label: 'Mark', value: formatPrice(mark) },
      { label: 'Oracle', value: formatPrice(ctx?.oraclePx ?? market?.oraclePx) },
      { label: '24h change', value: formatPercent(change), tone: change >= 0 ? 'up' : 'down' },
      { label: '24h volume', value: formatCompactUsd(ctx?.dayNtlVlm ?? market?.dayNtlVlm) },
      { label: 'Open int.', value: formatCompactUsd((ctx?.openInterest ?? 0) * mark || market?.openInterestUsd) },
      { label: 'Funding 1h', value: formatPercent(funding, 4), tone: funding >= 0 ? 'up' : 'down' },
    ],
    [
      { label: 'Max lev.', value: market ? `${market.maxLeverage}x` : '-' },
      { label: 'Premium', value: ctx ? formatPercent(premium, 4) : '-' },
      { label: 'Margin', value: market?.onlyIsolated ? 'Isolated' : 'Cross' },
    ],
  ];

  const rows = [
    ['Settlement', 'USDC'],
    ['Funding', 'Hourly'],
    ['Fees', '0.045% / 0.015%'],
  ];

  return (
    <section className="market-stats-rail">
      {grids.map((grid, i) => (
        <div key={i} className="stat-grid">
          {grid.map((stat) => (
            <div key={stat.label} className="stat-cell">
              <span className={`t-h4 ${stat.tone ?? ''}`}>{stat.value}</span>
              <span className="t-b2 muted">{stat.label}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="stat-rows">
        {rows.map(([label, value]) => (
          <div key={label} className="form-row">
            <span className="t-b2 muted">{label}</span>
            <span className="t-h4">{value}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

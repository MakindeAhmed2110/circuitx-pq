import { useState } from 'react';
import { motion } from 'motion/react';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import type { OpenOrder, Position } from '../../hooks/useAccount';
import type { Market } from '../../markets/context';
import type { AccessToken } from '../../services/api';
import { cancelOrders, closePosition, placePositionTpLadder, reversePosition, type TpLadderRung } from '../../services/exchange';
import { formatPercent, formatPrice, formatSize, formatUsd, num } from '../../lib/format';
import { positionTpsl, triggerPrice } from './positionTpsl';

export type ManageTab = 'close' | 'tpsl' | 'reverse';

const CLOSE_STEPS = [25, 50, 75, 100] as const;
const MIN_PARTIAL_NOTIONAL = 10;

const TABS = [
  { value: 'close', label: 'Close' },
  { value: 'tpsl', label: 'TP / SL' },
  { value: 'reverse', label: 'Reverse' },
] as const;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function priceInput(order: OpenOrder | null): string {
  const px = triggerPrice(order);
  return px ? String(px) : '';
}

export function ManagePositionModal({
  position,
  market,
  openOrders,
  initialTab,
  accessToken,
  onClose,
  onChanged,
  onFullClose,
}: {
  position: Position;
  market: Market;
  openOrders: OpenOrder[];
  initialTab: ManageTab;
  accessToken: AccessToken;
  onClose: () => void;
  onChanged: () => void;
  /** 100% close: the panel closes the position and opens the PnL share card. */
  onFullClose: () => void;
}) {
  const [tab, setTab] = useState<ManageTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const isLong = position.size > 0;
  const absSize = Math.abs(position.size);
  const mark = market.markPx || position.entryPx;
  const sideLabel = isLong ? 'Long' : 'Short';

  const existing = positionTpsl(openOrders, position.coin);
  const existingTpsNearestFirst = isLong ? existing.tps : [...existing.tps].reverse();
  const pctOfOrder = (order: OpenOrder | null) =>
    order && absSize ? Math.round((num(order.sz) / absSize) * 100) : 0;
  const existingTp1Pct = pctOfOrder(existingTpsNearestFirst[0] ?? null);
  const existingTp2Pct = pctOfOrder(existingTpsNearestFirst[1] ?? null);
  const [tp1Px, setTp1Px] = useState(() => priceInput(existingTpsNearestFirst[0] ?? null));
  const [tp1Pct, setTp1Pct] = useState(() => (existingTp1Pct ? String(existingTp1Pct) : '50'));
  const [tp2Px, setTp2Px] = useState(() => priceInput(existingTpsNearestFirst[1] ?? null));
  const [tp2Pct, setTp2Pct] = useState(() => (existingTp2Pct ? String(existingTp2Pct) : ''));
  const [slPx, setSlPx] = useState(() => priceInput(existing.sl));
  const [slPct, setSlPct] = useState(() =>
    existing.sl ? String(pctOfOrder(existing.sl)) : String(Math.max(100 - existingTp1Pct - existingTp2Pct, 0) || 50),
  );
  const [pct, setPct] = useState<(typeof CLOSE_STEPS)[number]>(100);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast('error', 'Request failed', errorText(error));
    } finally {
      setBusy(false);
    }
  };

  // ---- Close ----
  const closeSize = (absSize * pct) / 100;
  const closeValue = closeSize * mark;
  const closePnl = (position.unrealizedPnl * pct) / 100;
  const partialTooSmall = pct < 100 && closeValue < MIN_PARTIAL_NOTIONAL;

  const submitClose = () => {
    if (pct === 100) {
      onFullClose();
      return;
    }
    void run(async () => {
      await closePosition(market, position.size * (pct / 100), accessToken);
      toast('success', `Closed ${pct}% of ${position.coin}`);
      onChanged();
      onClose();
    });
  };

  // ---- TP / SL ladder ----
  const pnlAt = (px: number) => (px - position.entryPx) * position.size;
  const roeAt = (px: number) => (position.marginUsed ? (pnlAt(px) / position.marginUsed) * 100 : 0);
  const tp1 = num(tp1Px);
  const tp2 = num(tp2Px);
  const sl = num(slPx);
  const p1 = num(tp1Pct);
  const p2 = num(tp2Pct);
  const pSl = num(slPct);
  const tpPctTotal = (tp1 ? p1 : 0) + (tp2 ? p2 : 0);
  const remainingPct = Math.max(100 - tpPctTotal, 0);
  const riskAtSl = sl ? Math.abs(position.entryPx - sl) : 0;
  const rAt = (px: number) => (px && riskAtSl ? Math.abs(px - position.entryPx) / riskAtSl : 0);

  const rungErrors: string[] = [];
  const checkTp = (px: number, pctValue: number, label: string, pxEntered: string) => {
    if (!pxEntered.trim()) return;
    if (!px) rungErrors.push(`${label}: enter a valid price.`);
    else if (isLong ? px <= mark : px >= mark) rungErrors.push(`${label} must be ${isLong ? 'above' : 'below'} mark price.`);
    if (!pctValue || pctValue <= 0 || pctValue > 100) rungErrors.push(`${label}: enter a % between 1 and 100.`);
    else if (pctValue < 100 && (absSize * pctValue * mark) / 100 < MIN_PARTIAL_NOTIONAL)
      rungErrors.push(`${label} is worth less than $${MIN_PARTIAL_NOTIONAL} — increase its %.`);
  };
  checkTp(tp1, p1, 'TP1', tp1Px);
  checkTp(tp2, p2, 'TP2', tp2Px);
  if (tp1 && tp2 && (isLong ? tp2 <= tp1 : tp2 >= tp1)) rungErrors.push('TP2 must be further from entry than TP1.');
  if (tpPctTotal > 100) rungErrors.push(`Take-profits add up to ${tpPctTotal}% — cap is 100%.`);
  if (slPx.trim()) {
    if (!sl) rungErrors.push('Stop loss: enter a valid price.');
    else if (isLong ? sl >= mark : sl <= mark) rungErrors.push(`Stop loss must be ${isLong ? 'below' : 'above'} mark price.`);
    if (!pSl || pSl <= 0 || pSl > 100) rungErrors.push('Stop loss: enter a % between 1 and 100.');
    else if (pSl > remainingPct) rungErrors.push(`Stop loss can cover at most ${remainingPct}% — what is left after your TPs.`);
    else if (pSl < 100 && (absSize * pSl * mark) / 100 < MIN_PARTIAL_NOTIONAL)
      rungErrors.push(`Stop loss is worth less than $${MIN_PARTIAL_NOTIONAL} — increase its %.`);
  }
  const slPastLiq = Boolean(
    sl && position.liquidationPx && (isLong ? sl <= position.liquidationPx : sl >= position.liquidationPx),
  );

  const ladderRungs = (): { tps: TpLadderRung[]; slRung: TpLadderRung | undefined } => ({
    tps: [
      ...(tp1 ? [{ px: tp1, pct: p1 }] : []),
      ...(tp2 ? [{ px: tp2, pct: p2 }] : []),
    ],
    slRung: sl ? { px: sl, pct: pSl || remainingPct } : undefined,
  });
  const ladderSignature = (tps: TpLadderRung[], slRung: TpLadderRung | undefined) =>
    JSON.stringify({ tps, sl: slRung ?? null });
  const { tps: draftTps, slRung: draftSl } = ladderRungs();
  const existingSignature = ladderSignature(
    existingTpsNearestFirst.map((order) => ({ px: triggerPrice(order), pct: pctOfOrder(order) })),
    existing.sl ? { px: triggerPrice(existing.sl), pct: pctOfOrder(existing.sl) } : undefined,
  );
  const ladderChanged = ladderSignature(draftTps, draftSl) !== existingSignature;
  const canSaveTpsl = ladderChanged && (draftTps.length > 0 || draftSl) && !rungErrors.length;

  const allTpslOids = [...existing.tps, existing.sl].filter((order): order is OpenOrder => Boolean(order)).map((o) => o.oid);

  const saveTpsl = () =>
    void run(async () => {
      // Place the new ladder first so the position is never left unprotected,
      // then cancel every pre-existing TP/SL trigger it replaces.
      await placePositionTpLadder(market, position.size, draftTps, draftSl, accessToken);
      if (allTpslOids.length) await cancelOrders(market.index, allTpslOids, accessToken);
      toast('success', `Updated TP/SL ladder for ${position.coin}`);
      onChanged();
      onClose();
    });

  const removeTpsl = () =>
    void run(async () => {
      await cancelOrders(market.index, allTpslOids, accessToken);
      toast('success', `Removed TP/SL for ${position.coin}`);
      onChanged();
      onClose();
    });

  // ---- Reverse ----
  const reverseLabel = isLong ? 'Short' : 'Long';
  const submitReverse = () =>
    void run(async () => {
      await reversePosition(market, position.size, accessToken);
      // Old TP/SL triggers protect the side that no longer exists.
      const oids = allTpslOids;
      if (oids.length) {
        try {
          await cancelOrders(market.index, oids, accessToken);
        } catch {
          toast('error', 'Reversed, but old TP/SL orders could not be cancelled', 'Cancel them from Open orders.');
        }
      }
      toast('success', `Reversed ${position.coin} to ${reverseLabel}`);
      onChanged();
      onClose();
    });

  return (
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
        aria-label={`Manage ${position.coin} position`}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-glow" />
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 className="modal-title">Manage {position.coin}</h2>
        <p className="modal-sub">
          <span className={isLong ? 'up' : 'down'}>
            {position.leverage}x {sideLabel}
          </span>{' '}
          · {formatSize(absSize)} {position.coin} · Entry {formatPrice(position.entryPx)} · Mark {formatPrice(mark)}
        </p>

        <div className="manage-body">
          <Tabs id="manage-position" tabs={TABS} value={tab} onChange={setTab} />

          {tab === 'close' && (
            <div className="manage-pane">
              <div className="manage-steps" role="group" aria-label="Close amount">
                {CLOSE_STEPS.map((step) => (
                  <button
                    key={step}
                    type="button"
                    className={step === pct ? 'manage-step active' : 'manage-step'}
                    onClick={() => setPct(step)}
                  >
                    {step}%
                  </button>
                ))}
              </div>
              <div className="manage-rows">
                <div className="manage-row">
                  <span className="muted">Closing</span>
                  <span>
                    {formatSize(closeSize)} {position.coin}
                  </span>
                </div>
                <div className="manage-row">
                  <span className="muted">Value</span>
                  <span>{formatUsd(closeValue)}</span>
                </div>
                <div className="manage-row">
                  <span className="muted">Est. realized PnL</span>
                  <span className={closePnl >= 0 ? 'up' : 'down'}>{formatUsd(closePnl)}</span>
                </div>
              </div>
              {partialTooSmall && (
                <p className="manage-note down">Partial closes must be worth at least ${MIN_PARTIAL_NOTIONAL}.</p>
              )}
              <button className="btn-place" disabled={busy || partialTooSmall} onClick={submitClose}>
                {busy ? 'Closing…' : `Market close ${pct}%`}
              </button>
            </div>
          )}

          {tab === 'tpsl' && (
            <div className="manage-pane">
              <div className="ladder-rung">
                <span className="ladder-rung-label up">TP1</span>
                <label className="field ladder-field">
                  <span className="field-label">Price</span>
                  <input
                    inputMode="decimal"
                    placeholder={isLong ? `> ${formatPrice(mark)}` : `< ${formatPrice(mark)}`}
                    value={tp1Px}
                    onChange={(event) => setTp1Px(event.target.value)}
                  />
                </label>
                <label className="field ladder-field ladder-pct">
                  <span className="field-label">Close</span>
                  <input inputMode="decimal" placeholder="50" value={tp1Pct} onChange={(event) => setTp1Pct(event.target.value)} />
                  <span className="muted">%</span>
                </label>
              </div>
              {tp1 > 0 && (
                <p className="manage-note">
                  TP1 slice PnL <span className="up">{formatUsd((pnlAt(tp1) * (p1 || 0)) / 100)}</span> ({formatPercent(roeAt(tp1))})
                  {rAt(tp1) > 0 ? ` · ${rAt(tp1).toFixed(2)}R` : ''}
                </p>
              )}

              <div className="ladder-rung">
                <span className="ladder-rung-label up">TP2</span>
                <label className="field ladder-field">
                  <span className="field-label">Price</span>
                  <input
                    inputMode="decimal"
                    placeholder="Optional — further out"
                    value={tp2Px}
                    onChange={(event) => setTp2Px(event.target.value)}
                  />
                </label>
                <label className="field ladder-field ladder-pct">
                  <span className="field-label">Close</span>
                  <input inputMode="decimal" placeholder="25" value={tp2Pct} onChange={(event) => setTp2Pct(event.target.value)} />
                  <span className="muted">%</span>
                </label>
              </div>
              {tp2 > 0 && (
                <p className="manage-note">
                  TP2 slice PnL <span className="up">{formatUsd((pnlAt(tp2) * (p2 || 0)) / 100)}</span> ({formatPercent(roeAt(tp2))})
                  {rAt(tp2) > 0 ? ` · ${rAt(tp2).toFixed(2)}R` : ''}
                </p>
              )}

              <div className="ladder-rung">
                <span className="ladder-rung-label down">SL</span>
                <label className="field ladder-field">
                  <span className="field-label">Price</span>
                  <input
                    inputMode="decimal"
                    placeholder={isLong ? `< ${formatPrice(mark)}` : `> ${formatPrice(mark)}`}
                    value={slPx}
                    onChange={(event) => setSlPx(event.target.value)}
                  />
                </label>
                <label className="field ladder-field ladder-pct">
                  <span className="field-label">Close</span>
                  <input inputMode="decimal" placeholder={String(remainingPct)} value={slPct} onChange={(event) => setSlPct(event.target.value)} />
                  <span className="muted">%</span>
                </label>
              </div>
              {sl > 0 && (
                <p className="manage-note">
                  SL slice PnL <span className="down">{formatUsd((pnlAt(sl) * (pSl || 0)) / 100)}</span> ({formatPercent(roeAt(sl))})
                </p>
              )}
              {slPastLiq && (
                <p className="manage-note down">Stop loss is past liquidation ({formatPrice(position.liquidationPx)}).</p>
              )}
              {rungErrors.map((error) => (
                <p key={error} className="manage-note down">
                  {error}
                </p>
              ))}

              <p className="manage-note muted">
                Each rung closes only its share at market when hit. TPs + SL cover{' '}
                {Math.min(tpPctTotal + (sl ? pSl : 0), 100)}% — the rest stays open until you close it.
                Saving replaces any existing TP/SL triggers.
              </p>
              <div className="manage-actions">
                <button className="btn-place" disabled={busy || !canSaveTpsl} onClick={saveTpsl}>
                  {busy ? 'Saving…' : 'Save TP/SL ladder'}
                </button>
                {(existing.tps.length > 0 || existing.sl) && (
                  <button className="row-btn" disabled={busy} onClick={removeTpsl}>
                    Remove all
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'reverse' && (
            <div className="manage-pane">
              <p className="manage-copy">
                Flip to{' '}
                <strong className={isLong ? 'down' : 'up'}>
                  {position.leverage}x {reverseLabel} {formatSize(absSize)} {position.coin}
                </strong>{' '}
                with one market order of {formatSize(absSize * 2)} {position.coin}.
              </p>
              <div className="manage-rows">
                <div className="manage-row">
                  <span className="muted">Realizes PnL</span>
                  <span className={position.unrealizedPnl >= 0 ? 'up' : 'down'}>{formatUsd(position.unrealizedPnl)}</span>
                </div>
                <div className="manage-row">
                  <span className="muted">New position value</span>
                  <span>{formatUsd(absSize * mark)}</span>
                </div>
              </div>
              <p className="manage-note muted">
                Needs free margin for the new side. Existing TP/SL orders on this position are cancelled.
              </p>
              <button className={`btn-place ${isLong ? 'short' : ''}`} disabled={busy} onClick={submitReverse}>
                {busy ? 'Reversing…' : `Reverse to ${reverseLabel}`}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

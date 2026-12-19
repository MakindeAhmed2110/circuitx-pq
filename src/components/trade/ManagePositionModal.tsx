import { useState } from 'react';
import { motion } from 'motion/react';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import type { OpenOrder, Position } from '../../hooks/useAccount';
import type { Market } from '../../markets/context';
import type { AccessToken } from '../../services/api';
import { cancelOrders, closePosition, placePositionTpsl, reversePosition } from '../../services/exchange';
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
  const [tpPx, setTpPx] = useState(() => priceInput(existing.tp));
  const [slPx, setSlPx] = useState(() => priceInput(existing.sl));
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

  // ---- TP / SL ----
  const pnlAt = (px: number) => (px - position.entryPx) * position.size;
  const roeAt = (px: number) => (position.marginUsed ? (pnlAt(px) / position.marginUsed) * 100 : 0);
  const tp = num(tpPx);
  const sl = num(slPx);
  const tpError = tp && (isLong ? tp <= mark : tp >= mark) ? `Take profit must be ${isLong ? 'above' : 'below'} mark price` : null;
  const slError = sl && (isLong ? sl >= mark : sl <= mark) ? `Stop loss must be ${isLong ? 'below' : 'above'} mark price` : null;
  const slPastLiq = Boolean(
    sl && position.liquidationPx && (isLong ? sl <= position.liquidationPx : sl >= position.liquidationPx),
  );
  const tpChanged = tp !== triggerPrice(existing.tp);
  const slChanged = sl !== triggerPrice(existing.sl);
  const canSaveTpsl = (tpChanged || slChanged) && !tpError && !slError;

  const saveTpsl = () =>
    void run(async () => {
      // Place replacements first so the position is never left unprotected, then cancel the old ones.
      await placePositionTpsl(
        market,
        position.size,
        { takeProfitPx: tpChanged && tp ? tp : undefined, stopLossPx: slChanged && sl ? sl : undefined },
        accessToken,
      );
      const stale = [tpChanged ? existing.tp : null, slChanged ? existing.sl : null]
        .filter((order): order is OpenOrder => Boolean(order))
        .map((order) => order.oid);
      await cancelOrders(market.index, stale, accessToken);
      toast('success', `Updated TP/SL for ${position.coin}`);
      onChanged();
      onClose();
    });

  const removeTpsl = () =>
    void run(async () => {
      const oids = [existing.tp, existing.sl].filter((order): order is OpenOrder => Boolean(order)).map((o) => o.oid);
      await cancelOrders(market.index, oids, accessToken);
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
      const oids = [existing.tp, existing.sl].filter((order): order is OpenOrder => Boolean(order)).map((o) => o.oid);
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
              <label className="field">
                <span className="field-label">Take profit</span>
                <input
                  inputMode="decimal"
                  placeholder={isLong ? `> ${formatPrice(mark)}` : `< ${formatPrice(mark)}`}
                  value={tpPx}
                  onChange={(event) => setTpPx(event.target.value)}
                />
              </label>
              {tp > 0 && !tpError && (
                <p className="manage-note">
                  Est. PnL <span className="up">{formatUsd(pnlAt(tp))}</span> ({formatPercent(roeAt(tp))})
                </p>
              )}
              {tpError && <p className="manage-note down">{tpError}</p>}

              <label className="field">
                <span className="field-label">Stop loss</span>
                <input
                  inputMode="decimal"
                  placeholder={isLong ? `< ${formatPrice(mark)}` : `> ${formatPrice(mark)}`}
                  value={slPx}
                  onChange={(event) => setSlPx(event.target.value)}
                />
              </label>
              {sl > 0 && !slError && (
                <p className="manage-note">
                  Est. PnL <span className="down">{formatUsd(pnlAt(sl))}</span> ({formatPercent(roeAt(sl))})
                </p>
              )}
              {slError && <p className="manage-note down">{slError}</p>}
              {!slError && slPastLiq && (
                <p className="manage-note down">Stop loss is past liquidation ({formatPrice(position.liquidationPx)}).</p>
              )}

              <p className="manage-note muted">Triggers close the whole position at market when hit.</p>
              <div className="manage-actions">
                <button className="btn-place" disabled={busy || !canSaveTpsl} onClick={saveTpsl}>
                  {busy ? 'Saving…' : 'Save TP/SL'}
                </button>
                {(existing.tp || existing.sl) && (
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

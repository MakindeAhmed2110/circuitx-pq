import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { toPng } from 'html-to-image';
import { coinSymbol } from '../../lib/hyperliquid';
import { formatPercent } from '../../lib/format';
import { QUANTUM_SCHEME_LABEL, quantumLabel } from '../../lib/quantumAccount';
import { useQuantumStatus } from '../../hooks/useQuantumStatus';
import { toast } from '../Toaster';
import { PnlCard, PNL_CARD_SIZE } from './PnlCard';

const REFERRAL = '@circuitxtrade';
const SITE = 'https://circuitx.trade';

export interface PnlShareSnapshot {
  coin: string;
  side: 'long' | 'short';
  leverage: number;
  /** Frozen ROE % at share / close time */
  pnlPct: number;
  entryPx: number;
  markPx: number;
  /** True when shown right after a market close */
  closed?: boolean;
}

export function PnlShareModal({
  snapshot,
  onClose,
}: {
  snapshot: PnlShareSnapshot;
  onClose: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'save' | 'copy' | 'x' | null>(null);
  const { coin, side, leverage, pnlPct, entryPx, markPx, closed } = snapshot;
  const symbol = coinSymbol(coin);
  const headline = closed ? 'Trade closed' : 'Share PnL';
  const quantum = useQuantumStatus();

  const exportPng = async () => {
    const node = cardRef.current;
    if (!node) throw new Error('Card not ready');
    // Wait for the token icon (fetched → data URL) and other images before capture.
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      const imgs = [...node.querySelectorAll('img')];
      const tokenReady = imgs.some((img) => img.closest('.pnl-card-token') && img.complete && img.naturalWidth > 0);
      const allLoaded = imgs.every((img) => img.complete);
      if (tokenReady && allLoaded) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    return toPng(node, {
      cacheBust: true,
      pixelRatio: 1,
      width: PNL_CARD_SIZE,
      height: PNL_CARD_SIZE,
      style: {
        transform: 'none',
        width: `${PNL_CARD_SIZE}px`,
        height: `${PNL_CARD_SIZE}px`,
      },
    });
  };

  const save = async () => {
    setBusy('save');
    try {
      const dataUrl = await exportPng();
      const link = document.createElement('a');
      link.download = `circuitx-${side}-${symbol.toLowerCase()}-pnl.png`;
      link.href = dataUrl;
      link.click();
      toast('success', 'PnL card saved');
    } catch (error) {
      toast('error', 'Could not save card', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const copyImage = async () => {
    const dataUrl = await exportPng();
    const blob = await (await fetch(dataUrl)).blob();
    if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    }
    return false;
  };

  const copy = async () => {
    setBusy('copy');
    try {
      const ok = await copyImage();
      if (ok) toast('success', 'PnL card copied');
      else await save();
    } catch (error) {
      toast('error', 'Could not copy card', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const shareOnX = async () => {
    setBusy('x');
    try {
      try {
        const ok = await copyImage();
        if (ok) toast('success', 'Image copied — paste it into your post');
      } catch {
        // Still open the tweet composer even if clipboard fails.
      }
      const text = [
        `${side === 'long' ? 'Long' : 'Short'} ${symbol} ${leverage}x · ${formatPercent(pnlPct, 2)}`,
        ...(quantum ? ['', `Traded from a quantum-protected Starknet account (${QUANTUM_SCHEME_LABEL[quantum.scheme]}).`] : []),
        '',
        `Trade on CircuitX ${SITE}`,
      ].join('\n');
      window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast('error', 'Could not share', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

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
        className="modal pnl-share-modal"
        role="dialog"
        aria-modal="true"
        aria-label={headline}
        initial={closed ? { opacity: 0, y: 28, scale: 0.92 } : { opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: closed ? 0.4 : 0.25, ease: [0.22, 1, 0.36, 1] }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-glow" />
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 className="modal-title">{headline}</h2>
        <p className="modal-sub">
          {side === 'long' ? 'Long' : 'Short'} {symbol} · {leverage}x
          {closed ? (
            <>
              {' '}
              · <span className={pnlPct >= 0 ? 'up' : 'down'}>{formatPercent(pnlPct, 2)}</span>
            </>
          ) : null}
        </p>

        <div className="pnl-share-preview">
          <div className="pnl-share-stage">
            <PnlCard
              ref={cardRef}
              coin={coin}
              side={side}
              leverage={leverage}
              pnlPct={pnlPct}
              entryPx={entryPx}
              markPx={markPx || entryPx}
              referral={REFERRAL}
              qrUrl={SITE}
              quantum={quantum ? quantumLabel(quantum) : null}
            />
          </div>
        </div>

        <div className="pnl-share-actions">
          <button className="btn-place" disabled={Boolean(busy)} onClick={() => void save()}>
            {busy === 'save' ? 'Saving…' : 'Download'}
          </button>
          <button className="row-btn pnl-share-secondary" disabled={Boolean(busy)} onClick={() => void copy()}>
            {busy === 'copy' ? 'Copying…' : 'Copy image'}
          </button>
          <button className="row-btn pnl-share-secondary pnl-share-x" disabled={Boolean(busy)} onClick={() => void shareOnX()}>
            {busy === 'x' ? 'Opening…' : 'Share on X'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

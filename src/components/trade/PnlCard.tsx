import { forwardRef, useEffect, useState } from 'react';
import { QrCode } from '../QrCode';
import { ShieldIcon } from '../QuantumBadge';
import { cmcIcon, coinIcon, coinSymbol } from '../../lib/hyperliquid';
import { formatPercent, formatPrice } from '../../lib/format';
import bgWide from '../../assets/pnl/bg-wide.png';
import brandMark from '../../assets/pnl/brand-mark.png';
import brandWordmark from '../../assets/pnl/brand-wordmark.svg';

/** Native design size from Figma (Miracle trade card, 1080×1080). */
export const PNL_CARD_SIZE = 1080;

export interface PnlCardProps {
  coin: string;
  side: 'long' | 'short';
  leverage: number;
  /** Return on equity as a percent, e.g. -62.81 */
  pnlPct: number;
  entryPx: number;
  markPx: number;
  referral: string;
  /** Destination encoded in the QR — CircuitX website. */
  qrUrl: string;
  /** Post-quantum scheme label (e.g. "Falcon-512 · Hybrid") when the account is quantum-protected. */
  quantum?: string | null;
}

function PnlTokenIcon({ coin }: { coin: string }) {
  const symbol = coinSymbol(coin);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const asDataUrl = async (response: Response) => {
        if (!response.ok) throw new Error(`icon ${response.status}`);
        const blob = await response.blob();
        if (!blob.type.includes('svg') && !blob.type.includes('image')) throw new Error('not an image');
        const reader = new FileReader();
        return new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error ?? new Error('read failed'));
          reader.readAsDataURL(blob);
        });
      };
      try {
        if (!cancelled) setSrc(await asDataUrl(await fetch(coinIcon(coin))));
        return;
      } catch {
        /* CMC backup */
      }
      try {
        if (!cancelled) setSrc(await asDataUrl(await fetch(cmcIcon(coin))));
      } catch {
        if (!cancelled) setSrc(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [coin]);

  if (!src) {
    return (
      <span className="coin-icon fallback" style={{ width: 76, height: 76, fontSize: 32 }}>
        {symbol.slice(0, 2)}
      </span>
    );
  }

  return <img className="coin-icon" src={src} alt="" width={76} height={76} />;
}

export const PnlCard = forwardRef<HTMLDivElement, PnlCardProps>(function PnlCard(
  { coin, side, leverage, pnlPct, entryPx, markPx, referral, qrUrl, quantum },
  ref,
) {
  const symbol = coinSymbol(coin);
  const positive = pnlPct >= 0;

  return (
    <div ref={ref} className="pnl-card" data-name="Miracle trade card">
      <div className="pnl-card-bg" aria-hidden>
        <img src={bgWide} alt="" className="pnl-card-bg-img" />
      </div>

      <div className="pnl-card-brand">
        <img src={brandMark} alt="" className="pnl-card-mark" />
        <img src={brandWordmark} alt="CircuitX" className="pnl-card-wordmark" />
      </div>

      {quantum && (
        <div className="pnl-card-quantum">
          <ShieldIcon size={40} />
          <span className="pnl-card-quantum-text">
            <span className="pnl-card-quantum-title">Quantum-protected</span>
            <span className="pnl-card-quantum-scheme">{quantum}</span>
          </span>
        </div>
      )}

      <div className="pnl-card-trade">
        <div className="pnl-card-position">
          <span className="pnl-card-token">
            <PnlTokenIcon coin={coin} />
          </span>
          <span className="pnl-card-side">
            {side === 'long' ? 'Long' : 'Short'} {symbol}
          </span>
          <span className="pnl-card-lev">{leverage}x</span>
        </div>
        <p className={`pnl-card-pct ${positive ? 'up' : 'down'}`}>{formatPercent(pnlPct, 2)}</p>
      </div>

      <div className="pnl-card-prices">
        <div className="pnl-card-price-row">
          <span className="pnl-card-price-label">Entry Price</span>
          <span className="pnl-card-price-value">{formatPrice(entryPx)}</span>
        </div>
        <div className="pnl-card-price-row">
          <span className="pnl-card-price-label">Mark Price</span>
          <span className="pnl-card-price-value">{formatPrice(markPx)}</span>
        </div>
      </div>

      <div className="pnl-card-referral">
        <span className="pnl-card-referral-label">Referral code</span>
        <span className="pnl-card-referral-value">{referral}</span>
      </div>

      <div className="pnl-card-qr">
        <QrCode value={qrUrl} size={220} />
      </div>
    </div>
  );
});

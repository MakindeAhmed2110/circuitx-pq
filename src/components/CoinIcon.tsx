import { useEffect, useState } from 'react';
import { coinIcon, coinSymbol } from '../lib/hyperliquid';

export function CoinIcon({ coin, size = 24 }: { coin: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const valid = /^([a-z]+:)?[\w-]+$/.test(coin);

  useEffect(() => {
    if (!valid) {
      setSrc(null);
      setFailed(true);
      return;
    }
    let cancelled = false;
    setSrc(null);
    setFailed(false);
    void (async () => {
      try {
        const res = await fetch(coinIcon(coin));
        if (!res.ok) throw new Error(`icon ${res.status}`);
        const blob = await res.blob();
        // HL CDN serves the SPA HTML shell (still 200) for missing coin SVGs.
        if (!blob.type.includes('svg') && !blob.type.includes('image')) {
          throw new Error('not an image');
        }
        const reader = new FileReader();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error ?? new Error('read failed'));
          reader.readAsDataURL(blob);
        });
        if (!cancelled) setSrc(dataUrl);
      } catch {
        if (!cancelled) {
          setSrc(null);
          setFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [coin, valid]);

  if (!valid || failed) {
    return (
      <span className="coin-icon fallback" style={{ width: size, height: size, fontSize: size * 0.42 }}>
        {coinSymbol(coin).slice(0, 2)}
      </span>
    );
  }

  if (!src) {
    return <span className="coin-icon" style={{ width: size, height: size }} />;
  }

  return <img className="coin-icon" src={src} alt="" width={size} height={size} />;
}

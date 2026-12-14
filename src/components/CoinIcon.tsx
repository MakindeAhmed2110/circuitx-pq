import { useEffect, useState } from 'react';
import { cmcIcon, coinIcon, coinSymbol } from '../lib/hyperliquid';
import { avnuLogo } from '../lib/avnuSpot';

const HL_TIMEOUT_MS = 700;
/** Resolved object/data URLs — shared so the markets list does not refetch every row. */
const iconCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

async function readImageUrl(response: Response): Promise<string | null> {
  if (!response.ok) return null;
  const blob = await response.blob();
  // HL CDN serves the SPA HTML shell (still 200) for missing coin SVGs.
  if (!blob.type.includes('svg') && !blob.type.includes('image')) return null;
  return URL.createObjectURL(blob);
}

async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveIcon(coin: string): Promise<string | null> {
  const cached = iconCache.get(coin);
  if (cached !== undefined) return cached;

  const pending = inflight.get(coin);
  if (pending) return pending;

  const job = (async () => {
    try {
      // Prefer Hyperliquid SVG when it answers quickly; otherwise CMC PNG.
      try {
        const hl = await fetchWithTimeout(coinIcon(coin), HL_TIMEOUT_MS);
        const url = await readImageUrl(hl);
        if (url) {
          iconCache.set(coin, url);
          return url;
        }
      } catch {
        // timeout / network — fall through to CMC
      }

      try {
        const cmc = await fetch(cmcIcon(coin));
        const url = await readImageUrl(cmc);
        if (url) {
          iconCache.set(coin, url);
          return url;
        }
      } catch {
        // Fall through to the Starknet token logo.
      }

      const fallback = avnuLogo(coin) ?? null;
      iconCache.set(coin, fallback);
      return fallback;
    } finally {
      inflight.delete(coin);
    }
  })();

  inflight.set(coin, job);
  return job;
}

export function CoinIcon({ coin, size = 24 }: { coin: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(() => iconCache.get(coin) ?? null);
  const [failed, setFailed] = useState(() => iconCache.get(coin) === null);
  const valid = /^([a-z]+:)?[\w-]+$/.test(coin);

  useEffect(() => {
    if (!valid) {
      setSrc(null);
      setFailed(true);
      return;
    }
    let cancelled = false;
    const cached = iconCache.get(coin);
    if (cached !== undefined) {
      setSrc(cached);
      setFailed(cached === null);
      return;
    }
    setSrc(null);
    setFailed(false);
    void resolveIcon(coin).then((url) => {
      if (cancelled) return;
      setSrc(url);
      setFailed(url === null);
    });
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

  return <img className="coin-icon" src={src} alt="" width={size} height={size} loading="lazy" />;
}

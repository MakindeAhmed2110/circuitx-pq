import { useState } from 'react';
import { coinIcon } from '../lib/hyperliquid';

export function CoinIcon({ coin, size = 24 }: { coin: string; size?: number }) {
  const [failedCoin, setFailedCoin] = useState<string | null>(null);
  if (failedCoin === coin || !/^[\w-]+$/.test(coin)) {
    return (
      <span className="coin-icon fallback" style={{ width: size, height: size, fontSize: size * 0.42 }}>
        {coin.slice(0, 2)}
      </span>
    );
  }
  return (
    <img
      className="coin-icon"
      src={coinIcon(coin)}
      alt=""
      width={size}
      height={size}
      onError={() => setFailedCoin(coin)}
    />
  );
}

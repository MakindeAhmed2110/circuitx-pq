import { useEffect, useState } from 'react';
import { tokenLogo } from '../services/avnu';
import { CoinIcon } from './CoinIcon';

export function TokenLogo({ address, fallback, size = 24 }: { address: string; fallback: string; size?: number }) {
  const [logo, setLogo] = useState<{ address: string; src: string | null } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    void tokenLogo(address).then((src) => !cancelled && setLogo({ address, src }));
    return () => {
      cancelled = true;
    };
  }, [address]);

  if (logo?.address !== address) return <span className="coin-icon" style={{ width: size, height: size }} />;
  if (!logo.src || failed) return <CoinIcon coin={fallback} size={size} />;
  const { src } = logo;
  return <img className="coin-icon" src={src} alt="" width={size} height={size} onError={() => setFailed(true)} />;
}

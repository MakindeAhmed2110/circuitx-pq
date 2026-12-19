import { useEffect, useState } from 'react';
import { fetchQuantumStatus, type QuantumStatus } from '../lib/quantumAccount';
import { useWallet } from '../wallet/context';

/** Post-quantum protection of the signed-in Starknet funds wallet, or null for ordinary accounts. */
export function useQuantumStatus(): QuantumStatus | null {
  const { status, address } = useWallet();
  const [quantum, setQuantum] = useState<QuantumStatus | null>(null);

  useEffect(() => {
    if (status !== 'ready' || !address) {
      setQuantum(null);
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void fetchQuantumStatus(address).then((value) => {
        if (!cancelled) setQuantum(value);
      });
    };
    refresh();
    // Users may turn protection on in Bramble and come back to the tab.
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status, address]);

  return quantum;
}

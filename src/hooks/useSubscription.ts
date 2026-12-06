import { useEffect, useRef, type DependencyList } from 'react';
import type { ISubscription } from '@nktkas/hyperliquid';

/** Opens a Hyperliquid WebSocket subscription for the lifetime of the given deps. */
export function useSubscription(
  open: (() => Promise<ISubscription>) | null,
  deps: DependencyList,
): void {
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const start = openRef.current;
    if (!start) return;
    let cancelled = false;
    let subscription: ISubscription | undefined;
    start()
      .then((sub) => {
        if (cancelled) void sub.unsubscribe().catch(() => undefined);
        else subscription = sub;
      })
      .catch((error) => console.error('Hyperliquid subscription failed', error));
    return () => {
      cancelled = true;
      void subscription?.unsubscribe().catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

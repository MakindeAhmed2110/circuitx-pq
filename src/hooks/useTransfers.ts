import { useCallback, useEffect, useState } from 'react';
import { getBridgeStatus, TERMINAL_STATUSES, type BridgeStatus } from '../services/bridge';

export interface Transfer {
  id: string;
  direction: 'deposit' | 'withdraw';
  amount: number;
  asset: string;
  createdAt: number;
  status: BridgeStatus;
  txUrl?: string;
}

const STORAGE_KEY = 'circuitx.transfers';
const POLL_MS = 8000;
const KEEP = 12;
/** Every mounted `useTransfers` for the same owner picks up a transfer added by any of them. */
const ADDED_EVENT = 'circuitx:transfer-added';

function load(owner: string | null): Transfer[] {
  if (!owner) return [];
  try {
    return JSON.parse(localStorage.getItem(`${STORAGE_KEY}.${owner}`) ?? '[]');
  } catch {
    return [];
  }
}

export function useTransfers(owner: string | null) {
  const [transfers, setTransfers] = useState<Transfer[]>(() => load(owner));

  useEffect(() => setTransfers(load(owner)), [owner]);

  useEffect(() => {
    if (owner) localStorage.setItem(`${STORAGE_KEY}.${owner}`, JSON.stringify(transfers.slice(0, KEEP)));
  }, [owner, transfers]);

  useEffect(() => {
    const onAdded = (event: Event) => {
      const { detail } = event as CustomEvent<{ owner: string; transfer: Transfer }>;
      if (detail.owner !== owner) return;
      setTransfers((current) => (current.some((t) => t.id === detail.transfer.id) ? current : [detail.transfer, ...current]));
    };
    window.addEventListener(ADDED_EVENT, onAdded);
    return () => window.removeEventListener(ADDED_EVENT, onAdded);
  }, [owner]);

  const add = useCallback(
    (transfer: Omit<Transfer, 'createdAt' | 'status'>) => {
      if (!owner) return;
      const added: Transfer = { ...transfer, createdAt: Date.now(), status: 'user_transfer_pending' };
      window.dispatchEvent(new CustomEvent(ADDED_EVENT, { detail: { owner, transfer: added } }));
    },
    [owner],
  );

  const pending = transfers.filter((t) => !TERMINAL_STATUSES.has(t.status)).map((t) => t.id).join(',');

  useEffect(() => {
    if (!pending) return;
    const ids = pending.split(',');
    const poll = async () => {
      const results = await Promise.allSettled(ids.map((id) => getBridgeStatus(id)));
      setTransfers((current) =>
        current.map((t) => {
          const index = ids.indexOf(t.id);
          const result = results[index];
          return index >= 0 && result?.status === 'fulfilled' ? { ...t, status: result.value.status } : t;
        }),
      );
    };
    void poll();
    const timer = window.setInterval(poll, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pending]);

  return { transfers, add };
}

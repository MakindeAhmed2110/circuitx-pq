import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

type Tone = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  tone: Tone;
  title: string;
  detail?: string;
}

const listeners = new Set<(toast: Toast) => void>();
let nextId = 0;

export function toast(tone: Tone, title: string, detail?: string) {
  const entry = { id: ++nextId, tone, title, detail };
  listeners.forEach((listener) => listener(entry));
}

const DURATION_MS = 4500;

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const listener = (entry: Toast) => {
      setToasts((current) => [...current.slice(-3), entry]);
      window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== entry.id)), DURATION_MS);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return (
    <div className="toaster">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className={`toast ${t.tone}`}
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={() => setToasts((current) => current.filter((x) => x.id !== t.id))}
          >
            <span className="toast-title">{t.title}</span>
            {t.detail && <span className="toast-detail">{t.detail}</span>}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CopyButton } from './CopyButton';
import { SUPPORT_EMAIL, SUPPORT_MAILTO, SUPPORT_X_HANDLE, SUPPORT_X_URL } from '../lib/support';

const EASE = [0.22, 1, 0.36, 1] as const;

export function SupportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => event.target === event.currentTarget && onClose()}
        >
          <motion.div
            className="modal support-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-title"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-glow" />
            <button className="modal-close" onClick={onClose} aria-label="Close">
              ×
            </button>

            <div className="connect-brand">
              <img src="/favicon-512.png" alt="" />
            </div>
            <h2 id="support-title" className="modal-title">
              Support
            </h2>
            <p className="modal-sub">
              Reach out by email, or send a direct message on X.
            </p>

            <div className="support-channels">
              <motion.div
                className="support-channel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.06, duration: 0.28, ease: EASE }}
              >
                <span className="address-label">Mail</span>
                <span className="support-channel-value">
                  <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
                  <CopyButton value={SUPPORT_EMAIL} />
                </span>
              </motion.div>

              <motion.div
                className="support-channel"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12, duration: 0.28, ease: EASE }}
              >
                <span className="address-label">X</span>
                <span className="support-channel-value">
                  <a href={SUPPORT_X_URL} target="_blank" rel="noreferrer">
                    @{SUPPORT_X_HANDLE}
                  </a>
                  <CopyButton value={`@${SUPPORT_X_HANDLE}`} />
                </span>
              </motion.div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { shorten } from '../lib/format';

const EASE = [0.22, 1, 0.36, 1] as const;

export function InviteModal({
  open,
  code,
  display,
  accepted,
  valid,
  busy,
  onAccept,
  onDecline,
  onConnect,
  onClose,
}: {
  open: boolean;
  code: string;
  display: string;
  accepted: boolean;
  valid: boolean | null;
  busy?: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onConnect: () => void;
  onClose: () => void;
}) {
  if (typeof document === 'undefined') return null;

  const codeLabel = display || shorten(code, 4, 3);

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
            className="modal invite-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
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
            <h2 id="invite-title" className="modal-title">
              You&apos;re invited
            </h2>

            <div className="connect-body">
              <p className="modal-sub">
                Someone shared a CircuitX referral with you. Apply their invite code, then connect to join under it.
              </p>

              <motion.div
                className="invite-code-card"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08, duration: 0.28, ease: EASE }}
              >
                <span className="address-label">Invite code</span>
                <span className="invite-code mono" title={code}>
                  {codeLabel}
                </span>
                {valid === true && <span className="invite-ok">Valid invite</span>}
                {valid === false && (
                  <span className="invite-warn">Code not found yet — inviter may need to connect once.</span>
                )}
              </motion.div>

              <div className="invite-actions">
                {!accepted ? (
                  <motion.button
                    className="btn-place"
                    whileTap={{ scale: 0.98 }}
                    disabled={busy}
                    onClick={onAccept}
                  >
                    Use {codeLabel} as invite code
                  </motion.button>
                ) : (
                  <div className="invite-accepted">
                    <span className="invite-ok">Invite code applied</span>
                    <button type="button" className="btn-secondary" onClick={onDecline}>
                      Remove
                    </button>
                  </div>
                )}

                <motion.button
                  className={accepted ? 'btn-place' : 'btn-secondary'}
                  whileTap={{ scale: 0.98 }}
                  onClick={onConnect}
                >
                  Connect wallet
                </motion.button>
              </div>

              <p className="modal-foot">circuitx.trade/r/{codeLabel}</p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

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

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="invite-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onClick={onClose}
        >
          <motion.div
            className="invite-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.35, ease: EASE }}
            onClick={(event) => event.stopPropagation()}
          >
            <motion.div
              className="invite-glow"
              animate={{ opacity: [0.35, 0.7, 0.35], scale: [1, 1.06, 1] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            />

            <p className="invite-kicker">You&apos;re invited</p>
            <h2 id="invite-title" className="invite-title">
              Join CircuitX with a referral
            </h2>
            <p className="invite-sub">
              Someone shared their invite link with you. Use their wallet as your invite code when you connect.
            </p>

            <motion.div
              className="invite-code-card"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.3, ease: EASE }}
            >
              <span className="invite-code-label">Invite code</span>
              <motion.span
                className="invite-code mono"
                key={display}
                initial={{ opacity: 0, filter: 'blur(6px)' }}
                animate={{ opacity: 1, filter: 'blur(0px)' }}
                transition={{ duration: 0.4, ease: EASE }}
                title={code}
              >
                {display || shorten(code, 4, 3)}
              </motion.span>
              {valid === false && <span className="invite-warn">Code not found yet — inviter may need to connect once.</span>}
              {valid === true && <span className="invite-ok">Valid invite</span>}
            </motion.div>

            <div className="invite-actions">
              {!accepted ? (
                <motion.button
                  className="btn-place"
                  whileTap={{ scale: 0.98 }}
                  disabled={busy}
                  onClick={onAccept}
                >
                  Use {display || shorten(code, 4, 3)} as invite code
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
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

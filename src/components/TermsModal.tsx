import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../wallet/context';
import { TERMS_VERSION, hasAcceptedTerms, signTermsAcceptance } from '../lib/terms';
import { toast } from './Toaster';

export function TermsModal() {
  const { status, wallet, address, logout } = useWallet();
  const { pathname } = useLocation();
  const [accepted, setAccepted] = useState(true);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'ready' && address) {
      setAccepted(hasAcceptedTerms(address));
      setError(null);
    } else {
      setAccepted(true);
      setError(null);
    }
  }, [status, address]);

  const readingLegal = pathname === '/terms' || pathname === '/privacy';
  const open = status === 'ready' && Boolean(address) && Boolean(wallet) && !accepted && !readingLegal;

  const handleAccept = async () => {
    if (!wallet || !address || signing) return;
    setSigning(true);
    setError(null);
    try {
      await signTermsAcceptance(wallet, address);
      setAccepted(true);
      toast('success', 'Terms accepted');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const cancelled = /reject|cancel|denied|abort|113/i.test(message);
      setError(cancelled ? 'Signature cancelled. Sign with your wallet to continue.' : message);
    } finally {
      setSigning(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop terms-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="modal terms-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="terms-modal-title"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          >
            <div className="modal-glow" />
            <span className="terms-version mono">Version {TERMS_VERSION}</span>
            <h2 id="terms-modal-title" className="modal-title">
              Accept Terms &amp; Privacy
            </h2>
            <p className="terms-intro">
              Before continuing on CircuitX, please review and sign our{' '}
              <Link to="/terms" className="terms-inline-link">
                Terms of Use
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="terms-inline-link">
                Privacy Policy
              </Link>{' '}
              with your connected wallet.
            </p>
            <ul className="terms-summary">
              <li>
                <strong>No guarantees on CUIT:</strong> CircuitX and the CircuitX team (including co-founder Mankind)
                are not responsible for any profit or loss from the protocol&apos;s token (CUIT) or from trading. Tokens
                are bought and sold on open markets and nothing is promised or guaranteed.
              </li>
              <li>
                <strong>Team wallets:</strong> Tokens held in any wallet tied to the team or founder may be bought,
                sold, or transferred at any time, and neither CircuitX nor co-founder Mankind will be held responsible.
              </li>
              <li>
                <strong>No legal claims:</strong> By accepting, you agree not to bring any legal claims or lawsuits
                against CircuitX or co-founder Mankind arising from your use of the interface or CUIT, to the fullest
                extent permitted by law.
              </li>
              <li>
                <strong>Self-custody &amp; risk:</strong> On-chain transactions are irreversible and leveraged trading
                carries risk of total loss.
              </li>
            </ul>
            {error && <p className="terms-error">{error}</p>}
            <div className="terms-actions">
              <motion.button
                type="button"
                className="btn-place"
                whileTap={{ scale: 0.98 }}
                disabled={signing}
                onClick={() => void handleAccept()}
              >
                {signing ? <span className="spinner dark" /> : 'Accept & Sign'}
              </motion.button>
              <button
                type="button"
                className="btn-secondary"
                disabled={signing}
                onClick={() => void logout()}
              >
                Disconnect
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

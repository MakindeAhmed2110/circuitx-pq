import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { InviteModal } from '../components/InviteModal';
import { claimReferral, resolveReferral } from '../services/referrals';
import {
  clearPendingReferral,
  isReferralAccepted,
  markReferralAccepted,
  writePendingReferral,
} from '../lib/referral';
import { shorten } from '../lib/format';
import { useWallet } from '../wallet/context';
import { toast } from '../components/Toaster';

export function ReferralLandingPage() {
  const { code: rawCode = '' } = useParams();
  const code = decodeURIComponent(rawCode).trim();
  const navigate = useNavigate();
  const { login, status, accessToken } = useWallet();
  const [open, setOpen] = useState(true);
  const [display, setDisplay] = useState(shorten(code, 4, 3));
  const [valid, setValid] = useState<boolean | null>(null);
  const [accepted, setAccepted] = useState(() => isReferralAccepted() && Boolean(code));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) {
      navigate('/trade', { replace: true });
      return;
    }
    writePendingReferral(code);
    let cancelled = false;
    void resolveReferral(code)
      .then((result) => {
        if (cancelled) return;
        setDisplay(result.display || shorten(result.code, 4, 3));
        setValid(result.valid);
        writePendingReferral(result.code);
      })
      .catch(() => {
        if (!cancelled) setValid(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code, navigate]);

  useEffect(() => {
    if (status !== 'ready' || !code || !isReferralAccepted()) return;
    let cancelled = false;
    void claimReferral(accessToken, code)
      .then((result) => {
        if (cancelled) return;
        clearPendingReferral();
        toast(
          'success',
          result.alreadyClaimed ? 'Referral already linked' : 'Referral applied',
          result.referredByCode ? `Joined with ${shorten(result.referredByCode, 4, 3)}` : undefined,
        );
      })
      .catch((err) => {
        if (!cancelled) {
          toast('error', 'Referral failed', err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [status, code, accessToken]);

  const goTrade = () => {
    setOpen(false);
    navigate('/trade', { replace: true });
  };

  return (
    <div className="page referral-landing">
      <div className="page-message">
        <h1>You&apos;re invited to CircuitX</h1>
        <p className="muted">Apply the invite, then connect to join under this referral.</p>
        {status === 'ready' ? (
          <button className="btn-connect" onClick={goTrade}>
            Continue to trade
          </button>
        ) : (
          <button
            className="btn-connect"
            onClick={() => {
              setOpen(true);
            }}
          >
            View invite
          </button>
        )}
      </div>

      <InviteModal
        open={open}
        code={code}
        display={display}
        accepted={accepted}
        valid={valid}
        busy={busy}
        onAccept={() => {
          setBusy(true);
          markReferralAccepted(code);
          setAccepted(true);
          setBusy(false);
        }}
        onDecline={() => {
          clearPendingReferral();
          setAccepted(false);
        }}
        onConnect={() => {
          if (!accepted) markReferralAccepted(code);
          setAccepted(true);
          setOpen(false);
          login();
        }}
        onClose={goTrade}
      />
    </div>
  );
}

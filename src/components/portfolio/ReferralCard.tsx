import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useWallet } from '../../wallet/context';
import { getMyReferral } from '../../services/referrals';
import { formatDateTime, shorten } from '../../lib/format';

const EASE = [0.22, 1, 0.36, 1] as const;

export function ReferralCard() {
  const { status, accessToken } = useWallet();
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteCount, setInviteCount] = useState(0);
  const [referredByCode, setReferredByCode] = useState<string | null>(null);
  const [recent, setRecent] = useState<Array<{ code: string; at: string; invitee: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (status !== 'ready') return;
    let cancelled = false;
    void getMyReferral(accessToken)
      .then((data) => {
        if (cancelled) return;
        setInviteCode(data.inviteCode);
        setInviteLink(data.inviteLink);
        setInviteCount(data.inviteCount);
        setReferredByCode(data.referredByCode);
        setRecent(data.recent);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [status, accessToken]);

  if (status !== 'ready') return null;

  const copyLink = () => {
    if (!inviteLink) return;
    void navigator.clipboard.writeText(inviteLink).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  return (
    <motion.section
      className="glass-card referral-card"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      <div className="referral-head">
        <div>
          <h2>Referrals</h2>
          <p className="t-b3 muted">Share your link. Friends who connect through it count as your invites.</p>
        </div>
        <div className="referral-stat">
          <strong>{inviteCount}</strong>
          <span className="t-b3 muted">invites</span>
        </div>
      </div>

      {inviteLink && inviteCode ? (
        <div className="referral-link-panel">
          <div className="referral-link-main">
            <span className="address-label">Invite link</span>
            <span className="mono referral-link-url" title={inviteLink}>
              circuitx.trade/r/{shorten(inviteCode, 6, 4)}
            </span>
          </div>
          <motion.button className="btn-secondary referral-copy-btn" whileTap={{ scale: 0.98 }} onClick={copyLink}>
            {copied ? 'Copied' : 'Copy link'}
          </motion.button>
        </div>
      ) : (
        <p className="t-b3 muted referral-empty">Invite link appears once your trading wallet is ready.</p>
      )}

      {referredByCode && (
        <div className="referral-meta">
          <span className="network-chip">Joined with {shorten(referredByCode, 4, 3)}</span>
        </div>
      )}

      {error && <p className="connect-error">{error}</p>}

      {recent.length > 0 && (
        <ul className="referral-recent">
          {recent.slice(0, 5).map((row) => (
            <li key={`${row.invitee}-${row.at}`}>
              <span className="mono">{row.invitee.replace(/^[^:]+:/, '').slice(0, 14)}…</span>
              <span className="t-b3 muted">{formatDateTime(row.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </motion.section>
  );
}

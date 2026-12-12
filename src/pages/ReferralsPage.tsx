import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWallet } from '../wallet/context';
import { claimReferral, getMyReferral, setReferralCode } from '../services/referrals';
import { formatDateTime, shorten } from '../lib/format';
import { toast } from '../components/Toaster';
import { Tabs } from '../components/Tabs';

const EASE = [0.22, 1, 0.36, 1] as const;

type Tab = 'referrals' | 'about';

const TABS: { value: Tab; label: string }[] = [
  { value: 'referrals', label: 'Referrals' },
  { value: 'about', label: 'How it works' },
];

function EditIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M12 20h9" strokeLinecap="round" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" strokeLinejoin="round" />
    </svg>
  );
}

export function ReferralsPage() {
  const { status, login, accessToken } = useWallet();
  const [tab, setTab] = useState<Tab>('referrals');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [walletCode, setWalletCode] = useState<string | null>(null);
  const [isCustom, setIsCustom] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteCount, setInviteCount] = useState(0);
  const [referredByCode, setReferredByCode] = useState<string | null>(null);
  const [recent, setRecent] = useState<Array<{ code: string; at: string; invitee: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [enterOpen, setEnterOpen] = useState(false);
  const [enterCode, setEnterCode] = useState('');
  const [enterBusy, setEnterBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editCode, setEditCode] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(() => {
    if (status !== 'ready') return;
    setLoading(true);
    void getMyReferral(accessToken)
      .then((data) => {
        setInviteCode(data.inviteCode);
        setWalletCode(data.walletCode);
        setIsCustom(data.isCustom);
        setInviteLink(data.inviteLink);
        setInviteCount(data.inviteCount);
        setReferredByCode(data.referredByCode);
        setRecent(data.recent);
      })
      .catch((err) => {
        toast('error', 'Could not load referrals', err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  }, [status, accessToken]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const copyLink = () => {
    if (!inviteLink) return;
    void navigator.clipboard.writeText(inviteLink).then(() => {
      setCopied(true);
      toast('success', 'Invite link copied');
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  const submitEnterCode = async () => {
    const code = enterCode.trim();
    if (!code) return;
    setEnterBusy(true);
    try {
      const result = await claimReferral(accessToken, code);
      setEnterOpen(false);
      setEnterCode('');
      toast(
        'success',
        result.alreadyClaimed ? 'Already linked' : 'Referral applied',
        result.referredByCode ? `Joined with ${shorten(result.referredByCode, 4, 3)}` : undefined,
      );
      refresh();
    } catch (err) {
      toast('error', 'Could not apply code', err instanceof Error ? err.message : String(err));
    } finally {
      setEnterBusy(false);
    }
  };

  const openEdit = () => {
    setEditCode(isCustom && inviteCode ? inviteCode : '');
    setEditOpen(true);
  };

  const submitEditCode = async (next: string) => {
    setEditBusy(true);
    try {
      const result = await setReferralCode(accessToken, next);
      setInviteCode(result.inviteCode);
      setWalletCode(result.walletCode);
      setIsCustom(result.isCustom);
      setInviteLink(result.inviteLink);
      setEditOpen(false);
      toast('success', result.isCustom ? 'Nickname updated' : 'Restored wallet invite code');
    } catch (err) {
      toast('error', 'Could not update code', err instanceof Error ? err.message : String(err));
    } finally {
      setEditBusy(false);
    }
  };

  const codeDisplay = !inviteCode
    ? '—'
    : isCustom || inviteCode.length <= 16
      ? inviteCode
      : shorten(inviteCode, 6, 4);

  if (status === 'signed-out' || status === 'loading') {
    return (
      <div className="page-message">
        <h1>Referrals</h1>
        <p className="muted">Connect to get your invite link and track who joins through it.</p>
        <button className="btn-connect" onClick={login} disabled={status === 'loading'}>
          Connect wallet
        </button>
      </div>
    );
  }

  return (
    <div className="page referrals-page">
      <div className="page-head referrals-head">
        <div>
          <h1 className="page-title">Referrals</h1>
          <p className="muted">
            Invite traders with your link. They connect under your code — you see every invite here.
          </p>
        </div>
        <div className="referrals-actions">
          <motion.button
            className="btn-secondary"
            whileTap={{ scale: 0.98 }}
            disabled={Boolean(referredByCode)}
            onClick={() => setEnterOpen(true)}
            title={referredByCode ? 'You already used an invite code' : 'Enter an invite code'}
          >
            Enter code
          </motion.button>
          <motion.button
            className="btn-place"
            whileTap={{ scale: 0.98 }}
            disabled={!inviteLink}
            onClick={copyLink}
          >
            {copied ? 'Copied' : 'Copy link'}
          </motion.button>
        </div>
      </div>

      <div className="summary-grid referrals-stats">
        <motion.div
          className="glass-card summary-card"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0, duration: 0.3, ease: EASE }}
        >
          <span className="muted">Traders referred</span>
          <span className="summary-value">{loading ? <span className="shimmer line-skeleton" /> : inviteCount}</span>
        </motion.div>

        <motion.div
          className="glass-card summary-card referral-code-card"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05, duration: 0.3, ease: EASE }}
        >
          <span className="muted">Your invite code</span>
          <div className="referral-code-row">
            <span className="summary-value mono" title={inviteCode ?? undefined}>
              {loading && !inviteCode ? <span className="shimmer line-skeleton" /> : codeDisplay}
            </span>
            <button
              type="button"
              className="referral-edit-btn"
              aria-label="Edit invite nickname"
              title="Edit nickname"
              disabled={!walletCode}
              onClick={openEdit}
            >
              <EditIcon />
            </button>
          </div>
          <span className="t-b3 muted">{isCustom ? 'Custom nickname' : 'Default · wallet address'}</span>
        </motion.div>

        <motion.div
          className="glass-card summary-card"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1, duration: 0.3, ease: EASE }}
        >
          <span className="muted">You joined with</span>
          <span className="summary-value mono" title={referredByCode ?? undefined}>
            {referredByCode ? (referredByCode.length <= 16 ? referredByCode : shorten(referredByCode, 6, 4)) : '—'}
          </span>
        </motion.div>

        <motion.div
          className="glass-card summary-card"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15, duration: 0.3, ease: EASE }}
        >
          <span className="muted">Claimable rewards</span>
          <span className="summary-value muted">Coming soon…</span>
        </motion.div>
      </div>

      {inviteLink && (
        <div className="glass-card referrals-link-bar">
          <div>
            <span className="address-label">Invite link</span>
            <p className="mono referrals-link-url" title={inviteLink}>
              {inviteLink.replace(/^https?:\/\//, '')}
            </p>
          </div>
          <motion.button className="btn-secondary" whileTap={{ scale: 0.98 }} onClick={copyLink}>
            {copied ? 'Copied' : 'Copy'}
          </motion.button>
        </div>
      )}

      <div className="glass-card referrals-panel">
        <div className="referrals-panel-head">
          <Tabs id="referrals-tabs" className="referrals-tabs" tabs={TABS} value={tab} onChange={setTab} fill={false} />
        </div>

        {tab === 'about' ? (
          <div className="referrals-about">
            <p>
              Your invite link defaults to <span className="mono">circuitx.trade/r/&lt;wallet&gt;</span>. Set a short
              nickname with the edit icon to get something like <span className="mono">circuitx.trade/r/ahmed</span>.
            </p>
            <p>
              When someone opens your link, they can apply your code and connect. That attribution is saved on their
              profile and increases your invite count.
            </p>
            <p>
              Already have a code? Use <strong>Enter code</strong>. Each account can only use one invite.
            </p>
          </div>
        ) : (
          <div className="referrals-table-wrap">
            <table className="data-table referrals-table">
              <thead>
                <tr>
                  <th>Invitee</th>
                  <th>Date joined</th>
                  <th>Invite code used</th>
                </tr>
              </thead>
              <tbody>
                {recent.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="referrals-empty">
                      {loading ? 'Loading…' : 'No referrals yet'}
                    </td>
                  </tr>
                ) : (
                  recent.map((row) => {
                    const label = row.invitee.replace(/^[^:]+:/, '');
                    return (
                      <tr key={`${row.invitee}-${row.at}`}>
                        <td className="mono" title={label}>
                          {shorten(label, 8, 6)}
                        </td>
                        <td className="muted">{formatDateTime(row.at)}</td>
                        <td className="mono">{shorten(row.code, 6, 4)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <div className="referrals-table-foot">
              <span className="t-b3 muted">
                {recent.length === 0 ? '0 of 0' : `1–${recent.length} of ${inviteCount}`}
              </span>
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {enterOpen && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => event.target === event.currentTarget && setEnterOpen(false)}
          >
            <motion.div
              className="modal invite-modal enter-code-modal"
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="modal-glow" />
              <button className="modal-close" onClick={() => setEnterOpen(false)} aria-label="Close">
                ×
              </button>
              <h2 className="modal-title">Enter invite code</h2>
              <div className="connect-body">
                <p className="modal-sub">Paste a nickname or wallet from a friend&apos;s invite link.</p>
                <label className="field big">
                  <span className="field-label">Invite code</span>
                  <input
                    autoFocus
                    placeholder="nickname or 0x…"
                    value={enterCode}
                    onChange={(event) => setEnterCode(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void submitEnterCode();
                    }}
                  />
                </label>
                <div className="invite-actions">
                  <motion.button
                    className="btn-place"
                    whileTap={{ scale: 0.98 }}
                    disabled={enterBusy || !enterCode.trim()}
                    onClick={() => void submitEnterCode()}
                  >
                    {enterBusy ? <span className="spinner dark" /> : 'Apply code'}
                  </motion.button>
                  <button type="button" className="btn-secondary" onClick={() => setEnterOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editOpen && (
          <motion.div
            className="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => event.target === event.currentTarget && setEditOpen(false)}
          >
            <motion.div
              className="modal invite-modal enter-code-modal"
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="modal-glow" />
              <button className="modal-close" onClick={() => setEditOpen(false)} aria-label="Close">
                ×
              </button>
              <h2 className="modal-title">Edit invite nickname</h2>
              <div className="connect-body">
                <p className="modal-sub">
                  3–16 characters, letters, numbers, underscore. Leave blank to use your wallet address again.
                </p>
                <label className="field big">
                  <span className="field-label">Nickname</span>
                  <input
                    autoFocus
                    maxLength={16}
                    placeholder="e.g. ahmed"
                    value={editCode}
                    onChange={(event) => setEditCode(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void submitEditCode(editCode);
                    }}
                  />
                </label>
                {walletCode && (
                  <p className="t-b3 muted enter-code-hint">
                    Default wallet code: <span className="mono">{shorten(walletCode, 8, 6)}</span>
                  </p>
                )}
                <div className="invite-actions">
                  <motion.button
                    className="btn-place"
                    whileTap={{ scale: 0.98 }}
                    disabled={editBusy}
                    onClick={() => void submitEditCode(editCode)}
                  >
                    {editBusy ? <span className="spinner dark" /> : editCode.trim() ? 'Save nickname' : 'Use wallet default'}
                  </motion.button>
                  <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

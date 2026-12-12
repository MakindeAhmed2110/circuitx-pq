const PENDING_KEY = 'circuitx.referral.pending';
const ACCEPTED_KEY = 'circuitx.referral.accepted';

export function readPendingReferral(): string | null {
  return localStorage.getItem(PENDING_KEY);
}

export function writePendingReferral(code: string) {
  localStorage.setItem(PENDING_KEY, code.trim());
  localStorage.setItem(ACCEPTED_KEY, '0');
}

export function markReferralAccepted(code: string) {
  localStorage.setItem(PENDING_KEY, code.trim());
  localStorage.setItem(ACCEPTED_KEY, '1');
}

export function clearPendingReferral() {
  localStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(ACCEPTED_KEY);
}

export function isReferralAccepted(): boolean {
  return localStorage.getItem(ACCEPTED_KEY) === '1';
}

export function referralPath(code: string): string {
  return `/r/${encodeURIComponent(code)}`;
}

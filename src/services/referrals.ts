import { callApi, type AccessToken } from './api';

export async function resolveReferral(code: string) {
  return callApi<{
    valid: boolean;
    code: string;
    display: string;
    inviteCount?: number;
  }>('/api/referrals/resolve', { code });
}

export async function claimReferral(accessToken: AccessToken, code: string) {
  return callApi<{
    ok: boolean;
    alreadyClaimed?: boolean;
    referredByCode?: string | null;
    inviteCount?: number;
  }>('/api/referrals/claim', { code }, accessToken);
}

export async function getMyReferral(accessToken: AccessToken) {
  return callApi<{
    inviteCode: string | null;
    walletCode: string | null;
    isCustom: boolean;
    inviteLink: string | null;
    inviteCount: number;
    referredByCode: string | null;
    recent: Array<{ code: string; at: string; invitee: string }>;
  }>('/api/referrals/me', {}, accessToken);
}

/** Set a short nickname (or empty string to restore wallet default). */
export async function setReferralCode(accessToken: AccessToken, code: string) {
  return callApi<{
    ok: boolean;
    inviteCode: string | null;
    walletCode: string | null;
    isCustom: boolean;
    inviteLink: string | null;
  }>('/api/referrals/code', { code }, accessToken);
}

import {
  authenticate,
  privy,
  requireStarknetAddress,
  requireWallet,
  type Session,
} from './privy.js';
import { HttpError, readJson, withErrors } from './http.js';
import { db, dbConfigured } from './db.js';
import { externalIdFor, privySigninFromUser, upsertAppUser, type AppUserRecord } from './users.js';

const NICKNAME_RE = /^[a-z0-9_]{3,16}$/;
const RESERVED_CODES = new Set([
  'admin',
  'circuitx',
  'referrals',
  'referral',
  'invite',
  'support',
  'help',
  'api',
  'docs',
  'trade',
  'portfolio',
  'markets',
]);

function normalizeInviteCode(raw: string): string {
  const code = raw.trim();
  if (!code) throw new HttpError(400, 'Invite code required');
  if (code.length > 128) throw new HttpError(400, 'Invite code too long');
  return code.startsWith('0x') ? code.toLowerCase() : code;
}

function normalizeNickname(raw: string): string {
  const nick = raw.trim().toLowerCase();
  if (!NICKNAME_RE.test(nick)) {
    throw new HttpError(400, 'Nickname must be 3–16 characters: a-z, 0-9, underscore');
  }
  if (RESERVED_CODES.has(nick)) throw new HttpError(400, 'That nickname is reserved');
  if (nick.startsWith('0x')) throw new HttpError(400, 'Nickname cannot look like a wallet address');
  return nick;
}

function looksLikeInviteCode(code: string): boolean {
  return (
    /^0x[0-9a-fA-F]{6,}$/.test(code) ||
    /^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(code) ||
    NICKNAME_RE.test(code.toLowerCase())
  );
}

function defaultWalletCode(user: UserRow): string | null {
  return user.trading_address || user.starknet_wallet || user.address || null;
}

function activeInviteCode(user: UserRow): string | null {
  return user.referral_code || defaultWalletCode(user);
}

type UserRow = {
  id: string;
  external_id: string;
  signin_method: string;
  email: string | null;
  address: string | null;
  privy_user_id: string | null;
  starknet_wallet: string | null;
  trading_address: string | null;
  referral_code: string | null;
  referred_by_code: string | null;
  referred_by_user_id: string | null;
  invite_count: number;
};

async function findUserByInviteCode(code: string): Promise<UserRow | null> {
  const sql = db();
  const normalized = normalizeInviteCode(code);
  const rows = await sql<UserRow[]>`
    select
      id, external_id, signin_method, email, address, privy_user_id,
      starknet_wallet, trading_address, referral_code,
      referred_by_code, referred_by_user_id, invite_count
    from public.app_users
    where lower(coalesce(referral_code, '')) = ${normalized.toLowerCase()}
       or lower(coalesce(trading_address, '')) = ${normalized.toLowerCase()}
       or lower(coalesce(starknet_wallet, '')) = ${normalized.toLowerCase()}
       or lower(coalesce(address, '')) = ${normalized.toLowerCase()}
    order by
      case when lower(coalesce(referral_code, '')) = ${normalized.toLowerCase()} then 0 else 1 end,
      last_signin_at desc
    limit 1
  `;
  return rows[0] ?? null;
}

async function findUserForSession(session: Session): Promise<UserRow | null> {
  const sql = db();
  if (session.kind === 'privy') {
    const rows = await sql<UserRow[]>`
      select *
      from public.app_users
      where privy_user_id = ${session.userId}
      order by last_signin_at desc
      limit 1
    `;
    return rows[0] ?? null;
  }
  const address = session.address;
  const rows = await sql<UserRow[]>`
    select *
    from public.app_users
    where lower(coalesce(address, '')) = ${address.toLowerCase()}
       or lower(coalesce(starknet_wallet, '')) = ${address.toLowerCase()}
       or lower(coalesce(trading_address, '')) = ${address.toLowerCase()}
    order by last_signin_at desc
    limit 1
  `;
  return rows[0] ?? null;
}

async function ensureSessionUser(session: Session): Promise<UserRow> {
  const existing = await findUserForSession(session);
  if (existing) return existing;

  let record: AppUserRecord;
  if (session.kind === 'starknet') {
    const trading = await requireWallet(session, 'ethereum');
    record = {
      externalId: externalIdFor('starknet', session.address),
      signinMethod: 'starknet',
      address: session.address,
      starknetWallet: session.address,
      tradingAddress: trading.address,
    };
  } else if (session.kind === 'solana') {
    const [starknet, trading] = await Promise.all([
      requireStarknetAddress(session),
      requireWallet(session, 'ethereum'),
    ]);
    record = {
      externalId: externalIdFor('solana', session.address),
      signinMethod: 'solana',
      address: session.address,
      starknetWallet: starknet,
      tradingAddress: trading.address,
    };
  } else {
    const privyUser = await privy().users()._get(session.userId).catch(() => null);
    const identity = privyUser
      ? privySigninFromUser(privyUser)
      : {
          externalId: `privy:${session.userId}`,
          signinMethod: 'email' as const,
          email: null,
          address: null,
          privyUserId: session.userId,
        };
    const [starknet, trading] = await Promise.all([
      requireStarknetAddress(session).catch(() => null),
      requireWallet(session, 'ethereum')
        .then((w) => w.address)
        .catch(() => null),
    ]);
    record = { ...identity, starknetWallet: starknet, tradingAddress: trading };
  }

  await upsertAppUser(record);
  const created = await findUserForSession(session);
  if (!created) throw new HttpError(500, 'Failed to create user profile');
  return created;
}

function truncateCode(code: string): string {
  if (code.length <= 10) return code;
  return `${code.slice(0, 4)}…${code.slice(-3)}`;
}

/** POST /api/referrals/resolve { code } — public preview for invite landing. */
export const handleReferralResolve = withErrors(async (request) => {
  if (!dbConfigured()) throw new HttpError(503, 'Database not configured');

  const body = (await readJson(request).catch(() => ({}))) as Record<string, unknown>;
  const fromQuery = new URL(request.url).searchParams.get('code') ?? '';
  const code = typeof body.code === 'string' ? body.code : fromQuery;
  const normalized = normalizeInviteCode(code);
  if (!looksLikeInviteCode(normalized)) {
    return { valid: false, code: normalized, display: truncateCode(normalized) };
  }

  const inviter = await findUserByInviteCode(normalized);
  const displayCode = inviter ? activeInviteCode(inviter) ?? normalized : normalized;
  return {
    valid: Boolean(inviter),
    code: displayCode,
    display: truncateCode(displayCode),
    inviteCount: inviter?.invite_count ?? 0,
  };
});

/** POST /api/referrals/claim { code } — attach invitee to inviter once. */
export const handleReferralClaim = withErrors(async (request) => {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  if (!dbConfigured()) throw new HttpError(503, 'Database not configured');

  const session = await authenticate(request);
  const body = (await readJson(request).catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.code !== 'string') throw new HttpError(400, 'code required');
  const code = normalizeInviteCode(body.code);

  const invitee = await ensureSessionUser(session);
  if (invitee.referred_by_user_id) {
    return {
      ok: true,
      alreadyClaimed: true,
      referredByCode: invitee.referred_by_code,
      inviteCount: invitee.invite_count,
    };
  }

  const inviter = await findUserByInviteCode(code);
  if (!inviter) throw new HttpError(404, 'Invite code not found — ask your friend to connect once first');
  if (inviter.id === invitee.id) throw new HttpError(400, 'You cannot use your own invite link');

  // Also block if invite code matches any of invitee's own wallets.
  const own = [invitee.trading_address, invitee.starknet_wallet, invitee.address]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  if (own.includes(code.toLowerCase())) {
    throw new HttpError(400, 'You cannot use your own invite link');
  }

  const sql = db();
  await sql.begin(async (tx) => {
    await tx`
      update public.app_users
      set
        referred_by_code = ${code},
        referred_by_user_id = ${inviter.id},
        updated_at = now()
      where id = ${invitee.id}
        and referred_by_user_id is null
    `;
    await tx`
      insert into public.referrals (inviter_id, invitee_id, invite_code)
      values (${inviter.id}, ${invitee.id}, ${code})
      on conflict (invitee_id) do nothing
    `;
    await tx`
      update public.app_users
      set invite_count = (
        select count(*)::int from public.referrals where inviter_id = ${inviter.id}
      ),
      updated_at = now()
      where id = ${inviter.id}
    `;
  });

  const refreshed = await findUserForSession(session);
  return {
    ok: true,
    alreadyClaimed: false,
    referredByCode: code,
    inviteCount: refreshed?.invite_count ?? 0,
  };
});

/** POST /api/referrals/me — invite link stats for portfolio. */
export const handleReferralMe = withErrors(async (request) => {
  if (!dbConfigured()) throw new HttpError(503, 'Database not configured');

  const session = await authenticate(request);
  const user = await ensureSessionUser(session);

  const walletCode = defaultWalletCode(user);
  const inviteCode = activeInviteCode(user);
  const isCustom = Boolean(user.referral_code);

  const sql = db();
  const recent = await sql<{ invite_code: string; created_at: string; invitee_external_id: string }[]>`
    select r.invite_code, r.created_at, u.external_id as invitee_external_id
    from public.referrals r
    join public.app_users u on u.id = r.invitee_id
    where r.inviter_id = ${user.id}
    order by r.created_at desc
    limit 20
  `;

  return {
    inviteCode,
    walletCode,
    isCustom,
    inviteLink: inviteCode ? `https://circuitx.trade/r/${inviteCode}` : null,
    inviteCount: user.invite_count,
    referredByCode: user.referred_by_code,
    recent: recent.map((row) => ({
      code: row.invite_code,
      at: row.created_at,
      invitee: row.invitee_external_id,
    })),
  };
});

/** POST /api/referrals/code { code } — set or clear custom invite nickname. */
export const handleReferralSetCode = withErrors(async (request) => {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  if (!dbConfigured()) throw new HttpError(503, 'Database not configured');

  const session = await authenticate(request);
  const user = await ensureSessionUser(session);
  const body = (await readJson(request).catch(() => ({}))) as Record<string, unknown>;

  const raw = typeof body.code === 'string' ? body.code.trim() : '';
  const sql = db();

  // Empty string clears nickname and restores wallet default.
  if (!raw) {
    await sql`
      update public.app_users
      set referral_code = null, updated_at = now()
      where id = ${user.id}
    `;
    const walletCode = defaultWalletCode(user);
    return {
      ok: true,
      inviteCode: walletCode,
      walletCode,
      isCustom: false,
      inviteLink: walletCode ? `https://circuitx.trade/r/${walletCode}` : null,
    };
  }

  const nick = normalizeNickname(raw);
  try {
    await sql`
      update public.app_users
      set referral_code = ${nick}, updated_at = now()
      where id = ${user.id}
    `;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/unique|duplicate/i.test(message)) {
      throw new HttpError(409, 'That nickname is already taken');
    }
    throw error;
  }

  return {
    ok: true,
    inviteCode: nick,
    walletCode: defaultWalletCode(user),
    isCustom: true,
    inviteLink: `https://circuitx.trade/r/${nick}`,
  };
});

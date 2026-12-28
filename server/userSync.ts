import { authenticate, findWallet, privy, requireStarknetAddress, requireWallet, type Session } from './privy.js';
import { HttpError, withErrors } from './http.js';
import { dbConfigured } from './db.js';
import { externalIdFor, privySigninFromUser, upsertAppUser, type AppUserRecord } from './users.js';

/**
 * Identity and wallet addresses come only from the authenticated session.
 * The stored trading address decides which wallet the server signs with,
 * so client-supplied values must never be written here.
 */
async function recordFromSession(session: Session): Promise<AppUserRecord> {
  if (session.kind === 'starknet') {
    const trading = await requireWallet(session, 'ethereum');
    return {
      externalId: externalIdFor('starknet', session.address),
      signinMethod: 'starknet',
      address: session.address,
      email: null,
      starknetWallet: session.address,
      tradingAddress: trading.address,
    };
  }

  if (session.kind === 'solana') {
    const [starknet, trading] = await Promise.all([
      requireStarknetAddress(session),
      requireWallet(session, 'ethereum'),
    ]);
    return {
      externalId: externalIdFor('solana', session.address),
      signinMethod: 'solana',
      address: session.address,
      email: null,
      starknetWallet: starknet,
      tradingAddress: trading.address,
    };
  }

  const privyUser = await privy()
    .users()
    ._get(session.userId)
    .catch(() => {
      throw new HttpError(503, 'Could not load your account, please try again');
    });
  const identity = privySigninFromUser(privyUser);

  const [starknet, trading] = await Promise.all([
    findWallet(session.userId, 'starknet').catch(() => undefined),
    findWallet(session.userId, 'ethereum').catch(() => undefined),
  ]);

  return {
    ...identity,
    privyUserId: session.userId,
    starknetWallet: starknet?.address ?? null,
    tradingAddress: trading?.address ?? null,
  };
}

/** POST /api/users/sync — persist user after connect / signer grant / login. */
export const handleUserSync = withErrors(async (request) => {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  const session = await authenticate(request);

  if (!dbConfigured()) {
    return { ok: false, skipped: true, reason: 'database not configured' };
  }

  const record = await recordFromSession(session);
  await upsertAppUser(record);
  return {
    ok: true,
    user: {
      externalId: record.externalId,
      signinMethod: record.signinMethod,
      email: record.email ?? null,
      address: record.address ?? null,
    },
  };
});

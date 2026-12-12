import { authenticate, privy, requireStarknetAddress, requireWallet, type Session } from './privy.js';
import { HttpError, readJson, withErrors } from './http.js';
import { dbConfigured } from './db.js';
import {
  externalIdFor,
  normalizeEmail,
  privySigninFromUser,
  upsertAppUser,
  SIGNIN_METHODS,
  type AppUserRecord,
  type SigninMethod,
} from './users.js';

function parseSigninMethod(value: unknown): SigninMethod | null {
  return typeof value === 'string' && SIGNIN_METHODS.has(value as SigninMethod) ? (value as SigninMethod) : null;
}

async function recordFromSession(
  session: Session,
  hints: {
    signinMethod?: SigninMethod | null;
    email?: string | null;
    address?: string | null;
    starknetWallet?: string | null;
    tradingAddress?: string | null;
  },
): Promise<AppUserRecord> {
  if (session.kind === 'starknet') {
    const trading = hints.tradingAddress ?? (await requireWallet(session, 'ethereum')).address;
    return {
      externalId: externalIdFor('starknet', session.address),
      signinMethod: 'starknet',
      address: session.address,
      email: hints.email ?? null,
      starknetWallet: hints.starknetWallet ?? session.address,
      tradingAddress: trading,
    };
  }

  if (session.kind === 'solana') {
    const [starknet, trading] = await Promise.all([
      hints.starknetWallet ? Promise.resolve(hints.starknetWallet) : requireStarknetAddress(session),
      hints.tradingAddress
        ? Promise.resolve(hints.tradingAddress)
        : requireWallet(session, 'ethereum').then((wallet) => wallet.address),
    ]);
    return {
      externalId: externalIdFor('solana', session.address),
      signinMethod: 'solana',
      address: session.address,
      email: hints.email ?? null,
      starknetWallet: starknet,
      tradingAddress: trading,
    };
  }

  const privyUser = await privy().users()._get(session.userId).catch(() => null);
  const identity = privyUser
    ? privySigninFromUser(privyUser)
    : {
        externalId: `privy:${session.userId}`,
        signinMethod: 'email' as const,
        email: null as string | null,
        address: null as string | null,
        privyUserId: session.userId,
      };

  const method = hints.signinMethod ?? identity.signinMethod;
  const email = hints.email ?? identity.email ?? null;
  const address = hints.address ?? identity.address ?? null;

  let externalId = identity.externalId;
  if (method === 'email' && email) externalId = externalIdFor('email', email);
  else if (method !== 'email' && address) externalId = externalIdFor(method, address);

  const [starknetWallet, tradingAddress] = await Promise.all([
    hints.starknetWallet
      ? Promise.resolve(hints.starknetWallet)
      : requireStarknetAddress(session).catch(() => null),
    hints.tradingAddress
      ? Promise.resolve(hints.tradingAddress)
      : requireWallet(session, 'ethereum')
          .then((wallet) => wallet.address)
          .catch(() => null),
  ]);

  return {
    externalId,
    signinMethod: method,
    email,
    address,
    privyUserId: session.userId,
    starknetWallet,
    tradingAddress,
  };
}

/** POST /api/users/sync — persist user after connect / signer grant / login. */
export const handleUserSync = withErrors(async (request) => {
  if (request.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  const session = await authenticate(request);
  const body = (await readJson(request).catch(() => ({}))) as Record<string, unknown>;

  const record = await recordFromSession(session, {
    signinMethod: parseSigninMethod(body.signinMethod),
    email: typeof body.email === 'string' ? normalizeEmail(body.email) : null,
    address: typeof body.address === 'string' ? body.address : null,
    starknetWallet: typeof body.starknetWallet === 'string' ? body.starknetWallet : null,
    tradingAddress: typeof body.tradingAddress === 'string' ? body.tradingAddress : null,
  });

  if (!dbConfigured()) {
    return { ok: false, skipped: true, reason: 'database not configured' };
  }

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

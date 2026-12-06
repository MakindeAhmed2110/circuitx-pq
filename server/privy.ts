import { PrivyClient, type Wallet } from '@privy-io/node';
import { HttpError, readJson, withErrors } from './http.js';

const FELT_HEX = /^0x[0-9a-fA-F]{1,64}$/;

type ChainType = 'starknet' | 'ethereum';

let client: PrivyClient | undefined;

export function privy(): PrivyClient {
  if (!client) {
    const appId = process.env.PRIVY_APP_ID;
    const appSecret = process.env.PRIVY_APP_SECRET;
    if (!appId || !appSecret) throw new HttpError(500, 'Privy is not configured on the server');
    client = new PrivyClient({ appId, appSecret });
  }
  return client;
}

/**
 * The app's authorization key, added as a signer on every user wallet. Privy-auth apps cannot
 * exchange user tokens for wallet access server-side, so the server signs with this key instead.
 */
function appSigner(): { signerId: string; privateKey: string } {
  const signerId = process.env.PRIVY_SIGNER_ID;
  const privateKey = process.env.PRIVY_AUTHORIZATION_KEY?.replace(/^wallet-auth:/, '');
  if (!signerId || !privateKey) {
    throw new HttpError(500, 'Set PRIVY_SIGNER_ID and PRIVY_AUTHORIZATION_KEY from Privy dashboard → Authorization keys');
  }
  return { signerId, privateKey };
}

export function walletAuthorization() {
  return { authorization_private_keys: [appSigner().privateKey] };
}

function hasAppSigner(wallet: Wallet): boolean {
  const { signerId } = appSigner();
  return wallet.additional_signers.some((signer) => signer.signer_id === signerId);
}

export interface Session {
  userId: string;
}

function peekToken(token: string): Record<string, unknown> {
  try {
    const [headerB64, payloadB64] = token.split('.');
    const decode = (part: string) =>
      JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    const header = decode(headerB64);
    const payload = decode(payloadB64);
    return {
      parts: token.split('.').length,
      alg: header.alg,
      typ: header.typ,
      kid: header.kid,
      aud: payload.aud,
      iss: payload.iss,
      exp: payload.exp,
      iat: payload.iat,
      subPrefix: typeof payload.sub === 'string' ? payload.sub.slice(0, 18) : payload.sub,
      expectedAud: process.env.PRIVY_APP_ID,
      audMatch: payload.aud === process.env.PRIVY_APP_ID,
      expired: typeof payload.exp === 'number' ? payload.exp * 1000 < Date.now() : null,
    };
  } catch (error) {
    return { parseError: error instanceof Error ? error.message : String(error), tokenLen: token.length };
  }
}

export async function authenticate(request: Request): Promise<Session> {
  const rawAuth = request.headers.get('authorization');
  const token = rawAuth?.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Missing access token');
  try {
    const claims = await privy().utils().auth().verifyAccessToken(token);
    return { userId: claims.user_id };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // Re-verify with jose so we keep the real failure mode (SDK swallows it).
    let joseDetail: string | undefined;
    try {
      const { createRemoteJWKSet, jwtVerify } = await import('jose');
      const appId = process.env.PRIVY_APP_ID!;
      const JWKS = createRemoteJWKSet(new URL(`https://api.privy.io/v1/apps/${appId}/jwks.json`));
      await jwtVerify(token, JWKS, { audience: appId, issuer: 'privy.io', algorithms: ['ES256'] });
    } catch (joseError) {
      joseDetail =
        joseError instanceof Error
          ? `${(joseError as { code?: string }).code ?? joseError.name}: ${joseError.message}`
          : String(joseError);
    }
    console.error('Privy access token rejected:', detail, {
      joseDetail,
      authHeaderLen: rawAuth?.length,
      tokenLen: token.length,
      tokenDots: token.split('.').length,
      ...peekToken(token),
    });
    throw new HttpError(401, detail || 'Invalid access token');
  }
}

export async function findWallet(userId: string, chainType: ChainType): Promise<Wallet | undefined> {
  for await (const wallet of privy().wallets().list({ user_id: userId, chain_type: chainType })) {
    return wallet;
  }
  return undefined;
}

export async function getOrCreateWallet(userId: string, chainType: ChainType): Promise<Wallet> {
  const existing = await findWallet(userId, chainType);
  if (existing) return existing;
  return privy()
    .wallets()
    .create({
      chain_type: chainType,
      owner: { user_id: userId },
      additional_signers: [{ signer_id: appSigner().signerId }],
      // Concurrent first logins must not mint two wallets for the same user.
      idempotency_key: `perpl-${chainType}-${userId}`,
    });
}

/** Returns the user's wallet, refusing until the user has granted the app signer on it. */
export async function requireWallet(userId: string, chainType: ChainType): Promise<Wallet> {
  const wallet = await findWallet(userId, chainType);
  if (!wallet) throw new HttpError(409, `No ${chainType} wallet for this user yet`);
  if (!hasAppSigner(wallet)) throw new HttpError(409, 'Wallet access not granted yet, please reconnect');
  return wallet;
}

function toStarknetResponse(wallet: Wallet) {
  if (!wallet.public_key) throw new HttpError(502, 'Privy wallet has no public key');
  return { id: wallet.id, address: wallet.address, publicKey: wallet.public_key };
}

export const handleWallet = withErrors(async (request) => {
  const { userId } = await authenticate(request);
  const [starknet, ethereum] = await Promise.all([
    getOrCreateWallet(userId, 'starknet'),
    getOrCreateWallet(userId, 'ethereum'),
  ]);
  return {
    wallet: toStarknetResponse(starknet),
    trading: { id: ethereum.id, address: ethereum.address },
    signerId: appSigner().signerId,
    // Wallets created before the app signer existed need the user to add it once.
    needsSigner: [starknet, ethereum].filter((wallet) => !hasAppSigner(wallet)).map((wallet) => wallet.id),
  };
});

export const handleSign = withErrors(async (request) => {
  const { userId } = await authenticate(request);
  const { walletId, hash } = await readJson(request);
  if (typeof hash !== 'string' || !FELT_HEX.test(hash)) throw new HttpError(400, 'hash must be a 0x-prefixed felt');

  const wallet = await requireWallet(userId, 'starknet');
  if (wallet.id !== walletId) throw new HttpError(403, 'Wallet does not belong to this user');

  const { signature } = await privy()
    .wallets()
    .rawSign(wallet.id, { params: { hash }, authorization_context: walletAuthorization() });
  return { signature };
});

export const handleExport = withErrors(async (request) => {
  const { userId } = await authenticate(request);
  const wallet = await requireWallet(userId, 'starknet');
  const { private_key } = await privy()
    .wallets()
    .exportPrivateKey(wallet.id, { authorization_context: walletAuthorization() });
  return { address: wallet.address, privateKey: private_key };
});

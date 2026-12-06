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

export async function authenticate(request: Request): Promise<Session> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Missing access token');
  try {
    const claims = await privy().utils().auth().verifyAccessToken(token);
    return { userId: claims.user_id };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('Privy access token rejected:', detail);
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

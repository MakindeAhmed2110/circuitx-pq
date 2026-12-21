import { createHash } from 'node:crypto';
import { PrivyClient, type Wallet } from '@privy-io/node';
import { HttpError, readJson, withErrors } from './http.js';
import {
  verifySolanaSession,
  verifyStarknetSession,
  type SolanaSession,
  type StarknetSession,
} from './session.js';
import { externalIdFor, findAppUserWallets, privySigninFromUser, upsertAppUser } from './users.js';

const FELT_HEX = /^0x[0-9a-fA-F]{1,64}$/;

type ChainType = 'starknet' | 'ethereum';

export type Session =
  | { kind: 'privy'; userId: string }
  | (StarknetSession & { kind: 'starknet' })
  | (SolanaSession & { kind: 'solana' });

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

export function appSignerId(): string {
  return appSigner().signerId;
}

export function walletAuthorization() {
  return { authorization_private_keys: [appSigner().privateKey] };
}

export function hasAppSignerOn(wallet: Wallet): boolean {
  const { signerId } = appSigner();
  return wallet.additional_signers.some((signer) => signer.signer_id === signerId);
}

export async function authenticate(request: Request): Promise<Session> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Missing access token');

  const sn = verifyStarknetSession(token);
  if (sn) return sn;
  const sol = verifySolanaSession(token);
  if (sol) return sol;

  try {
    const claims = await privy().utils().auth().verifyAccessToken(token);
    return { kind: 'privy', userId: claims.user_id };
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

/**
 * Trading / Starknet wallets for external Starknet-wallet logins.
 * Owned by the app authorization key (no Privy end-user).
 *
 * Privy idempotency keys only dedupe wallet creation for 24 hours, so a bare
 * `create` on every login mints a fresh empty wallet a day later and orphans
 * the previous one's funds. Resolve the stored wallet first (DB address ->
 * Privy lookup), then by a permanent external_id, and only create as a last
 * resort (idempotency key still guards concurrent first logins).
 */
async function findWalletByAddress(address: string, chainType: ChainType): Promise<Wallet | undefined> {
  for await (const wallet of privy().wallets().list({ address, chain_type: chainType })) {
    return wallet;
  }
  return undefined;
}

/** Compact, URL-safe, write-once Privy external_id for a login wallet (max 64 chars). */
function loginWalletExternalId(prefix: 'sn' | 'sol', chainType: ChainType, identity: string): string {
  const digest = createHash('sha256').update(identity.toLowerCase()).digest('hex').slice(0, 32);
  return `cx-${prefix}-${chainType}-${digest}`;
}

async function findLoginWallet(
  externalId: string,
  chainType: ChainType,
  storedAddress: string | null | undefined,
): Promise<Wallet | undefined> {
  try {
    if (storedAddress) {
      const wallet = await findWalletByAddress(storedAddress, chainType);
      if (wallet) return wallet;
      console.error(`Stored ${chainType} wallet ${storedAddress} not found in Privy; falling back to external_id lookup`);
    }
    for await (const wallet of privy().wallets().list({ external_id: externalId, chain_type: chainType })) {
      return wallet;
    }
  } catch (error) {
    console.error('Login wallet lookup failed, falling back to create:', error instanceof Error ? error.message : error);
  }
  return undefined;
}

export async function getOrCreateStarknetLoginWallet(
  starknetAddress: string,
  chainType: ChainType,
): Promise<Wallet> {
  const externalId = loginWalletExternalId('sn', chainType, starknetAddress);
  const stored = await findAppUserWallets(externalIdFor('starknet', starknetAddress));
  const existing = await findLoginWallet(externalId, chainType, stored?.tradingAddress);
  if (existing) return existing;
  return privy()
    .wallets()
    .create({
      chain_type: chainType,
      additional_signers: [{ signer_id: appSigner().signerId }],
      external_id: externalId,
      idempotency_key: `circuitx-${chainType}-sn-${starknetAddress.toLowerCase()}`,
    });
}

/** App-owned wallets pegged to a Solana pubkey (funds Starknet + HL trading EVM). */
export async function getOrCreateSolanaLoginWallet(solanaAddress: string, chainType: ChainType): Promise<Wallet> {
  const externalId = loginWalletExternalId('sol', chainType, solanaAddress);
  const stored = await findAppUserWallets(externalIdFor('solana', solanaAddress));
  const storedAddress = chainType === 'ethereum' ? stored?.tradingAddress : stored?.starknetWallet;
  const existing = await findLoginWallet(externalId, chainType, storedAddress);
  if (existing) return existing;
  return privy()
    .wallets()
    .create({
      chain_type: chainType,
      additional_signers: [{ signer_id: appSigner().signerId }],
      external_id: externalId,
      idempotency_key: `circuitx-${chainType}-sol-${solanaAddress}`,
    });
}

/** Returns the user's wallet, refusing until the user has granted the app signer on it. */
export async function requireWallet(session: Session, chainType: ChainType): Promise<Wallet> {
  if (session.kind === 'starknet') {
    if (chainType === 'starknet') {
      throw new HttpError(400, 'Starknet wallet login uses the connected extension wallet, not a server key');
    }
    return getOrCreateStarknetLoginWallet(session.address, 'ethereum');
  }
  if (session.kind === 'solana') {
    return getOrCreateSolanaLoginWallet(session.address, chainType);
  }
  const wallet = await findWallet(session.userId, chainType);
  if (!wallet) throw new HttpError(409, `No ${chainType} wallet for this user yet`);
  if (!hasAppSignerOn(wallet)) throw new HttpError(409, 'Wallet access not granted yet, please reconnect');
  return wallet;
}

/** Starknet funds address for bridge routes (connected wallet or Privy-managed). */
export async function requireStarknetAddress(session: Session): Promise<string> {
  if (session.kind === 'starknet') return session.address;
  return (await requireWallet(session, 'starknet')).address;
}

export function toStarknetWalletResponse(wallet: Wallet) {
  if (!wallet.public_key) throw new HttpError(502, 'Privy wallet has no public key');
  return { id: wallet.id, address: wallet.address, publicKey: wallet.public_key };
}

export const handleWallet = withErrors(async (request) => {
  const session = await authenticate(request);
  if (session.kind === 'starknet') {
    // External Starknet login: funds stay on the connected wallet; only trading is app-managed.
    const ethereum = await getOrCreateStarknetLoginWallet(session.address, 'ethereum');
    await upsertAppUser({
      externalId: externalIdFor('starknet', session.address),
      signinMethod: 'starknet',
      address: session.address,
      starknetWallet: session.address,
      tradingAddress: ethereum.address,
    });
    return {
      trading: { id: ethereum.id, address: ethereum.address },
      signerId: appSigner().signerId,
      needsSigner: [] as string[],
      loginMethod: 'starknet' as const,
      loginAddress: session.address,
    };
  }

  if (session.kind === 'solana') {
    const [starknet, ethereum] = await Promise.all([
      getOrCreateSolanaLoginWallet(session.address, 'starknet'),
      getOrCreateSolanaLoginWallet(session.address, 'ethereum'),
    ]);
    await upsertAppUser({
      externalId: externalIdFor('solana', session.address),
      signinMethod: 'solana',
      address: session.address,
      starknetWallet: starknet.address,
      tradingAddress: ethereum.address,
    });
    return {
      wallet: toStarknetWalletResponse(starknet),
      trading: { id: ethereum.id, address: ethereum.address },
      signerId: appSigner().signerId,
      needsSigner: [] as string[],
      loginMethod: 'solana' as const,
      loginAddress: session.address,
    };
  }

  const { userId } = session;
  const [starknet, ethereum, privyUser] = await Promise.all([
    getOrCreateWallet(userId, 'starknet'),
    getOrCreateWallet(userId, 'ethereum'),
    privy().users()._get(userId).catch(() => null),
  ]);

  const identity = privyUser
    ? privySigninFromUser(privyUser)
    : {
        externalId: `privy:${userId}`,
        signinMethod: 'email' as const,
        email: null,
        address: null,
        privyUserId: userId,
      };

  await upsertAppUser({
    ...identity,
    starknetWallet: starknet.address,
    tradingAddress: ethereum.address,
  });

  return {
    wallet: toStarknetWalletResponse(starknet),
    trading: { id: ethereum.id, address: ethereum.address },
    signerId: appSigner().signerId,
    // Wallets created before the app signer existed need the user to add it once.
    needsSigner: [starknet, ethereum].filter((wallet) => !hasAppSignerOn(wallet)).map((wallet) => wallet.id),
    loginMethod: 'privy' as const,
  };
});

export const handleSign = withErrors(async (request) => {
  const session = await authenticate(request);
  const { walletId, hash } = await readJson(request);
  if (typeof hash !== 'string' || !FELT_HEX.test(hash)) throw new HttpError(400, 'hash must be a 0x-prefixed felt');

  const wallet = await requireWallet(session, 'starknet');
  if (wallet.id !== walletId) throw new HttpError(403, 'Wallet does not belong to this user');

  const { signature } = await privy()
    .wallets()
    .rawSign(wallet.id, { params: { hash }, authorization_context: walletAuthorization() });

  return { signature };
});

export const handleExport = withErrors(async (request) => {
  const session = await authenticate(request);
  // External Starknet login uses the connected extension — do not export app trading keys.
  if (session.kind === 'starknet') {
    throw new HttpError(403, 'Private key export is unavailable for Starknet wallet login');
  }
  const wallet = await requireWallet(session, 'starknet');
  const { private_key } = await privy()
    .wallets()
    .exportPrivateKey(wallet.id, { authorization_context: walletAuthorization() });
  return { address: wallet.address, privateKey: private_key };
});

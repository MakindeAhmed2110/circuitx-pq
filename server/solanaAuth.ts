import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { HttpError, readJson, withErrors } from './http.js';
import { getOrCreateSolanaLoginWallet } from './privy.js';
import {
  consumeSolanaLoginNonce,
  issueSolanaLoginNonce,
  issueSolanaSession,
  normalizeSolanaAddress,
} from './session.js';
import { externalIdFor, upsertAppUser } from './users.js';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const STATEMENT = 'Sign in to CircuitX';

function buildPlainMessage(address: string, nonce: string, issuedAt: string): string {
  // Single-line printable ASCII — Phantom rejects multi-line / fancy punctuation in some paths.
  return `Sign in to CircuitX. Address ${address}. Nonce ${nonce}. Issued at ${issuedAt}.`;
}

function buildSiwsMessage(params: {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  nonce: string;
  issuedAt: string;
}): string {
  const header = `${params.domain} wants you to sign in with your Solana account:`;
  return [
    header,
    params.address,
    '',
    params.statement,
    '',
    `URI: ${params.uri}`,
    'Version: 1',
    'Chain ID: mainnet',
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAt}`,
  ].join('\n');
}

function decodeBase58(value: string): Buffer {
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  if (!value || /[^1-9A-HJ-NP-Za-km-z]/.test(value)) throw new HttpError(400, 'Invalid base58 value');
  const bytes: number[] = [0];
  for (const char of value) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) throw new HttpError(400, 'Invalid base58 value');
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i]! * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const char of value) {
    if (char !== '1') break;
    bytes.push(0);
  }
  return Buffer.from(bytes.reverse());
}

function decodeBytes(value: unknown, label: string): Buffer {
  if (typeof value === 'string') {
    if (/^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0) return Buffer.from(value, 'hex');
    try {
      return decodeBase58(value);
    } catch {
      return Buffer.from(value, 'utf8');
    }
  }
  if (Array.isArray(value)) return Buffer.from(value as number[]);
  if (value && typeof value === 'object' && 'data' in value && Array.isArray((value as { data: unknown }).data)) {
    return Buffer.from((value as { data: number[] }).data);
  }
  throw new HttpError(400, `Invalid ${label}`);
}

function verifyEd25519(address: string, message: Buffer, signature: Buffer) {
  const pubkey = decodeBase58(address);
  if (pubkey.length !== 32) throw new HttpError(400, 'Invalid Solana public key');
  if (signature.length !== 64) throw new HttpError(400, 'Invalid Solana signature length');
  const key = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, pubkey]),
    format: 'der',
    type: 'spki',
  });
  const ok = cryptoVerify(null, message, key, signature);
  if (!ok) throw new HttpError(401, 'Solana signature verification failed');
}

export const handleSolanaNonce = withErrors(async (request) => {
  const body = await readJson(request);
  const { address } = body;
  if (typeof address !== 'string') throw new HttpError(400, 'address required');
  const normalized = normalizeSolanaAddress(address);
  const challenge = issueSolanaLoginNonce(normalized);
  const issuedAt = new Date().toISOString();
  const domain =
    typeof body.domain === 'string' && body.domain.length > 0 && body.domain.length < 200
      ? body.domain
      : 'circuitx.xyz';
  const uri =
    typeof body.uri === 'string' && /^https?:\/\//.test(body.uri) && body.uri.length < 300
      ? body.uri
      : `https://${domain}`;

  return {
    address: normalized,
    nonce: challenge.nonce,
    issuedAt,
    exp: challenge.exp,
    ticket: challenge.ticket,
    domain,
    uri,
    statement: STATEMENT,
    message: buildPlainMessage(normalized, challenge.nonce, issuedAt),
    siwsMessage: buildSiwsMessage({
      domain,
      address: normalized,
      statement: STATEMENT,
      uri,
      nonce: challenge.nonce,
      issuedAt,
    }),
  };
});

export const handleSolanaLogin = withErrors(async (request) => {
  const body = await readJson(request);
  const { address, nonce, issuedAt, signature, signedMessage, exp, ticket } = body;
  if (typeof address !== 'string' || typeof nonce !== 'string' || typeof issuedAt !== 'string') {
    throw new HttpError(400, 'address, nonce, and issuedAt required');
  }
  const normalized = normalizeSolanaAddress(address);
  consumeSolanaLoginNonce(nonce, normalized, Number(exp), typeof ticket === 'string' ? ticket : '');

  const sig =
    typeof signature === 'string' && !/^[0-9a-fA-F]+$/.test(signature)
      ? decodeBase58(signature)
      : decodeBytes(signature, 'signature');

  let messageBytes: Buffer;
  if (Array.isArray(signedMessage)) {
    messageBytes = Buffer.from(signedMessage as number[]);
  } else if (typeof signedMessage === 'string') {
    messageBytes = Buffer.from(signedMessage, 'utf8');
  } else {
    messageBytes = Buffer.from(buildPlainMessage(normalized, nonce, issuedAt), 'utf8');
  }

  verifyEd25519(normalized, messageBytes, sig);

  const messageText = messageBytes.toString('utf8');
  if (!messageText.includes(nonce)) {
    throw new HttpError(401, 'Signed message does not include the login nonce');
  }
  if (!messageText.includes(normalized) && !messageText.toLowerCase().includes(normalized.toLowerCase())) {
    // SIWS always embeds the address on its own line; plain message embeds it too.
    throw new HttpError(401, 'Signed message does not include the Solana address');
  }

  const [starknet, ethereum] = await Promise.all([
    getOrCreateSolanaLoginWallet(normalized, 'starknet'),
    getOrCreateSolanaLoginWallet(normalized, 'ethereum'),
  ]);

  await upsertAppUser({
    externalId: externalIdFor('solana', normalized),
    signinMethod: 'solana',
    address: normalized,
    starknetWallet: starknet.address,
    tradingAddress: ethereum.address,
  });

  return {
    sessionToken: issueSolanaSession(normalized),
    loginAddress: normalized,
    wallet: {
      id: starknet.id,
      address: starknet.address,
      publicKey: starknet.public_key,
    },
    trading: { id: ethereum.id, address: ethereum.address as `0x${string}` },
  };
});

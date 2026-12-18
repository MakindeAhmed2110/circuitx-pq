import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';

const SN_PREFIX = 'sn1.';
const SOL_PREFIX = 'sol1.';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export type AuthKind = 'privy' | 'starknet' | 'solana';

export interface StarknetSession {
  kind: 'starknet';
  /** Canonical 0x-prefixed felt address */
  address: string;
  /** Synthetic id used as Privy idempotency namespace */
  userId: string;
}

export interface SolanaSession {
  kind: 'solana';
  /** Base58 Solana pubkey */
  address: string;
  /** Synthetic id used as Privy idempotency namespace */
  userId: string;
}

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.PRIVY_APP_SECRET;
  if (!secret) throw new HttpError(500, 'SESSION_SECRET (or PRIVY_APP_SECRET) is not configured');
  return secret;
}

/** Normalize a Starknet address to lowercase 0x + hex without leading zeros stripped inconsistently. */
export function normalizeStarknetAddress(address: string): string {
  if (!/^0x[0-9a-fA-F]+$/.test(address)) throw new HttpError(400, 'Invalid Starknet address');
  return `0x${BigInt(address).toString(16)}`;
}

export function starknetUserId(address: string): string {
  return `sn:${normalizeStarknetAddress(address)}`;
}

export function normalizeSolanaAddress(address: string): string {
  const trimmed = address.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) throw new HttpError(400, 'Invalid Solana address');
  return trimmed;
}

export function solanaUserId(address: string): string {
  return `sol:${normalizeSolanaAddress(address)}`;
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function fromB64url(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

export function issueStarknetSession(address: string): string {
  const normalized = normalizeStarknetAddress(address);
  const payload = {
    sub: normalized,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    nonce: randomBytes(8).toString('hex'),
  };
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = createHmac('sha256', sessionSecret()).update(body).digest();
  return `${SN_PREFIX}${body}.${b64url(sig)}`;
}

export function verifyStarknetSession(token: string): StarknetSession | null {
  if (!token.startsWith(SN_PREFIX)) return null;
  const raw = token.slice(SN_PREFIX.length);
  const [body, sig] = raw.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', sessionSecret()).update(body).digest();
  const actual = fromB64url(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(fromB64url(body).toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    const address = normalizeStarknetAddress(payload.sub);
    return { kind: 'starknet', address, userId: starknetUserId(address) };
  } catch {
    return null;
  }
}

export function issueSolanaSession(address: string): string {
  const normalized = normalizeSolanaAddress(address);
  const payload = {
    sub: normalized,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
    nonce: randomBytes(8).toString('hex'),
  };
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = createHmac('sha256', sessionSecret()).update(body).digest();
  return `${SOL_PREFIX}${body}.${b64url(sig)}`;
}

export function verifySolanaSession(token: string): SolanaSession | null {
  if (!token.startsWith(SOL_PREFIX)) return null;
  const raw = token.slice(SOL_PREFIX.length);
  const [body, sig] = raw.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', sessionSecret()).update(body).digest();
  const actual = fromB64url(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(fromB64url(body).toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    const address = normalizeSolanaAddress(payload.sub);
    return { kind: 'solana', address, userId: solanaUserId(address) };
  } catch {
    return null;
  }
}

/** Login challenges are HMAC tickets so nonce → login works across serverless instances. */
const LOGIN_TTL_MS = 5 * 60_000;

export interface LoginChallenge {
  nonce: string;
  exp: number;
  ticket: string;
}

function loginTicket(kind: 'sn' | 'sol', address: string, nonce: string, exp: number): string {
  return createHmac('sha256', sessionSecret())
    .update(`${kind}\n${address}\n${nonce}\n${exp}`)
    .digest('base64url');
}

function assertLoginTicket(
  kind: 'sn' | 'sol',
  address: string,
  nonce: string,
  exp: number,
  ticket: string,
): void {
  if (!Number.isFinite(exp) || Date.now() > exp) {
    throw new HttpError(401, 'Login nonce expired, try again');
  }
  const expected = loginTicket(kind, address, nonce, exp);
  const left = Buffer.from(expected);
  const right = Buffer.from(ticket);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new HttpError(401, 'Login nonce expired, try again');
  }
}

export function issueLoginNonce(address: string): LoginChallenge {
  const normalized = normalizeStarknetAddress(address);
  // Must be a felt number (0x…), not a 32-char ASCII shortstring — wallets reject those as "too long".
  const nonce = `0x${randomBytes(15).toString('hex')}`;
  const exp = Date.now() + LOGIN_TTL_MS;
  return { nonce, exp, ticket: loginTicket('sn', normalized, nonce, exp) };
}

export function consumeLoginNonce(nonce: string, address: string, exp: number, ticket: string): void {
  if (typeof ticket !== 'string' || typeof nonce !== 'string') {
    throw new HttpError(401, 'Login nonce expired, try again');
  }
  const normalized = normalizeStarknetAddress(address);
  assertLoginTicket('sn', normalized, nonce, exp, ticket);
}

export function issueSolanaLoginNonce(address: string): LoginChallenge {
  const normalized = normalizeSolanaAddress(address);
  const nonce = randomBytes(16).toString('hex');
  const exp = Date.now() + LOGIN_TTL_MS;
  return { nonce, exp, ticket: loginTicket('sol', normalized, nonce, exp) };
}

export function consumeSolanaLoginNonce(nonce: string, address: string, exp: number, ticket: string): void {
  if (typeof ticket !== 'string' || typeof nonce !== 'string') {
    throw new HttpError(401, 'Login nonce expired, try again');
  }
  const normalized = normalizeSolanaAddress(address);
  assertLoginTicket('sol', normalized, nonce, exp, ticket);
}

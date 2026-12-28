import type { User } from '@privy-io/node';
import { db, dbConfigured } from './db.js';

export type SigninMethod = 'email' | 'evm' | 'solana' | 'starknet';

export interface AppUserRecord {
  externalId: string;
  signinMethod: SigninMethod;
  email?: string | null;
  address?: string | null;
  privyUserId?: string | null;
  starknetWallet?: string | null;
  tradingAddress?: string | null;
}

export const SIGNIN_METHODS = new Set<SigninMethod>(['email', 'evm', 'solana', 'starknet']);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeAddress(address: string, method: SigninMethod): string {
  const trimmed = address.trim();
  if (method === 'solana') return trimmed;
  return trimmed.toLowerCase();
}

export function externalIdFor(method: SigninMethod, identity: string): string {
  if (method === 'email') return `email:${normalizeEmail(identity)}`;
  return `${method}:${normalizeAddress(identity, method)}`;
}

/** Infer email vs external wallet sign-in from Privy linked accounts. */
export function privySigninFromUser(
  user: User,
): Pick<AppUserRecord, 'signinMethod' | 'email' | 'address' | 'externalId' | 'privyUserId'> {
  const emailAccount = user.linked_accounts.find((account) => account.type === 'email');
  const email = emailAccount && 'address' in emailAccount ? normalizeEmail(String(emailAccount.address)) : null;

  const externalEvm = user.linked_accounts.find(
    (account) =>
      account.type === 'wallet' &&
      'chain_type' in account &&
      account.chain_type === 'ethereum' &&
      (!('wallet_client_type' in account) || account.wallet_client_type !== 'privy'),
  );
  const externalSolana = user.linked_accounts.find(
    (account) =>
      account.type === 'wallet' &&
      'chain_type' in account &&
      account.chain_type === 'solana' &&
      (!('wallet_client_type' in account) || account.wallet_client_type !== 'privy'),
  );

  if (externalSolana && 'address' in externalSolana) {
    const address = normalizeAddress(String(externalSolana.address), 'solana');
    return {
      signinMethod: 'solana',
      email,
      address,
      externalId: externalIdFor('solana', address),
      privyUserId: user.id,
    };
  }
  if (externalEvm && 'address' in externalEvm) {
    const address = normalizeAddress(String(externalEvm.address), 'evm');
    return {
      signinMethod: 'evm',
      email,
      address,
      externalId: externalIdFor('evm', address),
      privyUserId: user.id,
    };
  }
  if (email) {
    return {
      signinMethod: 'email',
      email,
      address: null,
      externalId: externalIdFor('email', email),
      privyUserId: user.id,
    };
  }

  return {
    signinMethod: 'email',
    email: null,
    address: null,
    externalId: `privy:${user.id}`,
    privyUserId: user.id,
  };
}

export interface StoredUserWallets {
  starknetWallet: string | null;
  tradingAddress: string | null;
}

/**
 * Stored wallet addresses for an external identity, or null when unknown.
 * Throws when the database cannot be read, so callers never mistake an outage for a new user.
 */
export async function findAppUserWallets(externalId: string): Promise<StoredUserWallets | null> {
  if (!dbConfigured()) return null;
  const sql = db();
  const rows = await sql`
    select starknet_wallet, trading_address
    from public.app_users
    where external_id = ${externalId}
    limit 1
  `;
  const row = rows[0] as { starknet_wallet: string | null; trading_address: string | null } | undefined;
  if (!row) return null;
  return { starknetWallet: row.starknet_wallet, tradingAddress: row.trading_address };
}

/** Point an external login's trading wallet at a server-pinned address. */
export async function pinTradingAddress(externalId: string, tradingAddress: string): Promise<void> {
  if (!dbConfigured()) return;
  await db()`
    update public.app_users
    set trading_address = ${tradingAddress}, updated_at = now()
    where external_id = ${externalId}
      and lower(coalesce(trading_address, '')) <> ${tradingAddress.toLowerCase()}
  `;
}

/** Upsert a user on sign-in. Never throws to callers — login must not fail if DB is down. */
export async function upsertAppUser(record: AppUserRecord): Promise<void> {
  if (!dbConfigured()) {
    console.warn('Skipping app_users upsert: database URL not configured');
    return;
  }

  try {
    const sql = db();
    await sql`
      insert into public.app_users (
        external_id,
        signin_method,
        email,
        address,
        privy_user_id,
        starknet_wallet,
        trading_address,
        last_signin_at
      ) values (
        ${record.externalId},
        ${record.signinMethod},
        ${record.email ?? null},
        ${record.address ?? null},
        ${record.privyUserId ?? null},
        ${record.starknetWallet ?? null},
        ${record.tradingAddress ?? null},
        now()
      )
      on conflict (external_id) do update set
        signin_method = excluded.signin_method,
        email = coalesce(excluded.email, public.app_users.email),
        address = coalesce(excluded.address, public.app_users.address),
        privy_user_id = coalesce(excluded.privy_user_id, public.app_users.privy_user_id),
        starknet_wallet = case
          when public.app_users.privy_user_id is null and excluded.privy_user_id is null
            then coalesce(public.app_users.starknet_wallet, excluded.starknet_wallet)
          else coalesce(excluded.starknet_wallet, public.app_users.starknet_wallet)
        end,
        trading_address = case
          when public.app_users.privy_user_id is null and excluded.privy_user_id is null
            then coalesce(public.app_users.trading_address, excluded.trading_address)
          else coalesce(excluded.trading_address, public.app_users.trading_address)
        end,
        last_signin_at = now(),
        updated_at = now()
    `;
  } catch (error) {
    console.error('app_users upsert failed:', error instanceof Error ? error.message : error);
  }
}

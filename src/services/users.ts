import { callApi, type AccessToken } from './api';
import type { LoginMethod } from '../wallet/context';

export interface SyncUserInput {
  signinMethod?: LoginMethod | null;
  email?: string | null;
  address?: string | null;
  starknetWallet?: string | null;
  tradingAddress?: string | null;
}

/** Persist the connected user in Supabase (email or wallet identity). */
export async function syncUser(accessToken: AccessToken, input: SyncUserInput = {}) {
  return callApi<{
    ok: boolean;
    skipped?: boolean;
    user?: {
      externalId: string;
      signinMethod: string;
      email: string | null;
      address: string | null;
    };
  }>('/api/users/sync', input, accessToken);
}

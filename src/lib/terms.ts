import type { TypedData } from 'starknet';
import type { WalletInterface } from 'starkzap';

export const TERMS_VERSION = '2026-12-22-v1';
export const TERMS_EFFECTIVE_DATE = '22 December 2026';

const STORAGE_PREFIX = 'circuitx.terms.accepted:';

export interface TermsAcceptanceRecord {
  version: string;
  address: string;
  acceptedAt: string;
  signature: unknown;
}

function normalize(address: string): string {
  try {
    return `0x${BigInt(address).toString(16)}`;
  } catch {
    return address.toLowerCase();
  }
}

function storageKey(address: string): string {
  return `${STORAGE_PREFIX}${normalize(address)}`;
}

export function getTermsAcceptance(address: string | null | undefined): TermsAcceptanceRecord | null {
  if (!address || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(address));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TermsAcceptanceRecord>;
    if (parsed.version !== TERMS_VERSION || !parsed.acceptedAt) return null;
    return parsed as TermsAcceptanceRecord;
  } catch {
    return null;
  }
}

export function hasAcceptedTerms(address: string | null | undefined): boolean {
  return getTermsAcceptance(address) !== null;
}

export function buildTermsTypedData(walletAddress: string, issuedAtSec: number): TypedData {
  return {
    types: {
      StarknetDomain: [
        { name: 'name', type: 'shortstring' },
        { name: 'version', type: 'shortstring' },
        { name: 'chainId', type: 'shortstring' },
        { name: 'revision', type: 'shortstring' },
      ],
      TermsAcceptance: [
        { name: 'statement', type: 'shortstring' },
        { name: 'version', type: 'shortstring' },
        { name: 'wallet', type: 'ContractAddress' },
        { name: 'timestamp', type: 'shortstring' },
      ],
    },
    primaryType: 'TermsAcceptance',
    domain: {
      name: 'CircuitX',
      version: '1',
      chainId: 'SN_MAIN',
      revision: '1',
    },
    message: {
      statement: 'Accept CircuitX Terms',
      version: TERMS_VERSION,
      wallet: walletAddress,
      timestamp: String(issuedAtSec),
    },
  };
}

export async function signTermsAcceptance(wallet: WalletInterface, address: string): Promise<TermsAcceptanceRecord> {
  const account = wallet.getAccount();
  const typedData = buildTermsTypedData(address, Math.floor(Date.now() / 1000));
  const signature = await account.signMessage(typedData);
  const record: TermsAcceptanceRecord = {
    version: TERMS_VERSION,
    address: normalize(address),
    acceptedAt: new Date().toISOString(),
    signature,
  };
  window.localStorage.setItem(storageKey(address), JSON.stringify(record));
  return record;
}

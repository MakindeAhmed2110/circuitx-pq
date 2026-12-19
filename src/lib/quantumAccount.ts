import { rpcProvider } from './externalStarknetWallet';

/**
 * Bramble post-quantum accounts (starknet-innovation/bramble, contracts/pq-account) expose
 * `get_pq_scheme()` and `get_pq_mode()`. Scheme 0 means no post-quantum key is set yet.
 */
export type QuantumScheme = 1 | 2;
export type QuantumMode = 1 | 2;

export interface QuantumStatus {
  scheme: QuantumScheme;
  mode: QuantumMode;
}

export const QUANTUM_SCHEME_LABEL: Record<QuantumScheme, string> = {
  1: 'SLH-DSA',
  2: 'Falcon-512',
};

export const QUANTUM_MODE_LABEL: Record<QuantumMode, string> = {
  1: 'Hybrid',
  2: 'PQ-only',
};

export function quantumLabel(status: QuantumStatus): string {
  return `${QUANTUM_SCHEME_LABEL[status.scheme]} · ${QUANTUM_MODE_LABEL[status.mode]}`;
}

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<QuantumStatus | null> }>();

async function readU8(address: string, entrypoint: string): Promise<number> {
  const result = await rpcProvider().callContract({ contractAddress: address, entrypoint, calldata: [] });
  const values = Array.isArray(result) ? result : ((result as { result?: string[] }).result ?? []);
  return Number(BigInt(values[0] ?? '0x0'));
}

async function load(address: string): Promise<QuantumStatus | null> {
  try {
    const scheme = await readU8(address, 'get_pq_scheme');
    if (scheme !== 1 && scheme !== 2) return null;
    const mode = await readU8(address, 'get_pq_mode');
    return { scheme, mode: mode === 2 ? 2 : 1 };
  } catch (error) {
    // RPC 21: ordinary accounts lack the entrypoint. RPC 20: undeployed accounts have no contract.
    // Anything else (network, rate limit) is transient, so drop it from the cache and retry later.
    const code = (error as { baseError?: { code?: number } }).baseError?.code;
    const message = error instanceof Error ? error.message : String(error);
    const permanent =
      code === 20 || code === 21 || /ENTRYPOINT_NOT_FOUND|entrypoint does not exist|Contract not found/i.test(message);
    if (!permanent) cache.delete(address.toLowerCase());
    return null;
  }
}

export function fetchQuantumStatus(address: string): Promise<QuantumStatus | null> {
  const key = address.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = load(address);
  cache.set(key, { at: Date.now(), value });
  return value;
}

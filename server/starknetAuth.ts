import { RpcProvider, typedData, CallData, ec, hash, num, shortString, type TypedData } from 'starknet';
import { HttpError, readJson, withErrors } from './http.js';
import { getOrCreateStarknetLoginWallet } from './privy.js';
import {
  consumeLoginNonce,
  issueLoginNonce,
  issueStarknetSession,
  normalizeStarknetAddress,
} from './session.js';
import { externalIdFor, upsertAppUser } from './users.js';

const STARKNET_NETWORK = process.env.VITE_STARKNET_NETWORK === 'sepolia' ? 'sepolia' : 'mainnet';
const DEFAULT_RPC =
  STARKNET_NETWORK === 'sepolia'
    ? 'https://starknet-sepolia.public.blastapi.io'
    : 'https://api.zan.top/public/starknet-mainnet';
const RPC_URL = process.env.STARKNET_RPC_URL || process.env.VITE_STARKNET_RPC_URL || DEFAULT_RPC;

export function buildLoginTypedData(address: string, nonce: string, issuedAt: string): TypedData {
  const chainId = STARKNET_NETWORK === 'sepolia' ? 'SN_SEPOLIA' : 'SN_MAIN';
  return {
    types: {
      StarkNetDomain: [
        { name: 'name', type: 'felt' },
        { name: 'version', type: 'felt' },
        { name: 'chainId', type: 'felt' },
      ],
      Login: [
        { name: 'address', type: 'felt' },
        { name: 'nonce', type: 'felt' },
        { name: 'issuedAt', type: 'felt' },
      ],
    },
    primaryType: 'Login',
    domain: {
      name: 'CircuitX',
      version: '1',
      chainId: shortString.encodeShortString(chainId),
    },
    message: {
      address: normalizeStarknetAddress(address),
      nonce,
      issuedAt,
    },
  };
}

function normalizeSignature(signature: unknown): string[] {
  if (Array.isArray(signature)) {
    return signature.map((part) => num.toHex(part as string | number | bigint));
  }
  if (typeof signature === 'object' && signature !== null && 'r' in signature && 's' in signature) {
    const parts = [num.toHex((signature as { r: string }).r), num.toHex((signature as { s: string }).s)];
    if ('v' in signature && (signature as { v?: unknown }).v != null) {
      parts.push(num.toHex((signature as { v: string | number | bigint }).v));
    }
    return parts;
  }
  throw new HttpError(400, 'Invalid signature format');
}

interface DeploymentDataPayload {
  class_hash?: string;
  salt?: string;
  calldata?: string[];
}

function verifyCounterfactualSignature(
  normalizedAddress: string,
  msgHash: string,
  sig: string[],
  rawDeploymentData: unknown,
): boolean {
  if (!rawDeploymentData || typeof rawDeploymentData !== 'object') return false;
  const dd = rawDeploymentData as DeploymentDataPayload;
  if (typeof dd.class_hash !== 'string' || typeof dd.salt !== 'string' || !Array.isArray(dd.calldata)) {
    return false;
  }

  // Cryptographically prove this deploymentData computes to the claimed Starknet address.
  let computed: string;
  try {
    computed = normalizeStarknetAddress(
      hash.calculateContractAddressFromHash(dd.salt, dd.class_hash, dd.calldata, 0),
    );
  } catch {
    return false;
  }
  if (computed !== normalizedAddress) return false;

  // Candidate (r, s) pairs: standard [r, s] or prefixed [signerType, pubkey, r, s]
  const rsPairs: Array<[string, string]> = [];
  if (sig.length >= 2) rsPairs.push([sig[0], sig[1]]);
  if (sig.length >= 4) rsPairs.push([sig[sig.length - 2], sig[sig.length - 1]]);

  // Candidate Stark public keys committed in constructor calldata (and salt)
  const pubkeyCandidates = new Set<string>();
  for (const item of [...dd.calldata, dd.salt]) {
    try {
      const hex = num.toHex(item);
      if (hex !== '0x0') pubkeyCandidates.add(hex);
    } catch {
      // ignore non-felt
    }
  }

  for (const [rHex, sHex] of rsPairs) {
    let signatureObj: InstanceType<typeof ec.starkCurve.Signature>;
    try {
      signatureObj = new ec.starkCurve.Signature(BigInt(rHex), BigInt(sHex));
    } catch {
      continue;
    }
    for (const pubkey of pubkeyCandidates) {
      // Account calldata stores only the x-coordinate; verify needs a full compressed point.
      const x = pubkey.slice(2).padStart(64, '0');
      for (const prefix of ['02', '03']) {
        try {
          if (ec.starkCurve.verify(signatureObj, msgHash, prefix + x)) {
            return true;
          }
        } catch {
          // Not a valid Stark curve x-coordinate
        }
      }
    }
  }

  return false;
}

async function verifyLoginSignature(
  address: string,
  data: TypedData,
  signature: unknown,
  deploymentData?: unknown,
) {
  const normalized = normalizeStarknetAddress(address);
  const msgHash = typedData.getMessageHash(data, normalized);
  const sig = normalizeSignature(signature);

  const provider = new RpcProvider({ nodeUrl: RPC_URL, specVersion: '0.9.0' });
  const calldata = CallData.compile({
    hash: msgHash,
    signature: sig,
  });

  let contractNotFound = false;

  for (const entrypoint of ['is_valid_signature', 'isValidSignature'] as const) {
    try {
      const result = await provider.callContract({
        contractAddress: normalized,
        entrypoint,
        calldata,
      });
      const values = Array.isArray(result) ? result : ((result as { result?: string[] }).result ?? []);
      const status = values[0];
      if (status === '0x1' || status === '0x56414c4944') return;
      throw new HttpError(401, 'Signature rejected by account');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const msg = error instanceof Error ? error.message : String(error);
      if (/contract not found/i.test(msg)) {
        contractNotFound = true;
      }
    }
  }

  if (verifyCounterfactualSignature(normalized, msgHash, sig, deploymentData)) {
    return;
  }

  if (contractNotFound) {
    throw new HttpError(
      401,
      'This Starknet account is not deployed on-chain yet and could not be verified counterfactually.',
    );
  }
  throw new HttpError(401, 'Could not verify Starknet signature');
}

export const handleStarknetNonce = withErrors(async (request) => {
  const { address } = await readJson(request);
  if (typeof address !== 'string') throw new HttpError(400, 'address required');
  const normalized = normalizeStarknetAddress(address);
  const challenge = issueLoginNonce(normalized);
  const issuedAt = Math.floor(Date.now() / 1000).toString();
  const typed = buildLoginTypedData(normalized, challenge.nonce, issuedAt);
  return {
    address: normalized,
    nonce: challenge.nonce,
    issuedAt,
    exp: challenge.exp,
    ticket: challenge.ticket,
    typedData: typed,
  };
});

export const handleStarknetLogin = withErrors(async (request) => {
  const body = await readJson(request);
  const { address, nonce, issuedAt, signature, exp, ticket, deploymentData } = body;
  if (typeof address !== 'string' || typeof nonce !== 'string' || typeof issuedAt !== 'string') {
    throw new HttpError(400, 'address, nonce, and issuedAt required');
  }
  consumeLoginNonce(nonce, address, Number(exp), typeof ticket === 'string' ? ticket : '');
  const typed = buildLoginTypedData(address, nonce, issuedAt);
  await verifyLoginSignature(address, typed, signature, deploymentData);

  const normalized = normalizeStarknetAddress(address);

  // Only mint the Hyperliquid trading account — the connected Starknet wallet is the funds wallet.
  const ethereum = await getOrCreateStarknetLoginWallet(normalized, 'ethereum');

  await upsertAppUser({
    externalId: externalIdFor('starknet', normalized),
    signinMethod: 'starknet',
    address: normalized,
    starknetWallet: normalized,
    tradingAddress: ethereum.address,
  });

  return {
    sessionToken: issueStarknetSession(normalized),
    loginAddress: normalized,
    trading: { id: ethereum.id, address: ethereum.address as `0x${string}` },
  };
});

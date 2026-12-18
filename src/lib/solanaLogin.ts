import { callApi } from '../services/api';

export interface SolanaLoginResult {
  sessionToken: string;
  loginAddress: string;
  wallet: { id: string; address: string; publicKey: string | null };
  trading: { id: string; address: `0x${string}` };
}

interface NonceResponse {
  address: string;
  nonce: string;
  issuedAt: string;
  exp: number;
  ticket: string;
  message: string;
  domain: string;
  uri: string;
  statement: string;
}

interface LoginApiResponse {
  sessionToken: string;
  loginAddress: string;
  wallet: { id: string; address: string; publicKey: string | null };
  trading: { id: string; address: `0x${string}` };
}

type SignInInput = {
  domain?: string;
  address?: string;
  statement?: string;
  uri?: string;
  version?: string;
  chainId?: string;
  nonce?: string;
  issuedAt?: string;
};

type SignInOutput = {
  account?: { address?: string };
  signedMessage: Uint8Array | number[];
  signature: Uint8Array | number[] | string;
};

type SolanaProvider = {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toString(): string };
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString(): string } }>;
  disconnect?: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: 'utf8' | 'hex',
  ) => Promise<{ signature: Uint8Array | string; publicKey?: unknown } | Uint8Array>;
  signIn?: (input?: SignInInput) => Promise<SignInOutput>;
};

declare global {
  interface Window {
    solana?: SolanaProvider;
    phantom?: { solana?: SolanaProvider };
    solflare?: SolanaProvider;
  }
}

function pickProvider(): SolanaProvider {
  const phantom = window.phantom?.solana ?? (window.solana?.isPhantom ? window.solana : undefined);
  const solflare = window.solflare ?? (window.solana?.isSolflare ? window.solana : undefined);
  const provider = phantom ?? solflare ?? window.solana;
  if (!provider?.connect) {
    throw new Error('Install a Solana wallet (Phantom or Solflare) to continue');
  }
  if (!provider.signIn && !provider.signMessage) {
    throw new Error('This Solana wallet cannot sign login messages');
  }
  return provider;
}

function asBytesOrString(value: Uint8Array | number[] | string): number[] | string {
  if (typeof value === 'string') return value;
  return Array.from(value);
}

/**
 * Connect Phantom/Solflare, sign a CircuitX login, and peg Starknet + trading
 * wallets to that Solana address.
 */
export async function loginWithSolanaWallet(): Promise<SolanaLoginResult> {
  const provider = pickProvider();
  const connected = await provider.connect();
  const address = connected.publicKey?.toString() || provider.publicKey?.toString();
  if (!address) throw new Error('Solana wallet did not return an address');

  const challenge = await callApi<NonceResponse>('/api/wallet/solana-nonce', {
    address,
    domain: window.location.host,
    uri: window.location.origin,
  });

  let signedMessage: number[] | string;
  let signature: number[] | string;

  // Prefer Sign-In With Solana — Phantom is strict about SIWS formatting.
  if (typeof provider.signIn === 'function') {
    const result = await provider.signIn({
      domain: challenge.domain,
      address: challenge.address,
      statement: challenge.statement,
      uri: challenge.uri,
      version: '1',
      // Phantom rejects genesis-hash chain ids; use the short form.
      chainId: 'mainnet',
      nonce: challenge.nonce,
      issuedAt: challenge.issuedAt,
    });
    // Prefer the exact bytes Phantom signed when available; otherwise reconstruct SIWS text.
    signedMessage =
      result.signedMessage != null
        ? asBytesOrString(result.signedMessage)
        : [
            `${challenge.domain} wants you to sign in with your Solana account:`,
            challenge.address,
            '',
            challenge.statement,
            '',
            `URI: ${challenge.uri}`,
            'Version: 1',
            'Chain ID: mainnet',
            `Nonce: ${challenge.nonce}`,
            `Issued At: ${challenge.issuedAt}`,
          ].join('\n');
    signature = asBytesOrString(result.signature);
  } else {
    // Fallback: plain UTF-8 signMessage (ASCII-only).
    const encoded = new TextEncoder().encode(challenge.message);
    const signed = await provider.signMessage!(encoded, 'utf8');
    signedMessage = Array.from(encoded);
    if (signed instanceof Uint8Array) signature = Array.from(signed);
    else if (typeof signed.signature === 'string') signature = signed.signature;
    else signature = Array.from(signed.signature);
  }

  return callApi<LoginApiResponse>('/api/wallet/solana-login', {
    address: challenge.address,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    exp: challenge.exp,
    ticket: challenge.ticket,
    signedMessage,
    signature,
  });
}

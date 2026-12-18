import { type TypedData } from 'starknet';
import type { WalletInterface } from 'starkzap';
import { callApi } from '../services/api';
import {
  connectExternalStarknetWallet,
  disconnectExternalStarknetWallet,
  reconnectExternalStarknetWallet,
} from './externalStarknetWallet';

export interface StarknetLoginResult {
  sessionToken: string;
  loginAddress: string;
  trading: { id: string; address: `0x${string}` };
  /** The injected wallet the user connected — used as their Starknet account. */
  wallet: WalletInterface;
}

interface NonceResponse {
  address: string;
  nonce: string;
  issuedAt: string;
  exp: number;
  ticket: string;
  typedData: TypedData;
}

interface LoginApiResponse {
  sessionToken: string;
  loginAddress: string;
  trading: { id: string; address: `0x${string}` };
}

/**
 * Connect Ready/Braavos/Argent/OKX, sign a CircuitX login, and peg a trading account
 * to that Starknet address. The connected wallet itself is the funds wallet.
 */
export async function loginWithStarknetWallet(): Promise<StarknetLoginResult> {
  const { wallet, address, account } = await connectExternalStarknetWallet();

  const challenge = await callApi<NonceResponse>('/api/wallet/starknet-nonce', { address });
  const signature = await account.signMessage(challenge.typedData);

  const session = await callApi<LoginApiResponse>('/api/wallet/starknet-login', {
    address: challenge.address,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    exp: challenge.exp,
    ticket: challenge.ticket,
    signature,
  });

  return {
    sessionToken: session.sessionToken,
    loginAddress: session.loginAddress,
    trading: session.trading,
    wallet,
  };
}

export async function reconnectStarknetWallet(): Promise<WalletInterface | null> {
  return reconnectExternalStarknetWallet();
}

export async function disconnectStarknetWallet(): Promise<void> {
  await disconnectExternalStarknetWallet();
}

import { walletV6, type TypedData } from 'starknet';
import type { WalletInterface } from 'starkzap';
import { callApi } from '../services/api';
import {
  connectExternalStarknetWallet,
  disconnectExternalStarknetWallet,
  reconnectExternalStarknetWallet,
  type SelectedStarknetWallet,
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
 * Connect Bramble/OKX/Ready/Braavos/Argent, sign a CircuitX login, and peg a trading account
 * to that Starknet address. The connected wallet itself is the funds wallet.
 */
export async function loginWithStarknetWallet(
  selected: SelectedStarknetWallet,
): Promise<StarknetLoginResult> {
  const { wallet, address, account } = await connectExternalStarknetWallet(selected);

  const challenge = await callApi<NonceResponse>('/api/wallet/starknet-nonce', { address });
  const signature = await account.signMessage(challenge.typedData);

  // Best-effort: undeployed Starknet accounts (e.g. fresh Bramble/Ready/Braavos wallets)
  // cannot be verified via on-chain is_valid_signature, so send deploymentData for
  // counterfactual signature verification on the server.
  let deploymentData: unknown = undefined;
  try {
    const provider = (account as { walletProvider?: unknown }).walletProvider;
    if (provider) {
      deploymentData = await walletV6.deploymentData(provider as never);
    }
  } catch {
    // Already deployed or wallet does not expose wallet_deploymentData
  }

  const session = await callApi<LoginApiResponse>('/api/wallet/starknet-login', {
    address: challenge.address,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    exp: challenge.exp,
    ticket: challenge.ticket,
    signature,
    ...(deploymentData ? { deploymentData } : {}),
  });

  return {
    sessionToken: session.sessionToken,
    loginAddress: session.loginAddress,
    trading: session.trading,
    wallet,
  };
}

export async function reconnectStarknetWallet(
  availableWallets: readonly SelectedStarknetWallet[],
): Promise<WalletInterface | null> {
  return reconnectExternalStarknetWallet(availableWallets);
}

export async function disconnectStarknetWallet(): Promise<void> {
  await disconnectExternalStarknetWallet();
}

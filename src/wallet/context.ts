import { createContext, useContext } from 'react';
import type { WalletInterface } from 'starkzap';

export type WalletStatus = 'loading' | 'signed-out' | 'connecting' | 'ready' | 'error';
export type SetupStage = 'accounts' | 'starknet' | 'done';
export type LoginMethod = 'email' | 'evm' | 'solana' | 'starknet';

export interface StarknetSessionStart {
  sessionToken: string;
  loginAddress: string;
  tradingAddress: `0x${string}`;
  wallet: WalletInterface;
}

export interface SolanaSessionStart {
  sessionToken: string;
  loginAddress: string;
  tradingAddress: `0x${string}`;
}

export interface WalletState {
  status: WalletStatus;
  stage: SetupStage;
  wallet: WalletInterface | null;
  /** Starknet account the user funds and withdraws to. */
  address: string | null;
  /** Generated EVM account that holds the user's Hyperliquid margin and positions. */
  tradingAddress: `0x${string}` | null;
  /** External EVM wallet the user logged in with, if any. */
  evmAddress: string | null;
  /** External Solana wallet the user logged in with, if any. */
  solanaAddress: string | null;
  /** How the user authenticated for this session. */
  loginMethod: LoginMethod | null;
  /** Connected Starknet wallet address (same as funds wallet for Starknet login). */
  starknetLoginAddress: string | null;
  deployed: boolean;
  /** Re-reads whether the Starknet account contract is on-chain. */
  refreshDeployed: () => Promise<void>;
  error: string | null;
  /** Opens the connect modal. */
  login: () => void;
  logout: () => Promise<void>;
  retry: () => void;
  accessToken: () => Promise<string>;
  /** Complete Starknet-wallet login after signature verification. */
  beginStarknetSession: (session: StarknetSessionStart) => void;
  /** Complete Solana-wallet login after signature verification. */
  beginSolanaSession: (session: SolanaSessionStart) => void;
}

export const WalletContext = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const state = useContext(WalletContext);
  if (!state) throw new Error('useWallet must be used inside <WalletProvider>');
  return state;
}

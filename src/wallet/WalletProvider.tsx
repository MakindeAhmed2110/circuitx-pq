import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PrivyProvider, usePrivy, useUpdateWallet, type WalletWithMetadata } from '@privy-io/react-auth';
import { accountPresets, OnboardStrategy, StarkZap, type WalletInterface } from 'starkzap';
import { WalletContext, type SetupStage, type WalletState, type WalletStatus } from './context';
import { ConnectModal } from '../components/ConnectModal';
import { authHeaders, callApi } from '../services/api';
import { includeValidationInFees } from '../lib/starknetFees';

const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID;
export const STARKNET_NETWORK = import.meta.env.VITE_STARKNET_NETWORK ?? 'mainnet';
// Cartridge answers 401 to browser origins it hasn't allowlisted (it only works from localhost), and public dRPC
// rejects starknet_getClassHashAt, which account setup needs.
const DEFAULT_RPC_URLS: Record<typeof STARKNET_NETWORK, string> = {
  mainnet: 'https://api.zan.top/public/starknet-mainnet',
  sepolia: 'https://starknet-sepolia.drpc.org',
};
const RPC_URL = import.meta.env.VITE_STARKNET_RPC_URL ?? DEFAULT_RPC_URLS[STARKNET_NETWORK];
const CONNECTED_KEY = 'circuitx.connected';

export const sdk = new StarkZap({ network: STARKNET_NETWORK, rpcUrl: RPC_URL });

interface AccountResponse {
  wallet: { id: string; address: string; publicKey: string };
  trading: { id: string; address: `0x${string}` };
  signerId: string;
  /** Wallet IDs that still need the app signer added with the user's approval. */
  needsSigner: string[];
}

const RATE_LIMIT_RETRIES = 3;
const RATE_LIMIT_BACKOFF_MS = 4_000;

function isRateLimited(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /too many requests|rate limit|429/i.test(message);
}

/** Privy rate-limits bursts of wallet calls; back off instead of failing setup outright. */
async function withBackoff<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= RATE_LIMIT_RETRIES || !isRateLimited(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_BACKOFF_MS * 2 ** attempt));
    }
  }
}

function StarknetWalletBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, logout, getAccessToken } = usePrivy();
  const { updateWallet } = useUpdateWallet();
  const updateWalletRef = useRef(updateWallet);
  updateWalletRef.current = updateWallet;
  const userId = user?.id;
  const evmAddress =
    user?.linkedAccounts.find(
      (account): account is WalletWithMetadata =>
        account.type === 'wallet' && account.chainType === 'ethereum' && account.walletClientType !== 'privy',
    )?.address ?? null;
  const [connectedUser, setConnectedUser] = useState<string | null>(() => localStorage.getItem(CONNECTED_KEY));
  const [modalOpen, setModalOpen] = useState(false);
  const [wallet, setWallet] = useState<WalletInterface | null>(null);
  const [tradingAddress, setTradingAddress] = useState<`0x${string}` | null>(null);
  const [stage, setStage] = useState<SetupStage>('accounts');
  const [deployed, setDeployed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Setup only runs for a user who explicitly connected in this browser, never on a stray Privy session.
  const requested = Boolean(authenticated && userId && connectedUser === userId);

  const accessToken = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) throw new Error('Session expired, please connect again');
    return token;
  }, [getAccessToken]);

  const beginSetup = useCallback(() => {
    if (!userId) return;
    localStorage.setItem(CONNECTED_KEY, userId);
    setConnectedUser(userId);
  }, [userId]);

  useEffect(() => {
    if (!ready || !requested) {
      setWallet(null);
      setTradingAddress(null);
      setError(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setStage('accounts');
        const account = await withBackoff(() => callApi<AccountResponse>('/api/wallet/starknet', {}, accessToken));
        if (cancelled) return;
        for (const walletId of account.needsSigner) {
          await withBackoff(() =>
            updateWalletRef.current(walletId, { additional_signers: [{ signer_id: account.signerId }] }),
          );
          if (cancelled) return;
        }
        if (cancelled) return;
        setTradingAddress(account.trading.address);
        setStage('starknet');
        const result = await sdk.onboard({
          strategy: OnboardStrategy.Privy,
          // Privy derives its Starknet address from the Ready (Argent X) v0.5.0 account class.
          accountPreset: accountPresets.argentXV050,
          // Counterfactual address only; the account is deployed with the user's first transaction.
          deploy: 'never',
          privy: {
            resolve: async () => ({
              walletId: account.wallet.id,
              publicKey: account.wallet.publicKey,
              serverUrl: new URL('/api/wallet/sign', window.location.origin).toString(),
              headers: () => authHeaders(accessToken),
            }),
          },
        });
        if (cancelled) return;
        if (BigInt(result.wallet.address) !== BigInt(account.wallet.address)) {
          throw new Error(
            `Derived account ${result.wallet.address} does not match Privy address ${account.wallet.address}`,
          );
        }
        includeValidationInFees(result.wallet);
        setWallet(result.wallet);
        setDeployed(result.deployed);
        setStage('done');
        setError(null);
      } catch (err) {
        console.error('Wallet setup failed', err);
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, requested, accessToken, attempt]);

  const handleLogout = useCallback(async () => {
    await wallet?.disconnect().catch(() => undefined);
    localStorage.removeItem(CONNECTED_KEY);
    setConnectedUser(null);
    setWallet(null);
    setTradingAddress(null);
    setError(null);
    await logout();
  }, [wallet, logout]);

  const refreshDeployed = useCallback(async () => {
    if (wallet) setDeployed(await wallet.isDeployed());
  }, [wallet]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  const state = useMemo<WalletState>(() => {
    let status: WalletStatus;
    if (!ready) status = 'loading';
    else if (!requested) status = 'signed-out';
    else if (error) status = 'error';
    else if (wallet && tradingAddress) status = 'ready';
    else status = 'connecting';
    return {
      status,
      stage,
      wallet,
      address: wallet ? String(wallet.address) : null,
      tradingAddress,
      evmAddress,
      deployed,
      refreshDeployed,
      error,
      login: () => setModalOpen(true),
      logout: handleLogout,
      retry,
      accessToken,
    };
  }, [
    ready,
    requested,
    error,
    wallet,
    tradingAddress,
    stage,
    evmAddress,
    deployed,
    refreshDeployed,
    handleLogout,
    retry,
    accessToken,
  ]);

  return (
    <WalletContext.Provider value={state}>
      {children}
      <ConnectModal open={modalOpen} onClose={() => setModalOpen(false)} onAuthenticated={beginSetup} />
    </WalletContext.Provider>
  );
}

export function WalletProvider({ children }: { children: ReactNode }) {
  if (!PRIVY_APP_ID) throw new Error('PRIVY_APP_ID is missing from the environment');
  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={{
        // An EVM wallet login creates a Privy user keyed to that address, and the server issues one
        // Starknet account and one trading account per Privy user, so the mapping is stable.
        loginMethods: ['email', 'wallet'],
        appearance: { theme: 'dark', walletChainType: 'ethereum-only', accentColor: '#b8bcf9' },
        embeddedWallets: { ethereum: { createOnLogin: 'off' }, solana: { createOnLogin: 'off' } },
      }}
    >
      <StarknetWalletBridge>{children}</StarknetWalletBridge>
    </PrivyProvider>
  );
}

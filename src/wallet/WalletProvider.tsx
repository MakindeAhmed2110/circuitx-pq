import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PrivyProvider, usePrivy, useUpdateWallet, type WalletWithMetadata } from '@privy-io/react-auth';
import { GetStarknetProvider, useStarknetProvider } from '@starknet-io/get-starknet-ui';
import { accountPresets, OnboardStrategy, StarkZap, type WalletInterface } from 'starkzap';
import {
  WalletContext,
  type LoginMethod,
  type SetupStage,
  type SolanaSessionStart,
  type StarknetSessionStart,
  type WalletState,
  type WalletStatus,
} from './context';
import { ConnectModal } from '../components/ConnectModal';
import { authHeaders, callApi } from '../services/api';
import { syncUser } from '../services/users';
import { claimReferral } from '../services/referrals';
import { clearPendingReferral, isReferralAccepted, readPendingReferral } from '../lib/referral';
import { includeValidationInFees } from '../lib/starknetFees';
import { disconnectStarknetWallet, reconnectStarknetWallet } from '../lib/starknetLogin';

async function claimPendingReferral(accessToken: () => Promise<string>) {
  const code = readPendingReferral();
  if (!code || !isReferralAccepted()) return;
  try {
    await claimReferral(accessToken, code);
    clearPendingReferral();
  } catch (err) {
    console.warn('referral claim failed', err);
  }
}

const PRIVY_APP_ID = import.meta.env.VITE_PRIVY_APP_ID;
export const STARKNET_NETWORK = import.meta.env.VITE_STARKNET_NETWORK ?? 'mainnet';
const DEFAULT_RPC_URLS: Record<typeof STARKNET_NETWORK, string> = {
  mainnet: 'https://api.zan.top/public/starknet-mainnet',
  sepolia: 'https://starknet-sepolia.drpc.org',
};
const PAYMASTER_URLS: Record<typeof STARKNET_NETWORK, string> = {
  // starknet.js defaults PaymasterRpc to Sepolia when nodeUrl is omitted — pin the matching network.
  mainnet: 'https://starknet.paymaster.avnu.fi',
  sepolia: 'https://sepolia.paymaster.avnu.fi',
};
const RPC_URL = import.meta.env.VITE_STARKNET_RPC_URL ?? DEFAULT_RPC_URLS[STARKNET_NETWORK];
const PAYMASTER_URL = import.meta.env.VITE_STARKNET_PAYMASTER_URL ?? PAYMASTER_URLS[STARKNET_NETWORK];
const CONNECTED_KEY = 'circuitx.connected';
const SN_SESSION_KEY = 'circuitx.sn.session';
const SN_LOGIN_KEY = 'circuitx.sn.login';
const SOL_SESSION_KEY = 'circuitx.sol.session';
const SOL_LOGIN_KEY = 'circuitx.sol.login';

export const sdk = new StarkZap({
  network: STARKNET_NETWORK,
  rpcUrl: RPC_URL,
  paymaster: { nodeUrl: PAYMASTER_URL },
});

function detectLoginMethod(evmAddress: string | null, solanaAddress: string | null): LoginMethod {
  if (solanaAddress) return 'solana';
  if (evmAddress) return 'evm';
  return 'email';
}

function privyEmail(user: { email?: { address?: string | null } | null; linkedAccounts?: Array<{ type: string; address?: string }> } | null): string | null {
  const direct = user?.email?.address?.trim();
  if (direct) return direct.toLowerCase();
  const linked = user?.linkedAccounts?.find((account) => account.type === 'email')?.address?.trim();
  return linked ? linked.toLowerCase() : null;
}

interface AccountResponse {
  wallet?: { id: string; address: string; publicKey: string };
  trading: { id: string; address: `0x${string}` };
  signerId: string;
  needsSigner: string[];
  loginMethod?: 'privy' | 'starknet' | 'solana';
  loginAddress?: string;
}

const RATE_LIMIT_RETRIES = 3;
const RATE_LIMIT_BACKOFF_MS = 4_000;

function isRateLimited(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /too many requests|rate limit|429/i.test(message);
}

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

function readSnSession(): { token: string; loginAddress: string } | null {
  const token = localStorage.getItem(SN_SESSION_KEY);
  const loginAddress = localStorage.getItem(SN_LOGIN_KEY);
  if (!token || !loginAddress) return null;
  return { token, loginAddress };
}

function readSolSession(): { token: string; loginAddress: string } | null {
  const token = localStorage.getItem(SOL_SESSION_KEY);
  const loginAddress = localStorage.getItem(SOL_LOGIN_KEY);
  if (!token || !loginAddress) return null;
  return { token, loginAddress };
}

function StarknetWalletBridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, logout, getAccessToken } = usePrivy();
  const { injectedWallets } = useStarknetProvider();
  const injectedWalletsRef = useRef(injectedWallets);
  injectedWalletsRef.current = injectedWallets;
  const { updateWallet } = useUpdateWallet();
  const updateWalletRef = useRef(updateWallet);
  updateWalletRef.current = updateWallet;
  const userId = user?.id;
  const evmAddress =
    user?.linkedAccounts.find(
      (account): account is WalletWithMetadata =>
        account.type === 'wallet' && account.chainType === 'ethereum' && account.walletClientType !== 'privy',
    )?.address ?? null;
  const linkedSolanaAddress =
    user?.linkedAccounts.find(
      (account): account is WalletWithMetadata =>
        account.type === 'wallet' && account.chainType === 'solana' && account.walletClientType !== 'privy',
    )?.address ?? null;

  const [connectedUser, setConnectedUser] = useState<string | null>(() => localStorage.getItem(CONNECTED_KEY));
  const [snSession, setSnSession] = useState(() => readSnSession());
  const [solSession, setSolSession] = useState(() => readSolSession());
  const [modalOpen, setModalOpen] = useState(false);
  const [wallet, setWallet] = useState<WalletInterface | null>(null);
  const [tradingAddress, setTradingAddress] = useState<`0x${string}` | null>(null);
  const [loginMethod, setLoginMethod] = useState<LoginMethod | null>(() => {
    if (readSnSession()) return 'starknet';
    if (readSolSession()) return 'solana';
    return null;
  });
  const [stage, setStage] = useState<SetupStage>('accounts');
  const [deployed, setDeployed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const starknetLogin = Boolean(snSession);
  const solanaLogin = Boolean(solSession);
  const privyLogin = Boolean(authenticated && userId && connectedUser === userId);
  const requested = starknetLogin || solanaLogin || privyLogin;
  const solanaAddress = solSession?.loginAddress ?? linkedSolanaAddress;

  const accessToken = useCallback(async () => {
    if (snSession?.token) return snSession.token;
    if (solSession?.token) return solSession.token;
    const token = await getAccessToken();
    if (!token) throw new Error('Session expired, please connect again');
    return token;
  }, [getAccessToken, snSession, solSession]);

  const clearExternalSessions = useCallback(() => {
    localStorage.removeItem(SN_SESSION_KEY);
    localStorage.removeItem(SN_LOGIN_KEY);
    localStorage.removeItem(SOL_SESSION_KEY);
    localStorage.removeItem(SOL_LOGIN_KEY);
    setSnSession(null);
    setSolSession(null);
  }, []);

  const beginSetup = useCallback(() => {
    if (!userId) return;
    clearExternalSessions();
    localStorage.setItem(CONNECTED_KEY, userId);
    setConnectedUser(userId);
    setLoginMethod(detectLoginMethod(evmAddress, linkedSolanaAddress));
  }, [userId, evmAddress, linkedSolanaAddress, clearExternalSessions]);

  const beginStarknetSession = useCallback((session: StarknetSessionStart) => {
    localStorage.removeItem(CONNECTED_KEY);
    localStorage.removeItem(SOL_SESSION_KEY);
    localStorage.removeItem(SOL_LOGIN_KEY);
    setConnectedUser(null);
    setSolSession(null);
    localStorage.setItem(SN_SESSION_KEY, session.sessionToken);
    localStorage.setItem(SN_LOGIN_KEY, session.loginAddress);
    setSnSession({ token: session.sessionToken, loginAddress: session.loginAddress });
    setLoginMethod('starknet');
    setTradingAddress(session.tradingAddress);
    setWallet(session.wallet);
    setDeployed(true);
    setStage('done');
    setError(null);
  }, []);

  const beginSolanaSession = useCallback((session: SolanaSessionStart) => {
    localStorage.removeItem(CONNECTED_KEY);
    localStorage.removeItem(SN_SESSION_KEY);
    localStorage.removeItem(SN_LOGIN_KEY);
    setConnectedUser(null);
    setSnSession(null);
    localStorage.setItem(SOL_SESSION_KEY, session.sessionToken);
    localStorage.setItem(SOL_LOGIN_KEY, session.loginAddress);
    setSolSession({ token: session.sessionToken, loginAddress: session.loginAddress });
    setLoginMethod('solana');
    setTradingAddress(session.tradingAddress);
    setWallet(null);
    setDeployed(false);
    setStage('accounts');
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!requested) {
      setWallet(null);
      setTradingAddress(null);
      setError(null);
      if (!starknetLogin && !solanaLogin) setLoginMethod(null);
      return;
    }

    // Starknet extension login: wallet + trading are set in beginStarknetSession.
    if (starknetLogin) {
      let cancelled = false;
      (async () => {
        try {
          setStage('accounts');
          setLoginMethod('starknet');
          const account = await withBackoff(() => callApi<AccountResponse>('/api/wallet/starknet', {}, accessToken));
          if (cancelled) return;
          setTradingAddress(account.trading.address);

          if (wallet && BigInt(String(wallet.address)) === BigInt(snSession!.loginAddress)) {
            setDeployed(true);
            setStage('done');
            setError(null);
            void syncUser(accessToken, {
              signinMethod: 'starknet',
              address: snSession!.loginAddress,
              starknetWallet: snSession!.loginAddress,
              tradingAddress: account.trading.address,
            })
              .then(() => claimPendingReferral(accessToken))
              .catch((err) => console.warn('user sync failed', err));
            return;
          }

          setStage('starknet');
          const reconnected = await reconnectStarknetWallet(injectedWalletsRef.current);
          if (cancelled) return;
          if (!reconnected) {
            throw new Error('Reconnect your Starknet wallet (Bramble / OKX / Ready / Braavos / Argent) to continue');
          }
          if (BigInt(String(reconnected.address)) !== BigInt(snSession!.loginAddress)) {
            throw new Error('Connected wallet does not match the login address — connect the same account');
          }
          setWallet(reconnected);
          setDeployed(true);
          setStage('done');
          setError(null);
          void syncUser(accessToken, {
            signinMethod: 'starknet',
            address: snSession!.loginAddress,
            starknetWallet: snSession!.loginAddress,
            tradingAddress: account.trading.address,
          })
            .then(() => claimPendingReferral(accessToken))
            .catch((err) => console.warn('user sync failed', err));
        } catch (err) {
          console.error('Starknet wallet setup failed', err);
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    // Solana login and Privy email/EVM: generate/onboard Starknet funds wallet + trading.
    if (solanaLogin || (privyLogin && ready)) {
      let cancelled = false;
      (async () => {
        try {
          setStage('accounts');
          if (solanaLogin) setLoginMethod('solana');
          const account = await withBackoff(() => callApi<AccountResponse>('/api/wallet/starknet', {}, accessToken));
          if (cancelled) return;

          const method = solanaLogin
            ? 'solana'
            : detectLoginMethod(evmAddress, linkedSolanaAddress);

          // User signs to grant the app signer on first connect.
          for (const walletId of account.needsSigner) {
            await withBackoff(() =>
              updateWalletRef.current(walletId, { additional_signers: [{ signer_id: account.signerId }] }),
            );
            if (cancelled) return;
            // Persist as soon as the grant signature succeeds.
            void syncUser(accessToken, {
              signinMethod: method,
              email: solanaLogin ? null : privyEmail(user),
              address: solanaLogin
                ? solSession?.loginAddress ?? linkedSolanaAddress
                : method === 'evm'
                  ? evmAddress
                  : null,
              starknetWallet: account.wallet?.address ?? null,
              tradingAddress: account.trading.address,
            }).catch((err) => console.warn('user sync failed', err));
          }
          if (cancelled) return;
          if (!account.wallet) throw new Error('Missing Starknet wallet from server');

          setTradingAddress(account.trading.address);
          if (solanaLogin) setLoginMethod('solana');
          else if (!loginMethod || loginMethod === 'email' || loginMethod === 'evm' || loginMethod === 'solana') {
            setLoginMethod(method);
          }

          setStage('starknet');
          const result = await sdk.onboard({
            strategy: OnboardStrategy.Privy,
            accountPreset: accountPresets.argentXV050,
            deploy: 'never',
            privy: {
              resolve: async () => ({
                walletId: account.wallet!.id,
                publicKey: account.wallet!.publicKey,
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

          void syncUser(accessToken, {
            signinMethod: method,
            email: solanaLogin ? null : privyEmail(user),
            address: solanaLogin
              ? solSession?.loginAddress ?? linkedSolanaAddress
              : method === 'evm'
                ? evmAddress
                : null,
            starknetWallet: account.wallet.address,
            tradingAddress: account.trading.address,
          })
            .then(() => claimPendingReferral(accessToken))
            .catch((err) => console.warn('user sync failed', err));
        } catch (err) {
          console.error('Wallet setup failed', err);
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        }
      })();

      return () => {
        cancelled = true;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, requested, privyLogin, starknetLogin, solanaLogin, accessToken, attempt]);

  const handleLogout = useCallback(async () => {
    await wallet?.disconnect().catch(() => undefined);
    await disconnectStarknetWallet();
    localStorage.removeItem(CONNECTED_KEY);
    clearExternalSessions();
    setConnectedUser(null);
    setWallet(null);
    setTradingAddress(null);
    setLoginMethod(null);
    setError(null);
    if (authenticated) await logout();
  }, [wallet, logout, authenticated, clearExternalSessions]);

  const refreshDeployed = useCallback(async () => {
    if (wallet) setDeployed(await wallet.isDeployed());
  }, [wallet]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  const state = useMemo<WalletState>(() => {
    let status: WalletStatus;
    if (!starknetLogin && !solanaLogin && !ready) status = 'loading';
    else if (!requested) status = 'signed-out';
    else if (error) status = 'error';
    else if (wallet && tradingAddress) status = 'ready';
    else status = 'connecting';
    return {
      status,
      stage,
      wallet,
      address: wallet ? String(wallet.address) : snSession?.loginAddress ?? null,
      tradingAddress,
      evmAddress,
      solanaAddress,
      loginMethod,
      starknetLoginAddress: snSession?.loginAddress ?? null,
      deployed,
      refreshDeployed,
      error,
      login: () => setModalOpen(true),
      logout: handleLogout,
      retry,
      accessToken,
      beginStarknetSession,
      beginSolanaSession,
    };
  }, [
    ready,
    requested,
    starknetLogin,
    solanaLogin,
    error,
    wallet,
    tradingAddress,
    stage,
    evmAddress,
    solanaAddress,
    loginMethod,
    snSession,
    deployed,
    refreshDeployed,
    handleLogout,
    retry,
    accessToken,
    beginStarknetSession,
    beginSolanaSession,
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
        loginMethods: ['email', 'wallet'],
        appearance: { theme: 'dark', walletChainType: 'ethereum-only', accentColor: '#b8bcf9' },
        embeddedWallets: { ethereum: { createOnLogin: 'off' }, solana: { createOnLogin: 'off' } },
      }}
    >
      <GetStarknetProvider>
        <StarknetWalletBridge>{children}</StarknetWalletBridge>
      </GetStarknetProvider>
    </PrivyProvider>
  );
}

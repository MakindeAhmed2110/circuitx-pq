import {
  Amount,
  ChainId,
  Tx,
  fromAddress,
  type Call,
  type ExecuteOptions,
  type Token,
  type WalletInterface,
} from 'starkzap';
import {
  type Account,
  WalletAccountV6,
  RpcProvider,
  RpcError,
  CallData,
  cairo,
  num,
  uint256,
} from 'starknet';

const NETWORK = import.meta.env.VITE_STARKNET_NETWORK ?? 'mainnet';
const DEFAULT_RPC: Record<string, string> = {
  mainnet: 'https://api.zan.top/public/starknet-mainnet',
  sepolia: 'https://starknet-sepolia.drpc.org',
};
const LAST_WALLET_KEY = 'circuitx.sn.walletId';

type WalletV6Arg = Parameters<typeof WalletAccountV6.connect>[1];
export type SelectedStarknetWallet = {
  name?: string;
  icon?: string;
  features: Record<string, unknown>;
};

function rpcUrl(): string {
  return import.meta.env.VITE_STARKNET_RPC_URL ?? DEFAULT_RPC[NETWORK] ?? DEFAULT_RPC.mainnet;
}

export function rpcProvider(): RpcProvider {
  return new RpcProvider({ nodeUrl: rpcUrl(), specVersion: '0.9.0' });
}

/** Display name of the last connected extension wallet, e.g. "Bramble". */
export function lastStarknetWalletName(): string | null {
  try {
    return localStorage.getItem(LAST_WALLET_KEY);
  } catch {
    return null;
  }
}

function resolveProvider(account: Account): RpcProvider {
  const { provider } = account;
  if (provider instanceof RpcProvider) return provider;
  return rpcProvider();
}

const chainIdByProvider = new WeakMap<RpcProvider, Promise<ChainId>>();

function chainIdFor(provider: RpcProvider): Promise<ChainId> {
  let pending = chainIdByProvider.get(provider);
  if (!pending) {
    pending = provider.getChainId().then((id) => ChainId.fromFelt252(id));
    chainIdByProvider.set(provider, pending);
  }
  return pending;
}

function parseBalanceResult(result: string[]): bigint {
  if (result.length >= 2) {
    return uint256.uint256ToBN({ low: result[0], high: result[1] });
  }
  return num.toBigInt(result[0]);
}

async function erc20Balance(provider: RpcProvider, token: Token, owner: string): Promise<bigint> {
  const balanceOf = async (entrypoint: 'balance_of' | 'balanceOf') => {
    const result = await provider.callContract({
      contractAddress: token.address,
      entrypoint,
      calldata: [owner],
    });
    return parseBalanceResult(result);
  };

  try {
    return await balanceOf('balance_of');
  } catch (error) {
    if (error instanceof RpcError && error.isType('ENTRYPOINT_NOT_FOUND')) {
      return await balanceOf('balanceOf');
    }
    throw error;
  }
}

function buildTransferCalls(
  token: Token,
  transfers: { to: WalletInterface['address']; amount: Amount }[],
): Call[] {
  return transfers.map(({ to, amount }) => ({
    contractAddress: token.address,
    entrypoint: 'transfer',
    calldata: CallData.compile({
      recipient: to,
      amount: cairo.uint256(amount.toBase()),
    }),
  }));
}

async function submitTransaction(account: Account, provider: RpcProvider, calls: Call[]): Promise<Tx> {
  const { transaction_hash } = await account.execute(calls);
  const chainId = await chainIdFor(provider);
  return new Tx(transaction_hash, provider, chainId);
}

type LegacyStarknetWindow = {
  id?: string;
  name?: string;
  enable?: (options?: unknown) => Promise<string[]>;
  account?: Account;
  selectedAddress?: string;
  isConnected?: boolean;
};

function isOkxWallet(selected: { name?: string }): boolean {
  return (selected.name ?? '').toLowerCase().includes('okx');
}

function injectedOkxWindow(): LegacyStarknetWindow | null {
  const win = window as unknown as {
    starknet_okxwallet?: LegacyStarknetWindow;
    okxwallet?: { starknet?: LegacyStarknetWindow };
  };
  return win.starknet_okxwallet ?? win.okxwallet?.starknet ?? null;
}

async function connectWithFallback(
  selected: SelectedStarknetWallet,
  silentMode = false,
): Promise<Account> {
  const target = selected as unknown as WalletV6Arg;
  if (!isOkxWallet(selected)) {
    return WalletAccountV6.connect(rpcProvider(), target, undefined, undefined, silentMode);
  }

  try {
    return await WalletAccountV6.connect(rpcProvider(), target, undefined, undefined, silentMode);
  } catch (err) {
    if (silentMode) throw err;
    const okx = injectedOkxWindow();
    if (okx && typeof okx.enable === 'function' && !okx.isConnected) {
      await okx.enable();
    }
    if (okx?.account) return okx.account;
    throw err;
  }
}

export function wrapExternalStarknetWallet(account: Account): WalletInterface {
  const address = fromAddress(account.address);
  const provider = resolveProvider(account);

  const wallet = {
    address,

    async isDeployed() {
      return true;
    },

    async ensureReady() {
      // Browser extension accounts are already deployed on-chain.
    },

    async disconnect() {
      localStorage.removeItem(LAST_WALLET_KEY);
    },

    getAccount() {
      return account;
    },

    getProvider() {
      return resolveProvider(account);
    },

    async balanceOf(token: Token) {
      const balance = await erc20Balance(provider, token, address);
      return Amount.fromRaw(balance, token);
    },

    async transfer(
      token: Token,
      transfers: { to: WalletInterface['address']; amount: Amount }[],
      _options?: ExecuteOptions,
    ) {
      return submitTransaction(account, provider, buildTransferCalls(token, transfers));
    },

    async execute(calls: Call[], _options?: ExecuteOptions) {
      return submitTransaction(account, provider, calls);
    },

    async prepareSwap() {
      throw new Error('Use Spot → STRK (AVNU) to swap from an external Starknet wallet');
    },
  };

  return wallet as unknown as WalletInterface;
}

export async function reconnectExternalStarknetWallet(
  availableWallets: readonly SelectedStarknetWallet[],
): Promise<WalletInterface | null> {
  const savedName = localStorage.getItem(LAST_WALLET_KEY);
  const target =
    (savedName ? availableWallets.find((w) => w.name === savedName) : undefined) ??
    availableWallets[0];
  if (!target) return null;
  try {
    const account = await connectWithFallback(target, true);
    return account?.address ? wrapExternalStarknetWallet(account) : null;
  } catch {
    return null;
  }
}

export async function disconnectExternalStarknetWallet(): Promise<void> {
  localStorage.removeItem(LAST_WALLET_KEY);
}

export async function connectExternalStarknetWallet(
  selected: SelectedStarknetWallet,
): Promise<{
  wallet: WalletInterface;
  address: string;
  account: Account;
}> {
  const account = await connectWithFallback(selected, false);
  if (!account) throw new Error('No Starknet wallet selected');
  const address = account.address;
  if (!address) throw new Error('Wallet did not return an address');
  if (selected.name) localStorage.setItem(LAST_WALLET_KEY, selected.name);
  return { wallet: wrapExternalStarknetWallet(account), address, account };
}

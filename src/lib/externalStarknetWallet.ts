import { connect, disconnect } from '@starknet-io/get-starknet';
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
  WalletAccount,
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

function rpcUrl(): string {
  return import.meta.env.VITE_STARKNET_RPC_URL ?? DEFAULT_RPC[NETWORK] ?? DEFAULT_RPC.mainnet;
}

function rpcProvider(): RpcProvider {
  return new RpcProvider({ nodeUrl: rpcUrl(), specVersion: '0.9.0' });
}

function resolveProvider(account: Account): RpcProvider {
  const { provider } = account;
  if (provider instanceof RpcProvider) return provider;
  return rpcProvider();
}

let chainIdByProvider = new WeakMap<RpcProvider, Promise<ChainId>>();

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

type GetStarknetWallet = Parameters<typeof WalletAccount.connect>[1];

async function walletAccountFromModal(modalMode: 'alwaysAsk' | 'neverAsk'): Promise<Account | null> {
  const selected = await connect({
    modalMode,
    ...(modalMode === 'alwaysAsk' ? { modalTheme: 'dark' as const } : {}),
  });
  if (!selected) return null;

  const provider = rpcProvider();
  return WalletAccount.connect(provider, selected as GetStarknetWallet);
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
      try {
        await disconnect();
      } catch {
        // Ignore — wallet may already be disconnected.
      }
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
      throw new Error('Swaps from an external Starknet wallet are not supported yet — deposit USDC instead');
    },
  };

  return wallet as unknown as WalletInterface;
}

export async function reconnectExternalStarknetWallet(): Promise<WalletInterface | null> {
  try {
    const account = await walletAccountFromModal('neverAsk');
    return account ? wrapExternalStarknetWallet(account) : null;
  } catch {
    return null;
  }
}

export async function disconnectExternalStarknetWallet(): Promise<void> {
  try {
    await disconnect();
  } catch {
    // Ignore — wallet may already be disconnected.
  }
}

export async function connectExternalStarknetWallet(): Promise<{
  wallet: WalletInterface;
  address: string;
  account: Account;
}> {
  const account = await walletAccountFromModal('alwaysAsk');
  if (!account) throw new Error('No Starknet wallet selected');
  const address = account.address;
  if (!address) throw new Error('Wallet did not return an address');
  return { wallet: wrapExternalStarknetWallet(account), address, account };
}
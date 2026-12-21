import { WalletAccountV6, num } from 'starknet';
import type { WalletInterface } from 'starkzap';
import { WALLET_TOKENS, type WalletSymbol, type WalletToken } from '../hooks/useStarknetBalances';
import { rpcProvider } from './externalStarknetWallet';

export const STRK20_POOL_ADDRESS = '0x040337b1af3c663e86e333bab5a4b28da8d4652a15a69beee2b677776ffe812a';

export type Strk20AccountStatus = 'undeployed' | 'unregistered' | 'registered' | 'unknown';

/** Reads deployment + pool registration straight from chain, so no wallet disclosure prompt is needed. */
export async function fetchStrk20AccountStatus(address: string): Promise<Strk20AccountStatus> {
  const provider = rpcProvider();
  try {
    await provider.getClassHashAt(address);
  } catch (error) {
    if (errorCode(error) === 20 || /contract not found/i.test(rawMessage(error))) return 'undeployed';
    return 'unknown';
  }
  try {
    const [key] = await provider.callContract({
      contractAddress: STRK20_POOL_ADDRESS,
      entrypoint: 'get_public_key',
      calldata: [address],
    });
    return key && BigInt(key) !== 0n ? 'registered' : 'unregistered';
  } catch {
    return 'unknown';
  }
}

export type ShieldedSymbol = 'STRK' | 'USDC' | 'USDT' | 'WBTC';

const SHIELDED_SET = new Set<WalletSymbol>(['STRK', 'USDC', 'USDT', 'WBTC']);

export const SHIELDED_TOKENS: WalletToken[] = WALLET_TOKENS.filter((t) => SHIELDED_SET.has(t.symbol));

type Strk20CapableAccount = Pick<WalletAccountV6, 'strk20Balances' | 'strk20InvokeTransaction'>;

function getStrk20Account(wallet: WalletInterface | null): Strk20CapableAccount | null {
  if (!wallet) return null;
  try {
    const account = wallet.getAccount() as unknown as Partial<Strk20CapableAccount> | null;
    if (
      account &&
      typeof account.strk20Balances === 'function' &&
      typeof account.strk20InvokeTransaction === 'function'
    ) {
      return account as Strk20CapableAccount;
    }
  } catch {
    // Wallet does not expose a v6 account
  }
  return null;
}

export function supportsStrk20(wallet: WalletInterface | null): boolean {
  return getStrk20Account(wallet) !== null;
}

function canonicalAddress(address: string): string {
  try {
    return num.toHex(address).toLowerCase();
  } catch {
    return address.toLowerCase();
  }
}

function toRawHex(humanAmount: number, decimals: number): `0x${string}` {
  const fixed = humanAmount.toFixed(decimals);
  const [whole, frac = ''] = fixed.split('.');
  const digits = `${whole}${frac.padEnd(decimals, '0').slice(0, decimals)}`.replace(/^0+/, '') || '0';
  const raw = BigInt(digits);
  if (raw <= 0n) throw new Error('Enter an amount greater than 0');
  return `0x${raw.toString(16)}`;
}

function fromRawFelt(felt: string, decimals: number): number {
  try {
    const raw = BigInt(felt);
    if (raw === 0n) return 0;
    const divisor = 10 ** decimals;
    return Number(raw) / divisor;
  } catch {
    return 0;
  }
}

export type ShieldedBalances = Record<ShieldedSymbol, number>;

export type Strk20FetchResult =
  | { status: 'ready'; balances: ShieldedBalances }
  | { status: 'not_registered' }
  | { status: 'unsupported' }
  | { status: 'error'; message: string };

export async function fetchStrk20Balances(wallet: WalletInterface | null): Promise<Strk20FetchResult> {
  const account = getStrk20Account(wallet);
  if (!account) return { status: 'unsupported' };

  try {
    const tokenAddresses = SHIELDED_TOKENS.map((t) => t.token.address as `0x${string}`);
    const entries = await account.strk20Balances(tokenAddresses);

    const byAddr = new Map<string, WalletToken>();
    for (const t of SHIELDED_TOKENS) {
      byAddr.set(canonicalAddress(t.token.address), t);
    }

    const balances: ShieldedBalances = { STRK: 0, USDC: 0, USDT: 0, WBTC: 0 };
    for (const entry of entries ?? []) {
      const match = byAddr.get(canonicalAddress(entry.token));
      if (!match) continue;
      // Support both `balance` (types-js 0.10.4) and legacy `amount` just in case
      const raw = (entry as { balance?: string; amount?: string }).balance ?? (entry as { amount?: string }).amount ?? '0x0';
      balances[match.symbol as ShieldedSymbol] = fromRawFelt(raw, match.token.decimals);
    }

    return { status: 'ready', balances };
  } catch (error) {
    if (isNotActivated(error)) return { status: 'not_registered' };
    const msg = rawMessage(error);
    if (/not.?supported|unsupported|method not found|API_VERSION_NOT_SUPPORTED/i.test(msg)) {
      return { status: 'unsupported' };
    }
    return { status: 'error', message: explainStrk20Error(error) };
  }
}

export const ACTIVATE_HINT =
  'Private balances are not activated on this account yet. Activate them once (a small on-chain registration), then shield again.';

/** Thrown by shield/unshield; `needsActivation` means the UI should offer activation. */
export class Strk20Error extends Error {
  readonly needsActivation: boolean;
  constructor(message: string, needsActivation = false) {
    super(message);
    this.needsActivation = needsActivation;
  }
}

/** Wallet API errors arrive as `{ code, message, data }`, often without being an Error instance. */
function rawMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const { message, data } = error as { message?: unknown; data?: unknown };
    const parts = [message, typeof data === 'string' ? data : (data as { message?: unknown } | undefined)?.message]
      .filter((part): part is string => typeof part === 'string' && part.length > 0);
    if (parts.length) return parts.join(': ');
  }
  return String(error);
}

function isNotActivated(error: unknown): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  // 118 = Wallet API NOT_REGISTERED. A deposit into an unregistered account fails in the prover
  // with "Missing channel context" because the account's self channel was never opened.
  return (
    code === 118 ||
    /not registered|NOT_REGISTERED|channel context|activate private balances/i.test(rawMessage(error))
  );
}

function errorCode(error: unknown): unknown {
  return error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
}

export function explainStrk20Error(error: unknown): string {
  return toStrk20Error(error).message;
}

function toStrk20Error(error: unknown): Strk20Error {
  if (error instanceof Strk20Error) return error;
  if (isNotActivated(error)) return new Strk20Error(ACTIVATE_HINT, true);
  const message = rawMessage(error);
  const code = errorCode(error);
  if (code === 113 || /user (refused|rejected|denied)|USER_REFUSED/i.test(message)) {
    return new Strk20Error('Request cancelled in wallet.');
  }
  // Bramble hides prover failures behind UNKNOWN_ERROR (163); for a dapp deposit the usual cause is
  // an unregistered account, because Bramble only auto-registers shields started from its own UI.
  if (code === 163 || /wallet request failed/i.test(message)) {
    return new Strk20Error(`The wallet could not complete the request. ${ACTIVATE_HINT}`, true);
  }
  return new Strk20Error(message);
}

type Strk20Actions = Parameters<Strk20CapableAccount['strk20InvokeTransaction']>[0];

async function invoke(account: Strk20CapableAccount, actions: Strk20Actions): Promise<string> {
  try {
    const res = await account.strk20InvokeTransaction(actions);
    return res.transaction_hash;
  } catch (error) {
    console.error('[strk20] invoke failed', error);
    throw toStrk20Error(error);
  }
}

/** One-time pool registration (Wallet API 0.10.5 lone `register` action); opens the account's self channel. */
export async function activatePrivateBalances(wallet: WalletInterface | null): Promise<string> {
  const account = getStrk20Account(wallet);
  if (!account) throw new Strk20Error('Connected wallet does not support STRK20 private balances');
  try {
    const res = await account.strk20InvokeTransaction([{ type: 'register' }] as unknown as Strk20Actions);
    return res.transaction_hash;
  } catch (error) {
    console.error('[strk20] register failed', error);
    if (/already (registered|active)/i.test(rawMessage(error)) || errorCode(error) === 114) {
      throw new Strk20Error('Private balances are already active on this account. Try shielding again.');
    }
    const code = errorCode(error);
    throw new Strk20Error(`Wallet rejected the registration${code !== undefined ? ` (code ${String(code)})` : ''}: ${rawMessage(error)}`);
  }
}

export async function shieldToken(
  wallet: WalletInterface | null,
  token: WalletToken,
  humanAmount: number,
): Promise<string> {
  const account = getStrk20Account(wallet);
  if (!account) throw new Error('Connected wallet does not support STRK20 private balances');
  const amount = toRawHex(humanAmount, token.token.decimals);
  return invoke(account, [
    {
      type: 'deposit',
      token: token.token.address as `0x${string}`,
      amount,
    },
  ]);
}

export async function unshieldToken(
  wallet: WalletInterface | null,
  token: WalletToken,
  humanAmount: number,
  recipient: string,
): Promise<string> {
  const account = getStrk20Account(wallet);
  if (!account) throw new Error('Connected wallet does not support STRK20 private balances');
  const amount = toRawHex(humanAmount, token.token.decimals);
  return invoke(account, [
    {
      type: 'withdraw',
      token: token.token.address as `0x${string}`,
      amount,
      recipient: recipient as `0x${string}`,
    },
  ]);
}

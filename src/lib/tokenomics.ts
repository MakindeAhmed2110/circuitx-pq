import { hash } from 'starknet';
import { mainnetTokens } from 'starkzap';
import { avnuSpotAsset } from './avnuSpot';
import { rpcProvider } from './externalStarknetWallet';

export const CUIT_ADDRESS = avnuSpotAsset('CUIT')!.token.address;
export const STRK_ADDRESS = mainnetTokens.STRK.address;
export const TEAM_WALLET = '0x07af681344d77c308815e1f1f9f63e3cfe987d86903c74b2dfec5f8376ce46ca';
export const BUYBACK_POT_WALLET = '0x02dAE1718f0E37cC920e9304d566266D8FF2A20F1C1771099721A71c2f55bb44';

export const BUYBACK_TXS = [
  '0x3e35cb5298821e310d22adeb19ac9e4813a8a7fbb4ebd61a82433a16f8ea26',
  '0x608ae79bdcf7257e5d952eb223c3cf0a547ed48a6c703abc25388a3b20270dd',
  '0x73f06ff712e4828c1044d984fc324e24edb67344338bb7bae7a6fbf9bfff863',
  '0x7f7faf2f52ffaf316aa79ca663a9f2aedf1b2bd8073378d8baa0c49fb3d465c',
  '0x475616a4101e111a5e1f0a78920455037b445b43e7bcf9c0b2acc8474cd4043',
  '0x69fdd516ed2652a17c8452f2fd992e4e38446a9f37431bbc72e04f307f6df8f',
  '0x5c40727c125f361debb5f66ba301e277ad2bbc5681bf535c4b0831b74fc5596',
  '0x61212ad4ab1e9c8a0e9755f79802d84c427ea5805dd09ce8edb8960c74b098f',
] as const;

/** Announced figures; shown until (or if) the on-chain read fails. */
export const ANNOUNCED_BUYBACK_STRK = 30_500;
export const RECORDED_VOLUME_USD = 1_000_000;
export const VOLUME_ANNOUNCEMENT_URL = 'https://x.com/circuitxtrade/status/2132762202700644406';

const TRANSFER_KEY = BigInt(hash.getSelectorFromName('Transfer'));
/** Starknet fee collector; fee transfers are not part of the buyback spend. */
const FEE_COLLECTOR = BigInt('0x01176a1bd84444c89232ec27754698e5d2e7e1a7f1539f12027f28b23ec9f3d8');

export interface BuybackTx {
  hash: string;
  buyer: string;
  timestamp: number | null;
  strkSpent: number;
  cuitBought: number;
}

export interface TokenomicsSnapshot {
  totalSupply: number;
  teamBalance: number;
  potBalance: number | null;
  potIsTeamWallet: boolean;
  buybacks: BuybackTx[];
  failedTxs: number;
}

function same(a: string | bigint, b: string | bigint): boolean {
  return BigInt(a) === BigInt(b);
}

function fromWad(value: bigint): number {
  return Number(value / 10n ** 12n) / 1e6;
}

function u256(low: string | undefined, high: string | undefined): bigint {
  return BigInt(low ?? 0) + (BigInt(high ?? 0) << 128n);
}

async function callU256(contract: string, entrypoints: string[], calldata: string[] = []): Promise<bigint> {
  const provider = rpcProvider();
  let lastError: unknown;
  for (const entrypoint of entrypoints) {
    try {
      const out = await provider.callContract({ contractAddress: contract, entrypoint, calldata });
      return u256(out[0], out[1]);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export function balanceOf(token: string, owner: string): Promise<bigint> {
  return callU256(token, ['balance_of', 'balanceOf'], [owner]);
}

interface Transfer {
  token: bigint;
  from: bigint;
  to: bigint;
  amount: bigint;
}

function transfers(events: Array<{ from_address: string; keys: string[]; data: string[] }>): Transfer[] {
  const out: Transfer[] = [];
  for (const event of events) {
    if (!event.keys.length || BigInt(event.keys[0]) !== TRANSFER_KEY) continue;
    const token = BigInt(event.from_address);
    if (event.keys.length >= 3) {
      out.push({ token, from: BigInt(event.keys[1]), to: BigInt(event.keys[2]), amount: u256(event.data[0], event.data[1]) });
    } else if (event.data.length >= 3) {
      out.push({ token, from: BigInt(event.data[0]), to: BigInt(event.data[1]), amount: u256(event.data[2], event.data[3]) });
    }
  }
  return out;
}

async function readBuyback(txHash: string): Promise<BuybackTx> {
  const provider = rpcProvider();
  const [tx, receipt] = await Promise.all([
    provider.getTransactionByHash(txHash),
    provider.getTransactionReceipt(txHash),
  ]);
  const buyer = (tx as { sender_address?: string }).sender_address;
  if (!buyer) throw new Error('No sender');
  const raw = receipt as unknown as {
    events?: Array<{ from_address: string; keys: string[]; data: string[] }>;
    block_number?: number;
  };
  const buyerId = BigInt(buyer);
  const potId = BigInt(BUYBACK_POT_WALLET);
  const teamId = BigInt(TEAM_WALLET);
  const actors = new Set([buyerId, potId, teamId]);
  const strk = BigInt(STRK_ADDRESS);
  const cuit = BigInt(CUIT_ADDRESS);
  const allTransfers = transfers(raw.events ?? []);

  let strkSpent = 0n;
  let cuitBought = 0n;
  for (const t of allTransfers) {
    if (t.token === strk && actors.has(t.from) && !actors.has(t.to) && t.to !== FEE_COLLECTOR) strkSpent += t.amount;
    if (t.token === cuit && actors.has(t.to) && !actors.has(t.from)) cuitBought += t.amount;
  }
  if (strkSpent === 0n) {
    for (const t of allTransfers) {
      if (t.token === strk && t.to !== FEE_COLLECTOR && t.amount > strkSpent) strkSpent = t.amount;
    }
  }
  if (cuitBought === 0n) {
    for (const t of allTransfers) {
      if (t.token === cuit && t.amount > cuitBought) cuitBought = t.amount;
    }
  }
  let timestamp: number | null = null;
  if (typeof raw.block_number === 'number') {
    try {
      const block = await provider.getBlockWithTxHashes(raw.block_number);
      timestamp = (block as { timestamp?: number }).timestamp ?? null;
    } catch {
      timestamp = null;
    }
  }
  return { hash: txHash, buyer, timestamp, strkSpent: fromWad(strkSpent), cuitBought: fromWad(cuitBought) };
}

export async function loadTokenomics(): Promise<TokenomicsSnapshot> {
  const [supply, team, pot, ...txResults] = await Promise.allSettled([
    callU256(CUIT_ADDRESS, ['total_supply', 'totalSupply']),
    balanceOf(CUIT_ADDRESS, TEAM_WALLET),
    balanceOf(CUIT_ADDRESS, BUYBACK_POT_WALLET),
    ...BUYBACK_TXS.map(readBuyback),
  ]);
  if (supply.status !== 'fulfilled') throw supply.reason;

  const buybacks = txResults
    .filter((r): r is PromiseFulfilledResult<BuybackTx> => r.status === 'fulfilled')
    .map((r) => r.value)
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));

  return {
    totalSupply: fromWad(supply.value),
    teamBalance: team.status === 'fulfilled' ? fromWad(team.value) : 0,
    potBalance: pot.status === 'fulfilled' ? fromWad(pot.value) : null,
    potIsTeamWallet: same(BUYBACK_POT_WALLET, TEAM_WALLET),
    buybacks,
    failedTxs: BUYBACK_TXS.length - buybacks.length,
  };
}

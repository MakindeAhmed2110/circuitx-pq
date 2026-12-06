import { mainnetTokens, type FeeMode, type WalletInterface } from 'starkzap';

/** STRK kept back for gas when the account pays its own fees. */
export const STRK_GAS_RESERVE = 1;
/** USDC kept back for gas when fees go through the AVNU paymaster. */
export const USDC_GAS_RESERVE = 0.5;

export type GasToken = 'STRK' | 'USDC';

export interface GasPlan {
  token: GasToken;
  feeMode: FeeMode;
}

/** Pays gas in STRK when the account has enough, otherwise in USDC through the AVNU paymaster. */
export function gasPlan(balances: { STRK: number | null; USDC: number | null }): GasPlan | null {
  if ((balances.STRK ?? 0) >= STRK_GAS_RESERVE) return { token: 'STRK', feeMode: 'user_pays' };
  if ((balances.USDC ?? 0) >= USDC_GAS_RESERVE) {
    return { token: 'USDC', feeMode: { type: 'paymaster', gasToken: mainnetTokens.USDC.address } };
  }
  return null;
}

export function gasReserve(plan: GasPlan | null, symbol: string): number {
  if (!plan || plan.token !== symbol) return 0;
  return plan.token === 'STRK' ? STRK_GAS_RESERVE : USDC_GAS_RESERVE;
}

/**
 * Paymaster transactions deploy the account atomically with the first call; self-paid ones need
 * the account deployed beforehand.
 */
export async function prepareAccount(wallet: WalletInterface, plan: GasPlan, onStep?: (label: string) => void) {
  if (plan.feeMode !== 'user_pays' || (await wallet.isDeployed())) return;
  onStep?.('Activating your Starknet account');
  await wallet.ensureReady({ deploy: 'if_needed', feeMode: plan.feeMode });
}

export const NO_GAS_MESSAGE = `Add at least ${STRK_GAS_RESERVE} STRK or ${USDC_GAS_RESERVE} USDC for network fees`;

import { fromAddress, mainnetTokens, type FeeMode, type WalletInterface } from 'starkzap';

/** STRK kept back for gas when the account pays its own fees. */
export const STRK_GAS_RESERVE = 1;
/** USDC kept back for gas when fees go through the AVNU paymaster. */
export const USDC_GAS_RESERVE = 0.5;

export type GasToken = 'STRK' | 'USDC';

export interface GasPlan {
  token: GasToken;
  feeMode: FeeMode;
}

/** Canonical felt hex so AVNU paymaster token checks match their supported list. */
function paymasterToken(address: string) {
  return fromAddress(`0x${BigInt(address).toString(16)}`);
}

/** Pays gas in STRK when the account has enough, otherwise in USDC through the AVNU paymaster. */
export function gasPlan(balances: { STRK: number | null; USDC: number | null }): GasPlan | null {
  if ((balances.STRK ?? 0) >= STRK_GAS_RESERVE) return { token: 'STRK', feeMode: 'user_pays' };
  if ((balances.USDC ?? 0) >= USDC_GAS_RESERVE) {
    return {
      token: 'USDC',
      feeMode: { type: 'paymaster', gasToken: paymasterToken(mainnetTokens.USDC.address) },
    };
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

/**
 * starknet.js estimates invoke fees with `skipValidate: true`, so the L2 gas bound leaves out the
 * account's `__validate__` and the Argent account then fails validation with "Out of gas".
 * Self-paid invokes are re-estimated with validation and given headroom on L2 gas.
 */
export function includeValidationInFees(wallet: WalletInterface) {
  const account = wallet.getAccount();
  const execute = account.execute.bind(account);
  const patched: typeof account.execute = async (calls, details = {}) => {
    if (details.resourceBounds) return execute(calls, details);
    const { resourceBounds } = await account.estimateInvokeFee(calls, { ...details, skipValidate: false });
    const l2 = resourceBounds.l2_gas;
    return execute(calls, {
      ...details,
      resourceBounds: {
        ...resourceBounds,
        l2_gas: { ...l2, max_amount: (l2.max_amount * L2_GAS_HEADROOM_NUM) / L2_GAS_HEADROOM_DEN },
      },
    });
  };
  account.execute = patched;
}

const L2_GAS_HEADROOM_NUM = 3n;
const L2_GAS_HEADROOM_DEN = 2n;

export const NO_GAS_MESSAGE = `Add at least ${STRK_GAS_RESERVE} STRK or ${USDC_GAS_RESERVE} USDC for network fees`;

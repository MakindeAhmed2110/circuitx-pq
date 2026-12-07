import { ExchangeClient, HttpTransport } from '@nktkas/hyperliquid';
import type { Wallet } from '@privy-io/node';
import { HttpError, readJson, withErrors } from './http.js';
import { authenticate, privy, requireWallet, walletAuthorization } from './privy.js';

type Hex = `0x${string}`;
type OrderParams = Parameters<ExchangeClient['order']>[0];
type CancelParams = Parameters<ExchangeClient['cancel']>[0];
type LeverageParams = Parameters<ExchangeClient['updateLeverage']>[0];
type TransferParams = Parameters<ExchangeClient['usdClassTransfer']>[0];
type SignTypedDataInput = Parameters<
  ReturnType<ReturnType<ReturnType<typeof privy>['wallets']>['ethereum']>['signTypedData']
>[1];

const ARBITRUM_CHAIN_ID: Hex = '0xa4b1';
const isTestnet = process.env.HYPERLIQUID_NETWORK === 'testnet';

// JSON round-trip drops bigints and undefined fields that Privy's typed-data endpoint rejects.
function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

const DOMAIN_FIELDS = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
];

function domainType(domain: Record<string, unknown>) {
  return DOMAIN_FIELDS.filter((field) => domain[field.name] !== undefined);
}

function privySigner(wallet: Wallet) {
  return {
    address: wallet.address as Hex,
    async signTypedData(params: {
      domain: Record<string, unknown>;
      types: Record<string, readonly { name: string; type: string }[]>;
      primaryType: string;
      message: Record<string, unknown>;
    }): Promise<Hex> {
      const { signature } = await privy()
        .wallets()
        .ethereum()
        .signTypedData(wallet.id, {
          params: {
            typed_data: jsonSafe({
              domain: params.domain,
              types: { EIP712Domain: domainType(params.domain), ...params.types },
              primary_type: params.primaryType,
              message: params.message,
            }),
          },
          authorization_context: walletAuthorization(),
        } as SignTypedDataInput);
      return signature as Hex;
    },
  };
}

function asRecord(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, `${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const handleExchange = withErrors(async (request) => {
  const session = await authenticate(request);
  const body = await readJson(request);
  const params = asRecord(body.params ?? {}, 'params');
  const wallet = await requireWallet(session, 'ethereum');

  const exchange = new ExchangeClient({
    transport: new HttpTransport({ isTestnet }),
    wallet: privySigner(wallet),
    signatureChainId: ARBITRUM_CHAIN_ID,
  });

  try {
    switch (body.type) {
      case 'order': {
        if (!Array.isArray(params.orders) || params.orders.length === 0 || params.orders.length > 3) {
          throw new HttpError(400, 'orders must contain 1 to 3 orders');
        }
        return await exchange.order({
          orders: params.orders as OrderParams['orders'],
          grouping: (params.grouping as OrderParams['grouping']) ?? 'na',
        });
      }
      case 'cancel':
        return await exchange.cancel({ cancels: params.cancels as CancelParams['cancels'] });
      case 'updateLeverage':
        return await exchange.updateLeverage({
          asset: params.asset as LeverageParams['asset'],
          isCross: params.isCross as LeverageParams['isCross'],
          leverage: params.leverage as LeverageParams['leverage'],
        });
      case 'usdClassTransfer':
        return await exchange.usdClassTransfer({
          amount: String(params.amount),
          toPerp: Boolean(params.toPerp),
        } as TransferParams);
      case 'withdraw':
        // Withdrawals always land on the user's own trading address on Arbitrum.
        return await exchange.withdraw3({ destination: wallet.address as Hex, amount: String(params.amount) });
      default:
        throw new HttpError(400, 'Unsupported action');
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, errorMessage(error));
  }
});

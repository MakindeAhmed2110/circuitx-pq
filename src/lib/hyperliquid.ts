import { HttpTransport, InfoClient, SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid';

export const info = new InfoClient({ transport: new HttpTransport() });
export const subscriptions = new SubscriptionClient({ transport: new WebSocketTransport() });

export const MAX_PRICE_DECIMALS = 6;
const MAX_SIG_FIGS = 5;

/** Hyperliquid accepts at most 5 significant figures and (6 - szDecimals) decimals for perp prices. */
export function roundPrice(price: number, szDecimals: number): string {
  if (!Number.isFinite(price) || price <= 0) return '0';
  if (Number.isInteger(price) && price >= 10 ** (MAX_SIG_FIGS - 1)) return String(price);
  const decimals = Math.max(0, MAX_PRICE_DECIMALS - szDecimals);
  const sig = Number(price.toPrecision(MAX_SIG_FIGS));
  return trimZeros(sig.toFixed(decimals));
}

export function roundSize(size: number, szDecimals: number): string {
  const factor = 10 ** szDecimals;
  return trimZeros((Math.floor(size * factor) / factor).toFixed(szDecimals));
}

function trimZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

export function marketToCoin(market: string): string {
  return market.replace(/-USD$/i, '').toUpperCase();
}

export function coinToMarket(coin: string): string {
  return `${coin}-USD`;
}

export function coinIcon(coin: string): string {
  return `https://app.hyperliquid.xyz/coins/${coin}.svg`;
}

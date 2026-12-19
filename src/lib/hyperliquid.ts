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
  // Epsilon keeps float error (e.g. 2.3 * 100 = 229.999…) from dropping a whole tick.
  return trimZeros((Math.floor(size * factor + 1e-9) / factor).toFixed(szDecimals));
}

function trimZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

export const DEFAULT_MARKET = 'STRK-USD';

export function marketToCoin(market: string): string {
  const coin = market.replace(/-USD$/i, '');
  const split = coin.indexOf(':');
  return split === -1 ? coin.toUpperCase() : `${coin.slice(0, split).toLowerCase()}:${coin.slice(split + 1).toUpperCase()}`;
}

/** Display ticker, without a builder dex prefix. */
export function coinSymbol(coin: string): string {
  return coin.slice(coin.indexOf(':') + 1);
}

export function coinToMarket(coin: string): string {
  return `${coin}-USD`;
}

/** Default Starknet spot pair (AVNU). */
export const DEFAULT_SPOT_MARKET = 'STRK-USDC';

/** Spot routes use `STRK-USDC`. Canonical PURR is `PURR/USDC`; other books are `@<index>`. */
export function spotToMarket(symbol: string): string {
  return `${symbol}-USDC`;
}

export function marketToSpot(market: string): { symbol: string } | null {
  const match = /^(.+)-USDC$/i.exec(market);
  return match ? { symbol: match[1].toUpperCase() } : null;
}

/**
 * Hyperliquid CDN icons are keyed by the underlying ticker (BTC.svg), not Unit / bridge
 * wrappers (UBTC.svg). Missing paths return the SPA HTML shell with HTTP 200, so `<img>`
 * shows a blank circle unless we alias first.
 */
const ICON_ALIASES: Record<string, string> = {
  UBTC: 'BTC',
  UETH: 'ETH',
  USOL: 'SOL',
  UFART: 'FARTCOIN',
  UPUMP: 'PUMP',
  UBONK: 'BONK',
  UDOGE: 'DOGE',
  UAVAX: 'AVAX',
  UZEC: 'ZEC',
  UENA: 'ENA',
  UXPL: 'XPL',
  UWLD: 'WLD',
  UMON: 'MON',
  UVIRT: 'VIRTUAL',
  UUUSPX: 'SPX',
  UANSEM: 'ANSEM',
  USDT0: 'USDT',
  ONEAR: 'NEAR',
  HXMR: 'XMR',
};

/** Underlying ticker used for icon CDNs (aliases Unit / bridge wrappers). */
export function iconSymbol(coin: string): string {
  const symbol = coinSymbol(coin);
  return ICON_ALIASES[symbol] ?? symbol;
}

/** Same-origin proxy — Hyperliquid CDN has no CORS, which breaks `<img crossOrigin>` + exports. */
export function coinIcon(coin: string): string {
  return `/coins/${iconSymbol(coin)}.svg`;
}

/** CoinMarketCap logo proxy — used when Hyperliquid has no SVG (or is slow). */
export function cmcIcon(coin: string): string {
  return `/api/cmc/logo?symbol=${encodeURIComponent(iconSymbol(coin))}`;
}

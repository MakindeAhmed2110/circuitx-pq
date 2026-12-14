import { mainnetTokens, type Token } from 'starkzap';

export type AvnuSpotSymbol = 'STRK' | 'EKUBO' | 'STRKBTC' | 'LAUNCHY' | 'CUIT' | 'DREAMS';

export interface AvnuSpotAsset {
  /** Route / lookup key, uppercase. */
  symbol: AvnuSpotSymbol;
  /** Ticker shown in the UI. */
  display: string;
  name: string;
  token: Token;
  displayDecimals: number;
  /** CoinMarketCap id when the asset is listed. */
  cmcId?: number;
  logoUrl: string;
}

function address(hex: string): Token['address'] {
  return `0x${BigInt(hex).toString(16).padStart(64, '0')}` as Token['address'];
}

function token(name: string, symbol: string, hex: string, decimals: number, logoUrl: string): Token {
  return {
    name,
    symbol,
    address: address(hex),
    decimals,
    metadata: { logoUrl: new URL(logoUrl) },
  };
}

export const AVNU_SPOT_ASSETS: AvnuSpotAsset[] = [
  {
    symbol: 'STRK',
    display: 'STRK',
    name: 'Starknet',
    token: mainnetTokens.STRK,
    displayDecimals: 2,
    cmcId: 22691,
    logoUrl: 'https://assets.coingecko.com/coins/images/26433/small/starknet.png',
  },
  {
    symbol: 'EKUBO',
    display: 'EKUBO',
    name: 'Ekubo Protocol',
    token: mainnetTokens.EKUBO ?? token(
      'Ekubo Protocol',
      'EKUBO',
      '0x75afe6402ad5a5c20dd25e10ec3b3986acaa647b77e4ae24b0cbc9a54a27a87',
      18,
      'https://assets.coingecko.com/coins/images/37715/standard/135474885.png',
    ),
    displayDecimals: 2,
    cmcId: 32416,
    logoUrl: 'https://assets.coingecko.com/coins/images/37715/standard/135474885.png',
  },
  {
    symbol: 'STRKBTC',
    display: 'strkBTC',
    name: 'strkBTC',
    token: token(
      'strkBTC',
      'strkBTC',
      '0x0787150e306e6eae6e3f79dea881770e8bbff2c1b8eb490f969669ee945b3135',
      8,
      'https://raw.githubusercontent.com/avnu-labs/tokens/refs/heads/main/images/strkBTC.svg',
    ),
    displayDecimals: 6,
    logoUrl: 'https://raw.githubusercontent.com/avnu-labs/tokens/refs/heads/main/images/strkBTC.svg',
  },
  {
    symbol: 'LAUNCHY',
    display: 'LAUNCHY',
    name: 'Launchy',
    token: token(
      'Launchy',
      'Launchy',
      '0x3663d816450fa6d639d9d3e0b72187007d733266d70fc507a20671c32a7bfd1',
      18,
      'https://bccmhqyawasrynpraxix.supabase.co/storage/v1/object/public/token-logos/sb21b55fc0855a9d8a54c79aabb063b9b266017c83dcbf55242b73afd00cedf443f',
    ),
    displayDecimals: 2,
    logoUrl:
      'https://bccmhqyawasrynpraxix.supabase.co/storage/v1/object/public/token-logos/sb21b55fc0855a9d8a54c79aabb063b9b266017c83dcbf55242b73afd00cedf443f',
  },
  {
    symbol: 'CUIT',
    display: 'CUIT',
    name: 'CircuitX',
    token: token(
      'CircuitX',
      'CUIT',
      '0x55a95cc3931a0cbc5ec3dbab8e453e2154843d1f3b4ff707edb0af2dba36c07',
      18,
      'https://starklaunchy.fun/api/assets/token-logos/sb2027147b367f63f029e9ae8adbe588f545f531738d3ea063c5d52248307466cff',
    ),
    displayDecimals: 2,
    logoUrl:
      'https://starklaunchy.fun/api/assets/token-logos/sb2027147b367f63f029e9ae8adbe588f545f531738d3ea063c5d52248307466cff',
  },
  {
    symbol: 'DREAMS',
    display: 'DREAMS',
    name: 'Daydreams',
    token: token(
      'Daydreams',
      'dreams',
      '0x4fcaf2a7b4a072fe57c59beee807322d34ed65000d78611c909a46fead07fb1',
      6,
      'https://assets.coingecko.com/coins/images/53838/standard/ddpfp.png',
    ),
    displayDecimals: 2,
    logoUrl: 'https://assets.coingecko.com/coins/images/53838/standard/ddpfp.png',
  },
];

const BY_SYMBOL = new Map(AVNU_SPOT_ASSETS.map((asset) => [asset.symbol, asset]));

export function avnuSpotAsset(symbol: string | undefined | null): AvnuSpotAsset | undefined {
  if (!symbol) return undefined;
  return BY_SYMBOL.get(symbol.toUpperCase() as AvnuSpotSymbol);
}

export function avnuSpotDisplay(symbol: string): string {
  return avnuSpotAsset(symbol)?.display ?? symbol;
}

export function isAvnuSpotSymbol(symbol: string): boolean {
  return BY_SYMBOL.has(symbol.toUpperCase() as AvnuSpotSymbol);
}

export function avnuLogo(symbol: string): string | undefined {
  return avnuSpotAsset(symbol)?.logoUrl;
}

/** Chart decimals so small Starknet spot prices stay readable. */
export function avnuPricePrecision(px: number): number {
  const abs = Math.abs(px);
  if (!abs) return 6;
  if (abs >= 1000) return 2;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 6;
  return 8;
}

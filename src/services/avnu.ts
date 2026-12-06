const AVNU_TOKENS_URL = 'https://starknet.api.avnu.fi/v1/starknet/tokens';

interface AvnuToken {
  address: string;
  logoUri: string | null;
}

const logos = new Map<string, Promise<string | null>>();

function sameAddress(a: string, b: string): boolean {
  try {
    return BigInt(a) === BigInt(b);
  } catch {
    return false;
  }
}

async function fetchLogo(address: string): Promise<string | null> {
  const params = new URLSearchParams({ search: address, page: '0', size: '5' });
  const response = await fetch(`${AVNU_TOKENS_URL}?${params}`);
  if (!response.ok) throw new Error(`avnu tokens: ${response.status}`);
  const data = (await response.json()) as { content: AvnuToken[] };
  return data.content.find((t) => sameAddress(t.address, address))?.logoUri ?? null;
}

/** Logo for a Starknet token contract, from avnu's verified token list. Cached per address. */
export function tokenLogo(address: string): Promise<string | null> {
  const key = BigInt(address).toString(16);
  let logo = logos.get(key);
  if (!logo) {
    logo = fetchLogo(address).catch(() => {
      logos.delete(key);
      return null;
    });
    logos.set(key, logo);
  }
  return logo;
}

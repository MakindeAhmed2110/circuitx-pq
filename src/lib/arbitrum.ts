import { createPublicClient, erc20Abi, formatUnits, http } from 'viem';
import { arbitrum } from 'viem/chains';

const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';

const client = createPublicClient({
  chain: arbitrum,
  transport: http(import.meta.env.VITE_ARBITRUM_RPC_URL ?? 'https://arb1.arbitrum.io/rpc'),
});

export async function arbitrumEthBalance(owner: `0x${string}`): Promise<number> {
  return Number(formatUnits(await client.getBalance({ address: owner }), 18));
}

export async function arbitrumUsdcBalance(owner: `0x${string}`): Promise<number> {
  const raw = await client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
  return Number(formatUnits(raw, 6));
}

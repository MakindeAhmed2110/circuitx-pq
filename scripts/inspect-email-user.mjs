// Read-only: lists every Privy wallet for an email login with Hyperliquid + Arbitrum balances.
// Usage: node --env-file=.env scripts/inspect-email-user.mjs someone@example.com
import { PrivyClient } from '@privy-io/node';
import postgres from 'postgres';

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!email.includes('@')) {
  console.error('Pass an email address');
  process.exit(1);
}

const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';

async function hl(type, user, extra = {}) {
  const res = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type, user, ...extra }),
  });
  return res.json();
}

async function arb(method, params) {
  const res = await fetch(process.env.ARBITRUM_RPC_URL || 'https://arb1.arbitrum.io/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return (await res.json()).result ?? '0x0';
}

const url = process.env.SUPABASE_DIRECT_CONNECTION_STRING_URL || process.env.DATABASE_URL;
const sql = postgres(url, { ssl: 'require', prepare: false });
const rows = await sql`
  select external_id, signin_method, privy_user_id, starknet_wallet, trading_address, created_at, last_signin_at
  from public.app_users where lower(coalesce(email, '')) = ${email}
`;
await sql.end();
console.log('app_users rows:', JSON.stringify(rows, null, 2));

const privy = new PrivyClient({ appId: process.env.PRIVY_APP_ID, appSecret: process.env.PRIVY_APP_SECRET });
const userIds = new Set(rows.map((r) => r.privy_user_id).filter(Boolean));
try {
  const user = await privy.users().getByEmailAddress({ address: email });
  userIds.add(user.id);
} catch (error) {
  console.log('Privy getByEmailAddress failed:', error instanceof Error ? error.message : error);
}
console.log('Privy user ids:', [...userIds]);

const storedTrading = new Set(rows.map((r) => r.trading_address?.toLowerCase()).filter(Boolean));

for (const userId of userIds) {
  for (const chainType of ['ethereum', 'starknet']) {
    let first = true;
    for await (const wallet of privy.wallets().list({ user_id: userId, chain_type: chainType })) {
      const createdMs = wallet.created_at < 1e12 ? wallet.created_at * 1000 : wallet.created_at;
      const tags = [
        first ? 'APP PICKS THIS' : null,
        storedTrading.has(wallet.address.toLowerCase()) ? 'STORED IN DB' : null,
      ].filter(Boolean).join(', ');
      first = false;
      let detail = '';
      if (chainType === 'ethereum') {
        const [spot, perp, fills, ledger, usdcRaw, ethRaw] = await Promise.all([
          hl('spotClearinghouseState', wallet.address),
          hl('clearinghouseState', wallet.address),
          hl('userFills', wallet.address),
          hl('userNonFundingLedgerUpdates', wallet.address, { startTime: 0 }),
          arb('eth_call', [{ to: ARB_USDC, data: `0x70a08231${wallet.address.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest']),
          arb('eth_getBalance', [wallet.address, 'latest']),
        ]);
        const spotText = (spot.balances ?? []).map((b) => `${b.coin}:${b.total}`).join(', ') || 'none';
        detail =
          `  HL spot[${spotText}] perp=${perp.marginSummary?.accountValue ?? '0'} positions=${perp.assetPositions?.length ?? 0}` +
          ` fills=${fills.length} ledger=${ledger.length}` +
          ` | ARB USDC=${Number(BigInt(usdcRaw)) / 1e6} ETH=${Number(BigInt(ethRaw)) / 1e18}` +
          ` signers=${wallet.additional_signers.length}`;
      }
      console.log(`\n[${chainType}] ${new Date(createdMs).toISOString()}  ${wallet.id}  ${wallet.address}${tags ? `  <${tags}>` : ''}`);
      if (detail) console.log(detail);
    }
  }
}

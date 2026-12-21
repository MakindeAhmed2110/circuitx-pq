// Finds orphaned Privy trading wallets for a login and re-links app_users.trading_address.
// Dry run:  node --env-file=.env scripts/relink-trading-wallet.mjs
// Apply:    node --env-file=.env scripts/relink-trading-wallet.mjs --apply 0xOriginalWallet
import { PrivyClient } from '@privy-io/node';
import postgres from 'postgres';

const EXTERNAL_ID = 'starknet:0x2f6b5e95c55681dee1df5e13a0b16798e3c41d7422601195ea7a80900f098a1';
const WINDOW_START = Date.parse('2026-12-19T15:00:00Z');
const WINDOW_END = Date.parse('2026-12-19T16:30:00Z');

const applyIndex = process.argv.indexOf('--apply');
const applyAddress = applyIndex === -1 ? null : process.argv[applyIndex + 1];

async function hl(type, user, extra = {}) {
  const res = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type, user, ...extra }),
  });
  return res.json();
}

const url = process.env.SUPABASE_DIRECT_CONNECTION_STRING_URL || process.env.DATABASE_URL;
const sql = postgres(url, { ssl: 'require', prepare: false });

if (applyAddress) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(applyAddress)) {
    console.error('Pass a valid 0x EVM address after --apply');
    process.exit(1);
  }
  const updated = await sql`
    update public.app_users
    set trading_address = ${applyAddress}, updated_at = now()
    where external_id = ${EXTERNAL_ID}
    returning external_id, trading_address
  `;
  console.log('DB UPDATED:', updated);
  await sql.end();
  process.exit(0);
}

const [current] = await sql`select trading_address from public.app_users where external_id = ${EXTERNAL_ID}`;
console.log('Current trading_address:', current?.trading_address ?? '(none)');
await sql.end();

const privy = new PrivyClient({ appId: process.env.PRIVY_APP_ID, appSecret: process.env.PRIVY_APP_SECRET });
let scanned = 0;
const candidates = [];
for await (const wallet of privy.wallets().list({ chain_type: 'ethereum' })) {
  scanned++;
  const createdMs = wallet.created_at < 1e12 ? wallet.created_at * 1000 : wallet.created_at;
  if (createdMs >= WINDOW_START && createdMs <= WINDOW_END) candidates.push({ wallet, createdMs });
}
console.log(`Scanned ${scanned} Privy ethereum wallets, ${candidates.length} created in the Dec 19 window\n`);

for (const { wallet, createdMs } of candidates) {
  const [spot, fills, ledger, perp] = await Promise.all([
    hl('spotClearinghouseState', wallet.address),
    hl('userFills', wallet.address),
    hl('userNonFundingLedgerUpdates', wallet.address, { startTime: 0 }),
    hl('clearinghouseState', wallet.address),
  ]);
  const balances = (spot.balances ?? []).map((b) => `${b.coin}:${b.total}`).join(', ') || 'none';
  const hasSlay = (spot.balances ?? []).some((b) => b.coin === 'SLAY');
  console.log(
    `${hasSlay ? '>>> SLAY ' : '         '}${new Date(createdMs).toISOString()}  ${wallet.address}  ` +
      `spot[${balances}]  perp=${perp.marginSummary?.accountValue ?? '0'}  fills=${fills.length}  ledger=${ledger.length}` +
      (wallet.address.toLowerCase() === current?.trading_address?.toLowerCase() ? '  (CURRENT)' : ''),
  );
}

console.log('\nIf a wallet above shows SLAY / fills, re-link it with:');
console.log('  node --env-file=.env scripts/relink-trading-wallet.mjs --apply 0xThatAddress');

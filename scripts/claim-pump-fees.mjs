import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  address,
  createKeyPairSignerFromBytes,
  createKeyPairSignerFromPrivateKeyBytes,
  createSolanaRpc,
  getAddressEncoder,
  getBase58Encoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  getTransactionDecoder,
  signTransaction,
} from '@solana/kit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.resolve(__dirname, '../.env');
const PUMP_PROGRAM = address('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
const LAMPORTS = 1_000_000_000;

function loadEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function decodePrivateKey(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    return new Uint8Array(JSON.parse(trimmed));
  }
  return new Uint8Array(getBase58Encoder().encode(trimmed));
}

async function main() {
  const env = loadEnv(ENV_PATH);
  if (!env.SOLANA_PK) {
    throw new Error('SOLANA_PK not found in mainnet/.env');
  }

  const keyBytes = decodePrivateKey(env.SOLANA_PK);
  const signer =
    keyBytes.length === 64
      ? await createKeyPairSignerFromBytes(keyBytes)
      : keyBytes.length === 32
        ? await createKeyPairSignerFromPrivateKeyBytes(keyBytes)
        : (() => {
            throw new Error(`Unexpected SOLANA_PK byte length: ${keyBytes.length} (expected 32 or 64)`);
          })();

  const rpcUrl = env.SOLANA_RPC_URL || env.VITE_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const rpc = createSolanaRpc(rpcUrl);

  const [vaultPda] = await getProgramDerivedAddress({
    programAddress: PUMP_PROGRAM,
    seeds: [new TextEncoder().encode('creator-vault'), getAddressEncoder().encode(signer.address)],
  });

  const [walletBal, vaultBal] = await Promise.all([
    rpc.getBalance(signer.address).send(),
    rpc.getBalance(vaultPda).send(),
  ]);

  console.log(`Dev wallet:    ${signer.address}`);
  console.log(`Wallet SOL:    ${(Number(walletBal.value) / LAMPORTS).toFixed(6)} SOL`);
  console.log(`Creator vault: ${vaultPda}`);
  console.log(`Vault SOL:     ${(Number(vaultBal.value) / LAMPORTS).toFixed(6)} SOL`);

  if (vaultBal.value === 0n) {
    console.log('Creator vault has 0 lamports — nothing to claim on bonding curve.');
    return;
  }

  const res = await fetch('https://pumpportal.fun/api/trade-local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      publicKey: signer.address,
      action: 'collectCreatorFee',
      priorityFee: 0.00001,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`PumpPortal error (${res.status}): ${text}`);
  }

  const txBytes = new Uint8Array(await res.arrayBuffer());
  const tx = getTransactionDecoder().decode(txBytes);
  const signed = await signTransaction([signer.keyPair], tx);
  const wire = getBase64EncodedWireTransaction(signed);

  const sig = await rpc
    .sendTransaction(wire, { encoding: 'base64', preflightCommitment: 'confirmed' })
    .send();

  console.log(`Claimed! Tx: https://solscan.io/tx/${sig}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

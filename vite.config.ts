import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const API_ROUTES: Record<string, [module: string, handler: string]> = {
  '/api/wallet/starknet': ['/server/privy.ts', 'handleWallet'],
  '/api/wallet/starknet-nonce': ['/server/starknetAuth.ts', 'handleStarknetNonce'],
  '/api/wallet/starknet-login': ['/server/starknetAuth.ts', 'handleStarknetLogin'],
  '/api/wallet/solana-nonce': ['/server/solanaAuth.ts', 'handleSolanaNonce'],
  '/api/wallet/solana-login': ['/server/solanaAuth.ts', 'handleSolanaLogin'],
  '/api/wallet/sign': ['/server/privy.ts', 'handleSign'],
  '/api/wallet/export': ['/server/privy.ts', 'handleExport'],
  '/api/hl/exchange': ['/server/hyperliquid.ts', 'handleExchange'],
  '/api/bridge/quote': ['/server/layerswap.ts', 'handleBridgeQuote'],
  '/api/bridge/deposit': ['/server/layerswap.ts', 'handleBridgeDeposit'],
  '/api/bridge/withdraw': ['/server/layerswap.ts', 'handleBridgeWithdraw'],
  '/api/bridge/status': ['/server/layerswap.ts', 'handleBridgeStatus'],
  '/api/cmc/ohlcv': ['/server/cmc.ts', 'handleCmcOhlcv'],
  '/api/cmc/quote': ['/server/cmc.ts', 'handleCmcQuote'],
  '/api/cmc/logo': ['/server/cmc.ts', 'handleCmcLogo'],
  '/api/users/sync': ['/server/userSync.ts', 'handleUserSync'],
  '/api/referrals/resolve': ['/server/referrals.ts', 'handleReferralResolve'],
  '/api/referrals/claim': ['/server/referrals.ts', 'handleReferralClaim'],
  '/api/referrals/me': ['/server/referrals.ts', 'handleReferralMe'],
  '/api/referrals/code': ['/server/referrals.ts', 'handleReferralSetCode'],
};

const SERVER_ENV = [
  'PRIVY_APP_ID',
  'PRIVY_APP_SECRET',
  'PRIVY_SIGNER_ID',
  'PRIVY_AUTHORIZATION_KEY',
  'SESSION_SECRET',
  'LAYERSWAP_API_KEY',
  'HYPERLIQUID_NETWORK',
  'ARBITRUM_RPC_URL',
  'STARKNET_RPC_URL',
  'CMC_API_KEY',
  'COINMARKETCAP_API_KEY',
  'SUPABASE_PROJECT_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_DIRECT_CONNECTION_STRING_URL',
  'DATABASE_URL',
  'DATABASE_PW',
];

function headerValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

// Serves the same handlers as the Vercel functions in api/ during `vite dev`.
function devApi(): Plugin {
  return {
    name: 'perpl-dev-api',
    apply: 'serve',
    configureServer(server) {
      // Force real Node resolution for Privy — Vite SSR transforms can break JWKS verify.
      const existing = server.config.ssr.external;
      const prev = Array.isArray(existing) ? existing : [];
      server.config.ssr.external = [...new Set([...prev, '@privy-io/node'])];

      server.middlewares.use(async (req, res, next) => {
        const route = API_ROUTES[req.url?.split('?')[0] ?? ''];
        if (!route) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          // Only forward headers the handlers need. Copying hop-by-hop headers into
          // `Request` can corrupt Authorization under Node's fetch implementation.
          const headers = new Headers();
          const authorization = headerValue(req.headers.authorization);
          const contentType = headerValue(req.headers['content-type']);
          if (authorization) headers.set('authorization', authorization);
          if (contentType) headers.set('content-type', contentType);

          const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers,
            body,
          });
          const handlers = await server.ssrLoadModule(route[0]);
          const result: unknown = await handlers[route[1]](request);
          const response =
            result instanceof Response
              ? result
              : Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Prefer .env over any inherited shell values so a stale PRIVY_APP_ID can't reject tokens.
  for (const key of SERVER_ENV) {
    if (env[key]) process.env[key] = env[key];
  }

  return {
    plugins: [react(), devApi()],
    // Keep Privy on native Node in SSR so access-token JWKS verification matches Vercel.
    ssr: {
      external: ['@privy-io/node'],
    },
    define: {
      'import.meta.env.VITE_PRIVY_APP_ID': JSON.stringify(env.PRIVY_APP_ID ?? ''),
    },
    optimizeDeps: {
      include: ['starknet', '@starknet-io/get-starknet-ui'],
    },
    server: {
      proxy: {
        // Hyperliquid coin SVGs (no CORS on their CDN) — same path as Vercel rewrite.
        '/coins': {
          target: 'https://app.hyperliquid.xyz',
          changeOrigin: true,
        },
      },
    },
    preview: {
      proxy: {
        '/coins': {
          target: 'https://app.hyperliquid.xyz',
          changeOrigin: true,
        },
      },
    },
  };
});

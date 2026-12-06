import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const API_ROUTES: Record<string, [module: string, handler: string]> = {
  '/api/wallet/starknet': ['/server/privy.ts', 'handleWallet'],
  '/api/wallet/sign': ['/server/privy.ts', 'handleSign'],
  '/api/wallet/export': ['/server/privy.ts', 'handleExport'],
  '/api/hl/exchange': ['/server/hyperliquid.ts', 'handleExchange'],
  '/api/bridge/quote': ['/server/layerswap.ts', 'handleBridgeQuote'],
  '/api/bridge/deposit': ['/server/layerswap.ts', 'handleBridgeDeposit'],
  '/api/bridge/withdraw': ['/server/layerswap.ts', 'handleBridgeWithdraw'],
  '/api/bridge/status': ['/server/layerswap.ts', 'handleBridgeStatus'],
};

const SERVER_ENV = [
  'PRIVY_APP_ID',
  'PRIVY_APP_SECRET',
  'PRIVY_SIGNER_ID',
  'PRIVY_AUTHORIZATION_KEY',
  'LAYERSWAP_API_KEY',
  'HYPERLIQUID_NETWORK',
  'ARBITRUM_RPC_URL',
];

// Serves the same handlers as the Vercel functions in api/ during `vite dev`.
function devApi(): Plugin {
  return {
    name: 'perpl-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const route = API_ROUTES[req.url?.split('?')[0] ?? ''];
        if (!route) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value);
          }
          const request = new Request(`http://localhost${req.url}`, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          });
          const handlers = await server.ssrLoadModule(route[0]);
          const response: Response = await handlers[route[1]](request);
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
  for (const key of SERVER_ENV) {
    if (env[key]) process.env[key] ??= env[key];
  }

  return {
    plugins: [react(), devApi()],
    define: {
      'import.meta.env.VITE_PRIVY_APP_ID': JSON.stringify(env.PRIVY_APP_ID ?? ''),
    },
  };
});

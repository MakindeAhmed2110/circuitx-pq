/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PRIVY_APP_ID: string;
  readonly VITE_STARKNET_NETWORK?: 'mainnet' | 'sepolia';
  readonly VITE_STARKNET_RPC_URL?: string;
  readonly VITE_ARBITRUM_RPC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

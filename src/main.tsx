import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { router } from './router';
import { WalletProvider } from './wallet/WalletProvider';
import { MarketsProvider } from './markets/MarketsProvider';
import { AccountProvider } from './markets/AccountProvider';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WalletProvider>
      <MarketsProvider>
        <AccountProvider>
          <RouterProvider router={router} />
        </AccountProvider>
      </MarketsProvider>
    </WalletProvider>
  </StrictMode>,
);

import { createBrowserRouter, redirect } from 'react-router';
import { RootLayout } from './layouts/RootLayout';
import { ErrorPage } from './pages/ErrorPage';
import { DocsPage } from './pages/DocsPage';
import { MarketsPage } from './pages/MarketsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { TradePage } from './pages/TradePage';
import { DEFAULT_MARKET } from './lib/hyperliquid';

export const router = createBrowserRouter([
  {
    path: '/',
    Component: RootLayout,
    ErrorBoundary: ErrorPage,
    children: [
      { index: true, loader: () => redirect(`/trade/${DEFAULT_MARKET}`) },
      { path: 'trade', loader: () => redirect(`/trade/${DEFAULT_MARKET}`) },
      { path: 'trade/:market', Component: TradePage },
      { path: 'markets', Component: MarketsPage },
      { path: 'portfolio', Component: PortfolioPage },
      { path: 'docs', Component: DocsPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
]);

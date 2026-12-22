import { createBrowserRouter, redirect } from 'react-router';
import { RootLayout } from './layouts/RootLayout';
import { ErrorPage } from './pages/ErrorPage';
import { DocsPage } from './pages/DocsPage';
import { MarketsPage } from './pages/MarketsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { ReferralLandingPage } from './pages/ReferralLandingPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { TermsPage } from './pages/TermsPage';
import { TokenomicsPage } from './pages/TokenomicsPage';
import { TradePage } from './pages/TradePage';
import { DEFAULT_MARKET, DEFAULT_SPOT_MARKET, marketToSpot } from './lib/hyperliquid';

export const router = createBrowserRouter([
  {
    path: '/',
    Component: RootLayout,
    ErrorBoundary: ErrorPage,
    children: [
      { index: true, loader: () => redirect(`/trade/${DEFAULT_MARKET}`) },
      { path: 'trade', loader: () => redirect(`/trade/${DEFAULT_MARKET}`) },
      { path: 'trade/:market', Component: TradePage },
      {
        path: 'spot/:market',
        loader: ({ params }) => {
          const spot = marketToSpot(params.market ?? '');
          return redirect(spot ? `/trade/${params.market}` : `/trade/${DEFAULT_SPOT_MARKET}`);
        },
      },
      { path: 'markets', Component: MarketsPage },
      { path: 'portfolio', Component: PortfolioPage },
      { path: 'referrals', Component: ReferralsPage },
      { path: 'r/:code', Component: ReferralLandingPage },
      { path: 'tokenomics', Component: TokenomicsPage },
      { path: 'stats', loader: () => redirect('/tokenomics') },
      { path: 'docs', Component: DocsPage },
      { path: 'terms', Component: TermsPage },
      { path: 'privacy', Component: PrivacyPage },
      { path: '*', Component: NotFoundPage },
    ],
  },
]);

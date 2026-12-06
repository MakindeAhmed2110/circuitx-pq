import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useMarkets } from '../markets/context';
import { useAssetCtx } from '../hooks/useMarketData';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { formatPrice } from '../lib/format';
import { coinSymbol, DEFAULT_MARKET, marketToCoin } from '../lib/hyperliquid';
import { MarketHeader } from '../components/trade/MarketHeader';
import { PriceChart } from '../components/trade/PriceChart';
import { OrderBookPanel } from '../components/trade/OrderBookPanel';
import { OrderForm, MarketStats } from '../components/trade/OrderForm';
import { AccountPanel } from '../components/trade/AccountPanel';
/** The book sits beside the chart, and can fold away sideways, only from this width. */
const BOOK_BESIDE_CHART = '(min-width: 1280px)';

export function TradePage() {
  const params = useParams<{ market: string }>();
  const coin = marketToCoin(params.market ?? DEFAULT_MARKET);
  const { byCoin, loading } = useMarkets();
  const market = byCoin.get(coin);
  const ctx = useAssetCtx(coin);
  const [picked, setPicked] = useState<{ px: number } | null>(null);
  const [bookCollapsed, setBookCollapsed] = useState(false);
  const bookBeside = useMediaQuery(BOOK_BESIDE_CHART);
  const mid = market?.midPx ?? ctx?.midPx ?? 0;

  const label = `${coinSymbol(coin)}-USD`;

  useEffect(() => {
    document.title = mid ? `${formatPrice(mid)} · ${label} · CircuitX` : `${label} · CircuitX`;
  }, [label, mid]);

  if (!loading && !market) {
    return (
      <div className="page-message">
        <h1>{label} isn't listed</h1>
        <p className="muted">Pick another market from the Markets page.</p>
      </div>
    );
  }

  return (
    <div className="terminal">
      <div className="terminal-main">
        <div className="slot-header">
          <MarketHeader market={market} ctx={ctx} />
        </div>
        <div className="terminal-charts">
          <div className="slot-chart">
            <PriceChart coin={coin} szDecimals={market?.szDecimals ?? 2} />
          </div>
          <div className="slot-book">
            <OrderBookPanel
              coin={coin}
              refPrice={mid}
              onPickPrice={(px) => setPicked({ px })}
              collapsed={bookBeside && bookCollapsed}
              collapsible={bookBeside}
              onToggle={() => setBookCollapsed((v) => !v)}
            />
          </div>
        </div>
        <div className="slot-positions">
          <AccountPanel />
        </div>
      </div>

      <aside className="terminal-rail">
        <div className="slot-form">
          <OrderForm market={market} pickedPrice={picked} />
        </div>
        <div className="slot-stats">
          <MarketStats market={market} ctx={ctx} />
        </div>
      </aside>
    </div>
  );
}

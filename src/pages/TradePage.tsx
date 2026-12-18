import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useMarkets } from '../markets/context';
import { useAssetCtx } from '../hooks/useMarketData';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { formatPrice } from '../lib/format';
import { coinSymbol, DEFAULT_MARKET, marketToCoin, marketToSpot } from '../lib/hyperliquid';
import { avnuPricePrecision, avnuSpotDisplay } from '../lib/avnuSpot';
import { MarketHeader } from '../components/trade/MarketHeader';
import { PriceChart } from '../components/trade/PriceChart';
import { OrderBookPanel } from '../components/trade/OrderBookPanel';
import { StrkSpotBookPanel } from '../components/trade/StrkSpotBookPanel';
import { OrderForm, MarketStats } from '../components/trade/OrderForm';
import { SpotOrderForm } from '../components/trade/SpotOrderForm';
import { StarknetSpotOrderForm } from '../components/trade/StarknetSpotOrderForm';
import { AccountPanel } from '../components/trade/AccountPanel';

/** The book sits beside the chart, and can fold away sideways, only from this width. */
const BOOK_BESIDE_CHART = '(min-width: 1280px)';

export function TradePage() {
  const params = useParams<{ market: string }>();
  const spotParam = marketToSpot(params.market ?? '');
  const { byCoin, spotMarkets, loading } = useMarkets();
  const spot = spotParam ? spotMarkets.find((m) => m.symbol === spotParam.symbol) : undefined;
  const avnu = spot?.venue === 'avnu';
  const chartCoin = avnu ? spot!.symbol : spot ? spot.coin : marketToCoin(params.market ?? DEFAULT_MARKET);
  const market = spot ? undefined : byCoin.get(chartCoin);
  const ctx = useAssetCtx(chartCoin);
  const [picked, setPicked] = useState<{ px: number } | null>(null);
  const [bookCollapsed, setBookCollapsed] = useState(false);
  const bookBeside = useMediaQuery(BOOK_BESIDE_CHART);
  const mid = spot?.midPx ?? market?.midPx ?? ctx?.midPx ?? 0;

  const label = spot ? `${spot.display ?? avnuSpotDisplay(spot.symbol)}-USDC` : `${coinSymbol(chartCoin)}-USD`;

  useEffect(() => {
    document.title = mid ? `${formatPrice(mid)} · ${label} · CircuitX` : `${label} · CircuitX`;
  }, [label, mid]);

  if (!loading && !market && !spot) {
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
          <MarketHeader market={market} spot={spot} ctx={ctx} />
        </div>
        <div className="terminal-charts">
          <div className="slot-chart">
            <PriceChart
              coin={chartCoin}
              szDecimals={avnu ? 4 : (spot?.szDecimals ?? market?.szDecimals ?? 2)}
              feed={avnu ? 'cmc' : 'hyperliquid'}
              spotSymbol={avnu ? spot?.symbol : undefined}
              spotLabel={avnu && spot ? (spot.display ?? avnuSpotDisplay(spot.symbol)) : undefined}
              pricePrecision={avnu ? avnuPricePrecision(mid) : undefined}
            />
          </div>
          <div className="slot-book">
            {avnu ? (
              <StrkSpotBookPanel
                symbol={spot!.symbol}
                refPrice={mid}
                onPickPrice={(px) => setPicked({ px })}
                collapsed={bookBeside && bookCollapsed}
                collapsible={bookBeside}
                onToggle={() => setBookCollapsed((v) => !v)}
              />
            ) : (
              <OrderBookPanel
                coin={chartCoin}
                refPrice={mid}
                onPickPrice={(px) => setPicked({ px })}
                collapsed={bookBeside && bookCollapsed}
                collapsible={bookBeside}
                onToggle={() => setBookCollapsed((v) => !v)}
              />
            )}
          </div>
        </div>
        <div className="slot-positions">
          <AccountPanel spot={spot} />
        </div>
      </div>

      <aside className="terminal-rail">
        <div className="slot-form">
          {avnu && spot ? (
            <StarknetSpotOrderForm key={spot.symbol} market={spot} />
          ) : spot ? (
            <SpotOrderForm market={spot} pickedPrice={picked} />
          ) : (
            <OrderForm market={market} pickedPrice={picked} />
          )}
        </div>
        <div className="slot-stats">{spot ? null : <MarketStats market={market} ctx={ctx} />}</div>
      </aside>
    </div>
  );
}

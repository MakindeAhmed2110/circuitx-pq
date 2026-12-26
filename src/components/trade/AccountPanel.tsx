import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Tabs } from '../Tabs';
import { toast } from '../Toaster';
import { CoinIcon } from '../CoinIcon';
import { useAccount, type Position } from '../../hooks/useAccount';
import { useStarknetBalances, WALLET_TOKENS } from '../../hooks/useStarknetBalances';
import { useMarkets, type SpotMarket } from '../../markets/context';
import { useWallet } from '../../wallet/context';
import { cancelOrder, closePosition, transferUsdc } from '../../services/exchange';
import { avnuSpotDisplay, isAvnuSpotSymbol } from '../../lib/avnuSpot';
import { spotToMarket } from '../../lib/hyperliquid';
import { formatDateTime, formatPercent, formatPrice, formatSize, formatUsd, num } from '../../lib/format';
import { PnlShareModal, type PnlShareSnapshot } from './PnlShareModal';
import { ManagePositionModal, type ManageTab } from './ManagePositionModal';
import { positionTpsl, triggerPrice } from './positionTpsl';

const STABLE_SPOT = new Set(['USDC', 'USDT']);

type View = 'positions' | 'orders' | 'fills' | 'balances';

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="table-empty">
      {typeof children === 'string' ? <span className="t-b2 muted">{children}</span> : children}
    </div>
  );
}

function toSnapshot(p: Position, markPx: number, closed = false): PnlShareSnapshot {
  return {
    coin: p.coin,
    side: p.size > 0 ? 'long' : 'short',
    leverage: p.leverage,
    pnlPct: p.returnOnEquity,
    entryPx: p.entryPx,
    markPx: markPx || p.entryPx,
    closed,
  };
}

export function AccountPanel({ spot }: { spot?: SpotMarket }) {
  const [view, setView] = useState<View>('positions');
  const { status, login, accessToken, wallet } = useWallet();
  const account = useAccount();
  const starknet = useStarknetBalances(wallet);
  const { byCoin, spotMarkets } = useMarkets();
  const spotMode = Boolean(spot);
  const [busy, setBusy] = useState<string | null>(null);
  const [share, setShare] = useState<PnlShareSnapshot | null>(null);
  const [manage, setManage] = useState<{ coin: string; tab: ManageTab } | null>(null);
  const managed = manage ? account.positions.find((p) => p.coin === manage.coin) : undefined;
  const managedMarket = managed ? byCoin.get(managed.coin) : undefined;

  const run = async (key: string, task: () => Promise<unknown>, success: string) => {
    setBusy(key);
    try {
      await task();
      toast('success', success);
      account.refresh();
    } catch (error) {
      toast('error', 'Request failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const closeAndShare = async (p: Position) => {
    const market = byCoin.get(p.coin);
    if (!market) return;
    const snapshot = toSnapshot(p, market.markPx, true);
    setBusy(p.coin);
    try {
      await closePosition(market, p.size, accessToken);
      toast('success', `Closed ${p.coin}`);
      account.refresh();
      // Freeze exact PnL from the moment of close, then open share card.
      setShare(snapshot);
    } catch (error) {
      toast('error', 'Request failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const avnuHoldings = WALLET_TOKENS.filter(
    (token) => !STABLE_SPOT.has(token.symbol) && (starknet.balances[token.symbol] ?? 0) > 0,
  );
  const hlSpotHoldings = account.spotBalances.filter((balance) => !STABLE_SPOT.has(balance.coin));
  const spotPositionCount = avnuHoldings.length + hlSpotHoldings.length;
  const positionCount = spotMode ? spotPositionCount : account.positions.length;

  const tabs = [
    { value: 'positions', label: `Positions${positionCount ? ` (${positionCount})` : ''}` },
    { value: 'orders', label: `Open orders${account.openOrders.length ? ` (${account.openOrders.length})` : ''}` },
    { value: 'balances', label: 'Balances' },
    { value: 'fills', label: 'Trade history' },
  ] as const;

  let body;
  if (status === 'signed-out') {
    body = (
      <Empty>
        <span className="t-b2 muted">
          {spotMode && view === 'positions' ? 'Connect your wallet to see spot positions' : 'Connect your wallet to see positions'}
        </span>
        <button className="t-h4 aqua-link" onClick={login}>
          Connect wallet →
        </button>
      </Empty>
    );
  } else if (view === 'positions' && spotMode) {
    body = spotPositionCount ? (
      <table className="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Size</th>
            <th>Value</th>
            <th>Mark price</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {avnuHoldings.map((token) => {
            const amount = starknet.balances[token.symbol] ?? 0;
            const mark = starknet.priceOf(token);
            const display = isAvnuSpotSymbol(token.symbol) ? avnuSpotDisplay(token.symbol) : token.symbol;
            const market = isAvnuSpotSymbol(token.symbol)
              ? spotMarkets.find((item) => item.venue === 'avnu' && item.symbol === token.symbol)
              : undefined;
            return (
              <tr key={`avnu-${token.symbol}`}>
                <td>
                  <span className="asset-cell">
                    <CoinIcon coin={token.icon} size={16} />
                    {market ? <Link to={`/trade/${spotToMarket(market.symbol)}`}>{display}</Link> : display}
                    <span className="lev-chip">Spot</span>
                  </span>
                </td>
                <td>
                  {formatSize(amount, token.displayDecimals)} {display}
                </td>
                <td>{formatUsd(amount * mark)}</td>
                <td>{mark ? formatPrice(mark) : '-'}</td>
                <td>
                  {market && (
                    <Link className="row-btn" to={`/trade/${spotToMarket(market.symbol)}`}>
                      Trade
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
          {hlSpotHoldings.map((balance) => {
            const market = spotMarkets.find(
              (item) => item.venue !== 'avnu' && (item.base === balance.coin || item.symbol === balance.coin),
            );
            const mark = market?.midPx ?? byCoin.get(balance.coin)?.midPx ?? 0;
            const display = market?.base ?? balance.coin;
            return (
              <tr key={`hl-${balance.coin}`}>
                <td>
                  <span className="asset-cell">
                    <CoinIcon coin={display} size={16} />
                    {market ? <Link to={`/trade/${spotToMarket(market.symbol)}`}>{display}</Link> : display}
                    <span className="lev-chip">Spot</span>
                  </span>
                </td>
                <td>
                  {formatSize(balance.total, market?.szDecimals ?? 4)} {display}
                </td>
                <td>{mark ? formatUsd(balance.total * mark) : '-'}</td>
                <td>{mark ? formatPrice(mark) : '-'}</td>
                <td>
                  {market && (
                    <Link className="row-btn" to={`/trade/${spotToMarket(market.symbol)}`}>
                      Trade
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    ) : (
      <Empty>No spot positions</Empty>
    );
  } else if (view === 'positions') {
    body = account.positions.length ? (
      <table className="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Size</th>
            <th>Value</th>
            <th>Entry price</th>
            <th>Mark price</th>
            <th>Unrealized P&amp;L</th>
            <th>Liq. price</th>
            <th>Margin</th>
            <th>TP / SL</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {account.positions.map((p) => {
              const market = byCoin.get(p.coin);
              const tpsl = positionTpsl(account.openOrders, p.coin);
              return (
                <motion.tr key={p.coin} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <td>
                    <span className="asset-cell">
                      <CoinIcon coin={p.coin} size={16} />
                      <Link to={`/trade/${p.coin}-USD`}>{p.coin}</Link>
                      <span className={`lev-chip ${p.size > 0 ? 'up' : 'down'}`}>
                        {p.leverage}x {p.size > 0 ? 'Long' : 'Short'}
                      </span>
                    </span>
                  </td>
                  <td className={p.size > 0 ? 'up' : 'down'}>
                    {formatSize(Math.abs(p.size))} {p.coin}
                  </td>
                  <td>{formatUsd(p.positionValue)}</td>
                  <td>{formatPrice(p.entryPx)}</td>
                  <td>{formatPrice(market?.markPx)}</td>
                  <td className={p.unrealizedPnl >= 0 ? 'up' : 'down'}>
                    {formatUsd(p.unrealizedPnl)} ({formatPercent(p.returnOnEquity)})
                  </td>
                  <td>{p.liquidationPx ? formatPrice(p.liquidationPx) : '-'}</td>
                  <td>
                    {formatUsd(p.marginUsed)} <span className="muted">{p.leverageType}</span>
                  </td>
                  <td>
                    <button
                      className="tpsl-cell"
                      type="button"
                      disabled={!market}
                      onClick={() => setManage({ coin: p.coin, tab: 'tpsl' })}
                      aria-label={`Edit TP/SL for ${p.coin}`}
                    >
                      <span className={tpsl.tp ? 'up' : 'muted'}>
                        {tpsl.tp ? formatPrice(triggerPrice(tpsl.tp)) : '-'}
                        {tpsl.tps.length > 1 ? ` ×${tpsl.tps.length}` : ''}
                      </span>
                      <span className="muted"> / </span>
                      <span className={tpsl.sl ? 'down' : 'muted'}>{tpsl.sl ? formatPrice(triggerPrice(tpsl.sl)) : '-'}</span>
                      <span className="tpsl-edit" aria-hidden>
                        ✎
                      </span>
                    </button>
                  </td>
                  <td>
                    <span className="row-actions">
                      <button
                        className="pnl-btn"
                        type="button"
                        onClick={() => setShare(toSnapshot(p, market?.markPx ?? p.entryPx))}
                      >
                        PnL
                      </button>
                      <button
                        className="row-btn"
                        disabled={!market || busy === p.coin}
                        onClick={() => setManage({ coin: p.coin, tab: 'reverse' })}
                      >
                        Reverse
                      </button>
                      <button
                        className="row-btn"
                        disabled={!market || busy === p.coin}
                        onClick={() => setManage({ coin: p.coin, tab: 'close' })}
                      >
                        {busy === p.coin ? 'Closing…' : 'Close'}
                      </button>
                    </span>
                  </td>
                </motion.tr>
              );
            })}
          </AnimatePresence>
        </tbody>
      </table>
    ) : (
      <Empty>No open positions</Empty>
    );
  } else if (view === 'orders') {
    body = account.openOrders.length ? (
      <table className="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Asset</th>
            <th>Type</th>
            <th>Side</th>
            <th>Price</th>
            <th>Size</th>
            <th>Trigger</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {account.openOrders.map((o) => {
            const market = byCoin.get(o.coin);
            const key = `order-${o.oid}`;
            return (
              <tr key={o.oid}>
                <td className="muted">{formatDateTime(o.timestamp)}</td>
                <td>{o.coin}</td>
                <td>
                  {o.orderType}
                  {o.reduceOnly && <span className="muted"> · reduce</span>}
                </td>
                <td className={o.side === 'B' ? 'up' : 'down'}>{o.side === 'B' ? 'Buy' : 'Sell'}</td>
                <td>{o.orderType.includes('Market') ? 'Market' : formatPrice(o.limitPx)}</td>
                <td>
                  {formatSize(o.sz)} / {formatSize(o.origSz)}
                </td>
                <td>{o.isTrigger ? `${o.triggerCondition}` : '-'}</td>
                <td>
                  <button
                    className="row-btn"
                    disabled={!market || busy === key}
                    onClick={() =>
                      market && void run(key, () => cancelOrder(market.index, o.oid, accessToken), 'Order cancelled')
                    }
                  >
                    {busy === key ? 'Cancelling…' : 'Cancel'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    ) : (
      <Empty>No open orders</Empty>
    );
  } else if (view === 'fills') {
    body = account.fills.length ? (
      <table className="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Asset</th>
            <th>Direction</th>
            <th>Price</th>
            <th>Size</th>
            <th>Value</th>
            <th>Fee</th>
            <th>Closed P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {account.fills.map((f) => (
            <tr key={`${f.tid}-${f.oid}`}>
              <td className="muted">{formatDateTime(f.time)}</td>
              <td>{f.coin}</td>
              <td className={f.side === 'B' ? 'up' : 'down'}>{f.dir}</td>
              <td>{formatPrice(f.px)}</td>
              <td>{formatSize(f.sz)}</td>
              <td>{formatUsd(num(f.px) * num(f.sz))}</td>
              <td className="muted">{formatUsd(f.fee, 4)}</td>
              <td className={num(f.closedPnl) >= 0 ? 'up' : 'down'}>
                {num(f.closedPnl) ? formatUsd(f.closedPnl) : '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <Empty>No trades yet</Empty>
    );
  } else {
    body = (
      <table className="data-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Total</th>
            <th>Available</th>
            <th>In use</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <span className="asset-cell">
                <CoinIcon coin="USDC" size={16} /> USDC (perps margin)
              </span>
            </td>
            <td>{formatUsd(account.accountValue)}</td>
            <td>{formatUsd(account.withdrawable)}</td>
            <td>{formatUsd(account.marginUsed)}</td>
            <td>
              <Link className="row-btn" to="/portfolio">
                Deposit / withdraw
              </Link>
            </td>
          </tr>
          {(spotMode ? WALLET_TOKENS : []).map((token) => {
            const amount = starknet.balances[token.symbol];
            if (amount === null || amount <= 0) return null;
            const display = isAvnuSpotSymbol(token.symbol) ? avnuSpotDisplay(token.symbol) : token.symbol;
            return (
              <tr key={`starknet-${token.symbol}`}>
                <td>
                  <span className="asset-cell">
                    <CoinIcon coin={token.icon} size={16} /> {display}
                    <span className="muted"> Starknet</span>
                  </span>
                </td>
                <td>{STABLE_SPOT.has(token.symbol) ? formatUsd(amount) : formatSize(amount, token.displayDecimals)}</td>
                <td>{STABLE_SPOT.has(token.symbol) ? formatUsd(amount) : formatSize(amount, token.displayDecimals)}</td>
                <td>-</td>
                <td>
                  {isAvnuSpotSymbol(token.symbol) && (
                    <Link className="row-btn" to={`/trade/${spotToMarket(token.symbol)}`}>
                      Trade
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
          {account.spotBalances.map((b) => (
            <tr key={b.coin}>
              <td>
                <span className="asset-cell">
                  <CoinIcon coin={b.coin} size={16} /> {b.coin}
                  {b.coin === 'USDC' ? ' (spot)' : ''}
                </span>
              </td>
              <td>{b.coin === 'USDC' ? formatUsd(b.total) : formatSize(b.total)}</td>
              <td>{b.coin === 'USDC' ? formatUsd(b.available) : formatSize(b.available)}</td>
              <td>{b.hold ? (b.coin === 'USDC' ? formatUsd(b.hold) : formatSize(b.hold)) : '-'}</td>
              <td>
                {b.coin === 'USDC' && b.available > 0 && accessToken && (
                  <button
                    className="row-btn"
                    disabled={busy === 'to-perp'}
                    onClick={() =>
                      void run(
                        'to-perp',
                        () => transferUsdc(Math.floor(b.available * 100) / 100, false, accessToken),
                        'Moved spot USDC to perps',
                      )
                    }
                  >
                    {busy === 'to-perp' ? 'Moving…' : 'To perps'}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <>
      <section className="account-panel">
        <div className="account-panel-head">
          <Tabs id="account" className="account-tabs" fill={false} tabs={tabs} value={view} onChange={setView} />
          <span className="panel-meta">
            <span className="t-b2 muted">Equity</span>
            <span className="t-h4">{formatUsd(account.accountValue)}</span>
          </span>
        </div>
        <div className="table-wrap">
          <AnimatePresence mode="wait">
            <motion.div
              key={view + status}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
            >
              {body}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>
      <AnimatePresence>
        {share ? <PnlShareModal key="pnl-share" snapshot={share} onClose={() => setShare(null)} /> : null}
      </AnimatePresence>
      <AnimatePresence>
        {manage && managed && managedMarket ? (
          <ManagePositionModal
            key={`manage-${managed.coin}`}
            position={managed}
            market={managedMarket}
            openOrders={account.openOrders}
            initialTab={manage.tab}
            accessToken={accessToken}
            onClose={() => setManage(null)}
            onChanged={account.refresh}
            onFullClose={() => {
              setManage(null);
              void closeAndShare(managed);
            }}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}

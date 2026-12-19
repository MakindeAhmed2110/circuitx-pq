import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { info, subscriptions } from '../lib/hyperliquid';
import { num } from '../lib/format';
import { useWallet } from '../wallet/context';
import { useSubscription } from './useSubscription';

type ClearinghouseState = Awaited<ReturnType<typeof info.clearinghouseState>>;
export type OpenOrder = Awaited<ReturnType<typeof info.frontendOpenOrders>>[number];
type Fill = Awaited<ReturnType<typeof info.userFills>>[number];
type SpotState = Awaited<ReturnType<typeof info.spotClearinghouseState>>;

export interface Position {
  coin: string;
  size: number;
  entryPx: number;
  positionValue: number;
  unrealizedPnl: number;
  returnOnEquity: number;
  liquidationPx: number | null;
  marginUsed: number;
  leverage: number;
  leverageType: 'cross' | 'isolated';
}

export interface SpotBalance {
  coin: string;
  token: number;
  total: number;
  hold: number;
  available: number;
}

export interface AccountData {
  ready: boolean;
  accountValue: number;
  withdrawable: number;
  marginUsed: number;
  positions: Position[];
  openOrders: OpenOrder[];
  fills: Fill[];
  spotUsdc: number;
  spotBalances: SpotBalance[];
  refresh: () => void;
}

const FILL_HISTORY = 100;

function toPositions(state: ClearinghouseState | null): Position[] {
  if (!state) return [];
  return state.assetPositions.map(({ position: p }) => ({
    coin: p.coin,
    size: num(p.szi),
    entryPx: num(p.entryPx),
    positionValue: num(p.positionValue),
    unrealizedPnl: num(p.unrealizedPnl),
    returnOnEquity: num(p.returnOnEquity) * 100,
    liquidationPx: p.liquidationPx ? num(p.liquidationPx) : null,
    marginUsed: num(p.marginUsed),
    leverage: p.leverage.value,
    leverageType: p.leverage.type === 'isolated' ? 'isolated' : 'cross',
  }));
}

export const AccountContext = createContext<AccountData | null>(null);

export function useAccount(): AccountData {
  const account = useContext(AccountContext);
  if (!account) throw new Error('useAccount must be used inside <AccountProvider>');
  return account;
}

export function useAccountData(): AccountData {
  const { tradingAddress: user } = useWallet();
  const [state, setState] = useState<ClearinghouseState | null>(null);
  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [fills, setFills] = useState<Fill[]>([]);
  const [spot, setSpot] = useState<SpotState | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!user) {
      setState(null);
      setOpenOrders([]);
      setFills([]);
      setSpot(null);
      return;
    }
    let cancelled = false;
    Promise.all([
      info.clearinghouseState({ user }),
      info.frontendOpenOrders({ user }),
      info.spotClearinghouseState({ user }),
    ])
      .then(([clearinghouse, orders, spotState]) => {
        if (cancelled) return;
        setState(clearinghouse);
        setOpenOrders(orders);
        setSpot(spotState);
      })
      .catch((error) => console.error('Failed to load account', error));
    return () => {
      cancelled = true;
    };
  }, [user, tick]);

  useSubscription(
    user ? () => subscriptions.clearinghouseState({ user }, (event) => setState(event.clearinghouseState)) : null,
    [user],
  );
  useSubscription(user ? () => subscriptions.openOrders({ user }, (event) => setOpenOrders(event.orders)) : null, [
    user,
  ]);
  useSubscription(
    user
      ? () =>
          subscriptions.userFills({ user, aggregateByTime: true }, (event) =>
            setFills((prev) =>
              (event.isSnapshot ? event.fills : [...event.fills, ...prev])
                .sort((a, b) => b.time - a.time)
                .slice(0, FILL_HISTORY),
            ),
          )
      : null,
    [user],
  );

  return useMemo(
    () => ({
      ready: Boolean(user && state),
      accountValue: num(state?.marginSummary.accountValue),
      withdrawable: num(state?.withdrawable),
      marginUsed: num(state?.marginSummary.totalMarginUsed),
      positions: toPositions(state),
      openOrders,
      fills,
      spotUsdc: num(spot?.balances.find((b) => b.coin === 'USDC')?.total),
      spotBalances: (spot?.balances ?? []).flatMap((b) => {
        if (!('token' in b)) return [];
        const total = num(b.total);
        const hold = num(b.hold);
        if (total <= 0) return [];
        return [{ coin: b.coin, token: b.token, total, hold, available: Math.max(0, total - hold) }];
      }),
      refresh,
    }),
    [user, state, openOrders, fills, spot, refresh],
  );
}

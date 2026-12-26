import type { OpenOrder } from '../../hooks/useAccount';
import { num } from '../../lib/format';

export interface PositionTpsl {
  tp: OpenOrder | null;
  sl: OpenOrder | null;
  /** Every take-profit trigger on the coin, nearest to mark first (long: low→high). */
  tps: OpenOrder[];
}

/** Reduce-only take-profit / stop-loss triggers resting against a coin's position. */
export function positionTpsl(openOrders: OpenOrder[], coin: string): PositionTpsl {
  let sl: OpenOrder | null = null;
  const tps: OpenOrder[] = [];
  for (const order of openOrders) {
    if (order.coin !== coin || !order.isTrigger || !order.reduceOnly) continue;
    if (order.orderType.startsWith('Take Profit')) tps.push(order);
    else if (order.orderType.startsWith('Stop')) sl ??= order;
  }
  tps.sort((a, b) => num(a.triggerPx) - num(b.triggerPx));
  return { tp: tps[0] ?? null, sl, tps };
}

export function triggerPrice(order: OpenOrder | null): number {
  return order ? num(order.triggerPx) : 0;
}

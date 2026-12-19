import type { OpenOrder } from '../../hooks/useAccount';
import { num } from '../../lib/format';

export interface PositionTpsl {
  tp: OpenOrder | null;
  sl: OpenOrder | null;
}

/** Reduce-only take-profit / stop-loss triggers resting against a coin's position. */
export function positionTpsl(openOrders: OpenOrder[], coin: string): PositionTpsl {
  let tp: OpenOrder | null = null;
  let sl: OpenOrder | null = null;
  for (const order of openOrders) {
    if (order.coin !== coin || !order.isTrigger || !order.reduceOnly) continue;
    if (order.orderType.startsWith('Take Profit')) tp ??= order;
    else if (order.orderType.startsWith('Stop')) sl ??= order;
  }
  return { tp, sl };
}

export function triggerPrice(order: OpenOrder | null): number {
  return order ? num(order.triggerPx) : 0;
}

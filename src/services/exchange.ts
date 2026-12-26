import { roundPrice, roundSize } from '../lib/hyperliquid';
import type { Market, SpotMarket } from '../markets/context';
import { callApi, type AccessToken } from './api';

const MARKET_SLIPPAGE = 0.05;

type Tif = 'Gtc' | 'Ioc' | 'Alo' | 'FrontendMarket';

interface WireOrder {
  a: number;
  b: boolean;
  p: string;
  s: string;
  r: boolean;
  t: { limit: { tif: Tif } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: 'tp' | 'sl' } };
}

interface OrderStatus {
  resting?: { oid: number };
  filled?: { totalSz: string; avgPx: string; oid: number };
  error?: string;
}

interface OrderResponse {
  response?: { data?: { statuses?: (OrderStatus | string)[] } };
}

export interface OrderRequest {
  market: Market;
  isBuy: boolean;
  size: number;
  kind: 'market' | 'limit' | 'trigger';
  limitPx?: number;
  triggerPx?: number;
  reduceOnly: boolean;
  takeProfitPx?: number;
  stopLossPx?: number;
}

export function marketPrice(market: Pick<Market, 'midPx' | 'markPx' | 'szDecimals'>, isBuy: boolean): string {
  const reference = market.midPx || market.markPx;
  return roundPrice(reference * (isBuy ? 1 + MARKET_SLIPPAGE : 1 - MARKET_SLIPPAGE), market.szDecimals);
}

function triggerKind(isBuy: boolean, triggerPx: number, markPx: number): 'tp' | 'sl' {
  // A buy stop fires as price rises, a buy take-profit as it falls; sells mirror that.
  return isBuy === triggerPx > markPx ? 'sl' : 'tp';
}

function protectiveOrder(market: Market, isBuy: boolean, size: string, px: number, tpsl: 'tp' | 'sl'): WireOrder {
  const triggerPx = roundPrice(px, market.szDecimals);
  return {
    a: market.index,
    b: !isBuy,
    p: marketPrice(market, !isBuy),
    s: size,
    r: true,
    t: { trigger: { isMarket: true, triggerPx, tpsl } },
  };
}

function firstError(response: OrderResponse): string | null {
  for (const status of response.response?.data?.statuses ?? []) {
    if (typeof status === 'object' && status.error) return status.error;
  }
  return null;
}

export async function placeOrder(request: OrderRequest, accessToken: AccessToken): Promise<OrderStatus | string> {
  const { market, isBuy, kind } = request;
  const size = roundSize(request.size, market.szDecimals);
  if (Number(size) <= 0) throw new Error('Order size is below the minimum for this market');

  let main: WireOrder;
  if (kind === 'limit') {
    if (!request.limitPx) throw new Error('Enter a limit price');
    main = {
      a: market.index,
      b: isBuy,
      p: roundPrice(request.limitPx, market.szDecimals),
      s: size,
      r: request.reduceOnly,
      t: { limit: { tif: 'Gtc' } },
    };
  } else if (kind === 'trigger') {
    if (!request.triggerPx) throw new Error('Enter a trigger price');
    const tpsl = triggerKind(isBuy, request.triggerPx, market.markPx);
    main = {
      a: market.index,
      b: isBuy,
      p: marketPrice(market, isBuy),
      s: size,
      r: request.reduceOnly,
      t: { trigger: { isMarket: true, triggerPx: roundPrice(request.triggerPx, market.szDecimals), tpsl } },
    };
  } else {
    main = {
      a: market.index,
      b: isBuy,
      p: marketPrice(market, isBuy),
      s: size,
      r: request.reduceOnly,
      t: { limit: { tif: 'FrontendMarket' } },
    };
  }

  const orders = [main];
  if (request.takeProfitPx) orders.push(protectiveOrder(market, isBuy, size, request.takeProfitPx, 'tp'));
  if (request.stopLossPx) orders.push(protectiveOrder(market, isBuy, size, request.stopLossPx, 'sl'));

  const response = await callApi<OrderResponse>(
    '/api/hl/exchange',
    { type: 'order', params: { orders, grouping: orders.length > 1 ? 'normalTpsl' : 'na' } },
    accessToken,
  );
  const error = firstError(response);
  if (error) throw new Error(error);
  return response.response?.data?.statuses?.[0] ?? 'ok';
}

export async function closePosition(market: Market, size: number, accessToken: AccessToken) {
  return placeOrder(
    { market, isBuy: size < 0, size: Math.abs(size), kind: 'market', reduceOnly: true },
    accessToken,
  );
}

export async function cancelOrder(asset: number, oid: number, accessToken: AccessToken) {
  await cancelOrders(asset, [oid], accessToken);
}

export async function cancelOrders(asset: number, oids: number[], accessToken: AccessToken) {
  if (!oids.length) return;
  const response = await callApi<OrderResponse>(
    '/api/hl/exchange',
    { type: 'cancel', params: { cancels: oids.map((o) => ({ a: asset, o })) } },
    accessToken,
  );
  const error = firstError(response);
  if (error) throw new Error(error);
}

/**
 * Standalone reduce-only TP/SL triggers for an open position (signed size: >0 long, <0 short).
 * Each trigger is sized to the whole position, so it closes everything when it fires.
 */
export async function placePositionTpsl(
  market: Market,
  positionSize: number,
  prices: { takeProfitPx?: number; stopLossPx?: number },
  accessToken: AccessToken,
) {
  const size = roundSize(Math.abs(positionSize), market.szDecimals);
  if (Number(size) <= 0) throw new Error('Position size is below the minimum for this market');
  const isLong = positionSize > 0;
  const orders: WireOrder[] = [];
  if (prices.takeProfitPx) orders.push(protectiveOrder(market, isLong, size, prices.takeProfitPx, 'tp'));
  if (prices.stopLossPx) orders.push(protectiveOrder(market, isLong, size, prices.stopLossPx, 'sl'));
  if (!orders.length) return;
  const response = await callApi<OrderResponse>(
    '/api/hl/exchange',
    { type: 'order', params: { orders, grouping: 'na' } },
    accessToken,
  );
  const error = firstError(response);
  if (error) throw new Error(error);
}

export interface TpLadderRung {
  px: number;
  /** Share of the position this rung closes, 0–100. Rungs are disjoint slices. */
  pct: number;
}

/**
 * Partial TP/SL ladder for an open position: up to 2 take-profit rungs plus one
 * stop-loss rung (the server caps orders at 3 per call), each reduce-only and
 * sized to its % slice of the position.
 */
export async function placePositionTpLadder(
  market: Market,
  positionSize: number,
  tpRungs: TpLadderRung[],
  stopLoss: TpLadderRung | undefined,
  accessToken: AccessToken,
) {
  const absSize = Math.abs(positionSize);
  const isLong = positionSize > 0;
  const entries: Array<{ size: number; px: number; kind: 'tp' | 'sl' }> = [];
  for (const rung of tpRungs) {
    entries.push({ size: (absSize * rung.pct) / 100, px: rung.px, kind: 'tp' });
  }
  if (stopLoss) entries.push({ size: (absSize * stopLoss.pct) / 100, px: stopLoss.px, kind: 'sl' });

  // Round each slice down, then trim the last slice if rounding pushed the
  // total a hair past the position size.
  const sized = entries.map((entry) => ({ ...entry, sizeStr: roundSize(entry.size, market.szDecimals) }));
  const totalCoins = Number(roundSize(absSize, market.szDecimals));
  let sum = sized.reduce((acc, entry) => acc + Number(entry.sizeStr), 0);
  if (sum > totalCoins && sized.length) {
    const last = sized[sized.length - 1];
    last.sizeStr = roundSize(Math.max(Number(last.sizeStr) - (sum - totalCoins), 0), market.szDecimals);
    sum = sized.reduce((acc, entry) => acc + Number(entry.sizeStr), 0);
  }
  const orders = sized
    .filter((entry) => Number(entry.sizeStr) > 0)
    .map((entry) => protectiveOrder(market, isLong, entry.sizeStr, entry.px, entry.kind));
  if (!orders.length) throw new Error('No valid TP/SL rungs to place');
  if (orders.length > 3) throw new Error('TP/SL ladder is limited to 2 take-profits plus a stop loss');

  const response = await callApi<OrderResponse>(
    '/api/hl/exchange',
    { type: 'order', params: { orders, grouping: 'na' } },
    accessToken,
  );
  const error = firstError(response);
  if (error) throw new Error(error);
}

/** Flip a position to the other side at the same size with one market order. */
export async function reversePosition(market: Market, positionSize: number, accessToken: AccessToken) {
  return placeOrder(
    { market, isBuy: positionSize < 0, size: Math.abs(positionSize) * 2, kind: 'market', reduceOnly: false },
    accessToken,
  );
}

export interface SpotOrderRequest {
  market: SpotMarket;
  isBuy: boolean;
  size: number;
  kind: 'market' | 'limit';
  limitPx?: number;
}

/** Spot shares the order action; the asset id is `10000 + spot index`, with no reduce-only or triggers. */
export async function placeSpotOrder(request: SpotOrderRequest, accessToken: AccessToken): Promise<OrderStatus | string> {
  const { market, isBuy, kind } = request;
  const size = roundSize(request.size, market.szDecimals);
  if (Number(size) <= 0) throw new Error('Order size is below the minimum for this market');

  const price =
    kind === 'limit'
      ? (() => {
          if (!request.limitPx) throw new Error('Enter a limit price');
          return roundPrice(request.limitPx, market.szDecimals);
        })()
      : marketPrice(market, isBuy);

  const response = await callApi<OrderResponse>(
    '/api/hl/exchange',
    {
      type: 'order',
      params: {
        orders: [{ a: market.index, b: isBuy, p: price, s: size, r: false, t: { limit: { tif: kind === 'limit' ? 'Gtc' : 'FrontendMarket' } } }],
        grouping: 'na',
      },
    },
    accessToken,
  );
  const error = firstError(response);
  if (error) throw new Error(error);
  return response.response?.data?.statuses?.[0] ?? 'ok';
}

/** Move USDC between the perps margin balance and the spot balance. */
export async function transferUsdc(amount: number, toSpot: boolean, accessToken: AccessToken) {
  if (!(amount > 0)) throw new Error('Enter an amount');
  await callApi('/api/hl/exchange', { type: 'usdClassTransfer', params: { amount: amount.toFixed(2), toPerp: !toSpot } }, accessToken);
}

export async function updateLeverage(asset: number, leverage: number, isCross: boolean, accessToken: AccessToken) {
  await callApi('/api/hl/exchange', { type: 'updateLeverage', params: { asset, leverage, isCross } }, accessToken);
}

export async function withdrawToArbitrum(amount: number, accessToken: AccessToken) {
  await callApi('/api/hl/exchange', { type: 'withdraw', params: { amount: amount.toFixed(2) } }, accessToken);
}

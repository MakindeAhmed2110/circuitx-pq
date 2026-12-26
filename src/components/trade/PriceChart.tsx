import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import tagNotch from '../../assets/icons/tag-notch.svg';
import { Tabs } from '../Tabs';
import { useCandles, type Candle, type CandleInterval } from '../../hooks/useMarketData';
import { useStrkCandles } from '../../hooks/useAvnuMarketData';
import { MAX_PRICE_DECIMALS, coinSymbol } from '../../lib/hyperliquid';
import { formatPercent, formatPrice } from '../../lib/format';
import { bollinger, ema, macd, rsi, vwap, type HistPoint, type LinePoint } from '../../lib/indicators';

type ChartKind = 'candles' | 'line';

type OverlayId = 'ema20' | 'ema50' | 'ema200' | 'vwap' | 'bb';
type PaneId = 'rsi' | 'macd';

const OVERLAYS: Array<{ id: OverlayId; label: string; color: string }> = [
  { id: 'ema20', label: 'EMA 20', color: '#13ddc5' },
  { id: 'ema50', label: 'EMA 50', color: '#b8bcf9' },
  { id: 'ema200', label: 'EMA 200', color: '#f5c542' },
  { id: 'vwap', label: 'VWAP', color: '#ffffff' },
  { id: 'bb', label: 'BB', color: 'rgba(255,255,255,0.55)' },
];
const PANES: Array<{ id: PaneId; label: string }> = [
  { id: 'rsi', label: 'RSI' },
  { id: 'macd', label: 'MACD' },
];

const IND_KEY = 'circuitx.chart.indicators';

interface IndicatorState {
  overlays: Record<OverlayId, boolean>;
  panes: Record<PaneId, boolean>;
}

const DEFAULT_INDS: IndicatorState = {
  overlays: { ema20: true, ema50: true, ema200: false, vwap: false, bb: false },
  panes: { rsi: false, macd: false },
};

function loadIndicators(): IndicatorState {
  try {
    const raw = window.localStorage.getItem(IND_KEY);
    if (!raw) return DEFAULT_INDS;
    const parsed = JSON.parse(raw) as Partial<IndicatorState>;
    return {
      overlays: { ...DEFAULT_INDS.overlays, ...parsed.overlays },
      panes: { ...DEFAULT_INDS.panes, ...parsed.panes },
    };
  } catch {
    return DEFAULT_INDS;
  }
}

function toLinePoints(points: LinePoint[]) {
  return points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));
}

function toHist(points: HistPoint[]) {
  return points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value, color: p.color }));
}

function mergeBars(history: Candle[] | null | undefined, latest: Candle | null | undefined): Candle[] {
  if (!history?.length) return latest ? [latest] : [];
  if (!latest) return history;
  const last = history[history.length - 1];
  if (last.time === latest.time) return [...history.slice(0, -1), latest];
  if (latest.time > last.time) return [...history, latest];
  return history;
}

const INTERVALS: CandleInterval[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
const UP = '#26a69a';
const DOWN = '#ef5350';
const GRID = 'rgba(129, 139, 166, 0.2)';
const BAR_SPACING = 9;
const VISIBLE_BARS = 110;
const RIGHT_OFFSET = 6;

function toBar(c: Candle) {
  return { time: (c.time / 1000) as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close };
}

function toLine(c: Candle) {
  return { time: (c.time / 1000) as UTCTimestamp, value: c.close };
}

function toVolume(c: Candle) {
  return {
    time: (c.time / 1000) as UTCTimestamp,
    value: c.volume,
    color: c.close >= c.open ? 'rgba(38, 166, 154, 0.35)' : 'rgba(239, 83, 80, 0.35)',
  };
}

function useUtcClock(): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return new Date(now).toISOString().slice(11, 19);
}

function ChartTag({ parts }: { parts: string[] }) {
  return (
    <div className="chart-tag">
      <img src={tagNotch} alt="" className="chart-tag-notch" />
      {parts.map((part, i) => (
        <span key={part} className="chart-tag-part">
          {i > 0 && <span className="chart-tag-dot" />}
          {part}
        </span>
      ))}
    </div>
  );
}

function Legend({ candle }: { candle: Candle | null }) {
  if (!candle) return null;
  const change = candle.open ? ((candle.close - candle.open) / candle.open) * 100 : 0;
  const tone = candle.close >= candle.open ? 'up' : 'down';
  return (
    <div className="chart-legend">
      {(
        [
          ['O', candle.open],
          ['H', candle.high],
          ['L', candle.low],
          ['C', candle.close],
        ] as const
      ).map(([label, value]) => (
        <span key={label}>
          <span className="muted">{label}</span> <span className={tone}>{formatPrice(value)}</span>
        </span>
      ))}
      <span className={tone}>{formatPercent(change)}</span>
    </div>
  );
}

export function PriceChart({
  coin,
  szDecimals,
  feed = 'hyperliquid',
  spotSymbol,
  pricePrecision,
  spotLabel,
}: {
  coin: string;
  szDecimals: number;
  /** Starknet spot uses CoinMarketCap (AVNU impulse fallback). */
  feed?: 'hyperliquid' | 'cmc';
  spotSymbol?: string;
  pricePrecision?: number;
  spotLabel?: string;
}) {
  const [interval, setTimeframe] = useState<CandleInterval>('15m');
  const [kind, setKind] = useState<ChartKind>('candles');
  const [hovered, setHovered] = useState<Candle | null>(null);
  const [inds, setInds] = useState<IndicatorState>(() => (typeof window === 'undefined' ? DEFAULT_INDS : loadIndicators()));
  const hl = useCandles(feed === 'hyperliquid' ? coin : '', interval);
  const cmc = useStrkCandles(interval, feed === 'cmc', spotSymbol ?? 'STRK');
  const history = feed === 'cmc' ? cmc.history : hl.history;
  const latest = feed === 'cmc' ? cmc.latest : hl.latest;
  const feedLabel = feed === 'cmc' ? (cmc.source === 'avnu' ? 'AVNU' : cmc.source === 'history' ? 'STARKNET' : 'CMC') : 'HL';
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const line = useRef<ISeriesApi<'Line'> | null>(null);
  const volume = useRef<ISeriesApi<'Histogram'> | null>(null);
  const overlaySeries = useRef<Partial<Record<OverlayId | 'bbMid' | 'bbLower', ISeriesApi<'Line'>>>>({});
  const rsiSeries = useRef<ISeriesApi<'Line'> | null>(null);
  const macdLine = useRef<ISeriesApi<'Line'> | null>(null);
  const macdSignal = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHist = useRef<ISeriesApi<'Histogram'> | null>(null);
  const byTime = useRef(new Map<number, Candle>());
  const clock = useUtcClock();
  const bars = useMemo(() => mergeBars(history, latest), [history, latest]);

  useEffect(() => {
    window.localStorage.setItem(IND_KEY, JSON.stringify(inds));
  }, [inds]);

  useEffect(() => {
    if (!container.current) return;
    const instance = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#eeeeee',
        fontFamily: 'Roboto, system-ui, sans-serif',
        fontSize: 10,
        attributionLogo: false,
      },
      grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(148, 250, 238, 0.35)', labelBackgroundColor: '#13ddc5' },
        horzLine: { color: 'rgba(148, 250, 238, 0.35)', labelBackgroundColor: '#13ddc5' },
      },
      rightPriceScale: { borderColor: GRID, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: {
        borderColor: GRID,
        timeVisible: true,
        secondsVisible: false,
        barSpacing: BAR_SPACING,
        minBarSpacing: 2,
        rightOffset: RIGHT_OFFSET,
      },
    });
    candles.current = instance.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      priceLineColor: '#13ddc5',
      priceLineStyle: LineStyle.Dotted,
    });
    line.current = instance.addSeries(LineSeries, {
      color: '#13ddc5',
      lineWidth: 2,
      visible: false,
      priceLineColor: '#13ddc5',
      priceLineStyle: LineStyle.Dotted,
    });
    volume.current = instance.addSeries(HistogramSeries, {
      priceScaleId: '',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.current.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    const overlayOpts = {
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      lineWidth: 1 as const,
    };
    overlaySeries.current = {
      ema20: instance.addSeries(LineSeries, { ...overlayOpts, color: '#13ddc5', visible: false }),
      ema50: instance.addSeries(LineSeries, { ...overlayOpts, color: '#b8bcf9', visible: false }),
      ema200: instance.addSeries(LineSeries, { ...overlayOpts, color: '#f5c542', visible: false }),
      vwap: instance.addSeries(LineSeries, { ...overlayOpts, color: '#ffffff', lineStyle: LineStyle.Dashed, visible: false }),
      bb: instance.addSeries(LineSeries, { ...overlayOpts, color: 'rgba(184,188,249,0.7)', visible: false }),
      bbMid: instance.addSeries(LineSeries, { ...overlayOpts, color: 'rgba(255,255,255,0.35)', visible: false }),
      bbLower: instance.addSeries(LineSeries, { ...overlayOpts, color: 'rgba(184,188,249,0.7)', visible: false }),
    };
    instance.subscribeCrosshairMove((param) => {
      setHovered(param.time != null ? (byTime.current.get(Number(param.time)) ?? null) : null);
    });
    chart.current = instance;
    return () => {
      instance.remove();
      chart.current = null;
      overlaySeries.current = {};
      rsiSeries.current = null;
      macdLine.current = null;
      macdSignal.current = null;
      macdHist.current = null;
    };
  }, []);

  useEffect(() => {
    candles.current?.applyOptions({ visible: kind === 'candles' });
    line.current?.applyOptions({ visible: kind === 'line' });
  }, [kind]);

  useEffect(() => {
    const precision = pricePrecision ?? Math.min(6, Math.max(0, MAX_PRICE_DECIMALS - szDecimals));
    const priceFormat = { type: 'price' as const, precision, minMove: 10 ** -precision };
    candles.current?.applyOptions({ priceFormat });
    line.current?.applyOptions({ priceFormat });
  }, [szDecimals, pricePrecision]);

  useEffect(() => {
    if (!history) return;
    byTime.current = new Map(history.map((c) => [c.time / 1000, c]));
    candles.current?.setData(history.map(toBar));
    line.current?.setData(history.map(toLine));
    volume.current?.setData(history.map(toVolume));
    const count = history.length;
    if (count) {
      chart.current?.timeScale().setVisibleLogicalRange({
        from: Math.max(0, count - VISIBLE_BARS),
        to: count - 1 + RIGHT_OFFSET,
      });
    }
  }, [history]);

  useEffect(() => {
    if (!latest || !history) return;
    byTime.current.set(latest.time / 1000, latest);
    try {
      candles.current?.update(toBar(latest));
      line.current?.update(toLine(latest));
      volume.current?.update(toVolume(latest));
    } catch {
      // Out-of-order updates can arrive while switching interval; the next snapshot corrects them.
    }
  }, [latest, history]);

  useEffect(() => {
    const series = overlaySeries.current;
    series.ema20?.applyOptions({ visible: inds.overlays.ema20 });
    series.ema50?.applyOptions({ visible: inds.overlays.ema50 });
    series.ema200?.applyOptions({ visible: inds.overlays.ema200 });
    series.vwap?.applyOptions({ visible: inds.overlays.vwap });
    series.bb?.applyOptions({ visible: inds.overlays.bb });
    series.bbMid?.applyOptions({ visible: inds.overlays.bb });
    series.bbLower?.applyOptions({ visible: inds.overlays.bb });
  }, [inds.overlays]);

  useEffect(() => {
    if (!bars.length) return;
    overlaySeries.current.ema20?.setData(toLinePoints(ema(bars, 20)));
    overlaySeries.current.ema50?.setData(toLinePoints(ema(bars, 50)));
    overlaySeries.current.ema200?.setData(toLinePoints(ema(bars, 200)));
    overlaySeries.current.vwap?.setData(toLinePoints(vwap(bars)));
    const bb = bollinger(bars, 20, 2);
    overlaySeries.current.bb?.setData(toLinePoints(bb.upper));
    overlaySeries.current.bbMid?.setData(toLinePoints(bb.mid));
    overlaySeries.current.bbLower?.setData(toLinePoints(bb.lower));
  }, [bars]);

  useEffect(() => {
    const instance = chart.current;
    if (!instance) return;
    while (instance.panes().length > 1) instance.removePane(instance.panes().length - 1);
    rsiSeries.current = null;
    macdLine.current = null;
    macdSignal.current = null;
    macdHist.current = null;

    if (inds.panes.rsi) {
      instance.addPane();
      const paneIndex = instance.panes().length - 1;
      instance.panes()[paneIndex].setStretchFactor(0.22);
      rsiSeries.current = instance.addSeries(
        LineSeries,
        { color: '#13ddc5', lineWidth: 1, priceLineVisible: false, lastValueVisible: true, title: 'RSI' },
        paneIndex,
      );
      rsiSeries.current.createPriceLine({ price: 70, color: 'rgba(246,60,107,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '70' });
      rsiSeries.current.createPriceLine({ price: 30, color: 'rgba(16,237,191,0.55)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '30' });
      instance.priceScale('right', paneIndex).applyOptions({ scaleMargins: { top: 0.12, bottom: 0.12 } });
    }
    if (inds.panes.macd) {
      instance.addPane();
      const paneIndex = instance.panes().length - 1;
      instance.panes()[paneIndex].setStretchFactor(0.22);
      macdHist.current = instance.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'price', precision: 4, minMove: 0.0001 } },
        paneIndex,
      );
      macdLine.current = instance.addSeries(
        LineSeries,
        { color: '#13ddc5', lineWidth: 1, priceLineVisible: false, lastValueVisible: true, title: 'MACD' },
        paneIndex,
      );
      macdSignal.current = instance.addSeries(
        LineSeries,
        { color: '#b8bcf9', lineWidth: 1, priceLineVisible: false, lastValueVisible: false },
        paneIndex,
      );
    }
    const main = instance.panes()[0];
    if (main) main.setStretchFactor(inds.panes.rsi || inds.panes.macd ? 0.72 : 1);
  }, [inds.panes.rsi, inds.panes.macd]);

  useEffect(() => {
    if (!bars.length) return;
    if (rsiSeries.current && inds.panes.rsi) rsiSeries.current.setData(toLinePoints(rsi(bars, 14)));
    if (inds.panes.macd) {
      const m = macd(bars);
      macdLine.current?.setData(toLinePoints(m.macd));
      macdSignal.current?.setData(toLinePoints(m.signal));
      macdHist.current?.setData(toHist(m.hist));
    }
  }, [bars, inds.panes.rsi, inds.panes.macd]);

  const status = !history ? 'Loading chart…' : history.length === 0 ? 'No candles yet' : null;

  return (
    <div className="chart-panel">
      <ChartTag parts={[`${spotLabel ?? coinSymbol(coin)}-USD`, interval, feed === 'cmc' ? 'STARKNET' : feedLabel]} />
      {feed === 'cmc' && (
        <p className="chart-venue-note t-b3 muted">
          Starknet spot. {spotLabel ?? 'STRK'} buys and sells route through AVNU. Chart candles from{' '}
          {cmc.source === 'avnu' ? 'AVNU' : cmc.source === 'history' ? 'pair history' : 'CoinMarketCap'}.
        </p>
      )}
      <div className="chart-box">
        <div className="chart-top">
          <Tabs
            id="chart-kind"
            className="chart-tabs"
            tabs={[
              { value: 'candles', label: 'Candles' },
              { value: 'line', label: 'Line chart' },
            ]}
            value={kind}
            onChange={setKind}
          />
          <Legend candle={hovered ?? latest ?? history?.at(-1) ?? null} />
        </div>
        <div className="chart-inds" role="group" aria-label="Chart indicators">
          {OVERLAYS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={inds.overlays[item.id] ? 'chart-ind active' : 'chart-ind'}
              style={inds.overlays[item.id] ? { color: item.color, boxShadow: `inset 0 0 0 1px ${item.color}` } : undefined}
              onClick={() =>
                setInds((current) => ({
                  ...current,
                  overlays: { ...current.overlays, [item.id]: !current.overlays[item.id] },
                }))
              }
            >
              {item.label}
            </button>
          ))}
          <span className="chart-ind-sep" />
          {PANES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={inds.panes[item.id] ? 'chart-ind active' : 'chart-ind'}
              onClick={() =>
                setInds((current) => ({
                  ...current,
                  panes: { ...current.panes, [item.id]: !current.panes[item.id] },
                }))
              }
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="chart-canvas" ref={container} />
        {status && (
          <div className="chart-status">
            <span className="t-b2 muted pulse">{status}</span>
          </div>
        )}
        <div className="chart-bottom">
          <div className="chart-intervals">
            {INTERVALS.map((value) => (
              <button
                key={value}
                className={value === interval ? 'interval active' : 'interval'}
                onClick={() => setTimeframe(value)}
              >
                {value === '1d' ? '1D' : value}
              </button>
            ))}
          </div>
          <span className="chart-clock">
            {clock} <span className="chart-utc">(UTC)</span>
          </span>
        </div>
      </div>
    </div>
  );
}

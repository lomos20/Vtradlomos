import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  LineSeries,
  Time,
} from 'lightweight-charts';
import {Maximize2, RefreshCw} from 'lucide-react';
import {
  AssetSymbol,
  Candle,
  DataQualityReport,
  DirectionalScenario,
  LiveTick,
  MarketAssetCategory,
  Timeframe,
} from '../../shared/types';
import {formatCountdown, formatPrice, formatUtcTime, getAssetDecimals} from '../utils/formatters';
import {CatalogMarketItem, CATEGORY_LABELS_FR} from '../utils/marketCatalog';

export interface ChartStakedPosition {
  id: string;
  label: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  stakeUsd: number;
  pnlUsd: number;
  isClosedMarket?: boolean;
}

interface CandlestickChartProps {
  symbol: AssetSymbol;
  displayLabel?: string;
  timeframe: Timeframe;
  candles: Candle[];
  quality: DataQualityReport | null;
  liveTick?: LiveTick | null;
  activeScenario: DirectionalScenario | null;
  stakedPositions?: ChartStakedPosition[];
  marketCatalog?: CatalogMarketItem[];
  onSelectSymbol?: (sym: AssetSymbol) => void;
  onSelectTimeframe?: (tf: Timeframe) => void;
  loading: boolean;
  onRefresh: () => void;
}

const CHART_TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M45', 'H1', 'H4', 'D1', 'W1'];

function calcLatestRsi(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function calcEmaPoints(candles: Candle[], period: number): Array<{time: Time; value: number}> {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let sma = 0;
  for (let i = 0; i < period; i++) sma += candles[i].close;
  let prev = sma / period;
  const out: Array<{time: Time; value: number}> = [{time: candles[period - 1].time as Time, value: prev}];
  for (let i = period; i < candles.length; i++) {
    prev = candles[i].close * k + prev * (1 - k);
    out.push({time: candles[i].time as Time, value: prev});
  }
  return out;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  symbol,
  displayLabel,
  timeframe,
  candles,
  quality,
  liveTick,
  activeScenario,
  stakedPositions = [],
  marketCatalog = [],
  onSelectSymbol,
  onSelectTimeframe,
  loading,
  onRefresh,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const ema9Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema21Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const fittedKeyRef = useRef<string>('');
  const lastCandleStructureRef = useRef<string>('');

  const [showEmas, setShowEmas] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [tickNow, setTickNow] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setTickNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const candleByTime = useMemo(() => {
    const map = new Map<number, Candle>();
    for (const c of candles) map.set(c.time, c);
    return map;
  }, [candles]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    fittedKeyRef.current = '';
    lastCandleStructureRef.current = '';

    const chart = createChart(el, {
      layout: {
        background: {type: ColorType.Solid, color: '#0A1324'},
        textColor: '#94A3B8',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: {color: '#132038'},
        horzLines: {color: '#132038'},
      },
      crosshair: {
        vertLine: {color: '#334155', labelBackgroundColor: '#1E293B'},
        horzLine: {color: '#334155', labelBackgroundColor: '#1E293B'},
      },
      rightPriceScale: {
        borderColor: '#1A2942',
      },
      timeScale: {
        borderColor: '#1A2942',
        timeVisible: true,
        secondsVisible: timeframe === 'M1',
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
      height: 330,
    });

    const decimals = getAssetDecimals(
      symbol,
      candles.length > 0 ? candles[candles.length - 1].close : liveTick?.price ?? null
    );
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#F43F5E',
      borderUpColor: '#10B981',
      borderDownColor: '#F43F5E',
      wickUpColor: '#14B8A6',
      wickDownColor: '#FB7185',
      priceFormat: {
        type: 'price',
        precision: decimals,
        minMove: Math.pow(10, -decimals),
      },
    });

    const ema9 = chart.addSeries(LineSeries, {color: '#14B8A6', lineWidth: 1, priceLineVisible: false, lastValueVisible: false});
    const ema21 = chart.addSeries(LineSeries, {color: '#38BDF8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false});
    const ema50 = chart.addSeries(LineSeries, {color: '#F59E0B', lineWidth: 1, priceLineVisible: false, lastValueVisible: false});

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ema9Ref.current = ema9;
    ema21Ref.current = ema21;
    ema50Ref.current = ema50;

    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.applyOptions({width: containerRef.current.clientWidth});
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
    };
  }, [symbol, timeframe]);

  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !candleSeries) return;

    const handler = (param: {time?: Time}) => {
      if (typeof param.time === 'number') {
        setHoveredCandle(candleByTime.get(param.time) || null);
      } else {
        setHoveredCandle(null);
      }
    };
    chart.subscribeCrosshairMove(handler);
    return () => chart.unsubscribeCrosshairMove(handler);
  }, [candleByTime]);

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const ema9 = ema9Ref.current;
    const ema21 = ema21Ref.current;
    const ema50 = ema50Ref.current;
    if (!candleSeries || !ema9 || !ema21 || !ema50 || candles.length === 0) return;

    const firstTime = candles[0].time;
    const lastCandle = candles[candles.length - 1];
    const structureSig = `${symbol}:${timeframe}:${candles.length}:${firstTime}:${candles.length > 1 ? candles[candles.length - 2].time : 0}`;

    // If only the active forming candle updated (live tick), use lightweight `.update()` without resetting user zoom
    if (lastCandleStructureRef.current === structureSig) {
      candleSeries.update({
        time: lastCandle.time as Time,
        open: lastCandle.open,
        high: lastCandle.high,
        low: lastCandle.low,
        close: lastCandle.close,
      });
    } else {
      lastCandleStructureRef.current = structureSig;
      candleSeries.setData(
        candles.map((c) => ({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );

      const closedOnly = candles.filter((c) => c.isClosed);
      ema9.setData(showEmas ? calcEmaPoints(closedOnly, 9) : []);
      ema21.setData(showEmas ? calcEmaPoints(closedOnly, 21) : []);
      ema50.setData(showEmas ? calcEmaPoints(closedOnly, 50) : []);
    }

    // Update chart price precision dynamically when candle values arrive
    const dec = getAssetDecimals(symbol, lastCandle.close);
    candleSeries.applyOptions({
      priceFormat: {
        type: 'price',
        precision: dec,
        minMove: Math.pow(10, -dec),
      },
    });

    // Only auto-fit viewport on first load of a (symbol, timeframe) pair so zoom/pan stays intact on live ticks
    const pairKey = `${symbol}:${timeframe}`;
    if (fittedKeyRef.current !== pairKey) {
      fittedKeyRef.current = pairKey;
      chartRef.current?.timeScale().fitContent();
    }
  }, [candles, symbol, timeframe, showEmas]);

  // Update EMAs immediately when toggle changes
  useEffect(() => {
    const ema9 = ema9Ref.current;
    const ema21 = ema21Ref.current;
    const ema50 = ema50Ref.current;
    if (!ema9 || !ema21 || !ema50) return;
    const closedOnly = candles.filter((c) => c.isClosed);
    ema9.setData(showEmas ? calcEmaPoints(closedOnly, 9) : []);
    ema21.setData(showEmas ? calcEmaPoints(closedOnly, 21) : []);
    ema50.setData(showEmas ? calcEmaPoints(closedOnly, 50) : []);
  }, [showEmas, candles.length]);

  // Update SL/TP conditional price lines + active staked position lines
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    if (!candleSeries) return;

    for (const pl of priceLinesRef.current) {
      candleSeries.removePriceLine(pl);
    }
    priceLinesRef.current = [];

    // Always draw user's active staked position(s) on this market first
    stakedPositions.forEach((pos, idx) => {
      const tag = stakedPositions.length > 1 ? `#${idx + 1}` : '';
      if (pos.entryPrice !== null && Number.isFinite(pos.entryPrice) && pos.entryPrice > 0) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: pos.entryPrice,
            color: '#F59E0B',
            lineWidth: 2,
            lineStyle: 0,
            axisLabelVisible: true,
            title: `Mise ${pos.direction}${tag} ($${pos.stakeUsd.toFixed(0)})`,
          })
        );
      }
      if (pos.stopLoss !== null && Number.isFinite(pos.stopLoss) && pos.stopLoss > 0) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: pos.stopLoss,
            color: '#F43F5E',
            lineWidth: 2,
            lineStyle: 2,
            axisLabelVisible: true,
            title: `SL Mise${tag}`,
          })
        );
      }
      if (pos.takeProfit !== null && Number.isFinite(pos.takeProfit) && pos.takeProfit > 0) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: pos.takeProfit,
            color: '#10B981',
            lineWidth: 2,
            lineStyle: 2,
            axisLabelVisible: true,
            title: `TP Mise${tag}`,
          })
        );
      }
    });

    if (showLevels && activeScenario && activeScenario.entryPrice !== null && activeScenario.stopLoss !== null) {
      priceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: activeScenario.entryPrice,
          color: '#38BDF8',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'Entrée',
        })
      );
      priceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: activeScenario.stopLoss,
          color: '#F43F5E',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'SL',
        })
      );
      activeScenario.takeProfits.slice(0, 3).forEach((tp) => {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: tp.price,
            color: '#10B981',
            lineWidth: 1,
            lineStyle: 3,
            axisLabelVisible: true,
            title: tp.label,
          })
        );
      });
    }
  }, [showLevels, activeScenario, stakedPositions, symbol, timeframe]);

  const latestCandle = candles.length > 0 ? candles[candles.length - 1] : null;
  const inspected = hoveredCandle || latestCandle;
  const displayedPrice = !hoveredCandle && liveTick ? liveTick.price : inspected?.close ?? null;
  const isPositive = inspected ? (displayedPrice ?? inspected.close) >= inspected.open : true;

  const closedStats = useMemo(() => {
    const closedOnly = candles.filter((c) => c.isClosed);
    const ema9Pts = calcEmaPoints(closedOnly, 9);
    const ema21Pts = calcEmaPoints(closedOnly, 21);
    const ema50Pts = calcEmaPoints(closedOnly, 50);
    const rsi14 = calcLatestRsi(closedOnly, 14);
    const firstClose = closedOnly.length > 0 ? closedOnly[0].close : null;
    const latestClose = displayedPrice ?? latestCandle?.close ?? null;
    const changePct =
      firstClose && latestClose && firstClose > 0
        ? Number((((latestClose - firstClose) / firstClose) * 100).toFixed(2))
        : null;
    return {
      ema9: ema9Pts.length > 0 ? ema9Pts[ema9Pts.length - 1].value : null,
      ema21: ema21Pts.length > 0 ? ema21Pts[ema21Pts.length - 1].value : null,
      ema50: ema50Pts.length > 0 ? ema50Pts[ema50Pts.length - 1].value : null,
      rsi14,
      changePct,
    };
  }, [candles, displayedPrice, latestCandle?.close]);

  const remaining =
    quality?.expectedNextCloseTime !== null && quality?.expectedNextCloseTime !== undefined
      ? Math.max(0, quality.expectedNextCloseTime - tickNow)
      : null;

  return (
    <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] overflow-hidden">
      {/* Chart Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#1A2942]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {marketCatalog.length > 0 && onSelectSymbol ? (
            <select
              value={symbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              aria-label="Changer d'actif Deriv sur le graphique"
              className="text-xs font-bold text-teal-300 bg-teal-500/10 border border-teal-500/30 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-teal-400 cursor-pointer max-w-[230px]"
            >
              {(['SYNTHETIC', 'FOREX', 'COMMODITIES', 'CRYPTO', 'INDICES'] as MarketAssetCategory[]).map((cat) => {
                const items = marketCatalog.filter((m) => m.category === cat);
                if (items.length === 0) return null;
                return (
                  <optgroup key={cat} label={CATEGORY_LABELS_FR[cat]}>
                    {items.map((item) => (
                      <option key={item.derivSymbol} value={item.symbol} className="bg-[#0B101B] text-white">
                        {item.displayName} ({item.symbol}){item.isOpen ? '' : ' [Fermé]'}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          ) : (
            <span className="text-xs font-bold text-teal-300 bg-teal-500/10 border border-teal-500/30 px-2 py-0.5 rounded-md">
              {displayLabel || symbol}
            </span>
          )}
          <span
            className={`text-lg font-bold font-mono tabular-nums ${
              isPositive ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {displayedPrice !== null ? formatPrice(symbol, displayedPrice) : '—'}
          </span>
          {closedStats.changePct !== null && (
            <span
              className={`text-xs font-mono font-bold tabular-nums ${
                closedStats.changePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {closedStats.changePct >= 0 ? '+' : ''}
              {closedStats.changePct}%
            </span>
          )}
          {!hoveredCandle && liveTick?.bid !== undefined && liveTick?.ask !== undefined && (
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              Bid {formatPrice(symbol, liveTick.bid)} / Ask {formatPrice(symbol, liveTick.ask)}
            </span>
          )}
          <span className="text-xs text-slate-400">
            {inspected
              ? inspected.isClosed
                ? 'Bougie clôturée'
                : 'En direct'
              : 'Flux indisponible'}
          </span>
          <span className="text-xs text-slate-600" aria-hidden="true">·</span>
          <span className="text-xs font-mono tabular-nums text-teal-400">
            Clôture dans {formatCountdown(remaining)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onSelectTimeframe && (
            <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#070A10] border border-[#1A2942] mr-1">
              {CHART_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onSelectTimeframe(tf)}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-semibold cursor-pointer ${
                    timeframe === tf ? 'bg-teal-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowEmas((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors min-h-[36px] ${
              showEmas ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30' : 'text-slate-400 hover:text-slate-200 border border-[#1A2942]'
            }`}
          >
            EMA
          </button>
          <button
            type="button"
            onClick={() => setShowLevels((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors min-h-[36px] ${
              showLevels ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30' : 'text-slate-400 hover:text-slate-200 border border-[#1A2942]'
            }`}
          >
            SL/TP
          </button>
          <button
            type="button"
            onClick={() => chartRef.current?.timeScale().fitContent()}
            aria-label="Réinitialiser le zoom"
            className="p-2 rounded-lg text-slate-400 hover:text-white border border-[#1A2942] min-h-[36px] min-w-[36px] flex items-center justify-center"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Actualiser les bougies"
            className="p-2 rounded-lg text-slate-400 hover:text-white border border-[#1A2942] min-h-[36px] min-w-[36px] flex items-center justify-center disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live Multi-Asset Quantitative Strip (EMA 9/21/50 + RSI 14) */}
      {(closedStats.ema9 !== null || closedStats.rsi14 !== null) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 bg-[#070A10] border-b border-[#1A2942] text-[11px] font-mono tabular-nums text-slate-400">
          {closedStats.ema9 !== null && (
            <span>
              <span className="text-teal-400">EMA9</span> {formatPrice(symbol, closedStats.ema9)}
            </span>
          )}
          {closedStats.ema21 !== null && (
            <span>
              <span className="text-sky-400">EMA21</span> {formatPrice(symbol, closedStats.ema21)}
            </span>
          )}
          {closedStats.ema50 !== null && (
            <span>
              <span className="text-amber-400">EMA50</span> {formatPrice(symbol, closedStats.ema50)}
            </span>
          )}
          {closedStats.rsi14 !== null && (
            <span>
              <span className="text-slate-300">RSI(14)</span>{' '}
              <span
                className={
                  closedStats.rsi14 >= 70
                    ? 'text-rose-400 font-bold'
                    : closedStats.rsi14 <= 30
                      ? 'text-emerald-400 font-bold'
                      : 'text-white'
                }
              >
                {closedStats.rsi14}
              </span>
            </span>
          )}
          <span className="ml-auto text-slate-500">
            {candles.length} bougies · {timeframe}
          </span>
        </div>
      )}

      {/* Live Staked Position Overlay Banner on Chart */}
      {stakedPositions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-amber-500/10 border-b border-amber-500/25 text-xs">
          <span className="font-bold text-amber-300 uppercase tracking-wider text-[10px]">
            En cours sur ce graphique :
          </span>
          {stakedPositions.map((pos) => (
            <div
              key={pos.id}
              className="flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-[#060B16]/90 border border-amber-500/30 font-mono text-[11px]"
            >
              <span className={pos.direction === 'BUY' ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'}>
                {pos.direction}
              </span>
              <span className="text-slate-300">Mise ${pos.stakeUsd.toFixed(2)}</span>
              {pos.entryPrice !== null && (
                <span className="text-amber-300">Entrée {formatPrice(symbol, pos.entryPrice)}</span>
              )}
              {pos.stopLoss !== null && (
                <span className="text-rose-300">SL {formatPrice(symbol, pos.stopLoss)}</span>
              )}
              {pos.takeProfit !== null && (
                <span className="text-emerald-300">TP {formatPrice(symbol, pos.takeProfit)}</span>
              )}
              <span className={`font-bold ${pos.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {pos.pnlUsd >= 0 ? '+' : ''}${pos.pnlUsd.toFixed(2)}
              </span>
              {pos.isClosedMarket && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                  Marché fermé
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* OHLC + Timing Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#0A1324] border-b border-[#1A2942] text-xs font-mono tabular-nums text-slate-400">
        {inspected ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>O {formatPrice(symbol, inspected.open)}</span>
            <span>H {formatPrice(symbol, inspected.high)}</span>
            <span>L {formatPrice(symbol, inspected.low)}</span>
            <span>C {formatPrice(symbol, displayedPrice ?? inspected.close)}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>{formatUtcTime(inspected.time)}</span>
          </div>
        ) : (
          <span>En attente de bougies valides…</span>
        )}
        <div className="text-[11px] text-slate-500">
          Flux : {liveTick?.source || quality?.primarySource || '—'} ·{' '}
          {formatUtcTime(liveTick?.timestamp || quality?.serverTime)}
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="relative w-full bg-[#0A1324]">
        {candles.length === 0 ? (
          <div className="h-[330px] flex flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-medium text-teal-400">Chargement du flux graphique…</p>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              Connexion au flux Deriv en direct pour {displayLabel || symbol} ({timeframe}). Aucun prix fictif n’est généré.
            </p>
          </div>
        ) : (
          <div ref={containerRef} className="w-full h-[330px]" />
        )}
      </div>

      {/* Stale / Quality Warning Banner */}
      {quality?.isStale && (
        <div className="px-4 py-2 bg-amber-500/10 border-t border-amber-500/20 text-xs text-amber-300">
          Donnée ancienne / figée : {quality.staleReason || 'Actualisation en attente. Calculs nécessitant des données fraîches suspendus.'}
        </div>
      )}
    </section>
  );
};

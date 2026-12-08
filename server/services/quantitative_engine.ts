import {TIMEFRAMES} from '../config.ts';
import {
  AssetSymbol,
  Candle,
  QuantitativePacket,
  Timeframe,
  TimeframeSummary,
} from '../../shared/types.ts';
import {buildM45FromM15, splitClosedAndForming} from './candle_manager.ts';
import {computeIndicatorSnapshot} from './indicators.ts';
import {evaluateDataQuality, marketDataManager} from './market_data.ts';
import {analyzeMarketStructure} from './market_structure.ts';
import {buildDirectionalScenarios} from './scenario_engine.ts';

function summarizeTimeframe(
  tf: Timeframe,
  candles: Candle[],
  serverTime: number,
  isStale: boolean
): TimeframeSummary {
  const {closed, lastClosed} = splitClosedAndForming(candles, tf, serverTime);
  const ind = computeIndicatorSnapshot(closed);
  const str = analyzeMarketStructure(closed, ind);

  let emaAligned: TimeframeSummary['emaAligned'] = 'INDISPONIBLE';
  if (ind.ema9 !== null && ind.ema21 !== null && ind.ema50 !== null) {
    if (ind.ema9 > ind.ema21 && ind.ema21 > ind.ema50) emaAligned = 'HAUSSIER';
    else if (ind.ema9 < ind.ema21 && ind.ema21 < ind.ema50) emaAligned = 'BAISSIER';
    else emaAligned = 'MIXTE';
  }

  let bullPts = 0;
  let bearPts = 0;
  if (emaAligned === 'HAUSSIER') bullPts += 35;
  else if (emaAligned === 'BAISSIER') bearPts += 35;
  if (str.trend === 'HAUSSIÈRE') bullPts += 30;
  else if (str.trend === 'BAISSIÈRE') bearPts += 30;
  if (ind.rsi14 !== null) {
    if (ind.rsi14 > 53) bullPts += 20;
    else if (ind.rsi14 < 47) bearPts += 20;
  }
  if (ind.macd !== null) {
    if (ind.macd.histogram > 0) bullPts += 15;
    else if (ind.macd.histogram < 0) bearPts += 15;
  }

  let bias: TimeframeSummary['bias'] = 'NEUTRE';
  let score = 50;
  if (bullPts - bearPts >= 20) {
    bias = 'HAUSSIER';
    score = Math.min(100, 50 + Math.round((bullPts - bearPts) / 2));
  } else if (bearPts - bullPts >= 20) {
    bias = 'BAISSIER';
    score = Math.min(100, 50 + Math.round((bearPts - bullPts) / 2));
  }

  return {
    timeframe: tf,
    horizon: TIMEFRAMES.find((t) => t.tf === tf)!.horizon,
    bias,
    score,
    rsi14: ind.rsi14,
    emaAligned,
    lastClosedTime: lastClosed ? lastClosed.time : null,
    isStale,
  };
}

export function buildPacketFromCandles(
  symbol: AssetSymbol,
  primaryTf: Timeframe,
  rawCandles: Candle[],
  sourceLabel = 'Deriv Public WS (Live)'
): {
  candles: Candle[];
  packet: QuantitativePacket;
} {
  const serverTime = Math.floor(Date.now() / 1000);
  let normalizedCandles = [...rawCandles].sort((a, b) => a.time - b.time);

  // If M45 is requested and client relayed M15 candles, aggregate M15x3 strictly
  if (
    primaryTf === 'M45' &&
    normalizedCandles.length >= 3 &&
    normalizedCandles[0].closeTime - normalizedCandles[0].time === 900
  ) {
    const m45 = buildM45FromM15(normalizedCandles, serverTime);
    normalizedCandles = m45.forming ? [...m45.closed, m45.forming] : m45.closed;
  }

  const quality = evaluateDataQuality(
    symbol,
    primaryTf,
    normalizedCandles,
    normalizedCandles.length > 0 ? 'CONNECTED' : 'DISCONNECTED',
    sourceLabel,
    normalizedCandles.length > 0 ? 'CONNECTED' : 'DISCONNECTED',
    serverTime
  );

  const {closed, forming, lastClosed} = splitClosedAndForming(
    normalizedCandles,
    primaryTf,
    quality.serverTime
  );

  const indicators = computeIndicatorSnapshot(closed);
  const structure = analyzeMarketStructure(closed, indicators);
  const {bullish, bearish} = buildDirectionalScenarios(
    symbol,
    primaryTf,
    closed,
    indicators,
    structure,
    quality.isStale
  );

  const primarySummary = summarizeTimeframe(primaryTf, normalizedCandles, quality.serverTime, quality.isStale);
  const tfResults: TimeframeSummary[] = TIMEFRAMES.map((spec) => {
    if (spec.tf === primaryTf) return primarySummary;
    return {
      timeframe: spec.tf,
      horizon: spec.horizon,
      bias: 'NEUTRE',
      score: 50,
      rsi14: null,
      emaAligned: 'INDISPONIBLE',
      lastClosedTime: null,
      isStale: false,
    };
  });

  const targetBias =
    primarySummary.bias !== 'NEUTRE'
      ? primarySummary.bias
      : bullish.concordanceScore >= bearish.concordanceScore
        ? 'HAUSSIER'
        : 'BAISSIER';

  const concordantTimeframes = primarySummary.bias === targetBias ? [primaryTf] : [];
  const divergentTimeframes: Timeframe[] = [];
  const primaryDirectionalScore = Math.max(bullish.concordanceScore, bearish.concordanceScore);
  const globalConcordanceScore = Math.min(100, Math.round(primaryDirectionalScore));

  return {
    candles: normalizedCandles,
    packet: {
      symbol,
      timeframe: primaryTf,
      generatedAt: serverTime,
      quality,
      lastClosedCandle: lastClosed,
      formingCandle: forming,
      indicators,
      structure,
      bullishScenario: bullish,
      bearishScenario: bearish,
      multiTimeframe: tfResults,
      globalConcordanceScore,
      concordantTimeframes,
      divergentTimeframes,
    },
  };
}

export async function buildQuantitativePacket(
  symbol: AssetSymbol,
  primaryTf: Timeframe,
  forceRefresh = false
): Promise<{
  candles: Candle[];
  packet: QuantitativePacket;
}> {
  const primaryData = await marketDataManager.getCandles(symbol, primaryTf, forceRefresh);
  const {closed, forming, lastClosed} = splitClosedAndForming(
    primaryData.candles,
    primaryTf,
    primaryData.quality.serverTime
  );

  const indicators = computeIndicatorSnapshot(closed);
  const structure = analyzeMarketStructure(closed, indicators);
  const {bullish, bearish} = buildDirectionalScenarios(
    symbol,
    primaryTf,
    closed,
    indicators,
    structure,
    primaryData.quality.isStale
  );

  // Gather multi-timeframe summaries in parallel using centralized cache
  const tfResults = await Promise.all(
    TIMEFRAMES.map(async (spec) => {
      if (spec.tf === primaryTf) {
        return summarizeTimeframe(spec.tf, primaryData.candles, primaryData.quality.serverTime, primaryData.quality.isStale);
      }
      const res = await marketDataManager.getCandles(symbol, spec.tf, false);
      return summarizeTimeframe(spec.tf, res.candles, res.quality.serverTime, res.quality.isStale);
    })
  );

  const primarySummary = tfResults.find((t) => t.timeframe === primaryTf)!;
  const targetBias =
    primarySummary.bias !== 'NEUTRE'
      ? primarySummary.bias
      : bullish.concordanceScore >= bearish.concordanceScore
        ? 'HAUSSIER'
        : 'BAISSIER';

  const concordantTimeframes = tfResults
    .filter((t) => t.bias === targetBias)
    .map((t) => t.timeframe);
  const divergentTimeframes = tfResults
    .filter((t) => t.bias !== 'NEUTRE' && t.bias !== targetBias)
    .map((t) => t.timeframe);

  const primaryDirectionalScore = Math.max(bullish.concordanceScore, bearish.concordanceScore);
  const mtfBonus = Math.round((concordantTimeframes.length / TIMEFRAMES.length) * 25);
  const globalConcordanceScore = Math.min(100, Math.round(primaryDirectionalScore * 0.75 + mtfBonus));

  return {
    candles: primaryData.candles,
    packet: {
      symbol,
      timeframe: primaryTf,
      generatedAt: Math.floor(Date.now() / 1000),
      quality: primaryData.quality,
      lastClosedCandle: lastClosed,
      formingCandle: forming,
      indicators,
      structure,
      bullishScenario: bullish,
      bearishScenario: bearish,
      multiTimeframe: tfResults,
      globalConcordanceScore,
      concordantTimeframes,
      divergentTimeframes,
    },
  };
}

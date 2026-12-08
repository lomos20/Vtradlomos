import {
  Candle,
  IndicatorSnapshot,
  MarketStructureSnapshot,
  PatternSignal,
  StructureLevel,
} from '../../shared/types.ts';
import {computeRSISeries} from './indicators.ts';

interface PivotPoint {
  index: number;
  time: number;
  price: number;
  kind: 'HIGH' | 'LOW';
}

function findPivots(candles: Candle[], wing = 3): PivotPoint[] {
  const pivots: PivotPoint[] = [];
  if (candles.length < wing * 2 + 1) return pivots;

  for (let i = wing; i < candles.length - wing; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - wing; j <= i + wing; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isHigh = false;
      if (candles[j].low <= cur.low) isLow = false;
    }
    if (isHigh) pivots.push({index: i, time: cur.time, price: cur.high, kind: 'HIGH'});
    if (isLow) pivots.push({index: i, time: cur.time, price: cur.low, kind: 'LOW'});
  }
  return pivots;
}

function clusterLevels(
  pivots: PivotPoint[],
  type: 'SUPPORT' | 'RESISTANCE',
  tolerance: number,
  currentPrice: number
): StructureLevel[] {
  const filtered = pivots.filter((p) => (type === 'SUPPORT' ? p.price <= currentPrice * 1.002 : p.price >= currentPrice * 0.998));
  const clusters: Array<{prices: number[]; lastTouchTime: number}> = [];

  for (const p of filtered) {
    let matched = false;
    for (const c of clusters) {
      const avg = c.prices.reduce((a, b) => a + b, 0) / c.prices.length;
      if (Math.abs(p.price - avg) <= tolerance) {
        c.prices.push(p.price);
        c.lastTouchTime = Math.max(c.lastTouchTime, p.time);
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({prices: [p.price], lastTouchTime: p.time});
    }
  }

  return clusters
    .map((c) => {
      const avg = c.prices.reduce((a, b) => a + b, 0) / c.prices.length;
      const touches = c.prices.length;
      const strength: StructureLevel['strength'] = touches >= 3 ? 'FORT' : touches === 2 ? 'MODÉRÉ' : 'MINEUR';
      return {
        price: avg,
        type,
        touches,
        strength,
        lastTouchTime: c.lastTouchTime,
      };
    })
    .sort((a, b) =>
      type === 'SUPPORT' ? b.price - a.price : a.price - b.price
    )
    .slice(0, 4);
}

export function analyzeMarketStructure(
  closedCandles: Candle[],
  indicators: IndicatorSnapshot
): MarketStructureSnapshot {
  const closed = closedCandles.filter((c) => c.isClosed);
  if (closed.length < 15) {
    return {
      trend: 'RANGE',
      structureTag: 'Données insuffisantes (<15 bougies)',
      swingHigh: null,
      swingLow: null,
      supports: [],
      resistances: [],
      momentumState: 'NEUTRE',
      volatilityRegime: 'NORMALE',
      atrPercent: null,
      patterns: [],
    };
  }

  const recent = closed.slice(-140);
  const last = recent[recent.length - 1];
  const prev = recent[recent.length - 2];
  const atr = indicators.atr14 ?? (last.high - last.low || last.close * 0.002);
  const tolerance = atr * 0.45;

  const pivots = findPivots(recent, 3);
  const highs = pivots.filter((p) => p.kind === 'HIGH');
  const lows = pivots.filter((p) => p.kind === 'LOW');

  const lastTwoHighs = highs.slice(-2);
  const lastTwoLows = lows.slice(-2);

  const swingHigh = highs.length > 0 ? highs[highs.length - 1].price : Math.max(...recent.slice(-20).map((c) => c.high));
  const swingLow = lows.length > 0 ? lows[lows.length - 1].price : Math.min(...recent.slice(-20).map((c) => c.low));

  let trend: MarketStructureSnapshot['trend'] = 'RANGE';
  let structureTag = 'Consolidation / Range';

  if (lastTwoHighs.length === 2 && lastTwoLows.length === 2) {
    const hh = lastTwoHighs[1].price > lastTwoHighs[0].price;
    const hl = lastTwoLows[1].price > lastTwoLows[0].price;
    const lh = lastTwoHighs[1].price < lastTwoHighs[0].price;
    const ll = lastTwoLows[1].price < lastTwoLows[0].price;

    if (hh && hl) {
      trend = 'HAUSSIÈRE';
      structureTag = last.close > lastTwoHighs[1].price ? 'HH / HL (BOS Haussier)' : 'HH / HL';
    } else if (lh && ll) {
      trend = 'BAISSIÈRE';
      structureTag = last.close < lastTwoLows[1].price ? 'LH / LL (BOS Baissier)' : 'LH / LL';
    } else if (last.close > lastTwoHighs[1].price) {
      trend = 'HAUSSIÈRE';
      structureTag = 'CHoCH Haussier';
    } else if (last.close < lastTwoLows[1].price) {
      trend = 'BAISSIÈRE';
      structureTag = 'CHoCH Baissier';
    }
  }

  const supports = clusterLevels(lows, 'SUPPORT', tolerance, last.close);
  const resistances = clusterLevels(highs, 'RESISTANCE', tolerance, last.close);

  // Momentum state
  let momentumScore = 0;
  if (indicators.rsi14 !== null) {
    if (indicators.rsi14 >= 60) momentumScore += 1;
    else if (indicators.rsi14 <= 40) momentumScore -= 1;
  }
  if (indicators.macd !== null) {
    if (indicators.macd.histogram > 0 && indicators.macd.line > indicators.macd.signal) momentumScore += 1;
    else if (indicators.macd.histogram < 0 && indicators.macd.line < indicators.macd.signal) momentumScore -= 1;
  }
  if (indicators.ema9 !== null && indicators.ema21 !== null) {
    if (indicators.ema9 > indicators.ema21 && last.close > indicators.ema9) momentumScore += 1;
    else if (indicators.ema9 < indicators.ema21 && last.close < indicators.ema9) momentumScore -= 1;
  }

  let momentumState: MarketStructureSnapshot['momentumState'] = 'NEUTRE';
  if (momentumScore >= 3) momentumState = 'FORT_HAUSSIER';
  else if (momentumScore >= 1) momentumState = 'MODÉRÉ_HAUSSIER';
  else if (momentumScore <= -3) momentumState = 'FORT_BAISSIER';
  else if (momentumScore <= -1) momentumState = 'MODÉRÉ_BAISSIER';

  // Volatility regime
  const atrPercent = last.close > 0 ? (atr / last.close) * 100 : null;
  let volatilityRegime: MarketStructureSnapshot['volatilityRegime'] = 'NORMALE';
  if (indicators.bollinger) {
    const bw = indicators.bollinger.bandwidthPct;
    if (bw < 0.35) volatilityRegime = 'BASSE';
    else if (bw > 2.2) volatilityRegime = 'EXTRÊME';
    else if (bw > 1.1) volatilityRegime = 'ÉLEVÉE';
  }

  // Pattern detection: Cassure, Retest, Retournement, Divergence
  const patterns: PatternSignal[] = [];

  if (swingHigh && prev.close <= swingHigh && last.close > swingHigh) {
    patterns.push({
      type: 'CASSURE',
      direction: 'HAUSSIER',
      description: `Cassure clôturée au-dessus du sommet de structure (${swingHigh.toFixed(4)})`,
      referencePrice: swingHigh,
      candleTime: last.time,
    });
  }
  if (swingLow && prev.close >= swingLow && last.close < swingLow) {
    patterns.push({
      type: 'CASSURE',
      direction: 'BAISSIER',
      description: `Cassure clôturée sous le creux de structure (${swingLow.toFixed(4)})`,
      referencePrice: swingLow,
      candleTime: last.time,
    });
  }

  // Retest detection near nearest support / resistance
  for (const sup of supports) {
    if (last.low <= sup.price + tolerance * 0.5 && last.close > sup.price) {
      patterns.push({
        type: 'RETEST',
        direction: 'HAUSSIER',
        description: `Retest haussier sur support (${sup.touches} touches)`,
        referencePrice: sup.price,
        candleTime: last.time,
      });
      break;
    }
  }
  for (const res of resistances) {
    if (last.high >= res.price - tolerance * 0.5 && last.close < res.price) {
      patterns.push({
        type: 'RETEST',
        direction: 'BAISSIER',
        description: `Rejet sur résistance (${res.touches} touches)`,
        referencePrice: res.price,
        candleTime: last.time,
      });
      break;
    }
  }

  // Engulfing reversal detection
  const prevBody = Math.abs(prev.close - prev.open);
  const lastBody = Math.abs(last.close - last.open);
  if (prev.close < prev.open && last.close > last.open && last.close > prev.open && last.open <= prev.close && lastBody > prevBody * 1.1) {
    patterns.push({
      type: 'RETOURNEMENT',
      direction: 'HAUSSIER',
      description: 'Avalement haussier clôturé (Engulfing)',
      referencePrice: last.close,
      candleTime: last.time,
    });
  } else if (prev.close > prev.open && last.close < last.open && last.close < prev.open && last.open >= prev.close && lastBody > prevBody * 1.1) {
    patterns.push({
      type: 'RETOURNEMENT',
      direction: 'BAISSIER',
      description: 'Avalement baissier clôturé (Engulfing)',
      referencePrice: last.close,
      candleTime: last.time,
    });
  }

  // RSI Divergence detection on last two swing pivots
  const rsiSeries = computeRSISeries(recent.map((c) => c.close), 14);
  if (lastTwoHighs.length === 2 && rsiSeries.length === recent.length) {
    const r1 = rsiSeries[lastTwoHighs[0].index];
    const r2 = rsiSeries[lastTwoHighs[1].index];
    if (!Number.isNaN(r1) && !Number.isNaN(r2) && lastTwoHighs[1].price > lastTwoHighs[0].price && r2 < r1 - 2) {
      patterns.push({
        type: 'DIVERGENCE',
        direction: 'BAISSIER',
        description: `Divergence baissière RSI (${r1.toFixed(1)} → ${r2.toFixed(1)}) sur nouveau sommet`,
        referencePrice: lastTwoHighs[1].price,
        candleTime: lastTwoHighs[1].time,
      });
    }
  }
  if (lastTwoLows.length === 2 && rsiSeries.length === recent.length) {
    const r1 = rsiSeries[lastTwoLows[0].index];
    const r2 = rsiSeries[lastTwoLows[1].index];
    if (!Number.isNaN(r1) && !Number.isNaN(r2) && lastTwoLows[1].price < lastTwoLows[0].price && r2 > r1 + 2) {
      patterns.push({
        type: 'DIVERGENCE',
        direction: 'HAUSSIER',
        description: `Divergence haussière RSI (${r1.toFixed(1)} → ${r2.toFixed(1)}) sur nouveau creux`,
        referencePrice: lastTwoLows[1].price,
        candleTime: lastTwoLows[1].time,
      });
    }
  }

  return {
    trend,
    structureTag,
    swingHigh,
    swingLow,
    supports,
    resistances,
    momentumState,
    volatilityRegime,
    atrPercent,
    patterns,
  };
}

import {Candle, IndicatorSnapshot} from '../../shared/types.ts';

export function computeEMASeries(values: number[], period: number): number[] {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  let sma = 0;
  for (let i = 0; i < period; i++) {
    sma += values[i];
  }
  const out: number[] = new Array(period - 1).fill(NaN);
  let prev = sma / period;
  out.push(prev);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function computeRSISeries(closes: number[], period = 14): number[] {
  if (closes.length <= period) return [];
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const out: number[] = new Array(period).fill(NaN);
  const firstRsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  out.push(firstRsi);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    out.push(rsi);
  }
  return out;
}

export function computeATR(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose));
    trs.push(tr);
  }
  if (trs.length < period) return null;
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return atr;
}

export function computeMACD(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): {line: number; signal: number; histogram: number} | null {
  if (closes.length < slow + signalPeriod) return null;
  const emaFast = computeEMASeries(closes, fast);
  const emaSlow = computeEMASeries(closes, slow);
  const macdSeries: number[] = [];
  for (let i = slow - 1; i < closes.length; i++) {
    if (!Number.isNaN(emaFast[i]) && !Number.isNaN(emaSlow[i])) {
      macdSeries.push(emaFast[i] - emaSlow[i]);
    }
  }
  if (macdSeries.length < signalPeriod) return null;
  const signalSeries = computeEMASeries(macdSeries, signalPeriod);
  const line = macdSeries[macdSeries.length - 1];
  const signal = signalSeries[signalSeries.length - 1];
  if (Number.isNaN(line) || Number.isNaN(signal)) return null;
  return {
    line,
    signal,
    histogram: line - signal,
  };
}

export function computeADX(
  candles: Candle[],
  period = 14
): {adx: number; plusDI: number; minusDI: number} | null {
  if (candles.length < period * 2 + 1) return null;
  const tr: number[] = [];
  const plusDM: number[] = [];
  const minusDM: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    tr.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close)));
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    plusDM.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDM.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  let smoothTR = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlus = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinus = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

  const dxList: number[] = [];
  let lastPlusDI = 0;
  let lastMinusDI = 0;

  for (let i = period; i < tr.length; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPlus = smoothPlus - smoothPlus / period + plusDM[i];
      smoothMinus = smoothMinus - smoothMinus / period + minusDM[i];
    }
    if (smoothTR === 0) continue;
    lastPlusDI = (smoothPlus / smoothTR) * 100;
    lastMinusDI = (smoothMinus / smoothTR) * 100;
    const diSum = lastPlusDI + lastMinusDI;
    const dx = diSum === 0 ? 0 : (Math.abs(lastPlusDI - lastMinusDI) / diSum) * 100;
    dxList.push(dx);
  }

  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }

  return {
    adx,
    plusDI: lastPlusDI,
    minusDI: lastMinusDI,
  };
}

export function computeBollinger(
  closes: number[],
  period = 20,
  mult = 2
): {upper: number; middle: number; lower: number; bandwidthPct: number} | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((acc, v) => acc + Math.pow(v - middle, 2), 0) / period;
  const std = Math.sqrt(variance);
  const upper = middle + mult * std;
  const lower = middle - mult * std;
  const bandwidthPct = middle !== 0 ? ((upper - lower) / middle) * 100 : 0;
  return {upper, middle, lower, bandwidthPct};
}

export function computeStochastic(
  candles: Candle[],
  kPeriod = 14,
  smoothK = 3,
  dPeriod = 3
): {k: number; d: number} | null {
  if (candles.length < kPeriod + smoothK + dPeriod) return null;
  const rawK: number[] = [];
  for (let i = kPeriod - 1; i < candles.length; i++) {
    const window = candles.slice(i - kPeriod + 1, i + 1);
    const highest = Math.max(...window.map((c) => c.high));
    const lowest = Math.min(...window.map((c) => c.low));
    const range = highest - lowest;
    rawK.push(range === 0 ? 50 : ((candles[i].close - lowest) / range) * 100);
  }
  const slowK: number[] = [];
  for (let i = smoothK - 1; i < rawK.length; i++) {
    const avg = rawK.slice(i - smoothK + 1, i + 1).reduce((a, b) => a + b, 0) / smoothK;
    slowK.push(avg);
  }
  if (slowK.length < dPeriod) return null;
  const d = slowK.slice(-dPeriod).reduce((a, b) => a + b, 0) / dPeriod;
  return {
    k: slowK[slowK.length - 1],
    d,
  };
}

export function computeVWAP(candles: Candle[]): {value: number | null; available: boolean; reason?: string} {
  if (candles.length === 0) {
    return {value: null, available: false, reason: 'Aucune bougie clôturée disponible'};
  }
  // Session window: last 24h or available candles with valid positive volume
  const lastDayStart = candles[candles.length - 1].time - 86400;
  const sessionCandles = candles.filter((c) => c.time >= lastDayStart);
  const withVol = sessionCandles.filter((c) => typeof c.volume === 'number' && c.volume > 0);
  if (withVol.length < Math.max(3, Math.floor(sessionCandles.length * 0.5))) {
    return {
      value: null,
      available: false,
      reason: 'Volume réel indisponible sur ce flux (VWAP non calculé)',
    };
  }
  let pv = 0;
  let volSum = 0;
  for (const c of withVol) {
    const typical = (c.high + c.low + c.close) / 3;
    const v = c.volume!;
    pv += typical * v;
    volSum += v;
  }
  if (volSum <= 0) {
    return {value: null, available: false, reason: 'Somme des volumes nulle'};
  }
  return {value: pv / volSum, available: true};
}

/**
 * Computes all quantitative indicators strictly on CLOSED candles.
 */
export function computeIndicatorSnapshot(closedCandles: Candle[]): IndicatorSnapshot {
  const closed = closedCandles.filter((c) => c.isClosed);
  const count = closed.length;
  const unavailableReasons: string[] = [];

  if (count === 0) {
    return {
      available: false,
      candleCount: 0,
      lastClosedTime: null,
      ema9: null,
      ema21: null,
      ema50: null,
      ema200: null,
      rsi14: null,
      atr14: null,
      macd: null,
      adx14: null,
      bollinger: null,
      stochastic: null,
      vwap: {value: null, available: false, reason: 'Aucune bougie clôturée'},
      unavailableReasons: ['Aucune bougie clôturée disponible'],
    };
  }

  const closes = closed.map((c) => c.close);
  const lastOf = (arr: number[]) => (arr.length > 0 && !Number.isNaN(arr[arr.length - 1]) ? arr[arr.length - 1] : null);

  const ema9 = lastOf(computeEMASeries(closes, 9));
  const ema21 = lastOf(computeEMASeries(closes, 21));
  const ema50 = lastOf(computeEMASeries(closes, 50));
  const ema200 = lastOf(computeEMASeries(closes, 200));
  if (ema50 === null) unavailableReasons.push(`EMA 50 requiert 50 bougies (${count} dispos)`);
  if (ema200 === null) unavailableReasons.push(`EMA 200 requiert 200 bougies (${count} dispos)`);

  const rsiSeries = computeRSISeries(closes, 14);
  const rsi14 = lastOf(rsiSeries);
  if (rsi14 === null) unavailableReasons.push('RSI 14 requiert 15 bougies clôturées');

  const atr14 = computeATR(closed, 14);
  if (atr14 === null) unavailableReasons.push('ATR 14 requiert 15 bougies clôturées');

  const macd = computeMACD(closes, 12, 26, 9);
  if (macd === null) unavailableReasons.push('MACD (12,26,9) requiert 35 bougies clôturées');

  const adx14 = computeADX(closed, 14);
  if (adx14 === null) unavailableReasons.push('ADX 14 requiert 29 bougies clôturées');

  const bollinger = computeBollinger(closes, 20, 2);
  if (bollinger === null) unavailableReasons.push('Bollinger (20,2) requiert 20 bougies clôturées');

  const stochastic = computeStochastic(closed, 14, 3, 3);
  if (stochastic === null) unavailableReasons.push('Stochastic (14,3,3) requiert 20 bougies clôturées');

  const vwap = computeVWAP(closed);
  if (!vwap.available && vwap.reason) unavailableReasons.push(vwap.reason);

  return {
    available: count >= 15,
    candleCount: count,
    lastClosedTime: closed[closed.length - 1].time,
    ema9,
    ema21,
    ema50,
    ema200,
    rsi14,
    atr14,
    macd,
    adx14,
    bollinger,
    stochastic,
    vwap,
    unavailableReasons,
  };
}

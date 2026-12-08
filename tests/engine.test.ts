import {describe, expect, it} from 'vitest';
import {buildM45FromM15, splitClosedAndForming, validateW1Candles} from '../server/services/candle_manager.ts';
import {computeIndicatorSnapshot} from '../server/services/indicators.ts';
import {analyzeMarketStructure} from '../server/services/market_structure.ts';
import {buildDirectionalScenarios} from '../server/services/scenario_engine.ts';
import {Candle} from '../shared/types.ts';

function makeSeries(count: number, startUnix: number, stepSec: number, base = 2000): Candle[] {
  const out: Candle[] = [];
  let price = base;
  for (let i = 0; i < count; i++) {
    const time = startUnix + i * stepSec;
    const open = price;
    const delta = Math.sin(i * 0.35) * 4 + 1.2;
    const close = open + delta;
    const high = Math.max(open, close) + 2.5;
    const low = Math.min(open, close) - 2.1;
    out.push({
      time,
      closeTime: time + stepSec,
      open,
      high,
      low,
      close,
      volume: 100 + i * 3,
      isClosed: true,
      source: 'TestFeed',
    });
    price = close;
  }
  return out;
}

describe('LomsTrade AI — Candle Alignment, M45, W1, Indicators & Scenarios', () => {
  it('builds M45 strictly from 3 complete closed aligned M15 candles and excludes incomplete triplets', () => {
    const start = Math.floor(1700000000 / 2700) * 2700;
    const m15 = makeSeries(7, start, 900, 100); // 7 M15 candles -> 2 complete M45 triplets (0..2, 3..5) + 1 forming (6)
    const serverTime = start + 7 * 900;

    const {closed, forming} = buildM45FromM15(m15, serverTime);
    expect(closed.length).toBe(2);
    expect(closed[0].time).toBe(start);
    expect(closed[0].closeTime).toBe(start + 2700);
    expect(closed[0].open).toBe(m15[0].open);
    expect(closed[0].close).toBe(m15[2].close);
    expect(closed[0].high).toBe(Math.max(m15[0].high, m15[1].high, m15[2].high));
    expect(closed[0].low).toBe(Math.min(m15[0].low, m15[1].low, m15[2].low));
    expect(forming).not.toBeNull();
    expect(forming?.isClosed).toBe(false);

    // Also verify an old incomplete triplet (missing middle M15) is NEVER emitted as closed
    const withGap = m15.filter((_, idx) => idx !== 1);
    const gapRes = buildM45FromM15(withGap, serverTime + 10000);
    expect(gapRes.closed.length).toBe(1);
  });

  it('never marks an unclosed forming candle as closed in splitClosedAndForming', () => {
    const start = Math.floor(1700000000 / 900) * 900;
    const m15 = makeSeries(5, start, 900, 60000);
    const serverTime = start + 4 * 900 + 300; // 5th candle is 5 min into formation
    const res = splitClosedAndForming(m15, 'M15', serverTime);
    expect(res.closed.length).toBe(4);
    expect(res.forming).not.toBeNull();
    expect(res.forming?.isClosed).toBe(false);
    expect(res.remainingSeconds).toBe(600);
  });

  it('validates W1 UTC weekly boundaries and excludes active week from closed candles', () => {
    const weekStart = 1700438400; // Monday 00:00 UTC
    const w1 = makeSeries(4, weekStart, 604800, 1.08);
    const serverTime = weekStart + 3 * 604800 + 86400; // 1 day into week 4
    const validated = validateW1Candles(w1, serverTime);
    expect(validated.filter((c) => c.isClosed).length).toBe(3);
    expect(validated[3].isClosed).toBe(false);
  });

  it('computes real indicators on closed candles and marks EMA 200 unavailable when < 200 candles', () => {
    const start = Math.floor(1700000000 / 900) * 900;
    const candles = makeSeries(60, start, 900, 2500);
    const ind = computeIndicatorSnapshot(candles);
    expect(ind.available).toBe(true);
    expect(ind.ema9).not.toBeNull();
    expect(ind.ema21).not.toBeNull();
    expect(ind.ema50).not.toBeNull();
    expect(ind.ema200).toBeNull();
    expect(ind.rsi14).not.toBeNull();
    expect(ind.atr14).not.toBeNull();
    expect(ind.macd).not.toBeNull();
    expect(ind.adx14).not.toBeNull();
    expect(ind.bollinger).not.toBeNull();
    expect(ind.stochastic).not.toBeNull();
    expect(ind.vwap.available).toBe(true);
  });

  it('marks VWAP unavailable when feed has no real volume', () => {
    const start = Math.floor(1700000000 / 900) * 900;
    const candles = makeSeries(40, start, 900, 1.09).map((c) => ({...c, volume: undefined}));
    const ind = computeIndicatorSnapshot(candles);
    expect(ind.vwap.available).toBe(false);
    expect(ind.vwap.value).toBeNull();
  });

  it('calculates both Bullish and Bearish scenarios with ATR SL and coherent TP1=1R, TP2=2R without fabricating TP7', () => {
    const start = Math.floor(1700000000 / 900) * 900;
    const candles = makeSeries(80, start, 900, 62000);
    const ind = computeIndicatorSnapshot(candles);
    const str = analyzeMarketStructure(candles, ind);
    const {bullish, bearish} = buildDirectionalScenarios('BTCUSD', 'M15', candles, ind, str, false);

    expect(bullish.entryPrice).not.toBeNull();
    expect(bullish.stopLoss).not.toBeNull();
    expect(bullish.takeProfits.length).toBeGreaterThanOrEqual(2);
    expect(bullish.takeProfits.length).toBeLessThanOrEqual(3); // M15 capped at max 3R
    expect(bullish.takeProfits[0].rMultiple).toBe(1);
    expect(bullish.takeProfits[1].rMultiple).toBe(2);

    expect(bearish.entryPrice).not.toBeNull();
    expect(bearish.stopLoss).not.toBeNull();
    expect(bearish.takeProfits[0].rMultiple).toBe(1);
  });

  it('creates, triggers, and acknowledges persistent price alarms', async () => {
    const {createAlarm, evaluateAlarms, acknowledgeAlarm, deleteAlarm} = await import('../server/services/alarm_engine.ts');
    const alm = createAlarm('BTCUSD', 'PRICE_ABOVE', 60000, 'Unit test alarm');
    expect(alm.enabled).toBe(true);
    expect(alm.triggeredAt).toBeNull();

    const notHit = evaluateAlarms('BTCUSD', 59500);
    expect(notHit.length).toBe(0);

    const hit = evaluateAlarms('BTCUSD', 60500);
    expect(hit.some((a) => a.id === alm.id)).toBe(true);

    expect(acknowledgeAlarm(alm.id)).toBe(true);
    expect(deleteAlarm(alm.id)).toBe(true);
  });
});


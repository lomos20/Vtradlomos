import {describe, expect, it} from 'vitest';
import {
  computeDynamicStake,
  evaluateBotSignal,
  evaluateOpenPositionManagement,
  REAL_ACCOUNT_MIN_BALANCE_USD,
} from '../src/services/botAnalysisEngine.ts';
import type {DerivCandle} from '../src/services/derivWsClient.ts';

function makeCandles(count: number, direction: 'UP' | 'DOWN' | 'FLAT', startPrice = 400): DerivCandle[] {
  const out: DerivCandle[] = [];
  let p = startPrice;
  for (let i = 0; i < count; i++) {
    const upStep = i >= count - 3 ? 0.22 : 0.30;
    const step = direction === 'UP'
      ? (i % 4 === 0 ? -0.46 : upStep)
      : direction === 'DOWN'
      ? (i % 4 === 0 ? 0.46 : -upStep)
      : (i % 2 === 0 ? 0.15 : -0.15);
    const open = p;
    const close = Number((p + step).toFixed(2));
    out.push({
      time: 1700000000 + i * 60,
      open,
      high: Math.max(open, close) + 0.3,
      low: Math.min(open, close) - 0.3,
      close,
    });
    p = close;
  }
  return out;
}

describe('Deriv Bot Quantitative Analysis Engine', () => {
  it('computes exact 3% of live balance before every trade ($100 -> $3.00, $101 -> $3.03)', () => {
    const s100 = computeDynamicStake(100, 3, 1.0);
    expect(s100.stake).toBe(3.0);
    expect(s100.canTrade).toBe(true);

    const s101 = computeDynamicStake(101, 3, 1.0);
    expect(s101.stake).toBe(3.03);
    expect(s101.canTrade).toBe(true);

    const sTiny = computeDynamicStake(10, 3, 1.0);
    expect(sTiny.stake).toBe(0.3);
    expect(sTiny.canTrade).toBe(false);
  });

  it('refuses to trade (WAIT) when tick buffer has insufficient history', () => {
    const res = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks: [400, 401, 402],
      candles: [],
      symbol: 'R_100',
    });
    expect(res.action).toBe('WAIT');
    expect(res.contractType).toBeNull();
    expect(res.regime).toBe('INSUFFICIENT_DATA');
  });

  it('blocks trades in choppy sideways range markets via Efficiency Ratio', () => {
    const choppyTicks: number[] = [];
    for (let i = 0; i < 80; i++) {
      choppyTicks.push(400 + (i % 2 === 0 ? 0.8 : -0.8));
    }
    const res = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks: choppyTicks,
      candles: makeCandles(60, 'FLAT', 400),
      symbol: 'R_100',
      minConfidence: 70,
    });
    expect(res.action).toBe('WAIT');
    expect(res.contractType).toBeNull();
    expect(res.regime).toBe('RANGING');
  });

  it('emits CALL/MULTUP with calibrated SL/TP plan when M1 trend, EMAs, RSI, MACD, and ER align', () => {
    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)));
    ticks.push(Number((p + 0.55).toFixed(2)));
    ticks.push(Number((p + 0.88).toFixed(2)));

    const res = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: makeCandles(65, 'UP', 380),
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: 3.03,
    });

    expect(res.action).toBe('TRADE');
    expect(res.contractType).toBe('CALL');
    expect(res.multiplierContractType).toBe('MULTUP');
    expect(res.confidence).toBeGreaterThanOrEqual(70);
    expect(res.riskPlan.stopLossUsd).toBeGreaterThan(0);
    expect(res.riskPlan.stopLossUsd).toBeLessThanOrEqual(3.03);
    expect(res.riskPlan.takeProfitUsd).toBeGreaterThan(3.03);
    expect(res.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(1.8);
  });

  it('blocks PUT in extreme oversold bounce conditions (anti-bottom-selling trap)', () => {
    const crashTicks: number[] = [];
    let p = 500;
    for (let i = 0; i < 70; i++) {
      p = Number((p - (i > 45 ? 1.5 : 0.25)).toFixed(2));
      crashTicks.push(p);
    }
    const crashCandles: DerivCandle[] = [];
    let cp = 520;
    for (let i = 0; i < 65; i++) {
      const open = cp;
      const close = Number((cp - (i > 40 ? 1.2 : 0.35)).toFixed(2));
      crashCandles.push({
        time: 1700000000 + i * 60,
        open,
        high: open + 0.15,
        low: close - 0.15,
        close,
      });
      cp = close;
    }
    const res = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks: crashTicks,
      candles: crashCandles,
      symbol: 'R_100',
      minConfidence: 72,
    });

    expect(res.action).toBe('WAIT');
    expect(res.contractType).toBeNull();
  });

  it('triggers BOLLINGER_REVERSAL CALL on extreme oversold dip + bullish reversal tick', () => {
    const ticks: number[] = [];
    for (let i = 0; i < 45; i++) {
      ticks.push(Number((400 + Math.sin(i * 0.4) * 0.2).toFixed(2)));
    }
    const dropSteps = [-0.8, -1.0, -1.2, -1.5, -1.8];
    let tp = ticks[ticks.length - 1];
    for (const step of dropSteps) {
      tp = Number((tp + step).toFixed(2));
      ticks.push(tp);
    }
    ticks.push(Number((tp + 0.45).toFixed(2)));

    const dipCandles: DerivCandle[] = [];
    let cp = 400;
    for (let i = 0; i < 58; i++) {
      const step = i % 2 === 0 ? 0.15 : -0.15;
      const open = cp;
      const close = Number((cp + step).toFixed(2));
      dipCandles.push({ time: 1700000000 + i * 60, open, high: open + 0.3, low: close - 0.3, close });
      cp = close;
    }
    for (const step of [-0.9, -1.1, -1.3, -1.5, -1.7, 0.3, 0.4]) {
      const open = cp;
      const close = Number((cp + step).toFixed(2));
      dipCandles.push({ time: 1700000000 + dipCandles.length * 60, open, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, close });
      cp = close;
    }

    const res = evaluateBotSignal({
      strategy: 'BOLLINGER_REVERSAL',
      ticks,
      candles: dipCandles,
      symbol: 'R_100',
      minConfidence: 72,
    });

    expect(res.action).toBe('TRADE');
    expect(res.contractType).toBe('CALL');
    expect(res.multiplierContractType).toBe('MULTUP');
  });

  it('cuts open UP trade early via trailing stop or reversal when trend flips bearish', () => {
    // 1) Trailing Profit Lock
    const lockRes = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd: 10,
      currentProfitUsd: 5.5,
      peakProfitUsd: 10.0,
      stopLossUsd: 7.5,
      takeProfitUsd: 18.5,
      ticks: Array.from({ length: 60 }, (_, i) => 400 + i * 0.1),
      candles: makeCandles(40, 'UP', 390),
      symbol: 'R_100',
    });
    expect(lockRes.action).toBe('CUT_PROFIT_LOCK');

    // 2) Early Reversal Cut when M1 & ticks turn clearly bearish against UP position
    const bearTicks: number[] = [];
    let p = 420;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? 0.3 : -0.45;
      p = Number((p + delta).toFixed(2));
      bearTicks.push(p);
    }
    bearTicks.push(Number((p - 0.35).toFixed(2)));
    bearTicks.push(Number((p - 0.70).toFixed(2)));

    const revRes = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd: 10,
      currentProfitUsd: -4.2,
      peakProfitUsd: 0.4,
      stopLossUsd: 7.5,
      takeProfitUsd: 18.5,
      ticks: bearTicks,
      candles: makeCandles(65, 'DOWN', 435),
      symbol: 'R_100',
    });
    expect(revRes.action).toBe('CUT_REVERSAL');
  });

  it('waits on EVEN_ODD_DIGITS when distribution is balanced (~50/50)', () => {
    const balanced: number[] = [];
    for (let i = 0; i < 40; i++) {
      balanced.push(Number((400 + i * 0.01).toFixed(2)));
    }
    const res = evaluateBotSignal({
      strategy: 'EVEN_ODD_DIGITS',
      ticks: balanced,
      candles: [],
      symbol: 'R_100',
      supportsDigits: true,
      minConfidence: 70,
    });
    expect(res.action).toBe('WAIT');
    expect(res.contractType).toBeNull();
  });

  it('classifies Forex, Gold/Commodities, Crypto, Indices, and Synthetics accurately', async () => {
    const { classifyDerivMarketCategory } = await import('../src/services/derivWsClient.ts');
    expect(classifyDerivMarketCategory('forex', 'major_pairs', 'frxEURUSD')).toBe('FOREX');
    expect(classifyDerivMarketCategory('commodities', 'metals', 'frxXAUUSD')).toBe('COMMODITIES');
    expect(classifyDerivMarketCategory('cryptocurrency', 'non_stable_coin', 'cryBTCUSD')).toBe('CRYPTO');
    expect(classifyDerivMarketCategory('indices', 'asia_oceania_OTC', 'OTC_N225')).toBe('INDICES');
    expect(classifyDerivMarketCategory('synthetic_index', 'random_index', '1HZ100V')).toBe('SYNTHETIC');
  });

  it('evaluates Forex (EUR/USD) and Gold (XAU/USD) trends accurately with asset-calibrated M1 spread thresholds', () => {
    // Forex EUR/USD subtle bullish pip drift (~0.00003 per 3 candles with healthy pullbacks)
    const fxCandles: DerivCandle[] = [];
    let fxP = 1.081;
    for (let i = 0; i < 65; i++) {
      const step = i % 3 === 2 ? -0.000035 : 0.00003;
      const open = fxP;
      const close = Number((fxP + step).toFixed(5));
      fxCandles.push({ time: 1700000000 + i * 60, open, high: Math.max(open, close) + 0.00002, low: Math.min(open, close) - 0.00002, close });
      fxP = close;
    }

    const fxTicks: number[] = [];
    let tP = 1.083;
    for (let i = 0; i < 65; i++) {
      const d = i % 5 === 1 || i % 5 === 3 ? -0.000035 : 0.000036;
      tP = Number((tP + d).toFixed(6));
      fxTicks.push(tP);
    }
    fxTicks.push(Number((tP + 0.000025).toFixed(6)));
    fxTicks.push(Number((tP + 0.000055).toFixed(6)));
    fxTicks.push(Number((tP + 0.000088).toFixed(6)));

    const fxEval = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks: fxTicks,
      candles: fxCandles,
      symbol: 'frxEURUSD',
      category: 'FOREX',
      pipSize: 0.00001,
      minConfidence: 70,
      stakeUsd: 3.0,
    });
    expect(fxEval.metrics.m1Trend).toBe('BULL');
    expect(fxEval.action).toBe('TRADE');
    expect(fxEval.multiplierContractType).toBe('MULTUP');

    // Gold (XAU/USD) bearish impulse with realistic pullbacks
    const goldCandles: DerivCandle[] = [];
    let gP = 2865.0;
    for (let i = 0; i < 65; i++) {
      const step = i % 4 === 1 ? 0.42 : -0.30;
      const open = gP;
      const close = Number((gP + step).toFixed(2));
      goldCandles.push({ time: 1700000000 + i * 60, open, high: Math.max(open, close) + 0.15, low: Math.min(open, close) - 0.15, close });
      gP = close;
    }

    const goldTicks: number[] = [];
    let gtP = 2852.0;
    for (let i = 0; i < 65; i++) {
      const d = i % 5 === 1 || i % 5 === 3 ? 0.35 : -0.36;
      gtP = Number((gtP + d).toFixed(2));
      goldTicks.push(gtP);
    }
    goldTicks.push(Number((gtP - 0.25).toFixed(2)));
    goldTicks.push(Number((gtP - 0.55).toFixed(2)));
    goldTicks.push(Number((gtP - 0.88).toFixed(2)));

    const goldEval = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks: goldTicks,
      candles: goldCandles,
      symbol: 'frxXAUUSD',
      category: 'COMMODITIES',
      pipSize: 0.01,
      minConfidence: 70,
      stakeUsd: 3.0,
    });
    expect(goldEval.metrics.m1Trend).toBe('BEAR');
    expect(goldEval.action).toBe('TRADE');
    expect(goldEval.multiplierContractType).toBe('MULTDOWN');
  });

  it('strictly caps maximum simultaneous open positions at 3', async () => {
    const { evaluatePositionSlotsAvailable, MAX_OPEN_POSITIONS } = await import(
      '../src/services/autonomousTrader.ts'
    );
    expect(MAX_OPEN_POSITIONS).toBe(3);

    // 0..2 open -> allows opening
    expect(evaluatePositionSlotsAvailable(0, 0, 3)).toEqual({
      currentOpen: 0,
      effectiveCap: 3,
      remainingSlots: 3,
      canOpenMore: true,
    });
    expect(evaluatePositionSlotsAvailable(2, 1, 3)).toEqual({
      currentOpen: 2,
      effectiveCap: 3,
      remainingSlots: 1,
      canOpenMore: true,
    });

    // 3 open -> strictly blocks new entries
    expect(evaluatePositionSlotsAvailable(3, 3, 3).canOpenMore).toBe(false);
    expect(evaluatePositionSlotsAvailable(3, 0, 3).canOpenMore).toBe(false);

    // Even if someone passes a limit > 3, effectiveCap is strictly clamped to 3
    const clamped = evaluatePositionSlotsAvailable(3, 3, 10);
    expect(clamped.effectiveCap).toBe(3);
    expect(clamped.canOpenMore).toBe(false);
  });

  it('maintains 24/7 trading by falling back to open Crypto and Synthetic markets when Forex/Metals are closed', async () => {
    const { selectTradableUniverse } = await import('../src/services/autonomousTrader.ts');
    const weekendSymbols = [
      {
        symbol: 'frxEURUSD',
        displayName: 'EUR/USD',
        category: 'FOREX' as const,
        market: 'forex',
        submarket: 'major_pairs',
        exchangeIsOpen: false,
        isTradingSuspended: false,
        pipSize: 0.00001,
        tradeCount: 5000,
      },
      {
        symbol: 'frxXAUUSD',
        displayName: 'Gold',
        category: 'COMMODITIES' as const,
        market: 'commodities',
        submarket: 'metals',
        exchangeIsOpen: false,
        isTradingSuspended: false,
        pipSize: 0.01,
        tradeCount: 4000,
      },
      {
        symbol: 'cryBTCUSD',
        displayName: 'BTC/USD',
        category: 'CRYPTO' as const,
        market: 'cryptocurrency',
        submarket: 'non_stable_coin',
        exchangeIsOpen: true,
        isTradingSuspended: false,
        pipSize: 0.01,
        tradeCount: 3000,
      },
      {
        symbol: '1HZ100V',
        displayName: 'Volatility 100 (1s)',
        category: 'SYNTHETIC' as const,
        market: 'synthetic_index',
        submarket: 'random_index',
        exchangeIsOpen: true,
        isTradingSuspended: false,
        pipSize: 0.01,
        tradeCount: 8000,
      },
    ];

    // Even if scope was FOREX while Forex is closed on weekend, 24/7 fallback keeps Crypto + Synthetic active
    const fxFallback = selectTradableUniverse(weekendSymbols, 'MULTI_ASSET', 'FOREX', 'frxEURUSD');
    expect(fxFallback.used247Fallback).toBe(true);
    expect(fxFallback.targets.map((t) => t.symbol)).toEqual(['cryBTCUSD', '1HZ100V']);

    // In ALL_OPEN mode, automatically skips closed Forex/Gold and scans open 24/7 markets without error
    const allOpen = selectTradableUniverse(weekendSymbols, 'MULTI_ASSET', 'ALL_OPEN', 'frxEURUSD');
    expect(allOpen.used247Fallback).toBe(false);
    expect(allOpen.targets.map((t) => t.symbol)).toEqual(['cryBTCUSD', '1HZ100V']);
  });

  it('bounds combined SL drawdown across 3 open positions while keeping R:R >= 2.0', () => {
    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));
    const m1 = makeCandles(65, 'UP', 380);
    const m5 = makeCandles(65, 'UP', 360);

    const stakePerTrade = 3.0; // 3% of $100 account
    const slot1 = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: m1,
      m5Candles: m5,
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: stakePerTrade,
      existingOpenCount: 0,
    });
    const slot2 = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: m1,
      m5Candles: m5,
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: stakePerTrade,
      existingOpenCount: 1,
    });
    const slot3 = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: m1,
      m5Candles: m5,
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: stakePerTrade,
      existingOpenCount: 2,
    });

    expect(slot1.action).toBe('TRADE');
    expect(slot1.metrics.m5Trend).toBe('BULL');
    expect(slot2.riskPlan.stopLossUsd).toBeLessThan(slot1.riskPlan.stopLossUsd);
    expect(slot3.riskPlan.stopLossUsd).toBeLessThanOrEqual(slot2.riskPlan.stopLossUsd);
    expect(slot1.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(2.0);
    expect(slot3.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(2.0);

    const worstCase3SlTotal = slot1.riskPlan.stopLossUsd + slot2.riskPlan.stopLossUsd + slot3.riskPlan.stopLossUsd;
    expect(worstCase3SlTotal).toBeLessThanOrEqual(4.5); // <= 4.5% of $100 account even if all 3 lose simultaneously
  });

  it('blocks counter-trend M5 trades and shields Forex/Gold during critical economic or political events while keeping Synthetics open', async () => {
    const { evaluateSymbolMacroRisk } = await import('../src/services/botAnalysisEngine.ts');

    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));

    // Counter-trend M5 gate: M1 + ticks bullish, but M5 clearly bearish -> WAIT
    const m5BearBlock = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: makeCandles(65, 'UP', 380),
      m5Candles: makeCandles(65, 'DOWN', 440),
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: 3.0,
    });
    expect(m5BearBlock.metrics.m5Trend).toBe('BEAR');
    expect(m5BearBlock.action).toBe('WAIT');

    const nowSec = Math.floor(Date.now() / 1000);
    const criticalPulse = {
      generatedAt: nowSec,
      globalRiskLevel: 'CRITICAL_EVENT' as const,
      summary: 'Alerte FOMC / Tarifs',
      exposedCurrencies: ['USD' as const, 'EUR' as const],
      activeWindows: [
        {
          eventId: 'nfp_now',
          title: 'US Non-Farm Payrolls (NFP)',
          currency: 'USD' as const,
          category: 'EMPLOI' as const,
          impact: 'ÉLEVÉ' as const,
          scheduledAt: nowSec + 300,
          minutesToEvent: 5,
          status: 'ACTIVE_NOW' as const,
          isPolitical: false,
        },
      ],
      upcomingHighImpact: [],
      politicalAlerts: [
        {
          id: 'pol_1',
          title: 'Emergency Trade Tariffs Announced',
          source: 'CNBC Politics',
          publishedAt: nowSec - 600,
          url: 'https://example.com',
          keywords: ['Droits de douane / Guerre commerciale'],
          currencies: ['USD' as const],
          severity: 'CRITIQUE' as const,
        },
      ],
      sourcesHealth: { calendarLive: true, rssFeedsCount: 7, errors: [] },
    };

    const goldMacro = evaluateSymbolMacroRisk('frxXAUUSD', 'COMMODITIES', criticalPulse);
    expect(goldMacro.level).toBe('ELEVATED_CAUTION');
    expect(goldMacro.confidenceBoostNeeded).toBeGreaterThan(0);
    expect(goldMacro.slTightenFactor).toBeLessThan(1.0);

    const goldEval = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: makeCandles(65, 'UP', 2800),
      symbol: 'frxXAUUSD',
      category: 'COMMODITIES',
      macroRisk: goldMacro,
      stakeUsd: 3.0,
    });
    expect(goldEval.macroRisk.level).toBe('ELEVATED_CAUTION');

    // Synthetic remains tradable 24/7 even during real-world macro/political crises
    const synthMacro = evaluateSymbolMacroRisk('1HZ100V', 'SYNTHETIC', criticalPulse);
    expect(synthMacro.blockTrading).toBe(false);
    expect(synthMacro.level).toBe('NORMAL');
  });

  it('automatically pauses real-account entries below $10 and resumes when balance returns to >= $10', () => {
    expect(REAL_ACCOUNT_MIN_BALANCE_USD).toBe(10);

    // Real account at $9.99 -> blocked (no new automatic positions)
    const below10 = computeDynamicStake(9.99, 3, 1.0, REAL_ACCOUNT_MIN_BALANCE_USD);
    expect(below10.canTrade).toBe(false);
    expect(below10.minAccountBalance).toBe(10);

    // Real account reaches $10.00 -> automatically eligible (clamped to $1.00 Deriv floor with $0.35 SL protection)
    const at10 = computeDynamicStake(10.0, 3, 1.0, REAL_ACCOUNT_MIN_BALANCE_USD);
    expect(at10.canTrade).toBe(true);
    expect(at10.stake).toBe(1.0);
    expect(at10.isBrokerFloorClamped).toBe(true);

    // Verify SL stays strictly protected at $0.35 (3.5%) on a $10.00 account
    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));
    const signalAt10 = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: makeCandles(65, 'UP', 380),
      m5Candles: makeCandles(65, 'UP', 360),
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: at10.stake,
      accountBalance: 10.0,
    });
    expect(signalAt10.action).toBe('TRADE');
    expect(signalAt10.riskPlan.stopLossUsd).toBe(0.35);
    expect(signalAt10.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(2.0);

    // Drops to $8.50 after losses -> automatically pauses new entries
    const dropped = computeDynamicStake(8.5, 3, 1.0, REAL_ACCOUNT_MIN_BALANCE_USD);
    expect(dropped.canTrade).toBe(false);

    // Returns to $50.00 -> pure dynamic 3% ($1.50) without broker floor clamping
    const recovered50 = computeDynamicStake(50.0, 3, 1.0, REAL_ACCOUNT_MIN_BALANCE_USD);
    expect(recovered50.canTrade).toBe(true);
    expect(recovered50.stake).toBe(1.5);
    expect(recovered50.isBrokerFloorClamped).toBe(false);
  });

  it('strictly clamps and enforces custom risk rules (5%, 3%, 72%, 95%) and correlation safety', async () => {
    const {
      autonomousTrader,
      clampRiskPercent,
      clampMinConfidence,
      clampMaxLossStreak,
      clampSessionStopLossPct,
      hasAutonomousCorrelationConflict,
    } = await import('../src/services/autonomousTrader.ts');

    expect(clampRiskPercent(5)).toBe(5);
    expect(clampRiskPercent(3)).toBe(3);
    expect(clampRiskPercent(0.1)).toBe(0.5);
    expect(clampRiskPercent(42)).toBe(20);

    expect(clampMinConfidence(72)).toBe(72);
    expect(clampMinConfidence(95)).toBe(95);
    expect(clampMinConfidence(30)).toBe(55);
    expect(clampMinConfidence(99)).toBe(95);

    expect(clampMaxLossStreak(0)).toBe(1);
    expect(clampMaxLossStreak(15)).toBe(10);
    expect(clampSessionStopLossPct(2)).toBe(5);
    expect(clampSessionStopLossPct(80)).toBe(50);

    // Correlation conflict detection across USD complex & same asset (requires STRICT correlation mode enabled)
    const { derivClient } = await import('../src/services/derivWsClient.ts');
    const prevShieldMode = derivClient.getCorrelationShieldMode();
    derivClient.setCorrelationShieldMode('BLOCK');
    try {
      expect(
        hasAutonomousCorrelationConflict('frxXAUUSD', 'DOWN', [{ symbol: 'frxEURUSD', direction: 'UP' }]).blocked
      ).toBe(true);
      expect(
        hasAutonomousCorrelationConflict('frxUSDJPY', 'UP', [{ symbol: 'frxEURUSD', direction: 'UP' }]).blocked
      ).toBe(true);
      expect(
        hasAutonomousCorrelationConflict('frxGBPUSD', 'UP', [{ symbol: 'frxEURUSD', direction: 'UP' }]).blocked
      ).toBe(false);
    } finally {
      derivClient.setCorrelationShieldMode(prevShieldMode);
    }

    // Setting minConfidence = 95 must not be capped down to 92
    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));
    const highThresholdEval = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      ticks,
      candles: makeCandles(65, 'UP', 380),
      m5Candles: makeCandles(65, 'UP', 360),
      symbol: 'R_100',
      minConfidence: 95,
      stakeUsd: 5.0,
    });
    if (highThresholdEval.confidence < 95) {
      expect(highThresholdEval.action).toBe('WAIT');
    }

    // Applying config updates clamps & reflects immediately in getState()
    autonomousTrader.updateConfig({
      riskPercent: 5,
      minConfidence: 78,
      sessionStopLossPct: 15,
      maxOpenPositions: 2,
    });
    const st = autonomousTrader.getState();
    expect(st.config.riskPercent).toBe(5);
    expect(st.config.minConfidence).toBe(78);
    expect(st.config.sessionStopLossPct).toBe(15);
    expect(st.config.maxOpenPositions).toBe(2);
  });

  it('treats open trades on closed markets as 0 slots so 3 open places remain available until markets reopen', async () => {
    const { evaluateMarketAwarePositionSlots } = await import('../src/services/autonomousTrader.ts');

    const closedSet = new Set(['frxEURUSD', 'frxXAUUSD', 'OTC_DJI']);
    const isMarketOpen = (sym: string) => !closedSet.has(sym);

    // Scenario 1: All 3 open trades are on closed markets -> counted as 0 (null), 3 places remain open to trade!
    const allClosed = evaluateMarketAwarePositionSlots({
      liveOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'OTC_DJI'],
      trackedOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'OTC_DJI'],
      configuredMax: 3,
      isMarketOpen,
    });
    expect(allClosed.currentOpen).toBe(0);
    expect(allClosed.closedMarketOpenCount).toBe(3);
    expect(allClosed.remainingSlots).toBe(3);
    expect(allClosed.canOpenMore).toBe(true);

    // Scenario 2: 2 trades on closed markets + 1 new trade opened on Crypto -> 1/3 used, 2 places remain open
    const mixed = evaluateMarketAwarePositionSlots({
      liveOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'cryBTCUSD'],
      trackedOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'cryBTCUSD'],
      configuredMax: 3,
      isMarketOpen,
    });
    expect(mixed.currentOpen).toBe(1);
    expect(mixed.closedMarketOpenCount).toBe(2);
    expect(mixed.remainingSlots).toBe(2);
    expect(mixed.canOpenMore).toBe(true);

    // Scenario 3: The 3 closed markets reopen -> counted normally again (3/3 occupied)
    const reopened = evaluateMarketAwarePositionSlots({
      liveOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'OTC_DJI'],
      trackedOpenSymbols: ['frxEURUSD', 'frxXAUUSD', 'OTC_DJI'],
      configuredMax: 3,
      isMarketOpen: () => true,
    });
    expect(reopened.currentOpen).toBe(3);
    expect(reopened.closedMarketOpenCount).toBe(0);
    expect(reopened.remainingSlots).toBe(0);
    expect(reopened.canOpenMore).toBe(false);
  });

  it('aligns Day Trading M1->H4/D1 confluence for large-scale R:R >= 3.0 and blocks counter-HTF setups', () => {
    const ticks: number[] = [];
    let p = 390;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));

    const bullM1 = makeCandles(65, 'UP', 380);
    const bullM5 = makeCandles(65, 'UP', 360);
    const bullM15 = makeCandles(40, 'UP', 340);
    const bullH1 = makeCandles(40, 'UP', 310);
    const bullH4 = makeCandles(40, 'UP', 280);
    const bullD1 = makeCandles(30, 'UP', 250);

    const daySignal = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      executionStyle: 'DAY_TRADING',
      ticks,
      candles: bullM1,
      m5Candles: bullM5,
      m15Candles: bullM15,
      h1Candles: bullH1,
      h4Candles: bullH4,
      d1Candles: bullD1,
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: 10,
    });

    expect(daySignal.action).toBe('TRADE');
    expect(daySignal.executionStyle).toBe('DAY_TRADING');
    expect(daySignal.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(3.0);
    expect(daySignal.riskPlan.takeProfitUsd).toBeGreaterThan(daySignal.riskPlan.stopLossUsd * 3);
    expect(daySignal.metrics.alignedTimeframes).toEqual(expect.arrayContaining(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']));

    // Counter-HTF Gate: M1 & M5 bullish, but H1 & H4 clearly bearish -> Day Trader blocks entry
    const bearH1 = makeCandles(40, 'DOWN', 460);
    const bearH4 = makeCandles(40, 'DOWN', 490);
    const blockedCounterHtf = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      executionStyle: 'DAY_TRADING',
      ticks,
      candles: bullM1,
      m5Candles: bullM5,
      m15Candles: bullM15,
      h1Candles: bearH1,
      h4Candles: bearH4,
      symbol: 'R_100',
      minConfidence: 70,
      stakeUsd: 10,
    });
    expect(blockedCounterHtf.action).toBe('WAIT');
  });

  it('keeps Controlled Scalping sleeve active in calm markets (R:R >= 2.0) and pauses it on macro/geopolitical alerts', async () => {
    const { evaluateSymbolMacroRisk } = await import('../src/services/botAnalysisEngine.ts');

    const ticks: number[] = [];
    let p = 2840;
    for (let i = 0; i < 65; i++) {
      const delta = i % 5 === 1 || i % 5 === 3 ? -0.35 : 0.36;
      p = Number((p + delta).toFixed(2));
      ticks.push(p);
    }
    ticks.push(Number((p + 0.25).toFixed(2)), Number((p + 0.55).toFixed(2)), Number((p + 0.88).toFixed(2)));

    const bullM1 = makeCandles(65, 'UP', 2820);
    const bullM5 = makeCandles(65, 'UP', 2800);

    const calmScalp = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      executionStyle: 'CONTROLLED_SCALP',
      ticks,
      candles: bullM1,
      m5Candles: bullM5,
      symbol: 'frxXAUUSD',
      category: 'COMMODITIES',
      minConfidence: 70,
      stakeUsd: 5,
    });
    expect(calmScalp.action).toBe('TRADE');
    expect(calmScalp.executionStyle).toBe('CONTROLLED_SCALP');
    expect(calmScalp.riskPlan.riskRewardRatio).toBeGreaterThanOrEqual(2.0);
    expect(calmScalp.riskPlan.riskRewardRatio).toBeLessThan(3.0);

    const nowSec = Math.floor(Date.now() / 1000);
    const macroAlert = evaluateSymbolMacroRisk('frxXAUUSD', 'COMMODITIES', {
      generatedAt: nowSec,
      globalRiskLevel: 'CRITICAL_EVENT',
      summary: 'Alerte Géopolitique & FOMC',
      exposedCurrencies: ['USD'],
      activeWindows: [
        {
          eventId: 'fomc_live',
          title: 'FOMC Rate Decision',
          currency: 'USD',
          category: 'TAUX',
          impact: 'ÉLEVÉ',
          scheduledAt: nowSec + 120,
          minutesToEvent: 2,
          status: 'ACTIVE_NOW',
          isPolitical: false,
        },
      ],
      upcomingHighImpact: [],
      politicalAlerts: [],
      sourcesHealth: { calendarLive: true, rssFeedsCount: 5, errors: [] },
    });

    const macroBlockedScalp = evaluateBotSignal({
      strategy: 'AI_CONCORDANCE',
      executionStyle: 'CONTROLLED_SCALP',
      ticks,
      candles: bullM1,
      m5Candles: bullM5,
      symbol: 'frxXAUUSD',
      category: 'COMMODITIES',
      macroRisk: macroAlert,
      minConfidence: 70,
      stakeUsd: 5,
    });
    expect(macroBlockedScalp.action).toBe('WAIT');
    expect(macroBlockedScalp.regime).toBe('MACRO_BLOCKED');
  });

  it('progressively pushes Stop Loss into the green across 6 tiers and locks profit monotonically on pullback', () => {
    const neutralTicks = Array.from({ length: 60 }, (_, i) => 400 + (i % 3 === 2 ? -0.1 : 0.25));
    const neutralCandles = makeCandles(40, 'UP', 392);
    const takeProfitUsd = 40;
    const stakeUsd = 10;
    const stopLossUsd = 5;

    // Tier 1: ~25% of TP ($10 / $40) -> pushes SL to breakeven green (+$2.00 = 5% TP)
    const t1 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 10,
      peakProfitUsd: 10,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
    });
    expect(t1.action).toBe('HOLD');
    expect(t1.trailingFloorUsd).toBe(2);
    expect(t1.trailingTierLabel).toContain('Palier 1');

    // Tier 2: ~40% of TP ($16 / $40) -> floor max(20% TP = $8, 65% peak = $10.4) = $10.40
    const t2 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 16,
      peakProfitUsd: 16,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t1.trailingFloorUsd,
    });
    expect(t2.action).toBe('HOLD');
    expect(t2.trailingFloorUsd).toBeGreaterThanOrEqual(8);
    expect(t2.trailingTierLabel).toContain('Palier 2');

    // Tier 3: ~55% of TP ($22 / $40) -> Palier 3
    const t3 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 22,
      peakProfitUsd: 22,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t2.trailingFloorUsd,
    });
    expect(t3.trailingFloorUsd).toBeGreaterThanOrEqual(14.3);
    expect(t3.trailingTierLabel).toContain('Palier 3');

    // Tier 4: ~70% of TP ($28 / $40) -> Palier 4 (+54% TP = $21.60)
    const t4 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 28,
      peakProfitUsd: 28,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t3.trailingFloorUsd,
    });
    expect(t4.trailingFloorUsd).toBeGreaterThanOrEqual(21.6);
    expect(t4.trailingTierLabel).toContain('Palier 4');

    // Tier 5: ~85% of TP ($34 / $40) -> Palier 5 (+70% TP = $28.00)
    const t5 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 34,
      peakProfitUsd: 34,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t4.trailingFloorUsd,
    });
    expect(t5.trailingFloorUsd).toBeGreaterThanOrEqual(28);
    expect(t5.trailingTierLabel).toContain('Palier 5');

    // Tier 6: ~95% of TP ($38 / $40) -> Palier 6 (+84% TP = $33.60)
    const t6 = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 38,
      peakProfitUsd: 38,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t5.trailingFloorUsd,
    });
    expect(t6.trailingFloorUsd).toBeGreaterThanOrEqual(33.6);
    expect(t6.trailingTierLabel).toContain('Palier 6');

    // Pullback from peak ($38 -> $33.10) hits locked green SL floor -> closes IN THE GREEN (CUT_PROFIT_LOCK)
    const lockedTrigger = evaluateOpenPositionManagement({
      direction: 'UP',
      stakeUsd,
      currentProfitUsd: 33.1,
      peakProfitUsd: 38,
      stopLossUsd,
      takeProfitUsd,
      ticks: neutralTicks,
      candles: neutralCandles,
      symbol: 'R_100',
      lockedTrailingFloorUsd: t6.trailingFloorUsd,
    });
    expect(lockedTrigger.action).toBe('CUT_PROFIT_LOCK');
    expect(lockedTrigger.trailingFloorUsd).toBeGreaterThanOrEqual(33.6);
  });
});

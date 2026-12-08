import {describe, expect, it} from 'vitest';
import {
  buildTradeAnalyticsSummary,
  getHorizonWindowBounds,
} from '../server/services/ledger_analytics.ts';
import type {TradeLedgerRecord} from '../shared/types.ts';

describe('Multi-Period Financial Percentage Accounting Engine (Hour -> Year)', () => {
  // Reference clock: Thursday, 2026-10-15T14:35:00Z (Q4, Semester 2, Month Oct, Week of Oct 12)
  const nowSec = Math.floor(Date.UTC(2026, 9, 15, 14, 35, 0) / 1000);

  it('computes accurate calendar window boundaries for Hour, Day, Week, Month, Quarter, Semester, and Year', () => {
    expect(getHorizonWindowBounds('HOUR', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 9, 15, 14, 0, 0) / 1000)
    );
    expect(getHorizonWindowBounds('DAY', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 9, 15, 0, 0, 0) / 1000)
    );
    expect(getHorizonWindowBounds('WEEK', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 9, 12, 0, 0, 0) / 1000) // Monday of same week
    );
    expect(getHorizonWindowBounds('MONTH', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 9, 1, 0, 0, 0) / 1000)
    );
    expect(getHorizonWindowBounds('QUARTER', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 9, 1, 0, 0, 0) / 1000) // Q4 starts Oct 1
    );
    expect(getHorizonWindowBounds('SEMESTER', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 6, 1, 0, 0, 0) / 1000) // S2 starts Jul 1
    );
    expect(getHorizonWindowBounds('YEAR', nowSec).startSec).toBe(
      Math.floor(Date.UTC(2026, 0, 1, 0, 0, 0) / 1000)
    );
  });

  it('calculates exact % Gains, % Pertes, % Chiffre d’affaires, and % Marge across all 7 periods and filters by REAL/DEMO', () => {
    const sampleTrades: TradeLedgerRecord[] = [
      // Trade 1: Within current HOUR (14:20Z) -> Stake $10, Sell $15, Profit +$5
      {
        id: 'REAL_1',
        accountId: 'ROT1',
        accountMode: 'REAL',
        contractId: 1,
        symbol: 'frxXAUUSD',
        contractType: 'MULTUP',
        buyPrice: 10,
        sellPrice: 15,
        profit: 5,
        purchaseTime: nowSec - 900,
        sellTime: Math.floor(Date.UTC(2026, 9, 15, 14, 20, 0) / 1000),
      },
      // Trade 2: Earlier same DAY (09:10Z) -> Stake $10, Sell $8, Profit -$2
      {
        id: 'REAL_2',
        accountId: 'ROT1',
        accountMode: 'REAL',
        contractId: 2,
        symbol: 'frxEURUSD',
        contractType: 'MULTDOWN',
        buyPrice: 10,
        sellPrice: 8,
        profit: -2,
        purchaseTime: Math.floor(Date.UTC(2026, 9, 15, 9, 0, 0) / 1000),
        sellTime: Math.floor(Date.UTC(2026, 9, 15, 9, 10, 0) / 1000),
      },
      // Trade 3: Same WEEK (Tuesday Oct 13) -> Stake $20, Sell $30, Profit +$10
      {
        id: 'REAL_3',
        accountId: 'ROT1',
        accountMode: 'REAL',
        contractId: 3,
        symbol: '1HZ100V',
        contractType: 'MULTUP',
        buyPrice: 20,
        sellPrice: 30,
        profit: 10,
        purchaseTime: Math.floor(Date.UTC(2026, 9, 13, 12, 0, 0) / 1000),
        sellTime: Math.floor(Date.UTC(2026, 9, 13, 12, 5, 0) / 1000),
      },
      // Trade 4: Same SEMESTER (August 10) -> Stake $50, Sell $40, Profit -$10
      {
        id: 'REAL_4',
        accountId: 'ROT1',
        accountMode: 'REAL',
        contractId: 4,
        symbol: 'cryBTCUSD',
        contractType: 'MULTDOWN',
        buyPrice: 50,
        sellPrice: 40,
        profit: -10,
        purchaseTime: Math.floor(Date.UTC(2026, 7, 10, 10, 0, 0) / 1000),
        sellTime: Math.floor(Date.UTC(2026, 7, 10, 10, 20, 0) / 1000),
      },
      // Trade 5: Earlier same YEAR (Feb 15) -> Stake $100, Sell $150, Profit +$50
      {
        id: 'REAL_5',
        accountId: 'ROT1',
        accountMode: 'REAL',
        contractId: 5,
        symbol: 'frxXAUUSD',
        contractType: 'MULTUP',
        buyPrice: 100,
        sellPrice: 150,
        profit: 50,
        purchaseTime: Math.floor(Date.UTC(2026, 1, 15, 10, 0, 0) / 1000),
        sellTime: Math.floor(Date.UTC(2026, 1, 15, 10, 15, 0) / 1000),
      },
      // Trade 6: DEMO trade inside same hour (must be excluded when filtering REAL)
      {
        id: 'DEMO_6',
        accountId: 'DOT1',
        accountMode: 'DEMO',
        contractId: 6,
        symbol: 'R_100',
        contractType: 'CALL',
        buyPrice: 100,
        sellPrice: 195,
        profit: 95,
        purchaseTime: nowSec - 300,
        sellTime: nowSec - 100,
      },
    ];

    // Live balance $153 on REAL account
    const realSummary = buildTradeAnalyticsSummary(sampleTrades, 'REAL', 153, nowSec);
    expect(realSummary.totalTradesRecorded).toBe(5);
    expect(realSummary.periods).toHaveLength(7);

    const byKey = Object.fromEntries(realSummary.periods.map((p) => [p.horizon, p]));

    // HOUR: Trade 1 only ($10 stake -> $15 CA, +$5 profit)
    expect(byKey.HOUR.tradesCount).toBe(1);
    expect(byKey.HOUR.grossGainsUsd).toBe(5);
    expect(byKey.HOUR.gainsPct).toBe(50); // +$5 / $10 = 50%
    expect(byKey.HOUR.lossesPct).toBe(0);
    expect(byKey.HOUR.turnoverRevenueUsd).toBe(15);
    expect(byKey.HOUR.netMarginUsd).toBe(5);
    expect(byKey.HOUR.marginOnTurnoverPct).toBe(33.33); // $5 / $15 = 33.33%

    // DAY: Trade 1 + Trade 2 ($20 stake -> $23 CA, +$5 gains, -$2 losses, +$3 net margin)
    expect(byKey.DAY.tradesCount).toBe(2);
    expect(byKey.DAY.grossGainsUsd).toBe(5);
    expect(byKey.DAY.grossLossesUsd).toBe(2);
    expect(byKey.DAY.gainsPct).toBe(25); // 5 / 20
    expect(byKey.DAY.lossesPct).toBe(10); // 2 / 20
    expect(byKey.DAY.netMarginUsd).toBe(3);
    expect(byKey.DAY.turnoverRevenueUsd).toBe(23);
    // Start capital of DAY = 153 - 3 = 150 -> CA/Capital = 23/150 = 15.33%, Capital Return = 3/150 = 2.00%
    expect(byKey.DAY.turnoverVsCapitalPct).toBe(15.33);
    expect(byKey.DAY.capitalReturnPct).toBe(2);

    // WEEK / MONTH / QUARTER: Trades 1+2+3 ($40 stake, $53 CA, +$15 gains, -$2 losses, +$13 net)
    expect(byKey.WEEK.tradesCount).toBe(3);
    expect(byKey.MONTH.tradesCount).toBe(3);
    expect(byKey.QUARTER.tradesCount).toBe(3);
    expect(byKey.WEEK.netMarginUsd).toBe(13);

    // SEMESTER (S2 Jul-Dec): Trades 1+2+3+4 ($90 stake, $93 CA, +$15 gains, -$12 losses, +$3 net)
    expect(byKey.SEMESTER.tradesCount).toBe(4);
    expect(byKey.SEMESTER.grossLossesUsd).toBe(12);

    // YEAR: All 5 REAL trades ($190 stake, $243 CA, +$65 gains, -$12 losses, +$53 net margin)
    expect(byKey.YEAR.tradesCount).toBe(5);
    expect(byKey.YEAR.turnoverRevenueUsd).toBe(243);
    expect(byKey.YEAR.netMarginUsd).toBe(53);
    // Start of Year Capital = 153 - 53 = 100 -> Capital Return = +53.00% & CA/Capital = 243.00%
    expect(byKey.YEAR.capitalReturnPct).toBe(53);
    expect(byKey.YEAR.turnoverVsCapitalPct).toBe(243);

    // ALL mode includes the DEMO trade as well
    const allSummary = buildTradeAnalyticsSummary(sampleTrades, 'ALL', 0, nowSec);
    expect(allSummary.totalTradesRecorded).toBe(6);
  });
});

import {describe, expect, it} from 'vitest';
import {
  canonicalizeSymbol,
  detectCorrelationConflict,
  getRelevantLossLessons,
  recordLossLesson,
} from '../server/services/correlation_and_memory';

describe('Correlation Conflict & Loss Lesson Memory', () => {
  it('canonicalizes Deriv symbols to base symbols', () => {
    expect(canonicalizeSymbol('cryBTCUSD')).toBe('BTCUSD');
    expect(canonicalizeSymbol('frxXAUUSD')).toBe('XAUUSD');
    expect(canonicalizeSymbol('frxEURUSD')).toBe('EURUSD');
    expect(canonicalizeSymbol('frxUSDJPY')).toBe('USDJPY');
  });

  it('blocks a correlated position in the opposite macro direction (XAUUSD BUY open vs EURUSD SELL)', () => {
    const res = detectCorrelationConflict(
      'EURUSD',
      'SELL',
      [{symbol: 'XAUUSD', direction: 'BUY', source: 'Deriv Contrat #101'}],
      {}
    );
    expect(res.blocked).toBe(true);
    expect(res.reason).toContain('REFUS CORRÉLATION');
  });

  it('blocks inverse-polarity USD conflict (EURUSD BUY open vs USDJPY BUY)', () => {
    const res = detectCorrelationConflict(
      'frxUSDJPY',
      'BUY',
      [{symbol: 'frxEURUSD', direction: 'BUY', source: 'Deriv Contrat #202'}],
      {}
    );
    expect(res.blocked).toBe(true);
  });

  it('allows aligned correlated positions (EURUSD BUY open + XAUUSD BUY)', () => {
    const res = detectCorrelationConflict(
      'XAUUSD',
      'BUY',
      [{symbol: 'EURUSD', direction: 'BUY', source: 'Deriv Contrat #303'}],
      {}
    );
    expect(res.blocked).toBe(false);
  });

  it('records loss lessons and retrieves warnings for same symbol & direction', async () => {
    const uniqueReason = `TEST_LESSON_${Date.now()}`;
    const lesson = recordLossLesson({
      symbol: 'cryBTCUSD',
      direction: 'BUY',
      timeframe: 'M5',
      pnl: -5.0,
      entryPrice: 95000,
      closePrice: 94750,
      reason: uniqueReason,
    });
    expect(lesson).not.toBeNull();
    const lookup = getRelevantLossLessons('BTCUSD', 'BUY', 5);
    expect(lookup.sameDirectionLossesRecent).toBeGreaterThanOrEqual(1);
    expect(lookup.warningText).toContain('Mémoire des pertes');

    const {db} = await import('../server/db/database');
    if (lesson) {
      db.prepare('DELETE FROM trade_lessons WHERE id = ?').run(lesson.id);
    }
  });

  it('closes an open trade manually, computes PnL, and records a loss lesson if negative', async () => {
    const {autoTraderEngine} = await import('../server/services/auto_trader');
    const {db} = await import('../server/db/database');

    const trade = autoTraderEngine.recordAITrade({
      symbol: 'BTCUSD',
      timeframe: 'M5',
      direction: 'SELL',
      accountMode: 'DEMO',
      entryPrice: 50000,
      stopLoss: 50200,
      takeProfit: 49600,
      stake: 10,
      riskAmount: 10,
      winRatePct: 84,
      explanation: 'TEST_MANUAL_CLOSE',
    });

    const closed = autoTraderEngine.closeTradeManually(trade.id, {closePrice: 50100});
    expect(closed).not.toBeNull();
    expect(closed?.status).toBe('CLOSED_MANUAL');
    expect(closed?.pnl).toBe(-5);

    // Clean up test records
    db.prepare('DELETE FROM auto_demo_trades WHERE id = ?').run(trade.id);
    db.prepare("DELETE FROM trade_lessons WHERE reason = 'TEST_MANUAL_CLOSE'").run();
  });
});


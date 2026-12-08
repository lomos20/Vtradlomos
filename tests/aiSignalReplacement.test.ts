import { describe, expect, it } from 'vitest';
import type { LiveSocialSignal } from '../src/services/aiSignalBroadcaster';
import { replaceMarketSignal } from '../src/services/aiSignalReplacement';

function signal(id: string, symbol: string, traderUid: string): LiveSocialSignal {
  return {
    id,
    traderUid,
    traderName: traderUid,
    traderType: 'AI_BOT',
    badgeLabel: 'Test AI',
    symbol,
    displayName: symbol,
    action: 'BUY',
    contractType: 'MULTUP',
    entryPrice: 100,
    currentPrice: 100,
    targetPrice: 110,
    stopLoss: 95,
    winRate: 90,
    confidence: 90,
    followersCount: 0,
    createdAt: 1,
    status: 'ACTIVE',
    modelsAligned: 90,
    adx: 25,
    riskReward: '1:2',
    timeframe: 'M5',
    rationale: 'test',
    isMarketOpen: true,
    consensusLock: true,
    consensusScore: 90,
    isLockedUntilClosed: true,
    botWins: 0,
    botLosses: 0,
    botProfitFactor: 1,
    botWinStreak: 0,
    botTotalPnL: '$0',
    isEntryTimingValid: true,
    entryTimingStatus: 'OPTIMAL',
    entryTimingMessage: '',
    entryProgressPct: 0,
  };
}

describe('AI market signal replacement', () => {
  it('keeps only the newly published signal for a market and retains replaced signals in history', () => {
    const old = signal('old', 'R_100', 'ai_one');
    const otherMarket = signal('other', 'R_75', 'ai_two');
    const next = signal('next', 'R_100', 'ai_two');

    const result = replaceMarketSignal([old, otherMarket], [], next);

    expect(result.signals.map((item) => item.id)).toEqual(['next', 'other']);
    expect(result.history.map((item) => item.id)).toEqual(['old']);
  });

  it('treats common broker aliases as the same market', () => {
    const old = signal('old', 'BTCUSD', 'ai_one');
    const next = signal('next', 'cryBTCUSD', 'ai_two');

    const result = replaceMarketSignal([old], [], next);

    expect(result.signals.map((item) => item.id)).toEqual(['next']);
    expect(result.history.map((item) => item.id)).toEqual(['old']);
  });

  it('does not duplicate archived signals when the same replacement is processed again', () => {
    const old = signal('old', 'R_100', 'ai_one');
    const next = signal('next', 'R_100', 'ai_two');
    const first = replaceMarketSignal([old], [], next);
    const second = replaceMarketSignal(first.signals, first.history, next);

    expect(second.signals.map((item) => item.id)).toEqual(['next']);
    expect(second.history.map((item) => item.id)).toEqual(['old']);
  });
});

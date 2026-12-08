import type { LiveSocialSignal } from './aiSignalBroadcaster';

function marketKey(symbol: string): string {
  const normalized = symbol.trim().toUpperCase();
  if (normalized === 'BTCUSD' || normalized === 'CRYPTO:BTCUSD') return 'CRYBTCUSD';
  if (normalized === 'ETHUSD' || normalized === 'CRYPTO:ETHUSD') return 'CRYETHUSD';
  if (normalized === 'XAUUSD') return 'FRXXAUUSD';
  if (normalized === 'EURUSD') return 'FRXEURUSD';
  return normalized;
}

/**
 * A newly published AI signal is the sole current signal for its market.
 * Replaced signals are retained in the history list; nothing is discarded
 * merely because a new signal has been published for that market.
 */
export function replaceMarketSignal(
  currentSignals: LiveSocialSignal[],
  history: LiveSocialSignal[],
  nextSignal: LiveSocialSignal,
  historyLimit = 60
): { signals: LiveSocialSignal[]; history: LiveSocialSignal[] } {
  const key = marketKey(nextSignal.symbol);
  const replaced = currentSignals.filter((signal) => marketKey(signal.symbol) === key);
  const retained = currentSignals.filter((signal) => marketKey(signal.symbol) !== key);
  const historyById = new Map<string, LiveSocialSignal>();

  for (const signal of [...replaced, ...history]) {
    if (signal.id !== nextSignal.id && !historyById.has(signal.id)) {
      historyById.set(signal.id, { ...signal });
    }
  }

  return {
    signals: [nextSignal, ...retained],
    history: Array.from(historyById.values()).slice(0, Math.max(0, historyLimit)),
  };
}

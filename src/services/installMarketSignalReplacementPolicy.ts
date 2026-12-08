import { aiSignalBroadcaster, type LiveSocialSignal } from './aiSignalBroadcaster';
import { replaceMarketSignal } from './aiSignalReplacement';

type BroadcasterInternals = {
  refreshOrRotateSignals(): void;
  scanAndPublishGlobalSignal(
    replacementFn?: (
      currentSignals: LiveSocialSignal[],
      history: LiveSocialSignal[],
      nextSignal: LiveSocialSignal
    ) => { signals: LiveSocialSignal[]; history: LiveSocialSignal[] }
  ): Promise<void>;
};

let installed = false;

/**
 * Replace, rather than stack, the current signal whenever an AI publishes on a market,
 * scanning ALL open global assets with palpable liquidity and live merit ranking priority.
 */
export function installMarketSignalReplacementPolicy(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const broadcaster = aiSignalBroadcaster as unknown as BroadcasterInternals;
  broadcaster.refreshOrRotateSignals = () => {
    void broadcaster.scanAndPublishGlobalSignal(replaceMarketSignal);
  };
}

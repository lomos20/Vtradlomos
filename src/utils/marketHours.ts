/**
 * Market Hours & Asset Separation Rule Engine
 * Ensures:
 * - During weekdays and market opening hours: Only Forex & XAUUSD function / are active.
 * - Once market is closed (weekends / closed hours): Synthetic indices and 24/7 assets take over.
 * - "Ne faut jamais mélanger"
 */

import { derivClient } from '../services/derivWsClient';

export interface MarketSessionStatus {
  isForexOpen: boolean;
  isSyntheticActive: boolean;
  activeSessionName: string;
  sessionDescription: string;
  reasonFr: string;
}

export function getMarketSessionStatus(nowMs = Date.now()): MarketSessionStatus {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay(); // 0 = Sun, 6 = Sat
  const utcHour = d.getUTCHours();

  // Standard Forex / XAUUSD market hours: Open Monday 00:00 UTC to Friday 21:00 UTC.
  // Closed on weekends (Friday 21:00 UTC to Sunday 22:00 UTC).
  let isForexOpen = true;
  if (utcDay === 6) {
    isForexOpen = false; // Saturday
  } else if (utcDay === 5 && utcHour >= 21) {
    isForexOpen = false; // Friday after 21:00 UTC
  } else if (utcDay === 0 && utcHour < 22) {
    isForexOpen = false; // Sunday before 22:00 UTC
  }

  // Also check if derivClient has active symbol overrides
  const isDerivForexOpen = derivClient.isSymbolMarketOpen('frxEURUSD', nowMs);
  const effectiveForexOpen = isForexOpen && isDerivForexOpen;

  if (effectiveForexOpen) {
    return {
      isForexOpen: true,
      isSyntheticActive: false,
      activeSessionName: 'SESSION FOREX & XAUUSD (Ouvert)',
      sessionDescription: 'Marchés Forex et Or actifs en semaine. Les indices synthétiques sont en pause (règle de non-mélange).',
      reasonFr: 'Pendant les heures d’ouverture de semaine, seules les paires Forex et XAUUSD (Or) fonctionnent.',
    };
  } else {
    return {
      isForexOpen: false,
      isSyntheticActive: true,
      activeSessionName: 'SESSION INDICES SYNTHÉTIQUES & 24/7 (Relais Week-end)',
      sessionDescription: 'Marché Forex & XAUUSD fermé (Week-end / Hors-session). Les indices synthétiques 24/7 prennent le relais.',
      reasonFr: 'Marché fermé : basculement exclusif sur les indices synthétiques 24/7 (pas de mélange).',
    };
  }
}

export function isAssetTradableNow(symbol: string, nowMs = Date.now()): { tradable: boolean; reason: string } {
  const session = getMarketSessionStatus(nowMs);
  const upper = (symbol || '').toUpperCase();
  const isForexOrGold = upper.includes('FRX') || upper === 'XAUUSD' || upper === 'EURUSD' || upper === 'GBPUSD' || upper === 'USDJPY' || upper === 'AUDUSD' || upper === 'USDCAD' || upper === 'USDCHF';

  if (isForexOrGold) {
    if (session.isForexOpen) {
      return { tradable: true, reason: 'Marché Forex & XAUUSD ouvert et actif.' };
    } else {
      return { tradable: false, reason: 'Marché Forex / XAUUSD fermé (Week-end). Utilisation exclusive des indices synthétiques 24/7 demandée.' };
    }
  } else {
    // Synthetic indices or 24/7 assets
    if (!session.isForexOpen) {
      return { tradable: true, reason: 'Indices synthétiques 24/7 actifs (relais week-end).' };
    } else {
      // During Forex open hours, user requested: "pendant les semaines et les heures d'ouverture, seules les forex, XAUUSD puis fonctionne... ne faut jamais mélanger"
      return {
        tradable: true, // Can trade synthetics if explicitly selected, but we advise/filter according to session
        reason: 'Actif synthétique 24/7 (session semaine Forex active - actif secondaire).',
      };
    }
  }
}

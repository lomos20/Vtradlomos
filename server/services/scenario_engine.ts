import {getSymbolDecimals, getSymbolPipSize, TIMEFRAME_MAP} from '../config.ts';
import {
  AssetSymbol,
  Candle,
  DirectionalScenario,
  IndicatorSnapshot,
  MarketStructureSnapshot,
  TakeProfitLevel,
  Timeframe,
} from '../../shared/types.ts';

function roundPrice(symbol: AssetSymbol, val: number, priceHint?: number): number {
  const factor = Math.pow(10, getSymbolDecimals(symbol, priceHint ?? val));
  return Math.round(val * factor) / factor;
}

function getTimeframeMaxR(tf: Timeframe, volatility: MarketStructureSnapshot['volatilityRegime']): number {
  const base: Record<Timeframe, number> = {
    M1: 2,
    M5: 3,
    M15: 3,
    M45: 4,
    H1: 4,
    H4: 5,
    D1: 6,
    W1: 7,
  };
  let maxR = base[tf];
  if (volatility === 'BASSE') maxR = Math.max(2, maxR - 1);
  return Math.min(7, maxR);
}

function getIndicativeWindow(tf: Timeframe, rMultiple: number): string {
  const spec = TIMEFRAME_MAP[tf];
  const totalMinutes = Math.round((spec.seconds * (rMultiple * 3)) / 60);
  if (totalMinutes < 60) return `~${totalMinutes} min`;
  const hours = Math.round(totalMinutes / 60);
  if (hours < 24) return `~${hours} h`;
  const days = Math.round(hours / 24);
  return `~${days} j`;
}

function scoreBullish(
  lastClose: number,
  ind: IndicatorSnapshot,
  str: MarketStructureSnapshot
): {score: number; reasons: string[]} {
  let score = 0;
  const reasons: string[] = [];

  if (ind.ema9 !== null && ind.ema21 !== null && ind.ema9 > ind.ema21) {
    score += 18;
    reasons.push('EMA 9 > EMA 21');
  }
  if (ind.ema21 !== null && ind.ema50 !== null && ind.ema21 > ind.ema50) {
    score += 12;
    reasons.push('EMA 21 > EMA 50');
  }
  if (ind.ema50 !== null && lastClose > ind.ema50) {
    score += 10;
    reasons.push('Prix au-dessus EMA 50');
  }
  if (ind.rsi14 !== null && ind.rsi14 > 50 && ind.rsi14 < 72) {
    score += 15;
    reasons.push(`RSI haussier (${ind.rsi14.toFixed(1)})`);
  }
  if (ind.macd !== null && ind.macd.histogram > 0 && ind.macd.line > ind.macd.signal) {
    score += 15;
    reasons.push('MACD positif et croissant');
  }
  if (ind.adx14 !== null && ind.adx14.adx >= 20 && ind.adx14.plusDI > ind.adx14.minusDI) {
    score += 10;
    reasons.push(`ADX directionnel +DI (${ind.adx14.adx.toFixed(1)})`);
  }
  if (str.trend === 'HAUSSIÈRE') {
    score += 15;
    reasons.push(`Structure ${str.structureTag}`);
  }
  if (str.patterns.some((p) => p.direction === 'HAUSSIER')) {
    score += 5;
    reasons.push('Signal de structure haussier détecté');
  }

  return {score: Math.min(100, score), reasons};
}

function scoreBearish(
  lastClose: number,
  ind: IndicatorSnapshot,
  str: MarketStructureSnapshot
): {score: number; reasons: string[]} {
  let score = 0;
  const reasons: string[] = [];

  if (ind.ema9 !== null && ind.ema21 !== null && ind.ema9 < ind.ema21) {
    score += 18;
    reasons.push('EMA 9 < EMA 21');
  }
  if (ind.ema21 !== null && ind.ema50 !== null && ind.ema21 < ind.ema50) {
    score += 12;
    reasons.push('EMA 21 < EMA 50');
  }
  if (ind.ema50 !== null && lastClose < ind.ema50) {
    score += 10;
    reasons.push('Prix sous EMA 50');
  }
  if (ind.rsi14 !== null && ind.rsi14 < 50 && ind.rsi14 > 28) {
    score += 15;
    reasons.push(`RSI baissier (${ind.rsi14.toFixed(1)})`);
  }
  if (ind.macd !== null && ind.macd.histogram < 0 && ind.macd.line < ind.macd.signal) {
    score += 15;
    reasons.push('MACD négatif et décroissant');
  }
  if (ind.adx14 !== null && ind.adx14.adx >= 20 && ind.adx14.minusDI > ind.adx14.plusDI) {
    score += 10;
    reasons.push(`ADX directionnel -DI (${ind.adx14.adx.toFixed(1)})`);
  }
  if (str.trend === 'BAISSIÈRE') {
    score += 15;
    reasons.push(`Structure ${str.structureTag}`);
  }
  if (str.patterns.some((p) => p.direction === 'BAISSIER')) {
    score += 5;
    reasons.push('Signal de structure baissier détecté');
  }

  return {score: Math.min(100, score), reasons};
}

export function buildDirectionalScenarios(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  closedCandles: Candle[],
  ind: IndicatorSnapshot,
  str: MarketStructureSnapshot,
  isStale: boolean
): {bullish: DirectionalScenario; bearish: DirectionalScenario} {
  const closed = closedCandles.filter((c) => c.isClosed);

  if (closed.length < 15 || ind.atr14 === null || isStale) {
    const reason = isStale
      ? 'Données figées ou obsolètes — niveaux suspendus.'
      : 'Historique clôturé insuffisant pour calculer ATR(14) et la structure.';
    const emptyScenario = (direction: 'HAUSSIER' | 'BAISSIER'): DirectionalScenario => ({
      direction,
      activated: false,
      activationLabel: 'ENTRÉE NON ACTIVÉE',
      entryPrice: null,
      stopLoss: null,
      stopLossMethod: 'Calcul suspendu',
      riskDistance: null,
      takeProfits: [],
      confirmationConditions: [reason],
      invalidationConditions: ['En attente de données fraîches et complètes'],
      concordanceScore: 0,
      rationale: reason,
    });
    return {bullish: emptyScenario('HAUSSIER'), bearish: emptyScenario('BAISSIER')};
  }

  const last = closed[closed.length - 1];
  const atr = ind.atr14;

  // --- SCÉNARIO HAUSSIER ---
  const bullEval = scoreBullish(last.close, ind, str);
  const nearestSupport = str.supports[0]?.price ?? str.swingLow ?? last.low;
  const bullEntryRaw =
    str.trend === 'HAUSSIÈRE' && ind.ema9 !== null
      ? Math.max(last.close, ind.ema9)
      : (str.resistances[0]?.price ?? last.high) + atr * 0.15;
  const bullEntry = roundPrice(symbol, bullEntryRaw, last.close);

  const structuralBullSL = Math.min(nearestSupport - atr * 0.35, bullEntry - atr * 1.2);
  // Cap SL at max 2.8 * ATR to avoid incoherent risk geometry
  const bullSL = roundPrice(symbol, Math.max(structuralBullSL, bullEntry - atr * 2.8), last.close);
  const bullRisk = roundPrice(symbol, Math.max(getSymbolPipSize(symbol, last.close), bullEntry - bullSL), last.close);

  const maxBullR = getTimeframeMaxR(timeframe, str.volatilityRegime);
  const bullTPs: TakeProfitLevel[] = [];
  const strongResistanceAbove = str.resistances.find((r) => r.strength === 'FORT' && r.price > bullEntry);

  for (let r = 1; r <= maxBullR; r++) {
    const targetPrice = roundPrice(symbol, bullEntry + bullRisk * r);
    // Stop emitting TPs beyond TP2 if a strong structural resistance severely blocks space
    if (r >= 3 && strongResistanceAbove && targetPrice > strongResistanceAbove.price + atr * 0.5) {
      break;
    }
    const matchingRes = str.resistances.find((res) => Math.abs(res.price - targetPrice) <= atr * 0.6);
    bullTPs.push({
      level: r,
      label: `TP${r}`,
      price: targetPrice,
      rMultiple: r,
      distance: roundPrice(symbol, targetPrice - bullEntry),
      justification: matchingRes
        ? `Extension ${r}R alignée avec résistance (${matchingRes.touches} touches)`
        : r === 1
          ? 'Objectif initial 1R (réduction du risque)'
          : r === 2
            ? 'Objectif standard 2R (ratio asymétrique)'
            : `Extension structurelle ${r}R compatible avec ATR(${timeframe})`,
      indicativeWindow: getIndicativeWindow(timeframe, r),
      status: 'CONDITIONNEL',
    });
  }

  const bullActivated = bullEval.score >= 55 && bullTPs.length >= 2;
  const bullish: DirectionalScenario = {
    direction: 'HAUSSIER',
    activated: bullActivated,
    activationLabel: bullActivated ? 'SCÉNARIO CONDITIONNEL ACTIVÉ' : 'ENTRÉE NON ACTIVÉE',
    entryPrice: bullEntry,
    stopLoss: bullSL,
    stopLossMethod: `Support structurel (${roundPrice(symbol, nearestSupport)}) - 0.35×ATR14, borné [1.2–2.8×ATR]`,
    riskDistance: bullRisk,
    takeProfits: bullTPs,
    confirmationConditions: [
      `Clôture ${timeframe} nette au-dessus de ${bullEntry}`,
      'Maintien RSI(14) > 50 sans divergence baissière immédiate',
    ],
    invalidationConditions: [
      `Clôture sous le Stop Loss conditionnel (${bullSL})`,
      'Perte de la structure HL et croisement MACD baissier',
    ],
    concordanceScore: bullEval.score,
    rationale: bullEval.reasons.length > 0 ? bullEval.reasons.join(' · ') : 'Convergence haussière insuffisante.',
  };

  // --- SCÉNARIO BAISSIER ---
  const bearEval = scoreBearish(last.close, ind, str);
  const nearestResistance = str.resistances[0]?.price ?? str.swingHigh ?? last.high;
  const bearEntryRaw =
    str.trend === 'BAISSIÈRE' && ind.ema9 !== null
      ? Math.min(last.close, ind.ema9)
      : (str.supports[0]?.price ?? last.low) - atr * 0.15;
  const bearEntry = roundPrice(symbol, bearEntryRaw, last.close);

  const structuralBearSL = Math.max(nearestResistance + atr * 0.35, bearEntry + atr * 1.2);
  const bearSL = roundPrice(symbol, Math.min(structuralBearSL, bearEntry + atr * 2.8), last.close);
  const bearRisk = roundPrice(symbol, Math.max(getSymbolPipSize(symbol, last.close), bearSL - bearEntry), last.close);

  const maxBearR = getTimeframeMaxR(timeframe, str.volatilityRegime);
  const bearTPs: TakeProfitLevel[] = [];
  const strongSupportBelow = str.supports.find((s) => s.strength === 'FORT' && s.price < bearEntry);

  for (let r = 1; r <= maxBearR; r++) {
    const targetPrice = roundPrice(symbol, bearEntry - bearRisk * r);
    if (targetPrice <= 0) break;
    if (r >= 3 && strongSupportBelow && targetPrice < strongSupportBelow.price - atr * 0.5) {
      break;
    }
    const matchingSup = str.supports.find((sup) => Math.abs(sup.price - targetPrice) <= atr * 0.6);
    bearTPs.push({
      level: r,
      label: `TP${r}`,
      price: targetPrice,
      rMultiple: r,
      distance: roundPrice(symbol, bearEntry - targetPrice),
      justification: matchingSup
        ? `Extension ${r}R alignée avec support (${matchingSup.touches} touches)`
        : r === 1
          ? 'Objectif initial 1R (couverture du risque)'
          : r === 2
            ? 'Objectif standard 2R (ratio asymétrique)'
            : `Extension structurelle ${r}R compatible avec ATR(${timeframe})`,
      indicativeWindow: getIndicativeWindow(timeframe, r),
      status: 'CONDITIONNEL',
    });
  }

  const bearActivated = bearEval.score >= 55 && bearTPs.length >= 2;
  const bearish: DirectionalScenario = {
    direction: 'BAISSIER',
    activated: bearActivated,
    activationLabel: bearActivated ? 'SCÉNARIO CONDITIONNEL ACTIVÉ' : 'ENTRÉE NON ACTIVÉE',
    entryPrice: bearEntry,
    stopLoss: bearSL,
    stopLossMethod: `Résistance structurelle (${roundPrice(symbol, nearestResistance)}) + 0.35×ATR14, borné [1.2–2.8×ATR]`,
    riskDistance: bearRisk,
    takeProfits: bearTPs,
    confirmationConditions: [
      `Clôture ${timeframe} nette sous ${bearEntry}`,
      'Maintien RSI(14) < 50 et histogramme MACD négatif',
    ],
    invalidationConditions: [
      `Clôture au-dessus du Stop Loss conditionnel (${bearSL})`,
      'Reprise au-dessus du dernier sommet structurel LH',
    ],
    concordanceScore: bearEval.score,
    rationale: bearEval.reasons.length > 0 ? bearEval.reasons.join(' · ') : 'Convergence baissière insuffisante.',
  };

  return {bullish, bearish};
}

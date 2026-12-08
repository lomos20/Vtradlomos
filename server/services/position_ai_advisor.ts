import crypto from 'crypto';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import {INSTRUMENTS, TIMEFRAME_MAP} from '../config.ts';
import {db, logServerError} from '../db/database.ts';
import {
  AIPositionEvaluation,
  AssetSymbol,
  CandidatePositionInput,
  Candle,
  CoreAssetSymbol,
  OpenPositionRef,
  QuantitativePacket,
  ScalperTripleCheck,
  Timeframe,
  TradeLesson,
} from '../../shared/types.ts';
import {computeIndicatorSnapshot} from './indicators.ts';
import {analyzeMarketStructure} from './market_structure.ts';
import {buildQuantitativePacket} from './quantitative_engine.ts';
import {getMacroRiskPulse, getVerifiedNews} from './news_monitor.ts';
import {derivConnector} from './deriv_connector.ts';
import {
  canonicalizeSymbol,
  detectCorrelationConflict,
  getOpenDbPositions,
  getRelevantLossLessons,
} from './correlation_and_memory.ts';

function mapSymbolToCoreAsset(symbol: string): CoreAssetSymbol | null {
  const canon = canonicalizeSymbol(symbol);
  if (canon in INSTRUMENTS) return canon as CoreAssetSymbol;
  return null;
}

function getPricePrecision(symbol: string, refPrice: number): number {
  const mapped = mapSymbolToCoreAsset(symbol);
  if (mapped) return INSTRUMENTS[mapped].decimals;
  if (refPrice > 0 && refPrice < 10) return 5;
  if (refPrice >= 10 && refPrice < 500) return 2;
  return 2;
}

interface MarketContextForPosition {
  candidate: CandidatePositionInput;
  displayName: string;
  currentPrice: number;
  isStale: boolean;
  dataSource: string;
  macroCriticalBlock: boolean;
  quantitativeScalpCeiling: number;
  scalpAuditNotes: string[];
  indicatorsSummary: Record<string, unknown>;
  structureSummary: Record<string, unknown>;
  multiTimeframeSummary: unknown;
  globalConcordanceScore: number | null;
  relevantNews: Array<{title: string; source: string}>;
  macroRiskLevel: string;
  macroSummary: string;
  lossLessons: TradeLesson[];
  sameDirectionLossesRecent: number;
  pastErrorsWarning: string | null;
}

async function buildContextForCandidate(
  candidate: CandidatePositionInput,
  benchmarkPackets: Partial<Record<AssetSymbol, QuantitativePacket>>
): Promise<MarketContextForPosition> {
  const tf: Timeframe = candidate.timeframe in TIMEFRAME_MAP ? candidate.timeframe : 'M15';
  const coreAsset = mapSymbolToCoreAsset(candidate.symbol);
  const displayName =
    candidate.displayName ||
    (coreAsset ? INSTRUMENTS[coreAsset].label : candidate.symbol);

  const [newsRes, macroPulse] = await Promise.all([
    getVerifiedNews(false).catch(() => ({items: [], feedErrors: [], lastFetchedAt: 0})),
    getMacroRiskPulse(false).catch(() => null),
  ]);

  const {lessons, sameDirectionLossesRecent, warningText} = getRelevantLossLessons(
    candidate.symbol,
    candidate.direction,
    6
  );

  const macroCriticalBlock = macroPulse?.globalRiskLevel === 'CRITICAL_EVENT';

  if (coreAsset) {
    // Also ensure M5 + M15 context is refreshed for scalping precision
    const primaryRes = await buildQuantitativePacket(coreAsset, tf, false);
    const packet = primaryRes.packet;
    if (!benchmarkPackets[coreAsset]) {
      benchmarkPackets[coreAsset] = packet;
    }

    const liveSpot =
      candidate.clientSpotPrice && Number.isFinite(candidate.clientSpotPrice) && candidate.clientSpotPrice > 0
        ? candidate.clientSpotPrice
        : packet.formingCandle?.close ?? packet.lastClosedCandle?.close ?? 0;

    const relevantNews = newsRes.items
      .filter((n) => n.affectedAssets.includes(coreAsset) && !n.isStale)
      .slice(0, 4)
      .map((n) => ({title: n.title, source: n.source}));

    // Compute strict quantitative scalping audit
    const isBuy = candidate.direction === 'BUY';
    const dirScenario = isBuy ? packet.bullishScenario : packet.bearishScenario;
    const oppScenario = isBuy ? packet.bearishScenario : packet.bullishScenario;
    const auditNotes: string[] = [];
    let ceiling = 95;

    if (packet.quality.isStale) {
      ceiling = Math.min(ceiling, 45);
      auditNotes.push('Flux de données obsolète ou incomplet.');
    }
    if (macroCriticalBlock) {
      ceiling = Math.min(ceiling, 42);
      auditNotes.push(`Alerte Macro Critique active (${macroPulse?.summary || 'événement imminent'}).`);
    }
    if (dirScenario.concordanceScore < 65) {
      ceiling = Math.min(ceiling, 72);
      auditNotes.push(
        `Concordance directionnelle faible (${dirScenario.concordanceScore}/100 contre ${oppScenario.concordanceScore}/100 en sens opposé).`
      );
    }
    if (oppScenario.concordanceScore > dirScenario.concordanceScore + 8) {
      ceiling = Math.min(ceiling, 60);
      auditNotes.push(
        `Scénario opposé dominant (${oppScenario.concordanceScore}/100 vs ${dirScenario.concordanceScore}/100) — entrée à contre-courant risquée.`
      );
    }
    // Day Trading M1 -> H4/D1 vs Controlled Scalp multi-timeframe audit
    const m1 = packet.multiTimeframe.find((m) => m.timeframe === 'M1');
    const m5 = packet.multiTimeframe.find((m) => m.timeframe === 'M5');
    const m15 = packet.multiTimeframe.find((m) => m.timeframe === 'M15');
    const h1 = packet.multiTimeframe.find((m) => m.timeframe === 'H1');
    const h4 = packet.multiTimeframe.find((m) => m.timeframe === 'H4');
    const d1 = packet.multiTimeframe.find((m) => m.timeframe === 'D1');
    const expectedBias = isBuy ? 'HAUSSIER' : 'BAISSIER';
    const opposingBias = isBuy ? 'BAISSIER' : 'HAUSSIER';
    const isScalpTf = tf === 'M1' || tf === 'M5';

    if (isScalpTf && macroPulse?.globalRiskLevel === 'ELEVATED_CAUTION') {
      ceiling = Math.min(ceiling, 66);
      auditNotes.push(
        `Vigilance Géopolitique/Macro (${macroPulse.summary}) : Scalp Contrôlé M1/M5 déconseillé — privilégiez le Day Trading M15→H4.`
      );
    }
    if (!isScalpTf && h1 && h1.bias === opposingBias && h4 && h4.bias === opposingBias) {
      ceiling = Math.min(ceiling, 58);
      auditNotes.push(
        `H1 et H4 sont tous deux ${opposingBias} : entrée Day Trading ${candidate.direction} à contre-courant majeure bloquée.`
      );
    } else if (m5 && m5.bias === opposingBias && m15 && m15.bias === opposingBias) {
      ceiling = Math.min(ceiling, 66);
      auditNotes.push(`M5 et M15 sont tous deux ${opposingBias}, à l'encontre de votre position ${candidate.direction}.`);
    }
    if (d1 && d1.bias === expectedBias && h4 && h4.bias === expectedBias && h1 && h1.bias === expectedBias) {
      auditNotes.push(`Confluence Institutionnelle D1 + H4 + H1 alignée ${expectedBias} (Day Trading haute probabilité).`);
    } else if (h1 && h1.bias === opposingBias) {
      auditNotes.push(`Attention : contexte H1 ${opposingBias} (vigilance sur la durée de tenue).`);
    }
    if (m1 && m1.bias === expectedBias && m5 && m5.bias === expectedBias && m15 && m15.bias === expectedBias) {
      auditNotes.push(`Déclencheur M1 + M5 + M15 aligné ${expectedBias}.`);
    }

    // ADX / Range trap check
    if (packet.indicators.adx14 && packet.indicators.adx14.adx < 16) {
      ceiling = Math.min(ceiling, 74);
      auditNotes.push(`ADX14 faible (${packet.indicators.adx14.adx.toFixed(1)} < 16) : marché en range mou, risque élevé de faux départ.`);
    }

    // RSI exhaustion check
    if (packet.indicators.rsi14 !== null) {
      if (isBuy && packet.indicators.rsi14 >= 72) {
        ceiling = Math.min(ceiling, 68);
        auditNotes.push(`RSI14 en surachat (${packet.indicators.rsi14.toFixed(1)}) : risque d'achat au sommet.`);
      } else if (!isBuy && packet.indicators.rsi14 <= 28) {
        ceiling = Math.min(ceiling, 68);
        auditNotes.push(`RSI14 en survente (${packet.indicators.rsi14.toFixed(1)}) : risque de vente au creux.`);
      }
    }

    // Past loss memory penalty
    if (sameDirectionLossesRecent >= 2) {
      ceiling = Math.min(ceiling, 72);
      auditNotes.push(
        `${sameDirectionLossesRecent} pertes récentes en ${candidate.direction} sur ${coreAsset} : vigilance maximale pour ne pas répéter la même erreur d'entrée.`
      );
    }

    return {
      candidate,
      displayName,
      currentPrice: liveSpot,
      isStale: packet.quality.isStale,
      dataSource: packet.quality.primarySource,
      macroCriticalBlock,
      quantitativeScalpCeiling: ceiling,
      scalpAuditNotes: auditNotes,
      indicatorsSummary: {
        ema9: packet.indicators.ema9,
        ema21: packet.indicators.ema21,
        ema50: packet.indicators.ema50,
        ema200: packet.indicators.ema200,
        rsi14: packet.indicators.rsi14,
        atr14: packet.indicators.atr14,
        macd: packet.indicators.macd,
        adx14: packet.indicators.adx14,
        bollinger: packet.indicators.bollinger,
        stochastic: packet.indicators.stochastic,
      },
      structureSummary: {
        trend: packet.structure.trend,
        structureTag: packet.structure.structureTag,
        momentum: packet.structure.momentumState,
        volatility: packet.structure.volatilityRegime,
        supports: packet.structure.supports.slice(0, 3),
        resistances: packet.structure.resistances.slice(0, 3),
        patterns: packet.structure.patterns.slice(0, 3),
        bullishConcordance: packet.bullishScenario.concordanceScore,
        bearishConcordance: packet.bearishScenario.concordanceScore,
        bullishSuggestedSL: packet.bullishScenario.stopLoss,
        bullishSuggestedTPs: packet.bullishScenario.takeProfits.slice(0, 2).map((t) => t.price),
        bearishSuggestedSL: packet.bearishScenario.stopLoss,
        bearishSuggestedTPs: packet.bearishScenario.takeProfits.slice(0, 2).map((t) => t.price),
      },
      multiTimeframeSummary: {
        globalConcordanceScore: packet.globalConcordanceScore,
        concordantTimeframes: packet.concordantTimeframes,
        divergentTimeframes: packet.divergentTimeframes,
        details: packet.multiTimeframe.map((m) => ({
          tf: m.timeframe,
          bias: m.bias,
          score: m.score,
          rsi14: m.rsi14,
        })),
      },
      globalConcordanceScore: packet.globalConcordanceScore,
      relevantNews,
      macroRiskLevel: macroPulse?.globalRiskLevel || 'NORMAL',
      macroSummary: macroPulse?.summary || 'Aucune alerte macro critique détectée.',
      lossLessons: lessons,
      sameDirectionLossesRecent,
      pastErrorsWarning: warningText,
    };
  }

  // Non-core Deriv symbol (e.g. R_100, frxGBPUSD, cryETHUSD, etc.)
  let candles: Candle[] = [];
  const tfSec = TIMEFRAME_MAP[tf].seconds;
  const nowSec = Math.floor(Date.now() / 1000);

  if (Array.isArray(candidate.clientCandles) && candidate.clientCandles.length >= 15) {
    candles = candidate.clientCandles
      .filter(
        (c) =>
          Number.isFinite(c.time) &&
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close)
      )
      .map((c) => ({
        time: c.time,
        closeTime: c.time + tfSec,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        isClosed: c.time + tfSec <= nowSec,
        source: 'Deriv Live WS (Client)',
      }));
  } else {
    const gran = TIMEFRAME_MAP[tf].derivGranularity ?? 900;
    try {
      candles = await derivConnector.fetchCandles(candidate.symbol, gran, 150);
    } catch {
      candles = [];
    }
  }

  const closed = candles.filter((c) => c.isClosed);
  const calcSet = closed.length >= 15 ? closed : candles;
  const indicators = computeIndicatorSnapshot(calcSet);
  const structure = analyzeMarketStructure(calcSet, indicators);
  const lastCandle = candles[candles.length - 1];
  const liveSpot =
    candidate.clientSpotPrice && Number.isFinite(candidate.clientSpotPrice) && candidate.clientSpotPrice > 0
      ? candidate.clientSpotPrice
      : lastCandle?.close ?? candidate.desiredEntryPrice ?? 0;

  let ceiling = 92;
  const auditNotes: string[] = [];
  const isBuy = candidate.direction === 'BUY';

  if (calcSet.length < 15) {
    ceiling = Math.min(ceiling, 45);
    auditNotes.push('Historique de bougies insuffisant pour un scalping fiable.');
  }
  if (macroCriticalBlock && !candidate.symbol.startsWith('R_') && !candidate.symbol.startsWith('1HZ')) {
    ceiling = Math.min(ceiling, 42);
    auditNotes.push('Alerte Macro Critique active sur le marché.');
  }
  if (indicators.adx14 && indicators.adx14.adx < 16) {
    ceiling = Math.min(ceiling, 72);
    auditNotes.push(`ADX14 faible (${indicators.adx14.adx.toFixed(1)}) : range sans impulsion claire.`);
  }
  if (indicators.rsi14 !== null) {
    if (isBuy && indicators.rsi14 >= 72) {
      ceiling = Math.min(ceiling, 68);
      auditNotes.push(`RSI14 élevé (${indicators.rsi14.toFixed(1)}) : risque de surachat.`);
    } else if (!isBuy && indicators.rsi14 <= 28) {
      ceiling = Math.min(ceiling, 68);
      auditNotes.push(`RSI14 bas (${indicators.rsi14.toFixed(1)}) : risque de survente.`);
    }
  }
  if ((isBuy && structure.trend === 'BAISSIÈRE') || (!isBuy && structure.trend === 'HAUSSIÈRE')) {
    ceiling = Math.min(ceiling, 70);
    auditNotes.push(`Position ${candidate.direction} contre la tendance structurelle (${structure.trend}).`);
  }
  if (sameDirectionLossesRecent >= 2) {
    ceiling = Math.min(ceiling, 72);
    auditNotes.push(`${sameDirectionLossesRecent} échecs récents en ${candidate.direction} sur cet actif.`);
  }

  return {
    candidate,
    displayName,
    currentPrice: liveSpot,
    isStale: calcSet.length < 15,
    dataSource: lastCandle?.source || 'Deriv WS',
    macroCriticalBlock: macroCriticalBlock && !candidate.symbol.startsWith('R_') && !candidate.symbol.startsWith('1HZ'),
    quantitativeScalpCeiling: ceiling,
    scalpAuditNotes: auditNotes,
    indicatorsSummary: {
      available: indicators.available,
      candleCount: calcSet.length,
      ema9: indicators.ema9,
      ema21: indicators.ema21,
      ema50: indicators.ema50,
      rsi14: indicators.rsi14,
      atr14: indicators.atr14,
      macd: indicators.macd,
      adx14: indicators.adx14,
      bollinger: indicators.bollinger,
      stochastic: indicators.stochastic,
    },
    structureSummary: {
      trend: structure.trend,
      structureTag: structure.structureTag,
      momentum: structure.momentumState,
      volatility: structure.volatilityRegime,
      supports: structure.supports.slice(0, 3),
      resistances: structure.resistances.slice(0, 3),
      patterns: structure.patterns.slice(0, 3),
    },
    multiTimeframeSummary: null,
    globalConcordanceScore: null,
    relevantNews: [],
    macroRiskLevel: macroPulse?.globalRiskLevel || 'NORMAL',
    macroSummary: macroPulse?.summary || 'Veille macro active.',
    lossLessons: lessons,
    sameDirectionLossesRecent,
    pastErrorsWarning: warningText,
  };
}

interface RawGeminiPositionEval {
  candidateId: string;
  winRatePct: number;
  recommendedEntryPrice: number;
  proposedStopLoss: number;
  proposedTakeProfit: number;
  proposedStopLossUsd: number;
  proposedTakeProfitUsd: number;
  riskRewardRatio: string;
  explanation: string;
  keyFactors: string[];
  tripleCheck: ScalperTripleCheck;
}

const ADVISOR_SYSTEM_INSTRUCTION = `Tu es le moteur de décision Day Trading Multi-Unités (M1 → H4/D1) & Géopolitique de LomsTrade AI (Comptes Démo & Réel Deriv), avec une poche secondaire de Scalp Contrôlé (M1/M5).
IMPORTANT : Tu DOIS privilégier le DAY TRADING structuré (analyse complète de M1 jusqu'à H4/D1 + facteurs géopolitiques/macroéconomiques pour encaisser à grande échelle avec R:R >= 3.0) et n'autoriser le SCALP CONTRÔLÉ (M1/M5) que lorsque le contexte macro est calme avec SL & TP stricts. Tu DOIS réfléchir AU MOINS 3 FOIS (Triple Vérification) avant d'attribuer un taux de réussite.
Le seuil de 80 % N'EST PAS UN SIMPLE TAUX D'ENTRÉE : IL DOIT ÊTRE MÉRITÉ !

Pour CHAQUE position candidate, effectue OBLIGATOIREMENT ces 3 passes de réflexion avant de noter :
- PASSE 1 (Alignement Complet M1 → M5 → M15 → H1 → H4 / D1) : Vérifie la hiérarchie des unités de temps. En Day Trading, la direction DOIT être soutenue par H1/H4 (et idéalement D1) et affinée sur M15/M5/M1. Un simple bruit M1 contre H4 doit être rejeté !
- PASSE 2 (Analyse Géopolitique, Macro & Pièges de Volatilité) : Analyse les événements politiques, taux, banques centrales, annonces économiques et actualités affectant l'actif (macroRiskLevel, macroSummary, relevantNews), ainsi que les pièges techniques (ADX < 18, RSI extrême, mèches de liquidité). Suspend le Scalp Contrôlé si alerte macro/géopolitique.
- PASSE 3 (Mémoire des Pertes, Corrélations & SL Vert Progressif) : Examine les "lossLessons" (pertes passées) et conflits de corrélation. Si une structure similaire a récemment touché le SL, pénalise (< 80 %). Indique le plan de verrouillage progressif du Stop Loss en vert (paliers 22%, 38%, 52%, 68%, 82%, 92% vers le TP).

Règles strictes de notation (winRatePct de 0 à 100) :
- Respecte le plafond quantitatif "quantitativeScalpCeiling" fourni comme garde-fou technique (ne le dépasse JAMAIS si des avertissements structurels/HTF/macro/pertes existent).
- N'attribue >= 80 % QUE SI les 3 passes sont TOUTES favorables, avec un alignement propre M1→H4, un ratio R:R >= 3.0 en Day Trading (ou >= 2.0 en Scalp Contrôlé), aucune alerte macro critique, et aucune répétition d'erreur passée.
- Si tu as le moindre doute (contre-tendance H1/H4, divergence M15/H1, choc géopolitique, range mou, perte récente similaire), note STRICTEMENT < 80 % (ex. 52 % - 74 %) et explique précisément pourquoi il NE FAUT PAS trader.

Niveaux TP / SL grande échelle & protection :
- Pour BUY : proposedStopLoss < recommendedEntryPrice < proposedTakeProfit.
- Pour SELL : proposedTakeProfit < recommendedEntryPrice < proposedStopLoss.
- En Day Trading (M15/H1/H4/D1), calibre le TP à grande échelle (R:R cible 1:3.5 à 1:4.8) avec SL structurel propre, et rappelle que le SL sera repoussé en vert progressivement vers le gain dès +22% de progression.`;

export async function analyzeCandidatePositions(
  candidates: CandidatePositionInput[],
  accountMode: 'DEMO' | 'REAL',
  clientOpenPositions: OpenPositionRef[] = []
): Promise<AIPositionEvaluation[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length < 10) {
    throw new Error(
      "Clé API Gemini manquante côté serveur. Configurez GEMINI_API_KEY dans les secrets de l'application."
    );
  }

  // Pre-warm core benchmark packets (BTCUSD, XAUUSD, EURUSD) in parallel for live inter-market correlation checks
  const benchmarkPackets: Partial<Record<AssetSymbol, QuantitativePacket>> = {};
  await Promise.allSettled(
    (['BTCUSD', 'XAUUSD', 'EURUSD'] as AssetSymbol[]).map(async (sym) => {
      const res = await buildQuantitativePacket(sym, 'M15', false);
      benchmarkPackets[sym] = res.packet;
    })
  );

  // Merge DB open positions + live client Deriv open contracts
  const dbOpen = getOpenDbPositions();
  const mergedOpenPositions: OpenPositionRef[] = [...dbOpen];
  for (const cp of clientOpenPositions) {
    const dup = mergedOpenPositions.some(
      (o) =>
        o.contractId && cp.contractId
          ? o.contractId === cp.contractId
          : canonicalizeSymbol(o.symbol) === canonicalizeSymbol(cp.symbol) && o.direction === cp.direction
    );
    if (!dup) {
      mergedOpenPositions.push(cp);
    }
  }

  const contexts = await Promise.all(
    candidates.map((c) => buildContextForCandidate(c, benchmarkPackets))
  );

  // Pre-compute correlation conflict status for each candidate (against active open positions & live markets)
  const preCorrelationMap = new Map<string, ReturnType<typeof detectCorrelationConflict>>();
  for (const ctx of contexts) {
    preCorrelationMap.set(
      ctx.candidate.id,
      detectCorrelationConflict(
        ctx.candidate.symbol,
        ctx.candidate.direction,
        mergedOpenPositions,
        benchmarkPackets
      )
    );
  }

  const promptPayload = contexts.map((ctx) => {
    const corr = preCorrelationMap.get(ctx.candidate.id);
    return {
      candidateId: ctx.candidate.id,
      symbol: ctx.candidate.symbol,
      displayName: ctx.displayName,
      requestedDirection: ctx.candidate.direction,
      timeframe: ctx.candidate.timeframe,
      stakeUsd: ctx.candidate.stakeUsd,
      executionMode: ctx.candidate.executionMode,
      multiplier: ctx.candidate.multiplier ?? 100,
      desiredEntryPrice: ctx.candidate.desiredEntryPrice ?? null,
      desiredStopLoss: ctx.candidate.desiredStopLoss ?? null,
      desiredTakeProfit: ctx.candidate.desiredTakeProfit ?? null,
      userNote: ctx.candidate.userNote || null,
      scalpAudit: {
        quantitativeScalpCeiling: ctx.quantitativeScalpCeiling,
        auditNotes: ctx.scalpAuditNotes,
        correlationConflictDetected: corr?.blocked ?? false,
        correlationConflictDetail: corr?.reason ?? null,
        sameDirectionLossesRecent: ctx.sameDirectionLossesRecent,
        pastErrorsWarning: ctx.pastErrorsWarning,
        lossLessons: ctx.lossLessons.map((l) => l.lessonSummary),
      },
      marketData: {
        currentPrice: ctx.currentPrice,
        isStale: ctx.isStale,
        dataSource: ctx.dataSource,
        indicators: ctx.indicatorsSummary,
        structure: ctx.structureSummary,
        multiTimeframe: ctx.multiTimeframeSummary,
        globalConcordanceScore: ctx.globalConcordanceScore,
        macroRiskLevel: ctx.macroRiskLevel,
        macroSummary: ctx.macroSummary,
        relevantNews: ctx.relevantNews,
      },
    };
  });

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = 'gemini-4-hydrogen';
  let lastErr: Error | null = null;
  let rawEvals: RawGeminiPositionEval[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `Effectue la Triple Vérification Day Trading M1→H4/D1 + Géopolitique (et Scalp Contrôlé si M1/M5) (Passes 1, 2 et 3) pour ces ${contexts.length} position(s) candidate(s) en mode ${accountMode}. Retourne exactement une évaluation JSON par candidateId :\n${JSON.stringify(promptPayload)}`,
        config: {
          systemInstruction: ADVISOR_SYSTEM_INSTRUCTION,
          thinkingConfig: {thinkingLevel: ThinkingLevel.HIGH},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: [
                'candidateId',
                'winRatePct',
                'recommendedEntryPrice',
                'proposedStopLoss',
                'proposedTakeProfit',
                'proposedStopLossUsd',
                'proposedTakeProfitUsd',
                'riskRewardRatio',
                'explanation',
                'keyFactors',
                'tripleCheck',
              ],
              properties: {
                candidateId: {type: Type.STRING},
                winRatePct: {type: Type.INTEGER},
                recommendedEntryPrice: {type: Type.NUMBER},
                proposedStopLoss: {type: Type.NUMBER},
                proposedTakeProfit: {type: Type.NUMBER},
                proposedStopLossUsd: {type: Type.NUMBER},
                proposedTakeProfitUsd: {type: Type.NUMBER},
                riskRewardRatio: {type: Type.STRING},
                explanation: {type: Type.STRING},
                keyFactors: {
                  type: Type.ARRAY,
                  items: {type: Type.STRING},
                },
                tripleCheck: {
                  type: Type.OBJECT,
                  required: [
                    'pass1StructureAndFlow',
                    'pass2TrapsAndMacro',
                    'pass3MemoryAndCorrelation',
                  ],
                  properties: {
                    pass1StructureAndFlow: {type: Type.STRING},
                    pass2TrapsAndMacro: {type: Type.STRING},
                    pass3MemoryAndCorrelation: {type: Type.STRING},
                  },
                },
              },
            },
          },
        },
      });

      const text = response.text?.trim();
      if (!text) throw new Error('Réponse vide du modèle Gemini');
      rawEvals = JSON.parse(text) as RawGeminiPositionEval[];
      break;
    } catch (err) {
      lastErr = err as Error;
      const msg = lastErr.message || '';
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429');
      if (isTransient && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      logServerError('position_ai_advisor', msg);
      throw lastErr;
    }
  }

  if (!Array.isArray(rawEvals) || rawEvals.length === 0) {
    throw lastErr || new Error("L'analyse IA n'a renvoyé aucune évaluation.");
  }

  const now = Math.floor(Date.now() / 1000);
  const results: AIPositionEvaluation[] = [];
  // Track newly approved positions within this same batch so conflicting correlated trades in the same batch are also blocked
  const runningOpenPositions: OpenPositionRef[] = [...mergedOpenPositions];

  for (const ctx of contexts) {
    const found =
      rawEvals.find((r) => r.candidateId === ctx.candidate.id) ||
      rawEvals[contexts.indexOf(ctx)];
    if (!found) continue;

    // 1. Enforce quantitative ceiling so 80% is truly earned
    const rawWin = Math.max(0, Math.min(100, Math.round(Number(found.winRatePct) || 0)));
    const cappedWinRate = Math.min(rawWin, ctx.quantitativeScalpCeiling);

    // 2. Re-run correlation conflict check including positions already approved earlier in this batch
    const corrCheck = detectCorrelationConflict(
      ctx.candidate.symbol,
      ctx.candidate.direction,
      runningOpenPositions,
      benchmarkPackets
    );

    const isBlockedByDataOrMacro = ctx.isStale || ctx.macroCriticalBlock || ctx.currentPrice <= 0;
    const isBlockedByCorrelation = corrCheck.blocked;

    // Crucial requirement: Even if winRatePct >= 80, correlation conflict MUST refuse execution!
    const shouldExecute =
      cappedWinRate >= 80 && !isBlockedByDataOrMacro && !isBlockedByCorrelation;

    const entry =
      Number.isFinite(found.recommendedEntryPrice) && found.recommendedEntryPrice > 0
        ? found.recommendedEntryPrice
        : ctx.currentPrice;
    const prec = getPricePrecision(ctx.candidate.symbol, entry);
    const factor = Math.pow(10, prec);
    const roundP = (v: number) => Math.round(v * factor) / factor;

    const isScalpCandidate = ctx.candidate.timeframe === 'M1' || ctx.candidate.timeframe === 'M5';
    const defaultDelta = Math.max(entry * (isScalpCandidate ? 0.0025 : 0.0045), 0.0005);
    let sl =
      Number.isFinite(found.proposedStopLoss) && found.proposedStopLoss > 0
        ? found.proposedStopLoss
        : entry;
    let tp =
      Number.isFinite(found.proposedTakeProfit) && found.proposedTakeProfit > 0
        ? found.proposedTakeProfit
        : entry;

    const fallbackRr = isScalpCandidate ? 2.4 : 3.8;
    if (ctx.candidate.direction === 'BUY') {
      if (sl >= entry) sl = entry - defaultDelta;
      if (tp <= entry) tp = entry + defaultDelta * fallbackRr;
    } else {
      if (sl <= entry) sl = entry + defaultDelta;
      if (tp >= entry) tp = entry - defaultDelta * fallbackRr;
    }

    const stakeUsd = Math.max(0.35, Number(ctx.candidate.stakeUsd) || 5);
    const slUsd = Number(
      Math.max(0.35, Math.min(stakeUsd, Number(found.proposedStopLossUsd) || stakeUsd * 0.45)).toFixed(2)
    );
    const tpUsd = Number(
      Math.max(slUsd * (isScalpCandidate ? 2.0 : 3.0), Number(found.proposedTakeProfitUsd) || slUsd * fallbackRr).toFixed(2)
    );

    let finalExplanation = found.explanation;
    if (isBlockedByCorrelation && corrCheck.reason) {
      finalExplanation = `${corrCheck.reason} — ${found.explanation}`;
    } else if (ctx.isStale && rawWin >= 80) {
      finalExplanation = `Données de marché insuffisantes ou obsolètes pour ${ctx.displayName} : entrée refusée par sécurité. ${found.explanation}`;
    } else if (ctx.macroCriticalBlock) {
      finalExplanation = `Blocage Macro/Géopolitique Critique (${ctx.macroSummary}) : prises de position suspendues par protection du capital. ${found.explanation}`;
    } else if (cappedWinRate < 80 && rawWin >= 80 && ctx.scalpAuditNotes.length > 0) {
      finalExplanation = `Seuil de 80 % non mérité après audit M1→H4/D1 (${ctx.scalpAuditNotes[0]}) : ${found.explanation}`;
    }

    const executionStatus: AIPositionEvaluation['executionStatus'] = isBlockedByCorrelation
      ? 'BLOCKED_CORRELATION'
      : shouldExecute
        ? undefined
        : 'SKIPPED_UNDER_80';

    const tripleCheck: ScalperTripleCheck = found.tripleCheck || {
      pass1StructureAndFlow: 'Structure & flux multi-UT vérifiés.',
      pass2TrapsAndMacro: ctx.macroSummary,
      pass3MemoryAndCorrelation: corrCheck.blocked
        ? corrCheck.reason || 'Conflit de corrélation détecté.'
        : ctx.pastErrorsWarning || 'Aucun conflit de corrélation ni répétition d’erreur passée.',
    };

    const evaluation: AIPositionEvaluation = {
      id: `eval_${crypto.randomUUID().slice(0, 12)}`,
      candidateId: ctx.candidate.id,
      symbol: ctx.candidate.symbol,
      displayName: ctx.displayName,
      direction: ctx.candidate.direction,
      timeframe: ctx.candidate.timeframe,
      stakeUsd,
      executionMode: ctx.candidate.executionMode,
      accountMode,
      winRatePct: cappedWinRate,
      shouldExecute,
      decision: shouldExecute ? 'EXECUTER' : 'NE_PAS_TRADER',
      recommendedEntryPrice: roundP(entry),
      proposedStopLoss: roundP(sl),
      proposedTakeProfit: roundP(tp),
      proposedStopLossUsd: slUsd,
      proposedTakeProfitUsd: tpUsd,
      riskRewardRatio: found.riskRewardRatio || `1:${(tpUsd / Math.max(0.01, slUsd)).toFixed(1)}`,
      explanation: finalExplanation,
      keyFactors: Array.isArray(found.keyFactors) ? found.keyFactors.slice(0, 5) : [],
      tripleCheck,
      correlationBlocked: isBlockedByCorrelation,
      correlationReason: corrCheck.reason,
      pastErrorsWarning: ctx.pastErrorsWarning,
      lossLessonsCount: ctx.lossLessons.length,
      model,
      evaluatedAt: now,
      executionStatus,
    };

    // If approved, add to runningOpenPositions so conflicting correlated candidates in the same batch get blocked
    if (shouldExecute) {
      runningOpenPositions.push({
        symbol: ctx.candidate.symbol,
        direction: ctx.candidate.direction,
        source: `Lot IA validé (${cappedWinRate}%)`,
      });
    }

    try {
      db.prepare(
        `INSERT INTO ai_position_evaluations (
          id, candidate_id, symbol, display_name, direction, timeframe, stake_usd,
          execution_mode, account_mode, win_rate_pct, should_execute, decision,
          recommended_entry_price, proposed_stop_loss, proposed_take_profit,
          proposed_stop_loss_usd, proposed_take_profit_usd, risk_reward_ratio,
          explanation, key_factors_json, model, evaluated_at, execution_status,
          correlation_blocked, correlation_reason, triple_check_json, past_errors_warning
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        evaluation.id,
        evaluation.candidateId,
        evaluation.symbol,
        evaluation.displayName,
        evaluation.direction,
        evaluation.timeframe,
        evaluation.stakeUsd,
        evaluation.executionMode,
        evaluation.accountMode,
        evaluation.winRatePct,
        evaluation.shouldExecute ? 1 : 0,
        evaluation.decision,
        evaluation.recommendedEntryPrice,
        evaluation.proposedStopLoss,
        evaluation.proposedTakeProfit,
        evaluation.proposedStopLossUsd,
        evaluation.proposedTakeProfitUsd,
        evaluation.riskRewardRatio,
        evaluation.explanation,
        JSON.stringify(evaluation.keyFactors),
        evaluation.model,
        evaluation.evaluatedAt,
        evaluation.executionStatus ?? null,
        evaluation.correlationBlocked ? 1 : 0,
        evaluation.correlationReason ?? null,
        JSON.stringify(evaluation.tripleCheck),
        evaluation.pastErrorsWarning ?? null
      );
    } catch {
      // ignore persistence error
    }

    results.push(evaluation);
  }

  return results;
}

export function updateEvaluationExecutionStatus(
  evalId: string,
  executionStatus: AIPositionEvaluation['executionStatus'],
  contractId: number | null,
  executionMessage: string
): void {
  try {
    db.prepare(
      `UPDATE ai_position_evaluations
       SET execution_status = ?, contract_id = ?, execution_message = ?
       WHERE id = ?`
    ).run(executionStatus ?? null, contractId ?? null, executionMessage, evalId);
  } catch {
    // ignore
  }
}

export function listRecentEvaluations(limit = 30): AIPositionEvaluation[] {
  const rows = db
    .prepare('SELECT * FROM ai_position_evaluations ORDER BY evaluated_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    let keyFactors: string[] = [];
    try {
      keyFactors = JSON.parse(String(r.key_factors_json || '[]')) as string[];
    } catch {
      keyFactors = [];
    }
    let tripleCheck: ScalperTripleCheck | undefined;
    try {
      if (r.triple_check_json) {
        tripleCheck = JSON.parse(String(r.triple_check_json)) as ScalperTripleCheck;
      }
    } catch {
      tripleCheck = undefined;
    }
    return {
      id: String(r.id),
      candidateId: String(r.candidate_id),
      symbol: String(r.symbol),
      displayName: String(r.display_name),
      direction: r.direction as 'BUY' | 'SELL',
      timeframe: r.timeframe as Timeframe,
      stakeUsd: Number(r.stake_usd),
      executionMode: r.execution_mode as 'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS',
      accountMode: (r.account_mode === 'REAL' ? 'REAL' : 'DEMO') as 'DEMO' | 'REAL',
      winRatePct: Number(r.win_rate_pct),
      shouldExecute: Number(r.should_execute) === 1,
      decision: r.decision as 'EXECUTER' | 'NE_PAS_TRADER',
      recommendedEntryPrice: Number(r.recommended_entry_price),
      proposedStopLoss: Number(r.proposed_stop_loss),
      proposedTakeProfit: Number(r.proposed_take_profit),
      proposedStopLossUsd: Number(r.proposed_stop_loss_usd),
      proposedTakeProfitUsd: Number(r.proposed_take_profit_usd),
      riskRewardRatio: String(r.risk_reward_ratio),
      explanation: String(r.explanation),
      keyFactors,
      tripleCheck,
      correlationBlocked: Number(r.correlation_blocked || 0) === 1,
      correlationReason: r.correlation_reason != null ? String(r.correlation_reason) : null,
      pastErrorsWarning: r.past_errors_warning != null ? String(r.past_errors_warning) : null,
      model: String(r.model),
      evaluatedAt: Number(r.evaluated_at),
      executionStatus: (r.execution_status || undefined) as AIPositionEvaluation['executionStatus'],
      contractId: r.contract_id != null ? Number(r.contract_id) : null,
      executionMessage: r.execution_message != null ? String(r.execution_message) : undefined,
    };
  });
}

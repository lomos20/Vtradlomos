import crypto from 'crypto';
import {db} from '../db/database.ts';
import {AssetSymbol, OpenPositionRef, QuantitativePacket, Timeframe, TradeLesson} from '../../shared/types.ts';

export function canonicalizeSymbol(raw: string): string {
  const s = (raw || '').toUpperCase().trim();
  if (s === 'CRYBTCUSD' || s === 'BTCUSD' || s.includes('BTCUSD')) return 'BTCUSD';
  if (s === 'CRYETHUSD' || s === 'ETHUSD' || s.includes('ETHUSD')) return 'ETHUSD';
  if (s === 'FRXXAUUSD' || s === 'XAUUSD' || s.includes('XAUUSD') || s === 'WLDXAU') return 'XAUUSD';
  if (s === 'FRXXAGUSD' || s === 'XAGUSD' || s.includes('XAGUSD')) return 'XAGUSD';
  if (s === 'FRXEURUSD' || s === 'EURUSD' || s.includes('EURUSD')) return 'EURUSD';
  if (s === 'FRXGBPUSD' || s === 'GBPUSD' || s.includes('GBPUSD')) return 'GBPUSD';
  if (s === 'FRXAUDUSD' || s === 'AUDUSD' || s.includes('AUDUSD')) return 'AUDUSD';
  if (s === 'FRXNZDUSD' || s === 'NZDUSD' || s.includes('NZDUSD')) return 'NZDUSD';
  if (s === 'FRXUSDJPY' || s === 'USDJPY' || s.includes('USDJPY')) return 'USDJPY';
  if (s === 'FRXUSDCAD' || s === 'USDCAD' || s.includes('USDCAD')) return 'USDCAD';
  if (s === 'FRXUSDCHF' || s === 'USDCHF' || s.includes('USDCHF')) return 'USDCHF';
  if (/^(CRY|FRX)[A-Z]{6}$/.test(s)) return s.slice(3);
  if (s === 'R_100' || s === '1HZ100V') return 'VOL100';
  if (s === 'R_10' || s === '1HZ10V') return 'VOL10';
  return s;
}

interface CorrelationGroupDef {
  groupId: string;
  groupLabel: string;
  polarity: 1 | -1;
}

const CORRELATION_MAP: Record<string, CorrelationGroupDef> = {
  // Anti-USD vs Pro-USD correlation block
  EURUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  GBPUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  AUDUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  NZDUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  XAUUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  XAGUSD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: 1},
  USDJPY: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: -1},
  USDCAD: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: -1},
  USDCHF: {groupId: 'USD_COMPLEX', groupLabel: 'Complexe USD (Forex/Or)', polarity: -1},

  // Crypto high-beta correlation block
  BTCUSD: {groupId: 'CRYPTO_BETA', groupLabel: 'Marché Crypto (BTC/ETH)', polarity: 1},
  ETHUSD: {groupId: 'CRYPTO_BETA', groupLabel: 'Marché Crypto (BTC/ETH)', polarity: 1},

  // Synthetic volatility families
  VOL100: {groupId: 'SYNTH_VOL100', groupLabel: 'Indices Volatility 100', polarity: 1},
  VOL10: {groupId: 'SYNTH_VOL10', groupLabel: 'Indices Volatility 10', polarity: 1},
};

function effectiveDirection(canonSym: string, dir: 'BUY' | 'SELL'): {groupId: string; groupLabel: string; netSign: 1 | -1} | null {
  const def = CORRELATION_MAP[canonSym];
  if (!def) return null;
  const dirSign: 1 | -1 = dir === 'BUY' ? 1 : -1;
  const netSign = (dirSign * def.polarity) as 1 | -1;
  return {groupId: def.groupId, groupLabel: def.groupLabel, netSign};
}

export interface CorrelationCheckResult {
  blocked: boolean;
  reason: string | null;
  conflictingItems: string[];
}

export function getOpenDbPositions(): OpenPositionRef[] {
  try {
    const rows = db
      .prepare("SELECT symbol, direction, contract_id, source FROM auto_demo_trades WHERE status = 'OPEN'")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      symbol: String(r.symbol),
      direction: (String(r.direction) === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
      source: String(r.source || 'Position ouverte DB'),
      contractId: r.contract_id != null ? Number(r.contract_id) : null,
    }));
  } catch {
    return [];
  }
}

export function detectCorrelationConflict(
  candidateSymbol: string,
  candidateDirection: 'BUY' | 'SELL',
  openPositions: OpenPositionRef[],
  liveBenchmarkPackets: Partial<Record<AssetSymbol, QuantitativePacket>>
): CorrelationCheckResult {
  const candCanon = canonicalizeSymbol(candidateSymbol);
  const candEff = effectiveDirection(candCanon, candidateDirection);
  const conflicts: string[] = [];

  // 1. Check against ALL open positions (DB + live Deriv open contracts + earlier validated batch items)
  for (const openPos of openPositions) {
    const openCanon = canonicalizeSymbol(openPos.symbol);

    // Strict 1-position-per-market lock: block ANY second trade on the same market until closed
    if (openCanon === candCanon) {
      conflicts.push(
        `Position personnelle déjà ouverte sur ${openPos.symbol} (${openPos.direction} · ${openPos.source}). Impossible d'ouvrir un second trade sur ce marché tant qu'il n'est pas fermé.`
      );
      continue;
    }

    // Correlated group opposite polarity
    const openEff = effectiveDirection(openCanon, openPos.direction);
    if (candEff && openEff && candEff.groupId === openEff.groupId && candEff.netSign !== openEff.netSign) {
      conflicts.push(
        `Conflit de corrélation [${candEff.groupLabel}] avec votre position ouverte ${openPos.symbol} (${openPos.direction} · ${openPos.source}) qui part en sens contraire`
      );
    }
  }

  // 2. Check against live correlated market direction (inter-market divergence)
  if (candEff) {
    const benchmarks: Array<{sym: AssetSymbol; packet?: QuantitativePacket}> = [
      {sym: 'BTCUSD', packet: liveBenchmarkPackets.BTCUSD},
      {sym: 'XAUUSD', packet: liveBenchmarkPackets.XAUUSD},
      {sym: 'EURUSD', packet: liveBenchmarkPackets.EURUSD},
    ];

    for (const bm of benchmarks) {
      if (!bm.packet || bm.packet.quality.isStale) continue;
      const bmCanon = canonicalizeSymbol(bm.sym);
      if (bmCanon === candCanon) continue;

      const bmEffDef = CORRELATION_MAP[bmCanon];
      if (!bmEffDef || bmEffDef.groupId !== candEff.groupId) continue;

      // Determine strong directional move on the correlated benchmark
      const bullScore = bm.packet.bullishScenario.concordanceScore;
      const bearScore = bm.packet.bearishScenario.concordanceScore;
      const trend = bm.packet.structure.trend;

      let bmMarketDir: 'BUY' | 'SELL' | null = null;
      if (trend === 'HAUSSIÈRE' && bullScore >= 68 && bullScore - bearScore >= 12) {
        bmMarketDir = 'BUY';
      } else if (trend === 'BAISSIÈRE' && bearScore >= 68 && bearScore - bullScore >= 12) {
        bmMarketDir = 'SELL';
      }

      if (bmMarketDir) {
        const bmEff = effectiveDirection(bmCanon, bmMarketDir);
        if (bmEff && bmEff.netSign !== candEff.netSign) {
          conflicts.push(
            `Divergence de corrélation en direct [${candEff.groupLabel}] : ${bm.sym} est nettement ${trend} (${bmMarketDir === 'BUY' ? 'Haussier' : 'Baissier'} ${Math.max(bullScore, bearScore)}/100) dans le sens contraire de votre ${candidateSymbol} ${candidateDirection}`
          );
        }
      }
    }
  }

  if (conflicts.length > 0) {
    return {
      blocked: true,
      reason: `REFUS CORRÉLATION OBLIGATOIRE : ${conflicts[0]}. Règle stricte : impossible de déclencher une position lorsqu'une position ou dynamique corrélée part dans le sens contraire, même avec un taux de réussite élevé.`,
      conflictingItems: conflicts,
    };
  }

  return {
    blocked: false,
    reason: null,
    conflictingItems: [],
  };
}

export function recordLossLesson(input: {
  symbol: string;
  direction: 'BUY' | 'SELL';
  timeframe: Timeframe;
  pnl: number;
  entryPrice: number;
  closePrice: number | null;
  reason: string;
}): TradeLesson | null {
  if (input.pnl >= 0) return null;
  const now = Math.floor(Date.now() / 1000);
  const id = `les_${crypto.randomUUID().slice(0, 12)}`;
  const canon = canonicalizeSymbol(input.symbol);
  const cleanReason = (input.reason || 'Stop Loss touché contre la micro-tendance').slice(0, 400);
  const lessonSummary = `Éviter ${input.direction} sur ${canon} (${input.timeframe}) dans des conditions similaires : perte de $${Math.abs(input.pnl).toFixed(2)} (entrée ${input.entryPrice}${input.closePrice ? `, sortie ${input.closePrice}` : ''}). Cause : ${cleanReason}`;

  try {
    db.prepare(
      `INSERT INTO trade_lessons (id, symbol, direction, timeframe, pnl, entry_price, close_price, reason, lesson_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      canon,
      input.direction,
      input.timeframe,
      Number(input.pnl.toFixed(2)),
      input.entryPrice,
      input.closePrice,
      cleanReason,
      lessonSummary,
      now
    );

    return {
      id,
      symbol: canon,
      direction: input.direction,
      timeframe: input.timeframe,
      pnl: Number(input.pnl.toFixed(2)),
      entryPrice: input.entryPrice,
      closePrice: input.closePrice,
      reason: cleanReason,
      lessonSummary,
      createdAt: now,
    };
  } catch {
    return null;
  }
}

export function getRelevantLossLessons(symbol: string, direction: 'BUY' | 'SELL', limit = 8): {
  lessons: TradeLesson[];
  sameDirectionLossesRecent: number;
  warningText: string | null;
} {
  const canon = canonicalizeSymbol(symbol);
  const lessons: TradeLesson[] = [];

  try {
    // 1. Explicit trade_lessons table
    const lessonRows = db
      .prepare('SELECT * FROM trade_lessons ORDER BY created_at DESC LIMIT 30')
      .all() as Array<Record<string, unknown>>;

    for (const r of lessonRows) {
      lessons.push({
        id: String(r.id),
        symbol: String(r.symbol),
        direction: (String(r.direction) === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
        timeframe: String(r.timeframe) as Timeframe,
        pnl: Number(r.pnl),
        entryPrice: Number(r.entry_price),
        closePrice: r.close_price != null ? Number(r.close_price) : null,
        reason: String(r.reason),
        lessonSummary: String(r.lesson_summary),
        createdAt: Number(r.created_at),
      });
    }

    // 2. Fallback scan from auto_demo_trades losses not yet in trade_lessons
    const tradeLosses = db
      .prepare("SELECT * FROM auto_demo_trades WHERE pnl < 0 OR status = 'CLOSED_SL' ORDER BY opened_at DESC LIMIT 15")
      .all() as Array<Record<string, unknown>>;

    for (const t of tradeLosses) {
      const tSym = canonicalizeSymbol(String(t.symbol));
      const tDir = (String(t.direction) === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL';
      const pnlVal = Number(t.pnl ?? -Number(t.stake || 0));
      const alreadyHas = lessons.some(
        (l) => l.symbol === tSym && l.direction === tDir && Math.abs(l.createdAt - Number(t.opened_at)) < 3600
      );
      if (!alreadyHas) {
        lessons.push({
          id: `t_${String(t.id)}`,
          symbol: tSym,
          direction: tDir,
          timeframe: String(t.timeframe) as Timeframe,
          pnl: pnlVal,
          entryPrice: Number(t.entry_price),
          closePrice: t.close_price != null ? Number(t.close_price) : null,
          reason: String(t.explanation || t.source || 'Stop Loss atteint'),
          lessonSummary: `Perte passée sur ${tSym} ${tDir} (${String(t.timeframe)}) : $${Math.abs(pnlVal).toFixed(2)}. ${String(t.explanation || 'Entrée invalidée par SL')}`,
          createdAt: Number(t.closed_at || t.opened_at),
        });
      }
    }

    // 3. Also inspect incorrect forecasts as structural error memory
    const badForecasts = db
      .prepare("SELECT * FROM forecasts WHERE status = 'INCORRECTE' ORDER BY evaluated_at DESC LIMIT 10")
      .all() as Array<Record<string, unknown>>;

    for (const f of badForecasts) {
      const fSym = canonicalizeSymbol(String(f.symbol));
      const fDir: 'BUY' | 'SELL' = String(f.predicted_direction) === 'BAISSE' ? 'SELL' : 'BUY';
      lessons.push({
        id: `f_${String(f.id)}`,
        symbol: fSym,
        direction: fDir,
        timeframe: String(f.timeframe) as Timeframe,
        pnl: -Math.abs(Number(f.price_delta_pct || 0.5)),
        entryPrice: Number(f.reference_price),
        closePrice: f.actual_close_price != null ? Number(f.actual_close_price) : null,
        reason: String(f.indicators_summary || f.scenario_summary || 'Prévision invalidée'),
        lessonSummary: `Erreur historique d'analyse sur ${fSym} ${fDir} (${String(f.timeframe)}) : ${String(f.scenario_summary || f.indicators_summary || 'Faux signal')}`,
        createdAt: Number(f.evaluated_at || f.created_at),
      });
    }
  } catch {
    // ignore DB errors
  }

  // Prioritize same-symbol lessons, then recent general losses
  const sorted = lessons.sort((a, b) => {
    const aMatch = a.symbol === canon ? 1 : 0;
    const bMatch = b.symbol === canon ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    return b.createdAt - a.createdAt;
  });

  const relevant = sorted.slice(0, limit);
  const cutoff24h = Math.floor(Date.now() / 1000) - 86400;
  const sameDirectionLossesRecent = lessons.filter(
    (l) => l.symbol === canon && l.direction === direction && l.createdAt >= cutoff24h
  ).length;

  let warningText: string | null = null;
  if (sameDirectionLossesRecent > 0) {
    const latestSame = lessons.find((l) => l.symbol === canon && l.direction === direction);
    warningText = `Mémoire des pertes (${sameDirectionLossesRecent} échec(s) récent(s) en ${direction} sur ${canon}) : ${latestSame?.lessonSummary || 'Vérification renforcée requise pour ne pas répéter la même erreur d’entrée.'}`;
  }

  return {
    lessons: relevant,
    sameDirectionLossesRecent,
    warningText,
  };
}

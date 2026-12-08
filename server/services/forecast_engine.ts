import crypto from 'crypto';
import {ASSET_LIST, INSTRUMENTS, TIMEFRAMES, TIMEFRAME_MAP} from '../config.ts';
import {db, logServerError} from '../db/database.ts';
import {
  AISynthesis,
  AssetSymbol,
  Candle,
  ForecastRecord,
  ForecastStatus,
  JournalAssetSummary,
  PerformanceBucket,
  PerformanceTrendPoint,
  Timeframe,
} from '../../shared/types.ts';
import {splitClosedAndForming} from './candle_manager.ts';
import {marketDataManager} from './market_data.ts';
import {inferAssetCategory} from './public_chat.ts';

export function registerForecastFromSynthesis(synthesis: AISynthesis): ForecastRecord | null {
  if (synthesis.decision === 'ATTENDRE' || synthesis.decision === 'NEUTRE') {
    return null;
  }

  const tfSpec = TIMEFRAME_MAP[synthesis.timeframe];
  const now = Math.floor(Date.now() / 1000);
  const currentBoundary = Math.floor(now / tfSpec.seconds) * tfSpec.seconds;
  const targetCandleCloseTime = currentBoundary + tfSpec.seconds * 2;

  const parseNum = (s: string): number | null => {
    const cleaned = s.replace(/[^\d.-]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) && cleaned.length > 0 ? n : null;
  };

  const record: ForecastRecord = {
    id: `fc_${crypto.randomUUID().slice(0, 12)}`,
    symbol: synthesis.symbol,
    timeframe: synthesis.timeframe,
    createdAt: synthesis.createdAt,
    referenceCandleTime: currentBoundary,
    targetCandleCloseTime,
    referencePrice: synthesis.referencePrice,
    predictedDirection: synthesis.decision === 'HAUSSE' ? 'HAUSSE' : 'BAISSE',
    entryPrice: parseNum(synthesis.entree),
    stopLoss: parseNum(synthesis.stopLoss),
    tp1: synthesis.tps[0] ? parseNum(synthesis.tps[0].price) : null,
    concordanceScore: synthesis.confianceStructurelle,
    indicatorsSummary: `${synthesis.tendance} | ${synthesis.convergence}`,
    scenarioSummary: `${synthesis.decision} (${synthesis.confianceStructurelle}/100) @ ${synthesis.referencePrice}`,
    status: 'EN_ATTENTE',
    evaluatedAt: null,
    actualClosePrice: null,
    priceDelta: null,
    priceDeltaPct: null,
  };

  db.prepare(
    `INSERT INTO forecasts (
      id, symbol, timeframe, created_at, reference_candle_time, target_candle_close_time,
      reference_price, predicted_direction, entry_price, stop_loss, tp1, concordance_score,
      indicators_summary, scenario_summary, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EN_ATTENTE')`
  ).run(
    record.id,
    record.symbol,
    record.timeframe,
    record.createdAt,
    record.referenceCandleTime,
    record.targetCandleCloseTime,
    record.referencePrice,
    record.predictedDirection,
    record.entryPrice,
    record.stopLoss,
    record.tp1,
    record.concordanceScore,
    record.indicatorsSummary,
    record.scenarioSummary
  );

  return record;
}

function getCachedCustomCandles(symbol: string, timeframe: Timeframe): Candle[] {
  const rows = db
    .prepare(
      `SELECT time, close_time, open, high, low, close, volume, is_closed, source
       FROM candles
       WHERE symbol = ? AND timeframe = ?
       ORDER BY time ASC
       LIMIT 300`
    )
    .all(symbol, timeframe) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    time: Number(r.time),
    closeTime: Number(r.close_time),
    open: Number(r.open),
    high: Number(r.high),
    low: Number(r.low),
    close: Number(r.close),
    volume: typeof r.volume === 'number' ? r.volume : undefined,
    isClosed: Number(r.is_closed) === 1,
    source: String(r.source || 'Deriv Relay'),
  }));
}

export async function evaluatePendingForecasts(): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const pending = db
    .prepare(
      `SELECT id, symbol, timeframe, reference_price, predicted_direction, target_candle_close_time
       FROM forecasts
       WHERE status = 'EN_ATTENTE' AND target_candle_close_time <= ?
       ORDER BY created_at ASC
       LIMIT 30`
    )
    .all(now) as Array<{
    id: string;
    symbol: AssetSymbol;
    timeframe: Timeframe;
    reference_price: number;
    predicted_direction: 'HAUSSE' | 'BAISSE' | 'NEUTRE';
    target_candle_close_time: number;
  }>;

  if (pending.length === 0) return 0;

  let evaluatedCount = 0;

  const grouped = new Map<string, typeof pending>();
  for (const row of pending) {
    const key = `${row.symbol}:${row.timeframe}`;
    const list = grouped.get(key) || [];
    list.push(row);
    grouped.set(key, list);
  }

  for (const [, rows] of grouped.entries()) {
    const {symbol, timeframe} = rows[0];
    try {
      let candles: Candle[];
      let serverTime = Math.floor(Date.now() / 1000);

      if (symbol in INSTRUMENTS) {
        const res = await marketDataManager.getCandles(symbol, timeframe);
        candles = res.candles;
        serverTime = res.quality.serverTime;
      } else {
        candles = getCachedCustomCandles(symbol, timeframe);
      }

      const {closed} = splitClosedAndForming(candles, timeframe, serverTime);
      if (closed.length === 0) continue;

      for (const row of rows) {
        const targetCandle =
          closed.find((c) => c.closeTime >= row.target_candle_close_time) ||
          (closed[closed.length - 1].closeTime >= row.target_candle_close_time ? closed[closed.length - 1] : null);

        if (!targetCandle) continue;

        const actualClose = targetCandle.close;
        const delta = actualClose - row.reference_price;
        const deltaPct = row.reference_price !== 0 ? (delta / row.reference_price) * 100 : 0;

        let status: ForecastStatus = 'NEUTRE';
        const minMovePct = 0.015;
        if (Math.abs(deltaPct) < minMovePct) {
          status = 'NEUTRE';
        } else if (row.predicted_direction === 'HAUSSE') {
          status = delta > 0 ? 'CORRECTE' : 'INCORRECTE';
        } else if (row.predicted_direction === 'BAISSE') {
          status = delta < 0 ? 'CORRECTE' : 'INCORRECTE';
        }

        db.prepare(
          `UPDATE forecasts
           SET status = ?, evaluated_at = ?, actual_close_price = ?, price_delta = ?, price_delta_pct = ?
           WHERE id = ?`
        ).run(status, serverTime, actualClose, delta, deltaPct, row.id);
        evaluatedCount += 1;
      }
    } catch (err) {
      logServerError('forecast_engine', `Eval ${symbol} ${timeframe}: ${(err as Error).message}`);
    }
  }

  return evaluatedCount;
}

export function listForecasts(symbol?: AssetSymbol, timeframe?: Timeframe, limit = 80): ForecastRecord[] {
  let sql = `SELECT * FROM forecasts`;
  const params: unknown[] = [];
  const clauses: string[] = [];

  if (symbol) {
    clauses.push('symbol = ?');
    params.push(symbol);
  }
  if (timeframe) {
    clauses.push('timeframe = ?');
    params.push(timeframe);
  }
  if (clauses.length > 0) {
    sql += ` WHERE ${clauses.join(' AND ')}`;
  }
  sql += ` ORDER BY created_at DESC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    symbol: r.symbol as AssetSymbol,
    timeframe: r.timeframe as Timeframe,
    createdAt: Number(r.created_at),
    referenceCandleTime: Number(r.reference_candle_time),
    targetCandleCloseTime: Number(r.target_candle_close_time),
    referencePrice: Number(r.reference_price),
    predictedDirection: r.predicted_direction as ForecastRecord['predictedDirection'],
    entryPrice: r.entry_price != null ? Number(r.entry_price) : null,
    stopLoss: r.stop_loss != null ? Number(r.stop_loss) : null,
    tp1: r.tp1 != null ? Number(r.tp1) : null,
    concordanceScore: Number(r.concordance_score),
    indicatorsSummary: String(r.indicators_summary),
    scenarioSummary: String(r.scenario_summary),
    status: r.status as ForecastStatus,
    evaluatedAt: r.evaluated_at != null ? Number(r.evaluated_at) : null,
    actualClosePrice: r.actual_close_price != null ? Number(r.actual_close_price) : null,
    priceDelta: r.price_delta != null ? Number(r.price_delta) : null,
    priceDeltaPct: r.price_delta_pct != null ? Number(r.price_delta_pct) : null,
  }));
}

export function listActiveForecastSymbols(): AssetSymbol[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT symbol FROM forecasts
       UNION
       SELECT DISTINCT symbol FROM analyses
       UNION
       SELECT DISTINCT symbol FROM trade_ledger
       UNION
       SELECT DISTINCT symbol FROM auto_demo_trades
       UNION
       SELECT DISTINCT symbol FROM public_chat_messages WHERE symbol != 'CHAT'`
    )
    .all() as Array<{symbol: string}>;

  const set = new Set<string>(ASSET_LIST);
  for (const r of rows) {
    if (r.symbol && r.symbol.trim().length > 0) {
      set.add(r.symbol.trim());
    }
  }
  return Array.from(set);
}

/**
 * Computes strictly isolated performance statistics for every (Asset × Timeframe) bucket
 * across ALL symbols tracked in the database.
 */
export function getIsolatedPerformanceStats(filterSymbol?: AssetSymbol): PerformanceBucket[] {
  const assets = filterSymbol ? [filterSymbol] : listActiveForecastSymbols();
  const buckets: PerformanceBucket[] = [];

  const stmt = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status != 'EN_ATTENTE' THEN 1 ELSE 0 END) as evaluated,
      SUM(CASE WHEN status = 'EN_ATTENTE' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN status = 'CORRECTE' THEN 1 ELSE 0 END) as correct,
      SUM(CASE WHEN status = 'INCORRECTE' THEN 1 ELSE 0 END) as incorrect,
      SUM(CASE WHEN status = 'NEUTRE' THEN 1 ELSE 0 END) as neutral,
      MIN(created_at) as first_at,
      MAX(created_at) as last_at
    FROM forecasts
    WHERE symbol = ? AND timeframe = ?
  `);

  for (const symbol of assets) {
    for (const tfSpec of TIMEFRAMES) {
      const r = stmt.get(symbol, tfSpec.tf) as {
        total: number;
        evaluated: number | null;
        pending: number | null;
        correct: number | null;
        incorrect: number | null;
        neutral: number | null;
        first_at: number | null;
        last_at: number | null;
      };

      const evaluated = r.evaluated || 0;
      const correct = r.correct || 0;
      const incorrect = r.incorrect || 0;
      const directionalTotal = correct + incorrect;

      buckets.push({
        symbol,
        timeframe: tfSpec.tf,
        total: r.total || 0,
        evaluated,
        pending: r.pending || 0,
        correct,
        incorrect,
        neutral: r.neutral || 0,
        descriptiveRatePct: directionalTotal > 0 ? Math.round((correct / directionalTotal) * 1000) / 10 : null,
        sampleReliable: evaluated >= 10,
        firstObservedAt: r.first_at ?? null,
        lastObservedAt: r.last_at ?? null,
      });
    }
  }

  return buckets;
}

export function getMultiAssetJournalSummary(): JournalAssetSummary[] {
  const symbols = listActiveForecastSymbols();
  const summaries: JournalAssetSummary[] = [];

  const fcStmt = db.prepare(`
    SELECT COUNT(*) as total,
           SUM(CASE WHEN status != 'EN_ATTENTE' THEN 1 ELSE 0 END) as evaluated,
           SUM(CASE WHEN status = 'CORRECTE' THEN 1 ELSE 0 END) as correct,
           SUM(CASE WHEN status = 'INCORRECTE' THEN 1 ELSE 0 END) as incorrect,
           MAX(created_at) as last_fc
    FROM forecasts WHERE symbol = ?
  `);
  const ledgerStmt = db.prepare(`
    SELECT COUNT(*) as cnt,
           SUM(CASE WHEN profit > 0 THEN 1 ELSE 0 END) as wins,
           SUM(profit) as net_pnl,
           MAX(sell_time) as last_t
    FROM trade_ledger WHERE UPPER(symbol) = UPPER(?) OR UPPER(symbol) LIKE UPPER(?)
  `);
  const autoStmt = db.prepare(`
    SELECT COUNT(*) as cnt,
           SUM(CASE WHEN COALESCE(pnl, 0) > 0 THEN 1 ELSE 0 END) as wins,
           SUM(COALESCE(pnl, 0)) as net_pnl,
           MAX(opened_at) as last_t
    FROM auto_demo_trades WHERE UPPER(symbol) = UPPER(?)
  `);
  const chatStmt = db.prepare(`
    SELECT COUNT(*) as cnt, MAX(created_at) as last_c
    FROM public_chat_messages WHERE UPPER(symbol) = UPPER(?)
  `);

  for (const sym of symbols) {
    const fc = fcStmt.get(sym) as {
      total: number;
      evaluated: number | null;
      correct: number | null;
      incorrect: number | null;
      last_fc: number | null;
    };
    const likePattern = `%${sym}`;
    const leg = ledgerStmt.get(sym, likePattern) as {
      cnt: number;
      wins: number | null;
      net_pnl: number | null;
      last_t: number | null;
    };
    const aut = autoStmt.get(sym) as {
      cnt: number;
      wins: number | null;
      net_pnl: number | null;
      last_t: number | null;
    };
    const cht = chatStmt.get(sym) as {cnt: number; last_c: number | null};

    const evaluated = fc.evaluated || 0;
    const correct = fc.correct || 0;
    const incorrect = fc.incorrect || 0;
    const directional = correct + incorrect;
    const tradesCount = (leg.cnt || 0) + (aut.cnt || 0);
    const tradesWins = (leg.wins || 0) + (aut.wins || 0);
    const netPnlUsd = Number(((leg.net_pnl || 0) + (aut.net_pnl || 0)).toFixed(2));
    const signalsCount = cht.cnt || 0;

    const lastActivityAt = Math.max(
      (fc.last_fc || 0) * 1000,
      (leg.last_t || 0) * 1000,
      (aut.last_t || 0) * 1000,
      cht.last_c || 0
    );

    if (fc.total > 0 || tradesCount > 0 || signalsCount > 0 || sym in INSTRUMENTS) {
      summaries.push({
        symbol: sym,
        assetCategory: inferAssetCategory(sym),
        forecastsTotal: fc.total || 0,
        forecastsEvaluated: evaluated,
        forecastsCorrect: correct,
        forecastsRatePct: directional > 0 ? Math.round((correct / directional) * 1000) / 10 : null,
        tradesCount,
        tradesWins,
        netPnlUsd,
        signalsCount,
        lastActivityAt,
      });
    }
  }

  return summaries.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
}

export function listAnalysesHistory(symbol?: AssetSymbol, limit = 40): AISynthesis[] {
  let sql = `SELECT payload_json FROM analyses`;
  const params: unknown[] = [];
  if (symbol) {
    sql += ` WHERE symbol = ?`;
    params.push(symbol);
  }
  sql += ` ORDER BY created_at DESC LIMIT ?`;
  params.push(limit);

  const rows = db.prepare(sql).all(...params) as Array<{payload_json: string}>;
  return rows
    .map((r) => {
      try {
        return JSON.parse(r.payload_json) as AISynthesis;
      } catch {
        return null;
      }
    })
    .filter((x): x is AISynthesis => Boolean(x));
}

export function getPerformanceTrends(symbol?: AssetSymbol, timeframe?: Timeframe): PerformanceTrendPoint[] {
  let sql = `
    SELECT id, symbol, timeframe, evaluated_at, status, price_delta_pct
    FROM forecasts
    WHERE status != 'EN_ATTENTE' AND evaluated_at IS NOT NULL
  `;
  const params: unknown[] = [];
  if (symbol && symbol !== 'ALL') {
    sql += ` AND symbol = ?`;
    params.push(symbol);
  }
  if (timeframe) {
    sql += ` AND timeframe = ?`;
    params.push(timeframe);
  }
  sql += ` ORDER BY evaluated_at ASC LIMIT 160`;

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string;
    symbol: AssetSymbol;
    timeframe: Timeframe;
    evaluated_at: number;
    status: ForecastStatus;
    price_delta_pct: number | null;
  }>;

  let correct = 0;
  let incorrect = 0;
  let netScore = 0;

  return rows.map((r, idx) => {
    if (r.status === 'CORRECTE') {
      correct += 1;
      netScore += 1;
    } else if (r.status === 'INCORRECTE') {
      incorrect += 1;
      netScore -= 1;
    }
    const directional = correct + incorrect;
    const rollingWinRatePct = directional > 0 ? Math.round((correct / directional) * 1000) / 10 : 0;

    return {
      index: idx + 1,
      forecastId: r.id,
      symbol: r.symbol,
      timeframe: r.timeframe,
      evaluatedAt: Number(r.evaluated_at),
      status: r.status,
      priceDeltaPct: Number(r.price_delta_pct ?? 0),
      rollingWinRatePct,
      cumulativeNetScore: netScore,
    };
  });
}

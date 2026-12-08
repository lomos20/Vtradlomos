import crypto from 'crypto';
import {ASSET_LIST} from '../config.ts';
import {db, logServerError} from '../db/database.ts';
import {AssetSymbol, MarketAlert, QuantitativePacket, Timeframe} from '../../shared/types.ts';
import {buildQuantitativePacket} from './quantitative_engine.ts';

type AlertListener = (alert: MarketAlert) => void;
const listeners = new Set<AlertListener>();

export function onNewAlert(cb: AlertListener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function saveAlertIfNew(alert: MarketAlert): boolean {
  const existing = db.prepare('SELECT id FROM alerts WHERE trigger_key = ?').get(alert.triggerKey);
  if (existing) return false;

  db.prepare(
    `INSERT INTO alerts (
      id, symbol, timeframe, direction, concordance_score, observed_price,
      entry_price, stop_loss, take_profits_json, analysis_basis, confirmation,
      invalidation, data_quality, candle_time, created_at, status, trigger_key
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    alert.id,
    alert.symbol,
    alert.timeframe,
    alert.direction,
    alert.concordanceScore,
    alert.observedPrice,
    alert.entryPrice,
    alert.stopLoss,
    JSON.stringify(alert.takeProfits),
    alert.analysisBasis,
    alert.confirmation,
    alert.invalidation,
    alert.dataQuality,
    alert.candleTime,
    alert.createdAt,
    alert.status,
    alert.triggerKey
  );

  for (const cb of listeners) {
    try {
      cb(alert);
    } catch {
      // ignore listener errors
    }
  }
  return true;
}

export function evaluatePacketForAlerts(packet: QuantitativePacket): MarketAlert[] {
  if (packet.quality.isStale || !packet.lastClosedCandle) {
    return [];
  }

  const emitted: MarketAlert[] = [];
  const candleTime = packet.lastClosedCandle.time;
  const price = packet.lastClosedCandle.close;
  const now = Math.floor(Date.now() / 1000);

  // 1. Directional High-Concordance Confluence (threshold >= 70)
  const bull = packet.bullishScenario;
  const bear = packet.bearishScenario;
  const best = bull.concordanceScore >= bear.concordanceScore ? bull : bear;

  if (best.concordanceScore >= 65 && best.entryPrice !== null && best.stopLoss !== null) {
    const status: MarketAlert['status'] = best.concordanceScore >= 80 ? 'ACTIVE' : 'PENDING_CONFIRMATION';
    const triggerKey = `${packet.symbol}:${packet.timeframe}:CONFLUENCE:${best.direction}:${candleTime}`;
    const alert: MarketAlert = {
      id: `al_${crypto.randomUUID().slice(0, 12)}`,
      symbol: packet.symbol,
      timeframe: packet.timeframe,
      direction: best.direction,
      concordanceScore: best.concordanceScore,
      observedPrice: price,
      entryPrice: best.entryPrice,
      stopLoss: best.stopLoss,
      takeProfits: best.takeProfits,
      analysisBasis: `${best.rationale} | Convergence ${packet.concordantTimeframes.join(', ')}`,
      confirmation: best.confirmationConditions.join(' ; '),
      invalidation: best.invalidationConditions.join(' ; '),
      dataQuality: packet.quality.streamStatus,
      candleTime,
      createdAt: now,
      status,
      triggerKey,
    };
    if (saveAlertIfNew(alert)) emitted.push(alert);
  }

  // 2. Structural Pattern Alerts (Cassure, Retest, Retournement, Divergence)
  for (const pat of packet.structure.patterns) {
    const scenario = pat.direction === 'HAUSSIER' ? bull : bear;
    const triggerKey = `${packet.symbol}:${packet.timeframe}:PAT:${pat.type}:${pat.direction}:${pat.candleTime}`;
    const alert: MarketAlert = {
      id: `al_${crypto.randomUUID().slice(0, 12)}`,
      symbol: packet.symbol,
      timeframe: packet.timeframe,
      direction: pat.direction,
      concordanceScore: Math.max(60, scenario.concordanceScore),
      observedPrice: price,
      entryPrice: scenario.entryPrice,
      stopLoss: scenario.stopLoss,
      takeProfits: scenario.takeProfits,
      analysisBasis: `${pat.type} : ${pat.description}`,
      confirmation: scenario.confirmationConditions[0] || `Clôture ${packet.timeframe} confirmée`,
      invalidation: scenario.invalidationConditions[0] || 'Retour sous le niveau cassé',
      dataQuality: packet.quality.streamStatus,
      candleTime: pat.candleTime,
      createdAt: now,
      status: scenario.concordanceScore >= 75 ? 'ACTIVE' : 'PENDING_CONFIRMATION',
      triggerKey,
    };
    if (saveAlertIfNew(alert)) emitted.push(alert);
  }

  // 3. Extreme Volatility Alert
  if (packet.structure.volatilityRegime === 'EXTRÊME') {
    const triggerKey = `${packet.symbol}:${packet.timeframe}:VOLATILITY:${candleTime}`;
    const alert: MarketAlert = {
      id: `al_${crypto.randomUUID().slice(0, 12)}`,
      symbol: packet.symbol,
      timeframe: packet.timeframe,
      direction: 'VOLATILITÉ',
      concordanceScore: packet.globalConcordanceScore,
      observedPrice: price,
      entryPrice: null,
      stopLoss: null,
      takeProfits: [],
      analysisBasis: `Régime de volatilité EXTRÊME détecté (Bollinger BW ${packet.indicators.bollinger?.bandwidthPct.toFixed(2)}%, ATR ${packet.indicators.atr14?.toFixed(4)})`,
      confirmation: 'Attendre normalisation du spread et clôture hors zone extrême',
      invalidation: 'Contraction de la volatilité sous la moyenne 20 périodes',
      dataQuality: packet.quality.streamStatus,
      candleTime,
      createdAt: now,
      status: 'ACTIVE',
      triggerKey,
    };
    if (saveAlertIfNew(alert)) emitted.push(alert);
  }

  return emitted;
}

export async function scanAllMarketsForAlerts(): Promise<MarketAlert[]> {
  const monitoredTfs: Timeframe[] = ['M15', 'M45', 'H1'];
  const allEmitted: MarketAlert[] = [];

  for (const symbol of ASSET_LIST) {
    for (const tf of monitoredTfs) {
      try {
        const {packet} = await buildQuantitativePacket(symbol, tf, false);
        const created = evaluatePacketForAlerts(packet);
        allEmitted.push(...created);
      } catch (err) {
        logServerError('alert_engine', `Scan ${symbol} ${tf}: ${(err as Error).message}`);
      }
    }
  }
  return allEmitted;
}

export function listAlerts(status?: MarketAlert['status'], symbol?: AssetSymbol, limit = 80): MarketAlert[] {
  let sql = `SELECT * FROM alerts`;
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (status) {
    clauses.push('status = ?');
    params.push(status);
  }
  if (symbol) {
    clauses.push('symbol = ?');
    params.push(symbol);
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
    direction: r.direction as MarketAlert['direction'],
    concordanceScore: Number(r.concordance_score),
    observedPrice: Number(r.observed_price),
    entryPrice: r.entry_price != null ? Number(r.entry_price) : null,
    stopLoss: r.stop_loss != null ? Number(r.stop_loss) : null,
    takeProfits: JSON.parse(String(r.take_profits_json || '[]')),
    analysisBasis: String(r.analysis_basis),
    confirmation: String(r.confirmation),
    invalidation: String(r.invalidation),
    dataQuality: r.data_quality as MarketAlert['dataQuality'],
    candleTime: Number(r.candle_time),
    createdAt: Number(r.created_at),
    status: r.status as MarketAlert['status'],
    triggerKey: String(r.trigger_key),
  }));
}

export function updateAlertStatus(id: string, status: MarketAlert['status']): boolean {
  const res = db.prepare('UPDATE alerts SET status = ? WHERE id = ?').run(status, id);
  return res.changes > 0;
}

import crypto from 'crypto';
import {EventEmitter} from 'events';
import {db} from '../db/database.ts';
import type {
  ActivityTraceCategory,
  ActivityTraceRecord,
  ActivityTraceSeverity,
} from '../../shared/types.ts';

interface TraceRow {
  id: string;
  uid: string;
  actor_name: string;
  category: string;
  action: string;
  details: string;
  symbol: string;
  severity: string;
  metadata_json: string;
  created_at: number;
}

const VALID_CATEGORIES = new Set<ActivityTraceCategory>([
  'AUTH_SECURITY',
  'NAVIGATION',
  'TRADING',
  'SIGNAL',
  'CHAT',
  'ALARM',
  'ONBOARDING',
  'SYSTEM',
]);

const VALID_SEVERITIES = new Set<ActivityTraceSeverity>(['INFO', 'SUCCESS', 'WARNING', 'SECURITY']);

function mapRow(row: TraceRow): ActivityTraceRecord {
  let metadata: Record<string, unknown> | undefined;
  try {
    const parsed = JSON.parse(row.metadata_json || '{}') as Record<string, unknown>;
    if (parsed && Object.keys(parsed).length > 0) metadata = parsed;
  } catch {
    metadata = undefined;
  }

  return {
    id: row.id,
    uid: row.uid,
    actorName: row.actor_name,
    category: VALID_CATEGORIES.has(row.category as ActivityTraceCategory)
      ? (row.category as ActivityTraceCategory)
      : 'SYSTEM',
    action: row.action,
    details: row.details,
    symbol: row.symbol || undefined,
    severity: VALID_SEVERITIES.has(row.severity as ActivityTraceSeverity)
      ? (row.severity as ActivityTraceSeverity)
      : 'INFO',
    metadata,
    createdAt: row.created_at,
  };
}

class TraceLoggerService extends EventEmitter {
  public record(input: {
    id?: string;
    uid?: string;
    actorName?: string;
    category: ActivityTraceCategory;
    action: string;
    details: string;
    symbol?: string;
    severity?: ActivityTraceSeverity;
    metadata?: Record<string, unknown>;
    createdAt?: number;
  }): ActivityTraceRecord {
    const nowMs = typeof input.createdAt === 'number' && input.createdAt > 0 ? input.createdAt : Date.now();
    const id = (input.id || `tr_${nowMs}_${crypto.randomBytes(4).toString('hex')}`).slice(0, 128);
    const uid = (input.uid || 'system').slice(0, 128);
    const actorName = (input.actorName || (uid === 'system' ? 'Moteur LomsTrade AI' : 'Visiteur')).slice(0, 128);
    const category: ActivityTraceCategory = VALID_CATEGORIES.has(input.category) ? input.category : 'SYSTEM';
    const action = input.action.trim().slice(0, 128) || 'ACTION';
    const details = input.details.trim().slice(0, 1024) || action;
    const symbol = (input.symbol || '').trim().slice(0, 32);
    const severity: ActivityTraceSeverity =
      input.severity && VALID_SEVERITIES.has(input.severity) ? input.severity : 'INFO';
    const metadataJson = JSON.stringify(input.metadata || {}).slice(0, 2000);

    try {
      db.prepare(
        `INSERT OR IGNORE INTO activity_traces (
          id, uid, actor_name, category, action, details, symbol, severity, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, uid, actorName, category, action, details, symbol, severity, metadataJson, nowMs);
    } catch (err) {
      console.error('Trace insert failure:', (err as Error).message);
    }

    const record: ActivityTraceRecord = {
      id,
      uid,
      actorName,
      category,
      action,
      details,
      symbol: symbol || undefined,
      severity,
      metadata: input.metadata,
      createdAt: nowMs,
    };

    this.emit('trace', record);
    return record;
  }

  public listTraces(opts?: {
    uid?: string;
    category?: string;
    search?: string;
    limit?: number;
  }): ActivityTraceRecord[] {
    const maxRows = Math.max(1, Math.min(200, opts?.limit || 100));
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (opts?.uid) {
      conditions.push('(uid = ? OR uid = ?)');
      params.push(opts.uid, 'system');
    }
    if (opts?.category && opts.category !== 'ALL' && VALID_CATEGORIES.has(opts.category as ActivityTraceCategory)) {
      conditions.push('category = ?');
      params.push(opts.category);
    }
    if (opts?.search && opts.search.trim().length > 0) {
      const q = `%${opts.search.trim().toLowerCase()}%`;
      conditions.push('(LOWER(action) LIKE ? OR LOWER(details) LIKE ? OR LOWER(symbol) LIKE ? OR LOWER(actor_name) LIKE ?)');
      params.push(q, q, q, q);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(maxRows);

    const rows = db
      .prepare(`SELECT * FROM activity_traces ${whereClause} ORDER BY created_at DESC LIMIT ?`)
      .all(...params) as TraceRow[];

    return rows.map(mapRow);
  }

  public getSummaryStats(): {
    totalRecorded: number;
    byCategory: Record<string, number>;
    lastTraceAt: number | null;
  } {
    const totalRow = db.prepare('SELECT COUNT(*) as cnt, MAX(created_at) as lastTs FROM activity_traces').get() as {
      cnt: number;
      lastTs: number | null;
    };
    const catRows = db.prepare('SELECT category, COUNT(*) as cnt FROM activity_traces GROUP BY category').all() as Array<{
      category: string;
      cnt: number;
    }>;
    const byCategory: Record<string, number> = {};
    for (const r of catRows) {
      byCategory[r.category] = r.cnt;
    }
    return {
      totalRecorded: totalRow?.cnt || 0,
      byCategory,
      lastTraceAt: totalRow?.lastTs || null,
    };
  }
}

export const traceLogger = new TraceLoggerService();

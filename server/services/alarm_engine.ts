import crypto from 'crypto';
import {db} from '../db/database.ts';
import {AlarmCondition, AssetSymbol, PriceAlarm} from '../../shared/types.ts';

type AlarmListener = (alarm: PriceAlarm) => void;
const alarmListeners = new Set<AlarmListener>();

export function onAlarmTriggered(cb: AlarmListener): () => void {
  alarmListeners.add(cb);
  return () => alarmListeners.delete(cb);
}

function mapRow(r: Record<string, unknown>): PriceAlarm {
  return {
    id: String(r.id),
    symbol: r.symbol as AssetSymbol,
    condition: r.condition as AlarmCondition,
    targetValue: Number(r.target_value),
    note: String(r.note || ''),
    enabled: Number(r.enabled) === 1,
    triggeredAt: r.triggered_at != null ? Number(r.triggered_at) : null,
    triggeredValue: r.triggered_value != null ? Number(r.triggered_value) : null,
    acknowledged: Number(r.acknowledged) === 1,
    createdAt: Number(r.created_at),
  };
}

export function listAlarms(symbol?: AssetSymbol): PriceAlarm[] {
  const sql = symbol
    ? 'SELECT * FROM alarms WHERE symbol = ? ORDER BY created_at DESC'
    : 'SELECT * FROM alarms ORDER BY created_at DESC';
  const rows = (symbol ? db.prepare(sql).all(symbol) : db.prepare(sql).all()) as Array<Record<string, unknown>>;
  return rows.map(mapRow);
}

export function createAlarm(
  symbol: AssetSymbol,
  condition: AlarmCondition,
  targetValue: number,
  note = ''
): PriceAlarm {
  const now = Math.floor(Date.now() / 1000);
  const id = `alm_${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO alarms (id, symbol, condition, target_value, note, enabled, acknowledged, created_at)
     VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
  ).run(id, symbol, condition, targetValue, note.slice(0, 140), now);

  const row = db.prepare('SELECT * FROM alarms WHERE id = ?').get(id) as Record<string, unknown>;
  return mapRow(row);
}

export function toggleAlarm(id: string, enabled: boolean): boolean {
  const res = db
    .prepare(
      `UPDATE alarms
       SET enabled = ?, triggered_at = CASE WHEN ? = 1 THEN NULL ELSE triggered_at END,
           triggered_value = CASE WHEN ? = 1 THEN NULL ELSE triggered_value END,
           acknowledged = CASE WHEN ? = 1 THEN 0 ELSE acknowledged END
       WHERE id = ?`
    )
    .run(enabled ? 1 : 0, enabled ? 1 : 0, enabled ? 1 : 0, enabled ? 1 : 0, id);
  return res.changes > 0;
}

export function acknowledgeAlarm(id: string): boolean {
  const res = db
    .prepare('UPDATE alarms SET acknowledged = 1, enabled = 0 WHERE id = ?')
    .run(id);
  return res.changes > 0;
}

export function deleteAlarm(id: string): boolean {
  const res = db.prepare('DELETE FROM alarms WHERE id = ?').run(id);
  return res.changes > 0;
}

export function evaluateAlarms(
  symbol: AssetSymbol,
  currentPrice: number | null,
  concordanceScore?: number
): PriceAlarm[] {
  const activeRows = db
    .prepare('SELECT * FROM alarms WHERE symbol = ? AND enabled = 1 AND triggered_at IS NULL')
    .all(symbol) as Array<Record<string, unknown>>;

  if (activeRows.length === 0) return [];

  const now = Math.floor(Date.now() / 1000);
  const triggered: PriceAlarm[] = [];

  for (const r of activeRows) {
    const alarm = mapRow(r);
    let hit = false;
    let obsVal = currentPrice ?? 0;

    if (alarm.condition === 'PRICE_ABOVE' && currentPrice !== null && currentPrice >= alarm.targetValue) {
      hit = true;
      obsVal = currentPrice;
    } else if (alarm.condition === 'PRICE_BELOW' && currentPrice !== null && currentPrice <= alarm.targetValue) {
      hit = true;
      obsVal = currentPrice;
    } else if (
      alarm.condition === 'CONCORDANCE_ABOVE' &&
      typeof concordanceScore === 'number' &&
      concordanceScore >= alarm.targetValue
    ) {
      hit = true;
      obsVal = concordanceScore;
    }

    if (hit) {
      db.prepare(
        'UPDATE alarms SET triggered_at = ?, triggered_value = ?, acknowledged = 0 WHERE id = ?'
      ).run(now, obsVal, alarm.id);

      const updated: PriceAlarm = {
        ...alarm,
        triggeredAt: now,
        triggeredValue: obsVal,
        acknowledged: false,
      };
      triggered.push(updated);
      for (const cb of alarmListeners) {
        try {
          cb(updated);
        } catch {
          // ignore
        }
      }
    }
  }

  return triggered;
}

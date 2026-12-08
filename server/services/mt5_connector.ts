import {db} from '../db/database.ts';
import {AssetSymbol, Candle, MT5ComparisonResult, Timeframe} from '../../shared/types.ts';

let lastMt5HeartbeatAt: number | null = null;

export interface MT5CandleInput {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  brokerTimezone: string;
  isClosed: boolean;
}

export function ingestMT5Candles(candles: MT5CandleInput[]): number {
  const now = Math.floor(Date.now() / 1000);
  lastMt5HeartbeatAt = now;

  const stmt = db.prepare(`
    INSERT INTO mt5_candles (symbol, timeframe, time, open, high, low, close, volume, broker_timezone, is_closed, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol, timeframe, time) DO UPDATE SET
      open = excluded.open,
      high = excluded.high,
      low = excluded.low,
      close = excluded.close,
      volume = excluded.volume,
      broker_timezone = excluded.broker_timezone,
      is_closed = excluded.is_closed,
      received_at = excluded.received_at
  `);

  const tx = db.transaction((rows: MT5CandleInput[]) => {
    for (const c of rows) {
      stmt.run(
        c.symbol,
        c.timeframe,
        Math.floor(c.time),
        c.open,
        c.high,
        c.low,
        c.close,
        c.volume ?? 0,
        c.brokerTimezone || 'UTC',
        c.isClosed ? 1 : 0,
        now
      );
    }
  });
  tx(candles);
  return candles.length;
}

export function compareWithMT5(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  primaryCandle: Candle | null
): MT5ComparisonResult {
  const now = Math.floor(Date.now() / 1000);
  const row = db
    .prepare(
      `SELECT time, open, high, low, close, volume, broker_timezone, is_closed, received_at
       FROM mt5_candles
       WHERE symbol = ? AND timeframe = ?
       ORDER BY time DESC
       LIMIT 1`
    )
    .get(symbol, timeframe) as
    | {
        time: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
        broker_timezone: string;
        is_closed: number;
        received_at: number;
      }
    | undefined;

  const heartbeat = row ? Math.max(row.received_at, lastMt5HeartbeatAt ?? 0) : lastMt5HeartbeatAt;
  const connected = heartbeat !== null && now - heartbeat <= 300;

  if (!connected || !row) {
    return {
      connected: false,
      statusLabel: 'MT5 non connecté',
      symbol,
      timeframe,
      lastHeartbeatAt: heartbeat,
      derivCandle: primaryCandle,
      mt5Candle: null,
      priceSpread: null,
      timeDeltaSeconds: null,
      closeStateMatch: null,
      notes: [
        'MT5 non connecté. Lancez le connecteur Python Windows facultatif (mt5_connector/mt5_bridge.py) pour comparer OHLC, fuseau et spread.',
        "L'application reste pleinement opérationnelle avec le flux principal.",
      ],
    };
  }

  const mt5Candle = {
    time: row.time,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    volume: row.volume,
    brokerTimezone: row.broker_timezone,
    isClosed: row.is_closed === 1,
  };

  const priceSpread = primaryCandle ? Number((primaryCandle.close - mt5Candle.close).toFixed(5)) : null;
  const timeDeltaSeconds = primaryCandle ? primaryCandle.time - mt5Candle.time : null;
  const closeStateMatch = primaryCandle ? primaryCandle.isClosed === mt5Candle.isClosed : null;

  const notes: string[] = [];
  if (timeDeltaSeconds !== null && timeDeltaSeconds !== 0) {
    notes.push(
      `Décalage horaire détecté entre le flux principal et MT5 (${row.broker_timezone}) : ${timeDeltaSeconds}s.`
    );
  }
  if (priceSpread !== null) {
    notes.push(`Écart de prix (Flux principal - MT5) : ${priceSpread}.`);
  }

  return {
    connected: true,
    statusLabel: 'MT5 connecté',
    symbol,
    timeframe,
    lastHeartbeatAt: heartbeat,
    derivCandle: primaryCandle,
    mt5Candle,
    priceSpread,
    timeDeltaSeconds,
    closeStateMatch,
    notes,
  };
}

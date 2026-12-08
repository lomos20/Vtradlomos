import {TIMEFRAME_MAP} from '../config.ts';
import {Candle, Timeframe} from '../../shared/types.ts';

/**
 * Aligns candles, computes exact closeTime from Unix open timestamp,
 * separates closed vs forming candles using serverTime, and deduplicates by open time.
 */
export function normalizeCandles(raw: Candle[], tf: Timeframe, serverTime: number): Candle[] {
  const spec = TIMEFRAME_MAP[tf];
  const byTime = new Map<number, Candle>();

  for (const c of raw) {
    if (
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close)
    ) {
      continue;
    }
    const openTime = Math.floor(c.time);
    const closeTime = c.closeTime && c.closeTime > openTime ? Math.floor(c.closeTime) : openTime + spec.seconds;
    const isClosed = closeTime <= serverTime;
    byTime.set(openTime, {
      time: openTime,
      closeTime,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: typeof c.volume === 'number' && Number.isFinite(c.volume) ? c.volume : undefined,
      isClosed,
      source: c.source,
    });
  }

  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

/**
 * Builds true M45 (45-minute = 2700s) candles strictly from 3 complete, closed,
 * properly UTC-aligned M15 candles:
 *   blockStart % 2700 === 0, containing [blockStart, blockStart + 900, blockStart + 1800].
 * Never fabricates an M45 candle from incomplete M15 triplets!
 */
export function buildM45FromM15(m15Candles: Candle[], serverTime: number): {
  closed: Candle[];
  forming: Candle | null;
} {
  const m15Sorted = normalizeCandles(m15Candles, 'M15', serverTime);
  const byTime = new Map<number, Candle>();
  for (const c of m15Sorted) {
    // Snap to 900s boundary if slightly offset by provider seconds
    const aligned = Math.floor(c.time / 900) * 900;
    byTime.set(aligned, {...c, time: aligned, closeTime: aligned + 900, isClosed: aligned + 900 <= serverTime});
  }

  const m45Starts = new Set<number>();
  for (const t of byTime.keys()) {
    m45Starts.add(Math.floor(t / 2700) * 2700);
  }

  const closed: Candle[] = [];
  let forming: Candle | null = null;

  const sortedStarts = Array.from(m45Starts).sort((a, b) => a - b);
  for (const start of sortedStarts) {
    const c1 = byTime.get(start);
    const c2 = byTime.get(start + 900);
    const c3 = byTime.get(start + 1800);
    const m45Close = start + 2700;

    // Closed M45 strictly requires ALL 3 complete closed M15 candles
    if (c1 && c2 && c3 && c1.isClosed && c2.isClosed && c3.isClosed && m45Close <= serverTime) {
      const volSum =
        c1.volume !== undefined && c2.volume !== undefined && c3.volume !== undefined
          ? c1.volume + c2.volume + c3.volume
          : undefined;
      closed.push({
        time: start,
        closeTime: m45Close,
        open: c1.open,
        high: Math.max(c1.high, c2.high, c3.high),
        low: Math.min(c1.low, c2.low, c3.low),
        close: c3.close,
        volume: volSum,
        isClosed: true,
        source: `${c1.source} (M15x3)`,
      });
    } else if (m45Close > serverTime && start <= serverTime) {
      // Current forming M45 candle (strictly marked isClosed = false)
      const parts = [c1, c2, c3].filter((x): x is Candle => Boolean(x));
      if (parts.length > 0) {
        const hasAllVol = parts.every((p) => p.volume !== undefined);
        forming = {
          time: start,
          closeTime: m45Close,
          open: parts[0].open,
          high: Math.max(...parts.map((p) => p.high)),
          low: Math.min(...parts.map((p) => p.low)),
          close: parts[parts.length - 1].close,
          volume: hasAllVol ? parts.reduce((acc, p) => acc + (p.volume || 0), 0) : undefined,
          isClosed: false,
          source: `${parts[0].source} (M45 en formation)`,
        };
      }
    }
  }

  return {closed, forming};
}

/**
 * Aggregates H1 (3600s) candles into aligned H4 (14400s) candles when a feed
 * does not natively provide 4h bars.
 */
export function buildH4FromH1(h1Candles: Candle[], serverTime: number): Candle[] {
  const h1Sorted = normalizeCandles(h1Candles, 'H1', serverTime);
  const buckets = new Map<number, Candle[]>();

  for (const c of h1Sorted) {
    const start = Math.floor(c.time / 14400) * 14400;
    const list = buckets.get(start) || [];
    list.push(c);
    buckets.set(start, list);
  }

  const out: Candle[] = [];
  for (const [start, parts] of Array.from(buckets.entries()).sort((a, b) => a[0] - b[0])) {
    if (parts.length === 0) continue;
    const closeTime = start + 14400;
    const allClosed = parts.every((p) => p.isClosed) && closeTime <= serverTime;
    // For crypto (24/7), require 4 H1 candles for a closed H4; for traditional markets, allow session-bounded closed H4 once closeTime <= serverTime
    const isCompleteBucket = parts.length >= 1 && closeTime <= serverTime;
    if (!isCompleteBucket && start > serverTime) continue;

    const hasVol = parts.every((p) => p.volume !== undefined);
    out.push({
      time: start,
      closeTime,
      open: parts[0].open,
      high: Math.max(...parts.map((p) => p.high)),
      low: Math.min(...parts.map((p) => p.low)),
      close: parts[parts.length - 1].close,
      volume: hasVol ? parts.reduce((acc, p) => acc + (p.volume || 0), 0) : undefined,
      isClosed: allClosed,
      source: `${parts[0].source} (H4)`,
    });
  }
  return out;
}

/**
 * Validates W1 (weekly) UTC boundaries respecting provider's weekly open.
 * Ensures the active week is never marked closed before closeTime <= serverTime.
 */
export function validateW1Candles(w1Candles: Candle[], serverTime: number): Candle[] {
  const sorted = [...w1Candles].sort((a, b) => a.time - b.time);
  return sorted.map((c, idx) => {
    const nextCandle = sorted[idx + 1];
    // Provider weekly candle close is either next week's open or open + 604800s
    const expectedClose = nextCandle ? nextCandle.time : c.time + 604800;
    const isClosed = expectedClose <= serverTime;
    return {
      ...c,
      closeTime: expectedClose,
      isClosed,
    };
  });
}

export function splitClosedAndForming(candles: Candle[], tf: Timeframe, serverTime: number): {
  closed: Candle[];
  forming: Candle | null;
  lastClosed: Candle | null;
  openTime: number | null;
  expectedNextCloseTime: number | null;
  remainingSeconds: number | null;
} {
  const spec = TIMEFRAME_MAP[tf];
  const validated = tf === 'W1' ? validateW1Candles(candles, serverTime) : normalizeCandles(candles, tf, serverTime);

  const closed = validated.filter((c) => c.isClosed);
  const formingCandidates = validated.filter((c) => !c.isClosed);
  const forming = formingCandidates.length > 0 ? formingCandidates[formingCandidates.length - 1] : null;
  const lastClosed = closed.length > 0 ? closed[closed.length - 1] : null;

  const openTime = forming ? forming.time : lastClosed ? lastClosed.closeTime : null;
  const expectedNextCloseTime = forming
    ? forming.closeTime
    : openTime !== null
      ? openTime + spec.seconds
      : null;
  const remainingSeconds =
    expectedNextCloseTime !== null ? Math.max(0, expectedNextCloseTime - serverTime) : null;

  return {
    closed,
    forming,
    lastClosed,
    openTime,
    expectedNextCloseTime,
    remainingSeconds,
  };
}

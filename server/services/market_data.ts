import {APP_CONFIG, INSTRUMENTS, isCoreInstrument, TIMEFRAME_MAP} from '../config.ts';
import {db, logServerError} from '../db/database.ts';
import {AssetSymbol, Candle, DataQualityReport, LiveTick, StreamStatus, Timeframe} from '../../shared/types.ts';
import {buildH4FromH1, buildM45FromM15, splitClosedAndForming} from './candle_manager.ts';
import {derivConnector} from './deriv_connector.ts';
import {fetchTradingViewCandles, liveMarketStreamer} from './tradingview_feed.ts';

// Ensure zero legacy Yahoo Finance cached candles remain in SQLite
try {
  db.prepare("DELETE FROM candles WHERE source LIKE '%Yahoo%'").run();
} catch {
  // Ignore if table not ready
}

export function evaluateDataQuality(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  candles: Candle[],
  streamStatus: StreamStatus,
  primarySource: string,
  derivStatus: StreamStatus,
  serverTime: number
): DataQualityReport {
  const {closed, forming, lastClosed, openTime, expectedNextCloseTime, remainingSeconds} =
    splitClosedAndForming(candles, timeframe, serverTime);

  const spec = TIMEFRAME_MAP[timeframe];
  const staleLimit = APP_CONFIG.staleThresholdsSeconds[timeframe];
  const latestTimestamp = forming ? forming.time : lastClosed ? lastClosed.closeTime : null;
  const ageSeconds = latestTimestamp !== null ? Math.max(0, serverTime - latestTimestamp) : Infinity;

  let isStale = false;
  let staleReason: string | undefined;
  const warnings: string[] = [];

  if (candles.length === 0) {
    isStale = true;
    staleReason = 'Aucune bougie disponible pour cette unité de temps.';
  } else if (streamStatus === 'DISCONNECTED' || streamStatus === 'ERROR') {
    isStale = true;
    staleReason = 'Flux temps réel indisponible — dernières données en cache conservées.';
  } else if (ageSeconds > staleLimit && timeframe !== 'D1' && timeframe !== 'W1') {
    isStale = true;
    staleReason = `Dernière donnée âgée de ${Math.round(ageSeconds / 60)} min (seuil ${Math.round(staleLimit / 60)} min).`;
  }

  let gapCount = 0;
  const isCryptoOr247 =
    (symbol in INSTRUMENTS ? INSTRUMENTS[symbol as keyof typeof INSTRUMENTS].category === 'CRYPTO' : false) ||
    /^(cry|R_|1HZ|JD|BOOM|CRASH)/i.test(symbol);
  for (let i = 1; i < closed.length; i++) {
    const diff = closed[i].time - closed[i - 1].time;
    const maxNormalDiff = isCryptoOr247 ? spec.seconds * 1.5 : spec.seconds * 72;
    if (diff > maxNormalDiff) {
      gapCount += 1;
    }
  }

  if (closed.length < 30) {
    warnings.push(`Échantillon limité (${closed.length} bougies clôturées). Certains indicateurs longs seront indisponibles.`);
  }
  if (closed.length < 200) {
    warnings.push(`EMA 200 indisponible (${closed.length}/200 bougies clôturées).`);
  }
  if (derivStatus !== 'CONNECTED') {
    warnings.push(`Source active : ${primarySource}.`);
  }
  if (gapCount > 0) {
    warnings.push(`${gapCount} discontinuité(s) temporelle(s) détectée(s) dans l'historique.`);
  }

  return {
    symbol,
    timeframe,
    streamStatus: isStale && streamStatus === 'CONNECTED' ? 'DELAYED' : streamStatus,
    primarySource,
    derivStatus,
    isStale,
    staleReason,
    closedCandleCount: closed.length,
    hasFormingCandle: Boolean(forming),
    lastClosedTime: lastClosed ? lastClosed.time : null,
    formingOpenTime: openTime,
    expectedNextCloseTime,
    serverTime,
    remainingSeconds,
    gapCount,
    warnings,
  };
}

export function saveCandlesToDb(symbol: AssetSymbol, timeframe: Timeframe, candles: Candle[]): void {
  if (candles.length === 0) return;
  const now = Math.floor(Date.now() / 1000);
  const stmt = db.prepare(`
    INSERT INTO candles (symbol, timeframe, time, close_time, open, high, low, close, volume, is_closed, source, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol, timeframe, time) DO UPDATE SET
      close_time = excluded.close_time,
      open = excluded.open,
      high = excluded.high,
      low = excluded.low,
      close = excluded.close,
      volume = COALESCE(excluded.volume, candles.volume),
      is_closed = excluded.is_closed,
      source = excluded.source,
      updated_at = excluded.updated_at
  `);

  const tx = db.transaction((items: Candle[]) => {
    for (const c of items) {
      stmt.run(
        symbol,
        timeframe,
        c.time,
        c.closeTime,
        c.open,
        c.high,
        c.low,
        c.close,
        c.volume ?? null,
        c.isClosed ? 1 : 0,
        c.source,
        now
      );
    }
  });
  tx(candles);
}

export function loadCandlesFromDb(symbol: AssetSymbol, timeframe: Timeframe, limit = 300): Candle[] {
  const rows = db
    .prepare(
      `SELECT time, close_time, open, high, low, close, volume, is_closed, source
       FROM candles
       WHERE symbol = ? AND timeframe = ?
       ORDER BY time DESC
       LIMIT ?`
    )
    .all(symbol, timeframe, limit) as Array<{
    time: number;
    close_time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
    is_closed: number;
    source: string;
  }>;

  return rows
    .reverse()
    .map((r) => ({
      time: r.time,
      closeTime: r.close_time,
      open: r.open,
      high: r.high,
      low: r.low,
      close: r.close,
      volume: r.volume ?? undefined,
      isClosed: r.is_closed === 1,
      source: r.source,
    }));
}

async function fetchBinanceCandles(binanceSymbol: string, tf: Timeframe, limit = 260): Promise<Candle[]> {
  const intervalMap: Record<Timeframe, string> = {
    M1: '1m',
    M5: '5m',
    M15: '15m',
    M45: '15m', // Caller constructs M45 from 3 closed M15 candles
    H1: '1h',
    H4: '4h',
    D1: '1d',
    W1: '1w',
  };
  const interval = intervalMap[tf];
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSymbol)}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, {signal: AbortSignal.timeout(5000)});
  if (!res.ok) {
    throw new Error(`Binance HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<[number, string, string, string, string, string, number]>;
  const now = Math.floor(Date.now() / 1000);
  const spec = TIMEFRAME_MAP[tf === 'M45' ? 'M15' : tf];

  return rows.map((r) => {
    const openSec = Math.floor(r[0] / 1000);
    const closeSec = openSec + spec.seconds;
    return {
      time: openSec,
      closeTime: closeSec,
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      isClosed: closeSec <= now,
      source: `Binance Spot (${binanceSymbol})`,
    };
  });
}

async function fetchKrakenCandles(krakenPair: string, tf: Timeframe): Promise<Candle[]> {
  const intervalMap: Record<Timeframe, number> = {
    M1: 1,
    M5: 5,
    M15: 15,
    M45: 15,
    H1: 60,
    H4: 240,
    D1: 1440,
    W1: 10080,
  };
  const interval = intervalMap[tf];
  const url = `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(krakenPair)}&interval=${interval}`;
  const res = await fetch(url, {signal: AbortSignal.timeout(5000)});
  if (!res.ok) {
    throw new Error(`Kraken HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    error?: string[];
    result?: Record<string, Array<[number, string, string, string, string, string, string, number]>>;
  };
  if (json.error && json.error.length > 0) {
    throw new Error(`Kraken API: ${json.error.join(', ')}`);
  }
  const rows = json.result?.[krakenPair];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Kraken empty OHLC payload');
  }

  const now = Math.floor(Date.now() / 1000);
  const baseTf: Timeframe = tf === 'M45' ? 'M15' : tf;
  const spec = TIMEFRAME_MAP[baseTf];

  return rows.slice(-260).map((r) => {
    const openSec = Math.floor(Number(r[0]));
    const closeSec = openSec + spec.seconds;
    return {
      time: openSec,
      closeTime: closeSec,
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[6]),
      isClosed: closeSec <= now,
      source: `Kraken Spot FX (${krakenPair})`,
    };
  });
}

/**
 * Applies a fresh live tick onto a candle series so the forming candle reflects
 * the live price down to the current second (and cleanly starts a new forming bucket
 * if the previous forming candle's closeTime has passed).
 */
function applyTickToCandles(candles: Candle[], timeframe: Timeframe, tick: LiveTick | null): Candle[] {
  if (!tick || candles.length === 0) return candles;
  const ageSec = Math.floor(Date.now() / 1000) - tick.timestamp;
  if (ageSec > 20) return candles;

  const spec = TIMEFRAME_MAP[timeframe];
  const out = [...candles];
  const last = out[out.length - 1];

  // If tick falls inside the active last candle window, update its forming OHLC
  if (tick.timestamp >= last.time && tick.timestamp < last.closeTime) {
    out[out.length - 1] = {
      ...last,
      high: Math.max(last.high, tick.price),
      low: Math.min(last.low, tick.price),
      close: tick.price,
      isClosed: false,
    };
    return out;
  }

  // If a new bucket has started since the last candle closed, mark previous closed and open new forming candle
  if (tick.timestamp >= last.closeTime && timeframe !== 'W1' && timeframe !== 'D1') {
    out[out.length - 1] = {...last, isClosed: true};
    const bucketStart = Math.floor(tick.timestamp / spec.seconds) * spec.seconds;
    if (bucketStart > last.time) {
      out.push({
        time: bucketStart,
        closeTime: bucketStart + spec.seconds,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        isClosed: false,
        source: tick.source,
      });
      return out.slice(-300);
    }
  }

  return out;
}

interface CacheEntry {
  candles: Candle[];
  streamStatus: StreamStatus;
  primarySource: string;
  fetchedAt: number;
}

class MarketDataManager {
  private memCache = new Map<string, CacheEntry>();
  private inFlight = new Map<string, Promise<CacheEntry>>();
  private clientRelayCandles = new Map<string, {candles: Candle[]; updatedAt: number}>();

  public ingestClientDerivCandles(symbol: AssetSymbol, timeframe: Timeframe, candles: Candle[]): void {
    if (!/^[A-Za-z0-9_.-]{2,32}$/.test(symbol) || !TIMEFRAME_MAP[timeframe] || candles.length === 0) return;
    const key = `${symbol}:${timeframe}`;
    const now = Math.floor(Date.now() / 1000);
    const existing = this.clientRelayCandles.get(key)?.candles || [];
    const byTime = new Map<number, Candle>();

    for (const c of existing) byTime.set(c.time, c);
    for (const c of candles) {
      byTime.set(c.time, {
        ...c,
        source: 'Deriv Public WS (Client)',
      });
    }

    const merged = Array.from(byTime.values())
      .sort((a, b) => a.time - b.time)
      .slice(-300);

    this.clientRelayCandles.set(key, {candles: merged, updatedAt: now});
    saveCandlesToDb(symbol, timeframe, merged);
  }

  public ingestLiveTick(tick: LiveTick): void {
    for (const tf of Object.keys(TIMEFRAME_MAP) as Timeframe[]) {
      const key = `${tick.symbol}:${tf}`;
      const cached = this.memCache.get(key);
      if (cached && cached.candles.length > 0) {
        const updated = applyTickToCandles(cached.candles, tf, tick);
        this.memCache.set(key, {
          ...cached,
          candles: updated,
        });
      }
      const relay = this.clientRelayCandles.get(key);
      if (relay && relay.candles.length > 0) {
        relay.candles = applyTickToCandles(relay.candles, tf, tick);
      }
    }
  }

  public async getCandles(
    symbol: AssetSymbol,
    timeframe: Timeframe,
    forceRefresh = false
  ): Promise<{
    candles: Candle[];
    quality: DataQualityReport;
  }> {
    const key = `${symbol}:${timeframe}`;
    const ttlSeconds = timeframe === 'M1' ? 6 : timeframe === 'M5' ? 12 : timeframe === 'M15' || timeframe === 'M45' ? 18 : 45;
    const now = Math.floor(Date.now() / 1000);
    const liveTick = liveMarketStreamer.getLatestTick(symbol);

    // 1. Fresh client-relayed Deriv WS candles (< 90s old)
    const relay = this.clientRelayCandles.get(key);
    if (!forceRefresh && relay && now - relay.updatedAt <= 90) {
      const candles = applyTickToCandles(relay.candles, timeframe, liveTick);
      const quality = evaluateDataQuality(
        symbol,
        timeframe,
        candles,
        'CONNECTED',
        'Deriv Public WS (Client)',
        'CONNECTED',
        now
      );
      return {candles, quality};
    }

    // 2. Check fresh memory cache unless the forming candle just crossed its closeTime
    const cached = this.memCache.get(key);
    const lastCached = cached?.candles[cached.candles.length - 1];
    const barJustClosed = Boolean(lastCached && !lastCached.isClosed && lastCached.closeTime <= now);

    if (!forceRefresh && cached && !barJustClosed && now - cached.fetchedAt < ttlSeconds) {
      const candles = applyTickToCandles(cached.candles, timeframe, liveTick);
      const derivState = derivConnector.getStatus();
      const quality = evaluateDataQuality(
        symbol,
        timeframe,
        candles,
        cached.streamStatus,
        cached.primarySource,
        derivState.status,
        now
      );
      return {candles, quality};
    }

    if (this.inFlight.has(key)) {
      const entry = await this.inFlight.get(key)!;
      const candles = applyTickToCandles(entry.candles, timeframe, liveTick);
      const derivState = derivConnector.getStatus();
      return {
        candles,
        quality: evaluateDataQuality(
          symbol,
          timeframe,
          candles,
          entry.streamStatus,
          entry.primarySource,
          derivState.status,
          now
        ),
      };
    }

    const job = this.refreshCandles(symbol, timeframe).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, job);
    const entry = await job;
    const candles = applyTickToCandles(entry.candles, timeframe, liveMarketStreamer.getLatestTick(symbol));
    const derivState = derivConnector.getStatus();

    return {
      candles,
      quality: evaluateDataQuality(
        symbol,
        timeframe,
        candles,
        entry.streamStatus,
        entry.primarySource,
        derivState.status,
        now
      ),
    };
  }

  private async refreshCandles(symbol: AssetSymbol, timeframe: Timeframe): Promise<CacheEntry> {
    const key = `${symbol}:${timeframe}`;
    const now = Math.floor(Date.now() / 1000);

    // Strict rule: M45 MUST be built from 3 complete closed M15 candles
    if (timeframe === 'M45') {
      const m15 = await this.getCandles(symbol, 'M15');
      const {closed, forming} = buildM45FromM15(m15.candles, m15.quality.serverTime);
      const combined = forming ? [...closed, forming] : closed;
      saveCandlesToDb(symbol, 'M45', combined);
      const entry: CacheEntry = {
        candles: combined,
        streamStatus: m15.quality.streamStatus,
        primarySource: `${m15.quality.primarySource} → M45 (M15×3)`,
        fetchedAt: now,
      };
      this.memCache.set(key, entry);
      return entry;
    }

    if (!isCoreInstrument(symbol)) {
      const dbCandles = loadCandlesFromDb(symbol, timeframe, 260);
      return {
        candles: dbCandles,
        streamStatus: dbCandles.length > 0 ? 'DELAYED' : 'DISCONNECTED',
        primarySource: dbCandles.length > 0 ? 'Deriv WS (Cache SQLite)' : 'Client Deriv WS',
        fetchedAt: now,
      };
    }
    const inst = symbol in INSTRUMENTS ? INSTRUMENTS[symbol as keyof typeof INSTRUMENTS] : INSTRUMENTS.XAUUSD;
    const spec = TIMEFRAME_MAP[timeframe];

    // 1. Official Deriv Public WebSocket (when reachable from server)
    if (spec.derivGranularity !== null) {
      try {
        const derivCandles = await derivConnector.fetchCandles(inst.derivSymbol, spec.derivGranularity, 260);
        if (derivCandles.length > 0) {
          saveCandlesToDb(symbol, timeframe, derivCandles);
          const entry: CacheEntry = {
            candles: derivCandles,
            streamStatus: 'CONNECTED',
            primarySource: 'Deriv Public WS',
            fetchedAt: now,
          };
          this.memCache.set(key, entry);
          return entry;
        }
      } catch {
        // Proceed to TradingView Live Spot feed
      }
    }

    // 2. Direct Binance Spot Feed for BTCUSD (fast parallel REST + Binance BookTicker WS ticks)
    if (symbol === 'BTCUSD' && inst.binanceSymbol) {
      try {
        const binanceCandles = await fetchBinanceCandles(inst.binanceSymbol, timeframe, 260);
        if (binanceCandles.length > 0) {
          saveCandlesToDb(symbol, timeframe, binanceCandles);
          const entry: CacheEntry = {
            candles: binanceCandles,
            streamStatus: 'CONNECTED',
            primarySource: `Binance Spot (${inst.binanceSymbol})`,
            fetchedAt: now,
          };
          this.memCache.set(key, entry);
          return entry;
        }
      } catch (err) {
        logServerError('market_data', `Binance ${symbol} ${timeframe}: ${(err as Error).message}`);
      }
    }

    // 3. TradingView Live Spot WebSocket (OANDA:XAUUSD, OANDA:EURUSD, or BTCUSDT backup)
    try {
      const tvCandles = await fetchTradingViewCandles(inst.tradingViewSymbol, timeframe, 260);
      if (tvCandles.length > 0) {
        saveCandlesToDb(symbol, timeframe, tvCandles);
        const entry: CacheEntry = {
          candles: tvCandles,
          streamStatus: 'CONNECTED',
          primarySource: `TradingView Live (${inst.tradingViewSymbol})`,
          fetchedAt: now,
        };
        this.memCache.set(key, entry);
        return entry;
      }
    } catch (err) {
      logServerError('market_data', `TradingView ${symbol} ${timeframe}: ${(err as Error).message}`);
    }

    // 4. Verified Kraken Spot FX Backup for EURUSD
    if (symbol === 'EURUSD' && inst.krakenPair) {
      try {
        const krakenCandles = await fetchKrakenCandles(inst.krakenPair, timeframe);
        if (krakenCandles.length > 0) {
          saveCandlesToDb(symbol, timeframe, krakenCandles);
          const entry: CacheEntry = {
            candles: krakenCandles,
            streamStatus: 'CONNECTED',
            primarySource: `Kraken Spot FX (${inst.krakenPair})`,
            fetchedAt: now,
          };
          this.memCache.set(key, entry);
          return entry;
        }
      } catch (err) {
        logServerError('market_data', `Kraken ${symbol} ${timeframe}: ${(err as Error).message}`);
      }
    }

    // Also allow H4 fallback via TradingView H1 aggregation if H4 ever fails
    if (timeframe === 'H4') {
      try {
        const h1Candles = await fetchTradingViewCandles(inst.tradingViewSymbol, 'H1', 260);
        if (h1Candles.length > 0) {
          const h4 = buildH4FromH1(h1Candles, now);
          saveCandlesToDb(symbol, 'H4', h4);
          const entry: CacheEntry = {
            candles: h4,
            streamStatus: 'CONNECTED',
            primarySource: `TradingView Live (${inst.tradingViewSymbol}) H4`,
            fetchedAt: now,
          };
          this.memCache.set(key, entry);
          return entry;
        }
      } catch {
        // ignore
      }
    }

    // 4. Fallback to SQLite cached historical candles (explicitly flagged DISCONNECTED / stale)
    const dbCandles = loadCandlesFromDb(symbol, timeframe, 260);
    const entry: CacheEntry = {
      candles: dbCandles,
      streamStatus: dbCandles.length > 0 ? 'DISCONNECTED' : 'ERROR',
      primarySource: dbCandles.length > 0 ? 'Cache SQLite (Ancienne)' : 'Flux indisponible',
      fetchedAt: now,
    };
    this.memCache.set(key, entry);
    return entry;
  }
}

export const marketDataManager = new MarketDataManager();

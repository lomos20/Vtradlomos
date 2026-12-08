import {EventEmitter} from 'events';
import WebSocket from 'ws';
import {INSTRUMENTS, TIMEFRAME_MAP} from '../config.ts';
import {logServerError} from '../db/database.ts';
import {AssetSymbol, Candle, CoreAssetSymbol, LiveTick, StreamStatus, Timeframe} from '../../shared/types.ts';

const TV_WS_URL = 'wss://data.tradingview.com/socket.io/websocket';
const TV_HEADERS = {
  Origin: 'https://www.tradingview.com',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
};

const TV_RESOLUTION_MAP: Record<Timeframe, string> = {
  M1: '1',
  M5: '5',
  M15: '15',
  M45: '15', // M45 is built strictly from 3 complete M15 candles
  H1: '60',
  H4: '240',
  D1: '1D',
  W1: '1W',
};

const SYMBOL_BY_TV: Record<string, AssetSymbol> = {
  'OANDA:XAUUSD': 'XAUUSD',
  'BINANCE:BTCUSDT': 'BTCUSD',
  'OANDA:EURUSD': 'EURUSD',
};

function packTV(method: string, params: unknown[]): string {
  const payload = JSON.stringify({m: method, p: params});
  return `~m~${payload.length}~m~${payload}`;
}

interface TVMessage {
  m?: string;
  p?: unknown[];
}

function parseTVFrames(raw: string, ws?: WebSocket): TVMessage[] {
  const messages: TVMessage[] = [];
  let idx = 0;

  while (idx < raw.length) {
    if (!raw.startsWith('~m~', idx)) break;
    const endLen = raw.indexOf('~m~', idx + 3);
    if (endLen === -1) break;
    const length = parseInt(raw.slice(idx + 3, endLen), 10);
    if (!Number.isFinite(length) || length < 0) break;

    const bodyStart = endLen + 3;
    const bodyEnd = bodyStart + length;
    const body = raw.slice(bodyStart, bodyEnd);
    idx = bodyEnd;

    if (body.startsWith('~h~')) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(`~m~${body.length}~m~${body}`);
      }
    } else if (body.startsWith('{')) {
      try {
        messages.push(JSON.parse(body) as TVMessage);
      } catch {
        // Ignore malformed frame
      }
    }
  }

  return messages;
}

interface PendingChartRequest {
  tvSymbol: string;
  tf: Timeframe;
  limit: number;
  resolve: (candles: Candle[]) => void;
  reject: (err: Error) => void;
}

/**
 * Single persistent, serialized TradingView Chart WebSocket client.
 * Prevents concurrent WS handshake spikes (HTTP 429) when multi-timeframe packets
 * request M1..W1 simultaneously.
 */
class TradingViewChartClient {
  private ws: WebSocket | null = null;
  private isOpen = false;
  private connectingPromise: Promise<void> | null = null;
  private queue: PendingChartRequest[] = [];
  private processing = false;
  private activeSession: {
    sessionId: string;
    req: PendingChartRequest;
    timer: NodeJS.Timeout;
  } | null = null;
  private sessionSeq = 0;

  private ensureConnected(): Promise<void> {
    if (this.ws && this.isOpen && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectingPromise) return this.connectingPromise;

    this.connectingPromise = new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(TV_WS_URL, {headers: TV_HEADERS});
      this.ws = ws;
      this.isOpen = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.connectingPromise = null;
          try {
            ws.terminate();
          } catch {
            // ignore
          }
          reject(new Error('TradingView Chart WS connect timeout'));
        }
      }, 6000);

      ws.on('open', () => {
        clearTimeout(timer);
        this.isOpen = true;
        this.connectingPromise = null;
        ws.send(packTV('set_auth_token', ['unauthorized_user_token']));
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      ws.on('message', (buf) => {
        const messages = parseTVFrames(buf.toString(), ws);
        for (const msg of messages) {
          this.handleMessage(msg);
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        this.isOpen = false;
        this.connectingPromise = null;
        if (!settled) {
          settled = true;
          reject(err);
        }
        this.failActive(err);
      });

      ws.on('close', () => {
        clearTimeout(timer);
        this.isOpen = false;
        this.connectingPromise = null;
        if (!settled) {
          settled = true;
          reject(new Error('TradingView Chart WS closed'));
        }
        this.failActive(new Error('TradingView Chart WS closed'));
      });
    });

    return this.connectingPromise;
  }

  private failActive(err: Error): void {
    if (this.activeSession) {
      const {timer, req} = this.activeSession;
      clearTimeout(timer);
      this.activeSession = null;
      req.reject(err);
    }
  }

  private handleMessage(msg: TVMessage): void {
    const active = this.activeSession;
    if (!active || !Array.isArray(msg.p)) return;
    const sessionId = msg.p[0];
    if (sessionId !== active.sessionId) return;

    if (msg.m === 'symbol_error' || msg.m === 'series_error') {
      clearTimeout(active.timer);
      this.activeSession = null;
      this.cleanupSession(active.sessionId);
      active.req.reject(new Error(`TradingView series error (${active.req.tvSymbol} ${active.req.tf})`));
      return;
    }

    if (msg.m === 'timescale_update') {
      const payload = msg.p[1] as {sds_1?: {s?: Array<{v: number[]}>}} | undefined;
      const bars = payload?.sds_1?.s || [];
      if (bars.length === 0) return;

      const {tf, tvSymbol} = active.req;
      const baseTf: Timeframe = tf === 'M45' ? 'M15' : tf;
      const spec = TIMEFRAME_MAP[baseTf];
      const nowSec = Math.floor(Date.now() / 1000);
      const candles: Candle[] = [];

      for (let i = 0; i < bars.length; i++) {
        const v = bars[i]?.v;
        if (!Array.isArray(v) || v.length < 5) continue;
        const openSec = Math.floor(Number(v[0]));
        const nextBarTime = i + 1 < bars.length ? Math.floor(Number(bars[i + 1]?.v?.[0])) : null;
        const closeSec =
          tf === 'W1' && nextBarTime && nextBarTime > openSec
            ? nextBarTime
            : openSec + spec.seconds;

        const open = Number(v[1]);
        const high = Number(v[2]);
        const low = Number(v[3]);
        const close = Number(v[4]);
        const vol = v[5] !== undefined && Number.isFinite(Number(v[5])) ? Number(v[5]) : undefined;

        if (![openSec, open, high, low, close].every(Number.isFinite)) continue;
        candles.push({
          time: openSec,
          closeTime: closeSec,
          open,
          high,
          low,
          close,
          volume: vol,
          isClosed: closeSec <= nowSec,
          source: `TradingView Live (${tvSymbol})`,
        });
      }

      if (candles.length > 0) {
        clearTimeout(active.timer);
        this.activeSession = null;
        this.cleanupSession(active.sessionId);
        active.req.resolve(candles);
      }
    }
  }

  private cleanupSession(sessionId: string): void {
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(packTV('chart_delete_session', [sessionId]));
      }
    } catch {
      // ignore
    }
  }

  public fetchCandles(tvSymbol: string, tf: Timeframe, limit = 260): Promise<Candle[]> {
    return new Promise((resolve, reject) => {
      this.queue.push({tvSymbol, tf, limit, resolve, reject});
      void this.drainQueue();
    });
  }

  private async drainQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    try {
      while (this.queue.length > 0) {
        const req = this.queue.shift()!;
        try {
          await this.executeSingle(req);
        } catch (err) {
          req.reject(err as Error);
        }
      }
    } finally {
      this.processing = false;
    }
  }

  private async executeSingle(req: PendingChartRequest): Promise<void> {
    await this.ensureConnected();
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('TradingView Chart WS non connecté');
    }

    const sessionId = `cs_pool_${++this.sessionSeq}`;
    const resolution = TV_RESOLUTION_MAP[req.tf];

    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        if (this.activeSession?.sessionId === sessionId) {
          this.activeSession = null;
          this.cleanupSession(sessionId);
          req.reject(new Error(`TradingView chart timeout (${req.tvSymbol} ${req.tf})`));
        }
        done();
      }, 5000);

      this.activeSession = {
        sessionId,
        req: {
          ...req,
          resolve: (candles) => {
            req.resolve(candles);
            done();
          },
          reject: (err) => {
            req.reject(err);
            done();
          },
        },
        timer,
      };

      ws.send(packTV('chart_create_session', [sessionId, '']));
      ws.send(
        packTV('resolve_symbol', [
          sessionId,
          'sds_sym_1',
          `=${JSON.stringify({symbol: req.tvSymbol, adjustment: 'splits', session: 'regular'})}`,
        ])
      );
      ws.send(packTV('create_series', [sessionId, 'sds_1', 's1', 'sds_sym_1', resolution, req.limit]));
    });
  }
}

const tvChartClient = new TradingViewChartClient();

export function fetchTradingViewCandles(
  tvSymbol: string,
  tf: Timeframe,
  limit = 260
): Promise<Candle[]> {
  return tvChartClient.fetchCandles(tvSymbol, tf, limit);
}

/**
 * Persistent real-time multi-asset streaming engine combining TradingView Quote WS
 * with live Binance BookTicker WS & Swissquote Spot BBO safety feed.
 */
class LiveMarketStreamer extends EventEmitter {
  private tvWs: WebSocket | null = null;
  private binanceWs: WebSocket | null = null;
  private running = false;
  private tvStatus: StreamStatus = 'DISCONNECTED';
  private latestTicks = new Map<AssetSymbol, LiveTick>();
  private quoteCache = new Map<AssetSymbol, {bid?: number; ask?: number; lp?: number}>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private binanceTimer: NodeJS.Timeout | null = null;
  private fallbackTimer: NodeJS.Timeout | null = null;

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.connectTradingViewQuotes();
    this.connectBinanceBTCStream();
    this.startSwissquoteSafetyLoop();
  }

  public stop(): void {
    this.running = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.binanceTimer) clearTimeout(this.binanceTimer);
    if (this.fallbackTimer) clearInterval(this.fallbackTimer);
    try {
      this.tvWs?.terminate();
      this.binanceWs?.terminate();
    } catch {
      // ignore
    }
  }

  public getStatus(): StreamStatus {
    return this.tvStatus;
  }

  public getLatestTick(symbol: AssetSymbol): LiveTick | null {
    return this.latestTicks.get(symbol) || null;
  }

  private publishTick(tick: LiveTick): void {
    const prev = this.latestTicks.get(tick.symbol);
    if (prev && tick.timestampMs < prev.timestampMs && prev.price === tick.price) {
      return;
    }
    this.latestTicks.set(tick.symbol, tick);
    this.emit('tick', tick);
  }

  private connectTradingViewQuotes(): void {
    if (!this.running) return;
    this.tvStatus = 'RECONNECTING';

    let ws: WebSocket;
    try {
      ws = new WebSocket(TV_WS_URL, {headers: TV_HEADERS});
    } catch {
      this.scheduleTvReconnect();
      return;
    }
    this.tvWs = ws;

    const quoteSession = `qs_live_${Math.random().toString(36).slice(2, 8)}`;

    ws.on('open', () => {
      this.tvStatus = 'CONNECTED';
      ws.send(packTV('set_auth_token', ['unauthorized_user_token']));
      ws.send(packTV('quote_create_session', [quoteSession]));
      ws.send(packTV('quote_set_fields', [quoteSession, 'lp', 'bid', 'ask', 'ch', 'chp', 'lp_time', 'volume']));
      ws.send(
        packTV('quote_add_symbols', [
          quoteSession,
          INSTRUMENTS.XAUUSD.tradingViewSymbol,
          INSTRUMENTS.BTCUSD.tradingViewSymbol,
          INSTRUMENTS.EURUSD.tradingViewSymbol,
        ])
      );
    });

    ws.on('message', (buf) => {
      const frames = parseTVFrames(buf.toString(), ws);
      for (const msg of frames) {
        if (msg.m === 'qsd' && Array.isArray(msg.p)) {
          const item = msg.p[1] as {
            n?: string;
            s?: string;
            v?: {lp?: number; bid?: number; ask?: number; lp_time?: number};
          } | undefined;
          if (!item?.n || item.s !== 'ok' || !item.v) continue;
          const symbol = SYMBOL_BY_TV[item.n];
          if (!symbol) continue;

          const cached = this.quoteCache.get(symbol) || {};
          if (typeof item.v.bid === 'number' && Number.isFinite(item.v.bid)) cached.bid = item.v.bid;
          if (typeof item.v.ask === 'number' && Number.isFinite(item.v.ask)) cached.ask = item.v.ask;
          if (typeof item.v.lp === 'number' && Number.isFinite(item.v.lp)) cached.lp = item.v.lp;
          this.quoteCache.set(symbol, cached);

          const mid =
            cached.bid !== undefined && cached.ask !== undefined
              ? (cached.bid + cached.ask) / 2
              : undefined;
          const price = cached.lp ?? mid;
          if (price === undefined || !Number.isFinite(price)) continue;

          const nowMs = Date.now();
          this.publishTick({
            symbol,
            price,
            bid: cached.bid,
            ask: cached.ask,
            timestamp: Math.floor(nowMs / 1000),
            timestampMs: nowMs,
            source: `TradingView Live (${item.n})`,
          });
        }
      }
    });

    ws.on('error', () => {
      this.tvStatus = 'ERROR';
    });

    ws.on('close', () => {
      this.tvStatus = 'DISCONNECTED';
      this.scheduleTvReconnect();
    });
  }

  private scheduleTvReconnect(): void {
    if (!this.running) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.connectTradingViewQuotes();
    }, 3000);
  }

  private connectBinanceBTCStream(): void {
    if (!this.running) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket('wss://stream.binance.com:9443/ws/btcusdt@bookTicker');
    } catch {
      return;
    }
    this.binanceWs = ws;
    let lastEmit = 0;

    ws.on('message', (buf) => {
      const nowMs = Date.now();
      if (nowMs - lastEmit < 450) return;
      try {
        const d = JSON.parse(buf.toString()) as {b?: string; a?: string};
        const bid = Number(d.b);
        const ask = Number(d.a);
        if (!Number.isFinite(bid) || !Number.isFinite(ask)) return;
        lastEmit = nowMs;
        this.publishTick({
          symbol: 'BTCUSD',
          price: (bid + ask) / 2,
          bid,
          ask,
          timestamp: Math.floor(nowMs / 1000),
          timestampMs: nowMs,
          source: 'Binance Spot WS (BTCUSDT)',
        });
      } catch {
        // ignore
      }
    });

    ws.on('error', () => {
      // handled on close
    });

    ws.on('close', () => {
      if (!this.running) return;
      if (this.binanceTimer) clearTimeout(this.binanceTimer);
      this.binanceTimer = setTimeout(() => this.connectBinanceBTCStream(), 4000);
    });
  }

  private startSwissquoteSafetyLoop(): void {
    this.fallbackTimer = setInterval(async () => {
      if (!this.running) return;
      const nowMs = Date.now();
      for (const sym of ['XAUUSD', 'EURUSD'] as CoreAssetSymbol[]) {
        const last = this.latestTicks.get(sym);
        if (last && nowMs - last.timestampMs < 3000) continue;

        const pair = INSTRUMENTS[sym].swissquotePair;
        if (!pair) continue;
        try {
          const res = await fetch(
            `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${pair}`,
            {signal: AbortSignal.timeout(2500)}
          );
          if (!res.ok) continue;
          const payload = (await res.json()) as Array<{
            ts?: number;
            spreadProfilePrices?: Array<{bid?: number; ask?: number}>;
          }>;
          const p = payload?.[0]?.spreadProfilePrices?.[0];
          if (!p || typeof p.bid !== 'number' || typeof p.ask !== 'number') continue;
          const tsMs = typeof payload[0].ts === 'number' ? payload[0].ts : Date.now();
          this.publishTick({
            symbol: sym,
            price: (p.bid + p.ask) / 2,
            bid: p.bid,
            ask: p.ask,
            timestamp: Math.floor(tsMs / 1000),
            timestampMs: tsMs,
            source: `Swissquote Spot Live (${pair})`,
          });
        } catch (err) {
          logServerError('swissquote_bbo', `${sym}: ${(err as Error).message}`);
        }
      }
    }, 2000);
  }
}

export const liveMarketStreamer = new LiveMarketStreamer();

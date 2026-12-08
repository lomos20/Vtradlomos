import WebSocket from 'ws';
import {APP_CONFIG} from '../config.ts';
import {logServerError} from '../db/database.ts';
import {Candle, StreamStatus} from '../../shared/types.ts';

interface PendingRequest {
  resolve: (data: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timeout: NodeJS.Timeout;
}

class DerivConnector {
  private ws: WebSocket | null = null;
  private status: StreamStatus = 'DISCONNECTED';
  private reqId = 1;
  private pending = new Map<number, PendingRequest>();
  private inFlightKeys = new Map<string, Promise<Record<string, unknown>>>();
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 4;
  private lastError: string | null = null;
  private lastServerTimeOffset = 0; // derivTime - localTime in seconds
  private lastConnectedAt: number | null = null;
  private lastMessageAt = 0;
  private isConnecting = false;
  private disabledUntil = 0;
  private pingTimer: NodeJS.Timeout | null = null;
  private pongWatchdogTimer: NodeJS.Timeout | null = null;

  public getStatus(): {
    status: StreamStatus;
    lastError: string | null;
    lastConnectedAt: number | null;
    serverTime: number;
  } {
    return {
      status: this.status,
      lastError: this.lastError,
      lastConnectedAt: this.lastConnectedAt,
      serverTime: Math.floor(Date.now() / 1000) + this.lastServerTimeOffset,
    };
  }

  public async ensureConnected(): Promise<boolean> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return true;
    }
    if (Date.now() < this.disabledUntil) {
      return false;
    }
    if (this.isConnecting) {
      return false;
    }
    return this.connect();
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const currentWs = this.ws;
        const sentAt = Date.now();
        try {
          currentWs.send(JSON.stringify({ping: 1}));
        } catch {
          return;
        }
        this.clearPongWatchdog();
        this.pongWatchdogTimer = setTimeout(() => {
          if (this.ws === currentWs && this.lastMessageAt < sentAt) {
            this.stopPing();
            try {
              currentWs.terminate();
            } catch {}
            if (this.ws === currentWs) {
              this.ws = null;
              this.status = 'DISCONNECTED';
            }
          }
        }, 8000);
        this.pongWatchdogTimer.unref?.();
      }
    }, 20_000);
    this.pingTimer.unref?.();
  }

  private clearPongWatchdog(): void {
    if (this.pongWatchdogTimer) {
      clearTimeout(this.pongWatchdogTimer);
      this.pongWatchdogTimer = null;
    }
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongWatchdog();
  }

  private connect(): Promise<boolean> {
    return new Promise((resolve) => {
      this.isConnecting = true;
      this.status = this.reconnectAttempts > 0 ? 'RECONNECTING' : 'DISCONNECTED';

      let settled = false;
      const done = (ok: boolean) => {
        if (!settled) {
          settled = true;
          this.isConnecting = false;
          resolve(ok);
        }
      };

      const timeout = setTimeout(() => {
        this.status = 'ERROR';
        this.lastError = 'Deriv WebSocket timeout (8s)';
        logServerError('deriv_connector', this.lastError);
        this.stopPing();
        try {
          this.ws?.terminate();
        } catch {
          // ignore
        }
        this.ws = null;
        this.scheduleCooldown();
        done(false);
      }, 8000);

      try {
        const ws = new WebSocket(APP_CONFIG.derivWsUrl, {
          headers: {
            Origin: 'https://app.deriv.com',
            'User-Agent': 'LomsTradeAI/3.0',
          },
        });
        this.ws = ws;

        ws.on('open', () => {
          clearTimeout(timeout);
          this.status = 'CONNECTED';
          this.reconnectAttempts = 0;
          this.lastError = null;
          this.lastConnectedAt = Math.floor(Date.now() / 1000);
          this.lastMessageAt = Date.now();
          this.startPing();
          // Sync server time
          this.sendRequest({time: 1}, 'time_sync').catch(() => undefined);
          done(true);
        });

        ws.on('message', (raw) => {
          this.lastMessageAt = Date.now();
          this.clearPongWatchdog();
          try {
            const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
            if (msg.msg_type === 'time' && typeof msg.time === 'number') {
              this.lastServerTimeOffset = msg.time - Math.floor(Date.now() / 1000);
            }
            const id = typeof msg.req_id === 'number' ? msg.req_id : null;
            if (id !== null && this.pending.has(id)) {
              const p = this.pending.get(id)!;
              clearTimeout(p.timeout);
              this.pending.delete(id);
              if (msg.error && typeof msg.error === 'object') {
                const errObj = msg.error as {message?: string; code?: string};
                p.reject(new Error(`Deriv API Error: ${errObj.code || ''} ${errObj.message || 'Unknown'}`));
              } else {
                p.resolve(msg);
              }
            }
          } catch (err) {
            logServerError('deriv_connector', `Parse error: ${(err as Error).message}`);
          }
        });

        ws.on('error', (err) => {
          clearTimeout(timeout);
          this.stopPing();
          if (this.ws === ws) {
            this.ws = null;
          }
          this.status = 'ERROR';
          this.lastError = err.message;
          logServerError('deriv_connector', `WS error: ${err.message}`);
          this.rejectAllPending(err);
          this.scheduleCooldown();
          done(false);
        });

        ws.on('close', () => {
          clearTimeout(timeout);
          this.stopPing();
          if (this.ws === ws) {
            this.ws = null;
          }
          if (this.status === 'CONNECTED') {
            this.status = 'DISCONNECTED';
          }
          this.rejectAllPending(new Error('Deriv WebSocket closed'));
          done(false);
        });
      } catch (err) {
        clearTimeout(timeout);
        this.stopPing();
        this.ws = null;
        this.status = 'ERROR';
        this.lastError = (err as Error).message;
        this.scheduleCooldown();
        done(false);
      }
    });
  }

  private scheduleCooldown(): void {
    this.reconnectAttempts += 1;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      // Cool down for 25s before retrying Deriv WS to avoid flooding
      this.disabledUntil = Date.now() + 25_000;
      this.reconnectAttempts = 0;
    } else {
      this.disabledUntil = Date.now() + Math.min(15_000, 1500 * Math.pow(2, this.reconnectAttempts));
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [, p] of this.pending.entries()) {
      clearTimeout(p.timeout);
      p.reject(err);
    }
    this.pending.clear();
  }

  public async sendRequest(payload: Record<string, unknown>, dedupKey?: string): Promise<Record<string, unknown>> {
    if (dedupKey && this.inFlightKeys.has(dedupKey)) {
      return this.inFlightKeys.get(dedupKey)!;
    }

    const exec = async (): Promise<Record<string, unknown>> => {
      const ok = await this.ensureConnected();
      if (!ok || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        throw new Error(this.lastError || 'Deriv WebSocket indisponible');
      }

      const id = this.reqId++;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error('Deriv request timeout (6s)'));
        }, 6000);

        this.pending.set(id, {resolve, reject, timeout});
        this.ws!.send(JSON.stringify({...payload, req_id: id}));
      });
    };

    const promise = exec().finally(() => {
      if (dedupKey) this.inFlightKeys.delete(dedupKey);
    });

    if (dedupKey) {
      this.inFlightKeys.set(dedupKey, promise);
    }
    return promise;
  }

  public async fetchCandles(derivSymbol: string, granularity: number, count = 250): Promise<Candle[]> {
    const key = `${derivSymbol}:${granularity}:${count}`;
    const res = await this.sendRequest(
      {
        ticks_history: derivSymbol,
        adjust_start_time: 1,
        count,
        end: 'latest',
        style: 'candles',
        granularity,
      },
      key
    );

    const rawCandles = Array.isArray(res.candles) ? (res.candles as Array<Record<string, unknown>>) : [];
    const serverTime = this.getStatus().serverTime;

    return rawCandles
      .map((c) => {
        const epoch = Number(c.epoch);
        const closeTime = epoch + granularity;
        return {
          time: epoch,
          closeTime,
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          isClosed: closeTime <= serverTime,
          source: 'Deriv Public WS',
        };
      })
      .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close));
  }
}

export const derivConnector = new DerivConnector();

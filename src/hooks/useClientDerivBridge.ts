import {useCallback, useEffect, useRef, useState} from 'react';
import {AssetSymbol, Candle, LiveTick, Timeframe} from '../../shared/types';
import {derivClient} from '../services/derivWsClient';

const CORE_DERIV_SYMBOLS: Record<string, string> = {
  XAUUSD: 'frxXAUUSD',
  BTCUSD: 'cryBTCUSD',
  EURUSD: 'frxEURUSD',
};

export function isCoreAssetSymbol(symbol: string): boolean {
  return symbol === 'BTCUSD' || symbol === 'XAUUSD' || symbol === 'EURUSD';
}

export function resolveDerivSymbol(symbol: string): string {
  return CORE_DERIV_SYMBOLS[symbol] || symbol;
}

const TF_GRANULARITY: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M45: 900, // M45 always fetches M15 from Deriv so backend constructs M15x3
  H1: 3600,
  H4: 14400,
  D1: 86400,
  W1: 604800,
};

export type ClientDerivStatus = 'CONNECTING' | 'CONNECTED' | 'UNAVAILABLE';

/**
 * Connects directly from the user's Android/browser network to Deriv Public WS
 * (`wss://ws.derivws.com/websockets/v3?app_id=1089`), subscribes to real-time OHLC
 * updates for ANY Deriv market (Forex, Commodities, Crypto, Indices, Synthetics),
 * falls back cleanly to closed historical candles + authenticated derivClient if a market is closed,
 * and relays verified candles for ALL symbols to backend SQLite cache.
 */
export function useClientDerivBridge(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  onSynced?: () => void,
  onLiveData?: (payload: {symbol: string; timeframe: Timeframe; candles: Candle[]; tick: LiveTick | null; isSnapshot: boolean}) => void
) {
  const [derivStatus, setDerivStatus] = useState<ClientDerivStatus>('CONNECTING');
  const [lastDerivPrice, setLastDerivPrice] = useState<number | null>(null);
  const [attemptSeq, setAttemptSeq] = useState(0);
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const onLiveDataRef = useRef(onLiveData);
  onLiveDataRef.current = onLiveData;

  const reconnectDeriv = useCallback(() => {
    setDerivStatus('CONNECTING');
    setAttemptSeq((s) => s + 1);
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let disposed = false;
    let lastRelayMs = 0;
    let lastMessageAt = 0;
    let candlesBuffer: Candle[] = [];
    let triedWithoutSubscribe = false;
    let receivedSnapshot = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let pongWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;

    const targetTf: Timeframe = timeframe === 'M45' ? 'M15' : timeframe;
    const gran = TF_GRANULARITY[timeframe];
    const derivSym = resolveDerivSymbol(symbol);
    const core = isCoreAssetSymbol(symbol);

    const clearPongWatchdog = () => {
      if (pongWatchdogTimer) {
        clearTimeout(pongWatchdogTimer);
        pongWatchdogTimer = null;
      }
    };

    const clearPing = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      clearPongWatchdog();
    };

    const safeSend = (targetWs: WebSocket, payload: Record<string, unknown>) => {
      if (targetWs.readyState !== WebSocket.OPEN) return;
      try {
        targetWs.send(JSON.stringify(payload));
      } catch {
        // ignore send failure on closing socket
      }
    };

    const sendHealthPing = (targetWs: WebSocket) => {
      if (disposed || ws !== targetWs || targetWs.readyState !== WebSocket.OPEN) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const sentAt = Date.now();
      safeSend(targetWs, {ping: 1});
      clearPongWatchdog();
      pongWatchdogTimer = setTimeout(() => {
        if (disposed || ws !== targetWs) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        if (lastMessageAt < sentAt) {
          clearPing();
          try {
            targetWs.close();
          } catch {}
          if (ws === targetWs) {
            ws = null;
          }
          scheduleReconnect();
        }
      }, 8000);
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) return;
      const delay = Math.min(15000, Math.round(1000 * Math.pow(1.5, reconnectAttempts)));
      reconnectAttempts = Math.min(reconnectAttempts + 1, 6);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) {
          connect();
        }
      }, delay);
    };

    const publishSnapshot = async (normalized: Candle[], sourceLabel: string) => {
      if (disposed || normalized.length === 0) return;
      receivedSnapshot = true;
      candlesBuffer = normalized;
      const latestBar = normalized[normalized.length - 1];
      const nowSec = Math.floor(Date.now() / 1000);
      setLastDerivPrice(latestBar.close);
      setDerivStatus('CONNECTED');

      const tick: LiveTick = {
        symbol,
        price: latestBar.close,
        timestamp: nowSec,
        timestampMs: Date.now(),
        source: sourceLabel,
      };
      onLiveDataRef.current?.({
        symbol,
        timeframe: targetTf,
        candles: normalized,
        tick,
        isSnapshot: true,
      });

      // Relay ALL Deriv symbols to backend SQLite cache (throttle/snapshot)
      await fetch('/api/market/deriv-relay', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({symbol, timeframe: targetTf, candles: normalized}),
      }).catch(() => undefined);
      if (core) {
        onSyncedRef.current?.();
      }
    };

    const requestCandles = (targetWs: WebSocket, subscribe: boolean) => {
      safeSend(targetWs, {
        ticks_history: derivSym,
        adjust_start_time: 1,
        count: 250,
        end: 'latest',
        style: 'candles',
        granularity: gran,
        ...(subscribe ? {subscribe: 1} : {}),
      });
    };

    const fallbackViaAuthorizedClient = async () => {
      if (disposed || receivedSnapshot) return;
      try {
        const hist = await derivClient.fetchCandlesHistory(derivSym, gran, 250);
        if (!disposed && !receivedSnapshot && hist.length > 0) {
          const nowSec = Math.floor(Date.now() / 1000);
          const normalized: Candle[] = hist.map((c) => ({
            time: c.time,
            closeTime: c.time + gran,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            isClosed: c.time + gran <= nowSec,
            source: 'Deriv Authorized WS',
          }));
          await publishSnapshot(normalized, 'Deriv Authorized WS');
        }
      } catch {
        // ignore fallback error
      }
    };

    const connect = () => {
      if (disposed) return;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      clearPing();
      if (!receivedSnapshot) {
        setDerivStatus('CONNECTING');
        setLastDerivPrice(null);
      }

      let currentWs: WebSocket;
      try {
        currentWs = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
        ws = currentWs;
      } catch {
        if (!receivedSnapshot) setDerivStatus('UNAVAILABLE');
        void fallbackViaAuthorizedClient();
        scheduleReconnect();
        return;
      }

      const fallbackTimer = setTimeout(() => {
        if (!disposed && !receivedSnapshot) {
          void fallbackViaAuthorizedClient();
        }
      }, 3200);

      const connectTimeout = setTimeout(() => {
        if (!disposed && ws === currentWs && currentWs.readyState !== WebSocket.OPEN) {
          if (!receivedSnapshot) setDerivStatus('UNAVAILABLE');
          try {
            currentWs.close();
          } catch {
            // ignore
          }
          if (ws === currentWs) {
            ws = null;
          }
          void fallbackViaAuthorizedClient();
          scheduleReconnect();
        }
      }, 8000);

      currentWs.onopen = () => {
        clearTimeout(connectTimeout);
        if (disposed || ws !== currentWs) {
          try {
            currentWs.close();
          } catch {}
          return;
        }
        reconnectAttempts = 0;
        lastMessageAt = Date.now();
        triedWithoutSubscribe = false;
        setDerivStatus('CONNECTED');
        requestCandles(currentWs, true);
        clearPing();
        pingTimer = setInterval(() => {
          sendHealthPing(currentWs);
        }, 15000);
      };

      currentWs.onmessage = async (evt) => {
        if (disposed || ws !== currentWs) return;
        lastMessageAt = Date.now();
        clearPongWatchdog();
        try {
          const msg = JSON.parse(String(evt.data)) as {
            msg_type?: string;
            error?: {code?: string; message?: string};
            candles?: Array<{epoch: number; open: number; high: number; low: number; close: number}>;
            ohlc?: {open_time: number; epoch?: number; open: string; high: string; low: string; close: string};
          };

          if (msg.msg_type === 'ping') {
            return;
          }

          if (msg.error) {
            if (!triedWithoutSubscribe && msg.msg_type === 'ticks_history') {
              triedWithoutSubscribe = true;
              requestCandles(currentWs, false);
            } else if (!receivedSnapshot) {
              void fallbackViaAuthorizedClient();
            }
            return;
          }

          const nowSec = Math.floor(Date.now() / 1000);

          if (msg.msg_type === 'candles' && Array.isArray(msg.candles) && msg.candles.length > 0) {
            clearTimeout(fallbackTimer);
            const normalized: Candle[] = msg.candles.map((c) => ({
              time: Number(c.epoch),
              closeTime: Number(c.epoch) + gran,
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
              isClosed: Number(c.epoch) + gran <= nowSec,
              source: 'Deriv Public WS (Client)',
            }));
            await publishSnapshot(normalized, 'Deriv Public WS (Client)');
          } else if (msg.msg_type === 'ohlc' && msg.ohlc) {
            const openTime = Number(msg.ohlc.open_time);
            const bar: Candle = {
              time: openTime,
              closeTime: openTime + gran,
              open: Number(msg.ohlc.open),
              high: Number(msg.ohlc.high),
              low: Number(msg.ohlc.low),
              close: Number(msg.ohlc.close),
              isClosed: openTime + gran <= nowSec,
              source: 'Deriv Public WS (Client)',
            };
            setLastDerivPrice(bar.close);
            setDerivStatus('CONNECTED');

            if (candlesBuffer.length > 0) {
              const last = candlesBuffer[candlesBuffer.length - 1];
              if (last.time === bar.time) {
                candlesBuffer = [...candlesBuffer.slice(0, -1), bar];
              } else if (bar.time > last.time) {
                candlesBuffer = [...candlesBuffer.slice(0, -1), {...last, isClosed: true}, bar].slice(-300);
              }
            } else {
              candlesBuffer = [bar];
            }

            const tickEpoch = msg.ohlc.epoch ? Number(msg.ohlc.epoch) : nowSec;
            const tick: LiveTick = {
              symbol,
              price: bar.close,
              timestamp: tickEpoch,
              timestampMs: Date.now(),
              source: 'Deriv Public WS (Client)',
            };
            onLiveDataRef.current?.({
              symbol,
              timeframe: targetTf,
              candles: candlesBuffer,
              tick,
              isSnapshot: false,
            });

            // Throttle live OHLC relay to backend every 5s max across all symbols
            if (Date.now() - lastRelayMs > 5000) {
              lastRelayMs = Date.now();
              await fetch('/api/market/deriv-relay', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({symbol, timeframe: targetTf, candles: [bar]}),
              }).catch(() => undefined);
              if (core) {
                onSyncedRef.current?.();
              }
            }
          }
        } catch {
          // ignore transient message error
        }
      };

      currentWs.onerror = () => {
        clearTimeout(connectTimeout);
        if (!disposed && ws === currentWs) {
          if (!receivedSnapshot) setDerivStatus('UNAVAILABLE');
          void fallbackViaAuthorizedClient();
        }
      };

      currentWs.onclose = () => {
        clearTimeout(connectTimeout);
        clearTimeout(fallbackTimer);
        if (ws === currentWs) {
          ws = null;
          clearPing();
          if (!disposed) {
            scheduleReconnect();
          }
        }
      };
    };

    const handleResume = () => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      clearPongWatchdog();
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttempts = 0;
        connect();
      } else if (ws.readyState === WebSocket.OPEN && Date.now() - lastMessageAt > 15000) {
        sendHealthPing(ws);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResume);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleResume);
    }

    const timer = setTimeout(connect, 180);

    return () => {
      disposed = true;
      clearTimeout(timer);
      clearPing();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleResume);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleResume);
      }
      if (ws) {
        const oldWs = ws;
        ws = null;
        try {
          oldWs.onopen = null;
          oldWs.onmessage = null;
          oldWs.onerror = null;
          oldWs.onclose = null;
          oldWs.close();
        } catch {
          // ignore
        }
      }
    };
  }, [symbol, timeframe, attemptSeq]);

  return {derivStatus, lastDerivPrice, reconnectDeriv};
}

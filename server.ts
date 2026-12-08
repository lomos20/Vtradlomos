import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import {createServer as createViteServer} from 'vite';
import {WebSocketServer, WebSocket} from 'ws';
import {APP_CONFIG, ASSET_LIST, INSTRUMENTS, isCoreInstrument, TIMEFRAMES, TIMEFRAME_MAP} from './server/config.ts';
import {logServerError} from './server/db/database.ts';
import {runAIInterpretation} from './server/services/ai_engine.ts';
import {
  evaluatePacketForAlerts,
  listAlerts,
  onNewAlert,
  scanAllMarketsForAlerts,
  updateAlertStatus,
} from './server/services/alert_engine.ts';
import {
  acknowledgeAlarm,
  createAlarm,
  deleteAlarm,
  evaluateAlarms,
  listAlarms as listPriceAlarms,
  onAlarmTriggered,
  toggleAlarm,
} from './server/services/alarm_engine.ts';
import {derivConnector} from './server/services/deriv_connector.ts';
import {
  evaluatePendingForecasts,
  getIsolatedPerformanceStats,
  getMultiAssetJournalSummary,
  getPerformanceTrends,
  listActiveForecastSymbols,
  listAnalysesHistory,
  listForecasts,
} from './server/services/forecast_engine.ts';
import {
  getProfileDetails,
  listSubscriptions,
  removeSubscription,
  searchProfiles,
  upsertSubscription,
} from './server/services/trader_profiles.ts';
import {marketDataManager} from './server/services/market_data.ts';
import {compareWithMT5, ingestMT5Candles, MT5CandleInput} from './server/services/mt5_connector.ts';
import {getLiveMacroCalendar, getMacroRiskPulse, getVerifiedNews} from './server/services/news_monitor.ts';
import {getLedgerAnalytics, upsertLedgerTrades} from './server/services/ledger_analytics.ts';
import {buildPacketFromCandles, buildQuantitativePacket} from './server/services/quantitative_engine.ts';
import {liveMarketStreamer} from './server/services/tradingview_feed.ts';
import {autoTraderEngine} from './server/services/auto_trader.ts';
import {
  analyzeCandidatePositions,
  listRecentEvaluations,
  updateEvaluationExecutionStatus,
} from './server/services/position_ai_advisor.ts';
import {getRelevantLossLessons} from './server/services/correlation_and_memory.ts';
import {publicChatService} from './server/services/public_chat.ts';
import {traceLogger} from './server/services/trace_logger.ts';
import {
  issueLocalSessionToken,
  SESSION_COOKIE_NAME,
  securityVault,
  verifyAnyAuthRequest,
} from './server/services/security_vault.ts';
import {
  ActivityTraceCategory,
  ActivityTraceSeverity,
  AlarmCondition,
  AssetSymbol,
  AutoTradeRecord,
  CandidatePositionInput,
  Candle,
  LiveTick,
  MarketAssetCategory,
  OpenPositionRef,
  Timeframe,
  TradeLedgerRecord,
} from './shared/types.ts';

function isValidSymbol(val: unknown): val is AssetSymbol {
  return typeof val === 'string' && isCoreInstrument(val);
}

function isValidAnySymbol(val: unknown): val is string {
  return typeof val === 'string' && /^[A-Za-z0-9_.-]{2,32}$/.test(val);
}

function isValidTimeframe(val: unknown): val is Timeframe {
  return typeof val === 'string' && val in TIMEFRAME_MAP;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '2mb'}));

  const server = http.createServer(app);
  const wss = new WebSocketServer({server, path: '/ws'});

  const broadcast = (event: string, data: unknown) => {
    const msg = JSON.stringify({event, data, ts: Math.floor(Date.now() / 1000)});
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  };

  onNewAlert((alert) => {
    broadcast('new_alert', alert);
    traceLogger.record({
      id: `tr_alert_${alert.id}`,
      category: 'SIGNAL',
      action: 'ALERTE_MARCHE_DETECTEE',
      details: `${alert.symbol} ${alert.timeframe} · ${alert.direction} (Score ${alert.concordanceScore}/100)`,
      symbol: alert.symbol,
      severity: 'INFO',
    });
  });

  onAlarmTriggered((alarm) => {
    broadcast('alarm_triggered', alarm);
    traceLogger.record({
      category: 'ALARM',
      action: 'ALARME_DECLENCHEE',
      details: `${alarm.symbol} · ${alarm.condition} ${alarm.targetValue} (Observé ${alarm.triggeredValue ?? '—'})`,
      symbol: alarm.symbol,
      severity: 'WARNING',
    });
  });

  publicChatService.on('new_message', (chatMsg) => {
    broadcast('public_chat_message', chatMsg);
    traceLogger.record({
      id: `tr_chat_${chatMsg.id}`,
      uid: chatMsg.senderUid || 'system',
      actorName: chatMsg.senderName,
      category: 'CHAT',
      action: chatMsg.senderType === 'AI_BOT' ? 'SALON_IA_5M_GAGNANT' : 'SALON_MESSAGE_REEL',
      details: `[${chatMsg.symbol} ${chatMsg.action}] ${chatMsg.content.slice(0, 160)}`,
      symbol: chatMsg.symbol,
      severity: chatMsg.senderType === 'AI_BOT' ? 'SUCCESS' : 'INFO',
    });
  });
  publicChatService.on('message_updated', (chatMsg) => {
    broadcast('public_chat_updated', chatMsg);
  });
  traceLogger.on('trace', (trace) => {
    broadcast('activity_trace', trace);
  });
  publicChatService.start();

  const lastTickBroadcastMs = new Map<AssetSymbol, number>();
  const lastAlarmCheckMs = new Map<AssetSymbol, number>();

  liveMarketStreamer.on('tick', (tick: LiveTick) => {
    marketDataManager.ingestLiveTick(tick);
    autoTraderEngine.evaluateTick(tick.symbol, tick.price);

    const nowMs = Date.now();
    if (nowMs - (lastAlarmCheckMs.get(tick.symbol) || 0) >= 500) {
      lastAlarmCheckMs.set(tick.symbol, nowMs);
      evaluateAlarms(tick.symbol, tick.price);
    }

    if (nowMs - (lastTickBroadcastMs.get(tick.symbol) || 0) >= 250) {
      lastTickBroadcastMs.set(tick.symbol, nowMs);
      broadcast('live_tick', tick);
    }
  });

  liveMarketStreamer.start();

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        event: 'hello',
        data: {
          deriv: derivConnector.getStatus(),
          liveStream: liveMarketStreamer.getStatus(),
          serverTime: Math.floor(Date.now() / 1000),
        },
      })
    );
    for (const sym of ASSET_LIST) {
      const tick = liveMarketStreamer.getLatestTick(sym);
      if (tick) {
        ws.send(JSON.stringify({event: 'live_tick', data: tick, ts: Math.floor(Date.now() / 1000)}));
      }
    }
  });

  // Health & status endpoint (no secrets exposed)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'LomsTrade AI',
      mode: 'ANALYSIS_ONLY',
      orderExecutionEnabled: false,
      deriv: derivConnector.getStatus(),
      liveStream: liveMarketStreamer.getStatus(),
      aiConfigured: {
        openai: Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 10),
        gemini: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10),
      },
      instruments: Object.values(INSTRUMENTS),
      timeframes: TIMEFRAMES,
    });
  });

  // Primary quantitative market analysis endpoint
  app.get('/api/market/analyze', async (req, res) => {
    const symbol = req.query.symbol;
    const timeframe = req.query.timeframe;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    if (!isValidSymbol(symbol) || !isValidTimeframe(timeframe)) {
      res.status(400).json({error: 'Paramètres symbol ou timeframe invalides.'});
      return;
    }

    try {
      const {candles, packet} = await buildQuantitativePacket(symbol, timeframe, forceRefresh);
      const mt5 = compareWithMT5(symbol, timeframe, packet.lastClosedCandle || packet.formingCandle);
      evaluatePacketForAlerts(packet);
      const obsPrice = packet.formingCandle?.close ?? packet.lastClosedCandle?.close ?? null;
      evaluateAlarms(symbol, obsPrice, packet.globalConcordanceScore);

      if (candles.length === 0) {
        res.status(503).json({
          error: 'Flux indisponible — aucune donnée historique ou temps réel disponible pour cet actif.',
          packet,
          mt5,
          candles: [],
        });
        return;
      }

      res.json({
        candles,
        packet,
        mt5,
      });
    } catch (err) {
      const msg = (err as Error).message;
      logServerError('api_market_analyze', msg);
      res.status(503).json({error: `Service de marché temporairement indisponible : ${msg}`});
    }
  });

  // Optional client-side Deriv WebSocket relay (allows Android/browser IP to push verified Deriv candles for ANY asset)
  app.post('/api/market/deriv-relay', (req, res) => {
    const {symbol, timeframe, candles} = req.body as {
      symbol?: unknown;
      timeframe?: unknown;
      candles?: unknown;
    };
    if (!isValidAnySymbol(symbol) || !isValidTimeframe(timeframe) || !Array.isArray(candles)) {
      res.status(400).json({error: 'Charge utile relais Deriv invalide.'});
      return;
    }
    const validCandles: Candle[] = candles
      .filter((c): c is Candle => {
        return (
          c &&
          typeof c.time === 'number' &&
          typeof c.open === 'number' &&
          typeof c.high === 'number' &&
          typeof c.low === 'number' &&
          typeof c.close === 'number'
        );
      })
      .slice(-300);

    marketDataManager.ingestClientDerivCandles(symbol, timeframe, validCandles);
    if (validCandles.length > 0) {
      const latest = validCandles[validCandles.length - 1];
      evaluateAlarms(symbol, latest.close);
    }
    res.json({ok: true, ingested: validCandles.length});
  });

  // Quantitative analysis for ANY Deriv symbol (Forex, Commodities, Crypto, Indices, Synthetics) from live client candles
  app.post('/api/market/analyze-custom', (req, res) => {
    const {symbol, timeframe, candles} = req.body as {
      symbol?: unknown;
      timeframe?: unknown;
      candles?: unknown;
    };
    if (!isValidAnySymbol(symbol) || !isValidTimeframe(timeframe) || !Array.isArray(candles)) {
      res.status(400).json({error: 'Paramètres symbol, timeframe ou candles invalides.'});
      return;
    }
    const validCandles: Candle[] = candles
      .filter((c): c is Candle => {
        return (
          Boolean(c) &&
          typeof c.time === 'number' &&
          typeof c.open === 'number' &&
          typeof c.high === 'number' &&
          typeof c.low === 'number' &&
          typeof c.close === 'number'
        );
      })
      .slice(-300);

    try {
      const {candles: normalized, packet} = buildPacketFromCandles(symbol, timeframe, validCandles);
      const mt5 = compareWithMT5(symbol, timeframe, packet.lastClosedCandle || packet.formingCandle);
      res.json({candles: normalized, packet, mt5});
    } catch (err) {
      res.status(500).json({error: `Erreur calcul quantitatif : ${(err as Error).message}`});
    }
  });

  // Server-side AI Synthesis endpoint (single coherent multi-TF packet or custom Deriv candles)
  app.post('/api/ai/synthesize', async (req, res) => {
    const {symbol, timeframe, candles} = req.body as {
      symbol?: unknown;
      timeframe?: unknown;
      candles?: unknown;
    };
    if (!isValidAnySymbol(symbol) || !isValidTimeframe(timeframe)) {
      res.status(400).json({error: 'Paramètres symbol ou timeframe invalides.'});
      return;
    }

    try {
      let packet;
      if (isValidSymbol(symbol)) {
        const built = await buildQuantitativePacket(symbol, timeframe, false);
        packet = built.packet;
      } else if (Array.isArray(candles)) {
        const validCandles: Candle[] = candles
          .filter((c): c is Candle => {
            return (
              Boolean(c) &&
              typeof c.time === 'number' &&
              typeof c.open === 'number' &&
              typeof c.high === 'number' &&
              typeof c.low === 'number' &&
              typeof c.close === 'number'
            );
          })
          .slice(-300);
        packet = buildPacketFromCandles(symbol, timeframe, validCandles).packet;
      } else {
        res.status(400).json({error: 'Bougies requises pour analyser un actif personnalisé.'});
        return;
      }

      if (packet.quality.closedCandleCount < 15) {
        res.status(503).json({
          error: 'Données clôturées insuffisantes pour exécuter une synthèse IA fiable.',
        });
        return;
      }
      const {items: news} = await getVerifiedNews(false);
      const mt5 = compareWithMT5(symbol, timeframe, packet.lastClosedCandle || packet.formingCandle);
      const synthesis = await runAIInterpretation(packet, news, mt5);
      traceLogger.record({
        category: 'SIGNAL',
        action: 'SYNTHESE_IA_GENEREE',
        details: `${symbol} ${timeframe} · Décision ${synthesis.decision} (${synthesis.confianceStructurelle}/100)`,
        symbol,
        severity: 'SUCCESS',
      });

      res.json({synthesis});
    } catch (err) {
      const msg = (err as Error).message;
      logServerError('api_ai_synthesize', msg);
      res.status(503).json({error: `Moteur d'interprétation IA indisponible : ${msg}`});
    }
  });

  // Alerts endpoints
  app.get('/api/alerts', (req, res) => {
    const statusParam = req.query.status as string | undefined;
    const symbolParam = req.query.symbol;
    const validStatus =
      statusParam === 'ACTIVE' || statusParam === 'PENDING_CONFIRMATION' || statusParam === 'ARCHIVED'
        ? statusParam
        : undefined;
    const validSymbol = isValidSymbol(symbolParam) ? symbolParam : undefined;
    res.json({alerts: listAlerts(validStatus, validSymbol)});
  });

  app.post('/api/alerts/scan', async (_req, res) => {
    try {
      const created = await scanAllMarketsForAlerts();
      res.json({createdCount: created.length, alerts: listAlerts()});
    } catch (err) {
      res.status(503).json({error: (err as Error).message});
    }
  });

  app.patch('/api/alerts/:id/status', (req, res) => {
    const {id} = req.params;
    const {status} = req.body as {status?: string};
    if (status !== 'ACTIVE' && status !== 'PENDING_CONFIRMATION' && status !== 'ARCHIVED') {
      res.status(400).json({error: 'Statut alerte invalide.'});
      return;
    }
    const updated = updateAlertStatus(id, status);
    if (!updated) {
      res.status(404).json({error: 'Alerte introuvable.'});
      return;
    }
    res.json({ok: true});
  });

  // Real-time Macro & Political Risk Pulse (used by Autonomous Trader & UI)
  app.get('/api/macro/pulse', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      const pulse = await getMacroRiskPulse(force);
      res.json(pulse);
    } catch (err) {
      res.status(503).json({error: (err as Error).message});
    }
  });

  // Verified Fundamental News & Live Economic/Political Calendar
  app.get('/api/news', async (req, res) => {
    const force = req.query.refresh === '1';
    const symbolParam = req.query.symbol;
    const [newsData, calData, macroPulse] = await Promise.all([
      getVerifiedNews(force),
      getLiveMacroCalendar(force),
      getMacroRiskPulse(false),
    ]);

    const filteredNews = isValidSymbol(symbolParam)
      ? newsData.items.filter((n) => n.affectedAssets.includes(symbolParam))
      : newsData.items;

    const filteredCal = isValidSymbol(symbolParam)
      ? calData.events.filter((e) => e.affectedAssets.includes(symbolParam))
      : calData.events;

    res.json({
      news: filteredNews,
      calendar: filteredCal,
      macroPulse,
      feedErrors: newsData.feedErrors,
      lastFetchedAt: newsData.lastFetchedAt,
    });
  });

  // Journal, Forecasts, Multi-Asset Performance Trends & Isolated Performance Stats (ALL Deriv assets)
  app.get('/api/journal/overview', async (req, res) => {
    const symbolParam = req.query.symbol;
    const timeframeParam = req.query.timeframe;
    const validSymbol =
      typeof symbolParam === 'string' && symbolParam !== 'ALL' && isValidAnySymbol(symbolParam)
        ? symbolParam
        : undefined;
    const validTf = isValidTimeframe(timeframeParam) ? timeframeParam : undefined;

    await evaluatePendingForecasts().catch(() => 0);

    const availableSymbols = listActiveForecastSymbols();
    const allAssetSummaries = getMultiAssetJournalSummary();
    const trendAsset: AssetSymbol = validSymbol || 'ALL';
    const trendsMap: Record<string, ReturnType<typeof getPerformanceTrends>> = {
      BTCUSD: getPerformanceTrends('BTCUSD', validTf),
      XAUUSD: getPerformanceTrends('XAUUSD', validTf),
      EURUSD: getPerformanceTrends('EURUSD', validTf),
    };
    if (validSymbol && !(validSymbol in trendsMap)) {
      trendsMap[validSymbol] = getPerformanceTrends(validSymbol, validTf);
    }
    const globalTrend = getPerformanceTrends(validSymbol || 'ALL', validTf);

    res.json({
      performance: getIsolatedPerformanceStats(validSymbol),
      trends: trendsMap,
      globalTrend,
      allAssetSummaries,
      availableSymbols,
      trendAsset,
      forecasts: listForecasts(validSymbol, validTf, 100),
      analyses: listAnalysesHistory(validSymbol, 40),
      autoTrades: autoTraderEngine.listTrades(60),
    });
  });

  // Persistent Trade Accounting & Multi-Period Percentage Analytics (Hour -> Year)
  app.post('/api/ledger/sync', (req, res) => {
    const body = req.body as {
      trades?: unknown;
      modeFilter?: unknown;
      referenceBalanceUsd?: unknown;
    };
    if (!Array.isArray(body.trades)) {
      res.status(400).json({error: 'Tableau trades requis.'});
      return;
    }

    const sanitized: TradeLedgerRecord[] = body.trades
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => {
        const buyPrice = Number(item.buyPrice ?? 0);
        const sellPrice = Number(item.sellPrice ?? 0);
        const profit = Number.isFinite(Number(item.profit)) ? Number(item.profit) : sellPrice - buyPrice;
        const contractId = Number(item.contractId ?? 0);
        const accountId = String(item.accountId || 'DEFAULT').slice(0, 48);
        const sellTime = Number(item.sellTime ?? Math.floor(Date.now() / 1000));
        return {
          id: String(item.id || `${accountId}_${contractId}`).slice(0, 80),
          accountId,
          accountMode: (item.accountMode === 'REAL' ? 'REAL' : 'DEMO') as 'REAL' | 'DEMO',
          contractId,
          symbol: String(item.symbol || 'UNKNOWN').slice(0, 40),
          contractType: String(item.contractType || 'TRADE').slice(0, 32),
          buyPrice: Number.isFinite(buyPrice) ? buyPrice : 0,
          sellPrice: Number.isFinite(sellPrice) ? sellPrice : 0,
          profit: Number.isFinite(profit) ? profit : 0,
          purchaseTime: Number(item.purchaseTime ?? sellTime),
          sellTime,
          shortcode: typeof item.shortcode === 'string' ? item.shortcode.slice(0, 120) : '',
          longcode: typeof item.longcode === 'string' ? item.longcode.slice(0, 260) : '',
        };
      })
      .filter((t) => Number.isFinite(t.contractId) && t.contractId > 0 && t.sellTime > 0)
      .slice(0, 200);

    const upserted = upsertLedgerTrades(sanitized);
    const mode =
      body.modeFilter === 'REAL' || body.modeFilter === 'DEMO' ? body.modeFilter : 'ALL';
    const refBal = Number(body.referenceBalanceUsd);
    const analytics = getLedgerAnalytics(mode, Number.isFinite(refBal) ? refBal : 0);
    res.json({ok: true, upserted, analytics});
  });

  app.get('/api/ledger/analytics', (req, res) => {
    const modeParam = req.query.mode;
    const mode: 'ALL' | 'REAL' | 'DEMO' =
      modeParam === 'REAL' || modeParam === 'DEMO' ? modeParam : 'ALL';
    const balanceNum = Number(req.query.balance);
    const referenceBalanceUsd = Number.isFinite(balanceNum) && balanceNum > 0 ? balanceNum : 0;
    res.json(getLedgerAnalytics(mode, referenceBalanceUsd));
  });

  // Persistent Price & Concordance Alarms
  app.get('/api/alarms', (req, res) => {
    const sym = isValidSymbol(req.query.symbol) ? req.query.symbol : undefined;
    res.json({alarms: listPriceAlarms(sym)});
  });

  app.post('/api/alarms', (req, res) => {
    const {symbol, condition, targetValue, note} = req.body as {
      symbol?: unknown;
      condition?: unknown;
      targetValue?: unknown;
      note?: unknown;
    };
    const validCond: AlarmCondition[] = ['PRICE_ABOVE', 'PRICE_BELOW', 'CONCORDANCE_ABOVE'];
    if (
      !isValidSymbol(symbol) ||
      typeof condition !== 'string' ||
      !validCond.includes(condition as AlarmCondition) ||
      typeof targetValue !== 'number' ||
      !Number.isFinite(targetValue)
    ) {
      res.status(400).json({error: 'Paramètres alarme invalides.'});
      return;
    }
    const alarm = createAlarm(symbol, condition as AlarmCondition, targetValue, typeof note === 'string' ? note : '');
    res.status(201).json({alarm});
  });

  app.patch('/api/alarms/:id', (req, res) => {
    const {enabled} = req.body as {enabled?: unknown};
    if (typeof enabled !== 'boolean') {
      res.status(400).json({error: 'Champ enabled requis.'});
      return;
    }
    const ok = toggleAlarm(req.params.id, enabled);
    if (!ok) {
      res.status(404).json({error: 'Alarme introuvable.'});
      return;
    }
    res.json({ok: true});
  });

  app.post('/api/alarms/:id/ack', (req, res) => {
    const ok = acknowledgeAlarm(req.params.id);
    if (!ok) {
      res.status(404).json({error: 'Alarme introuvable.'});
      return;
    }
    res.json({ok: true});
  });

  app.delete('/api/alarms/:id', (req, res) => {
    const ok = deleteAlarm(req.params.id);
    if (!ok) {
      res.status(404).json({error: 'Alarme introuvable.'});
      return;
    }
    res.json({ok: true});
  });

  // Optional Windows Python MT5 Connector endpoints (Read-only comparison, ZERO order execution)
  app.post('/api/mt5/candles', (req, res) => {
    const expectedSecret = APP_CONFIG.mt5BridgeSecret;
    if (expectedSecret) {
      const provided = String(req.headers['x-mt5-secret'] || '');
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({error: 'Secret MT5 invalide.'});
        return;
      }
    }
    const body = req.body as {candles?: MT5CandleInput[]};
    if (!Array.isArray(body.candles) || body.candles.length === 0) {
      res.status(400).json({error: 'Tableau candles MT5 requis.'});
      return;
    }
    const sanitized = body.candles.filter(
      (c) => isValidSymbol(c.symbol) && isValidTimeframe(c.timeframe) && Number.isFinite(c.close)
    );
    const count = ingestMT5Candles(sanitized);
    res.json({ok: true, ingested: count});
  });

  app.get('/api/mt5/compare', async (req, res) => {
    const symbol = req.query.symbol;
    const timeframe = req.query.timeframe;
    if (!isValidSymbol(symbol) || !isValidTimeframe(timeframe)) {
      res.status(400).json({error: 'Paramètres invalides.'});
      return;
    }
    try {
      const {candles} = await marketDataManager.getCandles(symbol, timeframe);
      const last = candles.length > 0 ? candles[candles.length - 1] : null;
      res.json(compareWithMT5(symbol, timeframe, last));
    } catch {
      res.json(compareWithMT5(symbol, timeframe, null));
    }
  });

  // Automated Demo & Real Trading (Deriv + AI >= 80% Position Validator)
  app.get('/api/auto-trade/status', (_req, res) => {
    res.json(autoTraderEngine.getStatus());
  });

  app.post('/api/auto-trade/toggle', (req, res) => {
    const {enabled} = req.body as {enabled?: unknown};
    autoTraderEngine.toggle(typeof enabled === 'boolean' ? enabled : undefined);
    res.json(autoTraderEngine.getStatus());
  });

  app.get('/api/auto-trade/trades', (_req, res) => {
    res.json({trades: autoTraderEngine.listTrades(50)});
  });

  app.get('/api/auto-trade/evaluations', (_req, res) => {
    res.json({evaluations: listRecentEvaluations(30)});
  });

  app.get('/api/auto-trade/lessons', (req, res) => {
    const sym = typeof req.query.symbol === 'string' ? req.query.symbol : 'BTCUSD';
    const dir = req.query.direction === 'SELL' ? 'SELL' : 'BUY';
    const {lessons, sameDirectionLossesRecent, warningText} = getRelevantLossLessons(sym, dir, 15);
    res.json({lessons, sameDirectionLossesRecent, warningText});
  });

  app.post('/api/auto-trade/analyze-positions', async (req, res) => {
    const body = req.body as {
      candidates?: unknown;
      accountMode?: unknown;
      openPositions?: unknown;
    };

    if (!Array.isArray(body.candidates) || body.candidates.length === 0) {
      res.status(400).json({error: 'Ajoutez au moins une position possible à analyser.'});
      return;
    }

    const accountMode: 'DEMO' | 'REAL' = body.accountMode === 'REAL' ? 'REAL' : 'DEMO';

    const openPositions: OpenPositionRef[] = Array.isArray(body.openPositions)
      ? body.openPositions
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .slice(0, 30)
          .map((p) => ({
            symbol: String(p.symbol || '').slice(0, 32),
            direction: (p.direction === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL',
            source: String(p.source || 'Position ouverte Deriv').slice(0, 80),
            contractId:
              p.contractId !== null && p.contractId !== undefined && Number.isFinite(Number(p.contractId))
                ? Number(p.contractId)
                : null,
          }))
          .filter((p) => p.symbol.length > 0)
      : [];

    const sanitized: CandidatePositionInput[] = body.candidates
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .slice(0, 10)
      .map((c, idx) => ({
        id: typeof c.id === 'string' && c.id ? c.id.slice(0, 64) : `cand_${idx + 1}`,
        symbol: String(c.symbol || 'BTCUSD').slice(0, 32),
        displayName: typeof c.displayName === 'string' ? c.displayName.slice(0, 64) : undefined,
        direction: c.direction === 'SELL' ? 'SELL' : 'BUY',
        timeframe: isValidTimeframe(c.timeframe) ? c.timeframe : 'M15',
        stakeUsd: Math.max(0.35, Number(c.stakeUsd) || 5),
        executionMode: c.executionMode === 'RISE_FALL_OPTIONS' ? 'RISE_FALL_OPTIONS' : 'MULTIPLIER_SL_TP',
        multiplier: Number.isFinite(Number(c.multiplier)) ? Number(c.multiplier) : 100,
        desiredEntryPrice:
          c.desiredEntryPrice !== null && c.desiredEntryPrice !== undefined && Number.isFinite(Number(c.desiredEntryPrice))
            ? Number(c.desiredEntryPrice)
            : null,
        desiredStopLoss:
          c.desiredStopLoss !== null && c.desiredStopLoss !== undefined && Number.isFinite(Number(c.desiredStopLoss))
            ? Number(c.desiredStopLoss)
            : null,
        desiredTakeProfit:
          c.desiredTakeProfit !== null && c.desiredTakeProfit !== undefined && Number.isFinite(Number(c.desiredTakeProfit))
            ? Number(c.desiredTakeProfit)
            : null,
        userNote: typeof c.userNote === 'string' ? c.userNote.slice(0, 240) : undefined,
        clientCandles: Array.isArray(c.clientCandles) ? (c.clientCandles as CandidatePositionInput['clientCandles'])?.slice(-160) : undefined,
        clientSpotPrice:
          c.clientSpotPrice !== null && c.clientSpotPrice !== undefined && Number.isFinite(Number(c.clientSpotPrice))
            ? Number(c.clientSpotPrice)
            : null,
      }));

    if (sanitized.length === 0) {
      res.status(400).json({error: 'Aucune position valide fournie.'});
      return;
    }

    try {
      const evaluations = await analyzeCandidatePositions(sanitized, accountMode, openPositions);
      res.json({evaluations});
    } catch (err) {
      const msg = (err as Error).message;
      logServerError('api_auto_trade_analyze_positions', msg);
      res.status(503).json({error: `Analyse IA impossible : ${msg}`});
    }
  });

  app.post('/api/auto-trade/record', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const evaluationId = typeof body.evaluationId === 'string' ? body.evaluationId : undefined;
    const executionStatus =
      body.executionStatus === 'TRIGGERED' ||
      body.executionStatus === 'EXECUTION_FAILED' ||
      body.executionStatus === 'SKIPPED_UNDER_80'
        ? body.executionStatus
        : 'TRIGGERED';
    const contractId =
      body.contractId !== null && body.contractId !== undefined && Number.isFinite(Number(body.contractId))
        ? Number(body.contractId)
        : null;
    const executionMessage = typeof body.executionMessage === 'string' ? body.executionMessage.slice(0, 300) : '';

    if (evaluationId) {
      updateEvaluationExecutionStatus(evaluationId, executionStatus, contractId, executionMessage);
    }

    if (executionStatus !== 'TRIGGERED') {
      res.json({ok: true});
      return;
    }

    const trade = autoTraderEngine.recordAITrade({
      symbol: String(body.symbol || 'BTCUSD').slice(0, 32),
      timeframe: isValidTimeframe(body.timeframe) ? body.timeframe : 'M15',
      direction: body.direction === 'SELL' ? 'SELL' : 'BUY',
      accountMode: body.accountMode === 'REAL' ? 'REAL' : 'DEMO',
      entryPrice: Number(body.entryPrice) || 0,
      stopLoss: Number(body.stopLoss) || 0,
      takeProfit: Number(body.takeProfit) || 0,
      stake: Math.max(0.35, Number(body.stake) || 5),
      riskAmount: Math.max(0.35, Number(body.riskAmount) || Number(body.stake) || 5),
      winRatePct: Math.max(0, Math.min(100, Number(body.winRatePct) || 80)),
      explanation: String(body.explanation || '').slice(0, 1200),
      contractId,
      source: typeof body.source === 'string' ? body.source.slice(0, 100) : undefined,
    });

    traceLogger.record({
      category: 'TRADING',
      action: 'ORDRE_EXECUTE',
      details: `${trade.symbol} ${trade.direction} · Mise $${trade.stake} (${trade.accountMode})${contractId ? ` · Contrat #${contractId}` : ''}`,
      symbol: trade.symbol,
      severity: 'SUCCESS',
    });

    res.json({ok: true, trade});
  });

  app.post('/api/auto-trade/trades/:id/close', (req, res) => {
    const body = (req.body || {}) as {
      closePrice?: unknown;
      pnl?: unknown;
      status?: unknown;
    };
    const closePrice =
      body.closePrice !== null && body.closePrice !== undefined && Number.isFinite(Number(body.closePrice))
        ? Number(body.closePrice)
        : undefined;
    const pnl =
      body.pnl !== null && body.pnl !== undefined && Number.isFinite(Number(body.pnl))
        ? Number(body.pnl)
        : undefined;
    const status: AutoTradeRecord['status'] | undefined =
      body.status === 'CLOSED_TP' || body.status === 'CLOSED_SL' || body.status === 'CLOSED_MANUAL'
        ? body.status
        : undefined;

    const updated = autoTraderEngine.closeTradeManually(req.params.id, {closePrice, pnl, status});
    if (!updated) {
      res.status(404).json({error: 'Position introuvable dans le journal.'});
      return;
    }
    res.json({ok: true, trade: updated, status: autoTraderEngine.getStatus()});
  });

  app.post('/api/auto-trade/settle', (req, res) => {
    const body = req.body as {
      tradeId?: unknown;
      contractId?: unknown;
      status?: unknown;
      pnl?: unknown;
      closePrice?: unknown;
    };
    const status: AutoTradeRecord['status'] =
      body.status === 'CLOSED_TP' || body.status === 'CLOSED_SL' || body.status === 'CLOSED_MANUAL'
        ? body.status
        : 'CLOSED_MANUAL';
    const pnl = Number.isFinite(Number(body.pnl)) ? Number(body.pnl) : 0;
    const closePrice =
      body.closePrice !== null && body.closePrice !== undefined && Number.isFinite(Number(body.closePrice))
        ? Number(body.closePrice)
        : null;

    if (typeof body.tradeId === 'string' && body.tradeId.trim().length > 0) {
      const updated = autoTraderEngine.closeTradeManually(body.tradeId.trim(), {
        closePrice,
        pnl,
        status,
      });
      res.json({ok: Boolean(updated), trade: updated});
      return;
    }

    const contractId = Number(body.contractId);
    if (!Number.isFinite(contractId) || contractId <= 0) {
      res.status(400).json({error: 'contractId ou tradeId invalide.'});
      return;
    }

    autoTraderEngine.updateTradeSettlement(contractId, status, pnl, closePrice);
    res.json({ok: true});
  });

  // Public Live Chat endpoints (5m single-winner AI slot + 10m real-user cooldown)
  app.get('/api/public-chat/messages', (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim().slice(0, 128) : '';
    const nowMs = Date.now();
    res.json({
      messages: publicChatService.listMessages(80),
      nextAiSlotAtMs: publicChatService.getNextAiSlotAtMs(nowMs),
      serverNowMs: nowMs,
      cooldownRemainingSec: uid ? publicChatService.getUserCooldownRemainingSec(uid, nowMs) : 0,
    });
  });

  app.post('/api/public-chat/messages', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const senderUid = typeof body.senderUid === 'string' ? body.senderUid.trim() : '';
    const senderName = typeof body.senderName === 'string' ? body.senderName.trim() : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const symbol = typeof body.symbol === 'string' ? body.symbol.trim() : 'BTCUSD';
    const action = body.action === 'BUY' || body.action === 'SELL' ? body.action : 'CHAT';

    if (!senderUid || !senderName || !content) {
      res.status(400).json({error: 'Un compte utilisateur réel connecté et un message valide sont requis.'});
      return;
    }

    const validCats: MarketAssetCategory[] = ['SYNTHETIC', 'FOREX', 'COMMODITIES', 'CRYPTO', 'INDICES'];
    const assetCategory =
      typeof body.assetCategory === 'string' && validCats.includes(body.assetCategory as MarketAssetCategory)
        ? (body.assetCategory as MarketAssetCategory)
        : undefined;

    const result = publicChatService.postHumanMessage({
      senderUid,
      senderName,
      accountBadge: typeof body.accountBadge === 'string' ? body.accountBadge : undefined,
      avatar: typeof body.avatar === 'string' ? body.avatar : undefined,
      content,
      symbol,
      assetCategory,
      pastReasoning: typeof body.pastReasoning === 'string' ? body.pastReasoning : undefined,
      presentContext: typeof body.presentContext === 'string' ? body.presentContext : undefined,
      futureOutlook: typeof body.futureOutlook === 'string' ? body.futureOutlook : undefined,
      action,
      signalType: typeof body.signalType === 'string' ? body.signalType : undefined,
      entryPrice: typeof body.entryPrice === 'number' ? body.entryPrice : null,
      targetPrice: typeof body.targetPrice === 'number' ? body.targetPrice : null,
      stopLoss: typeof body.stopLoss === 'number' ? body.stopLoss : null,
      winRate: typeof body.winRate === 'number' ? body.winRate : 89.5,
    });

    if (result.ok === false) {
      res.status(result.status).json({error: result.error, retryAfterSec: result.retryAfterSec});
      return;
    }

    res.status(201).json({
      ok: true,
      message: result.message,
      cooldownRemainingSec: 600,
    });
  });

  app.post('/api/public-chat/messages/:id/vote', (req, res) => {
    const vote = req.body?.vote === 'DOWN' ? 'DOWN' : 'UP';
    const updated = publicChatService.voteMessage(req.params.id, vote);
    if (!updated) {
      res.status(404).json({error: 'Message introuvable.'});
      return;
    }
    res.json({ok: true, message: updated});
  });

  // Search Signals, Real Users & AI Bots + Detailed Performance Profile + Subscriptions
  app.get('/api/profiles/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const type =
      req.query.type === 'AI_BOT' || req.query.type === 'HUMAN' || req.query.type === 'ALL'
        ? req.query.type
        : 'ALL';
    const asset = typeof req.query.asset === 'string' ? req.query.asset : undefined;
    res.json(searchProfiles({query: q, type, asset}));
  });

  app.get('/api/profiles/:targetUid', (req, res) => {
    const targetUid = String(req.params.targetUid || '').trim().slice(0, 128);
    const subscriberUid =
      typeof req.query.subscriberUid === 'string' ? req.query.subscriberUid.trim().slice(0, 128) : undefined;
    const profile = getProfileDetails(targetUid, subscriberUid);
    if (!profile) {
      res.status(404).json({error: 'Profil trader ou IA introuvable.'});
      return;
    }
    res.json({profile});
  });

  app.get('/api/subscriptions', async (req, res) => {
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    const subscriberUid =
      verified?.uid ||
      (typeof req.query.subscriberUid === 'string' ? req.query.subscriberUid.trim().slice(0, 128) : '');
    if (!subscriberUid) {
      res.json({subscriptions: []});
      return;
    }
    res.json({subscriptions: listSubscriptions(subscriberUid)});
  });

  app.post('/api/subscriptions', async (req, res) => {
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    const body = (req.body || {}) as Record<string, unknown>;
    const subscriberUid =
      verified?.uid ||
      (typeof body.subscriberUid === 'string' ? body.subscriberUid.trim().slice(0, 128) : '');
    const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim().slice(0, 128) : '';
    const targetName = typeof body.targetName === 'string' ? body.targetName.trim().slice(0, 128) : targetUid;
    const targetType = body.targetType === 'HUMAN' ? 'HUMAN' : 'AI_BOT';
    const notifyAll = body.notifyAll !== false;

    if (!subscriberUid || !targetUid) {
      res.status(400).json({error: 'subscriberUid et targetUid requis.'});
      return;
    }

    const subscription = upsertSubscription({
      subscriberUid,
      targetUid,
      targetName,
      targetType,
      notifyAll,
    });
    broadcast('subscription_updated', {action: 'UPSERT', subscription});
    res.status(201).json({ok: true, subscription});
  });

  app.delete('/api/subscriptions/:targetUid', async (req, res) => {
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    const subscriberUid =
      verified?.uid ||
      (typeof req.query.subscriberUid === 'string' ? req.query.subscriberUid.trim().slice(0, 128) : '');
    const targetUid = String(req.params.targetUid || '').trim().slice(0, 128);
    if (!subscriberUid || !targetUid) {
      res.status(400).json({error: 'subscriberUid et targetUid requis.'});
      return;
    }
    const removed = removeSubscription(subscriberUid, targetUid);
    broadcast('subscription_updated', {action: 'DELETE', subscriberUid, targetUid});
    res.json({ok: true, removed});
  });

  // Real-time persistent Activity & Movement Audit Trail
  app.get('/api/traces', (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim().slice(0, 128) : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category.trim().slice(0, 32) : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : undefined;
    const limitNum = Number(req.query.limit);
    const limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.min(200, limitNum) : 100;

    res.json({
      traces: traceLogger.listTraces({uid, category, search, limit}),
      stats: traceLogger.getSummaryStats(),
    });
  });

  app.post('/api/traces', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const tokenUser = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    const uid = tokenUser?.uid || (typeof body.uid === 'string' ? body.uid.trim().slice(0, 128) : 'visitor');
    const actorName = tokenUser?.email
      ? String(body.actorName || tokenUser.displayName || tokenUser.email).slice(0, 128)
      : String(body.actorName || 'Visiteur').slice(0, 128);
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    const details = typeof body.details === 'string' ? body.details.trim() : '';
    if (!action || !details) {
      res.status(400).json({error: 'action et details requis.'});
      return;
    }

    const trace = traceLogger.record({
      id: typeof body.id === 'string' ? body.id : undefined,
      uid,
      actorName,
      category: (typeof body.category === 'string' ? body.category : 'NAVIGATION') as ActivityTraceCategory,
      action,
      details,
      symbol: typeof body.symbol === 'string' ? body.symbol : undefined,
      severity: (typeof body.severity === 'string' ? body.severity : 'INFO') as ActivityTraceSeverity,
      metadata: body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, unknown>) : undefined,
    });

    res.status(201).json({ok: true, trace});
  });

  // Helper for HttpOnly SameSite=None Partitioned session cookies & CSRF validation
  const setLocalSessionCookie = (res: express.Response, req: express.Request, token: string) => {
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    const maxAgeSec = 7 * 24 * 60 * 60;
    const attrs = isHttps
      ? `Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
      : `Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
    res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
  };

  const clearLocalSessionCookie = (res: express.Response, req: express.Request) => {
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    const attrs = isHttps
      ? 'Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
      : 'Path=/; Max-Age=0; HttpOnly; SameSite=Lax';
    res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${attrs}`);
  };

  const verifyCookieCsrfIfNeeded = (req: express.Request): boolean => {
    if (req.headers.authorization?.startsWith('Bearer ')) return true;
    if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (!originHeader || !expectedHost) return false;
    try {
      const originHost = new URL(originHeader).host;
      return originHost === expectedHost;
    } catch {
      return false;
    }
  };

  // Server-backed Email/Password Account Authentication (works independently of Firebase Console domain/provider toggles)
  app.get('/api/auth/session', async (req, res) => {
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified || verified.provider !== 'local') {
      res.json({authenticated: false, user: null});
      return;
    }
    const localUser = securityVault.getLocalUserByUid(verified.uid);
    if (!localUser) {
      clearLocalSessionCookie(res, req);
      res.json({authenticated: false, user: null});
      return;
    }
    const freshToken = issueLocalSessionToken(localUser);
    res.json({authenticated: true, user: localUser, token: freshToken});
  });

  app.post('/api/auth/register', (req, res) => {
    const body = (req.body || {}) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
      antiPhishingHint?: unknown;
      pin?: unknown;
    };
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName : '';

    const reg = securityVault.registerLocalUser({email, password, displayName});
    if (reg.ok === false) {
      res.status(reg.statusCode).json({error: reg.error});
      return;
    }

    const antiPhishingHint = typeof body.antiPhishingHint === 'string' ? body.antiPhishingHint.trim() : '';
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (antiPhishingHint || /^\d{6}$/.test(pin)) {
      securityVault.configureVault({
        uid: reg.user.uid,
        actorName: reg.user.displayName,
        emailVerified: true,
        pin: /^\d{6}$/.test(pin) ? pin : undefined,
        antiPhishingHint,
      });
    }

    setLocalSessionCookie(res, req, reg.token);
    res.status(201).json({ok: true, user: reg.user, token: reg.token});
  });

  app.post('/api/auth/login', (req, res) => {
    const body = (req.body || {}) as {email?: unknown; password?: unknown};
    const email = typeof body.email === 'string' ? body.email : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const result = securityVault.loginLocalUser({email, password});
    if (result.ok === false) {
      res.status(result.statusCode).json({error: result.error});
      return;
    }

    setLocalSessionCookie(res, req, result.token);
    res.json({ok: true, user: result.user, token: result.token});
  });

  app.post('/api/auth/change-password', async (req, res) => {
    if (!verifyCookieCsrfIfNeeded(req)) {
      res.status(403).json({error: 'Vérification CSRF requise.'});
      return;
    }
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified || verified.provider !== 'local') {
      res.status(401).json({error: 'Session email authentifiée requise.'});
      return;
    }
    const body = (req.body || {}) as {currentPassword?: unknown; newPassword?: unknown};
    const result = securityVault.changeLocalPassword({
      uid: verified.uid,
      currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
      newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
    });
    if (result.ok === false) {
      res.status(result.statusCode).json({error: result.error});
      return;
    }
    res.json({ok: true});
  });

  app.post('/api/auth/logout', (req, res) => {
    clearLocalSessionCookie(res, req);
    res.json({ok: true});
  });

  // Cryptographically authenticated Account Security Vault (Anti-Scam PIN + Anti-Phishing)
  app.get('/api/security/status', async (req, res) => {
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified) {
      res.status(401).json({error: 'Authentification requise.'});
      return;
    }
    res.json({status: securityVault.getStatus(verified.uid, verified.emailVerified)});
  });

  app.post('/api/security/auth-event', async (req, res) => {
    if (!verifyCookieCsrfIfNeeded(req)) {
      res.status(403).json({error: 'Vérification CSRF requise.'});
      return;
    }
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified) {
      res.status(401).json({error: 'Authentification requise.'});
      return;
    }
    const actorName = String(req.body?.actorName || verified.displayName || verified.email || verified.uid).slice(0, 128);
    securityVault.recordAuthEvent(verified.uid, actorName, verified.emailVerified);
    res.json({ok: true, status: securityVault.getStatus(verified.uid, verified.emailVerified)});
  });

  app.post('/api/security/vault', async (req, res) => {
    if (!verifyCookieCsrfIfNeeded(req)) {
      res.status(403).json({error: 'Vérification CSRF requise.'});
      return;
    }
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified) {
      res.status(401).json({error: 'Authentification requise.'});
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : undefined;
    const antiPhishingHint =
      typeof req.body?.antiPhishingHint === 'string' ? req.body.antiPhishingHint.trim() : undefined;
    const actorName = String(req.body?.actorName || verified.displayName || verified.email || verified.uid).slice(0, 128);

    const result = securityVault.configureVault({
      uid: verified.uid,
      actorName,
      emailVerified: verified.emailVerified,
      pin,
      antiPhishingHint,
    });

    if (result.ok === false) {
      res.status(400).json({error: result.error});
      return;
    }
    res.json({ok: true, status: result.status});
  });

  app.post('/api/security/verify-pin', async (req, res) => {
    if (!verifyCookieCsrfIfNeeded(req)) {
      res.status(403).json({error: 'Vérification CSRF requise.'});
      return;
    }
    const verified = await verifyAnyAuthRequest(req.headers.authorization, req.headers.cookie);
    if (!verified) {
      res.status(401).json({error: 'Authentification requise.'});
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const actorName = String(req.body?.actorName || verified.displayName || verified.email || verified.uid).slice(0, 128);
    const result = securityVault.verifyPin({
      uid: verified.uid,
      actorName,
      pin,
      emailVerified: verified.emailVerified,
    });
    res.status(result.ok ? 200 : 400).json(result);
  });

  // Explicit guard: NO real account order execution routes exist anywhere in LomsTrade AI
  app.all('/api/orders*', (_req, res) => {
    res.status(403).json({
      error: "LomsTrade AI est une plateforme d'analyse uniquement. Seul le trading automatique sur compte Démo est autorisé pour les tests.",
    });
  });

  // Search Engine Indexing (robots.txt & dynamic sitemap.xml)
  const resolvePublicBaseUrl = (req: express.Request): string => {
    const envUrl = process.env.APP_URL?.trim();
    if (envUrl && envUrl !== 'MY_APP_URL') {
      return envUrl.replace(/\/+$/, '');
    }
    const proto = req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : req.protocol;
    const host = req.get('host') || `localhost:${APP_CONFIG.port}`;
    return `${proto}://${host}`;
  };

  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const today = new Date().toISOString().slice(0, 10);
    res
      .type('application/xml')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${baseUrl}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>always</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`
      );
  });

  // Vite dev middleware or production static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use('/@vite/client', (req, res, next) => {
      delete req.headers['if-none-match'];
      const origWrite = res.write.bind(res);
      const origEnd = res.end.bind(res);
      const chunks: Buffer[] = [];
      res.write = ((chunk: unknown) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        return true;
      }) as typeof res.write;
      res.end = ((chunk?: unknown) => {
        if (chunk) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const raw = Buffer.concat(chunks).toString('utf8');
        const patched = raw.replace(
          /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
          '/* Vite HMR WebSocket disabled */'
        );
        res.removeHeader('content-length');
        res.removeHeader('etag');
        res.setHeader('content-type', 'application/javascript; charset=utf-8');
        res.write = origWrite;
        res.end = origEnd;
        return origEnd(patched, 'utf8');
      }) as typeof res.end;
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(APP_CONFIG.port, '0.0.0.0', () => {
    console.log(`LomsTrade AI server listening on http://0.0.0.0:${APP_CONFIG.port}`);
  });

  // Periodic background monitoring (every 30s/60s): evaluate pending forecasts + scan alerts
  setInterval(() => {
    evaluatePendingForecasts().catch(() => undefined);
  }, 30_000);

  setInterval(() => {
    scanAllMarketsForAlerts().catch(() => undefined);
    autoTraderEngine.scanAndExecute().catch(() => undefined);
  }, 12_000);

  // Warm initial data gently on startup
  setTimeout(() => {
    Promise.allSettled(ASSET_LIST.map((sym) => marketDataManager.getCandles(sym, 'M15'))).catch(() => undefined);
  }, 1200);
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});

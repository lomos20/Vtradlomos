import crypto from 'crypto';
import {ASSET_LIST, INSTRUMENTS} from '../config.ts';
import {db, logServerError} from '../db/database.ts';
import {AssetSymbol, AutoTradeRecord, QuantitativePacket, Timeframe} from '../../shared/types.ts';
import {
  detectCorrelationConflict,
  getOpenDbPositions,
  getRelevantLossLessons,
  recordLossLesson,
} from './correlation_and_memory.ts';
import {buildQuantitativePacket} from './quantitative_engine.ts';
import {liveMarketStreamer} from './tradingview_feed.ts';
import {getMacroRiskPulse} from './news_monitor.ts';

function computeSimulatedPnl(params: {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  stake: number;
}): number {
  const {direction, entryPrice, currentPrice, stopLoss, takeProfit, stake} = params;
  const riskDist = Math.max(1e-9, Math.abs(entryPrice - stopLoss));
  const rewardDist = Math.max(riskDist * 0.5, Math.abs(takeProfit - entryPrice));
  const maxRr = Math.max(1.0, Math.min(5.2, rewardDist / riskDist));
  const delta = direction === 'BUY' ? currentPrice - entryPrice : entryPrice - currentPrice;

  if (delta <= 0) {
    const lossFrac = Math.min(1.0, Math.abs(delta) / riskDist);
    return Number((-stake * lossFrac).toFixed(2));
  }
  const winFrac = Math.min(maxRr, delta / riskDist);
  return Number((stake * winFrac).toFixed(2));
}

class AutoTraderEngine {
  private enabled = false;
  private demoBalance = 1000.0; // Simulated backend scanner balance (independent from live Deriv wallet)
  private activeSymbolLocks = new Set<string>();

  constructor() {
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS auto_demo_trades (
          id TEXT PRIMARY KEY,
          symbol TEXT NOT NULL,
          timeframe TEXT NOT NULL,
          direction TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'OPEN',
          entry_price REAL NOT NULL,
          stop_loss REAL NOT NULL,
          take_profit REAL NOT NULL,
          stake REAL NOT NULL,
          risk_amount REAL NOT NULL,
          pnl REAL,
          opened_at INTEGER NOT NULL,
          closed_at INTEGER,
          close_price REAL,
          source TEXT NOT NULL,
          account_mode TEXT NOT NULL DEFAULT 'DEMO',
          win_rate_pct INTEGER,
          explanation TEXT,
          contract_id INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_auto_trades_status
          ON auto_demo_trades (status, opened_at DESC);
      `);

      // Restore open locks & cumulative simulated PnL across server restarts
      const openRows = db
        .prepare("SELECT symbol FROM auto_demo_trades WHERE status = 'OPEN'")
        .all() as Array<{symbol: string}>;
      for (const r of openRows) {
        this.activeSymbolLocks.add(r.symbol);
      }

      const pnlSumRow = db
        .prepare(
          "SELECT COALESCE(SUM(pnl), 0) as total FROM auto_demo_trades WHERE contract_id IS NULL AND account_mode = 'DEMO' AND status != 'OPEN'"
        )
        .get() as {total: number};
      if (pnlSumRow && Number.isFinite(pnlSumRow.total)) {
        this.demoBalance = Math.max(0, Number((1000.0 + pnlSumRow.total).toFixed(2)));
      }
    } catch {
      // ignore
    }
  }

  public getStatus(): {
    enabled: boolean;
    demoBalance: number;
    openTradesCount: number;
  } {
    const openRows = db.prepare("SELECT COUNT(*) as c FROM auto_demo_trades WHERE status = 'OPEN'").get() as {c: number};
    return {
      enabled: this.enabled,
      demoBalance: Number(this.demoBalance.toFixed(2)),
      openTradesCount: openRows?.c || 0,
    };
  }

  public toggle(enable?: boolean): boolean {
    this.enabled = enable !== undefined ? enable : !this.enabled;
    return this.enabled;
  }

  private mapToCoreAsset(rawSymbol: string): AssetSymbol | null {
    if (rawSymbol in INSTRUMENTS) return rawSymbol as AssetSymbol;
    const upper = rawSymbol.toUpperCase();
    if (upper.includes('BTC')) return 'BTCUSD';
    if (upper.includes('XAU')) return 'XAUUSD';
    if (upper.includes('EURUSD')) return 'EURUSD';
    return null;
  }

  public getLivePrice(rawSymbol: string): number | null {
    const core = this.mapToCoreAsset(rawSymbol);
    if (!core) return null;
    const tick = liveMarketStreamer.getLatestTick(core);
    return tick && Number.isFinite(tick.price) ? tick.price : null;
  }

  public evaluateTick(symbol: AssetSymbol, price: number): void {
    const openTrades = db
      .prepare("SELECT * FROM auto_demo_trades WHERE status = 'OPEN' AND contract_id IS NULL")
      .all() as Array<Record<string, unknown>>;

    for (const r of openTrades) {
      const rowSym = String(r.symbol);
      const mapped = this.mapToCoreAsset(rowSym);
      if (mapped !== symbol) continue;

      const id = String(r.id);
      const direction = String(r.direction) === 'SELL' ? 'SELL' : 'BUY';
      let sl = Number(r.stop_loss);
      const tp = Number(r.take_profit);
      const stake = Number(r.stake);
      const entry = Number(r.entry_price);
      const rewardDist = Math.max(1e-9, Math.abs(tp - entry));
      const initialRiskDist = Math.max(1e-9, Number(r.risk_amount) > 0 ? rewardDist / 3.5 : Math.abs(entry - sl));
      const delta = direction === 'BUY' ? price - entry : entry - price;
      const progress = delta / rewardDist;

      // Progressive Green Stop Loss: as price advances toward TP, ratchet SL upward into green
      let targetLockFrac: number | null = null;
      if (progress >= 0.92) targetLockFrac = 0.84;
      else if (progress >= 0.82) targetLockFrac = 0.70;
      else if (progress >= 0.68) targetLockFrac = 0.54;
      else if (progress >= 0.52) targetLockFrac = 0.36;
      else if (progress >= 0.38) targetLockFrac = 0.20;
      else if (progress >= 0.22) targetLockFrac = 0.05;

      if (targetLockFrac !== null) {
        const decimals = rowSym.includes('EURUSD') ? 5 : 2;
        const candidateSl = Number(
          (direction === 'BUY'
            ? entry + rewardDist * targetLockFrac
            : entry - rewardDist * targetLockFrac
          ).toFixed(decimals)
        );
        const improvesSl = direction === 'BUY' ? candidateSl > sl : candidateSl < sl;
        if (improvesSl) {
          sl = candidateSl;
          db.prepare('UPDATE auto_demo_trades SET stop_loss = ? WHERE id = ?').run(sl, id);
        }
      }

      let closedStatus: 'CLOSED_TP' | 'CLOSED_SL' | null = null;
      let pnl = 0;

      if (direction === 'BUY') {
        if (price <= sl) {
          const lockedInGreen = sl > entry;
          closedStatus = lockedInGreen ? 'CLOSED_TP' : 'CLOSED_SL';
          pnl = lockedInGreen
            ? computeSimulatedPnl({
                direction,
                entryPrice: entry,
                currentPrice: sl,
                stopLoss: entry - initialRiskDist,
                takeProfit: tp,
                stake,
              })
            : -stake;
        } else if (price >= tp) {
          closedStatus = 'CLOSED_TP';
          const rr = rewardDist / Math.max(1e-9, Math.abs(entry - sl));
          pnl = Number((stake * Math.max(1.5, Math.min(5.2, rr))).toFixed(2));
        }
      } else {
        if (price >= sl) {
          const lockedInGreen = sl < entry;
          closedStatus = lockedInGreen ? 'CLOSED_TP' : 'CLOSED_SL';
          pnl = lockedInGreen
            ? computeSimulatedPnl({
                direction,
                entryPrice: entry,
                currentPrice: sl,
                stopLoss: entry + initialRiskDist,
                takeProfit: tp,
                stake,
              })
            : -stake;
        } else if (price <= tp) {
          closedStatus = 'CLOSED_TP';
          const rr = rewardDist / Math.max(1e-9, Math.abs(sl - entry));
          pnl = Number((stake * Math.max(1.5, Math.min(5.2, rr))).toFixed(2));
        }
      }

      if (closedStatus) {
        const now = Math.floor(Date.now() / 1000);
        db.prepare(
          `UPDATE auto_demo_trades SET status = ?, closed_at = ?, close_price = ?, pnl = ? WHERE id = ?`
        ).run(closedStatus, now, price, pnl, id);

        if (String(r.account_mode || 'DEMO') === 'DEMO') {
          this.demoBalance = Math.max(0, Number((this.demoBalance + pnl).toFixed(2)));
        }
        if (pnl < 0 || closedStatus === 'CLOSED_SL') {
          recordLossLesson({
            symbol: rowSym,
            direction,
            timeframe: String(r.timeframe || 'H1') as Timeframe,
            pnl,
            entryPrice: entry,
            closePrice: price,
            reason: String(r.explanation || r.source || 'Stop Loss atteint sur mouvement inverse'),
          });
        }
        this.activeSymbolLocks.delete(rowSym);
      }
    }
  }

  public evaluateAllOpenWithLivePrices(): void {
    for (const sym of ASSET_LIST) {
      const tick = liveMarketStreamer.getLatestTick(sym);
      if (tick && Number.isFinite(tick.price)) {
        this.evaluateTick(sym, tick.price);
      }
    }
  }

  public recordAITrade(input: {
    symbol: string;
    timeframe: Timeframe;
    direction: 'BUY' | 'SELL';
    accountMode: 'DEMO' | 'REAL';
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    stake: number;
    riskAmount: number;
    winRatePct: number;
    explanation: string;
    contractId?: number | null;
    status?: AutoTradeRecord['status'];
    pnl?: number | null;
    source?: string;
  }): AutoTradeRecord {
    const id = `adt_${crypto.randomUUID().slice(0, 12)}`;
    const now = Math.floor(Date.now() / 1000);
    const status = input.status || 'OPEN';
    const source = input.source || `IA Position Advisor (${input.winRatePct}% · ${input.accountMode})`;

    db.prepare(
      `INSERT INTO auto_demo_trades (
        id, symbol, timeframe, direction, status, entry_price, stop_loss,
        take_profit, stake, risk_amount, pnl, opened_at, source,
        account_mode, win_rate_pct, explanation, contract_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.symbol,
      input.timeframe,
      input.direction,
      status,
      input.entryPrice,
      input.stopLoss,
      input.takeProfit,
      input.stake,
      input.riskAmount,
      input.pnl ?? null,
      now,
      source,
      input.accountMode,
      Math.round(input.winRatePct),
      input.explanation,
      input.contractId ?? null
    );

    if (status === 'OPEN') {
      this.activeSymbolLocks.add(input.symbol);
    }

    return {
      id,
      symbol: input.symbol,
      timeframe: input.timeframe,
      direction: input.direction,
      status,
      accountMode: input.accountMode,
      entryPrice: input.entryPrice,
      stopLoss: input.stopLoss,
      takeProfit: input.takeProfit,
      stake: input.stake,
      riskAmount: input.riskAmount,
      pnl: input.pnl ?? null,
      openedAt: now,
      closedAt: null,
      closePrice: null,
      source,
      winRatePct: Math.round(input.winRatePct),
      explanation: input.explanation,
      contractId: input.contractId ?? null,
      currentPrice: this.getLivePrice(input.symbol),
      unrealizedPnl: status === 'OPEN' ? 0 : null,
    };
  }

  public updateTradeSettlement(
    contractId: number,
    status: AutoTradeRecord['status'],
    pnl: number,
    closePrice: number | null
  ): void {
    const now = Math.floor(Date.now() / 1000);
    const existing = db
      .prepare('SELECT id, symbol, direction, timeframe, entry_price, explanation, source, status FROM auto_demo_trades WHERE contract_id = ?')
      .get(contractId) as Record<string, unknown> | undefined;

    db.prepare(
      `UPDATE auto_demo_trades
       SET status = ?, pnl = ?, close_price = COALESCE(?, close_price), closed_at = COALESCE(closed_at, ?)
       WHERE contract_id = ?`
    ).run(status, Number(pnl.toFixed(2)), closePrice, now, contractId);

    if (existing) {
      this.activeSymbolLocks.delete(String(existing.symbol));
      if (String(existing.status) === 'OPEN' && (pnl < 0 || status === 'CLOSED_SL')) {
        recordLossLesson({
          symbol: String(existing.symbol),
          direction: String(existing.direction) === 'SELL' ? 'SELL' : 'BUY',
          timeframe: String(existing.timeframe || 'M15') as Timeframe,
          pnl,
          entryPrice: Number(existing.entry_price || 0),
          closePrice,
          reason: String(existing.explanation || existing.source || 'Position clôturée en perte'),
        });
      }
    }
  }

  public closeTradeManually(
    tradeId: string,
    options?: {
      closePrice?: number | null;
      pnl?: number | null;
      status?: AutoTradeRecord['status'];
    }
  ): AutoTradeRecord | null {
    const existing = db
      .prepare('SELECT * FROM auto_demo_trades WHERE id = ?')
      .get(tradeId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const rowSym = String(existing.symbol);
    const direction = String(existing.direction) === 'SELL' ? 'SELL' : 'BUY';
    const entryPrice = Number(existing.entry_price);
    const stopLoss = Number(existing.stop_loss);
    const takeProfit = Number(existing.take_profit);
    const stake = Number(existing.stake);
    const livePrice = this.getLivePrice(rowSym);
    const closePrice =
      options?.closePrice !== undefined && options.closePrice !== null && Number.isFinite(options.closePrice)
        ? options.closePrice
        : livePrice ?? entryPrice;

    const computedPnl =
      options?.pnl !== undefined && options.pnl !== null && Number.isFinite(options.pnl)
        ? Number(options.pnl.toFixed(2))
        : computeSimulatedPnl({
            direction,
            entryPrice,
            currentPrice: closePrice,
            stopLoss,
            takeProfit,
            stake,
          });

    const finalStatus: AutoTradeRecord['status'] =
      options?.status ||
      (existing.contract_id != null
        ? computedPnl >= 0
          ? 'CLOSED_TP'
          : 'CLOSED_SL'
        : 'CLOSED_MANUAL');

    const now = Math.floor(Date.now() / 1000);
    db.prepare(
      `UPDATE auto_demo_trades
       SET status = ?, pnl = ?, close_price = ?, closed_at = COALESCE(closed_at, ?)
       WHERE id = ?`
    ).run(finalStatus, computedPnl, closePrice, now, tradeId);

    this.activeSymbolLocks.delete(rowSym);

    if (existing.contract_id == null && String(existing.account_mode || 'DEMO') === 'DEMO' && String(existing.status) === 'OPEN') {
      this.demoBalance = Math.max(0, Number((this.demoBalance + computedPnl).toFixed(2)));
    }

    if (String(existing.status) === 'OPEN' && computedPnl < 0) {
      recordLossLesson({
        symbol: rowSym,
        direction,
        timeframe: String(existing.timeframe || 'M15') as Timeframe,
        pnl: computedPnl,
        entryPrice,
        closePrice,
        reason: String(existing.explanation || existing.source || 'Clôture manuelle en perte'),
      });
    }

    return this.listTrades(100).find((t) => t.id === tradeId) || null;
  }

  public async scanAndExecute(): Promise<AutoTradeRecord[]> {
    this.evaluateAllOpenWithLivePrices();
    if (!this.enabled) return [];
    const executed: AutoTradeRecord[] = [];

    const openDb = getOpenDbPositions();
    if (openDb.length >= 3) {
      return [];
    }

    const macroPulse = await getMacroRiskPulse(false).catch(() => null);
    if (macroPulse?.globalRiskLevel === 'CRITICAL_EVENT') {
      return [];
    }

    // Primary Day Trading Scan on H1 (computes full multiTimeframe M1 -> M5 -> M15 -> H1 -> H4 -> D1)
    const h1Packets: Partial<Record<AssetSymbol, QuantitativePacket>> = {};
    await Promise.all(
      ASSET_LIST.map(async (sym) => {
        try {
          const {packet} = await buildQuantitativePacket(sym, 'H1', false);
          h1Packets[sym] = packet;
        } catch {
          // ignore
        }
      })
    );

    for (const symbol of ASSET_LIST) {
      if (this.activeSymbolLocks.has(symbol)) continue;
      if (openDb.length + executed.length >= 3) break;

      try {
        const packet = h1Packets[symbol];
        if (!packet || packet.quality.isStale || packet.globalConcordanceScore < 80) continue;

        const best =
          packet.bullishScenario.concordanceScore >= packet.bearishScenario.concordanceScore
            ? packet.bullishScenario
            : packet.bearishScenario;

        if (!best.activated || best.entryPrice === null) {
          continue;
        }

        const direction: 'BUY' | 'SELL' = best.direction === 'HAUSSIER' ? 'BUY' : 'SELL';
        const opposingBias = direction === 'BUY' ? 'BAISSIER' : 'HAUSSIER';
        const h1Tf = packet.multiTimeframe.find((m) => m.timeframe === 'H1');
        const h4Tf = packet.multiTimeframe.find((m) => m.timeframe === 'H4');
        const d1Tf = packet.multiTimeframe.find((m) => m.timeframe === 'D1');
        // Prevent counter-HTF Day Trading entries when both H1 and H4/D1 oppose direction
        if (
          h1Tf?.bias === opposingBias &&
          (h4Tf?.bias === opposingBias || d1Tf?.bias === opposingBias)
        ) {
          continue;
        }

        const activePool = [
          ...openDb,
          ...executed.map((e) => ({symbol: e.symbol, direction: e.direction, source: e.source})),
        ];
        const corr = detectCorrelationConflict(symbol, direction, activePool, h1Packets);
        if (corr.blocked) {
          continue;
        }

        const lossMem = getRelevantLossLessons(symbol, direction, 5);
        if (lossMem.sameDirectionLossesRecent >= 2 && packet.globalConcordanceScore < 90) {
          continue;
        }

        const entryPrice = best.entryPrice;
        const atr =
          packet.indicators.atr14 && packet.indicators.atr14 > 0
            ? packet.indicators.atr14
            : entryPrice * 0.0035;
        // Large-scale Day Trading SL & TP with 1:3.8 minimum R:R
        const slDist = Math.max(entryPrice * 0.0022, atr * 1.35);
        const tpDist = Math.max(slDist * 3.8, atr * 5.1);
        const prec = symbol === 'EURUSD' ? 5 : 2;
        const stopLoss = Number(
          (direction === 'BUY' ? entryPrice - slDist : entryPrice + slDist).toFixed(prec)
        );
        const takeProfit = Number(
          (direction === 'BUY' ? entryPrice + tpDist : entryPrice - tpDist).toFixed(prec)
        );

        const riskAmount = Math.min(20.0, Math.max(1.0, Number((this.demoBalance * 0.02).toFixed(2))));
        const stake = riskAmount;
        const explanation = `Day Trading M1→H4/D1 (${packet.globalConcordanceScore}/100 · ${packet.concordantTimeframes.join(', ')} · Macro ${macroPulse?.globalRiskLevel || 'NORMAL'}) + SL Vert Progressif. ${best.rationale}`;

        const rec = this.recordAITrade({
          symbol,
          timeframe: 'H1',
          direction,
          accountMode: 'DEMO',
          entryPrice,
          stopLoss,
          takeProfit,
          stake,
          riskAmount,
          winRatePct: packet.globalConcordanceScore,
          explanation,
          source: `Day Trading M1→H4/D1 (${packet.globalConcordanceScore}/100)`,
        });

        executed.push(rec);
      } catch (err) {
        logServerError('auto_trader', `${symbol}: ${(err as Error).message}`);
      }
    }

    // Controlled Scalping Sleeve (max 1 minor M5 scalp so capital keeps working when macro allows)
    const hasOpenScalp =
      openDb.some((p) => (p.source || '').toLowerCase().includes('scalp')) ||
      executed.some((e) => (e.source || '').toLowerCase().includes('scalp'));
    if (
      !hasOpenScalp &&
      openDb.length + executed.length < 3 &&
      macroPulse?.globalRiskLevel !== 'ELEVATED_CAUTION'
    ) {
      for (const symbol of ASSET_LIST) {
        if (this.activeSymbolLocks.has(symbol)) continue;
        try {
          const {packet} = await buildQuantitativePacket(symbol, 'M5', false);
          if (!packet || packet.quality.isStale || packet.globalConcordanceScore < 84) continue;
          const best =
            packet.bullishScenario.concordanceScore >= packet.bearishScenario.concordanceScore
              ? packet.bullishScenario
              : packet.bearishScenario;
          if (!best.activated || best.entryPrice === null) continue;
          const direction: 'BUY' | 'SELL' = best.direction === 'HAUSSIER' ? 'BUY' : 'SELL';
          const activePool = [
            ...openDb,
            ...executed.map((e) => ({symbol: e.symbol, direction: e.direction, source: e.source})),
          ];
          const corr = detectCorrelationConflict(symbol, direction, activePool, h1Packets);
          if (corr.blocked) continue;

          const entryPrice = best.entryPrice;
          const atr =
            packet.indicators.atr14 && packet.indicators.atr14 > 0
              ? packet.indicators.atr14
              : entryPrice * 0.002;
          const slDist = Math.max(entryPrice * 0.0009, atr * 1.15);
          const tpDist = Math.max(slDist * 2.35, atr * 2.65);
          const prec = symbol === 'EURUSD' ? 5 : 2;
          const stopLoss = Number(
            (direction === 'BUY' ? entryPrice - slDist : entryPrice + slDist).toFixed(prec)
          );
          const takeProfit = Number(
            (direction === 'BUY' ? entryPrice + tpDist : entryPrice - tpDist).toFixed(prec)
          );
          const riskAmount = Math.min(12.0, Math.max(1.0, Number((this.demoBalance * 0.011).toFixed(2))));

          const rec = this.recordAITrade({
            symbol,
            timeframe: 'M5',
            direction,
            accountMode: 'DEMO',
            entryPrice,
            stopLoss,
            takeProfit,
            stake: riskAmount,
            riskAmount,
            winRatePct: packet.globalConcordanceScore,
            explanation: `Scalp Contrôlé M5 (Capital actif · ${packet.globalConcordanceScore}/100) avec SL/TP strict & SL Vert Progressif. ${best.rationale}`,
            source: `Scalp Contrôlé M5 (${packet.globalConcordanceScore}/100)`,
          });
          executed.push(rec);
          break; // strictly 1 controlled scalp slot max
        } catch {
          // ignore
        }
      }
    }

    return executed;
  }

  public listTrades(limit = 50): AutoTradeRecord[] {
    const rows = db
      .prepare('SELECT * FROM auto_demo_trades ORDER BY opened_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const symbol = String(r.symbol);
      const status = r.status as AutoTradeRecord['status'];
      const direction = (String(r.direction) === 'SELL' ? 'SELL' : 'BUY') as 'BUY' | 'SELL';
      const entryPrice = Number(r.entry_price);
      const stopLoss = Number(r.stop_loss);
      const takeProfit = Number(r.take_profit);
      const stake = Number(r.stake);
      const livePrice = status === 'OPEN' ? this.getLivePrice(symbol) : null;
      const unrealizedPnl =
        status === 'OPEN' && livePrice !== null && r.contract_id == null
          ? computeSimulatedPnl({
              direction,
              entryPrice,
              currentPrice: livePrice,
              stopLoss,
              takeProfit,
              stake,
            })
          : null;

      return {
        id: String(r.id),
        symbol,
        timeframe: r.timeframe as Timeframe,
        direction,
        status,
        accountMode: (r.account_mode === 'REAL' ? 'REAL' : 'DEMO') as 'DEMO' | 'REAL',
        entryPrice,
        stopLoss,
        takeProfit,
        stake,
        riskAmount: Number(r.risk_amount),
        pnl: r.pnl != null ? Number(r.pnl) : null,
        openedAt: Number(r.opened_at),
        closedAt: r.closed_at != null ? Number(r.closed_at) : null,
        closePrice: r.close_price != null ? Number(r.close_price) : null,
        source: String(r.source),
        winRatePct: r.win_rate_pct != null ? Number(r.win_rate_pct) : null,
        explanation: r.explanation != null ? String(r.explanation) : null,
        contractId: r.contract_id != null ? Number(r.contract_id) : null,
        currentPrice: livePrice,
        unrealizedPnl,
      };
    });
  }
}

export const autoTraderEngine = new AutoTraderEngine();

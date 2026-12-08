import {db} from '../db/database.ts';
import {
  AccountingHorizonKey,
  PeriodPerformanceMetrics,
  TradeAnalyticsSummary,
  TradeLedgerRecord,
} from '../../shared/types.ts';

export const ACCOUNTING_HORIZONS: Array<{key: AccountingHorizonKey; label: string}> = [
  {key: 'HOUR', label: 'Heure'},
  {key: 'DAY', label: 'Jour'},
  {key: 'WEEK', label: 'Semaine'},
  {key: 'MONTH', label: 'Mois'},
  {key: 'QUARTER', label: 'Trimestre'},
  {key: 'SEMESTER', label: 'Semestre'},
  {key: 'YEAR', label: 'An'},
];

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export function getHorizonWindowBounds(
  horizon: AccountingHorizonKey,
  nowSec: number = Math.floor(Date.now() / 1000)
): {startSec: number; endSec: number} {
  const d = new Date(nowSec * 1000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();

  switch (horizon) {
    case 'HOUR': {
      const startSec = Math.floor(nowSec / 3600) * 3600;
      return {startSec, endSec: startSec + 3600};
    }
    case 'DAY': {
      const startMs = Date.UTC(year, month, day, 0, 0, 0);
      const startSec = Math.floor(startMs / 1000);
      return {startSec, endSec: startSec + 86400};
    }
    case 'WEEK': {
      // ISO Week starting Monday 00:00:00 UTC
      const dow = d.getUTCDay(); // 0=Sun, 1=Mon...
      const mondayOffset = dow === 0 ? -6 : 1 - dow;
      const startMs = Date.UTC(year, month, day + mondayOffset, 0, 0, 0);
      const startSec = Math.floor(startMs / 1000);
      return {startSec, endSec: startSec + 7 * 86400};
    }
    case 'MONTH': {
      const startMs = Date.UTC(year, month, 1, 0, 0, 0);
      const endMs = Date.UTC(year, month + 1, 1, 0, 0, 0);
      return {startSec: Math.floor(startMs / 1000), endSec: Math.floor(endMs / 1000)};
    }
    case 'QUARTER': {
      const qStartMonth = Math.floor(month / 3) * 3;
      const startMs = Date.UTC(year, qStartMonth, 1, 0, 0, 0);
      const endMs = Date.UTC(year, qStartMonth + 3, 1, 0, 0, 0);
      return {startSec: Math.floor(startMs / 1000), endSec: Math.floor(endMs / 1000)};
    }
    case 'SEMESTER': {
      const sStartMonth = month < 6 ? 0 : 6;
      const startMs = Date.UTC(year, sStartMonth, 1, 0, 0, 0);
      const endMs = Date.UTC(year, sStartMonth + 6, 1, 0, 0, 0);
      return {startSec: Math.floor(startMs / 1000), endSec: Math.floor(endMs / 1000)};
    }
    case 'YEAR': {
      const startMs = Date.UTC(year, 0, 1, 0, 0, 0);
      const endMs = Date.UTC(year + 1, 0, 1, 0, 0, 0);
      return {startSec: Math.floor(startMs / 1000), endSec: Math.floor(endMs / 1000)};
    }
  }
}

export function computePeriodMetrics(
  horizon: AccountingHorizonKey,
  label: string,
  trades: TradeLedgerRecord[],
  referenceBalanceUsd = 0,
  nowSec: number = Math.floor(Date.now() / 1000)
): PeriodPerformanceMetrics {
  const {startSec, endSec} = getHorizonWindowBounds(horizon, nowSec);
  const scoped = trades.filter((t) => t.sellTime >= startSec && t.sellTime <= Math.max(nowSec, endSec));

  let winsCount = 0;
  let lossesCount = 0;
  let stakeTurnoverUsd = 0;
  let turnoverRevenueUsd = 0;
  let grossGainsUsd = 0;
  let grossLossesUsd = 0;

  for (const t of scoped) {
    const buy = Number.isFinite(t.buyPrice) ? Math.max(0, t.buyPrice) : 0;
    const sell = Number.isFinite(t.sellPrice) ? Math.max(0, t.sellPrice) : 0;
    const pnl = Number.isFinite(t.profit) ? t.profit : sell - buy;

    stakeTurnoverUsd += buy;
    turnoverRevenueUsd += sell;

    if (pnl > 0) {
      winsCount += 1;
      grossGainsUsd += pnl;
    } else if (pnl < 0) {
      lossesCount += 1;
      grossLossesUsd += Math.abs(pnl);
    }
  }

  const tradesCount = scoped.length;
  const netMarginUsd = grossGainsUsd - grossLossesUsd;
  const winRatePct = tradesCount > 0 ? round2((winsCount / tradesCount) * 100) : 0;

  const gainsPct = stakeTurnoverUsd > 0 ? round2((grossGainsUsd / stakeTurnoverUsd) * 100) : 0;
  const lossesPct = stakeTurnoverUsd > 0 ? round2((grossLossesUsd / stakeTurnoverUsd) * 100) : 0;
  const roiOnStakePct = stakeTurnoverUsd > 0 ? round2((netMarginUsd / stakeTurnoverUsd) * 100) : 0;
  const marginOnTurnoverPct =
    turnoverRevenueUsd > 0 ? round2((netMarginUsd / turnoverRevenueUsd) * 100) : 0;

  // Capital base at start of period = live balance minus period net PnL (bounded >= $1 when balance exists)
  const hasRefBal = Number.isFinite(referenceBalanceUsd) && referenceBalanceUsd > 0;
  const periodStartCapital = hasRefBal
    ? Math.max(1, referenceBalanceUsd - netMarginUsd)
    : stakeTurnoverUsd;

  const turnoverVsCapitalPct =
    periodStartCapital > 0 ? round2((turnoverRevenueUsd / periodStartCapital) * 100) : 0;
  const capitalReturnPct =
    hasRefBal && periodStartCapital > 0
      ? round2((netMarginUsd / periodStartCapital) * 100)
      : roiOnStakePct;

  const profitFactor =
    grossLossesUsd > 0
      ? round2(grossGainsUsd / grossLossesUsd)
      : grossGainsUsd > 0
      ? 99.9
      : 0;

  return {
    horizon,
    label,
    periodStartSec: startSec,
    periodEndSec: endSec,
    tradesCount,
    winsCount,
    lossesCount,
    winRatePct,
    stakeTurnoverUsd: round2(stakeTurnoverUsd),
    turnoverRevenueUsd: round2(turnoverRevenueUsd),
    turnoverVsCapitalPct,
    grossGainsUsd: round2(grossGainsUsd),
    gainsPct,
    grossLossesUsd: round2(grossLossesUsd),
    lossesPct,
    netMarginUsd: round2(netMarginUsd),
    marginOnTurnoverPct,
    roiOnStakePct,
    capitalReturnPct,
    profitFactor,
  };
}

export function buildTradeAnalyticsSummary(
  trades: TradeLedgerRecord[],
  modeFilter: 'ALL' | 'REAL' | 'DEMO' = 'ALL',
  referenceBalanceUsd = 0,
  nowSec: number = Math.floor(Date.now() / 1000)
): TradeAnalyticsSummary {
  const filtered =
    modeFilter === 'ALL' ? trades : trades.filter((t) => t.accountMode === modeFilter);

  const periods = ACCOUNTING_HORIZONS.map((h) =>
    computePeriodMetrics(h.key, h.label, filtered, referenceBalanceUsd, nowSec)
  );

  const recentTrades = [...filtered]
    .sort((a, b) => b.sellTime - a.sellTime)
    .slice(0, 60);

  return {
    generatedAt: nowSec,
    modeFilter,
    referenceBalanceUsd: round2(referenceBalanceUsd),
    totalTradesRecorded: filtered.length,
    periods,
    recentTrades,
  };
}

export function upsertLedgerTrades(trades: TradeLedgerRecord[]): number {
  if (!Array.isArray(trades) || trades.length === 0) return 0;
  const nowSec = Math.floor(Date.now() / 1000);

  const stmt = db.prepare(`
    INSERT INTO trade_ledger (
      id, account_id, account_mode, contract_id, symbol, contract_type,
      buy_price, sell_price, profit, purchase_time, sell_time, shortcode, longcode, synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      symbol = excluded.symbol,
      contract_type = excluded.contract_type,
      buy_price = excluded.buy_price,
      sell_price = excluded.sell_price,
      profit = excluded.profit,
      sell_time = excluded.sell_time,
      shortcode = excluded.shortcode,
      longcode = excluded.longcode,
      synced_at = excluded.synced_at
  `);

  let count = 0;
  const runTx = db.transaction((items: TradeLedgerRecord[]) => {
    for (const item of items) {
      if (
        !item.id ||
        !item.accountId ||
        !Number.isFinite(item.contractId) ||
        !Number.isFinite(item.buyPrice) ||
        !Number.isFinite(item.sellTime)
      ) {
        continue;
      }
      stmt.run(
        item.id,
        item.accountId,
        item.accountMode === 'REAL' ? 'REAL' : 'DEMO',
        item.contractId,
        item.symbol || 'UNKNOWN',
        item.contractType || 'TRADE',
        item.buyPrice,
        item.sellPrice,
        item.profit,
        item.purchaseTime || item.sellTime,
        item.sellTime,
        item.shortcode || '',
        item.longcode || '',
        nowSec
      );
      count++;
    }
  });

  runTx(trades);
  return count;
}

export function listLedgerTrades(modeFilter: 'ALL' | 'REAL' | 'DEMO' = 'ALL', limit = 5000): TradeLedgerRecord[] {
  const rows =
    modeFilter === 'ALL'
      ? (db
          .prepare('SELECT * FROM trade_ledger ORDER BY sell_time DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM trade_ledger WHERE account_mode = ? ORDER BY sell_time DESC LIMIT ?')
          .all(modeFilter, limit) as Array<Record<string, unknown>>);

  return rows.map((r) => ({
    id: String(r.id),
    accountId: String(r.account_id),
    accountMode: r.account_mode === 'REAL' ? 'REAL' : 'DEMO',
    contractId: Number(r.contract_id),
    symbol: String(r.symbol),
    contractType: String(r.contract_type),
    buyPrice: Number(r.buy_price),
    sellPrice: Number(r.sell_price),
    profit: Number(r.profit),
    purchaseTime: Number(r.purchase_time),
    sellTime: Number(r.sell_time),
    shortcode: String(r.shortcode || ''),
    longcode: String(r.longcode || ''),
  }));
}

export function getLedgerAnalytics(
  modeFilter: 'ALL' | 'REAL' | 'DEMO' = 'ALL',
  referenceBalanceUsd = 0
): TradeAnalyticsSummary {
  const allTrades = listLedgerTrades(modeFilter, 5000);
  return buildTradeAnalyticsSummary(allTrades, modeFilter, referenceBalanceUsd);
}

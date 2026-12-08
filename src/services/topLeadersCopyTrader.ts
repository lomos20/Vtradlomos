import {
  aiSignalBroadcaster,
  computeTrackRecordTurnoverUsd,
  BotTrackRecord,
  LiveSocialSignal,
} from './aiSignalBroadcaster';
import {
  derivClient,
  DerivOpenContract,
  normalizeMarketLockKey,
} from './derivWsClient';
import { recordClientTrace } from '../utils/traceClient';

export interface TopLeadersCopyConfig {
  enabled: boolean;
  allocationPct: number; // default 10%
  includeRank1: boolean;
  includeRank2: boolean;
  maxConcurrentPositions: number; // default 3
}

export interface LeaderSlotInfo {
  rank: 1 | 2;
  uid: string;
  name: string;
  badge: string;
  winRatePct: number;
  currentWinStreak: number;
  lossesCount: number;
  profitFactor: number;
  turnoverUsd: number;
  isStreakPriority: boolean;
}

export interface CopyTradeExecutionRecord {
  id: string;
  signalId: string;
  rank: 1 | 2;
  leaderUid: string;
  leaderName: string;
  symbol: string;
  displayName: string;
  action: 'BUY' | 'SELL';
  stakeUsd: number;
  allocationPct: number;
  balanceBeforeUsd: number;
  accountMode: 'REAL' | 'DEMO';
  contractId?: number;
  status: 'OPEN' | 'WON' | 'LOST' | 'FAILED';
  profitUsd?: number;
  peakProfitUsd?: number;
  stopLossUsd?: number;
  takeProfitUsd?: number;
  lockedTrailingFloorUsd?: number | null;
  trailingTierLabel?: string | null;
  tradingStyle?: 'DAY_TRADING' | 'CONTROLLED_SCALP';
  error?: string;
  timestamp: number;
}

export type CopyEngineStatus =
  | 'ACTIVE_COPYING'
  | 'WAITING_FRESH_SIGNAL'
  | 'ANALYZING_ENTRY'
  | 'PAUSED'
  | 'WAITING_REAL_CONNECT'
  | 'MISSING_TRADE_SCOPE'
  | 'INSUFFICIENT_BALANCE'
  | 'SLOTS_FULL';

export interface TopLeadersCopyState {
  config: TopLeadersCopyConfig;
  status: CopyEngineStatus;
  statusMessage: string;
  rank1: LeaderSlotInfo | null;
  rank2: LeaderSlotInfo | null;
  accountMode: 'REAL' | 'DEMO';
  isDerivLive: boolean;
  availableBalanceUsd: number;
  computedStakeUsd: number;
  currency: string;
  openCopiedCount: number;
  totalDerivOpenCount: number;
  executions: CopyTradeExecutionRecord[];
  lastCheckAt: number | null;
  lastRankingUpdateAt: number;
  waitForFreshSignalAfter: number;
  lastAnalysisReason: string | null;
}

const STORAGE_KEY_CONFIG = 'lomstrade_top2_copy_config_v1';
const STORAGE_KEY_EXECS = 'lomstrade_top2_copy_execs_v1';

function toDerivSymbol(rawSym: string): string {
  const upper = (rawSym || '').trim().toUpperCase();
  if (upper === 'BTCUSD') return 'cryBTCUSD';
  if (upper === 'ETHUSD') return 'cryETHUSD';
  if (upper === 'XAUUSD') return 'frxXAUUSD';
  if (upper === 'XAGUSD') return 'frxXAGUSD';
  if (upper === 'EURUSD') return 'frxEURUSD';
  if (upper === 'GBPUSD') return 'frxGBPUSD';
  return rawSym.trim();
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 10;
  return Number(Math.min(50, Math.max(1, val)).toFixed(1));
}

function clampMaxConcurrent(val: number): number {
  if (!Number.isFinite(val)) return 3;
  return Math.round(Math.min(6, Math.max(1, val)));
}

class TopLeadersCopyTraderService {
  private config: TopLeadersCopyConfig = {
    enabled: true,
    allocationPct: 10,
    includeRank1: true,
    includeRank2: true,
    maxConcurrentPositions: 3,
  };

  private initialized = false;
  private isExecuting = false;
  private pendingPortfolioRetry = false;
  private lastTradeAttemptAt = 0;
  private lastCheckAt: number | null = null;
  private evalTimer: ReturnType<typeof setInterval> | null = null;

  private waitForFreshSignalAfter = 0;
  private postCutStabilizeUntil = 0;
  private cutSymbolCooldowns = new Map<string, number>();
  private analyzingSymbolName: string | null = null;
  private lastAnalysisReason: string | null = null;

  private executedSignalKeys = new Set<string>();
  private failedCooldowns = new Map<string, number>();
  private sellingContractIds = new Set<number>();
  private executions: CopyTradeExecutionRecord[] = [];
  private listeners = new Set<(state: TopLeadersCopyState) => void>();

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const rawCfg = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (rawCfg) {
          const parsed = JSON.parse(rawCfg) as Partial<TopLeadersCopyConfig>;
          this.config = {
            enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
            allocationPct: clampPct(parsed.allocationPct ?? 10),
            includeRank1: typeof parsed.includeRank1 === 'boolean' ? parsed.includeRank1 : true,
            includeRank2: typeof parsed.includeRank2 === 'boolean' ? parsed.includeRank2 : true,
            maxConcurrentPositions: clampMaxConcurrent(parsed.maxConcurrentPositions ?? 3),
          };
        }

        const rawExecs = localStorage.getItem(STORAGE_KEY_EXECS);
        if (rawExecs) {
          const parsedExecs = JSON.parse(rawExecs) as CopyTradeExecutionRecord[];
          if (Array.isArray(parsedExecs)) {
            this.executions = parsedExecs.slice(0, 40);
            for (const ex of this.executions) {
              if (ex.status !== 'FAILED') {
                this.executedSignalKeys.add(`${ex.accountMode}:${ex.signalId}`);
              }
            }
          }
        }
      } catch {
        // ignore invalid storage
      }
    }
  }

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    aiSignalBroadcaster.subscribe(() => {
      void this.evaluateSignals();
    });

    aiSignalBroadcaster.subscribeTrackRecords(() => {
      this.emitState();
      void this.evaluateSignals();
    });

    derivClient.onStatusChange(() => {
      this.emitState();
      void this.evaluateSignals();
    });

    derivClient.onAuthChange(() => {
      this.emitState();
      void this.evaluateSignals();
    });

    derivClient.onBalanceChange(() => {
      this.emitState();
    });

    derivClient.onOpenContractsChange((contracts) => {
      this.reconcileOpenContracts(contracts);
    });

    this.evalTimer = setInterval(() => {
      void this.evaluateSignals();
    }, 4000);

    setTimeout(() => {
      void this.evaluateSignals();
    }, 1800);

    this.emitState();
  }

  private persistConfig() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(this.config));
    } catch {}
  }

  private persistExecutions() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY_EXECS, JSON.stringify(this.executions.slice(0, 40)));
    } catch {}
  }

  public updateConfig(patch: Partial<TopLeadersCopyConfig>) {
    this.config = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.config.enabled,
      allocationPct: patch.allocationPct !== undefined ? clampPct(patch.allocationPct) : this.config.allocationPct,
      includeRank1: typeof patch.includeRank1 === 'boolean' ? patch.includeRank1 : this.config.includeRank1,
      includeRank2: typeof patch.includeRank2 === 'boolean' ? patch.includeRank2 : this.config.includeRank2,
      maxConcurrentPositions:
        patch.maxConcurrentPositions !== undefined
          ? clampMaxConcurrent(patch.maxConcurrentPositions)
          : this.config.maxConcurrentPositions,
    };
    this.persistConfig();
    this.emitState();
    if (this.config.enabled) {
      void this.evaluateSignals();
    }
  }

  public getTop2Leaders(): { rank1: LeaderSlotInfo | null; rank2: LeaderSlotInfo | null } {
    const records: BotTrackRecord[] = aiSignalBroadcaster.getTrackRecords();
    const r1 = records[0];
    const r2 = records[1];

    let priorityRank: 1 | 2 = 1;
    if (r1 && r2) {
      if (r2.currentWinStreak > r1.currentWinStreak) {
        priorityRank = 2;
      } else if (r2.currentWinStreak === r1.currentWinStreak && r2.lossesCount < r1.lossesCount) {
        priorityRank = 2;
      }
    }

    const toLeader = (rec: BotTrackRecord | undefined, rank: 1 | 2): LeaderSlotInfo | null => {
      if (!rec) return null;
      return {
        rank,
        uid: rec.uid,
        name: rec.name,
        badge: rec.badge,
        winRatePct: rec.winRatePct,
        currentWinStreak: rec.currentWinStreak,
        lossesCount: rec.lossesCount,
        profitFactor: rec.profitFactor,
        turnoverUsd: computeTrackRecordTurnoverUsd(rec),
        isStreakPriority: priorityRank === rank,
      };
    };
    return {
      rank1: toLeader(r1, 1),
      rank2: toLeader(r2, 2),
    };
  }

  public computeStakeForBalance(balanceUsd: number): number {
    if (!Number.isFinite(balanceUsd) || balanceUsd < 0.35) return 0;
    const rawPct = Number(((balanceUsd * this.config.allocationPct) / 100).toFixed(2));
    return Math.min(Number(balanceUsd.toFixed(2)), Math.max(0.35, rawPct));
  }

  /**
   * Called whenever the user manually cuts one or all open positions.
   * Blocks ALL pre-existing signals and waits calmly for a brand-new,
   * rapidly analyzed entry emitted by updated Rank #1 or Rank #2 leaders.
   */
  public notifyManualCut(symbolOrAll?: string) {
    const now = Date.now();
    this.waitForFreshSignalAfter = now;
    this.postCutStabilizeUntil = now + 12_000;
    this.lastAnalysisReason =
      'Position coupée : patience active jusqu’au prochain nouveau signal vérifié (liquidité & entrée) du Top #1/#2.';

    if (!symbolOrAll || symbolOrAll === 'ALL') {
      for (const c of derivClient.getOpenContracts()) {
        const key = normalizeMarketLockKey(c.symbol);
        if (key) this.cutSymbolCooldowns.set(key, now + 90_000);
      }
      for (const ex of this.executions) {
        if (ex.status === 'OPEN') {
          const key = normalizeMarketLockKey(ex.symbol);
          if (key) this.cutSymbolCooldowns.set(key, now + 90_000);
        }
      }
    } else {
      const key = normalizeMarketLockKey(symbolOrAll);
      if (key) {
        this.cutSymbolCooldowns.set(key, now + 90_000);
      }
    }

    this.emitState();
    setTimeout(() => {
      void this.evaluateSignals();
    }, 12_500);
  }

  public retryFailedExecutions() {
    this.failedCooldowns.clear();
    this.lastTradeAttemptAt = 0;
    this.lastAnalysisReason = null;
    this.executions = this.executions.filter((e) => e.status !== 'FAILED');
    this.persistExecutions();
    this.emitState();
    void this.evaluateSignals();
  }

  private computeProgressiveGreenTrailing(
    stakeUsd: number,
    peakProfitUsd: number,
    takeProfitUsd: number,
    prevFloor: number | null | undefined
  ): { floorUsd: number | null; tierLabel: string | null } {
    const safeTp = Math.max(0.01, takeProfitUsd);
    let tierFloor: number | null = null;
    let tierLabel: string | null = null;

    if (peakProfitUsd >= safeTp * 0.92) {
      tierFloor = Number((safeTp * 0.84).toFixed(2));
      tierLabel = 'SL Vert Palier 6 (+84% TP)';
    } else if (peakProfitUsd >= safeTp * 0.82) {
      tierFloor = Number((safeTp * 0.70).toFixed(2));
      tierLabel = 'SL Vert Palier 5 (+70% TP)';
    } else if (peakProfitUsd >= safeTp * 0.68) {
      tierFloor = Number((safeTp * 0.54).toFixed(2));
      tierLabel = 'SL Vert Palier 4 (+54% TP)';
    } else if (peakProfitUsd >= safeTp * 0.52) {
      tierFloor = Number((safeTp * 0.36).toFixed(2));
      tierLabel = 'SL Vert Palier 3 (+36% TP)';
    } else if (peakProfitUsd >= safeTp * 0.38) {
      tierFloor = Number((safeTp * 0.20).toFixed(2));
      tierLabel = 'SL Vert Palier 2 (+20% TP)';
    } else if (peakProfitUsd >= safeTp * 0.22) {
      tierFloor = Number(Math.max(stakeUsd * 0.02, safeTp * 0.05).toFixed(2));
      tierLabel = 'SL Vert Palier 1 (Breakeven +5%)';
    }

    const peakRatchet = peakProfitUsd >= safeTp * 0.45 ? Number((peakProfitUsd * 0.65).toFixed(2)) : null;
    const nums = [tierFloor, peakRatchet, prevFloor].filter(
      (n): n is number => n !== null && n !== undefined && Number.isFinite(n) && n > 0
    );
    if (nums.length === 0) return { floorUsd: null, tierLabel: null };
    const floorUsd = Number(Math.max(...nums).toFixed(2));
    return { floorUsd, tierLabel: tierLabel || `SL Vert Verrouillé (+$${floorUsd.toFixed(2)})` };
  }

  private reconcileOpenContracts(contracts: DerivOpenContract[]) {
    let changed = false;
    const byId = new Map<number, DerivOpenContract>();
    for (const c of contracts) {
      byId.set(c.contract_id, c);
    }
    const profitRows = derivClient.getProfitTable();
    const profitById = new Map<number, number>();
    for (const r of profitRows) {
      profitById.set(r.contract_id, r.profit);
    }
    const activeMode = derivClient.getAccountMode();
    const synced = derivClient.isLiveSyncedWithDeriv() && derivClient.isPortfolioSynced();

    for (const ex of this.executions) {
      if (ex.contractId && ex.status === 'OPEN') {
        const contract = byId.get(ex.contractId);
        if (contract) {
          if (contract.is_sold === 1 || contract.is_expired === 1) {
            const won = contract.profit >= 0;
            ex.status = won ? 'WON' : 'LOST';
            ex.profitUsd = Number(contract.profit.toFixed(2));
            this.sellingContractIds.delete(ex.contractId);
            const pnlPct = ex.stakeUsd > 0 ? Number(((contract.profit / ex.stakeUsd) * 100).toFixed(2)) : 1.0;
            aiSignalBroadcaster.recordTradeOutcome(ex.leaderUid, won, pnlPct);
            changed = true;
          } else {
            const currentProfit = Number((contract.profit ?? 0).toFixed(2));
            const nextPeak = Math.max(ex.peakProfitUsd ?? 0, currentProfit);
            const tpUsd = ex.takeProfitUsd ?? contract.take_profit_usd ?? Number((ex.stakeUsd * 1.65).toFixed(2));
            const slUsd = ex.stopLossUsd ?? contract.stop_loss_usd ?? Number((ex.stakeUsd * 0.48).toFixed(2));
            const { floorUsd, tierLabel } = this.computeProgressiveGreenTrailing(
              ex.stakeUsd,
              nextPeak,
              tpUsd,
              ex.lockedTrailingFloorUsd
            );

            if (
              ex.profitUsd !== currentProfit ||
              ex.peakProfitUsd !== nextPeak ||
              floorUsd !== (ex.lockedTrailingFloorUsd ?? null)
            ) {
              ex.profitUsd = currentProfit;
              ex.peakProfitUsd = nextPeak;
              ex.lockedTrailingFloorUsd = floorUsd;
              ex.trailingTierLabel = tierLabel;
              changed = true;
            }

            if (floorUsd !== null && floorUsd > 0) {
              void derivClient.updateContractTrailingProtection(ex.contractId, {
                trailingFloorUsd: floorUsd,
                stopLossUsd: slUsd,
                takeProfitUsd: tpUsd,
              });

              const isMult =
                contract.contract_type === 'MULTUP' || contract.contract_type === 'MULTDOWN';
              if (
                isMult &&
                currentProfit <= floorUsd &&
                currentProfit >= -0.02 &&
                !this.sellingContractIds.has(ex.contractId)
              ) {
                this.sellingContractIds.add(ex.contractId);
                this.lastAnalysisReason = `${tierLabel || 'SL Vert'} encaissé sur ${ex.displayName} (+$${currentProfit.toFixed(2)}).`;
                void derivClient.sellContract(ex.contractId, 0).then((ok) => {
                  if (!ok && ex.contractId) this.sellingContractIds.delete(ex.contractId);
                });
              }
            }
          }
        } else if (synced && ex.accountMode === activeMode && Date.now() - ex.timestamp > 20_000) {
          const settledProfit = profitById.get(ex.contractId);
          if (settledProfit !== undefined) {
            const won = settledProfit >= 0;
            ex.status = won ? 'WON' : 'LOST';
            ex.profitUsd = Number(settledProfit.toFixed(2));
            this.sellingContractIds.delete(ex.contractId);
            const pnlPct = ex.stakeUsd > 0 ? Number(((settledProfit / ex.stakeUsd) * 100).toFixed(2)) : 1.0;
            aiSignalBroadcaster.recordTradeOutcome(ex.leaderUid, won, pnlPct);
            changed = true;
          }
        }
      }
    }

    if (changed) {
      this.persistExecutions();
    }
    this.emitState();
  }

  public async evaluateSignals() {
    this.lastCheckAt = Date.now();
    if (!this.config.enabled || this.isExecuting) {
      this.emitState();
      return;
    }

    // Post-manual-cut stabilization gate: never re-enter immediately or randomly right after cutting
    if (Date.now() < this.postCutStabilizeUntil) {
      this.emitState();
      return;
    }

    // Space out entries cleanly (min 4s between auto-orders)
    if (Date.now() - this.lastTradeAttemptAt < 4000) {
      return;
    }

    const mode = derivClient.getAccountMode();
    const isDerivLive = derivClient.isLiveSyncedWithDeriv();
    if (mode === 'REAL' && !isDerivLive) {
      this.emitState();
      return;
    }

    if (isDerivLive && !derivClient.hasTradeScope()) {
      this.emitState();
      return;
    }

    if (isDerivLive && !derivClient.isPortfolioSynced()) {
      this.emitState();
      if (!this.pendingPortfolioRetry) {
        this.pendingPortfolioRetry = true;
        setTimeout(() => {
          this.pendingPortfolioRetry = false;
          void this.evaluateSignals();
        }, 800);
      }
      return;
    }

    const balance = derivClient.getLiquidationBalance();
    const stakeUsd = this.computeStakeForBalance(balance);
    if (stakeUsd < 0.35 || balance < 0.35) {
      this.emitState();
      return;
    }

    const openCopiedCount = this.executions.filter(
      (e) => e.status === 'OPEN' && e.accountMode === mode
    ).length;

    if (openCopiedCount >= this.config.maxConcurrentPositions) {
      this.emitState();
      return;
    }

    const { rank1, rank2 } = this.getTop2Leaders();
    const allowedLeaders = new Map<string, LeaderSlotInfo>();
    if (this.config.includeRank1 && rank1) allowedLeaders.set(rank1.uid, rank1);
    if (this.config.includeRank2 && rank2) allowedLeaders.set(rank2.uid, rank2);

    if (allowedLeaders.size === 0) {
      this.emitState();
      return;
    }

    const allSignals = aiSignalBroadcaster.getSignals();
    let lastCorrelationBlockReason: string | null = null;
    // Strictly allow ONLY active signals from the current Rank #1 and Rank #2 leaderboard occupants
    const candidates: Array<{ signal: LiveSocialSignal; leader: LeaderSlotInfo }> = [];
    for (const sig of allSignals) {
      if (
        sig.traderType !== 'AI_BOT' ||
        sig.status !== 'ACTIVE' ||
        !sig.isEntryTimingValid ||
        sig.isMarketOpen === false
      ) {
        continue;
      }
      if (sig.traderUid !== rank1?.uid && sig.traderUid !== rank2?.uid) {
        continue;
      }
      // Strict post-cut gate: reject every signal created before or at the manual cut
      if (this.waitForFreshSignalAfter > 0 && sig.createdAt <= this.waitForFreshSignalAfter) {
        continue;
      }

      const leader = allowedLeaders.get(sig.traderUid);
      if (!leader) continue;

      const execKey = `${mode}:${sig.id}`;
      if (this.executedSignalKeys.has(execKey)) continue;

      const lastFailAt = this.failedCooldowns.get(execKey);
      if (lastFailAt && Date.now() - lastFailAt < 45_000) continue;

      const derivSym = toDerivSymbol(sig.symbol);
      const marketKey = normalizeMarketLockKey(derivSym);
      const symbolCooldownUntil = this.cutSymbolCooldowns.get(marketKey) || 0;
      if (symbolCooldownUntil > Date.now()) continue;

      const lock = derivClient.hasActivePositionOnMarket(derivSym);
      if (lock.locked) continue;

      // Zero-tolerance Asset Correlation Shield against any open position
      const corrCheck = derivClient.checkAssetCorrelationRisk(derivSym, sig.action);
      if (corrCheck.blocked) {
        lastCorrelationBlockReason = corrCheck.reason;
        continue;
      }

      candidates.push({ signal: sig, leader });
    }

    // Prioritize among Top #1 & #2: longest unbroken consecutive win streak first,
    // then zero/lowest losses, then turnover ("chiffre d'affaires"), win rate & liquidity!
    candidates.sort((a, b) => {
      if (b.leader.currentWinStreak !== a.leader.currentWinStreak) {
        return b.leader.currentWinStreak - a.leader.currentWinStreak;
      }
      if (a.leader.lossesCount !== b.leader.lossesCount) {
        return a.leader.lossesCount - b.leader.lossesCount;
      }
      if (b.leader.turnoverUsd !== a.leader.turnoverUsd) {
        return b.leader.turnoverUsd - a.leader.turnoverUsd;
      }
      if (b.leader.winRatePct !== a.leader.winRatePct) {
        return b.leader.winRatePct - a.leader.winRatePct;
      }
      const liqDiff = (b.signal.liquidityScore ?? 75) - (a.signal.liquidityScore ?? 75);
      if (liqDiff !== 0) return liqDiff;
      return b.signal.createdAt - a.signal.createdAt;
    });

    const picked = candidates[0];
    if (!picked) {
      if (lastCorrelationBlockReason) {
        this.lastAnalysisReason = `Bouclier Anti-Corrélation : ${lastCorrelationBlockReason}`;
      }
      this.emitState();
      return;
    }

    this.isExecuting = true;
    this.lastTradeAttemptAt = Date.now();
    const execKey = `${mode}:${picked.signal.id}`;
    this.executedSignalKeys.add(execKey);
    this.analyzingSymbolName = picked.signal.displayName || picked.signal.symbol;
    this.emitState();

    try {
      // Double-verify live Top #1 / #2 occupancy immediately prior to analysis & order transmission
      const latestTop2 = this.getTop2Leaders();
      const stillTop1 = latestTop2.rank1?.uid === picked.signal.traderUid && this.config.includeRank1;
      const stillTop2 = latestTop2.rank2?.uid === picked.signal.traderUid && this.config.includeRank2;
      if (!stillTop1 && !stillTop2) {
        this.executedSignalKeys.delete(execKey);
        return;
      }

      // Mandatory fast pre-entry liquidity, volatility, and consensus verification
      const quality = await aiSignalBroadcaster.verifyFreshEntryQuality(picked.signal);
      this.analyzingSymbolName = null;
      this.lastAnalysisReason = quality.reason;

      if (!quality.ok) {
        // Reject low-liquidity/uncertain setup cleanly without creating a blind order
        this.executedSignalKeys.delete(execKey);
        this.failedCooldowns.set(execKey, Date.now());
        void recordClientTrace({
          category: 'SIGNAL',
          action: `Entrée filtrée (#${picked.leader.rank})`,
          details: `${picked.leader.name} · ${picked.signal.displayName} · ${quality.reason}`,
          symbol: normalizeMarketLockKey(picked.signal.symbol) || picked.signal.symbol,
          severity: 'INFO',
        });
        return;
      }

      const freshBalance = derivClient.getLiquidationBalance();
      const freshStake = this.computeStakeForBalance(freshBalance);
      if (freshStake < 0.35 || freshBalance < 0.35) {
        this.executedSignalKeys.delete(execKey);
        return;
      }

      const res = await aiSignalBroadcaster.executeDirectTrade(
        picked.signal,
        quality.action,
        freshStake
      );

      if (res.ok) {
        this.failedCooldowns.delete(execKey);
        this.waitForFreshSignalAfter = 0; // Fresh verified entry succeeded after cut
        const estSl = Number((freshStake * (picked.signal.slUsdRatio ?? 0.48)).toFixed(2));
        const estTp = Number((freshStake * (picked.signal.tpUsdRatio ?? 1.75)).toFixed(2));
        const isScalpSleeve = picked.signal.timeframe?.toLowerCase().includes('scalp');
        const rec: CopyTradeExecutionRecord = {
          id: `copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          signalId: picked.signal.id,
          rank: picked.leader.rank,
          leaderUid: picked.leader.uid,
          leaderName: picked.leader.name,
          symbol: toDerivSymbol(picked.signal.symbol),
          displayName: picked.signal.displayName || picked.signal.symbol,
          action: quality.action,
          stakeUsd: freshStake,
          allocationPct: this.config.allocationPct,
          balanceBeforeUsd: freshBalance,
          accountMode: mode,
          contractId: res.contractId,
          status: 'OPEN',
          peakProfitUsd: 0,
          stopLossUsd: estSl,
          takeProfitUsd: estTp,
          lockedTrailingFloorUsd: null,
          trailingTierLabel: null,
          tradingStyle: isScalpSleeve ? 'CONTROLLED_SCALP' : 'DAY_TRADING',
          timestamp: Date.now(),
        };
        this.executions = [
          rec,
          ...this.executions.filter(
            (e) => !(e.status === 'FAILED' && e.signalId === picked.signal.id && e.accountMode === mode)
          ),
        ].slice(0, 40);
        this.persistExecutions();

        void recordClientTrace({
          category: 'TRADING',
          action: `Copie Auto #${picked.leader.rank} (${this.config.allocationPct}%)`,
          details: `${picked.leader.name} · ${quality.action} ${rec.displayName} · Mise $${freshStake.toFixed(2)} (${this.config.allocationPct}% de $${freshBalance.toFixed(2)}) · ${quality.reason} · Contrat #${res.contractId ?? 'N/A'}`,
          symbol: normalizeMarketLockKey(rec.symbol) || rec.symbol,
          severity: 'SUCCESS',
        });
      } else {
        // Cooldown retry for 45s while showing clear reason
        this.executedSignalKeys.delete(execKey);
        this.failedCooldowns.set(execKey, Date.now());
        const failRec: CopyTradeExecutionRecord = {
          id: `copy_err_${Date.now()}`,
          signalId: picked.signal.id,
          rank: picked.leader.rank,
          leaderUid: picked.leader.uid,
          leaderName: picked.leader.name,
          symbol: toDerivSymbol(picked.signal.symbol),
          displayName: picked.signal.displayName || picked.signal.symbol,
          action: quality.action,
          stakeUsd: freshStake,
          allocationPct: this.config.allocationPct,
          balanceBeforeUsd: freshBalance,
          accountMode: mode,
          status: 'FAILED',
          error: res.error || 'Échec d’exécution Deriv',
          timestamp: Date.now(),
        };
        this.executions = [
          failRec,
          ...this.executions.filter(
            (e) => !(e.status === 'FAILED' && e.signalId === picked.signal.id && e.accountMode === mode)
          ),
        ].slice(0, 40);
        this.persistExecutions();
      }
    } finally {
      this.analyzingSymbolName = null;
      this.isExecuting = false;
      this.emitState();
    }
  }

  public getState(): TopLeadersCopyState {
    const { rank1, rank2 } = this.getTop2Leaders();
    const accountMode = derivClient.getAccountMode();
    const isDerivLive = derivClient.isLiveSyncedWithDeriv();
    const availableBalanceUsd = derivClient.getLiquidationBalance();
    const computedStakeUsd = this.computeStakeForBalance(availableBalanceUsd);
    const currency = derivClient.getCurrency();
    const openCopiedCount = this.executions.filter(
      (e) => e.status === 'OPEN' && e.accountMode === accountMode
    ).length;
    const totalDerivOpenCount = derivClient
      .getOpenContracts()
      .filter((c) => c.is_sold === 0 && c.is_expired === 0).length;

    let status: CopyEngineStatus = 'ACTIVE_COPYING';
    let statusMessage = `Copie active #1 & #2 (${this.config.allocationPct}% = $${computedStakeUsd.toFixed(2)} ${currency} · SL/TP projetés · Anti-corrélation stricte)`;

    if (!this.config.enabled) {
      status = 'PAUSED';
      statusMessage = 'Copie automatique Top #1 & #2 en pause.';
    } else if (accountMode === 'REAL' && !isDerivLive) {
      status = 'WAITING_REAL_CONNECT';
      statusMessage = 'Connectez votre App ID et Jeton API Deriv pour activer la prise de position sur votre Compte Réel.';
    } else if (isDerivLive && !derivClient.hasTradeScope()) {
      status = 'MISSING_TRADE_SCOPE';
      statusMessage = 'Votre jeton Deriv n’a pas la permission "Trade". Activez le scope Trade puis mettez à jour votre jeton.';
    } else if (availableBalanceUsd < 0.35 || computedStakeUsd < 0.35) {
      status = 'INSUFFICIENT_BALANCE';
      statusMessage = `Solde insuffisant ($${availableBalanceUsd.toFixed(2)} ${currency}). Minimum Deriv requis : $0.35.`;
    } else if (openCopiedCount >= this.config.maxConcurrentPositions) {
      status = 'SLOTS_FULL';
      statusMessage = `${openCopiedCount}/${this.config.maxConcurrentPositions} positions #1 & #2 ouvertes simultanément. En attente de clôture pour les prochains signaux.`;
    } else if (this.analyzingSymbolName) {
      status = 'ANALYZING_ENTRY';
      statusMessage = `Analyse rapide liquidité & timing en cours sur ${this.analyzingSymbolName} avant entrée…`;
    } else if (Date.now() < this.postCutStabilizeUntil || this.waitForFreshSignalAfter > 0) {
      status = 'WAITING_FRESH_SIGNAL';
      const remainingSec = Math.max(0, Math.ceil((this.postCutStabilizeUntil - Date.now()) / 1000));
      statusMessage =
        remainingSec > 0
          ? `Position coupée · Stabilisation ${remainingSec}s, puis attente d’un nouveau signal vérifié du Top #1/#2.`
          : 'Position coupée · Patientons un nouveau signal à forte liquidité émis par le Top #1 ou #2.';
    }

    return {
      config: { ...this.config },
      status,
      statusMessage,
      rank1,
      rank2,
      accountMode,
      isDerivLive,
      availableBalanceUsd,
      computedStakeUsd,
      currency,
      openCopiedCount,
      totalDerivOpenCount,
      executions: [...this.executions],
      lastCheckAt: this.lastCheckAt,
      lastRankingUpdateAt: aiSignalBroadcaster.getLastRankingUpdateAt(),
      waitForFreshSignalAfter: this.waitForFreshSignalAfter,
      lastAnalysisReason: this.lastAnalysisReason,
    };
  }

  public subscribe(listener: (state: TopLeadersCopyState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState() {
    const snap = this.getState();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }
}

export const topLeadersCopyTrader = new TopLeadersCopyTraderService();

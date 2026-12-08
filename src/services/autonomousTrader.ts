import type {MacroRiskPulse} from '../../shared/types';
import {
  classifyDerivMarketCategory,
  DerivAssetCategory,
  derivClient,
  DerivCandle,
  DerivDiscoveredSymbol,
  DerivOpenContract,
  normalizeMarketLockKey,
  POPULAR_DERIV_SYMBOLS,
} from './derivWsClient';
import {
  BotSignalEvaluation,
  BotStrategyType,
  computeDynamicStake,
  DynamicStakeCalculation,
  evaluateBotSignal,
  evaluateOpenPositionManagement,
  evaluateSymbolMacroRisk,
  PositionManagementDecision,
  REAL_ACCOUNT_MIN_BALANCE_USD,
  TradingExecutionStyle,
} from './botAnalysisEngine';

export const MAX_OPEN_POSITIONS = 3;

export type AutoScanMode = 'MULTI_ASSET' | 'SINGLE_ASSET';
export type AutoExecutionMode = 'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS';
export type MarketCategoryFilter = 'ALL_OPEN' | DerivAssetCategory;
export type RiskProfileType = 'AUTO_ADAPTIVE' | 'CONSERVATIVE' | 'BALANCED' | 'FERRARI_SNIPER' | 'MANUAL';
export type AutonomousAllocationMode = 'DAY_TRADER_WITH_SCALP_SLEEVE' | 'DAY_TRADING_ONLY';

export interface AutonomousConfig {
  autoEnabled: boolean;
  realAutoAuthorized: boolean;
  riskPercent: number; // default 1.5%
  maxOpenPositions: number; // default 1 (strictly <= 3)
  minConfidence: number; // default 80%
  strategy: BotStrategyType;
  scanMode: AutoScanMode;
  marketScope: MarketCategoryFilter;
  selectedSymbol: string;
  executionMode: AutoExecutionMode;
  maxLossStreak: number; // default 2
  sessionStopLossPct: number; // default 8%
  maxSessionLossUsd: number; // default $10.00 max session loss in USD
  riskProfile: RiskProfileType;
  tradingAllocationMode?: AutonomousAllocationMode;
}

export interface ScannedAssetSnapshot {
  symbol: string;
  displayName: string;
  category: DerivAssetCategory;
  evaluation: BotSignalEvaluation;
  updatedAt: number;
}

export interface ActiveAutonomousPosition {
  contractId: number;
  symbol: string;
  displayName: string;
  category: DerivAssetCategory;
  direction: 'UP' | 'DOWN';
  contractType: string;
  stakeUsd: number;
  stopLossUsd: number;
  takeProfitUsd: number;
  currentProfitUsd: number;
  peakProfitUsd: number;
  entrySpot: number | null;
  currentSpot: number | null;
  openedAt: number;
  isMarketClosed?: boolean;
  tradingStyle?: TradingExecutionStyle;
  lockedTrailingFloorUsd?: number | null;
  trailingTierLabel?: string | null;
  progressToTpPct?: number;
  management: PositionManagementDecision | null;
}

export interface AutonomousLogEntry {
  id: string;
  timestamp: number;
  symbol: string;
  type: string;
  stake: number;
  result?: 'WIN' | 'LOSS';
  pnl?: number;
  message: string;
}

export interface CategoryCoverageCounts {
  FOREX: number;
  COMMODITIES: number;
  CRYPTO: number;
  INDICES: number;
  SYNTHETIC: number;
  totalOpen: number;
}

export interface AutonomousEngineState {
  config: AutonomousConfig;
  engineStatus:
    | 'SCANNING'
    | 'IN_POSITION'
    | 'COOLDOWN'
    | 'WAITING_CONNECT'
    | 'PAUSED'
    | 'BLOCKED_BALANCE';
  statusMessage: string;
  is247FallbackActive: boolean;
  realMinBalanceUsd: number;
  stakeCalc: DynamicStakeCalculation;
  activePositions: ActiveAutonomousPosition[];
  activePosition: ActiveAutonomousPosition | null;
  activeOpenMarketCount: number;
  closedMarketPositionsCount: number;
  remainingOpenSlots: number;
  maxOpenPositions: number;
  bestSignal: ScannedAssetSnapshot | null;
  watchlist: ScannedAssetSnapshot[];
  discoveredSymbols: DerivDiscoveredSymbol[];
  categoryCounts: CategoryCoverageCounts;
  macroPulse: MacroRiskPulse | null;
  totalOpenRiskUsd: number;
  totalOpenRiskPct: number;
  logs: AutonomousLogEntry[];
  sessionPnL: number;
  winsCount: number;
  lossCount: number;
  consecutiveLosses: number;
  tradesCount: number;
  cooldownLeftSec: number;
  lastScanAt: number | null;
}

const PRIORITY_SYMBOLS: string[] = [
  'frxXAUUSD',
  'frxXAGUSD',
  'WLDXAU',
  'frxEURUSD',
  'frxGBPUSD',
  'frxUSDJPY',
  'frxAUDJPY',
  'frxAUDUSD',
  'frxEURJPY',
  'frxUSDCAD',
  'frxUSDCHF',
  'cryBTCUSD',
  'cryETHUSD',
  'OTC_NDX',
  'OTC_DJI',
  'OTC_SPC',
  'OTC_GDAXI',
  'OTC_N225',
  'OTC_AS51',
  'R_100',
  '1HZ100V',
  'R_75',
  'R_50',
  'R_25',
  'JD100',
  'BOOM1000',
  'CRASH1000',
  'stpRNG',
];

const CONFIG_STORAGE_KEY = 'lomstrade_autonomous_config_v6';

export function clampRiskPercent(val: unknown, fallback = 1.5): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Number(Math.min(20, Math.max(0.5, n)).toFixed(1));
}

export function clampMinConfidence(val: unknown, fallback = 80): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(95, Math.max(55, n)));
}

export function clampMaxLossStreak(val: unknown, fallback = 2): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(10, Math.max(1, n)));
}

export function clampSessionStopLossPct(val: unknown, fallback = 8): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(50, Math.max(5, n)));
}

export function clampMaxSessionLossUsd(val: unknown, fallback = 10): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(500, Math.max(2, n)));
}

function canonicalAutoSymbol(raw: string): string {
  const s = (raw || '').toUpperCase().trim();
  if (s === 'CRYBTCUSD' || s === 'BTCUSD' || s.includes('BTCUSD')) return 'BTCUSD';
  if (s === 'CRYETHUSD' || s === 'ETHUSD' || s.includes('ETHUSD')) return 'ETHUSD';
  if (s === 'FRXXAUUSD' || s === 'XAUUSD' || s.includes('XAUUSD') || s === 'WLDXAU') return 'XAUUSD';
  if (s === 'FRXXAGUSD' || s === 'XAGUSD' || s.includes('XAGUSD')) return 'XAGUSD';
  if (s === 'FRXEURUSD' || s === 'EURUSD' || s.includes('EURUSD')) return 'EURUSD';
  if (s === 'FRXGBPUSD' || s === 'GBPUSD' || s.includes('GBPUSD')) return 'GBPUSD';
  if (s === 'FRXAUDUSD' || s === 'AUDUSD' || s.includes('AUDUSD')) return 'AUDUSD';
  if (s === 'FRXNZDUSD' || s === 'NZDUSD' || s.includes('NZDUSD')) return 'NZDUSD';
  if (s === 'FRXUSDJPY' || s === 'USDJPY' || s.includes('USDJPY')) return 'USDJPY';
  if (s === 'FRXUSDCAD' || s === 'USDCAD' || s.includes('USDCAD')) return 'USDCAD';
  if (s === 'FRXUSDCHF' || s === 'USDCHF' || s.includes('USDCHF')) return 'USDCHF';
  if (s === 'R_100' || s === '1HZ100V') return 'VOL100';
  if (s === 'R_10' || s === '1HZ10V') return 'VOL10';
  return s;
}

const AUTO_CORRELATION_GROUPS: Record<string, { groupId: string; polarity: 1 | -1 }> = {
  EURUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  GBPUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  AUDUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  NZDUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  XAUUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  XAGUSD: { groupId: 'USD_COMPLEX', polarity: 1 },
  USDJPY: { groupId: 'USD_COMPLEX', polarity: -1 },
  USDCAD: { groupId: 'USD_COMPLEX', polarity: -1 },
  USDCHF: { groupId: 'USD_COMPLEX', polarity: -1 },
  BTCUSD: { groupId: 'CRYPTO_BETA', polarity: 1 },
  ETHUSD: { groupId: 'CRYPTO_BETA', polarity: 1 },
  VOL100: { groupId: 'SYNTH_VOL100', polarity: 1 },
  VOL10: { groupId: 'SYNTH_VOL10', polarity: 1 },
};

export function hasAutonomousCorrelationConflict(
  candidateSymbol: string,
  candidateDirection: 'UP' | 'DOWN',
  openPositions: Array<{ symbol: string; direction: 'UP' | 'DOWN' }>
): { blocked: boolean; reason: string | null } {
  // If user disabled correlation shield, never block
  if (derivClient.getCorrelationShieldMode() === 'OFF') {
    return { blocked: false, reason: null };
  }

  const candCanon = canonicalAutoSymbol(candidateSymbol);
  const candGroup = AUTO_CORRELATION_GROUPS[candCanon];
  const candSign = candidateDirection === 'UP' ? 1 : -1;
  const allowMultiSame = derivClient.getAllowMultiPositionsSameMarket();

  for (const open of openPositions) {
    const openCanon = canonicalAutoSymbol(open.symbol);
    if (openCanon === candCanon) {
      if (!allowMultiSame) {
        return {
          blocked: true,
          reason: `Position personnelle déjà ouverte sur ${open.symbol} (${open.direction}). Multi-positions désactivé.`,
        };
      }
      continue;
    }
    const openGroup = AUTO_CORRELATION_GROUPS[openCanon];
    if (candGroup && openGroup && candGroup.groupId === openGroup.groupId) {
      const openNet = (open.direction === 'UP' ? 1 : -1) * openGroup.polarity;
      const candNet = candSign * candGroup.polarity;
      if (openNet !== candNet) {
        if (derivClient.getCorrelationShieldMode() === 'WARN_ONLY') {
          return { blocked: false, reason: null };
        }
        return {
          blocked: true,
          reason: `Conflit de corrélation [${candGroup.groupId}] avec la position ouverte ${open.symbol} (${open.direction}).`,
        };
      }
    }
  }
  return { blocked: false, reason: null };
}

function sortOpenSymbols(list: DerivDiscoveredSymbol[]): DerivDiscoveredSymbol[] {
  return [...list].sort((a, b) => {
    const idxA = PRIORITY_SYMBOLS.indexOf(a.symbol);
    const idxB = PRIORITY_SYMBOLS.indexOf(b.symbol);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    // Prioritize fastest liquidity (most recent tick velocity and higher trade count)
    const timeDiff = (b.lastTickTime || 0) - (a.lastTickTime || 0);
    if (timeDiff !== 0) return timeDiff;
    return (b.tradeCount || 0) - (a.tradeCount || 0);
  });
}

export function evaluatePositionSlotsAvailable(
  liveOpenCount: number,
  trackedCount: number,
  configuredMax: number = MAX_OPEN_POSITIONS
): {
  currentOpen: number;
  effectiveCap: number;
  remainingSlots: number;
  canOpenMore: boolean;
} {
  const effectiveCap = Math.min(MAX_OPEN_POSITIONS, Math.max(1, Math.round(configuredMax)));
  const currentOpen = Math.max(liveOpenCount, trackedCount);
  const remainingSlots = Math.max(0, effectiveCap - currentOpen);
  return {
    currentOpen,
    effectiveCap,
    remainingSlots,
    canOpenMore: currentOpen < effectiveCap,
  };
}

export function evaluateMarketAwarePositionSlots(params: {
  liveOpenSymbols: string[];
  trackedOpenSymbols: string[];
  configuredMax?: number;
  isMarketOpen: (symbol: string) => boolean;
}): {
  currentOpen: number;
  closedMarketOpenCount: number;
  totalRawOpen: number;
  effectiveCap: number;
  remainingSlots: number;
  canOpenMore: boolean;
} {
  const {
    liveOpenSymbols,
    trackedOpenSymbols,
    configuredMax = MAX_OPEN_POSITIONS,
    isMarketOpen,
  } = params;
  const effectiveCap = Math.min(MAX_OPEN_POSITIONS, Math.max(1, Math.round(configuredMax)));
  const liveActive = liveOpenSymbols.filter((sym) => isMarketOpen(sym)).length;
  const trackedActive = trackedOpenSymbols.filter((sym) => isMarketOpen(sym)).length;
  const liveClosed = liveOpenSymbols.length - liveActive;
  const trackedClosed = trackedOpenSymbols.length - trackedActive;

  const currentOpen = Math.max(liveActive, trackedActive);
  const closedMarketOpenCount = Math.max(liveClosed, trackedClosed);
  const totalRawOpen = Math.max(liveOpenSymbols.length, trackedOpenSymbols.length);
  const remainingSlots = Math.max(0, effectiveCap - currentOpen);

  return {
    currentOpen,
    closedMarketOpenCount,
    totalRawOpen,
    effectiveCap,
    remainingSlots,
    canOpenMore: currentOpen < effectiveCap,
  };
}

export function selectTradableUniverse(
  openSymbols: DerivDiscoveredSymbol[],
  scanMode: AutoScanMode,
  marketScope: MarketCategoryFilter,
  selectedSymbol: string
): { targets: DerivDiscoveredSymbol[]; used247Fallback: boolean } {
  const activeOpen = openSymbols.filter((s) => s.exchangeIsOpen && !s.isTradingSuspended);

  if (scanMode === 'SINGLE_ASSET') {
    const found = activeOpen.find((s) => s.symbol === selectedSymbol);
    if (found) {
      return { targets: [found], used247Fallback: false };
    }
    // Selected asset is currently closed (e.g., weekend Forex/Indices): keep 24/7 active across open markets
    return {
      targets: buildBalancedCrossMarketBasket(activeOpen),
      used247Fallback: activeOpen.length > 0,
    };
  }

  if (marketScope !== 'ALL_OPEN') {
    const filtered = sortOpenSymbols(activeOpen.filter((s) => s.category === marketScope));
    if (filtered.length > 0) {
      return { targets: filtered.slice(0, 14), used247Fallback: false };
    }
    // Chosen category closed (e.g., Forex/Metals weekend) -> seamlessly stay 24/7 on open markets (Crypto + Synthetics)
    return {
      targets: buildBalancedCrossMarketBasket(activeOpen),
      used247Fallback: activeOpen.length > 0,
    };
  }

  return {
    targets: buildBalancedCrossMarketBasket(activeOpen),
    used247Fallback: false,
  };
}

function buildBalancedCrossMarketBasket(open: DerivDiscoveredSymbol[]): DerivDiscoveredSymbol[] {
  const commodities = sortOpenSymbols(open.filter((s) => s.category === 'COMMODITIES')).slice(0, 4);
  const forex = sortOpenSymbols(open.filter((s) => s.category === 'FOREX')).slice(0, 8);
  const crypto = sortOpenSymbols(open.filter((s) => s.category === 'CRYPTO')).slice(0, 4);
  const indices = sortOpenSymbols(open.filter((s) => s.category === 'INDICES')).slice(0, 4);
  const synthetics = sortOpenSymbols(open.filter((s) => s.category === 'SYNTHETIC')).slice(0, 8);

  const combined: DerivDiscoveredSymbol[] = [];
  const seen = new Set<string>();
  for (const item of [...commodities, ...forex, ...crypto, ...indices, ...synthetics]) {
    if (!seen.has(item.symbol)) {
      seen.add(item.symbol);
      combined.push(item);
    }
  }
  return combined;
}

class AutonomousTraderService {
  private config: AutonomousConfig = {
    autoEnabled: false,
    realAutoAuthorized: false,
    riskPercent: 1.5,
    maxOpenPositions: 3, // Maximum 3 open positions as insisted
    minConfidence: 80,
    strategy: 'AI_CONCORDANCE',
    scanMode: 'MULTI_ASSET',
    marketScope: 'ALL_OPEN',
    selectedSymbol: 'frxXAUUSD',
    executionMode: 'MULTIPLIER_SL_TP',
    maxLossStreak: 2,
    sessionStopLossPct: 8,
    maxSessionLossUsd: 10,
    riskProfile: 'AUTO_ADAPTIVE',
    tradingAllocationMode: 'DAY_TRADER_WITH_SCALP_SLEEVE',
  };

  private initialized = false;
  private loopTimer: ReturnType<typeof setInterval> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private isCycleBusy = false;
  private bootTimestamp = Date.now();
  private sessionStartBalance: number | null = null;
  private lastRealThresholdState: 'ELIGIBLE' | 'BELOW_MIN' | null = null;
  private lastKnownAccountMode: 'DEMO' | 'REAL' | null = null;

  private discoveredSymbols: DerivDiscoveredSymbol[] = [];
  private lastDiscoveryAt = 0;
  private is247FallbackActive = false;
  private isWarmingWatchlist = false;
  private lastWatchlistWarmAt = 0;
  private lastWatchdogPortfolioSyncAt = 0;

  private macroPulse: MacroRiskPulse | null = null;
  private lastMacroFetchAt = 0;
  private lastMacroRiskLevel: MacroRiskPulse['globalRiskLevel'] | null = null;

  private ticksCache = new Map<string, { prices: number[]; fetchedAt: number }>();
  private candlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private m5CandlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private m15CandlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private h1CandlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private h4CandlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private d1CandlesCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private watchlistMap = new Map<string, ScannedAssetSnapshot>();
  private tickUnsubs = new Map<string, () => void>();

  private openPositions = new Map<number, ActiveAutonomousPosition>();
  private sellingContractIds = new Set<number>();
  private lastTrailingLogFloor = new Map<number, number>();
  private symbolCooldownUntil = new Map<string, number>();
  private lastEntryAt = 0;
  private cooldownUntil = 0;

  private logs: AutonomousLogEntry[] = [];
  private sessionPnL = 0;
  private winsCount = 0;
  private lossCount = 0;
  private consecutiveLosses = 0;
  private tradesCount = 0;
  private lastScanAt: number | null = null;
  private engineStatus: AutonomousEngineState['engineStatus'] = 'WAITING_CONNECT';
  private statusMessage = 'Découverte 24/7 de tous les marchés ouverts (Forex, Or, Crypto, Indices, Synthétiques)…';

  private listeners = new Set<(state: AutonomousEngineState) => void>();

  constructor() {
    this.discoveredSymbols = derivClient.getCachedDiscoveredSymbols();
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AutonomousConfig>;
          this.config = {
            ...this.config,
            ...parsed,
            autoEnabled: false,
            realAutoAuthorized: false,
            marketScope: parsed.marketScope || 'ALL_OPEN',
            maxOpenPositions:
              typeof parsed.maxOpenPositions === 'number'
                ? Math.min(MAX_OPEN_POSITIONS, Math.max(1, Math.round(parsed.maxOpenPositions)))
                : 1,
            riskPercent: clampRiskPercent(parsed.riskPercent, 1.5),
            minConfidence: clampMinConfidence(parsed.minConfidence, 80),
            maxLossStreak: clampMaxLossStreak(parsed.maxLossStreak, 2),
            sessionStopLossPct: clampSessionStopLossPct(parsed.sessionStopLossPct, 8),
            maxSessionLossUsd: clampMaxSessionLossUsd(parsed.maxSessionLossUsd, 10),
            riskProfile: parsed.riskProfile || 'AUTO_ADAPTIVE',
            tradingAllocationMode: parsed.tradingAllocationMode || 'DAY_TRADER_WITH_SCALP_SLEEVE',
          };
        }
      } catch {
        // ignore invalid storage
      }
    }
  }

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.bootTimestamp = Date.now();

    derivClient.onBalanceChange(() => {
      this.syncRealThresholdTransition();
      this.emitState();
    });

    derivClient.onAuthChange(() => {
      const modeNow = derivClient.isRealAccount() ? 'REAL' : 'DEMO';
      if (this.lastKnownAccountMode !== modeNow) {
        const hadPrev = this.lastKnownAccountMode !== null;
        this.lastKnownAccountMode = modeNow;
        this.lastRealThresholdState = null;
        if (hadPrev) {
          this.openPositions.clear();
          this.sellingContractIds.clear();
          this.symbolCooldownUntil.clear();
          this.cooldownUntil = 0;
          this.consecutiveLosses = 0;
          this.sessionPnL = 0;
          this.winsCount = 0;
          this.lossCount = 0;
          this.tradesCount = 0;
          this.sessionStartBalance = null;
          this.addLog(
            'SYSTEM',
            `Basculement vers le compte ${modeNow === 'REAL' ? 'Réel' : 'Démo'} — Portefeuille et compteurs réinitialisés.`
          );
        }
      }
      this.syncRealThresholdTransition();
      this.emitState();
    });

    derivClient.onStatusChange((st) => {
      if (st === 'AUTHORIZED') {
        if (this.sessionStartBalance === null) {
          this.sessionStartBalance = derivClient.getBalance();
        }
        this.syncRealThresholdTransition();
        this.refreshDiscoveredMarkets(false).then(() => {
          this.ensureTickSubscriptions();
          if (Date.now() - this.lastWatchlistWarmAt > 25_000) {
            setTimeout(() => {
              void this.warmWatchlistBatch();
            }, 350);
          }
        });
      }
      this.emitState();
    });

    derivClient.onOpenContractsChange((contracts) => {
      this.handleContractsUpdate(contracts);
    });

    // Wake up cleanly whenever user/OS resumes browser tab during 24/7 running
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        derivClient.verifyConnectionHealth(false);
        this.refreshMacroPulse(false);
        this.refreshDiscoveredMarkets(false).then(() => this.runAutonomousCycle());
      }
    });

    this.refreshMacroPulse(true);
    this.ensureTickSubscriptions();

    // Main autonomous loop runs continuously every 3s across all tabs
    this.loopTimer = setInterval(() => {
      this.runAutonomousCycle();
    }, 3000);

    // 24/7 Connection & Session Watchdog every 15s (verify health without flooding balance/portfolio)
    this.watchdogTimer = setInterval(() => {
      const st = derivClient.getStatus();
      if ((st === 'DISCONNECTED' || st === 'ERROR') && (typeof navigator === 'undefined' || navigator.onLine)) {
        derivClient.connect();
      } else if (st === 'AUTHORIZED') {
        derivClient.verifyConnectionHealth(false);
        if (this.openPositions.size > 0 && Date.now() - this.lastWatchdogPortfolioSyncAt > 45_000) {
          this.lastWatchdogPortfolioSyncAt = Date.now();
          derivClient.refreshPortfolioAndBalance();
        }
      }
    }, 15_000);

    setTimeout(() => {
      this.runAutonomousCycle();
    }, 1200);

    this.addLog(
      'SYSTEM',
      this.config.autoEnabled
        ? `Moteur Autonome 24/7 initialisé (${this.config.riskPercent}%/trade · Max ${this.config.maxOpenPositions} positions ouvertes · Tous marchés ouverts).`
        : 'Moteur Autonome en pause (manuel).'
    );
    this.emitState();
  }

  private persistConfig() {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(this.config));
      } catch {
        // ignore
      }
    }
  }

  private reevaluateCachedWatchlist() {
    if (this.watchlistMap.size === 0) return;
    const stakeCalc = this.getStakeCalculation();
    const slotCount = Math.max(this.getLiveOpenContracts().length, this.openPositions.size);

    for (const [sym, snap] of this.watchlistMap.entries()) {
      const ticks = this.ticksCache.get(sym)?.prices || [];
      const candles = this.candlesCache.get(sym)?.candles || [];
      const m5Candles = this.m5CandlesCache.get(sym)?.candles || [];
      const m15Candles = this.m15CandlesCache.get(sym)?.candles || [];
      const h1Candles = this.h1CandlesCache.get(sym)?.candles || [];
      const h4Candles = this.h4CandlesCache.get(sym)?.candles || [];
      const d1Candles = this.d1CandlesCache.get(sym)?.candles || [];
      if (ticks.length < 10 && candles.length < 10) continue;

      const rec = this.discoveredSymbols.find((r) => r.symbol === sym);
      const symMeta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === sym);
      const evaluation = evaluateBotSignal({
        strategy: this.config.strategy,
        ticks,
        candles,
        m5Candles,
        m15Candles,
        h1Candles,
        h4Candles,
        d1Candles,
        executionStyle: 'DAY_TRADING',
        symbol: sym,
        category: snap.category,
        pipSize: rec?.pipSize,
        supportsDigits: symMeta?.supportsDigits ?? snap.category === 'SYNTHETIC',
        minConfidence: this.config.minConfidence,
        stakeUsd: stakeCalc.stake,
        accountBalance: stakeCalc.balance,
        existingOpenCount: slotCount,
        macroRisk: evaluateSymbolMacroRisk(sym, snap.category, this.macroPulse),
      });

      this.watchlistMap.set(sym, {
        ...snap,
        evaluation,
        updatedAt: Date.now(),
      });
    }
  }

  public updateConfig(patch: Partial<AutonomousConfig>) {
    const prev = { ...this.config };

    const clampedMax =
      patch.maxOpenPositions !== undefined
        ? Math.min(MAX_OPEN_POSITIONS, Math.max(1, Math.round(patch.maxOpenPositions)))
        : this.config.maxOpenPositions;

    const clampedRisk =
      patch.riskPercent !== undefined
        ? clampRiskPercent(patch.riskPercent, this.config.riskPercent)
        : this.config.riskPercent;

    const clampedConfidence =
      patch.minConfidence !== undefined
        ? clampMinConfidence(patch.minConfidence, this.config.minConfidence)
        : this.config.minConfidence;

    const clampedStreak =
      patch.maxLossStreak !== undefined
        ? clampMaxLossStreak(patch.maxLossStreak, this.config.maxLossStreak)
        : this.config.maxLossStreak;

    const clampedSessionSL =
      patch.sessionStopLossPct !== undefined
        ? clampSessionStopLossPct(patch.sessionStopLossPct, this.config.sessionStopLossPct)
        : this.config.sessionStopLossPct;

    const clampedMaxSessionLossUsd =
      patch.maxSessionLossUsd !== undefined
        ? clampMaxSessionLossUsd(patch.maxSessionLossUsd, this.config.maxSessionLossUsd)
        : this.config.maxSessionLossUsd;

    const newRiskProfile = patch.riskProfile || this.config.riskProfile;

    this.config = {
      ...this.config,
      ...patch,
      maxOpenPositions: clampedMax,
      riskPercent: clampedRisk,
      minConfidence: clampedConfidence,
      maxLossStreak: clampedStreak,
      sessionStopLossPct: clampedSessionSL,
      maxSessionLossUsd: clampedMaxSessionLossUsd,
      riskProfile: newRiskProfile,
    };

    if (patch.autoEnabled === true) {
      this.consecutiveLosses = 0;
    }

    const rulesChanged =
      prev.riskPercent !== this.config.riskPercent ||
      prev.minConfidence !== this.config.minConfidence ||
      prev.strategy !== this.config.strategy ||
      prev.executionMode !== this.config.executionMode ||
      prev.maxOpenPositions !== this.config.maxOpenPositions ||
      prev.maxLossStreak !== this.config.maxLossStreak ||
      prev.sessionStopLossPct !== this.config.sessionStopLossPct ||
      prev.maxSessionLossUsd !== this.config.maxSessionLossUsd ||
      prev.riskProfile !== this.config.riskProfile ||
      prev.realAutoAuthorized !== this.config.realAutoAuthorized;

    this.persistConfig();

    if (
      prev.scanMode !== this.config.scanMode ||
      prev.selectedSymbol !== this.config.selectedSymbol ||
      prev.marketScope !== this.config.marketScope
    ) {
      this.ensureTickSubscriptions();
      this.warmWatchlistBatch();
    }

    if (rulesChanged) {
      this.reevaluateCachedWatchlist();
      const stakeCalc = this.getStakeCalculation();
      this.addLog(
        'CONFIG',
        `Règles mises à jour : Profil ${this.config.riskProfile} · Risque ${this.config.riskPercent}% ($${stakeCalc.stake.toFixed(2)}) · Concordance min ≥ ${this.config.minConfidence}% · Max ${this.config.maxOpenPositions} pos · Stop série ${this.config.maxLossStreak} · Stop session -${this.config.sessionStopLossPct}% (max -$${this.config.maxSessionLossUsd}$).`
      );
    }

    this.emitState();

    if (this.config.autoEnabled && rulesChanged && !this.isCycleBusy) {
      this.runAutonomousCycle();
    }
  }

  public resetStreakAndResume() {
    this.consecutiveLosses = 0;
    this.cooldownUntil = 0;

    if (this.sessionStartBalance && this.sessionStartBalance > 0) {
      const maxLossUsd = (this.sessionStartBalance * this.config.sessionStopLossPct) / 100;
      if (this.sessionPnL <= -maxLossUsd || (this.config.maxSessionLossUsd && this.sessionPnL <= -this.config.maxSessionLossUsd)) {
        this.sessionPnL = 0;
        this.sessionStartBalance = derivClient.getBalance();
      }
    }

    this.config = {
      ...this.config,
      autoEnabled: true,
      realAutoAuthorized: derivClient.isRealAccount() ? true : this.config.realAutoAuthorized,
    };
    this.persistConfig();
    this.addLog(
      'SYSTEM',
      `Compteur de sécurité réinitialisé — Scan 24/7 actif (${this.config.riskPercent}%/trade · Concordance ≥ ${this.config.minConfidence}% · Max ${this.config.maxOpenPositions} pos · SL session -$${this.config.maxSessionLossUsd}$).`
    );
    this.emitState();
    this.runAutonomousCycle();
  }

  public async emergencyStopAll(): Promise<{ closedCount: number; message: string }> {
    this.config = { ...this.config, autoEnabled: false };
    this.persistConfig();

    const openList = Array.from(this.openPositions.values());
    let closedCount = 0;

    for (const pos of openList) {
      this.sellingContractIds.add(pos.contractId);
      try {
        const sold = await derivClient.sellContract(pos.contractId, 0);
        if (sold) closedCount++;
      } catch {
        // ignore
      }
    }

    this.openPositions.clear();
    this.sellingContractIds.clear();
    this.cooldownUntil = Date.now() + 60_000;
    this.engineStatus = 'PAUSED';
    this.statusMessage = `ARRÊT D'URGENCE EXÉCUTÉ : ${closedCount} position(s) fermée(s) et bot neutralisé.`;
    this.addLog('SYSTEM', this.statusMessage);
    this.emitState();

    return { closedCount, message: this.statusMessage };
  }

  public async forceClosePosition(contractId: number) {
    const pos = this.openPositions.get(contractId);
    if (!pos) return;
    this.addLog('SYSTEM', `Clôture manuelle immédiate demandée sur #${contractId} (${pos.displayName})…`, pos.stakeUsd);
    await derivClient.sellContract(contractId, 0);
  }

  public async forceCloseActivePosition() {
    const first = Array.from(this.openPositions.values())[0];
    if (first) {
      await this.forceClosePosition(first.contractId);
    }
  }

  private async refreshDiscoveredMarkets(force = false) {
    // Refresh open/closed market status every 60s for continuous 24/7 session handoff
    if (!force && Date.now() - this.lastDiscoveryAt < 60_000 && this.discoveredSymbols.length > 0) {
      return;
    }
    const list = await derivClient.fetchActiveSymbols(force);
    if (list.length > 0) {
      const prevOpenCount = this.discoveredSymbols.filter((s) => s.exchangeIsOpen && !s.isTradingSuspended).length;
      this.discoveredSymbols = list;
      this.lastDiscoveryAt = Date.now();
      const openCount = list.filter((s) => s.exchangeIsOpen && !s.isTradingSuspended).length;
      if (prevOpenCount !== openCount || force) {
        this.addLog(
          'SYSTEM',
          `Scan 24/7 : ${openCount} marchés Deriv ouverts actuellement (Forex, Or/Métaux, Crypto, Indices, Synthétiques).`
        );
      }
    }
  }

  private getOpenSymbols(): DerivDiscoveredSymbol[] {
    const source =
      this.discoveredSymbols.length > 0
        ? this.discoveredSymbols
        : derivClient.getCachedDiscoveredSymbols();
    return source.filter((s) => s.exchangeIsOpen && !s.isTradingSuspended);
  }

  private getTargetSymbolRecords(): DerivDiscoveredSymbol[] {
    const open = this.getOpenSymbols();
    const { targets, used247Fallback } = selectTradableUniverse(
      open,
      this.config.scanMode,
      this.config.marketScope,
      this.config.selectedSymbol
    );
    this.is247FallbackActive = used247Fallback;
    return targets;
  }

  private ensureTickSubscriptions() {
    const targets = this.getTargetSymbolRecords();
    const maxSubs = this.config.autoEnabled ? 8 : 4;
    const streamTargets = new Set<string>(
      targets
        .filter((t) => derivClient.isSymbolMarketOpen(t.symbol))
        .slice(0, maxSubs)
        .map((t) => t.symbol)
    );
    for (const pos of this.openPositions.values()) {
      streamTargets.add(pos.symbol);
    }

    for (const [sym, unsub] of this.tickUnsubs.entries()) {
      if (!streamTargets.has(sym)) {
        unsub();
        this.tickUnsubs.delete(sym);
      }
    }

    for (const sym of streamTargets) {
      if (!this.tickUnsubs.has(sym)) {
        const unsub = derivClient.subscribeTick(sym, (spot) => {
          const prev = this.ticksCache.get(sym)?.prices || [];
          this.ticksCache.set(sym, {
            prices: [...prev.slice(-139), spot],
            fetchedAt: Date.now(),
          });
        });
        this.tickUnsubs.set(sym, unsub);
      }
    }
  }

  private async refreshMacroPulse(force = false) {
    if (typeof fetch === 'undefined') return;
    if (!force && Date.now() - this.lastMacroFetchAt < 60_000) return;

    try {
      const res = await fetch(force ? '/api/macro/pulse?refresh=1' : '/api/macro/pulse');
      if (!res.ok) return;
      const pulse = (await res.json()) as MacroRiskPulse;
      this.macroPulse = pulse;
      this.lastMacroFetchAt = Date.now();

      if (pulse.globalRiskLevel !== this.lastMacroRiskLevel) {
        this.lastMacroRiskLevel = pulse.globalRiskLevel;
        if (pulse.globalRiskLevel === 'CRITICAL_EVENT') {
          this.addLog('MACRO', pulse.summary);
        } else if (pulse.globalRiskLevel === 'ELEVATED_CAUTION') {
          this.addLog('MACRO', pulse.summary);
        }
      }
    } catch {
      // Keep prior pulse snapshot if network is momentarily busy
    }
  }

  private async warmSymbolData(symbol: string, forceRefresh = false) {
    const existingTicks = this.ticksCache.get(symbol);
    const isLiveStreamed = this.tickUnsubs.has(symbol) && derivClient.isSymbolReceivingLiveTicks(symbol);
    const needTicks =
      !existingTicks ||
      existingTicks.prices.length < 60 ||
      (!isLiveStreamed && Date.now() - existingTicks.fetchedAt > 8_000) ||
      forceRefresh;

    const now = Date.now();
    const cachedCandles = this.candlesCache.get(symbol);
    const needCandles = forceRefresh || !cachedCandles || now - cachedCandles.fetchedAt > 35_000;

    const cachedM5 = this.m5CandlesCache.get(symbol);
    const needM5 = forceRefresh || !cachedM5 || now - cachedM5.fetchedAt > 90_000;

    const cachedM15 = this.m15CandlesCache.get(symbol);
    const needM15 = forceRefresh || !cachedM15 || now - cachedM15.fetchedAt > 180_000;

    const cachedH1 = this.h1CandlesCache.get(symbol);
    const needH1 = forceRefresh || !cachedH1 || now - cachedH1.fetchedAt > 360_000;

    const cachedH4 = this.h4CandlesCache.get(symbol);
    const needH4 = forceRefresh || !cachedH4 || now - cachedH4.fetchedAt > 900_000;

    const cachedD1 = this.d1CandlesCache.get(symbol);
    const needD1 = forceRefresh || !cachedD1 || now - cachedD1.fetchedAt > 1_800_000;

    if (!needTicks && !needCandles && !needM5 && !needM15 && !needH1 && !needH4 && !needD1) return;

    const [ticks, candles, m5Candles, m15Candles, h1Candles, h4Candles, d1Candles] = await Promise.all([
      needTicks ? derivClient.fetchTicksHistory(symbol, 120) : Promise.resolve([]),
      needCandles ? derivClient.fetchCandlesHistory(symbol, 60, 80) : Promise.resolve([]),
      needM5 ? derivClient.fetchCandlesHistory(symbol, 300, 65) : Promise.resolve([]),
      needM15 ? derivClient.fetchCandlesHistory(symbol, 900, 55) : Promise.resolve([]),
      needH1 ? derivClient.fetchCandlesHistory(symbol, 3600, 55) : Promise.resolve([]),
      needH4 ? derivClient.fetchCandlesHistory(symbol, 14400, 42) : Promise.resolve([]),
      needD1 ? derivClient.fetchCandlesHistory(symbol, 86400, 25) : Promise.resolve([]),
    ]);

    const doneAt = Date.now();
    if (ticks.length > 0) {
      this.ticksCache.set(symbol, { prices: ticks.slice(-140), fetchedAt: doneAt });
    }
    if (candles.length > 0) {
      this.candlesCache.set(symbol, { candles, fetchedAt: doneAt });
    }
    if (m5Candles.length > 0) {
      this.m5CandlesCache.set(symbol, { candles: m5Candles, fetchedAt: doneAt });
    }
    if (m15Candles.length > 0) {
      this.m15CandlesCache.set(symbol, { candles: m15Candles, fetchedAt: doneAt });
    }
    if (h1Candles.length > 0) {
      this.h1CandlesCache.set(symbol, { candles: h1Candles, fetchedAt: doneAt });
    }
    if (h4Candles.length > 0) {
      this.h4CandlesCache.set(symbol, { candles: h4Candles, fetchedAt: doneAt });
    }
    if (d1Candles.length > 0) {
      this.d1CandlesCache.set(symbol, { candles: d1Candles, fetchedAt: doneAt });
    }
  }

  private async warmWatchlistBatch() {
    if (this.isWarmingWatchlist) return;
    this.isWarmingWatchlist = true;
    this.lastWatchlistWarmAt = Date.now();
    try {
      const allRecords = this.getTargetSymbolRecords();
      const records = this.config.autoEnabled ? allRecords : allRecords.slice(0, 6);
      const batchSize = 2;
      for (let i = 0; i < records.length; i += batchSize) {
        const chunk = records.slice(i, i + batchSize);
        await Promise.all(chunk.map((r) => this.warmSymbolData(r.symbol, false)));
        if (i + batchSize < records.length) {
          await new Promise((resolve) => setTimeout(resolve, 220));
        }
      }
      this.emitState();
    } finally {
      this.isWarmingWatchlist = false;
    }
  }

  private adoptOrUpdateOpenContracts(contracts: DerivOpenContract[]) {
    for (const c of contracts) {
      const isClosed = c.is_sold === 1 || c.is_expired === 1;
      const existing = this.openPositions.get(c.contract_id);

      if (existing) {
        const profit = Number((c.profit ?? existing.currentProfitUsd).toFixed(2));
        const peak = Math.max(existing.peakProfitUsd, profit);

        if (isClosed) {
          const won = c.status === 'won' || profit > 0;
          if (won) {
            this.winsCount += 1;
            this.consecutiveLosses = 0;
            this.symbolCooldownUntil.set(existing.symbol, Date.now() + 8_000);
          } else {
            this.lossCount += 1;
            this.consecutiveLosses += 1;
            // 3-minute (180s) quarantine on the losing asset to avoid repeated whipsaw losses
            this.symbolCooldownUntil.set(existing.symbol, Date.now() + 180_000);
            // 60-second cooldown before any new auto-entry to let spread and volatility settle
            this.cooldownUntil = Date.now() + 60_000;
          }
          this.sessionPnL = Number((this.sessionPnL + profit).toFixed(2));

          this.addLog(
            existing.contractType,
            `Contrat #${existing.contractId} (${existing.displayName}) ${won ? 'GAGNÉ' : 'CLÔTURÉ'} : ${profit >= 0 ? '+' : ''}$${profit.toFixed(2)} USD`,
            existing.stakeUsd,
            won ? 'WIN' : 'LOSS',
            profit
          );

          if (typeof fetch !== 'undefined') {
            const authInfo = derivClient.getAuthInfo();
            const accId = authInfo?.loginid || (derivClient.isRealAccount() ? 'REAL' : 'DEMO');
            const accMode = derivClient.isRealAccount() ? 'REAL' : 'DEMO';
            const nowSec = Math.floor(Date.now() / 1000);
            fetch('/api/ledger/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                trades: [
                  {
                    id: `${accId}_${existing.contractId}`,
                    accountId: accId,
                    accountMode: accMode,
                    contractId: existing.contractId,
                    symbol: existing.symbol,
                    contractType: existing.contractType,
                    buyPrice: existing.stakeUsd,
                    sellPrice: Number(Math.max(0, existing.stakeUsd + profit).toFixed(2)),
                    profit,
                    purchaseTime: existing.openedAt,
                    sellTime: nowSec,
                    shortcode: `${existing.contractType}_${existing.symbol}`,
                  },
                ],
                modeFilter: accMode,
                referenceBalanceUsd: derivClient.getBalance(),
              }),
            }).catch(() => undefined);
          }

          this.openPositions.delete(c.contract_id);
          this.sellingContractIds.delete(c.contract_id);
          this.lastTrailingLogFloor.delete(c.contract_id);

          if (this.consecutiveLosses >= this.config.maxLossStreak) {
            this.config = { ...this.config, autoEnabled: false };
            this.persistConfig();
            this.addLog(
              'SYSTEM',
              `Protection capital activée : ${this.config.maxLossStreak} pertes consécutives atteintes. Auto-Bot mis en pause.`
            );
          }
        } else {
          this.openPositions.set(c.contract_id, {
            ...existing,
            currentProfitUsd: profit,
            peakProfitUsd: peak,
            lockedTrailingFloorUsd:
              c.trailing_floor_usd !== undefined && c.trailing_floor_usd !== null
                ? Math.max(existing.lockedTrailingFloorUsd ?? 0, c.trailing_floor_usd) || null
                : existing.lockedTrailingFloorUsd,
            currentSpot: c.current_spot ?? existing.currentSpot,
            entrySpot: c.entry_spot ?? existing.entrySpot,
          });
        }
        continue;
      }

      // Adopt open contract synced from Deriv portfolio (e.g., after reload/reconnect)
      if (!isClosed && c.symbol) {
        const symMeta =
          this.discoveredSymbols.find((s) => s.symbol === c.symbol) ||
          POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === c.symbol);
        const dir: 'UP' | 'DOWN' =
          c.contract_type === 'MULTDOWN' || c.contract_type === 'PUT' || c.contract_type === 'PUTE'
            ? 'DOWN'
            : 'UP';
        const stake = Math.max(0.35, Number(c.buy_price || 1));
        this.openPositions.set(c.contract_id, {
          contractId: c.contract_id,
          symbol: c.symbol,
          displayName: symMeta?.displayName || c.symbol,
          category: symMeta?.category || classifyDerivMarketCategory('', '', c.symbol),
          direction: dir,
          contractType: c.contract_type || (dir === 'UP' ? 'MULTUP' : 'MULTDOWN'),
          stakeUsd: stake,
          stopLossUsd: Number((c.stop_loss_usd ?? stake * 0.45).toFixed(2)),
          takeProfitUsd: Number((c.take_profit_usd ?? stake * 1.45).toFixed(2)),
          currentProfitUsd: Number((c.profit ?? 0).toFixed(2)),
          peakProfitUsd: Math.max(0, Number((c.profit ?? 0).toFixed(2))),
          entrySpot: c.entry_spot ?? null,
          currentSpot: c.current_spot ?? null,
          openedAt: c.date_start || Math.floor(Date.now() / 1000),
          tradingStyle: 'DAY_TRADING',
          lockedTrailingFloorUsd: c.trailing_floor_usd ?? null,
          trailingTierLabel: null,
          progressToTpPct: 0,
          management: null,
        });
      }
    }
  }

  private handleContractsUpdate(contracts: DerivOpenContract[]) {
    this.adoptOrUpdateOpenContracts(contracts);
    if (contracts.length === 0 && this.openPositions.size > 0 && derivClient.isLiveSyncedWithDeriv()) {
      this.openPositions.clear();
      this.sellingContractIds.clear();
    }
    this.emitState();
  }

  private getLiveOpenContracts(): DerivOpenContract[] {
    return derivClient.getOpenContracts().filter((c) => c.is_sold === 0 && c.is_expired === 0);
  }

  private isPositionMarketOpen(symbol: string): boolean {
    if (!symbol) return true;
    const upper = symbol.toUpperCase();
    const match = this.discoveredSymbols.find((s) => {
      const sUp = s.symbol.toUpperCase();
      return sUp === upper || sUp === `FRX${upper}` || sUp === `CRY${upper}` || upper === `FRX${sUp}` || upper === `CRY${sUp}`;
    });
    if (match && (!match.exchangeIsOpen || match.isTradingSuspended)) {
      return false;
    }
    return derivClient.isSymbolMarketOpen(symbol);
  }

  private getMinStakeForMode(): number {
    return this.config.executionMode === 'MULTIPLIER_SL_TP' ? 1.0 : 0.35;
  }

  private getMinAccountBalanceForMode(): number {
    return derivClient.isRealAccount() ? REAL_ACCOUNT_MIN_BALANCE_USD : 0;
  }

  private syncRealThresholdTransition() {
    if (!derivClient.isRealAccount() || !derivClient.isLiveSyncedWithDeriv()) {
      return;
    }
    const bal = derivClient.getBalance();
    const stateNow: 'ELIGIBLE' | 'BELOW_MIN' = bal >= REAL_ACCOUNT_MIN_BALANCE_USD ? 'ELIGIBLE' : 'BELOW_MIN';
    if (this.lastRealThresholdState === stateNow) return;

    const prev = this.lastRealThresholdState;
    this.lastRealThresholdState = stateNow;

    if (stateNow === 'BELOW_MIN') {
      this.addLog(
        'REAL',
        `Compte Réel à $${bal.toFixed(2)} USD (< $${REAL_ACCOUNT_MIN_BALANCE_USD.toFixed(2)} min) — Prises de position automatiques en veille.`
      );
    } else if (prev === 'BELOW_MIN' || prev === null) {
      const stake = computeDynamicStake(
        bal,
        this.config.riskPercent,
        this.getMinStakeForMode(),
        REAL_ACCOUNT_MIN_BALANCE_USD
      );
      this.addLog(
        'REAL',
        `Compte Réel actualisé à $${bal.toFixed(2)} USD (≥ $${REAL_ACCOUNT_MIN_BALANCE_USD.toFixed(2)}) — Prise de position automatique active (${stake.formulaLabel}).`
      );
    }
  }

  public getStakeCalculation(): DynamicStakeCalculation {
    const balance = derivClient.getBalance();
    return computeDynamicStake(
      balance,
      this.config.riskPercent,
      this.getMinStakeForMode(),
      this.getMinAccountBalanceForMode()
    );
  }

  private async runAutonomousCycle() {
    if (this.isCycleBusy) return;
    this.isCycleBusy = true;

    try {
      const connStatus = derivClient.getStatus();
      this.syncRealThresholdTransition();
      const stakeCalc = this.getStakeCalculation();

      if (
        (connStatus === 'CONNECTING' || connStatus === 'CONNECTED') &&
        Date.now() - this.bootTimestamp < 8500
      ) {
        this.engineStatus = 'WAITING_CONNECT';
        this.statusMessage = 'Connexion sécurisée aux serveurs Deriv en cours…';
        this.emitState();
        return;
      }

      // Always sync open contracts snapshot with Deriv
      this.adoptOrUpdateOpenContracts(derivClient.getOpenContracts());

      if (!this.config.autoEnabled) {
        this.engineStatus = 'PAUSED';
        this.statusMessage = `Auto-Trading en pause · Règles prêtes : ${this.config.riskPercent}% ($${stakeCalc.stake.toFixed(2)}) · Concordance ≥ ${this.config.minConfidence}% · Max ${this.config.maxOpenPositions} pos.`;
        this.emitState();
        return;
      }

      if (derivClient.isRealAccount() && !derivClient.isLiveSyncedWithDeriv()) {
        this.engineStatus = 'WAITING_CONNECT';
        this.statusMessage = 'Compte Réel en attente de synchronisation Deriv…';
        this.emitState();
        return;
      }

      if (derivClient.isRealAccount() && !this.config.realAutoAuthorized) {
        this.engineStatus = this.openPositions.size > 0 ? 'IN_POSITION' : 'PAUSED';
        this.statusMessage =
          'Compte Réel protégé : activez « Autoriser Auto-Trading Réel » dans les Règles du Risque pour exécuter en argent réel.';
        this.emitState();
        return;
      }

      if (!this.sessionStartBalance || this.sessionStartBalance <= 0) {
        this.sessionStartBalance = derivClient.getBalance();
      }

      if (this.sessionStartBalance > 0) {
        const pctLossCap = Number(
          ((this.sessionStartBalance * this.config.sessionStopLossPct) / 100).toFixed(2)
        );
        const hardUsdCap = this.config.maxSessionLossUsd || 10;
        const effectiveLossCap = Math.min(pctLossCap, hardUsdCap);

        if (effectiveLossCap > 0 && this.sessionPnL <= -effectiveLossCap) {
          this.config = { ...this.config, autoEnabled: false };
          this.persistConfig();
          this.engineStatus = 'PAUSED';
          this.statusMessage = `Bouclier Capital : Stop-Loss Session atteint (-$${Math.abs(this.sessionPnL).toFixed(2)} ≥ -$${effectiveLossCap.toFixed(2)} USD). Moteur verrouillé pour stopper net les pertes.`;
          this.addLog('SYSTEM', this.statusMessage);
          this.emitState();
          return;
        }
      }

      // Refresh live market open/closed states first if stale so closed-market trades never block open slots
      await this.refreshDiscoveredMarkets(false);

      // 1. Monitor & manage ALL currently open positions (skip closed markets — they count as 0 slots until reopen)
      const openList = Array.from(this.openPositions.values());
      if (openList.length > 0) {
        const liveOpenSnapshots = derivClient.getOpenContracts();

        for (const pos of openList) {
          const openSnap = liveOpenSnapshots.find((c) => c.contract_id === pos.contractId);
          if (openSnap && (openSnap.is_sold === 1 || openSnap.is_expired === 1)) {
            this.adoptOrUpdateOpenContracts([openSnap]);
            continue;
          }

          const marketOpen = this.isPositionMarketOpen(pos.symbol);
          if (!marketOpen) {
            this.openPositions.set(pos.contractId, {
              ...pos,
              isMarketClosed: true,
              currentProfitUsd: Number((openSnap?.profit ?? pos.currentProfitUsd).toFixed(2)),
              currentSpot: openSnap?.current_spot ?? pos.currentSpot,
              management: {
                action: 'HOLD',
                reason: `Marché fermé : position gelée et comptée comme nulle (0/${this.config.maxOpenPositions}) jusqu’à réouverture.`,
                reversalScore: 0,
                trailingFloorUsd: null,
              },
            });
            continue;
          }

          await this.warmSymbolData(pos.symbol, false);

          const ticks = this.ticksCache.get(pos.symbol)?.prices || [];
          const candles = this.candlesCache.get(pos.symbol)?.candles || [];
          const m5Candles = this.m5CandlesCache.get(pos.symbol)?.candles || [];
          const m15Candles = this.m15CandlesCache.get(pos.symbol)?.candles || [];
          const h1Candles = this.h1CandlesCache.get(pos.symbol)?.candles || [];
          const macroRisk = evaluateSymbolMacroRisk(pos.symbol, pos.category, this.macroPulse);

          const currentProfit = Number((openSnap?.profit ?? pos.currentProfitUsd).toFixed(2));
          const peakProfit = Math.max(pos.peakProfitUsd, currentProfit);

          const mgmt = evaluateOpenPositionManagement({
            direction: pos.direction,
            stakeUsd: pos.stakeUsd,
            currentProfitUsd: currentProfit,
            peakProfitUsd: peakProfit,
            stopLossUsd: pos.stopLossUsd,
            takeProfitUsd: pos.takeProfitUsd,
            lockedTrailingFloorUsd: pos.lockedTrailingFloorUsd ?? null,
            ticks,
            candles,
            m5Candles,
            m15Candles,
            h1Candles,
            symbol: pos.symbol,
            macroRisk,
          });

          const prevFloor = pos.lockedTrailingFloorUsd ?? 0;
          const nextFloor =
            mgmt.trailingFloorUsd !== null && mgmt.trailingFloorUsd > 0
              ? Number(Math.max(prevFloor, mgmt.trailingFloorUsd).toFixed(2))
              : prevFloor > 0
              ? prevFloor
              : null;

          if (
            mgmt.action === 'HOLD' &&
            nextFloor !== null &&
            nextFloor > 0 &&
            nextFloor > (this.lastTrailingLogFloor.get(pos.contractId) ?? 0) + 0.01
          ) {
            this.lastTrailingLogFloor.set(pos.contractId, nextFloor);
            this.addLog(
              'TRAILING_GREEN',
              `[${pos.displayName}] SL repoussé en vert (+$${nextFloor.toFixed(2)} sécurisés · ${mgmt.trailingTierLabel || 'Protection gain'} · ${mgmt.progressToTpPct ?? 0}% du TP)`,
              pos.stakeUsd
            );
            void derivClient.updateContractTrailingProtection(pos.contractId, {
              trailingFloorUsd: nextFloor,
              stopLossUsd: pos.stopLossUsd,
              takeProfitUsd: pos.takeProfitUsd,
            });
          }

          this.openPositions.set(pos.contractId, {
            ...pos,
            isMarketClosed: false,
            currentProfitUsd: currentProfit,
            peakProfitUsd: peakProfit,
            lockedTrailingFloorUsd: nextFloor,
            trailingTierLabel: mgmt.trailingTierLabel ?? pos.trailingTierLabel ?? null,
            progressToTpPct: mgmt.progressToTpPct ?? pos.progressToTpPct ?? 0,
            currentSpot: openSnap?.current_spot ?? pos.currentSpot,
            management: mgmt,
          });

          if (
            mgmt.action !== 'HOLD' &&
            !this.sellingContractIds.has(pos.contractId) &&
            (pos.contractType === 'MULTUP' || pos.contractType === 'MULTDOWN')
          ) {
            this.sellingContractIds.add(pos.contractId);
            this.addLog(pos.contractType, `[${pos.displayName}] ${mgmt.reason}`, pos.stakeUsd);
            const soldOk = await derivClient.sellContract(pos.contractId, 0);
            if (!soldOk) {
              this.sellingContractIds.delete(pos.contractId);
            }
          }
        }
      }

      // 2. Enforce STRICT MAX 3 OPEN POSITIONS cap ONLY on open-market trades (closed markets count as 0!)
      const liveOpenContracts = this.getLiveOpenContracts();
      const slotCheck = evaluateMarketAwarePositionSlots({
        liveOpenSymbols: liveOpenContracts.map((c) => c.symbol),
        trackedOpenSymbols: Array.from(this.openPositions.values()).map((p) => p.symbol),
        configuredMax: this.config.maxOpenPositions,
        isMarketOpen: (sym) => this.isPositionMarketOpen(sym),
      });

      if (!slotCheck.canOpenMore) {
        this.engineStatus = 'IN_POSITION';
        this.statusMessage = `${slotCheck.currentOpen}/${slotCheck.effectiveCap} positions ouvertes (plafond atteint) — Surveillance continue SL/TP & renversements sans nouvelle ouverture.`;
        this.emitState();
        return;
      }

      // 3. Check dynamic balance sizing BEFORE looking for an entry
      if (!stakeCalc.canTrade) {
        this.engineStatus = slotCheck.currentOpen > 0 ? 'IN_POSITION' : 'BLOCKED_BALANCE';
        this.statusMessage = stakeCalc.reason;
        this.emitState();
        return;
      }

      // 4. Respect post-loss cooldown & entry spacing (prevents simultaneous burst orders)
      if (Date.now() < this.cooldownUntil || Date.now() - this.lastEntryAt < 5000) {
        this.engineStatus = slotCheck.currentOpen > 0 ? 'IN_POSITION' : 'COOLDOWN';
        const rem = Math.max(
          1,
          Math.ceil(Math.max(this.cooldownUntil - Date.now(), 5000 - (Date.now() - this.lastEntryAt)) / 1000)
        );
        const closedNote =
          slotCheck.closedMarketOpenCount > 0
            ? ` (+${slotCheck.closedMarketOpenCount} marché fermé = 0)`
            : '';
        this.statusMessage =
          slotCheck.currentOpen > 0
            ? `${slotCheck.currentOpen}/${slotCheck.effectiveCap} positions actives${closedNote} · Attente (${rem}s) avant prochain scan…`
            : `Pause sécurité (${rem}s)${closedNote} avant scan 24/7 (${slotCheck.remainingSlots} places dispo)…`;
        this.emitState();
        return;
      }

      // 5. Refresh live open Deriv markets + real-time economic/political pulse
      await Promise.all([
        this.refreshDiscoveredMarkets(false),
        this.refreshMacroPulse(false),
      ]);
      this.ensureTickSubscriptions();

      this.engineStatus = 'SCANNING';
      const targetRecords = this.getTargetSymbolRecords();
      const openSymbolsSet = new Set<string>([
        ...Array.from(this.openPositions.values()).map((p) => normalizeMarketLockKey(p.symbol)),
        ...liveOpenContracts.map((c) => normalizeMarketLockKey(c.symbol)).filter(Boolean),
        ...Array.from(derivClient.getOpenMarketKeys()),
      ]);

      const scannedList: ScannedAssetSnapshot[] = [];
      const batchSize = 6;

      for (let i = 0; i < targetRecords.length; i += batchSize) {
        const chunk = targetRecords.slice(i, i + batchSize);
        await Promise.all(chunk.map((r) => this.warmSymbolData(r.symbol, false)));

        for (const rec of chunk) {
          const ticks = this.ticksCache.get(rec.symbol)?.prices || [];
          const candles = this.candlesCache.get(rec.symbol)?.candles || [];
          const m5Candles = this.m5CandlesCache.get(rec.symbol)?.candles || [];
          const m15Candles = this.m15CandlesCache.get(rec.symbol)?.candles || [];
          const h1Candles = this.h1CandlesCache.get(rec.symbol)?.candles || [];
          const h4Candles = this.h4CandlesCache.get(rec.symbol)?.candles || [];
          const d1Candles = this.d1CandlesCache.get(rec.symbol)?.candles || [];
          const symMeta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === rec.symbol);
          const macroRisk = evaluateSymbolMacroRisk(rec.symbol, rec.category, this.macroPulse);

          const evaluation = evaluateBotSignal({
            strategy: this.config.strategy,
            ticks,
            candles,
            m5Candles,
            m15Candles,
            h1Candles,
            h4Candles,
            d1Candles,
            executionStyle: 'DAY_TRADING',
            symbol: rec.symbol,
            category: rec.category,
            pipSize: rec.pipSize,
            supportsDigits: symMeta?.supportsDigits ?? rec.category === 'SYNTHETIC',
            minConfidence: this.config.minConfidence,
            stakeUsd: stakeCalc.stake,
            accountBalance: stakeCalc.balance,
            existingOpenCount: slotCheck.currentOpen,
            macroRisk,
          });

          const snap: ScannedAssetSnapshot = {
            symbol: rec.symbol,
            displayName: rec.displayName || symMeta?.displayName || rec.symbol,
            category: rec.category,
            evaluation,
            updatedAt: Date.now(),
          };
          this.watchlistMap.set(rec.symbol, snap);
          scannedList.push(snap);
        }
      }

      this.lastScanAt = Date.now();

      // Exclude symbols already holding an open position, in per-symbol cooldown, or conflicting via correlation
      const now = Date.now();
      const openDirRefs: Array<{ symbol: string; direction: 'UP' | 'DOWN' }> = [
        ...Array.from(this.openPositions.values()).map((p) => ({ symbol: p.symbol, direction: p.direction })),
        ...liveOpenContracts.map((c) => ({
          symbol: c.symbol,
          direction: (c.contract_type === 'MULTDOWN' || c.contract_type === 'PUT' || c.contract_type === 'PUTE'
            ? 'DOWN'
            : 'UP') as 'UP' | 'DOWN',
        })),
      ];

      let tradeCandidates = scannedList
        .filter((s) => {
          const marketKey = normalizeMarketLockKey(s.symbol);
          if (
            s.evaluation.action !== 'TRADE' ||
            s.evaluation.direction === null ||
            openSymbolsSet.has(marketKey) ||
            derivClient.hasActivePositionOnMarket(s.symbol).locked ||
            (this.symbolCooldownUntil.get(s.symbol) || 0) > now
          ) {
            return false;
          }
          const corr = hasAutonomousCorrelationConflict(s.symbol, s.evaluation.direction, openDirRefs);
          return !corr.blocked;
        })
        .sort((a, b) => {
          const scoreA = a.evaluation.confidence * a.evaluation.riskPlan.riskRewardRatio;
          const scoreB = b.evaluation.confidence * b.evaluation.riskPlan.riskRewardRatio;
          return scoreB - scoreA;
        });

      // Controlled Scalping Sleeve (max 1 concurrent minor scalp with tight SL/TP so money keeps working
      // while waiting for M1->H4 Day Trading alignment; automatically paused during geopolitical/macro shocks)
      const openScalpCount = Array.from(this.openPositions.values()).filter(
        (p) => !p.isMarketClosed && p.tradingStyle === 'CONTROLLED_SCALP'
      ).length;
      const allowScalpSleeve =
        this.config.tradingAllocationMode !== 'DAY_TRADING_ONLY' &&
        openScalpCount < 1 &&
        this.macroPulse?.globalRiskLevel !== 'CRITICAL_EVENT' &&
        this.macroPulse?.globalRiskLevel !== 'ELEVATED_CAUTION';

      if (tradeCandidates.length === 0 && allowScalpSleeve) {
        const scalpConfidenceFloor = Math.min(82, Math.max(76, this.config.minConfidence - 2));
        const scalpCandidates: ScannedAssetSnapshot[] = [];

        for (const rec of targetRecords.slice(0, 12)) {
          const marketKey = normalizeMarketLockKey(rec.symbol);
          if (
            openSymbolsSet.has(marketKey) ||
            derivClient.hasActivePositionOnMarket(rec.symbol).locked ||
            (this.symbolCooldownUntil.get(rec.symbol) || 0) > now
          ) {
            continue;
          }
          const ticks = this.ticksCache.get(rec.symbol)?.prices || [];
          const candles = this.candlesCache.get(rec.symbol)?.candles || [];
          const m5Candles = this.m5CandlesCache.get(rec.symbol)?.candles || [];
          const m15Candles = this.m15CandlesCache.get(rec.symbol)?.candles || [];
          const h1Candles = this.h1CandlesCache.get(rec.symbol)?.candles || [];
          const symMeta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === rec.symbol);
          const macroRisk = evaluateSymbolMacroRisk(rec.symbol, rec.category, this.macroPulse);

          const scalpEval = evaluateBotSignal({
            strategy: this.config.strategy,
            ticks,
            candles,
            m5Candles,
            m15Candles,
            h1Candles,
            executionStyle: 'CONTROLLED_SCALP',
            symbol: rec.symbol,
            category: rec.category,
            pipSize: rec.pipSize,
            supportsDigits: symMeta?.supportsDigits ?? rec.category === 'SYNTHETIC',
            minConfidence: scalpConfidenceFloor,
            stakeUsd: Math.max(1, Number((stakeCalc.stake * 0.6).toFixed(2))),
            accountBalance: stakeCalc.balance,
            existingOpenCount: slotCheck.currentOpen,
            macroRisk,
          });

          if (scalpEval.action === 'TRADE' && scalpEval.direction) {
            const corr = hasAutonomousCorrelationConflict(rec.symbol, scalpEval.direction, openDirRefs);
            if (!corr.blocked) {
              scalpCandidates.push({
                symbol: rec.symbol,
                displayName: rec.displayName || symMeta?.displayName || rec.symbol,
                category: rec.category,
                evaluation: scalpEval,
                updatedAt: Date.now(),
              });
            }
          }
        }

        if (scalpCandidates.length > 0) {
          tradeCandidates = scalpCandidates.sort(
            (a, b) =>
              b.evaluation.confidence * b.evaluation.riskPlan.riskRewardRatio -
              a.evaluation.confidence * a.evaluation.riskPlan.riskRewardRatio
          );
        }
      }

      const bestOverall =
        tradeCandidates[0] ||
        [...scannedList].sort((a, b) => b.evaluation.confidence - a.evaluation.confidence)[0] ||
        null;

      if (tradeCandidates.length === 0) {
        const closedSuffix =
          slotCheck.closedMarketOpenCount > 0
            ? ` (+${slotCheck.closedMarketOpenCount} marché fermé = 0 · ${slotCheck.remainingSlots} places dispo)`
            : '';
        const activePrefix =
          slotCheck.currentOpen > 0
            ? `${slotCheck.currentOpen}/${slotCheck.effectiveCap} pos. ouvertes${closedSuffix} · `
            : slotCheck.closedMarketOpenCount > 0
            ? `${slotCheck.remainingSlots}/${slotCheck.effectiveCap} places libres (${slotCheck.closedMarketOpenCount} en marché fermé = 0) · `
            : '';
        const fallbackNote = this.is247FallbackActive ? ' [Relais 24/7 marchés ouverts]' : '';
        this.statusMessage = bestOverall
          ? `${activePrefix}Scan Day Trading M1→H4 (${targetRecords.length} marchés${fallbackNote}) · Meilleur : ${bestOverall.displayName} (${bestOverall.evaluation.confidence}%/${this.config.minConfidence}%) — ${bestOverall.evaluation.reason}`
          : `${activePrefix}Scan Day Trading M1→H4 & Géopolitique de tous les marchés ouverts…`;
        this.emitState();
        return;
      }

      // 6. Execute at most 1 new trade on the best eligible open market, double-checking market-aware max 3 cap
      for (const candidate of tradeCandidates.slice(0, 4)) {
        const recheckSlots = evaluateMarketAwarePositionSlots({
          liveOpenSymbols: this.getLiveOpenContracts().map((c) => c.symbol),
          trackedOpenSymbols: Array.from(this.openPositions.values()).map((p) => p.symbol),
          configuredMax: this.config.maxOpenPositions,
          isMarketOpen: (sym) => this.isPositionMarketOpen(sym),
        });
        if (
          !recheckSlots.canOpenMore ||
          openSymbolsSet.has(normalizeMarketLockKey(candidate.symbol)) ||
          derivClient.hasActivePositionOnMarket(candidate.symbol).locked
        ) {
          break;
        }

        const candidateStyle: TradingExecutionStyle =
          candidate.evaluation.executionStyle || 'DAY_TRADING';
        const rec = targetRecords.find((r) => r.symbol === candidate.symbol);
        const caps = await derivClient.fetchContractsForSymbol(candidate.symbol);

        const preferMult =
          this.config.executionMode === 'MULTIPLIER_SL_TP' &&
          candidate.evaluation.multiplierContractType !== null;

        let useMultiplier = preferMult && caps.supportsMultiplier;
        const useOption = !useMultiplier && caps.supportsCallPut && caps.minCallDuration !== null;

        if (!useMultiplier && !useOption) {
          if (caps.supportsMultiplier && candidate.evaluation.multiplierContractType !== null) {
            useMultiplier = true;
          } else {
            continue;
          }
        }

        // Exact dynamic calculation of LIVE current balance immediately before trade (+ $10 min on Real)
        const minStakeNeeded = useMultiplier ? 1.0 : 0.35;
        const freshStakeCalc = computeDynamicStake(
          derivClient.getBalance(),
          this.config.riskPercent,
          minStakeNeeded,
          this.getMinAccountBalanceForMode()
        );
        if (!freshStakeCalc.canTrade) {
          this.engineStatus = this.openPositions.size > 0 ? 'IN_POSITION' : 'BLOCKED_BALANCE';
          this.statusMessage = freshStakeCalc.reason;
          this.emitState();
          return;
        }

        const effectiveStakeForStyle =
          candidateStyle === 'CONTROLLED_SCALP'
            ? Math.max(minStakeNeeded, Number((freshStakeCalc.stake * 0.6).toFixed(2)))
            : freshStakeCalc.stake;

        const freshEval = evaluateBotSignal({
          strategy: this.config.strategy,
          ticks: this.ticksCache.get(candidate.symbol)?.prices || [],
          candles: this.candlesCache.get(candidate.symbol)?.candles || [],
          m5Candles: this.m5CandlesCache.get(candidate.symbol)?.candles || [],
          m15Candles: this.m15CandlesCache.get(candidate.symbol)?.candles || [],
          h1Candles: this.h1CandlesCache.get(candidate.symbol)?.candles || [],
          h4Candles: this.h4CandlesCache.get(candidate.symbol)?.candles || [],
          d1Candles: this.d1CandlesCache.get(candidate.symbol)?.candles || [],
          executionStyle: candidateStyle,
          symbol: candidate.symbol,
          category: candidate.category,
          pipSize: rec?.pipSize,
          supportsDigits: caps.supportsDigits,
          minConfidence:
            candidateStyle === 'CONTROLLED_SCALP'
              ? Math.min(82, Math.max(76, this.config.minConfidence - 2))
              : this.config.minConfidence,
          stakeUsd: effectiveStakeForStyle,
          accountBalance: freshStakeCalc.balance,
          existingOpenCount: recheckSlots.currentOpen,
          macroRisk: evaluateSymbolMacroRisk(candidate.symbol, candidate.category, this.macroPulse),
        });

        if (freshEval.action !== 'TRADE' || !freshEval.direction) {
          continue;
        }

        const contractType = useMultiplier
          ? freshEval.multiplierContractType!
          : freshEval.contractType || (freshEval.direction === 'UP' ? 'CALL' : 'PUT');

        let stake = effectiveStakeForStyle;
        let multiplier = caps.defaultMultiplier;

        const isFerrariUnlocked =
          candidateStyle === 'DAY_TRADING' &&
          (freshEval.riskPlan.setupType === 'FERRARI_SNIPER' ||
            Boolean(freshEval.riskPlan.isFerrariUnlocked) ||
            Boolean(freshEval.consensus?.isFerrariSniperUnlocked));

        // Ferrari Day Sniper Autonomous High-Reward Activation (only on full Day Trading setups)
        const isFerrariActive =
          candidateStyle === 'DAY_TRADING' &&
          ((this.config.riskProfile === 'AUTO_ADAPTIVE' && isFerrariUnlocked) ||
            this.config.riskProfile === 'FERRARI_SNIPER');

        if (isFerrariActive && this.consecutiveLosses === 0) {
          const ferrariStake = Number(Math.min(20, Math.max(stake, freshStakeCalc.balance * 0.045)).toFixed(2));
          if (ferrariStake <= freshStakeCalc.balance * 0.08) {
            stake = ferrariStake;
          }
          const boost = freshEval.consensus?.ferrariMultiplierBoost ?? 1.8;
          const boostedMult = Math.round(multiplier * boost);
          const maxAllowed =
            caps.multiplierRange && caps.multiplierRange.length > 0
              ? Math.max(...caps.multiplierRange)
              : 150;
          multiplier = Math.min(maxAllowed, Math.max(multiplier, boostedMult));
        }

        // Anti-martingale defensive reduction: if recovering from 1 loss, scale stake down by 40% to preserve capital
        if (this.consecutiveLosses === 1) {
          const reduced = Math.max(minStakeNeeded, Number((stake * 0.6).toFixed(2)));
          if (reduced < stake) {
            stake = reduced;
          }
        }

        const slUsd = freshEval.riskPlan.stopLossUsd;
        const tpUsd = freshEval.riskPlan.takeProfitUsd;
        const durUnit = caps.minCallDuration?.unit === 'd' ? 'h' : caps.minCallDuration?.unit ?? 'm';
        const durVal = caps.minCallDuration?.value ?? (candidateStyle === 'DAY_TRADING' ? 15 : 5);
        const styleTag = candidateStyle === 'DAY_TRADING' ? 'Day Trading M1→H4' : 'Scalp Contrôlé';

        this.addLog(
          contractType,
          `Position ${recheckSlots.currentOpen + 1}/${recheckSlots.effectiveCap} [${styleTag}] · ${candidate.displayName} [${candidate.category}] (${freshEval.confidence}%${isFerrariActive ? ' · FERRARI DAY SNIPER' : ''}) · Mise $${stake.toFixed(2)}${this.consecutiveLosses === 1 ? ' (Défensif -40%)' : ''} · ${freshEval.riskPlan.rationale}`,
          stake
        );

        const proposal = await derivClient.requestProposalOnce(
          useMultiplier
            ? {
                symbol: candidate.symbol,
                contract_type: contractType,
                amount: stake,
                multiplier,
                limit_order: { stop_loss: slUsd, take_profit: tpUsd },
              }
            : {
                symbol: candidate.symbol,
                contract_type: contractType,
                amount: stake,
                duration: durVal,
                duration_unit: durUnit,
              }
        );

        const buyRes = await derivClient.buyContract(
          proposal.id,
          proposal.ask_price,
          useMultiplier
            ? {
                symbol: candidate.symbol,
                contract_type: contractType,
                payout: proposal.payout,
                multiplier,
                limit_order: { stop_loss: slUsd, take_profit: tpUsd },
              }
            : {
                symbol: candidate.symbol,
                contract_type: contractType,
                duration: durVal,
                duration_unit: durUnit,
                payout: proposal.payout,
              }
        );

        if (!buyRes.ok || !buyRes.contractId) {
          const errText = buyRes.error || 'rejet';
          this.addLog('WARN', `${candidate.displayName} indisponible (${errText}) — marché suivant…`);
          if (/closed|suspended/i.test(errText)) {
            await this.refreshDiscoveredMarkets(true);
          }
          continue;
        }

        this.tradesCount += 1;
        this.lastEntryAt = Date.now();
        const openSnap = derivClient.getOpenContracts().find((c) => c.contract_id === buyRes.contractId);
        const newPos: ActiveAutonomousPosition = {
          contractId: buyRes.contractId,
          symbol: candidate.symbol,
          displayName: candidate.displayName,
          category: candidate.category,
          direction: freshEval.direction,
          contractType,
          stakeUsd: stake,
          stopLossUsd: slUsd,
          takeProfitUsd: tpUsd,
          currentProfitUsd: 0,
          peakProfitUsd: 0,
          entrySpot: openSnap?.entry_spot ?? proposal.spot ?? null,
          currentSpot: openSnap?.current_spot ?? proposal.spot ?? null,
          openedAt: Math.floor(Date.now() / 1000),
          tradingStyle: candidateStyle,
          lockedTrailingFloorUsd: null,
          trailingTierLabel: null,
          progressToTpPct: 0,
          management: null,
        };
        this.openPositions.set(buyRes.contractId, newPos);

        this.engineStatus = 'IN_POSITION';
        this.statusMessage = `Position ${this.openPositions.size}/${recheckSlots.effectiveCap} [${styleTag}] (#${buyRes.contractId} ${candidate.displayName}) · Mise $${stake.toFixed(2)} · SL -$${slUsd.toFixed(2)} / TP +$${tpUsd.toFixed(2)} (SL Vert Progressif actif)`;

        this.addLog(
          contractType,
          `Contrat #${buyRes.contractId} [${styleTag}] ouvert (${this.openPositions.size}/${recheckSlots.effectiveCap}) sur ${candidate.displayName} (${useMultiplier ? `x${multiplier} SL -$${slUsd.toFixed(2)} / TP +$${tpUsd.toFixed(2)}` : `${durVal}${durUnit}`})`,
          stake
        );
        this.emitState();
        return;
      }

      this.cooldownUntil = Date.now() + 4000;
      this.emitState();
    } catch (err) {
      this.addLog('ERROR', `Erreur moteur autonome : ${(err as Error).message}`);
    } finally {
      this.isCycleBusy = false;
    }
  }

  public getState(): AutonomousEngineState {
    const targetRecords = this.getTargetSymbolRecords();
    const watchlist = targetRecords
      .map((rec) => this.watchlistMap.get(rec.symbol))
      .filter((s): s is ScannedAssetSnapshot => Boolean(s))
      .sort((a, b) => {
        if (a.evaluation.action !== b.evaluation.action) {
          return a.evaluation.action === 'TRADE' ? -1 : 1;
        }
        return b.evaluation.confidence - a.evaluation.confidence;
      });

    const openAll = this.getOpenSymbols();
    const categoryCounts: CategoryCoverageCounts = {
      FOREX: openAll.filter((s) => s.category === 'FOREX').length,
      COMMODITIES: openAll.filter((s) => s.category === 'COMMODITIES').length,
      CRYPTO: openAll.filter((s) => s.category === 'CRYPTO').length,
      INDICES: openAll.filter((s) => s.category === 'INDICES').length,
      SYNTHETIC: openAll.filter((s) => s.category === 'SYNTHETIC').length,
      totalOpen: openAll.length,
    };

    const activePositions = Array.from(this.openPositions.values())
      .map((p) => ({
        ...p,
        isMarketClosed: !this.isPositionMarketOpen(p.symbol),
      }))
      .sort((a, b) => b.openedAt - a.openedAt);

    const slotSummary = evaluateMarketAwarePositionSlots({
      liveOpenSymbols: this.getLiveOpenContracts().map((c) => c.symbol),
      trackedOpenSymbols: activePositions.map((p) => p.symbol),
      configuredMax: this.config.maxOpenPositions,
      isMarketOpen: (sym) => this.isPositionMarketOpen(sym),
    });

    const activeOpenMarketPositions = activePositions.filter((p) => !p.isMarketClosed);
    const totalOpenRiskUsd = Number(
      activeOpenMarketPositions.reduce((acc, p) => acc + p.stopLossUsd, 0).toFixed(2)
    );
    const liveBalance = derivClient.getBalance();
    const totalOpenRiskPct =
      liveBalance > 0 ? Number(((totalOpenRiskUsd / liveBalance) * 100).toFixed(2)) : 0;
    const bestSignal = watchlist[0] || null;
    const cooldownLeftSec = Math.max(0, Math.ceil((this.cooldownUntil - Date.now()) / 1000));

    return {
      config: { ...this.config },
      engineStatus: this.engineStatus,
      statusMessage: this.statusMessage,
      is247FallbackActive: this.is247FallbackActive,
      realMinBalanceUsd: REAL_ACCOUNT_MIN_BALANCE_USD,
      stakeCalc: this.getStakeCalculation(),
      activePositions,
      activePosition: activeOpenMarketPositions[0] || activePositions[0] || null,
      activeOpenMarketCount: slotSummary.currentOpen,
      closedMarketPositionsCount: slotSummary.closedMarketOpenCount,
      remainingOpenSlots: slotSummary.remainingSlots,
      maxOpenPositions: slotSummary.effectiveCap,
      bestSignal,
      watchlist,
      discoveredSymbols: openAll,
      categoryCounts,
      macroPulse: this.macroPulse,
      totalOpenRiskUsd,
      totalOpenRiskPct,
      logs: [...this.logs],
      sessionPnL: this.sessionPnL,
      winsCount: this.winsCount,
      lossCount: this.lossCount,
      consecutiveLosses: this.consecutiveLosses,
      tradesCount: this.tradesCount,
      cooldownLeftSec,
      lastScanAt: this.lastScanAt,
    };
  }

  public subscribe(listener: (state: AutonomousEngineState) => void): () => void {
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

  private addLog(type: string, message: string, stake = 0, result?: 'WIN' | 'LOSS', pnl?: number) {
    const entry: AutonomousLogEntry = {
      id: `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Math.floor(Date.now() / 1000),
      symbol: this.config.selectedSymbol,
      type,
      stake,
      result,
      pnl,
      message,
    };
    this.logs = [entry, ...this.logs.slice(0, 59)];
  }
}

export const autonomousTrader = new AutonomousTraderService();

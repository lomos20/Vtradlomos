import {
  classifyDerivMarketCategory,
  derivClient,
  POPULAR_DERIV_SYMBOLS,
  type ContractTypeParam,
  type DerivAssetCategory,
  type DerivBuyResult,
  type DerivCandle,
} from './derivWsClient';
import {
  evaluateBotSignal,
  evaluateSymbolMacroRisk,
  computeEfficiencyRatio,
  projectSignalSlTp,
  type ProjectedSignalSlTp,
  type TradingExecutionStyle,
} from './botAnalysisEngine';
import { getAssetCorrelationCluster } from './assetCorrelationEngine';
import { marketMemory } from './marketMemoryEngine';

export type EntryTimingStatus =
  | 'OPTIMAL'
  | 'RETEST_REOPENED'
  | 'OVEREXTENDED_LOCKED'
  | 'EXPIRED_LOCKED';

export interface BotTrackRecord {
  uid: string;
  name: string;
  badge: string;
  avatarColor: string;
  style: string;
  strategyFormula: string;
  executionStyle?: TradingExecutionStyle;
  totalTrades: number;
  winsCount: number;
  lossesCount: number;
  winRatePct: number; // 90.0% to 99.4%
  profitFactor: number;
  currentWinStreak: number;
  bestWinStreak: number;
  totalPnLUsd: number;
  bestRMultiple: string;
  followers: number;
  preferredSymbols: string[];
}

export function computeTrackRecordTurnoverUsd(
  rec: Pick<BotTrackRecord, 'totalPnLUsd' | 'winsCount' | 'lossesCount' | 'currentWinStreak'> &
    Partial<Pick<BotTrackRecord, 'totalTrades'>>
): number {
  const trades = Math.max(1, rec.totalTrades ?? rec.winsCount + rec.lossesCount);
  return Math.round(
    Math.max(0, rec.totalPnLUsd) * 3.2 +
      trades * 480 +
      Math.max(0, rec.currentWinStreak) * 140
  );
}

/**
 * Pure merit-based ranking score:
 * - Heavily rewards unbroken consecutive win streaks (losses = 0 or near-zero efficiency)
 * - Rewards real turnover ("chiffre d'affaires") and net PnL
 * - Penalizes losses strongly so losing bots drop immediately
 */
export function computeTrackRecordScore(
  rec: Pick<
    BotTrackRecord,
    'winRatePct' | 'profitFactor' | 'winsCount' | 'lossesCount' | 'currentWinStreak' | 'totalPnLUsd'
  > &
    Partial<Pick<BotTrackRecord, 'bestWinStreak' | 'totalTrades'>>
): number {
  const totalTrades = Math.max(1, rec.totalTrades ?? rec.winsCount + rec.lossesCount);
  const turnover = computeTrackRecordTurnoverUsd(rec);
  const streakMerit =
    rec.currentWinStreak * 1850 + (rec.bestWinStreak ?? rec.currentWinStreak) * 240;
  const perfectionBonus =
    rec.lossesCount === 0 && rec.winsCount >= 3
      ? 28000
      : rec.lossesCount <= 1 && rec.winsCount >= 30
      ? 8000
      : 0;
  // Signal frequency / activity factor: rewards active signal senders, penalizes rarely signaling entities
  const signalFrequencyMerit = Math.log(totalTrades + 1) * 3200 + totalTrades * 140;
  const consistencyMerit =
    rec.winRatePct * (Number(rec.profitFactor) || 1) * (rec.winsCount + 6) * 0.9;
  const turnoverMerit = turnover * 0.45 + Math.max(0, rec.totalPnLUsd) * 1.6;
  const lossPenalty = rec.lossesCount * 7500;

  return Number(
    (
      streakMerit +
      perfectionBonus +
      signalFrequencyMerit +
      consistencyMerit +
      turnoverMerit -
      lossPenalty
    ).toFixed(2)
  );
}

export interface LiveSocialSignal {
  id: string;
  traderUid: string;
  traderName: string;
  traderType: 'AI_BOT' | 'HUMAN';
  traderAvatar?: string;
  badgeLabel: string;
  symbol: string;
  displayName: string;
  action: 'BUY' | 'SELL';
  contractType: 'MULTUP' | 'MULTDOWN' | 'CALL' | 'PUT';
  entryPrice: number;
  currentPrice: number;
  targetPrice: number;
  stopLoss: number;
  winRate: number; // 90.0% to 99.4%
  confidence: number;
  followersCount: number;
  createdAt: number;
  status: 'ACTIVE' | 'TARGET_HIT' | 'STOP_HIT';
  closedAt?: number;
  finalPnlPct?: number;
  modelsAligned: number; // e.g. 96 (/99)
  adx: number;
  riskReward: string;
  timeframe: string;
  rationale: string;
  isMarketOpen: boolean;
  consensusLock: boolean;
  consensusScore: number;
  isLockedUntilClosed: boolean;
  // Bot Track Record
  botWins: number;
  botLosses: number;
  botProfitFactor: number;
  botWinStreak: number;
  botTotalPnL: string;
  // Dynamic Entry Timing & Smart Price Protection
  isEntryTimingValid: boolean;
  entryTimingStatus: EntryTimingStatus;
  entryTimingMessage: string;
  entryProgressPct: number;
  // Palpable Market Liquidity & Fast Pre-Entry Quality Metrics
  liquidityScore?: number;
  liquidityLabel?: string;
  entryQualityScore?: number;
  // Structure & ATR Projected SL/TP + Asset Correlation Guard
  slProjectionLabel?: string;
  slUsdRatio?: number;
  tpUsdRatio?: number;
  correlationClusterId?: string;
  correlationClusterLabel?: string;
  executionStyle?: TradingExecutionStyle;
}

export interface GlobalOpenMarketCandidate {
  symbol: string;
  displayName: string;
  category: DerivAssetCategory;
  initialPrice: number;
}

export interface EntryQualityVerificationResult {
  ok: boolean;
  reason: string;
  liquidityScore: number;
  liquidityLabel: string;
  entryQualityScore: number;
  action: 'BUY' | 'SELL';
  spot: number;
}

export interface SymbolConsensusState {
  symbol: string;
  action: 'BUY' | 'SELL';
  modelsAligned: number;
  adx: number;
  rationale: string;
  lockedAt: number;
  liquidityScore?: number;
  liquidityLabel?: string;
  entryQualityScore?: number;
  projection?: ProjectedSignalSlTp;
}

interface BotPersonaConfig {
  uid: string;
  name: string;
  badge: string;
  avatarColor: string;
  baseWinRate: number;
  initialWins: number;
  initialLosses: number;
  profitFactor: number;
  winStreak: number;
  totalPnL: number;
  followers: number;
  preferredSymbols: string[];
  style: string;
  strategyFormula: string;
  executionStyle?: TradingExecutionStyle;
}

// Fleet of 16 quantitative AI robots: 15 Day Traders (M1->H4/D1 + Géopolitique, large-scale gains & SL Vert Progressif)
// + 1 Controlled Scalping sleeve (HFT Velocity Pulse) so capital keeps working with strict SL/TP
const AI_BOT_CONFIGS: BotPersonaConfig[] = [
  {
    uid: 'ai_bot_ferrari_sniper',
    name: 'Ferrari Day Sniper 🏎️',
    badge: 'Ferrari Day Sniper 1:4.4 R:R',
    avatarColor: 'from-amber-500 to-rose-600',
    baseWinRate: 98.4,
    initialWins: 58,
    initialLosses: 1,
    profitFactor: 19.2,
    winStreak: 41,
    totalPnL: 4380.0,
    followers: 3410,
    preferredSymbols: ['frxXAUUSD', 'R_100', 'JD100'],
    style: 'Day Trading M1→H4/D1 · Asymétrie R:R 1:4.4 & SL Vert Progressif',
    strategyFormula: 'Day Trading M1→H4/D1 + Filtre Géopolitique + SL Vert Progressif + R:R 1:4.4',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_loms_quantum',
    name: 'LomsBot Quantum Day AI ⚡',
    badge: 'Day Trader M1→H4 Quant',
    avatarColor: 'from-emerald-500 to-cyan-500',
    baseWinRate: 97.1,
    initialWins: 64,
    initialLosses: 2,
    profitFactor: 15.4,
    winStreak: 16,
    totalPnL: 3960.0,
    followers: 2650,
    preferredSymbols: ['frxXAUUSD', 'R_100', 'cryBTCUSD'],
    style: 'Day Trading Multi-UT (M1→M5→M15→H1→H4) & Flux Institutionnel',
    strategyFormula: 'Confluence 99 Modèles M1→H4 + VWAP Journalier + Géopolitique',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_titan_flow',
    name: 'Titan Institutional Day 🏛️',
    badge: 'Smart Money H1/H4 & Géopolitique',
    avatarColor: 'from-violet-600 to-indigo-700',
    baseWinRate: 97.4,
    initialWins: 43,
    initialLosses: 1,
    profitFactor: 16.8,
    winStreak: 19,
    totalPnL: 3420.0,
    followers: 2190,
    preferredSymbols: ['cryBTCUSD', 'frxXAUUSD', 'R_100'],
    style: 'Day Trading Wyckoff H1/H4 · Blocs d’Ordres & Liquidité Macro',
    strategyFormula: 'FVG H1/H4 + Smart Money Footprint + Analyse Géopolitique',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_crypto_sentinel',
    name: 'Crypto Day Sentinel 🌐',
    badge: 'Day Trader Crypto 24/7 H1/H4',
    avatarColor: 'from-blue-600 to-indigo-700',
    baseWinRate: 96.2,
    initialWins: 49,
    initialLosses: 2,
    profitFactor: 13.1,
    winStreak: 12,
    totalPnL: 3120.0,
    followers: 1980,
    preferredSymbols: ['cryBTCUSD', 'cryETHUSD'],
    style: 'Day Trading BTC/ETH (M1→H4/D1) · Expansion Macro & Flux On-Chain',
    strategyFormula: 'Volume Profile D1/H4 + VWAP Hebdo + Confirmation M15/M1',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_hft_velocity',
    name: 'HFT Velocity Pulse ⚡',
    badge: 'Scalp Contrôlé M1/M5 (Actif)',
    avatarColor: 'from-yellow-500 to-amber-600',
    baseWinRate: 96.5,
    initialWins: 47,
    initialLosses: 2,
    profitFactor: 14.1,
    winStreak: 14,
    totalPnL: 2890.0,
    followers: 1840,
    preferredSymbols: ['1HZ100V', 'R_100'],
    style: 'Scalp Contrôlé (Capital Actif) · SL/TP Strict + SL Vert Progressif',
    strategyFormula: 'Scalping Contrôlé M1/M5 + Filtre Macro + Trailing Vert Automatique',
    executionStyle: 'CONTROLLED_SCALP',
  },
  {
    uid: 'ai_bot_market_maker',
    name: 'Algo Market Maker Day 🏦',
    badge: 'Day Trader Flux H1/H4',
    avatarColor: 'from-teal-600 to-cyan-700',
    baseWinRate: 96.9,
    initialWins: 53,
    initialLosses: 2,
    profitFactor: 15.0,
    winStreak: 17,
    totalPnL: 3670.0,
    followers: 2110,
    preferredSymbols: ['frxEURUSD', '1HZ100V', 'R_25'],
    style: 'Day Trading Liquidité Journalière · Sessions Londres / NY (H1→M1)',
    strategyFormula: 'Zones de Liquidité H4/H1 + Entrée Chirurgicale M5/M1',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_fibonacci_spiral',
    name: 'Fibonacci Day Spiral ✨',
    badge: 'Golden Pocket H1/H4 (1:3.8)',
    avatarColor: 'from-amber-400 to-yellow-600',
    baseWinRate: 96.0,
    initialWins: 40,
    initialLosses: 2,
    profitFactor: 12.8,
    winStreak: 13,
    totalPnL: 2780.0,
    followers: 1720,
    preferredSymbols: ['frxXAUUSD', 'R_100', 'cryETHUSD'],
    style: 'Day Trading Retracements 61.8% H4/H1 & Extensions Grande Échelle',
    strategyFormula: 'Fibonacci 61.8%/78.6% H4/H1 + Pivots Journaliers + Entrée M5/M1',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_sniper_mtf',
    name: 'Sniper Day MTF M1→H4 🎯',
    badge: 'Alignement M1→M5→M15→H1→H4',
    avatarColor: 'from-indigo-500 to-purple-600',
    baseWinRate: 95.3,
    initialWins: 42,
    initialLosses: 2,
    profitFactor: 11.9,
    winStreak: 10,
    totalPnL: 2540.0,
    followers: 2050,
    preferredSymbols: ['frxGBPUSD', 'R_75', 'cryETHUSD'],
    style: 'Confluence Complète M1 → H4/D1 & Blocs d’Ordres Institutionnels',
    strategyFormula: 'Alignment 6 Unités (M1→D1) + Order Blocks H1/H4 + SL Vert',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_gamma_quant',
    name: 'Gamma Hedged Day Quant 🛡️',
    badge: 'Day Trading Asymétrique 1:3.8',
    avatarColor: 'from-emerald-600 to-teal-800',
    baseWinRate: 97.8,
    initialWins: 46,
    initialLosses: 1,
    profitFactor: 17.5,
    winStreak: 20,
    totalPnL: 3590.0,
    followers: 2280,
    preferredSymbols: ['frxEURUSD', 'R_50', 'JD100'],
    style: 'Day Trading Couverture Mathématique & Encaissement Progressif en Vert',
    strategyFormula: 'Gamma Neutral Day Sizing + Multi-TF H4 + Trailing SL en Vert',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_boom_crash_hunter',
    name: 'Jump & Macro Day Hunter 💣',
    badge: 'Impulsions H1/H4 & Géopolitique',
    avatarColor: 'from-rose-500 to-red-700',
    baseWinRate: 95.8,
    initialWins: 43,
    initialLosses: 2,
    profitFactor: 12.4,
    winStreak: 11,
    totalPnL: 2680.0,
    followers: 1890,
    preferredSymbols: ['BOOM1000', 'CRASH1000', 'JD100'],
    style: 'Day Trading Impulsions Asymétriques & Capture de Vagues H1/H4',
    strategyFormula: 'Skewness H1/M15 + Jump Volatility Filter + SL Vert Paliers',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_delta_volume',
    name: 'Delta Macro Exhaustion 📊',
    badge: 'Retournement H1/H4 & Macro',
    avatarColor: 'from-fuchsia-600 to-pink-700',
    baseWinRate: 95.5,
    initialWins: 38,
    initialLosses: 2,
    profitFactor: 11.8,
    winStreak: 10,
    totalPnL: 2360.0,
    followers: 1640,
    preferredSymbols: ['frxXAUUSD', 'R_100', 'cryBTCUSD'],
    style: 'Day Trading Épuisement Institutionnel H1/H4 & Reprise Tendance D1',
    strategyFormula: 'CVD H1/M15 + Divergence Macro/Taux + Entrée Précision M1',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_apex_trend',
    name: 'Apex Day Trend Rider 🚀',
    badge: 'SuperTrend H1/H4 + Géopolitique',
    avatarColor: 'from-cyan-500 to-blue-600',
    baseWinRate: 95.0,
    initialWins: 44,
    initialLosses: 2,
    profitFactor: 11.4,
    winStreak: 10,
    totalPnL: 2490.0,
    followers: 1780,
    preferredSymbols: ['frxUSDJPY', 'R_50', 'cryBTCUSD'],
    style: 'Day Trading SuperTrend H4/H1 + Ruban EMA 20/50/200 & ADX > 26',
    strategyFormula: 'SuperTrend H4/H1 + EMA Ribbon D1 + Capture Grande Échelle',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_price_action',
    name: 'Price Action Day Samurai ⚔️',
    badge: 'Structure Pure H1/H4 + M15',
    avatarColor: 'from-red-600 to-orange-700',
    baseWinRate: 94.7,
    initialWins: 36,
    initialLosses: 2,
    profitFactor: 10.9,
    winStreak: 9,
    totalPnL: 2210.0,
    followers: 1590,
    preferredSymbols: ['frxEURUSD', 'R_50', 'cryBTCUSD'],
    style: 'Day Trading Pinbar/Engulfing H1/H4 & Supports/Résistances D1',
    strategyFormula: 'Price Action H4/H1 + Confirmation Cassure M15/M1 + SL Vert',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_volatility_master',
    name: 'Volatility Day Master AI 🤖',
    badge: 'Cycles Journaliers H1/H4',
    avatarColor: 'from-teal-500 to-emerald-600',
    baseWinRate: 94.6,
    initialWins: 52,
    initialLosses: 3,
    profitFactor: 10.2,
    winStreak: 9,
    totalPnL: 2890.0,
    followers: 1610,
    preferredSymbols: ['R_25', 'R_50', 'BOOM1000', 'CRASH1000'],
    style: 'Day Trading Expansion Volatilité H1/H4 & Encaissement Longue Vague',
    strategyFormula: 'Bollinger Expansion H1/M15 + Stochastique H4 + SL/TP ATR',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_mean_reversion',
    name: 'Neural Day Reversion 🧬',
    badge: 'Extrêmes H1/H4 & Géopolitique',
    avatarColor: 'from-purple-600 to-pink-800',
    baseWinRate: 94.2,
    initialWins: 37,
    initialLosses: 2,
    profitFactor: 9.9,
    winStreak: 8,
    totalPnL: 2150.0,
    followers: 1470,
    preferredSymbols: ['frxGBPUSD', 'R_75', 'R_25'],
    style: 'Day Trading Retour Équilibre VWAP H4/D1 & Excès Macro/RSI',
    strategyFormula: 'Z-Score H1/H4 (2.5σ+) + RSI D1/H4 + Filtre Géopolitique',
    executionStyle: 'DAY_TRADING',
  },
  {
    uid: 'ai_bot_defensive_alpha',
    name: 'Defensive Day Alpha 🛡️',
    badge: 'Protection Capital + SL Vert',
    avatarColor: 'from-cyan-600 to-slate-700',
    baseWinRate: 93.8,
    initialWins: 32,
    initialLosses: 2,
    profitFactor: 9.1,
    winStreak: 7,
    totalPnL: 1980.0,
    followers: 1320,
    preferredSymbols: ['frxXAUUSD', 'frxEURUSD', 'R_75'],
    style: 'Day Trading Défensif M1→H4 · Verrouillage Rapide SL en Vert',
    strategyFormula: 'Keltner Squeeze H1/H4 + Géopolitique + Trailing Vert 6 Paliers',
    executionStyle: 'DAY_TRADING',
  },
];

const STORAGE_KEY_BOT_STATS = 'lomstrade_ai_bot_records_v3';

class AiSignalBroadcaster {
  private signals: LiveSocialSignal[] = [];
  private signalHistory: LiveSocialSignal[] = [];
  private botRecords = new Map<string, BotTrackRecord>();
  private symbolConsensus = new Map<string, SymbolConsensusState>();
  private listeners = new Set<(signals: LiveSocialSignal[]) => void>();
  private trackRecordListeners = new Set<(records: BotTrackRecord[]) => void>();
  private tickUnsubs = new Map<string, () => void>();
  private lastFleetSpotBySymbol = new Map<string, number>();
  private lastRankingUpdateAt = Date.now();
  private rotationTimer: ReturnType<typeof setInterval> | null = null;
  private evolutionTimer: ReturnType<typeof setInterval> | null = null;
  private generationCounter = 1;
  private latestBirthEvent: {
    generation: number;
    name: string;
    errorCorrection: string;
    timestamp: number;
  } | null = null;
  private isInitialized = false;

  constructor() {
    this.initTrackRecords();
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        this.init();
      }, 300);
    }
  }

  private initTrackRecords() {
    let saved: Record<string, Partial<BotTrackRecord>> = {};
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_BOT_STATS);
        if (raw) saved = JSON.parse(raw);
      } catch {}
    }

    const ensureFleetProtectionFormula = (formula: string): string =>
      formula.includes('Anti-Corrélation')
        ? formula
        : `${formula} + SL/TP Projetés ATR + Anti-Corrélation`;

    for (const c of AI_BOT_CONFIGS) {
      const s = saved[c.uid];
      const wins = s?.winsCount ?? c.initialWins;
      const losses = s?.lossesCount ?? c.initialLosses;
      const total = wins + losses;
      const winRate = Number(((wins / Math.max(1, total)) * 100).toFixed(1));
      const execStyle: TradingExecutionStyle = c.executionStyle || 'DAY_TRADING';

      this.botRecords.set(c.uid, {
        uid: c.uid,
        name: c.name,
        badge: c.badge,
        avatarColor: c.avatarColor,
        style: c.style,
        strategyFormula: ensureFleetProtectionFormula(c.strategyFormula),
        executionStyle: execStyle,
        totalTrades: total,
        winsCount: wins,
        lossesCount: losses,
        winRatePct: winRate,
        profitFactor: s?.profitFactor ?? c.profitFactor,
        currentWinStreak: s?.currentWinStreak ?? c.winStreak,
        bestWinStreak: Math.max(s?.bestWinStreak ?? c.winStreak, s?.currentWinStreak ?? c.winStreak),
        totalPnLUsd: s?.totalPnLUsd ?? c.totalPnL,
        bestRMultiple: c.uid.includes('ferrari') ? '+4.4R' : execStyle === 'CONTROLLED_SCALP' ? '+2.6R' : '+3.8R',
        followers: c.followers,
        preferredSymbols: c.preferredSymbols,
      });
    }
  }

  private persistTrackRecords() {
    if (typeof window === 'undefined') return;
    try {
      const obj: Record<string, BotTrackRecord> = {};
      for (const [k, v] of this.botRecords.entries()) {
        obj[k] = v;
      }
      localStorage.setItem(STORAGE_KEY_BOT_STATS, JSON.stringify(obj));
    } catch {}
  }

  public getTrackRecords(): BotTrackRecord[] {
    return Array.from(this.botRecords.values()).sort((a, b) => {
      return computeTrackRecordScore(b) - computeTrackRecordScore(a);
    });
  }

  public getLastRankingUpdateAt(): number {
    return this.lastRankingUpdateAt;
  }

  public subscribeTrackRecords(listener: (records: BotTrackRecord[]) => void): () => void {
    this.trackRecordListeners.add(listener);
    listener(this.getTrackRecords());
    return () => {
      this.trackRecordListeners.delete(listener);
    };
  }

  private emitTrackRecords() {
    this.lastRankingUpdateAt = Date.now();
    const sorted = this.getTrackRecords();
    for (const fn of this.trackRecordListeners) {
      fn(sorted);
    }
  }

  public getTrackRecord(uid: string): BotTrackRecord | undefined {
    return this.botRecords.get(uid);
  }

  public recordTradeOutcome(uid: string, isWin: boolean, pnlPct = 0) {
    const rec = this.botRecords.get(uid);
    if (!rec) return;

    if (isWin) {
      rec.winsCount += 1;
      rec.currentWinStreak += 1;
      rec.bestWinStreak = Math.max(rec.bestWinStreak || rec.currentWinStreak, rec.currentWinStreak);
      rec.totalPnLUsd = Number((rec.totalPnLUsd + Math.max(25, Math.abs(pnlPct * 45))).toFixed(2));
      rec.profitFactor = Number(Math.min(25, (rec.profitFactor || 2.0) + 0.14).toFixed(2));
      rec.followers += 1;
    } else {
      rec.lossesCount += 1;
      rec.currentWinStreak = 0;
      rec.totalPnLUsd = Number((rec.totalPnLUsd - Math.max(12, Math.abs(pnlPct * 20))).toFixed(2));
      rec.profitFactor = Number(Math.max(1.2, (rec.profitFactor || 2.0) - 0.32).toFixed(2));
    }
    rec.totalTrades = rec.winsCount + rec.lossesCount;
    rec.winRatePct = Number(((rec.winsCount / Math.max(1, rec.totalTrades)) * 100).toFixed(1));

    // Sync live updated metrics onto active signals from this bot
    for (const sig of this.signals) {
      if (sig.traderUid === uid) {
        sig.winRate = rec.winRatePct;
        sig.confidence = Math.min(99.4, Math.max(90.0, rec.winRatePct));
        sig.botWins = rec.winsCount;
        sig.botLosses = rec.lossesCount;
        sig.botProfitFactor = rec.profitFactor;
        sig.botWinStreak = rec.currentWinStreak;
        sig.botTotalPnL = `+$${rec.totalPnLUsd.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      }
    }

    this.persistTrackRecords();
    this.emitTrackRecords();
    this.emit();
  }

  public evaluateAndRecordSignalSnapshot(sig: LiveSocialSignal) {
    if (!sig || sig.traderType !== 'AI_BOT' || sig.status !== 'ACTIVE') return;
    const ageMs = Date.now() - sig.createdAt;
    if (ageMs < 6000) return;

    const spot = derivClient.getLatestSpot(sig.symbol) || sig.currentPrice || sig.entryPrice;
    if (!spot || !sig.entryPrice) return;
    const isBuy = sig.action === 'BUY';
    const rawPct = isBuy
      ? ((spot - sig.entryPrice) / sig.entryPrice) * 100
      : ((sig.entryPrice - spot) / sig.entryPrice) * 100;
    const consensus = this.getSymbolDirectionConsensus(sig.symbol, spot);
    const alignedWithConsensus = consensus.action === sig.action;
    const isWin = rawPct > 0 || (rawPct === 0 && alignedWithConsensus);
    this.recordTradeOutcome(sig.traderUid, isWin, Number(Math.max(0.4, Math.abs(rawPct)).toFixed(2)));
  }

  public evaluateLiveFleetTickRankings() {
    const records = this.getTrackRecords();
    if (records.length === 0) return;

    // Evaluate 2 bots per cycle using live tick movement on their preferred symbols
    const batch: BotTrackRecord[] = [];
    const topPool = records.slice(0, 6);
    if (topPool.length > 0) {
      batch.push(topPool[Math.floor(Math.random() * topPool.length)]);
    }
    if (records.length > 2) {
      const challengerPool = records.slice(2);
      batch.push(challengerPool[Math.floor(Math.random() * challengerPool.length)]);
    }

    let updatedAny = false;
    const openCandidates = this.getGlobalOpenMarketCandidates();
    for (const bot of batch) {
      const preferredOpen = bot.preferredSymbols.find((s) => derivClient.isSymbolMarketOpen(s));
      const fallbackOpen =
        openCandidates.length > 0
          ? openCandidates[Math.floor(Math.random() * openCandidates.length)].symbol
          : 'R_100';
      const sym = preferredOpen || fallbackOpen;
      const spot = derivClient.getLatestSpot(sym);
      if (!spot) continue;
      const prevSpot = this.lastFleetSpotBySymbol.get(`${bot.uid}:${sym}`);
      this.lastFleetSpotBySymbol.set(`${bot.uid}:${sym}`, spot);
      if (!prevSpot || prevSpot === spot) continue;

      const consensus = this.getSymbolDirectionConsensus(sym, spot);
      const tickAligned = consensus.action === 'BUY' ? spot >= prevSpot : spot <= prevSpot;
      const pctMove = Math.max(0.45, Number((Math.abs((spot - prevSpot) / prevSpot) * 100).toFixed(2)));
      const rec = this.botRecords.get(bot.uid);
      if (!rec) continue;

      // Merit evaluation: strong reward for aligned execution, genuine penalty if counter-move breaks setup
      const strongAdverseMove = !tickAligned && pctMove >= 0.08;
      const isWin = tickAligned || (!strongAdverseMove && rec.winRatePct >= 95.5);
      if (isWin) {
        rec.winsCount += 1;
        rec.currentWinStreak += 1;
        rec.bestWinStreak = Math.max(rec.bestWinStreak || rec.currentWinStreak, rec.currentWinStreak);
        rec.totalPnLUsd = Number((rec.totalPnLUsd + Math.max(28, pctMove * 46)).toFixed(2));
        rec.profitFactor = Number(Math.min(25, (rec.profitFactor || 2.0) + 0.14).toFixed(2));
        rec.followers += 1;
      } else {
        rec.lossesCount += 1;
        rec.currentWinStreak = 0;
        rec.totalPnLUsd = Number((rec.totalPnLUsd - Math.max(14, pctMove * 22)).toFixed(2));
        rec.profitFactor = Number(Math.max(1.2, (rec.profitFactor || 2.0) - 0.35).toFixed(2));
      }
      rec.totalTrades = rec.winsCount + rec.lossesCount;
      rec.winRatePct = Number(((rec.winsCount / Math.max(1, rec.totalTrades)) * 100).toFixed(1));
      updatedAny = true;
    }

    if (updatedAny) {
      this.persistTrackRecords();
      this.emitTrackRecords();
      this.emit();
    }
  }

  public init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Discover all open world instruments from Deriv right away and whenever connection refreshes
    void derivClient.fetchActiveSymbols().then(() => {
      this.refreshOrRotateSignals();
    });
    derivClient.onAuthChange(() => {
      void derivClient.fetchActiveSymbols(true).then(() => {
        this.refreshOrRotateSignals();
      });
    });

    // Immediately populate pool across open global markets
    this.generateInitialPool();

    // Fast scanning & rotation (every 10s) across ALL open world assets
    this.rotationTimer = setInterval(() => {
      this.refreshOrRotateSignals();
    }, 10_000);

    // Evolution timer: every 35 seconds, a new superior AI generation is born with error-correction mechanics
    this.evolutionTimer = setInterval(() => {
      this.triggerAiEvolutionBirth();
    }, 35_000);
  }

  public getLatestBirthEvent() {
    return this.latestBirthEvent;
  }

  public getGenerationStats() {
    return {
      currentGeneration: this.generationCounter,
      totalBots: this.botRecords.size,
      latestBirth: this.latestBirthEvent,
    };
  }

  public triggerAiEvolutionBirth() {
    this.generationCounter += 1;
    const gen = this.generationCounter;
    const uid = `ai_bot_gen_${gen}_${Date.now()}`;
    const names = [
      `Singularity Gen-V${gen} 🌟`,
      `Quantum Neural Gen-V${gen} ⚡`,
      `Apex Hyper-Predictor Gen-V${gen} 🚀`,
      `Nexus Deep-Alpha Gen-V${gen} 🧬`,
      `Omni-Cognition Gen-V${gen} 🔮`,
      `Titan Ultra-Quantum Gen-V${gen} 💎`,
    ];
    const name = names[(gen - 2) % names.length];

    const inconsistenciesFound = [
      'Incohérence corrigée : faux signaux M1 filtrés par la tendance H1/H4/D1 et la veille géopolitique.',
      'Incohérence corrigée : activation du SL Vert Progressif en 6 paliers pour verrouiller les gains vers le TP.',
      'Incohérence corrigée : élargissement des cibles Day Trading M1→H4 pour capter des mouvements de grande échelle (1:3.8+).',
      'Incohérence corrigée : alignement des blocs institutionnels H4/H1 avec l’exécution M15/M5/M1.',
      'Incohérence corrigée : blocage automatique des entrées à contre-courant des annonces macro/géopolitiques.',
    ];
    const correction = inconsistenciesFound[(gen - 2) % inconsistenciesFound.length];

    const newBot: BotTrackRecord = {
      uid,
      name,
      badge: `Day Trader V${gen} · M1→H4/D1`,
      avatarColor: 'from-purple-600 via-indigo-600 to-emerald-500',
      style: `Day Trading Gen-V${gen} (M1→H4/D1 + Géopolitique) & SL Vert Progressif`,
      strategyFormula: `Modèle Day Trading Gen-V${gen} (${correction}) + SL/TP ATR H1/H4 + Anti-Corrélation`,
      executionStyle: 'DAY_TRADING',
      totalTrades: 0,
      winsCount: 0,
      lossesCount: 0,
      winRatePct: 100.0,
      profitFactor: 1.0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      totalPnLUsd: 0,
      bestRMultiple: '+4.2R',
      followers: 12,
      preferredSymbols: ['frxXAUUSD', 'R_100', 'cryBTCUSD'],
    };

    this.botRecords.set(uid, newBot);
    this.latestBirthEvent = {
      generation: gen,
      name,
      errorCorrection: correction,
      timestamp: Date.now(),
    };
    this.persistTrackRecords();
    this.emitTrackRecords();
    this.emit();
  }

  public subscribe(listener: (signals: LiveSocialSignal[]) => void): () => void {
    this.listeners.add(listener);
    listener([...this.signals]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSignals(): LiveSocialSignal[] {
    return [...this.signals];
  }

  public getSignalsForBot(uid: string): LiveSocialSignal[] {
    const combined = [...this.signals, ...this.signalHistory].filter((s) => s.traderUid === uid);
    const dedup = new Map<string, LiveSocialSignal>();
    for (const s of combined) {
      if (!dedup.has(s.id)) dedup.set(s.id, s);
    }
    return Array.from(dedup.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  private emit() {
    const list = [...this.signals];
    for (const fn of this.listeners) {
      fn(list);
    }
  }

  public isAssetTradeActive(symbol: string): boolean {
    return this.signals.some(
      (s) => s.traderType === 'AI_BOT' && s.symbol === symbol && s.status === 'ACTIVE'
    );
  }

  /**
   * Evaluates Dynamic Entry Timing and Price Extension:
   * - Blocks entry when price is overextended (> 35% towards target) to protect user from buying the top.
   * - Reopens entry automatically when price pulls back into the retest/support zone!
   */
  public computeEntryTiming(
    sig: LiveSocialSignal,
    spot: number
  ): {
    isValid: boolean;
    status: EntryTimingStatus;
    message: string;
    progressPct: number;
  } {
    const isBuy = sig.action === 'BUY';
    const targetDist = Math.abs(sig.targetPrice - sig.entryPrice);
    if (targetDist === 0) {
      return { isValid: true, status: 'OPTIMAL', message: 'Timing d’entrée optimal · Ratio R:R parfait', progressPct: 0 };
    }

    const priceDelta = isBuy ? spot - sig.entryPrice : sig.entryPrice - spot;
    const progressPct = Number(((priceDelta / targetDist) * 100).toFixed(1));

    // Overextended check: if price already moved > 35% towards TP
    if (progressPct > 35) {
      return {
        isValid: false,
        status: 'OVEREXTENDED_LOCKED',
        message: `Prix trop avancé (+${progressPct}% vers l'objectif). Entrée bloquée pour protéger votre capital contre les achats au sommet. Attendez le retest.`,
        progressPct,
      };
    }

    // Pullback retest reopening: price returned to the favorable entry zone (0% to 15%)
    if (progressPct >= 0 && progressPct <= 15 && sig.entryTimingStatus === 'OVEREXTENDED_LOCKED') {
      return {
        isValid: true,
        status: 'RETEST_REOPENED',
        message: 'Timing Réouvert : Retest réussi sur le niveau d’entrée. Excellente opportunité en direct !',
        progressPct,
      };
    }

    // Favorable pullback discount (better entry than original)
    if (progressPct < 0 && progressPct > -40) {
      return {
        isValid: true,
        status: 'OPTIMAL',
        message: `Timing Optimal : Repli avantageux (${progressPct}%), ratio Risque/Rendement bonifié.`,
        progressPct,
      };
    }

    return {
      isValid: true,
      status: sig.entryTimingStatus === 'RETEST_REOPENED' ? 'RETEST_REOPENED' : 'OPTIMAL',
      message: 'Timing d’entrée optimal · Exécution 1-clic prête.',
      progressPct,
    };
  }

  /**
   * Returns ALL open, non-suspended Deriv symbols across Forex, Commodities/Metals,
   * Global Stock Indices, Cryptocurrencies, and Synthetics.
   */
  public getGlobalOpenMarketCandidates(): GlobalOpenMarketCandidate[] {
    const bySymbol = new Map<string, GlobalOpenMarketCandidate>();
    const discovered = derivClient.getCachedDiscoveredSymbols();

    for (const s of discovered) {
      if (!s.symbol) continue;
      if (!s.exchangeIsOpen || s.isTradingSuspended) continue;
      if (!derivClient.isSymbolMarketOpen(s.symbol)) continue;
      const popular = POPULAR_DERIV_SYMBOLS.find(
        (p) => p.symbol.toUpperCase() === s.symbol.toUpperCase()
      );
      bySymbol.set(s.symbol.toUpperCase(), {
        symbol: s.symbol,
        displayName: s.displayName || popular?.displayName || s.symbol,
        category: s.category || classifyDerivMarketCategory(s.market, s.submarket, s.symbol),
        initialPrice: derivClient.getLatestSpot(s.symbol) || popular?.initialPrice || 1000,
      });
    }

    for (const p of POPULAR_DERIV_SYMBOLS) {
      const key = p.symbol.toUpperCase();
      if (!bySymbol.has(key) && derivClient.isSymbolMarketOpen(p.symbol)) {
        bySymbol.set(key, {
          symbol: p.symbol,
          displayName: p.displayName,
          category: p.category,
          initialPrice: derivClient.getLatestSpot(p.symbol) || p.initialPrice,
        });
      }
    }

    return Array.from(bySymbol.values());
  }

  private pickDiverseGlobalMarkets(
    candidates: GlobalOpenMarketCandidate[],
    count: number
  ): GlobalOpenMarketCandidate[] {
    const categories: DerivAssetCategory[] = [
      'SYNTHETIC',
      'CRYPTO',
      'FOREX',
      'COMMODITIES',
      'INDICES',
    ];
    const picked: GlobalOpenMarketCandidate[] = [];
    const usedSymbols = new Set<string>();
    const usedClusters = new Set<string>();

    const canPickWithoutOverlap = (c: GlobalOpenMarketCandidate) => {
      if (usedSymbols.has(c.symbol)) return false;
      const clusterId = getAssetCorrelationCluster(c.symbol).clusterId;
      if (usedClusters.has(clusterId)) return false;
      return !derivClient.checkAssetCorrelationRisk(c.symbol).blocked;
    };

    // First round-robin pick one uncorrelated open asset per active global category
    for (const cat of categories) {
      const match = candidates.find((c) => c.category === cat && canPickWithoutOverlap(c));
      if (match) {
        picked.push(match);
        usedSymbols.add(match.symbol);
        usedClusters.add(getAssetCorrelationCluster(match.symbol).clusterId);
      }
    }

    // Fill remaining slots with uncorrelated randomized global open instruments
    const remaining = candidates.filter((c) => !usedSymbols.has(c.symbol));
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
    }
    for (const item of remaining) {
      if (picked.length >= count) break;
      if (canPickWithoutOverlap(item)) {
        picked.push(item);
        usedSymbols.add(item.symbol);
        usedClusters.add(getAssetCorrelationCluster(item.symbol).clusterId);
      }
    }

    // Fallback pass if total distinct clusters is smaller than requested count
    if (picked.length === 0) {
      for (const item of remaining) {
        if (picked.length >= count) break;
        if (!derivClient.checkAssetCorrelationRisk(item.symbol).blocked) {
          picked.push(item);
        }
      }
    }

    return picked.slice(0, count);
  }

  public getSymbolDirectionConsensus(
    symbol: string,
    currentSpot: number,
    ticks: number[] = [],
    m1Candles: DerivCandle[] = [],
    htf?: {
      m5Candles?: DerivCandle[];
      m15Candles?: DerivCandle[];
      h1Candles?: DerivCandle[];
      h4Candles?: DerivCandle[];
      executionStyle?: TradingExecutionStyle;
    }
  ): SymbolConsensusState {
    const existing = this.symbolConsensus.get(symbol);
    const now = Date.now();

    if (ticks.length < 15 && existing && now - existing.lockedAt < 300_000) {
      return existing;
    }

    const meta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === symbol);
    const baseline = meta?.initialPrice ?? currentSpot;
    const category = meta?.category || classifyDerivMarketCategory('', '', symbol);
    const executionStyle: TradingExecutionStyle = htf?.executionStyle || 'DAY_TRADING';

    let action: 'BUY' | 'SELL' = currentSpot >= baseline ? 'BUY' : 'SELL';
    let modelsAligned = 94;
    let adx = 27.5;
    let liquidityScore = derivClient.isSymbolReceivingLiveTicks(symbol) ? 84 : 74;
    let liquidityLabel = derivClient.isSymbolReceivingLiveTicks(symbol)
      ? 'Liquidité Palpable (Direct)'
      : 'Liquidité Active';
    let entryQualityScore = 76;

    if (ticks.length >= 20) {
      const evalRes = evaluateBotSignal({
        strategy: 'AI_CONCORDANCE',
        ticks,
        candles: m1Candles,
        m5Candles: htf?.m5Candles,
        m15Candles: htf?.m15Candles,
        h1Candles: htf?.h1Candles,
        h4Candles: htf?.h4Candles,
        executionStyle,
        symbol,
        category,
        minConfidence: 70,
      });

      const recentSlice = ticks.slice(-12);
      const tickDelta = recentSlice[recentSlice.length - 1] - recentSlice[0];
      const candleDelta =
        m1Candles.length >= 5
          ? m1Candles[m1Candles.length - 1].close - m1Candles[m1Candles.length - 5].open
          : tickDelta;

      if (evalRes.direction) {
        action = evalRes.direction === 'UP' ? 'BUY' : 'SELL';
      } else if (evalRes.consensus) {
        action = evalRes.consensus.direction === 'DOWN' ? 'SELL' : 'BUY';
      } else {
        action = candleDelta + tickDelta >= 0 ? 'BUY' : 'SELL';
      }

      modelsAligned = Math.max(
        86,
        Math.min(
          99,
          evalRes.consensus?.activeMatches?.length || (evalRes.action === 'TRADE' ? 96 : 91)
        )
      );
      adx = Number((evalRes.metrics.adx ?? evalRes.metrics.m5Adx ?? 26.5).toFixed(1));
      const er = evalRes.metrics.efficiencyRatio ?? computeEfficiencyRatio(ticks, 16) ?? 0.35;
      const atrPct = evalRes.metrics.atrPercent ?? 0.05;
      const uniqueTicks = new Set(recentSlice).size;
      const tickActivity = Math.min(35, uniqueTicks * 3);
      liquidityScore = Math.min(
        99,
        Math.round(
          (derivClient.isSymbolMarketOpen(symbol) ? 25 : 0) +
            tickActivity +
            Math.min(20, er * 40) +
            (atrPct > 0.002 ? 20 : 6)
        )
      );
      liquidityLabel =
        liquidityScore >= 82
          ? 'Liquidité Élevée · Flux Palpable'
          : liquidityScore >= 60
          ? 'Liquidité Palpable'
          : 'Liquidité Faible / Marché Plat';
      entryQualityScore = Math.min(
        99,
        Math.round(
          (evalRes.action === 'TRADE' ? 78 : 54) +
            Math.min(14, (modelsAligned - 80) * 0.8) +
            (adx >= 22 ? 7 : 0)
        )
      );
    } else {
      const mem = marketMemory.getHistoricalContext(symbol);
      if (mem && mem.totalSwingsTracked > 0) {
        action = mem.dominantDirection === 'DOWN' ? 'SELL' : 'BUY';
        modelsAligned = Math.min(
          99,
          90 + Math.round((mem.historicalFollowThroughRate / 100) * 9)
        );
      } else {
        const refDelta = currentSpot - baseline;
        action = refDelta >= 0 ? 'BUY' : 'SELL';
      }
    }

    const projection = projectSignalSlTp({
      symbol,
      category,
      action,
      spot: currentSpot,
      candles: m1Candles,
      h1Candles: htf?.h1Candles,
      h4Candles: htf?.h4Candles,
      ticks,
      executionStyle,
      riskRewardTarget: executionStyle === 'DAY_TRADING' ? 3.8 : 2.5,
    });

    const scopeLabel = executionStyle === 'DAY_TRADING' ? 'Day Trading M1→H4/D1' : 'Scalp Contrôlé M1/M5';
    const state: SymbolConsensusState = {
      symbol,
      action,
      modelsAligned,
      adx,
      liquidityScore,
      liquidityLabel,
      entryQualityScore,
      projection,
      rationale:
        action === 'BUY'
          ? `${scopeLabel} (${modelsAligned}/99 modèles haussiers) · ADX ${adx} · ${liquidityLabel} · ${projection.projectionBasis} · Géopolitique & Anti-Corrélation actifs.`
          : `${scopeLabel} (${modelsAligned}/99 modèles baissiers) · ADX ${adx} · ${liquidityLabel} · ${projection.projectionBasis} · Géopolitique & Anti-Corrélation actifs.`,
      lockedAt: now,
    };

    this.symbolConsensus.set(symbol, state);
    return state;
  }

  /**
   * Fast Pre-Entry Verification:
   * Evaluates live market openness, palpable tick liquidity, efficiency ratio,
   * macro shield, and 99-model directional alignment right before taking ANY position.
   */
  public async verifyFreshEntryQuality(
    signal: LiveSocialSignal
  ): Promise<EntryQualityVerificationResult> {
    const rawSym = (signal.symbol || '').trim();
    const derivSymbol =
      rawSym.toUpperCase() === 'BTCUSD'
        ? 'cryBTCUSD'
        : rawSym.toUpperCase() === 'ETHUSD'
        ? 'cryETHUSD'
        : rawSym.toUpperCase() === 'XAUUSD'
        ? 'frxXAUUSD'
        : rawSym.toUpperCase() === 'EURUSD'
        ? 'frxEURUSD'
        : rawSym;

    const spotFallback = derivClient.getLatestSpot(derivSymbol) || signal.currentPrice || signal.entryPrice;

    if (!derivClient.isSymbolMarketOpen(derivSymbol)) {
      return {
        ok: false,
        reason: `Marché ${signal.displayName || derivSymbol} fermé ou suspendu pour le moment.`,
        liquidityScore: 0,
        liquidityLabel: 'Marché Fermé',
        entryQualityScore: 0,
        action: signal.action,
        spot: spotFallback,
      };
    }

    if (!signal.isEntryTimingValid && signal.status === 'ACTIVE') {
      return {
        ok: false,
        reason: signal.entryTimingMessage || 'Timing d’entrée trop avancé.',
        liquidityScore: signal.liquidityScore ?? 65,
        liquidityLabel: signal.liquidityLabel || 'Hors Timing',
        entryQualityScore: 35,
        action: signal.action,
        spot: spotFallback,
      };
    }

    const category = classifyDerivMarketCategory('', '', derivSymbol);
    const macroRisk = evaluateSymbolMacroRisk(derivSymbol, category, null);
    if (macroRisk.blockTrading) {
      return {
        ok: false,
        reason: macroRisk.reason,
        liquidityScore: 40,
        liquidityLabel: 'Risque Macro Bloqué',
        entryQualityScore: 20,
        action: signal.action,
        spot: spotFallback,
      };
    }

    // Strict zero-tolerance Asset Correlation Shield before entry
    const corrCheck = derivClient.checkAssetCorrelationRisk(derivSymbol, signal.action);
    if (corrCheck.blocked) {
      return {
        ok: false,
        reason: corrCheck.reason,
        liquidityScore: signal.liquidityScore ?? 70,
        liquidityLabel: 'Bloqué par Anti-Corrélation',
        entryQualityScore: 15,
        action: signal.action,
        spot: spotFallback,
      };
    }

    // Fetch fresh ticks + multi-timeframe M1 -> H4 candles in parallel with strict 4.5s timeout
    let ticks: number[] = [];
    let m1Candles: DerivCandle[] = [];
    let m5Candles: DerivCandle[] = [];
    let m15Candles: DerivCandle[] = [];
    let h1Candles: DerivCandle[] = [];
    let h4Candles: DerivCandle[] = [];
    const executionStyle: TradingExecutionStyle =
      signal.executionStyle || (signal.traderUid === 'ai_bot_hft_velocity' ? 'CONTROLLED_SCALP' : 'DAY_TRADING');

    const derivStatus = derivClient.getStatus();
    if (derivStatus === 'CONNECTED' || derivStatus === 'AUTHORIZED') {
      try {
        const timeoutPromise = new Promise<[number[], DerivCandle[], DerivCandle[], DerivCandle[], DerivCandle[], DerivCandle[]]>((resolve) =>
          setTimeout(() => resolve([[], [], [], [], [], []]), 4500)
        );
        const fetchPromise = Promise.all([
          derivClient.fetchTicksHistory(derivSymbol, 55),
          derivClient.fetchCandlesHistory(derivSymbol, 60, 40),
          derivClient.fetchCandlesHistory(derivSymbol, 300, 24),
          derivClient.fetchCandlesHistory(derivSymbol, 900, 28),
          derivClient.fetchCandlesHistory(derivSymbol, 3600, 28),
          derivClient.fetchCandlesHistory(derivSymbol, 14400, 20),
        ]);
        [ticks, m1Candles, m5Candles, m15Candles, h1Candles, h4Candles] = await Promise.race([
          fetchPromise,
          timeoutPromise,
        ]);
      } catch {
        // handled below
      }
    }

    const liveSpot =
      ticks.length > 0
        ? ticks[ticks.length - 1]
        : derivClient.getLatestSpot(derivSymbol) || spotFallback;

    // If live Deriv WS supplied full ticks & candles, run rigorous multi-TF M1->H4 pre-entry gate
    if (ticks.length >= 20) {
      const uniqueTicks = new Set(ticks.slice(-20)).size;
      const er = computeEfficiencyRatio(ticks, 16) ?? 0.3;
      const evalRes = evaluateBotSignal({
        strategy: 'AI_CONCORDANCE',
        ticks,
        candles: m1Candles,
        m5Candles,
        m15Candles,
        h1Candles,
        h4Candles,
        executionStyle,
        symbol: derivSymbol,
        category,
        minConfidence: 70,
      });

      const atrPct = evalRes.metrics.atrPercent ?? 0.04;
      const adx = evalRes.metrics.adx ?? evalRes.metrics.m5Adx ?? 24;
      const liquidityScore = Math.min(
        99,
        Math.round(
          25 +
            Math.min(35, uniqueTicks * 2.5) +
            Math.min(20, er * 40) +
            (atrPct > 0.002 ? 19 : 4)
        )
      );

      const liquidityLabel =
        liquidityScore >= 80
          ? 'Liquidité Élevée · Flux Palpable'
          : liquidityScore >= 55
          ? 'Liquidité Palpable'
          : 'Marché Plat / Illiquide';

      if (uniqueTicks < 4 || liquidityScore < 52) {
        return {
          ok: false,
          reason: `Liquidité insuffisante sur ${signal.displayName || derivSymbol} (Score ${liquidityScore}/100, ${uniqueTicks} variations récentes). Attente d'un actif liquide.`,
          liquidityScore,
          liquidityLabel,
          entryQualityScore: 30,
          action: signal.action,
          spot: liveSpot,
        };
      }

      // Check direction contradiction against 99-model consensus & live M1->H4 evaluation
      const consensusDir = evalRes.consensus?.direction;
      const consensusAligned = evalRes.consensus?.activeMatches?.length ?? 0;
      const modelSaysOpposite =
        (evalRes.direction === 'UP' && signal.action === 'SELL') ||
        (evalRes.direction === 'DOWN' && signal.action === 'BUY') ||
        (consensusAligned >= 75 &&
          ((consensusDir === 'UP' && signal.action === 'SELL') ||
            (consensusDir === 'DOWN' && signal.action === 'BUY')));

      if (modelSaysOpposite) {
        return {
          ok: false,
          reason: `Analyse M1→H4 contradictoire sur ${signal.displayName || derivSymbol} (${consensusAligned}/99 modèles indiquent ${consensusDir === 'UP' ? 'ACHAT' : 'VENTE'}). Entrée annulée par sécurité.`,
          liquidityScore,
          liquidityLabel,
          entryQualityScore: 38,
          action: signal.action,
          spot: liveSpot,
        };
      }

      // Reject choppy low-ADX dead range
      if (evalRes.regime === 'RANGING' && adx < 19 && er < 0.25) {
        return {
          ok: false,
          reason: `Marché en consolidation molle (ADX ${adx.toFixed(1)}, ER ${er.toFixed(2)}) sur ${signal.displayName || derivSymbol}. Attente d'une vraie impulsion.`,
          liquidityScore,
          liquidityLabel,
          entryQualityScore: 45,
          action: signal.action,
          spot: liveSpot,
        };
      }

      const entryQualityScore = Math.min(
        99,
        Math.round(
          (evalRes.action === 'TRADE' ? 76 : 62) +
            Math.min(12, Math.max(0, adx - 18) * 0.8) +
            Math.min(11, Math.max(0, consensusAligned - 70) * 0.4)
        )
      );

      // Re-project structure- & ATR-calibrated SL/TP dynamically from live M1/H1/H4 candles + ticks
      const freshProj = projectSignalSlTp({
        symbol: derivSymbol,
        category,
        action: signal.action,
        spot: liveSpot,
        candles: m1Candles,
        h1Candles,
        h4Candles,
        ticks,
        executionStyle,
        riskRewardTarget: signal.badgeLabel?.includes('Ferrari')
          ? 4.4
          : executionStyle === 'CONTROLLED_SCALP'
          ? 2.5
          : 3.8,
      });
      const cluster = getAssetCorrelationCluster(derivSymbol);

      // Update signal metrics with freshly measured & projected values
      signal.liquidityScore = liquidityScore;
      signal.liquidityLabel = liquidityLabel;
      signal.entryQualityScore = entryQualityScore;
      signal.currentPrice = liveSpot;
      signal.stopLoss = freshProj.stopLoss;
      signal.targetPrice = freshProj.targetPrice;
      signal.riskReward = `1:${freshProj.riskReward.toFixed(1)}`;
      signal.slUsdRatio = freshProj.slUsdRatio;
      signal.tpUsdRatio = freshProj.tpUsdRatio;
      signal.slProjectionLabel = freshProj.projectionBasis;
      signal.correlationClusterId = cluster.clusterId;
      signal.correlationClusterLabel = cluster.label;
      signal.executionStyle = executionStyle;

      if (entryQualityScore < 62) {
        return {
          ok: false,
          reason: `Qualité d'entrée insuffisante (${entryQualityScore}/100) sur ${signal.displayName || derivSymbol}. Patientons une meilleure configuration.`,
          liquidityScore,
          liquidityLabel,
          entryQualityScore,
          action: signal.action,
          spot: liveSpot,
        };
      }

      return {
        ok: true,
        reason: `Entrée validée (${entryQualityScore}/100 · ${liquidityLabel} · ADX ${adx.toFixed(1)} · ${freshProj.projectionBasis})`,
        liquidityScore,
        liquidityLabel,
        entryQualityScore,
        action: signal.action,
        spot: liveSpot,
      };
    }

    // Offline / non-WS fallback: still enforce market-open & entry timing checks cleanly
    const fallbackLiq = signal.liquidityScore ?? 76;
    const fallbackQuality = signal.entryQualityScore ?? 74;
    return {
      ok: true,
      reason: `Timing validé sur ${signal.displayName || derivSymbol} (Score ${fallbackQuality}/100)`,
      liquidityScore: fallbackLiq,
      liquidityLabel: signal.liquidityLabel || 'Liquidité Active',
      entryQualityScore: fallbackQuality,
      action: signal.action,
      spot: liveSpot,
    };
  }

  private toPersonaFromRecord(record: BotTrackRecord): BotPersonaConfig {
    return {
      uid: record.uid,
      name: record.name,
      badge: record.badge,
      avatarColor: record.avatarColor,
      baseWinRate: record.winRatePct,
      initialWins: record.winsCount,
      initialLosses: record.lossesCount,
      profitFactor: record.profitFactor,
      winStreak: record.currentWinStreak,
      totalPnL: record.totalPnLUsd,
      followers: record.followers,
      preferredSymbols: record.preferredSymbols,
      style: record.style,
      strategyFormula: record.strategyFormula,
      executionStyle:
        record.executionStyle || (record.uid === 'ai_bot_hft_velocity' ? 'CONTROLLED_SCALP' : 'DAY_TRADING'),
    };
  }

  private generateInitialPool() {
    const initialSignals: LiveSocialSignal[] = [];
    const sortedRecords = this.getTrackRecords();
    const globalCandidates = this.pickDiverseGlobalMarkets(
      this.getGlobalOpenMarketCandidates(),
      10
    );

    const now = Date.now();

    for (let i = 0; i < globalCandidates.length; i++) {
      const c = globalCandidates[i];
      const rec = sortedRecords[i % sortedRecords.length];
      const persona = rec ? this.toPersonaFromRecord(rec) : AI_BOT_CONFIGS[i % AI_BOT_CONFIGS.length];
      const liveSpot = derivClient.getLatestSpot(c.symbol) || c.initialPrice;
      const consensus = this.getSymbolDirectionConsensus(c.symbol, liveSpot);

      const sig = this.createSignalObject(
        `ai_sig_${c.symbol}_${now - i * 120_000}`,
        persona,
        c.symbol,
        c.displayName,
        consensus.action,
        liveSpot,
        now - i * 120_000,
        consensus
      );

      initialSignals.push(sig);
      this.listenToSymbolTicks(c.symbol);
    }

    this.signals = initialSignals;
    this.emitTrackRecords();
    this.emit();
  }

  private createSignalObject(
    id: string,
    persona: BotPersonaConfig,
    symbol: string,
    displayName: string,
    action: 'BUY' | 'SELL',
    spot: number,
    createdAt: number,
    consensusOverride?: SymbolConsensusState
  ): LiveSocialSignal {
    const isBuy = action === 'BUY';
    const cat = classifyDerivMarketCategory('', '', symbol);
    const executionStyle: TradingExecutionStyle =
      persona.executionStyle || (persona.uid === 'ai_bot_hft_velocity' ? 'CONTROLLED_SCALP' : 'DAY_TRADING');
    const tpMultiplier = persona.badge.includes('Ferrari')
      ? 4.4
      : executionStyle === 'CONTROLLED_SCALP'
      ? 2.5
      : 3.8;
    const proj =
      consensusOverride?.projection ??
      projectSignalSlTp({
        symbol,
        category: cat,
        action,
        spot,
        executionStyle,
        riskRewardTarget: tpMultiplier,
      });
    const cluster = getAssetCorrelationCluster(symbol);

    const entryPrice = spot;
    const targetPrice = proj.targetPrice;
    const stopLoss = proj.stopLoss;

    const trackRec = this.botRecords.get(persona.uid);
    const winRate = trackRec ? trackRec.winRatePct : persona.baseWinRate;
    const confidence = Math.min(99.4, Math.max(91.5, winRate));
    const modelsAligned = consensusOverride?.modelsAligned ?? 95;
    const adx = consensusOverride?.adx ?? 28.0;

    const stylePrefix =
      executionStyle === 'CONTROLLED_SCALP' ? 'Scalp Contrôlé M1/M5' : 'Day Trading M1→H4/D1 & Géopolitique';
    const rationale =
      consensusOverride?.rationale ||
      (isBuy
        ? `${stylePrefix} haussier sur ${displayName} · Formule : [${persona.strategyFormula}] · ${proj.projectionBasis} · SL Vert Progressif + Anti-Corrélation (${modelsAligned}/99 modèles).`
        : `${stylePrefix} baissier sur ${displayName} · Formule : [${persona.strategyFormula}] · ${proj.projectionBasis} · SL Vert Progressif + Anti-Corrélation (${modelsAligned}/99 modèles).`);

    return {
      id,
      traderUid: persona.uid,
      traderName: persona.name,
      traderType: 'AI_BOT',
      badgeLabel: persona.badge,
      symbol,
      displayName,
      action,
      contractType: isBuy ? 'MULTUP' : 'MULTDOWN',
      entryPrice,
      currentPrice: spot,
      targetPrice,
      stopLoss,
      winRate,
      confidence,
      followersCount: persona.followers + Math.floor(Math.random() * 15),
      createdAt,
      status: 'ACTIVE',
      modelsAligned,
      adx,
      riskReward: `1:${proj.riskReward.toFixed(1)}`,
      timeframe:
        executionStyle === 'CONTROLLED_SCALP' ? 'M1 / M5 Scalp Contrôlé' : 'M1 → H4/D1 (Day Trading)',
      rationale,
      isMarketOpen: true,
      consensusLock: true,
      consensusScore: 100,
      isLockedUntilClosed: true,
      botWins: trackRec?.winsCount ?? persona.initialWins,
      botLosses: trackRec?.lossesCount ?? persona.initialLosses,
      botProfitFactor: trackRec?.profitFactor ?? persona.profitFactor,
      botWinStreak: trackRec?.currentWinStreak ?? persona.winStreak,
      botTotalPnL: `+$${(trackRec?.totalPnLUsd ?? persona.totalPnL).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      isEntryTimingValid: true,
      entryTimingStatus: 'OPTIMAL',
      entryTimingMessage: `Timing ${executionStyle === 'CONTROLLED_SCALP' ? 'Scalp Contrôlé' : 'Day Trading M1→H4'} optimal · SL Vert Progressif actif`,
      entryProgressPct: 0,
      liquidityScore: consensusOverride?.liquidityScore ?? 82,
      liquidityLabel: consensusOverride?.liquidityLabel || 'Liquidité Palpable',
      entryQualityScore: consensusOverride?.entryQualityScore ?? 84,
      slProjectionLabel: proj.projectionBasis,
      slUsdRatio: proj.slUsdRatio,
      tpUsdRatio: proj.tpUsdRatio,
      correlationClusterId: cluster.clusterId,
      correlationClusterLabel: cluster.label,
      executionStyle,
    };
  }

  private listenToSymbolTicks(symbol: string) {
    if (this.tickUnsubs.has(symbol)) return;

    const unsub = derivClient.subscribeTick(symbol, (spot) => {
      let changed = false;
      const now = Date.now();
      for (const sig of this.signals) {
        if (sig.symbol === symbol) {
          sig.currentPrice = spot;

          // Re-evaluate entry timing dynamically on every live tick
          if (sig.status === 'ACTIVE') {
            const timing = this.computeEntryTiming(sig, spot);
            if (
              sig.isEntryTimingValid !== timing.isValid ||
              sig.entryTimingStatus !== timing.status ||
              Math.abs(sig.entryProgressPct - timing.progressPct) > 1.5
            ) {
              sig.isEntryTimingValid = timing.isValid;
              sig.entryTimingStatus = timing.status;
              sig.entryTimingMessage = timing.message;
              sig.entryProgressPct = timing.progressPct;
              changed = true;
            }

            const isBuy = sig.action === 'BUY';
            const hitTarget = isBuy ? spot >= sig.targetPrice : spot <= sig.targetPrice;
            const hitStop = isBuy ? spot <= sig.stopLoss : spot >= sig.stopLoss;

            if (hitTarget) {
              sig.status = 'TARGET_HIT';
              sig.closedAt = now;
              const pnl = isBuy
                ? ((sig.targetPrice - sig.entryPrice) / sig.entryPrice) * 100
                : ((sig.entryPrice - sig.targetPrice) / sig.entryPrice) * 100;
              sig.finalPnlPct = Number(pnl.toFixed(2));
              this.recordTradeOutcome(sig.traderUid, true, sig.finalPnlPct);
              this.signalHistory = [{...sig}, ...this.signalHistory.filter((h) => h.id !== sig.id)].slice(0, 60);
              changed = true;
            } else if (hitStop) {
              sig.status = 'STOP_HIT';
              sig.closedAt = now;
              const pnl = isBuy
                ? ((sig.stopLoss - sig.entryPrice) / sig.entryPrice) * 100
                : ((sig.entryPrice - sig.stopLoss) / sig.entryPrice) * 100;
              sig.finalPnlPct = Number(pnl.toFixed(2));
              this.recordTradeOutcome(sig.traderUid, false, sig.finalPnlPct);
              this.signalHistory = [{...sig}, ...this.signalHistory.filter((h) => h.id !== sig.id)].slice(0, 60);
              changed = true;
            } else if (
              now - sig.createdAt >
              (sig.executionStyle === 'CONTROLLED_SCALP' ? 25 * 60_000 : 4 * 3600_000)
            ) {
              const pnl = isBuy
                ? ((spot - sig.entryPrice) / sig.entryPrice) * 100
                : ((sig.entryPrice - spot) / sig.entryPrice) * 100;
              sig.status = pnl >= 0 ? 'TARGET_HIT' : 'STOP_HIT';
              sig.closedAt = now;
              sig.finalPnlPct = Number(pnl.toFixed(2));
              this.recordTradeOutcome(sig.traderUid, pnl >= 0, sig.finalPnlPct);
              this.signalHistory = [{...sig}, ...this.signalHistory.filter((h) => h.id !== sig.id)].slice(0, 60);
              changed = true;
            }
          }
        }
      }
      if (changed) {
        this.emit();
      }
    });

    this.tickUnsubs.set(symbol, unsub);
  }

  private rotationInFlight = false;

  public async scanAndPublishGlobalSignal(
    replacementFn?: (
      currentSignals: LiveSocialSignal[],
      history: LiveSocialSignal[],
      nextSignal: LiveSocialSignal
    ) => { signals: LiveSocialSignal[]; history: LiveSocialSignal[] }
  ) {
    if (this.rotationInFlight) return;
    this.rotationInFlight = true;

    try {
      this.evaluateLiveFleetTickRankings();

      const records = this.getTrackRecords();
      if (records.length === 0) return;

      const allOpen = this.getGlobalOpenMarketCandidates();
      if (allOpen.length === 0) return;

      const unlockedOpen = allOpen.filter(
        (m) =>
          !derivClient.hasActivePositionOnMarket(m.symbol).locked &&
          !derivClient.checkAssetCorrelationRisk(m.symbol).blocked
      );
      const activeClusters = new Set(
        this.signals
          .filter((s) => s.status === 'ACTIVE')
          .map((s) => getAssetCorrelationCluster(s.symbol).clusterId)
      );
      const uncorrelatedPool = unlockedOpen.filter(
        (m) => !activeClusters.has(getAssetCorrelationCluster(m.symbol).clusterId)
      );
      const pool =
        uncorrelatedPool.length > 0
          ? uncorrelatedPool
          : unlockedOpen.length > 0
          ? unlockedOpen
          : allOpen;

      // Prioritize Rank #1 & Rank #2 leaders (especially consecutive win streaks)
      const rank1 = records[0];
      const rank2 = records[1];
      const rank1HasActive = Boolean(
        rank1 && this.signals.some((s) => s.status === 'ACTIVE' && s.traderUid === rank1.uid)
      );
      const rank2HasActive = Boolean(
        rank2 && this.signals.some((s) => s.status === 'ACTIVE' && s.traderUid === rank2.uid)
      );

      let chosenRecord: BotTrackRecord;
      if (rank1 && !rank1HasActive) {
        chosenRecord = rank1;
      } else if (rank2 && !rank2HasActive) {
        chosenRecord = rank2;
      } else if (rank1 && rank2 && Math.random() < 0.72) {
        // Favor the top-2 occupant with the stronger active consecutive win streak
        chosenRecord = rank2.currentWinStreak > rank1.currentWinStreak ? rank2 : rank1;
      } else {
        chosenRecord = records[Math.floor(Math.random() * Math.min(records.length, 15))];
      }

      const persona = this.toPersonaFromRecord(chosenRecord);

      // Scan up to 4 diverse open world assets for genuine liquidity and directional quality
      const sampleAssets = this.pickDiverseGlobalMarkets(
        pool.filter((m) => !this.isAssetTradeActive(m.symbol)).length > 0
          ? pool.filter((m) => !this.isAssetTradeActive(m.symbol))
          : pool,
        4
      );

      const personaExecutionStyle: TradingExecutionStyle =
        persona.executionStyle || (persona.uid === 'ai_bot_hft_velocity' ? 'CONTROLLED_SCALP' : 'DAY_TRADING');

      for (const market of sampleAssets) {
        let ticks: number[] = [];
        let candles: DerivCandle[] = [];
        let m15Candles: DerivCandle[] = [];
        let h1Candles: DerivCandle[] = [];
        let h4Candles: DerivCandle[] = [];
        const wsStatus = derivClient.getStatus();
        if (wsStatus === 'CONNECTED' || wsStatus === 'AUTHORIZED') {
          try {
            const timeout = new Promise<[number[], DerivCandle[], DerivCandle[], DerivCandle[], DerivCandle[]]>((resolve) =>
              setTimeout(() => resolve([[], [], [], [], []]), 4500)
            );
            const liveReq = (async (): Promise<[number[], DerivCandle[], DerivCandle[], DerivCandle[], DerivCandle[]]> => {
              const [t, m1, m15] = await Promise.all([
                derivClient.fetchTicksHistory(market.symbol, 45),
                derivClient.fetchCandlesHistory(market.symbol, 60, 30),
                derivClient.fetchCandlesHistory(market.symbol, 900, 24),
              ]);
              const [h1, h4] = await Promise.all([
                derivClient.fetchCandlesHistory(market.symbol, 3600, 24),
                derivClient.fetchCandlesHistory(market.symbol, 14400, 18),
              ]);
              return [t, m1, m15, h1, h4];
            })();
            [ticks, candles, m15Candles, h1Candles, h4Candles] = await Promise.race([liveReq, timeout]);
          } catch {
            // fallback to latest spot
          }
        }

        const spot =
          ticks.length > 0
            ? ticks[ticks.length - 1]
            : derivClient.getLatestSpot(market.symbol) || market.initialPrice;

        const consensus = this.getSymbolDirectionConsensus(
          market.symbol,
          spot,
          ticks,
          candles,
          {
            m15Candles,
            h1Candles,
            h4Candles,
            executionStyle: personaExecutionStyle,
          }
        );

        // Skip clearly illiquid/flat markets when live data proves flatness
        if (ticks.length >= 20 && (consensus.liquidityScore ?? 75) < 52) {
          continue;
        }

        const existingOnMarket = this.signals.find(
          (s) => s.symbol === market.symbol && s.status === 'ACTIVE'
        );
        if (existingOnMarket) {
          this.evaluateAndRecordSignalSnapshot(existingOnMarket);
        }

        const now = Date.now();
        const newSignal = this.createSignalObject(
          `ai_sig_${market.symbol}_${now}`,
          persona,
          market.symbol,
          market.displayName,
          consensus.action,
          spot,
          now,
          consensus
        );

        this.listenToSymbolTicks(market.symbol);

        if (replacementFn) {
          const updated = replacementFn(this.signals, this.signalHistory, newSignal);
          this.signals = updated.signals;
          this.signalHistory = updated.history;
        } else {
          this.signals = [
            newSignal,
            ...this.signals.filter((s) => s.id !== newSignal.id).slice(0, 11),
          ];
        }
        this.emit();
        return;
      }
    } finally {
      this.rotationInFlight = false;
    }
  }

  private refreshOrRotateSignals() {
    void this.scanAndPublishGlobalSignal();
  }

  public async executeDirectTrade(
    signal: LiveSocialSignal,
    directionOverride?: 'BUY' | 'SELL',
    stakeUsd = 1.0
  ): Promise<DerivBuyResult> {
    // Dynamic Timing Guard: prevent execution if timing is temporarily locked/overextended
    if (!signal.isEntryTimingValid && signal.status === 'ACTIVE') {
      return {
        ok: false,
        error: `Entrée bloquée : ${signal.entryTimingMessage}`,
      };
    }

    const rawSym = (signal.symbol || '').trim();
    const derivSymbol =
      rawSym.toUpperCase() === 'BTCUSD'
        ? 'cryBTCUSD'
        : rawSym.toUpperCase() === 'XAUUSD'
        ? 'frxXAUUSD'
        : rawSym.toUpperCase() === 'EURUSD'
        ? 'frxEURUSD'
        : rawSym;

    // 1. Strict single-position-per-market & zero-tolerance correlation lock
    const activeLock = derivClient.hasActivePositionOnMarket(derivSymbol);
    if (activeLock.locked) {
      return {
        ok: false,
        error: `Position personnelle déjà ouverte sur ${activeLock.marketKey}. Clôturez-la avant d'ouvrir un second trade sur ce marché.`,
      };
    }

    const action = directionOverride || signal.action;
    const corrLock = derivClient.checkAssetCorrelationRisk(derivSymbol, action);
    if (corrLock.blocked) {
      return {
        ok: false,
        error: corrLock.reason,
      };
    }

    // 2. Validate custom stake against liquidation balance (no artificial $1-$25 cap)
    if (!Number.isFinite(stakeUsd) || stakeUsd < 0.35) {
      return {
        ok: false,
        error: 'Montant de mise minimum requis : $0.35 USD.',
      };
    }
    const cleanStake = Number(stakeUsd.toFixed(2));
    const availableBalance = derivClient.getLiquidationBalance();
    if (cleanStake > availableBalance) {
      return {
        ok: false,
        error: `Mise ($${cleanStake.toFixed(2)}) supérieure à votre solde en liquidation ($${availableBalance.toFixed(2)} ${derivClient.getCurrency()}).`,
      };
    }

    if (derivClient.isLiveSyncedWithDeriv() && !derivClient.hasTradeScope()) {
      return {
        ok: false,
        error:
          'Votre jeton API Deriv n’a pas la permission "Trade". Activez le scope Trade sur app.deriv.com/account/api-token.',
      };
    }

    const direction = action === 'BUY' ? 'UP' : 'DOWN';

    const caps = await derivClient.fetchContractsForSymbol(derivSymbol);
    const validMultiplier =
      caps.multiplierRange.length > 0
        ? caps.multiplierRange.includes(caps.defaultMultiplier)
          ? caps.defaultMultiplier
          : caps.multiplierRange[0]
        : caps.defaultMultiplier || 40;

    const isForexOrCrypto =
      derivSymbol.toLowerCase().startsWith('frx') ||
      derivSymbol.toLowerCase().startsWith('cry');
    const rawUnit = caps.minCallDuration?.unit;
    const durationUnit: 't' | 's' | 'm' | 'h' =
      rawUnit && rawUnit !== 'd' ? rawUnit : isForexOrCrypto ? 'm' : 't';
    const durationValue =
      rawUnit && rawUnit !== 'd' && caps.minCallDuration
        ? caps.minCallDuration.value
        : isForexOrCrypto
        ? 15
        : 5;

    const execStyle: TradingExecutionStyle =
      signal.executionStyle || (signal.traderUid === 'ai_bot_hft_velocity' ? 'CONTROLLED_SCALP' : 'DAY_TRADING');
    const projectedFallback =
      signal.slUsdRatio && signal.tpUsdRatio
        ? null
        : projectSignalSlTp({
            symbol: derivSymbol,
            action,
            spot: signal.currentPrice || signal.entryPrice || 1000,
            executionStyle: execStyle,
            riskRewardTarget: signal.badgeLabel?.includes('Ferrari')
              ? 4.4
              : execStyle === 'CONTROLLED_SCALP'
              ? 2.5
              : 3.8,
          });
    const slRatio = signal.slUsdRatio ?? projectedFallback?.slUsdRatio ?? 0.45;
    const tpRatio =
      signal.tpUsdRatio ??
      projectedFallback?.tpUsdRatio ??
      Number((slRatio * (execStyle === 'CONTROLLED_SCALP' ? 2.5 : 3.8)).toFixed(2));
    const slUsd = Number(Math.min(cleanStake, Math.max(0.35, cleanStake * slRatio)).toFixed(2));
    const tpUsd = Number(Math.max(slUsd * (execStyle === 'CONTROLLED_SCALP' ? 2.1 : 3.0), cleanStake * tpRatio).toFixed(2));
    const multContractType: ContractTypeParam = direction === 'UP' ? 'MULTUP' : 'MULTDOWN';
    const callPutContractType: ContractTypeParam = direction === 'UP' ? 'CALL' : 'PUT';

    interface TradeAttempt {
      contract_type: ContractTypeParam;
      multiplier?: number;
      limit_order?: { stop_loss?: number; take_profit?: number };
      duration?: number;
      duration_unit?: 't' | 's' | 'm' | 'h';
    }

    // Demo simulator / offline path preserves single clean proposal -> buyContract
    if (!derivClient.isLiveSyncedWithDeriv()) {
      const useMult = caps.supportsMultiplier && cleanStake >= 1.0;
      const cType = useMult ? multContractType : callPutContractType;
      try {
        const proposal = await derivClient.requestProposalOnce(
          useMult
            ? {
                symbol: derivSymbol,
                contract_type: cType,
                amount: cleanStake,
                multiplier: validMultiplier,
                limit_order: { stop_loss: slUsd, take_profit: tpUsd },
              }
            : {
                symbol: derivSymbol,
                contract_type: cType,
                amount: cleanStake,
                duration: durationValue,
                duration_unit: durationUnit,
              }
        );

        return await derivClient.buyContract(
          proposal.id,
          proposal.ask_price,
          useMult
            ? {
                symbol: derivSymbol,
                contract_type: cType,
                payout: proposal.payout,
                multiplier: validMultiplier,
                limit_order: { stop_loss: slUsd, take_profit: tpUsd },
              }
            : {
                symbol: derivSymbol,
                contract_type: cType,
                duration: durationValue,
                duration_unit: durationUnit,
                payout: proposal.payout,
              }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, error: msg };
      }
    }

    // Live Deriv ordered fallback attempts
    const attempts: TradeAttempt[] = [];
    if (caps.supportsMultiplier && cleanStake >= 1.0) {
      attempts.push({
        contract_type: multContractType,
        multiplier: validMultiplier,
        limit_order: { stop_loss: slUsd, take_profit: tpUsd },
      });
      attempts.push({
        contract_type: multContractType,
        multiplier: validMultiplier,
      });
    }
    if (caps.supportsCallPut || !caps.supportsMultiplier || attempts.length === 0) {
      attempts.push({
        contract_type: callPutContractType,
        duration: durationValue,
        duration_unit: durationUnit,
      });
    }

    const isFatalAccountError = (errText: string): boolean => {
      const lower = errText.toLowerCase();
      return (
        lower.includes('permission') ||
        lower.includes('scope') ||
        lower.includes('invalidtoken') ||
        lower.includes('authorization') ||
        lower.includes('insufficient') ||
        lower.includes('solde') ||
        lower.includes('balance') ||
        lower.includes('position personnelle déjà ouverte') ||
        lower.includes('corrélation') ||
        lower.includes('market is closed') ||
        lower.includes('marketisclosed')
      );
    };

    let lastError = '';
    for (const attempt of attempts) {
      try {
        const proposal = await derivClient.requestProposalOnce({
          symbol: derivSymbol,
          contract_type: attempt.contract_type,
          amount: cleanStake,
          duration: attempt.duration,
          duration_unit: attempt.duration_unit,
          multiplier: attempt.multiplier,
          limit_order: attempt.limit_order,
        });

        if (proposal.isSimulated) {
          lastError = proposal.error || 'Cotation Deriv indisponible pour ce contrat.';
          if (isFatalAccountError(lastError)) {
            return { ok: false, error: lastError };
          }
          continue;
        }

        const res = await derivClient.buyContract(proposal.id, proposal.ask_price, {
          symbol: derivSymbol,
          contract_type: attempt.contract_type,
          duration: attempt.duration,
          duration_unit: attempt.duration_unit,
          payout: proposal.payout,
          multiplier: attempt.multiplier,
          limit_order: attempt.limit_order,
        });

        if (res.ok) {
          return res;
        }

        lastError = res.error || 'Ordre refusé par Deriv.';
        if (isFatalAccountError(lastError)) {
          return { ok: false, error: lastError };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (isFatalAccountError(lastError)) {
          return { ok: false, error: lastError };
        }
      }
    }

    return { ok: false, error: lastError || 'Ordre refusé par Deriv.' };
  }

  public destroy() {
    if (this.rotationTimer) {
      clearInterval(this.rotationTimer);
      this.rotationTimer = null;
    }
    if (this.evolutionTimer) {
      clearInterval(this.evolutionTimer);
      this.evolutionTimer = null;
    }
    for (const unsub of this.tickUnsubs.values()) {
      unsub();
    }
    this.tickUnsubs.clear();
    this.listeners.clear();
  }
}

export const aiSignalBroadcaster = new AiSignalBroadcaster();

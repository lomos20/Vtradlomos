export type CoreAssetSymbol = 'XAUUSD' | 'BTCUSD' | 'EURUSD';
export type AssetSymbol = string;

export type Timeframe = 'M1' | 'M5' | 'M15' | 'M45' | 'H1' | 'H4' | 'D1' | 'W1';

export type TimeframeHorizon = 'COURT_TERME' | 'MOYEN_TERME' | 'LONG_TERME';

export type StreamStatus = 'CONNECTED' | 'DELAYED' | 'DISCONNECTED' | 'RECONNECTING' | 'ERROR';

export interface Candle {
  time: number; // Unix seconds (open timestamp)
  closeTime: number; // Unix seconds (expected/actual close timestamp)
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  isClosed: boolean;
  source: string;
}

export interface InstrumentConfig {
  symbol: AssetSymbol;
  label: string;
  description: string;
  derivSymbol: string;
  tradingViewSymbol: string;
  binanceSymbol?: string;
  krakenPair?: string;
  swissquotePair?: string;
  decimals: number;
  pipSize: number;
  category: 'METALS' | 'CRYPTO' | 'FOREX';
}

export interface LiveTick {
  symbol: AssetSymbol;
  price: number;
  bid?: number;
  ask?: number;
  timestamp: number; // Unix seconds
  timestampMs: number; // Unix milliseconds
  source: string;
}

export interface TimeframeSpec {
  tf: Timeframe;
  seconds: number;
  horizon: TimeframeHorizon;
  horizonLabel: string;
  derivGranularity: number | null; // null for M45 (built strictly from 3 M15 candles)
}

export interface DataQualityReport {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  streamStatus: StreamStatus;
  primarySource: string;
  derivStatus: StreamStatus;
  isStale: boolean;
  staleReason?: string;
  closedCandleCount: number;
  hasFormingCandle: boolean;
  lastClosedTime: number | null;
  formingOpenTime: number | null;
  expectedNextCloseTime: number | null;
  serverTime: number;
  remainingSeconds: number | null;
  gapCount: number;
  warnings: string[];
}

export interface IndicatorSnapshot {
  available: boolean;
  candleCount: number;
  lastClosedTime: number | null;
  ema9: number | null;
  ema21: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  atr14: number | null;
  macd: {
    line: number;
    signal: number;
    histogram: number;
  } | null;
  adx14: {
    adx: number;
    plusDI: number;
    minusDI: number;
  } | null;
  bollinger: {
    upper: number;
    middle: number;
    lower: number;
    bandwidthPct: number;
  } | null;
  stochastic: {
    k: number;
    d: number;
  } | null;
  vwap: {
    value: number | null;
    available: boolean;
    reason?: string;
  };
  unavailableReasons: string[];
}

export interface StructureLevel {
  price: number;
  type: 'SUPPORT' | 'RESISTANCE';
  touches: number;
  strength: 'FORT' | 'MODÉRÉ' | 'MINEUR';
  lastTouchTime: number;
}

export interface PatternSignal {
  type: 'CASSURE' | 'RETEST' | 'RETOURNEMENT' | 'DIVERGENCE';
  direction: 'HAUSSIER' | 'BAISSIER';
  description: string;
  referencePrice: number;
  candleTime: number;
}

export interface MarketStructureSnapshot {
  trend: 'HAUSSIÈRE' | 'BAISSIÈRE' | 'RANGE';
  structureTag: string; // e.g., "HH / HL (BOS Haussier)"
  swingHigh: number | null;
  swingLow: number | null;
  supports: StructureLevel[];
  resistances: StructureLevel[];
  momentumState: 'FORT_HAUSSIER' | 'MODÉRÉ_HAUSSIER' | 'NEUTRE' | 'MODÉRÉ_BAISSIER' | 'FORT_BAISSIER';
  volatilityRegime: 'BASSE' | 'NORMALE' | 'ÉLEVÉE' | 'EXTRÊME';
  atrPercent: number | null;
  patterns: PatternSignal[];
}

export interface TakeProfitLevel {
  level: number; // 1..7
  label: string; // TP1..TP7
  price: number;
  rMultiple: number;
  distance: number;
  justification: string;
  indicativeWindow: string;
  status: 'CONDITIONNEL' | 'BLOQUÉ_STRUCTURE';
}

export interface DirectionalScenario {
  direction: 'HAUSSIER' | 'BAISSIER';
  activated: boolean;
  activationLabel: 'SCÉNARIO CONDITIONNEL ACTIVÉ' | 'ENTRÉE NON ACTIVÉE';
  entryPrice: number | null;
  stopLoss: number | null;
  stopLossMethod: string;
  riskDistance: number | null;
  takeProfits: TakeProfitLevel[];
  confirmationConditions: string[];
  invalidationConditions: string[];
  concordanceScore: number; // 0-100
  rationale: string;
}

export interface TimeframeSummary {
  timeframe: Timeframe;
  horizon: TimeframeHorizon;
  bias: 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
  score: number;
  rsi14: number | null;
  emaAligned: 'HAUSSIER' | 'BAISSIER' | 'MIXTE' | 'INDISPONIBLE';
  lastClosedTime: number | null;
  isStale: boolean;
}

export interface QuantitativePacket {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  generatedAt: number;
  quality: DataQualityReport;
  lastClosedCandle: Candle | null;
  formingCandle: Candle | null;
  indicators: IndicatorSnapshot;
  structure: MarketStructureSnapshot;
  bullishScenario: DirectionalScenario;
  bearishScenario: DirectionalScenario;
  multiTimeframe: TimeframeSummary[];
  globalConcordanceScore: number;
  concordantTimeframes: Timeframe[];
  divergentTimeframes: Timeframe[];
}

export interface AISynthesis {
  id: string;
  symbol: AssetSymbol;
  timeframe: Timeframe;
  createdAt: number;
  provider: 'OPENAI' | 'GEMINI';
  model: string;
  decision: 'HAUSSE' | 'BAISSE' | 'ATTENDRE' | 'NEUTRE';
  confianceStructurelle: number;
  confianceExplication: string;
  tendance: string;
  unitePrincipale: Timeframe;
  convergence: string;
  entree: string;
  stopLoss: string;
  tps: Array<{label: string; price: string; rMultiple: string}>;
  confirmation: string;
  invalidation: string;
  risque: string;
  fondamental: string;
  rapportDetaille: string;
  referencePrice: number;
  dataQualityStatus: StreamStatus;
}

export interface MarketAlert {
  id: string;
  symbol: AssetSymbol;
  timeframe: Timeframe;
  direction: 'HAUSSIER' | 'BAISSIER' | 'VOLATILITÉ' | 'FONDAMENTAL';
  concordanceScore: number;
  observedPrice: number;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfits: TakeProfitLevel[];
  analysisBasis: string;
  confirmation: string;
  invalidation: string;
  dataQuality: StreamStatus;
  candleTime: number;
  createdAt: number;
  status: 'ACTIVE' | 'PENDING_CONFIRMATION' | 'ARCHIVED';
  triggerKey: string;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  publishedAt: number;
  url: string;
  summary: string;
  facts: string;
  interpretation: string;
  affectedAssets: AssetSymbol[];
  relevance: 'HAUTE' | 'MOYENNE' | 'INFO';
  verificationStatus: 'VÉRIFIÉ_OFFICIEL' | 'SOURCE_MARCHÉ' | 'NON_VÉRIFIÉ';
  isStale: boolean;
}

export type MacroCurrency =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'AUD'
  | 'CAD'
  | 'CHF'
  | 'CNY'
  | 'NZD'
  | 'GLOBAL';

export interface MacroEvent {
  id: string;
  title: string;
  institution: string;
  scheduledAt: number;
  currency: MacroCurrency;
  affectedAssets: AssetSymbol[];
  impact: 'ÉLEVÉ' | 'MOYEN' | 'FAIBLE';
  category: 'TAUX' | 'INFLATION' | 'EMPLOI' | 'CROISSANCE' | 'RÉGLEMENTATION' | 'POLITIQUE' | 'ÉNERGIE';
  description: string;
  officialUrl: string;
  forecast?: string;
  previous?: string;
  isPolitical?: boolean;
  sourceName?: string;
}

export interface PoliticalAlertItem {
  id: string;
  title: string;
  source: string;
  publishedAt: number;
  url: string;
  keywords: string[];
  currencies: MacroCurrency[];
  severity: 'CRITIQUE' | 'ÉLEVÉ';
}

export interface MacroRiskAlertWindow {
  eventId: string;
  title: string;
  currency: MacroCurrency;
  category: MacroEvent['category'];
  impact: MacroEvent['impact'];
  scheduledAt: number;
  minutesToEvent: number;
  status: 'ACTIVE_NOW' | 'IMMINENT' | 'RECENT_SHOCK';
  isPolitical: boolean;
  forecast?: string;
  previous?: string;
}

export interface MacroRiskPulse {
  generatedAt: number;
  globalRiskLevel: 'NORMAL' | 'ELEVATED_CAUTION' | 'CRITICAL_EVENT';
  summary: string;
  exposedCurrencies: MacroCurrency[];
  activeWindows: MacroRiskAlertWindow[];
  upcomingHighImpact: MacroEvent[];
  politicalAlerts: PoliticalAlertItem[];
  sourcesHealth: {
    calendarLive: boolean;
    rssFeedsCount: number;
    errors: string[];
  };
}

export type ForecastStatus = 'EN_ATTENTE' | 'CORRECTE' | 'INCORRECTE' | 'NEUTRE';

export interface ForecastRecord {
  id: string;
  symbol: AssetSymbol;
  timeframe: Timeframe;
  createdAt: number;
  referenceCandleTime: number;
  targetCandleCloseTime: number;
  referencePrice: number;
  predictedDirection: 'HAUSSE' | 'BAISSE' | 'NEUTRE';
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  concordanceScore: number;
  indicatorsSummary: string;
  scenarioSummary: string;
  status: ForecastStatus;
  evaluatedAt: number | null;
  actualClosePrice: number | null;
  priceDelta: number | null;
  priceDeltaPct: number | null;
}

export interface PerformanceBucket {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  total: number;
  evaluated: number;
  pending: number;
  correct: number;
  incorrect: number;
  neutral: number;
  descriptiveRatePct: number | null; // null if evaluated === 0
  sampleReliable: boolean; // true only if evaluated >= 10
  firstObservedAt: number | null;
  lastObservedAt: number | null;
}

export interface MT5ComparisonResult {
  connected: boolean;
  statusLabel: string;
  symbol: AssetSymbol;
  timeframe: Timeframe;
  lastHeartbeatAt: number | null;
  derivCandle: Candle | null;
  mt5Candle: {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    brokerTimezone: string;
    isClosed: boolean;
  } | null;
  priceSpread: number | null;
  timeDeltaSeconds: number | null;
  closeStateMatch: boolean | null;
  notes: string[];
}

export interface PerformanceTrendPoint {
  index: number;
  forecastId: string;
  symbol: AssetSymbol;
  timeframe: Timeframe;
  evaluatedAt: number;
  status: ForecastStatus;
  priceDeltaPct: number;
  rollingWinRatePct: number; // 0-100 across evaluated directional forecasts up to this point
  cumulativeNetScore: number; // +1 per CORRECTE, -1 per INCORRECTE, 0 per NEUTRE
}

export type AlarmCondition = 'PRICE_ABOVE' | 'PRICE_BELOW' | 'CONCORDANCE_ABOVE';

export interface PriceAlarm {
  id: string;
  symbol: AssetSymbol;
  condition: AlarmCondition;
  targetValue: number;
  note: string;
  enabled: boolean;
  triggeredAt: number | null;
  triggeredValue: number | null;
  acknowledged: boolean;
  createdAt: number;
}

export type AccountingHorizonKey =
  | 'HOUR'
  | 'DAY'
  | 'WEEK'
  | 'MONTH'
  | 'QUARTER'
  | 'SEMESTER'
  | 'YEAR';

export interface TradeLedgerRecord {
  id: string;
  accountId: string;
  accountMode: 'REAL' | 'DEMO';
  contractId: number;
  symbol: string;
  contractType: string;
  buyPrice: number;
  sellPrice: number;
  profit: number;
  purchaseTime: number;
  sellTime: number;
  shortcode?: string;
  longcode?: string;
}

export interface PeriodPerformanceMetrics {
  horizon: AccountingHorizonKey;
  label: string;
  periodStartSec: number;
  periodEndSec: number;
  tradesCount: number;
  winsCount: number;
  lossesCount: number;
  winRatePct: number;
  stakeTurnoverUsd: number;
  turnoverRevenueUsd: number;
  turnoverVsCapitalPct: number;
  grossGainsUsd: number;
  gainsPct: number;
  grossLossesUsd: number;
  lossesPct: number;
  netMarginUsd: number;
  marginOnTurnoverPct: number;
  roiOnStakePct: number;
  capitalReturnPct: number;
  profitFactor: number;
}

export interface TradeAnalyticsSummary {
  generatedAt: number;
  modeFilter: 'ALL' | 'REAL' | 'DEMO';
  referenceBalanceUsd: number;
  totalTradesRecorded: number;
  periods: PeriodPerformanceMetrics[];
  recentTrades: TradeLedgerRecord[];
}

export interface CandidatePositionInput {
  id: string;
  symbol: string; // e.g. 'BTCUSD', 'XAUUSD', 'EURUSD', 'R_100', 'frxGBPUSD'
  displayName?: string;
  direction: 'BUY' | 'SELL';
  timeframe: Timeframe;
  stakeUsd: number;
  executionMode: 'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS';
  multiplier?: number;
  desiredEntryPrice?: number | null;
  desiredStopLoss?: number | null;
  desiredTakeProfit?: number | null;
  userNote?: string;
  clientCandles?: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
  clientSpotPrice?: number | null;
}

export interface OpenPositionRef {
  symbol: string;
  direction: 'BUY' | 'SELL';
  source: string;
  contractId?: number | null;
}

export interface ScalperTripleCheck {
  pass1StructureAndFlow: string;
  pass2TrapsAndMacro: string;
  pass3MemoryAndCorrelation: string;
}

export interface TradeLesson {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  timeframe: Timeframe;
  pnl: number;
  entryPrice: number;
  closePrice: number | null;
  reason: string;
  lessonSummary: string;
  createdAt: number;
}

export interface AIPositionEvaluation {
  id: string;
  candidateId: string;
  symbol: string;
  displayName: string;
  direction: 'BUY' | 'SELL';
  timeframe: Timeframe;
  stakeUsd: number;
  executionMode: 'MULTIPLIER_SL_TP' | 'RISE_FALL_OPTIONS';
  accountMode: 'DEMO' | 'REAL';
  winRatePct: number; // 0-100
  shouldExecute: boolean; // true iff winRatePct >= 80 && !correlationBlocked
  decision: 'EXECUTER' | 'NE_PAS_TRADER';
  recommendedEntryPrice: number;
  proposedStopLoss: number;
  proposedTakeProfit: number;
  proposedStopLossUsd: number;
  proposedTakeProfitUsd: number;
  riskRewardRatio: string;
  explanation: string;
  keyFactors: string[];
  tripleCheck?: ScalperTripleCheck;
  correlationBlocked?: boolean;
  correlationReason?: string | null;
  pastErrorsWarning?: string | null;
  lossLessonsCount?: number;
  model: string;
  evaluatedAt: number;
  executionStatus?: 'TRIGGERED' | 'EXECUTION_FAILED' | 'SKIPPED_UNDER_80' | 'BLOCKED_CORRELATION';
  contractId?: number | null;
  executionMessage?: string;
}

export interface AutoTradeRecord {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  direction: 'BUY' | 'SELL';
  status: 'OPEN' | 'CLOSED_TP' | 'CLOSED_SL' | 'CLOSED_MANUAL';
  accountMode: 'DEMO' | 'REAL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  stake: number;
  riskAmount: number;
  pnl: number | null;
  openedAt: number;
  closedAt: number | null;
  closePrice: number | null;
  source: string;
  winRatePct?: number | null;
  explanation?: string | null;
  contractId?: number | null;
  currentPrice?: number | null;
  unrealizedPnl?: number | null;
}

export type ActivityTraceCategory =
  | 'AUTH_SECURITY'
  | 'NAVIGATION'
  | 'TRADING'
  | 'SIGNAL'
  | 'CHAT'
  | 'ALARM'
  | 'ONBOARDING'
  | 'SYSTEM';

export type ActivityTraceSeverity = 'INFO' | 'SUCCESS' | 'WARNING' | 'SECURITY';

export interface ActivityTraceRecord {
  id: string;
  uid: string;
  actorName: string;
  category: ActivityTraceCategory;
  action: string;
  details: string;
  symbol?: string;
  severity: ActivityTraceSeverity;
  metadata?: Record<string, unknown>;
  createdAt: number; // Unix ms
}

export interface UserSecurityStatus {
  uid: string;
  pinEnabled: boolean;
  antiPhishingHint: string;
  securityScore: number;
  failedAttempts: number;
  isLocked: boolean;
  lockedUntilMs: number | null;
  lastAuthAt: number | null;
  updatedAt: number | null;
}

export const WIN_STREAK_MILESTONES = [3, 5, 10, 15, 20, 30, 40, 50] as const;

export function getStreakMilestoneInfo(currentStreak: number): {
  currentTier: number;
  tierLabel: string;
  nextMilestone: number;
  progressPct: number;
  achievedMilestones: number[];
} {
  const achievedMilestones = WIN_STREAK_MILESTONES.filter((m) => currentStreak >= m);
  const currentTier = achievedMilestones.length > 0 ? achievedMilestones[achievedMilestones.length - 1] : 0;
  const nextMilestone =
    WIN_STREAK_MILESTONES.find((m) => m > currentStreak) ?? Math.ceil((currentStreak + 10) / 10) * 10;

  let tierLabel = 'Début de série';
  if (currentStreak >= 40) tierLabel = 'Légende 40+ Suites';
  else if (currentStreak >= 20) tierLabel = 'Maître 20+ Suites';
  else if (currentStreak >= 15) tierLabel = 'Élite 15+ Suites';
  else if (currentStreak >= 10) tierLabel = 'Expert 10+ Suites';
  else if (currentStreak >= 5) tierLabel = 'Confirmé 5+ Suites';
  else if (currentStreak >= 3) tierLabel = 'Série 3+ Suites';

  const prevBase = currentTier;
  const span = Math.max(1, nextMilestone - prevBase);
  const progressPct = Math.min(100, Math.max(0, Math.round(((currentStreak - prevBase) / span) * 100)));

  return {
    currentTier,
    tierLabel,
    nextMilestone,
    progressPct,
    achievedMilestones,
  };
}

export type MarketAssetCategory = 'SYNTHETIC' | 'FOREX' | 'COMMODITIES' | 'CRYPTO' | 'INDICES';

export interface TraderSubscription {
  id: string;
  subscriberUid: string;
  targetUid: string;
  targetName: string;
  targetType: 'AI_BOT' | 'HUMAN';
  notifyAll: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface TraderProfileSignalItem {
  id: string;
  source: 'AI_BOT' | 'PUBLIC_CHAT' | 'COMMUNITY';
  traderUid?: string;
  traderName?: string;
  traderType?: 'AI_BOT' | 'HUMAN';
  symbol: string;
  displayName?: string;
  assetCategory: MarketAssetCategory;
  action: 'BUY' | 'SELL' | 'CHAT';
  entryPrice: number | null;
  targetPrice: number | null;
  stopLoss: number | null;
  winRate: number;
  status: 'ACTIVE' | 'TARGET_HIT' | 'STOP_HIT' | 'PUBLISHED';
  pnlPct?: number | null;
  content: string;
  pastReasoning?: string;
  presentContext?: string;
  futureOutlook?: string;
  createdAt: number;
}

export interface TraderAssetPerformanceRow {
  symbol: string;
  assetCategory: MarketAssetCategory;
  signalsCount: number;
  winsCount: number;
  lossesCount: number;
  winRatePct: number;
  avgRMultiple: string;
  netMarginPct: number;
  netPnlUsd?: number;
}

export interface TraderFullProfile {
  uid: string;
  name: string;
  type: 'AI_BOT' | 'HUMAN';
  badge: string;
  avatar: string;
  strategySummary: string;
  winRate: number;
  wins: number;
  losses: number;
  totalTrades: number;
  profitFactor: number;
  currentWinStreak: number;
  bestWinStreak: number;
  turnoverUsd: number;
  netMarginPct: number;
  netProfitUsd: number;
  followersCount: number;
  categoriesCovered: MarketAssetCategory[];
  assetBreakdown: TraderAssetPerformanceRow[];
  pastSignals: TraderProfileSignalItem[];
  isSubscribed?: boolean;
  notifyAll?: boolean;
}

export interface TraderSearchHit {
  uid: string;
  name: string;
  type: 'AI_BOT' | 'HUMAN';
  badge: string;
  avatar: string;
  winRate: number;
  currentWinStreak: number;
  totalTrades: number;
  netMarginPct: number;
  followersCount: number;
  categoriesCovered: MarketAssetCategory[];
  latestSymbol?: string;
}

export interface JournalAssetSummary {
  symbol: string;
  assetCategory: MarketAssetCategory;
  forecastsTotal: number;
  forecastsEvaluated: number;
  forecastsCorrect: number;
  forecastsRatePct: number | null;
  tradesCount: number;
  tradesWins: number;
  netPnlUsd: number;
  signalsCount: number;
  lastActivityAt: number;
}


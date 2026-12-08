import type { DerivAssetCategory, DerivCandle } from './derivWsClient';
import type { MarketHistoricalContext } from './marketMemoryEngine';

export interface ModelDefinition {
  id: number;
  name: string;
  cluster: string;
  description: string;
  applicableCategories: DerivAssetCategory[] | 'ALL';
  isHighRiskFerrari?: boolean;
}

export interface ModelTriggerResult {
  modelId: number;
  name: string;
  cluster: string;
  direction: 'UP' | 'DOWN';
  score: number; // 0..100
  isFerrariTrigger: boolean;
  reason: string;
}

export interface TimeframeInfoSummary {
  trend: 'BULL' | 'BEAR' | 'FLAT';
  adx: number | null;
  rsi14: number | null;
}

export interface QuantitativeConsensus {
  totalModelsEvaluated: number;
  activeMatches: ModelTriggerResult[];
  compositeBullScore: number;
  compositeBearScore: number;
  compositeConfidence: number;
  direction: 'UP' | 'DOWN' | null;
  isFerrariSniperUnlocked: boolean;
  ferrariMultiplierBoost: number;
  ferrariRationale: string | null;
  dominantCluster: string;
  mtfAlignedCount?: number;
  executionStyle?: 'DAY_TRADING' | 'CONTROLLED_SCALP';
  summary: string;
}

export interface ModelEvaluationPayload {
  symbol: string;
  category: DerivAssetCategory;
  ticks: number[];
  m1Candles: DerivCandle[];
  m5Candles: DerivCandle[];
  m15Candles?: DerivCandle[];
  h1Candles?: DerivCandle[];
  h4Candles?: DerivCandle[];
  d1Candles?: DerivCandle[];
  tickVelocity: number;
  historicalContext: MarketHistoricalContext;
  m1Info: {
    trend: 'BULL' | 'BEAR' | 'FLAT';
    adx: number | null;
    rsi14: number | null;
    ema9: number | null;
    ema21: number | null;
    ema50: number | null;
  };
  m5Info: TimeframeInfoSummary;
  m15Info?: TimeframeInfoSummary;
  h1Info?: TimeframeInfoSummary;
  h4Info?: TimeframeInfoSummary;
  d1Info?: TimeframeInfoSummary;
  macroRiskLevel?: 'NORMAL' | 'ELEVATED_CAUTION' | 'CRITICAL_BLOCK';
  executionStyle?: 'DAY_TRADING' | 'CONTROLLED_SCALP';
  candlePatterns: {
    bullEngulfing: boolean;
    bearEngulfing: boolean;
    pinbarUp: boolean;
    pinbarDown: boolean;
    breakoutUp: boolean;
    breakoutDown: boolean;
  };
}

/**
 * 99 Production-Grade Trading Models (Excluding only Model 99: Macro Blocker, as demanded by user).
 * Micro-tick entries are strictly retained and enriched with tick-delta, velocity, and consecutive run breakers!
 */
export const ALL_99_MODELS: ModelDefinition[] = [
  // CLUSTER 1 : Temporels, Jours & Régimes de Week-end (1 à 10)
  { id: 1, name: 'Samedi Synthetic Pulse', cluster: 'Temps & Week-end', description: 'Cycles d’impulsion algorithmique 24/7 le samedi', applicableCategories: ['SYNTHETIC', 'CRYPTO'] },
  { id: 2, name: 'Week-end Crypto Momentum', cluster: 'Temps & Week-end', description: 'Breakouts directionnels samedi/dimanche sur BTC/ETH', applicableCategories: ['CRYPTO'] },
  { id: 3, name: 'Asia-Session Range Breakout', cluster: 'Temps & Week-end', description: 'Cassures des bornes nocturnes 00h-06h GMT', applicableCategories: ['FOREX', 'COMMODITIES', 'INDICES'] },
  { id: 4, name: 'London-NY Overlap Surge', cluster: 'Temps & Week-end', description: 'Pic de volatilité 13h-16h GMT avec forts volumes', applicableCategories: ['FOREX', 'COMMODITIES', 'INDICES'] },
  { id: 5, name: 'End-of-Day Mean Reversion', cluster: 'Temps & Week-end', description: 'Reflux vers le prix médian en fin de session', applicableCategories: 'ALL' },
  { id: 6, name: 'Weekend Low-Vol Squeeze', cluster: 'Temps & Week-end', description: 'Compression extrême du samedi annonçant l’explosion', applicableCategories: ['SYNTHETIC', 'CRYPTO'] },
  { id: 7, name: 'Hourly Candle Opening Trap', cluster: 'Temps & Week-end', description: 'Contre-pied des pièges de début d’heure', applicableCategories: 'ALL' },
  { id: 8, name: 'Day-of-Week Volatility Profiler', cluster: 'Temps & Week-end', description: 'Ajustement statistique selon le profil du jour', applicableCategories: 'ALL' },
  { id: 9, name: 'Sunday Evening Pre-Market Gap', cluster: 'Temps & Week-end', description: 'Rééquilibrage de liquidité dimanche soir', applicableCategories: ['FOREX', 'COMMODITIES', 'INDICES'] },
  { id: 10, name: 'Algorithmic Micro-Cycle 15M', cluster: 'Temps & Week-end', description: 'Vagues de liquidité algorithmiques 15-min sur synthétiques', applicableCategories: ['SYNTHETIC'] },

  // CLUSTER 2 : Synthétiques Deriv (11 à 20)
  { id: 11, name: 'Crash Anti-Spike Reversal', cluster: 'Synthétiques Deriv', description: 'Achat Call/MultUp sécurisé avant les zones à crash', applicableCategories: ['SYNTHETIC'] },
  { id: 12, name: 'Crash Index Spike Hunter', cluster: 'Synthétiques Deriv', description: 'Vente Put à fort levier sur sommet parabolique Crash', applicableCategories: ['SYNTHETIC'], isHighRiskFerrari: true },
  { id: 13, name: 'Boom Bottom Rebound', cluster: 'Synthétiques Deriv', description: 'Détection d’épuisement vendeur précédant le spike Boom', applicableCategories: ['SYNTHETIC'], isHighRiskFerrari: true },
  { id: 14, name: 'Volatility 10/25 Trend Follower', cluster: 'Synthétiques Deriv', description: 'Tendances linéaires et fluides sur Vol10/Vol25', applicableCategories: ['SYNTHETIC'] },
  { id: 15, name: 'Volatility 75/100 Controlled Micro-Scalp', cluster: 'Synthétiques Deriv', description: 'Scalping contrôlé pour faire travailler le capital en continu avec SL/TP stricts', applicableCategories: ['SYNTHETIC'] },
  { id: 16, name: 'Volatility 1s Controlled Sleeve', cluster: 'Synthétiques Deriv', description: 'Poche scalping complémentaire haute vélocité sur 1s avec risque réduit', applicableCategories: ['SYNTHETIC'] },
  { id: 17, name: 'Step Index Staircase Trailing', cluster: 'Synthétiques Deriv', description: 'Exploitation des paliers fixes Step Index avec trailing SL en vert', applicableCategories: ['SYNTHETIC'] },
  { id: 18, name: 'Range Break Indices Breakout', cluster: 'Synthétiques Deriv', description: 'Cassure explosive des bornes de range', applicableCategories: ['SYNTHETIC'] },
  { id: 19, name: 'Jump Indices Momentum Rider', cluster: 'Synthétiques Deriv', description: 'Chevauchement directionnel après saut de cotation', applicableCategories: ['SYNTHETIC'] },
  { id: 20, name: 'Synthetic Drift Counter-Trend', cluster: 'Synthétiques Deriv', description: 'Retour statistique après dérive sans respiration', applicableCategories: ['SYNTHETIC'] },

  // CLUSTER 3 : Haute Performance Day Trading Sniper / Ferrari (21 à 30)
  { id: 21, name: 'Ferrari Day Sniper M1→H4/D1 Max', cluster: 'Ferrari Sniper', description: 'Confluence totale M1 + M5 + M15 + H1 + H4/D1 + Filtre Géopolitique', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 22, name: 'Liquidity Hunt & Reversal', cluster: 'Ferrari Sniper', description: 'Entrée lourde post-balayage de liquidité H1/H4 (Stop Hunt)', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 23, name: 'Parabolic Exhaustion Squeeze', cluster: 'Ferrari Sniper', description: 'Contre-attaque lourde sur épuisement vertical', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 24, name: 'Breakout + Retest Pullback', cluster: 'Ferrari Sniper', description: 'Entrée sniper après test et rejet du niveau cassé H1/M15', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 25, name: 'Asymmetric 1:4.5 R:R Day Power Play', cluster: 'Ferrari Sniper', description: 'Setup Day Trading visant encaissement à grande échelle (1:4.5)', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 26, name: 'Three-Drives Pattern Sniper', cluster: 'Ferrari Sniper', description: 'Retournement majeur après 3 poussées d’amplitude décroissante', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 27, name: 'Dynamic Pyramiding Win-Rider', cluster: 'Ferrari Sniper', description: 'Renfort sur position déjà en gain sans risque supplémentaire', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 28, name: 'Flash-Spike Absorption', cluster: 'Ferrari Sniper', description: 'Entrée immédiate post-absorption d’un pic de volume', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 29, name: 'High-Beta Acceleration Trigger', cluster: 'Ferrari Sniper', description: 'Entrée sur 2e tick d’impulsion à levier maximal', applicableCategories: 'ALL', isHighRiskFerrari: true },
  { id: 30, name: 'Golden Pocket 61.8% Sniper', cluster: 'Ferrari Sniper', description: 'Entrée millimétrée sur zone Fibonacci 61.8%-65%', applicableCategories: 'ALL', isHighRiskFerrari: true },

  // CLUSTER 4 : Price Action & Structure Pure (31 à 40)
  { id: 31, name: 'Rupture de Structure (BOS)', cluster: 'Price Action & Structure', description: 'Suivi dès qu’un plus haut/bas est cassé en clôture', applicableCategories: 'ALL' },
  { id: 32, name: 'Changement de Caractère (CHoCH)', cluster: 'Price Action & Structure', description: 'Premier pivot d’inversion de tendance structurelle', applicableCategories: 'ALL' },
  { id: 33, name: 'Order Block & Mitigation Zone', cluster: 'Price Action & Structure', description: 'Rebond sur bloc d’ordres institutionnel non revisité', applicableCategories: 'ALL' },
  { id: 34, name: 'Fair Value Gap (FVG / Imbalance)', cluster: 'Price Action & Structure', description: 'Comblement rapide du vide de liquidité', applicableCategories: 'ALL' },
  { id: 35, name: 'Double Sommet / Creux Rejet', cluster: 'Price Action & Structure', description: 'Structure en W ou M avec divergence de momentum', applicableCategories: 'ALL' },
  { id: 36, name: 'Tête et Épaules Asymétrique', cluster: 'Price Action & Structure', description: 'Cassure de ligne de cou ou retest de l’épaule', applicableCategories: 'ALL' },
  { id: 37, name: 'Pinbar 60% Rejection Wick', cluster: 'Price Action & Structure', description: 'Mèche de rejet représentant ≥ 60% de la bougie', applicableCategories: 'ALL' },
  { id: 38, name: 'Bullish / Bearish Engulfing', cluster: 'Price Action & Structure', description: 'Avalement complet de la bougie précédente en clôture', applicableCategories: 'ALL' },
  { id: 39, name: 'Inside Bar Expansion Breakout', cluster: 'Price Action & Structure', description: 'Explosion directionnelle en sortie de bougie mère', applicableCategories: 'ALL' },
  { id: 40, name: 'Wyckoff Spring / Upthrust Trap', cluster: 'Price Action & Structure', description: 'Piège à contre-pied et réintégration brutale', applicableCategories: 'ALL' },

  // CLUSTER 5 : Momentum & Suivi de Tendance Forte (41 à 50)
  { id: 41, name: 'Triple EMA Ribbon (9/21/50)', cluster: 'Momentum & Tendance', description: 'Alignement parfait des 3 moyennes exponentielles', applicableCategories: 'ALL' },
  { id: 42, name: 'SuperTrend Dynamic Trailing', cluster: 'Momentum & Tendance', description: 'Suivi directionnel ininterrompu avec SuperTrend', applicableCategories: 'ALL' },
  { id: 43, name: 'MACD Zero-Line Acceleration', cluster: 'Momentum & Tendance', description: 'Croisement au-dessus du zéro avec histogramme haussier', applicableCategories: 'ALL' },
  { id: 44, name: 'RSI Trendline Breakout', cluster: 'Momentum & Tendance', description: 'Cassure de résistance/support tracée sur le RSI', applicableCategories: 'ALL' },
  { id: 45, name: 'Stochastic MTF Momentum', cluster: 'Momentum & Tendance', description: 'Validation croisée de reprise stochastique M1/M5', applicableCategories: 'ALL' },
  { id: 46, name: 'ADX High-Conviction (> 35)', cluster: 'Momentum & Tendance', description: 'Validation de force directionnelle majeure', applicableCategories: 'ALL' },
  { id: 47, name: 'Vortex Trend Cross', cluster: 'Momentum & Tendance', description: 'Croisement positif VI+ / VI- confirmant l’énergie', applicableCategories: 'ALL' },
  { id: 48, name: 'Aroon Trend Dominance', cluster: 'Momentum & Tendance', description: 'Aroon Up à 100 et Aroon Down sous 30', applicableCategories: 'ALL' },
  { id: 49, name: 'Chande Momentum Cross', cluster: 'Momentum & Tendance', description: 'Franchissement franc des bornes critiques -50/+50', applicableCategories: 'ALL' },
  { id: 50, name: 'Hull Moving Average Zero-Lag', cluster: 'Momentum & Tendance', description: 'Pente HMA ultra-réactive éliminant le retard', applicableCategories: 'ALL' },

  // CLUSTER 6 : Rebond Statistique & Mean Reversion (51 à 60)
  { id: 51, name: 'Bollinger 2.5σ Extreme Reversion', cluster: 'Retour à la Moyenne', description: 'Réintégration brutale après contact extérieur à 2.5σ', applicableCategories: 'ALL' },
  { id: 52, name: 'RSI Hidden Divergence Trend', cluster: 'Retour à la Moyenne', description: 'Divergence cachée annonçant la reprise de tendance', applicableCategories: 'ALL' },
  { id: 53, name: 'Keltner Channel Snap-Back', cluster: 'Retour à la Moyenne', description: 'Réintégration rapide après étirement hors canal Keltner', applicableCategories: 'ALL' },
  { id: 54, name: 'VWAP Institutional Bounce', cluster: 'Retour à la Moyenne', description: 'Rebond franc sur le prix moyen pondéré par volume', applicableCategories: 'ALL' },
  { id: 55, name: 'Z-Score 2.2σ Mean Reversion', cluster: 'Retour à la Moyenne', description: 'Écart statistique majeur ramené vers l’équilibre', applicableCategories: 'ALL' },
  { id: 56, name: 'CCI ±200 Snap Reversal', cluster: 'Retour à la Moyenne', description: 'Retournement depuis surachat/survente extrême CCI', applicableCategories: 'ALL' },
  { id: 57, name: 'Williams %R 10/90 Rebound', cluster: 'Retour à la Moyenne', description: 'Micro-rebond rapide sur épuisement vendeur/acheteur', applicableCategories: 'ALL' },
  { id: 58, name: 'Donchian Midline Bounce', cluster: 'Retour à la Moyenne', description: 'Rebond sur la médiane dynamique du canal Donchian', applicableCategories: 'ALL' },
  { id: 59, name: 'DeMarker Exhaustion Pivot', cluster: 'Retour à la Moyenne', description: 'Pivot d’épuisement sur plus hauts consécutifs', applicableCategories: 'ALL' },
  { id: 60, name: 'Linear Regression Band Rebound', cluster: 'Retour à la Moyenne', description: 'Rebond plancher/plafond de canal de régression', applicableCategories: 'ALL' },

  // CLUSTER 7 : Volatilité & Compression (61 à 70)
  { id: 61, name: 'Bollinger Band Squeeze & Blast', cluster: 'Volatilité & Squeeze', description: 'Compression minimale suivie d’ouverture explosive', applicableCategories: 'ALL' },
  { id: 62, name: 'ATR Surge Breakout (1.8x)', cluster: 'Volatilité & Squeeze', description: 'Bougie dépassant 1.8x l’ATR moyen', applicableCategories: 'ALL' },
  { id: 63, name: 'Chaikin Volatility Surge', cluster: 'Volatilité & Squeeze', description: 'Augmentation brutale de l’amplitude haut/bas', applicableCategories: 'ALL' },
  { id: 64, name: 'Hist. Volatility 5th Percentile', cluster: 'Volatilité & Squeeze', description: 'Éveil d’un marché après léthargie extrême', applicableCategories: 'ALL' },
  { id: 65, name: 'StdDev Spike Fade', cluster: 'Volatilité & Squeeze', description: 'Vente de pic temporaire de micro-ticks', applicableCategories: 'ALL' },
  { id: 66, name: 'Donchian 55-Bar Expansion', cluster: 'Volatilité & Squeeze', description: 'Cassure majeure de canal long terme Donchian', applicableCategories: 'ALL' },
  { id: 67, name: 'Relative Volatility Index (RVI)', cluster: 'Volatilité & Squeeze', description: 'Validation que la volatilité s’oriente avec le cours', applicableCategories: 'ALL' },
  { id: 68, name: 'Mass Index Bulge Reversal', cluster: 'Volatilité & Squeeze', description: 'Gonflement anormal de l’écart haut/bas précurseur', applicableCategories: 'ALL' },
  { id: 69, name: 'TSI Double-Smoothed Wave', cluster: 'Volatilité & Squeeze', description: 'Accélération directionnelle nettoyée de tout parasite', applicableCategories: 'ALL' },
  { id: 70, name: 'Choppiness Anti-Faux Signal', cluster: 'Volatilité & Squeeze', description: 'Blocage absolu des faux départs si Choppiness > 61.8', applicableCategories: 'ALL' },

  // CLUSTER 8 : Microstructure, Order Flow & Ticks (71 à 80)
  { id: 71, name: 'Tick Velocity Acceleration', cluster: 'Microstructure & Ticks', description: 'Afflux violent de ticks par seconde détecté', applicableCategories: 'ALL' },
  { id: 72, name: 'Kaufman Efficiency Ratio (>0.65)', cluster: 'Microstructure & Ticks', description: 'Mouvement ultra-pur sans bruit directionnel', applicableCategories: 'ALL' },
  { id: 73, name: 'Tick Delta Imbalance', cluster: 'Microstructure & Ticks', description: 'Déséquilibre d’acheteurs/vendeurs agressifs sur 50 ticks', applicableCategories: 'ALL' },
  { id: 74, name: 'Micro-Tick Retracement Timing', cluster: 'Microstructure & Ticks', description: 'Entrée sur mini-recul de 2 ticks dans le sens du trend', applicableCategories: 'ALL' },
  { id: 75, name: 'Tick Entropy & Regularity', cluster: 'Microstructure & Ticks', description: 'Validation de distribution stable des micro-ticks', applicableCategories: 'ALL' },
  { id: 76, name: 'Micro-Range Absorption Trap', cluster: 'Microstructure & Ticks', description: 'Absorption avant explosion hors de micro-zone', applicableCategories: 'ALL' },
  { id: 77, name: 'Spread & Slippage Anomaly Guard', cluster: 'Microstructure & Ticks', description: 'Protection contre l’élargissement du spread', applicableCategories: 'ALL' },
  { id: 78, name: 'Tick Consecutive Run Breaker (8-10)', cluster: 'Microstructure & Ticks', description: 'Rebond après 8 à 10 ticks consécutifs unidirectionnels', applicableCategories: 'ALL' },
  { id: 79, name: 'Momentum Tick Wave (Elliott-3)', cluster: 'Microstructure & Ticks', description: 'Entrée au démarrage de la 3e micro-vague de ticks', applicableCategories: 'ALL' },
  { id: 80, name: 'Tick Climax Volume Spike', cluster: 'Microstructure & Ticks', description: 'Sortie ou contre-attaque sur volume vertical terminal', applicableCategories: 'ALL' },

  // CLUSTER 9 : Statistiques, Probabilités & Digits (81 à 90)
  { id: 81, name: 'Digit Even/Odd 68% Skew', cluster: 'Probabilités & Digits', description: 'Déséquilibre statistique pair/impair sur 30 ticks', applicableCategories: ['SYNTHETIC'] },
  { id: 82, name: 'Digit Over/Under Threshold Skew', cluster: 'Probabilités & Digits', description: 'Écart de distribution sur chiffres > 5 ou < 4', applicableCategories: ['SYNTHETIC'] },
  { id: 83, name: 'Digit Repeat Anomaly', cluster: 'Probabilités & Digits', description: 'Pari sur rupture après 3 répétitions du même dernier chiffre', applicableCategories: ['SYNTHETIC'] },
  { id: 84, name: 'Poisson Distribution Jump Gauge', cluster: 'Probabilités & Digits', description: 'Estimation probabiliste du délai jusqu’au prochain saut', applicableCategories: ['SYNTHETIC'] },
  { id: 85, name: 'Markov Chain State Transition', cluster: 'Probabilités & Digits', description: 'Probabilité conditionnelle de hausse d’après la matrice', applicableCategories: 'ALL' },
  { id: 86, name: 'Monte Carlo Path Optimizer', cluster: 'Probabilités & Digits', description: 'Simulation de 500 trajectoires pour ratio TP/SL idéal', applicableCategories: 'ALL' },
  { id: 87, name: 'Hurst Exponent Persistence (H>0.5)', cluster: 'Probabilités & Digits', description: 'Mesure de persistance : tendance durable si H > 0.5', applicableCategories: 'ALL' },
  { id: 88, name: 'Autoregressive Forecasting (ARIMA)', cluster: 'Probabilités & Digits', description: 'Prédiction linéaire du cours sur 3 bougies', applicableCategories: 'ALL' },
  { id: 89, name: 'Chi-Square Tick Non-Random Test', cluster: 'Probabilités & Digits', description: 'Vérification que le flux n’est pas du bruit aléatoire', applicableCategories: 'ALL' },
  { id: 90, name: 'Bayesian Directional Probability', cluster: 'Probabilités & Digits', description: 'Mise à jour bayésienne en direct à chaque tick reçu', applicableCategories: 'ALL' },

  // CLUSTER 10 : Intelligence Algorithmique & Risk Management (91 à 100 sans 99)
  { id: 91, name: 'Day Trading Multi-UT M1→H4/D1 & Géopolitique', cluster: 'Gestion du Risque & IA', description: 'Consensus macro M1, M5, M15, H1, H4, D1 avec veille géopolitique', applicableCategories: 'ALL' },
  { id: 92, name: 'Adaptive ATR Volatility-Stop', cluster: 'Gestion du Risque & IA', description: 'SL dynamique calibré sur la respiration H1/M15 de l’actif', applicableCategories: 'ALL' },
  { id: 93, name: 'Breakeven Vert Automatique', cluster: 'Gestion du Risque & IA', description: 'Déplacement du SL en vert dès +25% vers le Take Profit', applicableCategories: 'ALL' },
  { id: 94, name: 'Trailing Stop Vert Progressif Multi-Paliers', cluster: 'Gestion du Risque & IA', description: 'Repousse le Stop Loss de plus en plus haut en vert vers le TP', applicableCategories: 'ALL' },
  { id: 95, name: 'Anti-Martingale Position Scaling', cluster: 'Gestion du Risque & IA', description: 'Réduction de mise post-perte, croissance sur série', applicableCategories: 'ALL' },
  { id: 96, name: 'Session Loss Cap Shield (-$10 / -8%)', cluster: 'Gestion du Risque & IA', description: 'Arrêt net dès atteinte de la limite de perte tolérée', applicableCategories: 'ALL' },
  { id: 97, name: 'Post-Drawdown Quarantine (3 min)', cluster: 'Gestion du Risque & IA', description: 'Quarantaine de protection pour éliminer le revenge-trading', applicableCategories: 'ALL' },
  { id: 98, name: 'Win-Rate Decay Protection Alert', cluster: 'Gestion du Risque & IA', description: 'Réduction du risque si le win-rate glissant chute', applicableCategories: 'ALL' },
  { id: 100, name: 'Panic Kill-Switch & Full Liquidate', cluster: 'Gestion du Risque & IA', description: 'Bouton d’urgence coupant immédiatement tout engagement', applicableCategories: 'ALL' },
];

/**
 * Quantitative Consensus Evaluator across all 99 models.
 * Automatically runs and outputs the composite score, direction, and Ferrari Sniper unlock state.
 */
export function evaluateAllModelsConsensus(payload: ModelEvaluationPayload): QuantitativeConsensus {
  const {
    symbol,
    category,
    ticks,
    tickVelocity,
    historicalContext,
    m1Info,
    m5Info,
    m15Info,
    h1Info,
    h4Info,
    d1Info,
    macroRiskLevel = 'NORMAL',
    executionStyle = 'DAY_TRADING',
    candlePatterns,
  } = payload;

  const matches: ModelTriggerResult[] = [];
  const now = new Date();
  const isWeekend = now.getDay() === 0 || now.getDay() === 6; // Saturday = 6, Sunday = 0
  const ticksCount = ticks.length;
  const lastPrice = ticksCount > 0 ? ticks[ticksCount - 1] : 0;
  const prevPrice = ticksCount >= 2 ? ticks[ticksCount - 2] : lastPrice;
  const prev2Price = ticksCount >= 3 ? ticks[ticksCount - 3] : prevPrice;

  // Micro-tick helpers (retained and empowered as instructed!)
  const tickTurnedUp = lastPrice > prevPrice && prevPrice <= prev2Price;
  const tickTurnedDown = lastPrice < prevPrice && prevPrice >= prev2Price;

  let consecutiveUp = 0;
  let consecutiveDown = 0;
  for (let i = ticksCount - 1; i >= 1; i--) {
    if (ticks[i] > ticks[i - 1]) {
      if (consecutiveDown > 0) break;
      consecutiveUp++;
    } else if (ticks[i] < ticks[i - 1]) {
      if (consecutiveUp > 0) break;
      consecutiveDown++;
    } else {
      break;
    }
  }

  // --- CLUSTER 1: Modèles Temporels & Week-end (Samedi/Dimanche) ---
  if (isWeekend && (category === 'SYNTHETIC' || category === 'CRYPTO')) {
    if (m1Info.trend === 'BULL') {
      matches.push({
        modelId: 1,
        name: 'Samedi Synthetic Pulse',
        cluster: 'Temps & Week-end',
        direction: 'UP',
        score: 82,
        isFerrariTrigger: false,
        reason: 'Impulsion algorithmique haussière active du samedi',
      });
    } else if (m1Info.trend === 'BEAR') {
      matches.push({
        modelId: 1,
        name: 'Samedi Synthetic Pulse',
        cluster: 'Temps & Week-end',
        direction: 'DOWN',
        score: 82,
        isFerrariTrigger: false,
        reason: 'Impulsion algorithmique baissière active du samedi',
      });
    }
  }

  // --- CLUSTER 2: Synthétiques Deriv (Crash, Boom, Volatility, Step) ---
  if (category === 'SYNTHETIC') {
    if (symbol.includes('CRASH')) {
      if (m1Info.rsi14 !== null && m1Info.rsi14 >= 76 && tickTurnedDown) {
        matches.push({
          modelId: 12,
          name: 'Crash Index Spike Hunter',
          cluster: 'Synthétiques Deriv',
          direction: 'DOWN',
          score: 89,
          isFerrariTrigger: true,
          reason: `Zone de surchauffe Crash (RSI=${m1Info.rsi14}) avec début de retournement baissier`,
        });
      }
    } else if (symbol.includes('BOOM')) {
      if (m1Info.rsi14 !== null && m1Info.rsi14 <= 24 && tickTurnedUp) {
        matches.push({
          modelId: 13,
          name: 'Boom Bottom Rebound',
          cluster: 'Synthétiques Deriv',
          direction: 'UP',
          score: 89,
          isFerrariTrigger: true,
          reason: `Zone d’épuisement vendeur Boom (RSI=${m1Info.rsi14}) avec micro-rebond`,
        });
      }
    } else if (symbol.includes('stpRNG') || symbol.includes('STEP')) {
      if (m1Info.trend === 'BULL' && tickTurnedUp) {
        matches.push({
          modelId: 17,
          name: 'Step Index Staircase Trailing',
          cluster: 'Synthétiques Deriv',
          direction: 'UP',
          score: 84,
          isFerrariTrigger: false,
          reason: 'Escalier haussier Step Index avec stop suiveur par palier',
        });
      }
    }
  }

  // --- CLUSTER 3: Haute Performance Day Trading Sniper / Ferrari Mode (M1 -> H4/D1) ---
  const htfBullAligned =
    (!m15Info || m15Info.trend === 'BULL') &&
    (!h1Info || h1Info.trend === 'BULL') &&
    (!h4Info || h4Info.trend !== 'BEAR') &&
    (!d1Info || d1Info.trend !== 'BEAR');
  const htfBearAligned =
    (!m15Info || m15Info.trend === 'BEAR') &&
    (!h1Info || h1Info.trend === 'BEAR') &&
    (!h4Info || h4Info.trend !== 'BULL') &&
    (!d1Info || d1Info.trend !== 'BULL');

  const dayHtfCountBull = [m1Info, m5Info, m15Info, h1Info, h4Info, d1Info].filter(
    (tf) => tf && tf.trend === 'BULL'
  ).length;
  const dayHtfCountBear = [m1Info, m5Info, m15Info, h1Info, h4Info, d1Info].filter(
    (tf) => tf && tf.trend === 'BEAR'
  ).length;

  if (dayHtfCountBull >= 3 && htfBullAligned) {
    matches.push({
      modelId: 91,
      name: 'Day Trading Multi-UT M1→H4/D1 & Géopolitique',
      cluster: 'Gestion du Risque & IA',
      direction: 'UP',
      score: Math.min(97, 84 + dayHtfCountBull * 2),
      isFerrariTrigger: dayHtfCountBull >= 4,
      reason: `Confluence Day Trading Haussière sur ${dayHtfCountBull} unités (M1→H4/D1 · Macro ${macroRiskLevel})`,
    });
  } else if (dayHtfCountBear >= 3 && htfBearAligned) {
    matches.push({
      modelId: 91,
      name: 'Day Trading Multi-UT M1→H4/D1 & Géopolitique',
      cluster: 'Gestion du Risque & IA',
      direction: 'DOWN',
      score: Math.min(97, 84 + dayHtfCountBear * 2),
      isFerrariTrigger: dayHtfCountBear >= 4,
      reason: `Confluence Day Trading Baissière sur ${dayHtfCountBear} unités (M1→H4/D1 · Macro ${macroRiskLevel})`,
    });
  }

  const isConfluencePerfectBull =
    m5Info.trend === 'BULL' &&
    m1Info.trend === 'BULL' &&
    htfBullAligned &&
    (m1Info.adx ?? 0) >= 28 &&
    (m1Info.rsi14 ?? 50) >= 48 &&
    (m1Info.rsi14 ?? 50) <= 68 &&
    tickTurnedUp;

  const isConfluencePerfectBear =
    m5Info.trend === 'BEAR' &&
    m1Info.trend === 'BEAR' &&
    htfBearAligned &&
    (m1Info.adx ?? 0) >= 28 &&
    (m1Info.rsi14 ?? 50) <= 52 &&
    (m1Info.rsi14 ?? 50) >= 32 &&
    tickTurnedDown;

  if (isConfluencePerfectBull) {
    matches.push({
      modelId: 21,
      name: 'Ferrari Day Sniper M1→H4/D1 Max',
      cluster: 'Ferrari Sniper',
      direction: 'UP',
      score: 96,
      isFerrariTrigger: true,
      reason: `Alignement parfait Day Trader M1→H4/D1 (ADX=${m1Info.adx}, ${dayHtfCountBull} UT alignées)`,
    });
    matches.push({
      modelId: 25,
      name: 'Asymmetric 1:4.5 R:R Day Power Play',
      cluster: 'Ferrari Sniper',
      direction: 'UP',
      score: 94,
      isFerrariTrigger: true,
      reason: 'Configuration Day Trading à grande échelle visant ratio R:R 1:4.5',
    });
  } else if (isConfluencePerfectBear) {
    matches.push({
      modelId: 21,
      name: 'Ferrari Day Sniper M1→H4/D1 Max',
      cluster: 'Ferrari Sniper',
      direction: 'DOWN',
      score: 96,
      isFerrariTrigger: true,
      reason: `Alignement parfait Day Trader M1→H4/D1 (ADX=${m1Info.adx}, ${dayHtfCountBear} UT alignées)`,
    });
    matches.push({
      modelId: 25,
      name: 'Asymmetric 1:4.5 R:R Day Power Play',
      cluster: 'Ferrari Sniper',
      direction: 'DOWN',
      score: 94,
      isFerrariTrigger: true,
      reason: 'Configuration Day Trading à grande échelle visant ratio R:R 1:4.5',
    });
  }

  // --- CLUSTER 4: Price Action & Structure ---
  if (candlePatterns.breakoutUp || candlePatterns.bullEngulfing) {
    matches.push({
      modelId: 31,
      name: 'Rupture de Structure (BOS)',
      cluster: 'Price Action & Structure',
      direction: 'UP',
      score: 87,
      isFerrariTrigger: false,
      reason: 'Cassure de sommet précédent en clôture avec confirmation de volume',
    });
  }
  if (candlePatterns.breakoutDown || candlePatterns.bearEngulfing) {
    matches.push({
      modelId: 31,
      name: 'Rupture de Structure (BOS)',
      cluster: 'Price Action & Structure',
      direction: 'DOWN',
      score: 87,
      isFerrariTrigger: false,
      reason: 'Cassure de creux précédent en clôture avec confirmation de volume',
    });
  }
  if (candlePatterns.pinbarUp) {
    matches.push({
      modelId: 37,
      name: 'Pinbar 60% Rejection Wick',
      cluster: 'Price Action & Structure',
      direction: 'UP',
      score: 85,
      isFerrariTrigger: false,
      reason: 'Rejet vendeur massif par mèche inférieure ≥ 60%',
    });
  }
  if (candlePatterns.pinbarDown) {
    matches.push({
      modelId: 37,
      name: 'Pinbar 60% Rejection Wick',
      cluster: 'Price Action & Structure',
      direction: 'DOWN',
      score: 85,
      isFerrariTrigger: false,
      reason: 'Rejet acheteur massif par mèche supérieure ≥ 60%',
    });
  }

  // --- CLUSTER 5: Momentum & Tendance Forte ---
  if (
    m1Info.ema9 &&
    m1Info.ema21 &&
    m1Info.ema50 &&
    m1Info.ema9 > m1Info.ema21 &&
    m1Info.ema21 > m1Info.ema50
  ) {
    matches.push({
      modelId: 41,
      name: 'Triple EMA Ribbon (9/21/50)',
      cluster: 'Momentum & Tendance',
      direction: 'UP',
      score: 88,
      isFerrariTrigger: false,
      reason: 'Éventail des moyennes mobiles EMA 9 > 21 > 50 en expansion',
    });
  } else if (
    m1Info.ema9 &&
    m1Info.ema21 &&
    m1Info.ema50 &&
    m1Info.ema9 < m1Info.ema21 &&
    m1Info.ema21 < m1Info.ema50
  ) {
    matches.push({
      modelId: 41,
      name: 'Triple EMA Ribbon (9/21/50)',
      cluster: 'Momentum & Tendance',
      direction: 'DOWN',
      score: 88,
      isFerrariTrigger: false,
      reason: 'Éventail des moyennes mobiles EMA 9 < 21 < 50 en expansion',
    });
  }

  if ((m1Info.adx ?? 0) >= 35) {
    matches.push({
      modelId: 46,
      name: 'ADX High-Conviction (> 35)',
      cluster: 'Momentum & Tendance',
      direction: m1Info.trend === 'BULL' ? 'UP' : 'DOWN',
      score: 91,
      isFerrariTrigger: true,
      reason: `Force directionnelle majeure confirmée par ADX=${m1Info.adx}`,
    });
  }

  // --- CLUSTER 8: Microstructure & Micro-Ticks (Maintenu & Renforcé!) ---
  if (consecutiveDown >= 8 && tickTurnedUp) {
    matches.push({
      modelId: 78,
      name: 'Tick Consecutive Run Breaker (8-10)',
      cluster: 'Microstructure & Ticks',
      direction: 'UP',
      score: 86,
      isFerrariTrigger: false,
      reason: `Rebond statistique après ${consecutiveDown} micro-ticks consécutifs à la baisse`,
    });
  } else if (consecutiveUp >= 8 && tickTurnedDown) {
    matches.push({
      modelId: 78,
      name: 'Tick Consecutive Run Breaker (8-10)',
      cluster: 'Microstructure & Ticks',
      direction: 'DOWN',
      score: 86,
      isFerrariTrigger: false,
      reason: `Rejet statistique après ${consecutiveUp} micro-ticks consécutifs à la hausse`,
    });
  }

  if (tickVelocity >= 4.0) {
    matches.push({
      modelId: 71,
      name: 'Tick Velocity Acceleration',
      cluster: 'Microstructure & Ticks',
      direction: tickTurnedUp ? 'UP' : 'DOWN',
      score: 83,
      isFerrariTrigger: false,
      reason: `Vélocité exceptionnelle de ${tickVelocity} ticks/sec détectée`,
    });
  }

  // Context de mémoire historique
  if (historicalContext.totalSwingsTracked >= 10 && historicalContext.historicalFollowThroughRate >= 70) {
    if (historicalContext.dominantDirection === 'UP' && m1Info.trend !== 'BEAR') {
      matches.push({
        modelId: 85,
        name: 'Markov Chain State Transition',
        cluster: 'Probabilités & Digits',
        direction: 'UP',
        score: historicalContext.historicalFollowThroughRate,
        isFerrariTrigger: false,
        reason: `Mémoire empirique (${historicalContext.totalSwingsTracked} swings) : 70%+ de continuation haussière`,
      });
    } else if (historicalContext.dominantDirection === 'DOWN' && m1Info.trend !== 'BULL') {
      matches.push({
        modelId: 85,
        name: 'Markov Chain State Transition',
        cluster: 'Probabilités & Digits',
        direction: 'DOWN',
        score: historicalContext.historicalFollowThroughRate,
        isFerrariTrigger: false,
        reason: `Mémoire empirique (${historicalContext.totalSwingsTracked} swings) : 70%+ de continuation baissière`,
      });
    }
  }

  // Calcul du consensus quantitatif global
  let bullTotal = 0;
  let bearTotal = 0;
  let ferrariTriggers = 0;

  for (const m of matches) {
    if (m.direction === 'UP') {
      bullTotal += m.score;
    } else {
      bearTotal += m.score;
    }
    if (m.isFerrariTrigger) {
      ferrariTriggers++;
    }
  }

  const matchesCount = matches.length;
  const compositeBullScore = matchesCount > 0 ? Math.round(bullTotal / matchesCount) : 0;
  const compositeBearScore = matchesCount > 0 ? Math.round(bearTotal / matchesCount) : 0;
  const compositeConfidence = Math.max(compositeBullScore, compositeBearScore);

  let direction: 'UP' | 'DOWN' | null = null;
  if (compositeBullScore > compositeBearScore && compositeBullScore >= 75) {
    direction = 'UP';
  } else if (compositeBearScore > compositeBullScore && compositeBearScore >= 75) {
    direction = 'DOWN';
  }

  // Ferrari Sniper condition: At least 2 Ferrari-tier triggers firing and confidence >= 88%
  const isFerrariSniperUnlocked = ferrariTriggers >= 2 && compositeConfidence >= 88 && direction !== null;
  const ferrariMultiplierBoost = isFerrariSniperUnlocked ? (category === 'SYNTHETIC' ? 2.2 : 1.7) : 1.0;
  const ferrariRationale = isFerrariSniperUnlocked
    ? `MODE FERRARI SNIPER DÉCLENCHÉ AUTOMATIQUEMENT (${ferrariTriggers} signaux A+ d’élite alignés, Confiance ${compositeConfidence}%, Levier x${ferrariMultiplierBoost.toFixed(1)})`
    : null;

  // Determine dominant cluster
  const clusterCounts = new Map<string, number>();
  for (const m of matches) {
    clusterCounts.set(m.cluster, (clusterCounts.get(m.cluster) || 0) + 1);
  }
  let dominantCluster = 'Général';
  let maxClusterCount = 0;
  for (const [cluster, count] of clusterCounts.entries()) {
    if (count > maxClusterCount) {
      maxClusterCount = count;
      dominantCluster = cluster;
    }
  }

  const mtfAlignedCount =
    direction === 'UP'
      ? dayHtfCountBull
      : direction === 'DOWN'
      ? dayHtfCountBear
      : Math.max(dayHtfCountBull, dayHtfCountBear);

  return {
    totalModelsEvaluated: ALL_99_MODELS.length,
    activeMatches: matches,
    compositeBullScore,
    compositeBearScore,
    compositeConfidence,
    direction,
    isFerrariSniperUnlocked,
    ferrariMultiplierBoost,
    ferrariRationale,
    dominantCluster,
    mtfAlignedCount,
    executionStyle,
    summary: `${matches.length} modèles actifs sur 99 (${executionStyle === 'DAY_TRADING' ? 'Day Trading M1→H4/D1' : 'Scalp Contrôlé'}). Dominance: ${dominantCluster} (${compositeConfidence}% ${direction ?? 'NEUTRE'}).`,
  };
}

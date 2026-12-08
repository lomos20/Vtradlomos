/**
 * Lot Sizing & Dynamic ATR Risk Management Engine
 * Provides asset-specific lot/stake calibration and ATR-based SL/TP calculation.
 */

export interface AssetLotRule {
  symbol: string;
  category: 'FOREX' | 'COMMODITIES' | 'CRYPTO' | 'INDICES' | 'SYNTHETIC';
  defaultLotOrStake: number;
  minLot: number;
  maxLot: number;
  pipMultiplier: number;
  recommendedMultiplier: number;
  description: string;
}

export const ASSET_LOT_RULES: Record<string, AssetLotRule> = {
  EURUSD: { symbol: 'EURUSD', category: 'FOREX', defaultLotOrStake: 0.1, minLot: 0.01, maxLot: 10.0, pipMultiplier: 0.0001, recommendedMultiplier: 50, description: 'Forex majeur : Risque calibré à 1.5% avec effet de levier x50' },
  GBPUSD: { symbol: 'GBPUSD', category: 'FOREX', defaultLotOrStake: 0.1, minLot: 0.01, maxLot: 10.0, pipMultiplier: 0.0001, recommendedMultiplier: 50, description: 'Forex volatil : Lot standard 0.1 lot, levier x50' },
  USDJPY: { symbol: 'USDJPY', category: 'FOREX', defaultLotOrStake: 0.1, minLot: 0.01, maxLot: 10.0, pipMultiplier: 0.01, recommendedMultiplier: 50, description: 'Forex JPY : Pip à 0.01, levier x50' },
  XAUUSD: { symbol: 'XAUUSD', category: 'COMMODITIES', defaultLotOrStake: 0.05, minLot: 0.01, maxLot: 5.0, pipMultiplier: 0.1, recommendedMultiplier: 30, description: 'Or (Gold) : Volatilité élevée, lot adapté 0.05 lot, levier x30' },
  BTCUSD: { symbol: 'BTCUSD', category: 'CRYPTO', defaultLotOrStake: 0.01, minLot: 0.001, maxLot: 2.0, pipMultiplier: 1.0, recommendedMultiplier: 20, description: 'Bitcoin : Risque mesuré, lot 0.01, levier x20' },
  R_75: { symbol: 'R_75', category: 'SYNTHETIC', defaultLotOrStake: 1.0, minLot: 0.5, maxLot: 25.0, pipMultiplier: 1.0, recommendedMultiplier: 20, description: 'Volatility 75 Index : Mise synthétique standard $1.00, levier x20' },
  BOOM1000: { symbol: 'BOOM1000', category: 'SYNTHETIC', defaultLotOrStake: 0.5, minLot: 0.2, maxLot: 10.0, pipMultiplier: 1.0, recommendedMultiplier: 20, description: 'Boom 1000 : Protection contre les spikes haussiers, mise $0.50' },
  CRASH1000: { symbol: 'CRASH1000', category: 'SYNTHETIC', defaultLotOrStake: 0.5, minLot: 0.2, maxLot: 10.0, pipMultiplier: 1.0, recommendedMultiplier: 20, description: 'Crash 1000 : Protection contre les spikes baissiers, mise $0.50' },
};

export function getAssetLotRule(symbol: string): AssetLotRule {
  const upper = (symbol || '').toUpperCase();
  for (const key of Object.keys(ASSET_LOT_RULES)) {
    if (upper.includes(key)) {
      return ASSET_LOT_RULES[key];
    }
  }
  // Default fallback rule
  return {
    symbol,
    category: 'SYNTHETIC',
    defaultLotOrStake: 0.5,
    minLot: 0.01,
    maxLot: 10.0,
    pipMultiplier: 1.0,
    recommendedMultiplier: 30,
    description: 'Actif général : Lot calibré standard avec protection SL/TP',
  };
}

export interface ATRRiskCalculation {
  atrPips: number;
  stopLossDistance: number;
  takeProfitDistance: number;
  recommendedStopLossPrice: number;
  recommendedTakeProfitPrice: number;
  riskRewardRatio: string;
}

export function calculateAtrRiskLevels(
  currentPrice: number,
  direction: 'BUY' | 'SELL',
  symbol: string
): ATRRiskCalculation {
  const rule = getAssetLotRule(symbol);
  // ATR estimate based on asset type
  let atrPips = 25; // default pips / points
  if (rule.category === 'FOREX') atrPips = 18;
  else if (rule.category === 'COMMODITIES') atrPips = 35;
  else if (rule.category === 'CRYPTO') atrPips = 250;
  else if (rule.category === 'SYNTHETIC') atrPips = 45;

  const pointSize = rule.category === 'FOREX' ? 0.0001 : rule.symbol === 'USDJPY' ? 0.01 : 1.0;
  const slDistance = atrPips * 1.5 * pointSize;
  const tpDistance = atrPips * 3.0 * pointSize; // 1:2 Risk-Reward ratio minimum

  const slPrice = direction === 'BUY' ? currentPrice - slDistance : currentPrice + slDistance;
  const tpPrice = direction === 'BUY' ? currentPrice + tpDistance : currentPrice - tpDistance;

  return {
    atrPips,
    stopLossDistance: Number(slDistance.toFixed(4)),
    takeProfitDistance: Number(tpDistance.toFixed(4)),
    recommendedStopLossPrice: Number(slPrice.toFixed(4)),
    recommendedTakeProfitPrice: Number(tpPrice.toFixed(4)),
    riskRewardRatio: '1 : 2.0',
  };
}

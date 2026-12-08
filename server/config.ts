import {CoreAssetSymbol, InstrumentConfig, Timeframe, TimeframeSpec} from '../shared/types.ts';

export const APP_CONFIG = {
  port: Number(process.env.PORT) || 3000,
  derivWsUrl: process.env.DERIV_WS_URL || 'wss://ws.derivws.com/websockets/v3?app_id=1089',
  derivAppId: process.env.DERIV_APP_ID || '1089',
  mt5BridgeSecret: process.env.MT5_BRIDGE_SECRET || '',
  staleThresholdsSeconds: {
    M1: 180,
    M5: 600,
    M15: 1800,
    M45: 5400,
    H1: 7200,
    H4: 28800,
    D1: 172800,
    W1: 864000,
  } as Record<Timeframe, number>,
};

export const INSTRUMENTS: Record<CoreAssetSymbol, InstrumentConfig> = {
  XAUUSD: {
    symbol: 'XAUUSD',
    label: 'XAU/USD',
    description: 'Gold / US Dollar (Spot Live)',
    derivSymbol: 'frxXAUUSD',
    tradingViewSymbol: 'OANDA:XAUUSD',
    swissquotePair: 'XAU/USD',
    decimals: 2,
    pipSize: 0.1,
    category: 'METALS',
  },
  BTCUSD: {
    symbol: 'BTCUSD',
    label: 'BTC/USD',
    description: 'Bitcoin / US Dollar (Spot Live)',
    derivSymbol: 'cryBTCUSD',
    tradingViewSymbol: 'BINANCE:BTCUSDT',
    binanceSymbol: 'BTCUSDT',
    decimals: 2,
    pipSize: 1.0,
    category: 'CRYPTO',
  },
  EURUSD: {
    symbol: 'EURUSD',
    label: 'EUR/USD',
    description: 'Euro / US Dollar (Spot Live)',
    derivSymbol: 'frxEURUSD',
    tradingViewSymbol: 'OANDA:EURUSD',
    binanceSymbol: 'EURUSDT',
    krakenPair: 'ZEURZUSD',
    swissquotePair: 'EUR/USD',
    decimals: 5,
    pipSize: 0.0001,
    category: 'FOREX',
  },
};

export const ASSET_LIST: string[] = [
  'BTCUSD',
  'XAUUSD',
  'EURUSD',
  'frxGBPUSD',
  'frxUSDJPY',
  'frxAUDUSD',
  'frxUSDCAD',
  'frxUSDCHF',
  'cryETHUSD',
  'OTC_NDX',
  'OTC_SPC',
  'OTC_DJI',
  'OTC_GDAXI',
  'R_100',
  '1HZ100V',
  'R_75',
  'R_50',
  'BOOM1000',
  'CRASH1000',
];

export function isCoreInstrument(symbol: string): boolean {
  return symbol in INSTRUMENTS || ASSET_LIST.includes(symbol);
}

export function getSymbolDecimals(symbol: string, priceHint?: number | null): number {
  if (isCoreInstrument(symbol) && symbol in INSTRUMENTS) return INSTRUMENTS[symbol as CoreAssetSymbol].decimals;
  const u = symbol.toUpperCase();
  if (u.includes('JPY')) return 3;
  if (u.includes('XAU') || u.includes('XAG') || u.includes('XPD') || u.includes('XPT')) return 2;
  if (u.startsWith('FRX')) return 5;
  if (priceHint !== null && priceHint !== undefined && Number.isFinite(priceHint)) {
    if (Math.abs(priceHint) < 5) return 5;
    if (Math.abs(priceHint) < 20) return 4;
  }
  return 2;
}

export function getSymbolPipSize(symbol: string, priceHint?: number | null): number {
  if (isCoreInstrument(symbol) && symbol in INSTRUMENTS) return INSTRUMENTS[symbol as CoreAssetSymbol].pipSize;
  const dec = getSymbolDecimals(symbol, priceHint);
  return dec >= 4 ? Math.pow(10, -(dec - 1)) : Math.pow(10, -dec);
}

// Strict non-duplicating organization (M45 is built strictly from 3 closed M15 candles)
export const TIMEFRAMES: TimeframeSpec[] = [
  {tf: 'M1', seconds: 60, horizon: 'COURT_TERME', horizonLabel: 'Court terme', derivGranularity: 60},
  {tf: 'M5', seconds: 300, horizon: 'COURT_TERME', horizonLabel: 'Court terme', derivGranularity: 300},
  {tf: 'M15', seconds: 900, horizon: 'COURT_TERME', horizonLabel: 'Court terme', derivGranularity: 900},
  {tf: 'M45', seconds: 2700, horizon: 'MOYEN_TERME', horizonLabel: 'Moyen terme', derivGranularity: null},
  {tf: 'H1', seconds: 3600, horizon: 'MOYEN_TERME', horizonLabel: 'Moyen terme', derivGranularity: 3600},
  {tf: 'H4', seconds: 14400, horizon: 'LONG_TERME', horizonLabel: 'Long terme', derivGranularity: 14400},
  {tf: 'D1', seconds: 86400, horizon: 'LONG_TERME', horizonLabel: 'Long terme', derivGranularity: 86400},
  {tf: 'W1', seconds: 604800, horizon: 'LONG_TERME', horizonLabel: 'Long terme', derivGranularity: 604800},
];

export const TIMEFRAME_MAP: Record<Timeframe, TimeframeSpec> = TIMEFRAMES.reduce(
  (acc, item) => {
    acc[item.tf] = item;
    return acc;
  },
  {} as Record<Timeframe, TimeframeSpec>
);

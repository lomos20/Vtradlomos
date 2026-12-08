import {
  classifyDerivMarketCategory,
  DerivAssetCategory,
  DerivDiscoveredSymbol,
  derivClient,
  POPULAR_DERIV_SYMBOLS,
} from '../services/derivWsClient';

export type MarketCategoryTab =
  | 'ALL'
  | 'STAKED'
  | 'FOREX'
  | 'COMMODITIES'
  | 'CRYPTO'
  | 'INDICES'
  | 'SYNTHETIC';

export interface CatalogMarketItem {
  symbol: string; // Chart symbol ('BTCUSD', 'XAUUSD', 'EURUSD', or Deriv symbol like 'frxGBPUSD', '1HZ100V')
  derivSymbol: string; // Deriv API symbol ('cryBTCUSD', 'frxXAUUSD', etc.)
  displayName: string;
  category: DerivAssetCategory;
  isOpen: boolean;
  isCore: boolean;
}

const CORE_DEFAULTS: CatalogMarketItem[] = [
  {symbol: 'BTCUSD', derivSymbol: 'cryBTCUSD', displayName: 'Bitcoin (BTC/USD)', category: 'CRYPTO', isOpen: true, isCore: true},
  {symbol: 'XAUUSD', derivSymbol: 'frxXAUUSD', displayName: 'Or / Gold (XAU/USD)', category: 'COMMODITIES', isOpen: true, isCore: true},
  {symbol: 'EURUSD', derivSymbol: 'frxEURUSD', displayName: 'EUR/USD', category: 'FOREX', isOpen: true, isCore: true},
];

// Additional major Deriv markets ensuring Forex, Matières Premières, Crypto, Indices & Synthétiques are always visible even before live active_symbols completes
const EXTENDED_BASE_MARKETS: Array<{symbol: string; displayName: string; category: DerivAssetCategory}> = [
  {symbol: 'frxXAGUSD', displayName: 'Argent / Silver (XAG/USD)', category: 'COMMODITIES'},
  {symbol: 'WLDXAU', displayName: 'Gold Basket (Or Synth.)', category: 'COMMODITIES'},
  {symbol: 'frxGBPUSD', displayName: 'GBP/USD', category: 'FOREX'},
  {symbol: 'frxUSDJPY', displayName: 'USD/JPY', category: 'FOREX'},
  {symbol: 'frxAUDUSD', displayName: 'AUD/USD', category: 'FOREX'},
  {symbol: 'frxUSDCAD', displayName: 'USD/CAD', category: 'FOREX'},
  {symbol: 'frxUSDCHF', displayName: 'USD/CHF', category: 'FOREX'},
  {symbol: 'frxEURJPY', displayName: 'EUR/JPY', category: 'FOREX'},
  {symbol: 'frxEURGBP', displayName: 'EUR/GBP', category: 'FOREX'},
  {symbol: 'frxGBPJPY', displayName: 'GBP/JPY', category: 'FOREX'},
  {symbol: 'frxAUDJPY', displayName: 'AUD/JPY', category: 'FOREX'},
  {symbol: 'frxNZDUSD', displayName: 'NZD/USD', category: 'FOREX'},
  {symbol: 'cryETHUSD', displayName: 'Ethereum (ETH/USD)', category: 'CRYPTO'},
  {symbol: 'OTC_NDX', displayName: 'US Tech 100 (Nasdaq)', category: 'INDICES'},
  {symbol: 'OTC_SPC', displayName: 'US 500 (S&P 500)', category: 'INDICES'},
  {symbol: 'OTC_DJI', displayName: 'Wall Street 30 (Dow Jones)', category: 'INDICES'},
  {symbol: 'OTC_GDAXI', displayName: 'Germany 40 (DAX)', category: 'INDICES'},
  {symbol: 'OTC_FTSE', displayName: 'UK 100 (FTSE)', category: 'INDICES'},
  {symbol: 'OTC_FCHI', displayName: 'France 40 (CAC)', category: 'INDICES'},
  {symbol: 'R_100', displayName: 'Volatility 100 Index', category: 'SYNTHETIC'},
  {symbol: '1HZ100V', displayName: 'Volatility 100 (1s) Index', category: 'SYNTHETIC'},
  {symbol: 'R_75', displayName: 'Volatility 75 Index', category: 'SYNTHETIC'},
  {symbol: 'R_50', displayName: 'Volatility 50 Index', category: 'SYNTHETIC'},
  {symbol: 'R_25', displayName: 'Volatility 25 Index', category: 'SYNTHETIC'},
  {symbol: 'R_10', displayName: 'Volatility 10 Index', category: 'SYNTHETIC'},
  {symbol: '1HZ10V', displayName: 'Volatility 10 (1s) Index', category: 'SYNTHETIC'},
  {symbol: 'BOOM1000', displayName: 'Boom 1000 Index', category: 'SYNTHETIC'},
  {symbol: 'CRASH1000', displayName: 'Crash 1000 Index', category: 'SYNTHETIC'},
  {symbol: 'JD100', displayName: 'Jump 100 Index', category: 'SYNTHETIC'},
];

export function normalizeToChartSymbol(rawSymbol: string): string {
  const upper = (rawSymbol || '').trim().toUpperCase();
  if (upper === 'CRYBTCUSD' || upper === 'BTCUSD') return 'BTCUSD';
  if (upper === 'FRXXAUUSD' || upper === 'XAUUSD') return 'XAUUSD';
  if (upper === 'FRXEURUSD' || upper === 'EURUSD') return 'EURUSD';
  return rawSymbol;
}

export function normalizeToDerivSymbol(chartSymbol: string): string {
  const upper = (chartSymbol || '').trim().toUpperCase();
  if (upper === 'BTCUSD') return 'cryBTCUSD';
  if (upper === 'XAUUSD') return 'frxXAUUSD';
  if (upper === 'EURUSD') return 'frxEURUSD';
  return chartSymbol;
}

export const CATEGORY_LABELS_FR: Record<DerivAssetCategory, string> = {
  FOREX: 'Forex',
  COMMODITIES: 'Matières Premières',
  CRYPTO: 'Crypto',
  INDICES: 'Indices',
  SYNTHETIC: 'Synthétiques',
};

export function buildMarketCatalog(discovered: DerivDiscoveredSymbol[] = []): CatalogMarketItem[] {
  const byDeriv = new Map<string, CatalogMarketItem>();

  for (const core of CORE_DEFAULTS) {
    byDeriv.set(core.derivSymbol, {
      ...core,
      isOpen: derivClient.isSymbolMarketOpen(core.derivSymbol),
    });
  }

  for (const p of POPULAR_DERIV_SYMBOLS) {
    const chartSym = normalizeToChartSymbol(p.symbol);
    const existing = byDeriv.get(p.symbol);
    if (!existing) {
      byDeriv.set(p.symbol, {
        symbol: chartSym,
        derivSymbol: p.symbol,
        displayName: p.displayName,
        category: p.category,
        isOpen: derivClient.isSymbolMarketOpen(p.symbol),
        isCore: chartSym === 'BTCUSD' || chartSym === 'XAUUSD' || chartSym === 'EURUSD',
      });
    }
  }

  for (const ext of EXTENDED_BASE_MARKETS) {
    if (!byDeriv.has(ext.symbol)) {
      byDeriv.set(ext.symbol, {
        symbol: ext.symbol,
        derivSymbol: ext.symbol,
        displayName: ext.displayName,
        category: ext.category,
        isOpen: derivClient.isSymbolMarketOpen(ext.symbol),
        isCore: false,
      });
    }
  }

  for (const d of discovered) {
    const chartSym = normalizeToChartSymbol(d.symbol);
    const existing = byDeriv.get(d.symbol);
    const open = d.exchangeIsOpen && !d.isTradingSuspended;
    if (existing) {
      existing.displayName = existing.isCore ? existing.displayName : d.displayName || existing.displayName;
      existing.category = existing.isCore ? existing.category : d.category;
      existing.isOpen = open;
    } else {
      byDeriv.set(d.symbol, {
        symbol: chartSym,
        derivSymbol: d.symbol,
        displayName: d.displayName || d.symbol,
        category: d.category || classifyDerivMarketCategory(d.market, d.submarket, d.symbol),
        isOpen: open,
        isCore: chartSym === 'BTCUSD' || chartSym === 'XAUUSD' || chartSym === 'EURUSD',
      });
    }
  }

  const list = Array.from(byDeriv.values());
  const catRank: Record<DerivAssetCategory, number> = {
    COMMODITIES: 0,
    FOREX: 1,
    CRYPTO: 2,
    INDICES: 3,
    SYNTHETIC: 4,
  };

  return list.sort((a, b) => {
    if (a.isCore !== b.isCore) return a.isCore ? -1 : 1;
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (catRank[a.category] !== catRank[b.category]) return catRank[a.category] - catRank[b.category];
    return a.displayName.localeCompare(b.displayName);
  });
}

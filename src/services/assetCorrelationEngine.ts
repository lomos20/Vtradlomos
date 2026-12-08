/**
 * Asset Correlation & Portfolio Diversification Guard
 * Prevents simultaneous exposure to correlated instruments or overlapping currency risk
 * across Synthetics, Cryptocurrencies, Forex, Commodities, and Global Stock Indices.
 */

export interface CorrelationClusterInfo {
  clusterId: string;
  label: string;
  baseCurrency?: string;
  quoteCurrency?: string;
}

export interface OpenPositionRef {
  symbol: string;
  action?: 'BUY' | 'SELL';
}

export type CorrelationShieldMode = 'OFF' | 'WARN_ONLY' | 'BLOCK';

export interface CorrelationCheckOptions {
  mode?: CorrelationShieldMode;
  allowSameMarket?: boolean;
}

export interface CorrelationCheckResult {
  blocked: boolean;
  reason: string;
  conflictingSymbol?: string;
  clusterId: string;
  clusterLabel: string;
}

export function normalizeCanonicalSymbol(rawSymbol: string): string {
  const upper = (rawSymbol || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'BTCUSD' || upper === 'CRYPTO:BTCUSD') return 'CRYBTCUSD';
  if (upper === 'ETHUSD' || upper === 'CRYPTO:ETHUSD') return 'CRYETHUSD';
  if (upper === 'XAUUSD') return 'FRXXAUUSD';
  if (upper === 'XAGUSD') return 'FRXXAGUSD';
  if (upper === 'EURUSD') return 'FRXEURUSD';
  if (upper === 'GBPUSD') return 'FRXGBPUSD';
  if (upper === 'USDJPY') return 'FRXUSDJPY';
  if (upper === 'AUDUSD') return 'FRXAUDUSD';
  if (upper === 'AUDJPY') return 'FRXAUDJPY';
  return upper;
}

export function getAssetCorrelationCluster(rawSymbol: string): CorrelationClusterInfo {
  const sym = normalizeCanonicalSymbol(rawSymbol);

  // 1. Synthetic Volatility Families (1s & standard indices on same vol tier are ~0.95+ correlated)
  if (sym === 'R_100' || sym === '1HZ100V' || sym === '1HZ90V') {
    return { clusterId: 'SYNTH_VOL_100', label: 'Synthétiques Volatilité 90-100' };
  }
  if (sym === 'R_75' || sym === '1HZ75V') {
    return { clusterId: 'SYNTH_VOL_75', label: 'Synthétiques Volatilité 75' };
  }
  if (sym === 'R_50' || sym === '1HZ50V') {
    return { clusterId: 'SYNTH_VOL_50', label: 'Synthétiques Volatilité 50' };
  }
  if (sym === 'R_25' || sym === '1HZ25V' || sym === '1HZ30V') {
    return { clusterId: 'SYNTH_VOL_25', label: 'Synthétiques Volatilité 25-30' };
  }
  if (sym === 'R_10' || sym === '1HZ10V' || sym === '1HZ15V') {
    return { clusterId: 'SYNTH_VOL_10', label: 'Synthétiques Volatilité 10-15' };
  }
  if (sym.startsWith('JD')) {
    return { clusterId: 'SYNTH_JUMP', label: 'Indices Jump (Régime Poisson)' };
  }
  if (sym.startsWith('BOOM')) {
    return { clusterId: 'SYNTH_BOOM', label: 'Famille Boom (Spikes Haussiers)' };
  }
  if (sym.startsWith('CRASH')) {
    return { clusterId: 'SYNTH_CRASH', label: 'Famille Crash (Spikes Baissiers)' };
  }
  if (sym.startsWith('STP') || sym.includes('STEP')) {
    return { clusterId: 'SYNTH_STEP', label: 'Indices Step' };
  }
  if (sym.startsWith('RB')) {
    return { clusterId: 'SYNTH_RANGE_BREAK', label: 'Indices Range Break' };
  }

  // 2. Cryptocurrencies (BTC, ETH, SOL, LTC, XRP move strongly together in risk-on/off cycles)
  if (sym.startsWith('CRY') || sym.includes('BTC') || sym.includes('ETH')) {
    return {
      clusterId: 'CRYPTO_MAJOR',
      label: 'Cryptomonnaies Corrélées (BTC/ETH/Alts)',
      baseCurrency: sym.replace(/^CRY/, '').slice(0, 3) || 'BTC',
      quoteCurrency: 'USD',
    };
  }

  // 3. Precious Metals & Gold Basket
  if (sym.includes('XAU') || sym.includes('XAG') || sym.includes('XPD') || sym.includes('XPT') || sym === 'WLDXAU') {
    return {
      clusterId: 'COMMODITIES_METALS',
      label: 'Métaux Précieux (Or / Argent)',
      baseCurrency: 'XAU',
      quoteCurrency: 'USD',
    };
  }

  // 4. Global Equity Indices by Geographic Liquidity Bloc
  if (sym.includes('NDX') || sym.includes('DJI') || sym.includes('SPC') || sym.includes('US_')) {
    return { clusterId: 'EQUITY_INDICES_US', label: 'Indices Actions US (Nasdaq / S&P / Dow)' };
  }
  if (sym.includes('GDAXI') || sym.includes('FCHI') || sym.includes('FTSE') || sym.includes('SX5E') || sym.includes('AEX') || sym.includes('IBEX')) {
    return { clusterId: 'EQUITY_INDICES_EU', label: 'Indices Actions Européens' };
  }
  if (sym.includes('N225') || sym.includes('HSI') || sym.includes('AS51')) {
    return { clusterId: 'EQUITY_INDICES_APAC', label: 'Indices Actions Asie-Pacifique' };
  }
  if (sym.startsWith('OTC_')) {
    return { clusterId: 'EQUITY_INDICES_GLOBAL', label: 'Indices Boursiers Globaux' };
  }

  // 5. Forex & Basket Currencies
  const cleanFx = sym.startsWith('FRX') ? sym.slice(3) : sym;
  if (/^[A-Z]{6}$/.test(cleanFx)) {
    const base = cleanFx.slice(0, 3);
    const quote = cleanFx.slice(3, 6);

    if ((base === 'EUR' || base === 'GBP') && (quote === 'USD' || quote === 'GBP' || quote === 'EUR')) {
      return {
        clusterId: 'FX_EUROPE_USD',
        label: 'Forex Bloc Européen (EUR / GBP)',
        baseCurrency: base,
        quoteCurrency: quote,
      };
    }
    if (base === 'AUD' || base === 'NZD' || quote === 'CAD' || base === 'CAD') {
      return {
        clusterId: 'FX_COMMODITY_CURRENCIES',
        label: 'Devises Matières Premières (AUD / NZD / CAD)',
        baseCurrency: base,
        quoteCurrency: quote,
      };
    }
    if (base === 'JPY' || quote === 'JPY' || base === 'CHF' || quote === 'CHF') {
      return {
        clusterId: 'FX_SAFE_HAVEN',
        label: 'Devises Refuges (JPY / CHF)',
        baseCurrency: base,
        quoteCurrency: quote,
      };
    }
    return {
      clusterId: `FX_${base}_${quote}`,
      label: `Forex ${base}/${quote}`,
      baseCurrency: base,
      quoteCurrency: quote,
    };
  }

  if (sym.startsWith('WLD')) {
    return { clusterId: 'WORLD_BASKETS', label: 'Paniers Devises Mondiaux (WLDAUD/WLDEUR/WLDUSD)' };
  }

  return { clusterId: `ASSET_${sym}`, label: rawSymbol };
}

/**
 * Returns implied USD net direction (+1 long USD, -1 short USD, 0 non-USD)
 */
function getImpliedUsdBias(cluster: CorrelationClusterInfo, action?: 'BUY' | 'SELL'): -1 | 0 | 1 {
  if (!action || !cluster.baseCurrency || !cluster.quoteCurrency) return 0;
  if (cluster.baseCurrency === 'USD') {
    return action === 'BUY' ? 1 : -1;
  }
  if (cluster.quoteCurrency === 'USD') {
    return action === 'BUY' ? -1 : 1;
  }
  return 0;
}

/**
 * Checks whether opening a position on `candidateSymbol` (with optional direction)
 * violates any correlation constraint against already-open positions.
 */
export function checkAssetCorrelationConstraint(
  candidateSymbol: string,
  openPositions: OpenPositionRef[],
  candidateAction?: 'BUY' | 'SELL',
  options?: CorrelationCheckOptions
): CorrelationCheckResult {
  const mode = options?.mode ?? 'OFF';
  const allowSameMarket = options?.allowSameMarket ?? true;
  const candidateCanon = normalizeCanonicalSymbol(candidateSymbol);
  const candidateCluster = getAssetCorrelationCluster(candidateSymbol);

  // If correlation shield is turned OFF, allow trading freely without blocking!
  if (mode === 'OFF') {
    return {
      blocked: false,
      reason: `Trading libre (Bouclier corrélation désactivé · ${candidateCluster.label}).`,
      clusterId: candidateCluster.clusterId,
      clusterLabel: candidateCluster.label,
    };
  }

  const candidateUsdBias = getImpliedUsdBias(candidateCluster, candidateAction);

  for (const pos of openPositions) {
    const openCanon = normalizeCanonicalSymbol(pos.symbol);
    if (!openCanon) continue;

    // 1. Exact same instrument
    if (openCanon === candidateCanon) {
      if (!allowSameMarket) {
        const isWarn = mode === 'WARN_ONLY';
        return {
          blocked: !isWarn,
          reason: isWarn
            ? `Info : Position déjà en cours sur ${pos.symbol} (mode multi-positions toléré).`
            : `Position déjà ouverte sur ${pos.symbol}.`,
          conflictingSymbol: pos.symbol,
          clusterId: candidateCluster.clusterId,
          clusterLabel: candidateCluster.label,
        };
      }
      continue;
    }

    const openCluster = getAssetCorrelationCluster(pos.symbol);

    // 2. Same high-correlation cluster (e.g., R_100 + 1HZ100V, BTC + ETH, EUR/USD + GBP/USD, Gold + Silver, US500 + Nasdaq)
    if (openCluster.clusterId === candidateCluster.clusterId) {
      const isWarn = mode === 'WARN_ONLY';
      return {
        blocked: !isWarn,
        reason: isWarn
          ? `Avertissement corrélation (${candidateCluster.label}) : ${pos.symbol} ouvert, trade autorisé (mode avertissement).`
          : `Corrélation forte (${candidateCluster.label}) : ${pos.symbol} est déjà ouvert dans ce même groupe de risque.`,
        conflictingSymbol: pos.symbol,
        clusterId: candidateCluster.clusterId,
        clusterLabel: candidateCluster.label,
      };
    }

    // 3. Same-direction USD concentration guard across Forex/Metals/Crypto
    if (candidateUsdBias !== 0) {
      const openUsdBias = getImpliedUsdBias(openCluster, pos.action);
      if (openUsdBias !== 0 && openUsdBias === candidateUsdBias) {
        const biasLabel = candidateUsdBias === 1 ? 'Achat USD' : 'Vente USD';
        const isWarn = mode === 'WARN_ONLY';
        return {
          blocked: !isWarn,
          reason: isWarn
            ? `Avertissement Dollar (${biasLabel}) via ${pos.symbol}, trade autorisé.`
            : `Corrélation Dollar (${biasLabel}) déjà exposée via ${pos.symbol} (${openCluster.label}). Diversification requise.`,
          conflictingSymbol: pos.symbol,
          clusterId: candidateCluster.clusterId,
          clusterLabel: candidateCluster.label,
        };
      }
    }

    // 4. Shared non-USD currency overlap (e.g., EUR/JPY + EUR/AUD, or AUD/JPY + NZD/JPY on Yen)
    if (
      candidateCluster.baseCurrency &&
      candidateCluster.quoteCurrency &&
      openCluster.baseCurrency &&
      openCluster.quoteCurrency
    ) {
      const candPair = [candidateCluster.baseCurrency, candidateCluster.quoteCurrency];
      const openPair = [openCluster.baseCurrency, openCluster.quoteCurrency];
      const shared = candPair.find((c) => c !== 'USD' && openPair.includes(c));
      if (shared) {
        const isWarn = mode === 'WARN_ONLY';
        return {
          blocked: !isWarn,
          reason: isWarn
            ? `Avertissement devise partagée (${shared}) avec ${pos.symbol}, trade autorisé.`
            : `Corrélation croisée sur devise ${shared} avec la position ouverte ${pos.symbol}.`,
          conflictingSymbol: pos.symbol,
          clusterId: candidateCluster.clusterId,
          clusterLabel: candidateCluster.label,
        };
      }
    }
  }

  return {
    blocked: false,
    reason: `Aucune corrélation conflictuelle (${candidateCluster.label}).`,
    clusterId: candidateCluster.clusterId,
    clusterLabel: candidateCluster.label,
  };
}

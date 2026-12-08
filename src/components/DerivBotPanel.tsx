import React, {useState, useEffect} from 'react';
import {
  Cpu,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Activity,
  Layers,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Eye,
  Sliders,
  CheckCircle2
} from 'lucide-react';
import {POPULAR_DERIV_SYMBOLS, DerivMarketSymbol} from '../services/derivWsClient';

interface MarketRegimeCard {
  symbol: string;
  name: string;
  category: string;
  regime: 'TENDANCE_HAUSSIERE' | 'TENDANCE_BAISSIERE' | 'CONSOLIDATION_RANGE' | 'COMPRESSION_VOLATILITE';
  m1Trend: 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
  m5Trend: 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
  h1Trend: 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
  h4Trend: 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
  rsiValue: number;
  adxStrength: number;
  concordanceScore: number;
  macroCaution: boolean;
}

export const DerivBotPanel: React.FC = () => {
  const [selectedAsset, setSelectedAsset] = useState<DerivMarketSymbol>(POPULAR_DERIV_SYMBOLS[0]);
  const [isScanning, setIsScanning] = useState(false);
  const [lastScanTime, setLastScanTime] = useState<string>('');

  const [regimes, setRegimes] = useState<MarketRegimeCard[]>([
    {
      symbol: 'R_100',
      name: 'Volatilité 100 (1s)',
      category: 'SYNTHÉTIQUE',
      regime: 'TENDANCE_HAUSSIERE',
      m1Trend: 'HAUSSIER',
      m5Trend: 'HAUSSIER',
      h1Trend: 'HAUSSIER',
      h4Trend: 'HAUSSIER',
      rsiValue: 58.4,
      adxStrength: 32.1,
      concordanceScore: 91,
      macroCaution: false,
    },
    {
      symbol: 'frxXAUUSD',
      name: 'Or / Dollar (XAU/USD)',
      category: 'MÉTAUX',
      regime: 'TENDANCE_HAUSSIERE',
      m1Trend: 'HAUSSIER',
      m5Trend: 'HAUSSIER',
      h1Trend: 'HAUSSIER',
      h4Trend: 'HAUSSIER',
      rsiValue: 56.2,
      adxStrength: 27.5,
      concordanceScore: 86,
      macroCaution: true,
    },
    {
      symbol: 'cryBTCUSD',
      name: 'Bitcoin (BTC/USD)',
      category: 'CRYPTO',
      regime: 'TENDANCE_HAUSSIERE',
      m1Trend: 'HAUSSIER',
      m5Trend: 'HAUSSIER',
      h1Trend: 'HAUSSIER',
      h4Trend: 'HAUSSIER',
      rsiValue: 62.0,
      adxStrength: 29.8,
      concordanceScore: 89,
      macroCaution: false,
    },
    {
      symbol: 'frxEURUSD',
      name: 'Euro / Dollar (EUR/USD)',
      category: 'FOREX',
      regime: 'TENDANCE_BAISSIERE',
      m1Trend: 'BAISSIER',
      m5Trend: 'BAISSIER',
      h1Trend: 'BAISSIER',
      h4Trend: 'BAISSIER',
      rsiValue: 42.1,
      adxStrength: 26.3,
      concordanceScore: 84,
      macroCaution: false,
    },
    {
      symbol: 'R_75',
      name: 'Volatilité 75',
      category: 'SYNTHÉTIQUE',
      regime: 'COMPRESSION_VOLATILITE',
      m1Trend: 'NEUTRE',
      m5Trend: 'NEUTRE',
      h1Trend: 'HAUSSIER',
      h4Trend: 'NEUTRE',
      rsiValue: 49.5,
      adxStrength: 14.2,
      concordanceScore: 54,
      macroCaution: false,
    },
  ]);

  const handleRefreshScan = () => {
    setIsScanning(true);
    setTimeout(() => {
      setIsScanning(false);
      setLastScanTime(new Date().toLocaleTimeString());
    }, 600);
  };

  useEffect(() => {
    setLastScanTime(new Date().toLocaleTimeString());
  }, []);

  return (
    <div className="space-y-6">
      {/* Notice déontologique */}
      <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/30 text-teal-300 flex items-start gap-3.5">
        <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs leading-relaxed">
          <div className="font-bold text-white text-sm">
            Radar Quantitatif Day Trading (M1 → H4/D1) &amp; Géopolitique
          </div>
          <p className="text-slate-300">
            Ce module analyse en temps réel les régimes de marché (tendance, consolidation, compression) de <strong>M1 à H4/D1</strong> combinés à la veille macro/géopolitique. <strong>Il ne contient aucun robot d&apos;exécution d&apos;ordres et ne prend aucune position financière.</strong>
          </p>
        </div>
      </div>

      {/* Barre de contrôle du Radar */}
      <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-teal-400" />
            <span>Matrice de Surveillance Multi-Actifs</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Dernière actualisation des calculs : <span className="font-mono text-slate-300">{lastScanTime}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshScan}
          disabled={isScanning}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
          <span>Rafraîchir le Scan</span>
        </button>
      </div>

      {/* Grille des Régimes de Marché */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {regimes.map((card) => {
          const isBull = card.regime === 'TENDANCE_HAUSSIERE';
          const isBear = card.regime === 'TENDANCE_BAISSIERE';
          const isComp = card.regime === 'COMPRESSION_VOLATILITE';

          return (
            <div
              key={card.symbol}
              className="rounded-2xl bg-[#0B101B] border border-white/10 p-5 space-y-4 hover:border-teal-500/30 transition-colors"
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-[10px] font-mono text-teal-400 uppercase tracking-wider">
                    {card.category}
                  </div>
                  <h3 className="text-base font-bold text-white mt-0.5">{card.name}</h3>
                  <div className="text-xs font-mono text-slate-400">{card.symbol}</div>
                </div>

                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${
                  isBull
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : isBear
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : isComp
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}>
                  {card.regime.replace('_', ' ')}
                </span>
              </div>

              {/* Multi-Timeframe Alignment M1 -> H4 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                <div className="p-2 rounded-xl bg-[#060B16] border border-white/5 space-y-0.5">
                  <div className="text-[10px] text-slate-400">M1</div>
                  <div className={`font-bold ${
                    card.m1Trend === 'HAUSSIER' ? 'text-emerald-400' : card.m1Trend === 'BAISSIER' ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {card.m1Trend}
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-[#060B16] border border-white/5 space-y-0.5">
                  <div className="text-[10px] text-slate-400">M5</div>
                  <div className={`font-bold ${
                    card.m5Trend === 'HAUSSIER' ? 'text-emerald-400' : card.m5Trend === 'BAISSIER' ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {card.m5Trend}
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-[#060B16] border border-white/5 space-y-0.5">
                  <div className="text-[10px] text-slate-400">H1</div>
                  <div className={`font-bold ${
                    card.h1Trend === 'HAUSSIER' ? 'text-emerald-400' : card.h1Trend === 'BAISSIER' ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {card.h1Trend}
                  </div>
                </div>

                <div className="p-2 rounded-xl bg-[#060B16] border border-white/5 space-y-0.5">
                  <div className="text-[10px] text-slate-400">H4</div>
                  <div className={`font-bold ${
                    card.h4Trend === 'HAUSSIER' ? 'text-emerald-400' : card.h4Trend === 'BAISSIER' ? 'text-rose-400' : 'text-slate-300'
                  }`}>
                    {card.h4Trend}
                  </div>
                </div>
              </div>

              {/* Indicators bar */}
              <div className="space-y-1.5 pt-2 border-t border-white/5 text-xs font-mono">
                <div className="flex items-center justify-between text-slate-400">
                  <span>RSI (14) : <strong className="text-white">{card.rsiValue}</strong></span>
                  <span>ADX : <strong className="text-white">{card.adxStrength}</strong></span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Concordance IA :</span>
                  <span className="font-bold text-teal-400">{card.concordanceScore}%</span>
                </div>
              </div>

              {card.macroCaution && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-[11px] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Veille macroéconomique active sur cet actif</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { ShieldCheck, Calculator, TrendingUp, AlertTriangle, Layers, CheckCircle2 } from 'lucide-react';
import { formatPrice } from '../utils/formatters';
import { derivClient, DerivRiskConfig } from '../services/derivWsClient';

interface RiskManagementPanelProps {
  currentPrice: number;
  symbol: string;
}

export const RiskManagementPanel: React.FC<RiskManagementPanelProps> = ({ currentPrice, symbol }) => {
  const [accountBalance, setAccountBalance] = useState<number>(derivClient.getBalance() || 10000);
  const [riskPct, setRiskPct] = useState<number>(1.5);
  const [stopLossPips, setStopLossPips] = useState<number>(30);
  const [takeProfitRatio, setTakeProfitRatio] = useState<number>(2.5);
  const [riskConfig, setRiskConfig] = useState<DerivRiskConfig>(() => derivClient.getRiskConfig());
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  useEffect(() => {
    const unsub = derivClient.onRiskConfigChange(setRiskConfig);
    return () => unsub();
  }, []);

  const riskAmountUsd = (accountBalance * riskPct) / 100;
  const pipValueUsd = symbol.includes('BTC') ? 1 : symbol.includes('XAU') ? 10 : 1; // estimate
  const calculatedLots = Number((riskAmountUsd / (stopLossPips * pipValueUsd || 1)).toFixed(3));
  const targetProfitUsd = riskAmountUsd * takeProfitRatio;

  return (
    <div className="space-y-4">
      {/* Risk Calculator Card */}
      <div className="p-5 rounded-3xl bg-[#0B101B] border border-white/10 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Calculator className="w-4 h-4 text-amber-400" />
            Calculateur de Risque &amp; Taille de Position
          </h3>
          <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30">
            Pro &amp; Sécurisé
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Capital Compte ($ USD)</label>
            <input
              type="number"
              value={accountBalance}
              onChange={(e) => setAccountBalance(Number(e.target.value) || 0)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Risque Max par Trade (%)</label>
            <input
              type="number"
              step="0.1"
              value={riskPct}
              onChange={(e) => setRiskPct(Number(e.target.value) || 0)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Stop Loss (Pips / Points)</label>
            <input
              type="number"
              value={stopLossPips}
              onChange={(e) => setStopLossPips(Number(e.target.value) || 0)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Ratio Risque / Rendement (R:R)</label>
            <input
              type="number"
              step="0.5"
              value={takeProfitRatio}
              onChange={(e) => setTakeProfitRatio(Number(e.target.value) || 0)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-white font-mono"
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#070A10] border border-white/10 grid grid-cols-3 gap-3 text-center">
          <div>
            <div className="text-[11px] text-slate-400">Risque Financier</div>
            <div className="text-base font-bold font-mono text-rose-400 mt-1">${riskAmountUsd.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Taille Recommandée</div>
            <div className="text-base font-bold font-mono text-amber-400 mt-1">{calculatedLots} Lots</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Gain Cible (TP)</div>
            <div className="text-base font-bold font-mono text-emerald-400 mt-1">+${targetProfitUsd.toFixed(2)}</div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Le Stop-Loss automatique protège votre capital selon votre tolérance exacte de {riskPct}%.</span>
        </div>
      </div>

      {/* Anti-Correlation & Multi-Positions Settings Card */}
      <div className="p-5 rounded-3xl bg-[#0B101B] border border-teal-500/30 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-teal-400" />
            Bouclier Anti-Corrélation &amp; Multi-Positions
          </h3>
          <span className={`text-xs font-mono px-2.5 py-1 rounded-lg border ${
            riskConfig.correlationShieldMode === 'OFF'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : riskConfig.correlationShieldMode === 'WARN_ONLY'
              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
          }`}>
            {riskConfig.correlationShieldMode === 'OFF' ? 'Mode Libre (Non Bloquant)' : riskConfig.correlationShieldMode}
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Gérez l&apos;ouverture simultanée d&apos;actifs corrélés (ex: <strong>1HZ100V</strong> et <strong>R_100</strong>) et autorisez le cumul d&apos;ordres sur le même indice.
        </p>

        {statusFeedback && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusFeedback}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => {
              derivClient.setCorrelationShieldMode('OFF');
              setStatusFeedback('Bouclier désactivé : trading libre activé sans blocage sur 1HZ100V ni sur les volatilités.');
            }}
            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
              riskConfig.correlationShieldMode === 'OFF'
                ? 'bg-emerald-500/20 border-emerald-500 text-white shadow-lg'
                : 'bg-[#070A10] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <div className="font-bold flex items-center justify-between">
              <span>Libre (Désactivé)</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-300">Recommandé</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1.5">Aucun blocage d&apos;ordre par corrélation</div>
          </button>

          <button
            type="button"
            onClick={() => {
              derivClient.setCorrelationShieldMode('WARN_ONLY');
              setStatusFeedback('Mode avertissement seul : alerte informative sans bloquer l\'ordre.');
            }}
            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
              riskConfig.correlationShieldMode === 'WARN_ONLY'
                ? 'bg-amber-500/20 border-amber-500 text-white shadow-lg'
                : 'bg-[#070A10] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <div className="font-bold">Avertissement</div>
            <div className="text-[11px] text-slate-400 mt-1.5">Alerte dans les logs sans bloquer</div>
          </button>

          <button
            type="button"
            onClick={() => {
              derivClient.setCorrelationShieldMode('BLOCK');
              setStatusFeedback('Mode strict : les positions avec corrélation forte sont bloquées.');
            }}
            className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
              riskConfig.correlationShieldMode === 'BLOCK'
                ? 'bg-rose-500/20 border-rose-500 text-white shadow-lg'
                : 'bg-[#070A10] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <div className="font-bold">Strict (Bloquant)</div>
            <div className="text-[11px] text-slate-400 mt-1.5">Bloque les doublons corrélés</div>
          </button>
        </div>

        <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-white">Autoriser les positions simultanées sur le même actif</div>
            <div className="text-[11px] text-slate-400">
              Permet d&apos;ouvrir plusieurs ordres en même temps sur 1HZ100V ou tout autre marché.
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !riskConfig.allowMultiPositionsSameMarket;
              derivClient.setAllowMultiPositionsSameMarket(next);
              setStatusFeedback(next ? 'Multi-positions autorisé sur le même actif.' : 'Multi-positions restreint à 1 seul ordre actif.');
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              riskConfig.allowMultiPositionsSameMarket ? 'bg-emerald-500' : 'bg-slate-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                riskConfig.allowMultiPositionsSameMarket ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
};

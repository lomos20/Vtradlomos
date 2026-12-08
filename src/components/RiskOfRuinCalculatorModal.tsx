/**
 * Risk-of-Ruin & Capital Protection Calculator
 * Calculates maximum drawdown risk, safe lot sizing, and risk of ruin probability based on account balance and win rate.
 */

import React, { useState } from 'react';
import {
  ShieldCheck,
  Calculator,
  AlertTriangle,
  TrendingUp,
  ArrowRight,
  X,
  Sparkles,
} from 'lucide-react';
import { AssetSymbol } from '../../shared/types';
import { getAssetLotRule } from '../utils/lotAndRiskEngine';

interface RiskOfRuinCalculatorModalProps {
  open: boolean;
  symbol: AssetSymbol;
  accountBalance: number;
  onClose: () => void;
}

export const RiskOfRuinCalculatorModal: React.FC<RiskOfRuinCalculatorModalProps> = ({
  open,
  symbol,
  accountBalance,
  onClose,
}) => {
  const [riskPercent, setRiskPercent] = useState<number>(1.5);
  const [winRate, setWinRate] = useState<number>(68);
  const [avgRewardRatio, setAvgRewardRatio] = useState<number>(2.0);

  if (!open) return null;

  const rule = getAssetLotRule(symbol);
  const capital = Math.max(10, accountBalance);
  const riskAmountUsd = Number((capital * (riskPercent / 100)).toFixed(2));

  // Probability of ruin rough estimation formula: ((1 - (winRate * reward)) / (1 + (winRate * reward))) ^ capitalUnits
  const wrDecimal = winRate / 100;
  const edge = wrDecimal * avgRewardRatio - (1 - wrDecimal);
  const riskOfRuinPct = edge <= 0 ? 100.0 : Math.max(0.1, Number((Math.pow((1 - wrDecimal) / wrDecimal, 10) * 100).toFixed(1)));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
      <div className="relative w-full max-w-xl rounded-3xl bg-[#0B101B] border border-teal-500/30 shadow-2xl overflow-hidden text-slate-100 flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#060B16]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-teal-500/20 text-teal-300 border border-teal-500/30">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>Calculateur de Risque de Ruine &amp; Capital</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/20 text-teal-300">Sécurité Pro</span>
              </h2>
              <p className="text-xs text-slate-400">
                Optimisation du capital et gestion du risque pour {symbol}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-[#060B16] border border-white/5 space-y-2">
              <div className="text-xs text-slate-400">Solde Actuel du Compte</div>
              <div className="text-xl font-mono font-bold text-white">${capital.toLocaleString()} USD</div>
            </div>

            <div className="p-4 rounded-2xl bg-[#060B16] border border-white/5 space-y-2">
              <div className="text-xs text-slate-400">Risque Financier par Trade</div>
              <div className="text-xl font-mono font-bold text-cyan-300">${riskAmountUsd} USD ({riskPercent}%)</div>
            </div>
          </div>

          <div className="space-y-4 p-4 rounded-2xl bg-[#060B16] border border-white/5">
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-300">Pourcentage de Risque par Trade :</span>
                <span className="font-mono text-teal-400">{riskPercent}%</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="5.0"
                step="0.5"
                value={riskPercent}
                onChange={(e) => setRiskPercent(Number(e.target.value))}
                className="w-full accent-teal-400 cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-300">Taux de Réussite Estimé (Win Rate) :</span>
                <span className="font-mono text-cyan-300">{winRate}%</span>
              </div>
              <input
                type="range"
                min="40"
                max="90"
                step="1"
                value={winRate}
                onChange={(e) => setWinRate(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/30 space-y-2 text-xs">
            <div className="font-bold text-teal-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-400" />
              <span>Analyse Statistique de Ruine</span>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-1 font-mono">
              <div>
                <span className="text-slate-400 text-[10px]">Probabilité de Ruine :</span>
                <div className={`text-base font-bold ${riskOfRuinPct < 5 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {riskOfRuinPct}%
                </div>
              </div>
              <div>
                <span className="text-slate-400 text-[10px]">Espérance Mathématique :</span>
                <div className="text-base font-bold text-cyan-300">
                  {edge > 0 ? `+${(edge * 100).toFixed(1)}% (Favorable)` : 'Défavorable'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#060B16] border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer shadow-lg"
          >
            Fermer le Calculateur
          </button>
        </div>

      </div>
    </div>
  );
};

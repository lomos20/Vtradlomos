/**
 * Deriv Call & Put Quick Trading Panel ("HAUSSE (CALL)" & "BAISSE (PUT)")
 * Dedicated high-speed options execution panel as requested by the user.
 */

import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Zap,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  DollarSign,
} from 'lucide-react';
import { derivClient, DerivMarketSymbol, DerivRiskConfig } from '../services/derivWsClient';
import { recordClientTrace } from '../utils/traceClient';

interface DerivCallPutQuickPanelProps {
  selectedSymbol: DerivMarketSymbol;
  currentSpot: number | null;
}

const STAKE_OPTIONS = [1, 5, 10, 25, 50, 100];

export const DerivCallPutQuickPanel: React.FC<DerivCallPutQuickPanelProps> = ({
  selectedSymbol,
  currentSpot,
}) => {
  const [stake, setStake] = useState<number>(5.0);
  const [duration, setDuration] = useState<number>(5);
  const [durationUnit, setDurationUnit] = useState<'t' | 's' | 'm'>('t');
  const [loadingType, setLoadingType] = useState<'CALL' | 'PUT' | null>(null);
  const [riskConfig, setRiskConfig] = useState<DerivRiskConfig>(() => derivClient.getRiskConfig());
  const [lastResult, setLastResult] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    const unsub = derivClient.onRiskConfigChange(setRiskConfig);
    return () => unsub();
  }, []);

  const spot = currentSpot ?? selectedSymbol.initialPrice;
  const estimatedPayout = Number((stake * 1.95).toFixed(2));

  const handleExecute = async (contractType: 'CALL' | 'PUT') => {
    setLoadingType(contractType);
    setLastResult(null);

    try {
      const res = await derivClient.buyContractWithParams({
        symbol: selectedSymbol.symbol,
        contractType,
        stake,
        duration: `${duration}${durationUnit}`,
      });

      if (res.ok) {
        setLastResult({
          type: 'ok',
          text: `Option ${contractType === 'CALL' ? 'HAUSSE (CALL)' : 'BAISSE (PUT)'} exécutée avec succès ! ID #${res.contractId} (Mise : $${stake.toFixed(2)})`,
        });
        void recordClientTrace({
          category: 'TRADING',
          action: `Option ${contractType} Exécutée`,
        details: `${selectedSymbol.displayName} · Mise $${stake} · ${duration}${durationUnit}`,
          symbol: selectedSymbol.symbol,
          severity: 'SUCCESS',
        });
      } else {
        setLastResult({
          type: 'err',
          text: res.error || `Échec de l'exécution ${contractType}. Vérifiez votre connexion Deriv.`,
        });
      }
    } catch (err) {
      setLastResult({
        type: 'err',
        text: (err as Error).message || 'Erreur lors de l’ordre optionnel.',
      });
    } finally {
      setLoadingType(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-3xl bg-gradient-to-r from-teal-500/15 via-[#0B101B] to-[#060B16] border border-teal-500/30 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-bold text-teal-400 uppercase tracking-wider flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <span>Fenêtre Exclusif Call / Put · Options High-Speed ({selectedSymbol.displayName})</span>
          </div>
          <p className="text-xs text-slate-300">
            Passez vos ordres de Hausse (Call) et de Baisse (Put) en un clic avec calcul automatique du gain potentiel.
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="text-slate-400">Spot Actuel :</span>
          <span className="text-white font-bold text-sm bg-[#060B16] px-3 py-1 rounded-xl border border-white/10">
            {spot.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Anti-Correlation & Multi-Position Status Banner */}
      <div className="p-3.5 rounded-2xl bg-[#0B101B] border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-white flex items-center gap-2">
              <span>Anti-Corrélation &amp; Multi-Positions :</span>
              <span className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                riskConfig.correlationShieldMode === 'OFF'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : riskConfig.correlationShieldMode === 'WARN_ONLY'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}>
                {riskConfig.correlationShieldMode === 'OFF' ? 'Mode Libre (Débloqué)' : riskConfig.correlationShieldMode === 'WARN_ONLY' ? 'Avertissement seul' : 'Strict'}
              </span>
              {riskConfig.allowMultiPositionsSameMarket && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30">
                  Multi-Positions OK
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {riskConfig.correlationShieldMode === 'OFF'
                ? `Vous pouvez trader librement sur ${selectedSymbol.displayName} et cumuler des positions même si 1HZ100V ou d'autres volatilités sont ouvertes.`
                : 'Filtre de corrélation actif selon votre configuration de risque.'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            const nextMode = riskConfig.correlationShieldMode === 'OFF' ? 'WARN_ONLY' : riskConfig.correlationShieldMode === 'WARN_ONLY' ? 'BLOCK' : 'OFF';
            derivClient.setCorrelationShieldMode(nextMode);
          }}
          className="px-3 py-1.5 rounded-xl bg-[#060B16] hover:bg-slate-800 border border-white/10 hover:border-emerald-500/40 text-slate-300 hover:text-white font-mono text-[11px] transition-all cursor-pointer"
        >
          {riskConfig.correlationShieldMode === 'OFF' ? 'Mode Libre ✓' : `Mode : ${riskConfig.correlationShieldMode}`}
        </button>
      </div>

      {/* Stake & Duration Configurator */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 rounded-2xl bg-[#0B101B] border border-white/10">
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-teal-400" />
            <span>Sélection de la Mise (Stake USD)</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {STAKE_OPTIONS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setStake(amt)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold font-mono transition-all cursor-pointer ${
                  stake === amt
                    ? 'bg-teal-500 text-slate-950 shadow-md scale-102'
                    : 'bg-[#060B16] text-slate-300 border border-white/5 hover:text-white'
                }`}
              >
                ${amt}
              </button>
            ))}
            <input
              type="number"
              min="0.35"
              step="any"
              value={stake}
              onChange={(e) => setStake(Math.max(0.35, Number(e.target.value) || 1))}
              className="w-24 px-3 py-2 rounded-xl bg-[#060B16] border border-white/10 text-xs font-mono font-bold text-white outline-none focus:border-teal-400"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
            <span>Durée du Contrat (Ticks / Secondes)</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="1"
              max="60"
              value={duration}
              onChange={(e) => setDuration(Math.max(1, parseInt(e.target.value) || 5))}
              className="w-20 px-3 py-2 rounded-xl bg-[#060B16] border border-white/10 text-xs font-mono font-bold text-white outline-none focus:border-teal-400"
            />
            <div className="flex items-center gap-1">
              {(['t', 's', 'm'] as Array<'t' | 's' | 'm'>).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setDurationUnit(u)}
                  className={`px-3 py-2 rounded-xl text-xs font-mono font-bold uppercase cursor-pointer ${
                    durationUnit === u
                      ? 'bg-teal-500 text-slate-950 shadow'
                      : 'bg-[#060B16] text-slate-400 border border-white/5 hover:text-white'
                  }`}
                >
                  {u === 't' ? 'Ticks' : u === 's' ? 'Sec' : 'Min'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {feedbackBanner(lastResult, () => setLastResult(null))}

      {/* HAUSSE (CALL) & BAISSE (PUT) CARDS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* HAUSSE (CALL) CARD */}
        <div className="p-6 rounded-3xl bg-gradient-to-b from-emerald-500/15 via-[#0B101B] to-[#0B101B] border border-emerald-500/40 shadow-xl space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-emerald-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider">
                <TrendingUp className="w-4 h-4" />
                <span>HAUSSE (CALL)</span>
              </span>
              <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                {duration} {durationUnit === 't' ? 'ticks' : durationUnit === 's' ? 'secondes' : 'minutes'}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Gagne si le cours clôture plus haut que le spot d’entrée au terme de la durée du contrat.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#060B16] border border-white/5 space-y-2 font-mono text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Mise engagée :</span>
              <strong className="text-white">${stake.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Gain estimé (Payout) :</span>
              <strong className="text-emerald-400">${estimatedPayout}</strong>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingType !== null}
            onClick={() => handleExecute('CALL')}
            className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-emerald-500/30"
          >
            <TrendingUp className="w-5 h-5" />
            <span>{loadingType === 'CALL' ? 'Exécution en cours…' : `Acheter HAUSSE (CALL) · $${stake}`}</span>
          </button>
        </div>

        {/* BAISSE (PUT) CARD */}
        <div className="p-6 rounded-3xl bg-gradient-to-b from-rose-500/15 via-[#0B101B] to-[#0B101B] border border-rose-500/40 shadow-xl space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-rose-500 text-white font-extrabold text-xs uppercase tracking-wider">
                <TrendingDown className="w-4 h-4" />
                <span>BAISSE (PUT)</span>
              </span>
              <span className="text-xs font-mono text-rose-400 bg-rose-500/10 px-2.5 py-1 rounded-lg border border-rose-500/20">
                {duration} {durationUnit === 't' ? 'ticks' : durationUnit === 's' ? 'secondes' : 'minutes'}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Gagne si le cours clôture plus bas que le spot d’entrée au terme de la durée du contrat.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#060B16] border border-white/5 space-y-2 font-mono text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Mise engagée :</span>
              <strong className="text-white">${stake.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Gain estimé (Payout) :</span>
              <strong className="text-rose-400">${estimatedPayout}</strong>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingType !== null}
            onClick={() => handleExecute('PUT')}
            className="w-full py-4 rounded-2xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg shadow-rose-500/30"
          >
            <TrendingDown className="w-5 h-5" />
            <span>{loadingType === 'PUT' ? 'Exécution en cours…' : `Acheter BAISSE (PUT) · $${stake}`}</span>
          </button>
        </div>

      </div>
    </div>
  );
};

function feedbackBanner(
  feedback: { type: 'ok' | 'err'; text: string } | null,
  onDismiss: () => void
) {
  if (!feedback) return null;
  return (
    <div
      className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
        feedback.type === 'ok'
          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
          : 'bg-rose-500/20 border-rose-500/45 text-rose-200'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {feedback.type === 'ok' ? (
          <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
        ) : (
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400" />
        )}
        <span className="font-medium">{feedback.text}</span>
      </div>
      <button type="button" onClick={onDismiss} className="text-slate-300 hover:text-white cursor-pointer">
        ✕
      </button>
    </div>
  );
}

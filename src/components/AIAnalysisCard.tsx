import React, {useState} from 'react';
import {Check, ChevronDown, ChevronUp, Copy, Cpu} from 'lucide-react';
import {AISynthesis, AssetSymbol, Timeframe} from '../../shared/types';
import {formatLocalTime} from '../utils/formatters';
import {copyToClipboard, formatAISignalText} from '../utils/notify';

interface AIAnalysisCardProps {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  synthesis: AISynthesis | null;
  loading: boolean;
  error: string | null;
  onRunSynthesis: () => void;
}

export const AIAnalysisCard: React.FC<AIAnalysisCardProps> = ({
  symbol,
  timeframe,
  synthesis,
  loading,
  error,
  onRunSynthesis,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!synthesis) return;
    const ok = await copyToClipboard(formatAISignalText(synthesis));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const decisionColor =
    synthesis?.decision === 'HAUSSE'
      ? 'text-emerald-400'
      : synthesis?.decision === 'BAISSE'
        ? 'text-rose-400'
        : 'text-amber-300';

  return (
    <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Analyse IA · Synthèse Multi-Unités</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Interprétation structurée sur {symbol} ({timeframe}) · Analyse uniquement
          </p>
        </div>
        <div className="flex items-center gap-2">
          {synthesis && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0A1324] border border-[#1A2942] hover:border-teal-500/50 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 min-h-[44px]"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-teal-400" />}
              {copied ? 'Signal copié' : 'Copier signal'}
            </button>
          )}
          <button
            type="button"
            onClick={onRunSynthesis}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors min-h-[44px] disabled:opacity-60"
          >
            <Cpu className="w-4 h-4" />
            {loading ? 'Synthèse en cours…' : 'Lancer synthèse IA'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {!synthesis && !loading && !error && (
        <div className="py-5 border-t border-[#1A2942] text-xs text-slate-400">
          Appuyez sur « Lancer synthèse IA » pour transmettre en une requête le paquet quantitatif multi-unités, les actualités vérifiées et la qualité du flux au moteur d’interprétation serveur.
        </div>
      )}

      {synthesis && (
        <div className="space-y-3 pt-3 border-t border-[#1A2942]">
          {/* Key Decision Summary */}
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <span className="text-xs text-slate-400">DÉCISION :</span>
              <span className={`text-lg font-bold tracking-tight ${decisionColor}`}>{synthesis.decision}</span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-300">
              Confiance structurelle : <strong className="text-white">{synthesis.confianceStructurelle}/100</strong>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            {synthesis.confianceExplication} (Note : ce score mesure la concordance technique et fondamentale, jamais une probabilité de gain.)
          </p>

          {/* Structured Fiche */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs pt-2 border-t border-[#1A2942]">
            <div>
              <span className="text-slate-400">Tendance : </span>
              <span className="text-slate-100">{synthesis.tendance}</span>
            </div>
            <div>
              <span className="text-slate-400">Unité principale : </span>
              <span className="font-mono text-slate-100">{synthesis.unitePrincipale}</span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-slate-400">Convergence : </span>
              <span className="text-slate-100">{synthesis.convergence}</span>
            </div>
            <div>
              <span className="text-slate-400">Entrée conditionnelle : </span>
              <span className="font-mono tabular-nums font-semibold text-sky-300">{synthesis.entree}</span>
            </div>
            <div>
              <span className="text-slate-400">Stop Loss : </span>
              <span className="font-mono tabular-nums font-semibold text-rose-400">{synthesis.stopLoss}</span>
            </div>
          </div>

          {/* TPs */}
          {synthesis.tps.length > 0 && (
            <div className="pt-2 border-t border-[#1A2942]">
              <div className="text-xs text-slate-400 mb-1.5">Objectifs calculés et justifiés</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                {synthesis.tps.map((tp, idx) => (
                  <div key={idx} className="p-2 rounded-lg bg-[#0A1324] border border-[#1A2942]">
                    <div className="text-emerald-400 font-semibold">{tp.label} · {tp.rMultiple}</div>
                    <div className="text-white mt-0.5">{tp.price}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2 text-xs pt-2 border-t border-[#1A2942]">
            <div>
              <span className="text-slate-400">Confirmation : </span>
              <span className="text-slate-200">{synthesis.confirmation}</span>
            </div>
            <div>
              <span className="text-slate-400">Invalidation : </span>
              <span className="text-slate-200">{synthesis.invalidation}</span>
            </div>
            <div>
              <span className="text-slate-400">Risque : </span>
              <span className="text-amber-300">{synthesis.risque}</span>
            </div>
            <div>
              <span className="text-slate-400">Fondamental : </span>
              <span className="text-slate-200">{synthesis.fondamental}</span>
            </div>
          </div>

          {/* Expandable Detailed Report */}
          <div className="pt-2 border-t border-[#1A2942]">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex items-center justify-between w-full py-2 text-xs font-medium text-teal-400 hover:text-teal-300 min-h-[40px]"
            >
              <span>{expanded ? 'Masquer le rapport détaillé' : 'Afficher le rapport détaillé'}</span>
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {expanded && (
              <div className="mt-2 p-3 rounded-xl bg-[#0A1324] border border-[#1A2942] text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                {synthesis.rapportDetaille}
              </div>
            )}
            <div className="text-[11px] text-slate-500 mt-2">
              Moteur : {synthesis.provider} ({synthesis.model}) · Généré le {formatLocalTime(synthesis.createdAt)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

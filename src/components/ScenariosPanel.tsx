import React, {useState} from 'react';
import {Check, Copy} from 'lucide-react';
import {AssetSymbol, DirectionalScenario, Timeframe} from '../../shared/types';
import {formatPrice} from '../utils/formatters';
import {copyToClipboard, formatScenarioSignalText} from '../utils/notify';

interface ScenariosPanelProps {
  symbol: AssetSymbol;
  timeframe: Timeframe;
  bullish: DirectionalScenario | null;
  bearish: DirectionalScenario | null;
}

const ScenarioCard: React.FC<{
  symbol: AssetSymbol;
  timeframe: Timeframe;
  scenario: DirectionalScenario;
}> = ({symbol, timeframe, scenario}) => {
  const [copied, setCopied] = useState(false);
  const isBull = scenario.direction === 'HAUSSIER';
  const titleColor = isBull ? 'text-emerald-400' : 'text-rose-400';

  const handleCopy = async () => {
    const ok = await copyToClipboard(formatScenarioSignalText(symbol, timeframe, scenario));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h3 className={`text-sm font-semibold ${titleColor}`}>
            {isBull ? 'Scénario Haussier' : 'Scénario Baissier'}
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-300">
            {scenario.concordanceScore}/100
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0A1324] border border-[#1A2942] hover:border-teal-500/40 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 min-h-[36px]"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-teal-400" />}
          {copied ? 'Copié' : 'Copier signal'}
        </button>
      </div>

      <div className="text-xs font-medium text-slate-200">
        Statut :{' '}
        <span className={scenario.activated ? 'text-teal-400' : 'text-amber-300'}>
          {scenario.activationLabel}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1A2942] text-xs font-mono tabular-nums">
        <div>
          <div className="text-slate-400 font-sans">Entrée</div>
          <div className="text-sky-300 font-semibold mt-0.5">
            {scenario.entryPrice !== null ? formatPrice(symbol, scenario.entryPrice) : 'Non activée'}
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-sans">Stop Loss</div>
          <div className="text-rose-400 font-semibold mt-0.5">
            {scenario.stopLoss !== null ? formatPrice(symbol, scenario.stopLoss) : '—'}
          </div>
        </div>
        <div>
          <div className="text-slate-400 font-sans">Risque (1R)</div>
          <div className="text-slate-200 font-semibold mt-0.5">
            {scenario.riskDistance !== null ? formatPrice(symbol, scenario.riskDistance) : '—'}
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-400">
        Méthode SL : {scenario.stopLossMethod}
      </div>

      {/* Justified Take Profits TP1..TPn */}
      {scenario.takeProfits.length > 0 ? (
        <div className="space-y-1.5 pt-2 border-t border-[#1A2942]">
          <div className="text-xs font-medium text-slate-300">
            Objectifs justifiés ({scenario.takeProfits.length} niveau{scenario.takeProfits.length > 1 ? 'x' : ''})
          </div>
          <div className="divide-y divide-[#1A2942]">
            {scenario.takeProfits.map((tp) => (
              <div key={tp.level} className="py-1.5 flex items-start justify-between gap-3 text-xs">
                <div>
                  <span className="font-mono font-semibold text-emerald-400">{tp.label} ({tp.rMultiple}R)</span>
                  <span className="text-slate-500 ml-2">{tp.indicativeWindow}</span>
                  <div className="text-[11px] text-slate-400 mt-0.5">{tp.justification}</div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-white font-semibold">{formatPrice(symbol, tp.price)}</div>
                  <div className="text-[11px] text-slate-500">Δ {formatPrice(symbol, tp.distance)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="text-xs text-slate-500 pt-2 border-t border-[#1A2942]">
          Aucun Take Profit affiché tant que les données requises ne sont pas disponibles.
        </div>
      )}

      <div className="space-y-1 pt-2 border-t border-[#1A2942] text-[11px] text-slate-400">
        <div>
          <span className="text-slate-300 font-medium">Confirmation :</span> {scenario.confirmationConditions.join(' · ')}
        </div>
        <div>
          <span className="text-slate-300 font-medium">Invalidation :</span> {scenario.invalidationConditions.join(' · ')}
        </div>
      </div>
    </div>
  );
};

export const ScenariosPanel: React.FC<ScenariosPanelProps> = ({symbol, timeframe, bullish, bearish}) => {
  if (!bullish || !bearish) return null;
  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <ScenarioCard symbol={symbol} timeframe={timeframe} scenario={bullish} />
      <ScenarioCard symbol={symbol} timeframe={timeframe} scenario={bearish} />
    </section>
  );
};

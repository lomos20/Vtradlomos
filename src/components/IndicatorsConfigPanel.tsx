import React from 'react';
import { Layers, CheckSquare, Square } from 'lucide-react';

export interface IndicatorToggles {
  ichimoku: boolean;
  bollinger: boolean;
  stochasticRsi: boolean;
  macd: boolean;
}

interface IndicatorsConfigPanelProps {
  toggles: IndicatorToggles;
  onChange: (next: IndicatorToggles) => void;
}

export const IndicatorsConfigPanel: React.FC<IndicatorsConfigPanelProps> = ({ toggles, onChange }) => {
  const toggleKey = (key: keyof IndicatorToggles) => {
    onChange({ ...toggles, [key]: !toggles[key] });
  };

  return (
    <div className="p-4 rounded-2xl bg-[#0B101B] border border-white/10 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-white flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          Indicateurs Techniques Avancés &amp; Overlays
        </h3>
        <span className="text-[11px] font-mono text-slate-400">Temps Réel</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {[
          { key: 'ichimoku' as const, label: 'Nuage Ichimoku' },
          { key: 'bollinger' as const, label: 'Bandes de Bollinger' },
          { key: 'stochasticRsi' as const, label: 'Stochastic RSI' },
          { key: 'macd' as const, label: 'Histogramme MACD' },
        ].map((item) => {
          const active = toggles[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleKey(item.key)}
              className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                active
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                  : 'bg-[#070A10] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <span className="font-medium">{item.label}</span>
              {active ? <CheckSquare className="w-4 h-4 text-cyan-400" /> : <Square className="w-4 h-4 text-slate-600" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};

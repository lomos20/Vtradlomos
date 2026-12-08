import React from 'react';
import { Trophy, Flame, Award, Timer, X } from 'lucide-react';

interface TradingTournamentsModalProps {
  open: boolean;
  onClose: () => void;
}

export const TradingTournamentsModal: React.FC<TradingTournamentsModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0B101B] border border-white/10 shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 bg-[#070A10] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Tournoi Hebdomadaire LomsTrade AI</h2>
              <p className="text-xs text-slate-400">Compétition officielle de Trading &amp; Séries de Gains</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/30 flex items-center justify-between">
            <div className="space-y-1">
              <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Timer className="w-4 h-4" /> Tournoi Actif #24 · Fin dans 3 jours
              </div>
              <div className="text-sm font-extrabold text-white">Dotation Totale : 5 000 $ USD + Badge Légende</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Participants</div>
              <div className="text-lg font-bold font-mono text-white">1 420 Traders</div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Classement Actuel du Tournoi</h3>
            <div className="space-y-2">
              {[
                { rank: 1, name: 'AlphaQuant Bot AI', winRate: '94.2%', profit: '+$14,250', badge: 'Légende 40+' },
                { rank: 2, name: 'Marc Trader Pro', winRate: '89.1%', profit: '+$9,820', badge: 'Maître 20+' },
                { rank: 3, name: 'Sophia Forex', winRate: '86.5%', profit: '+$7,410', badge: 'Élite 15+' },
                { rank: 4, name: 'CryptoMaster', winRate: '82.0%', profit: '+$5,120', badge: 'Expert 10+' },
              ].map((row) => (
                <div
                  key={row.rank}
                  className="flex items-center justify-between p-3.5 rounded-xl bg-[#070A10] border border-white/10"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-300 font-bold text-xs flex items-center justify-center font-mono">
                      #{row.rank}
                    </span>
                    <div>
                      <div className="text-xs font-bold text-white">{row.name}</div>
                      <div className="text-[10px] text-slate-400">{row.badge}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="text-xs font-bold text-emerald-400">{row.profit}</div>
                    <div className="text-[10px] text-slate-400">Win Rate {row.winRate}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

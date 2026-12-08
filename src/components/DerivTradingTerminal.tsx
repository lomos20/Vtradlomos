/**
 * Deriv Trading Terminal with Scanner and dedicated Call / Put (Hausse / Baisse) window.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  Radio,
  BarChart2,
  Clock,
  Compass,
  Zap,
  Target,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  KeyRound,
  Sliders,
} from 'lucide-react';
import {
  derivClient,
  DerivConnectionStatus,
  POPULAR_DERIV_SYMBOLS,
  DerivMarketSymbol,
} from '../services/derivWsClient';
import { DerivCallPutQuickPanel } from './DerivCallPutQuickPanel';

interface DerivTradingTerminalProps {
  onOpenDerivSettings?: () => void;
}

export const DerivTradingTerminal: React.FC<DerivTradingTerminalProps> = ({ onOpenDerivSettings }) => {
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [selectedSymbol, setSelectedSymbol] = useState<DerivMarketSymbol>(POPULAR_DERIV_SYMBOLS[0]);
  const [currentSpot, setCurrentSpot] = useState<number | null>(null);
  const [recentSpots, setRecentSpots] = useState<number[]>([]);
  const [lastTickDirection, setLastTickDirection] = useState<'UP' | 'DOWN' | 'NEUTRAL'>('NEUTRAL');
  const [terminalView, setTerminalView] = useState<'SCANNER' | 'CALL_PUT'>('CALL_PUT'); // Default to Call/Put window as requested!

  useEffect(() => {
    derivClient.connect();
    const unsubStatus = derivClient.onStatusChange(setStatus);
    return () => unsubStatus();
  }, []);

  useEffect(() => {
    let prev = 0;
    const unsubTick = derivClient.subscribeTick(selectedSymbol.symbol, (price: number, _epoch: number) => {
      setCurrentSpot(price);
      setRecentSpots((history) => [...history.slice(-29), price]);
      if (prev > 0) {
        if (price > prev) setLastTickDirection('UP');
        else if (price < prev) setLastTickDirection('DOWN');
      }
      prev = price;
    });

    return () => unsubTick();
  }, [selectedSymbol]);

  // Compute live analytical statistics from tick stream
  const analytics = useMemo(() => {
    if (recentSpots.length < 5) {
      return {
        changePct: 0,
        high: currentSpot ?? 0,
        low: currentSpot ?? 0,
        tickCount: recentSpots.length,
        velocity: 'MODÉRÉE',
        volatilityPips: 0,
      };
    }
    const first = recentSpots[0];
    const latest = recentSpots[recentSpots.length - 1];
    const high = Math.max(...recentSpots);
    const low = Math.min(...recentSpots);
    const changePct = Number((((latest - first) / first) * 100).toFixed(3));
    const range = high - low;
    const velocity = Math.abs(changePct) > 0.05 ? 'ÉLEVÉE' : Math.abs(changePct) > 0.02 ? 'MODÉRÉE' : 'CALME';

    return {
      changePct,
      high,
      low,
      tickCount: recentSpots.length,
      velocity,
      volatilityPips: Number(range.toFixed(selectedSymbol.symbol.includes('frx') ? 5 : 2)),
    };
  }, [recentSpots, currentSpot, selectedSymbol]);

  // Calculate theoretical Support / Resistance / Pivot levels based on live tick window
  const pivotLevels = useMemo(() => {
    const spot = currentSpot ?? selectedSymbol.initialPrice;
    const range = Math.max(spot * 0.003, analytics.high - analytics.low);
    const pivot = Number(spot.toFixed(2));
    const r1 = Number((pivot + range * 0.382).toFixed(2));
    const r2 = Number((pivot + range * 0.618).toFixed(2));
    const r3 = Number((pivot + range).toFixed(2));
    const s1 = Number((pivot - range * 0.382).toFixed(2));
    const s2 = Number((pivot - range * 0.618).toFixed(2));
    const s3 = Number((pivot - range).toFixed(2));

    return { pivot, r1, r2, r3, s1, s2, s3 };
  }, [currentSpot, selectedSymbol, analytics]);

  return (
    <div className="space-y-6">
      {/* Notice & Connexion Compte Deriv */}
      <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/30 text-teal-300 flex flex-wrap items-center justify-between gap-3.5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed">
            <div className="font-bold text-white text-sm">
              Terminal Deriv Direct &amp; Fenêtre Call / Put (Hausse / Baisse)
            </div>
            <p className="text-slate-300">
              Statut actuel : <strong className="text-white font-mono">{status}</strong>. Connectez votre App ID et votre jeton API Deriv pour exécuter vos contrats.
            </p>
          </div>
        </div>
        {onOpenDerivSettings && (
          <button
            type="button"
            onClick={onOpenDerivSettings}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors shadow"
          >
            <KeyRound className="w-4 h-4" />
            <span>Coller App ID &amp; Jeton API Deriv</span>
          </button>
        )}
      </div>

      {/* Sub-view switcher: Call / Put Window vs Scanner */}
      <div className="flex items-center gap-2 bg-[#0B101B] border border-white/10 p-1.5 rounded-2xl w-fit">
        <button
          type="button"
          onClick={() => setTerminalView('CALL_PUT')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
            terminalView === 'CALL_PUT' ? 'bg-teal-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Zap className="w-4 h-4" />
          <span>Fenêtre Call / Put (Hausse &amp; Baisse)</span>
        </button>
        <button
          type="button"
          onClick={() => setTerminalView('SCANNER')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
            terminalView === 'SCANNER' ? 'bg-teal-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          <span>Scanner &amp; Pivots</span>
        </button>
      </div>

      {/* Barre de sélection d'actif & Ticker en direct */}
      <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-teal-400 animate-pulse" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Actif Surveillé
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {POPULAR_DERIV_SYMBOLS.map((sym) => {
              const active = sym.symbol === selectedSymbol.symbol;
              return (
                <button
                  key={sym.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(sym)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-teal-500 text-slate-950 shadow-md scale-102'
                      : 'bg-[#060B16] text-slate-400 hover:text-white border border-white/5'
                  }`}
                >
                  {sym.displayName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Spot Price Display */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-white/5">
          <div className="p-4 rounded-xl bg-[#060B16] border border-white/5 space-y-1">
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>Prix Spot en Direct</span>
              <span className="text-[10px] text-teal-400 font-mono">LIVE WS</span>
            </div>
            <div className={`text-2xl font-mono font-bold transition-colors ${
              lastTickDirection === 'UP' ? 'text-emerald-400' : lastTickDirection === 'DOWN' ? 'text-rose-400' : 'text-white'
            }`}>
              {currentSpot !== null ? currentSpot.toLocaleString() : selectedSymbol.initialPrice.toLocaleString()}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#060B16] border border-white/5 space-y-1">
            <div className="text-[11px] text-slate-400">Variation Fenêtre Ticks</div>
            <div className={`text-2xl font-mono font-bold flex items-center gap-1.5 ${
              analytics.changePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}>
              {analytics.changePct >= 0 ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
              <span>{analytics.changePct >= 0 ? `+${analytics.changePct}%` : `${analytics.changePct}%`}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#060B16] border border-white/5 space-y-1">
            <div className="text-[11px] text-slate-400">Vélocité du Flux</div>
            <div className="text-xl font-bold font-mono text-cyan-300 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-cyan-400" />
              <span>{analytics.velocity}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#060B16] border border-white/5 space-y-1">
            <div className="text-[11px] text-slate-400">Dispersion Récente (Range)</div>
            <div className="text-xl font-bold font-mono text-amber-300">
              {analytics.volatilityPips} pts
            </div>
          </div>
        </div>
      </div>

      {terminalView === 'CALL_PUT' ? (
        <DerivCallPutQuickPanel selectedSymbol={selectedSymbol} currentSpot={currentSpot} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Colonne gauche : Niveaux de pivots */}
          <div className="lg:col-span-6 rounded-2xl bg-[#0B101B] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-400" />
                <h3 className="text-sm font-bold text-white">Niveaux Clés &amp; Points Pivots (Analyse)</h3>
              </div>
              <span className="text-[10px] font-mono text-slate-400 bg-[#060B16] px-2 py-0.5 rounded border border-white/5">
                Calcul Statistique
              </span>
            </div>

            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300">
                <span className="font-semibold">Résistance 3 (R3 - Extension)</span>
                <span className="font-bold">{pivotLevels.r3}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300">
                <span className="font-semibold">Résistance 2 (R2 - Majeure)</span>
                <span className="font-bold">{pivotLevels.r2}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-500/5 border border-rose-500/10 text-rose-200">
                <span className="font-semibold">Résistance 1 (R1 - Mineure)</span>
                <span className="font-bold">{pivotLevels.r1}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                <span>Point Pivot Central (PP)</span>
                <span>{pivotLevels.pivot}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/10 text-emerald-200">
                <span className="font-semibold">Support 1 (S1 - Mineur)</span>
                <span className="font-bold">{pivotLevels.s1}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                <span className="font-semibold">Support 2 (S2 - Majeur)</span>
                <span className="font-bold">{pivotLevels.s2}</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                <span className="font-semibold">Support 3 (S3 - Extension)</span>
                <span className="font-bold">{pivotLevels.s3}</span>
              </div>
            </div>
          </div>

          {/* Colonne droite : Historique des 30 derniers ticks */}
          <div className="lg:col-span-6 rounded-2xl bg-[#0B101B] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-teal-400" />
                <h3 className="text-sm font-bold text-white">Micro-Structure des 30 Derniers Ticks</h3>
              </div>
              <span className="text-[10px] text-slate-400 font-mono">
                {recentSpots.length} ticks enregistrés
              </span>
            </div>

            <div className="p-3 rounded-xl bg-[#060B16] border border-white/5 space-y-1.5 max-h-[300px] overflow-y-auto font-mono text-xs">
              {recentSpots.length > 0 ? (
                [...recentSpots].reverse().map((spot, idx) => {
                  const prev = recentSpots[recentSpots.length - idx - 2] ?? spot;
                  const isUp = spot >= prev;
                  return (
                    <div key={idx} className="flex items-center justify-between py-1 border-b border-white/5 last:border-0 text-slate-300">
                      <span className="text-slate-500 text-[10px]">T-{idx + 1}</span>
                      <span className={`font-bold ${isUp ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {spot}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {isUp ? '+▲' : '-▼'}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-slate-500 italic">
                  En attente des premiers ticks du marché…
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

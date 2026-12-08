import React, {useCallback, useEffect, useState} from 'react';
import {BarChart3, RefreshCw, TrendingDown, TrendingUp} from 'lucide-react';
import type {
  AccountingHorizonKey,
  PeriodPerformanceMetrics,
  TradeAnalyticsSummary,
} from '../../shared/types';
import {derivClient} from '../services/derivWsClient';
import {formatLocalTime} from '../utils/formatters';

interface PerformanceAnalyticsPanelProps {
  compact?: boolean;
}

export const PerformanceAnalyticsPanel: React.FC<PerformanceAnalyticsPanelProps> = ({
  compact = false,
}) => {
  const [modeFilter, setModeFilter] = useState<'ALL' | 'REAL' | 'DEMO'>(() =>
    derivClient.isRealAccount() ? 'REAL' : 'DEMO'
  );
  const [selectedHorizon, setSelectedHorizon] = useState<AccountingHorizonKey>('DAY');
  const [summary, setSummary] = useState<TradeAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const bal = derivClient.getBalance();
      const res = await fetch(
        `/api/ledger/analytics?mode=${modeFilter}&balance=${encodeURIComponent(String(bal))}`
      );
      if (res.ok) {
        const data = (await res.json()) as TradeAnalyticsSummary;
        setSummary(data);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [modeFilter]);

  useEffect(() => {
    loadAnalytics();
    const unsubProfit = derivClient.onProfitTableChange(() => {
      // Allow /api/ledger/sync POST to settle slightly before fetching updated aggregates
      setTimeout(() => {
        loadAnalytics();
      }, 250);
    });
    const unsubBal = derivClient.onBalanceChange(() => {
      loadAnalytics();
    });
    const timer = setInterval(loadAnalytics, 20_000);
    return () => {
      unsubProfit();
      unsubBal();
      clearInterval(timer);
    };
  }, [loadAnalytics]);

  const periods: PeriodPerformanceMetrics[] = summary?.periods || [];
  const activePeriod =
    periods.find((p) => p.horizon === selectedHorizon) || periods[1] || periods[0] || null;

  return (
    <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-teal-500/15 border border-teal-500/30 text-teal-300">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">
              Comptabilité &amp; Marges (%) par Période (Heure → An)
            </h2>
            <p className="text-[11px] text-slate-400">
              Calcul en % des pertes, gains, chiffre d&apos;affaires et marge nette sur{' '}
              {summary?.totalTradesRecorded ?? 0} trade{(summary?.totalTradesRecorded ?? 0) > 1 ? 's' : ''} clôturé{(summary?.totalTradesRecorded ?? 0) > 1 ? 's' : ''}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#060B16] border border-[#1A2942]">
            {(
              [
                {id: 'ALL', label: 'Tous'},
                {id: 'REAL', label: 'Réel'},
                {id: 'DEMO', label: 'Démo'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setModeFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors ${
                  modeFilter === opt.id
                    ? 'bg-teal-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              derivClient.fetchProfitTable();
              loadAnalytics();
            }}
            disabled={loading}
            aria-label="Actualiser les statistiques multi-périodes"
            className="p-2 rounded-xl bg-[#060B16] border border-[#1A2942] hover:border-teal-500/40 text-slate-300 hover:text-white"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 7-Horizon Summary Cards: Heure, Jour, Semaine, Mois, Trimestre, Semestre, An */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {periods.map((p) => {
          const isSelected = p.horizon === selectedHorizon;
          const isPos = p.netMarginUsd >= 0;
          return (
            <button
              key={p.horizon}
              type="button"
              onClick={() => setSelectedHorizon(p.horizon)}
              className={`p-2.5 rounded-xl border text-left transition-all font-mono tabular-nums space-y-1.5 ${
                isSelected
                  ? 'bg-teal-500/15 border-teal-400 shadow-md'
                  : 'bg-[#060B16] border-[#1A2942] hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-sans font-bold text-white">{p.label}</span>
                <span className="text-[10px] text-slate-400">{p.tradesCount} tr.</span>
              </div>

              <div className={`text-sm font-bold ${isPos ? 'text-emerald-400' : 'text-rose-400'}`}>
                {p.marginOnTurnoverPct >= 0 ? '+' : ''}
                {p.marginOnTurnoverPct.toFixed(1)}%
                <span className="block text-[10px] font-normal text-slate-300">
                  Marge {p.netMarginUsd >= 0 ? '+' : ''}${p.netMarginUsd.toFixed(2)}
                </span>
              </div>

              <div className="pt-1 border-t border-[#1A2942]/80 text-[10px] space-y-0.5">
                <div className="flex justify-between text-emerald-300">
                  <span>Gains</span>
                  <span>+{p.gainsPct.toFixed(1)}%</span>
                </div>
                <div className="flex justify-between text-rose-300">
                  <span>Pertes</span>
                  <span>-{p.lossesPct.toFixed(1)}%</span>
                </div>
                <div className="flex justify-between text-sky-300">
                  <span>CA</span>
                  <span>{p.turnoverVsCapitalPct.toFixed(1)}%</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Period Detailed Breakdown */}
      {activePeriod && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 font-mono tabular-nums">
          <div className="p-3 rounded-xl bg-[#060B16] border border-emerald-500/25 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-sans text-slate-400">
              <span>Gains ({activePeriod.label})</span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-base font-bold text-emerald-400">
              +{activePeriod.gainsPct.toFixed(2)}%
            </div>
            <div className="text-[11px] text-slate-300">
              +${activePeriod.grossGainsUsd.toFixed(2)} USD ({activePeriod.winsCount} gagnants)
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#060B16] border border-rose-500/25 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-sans text-slate-400">
              <span>Pertes ({activePeriod.label})</span>
              <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
            </div>
            <div className="text-base font-bold text-rose-400">
              -{activePeriod.lossesPct.toFixed(2)}%
            </div>
            <div className="text-[11px] text-slate-300">
              -${activePeriod.grossLossesUsd.toFixed(2)} USD ({activePeriod.lossesCount} perdants)
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#060B16] border border-sky-500/25 space-y-1">
            <div className="text-[11px] font-sans text-slate-400">
              Chiffre d&apos;Affaires ({activePeriod.label})
            </div>
            <div className="text-base font-bold text-sky-300">
              {activePeriod.turnoverVsCapitalPct.toFixed(2)}% du capital
            </div>
            <div className="text-[11px] text-slate-300">
              ${activePeriod.turnoverRevenueUsd.toFixed(2)} encaissés / ${activePeriod.stakeTurnoverUsd.toFixed(2)} misés
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#060B16] border border-teal-500/25 space-y-1">
            <div className="text-[11px] font-sans text-slate-400">
              Marge Nette ({activePeriod.label})
            </div>
            <div className={`text-base font-bold ${activePeriod.netMarginUsd >= 0 ? 'text-teal-300' : 'text-rose-400'}`}>
              {activePeriod.marginOnTurnoverPct >= 0 ? '+' : ''}
              {activePeriod.marginOnTurnoverPct.toFixed(2)}% sur CA
            </div>
            <div className="text-[11px] text-slate-300">
              {activePeriod.netMarginUsd >= 0 ? '+' : ''}${activePeriod.netMarginUsd.toFixed(2)} USD · ROI Capital {activePeriod.capitalReturnPct >= 0 ? '+' : ''}{activePeriod.capitalReturnPct.toFixed(2)}%
            </div>
          </div>
        </div>
      )}

      {/* Full Mode: Comparative 7-Period Matrix Table + Recent Ledger */}
      {!compact && periods.length > 0 && (
        <div className="space-y-4 pt-1">
          <div className="overflow-x-auto rounded-xl border border-[#1A2942] bg-[#060B16]">
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1A2942] text-[10px] font-sans uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">Période</th>
                  <th className="py-2.5 px-3">Trades</th>
                  <th className="py-2.5 px-3">Réussite</th>
                  <th className="py-2.5 px-3">Gains ($ / %)</th>
                  <th className="py-2.5 px-3">Pertes ($ / %)</th>
                  <th className="py-2.5 px-3">Chiffre d&apos;Affaires ($ / %)</th>
                  <th className="py-2.5 px-3">Marge Nette ($ / % CA)</th>
                  <th className="py-2.5 px-3">ROI Capital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2942]/70">
                {periods.map((p) => (
                  <tr key={p.horizon} className="hover:bg-[#0D1829]/60">
                    <td className="py-2 px-3 font-sans font-bold text-white">{p.label}</td>
                    <td className="py-2 px-3 text-slate-300">{p.tradesCount}</td>
                    <td className="py-2 px-3 text-slate-300">{p.winRatePct.toFixed(1)}%</td>
                    <td className="py-2 px-3 text-emerald-400">
                      +${p.grossGainsUsd.toFixed(2)} ({p.gainsPct.toFixed(1)}%)
                    </td>
                    <td className="py-2 px-3 text-rose-400">
                      -${p.grossLossesUsd.toFixed(2)} ({p.lossesPct.toFixed(1)}%)
                    </td>
                    <td className="py-2 px-3 text-sky-300">
                      ${p.turnoverRevenueUsd.toFixed(2)} ({p.turnoverVsCapitalPct.toFixed(1)}%)
                    </td>
                    <td className={`py-2 px-3 font-bold ${p.netMarginUsd >= 0 ? 'text-teal-300' : 'text-rose-400'}`}>
                      {p.netMarginUsd >= 0 ? '+' : ''}${p.netMarginUsd.toFixed(2)} ({p.marginOnTurnoverPct >= 0 ? '+' : ''}{p.marginOnTurnoverPct.toFixed(1)}%)
                    </td>
                    <td className={`py-2 px-3 font-bold ${p.capitalReturnPct >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {p.capitalReturnPct >= 0 ? '+' : ''}{p.capitalReturnPct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {summary && summary.recentTrades.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Dernières opérations enregistrées ({Math.min(15, summary.recentTrades.length)})
              </h3>
              <div className="divide-y divide-[#1A2942] rounded-xl border border-[#1A2942] bg-[#060B16] px-3">
                {summary.recentTrades.slice(0, 15).map((tr) => {
                  const pct = tr.buyPrice > 0 ? (tr.profit / tr.buyPrice) * 100 : 0;
                  return (
                    <div key={tr.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          tr.accountMode === 'REAL'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                        }`}>
                          {tr.accountMode === 'REAL' ? 'RÉEL' : 'DÉMO'}
                        </span>
                        <span className="font-sans font-semibold text-white">{tr.symbol}</span>
                        <span className="text-slate-400">{tr.contractType}</span>
                        <span className="text-[10px] text-slate-500">{formatLocalTime(tr.sellTime)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-slate-400">Mise ${tr.buyPrice.toFixed(2)} → CA ${tr.sellPrice.toFixed(2)}</span>
                        <span className={`font-bold ${tr.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {tr.profit >= 0 ? '+' : ''}${tr.profit.toFixed(2)} ({pct >= 0 ? '+' : ''}{pct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

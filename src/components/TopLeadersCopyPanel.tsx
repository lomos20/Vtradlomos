import React, { useEffect, useState } from 'react';
import {
  Trophy,
  Zap,
  PauseCircle,
  PlayCircle,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Clock,
  Layers,
  RefreshCw,
  Scissors,
} from 'lucide-react';
import {
  topLeadersCopyTrader,
  TopLeadersCopyState,
} from '../services/topLeadersCopyTrader';
import { derivClient } from '../services/derivWsClient';

interface TopLeadersCopyPanelProps {
  compact?: boolean;
  onOpenDerivSettings?: () => void;
}

export const TopLeadersCopyPanel: React.FC<TopLeadersCopyPanelProps> = ({
  compact = false,
  onOpenDerivSettings,
}) => {
  const [state, setState] = useState<TopLeadersCopyState>(() => topLeadersCopyTrader.getState());
  const [closingContractId, setClosingContractId] = useState<number | null>(null);
  const [closingAll, setClosingAll] = useState(false);
  const [closeFeedback, setCloseFeedback] = useState<string | null>(null);

  useEffect(() => {
    topLeadersCopyTrader.init();
    const unsub = topLeadersCopyTrader.subscribe(setState);
    return () => unsub();
  }, []);

  const {
    config,
    status,
    statusMessage,
    rank1,
    rank2,
    accountMode,
    availableBalanceUsd,
    computedStakeUsd,
    currency,
    openCopiedCount,
    totalDerivOpenCount,
    executions,
    lastRankingUpdateAt,
    lastAnalysisReason,
  } = state;

  const lastUpdateClock = new Date(lastRankingUpdateAt || Date.now()).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const isActive = status === 'ACTIVE_COPYING';
  const isWaitingFresh = status === 'WAITING_FRESH_SIGNAL';
  const isAnalyzing = status === 'ANALYZING_ENTRY';
  const needsRealConnect = status === 'WAITING_REAL_CONNECT';
  const missingTradeScope = status === 'MISSING_TRADE_SCOPE';
  const hasFailures = executions.some((e) => e.status === 'FAILED');

  return (
    <div className="rounded-2xl bg-[#0B101B] border border-amber-500/35 p-4 sm:p-5 space-y-4 shadow-xl">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                Copie Automatique Top #1 &amp; Top #2 · {config.allocationPct}% par Signal
              </h3>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${
                  isActive
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : isAnalyzing || isWaitingFresh
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : needsRealConnect || missingTradeScope
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : status === 'INSUFFICIENT_BALANCE'
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                {isActive
                  ? 'ACTIF EN DIRECT'
                  : isAnalyzing
                    ? 'ANALYSE RAPIDE…'
                    : isWaitingFresh
                      ? 'PATIENCE NOUVEAU SIGNAL'
                      : needsRealConnect
                        ? 'COMPTE RÉEL REQUIS'
                        : missingTradeScope
                          ? 'SCOPE TRADE MANQUANT'
                          : status === 'PAUSED'
                            ? 'EN PAUSE'
                            : status === 'SLOTS_FULL'
                              ? 'POSITIONS MAX'
                              : 'SOLDE INSUFFISANT'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {statusMessage} · <span className="text-amber-300/90 font-medium">Day Trading M1→H4/D1 (+ Scalp Contrôlé) · SL Vert Progressif</span> · MAJ {lastUpdateClock}
            </p>
            {lastAnalysisReason && (
              <p className="text-[11px] font-mono text-cyan-300/90 mt-1">
                {lastAnalysisReason}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(needsRealConnect || missingTradeScope) && onOpenDerivSettings && (
            <button
              type="button"
              onClick={onOpenDerivSettings}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{missingTradeScope ? 'Mettre à jour le Jeton' : 'Connecter Compte Réel'}</span>
            </button>
          )}

          {hasFailures && !missingTradeScope && (
            <button
              type="button"
              onClick={() => topLeadersCopyTrader.retryFailedExecutions()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-bold text-xs cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Réessayer</span>
            </button>
          )}

          {totalDerivOpenCount > 0 && (
            <button
              type="button"
              disabled={closingAll}
              onClick={async () => {
                setClosingAll(true);
                setCloseFeedback(null);
                topLeadersCopyTrader.notifyManualCut('ALL');
                const res = await derivClient.sellAllOpenContracts();
                setClosingAll(false);
                setCloseFeedback(
                  res.failedCount === 0
                    ? `${res.closedCount} position(s) coupée(s) · En attente d’un nouveau signal vérifié.`
                    : `${res.closedCount} coupée(s), ${res.failedCount} refusée(s) : ${res.errors[0] || ''}`
                );
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 border border-rose-400 text-white font-extrabold text-xs cursor-pointer shadow-md shadow-rose-600/30 transition-colors"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{closingAll ? 'Fermeture…' : `Tout couper (${totalDerivOpenCount})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => topLeadersCopyTrader.updateConfig({ enabled: !config.enabled })}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
              config.enabled
                ? 'bg-emerald-500/15 hover:bg-rose-500/15 border-emerald-500/40 hover:border-rose-500/40 text-emerald-300 hover:text-rose-300'
                : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950'
            }`}
          >
            {config.enabled ? (
              <>
                <PauseCircle className="w-4 h-4" />
                <span>Mettre en pause</span>
              </>
            ) : (
              <>
                <PlayCircle className="w-4 h-4" />
                <span>Activer Auto-Copie</span>
              </>
            )}
          </button>
        </div>
      </div>

      {closeFeedback && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2">
          <span>{closeFeedback}</span>
          <button
            type="button"
            onClick={() => setCloseFeedback(null)}
            className="text-rose-300 hover:text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Rank #1 and Rank #2 Leader Slots */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[
          { slot: rank1, rank: 1 as const, active: config.includeRank1, key: 'includeRank1' as const },
          { slot: rank2, rank: 2 as const, active: config.includeRank2, key: 'includeRank2' as const },
        ].map(({ slot, rank, active, key }) => (
          <div
            key={rank}
            className={`p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
              active
                ? rank === 1
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-slate-800/40 border-slate-500/40'
                : 'bg-[#060B16] border-white/5 opacity-60'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl font-mono font-extrabold text-xs flex items-center justify-center shrink-0 ${
                  rank === 1
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'bg-slate-300 text-slate-950 shadow'
                }`}
              >
                #{rank}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-white truncate">
                    {slot ? slot.name : `Place #${rank} en attente`}
                  </span>
                  {slot?.isStreakPriority && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[9px] font-mono font-bold">
                      Priorité Série
                    </span>
                  )}
                </div>
                {slot && (
                  <div className="text-[11px] font-mono text-emerald-400 truncate">
                    {slot.winRatePct.toFixed(1)}% · {slot.currentWinStreak}W d&apos;affilée · {slot.lossesCount}L · CA ${slot.turnoverUsd.toLocaleString('fr-FR')}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => topLeadersCopyTrader.updateConfig({ [key]: !active })}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#060B16] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {active ? `Copié (${config.allocationPct}%)` : 'Désactivé'}
            </button>
          </div>
        ))}
      </div>

      {/* Allocation & Slot Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#060B16] border border-white/10 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400 font-semibold">Déduction par signal :</span>
          <div className="flex items-center gap-1">
            {[5, 10, 15, 20].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => topLeadersCopyTrader.updateConfig({ allocationPct: pct })}
                className={`px-2.5 py-1 rounded-lg font-mono font-bold transition-colors cursor-pointer ${
                  config.allocationPct === pct
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-[#0B101B] text-slate-400 hover:text-white border border-white/10'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
          <span className="font-mono font-bold text-emerald-400">
            = ${computedStakeUsd.toFixed(2)} {currency}
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            (Compte {accountMode === 'REAL' ? 'RÉEL' : 'DÉMO'} : ${availableBalanceUsd.toFixed(2)})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-slate-400 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            Positions max :
          </span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 5].map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => topLeadersCopyTrader.updateConfig({ maxConcurrentPositions: cap })}
                className={`px-2 py-1 rounded-lg font-mono font-bold transition-colors cursor-pointer ${
                  config.maxConcurrentPositions === cap
                    ? 'bg-teal-500 text-slate-950'
                    : 'bg-[#0B101B] text-slate-400 hover:text-white border border-white/10'
                }`}
              >
                {cap}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono text-slate-300">
            ({openCopiedCount}/{config.maxConcurrentPositions}
            {totalDerivOpenCount > openCopiedCount ? ` · ${totalDerivOpenCount} sur Deriv` : ''})
          </span>
        </div>
      </div>

      {/* Recent Auto-Copied Executions (hidden or ultra-compact when compact=true) */}
      {!compact && executions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
            <span className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              Positions ouvertes par #1 &amp; #2 ({executions.length})
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              Déduction automatique {config.allocationPct}%
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-white/5 rounded-xl bg-[#060B16] border border-white/10">
            {executions.slice(0, 12).map((ex) => {
              const isBuy = ex.action === 'BUY';
              const isOpen = ex.status === 'OPEN';
              const isWon = ex.status === 'WON';
              const isFailed = ex.status === 'FAILED';
              return (
                <div
                  key={ex.id}
                  className="px-3.5 py-2.5 flex flex-col gap-1.5 text-xs font-mono"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          ex.rank === 1
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-300 text-slate-950'
                        }`}
                      >
                        #{ex.rank}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          ex.tradingStyle === 'CONTROLLED_SCALP'
                            ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                            : 'bg-teal-500/15 border-teal-500/35 text-teal-300'
                        }`}
                      >
                        {ex.tradingStyle === 'CONTROLLED_SCALP' ? 'Scalp Contrôlé' : 'Day Trading'}
                      </span>
                      <span className="text-white font-sans font-semibold truncate max-w-[140px]">
                        {ex.leaderName}
                      </span>
                      <span className="text-teal-300 font-bold">{ex.displayName}</span>
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isBuy
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {isBuy ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        {ex.action}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-slate-300">
                        -${ex.stakeUsd.toFixed(2)} ({ex.allocationPct}%)
                      </span>
                      {ex.lockedTrailingFloorUsd !== undefined &&
                        ex.lockedTrailingFloorUsd !== null &&
                        ex.lockedTrailingFloorUsd > 0 && (
                          <span
                            title={ex.trailingTierLabel || 'Stop Loss repoussé en vert'}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold"
                          >
                            SL Vert +${ex.lockedTrailingFloorUsd.toFixed(2)}
                          </span>
                        )}
                      {ex.contractId && (
                        <span className="text-[10px] text-slate-500">#{ex.contractId}</span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          isOpen
                            ? 'bg-cyan-500/15 text-cyan-300'
                            : isWon
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : isFailed
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {isOpen ? (
                          <>
                            <Clock className="w-3 h-3" />
                            <span>
                              OUVERT
                              {ex.profitUsd !== undefined
                                ? ` (${ex.profitUsd >= 0 ? '+' : ''}$${ex.profitUsd.toFixed(2)})`
                                : ''}
                            </span>
                          </>
                        ) : isWon ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>+${(ex.profitUsd ?? 0).toFixed(2)}</span>
                          </>
                        ) : isFailed ? (
                          <>
                            <AlertTriangle className="w-3 h-3" />
                            <span>REJETÉ</span>
                          </>
                        ) : (
                          <span>${(ex.profitUsd ?? -ex.stakeUsd).toFixed(2)}</span>
                        )}
                      </span>
                      {isOpen && ex.contractId && (
                        <button
                          type="button"
                          disabled={closingContractId === ex.contractId || closingAll}
                          onClick={async () => {
                            if (!ex.contractId) return;
                            setClosingContractId(ex.contractId);
                            setCloseFeedback(null);
                            topLeadersCopyTrader.notifyManualCut(ex.symbol);
                            const res = await derivClient.sellContractDetailed(ex.contractId, 0);
                            setClosingContractId(null);
                            if (!res.ok) {
                              setCloseFeedback(res.error || `Impossible de couper #${ex.contractId}.`);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-extrabold text-[10px] cursor-pointer"
                        >
                          <Scissors className="w-3 h-3" />
                          <span>{closingContractId === ex.contractId ? '…' : 'Couper'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {isFailed && ex.error && (
                    <div className="text-[11px] font-sans text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
                      {ex.error}
                    </div>
                  )}
                  {isOpen && ex.trailingTierLabel && (
                    <div className="text-[10px] font-mono text-emerald-300/90 flex items-center justify-between px-1">
                      <span>{ex.trailingTierLabel}</span>
                      {ex.takeProfitUsd ? (
                        <span>Objectif TP +${ex.takeProfitUsd.toFixed(2)}</span>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

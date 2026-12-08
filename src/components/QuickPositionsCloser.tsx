import React, { useEffect, useState } from 'react';
import {
  Scissors,
  X,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
} from 'lucide-react';
import {
  derivClient,
  DerivOpenContract,
  POPULAR_DERIV_SYMBOLS,
} from '../services/derivWsClient';
import { topLeadersCopyTrader } from '../services/topLeadersCopyTrader';
import { recordClientTrace } from '../utils/traceClient';

function formatContractSymbolName(rawSymbol: string): string {
  const popular = POPULAR_DERIV_SYMBOLS.find(
    (s) => s.symbol.toUpperCase() === rawSymbol.toUpperCase()
  );
  if (popular) return popular.displayName;
  const discovered = derivClient
    .getCachedDiscoveredSymbols()
    .find((s) => s.symbol.toUpperCase() === rawSymbol.toUpperCase());
  return discovered?.displayName || rawSymbol;
}

function isBullishContract(contractType: string): boolean {
  const upper = (contractType || '').toUpperCase();
  return upper.includes('UP') || upper === 'CALL' || upper === 'CALLE';
}

function useLiveOpenContracts() {
  const [contracts, setContracts] = useState<DerivOpenContract[]>(() =>
    derivClient
      .getOpenContracts()
      .filter((c) => c.is_sold === 0 && c.is_expired === 0)
  );
  const [mode, setMode] = useState<'REAL' | 'DEMO'>(() => derivClient.getAccountMode());
  const [isLive, setIsLive] = useState<boolean>(() => derivClient.isLiveSyncedWithDeriv());

  useEffect(() => {
    const syncAll = () => {
      setContracts(
        derivClient
          .getOpenContracts()
          .filter((c) => c.is_sold === 0 && c.is_expired === 0)
      );
      setMode(derivClient.getAccountMode());
      setIsLive(derivClient.isLiveSyncedWithDeriv());
    };

    syncAll();
    const unsubContracts = derivClient.onOpenContractsChange((list) => {
      setContracts(list.filter((c) => c.is_sold === 0 && c.is_expired === 0));
    });
    const unsubStatus = derivClient.onStatusChange(syncAll);
    const unsubAuth = derivClient.onAuthChange(syncAll);
    return () => {
      unsubContracts();
      unsubStatus();
      unsubAuth();
    };
  }, []);

  return { contracts, mode, isLive };
}

interface QuickPositionsBannerProps {
  onOpenModal: () => void;
  onSelectSymbol?: (symbol: string) => void;
}

export const QuickPositionsBanner: React.FC<QuickPositionsBannerProps> = ({
  onOpenModal,
  onSelectSymbol,
}) => {
  const { contracts, mode } = useLiveOpenContracts();
  const [expanded, setExpanded] = useState(true);
  const [closingId, setClosingId] = useState<number | null>(null);
  const [closingAll, setClosingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (contracts.length === 0) {
    return null;
  }

  const totalStake = contracts.reduce((acc, c) => acc + (c.buy_price || 0), 0);
  const totalProfit = contracts.reduce((acc, c) => acc + (c.profit || 0), 0);

  const handleCloseOne = async (c: DerivOpenContract) => {
    setClosingId(c.contract_id);
    setFeedback(null);
    topLeadersCopyTrader.notifyManualCut(c.symbol);
    const res = await derivClient.sellContractDetailed(c.contract_id, 0);
    setClosingId(null);

    if (res.ok) {
      setFeedback({
        type: 'ok',
        text: `Position #${c.contract_id} (${formatContractSymbolName(c.symbol)}) coupée${
          res.soldFor !== undefined ? ` · Retour $${res.soldFor.toFixed(2)}` : ''
        }. En attente du prochain signal vérifié du Top #1/#2.`,
      });
      void recordClientTrace({
        category: 'TRADING',
        action: 'Coupure Rapide Position',
        details: `${formatContractSymbolName(c.symbol)} #${c.contract_id} · Mode ${mode}`,
        symbol: c.symbol,
        severity: 'SUCCESS',
      });
    } else {
      setFeedback({
        type: 'err',
        text: res.error || `Impossible de couper #${c.contract_id}.`,
      });
    }
  };

  const handleCloseAll = async () => {
    setClosingAll(true);
    setFeedback(null);
    topLeadersCopyTrader.notifyManualCut('ALL');
    const res = await derivClient.sellAllOpenContracts();
    setClosingAll(false);

    if (res.failedCount === 0) {
      setFeedback({
        type: 'ok',
        text: `${res.closedCount} position(s) coupée(s) · En attente d'un nouveau signal qualifié du Top #1/#2.`,
      });
      void recordClientTrace({
        category: 'TRADING',
        action: 'Coupure Générale (Tout couper)',
        details: `${res.closedCount} position(s) fermée(s) · Mode ${mode}`,
        severity: 'SUCCESS',
      });
    } else {
      setFeedback({
        type: 'err',
        text: `${res.closedCount} coupée(s), ${res.failedCount} refusée(s) : ${res.errors[0] || ''}`,
      });
    }
  };

  return (
    <section
      aria-label="Coupure rapide des positions ouvertes"
      className="w-full bg-[#150911] border-b border-rose-500/45 px-4 py-2.5 text-xs shadow-lg"
    >
      <div className="max-w-7xl mx-auto space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-extrabold text-[11px] uppercase tracking-wide">
              <Scissors className="w-3.5 h-3.5" />
              <span>Positions Ouvertes ({contracts.length})</span>
            </span>

            <span className="font-mono text-slate-300 tabular-nums">
              Mise : <strong className="text-white">${totalStake.toFixed(2)}</strong>
            </span>

            <span
              className={`font-mono font-extrabold tabular-nums px-2 py-0.5 rounded-md ${
                totalProfit >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              P&amp;L : {totalProfit >= 0 ? '+' : ''}${totalProfit.toFixed(2)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => derivClient.refreshPortfolioAndBalance()}
              title="Synchroniser avec Deriv"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/15 hover:border-teal-400/50 text-slate-200 font-semibold cursor-pointer min-h-[34px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Actualiser</span>
            </button>

            <button
              type="button"
              onClick={onOpenModal}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/15 hover:border-amber-400/50 text-amber-300 font-bold cursor-pointer min-h-[34px]"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Vue détaillée</span>
            </button>

            <button
              type="button"
              disabled={closingAll}
              onClick={handleCloseAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-extrabold cursor-pointer shadow-md shadow-rose-600/30 min-h-[34px]"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{closingAll ? 'Fermeture…' : `Tout couper (${contracts.length})`}</span>
            </button>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Réduire les positions' : 'Afficher les positions'}
              className="p-1.5 rounded-xl bg-[#0B101B] border border-white/15 text-slate-300 hover:text-white cursor-pointer min-h-[34px] min-w-[34px] flex items-center justify-center"
            >
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-500/20 border-rose-500/45 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {expanded && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-0.5 max-h-56 overflow-y-auto">
            {contracts.map((c) => {
              const bull = isBullishContract(c.contract_type);
              const isBusy = closingId === c.contract_id || closingAll;
              return (
                <div
                  key={c.contract_id}
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#0B101B] border border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => onSelectSymbol?.(c.symbol)}
                    className="text-left min-w-0 flex-1 cursor-pointer group"
                  >
                    <div className="flex items-center gap-1.5">
                      {bull ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <span className="font-bold text-white truncate group-hover:text-teal-300">
                        {formatContractSymbolName(c.symbol)}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {c.contract_type}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-400">${c.buy_price.toFixed(2)}</span>
                      <span
                        className={`font-extrabold ${
                          c.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {c.profit >= 0 ? '+' : ''}${c.profit.toFixed(2)}
                      </span>
                      <span className="text-[10px] text-slate-500">#{c.contract_id}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleCloseOne(c)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-extrabold text-xs shrink-0 cursor-pointer min-h-[36px]"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>{isBusy ? '…' : 'Couper'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

interface QuickPositionsCloserModalProps {
  open: boolean;
  onClose: () => void;
  onSelectSymbol?: (symbol: string) => void;
}

export const QuickPositionsCloserModal: React.FC<QuickPositionsCloserModalProps> = ({
  open,
  onClose,
  onSelectSymbol,
}) => {
  const { contracts, mode, isLive } = useLiveOpenContracts();
  const [closingId, setClosingId] = useState<number | null>(null);
  const [closingAll, setClosingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const totalStake = contracts.reduce((acc, c) => acc + (c.buy_price || 0), 0);
  const totalProfit = contracts.reduce((acc, c) => acc + (c.profit || 0), 0);

  const handleCloseOne = async (c: DerivOpenContract) => {
    setClosingId(c.contract_id);
    setFeedback(null);
    topLeadersCopyTrader.notifyManualCut(c.symbol);
    const res = await derivClient.sellContractDetailed(c.contract_id, 0);
    setClosingId(null);

    if (res.ok) {
      setFeedback({
        type: 'ok',
        text: `Position #${c.contract_id} coupée${
          res.soldFor !== undefined ? ` pour $${res.soldFor.toFixed(2)}` : ''
        }. En attente du prochain nouveau signal analysé.`,
      });
    } else {
      setFeedback({
        type: 'err',
        text: res.error || `Refus de clôture sur #${c.contract_id}.`,
      });
    }
  };

  const handleCloseAll = async () => {
    setClosingAll(true);
    setFeedback(null);
    topLeadersCopyTrader.notifyManualCut('ALL');
    const res = await derivClient.sellAllOpenContracts();
    setClosingAll(false);

    if (res.failedCount === 0) {
      setFeedback({
        type: 'ok',
        text: `${res.closedCount} position(s) coupée(s) · En attente du prochain signal vérifié.`,
      });
    } else {
      setFeedback({
        type: 'err',
        text: `${res.closedCount} coupée(s), ${res.failedCount} refusée(s) : ${res.errors[0] || ''}`,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-[#0B101B] border border-rose-500/40 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 bg-[#150911] border-b border-rose-500/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-rose-600/30">
              <Scissors className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                Couper mes Positions Deriv ({contracts.length})
              </h2>
              <p className="text-xs text-slate-300">
                Compte{' '}
                <strong className={mode === 'REAL' ? 'text-amber-300' : 'text-teal-300'}>
                  {mode === 'REAL' ? 'RÉEL' : 'DÉMO'}
                </strong>{' '}
                {isLive ? '· Synchronisé en direct' : '· Simulateur local'} · Solde : $
                {derivClient.getBalance().toFixed(2)} {derivClient.getCurrency()}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl bg-[#070A10] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary & Bulk Cut Bar */}
        <div className="px-5 py-3 bg-[#070A10] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-slate-300">
              Total engagé : <strong className="text-white">${totalStake.toFixed(2)}</strong>
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg font-extrabold ${
                totalProfit >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              P&amp;L flottant : {totalProfit >= 0 ? '+' : ''}${totalProfit.toFixed(2)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => derivClient.refreshPortfolioAndBalance()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B101B] border border-white/15 hover:border-teal-400/50 text-slate-200 font-bold cursor-pointer min-h-[38px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser</span>
            </button>

            {contracts.length > 0 && (
              <button
                type="button"
                disabled={closingAll}
                onClick={handleCloseAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-extrabold cursor-pointer shadow-lg shadow-rose-600/30 min-h-[38px]"
              >
                <Scissors className="w-4 h-4" />
                <span>{closingAll ? 'Fermeture…' : `Tout couper (${contracts.length})`}</span>
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-500/20 border-rose-500/45 text-rose-200'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Open Contracts List */}
        <div className="p-5 overflow-y-auto space-y-3 flex-1">
          {contracts.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-slate-400 text-xs">
              <p className="text-sm font-semibold text-slate-200">
                Aucune position ouverte en ce moment.
              </p>
              <p>
                Dès qu&apos;une position s&apos;ouvre sur votre compte Deriv, elle apparaît ici pour être coupée en 1 clic.
              </p>
            </div>
          ) : (
            contracts.map((c) => {
              const bull = isBullishContract(c.contract_type);
              const isBusy = closingId === c.contract_id || closingAll;
              return (
                <div
                  key={c.contract_id}
                  className="p-4 rounded-2xl bg-[#070A10] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          bull
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {bull ? (
                          <TrendingUp className="w-3.5 h-3.5" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5" />
                        )}
                        {c.contract_type}
                      </span>
                      <span className="text-sm font-extrabold text-white">
                        {formatContractSymbolName(c.symbol)}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        #{c.contract_id}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                      <span className="text-slate-300">
                        Mise : <strong className="text-white">${c.buy_price.toFixed(2)}</strong>
                      </span>
                      <span
                        className={`font-extrabold ${
                          c.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        P&amp;L : {c.profit >= 0 ? '+' : ''}${c.profit.toFixed(2)}
                      </span>
                      {c.entry_spot !== null && (
                        <span className="text-slate-400">
                          Entrée {c.entry_spot} → Spot {c.current_spot ?? '—'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onSelectSymbol && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSymbol(c.symbol);
                          onClose();
                        }}
                        className="px-3 py-2.5 rounded-xl bg-[#0B101B] border border-white/15 hover:border-teal-400/50 text-teal-300 font-bold text-xs cursor-pointer min-h-[42px]"
                      >
                        Voir Graphique
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCloseOne(c)}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer shadow-md shadow-rose-600/25 min-h-[42px]"
                    >
                      <Scissors className="w-4 h-4" />
                      <span>{isBusy ? 'Fermeture…' : 'Couper cette position'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

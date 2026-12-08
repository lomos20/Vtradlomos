/**
 * Unique Trading Terminal ("Fenêtre Unique de Trading")
 * Dedicated, distraction-free trading window featuring side-by-side live price evolution,
 * high-speed multi-position execution on 1HZ100V and volatility indices without any blocking,
 * permanent 1-time token verification, and a unified real-time positions table.
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  Clock,
  Activity,
  Layers,
  KeyRound,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  X,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import {
  derivClient,
  DerivConnectionStatus,
  DerivMarketSymbol,
  DerivOpenContract,
  POPULAR_DERIV_SYMBOLS,
  DerivRiskConfig,
  STANDARD_DERIV_APP_ID,
} from '../services/derivWsClient';
import { recordClientTrace } from '../utils/traceClient';

interface UniqueTradingTerminalProps {
  initialSymbol?: string;
  onExitFullscreen?: () => void;
  isStandaloneFullscreen?: boolean;
}

const QUICK_STAKES = [1, 2, 5, 10, 25, 50, 100];
const QUICK_DURATIONS = [5, 10, 15, 30, 60];

export const UniqueTradingTerminal: React.FC<UniqueTradingTerminalProps> = ({
  initialSymbol = '1HZ100V',
  onExitFullscreen,
  isStandaloneFullscreen = false,
}) => {
  // 1. Symbol Selection
  const [selectedSymbol, setSelectedSymbol] = useState<DerivMarketSymbol>(() => {
    const found = POPULAR_DERIV_SYMBOLS.find(
      (s) => s.symbol === initialSymbol || s.symbol.toUpperCase() === initialSymbol.toUpperCase()
    );
    return found || POPULAR_DERIV_SYMBOLS[0];
  });

  // 2. Real-time Spot and Tick History for live price evolution
  const [currentSpot, setCurrentSpot] = useState<number | null>(null);
  const [tickHistory, setTickHistory] = useState<number[]>([]);
  const [lastTickDir, setLastTickDir] = useState<'UP' | 'DOWN' | 'EQUAL'>('EQUAL');

  // 3. Deriv Account State & Verification
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [accountMode, setAccountMode] = useState<'REAL' | 'DEMO'>(derivClient.getAccountMode());
  const [balance, setBalance] = useState<number>(derivClient.getBalance());
  const [currency, setCurrency] = useState<string>(derivClient.getCurrency());
  const [isLiveReal, setIsLiveReal] = useState<boolean>(derivClient.isRealAccount() && derivClient.isLiveSyncedWithDeriv());
  const [isLiveDemo, setIsLiveDemo] = useState<boolean>(derivClient.isDemoAccount() && derivClient.isLiveSyncedWithDeriv());
  const [isVerifiedOnce, setIsVerifiedOnce] = useState<boolean>(() => derivClient.isVerifiedOnce());
  const [riskConfig, setRiskConfig] = useState<DerivRiskConfig>(() => derivClient.getRiskConfig());

  // 4. In-flight token verification state (to verify once and for all)
  const [showTokenDrawer, setShowTokenDrawer] = useState<boolean>(false);
  const [tokenInput, setTokenInput] = useState<string>(() => derivClient.getToken() || '');
  const [appIdInput, setAppIdInput] = useState<string>(() => derivClient.getAppId() || STANDARD_DERIV_APP_ID);
  const [showTokenPlain, setShowTokenPlain] = useState<boolean>(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifyingToken, setVerifyingToken] = useState<boolean>(false);

  // 5. Order Configurator
  const [stake, setStake] = useState<number>(1.0);
  const [duration, setDuration] = useState<number>(5);
  const [durationUnit, setDurationUnit] = useState<'t' | 's' | 'm'>('t');
  const [orderToast, setOrderToast] = useState<{ type: 'ok' | 'err'; text: string; id: number } | null>(null);
  const [executingDirection, setExecutingDirection] = useState<'BUY' | 'SELL' | null>(null);

  // 6. Real-time contracts on this symbol & overall
  const [openContracts, setOpenContracts] = useState<DerivOpenContract[]>(() => derivClient.getOpenContracts());
  const [closingContractId, setClosingContractId] = useState<number | null>(null);
  const [closingAll, setClosingAll] = useState<boolean>(false);

  // 7. Fullscreen isolate toggle
  const [isIsolatedFullscreen, setIsIsolatedFullscreen] = useState<boolean>(isStandaloneFullscreen);

  // Sync WebSocket state
  useEffect(() => {
    derivClient.connect();
    const unsubStatus = derivClient.onStatusChange((s) => {
      setStatus(s);
      setIsLiveReal(derivClient.isRealAccount() && derivClient.isLiveSyncedWithDeriv());
      setIsLiveDemo(derivClient.isDemoAccount() && derivClient.isLiveSyncedWithDeriv());
      setIsVerifiedOnce(derivClient.isVerifiedOnce());
    });
    const unsubAuth = derivClient.onAuthChange(() => {
      setIsLiveReal(derivClient.isRealAccount() && derivClient.isLiveSyncedWithDeriv());
      setIsLiveDemo(derivClient.isDemoAccount() && derivClient.isLiveSyncedWithDeriv());
      setBalance(derivClient.getBalance());
      setCurrency(derivClient.getCurrency());
      setIsVerifiedOnce(derivClient.isVerifiedOnce());
    });
    const unsubBal = derivClient.onBalanceChange((bal, curr) => {
      setBalance(bal);
      setCurrency(curr);
    });
    const unsubContracts = derivClient.onOpenContractsChange((contracts) => {
      setOpenContracts(contracts);
    });
    const unsubRisk = derivClient.onRiskConfigChange((cfg) => {
      setRiskConfig(cfg);
    });

    return () => {
      unsubStatus();
      unsubAuth();
      unsubBal();
      unsubContracts();
      unsubRisk();
    };
  }, []);

  // Tick subscription for selected symbol
  const prevSpotRef = useRef<number>(0);
  useEffect(() => {
    setTickHistory([]);
    prevSpotRef.current = 0;

    const unsubTick = derivClient.subscribeTick(selectedSymbol.symbol, (price: number) => {
      setCurrentSpot(price);
      if (prevSpotRef.current > 0) {
        if (price > prevSpotRef.current) setLastTickDir('UP');
        else if (price < prevSpotRef.current) setLastTickDir('DOWN');
        else setLastTickDir('EQUAL');
      }
      prevSpotRef.current = price;

      setTickHistory((prev) => {
        const next = [...prev, price];
        return next.length > 60 ? next.slice(next.length - 60) : next;
      });
    });

    return () => {
      unsubTick();
    };
  }, [selectedSymbol]);

  // Filter open contracts specifically for this symbol
  const activeSymbolContracts = useMemo(() => {
    return openContracts.filter(
      (c) =>
        c.is_sold === 0 &&
        c.is_expired === 0 &&
        (c.symbol === selectedSymbol.symbol ||
          c.symbol.toUpperCase() === selectedSymbol.symbol.toUpperCase() ||
          (selectedSymbol.symbol === '1HZ100V' && (c.symbol === '1HZ100V' || c.symbol === 'R_100')))
    );
  }, [openContracts, selectedSymbol]);

  // Aggregate metrics
  const totalStakedOnSymbol = useMemo(() => {
    return activeSymbolContracts.reduce((sum, c) => sum + (c.buy_price || 0), 0);
  }, [activeSymbolContracts]);

  const totalPnlOnSymbol = useMemo(() => {
    return activeSymbolContracts.reduce((sum, c) => sum + (c.profit || 0), 0);
  }, [activeSymbolContracts]);

  // Theoretical Payout calculation
  const estimatedPayout = Number((stake * 1.95).toFixed(2));
  const estimatedProfit = Number((stake * 0.95).toFixed(2));

  // 1-Time Token Verification Handler
  const handleVerifyTokenOnce = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setTokenFeedback(null);
    const cleanTok = tokenInput.trim();
    const cleanApp = appIdInput.trim() || STANDARD_DERIV_APP_ID;

    if (!cleanTok || cleanTok.length < 5) {
      setTokenFeedback({
        type: 'err',
        text: 'Veuillez coller un jeton API Deriv valide (créé sur app.deriv.com/account/api-token).',
      });
      return;
    }

    setVerifyingToken(true);
    try {
      derivClient.setCredentials(cleanTok, cleanApp, '', accountMode);
      setTokenFeedback({
        type: 'ok',
        text: 'Jeton enregistré définitivement ! Connexion en cours aux serveurs Deriv...',
      });
      setIsVerifiedOnce(true);
      setTimeout(() => {
        setShowTokenDrawer(false);
      }, 1500);
    } catch (err) {
      setTokenFeedback({
        type: 'err',
        text: (err as Error).message || 'Échec de la validation du jeton.',
      });
    } finally {
      setVerifyingToken(false);
    }
  };

  // Instant Trade Execution (Multi-positions without blocking!)
  const handlePlaceTrade = async (action: 'BUY' | 'SELL') => {
    setExecutingDirection(action);
    const contractType = action === 'BUY' ? 'CALL' : 'PUT';

    try {
      const res = await derivClient.buyContractWithParams({
        symbol: selectedSymbol.symbol,
        contractType,
        stake,
        duration: `${duration}${durationUnit}`,
      });

      if (res.ok) {
        setOrderToast({
          type: 'ok',
          text: `Position #${res.contractId} [${contractType}] ouverte avec succès ! ($${stake.toFixed(2)})`,
          id: Date.now(),
        });
        void recordClientTrace({
          category: 'TRADING',
          action: `Position ${contractType} Ouverte (Fenêtre Unique)`,
          details: `${selectedSymbol.displayName} · Mise $${stake} · ${duration}${durationUnit}`,
          symbol: selectedSymbol.symbol,
          severity: 'SUCCESS',
        });
      } else {
        setOrderToast({
          type: 'err',
          text: res.error || 'Erreur lors de l’exécution du contrat.',
          id: Date.now(),
        });
      }
    } catch (err) {
      setOrderToast({
        type: 'err',
        text: (err as Error).message || 'Échec du contrat.',
        id: Date.now(),
      });
    } finally {
      setExecutingDirection(null);
      setTimeout(() => {
        setOrderToast((curr) => (curr && Date.now() - curr.id > 3500 ? null : curr));
      }, 4000);
    }
  };

  // Close specific contract
  const handleCloseContract = async (contractId: number) => {
    setClosingContractId(contractId);
    try {
      await derivClient.sellContractDetailed(contractId, 0);
    } finally {
      setClosingContractId(null);
    }
  };

  // Close all open contracts on this symbol
  const handleCloseAllOnSymbol = async () => {
    if (activeSymbolContracts.length === 0) return;
    setClosingAll(true);
    try {
      for (const c of activeSymbolContracts) {
        await derivClient.sellContractDetailed(c.contract_id, 0);
      }
    } finally {
      setClosingAll(false);
    }
  };

  // SVG Chart Calculation
  const spot = currentSpot ?? selectedSymbol.initialPrice;
  const chartPoints = useMemo(() => {
    if (tickHistory.length < 2) return '';
    const min = Math.min(...tickHistory);
    const max = Math.max(...tickHistory);
    const range = max - min || 1;
    const width = 600;
    const height = 180;
    const padding = 15;

    return tickHistory
      .map((val, idx) => {
        const x = padding + (idx / (tickHistory.length - 1)) * (width - padding * 2);
        const y = height - padding - ((val - min) / range) * (height - padding * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [tickHistory]);

  const minPrice = tickHistory.length > 0 ? Math.min(...tickHistory) : spot;
  const maxPrice = tickHistory.length > 0 ? Math.max(...tickHistory) : spot;

  return (
    <div
      className={`bg-[#060B16] text-slate-100 flex flex-col transition-all duration-200 ${
        isIsolatedFullscreen
          ? 'fixed inset-0 z-50 overflow-y-auto p-3 sm:p-6'
          : 'rounded-3xl border border-white/10 p-4 sm:p-6 space-y-6 shadow-2xl'
      }`}
    >
      {/* 1. Header Bar: Distraction-free, pure controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        {/* Left: App title & Market Selector */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-teal-400 shrink-0 animate-pulse" />
            <span className="text-base font-extrabold text-white tracking-wide font-display">
              Fenêtre Unique de Trading
            </span>
            <span className="text-xs px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-300 border border-teal-500/30 font-mono font-bold">
              {selectedSymbol.displayName}
            </span>
          </div>

          {/* Quick Pill Selector */}
          <div className="flex flex-wrap items-center gap-1.5 bg-[#0B101B] border border-white/10 p-1 rounded-xl">
            {POPULAR_DERIV_SYMBOLS.slice(0, 6).map((sym) => {
              const active = sym.symbol === selectedSymbol.symbol;
              return (
                <button
                  key={sym.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(sym)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-teal-500 text-slate-950 shadow-md font-mono'
                      : 'text-slate-400 hover:text-white hover:bg-white/5 font-mono'
                  }`}
                >
                  {sym.displayName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Account balance, verification badge, and isolation toggle */}
        <div className="flex flex-wrap items-center gap-2.5 ml-auto">
          {/* Mode Switcher */}
          <div className="flex items-center bg-[#0B101B] border border-white/10 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => {
                derivClient.setAccountMode('REAL');
                setAccountMode('REAL');
              }}
              className={`px-3 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                accountMode === 'REAL'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Compte Réel
            </button>
            <button
              type="button"
              onClick={() => {
                derivClient.setAccountMode('DEMO');
                setAccountMode('DEMO');
              }}
              className={`px-3 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                accountMode === 'DEMO'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Compte Démo
            </button>
          </div>

          {/* Live Balance Card */}
          <div className="px-3.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 font-mono flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Solde :</span>
            <span className="text-sm font-extrabold text-white">
              ${balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
            </span>
            {accountMode === 'DEMO' && (
              <button
                type="button"
                onClick={() => derivClient.resetDemoBalance()}
                title="Réinitialiser solde démo ($10,000 USD)"
                className="text-slate-500 hover:text-amber-300 transition-colors cursor-pointer ml-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Verification Badge */}
          <button
            type="button"
            onClick={() => setShowTokenDrawer((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              isLiveReal
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : isLiveDemo
                ? 'bg-teal-500/15 border-teal-500/40 text-teal-300'
                : isVerifiedOnce
                ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-300'
                : 'bg-amber-500 text-slate-950 border-amber-400 shadow animate-pulse'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isLiveReal
                ? 'Deriv Réel Connecté'
                : isLiveDemo
                ? 'Deriv Démo Connecté'
                : isVerifiedOnce
                ? 'Vérifié 1x pour toute'
                : 'Vérifier Jeton (1 seule fois)'}
            </span>
          </button>

          {/* Fullscreen Isolate Button ("rien d'autre n'apparaît") */}
          <button
            type="button"
            onClick={() => {
              const next = !isIsolatedFullscreen;
              setIsIsolatedFullscreen(next);
              if (!next && onExitFullscreen) onExitFullscreen();
            }}
            className="p-2 rounded-xl bg-[#0B101B] hover:bg-slate-800 border border-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title={isIsolatedFullscreen ? 'Quitter le mode isolé' : 'Plein écran isolé (Rien d’autre à l’écran)'}
          >
            {isIsolatedFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 2. One-Time Token Setup Drawer ("une seule fois pour toute") */}
      {showTokenDrawer && (
        <div className="p-5 rounded-2xl bg-[#0B101B] border border-amber-500/40 space-y-4 shadow-2xl animate-fadeIn">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-400" />
              <h4 className="text-sm font-bold text-white">
                Vérification du Jeton Deriv (Effectuée une seule fois pour toute)
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setShowTokenDrawer(false)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Collez votre jeton API Deriv ci-dessous. Dès qu&apos;il est vérifié, il est enregistré de façon permanente dans votre profil. Vous n&apos;aurez plus jamais besoin de répéter cette opération à chaque reconnexion.
          </p>

          <form onSubmit={handleVerifyTokenOnce} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-8 relative">
              <input
                type={showTokenPlain ? 'text' : 'password'}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Collez votre jeton API Deriv (scope Trade ou lecture)"
                className="w-full px-3.5 pr-10 py-2.5 rounded-xl bg-[#060B16] border border-white/15 text-xs text-white font-mono outline-none focus:border-teal-400"
              />
              <button
                type="button"
                onClick={() => setShowTokenPlain((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showTokenPlain ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                disabled={verifyingToken}
                className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{verifyingToken ? 'Vérification...' : 'Vérifier & Sauvegarder'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  derivClient.setAccountMode('DEMO');
                  setAccountMode('DEMO');
                  setShowTokenDrawer(false);
                }}
                className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold"
              >
                Tester en Démo
              </button>
            </div>
          </form>

          {tokenFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                tokenFeedback.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              }`}
            >
              {tokenFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>{tokenFeedback.text}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Feedback Toast */}
      {orderToast && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 shadow-2xl animate-fadeIn ${
            orderToast.type === 'ok'
              ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
              : 'bg-rose-950/90 border-rose-500/60 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {orderToast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="font-semibold">{orderToast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderToast(null)}
            className="text-slate-400 hover:text-white p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4. MAIN STAGE: SIDE-BY-SIDE (Live Price Evolution + Order Execution) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Live Price Evolution ("voir juste à côté l'évolution du prix") */}
        <div className="lg:col-span-7 rounded-3xl bg-[#0B101B] border border-white/10 p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-400 flex items-center gap-2">
                <Activity className="w-4 h-4 animate-pulse" />
                <span>Évolution du Prix en Direct</span>
              </span>
              <span className="text-[11px] font-mono text-slate-400 bg-[#060B16] px-2.5 py-1 rounded-lg border border-white/5">
                {selectedSymbol.category} · {tickHistory.length} Ticks
              </span>
            </div>

            {/* Huge Spot Price Display */}
            <div className="flex flex-wrap items-baseline gap-3 mt-2">
              <span
                className={`text-3xl sm:text-4xl font-extrabold font-mono transition-colors tracking-tight ${
                  lastTickDir === 'UP'
                    ? 'text-emerald-400'
                    : lastTickDir === 'DOWN'
                    ? 'text-rose-400'
                    : 'text-white'
                }`}
              >
                {spot.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })}
              </span>
              <span className="text-xs font-mono text-slate-400">USD</span>
              <span
                className={`text-xs font-mono font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 ${
                  lastTickDir === 'UP'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : lastTickDir === 'DOWN'
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {lastTickDir === 'UP' ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                <span>{lastTickDir === 'UP' ? 'HAUSSE' : lastTickDir === 'DOWN' ? 'BAISSE' : 'STABLE'}</span>
              </span>
            </div>
          </div>

          {/* SVG Real-time Tick Chart with horizontal lines for active positions */}
          <div className="relative w-full h-48 bg-[#060B16] rounded-2xl border border-white/5 p-2 overflow-hidden flex items-center justify-center">
            {chartPoints ? (
              <svg className="w-full h-full overflow-visible" viewBox="0 0 600 180" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="uniqueChartGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Grid Lines */}
                <line x1="0" y1="45" x2="600" y2="45" stroke="#ffffff" strokeOpacity="0.05" strokeDasharray="4 4" />
                <line x1="0" y1="90" x2="600" y2="90" stroke="#ffffff" strokeOpacity="0.05" strokeDasharray="4 4" />
                <line x1="0" y1="135" x2="600" y2="135" stroke="#ffffff" strokeOpacity="0.05" strokeDasharray="4 4" />

                {/* Open Positions Horizontal Lines */}
                {activeSymbolContracts.map((c) => {
                  if (!c.entry_spot) return null;
                  const range = maxPrice - minPrice || 1;
                  const y = 180 - 15 - ((c.entry_spot - minPrice) / range) * (180 - 30);
                  const isCall = (c.contract_type || '').toUpperCase().includes('CALL') || (c.contract_type || '').toUpperCase().includes('UP');
                  return (
                    <g key={c.contract_id}>
                      <line
                        x1="0"
                        y1={y}
                        x2="600"
                        y2={y}
                        stroke={isCall ? '#10b981' : '#f43f5e'}
                        strokeWidth="1.5"
                        strokeDasharray="6 3"
                        strokeOpacity="0.8"
                      />
                      <text
                        x="10"
                        y={Math.max(12, y - 4)}
                        fill={isCall ? '#34d399' : '#fb7185'}
                        fontSize="10"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {isCall ? '▲ CALL' : '▼ PUT'} #{c.contract_id} (${c.entry_spot})
                      </text>
                    </g>
                  );
                })}

                {/* Price Polyline */}
                <polyline
                  fill="none"
                  stroke="#14b8a6"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={chartPoints}
                />
              </svg>
            ) : (
              <div className="text-xs text-slate-500 font-mono flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-teal-400" />
                <span>Chargement du flux ticks en direct ({selectedSymbol.displayName})...</span>
              </div>
            )}
          </div>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-3 gap-3 text-center text-xs font-mono pt-1">
            <div className="p-2.5 rounded-xl bg-[#060B16] border border-white/5">
              <span className="text-[10px] text-slate-500 block">Plus Bas Récent</span>
              <span className="text-white font-bold">{minPrice.toFixed(2)}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#060B16] border border-white/5">
              <span className="text-[10px] text-slate-500 block">Plus Haut Récent</span>
              <span className="text-white font-bold">{maxPrice.toFixed(2)}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#060B16] border border-white/5">
              <span className="text-[10px] text-slate-500 block">Positions en Cours</span>
              <span className="text-teal-400 font-extrabold">{activeSymbolContracts.length}</span>
            </div>
          </div>
        </div>

        {/* Right Column: High-Speed Order Execution ("possibilité de prendre la même position plusieurs fois") */}
        <div className="lg:col-span-5 rounded-3xl bg-[#0B101B] border border-white/10 p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
                <Zap className="w-4 h-4" />
                <span>Ordres Rapides · Call &amp; Put</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Multi-Positions Actif
              </span>
            </div>

            {/* Stake Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Mise ($ USD)</span>
                <span className="text-[11px] font-mono text-emerald-400 font-bold">
                  Gain si gagné : +${estimatedProfit} (${estimatedPayout})
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_STAKES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStake(s)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                      stake === s
                        ? 'bg-teal-500 text-slate-950 shadow-md scale-102'
                        : 'bg-[#060B16] text-slate-300 border border-white/5 hover:text-white'
                    }`}
                  >
                    ${s}
                  </button>
                ))}
                <div className="relative flex-1 min-w-[70px]">
                  <input
                    type="number"
                    min="0.35"
                    step="0.5"
                    value={stake}
                    onChange={(e) => setStake(Math.max(0.35, Number(e.target.value) || 1))}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[#060B16] border border-white/15 text-xs font-mono font-bold text-white outline-none focus:border-teal-400"
                  />
                </div>
              </div>
            </div>

            {/* Duration Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Durée du Contrat</span>
                <span className="text-[11px] font-mono text-slate-400">
                  {duration} {durationUnit === 't' ? 'ticks' : durationUnit === 's' ? 'secondes' : 'minutes'}
                </span>
              </label>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 bg-[#060B16] border border-white/10 p-1 rounded-xl">
                  {QUICK_DURATIONS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDuration(d)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                        duration === d
                          ? 'bg-teal-500 text-slate-950 shadow-md'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 bg-[#060B16] border border-white/10 p-1 rounded-xl text-xs font-bold">
                  {(['t', 's', 'm'] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setDurationUnit(u)}
                      className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                        durationUnit === u ? 'bg-amber-500 text-slate-950 font-mono' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {u === 't' ? 'Ticks' : u === 's' ? 'Sec' : 'Min'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* TWO MASSIVE ACTION BUTTONS: HAUSSE (CALL) & BAISSE (PUT) */}
          <div className="space-y-3 pt-2">
            <button
              type="button"
              disabled={executingDirection !== null}
              onClick={() => handlePlaceTrade('BUY')}
              className="w-full py-4 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm uppercase tracking-wider flex items-center justify-between shadow-xl shadow-emerald-500/25 active:scale-98 transition-all cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 stroke-[3]" />
                <span>▲ ACHETER HAUSSE (CALL)</span>
              </span>
              <span className="font-mono text-base font-extrabold bg-slate-950/20 px-3 py-1 rounded-xl">
                ${stake.toFixed(2)}
              </span>
            </button>

            <button
              type="button"
              disabled={executingDirection !== null}
              onClick={() => handlePlaceTrade('SELL')}
              className="w-full py-4 px-4 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-black text-sm uppercase tracking-wider flex items-center justify-between shadow-xl shadow-rose-600/25 active:scale-98 transition-all cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <TrendingDown className="w-5 h-5 stroke-[3]" />
                <span>▼ ACHETER BAISSE (PUT)</span>
              </span>
              <span className="font-mono text-base font-extrabold bg-slate-950/25 px-3 py-1 rounded-xl">
                ${stake.toFixed(2)}
              </span>
            </button>

            <div className="text-[11px] text-center text-slate-400 flex items-center justify-center gap-1.5 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Multi-positions sans blocage : vous pouvez cliquer plusieurs fois pour cumuler vos ordres.</span>
            </div>
          </div>
        </div>
      </div>

      {/* 5. THE UNIQUE TABLE: UN TABLEAU UNIQUE POUR ÇA ("un tableau unique pour ça") */}
      <div className="rounded-3xl bg-[#0B101B] border border-white/10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-bold text-white">
              Tableau Unique des Positions ({selectedSymbol.displayName})
            </h3>
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-teal-500/15 text-teal-300 border border-teal-500/30">
              {activeSymbolContracts.length} active(s)
            </span>
          </div>

          {activeSymbolContracts.length > 0 && (
            <button
              type="button"
              disabled={closingAll}
              onClick={handleCloseAllOnSymbol}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer transition-colors shadow"
            >
              <X className="w-3.5 h-3.5" />
              <span>{closingAll ? 'Clôture en cours...' : 'Tout Clôturer Immédiatement'}</span>
            </button>
          )}
        </div>

        {/* Positions Table */}
        <div className="overflow-x-auto">
          {activeSymbolContracts.length > 0 ? (
            <table className="w-full text-left text-xs font-mono">
              <thead>
                <tr className="border-b border-white/10 text-slate-400 text-[11px]">
                  <th className="pb-2.5 font-semibold">Contrat</th>
                  <th className="pb-2.5 font-semibold">Type</th>
                  <th className="pb-2.5 font-semibold">Mise</th>
                  <th className="pb-2.5 font-semibold">Spot Entrée</th>
                  <th className="pb-2.5 font-semibold">Spot Actuel</th>
                  <th className="pb-2.5 font-semibold">Gain / Perte</th>
                  <th className="pb-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {activeSymbolContracts.map((c) => {
                  const isCall =
                    (c.contract_type || '').toUpperCase().includes('CALL') ||
                    (c.contract_type || '').toUpperCase().includes('UP');
                  const profit = c.profit || 0;
                  const isWinning = profit >= 0;

                  return (
                    <tr key={c.contract_id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3 font-bold text-slate-300">
                        #{c.contract_id}
                      </td>
                      <td className="py-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold ${
                            isCall
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}
                        >
                          {isCall ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                          <span>{isCall ? 'HAUSSE (CALL)' : 'BAISSE (PUT)'}</span>
                        </span>
                      </td>
                      <td className="py-3 text-white font-bold">
                        ${c.buy_price.toFixed(2)}
                      </td>
                      <td className="py-3 text-slate-300">
                        {c.entry_spot ? c.entry_spot.toFixed(2) : '—'}
                      </td>
                      <td className="py-3">
                        <span
                          className={`font-bold ${
                            isCall
                              ? (spot >= (c.entry_spot || 0) ? 'text-emerald-400' : 'text-rose-400')
                              : (spot <= (c.entry_spot || 0) ? 'text-emerald-400' : 'text-rose-400')
                          }`}
                        >
                          {spot.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3">
                        <span
                          className={`font-extrabold px-2 py-0.5 rounded-lg ${
                            isWinning
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {profit >= 0 ? `+$${profit.toFixed(2)}` : `-$${Math.abs(profit).toFixed(2)}`}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={closingContractId === c.contract_id}
                          onClick={() => handleCloseContract(c.contract_id)}
                          className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          {closingContractId === c.contract_id ? 'Vente...' : 'Clôturer'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 font-mono space-y-1">
              <div>Aucune position en cours sur {selectedSymbol.displayName}.</div>
              <div className="text-[11px] text-slate-600">
                Cliquez sur ▲ HAUSSE ou ▼ BAISSE pour ouvrir un ou plusieurs contrats instantanément.
              </div>
            </div>
          )}
        </div>

        {/* Table Summary Bar */}
        {activeSymbolContracts.length > 0 && (
          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center gap-4 text-slate-400">
              <span>
                Total Misé : <strong className="text-white">${totalStakedOnSymbol.toFixed(2)}</strong>
              </span>
              <span>
                PnL Net Projeté :{' '}
                <strong className={totalPnlOnSymbol >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {totalPnlOnSymbol >= 0 ? '+' : ''}${totalPnlOnSymbol.toFixed(2)}
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

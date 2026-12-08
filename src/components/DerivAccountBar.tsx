import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  Cpu,
  Wallet,
  AlertTriangle,
  Trophy,
} from 'lucide-react';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus,
} from '../services/derivWsClient';
import {
  topLeadersCopyTrader,
  TopLeadersCopyState,
} from '../services/topLeadersCopyTrader';

interface DerivAccountBarProps {
  onOpenSettings: () => void;
  onOpenAutoBot?: () => void;
}

export const DerivAccountBar: React.FC<DerivAccountBarProps> = ({ onOpenSettings, onOpenAutoBot }) => {
  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [authInfo, setAuthInfo] = useState<DerivAuthorizeInfo | null>(derivClient.getRawAuthorizeInfo());
  const [mode, setMode] = useState<'DEMO' | 'REAL'>(derivClient.getAccountMode());
  const [balance, setBalance] = useState<number>(derivClient.getBalance());
  const [currency, setCurrency] = useState<string>(derivClient.getCurrency());
  const [lastError, setLastError] = useState<string | null>(derivClient.getLastError());
  const [serverTime, setServerTime] = useState<string>('');
  const [copyState, setCopyState] = useState<TopLeadersCopyState>(() => topLeadersCopyTrader.getState());

  useEffect(() => {
    derivClient.connect();
    topLeadersCopyTrader.init();

    const unsubCopy = topLeadersCopyTrader.subscribe(setCopyState);
    const unsubStatus = derivClient.onStatusChange((next) => {
      setStatus(next);
      setAuthInfo(derivClient.getRawAuthorizeInfo());
      setMode(derivClient.getAccountMode());
      setLastError(derivClient.getLastError());
    });
    const unsubAuth = derivClient.onAuthChange(() => {
      setAuthInfo(derivClient.getRawAuthorizeInfo());
      setMode(derivClient.getAccountMode());
      setLastError(derivClient.getLastError());
    });
    const unsubBal = derivClient.onBalanceChange((bal, curr) => {
      setBalance(bal);
      setCurrency(curr);
      setMode(derivClient.getAccountMode());
    });

    const interval = setInterval(() => {
      const now = new Date();
      setServerTime(now.toTimeString().split(' ')[0] + ' UTC');
    }, 1000);

    return () => {
      unsubCopy();
      unsubStatus();
      unsubAuth();
      unsubBal();
      clearInterval(interval);
    };
  }, []);

  const isAuthorized = status === 'AUTHORIZED' && authInfo !== null;
  const isConnected = status === 'CONNECTED' || isAuthorized;
  const isRealSynced = isAuthorized && authInfo.is_virtual === 0;

  return (
    <aside aria-label="Compte Deriv et connexion API" className="w-full bg-[#091122] border-b border-[#1A2942] px-4 py-2 text-xs">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Live Deriv Account Status & Balance */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#060B16] border border-[#1A2942]">
            <span className="relative flex h-2 w-2">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  isRealSynced
                    ? 'bg-amber-400'
                    : isConnected
                      ? 'bg-emerald-400'
                      : status === 'ERROR'
                        ? 'bg-rose-400'
                        : 'bg-amber-400'
                }`}
              />
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  isRealSynced
                    ? 'bg-amber-500'
                    : isConnected
                      ? 'bg-emerald-500'
                      : status === 'ERROR'
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                }`}
              />
            </span>

            {isAuthorized ? (
              <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                    isRealSynced
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-teal-500/20 text-teal-300'
                  }`}
                >
                  {isRealSynced ? 'RÉEL' : 'DÉMO'}
                </span>
                <span className="font-mono text-slate-300">{authInfo.loginid}</span>
                <span className="text-slate-600">·</span>
                <span className="font-mono font-bold text-white tabular-nums">
                  {balance.toFixed(2)} {currency}
                </span>
              </span>
            ) : (
              <span className="font-semibold text-slate-200">
                {status === 'ERROR'
                  ? 'Erreur jeton Deriv'
                  : isConnected
                    ? 'Flux Public Deriv Live'
                    : 'Connexion Deriv…'}
              </span>
            )}
          </div>

          {/* Quick Real / Demo Mode Switch */}
          <div className="flex items-center bg-[#060B16] border border-[#1A2942] rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => {
                if (!derivClient.getToken()) {
                  onOpenSettings();
                } else {
                  derivClient.setAccountMode('REAL');
                }
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                mode === 'REAL'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-amber-300'
              }`}
            >
              RÉEL
            </button>
            <button
              type="button"
              onClick={() => derivClient.setAccountMode('DEMO')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                mode === 'DEMO'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-400 hover:text-teal-300'
              }`}
            >
              DÉMO
            </button>
          </div>

          {lastError && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-medium cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[260px]">{lastError}</span>
            </button>
          )}
        </div>

        {/* Right: Server Time, Quant Scanner Shortcut, Connect Deriv Button */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {serverTime && (
            <span className="hidden lg:inline-block font-mono text-[11px] text-slate-400 bg-[#060B16] px-2.5 py-1 rounded-lg border border-[#1A2942]">
              {serverTime}
            </span>
          )}

          <button
            type="button"
            onClick={() => topLeadersCopyTrader.updateConfig({ enabled: !copyState.config.enabled })}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border font-bold text-[11px] transition-colors cursor-pointer ${
              copyState.config.enabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-[#060B16] border-[#1A2942] text-slate-400 hover:text-white'
            }`}
            title="Activer ou mettre en pause la copie automatique des #1 et #2 (10% par position)"
          >
            <Trophy className="w-3.5 h-3.5 shrink-0" />
            <span>
              Copy #1 &amp; #2 · {copyState.config.allocationPct}% ($
              {copyState.computedStakeUsd.toFixed(2)})
            </span>
          </button>

          {onOpenAutoBot && (
            <button
              type="button"
              onClick={onOpenAutoBot}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-semibold text-xs transition-colors cursor-pointer"
              title="Ouvrir le Radar Quantitatif"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Radar</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs transition-colors cursor-pointer ${
              isRealSynced
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 shadow'
            }`}
            title="Coller votre App ID Deriv et votre Jeton API"
          >
            {isRealSynced ? <Wallet className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
            <span>{isAuthorized ? 'App ID & Jeton API' : 'Connecter Compte Deriv'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};

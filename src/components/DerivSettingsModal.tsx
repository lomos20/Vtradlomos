import React, { useState, useEffect } from 'react';
import {
  X,
  Radio,
  CheckCircle2,
  KeyRound,
  Eye,
  EyeOff,
  AlertTriangle,
  Wallet,
  Unplug,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  derivClient,
  DerivAuthorizeInfo,
  DerivConnectionStatus,
  DerivLogEntry,
  STANDARD_DERIV_APP_ID,
  DerivRiskConfig,
} from '../services/derivWsClient';

interface DerivSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const DerivSettingsModal: React.FC<DerivSettingsModalProps> = ({ open, onClose }) => {
  const [appIdInput, setAppIdInput] = useState(STANDARD_DERIV_APP_ID);
  const [realTokenInput, setRealTokenInput] = useState('');
  const [demoTokenInput, setDemoTokenInput] = useState('');
  const [selectedMode, setSelectedMode] = useState<'REAL' | 'DEMO'>('REAL');

  const [showRealToken, setShowRealToken] = useState(false);
  const [showDemoToken, setShowDemoToken] = useState(false);

  const [status, setStatus] = useState<DerivConnectionStatus>(derivClient.getStatus());
  const [authInfo, setAuthInfo] = useState<DerivAuthorizeInfo | null>(derivClient.getRawAuthorizeInfo());
  const [lastError, setLastError] = useState<string | null>(derivClient.getLastError());
  const [balance, setBalance] = useState<number>(derivClient.getBalance());
  const [currency, setCurrency] = useState<string>(derivClient.getCurrency());
  const [recentLogs, setRecentLogs] = useState<DerivLogEntry[]>(derivClient.getLogs().slice(0, 8));
  const [riskConfig, setRiskConfigState] = useState<DerivRiskConfig>(derivClient.getRiskConfig());
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const currentRealToken = derivClient.getToken();
    const currentDemoToken = derivClient.getDemoToken();
    setAppIdInput(derivClient.getAppId() || STANDARD_DERIV_APP_ID);
    setRealTokenInput(currentRealToken);
    setDemoTokenInput(currentDemoToken);
    setSelectedMode(
      currentRealToken || derivClient.getAccountMode() === 'REAL'
        ? derivClient.getAccountMode()
        : 'REAL'
    );
    setStatus(derivClient.getStatus());
    setAuthInfo(derivClient.getRawAuthorizeInfo());
    setLastError(derivClient.getLastError());
    setBalance(derivClient.getBalance());
    setCurrency(derivClient.getCurrency());
    setRecentLogs(derivClient.getLogs().slice(0, 8));
    setRiskConfigState(derivClient.getRiskConfig());
    setSavedNotice(null);
    setFormError(null);
  }, [open]);

  useEffect(() => {
    const unsubStatus = derivClient.onStatusChange((nextStatus) => {
      setStatus(nextStatus);
      setLastError(derivClient.getLastError());
      setAuthInfo(derivClient.getRawAuthorizeInfo());
      if (nextStatus === 'AUTHORIZED') {
        setSavedNotice((prev) =>
          prev && prev.includes('Connexion au compte Deriv')
            ? 'Compte Deriv connecté et synchronisé en direct !'
            : prev
        );
      } else if (nextStatus === 'ERROR') {
        setSavedNotice(null);
      }
    });
    const unsubAuth = derivClient.onAuthChange(() => {
      setAuthInfo(derivClient.getRawAuthorizeInfo());
      setLastError(derivClient.getLastError());
    });
    const unsubBal = derivClient.onBalanceChange((bal, curr) => {
      setBalance(bal);
      setCurrency(curr);
    });
    const unsubLog = derivClient.onLog(() => {
      setRecentLogs(derivClient.getLogs().slice(0, 8));
      setLastError(derivClient.getLastError());
    });
    const unsubRisk = derivClient.onRiskConfigChange((cfg) => {
      setRiskConfigState(cfg);
    });
    return () => {
      unsubStatus();
      unsubAuth();
      unsubBal();
      unsubLog();
      unsubRisk();
    };
  }, []);

  if (!open) return null;

  const isAuthorized = status === 'AUTHORIZED' && authInfo !== null;
  const isConnecting = status === 'CONNECTING';
  const hasStoredToken = derivClient.getToken().length > 0 || derivClient.getDemoToken().length > 0;

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSavedNotice(null);

    const cleanAppId = appIdInput.trim() || STANDARD_DERIV_APP_ID;
    const cleanReal = realTokenInput.trim();
    const cleanDemo = demoTokenInput.trim();

    if (selectedMode === 'REAL' && !cleanReal) {
      setFormError('Collez votre jeton API Deriv pour connecter votre Compte Réel.');
      return;
    }

    if (selectedMode === 'DEMO' && !cleanDemo && !cleanReal) {
      setFormError('Collez un jeton API Deriv (Démo ou Réel) ou passez en flux public.');
      return;
    }

    derivClient.setCredentials(cleanReal, cleanAppId, cleanDemo, selectedMode);
    setSavedNotice('Connexion au compte Deriv en cours…');
  };

  const handleDisconnect = () => {
    setFormError(null);
    setSavedNotice(null);
    setRealTokenInput('');
    setDemoTokenInput('');
    setAppIdInput(STANDARD_DERIV_APP_ID);
    setSelectedMode('DEMO');
    derivClient.clearCredentials();
    setSavedNotice('Compte Deriv déconnecté. Retour au flux public.');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl bg-[#0D1829] border border-[#1A2942] shadow-2xl p-5 sm:p-6 space-y-5 text-slate-100 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1A2942] pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Connexion Compte Deriv (App ID &amp; Jeton API)</h2>
              <p className="text-xs text-slate-400">
                Collez votre App ID Deriv et votre jeton API pour relier votre compte Réel ou Démo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Account Status Banner */}
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
            isAuthorized
              ? authInfo.is_virtual === 0
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                : 'bg-cyan-500/10 border-cyan-500/35 text-cyan-200'
              : lastError || status === 'ERROR'
                ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                : 'bg-[#060B16] border-[#1A2942] text-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold">
              {isConnecting ? (
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              ) : isAuthorized ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : lastError ? (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              ) : (
                <Wallet className="w-4 h-4 text-slate-400" />
              )}
              <span>
                {isConnecting
                  ? 'Connexion à Deriv en cours…'
                  : isAuthorized
                    ? authInfo.is_virtual === 0
                      ? `Compte Réel Connecté : ${authInfo.loginid}`
                      : `Compte Démo Connecté : ${authInfo.loginid}`
                    : status === 'CONNECTED'
                      ? 'Flux public connecté (aucun jeton compte actif)'
                      : 'Non connecté à un compte Deriv'}
              </span>
            </div>

            {isAuthorized && (
              <span className="font-mono font-bold text-white bg-black/30 px-2.5 py-1 rounded-lg">
                {balance.toFixed(2)} {currency}
              </span>
            )}
          </div>

          {isAuthorized && authInfo.scopes && authInfo.scopes.length > 0 && (
            <div className="text-[11px] text-slate-300 font-mono">
              Autorisations actives : {authInfo.scopes.join(', ')}
            </div>
          )}

          {lastError && (
            <div className="text-[11px] text-rose-300 font-medium">
              Erreur Deriv : {lastError}
            </div>
          )}
        </div>

        <form onSubmit={handleConnect} className="space-y-4">
          {/* Account Mode Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              Type de compte à connecter
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedMode('REAL')}
                className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  selectedMode === 'REAL'
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                    : 'bg-[#060B16] text-slate-300 border-[#1A2942] hover:border-amber-400/50'
                }`}
              >
                Compte Réel Deriv
              </button>
              <button
                type="button"
                onClick={() => setSelectedMode('DEMO')}
                className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  selectedMode === 'DEMO'
                    ? 'bg-teal-500 text-slate-950 border-teal-400 shadow'
                    : 'bg-[#060B16] text-slate-300 border-[#1A2942] hover:border-teal-400/50'
                }`}
              >
                Compte Démo Deriv
              </button>
            </div>
          </div>

          {/* App ID Deriv */}
          <div className="space-y-1.5">
            <label htmlFor="deriv-app-id" className="text-xs font-semibold text-slate-200 flex items-center gap-2">
              <Radio className="w-3.5 h-3.5 text-amber-400" />
              <span>App ID Deriv</span>
            </label>
            <input
              id="deriv-app-id"
              type="text"
              value={appIdInput}
              onChange={(e) => setAppIdInput(e.target.value)}
              placeholder="Ex: 61234 ou 1089 (ou App ID alphanumérique)"
              className="w-full bg-[#060B16] border border-[#1A2942] focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono transition-colors"
            />
            <p className="text-[11px] text-slate-400">
              Collez votre App ID personnel Deriv (ou laissez <span className="font-mono text-slate-300">1089</span> pour WebSocket v3 classique).
            </p>
          </div>

          {/* Real API Token */}
          <div className="space-y-1.5">
            <label htmlFor="deriv-real-token" className="text-xs font-semibold text-slate-200 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>Jeton API Deriv (Compte Réel)</span>
              </span>
              <span className="text-[10px] font-mono text-amber-300">Scopes : Read + Trade</span>
            </label>
            <div className="relative">
              <input
                id="deriv-real-token"
                type={showRealToken ? 'text' : 'password'}
                value={realTokenInput}
                onChange={(e) => setRealTokenInput(e.target.value)}
                placeholder="Collez ici votre jeton API Deriv (ex: a1B2c3... ou pat_...)"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-[#060B16] border border-[#1A2942] focus:border-amber-400 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowRealToken((v) => !v)}
                aria-label={showRealToken ? 'Masquer le jeton' : 'Afficher le jeton'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                {showRealToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Créez votre jeton sur <span className="text-teal-300 font-mono">app.deriv.com/account/api-token</span> (cochez Read, Trade et Trading information) ou sur <span className="text-teal-300 font-mono">developers.deriv.com</span>.
            </p>
          </div>

          {/* Demo API Token (Optional) */}
          <div className="space-y-1.5">
            <label htmlFor="deriv-demo-token" className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <KeyRound className="w-3.5 h-3.5 text-teal-400" />
                <span>Jeton API Compte Démo (Optionnel)</span>
              </span>
              <span className="text-[10px] text-slate-500">Pour basculer Réel / Démo</span>
            </label>
            <div className="relative">
              <input
                id="deriv-demo-token"
                type={showDemoToken ? 'text' : 'password'}
                value={demoTokenInput}
                onChange={(e) => setDemoTokenInput(e.target.value)}
                placeholder="Optionnel : collez un jeton API Compte Démo"
                autoComplete="off"
                spellCheck={false}
                className="w-full bg-[#060B16] border border-[#1A2942] focus:border-teal-400 rounded-xl pl-3.5 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none font-mono transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowDemoToken((v) => !v)}
                aria-label={showDemoToken ? 'Masquer le jeton démo' : 'Afficher le jeton démo'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                {showDemoToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}

          {/* Filtre Anti-Corrélation & Multi-Positions */}
          <div className="p-4 rounded-2xl bg-[#060B16] border border-amber-500/30 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold text-white uppercase tracking-wide">
                  Protection Corrélation &amp; Multi-Positions
                </span>
              </div>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                riskConfig.correlationShieldMode === 'OFF'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : riskConfig.correlationShieldMode === 'WARN_ONLY'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}>
                {riskConfig.correlationShieldMode === 'OFF' ? 'Mode Libre (Actif)' : riskConfig.correlationShieldMode === 'WARN_ONLY' ? 'Avertissement' : 'Strict'}
              </span>
            </div>

            <p className="text-[11px] text-slate-300 leading-relaxed">
              Contrôlez les règles de gestion du risque entre marchés corrélés (ex: <strong>1HZ100V</strong>, <strong>R_100</strong>, devises USD, etc.).
            </p>

            {/* Mode selection buttons */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">Bouclier Anti-Corrélation</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    derivClient.setCorrelationShieldMode('OFF');
                    setRiskConfigState(derivClient.getRiskConfig());
                    setSavedNotice('Bouclier désactivé : vous pouvez trader 1HZ100V et vos actifs sans aucun blocage.');
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    riskConfig.correlationShieldMode === 'OFF'
                      ? 'bg-emerald-500/20 border-emerald-500 text-white shadow'
                      : 'bg-[#0B101B] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="font-bold flex items-center justify-between">
                    <span>Libre (Off)</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Recommandé</span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">Aucun blocage de corrélation</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    derivClient.setCorrelationShieldMode('WARN_ONLY');
                    setRiskConfigState(derivClient.getRiskConfig());
                    setSavedNotice('Mode avertissement activé : alerte informative dans le journal sans bloquer l\'ordre.');
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    riskConfig.correlationShieldMode === 'WARN_ONLY'
                      ? 'bg-amber-500/20 border-amber-500 text-white shadow'
                      : 'bg-[#0B101B] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="font-bold">Avertissement</div>
                  <div className="text-[10px] text-slate-400 mt-1">Notification sans bloquer le trade</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    derivClient.setCorrelationShieldMode('BLOCK');
                    setRiskConfigState(derivClient.getRiskConfig());
                    setSavedNotice('Mode strict : les ordres avec corrélation forte sont bloqués.');
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    riskConfig.correlationShieldMode === 'BLOCK'
                      ? 'bg-rose-500/20 border-rose-500 text-white shadow'
                      : 'bg-[#0B101B] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="font-bold">Strict</div>
                  <div className="text-[10px] text-slate-400 mt-1">Bloque si actif corrélé ouvert</div>
                </button>
              </div>
            </div>

            {/* Toggle multi-positions on same market */}
            <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white">Cumul de positions sur le même actif (1HZ100V, etc.)</div>
                <div className="text-[10px] text-slate-400">
                  Permet de placer plusieurs ordres simultanés sur le même marché sans attendre la clôture.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !riskConfig.allowMultiPositionsSameMarket;
                  derivClient.setAllowMultiPositionsSameMarket(next);
                  setRiskConfigState(derivClient.getRiskConfig());
                  setSavedNotice(next ? 'Multi-positions autorisé sur le même actif.' : 'Multi-positions désactivé (1 ordre max par actif).');
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  riskConfig.allowMultiPositionsSameMarket ? 'bg-emerald-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    riskConfig.allowMultiPositionsSameMarket ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#060B16] border border-[#1A2942] flex items-start gap-2.5 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Vos identifiants Deriv restent stockés localement sur votre appareil et communiquent directement avec les serveurs officiels Deriv via WebSocket sécurisé.
            </span>
          </div>

          {/* Activity Logs */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
              <span>Journal de connexion Deriv</span>
              <span className="text-[10px] text-teal-400 font-mono">{status}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#060B16] border border-[#1A2942] font-mono text-[10px] space-y-1 max-h-24 overflow-y-auto">
              {recentLogs.length > 0 ? (
                recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`truncate ${
                      log.level === 'error'
                        ? 'text-rose-300'
                        : log.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-slate-400'
                    }`}
                  >
                    <span className="text-slate-600">{new Date(log.ts * 1000).toLocaleTimeString()}</span> · {log.message}
                  </div>
                ))
              ) : (
                <div className="text-slate-600 italic">En attente de connexion Deriv…</div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#1A2942]">
            {hasStoredToken ? (
              <button
                type="button"
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>Déconnecter</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Connecter le compte Deriv</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

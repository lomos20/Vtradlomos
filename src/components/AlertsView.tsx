import React, {useEffect, useState} from 'react';
import {
  AlarmClock,
  Archive,
  ArrowRight,
  Bell,
  Check,
  Copy,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {AlarmCondition, AssetSymbol, MarketAlert, PriceAlarm} from '../../shared/types';
import {formatLocalTime, formatPrice} from '../utils/formatters';
import {
  copyToClipboard,
  formatAlertSignalText,
  requestWebNotificationPermission,
  triggerAlertFeedback,
  triggerSignalBell,
} from '../utils/notify';

export interface RecentSignalFeedItem {
  id: string;
  targetId?: string;
  sourceSymbol?: string;
  authorUid?: string;
  isSubscribed?: boolean;
  source: 'AI_SOCIAL' | 'PUBLIC_CHAT' | 'MARKET_ALERT';
  title: string;
  symbol: string;
  action: 'BUY' | 'SELL' | 'NEUTRE';
  winRateOrScore: string;
  summary: string;
  createdAt: number;
}

interface AlertsViewProps {
  alerts: MarketAlert[];
  alarms: PriceAlarm[];
  recentSignals?: RecentSignalFeedItem[];
  highlightedAlertId?: string | null;
  currentPrices: Partial<Record<AssetSymbol, number>>;
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  onToggleSound: () => void;
  onToggleVibrate: () => void;
  onScanNow: () => Promise<void>;
  onUpdateStatus: (id: string, status: MarketAlert['status']) => Promise<void>;
  onCreateAlarm: (symbol: AssetSymbol, condition: AlarmCondition, targetValue: number, note: string) => Promise<void>;
  onToggleAlarm: (id: string, enabled: boolean) => Promise<void>;
  onAckAlarm: (id: string) => Promise<void>;
  onDeleteAlarm: (id: string) => Promise<void>;
  onOpenSourceTab?: (source: RecentSignalFeedItem['source']) => void;
  onViewSignal?: (sig: RecentSignalFeedItem) => void;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  alerts,
  alarms,
  recentSignals = [],
  highlightedAlertId = null,
  currentPrices,
  soundEnabled,
  vibrateEnabled,
  onToggleSound,
  onToggleVibrate,
  onScanNow,
  onUpdateStatus,
  onCreateAlarm,
  onToggleAlarm,
  onAckAlarm,
  onDeleteAlarm,
  onOpenSourceTab,
  onViewSignal,
}) => {
  const [tab, setTab] = useState<'ALL' | MarketAlert['status']>('ACTIVE');
  const [assetFilter, setAssetFilter] = useState<'ALL' | AssetSymbol>('ALL');
  const [recentScope, setRecentScope] = useState<'ALL' | 'SUBSCRIBED'>('ALL');
  const [scanning, setScanning] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [focusedAlertId, setFocusedAlertId] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (!highlightedAlertId) return;
    const cleanId = highlightedAlertId.replace(/^alert_/, '');
    setTab('ALL');
    setAssetFilter('ALL');
    setFocusedAlertId(cleanId);
    const tScroll = setTimeout(() => {
      const el = document.querySelector(`[data-alert-id="${CSS.escape(cleanId)}"]`);
      if (el) el.scrollIntoView({behavior: 'smooth', block: 'center'});
    }, 140);
    const tClear = setTimeout(() => setFocusedAlertId(null), 6500);
    return () => {
      clearTimeout(tScroll);
      clearTimeout(tClear);
    };
  }, [highlightedAlertId]);

  // Alarm creation form state
  const [alarmSymbol, setAlarmSymbol] = useState<AssetSymbol>('BTCUSD');
  const [alarmCondition, setAlarmCondition] = useState<AlarmCondition>('PRICE_ABOVE');
  const [alarmTarget, setAlarmTarget] = useState<string>('');
  const [alarmNote, setAlarmNote] = useState<string>('');
  const [alarmSubmitting, setAlarmSubmitting] = useState(false);

  const filtered = alerts.filter((a) => {
    if (tab !== 'ALL' && a.status !== tab) return false;
    if (assetFilter !== 'ALL' && a.symbol !== assetFilter) return false;
    return true;
  });

  const handleScan = async () => {
    setScanning(true);
    try {
      await onScanNow();
      triggerAlertFeedback(soundEnabled, vibrateEnabled);
    } finally {
      setScanning(false);
    }
  };

  const handleEnablePush = async () => {
    const res = await requestWebNotificationPermission();
    setNotifPerm(res);
  };

  const handleCopyAlert = async (al: MarketAlert) => {
    const ok = await copyToClipboard(formatAlertSignalText(al));
    if (ok) {
      setCopiedId(al.id);
      setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleAddAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(alarmTarget);
    if (!Number.isFinite(num) || num <= 0) return;
    setAlarmSubmitting(true);
    try {
      await onCreateAlarm(alarmSymbol, alarmCondition, num, alarmNote.trim());
      setAlarmTarget('');
      setAlarmNote('');
    } finally {
      setAlarmSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Notification Controls */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-white">Alertes & Alarmes Prix / Concordance</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Une alerte n’est jamais un ordre d’achat ou de vente. Le score 80/100 indique un seuil de concordance des critères, pas une garantie de réussite.
            </p>
          </div>
          <button
            type="button"
            onClick={handleScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 min-h-[44px] disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Analyse…' : 'Scanner les marchés'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1A2942]">
          <button
            type="button"
            onClick={onToggleSound}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] border ${
              soundEnabled ? 'bg-teal-500/15 border-teal-500/40 text-teal-300' : 'bg-[#0A1324] border-[#1A2942] text-slate-400'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            Son {soundEnabled ? 'activé' : 'coupé'}
          </button>

          <button
            type="button"
            onClick={onToggleVibrate}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] border ${
              vibrateEnabled ? 'bg-teal-500/15 border-teal-500/40 text-teal-300' : 'bg-[#0A1324] border-[#1A2942] text-slate-400'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Vibration {vibrateEnabled ? 'activée' : 'coupée'}
          </button>

          {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnablePush}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] bg-[#0A1324] border border-[#1A2942] text-slate-300 hover:text-white"
            >
              <Bell className="w-3.5 h-3.5" />
              Autoriser notifications
            </button>
          )}

          <button
            type="button"
            onClick={() => triggerSignalBell(true, vibrateEnabled, true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] bg-[#0A1324] border border-[#1A2942] hover:border-teal-500/40 text-teal-300 cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5" />
            Tester la sonnerie signal
          </button>
        </div>
      </section>

      {/* Live Recent Signals Feed (All Sources + Dedicated Subscriptions Filter) */}
      {recentSignals.length > 0 && (() => {
        const subOnlyCount = recentSignals.filter((s) => s.isSubscribed).length;
        const shownRecent =
          recentScope === 'SUBSCRIBED' ? recentSignals.filter((s) => s.isSubscribed) : recentSignals;
        return (
          <section className="rounded-2xl bg-[#0D1829] border border-teal-500/30 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-teal-400" />
                <h2 className="text-sm font-semibold text-white">
                  Signaux Récents en Direct ({shownRecent.length})
                </h2>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRecentScope('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    recentScope === 'ALL'
                      ? 'bg-teal-500 text-slate-950'
                      : 'bg-[#070A10] border border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  Tous ({recentSignals.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecentScope('SUBSCRIBED')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    recentScope === 'SUBSCRIBED'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-[#070A10] border border-slate-800 text-amber-300 hover:border-amber-400/40'
                  }`}
                >
                  Abonnements ({subOnlyCount})
                </button>
              </div>
            </div>

            {shownRecent.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#070A10] border border-slate-800 text-xs text-slate-400">
                Aucun signal récent provenant de vos abonnements pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {shownRecent.slice(0, 12).map((sig) => (
                  <div
                    key={sig.id}
                    className={`text-left p-3.5 rounded-xl bg-[#070A10] border transition-colors flex flex-col justify-between gap-2.5 ${
                      sig.isSubscribed
                        ? 'border-amber-400/50 hover:border-amber-300'
                        : 'border-white/10 hover:border-teal-500/50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-mono">
                        <span className="font-bold text-white flex items-center gap-1">
                          {sig.isSubscribed && <Bell className="w-3 h-3 text-amber-400" />}
                          <span>{sig.symbol}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            sig.action === 'BUY'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : sig.action === 'SELL'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {sig.action} · {sig.winRateOrScore}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium text-teal-300 truncate">{sig.title}</div>
                      <p className="text-[11px] text-slate-400 line-clamp-2">{sig.summary}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                      <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                        {new Date(sig.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => (onViewSignal ? onViewSignal(sig) : onOpenSourceTab?.(sig.source))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-[11px] cursor-pointer transition-colors"
                      >
                        <span>Voir le signal</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Custom Price & Concordance Alarm Manager */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlarmClock className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold text-white">Alarmes personnalisées (Prix & Concordance)</h2>
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
            Actives : {alarms.filter((a) => a.enabled).length}
          </span>
        </div>

        <form onSubmit={handleAddAlarm} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <select
            value={alarmSymbol}
            onChange={(e) => setAlarmSymbol(e.target.value as AssetSymbol)}
            className="px-3 py-2 rounded-xl bg-[#0A1324] border border-[#1A2942] text-xs font-semibold text-white min-h-[44px]"
          >
            <option value="BTCUSD">BTCUSD (Bitcoin)</option>
            <option value="XAUUSD">XAUUSD (Or)</option>
            <option value="EURUSD">EURUSD (Forex)</option>
            <option value="frxGBPUSD">GBPUSD (Forex)</option>
            <option value="frxUSDJPY">USDJPY (Forex)</option>
            <option value="cryETHUSD">ETHUSD (Crypto)</option>
            <option value="OTC_NDX">US Tech 100 (Nasdaq)</option>
            <option value="OTC_SPC">US 500 (S&amp;P 500)</option>
            <option value="R_100">Volatility 100</option>
            <option value="R_75">Volatility 75</option>
            <option value="BOOM1000">Boom 1000</option>
            <option value="CRASH1000">Crash 1000</option>
          </select>

          <select
            value={alarmCondition}
            onChange={(e) => setAlarmCondition(e.target.value as AlarmCondition)}
            className="px-3 py-2 rounded-xl bg-[#0A1324] border border-[#1A2942] text-xs text-slate-200 min-h-[44px]"
          >
            <option value="PRICE_ABOVE">Prix ≥ Cible</option>
            <option value="PRICE_BELOW">Prix ≤ Cible</option>
            <option value="CONCORDANCE_ABOVE">Concordance ≥ /100</option>
          </select>

          <input
            type="number"
            step="any"
            required
            value={alarmTarget}
            onChange={(e) => setAlarmTarget(e.target.value)}
            placeholder={
              alarmCondition === 'CONCORDANCE_ABOVE'
                ? 'Score (ex: 80)'
                : currentPrices[alarmSymbol]
                  ? `Actuel: ${formatPrice(alarmSymbol, currentPrices[alarmSymbol])}`
                  : 'Prix cible'
            }
            className="px-3 py-2 rounded-xl bg-[#0A1324] border border-[#1A2942] text-xs font-mono tabular-nums text-white placeholder:text-slate-500 min-h-[44px]"
          />

          <input
            type="text"
            value={alarmNote}
            onChange={(e) => setAlarmNote(e.target.value)}
            placeholder="Note (ex: Cassure H1)"
            className="px-3 py-2 rounded-xl bg-[#0A1324] border border-[#1A2942] text-xs text-white placeholder:text-slate-500 min-h-[44px]"
          />

          <button
            type="submit"
            disabled={alarmSubmitting}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs min-h-[44px] disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            Créer alarme
          </button>
        </form>

        {alarms.length > 0 && (
          <div className="divide-y divide-[#1A2942] pt-2 border-t border-[#1A2942]">
            {alarms.map((alm) => {
              const isTriggered = alm.triggeredAt !== null && !alm.acknowledged;
              const condLabel =
                alm.condition === 'PRICE_ABOVE'
                  ? 'Prix ≥'
                  : alm.condition === 'PRICE_BELOW'
                    ? 'Prix ≤'
                    : 'Concordance ≥';
              return (
                <div key={alm.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-white font-semibold">{alm.symbol}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-teal-400 font-mono tabular-nums">
                        {condLabel}{' '}
                        {alm.condition === 'CONCORDANCE_ABOVE'
                          ? `${alm.targetValue}/100`
                          : formatPrice(alm.symbol, alm.targetValue)}
                      </span>
                      {isTriggered && (
                        <span className="text-rose-400 font-semibold">DÉCLENCHÉE</span>
                      )}
                      {!isTriggered && alm.triggeredAt !== null && (
                        <span className="text-slate-500">Acquittée</span>
                      )}
                    </div>
                    {alm.note && <div className="text-[11px] text-slate-400">{alm.note}</div>}
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Créée {formatLocalTime(alm.createdAt)}
                      {alm.triggeredAt ? ` · Déclenchée ${formatLocalTime(alm.triggeredAt)}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isTriggered && (
                      <button
                        type="button"
                        onClick={() => onAckAlarm(alm.id)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs min-h-[36px]"
                      >
                        Couper alarme
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleAlarm(alm.id, !alm.enabled)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border min-h-[36px] ${
                        alm.enabled
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-[#0A1324] border-[#1A2942] text-slate-400'
                      }`}
                    >
                      {alm.enabled ? 'Active' : 'Réactiver'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAlarm(alm.id)}
                      aria-label="Supprimer alarme"
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-400 border border-[#1A2942] min-h-[36px] min-w-[36px] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 bg-[#0D1829] border border-[#1A2942] rounded-xl overflow-x-auto">
          {[
            {id: 'ACTIVE', label: 'Actives'},
            {id: 'PENDING_CONFIRMATION', label: 'En attente'},
            {id: 'ARCHIVED', label: 'Archivées'},
            {id: 'ALL', label: 'Toutes'},
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                tab === item.id ? 'bg-teal-500/20 text-teal-300' : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0D1829] border border-[#1A2942] rounded-xl overflow-x-auto max-w-full">
          {(['ALL', 'BTCUSD', 'XAUUSD', 'EURUSD', 'frxGBPUSD', 'frxUSDJPY', 'cryETHUSD', 'OTC_NDX', 'R_100', 'R_75', 'BOOM1000', 'CRASH1000'] as const).map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => setAssetFilter(sym)}
              className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                assetFilter === sym ? 'bg-slate-800 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {sym === 'ALL' ? 'Tous' : sym}
            </button>
          ))}
        </div>
      </div>

      {/* Alert List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-8 text-center">
          <p className="text-sm font-medium text-slate-300">Aucune alerte dans cette catégorie</p>
          <p className="text-xs text-slate-500 mt-1">
            Le moteur surveille automatiquement tous les actifs (Forex, Crypto, Or, Indices &amp; Synthétiques) en continu.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((al) => {
            const dirColor =
              al.direction === 'HAUSSIER'
                ? 'text-emerald-400'
                : al.direction === 'BAISSIER'
                  ? 'text-rose-400'
                  : 'text-amber-300';
            const copied = copiedId === al.id;
            const isFocused = focusedAlertId === al.id;
            return (
              <article
                key={al.id}
                data-alert-id={al.id}
                className={`rounded-2xl bg-[#0B101B] border p-4 space-y-3 transition-all ${
                  isFocused ? 'border-amber-400 signal-focus-ring' : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span className="text-white">{al.symbol}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-teal-400">{al.timeframe}</span>
                      <span className="text-slate-600">·</span>
                      <span className={dirColor}>{al.direction}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                      Score {al.concordanceScore}/100 · Observé {formatPrice(al.symbol, al.observedPrice)} · {formatLocalTime(al.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyAlert(al)}
                      aria-label="Copier signal"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 border border-[#1A2942] hover:border-teal-500/40 min-h-[38px]"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-teal-400" />}
                      {copied ? 'Copié' : 'Copier'}
                    </button>
                    {al.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(al.id, 'ARCHIVED')}
                        aria-label="Archiver alerte"
                        className="p-2 rounded-lg text-slate-400 hover:text-white border border-[#1A2942] min-h-[38px] min-w-[38px] flex items-center justify-center"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-200">{al.analysisBasis}</p>

                {al.entryPrice !== null && al.stopLoss !== null && (
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#1A2942] text-xs font-mono tabular-nums">
                    <div>
                      <div className="text-slate-400 font-sans">Entrée</div>
                      <div className="text-sky-300 font-semibold">{formatPrice(al.symbol, al.entryPrice)}</div>
                    </div>
                    <div>
                      <div className="text-slate-400 font-sans">Stop Loss</div>
                      <div className="text-rose-400 font-semibold">{formatPrice(al.symbol, al.stopLoss)}</div>
                    </div>
                    <div>
                      <div className="text-slate-400 font-sans">TP1 / TP2</div>
                      <div className="text-emerald-400 font-semibold">
                        {al.takeProfits[0] ? formatPrice(al.symbol, al.takeProfits[0].price) : '—'}
                        {al.takeProfits[1] ? ` / ${formatPrice(al.symbol, al.takeProfits[1].price)}` : ''}
                      </div>
                    </div>
                  </div>
                )}

                <div className="text-[11px] text-slate-400 space-y-1 pt-2 border-t border-[#1A2942]">
                  <div>
                    <span className="text-slate-300">Confirmation :</span> {al.confirmation}
                  </div>
                  <div>
                    <span className="text-slate-300">Invalidation :</span> {al.invalidation}
                  </div>
                  <div>Qualité flux : {al.dataQuality}</div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

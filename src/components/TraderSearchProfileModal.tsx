import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Award,
  BarChart3,
  Bell,
  BellOff,
  Bot,
  CheckCircle2,
  Flame,
  LineChart,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AssetSymbol,
  getStreakMilestoneInfo,
  MarketAssetCategory,
  TraderAssetPerformanceRow,
  TraderFullProfile,
  TraderProfileSignalItem,
  TraderSearchHit,
  TraderSubscription,
} from '../../shared/types';
import {aiSignalBroadcaster} from '../services/aiSignalBroadcaster';
import {CATEGORY_LABELS_FR} from '../utils/marketCatalog';
import {recordClientTrace} from '../utils/traceClient';

export interface ProfileModalSeed {
  uid: string;
  name?: string;
  type?: 'AI_BOT' | 'HUMAN';
}

interface TraderSearchProfileModalProps {
  open: boolean;
  initialProfile?: ProfileModalSeed | null;
  initialQuery?: string;
  subscriptions: TraderSubscription[];
  onClose: () => void;
  onToggleSubscribe: (target: {uid: string; name: string; type: 'AI_BOT' | 'HUMAN'; notifyAll?: boolean}) => Promise<void>;
  onToggleNotifyAll: (target: {uid: string; name: string; type: 'AI_BOT' | 'HUMAN'; notifyAll: boolean}) => Promise<void>;
  onOpenAssetChart?: (symbol: AssetSymbol) => void;
}

const CAT_FILTER_LABELS: Array<{id: 'ALL' | MarketAssetCategory; label: string}> = [
  {id: 'ALL', label: 'Tous actifs'},
  {id: 'SYNTHETIC', label: 'Synthétiques'},
  {id: 'FOREX', label: 'Forex'},
  {id: 'COMMODITIES', label: 'Matières Premières'},
  {id: 'CRYPTO', label: 'Crypto'},
  {id: 'INDICES', label: 'Indices'},
];

export function TraderSearchProfileModal({
  open,
  initialProfile = null,
  initialQuery = '',
  subscriptions,
  onClose,
  onToggleSubscribe,
  onToggleNotifyAll,
  onOpenAssetChart,
}: TraderSearchProfileModalProps) {
  const [query, setQuery] = useState(initialQuery);
  const [scopeTab, setScopeTab] = useState<'ALL' | 'SIGNALS' | 'HUMAN' | 'AI_BOT'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MarketAssetCategory>('ALL');

  const [traders, setTraders] = useState<TraderSearchHit[]>([]);
  const [signals, setSignals] = useState<TraderProfileSignalItem[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);

  const [activeProfileUid, setActiveProfileUid] = useState<string | null>(initialProfile?.uid || null);
  const [activeProfile, setActiveProfile] = useState<TraderFullProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [subBusyUid, setSubBusyUid] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialProfile?.uid) {
      setActiveProfileUid(initialProfile.uid);
    } else {
      setActiveProfileUid(null);
    }
    if (initialQuery) setQuery(initialQuery);
  }, [open, initialProfile?.uid, initialQuery]);

  const subscriptionMap = useMemo(() => {
    const map = new Map<string, TraderSubscription>();
    for (const s of subscriptions) map.set(s.targetUid, s);
    return map;
  }, [subscriptions]);

  const runSearch = useCallback(async () => {
    if (!open) return;
    setLoadingSearch(true);
    try {
      const apiType = scopeTab === 'SIGNALS' ? 'ALL' : scopeTab;
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      params.set('type', apiType);
      if (categoryFilter !== 'ALL') params.set('asset', categoryFilter);

      const res = await fetch(`/api/profiles/search?${params.toString()}`);
      const data = res.ok
        ? ((await res.json()) as {traders?: TraderSearchHit[]; signals?: TraderProfileSignalItem[]})
        : {traders: [], signals: []};

      // Merge live client-side AI broadcaster bots & active signals so nothing is ever missing
      const cleanQ = query.trim().toLowerCase();
      const botMap = new Map<string, TraderSearchHit>();
      for (const t of data.traders || []) {
        botMap.set(t.uid, t);
      }

      if (scopeTab === 'ALL' || scopeTab === 'AI_BOT') {
        for (const bot of aiSignalBroadcaster.getTrackRecords()) {
          const matchesQ =
            !cleanQ ||
            bot.name.toLowerCase().includes(cleanQ) ||
            bot.badge.toLowerCase().includes(cleanQ) ||
            bot.preferredSymbols.some((s) => s.toLowerCase().includes(cleanQ));
          if (!matchesQ) continue;
          if (!botMap.has(bot.uid)) {
            const total = Math.max(1, bot.totalTrades);
            const netPnl = Math.round(bot.totalPnLUsd);
            const turnover = Math.round(netPnl * 3.2 + total * 480);
            botMap.set(bot.uid, {
              uid: bot.uid,
              name: bot.name,
              type: 'AI_BOT',
              avatar: '🤖',
              badge: bot.badge,
              winRate: bot.winRatePct,
              totalTrades: total,
              currentWinStreak: bot.currentWinStreak,
              netMarginPct: Number(((netPnl / Math.max(1, turnover)) * 100).toFixed(1)),
              followersCount: bot.followers,
              categoriesCovered: ['SYNTHETIC', 'CRYPTO'],
              latestSymbol: bot.preferredSymbols[0],
            });
          }
        }
      }

      const sigMap = new Map<string, TraderProfileSignalItem>();
      for (const s of data.signals || []) {
        sigMap.set(s.id, s);
      }
      for (const live of aiSignalBroadcaster.getSignals()) {
        const matchesQ =
          !cleanQ ||
          live.symbol.toLowerCase().includes(cleanQ) ||
          live.displayName.toLowerCase().includes(cleanQ) ||
          live.traderName.toLowerCase().includes(cleanQ) ||
          live.rationale.toLowerCase().includes(cleanQ);
        if (!matchesQ) continue;
        if (!sigMap.has(live.id)) {
          sigMap.set(live.id, {
            id: live.id,
            source: 'PUBLIC_CHAT',
            traderUid: live.traderUid,
            traderName: live.traderName,
            traderType: 'AI_BOT',
            symbol: live.symbol,
            displayName: live.displayName,
            assetCategory: live.symbol.includes('BTC') || live.symbol.includes('ETH') ? 'CRYPTO' : 'SYNTHETIC',
            action: live.action,
            entryPrice: live.entryPrice,
            targetPrice: live.targetPrice,
            stopLoss: live.stopLoss,
            winRate: live.winRate,
            status: live.status === 'TARGET_HIT' ? 'TARGET_HIT' : live.status === 'STOP_HIT' ? 'STOP_HIT' : 'ACTIVE',
            content: live.rationale,
            createdAt: live.createdAt,
          });
        }
      }

      const filteredTraders = Array.from(botMap.values()).filter((t) => {
        if (scopeTab === 'AI_BOT' && t.type !== 'AI_BOT') return false;
        if (scopeTab === 'HUMAN' && t.type !== 'HUMAN') return false;
        return true;
      });
      const filteredSignals = Array.from(sigMap.values())
        .filter((s) => (categoryFilter === 'ALL' ? true : s.assetCategory === categoryFilter))
        .sort((a, b) => b.createdAt - a.createdAt);

      setTraders(filteredTraders);
      setSignals(filteredSignals);
    } catch {
      // keep existing
    } finally {
      setLoadingSearch(false);
    }
  }, [open, query, scopeTab, categoryFilter]);

  useEffect(() => {
    if (!open || activeProfileUid) return;
    const t = setTimeout(() => {
      void runSearch();
    }, 150);
    return () => clearTimeout(t);
  }, [open, activeProfileUid, runSearch]);

  const loadProfile = useCallback(
    async (uid: string, fallbackSeed?: ProfileModalSeed) => {
      setLoadingProfile(true);
      try {
        const res = await fetch(`/api/profiles/${encodeURIComponent(uid)}`);
        if (res.ok) {
          const data = (await res.json()) as {profile?: TraderFullProfile};
          if (data.profile) {
            // Augment AI bot history from live broadcaster if applicable
            const liveBotSigs = aiSignalBroadcaster.getSignalsForBot(uid);
            const existingIds = new Set(data.profile.pastSignals.map((s) => s.id));
            const extraSigs: TraderProfileSignalItem[] = liveBotSigs
              .filter((s) => !existingIds.has(s.id))
              .map((s) => ({
                id: s.id,
                source: 'PUBLIC_CHAT',
                traderUid: s.traderUid,
                traderName: s.traderName,
                traderType: 'AI_BOT',
                symbol: s.symbol,
                displayName: s.displayName,
                assetCategory: s.symbol.includes('BTC') || s.symbol.includes('ETH') ? 'CRYPTO' : 'SYNTHETIC',
                action: s.action,
                entryPrice: s.entryPrice,
                targetPrice: s.targetPrice,
                stopLoss: s.stopLoss,
                winRate: s.winRate,
                status: s.status === 'TARGET_HIT' ? 'TARGET_HIT' : s.status === 'STOP_HIT' ? 'STOP_HIT' : 'ACTIVE',
                content: s.rationale,
                createdAt: s.createdAt,
              }));
            setActiveProfile({
              ...data.profile,
              pastSignals: [...extraSigs, ...data.profile.pastSignals].sort((a, b) => b.createdAt - a.createdAt),
            });
            setLoadingProfile(false);
            return;
          }
        }

        // Local BotRecord fallback if server hasn't persisted dynamic Gen-V bot yet
        const localBot = aiSignalBroadcaster.getTrackRecord(uid);
        const liveBotSigs = aiSignalBroadcaster.getSignalsForBot(uid);
        if (localBot) {
          const total = Math.max(1, localBot.totalTrades || liveBotSigs.length);
          const netPnl = Math.round(localBot.totalPnLUsd || 1800);
          const turnover = Math.round(netPnl * 3.2 + total * 480);
          const netMarginPct = Number(((netPnl / Math.max(1, turnover)) * 100).toFixed(1));
          const assetMap = new Map<string, TraderAssetPerformanceRow>();
          for (const sym of localBot.preferredSymbols) {
            assetMap.set(sym, {
              symbol: sym,
              assetCategory: sym.includes('BTC') || sym.includes('ETH') ? 'CRYPTO' : 'SYNTHETIC',
              signalsCount: Math.max(3, Math.round(total / localBot.preferredSymbols.length)),
              winsCount: Math.max(2, Math.round(localBot.winsCount / localBot.preferredSymbols.length)),
              lossesCount: Math.max(0, Math.round(localBot.lossesCount / localBot.preferredSymbols.length)),
              winRatePct: localBot.winRatePct,
              avgRMultiple: '1:3.1',
              netMarginPct,
              netPnlUsd: Math.round(netPnl / localBot.preferredSymbols.length),
            });
          }
          setActiveProfile({
            uid: localBot.uid,
            name: localBot.name,
            type: 'AI_BOT',
            avatar: '🤖',
            badge: localBot.badge,
            strategySummary: `${localBot.style} · Formule : ${localBot.strategyFormula}`,
            winRate: localBot.winRatePct,
            profitFactor: localBot.profitFactor,
            totalTrades: total,
            wins: localBot.winsCount,
            losses: localBot.lossesCount,
            currentWinStreak: localBot.currentWinStreak,
            bestWinStreak: localBot.bestWinStreak,
            turnoverUsd: turnover,
            netProfitUsd: netPnl,
            netMarginPct,
            followersCount: localBot.followers,
            categoriesCovered: ['SYNTHETIC', 'CRYPTO'],
            assetBreakdown: Array.from(assetMap.values()),
            pastSignals: liveBotSigs.map((s) => ({
              id: s.id,
              source: 'PUBLIC_CHAT',
              traderUid: s.traderUid,
              traderName: s.traderName,
              traderType: 'AI_BOT',
              symbol: s.symbol,
              displayName: s.displayName,
              assetCategory: s.symbol.includes('BTC') || s.symbol.includes('ETH') ? 'CRYPTO' : 'SYNTHETIC',
              action: s.action,
              entryPrice: s.entryPrice,
              targetPrice: s.targetPrice,
              stopLoss: s.stopLoss,
              winRate: s.winRate,
              status: s.status === 'TARGET_HIT' ? 'TARGET_HIT' : s.status === 'STOP_HIT' ? 'STOP_HIT' : 'ACTIVE',
              content: s.rationale,
              createdAt: s.createdAt,
            })),
            isSubscribed: subscriptionMap.has(uid),
            notifyAll: subscriptionMap.get(uid)?.notifyAll ?? false,
          });
        } else if (fallbackSeed) {
          setActiveProfile({
            uid: fallbackSeed.uid,
            name: fallbackSeed.name || fallbackSeed.uid,
            type: fallbackSeed.type || 'HUMAN',
            avatar: fallbackSeed.type === 'AI_BOT' ? '🤖' : '👤',
            badge: fallbackSeed.type === 'AI_BOT' ? 'Agent IA Quantitatif' : 'Compte Réel Vérifié',
            strategySummary: 'Analyse multi-actifs en temps réel enregistrée dans le registre LomsTrade.',
            winRate: 88.0,
            profitFactor: 2.6,
            totalTrades: 0,
            wins: 0,
            losses: 0,
            currentWinStreak: 0,
            bestWinStreak: 0,
            turnoverUsd: 0,
            netProfitUsd: 0,
            netMarginPct: 0,
            followersCount: 1,
            categoriesCovered: ['CRYPTO', 'FOREX', 'COMMODITIES'],
            assetBreakdown: [],
            pastSignals: [],
            isSubscribed: subscriptionMap.has(uid),
            notifyAll: subscriptionMap.get(uid)?.notifyAll ?? false,
          });
        }
      } finally {
        setLoadingProfile(false);
      }
    },
    [subscriptionMap]
  );

  useEffect(() => {
    if (!open || !activeProfileUid) {
      setActiveProfile(null);
      return;
    }
    void loadProfile(activeProfileUid, initialProfile?.uid === activeProfileUid ? initialProfile : undefined);
    void recordClientTrace({
      category: 'NAVIGATION',
      action: 'CONSULTATION_PROFIL_TRADER',
      details: `Ouverture du profil ${activeProfileUid}`,
      severity: 'INFO',
    });
  }, [open, activeProfileUid, loadProfile, initialProfile]);

  if (!open) return null;

  const handleSubscribeClick = async (uid: string, name: string, type: 'AI_BOT' | 'HUMAN') => {
    setSubBusyUid(uid);
    try {
      await onToggleSubscribe({uid, name, type, notifyAll: true});
    } finally {
      setSubBusyUid(null);
    }
  };

  const handleNotifyToggle = async (uid: string, name: string, type: 'AI_BOT' | 'HUMAN', currentNotifyAll: boolean) => {
    setSubBusyUid(uid);
    try {
      await onToggleNotifyAll({uid, name, type, notifyAll: !currentNotifyAll});
    } finally {
      setSubBusyUid(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0B101B] border border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-5 py-4 bg-[#070A10] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            {activeProfileUid && (
              <button
                type="button"
                onClick={() => setActiveProfileUid(null)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Recherche</span>
              </button>
            )}
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-300">
                {activeProfileUid ? <Award className="w-5 h-5" /> : <Search className="w-5 h-5" />}
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-white tracking-tight">
                  {activeProfileUid
                    ? 'Profil Complet · Constitution de Performance & Historique'
                    : 'Explorateur · Signaux, Utilisateurs Réels & IA'}
                </h2>
                <p className="text-[11px] text-slate-400">
                  {activeProfileUid
                    ? 'Inspectez le tableau par actif, les suites d’affilée, les signaux passés et gérez votre abonnement.'
                    : 'Recherchez n’importe quel signal, trader réel ou bot IA et abonnez-vous pour recevoir ses alertes dédiées.'}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {!activeProfileUid ? (
            <>
              {/* Search & Filter Controls */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Rechercher un signal (BTCUSD, frxGBPUSD, XAUUSD, R_100…), un trader réel ou une IA…"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#070A10] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        {id: 'ALL', label: 'Tout'},
                        {id: 'SIGNALS', label: 'Signaux'},
                        {id: 'HUMAN', label: 'Utilisateurs Réels'},
                        {id: 'AI_BOT', label: 'IA'},
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setScopeTab(t.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          scopeTab === t.id
                            ? 'bg-teal-500 text-slate-950 font-bold'
                            : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Asset Category Filter Strip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {CAT_FILTER_LABELS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        categoryFilter === cat.id
                          ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                          : 'bg-[#070A10] border border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {loadingSearch && traders.length === 0 && signals.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">Recherche en direct…</div>
              ) : (
                <div className="space-y-6">
                  {/* Traders & IA Results */}
                  {scopeTab !== 'SIGNALS' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-teal-400" />
                          Utilisateurs Réels &amp; Intelligences Artificielles ({traders.length})
                        </h3>
                      </div>

                      {traders.length === 0 ? (
                        <div className="p-4 rounded-xl bg-[#070A10] border border-slate-800 text-xs text-slate-500">
                          Aucun trader ou agent IA ne correspond à votre recherche.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {traders.slice(0, 16).map((t) => {
                            const sub = subscriptionMap.get(t.uid);
                            const streak = getStreakMilestoneInfo(t.currentWinStreak);
                            const isBusy = subBusyUid === t.uid;
                            return (
                              <div
                                key={t.uid}
                                className="p-3.5 rounded-xl bg-[#070A10] border border-slate-800 hover:border-teal-500/40 transition-colors flex flex-col justify-between gap-3"
                              >
                                <div className="flex items-start justify-between gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => setActiveProfileUid(t.uid)}
                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer group"
                                  >
                                    <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-center text-lg shrink-0 overflow-hidden">
                                      {t.avatar.startsWith('http') ? (
                                        <img
                                          src={t.avatar}
                                          alt={t.name}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        t.avatar || (t.type === 'AI_BOT' ? '🤖' : '👤')
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-extrabold text-white group-hover:text-teal-300 truncate">
                                        {t.name}
                                      </div>
                                      <div className="text-[11px] text-slate-400 truncate">
                                        {t.type === 'AI_BOT' ? 'IA Quant' : 'Compte Réel'} · {t.badge}
                                      </div>
                                    </div>
                                  </button>
                                  <span className="text-xs font-mono font-extrabold text-emerald-400 tabular-nums shrink-0">
                                    {t.winRate.toFixed(1)}%
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 font-mono tabular-nums">
                                  <span>{t.totalTrades} trades</span>
                                  <span>Marge +{t.netMarginPct}%</span>
                                  {t.latestSymbol && <span className="text-teal-300">{t.latestSymbol}</span>}
                                  {t.currentWinStreak >= 3 && (
                                    <span className="text-amber-300">
                                      🔥 {t.currentWinStreak} suites ({streak.tierLabel})
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                                  <button
                                    type="button"
                                    onClick={() => setActiveProfileUid(t.uid)}
                                    className="text-[11px] font-bold text-teal-300 hover:text-teal-200 flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>Visiter le profil</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </button>

                                  <div className="flex items-center gap-1.5">
                                    {sub && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleNotifyToggle(t.uid, t.name, t.type, sub.notifyAll)}
                                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                          sub.notifyAll
                                            ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                                            : 'bg-slate-900 border-slate-700 text-slate-400'
                                        }`}
                                        title={sub.notifyAll ? 'Toutes notifications actives' : 'Notifications en sourdine'}
                                      >
                                        {sub.notifyAll ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
                                        <span>{sub.notifyAll ? 'Alertes ON' : 'Muet'}</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleSubscribeClick(t.uid, t.name, t.type)}
                                      className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer ${
                                        sub
                                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-rose-950/50 hover:border-rose-500/40 hover:text-rose-300'
                                          : 'bg-teal-500 hover:bg-teal-400 border-teal-400 text-slate-950'
                                      }`}
                                    >
                                      {sub ? <CheckCircle2 className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                                      <span>{sub ? 'Abonné' : "S'abonner"}</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Signals Results */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
                      Signaux &amp; Prévisions Trouvés ({signals.length})
                    </h3>

                    {signals.length === 0 ? (
                      <div className="p-4 rounded-xl bg-[#070A10] border border-slate-800 text-xs text-slate-500">
                        Aucun signal ne correspond à ce filtre.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {signals.slice(0, 25).map((sig) => (
                          <div
                            key={sig.id}
                            className="p-3 rounded-xl bg-[#070A10] border border-slate-800 hover:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 font-mono">
                                <span className="font-extrabold text-white">{sig.symbol}</span>
                                <span className="text-[11px] text-slate-400">
                                  {CATEGORY_LABELS_FR[sig.assetCategory] || sig.assetCategory}
                                </span>
                                <span
                                  className={`font-bold text-[11px] ${
                                    sig.action === 'BUY'
                                      ? 'text-emerald-400'
                                      : sig.action === 'SELL'
                                        ? 'text-rose-400'
                                        : 'text-slate-300'
                                  }`}
                                >
                                  {sig.action}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {new Date(sig.createdAt).toLocaleString('fr-FR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-300 line-clamp-2">{sig.content}</p>
                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono tabular-nums">
                                {sig.traderUid && sig.traderName && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveProfileUid(sig.traderUid!)}
                                    className="text-teal-300 hover:underline font-semibold cursor-pointer"
                                  >
                                    Par {sig.traderName}
                                  </button>
                                )}
                                {sig.entryPrice !== null && <span>Entrée {sig.entryPrice}</span>}
                                {sig.targetPrice !== null && <span className="text-emerald-400">TP {sig.targetPrice}</span>}
                                {sig.stopLoss !== null && <span className="text-rose-400">SL {sig.stopLoss}</span>}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[11px] font-mono font-bold ${
                                  sig.status === 'TARGET_HIT'
                                    ? 'text-emerald-400'
                                    : sig.status === 'STOP_HIT'
                                      ? 'text-rose-400'
                                      : 'text-amber-300'
                                }`}
                              >
                                {sig.status === 'TARGET_HIT'
                                  ? 'Gagné'
                                  : sig.status === 'STOP_HIT'
                                    ? 'Perdu'
                                    : sig.status === 'ACTIVE'
                                      ? 'Actif'
                                      : 'Publié'}
                              </span>
                              {onOpenAssetChart && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenAssetChart(sig.symbol);
                                    onClose();
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-teal-500/20 border border-slate-700 hover:border-teal-500/40 text-[11px] font-semibold text-teal-300 flex items-center gap-1 cursor-pointer"
                                >
                                  <LineChart className="w-3.5 h-3.5" />
                                  <span>Graphique</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : loadingProfile || !activeProfile ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Chargement complet du profil et du tableau de performance…
            </div>
          ) : (
            (() => {
              const sub = subscriptionMap.get(activeProfile.uid);
              const streakInfo = getStreakMilestoneInfo(activeProfile.currentWinStreak);
              const isBusy = subBusyUid === activeProfile.uid;

              return (
                <div className="space-y-5">
                  {/* Profile Identity & Subscription Header */}
                  <div className="p-5 rounded-2xl bg-[#070A10] border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-14 h-14 rounded-2xl bg-slate-900 border border-teal-500/30 flex items-center justify-center text-2xl shrink-0 overflow-hidden">
                        {activeProfile.avatar.startsWith('http') ? (
                          <img
                            src={activeProfile.avatar}
                            alt={activeProfile.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          activeProfile.avatar || (activeProfile.type === 'AI_BOT' ? '🤖' : '👤')
                        )}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-extrabold text-white">{activeProfile.name}</h3>
                          <span className="text-xs font-mono text-teal-300">
                            {activeProfile.type === 'AI_BOT' ? 'IA Quantitative' : 'Utilisateur Réel'}
                          </span>
                          {activeProfile.currentWinStreak >= 3 && (
                            <span className="text-xs font-mono text-amber-300 flex items-center gap-1">
                              <Flame className="w-3.5 h-3.5" />
                              {activeProfile.currentWinStreak} suites · {streakInfo.tierLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300">{activeProfile.badge}</p>
                        <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
                          {activeProfile.strategySummary}
                        </p>
                      </div>
                    </div>

                    {/* Subscription & Notify All Controls */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSubscribeClick(activeProfile.uid, activeProfile.name, activeProfile.type)}
                        className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                          sub
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-rose-950/50 hover:border-rose-500/40 hover:text-rose-300'
                            : 'bg-teal-500 hover:bg-teal-400 border-teal-400 text-slate-950'
                        }`}
                      >
                        {sub ? <CheckCircle2 className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                        <span>{sub ? 'Abonné (Se désabonner)' : "S'abonner à ce profil"}</span>
                      </button>

                      {sub && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleNotifyToggle(activeProfile.uid, activeProfile.name, activeProfile.type, sub.notifyAll)
                          }
                          className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors ${
                            sub.notifyAll
                              ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                              : 'bg-slate-900 border-slate-700 text-slate-300'
                          }`}
                        >
                          {sub.notifyAll ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                          <span>{sub.notifyAll ? 'Toutes notifications activées 🔔' : 'Activer toutes notifications'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Performance Constitution Breakdown */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#070A10] border border-slate-800 space-y-1">
                      <div className="text-[11px] text-slate-400">Taux de réussite</div>
                      <div className="text-xl font-extrabold font-mono text-emerald-400 tabular-nums">
                        {activeProfile.winRate.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {activeProfile.wins} gains · {activeProfile.losses} pertes ({activeProfile.totalTrades} total)
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#070A10] border border-slate-800 space-y-1">
                      <div className="text-[11px] text-slate-400">Profit Factor &amp; Marge</div>
                      <div className="text-xl font-extrabold font-mono text-teal-300 tabular-nums">
                        {activeProfile.profitFactor.toFixed(2)}x
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Marge nette +{activeProfile.netMarginPct}% · CA ${activeProfile.turnoverUsd.toLocaleString('fr-FR')}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#070A10] border border-slate-800 space-y-1">
                      <div className="text-[11px] text-slate-400">Performance Nette Cumulée</div>
                      <div className="text-xl font-extrabold font-mono text-white tabular-nums">
                        +${activeProfile.netProfitUsd.toLocaleString('fr-FR')}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {activeProfile.followersCount.toLocaleString('fr-FR')} abonnés suivent ce profil
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#070A10] border border-slate-800 space-y-1">
                      <div className="text-[11px] text-slate-400">Suites d’affilée</div>
                      <div className="text-xl font-extrabold font-mono text-amber-300 tabular-nums">
                        {activeProfile.currentWinStreak}W
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Record historique : {activeProfile.bestWinStreak} suites · {streakInfo.tierLabel}
                      </div>
                    </div>
                  </div>

                  {/* Asset-by-Asset Performance Table */}
                  <div className="rounded-2xl bg-[#070A10] border border-slate-800 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <Activity className="w-4 h-4 text-teal-400" />
                        Tableau de Performance par Actif ({activeProfile.assetBreakdown.length})
                      </h4>
                    </div>
                    {activeProfile.assetBreakdown.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">Aucune donnée ventilée par actif pour le moment.</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-950/60 text-slate-400 text-[11px] uppercase">
                            <tr>
                              <th className="px-4 py-2.5">Actif</th>
                              <th className="px-4 py-2.5">Catégorie</th>
                              <th className="px-4 py-2.5 text-right">Signaux</th>
                              <th className="px-4 py-2.5 text-right">Gains / Pertes</th>
                              <th className="px-4 py-2.5 text-right">Réussite</th>
                              <th className="px-4 py-2.5 text-right">Net / Marge</th>
                              {onOpenAssetChart && <th className="px-4 py-2.5 text-right">Action</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                            {activeProfile.assetBreakdown.map((row) => (
                              <tr key={row.symbol} className="hover:bg-slate-900/50">
                                <td className="px-4 py-2.5 font-bold text-white">{row.symbol}</td>
                                <td className="px-4 py-2.5 font-sans text-slate-400">
                                  {CATEGORY_LABELS_FR[row.assetCategory] || row.assetCategory}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-300">{row.signalsCount}</td>
                                <td className="px-4 py-2.5 text-right">
                                  <span className="text-emerald-400">{row.winsCount}W</span> /{' '}
                                  <span className="text-rose-400">{row.lossesCount}L</span>
                                </td>
                                <td className="px-4 py-2.5 text-right font-bold text-teal-300">
                                  {row.winRatePct.toFixed(1)}%
                                </td>
                                <td className="px-4 py-2.5 text-right text-emerald-400">
                                  {typeof row.netPnlUsd === 'number'
                                    ? `+$${row.netPnlUsd.toLocaleString('fr-FR')}`
                                    : `+${row.netMarginPct}%`}
                                </td>
                                {onOpenAssetChart && (
                                  <td className="px-4 py-2.5 text-right font-sans">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onOpenAssetChart(row.symbol);
                                        onClose();
                                      }}
                                      className="text-[11px] font-bold text-teal-300 hover:text-teal-200 cursor-pointer"
                                    >
                                      Ouvrir graphique →
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Past & Active Signals History */}
                  <div className="rounded-2xl bg-[#070A10] border border-slate-800 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-amber-400" />
                        Signaux Publiés (Passés &amp; Actifs · {activeProfile.pastSignals.length})
                      </h4>
                    </div>
                    {activeProfile.pastSignals.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">Aucun signal enregistré dans l&apos;historique récent.</div>
                    ) : (
                      <div className="divide-y divide-slate-800/70 max-h-80 overflow-y-auto">
                        {activeProfile.pastSignals.map((sig) => (
                          <div
                            key={sig.id}
                            className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs hover:bg-slate-900/40"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 font-mono">
                                <span className="font-bold text-white">{sig.symbol}</span>
                                <span className="text-[11px] text-slate-400">
                                  {CATEGORY_LABELS_FR[sig.assetCategory] || sig.assetCategory}
                                </span>
                                <span
                                  className={`font-bold ${
                                    sig.action === 'BUY'
                                      ? 'text-emerald-400'
                                      : sig.action === 'SELL'
                                        ? 'text-rose-400'
                                        : 'text-slate-300'
                                  }`}
                                >
                                  {sig.action}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {new Date(sig.createdAt).toLocaleString('fr-FR', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-300">{sig.content}</p>
                            </div>

                            <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums shrink-0">
                              {sig.entryPrice !== null && (
                                <span className="text-slate-300">E: {sig.entryPrice}</span>
                              )}
                              {sig.targetPrice !== null && (
                                <span className="text-emerald-400">TP: {sig.targetPrice}</span>
                              )}
                              {sig.stopLoss !== null && (
                                <span className="text-rose-400">SL: {sig.stopLoss}</span>
                              )}
                              <span
                                className={`font-bold ${
                                  sig.status === 'TARGET_HIT'
                                    ? 'text-emerald-400'
                                    : sig.status === 'STOP_HIT'
                                      ? 'text-rose-400'
                                      : 'text-amber-300'
                                }`}
                              >
                                {sig.status === 'TARGET_HIT'
                                  ? 'Gagné'
                                  : sig.status === 'STOP_HIT'
                                    ? 'Perdu'
                                    : sig.status === 'ACTIVE'
                                      ? 'En cours'
                                      : 'Publié'}
                              </span>
                              {onOpenAssetChart && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenAssetChart(sig.symbol);
                                    onClose();
                                  }}
                                  className="text-teal-300 hover:underline font-sans font-bold cursor-pointer"
                                >
                                  Graphique
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}

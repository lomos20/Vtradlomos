import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity,
  AlarmClock,
  ArrowRight,
  Bell,
  BookOpen,
  Compass,
  Database,
  Download,
  Home,
  KeyRound,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Scissors,
  Search,
  TrendingDown,
  TrendingUp,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ActivityTraceRecord,
  AISynthesis,
  AlarmCondition,
  AssetSymbol,
  AutoTradeRecord,
  Candle,
  ForecastRecord,
  JournalAssetSummary,
  LiveTick,
  MacroEvent,
  MarketAlert,
  MT5ComparisonResult,
  NewsItem,
  PerformanceBucket,
  PerformanceTrendPoint,
  PriceAlarm,
  QuantitativePacket,
  StreamStatus,
  Timeframe,
  TraderSubscription,
} from '../shared/types';
import {AIAnalysisCard} from './components/AIAnalysisCard';
import {AlertsView, RecentSignalFeedItem} from './components/AlertsView';
import {AndroidAPKModal} from './components/AndroidAPKModal';
import {AutoTraderPanel} from './components/AutoTraderPanel';
import {CandlestickChart, ChartStakedPosition} from './components/CandlestickChart';
import {DerivAccountBar} from './components/DerivAccountBar';
import {DerivBotPanel} from './components/DerivBotPanel';
import {DerivSettingsModal} from './components/DerivSettingsModal';
import {DerivTradingTerminal} from './components/DerivTradingTerminal';
import {GuidedTourModal} from './components/GuidedTourModal';
import {JournalView} from './components/JournalView';
import {MarketOverviewCard} from './components/MarketOverviewCard';
import {NewsView} from './components/NewsView';
import {PublicLiveChatView} from './components/PublicLiveChatView';
import {QuickPositionsBanner, QuickPositionsCloserModal} from './components/QuickPositionsCloser';
import {ScenariosPanel} from './components/ScenariosPanel';
import {SocialTradingView} from './components/SocialTradingView';
import {ProfileModalSeed, TraderSearchProfileModal} from './components/TraderSearchProfileModal';
import {WelcomeTargetTab, WelcomeView} from './components/WelcomeView';
import {BacktestSimulatorModal} from './components/BacktestSimulatorModal';
import {MultiChannelAlertsModal} from './components/MultiChannelAlertsModal';
import {TradingTournamentsModal} from './components/TradingTournamentsModal';
import {IndicatorsConfigPanel, IndicatorToggles} from './components/IndicatorsConfigPanel';
import {RiskManagementPanel} from './components/RiskManagementPanel';
import {isCoreAssetSymbol, useClientDerivBridge} from './hooks/useClientDerivBridge';
import {useOnlineStatus, usePWAInstall} from './hooks/usePWAInstall';
import {aiSignalBroadcaster} from './services/aiSignalBroadcaster';
import {autonomousTrader, ActiveAutonomousPosition} from './services/autonomousTrader';
import {topLeadersCopyTrader} from './services/topLeadersCopyTrader';
import {derivClient, DerivDiscoveredSymbol, DerivOpenContract} from './services/derivWsClient';
import {auth, ensureVerifiedUserProfile} from './services/firebase';
import {AppSessionUser, authSession} from './services/authSession';
import {formatLocalTime, formatPrice} from './utils/formatters';
import {
  buildMarketCatalog,
  CATEGORY_LABELS_FR,
  MarketCategoryTab,
  normalizeToChartSymbol,
} from './utils/marketCatalog';
import {
  fetchSubscriptionsList,
  removeSubscriptionRemote,
  upsertSubscriptionRemote,
} from './services/subscriptionsClient';
import {startAlarmSiren, triggerAlertFeedback, triggerSignalBell} from './utils/notify';
import {recordClientTrace} from './utils/traceClient';
import {MultiTimeframeValidatorModal} from './components/MultiTimeframeValidatorModal';
import {getMarketSessionStatus} from './utils/marketHours';


type NavTab =
  | 'ACCUEIL'
  | 'MARCHE'
  | 'DERIV_TRADING'
  | 'SOCIAL_TRADING'
  | 'PUBLIC_CHAT'
  | 'ALERTES'
  | 'ACTUALITES'
  | 'JOURNAL';

const TF_GROUPS: Array<{label: string; items: Timeframe[]}> = [
  {label: 'Court', items: ['M1', 'M5', 'M15']},
  {label: 'Moyen', items: ['M45', 'H1']},
  {label: 'Long', items: ['H4', 'D1', 'W1']},
];

async function safeJsonFromResponse<T>(res: Response): Promise<{okJson: boolean; data: T | null; isHtml: boolean}> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const trimmed = text.trimStart();
  const looksLikeHtml = trimmed.startsWith('<') || (ct.includes('text/html') && !ct.includes('application/json'));
  if (looksLikeHtml || trimmed.length === 0) {
    return {okJson: false, data: null, isHtml: looksLikeHtml};
  }
  try {
    return {okJson: true, data: JSON.parse(text) as T, isHtml: false};
  } catch {
    return {okJson: false, data: null, isHtml: false};
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('ACCUEIL');
  const [symbol, setSymbol] = useState<AssetSymbol>('BTCUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');

  const [candles, setCandles] = useState<Candle[]>([]);
  const [packet, setPacket] = useState<QuantitativePacket | null>(null);
  const [mt5, setMt5] = useState<MT5ComparisonResult | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [liveTicks, setLiveTicks] = useState<Partial<Record<AssetSymbol, LiveTick>>>({});

  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const timeframeRef = useRef(timeframe);
  timeframeRef.current = timeframe;

  const [synthesis, setSynthesis] = useState<AISynthesis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [alerts, setAlerts] = useState<MarketAlert[]>([]);
  const [alarms, setAlarms] = useState<PriceAlarm[]>([]);
  const [ringingAlarm, setRingingAlarm] = useState<PriceAlarm | null>(null);
  const sirenStopRef = useRef<(() => void) | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [vibrateEnabled, setVibrateEnabled] = useState(true);

  // Unified global signal notifications & direct "Voir le signal" highlight target
  const [recentSignals, setRecentSignals] = useState<RecentSignalFeedItem[]>([]);
  const [unreadSignalCount, setUnreadSignalCount] = useState(0);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const [highlightedTarget, setHighlightedTarget] = useState<{
    source: RecentSignalFeedItem['source'];
    targetId: string;
    nonce: number;
  } | null>(null);

  // Real-time Audit Trail / Activity Traces
  const [activityTraces, setActivityTraces] = useState<ActivityTraceRecord[]>([]);
  const [topStreakRecord, setTopStreakRecord] = useState<number>(41);

  // Interactive Guided Tour & Trader/Signal Search Explorer
  const [tourOpen, setTourOpen] = useState(false);
  const [subscriptions, setSubscriptions] = useState<TraderSubscription[]>([]);
  const [notifDrawerScope, setNotifDrawerScope] = useState<'ALL' | 'SUBSCRIBED'>('ALL');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchInitialProfile, setSearchInitialProfile] = useState<ProfileModalSeed | null>(null);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const [backtestOpen, setBacktestOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [tournamentOpen, setTournamentOpen] = useState(false);
  const [mtfValidatorOpen, setMtfValidatorOpen] = useState(false);
  const [indicatorToggles, setIndicatorToggles] = useState<IndicatorToggles>({
    ichimoku: true,
    bollinger: true,
    stochasticRsi: false,
    macd: true,
  });

  const seenSignalIdsRef = useRef<Set<string>>(new Set());
  const aiBootstrappedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const vibrateEnabledRef = useRef(vibrateEnabled);
  vibrateEnabledRef.current = vibrateEnabled;

  const subscribedTargetUids = useMemo(() => subscriptions.map((s) => s.targetUid), [subscriptions]);
  const subscribedSet = useMemo(() => new Set(subscribedTargetUids), [subscribedTargetUids]);
  const subscribedNotifySet = useMemo(
    () => new Set(subscriptions.filter((s) => s.notifyAll).map((s) => s.targetUid)),
    [subscriptions]
  );
  const subscribedSetRef = useRef<Set<string>>(new Set());
  subscribedSetRef.current = subscribedSet;
  const subscribedNotifySetRef = useRef<Set<string>>(new Set());
  subscribedNotifySetRef.current = subscribedNotifySet;

  const navigateTab = useCallback(
    (nextTab: NavTab, traceReason?: string) => {
      setActiveTab((prev) => {
        if (prev !== nextTab) {
          void recordClientTrace({
            category: 'NAVIGATION',
            action: `Navigation vers ${nextTab}`,
            details: traceReason || `Passage de ${prev} à ${nextTab}`,
            symbol: symbolRef.current,
            severity: 'INFO',
          });
        }
        return nextTab;
      });
    },
    []
  );

  const handleViewSignal = useCallback((item: RecentSignalFeedItem) => {
    setNotifDrawerOpen(false);
    setUnreadSignalCount(0);

    const targetTab: NavTab =
      item.source === 'PUBLIC_CHAT'
        ? 'PUBLIC_CHAT'
        : item.source === 'MARKET_ALERT'
          ? 'ALERTES'
          : 'SOCIAL_TRADING';

    const cleanTargetId = item.targetId || item.id;
    setHighlightedTarget({
      source: item.source,
      targetId: cleanTargetId,
      nonce: Date.now(),
    });
    if (item.sourceSymbol && item.sourceSymbol !== 'CHAT') {
      setSymbol(normalizeToChartSymbol(item.sourceSymbol));
    }
    setActiveTab(targetTab);

    void recordClientTrace({
      category: 'SIGNAL',
      action: 'Ouverture directe signal (« Voir le signal »)',
      details: `${item.symbol} (${item.action}) · Source ${item.source} · Cible ${cleanTargetId}`,
      symbol: item.sourceSymbol || item.symbol,
      severity: 'INFO',
    });
  }, []);

  const handleViewSignalRef = useRef(handleViewSignal);
  handleViewSignalRef.current = handleViewSignal;

  const pushNewSignalNotification = useCallback((item: RecentSignalFeedItem, ringNow = true) => {
    if (seenSignalIdsRef.current.has(item.id)) return;
    seenSignalIdsRef.current.add(item.id);

    const isSubAuthor = Boolean(item.authorUid && subscribedSetRef.current.has(item.authorUid));
    const hasNotifyAll = Boolean(item.authorUid && subscribedNotifySetRef.current.has(item.authorUid));
    const enrichedItem: RecentSignalFeedItem = {
      ...item,
      isSubscribed: item.isSubscribed || isSubAuthor,
    };

    setRecentSignals((prev) => [enrichedItem, ...prev.filter((p) => p.id !== enrichedItem.id)].slice(0, 40));

    if (ringNow) {
      setUnreadSignalCount((c) => c + 1);
      triggerSignalBell(soundEnabledRef.current, vibrateEnabledRef.current, hasNotifyAll);
      if (
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          const prefix = enrichedItem.isSubscribed ? '[ABONNEMENT] ' : '';
          const notif = new Notification(`${prefix}LomsTrade AI · Nouveau Signal ${enrichedItem.symbol}`, {
            body: `${enrichedItem.action} (${enrichedItem.winRateOrScore}) — Cliquez pour voir le signal`,
          });
          notif.onclick = () => {
            window.focus();
            handleViewSignalRef.current(enrichedItem);
          };
        } catch {
          // ignore notification error
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!notifDrawerOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(event.target as Node)) {
        setNotifDrawerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifDrawerOpen]);

  useEffect(() => {
    const updateTopStreak = () => {
      const records = aiSignalBroadcaster.getTrackRecords();
      const maxS = records.reduce((mx, r) => Math.max(mx, r.currentWinStreak || 0, r.bestWinStreak || 0), 41);
      setTopStreakRecord(maxS);
    };
    updateTopStreak();

    const unsub = aiSignalBroadcaster.subscribe((sigs) => {
      updateTopStreak();
      if (!aiBootstrappedRef.current) {
        if (sigs.length > 0) {
          aiBootstrappedRef.current = true;
          for (const s of sigs.slice(0, 8)) {
            pushNewSignalNotification(
              {
                id: `ai_${s.id}`,
                targetId: s.id,
                sourceSymbol: s.symbol,
                authorUid: s.traderUid,
                source: 'AI_SOCIAL',
                title: `${s.traderName} · ${s.badgeLabel}`,
                symbol: s.displayName || s.symbol,
                action: s.action,
                winRateOrScore: `${s.winRate.toFixed(1)}%`,
                summary: s.rationale,
                createdAt: s.createdAt,
              },
              false
            );
          }
        }
        return;
      }

      for (const s of sigs) {
        if (s.status === 'ACTIVE') {
          const id = `ai_${s.id}`;
          if (!seenSignalIdsRef.current.has(id)) {
            pushNewSignalNotification(
              {
                id,
                targetId: s.id,
                sourceSymbol: s.symbol,
                authorUid: s.traderUid,
                source: 'AI_SOCIAL',
                title: `${s.traderName} · ${s.badgeLabel}`,
                symbol: s.displayName || s.symbol,
                action: s.action,
                winRateOrScore: `${s.winRate.toFixed(1)}%`,
                summary: s.rationale,
                createdAt: s.createdAt,
              },
              true
            );
          } else if (s.entryTimingStatus === 'RETEST_REOPENED') {
            const retestId = `retest_${s.id}_${Math.floor(Date.now() / 60000)}`;
            if (!seenSignalIdsRef.current.has(retestId)) {
              pushNewSignalNotification(
                {
                  id: retestId,
                  targetId: s.id,
                  sourceSymbol: s.symbol,
                  authorUid: s.traderUid,
                  source: 'AI_SOCIAL',
                  title: `Retest Réouvert · ${s.traderName}`,
                  symbol: s.displayName || s.symbol,
                  action: s.action,
                  winRateOrScore: `${s.winRate.toFixed(1)}%`,
                  summary: s.entryTimingMessage,
                  createdAt: Date.now(),
                },
                true
              );
            }
          }
        }
      }
    });
    return () => unsub();
  }, [pushNewSignalNotification]);

  const [news, setNews] = useState<NewsItem[]>([]);
  const [calendar, setCalendar] = useState<MacroEvent[]>([]);
  const [feedErrors, setFeedErrors] = useState<string[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);

  const [performance, setPerformance] = useState<PerformanceBucket[]>([]);
  const [trends, setTrends] = useState<Partial<Record<AssetSymbol, PerformanceTrendPoint[]>>>({});
  const [globalTrend, setGlobalTrend] = useState<PerformanceTrendPoint[]>([]);
  const [allAssetSummaries, setAllAssetSummaries] = useState<JournalAssetSummary[]>([]);
  const [journalAvailableSymbols, setJournalAvailableSymbols] = useState<string[]>([]);
  const [journalAutoTrades, setJournalAutoTrades] = useState<AutoTradeRecord[]>([]);
  const [forecasts, setForecasts] = useState<ForecastRecord[]>([]);
  const [analysesHistory, setAnalysesHistory] = useState<AISynthesis[]>([]);

  const [androidModalOpen, setAndroidModalOpen] = useState(false);
  const [derivSettingsModalOpen, setDerivSettingsModalOpen] = useState(false);
  const [positionsCloserOpen, setPositionsCloserOpen] = useState(false);
  const [derivAuthLive, setDerivAuthLive] = useState(() => derivClient.isLiveSyncedWithDeriv());
  const [derivAuthReal, setDerivAuthReal] = useState(() => derivClient.isRealAccount() && derivClient.isLiveSyncedWithDeriv());
  const [quickAlarmOpen, setQuickAlarmOpen] = useState(false);
  const [quickAlarmPrice, setQuickAlarmPrice] = useState('');
  const [quickAlarmCond, setQuickAlarmCond] = useState<AlarmCondition>('PRICE_ABOVE');
  const [derivSubView, setDerivSubView] = useState<'TERMINAL' | 'BOT'>('TERMINAL');

  useEffect(() => {
    const syncAuthBadge = () => {
      const live = derivClient.isLiveSyncedWithDeriv();
      setDerivAuthLive(live);
      setDerivAuthReal(live && derivClient.isRealAccount());
    };
    syncAuthBadge();
    const unsubStatus = derivClient.onStatusChange(syncAuthBadge);
    const unsubAuth = derivClient.onAuthChange(syncAuthBadge);
    return () => {
      unsubStatus();
      unsubAuth();
    };
  }, []);

  const [localClock, setLocalClock] = useState(() => Math.floor(Date.now() / 1000));

  const [discoveredSymbols, setDiscoveredSymbols] = useState<DerivDiscoveredSymbol[]>(() =>
    derivClient.getCachedDiscoveredSymbols()
  );
  const [marketCategory, setMarketCategory] = useState<MarketCategoryTab>('ALL');
  const [marketSearch, setMarketSearch] = useState('');
  const [derivOpenContracts, setDerivOpenContracts] = useState<DerivOpenContract[]>(() =>
    derivClient.getOpenContracts().filter((c) => c.is_sold === 0 && c.is_expired === 0)
  );
  const [botOpenPositions, setBotOpenPositions] = useState<ActiveAutonomousPosition[]>(
    () => autonomousTrader.getState().activePositions
  );
  const [backendOpenTrades, setBackendOpenTrades] = useState<AutoTradeRecord[]>([]);

  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const isOnline = useOnlineStatus();

  const [currentUser, setCurrentUser] = useState<AppSessionUser | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);

  const loadSubscriptions = useCallback(async (explicitUid?: string) => {
    try {
      const list = await fetchSubscriptionsList(explicitUid);
      setSubscriptions(list);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    const unsubscribe = authSession.subscribe((user) => {
      setCurrentUser(user);
      derivClient.syncWithFirebaseUser(user?.uid || null, user?.email || null);
      void loadSubscriptions(user?.uid);
      if (user) {
        if (user.firebaseUser) {
          void ensureVerifiedUserProfile(user.firebaseUser);
        }
        if (prevAuthUidRef.current !== user.uid) {
          prevAuthUidRef.current = user.uid;
          void recordClientTrace({
            category: 'AUTH_SECURITY',
            action: 'Session utilisateur authentifiée',
            details: `${user.email || user.displayName || user.uid} · Vérifié: ${user.emailVerified ? 'OUI' : 'NON'}`,
            severity: 'SECURITY',
          });
        }
      } else if (prevAuthUidRef.current) {
        prevAuthUidRef.current = null;
      }
    });
    return () => unsubscribe();
  }, [loadSubscriptions]);

  const handleToggleSubscribe = useCallback(
    async (target: {uid: string; name: string; type: 'AI_BOT' | 'HUMAN'; notifyAll?: boolean}) => {
      const exists = subscriptions.find((s) => s.targetUid === target.uid);
      if (exists) {
        const ok = await removeSubscriptionRemote(target.uid, currentUser?.uid);
        if (ok) {
          setSubscriptions((prev) => prev.filter((s) => s.targetUid !== target.uid));
          void recordClientTrace({
            category: 'SIGNAL',
            action: `Désabonnement · ${target.name}`,
            details: `Compte ${target.uid} retiré des abonnements`,
            severity: 'INFO',
          });
        }
      } else {
        const created = await upsertSubscriptionRemote({
          targetUid: target.uid,
          targetName: target.name,
          targetType: target.type,
          notifyAll: target.notifyAll ?? true,
          explicitUid: currentUser?.uid,
        });
        if (created) {
          setSubscriptions((prev) => [created, ...prev.filter((s) => s.targetUid !== created.targetUid)]);
          void recordClientTrace({
            category: 'SIGNAL',
            action: `Abonnement activé · ${target.name}`,
            details: `Notifications toutes alertes : ${(target.notifyAll ?? true) ? 'ACTIVÉES' : 'STANDARD'}`,
            severity: 'INFO',
          });
        }
      }
    },
    [subscriptions, currentUser?.uid]
  );

  const handleToggleNotifyAll = useCallback(
    async (target: {uid: string; name: string; type: 'AI_BOT' | 'HUMAN'; notifyAll: boolean}) => {
      const updated = await upsertSubscriptionRemote({
        targetUid: target.uid,
        targetName: target.name,
        targetType: target.type,
        notifyAll: target.notifyAll,
        explicitUid: currentUser?.uid,
      });
      if (updated) {
        setSubscriptions((prev) => [updated, ...prev.filter((s) => s.targetUid !== updated.targetUid)]);
        void recordClientTrace({
          category: 'SIGNAL',
          action: `Alertes ${target.notifyAll ? 'TOUTES ACTIVÉES' : 'Silencieuses'} · ${target.name}`,
          details: `Préférences notifications abonné mises à jour`,
          severity: 'INFO',
        });
      }
    },
    [currentUser?.uid]
  );

  const openSearchExplorer = useCallback((q = '') => {
    setSearchInitialProfile(null);
    setSearchInitialQuery(q);
    setSearchModalOpen(true);
    void recordClientTrace({
      category: 'NAVIGATION',
      action: 'Ouverture Explorateur Recherche & Profils',
      details: q ? `Recherche initiale : ${q}` : 'Consultation annuaire Signaux, Traders & IA',
      severity: 'INFO',
    });
  }, []);

  const openProfileModal = useCallback((seed: ProfileModalSeed) => {
    setSearchInitialProfile(seed);
    setSearchModalOpen(true);
    void recordClientTrace({
      category: 'NAVIGATION',
      action: `Consultation profil · ${seed.name || seed.uid}`,
      details: `Type ${seed.type || 'AUTO'} (${seed.uid})`,
      severity: 'INFO',
    });
  }, []);

  // Load initial persistent Activity Traces
  const loadTraces = useCallback(async () => {
    try {
      const res = await fetch('/api/traces?limit=150');
      if (!res.ok) return;
      const parsed = await safeJsonFromResponse<{traces: ActivityTraceRecord[]}>(res);
      if (parsed.okJson && parsed.data?.traces) {
        setActivityTraces(parsed.data.traces);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const loadOpenAutoTrades = useCallback(async () => {
    try {
      const res = await fetch('/api/auto-trade/trades');
      if (!res.ok) return;
      const parsed = await safeJsonFromResponse<{trades: AutoTradeRecord[]}>(res);
      if (parsed.okJson && parsed.data) {
        setBackendOpenTrades((parsed.data.trades || []).filter((t) => t.status === 'OPEN'));
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    derivClient.syncExternalOpenTrades(
      backendOpenTrades.map((t) => ({
        id: t.id,
        symbol: t.symbol,
        direction: t.direction,
      }))
    );
  }, [backendOpenTrades]);

  useEffect(() => {
    autonomousTrader.init();
    topLeadersCopyTrader.init();
    derivClient.fetchActiveSymbols().then(setDiscoveredSymbols).catch(() => undefined);
    loadOpenAutoTrades();
    loadTraces();

    const unsubDerivStatus = derivClient.onStatusChange((st) => {
      if (st === 'CONNECTED' || st === 'AUTHORIZED') {
        derivClient.fetchActiveSymbols().then(setDiscoveredSymbols).catch(() => undefined);
      }
    });
    const unsubContracts = derivClient.onOpenContractsChange((contracts) => {
      setDerivOpenContracts(contracts.filter((c) => c.is_sold === 0 && c.is_expired === 0));
    });
    const unsubBot = autonomousTrader.subscribe((state) => {
      setBotOpenPositions(state.activePositions);
      if (state.discoveredSymbols.length > 0) {
        setDiscoveredSymbols(state.discoveredSymbols);
      }
    });
    const onTradesUpdated = () => {
      loadOpenAutoTrades();
    };
    window.addEventListener('lomstrade:trades-updated', onTradesUpdated);

    const t = setInterval(() => setLocalClock(Math.floor(Date.now() / 1000)), 1000);
    const tradesPoll = setInterval(loadOpenAutoTrades, 8000);
    return () => {
      clearInterval(t);
      clearInterval(tradesPoll);
      unsubDerivStatus();
      unsubContracts();
      unsubBot();
      window.removeEventListener('lomstrade:trades-updated', onTradesUpdated);
    };
  }, [loadOpenAutoTrades, loadTraces]);

  const marketRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const customAnalyzeTimerRef = useRef<number>(0);

  const analyzeCustomMarket = useCallback(
    async (targetSym: string, targetTf: Timeframe, customCandles: Candle[]) => {
      if (customCandles.length === 0) return;
      try {
        const res = await fetch('/api/market/analyze-custom', {
          method: 'POST',
          headers: {'Content-Type': 'application/json', Accept: 'application/json'},
          body: JSON.stringify({symbol: targetSym, timeframe: targetTf, candles: customCandles}),
        });
        const parsed = await safeJsonFromResponse<{
          candles?: Candle[];
          packet?: QuantitativePacket;
          mt5?: MT5ComparisonResult;
          error?: string;
        }>(res);
        if (!parsed.okJson || !parsed.data || targetSym !== symbolRef.current || targetTf !== timeframeRef.current) {
          return;
        }
        if (targetTf === 'M45' && parsed.data.candles && parsed.data.candles.length > 0) {
          setCandles(parsed.data.candles);
        }
        if (parsed.data.packet) setPacket(parsed.data.packet);
        if (parsed.data.mt5) setMt5(parsed.data.mt5);
        setMarketError(null);
      } catch {
        // ignore transient custom analyze failure
      } finally {
        setMarketLoading(false);
      }
    },
    []
  );

  const loadMarket = useCallback(
    async (refresh = false, isAutoRetry = false) => {
      if (marketRetryTimerRef.current) {
        clearTimeout(marketRetryTimerRef.current);
        marketRetryTimerRef.current = null;
      }

      if (!isCoreAssetSymbol(symbol)) {
        setMarketError(null);
        if (candles.length > 0) {
          await analyzeCustomMarket(symbol, timeframe, candles);
        } else {
          setMarketLoading(true);
        }
        return;
      }

      setMarketLoading(true);
      try {
        const res = await fetch(
          `/api/market/analyze?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}${refresh ? '&refresh=1' : ''}`,
          {headers: {Accept: 'application/json'}}
        );
        const parsed = await safeJsonFromResponse<{
          candles?: Candle[];
          packet?: QuantitativePacket;
          mt5?: MT5ComparisonResult;
          error?: string;
        }>(res);

        if (!parsed.okJson || !parsed.data) {
          setMarketError('Reconnexion au serveur en cours… nouvelle tentative automatique.');
          if (!isAutoRetry) {
            marketRetryTimerRef.current = setTimeout(() => {
              loadMarket(false, true);
            }, 1800);
          }
          return;
        }

        const data = parsed.data;
        if (data.candles) setCandles(data.candles);
        if (data.packet) setPacket(data.packet);
        if (data.mt5) setMt5(data.mt5);
        setMarketError(res.ok ? null : data.error || 'Flux indisponible');
      } catch (err) {
        setMarketError(`Connexion serveur en attente : ${(err as Error).message}`);
      } finally {
        setMarketLoading(false);
      }
    },
    [symbol, timeframe, analyzeCustomMarket]
  );

  const handleDerivLiveData = useCallback(
    (payload: {symbol: string; timeframe: Timeframe; candles: Candle[]; tick: LiveTick | null; isSnapshot: boolean}) => {
      if (payload.symbol !== symbolRef.current) return;

      if (payload.tick) {
        setLiveTicks((prev) => ({...prev, [payload.symbol]: payload.tick!}));
      }

      if (!isCoreAssetSymbol(payload.symbol)) {
        const activeTf = timeframeRef.current;
        if (activeTf !== 'M45' || payload.candles.length === 0) {
          setCandles(payload.candles);
        }
        setMarketLoading(false);
        setMarketError(null);

        const nowMs = Date.now();
        if (payload.isSnapshot || nowMs - customAnalyzeTimerRef.current >= 7000) {
          customAnalyzeTimerRef.current = nowMs;
          analyzeCustomMarket(payload.symbol, activeTf, payload.candles);
        }
      }
    },
    [analyzeCustomMarket]
  );

  const {derivStatus, lastDerivPrice, reconnectDeriv} = useClientDerivBridge(
    symbol,
    timeframe,
    () => {
      if (isCoreAssetSymbol(symbolRef.current)) {
        loadMarket(false);
      }
    },
    handleDerivLiveData
  );

  const loadAlertsAndAlarms = useCallback(async () => {
    try {
      const [alRes, almRes] = await Promise.all([fetch('/api/alerts'), fetch('/api/alarms')]);
      if (alRes.ok) {
        const parsed = await safeJsonFromResponse<{alerts: MarketAlert[]}>(alRes);
        if (parsed.okJson && parsed.data) {
          setAlerts(parsed.data.alerts || []);
        }
      }
      if (almRes.ok) {
        const parsed = await safeJsonFromResponse<{alarms: PriceAlarm[]}>(almRes);
        if (parsed.okJson && parsed.data) {
          const list = parsed.data.alarms || [];
          setAlarms(list);
          const activeRing = list.find((a) => a.triggeredAt !== null && !a.acknowledged);
          if (activeRing) setRingingAlarm(activeRing);
        }
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  const loadNews = useCallback(async (refresh = false) => {
    setNewsLoading(true);
    try {
      const res = await fetch(`/api/news${refresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const parsed = await safeJsonFromResponse<{
        news: NewsItem[];
        calendar: MacroEvent[];
        feedErrors: string[];
      }>(res);
      if (parsed.okJson && parsed.data) {
        setNews(parsed.data.news || []);
        setCalendar(parsed.data.calendar || []);
        setFeedErrors(parsed.data.feedErrors || []);
      }
    } finally {
      setNewsLoading(false);
    }
  }, []);

  const loadJournal = useCallback(async () => {
    try {
      const res = await fetch('/api/journal/overview');
      if (!res.ok) return;
      const parsed = await safeJsonFromResponse<{
        performance: PerformanceBucket[];
        trends: Partial<Record<AssetSymbol, PerformanceTrendPoint[]>>;
        globalTrend?: PerformanceTrendPoint[];
        allAssetSummaries?: JournalAssetSummary[];
        availableSymbols?: string[];
        autoTrades?: AutoTradeRecord[];
        forecasts: ForecastRecord[];
        analyses: AISynthesis[];
      }>(res);
      if (parsed.okJson && parsed.data) {
        setPerformance(parsed.data.performance || []);
        setTrends(parsed.data.trends || {});
        setGlobalTrend(parsed.data.globalTrend || []);
        setAllAssetSummaries(parsed.data.allAssetSummaries || []);
        setJournalAvailableSymbols(parsed.data.availableSymbols || []);
        setJournalAutoTrades(parsed.data.autoTrades || []);
        setForecasts(parsed.data.forecasts || []);
        setAnalysesHistory(parsed.data.analyses || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadMarketRef = useRef(loadMarket);
  loadMarketRef.current = loadMarket;

  useEffect(() => {
    setSynthesis(null);
    setAiError(null);
    setCandles([]);
    setPacket(null);
    setMt5(null);
    customAnalyzeTimerRef.current = 0;
    loadMarket(false);
    const id = setInterval(() => {
      if (isCoreAssetSymbol(symbolRef.current)) {
        loadMarket(false);
      }
    }, 12_000);
    return () => clearInterval(id);
  }, [symbol, timeframe, loadMarket]);

  useEffect(() => {
    loadAlertsAndAlarms();
    loadNews(false);
    loadJournal();
  }, [loadAlertsAndAlarms, loadNews, loadJournal]);

  useEffect(() => {
    if (activeTab === 'JOURNAL') {
      loadJournal();
      loadTraces();
    }
    if (activeTab === 'ALERTES') loadAlertsAndAlarms();
  }, [activeTab, loadJournal, loadTraces, loadAlertsAndAlarms]);

  useEffect(() => {
    if (ringingAlarm) {
      sirenStopRef.current?.();
      sirenStopRef.current = startAlarmSiren(soundEnabled, vibrateEnabled);
    } else {
      sirenStopRef.current?.();
      sirenStopRef.current = null;
    }
    return () => {
      sirenStopRef.current?.();
    };
  }, [ringingAlarm, soundEnabled, vibrateEnabled]);

  // Real-time WebSocket for live ticks, alerts, chats, alarms, and Activity Traces
  useEffect(() => {
    let ws: WebSocket | null = null;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastRolloverFetchMs = 0;

    const tfSeconds: Record<Timeframe, number> = {
      M1: 60,
      M5: 300,
      M15: 900,
      M45: 2700,
      H1: 3600,
      H4: 14400,
      D1: 86400,
      W1: 604800,
    };

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            event?: string;
            data?: unknown;
          };
          if (msg.event === 'live_tick' && msg.data) {
            const tick = msg.data as LiveTick;
            setLiveTicks((prev) => ({...prev, [tick.symbol]: tick}));

            if (tick.symbol === symbolRef.current) {
              const curTf = timeframeRef.current;
              const sec = tfSeconds[curTf];
              setCandles((prev) => {
                if (prev.length === 0) return prev;
                const last = prev[prev.length - 1];
                if (tick.timestamp >= last.time && tick.timestamp < last.closeTime) {
                  const updated = [...prev];
                  updated[updated.length - 1] = {
                    ...last,
                    high: Math.max(last.high, tick.price),
                    low: Math.min(last.low, tick.price),
                    close: tick.price,
                    isClosed: false,
                  };
                  return updated;
                }
                if (tick.timestamp >= last.closeTime && curTf !== 'D1' && curTf !== 'W1') {
                  const bucketStart = Math.floor(tick.timestamp / sec) * sec;
                  if (bucketStart > last.time) {
                    if (Date.now() - lastRolloverFetchMs > 3000) {
                      lastRolloverFetchMs = Date.now();
                      setTimeout(() => loadMarketRef.current(true), 300);
                    }
                    return [
                      ...prev.slice(0, -1),
                      {...last, isClosed: true},
                      {
                        time: bucketStart,
                        closeTime: bucketStart + sec,
                        open: tick.price,
                        high: tick.price,
                        low: tick.price,
                        close: tick.price,
                        isClosed: false,
                        source: tick.source,
                      },
                    ].slice(-300);
                  }
                }
                return prev;
              });
            }
          } else if (msg.event === 'new_alert' && msg.data) {
            const al = msg.data as MarketAlert;
            setAlerts((prev) => [al, ...prev.filter((p) => p.id !== al.id)]);
            triggerAlertFeedback(soundEnabledRef.current, vibrateEnabledRef.current);
            pushNewSignalNotification(
              {
                id: `alert_${al.id}`,
                targetId: al.id,
                sourceSymbol: al.symbol,
                source: 'MARKET_ALERT',
                title: `Alerte Marché ${al.timeframe}`,
                symbol: al.symbol,
                action: al.direction === 'HAUSSIER' ? 'BUY' : al.direction === 'BAISSIER' ? 'SELL' : 'NEUTRE',
                winRateOrScore: `${al.concordanceScore}/100`,
                summary: al.analysisBasis,
                createdAt: al.createdAt * 1000,
              },
              true
            );
          } else if (msg.event === 'public_chat_message' && msg.data) {
            const chat = msg.data as {
              id: string;
              senderUid?: string;
              senderName: string;
              senderType: 'AI_BOT' | 'HUMAN';
              symbol: string;
              action: 'BUY' | 'SELL' | 'CHAT';
              winRate: number;
              content: string;
              createdAt: number;
            };
            if (chat.action === 'BUY' || chat.action === 'SELL' || chat.senderType === 'AI_BOT') {
              pushNewSignalNotification(
                {
                  id: `chat_${chat.id}`,
                  targetId: chat.id,
                  sourceSymbol: chat.symbol,
                  authorUid: chat.senderUid,
                  source: 'PUBLIC_CHAT',
                  title: `${chat.senderName} (${chat.senderType === 'AI_BOT' ? 'Salon IA 5m' : 'Compte Réel'})`,
                  symbol: chat.symbol,
                  action: chat.action === 'CHAT' ? 'NEUTRE' : chat.action,
                  winRateOrScore: `${Number(chat.winRate || 92).toFixed(1)}%`,
                  summary: chat.content,
                  createdAt: chat.createdAt,
                },
                true
              );
            }
          } else if (msg.event === 'alarm_triggered' && msg.data) {
            const alm = msg.data as PriceAlarm;
            setAlarms((prev) => [alm, ...prev.filter((p) => p.id !== alm.id)]);
            setRingingAlarm(alm);
            if (
              typeof window !== 'undefined' &&
              typeof document !== 'undefined' &&
              document.visibilityState === 'hidden' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification(`ALARME LomsTrade AI · ${alm.symbol}`, {
                body: `Seuil atteint : ${alm.triggeredValue ?? alm.targetValue} ${alm.note ? `(${alm.note})` : ''}`,
              });
            }
          } else if (msg.event === 'activity_trace' && msg.data) {
            const trace = msg.data as ActivityTraceRecord;
            setActivityTraces((prev) => [trace, ...prev.filter((p) => p.id !== trace.id)].slice(0, 250));
          } else if (msg.event === 'subscription_updated') {
            void loadSubscriptions(authSession.getCurrentUser()?.uid || auth.currentUser?.uid);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [pushNewSignalNotification]);

  const handleRunSynthesis = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/synthesize', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify({
          symbol,
          timeframe,
          ...(isCoreAssetSymbol(symbol) ? {} : {candles}),
        }),
      });
      const parsed = await safeJsonFromResponse<{synthesis?: AISynthesis; error?: string}>(res);
      if (!parsed.okJson || !parsed.data) {
        setAiError('Serveur en cours de reconnexion, réessayez dans un instant.');
        return;
      }
      const data = parsed.data;
      if (!res.ok || !data.synthesis) {
        setAiError(data.error || 'Synthèse IA indisponible');
        return;
      }
      setSynthesis(data.synthesis);
      loadJournal();
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleScanAlerts = async () => {
    const res = await fetch('/api/alerts/scan', {method: 'POST'});
    if (res.ok) {
      const data = (await res.json()) as {alerts: MarketAlert[]};
      setAlerts(data.alerts || []);
      void recordClientTrace({
        category: 'SIGNAL',
        action: 'Scan manuel multi-marchés',
        details: `${data.alerts?.length || 0} alertes évaluées sur BTCUSD, XAUUSD, EURUSD`,
        severity: 'INFO',
      });
    }
  };

  const handleUpdateAlertStatus = async (id: string, status: MarketAlert['status']) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({status}),
    });
    if (res.ok) {
      setAlerts((prev) => prev.map((a) => (a.id === id ? {...a, status} : a)));
      void recordClientTrace({
        category: 'SIGNAL',
        action: `Statut alerte mis à jour (${status})`,
        details: `Alerte ${id}`,
        severity: 'INFO',
      });
    }
  };

  const handleCreateAlarm = async (
    almSymbol: AssetSymbol,
    condition: AlarmCondition,
    targetValue: number,
    note: string
  ) => {
    const res = await fetch('/api/alarms', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({symbol: almSymbol, condition, targetValue, note}),
    });
    if (res.ok) {
      const data = (await res.json()) as {alarm: PriceAlarm};
      setAlarms((prev) => [data.alarm, ...prev]);
    }
  };

  const handleToggleAlarm = async (id: string, enabled: boolean) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({enabled}),
    });
    if (res.ok) {
      await loadAlertsAndAlarms();
      void recordClientTrace({
        category: 'ALARM',
        action: enabled ? 'Réactivation alarme' : 'Suspension alarme',
        details: `Alarme ${id}`,
        severity: 'INFO',
      });
    }
  };

  const handleAckAlarm = async (id: string) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(id)}/ack`, {method: 'POST'});
    if (res.ok) {
      if (ringingAlarm?.id === id) setRingingAlarm(null);
      await loadAlertsAndAlarms();
    }
  };

  const handleDeleteAlarm = async (id: string) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(id)}`, {method: 'DELETE'});
    if (res.ok) {
      if (ringingAlarm?.id === id) setRingingAlarm(null);
      setAlarms((prev) => prev.filter((a) => a.id !== id));
    }
  };

  const handleSelectSymbol = useCallback((nextSym: AssetSymbol) => {
    setSymbol((prev) => {
      if (prev !== nextSym) {
        void recordClientTrace({
          category: 'NAVIGATION',
          action: `Changement actif : ${nextSym}`,
          details: `Graphique & analyse basculés de ${prev} vers ${nextSym}`,
          symbol: nextSym,
          severity: 'INFO',
        });
      }
      return nextSym;
    });
  }, []);

  const handleSelectTimeframe = useCallback((nextTf: Timeframe) => {
    setTimeframe((prev) => {
      if (prev !== nextTf) {
        void recordClientTrace({
          category: 'NAVIGATION',
          action: `Unité de temps ${nextTf}`,
          details: `Sur ${symbolRef.current} (${prev} → ${nextTf})`,
          symbol: symbolRef.current,
          severity: 'INFO',
        });
      }
      return nextTf;
    });
  }, []);

  const handleOpenAssetChart = useCallback(
    (targetSym: AssetSymbol) => {
      const normalized = normalizeToChartSymbol(targetSym);
      handleSelectSymbol(normalized);
      navigateTab('MARCHE', `Ouverture graphique TradingView sur ${normalized}`);
    },
    [handleSelectSymbol, navigateTab]
  );

  const enrichedRecentSignals = useMemo(
    () =>
      recentSignals.map((sig) => ({
        ...sig,
        isSubscribed: sig.isSubscribed || Boolean(sig.authorUid && subscribedSet.has(sig.authorUid)),
      })),
    [recentSignals, subscribedSet]
  );

  const subscribedRecentCount = useMemo(
    () => enrichedRecentSignals.filter((s) => s.isSubscribed).length,
    [enrichedRecentSignals]
  );

  const filteredDrawerSignals = useMemo(
    () =>
      notifDrawerScope === 'SUBSCRIBED'
        ? enrichedRecentSignals.filter((s) => s.isSubscribed)
        : enrichedRecentSignals,
    [enrichedRecentSignals, notifDrawerScope]
  );

  const activeTick = liveTicks[symbol] || null;
  const isLiveTickFresh = Boolean(activeTick && localClock - activeTick.timestamp <= 15);
  const latestObservedPrice =
    activeTick?.price ?? lastDerivPrice ?? packet?.formingCandle?.close ?? packet?.lastClosedCandle?.close ?? null;

  const streamStatus: StreamStatus =
    derivStatus === 'CONNECTED' || isLiveTickFresh
      ? 'CONNECTED'
      : packet?.quality.streamStatus || 'DISCONNECTED';
  const statusDotColor =
    streamStatus === 'CONNECTED'
      ? 'bg-emerald-400'
      : streamStatus === 'DELAYED' || streamStatus === 'RECONNECTING'
        ? 'bg-amber-400'
        : 'bg-rose-500';

  const activeAlertCount = alerts.filter((a) => a.status === 'ACTIVE').length;
  const activeAlarmCount = alarms.filter((a) => a.enabled).length;
  const primaryScenario =
    packet && packet.bullishScenario.concordanceScore >= packet.bearishScenario.concordanceScore
      ? packet.bullishScenario
      : packet?.bearishScenario || null;

  const marketCatalog = useMemo(() => buildMarketCatalog(discoveredSymbols), [discoveredSymbols]);
  const marketSession = useMemo(() => getMarketSessionStatus(localClock * 1000), [localClock]);


  const stakedPositionsAll = useMemo(() => {
    type StakedSummary = ChartStakedPosition & {
      chartSymbol: string;
      derivSymbol: string;
      displayName: string;
      contractId?: number;
    };
    const items: StakedSummary[] = [];
    const seenContractIds = new Set<number>();

    for (const c of derivOpenContracts) {
      seenContractIds.add(c.contract_id);
      const chartSym = normalizeToChartSymbol(c.symbol);
      const matchedAutoTrade = backendOpenTrades.find((t) => t.contractId === c.contract_id);
      const matchedBot = botOpenPositions.find((b) => b.contractId === c.contract_id);
      const catalogItem = marketCatalog.find((m) => m.symbol === chartSym || m.derivSymbol === c.symbol);
      const isBuy = c.contract_type === 'MULTUP' || c.contract_type === 'CALL' || matchedBot?.direction === 'UP';
      items.push({
        id: `deriv_${c.contract_id}`,
        contractId: c.contract_id,
        chartSymbol: chartSym,
        derivSymbol: c.symbol,
        displayName: catalogItem?.displayName || chartSym,
        label: `#${c.contract_id}`,
        direction: isBuy ? 'BUY' : 'SELL',
        entryPrice: c.entry_spot ?? matchedAutoTrade?.entryPrice ?? matchedBot?.entrySpot ?? null,
        stopLoss: matchedAutoTrade?.stopLoss ?? null,
        takeProfit: matchedAutoTrade?.takeProfit ?? null,
        stakeUsd: c.buy_price,
        pnlUsd: c.profit,
        isClosedMarket: !derivClient.isSymbolMarketOpen(c.symbol),
      });
    }

    for (const b of botOpenPositions) {
      if (seenContractIds.has(b.contractId)) continue;
      seenContractIds.add(b.contractId);
      const chartSym = normalizeToChartSymbol(b.symbol);
      const matchedAutoTrade = backendOpenTrades.find((t) => t.contractId === b.contractId);
      items.push({
        id: `bot_${b.contractId}`,
        contractId: b.contractId,
        chartSymbol: chartSym,
        derivSymbol: b.symbol,
        displayName: b.displayName || chartSym,
        label: `Bot #${b.contractId}`,
        direction: b.direction === 'UP' ? 'BUY' : 'SELL',
        entryPrice: b.entrySpot ?? matchedAutoTrade?.entryPrice ?? null,
        stopLoss: matchedAutoTrade?.stopLoss ?? null,
        takeProfit: matchedAutoTrade?.takeProfit ?? null,
        stakeUsd: b.stakeUsd,
        pnlUsd: b.currentProfitUsd,
        isClosedMarket: Boolean(b.isMarketClosed) || !derivClient.isSymbolMarketOpen(b.symbol),
      });
    }

    for (const t of backendOpenTrades) {
      if (t.contractId != null && seenContractIds.has(t.contractId)) continue;
      const chartSym = normalizeToChartSymbol(t.symbol);
      const catalogItem = marketCatalog.find((m) => m.symbol === chartSym || m.derivSymbol === t.symbol);
      items.push({
        id: `trade_${t.id}`,
        contractId: t.contractId ?? undefined,
        chartSymbol: chartSym,
        derivSymbol: catalogItem?.derivSymbol || t.symbol,
        displayName: catalogItem?.displayName || chartSym,
        label: t.timeframe,
        direction: t.direction,
        entryPrice: t.entryPrice,
        stopLoss: t.stopLoss,
        takeProfit: t.takeProfit,
        stakeUsd: t.stake,
        pnlUsd: t.pnl ?? 0,
        isClosedMarket: !derivClient.isSymbolMarketOpen(t.symbol),
      });
    }

    return items;
  }, [derivOpenContracts, botOpenPositions, backendOpenTrades, marketCatalog]);

  const stakedSymbolsSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of stakedPositionsAll) {
      set.add(s.chartSymbol);
      set.add(s.derivSymbol);
    }
    return set;
  }, [stakedPositionsAll]);

  const currentChartStakedPositions = useMemo(
    () => stakedPositionsAll.filter((s) => s.chartSymbol === symbol || s.derivSymbol === symbol),
    [stakedPositionsAll, symbol]
  );

  const selectedMarketMeta = useMemo(
    () => marketCatalog.find((m) => m.symbol === symbol || m.derivSymbol === symbol) || null,
    [marketCatalog, symbol]
  );

  const categoryCounts = useMemo(() => {
    const counts = {
      ALL: marketCatalog.length,
      STAKED: marketCatalog.filter((m) => stakedSymbolsSet.has(m.symbol) || stakedSymbolsSet.has(m.derivSymbol)).length,
      FOREX: 0,
      COMMODITIES: 0,
      CRYPTO: 0,
      INDICES: 0,
      SYNTHETIC: 0,
    };
    for (const item of marketCatalog) {
      counts[item.category] += 1;
    }
    return counts;
  }, [marketCatalog, stakedSymbolsSet]);

  const filteredCatalog = useMemo(() => {
    const q = marketSearch.trim().toLowerCase();
    return marketCatalog.filter((item) => {
      if (marketCategory === 'STAKED') {
        if (!stakedSymbolsSet.has(item.symbol) && !stakedSymbolsSet.has(item.derivSymbol)) {
          return false;
        }
      } else if (marketCategory !== 'ALL' && item.category !== marketCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.derivSymbol.toLowerCase().includes(q) ||
        item.displayName.toLowerCase().includes(q) ||
        CATEGORY_LABELS_FR[item.category].toLowerCase().includes(q)
      );
    });
  }, [marketCatalog, marketCategory, marketSearch, stakedSymbolsSet]);

  const navItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{className?: string}>;
    badge?: string | number;
  }> = [
    {id: 'ACCUEIL', label: 'Accueil & Aperçu', shortLabel: 'Accueil', icon: Home},
    {id: 'MARCHE', label: 'Analyse & Marché', shortLabel: 'Marché', icon: Activity},
    {id: 'DERIV_TRADING', label: 'Scanner & Radar Marché', shortLabel: 'Scanner', icon: Activity},
    {id: 'SOCIAL_TRADING', label: 'Top 15 & Suites', shortLabel: 'Top 15', icon: Trophy},
    {id: 'PUBLIC_CHAT', label: 'Salon Live (5m/10m)', shortLabel: 'Salon', icon: MessageSquare},
    {
      id: 'ALERTES',
      label: 'Alertes & Sonneries',
      shortLabel: 'Alertes',
      icon: Bell,
      badge: activeAlertCount + activeAlarmCount > 0 ? activeAlertCount + activeAlarmCount : undefined,
    },
    {id: 'ACTUALITES', label: 'Actualités Macro', shortLabel: 'Actus', icon: Newspaper},
    {
      id: 'JOURNAL',
      label: 'Journal & Traces',
      shortLabel: 'Journal',
      icon: BookOpen,
      badge: activityTraces.length > 0 ? activityTraces.length : undefined,
    },
  ];

  const activeNavMeta = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="min-h-screen bg-[#070A10] text-slate-100 flex">
      {/* Desktop Left Command Rail Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 sticky top-0 h-screen bg-[#0B101B] border-r border-white/10 z-30">
        <div className="h-14 px-5 flex items-center justify-between border-b border-white/10">
          <button
            type="button"
            onClick={() => navigateTab('ACCUEIL', 'Retour accueil via logo')}
            className="text-lg font-extrabold tracking-tight text-white font-display cursor-pointer flex items-center gap-2"
          >
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 shrink-0" />
            <span>
              LomsTrade <span className="text-teal-400">AI</span>
            </span>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-500/15 text-white border border-teal-400/35'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/10 text-slate-200 shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Bottom Orientation, Deriv API & Traces */}
        <div className="p-3 border-t border-white/10 space-y-2">
          <button
            type="button"
            onClick={() => setDerivSettingsModalOpen(true)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
              derivAuthReal
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950'
            }`}
          >
            <span className="flex items-center gap-2">
              <KeyRound className="w-4 h-4" />
              <span>{derivAuthReal ? 'Deriv Réel Connecté' : derivAuthLive ? 'Deriv Démo (API)' : 'Connecter Deriv (API)'}</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setTourOpen(true);
              void recordClientTrace({
                category: 'ONBOARDING',
                action: 'Ouverture du Guide Interactif',
                details: `Depuis l'onglet ${activeTab}`,
                severity: 'INFO',
              });
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs font-semibold cursor-pointer transition-colors"
          >
            <span className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-amber-400" />
              <span>Visite Guidée</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => navigateTab('JOURNAL', 'Consultation des traces temps réel')}
            className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] font-mono text-slate-400 hover:text-teal-300 cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-teal-400" />
              <span>Traces DB Live</span>
            </span>
            <span className="tabular-nums text-teal-300">{activityTraces.length}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-8">
        {/* Clean 3-Zone Sticky Top Bar */}
        <header className="sticky top-0 z-30 bg-[#070A10]/90 backdrop-blur-md border-b border-white/10">
          <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
            {/* Zone 1: Mobile Brand + Current View Title */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => navigateTab('ACCUEIL')}
                className="lg:hidden text-base font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 font-display cursor-pointer"
              >
                LomsTrade <span className="text-teal-400">AI</span>
              </button>
              <span className="hidden lg:inline text-sm font-bold text-white font-display truncate">
                {activeNavMeta.label}
              </span>
              {activeTab !== 'ACCUEIL' && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
                  <span aria-hidden="true">·</span>
                  <span className="text-teal-300 font-semibold">{selectedMarketMeta?.displayName || symbol}</span>
                </span>
              )}
            </div>

            {/* Zone 2: Live Stream Telemetry */}
            <div className="hidden md:flex items-center gap-2 text-xs font-mono text-slate-300 whitespace-nowrap shrink-0 tabular-nums">
              <span className={`w-2 h-2 rounded-full ${statusDotColor}`} />
              <span>
                {derivStatus === 'CONNECTED' ? 'DERIV LIVE' : isLiveTickFresh ? 'TRADING LIVE' : streamStatus}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{formatLocalTime(localClock)}</span>
            </div>

            {/* Zone 3: Deriv API, Search Explorer, Guided Tour, Notification Bell Drawer, APK */}
            <div className="flex items-center gap-2 shrink-0 relative">
              <button
                type="button"
                onClick={() => setDerivSettingsModalOpen(true)}
                aria-label="Connecter compte Deriv (App ID et Jeton API)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                  derivAuthReal
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                    : derivAuthLive
                      ? 'bg-teal-500/15 border-teal-500/40 text-teal-300 hover:bg-teal-500/25'
                      : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 shadow'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>{derivAuthReal ? 'Deriv Réel' : derivAuthLive ? 'Deriv Démo' : 'Deriv API'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPositionsCloserOpen(true)}
                aria-label="Couper mes positions ouvertes"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors tabular-nums ${
                  derivOpenContracts.length > 0
                    ? 'bg-rose-600 hover:bg-rose-500 border-rose-400 text-white shadow-lg shadow-rose-600/30'
                    : 'bg-[#0B101B] border-rose-500/35 hover:border-rose-400 text-rose-300'
                }`}
              >
                <Scissors className="w-3.5 h-3.5 shrink-0" />
                <span>Couper ({derivOpenContracts.length})</span>
              </button>

              <button
                type="button"
                onClick={() => openSearchExplorer('')}
                aria-label="Rechercher un trader, une IA ou un signal"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-teal-400/50 text-xs font-semibold text-teal-300 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Rechercher</span>
                {subscriptions.length > 0 && (
                  <span className="text-[10px] font-mono tabular-nums text-amber-300">
                    · {subscriptions.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTournamentOpen(true)}
                aria-label="Tournoi de trading"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-amber-400/50 text-xs font-semibold text-amber-300 cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>Tournoi</span>
              </button>

              <button
                type="button"
                onClick={() => setBacktestOpen(true)}
                aria-label="Simulateur de Backtest"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-cyan-400/50 text-xs font-semibold text-cyan-300 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Backtest</span>
              </button>

              <button
                type="button"
                onClick={() => setChannelsOpen(true)}
                aria-label="Canaux d'alerte"
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-teal-400/50 text-xs font-semibold text-teal-300 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Canaux</span>
              </button>

              <button
                type="button"
                onClick={() => setTourOpen(true)}
                aria-label="Ouvrir le guide de prise en main"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-amber-400/50 text-xs font-semibold text-amber-300 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Guide</span>
              </button>

              {/* Global Signal Bell & Notifications Drawer */}
              <div ref={notifContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifDrawerOpen((v) => !v);
                    setUnreadSignalCount(0);
                  }}
                  aria-label="Notifications signaux récents"
                  title="Notifications"
                  className={`relative inline-flex items-center justify-center w-9 h-9 rounded-xl border transition-all cursor-pointer ${
                    unreadSignalCount > 0
                      ? 'bg-teal-500/20 border-teal-400/60 text-teal-300 shadow-md shadow-teal-500/20'
                      : 'bg-[#0B101B] border-white/10 text-slate-300 hover:text-white hover:border-teal-500/40'
                  }`}
                >
                  <Bell className={`w-4 h-4 ${unreadSignalCount > 0 ? 'animate-bounce' : ''}`} />
                  {unreadSignalCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                      {unreadSignalCount > 9 ? '9+' : unreadSignalCount}
                    </span>
                  )}
                </button>

                {notifDrawerOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#0B101B] border border-white/15 shadow-2xl z-50 overflow-hidden">
                    <div className="px-4 py-3 bg-[#070A10] border-b border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-white flex items-center gap-1.5">
                            <Bell className="w-3.5 h-3.5 text-teal-400" />
                            <span>Notifications ({filteredDrawerSignals.length})</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Signaux récents et abonnements centralisés ici
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => triggerSignalBell(true, vibrateEnabled, true)}
                            className="px-2 py-1 rounded-lg bg-teal-500/15 border border-teal-500/30 text-[10px] font-bold text-teal-300 hover:bg-teal-500/25 cursor-pointer"
                          >
                            Sonner
                          </button>
                          <button
                            type="button"
                            onClick={() => setSoundEnabled((v) => !v)}
                            aria-label="Activer ou couper le son"
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              soundEnabled
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                : 'bg-slate-800 border-slate-700 text-slate-400'
                            }`}
                          >
                            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setNotifDrawerOpen(false)}
                            className="p-1 text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNotifDrawerScope('ALL')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            notifDrawerScope === 'ALL'
                              ? 'bg-teal-500 text-slate-950 border-teal-400'
                              : 'bg-[#0B101B] text-slate-300 border-white/10 hover:text-white'
                          }`}
                        >
                          Tout ({enrichedRecentSignals.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotifDrawerScope('SUBSCRIBED')}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            notifDrawerScope === 'SUBSCRIBED'
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-[#0B101B] text-amber-300 border-amber-500/25 hover:border-amber-400/50'
                          }`}
                        >
                          Abonnements 🔔 ({subscribedRecentCount})
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-white/10">
                      {filteredDrawerSignals.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                          <p>
                            {notifDrawerScope === 'SUBSCRIBED'
                              ? 'Aucun signal récent de vos abonnements pour le moment.'
                              : 'En attente des prochains signaux temps réel…'}
                          </p>
                          {notifDrawerScope === 'SUBSCRIBED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setNotifDrawerOpen(false);
                                openSearchExplorer('');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-300 font-bold text-[11px] cursor-pointer"
                            >
                              <Search className="w-3 h-3" />
                              Explorer &amp; s&apos;abonner
                            </button>
                          )}
                        </div>
                      ) : (
                        filteredDrawerSignals.map((sig) => (
                          <div key={sig.id} className="px-4 py-3 hover:bg-white/[0.03] transition-colors space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-white font-mono flex items-center gap-1.5">
                                {sig.isSubscribed && (
                                  <span className="text-[10px] font-bold text-amber-300">ABONNÉ ·</span>
                                )}
                                <span>{sig.symbol}</span>
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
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
                            <div className="text-[11px] text-teal-300 font-medium truncate">{sig.title}</div>
                            <p className="text-[11px] text-slate-400 line-clamp-2">{sig.summary}</p>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                                {new Date(sig.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleViewSignal(sig)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                              >
                                <span>Voir le signal</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="px-4 py-2 bg-[#070A10] border-t border-white/10 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400">
                        Aucune fenêtre bloquante sur l&apos;écran
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNotifDrawerOpen(false);
                          navigateTab('ALERTES', 'Ouverture centre Notifications / Alertes');
                        }}
                        className="text-[11px] font-bold text-teal-300 hover:text-teal-200 cursor-pointer"
                      >
                        Tout voir →
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => setAndroidModalOpen(true)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B101B] border border-white/10 hover:border-teal-500/50 text-xs font-medium text-teal-300 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>APK</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Persistent Deriv Real/Demo Account Bar */}
        {activeTab !== 'ACCUEIL' && (
          <DerivAccountBar
            onOpenSettings={() => setDerivSettingsModalOpen(true)}
            onOpenAutoBot={() => {
              navigateTab('DERIV_TRADING', 'Ouverture Auto-Bot depuis barre compte');
              setDerivSubView('BOT');
            }}
          />
        )}

        {/* Always-Visible Quick Position Closer Strip whenever positions are open */}
        <QuickPositionsBanner
          onOpenModal={() => setPositionsCloserOpen(true)}
          onSelectSymbol={(sym) => handleOpenAssetChart(sym)}
        />

        {/* Active Ringing Alarm Banner */}
        {ringingAlarm && (
          <div className="bg-rose-600/95 border-b border-rose-400 px-4 py-3 text-white">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <AlarmClock className="w-4 h-4 shrink-0" />
                <span>
                  ALARME DÉCLENCHÉE : {ringingAlarm.symbol} ({ringingAlarm.condition} {ringingAlarm.targetValue}) — Observé :{' '}
                  {ringingAlarm.triggeredValue ?? '—'} {ringingAlarm.note ? `· ${ringingAlarm.note}` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleAckAlarm(ringingAlarm.id)}
                className="px-4 py-2 rounded-xl bg-white text-rose-700 font-bold text-xs min-h-[38px] cursor-pointer"
              >
                Couper l’alarme
              </button>
            </div>
          </div>
        )}

        {/* Main View Area */}
        <main className="max-w-7xl w-full mx-auto px-4 pt-5 space-y-5">
          {activeTab === 'ACCUEIL' && (
            <WelcomeView
              topStreakRecord={topStreakRecord}
              tracesCount={activityTraces.length}
              onStartTour={() => {
                setTourOpen(true);
                void recordClientTrace({
                  category: 'ONBOARDING',
                  action: 'Démarrage Visite Guidée depuis Accueil',
                  details: 'Parcours découverte utilisateur',
                  severity: 'INFO',
                });
              }}
              onNavigateTab={(tab: WelcomeTargetTab) => navigateTab(tab, 'Action depuis page Accueil')}
              onOpenDerivSettings={() => setDerivSettingsModalOpen(true)}
            />
          )}

          {activeTab === 'MARCHE' && (
            <>
              {/* Multi-Market Command Bento Header */}
              <section className="rounded-2xl bg-[#0B101B] border border-white/10 p-4 space-y-3.5">
                {stakedPositionsAll.length > 0 && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-amber-300 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-amber-400" />
                        Marchés misés en cours ({stakedPositionsAll.length}) — cliquez pour suivre sur le graphique
                      </span>
                      <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                        Total misé : ${stakedPositionsAll.reduce((acc, s) => acc + s.stakeUsd, 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {stakedPositionsAll.map((st) => {
                        const isSelected = symbol === st.chartSymbol || symbol === st.derivSymbol;
                        const isBuy = st.direction === 'BUY';
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleSelectSymbol(st.chartSymbol)}
                            className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-mono border transition-all cursor-pointer tabular-nums ${
                              isSelected
                                ? 'bg-amber-500 text-slate-950 border-amber-300 font-bold shadow'
                                : 'bg-[#070A10] border-amber-500/35 text-slate-100 hover:border-amber-400'
                            }`}
                          >
                            {isBuy ? (
                              <TrendingUp className={`w-3.5 h-3.5 ${isSelected ? 'text-slate-950' : 'text-emerald-400'}`} />
                            ) : (
                              <TrendingDown className={`w-3.5 h-3.5 ${isSelected ? 'text-slate-950' : 'text-rose-400'}`} />
                            )}
                            <span className="font-bold">{st.displayName}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                isSelected
                                  ? 'bg-slate-950/20 text-slate-950'
                                  : isBuy
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {st.direction}
                            </span>
                            <span>${st.stakeUsd.toFixed(2)}</span>
                            <span
                              className={`font-bold ${
                                isSelected ? 'text-slate-950' : st.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {st.pnlUsd >= 0 ? '+' : ''}${st.pnlUsd.toFixed(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Market Session & Separation Banner ("Ne jamais mélanger") */}
                <div className="p-4 rounded-2xl bg-gradient-to-r from-teal-500/15 via-[#0B101B] to-[#060B16] border border-teal-500/30 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-teal-400 uppercase tracking-wider flex items-center gap-1.5">
                      <span className={`w-2.5 h-2.5 rounded-full ${marketSession.isForexOpen ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400 animate-pulse'}`} />
                      <span>{marketSession.activeSessionName}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {marketSession.sessionDescription} <strong className="text-white">Règle d’or : Ne jamais mélanger Forex/XAUUSD et Synthétiques hors sessions.</strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMtfValidatorOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs shadow-lg cursor-pointer transition-transform hover:scale-102"
                  >
                    <span>🔍 Valider M5, M15, M45 &amp; H1/H4 (Base Solide)</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        {id: 'ALL', label: `Tous (${categoryCounts.ALL})`},
                        {id: 'STAKED', label: `Misés (${categoryCounts.STAKED})`},
                        {id: 'FOREX', label: `Forex (${categoryCounts.FOREX})`},
                        {id: 'COMMODITIES', label: `Matières Premières (${categoryCounts.COMMODITIES})`},
                        {id: 'CRYPTO', label: `Crypto (${categoryCounts.CRYPTO})`},
                        {id: 'INDICES', label: `Indices (${categoryCounts.INDICES})`},
                        {id: 'SYNTHETIC', label: `Synthétiques (${categoryCounts.SYNTHETIC})`},
                      ] as Array<{id: MarketCategoryTab; label: string}>
                    ).map((tab) => {
                      const active = marketCategory === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setMarketCategory(tab.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer border ${
                            active
                              ? tab.id === 'STAKED'
                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                : 'bg-teal-500 text-slate-950 border-teal-400'
                              : 'bg-[#070A10] border-white/10 text-slate-300 hover:text-white hover:border-slate-600'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={reconnectDeriv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#070A10] border border-white/10 hover:border-teal-500/40 text-[11px] font-mono text-slate-300 min-h-[36px] cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${derivStatus === 'CONNECTING' ? 'animate-spin text-teal-400' : ''}`} />
                      Deriv : {derivStatus === 'CONNECTED' ? 'Connecté' : derivStatus === 'CONNECTING' ? 'Connexion…' : 'Reconnecter'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setQuickAlarmPrice(
                          latestObservedPrice !== null ? formatPrice(symbol, latestObservedPrice) : ''
                        );
                        setQuickAlarmOpen((v) => !v);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#070A10] border border-white/10 hover:border-teal-500/40 text-xs font-medium text-teal-300 min-h-[36px] cursor-pointer"
                    >
                      <AlarmClock className="w-3.5 h-3.5" />
                      Alarme prix
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={marketSearch}
                      onChange={(e) => setMarketSearch(e.target.value)}
                      placeholder="Rechercher Forex, Or, Argent, Pétrole, Indice, Crypto, Volatility…"
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#070A10] border border-white/10 focus:border-teal-500/60 outline-none text-xs text-white min-h-[40px]"
                    />
                  </div>
                  <select
                    value={symbol}
                    onChange={(e) => handleSelectSymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#070A10] border border-white/10 text-xs font-semibold text-white min-h-[40px]"
                  >
                    {filteredCatalog.length === 0 ? (
                      <option value={symbol}>{selectedMarketMeta?.displayName || symbol}</option>
                    ) : (
                      filteredCatalog.map((item) => {
                        const isStaked = stakedSymbolsSet.has(item.symbol) || stakedSymbolsSet.has(item.derivSymbol);
                        return (
                          <option key={item.derivSymbol} value={item.symbol}>
                            {isStaked ? '★ MISÉ · ' : ''}[{CATEGORY_LABELS_FR[item.category]}] {item.displayName} ({item.symbol}){item.isOpen ? '' : ' · Fermé'}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {filteredCatalog.length === 0 ? (
                    <span className="text-xs text-slate-400 py-1">
                      Aucun marché ne correspond à ce filtre.
                    </span>
                  ) : (
                    filteredCatalog.slice(0, 40).map((item) => {
                      const isSelected = symbol === item.symbol || symbol === item.derivSymbol;
                      const isStaked = stakedSymbolsSet.has(item.symbol) || stakedSymbolsSet.has(item.derivSymbol);
                      return (
                        <button
                          key={item.derivSymbol}
                          type="button"
                          onClick={() => handleSelectSymbol(item.symbol)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] border transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-teal-500 text-slate-950 border-teal-400'
                              : isStaked
                                ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                                : 'bg-[#070A10] border-white/10 text-slate-300 hover:text-white hover:border-slate-600'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isStaked ? 'bg-amber-400' : item.isOpen ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                          <span>{item.displayName}</span>
                          <span className={`text-[10px] font-mono ${isSelected ? 'text-slate-900' : 'text-slate-500'}`}>
                            {CATEGORY_LABELS_FR[item.category]}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {quickAlarmOpen && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const n = Number(quickAlarmPrice);
                      if (!Number.isFinite(n) || n <= 0) return;
                      await handleCreateAlarm(symbol, quickAlarmCond, n, `Alarme ${symbol}`);
                      setQuickAlarmOpen(false);
                    }}
                    className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10"
                  >
                    <span className="text-xs font-medium text-slate-300">Nouvelle alarme {symbol} :</span>
                    <select
                      value={quickAlarmCond}
                      onChange={(e) => setQuickAlarmCond(e.target.value as AlarmCondition)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#070A10] border border-white/10 text-xs text-white min-h-[38px]"
                    >
                      <option value="PRICE_ABOVE">Prix ≥</option>
                      <option value="PRICE_BELOW">Prix ≤</option>
                      <option value="CONCORDANCE_ABOVE">Concordance ≥</option>
                    </select>
                    <input
                      type="number"
                      step="any"
                      required
                      value={quickAlarmPrice}
                      onChange={(e) => setQuickAlarmPrice(e.target.value)}
                      className="w-32 px-2.5 py-1.5 rounded-lg bg-[#070A10] border border-white/10 text-xs font-mono tabular-nums text-white min-h-[38px]"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg bg-teal-500 text-slate-950 font-semibold text-xs min-h-[38px] cursor-pointer"
                    >
                      Activer
                    </button>
                  </form>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-white/10">
                  {TF_GROUPS.map((group) => (
                    <div key={group.label} className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 font-medium">{group.label} :</span>
                      <div className="flex items-center gap-1">
                        {group.items.map((tf) => (
                          <button
                            key={tf}
                            type="button"
                            onClick={() => handleSelectTimeframe(tf)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium whitespace-nowrap shrink-0 min-h-[38px] border transition-colors cursor-pointer ${
                              timeframe === tf
                                ? 'bg-teal-500/20 border-teal-500/50 text-teal-300'
                                : 'bg-[#070A10] border-white/10 text-slate-400 hover:text-white'
                            }`}
                          >
                            {tf}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {marketError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
                  {marketError}
                </div>
              )}

              <CandlestickChart
                symbol={symbol}
                displayLabel={selectedMarketMeta?.displayName || symbol}
                timeframe={timeframe}
                candles={candles}
                quality={packet?.quality || null}
                liveTick={activeTick}
                activeScenario={primaryScenario}
                stakedPositions={currentChartStakedPositions}
                marketCatalog={marketCatalog}
                onSelectSymbol={handleSelectSymbol}
                onSelectTimeframe={handleSelectTimeframe}
                loading={marketLoading}
                onRefresh={() => {
                  if (!isCoreAssetSymbol(symbol) && candles.length === 0) {
                    reconnectDeriv();
                  } else {
                    loadMarket(true);
                  }
                }}
              />

              <IndicatorsConfigPanel toggles={indicatorToggles} onChange={setIndicatorToggles} />

              <MarketOverviewCard
                symbol={symbol}
                packet={packet}
                mt5={mt5}
                onSelectTimeframe={(tf) => handleSelectTimeframe(tf)}
              />

              <AIAnalysisCard
                symbol={symbol}
                timeframe={timeframe}
                synthesis={synthesis}
                loading={aiLoading}
                error={aiError}
                onRunSynthesis={handleRunSynthesis}
              />

              <ScenariosPanel
                symbol={symbol}
                timeframe={timeframe}
                bullish={packet?.bullishScenario || null}
                bearish={packet?.bearishScenario || null}
              />

              <RiskManagementPanel currentPrice={latestObservedPrice ?? 100} symbol={symbol} />

              <AutoTraderPanel
                activeSymbol={symbol}
                activeTimeframe={timeframe}
                latestObservedPrice={latestObservedPrice}
                onOpenDerivSettings={() => setDerivSettingsModalOpen(true)}
              />
            </>
          )}

          {activeTab === 'DERIV_TRADING' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 bg-[#0B101B] border border-white/10 p-1.5 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setDerivSubView('TERMINAL')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    derivSubView === 'TERMINAL' ? 'bg-teal-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Scanner de Micro-Structure
                </button>
                <button
                  type="button"
                  onClick={() => setDerivSubView('BOT')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    derivSubView === 'BOT' ? 'bg-teal-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Radar Quantitatif &amp; Régimes
                </button>
              </div>
              {derivSubView === 'TERMINAL' ? (
                <DerivTradingTerminal onOpenDerivSettings={() => setDerivSettingsModalOpen(true)} />
              ) : (
                <DerivBotPanel />
              )}
            </div>
          )}

          {activeTab === 'SOCIAL_TRADING' && (
            <SocialTradingView
              highlightedSignalId={
                highlightedTarget?.source === 'AI_SOCIAL'
                  ? `${highlightedTarget.targetId}`
                  : null
              }
              subscribedTargetUids={subscribedTargetUids}
              onCopySignal={(sig) => {
                navigateTab('MARCHE', `Observation du marché ${sig.symbol}`);
              }}
              onOpenSearch={(q) => openSearchExplorer(q || '')}
              onOpenProfile={openProfileModal}
              onToggleSubscribe={handleToggleSubscribe}
              onOpenDerivSettings={() => setDerivSettingsModalOpen(true)}
            />
          )}

          {activeTab === 'PUBLIC_CHAT' && (
            <PublicLiveChatView
              soundEnabled={soundEnabled}
              highlightedMessageId={
                highlightedTarget?.source === 'PUBLIC_CHAT'
                  ? `${highlightedTarget.targetId}`
                  : null
              }
              subscribedTargetUids={subscribedTargetUids}
              onToggleSound={() => setSoundEnabled((v) => !v)}
              onUseSignalInTerminal={() => {
                navigateTab('DERIV_TRADING', 'Signal salon ouvert dans Terminal');
                setDerivSubView('TERMINAL');
              }}
              onOpenProfile={openProfileModal}
              onOpenSearchModal={() => openSearchExplorer('')}
              onOpenAssetChart={handleOpenAssetChart}
            />
          )}

          {activeTab === 'ALERTES' && (
            <AlertsView
              alerts={alerts}
              alarms={alarms}
              recentSignals={enrichedRecentSignals}
              highlightedAlertId={
                highlightedTarget?.source === 'MARKET_ALERT'
                  ? `${highlightedTarget.targetId}`
                  : null
              }
              currentPrices={{
                ...(latestObservedPrice !== null ? {[symbol]: latestObservedPrice} : {}),
                ...(liveTicks.BTCUSD ? {BTCUSD: liveTicks.BTCUSD.price} : {}),
                ...(liveTicks.XAUUSD ? {XAUUSD: liveTicks.XAUUSD.price} : {}),
                ...(liveTicks.EURUSD ? {EURUSD: liveTicks.EURUSD.price} : {}),
              }}
              soundEnabled={soundEnabled}
              vibrateEnabled={vibrateEnabled}
              onToggleSound={() => setSoundEnabled((v) => !v)}
              onToggleVibrate={() => setVibrateEnabled((v) => !v)}
              onScanNow={handleScanAlerts}
              onUpdateStatus={handleUpdateAlertStatus}
              onCreateAlarm={handleCreateAlarm}
              onToggleAlarm={handleToggleAlarm}
              onAckAlarm={handleAckAlarm}
              onDeleteAlarm={handleDeleteAlarm}
              onViewSignal={handleViewSignal}
            />
          )}

          {activeTab === 'ACTUALITES' && (
            <NewsView
              news={news}
              calendar={calendar}
              feedErrors={feedErrors}
              loading={newsLoading}
              onRefresh={() => loadNews(true)}
            />
          )}

          {activeTab === 'JOURNAL' && (
            <JournalView
              performance={performance}
              trends={trends}
              globalTrend={globalTrend}
              allAssetSummaries={allAssetSummaries}
              availableSymbols={journalAvailableSymbols}
              forecasts={forecasts}
              analyses={analysesHistory}
              autoTrades={journalAutoTrades}
              activityTraces={activityTraces}
              onRefreshJournal={async () => {
                await Promise.all([loadJournal(), loadTraces()]);
              }}
              onOpenAndroidModal={() => setAndroidModalOpen(true)}
              onOpenAssetChart={handleOpenAssetChart}
            />
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B101B]/95 backdrop-blur-md border-t border-white/10 pb-safe">
        <div className="grid grid-cols-6 h-16 items-center">
          {(
            [
              {id: 'ACCUEIL', label: 'Accueil', icon: Home},
              {id: 'MARCHE', label: 'Marché', icon: Activity},
              {id: 'SOCIAL_TRADING', label: 'Top 15', icon: Trophy},
              {id: 'PUBLIC_CHAT', label: 'Salon', icon: MessageSquare},
              {
                id: 'ALERTES',
                label: activeAlertCount + activeAlarmCount > 0 ? `Alertes (${activeAlertCount + activeAlarmCount})` : 'Alertes',
                icon: Bell,
              },
              {id: 'JOURNAL', label: 'Traces', icon: BookOpen},
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-teal-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium mt-1 whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {!isOnline && (
        <div className="fixed bottom-20 left-4 z-50 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 shadow-lg">
          Mode hors-ligne — Données en cache affichées
        </div>
      )}

      <GuidedTourModal
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        onGoToFeature={(tab) => navigateTab(tab, 'Navigation depuis Visite Guidée')}
      />

      <AndroidAPKModal
        open={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstallPWA={install}
      />

      <DerivSettingsModal
        open={derivSettingsModalOpen}
        onClose={() => setDerivSettingsModalOpen(false)}
      />

      <QuickPositionsCloserModal
        open={positionsCloserOpen}
        onClose={() => setPositionsCloserOpen(false)}
        onSelectSymbol={(sym) => handleOpenAssetChart(sym)}
      />

      <TraderSearchProfileModal
        open={searchModalOpen}
        initialProfile={searchInitialProfile}
        initialQuery={searchInitialQuery}
        subscriptions={subscriptions}
        onClose={() => setSearchModalOpen(false)}
        onToggleSubscribe={handleToggleSubscribe}
        onToggleNotifyAll={handleToggleNotifyAll}
        onOpenAssetChart={(sym) => {
          setSearchModalOpen(false);
          handleOpenAssetChart(sym);
        }}
      />

      <BacktestSimulatorModal
        open={backtestOpen}
        symbol={symbol}
        timeframe={timeframe}
        onClose={() => setBacktestOpen(false)}
      />

      <MultiChannelAlertsModal
        open={channelsOpen}
        onClose={() => setChannelsOpen(false)}
      />

      <TradingTournamentsModal
        open={tournamentOpen}
        onClose={() => setTournamentOpen(false)}
      />

      <MultiTimeframeValidatorModal
        isOpen={mtfValidatorOpen}
        symbol={symbol}
        currentPrice={latestObservedPrice}
        onClose={() => setMtfValidatorOpen(false)}
        onConfirmTrade={(dir, lotSize, sl, tp) => {
          void recordClientTrace({
            category: 'TRADING',
            action: `Validation Multi-Timeframe M5-H4 · ${dir} ${symbol}`,
            details: `Lot/Mise: ${lotSize} · SL ATR: ${sl} · TP: ${tp} · Base solide validée`,
            symbol: symbol,
            severity: 'INFO',
          });
          navigateTab('DERIV_TRADING', `Exécution validée M5-H4 sur ${symbol} (Lot ${lotSize})`);
        }}
      />
    </div>
  );
}

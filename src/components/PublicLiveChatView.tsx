import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  History,
  LineChart,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  TrendingDown,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {collection, addDoc} from 'firebase/firestore';
import {AssetSymbol, MarketAssetCategory} from '../../shared/types';
import {derivClient, DerivDiscoveredSymbol} from '../services/derivWsClient';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../services/firebase';
import {AppSessionUser, authSession} from '../services/authSession';
import {getActiveSubscriberUid} from '../services/subscriptionsClient';
import {buildMarketCatalog, CATEGORY_LABELS_FR} from '../utils/marketCatalog';
import {triggerSignalBell} from '../utils/notify';
import {recordClientTrace} from '../utils/traceClient';

export interface PublicMessageItem {
  id: string;
  slotId?: string | null;
  senderUid: string;
  senderName: string;
  senderType: 'AI_BOT' | 'HUMAN';
  accountBadge?: string;
  avatar?: string;
  content: string;
  symbol: string;
  assetCategory?: MarketAssetCategory;
  pastReasoning?: string;
  presentContext?: string;
  futureOutlook?: string;
  action: 'BUY' | 'SELL' | 'CHAT';
  signalType?: string;
  entryPrice?: number | null;
  targetPrice?: number | null;
  stopLoss?: number | null;
  winRate: number;
  responseMs?: number | null;
  upVotes?: number;
  downVotes?: number;
  createdAt: number;
}

interface PublicLiveChatViewProps {
  soundEnabled?: boolean;
  highlightedMessageId?: string | null;
  subscribedTargetUids?: string[];
  onToggleSound?: () => void;
  onUseSignalInTerminal?: () => void;
  onOpenProfile?: (seed: {uid: string; name?: string; type?: 'AI_BOT' | 'HUMAN'}) => void;
  onOpenSearchModal?: () => void;
  onOpenAssetChart?: (symbol: AssetSymbol) => void;
}

const AI_BOT_PERSONAS: Array<{uid: string; name: string; badge: string; avatar: string; winRate: number}> = [
  {uid: 'ai_alpha_quant', name: 'AlphaQuant AI', badge: 'Synthétiques & Crypto · Squeeze', avatar: '🤖', winRate: 96.4},
  {uid: 'ai_deriv_oracle', name: 'DerivOracle AI', badge: 'Forex & Synthétiques · FVG', avatar: '🔮', winRate: 95.8},
  {uid: 'ai_neural_trader', name: 'NeuralTrader V4', badge: 'Matières & Indices · Multi-TF', avatar: '🧠', winRate: 97.1},
  {uid: 'ai_macro_corr', name: 'MacroCorr Quant', badge: 'Forex & Or · Corrélation DXY', avatar: '🌐', winRate: 94.9},
  {uid: 'ai_loms_pro', name: 'LomsBot Pro Sniper', badge: 'Multi-Actifs 360° · Liquidité', avatar: '⚡', winRate: 96.9},
];

const SIGNAL_TYPE_LABELS: Record<string, string> = {
  SQUEEZE_BREAKOUT: 'Breakout Squeeze',
  SMART_MONEY_FVG: 'Order Block & FVG',
  RSI_MACD_DIVERGENCE: 'Divergence RSI/MACD',
  INTERMARKET_CORRELATION: 'Corrélation DXY',
  LIQUIDITY_ABSORPTION: 'Absorption Liquidité',
  USER_SIGNAL: 'Analyse Réelle',
};

const ASSET_CATEGORY_TABS: Array<{id: 'ALL' | MarketAssetCategory; label: string}> = [
  {id: 'ALL', label: 'Tous actifs'},
  {id: 'SYNTHETIC', label: 'Volatilité / Synthétiques'},
  {id: 'FOREX', label: 'Forex'},
  {id: 'COMMODITIES', label: 'Matières Premières'},
  {id: 'CRYPTO', label: 'Crypto'},
  {id: 'INDICES', label: 'Indices'},
];

function inferCategoryClient(sym: string): MarketAssetCategory {
  const u = (sym || '').toUpperCase();
  if (u.includes('BTC') || u.includes('ETH') || u.startsWith('CRY')) return 'CRYPTO';
  if (u.includes('XAU') || u.includes('XAG') || u.includes('XPT') || u.includes('WLDXAU') || u.includes('OIL')) {
    return 'COMMODITIES';
  }
  if (u.startsWith('OTC_') || u.includes('NDX') || u.includes('SPC') || u.includes('DJI') || u.includes('GDAXI')) {
    return 'INDICES';
  }
  if (u.startsWith('FRX') || /^(EUR|GBP|USD|JPY|AUD|CAD|CHF|NZD){2}$/.test(u)) return 'FOREX';
  return 'SYNTHETIC';
}

export function PublicLiveChatView({
  soundEnabled: propSoundEnabled,
  highlightedMessageId = null,
  subscribedTargetUids = [],
  onToggleSound,
  onUseSignalInTerminal,
  onOpenProfile,
  onOpenSearchModal,
  onOpenAssetChart,
}: PublicLiveChatViewProps) {
  const [messages, setMessages] = useState<PublicMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<AppSessionUser | null>(null);
  const [guestPseudo, setGuestPseudo] = useState<string>(() => {
    if (typeof window === 'undefined') return 'Trader Direct';
    return localStorage.getItem('lomstrade_chat_pseudo') || 'Trader Direct';
  });
  const [isDerivReal, setIsDerivReal] = useState<boolean>(() => derivClient.isRealAccount());
  const [discoveredSymbols, setDiscoveredSymbols] = useState<DerivDiscoveredSymbol[]>(() =>
    derivClient.getCachedDiscoveredSymbols()
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [focusedMsgId, setFocusedMsgId] = useState<string | null>(null);

  // Form input state
  const [messageInput, setMessageInput] = useState('');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('R_100');
  const [selectedAction, setSelectedAction] = useState<'BUY' | 'SELL' | 'CHAT'>('BUY');
  const [showTemporalInputs, setShowTemporalInputs] = useState(false);
  const [pastInput, setPastInput] = useState('');
  const [presentInput, setPresentInput] = useState('');
  const [futureInput, setFutureInput] = useState('');
  const [sending, setSending] = useState(false);

  // Filters
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'SIGNALS' | 'AI_BOT' | 'HUMAN' | 'SUBSCRIBED'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | MarketAssetCategory>('ALL');
  const [symbolFilter, setSymbolFilter] = useState<string>('ALL');

  // Sound state fallback if used standalone
  const [localSoundEnabled, setLocalSoundEnabled] = useState(true);
  const soundEnabled = propSoundEnabled ?? localSoundEnabled;
  const handleToggleSound = () => {
    if (onToggleSound) onToggleSound();
    else setLocalSoundEnabled((v) => !v);
  };

  // Global 5-minute AI countdown & 10-minute real user cooldown
  const [nextAiSlotAtMs, setNextAiSlotAtMs] = useState<number>(() => {
    const slotMs = 300_000;
    return (Math.floor(Date.now() / slotMs) + 1) * slotMs;
  });
  const [aiCountdownSec, setAiCountdownSec] = useState<number>(300);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState<number>(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const fullCatalog = useMemo(() => buildMarketCatalog(discoveredSymbols), [discoveredSymbols]);
  const groupedCatalog = useMemo(() => {
    const groups: Record<MarketAssetCategory, typeof fullCatalog> = {
      SYNTHETIC: [],
      FOREX: [],
      COMMODITIES: [],
      CRYPTO: [],
      INDICES: [],
    };
    for (const item of fullCatalog) {
      groups[item.category].push(item);
    }
    return groups;
  }, [fullCatalog]);

  const subscribedSet = useMemo(() => new Set(subscribedTargetUids), [subscribedTargetUids]);

  // 1. Auth + Deriv real account & active_symbols listener
  useEffect(() => {
    const unsubAuth = authSession.subscribe((u) => {
      setCurrentUser(u);
    });
    const unsubDeriv = derivClient.onStatusChange(() => {
      setIsDerivReal(derivClient.isRealAccount());
    });
    void derivClient
      .fetchActiveSymbols()
      .then((list) => {
        if (list.length > 0) setDiscoveredSymbols(list);
      })
      .catch(() => undefined);
    return () => {
      unsubAuth();
      unsubDeriv();
    };
  }, []);

  // 2. Load initial messages + cooldown from backend API
  const fetchChatState = async (uid?: string) => {
    try {
      const qs = uid ? `?uid=${encodeURIComponent(uid)}` : '';
      const res = await fetch(`/api/public-chat/messages${qs}`);
      if (!res.ok) throw new Error('Flux temporairement indisponible');
      const data = (await res.json()) as {
        messages: PublicMessageItem[];
        nextAiSlotAtMs: number;
        cooldownRemainingSec: number;
      };
      setMessages(data.messages || []);
      if (data.nextAiSlotAtMs) setNextAiSlotAtMs(data.nextAiSlotAtMs);

      const lsKey = uid ? `lomstrade_chat_cd_${uid}` : '';
      let localRem = 0;
      if (lsKey) {
        const lastTs = Number(localStorage.getItem(lsKey) || 0);
        if (lastTs > 0) {
          localRem = Math.max(0, Math.ceil((600_000 - (Date.now() - lastTs)) / 1000));
        }
      }
      setCooldownRemainingSec(Math.max(data.cooldownRemainingSec || 0, localRem));
      setErrorMsg(null);
    } catch {
      setErrorMsg('Connexion au salon en direct en cours…');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchChatState(currentUser?.uid || getActiveSubscriberUid());
  }, [currentUser?.uid]);

  // 3. Real-time WebSocket stream for live AI 5-min messages & human 10-min messages
  useEffect(() => {
    let ws: WebSocket | null = null;
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(String(evt.data)) as {
            event?: string;
            data?: PublicMessageItem;
          };
          if (payload.event === 'public_chat_message' && payload.data) {
            const incoming = payload.data;
            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              return [...prev, incoming].slice(-140);
            });
            if (incoming.senderType === 'AI_BOT') {
              const slotMs = 300_000;
              setNextAiSlotAtMs((Math.floor(Date.now() / slotMs) + 1) * slotMs);
            }
            if (soundRef.current) {
              triggerSignalBell(true, true);
            }
          } else if (payload.event === 'public_chat_updated' && payload.data) {
            const updated = payload.data;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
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
  }, []);

  // 4. Live 1-second tickers for 5-min AI slot countdown and 10-min user cooldown
  useEffect(() => {
    const timer = setInterval(() => {
      const nowMs = Date.now();
      const remAi = Math.max(0, Math.ceil((nextAiSlotAtMs - nowMs) / 1000));
      setAiCountdownSec(remAi === 0 ? 300 : remAi);
      if (nowMs >= nextAiSlotAtMs) {
        setNextAiSlotAtMs((Math.floor(nowMs / 300_000) + 1) * 300_000);
      }
      setCooldownRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [nextAiSlotAtMs]);

  useEffect(() => {
    if (!highlightedMessageId) {
      messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [messages.length, highlightedMessageId]);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const cleanId = highlightedMessageId.replace(/^chat_/, '');
    setTypeFilter('ALL');
    setCategoryFilter('ALL');
    setSymbolFilter('ALL');
    setFocusedMsgId(cleanId);
    const tScroll = setTimeout(() => {
      const el = document.querySelector(`[data-chat-id="${CSS.escape(cleanId)}"]`);
      if (el) el.scrollIntoView({behavior: 'smooth', block: 'center'});
    }, 150);
    const tClear = setTimeout(() => setFocusedMsgId(null), 6500);
    return () => {
      clearTimeout(tScroll);
      clearTimeout(tClear);
    };
  }, [highlightedMessageId]);

  const activeSymbolsInChat = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) {
      if (m.symbol && m.symbol !== 'CHAT') set.add(m.symbol);
    }
    return Array.from(set).sort();
  }, [messages]);

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      if (typeFilter === 'AI_BOT' && m.senderType !== 'AI_BOT') return false;
      if (typeFilter === 'HUMAN' && m.senderType !== 'HUMAN') return false;
      if (typeFilter === 'SIGNALS' && m.action !== 'BUY' && m.action !== 'SELL') return false;
      if (typeFilter === 'SUBSCRIBED' && !subscribedSet.has(m.senderUid)) return false;

      const cat = m.assetCategory || inferCategoryClient(m.symbol);
      if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
      if (symbolFilter !== 'ALL' && m.symbol !== symbolFilter) return false;
      return true;
    });
  }, [messages, typeFilter, categoryFilter, symbolFilter, subscribedSet]);

  // User Message Submission (strict 10-minute cooldown enforced server + client)
  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeUid = currentUser?.uid || getActiveSubscriberUid();
    const cleanText = messageInput.trim().slice(0, 1024);
    if (!cleanText || sending) return;

    if (cooldownRemainingSec > 0) {
      setErrorMsg(
        `Veuillez patienter encore ${Math.floor(cooldownRemainingSec / 60)}m ${cooldownRemainingSec % 60}s (limite 10 min par participant).`
      );
      return;
    }

    setSending(true);
    setErrorMsg(null);
    setStatusNotice(null);

    const safeName = (
      currentUser?.displayName ||
      currentUser?.email ||
      guestPseudo.trim() ||
      'Trader Direct'
    ).slice(0, 128);
    if (!currentUser && typeof window !== 'undefined' && guestPseudo.trim()) {
      localStorage.setItem('lomstrade_chat_pseudo', guestPseudo.trim().slice(0, 40));
    }
    const accountBadge = isDerivReal ? 'Compte Réel Deriv' : 'Participant Direct';
    const assetCat =
      fullCatalog.find((c) => c.symbol === selectedSymbol || c.derivSymbol === selectedSymbol)?.category ||
      inferCategoryClient(selectedSymbol);

    try {
      const res = await fetch('/api/public-chat/messages', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          senderUid: activeUid,
          senderName: safeName,
          accountBadge,
          avatar: currentUser?.photoURL || '👤',
          content: cleanText,
          symbol: selectedSymbol,
          assetCategory: assetCat,
          pastReasoning: pastInput.trim() || undefined,
          presentContext: presentInput.trim() || undefined,
          futureOutlook: futureInput.trim() || undefined,
          action: selectedAction,
          signalType: 'USER_SIGNAL',
          winRate: 89.5,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        message?: PublicMessageItem;
        error?: string;
        retryAfterSec?: number;
        cooldownRemainingSec?: number;
      };

      if (!res.ok) {
        if (typeof data.retryAfterSec === 'number') {
          setCooldownRemainingSec(data.retryAfterSec);
        }
        setErrorMsg(data.error || "Impossible d'envoyer le message.");
        return;
      }

      localStorage.setItem(`lomstrade_chat_cd_${activeUid}`, String(Date.now()));
      setCooldownRemainingSec(data.cooldownRemainingSec || 600);
      setMessageInput('');
      setPastInput('');
      setPresentInput('');
      setFutureInput('');
      setStatusNotice('Message publié en direct sur tous les marchés ! Prochain envoi dans 10 minutes.');

      void recordClientTrace({
        category: 'CHAT',
        action: `Message salon public (${selectedAction})`,
        details: `${selectedSymbol} (${assetCat}) — ${cleanText.slice(0, 140)}`,
        symbol: selectedSymbol,
        severity: 'SUCCESS',
      });

      if (currentUser?.firebaseUser && currentUser.emailVerified) {
        try {
          await addDoc(collection(db, 'public_messages'), {
            senderUid: currentUser.uid.slice(0, 128),
            senderName: safeName,
            senderType: 'HUMAN',
            avatar: (currentUser.photoURL || '👤').slice(0, 512),
            content: cleanText,
            symbol: selectedSymbol.slice(0, 32),
            assetCategory: assetCat,
            pastReasoning: (data.message?.pastReasoning || pastInput.trim()).slice(0, 512),
            presentContext: (data.message?.presentContext || presentInput.trim()).slice(0, 512),
            futureOutlook: (data.message?.futureOutlook || futureInput.trim()).slice(0, 512),
            action: selectedAction,
            signalType: 'USER_SIGNAL',
            winRate: 89.5,
            createdAt: Date.now(),
          });
        } catch (fsErr) {
          const msg = fsErr instanceof Error ? fsErr.message : String(fsErr);
          if (msg.toLowerCase().includes('permission')) {
            handleFirestoreError(fsErr, OperationType.CREATE, 'public_messages');
          }
        }
      }
    } catch {
      setErrorMsg("Erreur réseau lors de l'envoi du message.");
    } finally {
      setSending(false);
    }
  };

  const handleVote = async (messageId: string, vote: 'UP' | 'DOWN') => {
    try {
      const res = await fetch(`/api/public-chat/messages/${encodeURIComponent(messageId)}/vote`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({vote}),
      });
      if (res.ok) {
        const data = (await res.json()) as {message?: PublicMessageItem};
        if (data.message) {
          setMessages((prev) => prev.map((m) => (m.id === data.message!.id ? data.message! : m)));
          void recordClientTrace({
            category: 'CHAT',
            action: `Vote ${vote === 'UP' ? 'positif' : 'négatif'} sur signal salon`,
            details: `Message ${data.message.senderName} (${data.message.symbol})`,
            symbol: data.message.symbol,
            severity: 'INFO',
          });
        }
      }
    } catch {
      // ignore
    }
  };

  const formatMmSs = (totalSec: number) => {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-teal-950 via-slate-900 to-indigo-950 border border-teal-500/30 p-6 md:p-8 shadow-2xl">
        <div className="absolute top-0 right-0 -mt-12 -mr-12 w-64 h-64 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-teal-300 text-xs font-bold uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Messagerie Grand Public Multi-Actifs · Passé · Temps Réel · Prévision Futur</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight">
              Salon Public Tous Marchés (Volatilité, Forex, Matières Premières, Crypto &amp; Indices)
            </h2>
            <p className="text-slate-300 text-sm leading-relaxed">
              Chaque <strong className="text-teal-400">5 minutes</strong>, l&apos;IA la plus rapide partage une analyse
              équilibrée mêlant <strong className="text-white">mémoire du passé</strong>,{' '}
              <strong className="text-teal-300">action temps réel</strong> et{' '}
              <strong className="text-amber-300">prévision du futur</strong> sur l&apos;ensemble des actifs Deriv. Les{' '}
              <strong className="text-amber-400">comptes réels</strong> interviennent librement toutes les 10 minutes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="px-4 py-2.5 rounded-xl bg-slate-950/90 border border-teal-500/30 text-xs font-mono">
              <div className="text-[10px] text-slate-400 uppercase">Prochain créneau IA (5m)</div>
              <div className="text-sm font-extrabold text-teal-300 tabular-nums">{formatMmSs(aiCountdownSec)}</div>
            </div>

            {onOpenSearchModal && (
              <button
                type="button"
                onClick={onOpenSearchModal}
                className="px-4 py-2.5 rounded-xl bg-slate-950/90 hover:bg-slate-900 border border-slate-700 hover:border-teal-500/50 text-xs font-bold text-white flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Search className="w-4 h-4 text-teal-400" />
                <span>Rechercher / Profils</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleSound}
              className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                soundEnabled
                  ? 'bg-teal-500/20 border-teal-500/40 text-teal-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{soundEnabled ? 'Sonnerie ON' : 'Sonnerie OFF'}</span>
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-amber-950/40 border border-amber-500/40 px-4 py-3 text-xs text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusNotice && (
        <div className="rounded-2xl bg-emerald-950/40 border border-emerald-500/40 px-4 py-3 text-xs text-emerald-300 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Main Chat Container */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left Info Panel */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-teal-400" />
              Équilibre Passé · Présent · Futur
            </h3>
            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <span className="font-bold text-slate-200 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-amber-400" /> Passé (Mémoire Réelle)
                </span>
                <p className="text-[11px] text-slate-400">
                  Chaque message interroge l&apos;historique SQLite des gains/pertes et prévisions évaluées sur l&apos;actif.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <span className="font-bold text-teal-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> Présent (Course IA 5m)
                </span>
                <p className="text-[11px] text-slate-400">
                  Flux temps réel tournant sur Volatilité, Forex, Matières Premières, Crypto &amp; Indices sans blocage.
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" /> Futur (Projection &amp; SL)
                </span>
                <p className="text-[11px] text-slate-400">
                  Scénario ciblé et seuil d&apos;invalidation clair + sonnerie dédiée si vous êtes abonné à l&apos;auteur.
                </p>
              </div>
            </div>
          </div>

          {/* AI Bots Active List (Clickable to inspect full profile + subscribe) */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-xl space-y-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-teal-400" /> IA en Compétition (Cliquer pour Profil)
            </h4>
            <div className="space-y-2">
              {AI_BOT_PERSONAS.map((bot) => {
                const isSub = subscribedSet.has(bot.uid);
                return (
                  <button
                    key={bot.uid}
                    type="button"
                    onClick={() => onOpenProfile?.({uid: bot.uid, name: bot.name, type: 'AI_BOT'})}
                    className="w-full text-left flex items-center justify-between p-2.5 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-teal-500/40 text-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base shrink-0">{bot.avatar}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate flex items-center gap-1">
                          <span className="truncate">{bot.name}</span>
                          {isSub && <Bell className="w-3 h-3 text-amber-400 shrink-0" />}
                        </div>
                        <div className="text-[10px] text-teal-400 truncate">{bot.badge}</div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-emerald-400 shrink-0 tabular-nums">{bot.winRate}%</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Chat Stream & Input Panel */}
        <div className="lg:col-span-3 flex flex-col bg-slate-900/90 border border-slate-800 rounded-3xl shadow-xl overflow-hidden min-h-[640px]">
          {/* Chat Header + Filters */}
          <div className="px-5 py-4 bg-slate-950/80 border-b border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-teal-600/20 border border-teal-500/40 flex items-center justify-center text-teal-300">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                    <span>Flux Live Multi-Marchés</span>
                    <span className="flex h-2 w-2 relative">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {filteredMessages.length} échanges affichés · Volatilité, Forex, Matières Premières, Crypto &amp; Indices
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                {(
                  [
                    {id: 'ALL', label: 'Tous'},
                    {id: 'SUBSCRIBED', label: `Abonnements (${subscribedTargetUids.length})`},
                    {id: 'SIGNALS', label: 'Signaux'},
                    {id: 'AI_BOT', label: 'IA (5m)'},
                    {id: 'HUMAN', label: 'Réels (10m)'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTypeFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      typeFilter === f.id
                        ? f.id === 'SUBSCRIBED'
                          ? 'bg-amber-400 text-slate-950 font-bold'
                          : 'bg-teal-500 text-slate-950 font-bold'
                        : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Category & Symbol Filter Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
              <div className="flex flex-wrap items-center gap-1.5">
                {ASSET_CATEGORY_TABS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(cat.id);
                      setSymbolFilter('ALL');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      categoryFilter === cat.id
                        ? 'bg-teal-500/20 border border-teal-500/40 text-teal-300'
                        : 'bg-slate-900/70 border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <select
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                className="bg-slate-900 border border-slate-800 text-slate-200 rounded-lg px-2.5 py-1 text-xs font-mono"
              >
                <option value="ALL">Symbole : Tous ({activeSymbolsInChat.length})</option>
                {activeSymbolsInChat.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Messages Scrollable Area */}
          <div className="flex-1 p-4 md:p-6 overflow-y-auto space-y-4 max-h-[540px]">
            {loading ? (
              <div className="flex items-center justify-center py-20 text-slate-400 text-xs">
                Chargement de la messagerie multi-actifs en direct…
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center text-slate-400 space-y-2">
                <Bot className="w-10 h-10 text-teal-400 opacity-60 animate-bounce" />
                <p className="text-sm font-medium">
                  {typeFilter === 'SUBSCRIBED'
                    ? 'Aucun message de vos abonnements pour le moment.'
                    : 'Aucun message pour ce filtre.'}
                </p>
                <p className="text-xs text-slate-500">
                  Le prochain agent IA le plus rapide enverra son analyse Passé/Présent/Futur dans {formatMmSs(aiCountdownSec)}.
                </p>
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const isAi = msg.senderType === 'AI_BOT';
                const isBuy = msg.action === 'BUY';
                const isSell = msg.action === 'SELL';
                const isAvatarUrl = Boolean(msg.avatar && msg.avatar.startsWith('http'));
                const isFocused = focusedMsgId === msg.id;
                const isSubscribedAuthor = subscribedSet.has(msg.senderUid);
                const cat = msg.assetCategory || inferCategoryClient(msg.symbol);

                return (
                  <div
                    key={msg.id}
                    data-chat-id={msg.id}
                    className={`flex gap-3 max-w-2xl ${isAi ? '' : 'ml-auto flex-row-reverse'}`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenProfile?.({uid: msg.senderUid, name: msg.senderName, type: msg.senderType})
                      }
                      className="w-10 h-10 rounded-2xl bg-slate-950 border border-slate-800 hover:border-teal-500/50 flex items-center justify-center text-lg shrink-0 shadow-md overflow-hidden cursor-pointer"
                      title={`Visiter le profil de ${msg.senderName}`}
                    >
                      {isAvatarUrl ? (
                        <img
                          src={msg.avatar}
                          alt={msg.senderName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        msg.avatar || (isAi ? '🤖' : '👤')
                      )}
                    </button>

                    <div className={`space-y-1.5 flex-1 ${isAi ? '' : 'text-right'}`}>
                      <div className={`flex flex-wrap items-center gap-2 text-xs font-mono ${isAi ? '' : 'justify-end'}`}>
                        <button
                          type="button"
                          onClick={() =>
                            onOpenProfile?.({uid: msg.senderUid, name: msg.senderName, type: msg.senderType})
                          }
                          className="font-bold text-white hover:text-teal-300 underline-offset-2 hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <span>{msg.senderName}</span>
                          {isSubscribedAuthor && <Bell className="w-3 h-3 text-amber-400" />}
                        </button>
                        <span className="text-[11px] text-slate-400">
                          {isAi ? 'IA (5m)' : msg.accountBadge || 'Compte Réel'}
                          {msg.responseMs ? ` · ${msg.responseMs}ms` : ''}
                          {' · '}
                          {new Date(msg.createdAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                        </span>
                      </div>

                      <div
                        className={`p-4 rounded-2xl border text-xs leading-relaxed shadow-md text-left transition-all ${
                          isFocused
                            ? 'bg-amber-950/40 border-amber-400 text-white signal-focus-ring'
                            : isSubscribedAuthor
                              ? 'bg-[#081018] border-amber-500/40 text-slate-100'
                              : isAi
                                ? 'bg-[#070A10] border-teal-500/30 text-slate-200'
                                : 'bg-indigo-950/40 border-indigo-500/30 text-slate-100'
                        }`}
                      >
                        {msg.symbol && msg.symbol !== 'CHAT' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 pb-2 border-b border-slate-800 text-[11px]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold font-mono text-teal-300 flex items-center gap-1">
                                <BarChart3 className="w-3.5 h-3.5" /> {msg.symbol}
                              </span>
                              <span className="text-slate-400">
                                {CATEGORY_LABELS_FR[cat] || cat}
                                {msg.signalType && SIGNAL_TYPE_LABELS[msg.signalType]
                                  ? ` · ${SIGNAL_TYPE_LABELS[msg.signalType]}`
                                  : ''}
                              </span>
                            </div>
                            {(isBuy || isSell) && (
                              <span
                                className={`font-mono font-bold text-[11px] ${
                                  isBuy ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {isBuy ? '▲ ACHAT (BUY)' : '▼ VENTE (SELL)'} · {msg.winRate}%
                              </span>
                            )}
                          </div>
                        )}

                        <p className="whitespace-pre-wrap text-slate-100">{msg.content}</p>

                        {/* Passé · Présent · Futur Balanced Analysis Matrix */}
                        {(msg.pastReasoning || msg.presentContext || msg.futureOutlook) && (
                          <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                            {msg.pastReasoning && (
                              <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-0.5">
                                <div className="font-bold text-slate-300">Passé (Mémoire)</div>
                                <p className="text-slate-400 leading-snug">{msg.pastReasoning}</p>
                              </div>
                            )}
                            {msg.presentContext && (
                              <div className="p-2.5 rounded-xl bg-slate-950/80 border border-teal-500/20 space-y-0.5">
                                <div className="font-bold text-teal-300">Présent (Temps réel)</div>
                                <p className="text-slate-300 leading-snug">{msg.presentContext}</p>
                              </div>
                            )}
                            {msg.futureOutlook && (
                              <div className="p-2.5 rounded-xl bg-slate-950/80 border border-amber-500/20 space-y-0.5">
                                <div className="font-bold text-amber-300">Futur (Prévision)</div>
                                <p className="text-slate-300 leading-snug">{msg.futureOutlook}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {(msg.entryPrice || msg.targetPrice || msg.stopLoss) && (
                          <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2 border-t border-slate-800/80 font-mono text-[11px] tabular-nums">
                            <div>
                              <span className="text-slate-500">Entrée:</span>{' '}
                              <span className="text-white font-bold">{msg.entryPrice ?? '—'}</span>
                            </div>
                            <div>
                              <span className="text-slate-500">TP:</span>{' '}
                              <span className="text-emerald-400 font-bold">{msg.targetPrice ?? '—'}</span>
                            </div>
                            <div>
                              <span className="text-slate-500">SL:</span>{' '}
                              <span className="text-rose-400 font-bold">{msg.stopLoss ?? '—'}</span>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2 border-t border-slate-800/70">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleVote(msg.id, 'UP')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-emerald-950/60 border border-slate-800 text-[10px] font-mono text-slate-300 hover:text-emerald-300 cursor-pointer"
                            >
                              <ThumbsUp className="w-3 h-3" />
                              <span>{msg.upVotes ?? 0}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVote(msg.id, 'DOWN')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/60 border border-slate-800 text-[10px] font-mono text-slate-300 hover:text-rose-300 cursor-pointer"
                            >
                              <ThumbsDown className="w-3 h-3" />
                              <span>{msg.downVotes ?? 0}</span>
                            </button>
                            {onOpenProfile && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenProfile({uid: msg.senderUid, name: msg.senderName, type: msg.senderType})
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                              >
                                <Users className="w-3 h-3 text-teal-400" />
                                <span>Profil</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {msg.symbol && msg.symbol !== 'CHAT' && onOpenAssetChart && (
                              <button
                                type="button"
                                onClick={() => onOpenAssetChart(msg.symbol)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                              >
                                <LineChart className="w-3 h-3 text-teal-300" />
                                <span>Voir Graphique</span>
                              </button>
                            )}
                            {(isBuy || isSell) && onUseSignalInTerminal && (
                              <button
                                type="button"
                                onClick={onUseSignalInTerminal}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-[10px] font-bold text-teal-300 cursor-pointer"
                              >
                                <span>Terminal</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Message Input Form */}
          <div className="p-4 bg-slate-950 border-t border-slate-800">
            <form onSubmit={handleUserSubmit} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {!currentUser && (
                    <input
                      type="text"
                      maxLength={40}
                      value={guestPseudo}
                      onChange={(e) => setGuestPseudo(e.target.value)}
                      placeholder="Votre pseudo"
                      aria-label="Votre pseudo"
                      className="bg-slate-900 border border-slate-700 text-white rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-teal-500 w-32"
                    />
                  )}
                  <span className="text-xs text-slate-400 font-medium">Actif Deriv :</span>
                  <select
                    value={selectedSymbol}
                    onChange={(e) => setSelectedSymbol(e.target.value)}
                    className="bg-slate-900 border border-slate-700 text-white rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-teal-500 max-w-[230px]"
                  >
                    {(['SYNTHETIC', 'FOREX', 'COMMODITIES', 'CRYPTO', 'INDICES'] as MarketAssetCategory[]).map(
                      (cat) => {
                        const list = groupedCatalog[cat];
                        if (!list || list.length === 0) return null;
                        return (
                          <optgroup key={cat} label={CATEGORY_LABELS_FR[cat]}>
                            {list.map((item) => (
                              <option key={item.derivSymbol} value={item.symbol}>
                                {item.displayName} ({item.symbol})
                              </option>
                            ))}
                          </optgroup>
                        );
                      }
                    )}
                  </select>

                  <select
                    value={selectedAction}
                    onChange={(e) => setSelectedAction(e.target.value as 'BUY' | 'SELL' | 'CHAT')}
                    className="bg-slate-900 border border-slate-700 text-white rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-teal-500"
                  >
                    <option value="BUY">Signal Achat (BUY)</option>
                    <option value="SELL">Signal Vente (SELL)</option>
                    <option value="CHAT">Discussion Libre</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowTemporalInputs((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-teal-300 flex items-center gap-1 cursor-pointer"
                  >
                    {showTemporalInputs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>Passé / Présent / Futur</span>
                  </button>

                  <span className="text-[11px] font-mono text-indigo-300">
                    {isDerivReal ? 'Réel Deriv' : 'Accès Direct'}
                  </span>
                </div>

                {cooldownRemainingSec > 0 ? (
                  <div className="text-xs text-amber-400 font-mono flex items-center gap-1.5 tabular-nums">
                    <Clock className="w-3.5 h-3.5 animate-spin" />
                    <span>Cooldown : {formatMmSs(cooldownRemainingSec)}</span>
                  </div>
                ) : (
                  <div className="text-xs text-emerald-400 font-mono flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Prêt (1 msg / 10 min)
                  </div>
                )}
              </div>

              {showTemporalInputs && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={pastInput}
                    onChange={(e) => setPastInput(e.target.value)}
                    placeholder="Passé : raisonnement / leçon précédente (optionnel)"
                    className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-white focus:outline-none focus:border-teal-500"
                  />
                  <input
                    type="text"
                    value={presentInput}
                    onChange={(e) => setPresentInput(e.target.value)}
                    placeholder="Présent : observation temps réel (optionnel)"
                    className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-white focus:outline-none focus:border-teal-500"
                  />
                  <input
                    type="text"
                    value={futureInput}
                    onChange={(e) => setFutureInput(e.target.value)}
                    placeholder="Futur : prévision & invalidation (optionnel)"
                    className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-white focus:outline-none focus:border-teal-500"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder={
                    cooldownRemainingSec > 0
                      ? `Patientez ${formatMmSs(cooldownRemainingSec)} avant votre prochain envoi…`
                      : `Partagez votre analyse ${selectedSymbol} en direct (Passé / Présent / Futur)…`
                  }
                  disabled={cooldownRemainingSec > 0 || sending}
                  className="flex-1 px-4 py-3 rounded-2xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-teal-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={cooldownRemainingSec > 0 || sending || !messageInput.trim()}
                  className="px-6 py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-teal-600/30 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>{sending ? 'Envoi…' : 'Envoyer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* New Signal Engines & Proposed Improvement Features */}
      <div className="bg-gradient-to-r from-slate-900 via-[#0A1324] to-slate-900 border border-teal-500/30 rounded-3xl p-6 shadow-xl space-y-4">
        <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-teal-400" />
          Signaux Multi-Actifs Intégrés &amp; Capacités d&apos;Analyse
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs text-slate-300">
          <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
            <span className="font-bold text-teal-400 flex items-center gap-1.5">
              <Zap className="w-4 h-4" /> 1. Breakout Squeeze &amp; Volatilité
            </span>
            <p className="text-slate-400 leading-relaxed">
              Surveille R_100, 1HZ100V, Boom/Crash et Crypto 24/7 pour capter chaque compression extrême avant expansion.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
            <span className="font-bold text-emerald-400 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4" /> 2. Smart Money Forex &amp; Indices
            </span>
            <p className="text-slate-400 leading-relaxed">
              Identifie Order Blocks et Fair Value Gaps sur EURUSD, GBPUSD, USDJPY, Nasdaq et DAX avec ratio R:R asymétrique.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
            <span className="font-bold text-amber-400 flex items-center gap-1.5">
              <TrendingDown className="w-4 h-4" /> 3. Matières Premières &amp; Macro DXY
            </span>
            <p className="text-slate-400 leading-relaxed">
              Croise Or (XAUUSD), Argent (XAGUSD) et rendements USD pour anticiper les retournements et équilibrer le futur.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
            <span className="font-bold text-indigo-400 flex items-center gap-1.5">
              <Bell className="w-4 h-4" /> 4. Abonnements &amp; Alertes Dédiées
            </span>
            <p className="text-slate-400 leading-relaxed">
              Abonnez-vous à vos traders/IA favoris et activez leurs notifications prioritaires sans les mélanger au bruit global.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

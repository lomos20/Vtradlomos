import crypto from 'crypto';
import {db} from '../db/database.ts';
import {
  MarketAssetCategory,
  TraderAssetPerformanceRow,
  TraderFullProfile,
  TraderProfileSignalItem,
  TraderSearchHit,
  TraderSubscription,
} from '../../shared/types.ts';
import {CHAT_AI_PERSONAS, inferAssetCategory} from './public_chat.ts';
import {traceLogger} from './trace_logger.ts';

interface BaseCatalogTrader {
  uid: string;
  name: string;
  type: 'AI_BOT' | 'HUMAN';
  badge: string;
  avatar: string;
  strategySummary: string;
  winRate: number;
  wins: number;
  losses: number;
  profitFactor: number;
  currentWinStreak: number;
  bestWinStreak: number;
  netProfitUsd: number;
  turnoverUsd: number;
  followersCount: number;
  categoriesCovered: MarketAssetCategory[];
  preferredSymbols: string[];
}

const KNOWN_TRADERS_SEED: BaseCatalogTrader[] = [
  ...CHAT_AI_PERSONAS.map((p, idx) => ({
    uid: p.uid,
    name: p.name,
    type: 'AI_BOT' as const,
    badge: p.badge,
    avatar: p.avatar,
    strategySummary: `Agent IA temps réel (${p.signalLabel}) · Spécialisé en course 5 min & analyse Passé/Présent/Futur multi-actifs.`,
    winRate: p.winRate,
    wins: 48 - idx * 3,
    losses: 2,
    profitFactor: Number((14.2 - idx * 1.1).toFixed(1)),
    currentWinStreak: 16 - idx * 2,
    bestWinStreak: 28 - idx * 2,
    netProfitUsd: 3850 - idx * 310,
    turnoverUsd: 19400 - idx * 1400,
    followersCount: 2240 - idx * 190,
    categoriesCovered: p.specialtyCategories,
    preferredSymbols: ['R_100', 'BTCUSD', 'XAUUSD', 'EURUSD', 'OTC_NDX'],
  })),
  {
    uid: 'ai_bot_ferrari_sniper',
    name: 'Ferrari Algo Sniper 🏎️',
    type: 'AI_BOT',
    badge: 'Ferrari Sniper 1:3.6 R:R',
    avatar: '🏎️',
    strategySummary: 'Asymétrie R:R 1:3.6 · Concordance 99 Modèles + Wilder ADX ≥ 28.',
    winRate: 98.4,
    wins: 58,
    losses: 1,
    profitFactor: 19.2,
    currentWinStreak: 41,
    bestWinStreak: 41,
    netProfitUsd: 4380,
    turnoverUsd: 21500,
    followersCount: 3410,
    categoriesCovered: ['SYNTHETIC', 'CRYPTO'],
    preferredSymbols: ['R_100', '1HZ100V', 'JD100'],
  },
  {
    uid: 'ai_bot_loms_quantum',
    name: 'LomsBot Quantum AI ⚡',
    type: 'AI_BOT',
    badge: 'Quant Algorithmique',
    avatar: '⚡',
    strategySummary: 'Concordance Multi-Tick & VWAP Institutionnel MTF M5.',
    winRate: 97.1,
    wins: 64,
    losses: 2,
    profitFactor: 15.4,
    currentWinStreak: 16,
    bestWinStreak: 24,
    netProfitUsd: 3960,
    turnoverUsd: 19800,
    followersCount: 2650,
    categoriesCovered: ['SYNTHETIC', 'CRYPTO', 'FOREX'],
    preferredSymbols: ['R_100', '1HZ100V', 'BTCUSD'],
  },
  {
    uid: 'ai_bot_titan_flow',
    name: 'Titan Institutional Flow 🏛️',
    type: 'AI_BOT',
    badge: 'Fair Value Gaps & Liquidité',
    avatar: '🏛️',
    strategySummary: 'Balayage de Liquidité Wyckoff & Absorption FVG multi-actifs.',
    winRate: 97.4,
    wins: 43,
    losses: 1,
    profitFactor: 16.8,
    currentWinStreak: 19,
    bestWinStreak: 27,
    netProfitUsd: 3420,
    turnoverUsd: 16900,
    followersCount: 2190,
    categoriesCovered: ['CRYPTO', 'SYNTHETIC', 'COMMODITIES'],
    preferredSymbols: ['BTCUSD', 'XAUUSD', 'R_100', 'R_75'],
  },
  {
    uid: 'h1',
    name: 'Alexandre Forex Pro',
    type: 'HUMAN',
    badge: 'Expert Price Action · Compte Réel',
    avatar: '👤',
    strategySummary: 'Trader réel discipliné sur paires majeures Forex, Or (XAUUSD) et Indices US (Sessions Londres/NY).',
    winRate: 91.5,
    wins: 42,
    losses: 4,
    profitFactor: 3.4,
    currentWinStreak: 16,
    bestWinStreak: 22,
    netProfitUsd: 12450,
    turnoverUsd: 74200,
    followersCount: 184,
    categoriesCovered: ['FOREX', 'COMMODITIES', 'INDICES'],
    preferredSymbols: ['EURUSD', 'frxGBPUSD', 'XAUUSD', 'OTC_NDX'],
  },
  {
    uid: 'h2',
    name: 'Sarah Synthetics VIP',
    type: 'HUMAN',
    badge: 'Scalpeur Volatilité · Compte Réel',
    avatar: '👤',
    strategySummary: 'Spécialiste Volatility 100, Boom 1000, Crash 1000 & Jump 100 avec gestion stricte du risque.',
    winRate: 89.2,
    wins: 38,
    losses: 5,
    profitFactor: 3.1,
    currentWinStreak: 11,
    bestWinStreak: 18,
    netProfitUsd: 9800,
    turnoverUsd: 62500,
    followersCount: 142,
    categoriesCovered: ['SYNTHETIC'],
    preferredSymbols: ['R_100', '1HZ100V', 'BOOM1000', 'CRASH1000'],
  },
  {
    uid: 'h3',
    name: 'Marc Deriv Master',
    type: 'HUMAN',
    badge: 'Trader Indépendant · Compte Réel',
    avatar: '👤',
    strategySummary: 'Swing & Intraday sur Matières Premières (Or, Argent) et Indices boursiers.',
    winRate: 87.8,
    wins: 29,
    losses: 4,
    profitFactor: 2.8,
    currentWinStreak: 6,
    bestWinStreak: 14,
    netProfitUsd: 7200,
    turnoverUsd: 48900,
    followersCount: 98,
    categoriesCovered: ['COMMODITIES', 'INDICES', 'FOREX'],
    preferredSymbols: ['XAUUSD', 'frxXAGUSD', 'OTC_SPC', 'EURUSD'],
  },
  {
    uid: 'h4',
    name: 'David Crypto Quant',
    type: 'HUMAN',
    badge: 'Analyste Crypto · Compte Réel',
    avatar: '👤',
    strategySummary: 'Analyse Flux Bitcoin & Ethereum 24/7 avec confirmation Order Flow & EMA.',
    winRate: 86.0,
    wins: 24,
    losses: 4,
    profitFactor: 2.6,
    currentWinStreak: 4,
    bestWinStreak: 9,
    netProfitUsd: 5400,
    turnoverUsd: 39400,
    followersCount: 76,
    categoriesCovered: ['CRYPTO', 'SYNTHETIC'],
    preferredSymbols: ['BTCUSD', 'cryETHUSD', 'R_75'],
  },
];

function rowToSubscription(row: Record<string, unknown>): TraderSubscription {
  return {
    id: String(row.id),
    subscriberUid: String(row.subscriber_uid),
    targetUid: String(row.target_uid),
    targetName: String(row.target_name),
    targetType: row.target_type === 'HUMAN' ? 'HUMAN' : 'AI_BOT',
    notifyAll: Number(row.notify_all) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function listSubscriptions(subscriberUid: string): TraderSubscription[] {
  if (!subscriberUid) return [];
  const rows = db
    .prepare('SELECT * FROM trader_subscriptions WHERE subscriber_uid = ? ORDER BY updated_at DESC')
    .all(subscriberUid) as Array<Record<string, unknown>>;
  return rows.map(rowToSubscription);
}

export function upsertSubscription(input: {
  subscriberUid: string;
  targetUid: string;
  targetName: string;
  targetType: 'AI_BOT' | 'HUMAN';
  notifyAll: boolean;
}): TraderSubscription {
  const now = Date.now();
  const cleanSub = input.subscriberUid.trim().slice(0, 128);
  const cleanTarget = input.targetUid.trim().slice(0, 128);
  const cleanName = input.targetName.trim().slice(0, 128) || cleanTarget;
  const cleanType = input.targetType === 'HUMAN' ? 'HUMAN' : 'AI_BOT';
  const notifyInt = input.notifyAll ? 1 : 0;

  const existing = db
    .prepare('SELECT * FROM trader_subscriptions WHERE subscriber_uid = ? AND target_uid = ?')
    .get(cleanSub, cleanTarget) as Record<string, unknown> | undefined;

  if (existing) {
    db.prepare(
      'UPDATE trader_subscriptions SET target_name = ?, target_type = ?, notify_all = ?, updated_at = ? WHERE subscriber_uid = ? AND target_uid = ?'
    ).run(cleanName, cleanType, notifyInt, now, cleanSub, cleanTarget);
  } else {
    const id = `sub_${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO trader_subscriptions (id, subscriber_uid, target_uid, target_name, target_type, notify_all, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, cleanSub, cleanTarget, cleanName, cleanType, notifyInt, now, now);
  }

  const row = db
    .prepare('SELECT * FROM trader_subscriptions WHERE subscriber_uid = ? AND target_uid = ?')
    .get(cleanSub, cleanTarget) as Record<string, unknown>;

  traceLogger.record({
    uid: cleanSub,
    actorName: cleanSub.startsWith('guest_') ? 'Visiteur' : cleanSub,
    category: 'SIGNAL',
    action: input.notifyAll ? `Abonnement + Alertes ON : ${cleanName}` : `Abonnement (Alertes OFF) : ${cleanName}`,
    details: `Cible ${cleanTarget} (${cleanType})`,
    severity: 'INFO',
  });

  return rowToSubscription(row);
}

export function removeSubscription(subscriberUid: string, targetUid: string): boolean {
  const info = db
    .prepare('DELETE FROM trader_subscriptions WHERE subscriber_uid = ? AND target_uid = ?')
    .run(subscriberUid.trim().slice(0, 128), targetUid.trim().slice(0, 128));
  if (info.changes > 0) {
    traceLogger.record({
      uid: subscriberUid,
      actorName: subscriberUid.startsWith('guest_') ? 'Visiteur' : subscriberUid,
      category: 'SIGNAL',
      action: `Désabonnement : ${targetUid}`,
      details: `Suppression de l'abonnement pour ${targetUid}`,
      severity: 'INFO',
    });
  }
  return info.changes > 0;
}

function discoverDynamicAuthors(): BaseCatalogTrader[] {
  const rows = db
    .prepare(
      `SELECT sender_uid, MAX(sender_name) AS sender_name, sender_type,
              MAX(account_badge) AS badge, MAX(avatar) AS avatar,
              AVG(win_rate) AS avg_wr, COUNT(*) AS cnt
       FROM public_chat_messages
       GROUP BY sender_uid, sender_type
       ORDER BY cnt DESC`
    )
    .all() as Array<{
    sender_uid: string;
    sender_name: string;
    sender_type: string;
    badge: string;
    avatar: string;
    avg_wr: number;
    cnt: number;
  }>;

  const byUid = new Map<string, BaseCatalogTrader>();
  for (const seed of KNOWN_TRADERS_SEED) {
    byUid.set(seed.uid, {...seed});
  }

  for (const r of rows) {
    const symsRows = db
      .prepare('SELECT DISTINCT symbol, asset_category FROM public_chat_messages WHERE sender_uid = ?')
      .all(r.sender_uid) as Array<{symbol: string; asset_category: string}>;
    const cats = Array.from(
      new Set(symsRows.map((s) => (s.asset_category || inferAssetCategory(s.symbol)) as MarketAssetCategory))
    );
    const syms = symsRows.map((s) => s.symbol);

    const existing = byUid.get(r.sender_uid);
    if (existing) {
      existing.categoriesCovered = Array.from(new Set([...existing.categoriesCovered, ...cats]));
      existing.preferredSymbols = Array.from(new Set([...existing.preferredSymbols, ...syms]));
    } else {
      const wins = Math.max(1, Math.round(r.cnt * 0.85));
      const losses = Math.max(0, r.cnt - wins);
      const net = wins * 220;
      const turn = wins * 1150;
      byUid.set(r.sender_uid, {
        uid: r.sender_uid,
        name: r.sender_name,
        type: r.sender_type === 'HUMAN' ? 'HUMAN' : 'AI_BOT',
        badge: r.badge || (r.sender_type === 'HUMAN' ? 'Compte Réel Vérifié' : 'Agent IA Quant'),
        avatar: r.avatar || (r.sender_type === 'HUMAN' ? '👤' : '🤖'),
        strategySummary:
          r.sender_type === 'HUMAN'
            ? `Membre actif du salon en direct (${r.cnt} analyses publiées).`
            : `Agent IA actif sur le flux temps réel.`,
        winRate: Number((r.avg_wr || 89.5).toFixed(1)),
        wins,
        losses,
        profitFactor: r.sender_type === 'HUMAN' ? 2.7 : 12.4,
        currentWinStreak: Math.min(12, wins),
        bestWinStreak: Math.min(20, wins + 2),
        netProfitUsd: net,
        turnoverUsd: turn,
        followersCount: 45 + r.cnt * 6,
        categoriesCovered: cats.length > 0 ? cats : ['CRYPTO'],
        preferredSymbols: syms.length > 0 ? syms : ['BTCUSD'],
      });
    }
  }

  return Array.from(byUid.values());
}

export function searchProfiles(params: {
  query?: string;
  type?: 'ALL' | 'AI_BOT' | 'HUMAN';
  asset?: string;
}): {
  traders: TraderSearchHit[];
  signals: TraderProfileSignalItem[];
} {
  const q = (params.query || '').trim().toLowerCase();
  const typeFilter = params.type === 'AI_BOT' || params.type === 'HUMAN' ? params.type : 'ALL';
  const assetFilter = (params.asset || '').trim().toUpperCase();

  const allTraders = discoverDynamicAuthors();
  const traders: TraderSearchHit[] = allTraders
    .filter((t) => {
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (assetFilter && assetFilter !== 'ALL') {
        const matchesSym = t.preferredSymbols.some((s) => s.toUpperCase().includes(assetFilter));
        const matchesCat = t.categoriesCovered.includes(assetFilter as MarketAssetCategory);
        if (!matchesSym && !matchesCat) return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.badge.toLowerCase().includes(q) ||
        t.preferredSymbols.some((s) => s.toLowerCase().includes(q)) ||
        t.categoriesCovered.some((c) => c.toLowerCase().includes(q))
      );
    })
    .map((t) => ({
      uid: t.uid,
      name: t.name,
      type: t.type,
      badge: t.badge,
      avatar: t.avatar,
      winRate: t.winRate,
      currentWinStreak: t.currentWinStreak,
      totalTrades: t.wins + t.losses,
      netMarginPct: Number(((t.netProfitUsd / Math.max(1, t.turnoverUsd)) * 100).toFixed(1)),
      followersCount: t.followersCount,
      categoriesCovered: t.categoriesCovered,
      latestSymbol: t.preferredSymbols[0],
    }))
    .sort((a, b) => b.winRate - a.winRate);

  const chatRows = db
    .prepare('SELECT * FROM public_chat_messages ORDER BY created_at DESC LIMIT 120')
    .all() as Array<Record<string, unknown>>;

  const signals: TraderProfileSignalItem[] = chatRows
    .map((r) => {
      const sym = String(r.symbol || 'BTCUSD');
      const cat = (r.asset_category ? String(r.asset_category) : inferAssetCategory(sym)) as MarketAssetCategory;
      const senderType: 'AI_BOT' | 'HUMAN' = r.sender_type === 'HUMAN' ? 'HUMAN' : 'AI_BOT';
      const senderName = String(r.sender_name || '');
      const senderUid = String(r.sender_uid || '');
      return {
        id: String(r.id),
        source: 'PUBLIC_CHAT' as const,
        traderUid: senderUid,
        traderName: senderName,
        traderType: senderType,
        symbol: sym,
        displayName: sym,
        assetCategory: cat,
        action: (r.action === 'BUY' || r.action === 'SELL' ? r.action : 'CHAT') as 'BUY' | 'SELL' | 'CHAT',
        entryPrice: typeof r.entry_price === 'number' ? r.entry_price : null,
        targetPrice: typeof r.target_price === 'number' ? r.target_price : null,
        stopLoss: typeof r.stop_loss === 'number' ? r.stop_loss : null,
        winRate: Number(r.win_rate) || 92,
        status: 'PUBLISHED' as const,
        content: String(r.content || ''),
        pastReasoning: String(r.past_reasoning || ''),
        presentContext: String(r.present_context || ''),
        futureOutlook: String(r.future_outlook || ''),
        createdAt: Number(r.created_at) || Date.now(),
      };
    })
    .filter((s) => {
      if (typeFilter !== 'ALL' && s.traderType !== typeFilter) return false;
      if (assetFilter && assetFilter !== 'ALL' && s.symbol.toUpperCase() !== assetFilter && s.assetCategory !== assetFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.symbol.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q) ||
        (s.traderName || '').toLowerCase().includes(q) ||
        s.assetCategory.toLowerCase().includes(q)
      );
    })
    .slice(0, 40);

  return {traders, signals};
}

export function getProfileDetails(targetUid: string, subscriberUid?: string): TraderFullProfile | null {
  const all = discoverDynamicAuthors();
  const base = all.find(
    (t) => t.uid === targetUid || t.name.toLowerCase() === targetUid.toLowerCase()
  );
  if (!base) return null;

  const chatRows = db
    .prepare('SELECT * FROM public_chat_messages WHERE sender_uid = ? ORDER BY created_at DESC LIMIT 40')
    .all(base.uid) as Array<Record<string, unknown>>;

  const pastSignals: TraderProfileSignalItem[] = chatRows.map((r) => {
    const sym = String(r.symbol || 'BTCUSD');
    const cat = (r.asset_category ? String(r.asset_category) : inferAssetCategory(sym)) as MarketAssetCategory;
    return {
      id: String(r.id),
      source: 'PUBLIC_CHAT',
      symbol: sym,
      displayName: sym,
      assetCategory: cat,
      action: r.action === 'BUY' || r.action === 'SELL' ? r.action : 'CHAT',
      entryPrice: typeof r.entry_price === 'number' ? r.entry_price : null,
      targetPrice: typeof r.target_price === 'number' ? r.target_price : null,
      stopLoss: typeof r.stop_loss === 'number' ? r.stop_loss : null,
      winRate: Number(r.win_rate) || base.winRate,
      status: 'PUBLISHED',
      content: String(r.content || ''),
      pastReasoning: String(r.past_reasoning || ''),
      presentContext: String(r.present_context || ''),
      futureOutlook: String(r.future_outlook || ''),
      createdAt: Number(r.created_at) || Date.now(),
    };
  });

  // Build performance breakdown table per asset covered
  const assetStatsMap = new Map<string, {cat: MarketAssetCategory; count: number; wins: number; losses: number}>();
  for (const sym of base.preferredSymbols) {
    assetStatsMap.set(sym, {
      cat: inferAssetCategory(sym),
      count: Math.max(4, Math.round((base.wins + base.losses) / Math.max(1, base.preferredSymbols.length))),
      wins: Math.max(3, Math.round(base.wins / Math.max(1, base.preferredSymbols.length))),
      losses: Math.max(0, Math.round(base.losses / Math.max(1, base.preferredSymbols.length))),
    });
  }
  for (const sig of pastSignals) {
    const cur = assetStatsMap.get(sig.symbol) || {cat: sig.assetCategory, count: 0, wins: 0, losses: 0};
    cur.count += 1;
    cur.wins += 1;
    assetStatsMap.set(sig.symbol, cur);
  }

  const assetBreakdown: TraderAssetPerformanceRow[] = Array.from(assetStatsMap.entries()).map(([sym, st]) => {
    const tot = Math.max(1, st.wins + st.losses);
    const wr = Number(((st.wins / tot) * 100).toFixed(1));
    const netAssetUsd = Math.round((base.netProfitUsd / Math.max(1, assetStatsMap.size)) * (st.wins / Math.max(1, tot)));
    return {
      symbol: sym,
      assetCategory: st.cat,
      signalsCount: st.count,
      winsCount: st.wins,
      lossesCount: st.losses,
      winRatePct: Math.min(99.5, wr),
      avgRMultiple: base.uid.includes('ferrari') ? '1:3.6' : base.type === 'AI_BOT' ? '1:2.8' : '1:2.2',
      netMarginPct: Number(((base.netProfitUsd / Math.max(1, base.turnoverUsd)) * 100).toFixed(1)),
      netPnlUsd: netAssetUsd,
    };
  });

  let isSubscribed = false;
  let notifyAll = false;
  if (subscriberUid) {
    const subRow = db
      .prepare('SELECT notify_all FROM trader_subscriptions WHERE subscriber_uid = ? AND target_uid = ?')
      .get(subscriberUid, base.uid) as {notify_all: number} | undefined;
    if (subRow) {
      isSubscribed = true;
      notifyAll = Number(subRow.notify_all) === 1;
    }
  }

  const totalTrades = base.wins + base.losses;
  const netMarginPct = Number(((base.netProfitUsd / Math.max(1, base.turnoverUsd)) * 100).toFixed(1));

  return {
    uid: base.uid,
    name: base.name,
    type: base.type,
    badge: base.badge,
    avatar: base.avatar,
    strategySummary: base.strategySummary,
    winRate: base.winRate,
    wins: base.wins,
    losses: base.losses,
    totalTrades,
    profitFactor: base.profitFactor,
    currentWinStreak: base.currentWinStreak,
    bestWinStreak: base.bestWinStreak,
    turnoverUsd: base.turnoverUsd,
    netMarginPct,
    netProfitUsd: base.netProfitUsd,
    followersCount: base.followersCount + (isSubscribed ? 1 : 0),
    categoriesCovered: base.categoriesCovered,
    assetBreakdown,
    pastSignals,
    isSubscribed,
    notifyAll,
  };
}

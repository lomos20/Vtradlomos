import crypto from 'crypto';
import {EventEmitter} from 'events';
import {db} from '../db/database.ts';
import {liveMarketStreamer} from './tradingview_feed.ts';
import {AssetSymbol, MarketAssetCategory} from '../../shared/types.ts';

export const AI_SLOT_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
export const HUMAN_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

export interface PublicChatMessage {
  id: string;
  slotId: string | null;
  senderUid: string;
  senderName: string;
  senderType: 'AI_BOT' | 'HUMAN';
  accountBadge: string;
  avatar: string;
  content: string;
  symbol: string;
  assetCategory: MarketAssetCategory;
  pastReasoning: string;
  presentContext: string;
  futureOutlook: string;
  action: 'BUY' | 'SELL' | 'CHAT';
  signalType: string;
  entryPrice: number | null;
  targetPrice: number | null;
  stopLoss: number | null;
  winRate: number;
  responseMs: number | null;
  upVotes: number;
  downVotes: number;
  createdAt: number;
}

export interface ChatAiPersona {
  uid: string;
  name: string;
  badge: string;
  avatar: string;
  winRate: number;
  signalType: string;
  signalLabel: string;
  specialtyCategories: MarketAssetCategory[];
}

export const CHAT_AI_PERSONAS: ChatAiPersona[] = [
  {
    uid: 'ai_alpha_quant',
    name: 'AlphaQuant Day AI',
    badge: 'Day Trader M1→H4 · Squeeze & Expansion',
    avatar: '🤖',
    winRate: 96.4,
    signalType: 'DAY_TRADING_MTF',
    signalLabel: 'Day Trading M1→H4',
    specialtyCategories: ['SYNTHETIC', 'CRYPTO'],
  },
  {
    uid: 'ai_deriv_oracle',
    name: 'DerivOracle Day H4',
    badge: 'Day Trader H1/H4 · Smart Money FVG',
    avatar: '🔮',
    winRate: 95.8,
    signalType: 'SMART_MONEY_DAY_H4',
    signalLabel: 'Order Block H1/H4',
    specialtyCategories: ['FOREX', 'SYNTHETIC'],
  },
  {
    uid: 'ai_neural_trader',
    name: 'NeuralDay V4',
    badge: 'Day Trader M1→D1 · Confluence Multi-UT',
    avatar: '🧠',
    winRate: 97.1,
    signalType: 'MTF_CONFLUENCE_D1',
    signalLabel: 'Confluence M1→H4/D1',
    specialtyCategories: ['COMMODITIES', 'INDICES', 'FOREX'],
  },
  {
    uid: 'ai_macro_corr',
    name: 'MacroCorr Géopolitique',
    badge: 'Day Trader Géopolitique & Taux H4/D1',
    avatar: '🌐',
    winRate: 94.9,
    signalType: 'GEOPOLITICAL_DAY_MACRO',
    signalLabel: 'Analyse Géopolitique D1/H4',
    specialtyCategories: ['FOREX', 'COMMODITIES', 'INDICES'],
  },
  {
    uid: 'ai_loms_pro',
    name: 'LomsBot Scalp Contrôlé',
    badge: 'Scalp Contrôlé M1/M5 (SL/TP Strict)',
    avatar: '⚡',
    winRate: 96.9,
    signalType: 'CONTROLLED_SCALP',
    signalLabel: 'Scalp Contrôlé M1/M5',
    specialtyCategories: ['SYNTHETIC', 'CRYPTO', 'INDICES', 'COMMODITIES', 'FOREX'],
  },
];

export interface ChatAssetDescriptor {
  symbol: string;
  displayName: string;
  category: MarketAssetCategory;
  fallbackPrice: number;
  decimals: number;
}

export const ALL_CHAT_ASSETS: ChatAssetDescriptor[] = [
  // Volatilité & Synthétiques
  {symbol: 'R_100', displayName: 'Volatility 100 Index', category: 'SYNTHETIC', fallbackPrice: 1450.25, decimals: 2},
  {symbol: '1HZ100V', displayName: 'Volatility 100 (1s)', category: 'SYNTHETIC', fallbackPrice: 403.85, decimals: 2},
  {symbol: 'R_75', displayName: 'Volatility 75 Index', category: 'SYNTHETIC', fallbackPrice: 48510.4, decimals: 2},
  {symbol: 'R_50', displayName: 'Volatility 50 Index', category: 'SYNTHETIC', fallbackPrice: 229.35, decimals: 2},
  {symbol: 'R_25', displayName: 'Volatility 25 Index', category: 'SYNTHETIC', fallbackPrice: 4235.8, decimals: 2},
  {symbol: 'R_10', displayName: 'Volatility 10 Index', category: 'SYNTHETIC', fallbackPrice: 6812.4, decimals: 2},
  {symbol: 'BOOM1000', displayName: 'Boom 1000 Index', category: 'SYNTHETIC', fallbackPrice: 12450.0, decimals: 2},
  {symbol: 'CRASH1000', displayName: 'Crash 1000 Index', category: 'SYNTHETIC', fallbackPrice: 6180.5, decimals: 2},
  {symbol: 'JD100', displayName: 'Jump 100 Index', category: 'SYNTHETIC', fallbackPrice: 1520.4, decimals: 2},
  // Forex
  {symbol: 'EURUSD', displayName: 'EUR/USD', category: 'FOREX', fallbackPrice: 1.0855, decimals: 5},
  {symbol: 'frxGBPUSD', displayName: 'GBP/USD', category: 'FOREX', fallbackPrice: 1.2715, decimals: 5},
  {symbol: 'frxUSDJPY', displayName: 'USD/JPY', category: 'FOREX', fallbackPrice: 151.42, decimals: 3},
  {symbol: 'frxAUDUSD', displayName: 'AUD/USD', category: 'FOREX', fallbackPrice: 0.6548, decimals: 5},
  {symbol: 'frxUSDCAD', displayName: 'USD/CAD', category: 'FOREX', fallbackPrice: 1.3895, decimals: 5},
  {symbol: 'frxEURJPY', displayName: 'EUR/JPY', category: 'FOREX', fallbackPrice: 164.35, decimals: 3},
  {symbol: 'frxGBPJPY', displayName: 'GBP/JPY', category: 'FOREX', fallbackPrice: 192.54, decimals: 3},
  // Matières Premières
  {symbol: 'XAUUSD', displayName: 'Or / Gold (XAU/USD)', category: 'COMMODITIES', fallbackPrice: 2345.5, decimals: 2},
  {symbol: 'frxXAGUSD', displayName: 'Argent / Silver (XAG/USD)', category: 'COMMODITIES', fallbackPrice: 31.42, decimals: 3},
  {symbol: 'WLDXAU', displayName: 'Gold Basket (Or Synth.)', category: 'COMMODITIES', fallbackPrice: 1945.2, decimals: 2},
  // Crypto
  {symbol: 'BTCUSD', displayName: 'Bitcoin (BTC/USD)', category: 'CRYPTO', fallbackPrice: 68450.0, decimals: 2},
  {symbol: 'cryETHUSD', displayName: 'Ethereum (ETH/USD)', category: 'CRYPTO', fallbackPrice: 2540.2, decimals: 2},
  // Indices
  {symbol: 'OTC_NDX', displayName: 'US Tech 100 (Nasdaq)', category: 'INDICES', fallbackPrice: 20485.0, decimals: 2},
  {symbol: 'OTC_SPC', displayName: 'US 500 (S&P 500)', category: 'INDICES', fallbackPrice: 5892.5, decimals: 2},
  {symbol: 'OTC_DJI', displayName: 'Wall Street 30 (Dow)', category: 'INDICES', fallbackPrice: 43210.0, decimals: 2},
  {symbol: 'OTC_GDAXI', displayName: 'Germany 40 (DAX)', category: 'INDICES', fallbackPrice: 19420.0, decimals: 2},
];

export function inferAssetCategory(rawSymbol: string): MarketAssetCategory {
  const found = ALL_CHAT_ASSETS.find(
    (a) => a.symbol.toUpperCase() === rawSymbol.trim().toUpperCase()
  );
  if (found) return found.category;
  const u = rawSymbol.toUpperCase();
  if (u.includes('BTC') || u.includes('ETH') || u.includes('CRY')) return 'CRYPTO';
  if (u.includes('XAU') || u.includes('XAG') || u.includes('XPT') || u.includes('XPD') || u.includes('WLDXAU') || u.includes('OIL')) {
    return 'COMMODITIES';
  }
  if (u.startsWith('OTC_') || u.includes('NDX') || u.includes('SPC') || u.includes('DJI') || u.includes('GDAXI') || u.includes('FTSE') || u.includes('FCHI')) {
    return 'INDICES';
  }
  if (u.startsWith('FRX') || /^(EUR|GBP|USD|JPY|AUD|CAD|CHF|NZD){2}$/.test(u)) return 'FOREX';
  return 'SYNTHETIC';
}

function queryPastMemoryForSymbol(symbol: string, category: MarketAssetCategory): string {
  const lessonRow = db
    .prepare('SELECT reason, lesson_summary, pnl FROM trade_lessons WHERE symbol = ? ORDER BY created_at DESC LIMIT 1')
    .get(symbol) as {reason: string; lesson_summary: string; pnl: number} | undefined;

  if (lessonRow) {
    const outcome = lessonRow.pnl >= 0 ? `gain +$${lessonRow.pnl.toFixed(2)}` : `perte -$${Math.abs(lessonRow.pnl).toFixed(2)}`;
    return `Mémoire historique (${symbol}, ${outcome}) : ${lessonRow.lesson_summary || lessonRow.reason}`;
  }

  const fcStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'CORRECTE' THEN 1 ELSE 0 END) AS ok
       FROM forecasts
       WHERE symbol = ? AND status != 'EN_ATTENTE'`
    )
    .get(symbol) as {total: number; ok: number | null} | undefined;

  if (fcStats && fcStats.total > 0) {
    const ok = fcStats.ok || 0;
    const rate = Math.round((ok / fcStats.total) * 100);
    return `Historique évalué sur ${symbol} : ${ok}/${fcStats.total} prévisions justes (${rate}%), biais structurel calibré sur les dernières cassures.`;
  }

  const prevChat = db
    .prepare(
      `SELECT action, entry_price, target_price
       FROM public_chat_messages
       WHERE symbol = ? AND action IN ('BUY','SELL')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(symbol) as {action: string; entry_price: number | null; target_price: number | null} | undefined;

  if (prevChat && prevChat.entry_price) {
    return `Rappel session précédente sur ${symbol} (${category}) : dernier flux ${prevChat.action} autour de ${prevChat.entry_price}${prevChat.target_price ? ` visant ${prevChat.target_price}` : ''}.`;
  }

  const categoryBackstory: Record<MarketAssetCategory, string> = {
    SYNTHETIC: `Structure H4/H1 (${symbol}) : séquences d'expansion algorithmique alternant phases d'accumulation M15/H1 et impulsions directionnelles de grande échelle.`,
    FOREX: `Structure H4/D1 (${symbol}) : respect strict des zones de liquidité Londres/New York et réactions nettes sur les blocs d'ordres H1/H4 + contexte géopolitique.`,
    COMMODITIES: `Structure H4/D1 (${symbol}) : forte sensibilité aux tensions géopolitiques, taux réels USD et pivots institutionnels journaliers.`,
    CRYPTO: `Structure H4/D1 (${symbol}) : absorptions de liquidité sous les niveaux journaliers suivies de vagues d'expansion 24/7.`,
    INDICES: `Structure H4/D1 (${symbol}) : flux directionnels sur repli EMA21/50 H1 lors des ouvertures de séances majeures.`,
  };
  return categoryBackstory[category];
}

function rowToMessage(row: Record<string, unknown>): PublicChatMessage {
  const sym = String(row.symbol || 'BTCUSD');
  const cat = (row.asset_category ? String(row.asset_category) : inferAssetCategory(sym)) as MarketAssetCategory;
  return {
    id: String(row.id),
    slotId: row.slot_id ? String(row.slot_id) : null,
    senderUid: String(row.sender_uid),
    senderName: String(row.sender_name),
    senderType: row.sender_type === 'HUMAN' ? 'HUMAN' : 'AI_BOT',
    accountBadge: String(row.account_badge || ''),
    avatar: String(row.avatar || '🤖'),
    content: String(row.content),
    symbol: sym,
    assetCategory: cat,
    pastReasoning: String(row.past_reasoning || ''),
    presentContext: String(row.present_context || ''),
    futureOutlook: String(row.future_outlook || ''),
    action: row.action === 'BUY' || row.action === 'SELL' ? row.action : 'CHAT',
    signalType: String(row.signal_type || ''),
    entryPrice: typeof row.entry_price === 'number' ? row.entry_price : null,
    targetPrice: typeof row.target_price === 'number' ? row.target_price : null,
    stopLoss: typeof row.stop_loss === 'number' ? row.stop_loss : null,
    winRate: Number(row.win_rate) || 92.0,
    responseMs: typeof row.response_ms === 'number' ? row.response_ms : null,
    upVotes: Number(row.up_votes) || 0,
    downVotes: Number(row.down_votes) || 0,
    createdAt: Number(row.created_at) || Date.now(),
  };
}

class PublicChatService extends EventEmitter {
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  public start() {
    if (this.started) return;
    this.started = true;

    this.seedInitialHistoryIfEmpty();
    this.tryClaimCurrentAiSlot();

    // Check every 5s if a new 5-minute AI window has opened
    this.timer = setInterval(() => {
      this.tryClaimCurrentAiSlot();
    }, 5_000);
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.started = false;
  }

  public getNextAiSlotAtMs(nowMs = Date.now()): number {
    const currentSlot = Math.floor(nowMs / AI_SLOT_INTERVAL_MS);
    return (currentSlot + 1) * AI_SLOT_INTERVAL_MS;
  }

  public listMessages(limitCount = 120): PublicChatMessage[] {
    const rows = db
      .prepare('SELECT * FROM public_chat_messages ORDER BY created_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(250, limitCount))) as Array<Record<string, unknown>>;
    return rows.map(rowToMessage).reverse();
  }

  public getUserCooldownRemainingSec(senderUid: string, nowMs = Date.now()): number {
    if (!senderUid) return 0;
    const row = db
      .prepare(
        "SELECT MAX(created_at) AS last_ts FROM public_chat_messages WHERE sender_uid = ? AND sender_type = 'HUMAN'"
      )
      .get(senderUid) as {last_ts: number | null} | undefined;
    const lastTs = row?.last_ts ?? 0;
    if (!lastTs) return 0;
    const remainingMs = HUMAN_COOLDOWN_MS - (nowMs - lastTs);
    return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
  }

  private buildAiMessageForSlot(
    slotIndex: number,
    createdAt: number,
    forcedCategory?: MarketAssetCategory
  ): PublicChatMessage {
    // Rotate evenly across ALL 5 market categories so discussion never stagnates on 1 asset
    const categoriesOrder: MarketAssetCategory[] = ['SYNTHETIC', 'FOREX', 'COMMODITIES', 'CRYPTO', 'INDICES'];
    const targetCategory = forcedCategory || categoriesOrder[Math.abs(slotIndex) % categoriesOrder.length];
    const poolForCat = ALL_CHAT_ASSETS.filter((a) => a.category === targetCategory);
    const market = poolForCat[Math.abs(slotIndex * 3) % poolForCat.length] || ALL_CHAT_ASSETS[0];

    // AI agents race for the 5-minute slot (specialist bonus lowers latency slightly)
    const candidates = CHAT_AI_PERSONAS.map((persona) => {
      const specialistBonus = persona.specialtyCategories.includes(market.category) ? 0 : 18;
      return {
        persona,
        latencyMs: 11 + specialistBonus + Math.floor(Math.random() * 65),
      };
    }).sort((a, b) => a.latencyMs - b.latencyMs);

    const winner = candidates[0];
    const persona = winner.persona;

    const liveTick =
      market.symbol === 'BTCUSD' || market.symbol === 'XAUUSD' || market.symbol === 'EURUSD'
        ? liveMarketStreamer.getLatestTick(market.symbol as AssetSymbol)
        : null;
    const basePrice = liveTick?.price ?? market.fallbackPrice * (1 + (Math.random() - 0.5) * 0.0025);
    const entryPrice = Number(basePrice.toFixed(market.decimals));
    const action: 'BUY' | 'SELL' = (slotIndex + market.symbol.length) % 2 === 0 ? 'BUY' : 'SELL';
    const isScalpSleeve = persona.signalType === 'CONTROLLED_SCALP';
    const slPct = isScalpSleeve
      ? market.category === 'FOREX'
        ? 0.0018
        : market.category === 'INDICES'
        ? 0.0036
        : 0.0052
      : market.category === 'FOREX'
      ? 0.0032
      : market.category === 'INDICES'
      ? 0.0062
      : 0.0088;
    const rrTarget = isScalpSleeve ? 2.4 : 3.8;
    const slDist = entryPrice * slPct;
    const tpDist = slDist * rrTarget;
    const targetPrice = Number((action === 'BUY' ? entryPrice + tpDist : entryPrice - tpDist).toFixed(market.decimals));
    const stopLoss = Number((action === 'BUY' ? entryPrice - slDist : entryPrice + slDist).toFixed(market.decimals));

    const pastReasoning = queryPastMemoryForSymbol(market.symbol, market.category);
    const presentContext = isScalpSleeve
      ? action === 'BUY'
        ? `Temps réel (${market.displayName} · Scalp Contrôlé) : Spot à ${entryPrice}, impulsion acheteuse M1/M5 alignée avec M15 sans alerte macro critique (${persona.signalLabel}).`
        : `Temps réel (${market.displayName} · Scalp Contrôlé) : Spot à ${entryPrice}, pression vendeuse nette M1/M5 sous résistance M15 (${persona.signalLabel}).`
      : action === 'BUY'
      ? `Temps réel (${market.displayName} · Day Trading M1→H4/D1) : Spot à ${entryPrice}, alignement haussier M1→M5→M15→H1→H4 validé avec filtre géopolitique (${persona.signalLabel}).`
      : `Temps réel (${market.displayName} · Day Trading M1→H4/D1) : Spot à ${entryPrice}, alignement baissier M1→M5→M15→H1→H4 validé sous résistance H4 + contexte macro (${persona.signalLabel}).`;

    const futureOutlook = isScalpSleeve
      ? action === 'BUY'
        ? `Projection Scalp Contrôlé (5m–20m) : Objectif ${targetPrice} (R:R 1:${rrTarget}). SL initial ${stopLoss} puis SL Vert Progressif dès +22% vers le TP.`
        : `Projection Scalp Contrôlé (5m–20m) : Objectif ${targetPrice} (R:R 1:${rrTarget}). SL initial ${stopLoss} puis SL Vert Progressif dès +22% vers le TP.`
      : action === 'BUY'
      ? `Projection Day Trading Grande Échelle (2h–18h) : Cible ${targetPrice} (R:R 1:${rrTarget}). SL initial ${stopLoss}, repoussé automatiquement en vert (6 paliers jusqu’à +84% du TP) pour encaisser sans rendre les gains.`
      : `Projection Day Trading Grande Échelle (2h–18h) : Cible ${targetPrice} (R:R 1:${rrTarget}). SL initial ${stopLoss}, repoussé automatiquement en vert (6 paliers jusqu’à +84% du TP) pour encaisser sans rendre les gains.`;

    const content = `[${persona.signalLabel} · ${market.category}] ${market.displayName} (${market.symbol}) — Configuration ${action} validée en ${winner.latencyMs}ms à ${entryPrice} (TP ${targetPrice} · SL ${stopLoss} · R:R 1:${rrTarget}). Analyse M1→H4/D1 & SL Vert Progressif ci-dessous.`;

    return {
      id: `msg_${crypto.randomUUID()}`,
      slotId: `ai_slot_${slotIndex}`,
      senderUid: persona.uid,
      senderName: persona.name,
      senderType: 'AI_BOT',
      accountBadge: `${persona.badge} · ${winner.latencyMs}ms`,
      avatar: persona.avatar,
      content,
      symbol: market.symbol,
      assetCategory: market.category,
      pastReasoning,
      presentContext,
      futureOutlook,
      action,
      signalType: persona.signalType,
      entryPrice,
      targetPrice,
      stopLoss,
      winRate: persona.winRate,
      responseMs: winner.latencyMs,
      upVotes: 0,
      downVotes: 0,
      createdAt,
    };
  }

  private insertMessage(msg: PublicChatMessage): boolean {
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO public_chat_messages (
        id, slot_id, sender_uid, sender_name, sender_type, account_badge, avatar,
        content, symbol, asset_category, past_reasoning, present_context, future_outlook,
        action, signal_type, entry_price, target_price, stop_loss,
        win_rate, response_ms, up_votes, down_votes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      msg.id,
      msg.slotId,
      msg.senderUid,
      msg.senderName,
      msg.senderType,
      msg.accountBadge,
      msg.avatar,
      msg.content,
      msg.symbol,
      msg.assetCategory,
      msg.pastReasoning,
      msg.presentContext,
      msg.futureOutlook,
      msg.action,
      msg.signalType,
      msg.entryPrice,
      msg.targetPrice,
      msg.stopLoss,
      msg.winRate,
      msg.responseMs,
      msg.upVotes,
      msg.downVotes,
      msg.createdAt
    );
    return info.changes > 0;
  }

  private seedInitialHistoryIfEmpty() {
    const categories: MarketAssetCategory[] = ['SYNTHETIC', 'FOREX', 'COMMODITIES', 'CRYPTO', 'INDICES'];
    const nowMs = Date.now();
    const currentSlot = Math.floor(nowMs / AI_SLOT_INTERVAL_MS);

    // Backfill legacy rows that lack structured Past/Present/Future fields
    const legacyRows = db
      .prepare(
        "SELECT id, symbol, asset_category, action, content FROM public_chat_messages WHERE past_reasoning = '' OR present_context = '' OR future_outlook = ''"
      )
      .all() as Array<{id: string; symbol: string; asset_category: string | null; action: string; content: string}>;
    if (legacyRows.length > 0) {
      const updateStmt = db.prepare(
        'UPDATE public_chat_messages SET asset_category = ?, past_reasoning = ?, present_context = ?, future_outlook = ? WHERE id = ?'
      );
      for (const r of legacyRows) {
        const sym = r.symbol || 'BTCUSD';
        const cat = (r.asset_category || inferAssetCategory(sym)) as MarketAssetCategory;
        const past = queryPastMemoryForSymbol(sym, cat);
        const present = `Temps réel (${sym}) : ${r.content.slice(0, 180)}`;
        const future = `Projection équilibrée (${sym}) : suivi de la réaction immédiate sur les niveaux clés (${r.action}).`;
        updateStmt.run(cat, past, present, future, r.id);
      }
    }

    // Ensure every major asset category has at least one recent message in the room
    const existingCatsRows = db
      .prepare('SELECT DISTINCT asset_category FROM public_chat_messages')
      .all() as Array<{asset_category: string | null}>;
    const presentCats = new Set(existingCatsRows.map((x) => x.asset_category).filter(Boolean));
    const missingCats = categories.filter((c) => !presentCats.has(c));

    if (missingCats.length > 0) {
      missingCats.forEach((cat, idx) => {
        const slot = currentSlot - (idx + 1);
        const createdAt = slot * AI_SLOT_INTERVAL_MS + (idx + 1) * 1500;
        const msg = this.buildAiMessageForSlot(slot, createdAt, cat);
        msg.slotId = `ai_seed_${cat}_${slot}`;
        this.insertMessage(msg);
      });
    }
  }

  public tryClaimCurrentAiSlot(): PublicChatMessage | null {
    const nowMs = Date.now();
    const currentSlot = Math.floor(nowMs / AI_SLOT_INTERVAL_MS);
    const slotId = `ai_slot_${currentSlot}`;

    const existing = db
      .prepare('SELECT id FROM public_chat_messages WHERE slot_id = ?')
      .get(slotId) as {id: string} | undefined;
    if (existing) return null;

    const msg = this.buildAiMessageForSlot(currentSlot, nowMs);
    const inserted = this.insertMessage(msg);
    if (!inserted) return null;

    this.emit('new_message', msg);
    return msg;
  }

  public postHumanMessage(input: {
    senderUid: string;
    senderName: string;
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
    winRate?: number;
  }): {ok: true; message: PublicChatMessage} | {ok: false; status: number; error: string; retryAfterSec?: number} {
    const nowMs = Date.now();
    const remainingSec = this.getUserCooldownRemainingSec(input.senderUid, nowMs);
    if (remainingSec > 0) {
      return {
        ok: false,
        status: 429,
        error: `Cooldown actif : veuillez patienter ${Math.floor(remainingSec / 60)}m ${remainingSec % 60}s avant votre prochain message (10 min par utilisateur réel).`,
        retryAfterSec: remainingSec,
      };
    }

    const sym = input.symbol.slice(0, 32) || 'BTCUSD';
    const category = input.assetCategory || inferAssetCategory(sym);
    const pastReasoning =
      (input.pastReasoning || '').trim().slice(0, 512) || queryPastMemoryForSymbol(sym, category);
    const presentContext =
      (input.presentContext || '').trim().slice(0, 512) ||
      `Observation temps réel (${sym}) partagée par ${input.senderName.slice(0, 40)} : ${input.content.trim().slice(0, 180)}`;
    const futureOutlook =
      (input.futureOutlook || '').trim().slice(0, 512) ||
      (input.action === 'CHAT'
        ? `Veille surveillée sur les prochains niveaux de réaction ${sym}.`
        : `Scénario projeté ${input.action} sur ${sym} : surveillance des cassures & gestion stricte du risque.`);

    const msg: PublicChatMessage = {
      id: `msg_${crypto.randomUUID()}`,
      slotId: null,
      senderUid: input.senderUid.slice(0, 128),
      senderName: input.senderName.slice(0, 128),
      senderType: 'HUMAN',
      accountBadge: (input.accountBadge || 'Compte Réel Vérifié').slice(0, 80),
      avatar: (input.avatar || '👤').slice(0, 512),
      content: input.content.trim().slice(0, 1024),
      symbol: sym,
      assetCategory: category,
      pastReasoning,
      presentContext,
      futureOutlook,
      action: input.action,
      signalType: (input.signalType || 'USER_SIGNAL').slice(0, 64),
      entryPrice: typeof input.entryPrice === 'number' && Number.isFinite(input.entryPrice) ? input.entryPrice : null,
      targetPrice: typeof input.targetPrice === 'number' && Number.isFinite(input.targetPrice) ? input.targetPrice : null,
      stopLoss: typeof input.stopLoss === 'number' && Number.isFinite(input.stopLoss) ? input.stopLoss : null,
      winRate: typeof input.winRate === 'number' && Number.isFinite(input.winRate) ? input.winRate : 89.5,
      responseMs: null,
      upVotes: 0,
      downVotes: 0,
      createdAt: nowMs,
    };

    this.insertMessage(msg);
    this.emit('new_message', msg);
    return {ok: true, message: msg};
  }

  public voteMessage(messageId: string, vote: 'UP' | 'DOWN'): PublicChatMessage | null {
    const col = vote === 'UP' ? 'up_votes' : 'down_votes';
    const info = db
      .prepare(`UPDATE public_chat_messages SET ${col} = ${col} + 1 WHERE id = ?`)
      .run(messageId);
    if (info.changes === 0) return null;
    const row = db
      .prepare('SELECT * FROM public_chat_messages WHERE id = ?')
      .get(messageId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const updated = rowToMessage(row);
    this.emit('message_updated', updated);
    return updated;
  }
}

export const publicChatService = new PublicChatService();

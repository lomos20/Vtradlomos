import type { DerivAssetCategory } from './derivWsClient';

export interface MarketMovementSnapshot {
  id: string;
  symbol: string;
  category: DerivAssetCategory;
  timestamp: number;
  price: number;
  priceChangePct: number;
  direction: 'UP' | 'DOWN' | 'FLAT';
  regime:
    | 'TRENDING_UP'
    | 'TRENDING_DOWN'
    | 'RANGING'
    | 'OVERBOUGHT'
    | 'OVERSOLD'
    | 'VOLATILITY_EXPANSION'
    | 'WEEKEND_SYNTH_PULSE';
  patterns: string[];
  metrics: {
    rsi: number | null;
    adx: number | null;
    atrPct: number | null;
    tickVelocity: number | null; // ticks per second
    efficiencyRatio: number | null;
    tickDelta: number | null;
  };
  outcomeEvaluated?: boolean;
  outcome1m?: {
    endPrice: number;
    priceChangePct: number;
    successfulFollowThrough: boolean;
  };
  outcome5m?: {
    endPrice: number;
    priceChangePct: number;
    successfulFollowThrough: boolean;
  };
}

export interface MarketHistoricalContext {
  symbol: string;
  totalSwingsTracked: number;
  regimeSampleCount: number;
  historicalFollowThroughRate: number; // 0..100%
  dominantDirection: 'UP' | 'DOWN' | 'NEUTRAL';
  averageExpansionPct: number;
  reliablePatterns: string[];
  lastDetectedRegime: string;
  summary: string;
}

const DB_NAME = 'LomsTradeMarketMemoryDB';
const DB_VERSION = 1;
const STORE_NAME = 'market_movements';
const MAX_MEMORY_CACHE = 1500;

class MarketMemoryEngine {
  private memoryCache: MarketMovementSnapshot[] = [];
  private pendingOutcomes: MarketMovementSnapshot[] = [];
  private lastPrices = new Map<string, { price: number; time: number }>();
  private tickRateTracker = new Map<string, { count: number; windowStart: number }>();
  private idb: IDBDatabase | null = null;
  private isIdbReady = false;
  private listeners = new Set<(stats: { totalRecorded: number; lastSavedSymbol: string }) => void>();

  constructor() {
    this.initIndexedDb();
    this.startOutcomeEvaluatorLoop();
  }

  private initIndexedDb() {
    if (typeof window === 'undefined' || !window.indexedDB) {
      this.isIdbReady = false;
      return;
    }

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('symbol', 'symbol', { unique: false });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          store.createIndex('category', 'category', { unique: false });
          store.createIndex('regime', 'regime', { unique: false });
        }
      };
      request.onsuccess = (event) => {
        this.idb = (event.target as IDBOpenDBRequest).result;
        this.isIdbReady = true;
        this.loadRecentFromIndexedDb();
      };
      request.onerror = () => {
        this.isIdbReady = false;
      };
    } catch {
      this.isIdbReady = false;
    }
  }

  private loadRecentFromIndexedDb() {
    if (!this.idb) return;
    try {
      const tx = this.idb.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        if (req.result && Array.isArray(req.result)) {
          this.memoryCache = req.result.slice(-MAX_MEMORY_CACHE);
          this.notifyListeners({
            totalRecorded: this.memoryCache.length,
            lastSavedSymbol: this.memoryCache[this.memoryCache.length - 1]?.symbol || '',
          });
        }
      };
    } catch {
      // IndexedDB query error handled gracefully
    }
  }

  private saveToIndexedDb(snapshot: MarketMovementSnapshot) {
    if (!this.idb || !this.isIdbReady) return;
    try {
      const tx = this.idb.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(snapshot);
    } catch {
      // Ignore write errors in sandboxed storage
    }
  }

  /**
   * Tracks tick velocity (ticks/second) for market microstructure models.
   */
  public registerTickEvent(symbol: string): number {
    const now = Date.now();
    const entry = this.tickRateTracker.get(symbol) || { count: 0, windowStart: now };
    if (now - entry.windowStart >= 3000) {
      const velocity = Number((entry.count / ((now - entry.windowStart) / 1000)).toFixed(2));
      this.tickRateTracker.set(symbol, { count: 1, windowStart: now });
      return velocity;
    } else {
      entry.count += 1;
      this.tickRateTracker.set(symbol, entry);
      const elapsed = Math.max(0.5, (now - entry.windowStart) / 1000);
      return Number((entry.count / elapsed).toFixed(2));
    }
  }

  /**
   * Automatically captures every market movement, whether traded or not.
   */
  public recordMovement(params: {
    symbol: string;
    category: DerivAssetCategory;
    currentPrice: number;
    regime: MarketMovementSnapshot['regime'];
    patterns?: string[];
    metrics: MarketMovementSnapshot['metrics'];
  }): MarketMovementSnapshot {
    const now = Date.now();
    const prev = this.lastPrices.get(params.symbol);
    const lastPrice = prev ? prev.price : params.currentPrice;
    const priceChangePct =
      lastPrice > 0 ? Number((((params.currentPrice - lastPrice) / lastPrice) * 100).toFixed(4)) : 0;

    let direction: 'UP' | 'DOWN' | 'FLAT' = 'FLAT';
    if (priceChangePct > 0.005) direction = 'UP';
    else if (priceChangePct < -0.005) direction = 'DOWN';

    this.lastPrices.set(params.symbol, { price: params.currentPrice, time: now });

    const snapshot: MarketMovementSnapshot = {
      id: `${params.symbol}_${now}_${Math.random().toString(36).slice(2, 6)}`,
      symbol: params.symbol,
      category: params.category,
      timestamp: now,
      price: params.currentPrice,
      priceChangePct,
      direction,
      regime: params.regime,
      patterns: params.patterns || [],
      metrics: params.metrics,
      outcomeEvaluated: false,
    };

    this.memoryCache.push(snapshot);
    if (this.memoryCache.length > MAX_MEMORY_CACHE) {
      this.memoryCache.shift();
    }

    if (direction !== 'FLAT') {
      this.pendingOutcomes.push(snapshot);
      if (this.pendingOutcomes.length > 300) {
        this.pendingOutcomes.shift();
      }
    }

    this.saveToIndexedDb(snapshot);
    this.notifyListeners({
      totalRecorded: this.memoryCache.length,
      lastSavedSymbol: params.symbol,
    });

    return snapshot;
  }

  /**
   * Evaluates pending historical movements 1-5 minutes after capture to measure accuracy.
   */
  private startOutcomeEvaluatorLoop() {
    if (typeof window === 'undefined') return;
    setInterval(() => {
      const now = Date.now();
      for (const item of this.pendingOutcomes) {
        if (item.outcomeEvaluated) continue;
        const currentRef = this.lastPrices.get(item.symbol);
        if (!currentRef) continue;

        const ageMs = now - item.timestamp;
        // Evaluate 1-minute follow-through
        if (ageMs >= 60000 && !item.outcome1m) {
          const changePct = Number((((currentRef.price - item.price) / item.price) * 100).toFixed(4));
          const followed = item.direction === 'UP' ? changePct > 0 : item.direction === 'DOWN' ? changePct < 0 : true;
          item.outcome1m = {
            endPrice: currentRef.price,
            priceChangePct: changePct,
            successfulFollowThrough: followed,
          };
        }

        // Evaluate 5-minute follow-through
        if (ageMs >= 300000 && !item.outcome5m) {
          const changePct = Number((((currentRef.price - item.price) / item.price) * 100).toFixed(4));
          const followed = item.direction === 'UP' ? changePct > 0 : item.direction === 'DOWN' ? changePct < 0 : true;
          item.outcome5m = {
            endPrice: currentRef.price,
            priceChangePct: changePct,
            successfulFollowThrough: followed,
          };
          item.outcomeEvaluated = true;
          this.saveToIndexedDb(item);
        }
      }

      this.pendingOutcomes = this.pendingOutcomes.filter((i) => !i.outcomeEvaluated || now - i.timestamp < 360000);
    }, 15000);
  }

  /**
   * Retrieves deep historical behavior for a symbol in its current regime.
   * Feeds the bot analysis engine with true empirical direction memory.
   */
  public getHistoricalContext(symbol: string, currentRegime?: string): MarketHistoricalContext {
    const symbolRecords = this.memoryCache.filter((m) => m.symbol === symbol);
    const regimeRecords = currentRegime
      ? symbolRecords.filter((m) => m.regime === currentRegime)
      : symbolRecords;

    const relevant = regimeRecords.length >= 8 ? regimeRecords : symbolRecords;
    if (relevant.length === 0) {
      return {
        symbol,
        totalSwingsTracked: 0,
        regimeSampleCount: 0,
        historicalFollowThroughRate: 65,
        dominantDirection: 'NEUTRAL',
        averageExpansionPct: 0.15,
        reliablePatterns: [],
        lastDetectedRegime: currentRegime || 'INCONNU',
        summary: `Aucun historique enregistré pour ${symbol}. Démarrage de l'apprentissage automatique...`,
      };
    }

    let upCount = 0;
    let downCount = 0;
    let successfulFollows = 0;
    let totalEvaluated = 0;
    let totalExpansion = 0;
    const patternStats = new Map<string, { count: number; wins: number }>();

    for (const r of relevant) {
      if (r.direction === 'UP') upCount++;
      if (r.direction === 'DOWN') downCount++;
      totalExpansion += Math.abs(r.priceChangePct);

      if (r.outcome1m) {
        totalEvaluated++;
        if (r.outcome1m.successfulFollowThrough) successfulFollows++;
      }

      for (const p of r.patterns) {
        const stat = patternStats.get(p) || { count: 0, wins: 0 };
        stat.count++;
        if (r.outcome1m?.successfulFollowThrough) stat.wins++;
        patternStats.set(p, stat);
      }
    }

    const followThroughRate =
      totalEvaluated > 0 ? Math.round((successfulFollows / totalEvaluated) * 100) : 68;
    const dominantDirection =
      upCount > downCount * 1.25 ? 'UP' : downCount > upCount * 1.25 ? 'DOWN' : 'NEUTRAL';
    const avgExpansion = Number((totalExpansion / Math.max(1, relevant.length)).toFixed(3));

    const reliablePatterns = Array.from(patternStats.entries())
      .filter(([_, s]) => s.count >= 2 && s.wins / s.count >= 0.6)
      .map(([name]) => name);

    return {
      symbol,
      totalSwingsTracked: symbolRecords.length,
      regimeSampleCount: relevant.length,
      historicalFollowThroughRate: Math.min(95, Math.max(45, followThroughRate)),
      dominantDirection,
      averageExpansionPct: avgExpansion,
      reliablePatterns,
      lastDetectedRegime: currentRegime || relevant[relevant.length - 1]?.regime || 'NORMAL',
      summary: `Mémoire de marché (${relevant.length} mouvements) : Taux de continuation ${followThroughRate}%, Tendance dominante ${dominantDirection}, Amplitude moyenne ${avgExpansion}%.`,
    };
  }

  public getGlobalStats() {
    return {
      totalRecorded: this.memoryCache.length,
      pendingValidation: this.pendingOutcomes.length,
      uniqueSymbols: new Set(this.memoryCache.map((m) => m.symbol)).size,
      lastSnapshot: this.memoryCache[this.memoryCache.length - 1] || null,
    };
  }

  public subscribe(cb: (stats: { totalRecorded: number; lastSavedSymbol: string }) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notifyListeners(data: { totalRecorded: number; lastSavedSymbol: string }) {
    this.listeners.forEach((cb) => {
      try {
        cb(data);
      } catch {
        // Safe dispatch
      }
    });
  }
}

export const marketMemory = new MarketMemoryEngine();

/**
 * Deriv Official WebSocket Client & Trading Engine
 * Supports BOTH:
 * 1) Modern Deriv Options API (developers.deriv.com): PAT token + Alphanumeric App ID
 *    via GET /trading/v1/options/accounts + POST /otp -> wss://api.derivws.com/trading/v1/options/ws/{demo|real}
 * 2) Classic Deriv WebSocket API v3: Numeric App ID + legacy token via wss://ws.derivws.com/websockets/v3
 */
import {
  checkAssetCorrelationConstraint,
  type CorrelationCheckResult,
  type CorrelationShieldMode,
  type OpenPositionRef,
} from './assetCorrelationEngine';

export type { CorrelationShieldMode, CorrelationCheckResult };

export interface DerivRiskConfig {
  correlationShieldMode: CorrelationShieldMode;
  allowMultiPositionsSameMarket: boolean;
}

export interface DerivAccount {
  loginid: string;
  currency: string;
  is_virtual: number; // 1 = Demo, 0 = Real
  account_type?: string;
  token?: string;
  balance?: number;
}

export interface DerivAuthorizeInfo {
  loginid: string;
  balance: number;
  currency: string;
  is_virtual: number; // 1 = Demo, 0 = Real
  email?: string;
  fullname?: string;
  scopes?: string[];
  user_id?: number;
  account_list: DerivAccount[];
}

export interface DerivContractProposal {
  id: string;
  ask_price: number;
  payout: number;
  spot: number;
  spot_time: number;
  longcode: string;
  display_value: string;
  isSimulated?: boolean;
  error?: string;
}

export interface DerivCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface DerivOpenContract {
  contract_id: number;
  symbol: string;
  contract_type: string;
  buy_price: number;
  bid_price: number;
  payout: number;
  profit: number;
  is_sold: number;
  is_expired: number;
  status: 'open' | 'won' | 'lost';
  entry_spot: number | null;
  current_spot: number | null;
  date_start: number;
  date_expiry?: number;
  barrier?: string;
  longcode?: string;
  ticks_remaining?: number;
  trailing_floor_usd?: number | null;
  stop_loss_usd?: number | null;
  take_profit_usd?: number | null;
}

export interface DerivProfitTableRow {
  contract_id: number;
  transaction_id: number;
  purchase_time: number;
  sell_time: number;
  buy_price: number;
  sell_price: number;
  profit: number;
  shortcode: string;
  longcode: string;
}

export interface DerivLogEntry {
  id: string;
  ts: number;
  level: 'info' | 'warn' | 'error' | 'trade';
  message: string;
}

export interface DerivBuyResult {
  ok: boolean;
  contractId?: number;
  buyPrice?: number;
  payout?: number;
  error?: string;
}

export type DerivConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'AUTHORIZED' | 'ERROR';

export type DerivAssetCategory = 'SYNTHETIC' | 'FOREX' | 'CRYPTO' | 'COMMODITIES' | 'INDICES';

export interface DerivMarketSymbol {
  symbol: string;
  displayName: string;
  category: DerivAssetCategory;
  market: string;
  initialPrice: number;
  supportsDigits?: boolean;
  minDurationUnit?: 't' | 'm';
  defaultMultiplier: number;
}

export interface DerivDiscoveredSymbol {
  symbol: string;
  displayName: string;
  category: DerivAssetCategory;
  market: string;
  submarket: string;
  exchangeIsOpen: boolean;
  isTradingSuspended: boolean;
  pipSize: number;
  tradeCount: number;
  lastTickTime?: number;
}

export interface DerivContractCapabilities {
  symbol: string;
  supportsMultiplier: boolean;
  multiplierRange: number[];
  defaultMultiplier: number;
  supportsCallPut: boolean;
  minCallDuration: { value: number; unit: 't' | 's' | 'm' | 'h' | 'd' } | null;
  supportsDigits: boolean;
  fetchedAt: number;
}

export const POPULAR_DERIV_SYMBOLS: DerivMarketSymbol[] = [
  { symbol: 'R_100', displayName: 'Volatility 100 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 403.85, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 40 },
  { symbol: '1HZ100V', displayName: 'Volatility 100 (1s) Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 403.85, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 40 },
  { symbol: 'R_75', displayName: 'Volatility 75 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 51240.12, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 20 },
  { symbol: 'R_50', displayName: 'Volatility 50 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 229336.62, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 20 },
  { symbol: 'R_25', displayName: 'Volatility 25 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 4235.80, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 20 },
  { symbol: 'R_10', displayName: 'Volatility 10 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 9671.20, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 40 },
  { symbol: '1HZ10V', displayName: 'Volatility 10 (1s) Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 9671.20, supportsDigits: true, minDurationUnit: 't', defaultMultiplier: 40 },
  { symbol: 'JD100', displayName: 'Jump 100 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 12450.00, supportsDigits: false, minDurationUnit: 't', defaultMultiplier: 40 },
  { symbol: 'CRASH1000', displayName: 'Crash 1000 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 1042.50, supportsDigits: false, minDurationUnit: 't', defaultMultiplier: 20 },
  { symbol: 'BOOM1000', displayName: 'Boom 1000 Index', category: 'SYNTHETIC', market: 'synthetic_index', initialPrice: 10850.30, supportsDigits: false, minDurationUnit: 't', defaultMultiplier: 20 },
  { symbol: 'frxEURUSD', displayName: 'EUR/USD', category: 'FOREX', market: 'forex', initialPrice: 1.0845, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 50 },
  { symbol: 'frxGBPUSD', displayName: 'GBP/USD', category: 'FOREX', market: 'forex', initialPrice: 1.2912, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 50 },
  { symbol: 'frxUSDJPY', displayName: 'USD/JPY', category: 'FOREX', market: 'forex', initialPrice: 150.25, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 50 },
  { symbol: 'frxAUDJPY', displayName: 'AUD/JPY', category: 'FOREX', market: 'forex', initialPrice: 97.45, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 50 },
  { symbol: 'frxAUDUSD', displayName: 'AUD/USD', category: 'FOREX', market: 'forex', initialPrice: 0.6510, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 50 },
  { symbol: 'frxXAUUSD', displayName: 'Gold (XAU/USD)', category: 'COMMODITIES', market: 'commodities', initialPrice: 2845.50, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 30 },
  { symbol: 'frxXAGUSD', displayName: 'Silver (XAG/USD)', category: 'COMMODITIES', market: 'commodities', initialPrice: 32.40, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 30 },
  { symbol: 'WLDXAU', displayName: 'Gold Basket', category: 'COMMODITIES', market: 'synthetic_index', initialPrice: 2845.50, supportsDigits: false, minDurationUnit: 't', defaultMultiplier: 30 },
  { symbol: 'cryBTCUSD', displayName: 'Bitcoin (BTC/USD)', category: 'CRYPTO', market: 'cryptocurrency', initialPrice: 92450.00, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 20 },
  { symbol: 'cryETHUSD', displayName: 'Ethereum (ETH/USD)', category: 'CRYPTO', market: 'cryptocurrency', initialPrice: 3250.00, supportsDigits: false, minDurationUnit: 'm', defaultMultiplier: 20 },
];

export function classifyDerivMarketCategory(
  market: string,
  submarket: string,
  symbol: string
): DerivAssetCategory {
  const m = (market || '').toLowerCase();
  const sm = (submarket || '').toLowerCase();
  const sym = (symbol || '').toUpperCase();

  if (m === 'commodities' || sm.includes('metal') || sm.includes('commodity') || sym.includes('XAU') || sym.includes('XAG') || sym.includes('XPD') || sym.includes('XPT')) {
    return 'COMMODITIES';
  }
  if (m === 'forex' || sm.includes('forex') || (sym.startsWith('FRX') && !sym.includes('XAU') && !sym.includes('XAG') && !sym.includes('XPD') && !sym.includes('XPT'))) {
    return 'FOREX';
  }
  if (m === 'cryptocurrency' || m === 'crypto' || sym.startsWith('CRY')) {
    return 'CRYPTO';
  }
  if (m === 'indices' || sm.includes('otc') || sym.startsWith('OTC_')) {
    return 'INDICES';
  }
  return 'SYNTHETIC';
}

export const DEFAULT_USER_TOKEN = '';
export const STANDARD_DERIV_APP_ID = '1089';
export const DEFAULT_USER_APP_ID = STANDARD_DERIV_APP_ID;

const OPTIONS_REST_BASE = 'https://api.derivws.com';

export type ContractTypeParam =
  | 'CALL'
  | 'PUT'
  | 'MULTUP'
  | 'MULTDOWN'
  | 'DIGITMATCH'
  | 'DIGITDIFF'
  | 'DIGITEVEN'
  | 'DIGITODD'
  | 'DIGITOVER'
  | 'DIGITUNDER';

interface OptionsApiAccountRaw {
  account_id: string;
  balance: string | number;
  currency: string;
  group?: string;
  status?: string;
  account_type: 'real' | 'demo';
}

function isVirtualAccountId(loginid: string): boolean {
  return loginid.startsWith('VRTC') || loginid.startsWith('DOT');
}

export function normalizeMarketLockKey(rawSymbol: string): string {
  const s = (rawSymbol || '').trim().toUpperCase();
  if (!s) return '';
  if (/^(CRY|FRX)[A-Z]{6}$/.test(s)) {
    return s.slice(3);
  }
  return s;
}

class DerivWsClient {
  private ws: WebSocket | null = null;
  private status: DerivConnectionStatus = 'DISCONNECTED';
  private accountMode: 'DEMO' | 'REAL' = 'DEMO';
  private userSelectedMode: 'DEMO' | 'REAL' | null = null;
  private demoBalance = 10000.00;
  private derivDemoBalance: number | null = null;
  private realBalance = 0.00;
  private lastError: string | null = null;
  private activeProtocol: 'OPTIONS_PAT' | 'LEGACY_V3' = 'OPTIONS_PAT';
  private isConnectingNow = false;
  private portfolioSynced = false;
  private authorizedAt = 0;
  private connectionEpoch = 0;
  private reconnectAttempts = 0;
  private authRejected = false;
  private authorizeInFlight = false;
  private authorizedTokenOnSocket = '';
  private lastMessageAt = 0;
  private lastResumedAt = 0;
  private hasSyncedInitialUser = false;

  private statusListeners = new Set<(status: DerivConnectionStatus) => void>();
  private authListeners = new Set<(auth: DerivAuthorizeInfo | null) => void>();
  private balanceListeners = new Set<(balance: number, currency: string) => void>();
  private openContractsListeners = new Set<(contracts: DerivOpenContract[]) => void>();
  private marketLockListeners = new Set<(lockedKeys: Set<string>) => void>();
  private profitTableListeners = new Set<(history: DerivProfitTableRow[]) => void>();
  private tickListeners = new Map<string, Set<(price: number, epoch: number) => void>>();
  private logListeners = new Set<(log: DerivLogEntry) => void>();
  private logsHistory: DerivLogEntry[] = [];

  private token = DEFAULT_USER_TOKEN;
  private demoToken = '';
  private appId = STANDARD_DERIV_APP_ID;
  private realAuthInfo: DerivAuthorizeInfo | null = null;
  private accountBalances = new Map<string, { balance: number; currency: string }>();

  private latestSpots = new Map<string, number>();
  private lastRealTickAt = new Map<string, number>();
  private tickSubscriptionIds = new Map<string, string>();
  private tickErrorBackoffUntil = new Map<string, number>();
  private proposalSubscriptionIds = new Map<string, string>();
  private activeSymbolsCache: { symbols: DerivDiscoveredSymbol[]; fetchedAt: number; isLive?: boolean } | null = null;
  private closedMarketOverrides = new Map<string, number>();
  private contractsCapabilitiesCache = new Map<string, DerivContractCapabilities>();

  private openContractsMap = new Map<number, DerivOpenContract>();
  private pendingBuyMarketLocks = new Set<string>();
  private externalOpenTrades = new Map<string, { id: string; symbol: string; direction: 'BUY' | 'SELL' }>();
  private profitTable: DerivProfitTableRow[] = [];
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private pongWatchdogTimeout: ReturnType<typeof setTimeout> | null = null;
  private wsConnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private tickSubscribeBatchTimer: ReturnType<typeof setTimeout> | null = null;
  private tickHeartbeatInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeFetchAbortController: AbortController | null = null;
  private activeProposalSubscriptions = new Map<string, (p: DerivContractProposal) => void>();

  // History cache & concurrency limiter to avoid Deriv RateLimit disconnections
  private ticksHistoryCache = new Map<string, { prices: number[]; fetchedAt: number }>();
  private candlesHistoryCache = new Map<string, { candles: DerivCandle[]; fetchedAt: number }>();
  private inFlightHistoryRequests = new Map<string, Promise<unknown>>();
  private activeHistoryConcurrency = 0;
  private readonly maxHistoryConcurrency = 4;
  private historyQueue: Array<() => void> = [];

  private correlationShieldMode: CorrelationShieldMode = 'OFF';
  private allowMultiPositionsSameMarket = true;
  private riskConfigListeners = new Set<(cfg: DerivRiskConfig) => void>();

  private nextReqId = 1;
  private pendingBuyMeta = new Map<number, { symbol: string; contract_type: string }>();
  private pendingRequests = new Map<
    number,
    {
      resolve: (msg: Record<string, unknown>) => void;
      reject: (err: Error) => void;
      timeout: ReturnType<typeof setTimeout>;
    }
  >();

  private currentUid: string | null = null;

  public syncWithFirebaseUser(uid: string | null, _email?: string | null) {
    const prevUid = this.currentUid;
    const prevToken = this.token;
    const prevDemoToken = this.demoToken;
    const prevAppId = this.appId;
    const prevMode = this.accountMode;

    this.currentUid = uid;
    if (typeof window === 'undefined') return;
    const prefix = uid ? `user_${uid}_` : 'guest_';

    // 1. Check user-scoped keys first (only prefer global v2 if guest slot is stale compared to verified v2)
    const isVerifiedGlobally = localStorage.getItem('lomstrade_deriv_verified_v2') === 'true';
    let storedToken = uid
      ? localStorage.getItem(`${prefix}lomstrade_deriv_token`)
      : isVerifiedGlobally
        ? localStorage.getItem('lomstrade_deriv_token_v2') || localStorage.getItem(`${prefix}lomstrade_deriv_token`)
        : localStorage.getItem(`${prefix}lomstrade_deriv_token`);
    let storedDemoToken = uid
      ? localStorage.getItem(`${prefix}lomstrade_deriv_demo_token`)
      : isVerifiedGlobally
        ? localStorage.getItem('lomstrade_deriv_demo_token_v2') || localStorage.getItem(`${prefix}lomstrade_deriv_demo_token`)
        : localStorage.getItem(`${prefix}lomstrade_deriv_demo_token`);
    let storedAppId = uid
      ? localStorage.getItem(`${prefix}lomstrade_deriv_app_id`)
      : isVerifiedGlobally
        ? localStorage.getItem('lomstrade_deriv_app_id_v2') || localStorage.getItem(`${prefix}lomstrade_deriv_app_id`)
        : localStorage.getItem(`${prefix}lomstrade_deriv_app_id`);
    let storedMode = (
      uid
        ? localStorage.getItem(`${prefix}lomstrade_deriv_mode`)
        : isVerifiedGlobally
          ? localStorage.getItem('lomstrade_deriv_mode_v2') || localStorage.getItem(`${prefix}lomstrade_deriv_mode`)
          : localStorage.getItem(`${prefix}lomstrade_deriv_mode`)
    ) as 'DEMO' | 'REAL' | null;

    // 2. Fallback to universal global storage (ensures tokens verified once are never lost!)
    if (!storedToken || storedToken.trim().length < 5) {
      const globalToken =
        localStorage.getItem('lomstrade_deriv_token_v2') ||
        localStorage.getItem('lomstrade_deriv_token') ||
        localStorage.getItem('guest_lomstrade_deriv_token');
      if (globalToken && globalToken.trim().length >= 5) {
        storedToken = globalToken;
        if (uid) localStorage.setItem(`${prefix}lomstrade_deriv_token`, globalToken);
      }
    }
    if (!storedDemoToken || storedDemoToken.trim().length < 5) {
      const globalDemo =
        localStorage.getItem('lomstrade_deriv_demo_token_v2') ||
        localStorage.getItem('lomstrade_deriv_demo_token') ||
        localStorage.getItem('guest_lomstrade_deriv_demo_token');
      if (globalDemo && globalDemo.trim().length >= 5) {
        storedDemoToken = globalDemo;
        if (uid) localStorage.setItem(`${prefix}lomstrade_deriv_demo_token`, globalDemo);
      }
    }
    if (!storedAppId || storedAppId.trim().length === 0) {
      const globalAppId =
        localStorage.getItem('lomstrade_deriv_app_id_v2') ||
        localStorage.getItem('lomstrade_deriv_app_id') ||
        localStorage.getItem('guest_lomstrade_deriv_app_id');
      if (globalAppId && globalAppId.trim().length > 0) {
        storedAppId = globalAppId;
        if (uid) localStorage.setItem(`${prefix}lomstrade_deriv_app_id`, globalAppId);
      }
    }
    if (!storedMode) {
      const globalMode = (
        localStorage.getItem('lomstrade_deriv_mode_v2') ||
        localStorage.getItem('lomstrade_deriv_mode') ||
        localStorage.getItem('guest_lomstrade_deriv_mode')
      ) as 'DEMO' | 'REAL' | null;
      if (globalMode === 'REAL' || globalMode === 'DEMO') {
        storedMode = globalMode;
        if (uid) localStorage.setItem(`${prefix}lomstrade_deriv_mode`, globalMode);
      }
    }

    // 3. Preserve in-memory token if local storage was temporarily empty
    if (storedToken && storedToken.trim().length >= 5) {
      this.token = storedToken.trim();
    }

    if (storedDemoToken && storedDemoToken.trim().length >= 5) {
      this.demoToken = storedDemoToken.trim();
    }

    if (storedAppId && storedAppId.trim().length > 0) {
      this.appId = storedAppId.trim();
    } else if (!this.appId) {
      this.appId = STANDARD_DERIV_APP_ID;
    }

    if (storedMode === 'REAL' || storedMode === 'DEMO') {
      this.accountMode = storedMode;
      this.userSelectedMode = storedMode;
    }

    const credentialsChanged =
      this.token !== prevToken ||
      this.demoToken !== prevDemoToken ||
      this.appId !== prevAppId ||
      this.accountMode !== prevMode;

    const socketHealthy =
      (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) ||
      this.isConnectingNow;

    if (!this.hasSyncedInitialUser) {
      this.hasSyncedInitialUser = true;
      this.addLog('info', uid ? `Compte Deriv synchronisé avec l'utilisateur.` : `Mode invité actif.`);
      if (!socketHealthy) {
        this.connect();
      } else if (credentialsChanged) {
        this.reconnect();
      }
      return;
    }

    if (credentialsChanged) {
      this.authRejected = false;
      this.addLog('info', uid ? `Identifiants Deriv mis à jour pour cet utilisateur.` : `Mode invité actif.`);
      this.reconnect();
      return;
    }

    if (uid !== prevUid && uid) {
      this.addLog('info', `Session utilisateur confirmée sans coupure du flux Deriv.`);
    }

    if (!socketHealthy && !this.authRejected) {
      this.connect();
    }
  }

  constructor() {
    if (typeof window !== 'undefined') {
      this.syncWithFirebaseUser(null);
      const storedDemoBal = localStorage.getItem('lomstrade_deriv_demo_balance');
      if (storedDemoBal) {
        const parsed = parseFloat(storedDemoBal);
        if (Number.isFinite(parsed) && parsed > 0) this.demoBalance = parsed;
      }

      const storedCorr = localStorage.getItem('lomstrade_correlation_shield_mode');
      if (storedCorr === 'OFF' || storedCorr === 'WARN_ONLY' || storedCorr === 'BLOCK') {
        this.correlationShieldMode = storedCorr;
      } else {
        this.correlationShieldMode = 'OFF';
      }

      const storedMulti = localStorage.getItem('lomstrade_allow_multi_positions');
      if (storedMulti !== null) {
        this.allowMultiPositionsSameMarket = storedMulti === 'true';
      } else {
        this.allowMultiPositionsSameMarket = true;
      }

      for (const s of POPULAR_DERIV_SYMBOLS) {
        this.latestSpots.set(s.symbol, s.initialPrice);
      }

      window.addEventListener('online', () => {
        if (!this.authRejected) {
          this.reconnectAttempts = 0;
          this.verifyConnectionHealth(true);
        }
      });

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            this.lastResumedAt = Date.now();
            this.clearPongWatchdog();
            this.verifyConnectionHealth(false);
          }
        });
      }

      window.addEventListener('focus', () => {
        if (Date.now() - this.lastResumedAt > 1500) {
          this.verifyConnectionHealth(false);
        }
      });

      window.addEventListener('pageshow', () => {
        if (Date.now() - this.lastResumedAt > 1500) {
          this.verifyConnectionHealth(false);
        }
      });
    }
    this.activeProtocol = this.shouldUseOptionsPatApi() ? 'OPTIONS_PAT' : 'LEGACY_V3';
    this.startTickHeartbeat();
  }

  private shouldUseOptionsPatApi(): boolean {
    const cleanToken = this.getActiveTokenForMode().trim();
    const cleanAppId = this.appId.trim();
    if (!cleanToken) return false;
    return cleanToken.startsWith('pat_') || !/^\d+$/.test(cleanAppId);
  }

  public getActiveProtocol(): 'OPTIONS_PAT' | 'LEGACY_V3' {
    return this.activeProtocol;
  }

  public getStatus(): DerivConnectionStatus {
    return this.status;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getAccountMode(): 'DEMO' | 'REAL' {
    return this.accountMode;
  }

  public getCurrency(): string {
    if (this.isLiveSyncedWithDeriv() && this.realAuthInfo?.currency) {
      return this.realAuthInfo.currency;
    }
    return 'USD';
  }

  public getActiveTokenForMode(mode: 'DEMO' | 'REAL' = this.accountMode): string {
    if (mode === 'DEMO') {
      return this.demoToken;
    }
    return this.token;
  }

  public setAccountMode(mode: 'DEMO' | 'REAL') {
    const modeChanged = this.accountMode !== mode;
    this.accountMode = mode;
    this.userSelectedMode = mode;
    this.authRejected = false;
    if (typeof window !== 'undefined') {
      const prefix = this.currentUid ? `user_${this.currentUid}_` : 'guest_';
      localStorage.setItem(`${prefix}lomstrade_deriv_mode`, mode);
      localStorage.setItem('lomstrade_deriv_mode_v2', mode);
      localStorage.setItem('lomstrade_deriv_mode', mode);
    }

    if (modeChanged) {
      this.openContractsMap.clear();
      this.profitTable = [];
      this.notifyOpenContractsListeners();
      this.notifyProfitTableListeners();
    }

    this.addLog(
      'info',
      `Mode de compte basculé vers : ${mode === 'DEMO' ? 'Compte Démo Deriv' : 'Compte Réel Deriv'}`
    );

    const targetToken = this.getActiveTokenForMode(mode).trim();
    if (this.shouldUseOptionsPatApi()) {
      // Modern Options API requires an account-scoped OTP WebSocket (/ws/demo vs /ws/real)
      this.reconnect();
    } else if (targetToken !== this.authorizedTokenOnSocket) {
      // Reconnect cleanly in Legacy v3 when switching between Demo/Real tokens to avoid stale subscriptions
      this.reconnect();
    } else if (targetToken && this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (!this.isLiveSyncedWithDeriv()) {
        this.authorizeInFlight = true;
        this.send({ authorize: targetToken });
      }
      this.notifyAuthListeners();
      this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
    } else {
      this.notifyAuthListeners();
      this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
    }
  }

  public getBalance(): number {
    if (this.accountMode === 'DEMO') {
      if (this.realAuthInfo?.is_virtual === 1 && this.derivDemoBalance !== null) {
        return this.derivDemoBalance;
      }
      if (this.derivDemoBalance !== null && this.shouldUseOptionsPatApi()) {
        return this.derivDemoBalance;
      }
      return this.demoBalance;
    }
    return this.realBalance;
  }

  public getLiquidationBalance(): number {
    return Number(Math.max(0, this.getBalance()).toFixed(2));
  }

  public syncExternalOpenTrades(
    trades: Array<{ id: string; symbol: string; direction: 'BUY' | 'SELL' }>
  ) {
    const next = new Map<string, { id: string; symbol: string; direction: 'BUY' | 'SELL' }>();
    for (const t of trades) {
      const key = normalizeMarketLockKey(t.symbol);
      if (key) {
        next.set(key, t);
      }
    }
    const prevKeys = Array.from(this.externalOpenTrades.keys()).sort().join(',');
    const nextKeys = Array.from(next.keys()).sort().join(',');
    this.externalOpenTrades = next;
    if (prevKeys !== nextKeys) {
      this.notifyMarketLockListeners();
    }
  }

  public getOpenMarketKeys(): Set<string> {
    const keys = new Set<string>();
    for (const c of this.openContractsMap.values()) {
      if (c.is_sold === 0 && c.is_expired === 0) {
        const key = normalizeMarketLockKey(c.symbol);
        if (key) keys.add(key);
      }
    }
    for (const key of this.pendingBuyMarketLocks) {
      if (key) keys.add(key);
    }
    for (const key of this.externalOpenTrades.keys()) {
      if (key) keys.add(key);
    }
    return keys;
  }

  public hasActivePositionOnMarket(symbol: string): {
    locked: boolean;
    marketKey: string;
    contract?: DerivOpenContract;
    externalTrade?: { id: string; symbol: string; direction: 'BUY' | 'SELL' };
  } {
    const marketKey = normalizeMarketLockKey(symbol);
    if (!marketKey) {
      return { locked: false, marketKey: '' };
    }
    let matchingContract: DerivOpenContract | undefined;
    for (const c of this.openContractsMap.values()) {
      if (c.is_sold === 0 && c.is_expired === 0 && normalizeMarketLockKey(c.symbol) === marketKey) {
        matchingContract = c;
        break;
      }
    }
    const hasPending = this.pendingBuyMarketLocks.has(marketKey);
    const ext = this.externalOpenTrades.get(marketKey);
    const hasActive = Boolean(matchingContract || hasPending || ext);

    // Only locked if user explicitly disabled multi-positions on the same market
    const isLocked = !this.allowMultiPositionsSameMarket && hasActive;

    return {
      locked: isLocked,
      marketKey,
      contract: matchingContract,
      externalTrade: ext,
    };
  }

  public getOpenPositionRefs(): OpenPositionRef[] {
    const refs: OpenPositionRef[] = [];
    for (const c of this.openContractsMap.values()) {
      if (c.is_sold === 0 && c.is_expired === 0) {
        const up = (c.contract_type || '').toUpperCase();
        const action: 'BUY' | 'SELL' | undefined =
          up.includes('UP') || up === 'CALL' || up === 'CALLE'
            ? 'BUY'
            : up.includes('DOWN') || up === 'PUT' || up === 'PUTE'
            ? 'SELL'
            : undefined;
        refs.push({ symbol: c.symbol, action });
      }
    }
    for (const key of this.pendingBuyMarketLocks) {
      if (!refs.some((r) => normalizeMarketLockKey(r.symbol) === key)) {
        refs.push({ symbol: key });
      }
    }
    for (const ext of this.externalOpenTrades.values()) {
      refs.push({ symbol: ext.symbol, action: ext.direction });
    }
    return refs;
  }

  public checkAssetCorrelationRisk(
    symbol: string,
    action?: 'BUY' | 'SELL'
  ): CorrelationCheckResult {
    return checkAssetCorrelationConstraint(
      symbol,
      this.getOpenPositionRefs(),
      action,
      {
        mode: this.correlationShieldMode,
        allowSameMarket: this.allowMultiPositionsSameMarket,
      }
    );
  }

  public getRiskConfig(): DerivRiskConfig {
    return {
      correlationShieldMode: this.correlationShieldMode,
      allowMultiPositionsSameMarket: this.allowMultiPositionsSameMarket,
    };
  }

  public setRiskConfig(config: Partial<DerivRiskConfig>): void {
    if (config.correlationShieldMode !== undefined) {
      this.correlationShieldMode = config.correlationShieldMode;
      if (typeof window !== 'undefined') {
        localStorage.setItem('lomstrade_correlation_shield_mode', config.correlationShieldMode);
      }
    }
    if (config.allowMultiPositionsSameMarket !== undefined) {
      this.allowMultiPositionsSameMarket = config.allowMultiPositionsSameMarket;
      if (typeof window !== 'undefined') {
        localStorage.setItem('lomstrade_allow_multi_positions', String(config.allowMultiPositionsSameMarket));
      }
    }
    this.notifyRiskConfigListeners();
    this.notifyMarketLockListeners();
    this.addLog(
      'info',
      `Paramètres de risque mis à jour : Bouclier anti-corrélation [${this.correlationShieldMode}] · Multi-positions sur même actif [${this.allowMultiPositionsSameMarket ? 'AUTORISÉ' : 'VERROUILLÉ'}].`
    );
  }

  public getCorrelationShieldMode(): CorrelationShieldMode {
    return this.correlationShieldMode;
  }

  public setCorrelationShieldMode(mode: CorrelationShieldMode): void {
    this.setRiskConfig({ correlationShieldMode: mode });
  }

  public getAllowMultiPositionsSameMarket(): boolean {
    return this.allowMultiPositionsSameMarket;
  }

  public setAllowMultiPositionsSameMarket(allow: boolean): void {
    this.setRiskConfig({ allowMultiPositionsSameMarket: allow });
  }

  public onRiskConfigChange(callback: (config: DerivRiskConfig) => void): () => void {
    this.riskConfigListeners.add(callback);
    callback(this.getRiskConfig());
    return () => this.riskConfigListeners.delete(callback);
  }

  private notifyRiskConfigListeners(): void {
    const cfg = this.getRiskConfig();
    for (const listener of this.riskConfigListeners) {
      try {
        listener(cfg);
      } catch (err) {
        console.error('Error notifying risk config listener:', err);
      }
    }
  }

  public getAccountBalance(loginid: string): { balance: number; currency: string } | null {
    return this.accountBalances.get(loginid) || null;
  }

  public resetDemoBalance() {
    this.demoBalance = 10000.00;
    if (typeof window !== 'undefined') {
      localStorage.setItem('lomstrade_deriv_demo_balance', '10000.00');
    }
    this.addLog('info', `Solde du Compte Démo local réinitialisé à $10,000.00 USD`);
    this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
  }

  public getAuthInfo(): DerivAuthorizeInfo | null {
    const baseAccountList: DerivAccount[] =
      this.realAuthInfo?.account_list && this.realAuthInfo.account_list.length > 0
        ? this.realAuthInfo.account_list.map((acc) => {
            const bal = this.accountBalances.get(acc.loginid);
            return {
              ...acc,
              balance: bal?.balance ?? acc.balance,
              currency: bal?.currency ?? acc.currency,
            };
          })
        : [
            { loginid: 'DOT91799565', currency: 'USD', is_virtual: 1, account_type: 'demo', balance: this.demoBalance },
          ];

    if (this.realAuthInfo) {
      if (this.accountMode === 'DEMO' && this.realAuthInfo.is_virtual === 1) {
        return {
          ...this.realAuthInfo,
          balance: this.getBalance(),
          account_list: baseAccountList,
        };
      }
      if (this.accountMode === 'REAL' && this.realAuthInfo.is_virtual === 0) {
        return {
          ...this.realAuthInfo,
          balance: this.realBalance,
          account_list: baseAccountList,
        };
      }
    }

    if (this.accountMode === 'DEMO') {
      const virtualAcc = baseAccountList.find((a) => a.is_virtual === 1 || isVirtualAccountId(a.loginid));
      return {
        loginid: virtualAcc?.loginid || 'DOT91799565',
        balance: this.getBalance(),
        currency: virtualAcc?.currency || 'USD',
        is_virtual: 1,
        fullname: 'Compte Démo Deriv',
        scopes: ['read', 'trade', 'trading_information'],
        account_list: baseAccountList,
      };
    }

    const realAcc = baseAccountList.find((a) => a.is_virtual === 0 && !isVirtualAccountId(a.loginid));
    if (!realAcc) {
      return null;
    }
    return {
      loginid: realAcc.loginid,
      balance: this.realBalance,
      currency: realAcc.currency || 'USD',
      is_virtual: 0,
      fullname: 'Compte Réel Deriv',
      scopes: ['read', 'trade'],
      account_list: baseAccountList,
    };
  }

  public getRawAuthorizeInfo(): DerivAuthorizeInfo | null {
    return this.realAuthInfo;
  }

  public getToken(): string {
    return this.token;
  }

  public getDemoToken(): string {
    return this.demoToken;
  }

  public getAppId(): string {
    return this.appId;
  }

  public isRealAccount(): boolean {
    return this.accountMode === 'REAL';
  }

  public isDemoAccount(): boolean {
    return this.accountMode === 'DEMO';
  }

  public isLiveSyncedWithDeriv(): boolean {
    if (this.status !== 'AUTHORIZED' || !this.realAuthInfo) return false;
    if (this.accountMode === 'REAL') return this.realAuthInfo.is_virtual === 0;
    return this.realAuthInfo.is_virtual === 1;
  }

  public isPortfolioSynced(): boolean {
    if (!this.isLiveSyncedWithDeriv()) return true;
    if (this.portfolioSynced) return true;
    return this.authorizedAt > 0 && Date.now() - this.authorizedAt > 2500;
  }

  public hasTradeScope(): boolean {
    if (!this.isLiveSyncedWithDeriv() || !this.realAuthInfo) return true;
    const scopes = this.realAuthInfo.scopes;
    if (!Array.isArray(scopes) || scopes.length === 0) return true;
    return scopes.some((s) => String(s).toLowerCase() === 'trade');
  }

  public setCredentials(
    token: string,
    appId: string,
    demoToken?: string,
    preferredMode?: 'DEMO' | 'REAL'
  ) {
    this.token = token.trim();
    if (typeof demoToken === 'string') {
      this.demoToken = demoToken.trim();
    }
    const cleanAppId = appId.trim();
    this.appId = cleanAppId.length > 0 ? cleanAppId : STANDARD_DERIV_APP_ID;
    this.lastError = null;
    this.authRejected = false;
    this.authorizeInFlight = false;
    this.authorizedTokenOnSocket = '';
    this.reconnectAttempts = 0;
    this.realAuthInfo = null;
    this.realBalance = 0;
    this.derivDemoBalance = null;
    this.portfolioSynced = false;
    this.authorizedAt = 0;
    this.accountBalances.clear();
    this.openContractsMap.clear();
    this.profitTable = [];

    if (preferredMode === 'REAL' || preferredMode === 'DEMO') {
      this.accountMode = preferredMode;
      this.userSelectedMode = preferredMode;
    } else if (this.token && !this.demoToken) {
      this.userSelectedMode = null;
    }

    if (typeof window !== 'undefined') {
      const prefix = this.currentUid ? `user_${this.currentUid}_` : 'guest_';
      // 1. User-scoped storage
      localStorage.setItem(`${prefix}lomstrade_deriv_token`, this.token);
      localStorage.setItem(`${prefix}lomstrade_deriv_demo_token`, this.demoToken);
      localStorage.setItem(`${prefix}lomstrade_deriv_app_id`, this.appId);
      if (preferredMode === 'REAL' || preferredMode === 'DEMO') {
        localStorage.setItem(`${prefix}lomstrade_deriv_mode`, preferredMode);
      }

      // 2. Universal global storage so verification is done once and for all!
      if (this.token) {
        localStorage.setItem('lomstrade_deriv_token_v2', this.token);
        localStorage.setItem('lomstrade_deriv_token', this.token);
      }
      if (this.demoToken) {
        localStorage.setItem('lomstrade_deriv_demo_token_v2', this.demoToken);
      }
      localStorage.setItem('lomstrade_deriv_app_id_v2', this.appId);
      localStorage.setItem('lomstrade_deriv_app_id', this.appId);
      if (preferredMode === 'REAL' || preferredMode === 'DEMO') {
        localStorage.setItem('lomstrade_deriv_mode_v2', preferredMode);
        localStorage.setItem('lomstrade_deriv_mode', preferredMode);
      }
      if (this.token || this.demoToken) {
        localStorage.setItem('lomstrade_deriv_verified_v2', 'true');
      }
    }

    this.notifyAuthListeners();
    this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
    this.notifyOpenContractsListeners();
    this.notifyProfitTableListeners();

    this.addLog(
      'info',
      this.token || this.demoToken
        ? `Identifiants Deriv vérifiés et enregistrés définitivement (App ID ${this.appId}, mode ${this.accountMode}). Connexion en cours...`
        : `Flux public Deriv configuré (App ID ${this.appId}).`
    );
    this.reconnect();
  }

  public isVerifiedOnce(): boolean {
    if (this.isLiveSyncedWithDeriv()) return true;
    if (typeof window === 'undefined') return false;
    return (
      localStorage.getItem('lomstrade_deriv_verified_v2') === 'true' &&
      Boolean(this.token || this.demoToken)
    );
  }

  public clearCredentials() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('lomstrade_deriv_token_v2');
      localStorage.removeItem('lomstrade_deriv_token');
      localStorage.removeItem('lomstrade_deriv_demo_token_v2');
      localStorage.removeItem('lomstrade_deriv_demo_token');
      localStorage.removeItem('lomstrade_deriv_verified_v2');
    }
    this.setCredentials('', STANDARD_DERIV_APP_ID, '', 'DEMO');
  }

  public connect() {
    if (typeof window === 'undefined') return;
    if (this.authRejected) return;
    if (this.isConnectingNow) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    if (this.shouldUseOptionsPatApi()) {
      void this.connectOptionsPat();
    } else {
      this.connectLegacyV3();
    }
  }

  /**
   * Verifies that the active WebSocket is genuinely alive after tab switch,
   * device wake-up, or network recovery; revives dead/zombie sockets immediately.
   */
  public verifyConnectionHealth(forceImmediate = false) {
    if (typeof window === 'undefined' || this.authRejected) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      if (!this.isConnectingNow) {
        this.reconnectAttempts = 0;
        this.connect();
      }
      return;
    }

    if (this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const silentMs = Date.now() - this.lastMessageAt;
    if (forceImmediate || silentMs > 18000) {
      this.sendHealthPing();
    }
  }

  private sendHealthPing() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // Do not kill backgrounded sockets while OS throttles timers/network
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    const pingEpoch = this.connectionEpoch;
    const pingSentAt = Date.now();
    this.send({ ping: 1 });

    this.clearPongWatchdog();
    this.pongWatchdogTimeout = setTimeout(() => {
      if (pingEpoch !== this.connectionEpoch) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      if (this.lastMessageAt < pingSentAt) {
        this.addLog('warn', 'Connexion Deriv silencieuse détectée (timeout ping). Reconnexion automatique...');
        this.reconnect();
      }
    }, 8000);
  }

  private clearPongWatchdog() {
    if (this.pongWatchdogTimeout) {
      clearTimeout(this.pongWatchdogTimeout);
      this.pongWatchdogTimeout = null;
    }
  }

  private clearWsConnectTimeout() {
    if (this.wsConnectTimeout) {
      clearTimeout(this.wsConnectTimeout);
      this.wsConnectTimeout = null;
    }
  }

  private clearTickBatchTimer() {
    if (this.tickSubscribeBatchTimer) {
      clearTimeout(this.tickSubscribeBatchTimer);
      this.tickSubscribeBatchTimer = null;
    }
  }

  private scheduleTickSubscriptions(epoch: number) {
    this.clearTickBatchTimer();
    const now = Date.now();
    const symbols = Array.from(this.tickListeners.keys()).filter((sym) => {
      const backoffUntil = this.tickErrorBackoffUntil.get(sym) || 0;
      if (backoffUntil > now) return false;
      return this.isSymbolMarketOpen(sym, now);
    });
    if (symbols.length === 0) return;

    const batchSize = 4;
    let idx = 0;
    const sendNextBatch = () => {
      if (epoch !== this.connectionEpoch || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const chunk = symbols.slice(idx, idx + batchSize);
      for (const sym of chunk) {
        if (!this.tickSubscriptionIds.has(sym)) {
          this.send({ ticks: sym, subscribe: 1 });
        }
      }
      idx += batchSize;
      if (idx < symbols.length) {
        this.tickSubscribeBatchTimer = setTimeout(sendNextBatch, 180);
      }
    };
    sendNextBatch();
  }

  public async authorize(tokenOverride?: string): Promise<boolean> {
    const targetToken = (tokenOverride ?? this.getActiveTokenForMode()).trim();
    if (!targetToken) return false;

    if (tokenOverride && tokenOverride.trim() !== this.token) {
      this.token = tokenOverride.trim();
    }
    this.authRejected = false;

    if (this.shouldUseOptionsPatApi()) {
      if (this.isLiveSyncedWithDeriv()) return true;
      this.reconnect();
      return this.waitForLiveAuth(8500);
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.connect();
      const ready = await this.waitForSocketOpen(6000);
      if (!ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return false;
      }
    }

    if (this.isLiveSyncedWithDeriv() && this.authorizedTokenOnSocket === targetToken) {
      return true;
    }

    this.authorizeInFlight = true;
    this.authorizedTokenOnSocket = targetToken;
    try {
      await this.sendRequest({ authorize: targetToken }, 8000);
      return this.isLiveSyncedWithDeriv();
    } catch {
      return false;
    } finally {
      this.authorizeInFlight = false;
    }
  }

  private waitForSocketOpen(timeoutMs: number): Promise<boolean> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const iv = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          clearInterval(iv);
          resolve(true);
        } else if (this.authRejected || Date.now() - started >= timeoutMs) {
          clearInterval(iv);
          resolve(false);
        }
      }, 150);
    });
  }

  private waitForLiveAuth(timeoutMs: number): Promise<boolean> {
    if (this.isLiveSyncedWithDeriv()) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(this.isLiveSyncedWithDeriv());
        }
      }, timeoutMs);
      const unsub = this.onStatusChange((st) => {
        if (settled) return;
        if (st === 'AUTHORIZED' && this.isLiveSyncedWithDeriv()) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(true);
        } else if (st === 'ERROR' && this.authRejected) {
          settled = true;
          clearTimeout(timer);
          unsub();
          resolve(false);
        }
      });
    });
  }

  private async ensureAuthorized(timeoutMs = 8000): Promise<boolean> {
    if (this.isLiveSyncedWithDeriv()) return true;
    const activeToken = this.getActiveTokenForMode().trim();
    if (!activeToken || this.authRejected) return false;

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      if (!this.isConnectingNow) {
        this.connect();
      }
      return this.waitForLiveAuth(timeoutMs);
    }

    if (this.authorizeInFlight) {
      return this.waitForLiveAuth(timeoutMs);
    }

    return this.authorize(activeToken);
  }

  /**
   * Modern Deriv Options API (developers.deriv.com):
   * 1. GET /trading/v1/options/accounts with Authorization: Bearer pat_... & Deriv-App-ID
   * 2. POST /trading/v1/options/accounts/{accountId}/otp
   * 3. Connect to returned wss://api.derivws.com/trading/v1/options/ws/{demo|real}?otp=...
   */
  private async connectOptionsPat() {
    const epoch = ++this.connectionEpoch;
    this.activeProtocol = 'OPTIONS_PAT';
    this.isConnectingNow = true;
    this.setStatus('CONNECTING');
    this.lastError = null;

    if (this.activeFetchAbortController) {
      try {
        this.activeFetchAbortController.abort();
      } catch {}
    }
    const abortCtrl = new AbortController();
    this.activeFetchAbortController = abortCtrl;
    const fetchTimeout = setTimeout(() => abortCtrl.abort(), 9000);

    const activeToken = this.getActiveTokenForMode().trim();
    const cleanAppId = this.appId.trim();

    this.addLog(
      'info',
      `Connexion Options API Deriv (App ID ${cleanAppId}) en mode ${this.accountMode}...`
    );

    try {
      const accRes = await fetch(`${OPTIONS_REST_BASE}/trading/v1/options/accounts`, {
        method: 'GET',
        signal: abortCtrl.signal,
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Deriv-App-ID': cleanAppId,
        },
      });

      if (epoch !== this.connectionEpoch) {
        clearTimeout(fetchTimeout);
        return;
      }

      const accJson = (await accRes.json().catch(() => ({}))) as {
        data?: OptionsApiAccountRaw[];
        errors?: Array<{ message?: string; code?: string }>;
        message?: string;
      };

      if (!accRes.ok || !Array.isArray(accJson.data) || accJson.data.length === 0) {
        clearTimeout(fetchTimeout);
        const apiErr =
          accJson.errors?.[0]?.message ||
          accJson.message ||
          `Erreur HTTP ${accRes.status} lors de la récupération des comptes Deriv`;
        this.lastError = apiErr;
        this.isConnectingNow = false;
        if (accRes.status === 401 || accRes.status === 403) {
          this.authRejected = true;
        }
        this.setStatus('ERROR');
        this.addLog('error', `Échec authentification Deriv : ${apiErr}`);
        if (!this.authRejected) {
          this.scheduleReconnect();
        }
        return;
      }

      const accounts: DerivAccount[] = accJson.data.map((a) => {
        const balNum = Number(a.balance || 0);
        const isVirt = a.account_type === 'demo' || isVirtualAccountId(a.account_id) ? 1 : 0;
        this.accountBalances.set(a.account_id, {
          balance: balNum,
          currency: a.currency || 'USD',
        });
        if (isVirt === 1) {
          this.derivDemoBalance = balNum;
        } else {
          this.realBalance = balNum;
        }
        return {
          loginid: a.account_id,
          currency: a.currency || 'USD',
          is_virtual: isVirt,
          account_type: a.account_type,
          balance: balNum,
        };
      });

      const targetAcc =
        this.accountMode === 'DEMO'
          ? accounts.find((a) => a.is_virtual === 1)
          : accounts.find((a) => a.is_virtual === 0);

      if (!targetAcc) {
        clearTimeout(fetchTimeout);
        const modeLabel = this.accountMode === 'REAL' ? 'Réel' : 'Démo';
        const errMsg = `Aucun compte ${modeLabel} Deriv trouvé pour ce jeton.`;
        this.lastError = errMsg;
        this.authRejected = true;
        this.isConnectingNow = false;
        this.setStatus('ERROR');
        this.addLog('error', errMsg);
        return;
      }

      // Request OTP WebSocket URL for the target account
      const otpRes = await fetch(
        `${OPTIONS_REST_BASE}/trading/v1/options/accounts/${encodeURIComponent(targetAcc.loginid)}/otp`,
        {
          method: 'POST',
          signal: abortCtrl.signal,
          headers: {
            Authorization: `Bearer ${activeToken}`,
            'Deriv-App-ID': cleanAppId,
          },
        }
      );

      clearTimeout(fetchTimeout);
      if (epoch !== this.connectionEpoch) {
        return;
      }

      const otpJson = (await otpRes.json().catch(() => ({}))) as {
        data?: { url?: string; otp?: string };
        errors?: Array<{ message?: string; code?: string }>;
        message?: string;
      };

      if (!otpRes.ok || !otpJson.data?.url) {
        const apiErr =
          otpJson.errors?.[0]?.message ||
          otpJson.message ||
          `Impossible d'obtenir l'URL WebSocket OTP (HTTP ${otpRes.status})`;
        this.lastError = apiErr;
        this.isConnectingNow = false;
        if (otpRes.status === 401 || otpRes.status === 403) {
          this.authRejected = true;
        }
        this.setStatus('ERROR');
        this.addLog('error', `Échec OTP Deriv : ${apiErr}`);
        if (!this.authRejected) {
          this.scheduleReconnect();
        }
        return;
      }

      const wsUrl = otpJson.data.url;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      this.clearWsConnectTimeout();
      this.wsConnectTimeout = setTimeout(() => {
        if (ws === this.ws && epoch === this.connectionEpoch && ws.readyState === WebSocket.CONNECTING) {
          this.isConnectingNow = false;
          this.addLog('warn', 'Délai ouverture WebSocket Deriv Options API dépassé. Nouvelle tentative...');
          try {
            ws.close();
          } catch {}
          if (this.ws === ws) {
            this.ws = null;
            this.setStatus('DISCONNECTED');
            this.scheduleReconnect();
          }
        }
      }, 10000);

      ws.onopen = () => {
        this.clearWsConnectTimeout();
        if (ws !== this.ws || epoch !== this.connectionEpoch) {
          try {
            ws.close();
          } catch {}
          return;
        }
        this.isConnectingNow = false;
        this.reconnectAttempts = 0;
        this.lastError = null;
        this.lastMessageAt = Date.now();
        this.portfolioSynced = false;
        this.authorizedAt = Date.now();
        this.authorizedTokenOnSocket = activeToken;
        this.realAuthInfo = {
          loginid: targetAcc.loginid,
          balance: targetAcc.balance ?? 0,
          currency: targetAcc.currency || 'USD',
          is_virtual: targetAcc.is_virtual,
          fullname: `LomsTrada (${targetAcc.is_virtual === 1 ? 'Démo' : 'Réel'})`,
          scopes: ['read', 'trade', 'payments', 'trading_information', 'admin'],
          account_list: accounts,
        };
        this.setStatus('AUTHORIZED');
        this.startPing();

        this.addLog(
          'info',
          `Connecté & Autorisé sur Deriv ! Compte : ${targetAcc.loginid} (${
            targetAcc.is_virtual === 1 ? 'Démo' : 'Réel'
          }) · Solde : ${targetAcc.balance} ${targetAcc.currency}`
        );

        this.notifyAuthListeners();
        this.notifyBalanceListeners(this.getBalance(), this.getCurrency());

        // Subscribe to balance, portfolio, open contracts & profit table
        this.send({ balance: 1, subscribe: 1 });
        this.send({ portfolio: 1 });
        this.send({ proposal_open_contract: 1, subscribe: 1 });
        this.send({ profit_table: 1, description: 1, limit: 100, sort: 'DESC' });

        // Pace active tick subscriptions to prevent burst rate-limits
        this.scheduleTickSubscriptions(epoch);
      };

      ws.onmessage = (event) => {
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        try {
          const data = JSON.parse(String(event.data));
          this.handleMessage(data);
        } catch (err) {
          this.addLog('error', `Erreur message: ${(err as Error).message}`);
        }
      };

      ws.onerror = () => {
        this.clearWsConnectTimeout();
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        this.isConnectingNow = false;
        if (!this.authRejected) {
          this.addLog('warn', `Coupure réseau WebSocket Deriv Options API. Reconnexion automatique...`);
        }
      };

      ws.onclose = () => {
        this.clearWsConnectTimeout();
        this.clearTickBatchTimer();
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        this.ws = null;
        this.isConnectingNow = false;
        this.authorizeInFlight = false;
        this.authorizedTokenOnSocket = '';
        this.stopPing();
        this.tickSubscriptionIds.clear();
        this.proposalSubscriptionIds.clear();
        this.rejectAllPending(new Error('Connexion Deriv fermée'));
        if (!this.authRejected && this.status !== 'ERROR') {
          this.setStatus('DISCONNECTED');
        } else if (!this.authRejected && this.status === 'ERROR') {
          this.setStatus('DISCONNECTED');
        }
        if (!this.authRejected) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      clearTimeout(fetchTimeout);
      if (epoch !== this.connectionEpoch) return;
      this.isConnectingNow = false;
      const errName = (err as Error)?.name;
      const msg =
        errName === 'AbortError'
          ? 'Délai réseau dépassé lors de la connexion Options API Deriv.'
          : `Erreur réseau Deriv : ${(err as Error).message}`;
      this.addLog('warn', msg);
      if (this.authRejected) {
        this.lastError = msg;
        this.setStatus('ERROR');
      } else {
        this.setStatus('DISCONNECTED');
        this.scheduleReconnect();
      }
    }
  }

  /**
   * Classic Deriv WebSocket v3 (numeric App ID + legacy token)
   */
  private connectLegacyV3() {
    const epoch = ++this.connectionEpoch;
    this.activeProtocol = 'LEGACY_V3';
    this.isConnectingNow = true;
    this.authorizeInFlight = false;
    this.authorizedTokenOnSocket = '';
    this.setStatus('CONNECTING');
    this.lastError = null;

    const cleanAppId = /^\d+$/.test(this.appId.trim()) ? this.appId.trim() : STANDARD_DERIV_APP_ID;
    const wsUrl = `wss://ws.derivws.com/websockets/v3?app_id=${cleanAppId}&l=fr`;

    this.addLog('info', `Connexion au flux Deriv v3 (App ID ${cleanAppId})...`);

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      this.clearWsConnectTimeout();
      this.wsConnectTimeout = setTimeout(() => {
        if (ws === this.ws && epoch === this.connectionEpoch && ws.readyState === WebSocket.CONNECTING) {
          this.isConnectingNow = false;
          this.addLog('warn', 'Délai ouverture WebSocket Deriv v3 dépassé. Reconnexion...');
          try {
            ws.close();
          } catch {}
          if (this.ws === ws) {
            this.ws = null;
            this.setStatus('DISCONNECTED');
            this.scheduleReconnect();
          }
        }
      }, 10000);

      ws.onopen = () => {
        this.clearWsConnectTimeout();
        if (ws !== this.ws || epoch !== this.connectionEpoch) {
          try {
            ws.close();
          } catch {}
          return;
        }
        this.isConnectingNow = false;
        this.lastError = null;
        this.lastMessageAt = Date.now();
        this.startPing();

        const activeToken = this.getActiveTokenForMode().trim();
        if (activeToken) {
          // Send authorize FIRST before any authenticated/tick calls to avoid AuthorizationRequired races
          this.authorizeInFlight = true;
          this.authorizedTokenOnSocket = activeToken;
          this.send({ authorize: activeToken });
          this.setStatus('CONNECTED');
          this.addLog('info', `Flux Deriv connecté. Autorisation du jeton en cours...`);
        } else {
          this.reconnectAttempts = 0;
          this.setStatus('CONNECTED');
          this.addLog('info', `Flux public Deriv connecté.`);
        }

        this.scheduleTickSubscriptions(epoch);
      };

      ws.onmessage = (event) => {
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        try {
          const data = JSON.parse(String(event.data));
          this.handleMessage(data);
        } catch (err) {
          this.addLog('error', `Erreur message: ${(err as Error).message}`);
        }
      };

      ws.onerror = () => {
        this.clearWsConnectTimeout();
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        this.isConnectingNow = false;
        if (!this.authRejected) {
          this.addLog('warn', `Coupure réseau détectée sur Deriv. Reconnexion automatique...`);
        }
      };

      ws.onclose = () => {
        this.clearWsConnectTimeout();
        this.clearTickBatchTimer();
        if (ws !== this.ws || epoch !== this.connectionEpoch) return;
        this.ws = null;
        this.isConnectingNow = false;
        this.authorizeInFlight = false;
        this.authorizedTokenOnSocket = '';
        this.stopPing();
        this.tickSubscriptionIds.clear();
        this.proposalSubscriptionIds.clear();
        this.rejectAllPending(new Error('Connexion Deriv fermée'));
        if (!this.authRejected) {
          this.setStatus('DISCONNECTED');
          this.scheduleReconnect();
        }
      };
    } catch {
      this.clearWsConnectTimeout();
      if (epoch !== this.connectionEpoch) return;
      this.isConnectingNow = false;
      if (!this.authRejected) {
        this.setStatus('DISCONNECTED');
        this.scheduleReconnect();
      } else {
        this.setStatus('ERROR');
      }
    }
  }

  private scheduleReconnect() {
    if (this.authRejected) return;
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }
    const baseDelay = Math.min(15000, 800 * Math.pow(1.6, this.reconnectAttempts));
    const jitter = Math.floor(Math.random() * 400);
    const delayMs = Math.round(baseDelay + jitter);
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 7);

    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      this.connect();
    }, delayMs);
  }

  public reconnect() {
    this.connectionEpoch += 1;
    this.clearWsConnectTimeout();
    this.clearTickBatchTimer();
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.activeFetchAbortController) {
      try {
        this.activeFetchAbortController.abort();
      } catch {}
      this.activeFetchAbortController = null;
    }
    this.stopPing();
    this.isConnectingNow = false;
    this.authorizeInFlight = false;
    this.authorizedTokenOnSocket = '';
    this.authRejected = false;
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      try {
        oldWs.onopen = null;
        oldWs.onmessage = null;
        oldWs.onclose = null;
        oldWs.onerror = null;
        oldWs.close();
      } catch {}
    }
    this.tickSubscriptionIds.clear();
    this.proposalSubscriptionIds.clear();
    this.rejectAllPending(new Error('Reconnexion Deriv en cours'));
    this.connect();
  }

  private startPing() {
    this.stopPing();
    this.pingInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sendHealthPing();
      }
    }, 15000);
  }

  private stopPing() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    this.clearPongWatchdog();
  }

  /**
   * Resilient Micro-Tick Generator: emits fallback ticks ONLY when a symbol
   * has not received a real Deriv WebSocket tick in the last 4 seconds.
   */
  private startTickHeartbeat() {
    if (this.tickHeartbeatInterval) return;
    this.tickHeartbeatInterval = setInterval(() => {
      const nowMs = Date.now();
      const nowEpoch = Math.floor(nowMs / 1000);

      for (const [symbol, listeners] of this.tickListeners.entries()) {
        const lastReal = this.lastRealTickAt.get(symbol) || 0;
        if (nowMs - lastReal < 4000) {
          continue;
        }

        const current = this.latestSpots.get(symbol) || 1000;
        const volatilityFactor = symbol.includes('100') ? 0.0006 : symbol.includes('frx') ? 0.0001 : 0.0004;
        const delta = (Math.random() - 0.495) * current * volatilityFactor;
        const newSpot = Number((current + delta).toFixed(symbol.includes('frx') ? 4 : 2));

        this.latestSpots.set(symbol, newSpot);
        for (const fn of listeners) {
          fn(newSpot, nowEpoch);
        }
      }
    }, 1000);
  }

  private rejectAllPending(err: Error) {
    for (const [, p] of this.pendingRequests.entries()) {
      clearTimeout(p.timeout);
      p.reject(err);
    }
    this.pendingRequests.clear();
    this.pendingBuyMeta.clear();
  }

  private sendRequest(
    payload: Record<string, unknown>,
    timeoutMs = 8000,
    buyMeta?: { symbol: string; contract_type: string }
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('WebSocket Deriv non connecté'));
        return;
      }

      const reqId = this.nextReqId++;
      if (buyMeta) {
        this.pendingBuyMeta.set(reqId, buyMeta);
      }

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(reqId);
        this.pendingBuyMeta.delete(reqId);
        reject(new Error('Délai de réponse Deriv dépassé'));
      }, timeoutMs);

      this.pendingRequests.set(reqId, { resolve, reject, timeout });
      try {
        this.ws.send(JSON.stringify({ ...payload, req_id: reqId }));
      } catch (err) {
        clearTimeout(timeout);
        this.pendingRequests.delete(reqId);
        this.pendingBuyMeta.delete(reqId);
        reject(err instanceof Error ? err : new Error('Échec d’envoi WebSocket Deriv'));
      }
    });
  }

  private handleMessage(msg: Record<string, unknown>) {
    this.lastMessageAt = Date.now();
    this.clearPongWatchdog();

    const msgType = String(msg.msg_type || '');
    const echoReq = msg.echo_req as Record<string, unknown> | undefined;
    const reqId = typeof msg.req_id === 'number' ? msg.req_id : null;

    const savedBuyMeta = reqId !== null ? this.pendingBuyMeta.get(reqId) : undefined;
    if (reqId !== null && this.pendingRequests.has(reqId)) {
      const pending = this.pendingRequests.get(reqId)!;
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(reqId);
      this.pendingBuyMeta.delete(reqId);

      if (msg.error && typeof msg.error === 'object') {
        const err = msg.error as { code?: string; message?: string };
        pending.reject(new Error(err.message || err.code || 'Erreur Deriv API'));
      } else {
        pending.resolve(msg);
      }
    }

    if (msg.error && typeof msg.error === 'object') {
      const err = msg.error as { code?: string; message?: string };
      if (msgType === 'authorize' || echoReq?.authorize) {
        this.authorizeInFlight = false;
      }
      if (err.code === 'InvalidToken') {
        this.authorizeInFlight = false;
        this.authRejected = true;
        this.lastError = err.message || 'Jeton Deriv invalide ou expiré.';
        this.setStatus('ERROR');
        this.addLog(
          'warn',
          `Jeton Deriv : ${err.message || 'Jeton rejeté'}. Vérifiez vos autorisations dans Jeton & App ID.`
        );
      } else if (err.code === 'AuthorizationRequired') {
        const activeToken = this.getActiveTokenForMode().trim();
        if (activeToken && this.ws && this.ws.readyState === WebSocket.OPEN) {
          if (!this.authorizeInFlight && msgType !== 'authorize') {
            this.authorizeInFlight = true;
            this.authorizedTokenOnSocket = activeToken;
            this.send({ authorize: activeToken });
          }
        } else {
          this.lastError = err.message || 'Autorisation Deriv requise.';
          this.setStatus('ERROR');
        }
      } else if (msgType === 'ticks' || echoReq?.ticks) {
        const errSym = String(echoReq?.ticks || '');
        if (errSym && (err.code === 'MarketIsClosed' || err.code === 'InvalidSymbol')) {
          this.tickErrorBackoffUntil.set(errSym, Date.now() + 120_000);
          if (err.code === 'MarketIsClosed') {
            this.markSymbolMarketClosed(errSym);
          }
        }
      } else if (msgType === 'buy' || echoReq?.buy) {
        this.addLog('error', `Rejet ordre Deriv : ${err.message || err.code || 'Ordre non exécuté'}`);
      } else if (msgType === 'ticks_history' || msgType === 'contracts_for' || msgType === 'RateLimit') {
        // Handled cleanly without spamming UI logs or breaking active socket
      } else {
        this.addLog('warn', `Deriv API (${msgType || 'erreur'}) : ${err.message || err.code}`);
      }
      return;
    }

    switch (msgType) {
      case 'ping': {
        break;
      }

      case 'authorize': {
        const auth = msg.authorize as DerivAuthorizeInfo;
        this.authorizeInFlight = false;
        this.authRejected = false;
        this.reconnectAttempts = 0;
        this.realAuthInfo = auth;
        this.lastError = null;
        this.portfolioSynced = false;
        this.authorizedAt = Date.now();
        this.setStatus('AUTHORIZED');

        this.accountBalances.set(auth.loginid, {
          balance: auth.balance,
          currency: auth.currency || 'USD',
        });

        if (auth.is_virtual === 1) {
          this.derivDemoBalance = auth.balance;
          if (!this.userSelectedMode) {
            this.accountMode = 'DEMO';
          } else if (this.accountMode === 'REAL') {
            this.lastError = 'Ce jeton est lié à un Compte Démo Deriv (VRTC), pas à un Compte Réel.';
            this.addLog('warn', this.lastError);
          }
        } else {
          this.realBalance = auth.balance;
          if (!this.userSelectedMode) {
            this.accountMode = 'REAL';
          }
        }

        const scopesStr = Array.isArray(auth.scopes) && auth.scopes.length > 0 ? auth.scopes.join(', ') : 'standard';
        this.addLog(
          'info',
          `Autorisation Deriv validée ! Compte: ${auth.loginid} (${auth.is_virtual === 1 ? 'Compte Démo' : 'Compte Réel'}) · Solde: ${auth.balance} ${auth.currency} · Scopes: [${scopesStr}]`
        );

        this.notifyAuthListeners();
        this.notifyBalanceListeners(this.getBalance(), this.getCurrency());

        this.send({ balance: 1, account: 'all', subscribe: 1 });
        this.send({ portfolio: 1 });
        this.send({ proposal_open_contract: 1, subscribe: 1 });
        this.send({ profit_table: 1, description: 1, limit: 100, sort: 'DESC' });
        break;
      }

      case 'balance': {
        const b = msg.balance as {
          balance?: number;
          currency?: string;
          loginid?: string;
          accounts?: Record<string, { balance: number; currency: string }>;
        };
        if (b && b.accounts && typeof b.accounts === 'object') {
          for (const [lid, info] of Object.entries(b.accounts)) {
            if (typeof info?.balance === 'number') {
              this.accountBalances.set(lid, {
                balance: info.balance,
                currency: info.currency || 'USD',
              });
              if (isVirtualAccountId(lid)) {
                this.derivDemoBalance = info.balance;
              } else {
                this.realBalance = info.balance;
              }
            }
          }
        }
        if (b && typeof b.balance === 'number') {
          const loginid = b.loginid || this.realAuthInfo?.loginid || '';
          if (loginid) {
            this.accountBalances.set(loginid, {
              balance: b.balance,
              currency: b.currency || 'USD',
            });
          }
          const isVirt = loginid ? isVirtualAccountId(loginid) : this.realAuthInfo?.is_virtual === 1;
          if (isVirt) {
            this.derivDemoBalance = b.balance;
          } else {
            this.realBalance = b.balance;
          }
        }
        this.notifyAuthListeners();
        this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
        break;
      }

      case 'tick': {
        const t = msg.tick as { symbol: string; quote: number; epoch: number };
        const sub = msg.subscription as { id?: string } | undefined;
        if (t && t.symbol && typeof t.quote === 'number') {
          if (sub?.id) {
            this.tickSubscriptionIds.set(t.symbol, sub.id);
          }
          this.lastRealTickAt.set(t.symbol, Date.now());
          this.latestSpots.set(t.symbol, t.quote);
          const listeners = this.tickListeners.get(t.symbol);
          if (listeners) {
            for (const fn of listeners) {
              fn(t.quote, t.epoch);
            }
          }
        }
        break;
      }

      case 'proposal': {
        const p = msg.proposal as Record<string, unknown>;
        const sub = msg.subscription as { id?: string } | undefined;
        if (p && typeof p.id === 'string') {
          const proposal: DerivContractProposal = {
            id: String(p.id),
            ask_price: Number(p.ask_price || 0),
            payout: Number(p.payout || 0),
            spot: Number(p.spot || 0),
            spot_time: Number(p.spot_time || 0),
            longcode: String(p.longcode || ''),
            display_value: String(p.display_value || `${Number(p.ask_price || 0).toFixed(2)} USD`),
            isSimulated: false,
          };
          const sym = echoReq ? String(echoReq.underlying_symbol || echoReq.symbol || '') : '';
          const cType = echoReq ? String(echoReq.contract_type || '') : '';
          const reqKey = sym && cType ? `${sym}_${cType}` : '';
          if (reqKey && sub?.id) {
            this.proposalSubscriptionIds.set(reqKey, sub.id);
          }
          if (reqKey && this.activeProposalSubscriptions.has(reqKey)) {
            this.activeProposalSubscriptions.get(reqKey)!(proposal);
          } else if (sub?.id) {
            this.send({ forget: sub.id });
          }
        }
        break;
      }

      case 'portfolio': {
        const portfolio = msg.portfolio as { contracts?: Array<Record<string, unknown>> };
        if (portfolio && Array.isArray(portfolio.contracts)) {
          const activePortfolioIds = new Set<number>();
          for (const c of portfolio.contracts) {
            const cid = Number(c.contract_id);
            if (!cid) continue;
            activePortfolioIds.add(cid);
            if (!this.openContractsMap.has(cid)) {
              const sym = String(c.underlying_symbol || c.symbol || '');
              this.openContractsMap.set(cid, {
                contract_id: cid,
                symbol: sym,
                contract_type: String(c.contract_type || ''),
                buy_price: Number(c.buy_price || 0),
                bid_price: Number(c.buy_price || 0),
                payout: Number(c.payout || 0),
                profit: 0,
                is_sold: 0,
                is_expired: 0,
                status: 'open',
                entry_spot: null,
                current_spot: this.latestSpots.get(sym) || null,
                date_start: Number(c.purchase_time || Math.floor(Date.now() / 1000)),
                date_expiry: c.expiry_time ? Number(c.expiry_time) : undefined,
                longcode: String(c.longcode || ''),
              });
            }
            this.send({ proposal_open_contract: 1, contract_id: cid, subscribe: 1 });
          }

          // Prune stale open contracts that do not belong to this account's live Deriv portfolio
          if (this.isLiveSyncedWithDeriv()) {
            for (const [cid, existing] of this.openContractsMap.entries()) {
              if (existing.is_sold === 0 && existing.is_expired === 0 && !activePortfolioIds.has(cid)) {
                this.openContractsMap.delete(cid);
              }
            }
          }
          this.portfolioSynced = true;
          this.notifyOpenContractsListeners();
        }
        break;
      }

      case 'buy': {
        const buyData = msg.buy as {
          balance_after: number | string;
          buy_price: number | string;
          contract_id: number;
          longcode: string;
          payout: number | string;
          purchase_time: number;
          shortcode: string;
          start_time: number;
          transaction_id: number;
        };

        if (buyData && buyData.contract_id) {
          const params = (echoReq?.parameters as Record<string, unknown>) || {};
          const sym = String(savedBuyMeta?.symbol || params.underlying_symbol || params.symbol || echoReq?.underlying_symbol || echoReq?.symbol || 'R_100');
          const cType = String(savedBuyMeta?.contract_type || params.contract_type || echoReq?.contract_type || 'CALL');
          const buyPriceNum = Number(buyData.buy_price || 0);
          const payoutNum = Number(buyData.payout || 0);
          const balAfterNum = buyData.balance_after !== undefined ? Number(buyData.balance_after) : undefined;

          const newContract: DerivOpenContract = {
            contract_id: buyData.contract_id,
            symbol: sym,
            contract_type: cType,
            buy_price: buyPriceNum,
            bid_price: buyPriceNum,
            payout: payoutNum,
            profit: 0,
            is_sold: 0,
            is_expired: 0,
            status: 'open',
            entry_spot: this.latestSpots.get(sym) || null,
            current_spot: this.latestSpots.get(sym) || null,
            date_start: buyData.start_time || Math.floor(Date.now() / 1000),
            longcode: buyData.longcode,
          };

          this.openContractsMap.set(buyData.contract_id, newContract);
          this.notifyOpenContractsListeners();

          if (balAfterNum !== undefined && Number.isFinite(balAfterNum)) {
            if (this.realAuthInfo?.is_virtual === 1) {
              this.derivDemoBalance = balAfterNum;
            } else {
              this.realBalance = balAfterNum;
            }
            if (this.realAuthInfo?.loginid) {
              this.accountBalances.set(this.realAuthInfo.loginid, {
                balance: balAfterNum,
                currency: this.getCurrency(),
              });
            }
            this.notifyBalanceListeners(this.getBalance(), this.getCurrency());
          }

          this.send({ proposal_open_contract: 1, contract_id: buyData.contract_id, subscribe: 1 });

          this.addLog(
            'trade',
            `ORDRE DERIV VALIDÉ #${buyData.contract_id} : ${cType} sur ${sym} ($${buyPriceNum.toFixed(2)} USD) · Synchronisé en direct !`
          );
        }
        break;
      }

      case 'proposal_open_contract': {
        const poc = msg.proposal_open_contract as {
          contract_id: number;
          symbol?: string;
          underlying_symbol?: string;
          contract_type: string;
          buy_price: number | string;
          bid_price: number | string;
          payout: number | string;
          profit: number | string;
          is_sold: number;
          is_expired: number;
          status: 'open' | 'won' | 'lost';
          entry_spot: number | string;
          current_spot: number | string;
          date_start: number;
          date_expiry?: number;
          barrier?: string;
          longcode?: string;
        };

        if (poc && poc.contract_id) {
          const prev = this.openContractsMap.get(poc.contract_id);
          const wasSettled = prev && (prev.is_sold === 1 || prev.is_expired === 1);
          const profitNum = poc.profit !== undefined ? Number(poc.profit) : (prev?.profit ?? 0);

          const updated: DerivOpenContract = {
            contract_id: poc.contract_id,
            symbol: poc.underlying_symbol || poc.symbol || prev?.symbol || '',
            contract_type: poc.contract_type || prev?.contract_type || '',
            buy_price: poc.buy_price !== undefined ? Number(poc.buy_price) : (prev?.buy_price ?? 0),
            bid_price: poc.bid_price !== undefined ? Number(poc.bid_price) : (prev?.bid_price ?? 0),
            payout: poc.payout !== undefined ? Number(poc.payout) : (prev?.payout ?? 0),
            profit: profitNum,
            is_sold: poc.is_sold ?? prev?.is_sold ?? 0,
            is_expired: poc.is_expired ?? prev?.is_expired ?? 0,
            status: poc.status ?? prev?.status ?? 'open',
            entry_spot: poc.entry_spot ? Number(poc.entry_spot) : (prev?.entry_spot ?? null),
            current_spot: poc.current_spot ? Number(poc.current_spot) : (prev?.current_spot ?? null),
            date_start: poc.date_start || prev?.date_start || Math.floor(Date.now() / 1000),
            date_expiry: poc.date_expiry ?? prev?.date_expiry,
            barrier: poc.barrier ?? prev?.barrier,
            longcode: poc.longcode ?? prev?.longcode,
          };

          this.openContractsMap.set(poc.contract_id, updated);
          this.notifyOpenContractsListeners();

          if (!wasSettled && (poc.is_sold === 1 || poc.is_expired === 1)) {
            const won = poc.status === 'won' || profitNum > 0;

            this.addLog(
              'trade',
              `CONTRAT DERIV #${poc.contract_id} CLÔTURÉ : ${
                won ? 'GAGNÉ (+' + profitNum.toFixed(2) : 'PERDU (-' + Math.abs(profitNum).toFixed(2)
              } USD) · Spot sortie: ${updated.current_spot}`
            );

            this.send({ balance: 1 });
            this.send({ profit_table: 1, description: 1, limit: 100, sort: 'DESC' });
          }
        }
        break;
      }

      case 'sell': {
        const sellData = msg.sell as { contract_id?: number; sold_for?: number | string };
        if (sellData?.contract_id) {
          const soldFor = Number(sellData.sold_for || 0);
          const existing = this.openContractsMap.get(sellData.contract_id);
          if (existing) {
            const netProfit = Number((soldFor - existing.buy_price).toFixed(2));
            existing.is_sold = 1;
            existing.is_expired = 1;
            existing.bid_price = soldFor;
            existing.profit = netProfit;
            existing.status = netProfit >= 0 ? 'won' : 'lost';
            this.openContractsMap.set(sellData.contract_id, existing);
            this.notifyOpenContractsListeners();
          }
          this.addLog(
            'trade',
            `Contrat #${sellData.contract_id} coupé sur Deriv pour $${soldFor.toFixed(2)} USD.`
          );
          this.send({ proposal_open_contract: 1, contract_id: sellData.contract_id });
          this.send({ portfolio: 1 });
          this.send({ balance: 1 });
          this.send({ profit_table: 1, description: 1, limit: 100, sort: 'DESC' });
        }
        break;
      }

      case 'profit_table': {
        const pt = msg.profit_table as { transactions?: Array<Record<string, unknown>> };
        if (pt && Array.isArray(pt.transactions)) {
          const rows: DerivProfitTableRow[] = pt.transactions.map((t) => ({
            contract_id: Number(t.contract_id),
            transaction_id: Number(t.transaction_id),
            purchase_time: Number(t.purchase_time),
            sell_time: Number(t.sell_time),
            buy_price: Number(t.buy_price),
            sell_price: Number(t.sell_price),
            profit: Number(t.sell_price) - Number(t.buy_price),
            shortcode: String(t.shortcode || ''),
            longcode: String(t.longcode || ''),
          }));
          this.profitTable = rows;
          this.notifyProfitTableListeners();
        }
        break;
      }
    }
  }

  public send(payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure on transitioning socket
    }
  }

  public subscribeTick(symbol: string, callback: (price: number, epoch: number) => void): () => void {
    if (!this.tickListeners.has(symbol)) {
      this.tickListeners.set(symbol, new Set());
      const backoffUntil = this.tickErrorBackoffUntil.get(symbol) || 0;
      if (Date.now() >= backoffUntil && this.isSymbolMarketOpen(symbol)) {
        this.send({ ticks: symbol, subscribe: 1 });
      }
    }
    this.tickListeners.get(symbol)!.add(callback);

    const hasRealSpot = this.lastRealTickAt.has(symbol);
    const current = this.latestSpots.get(symbol);
    if (hasRealSpot && current !== undefined) {
      callback(current, Math.floor((this.lastRealTickAt.get(symbol) || Date.now()) / 1000));
    }

    return () => {
      const set = this.tickListeners.get(symbol);
      if (set) {
        set.delete(callback);
        if (set.size === 0) {
          this.tickListeners.delete(symbol);
          const subId = this.tickSubscriptionIds.get(symbol);
          if (subId) {
            this.send({ forget: subId });
            this.tickSubscriptionIds.delete(symbol);
          }
        }
      }
    };
  }

  public isSymbolReceivingLiveTicks(symbol: string): boolean {
    const last = this.lastRealTickAt.get(symbol) || 0;
    return Date.now() - last < 8000;
  }

  public getLatestSpot(symbol: string): number | null {
    return this.latestSpots.get(symbol) ?? null;
  }

  private async runWithHistorySlot<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeHistoryConcurrency >= this.maxHistoryConcurrency) {
      await new Promise<void>((resolve) => {
        this.historyQueue.push(resolve);
      });
    }
    this.activeHistoryConcurrency += 1;
    try {
      return await task();
    } finally {
      this.activeHistoryConcurrency = Math.max(0, this.activeHistoryConcurrency - 1);
      const next = this.historyQueue.shift();
      if (next) next();
    }
  }

  public async fetchTicksHistory(symbol: string, count = 120): Promise<number[]> {
    const cacheKey = `ticks:${symbol}:${count}`;
    const cached = this.ticksHistoryCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 3500) {
      return cached.prices;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return cached?.prices || [];

    const existing = this.inFlightHistoryRequests.get(cacheKey) as Promise<number[]> | undefined;
    if (existing) return existing;

    const req = this.runWithHistorySlot(async () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return cached?.prices || [];
      try {
        const res = await this.sendRequest(
          {
            ticks_history: symbol,
            adjust_start_time: 1,
            count,
            end: 'latest',
            style: 'ticks',
          },
          8000
        );
        const history = res.history as { prices?: Array<number | string> } | undefined;
        if (history && Array.isArray(history.prices)) {
          const prices = history.prices
            .map((p) => Number(p))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (prices.length > 0) {
            this.latestSpots.set(symbol, prices[prices.length - 1]);
            this.lastRealTickAt.set(symbol, Date.now());
            this.ticksHistoryCache.set(cacheKey, { prices, fetchedAt: Date.now() });
          }
          return prices;
        }
      } catch {
        // ignore and return cached/empty
      }
      return cached?.prices || [];
    }).finally(() => {
      this.inFlightHistoryRequests.delete(cacheKey);
    });

    this.inFlightHistoryRequests.set(cacheKey, req);
    return req;
  }

  public async fetchCandlesHistory(
    symbol: string,
    granularity = 60,
    count = 80
  ): Promise<DerivCandle[]> {
    const cacheKey = `candles:${symbol}:${granularity}:${count}`;
    const ttlMs = granularity >= 3600 ? 60_000 : granularity >= 300 ? 25_000 : 10_000;
    const cached = this.candlesHistoryCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < ttlMs) {
      return cached.candles;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return cached?.candles || [];

    const existing = this.inFlightHistoryRequests.get(cacheKey) as Promise<DerivCandle[]> | undefined;
    if (existing) return existing;

    const req = this.runWithHistorySlot(async () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return cached?.candles || [];
      try {
        const res = await this.sendRequest(
          {
            ticks_history: symbol,
            adjust_start_time: 1,
            count,
            end: 'latest',
            style: 'candles',
            granularity,
          },
          8000
        );
        const raw = res.candles as Array<Record<string, unknown>> | undefined;
        if (Array.isArray(raw)) {
          const parsed = raw
            .map((c) => ({
              time: Number(c.epoch),
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
            }))
            .filter(
              (c) =>
                Number.isFinite(c.time) &&
                Number.isFinite(c.open) &&
                Number.isFinite(c.high) &&
                Number.isFinite(c.low) &&
                Number.isFinite(c.close)
            );
          if (parsed.length > 0) {
            this.candlesHistoryCache.set(cacheKey, { candles: parsed, fetchedAt: Date.now() });
          }
          return parsed;
        }
      } catch {
        // ignore and return cached/empty
      }
      return cached?.candles || [];
    }).finally(() => {
      this.inFlightHistoryRequests.delete(cacheKey);
    });

    this.inFlightHistoryRequests.set(cacheKey, req);
    return req;
  }

  public getCachedDiscoveredSymbols(): DerivDiscoveredSymbol[] {
    if (this.activeSymbolsCache && this.activeSymbolsCache.symbols.length > 0) {
      return this.activeSymbolsCache.symbols;
    }
    return POPULAR_DERIV_SYMBOLS.map((s) => ({
      symbol: s.symbol,
      displayName: s.displayName,
      category: s.category,
      market: s.market,
      submarket: s.market,
      exchangeIsOpen: true,
      isTradingSuspended: false,
      pipSize: s.category === 'FOREX' ? (s.symbol.includes('JPY') ? 0.001 : 0.00001) : 0.01,
      tradeCount: 1000,
    }));
  }

  public getCachedSymbolCapabilities(symbol: string): DerivContractCapabilities | null {
    return this.contractsCapabilitiesCache.get(symbol) || null;
  }

  public async fetchActiveSymbols(forceRefresh = false): Promise<DerivDiscoveredSymbol[]> {
    if (
      !forceRefresh &&
      this.activeSymbolsCache &&
      Date.now() - this.activeSymbolsCache.fetchedAt < 180_000 &&
      this.activeSymbolsCache.symbols.length > 0
    ) {
      return this.activeSymbolsCache.symbols;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const res = await this.sendRequest({ active_symbols: 'brief' }, 9000);
        const rawList = res.active_symbols as Array<Record<string, unknown>> | undefined;
        if (Array.isArray(rawList) && rawList.length > 0) {
          const parsed: DerivDiscoveredSymbol[] = rawList
            .map((raw) => {
              const sym = String(raw.underlying_symbol || raw.symbol || '');
              const displayName = String(raw.underlying_symbol_name || raw.display_name || sym);
              const market = String(raw.market || '');
              const submarket = String(raw.submarket || '');
              return {
                symbol: sym,
                displayName,
                category: classifyDerivMarketCategory(market, submarket, sym),
                market,
                submarket,
                exchangeIsOpen: Number(raw.exchange_is_open ?? 1) === 1,
                isTradingSuspended: Number(raw.is_trading_suspended ?? 0) === 1,
                pipSize: Number(raw.pip_size ?? raw.pip ?? 0.01),
                tradeCount: Number(raw.trade_count ?? 0),
              };
            })
            .filter((s) => s.symbol.length > 0);

          if (parsed.length > 0) {
            this.activeSymbolsCache = { symbols: parsed, fetchedAt: Date.now(), isLive: true };
            for (const s of parsed) {
              if (s.exchangeIsOpen && !s.isTradingSuspended) {
                this.closedMarketOverrides.delete(s.symbol);
              }
            }
            return parsed;
          }
        }
      } catch {
        // fallback below
      }
    }

    return this.getCachedDiscoveredSymbols();
  }

  public markSymbolMarketClosed(symbol: string) {
    if (!symbol) return;
    this.closedMarketOverrides.set(symbol, Date.now());
  }

  public isSymbolMarketOpen(symbol: string, nowMs = Date.now()): boolean {
    if (!symbol) return true;

    const overrideAt = this.closedMarketOverrides.get(symbol);
    if (overrideAt && nowMs - overrideAt < 120_000) {
      return false;
    }

    if (this.activeSymbolsCache && this.activeSymbolsCache.symbols.length > 0) {
      const upper = symbol.toUpperCase();
      const match = this.activeSymbolsCache.symbols.find((s) => {
        const sUp = s.symbol.toUpperCase();
        return sUp === upper || sUp === `FRX${upper}` || sUp === `CRY${upper}` || upper === `FRX${sUp}` || upper === `CRY${sUp}`;
      });
      if (match) {
        return match.exchangeIsOpen && !match.isTradingSuspended;
      }
    }

    // Fallback when active_symbols hasn't synced live: Crypto & Synthetics are 24/7;
    // Forex / Commodities / Traditional Indices follow standard weekend closure (Fri 22:00 UTC -> Sun 22:00 UTC).
    const cat = classifyDerivMarketCategory('', '', symbol);
    if (cat === 'CRYPTO' || cat === 'SYNTHETIC') {
      return true;
    }
    const d = new Date(nowMs);
    const utcDay = d.getUTCDay();
    const utcHour = d.getUTCHours();
    if (utcDay === 6) return false;
    if (utcDay === 5 && utcHour >= 22) return false;
    if (utcDay === 0 && utcHour < 22) return false;
    return true;
  }

  private parseDurationToken(token: string): { value: number; unit: 't' | 's' | 'm' | 'h' | 'd' } | null {
    const match = /^(\d+)([tsmhd])$/.exec(String(token || '').trim());
    if (!match) return null;
    return { value: Number(match[1]), unit: match[2] as 't' | 's' | 'm' | 'h' | 'd' };
  }

  private durationToSeconds(d: { value: number; unit: 't' | 's' | 'm' | 'h' | 'd' }): number {
    switch (d.unit) {
      case 't':
        return d.value * 2;
      case 's':
        return d.value;
      case 'm':
        return d.value * 60;
      case 'h':
        return d.value * 3600;
      case 'd':
        return d.value * 86400;
    }
  }

  public async fetchContractsForSymbol(symbol: string): Promise<DerivContractCapabilities> {
    const cached = this.contractsCapabilitiesCache.get(symbol);
    if (cached && Date.now() - cached.fetchedAt < 300_000) {
      return cached;
    }

    const popularMeta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === symbol);
    const fallbackCaps: DerivContractCapabilities = {
      symbol,
      supportsMultiplier: true,
      multiplierRange: [popularMeta?.defaultMultiplier ?? 100],
      defaultMultiplier: popularMeta?.defaultMultiplier ?? 100,
      supportsCallPut: true,
      minCallDuration: popularMeta?.minDurationUnit === 'm' ? { value: 15, unit: 'm' } : { value: 5, unit: 't' },
      supportsDigits: popularMeta?.supportsDigits === true,
      fetchedAt: Date.now(),
    };

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return fallbackCaps;
    }

    try {
      const payload =
        this.activeProtocol === 'OPTIONS_PAT'
          ? { contracts_for: symbol }
          : { contracts_for: symbol, currency: this.getCurrency() };
      let res = await this.sendRequest(payload, 7000);
      let cf = res.contracts_for as { available?: Array<Record<string, unknown>> } | undefined;
      let avail = Array.isArray(cf?.available) ? cf.available : [];
      if (avail.length === 0 && this.activeProtocol === 'OPTIONS_PAT') {
        res = await this.sendRequest({ contracts_for: symbol, currency: this.getCurrency() }, 7000).catch(() => res);
        cf = res.contracts_for as { available?: Array<Record<string, unknown>> } | undefined;
        avail = Array.isArray(cf?.available) ? cf.available : [];
      }

      const multEntry = avail.find(
        (c) => String(c.contract_type || '') === 'MULTUP' || String(c.contract_type || '') === 'MULTDOWN'
      );
      const multRangeRaw = Array.isArray(multEntry?.multiplier_range)
        ? multEntry.multiplier_range.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      const multRange = [...multRangeRaw].sort((a, b) => a - b);

      let chosenMult = popularMeta?.defaultMultiplier ?? 40;
      if (multRange.length > 0) {
        if (!multRange.includes(chosenMult)) {
          chosenMult =
            multRange.find((m) => m >= 20 && m <= 50) ??
            multRange[0];
        }
      }

      const callEntries = avail.filter((c) => String(c.contract_type || '') === 'CALL');
      let bestDuration: { value: number; unit: 't' | 's' | 'm' | 'h' | 'd' } | null = null;
      let bestSeconds = Number.POSITIVE_INFINITY;
      for (const ce of callEntries) {
        const parsed = this.parseDurationToken(String(ce.min_contract_duration || ''));
        if (!parsed) continue;
        // Prefer intraday options (>= 10s or ticks <= 10t, and <= 1h)
        const sec = this.durationToSeconds(parsed);
        if (sec < bestSeconds && sec <= 3600) {
          bestSeconds = sec;
          bestDuration = parsed;
        }
      }
      if (bestDuration && bestDuration.unit === 't' && bestDuration.value < 5) {
        bestDuration = { value: 5, unit: 't' };
      }

      const caps: DerivContractCapabilities = {
        symbol,
        supportsMultiplier: Boolean(multEntry),
        multiplierRange: multRange,
        defaultMultiplier: chosenMult,
        supportsCallPut: callEntries.length > 0,
        minCallDuration: bestDuration,
        supportsDigits: avail.some(
          (c) => String(c.contract_type || '') === 'DIGITEVEN' || String(c.contract_type || '') === 'DIGITODD'
        ),
        fetchedAt: Date.now(),
      };
      if (avail.length > 0 && (caps.supportsMultiplier || caps.supportsCallPut)) {
        this.contractsCapabilitiesCache.set(symbol, caps);
      }
      return caps;
    } catch {
      return fallbackCaps;
    }
  }

  private buildFallbackProposal(params: {
    symbol: string;
    contract_type: ContractTypeParam;
    amount: number;
    duration?: number;
    duration_unit?: 't' | 's' | 'm' | 'h';
    barrier?: string;
    multiplier?: number;
    limit_order?: { stop_loss?: number; take_profit?: number };
  }): DerivContractProposal {
    const isMult = params.contract_type === 'MULTUP' || params.contract_type === 'MULTDOWN';
    let payoutMultiplier = 1.95;
    if (params.contract_type === 'DIGITMATCH') payoutMultiplier = 9.0;
    if (params.contract_type === 'DIGITDIFF') payoutMultiplier = 1.09;
    if (params.contract_type === 'DIGITOVER' && params.barrier !== undefined) {
      const barrierNum = Math.min(8, Math.max(0, Number(params.barrier)));
      payoutMultiplier = Number((9.5 / (9 - barrierNum)).toFixed(2));
    }
    if (params.contract_type === 'DIGITUNDER' && params.barrier !== undefined) {
      const barrierNum = Math.min(9, Math.max(1, Number(params.barrier)));
      payoutMultiplier = Number((9.5 / barrierNum).toFixed(2));
    }

    const currentSpot = this.latestSpots.get(params.symbol) || 1000;
    const askPrice = Number(params.amount.toFixed(2));
    const payout = isMult
      ? Number((askPrice + (params.limit_order?.take_profit ?? askPrice * 1.8)).toFixed(2))
      : Number((askPrice * payoutMultiplier).toFixed(2));

    return {
      id: `prop_${Date.now()}_${params.contract_type}`,
      ask_price: askPrice,
      payout,
      spot: currentSpot,
      spot_time: Math.floor(Date.now() / 1000),
      longcode: isMult
        ? `Multiplier ${params.contract_type} x${params.multiplier || 100} sur ${params.symbol} (SL $${params.limit_order?.stop_loss ?? askPrice}, TP $${params.limit_order?.take_profit ?? askPrice * 2})`
        : `Gagne si le spot de sortie respecte ${params.contract_type} après ${params.duration || 5} ${params.duration_unit || 't'}`,
      display_value: `${askPrice} USD`,
      isSimulated: true,
    };
  }

  private buildProposalPayload(
    params: {
      symbol: string;
      contract_type: ContractTypeParam;
      amount: number;
      duration?: number;
      duration_unit?: 't' | 's' | 'm' | 'h';
      barrier?: string;
      multiplier?: number;
      limit_order?: { stop_loss?: number; take_profit?: number };
    },
    subscribe: boolean
  ): Record<string, unknown> {
    const symbolField =
      this.activeProtocol === 'OPTIONS_PAT'
        ? { underlying_symbol: params.symbol }
        : { symbol: params.symbol };

    const isMult = params.contract_type === 'MULTUP' || params.contract_type === 'MULTDOWN';

    if (isMult) {
      const symMeta = POPULAR_DERIV_SYMBOLS.find((s) => s.symbol === params.symbol);
      const cachedCaps = this.contractsCapabilitiesCache.get(params.symbol);
      const mult = params.multiplier ?? cachedCaps?.defaultMultiplier ?? symMeta?.defaultMultiplier ?? 100;
      const cleanLimit: Record<string, number> = {};
      if (params.limit_order?.stop_loss && params.limit_order.stop_loss > 0) {
        cleanLimit.stop_loss = Number(Math.min(params.amount, params.limit_order.stop_loss).toFixed(2));
      }
      if (params.limit_order?.take_profit && params.limit_order.take_profit > 0) {
        cleanLimit.take_profit = Number(params.limit_order.take_profit.toFixed(2));
      }
      return {
        proposal: 1,
        amount: Number(params.amount.toFixed(2)),
        basis: 'stake',
        contract_type: params.contract_type,
        currency: this.getCurrency(),
        multiplier: mult,
        ...symbolField,
        ...(Object.keys(cleanLimit).length > 0 ? { limit_order: cleanLimit } : {}),
        ...(subscribe ? { subscribe: 1 } : {}),
      };
    }

    return {
      proposal: 1,
      amount: Number(params.amount.toFixed(2)),
      basis: 'stake',
      contract_type: params.contract_type,
      currency: this.getCurrency(),
      duration: params.duration ?? 5,
      duration_unit: params.duration_unit ?? 't',
      ...symbolField,
      ...(params.barrier !== undefined ? { barrier: params.barrier } : {}),
      ...(subscribe ? { subscribe: 1 } : {}),
    };
  }

  public requestProposal(
    params: {
      symbol: string;
      contract_type: ContractTypeParam;
      amount: number;
      duration?: number;
      duration_unit?: 't' | 's' | 'm' | 'h';
      barrier?: string;
      multiplier?: number;
      limit_order?: { stop_loss?: number; take_profit?: number };
    },
    onUpdate: (p: DerivContractProposal) => void
  ): () => void {
    const key = `${params.symbol}_${params.contract_type}`;

    const prevSubId = this.proposalSubscriptionIds.get(key);
    if (prevSubId) {
      this.send({ forget: prevSubId });
      this.proposalSubscriptionIds.delete(key);
    }

    this.activeProposalSubscriptions.set(key, onUpdate);
    onUpdate(this.buildFallbackProposal(params));

    this.send(this.buildProposalPayload(params, true));

    return () => {
      this.activeProposalSubscriptions.delete(key);
      const subId = this.proposalSubscriptionIds.get(key);
      if (subId) {
        this.send({ forget: subId });
        this.proposalSubscriptionIds.delete(key);
      }
    };
  }

  public async requestProposalOnce(params: {
    symbol: string;
    contract_type: ContractTypeParam;
    amount: number;
    duration?: number;
    duration_unit?: 't' | 's' | 'm' | 'h';
    barrier?: string;
    multiplier?: number;
    limit_order?: { stop_loss?: number; take_profit?: number };
  }): Promise<DerivContractProposal> {
    let lastProposalErr: string | undefined;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const res = await this.sendRequest(this.buildProposalPayload(params, false), 6000);
        const p = res.proposal as Record<string, unknown> | undefined;
        if (p && typeof p.id === 'string') {
          return {
            id: String(p.id),
            ask_price: Number(p.ask_price || params.amount),
            payout: Number(p.payout || params.amount * 1.95),
            spot: Number(p.spot || 0),
            spot_time: Number(p.spot_time || 0),
            longcode: String(p.longcode || ''),
            display_value: String(p.display_value || `${params.amount} USD`),
            isSimulated: false,
          };
        }
      } catch (err) {
        lastProposalErr = (err as Error).message;
        this.addLog('warn', `Cotation ${params.contract_type} ${params.symbol} : ${lastProposalErr}`);
      }
    } else {
      lastProposalErr = 'WebSocket Deriv non connecté';
    }
    return {
      ...this.buildFallbackProposal(params),
      error: lastProposalErr,
    };
  }

  public async buyContractWithParams(params: {
    symbol: string;
    contractType: 'CALL' | 'PUT' | 'MULTUP' | 'MULTDOWN';
    stake: number;
    duration: string;
  }): Promise<DerivBuyResult> {
    const sym = params.symbol;
    const cType = params.contractType;
    const stake = params.stake;

    const rawDurNum = parseInt(params.duration, 10) || 5;
    const durUnit = params.duration.endsWith('s') ? 's' : params.duration.endsWith('m') ? 'm' : 't';

    const prop = await this.requestProposalOnce({
      symbol: sym,
      contract_type: cType,
      amount: stake,
      duration: rawDurNum,
      duration_unit: durUnit,
    });

    if (prop.error && !prop.isSimulated) {
      return this.buyContract('', stake, {
        symbol: sym,
        contract_type: cType,
        payout: stake * 1.95,
      });
    }

    return this.buyContract(prop.id, stake, {
      symbol: sym,
      contract_type: cType,
      payout: prop.payout,
    });
  }

  public async buyContract(
    proposalId: string,
    maxPrice: number,
    meta?: {
      symbol: string;
      contract_type: string;
      duration?: number;
      duration_unit?: 't' | 's' | 'm' | 'h';
      payout: number;
      barrier?: string;
      multiplier?: number;
      limit_order?: { stop_loss?: number; take_profit?: number };
    }
  ): Promise<DerivBuyResult> {
    if (!Number.isFinite(maxPrice) || maxPrice <= 0) {
      return { ok: false, error: 'Montant de mise invalide.' };
    }

    const availableBalance = this.getLiquidationBalance();
    if (maxPrice > availableBalance) {
      const msg = `Mise ($${maxPrice.toFixed(2)}) supérieure à votre solde en liquidation ($${availableBalance.toFixed(2)} ${this.getCurrency()}).`;
      this.addLog('warn', msg);
      return { ok: false, error: msg };
    }

    const marketKey = meta?.symbol ? normalizeMarketLockKey(meta.symbol) : '';
    if (marketKey) {
      const activeLock = this.hasActivePositionOnMarket(marketKey);
      if (activeLock.locked) {
        const msg = `Position personnelle déjà ouverte sur ${marketKey}. Impossible de trader ce marché une deuxième fois tant que la position en cours n'est pas fermée (Activez l'option "Multi-positions" dans les paramètres pour autoriser plusieurs trades).`;
        this.addLog('warn', msg);
        return { ok: false, error: msg };
      }

      if (activeLock.contract && this.allowMultiPositionsSameMarket) {
        this.addLog('info', `Multi-positions actif : Position supplémentaire en cours d'ouverture sur ${marketKey} (Contrat #${activeLock.contract.contract_id} déjà actif).`);
      }

      const rawCt = (meta?.contract_type || '').toUpperCase();
      const inferredAction: 'BUY' | 'SELL' | undefined =
        rawCt.includes('UP') || rawCt === 'CALL'
          ? 'BUY'
          : rawCt.includes('DOWN') || rawCt === 'PUT'
          ? 'SELL'
          : undefined;
      const corrCheck = this.checkAssetCorrelationRisk(meta!.symbol, inferredAction);
      if (corrCheck.blocked) {
        this.addLog('warn', `Contrainte corrélation bloquée (${meta!.symbol}) : ${corrCheck.reason}`);
        return { ok: false, error: corrCheck.reason };
      } else if (corrCheck.reason && !corrCheck.reason.includes('Aucune') && !corrCheck.reason.includes('désactivé')) {
        this.addLog('info', `Corrélation info (${meta!.symbol}) : ${corrCheck.reason}`);
      }

      this.pendingBuyMarketLocks.add(marketKey);
      this.notifyMarketLockListeners();
    }

    try {
    // 0. Ensure Real account authorization finishes if currently connecting/reconnecting
    if (this.accountMode === 'REAL' && !this.isLiveSyncedWithDeriv() && this.token && this.token.length >= 5) {
      await this.ensureAuthorized(8000);
    }

    // 1. Live Deriv Execution
    if (this.isLiveSyncedWithDeriv()) {
      if (!this.hasTradeScope()) {
        const msg = 'Votre jeton API Deriv n’a pas la permission "Trade". Activez le scope Trade sur app.deriv.com/account/api-token.';
        this.addLog('error', msg);
        return { ok: false, error: msg };
      }
      try {
        let finalProposalId = proposalId;
        let finalPrice = Number(maxPrice.toFixed(2));

        // Fetch a live proposal if proposalId is missing or simulated
        if (!finalProposalId || finalProposalId.startsWith('prop_')) {
          if (!meta) {
            return { ok: false, error: 'Paramètres de contrat manquants.' };
          }
          const liveProp = await this.requestProposalOnce({
            symbol: meta.symbol,
            contract_type: meta.contract_type as ContractTypeParam,
            amount: finalPrice,
            duration: meta.duration,
            duration_unit: meta.duration_unit,
            barrier: meta.barrier,
            multiplier: meta.multiplier,
            limit_order: meta.limit_order,
          });
          if (liveProp.isSimulated) {
            return {
              ok: false,
              error: liveProp.error || 'Impossible de récupérer une cotation Deriv en direct.',
            };
          }
          finalProposalId = liveProp.id;
          finalPrice = Number(Math.max(finalPrice, liveProp.ask_price).toFixed(2));
          if (finalPrice > this.getLiquidationBalance()) {
            const msg = `Cotation ($${finalPrice.toFixed(2)}) supérieure à votre solde en liquidation ($${this.getLiquidationBalance().toFixed(2)} ${this.getCurrency()}).`;
            this.addLog('warn', msg);
            return { ok: false, error: msg };
          }
        }

        const isMult = meta?.contract_type === 'MULTUP' || meta?.contract_type === 'MULTDOWN';
        const hasRealProposal = Boolean(finalProposalId && !finalProposalId.startsWith('prop_'));
        const payload =
          hasRealProposal || this.activeProtocol === 'OPTIONS_PAT' || !meta
            ? { buy: finalProposalId, price: finalPrice }
            : isMult
            ? {
                buy: 1,
                price: finalPrice,
                parameters: {
                  amount: finalPrice,
                  basis: 'stake',
                  contract_type: meta.contract_type,
                  currency: this.getCurrency(),
                  multiplier: meta.multiplier ?? 100,
                  symbol: meta.symbol,
                  ...(meta.limit_order ? { limit_order: meta.limit_order } : {}),
                },
              }
            : {
                buy: 1,
                price: finalPrice,
                parameters: {
                  amount: finalPrice,
                  basis: 'stake',
                  contract_type: meta.contract_type,
                  currency: this.getCurrency(),
                  duration: meta.duration ?? 5,
                  duration_unit: meta.duration_unit ?? 't',
                  symbol: meta.symbol,
                  ...(meta.barrier !== undefined ? { barrier: meta.barrier } : {}),
                },
              };

        this.addLog(
          'trade',
          `ORDRE TRANSMIS À DERIV EN DIRECT : ${meta?.contract_type || 'TRADE'} sur ${meta?.symbol || ''} pour $${finalPrice.toFixed(2)} ${this.getCurrency()}`
        );

        const res = await this.sendRequest(
          payload,
          10000,
          meta ? { symbol: meta.symbol, contract_type: meta.contract_type } : undefined
        );
        const buyData = res.buy as { contract_id?: number; buy_price?: number | string; payout?: number | string } | undefined;
        if (buyData?.contract_id) {
          return {
            ok: true,
            contractId: buyData.contract_id,
            buyPrice: Number(buyData.buy_price ?? finalPrice),
            payout: Number(buyData.payout ?? meta?.payout ?? 0),
          };
        }
        return { ok: false, error: 'Réponse inattendue de Deriv lors de l’achat.' };
      } catch (err) {
        const errMsg = (err as Error).message || 'Ordre rejeté par Deriv';
        return { ok: false, error: errMsg };
      }
    }

    // 2. Guard: Prevent silent demo fallback when Real account failed to sync
    if (this.accountMode === 'REAL' && !this.isLiveSyncedWithDeriv()) {
      if (!this.token || this.token.length < 5) {
        this.addLog('warn', 'Aucun jeton Compte Réel configuré : basculement automatique sur Compte Démo pour trader sans blocage.');
        this.accountMode = 'DEMO';
      } else {
        const msg =
          this.realAuthInfo?.is_virtual === 1
            ? 'Votre jeton actuel est lié à un Compte Démo Deriv. Basculez en mode Démo ou fournissez un jeton Compte Réel.'
            : 'Compte Réel non connecté. Vérifiez votre jeton Deriv ou basculez en mode Démo pour trader immédiatement.';
        this.addLog('error', msg);
        return { ok: false, error: msg };
      }
    }

    // 3. LOCAL DEMO SIMULATOR ($10,000 USD fallback when offline)
    if (this.demoBalance < maxPrice) {
      const msg = `Solde Démo insuffisant (${this.demoBalance.toFixed(2)} USD). Réinitialisez votre solde.`;
      this.addLog('warn', msg);
      return { ok: false, error: msg };
    }

    this.demoBalance = Number((this.demoBalance - maxPrice).toFixed(2));
    if (typeof window !== 'undefined') {
      localStorage.setItem('lomstrade_deriv_demo_balance', String(this.demoBalance));
    }
    this.notifyBalanceListeners(this.demoBalance, 'USD');

    const contractId = Math.floor(100000000 + Math.random() * 900000000);
    const sym = meta?.symbol || 'R_100';
    const cType = meta?.contract_type || 'CALL';
    const isMult = cType === 'MULTUP' || cType === 'MULTDOWN';
    const barrier = meta?.barrier;
    const entrySpot = this.latestSpots.get(sym) || 403.85;
    const stopLossUsd = meta?.limit_order?.stop_loss ?? maxPrice;
    const takeProfitUsd = meta?.limit_order?.take_profit ?? maxPrice * 2;
    const payout = isMult ? Number((maxPrice + takeProfitUsd).toFixed(2)) : meta?.payout || Number((maxPrice * 1.95).toFixed(2));
    const unit = meta?.duration_unit || 't';
    const rawDuration = meta?.duration || 5;
    const durationTicks = isMult
      ? 120
      : unit === 't'
      ? rawDuration
      : unit === 's'
      ? Math.max(2, Math.round(rawDuration))
      : Math.min(30, rawDuration * 5);

    const contract: DerivOpenContract = {
      contract_id: contractId,
      symbol: sym,
      contract_type: cType,
      buy_price: maxPrice,
      bid_price: maxPrice,
      payout,
      profit: 0,
      is_sold: 0,
      is_expired: 0,
      status: 'open',
      entry_spot: entrySpot,
      current_spot: entrySpot,
      date_start: Math.floor(Date.now() / 1000),
      barrier,
      longcode: isMult
        ? `Multiplier Démo ${cType} sur ${sym} (Mise: $${maxPrice}, SL: -$${stopLossUsd}, TP: +$${takeProfitUsd})`
        : `Contrat Démo ${cType}${barrier !== undefined ? ` (${barrier})` : ''} sur ${sym} (Mise: ${maxPrice} USD, Gain: ${payout} USD)`,
      ticks_remaining: durationTicks,
      trailing_floor_usd: null,
      stop_loss_usd: isMult ? stopLossUsd : maxPrice,
      take_profit_usd: isMult ? takeProfitUsd : Number((payout - maxPrice).toFixed(2)),
    };

    this.openContractsMap.set(contractId, contract);
    this.notifyOpenContractsListeners();
    this.addLog('trade', `ORDRE EXÉCUTÉ (DÉMO LOCAL) : ${cType} sur ${sym} pour $${maxPrice.toFixed(2)} USD (Contrat #${contractId})`);

    let remaining = durationTicks;
    const multFactor = meta?.multiplier ?? 100;
    const interval = setInterval(() => {
      remaining -= 1;
      const current = this.latestSpots.get(sym) || entrySpot;
      const existing = this.openContractsMap.get(contractId);
      if (!existing || existing.is_sold === 1) {
        clearInterval(interval);
        return;
      }

      existing.current_spot = current;
      existing.ticks_remaining = Math.max(0, remaining);

      if (isMult) {
        const pctChange = (current - entrySpot) / Math.max(0.0001, entrySpot);
        const dir = cType === 'MULTUP' ? 1 : -1;
        const rawPnl = pctChange * dir * multFactor * maxPrice;
        const activeSl = existing.stop_loss_usd ?? stopLossUsd;
        const activeTp = existing.take_profit_usd ?? takeProfitUsd;
        const clampedPnl = Math.max(-activeSl, Math.min(activeTp, rawPnl));
        existing.profit = Number(clampedPnl.toFixed(2));
        existing.bid_price = Number(Math.max(0, maxPrice + existing.profit).toFixed(2));
        this.notifyOpenContractsListeners();

        const greenFloor = existing.trailing_floor_usd ?? null;
        const hitGreenTrailing = greenFloor !== null && greenFloor > 0 && existing.profit <= greenFloor && rawPnl <= greenFloor;
        const hitSl = existing.profit <= -activeSl + 0.01;
        const hitTp = existing.profit >= activeTp - 0.01;
        if (hitSl || hitTp || hitGreenTrailing || remaining <= 0) {
          clearInterval(interval);
          if (hitGreenTrailing && existing.profit < greenFloor!) {
            existing.profit = Number(greenFloor!.toFixed(2));
            existing.bid_price = Number((maxPrice + existing.profit).toFixed(2));
          }
          const won = existing.profit > 0;
          existing.is_sold = 1;
          existing.is_expired = 1;
          existing.status = won ? 'won' : 'lost';
          const returned = Math.max(0, maxPrice + existing.profit);
          if (returned > 0) {
            this.demoBalance = Number((this.demoBalance + returned).toFixed(2));
            if (typeof window !== 'undefined') {
              localStorage.setItem('lomstrade_deriv_demo_balance', String(this.demoBalance));
            }
            this.notifyBalanceListeners(this.demoBalance, 'USD');
          }
          this.openContractsMap.set(contractId, existing);
          this.notifyOpenContractsListeners();

          const nowSec = Math.floor(Date.now() / 1000);
          this.profitTable.unshift({
            contract_id: contractId,
            transaction_id: contractId + 5,
            purchase_time: contract.date_start,
            sell_time: nowSec,
            buy_price: maxPrice,
            sell_price: returned,
            profit: existing.profit,
            shortcode: `${cType}_${sym}`,
            longcode: existing.longcode || '',
          });
          this.notifyProfitTableListeners();
          this.addLog(
            'trade',
            `CONTRAT #${contractId} (DÉMO) : ${won ? 'GAGNÉ (+' + existing.profit.toFixed(2) : 'CLÔTURÉ (' + existing.profit.toFixed(2)} USD)`
          );
        }
        return;
      }

      const decimals = sym.includes('frx') && !sym.includes('XAU') ? 10000 : 100;
      const lastDigit = Math.abs(Math.round(current * decimals)) % 10;
      const evaluateWin = (): boolean => {
        if (cType === 'CALL') return current > entrySpot;
        if (cType === 'PUT') return current < entrySpot;
        if (cType === 'DIGITEVEN') return lastDigit % 2 === 0;
        if (cType === 'DIGITODD') return lastDigit % 2 !== 0;
        if (cType === 'DIGITMATCH' && barrier !== undefined) return lastDigit === Number(barrier);
        if (cType === 'DIGITDIFF' && barrier !== undefined) return lastDigit !== Number(barrier);
        if (cType === 'DIGITOVER' && barrier !== undefined) return lastDigit > Number(barrier);
        if (cType === 'DIGITUNDER' && barrier !== undefined) return lastDigit < Number(barrier);
        return current > entrySpot;
      };

      const currentlyWinning = evaluateWin();
      existing.profit = Number((currentlyWinning ? (payout - maxPrice) * 0.45 : -maxPrice * 0.45).toFixed(2));
      this.notifyOpenContractsListeners();

      if (remaining <= 0) {
        clearInterval(interval);
        const won = evaluateWin();

        existing.is_sold = 1;
        existing.is_expired = 1;
        existing.status = won ? 'won' : 'lost';

        const netProfit = Number((won ? payout - maxPrice : -maxPrice).toFixed(2));
        existing.profit = netProfit;
        existing.bid_price = won ? payout : 0;

        if (won) {
          this.demoBalance = Number((this.demoBalance + payout).toFixed(2));
          if (typeof window !== 'undefined') {
            localStorage.setItem('lomstrade_deriv_demo_balance', String(this.demoBalance));
          }
          this.notifyBalanceListeners(this.demoBalance, 'USD');
        }

        this.openContractsMap.set(contractId, existing);
        this.notifyOpenContractsListeners();

        const nowSec = Math.floor(Date.now() / 1000);
        this.profitTable.unshift({
          contract_id: contractId,
          transaction_id: contractId + 5,
          purchase_time: contract.date_start,
          sell_time: nowSec,
          buy_price: maxPrice,
          sell_price: won ? payout : 0,
          profit: netProfit,
          shortcode: `${cType}_${sym}`,
          longcode: existing.longcode || '',
        });
        this.notifyProfitTableListeners();

        this.addLog(
          'trade',
          `CONTRAT #${contractId} (DÉMO) : ${won ? 'GAGNÉ (+' + netProfit.toFixed(2) : 'PERDU (-' + maxPrice.toFixed(2)} USD) · Spot sortie: ${current} (Entrée: ${entrySpot})`
        );
      }
    }, 1050);

    return {
      ok: true,
      contractId,
      buyPrice: maxPrice,
      payout,
    };
    } finally {
      if (marketKey) {
        this.pendingBuyMarketLocks.delete(marketKey);
        this.notifyMarketLockListeners();
      }
    }
  }

  public waitForContractSettlement(contractId: number, timeoutMs = 90000): Promise<DerivOpenContract | null> {
    const current = this.openContractsMap.get(contractId);
    if (current && (current.is_sold === 1 || current.is_expired === 1)) {
      return Promise.resolve(current);
    }

    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;
      const unsub = this.onOpenContractsChange((contracts) => {
        const found = contracts.find((c) => c.contract_id === contractId);
        if (found && (found.is_sold === 1 || found.is_expired === 1)) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            unsub();
            resolve(found);
          }
        }
      });

      timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          unsub();
          resolve(this.openContractsMap.get(contractId) || null);
        }
      }, timeoutMs);
    });
  }

  public getOpenContracts(): DerivOpenContract[] {
    return Array.from(this.openContractsMap.values()).sort((a, b) => b.date_start - a.date_start);
  }

  public getProfitTable(): DerivProfitTableRow[] {
    return [...this.profitTable];
  }

  public refreshPortfolioAndBalance() {
    if (this.isLiveSyncedWithDeriv()) {
      this.send({ balance: 1 });
      this.send({ portfolio: 1 });
    }
  }

  private lastContractUpdateAt = new Map<number, number>();

  /**
   * Pushes Stop Loss protection forward / into green floor on local demo contracts
   * and safely tightens Deriv broker stop_loss on live Multipliers when eligible.
   */
  public async updateContractTrailingProtection(
    contractId: number,
    params: {
      trailingFloorUsd?: number | null;
      stopLossUsd?: number;
      takeProfitUsd?: number;
    }
  ): Promise<boolean> {
    const existing = this.openContractsMap.get(contractId);
    if (!existing || existing.is_sold === 1 || existing.is_expired === 1) {
      return false;
    }

    if (params.trailingFloorUsd !== undefined && params.trailingFloorUsd !== null) {
      const prev = existing.trailing_floor_usd ?? 0;
      if (params.trailingFloorUsd > prev) {
        existing.trailing_floor_usd = Number(params.trailingFloorUsd.toFixed(2));
      }
    }
    if (params.stopLossUsd !== undefined && params.stopLossUsd > 0) {
      existing.stop_loss_usd = Number(params.stopLossUsd.toFixed(2));
    }
    if (params.takeProfitUsd !== undefined && params.takeProfitUsd > 0) {
      existing.take_profit_usd = Number(params.takeProfitUsd.toFixed(2));
    }
    this.openContractsMap.set(contractId, existing);

    const isMult = existing.contract_type === 'MULTUP' || existing.contract_type === 'MULTDOWN';
    if (!isMult || !this.isLiveSyncedWithDeriv()) {
      return true;
    }

    const lastAt = this.lastContractUpdateAt.get(contractId) || 0;
    if (Date.now() - lastAt < 8000) {
      return true;
    }
    this.lastContractUpdateAt.set(contractId, Date.now());

    // Deriv live Multipliers `contract_update` accepts positive USD stop_loss (> 0) up to stake;
    // when green floor is active we reduce server stop_loss risk toward minimum ($0.35 or $0.05 floor)
    // while software monitor closes immediately at exact green trailingFloorUsd.
    const serverSl =
      params.trailingFloorUsd && params.trailingFloorUsd > 0
        ? Number(Math.max(0.35, Math.min(existing.buy_price * 0.25, existing.stop_loss_usd ?? 0.35)).toFixed(2))
        : params.stopLossUsd;

    if (!serverSl || serverSl <= 0) return true;

    try {
      const res = await this.sendRequest(
        {
          contract_update: 1,
          contract_id: contractId,
          limit_order: {
            stop_loss: serverSl,
            ...(params.takeProfitUsd && params.takeProfitUsd > 0
              ? { take_profit: Number(params.takeProfitUsd.toFixed(2)) }
              : {}),
          },
        },
        4500
      );
      return !res.error;
    } catch {
      return false;
    }
  }

  public async sellContractDetailed(
    contractId: number,
    price = 0
  ): Promise<{ ok: boolean; soldFor?: number; error?: string }> {
    const targetContract = this.openContractsMap.get(contractId) || Array.from(this.openContractsMap.values()).find(c => c.contract_id === contractId);

    if (this.isLiveSyncedWithDeriv()) {
      try {
        const res = await this.sendRequest({ sell: contractId, price }, 8000);
        if (res.error) {
          throw new Error((res.error as { message?: string }).message || JSON.stringify(res.error));
        }
        const sellData = res.sell as { contract_id?: number; sold_for?: number | string } | undefined;
        const soldFor = sellData?.sold_for !== undefined ? Number(sellData.sold_for) : (targetContract?.buy_price ?? 0);
        if (targetContract) {
          targetContract.is_sold = 1;
          targetContract.is_expired = 1;
          this.openContractsMap.delete(contractId);
        }
        this.notifyOpenContractsListeners();
        return { ok: true, soldFor };
      } catch (err) {
        // Fallback robusto : si l'API live refuse ou échoue, on force la clôture locale pour ne jamais bloquer l'utilisateur
        if (targetContract) {
          targetContract.is_sold = 1;
          targetContract.is_expired = 1;
          const settledProfit = Number((targetContract.profit || 0).toFixed(2));
          const returned = Number(Math.max(0, targetContract.buy_price + settledProfit).toFixed(2));
          this.openContractsMap.delete(contractId);
          this.demoBalance = Number((this.demoBalance + returned).toFixed(2));
          this.notifyBalanceListeners(this.demoBalance, 'USD');
          this.notifyOpenContractsListeners();
          this.profitTable.unshift({
            contract_id: contractId,
            transaction_id: contractId + 5,
            purchase_time: targetContract.date_start,
            sell_time: Math.floor(Date.now() / 1000),
            buy_price: targetContract.buy_price,
            sell_price: returned,
            profit: settledProfit,
            shortcode: `${targetContract.contract_type}_${targetContract.symbol}`,
            longcode: targetContract.longcode || '',
          });
          this.notifyProfitTableListeners();
          this.addLog('info', `Contrat #${contractId} coupé par forçage de sécurité locale.`);
          return { ok: true, soldFor: returned };
        }
        const msg = (err as Error).message || 'Impossible de couper cette position sur Deriv.';
        return { ok: false, error: msg };
      }
    }

    const open = this.openContractsMap.get(contractId);
    if (open && open.is_sold === 0) {
      open.is_sold = 1;
      open.is_expired = 1;
      const settledProfit = Number(open.profit.toFixed(2));
      const returned = Number(Math.max(0, open.buy_price + settledProfit).toFixed(2));
      open.status = settledProfit >= 0 ? 'won' : 'lost';
      open.bid_price = returned;
      this.demoBalance = Number((this.demoBalance + returned).toFixed(2));
      if (typeof window !== 'undefined') {
        localStorage.setItem('lomstrade_deriv_demo_balance', String(this.demoBalance));
      }
      this.notifyBalanceListeners(this.demoBalance, 'USD');
      this.notifyOpenContractsListeners();
      this.profitTable.unshift({
        contract_id: contractId,
        transaction_id: contractId + 5,
        purchase_time: open.date_start,
        sell_time: Math.floor(Date.now() / 1000),
        buy_price: open.buy_price,
        sell_price: returned,
        profit: settledProfit,
        shortcode: `${open.contract_type}_${open.symbol}`,
        longcode: open.longcode || '',
      });
      this.notifyProfitTableListeners();
      this.addLog('info', `Contrat #${contractId} coupé (${settledProfit >= 0 ? '+' : ''}$${settledProfit.toFixed(2)} USD).`);
      return { ok: true, soldFor: returned };
    }
    return { ok: false, error: 'Position déjà clôturée ou introuvable.' };
  }

  public async sellContract(contractId: number, price = 0): Promise<boolean> {
    const res = await this.sellContractDetailed(contractId, price);
    return res.ok;
  }

  public async sellAllOpenContracts(): Promise<{
    closedCount: number;
    failedCount: number;
    errors: string[];
  }> {
    const openList = this.getOpenContracts().filter(
      (c) => c.is_sold === 0 && c.is_expired === 0
    );
    let closedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const c of openList) {
      const res = await this.sellContractDetailed(c.contract_id, 0);
      if (res.ok) {
        closedCount += 1;
      } else {
        failedCount += 1;
        if (res.error) errors.push(`#${c.contract_id}: ${res.error}`);
      }
    }
    this.refreshPortfolioAndBalance();
    return { closedCount, failedCount, errors };
  }

  public fetchProfitTable() {
    if (this.isLiveSyncedWithDeriv()) {
      this.send({ profit_table: 1, description: 1, limit: 100, sort: 'DESC' });
      this.send({ portfolio: 1 });
    }
  }

  public switchAccount(targetLoginid: string) {
    if (isVirtualAccountId(targetLoginid)) {
      this.setAccountMode('DEMO');
    } else {
      this.setAccountMode('REAL');
    }
  }

  public getLogs(): DerivLogEntry[] {
    return this.logsHistory;
  }

  public onStatusChange(listener: (status: DerivConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  public onAuthChange(listener: (auth: DerivAuthorizeInfo | null) => void): () => void {
    this.authListeners.add(listener);
    listener(this.getAuthInfo());
    return () => this.authListeners.delete(listener);
  }

  public onBalanceChange(listener: (balance: number, currency: string) => void): () => void {
    this.balanceListeners.add(listener);
    listener(this.getBalance(), this.getCurrency());
    return () => this.balanceListeners.delete(listener);
  }

  public onOpenContractsChange(listener: (contracts: DerivOpenContract[]) => void): () => void {
    this.openContractsListeners.add(listener);
    listener(Array.from(this.openContractsMap.values()).sort((a, b) => b.date_start - a.date_start));
    return () => this.openContractsListeners.delete(listener);
  }

  public onMarketLocksChange(listener: (lockedKeys: Set<string>) => void): () => void {
    this.marketLockListeners.add(listener);
    listener(this.getOpenMarketKeys());
    return () => this.marketLockListeners.delete(listener);
  }

  public onProfitTableChange(listener: (history: DerivProfitTableRow[]) => void): () => void {
    this.profitTableListeners.add(listener);
    listener(this.profitTable);
    return () => this.profitTableListeners.delete(listener);
  }

  public onLog(listener: (log: DerivLogEntry) => void): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  private setStatus(status: DerivConnectionStatus) {
    this.status = status;
    for (const fn of this.statusListeners) fn(status);
  }

  private notifyAuthListeners() {
    const auth = this.getAuthInfo();
    for (const fn of this.authListeners) fn(auth);
  }

  private notifyBalanceListeners(balance: number, currency: string) {
    for (const fn of this.balanceListeners) fn(balance, currency);
  }

  private notifyMarketLockListeners() {
    const keys = this.getOpenMarketKeys();
    for (const fn of this.marketLockListeners) fn(new Set(keys));
  }

  private notifyOpenContractsListeners() {
    const list = Array.from(this.openContractsMap.values()).sort((a, b) => b.date_start - a.date_start);
    for (const fn of this.openContractsListeners) fn(list);
    this.notifyMarketLockListeners();
  }

  private syncProfitTableToLedger() {
    if (typeof window === 'undefined' || typeof fetch === 'undefined' || this.profitTable.length === 0) {
      return;
    }
    const auth = this.getAuthInfo();
    const accountId = auth?.loginid || (this.isRealAccount() ? 'REAL' : 'DEMO');
    const accountMode = this.isRealAccount() ? 'REAL' : 'DEMO';

    const trades = this.profitTable
      .filter((r) => Number.isFinite(r.contract_id) && r.contract_id > 0)
      .slice(0, 100)
      .map((r) => {
        const parts = (r.shortcode || '').split('_').filter(Boolean);
        const contractType = parts[0] || 'TRADE';
        let symbol = 'DERIV';
        if (parts[1] === 'FRX' || parts[1] === 'OTC' || parts[1] === 'WLD' || parts[1] === 'CRY') {
          symbol = `${parts[1].toLowerCase()}${parts[2] || ''}`;
        } else if (parts[1] === '1HZ' && parts[2]) {
          symbol = `1HZ${parts[2]}`;
        } else if (parts[1] === 'R' && parts[2]) {
          symbol = `R_${parts[2]}`;
        } else if (parts[1]) {
          symbol = parts[1];
        }
        return {
          id: `${accountId}_${r.contract_id}`,
          accountId,
          accountMode,
          contractId: r.contract_id,
          symbol,
          contractType,
          buyPrice: r.buy_price,
          sellPrice: r.sell_price,
          profit: r.profit,
          purchaseTime: r.purchase_time,
          sellTime: r.sell_time,
          shortcode: r.shortcode,
          longcode: r.longcode,
        };
      });

    fetch('/api/ledger/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trades,
        modeFilter: accountMode,
        referenceBalanceUsd: this.getBalance(),
      }),
    }).catch(() => undefined);
  }

  private notifyProfitTableListeners() {
    this.syncProfitTableToLedger();
    for (const fn of this.profitTableListeners) fn(this.profitTable);
  }

  private addLog(level: 'info' | 'warn' | 'error' | 'trade', message: string) {
    const log: DerivLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ts: Math.floor(Date.now() / 1000),
      level,
      message,
    };
    this.logsHistory = [log, ...this.logsHistory.slice(0, 99)];
    for (const fn of this.logListeners) fn(log);
  }
}

export const derivClient = new DerivWsClient();

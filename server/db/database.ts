import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

function initDatabase() {
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, {recursive: true});
  }

  const dbPath = path.join(dataDir, 'lomstrade.db');

  const openAndConfigure = (targetPath: string) => {
    const instance = new Database(targetPath);
    instance.pragma('journal_mode = WAL');
    instance.pragma('foreign_keys = ON');
    const check = instance.pragma('quick_check') as Array<{quick_check: string}>;
    if (check && check[0] && check[0].quick_check !== 'ok') {
      throw new Error(`Integrity check failed: ${check[0].quick_check}`);
    }
    return instance;
  };

  try {
    return openAndConfigure(dbPath);
  } catch (err) {
    console.warn('Database error or corrupted disk image, auto-healing clean database...', (err as Error).message);
    try {
      if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
      if (fs.existsSync(`${dbPath}-wal`)) fs.unlinkSync(`${dbPath}-wal`);
      if (fs.existsSync(`${dbPath}-shm`)) fs.unlinkSync(`${dbPath}-shm`);
    } catch {
      // ignore
    }
    return openAndConfigure(dbPath);
  }
}

export const db = initDatabase();

db.exec(`
  CREATE TABLE IF NOT EXISTS candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    time INTEGER NOT NULL,
    close_time INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL,
    is_closed INTEGER NOT NULL,
    source TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (symbol, timeframe, time)
  );

  CREATE INDEX IF NOT EXISTS idx_candles_lookup
    ON candles (symbol, timeframe, time DESC);

  CREATE TABLE IF NOT EXISTS mt5_candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    time INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL NOT NULL,
    broker_timezone TEXT NOT NULL,
    is_closed INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    PRIMARY KEY (symbol, timeframe, time)
  );

  CREATE TABLE IF NOT EXISTS analyses (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    decision TEXT NOT NULL,
    confiance_structurelle INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_analyses_lookup
    ON analyses (symbol, timeframe, created_at DESC);

  CREATE TABLE IF NOT EXISTS forecasts (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    reference_candle_time INTEGER NOT NULL,
    target_candle_close_time INTEGER NOT NULL,
    reference_price REAL NOT NULL,
    predicted_direction TEXT NOT NULL,
    entry_price REAL,
    stop_loss REAL,
    tp1 REAL,
    concordance_score INTEGER NOT NULL,
    indicators_summary TEXT NOT NULL,
    scenario_summary TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'EN_ATTENTE',
    evaluated_at INTEGER,
    actual_close_price REAL,
    price_delta REAL,
    price_delta_pct REAL
  );

  CREATE INDEX IF NOT EXISTS idx_forecasts_bucket
    ON forecasts (symbol, timeframe, status, created_at DESC);

  CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    direction TEXT NOT NULL,
    concordance_score INTEGER NOT NULL,
    observed_price REAL NOT NULL,
    entry_price REAL,
    stop_loss REAL,
    take_profits_json TEXT NOT NULL,
    analysis_basis TEXT NOT NULL,
    confirmation TEXT NOT NULL,
    invalidation TEXT NOT NULL,
    data_quality TEXT NOT NULL,
    candle_time INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    trigger_key TEXT NOT NULL UNIQUE
  );

  CREATE INDEX IF NOT EXISTS idx_alerts_status
    ON alerts (status, created_at DESC);

  CREATE TABLE IF NOT EXISTS alarms (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    condition TEXT NOT NULL,
    target_value REAL NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    triggered_at INTEGER,
    triggered_value REAL,
    acknowledged INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_alarms_symbol
    ON alarms (symbol, enabled, triggered_at DESC);

  CREATE TABLE IF NOT EXISTS error_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    module TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auto_demo_trades (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    direction TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    entry_price REAL NOT NULL,
    stop_loss REAL NOT NULL,
    take_profit REAL NOT NULL,
    stake REAL NOT NULL,
    risk_amount REAL NOT NULL,
    pnl REAL,
    opened_at INTEGER NOT NULL,
    closed_at INTEGER,
    close_price REAL,
    source TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_auto_trades_status
    ON auto_demo_trades (status, opened_at DESC);

  CREATE TABLE IF NOT EXISTS trade_ledger (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    account_mode TEXT NOT NULL,
    contract_id INTEGER NOT NULL,
    symbol TEXT NOT NULL,
    contract_type TEXT NOT NULL,
    buy_price REAL NOT NULL,
    sell_price REAL NOT NULL,
    profit REAL NOT NULL,
    purchase_time INTEGER NOT NULL,
    sell_time INTEGER NOT NULL,
    shortcode TEXT NOT NULL DEFAULT '',
    longcode TEXT NOT NULL DEFAULT '',
    synced_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_trade_ledger_mode_time
    ON trade_ledger (account_mode, sell_time DESC);

  CREATE INDEX IF NOT EXISTS idx_trade_ledger_sell_time
    ON trade_ledger (sell_time DESC);

  CREATE TABLE IF NOT EXISTS ai_position_evaluations (
    id TEXT PRIMARY KEY,
    candidate_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    display_name TEXT NOT NULL,
    direction TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    stake_usd REAL NOT NULL,
    execution_mode TEXT NOT NULL,
    account_mode TEXT NOT NULL,
    win_rate_pct INTEGER NOT NULL,
    should_execute INTEGER NOT NULL,
    decision TEXT NOT NULL,
    recommended_entry_price REAL NOT NULL,
    proposed_stop_loss REAL NOT NULL,
    proposed_take_profit REAL NOT NULL,
    proposed_stop_loss_usd REAL NOT NULL,
    proposed_take_profit_usd REAL NOT NULL,
    risk_reward_ratio TEXT NOT NULL,
    explanation TEXT NOT NULL,
    key_factors_json TEXT NOT NULL,
    model TEXT NOT NULL,
    evaluated_at INTEGER NOT NULL,
    execution_status TEXT,
    contract_id INTEGER,
    execution_message TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ai_pos_eval_time
    ON ai_position_evaluations (evaluated_at DESC);

  CREATE TABLE IF NOT EXISTS trade_lessons (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    direction TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    pnl REAL NOT NULL,
    entry_price REAL NOT NULL,
    close_price REAL,
    reason TEXT NOT NULL,
    lesson_summary TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_trade_lessons_symbol_time
    ON trade_lessons (symbol, created_at DESC);

  CREATE TABLE IF NOT EXISTS public_chat_messages (
    id TEXT PRIMARY KEY,
    slot_id TEXT UNIQUE,
    sender_uid TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    sender_type TEXT NOT NULL,
    account_badge TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '🤖',
    content TEXT NOT NULL,
    symbol TEXT NOT NULL,
    action TEXT NOT NULL,
    signal_type TEXT NOT NULL DEFAULT '',
    entry_price REAL,
    target_price REAL,
    stop_loss REAL,
    win_rate REAL NOT NULL DEFAULT 92.0,
    response_ms INTEGER,
    up_votes INTEGER NOT NULL DEFAULT 0,
    down_votes INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_public_chat_created_at
    ON public_chat_messages (created_at DESC);

  CREATE TABLE IF NOT EXISTS activity_traces (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    category TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    symbol TEXT NOT NULL DEFAULT '',
    severity TEXT NOT NULL DEFAULT 'INFO',
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_activity_traces_time
    ON activity_traces (created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_activity_traces_uid_time
    ON activity_traces (uid, created_at DESC);

  CREATE TABLE IF NOT EXISTS user_security (
    uid TEXT PRIMARY KEY,
    anti_phishing_hint TEXT NOT NULL DEFAULT '',
    pin_salt TEXT NOT NULL DEFAULT '',
    pin_hash TEXT NOT NULL DEFAULT '',
    pin_enabled INTEGER NOT NULL DEFAULT 0,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until_ms INTEGER,
    last_auth_at INTEGER,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trader_subscriptions (
    id TEXT PRIMARY KEY,
    subscriber_uid TEXT NOT NULL,
    target_uid TEXT NOT NULL,
    target_name TEXT NOT NULL,
    target_type TEXT NOT NULL,
    notify_all INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(subscriber_uid, target_uid)
  );

  CREATE INDEX IF NOT EXISTS idx_trader_subs_subscriber
    ON trader_subscriptions (subscriber_uid, updated_at DESC);

  CREATE TABLE IF NOT EXISTS local_users (
    uid TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    email_verified INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_local_users_email
    ON local_users (email);
`);

// Safe additive columns for auto_demo_trades
const ensureAutoTradeCol = (colName: string, colDef: string) => {
  try {
    db.exec(`ALTER TABLE auto_demo_trades ADD COLUMN ${colName} ${colDef}`);
  } catch {
    // Column already exists
  }
};
ensureAutoTradeCol('account_mode', "TEXT NOT NULL DEFAULT 'DEMO'");
ensureAutoTradeCol('win_rate_pct', 'INTEGER');
ensureAutoTradeCol('explanation', 'TEXT');
ensureAutoTradeCol('contract_id', 'INTEGER');

const ensureEvalCol = (colName: string, colDef: string) => {
  try {
    db.exec(`ALTER TABLE ai_position_evaluations ADD COLUMN ${colName} ${colDef}`);
  } catch {
    // Column already exists
  }
};
ensureEvalCol('correlation_blocked', 'INTEGER NOT NULL DEFAULT 0');
ensureEvalCol('correlation_reason', 'TEXT');
ensureEvalCol('triple_check_json', 'TEXT');
ensureEvalCol('past_errors_warning', 'TEXT');

const ensureChatCol = (colName: string, colDef: string) => {
  try {
    db.exec(`ALTER TABLE public_chat_messages ADD COLUMN ${colName} ${colDef}`);
  } catch {
    // Column already exists
  }
};
ensureChatCol('asset_category', "TEXT NOT NULL DEFAULT 'CRYPTO'");
ensureChatCol('past_reasoning', "TEXT NOT NULL DEFAULT ''");
ensureChatCol('present_context', "TEXT NOT NULL DEFAULT ''");
ensureChatCol('future_outlook', "TEXT NOT NULL DEFAULT ''");


export function logServerError(moduleName: string, message: string): void {
  try {
    db.prepare('INSERT INTO error_logs (module, message, created_at) VALUES (?, ?, ?)').run(
      moduleName,
      message.slice(0, 500),
      Math.floor(Date.now() / 1000)
    );
  } catch {
    // Ignore recursive DB logging failure
  }
}

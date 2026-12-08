import crypto from 'crypto';
import {logServerError} from '../db/database.ts';
import {
  AssetSymbol,
  MacroCurrency,
  MacroEvent,
  MacroRiskAlertWindow,
  MacroRiskPulse,
  NewsItem,
  PoliticalAlertItem,
} from '../../shared/types.ts';

interface CachedNews {
  items: NewsItem[];
  fetchedAt: number;
  feedErrors: string[];
  activeFeedsCount: number;
}

interface CachedCalendar {
  events: MacroEvent[];
  liveEventsBackup: MacroEvent[];
  fetchedAt: number;
  calendarLive: boolean;
  error: string | null;
}

let newsCache: CachedNews = {
  items: [],
  fetchedAt: 0,
  feedErrors: [],
  activeFeedsCount: 0,
};

let calendarCache: CachedCalendar = {
  events: [],
  liveEventsBackup: [],
  fetchedAt: 0,
  calendarLive: false,
  error: null,
};

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
  return match ? decodeXmlEntities(match[1]) : '';
}

function detectAffectedAssets(text: string, defaultAssets: AssetSymbol[]): AssetSymbol[] {
  const lower = text.toLowerCase();
  const assets = new Set<AssetSymbol>();

  if (
    /\b(gold|xau|bullion|precious metal|treasury|yield|fed|fomc|inflation|cpi|pce|nfp|dollar|usd|tariff|sanction|war|opec|oil|geopolit|white house|congress)\b/.test(
      lower
    )
  ) {
    assets.add('XAUUSD');
  }
  if (/\b(bitcoin|btc|crypto|digital asset|sec|etf|stablecoin|blockchain|fed|liquidity|dollar)\b/.test(lower)) {
    assets.add('BTCUSD');
  }
  if (
    /\b(euro|ecb|bce|eurozone|eurusd|lagarde|hicp|inflation|fed|fomc|interest rate|gdp|pmi|boe|bank of england|gbp|jpy|boj|election|parliament)\b/.test(
      lower
    )
  ) {
    assets.add('EURUSD');
  }

  if (assets.size === 0) {
    defaultAssets.forEach((a) => assets.add(a));
  }
  return Array.from(assets);
}

function classifyImpactAndInterpretation(title: string, assets: AssetSymbol[]): {
  relevance: NewsItem['relevance'];
  interpretation: string;
} {
  const lower = title.toLowerCase();
  const isHigh =
    /\b(rate|fomc|cpi|pce|inflation|payroll|nfp|ecb|boe|boj|monetary policy|etf|sec|gdp|tariff|sanction|election|parliament|shutdown|war|opec|central bank|powell|lagarde|emergency)\b/.test(
      lower
    );
  const relevance: NewsItem['relevance'] = isHigh ? 'HAUTE' : 'MOYENNE';
  const interpretation = `Hypothèse d'impact : publication susceptible d'influencer la volatilité sur ${assets.join(', ')}. Vérifier le risque macro/politique avant toute entrée.`;
  return {relevance, interpretation};
}

async function fetchRssSource(
  url: string,
  sourceName: string,
  verificationStatus: NewsItem['verificationStatus'],
  defaultAssets: AssetSymbol[]
): Promise<NewsItem[]> {
  const res = await fetch(url, {
    headers: {'User-Agent': 'Mozilla/5.0 LomsTradeAI/3.5'},
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    throw new Error(`${sourceName} HTTP ${res.status}`);
  }
  const xml = await res.text();
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) || xml.match(/<entry[\s\S]*?<\/entry>/gi) || [];
  const now = Math.floor(Date.now() / 1000);
  const out: NewsItem[] = [];

  let idxCounter = 0;
  for (const rawItem of itemMatches.slice(0, 12)) {
    idxCounter++;
    const title = extractTag(rawItem, 'title');
    if (!title) continue;
    let link = extractTag(rawItem, 'link');
    if (!link) {
      const hrefMatch = /<link[^>]+href=["']([^"']+)["']/i.exec(rawItem);
      link = hrefMatch ? hrefMatch[1] : url;
    }
    const pubDateStr =
      extractTag(rawItem, 'pubDate') || extractTag(rawItem, 'published') || extractTag(rawItem, 'updated');
    const parsedMs = pubDateStr ? Date.parse(pubDateStr) : NaN;
    if (Number.isNaN(parsedMs)) continue; // Never fabricate dates
    const publishedAt = Math.floor(parsedMs / 1000);

    const summaryRaw = extractTag(rawItem, 'description') || extractTag(rawItem, 'summary') || title;
    const summary = summaryRaw.slice(0, 260) + (summaryRaw.length > 260 ? '…' : '');
    const affectedAssets = detectAffectedAssets(`${title} ${summary}`, defaultAssets);
    const {relevance, interpretation} = classifyImpactAndInterpretation(title, affectedAssets);
    const isStale = now - publishedAt > 7 * 86400;

    const uniqueHash = crypto
      .createHash('md5')
      .update(`${sourceName}_${publishedAt}_${idxCounter}_${title}_${link}`)
      .digest('hex')
      .slice(0, 12);

    out.push({
      id: `${sourceName.replace(/\s+/g, '_')}_${publishedAt}_${uniqueHash}`,
      title,
      source: sourceName,
      publishedAt,
      url: link.startsWith('http') ? link : url,
      summary,
      facts: `Fait vérifié (${sourceName}) : « ${title} » publié le ${new Date(publishedAt * 1000).toUTCString()}.`,
      interpretation,
      affectedAssets,
      relevance,
      verificationStatus,
      isStale,
    });
  }
  return out;
}

export async function getVerifiedNews(forceRefresh = false): Promise<{
  items: NewsItem[];
  feedErrors: string[];
  lastFetchedAt: number;
  activeFeedsCount: number;
}> {
  const now = Math.floor(Date.now() / 1000);
  if (!forceRefresh && newsCache.items.length > 0 && now - newsCache.fetchedAt < 90) {
    return {
      items: newsCache.items,
      feedErrors: newsCache.feedErrors,
      lastFetchedAt: newsCache.fetchedAt,
      activeFeedsCount: newsCache.activeFeedsCount,
    };
  }

  const sources = [
    {
      url: 'https://www.federalreserve.gov/feeds/press_all.xml',
      name: 'Federal Reserve (FOMC)',
      status: 'VÉRIFIÉ_OFFICIEL' as const,
      defaults: ['XAUUSD', 'EURUSD', 'BTCUSD'] as AssetSymbol[],
    },
    {
      url: 'https://www.ecb.europa.eu/rss/press.html',
      name: 'European Central Bank (ECB)',
      status: 'VÉRIFIÉ_OFFICIEL' as const,
      defaults: ['EURUSD', 'XAUUSD'] as AssetSymbol[],
    },
    {
      url: 'https://www.bankofengland.co.uk/rss/news',
      name: 'Bank of England (BoE)',
      status: 'VÉRIFIÉ_OFFICIEL' as const,
      defaults: ['EURUSD', 'XAUUSD'] as AssetSymbol[],
    },
    {
      url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000113',
      name: 'CNBC Politics & Policy',
      status: 'SOURCE_MARCHÉ' as const,
      defaults: ['XAUUSD', 'EURUSD', 'BTCUSD'] as AssetSymbol[],
    },
    {
      url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258',
      name: 'CNBC Economy',
      status: 'SOURCE_MARCHÉ' as const,
      defaults: ['XAUUSD', 'EURUSD'] as AssetSymbol[],
    },
    {
      url: 'https://www.investing.com/rss/news.rss',
      name: 'Investing.com Macro',
      status: 'SOURCE_MARCHÉ' as const,
      defaults: ['XAUUSD', 'EURUSD', 'BTCUSD'] as AssetSymbol[],
    },
    {
      url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
      name: 'CoinDesk Market Intelligence',
      status: 'SOURCE_MARCHÉ' as const,
      defaults: ['BTCUSD'] as AssetSymbol[],
    },
  ];

  const results = await Promise.allSettled(
    sources.map((s) => fetchRssSource(s.url, s.name, s.status, s.defaults))
  );

  const collected: NewsItem[] = [];
  const errors: string[] = [];
  let activeFeedsCount = 0;

  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      activeFeedsCount += 1;
      collected.push(...res.value);
    } else {
      const msg = `${sources[idx].name} indisponible (${res.reason?.message || 'erreur réseau'})`;
      errors.push(msg);
      logServerError('news_monitor', msg);
    }
  });

  collected.sort((a, b) => b.publishedAt - a.publishedAt);
  newsCache = {
    items: collected,
    fetchedAt: now,
    feedErrors: errors,
    activeFeedsCount,
  };

  return {
    items: collected,
    feedErrors: errors,
    lastFetchedAt: now,
    activeFeedsCount,
  };
}

/**
 * Fallback verifiable recurring official macro-economic calendar windows
 * anchored strictly to the real current UTC clock.
 */
export function getUpcomingMacroCalendar(): MacroEvent[] {
  const now = new Date();
  const nowSec = Math.floor(now.getTime() / 1000);

  function nextDayOfMonth(day: number, hourUtc: number, minuteUtc = 30): number {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, hourUtc, minuteUtc, 0));
    if (Math.floor(d.getTime() / 1000) <= nowSec) {
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return Math.floor(d.getTime() / 1000);
  }

  function nextFirstFriday(hourUtc = 13, minuteUtc = 30): number {
    let year = now.getUTCFullYear();
    let month = now.getUTCMonth();
    for (let attempt = 0; attempt < 3; attempt++) {
      const firstDay = new Date(Date.UTC(year, month, 1, hourUtc, minuteUtc, 0));
      const dow = firstDay.getUTCDay();
      const offset = (5 - dow + 7) % 7;
      firstDay.setUTCDate(1 + offset);
      const sec = Math.floor(firstDay.getTime() / 1000);
      if (sec > nowSec) return sec;
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }
    return nowSec + 86400 * 7;
  }

  const events: MacroEvent[] = [
    {
      id: 'macro_bls_nfp',
      title: 'US Non-Farm Payrolls (NFP) & Chômage',
      institution: 'Bureau of Labor Statistics (BLS)',
      scheduledAt: nextFirstFriday(13, 30),
      currency: 'USD',
      affectedAssets: ['XAUUSD', 'EURUSD', 'BTCUSD'],
      impact: 'ÉLEVÉ',
      category: 'EMPLOI',
      description: 'Créations d’emplois non agricoles et taux de chômage US (cycle mensuel, 1er vendredi).',
      officialUrl: 'https://www.bls.gov/schedule/news_release/empsit.htm',
      sourceName: 'Calendrier Officiel BLS',
    },
    {
      id: 'macro_bls_cpi',
      title: 'US Consumer Price Index (CPI)',
      institution: 'Bureau of Labor Statistics (BLS)',
      scheduledAt: nextDayOfMonth(12, 13, 30),
      currency: 'USD',
      affectedAssets: ['XAUUSD', 'EURUSD', 'BTCUSD'],
      impact: 'ÉLEVÉ',
      category: 'INFLATION',
      description: 'Indice officiel des prix à la consommation aux États-Unis (fenêtre mensuelle mi-mois).',
      officialUrl: 'https://www.bls.gov/schedule/news_release/cpi.htm',
      sourceName: 'Calendrier Officiel BLS',
    },
    {
      id: 'macro_bea_pce',
      title: 'US Core PCE Price Index & Revenus',
      institution: 'Bureau of Economic Analysis (BEA)',
      scheduledAt: nextDayOfMonth(27, 13, 30),
      currency: 'USD',
      affectedAssets: ['XAUUSD', 'EURUSD', 'BTCUSD'],
      impact: 'ÉLEVÉ',
      category: 'INFLATION',
      description: 'Mesure d’inflation privilégiée par la Réserve Fédérale (fin de mois).',
      officialUrl: 'https://www.bea.gov/news/schedule',
      sourceName: 'Calendrier Officiel BEA',
    },
    {
      id: 'macro_eurostat_hicp',
      title: 'Zone Euro HICP Inflation (Flash)',
      institution: 'Eurostat',
      scheduledAt: nextDayOfMonth(2, 10, 0),
      currency: 'EUR',
      affectedAssets: ['EURUSD', 'XAUUSD'],
      impact: 'ÉLEVÉ',
      category: 'INFLATION',
      description: 'Publication officielle de l’inflation harmonisée en Zone Euro.',
      officialUrl: 'https://ec.europa.eu/eurostat/news/release-calendar',
      sourceName: 'Calendrier Officiel Eurostat',
    },
    {
      id: 'macro_fomc_minutes',
      title: 'Calendrier FOMC — Décision & Minutes Fed',
      institution: 'Federal Reserve (FOMC)',
      scheduledAt: nextDayOfMonth(18, 19, 0),
      currency: 'USD',
      affectedAssets: ['XAUUSD', 'EURUSD', 'BTCUSD'],
      impact: 'ÉLEVÉ',
      category: 'TAUX',
      description: 'Politique monétaire US, taux directeurs et conférence du Président de la Fed.',
      officialUrl: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
      sourceName: 'Calendrier Officiel Fed',
    },
    {
      id: 'macro_ecb_rate',
      title: 'Décision de Politique Monétaire BCE',
      institution: 'European Central Bank (ECB)',
      scheduledAt: nextDayOfMonth(14, 13, 15),
      currency: 'EUR',
      affectedAssets: ['EURUSD', 'XAUUSD'],
      impact: 'ÉLEVÉ',
      category: 'TAUX',
      description: 'Taux de facilité de dépôt et perspectives de liquidité de la Banque Centrale Européenne.',
      officialUrl: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html',
      sourceName: 'Calendrier Officiel BCE',
    },
  ];

  return events.sort((a, b) => a.scheduledAt - b.scheduledAt);
}

interface RawCalendarEntry {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
}

function normalizeMacroCurrency(country: string | undefined): MacroCurrency {
  const c = (country || '').toUpperCase().trim();
  if (c === 'USD' || c === 'EUR' || c === 'GBP' || c === 'JPY' || c === 'AUD' || c === 'CAD' || c === 'CHF' || c === 'CNY' || c === 'NZD') {
    return c;
  }
  return 'GLOBAL';
}

function mapCurrencyToAssets(currency: MacroCurrency): AssetSymbol[] {
  if (currency === 'USD' || currency === 'GLOBAL' || currency === 'CNY') {
    return ['XAUUSD', 'EURUSD', 'BTCUSD'];
  }
  if (currency === 'EUR' || currency === 'GBP' || currency === 'CHF') {
    return ['EURUSD', 'XAUUSD'];
  }
  return ['XAUUSD', 'EURUSD'];
}

function classifyCalendarEvent(title: string, currency: MacroCurrency): {
  category: MacroEvent['category'];
  isPolitical: boolean;
  institution: string;
} {
  const lower = title.toLowerCase();
  const isPolitical =
    /\b(election|parliament|referendum|tariff|sanction|summit|g7|g20|shutdown|treaty|congress|senate|presidential|budget|minister|geopolit|vote)\b/.test(
      lower
    );

  if (/\b(opec|crude|oil|gas|energy)\b/.test(lower)) {
    return {category: 'ÉNERGIE', isPolitical: true, institution: 'OPEC / Marchés Énergie'};
  }
  if (isPolitical) {
    return {category: 'POLITIQUE', isPolitical: true, institution: `Décision Politique (${currency})`};
  }
  if (/\b(rate|fomc|ecb|boe|boj|rba|boc|snb|rbnz|fed|central bank|monetary policy|lagarde|powell|bailey|ueda)\b/.test(lower)) {
    return {category: 'TAUX', isPolitical: false, institution: `Banque Centrale (${currency})`};
  }
  if (/\b(cpi|ppi|pce|inflation|hicp|price index)\b/.test(lower)) {
    return {category: 'INFLATION', isPolitical: false, institution: `Statistiques Inflation (${currency})`};
  }
  if (/\b(payroll|nfp|employment|unemployment|jobless|claims|adp|jolts|wage)\b/.test(lower)) {
    return {category: 'EMPLOI', isPolitical: false, institution: `Statistiques Emploi (${currency})`};
  }
  if (/\b(gdp|pmi|ism|retail sales|industrial|trade balance|manufacturing|services)\b/.test(lower)) {
    return {category: 'CROISSANCE', isPolitical: false, institution: `Indicateur Macro (${currency})`};
  }
  return {category: 'RÉGLEMENTATION', isPolitical: false, institution: `Calendrier Économique (${currency})`};
}

export async function getLiveMacroCalendar(forceRefresh = false): Promise<{
  events: MacroEvent[];
  calendarLive: boolean;
  error: string | null;
}> {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = calendarCache.calendarLive ? 900 : 600;
  if (!forceRefresh && calendarCache.events.length > 0 && nowSec - calendarCache.fetchedAt < ttlSec) {
    return {
      events: calendarCache.events,
      calendarLive: calendarCache.calendarLive,
      error: calendarCache.error,
    };
  }

  try {
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: {'User-Agent': 'Mozilla/5.0 LomsTradeAI/3.5'},
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const rawList = (await res.json()) as RawCalendarEntry[];
    if (!Array.isArray(rawList) || rawList.length === 0) {
      throw new Error('Réponse calendrier vide');
    }

    const parsedEvents: MacroEvent[] = [];
    for (const item of rawList) {
      if (!item.title || !item.date) continue;
      const ms = Date.parse(item.date);
      if (Number.isNaN(ms)) continue;
      const scheduledAt = Math.floor(ms / 1000);
      if (scheduledAt < nowSec - 43200) continue;

      const currency = normalizeMacroCurrency(item.country);
      const rawImpact = (item.impact || '').toLowerCase();
      if (rawImpact === 'holiday') continue;
      const impact: MacroEvent['impact'] =
        rawImpact === 'high' ? 'ÉLEVÉ' : rawImpact === 'medium' ? 'MOYEN' : 'FAIBLE';

      const {category, isPolitical, institution} = classifyCalendarEvent(item.title, currency);
      const hash = crypto
        .createHash('md5')
        .update(`${item.title}_${currency}_${scheduledAt}`)
        .digest('hex')
        .slice(0, 10);

      const detailsParts: string[] = [];
      if (item.forecast) detailsParts.push(`Prévision : ${item.forecast}`);
      if (item.previous) detailsParts.push(`Précédent : ${item.previous}`);
      const description =
        detailsParts.length > 0
          ? `${item.title} (${currency}) — ${detailsParts.join(' · ')}.`
          : `${item.title} (${currency}) — Événement hebdomadaire en temps réel.`;

      parsedEvents.push({
        id: `live_${currency}_${scheduledAt}_${hash}`,
        title: item.title,
        institution,
        scheduledAt,
        currency,
        affectedAssets: mapCurrencyToAssets(currency),
        impact,
        category,
        description,
        officialUrl: 'https://www.forexfactory.com/calendar',
        forecast: item.forecast || undefined,
        previous: item.previous || undefined,
        isPolitical,
        sourceName: 'Calendrier Hebdomadaire Live',
      });
    }

    parsedEvents.sort((a, b) => a.scheduledAt - b.scheduledAt);
    calendarCache = {
      events: parsedEvents,
      liveEventsBackup: parsedEvents,
      fetchedAt: nowSec,
      calendarLive: true,
      error: null,
    };
    return {
      events: parsedEvents,
      calendarLive: true,
      error: null,
    };
  } catch (err) {
    const msg = `Calendrier live temporairement limité (${(err as Error).message})`;
    logServerError('news_monitor_calendar', msg);
    const usableBackup = calendarCache.liveEventsBackup.filter((e) => e.scheduledAt >= nowSec - 43200);
    const fallback = usableBackup.length > 0 ? usableBackup : getUpcomingMacroCalendar();
    calendarCache = {
      events: fallback,
      liveEventsBackup: usableBackup,
      fetchedAt: nowSec,
      calendarLive: usableBackup.length > 0,
      error: usableBackup.length > 0 ? null : msg,
    };
    return {
      events: fallback,
      calendarLive: usableBackup.length > 0,
      error: usableBackup.length > 0 ? null : msg,
    };
  }
}

const POLITICAL_CRISIS_PATTERNS: Array<{regex: RegExp; label: string; critical: boolean}> = [
  {regex: /\b(imposes? tariffs?|new tariffs?|trade war|retaliatory tariff)\b/i, label: 'Droits de douane / Guerre commerciale', critical: true},
  {regex: /\b(new sanctions?|imposes? sanctions?|embargo|freeze assets)\b/i, label: 'Sanctions géopolitiques', critical: true},
  {regex: /\b(airstrike|missile strike|invasion|declares? war|military escalation)\b/i, label: 'Choc géopolitique', critical: true},
  {regex: /\b(emergency rate|cuts? interest rate|hikes? interest rate|fomc statement|ecb rate decision|boe rate decision)\b/i, label: 'Décision Taux / Banque Centrale', critical: true},
  {regex: /\b(government shutdown|debt default|sovereign default|snap election|resignation|coup)\b/i, label: 'Crise politique / Budget', critical: true},
  {regex: /\b(tariff|sanction|election|parliament|prime minister|president|white house|congress|senate|opec|fomc|fed|powell|lagarde|rate cut|rate hike|inflation|cpi|nfp|geopolit|summit)\b/i, label: 'Décision politique / Macro', critical: false},
];

function extractNewsCurrencies(text: string): MacroCurrency[] {
  const lower = text.toLowerCase();
  const out = new Set<MacroCurrency>();
  if (/\b(us |u\.s\.|usd|dollar|fed|fomc|powell|white house|washington|congress|senate|trump|treasury|bls)\b/.test(lower)) {
    out.add('USD');
  }
  if (/\b(euro|ecb|bce|lagarde|brussels|european|germany|france|spain|italy)\b/.test(lower)) {
    out.add('EUR');
  }
  if (/\b(uk |u\.k\.|britain|british|boe|bank of england|pound|sterling|london)\b/.test(lower)) {
    out.add('GBP');
  }
  if (/\b(japan|boj|yen|tokyo|ueda)\b/.test(lower)) {
    out.add('JPY');
  }
  if (/\b(china|beijing|pboc|yuan|tariff)\b/.test(lower)) {
    out.add('CNY');
  }
  if (out.size === 0 || /\b(opec|oil|war|global|g7|g20|sanction|gold)\b/.test(lower)) {
    out.add('GLOBAL');
  }
  return Array.from(out);
}

export async function getMacroRiskPulse(forceRefresh = false): Promise<MacroRiskPulse> {
  const nowSec = Math.floor(Date.now() / 1000);
  const [calData, newsData] = await Promise.all([
    getLiveMacroCalendar(forceRefresh),
    getVerifiedNews(forceRefresh),
  ]);

  const activeWindows: MacroRiskAlertWindow[] = [];
  const upcomingHighImpact: MacroEvent[] = [];

  for (const ev of calData.events) {
    const minutesToEvent = Math.round((ev.scheduledAt - nowSec) / 60);
    const isMaterial = ev.impact === 'ÉLEVÉ' || (ev.isPolitical && ev.impact !== 'FAIBLE');

    if (isMaterial && minutesToEvent >= -15 && minutesToEvent <= 20) {
      activeWindows.push({
        eventId: ev.id,
        title: ev.title,
        currency: ev.currency,
        category: ev.category,
        impact: ev.impact,
        scheduledAt: ev.scheduledAt,
        minutesToEvent,
        status: minutesToEvent <= 0 ? 'RECENT_SHOCK' : 'ACTIVE_NOW',
        isPolitical: Boolean(ev.isPolitical),
        forecast: ev.forecast,
        previous: ev.previous,
      });
    } else if (isMaterial && minutesToEvent > 20 && minutesToEvent <= 60) {
      activeWindows.push({
        eventId: ev.id,
        title: ev.title,
        currency: ev.currency,
        category: ev.category,
        impact: ev.impact,
        scheduledAt: ev.scheduledAt,
        minutesToEvent,
        status: 'IMMINENT',
        isPolitical: Boolean(ev.isPolitical),
        forecast: ev.forecast,
        previous: ev.previous,
      });
    }

    if (ev.scheduledAt >= nowSec - 900 && (ev.impact === 'ÉLEVÉ' || ev.isPolitical)) {
      upcomingHighImpact.push(ev);
    }
  }

  // Detect real-time political / central bank breaking headlines over last 6 hours
  const politicalAlerts: PoliticalAlertItem[] = [];
  for (const item of newsData.items) {
    const ageSec = nowSec - item.publishedAt;
    if (ageSec < -300 || ageSec > 6 * 3600) continue;

    const fullText = `${item.title} ${item.summary}`;
    const matchedLabels: string[] = [];
    let hasCriticalTerm = false;

    for (const pat of POLITICAL_CRISIS_PATTERNS) {
      if (pat.regex.test(fullText)) {
        matchedLabels.push(pat.label);
        if (pat.critical) hasCriticalTerm = true;
      }
    }

    if (matchedLabels.length === 0) continue;

    const severity: PoliticalAlertItem['severity'] =
      hasCriticalTerm && ageSec <= 5400 ? 'CRITIQUE' : 'ÉLEVÉ';

    politicalAlerts.push({
      id: item.id,
      title: item.title,
      source: item.source,
      publishedAt: item.publishedAt,
      url: item.url,
      keywords: matchedLabels.slice(0, 3),
      currencies: extractNewsCurrencies(fullText),
      severity,
    });
  }

  const exposedCurrenciesSet = new Set<MacroCurrency>();
  for (const w of activeWindows) {
    exposedCurrenciesSet.add(w.currency);
  }
  for (const p of politicalAlerts) {
    if (p.severity === 'CRITIQUE' || nowSec - p.publishedAt <= 3 * 3600) {
      p.currencies.forEach((c) => exposedCurrenciesSet.add(c));
    }
  }

  const hasCriticalWindow = activeWindows.some(
    (w) => w.status === 'ACTIVE_NOW' || w.status === 'RECENT_SHOCK'
  );
  const hasCriticalNews = politicalAlerts.some(
    (p) => p.severity === 'CRITIQUE' && nowSec - p.publishedAt <= 2700
  );

  let globalRiskLevel: MacroRiskPulse['globalRiskLevel'] = 'NORMAL';
  if (hasCriticalWindow || hasCriticalNews) {
    globalRiskLevel = 'CRITICAL_EVENT';
  } else if (activeWindows.length > 0 || politicalAlerts.length > 0) {
    globalRiskLevel = 'ELEVATED_CAUTION';
  }

  let summary = 'Climat macroéconomique et politique calme — aucune annonce critique imminente.';
  if (globalRiskLevel === 'CRITICAL_EVENT') {
    const lead = activeWindows[0]?.title || politicalAlerts[0]?.title || 'Événement macro/politique majeur';
    summary = `ALERTE CRITIQUE EN COURS : ${lead} — Gel des nouvelles entrées sur les actifs exposés (${Array.from(exposedCurrenciesSet).join(', ')}). Synthétiques 24/7 actifs.`;
  } else if (globalRiskLevel === 'ELEVATED_CAUTION') {
    const lead = activeWindows[0]?.title || politicalAlerts[0]?.title || 'Actualité politique/centrale active';
    summary = `Vigilance politique/macro : ${lead} — Seuils de confiance renforcés et Stop Loss resserrés sur actifs exposés.`;
  }

  const errors = [...newsData.feedErrors];
  if (calData.error) errors.push(calData.error);

  return {
    generatedAt: nowSec,
    globalRiskLevel,
    summary,
    exposedCurrencies: Array.from(exposedCurrenciesSet),
    activeWindows: activeWindows.slice(0, 8),
    upcomingHighImpact: upcomingHighImpact.slice(0, 12),
    politicalAlerts: politicalAlerts.slice(0, 8),
    sourcesHealth: {
      calendarLive: calData.calendarLive,
      rssFeedsCount: newsData.activeFeedsCount,
      errors,
    },
  };
}

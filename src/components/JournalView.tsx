import React, {useMemo, useState} from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Briefcase,
  Database,
  Download,
  Flame,
  Layers,
  LineChart,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import {
  ActivityTraceCategory,
  ActivityTraceRecord,
  AISynthesis,
  AssetSymbol,
  AutoTradeRecord,
  ForecastRecord,
  getStreakMilestoneInfo,
  JournalAssetSummary,
  MarketAssetCategory,
  PerformanceBucket,
  PerformanceTrendPoint,
  Timeframe,
} from '../../shared/types';
import {derivClient} from '../services/derivWsClient';
import {formatLocalTime, formatPrice} from '../utils/formatters';
import {buildMarketCatalog, CATEGORY_LABELS_FR} from '../utils/marketCatalog';
import {PerformanceAnalyticsPanel} from './PerformanceAnalyticsPanel';

interface JournalViewProps {
  performance: PerformanceBucket[];
  trends: Partial<Record<AssetSymbol, PerformanceTrendPoint[]>>;
  globalTrend?: PerformanceTrendPoint[];
  allAssetSummaries?: JournalAssetSummary[];
  availableSymbols?: string[];
  forecasts: ForecastRecord[];
  analyses: AISynthesis[];
  autoTrades?: AutoTradeRecord[];
  activityTraces?: ActivityTraceRecord[];
  onRefreshJournal: () => Promise<void>;
  onOpenAndroidModal: () => void;
  onOpenAssetChart?: (symbol: AssetSymbol) => void;
}

const TrendChart: React.FC<{points: PerformanceTrendPoint[]; symbol: string}> = ({points, symbol}) => {
  if (points.length === 0) {
    return (
      <div className="py-6 text-center text-xs text-slate-500 border-t border-[#1A2942]">
        Aucune prévision clôturée pour tracer la courbe de tendance sur {symbol}. Les prévisions IA sont évaluées
        automatiquement dès clôture de la bougie cible.
      </div>
    );
  }

  const width = 640;
  const height = 160;
  const padX = 28;
  const padY = 18;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const getX = (idx: number) =>
    points.length === 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
  const getY = (pct: number) => padY + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const polyline = points.map((p, i) => `${getX(i)},${getY(p.rollingWinRatePct)}`).join(' ');
  const areaPath =
    points.length > 1
      ? `M ${getX(0)},${padY + plotH} L ${points.map((p, i) => `${getX(i)},${getY(p.rollingWinRatePct)}`).join(' L ')} L ${getX(points.length - 1)},${padY + plotH} Z`
      : '';

  const latest = points[points.length - 1];

  return (
    <div className="space-y-3 pt-2 border-t border-[#1A2942]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-slate-400">
          Évolution du taux descriptif cumulé ({points.length} prévision{points.length > 1 ? 's' : ''} évaluée
          {points.length > 1 ? 's' : ''})
        </div>
        <div className="flex items-center gap-4 font-mono tabular-nums">
          <span className="text-teal-400 font-semibold">Taux actuel : {latest.rollingWinRatePct}%</span>
          <span className={latest.cumulativeNetScore >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            Score net : {latest.cumulativeNetScore >= 0 ? '+' : ''}
            {latest.cumulativeNetScore}
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-40 min-w-[320px]">
          {[0, 50, 100].map((pct) => {
            const y = getY(pct);
            return (
              <g key={pct}>
                <line x1={padX} y1={y} x2={width - padX} y2={y} stroke="#1A2942" strokeDasharray="4 4" />
                <text x={4} y={y + 4} fill="#64748B" fontSize="10" fontFamily="JetBrains Mono, monospace">
                  {pct}%
                </text>
              </g>
            );
          })}

          {areaPath && <path d={areaPath} fill="#14B8A6" fillOpacity="0.12" />}
          {points.length > 1 && (
            <polyline fill="none" stroke="#14B8A6" strokeWidth="2.5" strokeLinejoin="round" points={polyline} />
          )}

          {points.map((p, i) => {
            const cx = getX(i);
            const cy = getY(p.rollingWinRatePct);
            const dotColor =
              p.status === 'CORRECTE' ? '#10B981' : p.status === 'INCORRECTE' ? '#F43F5E' : '#94A3B8';
            return <circle key={p.forecastId} cx={cx} cy={cy} r="3.5" fill={dotColor} stroke="#060B16" strokeWidth="1.5" />;
          })}
        </svg>
      </div>
    </div>
  );
};

export const JournalView: React.FC<JournalViewProps> = ({
  performance,
  trends,
  globalTrend = [],
  allAssetSummaries = [],
  availableSymbols = [],
  forecasts,
  analyses,
  autoTrades = [],
  activityTraces = [],
  onRefreshJournal,
  onOpenAndroidModal,
  onOpenAssetChart,
}) => {
  const [selectedAsset, setSelectedAsset] = useState<string>('ALL');
  const [selectedTf, setSelectedTf] = useState<'ALL' | Timeframe>('ALL');
  const [summaryCategory, setSummaryCategory] = useState<'ALL' | MarketAssetCategory>('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [traceCat, setTraceCat] = useState<'ALL' | ActivityTraceCategory>('ALL');
  const [traceSearch, setTraceSearch] = useState('');

  const catalog = useMemo(() => buildMarketCatalog(derivClient.getCachedDiscoveredSymbols()), []);

  const allSelectorSymbols = useMemo(() => {
    const set = new Set<string>(['BTCUSD', 'XAUUSD', 'EURUSD']);
    for (const s of availableSymbols) set.add(s);
    for (const a of allAssetSummaries) set.add(a.symbol);
    for (const c of catalog) set.add(c.symbol);
    return Array.from(set);
  }, [availableSymbols, allAssetSummaries, catalog]);

  const assetBuckets = useMemo(() => {
    if (selectedAsset !== 'ALL') {
      return performance.filter((b) => b.symbol === selectedAsset);
    }
    // Aggregate across ALL tracked assets cleanly per timeframe
    const byTf = new Map<Timeframe, PerformanceBucket>();
    for (const b of performance) {
      const existing = byTf.get(b.timeframe) || {
        symbol: 'ALL',
        timeframe: b.timeframe,
        total: 0,
        evaluated: 0,
        pending: 0,
        correct: 0,
        incorrect: 0,
        neutral: 0,
        descriptiveRatePct: null,
        sampleReliable: false,
        firstObservedAt: null,
        lastObservedAt: null,
      };
      existing.total += b.total;
      existing.evaluated += b.evaluated;
      existing.pending += b.pending;
      existing.correct += b.correct;
      existing.incorrect += b.incorrect;
      existing.neutral += b.neutral;
      const dir = existing.correct + existing.incorrect;
      existing.descriptiveRatePct = dir > 0 ? Math.round((existing.correct / dir) * 1000) / 10 : null;
      existing.sampleReliable = existing.evaluated >= 10;
      byTf.set(b.timeframe, existing);
    }
    return Array.from(byTf.values());
  }, [performance, selectedAsset]);

  const assetTrends = useMemo(() => {
    const base = selectedAsset === 'ALL' ? globalTrend : trends[selectedAsset] || [];
    return base.filter((t) => selectedTf === 'ALL' || t.timeframe === selectedTf);
  }, [selectedAsset, selectedTf, globalTrend, trends]);

  const filteredForecasts = useMemo(
    () =>
      forecasts.filter(
        (f) =>
          (selectedAsset === 'ALL' || f.symbol === selectedAsset) &&
          (selectedTf === 'ALL' || f.timeframe === selectedTf)
      ),
    [forecasts, selectedAsset, selectedTf]
  );

  const filteredAnalyses = useMemo(
    () =>
      analyses.filter(
        (a) =>
          (selectedAsset === 'ALL' || a.symbol === selectedAsset) &&
          (selectedTf === 'ALL' || a.timeframe === selectedTf)
      ),
    [analyses, selectedAsset, selectedTf]
  );

  const filteredAutoTrades = useMemo(
    () =>
      autoTrades.filter(
        (t) =>
          (selectedAsset === 'ALL' || t.symbol === selectedAsset) &&
          (selectedTf === 'ALL' || t.timeframe === selectedTf)
      ),
    [autoTrades, selectedAsset, selectedTf]
  );

  // Executive KPIs computed over current filter scope
  const executiveKpis = useMemo(() => {
    const evaluatedFc = filteredForecasts.filter((f) => f.status !== 'EN_ATTENTE');
    const correctFc = evaluatedFc.filter((f) => f.status === 'CORRECTE').length;
    const incorrectFc = evaluatedFc.filter((f) => f.status === 'INCORRECTE').length;
    const pendingFc = filteredForecasts.filter((f) => f.status === 'EN_ATTENTE').length;
    const dirTotal = correctFc + incorrectFc;
    const forecastWinRate = dirTotal > 0 ? Math.round((correctFc / dirTotal) * 1000) / 10 : null;

    // Best win streak across closed forecasts + auto trades
    let bestStreak = 0;
    let curStreak = 0;
    const orderedOutcomes = [
      ...evaluatedFc.map((f) => ({ts: f.evaluatedAt || f.createdAt, win: f.status === 'CORRECTE'})),
      ...filteredAutoTrades
        .filter((t) => t.status !== 'OPEN' && t.pnl !== null)
        .map((t) => ({ts: (t.closedAt || t.openedAt) / 1000, win: (t.pnl || 0) > 0})),
    ].sort((a, b) => a.ts - b.ts);

    for (const item of orderedOutcomes) {
      if (item.win) {
        curStreak += 1;
        if (curStreak > bestStreak) bestStreak = curStreak;
      } else {
        curStreak = 0;
      }
    }

    const totalAutoPnl = filteredAutoTrades.reduce((acc, t) => acc + (t.pnl || 0), 0);
    const closedAutoWins = filteredAutoTrades.filter((t) => (t.pnl || 0) > 0).length;
    const closedAutoTotal = filteredAutoTrades.filter((t) => t.status !== 'OPEN').length;
    const summaryNetPnl = allAssetSummaries.reduce((acc, s) => acc + s.netPnlUsd, 0);
    const activeAssetsCount = Math.max(allAssetSummaries.length, allSelectorSymbols.length);

    return {
      forecastWinRate,
      correctFc,
      incorrectFc,
      pendingFc,
      bestStreak,
      curStreak,
      totalNetPnl: Number((summaryNetPnl !== 0 ? summaryNetPnl : totalAutoPnl).toFixed(2)),
      closedAutoWins,
      closedAutoTotal,
      activeAssetsCount,
      tracesCount: activityTraces.length,
    };
  }, [filteredForecasts, filteredAutoTrades, allAssetSummaries, allSelectorSymbols.length, activityTraces.length]);

  const filteredSummaries = useMemo(() => {
    return allAssetSummaries.filter(
      (s) =>
        (summaryCategory === 'ALL' || s.assetCategory === summaryCategory) &&
        (selectedAsset === 'ALL' || s.symbol === selectedAsset)
    );
  }, [allAssetSummaries, summaryCategory, selectedAsset]);

  const filteredTraces = useMemo(() => {
    const q = traceSearch.trim().toLowerCase();
    return activityTraces.filter((tr) => {
      if (traceCat !== 'ALL' && tr.category !== traceCat) return false;
      if (selectedAsset !== 'ALL' && tr.symbol && tr.symbol !== selectedAsset) return false;
      if (!q) return true;
      return (
        tr.action.toLowerCase().includes(q) ||
        tr.details.toLowerCase().includes(q) ||
        tr.actorName.toLowerCase().includes(q) ||
        (tr.symbol || '').toLowerCase().includes(q)
      );
    });
  }, [activityTraces, traceCat, traceSearch, selectedAsset]);

  const handleExportTracesCsv = () => {
    const header = ['id', 'date', 'category', 'severity', 'actor', 'symbol', 'action', 'details'].join(',');
    const rows = filteredTraces.map((tr) =>
      [
        tr.id,
        new Date(tr.createdAt).toISOString(),
        tr.category,
        tr.severity,
        tr.actorName,
        tr.symbol || '',
        tr.action,
        tr.details,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lomstrade-audit-traces-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshJournal();
    } finally {
      setRefreshing(false);
    }
  };

  const streakMeta = getStreakMilestoneInfo(executiveKpis.bestStreak);

  return (
    <div className="space-y-4 pb-16">
      {/* Header & Multi-Asset Filter Controls */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold text-white flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-teal-400" />
              <span>Journal Analytique Complet · Tous Actifs Deriv</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Suivi consolidé &amp; isolé sur Volatilité/Synthétiques, Forex, Matières Premières, Crypto &amp; Indices + Audit Temps Réel.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0A1324] border border-[#1A2942] hover:border-teal-500/40 text-slate-200 text-xs font-medium min-h-[44px] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Évaluer &amp; Actualiser
            </button>
            <button
              type="button"
              onClick={onOpenAndroidModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A1324] border border-teal-500/40 text-teal-300 hover:bg-teal-500/10 text-xs font-medium whitespace-nowrap shrink-0 min-h-[44px] cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              Android / APK
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A2942]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'BTCUSD', 'XAUUSD', 'EURUSD', 'frxGBPUSD', 'frxUSDJPY', 'cryETHUSD', 'OTC_NDX', 'R_100', 'R_75', 'BOOM1000'] as const).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSelectedAsset(sym)}
                className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 min-h-[38px] cursor-pointer ${
                  selectedAsset === sym
                    ? 'bg-teal-500 text-slate-950 font-bold'
                    : 'bg-[#0A1324] border border-[#1A2942] text-slate-300 hover:text-white'
                }`}
              >
                {sym === 'ALL' ? 'Tous Actifs Deriv' : sym}
              </button>
            ))}

            <select
              value={selectedAsset}
              onChange={(e) => setSelectedAsset(e.target.value)}
              aria-label="Filtrer par n'importe quel actif Deriv"
              className="bg-[#0A1324] border border-[#1A2942] text-teal-300 rounded-lg px-3 py-2 text-xs font-mono min-h-[38px] max-w-[220px]"
            >
              <option value="ALL">Catalogue complet ({allSelectorSymbols.length} actifs)</option>
              {allSelectorSymbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0A1324] border border-[#1A2942] rounded-xl overflow-x-auto">
            {(['ALL', 'M1', 'M5', 'M15', 'M45', 'H1', 'H4', 'D1', 'W1'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTf(tf)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 min-h-[36px] cursor-pointer ${
                  selectedTf === tf ? 'bg-slate-800 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tf === 'ALL' ? 'Toutes UT' : tf}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Executive KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-3.5 space-y-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-400" />
            <span>Réussite Prévisions</span>
          </div>
          <div className="text-xl font-extrabold font-mono text-emerald-400 tabular-nums">
            {executiveKpis.forecastWinRate !== null ? `${executiveKpis.forecastWinRate}%` : '—'}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {executiveKpis.correctFc}✓ / {executiveKpis.incorrectFc}✗ · {executiveKpis.pendingFc} attente
          </div>
        </div>

        <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-3.5 space-y-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-teal-400" />
            <span>Résultat Net Enregistré</span>
          </div>
          <div
            className={`text-xl font-extrabold font-mono tabular-nums ${
              executiveKpis.totalNetPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {executiveKpis.totalNetPnl >= 0 ? '+' : ''}${executiveKpis.totalNetPnl.toLocaleString('fr-FR')}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            Auto-Trades : {executiveKpis.closedAutoWins}/{executiveKpis.closedAutoTotal} gagnés
          </div>
        </div>

        <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-3.5 space-y-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>Meilleure Suite Gains</span>
          </div>
          <div className="text-xl font-extrabold font-mono text-amber-300 tabular-nums">
            {executiveKpis.bestStreak}W
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            Série active : {executiveKpis.curStreak}W · {streakMeta.tierLabel}
          </div>
        </div>

        <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-3.5 space-y-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Couverture Actifs Deriv</span>
          </div>
          <div className="text-xl font-extrabold font-mono text-white tabular-nums">
            {executiveKpis.activeAssetsCount}
          </div>
          <div className="text-[11px] text-slate-500">
            5 classes · {filteredAnalyses.length} synthèses IA
          </div>
        </div>

        <div className="rounded-2xl bg-[#0B101B] border border-white/10 p-3.5 space-y-1 col-span-2 md:col-span-1">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-indigo-400" />
            <span>Traces Temps Réel</span>
          </div>
          <div className="text-xl font-extrabold font-mono text-indigo-300 tabular-nums">
            {executiveKpis.tracesCount}
          </div>
          <div className="text-[11px] text-slate-500">Audit SQLite persisté 24/7</div>
        </div>
      </section>

      {/* Multi-Period Trade Accounting (% Gains, Pertes, Chiffre d'affaires, Marge: Heure -> An) */}
      <PerformanceAnalyticsPanel />

      {/* All-Asset Deriv Breakdown Table */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#1A2942] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold text-white">
              Ventilation Multi-Actifs Deriv ({filteredSummaries.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                {id: 'ALL', label: 'Tous'},
                {id: 'SYNTHETIC', label: 'Synthétiques'},
                {id: 'FOREX', label: 'Forex'},
                {id: 'COMMODITIES', label: 'Matières'},
                {id: 'CRYPTO', label: 'Crypto'},
                {id: 'INDICES', label: 'Indices'},
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSummaryCategory(cat.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  summaryCategory === cat.id
                    ? 'bg-teal-500 text-slate-950 font-bold'
                    : 'bg-[#0A1324] border border-[#1A2942] text-slate-300 hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSummaries.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Aucune activité enregistrée pour cette catégorie. Ouvre un actif sur le graphique ou lance une analyse IA pour alimenter le journal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0A1324] text-slate-400 text-[11px] uppercase">
                <tr>
                  <th className="px-4 py-2.5">Actif</th>
                  <th className="px-4 py-2.5">Catégorie</th>
                  <th className="px-4 py-2.5 text-right">Prévisions IA</th>
                  <th className="px-4 py-2.5 text-right">Taux Prévisions</th>
                  <th className="px-4 py-2.5 text-right">Trades Exécutés</th>
                  <th className="px-4 py-2.5 text-right">Net PnL</th>
                  <th className="px-4 py-2.5 text-right">Signaux Salon</th>
                  {onOpenAssetChart && <th className="px-4 py-2.5 text-right">Graphique</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2942] font-mono tabular-nums">
                {filteredSummaries.slice(0, 30).map((row) => (
                  <tr key={row.symbol} className="hover:bg-[#0A1324]/70">
                    <td className="px-4 py-2.5 font-bold text-white">
                      <button
                        type="button"
                        onClick={() => setSelectedAsset(row.symbol)}
                        className="hover:text-teal-300 cursor-pointer"
                      >
                        {row.symbol}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 font-sans text-slate-400">
                      {CATEGORY_LABELS_FR[row.assetCategory] || row.assetCategory}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300">
                      {row.forecastsCorrect}/{row.forecastsEvaluated} ({row.forecastsTotal} total)
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold">
                      {row.forecastsRatePct !== null ? (
                        <span className={row.forecastsRatePct >= 50 ? 'text-emerald-400' : 'text-rose-400'}>
                          {row.forecastsRatePct}%
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-300">
                      {row.tradesWins}/{row.tradesCount}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold ${
                        row.netPnlUsd > 0 ? 'text-emerald-400' : row.netPnlUsd < 0 ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      {row.netPnlUsd >= 0 ? '+' : ''}${row.netPnlUsd.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-teal-300">{row.signalsCount}</td>
                    {onOpenAssetChart && (
                      <td className="px-4 py-2.5 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => onOpenAssetChart(row.symbol)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-300 hover:text-teal-200 cursor-pointer"
                        >
                          <LineChart className="w-3.5 h-3.5" />
                          <span>Ouvrir</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Performance Trends Curve */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-teal-400" />
          <h2 className="text-sm font-semibold text-white">
            Courbe de Performance · {selectedAsset === 'ALL' ? 'Tous Actifs Deriv' : selectedAsset}{' '}
            {selectedTf !== 'ALL' ? `(${selectedTf})` : '(Toutes unités)'}
          </h2>
        </div>
        <TrendChart points={assetTrends} symbol={selectedAsset === 'ALL' ? 'Tous Actifs' : selectedAsset} />
      </section>

      {/* Isolated Performance Matrix by Timeframe */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">
            Performance descriptive · {selectedAsset === 'ALL' ? 'Tous Actifs' : selectedAsset} (par unité de temps)
          </h2>
          <span className="text-[11px] text-slate-400">
            Fiabilité statistique requiert ≥ 10 prévisions évaluées par unité
          </span>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 pt-2">
          {assetBuckets.map((b) => {
            const rate = b.descriptiveRatePct ?? 0;
            return (
              <div
                key={b.timeframe}
                className="rounded-xl bg-[#0A1324] border border-[#1A2942] p-2.5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold text-white">{b.timeframe}</span>
                  <span
                    className={
                      b.descriptiveRatePct === null
                        ? 'text-slate-500'
                        : rate >= 50
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                    }
                  >
                    {b.descriptiveRatePct !== null ? `${b.descriptiveRatePct}%` : '—'}
                  </span>
                </div>

                <div className="w-full h-1.5 bg-slate-800 rounded-full my-2 overflow-hidden">
                  <div
                    className={`h-full ${rate >= 50 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                    style={{width: `${Math.min(100, Math.max(0, rate))}%`}}
                  />
                </div>

                <div className="text-[10px] font-mono tabular-nums text-slate-400 space-y-0.5">
                  <div>
                    Éval: {b.evaluated} · Att: {b.pending}
                  </div>
                  <div>
                    <span className="text-emerald-400">✓{b.correct}</span>{' '}
                    <span className="text-rose-400">✗{b.incorrect}</span>{' '}
                    <span className="text-slate-500">≈{b.neutral}</span>
                  </div>
                  {!b.sampleReliable && <div className="text-amber-400 font-sans">Échant. insuff.</div>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Forecasts History */}
        <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Prévisions automatiques ({selectedAsset === 'ALL' ? 'Tous Actifs' : selectedAsset}
            {selectedTf !== 'ALL' ? ` · ${selectedTf}` : ''})
          </h2>
          {filteredForecasts.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              Aucune prévision enregistrée pour cette combinaison. Lancez une synthèse IA sur l’écran Marché pour
              enregistrer et suivre automatiquement les prévisions.
            </p>
          ) : (
            <div className="divide-y divide-[#1A2942] max-h-96 overflow-y-auto pr-1">
              {filteredForecasts.slice(0, 30).map((f) => {
                const statusColor =
                  f.status === 'CORRECTE'
                    ? 'text-emerald-400'
                    : f.status === 'INCORRECTE'
                      ? 'text-rose-400'
                      : f.status === 'NEUTRE'
                        ? 'text-slate-300'
                        : 'text-amber-300';
                return (
                  <div key={f.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-medium text-white flex items-center gap-1.5">
                        <span>{f.symbol}</span>
                        <span>·</span>
                        <span className="font-mono text-teal-400">{f.timeframe}</span>
                        <span>·</span>
                        <span className={f.predictedDirection === 'HAUSSE' ? 'text-emerald-400' : 'text-rose-400'}>
                          {f.predictedDirection}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Réf {formatPrice(f.symbol, f.referencePrice)} →{' '}
                        {f.actualClosePrice !== null
                          ? `Clôture ${formatPrice(f.symbol, f.actualClosePrice)}`
                          : 'Clôture en attente'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatLocalTime(f.createdAt)} · Score {f.concordanceScore}/100
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-semibold ${statusColor}`}>{f.status.replace('_', ' ')}</div>
                      {f.priceDeltaPct !== null && (
                        <div className="text-[11px] font-mono tabular-nums text-slate-400">
                          {f.priceDeltaPct >= 0 ? '+' : ''}
                          {f.priceDeltaPct.toFixed(3)}%
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* AI Synthesis History with Deeper Context */}
        <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Synthèses IA détaillées ({selectedAsset === 'ALL' ? 'Tous Actifs' : selectedAsset})
          </h2>
          {filteredAnalyses.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              Aucune synthèse IA enregistrée pour ce filtre.
            </p>
          ) : (
            <div className="divide-y divide-[#1A2942] max-h-96 overflow-y-auto pr-1">
              {filteredAnalyses.slice(0, 20).map((a) => (
                <div key={a.id} className="py-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      {a.symbol} · <span className="font-mono text-teal-400">{a.unitePrincipale}</span> · {a.decision}
                    </span>
                    <span className="font-mono tabular-nums text-teal-300 font-bold">
                      {a.confianceStructurelle}/100
                    </span>
                  </div>
                  <p className="text-slate-200">{a.tendance}</p>
                  <div className="text-[11px] text-slate-400 space-y-0.5">
                    <div>
                      <span className="text-slate-300 font-semibold">Confirmation :</span> {a.confirmation}
                    </div>
                    <div>
                      <span className="text-slate-300 font-semibold">Invalidation :</span> {a.invalidation}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 pt-1">
                    Entrée {a.entree} · SL {a.stopLoss}
                    {a.tps?.[0] ? ` · TP1 ${a.tps[0]}` : ''} · {a.provider} · {formatLocalTime(a.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Auto & Deriv Executed Positions */}
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1A2942] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            Journal des Positions Auto &amp; Terminal ({filteredAutoTrades.length})
          </h2>
        </div>
        {filteredAutoTrades.length === 0 ? (
          <div className="p-5 text-xs text-slate-400">Aucune position automatisée enregistrée sur ce filtre.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0A1324] text-slate-400 text-[11px] uppercase">
                <tr>
                  <th className="px-4 py-2.5">Actif / UT</th>
                  <th className="px-4 py-2.5">Sens</th>
                  <th className="px-4 py-2.5">Compte</th>
                  <th className="px-4 py-2.5 text-right">Mise</th>
                  <th className="px-4 py-2.5 text-right">Entrée / SL / TP</th>
                  <th className="px-4 py-2.5 text-right">PnL ($)</th>
                  <th className="px-4 py-2.5 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2942] font-mono tabular-nums">
                {filteredAutoTrades.slice(0, 25).map((tr) => (
                  <tr key={tr.id} className="hover:bg-[#0A1324]/60">
                    <td className="px-4 py-2.5 font-bold text-white">
                      {tr.symbol} <span className="text-teal-400 font-normal">{tr.timeframe}</span>
                    </td>
                    <td className={`px-4 py-2.5 font-bold ${tr.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {tr.direction}
                    </td>
                    <td className="px-4 py-2.5 text-slate-300">{tr.accountMode}</td>
                    <td className="px-4 py-2.5 text-right text-white">${tr.stake.toFixed(2)}</td>
                    <td className="px-4 py-2.5 text-right text-slate-400">
                      {tr.entryPrice} / {tr.stopLoss} / {tr.takeProfit}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold ${
                        (tr.pnl || 0) > 0 ? 'text-emerald-400' : (tr.pnl || 0) < 0 ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      {tr.pnl !== null ? `${tr.pnl >= 0 ? '+' : ''}$${tr.pnl.toFixed(2)}` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-sans text-[11px] text-slate-300">{tr.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Real-Time Persistent Audit Trail & Activity Traces */}
      <section className="rounded-2xl bg-[#0B101B] border border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-300">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Traces &amp; Audit Temps Réel (Base de Données Live)</span>
                <span className="text-[11px] font-mono text-emerald-300 tabular-nums">
                  {activityTraces.length} enregistrées
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Chaque mouvement, navigation, abonnement, trade, alarme, chat et événement de sécurité est persisté immédiatement.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportTracesCsv}
            disabled={filteredTraces.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#070A10] border border-white/15 hover:border-teal-400/50 text-xs font-semibold text-teal-300 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                {id: 'ALL', label: 'Toutes'},
                {id: 'TRADING', label: 'Trading'},
                {id: 'SIGNAL', label: 'Signaux & Abonnements'},
                {id: 'AUTH_SECURITY', label: 'Sécurité'},
                {id: 'CHAT', label: 'Salon'},
                {id: 'ALARM', label: 'Alarmes'},
                {id: 'NAVIGATION', label: 'Navigation'},
                {id: 'ONBOARDING', label: 'Guide'},
              ] as Array<{id: 'ALL' | ActivityTraceCategory; label: string}>
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setTraceCat(cat.id)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  traceCat === cat.id
                    ? 'bg-teal-500 text-slate-950'
                    : 'bg-[#070A10] border border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={traceSearch}
              onChange={(e) => setTraceSearch(e.target.value)}
              placeholder="Rechercher action, symbole, acteur…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#070A10] border border-white/10 text-xs text-white focus:outline-none focus:border-teal-400"
            />
          </div>
        </div>

        {filteredTraces.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-xl">
            Aucune trace ne correspond à ce filtre pour le moment.
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto divide-y divide-white/5 border border-white/10 rounded-xl bg-[#070A10]">
            {filteredTraces.slice(0, 120).map((tr) => {
              const sevColor =
                tr.severity === 'SECURITY'
                  ? 'text-amber-300'
                  : tr.severity === 'WARNING'
                    ? 'text-rose-300'
                    : tr.severity === 'SUCCESS'
                      ? 'text-emerald-300'
                      : 'text-teal-300';
              return (
                <div key={tr.id} className="px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-mono text-[10px] font-bold uppercase ${sevColor}`}>
                        {tr.category}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="font-semibold text-white">{tr.action}</span>
                      {tr.symbol && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span className="font-mono text-amber-300">{tr.symbol}</span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 break-words">{tr.details}</p>
                  </div>

                  <div className="text-right font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
                    <div className="text-slate-300 flex items-center justify-end gap-1">
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                      <span>{tr.actorName}</span>
                    </div>
                    <div>{new Date(tr.createdAt).toLocaleString()}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

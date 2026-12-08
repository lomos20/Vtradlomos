import React, {useState} from 'react';
import {Calendar, ExternalLink, RefreshCw} from 'lucide-react';
import {AssetSymbol, MacroEvent, NewsItem} from '../../shared/types';
import {formatLocalTime, formatUtcTime} from '../utils/formatters';

interface NewsViewProps {
  news: NewsItem[];
  calendar: MacroEvent[];
  feedErrors: string[];
  loading: boolean;
  onRefresh: (symbolFilter?: AssetSymbol) => void;
}

export const NewsView: React.FC<NewsViewProps> = ({
  news,
  calendar,
  feedErrors,
  loading,
  onRefresh,
}) => {
  const [assetFilter, setAssetFilter] = useState<'ALL' | AssetSymbol>('ALL');

  const filteredNews =
    assetFilter === 'ALL' ? news : news.filter((n) => n.affectedAssets.includes(assetFilter));
  const filteredCal =
    assetFilter === 'ALL' ? calendar : calendar.filter((e) => e.affectedAssets.includes(assetFilter));

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white">Analyse Fondamentale & Actualités Vérifiées</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Sources officielles (Fed, BCE, BLS, BEA, Eurostat) & flux marché vérifiables · Faits séparés des hypothèses
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#0A1324] border border-[#1A2942] rounded-xl overflow-x-auto max-w-full">
            {(['ALL', 'BTCUSD', 'XAUUSD', 'EURUSD', 'frxGBPUSD', 'frxUSDJPY', 'cryETHUSD', 'OTC_NDX'] as const).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setAssetFilter(sym)}
                className={`px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 min-h-[40px] ${
                  assetFilter === sym ? 'bg-teal-500/20 text-teal-300 font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {sym === 'ALL' ? 'Tous' : sym}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onRefresh(assetFilter === 'ALL' ? undefined : assetFilter)}
            disabled={loading}
            aria-label="Actualiser les actualités"
            className="p-2.5 rounded-xl bg-[#0A1324] border border-[#1A2942] text-slate-300 hover:text-white min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {feedErrors.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-4 py-2.5 text-xs text-amber-300">
          Sources temporairement inaccessibles : {feedErrors.join(' · ')}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        {/* Official News Feed (2 cols on desktop) */}
        <section className="lg:col-span-2 space-y-3">
          <h2 className="text-sm font-semibold text-slate-200 px-1">Publications & Actualités récentes</h2>
          {filteredNews.length === 0 ? (
            <div className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-6 text-xs text-slate-400">
              Aucune information récente disponible pour ce filtre depuis les flux vérifiés.
            </div>
          ) : (
            filteredNews.map((item) => (
              <article key={item.id} className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <div>
                    <span className="text-teal-400 font-medium">{item.source}</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span>{item.verificationStatus === 'VÉRIFIÉ_OFFICIEL' ? 'Source officielle vérifiée' : 'Source marché'}</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    <span className="font-mono tabular-nums">{formatLocalTime(item.publishedAt)}</span>
                    {item.isStale && <span className="ml-2 text-amber-400">(Archive &gt; 7j)</span>}
                  </div>
                  <span className="font-mono text-slate-300">{item.affectedAssets.join(', ')}</span>
                </div>

                <h3 className="text-sm font-semibold text-white leading-snug">{item.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.summary}</p>

                <div className="pt-2 border-t border-[#1A2942] text-[11px] space-y-1">
                  <div className="text-slate-300">
                    <span className="font-semibold text-emerald-400">Fait :</span> {item.facts}
                  </div>
                  <div className="text-slate-400">
                    <span className="font-semibold text-sky-300">Interprétation / Hypothèse :</span> {item.interpretation}
                  </div>
                </div>

                <div className="pt-1">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-400 hover:text-teal-300"
                  >
                    Consulter la source officielle
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            ))
          )}
        </section>

        {/* Economic Macro Calendar */}
        <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold text-white">Calendrier Macro à venir</h2>
          </div>
          <div className="divide-y divide-[#1A2942]">
            {filteredCal.slice(0, 35).map((ev) => (
              <div key={ev.id} className="py-3 first:pt-1 last:pb-1 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-teal-400 font-medium">{ev.currency} · {ev.category}</span>
                    {ev.isPolitical && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[9px] font-mono font-bold text-amber-300">
                        POLITIQUE
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      ev.impact === 'ÉLEVÉ'
                        ? 'text-rose-400 font-semibold'
                        : ev.impact === 'MOYEN'
                        ? 'text-amber-300'
                        : 'text-slate-400'
                    }
                  >
                    Impact {ev.impact}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white">{ev.title}</div>
                <div className="text-[11px] text-slate-400">{ev.institution} · {ev.affectedAssets.join(', ')}</div>
                {(ev.forecast || ev.previous) && (
                  <div className="text-[10px] font-mono text-slate-300">
                    {ev.forecast ? `Prév: ${ev.forecast}` : ''}
                    {ev.forecast && ev.previous ? ' · ' : ''}
                    {ev.previous ? `Préc: ${ev.previous}` : ''}
                  </div>
                )}
                <div className="text-[11px] font-mono tabular-nums text-slate-300">
                  {formatUtcTime(ev.scheduledAt)}
                </div>
                <a
                  href={ev.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200"
                >
                  Source calendrier <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

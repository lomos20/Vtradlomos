import React from 'react';
import {
  AssetSymbol,
  MT5ComparisonResult,
  QuantitativePacket,
} from '../../shared/types';
import {formatPrice, formatUtcTime} from '../utils/formatters';

interface MarketOverviewCardProps {
  symbol: AssetSymbol;
  packet: QuantitativePacket | null;
  mt5: MT5ComparisonResult | null;
  onSelectTimeframe: (tf: QuantitativePacket['timeframe']) => void;
}

export const MarketOverviewCard: React.FC<MarketOverviewCardProps> = ({
  symbol,
  packet,
  mt5,
  onSelectTimeframe,
}) => {
  if (!packet) {
    return (
      <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4">
        <h2 className="text-base font-semibold text-white">Vue du marché</h2>
        <p className="text-xs text-slate-400 mt-2">Chargement du moteur quantitatif…</p>
      </section>
    );
  }

  const {indicators: ind, structure: str, multiTimeframe, quality} = packet;

  return (
    <section className="rounded-2xl bg-[#0D1829] border border-[#1A2942] p-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">Vue du marché · Moteur Quantitatif</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Calculé uniquement sur {quality.closedCandleCount} bougies clôturées · {str.structureTag}
          </p>
        </div>
        <div className="text-right font-mono tabular-nums">
          <div className="text-xs text-slate-400">Concordance globale</div>
          <div className="text-base font-bold text-teal-400">{packet.globalConcordanceScore}/100</div>
        </div>
      </div>

      {/* Primary Indicator Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#1A2942]">
        <div>
          <div className="text-xs text-slate-400">RSI (14)</div>
          <div
            className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${
              ind.rsi14 === null
                ? 'text-slate-500'
                : ind.rsi14 >= 70
                  ? 'text-rose-400'
                  : ind.rsi14 <= 30
                    ? 'text-emerald-400'
                    : 'text-white'
            }`}
          >
            {ind.rsi14 !== null ? ind.rsi14.toFixed(2) : 'Indisponible'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">ATR (14)</div>
          <div className="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
            {ind.atr14 !== null ? formatPrice(symbol, ind.atr14) : 'Indisponible'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">MACD (12,26,9)</div>
          <div
            className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${
              !ind.macd ? 'text-slate-500' : ind.macd.histogram >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {ind.macd ? `${ind.macd.histogram >= 0 ? '+' : ''}${ind.macd.histogram.toFixed(4)}` : 'Indisponible'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">ADX (14)</div>
          <div className="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
            {ind.adx14 ? `${ind.adx14.adx.toFixed(1)} (+${ind.adx14.plusDI.toFixed(0)}/-${ind.adx14.minusDI.toFixed(0)})` : 'Indisponible'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">EMA 9 / EMA 21</div>
          <div className="text-xs font-mono tabular-nums text-slate-200 mt-0.5">
            {formatPrice(symbol, ind.ema9)} / {formatPrice(symbol, ind.ema21)}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">EMA 50 / EMA 200</div>
          <div className="text-xs font-mono tabular-nums text-slate-200 mt-0.5">
            {formatPrice(symbol, ind.ema50)} / {ind.ema200 !== null ? formatPrice(symbol, ind.ema200) : 'Insuff.'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Stochastic (14,3,3)</div>
          <div className="text-xs font-mono tabular-nums text-slate-200 mt-0.5">
            {ind.stochastic ? `K ${ind.stochastic.k.toFixed(1)} / D ${ind.stochastic.d.toFixed(1)}` : 'Indisponible'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">VWAP Session</div>
          <div className="text-xs font-mono tabular-nums text-slate-200 mt-0.5">
            {ind.vwap.available && ind.vwap.value !== null ? formatPrice(symbol, ind.vwap.value) : 'Non disponible'}
          </div>
        </div>
      </div>

      {/* Structure, Volatility & Patterns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#1A2942] text-xs">
        <div className="space-y-1.5">
          <div className="font-medium text-slate-300">Structure, Momentum & Volatilité</div>
          <div className="text-slate-400">
            Tendance : <span className={str.trend === 'HAUSSIÈRE' ? 'text-emerald-400 font-medium' : str.trend === 'BAISSIÈRE' ? 'text-rose-400 font-medium' : 'text-slate-200'}>{str.trend}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            Momentum : <span className="text-slate-200">{str.momentumState.replace('_', ' ')}</span>
            <span className="mx-1.5 text-slate-600">·</span>
            Volatilité : <span className="text-slate-200">{str.volatilityRegime}</span>
          </div>
          <div className="font-mono tabular-nums text-slate-400">
            Supports : {str.supports.length > 0 ? str.supports.slice(0, 2).map((s) => formatPrice(symbol, s.price)).join(' · ') : '—'}
          </div>
          <div className="font-mono tabular-nums text-slate-400">
            Résistances : {str.resistances.length > 0 ? str.resistances.slice(0, 2).map((r) => formatPrice(symbol, r.price)).join(' · ') : '—'}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-medium text-slate-300">Signaux détectés (Cassure, Retest, Divergence)</div>
          {str.patterns.length === 0 ? (
            <p className="text-slate-500">Aucun signal structurel majeur sur la dernière bougie clôturée.</p>
          ) : (
            <ul className="space-y-1">
              {str.patterns.map((p, idx) => (
                <li key={idx} className={p.direction === 'HAUSSIER' ? 'text-emerald-300' : 'text-rose-300'}>
                  {p.type} ({p.direction}) : {p.description}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Multi-Timeframe Convergence Strip (strictly isolated M1..W1) */}
      <div className="pt-3 border-t border-[#1A2942]">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="font-medium text-slate-300">Convergence multi-unités (sans doublon)</span>
          <span className="text-slate-400">
            Alignées : {packet.concordantTimeframes.join(', ') || '—'}
          </span>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
          {multiTimeframe.map((tf) => {
            const isSelected = tf.timeframe === packet.timeframe;
            const colorClass =
              tf.bias === 'HAUSSIER'
                ? 'text-emerald-400'
                : tf.bias === 'BAISSIER'
                  ? 'text-rose-400'
                  : 'text-slate-400';
            return (
              <button
                key={tf.timeframe}
                type="button"
                onClick={() => onSelectTimeframe(tf.timeframe)}
                className={`p-2 rounded-lg text-left transition-colors min-h-[48px] border ${
                  isSelected
                    ? 'bg-teal-500/10 border-teal-500/40'
                    : 'bg-[#0A1324] border-[#1A2942] hover:border-slate-700'
                }`}
              >
                <div className="text-[11px] font-mono font-semibold text-white">{tf.timeframe}</div>
                <div className={`text-[11px] font-medium ${colorClass}`}>{tf.bias === 'HAUSSIER' ? 'Haussier' : tf.bias === 'BAISSIER' ? 'Baissier' : 'Neutre'}</div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500">
                  RSI {tf.rsi14 !== null ? tf.rsi14.toFixed(0) : '—'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* MetaTrader 5 Comparison Section */}
      <div className="pt-3 border-t border-[#1A2942] text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-300">Comparaison MetaTrader 5 (lecture seule)</span>
          <span className={mt5?.connected ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
            {mt5?.statusLabel || 'MT5 non connecté'}
          </span>
        </div>
        {mt5?.connected && mt5.mt5Candle ? (
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-slate-300">
            <div>Close MT5 : {formatPrice(symbol, mt5.mt5Candle.close)}</div>
            <div>Spread vs Flux : {mt5.priceSpread ?? '—'}</div>
            <div>Écart temps : {mt5.timeDeltaSeconds ?? '—'}s</div>
            <div>Fuseau : {mt5.mt5Candle.brokerTimezone}</div>
          </div>
        ) : (
          <p className="text-slate-500 mt-1">
            MT5 non connecté — l’application fonctionne normalement sur le flux public principal. Connecteur optionnel disponible dans <span className="font-mono text-slate-400">mt5_connector/mt5_bridge.py</span>.
          </p>
        )}
        {quality.warnings.length > 0 && (
          <div className="mt-2 text-[11px] text-slate-500">
            Qualité : {quality.warnings.join(' · ')} · Dernière clôture : {formatUtcTime(quality.lastClosedTime)}
          </div>
        )}
      </div>
    </section>
  );
};

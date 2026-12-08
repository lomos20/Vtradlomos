import {CoreAssetSymbol} from '../../shared/types';

export const ASSET_DECIMALS: Record<CoreAssetSymbol, number> = {
  XAUUSD: 2,
  BTCUSD: 2,
  EURUSD: 5,
};

export function getAssetDecimals(symbol: string, priceHint?: number | null): number {
  if (symbol in ASSET_DECIMALS) {
    return ASSET_DECIMALS[symbol as CoreAssetSymbol];
  }
  const u = symbol.toUpperCase();
  if (u.includes('JPY')) return 3;
  if (u.includes('XAU') || u.includes('XAG') || u.includes('XPD') || u.includes('XPT')) return 2;
  if (u.startsWith('FRX')) return 5;
  if (priceHint !== null && priceHint !== undefined && Number.isFinite(priceHint)) {
    const abs = Math.abs(priceHint);
    if (abs > 0 && abs < 5) return 5;
    if (abs >= 5 && abs < 25) return 4;
  }
  return 2;
}

export function formatPrice(
  symbol: string,
  value: number | null | undefined,
  decimalsOverride?: number
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const dec = decimalsOverride ?? getAssetDecimals(symbol, value);
  return value.toFixed(dec);
}

export function formatUtcTime(unixSec: number | null | undefined): string {
  if (!unixSec) return '—';
  const d = new Date(unixSec * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function formatLocalTime(unixSec: number | null | undefined): string {
  if (!unixSec) return '—';
  return new Date(unixSec * 1000).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatCountdown(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

import {AISynthesis, AssetSymbol, DirectionalScenario, MarketAlert, Timeframe} from '../../shared/types';
import {formatPrice, formatUtcTime} from './formatters';

export function triggerAlertFeedback(soundEnabled: boolean, vibrateEnabled: boolean): void {
  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([120, 70, 150]);
    } catch {
      // ignore if browser blocks vibration before gesture
    }
  }

  if (soundEnabled && typeof window !== 'undefined') {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch {
      // ignore audio autoplay restriction
    }
  }
}

let lastSignalBellMs = 0;

export function triggerSignalBell(soundEnabled: boolean, vibrateEnabled: boolean, force = false): void {
  const nowMs = Date.now();
  if (!force && nowMs - lastSignalBellMs < 1200) return;
  lastSignalBellMs = nowMs;

  if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([100, 50, 140]);
    } catch {
      // ignore
    }
  }

  if (soundEnabled && typeof window !== 'undefined') {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = [784, 1046.5, 1318.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.09, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.24);
      });
    } catch {
      // ignore audio autoplay restriction
    }
  }
}

export function startAlarmSiren(soundEnabled: boolean, vibrateEnabled: boolean): () => void {
  const pulse = () => {
    if (vibrateEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([240, 100, 240, 100, 350]);
      } catch {
        // ignore
      }
    }
    if (soundEnabled && typeof window !== 'undefined') {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        [880, 1046].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + i * 0.2);
          gain.gain.setValueAtTime(0.14, now + i * 0.2);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.2 + 0.18);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.2);
          osc.stop(now + i * 0.2 + 0.19);
        });
      } catch {
        // ignore
      }
    }
  };

  pulse();
  const id = setInterval(pulse, 1500);
  return () => clearInterval(id);
}

export async function requestWebNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function formatScenarioSignalText(
  symbol: AssetSymbol,
  timeframe: Timeframe,
  s: DirectionalScenario
): string {
  const tps = s.takeProfits.map((tp) => `${tp.label} (${tp.rMultiple}R): ${formatPrice(symbol, tp.price)}`).join(' | ');
  return [
    `LomsTrade AI · Signal ${symbol} (${timeframe}) — ${s.direction}`,
    `Statut : ${s.activationLabel} | Concordance : ${s.concordanceScore}/100`,
    `Entrée conditionnelle : ${s.entryPrice !== null ? formatPrice(symbol, s.entryPrice) : 'Non activée'}`,
    `Stop Loss : ${s.stopLoss !== null ? formatPrice(symbol, s.stopLoss) : '—'}`,
    tps ? `Objectifs : ${tps}` : 'Objectifs : —',
    `Confirmation : ${s.confirmationConditions[0] || '—'}`,
    `Invalidation : ${s.invalidationConditions[0] || '—'}`,
    `Note : Analyse technique uniquement (aucun ordre automatique).`,
  ].join('\n');
}

export function formatAISignalText(s: AISynthesis): string {
  const tps = s.tps.map((tp) => `${tp.label} (${tp.rMultiple}): ${tp.price}`).join(' | ');
  return [
    `LomsTrade AI · Synthèse IA ${s.symbol} (${s.unitePrincipale})`,
    `Décision : ${s.decision} | Confiance structurelle : ${s.confianceStructurelle}/100`,
    `Tendance : ${s.tendance}`,
    `Entrée : ${s.entree} | Stop Loss : ${s.stopLoss}`,
    tps ? `Objectifs : ${tps}` : 'Objectifs : —',
    `Confirmation : ${s.confirmation}`,
    `Invalidation : ${s.invalidation}`,
    `Horodatage : ${formatUtcTime(s.createdAt)} | Analyse uniquement`,
  ].join('\n');
}

export function formatAlertSignalText(a: MarketAlert): string {
  const tps = a.takeProfits
    .slice(0, 3)
    .map((tp) => `${tp.label}: ${formatPrice(a.symbol, tp.price)}`)
    .join(' | ');
  return [
    `LomsTrade AI · Alerte ${a.symbol} (${a.timeframe}) — ${a.direction}`,
    `Concordance : ${a.concordanceScore}/100 | Prix observé : ${formatPrice(a.symbol, a.observedPrice)}`,
    `Entrée : ${a.entryPrice !== null ? formatPrice(a.symbol, a.entryPrice) : '—'} | SL : ${a.stopLoss !== null ? formatPrice(a.symbol, a.stopLoss) : '—'}`,
    tps ? `Objectifs : ${tps}` : '',
    `Base : ${a.analysisBasis}`,
    `Horodatage : ${formatUtcTime(a.createdAt)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

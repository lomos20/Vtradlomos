import React, { useState } from 'react';
import { Bell, Send, CheckCircle2, ShieldCheck, X } from 'lucide-react';

interface MultiChannelAlertsModalProps {
  open: boolean;
  onClose: () => void;
}

export const MultiChannelAlertsModal: React.FC<MultiChannelAlertsModalProps> = ({ open, onClose }) => {
  const [telegramChatId, setTelegramChatId] = useState('');
  const [webPushEnabled, setWebPushEnabled] = useState(true);
  const [smsAlerts, setSmsAlerts] = useState(false);
  const [saved, setSaved] = useState(false);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-3xl bg-[#0B101B] border border-white/10 shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 bg-[#070A10] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Canaux de Notification Avancés</h2>
              <p className="text-xs text-slate-400">Web Push, Telegram &amp; Alertes Instantanées</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4">
          {saved && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Canaux de notification configurés et enregistrés avec succès.</span>
            </div>
          )}

          <div className="flex items-center justify-between p-4 rounded-2xl bg-[#070A10] border border-white/10">
            <div>
              <div className="text-xs font-bold text-white">Notifications Web Push du Navigateur</div>
              <div className="text-[11px] text-slate-400">Recevez un signal sonore et visuel instantané.</div>
            </div>
            <input
              type="checkbox"
              checked={webPushEnabled}
              onChange={(e) => setWebPushEnabled(e.target.checked)}
              className="w-4 h-4 accent-amber-500 cursor-pointer"
            />
          </div>

          <div className="p-4 rounded-2xl bg-[#070A10] border border-white/10 space-y-2">
            <label className="block text-xs font-bold text-white flex items-center gap-2">
              <Send className="w-3.5 h-3.5 text-cyan-400" />
              Bot Telegram / Chat ID
            </label>
            <input
              type="text"
              value={telegramChatId}
              onChange={(e) => setTelegramChatId(e.target.value)}
              placeholder="Ex: @MonCanalTrading ou @123456789"
              className="w-full px-3 py-2.5 rounded-xl bg-[#0B101B] border border-white/10 text-xs text-white"
            />
            <div className="text-[10px] text-slate-400">
              Chaque signal validé (Win Rate &gt; 80%) sera transmis en temps réel sur votre Telegram.
            </div>
          </div>

          <div className="flex items-center justify-between p-4 rounded-2xl bg-[#070A10] border border-white/10">
            <div>
              <div className="text-xs font-bold text-white">Alertes SMS / Résumé Quotidien</div>
              <div className="text-[11px] text-slate-400">Synthèse des performances par SMS à la clôture.</div>
            </div>
            <input
              type="checkbox"
              checked={smsAlerts}
              onChange={(e) => setSmsAlerts(e.target.checked)}
              className="w-4 h-4 accent-amber-500 cursor-pointer"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer shadow-lg"
          >
            Enregistrer les Paramètres de Notification
          </button>
        </form>
      </div>
    </div>
  );
};

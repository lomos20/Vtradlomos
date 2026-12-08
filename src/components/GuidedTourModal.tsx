import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bell,
  CheckCircle2,
  Compass,
  Database,
  MessageSquare,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import { WelcomeTargetTab } from './WelcomeView';

interface GuidedTourModalProps {
  open: boolean;
  onClose: () => void;
  onGoToFeature: (tab: WelcomeTargetTab) => void;
}

const TOUR_STEPS: Array<{
  title: string;
  targetTab?: WelcomeTargetTab;
  actionLabel: string;
  description: string;
  howToUse: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    title: '01. Analyser les marchés en direct',
    targetTab: 'MARCHE',
    actionLabel: 'Aller sur Analyse & Marché',
    description:
      'Visualisez BTCUSD, Or (XAUUSD), EURUSD et tous les indices synthétiques Deriv avec graphiques temps réel et synthèse IA multi-unités.',
    howToUse:
      'Choisissez une catégorie, cliquez sur un actif puis lancez une Synthèse IA ou posez une alarme prix en 1 clic.',
    icon: Activity,
  },
  {
    title: '02. Suivre le Top 15 & les Suites de Réussite',
    targetTab: 'SOCIAL_TRADING',
    actionLabel: 'Ouvrir le Classement Top 15',
    description:
      "Comparez uniquement les 15 meilleurs IA et utilisateurs réels : taux de réussite, chiffre d'affaires, marges, nombre de trades et suites consécutives (3, 5, 10, 15, 40+ gains d'affilée).",
    howToUse:
      'Basculez entre Flux de Signaux, Classement Séparé et Classement Combiné, ou filtrez sur une IA précise.',
    icon: Trophy,
  },
  {
    title: '03. Participer au Salon Live (5 min / 10 min)',
    targetTab: 'PUBLIC_CHAT',
    actionLabel: 'Ouvrir le Salon Public',
    description:
      "Toutes les 5 minutes, l'IA la plus rapide sur le créneau publie son signal en direct. Les utilisateurs avec compte réel authentifié peuvent poster toutes les 10 minutes.",
    howToUse:
      'Consultez le compte à rebours du prochain créneau, votez sur les messages et envoyez votre propre analyse.',
    icon: MessageSquare,
  },
  {
    title: '04. Agir immédiatement depuis les notifications',
    targetTab: 'ALERTES',
    actionLabel: 'Voir Alertes & Sonneries',
    description:
      'À chaque nouveau signal, la cloche sonne instantanément. Un bouton direct « Voir le signal » vous transporte exactement sur le signal concerné sans recherche manuelle.',
    howToUse:
      'Activez ou testez la sonnerie en haut à droite, puis cliquez sur « Voir le signal » sur n’importe quelle alerte reçue.',
    icon: Bell,
  },
  {
    title: '05. Exécuter sur Deriv Réel ou Démo',
    targetTab: 'DERIV_TRADING',
    actionLabel: 'Ouvrir Terminal & Auto-Bot',
    description:
      'Passez vos ordres manuellement ou activez le bot autonome qui vérifie la concordance et la corrélation avant chaque prise de position.',
    howToUse:
      'Renseignez votre jeton Deriv (Démo pour tester ou Réel), vérifiez votre solde et lancez vos ordres en toute maîtrise.',
    icon: TrendingUp,
  },
  {
    title: '06. Vérifier votre Bouclier & vos Traces Temps Réel',
    targetTab: 'JOURNAL',
    actionLabel: 'Consulter les Traces Live',
    description:
      'Chaque action (connexion, navigation, alerte, trade, message) est enregistrée en base de données temps réel pour empêcher toute perte de donnée ou fraude.',
    howToUse:
      'Ouvrez le Journal pour auditer les mouvements en direct et configurez votre PIN anti-arnaque dans le Coffre-Fort.',
    icon: Database,
  },
];

export const GuidedTourModal: React.FC<GuidedTourModalProps> = ({
  open,
  onClose,
  onGoToFeature,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  if (!open) return null;

  const step = TOUR_STEPS[stepIdx];
  const Icon = step.icon;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-3xl bg-[#0B101B] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#070A10] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Orientation &amp; Visite Guidée LomsTrade AI</h2>
              <p className="text-[11px] text-slate-400">
                Étape {stepIdx + 1} sur {TOUR_STEPS.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la visite"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Strip */}
        <div className="px-6 pt-4 flex items-center gap-1.5">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setStepIdx(idx)}
              className={`h-1.5 flex-1 rounded-full transition-colors cursor-pointer ${
                idx === stepIdx ? 'bg-amber-400' : idx < stepIdx ? 'bg-emerald-500' : 'bg-white/10'
              }`}
              aria-label={`Étape ${idx + 1}`}
            />
          ))}
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-bold text-white">{step.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{step.description}</p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#070A10] border border-white/10 space-y-1.5">
            <div className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Ce qu&apos;il faut faire :</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{step.howToUse}</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <div className="flex items-center gap-2">
              {step.targetTab && (
                <button
                  type="button"
                  onClick={() => {
                    onGoToFeature(step.targetTab!);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold cursor-pointer"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {stepIdx > 0 && (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => i - 1)}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Précédent
                </button>
              )}
              {stepIdx < TOUR_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => i + 1)}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  Suivant
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                >
                  Terminer la visite
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import {Download, Smartphone, Terminal, X} from 'lucide-react';

interface AndroidAPKModalProps {
  open: boolean;
  onClose: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPWA: () => Promise<boolean>;
}

export const AndroidAPKModal: React.FC<AndroidAPKModalProps> = ({
  open,
  onClose,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPWA,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#0D1829] border border-[#1A2942] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-teal-400" />
            <h2 className="text-base font-bold text-white">Application Android & Packaging APK</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-lg text-slate-400 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Option 1: Direct Android Install (PWA) */}
        <div className="rounded-xl bg-[#0A1324] border border-[#1A2942] p-4 space-y-2.5">
          <div className="text-sm font-semibold text-white">1. Installation directe sur Android (PWA Standalone)</div>
          <p className="text-xs text-slate-400 leading-relaxed">
            LomsTrade AI intègre un manifeste Android complet, un Service Worker hors-ligne et des icônes adaptatives. Sur smartphone Android (Chrome), installez l’application en mode natif sans barre de navigateur :
          </p>
          {isInstalled ? (
            <div className="text-xs font-medium text-emerald-400">
              Application déjà installée en mode autonome.
            </div>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={async () => {
                await onInstallPWA();
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs min-h-[44px]"
            >
              <Download className="w-4 h-4" />
              Installer LomsTrade AI sur cet appareil
            </button>
          ) : isIOS ? (
            <p className="text-xs text-slate-300">
              Sur Safari iOS : touchez <strong>Partager</strong> puis <strong>Sur l’écran d’accueil</strong>.
            </p>
          ) : (
            <p className="text-xs text-slate-300">
              Dans Chrome Android : ouvrez le menu <strong>⋮</strong> puis touchez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.
            </p>
          )}
        </div>

        {/* Option 2: Compile Native .APK via Capacitor */}
        <div className="rounded-xl bg-[#0A1324] border border-[#1A2942] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="w-4 h-4 text-sky-400" />
            <span>2. Compiler le fichier binaire .APK (Capacitor + Gradle)</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Ce conteneur serveur ne dispose pas du SDK Android / JDK pour compiler un binaire <code className="text-slate-200">.apk</code> directement. La configuration Capacitor (<code className="text-slate-200">capacitor.config.ts</code>) et le script <code className="text-slate-200">scripts/build-android-apk.sh</code> sont inclus dans le projet :
          </p>
          <pre className="p-3 rounded-lg bg-[#060B16] border border-[#1A2942] text-[11px] font-mono text-teal-300 overflow-x-auto">
{`npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug`}
          </pre>
          <p className="text-[11px] text-slate-400">
            Le fichier généré se trouvera dans <code className="text-slate-200">android/app/build/outputs/apk/debug/app-debug.apk</code>.
          </p>
        </div>
      </div>
    </div>
  );
};

import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
  ShieldAlert,
  Sparkles,
  UserRoundPlus,
} from 'lucide-react';
import { AppSessionUser, authSession } from '../services/authSession';
import firebaseConfig from '../../firebase-applet-config.json';
import { recordClientTrace } from '../utils/traceClient';

const App = lazy(() => import('../App'));

export function RegistrationGate() {
  const [user, setUser] = useState<AppSessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<'CHOICE' | 'EMAIL_LOGIN' | 'EMAIL_REGISTER'>('CHOICE');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [domainBlockedHint, setDomainBlockedHint] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [demoBypassActive, setDemoBypassActive] = useState(false);

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';

  useEffect(() => {
    const unsub = authSession.subscribe((nextUser, ready) => {
      setUser(nextUser);
      if (ready) {
        setAuthReady(true);
      }
    });
    const localDemo = localStorage.getItem('lomstrade_demo_user');
    if (localDemo === '1') {
      setDemoBypassActive(true);
      setAuthReady(true);
    }
    return () => unsub();
  }, []);

  const handleCopyHostname = () => {
    if (!currentHostname) return;
    navigator.clipboard?.writeText(currentHostname).catch(() => undefined);
    setCopiedDomain(true);
    setTimeout(() => setCopiedDomain(false), 2000);
  };

  const handleGoogleAuth = async () => {
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    try {
      const signedUser = await authSession.signInWithGoogle();
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'CONNEXION_GOOGLE_INSTANTANEE',
        details: `Connexion Google réussie (${signedUser.email || signedUser.uid}).`,
        severity: 'SECURITY',
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
        setDomainBlockedHint(true);
        setErrorMsg(
          "Connexion Google bloquée sur ce domaine d'aperçu (auth/unauthorized-domain). Créez un compte par Email ci-dessous ou entrez en Mode Démo."
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Fenêtre Google fermée avant la validation. Utilisez la connexion Email ou le Mode Démo.');
      } else {
        setErrorMsg(msg || 'Erreur lors de la connexion Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleInstantDemoAccess = () => {
    localStorage.setItem('lomstrade_demo_user', '1');
    setDemoBypassActive(true);
    void recordClientTrace({
      category: 'AUTH_SECURITY',
      action: 'ACCES_INSTANTANE_DEMO',
      details: 'Utilisateur connecté via le mode démo instantané.',
      severity: 'INFO',
    });
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    try {
      await authSession.loginWithEmail(email, password);
      setSuccessMsg('Connexion réussie !');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('Adresse email ou mot de passe incorrect.');
      } else {
        setErrorMsg(msg || 'Erreur de connexion par email.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setErrorMsg('Le mot de passe doit contenir au moins 8 caractères avec au moins une lettre et un chiffre.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    try {
      const { verificationSent, source } = await authSession.registerWithEmail({
        displayName,
        email,
        password,
      });
      setSuccessMsg(
        source === 'server'
          ? `Compte créé et activé pour ${email.trim()} !`
          : verificationSent
            ? `Compte créé avec succès ! Un lien de vérification a été envoyé à ${email.trim()}.`
            : `Compte créé et connecté pour ${email.trim()}.`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'auth/email-already-in-use') {
        setErrorMsg('Cette adresse email possède déjà un compte. Utilisez la connexion par Email.');
      } else {
        setErrorMsg(msg || 'Erreur lors de la création du compte.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (!authReady) {
    return (
      <main className="min-h-screen bg-[#070A10] text-slate-100 flex items-center justify-center">
        <LoaderCircle className="w-7 h-7 animate-spin text-amber-400" aria-label="Chargement" />
      </main>
    );
  }

  if (!user && !demoBypassActive) {
    return (
      <main className="min-h-screen bg-[#070A10] text-slate-100 flex items-center justify-center p-5">
        <section className="w-full max-w-xl rounded-3xl border border-white/10 bg-[#0B101B] p-8 text-center shadow-2xl space-y-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
            <Lock className="h-7 w-7" />
          </div>

          <div className="space-y-2">
            <p className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
              <UserRoundPlus className="h-4 w-4" /> Accès Membre Sécurisé
            </p>
            <h1 className="text-3xl font-extrabold text-white">LomsTrade AI</h1>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-300">
              Connectez-vous ou créez un compte par Email (instantané), via Google ou en Mode Démo pour accéder à la plateforme.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2.5 text-left">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1 min-w-0">
                <span>{errorMsg}</span>

                {domainBlockedHint && currentHostname && (
                  <div className="space-y-1.5 text-[11px] text-slate-300">
                    <p>
                      Domaine à autoriser dans Firebase ({firebaseConfig.projectId}) :
                    </p>
                    <div className="flex items-center gap-2 bg-[#070A10] border border-white/10 rounded-lg px-2 py-1">
                      <code className="font-mono text-[10px] text-emerald-300 truncate flex-1">{currentHostname}</code>
                      <button
                        type="button"
                        onClick={handleCopyHostname}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-white text-[10px] cursor-pointer shrink-0"
                      >
                        {copiedDomain ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedDomain ? 'Copié' : 'Copier'}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('EMAIL_REGISTER');
                      setErrorMsg(null);
                      setDomainBlockedHint(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                  >
                    Créer un compte Email
                  </button>
                  <button
                    type="button"
                    onClick={handleInstantDemoAccess}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3 h-3" /> Mode Démo
                  </button>
                </div>
              </div>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 text-left">
              {successMsg}
            </div>
          )}

          {authMode === 'CHOICE' && (
            <div className="space-y-3 pt-2">
              <button
                type="button"
                onClick={handleInstantDemoAccess}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-lg shadow-amber-500/20"
              >
                <Sparkles className="w-4 h-4" />
                <span>Accès Instantané (Mode Démo &amp; Test en 1 Clic)</span>
              </button>

              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={loading}
                className="w-full py-3.5 px-4 rounded-2xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs flex items-center justify-center gap-3 transition-all cursor-pointer shadow-lg"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>{loading ? 'Connexion Google...' : 'Continuer avec Google (Popup)'}</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-slate-500 py-1">
                <div className="flex-1 h-px bg-white/10" />
                <span>ou avec votre adresse email</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('EMAIL_LOGIN');
                    setErrorMsg(null);
                  }}
                  className="py-3 px-4 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs border border-white/10 cursor-pointer"
                >
                  Se connecter par Email
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('EMAIL_REGISTER');
                    setErrorMsg(null);
                  }}
                  className="py-3 px-4 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-bold text-xs border border-emerald-500/30 cursor-pointer"
                >
                  Créer un compte Email
                </button>
              </div>
            </div>
          )}

          {authMode === 'EMAIL_LOGIN' && (
            <form onSubmit={handleEmailLogin} className="space-y-4 text-left pt-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">Connexion par Email</span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('CHOICE');
                    setErrorMsg(null);
                  }}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  ← Retour
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Adresse Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nom@exemple.com"
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Mot de passe</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {loading ? 'Connexion en cours...' : 'Se connecter'}
              </button>

              <p className="text-center text-[11px] text-slate-400">
                Pas encore inscrit ?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('EMAIL_REGISTER');
                    setErrorMsg(null);
                  }}
                  className="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                >
                  Créer un compte
                </button>
              </p>
            </form>
          )}

          {authMode === 'EMAIL_REGISTER' && (
            <form onSubmit={handleEmailRegister} className="space-y-4 text-left pt-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Inscription par Email</span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('CHOICE');
                    setErrorMsg(null);
                  }}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  ← Retour
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nom ou Pseudo</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Votre nom de trader"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Adresse Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nom@exemple.com"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Mot de passe (8+ car., lettre + chiffre)</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {loading ? 'Création en cours...' : 'Créer mon compte'}
              </button>

              <p className="text-center text-[11px] text-slate-400">
                Déjà inscrit ?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('EMAIL_LOGIN');
                    setErrorMsg(null);
                  }}
                  className="text-amber-400 hover:text-amber-300 font-semibold cursor-pointer"
                >
                  Se connecter
                </button>
              </p>
            </form>
          )}
        </section>
      </main>
    );
  }

  return (
    <Suspense fallback={<main className="min-h-screen bg-[#070A10]" />}>
      <App />
    </Suspense>
  );
}

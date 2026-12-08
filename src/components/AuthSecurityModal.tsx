import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  auth,
  ensureVerifiedUserProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
} from '../services/firebase';
import { AppSessionUser, authSession } from '../services/authSession';
import firebaseConfig from '../../firebase-applet-config.json';
import { UserSecurityStatus } from '../../shared/types';
import { recordClientTrace } from '../utils/traceClient';

export type AuthModalMode = 'LOGIN' | 'REGISTER' | 'FORGOT' | 'SECURITY_VAULT';

interface AuthSecurityModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  currentUser: AppSessionUser | null;
  onClose: () => void;
  onSecurityUpdated?: (status: UserSecurityStatus | null) => void;
}

function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  meetsMinimum: boolean;
  checks: { len: boolean; upper: boolean; lower: boolean; digit: boolean; special: boolean };
} {
  const checks = {
    len: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    digit: /\d/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  };
  const passed = Object.values(checks).filter(Boolean).length;
  const score = Math.round((passed / 5) * 100);
  const meetsMinimum = pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
  const label =
    passed <= 2 ? 'Faible (risque élevé)' : passed === 3 ? 'Moyen' : passed === 4 ? 'Fort' : 'Ultra-Sécurisé';
  return { score, label, meetsMinimum, checks };
}

function isUnauthorizedDomainError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);
  return code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain');
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);
  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return "Connexion Google bloquée sur ce domaine d'aperçu (auth/unauthorized-domain). Utilisez la connexion ou l'inscription par Email ci-dessous : elle fonctionne immédiatement.";
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Fenêtre Google fermée avant la fin. Réessayez ou utilisez votre adresse email ci-dessous.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Le navigateur a bloqué la fenêtre Google. Autorisez les popups ou utilisez votre adresse email ci-dessous.';
  }
  if (code === 'auth/operation-not-allowed') {
    return "Cette méthode n'est pas activée dans Firebase Console. Utilisez l'inscription/connexion par Email LomsTrade.";
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Adresse email ou mot de passe incorrect.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Cette adresse email possède déjà un compte. Connectez-vous ou réinitialisez votre mot de passe.';
  }
  if (code === 'auth/weak-password') {
    return 'Mot de passe trop faible. Utilisez au moins 8 caractères avec lettres et chiffres.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Trop de tentatives détectées. Par sécurité anti-piratage, patientez quelques minutes.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Par sécurité, veuillez ressaisir votre mot de passe actuel pour valider ce changement.';
  }
  return msg || 'Une erreur de sécurité est survenue.';
}

export const AuthSecurityModal: React.FC<AuthSecurityModalProps> = ({
  open,
  initialMode = 'LOGIN',
  currentUser,
  onClose,
  onSecurityUpdated,
}) => {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  // Vault / password change state
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [antiPhishingHint, setAntiPhishingHint] = useState('');
  const [securityStatus, setSecurityStatus] = useState<UserSecurityStatus | null>(null);
  const [imgError, setImgError] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [domainBlockedHint, setDomainBlockedHint] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';

  useEffect(() => {
    if (open) {
      setMode(currentUser && initialMode !== 'FORGOT' ? 'SECURITY_VAULT' : initialMode);
      setErrorMsg(null);
      setSuccessMsg(null);
      setDomainBlockedHint(false);
    }
  }, [open, initialMode, currentUser]);

  const loadVaultStatus = async () => {
    try {
      const token = await authSession.getBearerToken();
      const res = await fetch('/api/security/status', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as { status?: UserSecurityStatus };
        if (data.status) {
          setSecurityStatus(data.status);
          if (data.status.antiPhishingHint) setAntiPhishingHint(data.status.antiPhishingHint);
          onSecurityUpdated?.(data.status);
        }
      }
    } catch {
      // ignore transient vault fetch failure
    }
  };

  useEffect(() => {
    if (open && currentUser) {
      void loadVaultStatus();
    }
  }, [open, currentUser?.uid]);

  const strength = useMemo(
    () => evaluatePasswordStrength(mode === 'SECURITY_VAULT' ? newPw : password),
    [mode, newPw, password]
  );

  if (!open) return null;

  const isPasswordProvider =
    currentUser?.provider === 'local-email' ||
    Boolean(currentUser?.firebaseUser?.providerData?.some((p) => p.providerId === 'password'));

  const handleCopyHostname = () => {
    if (!currentHostname) return;
    navigator.clipboard?.writeText(currentHostname).catch(() => undefined);
    setCopiedDomain(true);
    setTimeout(() => setCopiedDomain(false), 2000);
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    try {
      const user = await authSession.signInWithGoogle();
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'CONNEXION_GOOGLE_SECURISEE',
        details: `Connexion vérifiée via Google (${user.email || user.uid}).`,
        severity: 'SECURITY',
      });
      setSuccessMsg('Connexion Google sécurisée réussie.');
      await loadVaultStatus();
      setTimeout(() => onClose(), 900);
    } catch (err) {
      setDomainBlockedHint(isUnauthorizedDomainError(err));
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    try {
      const { user, source } = await authSession.loginWithEmail(email, password);
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'CONNEXION_EMAIL_SECURISEE',
        details: `Connexion par email (${user.email}) · Mode : ${source === 'server' ? 'Serveur LomsTrade' : 'Firebase'}.`,
        severity: 'SECURITY',
      });
      setSuccessMsg(
        user.emailVerified
          ? 'Connexion réussie ! Compte vérifié et protégé.'
          : 'Connecté. Pensez à valider le lien envoyé à votre adresse email pour débloquer la synchronisation Cloud.'
      );
      await loadVaultStatus();
      setTimeout(() => onClose(), 800);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setDomainBlockedHint(false);
    if (!strength.meetsMinimum) {
      setErrorMsg('Mot de passe insuffisant : utilisez au moins 8 caractères contenant au moins une lettre et un chiffre.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setLoading(true);
    try {
      const { user, verificationSent, source } = await authSession.registerWithEmail({
        displayName,
        email,
        password,
        antiPhishingHint,
        pin: pinInput,
      });

      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'INSCRIPTION_COMPTE_ULTRA_SECURISE',
        details: `Nouveau compte créé (${user.email || email.trim()}) · Mode : ${source === 'server' ? 'Serveur LomsTrade' : 'Firebase'}.`,
        severity: 'SECURITY',
      });

      setSuccessMsg(
        source === 'server'
          ? `Compte créé et activé pour ${user.email} ! Vous êtes maintenant connecté.`
          : verificationSent
            ? `Compte créé ! Un lien de vérification vient d'être envoyé à ${email.trim()}.`
            : `Compte créé et connecté pour ${email.trim()}.`
      );
      await loadVaultStatus();
      setMode('SECURITY_VAULT');
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErrorMsg('Saisissez votre adresse email pour recevoir le lien de réinitialisation.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'REINITIALISATION_MOT_DE_PASSE_DEMANDEE',
        details: `Email de modification du mot de passe envoyé à ${email.trim()}.`,
        severity: 'SECURITY',
      });
      setSuccessMsg(
        `Un lien sécurisé de modification de mot de passe a été envoyé à ${email.trim()}. Vérifiez votre boîte de réception et vos spams.`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/user-not-found') {
        setErrorMsg(
          "Pour les comptes locaux ou si l'envoi Firebase est désactivé, connectez-vous puis modifiez votre mot de passe depuis le Coffre-Fort Sécurité, ou créez un nouveau compte."
        );
      } else {
        setErrorMsg(mapFirebaseAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !currentUser.email) return;
    if (!strength.meetsMinimum) {
      setErrorMsg('Le nouveau mot de passe doit contenir au moins 8 caractères avec lettres et chiffres.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await authSession.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'MOT_DE_PASSE_MODIFIE',
        details: 'Mot de passe modifié avec ré-authentification réussie.',
        severity: 'SECURITY',
      });
      setSuccessMsg('Votre mot de passe a été modifié avec succès.');
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    if (pinInput.trim() && !/^\d{6}$/.test(pinInput.trim())) {
      setErrorMsg('Le code PIN anti-arnaque doit contenir exactement 6 chiffres.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = await authSession.getBearerToken();
      const res = await fetch('/api/security/vault', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          actorName: currentUser.displayName || currentUser.email,
          pin: pinInput.trim() || undefined,
          antiPhishingHint: antiPhishingHint.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; status?: UserSecurityStatus };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Impossible de mettre à jour le coffre-fort.');
        return;
      }
      if (data.status) {
        setSecurityStatus(data.status);
        onSecurityUpdated?.(data.status);
        if (currentUser.firebaseUser && currentUser.emailVerified) {
          await ensureVerifiedUserProfile(currentUser.firebaseUser, {
            antiPhishingHint: data.status.antiPhishingHint,
            pinEnabled: data.status.pinEnabled,
            securityScore: data.status.securityScore,
          });
        }
      }
      setPinInput('');
      await recordClientTrace({
        category: 'AUTH_SECURITY',
        action: 'BOUCLIER_ANTI_ARNAQUE_MIS_A_JOUR',
        details: 'Code PIN chiffré et phrase anti-phishing enregistrés en base de données.',
        severity: 'SECURITY',
      });
      setSuccessMsg('Coffre-fort anti-arnaque mis à jour et chiffré sur serveur.');
    } catch {
      setErrorMsg('Erreur réseau lors de la mise à jour du bouclier.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!currentUser?.firebaseUser) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await sendEmailVerification(currentUser.firebaseUser);
      setSuccessMsg(`Lien de confirmation renvoyé à ${currentUser.email}.`);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!currentUser?.firebaseUser) return;
    setLoading(true);
    try {
      const updated = await authSession.reloadFirebaseUser();
      if (updated?.firebaseUser && updated.emailVerified) {
        await ensureVerifiedUserProfile(updated.firebaseUser);
        await loadVaultStatus();
        setSuccessMsg('Email confirmé ! Votre compte est désormais vérifié.');
      } else {
        setErrorMsg("L'email n'est pas encore marqué comme vérifié. Cliquez sur le lien reçu par email puis réessayez.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0B101B] border border-white/10 shadow-2xl overflow-hidden my-auto">
        {/* Top Banner */}
        <div className="px-6 py-4 bg-[#070A10] border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                {currentUser ? 'Coffre-Fort & Sécurité Anti-Arnaque' : 'Accès Sécurisé LomsTrade AI'}
              </h2>
              <p className="text-xs text-slate-400">
                Authentification Email/Google · Réinitialisation mot de passe · Protection anti-usurpation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Switch */}
        {!currentUser ? (
          <div className="px-6 pt-4 flex items-center gap-2 border-b border-white/5 pb-3 overflow-x-auto">
            {(
              [
                { id: 'LOGIN', label: 'Connexion' },
                { id: 'REGISTER', label: 'Créer un compte' },
                { id: 'FORGOT', label: 'Mot de passe oublié' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-white/5 text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>

              {domainBlockedHint && currentHostname && (
                <div className="pl-6 space-y-2 text-[11px] text-slate-300">
                  <p>
                    Pour réactiver Google sur ce lien, ajoutez ce domaine dans{' '}
                    <span className="font-mono text-amber-300">
                      Firebase Console ({firebaseConfig.projectId}) → Authentication → Paramètres → Domaines autorisés
                    </span>{' '}
                    :
                  </p>
                  <div className="flex items-center gap-2 bg-[#070A10] border border-white/10 rounded-lg px-2.5 py-1.5">
                    <code className="font-mono text-[10px] text-emerald-300 truncate flex-1">{currentHostname}</code>
                    <button
                      type="button"
                      onClick={handleCopyHostname}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-white text-[10px] font-semibold cursor-pointer shrink-0"
                    >
                      {copiedDomain ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedDomain ? 'Copié' : 'Copier'}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('REGISTER');
                        setErrorMsg(null);
                        setDomainBlockedHint(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                    >
                      Créer un compte par Email immédiatement
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* UNAUTHENTICATED: LOGIN */}
          {!currentUser && mode === 'LOGIN' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Continuer avec Google (Compte Réel Vérifié)</span>
              </button>

              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <div className="flex-1 h-px bg-white/10" />
                <span>ou avec votre adresse email</span>
                <div className="flex-1 h-px bg-white/10" />
              </div>

              <form onSubmit={handleEmailLogin} className="space-y-3">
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
                      className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-300">Mot de passe</label>
                    <button
                      type="button"
                      onClick={() => setMode('FORGOT')}
                      className="text-[11px] text-amber-400 hover:text-amber-300 cursor-pointer"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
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
                  className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
                >
                  {loading ? 'Vérification cryptographique…' : 'Se connecter'}
                </button>

                <p className="text-center text-[11px] text-slate-400 pt-1">
                  Pas encore de compte ?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('REGISTER');
                      setErrorMsg(null);
                      setDomainBlockedHint(false);
                    }}
                    className="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                  >
                    Créer un compte gratuitement
                  </button>
                </p>
              </form>
            </div>
          )}

          {/* UNAUTHENTICATED: REGISTER */}
          {!currentUser && mode === 'REGISTER' && (
            <form onSubmit={handleEmailRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Nom ou Pseudo public</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Marc Trader"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Adresse Email réelle</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="vous@domaine.com"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Mot de passe sécurisé</label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 car., lettre + chiffre"
                      className="w-full pl-3 pr-9 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Confirmer le mot de passe</label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Répéter le mot de passe"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                  />
                </div>
              </div>

              {/* Password Strength Meter */}
              <div className="p-3 rounded-xl bg-[#070A10] border border-white/10 space-y-2 text-[11px]">
                <div className="flex items-center justify-between font-mono">
                  <span className="text-slate-400">Robustesse du mot de passe</span>
                  <span className={strength.meetsMinimum ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                    {strength.label} ({strength.score}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${strength.meetsMinimum ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${strength.score}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-3 text-[10px] text-slate-400">
                  <span className={strength.checks.len ? 'text-emerald-400' : ''}>✓ 8+ caractères</span>
                  <span className={strength.checks.upper ? 'text-emerald-400' : ''}>✓ Majuscule</span>
                  <span className={strength.checks.lower ? 'text-emerald-400' : ''}>✓ Minuscule</span>
                  <span className={strength.checks.digit ? 'text-emerald-400' : ''}>✓ Chiffre</span>
                  <span className={strength.checks.special ? 'text-emerald-400' : ''}>✓ Symbole (@$!%)</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Phrase Anti-Phishing (Optionnel)
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={antiPhishingHint}
                    onChange={(e) => setAntiPhishingHint(e.target.value)}
                    placeholder="Ex: AigleDor2026"
                    className="w-full px-3 py-2 rounded-xl bg-[#070A10] border border-white/10 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    PIN Anti-Arnaque 6 chiffres (Optionnel)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6 chiffres"
                    className="w-full px-3 py-2 rounded-xl bg-[#070A10] border border-white/10 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Création du coffre-fort…' : 'Créer mon compte sécurisé'}
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'FORGOT' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Entrez l&apos;adresse email associée à votre compte. Un lien cryptographique officiel de réinitialisation vous sera immédiatement envoyé pour définir un nouveau mot de passe.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Adresse Email du compte</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@domaine.com"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#070A10] border border-white/10 focus:border-amber-500/60 outline-none text-xs text-white"
                />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {loading ? 'Envoi…' : 'Envoyer le lien de réinitialisation'}
                </button>
                {!currentUser && (
                  <button
                    type="button"
                    onClick={() => setMode('LOGIN')}
                    className="px-4 py-2.5 rounded-xl bg-white/5 text-slate-300 hover:text-white text-xs cursor-pointer"
                  >
                    Retour connexion
                  </button>
                )}
              </div>
            </form>
          )}

          {/* AUTHENTICATED: SECURITY VAULT & PASSWORD MODIFICATION */}
          {currentUser && mode === 'SECURITY_VAULT' && (
            <div className="space-y-5">
              {/* Top Shield Card */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center p-4 rounded-2xl bg-[#070A10] border border-white/10">
                <div className="md:col-span-2 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <UserCheck className="w-4 h-4 text-emerald-400" />
                    <span>{currentUser.displayName || currentUser.email}</span>
                    <span>·</span>
                    <span className={currentUser.emailVerified ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                      {currentUser.provider === 'local-email'
                        ? 'Compte Email Actif (Serveur Sécurisé)'
                        : currentUser.emailVerified
                          ? 'Email Vérifié'
                          : 'Email non vérifié'}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="text-2xl font-extrabold font-mono tabular-nums text-white">
                      {securityStatus?.securityScore ?? (currentUser.emailVerified ? 60 : 35)}/100
                    </span>
                    <span className="text-xs text-slate-400">Indice de protection anti-arnaque</span>
                  </div>
                  {securityStatus?.antiPhishingHint && (
                    <div className="text-xs text-amber-300 font-mono">
                      Signature Anti-Phishing active : « {securityStatus.antiPhishingHint} »
                    </div>
                  )}
                  {!currentUser.emailVerified && currentUser.firebaseUser && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-semibold cursor-pointer"
                      >
                        Renvoyer lien de vérification
                      </button>
                      <button
                        type="button"
                        onClick={handleRefreshVerification}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-200 text-[11px] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Vérifier maintenant
                      </button>
                    </div>
                  )}
                </div>

                <div className="h-28 rounded-xl overflow-hidden bg-slate-900 border border-white/10 flex items-center justify-center">
                  {!imgError ? (
                    <img
                      src="/src/assets/images/security_vault_shield_1796556470887.jpg"
                      alt="Bouclier Cryptographique LomsTrade"
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ShieldCheck className="w-10 h-10 text-amber-400" />
                  )}
                </div>
              </div>

              {/* Anti-Scam PIN & Anti-Phishing Configuration */}
              <form onSubmit={handleSaveVault} className="p-4 rounded-2xl bg-[#070A10] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    Verrou PIN Anti-Arnaque &amp; Anti-Phishing
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400">
                    {securityStatus?.pinEnabled ? 'PIN Scrypt Actif' : 'PIN non défini'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      {securityStatus?.pinEnabled ? 'Nouveau PIN (6 chiffres)' : 'Définir PIN de sécurité (6 chiffres)'}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      className="w-full px-3 py-2 rounded-xl bg-[#0B101B] border border-white/10 text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Phrase Anti-Phishing personnelle</label>
                    <input
                      type="text"
                      maxLength={64}
                      value={antiPhishingHint}
                      onChange={(e) => setAntiPhishingHint(e.target.value)}
                      placeholder="Ex: MonCodeOfficiel2026"
                      className="w-full px-3 py-2 rounded-xl bg-[#0B101B] border border-white/10 text-xs text-white"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Enregistrer la protection anti-arnaque
                </button>
              </form>

              {/* Password Modification Section */}
              <div className="p-4 rounded-2xl bg-[#070A10] border border-white/10 space-y-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  Modifier votre mot de passe
                </h3>

                {isPasswordProvider ? (
                  <form onSubmit={handleChangePassword} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="password"
                        required
                        value={currentPw}
                        onChange={(e) => setCurrentPw(e.target.value)}
                        placeholder="Mot de passe actuel"
                        className="px-3 py-2 rounded-xl bg-[#0B101B] border border-white/10 text-xs text-white"
                      />
                      <input
                        type="password"
                        required
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        placeholder="Nouveau mot de passe (8+ car.)"
                        className="px-3 py-2 rounded-xl bg-[#0B101B] border border-white/10 text-xs text-white"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-slate-400">
                        Robustesse : {strength.label} ({strength.score}%)
                      </span>
                      <div className="flex items-center gap-2">
                        {currentUser.provider === 'firebase-email' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (currentUser.email) setEmail(currentUser.email);
                              setMode('FORGOT');
                            }}
                            className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
                          >
                            Recevoir lien par email
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={loading}
                          className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          Mettre à jour le mot de passe
                        </button>
                      </div>
                    </div>
                  </form>
                ) : (
                  <p className="text-xs text-slate-400">
                    Votre session utilise l&apos;authentification Google sécurisée (OAuth 2.0 + protection matérielle Google). Aucun mot de passe local requis.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={async () => {
                    await recordClientTrace({
                      category: 'AUTH_SECURITY',
                      action: 'DECONNEXION',
                      details: `Déconnexion manuelle de ${currentUser.email || currentUser.uid}.`,
                      severity: 'INFO',
                    });
                    await authSession.logout();
                    onClose();
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 hover:bg-rose-500/25 text-xs font-semibold cursor-pointer"
                >
                  Se déconnecter en sécurité
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
                >
                  Retour à l&apos;espace de trading
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

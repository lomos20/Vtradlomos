import {
  auth,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  ensureVerifiedUserProfile,
  googleProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithCredential,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  User,
} from './firebase';

export type AuthProviderKind = 'firebase-google' | 'firebase-email' | 'local-email';

export interface AppSessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  provider: AuthProviderKind;
  firebaseUser?: User | null;
}

type AuthListener = (user: AppSessionUser | null, ready: boolean) => void;

function mapFirebaseUser(u: User): AppSessionUser {
  const isGoogle = u.providerData?.some((p) => p.providerId === 'google.com');
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    photoURL: u.photoURL,
    emailVerified: u.emailVerified,
    provider: isGoogle ? 'firebase-google' : 'firebase-email',
    firebaseUser: u,
  };
}

class AuthSessionService {
  private firebaseUser: User | null = null;
  private localUser: AppSessionUser | null = null;
  private localToken: string | null = null;
  private firebaseReady = false;
  private localSessionReady = false;
  private initialized = false;
  private listeners = new Set<AuthListener>();

  private isReady(): boolean {
    return this.firebaseReady && this.localSessionReady;
  }

  public getCurrentUser(): AppSessionUser | null {
    if (this.firebaseUser) return mapFirebaseUser(this.firebaseUser);
    return this.localUser;
  }

  public getFirebaseUser(): User | null {
    return this.firebaseUser;
  }

  public async getBearerToken(): Promise<string | null> {
    if (this.firebaseUser) {
      try {
        return await this.firebaseUser.getIdToken();
      } catch {
        return null;
      }
    }
    return this.localToken;
  }

  private emit() {
    const user = this.getCurrentUser();
    const ready = this.isReady();
    for (const cb of this.listeners) {
      try {
        cb(user, ready);
      } catch {
        // ignore listener failure
      }
    }
  }

  private initOnce() {
    if (this.initialized) return;
    this.initialized = true;

    onAuthStateChanged(auth, (fbUser) => {
      this.firebaseUser = fbUser;
      this.firebaseReady = true;
      this.emit();
    });

    if (typeof window !== 'undefined') {
      fetch('/api/auth/session', {
        method: 'GET',
        credentials: 'include',
        headers: {Accept: 'application/json'},
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as {
            authenticated?: boolean;
            user?: {uid: string; email: string; displayName: string; emailVerified: boolean} | null;
            token?: string;
          };
          if (data.authenticated && data.user) {
            this.localUser = {
              uid: data.user.uid,
              email: data.user.email,
              displayName: data.user.displayName,
              photoURL: null,
              emailVerified: Boolean(data.user.emailVerified),
              provider: 'local-email',
              firebaseUser: null,
            };
            this.localToken = data.token || null;
          }
        })
        .catch(() => undefined)
        .finally(() => {
          this.localSessionReady = true;
          this.emit();
        });
    } else {
      this.localSessionReady = true;
    }
  }

  public subscribe(listener: AuthListener): () => void {
    this.initOnce();
    this.listeners.add(listener);
    listener(this.getCurrentUser(), this.isReady());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async signInWithGoogle(): Promise<AppSessionUser> {
    const isNativeAndroid =
      typeof window !== 'undefined' &&
      Boolean((window as any).Capacitor?.isNativePlatform?.()) &&
      (window as any).Capacitor?.getPlatform?.() === 'android';

    let user: User;

    if (isNativeAndroid) {
      try {
        const CapacitorGoogleAuth = (window as any).Capacitor?.Plugins?.GoogleAuth;
        if (CapacitorGoogleAuth && typeof CapacitorGoogleAuth.signIn === 'function') {
          const googleUser = await CapacitorGoogleAuth.signIn();
          const idToken = googleUser?.authentication?.idToken || googleUser?.idToken;
          if (idToken) {
            const credential = GoogleAuthProvider.credential(idToken);
            const cred = await signInWithCredential(auth, credential);
            user = cred.user;
          } else {
            throw new Error("Jeton ID Google natif introuvable.");
          }
        } else {
          throw new Error("Plugin Capacitor Google Auth non initialisé. Veuillez configurer le plugin natif et google-services.json.");
        }
      } catch (nativeErr: unknown) {
        const msg = (nativeErr as Error)?.message || '';
        if (
          msg.includes('cancelled') ||
          msg.includes('popup_closed_by_user') ||
          msg.includes('12501') ||
          msg.includes('sign_in_cancelled')
        ) {
          throw new Error("Connexion Google annulée.");
        }
        throw new Error(
          msg ||
            "Erreur lors de l'authentification Google native Android. Vérifiez les empreintes SHA-1 / SHA-256 dans la console Firebase."
        );
      }
    } else {
      const cred = await signInWithPopup(auth, googleProvider);
      user = cred.user;
    }

    const token = await user.getIdToken();
    await fetch('/api/security/auth-event', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({actorName: user.displayName || user.email}),
    }).catch(() => undefined);
    await ensureVerifiedUserProfile(user).catch(() => false);
    this.firebaseUser = user;
    this.emit();
    return mapFirebaseUser(user);
  }

  public async registerWithEmail(opts: {
    displayName: string;
    email: string;
    password: string;
    antiPhishingHint?: string;
    pin?: string;
  }): Promise<{user: AppSessionUser; verificationSent: boolean; source: 'firebase' | 'server'}> {
    const cleanEmail = opts.email.trim();
    const cleanName = opts.displayName.trim();

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, opts.password);
      if (cleanName) {
        await updateProfile(cred.user, {displayName: cleanName.slice(0, 128)});
      }
      let verificationSent = false;
      try {
        await sendEmailVerification(cred.user);
        verificationSent = true;
      } catch {
        verificationSent = false;
      }

      const token = await cred.user.getIdToken();
      if (opts.antiPhishingHint?.trim() || (opts.pin && /^\d{6}$/.test(opts.pin.trim()))) {
        await fetch('/api/security/vault', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            actorName: cleanName || cleanEmail,
            antiPhishingHint: opts.antiPhishingHint?.trim() || '',
            pin: opts.pin && /^\d{6}$/.test(opts.pin.trim()) ? opts.pin.trim() : undefined,
          }),
        }).catch(() => undefined);
      }

      await fetch('/api/security/auth-event', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({actorName: cleanName || cleanEmail}),
      }).catch(() => undefined);

      this.firebaseUser = cred.user;
      this.emit();
      return {user: mapFirebaseUser(cred.user), verificationSent, source: 'firebase'};
    } catch (fbErr: unknown) {
      const code = (fbErr as {code?: string})?.code || '';
      const shouldFallbackToServer =
        code === 'auth/operation-not-allowed' ||
        code === 'auth/unauthorized-domain' ||
        code === 'auth/network-request-failed' ||
        code === 'auth/internal-error' ||
        code === 'auth/configuration-not-found';

      if (!shouldFallbackToServer) {
        throw fbErr;
      }

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          displayName: cleanName,
          email: cleanEmail,
          password: opts.password,
          antiPhishingHint: opts.antiPhishingHint?.trim() || '',
          pin: opts.pin && /^\d{6}$/.test(opts.pin.trim()) ? opts.pin.trim() : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        user?: {uid: string; email: string; displayName: string; emailVerified: boolean};
      };
      if (!res.ok || !data.ok || !data.user) {
        throw new Error(data.error || "Impossible de créer le compte sur le serveur.");
      }

      this.localUser = {
        uid: data.user.uid,
        email: data.user.email,
        displayName: data.user.displayName,
        photoURL: null,
        emailVerified: Boolean(data.user.emailVerified),
        provider: 'local-email',
        firebaseUser: null,
      };
      this.localToken = data.token || null;
      this.localSessionReady = true;
      this.emit();
      return {user: this.localUser, verificationSent: false, source: 'server'};
    }
  }

  public async loginWithEmail(
    email: string,
    password: string
  ): Promise<{user: AppSessionUser; source: 'firebase' | 'server'}> {
    const cleanEmail = email.trim();

    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const token = await cred.user.getIdToken();
      await fetch('/api/security/auth-event', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({actorName: cred.user.displayName || cred.user.email}),
      }).catch(() => undefined);
      if (cred.user.emailVerified) {
        await ensureVerifiedUserProfile(cred.user).catch(() => false);
      }
      this.firebaseUser = cred.user;
      this.emit();
      return {user: mapFirebaseUser(cred.user), source: 'firebase'};
    } catch (fbErr: unknown) {
      const code = (fbErr as {code?: string})?.code || '';
      const canCheckServer =
        code === 'auth/operation-not-allowed' ||
        code === 'auth/unauthorized-domain' ||
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/network-request-failed' ||
        code === 'auth/configuration-not-found';

      if (!canCheckServer) {
        throw fbErr;
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({email: cleanEmail, password}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        user?: {uid: string; email: string; displayName: string; emailVerified: boolean};
      };
      if (!res.ok || !data.ok || !data.user) {
        if (code === 'auth/operation-not-allowed') {
          throw new Error(data.error || 'Adresse email ou mot de passe incorrect.');
        }
        throw fbErr;
      }

      this.localUser = {
        uid: data.user.uid,
        email: data.user.email,
        displayName: data.user.displayName,
        photoURL: null,
        emailVerified: Boolean(data.user.emailVerified),
        provider: 'local-email',
        firebaseUser: null,
      };
      this.localToken = data.token || null;
      this.localSessionReady = true;
      this.emit();
      return {user: this.localUser, source: 'server'};
    }
  }

  public async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    if (this.firebaseUser && this.firebaseUser.email) {
      const hasPasswordProvider = this.firebaseUser.providerData?.some((p) => p.providerId === 'password');
      if (hasPasswordProvider) {
        const credential = EmailAuthProvider.credential(this.firebaseUser.email, currentPassword);
        await reauthenticateWithCredential(this.firebaseUser, credential);
        await updatePassword(this.firebaseUser, newPassword);
        return;
      }
    }

    const token = await this.getBearerToken();
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? {Authorization: `Bearer ${token}`} : {}),
      },
      body: JSON.stringify({currentPassword, newPassword}),
    });
    const data = (await res.json()) as {ok?: boolean; error?: string};
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Impossible de modifier le mot de passe.');
    }
  }

  public async reloadFirebaseUser(): Promise<AppSessionUser | null> {
    if (!this.firebaseUser) return this.localUser;
    await this.firebaseUser.reload();
    this.firebaseUser = auth.currentUser;
    this.emit();
    return this.getCurrentUser();
  }

  public async logout(): Promise<void> {
    if (this.firebaseUser) {
      await signOut(auth).catch(() => undefined);
      this.firebaseUser = null;
    }
    this.localUser = null;
    this.localToken = null;
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {'X-Requested-With': 'XMLHttpRequest'},
    }).catch(() => undefined);
    this.emit();
  }
}

export const authSession = new AuthSessionService();

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const user = {
    uid: 'firebase-user-1',
    email: 'student@example.com',
    displayName: 'Test User',
    photoURL: null,
    emailVerified: true,
    getIdToken: vi.fn(async () => 'firebase-id-token'),
  };
  return {
    platform: 'android',
    user,
    initialize: vi.fn(async () => undefined),
    login: vi.fn(async () => ({ result: { idToken: 'google-id-token' } })),
    signInWithCredential: vi.fn(async () => ({ user })),
    signInWithPopup: vi.fn(async () => ({ user })),
    googleCredential: vi.fn((token: string) => ({ provider: 'google', token })),
    ensureVerifiedUserProfile: vi.fn(async () => true),
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mocks.platform },
}));

vi.mock('@capgo/capacitor-social-login', () => ({
  SocialLogin: {
    initialize: mocks.initialize,
    login: mocks.login,
  },
}));

vi.mock('../src/services/firebase', () => ({
  auth: {},
  createUserWithEmailAndPassword: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  ensureVerifiedUserProfile: mocks.ensureVerifiedUserProfile,
  googleProvider: {},
  onAuthStateChanged: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  sendEmailVerification: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signInWithCredential: mocks.signInWithCredential,
  GoogleAuthProvider: { credential: mocks.googleCredential },
  signInWithPopup: mocks.signInWithPopup,
  signOut: vi.fn(),
  updatePassword: vi.fn(),
  updateProfile: vi.fn(),
}));

import { authSession } from '../src/services/authSession';

describe('Google authentication routing', () => {
  beforeEach(() => {
    mocks.platform = 'android';
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses native Google Sign-In on Android and exchanges its ID token with Firebase', async () => {
    const user = await authSession.signInWithGoogle();

    expect(mocks.initialize).toHaveBeenCalledWith({
      google: { webClientId: '53402063908-fttqb5gibs4gq2161merh6femulskc53.apps.googleusercontent.com' },
    });
    expect(mocks.login).toHaveBeenCalledWith({ provider: 'google' });
    expect(mocks.googleCredential).toHaveBeenCalledWith('google-id-token');
    expect(mocks.signInWithCredential).toHaveBeenCalledTimes(1);
    expect(mocks.signInWithPopup).not.toHaveBeenCalled();
    expect(user.uid).toBe('firebase-user-1');
  });

  it('preserves the existing Firebase popup flow on web', async () => {
    mocks.platform = 'web';

    const user = await authSession.signInWithGoogle();

    expect(mocks.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(mocks.initialize).not.toHaveBeenCalled();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(user.uid).toBe('firebase-user-1');
  });
});

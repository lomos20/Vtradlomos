import { describe, expect, it, vi } from 'vitest';
import { authSession } from '../src/services/authSession';

describe('Google Authentication Android Native vs Web Routing', () => {
  it('detects native Android environment and handles missing plugin gracefully', async () => {
    // Mock window.Capacitor for native android environment
    (global as any).window = {
      ...(global as any).window,
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {},
      },
    };

    await expect(authSession.signInWithGoogle()).rejects.toThrow(
      /Plugin Capacitor Google Auth non initialisé/
    );
  });

  it('handles cancellation gracefully on native Android', async () => {
    (global as any).window = {
      ...(global as any).window,
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          GoogleAuth: {
            signIn: async () => {
              throw new Error('sign_in_cancelled');
            },
          },
        },
      },
    };

    await expect(authSession.signInWithGoogle()).rejects.toThrow(
      /Connexion Google annulée/
    );
  });
});

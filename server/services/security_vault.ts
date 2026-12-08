import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {db} from '../db/database.ts';
import {traceLogger} from './trace_logger.ts';
import type {UserSecurityStatus} from '../../shared/types.ts';

interface SecurityRow {
  uid: string;
  anti_phishing_hint: string;
  pin_salt: string;
  pin_hash: string;
  pin_enabled: number;
  failed_attempts: number;
  locked_until_ms: number | null;
  last_auth_at: number | null;
  updated_at: number;
}

function getFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as {projectId?: string};
    return parsed.projectId || 'robust-net-1q7xb';
  } catch {
    return 'robust-net-1q7xb';
  }
}

const FIREBASE_PROJECT_ID = getFirebaseProjectId();
let cachedCerts: {certs: Record<string, string>; expiresAtMs: number} = {certs: {}, expiresAtMs: 0};

async function fetchGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < cachedCerts.expiresAtMs && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Impossible de récupérer les certificats Firebase.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64Url(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  displayName?: string;
  emailVerified: boolean;
  provider?: 'firebase' | 'local';
}

export interface LocalUserRecord {
  uid: string;
  email: string;
  display_name: string;
  password_salt: string;
  password_hash: string;
  email_verified: number;
  created_at: number;
  updated_at: number;
}

export interface PublicLocalUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  createdAt: number;
}

const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'lomstrade_session';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

function encodeBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function issueLocalSessionToken(user: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = encodeBase64Url(
    JSON.stringify({
      sub: user.uid,
      email: user.email,
      name: user.displayName,
      ev: user.emailVerified,
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SEC,
    })
  );
  const sig = encodeBase64Url(crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest());
  return `loms.${payload}.${sig}`;
}

export function verifyLocalSessionToken(token?: string): VerifiedFirebaseToken | null {
  if (!token || !token.startsWith('loms.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const payload = parts[1];
  const providedSig = parts[2];
  if (!payload || !providedSig) return null;

  try {
    const expectedSig = encodeBase64Url(
      crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest()
    );
    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(decodeBase64Url(payload).toString('utf8')) as {
      sub?: string;
      email?: string;
      name?: string;
      ev?: boolean;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded.sub || typeof decoded.sub !== 'string' || !decoded.exp || decoded.exp <= nowSec) {
      return null;
    }

    return {
      uid: decoded.sub,
      email: decoded.email,
      displayName: decoded.name,
      emailVerified: Boolean(decoded.ev),
      provider: 'local',
    };
  } catch {
    return null;
  }
}

export async function verifyFirebaseBearerToken(authHeader?: string): Promise<VerifiedFirebaseToken | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (token.startsWith('loms.')) {
    return verifyLocalSessionToken(token);
  }
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const headerJson = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {alg?: string; kid?: string};
    const payloadJson = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      name?: string;
      email_verified?: boolean;
    };

    if (headerJson.alg !== 'RS256' || !headerJson.kid) return null;
    if (payloadJson.aud !== FIREBASE_PROJECT_ID) return null;
    if (payloadJson.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payloadJson.sub || typeof payloadJson.sub !== 'string' || payloadJson.sub.length > 128) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payloadJson.exp || payloadJson.exp <= nowSec) return null;

    const certs = await fetchGoogleCerts();
    const pem = certs[headerJson.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sig = decodeBase64Url(parts[2]);
    if (!verifier.verify(pem, sig)) return null;

    return {
      uid: payloadJson.sub,
      email: payloadJson.email,
      displayName: payloadJson.name,
      emailVerified: Boolean(payloadJson.email_verified),
      provider: 'firebase',
    };
  } catch {
    return null;
  }
}

export async function verifyAnyAuthRequest(
  authHeader?: string,
  cookieHeader?: string
): Promise<VerifiedFirebaseToken | null> {
  const bearer = await verifyFirebaseBearerToken(authHeader);
  if (bearer) return bearer;
  const cookies = parseCookieHeader(cookieHeader);
  const sessionCookie = cookies[SESSION_COOKIE_NAME];
  if (!sessionCookie) return null;
  return verifyLocalSessionToken(sessionCookie);
}

function hashPin(pin: string, salt: string): Buffer {
  return crypto.scryptSync(pin, salt, 32);
}

function hashPassword(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 64);
}

function computeSecurityScore(row: SecurityRow | undefined, emailVerified: boolean): number {
  let score = 35; // base authenticated account
  if (emailVerified) score += 25;
  if (row?.pin_enabled) score += 25;
  if (row?.anti_phishing_hint && row.anti_phishing_hint.trim().length >= 3) score += 15;
  return Math.min(100, score);
}

class SecurityVaultService {
  public getStatus(uid: string, emailVerified = false): UserSecurityStatus {
    const row = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(uid) as SecurityRow | undefined;
    const nowMs = Date.now();
    const isLocked = Boolean(row?.locked_until_ms && row.locked_until_ms > nowMs);
    return {
      uid,
      pinEnabled: Boolean(row?.pin_enabled),
      antiPhishingHint: row?.anti_phishing_hint || '',
      securityScore: computeSecurityScore(row, emailVerified),
      failedAttempts: row?.failed_attempts || 0,
      isLocked,
      lockedUntilMs: isLocked ? row?.locked_until_ms || null : null,
      lastAuthAt: row?.last_auth_at || null,
      updatedAt: row?.updated_at || null,
    };
  }

  public recordAuthEvent(uid: string, actorName: string, emailVerified: boolean) {
    const nowMs = Date.now();
    const existing = db.prepare('SELECT uid FROM user_security WHERE uid = ?').get(uid) as {uid: string} | undefined;
    if (existing) {
      db.prepare('UPDATE user_security SET last_auth_at = ?, updated_at = ? WHERE uid = ?').run(nowMs, nowMs, uid);
    } else {
      db.prepare(
        `INSERT INTO user_security (
          uid, anti_phishing_hint, pin_salt, pin_hash, pin_enabled, failed_attempts, locked_until_ms, last_auth_at, updated_at
        ) VALUES (?, '', '', '', 0, 0, NULL, ?, ?)`
      ).run(uid, nowMs, nowMs);
    }

    traceLogger.record({
      uid,
      actorName,
      category: 'AUTH_SECURITY',
      action: 'SESSION_AUTHENTICATED',
      details: `Connexion sécurisée vérifiée (Email vérifié : ${emailVerified ? 'OUI' : 'EN ATTENTE'}).`,
      severity: 'SECURITY',
      createdAt: nowMs,
    });
  }

  public configureVault(opts: {
    uid: string;
    actorName: string;
    emailVerified: boolean;
    pin?: string;
    antiPhishingHint?: string;
  }): {ok: true; status: UserSecurityStatus} | {ok: false; error: string} {
    const cleanHint = (opts.antiPhishingHint ?? '').trim().slice(0, 64);
    const nowMs = Date.now();
    const existing = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(opts.uid) as SecurityRow | undefined;

    let pinSalt = existing?.pin_salt || '';
    let pinHashHex = existing?.pin_hash || '';
    let pinEnabled = existing?.pin_enabled || 0;

    if (opts.pin !== undefined && opts.pin.length > 0) {
      if (!/^\d{6}$/.test(opts.pin)) {
        return {ok: false, error: 'Le code PIN anti-arnaque doit contenir exactement 6 chiffres.'};
      }
      pinSalt = crypto.randomBytes(16).toString('hex');
      pinHashHex = hashPin(opts.pin, pinSalt).toString('hex');
      pinEnabled = 1;
    }

    if (existing) {
      db.prepare(
        `UPDATE user_security
         SET anti_phishing_hint = ?, pin_salt = ?, pin_hash = ?, pin_enabled = ?, failed_attempts = 0, locked_until_ms = NULL, updated_at = ?
         WHERE uid = ?`
      ).run(cleanHint || existing.anti_phishing_hint, pinSalt, pinHashHex, pinEnabled, nowMs, opts.uid);
    } else {
      db.prepare(
        `INSERT INTO user_security (
          uid, anti_phishing_hint, pin_salt, pin_hash, pin_enabled, failed_attempts, locked_until_ms, last_auth_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`
      ).run(opts.uid, cleanHint, pinSalt, pinHashHex, pinEnabled, nowMs, nowMs);
    }

    traceLogger.record({
      uid: opts.uid,
      actorName: opts.actorName,
      category: 'AUTH_SECURITY',
      action: 'SECURITY_VAULT_UPDATED',
      details: `Bouclier anti-arnaque mis à jour (${pinEnabled ? 'PIN 6 chiffres chiffré activé' : 'Phrase anti-phishing mise à jour'}).`,
      severity: 'SECURITY',
      createdAt: nowMs,
    });

    return {ok: true, status: this.getStatus(opts.uid, opts.emailVerified)};
  }

  public verifyPin(opts: {
    uid: string;
    actorName: string;
    pin: string;
    emailVerified: boolean;
  }): {ok: boolean; error?: string; status: UserSecurityStatus} {
    const row = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(opts.uid) as SecurityRow | undefined;
    const nowMs = Date.now();
    if (!row || !row.pin_enabled || !row.pin_salt || !row.pin_hash) {
      return {ok: false, error: 'Aucun code PIN configuré sur ce compte.', status: this.getStatus(opts.uid, opts.emailVerified)};
    }
    if (row.locked_until_ms && row.locked_until_ms > nowMs) {
      const remSec = Math.ceil((row.locked_until_ms - nowMs) / 1000);
      return {
        ok: false,
        error: `Compte temporairement verrouillé contre le brute-force (${remSec}s restantes).`,
        status: this.getStatus(opts.uid, opts.emailVerified),
      };
    }

    if (!/^\d{6}$/.test(opts.pin)) {
      return {ok: false, error: 'Format PIN invalide (6 chiffres attendus).', status: this.getStatus(opts.uid, opts.emailVerified)};
    }

    const expected = Buffer.from(row.pin_hash, 'hex');
    const actual = hashPin(opts.pin, row.pin_salt);
    const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

    if (match) {
      db.prepare('UPDATE user_security SET failed_attempts = 0, locked_until_ms = NULL, updated_at = ? WHERE uid = ?').run(
        nowMs,
        opts.uid
      );
      traceLogger.record({
        uid: opts.uid,
        actorName: opts.actorName,
        category: 'AUTH_SECURITY',
        action: 'PIN_VERIFIED',
        details: 'Code PIN de sécurité vérifié avec succès.',
        severity: 'SUCCESS',
        createdAt: nowMs,
      });
      return {ok: true, status: this.getStatus(opts.uid, opts.emailVerified)};
    }

    const attempts = (row.failed_attempts || 0) + 1;
    const lockedUntil = attempts >= 5 ? nowMs + 5 * 60_000 : null;
    db.prepare('UPDATE user_security SET failed_attempts = ?, locked_until_ms = ?, updated_at = ? WHERE uid = ?').run(
      attempts,
      lockedUntil,
      nowMs,
      opts.uid
    );
    traceLogger.record({
      uid: opts.uid,
      actorName: opts.actorName,
      category: 'AUTH_SECURITY',
      action: 'PIN_FAILED_ATTEMPT',
      details: lockedUntil
        ? `Tentative PIN échouée (${attempts}/5) — verrouillage anti-intrusion 5 minutes déclenché.`
        : `Tentative PIN échouée (${attempts}/5).`,
      severity: 'WARNING',
      createdAt: nowMs,
    });
    return {
      ok: false,
      error: lockedUntil
        ? 'Trop de tentatives échouées : verrouillage de sécurité activé pendant 5 minutes.'
        : `Code PIN incorrect (${attempts}/5 tentatives avant verrouillage).`,
      status: this.getStatus(opts.uid, opts.emailVerified),
    };
  }

  public registerLocalUser(opts: {
    email: string;
    password: string;
    displayName?: string;
  }): {ok: true; user: PublicLocalUser; token: string} | {ok: false; error: string; statusCode: number} {
    const cleanEmail = opts.email.trim().toLowerCase().slice(0, 254);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return {ok: false, error: 'Adresse email invalide.', statusCode: 400};
    }
    if (typeof opts.password !== 'string' || opts.password.length < 8) {
      return {
        ok: false,
        error: 'Le mot de passe doit contenir au moins 8 caractères (avec lettres et chiffres).',
        statusCode: 400,
      };
    }

    const existing = db.prepare('SELECT uid FROM local_users WHERE email = ?').get(cleanEmail) as
      | {uid: string}
      | undefined;
    if (existing) {
      return {
        ok: false,
        error: 'Cette adresse email possède déjà un compte. Connectez-vous dans l’onglet Connexion.',
        statusCode: 409,
      };
    }

    const cleanName = (opts.displayName || '').trim().slice(0, 128) || cleanEmail.split('@')[0];
    const uid = `loms_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = hashPassword(opts.password, salt).toString('hex');
    const nowMs = Date.now();

    db.prepare(
      `INSERT INTO local_users (uid, email, display_name, password_salt, password_hash, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(uid, cleanEmail, cleanName, salt, pwHash, nowMs, nowMs);

    this.recordAuthEvent(uid, cleanName, true);
    traceLogger.record({
      uid,
      actorName: cleanName,
      category: 'AUTH_SECURITY',
      action: 'COMPTE_EMAIL_CREE',
      details: `Compte sécurisé créé sur le serveur LomsTrade AI (${cleanEmail}).`,
      severity: 'SECURITY',
      createdAt: nowMs,
    });

    const user: PublicLocalUser = {
      uid,
      email: cleanEmail,
      displayName: cleanName,
      emailVerified: true,
      createdAt: nowMs,
    };
    const token = issueLocalSessionToken(user);
    return {ok: true, user, token};
  }

  public loginLocalUser(opts: {
    email: string;
    password: string;
  }): {ok: true; user: PublicLocalUser; token: string} | {ok: false; error: string; statusCode: number} {
    const cleanEmail = opts.email.trim().toLowerCase().slice(0, 254);
    if (!cleanEmail || typeof opts.password !== 'string' || !opts.password) {
      return {ok: false, error: 'Email et mot de passe requis.', statusCode: 400};
    }

    const row = db.prepare('SELECT * FROM local_users WHERE email = ?').get(cleanEmail) as
      | LocalUserRecord
      | undefined;
    if (!row) {
      return {ok: false, error: 'Adresse email ou mot de passe incorrect.', statusCode: 401};
    }

    const expected = Buffer.from(row.password_hash, 'hex');
    const actual = hashPassword(opts.password, row.password_salt);
    const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!match) {
      traceLogger.record({
        uid: row.uid,
        actorName: row.display_name,
        category: 'AUTH_SECURITY',
        action: 'ECHEC_CONNEXION_EMAIL',
        details: `Tentative de connexion avec mot de passe incorrect (${cleanEmail}).`,
        severity: 'WARNING',
      });
      return {ok: false, error: 'Adresse email ou mot de passe incorrect.', statusCode: 401};
    }

    this.recordAuthEvent(row.uid, row.display_name, Boolean(row.email_verified));
    const user: PublicLocalUser = {
      uid: row.uid,
      email: row.email,
      displayName: row.display_name,
      emailVerified: Boolean(row.email_verified),
      createdAt: row.created_at,
    };
    const token = issueLocalSessionToken(user);
    return {ok: true, user, token};
  }

  public getLocalUserByUid(uid: string): PublicLocalUser | null {
    const row = db.prepare('SELECT * FROM local_users WHERE uid = ?').get(uid) as LocalUserRecord | undefined;
    if (!row) return null;
    return {
      uid: row.uid,
      email: row.email,
      displayName: row.display_name,
      emailVerified: Boolean(row.email_verified),
      createdAt: row.created_at,
    };
  }

  public changeLocalPassword(opts: {
    uid: string;
    currentPassword: string;
    newPassword: string;
  }): {ok: true} | {ok: false; error: string; statusCode: number} {
    if (typeof opts.newPassword !== 'string' || opts.newPassword.length < 8) {
      return {
        ok: false,
        error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.',
        statusCode: 400,
      };
    }
    const row = db.prepare('SELECT * FROM local_users WHERE uid = ?').get(opts.uid) as LocalUserRecord | undefined;
    if (!row) {
      return {ok: false, error: 'Compte introuvable.', statusCode: 404};
    }
    const expected = Buffer.from(row.password_hash, 'hex');
    const actual = hashPassword(opts.currentPassword || '', row.password_salt);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return {ok: false, error: 'Mot de passe actuel incorrect.', statusCode: 401};
    }

    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = hashPassword(opts.newPassword, nextSalt).toString('hex');
    const nowMs = Date.now();
    db.prepare('UPDATE local_users SET password_salt = ?, password_hash = ?, updated_at = ? WHERE uid = ?').run(
      nextSalt,
      nextHash,
      nowMs,
      opts.uid
    );
    traceLogger.record({
      uid: row.uid,
      actorName: row.display_name,
      category: 'AUTH_SECURITY',
      action: 'MOT_DE_PASSE_MODIFIE',
      details: 'Mot de passe du compte modifié avec succès.',
      severity: 'SECURITY',
      createdAt: nowMs,
    });
    return {ok: true};
  }
}

export const securityVault = new SecurityVaultService();

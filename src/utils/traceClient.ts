import { doc, setDoc } from 'firebase/firestore';
import {
  ActivityTraceCategory,
  ActivityTraceRecord,
  ActivityTraceSeverity,
} from '../../shared/types';
import { auth, db, ensureVerifiedUserProfile, OperationType, handleFirestoreError } from '../services/firebase';
import { authSession } from '../services/authSession';

let lastNavTraceKey = '';
let lastNavTraceMs = 0;

export async function recordClientTrace(input: {
  category: ActivityTraceCategory;
  action: string;
  details: string;
  symbol?: string;
  severity?: ActivityTraceSeverity;
  metadata?: Record<string, unknown>;
}): Promise<ActivityTraceRecord | null> {
  const nowMs = Date.now();
  if (input.category === 'NAVIGATION') {
    const key = `${input.action}:${input.symbol || ''}`;
    if (key === lastNavTraceKey && nowMs - lastNavTraceMs < 1500) {
      return null;
    }
    lastNavTraceKey = key;
    lastNavTraceMs = nowMs;
  }

  const sessionUser = authSession.getCurrentUser();
  const fbUser = auth.currentUser;
  const uid = (sessionUser?.uid || 'visitor').slice(0, 128);
  const actorName = (sessionUser?.displayName || sessionUser?.email || 'Visiteur Public').slice(0, 128);
  const traceId = `tr_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

  const idToken = (await authSession.getBearerToken()) || '';

  let savedTrace: ActivityTraceRecord | null = null;

  const safeAction = input.action.trim().slice(0, 128) || 'Action';
  const safeDetails = input.details.trim().slice(0, 1024) || safeAction;
  const safeSymbol = input.symbol?.trim().slice(0, 32);

  try {
    const res = await fetch('/api/traces', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        id: traceId,
        uid,
        actorName,
        category: input.category,
        action: safeAction,
        details: safeDetails,
        ...(safeSymbol ? { symbol: safeSymbol } : {}),
        severity: input.severity || 'INFO',
        metadata: input.metadata,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { trace?: ActivityTraceRecord };
      savedTrace = data.trace || null;
    }
  } catch {
    // non-blocking network fallback
  }

  // Mirror every verified Firebase user movement/action into Firestore immutable audit subcollection
  if (fbUser && fbUser.emailVerified) {
    const logPath = `users/${fbUser.uid}/activity_logs/${traceId}`;
    try {
      const profileReady = await ensureVerifiedUserProfile(fbUser);
      if (profileReady) {
        await setDoc(doc(db, 'users', fbUser.uid, 'activity_logs', traceId), {
          traceId,
          uid: fbUser.uid.slice(0, 128),
          category: input.category,
          action: safeAction,
          details: safeDetails,
          ...(safeSymbol ? { symbol: safeSymbol } : {}),
          severity: input.severity || 'INFO',
          createdAt: nowMs,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        try {
          handleFirestoreError(err, OperationType.CREATE, logPath);
        } catch {
          // already logged structurally to console
        }
      }
    }
  }

  return savedTrace;
}

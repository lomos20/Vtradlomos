import {deleteDoc, doc, setDoc} from 'firebase/firestore';
import {TraderSubscription} from '../../shared/types';
import {auth, db} from './firebase';
import {authSession} from './authSession';

const GUEST_SUB_KEY = 'lomstrade_guest_sub_id';

export function getActiveSubscriberUid(): string {
  const user = authSession.getCurrentUser();
  if (user && user.uid) return user.uid;
  if (typeof window === 'undefined') return 'guest_default';
  let guestId = localStorage.getItem(GUEST_SUB_KEY);
  if (!guestId) {
    guestId = `guest_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    localStorage.setItem(GUEST_SUB_KEY, guestId);
  }
  return guestId;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  const token = await authSession.getBearerToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function fetchSubscriptionsList(explicitUid?: string): Promise<TraderSubscription[]> {
  const subUid = explicitUid || getActiveSubscriberUid();
  const headers = await authHeaders();
  const res = await fetch(`/api/subscriptions?subscriberUid=${encodeURIComponent(subUid)}`, {
    headers,
    credentials: 'include',
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {subscriptions?: TraderSubscription[]};
  return Array.isArray(data.subscriptions) ? data.subscriptions : [];
}

export async function upsertSubscriptionRemote(input: {
  targetUid: string;
  targetName: string;
  targetType: 'AI_BOT' | 'HUMAN';
  notifyAll: boolean;
  explicitUid?: string;
}): Promise<TraderSubscription | null> {
  const subUid = input.explicitUid || getActiveSubscriberUid();
  const headers = await authHeaders();

  const res = await fetch('/api/subscriptions', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({
      subscriberUid: subUid,
      targetUid: input.targetUid,
      targetName: input.targetName,
      targetType: input.targetType,
      notifyAll: input.notifyAll,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {subscription?: TraderSubscription};
  const sub = data.subscription ?? null;

  // Mirror cleanly to verified user Firestore subcollection /users/{uid}/subscriptions/{targetUid}
  const user = auth.currentUser;
  if (user && user.emailVerified && sub && /^[a-zA-Z0-9_-]{1,128}$/.test(sub.targetUid)) {
    try {
      await setDoc(
        doc(db, 'users', user.uid, 'subscriptions', sub.targetUid),
        {
          subscriberUid: user.uid.slice(0, 128),
          targetUid: sub.targetUid.slice(0, 128),
          targetName: (sub.targetName.trim() || 'Trader').slice(0, 128),
          targetType: sub.targetType,
          notifyAll: Boolean(sub.notifyAll),
          createdAt: sub.createdAt,
          updatedAt: sub.updatedAt,
        },
        {merge: true}
      );
    } catch {
      // ignore non-critical Firestore mirror error
    }
  }

  return sub;
}

export async function removeSubscriptionRemote(targetUid: string, explicitUid?: string): Promise<boolean> {
  const subUid = explicitUid || getActiveSubscriberUid();
  const headers = await authHeaders();
  const res = await fetch(
    `/api/subscriptions/${encodeURIComponent(targetUid)}?subscriberUid=${encodeURIComponent(subUid)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers,
    }
  );
  const ok = res.ok;

  const user = auth.currentUser;
  if (user && user.emailVerified && /^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'subscriptions', targetUid));
    } catch {
      // ignore non-critical Firestore mirror error
    }
  }
  return ok;
}

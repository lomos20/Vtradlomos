import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  public url: string;
  public readyState = MockWebSocket.CONNECTING;
  public sent: Array<Record<string, unknown>> = [];
  public onopen: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  public send(raw: string) {
    this.sent.push(JSON.parse(raw) as Record<string, unknown>);
  }

  public close() {
    if (this.readyState === MockWebSocket.CLOSED) return;
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  public simulateOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  public simulateMessage(payload: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function installBrowserMocks() {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();

  const localStorageMock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };

  const windowMock = {
    addEventListener: (ev: string, fn: () => void) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      listeners.get(ev)?.delete(fn);
    },
    dispatch: (ev: string) => {
      listeners.get(ev)?.forEach((fn) => fn());
    },
  };

  const documentMock = {
    visibilityState: 'visible',
    addEventListener: (ev: string, fn: () => void) => {
      if (!listeners.has(`doc:${ev}`)) listeners.set(`doc:${ev}`, new Set());
      listeners.get(`doc:${ev}`)!.add(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      listeners.get(`doc:${ev}`)?.delete(fn);
    },
  };

  vi.stubGlobal('window', windowMock);
  vi.stubGlobal('document', documentMock);
  vi.stubGlobal('localStorage', localStorageMock);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('WebSocket', MockWebSocket);

  return { store, windowMock };
}

describe('DerivWsClient — Connection Stability & Reconnect Guards', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    MockWebSocket.instances = [];
    installBrowserMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps Real API connection alive across repeated syncWithFirebaseUser calls', async () => {
    const { derivClient } = await import('../src/services/derivWsClient');

    derivClient.setCredentials('realToken12345', '1089', '', 'REAL');
    const initialCount = MockWebSocket.instances.length;
    const ws = MockWebSocket.instances[initialCount - 1];
    expect(ws).toBeDefined();

    ws.simulateOpen();
    expect(ws.sent[0]).toMatchObject({ authorize: 'realToken12345' });

    ws.simulateMessage({
      msg_type: 'authorize',
      authorize: {
        loginid: 'CR998877',
        balance: 425.5,
        currency: 'USD',
        is_virtual: 0,
        scopes: ['read', 'trade'],
        account_list: [{ loginid: 'CR998877', currency: 'USD', is_virtual: 0 }],
      },
    });

    expect(derivClient.getStatus()).toBe('AUTHORIZED');
    expect(derivClient.isLiveSyncedWithDeriv()).toBe(true);
    expect(derivClient.isRealAccount()).toBe(true);

    // Simulate authSession.subscribe firing multiple times during startup / token refresh
    derivClient.syncWithFirebaseUser(null);
    derivClient.syncWithFirebaseUser('user_abc');
    derivClient.syncWithFirebaseUser('user_abc');

    // Must NOT tear down or open extra WebSockets!
    expect(MockWebSocket.instances.length).toBe(initialCount);
    expect(ws.readyState).toBe(MockWebSocket.OPEN);
    expect(derivClient.getStatus()).toBe('AUTHORIZED');
    expect(derivClient.isLiveSyncedWithDeriv()).toBe(true);
  });

  it('does not permanently enter ERROR on transient AuthorizationRequired and reconnects zombie sockets via ping watchdog', async () => {
    const { derivClient } = await import('../src/services/derivWsClient');

    derivClient.setCredentials('realToken12345', '1089', '', 'REAL');
    const ws1 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    ws1.simulateOpen();
    ws1.simulateMessage({
      msg_type: 'authorize',
      authorize: {
        loginid: 'CR998877',
        balance: 200,
        currency: 'USD',
        is_virtual: 0,
        scopes: ['read', 'trade'],
        account_list: [{ loginid: 'CR998877', currency: 'USD', is_virtual: 0 }],
      },
    });

    // Transient AuthorizationRequired on a request should trigger re-authorize, not permanent ERROR
    ws1.simulateMessage({
      msg_type: 'portfolio',
      error: { code: 'AuthorizationRequired', message: 'Please log in.' },
    });
    expect(derivClient.getStatus()).not.toBe('ERROR');

    // Advance 15s to trigger ping, then 8s+ without pong -> watchdog should force reconnect
    vi.advanceTimersByTime(15000);
    expect(ws1.sent.some((m) => m.ping === 1)).toBe(true);

    vi.advanceTimersByTime(8500);
    // Watchdog reconnects to a fresh WebSocket
    expect(MockWebSocket.instances.length).toBeGreaterThan(2);
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    expect(ws2).not.toBe(ws1);
  });

  it('implements authorize() and persists mode changes across v2 storage', async () => {
    const { derivClient } = await import('../src/services/derivWsClient');

    derivClient.setCredentials('realToken12345', '1089', 'demoToken12345', 'REAL');
    const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    ws.simulateOpen();

    const authPromise = derivClient.authorize('realToken12345');
    // respond to sendRequest
    const reqMsg = ws.sent.find((m) => typeof m.req_id === 'number' && m.authorize === 'realToken12345');
    expect(reqMsg).toBeDefined();

    ws.simulateMessage({
      msg_type: 'authorize',
      req_id: reqMsg!.req_id,
      authorize: {
        loginid: 'CR998877',
        balance: 150,
        currency: 'USD',
        is_virtual: 0,
        scopes: ['read', 'trade'],
        account_list: [{ loginid: 'CR998877', currency: 'USD', is_virtual: 0 }],
      },
    });

    const ok = await authPromise;
    expect(ok).toBe(true);
    expect(localStorage.getItem('lomstrade_deriv_mode_v2')).toBe('REAL');
  });

  it('recovers from transient ws.onerror without staying in ERROR and does not drop socket while tab is hidden', async () => {
    const { derivClient } = await import('../src/services/derivWsClient');

    derivClient.setCredentials('realToken12345', '1089', '', 'REAL');
    const ws1 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    ws1.simulateOpen();
    ws1.simulateMessage({
      msg_type: 'authorize',
      authorize: {
        loginid: 'CR998877',
        balance: 300,
        currency: 'USD',
        is_virtual: 0,
        scopes: ['read', 'trade'],
        account_list: [{ loginid: 'CR998877', currency: 'USD', is_virtual: 0 }],
      },
    });

    // Simulate background tab: timers should NOT kill open socket
    (document as unknown as { visibilityState: string }).visibilityState = 'hidden';
    vi.advanceTimersByTime(25000);
    expect(ws1.readyState).toBe(MockWebSocket.OPEN);
    expect(derivClient.getStatus()).toBe('AUTHORIZED');

    // Return to visible and simulate transient network error + close
    (document as unknown as { visibilityState: string }).visibilityState = 'visible';
    ws1.onerror?.();
    ws1.close();
    expect(derivClient.getStatus()).toBe('DISCONNECTED');

    // Should schedule automatic reconnect
    vi.advanceTimersByTime(1500);
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    expect(ws2).not.toBe(ws1);
  });

  it('aborts hung CONNECTING WebSocket after handshake timeout and deduplicates concurrent history fetches', async () => {
    const { derivClient } = await import('../src/services/derivWsClient');

    derivClient.setCredentials('realToken12345', '1089', '', 'REAL');
    const ws1 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    expect(ws1.readyState).toBe(MockWebSocket.CONNECTING);

    // Advance past 10s handshake timeout + reconnect backoff
    vi.advanceTimersByTime(11500);
    expect(ws1.readyState).toBe(MockWebSocket.CLOSED);
    const ws2 = MockWebSocket.instances[MockWebSocket.instances.length - 1];
    expect(ws2).not.toBe(ws1);

    ws2.simulateOpen();
    ws2.simulateMessage({
      msg_type: 'authorize',
      authorize: {
        loginid: 'CR998877',
        balance: 300,
        currency: 'USD',
        is_virtual: 0,
        scopes: ['read', 'trade'],
        account_list: [{ loginid: 'CR998877', currency: 'USD', is_virtual: 0 }],
      },
    });

    // Fire 3 identical concurrent history requests -> only 1 ticks_history WS frame sent
    const p1 = derivClient.fetchTicksHistory('R_100', 50);
    const p2 = derivClient.fetchTicksHistory('R_100', 50);
    const p3 = derivClient.fetchTicksHistory('R_100', 50);

    const histReqs = ws2.sent.filter((m) => m.ticks_history === 'R_100');
    expect(histReqs.length).toBe(1);

    ws2.simulateMessage({
      msg_type: 'history',
      req_id: histReqs[0].req_id,
      history: { prices: [401.1, 401.4, 401.8] },
    });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).toEqual([401.1, 401.4, 401.8]);
    expect(r2).toEqual([401.1, 401.4, 401.8]);
    expect(r3).toEqual([401.1, 401.4, 401.8]);
  });
});

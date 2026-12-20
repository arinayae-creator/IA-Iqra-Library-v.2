export type LibrarySyncTopic =
  | 'cashflow'
  | 'billing_pos'
  | 'member_account'
  | 'procurement'
  | 'budget_documents'
  | 'finance_settings'
  | 'books';

export interface LibrarySyncMessage {
  topic: LibrarySyncTopic;
  senderId: string;
  ts: number;
  detail?: Record<string, any>;
}

const CHANNEL_NAME = 'iab_library_sync_v1';
const STORAGE_PING_KEY = 'iab_library_sync_ping_v1';
const TAB_SENDER_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

/**
 * Broadcasts a cross-tab data mutation event (works reliably on Vercel serverless
 * without requiring persistent WebSocket connections).
 */
export function broadcastLibrarySync(
  topic: LibrarySyncTopic,
  detail?: Record<string, any>
): void {
  if (typeof window === 'undefined') return;
  const payload: LibrarySyncMessage = {
    topic,
    senderId: TAB_SENDER_ID,
    ts: Date.now(),
    detail,
  };

  const ch = getChannel();
  if (ch) {
    try {
      ch.postMessage(payload);
    } catch {
      // Fallback below handles storage broadcast
    }
  }

  try {
    localStorage.setItem(STORAGE_PING_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

/**
 * Subscribes to cross-tab sync events emitted by OTHER tabs.
 * Ignores messages originated by the current tab to prevent redundant reloads.
 */
export function subscribeLibrarySync(
  handler: (topic: LibrarySyncTopic, detail?: Record<string, any>) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const seenTimestamps = new Map<string, number>();
  const dispatchOnce = (msg: LibrarySyncMessage | null | undefined) => {
    if (!msg || !msg.topic || msg.senderId === TAB_SENDER_ID) return;
    const dedupeKey = `${msg.senderId}:${msg.topic}`;
    const prevTs = seenTimestamps.get(dedupeKey) || 0;
    if (msg.ts <= prevTs) return;
    seenTimestamps.set(dedupeKey, msg.ts);
    handler(msg.topic, msg.detail);
  };

  const ch = getChannel();
  const onChannelMessage = (evt: MessageEvent) => {
    dispatchOnce(evt.data as LibrarySyncMessage);
  };
  if (ch) {
    ch.addEventListener('message', onChannelMessage);
  }

  const onStorage = (evt: StorageEvent) => {
    if (evt.key !== STORAGE_PING_KEY || !evt.newValue) return;
    try {
      const parsed = JSON.parse(evt.newValue) as LibrarySyncMessage;
      dispatchOnce(parsed);
    } catch {
      // Ignore malformed storage payload
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    if (ch) {
      ch.removeEventListener('message', onChannelMessage);
    }
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * Triggers a read-only refresh callback when the browser tab becomes visible again,
 * throttled by minIntervalMs (default 15s) to keep Vercel serverless reads lightweight.
 */
export function subscribeVisibilityRefresh(
  onResume: () => void,
  minIntervalMs = 15000
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  let lastTriggerAt = Date.now();

  const maybeTrigger = () => {
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastTriggerAt < minIntervalMs) return;
    lastTriggerAt = now;
    onResume();
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      maybeTrigger();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', maybeTrigger);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('focus', maybeTrigger);
  };
}

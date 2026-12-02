export interface SystemUsageLogEntry {
  id: string;
  activity: string;
  userName: string;
  ipAddress: string;
  timestamp: string;
  category?: string;
}

export interface NotificationDeliveryLogEntry {
  id: string;
  templateId: string;
  templateTitle: string;
  channel: 'LINE' | 'Email';
  recipientName: string;
  recipientBarcode?: string;
  recipientContact: string;
  bookTitle?: string;
  status: string;
  mode?: 'live' | 'preview';
  sentAt: string;
}

const SYSTEM_USAGE_LOG_KEY = 'iab_system_usage_logs';
const NOTIF_DELIVERY_LOG_KEY = 'iab_notification_delivery_logs';
const CLIENT_IP_CACHE_KEY = 'iab_cached_client_ip';

let inMemoryClientIp = '';
let ipFetchPromise: Promise<string> | null = null;

export async function getClientIpAddress(): Promise<string> {
  if (inMemoryClientIp) return inMemoryClientIp;
  try {
    const cached = sessionStorage.getItem(CLIENT_IP_CACHE_KEY);
    if (cached) {
      inMemoryClientIp = cached;
      return cached;
    }
  } catch {}

  if (!ipFetchPromise) {
    ipFetchPromise = fetch('/api/client-ip')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        const ip = String(data?.ip || '').trim() || '127.0.0.1';
        inMemoryClientIp = ip;
        try {
          sessionStorage.setItem(CLIENT_IP_CACHE_KEY, ip);
        } catch {}
        return ip;
      })
      .catch(() => '127.0.0.1')
      .finally(() => {
        ipFetchPromise = null;
      });
  }
  return ipFetchPromise;
}

export function loadSystemUsageLogs(): SystemUsageLogEntry[] {
  try {
    const raw = localStorage.getItem(SYSTEM_USAGE_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function recordSystemUsageActivity(params: {
  activity: string;
  userName?: string | null;
  category?: string;
  ipAddress?: string;
}): Promise<SystemUsageLogEntry> {
  const userName =
    String(params.userName || '').trim() ||
    (() => {
      try {
        return localStorage.getItem('iab_logged_in_user') || 'admin.fosiiz';
      } catch {
        return 'admin.fosiiz';
      }
    })();

  let ip = String(params.ipAddress || '').trim();
  if (!ip) {
    ip = inMemoryClientIp || (await getClientIpAddress());
  }

  const entry: SystemUsageLogEntry = {
    id: `usage_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    activity: params.activity,
    userName,
    ipAddress: ip || '127.0.0.1',
    timestamp: new Date().toISOString(),
    category: params.category || 'system'
  };

  try {
    const existing = loadSystemUsageLogs();
    const next = [entry, ...existing].slice(0, 1000);
    localStorage.setItem(SYSTEM_USAGE_LOG_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('iab_system_usage_updated', { detail: entry }));
  } catch {}

  void fetch('/api/mysql/logs/usage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry)
  }).catch(() => {});

  return entry;
}

export function loadNotificationDeliveryLogs(): NotificationDeliveryLogEntry[] {
  try {
    const raw = localStorage.getItem(NOTIF_DELIVERY_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordNotificationDelivery(
  entry: Omit<NotificationDeliveryLogEntry, 'id' | 'sentAt'> & { sentAt?: string }
): NotificationDeliveryLogEntry {
  const record: NotificationDeliveryLogEntry = {
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    sentAt: entry.sentAt || new Date().toISOString(),
    ...entry
  };

  try {
    const existing = loadNotificationDeliveryLogs();
    const next = [record, ...existing].slice(0, 1000);
    localStorage.setItem(NOTIF_DELIVERY_LOG_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('iab_notification_delivery_updated', { detail: record }));
  } catch {}

  void fetch('/api/mysql/logs/notification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(record)
  }).catch(() => {});

  return record;
}

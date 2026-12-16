import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  BellRing,
  BellOff,
  CheckCheck,
  ListChecks,
  Clock,
  AlertTriangle,
  ShieldAlert,
  RotateCw,
  AlertCircle,
  BookOpen,
  BookmarkCheck,
  BookmarkX,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  Send,
  X,
  Trash2,
  Megaphone,
  CreditCard,
  Wallet,
  MessageSquare,
} from 'lucide-react';
import { RoundedPagination } from './RoundedPagination';
import {
  initChatSoundUnlock,
  playBellNotificationSound,
  REALTIME_NOTIF_CHANNEL,
} from '../utils/chatSound';

export type MemberNotificationType =
  | 'due_soon'
  | 'overdue'
  | 'overdue_14'
  | 'renewed'
  | 'renewal_limit_3'
  | 'checkout'
  | 'reserve'
  | 'cancel_reserve'
  | 'return'
  | 'pickup_ready'
  | 'membership_expiry'
  | 'fine_notice'
  | 'admin_broadcast'
  | 'chat_reply';

export interface MemberNotificationItem {
  id: string;
  type: MemberNotificationType;
  severity: 'info' | 'success' | 'warning' | 'urgent';
  title: string;
  message: string;
  bookId?: string;
  bookTitle?: string;
  createdAt: string;
  read: boolean;
}

interface OpacMemberNotificationBellProps {
  memberToken: string;
  uiLang?: 'th' | 'en';
  resolvedAccent?: string;
  refreshNonce?: number;
  onOpenMyLibrary?: () => void;
  onOpenMemberChat?: () => void;
  onUnauthorized?: () => void;
}

const PUSH_PREF_STORAGE_KEY = 'opac_member_webpush_enabled_v1';
const PUSH_SEEN_IDS_STORAGE_KEY = 'opac_member_webpush_seen_ids_v1';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function readSeenPushIds(): Set<string> {
  try {
    const raw = localStorage.getItem(PUSH_SEEN_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenPushIds(ids: Set<string>) {
  try {
    localStorage.setItem(PUSH_SEEN_IDS_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // ignore storage errors
  }
}

function formatRelativeOrThaiDate(iso?: string, isEn?: boolean): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16);
  const diffMs = Date.now() - dt.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return isEn ? 'Just now' : 'เมื่อสักครู่';
  if (diffMin < 60) return isEn ? `${diffMin}m ago` : `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return isEn ? `${diffHr}h ago` : `${diffHr} ชม. ที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return isEn ? `${diffDay}d ago` : `${diffDay} วันที่แล้ว`;
  try {
    return dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function getCalendarDayDiff(iso?: string): number {
  if (!iso) return 0;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 0;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  return Math.max(0, Math.round((startOfToday - startOfItem) / 86_400_000));
}

function formatClockTime(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatMobileDayLabel(iso?: string, isEn?: boolean): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const dayDiff = getCalendarDayDiff(iso);
  if (dayDiff === 0) return isEn ? 'Today' : 'วันนี้';
  if (dayDiff === 1) return isEn ? 'Yesterday' : 'เมื่อวาน';
  if (dayDiff <= 7) return isEn ? `${dayDiff}d ago` : `${dayDiff} วันที่แล้ว`;
  try {
    return dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function getNotificationMeta(type: MemberNotificationType): {
  Icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  iconColor: string;
  category: 'due' | 'loan' | 'reserve';
} {
  switch (type) {
    case 'overdue_14':
      return {
        Icon: ShieldAlert,
        iconBg: 'bg-red-100 dark:bg-red-950/60',
        iconColor: 'text-red-600 dark:text-red-400',
        category: 'due',
      };
    case 'overdue':
      return {
        Icon: AlertTriangle,
        iconBg: 'bg-rose-100 dark:bg-rose-950/60',
        iconColor: 'text-rose-600 dark:text-rose-400',
        category: 'due',
      };
    case 'due_soon':
      return {
        Icon: Clock,
        iconBg: 'bg-amber-100 dark:bg-amber-950/60',
        iconColor: 'text-amber-600 dark:text-amber-400',
        category: 'due',
      };
    case 'renewal_limit_3':
      return {
        Icon: AlertCircle,
        iconBg: 'bg-orange-100 dark:bg-orange-950/60',
        iconColor: 'text-orange-600 dark:text-orange-400',
        category: 'loan',
      };
    case 'renewed':
      return {
        Icon: RotateCw,
        iconBg: 'bg-emerald-100 dark:bg-emerald-950/60',
        iconColor: 'text-emerald-600 dark:text-emerald-400',
        category: 'loan',
      };
    case 'checkout':
      return {
        Icon: BookOpen,
        iconBg: 'bg-indigo-100 dark:bg-indigo-950/60',
        iconColor: 'text-indigo-600 dark:text-indigo-400',
        category: 'loan',
      };
    case 'return':
      return {
        Icon: CheckCircle2,
        iconBg: 'bg-emerald-100 dark:bg-emerald-950/60',
        iconColor: 'text-emerald-600 dark:text-emerald-400',
        category: 'loan',
      };
    case 'reserve':
      return {
        Icon: BookmarkCheck,
        iconBg: 'bg-sky-100 dark:bg-sky-950/60',
        iconColor: 'text-sky-600 dark:text-sky-400',
        category: 'reserve',
      };
    case 'cancel_reserve':
      return {
        Icon: BookmarkX,
        iconBg: 'bg-slate-200 dark:bg-slate-800',
        iconColor: 'text-slate-600 dark:text-slate-300',
        category: 'reserve',
      };
    case 'pickup_ready':
      return {
        Icon: PackageCheck,
        iconBg: 'bg-teal-100 dark:bg-teal-950/60',
        iconColor: 'text-teal-600 dark:text-teal-400',
        category: 'reserve',
      };
    case 'membership_expiry':
      return {
        Icon: CreditCard,
        iconBg: 'bg-amber-100 dark:bg-amber-950/60',
        iconColor: 'text-amber-700 dark:text-amber-400',
        category: 'due',
      };
    case 'fine_notice':
      return {
        Icon: Wallet,
        iconBg: 'bg-rose-100 dark:bg-rose-950/60',
        iconColor: 'text-rose-600 dark:text-rose-400',
        category: 'due',
      };
    case 'chat_reply':
      return {
        Icon: MessageSquare,
        iconBg: 'bg-blue-100 dark:bg-blue-950/60',
        iconColor: 'text-blue-600 dark:text-blue-400',
        category: 'loan',
      };
    case 'admin_broadcast':
    default:
      return {
        Icon: Megaphone,
        iconBg: 'bg-violet-100 dark:bg-violet-950/60',
        iconColor: 'text-violet-600 dark:text-violet-400',
        category: 'loan',
      };
  }
}

export const OpacMemberNotificationBell: React.FC<OpacMemberNotificationBellProps> = ({
  memberToken,
  uiLang = 'th',
  resolvedAccent = '#2563eb',
  refreshNonce = 0,
  onOpenMyLibrary,
  onOpenMemberChat,
  onUnauthorized,
}) => {
  const isEn = uiLang === 'en';
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<MemberNotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'due' | 'loan' | 'reserve'>('all');
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const isBrowserNotificationSupported = (): boolean => {
    try {
      return (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        typeof window.Notification !== 'undefined'
      );
    } catch {
      return false;
    }
  };
  const getNotificationPermissionSafe = (): NotificationPermission => {
    try {
      if (!isBrowserNotificationSupported()) return 'default';
      return window.Notification.permission || 'default';
    } catch {
      return 'default';
    }
  };

  const [pushSupported] = useState<boolean>(() => isBrowserNotificationSupported());
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    getNotificationPermissionSafe()
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    try {
      return (
        getNotificationPermissionSafe() === 'granted' &&
        localStorage.getItem(PUSH_PREF_STORAGE_KEY) !== 'off'
      );
    } catch {
      return false;
    }
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [mobileScopeTab, setMobileScopeTab] = useState<'my' | 'system'>('my');
  const [mobileReadFilter, setMobileReadFilter] = useState<'all' | 'read' | 'unread'>('all');
  const [mobileSystemCategory, setMobileSystemCategory] = useState<'due' | 'loan' | 'reserve'>('due');
  const [selectedNotification, setSelectedNotification] = useState<MemberNotificationItem | null>(null);
  const [mobileNotifPage, setMobileNotifPage] = useState(1);
  const [mobileNotifPageSize, setMobileNotifPageSize] = useState(10);
  const [showMobilePushPanel, setShowMobilePushPanel] = useState(false);
  const [liveToast, setLiveToast] = useState<MemberNotificationItem | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const mobilePortalRef = useRef<HTMLDivElement>(null);
  const detailModalRef = useRef<HTMLDivElement>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const onOpenMyLibraryRef = useRef(onOpenMyLibrary);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const pushEnabledRef = useRef(pushEnabled);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const initializedKnownRef = useRef(false);
  const knownUnreadIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const autoSubscribedRef = useRef(false);

  useEffect(() => {
    initChatSoundUnlock();
  }, []);

  useEffect(() => {
    onOpenMyLibraryRef.current = onOpenMyLibrary;
    onUnauthorizedRef.current = onUnauthorized;
    pushEnabledRef.current = pushEnabled;
  }, [onOpenMyLibrary, onUnauthorized, pushEnabled]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const ensureServiceWorker = useCallback(async (): Promise<ServiceWorkerRegistration | null> => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
    if (swRegRef.current) return swRegRef.current;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      swRegRef.current = reg;
      return reg;
    } catch {
      return null;
    }
  }, []);

  const showBrowserNotification = useCallback(
    async (title: string, body: string, tag: string) => {
      if (getNotificationPermissionSafe() !== 'granted') return false;
      try {
        const reg = await ensureServiceWorker();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            tag,
            icon: '/pwa-192x192.png',
            badge: '/favicon-32x32.png',
            data: { url: '/opac' },
          });
          return true;
        }
      } catch {
        // Fallback to window.Notification
      }
      try {
        const n = new Notification(title, { body, tag, icon: '/pwa-192x192.png' });
        n.onclick = () => {
          window.focus();
          onOpenMyLibraryRef.current?.();
          n.close();
        };
        return true;
      } catch {
        return false;
      }
    },
    [ensureServiceWorker]
  );

  const triggerLiveToast = useCallback((item: MemberNotificationItem) => {
    setLiveToast(item);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setLiveToast(null);
    }, 6500);
  }, []);

  const fetchNotifications = useCallback(
    async (allowBrowserAlert = true, force = false, silent = false) => {
      if (!memberToken) return;
      if (inFlightRef.current) return;
      const now = Date.now();
      if (!force && now - lastFetchedAtRef.current < 2_000) return;

      inFlightRef.current = true;
      lastFetchedAtRef.current = now;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/auth/admin/member-notifications', {
          headers: {
            Authorization: `Bearer ${memberToken}`,
            Accept: 'application/json',
          },
          cache: 'no-store',
        });
        if (res.status === 401) {
          onUnauthorizedRef.current?.();
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) return;

        const list: MemberNotificationItem[] = Array.isArray(json.notifications)
          ? json.notifications.filter((n: MemberNotificationItem) => n?.type !== 'chat_reply')
          : [];
        setNotifications(list);
        if (typeof json.vapidPublicKey === 'string' && json.vapidPublicKey) {
          setVapidPublicKey(json.vapidPublicKey);
        }

        const unreadItems = list.filter((item) => !item.read);
        if (!initializedKnownRef.current) {
          initializedKnownRef.current = true;
          knownUnreadIdsRef.current = new Set(unreadItems.map((item) => item.id));
        } else {
          const newlyArrived = unreadItems.filter((item) => !knownUnreadIdsRef.current.has(item.id));
          knownUnreadIdsRef.current = new Set(unreadItems.map((item) => item.id));
          if (newlyArrived.length > 0 && allowBrowserAlert) {
            playBellNotificationSound();
            triggerLiveToast(newlyArrived[0]);
          }
        }

        // Dispatch browser/mobile OS notifications for newly discovered unread items
        if (
          allowBrowserAlert &&
          pushEnabledRef.current &&
          getNotificationPermissionSafe() === 'granted'
        ) {
          const seen = readSeenPushIds();
          const newUnread = unreadItems.filter((item) => !seen.has(item.id));
          if (newUnread.length > 0) {
            for (const item of newUnread.slice(0, 2)) {
              void showBrowserNotification(item.title, item.message, item.id);
            }
            for (const item of newUnread) seen.add(item.id);
            saveSeenPushIds(seen);
          }
        }
      } catch {
        // Non-fatal network error
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [memberToken, showBrowserNotification, triggerLiveToast]
  );

  // Auto-sync PushManager subscription in background if user already granted permission & turned push on
  useEffect(() => {
    if (!memberToken || !pushEnabled || !vapidPublicKey || autoSubscribedRef.current) return;
    if (getNotificationPermissionSafe() !== 'granted') return;
    autoSubscribedRef.current = true;
    void (async () => {
      try {
        const reg = await ensureServiceWorker();
        if (!reg || !('PushManager' in window)) return;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
          });
        }
        const subJson = sub.toJSON();
        if (subJson?.endpoint && subJson?.keys?.p256dh && subJson?.keys?.auth) {
          await fetch('/api/auth/admin/member-push-subscribe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${memberToken}`,
            },
            body: JSON.stringify({
              action: 'subscribe',
              subscription: {
                endpoint: subJson.endpoint,
                keys: {
                  p256dh: subJson.keys.p256dh,
                  auth: subJson.keys.auth,
                },
              },
              deviceLabel: navigator.userAgent.slice(0, 60),
            }),
          });
        }
      } catch {
        // Non-fatal
      }
    })();
  }, [memberToken, pushEnabled, vapidPublicKey, ensureServiceWorker]);

  // Reset known set when member changes
  useEffect(() => {
    initializedKnownRef.current = false;
    knownUnreadIdsRef.current = new Set();
    autoSubscribedRef.current = false;
  }, [memberToken]);

  // Real-time notification sync: throttled polling (60s visible only) + instant BroadcastChannel/event refresh
  useEffect(() => {
    if (!memberToken) return;
    void fetchNotifications(true, refreshNonce > 0, refreshNonce > 0);

    const interval = window.setInterval(() => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (hidden) return;
      void fetchNotifications(true, false, true);
    }, 60_000);

    const handleInstantRefresh = () => {
      void fetchNotifications(true, true, true);
    };
    const handleFocusOrVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Date.now() - lastFetchedAtRef.current < 20_000) return;
      void fetchNotifications(true, false, true);
    };
    window.addEventListener('iab_member_notifications_refresh', handleInstantRefresh);
    window.addEventListener('focus', handleFocusOrVisibility);
    document.addEventListener('visibilitychange', handleFocusOrVisibility);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(REALTIME_NOTIF_CHANNEL);
        bc.onmessage = (ev) => {
          const target = ev?.data?.target;
          if (target === 'member' || target === 'all') {
            void fetchNotifications(true, true, true);
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('iab_member_notifications_refresh', handleInstantRefresh);
      window.removeEventListener('focus', handleFocusOrVisibility);
      document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
    };
  }, [memberToken, fetchNotifications, refreshNonce]);

  useEffect(() => {
    if (!open && !selectedNotification) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (detailModalRef.current?.contains(target)) return;
      if (containerRef.current?.contains(target)) return;
      if (mobilePortalRef.current?.contains(target)) return;
      if (selectedNotification) {
        setSelectedNotification(null);
        return;
      }
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedNotification) {
          setSelectedNotification(null);
        } else {
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);

    const prevOverflow = document.body.style.overflow;
    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobileViewport && (open || selectedNotification)) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      if (isMobileViewport) {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [open, selectedNotification]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (filterTab === 'all') return notifications;
    return notifications.filter((n) => getNotificationMeta(n.type).category === filterTab);
  }, [notifications, filterTab]);

  const mobileUnreadByScope = useMemo(() => {
    let my = 0;
    let system = 0;
    const systemByCat = { due: 0, loan: 0, reserve: 0 };
    for (const item of notifications) {
      if (item.read) continue;
      my += 1;
      if (item.type !== 'chat_reply') {
        system += 1;
        const cat = getNotificationMeta(item.type).category;
        systemByCat[cat] += 1;
      }
    }
    return { my, system, systemByCat };
  }, [notifications]);

  const mobileScopedNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (mobileScopeTab === 'system') {
        if (n.type === 'chat_reply') return false;
        return getNotificationMeta(n.type).category === mobileSystemCategory;
      }
      if (mobileReadFilter === 'read' && !n.read) return false;
      if (mobileReadFilter === 'unread' && n.read) return false;
      return true;
    });
  }, [notifications, mobileScopeTab, mobileReadFilter, mobileSystemCategory]);

  useEffect(() => {
    setMobileNotifPage(1);
  }, [mobileScopeTab, mobileReadFilter, mobileSystemCategory]);

  const mobileTotalPages = Math.max(1, Math.ceil(mobileScopedNotifications.length / mobileNotifPageSize));
  const safeMobileNotifPage = Math.min(mobileNotifPage, mobileTotalPages);

  const mobileGroupedNotifications = useMemo(() => {
    const startIdx = (safeMobileNotifPage - 1) * mobileNotifPageSize;
    const paged = mobileScopedNotifications.slice(startIdx, startIdx + mobileNotifPageSize);

    const today: MemberNotificationItem[] = [];
    const last7Days: MemberNotificationItem[] = [];
    const earlier: MemberNotificationItem[] = [];

    for (const item of paged) {
      const dayDiff = getCalendarDayDiff(item.createdAt);
      if (dayDiff === 0) today.push(item);
      else if (dayDiff <= 7) last7Days.push(item);
      else earlier.push(item);
    }

    const sections: Array<{ key: string; label: string; items: MemberNotificationItem[] }> = [];
    if (today.length > 0) {
      sections.push({ key: 'today', label: isEn ? 'Today' : 'วันนี้', items: today });
    }
    if (last7Days.length > 0) {
      sections.push({
        key: 'last7',
        label: isEn ? 'Last 7 Days' : '7 วันย้อนหลัง',
        items: last7Days,
      });
    }
    if (earlier.length > 0) {
      sections.push({ key: 'earlier', label: isEn ? 'Earlier' : 'ก่อนหน้านี้', items: earlier });
    }
    return sections;
  }, [mobileScopedNotifications, safeMobileNotifPage, mobileNotifPageSize, isEn]);

  const markIdsRead = async (ids: string[]) => {
    if (!memberToken || ids.length === 0) return;
    const idSet = new Set(ids);
    setNotifications((prev) => prev.map((n) => (idSet.has(n.id) ? { ...n, read: true } : n)));
    try {
      await fetch('/api/auth/admin/member-notifications-read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ ids }),
      });
    } catch {
      // Non-fatal
    }
  };

  const handleMarkAllRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await markIdsRead(unreadIds);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDeleteNotification = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!memberToken || !id) return;
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await fetch('/api/auth/admin/member-notifications-clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ ids: [id], clearAll: false }),
      });
    } catch {
      // Non-fatal
    }
  };

  const handleClearAllNotifications = async () => {
    if (!memberToken || clearingAll || notifications.length === 0) return;
    setClearingAll(true);
    const allIds = notifications.map((n) => n.id);
    setNotifications([]);
    setConfirmClearAll(false);
    try {
      await fetch('/api/auth/admin/member-notifications-clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ ids: allIds, clearAll: true }),
      });
    } catch {
      // Non-fatal
    } finally {
      setClearingAll(false);
    }
  };

  const handleNotificationClick = (item: MemberNotificationItem) => {
    if (!item.read) {
      void markIdsRead([item.id]);
    }
    setSelectedNotification({ ...item, read: true });
  };

  const getCategoryDisplayLabel = (type: MemberNotificationType): string => {
    if (type === 'chat_reply') return isEn ? 'Librarian Chat' : 'ข้อความแชตจากบรรณารักษ์';
    if (type === 'admin_broadcast') return isEn ? 'Library Announcement' : 'ประกาศจากห้องสมุด';
    const cat = getNotificationMeta(type).category;
    if (cat === 'due') return isEn ? 'Due / Overdue' : 'ครบ/เกินกำหนด';
    if (cat === 'reserve') return isEn ? 'Holds & Pickup' : 'จอง/รับหนังสือ';
    return isEn ? 'Loans & Renew' : 'ยืม-คืน/ต่ออายุ';
  };

  const formatFullNotificationDateTime = (iso?: string): string => {
    if (!iso) return '';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    try {
      const datePart = dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      const timePart = formatClockTime(iso);
      return isEn ? `${datePart} · ${timePart}` : `${datePart} เวลา ${timePart} น.`;
    } catch {
      return iso.slice(0, 16);
    }
  };

  const handleToggleWebPush = async () => {
    if (!pushSupported || pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);

    try {
      if (pushEnabled) {
        try {
          localStorage.setItem(PUSH_PREF_STORAGE_KEY, 'off');
        } catch {
          // ignore
        }
        try {
          const reg = await ensureServiceWorker();
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            await fetch('/api/auth/admin/member-push-subscribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${memberToken}`,
              },
              body: JSON.stringify({ action: 'unsubscribe', endpoint: sub.endpoint }),
            });
            await sub.unsubscribe().catch(() => {});
          }
        } catch {
          // Non-fatal
        }
        setPushEnabled(false);
        setPushFeedback(
          isEn
            ? 'Browser/mobile push alerts paused.'
            : 'ปิดการเด้งแจ้งเตือนนอกหน้าเว็บแล้ว'
        );
        return;
      }

      if (!isBrowserNotificationSupported() || typeof window.Notification.requestPermission !== 'function') {
        setPushEnabled(false);
        return;
      }
      const perm = await window.Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setPushEnabled(false);
        setPushFeedback(
          perm === 'denied'
            ? isEn
              ? 'Notification permission is blocked in browser settings.'
              : 'เบราว์เซอร์บล็อกสิทธิ์แจ้งเตือนไว้ กรุณาเปิดอนุญาตในการตั้งค่าเบราว์เซอร์'
            : isEn
              ? 'Permission request was dismissed.'
              : 'ยังไม่ได้อนุญาตการแจ้งเตือน'
        );
        return;
      }

      try {
        localStorage.setItem(PUSH_PREF_STORAGE_KEY, 'on');
      } catch {
        // ignore
      }

      const reg = await ensureServiceWorker();
      if (reg && 'PushManager' in window && vapidPublicKey) {
        try {
          let sub = await reg.pushManager.getSubscription();
          if (!sub) {
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
            });
          }
          const subJson = sub.toJSON();
          if (subJson?.endpoint && subJson?.keys?.p256dh && subJson?.keys?.auth) {
            await fetch('/api/auth/admin/member-push-subscribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${memberToken}`,
              },
              body: JSON.stringify({
                action: 'subscribe',
                subscription: {
                  endpoint: subJson.endpoint,
                  keys: {
                    p256dh: subJson.keys.p256dh,
                    auth: subJson.keys.auth,
                  },
                },
                deviceLabel: navigator.userAgent.slice(0, 60),
              }),
            });
          }
        } catch {
          // Local Service Worker notifications still work even without PushManager
        }
      }

      // Mark current notifications as seen so enabling doesn't spam historical items
      const seen = readSeenPushIds();
      for (const n of notifications) seen.add(n.id);
      saveSeenPushIds(seen);

      setPushEnabled(true);
      await showBrowserNotification(
        isEn ? 'Library Alerts Enabled' : 'เปิดการแจ้งเตือนห้องสมุดแล้ว',
        isEn
          ? 'You will now receive due-date, loan, renewal, and reservation pickup alerts.'
          : 'ระบบจะแจ้งเตือนวันครบกำหนดส่ง การยืม-คืน ต่ออายุ และการรับหนังสือจองให้ทราบทันที',
        `welcome_push_${Date.now()}`
      );
      setPushFeedback(
        isEn
          ? 'Browser & mobile push notifications enabled.'
          : 'เปิดเด้งแจ้งเตือนผ่านเบราว์เซอร์และมือถือเรียบร้อยแล้ว'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const shown = await showBrowserNotification(
        isEn ? 'IAB IQRA Library Alert Test' : 'ทดสอบแจ้งเตือนห้องสมุด IAB IQRA LIBRARY',
        isEn
          ? 'Your browser/mobile notification channel is active and ready.'
          : 'ระบบแจ้งเตือนนอกหน้าเว็บผ่านเบราว์เซอร์และมือถือพร้อมใช้งานแล้ว',
        `test_local_${Date.now()}`
      );
      if (vapidPublicKey) {
        void fetch('/api/auth/admin/member-push-subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${memberToken}`,
          },
          body: JSON.stringify({ action: 'test' }),
        }).catch(() => {});
      }
      setPushFeedback(
        shown
          ? isEn
            ? 'Test notification sent to your device.'
            : 'ส่งการแจ้งเตือนทดสอบไปยังอุปกรณ์ของคุณแล้ว'
          : isEn
            ? 'Please allow browser notifications first.'
            : 'กรุณากดเปิดสิทธิ์แจ้งเตือนบนเบราว์เซอร์ก่อนทดสอบ'
      );
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void fetchNotifications(false, true);
        }}
        aria-label={isEn ? 'Notifications' : 'การแจ้งเตือน'}
        aria-expanded={open}
        title={isEn ? 'Library Notifications' : 'การแจ้งเตือนห้องสมุด'}
        className="relative flex items-center justify-center w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white transition-all cursor-pointer"
      >
        {unreadCount > 0 ? (
          <BellRing className="w-4 h-4 text-amber-200" />
        ) : (
          <Bell className="w-4 h-4 text-white" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none flex items-center justify-center border border-white shadow-sm tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="hidden md:block absolute right-0 mt-2.5 w-[410px] max-w-[420px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden z-[90] text-slate-800 dark:text-slate-100">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-900">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 shrink-0" style={{ color: resolvedAccent }} />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {isEn ? 'Notifications' : 'การแจ้งเตือนห้องสมุด'}
              </h3>
              {unreadCount > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 tabular-nums">
                  {unreadCount} {isEn ? 'unread' : 'ใหม่'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Read all' : 'อ่านทั้งหมด'}</span>
                </button>
              )}
              {notifications.length > 0 && !confirmClearAll && (
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => setConfirmClearAll(true)}
                  title={isEn ? 'Clear all notifications' : 'ล้างการแจ้งเตือนทั้งหมด'}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Clear' : 'ล้างทั้งหมด'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchNotifications(false, true)}
                disabled={loading}
                aria-label={isEn ? 'Refresh' : 'รีเฟรช'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmClearAll(false);
                  setOpen(false);
                }}
                aria-label={isEn ? 'Close' : 'ปิด'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {confirmClearAll && (
            <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-rose-800 dark:text-rose-200">
                {isEn ? 'Clear all notifications?' : 'ยืนยันล้างการแจ้งเตือนทั้งหมด?'}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'ยกเลิก'}
                </button>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={handleClearAllNotifications}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  {isEn ? 'Confirm Clear' : 'ยืนยันล้าง'}
                </button>
              </div>
            </div>
          )}

          {/* Web Push Notification Control Bar */}
          {pushSupported && (
            <div className="px-4 py-2.5 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    {pushEnabled ? (
                      <BellRing className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {isEn ? 'Browser & Mobile Push Alerts' : 'เด้งแจ้งเตือนผ่านเบราว์เซอร์/มือถือ'}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {pushEnabled
                      ? isEn
                        ? 'Active — alerts pop up outside the page'
                        : 'เปิดใช้งานอยู่ — แจ้งเตือนเด้งนอกหน้าเว็บทันที'
                      : permission === 'denied'
                        ? isEn
                          ? 'Blocked in browser settings'
                          : 'ถูกบล็อกในการตั้งค่าเบราว์เซอร์'
                        : isEn
                          ? 'Enable to get due-date & pickup alerts on your device'
                          : 'เปิดรับแจ้งเตือนกำหนดส่ง-รับหนังสือบนอุปกรณ์ของคุณ'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pushEnabled && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleSendTestPush}
                      title={isEn ? 'Send test notification' : 'ทดสอบเด้งแจ้งเตือน'}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isEn ? 'Test' : 'ทดสอบ'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={handleToggleWebPush}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      pushEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    {pushBusy
                      ? '...'
                      : pushEnabled
                        ? isEn
                          ? 'On'
                          : 'เปิดอยู่'
                        : isEn
                          ? 'Enable'
                          : 'เปิดแจ้งเตือน'}
                  </button>
                </div>
              </div>
              {pushFeedback && (
                <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  {pushFeedback}
                </p>
              )}
            </div>
          )}

          {/* Category Filter Tabs */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto bg-white dark:bg-slate-900">
            {(
              [
                { id: 'all', label: isEn ? 'All' : 'ทั้งหมด' },
                { id: 'due', label: isEn ? 'Due / Overdue' : 'ครบ/เกินกำหนด' },
                { id: 'loan', label: isEn ? 'Loans & Renew' : 'ยืม-คืน/ต่ออายุ' },
                { id: 'reserve', label: isEn ? 'Holds & Pickup' : 'จอง/รับหนังสือ' },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Notification Feed */}
          <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {loading && notifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-5 h-5 mx-auto mb-2 animate-spin text-slate-400" />
                {isEn ? 'Loading notifications...' : 'กำลังโหลดการแจ้งเตือน...'}
              </div>
            ) : filteredNotifications.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                <Bell className="w-7 h-7 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  {isEn ? 'No notifications in this category' : 'ไม่มีการแจ้งเตือนในหมวดนี้'}
                </p>
              </div>
            ) : (
              filteredNotifications.map((item) => {
                const { Icon, iconBg, iconColor } = getNotificationMeta(item.type);
                return (
                  <div
                    key={item.id}
                    className={`group relative flex items-start gap-2 px-4 py-3 transition-colors ${
                      item.read
                        ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        : 'bg-sky-50/60 dark:bg-sky-950/20 hover:bg-sky-50 dark:hover:bg-sky-950/35'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(item)}
                      className="flex-1 min-w-0 text-left flex items-start gap-3 cursor-pointer"
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconBg} ${iconColor}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-xs leading-snug ${
                              item.read
                                ? 'font-semibold text-slate-700 dark:text-slate-300'
                                : 'font-bold text-slate-900 dark:text-white'
                            }`}
                          >
                            {item.title}
                          </p>
                          {!item.read && (
                            <span
                              className="w-2 h-2 rounded-full bg-rose-500 shrink-0 mt-1"
                              aria-label="unread"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {item.message}
                        </p>
                        <p className="mt-1 text-[10.5px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {formatRelativeOrThaiDate(item.createdAt, isEn)}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleDeleteNotification(e, item.id)}
                      aria-label={isEn ? 'Delete notification' : 'ลบการแจ้งเตือนนี้'}
                      title={isEn ? 'Delete' : 'ลบรายการนี้'}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition cursor-pointer shrink-0 mt-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {onOpenMyLibrary && (
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? `${notifications.length} total alerts`
                  : `ทั้งหมด ${notifications.length} รายการ`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenMyLibrary();
                }}
                className="text-xs font-semibold hover:underline cursor-pointer"
                style={{ color: resolvedAccent }}
              >
                {isEn ? 'Open My Library →' : 'ไปยังห้องสมุดของฉัน →'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mobile Full-Screen Notification Overlay (< 768px) */}
      {open &&
        typeof document !== 'undefined' &&
        Boolean(document.body) &&
        createPortal(
          <div
            ref={mobilePortalRef}
            role="dialog"
            aria-modal="true"
            aria-label={isEn ? 'Notifications' : 'แจ้งเตือน'}
            className="fixed inset-0 z-[100] md:hidden bg-[#f5f6fa] dark:bg-slate-950 flex flex-col text-slate-800 dark:text-slate-100"
          >
            {/* Mobile Top App Bar */}
            <header
              className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800/90 px-3"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <div className="h-12 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearAll(false);
                    setShowMobilePushPanel(false);
                    setOpen(false);
                  }}
                  aria-label={isEn ? 'Back' : 'ย้อนกลับ'}
                  className="w-10 h-10 rounded-full flex items-center justify-center active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
                  style={{ color: resolvedAccent }}
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <h2
                  className="text-[17px] font-bold tracking-tight text-center truncate"
                  style={{ color: resolvedAccent }}
                >
                  {isEn ? 'Notifications' : 'แจ้งเตือน'}
                </h2>

                <div className="flex items-center gap-0.5 shrink-0">
                  {pushSupported && (
                    <button
                      type="button"
                      onClick={() => setShowMobilePushPanel((prev) => !prev)}
                      aria-label={isEn ? 'Push alert settings' : 'ตั้งค่าการเด้งแจ้งเตือน'}
                      title={isEn ? 'Push alert settings' : 'ตั้งค่าการเด้งแจ้งเตือน'}
                      className="w-9 h-9 rounded-full flex items-center justify-center active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
                      style={{ color: resolvedAccent }}
                    >
                      {pushEnabled ? (
                        <BellRing className="w-5 h-5" />
                      ) : (
                        <BellOff className="w-5 h-5 opacity-75" />
                      )}
                    </button>
                  )}
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      disabled={clearingAll}
                      onClick={() => setConfirmClearAll((prev) => !prev)}
                      aria-label={isEn ? 'Clear all notifications' : 'ล้างการแจ้งเตือนทั้งหมด'}
                      title={isEn ? 'Clear all' : 'ล้างทั้งหมด'}
                      className="w-9 h-9 rounded-full flex items-center justify-center active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                      style={{ color: resolvedAccent }}
                    >
                      <Trash2 className="w-[19px] h-[19px]" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={markingAll || unreadCount === 0}
                    onClick={handleMarkAllRead}
                    aria-label={isEn ? 'Mark all as read' : 'ทำเครื่องหมายอ่านทั้งหมด'}
                    title={isEn ? 'Mark all as read' : 'อ่านทั้งหมด'}
                    className="w-9 h-9 rounded-full flex items-center justify-center active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer disabled:opacity-35"
                    style={{ color: resolvedAccent }}
                  >
                    <ListChecks className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </header>

            {/* Optional Confirm Clear All Strip */}
            {confirmClearAll && (
              <div className="shrink-0 px-4 py-3 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                  {isEn ? 'Clear all notifications?' : 'ยืนยันล้างการแจ้งเตือนทั้งหมด?'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    {isEn ? 'Cancel' : 'ยกเลิก'}
                  </button>
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={handleClearAllNotifications}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isEn ? 'Clear all' : 'ยืนยันล้าง'}
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible Mobile Web Push Settings Strip */}
            {pushSupported && showMobilePushPanel && (
              <div className="shrink-0 px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {isEn ? 'Device Push Alerts' : 'เด้งแจ้งเตือนบนอุปกรณ์'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {pushEnabled
                        ? isEn
                          ? 'Active — alerts pop up outside the app'
                          : 'เปิดใช้งานอยู่ — รับแจ้งเตือนทันทีบนมือถือ'
                        : permission === 'denied'
                          ? isEn
                            ? 'Blocked in browser settings'
                            : 'ถูกบล็อกในการตั้งค่าเบราว์เซอร์'
                          : isEn
                            ? 'Enable due-date and pickup notifications'
                            : 'เปิดรับแจ้งเตือนกำหนดส่งและรับหนังสือจอง'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {pushEnabled && (
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={handleSendTestPush}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3 h-3" />
                        <span>{isEn ? 'Test' : 'ทดสอบ'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleToggleWebPush}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: pushEnabled ? '#059669' : resolvedAccent }}
                    >
                      {pushBusy
                        ? '...'
                        : pushEnabled
                          ? isEn
                            ? 'On'
                            : 'เปิดอยู่'
                          : isEn
                            ? 'Enable'
                            : 'เปิดแจ้งเตือน'}
                    </button>
                  </div>
                </div>
                {pushFeedback && (
                  <p className="text-[11px] font-medium" style={{ color: resolvedAccent }}>
                    {pushFeedback}
                  </p>
                )}
              </div>
            )}

            {/* Segmented Controls Container */}
            <div className="shrink-0 px-4 pt-4 pb-3 space-y-3">
              {/* Primary Pill Switcher: ข้อความของฉัน | ข้อความระบบ */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setMobileScopeTab('my')}
                  className={`relative rounded-xl py-2.5 px-3 text-[15px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    mobileScopeTab === 'my'
                      ? 'text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                  style={
                    mobileScopeTab === 'my' ? { backgroundColor: resolvedAccent } : undefined
                  }
                >
                  <span>{isEn ? 'My Messages' : 'ข้อความของฉัน'}</span>
                  {mobileUnreadByScope.my > 0 && mobileScopeTab !== 'my' && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {mobileUnreadByScope.my > 99 ? '99+' : mobileUnreadByScope.my}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileScopeTab('system')}
                  className={`relative rounded-xl py-2.5 px-3 text-[15px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    mobileScopeTab === 'system'
                      ? 'text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                  style={
                    mobileScopeTab === 'system' ? { backgroundColor: resolvedAccent } : undefined
                  }
                >
                  <span>{isEn ? 'System Notices' : 'ข้อความระบบ'}</span>
                  {mobileUnreadByScope.system > 0 && mobileScopeTab !== 'system' && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {mobileUnreadByScope.system > 99 ? '99+' : mobileUnreadByScope.system}
                    </span>
                  )}
                </button>
              </div>

              {/* Secondary Sub-Tabs:
                  - ข้อความของฉัน: ทั้งหมด | อ่านแล้ว | ยังไม่ได้อ่าน
                  - ข้อความระบบ: ครบ/เกินกำหนด | ยืม-คืน/ต่ออายุ | จอง/รับหนังสือ */}
              {mobileScopeTab === 'my' ? (
                <div className="rounded-xl bg-white dark:bg-slate-900 p-1 shadow-[0_2px_8px_rgba(15,23,42,0.03)] border border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'all', label: isEn ? 'All' : 'ทั้งหมด' },
                      { id: 'read', label: isEn ? 'Read' : 'อ่านแล้ว' },
                      { id: 'unread', label: isEn ? 'Unread' : 'ยังไม่ได้อ่าน' },
                    ] as const
                  ).map((seg) => {
                    const active = mobileReadFilter === seg.id;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setMobileReadFilter(seg.id)}
                        className={`rounded-lg py-2 px-2 text-xs font-bold transition-all cursor-pointer ${
                          active
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                        style={active ? { backgroundColor: resolvedAccent } : undefined}
                      >
                        {seg.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-white dark:bg-slate-900 p-1 shadow-[0_2px_8px_rgba(15,23,42,0.03)] border border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'due', label: isEn ? 'Due / Overdue' : 'ครบ/เกินกำหนด' },
                      { id: 'loan', label: isEn ? 'Loans & Renew' : 'ยืม-คืน/ต่ออายุ' },
                      { id: 'reserve', label: isEn ? 'Holds & Pickup' : 'จอง/รับหนังสือ' },
                    ] as const
                  ).map((seg) => {
                    const active = mobileSystemCategory === seg.id;
                    const catUnread = mobileUnreadByScope.systemByCat[seg.id];
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setMobileSystemCategory(seg.id)}
                        className={`relative rounded-lg py-2 px-1.5 text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                          active
                            ? 'text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                        style={active ? { backgroundColor: resolvedAccent } : undefined}
                      >
                        <span className="truncate">{seg.label}</span>
                        {catUnread > 0 && !active && (
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Date-Grouped Notification Cards */}
            <div
              className="flex-1 overflow-y-auto px-4 pt-1 space-y-5"
              style={{ paddingBottom: 'max(2rem, env(safe-area-inset-bottom))' }}
            >
              {loading && notifications.length === 0 ? (
                <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                  <RefreshCw className="w-6 h-6 mx-auto mb-2.5 animate-spin text-slate-400" />
                  {isEn ? 'Loading notifications...' : 'กำลังโหลดการแจ้งเตือน...'}
                </div>
              ) : mobileGroupedNotifications.length === 0 ? (
                <div className="py-16 text-center">
                  <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-2xs flex items-center justify-center">
                    <Bell className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                  </div>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {isEn ? 'No notifications here' : 'ไม่มีข้อความแจ้งเตือนในหมวดนี้'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void fetchNotifications(false, true)}
                    className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    style={{ color: resolvedAccent }}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>{isEn ? 'Refresh' : 'รีเฟรช'}</span>
                  </button>
                </div>
              ) : (
                mobileGroupedNotifications.map((section) => (
                  <section key={section.key}>
                    <h3 className="text-[15px] font-bold text-slate-700 dark:text-slate-200 mb-3 px-0.5">
                      {section.label}
                    </h3>
                    <div className="space-y-3">
                      {section.items.map((item) => {
                        const { Icon, iconBg, iconColor } = getNotificationMeta(item.type);
                        const clockTime = formatClockTime(item.createdAt);
                        const dayLabel = formatMobileDayLabel(item.createdAt, isEn);
                        return (
                          <div
                            key={item.id}
                            onClick={() => handleNotificationClick(item)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleNotificationClick(item);
                              }
                            }}
                            className={`rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border flex items-start gap-3.5 transition-transform active:scale-[0.99] cursor-pointer ${
                              item.read
                                ? 'bg-white dark:bg-slate-900 border-slate-100/90 dark:border-slate-800'
                                : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-700 ring-1 ring-inset ring-slate-200/50 dark:ring-slate-700/50'
                            }`}
                          >
                            {/* Circular Icon Medallion */}
                            <div
                              className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${iconBg} ${iconColor}`}
                            >
                              <Icon className="w-5 h-5" />
                            </div>

                            {/* Title & Message Body */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start gap-1.5">
                                {!item.read && (
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0 mt-1.5"
                                    style={{ backgroundColor: resolvedAccent }}
                                    aria-label="unread"
                                  />
                                )}
                                <p
                                  className={`text-[15px] leading-snug break-words ${
                                    item.read
                                      ? 'font-semibold text-slate-800 dark:text-slate-200'
                                      : 'font-bold text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {item.title}
                                </p>
                              </div>
                              <p className="mt-1 text-[13px] leading-relaxed text-slate-600 dark:text-slate-400 break-words">
                                {item.message}
                              </p>
                            </div>

                            {/* Right Timestamp & Delete Column */}
                            <div className="shrink-0 flex flex-col items-end justify-between self-stretch min-w-[54px] text-right">
                              <div className="leading-tight">
                                {clockTime && (
                                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                    {clockTime}
                                  </p>
                                )}
                                {dayLabel && (
                                  <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                    {dayLabel}
                                  </p>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => void handleDeleteNotification(e, item.id)}
                                aria-label={isEn ? 'Delete notification' : 'ลบการแจ้งเตือนนี้'}
                                className="mt-2 p-1.5 -mr-1.5 rounded-lg text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 active:bg-rose-50 dark:active:bg-rose-950/40 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
              {mobileScopedNotifications.length > mobileNotifPageSize && (
                <div className="pt-2">
                  <RoundedPagination
                    currentPage={safeMobileNotifPage}
                    totalItems={mobileScopedNotifications.length}
                    pageSize={mobileNotifPageSize}
                    onPageChange={setMobileNotifPage}
                    onPageSizeChange={(size) => {
                      setMobileNotifPageSize(size);
                      setMobileNotifPage(1);
                    }}
                    accentColor={resolvedAccent}
                    isEn={isEn}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900"
                  />
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Notification Detail Popup Modal */}
      {selectedNotification &&
        typeof document !== 'undefined' &&
        Boolean(document.body) &&
        createPortal(
          (() => {
            const { Icon, iconBg, iconColor } = getNotificationMeta(selectedNotification.type);
            const categoryLabel = getCategoryDisplayLabel(selectedNotification.type);
            const fullDateTime = formatFullNotificationDateTime(selectedNotification.createdAt);
            return (
              <div
                className="fixed inset-0 z-[140] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
                role="dialog"
                aria-modal="true"
                aria-label={isEn ? 'Notification Details' : 'รายละเอียดการแจ้งเตือน'}
                onClick={() => setSelectedNotification(null)}
              >
                <div
                  ref={detailModalRef}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100"
                >
                  {/* Modal Header */}
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg} ${iconColor}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <span className="inline-block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {categoryLabel}
                        </span>
                        {fullDateTime && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums truncate">
                            {fullDateTime}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedNotification(null)}
                      aria-label={isEn ? 'Close' : 'ปิด'}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Modal Body */}
                  <div className="p-5 space-y-3.5 max-h-[65vh] overflow-y-auto">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug break-words">
                      {selectedNotification.title}
                    </h3>

                    {selectedNotification.bookTitle && (
                      <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 text-xs">
                        <BookOpen className="w-4 h-4 shrink-0 mt-0.5 text-slate-500 dark:text-slate-400" />
                        <div className="min-w-0">
                          <span className="block text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                            {isEn ? 'Resource Title' : 'ชื่อเรื่องหนังสือ'}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100 break-words">
                            {selectedNotification.bookTitle}
                          </span>
                        </div>
                      </div>
                    )}

                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line break-words">
                      {selectedNotification.message}
                    </p>
                  </div>

                  {/* Modal Footer */}
                  <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 flex items-center justify-end gap-2">
                    {selectedNotification.type === 'chat_reply' && onOpenMemberChat ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedNotification(null);
                          setOpen(false);
                          onOpenMemberChat();
                        }}
                        className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        {isEn ? 'Open Chat' : 'เปิดหน้าแชต'}
                      </button>
                    ) : onOpenMyLibrary ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedNotification(null);
                          setOpen(false);
                          onOpenMyLibrary();
                        }}
                        className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        {isEn ? 'Go to My Library' : 'ไปยังห้องสมุดของฉัน'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setSelectedNotification(null)}
                      className="px-5 py-2 rounded-xl text-white text-xs font-bold shadow-xs transition-opacity hover:opacity-90 cursor-pointer"
                      style={{ backgroundColor: resolvedAccent }}
                    >
                      {isEn ? 'Close' : 'ปิด'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* Real-time Floating Notification Toast */}
      {liveToast &&
        typeof document !== 'undefined' &&
        Boolean(document.body) &&
        createPortal(
          (() => {
            const { Icon, iconBg, iconColor } = getNotificationMeta(liveToast.type);
            return (
              <div className="fixed top-4 right-4 z-[160] w-[340px] max-w-[calc(100vw-2rem)] animate-in fade-in slide-in-from-top-3 duration-200">
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-700 shadow-2xl p-3.5 flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const item = liveToast;
                      setLiveToast(null);
                      handleNotificationClick(item);
                    }}
                    className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconBg} ${iconColor}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                        {isEn ? 'New Library Alert' : 'การแจ้งเตือนใหม่'}
                      </p>
                      <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1 mt-0.5">
                        {liveToast.title}
                      </p>
                      <p className="text-[11.5px] text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                        {liveToast.message}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveToast(null)}
                    aria-label={isEn ? 'Dismiss' : 'ปิด'}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
};

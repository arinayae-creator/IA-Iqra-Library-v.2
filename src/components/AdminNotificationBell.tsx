import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  BookmarkCheck,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  initChatSoundUnlock,
  playBellNotificationSound,
  REALTIME_NOTIF_CHANNEL,
} from '../utils/chatSound';

export interface AdminOverdue14Alert {
  id: string;
  category: 'overdue_14plus';
  severity: 'urgent';
  book_id: string;
  book_title: string;
  book_barcode: string;
  call_number: string;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_grade: string;
  member_phone: string;
  due_date: string;
  overdue_days: number;
  created_at: string;
  read: boolean;
}

export interface AdminSelfReserveAlert {
  id: string;
  category: 'self_reserve';
  severity: 'warning' | 'info';
  holdid: number;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_class: string;
  book_id: string;
  book_title: string;
  book_barcode: string;
  call_number: string;
  storage_location: string;
  library_branch: string;
  is_on_shelf: boolean;
  reserved_at: string;
  expires_at: string;
  created_at: string;
  acknowledged: boolean;
  read: boolean;
}

export interface AdminChatAlert {
  id: string;
  category?: 'chat_message';
  mbrid: number;
  memberName: string;
  memberBarcode: string;
  memberAvatar?: string;
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
}

interface AdminNotificationCounts {
  total: number;
  unread: number;
  overdue14: number;
  unreadOverdue14: number;
  selfReserve: number;
  unreadSelfReserve: number;
  onShelfPending: number;
  unreadChat?: number;
}

interface AdminNotificationBellProps {
  adminToken: string;
  uiLang: 'th' | 'en';
  onOpenMemberCirculation?: (mbrid: number, barcode?: string) => void;
  onOpenReservationsTab?: () => void;
  onOpenAdminChat?: (mbrid?: number) => void;
}

function formatThaiShortDate(raw?: string | null, isEn = false): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s.slice(0, 16);
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (isEn) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${d} ${months[mo - 1] || mo} ${y}`;
  }
  const monthsTh = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const beYear = y < 2400 ? y + 543 : y;
  return `${d} ${monthsTh[mo - 1] || mo} ${beYear}`;
}

const ADMIN_PUSH_PREF_KEY = 'iab_admin_webpush_enabled_v1';
const ADMIN_PUSH_SEEN_IDS_KEY = 'iab_admin_webpush_seen_ids_v1';

function isBrowserNotificationSupported(): boolean {
  try {
    return typeof window !== 'undefined' && 'Notification' in window && typeof window.Notification !== 'undefined';
  } catch {
    return false;
  }
}

function getNotificationPermissionSafe(): NotificationPermission {
  try {
    if (!isBrowserNotificationSupported()) return 'default';
    return window.Notification.permission || 'default';
  } catch {
    return 'default';
  }
}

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

function readSeenAdminPushIds(): Set<string> {
  try {
    const raw = localStorage.getItem(ADMIN_PUSH_SEEN_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenAdminPushIds(ids: Set<string>) {
  try {
    localStorage.setItem(ADMIN_PUSH_SEEN_IDS_KEY, JSON.stringify(Array.from(ids).slice(-250)));
  } catch {
    // ignore storage errors
  }
}

export const AdminNotificationBell: React.FC<AdminNotificationBellProps> = ({
  adminToken,
  uiLang,
  onOpenMemberCirculation,
  onOpenReservationsTab,
  onOpenAdminChat,
}) => {
  const isEn = uiLang === 'en';
  const [open, setOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'self_reserve' | 'overdue_14plus'>('all');
  const [loading, setLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [overdueItems, setOverdueItems] = useState<AdminOverdue14Alert[]>([]);
  const [selfReserveItems, setSelfReserveItems] = useState<AdminSelfReserveAlert[]>([]);
  const [counts, setCounts] = useState<AdminNotificationCounts>({
    total: 0,
    unread: 0,
    overdue14: 0,
    unreadOverdue14: 0,
    selfReserve: 0,
    unreadSelfReserve: 0,
    onShelfPending: 0,
    unreadChat: 0,
  });

  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [pushSupported] = useState<boolean>(() => isBrowserNotificationSupported());
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    getNotificationPermissionSafe()
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    try {
      return (
        getNotificationPermissionSafe() === 'granted' &&
        localStorage.getItem(ADMIN_PUSH_PREF_KEY) !== 'off'
      );
    } catch {
      return false;
    }
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [liveToast, setLiveToast] = useState<{
    id: string;
    title: string;
    body: string;
    variant: 'reserve' | 'overdue';
    mbrid?: number;
    memberBarcode?: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const pushEnabledRef = useRef(pushEnabled);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const initializedKnownRef = useRef(false);
  const knownAlertIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const autoSubscribedRef = useRef(false);

  useEffect(() => {
    initChatSoundUnlock();
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    pushEnabledRef.current = pushEnabled;
  }, [pushEnabled]);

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

  const showAdminBrowserNotification = useCallback(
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
            data: { url: '/' },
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
          setOpen(true);
          n.close();
        };
        return true;
      } catch {
        return false;
      }
    },
    [ensureServiceWorker]
  );

  const triggerLiveToast = useCallback(
    (payload: {
      id: string;
      title: string;
      body: string;
      variant: 'reserve' | 'overdue';
      mbrid?: number;
      memberBarcode?: string;
    }) => {
      setLiveToast(payload);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setLiveToast(null);
      }, 6500);
    },
    []
  );

  const fetchAdminNotifications = useCallback(
    async (options?: { silent?: boolean; force?: boolean; allowAlert?: boolean }) => {
      if (!adminToken) return;
      if (inFlightRef.current) return;
      const now = Date.now();
      const force = Boolean(options?.force);
      const silent = Boolean(options?.silent);
      const allowAlert = options?.allowAlert !== false;
      if (!force && now - lastFetchedAtRef.current < 2_000) return;

      inFlightRef.current = true;
      lastFetchedAtRef.current = now;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/auth/admin/admin-notifications', {
          headers: {
            Authorization: `Bearer ${adminToken}`,
          },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json();
        if (json?.success) {
          const nextOverdue: AdminOverdue14Alert[] = Array.isArray(json.overdueItems)
            ? json.overdueItems
            : [];
          const nextReserves: AdminSelfReserveAlert[] = Array.isArray(json.selfReserveItems)
            ? json.selfReserveItems
            : [];
          setOverdueItems(nextOverdue);
          setSelfReserveItems(nextReserves);
          if (typeof json.vapidPublicKey === 'string' && json.vapidPublicKey) {
            setVapidPublicKey(json.vapidPublicKey);
          }

          const unreadOverdue14 = nextOverdue.filter((x) => !x.read).length;
          const unreadSelfReserve = nextReserves.filter((x) => !x.read).length;
          const onShelfPending = nextReserves.filter(
            (x) => x.is_on_shelf && !x.acknowledged
          ).length;
          setCounts({
            total: nextOverdue.length + nextReserves.length,
            unread: unreadOverdue14 + unreadSelfReserve,
            overdue14: nextOverdue.length,
            unreadOverdue14,
            selfReserve: nextReserves.length,
            unreadSelfReserve,
            onShelfPending,
            unreadChat: 0,
          });

          const unreadReserveList = nextReserves.filter((x) => !x.read);
          const unreadOverdueList = nextOverdue.filter((x) => !x.read);
          const allUnreadIds = [
            ...unreadReserveList.map((x) => x.id),
            ...unreadOverdueList.map((x) => x.id),
          ];

          if (!initializedKnownRef.current) {
            initializedKnownRef.current = true;
            knownAlertIdsRef.current = new Set(allUnreadIds);
          } else {
            const newReserves = unreadReserveList.filter(
              (x) => !knownAlertIdsRef.current.has(x.id)
            );
            const newOverdue = unreadOverdueList.filter(
              (x) => !knownAlertIdsRef.current.has(x.id)
            );
            knownAlertIdsRef.current = new Set(allUnreadIds);

            if (allowAlert && (newReserves.length > 0 || newOverdue.length > 0)) {
              playBellNotificationSound();
              if (newReserves.length > 0) {
                const top = newReserves[0];
                const title = isEn
                  ? 'New Member Self-Reservation'
                  : 'สมาชิกจองหนังสือใหม่จากหน้าบ้าน OPAC';
                const body = `${top.member_name} จอง "${top.book_title}" (${top.is_on_shelf ? 'อยู่บนชั้น - รอหยิบเก็บ' : 'จองคิวรอส่งคืน'})`;
                triggerLiveToast({
                  id: top.id,
                  title,
                  body,
                  variant: 'reserve',
                  mbrid: top.mbrid,
                  memberBarcode: top.member_barcode,
                });
              } else if (newOverdue.length > 0) {
                const top = newOverdue[0];
                const title = isEn
                  ? `Overdue ${top.overdue_days} days`
                  : `ยืมเกินกำหนด ${top.overdue_days} วัน`;
                const body = `${top.member_name} · "${top.book_title}"`;
                triggerLiveToast({
                  id: top.id,
                  title,
                  body,
                  variant: 'overdue',
                  mbrid: top.mbrid,
                  memberBarcode: top.member_barcode,
                });
              }
            }
          }

          // Dispatch outside-browser OS notifications for newly discovered unread staff alerts
          if (
            allowAlert &&
            pushEnabledRef.current &&
            getNotificationPermissionSafe() === 'granted'
          ) {
            const seen = readSeenAdminPushIds();
            const newlyUnseenReserves = unreadReserveList.filter((x) => !seen.has(x.id));
            const newlyUnseenOverdue = unreadOverdueList.filter((x) => !seen.has(x.id));
            const toNotify = [
              ...newlyUnseenReserves.map((x) => ({
                id: x.id,
                title: isEn ? 'Member Self-Reservation' : 'สมาชิกจองหนังสือใหม่จากหน้าบ้าน OPAC',
                body: `${x.member_name} จอง "${x.book_title}" (${x.is_on_shelf ? 'อยู่บนชั้น - รอหยิบเก็บ' : 'จองคิวรอส่งคืน'})`,
              })),
              ...newlyUnseenOverdue.map((x) => ({
                id: x.id,
                title: isEn ? `Overdue ${x.overdue_days} days` : `ยืมเกินกำหนด ${x.overdue_days} วัน`,
                body: `${x.member_name} · "${x.book_title}"`,
              })),
            ];
            if (toNotify.length > 0) {
              for (const item of toNotify.slice(0, 2)) {
                void showAdminBrowserNotification(item.title, item.body, item.id);
              }
              for (const item of toNotify) seen.add(item.id);
              saveSeenAdminPushIds(seen);
            }
          }
        }
      } catch {
        // Ignore transient network errors
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [adminToken, isEn, showAdminBrowserNotification, triggerLiveToast]
  );

  // Auto-sync PushManager subscription if admin already granted permission & turned push on
  useEffect(() => {
    if (!adminToken || !pushEnabled || !vapidPublicKey || autoSubscribedRef.current) return;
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
          await fetch('/api/auth/admin/admin-push-subscribe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify({
              mode: 'subscribe',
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
  }, [adminToken, pushEnabled, vapidPublicKey, ensureServiceWorker]);

  // Real-time staff notification sync: throttled polling (60s visible only) + instant BroadcastChannel/event refresh
  useEffect(() => {
    if (!adminToken) return;
    void fetchAdminNotifications({ force: true, allowAlert: true });

    const interval = window.setInterval(() => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (hidden) return;
      void fetchAdminNotifications({ silent: true, allowAlert: true });
    }, 60_000);

    const onRefresh = () => {
      void fetchAdminNotifications({ silent: true, force: true, allowAlert: true });
    };
    const onFocusOrVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Date.now() - lastFetchedAtRef.current < 20_000) return;
      void fetchAdminNotifications({ silent: true, force: false, allowAlert: true });
    };
    window.addEventListener('iab_admin_notifications_refresh', onRefresh);
    window.addEventListener('focus', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(REALTIME_NOTIF_CHANNEL);
        bc.onmessage = (ev) => {
          const target = ev?.data?.target;
          if (target === 'admin' || target === 'all') {
            void fetchAdminNotifications({ silent: true, force: true, allowAlert: true });
          }
        };
      } catch {
        bc = null;
      }
    }

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('iab_admin_notifications_refresh', onRefresh);
      window.removeEventListener('focus', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
    };
  }, [adminToken, fetchAdminNotifications]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleToggleAdminPush = async () => {
    if (!pushSupported || pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      if (pushEnabled) {
        try {
          localStorage.setItem(ADMIN_PUSH_PREF_KEY, 'off');
        } catch {
          // ignore
        }
        try {
          const reg = await ensureServiceWorker();
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            await fetch('/api/auth/admin/admin-push-subscribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify({ mode: 'unsubscribe', endpoint: sub.endpoint }),
            });
            await sub.unsubscribe().catch(() => {});
          }
        } catch {
          // Non-fatal
        }
        setPushEnabled(false);
        setPushFeedback(
          isEn ? 'Outside-browser push alerts paused.' : 'ปิดการเด้งแจ้งเตือนนอกเบราว์เซอร์แล้ว'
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
              ? 'Blocked in browser settings.'
              : 'เบราว์เซอร์บล็อกสิทธิ์แจ้งเตือนไว้ กรุณาอนุญาตในการตั้งค่าเบราว์เซอร์'
            : isEn
              ? 'Permission request was dismissed.'
              : 'ยังไม่ได้อนุญาตการแจ้งเตือน'
        );
        return;
      }

      try {
        localStorage.setItem(ADMIN_PUSH_PREF_KEY, 'on');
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
            await fetch('/api/auth/admin/admin-push-subscribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`,
              },
              body: JSON.stringify({
                mode: 'subscribe',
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
          // Local SW notifications still work
        }
      }

      const seen = readSeenAdminPushIds();
      for (const x of selfReserveItems) seen.add(x.id);
      for (const x of overdueItems) seen.add(x.id);
      saveSeenAdminPushIds(seen);

      setPushEnabled(true);
      await showAdminBrowserNotification(
        isEn ? 'Staff Push Alerts Enabled' : 'เปิดแจ้งเตือนเจ้าหน้าที่นอกเบราว์เซอร์แล้ว',
        isEn
          ? 'You will receive real-time alerts for new member holds and 14+ day overdue books.'
          : 'ระบบจะแจ้งเตือนนอกหน้าจอทันทีเมื่อสมาชิกจองหนังสือใหม่หรือมียืมเกินกำหนด',
        `admin_welcome_push_${Date.now()}`
      );
      setPushFeedback(
        isEn
          ? 'Browser & device push notifications enabled.'
          : 'เปิดรับแจ้งเตือนนอกเบราว์เซอร์เรียบร้อยแล้ว'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestAdminPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const shown = await showAdminBrowserNotification(
        isEn ? 'Staff Alert Test — IAB IQRA LIBRARY' : 'ทดสอบแจ้งเตือนเจ้าหน้าที่ IAB IQRA LIBRARY',
        isEn
          ? 'Your staff Web Push Notification channel is active and ready.'
          : 'ช่องทาง Web Push Notification สำหรับเจ้าหน้าที่พร้อมทำงานแล้ว',
        `admin_test_local_${Date.now()}`
      );
      if (vapidPublicKey) {
        void fetch('/api/auth/admin/admin-push-subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ mode: 'test' }),
        }).catch(() => {});
      }
      setPushFeedback(
        shown
          ? isEn
            ? 'Test alert sent to your device.'
            : 'ส่งแจ้งเตือนทดสอบไปยังอุปกรณ์ของคุณแล้ว'
          : isEn
            ? 'Please allow browser notifications first.'
            : 'กรุณาอนุญาตการแจ้งเตือนในเบราว์เซอร์ก่อนทดสอบ'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        void fetchAdminNotifications({ force: true, allowAlert: false });
      }
      return next;
    });
  };

  const recomputeCounts = (
    nextOverdue: AdminOverdue14Alert[],
    nextReserves: AdminSelfReserveAlert[]
  ): AdminNotificationCounts => {
    const unreadOverdue14 = nextOverdue.filter((x) => !x.read).length;
    const unreadSelfReserve = nextReserves.filter((x) => !x.read).length;
    const onShelfPending = nextReserves.filter((x) => x.is_on_shelf && !x.acknowledged).length;
    return {
      total: nextOverdue.length + nextReserves.length,
      unread: unreadOverdue14 + unreadSelfReserve,
      overdue14: nextOverdue.length,
      unreadOverdue14,
      selfReserve: nextReserves.length,
      unreadSelfReserve,
      onShelfPending,
      unreadChat: 0,
    };
  };

  const handleMarkItemRead = async (id: string, holdid?: number) => {
    if (!adminToken || markingId || clearing) return;
    setMarkingId(id);
    const shouldDismiss = Boolean(holdid && holdid > 0);
    try {
      const res = await fetch('/api/auth/admin/admin-notifications-read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          id,
          ...(holdid && holdid > 0 ? { holdid, dismiss: true } : {}),
        }),
      });
      if (res.ok) {
        if (shouldDismiss) {
          const nextReserves = selfReserveItems.filter(
            (x) => x.id !== id && (!holdid || x.holdid !== holdid)
          );
          setSelfReserveItems(nextReserves);
          setCounts(recomputeCounts(overdueItems, nextReserves));
        } else {
          const nextOverdue = overdueItems.map((x) => (x.id === id ? { ...x, read: true } : x));
          setOverdueItems(nextOverdue);
          setCounts(recomputeCounts(nextOverdue, selfReserveItems));
        }
      }
    } finally {
      setMarkingId(null);
    }
  };

  const handleDismissItem = async (id: string, holdid?: number) => {
    if (!adminToken || markingId || clearing) return;
    setMarkingId(id);
    try {
      const res = await fetch('/api/auth/admin/admin-notifications-clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          id,
          ...(holdid && holdid > 0 ? { holdid } : {}),
        }),
      });
      if (res.ok) {
        const nextOverdue = overdueItems.filter((x) => x.id !== id);
        const nextReserves = selfReserveItems.filter(
          (x) => x.id !== id && (!holdid || x.holdid !== holdid)
        );
        setOverdueItems(nextOverdue);
        setSelfReserveItems(nextReserves);
        setCounts(recomputeCounts(nextOverdue, nextReserves));
      }
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!adminToken || clearing) return;
    const allIds = [
      ...overdueItems.filter((x) => !x.read).map((x) => x.id),
      ...selfReserveItems.filter((x) => !x.read).map((x) => x.id),
    ];
    if (allIds.length === 0) return;
    setMarkingId('__all__');
    try {
      const res = await fetch('/api/auth/admin/admin-notifications-read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ ids: allIds }),
      });
      if (res.ok) {
        const nextOverdue = overdueItems.map((x) => ({ ...x, read: true }));
        const nextReserves = selfReserveItems.map((x) => ({ ...x, read: true }));
        setOverdueItems(nextOverdue);
        setSelfReserveItems(nextReserves);
        setCounts(recomputeCounts(nextOverdue, nextReserves));
      }
    } finally {
      setMarkingId(null);
    }
  };

  const handleClearNotifications = async () => {
    if (!adminToken || clearing) return;
    const targetOverdue = activeFilter === 'self_reserve' ? [] : overdueItems;
    const targetReserves = activeFilter === 'overdue_14plus' ? [] : selfReserveItems;
    const ids = [...targetOverdue.map((x) => x.id), ...targetReserves.map((x) => x.id)];
    const holdids = targetReserves
      .map((x) => Number(x.holdid || 0))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (ids.length === 0 && holdids.length === 0) return;

    setClearing(true);
    try {
      const res = await fetch('/api/auth/admin/admin-notifications-clear', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          scope: activeFilter,
          ids,
          holdids,
        }),
      });
      if (res.ok) {
        const nextOverdue = activeFilter === 'self_reserve' ? overdueItems : [];
        const nextReserves = activeFilter === 'overdue_14plus' ? selfReserveItems : [];
        setOverdueItems(nextOverdue);
        setSelfReserveItems(nextReserves);
        setCounts(recomputeCounts(nextOverdue, nextReserves));
      }
    } finally {
      setClearing(false);
    }
  };

  type CombinedAdminAlert =
    | (AdminChatAlert & { category: 'chat_message' })
    | AdminSelfReserveAlert
    | AdminOverdue14Alert;

  const visibleItems = useMemo<CombinedAdminAlert[]>(() => {
    if (activeFilter === 'self_reserve') return selfReserveItems;
    if (activeFilter === 'overdue_14plus') return overdueItems;
    const combined: CombinedAdminAlert[] = [
      ...selfReserveItems,
      ...overdueItems,
    ];
    return combined.sort((a, b) => {
      const aUnread = a.category === 'chat_message' ? true : !a.read;
      const bUnread = b.category === 'chat_message' ? true : !b.read;
      if (aUnread !== bUnread) return aUnread ? -1 : 1;
      if (a.category === 'self_reserve' && a.is_on_shelf && !a.acknowledged) return -1;
      if (b.category === 'self_reserve' && b.is_on_shelf && !b.acknowledged) return 1;
      const aTime = a.category === 'chat_message' ? a.lastMessageAt : a.created_at;
      const bTime = b.category === 'chat_message' ? b.lastMessageAt : b.created_at;
      return String(bTime || '').localeCompare(String(aTime || ''));
    });
  }, [activeFilter, overdueItems, selfReserveItems]);

  const badgeCount = counts.unread;

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={open}
        aria-label={
          isEn
            ? `Staff notifications (${badgeCount} unread)`
            : `แจ้งเตือนเจ้าหน้าที่ (${badgeCount} รายการใหม่)`
        }
        title={
          isEn
            ? 'Staff Notifications: Overdue 14+ days & Member Self-Reservations'
            : 'แจ้งเตือนเจ้าหน้าที่: ยืมเกินกำหนด 14 วัน และสมาชิกจองหนังสือด้วยตนเอง'
        }
        className={`relative inline-flex items-center justify-center w-8 h-8 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
          open ? 'bg-white/20 text-amber-200' : 'text-white/95 hover:bg-white/15 hover:text-white'
        }`}
      >
        <Bell className="w-4 h-4" />
        {badgeCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none tabular-nums shadow-sm ring-1 ring-white/80">
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[360px] sm:w-[440px] max-w-[calc(100vw-24px)] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden z-[60]">
          {/* Header */}
          <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {isEn ? 'Staff Alerts' : 'ศูนย์แจ้งเตือนเจ้าหน้าที่'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isEn
                  ? 'Overdue 14+ days & Member self-reservations'
                  : 'ยืมเกินกำหนด 14 วัน และสมาชิกจองหนังสือด้วยตนเอง'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void fetchAdminNotifications({ force: true, allowAlert: false })}
                disabled={loading || clearing}
                aria-label={isEn ? 'Refresh alerts' : 'รีเฟรชรายการแจ้งเตือน'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Web Push Notification Control Bar for Staff */}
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
                      {isEn ? 'Web Push Alerts (Outside Browser)' : 'เด้งแจ้งเตือนนอกเบราว์เซอร์ (Web Push)'}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {pushEnabled
                      ? isEn
                        ? 'Active — instant alerts outside the browser'
                        : 'เปิดใช้งานอยู่ — แจ้งเตือนเด้งนอกหน้าจอทันที'
                      : permission === 'denied'
                        ? isEn
                          ? 'Blocked in browser settings'
                          : 'ถูกบล็อกในการตั้งค่าเบราว์เซอร์'
                        : isEn
                          ? 'Enable to receive instant staff alerts on desktop & mobile'
                          : 'เปิดรับแจ้งเตือนรายการจองใหม่และค้างส่งบนอุปกรณ์ของคุณ'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pushEnabled && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleSendTestAdminPush()}
                      title={isEn ? 'Send test alert' : 'ทดสอบเด้งแจ้งเตือน'}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3 h-3" />
                      <span>{isEn ? 'Test' : 'ทดสอบ'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleToggleAdminPush()}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 ${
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

          {/* Filter Tabs */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className={`py-1.5 px-1.5 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'all'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? 'All' : 'ทั้งหมด'} ({counts.total})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('self_reserve')}
                className={`py-1.5 px-1.5 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'self_reserve'
                    ? 'bg-white dark:bg-slate-900 text-orange-700 dark:text-orange-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? 'Holds' : 'จองเอง'} ({counts.selfReserve})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('overdue_14plus')}
                className={`py-1.5 px-1.5 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'overdue_14plus'
                    ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? '14d+' : 'เกิน 14 วัน'} ({counts.overdue14})
              </button>
            </div>

            {visibleItems.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {badgeCount > 0
                    ? isEn
                      ? `${badgeCount} unread`
                      : `ยังไม่อ่าน ${badgeCount} รายการ`
                    : isEn
                      ? `${visibleItems.length} alert(s)`
                      : `แสดง ${visibleItems.length} รายการ`}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(counts.unreadOverdue14 + counts.unreadSelfReserve) > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      disabled={markingId === '__all__' || clearing}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Read all' : 'อ่านทั้งหมด'}</span>
                    </button>
                  )}
                  {(overdueItems.length > 0 || selfReserveItems.length > 0) && (
                    <button
                      type="button"
                      onClick={handleClearNotifications}
                      disabled={clearing || Boolean(markingId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {clearing
                          ? isEn
                            ? 'Clearing...'
                            : 'กำลังล้าง...'
                          : activeFilter === 'all'
                            ? isEn
                              ? 'Clear all'
                              : 'ล้างแจ้งเตือน'
                            : isEn
                              ? 'Clear tab'
                              : 'ล้างรายการในแท็บนี้'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Alerts List */}
          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading && visibleItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-400" />
                {isEn ? 'Loading alerts...' : 'กำลังตรวจสอบรายการแจ้งเตือน...'}
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="py-10 px-6 text-center space-y-1.5">
                <Bell className="w-7 h-7 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isEn ? 'No pending staff notifications' : 'ไม่มีรายการแจ้งเตือนค้างอยู่ในขณะนี้'}
                </p>
                <p className="text-[11px] text-slate-400">
                  {isEn
                    ? 'Member self-reservations and 14+ day overdue loans will appear here.'
                    : 'เมื่อมีสมาชิกจองหนังสือด้วยตนเอง หรือยืมเกินกำหนด 14 วัน ระบบจะแจ้งเตือนที่นี่ทันที'}
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                if (item.category === 'chat_message') {
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 space-y-2 bg-indigo-50/55 dark:bg-indigo-950/20 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                          <MessageSquare className="w-4 h-4 shrink-0" />
                          <span>
                            {isEn ? 'New Private Chat Message' : 'ข้อความแชตใหม่จากสมาชิก'}
                          </span>
                          {item.unreadCount > 0 && (
                            <span className="ml-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
                              · {item.unreadCount} {isEn ? 'new' : 'ใหม่'}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatThaiShortDate(item.lastMessageAt, isEn)}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-slate-100">
                            <User className="w-3 h-3 text-indigo-500" />
                            {item.memberName}
                          </span>
                          {item.memberBarcode && (
                            <span className="font-mono text-slate-500 tabular-nums">
                              ({item.memberBarcode})
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
                          {item.lastMessageText || (isEn ? 'Sent a new message' : 'ส่งข้อความถึงเจ้าหน้าที่')}
                        </p>
                      </div>

                      {onOpenAdminChat && (
                        <div className="flex items-center justify-end pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onOpenAdminChat(item.mbrid);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#4f5eff] hover:bg-[#3f4ee8] text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{isEn ? 'Reply in Chat →' : 'เปิดแชตตอบกลับ →'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

                if (item.category === 'self_reserve') {
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 space-y-2 transition-colors ${
                        !item.read
                          ? 'bg-orange-50/50 dark:bg-orange-950/15'
                          : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-orange-700 dark:text-orange-300">
                          <BookmarkCheck className="w-4 h-4 shrink-0" />
                          <span>
                            {isEn ? 'Member Self-Reservation' : 'สมาชิกจองหนังสือด้วยตนเอง'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatThaiShortDate(item.reserved_at || item.created_at, isEn)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDismissItem(item.id, item.holdid)}
                            disabled={markingId === item.id || clearing}
                            aria-label={isEn ? 'Dismiss alert' : 'ล้างแจ้งเตือนนี้'}
                            title={isEn ? 'Dismiss alert' : 'ล้างแจ้งเตือนนี้'}
                            className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer disabled:opacity-40"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {item.is_on_shelf && !item.acknowledged && (
                        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            {isEn
                              ? 'Book is currently ON SHELF — please pull and hold it for this member.'
                              : 'หนังสือสถานะอยู่บนชั้น — กรุณานำหนังสือออกจากชั้นมาเก็บไว้ให้สมาชิก'}
                          </span>
                        </div>
                      )}

                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                          {item.book_title}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                            <User className="w-3 h-3 text-slate-400" />
                            {item.member_name}
                          </span>
                          {item.member_barcode && (
                            <span className="font-mono text-slate-500 tabular-nums">
                              ({item.member_barcode})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>บาร์โค้ด: {item.book_barcode}</span>
                          <span aria-hidden="true">·</span>
                          <span>เลขเรียก: {item.call_number}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <MapPin className="w-3 h-3" />
                            {item.storage_location}
                          </span>
                        </div>
                        {item.expires_at && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 tabular-nums">
                            <Clock className="w-3 h-3" />
                            <span>
                              {isEn ? 'Hold until:' : 'กำหนดรับภายใน:'}{' '}
                              {formatThaiShortDate(item.expires_at, isEn)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2">
                          {!item.acknowledged ? (
                            <button
                              type="button"
                              disabled={markingId === item.id}
                              onClick={() => handleMarkItemRead(item.id, item.holdid)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-3 h-3" />
                              <span>
                                {item.is_on_shelf
                                  ? isEn
                                    ? 'Pulled & Held'
                                    : 'เก็บหนังสือไว้แล้ว'
                                  : isEn
                                    ? 'Acknowledge'
                                    : 'รับทราบ'}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="w-3.5 h-3.5" />
                              {isEn ? 'Acknowledged' : 'ดำเนินการเก็บไว้แล้ว'}
                            </span>
                          )}
                        </div>
                        {onOpenMemberCirculation && item.mbrid > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onOpenMemberCirculation(item.mbrid, item.member_barcode);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            <span>{isEn ? 'Member Desk' : 'ไปที่ข้อมูลสมาชิก'}</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                // Overdue 14+ days item
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 space-y-2 transition-colors ${
                      !item.read
                        ? 'bg-rose-50/50 dark:bg-rose-950/15'
                        : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-400">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span className="tabular-nums">
                          {isEn
                            ? `Overdue ${item.overdue_days} days`
                            : `ยืมเกินกำหนด ${item.overdue_days} วัน`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-rose-600/80 dark:text-rose-400/80 tabular-nums">
                          {isEn ? 'Due' : 'ครบกำหนด'} {formatThaiShortDate(item.due_date, isEn)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDismissItem(item.id)}
                          disabled={markingId === item.id || clearing}
                          aria-label={isEn ? 'Dismiss alert' : 'ล้างแจ้งเตือนนี้'}
                          title={isEn ? 'Dismiss alert' : 'ล้างแจ้งเตือนนี้'}
                          className="p-0.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer disabled:opacity-40"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1 text-xs">
                      <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {item.book_title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                          <User className="w-3 h-3 text-slate-400" />
                          {item.member_name}
                        </span>
                        {item.member_barcode && (
                          <span className="font-mono text-slate-500 tabular-nums">
                            ({item.member_barcode})
                          </span>
                        )}
                        {item.member_grade && (
                          <span className="text-slate-500">· {item.member_grade}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>บาร์โค้ด: {item.book_barcode}</span>
                        <span aria-hidden="true">·</span>
                        <span>เลขเรียก: {item.call_number}</span>
                        {item.member_phone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Phone className="w-3 h-3" />
                              {item.member_phone}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {!item.read ? (
                        <button
                          type="button"
                          disabled={markingId === item.id}
                          onClick={() => handleMarkItemRead(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3 h-3" />
                          <span>{isEn ? 'Mark Read' : 'รับทราบ'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {isEn ? 'Read' : 'รับทราบแล้ว'}
                        </span>
                      )}

                      {onOpenMemberCirculation && item.mbrid > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            onOpenMemberCirculation(item.mbrid, item.member_barcode);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <span>{isEn ? 'Follow Up / Return' : 'ติดตามทวงคืน'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {onOpenReservationsTab && (
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {counts.onShelfPending > 0
                  ? isEn
                    ? `${counts.onShelfPending} on-shelf hold(s) waiting to be pulled`
                    : `มีหนังสืออยู่บนชั้นรอเก็บไว้ ${counts.onShelfPending} รายการ`
                  : isEn
                    ? 'All on-shelf holds handled'
                    : 'ตรวจสอบครบถ้วน'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenReservationsTab();
                }}
                className="font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
              >
                {isEn ? 'Open Circulation →' : 'ไปหน้ายืม-คืน →'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Real-time Floating Staff Notification Toast */}
      {liveToast &&
        typeof document !== 'undefined' &&
        Boolean(document.body) &&
        createPortal(
          <div className="fixed top-4 right-4 z-[160] w-[350px] max-w-[calc(100vw-2rem)] animate-in fade-in slide-in-from-top-3 duration-200">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 flex items-start gap-3">
              <button
                type="button"
                onClick={() => {
                  const toast = liveToast;
                  setLiveToast(null);
                  if (toast.mbrid && onOpenMemberCirculation) {
                    onOpenMemberCirculation(toast.mbrid, toast.memberBarcode);
                  } else {
                    setOpen(true);
                  }
                }}
                className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                    liveToast.variant === 'reserve'
                      ? 'bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400'
                      : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {liveToast.variant === 'reserve' ? (
                    <BookmarkCheck className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-orange-600 dark:text-orange-400">
                    {isEn ? 'Real-Time Staff Alert' : 'แจ้งเตือนเจ้าหน้าที่แบบเรียลไทม์'}
                  </p>
                  <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1 mt-0.5">
                    {liveToast.title}
                  </p>
                  <p className="text-[11.5px] text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                    {liveToast.body}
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
          </div>,
          document.body
        )}
    </div>
  );
};

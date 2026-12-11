import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookmarkCheck,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Trash2,
  User,
  X,
} from 'lucide-react';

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

export const AdminNotificationBell: React.FC<AdminNotificationBellProps> = ({
  adminToken,
  uiLang,
  onOpenMemberCirculation,
  onOpenReservationsTab,
  onOpenAdminChat,
}) => {
  const isEn = uiLang === 'en';
  const [open, setOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'chat' | 'self_reserve' | 'overdue_14plus'>('all');
  const [loading, setLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [overdueItems, setOverdueItems] = useState<AdminOverdue14Alert[]>([]);
  const [selfReserveItems, setSelfReserveItems] = useState<AdminSelfReserveAlert[]>([]);
  const [chatItems, setChatItems] = useState<AdminChatAlert[]>([]);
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

  const containerRef = useRef<HTMLDivElement>(null);

  const fetchAdminNotifications = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    try {
      const res = await fetch('/api/auth/admin/admin-notifications', {
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success) {
        setOverdueItems(Array.isArray(json.overdueItems) ? json.overdueItems : []);
        setSelfReserveItems(Array.isArray(json.selfReserveItems) ? json.selfReserveItems : []);
        setChatItems(Array.isArray(json.chatItems) ? json.chatItems : []);
        if (json.counts) setCounts(json.counts);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  // Fetch once on mount + on explicit refresh or live chat event (zero aggressive polling to conserve Supabase Egress)
  useEffect(() => {
    fetchAdminNotifications();
    const onRefresh = () => {
      void fetchAdminNotifications();
    };
    window.addEventListener('iab_admin_notifications_refresh', onRefresh);
    window.addEventListener('iab_chat_updated', onRefresh);
    return () => {
      window.removeEventListener('iab_admin_notifications_refresh', onRefresh);
      window.removeEventListener('iab_chat_updated', onRefresh);
    };
  }, [fetchAdminNotifications]);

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

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        void fetchAdminNotifications();
      }
      return next;
    });
  };

  const recomputeCounts = (
    nextOverdue: AdminOverdue14Alert[],
    nextReserves: AdminSelfReserveAlert[],
    nextChats: AdminChatAlert[] = chatItems
  ): AdminNotificationCounts => {
    const unreadOverdue14 = nextOverdue.filter((x) => !x.read).length;
    const unreadSelfReserve = nextReserves.filter((x) => !x.read).length;
    const onShelfPending = nextReserves.filter((x) => x.is_on_shelf && !x.acknowledged).length;
    const unreadChat = nextChats.reduce((sum, x) => sum + Number(x.unreadCount || 0), 0);
    return {
      total: nextOverdue.length + nextReserves.length + nextChats.length,
      unread: unreadOverdue14 + unreadSelfReserve + unreadChat,
      overdue14: nextOverdue.length,
      unreadOverdue14,
      selfReserve: nextReserves.length,
      unreadSelfReserve,
      onShelfPending,
      unreadChat,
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
    if (!adminToken || clearing || activeFilter === 'chat') return;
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
        setCounts(recomputeCounts(nextOverdue, nextReserves, chatItems));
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
    const normalizedChats: Array<AdminChatAlert & { category: 'chat_message' }> = chatItems.map(
      (c) => ({ ...c, category: 'chat_message' as const })
    );
    if (activeFilter === 'chat') return normalizedChats;
    if (activeFilter === 'self_reserve') return selfReserveItems;
    if (activeFilter === 'overdue_14plus') return overdueItems;
    const combined: CombinedAdminAlert[] = [
      ...normalizedChats,
      ...selfReserveItems,
      ...overdueItems,
    ];
    return combined.sort((a, b) => {
      const aUnread = a.category === 'chat_message' ? true : !a.read;
      const bUnread = b.category === 'chat_message' ? true : !b.read;
      if (aUnread !== bUnread) return aUnread ? -1 : 1;
      if (a.category === 'chat_message' && b.category !== 'chat_message') return -1;
      if (b.category === 'chat_message' && a.category !== 'chat_message') return 1;
      if (a.category === 'self_reserve' && a.is_on_shelf && !a.acknowledged) return -1;
      if (b.category === 'self_reserve' && b.is_on_shelf && !b.acknowledged) return 1;
      const aTime = a.category === 'chat_message' ? a.lastMessageAt : a.created_at;
      const bTime = b.category === 'chat_message' ? b.lastMessageAt : b.created_at;
      return String(bTime || '').localeCompare(String(aTime || ''));
    });
  }, [activeFilter, chatItems, overdueItems, selfReserveItems]);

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
                onClick={() => void fetchAdminNotifications()}
                disabled={loading || clearing}
                aria-label={isEn ? 'Refresh alerts' : 'รีเฟรชรายการแจ้งเตือน'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] font-semibold">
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
                onClick={() => setActiveFilter('chat')}
                className={`py-1.5 px-1.5 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'chat'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? 'Chat' : 'แชต'} ({counts.unreadChat || 0})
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

            {visibleItems.length > 0 && activeFilter !== 'chat' && (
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
    </div>
  );
};

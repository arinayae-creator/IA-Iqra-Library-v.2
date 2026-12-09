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
  Phone,
  RefreshCw,
  User,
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

interface AdminNotificationCounts {
  total: number;
  unread: number;
  overdue14: number;
  unreadOverdue14: number;
  selfReserve: number;
  unreadSelfReserve: number;
  onShelfPending: number;
}

interface AdminNotificationBellProps {
  adminToken: string;
  uiLang: 'th' | 'en';
  onOpenMemberCirculation?: (mbrid: number, barcode?: string) => void;
  onOpenReservationsTab?: () => void;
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
}) => {
  const isEn = uiLang === 'en';
  const [open, setOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'self_reserve' | 'overdue_14plus'>('all');
  const [loading, setLoading] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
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
        if (json.counts) setCounts(json.counts);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  // Fetch once on mount + on explicit refresh event (zero aggressive polling to conserve Supabase Egress)
  useEffect(() => {
    fetchAdminNotifications();
    const onRefresh = () => {
      void fetchAdminNotifications();
    };
    window.addEventListener('iab_admin_notifications_refresh', onRefresh);
    return () => window.removeEventListener('iab_admin_notifications_refresh', onRefresh);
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

  const handleMarkItemRead = async (id: string, holdid?: number) => {
    if (!adminToken || markingId) return;
    setMarkingId(id);
    try {
      const res = await fetch('/api/auth/admin/admin-notifications-read', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ id, ...(holdid && holdid > 0 ? { holdid } : {}) }),
      });
      if (res.ok) {
        setOverdueItems((prev) => prev.map((x) => (x.id === id ? { ...x, read: true } : x)));
        setSelfReserveItems((prev) =>
          prev.map((x) =>
            x.id === id || (holdid && x.holdid === holdid)
              ? { ...x, read: true, acknowledged: holdid ? true : x.acknowledged }
              : x
          )
        );
        setCounts((prev) => {
          const nextUnread = Math.max(0, prev.unread - 1);
          return { ...prev, unread: nextUnread };
        });
      }
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!adminToken) return;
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
        setOverdueItems((prev) => prev.map((x) => ({ ...x, read: true })));
        setSelfReserveItems((prev) => prev.map((x) => ({ ...x, read: true })));
        setCounts((prev) => ({
          ...prev,
          unread: 0,
          unreadOverdue14: 0,
          unreadSelfReserve: 0,
        }));
      }
    } finally {
      setMarkingId(null);
    }
  };

  const visibleItems = useMemo(() => {
    if (activeFilter === 'self_reserve') return selfReserveItems;
    if (activeFilter === 'overdue_14plus') return overdueItems;
    const combined: Array<AdminSelfReserveAlert | AdminOverdue14Alert> = [
      ...selfReserveItems,
      ...overdueItems,
    ];
    return combined.sort((a, b) => {
      if (a.read !== b.read) return a.read ? 1 : -1;
      if (a.category === 'self_reserve' && a.is_on_shelf && !a.acknowledged) return -1;
      if (b.category === 'self_reserve' && b.is_on_shelf && !b.acknowledged) return 1;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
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
              {badgeCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingId === '__all__'}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition cursor-pointer disabled:opacity-50"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Read all' : 'อ่านทั้งหมด'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchAdminNotifications()}
                disabled={loading}
                aria-label={isEn ? 'Refresh alerts' : 'รีเฟรชรายการแจ้งเตือน'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className={`py-1.5 px-2 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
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
                className={`py-1.5 px-2 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'self_reserve'
                    ? 'bg-white dark:bg-slate-900 text-orange-700 dark:text-orange-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? 'Self-Hold' : 'จองเอง'} ({counts.selfReserve})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter('overdue_14plus')}
                className={`py-1.5 px-2 rounded-lg transition cursor-pointer tabular-nums whitespace-nowrap ${
                  activeFilter === 'overdue_14plus'
                    ? 'bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {isEn ? 'Overdue 14d+' : 'เกิน 14 วัน'} ({counts.overdue14})
              </button>
            </div>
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
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatThaiShortDate(item.reserved_at || item.created_at, isEn)}
                        </span>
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
                      <span className="text-[11px] text-rose-600/80 dark:text-rose-400/80 tabular-nums shrink-0">
                        {isEn ? 'Due' : 'ครบกำหนด'} {formatThaiShortDate(item.due_date, isEn)}
                      </span>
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

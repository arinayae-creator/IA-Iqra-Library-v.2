import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';

export type DailyAlertCategoryKey =
  | 'due_in_2'
  | 'due_in_1'
  | 'due_today'
  | 'overdue'
  | 'overdue_14'
  | 'overdue_21'
  | 'unpaid_fines'
  | 'reservations_ready'
  | 'lost_books';

export type DailyAlertChannel = 'line' | 'opac' | 'email' | 'mark_notified';

interface DailyAlertItemDetail {
  bookId?: string;
  barcode?: string;
  title: string;
  dueDate?: string;
  overdueDays?: number;
  amount?: number;
  date?: string;
  note?: string;
  statusLabel?: string;
}

interface DailyAlertMemberRow {
  mbrid: number;
  barcode_nmbr: string;
  full_name: string;
  department: string;
  item_count: number;
  fine_balance: number;
  max_overdue_days: number;
  email: string;
  has_email: boolean;
  line_user_id: string;
  line_display_name: string;
  has_line: boolean;
  notified_today: boolean;
  last_notified_at: string;
  last_notified_channels: string[];
  items: DailyAlertItemDetail[];
}

interface DailyAlertCategoryPayload {
  key: DailyAlertCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
  count: number;
  isDirectoryOnly?: boolean;
  rows: DailyAlertMemberRow[];
}

interface DailyAlertsSummaryData {
  success: boolean;
  referenceDateYmd: string;
  referenceDateThai: string;
  generatedAt: string;
  lineConfigured: boolean;
  emailConfigured: boolean;
  totalMembersWithAlerts: number;
  categories: DailyAlertCategoryPayload[];
}

interface DispatchBannerState {
  tone: 'success' | 'warning' | 'error';
  title: string;
  detail: string;
}

interface DailyAlertsWorkspaceProps {
  adminAuthToken?: string;
  onBackHome?: () => void;
}

const CHANNEL_LABEL_TH: Record<string, string> = {
  line: 'LINE OA',
  opac: 'กระดิ่ง OPAC / Web Push',
  email: 'อีเมล',
  manual: 'ทำเครื่องหมายแล้ว',
  mark_notified: 'ทำเครื่องหมายว่าแจ้งเตือนแล้ว',
};

function formatThaiTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

function formatThaiShortDate(ymd?: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(ymd || '-');
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const dy = parseInt(m[3], 10);
  const beYr = yr < 2400 ? yr + 543 : yr;
  return `${dy} ${months[Math.max(0, Math.min(11, mo - 1))]} ${beYr}`;
}

export const DailyAlertsWorkspace: React.FC<DailyAlertsWorkspaceProps> = ({
  adminAuthToken,
  onBackHome,
}) => {
  const [data, setData] = useState<DailyAlertsSummaryData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<DailyAlertCategoryKey>('overdue');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'notified'>('all');
  const [selectedIdsByCat, setSelectedIdsByCat] = useState<Record<string, number[]>>({});
  const [expandedMbrid, setExpandedMbrid] = useState<number | null>(null);
  const [dispatchingChannel, setDispatchingChannel] = useState<DailyAlertChannel | null>(null);
  const [dispatchBanner, setDispatchBanner] = useState<DispatchBannerState | null>(null);

  const fetchAlerts = useCallback(async (keepTab = true) => {
    setIsLoading(true);
    setLoadError('');
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (adminAuthToken) headers.Authorization = `Bearer ${adminAuthToken}`;
      const resp = await fetch('/api/notifications/daily-alerts', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        throw new Error(json?.error || `ไม่สามารถโหลดข้อมูลได้ (HTTP ${resp.status})`);
      }
      setData(json as DailyAlertsSummaryData);
      if (!keepTab && Array.isArray(json.categories)) {
        const firstNonEmpty = (json.categories as DailyAlertCategoryPayload[]).find((c) => c.count > 0);
        if (firstNonEmpty) {
          setActiveCategory(firstNonEmpty.key);
        }
      }
    } catch (err: any) {
      setLoadError(String(err?.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อโหลดรายการแจ้งเตือนรายวันได้'));
    } finally {
      setIsLoading(false);
    }
  }, [adminAuthToken]);

  useEffect(() => {
    void fetchAlerts(false);
  }, [fetchAlerts]);

  const categories = useMemo(() => data?.categories || [], [data]);
  const currentCategory = useMemo(
    () => categories.find((c) => c.key === activeCategory) || categories[0] || null,
    [categories, activeCategory]
  );

  const filteredRows = useMemo(() => {
    const rows = currentCategory?.rows || [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter === 'pending' && row.notified_today) return false;
      if (statusFilter === 'notified' && !row.notified_today) return false;
      if (!q) return true;
      return (
        row.full_name.toLowerCase().includes(q) ||
        row.barcode_nmbr.toLowerCase().includes(q) ||
        row.department.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.items.some((it) => it.title.toLowerCase().includes(q))
      );
    });
  }, [currentCategory, searchQuery, statusFilter]);

  const selectedIdSet = useMemo(() => {
    const arr = selectedIdsByCat[activeCategory] || [];
    return new Set<number>(arr);
  }, [selectedIdsByCat, activeCategory]);

  const allVisibleSelected = useMemo(() => {
    if (filteredRows.length === 0) return false;
    return filteredRows.every((r) => selectedIdSet.has(r.mbrid));
  }, [filteredRows, selectedIdSet]);

  const selectedRows = useMemo(() => {
    const rows = currentCategory?.rows || [];
    return rows.filter((r) => selectedIdSet.has(r.mbrid));
  }, [currentCategory, selectedIdSet]);

  const selectedLineEligibleCount = useMemo(
    () => selectedRows.filter((r) => r.has_line).length,
    [selectedRows]
  );
  const selectedEmailEligibleCount = useMemo(
    () => selectedRows.filter((r) => r.has_email).length,
    [selectedRows]
  );

  const toggleSelectRow = (mbrid: number) => {
    setSelectedIdsByCat((prev) => {
      const current = new Set<number>(prev[activeCategory] || []);
      if (current.has(mbrid)) current.delete(mbrid);
      else current.add(mbrid);
      return { ...prev, [activeCategory]: Array.from(current) };
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIdsByCat((prev) => {
      const current = new Set<number>(prev[activeCategory] || []);
      if (allVisibleSelected) {
        for (const r of filteredRows) current.delete(r.mbrid);
      } else {
        for (const r of filteredRows) current.add(r.mbrid);
      }
      return { ...prev, [activeCategory]: Array.from(current) };
    });
  };

  const clearCurrentSelection = () => {
    setSelectedIdsByCat((prev) => ({ ...prev, [activeCategory]: [] }));
  };

  const handleCategorySwitch = (key: DailyAlertCategoryKey) => {
    setActiveCategory(key);
    setExpandedMbrid(null);
    setDispatchBanner(null);
  };

  const handleBulkDispatch = async (channel: DailyAlertChannel) => {
    if (!currentCategory || selectedRows.length === 0 || dispatchingChannel) return;
    setDispatchingChannel(channel);
    setDispatchBanner(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (adminAuthToken) headers.Authorization = `Bearer ${adminAuthToken}`;
      const resp = await fetch('/api/notifications/daily-alerts/dispatch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          categoryKey: currentCategory.key,
          channel,
          mbrids: selectedRows.map((r) => r.mbrid),
        }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        setDispatchBanner({
          tone: 'error',
          title: `ส่งแจ้งเตือน (${CHANNEL_LABEL_TH[channel]}) ไม่สำเร็จ`,
          detail: json?.warning || json?.error || `เกิดข้อผิดพลาด (HTTP ${resp.status})`,
        });
        return;
      }

      const sentCount = Number(json.sentCount || 0);
      const skippedCount = Number(json.skippedNoContact || 0);
      const failedCount = Number(json.failedCount || 0);

      const parts: string[] = [];
      if (channel === 'mark_notified') {
        parts.push(`ทำเครื่องหมายแจ้งเตือนแล้ว ${sentCount} รายการ`);
      } else {
        parts.push(`ส่งสำเร็จ ${sentCount} รายการ`);
      }
      if (skippedCount > 0) {
        parts.push(
          channel === 'line'
            ? `ข้าม ${skippedCount} รายการ (ยังไม่ผูก LINE)`
            : `ข้าม ${skippedCount} รายการ (ไม่พบที่อยู่อีเมล)`
        );
      }
      if (failedCount > 0) {
        parts.push(`ส่งไม่สำเร็จ ${failedCount} รายการ`);
      }
      if (json.warning) {
        parts.push(String(json.warning));
      }

      setDispatchBanner({
        tone: sentCount > 0 && failedCount === 0 ? (skippedCount > 0 ? 'warning' : 'success') : 'warning',
        title: `ดำเนินการผ่าน ${CHANNEL_LABEL_TH[channel]} เสร็จสิ้น`,
        detail: parts.join(' · '),
      });

      clearCurrentSelection();
      await fetchAlerts(true);
    } catch (err: any) {
      setDispatchBanner({
        tone: 'error',
        title: 'เชื่อมต่อระบบส่งแจ้งเตือนไม่สำเร็จ',
        detail: String(err?.message || 'กรุณาลองใหม่อีกครั้ง'),
      });
    } finally {
      setDispatchingChannel(null);
    }
  };

  const getCategoryUrgencyStyle = (key: DailyAlertCategoryKey, count: number, isActive: boolean) => {
    if (isActive) {
      return {
        tab: 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 shadow-xs',
        badge: 'bg-white/20 dark:bg-slate-900/15 text-white dark:text-slate-900',
      };
    }
    if (count === 0) {
      return {
        tab: 'bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700',
        badge: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
      };
    }
    if (key === 'overdue_21' || key === 'overdue_14' || key === 'overdue') {
      return {
        tab: 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-700',
        badge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
      };
    }
    if (key === 'due_today' || key === 'unpaid_fines') {
      return {
        tab: 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-700',
        badge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
      };
    }
    if (key === 'reservations_ready') {
      return {
        tab: 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700',
        badge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
      };
    }
    return {
      tab: 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700',
      badge: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300',
    };
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-10">
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-5 sm:px-6 py-4 sm:py-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800/60 flex items-center justify-center shrink-0">
              <Bell className="w-4.5 h-4.5 text-teal-700 dark:text-teal-300" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                รายการแจ้งเตือนรายวัน
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                ตรวจสอบรายชื่อสมาชิกแยกตามกลุ่ม และเลือกส่งแจ้งเตือนผ่าน LINE OA, กระดิ่ง OPAC / Web Push หรืออีเมล
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Calendar className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>ข้อมูล ณ วันที่ {data?.referenceDateThai || 'กำลังโหลด...'}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchAlerts(true)}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>รีเฟรชข้อมูล</span>
          </button>
          {onBackHome && (
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <span>กลับหน้าหลัก</span>
            </button>
          )}
        </div>
      </div>

      {/* Error State */}
      {loadError && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => fetchAlerts(true)}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition cursor-pointer shrink-0"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {/* 9 Category Summary Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {categories.map((cat) => {
          const isActive = currentCategory?.key === cat.key;
          const style = getCategoryUrgencyStyle(cat.key, cat.count, isActive);
          return (
            <button
              key={cat.key}
              type="button"
              onClick={() => handleCategorySwitch(cat.key)}
              className={`group flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-left transition cursor-pointer ${style.tab}`}
            >
              <span className="text-xs sm:text-[13px] font-semibold leading-snug truncate">
                {cat.label}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-bold tabular-nums shrink-0 ${style.badge}`}
              >
                {cat.count.toLocaleString()}
              </span>
            </button>
          );
        })}

        {isLoading && categories.length === 0 &&
          Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse border border-slate-200/70 dark:border-slate-800"
            />
          ))}
      </div>

      {/* Main Table Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Card Header + Filters */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {currentCategory?.label || 'รายการแจ้งเตือน'}
                </h2>
                {currentCategory && (
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    ({currentCategory.count.toLocaleString()} คน)
                  </span>
                )}
              </div>
              {currentCategory?.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {currentCategory.description}
                </p>
              )}
            </div>

            {currentCategory && currentCategory.rows.length > 0 && (
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-500 cursor-pointer"
                />
                <span>เลือกทั้งหมด ({filteredRows.length})</span>
              </label>
            )}
          </div>

          {currentCategory?.isDirectoryOnly && (
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
              <Info className="w-4 h-4 text-slate-500 shrink-0" />
              <span>ส่วนนี้รวบรวมรายชื่อนักเรียนและสมาชิกที่เคยแจ้งหนังสือสูญหายไว้ทั้งหมดในระบบ (สามารถเลือกส่งแจ้งติดตามเพิ่มเติมได้ตามต้องการ)</span>
            </div>
          )}

          {/* Search & Status Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อสมาชิก, รหัสสมาชิก, ชั้น/แผนก หรือชื่อหนังสือ..."
                className="w-full pl-9 pr-8 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="ล้างคำค้นหา"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 self-start sm:self-auto">
              {(
                [
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'pending', label: 'ยังไม่ได้แจ้งเตือน' },
                  { id: 'notified', label: 'แจ้งเตือนแล้ว' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Dispatch Result Banner */}
          {dispatchBanner && (
            <div
              className={`px-4 py-2.5 rounded-xl border flex items-start justify-between gap-3 text-xs sm:text-sm ${
                dispatchBanner.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : dispatchBanner.tone === 'warning'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {dispatchBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold">{dispatchBanner.title}</div>
                  <div className="opacity-90 mt-0.5">{dispatchBanner.detail}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDispatchBanner(null)}
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="ปิดข้อความแจ้งผล"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Member Table */}
        <div className="overflow-x-auto">
          {isLoading && !data ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              กำลังประมวลผลรายการแจ้งเตือนรายวัน...
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="py-16 px-4 text-center space-y-2">
              <Users className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {currentCategory && currentCategory.count > 0
                  ? 'ไม่พบรายชื่อสมาชิกที่ตรงกับตัวกรอง'
                  : 'ไม่มีรายชื่อสมาชิกในกลุ่มนี้ ณ วันนี้'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {currentCategory && currentCategory.count > 0
                  ? 'ลองล้างคำค้นหาหรือเปลี่ยนตัวกรองสถานะการแจ้งเตือน'
                  : 'สามารถสลับแท็บด้านบนเพื่อตรวจสอบกลุ่มรายการแจ้งเตือนอื่นได้ทันที'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4 w-14 text-center">ลำดับ</th>
                  <th className="py-3 px-4 min-w-[220px]">ชื่อสมาชิก</th>
                  <th className="py-3 px-4 min-w-[150px]">ชั้น/แผนก</th>
                  <th className="py-3 px-4 text-center w-32">
                    {currentCategory?.key === 'unpaid_fines' ? 'ยอดค้าง / รายการ' : 'จำนวนเล่ม'}
                  </th>
                  <th className="py-3 px-4 min-w-[210px]">ช่องทางติดต่อ</th>
                  <th className="py-3 px-4 min-w-[165px]">สถานะการแจ้งเตือน</th>
                  <th className="py-3 px-4 text-center w-24">แจ้งเตือน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                {filteredRows.map((row, idx) => {
                  const isSelected = selectedIdSet.has(row.mbrid);
                  const isExpanded = expandedMbrid === row.mbrid;
                  return (
                    <React.Fragment key={`${activeCategory}-${row.mbrid}`}>
                      <tr
                        className={`transition ${
                          isSelected
                            ? 'bg-teal-50/50 dark:bg-teal-950/25'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4 text-center text-slate-500 dark:text-slate-400 tabular-nums font-medium">
                          {idx + 1}
                        </td>

                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setExpandedMbrid(isExpanded ? null : row.mbrid)}
                            className="flex items-start gap-2 text-left group cursor-pointer"
                          >
                            <span className="mt-0.5 text-slate-400 group-hover:text-teal-600 transition shrink-0">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </span>
                            <div>
                              <div className="font-semibold text-teal-800 dark:text-teal-300 group-hover:underline">
                                {row.full_name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                รหัสสมาชิก {row.barcode_nmbr}
                                {row.max_overdue_days > 0 && (
                                  <span className="ml-2 text-rose-600 dark:text-rose-400 font-semibold">
                                    · เกินกำหนดสูงสุด {row.max_overdue_days} วัน
                                    {row.fine_balance > 0 && (
                                      <>
                                        {' '}· ค่าปรับ{' '}
                                        {Number.isInteger(row.fine_balance)
                                          ? row.fine_balance.toLocaleString('th-TH')
                                          : row.fine_balance.toLocaleString('th-TH', {
                                              minimumFractionDigits: 2,
                                              maximumFractionDigits: 2,
                                            })}{' '}
                                        บาท
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </td>

                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {row.department || '-'}
                        </td>

                        <td className="py-3 px-4 text-center tabular-nums">
                          {currentCategory?.key === 'unpaid_fines' ? (
                            <div>
                              <div className="font-bold text-rose-700 dark:text-rose-300">
                                ฿{row.fine_balance.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.item_count} รายการ
                              </div>
                            </div>
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {row.item_count}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <div className="space-y-1 text-xs">
                            <div className="flex items-center gap-1.5">
                              <MessageSquare
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  row.has_line ? 'text-[#06C755]' : 'text-slate-400'
                                }`}
                              />
                              {row.has_line ? (
                                <span className="font-medium text-emerald-700 dark:text-emerald-300 truncate max-w-[180px]">
                                  ผูก LINE แล้ว{row.line_display_name ? ` (${row.line_display_name})` : ''}
                                </span>
                              ) : (
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                  ยังไม่ผูก LINE
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <Mail
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  row.has_email ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                                }`}
                              />
                              {row.has_email ? (
                                <span className="text-slate-600 dark:text-slate-300 truncate max-w-[185px]">
                                  {row.email}
                                </span>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">
                                  ไม่พบที่อยู่อีเมล
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          {row.notified_today ? (
                            <div className="space-y-1">
                              <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  แจ้งเตือนแล้ว
                                  {row.last_notified_at ? ` · ${formatThaiTime(row.last_notified_at)} น.` : ''}
                                </span>
                              </div>
                              {row.last_notified_channels.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {row.last_notified_channels.map((ch) => (
                                    <span
                                      key={ch}
                                      className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300"
                                    >
                                      {ch === 'line'
                                        ? 'LINE'
                                        : ch === 'opac'
                                        ? 'OPAC'
                                        : ch === 'email'
                                        ? 'อีเมล'
                                        : 'บันทึกแล้ว'}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                              ยังไม่ได้แจ้งเตือน
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(row.mbrid)}
                            aria-label={`เลือก ${row.full_name}`}
                            className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-500 cursor-pointer"
                          />
                        </td>
                      </tr>

                      {/* Expandable detail row showing book titles / due dates / fine items */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70 dark:bg-slate-800/40">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                              <span>รายละเอียดรายการ ({row.items.length})</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {row.items.map((item, itemIdx) => (
                                <div
                                  key={`${row.mbrid}-item-${itemIdx}`}
                                  className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 flex items-start justify-between gap-3 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                      {itemIdx + 1}. {item.title}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                                      {item.barcode && <span>ทะเบียน {item.barcode}</span>}
                                      {item.dueDate && (
                                        <span>กำหนดคืน {formatThaiShortDate(item.dueDate)}</span>
                                      )}
                                      {item.date && !item.dueDate && (
                                        <span>วันที่ {formatThaiShortDate(item.date)}</span>
                                      )}
                                      {item.statusLabel && (
                                        <span className="font-semibold text-teal-700 dark:text-teal-300">
                                          {item.statusLabel}
                                        </span>
                                      )}
                                    </div>
                                    {item.note && (
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                        {item.note}
                                      </div>
                                    )}
                                  </div>
                                  <div className="shrink-0 text-right tabular-nums flex flex-col items-end gap-0.5">
                                    {typeof item.overdueDays === 'number' && item.overdueDays > 0 && (
                                      <span className="font-bold text-rose-600 dark:text-rose-400">
                                        เกิน {item.overdueDays} วัน
                                      </span>
                                    )}
                                    {typeof item.amount === 'number' && item.amount > 0 && (
                                      <span className="font-bold text-amber-700 dark:text-amber-300">
                                        ค่าปรับ {Number.isInteger(item.amount) ? item.amount : item.amount.toFixed(2)} บาท
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Bulk Action Bar */}
        {currentCategory && currentCategory.rows.length > 0 && (
          <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                เลือกแล้ว {selectedRows.length.toLocaleString()} จาก {currentCategory.rows.length.toLocaleString()} รายการ
                {selectedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCurrentSelection}
                    className="ml-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    ล้างที่เลือก
                  </button>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {selectedRows.length > 0 ? (
                  <>
                    <span>ผูก LINE แล้ว {selectedLineEligibleCount} คน</span>
                    <span>·</span>
                    <span>มีอีเมล {selectedEmailEligibleCount} คน</span>
                    <span>·</span>
                    <span>รายที่ขาดช่องทางติดต่อจะถูกข้ามให้อัตโนมัติโดยไม่หยุดการส่ง</span>
                  </>
                ) : (
                  <span>ติ๊กเลือกสมาชิกในตารางหรือกด "เลือกทั้งหมด" เพื่อส่งแจ้งเตือนแบบกลุ่ม</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedRows.length === 0 || dispatchingChannel !== null}
                onClick={() => handleBulkDispatch('line')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#06C755] hover:bg-[#05b34c] text-white text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {dispatchingChannel === 'line'
                    ? 'กำลังส่ง LINE...'
                    : `ส่ง LINE OA${selectedRows.length > 0 ? ` (${selectedLineEligibleCount})` : ''}`}
                </span>
              </button>

              <button
                type="button"
                disabled={selectedRows.length === 0 || dispatchingChannel !== null}
                onClick={() => handleBulkDispatch('opac')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {dispatchingChannel === 'opac'
                    ? 'กำลังส่ง...'
                    : `ส่งกระดิ่ง OPAC / Web Push${selectedRows.length > 0 ? ` (${selectedRows.length})` : ''}`}
                </span>
              </button>

              <button
                type="button"
                disabled={selectedRows.length === 0 || dispatchingChannel !== null}
                onClick={() => handleBulkDispatch('email')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>
                  {dispatchingChannel === 'email'
                    ? 'กำลังส่งอีเมล...'
                    : `ส่งอีเมล${selectedRows.length > 0 ? ` (${selectedEmailEligibleCount})` : ''}`}
                </span>
              </button>

              <button
                type="button"
                disabled={selectedRows.length === 0 || dispatchingChannel !== null}
                onClick={() => handleBulkDispatch('mark_notified')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {dispatchingChannel === 'mark_notified'
                    ? 'กำลังบันทึก...'
                    : 'ทำเครื่องหมายว่าแจ้งเตือนแล้ว'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Subtle footer note about real-time LINE OA status */}
      {data && !data.lineConfigured && (
        <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400 px-1">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>
            ยังไม่ได้ตั้งค่า Channel Access Token ของ LINE OA Messaging API — สามารถตั้งค่าได้ที่เมนู ผู้ดูแลระบบ → การแจ้งเตือน LINE / Email
          </span>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  FilePlus2,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  type BillingNoticeBookItem,
  type BillingNoticeInvoice,
  type BillingPosState,
  getTodayIsoDate,
  nextRunningNumber,
} from '../../types/acquisitionFinance';
import { loadFinanceReportSettingsSync } from '../../types/financeReportSettings';
import { getPortalAdminAuthToken } from '../../types/systemAdminPortal';
import {
  printBillingNoticeA4,
  printBillingNoticesBatchA4,
} from './billingNoticePrint';

export interface OverdueCandidateBook {
  bookId?: string;
  barcode: string;
  title: string;
  author?: string;
  isbn?: string;
  publisher?: string;
  publicationYear?: string;
  price: number;
  dueDate: string;
  overdueDays: number;
  overdueFine: number;
  coverImage?: string;
}

export interface OverdueMemberRow {
  mbrid: number;
  barcode_nmbr: string;
  full_name: string;
  member_class: string;
  overdue_count: number;
  overdue_estimated: number;
  max_overdue_days: number;
  fine_balance: number;
  overdue_books: OverdueCandidateBook[];
  existingWarningNotice?: BillingNoticeInvoice;
}

interface Overdue14BatchNoticePanelProps {
  billing: BillingPosState;
  activeFiscalYear: string;
  currentOperator: string;
  onCreateNotice: (
    notice: BillingNoticeInvoice
  ) => Promise<BillingNoticeInvoice | boolean | null>;
  onOpenMemberProfile?: (mbrid: number) => void;
  onPreviewNotice?: (notice: BillingNoticeInvoice) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatThaiShortDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(String(iso).slice(0, 10));
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

export const Overdue14BatchNoticePanel: React.FC<Overdue14BatchNoticePanelProps> = ({
  billing,
  activeFiscalYear,
  currentOperator,
  onCreateNotice,
  onOpenMemberProfile,
  onPreviewNotice,
  onNotify,
}) => {
  const [rawCandidates, setRawCandidates] = useState<OverdueMemberRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [minDaysThreshold, setMinDaysThreshold] = useState<number>(14);
  const [classFilter, setClassFilter] = useState<string>('all');
  const [noticeStatusFilter, setNoticeStatusFilter] = useState<'all' | 'pending' | 'issued'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Selection & Batch Processing
  const [selectedMbrids, setSelectedMbrids] = useState<Set<number>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    label: string;
    done: number;
    total: number;
    created: number;
    reused: number;
    failed: number;
  } | null>(null);
  const cancelBatchRef = useRef(false);

  const financeSettings = useMemo(() => loadFinanceReportSettingsSync(), []);

  const fetchOverdueCandidates = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;

      const resp = await fetch('/api/fines/member-billing-candidates', {
        credentials: 'include',
        headers,
      });
      if (!resp.ok) {
        throw new Error(
          resp.status === 401
            ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่'
            : `ไม่สามารถโหลดรายชื่อผู้ค้างส่งได้ (HTTP ${resp.status})`
        );
      }
      const data = await resp.json();
      const list = Array.isArray(data?.candidates) ? data.candidates : [];

      const normalized: OverdueMemberRow[] = list
        .filter((c: any) => Number(c?.overdue_count || 0) > 0)
        .map((c: any) => {
          const books: OverdueCandidateBook[] = Array.isArray(c.overdue_books)
            ? c.overdue_books.map((bk: any) => ({
                bookId: bk.bookId ? String(bk.bookId) : undefined,
                barcode: String(bk.barcode || '-'),
                title: String(bk.title || '-'),
                author: String(bk.author || ''),
                isbn: String(bk.isbn || '-'),
                publisher: String(bk.publisher || '-'),
                publicationYear: String(bk.publicationYear || '-'),
                price: Number(bk.price || 0) || 0,
                dueDate: String(bk.dueDate || ''),
                overdueDays: Number(bk.overdueDays || 0) || 0,
                overdueFine: Number(bk.overdueFine || 0) || 0,
                coverImage: bk.coverImage ? String(bk.coverImage) : undefined,
              }))
            : [];
          const computedMax = books.reduce(
            (mx, bk) => Math.max(mx, Number(bk.overdueDays || 0)),
            0
          );
          const maxDays = Number(c.max_overdue_days || 0) || computedMax;

          return {
            mbrid: Number(c.mbrid || 0),
            barcode_nmbr: String(c.barcode_nmbr || c.mbrid || '-'),
            full_name: String(c.full_name || '-'),
            member_class: String(c.member_class || '-').trim() || '-',
            overdue_count: Number(c.overdue_count || books.length || 0),
            overdue_estimated: Number(c.overdue_estimated || 0),
            max_overdue_days: maxDays,
            fine_balance: Number(c.fine_balance || 0),
            overdue_books: books,
          };
        });

      setRawCandidates(normalized);
    } catch (err: any) {
      setLoadError(err?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูลผู้ค้างส่งหนังสือ');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverdueCandidates();
    const handleUpdated = () => {
      fetchOverdueCandidates();
    };
    window.addEventListener('iab-member-account-updated', handleUpdated);
    return () => {
      window.removeEventListener('iab-member-account-updated', handleUpdated);
    };
  }, [fetchOverdueCandidates]);

  // Match existing active overdue_14_warning notices by mbrid or memberBarcode
  const warningNoticeByMbrid = useMemo(() => {
    const map = new Map<number, BillingNoticeInvoice>();
    const sorted = [...(billing.notices || [])].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    for (const n of sorted) {
      if (n.reasonType !== 'overdue_14_warning' && !n.isWarningOnly) continue;
      if (n.status === 'voided' || n.status === 'paid') continue;
      if (n.memberMbrid && !map.has(Number(n.memberMbrid))) {
        map.set(Number(n.memberMbrid), n);
      }
    }
    return map;
  }, [billing.notices]);

  const warningNoticeByBarcode = useMemo(() => {
    const map = new Map<string, BillingNoticeInvoice>();
    const sorted = [...(billing.notices || [])].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
    for (const n of sorted) {
      if (n.reasonType !== 'overdue_14_warning' && !n.isWarningOnly) continue;
      if (n.status === 'voided' || n.status === 'paid') continue;
      const code = String(n.memberBarcode || '').trim().toLowerCase();
      if (code && code !== '-' && !map.has(code)) {
        map.set(code, n);
      }
    }
    return map;
  }, [billing.notices]);

  // All rows matching current day threshold (default >= 14 days)
  const thresholdRows = useMemo(() => {
    return rawCandidates
      .filter((r) => {
        if (minDaysThreshold <= 1) return r.overdue_count > 0;
        return r.max_overdue_days >= minDaysThreshold;
      })
      .map((r) => {
        const existing =
          warningNoticeByMbrid.get(r.mbrid) ||
          warningNoticeByBarcode.get(r.barcode_nmbr.trim().toLowerCase());
        return { ...r, existingWarningNotice: existing };
      })
      .sort((a, b) => {
        const clsCmp = a.member_class.localeCompare(b.member_class, 'th', { numeric: true });
        if (clsCmp !== 0) return clsCmp;
        if (b.max_overdue_days !== a.max_overdue_days) {
          return b.max_overdue_days - a.max_overdue_days;
        }
        return a.full_name.localeCompare(b.full_name, 'th');
      });
  }, [rawCandidates, minDaysThreshold, warningNoticeByMbrid, warningNoticeByBarcode]);

  // Class/Room options for dropdown
  const classOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of thresholdRows) {
      counts.set(row.member_class, (counts.get(row.member_class) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'th', { numeric: true })
    );
  }, [thresholdRows]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    return thresholdRows.filter((row) => {
      if (classFilter !== 'all' && row.member_class !== classFilter) return false;
      if (noticeStatusFilter === 'pending' && row.existingWarningNotice) return false;
      if (noticeStatusFilter === 'issued' && !row.existingWarningNotice) return false;
      if (!normalizedQuery) return true;
      if (row.full_name.toLowerCase().includes(normalizedQuery)) return true;
      if (row.barcode_nmbr.toLowerCase().includes(normalizedQuery)) return true;
      if (row.member_class.toLowerCase().includes(normalizedQuery)) return true;
      return row.overdue_books.some(
        (bk) =>
          bk.title.toLowerCase().includes(normalizedQuery) ||
          bk.barcode.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [thresholdRows, classFilter, noticeStatusFilter, normalizedQuery]);

  // Summary metrics
  const summaryStats = useMemo(() => {
    const totalMembers = thresholdRows.length;
    const totalBooks = thresholdRows.reduce((s, r) => s + r.overdue_count, 0);
    const pendingCount = thresholdRows.filter((r) => !r.existingWarningNotice).length;
    const issuedCount = totalMembers - pendingCount;
    const classCount = new Set(thresholdRows.map((r) => r.member_class)).size;
    return { totalMembers, totalBooks, pendingCount, issuedCount, classCount };
  }, [thresholdRows]);

  const selectedRows = useMemo(
    () => thresholdRows.filter((r) => selectedMbrids.has(r.mbrid)),
    [thresholdRows, selectedMbrids]
  );
  const selectedPendingCount = useMemo(
    () => selectedRows.filter((r) => !r.existingWarningNotice).length,
    [selectedRows]
  );

  // Build an official overdue_14_warning BillingNoticeInvoice for a borrower
  const buildNoticeForBorrower = (
    row: OverdueMemberRow,
    existingNoticeNos: string[],
    seqIndex: number
  ): BillingNoticeInvoice => {
    const today = getTodayIsoDate();
    const dueDays = Number(financeSettings.defaultDueDays || 14);
    const processingFee = Number(financeSettings.defaultProcessingFee ?? 50);
    const prefix = financeSettings.lostNoticePrefix || 'LIB';
    const noticeNo = nextRunningNumber(prefix, existingNoticeNos, activeFiscalYear);

    // Filter books to overdue books (preferring >= minDaysThreshold if available, else all overdue books)
    const booksSource =
      row.overdue_books.filter((b) => b.overdueDays >= minDaysThreshold).length > 0
        ? row.overdue_books.filter((b) => b.overdueDays >= minDaysThreshold)
        : row.overdue_books;

    const books: BillingNoticeBookItem[] = booksSource.map((bk) => ({
      barcode: bk.barcode || '-',
      title: bk.title || 'ทรัพยากรสารสนเทศห้องสมุด',
      author: bk.author || '',
      isbn: bk.isbn || '-',
      publisher: bk.publisher || '-',
      publicationYear: bk.publicationYear || '-',
      price: Number(bk.price || 0),
      dueDate: bk.dueDate || undefined,
      overdueDays: Number(bk.overdueDays || 0),
      overdueFine: Number(bk.overdueFine || 0),
      coverImage: bk.coverImage,
    }));

    const bookReplacementAmount = Number(
      books.reduce((s, b) => s + Number(b.price || 0), 0).toFixed(2)
    );
    const overdueFineAmount = Number(
      books.reduce((s, b) => s + Number(b.overdueFine || 0), 0).toFixed(2)
    );
    const overdueDays =
      books.length > 0
        ? Math.max(...books.map((b) => Number(b.overdueDays || 0)))
        : row.max_overdue_days;
    const totalAmount = Number(
      (bookReplacementAmount + overdueFineAmount + processingFee).toFixed(2)
    );

    return {
      id: `ntc_warn14_${Date.now()}_${seqIndex}_${row.mbrid}`,
      noticeNo,
      memberBarcode: row.barcode_nmbr || '-',
      memberName: row.full_name,
      memberClass: row.member_class !== '-' ? row.member_class : undefined,
      memberMbrid: row.mbrid,
      reasonType: 'overdue_14_warning',
      isWarningOnly: true,
      accountCategory: 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด',
      bookTitle: books.map((b) => b.title).join(', ') || undefined,
      books: books.length > 0 ? books : undefined,
      overdueDays,
      overdueFineAmount,
      bookReplacementAmount,
      processingFee,
      librarianName: currentOperator || 'บรรณารักษ์ห้องสมุด',
      description: `แจ้งส่งคืนหนังสือเกินกำหนด 14 วัน ${Math.max(1, books.length)} เล่ม (เกินกำหนด ${overdueDays} วัน)`,
      originalAmount: totalAmount > 0 ? totalAmount : processingFee,
      waivedAmount: 0,
      netAmount: totalAmount > 0 ? totalAmount : processingFee,
      status: 'unpaid',
      createdAt: today,
      dueDate: addDaysIso(today, dueDays),
    };
  };

  // Batch runner: issue missing notices and optionally open continuous A4 print dialog
  const executeBatchIssueAndPrint = async (shouldPrintAfter: boolean) => {
    if (selectedRows.length === 0) return;

    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      label: shouldPrintAfter
        ? 'กำลังออกใบแจ้งเตือนและเตรียมเอกสาร A4 ต่อเนื่อง'
        : 'กำลังออกใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน',
      done: 0,
      total: selectedRows.length,
      created: 0,
      reused: 0,
      failed: 0,
    });

    const usedNoticeNos = (billing.notices || []).map((n) => n.noticeNo);
    const noticesForPrint: BillingNoticeInvoice[] = [];
    let done = 0;
    let created = 0;
    let reused = 0;
    let failed = 0;

    for (let i = 0; i < selectedRows.length; i++) {
      if (cancelBatchRef.current) break;
      const row = selectedRows[i];

      if (row.existingWarningNotice) {
        noticesForPrint.push(row.existingWarningNotice);
        reused++;
      } else {
        try {
          const draft = buildNoticeForBorrower(row, usedNoticeNos, i);
          usedNoticeNos.push(draft.noticeNo);
          const result = await onCreateNotice(draft);
          if (result === false || result === null) {
            failed++;
          } else {
            const saved = typeof result === 'object' ? result : draft;
            noticesForPrint.push(saved);
            created++;
          }
        } catch {
          failed++;
        }
      }

      done++;
      setBatchProgress((prev) =>
        prev ? { ...prev, done, created, reused, failed } : null
      );
    }

    setBatchProgress(null);

    if (created > 0 || reused > 0) {
      const summaryMsg = shouldPrintAfter
        ? `เตรียมใบแจ้งเตือนครบ ${noticesForPrint.length} ฉบับ (ออกใหม่ ${created} · ใช้ใบเดิม ${reused}${failed > 0 ? ` · ไม่สำเร็จ ${failed}` : ''}) กำลังเปิดหน้าพิมพ์ A4 ต่อเนื่อง`
        : `ออกใบแจ้งเตือนค้างส่งเกิน 14 วันสำเร็จ ${created} ฉบับ${reused > 0 ? ` (ข้ามที่มีใบเดิมแล้ว ${reused} คน)` : ''}${failed > 0 ? ` · ไม่สำเร็จ ${failed}` : ''}`;
      onNotify(summaryMsg, failed > 0 && created === 0 && reused === 0 ? 'error' : 'success');
    } else if (failed > 0) {
      onNotify(`ไม่สามารถออกใบแจ้งเตือนได้ (${failed} รายการ)`, 'error');
    }

    if (shouldPrintAfter && noticesForPrint.length > 0) {
      printBillingNoticesBatchA4(noticesForPrint);
    }
  };

  const handlePrintSelectedOnly = () => {
    if (selectedRows.length === 0) return;
    const usedNoticeNos = (billing.notices || []).map((n) => n.noticeNo);
    const list: BillingNoticeInvoice[] = selectedRows.map((row, idx) => {
      if (row.existingWarningNotice) return row.existingWarningNotice;
      const draft = buildNoticeForBorrower(row, usedNoticeNos, idx);
      usedNoticeNos.push(draft.noticeNo);
      return draft;
    });
    printBillingNoticesBatchA4(list);
    onNotify(`เปิดหน้าพิมพ์ A4 ต่อเนื่อง ${list.length} ฉบับเรียบร้อยแล้ว`);
  };

  const handleSingleIssueAndPrint = async (row: OverdueMemberRow) => {
    if (row.existingWarningNotice) {
      printBillingNoticeA4(row.existingWarningNotice);
      return;
    }
    const usedNoticeNos = (billing.notices || []).map((n) => n.noticeNo);
    const draft = buildNoticeForBorrower(row, usedNoticeNos, 0);
    const res = await onCreateNotice(draft);
    if (res === false || res === null) return;
    const saved = typeof res === 'object' ? res : draft;
    printBillingNoticeA4(saved);
    onNotify(`ออกใบแจ้งเตือน ${saved.noticeNo} และเปิดพิมพ์ A4 แล้ว`);
  };

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedMbrids.has(r.mbrid));

  return (
    <div className="space-y-4">
      {/* ===================================================================
          4-METRIC SUMMARY STRIP
         =================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>สมาชิกค้างส่งตามเกณฑ์</span>
            <Users className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.totalMembers.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">คน</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            กระจายใน {summaryStats.classCount.toLocaleString()} ชั้น/ห้องเรียน
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>หนังสือค้างส่งรวม</span>
            <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {summaryStats.totalBooks.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">เล่ม</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เกณฑ์คัดกรอง {minDaysThreshold <= 1 ? 'ค้างส่งทุกวัน' : `เกินกำหนด ${minDaysThreshold} วันขึ้นไป`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNoticeStatusFilter('pending')}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ยังไม่ออกใบแจ้งเตือน</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {summaryStats.pendingCount.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">คน</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            คลิกเพื่อกรองเฉพาะกลุ่มรอออกใบ
          </div>
        </button>

        <button
          type="button"
          onClick={() => setNoticeStatusFilter('issued')}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ออกใบแจ้งเตือนแล้ว</span>
            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {summaryStats.issuedCount.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">คน</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            สามารถเลือกพิมพ์ A4 ซ้ำได้ทันที
          </div>
        </button>
      </div>

      {/* ===================================================================
          BATCH PROGRESS BANNER
         =================================================================== */}
      {batchProgress?.active && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-950 dark:text-indigo-100">
                <span className="truncate">{batchProgress.label}</span>
                <span className="font-mono tabular-nums shrink-0">
                  {batchProgress.done} / {batchProgress.total} (ออกใหม่ {batchProgress.created}
                  {batchProgress.reused > 0 ? ` · ใบเดิม ${batchProgress.reused}` : ''}
                  {batchProgress.failed > 0 ? ` · ผิดพลาด ${batchProgress.failed}` : ''})
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-200"
                  style={{
                    width: `${
                      batchProgress.total > 0
                        ? Math.min(100, Math.round((batchProgress.done / batchProgress.total) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              cancelBatchRef.current = true;
            }}
            className="px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            หยุดการทำงาน
          </button>
        </div>
      )}

      {/* ===================================================================
          MAIN FILTER & TABLE PANEL
         =================================================================== */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Top Filter Controls */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Threshold segmented selector */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
              {[
                { days: 14, label: 'เกิน 14 วัน+' },
                { days: 30, label: 'เกิน 30 วัน+' },
                { days: 1, label: 'ค้างส่งทั้งหมด' },
              ].map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => {
                    setMinDaysThreshold(opt.days);
                    setClassFilter('all');
                    setSelectedMbrids(new Set());
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                    minDaysThreshold === opt.days
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Class / Room filter */}
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="กรองตามชั้นหรือห้องเรียน"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="all">ทุกชั้น / ห้องเรียน ({thresholdRows.length} คน)</option>
              {classOptions.map(([cls, count]) => (
                <option key={cls} value={cls}>
                  {cls} ({count} คน)
                </option>
              ))}
            </select>

            {/* Notice Status Filter */}
            <select
              value={noticeStatusFilter}
              onChange={(e) =>
                setNoticeStatusFilter(e.target.value as 'all' | 'pending' | 'issued')
              }
              aria-label="กรองตามสถานะใบแจ้งเตือน"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="all">ทุกสถานะใบแจ้งเตือน</option>
              <option value="pending">ยังไม่ออกใบแจ้งเตือน ({summaryStats.pendingCount})</option>
              <option value="issued">ออกใบแจ้งเตือนแล้ว ({summaryStats.issuedCount})</option>
            </select>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อสมาชิก, รหัส, ห้อง, ชื่อหนังสือ..."
                className="w-full pl-8 pr-8 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={isLoading || Boolean(batchProgress?.active)}
              onClick={fetchOverdueCandidates}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>รีเฟรช</span>
            </button>
          </div>
        </div>

        {/* Batch Action Bar */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={() => {
                if (allFilteredSelected) {
                  setSelectedMbrids((prev) => {
                    const next = new Set(prev);
                    filteredRows.forEach((r) => next.delete(r.mbrid));
                    return next;
                  });
                } else {
                  setSelectedMbrids((prev) => {
                    const next = new Set(prev);
                    filteredRows.forEach((r) => next.add(r.mbrid));
                    return next;
                  });
                }
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              {allFilteredSelected
                ? `ยกเลิกเลือกกลุ่มที่แสดง (${filteredRows.length})`
                : `เลือกทั้งหมดที่แสดง (${filteredRows.length} คน)`}
            </button>

            <button
              type="button"
              disabled={filteredRows.filter((r) => !r.existingWarningNotice).length === 0}
              onClick={() => {
                const pendingIds = filteredRows
                  .filter((r) => !r.existingWarningNotice)
                  .map((r) => r.mbrid);
                setSelectedMbrids(new Set(pendingIds));
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              เลือกเฉพาะที่ยังไม่ออกใบ ({filteredRows.filter((r) => !r.existingWarningNotice).length})
            </button>

            {selectedMbrids.size > 0 && (
              <span className="text-xs text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                เลือกแล้ว {selectedMbrids.size} คน
              </span>
            )}
          </div>

          {selectedRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(batchProgress?.active)}
                onClick={() => executeBatchIssueAndPrint(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>ออกใบแจ้งเตือน + พิมพ์ A4 ต่อเนื่อง ({selectedRows.length} คน)</span>
              </button>

              {selectedPendingCount > 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress?.active)}
                  onClick={() => executeBatchIssueAndPrint(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>ออกใบแจ้งเตือนอย่างเดียว ({selectedPendingCount})</span>
                </button>
              )}

              {selectedPendingCount === 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress?.active)}
                  onClick={handlePrintSelectedOnly}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์ A4 ซ้ำทั้งหมด ({selectedRows.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedMbrids(new Set())}
                className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 px-1.5 cursor-pointer"
              >
                ล้างที่เลือก
              </button>
            </div>
          )}
        </div>

        {/* Table Body / States */}
        {isLoading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse"
              />
            ))}
          </div>
        ) : loadError ? (
          <div className="py-12 px-4 text-center space-y-2">
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {loadError}
            </div>
            <button
              type="button"
              onClick={fetchOverdueCandidates}
              className="mt-2 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              ลองโหลดใหม่
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-16 px-4 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              ไม่พบสมาชิกที่ค้างส่งหนังสือตามเงื่อนไขนี้
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {minDaysThreshold >= 14
                ? `ขณะนี้ไม่มีสมาชิกค้างส่งหนังสือเกิน ${minDaysThreshold} วันในกลุ่มที่เลือก`
                : 'ไม่มีรายการหนังสือค้างส่งเกินกำหนดในขณะนี้'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-2 w-8">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedMbrids((prev) => {
                            const next = new Set(prev);
                            filteredRows.forEach((r) => next.add(r.mbrid));
                            return next;
                          });
                        } else {
                          setSelectedMbrids((prev) => {
                            const next = new Set(prev);
                            filteredRows.forEach((r) => next.delete(r.mbrid));
                            return next;
                          });
                        }
                      }}
                      aria-label="เลือกทั้งหมด"
                      className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">สมาชิก · ชั้น/ห้องเรียน</th>
                  <th className="py-2.5 px-3 font-medium">รายการหนังสือค้างส่ง</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">ค้างสูงสุด</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">ค่าปรับประมาณการ</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">สถานะใบแจ้งเตือน</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredRows.map((row) => {
                  const isSelected = selectedMbrids.has(row.mbrid);
                  const existing = row.existingWarningNotice;

                  return (
                    <tr
                      key={row.mbrid}
                      className={`align-top transition ${
                        isSelected
                          ? 'bg-indigo-50/40 dark:bg-indigo-950/25'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            setSelectedMbrids((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(row.mbrid);
                              else next.delete(row.mbrid);
                              return next;
                            });
                          }}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="py-3 px-3 min-w-[190px]">
                        <button
                          type="button"
                          onClick={() => onOpenMemberProfile?.(row.mbrid)}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left cursor-pointer"
                        >
                          {row.full_name}
                        </button>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {row.member_class}
                          </span>
                          <span className="mx-1.5 opacity-50">·</span>
                          <span className="font-mono tabular-nums">{row.barcode_nmbr}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 min-w-[260px] max-w-[400px]">
                        <div className="space-y-1">
                          {row.overdue_books.length > 0 ? (
                            row.overdue_books.map((bk, idx) => (
                              <div key={`${bk.barcode}_${idx}`} className="leading-snug">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {idx + 1}. {bk.title}
                                </span>
                                <span className="ml-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  ({bk.barcode} · กำหนดคืน {formatThaiShortDate(bk.dueDate)} · เกิน{' '}
                                  <span
                                    className={
                                      bk.overdueDays >= 14
                                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                        : ''
                                    }
                                  >
                                    {bk.overdueDays} วัน
                                  </span>
                                  )
                                </span>
                              </div>
                            ))
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              ค้างส่ง {row.overdue_count} เล่ม
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <span
                          className={`font-bold ${
                            row.max_overdue_days >= 30
                              ? 'text-rose-600 dark:text-rose-400'
                              : row.max_overdue_days >= 14
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {row.max_overdue_days} วัน
                        </span>
                        <div className="text-[11px] text-slate-400">
                          {row.overdue_count} เล่ม
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        ฿{row.overdue_estimated.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {existing ? (
                          <div>
                            <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              ออกใบแจ้งเตือนแล้ว
                            </div>
                            <button
                              type="button"
                              onClick={() => onPreviewNotice?.(existing)}
                              className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              {existing.noticeNo}
                            </button>
                          </div>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            ยังไม่ออกใบแจ้งเตือน
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={Boolean(batchProgress?.active)}
                          onClick={() => handleSingleIssueAndPrint(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{existing ? 'พิมพ์ A4' : 'ออกใบ + พิมพ์ A4'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

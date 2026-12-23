import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import {
  getClientResourceTypesList,
  getClientStorageLocationsList,
} from '../../api/generate-marc21';
import { getPortalAdminAuthToken } from '../types/systemAdminPortal';
import { type BiblioStatusItem } from '../utils/systemAdminSqlGenerator';
import {
  type CatalogHealthReport,
  type CategoryChangedField,
  type CategoryIssueItem,
  type DuplicateGroup,
  type MissingCoverItem,
  analyzeCatalogHealth,
  buildCatalogHealthCsv,
  buildMasterMetadataSyncPatch,
  cleanTextValue,
  isBookCheckedOutProtected,
  isValidCoverImageUrl,
} from '../utils/catalogHealthAnalyzer';

type HealthTab = 'duplicates' | 'covers' | 'categories';
type DuplicateFilter = 'all' | 'barcode_collision' | 'metadata_conflict' | 'duplicate_no_barcode';
type CoverFilter = 'all' | 'placeholder' | 'sibling' | 'with_isbn' | 'no_isbn';
type CategoryFilter = 'all' | 'high' | 'medium';

interface BatchProgressState {
  active: boolean;
  label: string;
  done: number;
  total: number;
  succeeded: number;
  failed: number;
}

interface DeleteConfirmState {
  title: string;
  description: string;
  booksToDelete: any[];
}

interface CatalogHealthCenterProps {
  books: any[];
  biblioStatuses?: BiblioStatusItem[];
  onEditBook: (updatedBook: any) => void | Promise<void>;
  onBulkDeleteBooks: (bookIds: string[]) => void | Promise<void>;
  onBookUpdatedDirectly?: (updatedBook: any) => void;
  onOpenEditBook: (book: any) => void;
  onNotice?: (message: string) => void;
}

const PAGE_SIZE = 25;

const CoverThumb: React.FC<{ url?: string; title?: string; size?: 'sm' | 'md' }> = ({
  url,
  title,
  size = 'sm',
}) => {
  const [errored, setErrored] = useState(false);
  const valid = isValidCoverImageUrl(url) && !errored;
  const dims = size === 'md' ? 'w-11 h-14' : 'w-9 h-12';

  if (valid) {
    return (
      <img
        src={String(url).trim()}
        alt={title || 'ปกหนังสือ'}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className={`${dims} rounded object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dims} rounded border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 flex items-center justify-center text-slate-400 dark:text-slate-500 shrink-0`}
      aria-label="ไม่มีภาพหน้าปก"
    >
      <BookOpen className="w-4 h-4" />
    </div>
  );
};

export const CatalogHealthCenter: React.FC<CatalogHealthCenterProps> = ({
  books,
  biblioStatuses,
  onEditBook,
  onBulkDeleteBooks,
  onBookUpdatedDirectly,
  onOpenEditBook,
  onNotice,
}) => {
  const [activeTab, setActiveTab] = useState<HealthTab>('duplicates');
  const [scanTick, setScanTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  // Per-tab filters & pagination
  const [dupFilter, setDupFilter] = useState<DuplicateFilter>('all');
  const [coverFilter, setCoverFilter] = useState<CoverFilter>('all');
  const [coverCategoryFilter, setCoverCategoryFilter] = useState<string>('all');
  const [catFilter, setCatFilter] = useState<CategoryFilter>('all');
  const [catFieldFilter, setCatFieldFilter] = useState<'all' | CategoryChangedField>('all');
  const [page, setPage] = useState(1);

  // Selections
  const [selectedDupGroupIds, setSelectedDupGroupIds] = useState<Set<string>>(new Set());
  const [customMasterByGroup, setCustomMasterByGroup] = useState<Record<string, string>>({});
  const [selectedCoverIds, setSelectedCoverIds] = useState<Set<string>>(new Set());
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<Set<string>>(new Set());

  // Inline row overrides & quick states
  const [categoryOverrides, setCategoryOverrides] = useState<
    Record<string, { ddc?: string; storage_location?: string; resource_type?: string }>
  >({});
  const [manualCoverTargetId, setManualCoverTargetId] = useState<string | null>(null);
  const [manualCoverUrlInput, setManualCoverUrlInput] = useState('');
  const [busyRowIds, setBusyRowIds] = useState<Set<string>>(new Set());
  const [coverSearchFeedback, setCoverSearchFeedback] = useState<Record<string, string>>({});

  // Batch runner & confirmation modal
  const [batchProgress, setBatchProgress] = useState<BatchProgressState | null>(null);
  const cancelBatchRef = useRef(false);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [isDeletingConfirmed, setIsDeletingConfirmed] = useState(false);

  const storageLocationOptions = useMemo(
    () => getClientStorageLocationsList().map((l) => l.description).filter(Boolean),
    [scanTick]
  );
  const resourceTypeOptions = useMemo(
    () => getClientResourceTypesList().map((r) => r.description).filter(Boolean),
    [scanTick]
  );

  // Run pure analyzer over live catalog books
  const report: CatalogHealthReport = useMemo(() => {
    void scanTick;
    return analyzeCatalogHealth(books, biblioStatuses);
  }, [books, biblioStatuses, scanTick]);

  const notify = (msg: string) => {
    if (onNotice) onNotice(msg);
  };

  const switchTab = (next: HealthTab) => {
    setActiveTab(next);
    setPage(1);
    setSearchQuery('');
  };

  const setRowBusy = (id: string, busy: boolean) => {
    setBusyRowIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  // =========================================================================
  // FILTERED LISTS
  // =========================================================================
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredDupGroups = useMemo(() => {
    return report.duplicateGroups.filter((g) => {
      if (dupFilter !== 'all' && g.type !== dupFilter) return false;
      if (!normalizedQuery) return true;
      if (g.matchLabel.toLowerCase().includes(normalizedQuery)) return true;
      if (g.reason.toLowerCase().includes(normalizedQuery)) return true;
      return g.books.some(
        (b) =>
          cleanTextValue(b.title).toLowerCase().includes(normalizedQuery) ||
          cleanTextValue(b.author).toLowerCase().includes(normalizedQuery) ||
          cleanTextValue(b.isbn).toLowerCase().includes(normalizedQuery) ||
          cleanTextValue(b.accession_no || b.barcode).toLowerCase().includes(normalizedQuery)
      );
    });
  }, [report.duplicateGroups, dupFilter, normalizedQuery]);

  const coverCategoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of report.missingCoverItems) {
      counts.set(item.categoryLabel, (counts.get(item.categoryLabel) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [report.missingCoverItems]);

  const filteredMissingCovers = useMemo(() => {
    return report.missingCoverItems.filter((item) => {
      if (coverFilter === 'placeholder' && item.reason !== 'placeholder_url') return false;
      if (coverFilter === 'sibling' && !item.siblingCoverUrl) return false;
      if (coverFilter === 'with_isbn' && !item.hasIsbn) return false;
      if (coverFilter === 'no_isbn' && item.hasIsbn) return false;
      if (coverCategoryFilter !== 'all' && item.categoryLabel !== coverCategoryFilter) return false;
      if (!normalizedQuery) return true;
      const b = item.book;
      return (
        cleanTextValue(b.title).toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.author).toLowerCase().includes(normalizedQuery) ||
        item.normalizedIsbn.toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.accession_no || b.barcode).toLowerCase().includes(normalizedQuery)
      );
    });
  }, [report.missingCoverItems, coverFilter, coverCategoryFilter, normalizedQuery]);

  const filteredCategoryIssues = useMemo(() => {
    return report.categoryIssues.filter((item) => {
      if (catFilter !== 'all' && item.confidence !== catFilter) return false;
      if (catFieldFilter !== 'all' && !item.changedFields.includes(catFieldFilter)) return false;
      if (!normalizedQuery) return true;
      const b = item.book;
      return (
        cleanTextValue(b.title).toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.author).toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.ddc).toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.call_number).toLowerCase().includes(normalizedQuery) ||
        cleanTextValue(b.accession_no || b.barcode).toLowerCase().includes(normalizedQuery) ||
        item.suggestedStorageLocation.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [report.categoryIssues, catFilter, catFieldFilter, normalizedQuery]);

  // Active pagination slices
  const activeListLength =
    activeTab === 'duplicates'
      ? filteredDupGroups.length
      : activeTab === 'covers'
        ? filteredMissingCovers.length
        : filteredCategoryIssues.length;

  const totalPages = Math.max(1, Math.ceil(activeListLength / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;

  const pagedDupGroups = filteredDupGroups.slice(pageStart, pageStart + PAGE_SIZE);
  const pagedMissingCovers = filteredMissingCovers.slice(pageStart, pageStart + PAGE_SIZE);
  const pagedCategoryIssues = filteredCategoryIssues.slice(pageStart, pageStart + PAGE_SIZE);

  // =========================================================================
  // ACTIONS: EXPORT CSV & RESCAN
  // =========================================================================
  const handleExportCsv = () => {
    const csv = buildCatalogHealthCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalog-health-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('ส่งออกรายงานตรวจสุขภาพฐานข้อมูลหนังสือ (CSV) เรียบร้อยแล้ว');
  };

  // =========================================================================
  // ACTIONS: DUPLICATES (SYNC & SAFE DELETE)
  // =========================================================================
  const resolveMasterForGroup = (group: DuplicateGroup) => {
    const customId = customMasterByGroup[group.id];
    const found = customId ? group.books.find((b) => String(b.id) === customId) : null;
    return found || group.books.find((b) => String(b.id) === group.masterBookId) || group.books[0];
  };

  const getSafeDeletableBooksForGroup = (group: DuplicateGroup) => {
    const master = resolveMasterForGroup(group);
    const masterId = String(master?.id || '');
    return group.books.filter((b) => {
      const id = String(b.id);
      if (id === masterId) return false;
      if (isBookCheckedOutProtected(b.status, biblioStatuses)) return false;
      if (group.type === 'barcode_collision') return true;
      if (group.type === 'duplicate_no_barcode') {
        return !cleanTextValue(b.accession_no || b.barcode);
      }
      return false;
    });
  };

  const syncSingleDuplicateGroup = async (group: DuplicateGroup): Promise<{ ok: number; fail: number }> => {
    const master = resolveMasterForGroup(group);
    if (!master) return { ok: 0, fail: 0 };
    let ok = 0;
    let fail = 0;
    for (const copy of group.books) {
      if (String(copy.id) === String(master.id)) continue;
      const patched = buildMasterMetadataSyncPatch(master, copy);
      try {
        await onEditBook(patched);
        ok++;
      } catch {
        fail++;
      }
    }
    return { ok, fail };
  };

  const handleSyncGroupClick = async (group: DuplicateGroup) => {
    setRowBusy(group.id, true);
    try {
      const { ok, fail } = await syncSingleDuplicateGroup(group);
      if (fail === 0) {
        notify(`ซิงค์ข้อมูลบรรณานุกรมจากต้นฉบับสำเร็จ ${ok} เล่ม`);
      } else {
        notify(`ซิงค์สำเร็จ ${ok} เล่ม (ไม่สำเร็จ ${fail} เล่ม)`);
      }
    } finally {
      setRowBusy(group.id, false);
    }
  };

  const handleBatchSyncDuplicateGroups = async () => {
    const targets = report.duplicateGroups.filter(
      (g) => selectedDupGroupIds.has(g.id) && g.canSyncMetadata
    );
    if (targets.length === 0) return;

    const totalCopies = targets.reduce((sum, g) => sum + Math.max(0, g.books.length - 1), 0);
    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      label: 'กำลังซิงค์ข้อมูลบรรณานุกรมจากเล่มต้นฉบับ',
      done: 0,
      total: totalCopies,
      succeeded: 0,
      failed: 0,
    });

    let done = 0;
    let succeeded = 0;
    let failed = 0;

    for (const group of targets) {
      if (cancelBatchRef.current) break;
      const master = resolveMasterForGroup(group);
      for (const copy of group.books) {
        if (cancelBatchRef.current) break;
        if (String(copy.id) === String(master.id)) continue;
        try {
          const patched = buildMasterMetadataSyncPatch(master, copy);
          await onEditBook(patched);
          succeeded++;
        } catch {
          failed++;
        }
        done++;
        setBatchProgress((prev) => (prev ? { ...prev, done, succeeded, failed } : null));
      }
    }

    setBatchProgress(null);
    setSelectedDupGroupIds(new Set());
    notify(
      cancelBatchRef.current
        ? `หยุดการทำงานแล้ว — ซิงค์สำเร็จ ${succeeded} เล่ม`
        : `ซิงค์ข้อมูลจากต้นฉบับเสร็จสิ้น (สำเร็จ ${succeeded} เล่ม${failed > 0 ? `, ไม่สำเร็จ ${failed} เล่ม` : ''})`
    );
  };

  const requestDeleteSafeDuplicates = (groups: DuplicateGroup[]) => {
    const map = new Map<string, any>();
    for (const g of groups) {
      for (const b of getSafeDeletableBooksForGroup(g)) {
        map.set(String(b.id), b);
      }
    }
    const list = Array.from(map.values());
    if (list.length === 0) {
      notify('ไม่พบรายการซ้ำที่ปลอดภัยสำหรับลบ (รายการที่ถูกยืมหรือมีบาร์โค้ดแยกเล่มจะถูกล็อกไว้)');
      return;
    }
    setDeleteConfirm({
      title: `ยืนยันการลบรายการซ้ำ ${list.length} เล่ม`,
      description:
        'ระบบจะเก็บเล่มต้นฉบับของแต่ละกลุ่มไว้ และล็อกไม่ให้ลบหนังสือที่กำลังถูกยืมออกโดยอัตโนมัติ',
      booksToDelete: list,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm || deleteConfirm.booksToDelete.length === 0) return;
    setIsDeletingConfirmed(true);
    try {
      const ids = deleteConfirm.booksToDelete
        .filter((b) => !isBookCheckedOutProtected(b.status, biblioStatuses))
        .map((b) => String(b.id));
      if (ids.length > 0) {
        await onBulkDeleteBooks(ids);
        notify(`ลบรายการหนังสือซ้ำเรียบร้อยแล้ว ${ids.length} เล่ม`);
      }
      setSelectedDupGroupIds(new Set());
      setDeleteConfirm(null);
    } catch (err: any) {
      notify(`ลบรายการไม่สำเร็จ: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setIsDeletingConfirmed(false);
    }
  };

  // =========================================================================
  // ACTIONS: MISSING COVERS (SIBLING COPY, AUTO-SEARCH, MANUAL URL)
  // =========================================================================
  const applyCoverToBook = async (
    book: any,
    coverUrl: string,
    coverSource: string
  ): Promise<boolean> => {
    const cleanUrl = coverUrl.trim();
    if (!isValidCoverImageUrl(cleanUrl)) return false;
    const updated = {
      ...book,
      cover_image: cleanUrl,
      illustration: cleanUrl,
      cover_source: coverSource,
    };
    await onEditBook(updated);
    if (onBookUpdatedDirectly) onBookUpdatedDirectly(updated);
    return true;
  };

  const searchSingleBookCover = async (item: MissingCoverItem): Promise<boolean> => {
    const authToken = getPortalAdminAuthToken();
    const res = await fetch('/api/search-cover', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        bookId: item.bookId,
        title: cleanTextValue(item.book.title),
        author: cleanTextValue(item.book.author),
        publisher: cleanTextValue(item.book.publisher),
        isbn: item.normalizedIsbn,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success && isValidCoverImageUrl(data.cover_image)) {
      const updated = {
        ...item.book,
        cover_image: data.cover_image,
        illustration: data.cover_image,
        cover_source: data.source || 'internet_search',
      };
      if (onBookUpdatedDirectly) {
        onBookUpdatedDirectly(updated);
      } else {
        await onEditBook(updated);
      }
      setCoverSearchFeedback((prev) => ({ ...prev, [item.bookId]: 'พบปกแล้ว' }));
      return true;
    }
    setCoverSearchFeedback((prev) => ({
      ...prev,
      [item.bookId]: data?.message || 'ไม่พบปกที่ตรงกัน',
    }));
    return false;
  };

  const handleSingleSiblingCopy = async (item: MissingCoverItem) => {
    if (!item.siblingCoverUrl) return;
    setRowBusy(item.bookId, true);
    try {
      await applyCoverToBook(item.book, item.siblingCoverUrl, 'sibling_copy');
      notify(`คัดลอกภาพปกให้ "${cleanTextValue(item.book.title)}" เรียบร้อยแล้ว`);
    } catch (err: any) {
      notify(`บันทึกภาพปกไม่สำเร็จ: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setRowBusy(item.bookId, false);
    }
  };

  const handleSingleCoverAutoSearch = async (item: MissingCoverItem) => {
    setRowBusy(item.bookId, true);
    try {
      const ok = await searchSingleBookCover(item);
      if (ok) {
        notify(`ค้นพบและบันทึกภาพปกให้ "${cleanTextValue(item.book.title)}" แล้ว`);
      } else {
        notify(`ไม่พบภาพปกออนไลน์สำหรับ "${cleanTextValue(item.book.title)}"`);
      }
    } catch {
      notify('ไม่สามารถเชื่อมต่อบริการค้นหาภาพปกได้ในขณะนี้');
    } finally {
      setRowBusy(item.bookId, false);
    }
  };

  const handleSaveManualCover = async (item: MissingCoverItem) => {
    const trimmed = manualCoverUrlInput.trim();
    if (!isValidCoverImageUrl(trimmed)) {
      notify('กรุณาระบุลิงก์รูปภาพที่ขึ้นต้นด้วย https:// หรือ http://');
      return;
    }
    setRowBusy(item.bookId, true);
    try {
      await applyCoverToBook(item.book, trimmed, 'manual_url');
      setManualCoverTargetId(null);
      setManualCoverUrlInput('');
      notify(`บันทึกภาพหน้าปกให้ "${cleanTextValue(item.book.title)}" เรียบร้อยแล้ว`);
    } catch (err: any) {
      notify(`บันทึกภาพปกไม่สำเร็จ: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setRowBusy(item.bookId, false);
    }
  };

  const handleBatchCopySiblingCovers = async () => {
    const targets = report.missingCoverItems.filter(
      (item) => selectedCoverIds.has(item.bookId) && Boolean(item.siblingCoverUrl)
    );
    if (targets.length === 0) return;

    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      label: 'กำลังคัดลอกภาพปกจากเล่มซ้ำในระบบ',
      done: 0,
      total: targets.length,
      succeeded: 0,
      failed: 0,
    });

    let done = 0;
    let succeeded = 0;
    let failed = 0;

    for (const item of targets) {
      if (cancelBatchRef.current) break;
      try {
        if (item.siblingCoverUrl) {
          await applyCoverToBook(item.book, item.siblingCoverUrl, 'sibling_copy');
          succeeded++;
        }
      } catch {
        failed++;
      }
      done++;
      setBatchProgress((prev) => (prev ? { ...prev, done, succeeded, failed } : null));
    }

    setBatchProgress(null);
    setSelectedCoverIds(new Set());
    notify(`คัดลอกภาพปกจากเล่มซ้ำเสร็จสิ้น (สำเร็จ ${succeeded} เล่ม${failed > 0 ? `, ไม่สำเร็จ ${failed} เล่ม` : ''})`);
  };

  const handleBatchAutoSearchCovers = async () => {
    const targets = report.missingCoverItems.filter((item) => selectedCoverIds.has(item.bookId));
    if (targets.length === 0) return;

    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      label: 'กำลังค้นหาภาพหน้าปกอัตโนมัติ',
      done: 0,
      total: targets.length,
      succeeded: 0,
      failed: 0,
    });

    let done = 0;
    let succeeded = 0;
    let failed = 0;
    const queue = [...targets];

    const worker = async () => {
      while (queue.length > 0 && !cancelBatchRef.current) {
        const item = queue.shift();
        if (!item) break;
        try {
          // If sibling cover exists, copy immediately without wasting an API call
          if (item.siblingCoverUrl) {
            await applyCoverToBook(item.book, item.siblingCoverUrl, 'sibling_copy');
            succeeded++;
          } else {
            const found = await searchSingleBookCover(item);
            if (found) succeeded++;
            else failed++;
          }
        } catch {
          failed++;
        }
        done++;
        setBatchProgress((prev) => (prev ? { ...prev, done, succeeded, failed } : null));
      }
    };

    await Promise.all([worker(), worker()]);
    setBatchProgress(null);
    setSelectedCoverIds(new Set());
    notify(
      cancelBatchRef.current
        ? `หยุดการค้นหาปกแล้ว — บันทึกปกสำเร็จ ${succeeded} เล่ม`
        : `ค้นหาภาพปกเสร็จสิ้น — พบและบันทึก ${succeeded} เล่ม (ไม่พบ ${failed} เล่ม)`
    );
  };

  // =========================================================================
  // ACTIONS: CATEGORY / DDC / RESOURCE TYPE FIXES
  // =========================================================================
  const getEffectiveCategoryFix = (item: CategoryIssueItem) => {
    const ov = categoryOverrides[item.bookId] || {};
    const ddc = ov.ddc !== undefined ? ov.ddc : item.suggestedDdc;
    const storage_location =
      ov.storage_location !== undefined ? ov.storage_location : item.suggestedStorageLocation;
    const resource_type =
      ov.resource_type !== undefined ? ov.resource_type : item.suggestedResourceType;
    return {
      ddc,
      storage_location,
      category: storage_location,
      resource_type,
    };
  };

  const applySingleCategoryFix = async (item: CategoryIssueItem) => {
    const fix = getEffectiveCategoryFix(item);
    const updated = {
      ...item.book,
      ...(fix.ddc ? { ddc: fix.ddc } : {}),
      ...(fix.storage_location
        ? { storage_location: fix.storage_location, category: fix.storage_location }
        : {}),
      ...(fix.resource_type ? { resource_type: fix.resource_type } : {}),
    };
    await onEditBook(updated);
  };

  const handleSaveSingleCategoryRow = async (item: CategoryIssueItem) => {
    setRowBusy(item.bookId, true);
    try {
      await applySingleCategoryFix(item);
      notify(`ปรับปรุงหมวดหมู่และเลขหมู่ของ "${cleanTextValue(item.book.title)}" แล้ว`);
    } catch (err: any) {
      notify(`บันทึกการแก้ไขไม่สำเร็จ: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setRowBusy(item.bookId, false);
    }
  };

  const handleBatchSaveCategoryFixes = async () => {
    const targets = report.categoryIssues.filter((item) => selectedCategoryIds.has(item.bookId));
    if (targets.length === 0) return;

    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      label: 'กำลังบันทึกการปรับปรุงหมวดหมู่และเลขหมู่ DDC',
      done: 0,
      total: targets.length,
      succeeded: 0,
      failed: 0,
    });

    let done = 0;
    let succeeded = 0;
    let failed = 0;
    const queue = [...targets];

    const worker = async () => {
      while (queue.length > 0 && !cancelBatchRef.current) {
        const item = queue.shift();
        if (!item) break;
        try {
          await applySingleCategoryFix(item);
          succeeded++;
        } catch {
          failed++;
        }
        done++;
        setBatchProgress((prev) => (prev ? { ...prev, done, succeeded, failed } : null));
      }
    };

    await Promise.all([worker(), worker(), worker()]);
    setBatchProgress(null);
    setSelectedCategoryIds(new Set());
    notify(
      cancelBatchRef.current
        ? `หยุดการบันทึกแล้ว — บันทึกสำเร็จ ${succeeded} เล่ม`
        : `บันทึกการแก้ไขหมวดหมู่เสร็จสิ้น (สำเร็จ ${succeeded} เล่ม${failed > 0 ? `, ไม่สำเร็จ ${failed} เล่ม` : ''})`
    );
  };

  // Selection counters for sticky batch bars
  const selectedDupGroups = useMemo(
    () => report.duplicateGroups.filter((g) => selectedDupGroupIds.has(g.id)),
    [report.duplicateGroups, selectedDupGroupIds]
  );
  const selectedDupSyncableCount = selectedDupGroups.filter((g) => g.canSyncMetadata).length;
  const selectedDupDeletableCount = useMemo(() => {
    const ids = new Set<string>();
    for (const g of selectedDupGroups) {
      for (const b of getSafeDeletableBooksForGroup(g)) ids.add(String(b.id));
    }
    return ids.size;
  }, [selectedDupGroups, customMasterByGroup]);

  const selectedCoverWithSiblingCount = useMemo(
    () =>
      report.missingCoverItems.filter(
        (m) => selectedCoverIds.has(m.bookId) && Boolean(m.siblingCoverUrl)
      ).length,
    [report.missingCoverItems, selectedCoverIds]
  );

  const healthyRatioPct =
    report.summary.totalBooks > 0
      ? Math.round((report.summary.healthyBookCount / report.summary.totalBooks) * 100)
      : 100;

  return (
    <div className="space-y-5">
      {/* ===================================================================
          TOP WORKSPACE BAR
         =================================================================== */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>จัดการหนังสือ</span>
            <span>/</span>
            <span className="text-slate-700 dark:text-slate-200 font-medium">
              ศูนย์ตรวจสุขภาพฐานข้อมูลหนังสือ
            </span>
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            ศูนย์ตรวจสุขภาพฐานข้อมูลหนังสือ
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            ตรวจสอบและแก้ไขข้อมูลหนังสือซ้ำ ภาพหน้าปกหาย และความถูกต้องของหมวดหมู่ / เลขหมู่ DDC พร้อมยืนยันก่อนบันทึกเป็นกลุ่ม
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={Boolean(batchProgress?.active)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ส่งออกรายงาน CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScanTick((t) => t + 1);
              notify('สแกนตรวจสอบฐานข้อมูลหนังสือทั้งหมดใหม่เรียบร้อยแล้ว');
            }}
            disabled={Boolean(batchProgress?.active)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>สแกนข้อมูลใหม่</span>
          </button>
        </div>
      </div>

      {/* ===================================================================
          4-METRIC SUMMARY STRIP (SINGLE ELEVATION, TABULAR NUMS)
         =================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>คลังหนังสือที่ตรวจสอบ</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.summary.totalBooks.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">เล่ม</span>
          </div>
          <div className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
            สมบูรณ์แล้ว {report.summary.healthyBookCount.toLocaleString()} เล่ม ({healthyRatioPct}%)
          </div>
        </div>

        <button
          type="button"
          onClick={() => switchTab('duplicates')}
          className={`p-4 text-left transition cursor-pointer flex flex-col justify-between ${
            activeTab === 'duplicates'
              ? 'bg-slate-50 dark:bg-slate-800/70'
              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ข้อมูลหนังสือซ้ำ</span>
            <Layers
              className={`w-4 h-4 shrink-0 ${
                report.summary.barcodeCollisionGroupCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.summary.duplicateGroupCount.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">กลุ่ม</span>
          </div>
          <div className="mt-1.5 text-xs tabular-nums">
            {report.summary.barcodeCollisionGroupCount > 0 ? (
              <span className="text-rose-600 dark:text-rose-400 font-medium">
                บาร์โค้ดชนกัน {report.summary.barcodeCollisionGroupCount.toLocaleString()} กลุ่ม
              </span>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                เกี่ยวข้อง {report.summary.duplicateInvolvedBookCount.toLocaleString()} เล่ม
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchTab('covers')}
          className={`p-4 text-left transition cursor-pointer flex flex-col justify-between ${
            activeTab === 'covers'
              ? 'bg-slate-50 dark:bg-slate-800/70'
              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ปกหนังสือหาย / ลิงก์ปลอม</span>
            <ImageIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.summary.missingCoverCount.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">เล่ม</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {report.summary.missingCoverPlaceholderCount > 0
              ? `พบลิงก์ปกปลอม ${report.summary.missingCoverPlaceholderCount.toLocaleString()} เล่ม`
              : report.summary.missingCoverWithSiblingCount > 0
                ? `คัดลอกปกจากเล่มซ้ำได้ ${report.summary.missingCoverWithSiblingCount.toLocaleString()} เล่ม`
                : `มี ISBN พร้อมค้น ${report.summary.missingCoverWithIsbnCount.toLocaleString()} เล่ม`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchTab('categories')}
          className={`p-4 text-left transition cursor-pointer flex flex-col justify-between ${
            activeTab === 'categories'
              ? 'bg-slate-50 dark:bg-slate-800/70'
              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>หมวดหมู่และเลขหมู่ DDC</span>
            <Tags className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.summary.categoryIssueCount.toLocaleString()}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">เล่ม</span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            แนะนำแก้ไขอัตโนมัติ {report.summary.highConfidenceCategoryIssueCount.toLocaleString()} เล่ม
          </div>
        </button>
      </div>

      {/* ===================================================================
          LIVE BATCH PROGRESS BAR
         =================================================================== */}
      {batchProgress?.active && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-950 dark:text-indigo-100">
                <span className="truncate">{batchProgress.label}</span>
                <span className="font-mono tabular-nums shrink-0">
                  {batchProgress.done} / {batchProgress.total} (สำเร็จ {batchProgress.succeeded}
                  {batchProgress.failed > 0 ? ` · ไม่พบ/ผิดพลาด ${batchProgress.failed}` : ''})
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-indigo-200/80 dark:bg-indigo-900/70 overflow-hidden">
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
            className="px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            หยุดการทำงาน
          </button>
        </div>
      )}

      {/* ===================================================================
          WORKSPACE CONTAINER (TABS + FILTER + TABLE)
         =================================================================== */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Segmented Tab Strip */}
        <div className="border-b border-slate-200 dark:border-slate-800 px-4 pt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(
              [
                {
                  id: 'duplicates' as HealthTab,
                  label: 'ข้อมูลหนังสือซ้ำ',
                  count: report.summary.duplicateGroupCount,
                },
                {
                  id: 'covers' as HealthTab,
                  label: 'ปกหนังสือหาย',
                  count: report.summary.missingCoverCount,
                },
                {
                  id: 'categories' as HealthTab,
                  label: 'หมวดหมู่และเลขหมู่ DDC',
                  count: report.summary.categoryIssueCount,
                },
              ]
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchTab(tab.id)}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
                    isActive
                      ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300 dark:border-indigo-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono tabular-nums text-xs opacity-75">
                    {tab.count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pb-2.5 flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="ค้นหาชื่อเรื่อง, ISBN, บาร์โค้ด, DDC..."
                className="w-full pl-8 pr-8 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* =================================================================
            TAB 1: DUPLICATE BOOKS
           ================================================================= */}
        {activeTab === 'duplicates' && (
          <div>
            {/* Filter & Batch Action Bar */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${report.duplicateGroups.length})` },
                    {
                      id: 'barcode_collision',
                      label: `บาร์โค้ดซ้ำ (${report.summary.barcodeCollisionGroupCount})`,
                    },
                    {
                      id: 'metadata_conflict',
                      label: `ข้อมูลตัวเล่มไม่ตรงกัน (${report.duplicateGroups.filter((g) => g.type === 'metadata_conflict').length})`,
                    },
                    {
                      id: 'duplicate_no_barcode',
                      label: `ซ้ำไม่มีบาร์โค้ด (${report.duplicateGroups.filter((g) => g.type === 'duplicate_no_barcode').length})`,
                    },
                  ] as Array<{ id: DuplicateFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setDupFilter(f.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                      dupFilter === f.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const pageIds = pagedDupGroups.map((g) => g.id);
                    const allOnPageSelected =
                      pageIds.length > 0 && pageIds.every((id) => selectedDupGroupIds.has(id));
                    setSelectedDupGroupIds((prev) => {
                      const next = new Set(prev);
                      if (allOnPageSelected) pageIds.forEach((id) => next.delete(id));
                      else pageIds.forEach((id) => next.add(id));
                      return next;
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  {pagedDupGroups.length > 0 &&
                  pagedDupGroups.every((g) => selectedDupGroupIds.has(g.id))
                    ? 'ยกเลิกเลือกหน้านี้'
                    : 'เลือกกลุ่มในหน้านี้'}
                </button>

                {selectedDupGroupIds.size > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={selectedDupSyncableCount === 0 || Boolean(batchProgress?.active)}
                      onClick={handleBatchSyncDuplicateGroups}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>ซิงค์ข้อมูลจากต้นฉบับ ({selectedDupSyncableCount} กลุ่ม)</span>
                    </button>
                    {selectedDupDeletableCount > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(batchProgress?.active)}
                        onClick={() => requestDeleteSafeDuplicates(selectedDupGroups)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบรายการซ้ำที่ปลอดภัย ({selectedDupDeletableCount} เล่ม)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedDupGroupIds(new Set())}
                      className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 px-1.5 cursor-pointer"
                    >
                      ล้างที่เลือก
                    </button>
                  </>
                )}
              </div>
            </div>

            {pagedDupGroups.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ไม่พบข้อมูลหนังสือซ้ำในเงื่อนไขนี้
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  รหัสทะเบียนและข้อมูลบรรณานุกรมของตัวเล่มในกลุ่มนี้สอดคล้องกันเรียบร้อยแล้ว
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {pagedDupGroups.map((group) => {
                  const isSelected = selectedDupGroupIds.has(group.id);
                  const master = resolveMasterForGroup(group);
                  const masterId = String(master?.id || '');
                  const safeDeletable = getSafeDeletableBooksForGroup(group);
                  const isBusy = busyRowIds.has(group.id);

                  return (
                    <div key={group.id} className="p-4 space-y-3">
                      {/* Group Header */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedDupGroupIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(group.id);
                                else next.delete(group.id);
                                return next;
                              });
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span
                                className={`text-xs font-semibold ${
                                  group.severity === 'critical'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {group.severity === 'critical' ? 'เร่งด่วน' : 'ควรตรวจสอบ'}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 break-words">
                                {group.matchLabel}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {group.books.length} รายการ
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {group.reason}
                            </p>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
                          {group.canSyncMetadata && (
                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchProgress?.active)}
                              onClick={() => handleSyncGroupClick(group)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>ซิงค์ข้อมูลจากต้นฉบับ</span>
                            </button>
                          )}
                          {safeDeletable.length > 0 && (
                            <button
                              type="button"
                              disabled={isBusy || Boolean(batchProgress?.active)}
                              onClick={() => requestDeleteSafeDuplicates([group])}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>ลบตัวซ้ำ ({safeDeletable.length})</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Copies Table */}
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                              <th className="py-2 px-3 font-medium">รายการหนังสือ</th>
                              <th className="py-2 px-3 font-medium whitespace-nowrap">ทะเบียน / บาร์โค้ด</th>
                              <th className="py-2 px-3 font-medium whitespace-nowrap">เลขหมู่ · หมวดจัดเก็บ</th>
                              <th className="py-2 px-3 font-medium whitespace-nowrap">สถานะ</th>
                              <th className="py-2 px-3 font-medium text-right whitespace-nowrap">จัดการ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {group.books.map((book) => {
                              const bId = String(book.id);
                              const isMaster = bId === masterId;
                              const isOut = isBookCheckedOutProtected(book.status, biblioStatuses);
                              return (
                                <tr
                                  key={bId}
                                  className={
                                    isMaster
                                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                                  }
                                >
                                  <td className="py-2 px-3">
                                    <div className="flex items-center gap-2.5 min-w-[220px]">
                                      <CoverThumb url={book.cover_image} title={book.title} />
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[300px]">
                                          {cleanTextValue(book.title) || '-'}
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[300px]">
                                          {cleanTextValue(book.author) || 'ไม่ระบุผู้แต่ง'}
                                          {cleanTextValue(book.isbn) ? ` · ISBN ${cleanTextValue(book.isbn)}` : ''}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                    {cleanTextValue(book.accession_no || book.barcode) || '—'}
                                  </td>
                                  <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                                    <span className="font-mono">{cleanTextValue(book.ddc) || '—'}</span>
                                    <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                                    <span>{cleanTextValue(book.storage_location || book.category) || '—'}</span>
                                  </td>
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    {isOut ? (
                                      <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                        {cleanTextValue(book.status) || 'ถูกยืมออก'} (ล็อกไม่ให้ลบ)
                                      </span>
                                    ) : (
                                      <span className="text-slate-600 dark:text-slate-300">
                                        {cleanTextValue(book.status) || 'พร้อมให้บริการ'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-2">
                                      {isMaster ? (
                                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                          ต้นฉบับที่เก็บไว้
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCustomMasterByGroup((prev) => ({
                                              ...prev,
                                              [group.id]: bId,
                                            }))
                                          }
                                          className="text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 font-medium cursor-pointer"
                                        >
                                          ตั้งเป็นต้นฉบับ
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => onOpenEditBook(book)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                        <span>แก้ไข</span>
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 2: MISSING COVERS
           ================================================================= */}
        {activeTab === 'covers' && (
          <div>
            {/* Filter & Batch Bar */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${report.summary.missingCoverCount})` },
                    {
                      id: 'placeholder',
                      label: `ลิงก์ปกปลอม (${report.summary.missingCoverPlaceholderCount})`,
                    },
                    {
                      id: 'sibling',
                      label: `มีปกจากเล่มซ้ำ (${report.summary.missingCoverWithSiblingCount})`,
                    },
                    {
                      id: 'with_isbn',
                      label: `มี ISBN (${report.summary.missingCoverWithIsbnCount})`,
                    },
                    {
                      id: 'no_isbn',
                      label: `ไม่มี ISBN (${Math.max(
                        0,
                        report.summary.missingCoverCount - report.summary.missingCoverWithIsbnCount
                      )})`,
                    },
                  ] as Array<{ id: CoverFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setCoverFilter(f.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                      coverFilter === f.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}

                <select
                  value={coverCategoryFilter}
                  onChange={(e) => {
                    setCoverCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="กรองตามหมวดหมู่"
                  className="ml-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="all">ทุกหมวดหมู่</option>
                  {coverCategoryOptions.map(([catName, count]) => (
                    <option key={catName} value={catName}>
                      {catName} ({count})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {report.summary.missingCoverWithSiblingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = filteredMissingCovers
                        .filter((m) => Boolean(m.siblingCoverUrl))
                        .map((m) => m.bookId);
                      setSelectedCoverIds(new Set(ids));
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                  >
                    เลือกที่มีปกเล่มซ้ำ
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const pageIds = pagedMissingCovers.map((m) => m.bookId);
                    const allSelected =
                      pageIds.length > 0 && pageIds.every((id) => selectedCoverIds.has(id));
                    setSelectedCoverIds((prev) => {
                      const next = new Set(prev);
                      if (allSelected) pageIds.forEach((id) => next.delete(id));
                      else pageIds.forEach((id) => next.add(id));
                      return next;
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  {pagedMissingCovers.length > 0 &&
                  pagedMissingCovers.every((m) => selectedCoverIds.has(m.bookId))
                    ? 'ยกเลิกเลือกหน้านี้'
                    : 'เลือกหน้านี้'}
                </button>

                {selectedCoverIds.size > 0 && (
                  <>
                    {selectedCoverWithSiblingCount > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(batchProgress?.active)}
                        onClick={handleBatchCopySiblingCovers}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>คัดลอกปกจากเล่มซ้ำ ({selectedCoverWithSiblingCount})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(batchProgress?.active)}
                      onClick={handleBatchAutoSearchCovers}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>ค้นหาปกอัตโนมัติที่เลือก ({selectedCoverIds.size})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCoverIds(new Set())}
                      className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 px-1.5 cursor-pointer"
                    >
                      ล้างที่เลือก
                    </button>
                  </>
                )}
              </div>
            </div>

            {pagedMissingCovers.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  หนังสือทุกรายการในเงื่อนไขนี้มีภาพหน้าปกเรียบร้อยแล้ว
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  ไม่พบรายการที่ไม่มีภาพปกหรือมีลิงก์รูปปกไม่ถูกต้อง
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-4 pr-2 w-8">
                        <span className="sr-only">เลือก</span>
                      </th>
                      <th className="py-2.5 px-3 font-medium">หนังสือ</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">รหัสทะเบียน · ISBN</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">แนวทางแก้ไข</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {pagedMissingCovers.map((item) => {
                      const isSelected = selectedCoverIds.has(item.bookId);
                      const isBusy = busyRowIds.has(item.bookId);
                      const isManualOpen = manualCoverTargetId === item.bookId;
                      const feedback = coverSearchFeedback[item.bookId];

                      return (
                        <React.Fragment key={item.bookId}>
                          <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 pl-4 pr-2 align-middle">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(e) => {
                                  setSelectedCoverIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(item.bookId);
                                    else next.delete(item.bookId);
                                    return next;
                                  });
                                }}
                                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2.5 min-w-[230px]">
                                <CoverThumb
                                  url={item.siblingCoverUrl || item.book.cover_image}
                                  title={item.book.title}
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[320px]">
                                    {cleanTextValue(item.book.title) || '-'}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[320px]">
                                    {cleanTextValue(item.book.author) || 'ไม่ระบุผู้แต่ง'} · {item.categoryLabel}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              <div>{cleanTextValue(item.book.accession_no || item.book.barcode) || '—'}</div>
                              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                {item.normalizedIsbn ? `ISBN ${item.normalizedIsbn}` : 'ไม่มี ISBN'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              {item.reason === 'placeholder_url' && (
                                <div className="text-rose-600 dark:text-rose-400 font-medium">
                                  {item.reasonLabel}
                                </div>
                              )}
                              {item.siblingCoverUrl ? (
                                <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                                  พบภาพปกจากเล่มซ้ำในระบบ — คัดลอกได้ทันที
                                </div>
                              ) : item.hasIsbn ? (
                                <div className="text-slate-700 dark:text-slate-300">
                                  พร้อมค้นปกอัตโนมัติด้วย ISBN
                                </div>
                              ) : (
                                <div className="text-slate-500 dark:text-slate-400">
                                  ค้นปกจากชื่อเรื่องหรือวางลิงก์รูปภาพ
                                </div>
                              )}
                              {feedback && (
                                <div className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                                  {feedback}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {item.siblingCoverUrl && (
                                  <button
                                    type="button"
                                    disabled={isBusy || Boolean(batchProgress?.active)}
                                    onClick={() => handleSingleSiblingCopy(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>ใช้ปกเล่มซ้ำ</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy || Boolean(batchProgress?.active)}
                                  onClick={() => handleSingleCoverAutoSearch(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  <span>ค้นปก</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isManualOpen) {
                                      setManualCoverTargetId(null);
                                      setManualCoverUrlInput('');
                                    } else {
                                      setManualCoverTargetId(item.bookId);
                                      setManualCoverUrlInput('');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3" />
                                  <span>วางลิงก์</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenEditBook(item.book)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>แก้ไข</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isManualOpen && (
                            <tr className="bg-slate-50 dark:bg-slate-950/50">
                              <td colSpan={5} className="px-4 py-2.5">
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pl-7">
                                  <input
                                    type="url"
                                    value={manualCoverUrlInput}
                                    onChange={(e) => setManualCoverUrlInput(e.target.value)}
                                    placeholder="วางลิงก์ URL รูปหน้าปก (https://...)"
                                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                                  />
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleSaveManualCover(item)}
                                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      บันทึกลิงก์ปก
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setManualCoverTargetId(null);
                                        setManualCoverUrlInput('');
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                                    >
                                      ยกเลิก
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            TAB 3: CATEGORY / DDC / RESOURCE TYPE ACCURACY
           ================================================================= */}
        {activeTab === 'categories' && (
          <div>
            {/* Filter & Batch Bar */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `ทั้งหมด (${report.summary.categoryIssueCount})` },
                    {
                      id: 'high',
                      label: `แนะนำสูง (${report.summary.highConfidenceCategoryIssueCount})`,
                    },
                    {
                      id: 'medium',
                      label: `ควรตรวจสอบ (${Math.max(
                        0,
                        report.summary.categoryIssueCount -
                          report.summary.highConfidenceCategoryIssueCount
                      )})`,
                    },
                  ] as Array<{ id: CategoryFilter; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setCatFilter(f.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                      catFilter === f.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}

                <select
                  value={catFieldFilter}
                  onChange={(e) => {
                    setCatFieldFilter(e.target.value as 'all' | CategoryChangedField);
                    setPage(1);
                  }}
                  aria-label="กรองตามช่องข้อมูล"
                  className="ml-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="all">ทุกช่องข้อมูล</option>
                  <option value="ddc">เฉพาะเลขหมู่ DDC</option>
                  <option value="storage_location">เฉพาะหมวดจัดเก็บ</option>
                  <option value="category">เฉพาะหมวดหมู่</option>
                  <option value="resource_type">เฉพาะประเภททรัพยากร</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {report.summary.highConfidenceCategoryIssueCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = filteredCategoryIssues
                        .filter((c) => c.confidence === 'high')
                        .slice(0, 100)
                        .map((c) => c.bookId);
                      setSelectedCategoryIds(new Set(ids));
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                  >
                    เลือกแนะนำสูง (สูงสุด 100)
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const pageIds = pagedCategoryIssues.map((c) => c.bookId);
                    const allSelected =
                      pageIds.length > 0 && pageIds.every((id) => selectedCategoryIds.has(id));
                    setSelectedCategoryIds((prev) => {
                      const next = new Set(prev);
                      if (allSelected) pageIds.forEach((id) => next.delete(id));
                      else pageIds.forEach((id) => next.add(id));
                      return next;
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  {pagedCategoryIssues.length > 0 &&
                  pagedCategoryIssues.every((c) => selectedCategoryIds.has(c.bookId))
                    ? 'ยกเลิกเลือกหน้านี้'
                    : 'เลือกหน้านี้'}
                </button>

                {selectedCategoryIds.size > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(batchProgress?.active)}
                      onClick={handleBatchSaveCategoryFixes}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>บันทึกการแก้ไขที่เลือก ({selectedCategoryIds.size} เล่ม)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryIds(new Set())}
                      className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 px-1.5 cursor-pointer"
                    >
                      ล้างที่เลือก
                    </button>
                  </>
                )}
              </div>
            </div>

            {pagedCategoryIssues.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  หมวดหมู่ เลขหมู่ DDC และประเภททรัพยากรสอดคล้องกันทั้งหมดแล้ว
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  ไม่พบรายการที่มีหมวดหมู่ว่างหรือไม่ตรงตามเกณฑ์การจำแนกของห้องสมุด
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-4 pr-2 w-8">
                        <span className="sr-only">เลือก</span>
                      </th>
                      <th className="py-2.5 px-3 font-medium">หนังสือ · ปัญหาที่พบ</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">ค่าปัจจุบัน</th>
                      <th className="py-2.5 px-3 font-medium whitespace-nowrap">ค่าที่แนะนำ (ปรับแก้ได้)</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {pagedCategoryIssues.map((item) => {
                      const isSelected = selectedCategoryIds.has(item.bookId);
                      const isBusy = busyRowIds.has(item.bookId);
                      const eff = getEffectiveCategoryFix(item);

                      return (
                        <tr
                          key={item.bookId}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"
                        >
                          <td className="py-3 pl-4 pr-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                setSelectedCategoryIds((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(item.bookId);
                                  else next.delete(item.bookId);
                                  return next;
                                });
                              }}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                            />
                          </td>
                          <td className="py-3 px-3 min-w-[240px] max-w-[340px]">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                              {cleanTextValue(item.book.title) || '-'}
                            </div>
                            <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {cleanTextValue(item.book.accession_no || item.book.barcode) || '—'}
                              {cleanTextValue(item.book.call_number)
                                ? ` · เลขเรียก ${cleanTextValue(item.book.call_number)}`
                                : ''}
                            </div>
                            <ul className="mt-1.5 space-y-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                              {item.issues.slice(0, 2).map((reason, idx) => (
                                <li key={idx}>• {reason}</li>
                              ))}
                            </ul>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-slate-500 dark:text-slate-400 space-y-1">
                            <div>
                              <span className="text-[11px] opacity-75">DDC: </span>
                              <span className="font-mono text-slate-700 dark:text-slate-300">
                                {item.currentDdc}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] opacity-75">หมวด: </span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {item.currentStorageLocation}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] opacity-75">ประเภท: </span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {item.currentResourceType}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 min-w-[260px]">
                            <div className="grid grid-cols-1 gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <span className="w-12 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                  DDC
                                </span>
                                <input
                                  type="text"
                                  value={eff.ddc}
                                  onChange={(e) =>
                                    setCategoryOverrides((prev) => ({
                                      ...prev,
                                      [item.bookId]: { ...prev[item.bookId], ddc: e.target.value },
                                    }))
                                  }
                                  placeholder="เลขหมู่ DDC"
                                  className="w-28 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-slate-100"
                                />
                                {item.changedFields.includes('ddc') && (
                                  <ArrowRight className="w-3 h-3 text-indigo-500 shrink-0" />
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className="w-12 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                  หมวด
                                </span>
                                <select
                                  value={eff.storage_location}
                                  onChange={(e) =>
                                    setCategoryOverrides((prev) => ({
                                      ...prev,
                                      [item.bookId]: {
                                        ...prev[item.bookId],
                                        storage_location: e.target.value,
                                      },
                                    }))
                                  }
                                  className="flex-1 min-w-[180px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  {!storageLocationOptions.includes(eff.storage_location) &&
                                    eff.storage_location && (
                                      <option value={eff.storage_location}>
                                        {eff.storage_location}
                                      </option>
                                    )}
                                  {storageLocationOptions.map((loc) => (
                                    <option key={loc} value={loc}>
                                      {loc}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className="w-12 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                  ประเภท
                                </span>
                                <select
                                  value={eff.resource_type}
                                  onChange={(e) =>
                                    setCategoryOverrides((prev) => ({
                                      ...prev,
                                      [item.bookId]: {
                                        ...prev[item.bookId],
                                        resource_type: e.target.value,
                                      },
                                    }))
                                  }
                                  className="flex-1 min-w-[180px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                                >
                                  {!resourceTypeOptions.includes(eff.resource_type) &&
                                    eff.resource_type && (
                                      <option value={eff.resource_type}>{eff.resource_type}</option>
                                    )}
                                  {resourceTypeOptions.map((rt) => (
                                    <option key={rt} value={rt}>
                                      {rt}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy || Boolean(batchProgress?.active)}
                                onClick={() => handleSaveSingleCategoryRow(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Check className="w-3 h-3" />
                                )}
                                <span>บันทึก</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenEditBook(item.book)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>แก้ไข</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* =================================================================
            PAGINATION FOOTER
           ================================================================= */}
        {activeListLength > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              แสดง {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, activeListLength)} จาก{' '}
              {activeListLength.toLocaleString()} รายการ
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>ก่อนหน้า</span>
              </button>
              <span className="px-2 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer disabled:opacity-40"
              >
                <span>ถัดไป</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===================================================================
          SAFE DUPLICATE DELETE CONFIRMATION MODAL (IN-APP, NO window.confirm)
         =================================================================== */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {deleteConfirm.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {deleteConfirm.description}
                </p>
              </div>
            </div>

            <div className="p-5 max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {deleteConfirm.booksToDelete.map((b) => (
                <div key={String(b.id)} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {cleanTextValue(b.title) || '-'}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      ทะเบียน: {cleanTextValue(b.accession_no || b.barcode) || 'ไม่มี'} · สถานะ:{' '}
                      {cleanTextValue(b.status) || 'พร้อมให้บริการ'}
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400 shrink-0">
                    จะถูกลบ
                  </span>
                </div>
              ))}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingConfirmed}
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingConfirmed}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingConfirmed && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>ยืนยันลบ {deleteConfirm.booksToDelete.length} รายการ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

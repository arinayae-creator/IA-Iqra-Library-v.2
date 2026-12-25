import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookPlus,
  CheckCircle2,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  X,
  XCircle
} from 'lucide-react';
import {
  BookSuggestionItem,
  BookSuggestionStatus,
  LM_CONFIG_KEYS,
  loadLmData,
  saveLmData
} from '../../types/libraryManagement';
import {
  DEFAULT_LIBRARY_PROJECT_NAME,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  FiscalFundBudget,
  normalizeFundProjectCategory,
  ProcurementMasterSettings,
  SCHOOL_PLAN_PROJECT_NAMES_2569_2571
} from '../../types/acquisitionFinance';

interface BookSuggestionsModuleProps {
  mode: 'selection' | 'intake'; // 'selection' = Group 1 เสนอซื้อและคัดเลือก, 'intake' = Group 5 เสนอซื้อหนังสือเข้าห้องสมุด
  books: any[];
  currentOperator: string;
  activeFiscalYear?: string;
  onChangeFiscalYear?: (fy: string) => void;
  funds?: FiscalFundBudget[];
  annualBudgetCaps?: Record<string, number>;
  projectAnnualBudgetCaps?: Record<string, Record<string, number>>;
  masterSettings?: ProcurementMasterSettings;
  onNotify: (msg: string, variant?: 'success' | 'warning' | 'error') => void;
  onNavigateToPo?: () => void;
}

const STATUS_META: Record<BookSuggestionStatus, { label: string; color: string }> = {
  pending: { label: 'รอตรวจสอบ', color: 'text-amber-700 dark:text-amber-300' },
  reviewing: { label: 'กำลังพิจารณาคัดเลือก', color: 'text-sky-700 dark:text-sky-300' },
  approved: { label: 'อนุมัติจัดซื้อ', color: 'text-emerald-700 dark:text-emerald-300' },
  ordered: { label: 'สั่งซื้อแล้ว', color: 'text-indigo-700 dark:text-indigo-300' },
  received: { label: 'ตรวจรับหนังสือแล้ว', color: 'text-teal-700 dark:text-teal-300' },
  duplicate: { label: 'ซ้ำกับคลังห้องสมุด', color: 'text-orange-700 dark:text-orange-300' },
  rejected: { label: 'ไม่อนุมัติ', color: 'text-rose-700 dark:text-rose-300' },
};

function cleanIsbn(raw: string): string {
  return String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
}

function normTitle(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
}

function resolveItemFiscalYear(item: BookSuggestionItem, fallbackFy: string): string {
  if (item.fiscalYear && item.fiscalYear.trim()) return item.fiscalYear.trim();
  if (item.createdAt) {
    const parsed = new Date(item.createdAt);
    if (!Number.isNaN(parsed.getTime())) {
      return String(parsed.getFullYear() + 543);
    }
  }
  return fallbackFy;
}

function resolveItemProjectName(item: BookSuggestionItem): string {
  if (item.projectName && item.projectName.trim()) {
    return normalizeFundProjectCategory(item.projectName);
  }
  return DEFAULT_LIBRARY_PROJECT_NAME;
}

export const BookSuggestionsModule: React.FC<BookSuggestionsModuleProps> = ({
  mode,
  books,
  currentOperator,
  activeFiscalYear,
  onChangeFiscalYear,
  funds = [],
  annualBudgetCaps,
  projectAnnualBudgetCaps,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  onNotify,
  onNavigateToPo
}) => {
  const [items, setItems] = useState<BookSuggestionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [localFiscalYear, setLocalFiscalYear] = useState<string>(() =>
    activeFiscalYear || String(new Date().getFullYear() + 543)
  );
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(DEFAULT_LIBRARY_PROJECT_NAME);
  const [showAddForm, setShowAddForm] = useState(false);

  const currentFiscalYear = activeFiscalYear || localFiscalYear;
  const handleFiscalYearChange = (fy: string) => {
    setLocalFiscalYear(fy);
    if (onChangeFiscalYear) onChangeFiscalYear(fy);
  };

  const fiscalYears = useMemo(() => {
    const capKeys = Object.keys(annualBudgetCaps || {});
    const projCapKeys = Object.keys(projectAnnualBudgetCaps || {});
    const fromItems = items
      .map((it) => it.fiscalYear?.trim())
      .filter((fy): fy is string => Boolean(fy));
    const set = new Set<string>([
      '2568',
      '2569',
      '2570',
      currentFiscalYear,
      ...capKeys,
      ...projCapKeys,
      ...funds.map((f) => f.fiscalYear),
      ...fromItems
    ]);
    return Array.from(set).filter(Boolean).sort();
  }, [annualBudgetCaps, projectAnnualBudgetCaps, funds, items, currentFiscalYear]);

  const projectOptions = useMemo(() => {
    const base =
      masterSettings?.budgetCategories?.length > 0
        ? masterSettings.budgetCategories
        : SCHOOL_PLAN_PROJECT_NAMES_2569_2571;
    const fromFunds = funds
      .map((f) => normalizeFundProjectCategory(f.category))
      .filter(Boolean);
    const fromItems = items
      .map((it) => (it.projectName ? normalizeFundProjectCategory(it.projectName) : ''))
      .filter(Boolean);
    return Array.from(new Set([DEFAULT_LIBRARY_PROJECT_NAME, ...base, ...fromFunds, ...fromItems]));
  }, [masterSettings?.budgetCategories, funds, items]);

  const [form, setForm] = useState({
    title: '',
    author: '',
    isbn: '',
    publisher: '',
    category: 'หนังสือทั่วไป',
    estimatedPrice: '250',
    quantity: '1',
    requesterName: '',
    requesterRole: 'teacher' as 'student' | 'teacher' | 'staff',
    requesterClassOrDept: '',
    requesterContact: '',
    reason: '',
    sourceChannel: 'counter' as 'opac' | 'counter' | 'line',
    fiscalYear: currentFiscalYear,
    projectName: DEFAULT_LIBRARY_PROJECT_NAME,
  });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      loadLmData<BookSuggestionItem[]>(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, [])
        .then((data) => {
          if (active && Array.isArray(data)) setItems(data);
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    };
    refresh();
    const onUpdated = () => refresh();
    window.addEventListener(`iab_${LM_CONFIG_KEYS.BOOK_SUGGESTIONS}_updated`, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(`iab_${LM_CONFIG_KEYS.BOOK_SUGGESTIONS}_updated`, onUpdated);
    };
  }, []);

  const persistItems = async (next: BookSuggestionItem[], msg?: string) => {
    setItems(next);
    const ok = await saveLmData(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, next);
    if (ok && msg) onNotify(msg, 'success');
    else if (!ok) onNotify('บันทึกรายการเสนอซื้อไม่สำเร็จ', 'error');
  };

  // Real-time catalog duplicate matcher
  const findCatalogDuplicate = (title: string, isbn: string) => {
    const targetIsbn = cleanIsbn(isbn);
    const targetTitle = normTitle(title);
    for (const b of books) {
      if (targetIsbn && targetIsbn.length >= 9) {
        const bIsbn = cleanIsbn(b?.isbn || '');
        if (bIsbn && bIsbn === targetIsbn) {
          return { id: String(b.id), title: String(b.title || ''), reason: 'ISBN ตรงกับคลังห้องสมุด' };
        }
      }
      if (targetTitle && targetTitle.length >= 4) {
        const bTitle = normTitle(b?.title || '');
        if (bTitle && (bTitle === targetTitle || (targetTitle.length >= 8 && bTitle.includes(targetTitle)))) {
          return { id: String(b.id), title: String(b.title || ''), reason: 'ชื่อเรื่องซ้ำ/ใกล้เคียงกับคลังห้องสมุด' };
        }
      }
    }
    return null;
  };

  const liveFormDuplicate = useMemo(
    () => findCatalogDuplicate(form.title, form.isbn),
    [form.title, form.isbn, books]
  );

  const handleAddSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.requesterName.trim()) {
      onNotify('กรุณากรอกชื่อหนังสือและชื่อผู้เสนอซื้อ', 'warning');
      return;
    }
    const dup = findCatalogDuplicate(form.title, form.isbn);
    const nowIso = new Date().toISOString();
    const newItem: BookSuggestionItem = {
      id: `sug_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: form.title.trim(),
      author: form.author.trim(),
      isbn: form.isbn.trim(),
      publisher: form.publisher.trim(),
      category: form.category.trim() || 'หนังสือทั่วไป',
      estimatedPrice: Math.max(0, Number(form.estimatedPrice) || 0),
      quantity: Math.max(1, Math.floor(Number(form.quantity) || 1)),
      requesterName: form.requesterName.trim(),
      requesterRole: form.requesterRole,
      requesterClassOrDept: form.requesterClassOrDept.trim(),
      requesterContact: form.requesterContact.trim(),
      reason: form.reason.trim(),
      sourceChannel: form.sourceChannel,
      status: dup ? 'duplicate' : 'pending',
      duplicateMatchBookId: dup?.id,
      duplicateMatchTitle: dup ? `${dup.title} (${dup.reason})` : undefined,
      staffNote: '',
      fiscalYear: form.fiscalYear || currentFiscalYear,
      projectName: form.projectName || (selectedProjectFilter === 'all' ? DEFAULT_LIBRARY_PROJECT_NAME : selectedProjectFilter),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await persistItems([newItem, ...items], 'บันทึกรายการเสนอซื้อหนังสือเรียบร้อยแล้ว');
    setForm({
      title: '',
      author: '',
      isbn: '',
      publisher: '',
      category: 'หนังสือทั่วไป',
      estimatedPrice: '250',
      quantity: '1',
      requesterName: '',
      requesterRole: 'teacher',
      requesterClassOrDept: '',
      requesterContact: '',
      reason: '',
      sourceChannel: 'counter',
      fiscalYear: currentFiscalYear,
      projectName: selectedProjectFilter === 'all' ? DEFAULT_LIBRARY_PROJECT_NAME : selectedProjectFilter,
    });
    setShowAddForm(false);
  };

  const handleRunDuplicateScanAll = async () => {
    let dupCount = 0;
    const next = items.map((it) => {
      const dup = findCatalogDuplicate(it.title, it.isbn);
      if (dup) {
        dupCount += 1;
        return {
          ...it,
          duplicateMatchBookId: dup.id,
          duplicateMatchTitle: `${dup.title} (${dup.reason})`,
          status: it.status === 'pending' ? ('duplicate' as const) : it.status,
          updatedAt: new Date().toISOString(),
        };
      }
      return { ...it, duplicateMatchBookId: undefined, duplicateMatchTitle: undefined };
    });
    await persistItems(
      next,
      dupCount > 0
        ? `ตรวจพบรายการที่ซ้ำหรือใกล้เคียงกับคลังหนังสือจำนวน ${dupCount} รายการ`
        : 'ตรวจสอบความซ้ำซ้อนเรียบร้อยแล้ว ไม่พบรายการซ้ำในคลัง'
    );
  };

  const handleUpdateStatus = async (id: string, nextStatus: BookSuggestionStatus, note?: string) => {
    const next = items.map((it) =>
      it.id === id
        ? {
            ...it,
            status: nextStatus,
            staffNote: note !== undefined ? note : it.staffNote,
            updatedAt: new Date().toISOString(),
          }
        : it
    );
    await persistItems(next, `อัปเดตสถานะเป็น "${STATUS_META[nextStatus].label}" เรียบร้อยแล้ว`);
  };

  const handleUpdateProject = async (id: string, projectName: string) => {
    const normalized = normalizeFundProjectCategory(projectName);
    const next = items.map((it) =>
      it.id === id
        ? {
            ...it,
            projectName: normalized,
            fiscalYear: it.fiscalYear || currentFiscalYear,
            updatedAt: new Date().toISOString(),
          }
        : it
    );
    await persistItems(next, `อัปเดตโครงการเป็น "${normalized}" เรียบร้อยแล้ว`);
  };

  const handleDelete = async (id: string) => {
    const next = items.filter((it) => it.id !== id);
    await persistItems(next, 'ลบรายการเสนอซื้อเรียบร้อยแล้ว');
  };

  const scopedItems = useMemo(() => {
    return items.filter((it) => {
      const itemFy = resolveItemFiscalYear(it, currentFiscalYear);
      if (itemFy !== currentFiscalYear) return false;
      if (selectedProjectFilter !== 'all') {
        const itemProj = resolveItemProjectName(it);
        if (itemProj !== selectedProjectFilter) return false;
      }
      return true;
    });
  }, [items, currentFiscalYear, selectedProjectFilter]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedItems.filter((it) => {
      if (statusFilter !== 'all' && it.status !== statusFilter) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.author.toLowerCase().includes(q) ||
        it.isbn.toLowerCase().includes(q) ||
        it.requesterName.toLowerCase().includes(q) ||
        it.requesterClassOrDept.toLowerCase().includes(q) ||
        resolveItemProjectName(it).toLowerCase().includes(q)
      );
    });
  }, [scopedItems, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const pending = scopedItems.filter((i) => i.status === 'pending' || i.status === 'reviewing').length;
    const approved = scopedItems.filter((i) => i.status === 'approved').length;
    const duplicate = scopedItems.filter((i) => i.status === 'duplicate' || Boolean(i.duplicateMatchBookId)).length;
    const approvedBudget = scopedItems
      .filter((i) => i.status === 'approved' || i.status === 'ordered')
      .reduce((s, i) => s + i.estimatedPrice * i.quantity, 0);
    return { total: scopedItems.length, pending, approved, duplicate, approvedBudget };
  }, [scopedItems]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {mode === 'selection'
                ? 'เสนอซื้อและคัดเลือกทรัพยากรสารสนเทศ'
                : 'รับรายการเสนอซื้อหนังสือเข้าห้องสมุด (ครู / นักเรียน)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'selection'
                ? 'ตรวจสอบรายการเสนอซื้อจากหน้าเว็บ OPAC และเคาน์เตอร์ พร้อมระบบเช็กความซ้ำซ้อนกับคลังหนังสือก่อนอนุมัติสั่งซื้อ'
                : 'บันทึกและติดตามความต้องการหนังสือจากครู นักเรียน และบุคลากร เชื่อมต่อตรงกับฝ่ายจัดหาทรัพยากร'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">ปีงบประมาณ</span>
              <select
                value={currentFiscalYear}
                onChange={(e) => handleFiscalYearChange(e.target.value)}
                className="text-xs font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer tabular-nums"
              >
                {fiscalYears.map((fy) => (
                  <option key={fy} value={fy}>พ.ศ. {fy}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5 max-w-[320px]">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">โครงการ</span>
              <select
                value={selectedProjectFilter}
                onChange={(e) => setSelectedProjectFilter(e.target.value)}
                title={selectedProjectFilter === 'all' ? 'ทุกโครงการ' : selectedProjectFilter}
                className="text-xs font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer truncate max-w-[230px]"
              >
                <option value="all">ทุกโครงการ</option>
                {projectOptions.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={handleRunDuplicateScanAll}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>เช็กความซ้ำซ้อนกับคลัง ({books.length.toLocaleString()} เล่ม)</span>
          </button>
          {mode === 'selection' && onNavigateToPo && (
            <button
              type="button"
              onClick={onNavigateToPo}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>ไปหน้าใบสั่งซื้อ (PO)</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => {
                const opening = !prev;
                if (opening) {
                  setForm((f) => ({
                    ...f,
                    fiscalYear: currentFiscalYear,
                    projectName: selectedProjectFilter === 'all' ? DEFAULT_LIBRARY_PROJECT_NAME : selectedProjectFilter,
                  }));
                }
                return opening;
              });
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>บันทึกรายการเสนอซื้อใหม่</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">รายการเสนอซื้อทั้งหมด</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">{stats.total}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">รอพิจารณาคัดเลือก</div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">{stats.pending}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">พบซ้ำในคลังห้องสมุด</div>
          <div className="text-2xl font-bold text-orange-600 dark:text-orange-400 mt-1 tabular-nums">{stats.duplicate}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">งบประมาณรายการที่อนุมัติ</div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            ฿{stats.approvedBudget.toLocaleString('th-TH')}
          </div>
        </div>
      </div>

      {/* Add Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSuggestion}
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              เพิ่มรายการเสนอซื้อหนังสือใหม่
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {liveFormDuplicate && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>แจ้งเตือนความซ้ำซ้อน:</strong> พบหนังสือในคลังชื่อ &ldquo;{liveFormDuplicate.title}&rdquo; ({liveFormDuplicate.reason})
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ชื่อหนังสือ *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="เช่น คู่มือพัฒนาทักษะการอ่านเชิงวิเคราะห์..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ISBN (ใช้เช็กซ้ำอัตโนมัติ)</label>
              <input
                type="text"
                value={form.isbn}
                onChange={(e) => setForm({ ...form, isbn: e.target.value })}
                placeholder="978616..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ผู้แต่ง</label>
              <input
                type="text"
                value={form.author}
                onChange={(e) => setForm({ ...form, author: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">สำนักพิมพ์</label>
              <input
                type="text"
                value={form.publisher}
                onChange={(e) => setForm({ ...form, publisher: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ราคาประมาณ (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={form.estimatedPrice}
                  onChange={(e) => setForm({ ...form, estimatedPrice: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">จำนวน (เล่ม)</label>
                <input
                  type="number"
                  min={1}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ชื่อผู้เสนอซื้อ *</label>
              <input
                type="text"
                required
                value={form.requesterName}
                onChange={(e) => setForm({ ...form, requesterName: e.target.value })}
                placeholder="ชื่อ-สกุล ครู หรือ นักเรียน"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">สถานะผู้เสนอ</label>
              <select
                value={form.requesterRole}
                onChange={(e) => setForm({ ...form, requesterRole: e.target.value as any })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="teacher">ครู / บุคลากรทางการศึกษา</option>
                <option value="student">นักเรียน</option>
                <option value="staff">เจ้าหน้าที่ / ผู้บริหาร</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">กลุ่มสาระ / ชั้นเรียน</label>
              <input
                type="text"
                value={form.requesterClassOrDept}
                onChange={(e) => setForm({ ...form, requesterClassOrDept: e.target.value })}
                placeholder="เช่น ป.6/1 หรือ กลุ่มสาระวิทยาศาสตร์"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ปีงบประมาณ</label>
              <select
                value={form.fiscalYear}
                onChange={(e) => setForm({ ...form, fiscalYear: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
              >
                {fiscalYears.map((fy) => (
                  <option key={fy} value={fy}>พ.ศ. {fy}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">โครงการ</label>
              <select
                value={form.projectName}
                onChange={(e) => setForm({ ...form, projectName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {projectOptions.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">เหตุผลประกอบการเสนอซื้อ</label>
              <input
                type="text"
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="เช่น ใช้ประกอบการเรียนการสอน หรือหนังสือส่งเสริมทักษะการอ่าน"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
            >
              บันทึกรายการเสนอซื้อ
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar & Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาชื่อหนังสือ, ISBN, ผู้แต่ง หรือชื่อผู้เสนอ..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
            {[
              { id: 'all', label: 'ทั้งหมด' },
              { id: 'pending', label: 'รอตรวจสอบ' },
              { id: 'duplicate', label: 'ซ้ำในคลัง' },
              { id: 'approved', label: 'อนุมัติแล้ว' },
              { id: 'ordered', label: 'สั่งซื้อแล้ว' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md font-medium transition cursor-pointer whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-500">กำลังโหลดรายการเสนอซื้อ...</div>
          ) : filtered.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-2">
              <BookPlus className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                ยังไม่มีรายการเสนอซื้อหนังสือในหมวดนี้
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                รายการที่ครูหรือนักเรียนเสนอซื้อจากหน้าเว็บ OPAC หรือที่เจ้าหน้าที่คีย์รับเข้าจะแสดงที่นี่พร้อมผลตรวจสอบความซ้ำซ้อน
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-3 px-4">หนังสือ / ISBN</th>
                  <th className="py-3 px-4">ผู้เสนอซื้อ</th>
                  <th className="py-3 px-4 text-right">จำนวน / งบประมาณ</th>
                  <th className="py-3 px-4">ผลเช็กซ้ำ & สถานะ</th>
                  <th className="py-3 px-4 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((item) => {
                  const meta = STATUS_META[item.status] || STATUS_META.pending;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{item.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.author || 'ไม่ระบุผู้แต่ง'}
                          {item.isbn ? ` · ISBN ${item.isbn}` : ''}
                          {item.publisher ? ` · ${item.publisher}` : ''}
                        </div>
                        {item.reason && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                            เหตุผล: {item.reason}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="tabular-nums">พ.ศ. {resolveItemFiscalYear(item, currentFiscalYear)}</span>
                          <span>·</span>
                          {mode === 'selection' ? (
                            <select
                              value={resolveItemProjectName(item)}
                              onChange={(e) => handleUpdateProject(item.id, e.target.value)}
                              title="เปลี่ยนโครงการของรายการเสนอซื้อนี้"
                              className="bg-transparent border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300 max-w-[240px] truncate cursor-pointer focus:outline-none focus:border-indigo-400"
                            >
                              {projectOptions.map((proj) => (
                                <option key={proj} value={proj}>
                                  {proj}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="truncate max-w-[240px]">{resolveItemProjectName(item)}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{item.requesterName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.requesterRole === 'teacher'
                            ? 'ครู/บุคลากร'
                            : item.requesterRole === 'staff'
                            ? 'เจ้าหน้าที่'
                            : 'นักเรียน'}
                          {item.requesterClassOrDept ? ` · ${item.requesterClassOrDept}` : ''}
                          {' · '}
                          {item.sourceChannel === 'opac' ? 'จากหน้าเว็บ OPAC' : 'เคาน์เตอร์'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          ฿{(item.estimatedPrice * item.quantity).toLocaleString('th-TH')}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.quantity} เล่ม × ฿{item.estimatedPrice.toLocaleString('th-TH')}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className={`font-semibold ${meta.color}`}>{meta.label}</div>
                        {item.linkedPoNumber && (
                          <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
                            ใบสั่งซื้อ: {item.linkedPoNumber}
                          </div>
                        )}
                        {item.duplicateMatchTitle && (
                          <div className="text-[11px] text-orange-600 dark:text-orange-400 mt-0.5">
                            พบซ้ำ: {item.duplicateMatchTitle}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {item.status !== 'approved' && item.status !== 'ordered' && item.status !== 'received' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(item.id, 'approved', `อนุมัติโดย ${currentOperator}`)}
                              title="อนุมัติจัดซื้อ"
                              className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>อนุมัติ</span>
                            </button>
                          )}
                          {item.status === 'approved' && onNavigateToPo && (
                            <button
                              type="button"
                              onClick={onNavigateToPo}
                              title="ไปยังหน้าจัดซื้อเพื่อดึงรายการนี้เข้าใบสั่งซื้อ (PO)"
                              className="px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              <span>ออกใบ PO</span>
                            </button>
                          )}
                          {item.status !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(item.id, 'rejected')}
                              title="ไม่อนุมัติ"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            title="ลบรายการ"
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

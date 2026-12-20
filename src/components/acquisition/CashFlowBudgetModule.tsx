import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  TrendingUp,
  TrendingDown,
  Wallet,
  Calculator,
  FileSpreadsheet,
  FileDown,
  Search,
  CheckCircle2,
  X,
  RefreshCw,
  Calendar,
  Edit3,
  Trash2,
  Paperclip,
  Upload,
  Eye,
  Download,
  Printer,
  AlertCircle,
  Save,
  History,
  FileText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  buildLibraryContactLine,
  buildPdfGoogleFontsLinks,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../../utils/libraryDocumentSettings';
import {
  fetchSignedProofUrl,
  isProofStoragePath,
  prepareAcquisitionProofFile,
  uploadPreparedAcquisitionProof
} from '../../utils/acquisitionProofStorage';
import {
  CashFlowBudgetState,
  CashFlowEntry,
  CashFlowType,
  DailyCashClosing,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  EXPENSE_CATEGORIES,
  FineSummaryArchiveDoc,
  FineSummaryRecord,
  FiscalFundBudget,
  INCOME_CATEGORIES,
  MAX_PROOF_FILE_SIZE_BYTES,
  PaymentChannel,
  ProcurementMasterSettings,
  formatThb,
  getTodayIsoDate,
  mapPaymentMethodCodeToChannel,
  nextRunningNumber,
  normalizeCashFlowIncomeCategory,
  normalizeIncomeCategoryList
} from '../../types/acquisitionFinance';
import {
  FINANCE_REPORT_SETTINGS_EVENT,
  FinanceReportSettings,
  loadFinanceReportSettings,
  loadFinanceReportSettingsSync
} from '../../types/financeReportSettings';
import { TablePagination, useTablePagination } from './TablePagination';

type PeriodFilterMode = 'all' | 'daily' | 'monthly' | 'semester' | 'custom';

interface OutstandingMemberFine {
  mbrid: number;
  barcode_nmbr: string;
  member_name: string;
  department: string;
  outstanding_amount: number;
  last_charge_dt: string;
  last_description: string;
}

interface OutstandingOverdueBook {
  book_id: string;
  barcode: string;
  title: string;
  borrower_name: string;
  borrower_id: string;
  due_date: string;
  overdue_days: number;
  estimated_fine: number;
}

interface OutstandingFinesSummary {
  totalOutstandingAccount: number;
  outstandingMemberCount: number;
  members: OutstandingMemberFine[];
  overdueBooks: OutstandingOverdueBook[];
  overdueBookCount: number;
  totalOverdueEstimated: number;
  grandTotalPending: number;
}

interface CashFlowBudgetModuleProps {
  mode: 'fin_cashflow' | 'fin_daily_closing' | 'fin_history';
  cashflow: CashFlowBudgetState;
  funds: FiscalFundBudget[];
  masterSettings?: ProcurementMasterSettings;
  activeFiscalYear: string;
  receiptsCountByDate: (date: string) => number;
  currentOperator: string;
  onAddCashFlowEntry: (entry: CashFlowEntry) => void;
  onUpdateCashFlowEntry: (entry: CashFlowEntry) => void;
  onDeleteCashFlowEntry: (entryId: string) => void;
  onSaveDailyClosing: (closing: DailyCashClosing) => void;
  onDeleteDailyClosing?: (closingId: string) => void;
  onSaveFineSummaryArchive: (doc: FineSummaryArchiveDoc) => void;
  onDeleteFineSummaryArchive: (docId: string) => void;
  onSyncMemberFinePayments?: () => Promise<number>;
  onNotify: (msg: string) => void;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.'
];

const THAI_MONTHS_LONG = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม'
];

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatThaiShortDateTime(raw?: string): string {
  if (!raw) return '-';
  const str = String(raw).trim();
  const d = new Date(str.includes('T') ? str : str.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return str;
  const day = d.getDate();
  const month = THAI_MONTHS_SHORT[d.getMonth()];
  const beYear = d.getFullYear() + 543;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${beYear}/${hh}:${mm} น.`;
}

function formatThaiLongDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${THAI_MONTHS_LONG[d.getMonth()]} ${d.getFullYear() + 543}`;
}

function formatThaiPeriodLabel(startIso: string, endIso: string): string {
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00`);
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${startIso} - ${endIso}`;
  }
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    if (s.getDate() === e.getDate()) {
      return `วันที่ ${s.getDate()} เดือน ${THAI_MONTHS_LONG[s.getMonth()]} ${s.getFullYear() + 543}`;
    }
    return `วันที่ ${s.getDate()}-${e.getDate()} เดือน ${THAI_MONTHS_LONG[s.getMonth()]} ${s.getFullYear() + 543}`;
  }
  return `${formatThaiLongDate(startIso)} ถึง ${formatThaiLongDate(endIso)}`;
}

function getFineSummaryDocHeading(categoryFilter?: string): string {
  const cat = String(categoryFilter || '').trim();
  if (!cat || cat === 'ALL') {
    return 'สรุปรายรับทั้งหมดของห้องสมุด';
  }
  return `สรุปรายรับ${cat}ของห้องสมุด`;
}

function getLibraryHeaderMeta() {
  const s = getLibraryDocumentSettings();
  const title = s.institutionName;
  const libraryLine = s.libraryDisplayLine;
  const address = s.address ? `ที่อยู่ ${s.address}` : '';
  const contactLine = buildLibraryContactLine(s, { includeEnglishName: true });
  return {
    title,
    libraryLine,
    address,
    contactLine,
    logoUrl: s.headerLogoUrl,
    pdfFontFamily: s.pdfFontFamily,
    pdfFontSize: s.pdfFontSize
  };
}

function printHtmlViaHiddenIframe(html: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 400);
}

function getSemesterRange(beYearStr: string, termNo: '1' | '2'): { start: string; end: string; label: string } {
  const beYear = parseInt(beYearStr, 10) || 2569;
  const ceYear = beYear - 543;
  if (termNo === '1') {
    return {
      start: `${ceYear}-05-01`,
      end: `${ceYear}-10-31`,
      label: `ภาคเรียนที่ 1/${beYear} (พ.ค. – ต.ค. ${beYear})`
    };
  }
  return {
    start: `${ceYear}-11-01`,
    end: `${ceYear + 1}-04-30`,
    label: `ภาคเรียนที่ 2/${beYear} (พ.ย. ${beYear} – เม.ย. ${beYear + 1})`
  };
}

export const CashFlowBudgetModule: React.FC<CashFlowBudgetModuleProps> = ({
  mode,
  cashflow,
  funds,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  activeFiscalYear,
  receiptsCountByDate,
  currentOperator,
  onAddCashFlowEntry,
  onUpdateCashFlowEntry,
  onDeleteCashFlowEntry,
  onSaveDailyClosing,
  onDeleteDailyClosing,
  onSaveFineSummaryArchive,
  onDeleteFineSummaryArchive,
  onSyncMemberFinePayments,
  onNotify
}) => {
  const incomeCategoryOptions = useMemo(
    () =>
      normalizeIncomeCategoryList(
        masterSettings.accountCategories?.length > 0
          ? masterSettings.accountCategories
          : [...INCOME_CATEGORIES]
      ),
    [masterSettings.accountCategories]
  );

  const expenseCategoryOptions = useMemo(
    () =>
      masterSettings.expenseCategories?.length > 0
        ? masterSettings.expenseCategories
        : [...EXPENSE_CATEGORIES],
    [masterSettings.expenseCategories]
  );

  const dbPaymentMethods = useMemo(
    () =>
      masterSettings.paymentMethods?.length > 0
        ? masterSettings.paymentMethods
        : DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods,
    [masterSettings.paymentMethods]
  );

  const todayIso = getTodayIsoDate();
  const [filterType, setFilterType] = useState<'all' | CashFlowType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncingFines, setIsSyncingFines] = useState(false);

  // Outstanding unpaid fines pulled from Circulation system
  const [outstandingSummary, setOutstandingSummary] = useState<OutstandingFinesSummary | null>(null);
  const [isLoadingOutstanding, setIsLoadingOutstanding] = useState(false);
  const [showOutstandingModal, setShowOutstandingModal] = useState(false);
  const [outstandingTab, setOutstandingTab] = useState<'accounts' | 'overdue'>('accounts');

  // Fine payment records & member lookup for History & Printable Receipt Archive (mode === 'fin_history')
  const [liveFinePayments, setLiveFinePayments] = useState<FineSummaryRecord[]>([]);
  const [memberDirectory, setMemberDirectory] = useState<
    Array<{
      mbrid: number;
      barcode_nmbr: string;
      name: string;
      full_name: string;
      member_class: string;
      member_degree: string;
      department: string;
    }>
  >([]);
  const [isLoadingFinePayments, setIsLoadingFinePayments] = useState(false);
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<string>('ALL');
  const [historyStartDate, setHistoryStartDate] = useState<string>(`${todayIso.slice(0, 8)}01`);
  const [historyEndDate, setHistoryEndDate] = useState<string>(todayIso);
  const [historySearch, setHistorySearch] = useState('');
  const [historyNotes, setHistoryNotes] = useState('');
  const [previewArchiveDoc, setPreviewArchiveDoc] = useState<FineSummaryArchiveDoc | null>(null);

  // Period Filter State (ทั้งหมด / รายวัน / รายเดือน / รายเทอม / ช่วงวันที่เริ่มต้น-สิ้นสุด)
  const [periodMode, setPeriodMode] = useState<PeriodFilterMode>('all');
  const [filterDailyDate, setFilterDailyDate] = useState<string>(todayIso);
  const [filterMonth, setFilterMonth] = useState<string>(todayIso.slice(0, 7));
  const [filterTermYear, setFilterTermYear] = useState<string>(activeFiscalYear || '2569');
  const [filterTermNo, setFilterTermNo] = useState<'1' | '2'>(() => {
    const m = parseInt(todayIso.slice(5, 7), 10);
    return m >= 5 && m <= 10 ? '1' : '2';
  });
  const [customStartDate, setCustomStartDate] = useState<string>(`${todayIso.slice(0, 8)}01`);
  const [customEndDate, setCustomEndDate] = useState<string>(todayIso);

  // Add / Edit Income / Expense Modal
  const [showEntryModal, setShowEntryModal] = useState<CashFlowType | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [entryItemType, setEntryItemType] = useState<string>(
    masterSettings.expenseCategories?.[0] || EXPENSE_CATEGORIES[0]
  );
  const [entryDate, setEntryDate] = useState(todayIso);
  const [entryDocDate, setEntryDocDate] = useState(todayIso);
  const [entryDocNo, setEntryDocNo] = useState('');
  const [entryCategory, setEntryCategory] = useState<string>(INCOME_CATEGORIES[0]);
  const [entryTitle, setEntryTitle] = useState('');
  const [entryRefNo, setEntryRefNo] = useState('');
  const [entryMethodCode, setEntryMethodCode] = useState<string>('cash');
  const [entryAmount, setEntryAmount] = useState<number>(0);
  const [entryFundId, setEntryFundId] = useState<string>('');
  const [entryNotes, setEntryNotes] = useState('');
  const [entryAttachmentName, setEntryAttachmentName] = useState('');
  const [entryAttachmentMime, setEntryAttachmentMime] = useState('');
  const [entryAttachmentDataUrl, setEntryAttachmentDataUrl] = useState('');
  const [uploadingEntryProof, setUploadingEntryProof] = useState(false);
  const [previewProofEntry, setPreviewProofEntry] = useState<CashFlowEntry | null>(null);
  const [resolvedPreviewProofUrl, setResolvedPreviewProofUrl] = useState<string>('');
  const [loadingPreviewProof, setLoadingPreviewProof] = useState(false);
  const entryFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const raw = String(previewProofEntry?.attachmentDataUrl || '').trim();
    if (!raw) {
      setResolvedPreviewProofUrl('');
      setLoadingPreviewProof(false);
      return;
    }
    if (!isProofStoragePath(raw)) {
      const safeLegacy =
        raw.startsWith('data:image/') ||
        raw.startsWith('data:application/pdf') ||
        raw.startsWith('https://') ||
        raw.startsWith('http://') ||
        raw.startsWith('/api/')
          ? raw
          : '';
      setResolvedPreviewProofUrl(safeLegacy);
      setLoadingPreviewProof(false);
      return;
    }
    setLoadingPreviewProof(true);
    setResolvedPreviewProofUrl('');
    fetchSignedProofUrl(raw, currentOperator || 'staff', 120)
      .then((res) => {
        if (!cancelled) {
          setResolvedPreviewProofUrl(res?.url || '');
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setResolvedPreviewProofUrl('');
          onNotify(err?.message || 'ไม่สามารถเปิดไฟล์หลักฐานจากคลังเก็บไฟล์ได้');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreviewProof(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewProofEntry, currentOperator, onNotify]);

  // Finance Report Settings (live synced from จัดการรายงาน)
  const [financeSettings, setFinanceSettings] = useState<FinanceReportSettings>(() =>
    loadFinanceReportSettingsSync()
  );

  // Daily Cash Closing State
  const [closingDate, setClosingDate] = useState(todayIso);
  const [openingFloat, setOpeningFloat] = useState<number>(() =>
    loadFinanceReportSettingsSync().defaultOpeningFloat
  );
  const [countedDrawerCash, setCountedDrawerCash] = useState<number>(() =>
    loadFinanceReportSettingsSync().defaultOpeningFloat
  );
  const [countedBankTransfer, setCountedBankTransfer] = useState<number>(0);
  const [closingNotes, setClosingNotes] = useState('');

  useEffect(() => {
    let mounted = true;
    loadFinanceReportSettings().then(loaded => {
      if (!mounted) return;
      setFinanceSettings(loaded);
      setOpeningFloat(loaded.defaultOpeningFloat);
    });
    const onSettingsUpdated = () => {
      const latest = loadFinanceReportSettingsSync();
      setFinanceSettings(latest);
      setOpeningFloat(latest.defaultOpeningFloat);
    };
    window.addEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
    return () => {
      mounted = false;
      window.removeEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
    };
  }, []);

  const fetchOutstandingFines = useCallback(async () => {
    setIsLoadingOutstanding(true);
    try {
      const resp = await fetch('/api/fines/outstanding-summary');
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success) {
        setOutstandingSummary(data);
      }
    } catch {
    } finally {
      setIsLoadingOutstanding(false);
    }
  }, []);

  const fetchFinePaymentRecords = useCallback(async () => {
    setIsLoadingFinePayments(true);
    try {
      const resp = await fetch('/api/fines/member-account-payments');
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success && Array.isArray(data.paymentRecords)) {
        setLiveFinePayments(data.paymentRecords);
      }
      if (data?.success && Array.isArray(data.memberDirectory)) {
        setMemberDirectory(data.memberDirectory);
      }
    } catch {
    } finally {
      setIsLoadingFinePayments(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'fin_cashflow') {
      fetchOutstandingFines();
    } else if (mode === 'fin_history') {
      fetchFinePaymentRecords();
    }
  }, [mode, fetchOutstandingFines, fetchFinePaymentRecords]);

  const activeEntries = useMemo(() => cashflow.entries.filter(e => !e.isVoided), [cashflow.entries]);

  const semesterRange = useMemo(
    () => getSemesterRange(filterTermYear, filterTermNo),
    [filterTermYear, filterTermNo]
  );

  const periodLabel = useMemo(() => {
    if (periodMode === 'daily') return `ประจำวันที่ ${filterDailyDate}`;
    if (periodMode === 'monthly') return `ประจำเดือน ${filterMonth}`;
    if (periodMode === 'semester') return semesterRange.label;
    if (periodMode === 'custom') return `ตั้งแต่ ${customStartDate || '...'} ถึง ${customEndDate || '...'}`;
    return 'สะสมทั้งหมด';
  }, [periodMode, filterDailyDate, filterMonth, semesterRange, customStartDate, customEndDate]);

  const getEntryDisplayCategory = useCallback((e: CashFlowEntry) => {
    if (e.type === 'income') {
      return normalizeCashFlowIncomeCategory(e.category, e.title, e.notes);
    }
    return e.category;
  }, []);

  const allCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    if (filterType === 'all' || filterType === 'income') {
      incomeCategoryOptions.forEach(c => set.add(c));
    }
    if (filterType === 'all' || filterType === 'expense') {
      expenseCategoryOptions.forEach(c => set.add(c));
    }
    for (const e of cashflow.entries) {
      if (filterType !== 'all' && e.type !== filterType) continue;
      const normCat = getEntryDisplayCategory(e);
      if (normCat) set.add(normCat);
    }
    return Array.from(set);
  }, [cashflow.entries, filterType, incomeCategoryOptions, expenseCategoryOptions, getEntryDisplayCategory]);

  useEffect(() => {
    if (categoryFilter !== 'ALL' && !allCategoryOptions.includes(categoryFilter)) {
      setCategoryFilter('ALL');
    }
  }, [allCategoryOptions, categoryFilter]);

  const filteredEntries = useMemo(() => {
    return cashflow.entries
      .filter(e => {
        if (filterType !== 'all' && e.type !== filterType) return false;
        const entryCat = getEntryDisplayCategory(e);
        if (categoryFilter !== 'ALL' && entryCat !== categoryFilter) return false;

        const entryDateStr = String(e.date || '').slice(0, 10);
        if (periodMode === 'daily') {
          if (filterDailyDate && entryDateStr !== filterDailyDate) return false;
        } else if (periodMode === 'monthly') {
          if (filterMonth && !entryDateStr.startsWith(filterMonth)) return false;
        } else if (periodMode === 'semester') {
          if (entryDateStr < semesterRange.start || entryDateStr > semesterRange.end) return false;
        } else if (periodMode === 'custom') {
          if (customStartDate && entryDateStr < customStartDate) return false;
          if (customEndDate && entryDateStr > customEndDate) return false;
        }

        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            e.title.toLowerCase().includes(q) ||
            entryCat.toLowerCase().includes(q) ||
            e.referenceNo.toLowerCase().includes(q) ||
            (e.documentNo || '').toLowerCase().includes(q) ||
            (e.recordedBy || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    cashflow.entries,
    filterType,
    categoryFilter,
    periodMode,
    filterDailyDate,
    filterMonth,
    semesterRange,
    customStartDate,
    customEndDate,
    searchQuery,
    getEntryDisplayCategory
  ]);

  const cashFlowSummary = useMemo(() => {
    const source = mode === 'fin_cashflow' ? filteredEntries.filter(e => !e.isVoided) : activeEntries;
    const totalIncome = source.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0);
    const totalExpense = source.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
    return {
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense
    };
  }, [mode, filteredEntries, activeEntries]);

  const fyFunds = useMemo(() => funds.filter(f => f.fiscalYear === activeFiscalYear), [funds, activeFiscalYear]);

  // Expected figures for Daily Closing date — reconciling BOTH Cash-in-Drawer AND Transfer/QR vs Income - Expense that day
  const closingExpected = useMemo(() => {
    const dayEntries = activeEntries.filter(e => String(e.date || '').slice(0, 10) === closingDate);
    const cashIncome = dayEntries
      .filter(e => e.type === 'income' && e.paymentMethod === 'cash')
      .reduce((s, e) => s + e.amount, 0);
    const cashExpense = dayEntries
      .filter(e => e.type === 'expense' && e.paymentMethod === 'cash')
      .reduce((s, e) => s + e.amount, 0);
    const transferIncome = dayEntries
      .filter(e => e.type === 'income' && (e.paymentMethod === 'transfer' || e.paymentMethod === 'qr'))
      .reduce((s, e) => s + e.amount, 0);
    const transferExpense = dayEntries
      .filter(e => e.type === 'expense' && (e.paymentMethod === 'transfer' || e.paymentMethod === 'qr'))
      .reduce((s, e) => s + e.amount, 0);
    const chequeIncome = dayEntries
      .filter(e => e.type === 'income' && e.paymentMethod === 'cheque')
      .reduce((s, e) => s + e.amount, 0);
    const chequeExpense = dayEntries
      .filter(e => e.type === 'expense' && e.paymentMethod === 'cheque')
      .reduce((s, e) => s + e.amount, 0);

    const totalDayIncome = dayEntries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0);
    const totalExpense = dayEntries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0);
    const netCashDay = Number((cashIncome - cashExpense).toFixed(2));
    const expectedDrawer = Number((Number(openingFloat || 0) + cashIncome - cashExpense).toFixed(2));
    const expectedNetTransfer = Number((transferIncome - transferExpense).toFixed(2));
    const cashVariance = Number((Number(countedDrawerCash || 0) - expectedDrawer).toFixed(2));
    const transferVariance = Number((Number(countedBankTransfer || 0) - expectedNetTransfer).toFixed(2));
    const variance = Number((cashVariance + transferVariance).toFixed(2));

    return {
      dayEntries,
      cashIncome,
      cashExpense,
      netCashDay,
      transferIncome,
      transferExpense,
      expectedNetTransfer,
      chequeIncome,
      chequeExpense,
      totalDayIncome,
      totalExpense,
      netDayFlow: Number((totalDayIncome - totalExpense).toFixed(2)),
      expectedDrawer,
      cashVariance,
      transferVariance,
      variance,
      receiptCount: receiptsCountByDate(closingDate)
    };
  }, [activeEntries, closingDate, openingFloat, countedDrawerCash, countedBankTransfer, receiptsCountByDate]);

  // Combine member_account fine payments + other non-duplicate income cashflow entries for History view
  const combinedHistoryRecords = useMemo<FineSummaryRecord[]>(() => {
    const memberByMbrid = new Map<number, (typeof memberDirectory)[number]>();
    const memberByBarcode = new Map<string, (typeof memberDirectory)[number]>();
    for (const m of memberDirectory) {
      if (m.mbrid) memberByMbrid.set(m.mbrid, m);
      if (m.barcode_nmbr) memberByBarcode.set(m.barcode_nmbr.toLowerCase(), m);
    }

    const findMemberForCashflow = (e: CashFlowEntry) => {
      if (e.memberMbrid && memberByMbrid.has(e.memberMbrid)) {
        return memberByMbrid.get(e.memberMbrid);
      }
      if (e.memberBarcode && memberByBarcode.has(e.memberBarcode.toLowerCase())) {
        return memberByBarcode.get(e.memberBarcode.toLowerCase());
      }
      const haystack = `${e.memberName || ''} ${e.title || ''}`.toLowerCase();
      if (!haystack.trim()) return undefined;
      for (const m of memberDirectory) {
        if (m.barcode_nmbr && m.barcode_nmbr.length >= 4 && haystack.includes(m.barcode_nmbr.toLowerCase())) {
          return m;
        }
        if (m.name && m.name.length >= 4 && haystack.includes(m.name.toLowerCase())) {
          return m;
        }
        if (m.full_name && m.full_name.length >= 4 && haystack.includes(m.full_name.toLowerCase())) {
          return m;
        }
      }
      return undefined;
    };

    const seenKeys = new Set<string>();
    const list: FineSummaryRecord[] = liveFinePayments.map(rec => {
      const k = `ma_${rec.mbrid}_${rec.transid}`;
      seenKeys.add(k);
      const matchedMbr = memberByMbrid.get(rec.mbrid) || memberByBarcode.get(String(rec.barcode_nmbr || '').toLowerCase());
      const resolvedDept =
        (rec.department && rec.department !== '-' ? rec.department : '') ||
        matchedMbr?.department ||
        '-';
      return {
        ...rec,
        department: resolvedDept,
        category: normalizeCashFlowIncomeCategory(
          rec.category || incomeCategoryOptions.find(c => /เกินกำหนด|ค้างส่ง/.test(c)) || 'ค่าปรับเกินกำหนด',
          rec.member_name,
          rec.description
        )
      };
    });

    activeEntries
      .filter(e => e.type === 'income')
      .forEach((e, idx) => {
        if (e.linkedMemberAccountKey && seenKeys.has(e.linkedMemberAccountKey)) return;
        const matchedMbr = findMemberForCashflow(e);
        const resolvedDept =
          (matchedMbr?.department && matchedMbr.department !== '-' ? matchedMbr.department : '') ||
          (e.memberDepartment && e.memberDepartment !== '-' ? e.memberDepartment : '') ||
          '-';
        const resolvedBarcode =
          matchedMbr?.barcode_nmbr ||
          (e.memberBarcode && e.memberBarcode !== 'WALKIN' && e.memberBarcode !== '-' ? e.memberBarcode : '') ||
          e.documentNo ||
          e.referenceNo ||
          '-';
        const resolvedName = matchedMbr?.name || e.memberName || e.title;

        list.push({
          mbrid: matchedMbr?.mbrid || e.memberMbrid || 0,
          transid: 900000 + idx,
          barcode_nmbr: resolvedBarcode,
          member_name: resolvedName,
          department: resolvedDept,
          amount: Number(e.amount || 0),
          create_dt: `${e.date} 00:00:00`,
          description: e.notes || e.title,
          category: normalizeCashFlowIncomeCategory(e.category, e.title, e.notes)
        });
      });

    return list;
  }, [liveFinePayments, activeEntries, incomeCategoryOptions, memberDirectory]);

  const historyCategoryOptions = useMemo(() => {
    const set = new Set<string>(incomeCategoryOptions);
    for (const r of combinedHistoryRecords) {
      if (r.category) {
        set.add(normalizeCashFlowIncomeCategory(r.category, r.member_name, r.description));
      }
    }
    return Array.from(set);
  }, [incomeCategoryOptions, combinedHistoryRecords]);

  // Filtered fine/income payment records for History & Printable Receipt Archive
  const filteredFinePaymentsForPeriod = useMemo(() => {
    return combinedHistoryRecords
      .filter(rec => {
        if (historyCategoryFilter !== 'ALL') {
          const recCat = rec.category || '';
          if (recCat !== historyCategoryFilter) return false;
        }
        const dtStr = String(rec.create_dt || '').slice(0, 10);
        if (historyStartDate && dtStr < historyStartDate) return false;
        if (historyEndDate && dtStr > historyEndDate) return false;
        if (historySearch.trim()) {
          const q = historySearch.trim().toLowerCase();
          return (
            rec.member_name.toLowerCase().includes(q) ||
            rec.barcode_nmbr.toLowerCase().includes(q) ||
            rec.department.toLowerCase().includes(q) ||
            (rec.category || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => String(a.create_dt || '').localeCompare(String(b.create_dt || '')));
  }, [combinedHistoryRecords, historyCategoryFilter, historyStartDate, historyEndDate, historySearch]);

  const fineSummaryArchives = useMemo(
    () => (Array.isArray(cashflow.fineSummaryArchives) ? cashflow.fineSummaryArchives : []),
    [cashflow.fineSummaryArchives]
  );

  // Pagination hooks for all tables in CashFlowBudgetModule
  const ledgerPagination = useTablePagination(filteredEntries, 15);
  const closingEntriesPagination = useTablePagination(closingExpected.dayEntries, 10);
  const historyLivePagination = useTablePagination(filteredFinePaymentsForPeriod, 15);
  const historyArchivePagination = useTablePagination(fineSummaryArchives, 10);
  const outstandingMembersPagination = useTablePagination(outstandingSummary?.members || [], 10);
  const outstandingOverduePagination = useTablePagination(outstandingSummary?.overdueBooks || [], 10);

  const selectedEntryMethodObj = useMemo(
    () => dbPaymentMethods.find(m => m.code === entryMethodCode) || dbPaymentMethods[0],
    [dbPaymentMethods, entryMethodCode]
  );

  const resolvedEntryChannel: PaymentChannel = useMemo(
    () => mapPaymentMethodCodeToChannel(selectedEntryMethodObj?.code || entryMethodCode, selectedEntryMethodObj?.label),
    [selectedEntryMethodObj, entryMethodCode]
  );

  const shouldShowAttachmentBox =
    showEntryModal === 'expense' ||
    (showEntryModal === 'income' && (resolvedEntryChannel === 'transfer' || resolvedEntryChannel === 'qr'));

  const openEntryModal = (type: CashFlowType) => {
    setEditingEntryId(null);
    setShowEntryModal(type);
    const today = getTodayIsoDate();
    setEntryDate(today);
    setEntryDocDate(today);
    setEntryDocNo(
      nextRunningNumber(
        type === 'income' ? 'INC' : 'EXP',
        cashflow.entries.map(e => e.documentNo || e.referenceNo),
        activeFiscalYear || '2569'
      )
    );
    const defaultItemType = expenseCategoryOptions[0] || EXPENSE_CATEGORIES[0];
    setEntryItemType(defaultItemType);
    if (type === 'income') {
      const fineCat =
        incomeCategoryOptions.find(c => /เกินกำหนด|ค้างส่ง/.test(c)) ||
        incomeCategoryOptions[0] ||
        'ค่าปรับเกินกำหนด';
      setEntryCategory(fineCat);
      const cashPm = dbPaymentMethods.find(m => mapPaymentMethodCodeToChannel(m.code, m.label) === 'cash');
      setEntryMethodCode(cashPm?.code || dbPaymentMethods[0]?.code || 'cash');
    } else {
      setEntryCategory(defaultItemType);
      const trPm = dbPaymentMethods.find(m => mapPaymentMethodCodeToChannel(m.code, m.label) === 'transfer');
      setEntryMethodCode(trPm?.code || dbPaymentMethods[0]?.code || 'bank_transfer');
    }
    setEntryTitle('');
    setEntryRefNo('');
    setEntryAmount(0);
    setEntryFundId(type === 'expense' ? fyFunds[0]?.id || '' : '');
    setEntryNotes('');
    setEntryAttachmentName('');
    setEntryAttachmentMime('');
    setEntryAttachmentDataUrl('');
  };

  const openEditEntryModal = (entry: CashFlowEntry) => {
    setEditingEntryId(entry.id);
    setShowEntryModal(entry.type);
    setEntryDate(entry.date);
    setEntryDocDate(entry.documentDate || entry.date);
    setEntryDocNo(entry.documentNo || entry.referenceNo || '');
    setEntryItemType(
      entry.itemType || (entry.type === 'expense' ? entry.category : expenseCategoryOptions[0] || EXPENSE_CATEGORIES[0])
    );
    setEntryCategory(getEntryDisplayCategory(entry));
    setEntryTitle(entry.title);
    setEntryRefNo(entry.referenceNo || '');
    const matchedPm =
      dbPaymentMethods.find(m => m.label === entry.paymentMethodLabel) ||
      dbPaymentMethods.find(m => mapPaymentMethodCodeToChannel(m.code, m.label) === entry.paymentMethod) ||
      dbPaymentMethods[0];
    setEntryMethodCode(matchedPm?.code || entry.paymentMethod || 'cash');
    setEntryAmount(entry.amount);
    setEntryFundId(entry.fundId || '');
    setEntryNotes(entry.notes || '');
    setEntryAttachmentName(entry.attachmentName || '');
    setEntryAttachmentMime(entry.attachmentMimeType || '');
    setEntryAttachmentDataUrl(entry.attachmentDataUrl || '');
  };

  const handleEntryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isSupportedProof = file.type === 'application/pdf' || file.type.startsWith('image/');
    if (isSupportedProof) {
      setUploadingEntryProof(true);
      try {
        const prepared = await prepareAcquisitionProofFile(file, 'receipt');
        const uploaded = await uploadPreparedAcquisitionProof(prepared, currentOperator || 'staff');
        const storedPath = uploaded.storagePath || uploaded.dataUrl;
        setEntryAttachmentName(uploaded.fileName || prepared.fileName);
        setEntryAttachmentMime(uploaded.mimeType || prepared.mimeType);
        setEntryAttachmentDataUrl(storedPath);
        const kb = Math.max(1, Math.round((uploaded.sizeBytes ?? prepared.compressedSizeBytes) / 1024));
        onNotify(`อัปโหลดหลักฐาน ${uploaded.fileName || file.name} (${kb} KB) เรียบร้อยแล้ว`);
      } catch (err: any) {
        onNotify(err?.message || 'ไม่สามารถบีบอัดหรืออัปโหลดไฟล์หลักฐานได้');
      } finally {
        setUploadingEntryProof(false);
        if (entryFileInputRef.current) entryFileInputRef.current.value = '';
      }
      return;
    }

    if (file.size > MAX_PROOF_FILE_SIZE_BYTES) {
      onNotify('ขนาดไฟล์แนบเกิน 5 MB กรุณาย่อไฟล์หรือแปลงเป็น PDF/รูปภาพก่อนอัปโหลด');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setEntryAttachmentName(file.name);
      setEntryAttachmentMime(file.type || 'application/octet-stream');
      setEntryAttachmentDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!showEntryModal || !entryTitle.trim() || entryAmount <= 0) {
      onNotify('กรุณากรอกรายละเอียดรายการและจำนวนเงินที่มากกว่า 0');
      return;
    }

    const docNoFinal =
      entryDocNo.trim() ||
      entryRefNo.trim() ||
      `${showEntryModal === 'income' ? 'INC' : 'EXP'}-${Date.now().toString().slice(-6)}`;
    const existingEntry = editingEntryId ? cashflow.entries.find(x => x.id === editingEntryId) : undefined;

    const entryPayload: CashFlowEntry = {
      ...(existingEntry || {}),
      id: editingEntryId || `cf_${Date.now()}`,
      type: showEntryModal,
      date: entryDate,
      documentDate: entryDocDate || entryDate,
      documentNo: docNoFinal,
      category: showEntryModal === 'expense' ? entryItemType || entryCategory : entryCategory,
      itemType: entryItemType || undefined,
      title: entryTitle.trim(),
      referenceNo: entryRefNo.trim() || docNoFinal,
      paymentMethod: resolvedEntryChannel,
      paymentMethodLabel: selectedEntryMethodObj?.label,
      amount: Number(entryAmount),
      fundId: showEntryModal === 'expense' && entryFundId ? entryFundId : undefined,
      attachmentName: entryAttachmentName || undefined,
      attachmentMimeType: entryAttachmentMime || undefined,
      attachmentDataUrl: entryAttachmentDataUrl || undefined,
      recordedBy: existingEntry?.recordedBy || currentOperator,
      notes: entryNotes.trim() || undefined
    };

    if (editingEntryId) {
      onUpdateCashFlowEntry(entryPayload);
      onNotify('แก้ไขรายการรายรับ-รายจ่ายเรียบร้อยแล้ว');
    } else {
      onAddCashFlowEntry(entryPayload);
      onNotify(showEntryModal === 'income' ? 'บันทึกรายรับเรียบร้อยแล้ว' : 'บันทึกรายจ่ายและตัดยอดงบประมาณเรียบร้อยแล้ว');
    }
    setShowEntryModal(null);
    setEditingEntryId(null);
  };

  const handleSyncFinesClick = async () => {
    setIsSyncingFines(true);
    try {
      const [added] = await Promise.all([
        onSyncMemberFinePayments ? onSyncMemberFinePayments() : Promise.resolve(0),
        fetchOutstandingFines()
      ]);
      if (added > 0) {
        onNotify(`ดึงข้อมูลการชำระค่าปรับสมาชิกเข้ารายรับเพิ่ม ${added} รายการ และอัปเดตยอดค้างชำระแล้ว`);
      } else {
        onNotify('อัปเดตยอดค่าปรับค้างชำระและรายรับค่าปรับจากระบบยืม-คืนล่าสุดเรียบร้อยแล้ว');
      }
    } finally {
      setIsSyncingFines(false);
    }
  };

  const handleRecordDailyClosing = () => {
    const absVar = Math.abs(closingExpected.variance);
    if (
      financeSettings.requireNoteOnVariance &&
      absVar > Number(financeSettings.varianceAlertThreshold || 0) &&
      !closingNotes.trim()
    ) {
      onNotify(
        `พบยอดผลต่างปิดรอบ ฿${formatThb(absVar)} กรุณาระบุหมายเหตุชี้แจงก่อนบันทึกปิดรอบตามนโยบายจัดการรายงาน`
      );
      return;
    }
    const record: DailyCashClosing = {
      id: `cls_${Date.now()}`,
      closingDate,
      openingFloat: Number(openingFloat || 0),
      expectedCashIncome: closingExpected.cashIncome,
      expectedCashExpense: closingExpected.cashExpense,
      expectedTransferIncome: closingExpected.transferIncome,
      expectedTransferExpense: closingExpected.transferExpense,
      expectedNetTransfer: closingExpected.expectedNetTransfer,
      expectedExpense: closingExpected.totalExpense,
      countedDrawerCash: Number(countedDrawerCash || 0),
      countedBankTransfer: Number(countedBankTransfer || 0),
      cashVariance: closingExpected.cashVariance,
      transferVariance: closingExpected.transferVariance,
      variance: closingExpected.variance,
      receiptCount: closingExpected.receiptCount,
      closedBy: currentOperator,
      closedAt: new Date().toISOString(),
      notes: closingNotes.trim() || undefined
    };
    onSaveDailyClosing(record);
    onNotify(`บันทึกปิดรอบประจำวันที่ ${closingDate} เรียบร้อย`);
  };

  const handlePrintFineSummaryDoc = (doc: {
    startDate: string;
    endDate: string;
    records: FineSummaryRecord[];
    docNo?: string;
    createdAt?: string;
    categoryFilter?: string;
  }) => {
    const lib = getLibraryHeaderMeta();
    const periodText = formatThaiPeriodLabel(doc.startDate, doc.endDate);
    const printDateText = formatThaiLongDate(getTodayIsoDate());
    const totalFine = doc.records.reduce((s, r) => s + Number(r.amount || 0), 0);
    const catLabel = doc.categoryFilter && doc.categoryFilter !== 'ALL' ? doc.categoryFilter : '';
    const docHeading = getFineSummaryDocHeading(doc.categoryFilter);

    const rowsHtml =
      doc.records.length === 0
        ? `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b;">ไม่พบรายการรับชำระในช่วงเวลาที่เลือก</td></tr>`
        : doc.records
            .map(
              (rec, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td style="text-align:center;font-family:monospace;">${escapeHtml(rec.barcode_nmbr)}</td>
            <td style="text-align:left;">${escapeHtml(rec.member_name)}</td>
            <td style="text-align:center;">${escapeHtml(rec.department || '-')}</td>
            <td style="text-align:center;">${Number.isInteger(rec.amount) ? rec.amount : formatThb(rec.amount)}</td>
            <td style="text-align:center;white-space:nowrap;">${escapeHtml(formatThaiShortDateTime(rec.create_dt))}</td>
          </tr>`
            )
            .join('');

    const fontStack = resolvePdfFontStack(lib.pdfFontFamily);
    const fm = computeDocumentFontMetrics(lib.pdfFontSize);
    const html = `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(docHeading)} (${escapeHtml(periodText)})</title>
${buildPdfGoogleFontsLinks()}
<style>
  @page { size: A4 portrait; margin: 14mm 15mm; }
  body { font-family: ${fontStack}; color: #000; margin: 0; font-size: ${fm.bodyPx}px; line-height: 1.45; }
  .header { text-align: center; margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1.5px solid #cbd5e1; }
  .header img { height: 54px; object-fit: contain; margin-bottom: 6px; }
  .header h1 { font-size: ${Number((19 * fm.scale).toFixed(1))}px; font-weight: 700; margin: 4px 0 4px; color: #0f172a; }
  .header h2 { font-size: ${fm.institutionPx}px; font-weight: 700; margin: 0 0 2px; color: #0f172a; }
  .header .lib-sub { font-size: ${fm.libraryPx}px; font-weight: 600; color: #1d4ed8; margin: 0 0 3px; }
  .header .addr { font-size: ${fm.subPx}px; color: #334155; margin: 1px 0; }
  .meta-row { display: flex; justify-content: space-between; align-items: baseline; margin: 12px 0 8px; font-size: ${fm.reportBodyPx}px; }
  table { width: 100%; border-collapse: collapse; border: 1px solid #000; }
  th, td { border: 1px solid #000; padding: 5px 8px; font-size: ${fm.reportBodyPx}px; }
  th { background: #e8f0f8; font-weight: 700; text-align: center; }
  tfoot td { background: #f8fafc; font-weight: 700; }
  .footer-note { text-align: center; margin-top: 22px; font-size: ${fm.subPx}px; color: #1e293b; line-height: 1.6; }
</style>
</head>
<body>
  <div class="header">
    ${lib.logoUrl ? `<img src="${escapeHtml(lib.logoUrl)}" alt="Logo" />` : ''}
    <h2>${escapeHtml(lib.title)}</h2>
    <p class="lib-sub">${escapeHtml(lib.libraryLine)}</p>
    ${lib.address ? `<p class="addr">${escapeHtml(lib.address)}</p>` : ''}
    ${lib.contactLine ? `<p class="addr">${escapeHtml(lib.contactLine)}</p>` : ''}
    <h1>${escapeHtml(docHeading)}</h1>
  </div>
  <div class="meta-row">
    <div>ช่วงเวลา: ${escapeHtml(periodText)}${catLabel ? ` · หมวดหมู่: ${escapeHtml(catLabel)}` : ''}</div>
    <div>วันที่พิมพ์ : ${escapeHtml(printDateText)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:7%;">ลำดับ</th>
        <th style="width:14%;">รหัสบาร์โค้ด</th>
        <th style="width:27%;">ชื่อสมาชิก / รายการ</th>
        <th style="width:18%;">หน่วยงาน</th>
        <th style="width:11%;">จำนวนเงิน</th>
        <th style="width:23%;">วันที่</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="4" style="text-align:right;">รวมยอดรับชำระทั้งสิ้น (${doc.records.length} รายการ)</td>
        <td style="text-align:center;">${formatThb(totalFine)}</td>
        <td style="text-align:center;">บาท</td>
      </tr>
    </tfoot>
  </table>
  <div class="footer-note">
    <div>${escapeHtml(financeSettings.fineSummaryFooterNote)}</div>
    <div style="margin-top:4px;color:#475569;">ผู้ตรวจสอบ / ผู้อนุมัติ: ${escapeHtml(financeSettings.closingApproverTitle)}</div>
  </div>
</body>
</html>`;
    printHtmlViaHiddenIframe(html);
  };

  const handleSaveCurrentFineSummaryArchive = () => {
    if (filteredFinePaymentsForPeriod.length === 0) {
      onNotify('ไม่พบรายการผู้ชำระในช่วงวันที่ที่เลือกสำหรับจัดเก็บ');
      return;
    }
    const totalAmt = Number(
      filteredFinePaymentsForPeriod.reduce((s, r) => s + Number(r.amount || 0), 0).toFixed(2)
    );
    const docNo = nextRunningNumber(
      financeSettings.fineSummaryPrefix || 'FNS',
      fineSummaryArchives.map(a => a.docNo),
      activeFiscalYear || '2569'
    );
    const periodText = formatThaiPeriodLabel(historyStartDate, historyEndDate);
    const docHeading = getFineSummaryDocHeading(historyCategoryFilter);
    const archiveDoc: FineSummaryArchiveDoc = {
      id: `fna_${Date.now()}`,
      docNo,
      title: `${docHeading} (${periodText})`,
      categoryFilter: historyCategoryFilter !== 'ALL' ? historyCategoryFilter : undefined,
      startDate: historyStartDate,
      endDate: historyEndDate,
      createdAt: new Date().toISOString(),
      createdBy: currentOperator,
      totalAmount: totalAmt,
      recordCount: filteredFinePaymentsForPeriod.length,
      notes: historyNotes.trim() || undefined,
      records: filteredFinePaymentsForPeriod
    };
    onSaveFineSummaryArchive(archiveDoc);
    setHistoryNotes('');
    onNotify(`จัดเก็บเอกสาร ${docHeading} (${docNo}) เรียบร้อยแล้ว`);
  };

  const handleExportFineSummaryExcel = (doc: {
    docNo?: string;
    startDate: string;
    endDate: string;
    records: FineSummaryRecord[];
    categoryFilter?: string;
  }) => {
    const docHeading = getFineSummaryDocHeading(doc.categoryFilter);
    const rows = doc.records.map((r, i) => ({
      ลำดับ: i + 1,
      รหัสบาร์โค้ด: r.barcode_nmbr,
      ชื่อสมาชิก: r.member_name,
      หน่วยงาน: r.department,
      จำนวนเงิน: r.amount,
      วันที่: formatThaiShortDateTime(r.create_dt),
      หมายเหตุ: r.description || '-'
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Income_Summary');
    const safeFileTitle = docHeading.replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(wb, `${safeFileTitle}_${doc.startDate}_${doc.endDate}.xlsx`);
    onNotify(`ส่งออกไฟล์ Excel ${docHeading} เรียบร้อยแล้ว`);
  };

  const handleExportAccounting = (format: 'xlsx' | 'csv') => {
    const ledgerRows = filteredEntries.map(e => ({
      วันที่ทำรายการ: e.date,
      วันที่เอกสาร: e.documentDate || e.date,
      เลขที่เอกสาร: e.documentNo || e.referenceNo,
      ประเภท: e.type === 'income' ? 'รายรับ' : 'รายจ่าย',
      หมวดหมู่บัญชี: getEntryDisplayCategory(e),
      รายละเอียด: e.title,
      เลขที่อ้างอิง: e.referenceNo,
      ช่องทางชำระ:
        e.paymentMethodLabel ||
        (e.paymentMethod === 'cash'
          ? 'เงินสด'
          : e.paymentMethod === 'transfer'
          ? 'โอนธนาคาร'
          : e.paymentMethod === 'qr'
          ? 'QR Payment'
          : 'เช็ค'),
      รายรับ_บาท: e.type === 'income' ? e.amount : 0,
      รายจ่าย_บาท: e.type === 'expense' ? e.amount : 0,
      ไฟล์หลักฐาน: e.attachmentName || '-',
      สถานะ: e.isVoided ? 'ยกเลิก (Void)' : 'ปกติ',
      ผู้บันทึก: e.recordedBy
    }));

    const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsLedger, 'CashFlow_Ledger');

    if (format === 'xlsx') {
      const closingRows = cashflow.closings.map(c => ({
        วันที่ปิดรอบ: c.closingDate,
        เงินทอนตั้งต้น: c.openingFloat,
        รายรับเงินสดตามระบบ: c.expectedCashIncome,
        รายจ่ายเงินสดตามระบบ: c.expectedCashExpense ?? 0,
        รายรับโอน_QRตามระบบ: c.expectedTransferIncome,
        รายจ่ายโอน_QRตามระบบ: c.expectedTransferExpense ?? 0,
        เงินสดนับได้จริง: c.countedDrawerCash,
        ยอดโอน_QRตรวจพบจริง: c.countedBankTransfer,
        ผลต่างเงินสด: c.cashVariance ?? 0,
        ผลต่างโอน_QR: c.transferVariance ?? 0,
        ผลต่างรวม: c.variance,
        จำนวนใบเสร็จ: c.receiptCount,
        ผู้ปิดรอบ: c.closedBy
      }));
      const wsClosing = XLSX.utils.json_to_sheet(closingRows);
      XLSX.utils.book_append_sheet(wb, wsClosing, 'Daily_Closings');
      XLSX.writeFile(wb, `บัญชีรายรับรายจ่ายห้องสมุด_${getTodayIsoDate()}.xlsx`);
    } else {
      XLSX.writeFile(wb, `บัญชีรายรับรายจ่ายห้องสมุด_${getTodayIsoDate()}.csv`, { bookType: 'csv' });
    }
    onNotify(`ส่งออกข้อมูลทางบัญชี (${format.toUpperCase()}) เรียบร้อย`);
  };

  const renderPaymentLabel = (e: CashFlowEntry) => {
    if (e.paymentMethodLabel) return e.paymentMethodLabel;
    if (e.paymentMethod === 'cash') return 'เงินสด';
    if (e.paymentMethod === 'transfer') return 'โอนเงินธนาคาร';
    if (e.paymentMethod === 'qr') return 'QR Payment';
    return 'เช็ค';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {mode === 'fin_cashflow'
              ? 'ควบคุมกระแสเงินสด (รายรับ - รายจ่ายห้องสมุด)'
              : mode === 'fin_daily_closing'
              ? 'สรุปยอดปิดรอบประจำวัน & ส่งออกข้อมูลทางบัญชี'
              : 'ประวัติรายการย้อนหลัง — เอกสารสรุปรายชื่อผู้ชำระค่าปรับ'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'fin_cashflow'
              ? 'บันทึกรายรับ-รายจ่าย พร้อมเลขที่เอกสาร วันที่ แนบหลักฐาน แก้ไข/ลบรายการ และดึงยอดค่าปรับค้างชำระจากระบบยืม-คืน'
              : mode === 'fin_daily_closing'
              ? 'กระทบยอดเงินสดในลิ้นชักและยอดโอน/QR เทียบกับยอดรายรับ-รายจ่ายในวันนั้น พร้อมส่งออกข้อมูลให้ฝ่ายบัญชี'
              : 'ดึงและจัดเก็บเอกสารสรุปรายชื่อผู้ชำระค่าปรับตามช่วงเวลา พร้อมสั่งพิมพ์ใบเสร็จรับเงินค่าปรับค้างส่งขนาด A4'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'fin_cashflow' && (
            <>
              <button
                type="button"
                onClick={handleSyncFinesClick}
                disabled={isSyncingFines || isLoadingOutstanding}
                className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-4 h-4 text-indigo-600 dark:text-indigo-400 ${isSyncingFines || isLoadingOutstanding ? 'animate-spin' : ''}`} />
                <span>ดึงค่าปรับจากระบบยืม-คืน</span>
              </button>
              <button
                type="button"
                onClick={() => openEntryModal('income')}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> บันทึกรายรับ
              </button>
              <button
                type="button"
                onClick={() => openEntryModal('expense')}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" /> บันทึกรายจ่าย
              </button>
            </>
          )}
          {mode !== 'fin_history' && (
            <>
              <button
                type="button"
                onClick={() => handleExportAccounting('xlsx')}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" /> ส่งออก Excel บัญชี
              </button>
              <button
                type="button"
                onClick={() => handleExportAccounting('csv')}
                className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileDown className="w-4 h-4" /> CSV
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip (shown on Cashflow & Daily Closing) */}
      {mode !== 'fin_history' && (
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${mode === 'fin_cashflow' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                รายรับ{mode === 'fin_cashflow' ? ` (${periodLabel})` : 'สะสมทั้งหมด'}
              </div>
              <div className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                ฿{formatThb(cashFlowSummary.totalIncome)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">ค่าปรับเกินกำหนด, ค่าปรับหนังสือหาย/ชำรุด, ค่าสมาชิก, ถ่ายเอกสาร, บริจาค</div>
            </div>
            <TrendingUp className="w-8 h-8 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" />
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                รายจ่าย{mode === 'fin_cashflow' ? ` (${periodLabel})` : 'ดำเนินงานสะสม'}
              </div>
              <div className="mt-1 text-2xl font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                ฿{formatThb(cashFlowSummary.totalExpense)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">จัดซื้อหนังสือ, วารสาร, ซ่อมแซม, วัสดุ</div>
            </div>
            <TrendingDown className="w-8 h-8 text-rose-500/80 shrink-0" />
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">กระแสเงินสดสุทธิคงเหลือ</div>
              <div className={`mt-1 text-2xl font-bold font-mono tabular-nums ${cashFlowSummary.netBalance >= 0 ? 'text-slate-900 dark:text-slate-100' : 'text-rose-700 dark:text-rose-300'}`}>
                ฿{formatThb(cashFlowSummary.netBalance)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">รายรับหักรายจ่ายสุทธิ ({filteredEntries.length} รายการ)</div>
            </div>
            <Wallet className="w-8 h-8 text-slate-400 shrink-0" />
          </div>
          {mode === 'fin_cashflow' && (
            <button
              type="button"
              onClick={() => setShowOutstandingModal(true)}
              className="text-left bg-amber-50/70 dark:bg-amber-950/40 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800/70 p-4 flex items-center justify-between transition cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <span>ค่าปรับค้างชำระ (ระบบยืม-คืน)</span>
                </div>
                <div className="mt-1 text-2xl font-bold text-amber-900 dark:text-amber-200 font-mono tabular-nums">
                  ฿{formatThb(outstandingSummary?.grandTotalPending || 0)}
                </div>
                <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300 truncate">
                  ค้างบัญชี {outstandingSummary?.outstandingMemberCount || 0} คน · เกินกำหนด {outstandingSummary?.overdueBookCount || 0} เล่ม (คลิกดูรายละเอียด)
                </div>
              </div>
              <AlertCircle className="w-8 h-8 text-amber-600 dark:text-amber-400 shrink-0" />
            </button>
          )}
        </div>
      )}

      {/* ====================================================================
          VIEW 1: INCOME & EXPENSE LEDGER (fin_cashflow)
         ==================================================================== */}
      {mode === 'fin_cashflow' && (
        <div className="space-y-4">
          {/* Period & Search Filter Card */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 mr-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" /> ช่วงเวลา:
                </span>
                {(
                  [
                    { id: 'all', label: 'ทั้งหมด' },
                    { id: 'daily', label: 'รายวัน' },
                    { id: 'monthly', label: 'รายเดือน' },
                    { id: 'semester', label: 'รายเทอม' },
                    { id: 'custom', label: 'ระบุวันที่เริ่มต้น-สิ้นสุด' }
                  ] as const
                ).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriodMode(p.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition ${
                      periodMode === p.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'income', 'expense'] as const).map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFilterType(t)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      filterType === t ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {t === 'all' ? 'ทั้งหมด' : t === 'income' ? 'เฉพาะรายรับ' : 'เฉพาะรายจ่าย'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {periodMode === 'daily' && (
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">เลือกวัน:</span>
                    <input
                      type="date"
                      value={filterDailyDate}
                      onChange={e => setFilterDailyDate(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono font-semibold"
                    />
                  </div>
                )}

                {periodMode === 'monthly' && (
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">เลือกเดือน:</span>
                    <input
                      type="month"
                      value={filterMonth}
                      onChange={e => setFilterMonth(e.target.value)}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono font-semibold"
                    />
                  </div>
                )}

                {periodMode === 'semester' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ภาคเรียน:</span>
                    <select
                      value={filterTermNo}
                      onChange={e => setFilterTermNo(e.target.value as '1' | '2')}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold bg-white dark:bg-slate-900"
                    >
                      <option value="1">ภาคเรียนที่ 1 (พ.ค. – ต.ค.)</option>
                      <option value="2">ภาคเรียนที่ 2 (พ.ย. – เม.ย.)</option>
                    </select>
                    <select
                      value={filterTermYear}
                      onChange={e => setFilterTermYear(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono font-bold bg-white dark:bg-slate-900"
                    >
                      {['2567', '2568', '2569', '2570', '2571'].map(y => (
                        <option key={y} value={y}>
                          ปีการศึกษา {y}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-800/70 tabular-nums">
                      {semesterRange.start} ถึง {semesterRange.end}
                    </span>
                  </div>
                )}

                {periodMode === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">เริ่มต้น:</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={e => setCustomStartDate(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                    />
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ถึงวันที่:</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={e => setCustomEndDate(e.target.value)}
                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                    />
                  </div>
                )}

                <select
                  value={categoryFilter}
                  onChange={e => setCategoryFilter(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium"
                >
                  <option value="ALL">หมวดหมู่บัญชี: ทั้งหมด</option>
                  {allCategoryOptions.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="ค้นหารายการ, ชื่อสมาชิก, เลขที่เอกสาร..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            {filteredEntries.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                ไม่พบรายการรายรับ-รายจ่ายในช่วงเวลาหรือเงื่อนไขที่เลือก
              </div>
            ) : (
              <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">วันที่ / วันที่เอกสาร</th>
                      <th className="py-3 px-4">เลขที่เอกสาร / ช่องทาง</th>
                      <th className="py-3 px-4">ประเภท / หมวดบัญชี</th>
                      <th className="py-3 px-4">รายละเอียดรายการ</th>
                      <th className="py-3 px-4 text-right">จำนวนเงิน (฿)</th>
                      <th className="py-3 px-4">หลักฐาน</th>
                      <th className="py-3 px-4">ผู้บันทึก</th>
                      <th className="py-3 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {ledgerPagination.paginatedItems.map(e => (
                      <tr key={e.id} className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/70 ${e.isVoided ? 'opacity-50 line-through' : ''}`}>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          <div className="font-semibold">{e.date}</div>
                          {e.documentDate && e.documentDate !== e.date && (
                            <div className="text-[10px] text-slate-400">เอกสาร: {e.documentDate}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-100">{e.documentNo || e.referenceNo || '-'}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{renderPaymentLabel(e)}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`font-semibold ${e.type === 'income' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                            {e.type === 'income' ? 'รายรับ' : 'รายจ่าย'}
                          </span>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{getEntryDisplayCategory(e)}</div>
                          {e.itemType && e.itemType !== getEntryDisplayCategory(e) && (
                            <div className="text-[10px] text-slate-400">ประเภท: {e.itemType}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          <div>{e.title}</div>
                          {e.notes && <div className="text-[11px] text-slate-400 mt-0.5">{e.notes}</div>}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${e.type === 'income' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                          {e.type === 'income' ? '+' : '-'}{formatThb(e.amount)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {e.attachmentDataUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewProofEntry(e)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 font-semibold text-[11px] cursor-pointer"
                              title={e.attachmentName || 'ดูหลักฐาน'}
                            >
                              <Paperclip className="w-3 h-3" />
                              <span>ดูหลักฐาน</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">{e.recordedBy}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditEntryModal(e)}
                              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="แก้ไขรายการ"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteCashFlowEntry(e.id);
                                onNotify(`ลบรายการ "${e.title}" เรียบร้อยแล้ว`);
                              }}
                              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="ลบรายการ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                totalItems={ledgerPagination.totalItems}
                currentPage={ledgerPagination.currentPage}
                pageSize={ledgerPagination.pageSize}
                onPageChange={ledgerPagination.setCurrentPage}
                onPageSizeChange={ledgerPagination.setPageSize}
              />
              </>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 2: DAILY CASH & TRANSFER RECONCILIATION (fin_daily_closing)
         ==================================================================== */}
      {mode === 'fin_daily_closing' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Daily Reconciliation Form */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-3">
                <div className="flex items-center gap-2">
                  <Calculator className="w-5 h-5 text-slate-800 dark:text-slate-100" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    กระทบยอดเงินสดในลิ้นชักและยอดโอน/QR เทียบรายรับ-รายจ่ายประจำวัน
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={closingDate}
                    onChange={e => setClosingDate(e.target.value)}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCountedDrawerCash(closingExpected.expectedDrawer);
                      setCountedBankTransfer(closingExpected.expectedNetTransfer);
                    }}
                    className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    กรอกตามยอดระบบ
                  </button>
                </div>
              </div>

              {/* Daily Income vs Expense Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs tabular-nums">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">รายรับรวมวันนี้</div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-300 text-base mt-0.5">
                    +฿{formatThb(closingExpected.totalDayIncome)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">รายจ่ายรวมวันนี้</div>
                  <div className="font-mono font-bold text-rose-600 dark:text-rose-400 text-base mt-0.5">
                    -฿{formatThb(closingExpected.totalExpense)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">สุทธิรายรับ - รายจ่ายวันนี้</div>
                  <div className={`font-mono font-bold text-base mt-0.5 ${closingExpected.netDayFlow >= 0 ? 'text-slate-900 dark:text-slate-100' : 'text-rose-700 dark:text-rose-300'}`}>
                    ฿{formatThb(closingExpected.netDayFlow)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">จำนวนรายการ / ใบเสร็จ</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-slate-100 text-base mt-0.5">
                    {closingExpected.dayEntries.length} รายการ · {closingExpected.receiptCount} ใบเสร็จ
                  </div>
                </div>
              </div>

              {/* Side-by-side Channel Reconciliation Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* 1. Cash Drawer Reconciliation */}
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/30 dark:bg-emerald-950/40 p-4 space-y-3">
                  <div className="font-bold text-emerald-900 dark:text-emerald-200 border-b border-emerald-200 dark:border-emerald-800/70 pb-2 flex items-center justify-between">
                    <span>1. กระทบยอดเงินสดในลิ้นชัก</span>
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">Cash Drawer</span>
                  </div>
                  <div className="space-y-1.5 tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">เงินทอนตั้งต้นลิ้นชัก</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={openingFloat}
                        onChange={e => setOpeningFloat(Number(e.target.value))}
                        className="w-32 px-2.5 py-1 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md font-mono text-right font-bold"
                      />
                    </div>
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                      <span>(+) รายรับเงินสดในวันนั้น</span>
                      <span className="font-mono font-bold">+฿{formatThb(closingExpected.cashIncome)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                      <span>(-) รายจ่ายเงินสดในวันนั้น</span>
                      <span className="font-mono font-bold">-฿{formatThb(closingExpected.cashExpense)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-emerald-200 dark:border-emerald-800/70 font-bold text-slate-900 dark:text-slate-100">
                      <span>(=) เงินสดควรมีในลิ้นชัก (ตามระบบ)</span>
                      <span className="font-mono text-sm">฿{formatThb(closingExpected.expectedDrawer)}</span>
                    </div>
                  </div>
                  <div className="pt-1">
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เงินสดที่นับได้จริงในลิ้นชัก (฿)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={countedDrawerCash}
                      onChange={e => setCountedDrawerCash(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-emerald-300 dark:border-emerald-700/80 bg-white dark:bg-slate-900 rounded-lg font-mono text-right font-bold text-sm"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ผลต่างเงินสดในลิ้นชัก:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        closingExpected.cashVariance === 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {closingExpected.cashVariance === 0
                        ? '฿0.00 (ตรงตามยอด)'
                        : `${closingExpected.cashVariance > 0 ? '+' : ''}${formatThb(closingExpected.cashVariance)} บาท`}
                    </span>
                  </div>
                </div>

                {/* 2. Transfer / QR Reconciliation */}
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/30 dark:bg-indigo-950/40 p-4 space-y-3">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200 border-b border-indigo-200 dark:border-indigo-800/70 pb-2 flex items-center justify-between">
                    <span>2. กระทบยอดเงินโอน / QR Payment</span>
                    <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">Bank / QR</span>
                  </div>
                  <div className="space-y-1.5 tabular-nums">
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                      <span>(+) รายรับโอน/QR ในวันนั้น</span>
                      <span className="font-mono font-bold">+฿{formatThb(closingExpected.transferIncome)}</span>
                    </div>
                    <div className="flex items-center justify-between text-rose-600 dark:text-rose-400">
                      <span>(-) รายจ่ายโอน/QR ในวันนั้น</span>
                      <span className="font-mono font-bold">-฿{formatThb(closingExpected.transferExpense)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-indigo-200 dark:border-indigo-800/70 font-bold text-slate-900 dark:text-slate-100">
                      <span>(=) ยอดสุทธิโอน/QR (ตามระบบ)</span>
                      <span className="font-mono text-sm">฿{formatThb(closingExpected.expectedNetTransfer)}</span>
                    </div>
                  </div>
                  <div className="pt-1">
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ยอดโอน/QR ที่ตรวจสอบได้จริงจากธนาคาร (฿)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={countedBankTransfer}
                      onChange={e => setCountedBankTransfer(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-indigo-300 dark:border-indigo-700/80 bg-white dark:bg-slate-900 rounded-lg font-mono text-right font-bold text-sm"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">ผลต่างยอดโอน / QR:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        closingExpected.transferVariance === 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {closingExpected.transferVariance === 0
                        ? '฿0.00 (ตรงตามยอด)'
                        : `${closingExpected.transferVariance > 0 ? '+' : ''}${formatThb(closingExpected.transferVariance)} บาท`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Combined Variance + Confirm Closing */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs">
                <div>
                  <span className="text-slate-600 dark:text-slate-300 font-medium">ผลต่างรวมจากการกระทบยอด (Total Variance): </span>
                  <span
                    className={`font-mono font-bold text-sm tabular-nums ${
                      closingExpected.variance === 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {closingExpected.variance === 0
                      ? '฿0.00 (ตรงกันครบถ้วนทั้งเงินสดและโอน/QR)'
                      : `${closingExpected.variance > 0 ? '+' : ''}${formatThb(closingExpected.variance)} บาท`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRecordDailyClosing}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4" /> ยืนยันปิดรอบประจำวัน
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุการปิดรอบ</label>
                <input
                  type="text"
                  value={closingNotes}
                  onChange={e => setClosingNotes(e.target.value)}
                  placeholder="ระบุเหตุผลกรณีมีเงินขาด/เกิน หรือหมายเหตุส่งเวร"
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>

              {/* Daily Entries Reference Table */}
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-xs font-bold text-slate-700 dark:text-slate-200">
                  รายการรายรับ - รายจ่ายประจำวันที่ {closingDate} ({closingExpected.dayEntries.length} รายการ)
                </div>
                {closingExpected.dayEntries.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    ยังไม่มีรายการรายรับ-รายจ่ายในวันที่ {closingDate}
                  </div>
                ) : (
                  <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50/70 dark:bg-slate-800/60 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700/80">
                        <tr>
                          <th className="py-2 px-3">เลขที่เอกสาร</th>
                          <th className="py-2 px-3">ประเภท</th>
                          <th className="py-2 px-3">รายการ</th>
                          <th className="py-2 px-3">ช่องทาง</th>
                          <th className="py-2 px-3 text-right">จำนวนเงิน (฿)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {closingEntriesPagination.paginatedItems.map(e => (
                          <tr key={e.id}>
                            <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{e.documentNo || e.referenceNo}</td>
                            <td className={`py-2 px-3 font-semibold ${e.type === 'income' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                              {e.type === 'income' ? 'รายรับ' : 'รายจ่าย'}
                            </td>
                            <td className="py-2 px-3 text-slate-800 dark:text-slate-100">{e.title}</td>
                            <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{renderPaymentLabel(e)}</td>
                            <td className={`py-2 px-3 text-right font-mono font-bold ${e.type === 'income' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                              {e.type === 'income' ? '+' : '-'}{formatThb(e.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    totalItems={closingEntriesPagination.totalItems}
                    currentPage={closingEntriesPagination.currentPage}
                    pageSize={closingEntriesPagination.pageSize}
                    onPageChange={closingEntriesPagination.setCurrentPage}
                    onPageSizeChange={closingEntriesPagination.setPageSize}
                  />
                  </>
                )}
              </div>
            </div>

            {/* Right: Recent Closings History */}
            <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-200">
                ประวัติการปิดรอบประจำวัน ({cashflow.closings.length} รอบ)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                {cashflow.closings.map(c => (
                  <div key={c.id} className="p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{c.closingDate}</span>
                      <div className="flex items-center gap-2">
                        <span className={`font-mono font-semibold tabular-nums ${c.variance === 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                          ผลต่าง ฿{formatThb(c.variance)}
                        </span>
                        {onDeleteDailyClosing && (
                          <button
                            type="button"
                            onClick={() => onDeleteDailyClosing(c.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            title="ลบประวัติปิดรอบนี้"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 font-mono tabular-nums text-[11px]">
                      เงินสดนับจริง ฿{formatThb(c.countedDrawerCash)} · โอน/QR ฿{formatThb(c.countedBankTransfer)}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums text-[11px]">
                      รายรับสด ฿{formatThb(c.expectedCashIncome)} · รายรับโอน ฿{formatThb(c.expectedTransferIncome)} · รายจ่าย ฿{formatThb(c.expectedExpense)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      ปิดรอบโดย {c.closedBy} {c.notes ? `· ${c.notes}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 3: FINE PAYMENT HISTORY & PRINTABLE ARCHIVE (fin_history)
         ==================================================================== */}
      {mode === 'fin_history' && (
        <div className="space-y-6">
          {/* Top Card: Pull & Archive Fine Payers Summary Document */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>จัดทำและจัดเก็บเอกสารสรุปรายชื่อผู้ชำระค่าปรับ (ใบเสร็จรับเงินค่าปรับค้างส่ง)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  เลือกช่วงเวลาเพื่อดึงรายชื่อผู้ชำระค่าปรับจากฐานข้อมูลสมาชิก สามารถสั่งพิมพ์ขนาด A4 หรือบันทึกจัดเก็บเป็นเอกสารย้อนหลัง
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={fetchFinePaymentRecords}
                  disabled={isLoadingFinePayments}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 ${isLoadingFinePayments ? 'animate-spin' : ''}`} />
                  <span>รีเฟรชข้อมูล</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleExportFineSummaryExcel({
                      startDate: historyStartDate,
                      endDate: historyEndDate,
                      records: filteredFinePaymentsForPeriod,
                      categoryFilter: historyCategoryFilter
                    })
                  }
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handlePrintFineSummaryDoc({
                      startDate: historyStartDate,
                      endDate: historyEndDate,
                      records: filteredFinePaymentsForPeriod,
                      categoryFilter: historyCategoryFilter
                    })
                  }
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์เอกสารสรุปรายรับ (A4)</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveCurrentFineSummaryArchive}
                  className="px-3.5 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>บันทึกจัดเก็บเอกสาร</span>
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4">
              {/* Filter Bar — หมวดหมู่บัญชี (รายรับ) placed immediately BEFORE วันที่เริ่มต้น */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมวดหมู่บัญชี (รายรับ)</label>
                  <select
                    value={historyCategoryFilter}
                    onChange={e => setHistoryCategoryFilter(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">ทั้งหมดทุกหมวดหมู่บัญชี</option>
                    {historyCategoryOptions.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่เริ่มต้น</label>
                  <input
                    type="date"
                    value={historyStartDate}
                    onChange={e => setHistoryStartDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ถึงวันที่</label>
                  <input
                    type="date"
                    value={historyEndDate}
                    onChange={e => setHistoryEndDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ค้นหาชื่อสมาชิก / รหัส / หน่วยงาน</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={e => setHistorySearch(e.target.value)}
                      placeholder="กรองรายชื่อผู้ชำระ..."
                      className="w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุจัดเก็บ</label>
                  <input
                    type="text"
                    value={historyNotes}
                    onChange={e => setHistoryNotes(e.target.value)}
                    placeholder="เช่น รอบสัปดาห์ที่ 1"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>

              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold text-slate-700 dark:text-slate-200">
                  <span>
                    ชื่อเอกสาร:{' '}
                    <span className="text-indigo-700 dark:text-indigo-300 font-bold">
                      {getFineSummaryDocHeading(historyCategoryFilter)}
                    </span>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    ช่วงเวลา:{' '}
                    <span className="text-slate-900 dark:text-slate-100">
                      {formatThaiPeriodLabel(historyStartDate, historyEndDate)}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-4 tabular-nums">
                  <span>
                    จำนวนผู้ชำระ: <strong className="text-slate-900 dark:text-slate-100">{filteredFinePaymentsForPeriod.length} รายการ</strong>
                  </span>
                  <span>
                    ยอดรวม:{' '}
                    <strong className="text-emerald-700 dark:text-emerald-300 font-mono text-sm">
                      ฿{formatThb(filteredFinePaymentsForPeriod.reduce((s, r) => s + r.amount, 0))}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Live Table Matching Printable Receipt Columns */}
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#e8f0f8] dark:bg-slate-800 border-b border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-14">ลำดับ</th>
                        <th className="py-2.5 px-3 text-center">รหัสบาร์โค้ด</th>
                        <th className="py-2.5 px-3">ชื่อสมาชิก / รายการ</th>
                        <th className="py-2.5 px-3 text-center">หน่วยงาน</th>
                        <th className="py-2.5 px-3 text-center">หมวดหมู่บัญชี</th>
                        <th className="py-2.5 px-3 text-center">จำนวนเงิน</th>
                        <th className="py-2.5 px-3 text-center">วันที่</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {filteredFinePaymentsForPeriod.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-400">
                            ไม่พบรายการรับชำระในช่วงวันที่ {historyStartDate} ถึง {historyEndDate}
                          </td>
                        </tr>
                      ) : (
                        historyLivePagination.paginatedItems.map((rec, idx) => {
                          const rowNo = (historyLivePagination.currentPage - 1) * historyLivePagination.pageSize + idx + 1;
                          return (
                            <tr key={`${rec.mbrid}_${rec.transid}_${rowNo}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                              <td className="py-2 px-3 text-center text-slate-600 dark:text-slate-300">{rowNo}</td>
                              <td className="py-2 px-3 text-center font-mono text-slate-800 dark:text-slate-100">{rec.barcode_nmbr}</td>
                              <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">{rec.member_name}</td>
                              <td className="py-2 px-3 text-center text-slate-700 dark:text-slate-200">{rec.department}</td>
                              <td className="py-2 px-3 text-center text-slate-600 dark:text-slate-300">{rec.category || '-'}</td>
                              <td className="py-2 px-3 text-center font-mono font-bold text-slate-900 dark:text-slate-100">
                                {Number.isInteger(rec.amount) ? rec.amount : formatThb(rec.amount)}
                              </td>
                              <td className="py-2 px-3 text-center text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {formatThaiShortDateTime(rec.create_dt)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={historyLivePagination.totalItems}
                  currentPage={historyLivePagination.currentPage}
                  pageSize={historyLivePagination.pageSize}
                  onPageChange={historyLivePagination.setCurrentPage}
                  onPageSizeChange={historyLivePagination.setPageSize}
                />
              </div>
            </div>
          </div>

          {/* Bottom Card: Archived Fine Summary Documents */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>เอกสารสรุปรายชื่อผู้ชำระค่าปรับที่จัดเก็บไว้ย้อนหลัง ({fineSummaryArchives.length} ฉบับ)</span>
              </h3>
            </div>
            {fineSummaryArchives.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                ยังไม่มีเอกสารสรุปรายชื่อผู้ชำระค่าปรับที่จัดเก็บไว้ — เลือกช่วงวันที่ด้านบนแล้วกด "บันทึกจัดเก็บเอกสาร"
              </div>
            ) : (
              <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 font-semibold">
                      <th className="py-3 px-4">เลขที่เอกสาร</th>
                      <th className="py-3 px-4">ชื่อเอกสาร / ช่วงเวลา</th>
                      <th className="py-3 px-4 text-center">จำนวนรายการ</th>
                      <th className="py-3 px-4 text-right">ยอดรวมค่าปรับ (฿)</th>
                      <th className="py-3 px-4">ผู้จัดเก็บ / วันที่บันทึก</th>
                      <th className="py-3 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {historyArchivePagination.paginatedItems.map(doc => (
                      <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                        <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">{doc.docNo}</td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{doc.title}</div>
                          {doc.notes && <div className="text-[11px] text-slate-500 dark:text-slate-400">{doc.notes}</div>}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold text-slate-700 dark:text-slate-200">{doc.recordCount}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          ฿{formatThb(doc.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <div>{doc.createdBy}</div>
                          <div className="text-[11px] text-slate-400">{formatThaiShortDateTime(doc.createdAt)}</div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewArchiveDoc(doc)}
                              className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> ดู
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintFineSummaryDoc(doc)}
                              className="px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" /> พิมพ์
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportFineSummaryExcel(doc)}
                              className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                              title="ส่งออก Excel"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteFineSummaryArchive(doc.id);
                                onNotify(`ลบเอกสาร ${doc.docNo} เรียบร้อยแล้ว`);
                              }}
                              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="ลบเอกสาร"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                totalItems={historyArchivePagination.totalItems}
                currentPage={historyArchivePagination.currentPage}
                pageSize={historyArchivePagination.pageSize}
                onPageChange={historyArchivePagination.setCurrentPage}
                onPageSizeChange={historyArchivePagination.setPageSize}
                itemLabel="ฉบับ"
              />
              </>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: ADD / EDIT CASHFLOW ENTRY (with Document No, Date, DB Payment Channel, Attachment)
         ==================================================================== */}
      {showEntryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-xl w-full shadow-xl my-6">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingEntryId
                  ? showEntryModal === 'income'
                    ? 'แก้ไขรายการรายรับห้องสมุด'
                    : 'แก้ไขรายการรายจ่ายห้องสมุด'
                  : showEntryModal === 'income'
                  ? 'บันทึกรายรับห้องสมุด'
                  : 'บันทึกรายจ่ายดำเนินงานห้องสมุด'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowEntryModal(null);
                  setEditingEntryId(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEntry} className="p-6 space-y-4 text-xs">
              {/* Row 1: Transaction Date, Document Date, Document No */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่ทำรายการ *</label>
                  <input
                    type="date"
                    required
                    value={entryDate}
                    onChange={e => setEntryDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่เอกสาร *</label>
                  <input
                    type="date"
                    required
                    value={entryDocDate}
                    onChange={e => setEntryDocDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่เอกสาร / ใบสำคัญ</label>
                  <input
                    type="text"
                    value={entryDocNo}
                    onChange={e => setEntryDocNo(e.target.value)}
                    placeholder="เช่น INC-2569-0001"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
              </div>

              {/* Row 2: Payment Channel (from DB) + Item Type (from System Admin Expense Categories) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ช่องทางการชำระ (จากฐานข้อมูล)</label>
                  <select
                    value={entryMethodCode}
                    onChange={e => setEntryMethodCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                  >
                    {dbPaymentMethods.map(pm => (
                      <option key={pm.id || pm.code} value={pm.code}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ประเภทรายการ (จากการตั้งค่าประเภทค่าใช้จ่าย)
                  </label>
                  <select
                    value={entryItemType}
                    onChange={e => {
                      const val = e.target.value;
                      setEntryItemType(val);
                      if (showEntryModal === 'expense') {
                        setEntryCategory(val);
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold bg-white dark:bg-slate-900"
                  >
                    {Array.from(
                      new Set([
                        ...expenseCategoryOptions,
                        ...(entryItemType ? [entryItemType] : [])
                      ])
                    ).map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {showEntryModal === 'income' ? (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมวดหมู่บัญชี (รายรับ)</label>
                  <select
                    value={entryCategory}
                    onChange={e => setEntryCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    {Array.from(
                      new Set([
                        ...incomeCategoryOptions,
                        ...(entryCategory ? [entryCategory] : [])
                      ])
                    ).map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หักจากวงเงินงบประมาณ (ถ้ามี)</label>
                  <select
                    value={entryFundId}
                    onChange={e => setEntryFundId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="">ไม่หักจากงบประมาณประจำปี (เงินสดย่อย/อื่นๆ)</option>
                    {fyFunds.map(f => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รายละเอียดรายการ *</label>
                <input
                  type="text"
                  required
                  value={entryTitle}
                  onChange={e => setEntryTitle(e.target.value)}
                  placeholder={
                    showEntryModal === 'income'
                      ? 'เช่น รับชำระค่าปรับเกินกำหนด หรือ ค่าถ่ายเอกสาร'
                      : 'เช่น ค่าบอกรับวารสาร หรือ ค่าวัสดุซ่อมหนังสือ'
                  }
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนเงิน (฿) *</label>
                  <input
                    type="number"
                    required
                    min={0.01}
                    step="0.01"
                    value={entryAmount}
                    onChange={e => setEntryAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุเพิ่มเติม</label>
                  <input
                    type="text"
                    value={entryNotes}
                    onChange={e => setEntryNotes(e.target.value)}
                    placeholder="รายละเอียดเพิ่มเติม (ถ้ามี)"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>

              {/* Proof / Receipt Attachment Box (for Expense OR Transfer/QR Income) */}
              {shouldShowAttachmentBox && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-300 dark:border-slate-600 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        {showEntryModal === 'expense'
                          ? 'แนบหลักฐานการจ่ายเงิน / ใบเสร็จรับเงิน'
                          : 'แนบสลิปหลักฐานการรับโอนเงิน / QR Payment'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        รองรับไฟล์ภาพ (JPG, PNG, WEBP) และ PDF ขนาดไม่เกิน 5 MB
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={uploadingEntryProof}
                      onClick={() => entryFileInputRef.current?.click()}
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-wait"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingEntryProof ? 'กำลังอัปโหลด...' : 'เลือกไฟล์แนบ'}</span>
                    </button>
                    <input
                      ref={entryFileInputRef}
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={handleEntryFileUpload}
                      className="hidden"
                    />
                  </div>
                  {entryAttachmentName && (
                    <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-3 py-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Paperclip className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{entryAttachmentName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEntryAttachmentName('');
                          setEntryAttachmentMime('');
                          setEntryAttachmentDataUrl('');
                        }}
                        className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 font-semibold text-[11px] cursor-pointer"
                      >
                        ลบไฟล์
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowEntryModal(null);
                    setEditingEntryId(null);
                  }}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 text-white rounded-lg font-semibold cursor-pointer ${
                    showEntryModal === 'income' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {editingEntryId ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: OUTSTANDING UNPAID FINES FROM CIRCULATION SYSTEM
         ==================================================================== */}
      {showOutstandingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-amber-950 dark:text-amber-200">
                  ยอดค่าปรับค้างชำระจากระบบยืม-คืน
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  ข้อมูลเรียลไทม์จากบัญชีสมาชิก (member_account) และหนังสือที่เกินกำหนดคืนในระบบยืม-คืน
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchOutstandingFines}
                  disabled={isLoadingOutstanding}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOutstanding ? 'animate-spin' : ''}`} />
                  <span>อัปเดต</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowOutstandingModal(false)}
                  className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/45 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOutstandingTab('accounts')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    outstandingTab === 'accounts'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  ยอดค้างในบัญชีสมาชิก ({outstandingSummary?.outstandingMemberCount || 0} คน · ฿
                  {formatThb(outstandingSummary?.totalOutstandingAccount || 0)})
                </button>
                <button
                  type="button"
                  onClick={() => setOutstandingTab('overdue')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    outstandingTab === 'overdue'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  หนังสือเกินกำหนดยังไม่คืน ({outstandingSummary?.overdueBookCount || 0} เล่ม · ประมาณการ ฿
                  {formatThb(outstandingSummary?.totalOverdueEstimated || 0)})
                </button>
              </div>
              <div className="text-xs font-bold text-rose-700 dark:text-rose-300 font-mono">
                รวมทั้งหมด ฿{formatThb(outstandingSummary?.grandTotalPending || 0)}
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              {outstandingTab === 'accounts' ? (
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-12">#</th>
                        <th className="py-2.5 px-3">รหัสบาร์โค้ด</th>
                        <th className="py-2.5 px-3">ชื่อสมาชิก</th>
                        <th className="py-2.5 px-3">ระดับชั้น / หน่วยงาน</th>
                        <th className="py-2.5 px-3">รายการล่าสุด</th>
                        <th className="py-2.5 px-3 text-right">ยอดค้างชำระ (฿)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {(outstandingSummary?.members || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-400">
                            ไม่พบสมาชิกที่มียอดค่าปรับค้างชำระในบัญชี
                          </td>
                        </tr>
                      ) : (
                        outstandingMembersPagination.paginatedItems.map((m, idx) => {
                          const rowNo = (outstandingMembersPagination.currentPage - 1) * outstandingMembersPagination.pageSize + idx + 1;
                          return (
                            <tr key={`${m.mbrid}_${rowNo}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                              <td className="py-2 px-3 text-center text-slate-500 dark:text-slate-400">{rowNo}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-700 dark:text-slate-200">{m.barcode_nmbr}</td>
                              <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">{m.member_name}</td>
                              <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{m.department}</td>
                              <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{m.last_description}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                                ฿{formatThb(m.outstanding_amount)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                  <TablePagination
                    totalItems={outstandingMembersPagination.totalItems}
                    currentPage={outstandingMembersPagination.currentPage}
                    pageSize={outstandingMembersPagination.pageSize}
                    onPageChange={outstandingMembersPagination.setCurrentPage}
                    onPageSizeChange={outstandingMembersPagination.setPageSize}
                    itemLabel="คน"
                  />
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-12">#</th>
                        <th className="py-2.5 px-3">บาร์โค้ดหนังสือ</th>
                        <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                        <th className="py-2.5 px-3">ผู้ยืม</th>
                        <th className="py-2.5 px-3 text-center">กำหนดคืน</th>
                        <th className="py-2.5 px-3 text-center">เกินกำหนด</th>
                        <th className="py-2.5 px-3 text-right">ประมาณการค่าปรับ (฿)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {(outstandingSummary?.overdueBooks || []).length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-400">
                            ไม่พบหนังสือที่เกินกำหนดคืนในขณะนี้
                          </td>
                        </tr>
                      ) : (
                        outstandingOverduePagination.paginatedItems.map((b, idx) => {
                          const rowNo = (outstandingOverduePagination.currentPage - 1) * outstandingOverduePagination.pageSize + idx + 1;
                          return (
                            <tr key={`${b.book_id}_${rowNo}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                              <td className="py-2 px-3 text-center text-slate-500 dark:text-slate-400">{rowNo}</td>
                              <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-200">{b.barcode}</td>
                              <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">{b.title}</td>
                              <td className="py-2 px-3 text-slate-700 dark:text-slate-200">{b.borrower_name}</td>
                              <td className="py-2 px-3 text-center font-mono text-slate-600 dark:text-slate-300">{b.due_date}</td>
                              <td className="py-2 px-3 text-center font-bold text-rose-600 dark:text-rose-400">{b.overdue_days} วัน</td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-amber-800 dark:text-amber-300">
                                ฿{formatThb(b.estimated_fine)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                  <TablePagination
                    totalItems={outstandingOverduePagination.totalItems}
                    currentPage={outstandingOverduePagination.currentPage}
                    pageSize={outstandingOverduePagination.pageSize}
                    onPageChange={outstandingOverduePagination.setCurrentPage}
                    onPageSizeChange={outstandingOverduePagination.setPageSize}
                    itemLabel="เล่ม"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: PREVIEW PROOF ATTACHMENT ON CASHFLOW ENTRY
         ==================================================================== */}
      {previewProofEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  หลักฐานประกอบ: {previewProofEntry.documentNo || previewProofEntry.referenceNo} — {previewProofEntry.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{previewProofEntry.attachmentName}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {resolvedPreviewProofUrl && (
                  <a
                    href={resolvedPreviewProofUrl}
                    download={previewProofEntry.attachmentName || `${previewProofEntry.documentNo || previewProofEntry.id}`}
                    target={isProofStoragePath(previewProofEntry.attachmentDataUrl) ? '_blank' : undefined}
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> ดาวน์โหลด
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewProofEntry(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4 flex-1 overflow-auto bg-slate-100 dark:bg-slate-800 flex items-center justify-center min-h-[380px]">
              {loadingPreviewProof ? (
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  กำลังโหลดไฟล์หลักฐานอย่างปลอดภัย...
                </div>
              ) : resolvedPreviewProofUrl && previewProofEntry.attachmentMimeType === 'application/pdf' ? (
                <iframe
                  src={resolvedPreviewProofUrl}
                  title={previewProofEntry.attachmentName || 'proof'}
                  className="w-full h-[68vh] rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
                />
              ) : resolvedPreviewProofUrl ? (
                <img
                  src={resolvedPreviewProofUrl}
                  alt={previewProofEntry.attachmentName || 'proof'}
                  className="max-w-full max-h-[68vh] rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-sm"
                />
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  ไม่พบไฟล์หลักฐาน หรือไฟล์หมดอายุการเข้าถึง
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL: PREVIEW ARCHIVED FINE SUMMARY RECEIPT (A4 Sheet Preview)
         ==================================================================== */}
      {previewArchiveDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{previewArchiveDoc.docNo} — {previewArchiveDoc.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  บันทึกโดย {previewArchiveDoc.createdBy} · {previewArchiveDoc.recordCount} รายการ · รวม ฿{formatThb(previewArchiveDoc.totalAmount)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintFineSummaryDoc(previewArchiveDoc)}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> พิมพ์เอกสาร (A4)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewArchiveDoc(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-6 flex-1 overflow-auto bg-slate-100 dark:bg-slate-800">
              {(() => {
                const lib = getLibraryHeaderMeta();
                const previewHeading = getFineSummaryDocHeading(previewArchiveDoc.categoryFilter);
                const previewCatLabel =
                  previewArchiveDoc.categoryFilter && previewArchiveDoc.categoryFilter !== 'ALL'
                    ? previewArchiveDoc.categoryFilter
                    : '';
                return (
                  <div className="bg-white border border-slate-300 shadow-sm max-w-[780px] mx-auto p-8 text-slate-900 space-y-4">
                    <div className="text-center space-y-1">
                      {lib.logoUrl && (
                        <img src={lib.logoUrl} alt="Logo" className="h-14 mx-auto object-contain mb-1" />
                      )}
                      <h4 className="text-lg font-bold text-slate-900">{previewHeading}</h4>
                      <div className="text-sm font-bold text-slate-900">{lib.title}</div>
                      <div className="text-xs text-slate-600">{lib.address}</div>
                    </div>
                    <div className="flex justify-between text-xs pt-2 text-slate-800">
                      <div>
                        ช่วงเวลา: {formatThaiPeriodLabel(previewArchiveDoc.startDate, previewArchiveDoc.endDate)}
                        {previewCatLabel ? ` · หมวดหมู่: ${previewCatLabel}` : ''}
                      </div>
                      <div>วันที่พิมพ์ : {formatThaiLongDate(getTodayIsoDate())}</div>
                    </div>
                    <table className="w-full border-collapse border border-slate-800 text-xs tabular-nums text-slate-900">
                      <thead>
                        <tr className="bg-[#e8f0f8]">
                          <th className="border border-slate-800 py-1.5 px-2 text-center w-12">ลำดับ</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-center">รหัสบาร์โค้ด</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-center">ชื่อสมาชิก / รายการ</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-center">หน่วยงาน</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-center">จำนวนเงิน</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-center">วันที่</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewArchiveDoc.records.map((rec, i) => (
                          <tr key={`${rec.mbrid}_${rec.transid}_${i}`}>
                            <td className="border border-slate-800 py-1 px-2 text-center">{i + 1}</td>
                            <td className="border border-slate-800 py-1 px-2 text-center font-mono">
                              {rec.barcode_nmbr || '-'}
                            </td>
                            <td className="border border-slate-800 py-1 px-2 text-left">{rec.member_name}</td>
                            <td className="border border-slate-800 py-1 px-2 text-center">{rec.department || '-'}</td>
                            <td className="border border-slate-800 py-1 px-2 text-center font-semibold">
                              {Number.isInteger(rec.amount) ? rec.amount : formatThb(rec.amount)}
                            </td>
                            <td className="border border-slate-800 py-1 px-2 text-center whitespace-nowrap">
                              {formatThaiShortDateTime(rec.create_dt)}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50 font-bold">
                          <td colSpan={4} className="border border-slate-800 py-1.5 px-2 text-right">
                            รวมยอดรับชำระทั้งสิ้น ({previewArchiveDoc.recordCount} รายการ)
                          </td>
                          <td className="border border-slate-800 py-1.5 px-2 text-center font-mono">
                            {formatThb(previewArchiveDoc.totalAmount)}
                          </td>
                          <td className="border border-slate-800 py-1.5 px-2 text-center">บาท</td>
                        </tr>
                      </tbody>
                    </table>
                    <div className="pt-4 text-center text-[11px] text-slate-600 space-y-0.5">
                      <div>ใบสรุปรายรับฉบับนี้ออกโดยระบบบัญชีรายการรับเงินค่าปรับห้องสมุดอัตโนมัติ</div>
                      <div>( กรุณาเก็บเอกสารนี้ไว้เป็นหลักฐานการรับเงิน )</div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
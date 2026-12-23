import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldAlert,
  CheckCircle2,
  X,
  Search,
  Ban,
  Percent,
  BookOpen,
  Trash2,
  FileText,
  AlertCircle,
  Loader2,
  Pencil,
  Mail,
  Clock
} from 'lucide-react';
import {
  BillingNoticeBookItem,
  BillingNoticeInvoice,
  BillingPosState,
  BillingReasonType,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  FinancialReceipt,
  INCOME_CATEGORIES,
  ProcurementMasterSettings,
  ReceiptLineItem,
  formatThb,
  getTodayIsoDate,
  nextRunningNumber,
  normalizeIncomeCategoryList
} from '../../types/acquisitionFinance';
import {
  NOTICE_TEMPLATE_META,
  addDaysIso,
  buildBillingEnvelopeHtml,
  buildBillingNoticeA4Html,
  buildOfficialReceiptA4Html,
  printBillingEnvelope,
  printBillingNoticeA4,
  printBillingNoticeWithEnvelope,
  printOfficialReceiptA4
} from './billingNoticePrint';
import {
  buildConsolidatedLostNoticeItems,
  buildReceiptItemsFromNotice,
  getNoticeDisplayTypeLabel
} from '../../utils/lostBookBillingRules';
import {
  FINANCE_REPORT_SETTINGS_EVENT,
  FinanceReportSettings,
  loadFinanceReportSettings,
  loadFinanceReportSettingsSync
} from '../../types/financeReportSettings';
import { subscribeLibrarySync } from '../../utils/crossTabSync';
import { TablePagination, useTablePagination } from './TablePagination';
import { Overdue14BatchNoticePanel } from './Overdue14BatchNoticePanel';

interface BillingPosModuleProps {
  mode: 'pos_notices' | 'pos_overdue_14' | 'pos_receipts' | 'pos_void_waiver';
  billing: BillingPosState;
  masterSettings?: ProcurementMasterSettings;
  activeFiscalYear: string;
  currentOperator: string;
  onCreateNotice: (notice: BillingNoticeInvoice) => Promise<BillingNoticeInvoice | null | boolean> | void;
  onUpdateNotice: (notice: BillingNoticeInvoice) => Promise<boolean> | void;
  onDeleteNotice: (noticeId: string) => Promise<boolean> | void;
  onSyncBackendFines: (notices: BillingNoticeInvoice[]) => void;
  onReconcilePaidNotices?: () => Promise<number>;
  onIssueReceipt: (receipt: FinancialReceipt, noticeId?: string, backendFineId?: string) => Promise<boolean> | void;
  onUpdateReceipt?: (receipt: FinancialReceipt) => Promise<boolean> | void;
  onDeleteReceipt?: (receiptId: string) => Promise<boolean> | void;
  onWaiveNotice: (noticeId: string, waiveAmount: number, reason: string, approvedBy: string) => Promise<boolean> | void;
  onVoidReceipt: (receiptId: string, reason: string, approvedBy: string) => Promise<boolean> | void;
  onNavigateToReceipts: () => void;
  onOpenMemberProfile?: (target: { mbrid?: number; barcode?: string; name?: string }) => void | Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const REASON_LABELS: Record<BillingReasonType, string> = {
  overdue_fine: 'ค่าปรับเกินกำหนดคืน',
  overdue_14_warning: 'ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน',
  damaged_lost: 'ค่าชดใช้หนังสือชำรุด / สูญหาย',
  membership_fee: 'ค่าสมัคร / ต่ออายุสมาชิก',
  printing_service: 'ค่าถ่ายเอกสาร / พิมพ์งาน',
  other: 'ค่าบริการห้องสมุดอื่นๆ'
};

interface MemberBillingCandidate {
  mbrid: number;
  barcode_nmbr: string;
  full_name: string;
  member_class: string;
  fine_balance: number;
  charge_count: number;
  has_lost_or_damaged: boolean;
  incident_subtype: 'lost' | 'damaged' | null;
  overdue_count: number;
  overdue_estimated: number;
  latest_charge_desc: string;
  latest_charge_dt: string;
  suggested_reason_type: BillingReasonType;
  priority: number;
}

interface MemberAccountRecord {
  transid: number;
  create_dt: string;
  transaction_type_cd: string;
  transaction_type_description: string;
  amount: number;
  description: string;
}

interface MemberBillingDetail {
  member: {
    mbrid: number;
    barcode_nmbr: string;
    full_name: string;
    member_class: string;
  };
  fineBalance: number;
  accounts: MemberAccountRecord[];
  detectedReasonType: BillingReasonType;
  detectedIncidentSubtype: 'lost' | 'damaged';
  lostDamagedBooks: BillingNoticeBookItem[];
  overdueBooks: BillingNoticeBookItem[];
  activeBooks: BillingNoticeBookItem[];
  overdueDays: number;
  overdueFineAmount: number;
  bookReplacementAmount: number;
  processingFee: number;
  suggestedTotalAmount: number;
}

export const BillingPosModule: React.FC<BillingPosModuleProps> = ({
  mode,
  billing,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  activeFiscalYear,
  currentOperator,
  onCreateNotice,
  onUpdateNotice,
  onDeleteNotice,
  onSyncBackendFines,
  onReconcilePaidNotices,
  onIssueReceipt,
  onUpdateReceipt,
  onDeleteReceipt,
  onWaiveNotice,
  onVoidReceipt,
  onNavigateToReceipts,
  onOpenMemberProfile,
  onNotify
}) => {
  const [noticesSubTab, setNoticesSubTab] = useState<'list' | 'overdue14'>(
    mode === 'pos_overdue_14' ? 'overdue14' : 'list'
  );

  useEffect(() => {
    if (mode === 'pos_overdue_14') {
      setNoticesSubTab('overdue14');
    } else if (mode === 'pos_notices') {
      setNoticesSubTab('list');
    }
  }, [mode]);

  const isNoticesMode = mode === 'pos_notices' || mode === 'pos_overdue_14';

  const incomeAccountCategories = useMemo(
    () =>
      normalizeIncomeCategoryList(
        masterSettings.accountCategories?.length > 0
          ? masterSettings.accountCategories
          : [...INCOME_CATEGORIES]
      ),
    [masterSettings.accountCategories]
  );

  const pickAccountCategoryForReason = useCallback(
    (reason: BillingReasonType): string => {
      if (reason === 'overdue_14_warning') {
        return 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด';
      }
      if (reason === 'damaged_lost') {
        return (
          incomeAccountCategories.find(c => /หาย|ชำรุด|ชดใช้/.test(c)) ||
          'ค่าปรับหนังสือหาย/ชำรุด'
        );
      }
      if (reason === 'overdue_fine') {
        return (
          incomeAccountCategories.find(c => /ค้างส่ง|เกินกำหนด/.test(c) && !/หาย|ชำรุด/.test(c)) ||
          incomeAccountCategories.find(c => /ปรับ/.test(c) && !/หาย|ชำรุด/.test(c)) ||
          'ค่าปรับเกินกำหนด'
        );
      }
      if (reason === 'membership_fee') {
        return incomeAccountCategories.find(c => /สมาชิก/.test(c)) || incomeAccountCategories[0] || 'ค่าสมัครและต่ออายุสมาชิก';
      }
      if (reason === 'printing_service') {
        return (
          incomeAccountCategories.find(c => /ถ่ายเอกสาร|พิมพ์|สแกน/.test(c)) ||
          incomeAccountCategories[0] ||
          'ค่าถ่ายเอกสาร/พิมพ์งาน'
        );
      }
      return (
        incomeAccountCategories.find(c => /อื่น|เบ็ดเตล็ด|บริจาค|ดำเนินการ/.test(c)) ||
        incomeAccountCategories[incomeAccountCategories.length - 1] ||
        incomeAccountCategories[0] ||
        'รายได้เบ็ดเตล็ดอื่นๆ'
      );
    },
    [incomeAccountCategories]
  );

  const inferReasonTypeFromAccountCategory = useCallback(
    (category: string, detail: MemberBillingDetail | null): BillingReasonType => {
      const c = String(category || '');
      if (/หาย|ชำรุด|ชดใช้/.test(c)) return 'damaged_lost';
      if (/ปรับ/.test(c)) {
        return detail?.detectedReasonType === 'damaged_lost' ? 'damaged_lost' : 'overdue_fine';
      }
      if (/สมาชิก/.test(c)) return 'membership_fee';
      if (/ถ่ายเอกสาร|พิมพ์|สแกน/.test(c)) return 'printing_service';
      return 'other';
    },
    []
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [receiptSearchQuery, setReceiptSearchQuery] = useState('');
  const [receiptCategoryFilter, setReceiptCategoryFilter] = useState('');
  const [isSyncingFines, setIsSyncingFines] = useState(false);
  const [memberCandidates, setMemberCandidates] = useState<MemberBillingCandidate[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [selectedCandidateMbrid, setSelectedCandidateMbrid] = useState<string>('');
  const [isLoadingMemberDetail, setIsLoadingMemberDetail] = useState(false);
  const [memberDetail, setMemberDetail] = useState<MemberBillingDetail | null>(null);

  // Create / Edit Notice Modal
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [deletingNoticeTarget, setDeletingNoticeTarget] = useState<BillingNoticeInvoice | null>(null);
  const [deletingReceiptTarget, setDeletingReceiptTarget] = useState<FinancialReceipt | null>(null);
  const [noticeMemberMbrid, setNoticeMemberMbrid] = useState<number | undefined>(undefined);
  const [noticeMemberCode, setNoticeMemberCode] = useState('');
  const [noticeMemberName, setNoticeMemberName] = useState('');
  const [noticeMemberClass, setNoticeMemberClass] = useState('');
  const [noticeAccountCategory, setNoticeAccountCategory] = useState<string>(
    incomeAccountCategories[0] || INCOME_CATEGORIES[0]
  );
  const [noticeReasonType, setNoticeReasonType] = useState<BillingReasonType>('overdue_fine');
  const [noticeIncidentSubtype, setNoticeIncidentSubtype] = useState<'lost' | 'damaged'>('lost');
  const [noticeBooks, setNoticeBooks] = useState<BillingNoticeBookItem[]>([]);
  const [noticeOverdueDays, setNoticeOverdueDays] = useState<number>(0);
  const [noticeOverdueFineAmount, setNoticeOverdueFineAmount] = useState<number>(0);
  const [noticeProcessingFee, setNoticeProcessingFee] = useState<number>(0);
  const [noticeLibrarianName, setNoticeLibrarianName] = useState<string>(currentOperator || 'บรรณารักษ์ห้องสมุด');
  const [noticeServiceQty, setNoticeServiceQty] = useState<number>(1);
  const [noticeServiceUnitPrice, setNoticeServiceUnitPrice] = useState<number>(5);
  const [noticeServiceUnitLabel, setNoticeServiceUnitLabel] = useState<string>('แผ่น');
  const [noticeMembershipPeriod, setNoticeMembershipPeriod] = useState<string>(`ปีการศึกษา ${activeFiscalYear}`);
  const [noticeBookTitle, setNoticeBookTitle] = useState('');
  const [noticeDesc, setNoticeDesc] = useState('');
  const [financeSettings, setFinanceSettings] = useState<FinanceReportSettings>(() =>
    loadFinanceReportSettingsSync()
  );

  useEffect(() => {
    let mounted = true;
    const refreshSettings = (forceRefresh = false) => {
      loadFinanceReportSettings({ forceRefresh }).then(loaded => {
        if (mounted) setFinanceSettings(loaded);
      });
    };
    refreshSettings(true);
    const onSettingsUpdated = () => {
      setFinanceSettings(loadFinanceReportSettingsSync());
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'iab_finance_report_settings') {
        setFinanceSettings(loadFinanceReportSettingsSync());
      }
    };
    window.addEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
    window.addEventListener('storage', onStorage);
    const unsubCrossTab = subscribeLibrarySync((topic) => {
      if (topic === 'finance_settings') refreshSettings(true);
    });
    return () => {
      mounted = false;
      window.removeEventListener(FINANCE_REPORT_SETTINGS_EVENT, onSettingsUpdated);
      window.removeEventListener('storage', onStorage);
      unsubCrossTab();
    };
  }, []);

  const [noticeAmount, setNoticeAmount] = useState(20);
  const [noticeDueDate, setNoticeDueDate] = useState(() =>
    addDaysIso(getTodayIsoDate(), loadFinanceReportSettingsSync().defaultDueDays)
  );

  // Print Modal (Notice + Envelope or Receipt)
  const [printingNotice, setPrintingNotice] = useState<BillingNoticeInvoice | null>(null);
  const [noticePreviewTab, setNoticePreviewTab] = useState<'notice' | 'envelope'>('notice');
  const [printingReceipt, setPrintingReceipt] = useState<FinancialReceipt | null>(null);

  // POS Checkout State
  const [selectedNoticeId, setSelectedNoticeId] = useState<string>('');
  const [selectedPosMemberMbrid, setSelectedPosMemberMbrid] = useState<string>('');
  const [isLoadingPosMember, setIsLoadingPosMember] = useState(false);
  const [posPayerName, setPosPayerName] = useState('');
  const [posPayerCode, setPosPayerCode] = useState('');
  const [posPayerClass, setPosPayerClass] = useState('');
  const [posAccountCategory, setPosAccountCategory] = useState('');
  const [posMethod, setPosMethod] = useState<'cash' | 'transfer' | 'qr'>('cash');
  const [posFormat, setPosFormat] = useState<'paper' | 'e_receipt'>('e_receipt');
  const [posItems, setPosItems] = useState<ReceiptLineItem[]>([{ description: '', amount: 0 }]);

  // Retroactive Edit Receipt Modal State
  const [editingReceipt, setEditingReceipt] = useState<FinancialReceipt | null>(null);
  const [editRcpNo, setEditRcpNo] = useState('');
  const [editRcpDate, setEditRcpDate] = useState('');
  const [editRcpPayerName, setEditRcpPayerName] = useState('');
  const [editRcpPayerCode, setEditRcpPayerCode] = useState('');
  const [editRcpPayerClass, setEditRcpPayerClass] = useState('');
  const [editRcpCategory, setEditRcpCategory] = useState('');
  const [editRcpMethod, setEditRcpMethod] = useState<'cash' | 'transfer' | 'qr'>('cash');
  const [editRcpFormat, setEditRcpFormat] = useState<'paper' | 'e_receipt'>('e_receipt');
  const [editRcpIssuedBy, setEditRcpIssuedBy] = useState('');
  const [editRcpNotes, setEditRcpNotes] = useState('');
  const [editRcpItems, setEditRcpItems] = useState<ReceiptLineItem[]>([]);

  // Void / Waiver Modal
  const [waiveTarget, setWaiveTarget] = useState<BillingNoticeInvoice | null>(null);
  const [waiveAmount, setWaiveAmount] = useState(0);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiveApprover, setWaiveApprover] = useState('อ.ฟารีดา อับดุลเลาะ');

  const [voidTarget, setVoidTarget] = useState<FinancialReceipt | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidApprover, setVoidApprover] = useState('อ.ฟารีดา อับดุลเลาะ');


  const fetchMemberCandidates = useCallback(async () => {
    try {
      const resp = await fetch('/api/fines/member-billing-candidates');
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success && Array.isArray(data.candidates)) {
        setMemberCandidates(data.candidates);
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchMemberCandidates();
    const handleMemberAccountUpdated = () => {
      fetchMemberCandidates();
    };
    window.addEventListener('iab-member-account-updated', handleMemberAccountUpdated);
    return () => {
      window.removeEventListener('iab-member-account-updated', handleMemberAccountUpdated);
    };
  }, [fetchMemberCandidates]);

  const recalcDamagedLostTotal = useCallback(
    (books: BillingNoticeBookItem[], overdueFine: number, procFee: number) => {
      const bookSum = books.reduce((s, b) => s + Number(b.price || 0), 0);
      return Number((bookSum + Number(overdueFine || 0) + Number(procFee || 0)).toFixed(2));
    },
    []
  );

  const applyReasonTypeDefaults = useCallback(
    (nextReason: BillingReasonType, detail: MemberBillingDetail | null) => {
      setNoticeReasonType(nextReason);
      const today = getTodayIsoDate();
      if (nextReason === 'damaged_lost') {
        const fee = Number(financeSettings.defaultProcessingFee ?? 50);
        const dueDays = Number(financeSettings.defaultDueDays || 14);
        setNoticeProcessingFee(fee);
        setNoticeDueDate(addDaysIso(today, dueDays));
        const booksToUse =
          detail && detail.lostDamagedBooks.length > 0
            ? detail.lostDamagedBooks
            : detail && detail.overdueBooks.length > 0
            ? detail.overdueBooks
            : noticeBooks;
        const subtype = detail?.detectedIncidentSubtype || noticeIncidentSubtype || 'lost';
        setNoticeIncidentSubtype(subtype);
        if (booksToUse.length > 0) {
          setNoticeBooks(booksToUse);
          setNoticeBookTitle(booksToUse.map(b => b.title).join(', '));
        }
        const ovDays = detail
          ? detail.overdueDays
          : booksToUse.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
        const ovFine = detail
          ? detail.overdueFineAmount
          : booksToUse.reduce((s, b) => s + Number(b.overdueFine || 0), 0);
        setNoticeOverdueDays(ovDays);
        setNoticeOverdueFineAmount(ovFine);
        const total = recalcDamagedLostTotal(booksToUse, ovFine, fee);
        setNoticeAmount(total > 0 ? total : detail?.fineBalance || fee);
        setNoticeDesc(
          `${subtype === 'lost' ? 'แจ้งหนังสือหาย' : 'แจ้งหนังสือชำรุด'} ${Math.max(1, booksToUse.length)} เล่ม${
            ovDays > 0 ? ` + ค่าปรับเกินกำหนด ${ovDays} วัน` : ''
          }${fee > 0 ? ` + ค่าดำเนินการ ${fee} บาท` : ''}`
        );
      } else if (nextReason === 'overdue_14_warning') {
        const fee = Number(financeSettings.defaultProcessingFee ?? 50);
        const dueDays = Number(financeSettings.defaultDueDays || 14);
        setNoticeAccountCategory('ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด');
        setNoticeProcessingFee(fee);
        setNoticeDueDate(addDaysIso(today, dueDays));
        const booksToUse =
          detail && detail.overdueBooks.length > 0
            ? detail.overdueBooks
            : detail && detail.activeBooks.length > 0
            ? detail.activeBooks
            : detail && detail.lostDamagedBooks.length > 0
            ? detail.lostDamagedBooks
            : noticeBooks;
        if (booksToUse.length > 0) {
          setNoticeBooks(booksToUse);
          setNoticeBookTitle(booksToUse.map(b => b.title).join(', '));
        }
        const ovDays = detail
          ? detail.overdueDays || booksToUse.reduce((s, b) => s + Number(b.overdueDays || 0), 0)
          : booksToUse.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
        const ovFine = detail
          ? detail.overdueFineAmount || booksToUse.reduce((s, b) => s + Number(b.overdueFine || 0), 0)
          : booksToUse.reduce((s, b) => s + Number(b.overdueFine || 0), 0);
        setNoticeOverdueDays(ovDays);
        setNoticeOverdueFineAmount(ovFine);
        const total = recalcDamagedLostTotal(booksToUse, ovFine, fee);
        setNoticeAmount(total > 0 ? total : fee);
        setNoticeDesc(
          `แจ้งส่งคืนหนังสือเกินกำหนด 14 วัน ${Math.max(1, booksToUse.length)} เล่ม${
            ovDays > 0 ? ` (เกินกำหนด ${ovDays} วัน)` : ''
          }`
        );
      } else if (nextReason === 'overdue_fine') {
        // กรณีค่าปรับเกินกำหนด ไม่ต้องมีค่าดำเนินการ
        setNoticeProcessingFee(0);
        setNoticeDueDate(addDaysIso(today, Number(financeSettings.defaultDueDays || 14)));
        const booksToUse =
          detail && detail.overdueBooks.length > 0
            ? detail.overdueBooks
            : detail && detail.activeBooks.length > 0
            ? detail.activeBooks
            : [];
        setNoticeBooks(booksToUse);
        if (booksToUse.length > 0) {
          setNoticeBookTitle(booksToUse.map(b => b.title).join(', '));
        }
        const ovDays = detail ? detail.overdueDays : noticeOverdueDays;
        const ovFine = detail
          ? detail.overdueFineAmount > 0
            ? detail.overdueFineAmount
            : Math.max(0, detail.fineBalance)
          : noticeOverdueFineAmount;
        setNoticeOverdueDays(ovDays);
        setNoticeOverdueFineAmount(ovFine);
        setNoticeAmount(ovFine > 0 ? ovFine : detail?.fineBalance || 20);
        setNoticeDesc(
          ovDays > 0
            ? `ค่าปรับค้างส่งเกินกำหนด ${ovDays} วัน`
            : detail?.accounts?.[0]?.description || 'ค่าปรับค้างส่งหนังสือเกินกำหนดคืน'
        );
      } else if (nextReason === 'membership_fee') {
        setNoticeProcessingFee(0);
        setNoticeBooks([]);
        setNoticeDueDate(addDaysIso(today, 14));
        const amt = detail && detail.fineBalance > 0 ? detail.fineBalance : 50;
        setNoticeAmount(amt);
        setNoticeDesc(`ค่าธรรมเนียมสมัคร / ต่ออายุสมาชิกห้องสมุด (${noticeMembershipPeriod})`);
      } else if (nextReason === 'printing_service') {
        setNoticeProcessingFee(0);
        setNoticeBooks([]);
        setNoticeDueDate(addDaysIso(today, 14));
        const amt = detail && detail.fineBalance > 0 ? detail.fineBalance : Number((noticeServiceQty * noticeServiceUnitPrice).toFixed(2));
        setNoticeAmount(amt);
        setNoticeDesc(`ค่าบริการถ่ายเอกสาร / พิมพ์งานสารสนเทศ`);
      } else {
        setNoticeProcessingFee(0);
        setNoticeBooks([]);
        setNoticeDueDate(addDaysIso(today, 14));
        setNoticeAmount(detail && detail.fineBalance > 0 ? detail.fineBalance : 20);
        setNoticeDesc(detail?.accounts?.[0]?.description || 'ค่าบริการห้องสมุดอื่นๆ');
      }
    },
    [
      financeSettings.defaultDueDays,
      financeSettings.defaultProcessingFee,
      noticeBooks,
      noticeIncidentSubtype,
      noticeMembershipPeriod,
      noticeOverdueDays,
      noticeOverdueFineAmount,
      noticeServiceQty,
      noticeServiceUnitPrice,
      recalcDamagedLostTotal
    ]
  );

  const handleSelectMemberCandidate = async (mbridStr: string) => {
    setSelectedCandidateMbrid(mbridStr);
    if (!mbridStr) {
      setMemberDetail(null);
      setNoticeMemberMbrid(undefined);
      return;
    }
    const cand = memberCandidates.find(c => String(c.mbrid) === mbridStr);
    if (cand) {
      setNoticeMemberMbrid(cand.mbrid);
      setNoticeMemberCode(cand.barcode_nmbr);
      setNoticeMemberName(cand.full_name);
      setNoticeMemberClass(cand.member_class || '');
    }

    setIsLoadingMemberDetail(true);
    try {
      const resp = await fetch(`/api/fines/member-billing-detail/${encodeURIComponent(mbridStr)}`);
      const data = await resp.json();
      if (resp.ok && data?.success) {
        const detail: MemberBillingDetail = {
          member: data.member,
          fineBalance: Number(data.fineBalance || 0),
          accounts: Array.isArray(data.accounts) ? data.accounts : [],
          detectedReasonType: data.detectedReasonType || 'overdue_fine',
          detectedIncidentSubtype: data.detectedIncidentSubtype || 'lost',
          lostDamagedBooks: Array.isArray(data.lostDamagedBooks) ? data.lostDamagedBooks : [],
          overdueBooks: Array.isArray(data.overdueBooks) ? data.overdueBooks : [],
          activeBooks: Array.isArray(data.activeBooks) ? data.activeBooks : [],
          overdueDays: Number(data.overdueDays || 0),
          overdueFineAmount: Number(data.overdueFineAmount || 0),
          bookReplacementAmount: Number(data.bookReplacementAmount || 0),
          processingFee: Number(data.processingFee || 0),
          suggestedTotalAmount: Number(data.suggestedTotalAmount || 0)
        };
        setMemberDetail(detail);
        setNoticeMemberMbrid(detail.member.mbrid);
        setNoticeMemberCode(detail.member.barcode_nmbr);
        setNoticeMemberName(detail.member.full_name);
        setNoticeMemberClass(detail.member.member_class || '');
        setNoticeAccountCategory(pickAccountCategoryForReason(detail.detectedReasonType));
        applyReasonTypeDefaults(detail.detectedReasonType, detail);
      }
    } catch {
      onNotify('ไม่สามารถดึงข้อมูลค่าปรับของสมาชิกได้');
    } finally {
      setIsLoadingMemberDetail(false);
    }
  };

  const handlePullCirculationFines = async () => {
    setIsSyncingFines(true);
    try {
      const reconciledCount = onReconcilePaidNotices ? await onReconcilePaidNotices() : 0;
      const [resp, candResp, payResp] = await Promise.all([
        fetch('/api/fines'),
        fetch('/api/fines/member-billing-candidates').catch(() => null),
        fetch('/api/fines/member-account-payments').catch(() => null)
      ]);
      const data = await resp.json();
      if (!resp.ok || !data?.success || !Array.isArray(data.fines)) {
        onNotify('ไม่สามารถดึงข้อมูลค่าปรับจากระบบยืม-คืนได้');
        return;
      }
      const candJson = candResp && candResp.ok ? await candResp.json().catch(() => null) : null;
      const liveCandidates: MemberBillingCandidate[] =
        candJson?.success && Array.isArray(candJson.candidates) ? candJson.candidates : memberCandidates;
      if (candJson?.success && Array.isArray(candJson.candidates)) {
        setMemberCandidates(candJson.candidates);
      }
      const payJson = payResp && payResp.ok ? await payResp.json().catch(() => null) : null;
      const paidMemberKeys = new Set<string>();
      for (const p of Array.isArray(payJson?.entries) ? payJson.entries : []) {
        if (p?.memberMbrid) paidMemberKeys.add(String(p.memberMbrid).trim().toLowerCase());
        if (p?.memberBarcode) paidMemberKeys.add(String(p.memberBarcode).trim().toLowerCase());
        if (p?.memberName) paidMemberKeys.add(String(p.memberName).trim().toLowerCase());
      }
      const knownMemberKeys = new Set<string>();
      const owingMemberKeys = new Set<string>();
      for (const c of liveCandidates) {
        knownMemberKeys.add(String(c.mbrid).trim().toLowerCase());
        if (c.barcode_nmbr) knownMemberKeys.add(c.barcode_nmbr.trim().toLowerCase());
        if (c.full_name) knownMemberKeys.add(c.full_name.trim().toLowerCase());
        if (Number(c.fine_balance || 0) > 0.009) {
          owingMemberKeys.add(String(c.mbrid).trim().toLowerCase());
          if (c.barcode_nmbr) owingMemberKeys.add(c.barcode_nmbr.trim().toLowerCase());
          if (c.full_name) owingMemberKeys.add(c.full_name.trim().toLowerCase());
        }
      }

      const existingBackendIds = new Set(billing.notices.map(n => n.backendFineId).filter(Boolean));
      const activeLostNotices = billing.notices.filter(
        n => n && n.reasonType === 'damaged_lost' && n.status !== 'voided'
      );
      const unpaidFines = (Array.isArray(data?.fines) ? data.fines : []).filter((f: any) => {
        if (f.status !== 'unpaid' || existingBackendIds.has(f.id)) return false;
        // Overdue fines from lost/damaged book reports are ALWAYS consolidated inside the LIB-* damaged_lost notice —
        // never create a separate INV-* overdue notice for them!
        const fineIdStr = String(f.id || '').trim();
        const fineNoteStr = String(f.note || '').trim();
        if (
          fineIdStr.startsWith('fine_lost_') ||
          /แจ้งหนังสือหาย|แจ้งหนังสือชำรุด/.test(fineNoteStr)
        ) {
          return false;
        }
        const bIdKey = String(f.borrower_id || '').trim().toLowerCase();
        const mKey = String(f.member_key || '').trim().toLowerCase();
        const bNameKey = String(f.borrower_name || '').trim().toLowerCase();
        const candidateKeys = [bIdKey, mKey, bNameKey].filter(Boolean);

        // Also skip if an existing LIB-* damaged_lost notice for this member already includes this book or overdue amount
        const fBarcode = String(f.barcode || '').trim().toLowerCase();
        const fTitle = String(f.title || f.book_title || '').trim().toLowerCase();
        const coveredByLostNotice = activeLostNotices.some(n => {
          const nKeys = [
            n.memberMbrid ? String(n.memberMbrid).trim().toLowerCase() : '',
            String(n.memberBarcode || '').trim().toLowerCase(),
            String(n.memberName || '').trim().toLowerCase()
          ].filter(Boolean);
          const sameMember = candidateKeys.some(k => nKeys.includes(k));
          if (!sameMember) return false;
          const nBooks = Array.isArray(n.books) ? n.books : [];
          if (
            fBarcode &&
            fBarcode !== '-' &&
            nBooks.some(b => String(b.barcode || '').trim().toLowerCase() === fBarcode)
          ) {
            return true;
          }
          if (
            fTitle &&
            nBooks.some(b => {
              const bt = String(b.title || '').trim().toLowerCase();
              return bt && (bt === fTitle || bt.includes(fTitle) || fTitle.includes(bt));
            })
          ) {
            return true;
          }
          return false;
        });
        if (coveredByLostNotice) return false;

        const isOwing = candidateKeys.some(k => owingMemberKeys.has(k));
        const isKnownMember = candidateKeys.some(k => knownMemberKeys.has(k));
        const hasPaidHistory = candidateKeys.some(k => paidMemberKeys.has(k));
        // Skip legacy member_fines item if member exists in authoritative member list (or paid history) and currently owes 0
        if ((isKnownMember || hasPaidHistory) && !isOwing) {
          return false;
        }
        return true;
      });
      const existingNums = billing.notices.map(n => n.noticeNo);
      const today = getTodayIsoDate();
      const created: BillingNoticeInvoice[] = unpaidFines.map((f: any) => {
        const noticeNo = nextRunningNumber(
          financeSettings.noticePrefix || 'INV',
          existingNums,
          activeFiscalYear
        );
        existingNums.push(noticeNo);
        const amt = Number(f.amount || 0);
        const days = Number(f.overdue_days || 0);
        const resolvedBookTitle = String(f.title || f.book_title || '').trim();
        const matchedCand = memberCandidates.find(
          c =>
            (f.borrower_id &&
              (String(c.mbrid) === String(f.borrower_id) ||
                c.barcode_nmbr.toLowerCase() === String(f.borrower_id).trim().toLowerCase())) ||
            (f.member_key && String(c.mbrid) === String(f.member_key)) ||
            (f.borrower_name && c.full_name.toLowerCase() === String(f.borrower_name).trim().toLowerCase())
        );
        return {
          id: `ntc_sync_${f.id}`,
          noticeNo,
          memberBarcode: matchedCand?.barcode_nmbr || String(f.borrower_id || '-'),
          memberName: String(f.borrower_name || matchedCand?.full_name || 'สมาชิกห้องสมุด'),
          memberClass: String(f.borrower_grade || matchedCand?.member_class || ''),
          memberMbrid: matchedCand?.mbrid,
          reasonType: 'overdue_fine',
          bookTitle: resolvedBookTitle,
          books: [
            {
              bookId: String(f.book_id || ''),
              barcode: String(f.barcode || '-'),
              coverImage: String(f.cover_image || ''),
              title: resolvedBookTitle || 'หนังสือห้องสมุด',
              price: 0,
              dueDate: String(f.due_date || '').slice(0, 10),
              overdueDays: days,
              overdueFine: amt
            }
          ],
          overdueDays: days,
          overdueFineAmount: amt,
          processingFee: 0,
          librarianName: currentOperator || 'บรรณารักษ์ห้องสมุด',
          description: `ค่าปรับเกินกำหนด ${days} วัน (${resolvedBookTitle || 'หนังสือห้องสมุด'})`,
          originalAmount: amt,
          waivedAmount: 0,
          netAmount: amt,
          status: 'unpaid',
          createdAt: today,
          dueDate: addDaysIso(today, financeSettings.defaultDueDays || 14),
          backendFineId: String(f.id)
        };
      });

      const activeUnpaidMemberIds = new Set<number>(
        [...billing.notices, ...created]
          .filter(n => n.status === 'unpaid' && n.memberMbrid)
          .map(n => Number(n.memberMbrid))
      );
      const activeUnpaidBarcodes = new Set<string>(
        [...billing.notices, ...created]
          .filter(n => n.status === 'unpaid' && n.memberBarcode)
          .map(n => String(n.memberBarcode).trim().toLowerCase())
      );

      const usedNoticeIds = new Set<string>(
        [...billing.notices, ...created].map(n => String(n.id || '').trim()).filter(Boolean)
      );

      for (const c of liveCandidates) {
        // Auto-sync strictly from actual posted fine_balance in member_account (never from unreturned overdue_estimated)
        const dueAmt = Number(c.fine_balance || 0);
        if (dueAmt <= 0.009) continue;
        if (activeUnpaidMemberIds.has(c.mbrid) || (c.barcode_nmbr && activeUnpaidBarcodes.has(c.barcode_nmbr.toLowerCase()))) {
          continue;
        }
        const reason: BillingReasonType = c.has_lost_or_damaged ? 'damaged_lost' : 'overdue_fine';
        const prefix = reason === 'damaged_lost' ? financeSettings.lostNoticePrefix || 'LIB' : financeSettings.noticePrefix || 'INV';
        const noticeNo = nextRunningNumber(prefix, existingNums, activeFiscalYear);
        existingNums.push(noticeNo);
        const baseNoticeId = `ntc_mbr_${c.mbrid}_${Math.round(dueAmt * 100)}`;
        let uniqueNoticeId = baseNoticeId;
        if (usedNoticeIds.has(uniqueNoticeId)) {
          const safeNo = noticeNo.replace(/[^A-Za-z0-9_-]/g, '');
          uniqueNoticeId = `${baseNoticeId}__${safeNo || Date.now()}`;
          let seq = 2;
          while (usedNoticeIds.has(uniqueNoticeId)) {
            uniqueNoticeId = `${baseNoticeId}_${seq++}`;
          }
        }
        usedNoticeIds.add(uniqueNoticeId);
        created.push({
          id: uniqueNoticeId,
          noticeNo,
          memberBarcode: c.barcode_nmbr || '-',
          memberName: c.full_name,
          memberClass: c.member_class || undefined,
          memberMbrid: c.mbrid,
          reasonType: reason,
          accountCategory: pickAccountCategoryForReason(reason),
          incidentSubtype: c.incident_subtype || undefined,
          overdueDays: c.overdue_count > 0 ? c.overdue_count : undefined,
          overdueFineAmount: reason === 'overdue_fine' ? dueAmt : 0,
          processingFee: 0,
          librarianName: currentOperator || 'บรรณารักษ์ห้องสมุด',
          description:
            c.latest_charge_desc ||
            (c.has_lost_or_damaged
              ? 'ยอดค้างชำระค่าปรับหนังสือสูญหาย/ชำรุดจากระบบยืม-คืน'
              : `ยอดค้างชำระค่าปรับเกินกำหนดจากระบบยืม-คืน`),
          originalAmount: dueAmt,
          waivedAmount: 0,
          netAmount: dueAmt,
          status: 'unpaid',
          createdAt: today,
          dueDate: addDaysIso(today, financeSettings.defaultDueDays || 14),
          backendFineId: `mbr_bal_${c.mbrid}`
        });
        activeUnpaidMemberIds.add(c.mbrid);
      }

      if (created.length === 0) {
        onNotify(
          reconciledCount > 0
            ? `ปรับสถานะใบแจ้งหนี้ที่ชำระแล้ว ${reconciledCount} รายการเรียบร้อย`
            : 'ข้อมูลค่าปรับค้างชำระจากระบบยืม-คืนเป็นปัจจุบันครบถ้วนแล้ว'
        );
        return;
      }
      onSyncBackendFines(created);
      onNotify(
        reconciledCount > 0
          ? `ดึงรายการค้างชำระเพิ่ม ${created.length} รายการ และปรับสถานะชำระแล้ว ${reconciledCount} รายการ`
          : `ดึงรายการค่าปรับค้างชำระเพิ่ม ${created.length} รายการเรียบร้อย`
      );
    } catch {
      onNotify('เกิดข้อผิดพลาดในการเชื่อมต่อรายการค่าปรับ');
    } finally {
      setIsSyncingFines(false);
    }
  };

  const lookupBookCoverFromSystem = useCallback(
    async (book: BillingNoticeBookItem): Promise<Partial<BillingNoticeBookItem> | null> => {
      const bar = String(book.barcode || '').trim();
      const ttl = String(book.title || '').trim();
      const isbn = String(book.isbn || '').trim();
      if (!bar && !ttl && !isbn) return null;
      try {
        const params = new URLSearchParams();
        if (bar && bar !== '-') params.set('barcode', bar);
        if (ttl) params.set('title', ttl);
        if (isbn && isbn !== '-') params.set('isbn', isbn);
        const resp = await fetch(`/api/fines/lookup-book-cover?${params.toString()}`);
        if (!resp.ok) return null;
        const data = await resp.json();
        if (data?.success && (data.coverImage || data.book)) {
          return {
            coverImage: String(data.coverImage || data.book?.coverImage || ''),
            title: book.title || data.book?.title || '',
            author: book.author || data.book?.author || '',
            isbn: book.isbn || data.book?.isbn || '',
            publisher: book.publisher || data.book?.publisher || '',
            publicationYear: book.publicationYear || data.book?.publicationYear || '',
            price: Number(book.price || 0) > 0 ? book.price : Number(data.book?.price || 0)
          };
        }
      } catch {}
      return null;
    },
    []
  );

  const handleLookupBookRow = async (idx: number) => {
    const target = noticeBooks[idx];
    if (!target) return;
    const hit = await lookupBookCoverFromSystem(target);
    if (!hit) return;
    setNoticeBooks(prev =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              coverImage: hit.coverImage || row.coverImage,
              title: row.title || hit.title || '',
              author: row.author || hit.author || '',
              isbn: row.isbn || hit.isbn || '',
              publisher: row.publisher || hit.publisher || '',
              publicationYear: row.publicationYear || hit.publicationYear || '',
              price: Number(row.price || 0) > 0 ? row.price : Number(hit.price || 0)
            }
          : row
      )
    );
  };

  const openNoticePreviewWithCovers = async (
    notice: BillingNoticeInvoice,
    tab: 'notice' | 'envelope' = 'notice'
  ) => {
    setNoticePreviewTab(tab);
    setPrintingNotice(notice);
    const hasBooks = Array.isArray(notice.books) && notice.books.length > 0;
    const needsBookLookup =
      (hasBooks && notice.books!.some(b => !b.coverImage || b.coverImage === '-')) ||
      (!hasBooks &&
        Boolean(notice.bookTitle) &&
        (notice.reasonType === 'damaged_lost' ||
          notice.reasonType === 'overdue_14_warning' ||
          notice.reasonType === 'overdue_fine'));
    if (!needsBookLookup) return;

    const sourceBooks: BillingNoticeBookItem[] = hasBooks
      ? notice.books!
      : [
          {
            barcode: '-',
            title: notice.bookTitle || notice.description,
            price: Number(notice.bookReplacementAmount || 0),
            dueDate: notice.dueDate,
            overdueDays: Number(notice.overdueDays || 0),
            overdueFine: Number(notice.overdueFineAmount || 0)
          }
        ];

    let changed = false;
    const enrichedBooks = await Promise.all(
      sourceBooks.map(async bk => {
        if (bk.coverImage && bk.coverImage !== '-') return bk;
        const hit = await lookupBookCoverFromSystem(bk);
        if (hit?.coverImage) {
          changed = true;
          return {
            ...bk,
            coverImage: hit.coverImage,
            author: bk.author || hit.author,
            isbn: bk.isbn || hit.isbn,
            publisher: bk.publisher || hit.publisher,
            publicationYear: bk.publicationYear || hit.publicationYear
          };
        }
        return bk;
      })
    );
    if (changed) {
      const updatedNotice: BillingNoticeInvoice = { ...notice, books: enrichedBooks };
      setPrintingNotice(prev => (prev && prev.id === notice.id ? updatedNotice : prev));
      onUpdateNotice(updatedNotice);
    }
  };

  const openEditNoticeModal = (notice: BillingNoticeInvoice) => {
    fetchMemberCandidates();
    setEditingNoticeId(notice.id);
    setSelectedCandidateMbrid(notice.memberMbrid ? String(notice.memberMbrid) : '');
    setMemberSearchQuery('');
    setMemberDetail(null);
    setNoticeMemberMbrid(notice.memberMbrid);
    setNoticeMemberCode(notice.memberBarcode === '-' ? '' : notice.memberBarcode);
    setNoticeMemberName(notice.memberName);
    setNoticeMemberClass(notice.memberClass || '');
    setNoticeAccountCategory(notice.accountCategory || pickAccountCategoryForReason(notice.reasonType));
    setNoticeReasonType(notice.reasonType);
    setNoticeIncidentSubtype(notice.incidentSubtype || 'lost');
    setNoticeBooks(
      Array.isArray(notice.books) && notice.books.length > 0
        ? notice.books.map(b => ({ ...b }))
        : notice.bookTitle &&
          (notice.reasonType === 'damaged_lost' ||
            notice.reasonType === 'overdue_14_warning' ||
            notice.reasonType === 'overdue_fine')
        ? [
            {
              barcode: '',
              title: notice.bookTitle,
              price: Number(notice.bookReplacementAmount || 0),
              dueDate: notice.dueDate,
              overdueDays: Number(notice.overdueDays || 0),
              overdueFine: Number(notice.overdueFineAmount || 0)
            }
          ]
        : []
    );
    setNoticeOverdueDays(Number(notice.overdueDays || 0));
    setNoticeOverdueFineAmount(Number(notice.overdueFineAmount || 0));
    setNoticeProcessingFee(
      Number(
        notice.processingFee ??
          (notice.reasonType === 'damaged_lost' || notice.reasonType === 'overdue_14_warning'
            ? financeSettings.defaultProcessingFee
            : 0)
      )
    );
    setNoticeLibrarianName(notice.librarianName || currentOperator || 'บรรณารักษ์ห้องสมุด');
    setNoticeServiceQty(Number(notice.serviceQuantity || 1));
    setNoticeServiceUnitPrice(Number(notice.serviceUnitPrice || 5));
    setNoticeServiceUnitLabel(notice.serviceUnitLabel || 'แผ่น');
    setNoticeMembershipPeriod(notice.membershipPeriodLabel || `ปีการศึกษา ${activeFiscalYear}`);
    setNoticeBookTitle(notice.bookTitle || '');
    setNoticeDesc(notice.description || '');
    setNoticeAmount(Number(notice.originalAmount || notice.netAmount || 0));
    setNoticeDueDate(
      notice.dueDate || addDaysIso(notice.createdAt || getTodayIsoDate(), financeSettings.defaultDueDays || 14)
    );
    setShowNoticeModal(true);
  };

  const handleSaveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    const isOverdue14Warning = noticeReasonType === 'overdue_14_warning';
    const isLostLike = noticeReasonType === 'damaged_lost' || isOverdue14Warning;
    if (!noticeMemberName.trim() || (!isOverdue14Warning && noticeAmount <= 0)) {
      onNotify('กรุณาระบุชื่อสมาชิกและยอดเงินที่ถูกต้อง');
      return;
    }

    const existingNotice = editingNoticeId
      ? billing.notices.find(n => n.id === editingNoticeId)
      : undefined;

    const rawCleanedBooks = noticeBooks.filter(b => b.title.trim() !== '' || b.barcode.trim() !== '');
    // Enrich any missing book covers from system DB before saving
    const cleanedBooks = await Promise.all(
      rawCleanedBooks.map(async bk => {
        if (bk.coverImage && bk.coverImage !== '-') return bk;
        const hit = await lookupBookCoverFromSystem(bk);
        if (hit?.coverImage) {
          return {
            ...bk,
            coverImage: hit.coverImage,
            author: bk.author || hit.author,
            isbn: bk.isbn || hit.isbn,
            publisher: bk.publisher || hit.publisher,
            publicationYear: bk.publicationYear || hit.publicationYear
          };
        }
        return bk;
      })
    );

    const bookReplacementAmount = Number(
      cleanedBooks.reduce((s, b) => s + Number(b.price || 0), 0).toFixed(2)
    );
    const effectiveProcessingFee = isLostLike ? Number(noticeProcessingFee || 0) : 0;
    const effectiveCategory = isOverdue14Warning
      ? 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด'
      : noticeAccountCategory || undefined;

    if (existingNotice) {
      const newOriginal = Number(noticeAmount);
      const keptWaived = Math.min(newOriginal, Number(existingNotice.waivedAmount || 0));
      const newNet = Math.max(0, Number((newOriginal - keptWaived).toFixed(2)));
      const updatedNotice: BillingNoticeInvoice = {
        ...existingNotice,
        memberBarcode: noticeMemberCode.trim() || '-',
        memberName: noticeMemberName.trim(),
        memberClass: noticeMemberClass.trim() || undefined,
        memberMbrid: noticeMemberMbrid,
        reasonType: noticeReasonType,
        isWarningOnly: isOverdue14Warning ? true : undefined,
        accountCategory: effectiveCategory,
        incidentSubtype: noticeReasonType === 'damaged_lost' ? noticeIncidentSubtype : undefined,
        bookTitle:
          cleanedBooks.length > 0
            ? cleanedBooks.map(b => b.title).join(', ')
            : noticeBookTitle.trim() || undefined,
        books: cleanedBooks.length > 0 ? cleanedBooks : undefined,
        overdueDays:
          isLostLike || noticeReasonType === 'overdue_fine'
            ? Number(noticeOverdueDays || 0)
            : undefined,
        overdueFineAmount:
          isLostLike || noticeReasonType === 'overdue_fine'
            ? Number(noticeOverdueFineAmount || 0)
            : undefined,
        bookReplacementAmount: isLostLike ? bookReplacementAmount : undefined,
        processingFee: effectiveProcessingFee,
        librarianName: noticeLibrarianName.trim() || currentOperator || 'บรรณารักษ์ห้องสมุด',
        serviceQuantity: noticeReasonType === 'printing_service' ? Number(noticeServiceQty || 1) : undefined,
        serviceUnitPrice: noticeReasonType === 'printing_service' ? Number(noticeServiceUnitPrice || 0) : undefined,
        serviceUnitLabel: noticeReasonType === 'printing_service' ? noticeServiceUnitLabel.trim() || 'แผ่น' : undefined,
        membershipPeriodLabel: noticeReasonType === 'membership_fee' ? noticeMembershipPeriod.trim() : undefined,
        description: noticeDesc.trim() || effectiveCategory || REASON_LABELS[noticeReasonType],
        originalAmount: newOriginal,
        waivedAmount: keptWaived,
        netAmount: newNet,
        dueDate: noticeDueDate
      };
      const updatedOk = await onUpdateNotice(updatedNotice);
      if (updatedOk === false) return;
      setShowNoticeModal(false);
      setEditingNoticeId(null);
      setNoticePreviewTab('notice');
      setPrintingNotice(updatedNotice);
      return;
    }

    const prefix = isLostLike
      ? financeSettings.lostNoticePrefix || 'LIB'
      : financeSettings.noticePrefix || 'INV';
    const noticeNo = nextRunningNumber(
      prefix,
      billing.notices.map(n => n.noticeNo),
      activeFiscalYear
    );

    const notice: BillingNoticeInvoice = {
      id: isOverdue14Warning ? `ntc_warn14_${Date.now()}` : `ntc_${Date.now()}`,
      noticeNo,
      memberBarcode: noticeMemberCode.trim() || '-',
      memberName: noticeMemberName.trim(),
      memberClass: noticeMemberClass.trim() || undefined,
      memberMbrid: noticeMemberMbrid,
      reasonType: noticeReasonType,
      isWarningOnly: isOverdue14Warning ? true : undefined,
      accountCategory: effectiveCategory,
      incidentSubtype: noticeReasonType === 'damaged_lost' ? noticeIncidentSubtype : undefined,
      bookTitle:
        cleanedBooks.length > 0
          ? cleanedBooks.map(b => b.title).join(', ')
          : noticeBookTitle.trim() || undefined,
      books: cleanedBooks.length > 0 ? cleanedBooks : undefined,
      overdueDays: isLostLike || noticeReasonType === 'overdue_fine' ? Number(noticeOverdueDays || 0) : undefined,
      overdueFineAmount:
        isLostLike || noticeReasonType === 'overdue_fine'
          ? Number(noticeOverdueFineAmount || 0)
          : undefined,
      bookReplacementAmount: isLostLike ? bookReplacementAmount : undefined,
      processingFee: effectiveProcessingFee,
      compensationOption: noticeReasonType === 'damaged_lost' ? 'undecided' : undefined,
      librarianName: noticeLibrarianName.trim() || currentOperator || 'บรรณารักษ์ห้องสมุด',
      serviceQuantity: noticeReasonType === 'printing_service' ? Number(noticeServiceQty || 1) : undefined,
      serviceUnitPrice: noticeReasonType === 'printing_service' ? Number(noticeServiceUnitPrice || 0) : undefined,
      serviceUnitLabel: noticeReasonType === 'printing_service' ? noticeServiceUnitLabel.trim() || 'แผ่น' : undefined,
      membershipPeriodLabel: noticeReasonType === 'membership_fee' ? noticeMembershipPeriod.trim() : undefined,
      description: noticeDesc.trim() || effectiveCategory || REASON_LABELS[noticeReasonType],
      originalAmount: Number(noticeAmount),
      waivedAmount: 0,
      netAmount: Number(noticeAmount),
      status: 'unpaid',
      createdAt: getTodayIsoDate(),
      dueDate: noticeDueDate
    };
    const createdRes = await onCreateNotice(notice);
    if (createdRes === false || createdRes === null) return;
    const savedNotice =
      createdRes && typeof createdRes === 'object' ? createdRes : notice;
    setShowNoticeModal(false);
    setNoticePreviewTab('notice');
    setPrintingNotice(savedNotice);
  };

  const filteredMemberCandidates = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return memberCandidates;
    return memberCandidates.filter(
      c =>
        c.full_name.toLowerCase().includes(q) ||
        c.barcode_nmbr.toLowerCase().includes(q) ||
        c.member_class.toLowerCase().includes(q) ||
        c.latest_charge_desc.toLowerCase().includes(q)
    );
  }, [memberCandidates, memberSearchQuery]);

  const priorityCandidates = useMemo(
    () => filteredMemberCandidates.filter(c => c.priority > 0),
    [filteredMemberCandidates]
  );

  const regularCandidates = useMemo(
    () => filteredMemberCandidates.filter(c => c.priority === 0).slice(0, 120),
    [filteredMemberCandidates]
  );

  const populatePosFromNotice = useCallback((notice: BillingNoticeInvoice) => {
    setSelectedNoticeId(notice.id);
    setPosPayerName(notice.memberName);
    setPosPayerCode(notice.memberBarcode);
    setPosPayerClass(notice.memberClass || '');
    setPosAccountCategory(getNoticeDisplayTypeLabel(notice));

    const itemized = buildReceiptItemsFromNotice(notice);
    if (itemized.length > 0) {
      setPosItems(itemized);
      return;
    }

    setPosItems([
      {
        description: `${notice.description}${notice.bookTitle ? ` (${notice.bookTitle})` : ''}`,
        amount: notice.netAmount,
        quantity: 1,
        unitPrice: notice.netAmount,
        unitLabel: 'รายการ',
        categoryTag: notice.reasonType === 'overdue_fine' ? 'overdue_fine' : 'general'
      }
    ]);
  }, []);

  const handleProceedToReceiptFromNotice = (notice: BillingNoticeInvoice) => {
    populatePosFromNotice(notice);
    onNavigateToReceipts();
  };

  const nextReceiptNumber = useMemo(
    () =>
      nextRunningNumber(
        financeSettings.receiptPrefix || 'RCP',
        billing.receipts.map(r => r.receiptNo),
        activeFiscalYear
      ),
    [billing.receipts, activeFiscalYear, financeSettings.receiptPrefix]
  );

  const handleSelectPosMemberCandidate = async (mbridStr: string) => {
    setSelectedPosMemberMbrid(mbridStr);
    if (!mbridStr) return;
    setSelectedNoticeId('');
    const cand = memberCandidates.find(c => String(c.mbrid) === mbridStr);
    if (!cand) return;
    setPosPayerName(cand.full_name);
    setPosPayerCode(cand.barcode_nmbr || String(cand.mbrid));
    setPosPayerClass(cand.member_class || '');
    const inferredReason: BillingReasonType = cand.has_lost_or_damaged ? 'damaged_lost' : 'overdue_fine';
    setPosAccountCategory(pickAccountCategoryForReason(inferredReason));
    const fallbackAmt = Number((cand.fine_balance > 0 ? cand.fine_balance : cand.overdue_estimated) || 0);
    setPosItems([
      {
        description:
          cand.latest_charge_desc ||
          (cand.has_lost_or_damaged ? 'ชำระค่าปรับหนังสือสูญหาย/ชำรุด' : 'ชำระค่าปรับค้างส่งเกินกำหนด'),
        amount: fallbackAmt,
        quantity: 1,
        unitPrice: fallbackAmt,
        unitLabel: 'รายการ',
        categoryTag: cand.has_lost_or_damaged ? 'lost_fine' : 'overdue_fine'
      }
    ]);
    setIsLoadingPosMember(true);
    try {
      const resp = await fetch(`/api/fines/member-billing-detail/${encodeURIComponent(mbridStr)}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.success && data.detail) {
        const d = data.detail as MemberBillingDetail;
        const amt = Number(d.fineBalance > 0 ? d.fineBalance : d.suggestedTotalAmount || fallbackAmt);
        const books = d.lostDamagedBooks.length > 0 ? d.lostDamagedBooks : d.overdueBooks;
        if (books.length > 0 && amt > 0) {
          const tag: ReceiptLineItem['categoryTag'] = cand.has_lost_or_damaged ? 'lost_fine' : 'overdue_fine';
          const perBookItems: ReceiptLineItem[] = books.map((bk, idx): ReceiptLineItem => {
            const lineAmt =
              books.length === 1
                ? amt
                : Number(bk.overdueFine || bk.price || 0) || (idx === 0 ? amt : 0);
            return {
              description: `${cand.has_lost_or_damaged ? 'ค่าปรับ/ชดใช้หนังสือ' : 'ค่าปรับเกินกำหนด'}: ${bk.title}${bk.barcode && bk.barcode !== '-' ? ` [${bk.barcode}]` : ''}${bk.overdueDays ? ` (${bk.overdueDays} วัน)` : ''}`,
              amount: lineAmt,
              quantity: 1,
              unitPrice: lineAmt,
              unitLabel: 'รายการ',
              categoryTag: tag
            };
          }).filter(x => x.amount > 0);
          if (perBookItems.length > 0) {
            setPosItems(perBookItems);
          }
        }
      }
    } catch {
    } finally {
      setIsLoadingPosMember(false);
    }
  };

  const openEditReceiptModal = (receipt: FinancialReceipt) => {
    setEditingReceipt(receipt);
    setEditRcpNo(receipt.receiptNo || '');
    setEditRcpDate(String(receipt.issuedAt || getTodayIsoDate()).slice(0, 10));
    setEditRcpPayerName(receipt.payerName || '');
    setEditRcpPayerCode(receipt.payerCode || '');
    setEditRcpPayerClass(receipt.payerClass || '');
    setEditRcpCategory(receipt.accountCategory || incomeAccountCategories[0] || '');
    setEditRcpMethod(receipt.paymentMethod || 'cash');
    setEditRcpFormat(receipt.format || 'e_receipt');
    setEditRcpIssuedBy(receipt.issuedBy || currentOperator || 'บรรณารักษ์ห้องสมุด');
    setEditRcpNotes(receipt.notes || '');
    setEditRcpItems(
      Array.isArray(receipt.items) && receipt.items.length > 0
        ? receipt.items.map(i => ({ ...i }))
        : [{ description: 'ชำระค่าปรับห้องสมุด', amount: receipt.totalAmount }]
    );
  };

  const handleSaveEditedReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt || !onUpdateReceipt) return;
    const validItems = editRcpItems.filter(i => i.description.trim() !== '' && Number(i.amount) >= 0);
    if (!editRcpNo.trim() || !editRcpPayerName.trim() || validItems.length === 0) {
      onNotify('กรุณากรอกเลขที่ใบเสร็จ ชื่อผู้ชำระ และรายการรับเงินอย่างน้อย 1 รายการ');
      return;
    }
    const newTotal = Number(validItems.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2));
    const methodLabel =
      editRcpMethod === 'cash' ? 'เงินสด' : editRcpMethod === 'qr' ? 'QR Payment' : 'โอนเงินธนาคาร';
    const existingTime = String(editingReceipt.issuedAt || '').includes('T')
      ? String(editingReceipt.issuedAt).slice(10)
      : 'T09:00:00.000Z';
    const updatedReceipt: FinancialReceipt = {
      ...editingReceipt,
      receiptNo: editRcpNo.trim(),
      issuedAt: `${editRcpDate || getTodayIsoDate()}${existingTime}`,
      payerName: editRcpPayerName.trim(),
      payerCode: editRcpPayerCode.trim() || 'WALKIN',
      payerClass: editRcpPayerClass.trim() || undefined,
      accountCategory: editRcpCategory.trim() || undefined,
      paymentMethod: editRcpMethod,
      paymentMethodLabel: methodLabel,
      format: editRcpFormat,
      issuedBy: editRcpIssuedBy.trim() || currentOperator || 'บรรณารักษ์ห้องสมุด',
      notes: editRcpNotes.trim() || undefined,
      items: validItems.map(i => ({
        ...i,
        description: i.description.trim(),
        amount: Number(i.amount || 0),
        quantity: i.quantity ?? 1,
        unitPrice: Number(i.amount || 0)
      })),
      totalAmount: newTotal
    };
    const savedOk = await onUpdateReceipt(updatedReceipt);
    if (savedOk === false) return;
    setEditingReceipt(null);
  };

  const handleSubmitReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = posItems.filter(
      i => i.description.trim() !== '' && Number.isFinite(Number(i.amount)) && Number(i.amount) >= 0
    );
    const totalAmount = Number(validItems.reduce((s, i) => s + Number(i.amount), 0).toFixed(2));
    if (!posPayerName.trim() || validItems.length === 0 || (totalAmount <= 0 && !validItems.some(i => /ลดหย่อน/.test(i.description)))) {
      onNotify('กรุณากรอกชื่อผู้ชำระและรายการรับเงินอย่างน้อย 1 รายการ');
      return;
    }
    const linkedNotice = billing.notices.find(n => n.id === selectedNoticeId);
    const paymentMethodLabel =
      posMethod === 'cash' ? 'เงินสด' : posMethod === 'qr' ? 'QR Payment' : 'โอนเงินธนาคาร';
    const newReceipt: FinancialReceipt = {
      id: `rcp_${Date.now()}`,
      receiptNo: nextReceiptNumber,
      noticeId: linkedNotice?.id,
      noticeNo: linkedNotice?.noticeNo,
      payerName: posPayerName.trim(),
      payerCode: posPayerCode.trim() || 'WALKIN',
      payerClass: posPayerClass.trim() || linkedNotice?.memberClass || undefined,
      accountCategory: posAccountCategory || linkedNotice?.accountCategory || undefined,
      items: validItems.map(i => ({
        description: i.description.trim(),
        amount: Number(i.amount),
        quantity: i.quantity ?? 1,
        unitPrice: i.unitPrice ?? Number(i.amount),
        unitLabel: i.unitLabel || 'รายการ',
        categoryTag: i.categoryTag
      })),
      totalAmount,
      paymentMethod: posMethod,
      paymentMethodLabel,
      format: posFormat,
      issuedAt: new Date().toISOString(),
      issuedBy: currentOperator,
      status: 'issued'
    };

    const issuedOk = await onIssueReceipt(newReceipt, linkedNotice?.id, linkedNotice?.backendFineId);
    if (issuedOk === false) return;
    setPrintingReceipt(newReceipt);
    setSelectedNoticeId('');
    setSelectedPosMemberMbrid('');
    setPosPayerName('');
    setPosPayerCode('');
    setPosPayerClass('');
    setPosAccountCategory('');
    setPosItems([{ description: '', amount: 0 }]);
  };

  const handleConfirmWaive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waiveTarget) return;
    if (financeSettings.requireApproverForWaiverVoid && (!waiveReason.trim() || !waiveApprover.trim())) {
      onNotify('กรุณาระบุชื่อผู้อนุมัติและเหตุผลการลดหย่อน/ยกเว้นค่าปรับ');
      return;
    }
    const ok = await onWaiveNotice(
      waiveTarget.id,
      waiveAmount,
      waiveReason.trim() || 'ลดหย่อนค่าปรับตามดุลยพินิจ',
      waiveApprover.trim() || currentOperator || 'เจ้าหน้าที่ห้องสมุด'
    );
    if (ok === false) return;
    setWaiveTarget(null);
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    if (financeSettings.requireApproverForWaiverVoid && (!voidReason.trim() || !voidApprover.trim())) {
      onNotify('กรุณาระบุชื่อผู้อนุมัติและเหตุผลการยกเลิกใบเสร็จ');
      return;
    }
    const ok = await onVoidReceipt(
      voidTarget.id,
      voidReason.trim() || 'ยกเลิกใบเสร็จตามคำขอ',
      voidApprover.trim() || currentOperator || 'เจ้าหน้าที่ห้องสมุด'
    );
    if (ok === false) return;
    setVoidTarget(null);
  };

  const unpaidNotices = useMemo(
    () =>
      billing.notices.filter(
        n => n.status === 'unpaid' && n.reasonType !== 'overdue_14_warning' && !n.isWarningOnly
      ),
    [billing.notices]
  );

  const filteredNotices = useMemo(() => {
    if (!searchQuery.trim()) return billing.notices;
    const q = searchQuery.trim().toLowerCase();
    return billing.notices.filter(
      n =>
        n.noticeNo.toLowerCase().includes(q) ||
        n.memberName.toLowerCase().includes(q) ||
        n.memberBarcode.toLowerCase().includes(q) ||
        (n.bookTitle || '').toLowerCase().includes(q)
    );
  }, [billing.notices, searchQuery]);

  const resolveReceiptCategoryLabel = useCallback(
    (r: FinancialReceipt): string => {
      const explicit = String(r.accountCategory || '').trim();
      if (explicit) return explicit;
      const linkedNotice =
        (r.noticeId && billing.notices.find(n => n.id === r.noticeId)) ||
        (r.noticeNo && billing.notices.find(n => n.noticeNo === r.noticeNo)) ||
        undefined;
      if (linkedNotice?.accountCategory) return linkedNotice.accountCategory;
      if (linkedNotice?.reasonType) return pickAccountCategoryForReason(linkedNotice.reasonType);
      const joinedDesc = `${r.items.map(i => i.description).join(' ')} ${r.notes || ''}`;
      if (/หาย|ชำรุด|สูญหาย|ชดใช้/.test(joinedDesc)) return 'ค่าปรับหนังสือหาย/ชำรุด';
      if (/สมาชิก|ต่ออายุ/.test(joinedDesc)) return 'ค่าสมัครและต่ออายุสมาชิก';
      if (/ถ่ายเอกสาร|พิมพ์|สแกน/.test(joinedDesc)) return 'ค่าถ่ายเอกสาร/พิมพ์งาน';
      if (/ดำเนินการ/.test(joinedDesc)) return 'ค่าดำเนินการห้องสมุด';
      if (/เกินกำหนด|ค้างส่ง|ค่าปรับ/.test(joinedDesc)) return 'ค่าปรับเกินกำหนด';
      return 'รายได้เบ็ดเตล็ดอื่นๆ';
    },
    [billing.notices, pickAccountCategoryForReason]
  );

  const receiptCategoryOptions = useMemo(() => {
    const set = new Set<string>(incomeAccountCategories);
    for (const r of billing.receipts) {
      const cat = resolveReceiptCategoryLabel(r);
      if (cat) set.add(cat);
    }
    return Array.from(set);
  }, [incomeAccountCategories, billing.receipts, resolveReceiptCategoryLabel]);

  const filteredReceipts = useMemo(() => {
    const q = receiptSearchQuery.trim().toLowerCase();
    return billing.receipts.filter(r => {
      if (receiptCategoryFilter) {
        const cat = resolveReceiptCategoryLabel(r);
        if (cat !== receiptCategoryFilter) return false;
      }
      if (q) {
        const hay = [
          r.receiptNo,
          r.noticeNo || '',
          r.payerName,
          r.payerCode || '',
          r.payerClass || '',
          resolveReceiptCategoryLabel(r),
          r.issuedBy || '',
          r.notes || '',
          ...r.items.map(i => i.description)
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [billing.receipts, receiptSearchQuery, receiptCategoryFilter, resolveReceiptCategoryLabel]);

  const noticesPagination = useTablePagination(filteredNotices, 10);
  const receiptsPagination = useTablePagination(filteredReceipts, 10);
  const auditLogsPagination = useTablePagination(billing.auditLogs, 10);

  const unpaidMemberAccounts = useMemo(
    () => (memberDetail?.accounts || []).filter(acc => Number(acc.amount) > 0.009),
    [memberDetail]
  );

  const printingReceiptLinkedNotice = useMemo(
    () =>
      printingReceipt
        ? billing.notices.find(
            n =>
              (printingReceipt.noticeId && n.id === printingReceipt.noticeId) ||
              (printingReceipt.noticeNo && n.noticeNo === printingReceipt.noticeNo)
          )
        : undefined,
    [printingReceipt, billing.notices]
  );

  return (
    <div>
      <div className={(printingReceipt || printingNotice) ? 'print:hidden space-y-6' : 'space-y-6'}>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {isNoticesMode &&
              (noticesSubTab === 'overdue14'
                ? 'คัดกรองสมาชิกค้างส่งเกิน 14 วัน และพิมพ์ใบแจ้งเตือน A4 แบบกลุ่ม'
                : 'ออกใบแจ้งหนี้ / ใบแจ้งค่าปรับ (Billing Notices)')}
            {mode === 'pos_receipts' && 'ออกใบเสร็จรับเงิน / e-Receipt (Point of Sale)'}
            {mode === 'pos_void_waiver' && 'ระบบยกเลิกใบเสร็จ และลดหย่อนค่าปรับ (Void & Waiver)'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isNoticesMode &&
              (noticesSubTab === 'overdue14'
                ? 'ระบบคัดกรองสมาชิกที่ค้างส่งหนังสือเกินกำหนดอัตโนมัติ แยกตามชั้น/ห้องเรียน ออกใบแจ้งส่งคืนเกินกำหนด 14 วัน และพิมพ์ A4 ต่อเนื่องในครั้งเดียว'
                : 'สร้างใบแจ้งค่าปรับค้างส่ง ค่าหนังสือชำรุด/สูญหาย หรือค่าบริการ พร้อมเชื่อมต่อยอดค้างจากระบบยืม-คืน')}
            {mode === 'pos_receipts' && 'ออกใบเสร็จรับเงินแบบกระดาษและ e-Receipt พร้อมเลขที่ Running Number อัตโนมัติ'}
            {mode === 'pos_void_waiver' && 'บันทึกการยกเว้น/ลดหย่อนค่าปรับโดยหัวหน้าบรรณารักษ์ และการยกเลิกใบเสร็จพร้อมประวัติตรวจสอบ'}
          </p>
        </div>

        {isNoticesMode && noticesSubTab === 'list' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePullCirculationFines}
              disabled={isSyncingFines}
              className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncingFines ? 'animate-spin' : ''}`} />
              <span>ดึงยอดค่าปรับจากระบบยืม-คืน</span>
            </button>
            <button
              type="button"
              onClick={() => {
                fetchMemberCandidates();
                setEditingNoticeId(null);
                setSelectedCandidateMbrid('');
                setMemberSearchQuery('');
                setMemberDetail(null);
                setNoticeMemberMbrid(undefined);
                setNoticeMemberCode('');
                setNoticeMemberName('');
                setNoticeMemberClass('');
                setNoticeAccountCategory(pickAccountCategoryForReason('overdue_fine'));
                setNoticeReasonType('overdue_fine');
                setNoticeIncidentSubtype('lost');
                setNoticeBooks([]);
                setNoticeOverdueDays(0);
                setNoticeOverdueFineAmount(0);
                setNoticeProcessingFee(0);
                setNoticeLibrarianName(currentOperator || 'บรรณารักษ์ห้องสมุด');
                setNoticeBookTitle('');
                setNoticeDesc('');
                setNoticeAmount(20);
                setNoticeDueDate(addDaysIso(getTodayIsoDate(), 14));
                setShowNoticeModal(true);
              }}
              className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" /> สร้างใบแจ้งหนี้ / ค่าปรับ
            </button>
          </div>
        )}
      </div>

      {/* Sub-tab switcher between Billing Notices list and Automatic 14-day Overdue Screening */}
      {isNoticesMode && (
        <div className="border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setNoticesSubTab('list')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              noticesSubTab === 'list'
                ? 'border-slate-900 dark:border-amber-400 text-slate-900 dark:text-amber-300'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>รายการใบแจ้งหนี้ทั้งหมด</span>
            <span className="font-mono tabular-nums text-[11px] opacity-75">
              ({billing.notices.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setNoticesSubTab('overdue14')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              noticesSubTab === 'overdue14'
                ? 'border-amber-600 dark:border-amber-400 text-amber-700 dark:text-amber-300'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>คัดกรองค้างส่งเกิน 14 วัน (ออกและพิมพ์ A4 แบบกลุ่ม)</span>
          </button>
        </div>
      )}

      {/* VIEW 1B: AUTOMATIC 14-DAY OVERDUE BATCH NOTICE & PRINT */}
      {isNoticesMode && noticesSubTab === 'overdue14' && (
        <Overdue14BatchNoticePanel
          billing={billing}
          activeFiscalYear={activeFiscalYear}
          currentOperator={currentOperator}
          onCreateNotice={async (notice) => {
            const res = await onCreateNotice(notice);
            return res ?? true;
          }}
          onOpenMemberProfile={
            onOpenMemberProfile ? (mbrid) => onOpenMemberProfile({ mbrid }) : undefined
          }
          onPreviewNotice={(notice) => {
            void openNoticePreviewWithCovers(notice, 'notice');
          }}
          onNotify={onNotify}
        />
      )}

      {/* VIEW 1A: BILLING NOTICES */}
      {isNoticesMode && noticesSubTab === 'list' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาเลขที่ใบแจ้งหนี้, ชื่อสมาชิก, รหัสสมาชิก, ชื่อหนังสือ..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
              />
            </div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              ค้างชำระ {unpaidNotices.length} รายการ (฿{formatThb(unpaidNotices.reduce((s, n) => s + n.netAmount, 0))})
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">เลขที่ใบแจ้งหนี้ / วันที่</th>
                    <th className="py-3 px-4">สมาชิกผู้ชำระ</th>
                    <th className="py-3 px-4">ประเภท / รายละเอียด</th>
                    <th className="py-3 px-4 text-right">ยอดสุทธิ (฿)</th>
                    <th className="py-3 px-4">สถานะ</th>
                    <th className="py-3 px-4 text-right">ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {noticesPagination.paginatedItems.map(n => (
                    <tr key={n.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{n.noticeNo}</div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">ครบกำหนด {n.dueDate}</div>
                      </td>
                      <td className="py-3 px-4">
                        {onOpenMemberProfile ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMemberProfile({
                                mbrid: n.memberMbrid,
                                barcode: n.memberBarcode,
                                name: n.memberName
                              })
                            }
                            className="font-semibold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 hover:underline text-left cursor-pointer transition"
                            title="คลิกเพื่อเปิดหน้าข้อมูลสมาชิกและบัญชีค่าปรับ"
                          >
                            {n.memberName}
                          </button>
                        ) : (
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{n.memberName}</div>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {n.memberBarcode}
                          {n.memberClass ? ` · ${n.memberClass}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {n.reasonType === 'overdue_14_warning'
                            ? 'ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน'
                            : getNoticeDisplayTypeLabel(n)}
                        </div>
                        {n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' ? (
                          <div className="mt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            {n.reasonType === 'overdue_14_warning' ? (
                              <>
                                <div className="text-sky-700 dark:text-sky-300 font-medium">
                                  ไม่สามารถนำตัวเล่มมาส่งคืนห้องสมุดภายในวันที่กำหนด เกิน 14 วัน
                                </div>
                                {(n.books || []).map((bk, bIdx) => (
                                  <div key={bIdx} className="leading-snug">
                                    <span className="font-mono text-slate-400 mr-1">{bIdx + 1}.</span>
                                    <span>
                                      {bk.title}
                                      {bk.barcode && bk.barcode !== '-' ? ` [${bk.barcode}]` : ''}
                                      {Number(bk.overdueDays || 0) > 0 ? ` (เกิน ${bk.overdueDays} วัน)` : ''}
                                    </span>
                                  </div>
                                ))}
                              </>
                            ) : (
                              buildConsolidatedLostNoticeItems({
                                books: n.books,
                                bookTitle: n.bookTitle,
                                bookReplacementAmount: n.bookReplacementAmount,
                                processingFee: n.processingFee,
                                processingFeeWaived: n.processingFeeWaived,
                                processingFeeWaivedReason: n.processingFeeWaivedReason || n.waiverReason,
                                overdueDays: n.overdueDays,
                                overdueFineAmount: n.overdueFineAmount,
                                incidentSubtype: n.incidentSubtype,
                                fallbackDescription: n.description,
                                fallbackAmount: n.netAmount
                              }).map((line, lIdx) => (
                                <div key={lIdx} className={`leading-snug ${line.waived ? 'text-emerald-700 dark:text-emerald-300' : ''}`}>
                                  <span className="font-mono text-slate-400 mr-1">{lIdx + 1}.</span>
                                  <span>{line.description}</span>
                                </div>
                              ))
                            )}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{n.description}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{formatThb(n.netAmount)}</div>
                        {(n.reasonType === 'overdue_14_warning' || n.isWarningOnly) && (
                          <div className="text-[10px] text-sky-700 dark:text-sky-300">ยอดประเมิน (ยังไม่ตั้งหนี้)</div>
                        )}
                        {n.status === 'unpaid' &&
                          n.reasonType !== 'overdue_14_warning' &&
                          !n.isWarningOnly &&
                          Number(n.paidAmount || 0) > 0.009 && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300">
                            ชำระแล้ว ฿{formatThb(Number(n.paidAmount || 0))} · คงเหลือ ฿{formatThb(Number(n.remainingAmount ?? Math.max(0, n.netAmount - Number(n.paidAmount || 0))))}
                          </div>
                        )}
                        {n.waivedAmount > 0 && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300">ลดหย่อนแล้ว -{formatThb(n.waivedAmount)}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            n.reasonType === 'overdue_14_warning' || n.isWarningOnly
                              ? 'text-sky-700 dark:text-sky-300'
                              : n.status === 'paid'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : n.status === 'waived'
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : n.status === 'voided'
                              ? 'text-slate-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {n.reasonType === 'overdue_14_warning' || n.isWarningOnly
                            ? 'ใบแจ้งเตือน (ยังไม่ตั้งค่าปรับ)'
                            : n.status === 'paid'
                            ? `ชำระแล้ว (${n.receiptNo || ''})`
                            : n.status === 'waived'
                            ? 'ยกเว้นค่าปรับแล้ว'
                            : n.status === 'voided'
                            ? 'ยกเลิกแล้ว'
                            : Number(n.paidAmount || 0) > 0.009
                              ? 'ชำระบางส่วน (รอชำระครบ)'
                              : 'ค้างชำระ'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {n.status === 'unpaid' && n.reasonType !== 'overdue_14_warning' && !n.isWarningOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleProceedToReceiptFromNotice(n)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                              >
                                รับชำระ / ออกใบเสร็จ
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setWaiveTarget(n);
                                  setWaiveAmount(n.netAmount);
                                  setWaiveReason('');
                                }}
                                className="px-2 py-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 rounded-md font-medium text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                              >
                                ลดหย่อน
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openNoticePreviewWithCovers(n, 'notice')}
                            className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md cursor-pointer shrink-0"
                            title="พิมพ์ใบแจ้งหนี้ (A4)"
                            aria-label="พิมพ์ใบแจ้งหนี้ (A4)"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openNoticePreviewWithCovers(n, 'envelope')}
                            className="p-1.5 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/45 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 rounded-md cursor-pointer shrink-0"
                            title="พิมพ์ใบจ่าหน้าซอง"
                            aria-label="พิมพ์ใบจ่าหน้าซอง"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditNoticeModal(n)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer shrink-0"
                            title="แก้ไขใบแจ้งหนี้"
                            aria-label="แก้ไขใบแจ้งหนี้"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingNoticeTarget(n)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer shrink-0"
                            title="ลบใบแจ้งหนี้"
                            aria-label="ลบใบแจ้งหนี้"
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
              totalItems={noticesPagination.totalItems}
              currentPage={noticesPagination.currentPage}
              pageSize={noticesPagination.pageSize}
              onPageChange={noticesPagination.setCurrentPage}
              onPageSizeChange={noticesPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {/* VIEW 2: POS RECEIPT ISSUING (Stacked: POS Checkout Top, Receipts Registry Below) */}
      {mode === 'pos_receipts' && (
        <div className="space-y-6">
          {/* Top: POS Checkout Drawer */}
          <form onSubmit={handleSubmitReceipt} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-slate-800 dark:text-slate-100" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">จุดรับชำระเงิน (POS Receipt)</h3>
              </div>
              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-md border border-indigo-200 dark:border-indigo-800/70 tabular-nums">
                {nextReceiptNumber}
              </span>
            </div>

            {unpaidNotices.length > 0 && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ดึงจากใบแจ้งหนี้ค้างชำระ (อัตโนมัติ)</label>
                <select
                  value={selectedNoticeId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedPosMemberMbrid('');
                    if (!id) {
                      setSelectedNoticeId('');
                      setPosPayerClass('');
                      setPosAccountCategory('');
                      return;
                    }
                    const n = unpaidNotices.find(x => x.id === id);
                    if (n) {
                      populatePosFromNotice(n);
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกใบแจ้งหนี้ หรือกรอกรับชำระใหม่ด้านล่าง --</option>
                  {unpaidNotices.map(n => (
                    <option key={n.id} value={n.id}>
                      {n.noticeNo} · {n.memberName} (฿{formatThb(n.netAmount)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {memberCandidates.some(c => c.fine_balance > 0.009 || c.overdue_estimated > 0.009) && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">
                    ดึงจากสมาชิกที่มียอดค่าปรับค้างชำระ (ระบบยืม-คืน / บัญชีสมาชิก)
                  </label>
                  {isLoadingPosMember && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />}
                </div>
                <select
                  value={selectedPosMemberMbrid}
                  onChange={(e) => handleSelectPosMemberCandidate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกสมาชิกที่ค้างชำระค่าปรับเพื่อออกใบเสร็จทันที --</option>
                  {memberCandidates
                    .filter(c => c.fine_balance > 0.009 || c.overdue_estimated > 0.009)
                    .map(c => (
                      <option key={c.mbrid} value={String(c.mbrid)}>
                        {c.full_name} ({c.barcode_nmbr || `#${c.mbrid}`}) · ค้างชำระ ฿
                        {formatThb(c.fine_balance > 0 ? c.fine_balance : c.overdue_estimated)}
                        {c.has_lost_or_damaged ? ' [หาย/ชำรุด]' : ' [ค้างส่ง]'}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ชื่อผู้ชำระเงิน *</label>
                <input
                  type="text"
                  required
                  value={posPayerName}
                  onChange={(e) => setPosPayerName(e.target.value)}
                  placeholder="ชื่อสมาชิก หรือ บุคคลทั่วไป"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รหัสสมาชิก / อ้างอิง</label>
                <input
                  type="text"
                  value={posPayerCode}
                  onChange={(e) => setPosPayerCode(e.target.value)}
                  placeholder="เช่น 691377 หรือ WALKIN"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">รายการรับชำระ</span>
                <button
                  type="button"
                  onClick={() => setPosItems(prev => [...prev, { description: '', amount: 0 }])}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                >
                  + เพิ่มรายการ
                </button>
              </div>
              {posItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="รายละเอียด (เช่น ค่าปรับ, ถ่ายเอกสาร, ค่าสมาชิก)"
                    value={it.description}
                    onChange={(e) =>
                      setPosItems(prev => prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                    }
                    className="col-span-8 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    placeholder="บาท"
                    value={it.amount}
                    onChange={(e) =>
                      setPosItems(prev => prev.map((r, i) => (i === idx ? { ...r, amount: Number(e.target.value) } : r)))
                    }
                    className="col-span-4 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ช่องทางรับเงิน</label>
                <select value={posMethod} onChange={(e) => setPosMethod(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg">
                  <option value="cash">เงินสด</option>
                  <option value="transfer">โอนเงินธนาคาร</option>
                  <option value="qr">QR Payment</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รูปแบบใบเสร็จ</label>
                <select value={posFormat} onChange={(e) => setPosFormat(e.target.value as any)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg">
                  <option value="e_receipt">e-Receipt (อิเล็กทรอนิกส์)</option>
                  <option value="paper">ใบเสร็จกระดาษ (Print)</option>
                </select>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <span className="font-semibold text-slate-700 dark:text-slate-200">ยอดรับชำระสุทธิ</span>
              <span className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                ฿{formatThb(posItems.reduce((s, i) => s + Number(i.amount || 0), 0))}
              </span>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" /> ยืนยันรับเงินและออกใบเสร็จ ({nextReceiptNumber})
            </button>
          </form>

          {/* Bottom: Issued Receipts Table with Search & Fine Category Filters */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                ทะเบียนใบเสร็จรับเงิน / e-Receipt ล่าสุด ({filteredReceipts.length}
                {filteredReceipts.length !== billing.receipts.length ? ` / ${billing.receipts.length}` : ''} ฉบับ)
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative min-w-[220px] sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={receiptSearchQuery}
                    onChange={(e) => setReceiptSearchQuery(e.target.value)}
                    placeholder="ค้นหาเลขใบเสร็จ, ชื่อสมาชิก, รหัส, รายการ..."
                    className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <select
                  value={receiptCategoryFilter}
                  onChange={(e) => setReceiptCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-label="กรองตามประเภทรายการค่าปรับ"
                >
                  <option value="">ประเภทรายการค่าปรับ: ทั้งหมด</option>
                  {receiptCategoryOptions.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {(receiptSearchQuery || receiptCategoryFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptSearchQuery('');
                      setReceiptCategoryFilter('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                  >
                    ล้างตัวกรอง
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">เลขที่ใบเสร็จ / วันที่</th>
                    <th className="py-3 px-4">ผู้ชำระ / รายการ</th>
                    <th className="py-3 px-4">ประเภทรายการค่าปรับ</th>
                    <th className="py-3 px-4 text-right">ยอดเงิน (฿)</th>
                    <th className="py-3 px-4">สถานะ</th>
                    <th className="py-3 px-4 text-right">ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {receiptsPagination.paginatedItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                        {billing.receipts.length === 0
                          ? 'ยังไม่มีใบเสร็จรับเงินในระบบ'
                          : 'ไม่พบใบเสร็จรับเงินตามเงื่อนไขที่ค้นหา'}
                      </td>
                    </tr>
                  ) : (
                    receiptsPagination.paginatedItems.map(r => (
                      <tr key={r.id} className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/70 ${r.status === 'voided' ? 'opacity-60' : ''}`}>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{r.receiptNo}</div>
                          <div className="text-[11px] text-slate-400">
                            {String(r.issuedAt || '').slice(0, 10)} · {r.format === 'e_receipt' ? 'e-Receipt' : 'ใบเสร็จกระดาษ'} · {r.paymentMethod === 'cash' ? 'เงินสด' : r.paymentMethod === 'qr' ? 'QR' : 'โอน'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {r.payerName}
                            {r.payerCode && r.payerCode !== '-' && (
                              <span className="ml-1.5 font-mono text-[11px] font-normal text-slate-400">({r.payerCode})</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[340px]">
                            {r.items.map(i => i.description).join(', ')}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 whitespace-nowrap">
                            {resolveReceiptCategoryLabel(r)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatThb(r.totalAmount)}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`font-semibold whitespace-nowrap ${r.status === 'issued' ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
                            {r.status === 'issued' ? 'ออกใบเสร็จแล้ว' : 'ยกเลิก (Void)'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintingReceipt(r)}
                              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" /> พิมพ์
                            </button>
                            {onUpdateReceipt && (
                              <button
                                type="button"
                                onClick={() => openEditReceiptModal(r)}
                                className="px-2 py-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 rounded-md font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title="แก้ไขข้อมูลใบเสร็จย้อนหลัง"
                              >
                                <Pencil className="w-3 h-3" /> แก้ไข
                              </button>
                            )}
                            {r.status === 'issued' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTarget(r);
                                  setVoidReason('');
                                }}
                                className="px-2 py-1 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md font-medium text-[11px] cursor-pointer whitespace-nowrap"
                              >
                                ยกเลิก (Void)
                              </button>
                            )}
                            {onDeleteReceipt && (
                              <button
                                type="button"
                                onClick={() => setDeletingReceiptTarget(r)}
                                className="px-2 py-1 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 rounded-md font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title="ลบใบเสร็จรับเงินออกจากทะเบียน"
                              >
                                <Trash2 className="w-3 h-3" /> ลบ
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              totalItems={receiptsPagination.totalItems}
              currentPage={receiptsPagination.currentPage}
              pageSize={receiptsPagination.pageSize}
              onPageChange={receiptsPagination.setCurrentPage}
              onPageSizeChange={receiptsPagination.setPageSize}
              itemLabel="ฉบับ"
            />
          </div>
        </div>
      )}

      {/* VIEW 3: VOID & WAIVER AUDIT */}
      {mode === 'pos_void_waiver' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Quick Waive Unpaid Notices */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Percent className="w-4 h-4 text-amber-600 dark:text-amber-400" /> รายการรอชำระที่สามารถขอลดหย่อน/ยกเว้นค่าปรับ
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {unpaidNotices.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">ไม่มีใบแจ้งค่าปรับค้างชำระในขณะนี้</div>
                ) : (
                  unpaidNotices.map(n => (
                    <div key={n.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{n.noticeNo} · {n.memberName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{n.description}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">฿{formatThb(n.netAmount)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setWaiveTarget(n);
                            setWaiveAmount(n.netAmount);
                            setWaiveReason('');
                          }}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                        >
                          ลดหย่อน / ยกเว้น
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Quick Void Issued Receipts */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Ban className="w-4 h-4 text-rose-600 dark:text-rose-400" /> ใบเสร็จรับเงินที่ออกแล้ว (ทำรายการยกเลิก / Void)
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {billing.receipts.filter(r => r.status === 'issued').length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">ไม่มีใบเสร็จรับเงินที่ใช้งานอยู่</div>
                ) : (
                  billing.receipts
                    .filter(r => r.status === 'issued')
                    .map(r => (
                      <div key={r.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{r.receiptNo} · {r.payerName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{r.items.map(i => i.description).join(', ')}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">฿{formatThb(r.totalAmount)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(r);
                              setVoidReason('');
                            }}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                          >
                            ยกเลิกใบเสร็จ
                          </button>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>

          {/* Audit Trail Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <ShieldAlert className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              <span>บันทึกประวัติการยกเลิกและลดหย่อน (Immutable Audit Log — {billing.auditLogs.length} รายการ)</span>
            </div>
            {billing.auditLogs.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">ยังไม่มีรายการยกเลิกใบเสร็จหรือลดหย่อนค่าปรับ</div>
            ) : (
              <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">วันเวลาที่อนุมัติ</th>
                      <th className="py-3 px-4">ประเภทการทำรายการ</th>
                      <th className="py-3 px-4">เลขที่เอกสาร / ผู้เกี่ยวข้อง</th>
                      <th className="py-3 px-4 text-right">ยอดเดิม → ยอดปรับปรุง (฿)</th>
                      <th className="py-3 px-4">เหตุผล</th>
                      <th className="py-3 px-4">ผู้อนุมัติ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {auditLogsPagination.paginatedItems.map(log => (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {new Date(log.timestamp).toLocaleString('th-TH')}
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          <span className={log.actionType === 'void_receipt' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'}>
                            {log.actionType === 'void_receipt' ? 'ยกเลิกใบเสร็จ (Void)' : 'ลดหย่อน / ยกเว้นค่าปรับ'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{log.documentNo}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{log.targetName}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatThb(log.originalAmount)} → <span className="font-bold text-slate-900 dark:text-slate-100">{formatThb(log.adjustedAmount)}</span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-200">{log.reason}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{log.approvedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                totalItems={auditLogsPagination.totalItems}
                currentPage={auditLogsPagination.currentPage}
                pageSize={auditLogsPagination.pageSize}
                onPageChange={auditLogsPagination.setCurrentPage}
                onPageSizeChange={auditLogsPagination.setPageSize}
              />
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL: CREATE NOTICE */}
      {showNoticeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-3xl w-full shadow-xl my-6 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {editingNoticeId
                    ? 'แก้ไขใบแจ้งหนี้ / ใบแจ้งค่าปรับห้องสมุด (ขนาด A4)'
                    : 'ออกใบแจ้งหนี้ / ใบแจ้งค่าปรับห้องสมุด (ขนาด A4)'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  ดึงข้อมูลจากรายการค่าปรับ / แจ้งหนังสือหายของสมาชิกและภาพปกหนังสือจากฐานข้อมูลโดยอัตโนมัติ พร้อมสร้างใบจ่าหน้าซอง
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNoticeModal(false);
                  setEditingNoticeId(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNotice} className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              {/* 1. Smart Member Selector from member_account & lost/overdue DB */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    เลือกสมาชิกจากฐานข้อมูล (ดึงจากหน้าค่าปรับ / แจ้งหายของสมาชิก)
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    พบสมาชิกที่มีรายการค่าปรับ/แจ้งหาย/ค้างส่ง {priorityCandidates.length} ราย
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-5 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={memberSearchQuery}
                      onChange={e => setMemberSearchQuery(e.target.value)}
                      placeholder="ค้นหาชื่อ, รหัส, ชั้น, รายการ..."
                      className="w-full pl-8 pr-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
                    />
                  </div>
                  <div className="sm:col-span-7">
                    <select
                      value={selectedCandidateMbrid}
                      onChange={e => handleSelectMemberCandidate(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-medium"
                    >
                      <option value="">-- เลือกสมาชิกเพื่อดึงข้อมูลค่าปรับ/หนังสือหายอัตโนมัติ --</option>
                      {priorityCandidates.length > 0 && (
                        <optgroup label={`สมาชิกที่มีรายการในหน้าค่าปรับ / แจ้งหาย / ค้างส่ง (${priorityCandidates.length} ราย)`}>
                          {priorityCandidates.map(c => {
                            const tags: string[] = [];
                            if (c.has_lost_or_damaged) {
                              tags.push(c.incident_subtype === 'damaged' ? 'แจ้งชำรุด' : 'แจ้งหาย');
                            }
                            if (c.fine_balance > 0) tags.push(`ค้างชำระ ฿${formatThb(c.fine_balance)}`);
                            if (c.overdue_count > 0) tags.push(`ค้างส่ง ${c.overdue_count} เล่ม`);
                            if (tags.length === 0 && c.charge_count > 0) tags.push(`มีประวัติค่าปรับ ${c.charge_count} รายการ`);
                            return (
                              <option key={c.mbrid} value={String(c.mbrid)}>
                                {c.barcode_nmbr} · {c.full_name}
                                {c.member_class ? ` (${c.member_class})` : ''} — [{tags.join(' / ')}]
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                      {regularCandidates.length > 0 && (
                        <optgroup label="สมาชิกทั่วไปในระบบ">
                          {regularCandidates.map(c => (
                            <option key={c.mbrid} value={String(c.mbrid)}>
                              {c.barcode_nmbr} · {c.full_name}
                              {c.member_class ? ` (${c.member_class})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                </div>

                {isLoadingMemberDetail && (
                  <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-medium pt-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    กำลังดึงข้อมูลรายการค่าปรับและหนังสือที่เกี่ยวข้องจากฐานข้อมูล...
                  </div>
                )}

                {memberDetail && !isLoadingMemberDetail && (
                  <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 rounded-lg p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-indigo-900 dark:text-indigo-200">
                        ข้อมูลบัญชีค่าปรับค้างชำระของ {memberDetail.member.full_name} ({memberDetail.member.barcode_nmbr})
                      </span>
                      <span className={`font-mono font-bold ${memberDetail.fineBalance > 0.009 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        ยอดค้างชำระในบัญชี: ฿{formatThb(memberDetail.fineBalance)}
                      </span>
                    </div>
                    {unpaidMemberAccounts.length > 0 && memberDetail.fineBalance > 0.009 ? (
                      <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-md">
                        {unpaidMemberAccounts.slice(0, 10).map(acc => (
                          <div key={acc.transid} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">{acc.transaction_type_description}</span>
                              <span className="text-slate-500 dark:text-slate-400 ml-1.5">{acc.description || '-'}</span>
                            </div>
                            <span className="font-mono font-bold shrink-0 text-rose-600 dark:text-rose-400">
                              +฿{formatThb(acc.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-md px-2.5 py-1.5">
                        ไม่มีรายการค่าปรับค้างชำระ (ชำระครบ ฿0.00 แล้ว)
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Member identity & Income Account Category */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รหัสประจำตัวสมาชิก</label>
                  <input
                    type="text"
                    value={noticeMemberCode}
                    onChange={e => setNoticeMemberCode(e.target.value)}
                    placeholder="เช่น 681233"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ชื่อ-สกุลสมาชิก *</label>
                  <input
                    type="text"
                    required
                    value={noticeMemberName}
                    onChange={e => setNoticeMemberName(e.target.value)}
                    placeholder="เช่น เด็กชายนาดีม อายะมะโซ"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ระดับชั้น / หน่วยงาน</label>
                  <input
                    type="text"
                    value={noticeMemberClass}
                    onChange={e => setNoticeMemberClass(e.target.value)}
                    placeholder="เช่น ชั้นประถมศึกษาปีที่ 4/3"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมวดหมู่บัญชี (รายรับ) *</label>
                  <select
                    value={noticeAccountCategory}
                    onChange={e => {
                      const nextCat = e.target.value;
                      setNoticeAccountCategory(nextCat);
                      const nextReason = inferReasonTypeFromAccountCategory(nextCat, memberDetail);
                      applyReasonTypeDefaults(nextReason, memberDetail);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-semibold bg-white dark:bg-slate-900"
                  >
                    {Array.from(new Set([...incomeAccountCategories, ...(noticeAccountCategory ? [noticeAccountCategory] : [])])).map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันครบกำหนดชำระ</label>
                  <input
                    type="date"
                    value={noticeDueDate}
                    onChange={e => setNoticeDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">บรรณารักษ์ผู้ลงนาม</label>
                  <input
                    type="text"
                    value={noticeLibrarianName}
                    onChange={e => setNoticeLibrarianName(e.target.value)}
                    placeholder="เช่น นางสาวอารีนา แยนา"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>

              {/* Active A4 Template Banner + Quick Template Switcher for Fine Categories */}
              <div className="px-3.5 py-2.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sky-900 dark:text-sky-200">
                  <Printer className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0" />
                  <span>
                    รูปแบบเอกสาร A4 ที่จะพิมพ์: <strong>{NOTICE_TEMPLATE_META[noticeReasonType].docTitle}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(noticeReasonType === 'damaged_lost' ||
                    noticeReasonType === 'overdue_fine' ||
                    noticeReasonType === 'overdue_14_warning') && (
                    <div className="inline-flex flex-wrap rounded-md border border-sky-300 dark:border-sky-700/80 bg-white dark:bg-slate-900 p-0.5 text-[11px] gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNoticeAccountCategory(pickAccountCategoryForReason('overdue_fine'));
                          applyReasonTypeDefaults('overdue_fine', memberDetail);
                        }}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                          noticeReasonType === 'overdue_fine' ? 'bg-slate-900 dark:bg-slate-700 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        ค่าปรับเกินกำหนด
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNoticeAccountCategory(pickAccountCategoryForReason('damaged_lost'));
                          applyReasonTypeDefaults('damaged_lost', memberDetail);
                        }}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                          noticeReasonType === 'damaged_lost' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        หนังสือหาย/ชำรุด (+ค่าดำเนินการ)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNoticeAccountCategory('ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด');
                          applyReasonTypeDefaults('overdue_14_warning', memberDetail);
                        }}
                        className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                          noticeReasonType === 'overdue_14_warning' ? 'bg-sky-700 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน
                      </button>
                    </div>
                  )}
                  <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                    {noticeReasonType === 'overdue_14_warning'
                      ? 'ใบแจ้งเตือนเท่านั้น · ยังไม่สร้างค่าปรับในบัญชีสมาชิก'
                      : noticeReasonType === 'damaged_lost'
                      ? financeSettings.defaultProcessingFee > 0
                        ? `รวมค่าดำเนินการ ${financeSettings.defaultProcessingFee} บาท/ใบแจ้งหนี้`
                        : 'ค่าดำเนินการ 0 บาท (ตั้งค่าไว้ที่ 0 บาท)'
                      : 'ไม่มีค่าดำเนินการเพิ่มเติม'}
                  </span>
                </div>
              </div>

              {/* 3A. DAMAGED / LOST BOOK & OVERDUE > 14 DAYS WARNING SECTION */}
              {(noticeReasonType === 'damaged_lost' || noticeReasonType === 'overdue_14_warning') && (
                <div
                  className={`space-y-3 p-4 rounded-xl border ${
                    noticeReasonType === 'overdue_14_warning'
                      ? 'border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/30'
                      : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/40'
                  }`}
                >
                  {noticeReasonType === 'overdue_14_warning' && (
                    <div className="px-3 py-2 rounded-lg bg-sky-100/80 dark:bg-sky-900/40 border border-sky-300/80 dark:border-sky-700 text-[11px] text-sky-900 dark:text-sky-100 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-sky-700 dark:text-sky-300 shrink-0 mt-0.5" />
                      <div>
                        <strong>โหมดใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน:</strong>{' '}
                        การบันทึกเอกสารนี้จะ<strong>ยังไม่สร้างรายการค่าปรับ</strong>ในบัญชีสมาชิก (ออกเป็นใบแจ้งเตือนเพื่อส่งให้สมาชิก/ผู้ปกครองเท่านั้น) หากภายหลังมีการแจ้งหนังสือหาย ระบบจะเปลี่ยนเอกสารนี้เป็นใบแจ้งหนี้หนังสือหาย/ชำรุดและตั้งค่าปรับตามขั้นตอนปกติให้อัตโนมัติ
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-bold text-slate-800 dark:text-slate-100">ลักษณะเหตุการณ์:</span>
                      {noticeReasonType === 'overdue_14_warning' ? (
                        <span className="font-semibold text-sky-900 dark:text-sky-200">
                          ไม่สามารถนำตัวเล่มมาส่งคืนห้องสมุดภายในวันที่กำหนด เกิน 14 วัน
                        </span>
                      ) : (
                        <>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                            <input
                              type="radio"
                              checked={noticeIncidentSubtype === 'lost'}
                              onChange={() => setNoticeIncidentSubtype('lost')}
                            />
                            หนังสือหาย
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                            <input
                              type="radio"
                              checked={noticeIncidentSubtype === 'damaged'}
                              onChange={() => setNoticeIncidentSubtype('damaged')}
                            />
                            หนังสือชำรุด
                          </label>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setNoticeBooks(prev => [
                          ...prev,
                          {
                            barcode: '',
                            title: '',
                            author: '',
                            isbn: '',
                            publisher: '',
                            publicationYear: '',
                            price: 0,
                            borrowedAt: '',
                            dueDate: getTodayIsoDate(),
                            overdueDays: noticeReasonType === 'overdue_14_warning' ? 15 : 0
                          }
                        ])
                      }
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มรายการหนังสือ
                    </button>
                  </div>

                  {noticeBooks.length === 0 ? (
                    <div className="p-3 bg-white dark:bg-slate-900 border border-dashed border-amber-300 dark:border-amber-700/80 rounded-lg text-center text-slate-500 dark:text-slate-400">
                      {noticeReasonType === 'overdue_14_warning'
                        ? 'ยังไม่มีรายการหนังสือ — กดปุ่ม "+ เพิ่มรายการหนังสือ" เพื่อกรอกรายละเอียดหนังสือที่ค้างส่งเกินกำหนด'
                        : 'ยังไม่มีรายการหนังสือ — กดปุ่ม "+ เพิ่มรายการหนังสือ" เพื่อกรอกรายละเอียดหนังสือที่หาย/ชำรุด'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {noticeBooks.map((bk, idx) => (
                        <div key={idx} className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              {bk.coverImage ? (
                                <img
                                  src={bk.coverImage}
                                  alt={bk.title}
                                  className="w-8 h-11 object-cover rounded border border-slate-200 dark:border-slate-700/80 shrink-0 bg-slate-50 dark:bg-slate-800/60"
                                />
                              ) : (
                                <div className="w-8 h-11 rounded border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center text-[9px] text-slate-400 shrink-0">
                                  ปก
                                </div>
                              )}
                              <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> เล่มที่ {idx + 1}
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleLookupBookRow(idx)}
                                className="px-2 py-1 text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded inline-flex items-center gap-1 cursor-pointer"
                                title="ดึงภาพปกและข้อมูลหนังสือจากระบบ"
                              >
                                <Search className="w-3 h-3" /> ดึงปกจากระบบ
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = noticeBooks.filter((_, i) => i !== idx);
                                  setNoticeBooks(next);
                                  setNoticeAmount(recalcDamagedLostTotal(next, noticeOverdueFineAmount, noticeProcessingFee));
                                }}
                                className="text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 p-1 rounded cursor-pointer"
                                title="ลบเล่มนี้"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">บาร์โค้ด</label>
                              <input
                                type="text"
                                value={bk.barcode}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, barcode: e.target.value } : r))
                                  )
                                }
                                onBlur={() => {
                                  if (!bk.coverImage && bk.barcode.trim()) handleLookupBookRow(idx);
                                }}
                                placeholder="0000003683"
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ชื่อเรื่อง *</label>
                              <input
                                type="text"
                                value={bk.title}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r))
                                  )
                                }
                                onBlur={() => {
                                  if (!bk.coverImage && bk.title.trim()) handleLookupBookRow(idx);
                                }}
                                placeholder="ชื่อหนังสือ"
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ผู้แต่ง</label>
                              <input
                                type="text"
                                value={bk.author || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, author: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ISBN</label>
                              <input
                                type="text"
                                value={bk.isbn || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, isbn: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">สำนักพิมพ์</label>
                              <input
                                type="text"
                                value={bk.publisher || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, publisher: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ปีที่พิมพ์</label>
                              <input
                                type="text"
                                value={bk.publicationYear || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, publicationYear: e.target.value } : r))
                                  )
                                }
                                placeholder="2566"
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ราคาหนังสือ (บาท)</label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={bk.price}
                                onChange={e => {
                                  const nextPrice = Number(e.target.value || 0);
                                  const next = noticeBooks.map((r, i) => (i === idx ? { ...r, price: nextPrice } : r));
                                  setNoticeBooks(next);
                                  setNoticeAmount(recalcDamagedLostTotal(next, noticeOverdueFineAmount, noticeProcessingFee));
                                }}
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-right font-bold text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">วันที่ยืม</label>
                              <input
                                type="date"
                                value={bk.borrowedAt || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, borrowedAt: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">วันกำหนดส่ง</label>
                              <input
                                type="date"
                                value={bk.dueDate || ''}
                                onChange={e =>
                                  setNoticeBooks(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, dueDate: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="text-[10px] text-slate-500 dark:text-slate-400 block">เกินกำหนด (วัน)</label>
                              <input
                                type="number"
                                min={0}
                                value={bk.overdueDays || 0}
                                onChange={e => {
                                  const d = Number(e.target.value || 0);
                                  const next = noticeBooks.map((r, i) => (i === idx ? { ...r, overdueDays: d } : r));
                                  setNoticeBooks(next);
                                  setNoticeOverdueDays(next.reduce((s, x) => s + Number(x.overdueDays || 0), 0));
                                }}
                                className="w-full px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-right text-[11px]"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Fee Breakdown for Lost/Damaged & Overdue 14-day Warning */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">ค้างส่งเกินกำหนด (วัน)</label>
                      <input
                        type="number"
                        min={0}
                        value={noticeOverdueDays}
                        onChange={e => setNoticeOverdueDays(Number(e.target.value || 0))}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">ค่าปรับเกินกำหนด (฿)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={noticeOverdueFineAmount}
                        onChange={e => {
                          const v = Number(e.target.value || 0);
                          setNoticeOverdueFineAmount(v);
                          setNoticeAmount(recalcDamagedLostTotal(noticeBooks, v, noticeProcessingFee));
                        }}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">ค่าดำเนินการ/ใบแจ้งหนี้ (฿)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={noticeProcessingFee}
                        onChange={e => {
                          const v = Number(e.target.value || 0);
                          setNoticeProcessingFee(v);
                          setNoticeAmount(recalcDamagedLostTotal(noticeBooks, noticeOverdueFineAmount, v));
                        }}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-amber-400 rounded-lg font-mono text-right font-bold text-amber-900 dark:text-amber-200"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        {noticeReasonType === 'overdue_14_warning'
                          ? 'ยอดประเมินชดใช้รวม (฿)'
                          : 'ยอดชดใช้เป็นเงินรวม (฿)'}
                      </label>
                      <input
                        type="number"
                        required
                        min={noticeReasonType === 'overdue_14_warning' ? 0 : 1}
                        step="0.01"
                        value={noticeAmount}
                        onChange={e => setNoticeAmount(Number(e.target.value || 0))}
                        className="w-full px-2.5 py-1.5 bg-amber-100/70 dark:bg-amber-900/45 border border-amber-500 rounded-lg font-mono text-right font-bold text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      รวมราคาหนังสือ ฿{formatThb(noticeBooks.reduce((s, b) => s + Number(b.price || 0), 0))} + ค่าปรับเกินกำหนด ฿{formatThb(noticeOverdueFineAmount)} + ค่าดำเนินการ ฿{formatThb(noticeProcessingFee)} = <strong>฿{formatThb(noticeAmount)}</strong> (กรณีหาหนังสือมาทดแทนเอง ชำระเฉพาะค่าปรับ ฿{formatThb(noticeOverdueFineAmount)})
                    </span>
                  </div>
                </div>
              )}

              {/* 3B. OVERDUE FINE SECTION (NO processing fee) */}
              {noticeReasonType === 'overdue_fine' && (
                <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-100">รายการหนังสือค้างส่งเกินกำหนด (ไม่มีค่าดำเนินการเพิ่มเติม)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setNoticeBooks(prev => [
                          ...prev,
                          {
                            barcode: '',
                            title: '',
                            author: '',
                            price: 0,
                            dueDate: getTodayIsoDate(),
                            overdueDays: 1,
                            overdueFine: 1
                          }
                        ])
                      }
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มรายการหนังสือ
                    </button>
                  </div>

                  {noticeBooks.length > 0 && (
                    <div className="space-y-2">
                      {noticeBooks.map((bk, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2 items-end p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg">
                          <div className="col-span-3">
                            <label className="text-[10px] text-slate-500 dark:text-slate-400 block">บาร์โค้ด</label>
                            <input
                              type="text"
                              value={bk.barcode}
                              onChange={e =>
                                setNoticeBooks(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, barcode: e.target.value } : r))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-[11px]"
                            />
                          </div>
                          <div className="col-span-4">
                            <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ชื่อเรื่อง</label>
                            <input
                              type="text"
                              value={bk.title}
                              onChange={e =>
                                setNoticeBooks(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-300 dark:border-slate-600 rounded text-[11px]"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="text-[10px] text-slate-500 dark:text-slate-400 block">เกิน (วัน)</label>
                            <input
                              type="number"
                              min={0}
                              value={bk.overdueDays || 0}
                              onChange={e => {
                                const d = Number(e.target.value || 0);
                                const next = noticeBooks.map((r, i) => (i === idx ? { ...r, overdueDays: d } : r));
                                setNoticeBooks(next);
                                setNoticeOverdueDays(next.reduce((s, x) => s + Number(x.overdueDays || 0), 0));
                              }}
                              className="w-full px-2 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-right text-[11px]"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="text-[10px] text-slate-500 dark:text-slate-400 block">ค่าปรับ (฿)</label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={bk.overdueFine || 0}
                              onChange={e => {
                                const f = Number(e.target.value || 0);
                                const next = noticeBooks.map((r, i) => (i === idx ? { ...r, overdueFine: f } : r));
                                setNoticeBooks(next);
                                const sumFine = Number(next.reduce((s, x) => s + Number(x.overdueFine || 0), 0).toFixed(2));
                                setNoticeOverdueFineAmount(sumFine);
                                if (sumFine > 0) setNoticeAmount(sumFine);
                              }}
                              className="w-full px-2 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-right font-bold text-[11px]"
                            />
                          </div>
                          <div className="col-span-1 text-right">
                            <button
                              type="button"
                              onClick={() => setNoticeBooks(prev => prev.filter((_, i) => i !== idx))}
                              className="text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 p-1 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนวันเกินกำหนดรวม</label>
                      <input
                        type="number"
                        min={0}
                        value={noticeOverdueDays}
                        onChange={e => setNoticeOverdueDays(Number(e.target.value || 0))}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ค่าดำเนินการ</label>
                      <input
                        type="text"
                        disabled
                        value="0.00 บาท (ไม่คิดค่าดำเนินการ)"
                        className="w-full px-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-lg text-slate-500 dark:text-slate-400"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ยอดค่าปรับสุทธิ (฿) *</label>
                      <input
                        type="number"
                        required
                        min={1}
                        step="0.01"
                        value={noticeAmount}
                        onChange={e => {
                          const v = Number(e.target.value || 0);
                          setNoticeAmount(v);
                          setNoticeOverdueFineAmount(v);
                        }}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 3C. MEMBERSHIP FEE SECTION */}
              {noticeReasonType === 'membership_fee' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/40">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รอบปีการศึกษา / ระยะเวลาสมาชิก</label>
                    <input
                      type="text"
                      value={noticeMembershipPeriod}
                      onChange={e => setNoticeMembershipPeriod(e.target.value)}
                      placeholder="เช่น ปีการศึกษา 2569 (1 ปี)"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ค่าธรรมเนียมสมาชิก (฿) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      value={noticeAmount}
                      onChange={e => setNoticeAmount(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                    />
                  </div>
                </div>
              )}

              {/* 3D. PRINTING SERVICE SECTION */}
              {noticeReasonType === 'printing_service' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวน</label>
                    <input
                      type="number"
                      min={1}
                      value={noticeServiceQty}
                      onChange={e => {
                        const q = Math.max(1, Number(e.target.value || 1));
                        setNoticeServiceQty(q);
                        setNoticeAmount(Number((q * noticeServiceUnitPrice).toFixed(2)));
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หน่วยนับ</label>
                    <input
                      type="text"
                      value={noticeServiceUnitLabel}
                      onChange={e => setNoticeServiceUnitLabel(e.target.value)}
                      placeholder="แผ่น / หน้า / ชุด"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ราคาต่อหน่วย (฿)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.25"
                      value={noticeServiceUnitPrice}
                      onChange={e => {
                        const p = Number(e.target.value || 0);
                        setNoticeServiceUnitPrice(p);
                        setNoticeAmount(Number((noticeServiceQty * p).toFixed(2)));
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รวมเงิน (฿) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      value={noticeAmount}
                      onChange={e => setNoticeAmount(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                    />
                  </div>
                </div>
              )}

              {/* 3E. OTHER SERVICE SECTION */}
              {noticeReasonType === 'other' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ทรัพยากร / งานอ้างอิง (ถ้ามี)</label>
                    <input
                      type="text"
                      value={noticeBookTitle}
                      onChange={e => setNoticeBookTitle(e.target.value)}
                      placeholder="ระบุชื่อหนังสือหรือบริการอ้างอิง"
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ยอดเงิน (฿) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      step="0.01"
                      value={noticeAmount}
                      onChange={e => setNoticeAmount(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                    />
                  </div>
                </div>
              )}

              {/* Common Description Field */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รายละเอียด / หมายเหตุบนใบแจ้งหนี้ *</label>
                <input
                  type="text"
                  required
                  value={noticeDesc}
                  onChange={e => setNoticeDesc(e.target.value)}
                  placeholder={
                    financeSettings.defaultProcessingFee > 0
                      ? `เช่น แจ้งหนังสือหาย 1 เล่ม + ค่าปรับเกินกำหนด 9 วัน + ค่าดำเนินการ ${financeSettings.defaultProcessingFee} บาท`
                      : 'เช่น แจ้งหนังสือหาย 1 เล่ม + ค่าปรับเกินกำหนด 9 วัน'
                  }
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => {
                    setShowNoticeModal(false);
                    setEditingNoticeId(null);
                  }}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />{' '}
                  {editingNoticeId ? 'บันทึกการแก้ไขและเปิดตัวอย่างพิมพ์' : 'บันทึกและเปิดตัวอย่างใบแจ้ง + ใบจ่าซอง'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE NOTICE CONFIRMATION */}
      {deletingNoticeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-md w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-rose-700 dark:text-rose-300">ยืนยันการลบใบแจ้งหนี้ ({deletingNoticeTarget.noticeNo})</h3>
              <button
                type="button"
                onClick={() => setDeletingNoticeTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 rounded-lg border border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200">
                ต้องการลบเอกสาร <strong>{deletingNoticeTarget.noticeNo}</strong> ของ{' '}
                <strong>{deletingNoticeTarget.memberName}</strong> (ยอดสุทธิ ฿{formatThb(deletingNoticeTarget.netAmount)})
                ออกจากรายการใบแจ้งหนี้หรือไม่?
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingNoticeTarget(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg font-semibold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const targetId = deletingNoticeTarget.id;
                    const ok = await onDeleteNotice(targetId);
                    if (ok !== false) {
                      setDeletingNoticeTarget(null);
                    }
                  }}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-semibold cursor-pointer"
                >
                  ยืนยันการลบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WAIVE FINE */}
      {waiveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-md w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">อนุมัติลดหย่อน / ยกเว้นค่าปรับ ({waiveTarget.noticeNo})</h3>
              <button type="button" onClick={() => setWaiveTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmWaive} className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700/80">
                <div className="font-semibold text-slate-900 dark:text-slate-100">{waiveTarget.memberName}</div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5">{waiveTarget.description} · ยอดค้างปัจจุบัน ฿{formatThb(waiveTarget.netAmount)}</div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนเงินที่ลดหย่อนให้ (฿)</label>
                <input
                  type="number"
                  min={1}
                  max={waiveTarget.netAmount}
                  step="0.01"
                  required
                  value={waiveAmount}
                  onChange={(e) => setWaiveAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ผู้อนุมัติ (หัวหน้าบรรณารักษ์ / ผู้บริหาร) *</label>
                <input type="text" required value={waiveApprover} onChange={(e) => setWaiveApprover(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เหตุผลการลดหย่อน/ยกเว้น *</label>
                <textarea rows={2} required value={waiveReason} onChange={(e) => setWaiveReason(e.target.value)} placeholder="เช่น กิจกรรมสัปดาห์ห้องสมุด / เหตุสุดวิสัยทางการแพทย์" className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setWaiveTarget(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">ยกเลิก</button>
                <button type="submit" className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-semibold cursor-pointer">ยืนยันลดหย่อน</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VOID RECEIPT */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-md w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-rose-700 dark:text-rose-300">ยืนยันการยกเลิกใบเสร็จ ({voidTarget.receiptNo})</h3>
              <button type="button" onClick={() => setVoidTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmVoid} className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 rounded-lg border border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200">
                การยกเลิกใบเสร็จจะกลับรายการรายรับจำนวน <strong>฿{formatThb(voidTarget.totalAmount)}</strong> ออกจากกระแสเงินสดและบันทึกประวัติตรวจสอบถาวร
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ผู้อนุมัติการยกเลิก *</label>
                <input type="text" required value={voidApprover} onChange={(e) => setVoidApprover(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เหตุผลในการยกเลิก *</label>
                <textarea rows={2} required value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="เช่น ออกยอดเงินผิดพลาด / ชำระซ้ำซ้อน" className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setVoidTarget(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">ปิด</button>
                <button type="submit" className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-semibold cursor-pointer">ยืนยันยกเลิกใบเสร็จ</button>
              </div>
            </form>
          </div>
        </div>
      )}

      </div>
      {/* MODAL: OFFICIAL FORMAL A4 RECEIPT / TAX-INVOICE PREVIEW */}
      {printingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ตัวอย่างใบเสร็จรับเงินอย่างเป็นทางการ (ขนาด A4) — {printingReceipt.receiptNo}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ผู้ชำระ: {printingReceipt.payerName} ({printingReceipt.payerCode}) · ยอดสุทธิ ฿{formatThb(printingReceipt.totalAmount)}
                  {printingReceipt.status === 'voided' ? ' · [ยกเลิกแล้ว / VOID]' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printOfficialReceiptA4(printingReceipt, printingReceiptLinkedNotice)}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" /> สั่งพิมพ์ใบเสร็จ (A4)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingReceipt(null)}
                  className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg cursor-pointer"
                  aria-label="ปิดตัวอย่างใบเสร็จ"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-200/80 dark:bg-slate-700/80 p-4 sm:p-6 flex justify-center">
              <div className="bg-white dark:bg-slate-900 shadow-xl border border-slate-300 dark:border-slate-600 w-full max-w-[794px] min-h-[1080px] overflow-hidden">
                <iframe
                  title={`Official Receipt A4 ${printingReceipt.receiptNo}`}
                  srcDoc={buildOfficialReceiptA4Html(printingReceipt, printingReceiptLinkedNotice)}
                  className="w-full h-[1080px] border-0 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: A4 PRINT PREVIEW FOR BILLING NOTICE + ENVELOPE */}
      {printingNotice && !printingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {noticePreviewTab === 'notice'
                    ? `ตัวอย่างก่อนพิมพ์ (ขนาด A4) — ${NOTICE_TEMPLATE_META[printingNotice.reasonType]?.docTitle || 'ใบแจ้งหนี้ห้องสมุด'}`
                    : `ใบจ่าหน้าซอง — ${printingNotice.memberName}`}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  เลขที่ {printingNotice.noticeNo} · {printingNotice.memberName} ({printingNotice.memberBarcode})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setNoticePreviewTab('notice')}
                    className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      noticePreviewTab === 'notice'
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" /> ใบแจ้งหนี้ (A4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoticePreviewTab('envelope')}
                    className={`px-3 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      noticePreviewTab === 'envelope'
                        ? 'bg-sky-700 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" /> ใบจ่าหน้าซอง
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    noticePreviewTab === 'notice'
                      ? printBillingNoticeA4(printingNotice)
                      : printBillingEnvelope(printingNotice)
                  }
                  className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  {noticePreviewTab === 'notice' ? 'สั่งพิมพ์ใบแจ้ง (A4)' : 'สั่งพิมพ์ใบจ่าหน้าซอง'}
                </button>
                <button
                  type="button"
                  onClick={() => printBillingNoticeWithEnvelope(printingNotice)}
                  className="px-3 py-2 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/45 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  title="พิมพ์ทั้งใบแจ้งหนี้ (หน้า 1) และใบจ่าหน้าซอง (หน้า 2) พร้อมกัน"
                >
                  <Mail className="w-3.5 h-3.5" /> พิมพ์ใบแจ้ง + ซอง
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingNotice(null)}
                  className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg cursor-pointer"
                  aria-label="ปิดตัวอย่างพิมพ์"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-200/80 dark:bg-slate-700/80 p-4 sm:p-6 flex justify-center">
              <div className="bg-white dark:bg-slate-900 shadow-xl border border-slate-300 dark:border-slate-600 w-full max-w-[794px] min-h-[1080px] overflow-hidden">
                <iframe
                  title={
                    noticePreviewTab === 'notice'
                      ? `A4 Preview ${printingNotice.noticeNo}`
                      : `Envelope Preview ${printingNotice.noticeNo}`
                  }
                  srcDoc={
                    noticePreviewTab === 'notice'
                      ? buildBillingNoticeA4Html(printingNotice)
                      : buildBillingEnvelopeHtml(printingNotice)
                  }
                  className="w-full h-[1080px] border-0 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: EDIT RECEIPT RETROACTIVELY */}
      {editingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditedReceipt}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 shrink-0">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  แก้ไขข้อมูลใบเสร็จรับเงินย้อนหลัง ({editingReceipt.receiptNo})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingReceipt(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                aria-label="ปิดหน้าต่างแก้ไขใบเสร็จ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่ใบเสร็จ *</label>
                  <input
                    type="text"
                    required
                    value={editRcpNo}
                    onChange={(e) => setEditRcpNo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่ออกใบเสร็จ *</label>
                  <input
                    type="date"
                    required
                    value={editRcpDate}
                    onChange={(e) => setEditRcpDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ชื่อผู้ชำระเงิน *</label>
                  <input
                    type="text"
                    required
                    value={editRcpPayerName}
                    onChange={(e) => setEditRcpPayerName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รหัสสมาชิก / อ้างอิง</label>
                  <input
                    type="text"
                    value={editRcpPayerCode}
                    onChange={(e) => setEditRcpPayerCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ระดับชั้น / สังกัด</label>
                  <input
                    type="text"
                    value={editRcpPayerClass}
                    onChange={(e) => setEditRcpPayerClass(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมวดบัญชีรายรับ</label>
                  <select
                    value={editRcpCategory}
                    onChange={(e) => setEditRcpCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="">-- ไม่ระบุหมวด --</option>
                    {incomeAccountCategories.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ช่องทางรับเงิน</label>
                  <select
                    value={editRcpMethod}
                    onChange={(e) => setEditRcpMethod(e.target.value as 'cash' | 'transfer' | 'qr')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="cash">เงินสด</option>
                    <option value="transfer">โอนเงินธนาคาร</option>
                    <option value="qr">QR Payment</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รูปแบบใบเสร็จ</label>
                  <select
                    value={editRcpFormat}
                    onChange={(e) => setEditRcpFormat(e.target.value as 'paper' | 'e_receipt')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="e_receipt">e-Receipt (อิเล็กทรอนิกส์)</option>
                    <option value="paper">ใบเสร็จกระดาษ (Print)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">รายการในใบเสร็จ</span>
                  <button
                    type="button"
                    onClick={() => setEditRcpItems(prev => [...prev, { description: '', amount: 0 }])}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                  >
                    + เพิ่มรายการ
                  </button>
                </div>
                {editRcpItems.map((it, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={it.description}
                      onChange={(e) =>
                        setEditRcpItems(prev => prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)))
                      }
                      placeholder="รายละเอียดรายการ"
                      className="flex-1 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      step="0.01"
                      value={it.amount}
                      onChange={(e) =>
                        setEditRcpItems(prev => prev.map((row, i) => (i === idx ? { ...row, amount: Number(e.target.value) } : row)))
                      }
                      className="w-28 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold bg-white dark:bg-slate-900"
                    />
                    {editRcpItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEditRcpItems(prev => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                        aria-label="ลบรายการ"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ผู้รับเงิน / เจ้าหน้าที่</label>
                  <input
                    type="text"
                    value={editRcpIssuedBy}
                    onChange={(e) => setEditRcpIssuedBy(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุ</label>
                  <input
                    type="text"
                    value={editRcpNotes}
                    onChange={(e) => setEditRcpNotes(e.target.value)}
                    placeholder="เหตุผลการแก้ไขหรือหมายเหตุเพิ่มเติม"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">ยอดรวมสุทธิใหม่</span>
                <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                  ฿{formatThb(editRcpItems.reduce((s, i) => s + Number(i.amount || 0), 0))}
                </span>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingReceipt(null)}
                className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" /> บันทึกการแก้ไขใบเสร็จ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE RECEIPT CONFIRMATION MODAL */}
      {deletingReceiptTarget && onDeleteReceipt && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between bg-rose-50/70 dark:bg-rose-950/30">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-bold text-sm">
                <Trash2 className="w-4 h-4" />
                ยืนยันการลบใบเสร็จรับเงิน
              </div>
              <button
                type="button"
                onClick={() => setDeletingReceiptTarget(null)}
                className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/40 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <p>คุณต้องการลบใบเสร็จรับเงินฉบับนี้ออกจากทะเบียนอย่างถาวรใช่หรือไม่?</p>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">เลขที่ใบเสร็จ:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{deletingReceiptTarget.receiptNo}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ผู้ชำระ:</span>
                  <span className="font-semibold">{deletingReceiptTarget.payerName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">ยอดเงิน:</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">฿{formatThb(deletingReceiptTarget.totalAmount)}</span>
                </div>
              </div>
              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                * ระบบจะลบรายการรายรับที่ผูกกับใบเสร็จนี้ในทะเบียนรายรับ-รายจ่ายห้องสมุดออกให้ตรงกันโดยอัตโนมัติ
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingReceiptTarget(null)}
                className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={async () => {
                  const idToDelete = deletingReceiptTarget.id;
                  const ok = await onDeleteReceipt(idToDelete);
                  if (ok !== false) {
                    setDeletingReceiptTarget(null);
                  }
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> ยืนยันลบใบเสร็จ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

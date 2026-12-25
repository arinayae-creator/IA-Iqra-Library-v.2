import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Search,
  User,
  Users,
  UserPlus,
  UserX,
  Edit3,
  Trash2,
  CreditCard,
  History,
  ArrowLeft,
  RotateCcw,
  Printer,
  Bookmark,
  Upload,
  GraduationCap,
  Barcode,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Download,
  ChevronDown,
  ChevronRight,
  ListFilter,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Plus,
  X,
  Check,
  Eye,
  EyeOff,
  FileText,
  MessageCircle,
  Monitor,
  Send,
  Copy
} from 'lucide-react';
import { MEMBER_DETAIL_SUB_IDS } from './MultiLevelSidebar';
import { isCheckedOutStatus, resolveBiblioStatusDescription, isAvailableBiblioStatus, BiblioStatusItem } from '../utils/systemAdminSqlGenerator';
import {
  broadcastLibrarySync,
  subscribeLibrarySync,
  subscribeVisibilityRefresh
} from '../utils/crossTabSync';
import { ReturnBookScanView } from './ReturnBookScanView';
import {
  analyzeMemberLostBookRounds,
  buildAutoFinePaymentSuggestion,
  buildConsolidatedLostNoticeItems,
  buildReceiptItemsFromNotice,
  classifyMemberAccountCategory,
  enrichReceiptItemsWithLinkedNotice,
  extractBarcodeFromAccountDesc,
  formatBahtCompact,
  isPaymentTransactionCodeOrDesc,
  resolveMemberAccountDisplayLabel
} from '../utils/lostBookBillingRules';
import {
  FINANCE_REPORT_SETTINGS_EVENT,
  loadFinanceReportSettings,
  loadFinanceReportSettingsSync
} from '../types/financeReportSettings';
import { PrivateChatWorkspace } from './PrivateChatWorkspace';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';
import {
  buildLibraryContactLine,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../utils/libraryDocumentSettings';
import {
  BillingNoticeInvoice,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  FinancialReceipt,
  MemberLostItemRecord,
  PaymentMethodOption,
  loadProcurementMasterSettings,
  loadProcurementMasterSettingsSync,
  mapPaymentMethodCodeToChannel
} from '../types/acquisitionFinance';
import {
  OpacFineMemberSummary,
  OpacFineReceiptSnapshot,
  OpacMemberFineInvoicePage,
  OpacMemberFineReceiptModal,
  OpacOverdueFineRecord,
  printOpacFineReceiptSlip
} from './OpacMemberFineDocuments';
import { printOfficialReceiptA4 } from './acquisition/billingNoticePrint';
import { printReportTableA4 } from '../utils/reportPdfExporter';
import { invalidatePortalConfigCache } from '../types/systemAdminPortal';
import {
  StudentCheckoutDisplayState,
  StudentDisplayBookLoan,
  StudentLoanConfirmationRecord,
  findLoanConfirmation,
  formatThaiConfirmDateTime,
  loadStudentLoanConfirmations,
  mergeConfirmationRecords,
  playStudentConfirmChime,
  publishStudentDisplayState,
  readStudentLoanConfirmationsLocal,
  subscribeStudentDisplayMessages
} from '../utils/studentCheckoutDisplay';

export interface MemberRecord {
  mbrid: number;
  barcode_nmbr: string;
  create_dt?: string;
  last_change_dt?: string;
  last_activity_dt?: string;
  active_reservations_count?: number;
  pre_name: string;
  first_name: string;
  last_name: string;
  nickname?: string;
  sex?: string;
  age?: string;
  address?: string;
  home_phone?: string;
  work_phone?: string;
  email?: string;
  classification: number;
  class: string;
  degree: string;
  academy: string;
  workplace?: string;
  is_active: 'Y' | 'N' | string;
  username?: string;
  password?: string;
  password_editable?: string;
  has_custom_password?: boolean;
  image_url?: string;
  expdate?: string | null;
  nfc?: string;
  line_user_id?: string;
  line_display_name?: string;
  line_picture_url?: string;
  line_linked_at?: string;
  fine_balance?: number;
  active_loans_count?: number;
}

export interface MemberAccountRow {
  mbrid: number;
  transid: number;
  create_dt: string;
  create_userid: number;
  transaction_type_cd: '+c' | '-p' | '-r' | string;
  amount: number;
  description: string;
}

export interface BiblioHistRow {
  bibid: number;
  copyid: number;
  status_cd: string;
  status_description?: string;
  status_begin_dt: string;
  due_back_dt: string | null;
  mbrid: number;
  renewal_count: number;
  book_id?: string;
  book_title?: string;
  book_author?: string;
  book_barcode?: string;
  call_number?: string;
  storage_location?: string;
  resource_type?: string;
  operator_name?: string;
}

export interface MemberPrivileges {
  classifyCode: number;
  classifyDescription: string;
  materialCd?: number;
  resourceType?: string;
  maxFines: number;
  checkoutLimit: number;
  renewalLimit: number;
  loanDays: number;
  finePerDay: number;
  maxReservations: number;
  matrix?: PrivilegeMatrixRule[];
}

export interface PrivilegeMatrixRule {
  material_cd: number;
  classification: number;
  memberType: string;
  resourceType: string;
  checkoutLimit: number;
  loanDays: number;
  finePerDay: number;
  renewalLimit: number;
  maxReservations: number;
}

export interface BookReservationItem {
  id: string;
  holdid?: number;
  bibid?: number;
  copyid?: number;
  user_id?: number | null;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_class: string;
  book_id: string;
  barcode: string;
  title: string;
  call_number?: string;
  resource_type: string;
  material_cd: number;
  status: 'active' | 'fulfilled' | 'cancelled' | 'expired';
  reserved_at: string;
  expires_at: string;
  operator_name?: string;
  book_author?: string;
  storage_location?: string;
  book_status?: string;
  book_due_date?: string;
  is_checked_out?: boolean;
}

interface CirculationMemberPanelProps {
  activeSubItemId: string;
  onSelectSubItemId: (id: string) => void;
  selectedMember: MemberRecord | null;
  onSelectMember: (member: MemberRecord | null) => void;
  books: any[];
  biblioStatuses: BiblioStatusItem[];
  branchesList?: string[];
  currentOperatorUsername?: string;
  libraryName?: string;
  onReturnBook?: (codeOrBookId: string) => Promise<any>;
  onShelveReturnBooks?: (payload: { bookIds?: string[]; logIds?: string[]; shelveAll?: boolean }) => Promise<any>;
  onQuickCheckoutBook?: (payload: {
    code: string;
    borrowerName: string;
    borrowerGrade: string;
    borrowerId?: string;
    dueDate: string;
    finePerDay?: number;
  }) => Promise<{ success: boolean; book?: any; error?: string }>;
  onOpenBookDetail?: (book: any) => void;
  onBookDataChanged?: () => void;
  adminAuthToken?: string;
  adminDisplayName?: string;
  adminSubtitle?: string;
  adminAvatarUrl?: string;
  uiLang?: 'th' | 'en';
}

function getMemberFullName(m: Partial<MemberRecord> | null | undefined): string {
  if (!m) return '';
  const pre = m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : '';
  return `${pre}${m.first_name || ''} ${m.last_name || ''}`.trim();
}

function getMemberInitials(m: Partial<MemberRecord> | null | undefined): string {
  if (!m) return '?';
  const f = String(m.first_name || '').trim().charAt(0);
  const l = String(m.last_name || '').trim().charAt(0);
  return `${f}${l}`.trim() || '?';
}

function isRenderableImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const s = String(url).trim();
  return s.startsWith('http://') || s.startsWith('https://') || s.startsWith('data:') || s.startsWith('/');
}

function formatThaiDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatThaiDateTime(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const raw = String(dateStr).trim();
  // Timezone-less DB timestamps are stored in Asia/Bangkok (UTC+7); append +07:00 so any browser renders exact Thailand time
  const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(raw)
    ? `${raw.replace(' ', 'T')}+07:00`
    : raw;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function addDaysYmd(days: number): string {
  const dt = new Date(Date.now() + days * 86400000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calcOverdueDays(dueStr?: string | null): number {
  if (!dueStr) return 0;
  const clean = String(dueStr).slice(0, 10);
  const due = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(due.getTime())) return 0;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.floor((today.getTime() - due.getTime()) / 86400000);
  return diff > 0 ? diff : 0;
}

const MemberAvatar: React.FC<{ member: Partial<MemberRecord>; sizeClass?: string; textClass?: string }> = ({
  member,
  sizeClass = 'w-20 h-24',
  textClass = 'text-xl'
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = resolveStaffAvatarSrc(member.image_url);
  useEffect(() => {
    setImgFailed(false);
  }, [member.image_url]);
  const validImg = isRenderableImageUrl(resolvedSrc) && !imgFailed;

  if (validImg && resolvedSrc) {
    return (
      <img
        src={resolvedSrc}
        alt={getMemberFullName(member)}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} object-cover rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex flex-col items-center justify-center font-bold select-none shrink-0`}
    >
      <span className={textClass}>{getMemberInitials(member)}</span>
      <span className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
        {member.barcode_nmbr || `#${member.mbrid || ''}`}
      </span>
    </div>
  );
};

// Native SVG Barcode visual for Member Print Cards (zero external URLs)
const MiniBarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const clean = String(code || '000000').trim();
  const bars = useMemo(() => {
    const out: { x: number; w: number }[] = [];
    let x = 2;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean.charCodeAt(i);
      const widths = [
        ((ch % 3) + 1) * 1.1,
        (((ch >> 2) % 2) + 1) * 1.1,
        (((ch >> 4) % 3) + 1) * 1.1,
        1.1
      ];
      for (let j = 0; j < widths.length; j++) {
        if (j % 2 === 0) out.push({ x, w: widths[j] });
        x += widths[j] + 0.9;
      }
    }
    return { bars: out, totalWidth: Math.max(x + 4, 80) };
  }, [clean]);

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${bars.totalWidth} 26`}
        className="w-full max-w-[140px] h-7"
        aria-label={`บาร์โค้ด ${clean}`}
      >
        {bars.bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={24} fill="#0f172a" />
        ))}
      </svg>
      <span className="text-[10px] font-mono font-bold tracking-widest text-slate-900 dark:text-slate-100 tabular-nums">
        *{clean}*
      </span>
    </div>
  );
};

export const CirculationMemberPanel: React.FC<CirculationMemberPanelProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  selectedMember,
  onSelectMember,
  books,
  biblioStatuses,
  branchesList,
  currentOperatorUsername = 'admin.fosiiz',
  libraryName = 'ห้องสมุด IAB IQRA',
  onReturnBook,
  onShelveReturnBooks,
  onQuickCheckoutBook,
  onOpenBookDetail,
  onBookDataChanged,
  adminAuthToken = '',
  adminDisplayName,
  adminSubtitle,
  adminAvatarUrl,
  uiLang = 'th'
}) => {
  // Core server data states
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [metaOptions, setMetaOptions] = useState<{
    classifications: any[];
    degrees: any[];
    materialTypes: any[];
    checkoutPrivs: any[];
    staffList: { staffid?: any; username: string; fullName: string; suspended_flg?: any }[];
    distinctClasses: string[];
    distinctDegrees: string[];
    distinctAcademies: string[];
  }>({
    classifications: [],
    degrees: [],
    materialTypes: [],
    checkoutPrivs: [],
    staffList: [],
    distinctClasses: [],
    distinctDegrees: [],
    distinctAcademies: []
  });

  // Master data synced directly with งานดูแลระบบ (mbr_classify_dm & mbr_degree_dm)
  const readSavedSysMemberTypes = (): any[] => {
    try {
      const raw = localStorage.getItem('iab_sys_member_types');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };
  const readSavedSysGradesPositions = (): any[] => {
    try {
      const raw = localStorage.getItem('iab_sys_grades_positions');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };
  const [sysMemberTypes, setSysMemberTypes] = useState<any[]>(readSavedSysMemberTypes);
  const [sysGradesPositions, setSysGradesPositions] = useState<any[]>(readSavedSysGradesPositions);
  const [liveMemberTypesOverride, setLiveMemberTypesOverride] = useState<any[] | null>(null);
  const [liveGradesOverride, setLiveGradesOverride] = useState<any[] | null>(null);

  // Notice banner
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showNotice = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setNotice({ message, type });
    setTimeout(() => {
      setNotice(prev => (prev?.message === message ? null : prev));
    }, 5500);
  }, []);

  // Member detail states (loaded when a member is selected)
  const [memberDetailLoading, setMemberDetailLoading] = useState(false);
  const [activeLoans, setActiveLoans] = useState<any[]>([]);
  const [memberHistory, setMemberHistory] = useState<BiblioHistRow[]>([]);
  const [memberAccounts, setMemberAccounts] = useState<MemberAccountRow[]>([]);
  const [fineBalance, setFineBalance] = useState<number>(0);
  const [editingAccountTx, setEditingAccountTx] = useState<MemberAccountRow | null>(null);
  const [editTxType, setEditTxType] = useState<string>('+c');
  const [editTxAmount, setEditTxAmount] = useState<string>('');
  const [editTxDesc, setEditTxDesc] = useState<string>('');
  const [editTxPaymentMethod, setEditTxPaymentMethod] = useState<string>('cash');
  const [isSavingEditTx, setIsSavingEditTx] = useState(false);
  const [deletingAccountTx, setDeletingAccountTx] = useState<MemberAccountRow | null>(null);
  const [isDeletingAccountTx, setIsDeletingAccountTx] = useState(false);
  const [memberPrivileges, setMemberPrivileges] = useState<MemberPrivileges | null>(null);
  const [privilegeMatrix, setPrivilegeMatrix] = useState<PrivilegeMatrixRule[]>([]);
  const [memberReservations, setMemberReservations] = useState<BookReservationItem[]>([]);
  const [showPrivilegeMatrixTable, setShowPrivilegeMatrixTable] = useState(false);

  // Student second-screen checkout confirmation state
  const [loanConfirmations, setLoanConfirmations] = useState<StudentLoanConfirmationRecord[]>(() =>
    readStudentLoanConfirmationsLocal()
  );
  const [studentConfirmBanner, setStudentConfirmBanner] = useState<{
    memberName: string;
    memberDegree?: string;
    confirmedCount: number;
    confirmedAt: string;
    bookTitles: string[];
  } | null>(null);
  const lastStudentConfirmTsRef = useRef<string>('');
  const seenConfirmIdsRef = useRef<Set<string>>(
    new Set(readStudentLoanConfirmationsLocal().map(r => r.id))
  );
  const latestDisplayStateRef = useRef<StudentCheckoutDisplayState | null>(null);

  // Search states (mbr_search)
  const [barcodeInput, setBarcodeInput] = useState('');
  const [keywordField, setKeywordField] = useState('all');
  const [keywordInput, setKeywordInput] = useState('');
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [advClass, setAdvClass] = useState('ALL');
  const [advDegree, setAdvDegree] = useState('ALL');
  const [advAcademy, setAdvAcademy] = useState('ALL');
  const [advStatus, setAdvStatus] = useState<'ALL' | 'Y' | 'N'>('ALL');
  const [advHasLoansOnly, setAdvHasLoansOnly] = useState(false);
  const [advHasFinesOnly, setAdvHasFinesOnly] = useState(false);

  const [facetClass, setFacetClass] = useState('ALL');
  const [facetDegree, setFacetDegree] = useState('ALL');
  const [facetStatus, setFacetStatus] = useState<'ALL' | 'Y' | 'N'>('ALL');
  const [searchPage, setSearchPage] = useState(1);
  const searchPageSize = 20;

  // Checkout inside Member Info (mbr_info)
  const [checkoutBookCode, setCheckoutBookCode] = useState('');
  const [checkoutDueDate, setCheckoutDueDate] = useState(() => addDaysYmd(7));
  const [checkoutDueDateManual, setCheckoutDueDateManual] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [lostCheckoutConfirm, setLostCheckoutConfirm] = useState<{ code: string; book: any } | null>(null);
  const [bookSearchPick, setBookSearchPick] = useState('');
  const [operatorRefreshTick, setOperatorRefreshTick] = useState(0);
  const checkoutBarcodeInputRef = useRef<HTMLInputElement>(null);
  const loadedMemberIdRef = useRef<number | null>(null);
  const memberDetailReqSeqRef = useRef<number>(0);
  const [printSheetType, setPrintSheetType] = useState<'none' | 'active_loans' | 'reservations'>('none');

  // Book reservation inside Member Info (mbr_info)
  const [reserveBookCode, setReserveBookCode] = useState('');
  const [reserveBookSearchPick, setReserveBookSearchPick] = useState('');
  const [isReservingBook, setIsReservingBook] = useState(false);

  // History sub-tab (mbr_history): separate borrow-return history vs reservation history
  const [historySubTab, setHistorySubTab] = useState<'loans' | 'ebooks' | 'reservations'>('loans');
  // E-Book active loans & circulation history for selected member (10 concurrent borrowers max, no fines, auto-return)
  const [memberEbookLoans, setMemberEbookLoans] = useState<any[]>([]);
  const [availableEbookCatalog, setAvailableEbookCatalog] = useState<any[]>([]);
  const [ebookCheckoutBookId, setEbookCheckoutBookId] = useState<string>('');
  const [isLoadingMemberEbooks, setIsLoadingMemberEbooks] = useState<boolean>(false);
  const [isMutatingEbookLoan, setIsMutatingEbookLoan] = useState<boolean>(false);

  useEffect(() => {
    const handleAfterPrint = () => setPrintSheetType('none');
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const triggerPrintSheet = useCallback((sheetType: 'active_loans' | 'reservations') => {
    setPrintSheetType(sheetType);
    setTimeout(() => {
      window.print();
    }, 90);
  }, []);

  // Edit Member form (mbr_edit)
  const [editForm, setEditForm] = useState<Partial<MemberRecord>>({});
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSendingMemberLineTest, setIsSendingMemberLineTest] = useState(false);

  // Add Member form (mbr_add)
  const [addForm, setAddForm] = useState({
    barcode_nmbr: '',
    pre_name: 'เด็กชาย',
    first_name: '',
    last_name: '',
    nickname: '',
    sex: 'ชาย',
    age: '',
    classification: undefined as number | undefined,
    class: '',
    degree: '',
    workplace: '',
    home_phone: '',
    work_phone: '',
    email: '',
    address: '',
    username: '',
    password: '',
    nfc: '',
    line_user_id: '',
    expdate: addDaysYmd(365 * 3),
    image_url: ''
  });
  const [addUsernameManual, setAddUsernameManual] = useState(false);
  const [addPasswordManual, setAddPasswordManual] = useState(false);
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [isCreatingMember, setIsCreatingMember] = useState(false);

  // Delete Member state (mbr_delete)
  const [forceDeleteWithLoans, setForceDeleteWithLoans] = useState(false);
  const [isDeletingMember, setIsDeletingMember] = useState(false);

  // Account / Fine transaction form (mbr_account)
  const [transactionTypes, setTransactionTypes] = useState<Array<{ code: string; description: string; default_flg?: string }>>([
    { code: '-p', description: 'ชำระค่าปรับเกินกำหนด', default_flg: 'Y' },
    { code: '+c', description: 'ค่าปรับเกินกำหนด', default_flg: 'N' },
    { code: '+n', description: 'ค่าปรับหนังสือหาย/ชำรุด', default_flg: 'N' },
    { code: '-r', description: 'ชำระค่าปรับหนังสือหาย/ชำรุด', default_flg: 'Y' },
    { code: '-s', description: 'เครดิต', default_flg: 'N' }
  ]);
  const [dbPaymentMethods, setDbPaymentMethods] = useState<PaymentMethodOption[]>(
    () => loadProcurementMasterSettingsSync().paymentMethods
  );
  const [txType, setTxType] = useState<string>('-p');
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [selectedLostRoundDate, setSelectedLostRoundDate] = useState<string>('');
  const [txPaymentMethod, setTxPaymentMethod] = useState<string>(() => {
    const list = loadProcurementMasterSettingsSync().paymentMethods;
    return list.find(m => m.code === 'cash')?.code || list[0]?.code || 'cash';
  });
  const [isSubmittingTx, setIsSubmittingTx] = useState(false);
  const [memberLostItems, setMemberLostItems] = useState<MemberLostItemRecord[]>([]);
  const [memberBillingNotices, setMemberBillingNotices] = useState<BillingNoticeInvoice[]>([]);
  const [memberBillingReceipts, setMemberBillingReceipts] = useState<FinancialReceipt[]>([]);
  const [accountLedgerFilter, setAccountLedgerFilter] = useState<'all' | 'charges' | 'payments'>('all');
  const [lostCompensationOption, setLostCompensationOption] = useState<'pay_money' | 'replace_book' | 'found_book'>('pay_money');
  const [selectedLostItemKey, setSelectedLostItemKey] = useState<string>('');
  const [isResolvingLostBook, setIsResolvingLostBook] = useState(false);
  const [slipPreviewReceipt, setSlipPreviewReceipt] = useState<
    (OpacFineReceiptSnapshot & { status?: 'issued' | 'voided'; voidReason?: string }) | null
  >(null);
  const [slipPreviewInvoice, setSlipPreviewInvoice] = useState<OpacOverdueFineRecord | null>(null);

  const [defaultProcessingFee, setDefaultProcessingFee] = useState<number>(
    () => loadFinanceReportSettingsSync().defaultProcessingFee
  );
  const [includeProcessingFee, setIncludeProcessingFee] = useState(false);

  useEffect(() => {
    let active = true;
    const refreshFee = (forceRefresh = false) => {
      loadFinanceReportSettings({ forceRefresh })
        .then(cfg => {
          if (active && cfg && typeof cfg.defaultProcessingFee === 'number') {
            setDefaultProcessingFee(cfg.defaultProcessingFee);
          }
        })
        .catch(() => {});
    };
    refreshFee(true);
    const onCustomUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail && typeof detail.defaultProcessingFee === 'number') {
        setDefaultProcessingFee(detail.defaultProcessingFee);
      } else {
        refreshFee(true);
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'iab_finance_report_settings') {
        setDefaultProcessingFee(loadFinanceReportSettingsSync().defaultProcessingFee);
      }
    };
    window.addEventListener(FINANCE_REPORT_SETTINGS_EVENT, onCustomUpdate);
    window.addEventListener('storage', onStorage);
    const unsubCrossTab = subscribeLibrarySync((topic) => {
      if (topic === 'finance_settings') refreshFee(true);
    });
    return () => {
      active = false;
      window.removeEventListener(FINANCE_REPORT_SETTINGS_EVENT, onCustomUpdate);
      window.removeEventListener('storage', onStorage);
      unsubCrossTab();
    };
  }, []);

  const lostRoundAnalysis = useMemo(
    () => analyzeMemberLostBookRounds(memberAccounts, defaultProcessingFee),
    [memberAccounts, defaultProcessingFee]
  );

  // Unpaid lost items ONLY — eligible for Case 2 (replace_book) or Case 3 (found_book) resolution
  const resolvableLostItems = useMemo(() => {
    const fromServer = memberLostItems.filter(
      item => item.status === 'ค้างชำระ' || item.status === 'ชำระบางส่วน'
    );
    if (fromServer.length > 0) return fromServer;
    const fallback: MemberLostItemRecord[] = [];
    for (const round of lostRoundAnalysis.unpaidRounds) {
      for (const bk of round.books) {
        if (bk.remaining <= 0.009) continue;
        fallback.push({
          id: `round_${round.roundDate}_${bk.transid}`,
          mbrid: selectedMember?.mbrid || 0,
          book_id: '',
          barcode: bk.barcode || '-',
          title: bk.title,
          noticeNo: '-',
          bookPrice: bk.price,
          processingFee: round.processingFee,
          overdueFine: round.overdueTotal,
          totalWithProcessingFee: Number((bk.price + round.processingFee).toFixed(2)),
          status: round.paidAmount > 0.009 ? 'ชำระบางส่วน' : 'ค้างชำระ',
          resolutionType: null,
          reportedAt: bk.createDt || round.roundDate,
          paidAt: '',
          paymentMethod: '-',
          operatorName: '-',
          roundDate: round.roundDate,
          roundKey: round.roundKey || round.roundDate,
          chargeTransid: bk.transid,
          unpaidBookRemaining: bk.remaining,
          unpaidProcessingFeeRemaining: round.processingFeeRemaining,
        });
      }
    }
    return fallback;
  }, [memberLostItems, lostRoundAnalysis.unpaidRounds, selectedMember?.mbrid]);

  const computeClearBreakdownForLostItem = useCallback(
    (item?: MemberLostItemRecord | null): { bookAmt: number; procAmt: number; totalAmt: number } => {
      if (!item) return { bookAmt: 0, procAmt: 0, totalAmt: 0 };
      const itemBarNorm = String(item.barcode || '').trim().toLowerCase().replace(/^0+/, '');
      const itemTitleLower = String(item.title || '').trim().toLowerCase();

      const matchedUnpaidRound =
        lostRoundAnalysis.unpaidRounds.find(r => item.roundKey && r.roundKey === item.roundKey) ||
        lostRoundAnalysis.unpaidRounds.find(r =>
          item.chargeTransid ? r.books.some(b => b.transid === item.chargeTransid) : false
        ) ||
        lostRoundAnalysis.unpaidRounds.find(r =>
          r.books.some(b => {
            const bNorm = String(b.barcode || '').trim().toLowerCase().replace(/^0+/, '');
            if (itemBarNorm && itemBarNorm !== '-' && bNorm && bNorm === itemBarNorm) return true;
            if (itemTitleLower && b.title.trim().toLowerCase() === itemTitleLower) return true;
            return false;
          })
        );

      const matchedRoundBook = matchedUnpaidRound?.books.find(b => {
        if (item.chargeTransid && b.transid === item.chargeTransid) return true;
        const bNorm = String(b.barcode || '').trim().toLowerCase().replace(/^0+/, '');
        if (itemBarNorm && itemBarNorm !== '-' && bNorm && bNorm === itemBarNorm) return true;
        if (itemTitleLower && b.title.trim().toLowerCase() === itemTitleLower) return true;
        return false;
      });

      const itemRoundKey = matchedUnpaidRound?.roundKey || item.roundKey || item.roundDate || '';
      const otherSameRoundUnpaid = matchedUnpaidRound
        ? matchedUnpaidRound.books.some(
            b =>
              b.remaining > 0.009 &&
              (!matchedRoundBook || b.transid !== matchedRoundBook.transid)
          )
        : resolvableLostItems.some(
            other =>
              other.id !== item.id &&
              Boolean(itemRoundKey && (other.roundKey || other.roundDate || '') === itemRoundKey)
          );

      const bookAmt = Number(
        (matchedRoundBook?.remaining ?? item.unpaidBookRemaining ?? item.bookPrice ?? 0).toFixed(2)
      );
      const rawProcRemaining = matchedUnpaidRound
        ? Number(matchedUnpaidRound.processingFeeRemaining || 0)
        : Number(item.unpaidProcessingFeeRemaining ?? 0);
      const procAmt = otherSameRoundUnpaid ? 0 : Number(Math.max(0, rawProcRemaining).toFixed(2));
      return {
        bookAmt,
        procAmt,
        totalAmt: Number((bookAmt + procAmt).toFixed(2)),
      };
    },
    [resolvableLostItems, lostRoundAnalysis.unpaidRounds]
  );

  useEffect(() => {
    if (resolvableLostItems.length === 0) {
      setSelectedLostItemKey('');
      setLostCompensationOption('pay_money');
    } else if (!resolvableLostItems.some(i => i.id === selectedLostItemKey)) {
      setSelectedLostItemKey(resolvableLostItems[0].id);
    }
  }, [resolvableLostItems, selectedLostItemKey]);

  // Auto-populate full clearable amount & description when Case 2 or Case 3 is chosen or selected lost book changes
  useEffect(() => {
    if (lostCompensationOption !== 'replace_book' && lostCompensationOption !== 'found_book') return;
    const target =
      resolvableLostItems.find(i => i.id === selectedLostItemKey) || resolvableLostItems[0];
    if (!target) return;
    const { procAmt, totalAmt } = computeClearBreakdownForLostItem(target);
    setTxAmount(totalAmt > 0 ? totalAmt.toFixed(2) : '0.00');
    const reasonLabel =
      lostCompensationOption === 'found_book'
        ? 'ลดหย่อน (พบหนังสือ)'
        : 'ลดหย่อน (ซื้อหนังสือเล่มใหม่มาทดแทน)';
    const procSuffix =
      procAmt <= 0.009
        ? ''
        : ` + ค่าดำเนินการ ${formatBahtCompact(procAmt)} บาท`;
    setTxDesc(`${reasonLabel}: ${target.title}${procSuffix}`);
  }, [lostCompensationOption, selectedLostItemKey, resolvableLostItems, computeClearBreakdownForLostItem]);

  const activeLostRound = useMemo(() => {
    if (lostRoundAnalysis.unpaidRounds.length === 0) return null;
    return (
      lostRoundAnalysis.unpaidRounds.find(r => r.roundDate === selectedLostRoundDate) ||
      lostRoundAnalysis.unpaidRounds[0]
    );
  }, [lostRoundAnalysis, selectedLostRoundDate]);

  // Group & order transaction types: ค่าปรับเกินกำหนด, ค่าปรับหนังสือหาย/ชำรุด | ชำระค่าปรับ, ชำระค่าปรับหนังสือหาย/ชำรุด, ชำระค่าดำเนินการห้องสมุด | เครดิต
  const groupedTransactionTypes = useMemo(() => {
    const rankOf = (t: { code: string; description: string }): { group: 0 | 1 | 2; order: number } => {
      const code = String(t.code || '').trim().toLowerCase();
      const desc = String(t.description || '').trim();
      if (code === '+c' || (/ค่าปรับเกินกำหนด/.test(desc) && !/ชำระ/.test(desc))) {
        return { group: 0, order: 1 };
      }
      if (code === '+n' || (/หาย|ชำรุด/.test(desc) && !/ชำระ/.test(desc))) {
        return { group: 0, order: 2 };
      }
      if (code.startsWith('+')) {
        return { group: 0, order: 9 };
      }
      if (code === '-p' || desc === 'ชำระค่าปรับ') {
        return { group: 1, order: 1 };
      }
      if (code === '-r' || (/ชำระ/.test(desc) && /หาย|ชำรุด/.test(desc))) {
        return { group: 1, order: 2 };
      }
      if (code === '-q' || (/ชำระ/.test(desc) && /ดำเนินการ/.test(desc))) {
        return { group: 1, order: 3 };
      }
      if (isPaymentTransactionCodeOrDesc(code, desc)) {
        return { group: 1, order: 9 };
      }
      if (code === '-s' || /เครดิต/.test(desc)) {
        return { group: 2, order: 1 };
      }
      return { group: 2, order: 9 };
    };

    const groups: Array<{
      label: string;
      items: Array<{ code: string; description: string; default_flg?: string }>;
    }> = [
      { label: 'รายการค่าปรับ', items: [] },
      { label: 'รายการชำระเงิน', items: [] },
      { label: 'เครดิต / ปรับปรุงบัญชี', items: [] }
    ];

    const normalizedTypes = transactionTypes.map(t => {
      const code = String(t.code || '').trim().toLowerCase();
      const desc = String(t.description || '').trim();
      if (code === '-p' && (desc === 'ชำระค่าปรับ' || !desc)) {
        return { ...t, description: 'ชำระค่าปรับเกินกำหนด' };
      }
      if (code === '+c' && (desc === 'ค่าปรับ' || !desc)) {
        return { ...t, description: 'ค่าปรับเกินกำหนด' };
      }
      return t;
    });

    const sorted = [...normalizedTypes].sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      if (ra.group !== rb.group) return ra.group - rb.group;
      return ra.order - rb.order;
    });

    for (const t of sorted) {
      groups[rankOf(t).group].items.push(t);
    }
    return groups.filter(g => g.items.length > 0);
  }, [transactionTypes]);

  const selectedTxMeta = useMemo(
    () => transactionTypes.find(t => t.code === txType || t.code.toLowerCase() === txType.toLowerCase()),
    [transactionTypes, txType]
  );

  const isSelectedTxPayment = isPaymentTransactionCodeOrDesc(txType, selectedTxMeta?.description);
  const isSelectedTxProcPayment =
    isSelectedTxPayment &&
    (txType.toLowerCase() === '-q' ||
      (/ดำเนินการ/.test(String(selectedTxMeta?.description || '')) &&
        !/หาย|ชำรุด/.test(String(selectedTxMeta?.description || ''))));
  const isSelectedTxLostPayment =
    isSelectedTxPayment &&
    !isSelectedTxProcPayment &&
    (/หาย|ชำรุด/.test(String(selectedTxMeta?.description || '')) || txType.toLowerCase() === '-r');
  const isSelectedTxOverduePayment =
    isSelectedTxPayment && !isSelectedTxLostPayment && !isSelectedTxProcPayment;

  const overdueChargeDbCode = useMemo(() => {
    const matched =
      transactionTypes.find(t => t.code.toLowerCase() === '+c') ||
      transactionTypes.find(
        t =>
          t.code.startsWith('+') &&
          /เกินกำหนด|ค้างส่ง/.test(t.description) &&
          !/หาย|ชำรุด/.test(t.description)
      );
    return matched?.code || '+c';
  }, [transactionTypes]);

  const lostChargeDbCode = useMemo(() => {
    const matched =
      transactionTypes.find(t => t.code.toLowerCase() === '+n') ||
      transactionTypes.find(t => t.code.startsWith('+') && /หาย|ชำรุด/.test(t.description));
    return matched?.code || '+n';
  }, [transactionTypes]);

  const overduePayDbCode = useMemo(() => {
    const matched =
      transactionTypes.find(t => t.code.toLowerCase() === '-p') ||
      transactionTypes.find(
        t =>
          isPaymentTransactionCodeOrDesc(t.code, t.description) &&
          !/หาย|ชำรุด|ดำเนินการ/.test(t.description)
      );
    return matched?.code || '-p';
  }, [transactionTypes]);

  const lostPayDbCode = useMemo(() => {
    const matched =
      transactionTypes.find(
        t => isPaymentTransactionCodeOrDesc(t.code, t.description) && /หาย|ชำรุด/.test(t.description)
      ) || transactionTypes.find(t => t.code.toLowerCase() === '-r');
    return matched?.code || overduePayDbCode;
  }, [transactionTypes, overduePayDbCode]);

  const inferTxCodeForText = useCallback(
    (currentCode: string, text: string): string => {
      const trimmed = String(text || '').trim();
      if (!trimmed) return currentCode;
      const curMeta = transactionTypes.find(
        t => t.code === currentCode || t.code.toLowerCase() === currentCode.toLowerCase()
      );
      const curLower = String(currentCode || '').trim().toLowerCase();
      const curIsCredit =
        curLower === '-s' ||
        curLower === '-c' ||
        (/ยกเว้น|ลดหนี้|เครดิต/i.test(String(curMeta?.description || '')) && !/ชำระ/.test(String(curMeta?.description || '')));

      const explicitPaymentText = /^ชำระ|รับชำระ/.test(trimmed);
      const explicitChargeText =
        /^ค่าปรับ|^แจ้งหนังสือหาย|^แจ้งหนังสือชำรุด|^ค่าซ่อมหนังสือ|^ค่าดำเนินการ|^ค่าชดใช้/.test(trimmed) &&
        !explicitPaymentText;

      if (curIsCredit && !explicitPaymentText && !explicitChargeText) {
        return currentCode;
      }

      const isPaySide = explicitPaymentText
        ? true
        : explicitChargeText
          ? false
          : isPaymentTransactionCodeOrDesc(currentCode, curMeta?.description);

      const hasExplicitOverdueKeyword =
        /^(?:ชำระ)?(?:ค่าปรับ)?เกินกำหนด|^ค่าปรับล่าสุด|^ชำระค่าปรับค้างส่ง|^ค่าปรับค้างส่ง|เกินกำหนด|ค้างส่ง|ล่าช้า|overdue/i.test(
          trimmed
        );
      const hasExplicitLostOrProcKeyword =
        /หนังสือหาย|หนังสือชำรุด|สูญหาย|ชำรุด|ชดใช้หนังสือ|แจ้งหนังสือหาย|แจ้งหนังสือชำรุด|ค่าซ่อมหนังสือ|ค่าดำเนินการ|lost|damaged/i.test(
          trimmed
        );

      if (!hasExplicitOverdueKeyword && !hasExplicitLostOrProcKeyword) {
        return currentCode;
      }

      const kind = classifyMemberAccountCategory({
        code: isPaySide ? '-p' : '+c',
        description: trimmed
      });
      if (kind === 'lost_damaged') {
        return isPaySide ? lostPayDbCode : lostChargeDbCode;
      }
      if (kind === 'overdue') {
        return isPaySide ? overduePayDbCode : overdueChargeDbCode;
      }
      return currentCode;
    },
    [transactionTypes, overdueChargeDbCode, lostChargeDbCode, overduePayDbCode, lostPayDbCode]
  );

  const autoPaymentMode: 'all' | 'overdue_only' | 'lost_only' | 'processing_only' = isSelectedTxProcPayment
    ? 'processing_only'
    : isSelectedTxLostPayment
      ? 'lost_only'
      : isSelectedTxOverduePayment
        ? 'overdue_only'
        : 'all';

  const autoStandardPaymentSuggestion = useMemo(
    () =>
      buildAutoFinePaymentSuggestion(memberAccounts, {
        defaultProcessingFee,
        mode: autoPaymentMode,
        roundDate: selectedLostRoundDate || undefined,
        targetAmount: fineBalance
      }),
    [memberAccounts, defaultProcessingFee, autoPaymentMode, selectedLostRoundDate, fineBalance]
  );

  const applyLostRoundAutoFill = useCallback(
    (round: typeof activeLostRound, includeOverdue = false) => {
      if (!round) return;
      const targetAmt = includeOverdue
        ? round.grandRemaining
        : round.lostPlusProcRemaining > 0.009
          ? round.lostPlusProcRemaining
          : round.grandRemaining;
      if (targetAmt > 0) {
        setTxAmount(targetAmt.toFixed(2));
      }
      if (includeOverdue && round.overdueRemaining > 0.009) {
        if (round.lostPlusProcRemaining <= 0.009) {
          const ovSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
            defaultProcessingFee,
            mode: 'all',
            roundDate: round.roundDate,
            targetAmount: round.overdueRemaining
          });
          setTxDesc(ovSuggestion.description);
        } else {
          const overdueTag =
            round.overdueDays > 0
              ? ` + ค่าปรับเกินกำหนด ${round.overdueDays} วัน ${round.overdueRemaining} บาท`
              : ` + ค่าปรับเกินกำหนด ${round.overdueRemaining} บาท`;
          setTxDesc(`${round.autoPaymentNote}${overdueTag}`);
        }
      } else if (round.lostPlusProcRemaining <= 0.009 && round.overdueRemaining > 0.009) {
        // Lost book + processing fee already settled -> switch to overdue payment type & describe remaining overdue fine
        setTxType(overduePayDbCode);
        const ovSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
          defaultProcessingFee,
          mode: 'overdue_only',
          roundDate: round.roundDate,
          targetAmount: round.overdueRemaining
        });
        setTxDesc(ovSuggestion.description);
      } else {
        setTxDesc(round.autoPaymentNote);
      }
    },
    [memberAccounts, defaultProcessingFee, overduePayDbCode]
  );

  // Auto-select initial payment type when switching to a member with unpaid fines
  const lastAutoSelectedTxKeyRef = useRef<string>('');
  useEffect(() => {
    if (!selectedMember?.mbrid || memberAccounts.length === 0) return;
    const syncKey = `${selectedMember.mbrid}:${memberAccounts.length}:${fineBalance.toFixed(2)}`;
    if (lastAutoSelectedTxKeyRef.current === syncKey) return;
    lastAutoSelectedTxKeyRef.current = syncKey;
    if (fineBalance <= 0.009) return;
    if (!isSelectedTxPayment) return;

    const ovCheck = buildAutoFinePaymentSuggestion(memberAccounts, {
      defaultProcessingFee,
      mode: 'overdue_only',
      targetAmount: fineBalance
    });
    const hasUnpaidLostOrProc = Boolean(activeLostRound && activeLostRound.lostPlusProcRemaining > 0.009);
    const hasUnpaidOverdue = ovCheck.amount > 0.009;

    if (hasUnpaidLostOrProc && !hasUnpaidOverdue) {
      setTxType(lostPayDbCode);
    } else if (hasUnpaidOverdue && !hasUnpaidLostOrProc) {
      setTxType(overduePayDbCode);
    }
  }, [
    selectedMember?.mbrid,
    memberAccounts,
    fineBalance,
    isSelectedTxPayment,
    defaultProcessingFee,
    activeLostRound,
    lostPayDbCode,
    overduePayDbCode
  ]);

  useEffect(() => {
    if (lostRoundAnalysis.unpaidRounds.length > 0) {
      const exists = lostRoundAnalysis.unpaidRounds.some(r => r.roundDate === selectedLostRoundDate);
      if (!exists) {
        setSelectedLostRoundDate(lostRoundAnalysis.unpaidRounds[0].roundDate);
      }
    } else if (selectedLostRoundDate) {
      setSelectedLostRoundDate('');
    }
  }, [lostRoundAnalysis.unpaidRounds, selectedLostRoundDate]);

  const skipNextTxTypeAutoFillRef = useRef<boolean>(false);

  useEffect(() => {
    if (skipNextTxTypeAutoFillRef.current) {
      skipNextTxTypeAutoFillRef.current = false;
      return;
    }
    if (lostCompensationOption === 'replace_book' || lostCompensationOption === 'found_book') return;
    if (isSelectedTxProcPayment) {
      setTxAmount(autoStandardPaymentSuggestion.amount > 0.009 ? autoStandardPaymentSuggestion.amount.toFixed(2) : '');
      setTxDesc(autoStandardPaymentSuggestion.description || '');
    } else if (isSelectedTxLostPayment && activeLostRound) {
      applyLostRoundAutoFill(activeLostRound, false);
    } else if (isSelectedTxOverduePayment) {
      if (autoStandardPaymentSuggestion.amount > 0.009) {
        setTxAmount(autoStandardPaymentSuggestion.amount.toFixed(2));
        setTxDesc(autoStandardPaymentSuggestion.description || '');
      } else {
        setTxAmount('');
        setTxDesc('');
      }
    } else if (isSelectedTxPayment) {
      if (fineBalance > 0.009 && autoStandardPaymentSuggestion.description) {
        setTxAmount(
          autoStandardPaymentSuggestion.amount > 0.009
            ? autoStandardPaymentSuggestion.amount.toFixed(2)
            : fineBalance.toFixed(2)
        );
        setTxDesc(autoStandardPaymentSuggestion.description);
      } else if (fineBalance <= 0.009) {
        setTxDesc('');
      }
    }
  }, [
    lostCompensationOption,
    isSelectedTxPayment,
    isSelectedTxLostPayment,
    isSelectedTxProcPayment,
    isSelectedTxOverduePayment,
    activeLostRound,
    applyLostRoundAutoFill,
    fineBalance,
    autoStandardPaymentSuggestion
  ]);

  useEffect(() => {
    let active = true;
    fetch('/api/transaction-types')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active || !data?.success || !Array.isArray(data.types) || data.types.length === 0) return;
        setTransactionTypes(data.types);
        const preferred =
          data.types.find((t: any) => String(t.code).toLowerCase() === '-p') ||
          data.types.find((t: any) => String(t.default_flg).toUpperCase() === 'Y') ||
          data.types[0];
        if (preferred?.code) {
          setTxType(prev => (data.types.some((t: any) => t.code === prev) ? prev : preferred.code));
        }
      })
      .catch(() => {});

    loadProcurementMasterSettings()
      .then(ms => {
        if (!active || !ms?.paymentMethods?.length) return;
        setDbPaymentMethods(ms.paymentMethods);
        setTxPaymentMethod(prev =>
          ms.paymentMethods.some(p => p.code === prev)
            ? prev
            : ms.paymentMethods.find(p => p.code === 'cash')?.code || ms.paymentMethods[0].code
        );
      })
      .catch(() => {});

    const onMasterUpdated = (evt?: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      const list: PaymentMethodOption[] =
        detail?.paymentMethods?.length > 0
          ? detail.paymentMethods
          : loadProcurementMasterSettingsSync().paymentMethods;
      if (list.length > 0) {
        setDbPaymentMethods(list);
      }
    };
    window.addEventListener('iab_acq_master_settings_updated', onMasterUpdated);
    return () => {
      active = false;
      window.removeEventListener('iab_acq_master_settings_updated', onMasterUpdated);
    };
  }, []);

  const resolveTxTypeDescription = useCallback(
    (code?: string) => {
      const normalized = String(code || '').trim();
      const matched = transactionTypes.find(
        t => t.code === normalized || t.code.toLowerCase() === normalized.toLowerCase()
      );
      if (normalized.toLowerCase() === '-p') {
        const d = String(matched?.description || '').trim();
        return !d || d === 'ชำระค่าปรับ' ? 'ชำระค่าปรับเกินกำหนด' : d;
      }
      if (matched?.description) return matched.description;
      if (normalized.toLowerCase() === '+c') return 'ค่าปรับเกินกำหนด';
      if (normalized.toLowerCase() === '+n') return 'ค่าปรับหนังสือหาย/ชำรุด';
      if (normalized.toLowerCase() === '-q') return 'ชำระค่าปรับหนังสือหาย/ชำรุด';
      if (normalized.toLowerCase() === '-r') return 'ชำระค่าปรับหนังสือหาย/ชำรุด';
      if (normalized.toLowerCase() === '-s') return 'เครดิต';
      return normalized.startsWith('+') ? 'ค่าปรับเกินกำหนด' : 'รายการปรับปรุงบัญชี';
    },
    [transactionTypes]
  );

  // Return Resources view (circ_return)
  const [returnScanCode, setReturnScanCode] = useState('');
  const [isReturningBook, setIsReturningBook] = useState(false);
  const [lastReturnOutcome, setLastReturnOutcome] = useState<any>(null);
  const [returnCartLogs, setReturnCartLogs] = useState<any[]>([]);

  // Print Card view (mbr_print_card)
  const [cardSearch, setCardSearch] = useState('');
  const [cardClassFilter, setCardClassFilter] = useState('ALL');
  const [selectedCardIds, setSelectedCardIds] = useState<Set<number>>(new Set());

  // Import Members view (mbr_import)
  const [importRows, setImportRows] = useState<any[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importResult, setImportResult] = useState<any>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importExpdate, setImportExpdate] = useState<string>(() => addDaysYmd(365 * 3));
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);

  // Bulk Status / Degree Update view (mbr_bulk_status)
  const [bulkFilterQuery, setBulkFilterQuery] = useState('');
  const [bulkFilterClass, setBulkFilterClass] = useState('ALL');
  const [bulkFilterDegree, setBulkFilterDegree] = useState('ALL');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<number>>(new Set());
  const [bulkNewDegree, setBulkNewDegree] = useState('');
  const [bulkNewActive, setBulkNewActive] = useState<'' | 'Y' | 'N'>('');
  const [bulkNewExpdate, setBulkNewExpdate] = useState('');
  const [isBulkSaving, setIsBulkSaving] = useState(false);

  // Cancel Membership view (mbr_cancel)
  const [cancelQuery, setCancelQuery] = useState('');
  const [cancelFilterDegree, setCancelFilterDegree] = useState('ALL');
  const [cancelShowInactive, setCancelShowInactive] = useState(false);
  const [cancelSelectedIds, setCancelSelectedIds] = useState<Set<number>>(new Set());
  const [cancelNewDegree, setCancelNewDegree] = useState('จบการศึกษา');
  const [cancelNewClass, setCancelNewClass] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  // All Members Directory view (mbr_list)
  const [listSearch, setListSearch] = useState('');
  const [listClassFilter, setListClassFilter] = useState('ALL');
  const [listStatusFilter, setListStatusFilter] = useState<'ALL' | 'Y' | 'N'>('ALL');
  const [listSortBy, setListSortBy] = useState<'mbrid_desc' | 'barcode' | 'name' | 'loans' | 'fines'>('mbrid_desc');
  const [listPage, setListPage] = useState(1);
  const listPageSize = 30;
  const [selectedListMemberIds, setSelectedListMemberIds] = useState<Set<number>>(new Set());
  const [memberPrintReports, setMemberPrintReports] = useState<any[]>([]);
  const [isLoadingMemberPrintReports, setIsLoadingMemberPrintReports] = useState(false);
  const [showMemberPrintPreview, setShowMemberPrintPreview] = useState(false);

  const fetchMembersAndMeta = useCallback(async () => {
    setIsLoadingMembers(true);
    setLoadError('');
    try {
      const [mRes, metaRes] = await Promise.all([
        fetch('/api/members', { cache: 'no-store' }),
        fetch('/api/members/meta', { cache: 'no-store' })
      ]);
      const mData = await mRes.json();
      const metaData = await metaRes.json();
      if (!mRes.ok || !mData.success) {
        throw new Error(mData.error || 'ไม่สามารถโหลดข้อมูลสมาชิกได้');
      }
      setMembers(mData.members || []);
      if (metaData.success) {
        setMetaOptions({
          classifications: metaData.classifications || [],
          degrees: metaData.degrees || [],
          materialTypes: metaData.materialTypes || [],
          checkoutPrivs: metaData.checkoutPrivs || [],
          staffList: metaData.staffList || [],
          distinctClasses: metaData.distinctClasses || [],
          distinctDegrees: metaData.distinctDegrees || [],
          distinctAcademies: metaData.distinctAcademies || []
        });
      }
    } catch (err: any) {
      setLoadError(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูลสมาชิก');
    } finally {
      setIsLoadingMembers(false);
    }
  }, []);

  const fetchReturnCartLogs = useCallback(async () => {
    try {
      const res = await fetch('/api/return-cart', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.logs)) {
        setReturnCartLogs(data.logs);
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchMembersAndMeta();
    fetchReturnCartLogs();
  }, [fetchMembersAndMeta, fetchReturnCartLogs]);

  // Listen to live updates from งานดูแลระบบ (mbr_classify_dm & mbr_degree_dm)
  useEffect(() => {
    const handleMemberTypesUpdate = (e: any) => {
      if (Array.isArray(e?.detail)) {
        setSysMemberTypes(e.detail);
        setLiveMemberTypesOverride(e.detail);
      } else {
        const saved = readSavedSysMemberTypes();
        setSysMemberTypes(saved);
        if (saved.length > 0) setLiveMemberTypesOverride(saved);
      }
      setTimeout(() => {
        fetchMembersAndMeta();
      }, 450);
    };
    const handleGradesUpdate = (e: any) => {
      if (Array.isArray(e?.detail)) {
        setSysGradesPositions(e.detail);
        setLiveGradesOverride(e.detail);
      } else {
        const saved = readSavedSysGradesPositions();
        setSysGradesPositions(saved);
        if (saved.length > 0) setLiveGradesOverride(saved);
      }
      setTimeout(() => {
        fetchMembersAndMeta();
      }, 450);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'iab_sys_member_types') {
        const saved = readSavedSysMemberTypes();
        setSysMemberTypes(saved);
        if (saved.length > 0) setLiveMemberTypesOverride(saved);
      }
      if (e.key === 'iab_sys_grades_positions') {
        const saved = readSavedSysGradesPositions();
        setSysGradesPositions(saved);
        if (saved.length > 0) setLiveGradesOverride(saved);
      }
    };
    const handlePrivilegesUpdate = () => {
      setTimeout(() => {
        fetchMembersAndMeta();
        if (selectedMember?.mbrid) {
          loadMemberDetail(selectedMember.mbrid);
        }
      }, 350);
    };
    const handleUsersUpdate = () => {
      setOperatorRefreshTick(t => t + 1);
      setTimeout(() => {
        fetchMembersAndMeta();
      }, 300);
    };
    const handleExternalAccountSync = (evt?: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (detail?.source === 'member_panel') return;
      void fetchMembersAndMeta();
      if (selectedMember?.mbrid) {
        void loadMemberDetail(selectedMember.mbrid, { silent: true });
      }
    };
    const handleBookStatusSync = () => {
      void fetchMembersAndMeta();
      void fetchReturnCartLogs();
      if (selectedMember?.mbrid) {
        void loadMemberDetail(selectedMember.mbrid, { silent: true });
      }
    };
    const unsubscribeCrossTab = subscribeLibrarySync((topic) => {
      if (topic === 'member_account' || topic === 'billing_pos' || topic === 'cashflow' || topic === 'books') {
        void fetchMembersAndMeta();
        if (topic === 'books') {
          void fetchReturnCartLogs();
        }
        if (selectedMember?.mbrid) {
          void loadMemberDetail(selectedMember.mbrid, { silent: true });
        }
      }
    });
    const unsubscribeVisibility = subscribeVisibilityRefresh(() => {
      void fetchMembersAndMeta();
      if (selectedMember?.mbrid) {
        void loadMemberDetail(selectedMember.mbrid, { silent: true });
      }
    }, 15000);

    window.addEventListener('iab_member_types_updated', handleMemberTypesUpdate as EventListener);
    window.addEventListener('iab_grades_positions_updated', handleGradesUpdate as EventListener);
    window.addEventListener('iab_privileges_updated', handlePrivilegesUpdate as EventListener);
    window.addEventListener('iab_resource_types_updated', handlePrivilegesUpdate as EventListener);
    window.addEventListener('iab_storage_locations_updated', handlePrivilegesUpdate as EventListener);
    window.addEventListener('iab_system_users_updated', handleUsersUpdate as EventListener);
    window.addEventListener('iab-member-account-updated', handleExternalAccountSync as EventListener);
    window.addEventListener('iab-book-status-updated', handleBookStatusSync as EventListener);
    window.addEventListener('storage', handleStorage);
    return () => {
      unsubscribeCrossTab();
      unsubscribeVisibility();
      window.removeEventListener('iab_member_types_updated', handleMemberTypesUpdate as EventListener);
      window.removeEventListener('iab_grades_positions_updated', handleGradesUpdate as EventListener);
      window.removeEventListener('iab_privileges_updated', handlePrivilegesUpdate as EventListener);
      window.removeEventListener('iab_resource_types_updated', handlePrivilegesUpdate as EventListener);
      window.removeEventListener('iab_storage_locations_updated', handlePrivilegesUpdate as EventListener);
      window.removeEventListener('iab_system_users_updated', handleUsersUpdate as EventListener);
      window.removeEventListener('iab-member-account-updated', handleExternalAccountSync as EventListener);
      window.removeEventListener('iab-book-status-updated', handleBookStatusSync as EventListener);
      window.removeEventListener('storage', handleStorage);
    };
  }, [fetchMembersAndMeta, selectedMember?.mbrid]);

  const currentOperatorDisplayName = useMemo(() => {
    const target = String(currentOperatorUsername || 'admin.fosiiz').trim();
    const fromStaff = (metaOptions.staffList || []).find(
      s => String(s.username || '').trim().toLowerCase() === target.toLowerCase()
    );
    if (fromStaff?.fullName) return fromStaff.fullName;
    try {
      const rawUsers = localStorage.getItem('iab_sys_users');
      if (rawUsers) {
        const parsed = JSON.parse(rawUsers);
        if (Array.isArray(parsed)) {
          const matched = parsed.find(
            (u: any) => String(u?.username || '').trim().toLowerCase() === target.toLowerCase()
          );
          if (matched?.fullName) return String(matched.fullName).trim();
        }
      }
    } catch {}
    if (target.toLowerCase() === 'admin.fosiiz') return 'อ.ฟารีดา อับดุลเลาะ';
    return target || 'เจ้าหน้าที่ห้องสมุด';
  }, [currentOperatorUsername, metaOptions.staffList, operatorRefreshTick]);

  // Resolved option lists from System Admin (mbr_classify_dm & mbr_degree_dm)
  const isMemberTypeActive = (statusVal: any): boolean => {
    const s = String(statusVal ?? '').trim().toLowerCase();
    if (!s) return true;
    return !['ระงับชั่วคราว', 'ระงับ', 'ยกเลิก', 'ไม่ใช้งาน', 'inactive', 'suspended', 'n'].includes(s);
  };

  const systemClassItems = useMemo(() => {
    const sourceList =
      liveMemberTypesOverride && liveMemberTypesOverride.length > 0
        ? liveMemberTypesOverride
        : metaOptions.classifications && metaOptions.classifications.length > 0
        ? metaOptions.classifications
        : sysMemberTypes;

    return (sourceList || [])
      .filter((item: any) => isMemberTypeActive(item.status))
      .map((item: any) => ({
        code: Number(item.dbCode ?? item.code ?? 0),
        description: String(item.name || item.description || '').trim(),
        durationDays: Number(item.durationDays ?? item.duration_days ?? 365 * 3)
      }))
      .filter(item => Boolean(item.description));
  }, [liveMemberTypesOverride, metaOptions.classifications, sysMemberTypes]);

  const systemClassOptions = useMemo(
    () => Array.from(new Set(systemClassItems.map(i => i.description).filter(Boolean))),
    [systemClassItems]
  );

  // Map mbr_classify_dm.code -> description (fallback only when member.class is empty)
  const classifyCodeMap = useMemo(() => {
    const map = new Map<number, string>();
    const rawList =
      liveMemberTypesOverride && liveMemberTypesOverride.length > 0
        ? liveMemberTypesOverride
        : metaOptions.classifications && metaOptions.classifications.length > 0
        ? metaOptions.classifications
        : sysMemberTypes;
    for (const item of rawList || []) {
      const codeNum = Number(item.dbCode ?? item.code ?? 0);
      const desc = String(item.name || item.description || '').trim();
      if (codeNum > 0 && desc) map.set(codeNum, desc);
    }
    return map;
  }, [liveMemberTypesOverride, metaOptions.classifications, sysMemberTypes]);

  // Display member's type directly from `member.class`, falling back to `mbr_classify_dm.description` via `member.classification === mbr_classify_dm.code` only if `member.class` is blank
  const getMemberDisplayClass = useCallback(
    (m: Partial<MemberRecord> | null | undefined): string => {
      const direct = String(m?.class || '').trim();
      if (direct) return direct;
      const clsCode = Number(m?.classification || 0);
      if (clsCode > 0 && classifyCodeMap.has(clsCode)) {
        return classifyCodeMap.get(clsCode) || '';
      }
      return '';
    },
    [classifyCodeMap]
  );

  const systemDegreeItems = useMemo(() => {
    const sourceList =
      liveGradesOverride && liveGradesOverride.length > 0
        ? liveGradesOverride
        : metaOptions.degrees && metaOptions.degrees.length > 0
        ? metaOptions.degrees
        : sysGradesPositions;

    return (sourceList || [])
      .map((item: any) => ({
        code: Number(item.dbCode ?? item.code ?? 0),
        description: String(item.name || item.description || '').trim(),
        mappedMemberType: String(item.mappedMemberType || item.mapped_member_type || '').trim()
      }))
      .filter(item => Boolean(item.description));
  }, [liveGradesOverride, metaOptions.degrees, sysGradesPositions]);

  const systemDegreeOptions = useMemo(
    () => Array.from(new Set(systemDegreeItems.map(i => i.description).filter(Boolean))),
    [systemDegreeItems]
  );

  const allClassOptions = useMemo(
    () => Array.from(new Set([...systemClassOptions, ...(metaOptions.distinctClasses || [])].filter(Boolean))),
    [systemClassOptions, metaOptions.distinctClasses]
  );

  const allDegreeOptions = useMemo(
    () => Array.from(new Set([...systemDegreeOptions, ...(metaOptions.distinctDegrees || [])].filter(Boolean))),
    [systemDegreeOptions, metaOptions.distinctDegrees]
  );

  // Sync default addForm.class to the first member type from งานดูแลระบบ
  useEffect(() => {
    if (systemClassItems.length > 0 && !addForm.class) {
      const first = systemClassItems[0];
      setAddForm(prev => ({
        ...prev,
        classification: first.code || prev.classification,
        class: first.description,
        workplace: prev.workplace || first.description,
        expdate: first.durationDays ? addDaysYmd(first.durationDays) : prev.expdate
      }));
    }
  }, [systemClassItems, addForm.class]);

  const toEditFormState = useCallback((member: MemberRecord): Partial<MemberRecord> => ({
    ...member,
    username: String(member.username || member.first_name || '').trim(),
    password: member.password_editable ?? (member.has_custom_password ? '' : (member.barcode_nmbr || '')),
    nfc: member.nfc && member.nfc !== '0' ? member.nfc : '',
    line_user_id: String(member.line_user_id || '').trim()
  }), []);

  const loadMemberEbookLoans = useCallback(async (mbrid: number) => {
    if (!mbrid) {
      setMemberEbookLoans([]);
      return;
    }
    setIsLoadingMemberEbooks(true);
    try {
      const res = await fetch(`/api/auth/admin/ebook-admin-loans?mbrid=${encodeURIComponent(String(mbrid))}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setMemberEbookLoans(Array.isArray(data.loans) ? data.loans : []);
        setAvailableEbookCatalog(Array.isArray(data.availableEbooks) ? data.availableEbooks : []);
      }
    } catch {
      // Non-fatal
    } finally {
      setIsLoadingMemberEbooks(false);
    }
  }, []);

  const loadMemberDetail = useCallback(async (mbrid: number, options?: { silent?: boolean }) => {
    const reqSeq = ++memberDetailReqSeqRef.current;
    const isSilent = Boolean(options?.silent);
    loadedMemberIdRef.current = mbrid;
    if (!isSilent) {
      setMemberDetailLoading(true);
      void loadMemberEbookLoans(mbrid);
    }
    try {
      const res = await fetch(`/api/members/${mbrid}?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'ไม่สามารถโหลดรายละเอียดสมาชิกได้');
      }
      // Ignore stale out-of-order responses if a newer load or mutation already superseded this request
      if (reqSeq !== memberDetailReqSeqRef.current) return;
      onSelectMember(data.member);
      if (!isSilent) {
        setEditForm(toEditFormState(data.member));
        setShowEditPassword(false);
      }
      setActiveLoans(data.activeLoans || []);
      setMemberHistory(data.history || []);
      setMemberAccounts(data.accounts || []);
      setFineBalance(Number(data.fineBalance || 0));
      setMemberPrivileges(data.privileges || null);
      setPrivilegeMatrix(Array.isArray(data.privilegeMatrix) ? data.privilegeMatrix : (data.privileges?.matrix || []));
      setMemberReservations(Array.isArray(data.reservations) ? data.reservations : []);
      setMemberLostItems(Array.isArray(data.lostItems) ? data.lostItems : []);
      setMemberBillingNotices(Array.isArray(data.billingNotices) ? data.billingNotices : []);
      setMemberBillingReceipts(Array.isArray(data.billingReceipts) ? data.billingReceipts : []);
      if (!isSilent) {
        setCheckoutDueDateManual(false);
        if (data.privileges?.loanDays !== undefined) {
          const initialDays = Math.max(0, Number(data.privileges.loanDays || 7));
          setCheckoutDueDate(addDaysYmd(initialDays > 0 ? initialDays : 7));
        }
        if (Number(data.fineBalance || 0) > 0) {
          setTxAmount(String(Number(data.fineBalance).toFixed(2)));
        } else {
          setTxAmount('');
        }
      }
    } catch (err: any) {
      if (!isSilent) {
        showNotice(err?.message || 'โหลดข้อมูลสมาชิกไม่สำเร็จ', 'error');
      }
    } finally {
      if (!isSilent && reqSeq === memberDetailReqSeqRef.current) {
        setMemberDetailLoading(false);
      }
    }
  }, [onSelectMember, showNotice, toEditFormState, loadMemberEbookLoans]);

  const handleStaffBorrowEbook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember?.mbrid || !ebookCheckoutBookId) return;
    setIsMutatingEbookLoan(true);
    try {
      const fullName = `${selectedMember.pre_name || ''}${selectedMember.first_name || ''} ${selectedMember.last_name || ''}`.trim();
      const res = await fetch('/api/auth/admin/ebook-admin-borrow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mbrid: selectedMember.mbrid,
          memberBarcode: selectedMember.barcode_nmbr || '',
          memberName: fullName,
          bookId: ebookCheckoutBookId,
          operatorName: currentOperatorDisplayName || currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        showNotice(data?.error || 'ไม่สามารถยืม E-book ให้สมาชิกได้', 'error');
        return;
      }
      setEbookCheckoutBookId('');
      await loadMemberEbookLoans(selectedMember.mbrid);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('iab_ebook_index_updated'));
      }
      showNotice('บันทึกการยืม E-book ให้สมาชิกเรียบร้อยแล้ว (ระบบจะคืนอัตโนมัติเมื่อครบกำหนด ไม่มีค่าปรับ)', 'success');
    } catch {
      showNotice('ไม่สามารถเชื่อมต่อบริการยืม E-book ได้', 'error');
    } finally {
      setIsMutatingEbookLoan(false);
    }
  };

  const handleStaffReturnEbook = async (loan: any) => {
    if (!selectedMember?.mbrid) return;
    setIsMutatingEbookLoan(true);
    try {
      const res = await fetch('/api/auth/admin/ebook-admin-return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mbrid: selectedMember.mbrid,
          bookId: loan.book_id,
          loanId: loan.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        showNotice(data?.error || 'ไม่สามารถคืน E-book ได้', 'error');
        return;
      }
      await loadMemberEbookLoans(selectedMember.mbrid);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('iab_ebook_index_updated'));
      }
      showNotice('บันทึกการคืน E-book เรียบร้อยแล้ว (สิทธิ์การยืมเปิดว่างให้สมาชิกท่านอื่นทันที)', 'success');
    } catch {
      showNotice('เกิดข้อผิดพลาดระหว่างคืน E-book', 'error');
    } finally {
      setIsMutatingEbookLoan(false);
    }
  };

  const handleStaffRenewEbook = async (loan: any) => {
    if (!selectedMember?.mbrid) return;
    setIsMutatingEbookLoan(true);
    try {
      const res = await fetch('/api/auth/admin/ebook-admin-renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mbrid: selectedMember.mbrid,
          bookId: loan.book_id,
          loanId: loan.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        showNotice(data?.error || 'ไม่สามารถยืมต่อ E-book ได้', 'error');
        return;
      }
      await loadMemberEbookLoans(selectedMember.mbrid);
      showNotice('ต่ออายุการยืม E-book เรียบร้อยแล้ว', 'success');
    } catch {
      showNotice('เกิดข้อผิดพลาดระหว่างยืมต่อ E-book', 'error');
    } finally {
      setIsMutatingEbookLoan(false);
    }
  };

  // Whenever user clicks a member in search or list -> load full detail & open mbr_info (revealing the 6 hidden tabs)
  const handleOpenMemberProfile = useCallback(
    async (member: MemberRecord) => {
      onSelectMember(member);
      setEditForm(toEditFormState(member));
      setShowEditPassword(false);
      onSelectSubItemId('mbr_info');
      await loadMemberDetail(member.mbrid);
    },
    [onSelectMember, onSelectSubItemId, loadMemberDetail, toEditFormState]
  );

  // Sync editForm & load member detail if selectedMember was set externally (e.g. from Book History link)
  useEffect(() => {
    if (selectedMember && (!editForm || editForm.mbrid !== selectedMember.mbrid)) {
      setEditForm(toEditFormState(selectedMember));
      setShowEditPassword(false);
    }
    if (
      (activeSubItemId === 'mbr_info' ||
        activeSubItemId === 'mbr_history' ||
        activeSubItemId === 'mbr_account' ||
        activeSubItemId === 'mbr_lost_items') &&
      selectedMember?.mbrid &&
      loadedMemberIdRef.current !== selectedMember.mbrid
    ) {
      loadMemberDetail(selectedMember.mbrid);
    } else if (activeSubItemId === 'mbr_history' && selectedMember?.mbrid) {
      void loadMemberEbookLoans(selectedMember.mbrid);
    }
  }, [selectedMember, editForm, activeSubItemId, loadMemberDetail, loadMemberEbookLoans, toEditFormState]);

  // Keep primary focus on the barcode / accession number input in mbr_info for rapid scanning
  useEffect(() => {
    if (activeSubItemId === 'mbr_info' && selectedMember) {
      const timer = setTimeout(() => {
        checkoutBarcodeInputRef.current?.focus();
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [activeSubItemId, selectedMember?.mbrid]);

  // If user is on a detail sub-tab with no selectedMember, return cleanly to mbr_search
  useEffect(() => {
    if (MEMBER_DETAIL_SUB_IDS.includes(activeSubItemId) && !selectedMember) {
      onSelectSubItemId('mbr_search');
    }
  }, [activeSubItemId, selectedMember, onSelectSubItemId]);

  // Filtered members for mbr_search
  const filteredSearchMembers = useMemo(() => {
    const barQ = barcodeInput.trim().toLowerCase();
    const kwQ = keywordInput.trim().toLowerCase();

    return members.filter(m => {
      if (barQ) {
        const bar = String(m.barcode_nmbr || '').toLowerCase();
        const idStr = String(m.mbrid || '');
        if (!bar.includes(barQ) && idStr !== barQ) return false;
      }
      if (kwQ) {
        const full = `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.toLowerCase();
        if (keywordField === 'name') {
          if (!full.includes(kwQ)) return false;
        } else if (keywordField === 'nickname') {
          if (!String(m.nickname || '').toLowerCase().includes(kwQ)) return false;
        } else if (keywordField === 'barcode') {
          if (!String(m.barcode_nmbr || '').toLowerCase().includes(kwQ) && String(m.mbrid) !== kwQ) return false;
        } else if (keywordField === 'degree') {
          if (!`${m.degree || ''} ${m.academy || ''}`.toLowerCase().includes(kwQ)) return false;
        } else if (keywordField === 'phone') {
          if (!`${m.home_phone || ''} ${m.work_phone || ''}`.toLowerCase().includes(kwQ)) return false;
        } else {
          const hay = `${full} ${m.nickname || ''} ${m.barcode_nmbr || ''} ${m.mbrid} ${m.username || ''} ${m.class || ''} ${m.degree || ''} ${m.academy || ''} ${m.home_phone || ''} ${m.line_user_id || ''} ${m.line_display_name || ''}`.toLowerCase();
          if (!hay.includes(kwQ)) return false;
        }
      }

      const mDisplayClass = getMemberDisplayClass(m);
      if (advClass !== 'ALL' && mDisplayClass !== advClass) return false;
      if (advDegree !== 'ALL' && m.degree !== advDegree) return false;
      if (advAcademy !== 'ALL' && m.academy !== advAcademy) return false;
      if (advStatus !== 'ALL' && m.is_active !== advStatus) return false;
      if (advHasLoansOnly && Number(m.active_loans_count || 0) <= 0) return false;
      if (advHasFinesOnly && Number(m.fine_balance || 0) <= 0) return false;

      if (facetClass !== 'ALL' && mDisplayClass !== facetClass) return false;
      if (facetDegree !== 'ALL' && m.degree !== facetDegree) return false;
      if (facetStatus !== 'ALL' && m.is_active !== facetStatus) return false;

      return true;
    });
  }, [
    members,
    barcodeInput,
    keywordField,
    keywordInput,
    advClass,
    advDegree,
    advAcademy,
    advStatus,
    advHasLoansOnly,
    advHasFinesOnly,
    facetClass,
    facetDegree,
    facetStatus,
    getMemberDisplayClass
  ]);

  const searchTotalPages = Math.max(1, Math.ceil(filteredSearchMembers.length / searchPageSize));
  const paginatedSearchMembers = useMemo(() => {
    const start = (searchPage - 1) * searchPageSize;
    return filteredSearchMembers.slice(start, start + searchPageSize);
  }, [filteredSearchMembers, searchPage]);

  useEffect(() => {
    setSearchPage(1);
  }, [barcodeInput, keywordInput, keywordField, advClass, advDegree, advAcademy, advStatus, advHasLoansOnly, advHasFinesOnly, facetClass, facetDegree, facetStatus]);

  // Facet counts for mbr_search right sidebar (uses member.class from member table + fallback via classification->code, plus configured mbr_classify_dm options)
  const facetCounts = useMemo(() => {
    const classMap = new Map<string, number>();
    const degreeMap = new Map<string, number>();
    for (const cls of systemClassOptions) {
      if (cls) classMap.set(cls, 0);
    }
    for (const deg of systemDegreeOptions) {
      if (deg) degreeMap.set(deg, 0);
    }
    let activeY = 0;
    let activeN = 0;
    for (const m of members) {
      const mClass = getMemberDisplayClass(m);
      if (mClass) classMap.set(mClass, (classMap.get(mClass) || 0) + 1);
      if (m.degree) degreeMap.set(m.degree, (degreeMap.get(m.degree) || 0) + 1);
      if (m.is_active === 'N') activeN++;
      else activeY++;
    }
    return {
      classes: Array.from(classMap.entries()).sort((a, b) => b[1] - a[1]),
      degrees: Array.from(degreeMap.entries()).sort((a, b) => b[1] - a[1]),
      activeY,
      activeN
    };
  }, [members, systemClassOptions, systemDegreeOptions, getMemberDisplayClass]);

  const handleBarcodeSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = barcodeInput.trim().toLowerCase();
    if (!q) return;
    const exact = members.find(
      m => String(m.barcode_nmbr || '').trim().toLowerCase() === q || String(m.mbrid) === q
    );
    if (exact) {
      await handleOpenMemberProfile(exact);
    } else if (filteredSearchMembers.length === 1) {
      await handleOpenMemberProfile(filteredSearchMembers[0]);
    }
  };

  // Available books lookup for checkout autocomplete
  const availableBookMatches = useMemo(() => {
    const q = bookSearchPick.trim().toLowerCase();
    if (!q) return [];
    return books
      .filter(b => {
        const st = String(b.status || '').trim();
        if (st.includes('ยืม')) return false;
        const hay = `${b.accession_no || ''} ${b.barcode || ''} ${b.title || ''} ${b.author || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [books, bookSearchPick]);

  const findBookByCodeInput = useCallback(
    (rawCode: string) => {
      const q = String(rawCode || '').trim().toLowerCase();
      if (!q) return null;
      const stripped = q.replace(/^0+/, '');
      return (
        books.find(b => {
          const bId = String(b.id || '').trim().toLowerCase();
          const bBar = String(b.barcode || '').trim().toLowerCase();
          const bAcc = String(b.accession_no || '').trim().toLowerCase();
          return (
            bId === q ||
            bBar === q ||
            bAcc === q ||
            (stripped && (bAcc.replace(/^0+/, '') === stripped || bBar.replace(/^0+/, '') === stripped))
          );
        }) || null
      );
    },
    [books]
  );

  const resolveBookMaterialCd = useCallback(
    (book: any): number => {
      if (!book) return 0;
      const mats = metaOptions.materialTypes || [];
      const rt = String(book.resource_type || '').trim();
      if (rt) {
        const exact = mats.find(
          (m: any) =>
            String(m.description || '').trim() === rt ||
            String(m.description || '').trim().toLowerCase() === rt.toLowerCase()
        );
        if (exact) return Number(exact.code);
        const partial = mats.find((m: any) => {
          const desc = String(m.description || '').trim().toLowerCase();
          return desc && (rt.toLowerCase().includes(desc) || desc.includes(rt.toLowerCase()));
        });
        if (partial) return Number(partial.code);
      }
      return 0;
    },
    [metaOptions.materialTypes]
  );

  const resolveRuleForBook = useCallback(
    (book: any): PrivilegeMatrixRule | null => {
      if (!book) return null;
      const rt = String(book.resource_type || '').trim();
      const matCd = resolveBookMaterialCd(book);
      const list = privilegeMatrix.length > 0 ? privilegeMatrix : [];
      if (matCd > 0) {
        const byCd = list.find(r => Number(r.material_cd) === matCd);
        if (byCd) return byCd;
      }
      if (rt) {
        const byName = list.find(
          r =>
            String(r.resourceType || '').trim() === rt ||
            String(r.resourceType || '').trim().toLowerCase() === rt.toLowerCase()
        );
        if (byName) return byName;
      }
      if (selectedMember && metaOptions.checkoutPrivs.length > 0) {
        const clsCode = Number(selectedMember.classification || 0);
        const raw = metaOptions.checkoutPrivs.find(
          (p: any) =>
            (clsCode > 0 && Number(p.classification) === clsCode && matCd > 0 && Number(p.material_cd) === matCd) ||
            (clsCode > 0 && Number(p.classification) === clsCode && rt && String(p.resource_type || '').trim() === rt)
        );
        if (raw) {
          return {
            material_cd: Number(raw.material_cd),
            classification: Number(raw.classification),
            memberType: String(raw.member_type || '').trim(),
            resourceType: String(raw.resource_type || rt).trim(),
            checkoutLimit: Number(raw.checkout_limit ?? 6),
            loanDays: Number(raw.loan_days ?? 7),
            finePerDay: Number(raw.fine_per_day ?? 1),
            renewalLimit: Number(raw.renewal_limit ?? 3),
            maxReservations: Number(raw.max_reservations ?? 3)
          };
        }
      }
      return list[0] || null;
    },
    [privilegeMatrix, resolveBookMaterialCd, selectedMember, metaOptions.checkoutPrivs]
  );

  const matchedCheckoutBook = useMemo(() => findBookByCodeInput(checkoutBookCode), [findBookByCodeInput, checkoutBookCode]);
  const matchedCheckoutRule = useMemo(() => resolveRuleForBook(matchedCheckoutBook), [resolveRuleForBook, matchedCheckoutBook]);

  const sameTypeActiveLoansCount = useMemo(() => {
    if (!matchedCheckoutBook) return activeLoans.length;
    const targetCd = matchedCheckoutRule?.material_cd || resolveBookMaterialCd(matchedCheckoutBook);
    const targetRt = String(matchedCheckoutRule?.resourceType || matchedCheckoutBook.resource_type || '').trim().toLowerCase();
    return activeLoans.filter(b => {
      const bCd = resolveBookMaterialCd(b);
      if (targetCd > 0 && bCd > 0) return bCd === targetCd;
      const bRt = String(b.resource_type || '').trim().toLowerCase();
      return Boolean(targetRt && bRt === targetRt);
    }).length;
  }, [activeLoans, matchedCheckoutBook, matchedCheckoutRule, resolveBookMaterialCd]);

  // Auto-update due date based on the matched resource type's loanDays unless manually overridden
  useEffect(() => {
    if (checkoutDueDateManual) return;
    if (matchedCheckoutRule) {
      if (matchedCheckoutRule.loanDays > 0) {
        setCheckoutDueDate(addDaysYmd(matchedCheckoutRule.loanDays));
      }
    } else if (memberPrivileges?.loanDays && memberPrivileges.loanDays > 0) {
      setCheckoutDueDate(addDaysYmd(memberPrivileges.loanDays));
    }
  }, [matchedCheckoutRule, memberPrivileges?.loanDays, checkoutDueDateManual]);

  const matchedReserveBook = useMemo(() => findBookByCodeInput(reserveBookCode), [findBookByCodeInput, reserveBookCode]);
  const matchedReserveRule = useMemo(() => resolveRuleForBook(matchedReserveBook), [resolveRuleForBook, matchedReserveBook]);

  const sameTypeActiveHoldsCount = useMemo(() => {
    if (!matchedReserveBook) return memberReservations.length;
    const targetCd = matchedReserveRule?.material_cd || resolveBookMaterialCd(matchedReserveBook);
    const targetRt = String(matchedReserveRule?.resourceType || matchedReserveBook.resource_type || '').trim().toLowerCase();
    return memberReservations.filter(r => {
      if (targetCd > 0 && Number(r.material_cd) > 0) return Number(r.material_cd) === targetCd;
      return Boolean(targetRt && String(r.resource_type || '').trim().toLowerCase() === targetRt);
    }).length;
  }, [memberReservations, matchedReserveBook, matchedReserveRule, resolveBookMaterialCd]);

  const reserveBookMatches = useMemo(() => {
    const q = reserveBookSearchPick.trim().toLowerCase();
    if (!q) return [];
    return books
      .filter(b => {
        const hay = `${b.accession_no || ''} ${b.barcode || ''} ${b.title || ''} ${b.author || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [books, reserveBookSearchPick]);

  const isLostBookStatus = useCallback(
    (statusText: any): boolean => {
      const s = String(statusText || '').trim().toLowerCase();
      if (!s) return false;
      if (s.includes('หาย') || s.includes('lost') || s === 'lst') return true;
      return biblioStatuses.some(
        st => String(st.code || '').trim().toLowerCase() === 'lst' && String(st.description || '').trim().toLowerCase() === s
      );
    },
    [biblioStatuses]
  );

  const executeCheckoutToMember = async (code: string) => {
    if (!selectedMember) return;
    const targetMbrid = selectedMember.mbrid;
    setIsCheckingOut(true);
    try {
      const res = await fetch(`/api/members/${targetMbrid}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          dueDate: checkoutDueDate,
          operatorUsername: currentOperatorUsername,
          operatorName: currentOperatorDisplayName
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถยืมหนังสือได้', 'error');
        return;
      }
      // Immediately reflect the newly checked-out book in UI without waiting for full refetches
      memberDetailReqSeqRef.current += 1;
      const checkedOutBook = data.book;
      if (checkedOutBook) {
        const normalizedLoan = {
          ...checkedOutBook,
          barcode: checkedOutBook.barcode || checkedOutBook.accession_no || checkedOutBook.id,
          storage_location: checkedOutBook.storage_location || checkedOutBook.category || '-',
          checked_out_by: checkedOutBook.checked_out_by || currentOperatorDisplayName || '-',
          overdue_days: Number(checkedOutBook.overdue_days || 0),
          estimated_fine: Number(checkedOutBook.estimated_fine || 0),
          daily_rate: Number(checkedOutBook.daily_rate ?? checkedOutBook.fine_per_day ?? 1),
        };
        const nextActiveLoans = [
          normalizedLoan,
          ...activeLoans.filter(x => String(x.id) !== String(normalizedLoan.id))
        ];
        setActiveLoans(nextActiveLoans);
        onSelectMember({ ...selectedMember, active_loans_count: nextActiveLoans.length });
        setMembers(ms =>
          ms.map(m => (m.mbrid === targetMbrid ? { ...m, active_loans_count: nextActiveLoans.length } : m))
        );
        const histEntry = data.historyEntry || {
          bibid: 0,
          copyid: 0,
          status_cd: 'out',
          status_description: checkedOutBook.status || 'ถูกยืมออก',
          status_begin_dt: new Date().toISOString(),
          due_back_dt: checkedOutBook.due_date ? `${String(checkedOutBook.due_date).slice(0, 10)} 00:00:00` : null,
          mbrid: targetMbrid,
          renewal_count: 0,
          book_id: checkedOutBook.id || '',
          book_title: checkedOutBook.title || '',
          book_author: checkedOutBook.author || '',
          book_barcode: normalizedLoan.barcode,
          call_number: checkedOutBook.call_number || '',
          storage_location: normalizedLoan.storage_location,
          resource_type: checkedOutBook.resource_type || '-',
          operator_name: normalizedLoan.checked_out_by,
        };
        setMemberHistory(prev => [histEntry, ...prev]);
        setMemberReservations(prev =>
          prev.filter(r => String(r.book_id || '') !== String(checkedOutBook.id || ''))
        );
      }
      showNotice(`บันทึกการยืม "${data.book?.title}" ให้ ${getMemberFullName(selectedMember)} เรียบร้อยแล้ว`);
      setCheckoutBookCode('');
      setBookSearchPick('');
      setCheckoutDueDateManual(false);
      setTimeout(() => checkoutBarcodeInputRef.current?.focus(), 40);
      // Silent background sync to reconcile full server state without blocking the next scan
      void loadMemberDetail(targetMbrid, { silent: true });
      void fetchMembersAndMeta();
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'member_checkout', bookId: checkedOutBook?.id } }));
      broadcastLibrarySync('books', { source: 'member_checkout', bookId: checkedOutBook?.id });
      onBookDataChanged?.();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการยืมหนังสือ', 'error');
    } finally {
      setIsCheckingOut(false);
    }
  };

  // Checkout book to selected member
  const handleCheckoutToMember = async (e: React.FormEvent, explicitCode?: string) => {
    e.preventDefault();
    if (!selectedMember) return;
    if (fineBalance > 0) {
      showNotice(
        `สมาชิกมียอดค่าปรับค้างชำระ ฿${fineBalance.toFixed(2)} ไม่สามารถยืมหนังสือได้จนกว่าจะชำระค่าปรับ`,
        'error'
      );
      return;
    }
    const code = (explicitCode ?? checkoutBookCode).trim();
    if (!code) {
      showNotice('กรุณาสแกนหรือระบุรหัสบาร์โค้ด / เลขทะเบียนหนังสือ', 'error');
      checkoutBarcodeInputRef.current?.focus();
      return;
    }
    const targetBook = findBookByCodeInput(code);
    if (targetBook && isCheckedOutStatus(targetBook.status, biblioStatuses)) {
      showNotice(`ไม่สามารถยืมได้ เนื่องจากหนังสือ "${targetBook.title}" มีสถานะถูกยืมออกอยู่`, 'error');
      checkoutBarcodeInputRef.current?.focus();
      return;
    }
    if (targetBook && isLostBookStatus(targetBook.status)) {
      setLostCheckoutConfirm({ code, book: targetBook });
      return;
    }
    await executeCheckoutToMember(code);
  };

  // Reserve book for selected member
  const handleReserveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    const targetMbrid = selectedMember.mbrid;
    const code = reserveBookCode.trim();
    if (!code) {
      showNotice('กรุณาสแกนหรือระบุรหัสหนังสือที่ต้องการจอง', 'error');
      return;
    }
    setIsReservingBook(true);
    try {
      const res = await fetch(`/api/members/${targetMbrid}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          operatorUsername: currentOperatorUsername,
          operatorName: currentOperatorDisplayName
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถจองหนังสือได้', 'error');
        return;
      }
      memberDetailReqSeqRef.current += 1;
      if (data.reservation) {
        const nextReservations = [
          data.reservation,
          ...memberReservations.filter(r => r.id !== data.reservation.id)
        ];
        setMemberReservations(nextReservations);
        onSelectMember({ ...selectedMember, active_reservations_count: nextReservations.length });
      }
      showNotice(`จองหนังสือ "${data.reservation?.title}" สำเร็จ (รับหนังสือภายใน ${formatThaiDate(data.reservation?.expires_at)})`);
      setReserveBookCode('');
      setReserveBookSearchPick('');
      void loadMemberDetail(targetMbrid, { silent: true });
      void fetchMembersAndMeta();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการจองหนังสือ', 'error');
    } finally {
      setIsReservingBook(false);
    }
  };

  const handleCancelReservation = async (reservationId: string, title?: string) => {
    if (!selectedMember) return;
    const targetMbrid = selectedMember.mbrid;
    try {
      const res = await fetch(`/api/reservations/${encodeURIComponent(reservationId)}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถยกเลิกการจองได้', 'error');
        return;
      }
      memberDetailReqSeqRef.current += 1;
      const nextReservations = memberReservations.filter(r => r.id !== reservationId);
      setMemberReservations(nextReservations);
      onSelectMember({ ...selectedMember, active_reservations_count: nextReservations.length });
      showNotice(`ยกเลิกการจอง "${title || reservationId}" เรียบร้อยแล้ว`);
      void loadMemberDetail(targetMbrid, { silent: true });
      void fetchMembersAndMeta();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการยกเลิกการจอง', 'error');
    }
  };

  // Renew book for member
  const handleRenewBook = async (book: any) => {
    if (!selectedMember) return;
    const targetMbrid = selectedMember.mbrid;
    try {
      const res = await fetch(`/api/members/${targetMbrid}/renew`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          operatorUsername: currentOperatorUsername,
          operatorName: currentOperatorDisplayName
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถยืมต่อได้', 'error');
        return;
      }
      memberDetailReqSeqRef.current += 1;
      setActiveLoans(prev =>
        prev.map(item =>
          String(item.id) === String(book.id)
            ? {
                ...item,
                due_date: data.dueDate || item.due_date,
                renewal_count: Number(data.renewalCount ?? Number(item.renewal_count || 0) + 1),
                overdue_days: 0,
                estimated_fine: 0,
              }
            : item
        )
      );
      setMemberHistory(prev => [
        {
          bibid: 0,
          copyid: 0,
          status_cd: 'rnw',
          status_description: 'ยืมต่อ',
          status_begin_dt: new Date().toISOString(),
          due_back_dt: data.dueDate ? `${String(data.dueDate).slice(0, 10)} 00:00:00` : null,
          mbrid: targetMbrid,
          renewal_count: Number(data.renewalCount ?? Number(book.renewal_count || 0) + 1),
          book_id: book.id || '',
          book_title: book.title || '',
          book_author: book.author || '',
          book_barcode: book.barcode || book.accession_no || book.id,
          call_number: book.call_number || '',
          storage_location: book.storage_location || book.category || '-',
          resource_type: book.resource_type || '-',
          operator_name: currentOperatorDisplayName || '-',
        },
        ...prev,
      ]);
      showNotice(`ต่ออายุการยืม "${book.title}" ถึงวันที่ ${formatThaiDate(data.dueDate)} เรียบร้อยแล้ว`);
      void loadMemberDetail(targetMbrid, { silent: true });
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'member_renew', bookId: book.id } }));
      broadcastLibrarySync('books', { source: 'member_renew', bookId: book.id });
      onBookDataChanged?.();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการยืมต่อ', 'error');
    }
  };

  // Return book from member profile
  const handleReturnFromMemberProfile = async (book: any) => {
    if (!selectedMember) return;
    const targetMbrid = selectedMember.mbrid;
    const code = book.accession_no || book.barcode || book.id;
    try {
      let result: any;
      if (onReturnBook) {
        result = await onReturnBook(code);
      } else {
        const resp = await fetch('/api/books/return', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            operatorUsername: currentOperatorUsername,
            operatorName: currentOperatorDisplayName
          })
        });
        result = await resp.json().catch(() => null);
        if (!resp.ok && (!result || result.success !== false)) {
          result = { success: false, error: `ไม่สามารถบันทึกการคืนหนังสือลงฐานข้อมูลได้ (HTTP ${resp.status})` };
        }
      }
      if (!result?.success) {
        showNotice(result?.error || 'ไม่สามารถรับคืนหนังสือได้', 'error');
        return;
      }
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'member_return', bookId: book.id, status: result.newStatus || result.book?.status } }));
      broadcastLibrarySync('books', { source: 'member_return', bookId: book.id, status: result.newStatus || result.book?.status });
      if (Number(result.fineAmount || 0) > 0 || Boolean(result.wasLostBook)) {
        broadcastLibrarySync('member_account', { source: 'member_return', mbrid: targetMbrid });
        broadcastLibrarySync('billing_pos', { source: 'member_return', mbrid: targetMbrid });
      }
      memberDetailReqSeqRef.current += 1;
      const nextActiveLoans = activeLoans.filter(item => String(item.id) !== String(book.id));
      setActiveLoans(nextActiveLoans);
      onSelectMember({ ...selectedMember, active_loans_count: nextActiveLoans.length });
      setMembers(ms =>
        ms.map(m => (m.mbrid === targetMbrid ? { ...m, active_loans_count: nextActiveLoans.length } : m))
      );
      setMemberHistory(prev => [
        {
          bibid: 0,
          copyid: 0,
          status_cd: 'crt',
          status_description: result.newStatus || result.book?.status || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ',
          status_begin_dt: new Date().toISOString(),
          due_back_dt: book.due_date ? `${String(book.due_date).slice(0, 10)} 00:00:00` : null,
          mbrid: targetMbrid,
          renewal_count: Number(book.renewal_count || 0),
          book_id: book.id || '',
          book_title: book.title || '',
          book_author: book.author || '',
          book_barcode: book.barcode || book.accession_no || book.id,
          call_number: book.call_number || '',
          storage_location: book.storage_location || book.category || '-',
          resource_type: book.resource_type || '-',
          operator_name: currentOperatorDisplayName || '-',
        },
        ...prev,
      ]);
      const fineMsg = result.fineAmount > 0 ? ` (บันทึกค่าปรับ ${Number(result.fineAmount).toFixed(2)} บาท)` : '';
      showNotice(`รับคืนหนังสือ "${book.title}" สำเร็จ${fineMsg}`);
      void loadMemberDetail(targetMbrid, { silent: true });
      void fetchMembersAndMeta();
      void fetchReturnCartLogs();
      onBookDataChanged?.();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการคืนหนังสือ', 'error');
    }
  };

  // Save edited member
  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    setIsSavingEdit(true);
    try {
      const res = await fetch(`/api/members/${selectedMember.mbrid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถแก้ไขข้อมูลสมาชิกได้', 'error');
        return;
      }
      showNotice(`บันทึกการแก้ไขข้อมูล ${getMemberFullName(data.member)} เรียบร้อยแล้ว`);
      await Promise.all([loadMemberDetail(selectedMember.mbrid), fetchMembersAndMeta()]);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล', 'error');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Delete member
  const handleConfirmDeleteMember = async () => {
    if (!selectedMember) return;
    setIsDeletingMember(true);
    try {
      const qs = forceDeleteWithLoans ? '?force=true' : '';
      const res = await fetch(`/api/members/${selectedMember.mbrid}${qs}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถลบรายการสมาชิกได้', 'error');
        return;
      }
      const deletedName = getMemberFullName(selectedMember);
      onSelectMember(null);
      onSelectSubItemId('mbr_search');
      await fetchMembersAndMeta();
      showNotice(`ลบสมาชิก "${deletedName}" ออกจากระบบเรียบร้อยแล้ว`);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการลบสมาชิก', 'error');
    } finally {
      setIsDeletingMember(false);
    }
  };

  // Build OPAC-compatible member summary for slip preview/print
  const opacMemberSummary: OpacFineMemberSummary = useMemo(() => {
    const fullName = getMemberFullName(selectedMember) || '-';
    return {
      fullName,
      barcode_nmbr: String(selectedMember?.barcode_nmbr || '-'),
      class_name: String(selectedMember?.class || ''),
      degree: String(selectedMember?.degree || ''),
      classifyDescription: String(memberPrivileges?.classifyDescription || selectedMember?.class || ''),
    };
  }, [selectedMember, memberPrivileges]);

  const toOpacReceiptSnapshot = useCallback(
    (
      rcp: FinancialReceipt,
      explicitLinkedNotice?: BillingNoticeInvoice | null
    ): OpacFineReceiptSnapshot & { status?: 'issued' | 'voided'; voidReason?: string } => {
      const linkedNotice =
        explicitLinkedNotice ||
        memberBillingNotices.find(
          n =>
            (rcp.noticeId && n.id === rcp.noticeId) ||
            (rcp.noticeNo && n.noticeNo === rcp.noticeNo)
        ) ||
        null;
      const enrichedItems = enrichReceiptItemsWithLinkedNotice(
        rcp.items,
        Number(rcp.totalAmount || 0),
        linkedNotice
      );
      return {
        id: rcp.id,
        receiptNo: rcp.receiptNo,
        noticeNo: rcp.noticeNo,
        payerName: rcp.payerName || opacMemberSummary.fullName,
        payerCode: rcp.payerCode || opacMemberSummary.barcode_nmbr,
        payerClass: rcp.payerClass || opacMemberSummary.degree || opacMemberSummary.class_name || '-',
        accountCategory: rcp.accountCategory,
        items: enrichedItems.map(it => ({
          description: it.description,
          amount: Number(it.amount || 0),
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          unitLabel: it.unitLabel,
        })),
        totalAmount: Number(rcp.totalAmount || 0),
        paymentMethod: rcp.paymentMethod,
        paymentMethodLabel: rcp.paymentMethodLabel || 'เงินสด',
        issuedAt: rcp.issuedAt,
        issuedBy: rcp.issuedBy || currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
        notes: rcp.notes,
        status: rcp.status,
        voidReason: rcp.voidReason,
      };
    },
    [opacMemberSummary, currentOperatorUsername, memberBillingNotices]
  );

  const openSlipForAccountRow = useCallback(
    (acc: MemberAccountRow) => {
      if (!selectedMember) return;
      const txCd = String(acc.transaction_type_cd || '').trim();
      const isDebit = txCd.startsWith('+') || Number(acc.amount) > 0;
      const absAmt = Math.abs(Number(acc.amount || 0));
      const accKey = `${acc.mbrid}_${acc.transid}`;
      const accDateYmd = String(acc.create_dt || '').slice(0, 10);
      const txLabel = resolveTxTypeDescription(txCd);

      const accBar = extractBarcodeFromAccountDesc(acc.description || '');
      const normalizeBar = (v?: string | null) => {
        const s = String(v || '').trim().toLowerCase();
        if (!s || s === '-') return '';
        return s.replace(/^0+/, '') || s;
      };
      const barsMatchLoose = (a?: string | null, b?: string | null) => {
        const na = normalizeBar(a);
        const nb = normalizeBar(b);
        return Boolean(na && nb && na === nb);
      };
      const getNoticeBarcodes = (n: BillingNoticeInvoice): string[] => {
        const fromBooks = (Array.isArray(n.books) ? n.books : [])
          .map(b => String(b?.barcode || '').trim())
          .filter(s => s && s !== '-');
        if (fromBooks.length > 0) return fromBooks;
        const fromDesc = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
        return fromDesc ? [fromDesc] : [];
      };
      const hasNoticeBarcodeConflict = (n: BillingNoticeInvoice) => {
        if (!accBar) return false;
        const nBars = getNoticeBarcodes(n);
        if (nBars.length === 0) return false;
        return !nBars.some(nb => barsMatchLoose(nb, accBar));
      };
      const hasReceiptBarcodeConflict = (r: FinancialReceipt) => {
        if (!accBar) return false;
        const rBars = (Array.isArray(r.items) ? r.items : [])
          .map(it => extractBarcodeFromAccountDesc(it?.description || ''))
          .filter(Boolean);
        if (rBars.length === 0) return false;
        return !rBars.some(rb => barsMatchLoose(rb, accBar));
      };

      if (!isDebit) {
        // Payment / Credit row -> Receipt Slip (สลิปใบเสร็จ)
        const maKey = `ma_${accKey}`;
        const noticeByMaKey = memberBillingNotices.find(
          n => Array.isArray(n.linkedAccountKeys) && n.linkedAccountKeys.includes(maKey)
        );
        const matchedRcp =
          memberBillingReceipts.find(
            r =>
              r.status !== 'voided' &&
              (String(r.id || '').includes(accKey) ||
                (noticeByMaKey?.receiptNo && r.receiptNo === noticeByMaKey.receiptNo) ||
                (noticeByMaKey?.id && r.noticeId === noticeByMaKey.id))
          ) ||
          memberBillingReceipts.find(
            r =>
              r.status !== 'voided' &&
              !hasReceiptBarcodeConflict(r) &&
              String(r.issuedAt || '').slice(0, 10) === accDateYmd &&
              Math.abs(Number(r.totalAmount || 0) - absAmt) < 0.02
          ) ||
          memberBillingReceipts.find(
            r =>
              !hasReceiptBarcodeConflict(r) &&
              String(r.issuedAt || '').slice(0, 10) === accDateYmd &&
              Math.abs(Number(r.totalAmount || 0) - absAmt) < 0.02 &&
              Boolean(
                accBar &&
                  (Array.isArray(r.items) ? r.items : []).some(it =>
                    barsMatchLoose(extractBarcodeFromAccountDesc(it?.description || ''), accBar)
                  )
              )
          );

        if (matchedRcp) {
          setSlipPreviewReceipt(toOpacReceiptSnapshot(matchedRcp));
          return;
        }

        const matchedClearedNotice = memberBillingNotices.find(
          n =>
            n.reasonType === 'damaged_lost' &&
            n.status !== 'voided' &&
            !hasNoticeBarcodeConflict(n) &&
            (Boolean(n.processingFeeWaived) || (Array.isArray(n.books) && n.books.some(b => Boolean(b.waived)))) &&
            ((Array.isArray(n.linkedAccountKeys) && n.linkedAccountKeys.includes(maKey)) ||
              (String(n.roundDate || n.createdAt || '').slice(0, 10) === accDateYmd &&
                (Math.abs(Number(n.netAmount || 0) - absAmt) < 0.02 ||
                  Math.abs(Number(n.overdueFineAmount || 0) - absAmt) < 0.02)))
        );

        const ymdClean = (accDateYmd || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
        const fallbackNo = matchedClearedNotice?.receiptNo || `RE-${ymdClean}-${String(acc.transid || '0001').padStart(4, '0')}`;
        const payLabel = isPaymentTransactionCodeOrDesc(txCd, txLabel) ? 'ชำระที่เคาน์เตอร์ห้องสมุด' : 'เครดิต / ลดหย่อน';
        const fallbackItems = matchedClearedNotice
          ? buildReceiptItemsFromNotice(matchedClearedNotice).map(it => ({
              description: it.description,
              amount: Number(it.amount || 0),
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              unitLabel: it.unitLabel,
            }))
          : [
              {
                description: String(acc.description || txLabel).trim(),
                amount: absAmt,
              },
            ];
        setSlipPreviewReceipt({
          id: `slip_rcp_${accKey}`,
          receiptNo: fallbackNo,
          noticeNo: matchedClearedNotice?.noticeNo,
          payerName: opacMemberSummary.fullName,
          payerCode: opacMemberSummary.barcode_nmbr,
          payerClass: opacMemberSummary.degree || opacMemberSummary.class_name || '-',
          accountCategory: matchedClearedNotice?.accountCategory || txLabel,
          items: fallbackItems,
          totalAmount: absAmt,
          paymentMethod: 'cash',
          paymentMethodLabel: payLabel,
          issuedAt: String(acc.create_dt || new Date().toISOString()),
          issuedBy: currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
          notes: String(acc.description || ''),
        });
        return;
      }

      // Charge / Fine row -> Invoice Slip (สลิปใบแจ้งหนี้)
      const exactBfid = `acc_${acc.transid}`;
      const matchedNotice =
        memberBillingNotices.find(
          n =>
            n.status !== 'voided' &&
            !hasNoticeBarcodeConflict(n) &&
            n.backendFineId === exactBfid
        ) ||
        memberBillingNotices.find(
          n =>
            n.status !== 'voided' &&
            !hasNoticeBarcodeConflict(n) &&
            Array.isArray(n.linkedAccountKeys) &&
            (n.linkedAccountKeys.includes(accKey) || n.linkedAccountKeys.includes(`ma_${accKey}`))
        ) ||
        memberBillingNotices.find(
          n => {
            if (n.status === 'voided' || hasNoticeBarcodeConflict(n)) return false;
            // Never attach a notice already bound to a different member_account transaction
            if (n.backendFineId && /^acc_\d+$/.test(n.backendFineId) && n.backendFineId !== exactBfid) return false;
            if (String(n.createdAt || '').slice(0, 10) !== accDateYmd) return false;
            const nBars = getNoticeBarcodes(n);
            const hasExactBarMatch = Boolean(accBar && nBars.some(nb => barsMatchLoose(nb, accBar)));
            const amtHit =
              Math.abs(Number(n.netAmount || 0) - absAmt) < 0.02 ||
              Math.abs(Number(n.overdueFineAmount || 0) - absAmt) < 0.02 ||
              (Array.isArray(n.books) &&
                n.books.some(bk => Math.abs(Number(bk.originalPrice ?? bk.price ?? 0) - absAmt) < 0.02));
            if (hasExactBarMatch && amtHit) return true;
            if (!accBar && nBars.length === 0 && amtHit) {
              return String(n.description || '').trim().toLowerCase() === String(acc.description || '').trim().toLowerCase();
            }
            return false;
          }
        ) ||
        memberBillingNotices.find(
          n =>
            n.reasonType === 'damaged_lost' &&
            n.status !== 'voided' &&
            !hasNoticeBarcodeConflict(n) &&
            Boolean(accBar && getNoticeBarcodes(n).some(nb => barsMatchLoose(nb, accBar))) &&
            (Boolean(n.processingFeeWaived) || (Array.isArray(n.books) && n.books.some(b => Boolean(b.waived)))) &&
            Math.abs(Number(n.overdueFineAmount || 0) - absAmt) < 0.02
        );

      const matchedRcpForNotice = matchedNotice
        ? memberBillingReceipts.find(
            r =>
              r.status !== 'voided' &&
              ((matchedNotice.receiptNo && r.receiptNo === matchedNotice.receiptNo) ||
                (r.noticeId && r.noticeId === matchedNotice.id) ||
                (r.noticeNo && r.noticeNo === matchedNotice.noticeNo))
          )
        : undefined;

      const isPaidNotice = matchedNotice?.status === 'paid' || fineBalance <= 0.009;
      const isClearedLostNotice = Boolean(
        matchedNotice &&
          matchedNotice.reasonType === 'damaged_lost' &&
          (matchedNotice.compensationOption === 'replace_book' ||
            matchedNotice.compensationOption === 'found_book' ||
            Boolean(matchedNotice.processingFeeWaived) ||
            (Array.isArray(matchedNotice.books) && matchedNotice.books.some(b => Boolean(b.waived))))
      );
      const builtNoticeItems: Array<{ description: string; amount: number; barcode?: string; dueDate?: string; overdueDays?: number }> = [];
      if (matchedNotice) {
        if (matchedNotice.reasonType === 'damaged_lost') {
          const consolidated = buildConsolidatedLostNoticeItems({
            books: matchedNotice.books,
            bookTitle: matchedNotice.bookTitle,
            bookReplacementAmount: matchedNotice.bookReplacementAmount,
            processingFee: matchedNotice.processingFee,
            processingFeeWaived: matchedNotice.processingFeeWaived,
            processingFeeWaivedReason: matchedNotice.processingFeeWaivedReason || matchedNotice.waiverReason,
            overdueDays: matchedNotice.overdueDays,
            overdueFineAmount: matchedNotice.overdueFineAmount,
            incidentSubtype: matchedNotice.incidentSubtype,
            fallbackDescription: matchedNotice.description || String(acc.description || txLabel).trim(),
            fallbackAmount: Number(matchedNotice.originalAmount ?? matchedNotice.netAmount ?? absAmt),
            preserveOriginalAmounts: true,
          });
          for (const it of consolidated) {
            builtNoticeItems.push({
              description: it.description,
              amount: Number(it.amount || 0),
              barcode: it.barcode,
              dueDate: it.dueDate,
              overdueDays: it.overdueDays,
            });
          }
        } else {
          builtNoticeItems.push({
            description: matchedNotice.description || String(acc.description || txLabel).trim(),
            amount: Number(matchedNotice.netAmount || absAmt),
            barcode: matchedNotice.books?.[0]?.barcode || extractBarcodeFromAccountDesc(matchedNotice.description || acc.description || '') || undefined,
            overdueDays: matchedNotice.overdueDays,
          });
        }
      }
      const noticeItems =
        builtNoticeItems.length > 0
          ? builtNoticeItems
          : [
              {
                description: String(acc.description || txLabel).trim(),
                amount: absAmt,
                barcode: extractBarcodeFromAccountDesc(acc.description || '') || undefined,
              },
            ];

      const noticeItemsSum = Number(noticeItems.reduce((s, it) => s + Number(it.amount || 0), 0).toFixed(2));
      const origAmt = matchedNotice
        ? Number(
            (isClearedLostNotice
              ? Math.max(Number(matchedNotice.originalAmount || 0), noticeItemsSum)
              : Number(matchedNotice.originalAmount || noticeItemsSum || absAmt)) || absAmt
          )
        : absAmt;
      const collectibleAmt = matchedNotice ? Number(matchedNotice.netAmount ?? absAmt) : absAmt;
      const invoiceDisplayTotal = isClearedLostNotice ? origAmt : collectibleAmt;
      const paidAmt = matchedNotice
        ? matchedNotice.status === 'paid'
          ? collectibleAmt
          : Number(matchedNotice.paidAmount || 0)
        : isPaidNotice
          ? absAmt
          : 0;
      const remAmt = Math.max(0, Number((collectibleAmt - paidAmt).toFixed(2)));
      const feeTypeLabel: OpacOverdueFineRecord['fee_type'] = /หาย|ชำรุด|ดำเนินการ/.test(
        `${txLabel} ${acc.description || ''}`
      ) || matchedNotice?.reasonType === 'damaged_lost'
        ? matchedNotice && Number(matchedNotice.overdueFineAmount || 0) > 0
          ? 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด'
          : 'ค่าปรับหนังสือหาย/ชำรุด'
        : 'ค่าปรับ';

      setSlipPreviewInvoice({
        id: `slip_inv_${accKey}`,
        transid: Number(acc.transid),
        source: matchedNotice ? 'billing_notice' : 'fine_record',
        book_id: '',
        book_barcode:
          matchedNotice?.books?.[0]?.barcode ||
          (String(acc.description || '').match(/barcode=([A-Za-z0-9_-]+)/i)?.[1] ?? '-'),
        paid_at: isPaidNotice ? matchedRcpForNotice?.issuedAt || String(acc.create_dt || '') : '',
        fee_type: feeTypeLabel,
        book_title: matchedNotice?.books?.[0]?.title || String(acc.description || txLabel),
        book_detail: String(acc.description || txLabel),
        due_date: matchedNotice?.dueDate || accDateYmd,
        overdue_days: Number(matchedNotice?.overdueDays || 0),
        fine_amount: invoiceDisplayTotal,
        paid_amount: paidAmt,
        remaining_amount: remAmt,
        payment_status: remAmt <= 0.009 ? 'ชำระแล้ว' : 'ค้างชำระ',
        created_at: matchedNotice?.createdAt || String(acc.create_dt || ''),
        invoice: {
          id: matchedNotice?.id || `inv_${accKey}`,
          noticeNo: matchedNotice?.noticeNo || `INV-${(accDateYmd || '').replace(/-/g, '')}-${String(acc.transid).padStart(4, '0')}`,
          reasonType: matchedNotice?.reasonType,
          accountCategory: matchedNotice?.accountCategory || txLabel,
          description: matchedNotice?.description || String(acc.description || ''),
          items: noticeItems,
          originalAmount: origAmt,
          waivedAmount: isClearedLostNotice ? 0 : (matchedNotice ? Number(matchedNotice.waivedAmount || 0) : 0),
          netAmount: invoiceDisplayTotal,
          createdAt: matchedNotice?.createdAt || String(acc.create_dt || ''),
          dueDate: matchedNotice?.dueDate || accDateYmd,
          librarianName: matchedNotice?.librarianName || currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
          status: matchedNotice?.status || (remAmt <= 0.009 ? 'paid' : 'unpaid'),
          fromPosBilling: Boolean(matchedNotice),
        },
        payment_history:
          matchedRcpForNotice && remAmt <= 0.009
            ? [
                {
                  id: matchedRcpForNotice.id,
                  paid_at: matchedRcpForNotice.issuedAt,
                  amount: Number(matchedRcpForNotice.totalAmount || collectibleAmt),
                  payment_method: matchedRcpForNotice.paymentMethod,
                  payment_method_label: matchedRcpForNotice.paymentMethodLabel,
                  receipt_no: matchedRcpForNotice.receiptNo,
                  can_view_receipt: true,
                  receipt: toOpacReceiptSnapshot(matchedRcpForNotice, matchedNotice),
                },
              ]
            : undefined,
      });
    },
    [
      selectedMember,
      memberBillingReceipts,
      memberBillingNotices,
      fineBalance,
      opacMemberSummary,
      currentOperatorUsername,
      toOpacReceiptSnapshot,
      resolveTxTypeDescription,
    ]
  );

  // Resolve lost-book case under Case 2 (replace_book) or Case 3 (found_book)
  const handleResolveLostBookCase = async () => {
    if (!selectedMember) return;
    if (lostCompensationOption !== 'replace_book' && lostCompensationOption !== 'found_book') return;
    const targetItem =
      resolvableLostItems.find(i => i.id === selectedLostItemKey) || resolvableLostItems[0];
    if (!targetItem) {
      showNotice('ไม่พบรายการหนังสือหายที่สามารถดำเนินการได้', 'error');
      return;
    }

    setIsResolvingLostBook(true);
    try {
      const res = await fetch(`/api/members/${selectedMember.mbrid}/resolve-lost-book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resolution_type: lostCompensationOption,
          book_id: targetItem.book_id || undefined,
          barcode: targetItem.barcode && targetItem.barcode !== '-' ? targetItem.barcode : undefined,
          title: targetItem.title || undefined,
          round_date: targetItem.roundDate || undefined,
          round_key: targetItem.roundKey || undefined,
          charge_transid: targetItem.chargeTransid || undefined,
          lost_record_id: targetItem.id || undefined,
          notice_id: targetItem.linkedNotice?.id || undefined,
          operator_name: currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        showNotice(data?.error || `ไม่สามารถเคลียร์ค่าปรับหนังสือหายในฐานข้อมูลได้ (HTTP ${res.status})`, 'error');
        return;
      }

      setMemberAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setFineBalance(Number(data.fineBalance || 0));
      if (Array.isArray(data.lostItems)) setMemberLostItems(data.lostItems);
      if (Array.isArray(data.billingNotices)) setMemberBillingNotices(data.billingNotices);
      if (Array.isArray(data.billingReceipts)) setMemberBillingReceipts(data.billingReceipts);

      // Refresh cached POS/CashFlow/Books listeners across the app
      try {
        invalidatePortalConfigCache('acq_billing_pos_data');
        invalidatePortalConfigCache('acq_cashflow_data');
        localStorage.removeItem('iab_acq_billing_pos_data');
        localStorage.removeItem('iab_acq_cashflow_data');
        window.dispatchEvent(new CustomEvent('iab-billing-pos-updated', { detail: { source: 'member_panel' } }));
        window.dispatchEvent(new CustomEvent('iab-cashflow-updated', { detail: { source: 'member_panel' } }));
        window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { source: 'member_panel' } }));
        window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'resolve_lost_book', bookIds: data.resolution?.resolvedBookIds || [] } }));
        broadcastLibrarySync('billing_pos', { source: 'member_panel' });
        broadcastLibrarySync('cashflow', { source: 'member_panel' });
        broadcastLibrarySync('member_account', { source: 'member_panel' });
        broadcastLibrarySync('books', { source: 'resolve_lost_book', bookIds: data.resolution?.resolvedBookIds || [] });
      } catch {}

      const r = data.resolution || {};
      const parts: string[] = [
        lostCompensationOption === 'found_book'
          ? `บันทึก "พบหนังสือ" (${targetItem.title}) และเปลี่ยนสถานะตัวเล่มเป็น "${r.targetBookStatus || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ'}" เรียบร้อยแล้ว`
          : `บันทึก "ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง" (${targetItem.title}) และเปลี่ยนสถานะตัวเล่มเป็น "${r.targetBookStatus || 'ยังไม่พร้อมให้บริการ'}" เรียบร้อยแล้ว`,
      ];
      if (Array.isArray(r.voidedReceiptNos) && r.voidedReceiptNos.length > 0) {
        parts.push(`ยกเลิกใบเสร็จเดิม ${r.voidedReceiptNos.join(', ')} อัตโนมัติ`);
      }
      if (Number(r.remainingOverdueAmount || 0) > 0.009) {
        parts.push(`คงเหลือเฉพาะค่าปรับเกินกำหนด ฿${Number(r.remainingOverdueAmount).toFixed(2)}`);
      }
      showNotice(parts.join(' · '));
      setLostCompensationOption('pay_money');
      await fetchMembersAndMeta();
      onBookDataChanged?.();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการเคลียร์ค่าปรับหนังสือหาย', 'error');
    } finally {
      setIsResolvingLostBook(false);
    }
  };

  // Submit account transaction (+c / -p / -p_lost / -r) or Case 2/3 Lost-Book Resolution
  const handleSubmitAccountTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    if (
      isSelectedTxPayment &&
      resolvableLostItems.length > 0 &&
      (lostCompensationOption === 'replace_book' || lostCompensationOption === 'found_book')
    ) {
      await handleResolveLostBookCase();
      return;
    }
    const amt = Number(txAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showNotice('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท', 'error');
      return;
    }
    setIsSubmittingTx(true);
    try {
      const isLostPayment = isSelectedTxLostPayment;
      const isProcPayment = isSelectedTxProcPayment;
      const isPayment = isSelectedTxPayment;
      const selectedPm = dbPaymentMethods.find(m => m.code === txPaymentMethod) || dbPaymentMethods[0];
      const normalizedChannel = mapPaymentMethodCodeToChannel(selectedPm?.code || txPaymentMethod, selectedPm?.label);
      const effectiveDesc =
        txDesc.trim() ||
        (isLostPayment && activeLostRound
          ? activeLostRound.autoPaymentNote
          : isPayment && autoStandardPaymentSuggestion.description
            ? autoStandardPaymentSuggestion.description
            : '');
      const inferredApiTxCode = inferTxCodeForText(txType, effectiveDesc);
      const apiTxCode =
        inferredApiTxCode.toLowerCase() === '-q' ? lostPayDbCode : inferredApiTxCode;
      const effectiveIsLostPayment =
        isPayment &&
        (apiTxCode.toLowerCase() === lostPayDbCode.toLowerCase() ||
          classifyMemberAccountCategory({ code: apiTxCode, description: effectiveDesc }) === 'lost_damaged');
      const res = await fetch(`/api/members/${selectedMember.mbrid}/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_type_cd: apiTxCode,
          amount: amt,
          description: effectiveDesc,
          payment_method: isPayment ? normalizedChannel : undefined,
          payment_method_label: isPayment ? selectedPm?.label || undefined : undefined,
          payment_scope: isProcPayment ? 'processing_fee' : effectiveIsLostPayment ? 'lost_damaged' : undefined,
          round_date: effectiveIsLostPayment && activeLostRound ? activeLostRound.roundDate : undefined,
          include_processing_fee:
            !isPayment && apiTxCode.startsWith('+')
              ? Boolean(includeProcessingFee && defaultProcessingFee > 0)
              : false,
          operator_name: currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถบันทึกรายการค่าปรับได้', 'error');
        return;
      }
      const incomingCfEntries: any[] = Array.isArray(data.cashflowEntries) && data.cashflowEntries.length > 0
        ? data.cashflowEntries
        : data.cashflowEntry
          ? [data.cashflowEntry]
          : [];
      if (isPayment && incomingCfEntries.length > 0) {
        try {
          const raw = localStorage.getItem('iab_acq_cashflow_data');
          const parsed = raw ? JSON.parse(raw) : { entries: [], closings: [] };
          const existingList = Array.isArray(parsed.entries) ? parsed.entries : [];
          const newIds = new Set(incomingCfEntries.map((x: any) => String(x?.id || '')));
          const receiptId = data.issuedReceipt?.id ? String(data.issuedReceipt.id) : '';
          const noticeKeys = new Set<string>(
            Array.isArray(data.updatedNotice?.linkedAccountKeys) ? data.updatedNotice.linkedAccountKeys : []
          );
          const cleaned = existingList.filter((x: any) => {
            if (!x) return false;
            if (newIds.has(String(x.id || ''))) return false;
            if (receiptId && x.linkedReceiptId === receiptId) return false;
            if (data.updatedNotice?.noticeNo && data.issuedReceipt && x.referenceNo === data.updatedNotice.noticeNo) return false;
            if (data.issuedReceipt && x.linkedMemberAccountKey && noticeKeys.has(x.linkedMemberAccountKey)) return false;
            return true;
          });
          localStorage.setItem(
            'iab_acq_cashflow_data',
            JSON.stringify({ ...parsed, entries: [...incomingCfEntries, ...cleaned] })
          );
          window.dispatchEvent(new CustomEvent('iab-cashflow-updated', { detail: incomingCfEntries }));
        } catch {}
      }
      if (isPayment && (data.issuedReceipt || data.updatedNotice || (Array.isArray(data.updatedNoticeIds) && data.updatedNoticeIds.length > 0))) {
        try {
          const rawPos = localStorage.getItem('iab_acq_billing_pos_data');
          const parsedPos = rawPos ? JSON.parse(rawPos) : { notices: [], receipts: [], auditLogs: [] };
          const existingNotices = Array.isArray(parsedPos.notices) ? [...parsedPos.notices] : [];
          let nextNotices = existingNotices;
          if (data.updatedNotice && data.updatedNotice.id) {
            const idx = existingNotices.findIndex((n: any) => String(n?.id || '') === String(data.updatedNotice.id));
            if (idx >= 0) {
              nextNotices[idx] = data.updatedNotice;
            } else {
              nextNotices = [data.updatedNotice, ...existingNotices];
            }
          } else if (Array.isArray(data.updatedNoticeIds) && data.updatedNoticeIds.length > 0) {
            const updatedIds = new Set<string>(data.updatedNoticeIds);
            nextNotices = existingNotices.map((n: any) =>
              updatedIds.has(String(n?.id || ''))
                ? { ...n, status: data.issuedReceipt ? 'paid' : n.status, receiptNo: data.issuedReceipt?.receiptNo || n.receiptNo }
                : n
            );
          }
          const existingReceipts = Array.isArray(parsedPos.receipts) ? [...parsedPos.receipts] : [];
          let nextReceipts = existingReceipts;
          if (data.issuedReceipt && data.issuedReceipt.id) {
            const rIdx = existingReceipts.findIndex(
              (r: any) => String(r?.id || '') === String(data.issuedReceipt.id) || String(r?.receiptNo || '') === String(data.issuedReceipt.receiptNo)
            );
            if (rIdx >= 0) {
              nextReceipts[rIdx] = data.issuedReceipt;
            } else {
              nextReceipts = [data.issuedReceipt, ...existingReceipts];
            }
          } else if (data.updatedNotice && data.updatedNotice.status === 'unpaid') {
            // Partial payment -> ensure no stale/premature non-voided receipt remains cached for this notice
            nextReceipts = existingReceipts.filter((r: any) => {
              if (!r || r.status === 'voided') return true;
              if (r.noticeId && String(r.noticeId) === String(data.updatedNotice.id)) return false;
              if (r.noticeNo && data.updatedNotice.noticeNo && String(r.noticeNo) === String(data.updatedNotice.noticeNo)) return false;
              return true;
            });
          }
          localStorage.setItem(
            'iab_acq_billing_pos_data',
            JSON.stringify({ ...parsedPos, notices: nextNotices, receipts: nextReceipts })
          );
          window.dispatchEvent(
            new CustomEvent('iab-billing-pos-updated', {
              detail: {
                receipt: data.issuedReceipt,
                updatedNotice: data.updatedNotice,
                updatedNoticeIds: data.updatedNoticeIds
              }
            })
          );
        } catch {}
      }
      try {
        invalidatePortalConfigCache('acq_cashflow_data');
        invalidatePortalConfigCache('acq_billing_pos_data');
      } catch {}
      window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { source: 'member_panel' } }));
      broadcastLibrarySync('billing_pos', { source: 'member_panel' });
      broadcastLibrarySync('cashflow', { source: 'member_panel' });
      broadcastLibrarySync('member_account', { source: 'member_panel' });
      const nextAccList = data.accounts || [];
      const nextBal = Number(data.fineBalance || 0);
      setMemberAccounts(nextAccList);
      setFineBalance(nextBal);
      if (nextBal > 0.009) {
        const nextMode = isProcPayment
          ? 'processing_only'
          : isLostPayment
            ? 'lost_only'
            : isPayment
              ? 'overdue_only'
              : 'all';
        const nextAuto = buildAutoFinePaymentSuggestion(nextAccList, {
          defaultProcessingFee,
          mode: nextMode,
          targetAmount: nextBal
        });
        if (nextMode === 'overdue_only') {
          setTxAmount(nextAuto.amount > 0.009 ? nextAuto.amount.toFixed(2) : '');
          setTxDesc(nextAuto.description || '');
        } else {
          setTxAmount(nextAuto.amount > 0.009 ? nextAuto.amount.toFixed(2) : nextBal.toFixed(2));
          setTxDesc(nextAuto.description || '');
        }
      } else {
        setTxDesc('');
        setTxAmount('');
      }
      setIncludeProcessingFee(false);
      const partialRem = Number(data.partialPaymentRemaining || 0);
      const apiWarnings: string[] = Array.isArray(data.warnings) ? data.warnings : [];
      if (apiWarnings.length > 0) {
        showNotice(`บันทึกรายการฝั่งสมาชิกแล้ว แต่มีคำเตือนการซิงก์: ${apiWarnings.join(' · ')}`, 'error');
      } else {
        showNotice(
          isPayment
            ? partialRem > 0.009
              ? `บันทึกรับชำระบางส่วนแล้ว (คงเหลือ ฿${partialRem.toFixed(2)} · จะออกใบเสร็จเมื่อชำระครบยอด)`
              : data.issuedReceipt?.receiptNo
                ? `บันทึกรับชำระครบยอด ออกใบเสร็จ ${data.issuedReceipt.receiptNo} และแยกรายรับเข้ากระแสเงินสดอัตโนมัติเรียบร้อยแล้ว`
                : 'บันทึกรับชำระค่าปรับและส่งเข้าบัญชีรายรับ (ค่าปรับหนังสือ) เรียบร้อยแล้ว'
            : 'บันทึกรายการบัญชีค่าปรับลงฐานข้อมูลเรียบร้อยแล้ว'
        );
      }
      await fetchMembersAndMeta();
      void loadMemberDetail(selectedMember.mbrid);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการบันทึกบัญชีค่าปรับ', 'error');
    } finally {
      setIsSubmittingTx(false);
    }
  };

  const openEditAccountTx = (acc: MemberAccountRow) => {
    setEditingAccountTx(acc);
    const rawCode = String(acc.transaction_type_cd || '+c').trim();
    const descText = String(acc.description || '');
    const isDebit = rawCode.startsWith('+') || Number(acc.amount || 0) > 0;
    const kind = classifyMemberAccountCategory({
      code: rawCode,
      description: descText,
      amount: acc.amount
    });
    const normalizedEditCode =
      kind === 'credit'
        ? rawCode
        : isDebit
          ? kind === 'lost_damaged'
            ? lostChargeDbCode
            : overdueChargeDbCode
          : kind === 'lost_damaged'
            ? lostPayDbCode
            : overduePayDbCode;
    setEditTxType(normalizedEditCode);
    setEditTxAmount(String(Math.abs(Number(acc.amount || 0)).toFixed(2)));
    setEditTxDesc(descText);
    const defaultPm =
      dbPaymentMethods[0]?.code || DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods[0]?.code || 'cash';
    setEditTxPaymentMethod(defaultPm);
  };

  const handleSaveEditAccountTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember || !editingAccountTx) return;
    const amt = Number(editTxAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showNotice('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท', 'error');
      return;
    }
    setIsSavingEditTx(true);
    try {
      const editMeta = transactionTypes.find(t => t.code === editTxType || t.code.toLowerCase() === editTxType.toLowerCase());
      const isPayment = isPaymentTransactionCodeOrDesc(editTxType, editMeta?.description);
      const selectedPm = dbPaymentMethods.find(m => m.code === editTxPaymentMethod) || dbPaymentMethods[0];
      const normalizedChannel = mapPaymentMethodCodeToChannel(selectedPm?.code || editTxPaymentMethod, selectedPm?.label);
      const res = await fetch(
        `/api/members/${selectedMember.mbrid}/account/${editingAccountTx.transid}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transaction_type_cd: editTxType,
            amount: amt,
            description: editTxDesc.trim(),
            payment_method: isPayment ? normalizedChannel : undefined,
            payment_method_label: isPayment ? selectedPm?.label || undefined : undefined,
            operator_name: currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด'
          })
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถแก้ไขรายการค่าปรับได้', 'error');
        return;
      }
      setMemberAccounts(data.accounts || []);
      setFineBalance(Number(data.fineBalance || 0));
      setEditingAccountTx(null);
      try {
        invalidatePortalConfigCache('acq_cashflow_data');
        invalidatePortalConfigCache('acq_billing_pos_data');
        localStorage.removeItem('iab_acq_cashflow_data');
        localStorage.removeItem('iab_acq_billing_pos_data');
      } catch {}
      window.dispatchEvent(new CustomEvent('iab-cashflow-updated', { detail: { source: 'member_panel' } }));
      window.dispatchEvent(new CustomEvent('iab-billing-pos-updated', { detail: { source: 'member_panel' } }));
      window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { source: 'member_panel' } }));
      broadcastLibrarySync('cashflow', { source: 'member_panel' });
      broadcastLibrarySync('billing_pos', { source: 'member_panel' });
      broadcastLibrarySync('member_account', { source: 'member_panel' });
      const editWarnings: string[] = Array.isArray(data.warnings) ? data.warnings : [];
      if (editWarnings.length > 0) {
        showNotice(`แก้ไขรายการค่าปรับ #${editingAccountTx.transid} แล้ว แต่มีคำเตือนการซิงก์: ${editWarnings.join(' · ')}`, 'error');
      } else {
        showNotice(`แก้ไขรายการค่าปรับ #${editingAccountTx.transid} เรียบร้อยแล้ว`);
      }
      await fetchMembersAndMeta();
      void loadMemberDetail(selectedMember.mbrid, { silent: true });
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการแก้ไขรายการค่าปรับ', 'error');
    } finally {
      setIsSavingEditTx(false);
    }
  };

  const handleConfirmDeleteAccountTx = async () => {
    if (!selectedMember || !deletingAccountTx) return;
    setIsDeletingAccountTx(true);
    try {
      const res = await fetch(
        `/api/members/${selectedMember.mbrid}/account/${deletingAccountTx.transid}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        showNotice(data?.error || `ไม่สามารถลบรายการค่าปรับและใบแจ้งหนี้/ใบเสร็จในฐานข้อมูลได้ (HTTP ${res.status})`, 'error');
        return;
      }
      const deletedId = deletingAccountTx.transid;
      setMemberAccounts(data.accounts || []);
      setFineBalance(Number(data.fineBalance || 0));
      if (Array.isArray(data.billingNotices)) {
        setMemberBillingNotices(data.billingNotices);
      }
      if (Array.isArray(data.billingReceipts)) {
        setMemberBillingReceipts(data.billingReceipts);
      }
      setDeletingAccountTx(null);
      try {
        invalidatePortalConfigCache('acq_cashflow_data');
        invalidatePortalConfigCache('acq_billing_pos_data');
        localStorage.removeItem('iab_acq_cashflow_data');
        localStorage.removeItem('iab_acq_billing_pos_data');
      } catch {}
      window.dispatchEvent(new CustomEvent('iab-cashflow-updated', { detail: { source: 'member_panel' } }));
      window.dispatchEvent(new CustomEvent('iab-billing-pos-updated', { detail: { source: 'member_panel' } }));
      window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { source: 'member_panel' } }));
      broadcastLibrarySync('cashflow', { source: 'member_panel' });
      broadcastLibrarySync('billing_pos', { source: 'member_panel' });
      broadcastLibrarySync('member_account', { source: 'member_panel' });
      const c = data.cascade || {};
      const removedParts: string[] = [];
      if (Number(c.removedNoticeCount || 0) > 0) removedParts.push(`ใบแจ้งหนี้ ${c.removedNoticeCount} ใบ`);
      if (Number(c.removedReceiptCount || 0) > 0) removedParts.push(`ใบเสร็จ ${c.removedReceiptCount} ใบ`);
      if (Number(c.removedCashflowCount || 0) > 0) removedParts.push(`รายรับ-รายจ่าย ${c.removedCashflowCount} รายการ`);
      showNotice(
        removedParts.length > 0
          ? `ลบรายการค่าปรับ #${deletedId} พร้อมลบ${removedParts.join(', ')} ออกจากฐานข้อมูลเรียบร้อยแล้ว`
          : `ลบรายการค่าปรับ #${deletedId} และอัปเดตข้อมูลใบแจ้งหนี้/ใบเสร็จ/รายรับ-รายจ่ายในฐานข้อมูลเรียบร้อยแล้ว`
      );
      await fetchMembersAndMeta();
      void loadMemberDetail(selectedMember.mbrid);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการลบรายการค่าปรับ', 'error');
    } finally {
      setIsDeletingAccountTx(false);
    }
  };

  // Create new member
  const handleCreateMember = async (e: React.FormEvent, openAfter = true) => {
    e.preventDefault();
    if (!addForm.barcode_nmbr.trim() || !addForm.first_name.trim()) {
      showNotice('กรุณากรอกรหัสสมาชิก/บาร์โค้ด และชื่อจริง', 'error');
      return;
    }
    setIsCreatingMember(true);
    try {
      const res = await fetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addForm)
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถเพิ่มสมาชิกได้', 'error');
        return;
      }
      showNotice(`เพิ่มสมาชิก "${getMemberFullName(data.member)}" (รหัส ${data.member.barcode_nmbr}) เรียบร้อยแล้ว`);
      await fetchMembersAndMeta();
      setAddForm(prev => ({
        ...prev,
        barcode_nmbr: '',
        first_name: '',
        last_name: '',
        nickname: '',
        home_phone: '',
        work_phone: '',
        email: '',
        address: '',
        username: '',
        password: '',
        nfc: '',
        line_user_id: '',
        image_url: ''
      }));
      setAddUsernameManual(false);
      setAddPasswordManual(false);
      setShowAddPassword(false);
      if (openAfter && data.member) {
        await handleOpenMemberProfile(data.member);
      }
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการเพิ่มสมาชิก', 'error');
    } finally {
      setIsCreatingMember(false);
    }
  };

  // Return scan in circ_return
  const handleReturnScanSubmit = async (codeOverride?: string) => {
    const code = (codeOverride ?? returnScanCode).trim();
    if (!code) return;
    setIsReturningBook(true);
    setLastReturnOutcome(null);
    try {
      let result: any;
      if (onReturnBook) {
        result = await onReturnBook(code);
      } else {
        const resp = await fetch('/api/books/return', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, operatorUsername: currentOperatorUsername })
        });
        result = await resp.json();
      }
      setLastReturnOutcome(result);
      if (result?.success) {
        setReturnScanCode('');
        showNotice(`คืนหนังสือ "${result.book?.title}" สำเร็จ${result.fineAmount > 0 ? ` (ค่าปรับ ${Number(result.fineAmount).toFixed(2)} บาท)` : ''}`);
        if (Number(result.fineAmount || 0) > 0 || Boolean(result.wasLostBook)) {
          broadcastLibrarySync('member_account', { source: 'scan_return' });
          broadcastLibrarySync('billing_pos', { source: 'scan_return' });
        }
        await Promise.all([fetchMembersAndMeta(), fetchReturnCartLogs()]);
        onBookDataChanged?.();
      } else {
        showNotice(result?.error || 'ไม่พบหรือหนังสือยังไม่ถูกยืม', 'error');
      }
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการสแกนคืนหนังสือ', 'error');
    } finally {
      setIsReturningBook(false);
    }
  };

  // Excel import parsing (mbr_import)
  const handleDownloadMemberTemplate = async () => {
    setIsDownloadingTemplate(true);
    try {
      const res = await fetch('/api/members/import-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classOptions: systemClassOptions,
          degreeOptions: systemDegreeOptions
        })
      });
      if (!res.ok) {
        throw new Error('ไม่สามารถดาวน์โหลดไฟล์ต้นแบบได้');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'แบบฟอร์มนำเข้าข้อมูลสมาชิก.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการสร้างไฟล์ต้นแบบ Excel', 'error');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleMemberFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setImportResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawJson: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' });

      const pick = (row: any, keys: string[]) => {
        for (const k of keys) {
          if (row[k] !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim();
        }
        const rowKeys = Object.keys(row);
        for (const rk of rowKeys) {
          const low = rk.toLowerCase();
          if (keys.some(k => low.includes(k.toLowerCase()))) {
            const val = String(row[rk]).trim();
            if (val) return val;
          }
        }
        return '';
      };

      const mapped = rawJson
        .map(r => ({
          barcode_nmbr: pick(r, ['barcode_nmbr', 'รหัสสมาชิก', 'บาร์โค้ด', 'barcode']),
          pre_name: pick(r, ['pre_name', 'คำนำหน้า']) || 'ไม่ระบุ',
          first_name: pick(r, ['first_name', 'ชื่อจริง', 'ชื่อ']),
          last_name: pick(r, ['last_name', 'นามสกุล']),
          nickname: pick(r, ['nickname', 'ชื่อเล่น']),
          sex: pick(r, ['sex', 'เพศ']),
          age: pick(r, ['age', 'อายุ']),
          class: pick(r, ['class', 'ประเภทสมาชิก']) || systemClassOptions[0] || 'นักเรียน',
          degree: pick(r, ['degree', 'ระดับชั้น', 'ตำแหน่ง']),
          home_phone: pick(r, ['home_phone', 'เบอร์โทร', 'โทรศัพท์']),
          email: pick(r, ['email', 'อีเมล']),
          address: pick(r, ['address', 'ที่อยู่']),
          image_url: pick(r, ['image_url', 'ลิงก์รูปภาพ', 'รูปภาพ', 'url']),
          password: pick(r, ['password', 'รหัสผ่าน', 'opac_password']),
          nfc: pick(r, ['nfc', 'note', 'หมายเหตุ'])
        }))
        .filter(r => r.barcode_nmbr || r.first_name || r.last_name);

      setImportRows(mapped);
    } catch (err: any) {
      showNotice(`ไม่สามารถอ่านไฟล์ได้: ${err?.message || 'รูปแบบไม่ถูกต้อง'}`, 'error');
    }
    e.target.value = '';
  };

  const handleConfirmMemberImport = async () => {
    if (importRows.length === 0) return;
    setIsImporting(true);
    try {
      const effectiveExpdate = importExpdate || addDaysYmd(365 * 3);
      const payloadMembers = importRows.map(r => ({
        ...r,
        expdate: effectiveExpdate
      }));
      const res = await fetch('/api/members/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ members: payloadMembers, defaultExpdate: effectiveExpdate })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'นำเข้าข้อมูลสมาชิกไม่สำเร็จ', 'error');
        return;
      }
      setImportResult(data);
      showNotice(`นำเข้าสมาชิกสำเร็จ ${data.imported} รายการ (ข้าม/ไม่สำเร็จ ${data.failed} รายการ)`);
      await fetchMembersAndMeta();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการนำเข้าสมาชิก', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  // Image upload helper (Data URL)
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, onDone: (dataUrl: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onDone(reader.result);
    };
    reader.readAsDataURL(file);
  };

  // Bulk status / degree update
  const bulkFilteredMembers = useMemo(() => {
    const q = bulkFilterQuery.trim().toLowerCase();
    return members.filter(m => {
      const mClass = getMemberDisplayClass(m);
      if (bulkFilterClass !== 'ALL' && mClass !== bulkFilterClass) return false;
      if (bulkFilterDegree !== 'ALL' && m.degree !== bulkFilterDegree) return false;
      if (q) {
        const hay = `${getMemberFullName(m)} ${m.barcode_nmbr} ${m.degree} ${m.academy} ${mClass}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, bulkFilterQuery, bulkFilterClass, bulkFilterDegree, getMemberDisplayClass]);

  const handleApplyBulkStatusUpdate = async () => {
    if (bulkSelectedIds.size === 0) {
      showNotice('กรุณาเลือกสมาชิกที่ต้องการปรับสถานะ/ระดับชั้นอย่างน้อย 1 รายการ', 'error');
      return;
    }
    const updates: Record<string, any> = {};
    if (bulkNewDegree.trim()) updates.degree = bulkNewDegree.trim();
    if (bulkNewActive !== '') updates.is_active = bulkNewActive;
    if (bulkNewExpdate.trim()) updates.expdate = bulkNewExpdate.trim();

    if (Object.keys(updates).length === 0) {
      showNotice('กรุณาระบุข้อมูลที่ต้องการอัปเดตอย่างน้อย 1 ช่อง', 'error');
      return;
    }

    setIsBulkSaving(true);
    try {
      const res = await fetch('/api/members/bulk-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mbrids: Array.from(bulkSelectedIds), updates })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถปรับสถานะสมาชิกได้', 'error');
        return;
      }
      showNotice(`อัปเดตสถานะ/ระดับชั้นสมาชิกจำนวน ${data.updatedCount} รายการเรียบร้อยแล้ว`);
      setBulkSelectedIds(new Set());
      await fetchMembersAndMeta();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการปรับสถานะ', 'error');
    } finally {
      setIsBulkSaving(false);
    }
  };

  // Cancel membership view
  const cancelFilteredMembers = useMemo(() => {
    const q = cancelQuery.trim().toLowerCase();
    return members.filter(m => {
      if (!cancelShowInactive && m.is_active === 'N') return false;
      if (cancelFilterDegree !== 'ALL' && m.degree !== cancelFilterDegree) return false;
      if (q) {
        const hay = `${getMemberFullName(m)} ${m.barcode_nmbr} ${m.degree} ${m.academy} ${getMemberDisplayClass(m)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, cancelQuery, cancelFilterDegree, cancelShowInactive, getMemberDisplayClass]);

  const handleBulkCancelMembers = async (targetActive: 'N' | 'Y') => {
    if (cancelSelectedIds.size === 0) {
      showNotice('กรุณาเลือกสมาชิกอย่างน้อย 1 รายการ', 'error');
      return;
    }
    setIsCancelling(true);
    try {
      const updates: Record<string, any> = { is_active: targetActive };
      if (targetActive === 'N') {
        if (cancelNewDegree.trim()) updates.degree = cancelNewDegree.trim();
        if (cancelNewClass.trim()) {
          updates.class = cancelNewClass.trim();
          const matched = systemClassItems.find(c => c.description === updates.class);
          if (matched?.code) updates.classification = matched.code;
        }
      }
      const res = await fetch('/api/members/bulk-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mbrids: Array.from(cancelSelectedIds), updates })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ดำเนินการไม่สำเร็จ', 'error');
        return;
      }
      showNotice(
        targetActive === 'N'
          ? `ยกเลิกการเป็นสมาชิกจำนวน ${data.updatedCount} รายการเรียบร้อยแล้ว`
          : `เปิดใช้งานสมาชิกคืนจำนวน ${data.updatedCount} รายการเรียบร้อยแล้ว`
      );
      setCancelSelectedIds(new Set());
      await fetchMembersAndMeta();
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาด', 'error');
    } finally {
      setIsCancelling(false);
    }
  };

  // Print card filtered list
  const cardFilteredMembers = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    return members.filter(m => {
      if (cardClassFilter !== 'ALL' && getMemberDisplayClass(m) !== cardClassFilter) return false;
      if (q) {
        const hay = `${getMemberFullName(m)} ${m.barcode_nmbr} ${m.degree} ${m.academy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, cardSearch, cardClassFilter, getMemberDisplayClass]);

  const membersToPrint = useMemo(() => {
    if (selectedCardIds.size > 0) {
      return members.filter(m => selectedCardIds.has(m.mbrid));
    }
    return cardFilteredMembers.slice(0, 12);
  }, [members, selectedCardIds, cardFilteredMembers]);

  // All members directory list (mbr_list)
  const directoryMembers = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    const filtered = members.filter(m => {
      if (listClassFilter !== 'ALL' && getMemberDisplayClass(m) !== listClassFilter) return false;
      if (listStatusFilter !== 'ALL' && m.is_active !== listStatusFilter) return false;
      if (q) {
        const hay = `${getMemberFullName(m)} ${m.nickname || ''} ${m.barcode_nmbr} ${m.mbrid} ${m.degree} ${m.academy} ${m.home_phone || ''} ${getMemberDisplayClass(m)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (listSortBy === 'barcode') return String(a.barcode_nmbr).localeCompare(String(b.barcode_nmbr));
      if (listSortBy === 'name') return getMemberFullName(a).localeCompare(getMemberFullName(b), 'th');
      if (listSortBy === 'loans') return Number(b.active_loans_count || 0) - Number(a.active_loans_count || 0);
      if (listSortBy === 'fines') return Number(b.fine_balance || 0) - Number(a.fine_balance || 0);
      return b.mbrid - a.mbrid;
    });
  }, [members, listSearch, listClassFilter, listStatusFilter, listSortBy, getMemberDisplayClass]);

  const listTotalPages = Math.max(1, Math.ceil(directoryMembers.length / listPageSize));
  const paginatedDirectoryMembers = useMemo(() => {
    const start = (listPage - 1) * listPageSize;
    return directoryMembers.slice(start, start + listPageSize);
  }, [directoryMembers, listPage]);

  const handleExportMembersExcel = () => {
    const rows = directoryMembers.map((m, idx) => ({
      'ลำดับ': idx + 1,
      'mbrid': m.mbrid,
      'รหัสสมาชิก': m.barcode_nmbr,
      'คำนำหน้า': m.pre_name,
      'ชื่อ': m.first_name,
      'นามสกุล': m.last_name,
      'ชื่อเล่น': m.nickname || '',
      'ประเภทสมาชิก': getMemberDisplayClass(m),
      'ระดับชั้น/ตำแหน่ง': m.degree,
      'ห้อง/แผนก': m.academy,
      'เบอร์โทร': m.home_phone || '',
      'สถานะ': m.is_active === 'N' ? 'ยกเลิก (N)' : 'ใช้งานปกติ (Y)',
      'กำลังยืม (เล่ม)': m.active_loans_count || 0,
      'ค่าปรับค้างชำระ (บาท)': m.fine_balance || 0,
      'วันหมดอายุ': m.expdate || ''
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Members');
    XLSX.writeFile(wb, `รายชื่อสมาชิก_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleOpenSelectedMembersPrintReport = async () => {
    if (selectedListMemberIds.size === 0) {
      showNotice('กรุณาเลือกสมาชิกอย่างน้อย 1 รายการก่อนสั่งพิมพ์', 'error');
      return;
    }
    setIsLoadingMemberPrintReports(true);
    try {
      const res = await fetch('/api/members/print-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mbrids: Array.from(selectedListMemberIds) })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showNotice(data.error || 'ไม่สามารถดึงข้อมูลรายงานสมาชิกได้', 'error');
        return;
      }
      setMemberPrintReports(Array.isArray(data.reports) ? data.reports : []);
      setShowMemberPrintPreview(true);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการสร้างเอกสารพิมพ์ข้อมูลสมาชิก', 'error');
    } finally {
      setIsLoadingMemberPrintReports(false);
    }
  };

  // Checked-out books from catalog for circ_return quick list
  const checkedOutBooks = useMemo(() => {
    return books.filter(b => {
      const st = String(b.status || '').trim();
      return st.includes('ยืม') || biblioStatuses.some(s => s.code === 'out' && s.description === st);
    });
  }, [books, biblioStatuses]);

  // Build fast catalog lookup so active loans pushed to Monitor 2 always carry full coverImage & metadata
  const catalogBookLookup = useMemo(() => {
    const map = new Map<string, any>();
    for (const bk of books || []) {
      if (!bk) continue;
      if (bk.id) map.set(String(bk.id).trim().toLowerCase(), bk);
      if (bk.barcode) map.set(String(bk.barcode).trim().toLowerCase(), bk);
      if (bk.accession_no) map.set(String(bk.accession_no).trim().toLowerCase(), bk);
    }
    return map;
  }, [books]);

  const buildCurrentStudentDisplayState = useCallback((): StudentCheckoutDisplayState => {
    const docSettings = getLibraryDocumentSettings();
    const resolvedLibName = docSettings.libraryNameTh || libraryName || 'ห้องสมุด IAB IQRA';
    const resolvedLogo = docSettings.headerLogoUrl || '';
    const operatorLabel = currentOperatorDisplayName || currentOperatorUsername || '';

    if (!selectedMember) {
      return {
        sessionId: 'idle',
        updatedAt: new Date().toISOString(),
        libraryName: resolvedLibName,
        libraryLogoUrl: resolvedLogo,
        operatorName: operatorLabel,
        member: null,
        activeLoans: []
      };
    }

    const memberFullName = getMemberFullName(selectedMember);
    const classifyLabel = String(
      memberPrivileges?.classifyDescription || selectedMember.class || ''
    ).trim();

    const mappedLoans: StudentDisplayBookLoan[] = (activeLoans || []).map((loan: any) => {
      const idKey = String(loan.id || '').trim().toLowerCase();
      const barcodeKey = String(loan.barcode || loan.accession_no || '').trim().toLowerCase();
      const catalogMatch = catalogBookLookup.get(idKey) || catalogBookLookup.get(barcodeKey);
      const resolvedCover =
        loan.cover_image ||
        loan.coverImage ||
        catalogMatch?.cover_image ||
        catalogMatch?.coverImage ||
        '';
      return {
        bookId: String(loan.id || catalogMatch?.id || ''),
        barcode: String(loan.barcode || loan.accession_no || catalogMatch?.barcode || ''),
        accessionNo: String(loan.accession_no || loan.barcode || catalogMatch?.accession_no || ''),
        title: String(loan.title || catalogMatch?.title || 'ไม่ระบุชื่อหนังสือ'),
        author: String(loan.author || catalogMatch?.author || ''),
        coverImage: String(resolvedCover || ''),
        callNumber: String(loan.call_number || catalogMatch?.call_number || ''),
        resourceType: String(loan.resource_type || catalogMatch?.resource_type || ''),
        checkoutDate: String(loan.checkout_date || ''),
        dueDate: String(loan.due_date || '')
      };
    });

    return {
      sessionId: `mbr_${selectedMember.mbrid}_${mappedLoans.length}`,
      updatedAt: new Date().toISOString(),
      libraryName: resolvedLibName,
      libraryLogoUrl: resolvedLogo,
      operatorName: operatorLabel,
      member: {
        mbrid: Number(selectedMember.mbrid || 0),
        barcode: String(selectedMember.barcode_nmbr || ''),
        fullName: memberFullName,
        nickname: selectedMember.nickname || '',
        classifyDescription: classifyLabel,
        degree: String(selectedMember.degree || ''),
        imageUrl: String(selectedMember.image_url || '')
      },
      activeLoans: mappedLoans
    };
  }, [
    activeLoans,
    catalogBookLookup,
    currentOperatorDisplayName,
    currentOperatorUsername,
    libraryName,
    memberPrivileges?.classifyDescription,
    selectedMember
  ]);

  // Publish live student checkout state to Monitor 2 / Tablet whenever member or active loans change
  useEffect(() => {
    if (selectedMember && memberDetailLoading) return;
    const nextState = buildCurrentStudentDisplayState();
    latestDisplayStateRef.current = nextState;
    void publishStudentDisplayState(nextState);
  }, [buildCurrentStudentDisplayState, memberDetailLoading, selectedMember]);

  const buildDisplayStateRef = useRef(buildCurrentStudentDisplayState);
  buildDisplayStateRef.current = buildCurrentStudentDisplayState;
  const showNoticeRef = useRef(showNotice);
  showNoticeRef.current = showNotice;
  const initialConfirmSeededRef = useRef(false);

  // Stable single-mount realtime subscription + continuous cross-device confirmation sync
  useEffect(() => {
    let active = true;

    const triggerStudentConfirmAlert = (
      records: StudentLoanConfirmationRecord[],
      fallbackMeta?: {
        memberName?: string;
        memberDegree?: string;
        confirmedCount?: number;
        confirmedAt?: string;
        bookTitles?: string[];
      }
    ) => {
      const latest = records[0];
      const confirmedAt = fallbackMeta?.confirmedAt || latest?.confirmedAt || new Date().toISOString();
      if (!confirmedAt || lastStudentConfirmTsRef.current === confirmedAt) return;
      lastStudentConfirmTsRef.current = confirmedAt;

      const batch = records.filter(r => r?.confirmedAt === confirmedAt);
      const effectiveList = batch.length > 0 ? batch : records;
      const memberName = fallbackMeta?.memberName || latest?.memberName || 'สมาชิกห้องสมุด';
      const memberDegree = fallbackMeta?.memberDegree || latest?.memberDegree || '';
      const confirmedCount = fallbackMeta?.confirmedCount || effectiveList.length || 1;
      const bookTitles =
        fallbackMeta?.bookTitles && fallbackMeta.bookTitles.length > 0
          ? fallbackMeta.bookTitles
          : effectiveList.map(r => r.bookTitle).filter(Boolean);

      playStudentConfirmChime();
      setStudentConfirmBanner({
        memberName,
        memberDegree,
        confirmedCount,
        confirmedAt,
        bookTitles
      });
      showNoticeRef.current(
        `นักเรียนกดยืนยันแล้ว — ${memberName} ยืนยันการยืม ${confirmedCount} เล่ม (${formatThaiConfirmDateTime(confirmedAt)})`,
        'success'
      );
    };

    const syncConfirmationsFromRemote = async (isInitialSeed = false) => {
      try {
        const records = await loadStudentLoanConfirmations(true);
        if (!active || !Array.isArray(records)) return;

        // Always merge into React state so active loans table flips to ✓ ยืนยันแล้ว immediately
        setLoanConfirmations(prev => mergeConfirmationRecords(records, prev));

        if (isInitialSeed || !initialConfirmSeededRef.current) {
          records.forEach(r => {
            if (r?.id) seenConfirmIdsRef.current.add(r.id);
          });
          initialConfirmSeededRef.current = true;
          return;
        }

        const nowMs = Date.now();
        const newlyConfirmed = records.filter(r => {
          if (!r?.id || seenConfirmIdsRef.current.has(r.id)) return false;
          const ts = Date.parse(r.confirmedAt || '');
          // Notify for any newly persisted confirmation within the last 5 minutes
          return Number.isNaN(ts) ? true : nowMs - ts < 5 * 60 * 1000;
        });

        records.forEach(r => {
          if (r?.id) seenConfirmIdsRef.current.add(r.id);
        });

        if (newlyConfirmed.length > 0) {
          triggerStudentConfirmAlert(newlyConfirmed);
        }
      } catch {}
    };

    void syncConfirmationsFromRemote(true);

    const unsubscribe = subscribeStudentDisplayMessages(msg => {
      if (!active) return;
      if (msg.type === 'REQUEST_LATEST_STATE') {
        const snapshot = latestDisplayStateRef.current || buildDisplayStateRef.current();
        void publishStudentDisplayState(snapshot, { persistToDb: false });
        return;
      }
      if (msg.type === 'STUDENT_CONFIRMED') {
        const incoming = Array.isArray(msg.records) ? msg.records : [];
        incoming.forEach(r => {
          if (r?.id) seenConfirmIdsRef.current.add(r.id);
        });
        initialConfirmSeededRef.current = true;
        if (incoming.length > 0) {
          setLoanConfirmations(prev => mergeConfirmationRecords(incoming, prev));
        }
        triggerStudentConfirmAlert(incoming, {
          memberName: msg.memberName,
          memberDegree: msg.memberDegree,
          confirmedCount: msg.confirmedCount || incoming.length || 1,
          confirmedAt: msg.confirmedAt,
          bookTitles: msg.bookTitles
        });
      }
    });

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void syncConfirmationsFromRemote(false);
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);

    // Lightweight 2s zero-cache fallback sync across devices (guards against WebSocket/Realtime firewalls)
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncConfirmationsFromRemote(false);
      }
    }, 2000);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(pollTimer);
    };
  }, []);

  // Auto-dismiss student confirmation banner after 12 seconds
  useEffect(() => {
    if (!studentConfirmBanner) return;
    const timer = window.setTimeout(() => {
      setStudentConfirmBanner(prev =>
        prev?.confirmedAt === studentConfirmBanner.confirmedAt ? null : prev
      );
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [studentConfirmBanner]);

  return (
    <div className="space-y-5">
      {/* Floating Viewport Toast Alert so Teacher Always Sees Confirmation Even When Scrolled Down */}
      {studentConfirmBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 right-4 z-[95] w-[min(440px,calc(100vw-2rem))] px-4 py-3.5 rounded-2xl border-2 border-emerald-400 bg-emerald-600 text-white shadow-2xl flex items-start justify-between gap-3 print:hidden"
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0 mt-0.5">
              <CheckCircle2 className="w-6 h-6 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight flex items-center gap-2 flex-wrap">
                <span>นักเรียนกดยืนยันแล้ว</span>
                <span className="text-emerald-100 font-semibold text-xs tabular-nums">
                  ({formatThaiConfirmDateTime(studentConfirmBanner.confirmedAt)})
                </span>
              </div>
              <div className="text-xs text-emerald-50 font-medium mt-0.5 leading-relaxed">
                {studentConfirmBanner.memberName}
                {studentConfirmBanner.memberDegree ? ` (${studentConfirmBanner.memberDegree})` : ''} ยืนยันการยืมจำนวน{' '}
                <span className="font-extrabold underline">{studentConfirmBanner.confirmedCount} เล่ม</span>
                {studentConfirmBanner.bookTitles.length > 0
                  ? ` — ${studentConfirmBanner.bookTitles.slice(0, 2).join(', ')}${studentConfirmBanner.bookTitles.length > 2 ? ` และอีก ${studentConfirmBanner.bookTitles.length - 2} เล่ม` : ''}`
                  : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStudentConfirmBanner(null)}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white shrink-0 cursor-pointer"
            title="ปิดการแจ้งเตือน"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Persistent Inline Notification */}
      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 print:hidden ${
            notice.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
              : notice.type === 'info'
              ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70 text-indigo-800 dark:text-indigo-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selected Member Context Header Banner when viewing member-specific hidden tabs */}
      {MEMBER_DETAIL_SUB_IDS.includes(activeSubItemId) && selectedMember && (
        <div className="bg-slate-900 dark:bg-slate-700 text-white rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-3.5 min-w-0">
            <MemberAvatar member={selectedMember} sizeClass="w-11 h-11" textClass="text-sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-base truncate">{getMemberFullName(selectedMember)}</span>
                {selectedMember.nickname && (
                  <span className="text-xs text-slate-300">({selectedMember.nickname})</span>
                )}
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                    selectedMember.is_active === 'N'
                      ? 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                      : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                  }`}
                >
                  {selectedMember.is_active === 'N' ? 'ยกเลิกการใช้งาน' : 'สมาชิกใช้งานปกติ'}
                </span>
              </div>
              <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 tabular-nums">
                <span>รหัส: <strong className="text-white font-mono">{selectedMember.barcode_nmbr}</strong></span>
                <span>·</span>
                <span>{selectedMember.class || '-'}</span>
                {selectedMember.degree && (
                  <>
                    <span>·</span>
                    <span>{selectedMember.degree}</span>
                  </>
                )}
                {selectedMember.academy && (
                  <>
                    <span>·</span>
                    <span>ห้อง/แผนก: {selectedMember.academy}</span>
                  </>
                )}
                <span>·</span>
                <span>ยืมอยู่: <strong className="text-amber-300">{activeLoans.length}</strong> เล่ม</span>
                <span>·</span>
                <span>ค่าปรับค้างชำระ: <strong className={fineBalance > 0 ? 'text-rose-300' : 'text-emerald-300'}>฿{fineBalance.toFixed(2)}</strong></span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onSelectMember(null);
              onSelectSubItemId('mbr_search');
            }}
            className="px-3.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>ย้อนกลับหน้าค้นหา</span>
          </button>
        </div>
      )}

      {/* ====================================================================
          VIEW 1: ค้นหาสมาชิก (mbr_search) - Styled like adm_search
         ==================================================================== */}
      {activeSubItemId === 'mbr_search' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">ค้นหาสมาชิก (Member Search)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                สืบค้นข้อมูลสมาชิกจากฐานข้อมูล Supabase (ทั้งหมด {members.length.toLocaleString('th-TH')} คน) · คลิกที่รายชื่อสมาชิกเพื่อยืมหนังสือ จัดการค่าปรับ หรือแก้ไขข้อมูล
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fetchMembersAndMeta}
                className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMembers ? 'animate-spin' : ''}`} />
                <span>รีเฟรช</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectSubItemId('mbr_add')}
                className="px-3.5 py-1.5 bg-[#5346e0] hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>เพิ่มสมาชิกใหม่</span>
              </button>
            </div>
          </div>

          {/* Box 1: ค้นหาสมาชิกจากบาร์โค้ด / รหัสสมาชิก */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ค้นหาสมาชิกจากบาร์โค้ด / รหัสสมาชิก:
              </h3>
            </div>
            <form onSubmit={handleBarcodeSearchSubmit} className="p-5 flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">รหัสสมาชิก / บาร์โค้ด:</label>
              <input
                type="text"
                value={barcodeInput}
                onChange={e => setBarcodeInput(e.target.value)}
                placeholder="สแกนหรือพิมพ์รหัส เช่น 640506, 0155"
                className="w-64 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-sm font-mono focus:outline-none focus:ring-1 focus:ring-red-500"
              />
              <button
                type="submit"
                className="px-6 py-1.5 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] text-white font-bold text-xs rounded-full border border-[#c62818] transition cursor-pointer"
              >
                ค้นหา / เปิดข้อมูลสมาชิก
              </button>
            </form>
          </div>

          {/* Box 2: ค้นหาสมาชิกโดย ค้นจากคำ */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ค้นหาสมาชิกโดย ค้นจากคำ:
              </h3>
            </div>
            <form
              onSubmit={e => e.preventDefault()}
              className="p-5 flex flex-wrap items-center gap-3"
            >
              <select
                value={keywordField}
                onChange={e => setKeywordField(e.target.value)}
                className="px-3 py-1.5 bg-gradient-to-b from-white dark:from-slate-900 to-slate-100 dark:to-slate-800 border border-slate-300 dark:border-slate-600 rounded text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer min-w-[160px]"
              >
                <option value="all">ทุกฟิลด์ข้อมูล</option>
                <option value="name">ชื่อ - นามสกุล</option>
                <option value="nickname">ชื่อเล่น</option>
                <option value="barcode">รหัสสมาชิก / บาร์โค้ด</option>
                <option value="degree">ระดับชั้น / ห้อง</option>
                <option value="phone">เบอร์โทรศัพท์</option>
              </select>
              <input
                type="text"
                value={keywordInput}
                onChange={e => setKeywordInput(e.target.value)}
                placeholder="พิมพ์ชื่อสมาชิก เช่น สมชาย, นาอิฟ, ป.6/3..."
                className="w-full sm:w-80 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-sm focus:outline-none focus:ring-1 focus:ring-red-500"
              />
              <button
                type="submit"
                className="px-6 py-1.5 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] text-white font-bold text-xs rounded-full border border-[#c62818] transition cursor-pointer"
              >
                ค้นหา
              </button>
            </form>
          </div>

          {/* Box 3: [+] / [-] การค้นหาขั้นสูง */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setIsAdvancedOpen(prev => !prev)}
              className="text-base font-extrabold text-[#00008b] dark:text-indigo-300 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>{isAdvancedOpen ? '[-]' : '[+]'}</span>
              <span>การค้นหาขั้นสูง</span>
            </button>

            {isAdvancedOpen && (
              <div className="bg-white dark:bg-slate-900 p-5 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ประเภทสมาชิก:</label>
                    <select
                      value={advClass}
                      onChange={e => setAdvClass(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">ทุกประเภท</option>
                      {allClassOptions.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ระดับชั้น / ตำแหน่ง:</label>
                    <select
                      value={advDegree}
                      onChange={e => setAdvDegree(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">ทุกระดับชั้น</option>
                      {allDegreeOptions.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ห้อง / แผนก:</label>
                    <select
                      value={advAcademy}
                      onChange={e => setAdvAcademy(e.target.value)}
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">ทุกห้อง/แผนก</option>
                      {metaOptions.distinctAcademies.map(a => (
                        <option key={a} value={a}>{a}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">สถานะสมาชิก:</label>
                    <select
                      value={advStatus}
                      onChange={e => setAdvStatus(e.target.value as any)}
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">ทุกสถานะ</option>
                      <option value="Y">ใช้งานปกติ (Y)</option>
                      <option value="N">ยกเลิก / พ้นสภาพ (N)</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={advHasLoansOnly}
                      onChange={e => setAdvHasLoansOnly(e.target.checked)}
                    />
                    <span>เฉพาะผู้ที่กำลังยืมหนังสืออยู่</span>
                  </label>
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={advHasFinesOnly}
                      onChange={e => setAdvHasFinesOnly(e.target.checked)}
                    />
                    <span>เฉพาะผู้ที่มีค่าปรับค้างชำระ</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAdvClass('ALL');
                      setAdvDegree('ALL');
                      setAdvAcademy('ALL');
                      setAdvStatus('ALL');
                      setAdvHasLoansOnly(false);
                      setAdvHasFinesOnly(false);
                    }}
                    className="ml-auto text-rose-600 dark:text-rose-400 hover:underline font-bold cursor-pointer"
                  >
                    ล้างเงื่อนไขขั้นสูง
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Search Results + Right Facet Filters (hidden until search criteria are entered) */}
          {(Boolean(barcodeInput.trim()) ||
            Boolean(keywordInput.trim()) ||
            advClass !== 'ALL' ||
            advDegree !== 'ALL' ||
            advAcademy !== 'ALL' ||
            advStatus !== 'ALL' ||
            advHasLoansOnly ||
            advHasFinesOnly ||
            facetClass !== 'ALL' ||
            facetDegree !== 'ALL' ||
            facetStatus !== 'ALL') && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80">
            <div className="flex flex-col lg:flex-row gap-6">
              {/* Left: Member Cards */}
              <div className="flex-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 gap-2">
                  <div className="tabular-nums">
                    แสดงรายการที่{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {filteredSearchMembers.length > 0 ? (searchPage - 1) * searchPageSize + 1 : 0} -{' '}
                      {Math.min(searchPage * searchPageSize, filteredSearchMembers.length)}
                    </strong>{' '}
                    จากทั้งหมด <strong className="text-slate-900 dark:text-slate-100">{filteredSearchMembers.length.toLocaleString('th-TH')}</strong> คน
                  </div>

                  {(barcodeInput || keywordInput || advClass !== 'ALL' || advDegree !== 'ALL' || advAcademy !== 'ALL' || advStatus !== 'ALL' || advHasLoansOnly || advHasFinesOnly || facetClass !== 'ALL' || facetDegree !== 'ALL' || facetStatus !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBarcodeInput('');
                        setKeywordInput('');
                        setAdvClass('ALL');
                        setAdvDegree('ALL');
                        setAdvAcademy('ALL');
                        setAdvStatus('ALL');
                        setAdvHasLoansOnly(false);
                        setAdvHasFinesOnly(false);
                        setFacetClass('ALL');
                        setFacetDegree('ALL');
                        setFacetStatus('ALL');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-700 dark:text-rose-300 font-bold rounded-md border border-rose-200 dark:border-rose-800/70 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>ล้างตัวกรองทั้งหมด</span>
                    </button>
                  )}
                </div>

                {loadError ? (
                  <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl p-6 text-center text-rose-800 dark:text-rose-300 text-sm">
                    <p className="font-bold">{loadError}</p>
                    <button
                      type="button"
                      onClick={fetchMembersAndMeta}
                      className="mt-3 px-4 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-bold cursor-pointer"
                    >
                      ลองโหลดใหม่
                    </button>
                  </div>
                ) : isLoadingMembers ? (
                  <div className="space-y-3">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : filteredSearchMembers.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-8 text-center space-y-2">
                    <Users className="w-10 h-10 text-slate-300 mx-auto" />
                    <div className="font-bold text-slate-800 dark:text-slate-100">ไม่พบรายชื่อสมาชิกที่ตรงกับเงื่อนไข</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">ลองปรับคำค้นหาหรือล้างตัวกรองเพื่อแสดงสมาชิกทั้งหมด</p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {paginatedSearchMembers.map(m => (
                      <div
                        key={m.mbrid}
                        onClick={() => handleOpenMemberProfile(m)}
                        className="flex flex-col sm:flex-row items-stretch gap-4 cursor-pointer group"
                      >
                        <MemberAvatar member={m} sizeClass="w-24 sm:w-28 min-h-[112px]" textClass="text-2xl" />

                        <div className="flex-1 bg-white dark:bg-slate-900 border-2 border-[#5b86e5] group-hover:border-[#36d1dc] rounded-2xl p-4 transition space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-[#2b5876] transition">
                              {getMemberFullName(m)}
                              {m.nickname ? <span className="text-sm font-normal text-slate-500 dark:text-slate-400 ml-2">({m.nickname})</span> : null}
                            </h4>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                                m.is_active === 'N'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                              }`}
                            >
                              {m.is_active === 'N' ? 'ยกเลิกการใช้งาน' : 'ใช้งานปกติ'}
                            </span>
                          </div>

                          <div className="text-slate-700 dark:text-slate-200 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                            <span>
                              <strong className="text-slate-900 dark:text-slate-100">รหัสสมาชิก / บาร์โค้ด:</strong>{' '}
                              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{m.barcode_nmbr}</span>
                            </span>
                            <span>
                              <strong className="text-slate-900 dark:text-slate-100">ประเภท:</strong> {getMemberDisplayClass(m) || '-'}
                            </span>
                            <span>
                              <strong className="text-slate-900 dark:text-slate-100">ระดับชั้น / ตำแหน่ง:</strong> {m.degree || '-'}
                            </span>
                            {m.line_user_id ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                <MessageCircle className="w-3.5 h-3.5" />
                                ผูก LINE OA แล้ว{m.line_display_name ? ` (${m.line_display_name})` : ''}
                              </span>
                            ) : null}
                            {m.line_user_id ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                                <MessageCircle className="w-3.5 h-3.5" />
                                ผูก LINE OA แล้ว{m.line_display_name ? ` (${m.line_display_name})` : ''}
                              </span>
                            ) : null}
                            {m.academy && (
                              <span>
                                <strong className="text-slate-900 dark:text-slate-100">ห้อง/แผนก:</strong> {m.academy}
                              </span>
                            )}
                          </div>

                          <div className="text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                            <span>
                              <strong className="text-slate-800 dark:text-slate-100">โทรศัพท์:</strong> {m.home_phone || m.work_phone || '-'}
                            </span>
                            <span>
                              <strong className="text-slate-800 dark:text-slate-100">วันหมดอายุบัตร:</strong> {formatThaiDate(m.expdate)}
                            </span>
                          </div>

                          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                            <div className="flex items-center gap-4">
                              <span className={Number(m.active_loans_count || 0) > 0 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}>
                                กำลังยืม: {m.active_loans_count || 0} เล่ม
                              </span>
                              <span className={Number(m.fine_balance || 0) > 0 ? 'font-bold text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}>
                                ค่าปรับค้างชำระ: ฿{Number(m.fine_balance || 0).toFixed(2)}
                              </span>
                            </div>
                            <span className="text-indigo-700 dark:text-indigo-300 font-bold group-hover:underline flex items-center gap-1">
                              <span>คลิกเพื่อดูข้อมูล / ยืม-คืน</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {searchTotalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-700/80 text-xs gap-2 tabular-nums">
                    <div className="text-slate-600 dark:text-slate-300">
                      หน้า <strong className="text-slate-900 dark:text-slate-100">{searchPage}</strong> จาก <strong className="text-slate-900 dark:text-slate-100">{searchTotalPages}</strong>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={searchPage <= 1}
                        onClick={() => setSearchPage(p => Math.max(1, p - 1))}
                        className="px-3 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
                      >
                        ก่อนหน้า
                      </button>
                      <button
                        type="button"
                        disabled={searchPage >= searchTotalPages}
                        onClick={() => setSearchPage(p => Math.min(searchTotalPages, p + 1))}
                        className="px-3 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
                      >
                        ถัดไป
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Facet Filters Accordion */}
              <div className="w-full lg:w-72 shrink-0 space-y-3">
                <div className="flex items-center justify-between bg-slate-900 dark:bg-slate-700 text-white px-3.5 py-2.5 rounded-lg">
                  <span className="font-bold text-xs flex items-center gap-1.5">
                    <ListFilter className="w-4 h-4 text-indigo-400" />
                    <span>ตัวกรองค้นหาสมาชิก</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFacetClass('ALL');
                      setFacetDegree('ALL');
                      setFacetStatus('ALL');
                    }}
                    className="px-2 py-0.5 bg-white/20 hover:bg-white/30 text-white rounded text-[11px] font-semibold cursor-pointer"
                  >
                    ล้างตัวกรอง
                  </button>
                </div>

                {/* Status Facet */}
                <div className="bg-[#f0f4fc] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-700/80 bg-[#e3ecfc] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100">
                    สถานะสมาชิก
                  </div>
                  <div className="p-2 text-xs space-y-1">
                    {[
                      { val: 'ALL', label: `ทั้งหมด (${members.length})` },
                      { val: 'Y', label: `ใช้งานปกติ (${facetCounts.activeY})` },
                      { val: 'N', label: `ยกเลิก / จบการศึกษา (${facetCounts.activeN})` }
                    ].map(opt => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setFacetStatus(opt.val as any)}
                        className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer tabular-nums ${
                          facetStatus === opt.val
                            ? 'bg-[#5346e0] text-white font-bold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Class Facet */}
                <div className="bg-[#f0f4fc] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-700/80 bg-[#e3ecfc] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100">
                    ประเภทสมาชิก
                  </div>
                  <div className="p-2 text-xs space-y-1 max-h-48 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => setFacetClass('ALL')}
                      className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                        facetClass === 'ALL' ? 'bg-[#5346e0] text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                      }`}
                    >
                      ทุกประเภท
                    </button>
                    {facetCounts.classes.map(([cls, count]) => (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => setFacetClass(facetClass === cls ? 'ALL' : cls)}
                        className={`w-full text-left px-2.5 py-1.5 rounded flex items-center justify-between cursor-pointer tabular-nums ${
                          facetClass === cls ? 'bg-[#5346e0] text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                        }`}
                      >
                        <span className="truncate">{cls}</span>
                        <span className="opacity-75 text-[11px]">{count}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Degree Facet */}
                <div className="bg-[#f0f4fc] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-700/80 bg-[#e3ecfc] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100">
                    ระดับชั้น / ตำแหน่ง
                  </div>
                  <div className="p-2 text-xs space-y-1 max-h-56 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => setFacetDegree('ALL')}
                      className={`w-full text-left px-2.5 py-1.5 rounded cursor-pointer ${
                        facetDegree === 'ALL' ? 'bg-[#5346e0] text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                      }`}
                    >
                      ทุกระดับชั้น
                    </button>
                    {facetCounts.degrees.map(([deg, count]) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => setFacetDegree(facetDegree === deg ? 'ALL' : deg)}
                        className={`w-full text-left px-2.5 py-1.5 rounded flex items-center justify-between cursor-pointer tabular-nums ${
                          facetDegree === deg ? 'bg-[#5346e0] text-white font-bold' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                        }`}
                      >
                        <span className="truncate">{deg}</span>
                        <span className="opacity-75 text-[11px]">{count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ====================================================================
          VIEW 2: ข้อมูลสมาชิก + ยืมหนังสือ (mbr_info)
         ==================================================================== */}
      {activeSubItemId === 'mbr_info' && selectedMember && (
        <>
        <div className={`space-y-6 ${printSheetType !== 'none' ? 'print:hidden' : ''}`}>
          {/* Fine alert if any */}
          {fineBalance > 0 && (
            <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/80 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-900 dark:text-rose-200 text-sm font-bold">
                <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="tabular-nums">
                  สมาชิกมียอดค่าปรับค้างชำระ ฿{fineBalance.toFixed(2)} — ไม่สามารถยืมหนังสือได้จนกว่าจะชำระค่าปรับ
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelectSubItemId('mbr_account')}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                จัดการ / ชำระค่าปรับ
              </button>
            </div>
          )}

          {/* Member Details & Privilege Summary */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5">
            <div className="flex flex-col md:flex-row gap-5">
              <MemberAvatar member={selectedMember} sizeClass="w-28 h-32" textClass="text-3xl" />

              <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">ชื่อ - นามสกุล:</span>{' '}
                  <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{getMemberFullName(selectedMember)}</span>
                  {selectedMember.nickname && <span className="text-slate-500 dark:text-slate-400 ml-1">({selectedMember.nickname})</span>}
                </div>
                <div className="tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">รหัสสมาชิก / บาร์โค้ด:</span>{' '}
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{selectedMember.barcode_nmbr}</span>
                  <span className="text-slate-400 ml-2">(ID: {selectedMember.mbrid})</span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">ประเภทสมาชิก:</span>{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{getMemberDisplayClass(selectedMember) || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">ระดับชั้น / ห้อง:</span>{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedMember.degree || '-'} {selectedMember.academy ? `(${selectedMember.academy})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">โทรศัพท์:</span>{' '}
                  <span className="font-mono text-slate-800 dark:text-slate-100">{selectedMember.home_phone || selectedMember.work_phone || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">อีเมล:</span>{' '}
                  <span className="text-slate-800 dark:text-slate-100">{selectedMember.email || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Note:</span>{' '}
                  <span className="text-slate-800 dark:text-slate-100">{selectedMember.nfc && selectedMember.nfc !== '0' ? selectedMember.nfc : '-'}</span>
                </div>
                <div className="tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">วันหมดอายุบัตร:</span>{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{formatThaiDate(selectedMember.expdate)}</span>
                </div>

                {/* LINE OA Member Binding Status & Direct Test Push */}
                <div className="md:col-span-2 mt-1 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      LINE User ID:
                    </span>
                    {selectedMember.line_user_id ? (
                      <>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 break-all">
                          {selectedMember.line_user_id}
                        </span>
                        {selectedMember.line_display_name && (
                          <span className="text-slate-500 dark:text-slate-400">
                            ({selectedMember.line_display_name})
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        ยังไม่ผูกบัญชี LINE OA (นักเรียนผูกได้ผ่านปุ่มใน LINE OA หรือกรอกในหน้าแก้ไขสมาชิก)
                      </span>
                    )}
                  </div>
                  {selectedMember.line_user_id && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard && selectedMember.line_user_id) {
                            void navigator.clipboard.writeText(selectedMember.line_user_id);
                            showNotice('คัดลอก LINE User ID เรียบร้อยแล้ว');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        คัดลอก ID
                      </button>
                      <button
                        type="button"
                        disabled={isSendingMemberLineTest}
                        onClick={async () => {
                          setIsSendingMemberLineTest(true);
                          try {
                            const msg = `ทดสอบการแจ้งเตือนจากห้องสมุด\nเรียนคุณ ${getMemberFullName(selectedMember)} (รหัส ${selectedMember.barcode_nmbr})\nบัญชี LINE ของคุณเชื่อมต่อกับระบบห้องสมุดเรียบร้อยแล้ว`;
                            const res = await fetch('/api/line/send-member', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                mbrid: selectedMember.mbrid,
                                lineUserId: selectedMember.line_user_id,
                                message: msg,
                              }),
                            });
                            const data = await res.json();
                            if (!res.ok || !data?.success) {
                              showNotice(data?.error || 'ส่งข้อความ LINE ไม่สำเร็จ', 'error');
                            } else {
                              showNotice(`ส่งข้อความทดสอบ LINE ไปยัง ${getMemberFullName(selectedMember)} สำเร็จแล้ว`);
                            }
                          } catch {
                            showNotice('ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อส่งข้อความ LINE ได้', 'error');
                          } finally {
                            setIsSendingMemberLineTest(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#06C755] hover:bg-[#05b24c] disabled:opacity-60 text-white font-semibold cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        {isSendingMemberLineTest ? 'กำลังส่ง...' : 'ส่ง LINE ทดสอบ'}
                      </button>
                    </div>
                  )}
                </div>

                {memberPrivileges && (
                  <div className="md:col-span-2 mt-2 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700 dark:text-slate-200 tabular-nums">
                      <div className="flex flex-wrap gap-x-5 gap-y-1">
                        <span>
                          <strong>สิทธิพื้นฐาน:</strong> ยืมสูงสุด {memberPrivileges.checkoutLimit} เล่ม/ประเภท · {memberPrivileges.loanDays} วัน
                        </span>
                        <span>
                          <strong>ยืมต่อได้:</strong> {memberPrivileges.renewalLimit} ครั้ง
                        </span>
                        <span>
                          <strong>จองได้:</strong> {memberPrivileges.maxReservations} เล่ม/ประเภท
                        </span>
                        <span>
                          <strong>ค่าปรับ:</strong> ฿{memberPrivileges.finePerDay.toFixed(2)}/วัน
                        </span>
                      </div>
                      {privilegeMatrix.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowPrivilegeMatrixTable(prev => !prev)}
                          className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 underline cursor-pointer"
                        >
                          {showPrivilegeMatrixTable
                            ? 'ซ่อนตารางสิทธิแยกตามประเภททรัพยากร'
                            : `ดูสิทธิแยกตามประเภททรัพยากร (${privilegeMatrix.length} ประเภท)`}
                        </button>
                      )}
                    </div>

                    {showPrivilegeMatrixTable && privilegeMatrix.length > 0 && (
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg bg-slate-50/70 dark:bg-slate-800/60">
                        <table className="w-full text-left border-collapse text-[11px] tabular-nums">
                          <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700/80">
                            <tr>
                              <th className="py-1.5 px-2.5">ประเภททรัพยากรสารสนเทศ</th>
                              <th className="py-1.5 px-2.5 text-center">ยืมได้สูงสุด</th>
                              <th className="py-1.5 px-2.5 text-center">ระยะเวลายืม</th>
                              <th className="py-1.5 px-2.5 text-center">ค่าปรับ/วัน</th>
                              <th className="py-1.5 px-2.5 text-center">ยืมต่อได้</th>
                              <th className="py-1.5 px-2.5 text-center">จองได้สูงสุด</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700/80 bg-white dark:bg-slate-900">
                            {privilegeMatrix.map(rule => {
                              const blocked = rule.checkoutLimit <= 0 || rule.loanDays <= 0;
                              return (
                                <tr key={rule.material_cd} className={blocked ? 'bg-rose-50/50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300' : ''}>
                                  <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100">
                                    {rule.resourceType}
                                    {blocked && (
                                      <span className="ml-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">(งดยืมออก)</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-center font-bold">{rule.checkoutLimit} เล่ม</td>
                                  <td className="py-1.5 px-2.5 text-center">{rule.loanDays} วัน</td>
                                  <td className="py-1.5 px-2.5 text-center">฿{rule.finePerDay.toFixed(2)}</td>
                                  <td className="py-1.5 px-2.5 text-center">{rule.renewalLimit} ครั้ง</td>
                                  <td className="py-1.5 px-2.5 text-center">{rule.maxReservations} เล่ม</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Checkout Form */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50 flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Barcode className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
                <span>ยืมทรัพยากรสารสนเทศ (Check Out)</span>
              </h3>
              {matchedCheckoutRule ? (
                <span
                  className={`text-xs font-bold tabular-nums ${
                    matchedCheckoutRule.checkoutLimit <= 0 ||
                    matchedCheckoutRule.loanDays <= 0 ||
                    sameTypeActiveLoansCount >= matchedCheckoutRule.checkoutLimit
                      ? 'text-rose-700 dark:text-rose-300'
                      : 'text-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  [{matchedCheckoutRule.resourceType}] ยืมอยู่ {sameTypeActiveLoansCount} / {matchedCheckoutRule.checkoutLimit} เล่ม ·{' '}
                  {matchedCheckoutRule.loanDays} วัน · ค่าปรับ ฿{matchedCheckoutRule.finePerDay.toFixed(2)}/วัน
                </span>
              ) : (
                memberPrivileges && (
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                    กำลังยืมทั้งหมด {activeLoans.length} เล่ม (สิทธิยืมตรวจสอบตามประเภททรัพยากร)
                  </span>
                )
              )}
            </div>

            <form onSubmit={handleCheckoutToMember} className="p-5 space-y-4 text-xs">
              {matchedCheckoutBook && matchedCheckoutRule && (
                <div
                  className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    matchedCheckoutRule.checkoutLimit <= 0 || matchedCheckoutRule.loanDays <= 0
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700/80 text-rose-900 dark:text-rose-200'
                      : sameTypeActiveLoansCount >= matchedCheckoutRule.checkoutLimit
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200'
                      : 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70 text-indigo-950 dark:text-indigo-200'
                  }`}
                >
                  <div>
                    <span className="font-bold">{matchedCheckoutBook.title}</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      (ประเภท: {matchedCheckoutRule.resourceType})
                    </span>
                    {(matchedCheckoutRule.checkoutLimit <= 0 || matchedCheckoutRule.loanDays <= 0) && (
                      <div className="font-bold text-rose-700 dark:text-rose-300 mt-0.5">
                        ไม่อนุญาตให้สมาชิกประเภท "{getMemberDisplayClass(selectedMember)}" ยืมทรัพยากรประเภทนี้ (งดยืมออก)
                      </div>
                    )}
                    {matchedCheckoutRule.checkoutLimit > 0 &&
                      sameTypeActiveLoansCount >= matchedCheckoutRule.checkoutLimit && (
                        <div className="font-bold text-amber-800 dark:text-amber-300 mt-0.5">
                          สมาชิกยืมทรัพยากรประเภท "{matchedCheckoutRule.resourceType}" ครบโควตาแล้ว ({sameTypeActiveLoansCount}/{matchedCheckoutRule.checkoutLimit} เล่ม)
                        </div>
                      )}
                    {isLostBookStatus(matchedCheckoutBook.status) && (
                      <div className="font-bold text-rose-700 dark:text-rose-300 mt-0.5 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          สถานะปัจจุบัน: "{matchedCheckoutBook.status || 'สูญหาย'}" — ระบบจะแสดงหน้าต่างยืนยันก่อนบันทึกการยืม
                        </span>
                      </div>
                    )}
                  </div>
                  <span className="font-mono font-bold tabular-nums">
                    ยืมต่อ {matchedCheckoutRule.renewalLimit} ครั้ง · จอง {matchedCheckoutRule.maxReservations} เล่ม
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-7 space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    สแกนบาร์โค้ด / เลขทะเบียนหนังสือ:
                  </label>
                  <input
                    ref={checkoutBarcodeInputRef}
                    autoFocus
                    type="text"
                    value={checkoutBookCode}
                    onChange={e => setCheckoutBookCode(e.target.value)}
                    placeholder="สแกนบาร์โค้ดหรือพิมพ์เลขทะเบียน เช่น 0000002546"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">วันกำหนดส่งคืน:</label>
                  <input
                    type="date"
                    value={checkoutDueDate}
                    onChange={e => {
                      setCheckoutDueDate(e.target.value);
                      setCheckoutDueDateManual(true);
                    }}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono tabular-nums"
                  />
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={
                      isCheckingOut ||
                      fineBalance > 0 ||
                      selectedMember.is_active === 'N' ||
                      Boolean(
                        matchedCheckoutRule &&
                          (matchedCheckoutRule.checkoutLimit <= 0 || matchedCheckoutRule.loanDays <= 0)
                      )
                    }
                    title={fineBalance > 0 ? 'ไม่สามารถยืมได้จนกว่าจะชำระค่าปรับ' : undefined}
                    className="w-full py-2 px-4 bg-[#5346e0] hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg transition cursor-pointer"
                  >
                    {isCheckingOut ? 'กำลังบันทึก...' : 'บันทึกยืมออก'}
                  </button>
                </div>
              </div>

              {/* Optional quick book search picker */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  หรือค้นหาจากชื่อเรื่องเพื่อเลือกเลขทะเบียน:
                </label>
                <input
                  type="text"
                  value={bookSearchPick}
                  onChange={e => setBookSearchPick(e.target.value)}
                  placeholder="พิมพ์ชื่อหนังสือหรือชื่อผู้แต่ง..."
                  className="w-full md:w-96 px-3 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
                />
                {availableBookMatches.length > 0 && (
                  <div className="mt-2 border border-slate-200 dark:border-slate-700/80 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto bg-white dark:bg-slate-900">
                    {availableBookMatches.map(b => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setCheckoutBookCode(b.accession_no || b.barcode || b.id);
                          setCheckoutDueDateManual(false);
                          setBookSearchPick('');
                          setTimeout(() => checkoutBarcodeInputRef.current?.focus(), 40);
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{b.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {b.author || '-'} · {b.call_number || '-'} · {b.resource_type || 'หนังสือทั่วไป (000-900)'}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 shrink-0 tabular-nums">
                          {b.accession_no || b.barcode}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </form>
          </div>

          {/* Currently Checked Out Books Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                รายการหนังสือที่กำลังยืมอยู่ ({activeLoans.length} เล่ม)
              </h3>
              <div className="flex items-center gap-2 flex-wrap">
                {memberDetailLoading && <span className="text-xs text-slate-500 dark:text-slate-400">กำลังโหลด...</span>}
                <a
                  href="/student-display"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="เปิดหน้าจอเสริมฝั่งผู้ยืม เพื่อให้นักเรียนตรวจสอบรายการและกดยืนยันการยืมด้วยตนเอง"
                  className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>จอเสริมผู้ยืม</span>
                </a>
                <button
                  type="button"
                  disabled={activeLoans.length === 0}
                  onClick={() => triggerPrintSheet('active_loans')}
                  title="พิมพ์รายการยืมออก"
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-slate-800 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์รายการยืมออก</span>
                </button>
              </div>
            </div>

            {activeLoans.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                สมาชิกยังไม่มีรายการหนังสือที่กำลังยืมอยู่ในขณะนี้
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                      <th className="py-2.5 px-3">ชื่อเรื่อง / ประเภททรัพยากร</th>
                      <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                      <th className="py-2.5 px-3">วันที่ยืม</th>
                      <th className="py-2.5 px-3">กำหนดส่งคืน</th>
                      <th className="py-2.5 px-3">วันเกินกำหนด (ค่าปรับ)</th>
                      <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                      <th className="py-2.5 px-3 text-center">ยืมต่อ</th>
                      <th className="py-2.5 px-3 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {activeLoans.map(b => {
                      const overdue =
                        typeof b.overdue_days === 'number' ? b.overdue_days : calcOverdueDays(b.due_date);
                      const loanRule = resolveRuleForBook(b);
                      const maxRenew = loanRule ? loanRule.renewalLimit : memberPrivileges?.renewalLimit ?? 3;
                      const dailyRate =
                        typeof b.daily_rate === 'number'
                          ? b.daily_rate
                          : loanRule?.finePerDay ?? Number(b.fine_per_day ?? memberPrivileges?.finePerDay ?? 1);
                      const estFine =
                        typeof b.estimated_fine === 'number'
                          ? b.estimated_fine
                          : Number((overdue * dailyRate).toFixed(2));
                      const renewCount = Number(b.renewal_count || 0);
                      const renewExhausted = maxRenew <= 0 || renewCount >= maxRenew;
                      const storageLocationText = b.storage_location || b.category || '-';
                      const operatorDisplay =
                        b.checked_out_by || currentOperatorDisplayName || currentOperatorUsername || '-';
                      const loanConfirmation = findLoanConfirmation(loanConfirmations, {
                        mbrid: selectedMember?.mbrid,
                        memberBarcode: selectedMember?.barcode_nmbr,
                        memberName: getMemberFullName(selectedMember),
                        bookId: b.id,
                        bookBarcode: b.barcode || b.accession_no,
                        checkoutDate: b.checkout_date
                      });

                      return (
                        <tr key={b.id} className={overdue > 0 ? 'bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100/70 dark:hover:bg-rose-900/45' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'}>
                          <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                            {b.accession_no || b.barcode}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100">{b.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {b.resource_type || loanRule?.resourceType || 'หนังสือทั่วไป (000-900)'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{storageLocationText}</td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {formatThaiDate(b.checkout_date)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={overdue > 0 ? 'text-rose-700 dark:text-rose-300 font-bold' : 'text-slate-700 dark:text-slate-200'}>
                              {formatThaiDate(b.due_date)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {overdue > 0 ? (
                              <div>
                                <div className="font-bold text-rose-600 dark:text-rose-400">
                                  {overdue} วัน (฿{estFine.toFixed(2)})
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  ฿{dailyRate.toFixed(2)}/วัน
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="text-slate-600 dark:text-slate-300">0 วัน (฿0.00)</div>
                                <div className="text-[10px] text-slate-400">
                                  ฿{dailyRate.toFixed(2)}/วัน
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{operatorDisplay}</td>
                          <td className="py-2.5 px-3 text-center font-mono">
                            <span className={renewExhausted ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-800 dark:text-slate-100'}>
                              {renewCount} / {maxRenew}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                            {loanConfirmation ? (
                              <span
                                title={`ผู้ยืมกดยืนยันด้วยตนเองเมื่อ ${formatThaiConfirmDateTime(loanConfirmation.confirmedAt)}`}
                                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold mr-1.5 align-middle"
                              >
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                <span>ยืนยันแล้ว</span>
                              </span>
                            ) : (
                              <span
                                title="รอผู้ยืมกดยืนยันที่หน้าจอเสริม"
                                className="inline-flex items-center text-[11px] text-slate-400 dark:text-slate-500 font-medium mr-1.5 align-middle"
                              >
                                รอยืนยัน
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={renewExhausted}
                              title={
                                maxRenew <= 0
                                  ? 'ไม่อนุญาตให้ยืมต่อทรัพยากรประเภทนี้'
                                  : renewCount >= maxRenew
                                  ? `ยืมต่อครบสิทธิ์แล้ว (${renewCount}/${maxRenew})`
                                  : 'ต่ออายุการยืม'
                              }
                              onClick={() => handleRenewBook(b)}
                              className="px-2.5 py-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 disabled:opacity-40 disabled:cursor-not-allowed text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80 rounded font-bold cursor-pointer"
                            >
                              ยืมต่อ
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReturnFromMemberProfile(b)}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold cursor-pointer"
                            >
                              คืนหนังสือ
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

          {/* Currently Checked Out E-Books Table + Staff E-Book Checkout (1 file = max 10 borrowers, auto-return on due date, NO fines) */}
          {(() => {
            const activeEbookLoans = memberEbookLoans.filter((l: any) => l.status === 'active');
            const bookByIdMap = new Map<string, any>();
            for (const b of books || []) {
              if (b?.id) bookByIdMap.set(String(b.id), b);
            }
            return (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-teal-200/90 dark:border-teal-800/70 overflow-hidden shadow-2xs">
                <div className="px-4 py-3 border-b border-teal-200/80 dark:border-teal-800/70 bg-teal-50/45 dark:bg-teal-950/25 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      รายการ E-Book ที่กำลังยืมอยู่ ({activeEbookLoans.length} เล่ม)
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-700/80 text-[11px] font-bold">
                      คืนอัตโนมัติเมื่อครบกำหนด · ไม่มีค่าปรับ · สูงสุด 10 คน/ไฟล์
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isLoadingMemberEbooks && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">กำลังโหลด...</span>
                    )}
                    <button
                      type="button"
                      onClick={() => selectedMember?.mbrid && loadMemberEbookLoans(selectedMember.mbrid)}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>รีเฟรช</span>
                    </button>
                  </div>
                </div>

                {/* Staff E-Book Checkout Bar */}
                <form
                  onSubmit={handleStaffBorrowEbook}
                  className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center gap-2.5 text-xs"
                >
                  <label className="font-bold text-teal-900 dark:text-teal-200 shrink-0">
                    ทำรายการยืม E-Book ให้สมาชิก:
                  </label>
                  <select
                    value={ebookCheckoutBookId}
                    onChange={(e) => setEbookCheckoutBookId(e.target.value)}
                    disabled={isMutatingEbookLoan || selectedMember.is_active === 'N'}
                    className="flex-1 min-w-[240px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
                  >
                    <option value="">
                      {availableEbookCatalog.length === 0
                        ? '-- ยังไม่มีหนังสือที่แนบไฟล์หรือลิงก์ E-book ในระบบ --'
                        : `-- เลือกรายการ E-Book ที่ต้องการยืม (${availableEbookCatalog.length} เล่ม) --`}
                    </option>
                    {availableEbookCatalog.map((eb: any) => {
                      const matched = bookByIdMap.get(String(eb.book_id));
                      const activeCnt = Number(eb.active_borrowers_count || 0);
                      const maxCnt = Number(eb.max_concurrent_borrowers || 10);
                      const isFull = activeCnt >= maxCnt;
                      const acc = matched?.accession_no || matched?.barcode || eb.book_id;
                      const title = matched?.title || eb.file_name || eb.book_id;
                      return (
                        <option key={eb.book_id} value={eb.book_id} disabled={isFull}>
                          [{acc}] {title} — กำลังยืม {activeCnt}/{maxCnt} คน{isFull ? ' (เต็มแล้ว)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="submit"
                    disabled={!ebookCheckoutBookId || isMutatingEbookLoan || selectedMember.is_active === 'N'}
                    className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold rounded-lg cursor-pointer shrink-0 transition"
                  >
                    {isMutatingEbookLoan ? 'กำลังบันทึก...' : 'บันทึกยืม E-Book'}
                  </button>
                </form>

                {activeEbookLoans.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    สมาชิกยังไม่มีรายการ E-Book ที่กำลังยืมอยู่ในขณะนี้
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                          <th className="py-2.5 px-3">ชื่อเรื่อง / ประเภททรัพยากร</th>
                          <th className="py-2.5 px-3">สถานที่จัดเก็บ / ไฟล์ E-book</th>
                          <th className="py-2.5 px-3">วันที่ยืม</th>
                          <th className="py-2.5 px-3">กำหนดส่งคืน</th>
                          <th className="py-2.5 px-3 text-center">กำลังยืม</th>
                          <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                          <th className="py-2.5 px-3 text-center">ยืมต่อ</th>
                          <th className="py-2.5 px-3 text-right">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {activeEbookLoans.map((loan: any) => {
                          const matchedBook = bookByIdMap.get(String(loan.book_id));
                          const acc = matchedBook?.accession_no || matchedBook?.barcode || loan.book_id;
                          const title = matchedBook?.title || loan.ebook?.file_name || `E-Book (${loan.book_id})`;
                          const primaryType = matchedBook?.resource_type || '';
                          const storageLoc = matchedBook?.storage_location || matchedBook?.category || 'หนังสืออิเล็กทรอนิกส์ (E-book)';
                          const renewCount = Number(loan.renewal_count || 0);
                          const renewExhausted = renewCount >= 3;
                          const activeCnt = Number(loan.ebook?.active_borrowers_count || 1);
                          const maxCnt = Number(loan.ebook?.max_concurrent_borrowers || 10);

                          return (
                            <tr key={loan.id} className="hover:bg-teal-50/35 dark:hover:bg-teal-950/25">
                              <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                {acc}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-slate-900 dark:text-slate-100">{title}</div>
                                <div className="text-[11px] text-teal-700 dark:text-teal-300 font-semibold flex flex-wrap items-center gap-1.5">
                                  <span>หนังสืออิเล็กทรอนิกส์ (E-book)</span>
                                  {primaryType && primaryType !== 'หนังสืออิเล็กทรอนิกส์ (E-book)' && (
                                    <span className="text-slate-500 dark:text-slate-400 font-normal">· {primaryType}</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                                <div>{storageLoc}</div>
                                {loan.ebook?.file_name && (
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                                    {loan.ebook.file_name}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {formatThaiDate(loan.borrowed_at)}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap font-semibold">
                                {formatThaiDate(loan.due_date)}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md font-mono font-bold text-xs ${
                                    activeCnt >= maxCnt
                                      ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                      : 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                                  }`}
                                >
                                  {activeCnt}/{maxCnt} คน
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                                {loan.operator_name || 'ยืมผ่าน OPAC (ตนเอง)'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono">
                                <span className={renewExhausted ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-slate-800 dark:text-slate-100'}>
                                  {renewCount} / 3
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  disabled={renewExhausted || isMutatingEbookLoan}
                                  onClick={() => handleStaffRenewEbook(loan)}
                                  className="px-2.5 py-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 disabled:opacity-40 disabled:cursor-not-allowed text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80 rounded font-bold cursor-pointer"
                                >
                                  ยืมต่อ
                                </button>
                                <button
                                  type="button"
                                  disabled={isMutatingEbookLoan}
                                  onClick={() => handleStaffReturnEbook(loan)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded font-bold cursor-pointer"
                                >
                                  คืน E-Book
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
            );
          })()}

          {/* Book Reservations / Holds Section (enforces max_reservations from checkout_privs) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="bg-amber-50/70 dark:bg-amber-950/40 px-4 py-2.5 border-b border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                รายการจองทรัพยากรสารสนเทศ (Reservations / Holds · {memberReservations.length} รายการ)
              </h3>
              <div className="flex items-center gap-2.5 flex-wrap">
                {matchedReserveRule && (
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      matchedReserveRule.maxReservations <= 0 ||
                      sameTypeActiveHoldsCount >= matchedReserveRule.maxReservations
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    [{matchedReserveRule.resourceType}] จองอยู่ {sameTypeActiveHoldsCount} / {matchedReserveRule.maxReservations} เล่ม
                  </span>
                )}
                <button
                  type="button"
                  disabled={memberReservations.length === 0}
                  onClick={() => triggerPrintSheet('reservations')}
                  title="พิมพ์รายการจองทรัพยากรสารสนเทศ"
                  className="px-3 py-1 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-slate-800 dark:text-slate-100 border border-amber-300 dark:border-amber-700/80 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>พิมพ์รายการจอง</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleReserveBook} className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex flex-col sm:flex-row gap-2.5 items-end">
                <div className="flex-1 w-full space-y-1">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    สแกนบาร์โค้ด / เลขทะเบียนหนังสือที่ต้องการจอง:
                  </label>
                  <input
                    type="text"
                    value={reserveBookCode}
                    onChange={e => setReserveBookCode(e.target.value)}
                    placeholder="กรอกรหัสหนังสือหรือเลขทะเบียน เพื่อจองให้สมาชิก"
                    className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div className="flex-1 w-full space-y-1">
                  <label className="font-semibold text-slate-600 dark:text-slate-300 block">หรือค้นหาจากชื่อเรื่อง:</label>
                  <input
                    type="text"
                    value={reserveBookSearchPick}
                    onChange={e => setReserveBookSearchPick(e.target.value)}
                    placeholder="พิมพ์ชื่อเรื่องหนังสือ..."
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={
                    isReservingBook ||
                    selectedMember.is_active === 'N' ||
                    Boolean(matchedReserveRule && matchedReserveRule.maxReservations <= 0)
                  }
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer shrink-0"
                >
                  {isReservingBook ? 'กำลังจอง...' : 'บันทึกการจอง'}
                </button>
              </div>

              {reserveBookMatches.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto bg-white dark:bg-slate-900">
                  {reserveBookMatches.map(b => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setReserveBookCode(b.accession_no || b.barcode || b.id);
                        setReserveBookSearchPick('');
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{b.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {b.resource_type || '-'} · สถานะ: {b.status}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0 tabular-nums">
                        {b.accession_no || b.barcode}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            {memberReservations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                สมาชิกยังไม่มีรายการจองหนังสือในขณะนี้
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2 px-3">เลขทะเบียน</th>
                      <th className="py-2 px-3">ชื่อเรื่อง / ประเภททรัพยากร</th>
                      <th className="py-2 px-3">สถานะหนังสือ</th>
                      <th className="py-2 px-3">กำหนดส่งคืน</th>
                      <th className="py-2 px-3">วันที่จอง</th>
                      <th className="py-2 px-3">กำหนดรับหนังสือ</th>
                      <th className="py-2 px-3 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {memberReservations.map(resItem => {
                      const reservedBook =
                        books.find(b => String(b.id) === String(resItem.book_id)) ||
                        findBookByCodeInput(resItem.barcode);
                      const isBookCurrentlyBorrowed =
                        Boolean(resItem.is_checked_out) ||
                        Boolean(reservedBook && isCheckedOutStatus(reservedBook.status, biblioStatuses)) ||
                        activeLoans.some(a => String(a.id) === String(resItem.book_id));
                      const bookStatusDisplay = resolveBiblioStatusDescription(
                        resItem.book_status || reservedBook?.status,
                        biblioStatuses
                      );
                      const bookAvailable = isAvailableBiblioStatus(bookStatusDisplay, biblioStatuses);
                      const bookDueRaw =
                        resItem.book_due_date ||
                        (isBookCurrentlyBorrowed ? reservedBook?.due_date : '') ||
                        '';
                      const isBlockedByFine = fineBalance > 0;

                      return (
                        <tr key={resItem.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="py-2 px-3 font-mono font-bold text-amber-800 dark:text-amber-300">{resItem.barcode}</td>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100">{resItem.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">{resItem.resource_type}</div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                isBookCurrentlyBorrowed
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
                                  : bookAvailable
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70'
                              }`}
                            >
                              {bookStatusDisplay}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {bookDueRaw ? formatThaiDate(bookDueRaw) : '-'}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{formatThaiDateTime(resItem.reserved_at)}</td>
                          <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-100">{formatThaiDate(resItem.expires_at)}</td>
                          <td className="py-2 px-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              disabled={
                                isCheckingOut ||
                                isBlockedByFine ||
                                selectedMember.is_active === 'N' ||
                                isBookCurrentlyBorrowed
                              }
                              title={
                                isBlockedByFine
                                  ? 'ไม่สามารถยืมได้จนกว่าจะชำระค่าปรับ'
                                  : isBookCurrentlyBorrowed
                                  ? 'ไม่สามารถยืมได้ เนื่องจากหนังสือมีสถานะถูกยืมอยู่'
                                  : 'รับหนังสือ (ยืมออก)'
                              }
                              onClick={e => handleCheckoutToMember(e as any, resItem.barcode)}
                              className="px-2.5 py-1 bg-[#5346e0] hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded font-bold cursor-pointer"
                            >
                              {isBookCurrentlyBorrowed ? 'กำลังถูกยืม' : 'รับหนังสือ (ยืมออก)'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelReservation(resItem.id, resItem.title)}
                              className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-slate-200 dark:border-slate-700/80 rounded font-bold cursor-pointer"
                            >
                              ยกเลิกจอง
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

        {/* Printable Sheet for Active Loans or Reservations */}
        {printSheetType !== 'none' && (
          <div className="hidden print:block p-6 text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 space-y-4">
            <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
              <div>
                <h1 className="text-lg font-bold">{libraryName}</h1>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  {printSheetType === 'active_loans'
                    ? 'ใบรายการยืมทรัพยากรสารสนเทศ (Active Loans Receipt)'
                    : 'ใบรายการจองทรัพยากรสารสนเทศ (Reservations List)'}
                </p>
              </div>
              <div className="text-right text-xs">
                <div>วันที่พิมพ์: {new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
                <div>ผู้ให้บริการ: {currentOperatorDisplayName}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded p-3">
              <div><strong>ชื่อ - นามสกุล:</strong> {getMemberFullName(selectedMember)}</div>
              <div><strong>รหัสสมาชิก / บาร์โค้ด:</strong> {selectedMember.barcode_nmbr} (ID: {selectedMember.mbrid})</div>
              <div><strong>ประเภทสมาชิก:</strong> {getMemberDisplayClass(selectedMember) || '-'}</div>
              <div><strong>ระดับชั้น / ห้อง:</strong> {selectedMember.degree || '-'} {selectedMember.academy ? `(${selectedMember.academy})` : ''}</div>
            </div>

            {printSheetType === 'active_loans' ? (
              <table className="w-full text-left border-collapse border border-slate-400 text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800">
                    <th className="border border-slate-400 py-1.5 px-2 text-center">#</th>
                    <th className="border border-slate-400 py-1.5 px-2">เลขทะเบียน / บาร์โค้ด</th>
                    <th className="border border-slate-400 py-1.5 px-2">ชื่อเรื่อง</th>
                    <th className="border border-slate-400 py-1.5 px-2">สถานที่จัดเก็บ</th>
                    <th className="border border-slate-400 py-1.5 px-2">วันที่ยืม</th>
                    <th className="border border-slate-400 py-1.5 px-2">กำหนดส่งคืน</th>
                    <th className="border border-slate-400 py-1.5 px-2 text-right">ค่าปรับประเมิน</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLoans.map((b, idx) => {
                    const overdue = typeof b.overdue_days === 'number' ? b.overdue_days : calcOverdueDays(b.due_date);
                    const loanRule = resolveRuleForBook(b);
                    const dailyRate = typeof b.daily_rate === 'number' ? b.daily_rate : loanRule?.finePerDay ?? Number(b.fine_per_day ?? memberPrivileges?.finePerDay ?? 1);
                    const estFine = typeof b.estimated_fine === 'number' ? b.estimated_fine : Number((overdue * dailyRate).toFixed(2));
                    return (
                      <tr key={b.id}>
                        <td className="border border-slate-400 py-1.5 px-2 text-center">{idx + 1}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-mono">{b.accession_no || b.barcode}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-semibold">{b.title}</td>
                        <td className="border border-slate-400 py-1.5 px-2">{b.storage_location || b.category || '-'}</td>
                        <td className="border border-slate-400 py-1.5 px-2">{formatThaiDate(b.checkout_date)}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-semibold">{formatThaiDate(b.due_date)}</td>
                        <td className="border border-slate-400 py-1.5 px-2 text-right">{overdue > 0 ? `฿${estFine.toFixed(2)} (${overdue} วัน)` : '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse border border-slate-400 text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800">
                    <th className="border border-slate-400 py-1.5 px-2 text-center">#</th>
                    <th className="border border-slate-400 py-1.5 px-2">เลขทะเบียน</th>
                    <th className="border border-slate-400 py-1.5 px-2">ชื่อเรื่อง</th>
                    <th className="border border-slate-400 py-1.5 px-2">สถานะหนังสือ</th>
                    <th className="border border-slate-400 py-1.5 px-2">กำหนดส่งคืน</th>
                    <th className="border border-slate-400 py-1.5 px-2">วันที่จอง</th>
                    <th className="border border-slate-400 py-1.5 px-2">กำหนดรับหนังสือ</th>
                  </tr>
                </thead>
                <tbody>
                  {memberReservations.map((r, idx) => {
                    const reservedBook = books.find(b => String(b.id) === String(r.book_id)) || findBookByCodeInput(r.barcode);
                    const bookStatusDisplay = resolveBiblioStatusDescription(r.book_status || reservedBook?.status, biblioStatuses);
                    const dueRaw = r.book_due_date || reservedBook?.due_date || '';
                    return (
                      <tr key={r.id}>
                        <td className="border border-slate-400 py-1.5 px-2 text-center">{idx + 1}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-mono">{r.barcode}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-semibold">{r.title}</td>
                        <td className="border border-slate-400 py-1.5 px-2">{bookStatusDisplay}</td>
                        <td className="border border-slate-400 py-1.5 px-2">{dueRaw ? formatThaiDate(dueRaw) : '-'}</td>
                        <td className="border border-slate-400 py-1.5 px-2">{formatThaiDateTime(r.reserved_at)}</td>
                        <td className="border border-slate-400 py-1.5 px-2 font-semibold">{formatThaiDate(r.expires_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            <div className="pt-8 grid grid-cols-2 gap-8 text-xs text-center">
              <div>
                <div className="border-t border-slate-500 pt-1 max-w-[200px] mx-auto">ลายมือชื่อผู้ยืม / สมาชิก</div>
              </div>
              <div>
                <div className="border-t border-slate-500 pt-1 max-w-[200px] mx-auto">ลายมือชื่อเจ้าหน้าที่ ({currentOperatorDisplayName})</div>
              </div>
            </div>
          </div>
        )}
        </>
      )}

      {/* ====================================================================
          VIEW 3: แก้ไขข้อมูลสมาชิก (mbr_edit)
         ==================================================================== */}
      {activeSubItemId === 'mbr_edit' && selectedMember && (
        <form onSubmit={handleSaveEditMember} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
          <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-5 py-3 border-b border-[#d5e8e1] dark:border-emerald-900/50 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              แก้ไขข้อมูลสมาชิก: {getMemberFullName(selectedMember)}
            </h2>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-300">mbrid: {selectedMember.mbrid}</span>
          </div>

          <div className="p-6 space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <MemberAvatar member={{ ...selectedMember, ...editForm }} sizeClass="w-24 h-28" textClass="text-2xl" />
              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">อัปโหลดรูปโปรไฟล์สมาชิก (หรือระบุ URL รูปภาพ):</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handlePhotoUpload(e, url => setEditForm(prev => ({ ...prev, image_url: url })))}
                  className="text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold cursor-pointer"
                />
                <input
                  type="text"
                  value={editForm.image_url || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, image_url: e.target.value }))}
                  placeholder="https://..."
                  className="w-full sm:w-80 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">* รหัสสมาชิก / บาร์โค้ด:</label>
                <input
                  type="text"
                  required
                  value={editForm.barcode_nmbr || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, barcode_nmbr: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">คำนำหน้า:</label>
                <select
                  value={editForm.pre_name || 'ไม่ระบุ'}
                  onChange={e => setEditForm(prev => ({ ...prev, pre_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  {['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง', 'อ.', 'ดร.', 'ไม่ระบุ'].map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">* ชื่อจริง:</label>
                <input
                  type="text"
                  required
                  value={editForm.first_name || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, first_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">นามสกุล:</label>
                <input
                  type="text"
                  value={editForm.last_name || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, last_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ชื่อเล่น:</label>
                <input
                  type="text"
                  value={editForm.nickname || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, nickname: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">เพศ:</label>
                <select
                  value={editForm.sex || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, sex: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">ไม่ระบุ</option>
                  <option value="ชาย">ชาย</option>
                  <option value="หญิง">หญิง</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">อายุ:</label>
                <input
                  type="text"
                  value={editForm.age || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, age: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">สถานะการใช้งาน:</label>
                <select
                  value={editForm.is_active === 'N' ? 'N' : 'Y'}
                  onChange={e => setEditForm(prev => ({ ...prev, is_active: e.target.value as 'Y' | 'N' }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                >
                  <option value="Y">ใช้งานปกติ (Y)</option>
                  <option value="N">ยกเลิก / ระงับใช้งาน (N)</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ประเภทสมาชิก (class):</label>
                <select
                  value={editForm.class || getMemberDisplayClass(editForm)}
                  onChange={e => {
                    const selectedClass = e.target.value;
                    const matched = systemClassItems.find(c => c.description === selectedClass);
                    setEditForm(prev => ({
                      ...prev,
                      class: selectedClass,
                      ...(matched?.code ? { classification: matched.code } : {})
                    }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกประเภทสมาชิก --</option>
                  {systemClassOptions.map(cls => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                  {(() => {
                    const currentCls = editForm.class || getMemberDisplayClass(editForm);
                    return currentCls && !systemClassOptions.includes(currentCls) ? (
                      <option value={currentCls}>{currentCls}</option>
                    ) : null;
                  })()}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ระดับชั้น / ตำแหน่ง (degree):</label>
                <select
                  value={editForm.degree || ''}
                  onChange={e => {
                    const degVal = e.target.value;
                    const degCfg = systemDegreeItems.find(d => d.description === degVal);
                    const mappedClass =
                      degCfg?.mappedMemberType && systemClassOptions.includes(degCfg.mappedMemberType)
                        ? degCfg.mappedMemberType
                        : '';
                    const matchedCls = mappedClass ? systemClassItems.find(c => c.description === mappedClass) : null;
                    setEditForm(prev => ({
                      ...prev,
                      degree: degVal,
                      ...(mappedClass && !prev.class
                        ? { class: mappedClass, ...(matchedCls?.code ? { classification: matchedCls.code } : {}) }
                        : {})
                    }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกระดับชั้น / ตำแหน่ง --</option>
                  {systemDegreeOptions.map(deg => (
                    <option key={deg} value={deg}>{deg}</option>
                  ))}
                  {editForm.degree && !systemDegreeOptions.includes(editForm.degree) && (
                    <option value={editForm.degree}>{editForm.degree}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">โทรศัพท์มือถือ/บ้าน:</label>
                <input
                  type="text"
                  value={editForm.home_phone || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, home_phone: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">อีเมล:</label>
                <input
                  type="email"
                  value={editForm.email || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">วันหมดอายุบัตร:</label>
                <input
                  type="date"
                  value={editForm.expdate ? String(editForm.expdate).slice(0, 10) : ''}
                  onChange={e => setEditForm(prev => ({ ...prev, expdate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ชื่อผู้ใช้งาน (Username) OPAC:</label>
                <input
                  type="text"
                  value={editForm.username || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, username: e.target.value }))}
                  placeholder="อัตโนมัติจากชื่อจริง"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">รหัสผ่าน (Password) OPAC:</label>
                <div className="relative">
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={editForm.password || ''}
                    onChange={e => setEditForm(prev => ({ ...prev, password: e.target.value }))}
                    placeholder={selectedMember?.has_custom_password ? 'เว้นว่างหากใช้รหัสผ่านเดิม' : 'อัตโนมัติจากรหัสสมาชิก'}
                    className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword(prev => !prev)}
                    title={showEditPassword ? 'ซ่อนรหัสผ่าน' : 'เปิดดูรหัสผ่าน'}
                    aria-label={showEditPassword ? 'ซ่อนรหัสผ่าน' : 'เปิดดูรหัสผ่าน'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                  >
                    {showEditPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    LINE User ID (สำหรับแจ้งเตือน LINE OA):
                  </span>
                  {editForm.line_user_id && (
                    <button
                      type="button"
                      onClick={() => setEditForm(prev => ({ ...prev, line_user_id: '' }))}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      ล้างค่า / ยกเลิกการผูก
                    </button>
                  )}
                </label>
                <input
                  type="text"
                  value={editForm.line_user_id || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, line_user_id: e.target.value.trim() }))}
                  placeholder="เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (ผูกอัตโนมัติเมื่อนักเรียนกดผ่าน LINE OA / LIFF)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  ต้องขึ้นต้นด้วยตัว U ความยาว 33 ตัวอักษร (ไม่ใช่ @ID) — ระบบจะเติมให้อัตโนมัติเมื่อสมาชิกผูกบัญชีผ่าน LINE OA
                </p>
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 mb-1">
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    LINE User ID (สำหรับแจ้งเตือน LINE OA):
                  </span>
                  {editForm.line_user_id && (
                    <button
                      type="button"
                      onClick={() => setEditForm(prev => ({ ...prev, line_user_id: '' }))}
                      className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      ล้างค่า / ยกเลิกการผูก
                    </button>
                  )}
                </label>
                <input
                  type="text"
                  value={editForm.line_user_id || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, line_user_id: e.target.value.trim() }))}
                  placeholder="เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (ผูกอัตโนมัติเมื่อนักเรียนกดผ่าน LINE OA / LIFF)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  ต้องขึ้นต้นด้วยตัว U ความยาว 33 ตัวอักษร (ไม่ใช่ @ID) — ระบบจะเติมให้อัตโนมัติเมื่อสมาชิกผูกบัญชีผ่าน LINE OA
                </p>
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">Note:</label>
                <textarea
                  rows={2}
                  value={editForm.nfc || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, nfc: e.target.value }))}
                  placeholder="บันทึกหมายเหตุเพิ่มเติมของสมาชิก (จัดเก็บในฟิลด์ nfc)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ที่อยู่:</label>
                <textarea
                  rows={2}
                  value={editForm.address || ''}
                  onChange={e => setEditForm(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowEditPassword(false);
                  onSelectSubItemId('mbr_info');
                }}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-lg cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-6 py-2 bg-[#5346e0] hover:bg-indigo-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ====================================================================
          VIEW 4: ลบรายการสมาชิก (mbr_delete)
         ==================================================================== */}
      {activeSubItemId === 'mbr_delete' && selectedMember && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-rose-200 dark:border-rose-800/70 p-6 space-y-5 max-w-2xl">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-900/45 text-rose-700 dark:text-rose-300 shrink-0">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">ยืนยันการลบข้อมูลสมาชิก</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                การลบสมาชิกจะลบข้อมูลออกจากตารางสมาชิกและประวัติการเงินค่าปรับอย่างถาวร หากต้องการเก็บประวัติแนะนำให้ใช้เมนู "ยกเลิกการเป็นสมาชิก" แทน
              </p>
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 text-xs space-y-1.5">
            <div><strong>ชื่อสมาชิก:</strong> {getMemberFullName(selectedMember)}</div>
            <div><strong>รหัสสมาชิก / บาร์โค้ด:</strong> <span className="font-mono">{selectedMember.barcode_nmbr}</span> (ID: {selectedMember.mbrid})</div>
            <div><strong>ระดับชั้น/ประเภท:</strong> {getMemberDisplayClass(selectedMember)} · {selectedMember.degree}</div>
            <div className="tabular-nums">
              <strong>หนังสือที่ยืมค้างอยู่:</strong>{' '}
              <span className={activeLoans.length > 0 ? 'text-rose-700 dark:text-rose-300 font-bold' : ''}>{activeLoans.length} เล่ม</span>
            </div>
            <div className="tabular-nums">
              <strong>ค่าปรับค้างชำระ:</strong>{' '}
              <span className={fineBalance > 0 ? 'text-rose-700 dark:text-rose-300 font-bold' : ''}>฿{fineBalance.toFixed(2)}</span>
            </div>
          </div>

          {activeLoans.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-rose-800 dark:text-rose-300 font-semibold bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 p-3 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={forceDeleteWithLoans}
                onChange={e => setForceDeleteWithLoans(e.target.checked)}
              />
              <span>ยืนยันบังคับลบแม้สมาชิกยังมีหนังสือค้างส่ง {activeLoans.length} เล่ม</span>
            </label>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isDeletingMember || (activeLoans.length > 0 && !forceDeleteWithLoans)}
              onClick={handleConfirmDeleteMember}
              className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg cursor-pointer"
            >
              {isDeletingMember ? 'กำลังลบ...' : 'ยืนยันลบสมาชิกถาวร'}
            </button>
            <button
              type="button"
              onClick={() => onSelectSubItemId('mbr_info')}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-lg cursor-pointer"
            >
              กลับไปข้อมูลสมาชิก
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 5: ค่าปรับ (mbr_account) - Supabase member_account
         ==================================================================== */}
      {activeSubItemId === 'mbr_account' && selectedMember && (
        <div className="space-y-5">
          {/* KPI Strip (4 cards including Total Paid History) */}
          {(() => {
            const totalChargesAmt = memberAccounts
              .filter(a => String(a.transaction_type_cd || '').startsWith('+') || Number(a.amount) > 0)
              .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
            const totalPaidHistoryAmt = memberAccounts
              .filter(a => {
                const cd = String(a.transaction_type_cd || '').trim();
                const isDebit = cd.startsWith('+') || Number(a.amount) > 0;
                if (isDebit) return false;
                return isPaymentTransactionCodeOrDesc(cd, resolveTxTypeDescription(cd));
              })
              .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
            const totalWaivedCreditAmt = memberAccounts
              .filter(a => {
                const cd = String(a.transaction_type_cd || '').trim();
                const isDebit = cd.startsWith('+') || Number(a.amount) > 0;
                if (isDebit) return false;
                return !isPaymentTransactionCodeOrDesc(cd, resolveTxTypeDescription(cd));
              })
              .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">ยอดค่าปรับค้างชำระสุทธิ</div>
                  <div className={`text-2xl font-black mt-1 ${fineBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    ฿{fineBalance.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">รวมค่าปรับทั้งหมด</div>
                  <div className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-1">
                    ฿{totalChargesAmt.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">รวมหนี้ทั้งหมดที่เคยชำระ</div>
                  <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-1">
                    ฿{totalPaidHistoryAmt.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">ยอดลดหย่อน / เครดิต</div>
                  <div className="text-2xl font-black text-indigo-700 dark:text-indigo-300 mt-1">
                    ฿{totalWaivedCreditAmt.toFixed(2)}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Account Transaction Form */}
          <form onSubmit={handleSubmitAccountTx} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">บันทึกรายการค่าปรับ / รับชำระเงิน (member_account)</h3>
              {isSelectedTxPayment && (
                <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                  หมวดหมู่บัญชีรายรับอัตโนมัติ:{' '}
                  <strong>
                    {isSelectedTxProcPayment
                      ? 'ค่าปรับหนังสือหาย/ชำรุด (ค่าดำเนินการห้องสมุด)'
                      : isSelectedTxLostPayment
                        ? 'ค่าปรับหนังสือหาย/ชำรุด + ค่าดำเนินการห้องสมุด'
                        : 'ค่าปรับเกินกำหนด'}
                  </strong>
                </span>
              )}
            </div>

            {activeLostRound && (
              <div className="px-5 pt-3.5 pb-1">
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>
                        รอบแจ้งหนังสือหายวันที่ {activeLostRound.roundDate} ({activeLostRound.books.length} เล่ม)
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {lostRoundAnalysis.unpaidRounds.length > 1 &&
                        lostRoundAnalysis.unpaidRounds.map(r => (
                          <button
                            key={r.roundDate}
                            type="button"
                            onClick={() => {
                              setSelectedLostRoundDate(r.roundDate);
                              if (isSelectedTxLostPayment) applyLostRoundAutoFill(r, false);
                            }}
                            className={`px-2 py-0.5 rounded border text-[11px] font-bold cursor-pointer ${
                              r.roundDate === activeLostRound.roundDate
                                ? 'bg-amber-600 text-white border-amber-600'
                                : 'bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                            }`}
                          >
                            รอบ {r.roundDate} (฿{r.grandRemaining.toFixed(2)})
                          </button>
                        ))}
                      {!isSelectedTxLostPayment && activeLostRound.lostPlusProcRemaining > 0.009 && (
                        <button
                          type="button"
                          onClick={() => {
                            setTxType(lostPayDbCode);
                            applyLostRoundAutoFill(activeLostRound, false);
                          }}
                          className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
                        >
                          เติมยอดหนังสือหาย + ค่าดำเนินการอัตโนมัติ (฿{activeLostRound.lostPlusProcRemaining.toFixed(2)})
                        </button>
                      )}
                      {isSelectedTxLostPayment && activeLostRound.overdueRemaining > 0.009 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setTxType(overduePayDbCode);
                              const ovSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                                defaultProcessingFee,
                                mode: 'overdue_only',
                                roundDate: activeLostRound.roundDate,
                                targetAmount: activeLostRound.overdueRemaining
                              });
                              setTxAmount(
                                ovSuggestion.amount > 0.009
                                  ? ovSuggestion.amount.toFixed(2)
                                  : activeLostRound.overdueRemaining.toFixed(2)
                              );
                              setTxDesc(ovSuggestion.description || '');
                            }}
                            className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                          >
                            ชำระเฉพาะค่าปรับเกินกำหนด (฿{activeLostRound.overdueRemaining.toFixed(2)})
                          </button>
                          <button
                            type="button"
                            onClick={() => applyLostRoundAutoFill(activeLostRound, true)}
                            className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer"
                          >
                            รวมค่าปรับเกินกำหนดด้วย (+฿{activeLostRound.overdueRemaining.toFixed(2)} = ฿{activeLostRound.grandRemaining.toFixed(2)})
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-amber-900 dark:text-amber-200/90 space-y-0.5">
                    {activeLostRound.books.map((bk, idx) => (
                      <div key={bk.transid}>
                        {idx + 1}. ค่าชดใช้หนังสือหาย: <strong>{bk.title}</strong> — ฿{bk.price.toFixed(2)}
                      </div>
                    ))}
                    {activeLostRound.processingFee > 0.009 && (
                      <div>
                        {activeLostRound.books.length + 1}. ค่าดำเนินการแจ้งหนังสือหาย (คิด 1 ครั้ง/วัน/ใบเสร็จ) — <strong>฿{activeLostRound.processingFee.toFixed(2)}</strong>
                      </div>
                    )}
                    {activeLostRound.overdueTotal > 0.009 && (
                      <div>
                        {activeLostRound.books.length + (activeLostRound.processingFee > 0.009 ? 2 : 1)}. ค่าปรับเกินกำหนด {activeLostRound.overdueDays > 0 ? `${activeLostRound.overdueDays} วัน` : ''} — <strong>฿{activeLostRound.overdueTotal.toFixed(2)}</strong>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/70 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-300">
                    <span>
                      ชำระแล้ว: <strong>฿{activeLostRound.paidAmount.toFixed(2)}</strong> · คงเหลือหนังสือหาย+ค่าดำเนินการ:{' '}
                      <strong>฿{activeLostRound.lostPlusProcRemaining.toFixed(2)}</strong>
                      {activeLostRound.overdueRemaining > 0.009 && (
                        <>
                          {' '}· คงเหลือรวมเกินกำหนด: <strong>฿{activeLostRound.grandRemaining.toFixed(2)}</strong>
                        </>
                      )}
                    </span>
                    <span className="text-[10px] text-amber-800 dark:text-amber-300/80">
                      * ออกใบเสร็จรับเงินเฉพาะเมื่อชำระครบยอดของรอบนี้เท่านั้น
                    </span>
                  </div>
                </div>
              </div>
            )}

            {(() => {
              const showCompensationDropdown = isSelectedTxPayment && resolvableLostItems.length > 0;
              const isNonCashClear =
                showCompensationDropdown &&
                (lostCompensationOption === 'replace_book' || lostCompensationOption === 'found_book');

              const restoreNormalPaymentAutoFill = () => {
                if (isSelectedTxLostPayment && activeLostRound) {
                  applyLostRoundAutoFill(activeLostRound, false);
                } else if (isSelectedTxProcPayment) {
                  const procSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                    defaultProcessingFee,
                    mode: 'processing_only',
                    roundDate: selectedLostRoundDate || undefined,
                    targetAmount: fineBalance
                  });
                  setTxAmount(procSuggestion.amount > 0.009 ? procSuggestion.amount.toFixed(2) : '');
                  setTxDesc(procSuggestion.description || '');
                } else if (isSelectedTxOverduePayment) {
                  const ovSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                    defaultProcessingFee,
                    mode: 'overdue_only',
                    roundDate: selectedLostRoundDate || undefined,
                    targetAmount: fineBalance
                  });
                  setTxAmount(ovSuggestion.amount > 0.009 ? ovSuggestion.amount.toFixed(2) : '');
                  setTxDesc(ovSuggestion.description || '');
                } else if (isSelectedTxPayment && fineBalance > 0.009) {
                  const stdSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                    defaultProcessingFee,
                    mode: 'all',
                    roundDate: selectedLostRoundDate || undefined,
                    targetAmount: fineBalance
                  });
                  setTxAmount(
                    stdSuggestion.amount > 0.009
                      ? stdSuggestion.amount.toFixed(2)
                      : fineBalance.toFixed(2)
                  );
                  setTxDesc(stdSuggestion.description || '');
                }
              };

              return (
                <div className="p-5 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className={showCompensationDropdown ? 'sm:col-span-2 space-y-1' : 'sm:col-span-3 space-y-1'}>
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">ประเภทรายการ:</label>
                      <select
                        value={txType}
                        onChange={e => {
                          const next = e.target.value;
                          setTxType(next);
                          if (!next.startsWith('+')) {
                            setIncludeProcessingFee(false);
                          }
                          const nextMeta = transactionTypes.find(
                            t => t.code === next || t.code.toLowerCase() === next.toLowerCase()
                          );
                          const nextIsPay = isPaymentTransactionCodeOrDesc(next, nextMeta?.description);
                          const nextIsLost = nextIsPay && /หาย|ชำรุด/.test(String(nextMeta?.description || ''));
                          const nextIsProc = nextIsPay && /ดำเนินการ/.test(String(nextMeta?.description || ''));
                          const nextIsOverdue = nextIsPay && !nextIsLost && !nextIsProc;
                          if (!nextIsPay || nextIsOverdue || nextIsProc) {
                            setLostCompensationOption('pay_money');
                          }
                          if (nextIsLost && activeLostRound) {
                            applyLostRoundAutoFill(activeLostRound, false);
                          } else if (nextIsProc) {
                            const procSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                              defaultProcessingFee,
                              mode: 'processing_only',
                              roundDate: selectedLostRoundDate || undefined,
                              targetAmount: fineBalance
                            });
                            setTxAmount(procSuggestion.amount > 0.009 ? procSuggestion.amount.toFixed(2) : '');
                            setTxDesc(procSuggestion.description || '');
                          } else if (nextIsOverdue) {
                            const ovSuggestion = buildAutoFinePaymentSuggestion(memberAccounts, {
                              defaultProcessingFee,
                              mode: 'overdue_only',
                              roundDate: selectedLostRoundDate || undefined,
                              targetAmount: fineBalance
                            });
                            setTxAmount(ovSuggestion.amount > 0.009 ? ovSuggestion.amount.toFixed(2) : '');
                            setTxDesc(ovSuggestion.description || '');
                          } else if (!nextIsPay) {
                            setTxAmount('');
                            setTxDesc('');
                          }
                        }}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                      >
                        {groupedTransactionTypes.map(group => (
                          <optgroup key={group.label} label={group.label}>
                            {group.items.map(t => (
                              <option key={t.code} value={t.code}>
                                {t.description}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>

                    {showCompensationDropdown && (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-bold text-slate-700 dark:text-slate-200 block">รูปแบบการชดใช้:</label>
                        <select
                          value={lostCompensationOption}
                          onChange={e => {
                            const val = e.target.value as 'pay_money' | 'replace_book' | 'found_book';
                            setLostCompensationOption(val);
                            if (val === 'pay_money') {
                              restoreNormalPaymentAutoFill();
                            }
                          }}
                          className="w-full px-3 py-2 border border-indigo-300 dark:border-indigo-700 rounded-lg bg-white dark:bg-slate-900 font-semibold text-indigo-900 dark:text-indigo-200"
                        >
                          <option value="pay_money">1. ชำระเงินชดใช้ตามราคาหนังสือ</option>
                          <option value="replace_book">2. ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง</option>
                          <option value="found_book">3. พบหนังสือ</option>
                        </select>
                      </div>
                    )}

                    {isSelectedTxPayment && !isNonCashClear && (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-bold text-slate-700 dark:text-slate-200 block">ช่องทางการชำระ:</label>
                        <select
                          value={txPaymentMethod}
                          onChange={e => setTxPaymentMethod(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                        >
                          {(dbPaymentMethods.length > 0
                            ? dbPaymentMethods
                            : DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods
                          ).map(pm => (
                            <option key={pm.id || pm.code} value={pm.code}>
                              {pm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {isNonCashClear && (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="font-bold text-slate-700 dark:text-slate-200 block">รายการหนังสือที่แจ้งหาย:</label>
                        <select
                          value={selectedLostItemKey}
                          onChange={e => setSelectedLostItemKey(e.target.value)}
                          className="w-full px-3 py-2 border border-emerald-400 dark:border-emerald-700 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                        >
                          {resolvableLostItems.map(item => (
                            <option key={item.id} value={item.id}>
                              {item.title}
                              {item.barcode && item.barcode !== '-' ? ` (${item.barcode})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className={isSelectedTxPayment ? 'sm:col-span-2 space-y-1' : 'sm:col-span-3 space-y-1'}>
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">จำนวนเงิน (บาท):</label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={isNonCashClear ? '0' : '0.01'}
                          step="0.01"
                          required
                          readOnly={isNonCashClear}
                          value={txAmount}
                          onChange={e => {
                            if (!isNonCashClear) setTxAmount(e.target.value);
                          }}
                          placeholder="0.00"
                          className={`w-full px-3 py-2 border rounded-lg font-mono tabular-nums ${
                            isNonCashClear
                              ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-bold'
                              : 'border-slate-300 dark:border-slate-600'
                          }`}
                        />
                        {fineBalance > 0 &&
                          isSelectedTxPayment &&
                          !isNonCashClear &&
                          (!isSelectedTxOverduePayment || autoStandardPaymentSuggestion.amount > 0.009) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isSelectedTxLostPayment && activeLostRound) {
                                applyLostRoundAutoFill(activeLostRound, activeLostRound.overdueRemaining > 0.009);
                              } else if (isSelectedTxOverduePayment || isSelectedTxProcPayment) {
                                if (autoStandardPaymentSuggestion.amount > 0.009) {
                                  setTxAmount(autoStandardPaymentSuggestion.amount.toFixed(2));
                                  setTxDesc(autoStandardPaymentSuggestion.description || '');
                                }
                              } else {
                                setTxAmount(fineBalance.toFixed(2));
                                if (autoStandardPaymentSuggestion.description) {
                                  setTxDesc(autoStandardPaymentSuggestion.description);
                                }
                              }
                            }}
                            className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-lg font-bold whitespace-nowrap cursor-pointer"
                          >
                            เต็มยอด
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className={
                        showCompensationDropdown
                          ? 'sm:col-span-2 space-y-1'
                          : isSelectedTxPayment
                            ? 'sm:col-span-3 space-y-1'
                            : 'sm:col-span-4 space-y-1'
                      }
                    >
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">รายละเอียด / หมายเหตุ:</label>
                      <input
                        type="text"
                        value={txDesc}
                        onChange={e => {
                          const nextVal = e.target.value;
                          setTxDesc(nextVal);
                          const inferred = inferTxCodeForText(txType, nextVal);
                          if (inferred !== txType) {
                            skipNextTxTypeAutoFillRef.current = true;
                            setTxType(inferred);
                          }
                        }}
                        placeholder={
                          isNonCashClear
                            ? 'ระบบเติมรายละเอียดการลดหย่อนให้อัตโนมัติ'
                            : isSelectedTxLostPayment
                              ? defaultProcessingFee > 0
                                ? `ระบบเติมชื่อหนังสือ + ราคา + ค่าดำเนินการ ${formatBahtCompact(defaultProcessingFee)} บาทอัตโนมัติ (แก้ไขได้)`
                                : 'ระบบเติมชื่อหนังสือ + ราคาอัตโนมัติ (แก้ไขได้)'
                              : isSelectedTxPayment
                                ? 'ระบบเติมรายละเอียดค่าปรับให้อัตโนมัติ (แก้ไขได้)'
                                : txType.startsWith('-')
                                  ? 'เช่น คืนก่อนกำหนด'
                                  : 'เช่น ค่าปรับหนังสือชำรุด'
                        }
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        disabled={isSubmittingTx || isResolvingLostBook}
                        className={`w-full py-2 px-4 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50 ${
                          isNonCashClear
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-[#5346e0] hover:bg-indigo-700'
                        }`}
                      >
                        {isResolvingLostBook
                          ? 'กำลังเคลียร์...'
                          : isSubmittingTx
                            ? 'บันทึก...'
                            : isNonCashClear
                              ? 'ยืนยันเคลียร์ค่าปรับ'
                              : 'บันทึกรายการ'}
                      </button>
                    </div>
                  </div>

                  {!isSelectedTxPayment && txType.startsWith('+') && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        className={`inline-flex items-center gap-2.5 text-xs select-none ${
                          defaultProcessingFee > 0
                            ? 'cursor-pointer text-slate-800 dark:text-slate-100 font-semibold'
                            : 'cursor-not-allowed text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={defaultProcessingFee > 0 && includeProcessingFee}
                          disabled={defaultProcessingFee <= 0}
                          onChange={e => {
                            const checked = e.target.checked;
                            setIncludeProcessingFee(checked);
                            if (checked && txType.toLowerCase() !== lostChargeDbCode.toLowerCase()) {
                              skipNextTxTypeAutoFillRef.current = true;
                              setTxType(lostChargeDbCode);
                            }
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span>
                          {defaultProcessingFee > 0
                            ? `คิดค่าดำเนินการแจ้งหนังสือหายเพิ่มอีก ฿${formatBahtCompact(defaultProcessingFee)} บาท (บันทึกแยกเป็นรายการค่าดำเนินการให้อัตโนมัติ)`
                            : 'ค่าดำเนินการแจ้งหนังสือหายถูกตั้งค่าไว้ที่ 0 บาท (ไม่คิดค่าดำเนินการเพิ่มเติม)'}
                        </span>
                      </label>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        ปรับยอดได้ที่ การตั้งค่าส่วนดูแลระบบ
                      </span>
                    </div>
                  )}

                  {isNonCashClear && (
                    <div className="rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                      ระบบจะเคลียร์เฉพาะค่าปรับหนังสือหาย/ชำรุดและค่าดำเนินการที่ค้างชำระของ<strong>ตัวเล่มที่เลือกนี้เท่านั้น</strong> (ไม่ลบรายการตัวเล่มอื่นหรือรายการที่ชำระเรียบร้อยแล้ว) และปรับสถานะตัวเล่มเป็น{' '}
                      <strong>
                        {lostCompensationOption === 'found_book'
                          ? 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ'
                          : 'ยังไม่พร้อมให้บริการ'}
                      </strong>{' '}
                      ให้อัตโนมัติ
                    </div>
                  )}
                </div>
              );
            })()}
          </form>

          {/* Account Ledger Table (Trans ID ascending so newest is at the bottom) */}
          {(() => {
            const ascRows = [...memberAccounts].sort((a, b) => Number(a.transid) - Number(b.transid));
            const chargeRows = ascRows.filter(
              a => String(a.transaction_type_cd || '').startsWith('+') || Number(a.amount) > 0
            );
            const paymentRows = ascRows.filter(
              a => !(String(a.transaction_type_cd || '').startsWith('+') || Number(a.amount) > 0)
            );
            const filteredAccounts =
              accountLedgerFilter === 'charges'
                ? chargeRows
                : accountLedgerFilter === 'payments'
                  ? paymentRows
                  : ascRows;
            const totalPaidAll = paymentRows
              .filter(a => isPaymentTransactionCodeOrDesc(String(a.transaction_type_cd || ''), resolveTxTypeDescription(String(a.transaction_type_cd || ''))))
              .reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
            const filteredSubtotal = filteredAccounts.reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);

            const runningBalanceMap = new Map<number, number>();
            let runningSum = 0;
            for (const row of ascRows) {
              runningSum = Number((runningSum + Number(row.amount || 0)).toFixed(2));
              runningBalanceMap.set(Number(row.transid), runningSum);
            }

            return (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="font-bold text-sm text-slate-900 dark:text-slate-100">
                    ประวัติบัญชีค่าปรับ ({filteredAccounts.length}
                    {accountLedgerFilter !== 'all' ? ` / ${memberAccounts.length}` : ''} รายการ)
                  </div>
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-xs">
                    {[
                      { id: 'all' as const, label: `ทั้งหมด (${memberAccounts.length})` },
                      { id: 'charges' as const, label: `ส่วนค่าปรับ (${chargeRows.length})` },
                      { id: 'payments' as const, label: `ส่วนชำระ (${paymentRows.length})` },
                    ].map(tab => {
                      const active = accountLedgerFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAccountLedgerFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-md font-bold transition cursor-pointer ${
                            active
                              ? 'bg-[#5346e0] text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {filteredAccounts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {memberAccounts.length === 0
                      ? 'ยังไม่มีประวัติรายการค่าปรับสำหรับสมาชิกนี้'
                      : 'ไม่มีรายการในหมวดหมู่ที่เลือก'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-3">Trans ID</th>
                          <th className="py-2.5 px-3">วันที่ / เวลา</th>
                          <th className="py-2.5 px-3">ประเภท</th>
                          <th className="py-2.5 px-3">รายละเอียด</th>
                          <th className="py-2.5 px-3 text-right">จำนวนเงิน (บาท)</th>
                          <th className="py-2.5 px-3 text-right">รวมค่าปรับทั้งหมด (บาท)</th>
                          <th className="py-2.5 px-3 text-right">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {filteredAccounts.map(acc => {
                          const runningTotal = runningBalanceMap.get(Number(acc.transid)) ?? 0;
                          const txCd = String(acc.transaction_type_cd || '').trim();
                          const rawTypeDesc = resolveTxTypeDescription(txCd);
                          const txLabel = resolveMemberAccountDisplayLabel({
                            code: txCd,
                            description: acc.description,
                            amount: acc.amount,
                            dbTypeDescription: rawTypeDesc
                          });
                          const isDebit = txCd.startsWith('+') || Number(acc.amount) > 0;
                          const isPayment = isPaymentTransactionCodeOrDesc(txCd, rawTypeDesc);
                          return (
                            <tr key={`${acc.mbrid}_${acc.transid}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                              <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400">#{acc.transid}</td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{formatThaiDateTime(acc.create_dt)}</td>
                              <td className="py-2.5 px-3 font-bold">
                                <span
                                  className={
                                    isDebit
                                      ? 'text-rose-700 dark:text-rose-300'
                                      : isPayment
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-indigo-700 dark:text-indigo-300'
                                  }
                                >
                                  {txLabel}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-800 dark:text-slate-100">{acc.description || '-'}</td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono font-bold ${
                                  Number(acc.amount) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {Number(acc.amount) > 0 ? `+${Number(acc.amount).toFixed(2)}` : Number(acc.amount).toFixed(2)}
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono font-bold ${
                                  runningTotal > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                ฿{runningTotal.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openSlipForAccountRow(acc)}
                                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-md cursor-pointer transition"
                                    title={isDebit ? 'ดู / พิมพ์สลิปใบแจ้งหนี้' : 'ดู / พิมพ์สลิปใบเสร็จ'}
                                    aria-label={isDebit ? 'พิมพ์สลิปใบแจ้งหนี้' : 'พิมพ์สลิปใบเสร็จ'}
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditAccountTx(acc)}
                                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                    title="แก้ไขรายการนี้"
                                    aria-label="แก้ไขรายการนี้"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingAccountTx(acc)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer transition"
                                    title="ลบรายการนี้"
                                    aria-label="ลบรายการนี้"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-200 dark:border-slate-700/80 font-bold tabular-nums">
                        {accountLedgerFilter !== 'all' ? (
                          <tr>
                            <td colSpan={4} className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">
                              {accountLedgerFilter === 'charges' ? 'รวมยอดส่วนค่าปรับที่แสดง:' : 'รวมยอดส่วนชำระที่แสดง:'}
                            </td>
                            <td colSpan={3} className="py-2.5 px-3 text-right font-mono text-sm text-indigo-700 dark:text-indigo-300">
                              ฿{filteredSubtotal.toFixed(2)}
                            </td>
                          </tr>
                        ) : (
                          <>
                            <tr className="border-b border-slate-200/70 dark:border-slate-700/70">
                              <td colSpan={4} className="py-2 px-3 text-right text-emerald-700 dark:text-emerald-300">
                                รวมหนี้ทั้งหมดที่เคยชำระ:
                              </td>
                              <td colSpan={3} className="py-2 px-3 text-right font-mono text-sm text-emerald-700 dark:text-emerald-300">
                                ฿{totalPaidAll.toFixed(2)}
                              </td>
                            </tr>
                            <tr className="bg-rose-100 dark:bg-rose-950/60 border-t border-rose-200 dark:border-rose-800/80">
                              <td colSpan={4} className="py-2.5 px-3 text-right text-rose-800 dark:text-rose-200">
                                รวมยอดค่าปรับค้างชำระสุทธิทั้งหมด:
                              </td>
                              <td colSpan={3} className="py-2.5 px-3 text-right font-mono text-sm text-rose-800 dark:text-rose-200">
                                ฿{fineBalance.toFixed(2)}
                              </td>
                            </tr>
                          </>
                        )}
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {/* MODAL: EDIT MEMBER ACCOUNT TRANSACTION */}
          {editingAccountTx && (
            <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    แก้ไขรายการค่าปรับ / รับชำระเงิน (#{editingAccountTx.transid})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingAccountTx(null)}
                    className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveEditAccountTx} className="p-5 space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">ประเภทรายการ:</label>
                      <select
                        value={editTxType}
                        onChange={e => setEditTxType(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                      >
                        {groupedTransactionTypes.map(group => (
                          <optgroup key={group.label} label={group.label}>
                            {group.items.map(t => (
                              <option key={t.code} value={t.code}>
                                {t.description}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">จำนวนเงิน (บาท) *:</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={editTxAmount}
                        onChange={e => setEditTxAmount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold"
                      />
                    </div>
                  </div>

                  {(() => {
                    const editMeta = transactionTypes.find(
                      t => t.code === editTxType || t.code.toLowerCase() === editTxType.toLowerCase()
                    );
                    return isPaymentTransactionCodeOrDesc(editTxType, editMeta?.description);
                  })() && (
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">ช่องทางการชำระ:</label>
                      <select
                        value={editTxPaymentMethod}
                        onChange={e => setEditTxPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold"
                      >
                        {(dbPaymentMethods.length > 0
                          ? dbPaymentMethods
                          : DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods
                        ).map(pm => (
                          <option key={pm.id || pm.code} value={pm.code}>
                            {pm.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">รายละเอียด / หมายเหตุ:</label>
                    <input
                      type="text"
                      value={editTxDesc}
                      onChange={e => {
                        const nextVal = e.target.value;
                        setEditTxDesc(nextVal);
                        const inferred = inferTxCodeForText(editTxType, nextVal);
                        if (inferred !== editTxType) {
                          setEditTxType(inferred);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                    <button
                      type="button"
                      onClick={() => setEditingAccountTx(null)}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingEditTx}
                      className="px-5 py-2 bg-[#5346e0] hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold cursor-pointer"
                    >
                      {isSavingEditTx ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* MODAL: CONFIRM DELETE MEMBER ACCOUNT TRANSACTION */}
          {deletingAccountTx && (
            <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-md w-full shadow-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 flex items-center justify-between">
                  <h4 className="text-sm font-bold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    ยืนยันการลบรายการค่าปรับ (#{deletingAccountTx.transid})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setDeletingAccountTx(null)}
                    className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-700 dark:text-rose-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-4 text-xs">
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {resolveTxTypeDescription(String(deletingAccountTx.transaction_type_cd || ''))}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">{deletingAccountTx.description || '-'}</div>
                    <div className="font-mono font-bold text-rose-700 dark:text-rose-300 pt-1">
                      จำนวนเงิน: ฿{Math.abs(Number(deletingAccountTx.amount || 0)).toFixed(2)}
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    เมื่อลบรายการนี้ ยอดค่าปรับค้างชำระสุทธิของสมาชิกจะถูกคำนวณใหม่ทันที (และหากเป็นรายการรับชำระเงิน ระบบจะลบรายการที่ซิงค์เข้ากระแสเงินสดให้ด้วย)
                  </p>
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                    <button
                      type="button"
                      onClick={() => setDeletingAccountTx(null)}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingAccountTx}
                      onClick={handleConfirmDeleteAccountTx}
                      className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg font-bold cursor-pointer"
                    >
                      {isDeletingAccountTx ? 'กำลังลบ...' : 'ยืนยันลบรายการ'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          VIEW 5B: รายการแจ้งหาย (Lost item) (mbr_lost_items)
         ==================================================================== */}
      {activeSubItemId === 'mbr_lost_items' && selectedMember && (() => {
        const totalLostCount = memberLostItems.length;
        const unpaidLostCount = memberLostItems.filter(
          i => i.status === 'ค้างชำระ' || i.status === 'ชำระบางส่วน'
        ).length;
        const paidLostCount = memberLostItems.filter(i => i.status === 'ชำระแล้ว').length;
        const waivedLostCount = memberLostItems.filter(
          i => i.status === 'ลดหย่อน (พบหนังสือ)' || i.status === 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
        ).length;
        const sumBookPrice = memberLostItems.reduce((s, i) => s + Number(i.bookPrice || 0), 0);
        const sumWithProc = memberLostItems.reduce((s, i) => s + Number(i.totalWithProcessingFee || 0), 0);

        const buildFallbackReceiptForLostItem = (item: MemberLostItemRecord): FinancialReceipt => {
          const ymdClean = (String(item.paidAt || item.reportedAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
          return {
            id: `rcp_lost_${item.id}`,
            receiptNo: item.voidedReceiptNo || `RCP-${ymdClean}`,
            noticeNo: item.noticeNo !== '-' ? item.noticeNo : undefined,
            payerName: opacMemberSummary.fullName,
            payerCode: opacMemberSummary.barcode_nmbr,
            payerClass: opacMemberSummary.degree || opacMemberSummary.class_name || '-',
            accountCategory: 'ค่าปรับหนังสือหาย/ชำรุด และค่าดำเนินการห้องสมุด',
            items: [
              {
                description: `ค่าชดใช้หนังสือหาย: ${item.title}${item.barcode && item.barcode !== '-' ? ` (บาร์โค้ด ${item.barcode})` : ''}`,
                amount: Number(item.bookPrice || 0),
                quantity: 1,
                unitPrice: Number(item.bookPrice || 0),
                unitLabel: 'เล่ม',
              },
              ...(Number(item.processingFee || 0) > 0
                ? [
                    {
                      description: 'ค่าดำเนินการแจ้งหนังสือหาย',
                      amount: Number(item.processingFee || 0),
                      quantity: 1,
                      unitPrice: Number(item.processingFee || 0),
                      unitLabel: 'ครั้ง',
                    },
                  ]
                : []),
            ],
            totalAmount: Number(item.totalWithProcessingFee || 0),
            paymentMethod: 'cash',
            paymentMethodLabel: item.paymentMethod && item.paymentMethod !== '-' ? item.paymentMethod : 'เงินสด',
            format: 'paper',
            issuedAt: item.paidAt || item.reportedAt || new Date().toISOString(),
            issuedBy: item.operatorName && item.operatorName !== '-' ? item.operatorName : currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด',
            status: item.voidedReceiptNo ? 'voided' : 'issued',
          };
        };

        const handlePrintLostItemsReport = () => {
          const docSettings = getLibraryDocumentSettings();
          const memberLabel = `${opacMemberSummary.fullName} (รหัส ${opacMemberSummary.barcode_nmbr})`;
          const rows = memberLostItems.map(item => [
            item.barcode || '-',
            item.title || '-',
            item.noticeNo || '-',
            Number(item.bookPrice || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            Number(item.totalWithProcessingFee || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            item.status,
            formatThaiDateTime(item.reportedAt),
            item.paidAt ? formatThaiDateTime(item.paidAt) : '-',
            item.paymentMethod || '-',
            item.operatorName || '-',
          ]);
          if (rows.length > 0) {
            rows.push([
              'รวมทั้งหมด',
              `${totalLostCount} รายการ`,
              '-',
              sumBookPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
              sumWithProc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
              `ชำระแล้ว ${paidLostCount} · ลดหย่อน ${waivedLostCount}`,
              '-',
              '-',
              '-',
              '-',
            ]);
          }
          printReportTableA4({
            reportId: `member_lost_items_${selectedMember.mbrid}`,
            title: 'รายงานรายการแจ้งหาย (Lost item)',
            group: 'บริการยืม-คืนและทะเบียนสมาชิก',
            branchName: libraryName || docSettings.libraryNameTh || 'ห้องสมุดกลาง',
            filterSummary: [
              `สมาชิก: ${memberLabel}`,
              opacMemberSummary.degree || opacMemberSummary.class_name
                ? `สังกัด/ระดับชั้น: ${opacMemberSummary.degree || opacMemberSummary.class_name}`
                : 'สังกัด: -',
              `รวมรายการแจ้งหาย: ${totalLostCount} รายการ`,
            ],
            columns: [
              { label: 'บาร์โค้ด', align: 'left' },
              { label: 'ชื่อตัวเล่ม', align: 'left' },
              { label: 'เลขใบแจ้งหนี้', align: 'left' },
              { label: 'ราคาเล่ม (฿)', align: 'right' },
              { label: 'รวมค่าดำเนินการ (฿)', align: 'right' },
              { label: 'สถานะ', align: 'center' },
              { label: 'วันที่แจ้งหาย', align: 'left' },
              { label: 'วันที่ชำระ', align: 'left' },
              { label: 'ช่องทางการชำระ', align: 'left' },
              { label: 'ผู้ให้บริการ', align: 'left' },
            ],
            rows,
          });
        };

        return (
          <div className="space-y-5">
            {/* KPI Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">รายการแจ้งหายทั้งหมด</div>
                <div className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-1">{totalLostCount} รายการ</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 rounded-xl p-4">
                <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">ค้างชำระ / ชำระบางส่วน</div>
                <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">{unpaidLostCount} รายการ</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4">
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">ชำระแล้ว</div>
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{paidLostCount} รายการ</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800/70 rounded-xl p-4">
                <div className="text-xs font-semibold text-sky-700 dark:text-sky-300">ลดหย่อน (พบหนังสือ / ซื้อทดแทน)</div>
                <div className="text-2xl font-black text-sky-600 dark:text-sky-400 mt-1">{waivedLostCount} รายการ</div>
              </div>
            </div>

            {/* Table Card */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                    รายการแจ้งหาย (Lost item) — {totalLostCount} รายการ
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadMemberDetail(selectedMember.mbrid)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>รีเฟรช</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintLostItemsReport}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5346e0] hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shadow-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>พิมพ์รายงาน</span>
                  </button>
                </div>
              </div>

              {memberLostItems.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  สมาชิกท่านนี้ไม่มีประวัติรายการแจ้งหนังสือหาย (Lost item)
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 whitespace-nowrap">บาร์โค้ด</th>
                        <th className="py-2.5 px-3">ชื่อตัวเล่ม</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">เลขใบแจ้งหนี้</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">ราคาเล่ม</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">จำนวนเงินรวมค่าดำเนินการ</th>
                        <th className="py-2.5 px-3 text-center whitespace-nowrap">สถานะ</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">วันที่แจ้งหาย</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">วันที่ชำระ</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">ช่องทางการชำระ</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">ผู้ให้บริการ</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {memberLostItems.map(item => {
                        const statusStyle =
                          item.status === 'ชำระแล้ว'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                            : item.status === 'ลดหย่อน (พบหนังสือ)'
                              ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/70'
                              : item.status === 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70'
                                : item.status === 'ชำระบางส่วน'
                                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                  : item.status === 'ลบค่าปรับแล้ว'
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70';

                        const canPrintReceipt = Boolean(item.linkedReceipt) || item.status === 'ชำระแล้ว';
                        const effectiveReceipt: FinancialReceipt | null = canPrintReceipt
                          ? item.linkedReceipt || buildFallbackReceiptForLostItem(item)
                          : null;

                        return (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                            <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {item.barcode || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100 min-w-[180px]">
                              <div>{item.title}</div>
                              {item.voidedReceiptNo && (
                                <div className="text-[10.5px] font-normal text-amber-700 dark:text-amber-300 mt-0.5">
                                  ใบเสร็จเดิมถูกยกเลิก: {item.voidedReceiptNo}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {item.noticeNo || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              ฿{Number(item.bookPrice || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              ฿{Number(item.totalWithProcessingFee || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusStyle}`}>
                                {item.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {formatThaiDateTime(item.reportedAt)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {item.paidAt ? formatThaiDateTime(item.paidAt) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {item.paymentMethod || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {item.operatorName || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={!effectiveReceipt}
                                  onClick={() => {
                                    if (!effectiveReceipt) return;
                                    printOpacFineReceiptSlip(
                                      toOpacReceiptSnapshot(effectiveReceipt, item.linkedNotice)
                                    );
                                  }}
                                  title={
                                    effectiveReceipt
                                      ? 'พิมพ์สลิปใบเสร็จ (รูปแบบสลิปหน้าบ้าน)'
                                      : 'ยังไม่มีใบเสร็จ (รอชำระครบยอด)'
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Printer className="w-3 h-3" />
                                  <span>พิมพ์สลิปใบเสร็จ</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={!effectiveReceipt}
                                  onClick={() => {
                                    if (!effectiveReceipt) return;
                                    printOfficialReceiptA4(effectiveReceipt, item.linkedNotice || undefined);
                                  }}
                                  title={
                                    effectiveReceipt
                                      ? 'พิมพ์ใบเสร็จรับเงินต้นฉบับ (ขนาด A4)'
                                      : 'ยังไม่มีใบเสร็จ (รอชำระครบยอด)'
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>ใบเสร็จรับเงินต้นฉบับ</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-200 dark:border-slate-700/80 font-bold tabular-nums">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">
                          รวมทั้งหมด ({totalLostCount} รายการ):
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-900 dark:text-white">
                          ฿{sumBookPrice.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-indigo-700 dark:text-indigo-300">
                          ฿{sumWithProc.toFixed(2)}
                        </td>
                        <td colSpan={6} />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* OPAC SLIP PREVIEW MODALS (Receipt Slip & Invoice Slip) */}
      <OpacMemberFineReceiptModal
        receipt={slipPreviewReceipt}
        resolvedAccent="#5346e0"
        isEn={false}
        showPrintButton={true}
        onClose={() => setSlipPreviewReceipt(null)}
      />
      <OpacMemberFineInvoicePage
        fine={slipPreviewInvoice}
        member={opacMemberSummary}
        resolvedAccent="#5346e0"
        isEn={false}
        showPrintButton={true}
        onClose={() => setSlipPreviewInvoice(null)}
      />

      {/* ====================================================================
          VIEW 6: ประวัติการยืม-คืน และประวัติการจอง (mbr_history)
         ==================================================================== */}
      {activeSubItemId === 'mbr_history' && selectedMember && (() => {
        const loanHistoryRows = memberHistory.filter(
          h => String(h.status_cd || '').trim().toLowerCase() !== 'hld'
        );

        const holdHistRows = memberHistory.filter(
          h => String(h.status_cd || '').trim().toLowerCase() === 'hld'
        );

        const activeHoldRows = memberReservations.map(r => {
          const matchedBook =
            books.find(b => String(b.id) === String(r.book_id)) ||
            findBookByCodeInput(r.barcode);
          return {
            key: `active_${r.id}`,
            date: r.reserved_at,
            isActive: true,
            holdStatusLabel: 'กำลังจองอยู่',
            holdStatusClass: 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/70',
            barcode: r.barcode,
            title: r.title,
            author: r.book_author || matchedBook?.author || '',
            resourceType: r.resource_type,
            storageLocation: r.storage_location || matchedBook?.storage_location || matchedBook?.category || '-',
            bookStatus: resolveBiblioStatusDescription(r.book_status || matchedBook?.status, biblioStatuses),
            expiresAt: r.expires_at,
            operatorName: r.operator_name || '-',
            copyid: r.copyid,
            bookId: r.book_id
          };
        });

        const pastHoldRows = holdHistRows
          .filter(h => {
            const hTime = new Date(h.status_begin_dt).getTime();
            return !memberReservations.some(r => {
              const sameCopy =
                (r.copyid && Number(r.copyid) === Number(h.copyid)) ||
                (r.book_id && h.book_id && r.book_id === h.book_id) ||
                (r.barcode && h.book_barcode && r.barcode === h.book_barcode);
              if (!sameCopy) return false;
              const rTime = new Date(r.reserved_at).getTime();
              if (Number.isNaN(hTime) || Number.isNaN(rTime)) return true;
              return Math.abs(rTime - hTime) <= 120000;
            });
          })
          .map((h, idx) => {
            const matchedBook =
              books.find(b => String(b.id) === String(h.book_id)) ||
              findBookByCodeInput(h.book_barcode || '');
            const hTime = new Date(h.status_begin_dt).getTime();
            const wasPickedUp = memberHistory.some(other => {
              const cd = String(other.status_cd || '').trim().toLowerCase();
              if (cd !== 'out' || Number(other.copyid) !== Number(h.copyid)) return false;
              const oTime = new Date(other.status_begin_dt).getTime();
              return !Number.isNaN(hTime) && !Number.isNaN(oTime) && oTime >= hTime;
            });
            return {
              key: `hist_${h.bibid}_${h.copyid}_${h.status_begin_dt}_${idx}`,
              date: h.status_begin_dt,
              isActive: false,
              holdStatusLabel: wasPickedUp ? 'รับหนังสือแล้ว (ยืมออก)' : 'ยกเลิก / สิ้นสุดการจอง',
              holdStatusClass: wasPickedUp
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80',
              barcode: h.book_barcode || String(h.copyid),
              title: h.book_title || `รายการทรัพยากร #${h.copyid}`,
              author: h.book_author || '',
              resourceType: h.resource_type || '-',
              storageLocation: h.storage_location || matchedBook?.storage_location || matchedBook?.category || '-',
              bookStatus: matchedBook ? resolveBiblioStatusDescription(matchedBook.status, biblioStatuses) : '-',
              expiresAt: h.due_back_dt || '',
              operatorName: h.operator_name || '-',
              copyid: h.copyid,
              bookId: h.book_id
            };
          });

        const reservationHistoryRows = [...activeHoldRows, ...pastHoldRows].sort((a, b) => {
          const ta = new Date(a.date || '').getTime() || 0;
          const tb = new Date(b.date || '').getTime() || 0;
          return tb - ta;
        });

        return (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {historySubTab === 'loans'
                    ? `ประวัติการยืม-คืนทรัพยากรสารสนเทศ (${loanHistoryRows.length} รายการ)`
                    : historySubTab === 'ebooks'
                    ? `ประวัติการยืม-คืน E-book (${memberEbookLoans.length} รายการ)`
                    : `ประวัติการจองทรัพยากรสารสนเทศ (${reservationHistoryRows.length} รายการ)`}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {historySubTab === 'loans'
                    ? 'ดึงข้อมูลรายการยืม ยืมต่อ และส่งคืนจากตาราง biblio_status_hist ในฐานข้อมูล'
                    : historySubTab === 'ebooks'
                    ? 'ประวัติการยืม ยืมต่อ และคืน E-book (รวมการคืนอัตโนมัติเมื่อครบกำหนด — ไม่มีค่าปรับ · สูงสุด 10 คน/ไฟล์)'
                    : 'ดึงข้อมูลรายการจองปัจจุบันจากตาราง biblio_hold และประวัติการจองจากฐานข้อมูล'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadMemberDetail(selectedMember.mbrid)}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>รีเฟรช</span>
              </button>
            </div>

            {/* Sub-tabs separating Borrow-Return History, E-book History, and Reservation History */}
            <div className="px-5 pt-2.5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setHistorySubTab('loans')}
                className={`px-4 py-2 text-xs font-bold rounded-t-lg border border-b-0 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                  historySubTab === 'loans'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 border-slate-200 dark:border-slate-700/80 -mb-px pb-2.5 shadow-2xs'
                    : 'bg-transparent text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/80'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>ประวัติการยืม-คืน</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    historySubTab === 'loans' ? 'bg-indigo-100 dark:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {loanHistoryRows.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setHistorySubTab('ebooks')}
                className={`px-4 py-2 text-xs font-bold rounded-t-lg border border-b-0 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                  historySubTab === 'ebooks'
                    ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 border-slate-200 dark:border-slate-700/80 -mb-px pb-2.5 shadow-2xs'
                    : 'bg-transparent text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/80'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>E-book</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    historySubTab === 'ebooks' ? 'bg-teal-100 dark:bg-teal-900/45 text-teal-700 dark:text-teal-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {memberEbookLoans.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setHistorySubTab('reservations')}
                className={`px-4 py-2 text-xs font-bold rounded-t-lg border border-b-0 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                  historySubTab === 'reservations'
                    ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 border-slate-200 dark:border-slate-700/80 -mb-px pb-2.5 shadow-2xs'
                    : 'bg-transparent text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-slate-800/80'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>ประวัติการจอง</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    historySubTab === 'reservations' ? 'bg-purple-100 dark:bg-purple-900/45 text-purple-700 dark:text-purple-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {reservationHistoryRows.length}
                </span>
              </button>
            </div>

            {historySubTab === 'loans' ? (
              loanHistoryRows.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <History className="w-10 h-10 text-slate-300 mx-auto" />
                  <div className="font-bold text-slate-700 dark:text-slate-200">ยังไม่มีประวัติการยืม-คืนในฐานข้อมูล</div>
                  <p>เมื่อมีการยืมหนังสือ ยืมต่อ หรือคืนหนังสือสำหรับสมาชิกนี้ ระบบจะบันทึกประวัติลงตาราง biblio_status_hist อัตโนมัติ</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3">วัน/เวลาที่ทำรายการ</th>
                        <th className="py-2.5 px-3">สถานะ</th>
                        <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                        <th className="py-2.5 px-3">ชื่อทรัพยากรสารสนเทศ</th>
                        <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                        <th className="py-2.5 px-3">กำหนดส่งคืน</th>
                        <th className="py-2.5 px-3 text-center">ครั้งที่ยืมต่อ</th>
                        <th className="py-2.5 px-3 text-center">ยืนยันการยืม</th>
                        <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {loanHistoryRows.map((h, i) => {
                        const code = String(h.status_cd || '').trim().toLowerCase();
                        const statusLabel =
                          h.status_description ||
                          (code === 'rnw'
                            ? 'ยืมต่อ'
                            : resolveBiblioStatusDescription(code, biblioStatuses));
                        const isCheckedOutOrRenew = code === 'out' || code === 'rnw';
                        const histConfirm = findLoanConfirmation(loanConfirmations, {
                          mbrid: selectedMember.mbrid,
                          memberBarcode: selectedMember.barcode_nmbr,
                          memberName: getMemberFullName(selectedMember),
                          bookId: h.bibid || h.copyid,
                          bookBarcode: h.book_barcode || String(h.copyid || ''),
                          checkoutDate: h.status_begin_dt
                        });
                        return (
                          <tr key={`${h.bibid}_${h.copyid}_${h.status_begin_dt}_${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">{formatThaiDateTime(h.status_begin_dt)}</td>
                            <td className="py-2.5 px-3 font-bold">
                              <span
                                className={
                                  code === 'in'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : code === 'crt'
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : code === 'out' || code === 'rnw'
                                    ? 'text-indigo-700 dark:text-indigo-300'
                                    : code === 'lst' || code === 'mnd'
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {statusLabel} ({h.status_cd})
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-800 dark:text-slate-100">{h.book_barcode || h.copyid}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-slate-100">{h.book_title}</div>
                              {h.book_author && <div className="text-[11px] text-slate-500 dark:text-slate-400">{h.book_author}</div>}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{h.storage_location || '-'}</td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {isCheckedOutOrRenew && h.due_back_dt ? formatThaiDate(h.due_back_dt) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono">{h.renewal_count || 0}</td>
                            <td className="py-2.5 px-3 text-center">
                              {histConfirm ? (
                                <span
                                  title={`ผู้ยืมกดยืนยันด้วยตนเองเมื่อ ${formatThaiConfirmDateTime(histConfirm.confirmedAt)}`}
                                  className="inline-flex items-center justify-center text-emerald-600 dark:text-emerald-400"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </span>
                              ) : (
                                <span className="text-slate-300 dark:text-slate-600">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{h.operator_name || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : historySubTab === 'ebooks' ? (
              memberEbookLoans.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <BookOpen className="w-10 h-10 text-teal-300 mx-auto" />
                  <div className="font-bold text-slate-700 dark:text-slate-200">ยังไม่มีประวัติการยืม-คืน E-book ในฐานข้อมูล</div>
                  <p>เมื่อสมาชิกยืมอ่าน E-book ด้วยตนเองผ่าน OPAC หรือเจ้าหน้าที่ทำรายการยืม-คืน E-book ระบบจะจัดเก็บประวัติไว้ในแท็บนี้โดยอัตโนมัติ</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-teal-50/70 dark:bg-teal-950/35 border-b border-teal-200 dark:border-teal-800/70 text-slate-700 dark:text-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">วัน/เวลาที่ยืม</th>
                        <th className="py-2.5 px-3">สถานะ</th>
                        <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                        <th className="py-2.5 px-3">ชื่อเรื่อง / ไฟล์ E-book</th>
                        <th className="py-2.5 px-3">กำหนดส่งคืน</th>
                        <th className="py-2.5 px-3">วันที่คืน / คืนอัตโนมัติ</th>
                        <th className="py-2.5 px-3 text-center">ครั้งที่เปิดอ่าน</th>
                        <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {memberEbookLoans.map((ebLoan: any) => {
                        const matchedBook = (books || []).find((b: any) => String(b.id) === String(ebLoan.book_id));
                        const acc = matchedBook?.accession_no || matchedBook?.barcode || ebLoan.book_id;
                        const title = matchedBook?.title || ebLoan.ebook?.file_name || `E-Book (${ebLoan.book_id})`;
                        const statusBadge =
                          ebLoan.status === 'active'
                            ? { label: 'กำลังยืมอ่าน', cls: 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800' }
                            : ebLoan.status === 'expired'
                            ? { label: 'คืนอัตโนมัติ (ครบกำหนด)', cls: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800' }
                            : { label: 'คืนแล้ว', cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' };

                        return (
                          <tr key={ebLoan.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {formatThaiDateTime(ebLoan.borrowed_at)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{acc}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-slate-100">{title}</div>
                              {ebLoan.ebook?.file_name && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ไฟล์: {ebLoan.ebook.file_name}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {formatThaiDate(ebLoan.due_date)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {ebLoan.returned_at ? formatThaiDateTime(ebLoan.returned_at) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono">{ebLoan.read_count || 0}</td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                              {ebLoan.operator_name || 'ยืมผ่าน OPAC (ตนเอง)'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : reservationHistoryRows.length === 0 ? (
              <div className="p-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <Bookmark className="w-10 h-10 text-slate-300 mx-auto" />
                <div className="font-bold text-slate-700 dark:text-slate-200">ยังไม่มีประวัติการจองทรัพยากรสารสนเทศ</div>
                <p>เมื่อมีการจองทรัพยากรสารสนเทศสำหรับสมาชิกนี้ ระบบจะจัดเก็บข้อมูลการจองลงตาราง biblio_hold และแสดงในแท็บนี้</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3">วัน/เวลาที่จอง</th>
                      <th className="py-2.5 px-3">สถานะการจอง</th>
                      <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                      <th className="py-2.5 px-3">ชื่อทรัพยากรสารสนเทศ</th>
                      <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                      <th className="py-2.5 px-3">สถานะหนังสือปัจจุบัน</th>
                      <th className="py-2.5 px-3">กำหนดรับหนังสือ</th>
                      <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {reservationHistoryRows.map(item => (
                      <tr key={item.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">{formatThaiDateTime(item.date)}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${item.holdStatusClass}`}>
                            {item.holdStatusLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-amber-800 dark:text-amber-300">{item.barcode}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{item.title}</div>
                          {(item.author || item.resourceType) && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {[item.author, item.resourceType].filter(v => v && v !== '-').join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{item.storageLocation || '-'}</td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">{item.bookStatus || '-'}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {item.expiresAt ? formatThaiDate(item.expiresAt) : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{item.operatorName || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* ====================================================================
          VIEW 6B: ห้องแชทส่วนตัวเฉพาะสมาชิกรายนี้ (mbr_private_chat)
         ==================================================================== */}
      {activeSubItemId === 'mbr_private_chat' && selectedMember && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
          {adminAuthToken ? (
            <PrivateChatWorkspace
              key={`member-private-chat-${selectedMember.mbrid}`}
              mode="admin"
              authToken={adminAuthToken}
              currentUserName={adminDisplayName || currentOperatorUsername || 'เจ้าหน้าที่ห้องสมุด'}
              currentUserSubtitle={adminSubtitle || 'เจ้าหน้าที่ห้องสมุด'}
              currentUserAvatar={adminAvatarUrl}
              libraryName={libraryName}
              uiLang={uiLang}
              embedded
              lockedMember={{
                mbrid: selectedMember.mbrid,
                fullName: getMemberFullName(selectedMember),
                barcode: selectedMember.barcode_nmbr,
                avatar: isRenderableImageUrl(selectedMember.image_url) ? selectedMember.image_url : undefined,
              }}
            />
          ) : (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              กรุณาเข้าสู่ระบบเจ้าหน้าที่เพื่อใช้งานห้องแชทส่วนตัวกับสมาชิก
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          VIEW 7: เพิ่มสมาชิกใหม่ (mbr_add)
         ==================================================================== */}
      {activeSubItemId === 'mbr_add' && (
        <form onSubmit={e => handleCreateMember(e, true)} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
          <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-5 py-3 border-b border-[#d5e8e1] dark:border-emerald-900/50">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-emerald-700 dark:text-emerald-300" />
              <span>เพิ่มสมาชิกใหม่ (Add New Member)</span>
            </h2>
          </div>

          <div className="p-6 space-y-5 text-xs">
            <div className="flex flex-wrap items-center gap-5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <MemberAvatar member={addForm} sizeClass="w-24 h-28" textClass="text-2xl" />
              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">รูปภาพสมาชิก (ถ้ามี):</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handlePhotoUpload(e, url => setAddForm(prev => ({ ...prev, image_url: url })))}
                  className="text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:text-indigo-700 file:font-bold cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">* รหัสสมาชิก / บาร์โค้ด:</label>
                <input
                  type="text"
                  required
                  value={addForm.barcode_nmbr}
                  onChange={e => {
                    const val = e.target.value;
                    setAddForm(prev => ({
                      ...prev,
                      barcode_nmbr: val,
                      ...(addPasswordManual ? {} : { password: val.trim() })
                    }));
                  }}
                  placeholder="เช่น 680101"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">คำนำหน้า:</label>
                <select
                  value={addForm.pre_name}
                  onChange={e => setAddForm(prev => ({ ...prev, pre_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  {['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง', 'อ.', 'ดร.', 'ไม่ระบุ'].map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">* ชื่อจริง:</label>
                <input
                  type="text"
                  required
                  value={addForm.first_name}
                  onChange={e => {
                    const val = e.target.value;
                    setAddForm(prev => ({
                      ...prev,
                      first_name: val,
                      ...(addUsernameManual ? {} : { username: val.trim() })
                    }));
                  }}
                  placeholder="ชื่อจริง"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">นามสกุล:</label>
                <input
                  type="text"
                  value={addForm.last_name}
                  onChange={e => setAddForm(prev => ({ ...prev, last_name: e.target.value }))}
                  placeholder="นามสกุล"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ชื่อเล่น:</label>
                <input
                  type="text"
                  value={addForm.nickname}
                  onChange={e => setAddForm(prev => ({ ...prev, nickname: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">เพศ:</label>
                <select
                  value={addForm.sex}
                  onChange={e => setAddForm(prev => ({ ...prev, sex: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="ชาย">ชาย</option>
                  <option value="หญิง">หญิง</option>
                  <option value="">ไม่ระบุ</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">อายุ:</label>
                <input
                  type="text"
                  value={addForm.age}
                  onChange={e => setAddForm(prev => ({ ...prev, age: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ประเภทสมาชิก (class):</label>
                <select
                  value={addForm.class}
                  onChange={e => {
                    const selectedClass = e.target.value;
                    const matched = systemClassItems.find(c => c.description === selectedClass);
                    const exp = matched?.durationDays ? addDaysYmd(matched.durationDays) : addForm.expdate;
                    setAddForm(prev => ({
                      ...prev,
                      classification: matched?.code || prev.classification,
                      class: selectedClass,
                      workplace: selectedClass,
                      expdate: exp
                    }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกประเภทสมาชิก --</option>
                  {systemClassOptions.map(cls => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ระดับชั้น / ตำแหน่ง (degree):</label>
                <select
                  value={addForm.degree}
                  onChange={e => {
                    const selectedDeg = e.target.value;
                    const degCfg = systemDegreeItems.find(d => d.description === selectedDeg);
                    const mappedClass =
                      degCfg?.mappedMemberType && systemClassOptions.includes(degCfg.mappedMemberType)
                        ? degCfg.mappedMemberType
                        : '';
                    const matchedCls = mappedClass ? systemClassItems.find(c => c.description === mappedClass) : null;
                    setAddForm(prev => ({
                      ...prev,
                      degree: selectedDeg,
                      ...(mappedClass ? { class: mappedClass, workplace: mappedClass, ...(matchedCls?.code ? { classification: matchedCls.code } : {}) } : {}),
                      ...(matchedCls?.durationDays ? { expdate: addDaysYmd(matchedCls.durationDays) } : {})
                    }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="">-- เลือกระดับชั้น / ตำแหน่ง --</option>
                  {systemDegreeOptions.map(deg => (
                    <option key={deg} value={deg}>{deg}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">วันหมดอายุบัตร:</label>
                <input
                  type="date"
                  value={addForm.expdate}
                  onChange={e => setAddForm(prev => ({ ...prev, expdate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">เบอร์โทรศัพท์:</label>
                <input
                  type="text"
                  value={addForm.home_phone}
                  onChange={e => setAddForm(prev => ({ ...prev, home_phone: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">อีเมล:</label>
                <input
                  type="email"
                  value={addForm.email}
                  onChange={e => setAddForm(prev => ({ ...prev, email: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ชื่อผู้ใช้งาน (Username) OPAC:</label>
                <input
                  type="text"
                  value={addForm.username}
                  onChange={e => {
                    const val = e.target.value;
                    setAddUsernameManual(val.trim().length > 0);
                    setAddForm(prev => ({ ...prev, username: val }));
                  }}
                  placeholder="อัตโนมัติจากชื่อจริง"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">รหัสผ่าน (Password) OPAC:</label>
                <div className="relative">
                  <input
                    type={showAddPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={addForm.password}
                    onChange={e => {
                      const val = e.target.value;
                      setAddPasswordManual(val.trim().length > 0);
                      setAddForm(prev => ({ ...prev, password: val }));
                    }}
                    placeholder="อัตโนมัติจากรหัสสมาชิก"
                    className="w-full pl-3 pr-9 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAddPassword(prev => !prev)}
                    title={showAddPassword ? 'ซ่อนรหัสผ่าน' : 'เปิดดูรหัสผ่าน'}
                    aria-label={showAddPassword ? 'ซ่อนรหัสผ่าน' : 'เปิดดูรหัสผ่าน'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                  >
                    {showAddPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  LINE User ID (ไม่บังคับ — ผูกอัตโนมัติผ่าน LINE OA ได้ภายหลัง):
                </label>
                <input
                  type="text"
                  value={addForm.line_user_id}
                  onChange={e => setAddForm(prev => ({ ...prev, line_user_id: e.target.value.trim() }))}
                  placeholder="เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (ปล่อยว่างได้)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-1">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  LINE User ID (ไม่บังคับ — ผูกอัตโนมัติผ่าน LINE OA ได้ภายหลัง):
                </label>
                <input
                  type="text"
                  value={addForm.line_user_id}
                  onChange={e => setAddForm(prev => ({ ...prev, line_user_id: e.target.value.trim() }))}
                  placeholder="เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx (ปล่อยว่างได้)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">Note:</label>
                <input
                  type="text"
                  value={addForm.nfc}
                  onChange={e => setAddForm(prev => ({ ...prev, nfc: e.target.value }))}
                  placeholder="บันทึกหมายเหตุเพิ่มเติม (จัดเก็บในฟิลด์ nfc)"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block mb-1">ที่อยู่:</label>
                <input
                  type="text"
                  value={addForm.address}
                  onChange={e => setAddForm(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={isCreatingMember}
                onClick={e => handleCreateMember(e as any, false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold rounded-lg cursor-pointer"
              >
                บันทึกและเพิ่มคนถัดไป
              </button>
              <button
                type="submit"
                disabled={isCreatingMember}
                className="px-6 py-2 bg-[#5346e0] hover:bg-indigo-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isCreatingMember ? 'กำลังบันทึก...' : 'บันทึกและเปิดข้อมูลสมาชิก'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ====================================================================
          VIEW 8: คืนทรัพยากรสารสนเทศ (circ_return)
         ==================================================================== */}
      {activeSubItemId === 'circ_return' && (
        <ReturnBookScanView
          headingTitle="คืนทรัพยากรสารสนเทศ (Check In / Return)"
          books={books}
          biblioStatuses={biblioStatuses}
          branchesList={branchesList}
          gradesSuggestionsList={systemDegreeOptions}
          currentOperatorUsername={currentOperatorUsername}
          onReturnBook={onReturnBook}
          onShelveReturnBooks={onShelveReturnBooks}
          onQuickCheckoutBook={onQuickCheckoutBook}
          onViewBookDetail={onOpenBookDetail}
          onNotice={showNotice}
          onRefreshData={async () => {
            await Promise.all([fetchMembersAndMeta(), fetchReturnCartLogs()]);
            onBookDataChanged?.();
          }}
        />
      )}

      {/* ====================================================================
          VIEW 9: พิมพ์บัตรสมาชิก (mbr_print_card)
         ==================================================================== */}
      {activeSubItemId === 'mbr_print_card' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">พิมพ์บัตรสมาชิกห้องสมุด</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                เลือกสมาชิกที่ต้องการพิมพ์บัตรประจำตัวพร้อมบาร์โค้ด หรือพิมพ์ตัวอย่าง 12 รายการแรกได้ทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-5 py-2 bg-[#5346e0] hover:bg-indigo-700 text-white font-bold text-xs rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>สั่งพิมพ์บัตร ({membersToPrint.length} ใบ)</span>
            </button>
          </div>

          {/* Selection Filter Table (hidden during print) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={cardSearch}
                onChange={e => setCardSearch(e.target.value)}
                placeholder="ค้นหาชื่อหรือรหัสสมาชิก..."
                className="w-64 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg"
              />
              <select
                value={cardClassFilter}
                onChange={e => setCardClassFilter(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">ทุกประเภทสมาชิก</option>
                {allClassOptions.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setSelectedCardIds(new Set(cardFilteredMembers.slice(0, 24).map(m => m.mbrid)))}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg font-semibold cursor-pointer"
              >
                เลือก 24 คนแรก
              </button>
              {selectedCardIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCardIds(new Set())}
                  className="px-3 py-1.5 text-rose-700 dark:text-rose-300 hover:underline font-bold cursor-pointer"
                >
                  ล้างที่เลือก ({selectedCardIds.size})
                </button>
              )}
            </div>

            <div className="max-h-44 overflow-y-auto border border-slate-200 dark:border-slate-700/80 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
              {cardFilteredMembers.slice(0, 60).map(m => (
                <label key={m.mbrid} className="flex items-center gap-3 px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedCardIds.has(m.mbrid)}
                    onChange={e => {
                      setSelectedCardIds(prev => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(m.mbrid);
                        else next.delete(m.mbrid);
                        return next;
                      });
                    }}
                  />
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 w-20">{m.barcode_nmbr}</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 flex-1">{getMemberFullName(m)}</span>
                  <span className="text-slate-500 dark:text-slate-400">{m.degree || getMemberDisplayClass(m)}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Printable Member Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 print:grid-cols-2">
            {membersToPrint.map(m => (
              <div
                key={m.mbrid}
                className="bg-white dark:bg-slate-900 border-2 border-slate-800 rounded-xl overflow-hidden break-inside-avoid"
              >
                <div className="bg-slate-900 dark:bg-slate-700 text-white px-4 py-2 flex items-center justify-between">
                  <span className="font-bold text-xs tracking-wide">{libraryName}</span>
                  <span className="text-[10px] text-amber-300 font-semibold">บัตรสมาชิกห้องสมุด</span>
                </div>
                <div className="p-3.5 flex items-center gap-3.5">
                  <MemberAvatar member={m} sizeClass="w-16 h-20" textClass="text-lg" />
                  <div className="flex-1 min-w-0 text-xs space-y-0.5">
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">{getMemberFullName(m)}</div>
                    <div className="text-slate-600 dark:text-slate-300 truncate">ประเภท: {getMemberDisplayClass(m) || '-'}</div>
                    <div className="text-slate-600 dark:text-slate-300 truncate">ระดับชั้น/ห้อง: {m.degree || m.academy || '-'}</div>
                    <div className="text-slate-500 dark:text-slate-400 text-[11px] tabular-nums">
                      หมดอายุ: {formatThaiDate(m.expdate)}
                    </div>
                  </div>
                </div>
                <div className="px-3.5 pb-2.5 pt-1 border-t border-slate-100 dark:border-slate-800 flex justify-center bg-slate-50 dark:bg-slate-800/60">
                  <MiniBarcodeSvg code={m.barcode_nmbr || String(m.mbrid)} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 10: นำเข้าข้อมูลสมาชิก (mbr_import)
         ==================================================================== */}
      {activeSubItemId === 'mbr_import' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">นำเข้าข้อมูลสมาชิก (Excel / CSV)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                อัปโหลดรายชื่อนักเรียน ครู หรือบุคลากรจากไฟล์ Excel / CSV เพื่อนำเข้าสู่ตาราง member ใน Supabase
              </p>
            </div>
            <button
              type="button"
              disabled={isDownloadingTemplate}
              onClick={handleDownloadMemberTemplate}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{isDownloadingTemplate ? 'กำลังสร้างไฟล์ต้นแบบ...' : 'ดาวน์โหลดไฟล์ต้นแบบ Excel'}</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-lg font-bold cursor-pointer inline-flex items-center gap-2">
                <Upload className="w-4 h-4" />
                <span>เลือกไฟล์ Excel / CSV</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleMemberFileUpload}
                  className="hidden"
                />
              </label>

              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <label htmlFor="mbr-import-expdate" className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  วันหมดอายุบัตร:
                </label>
                <input
                  id="mbr-import-expdate"
                  type="date"
                  value={importExpdate}
                  onChange={e => setImportExpdate(e.target.value)}
                  className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-xs text-slate-900 dark:text-slate-100 tabular-nums"
                />
              </div>

              {importFileName && (
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  ไฟล์ที่เลือก: <strong className="text-slate-900 dark:text-slate-100">{importFileName}</strong> ({importRows.length} แถว)
                </span>
              )}
              {importRows.length > 0 && (
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleConfirmMemberImport}
                  className="ml-auto px-5 py-2 bg-[#5346e0] hover:bg-indigo-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {isImporting ? 'กำลังนำเข้า...' : `ยืนยันนำเข้าสมาชิก (${importRows.length} รายการ)`}
                </button>
              )}
            </div>

            {importResult && (
              <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 space-y-1 text-emerald-900 dark:text-emerald-200">
                <div className="font-bold text-sm">ผลลัพธ์การนำเข้าข้อมูลสมาชิก</div>
                <div className="tabular-nums">
                  นำเข้าสำเร็จ <strong>{importResult.imported}</strong> รายการ · ข้ามรหัสซ้ำ <strong>{importResult.skipped}</strong> รายการ · ไม่สำเร็จ <strong>{importResult.failed}</strong> รายการ
                </div>
              </div>
            )}

            {importRows.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200">
                    <tr>
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">รหัสสมาชิก</th>
                      <th className="py-2 px-3">คำนำหน้า</th>
                      <th className="py-2 px-3">ชื่อ - นามสกุล</th>
                      <th className="py-2 px-3">ประเภทสมาชิก</th>
                      <th className="py-2 px-3">ระดับชั้น / ตำแหน่ง</th>
                      <th className="py-2 px-3">โทรศัพท์</th>
                      <th className="py-2 px-3">Note</th>
                      <th className="py-2 px-3">วันหมดอายุบัตร</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {importRows.slice(0, 100).map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                        <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">{i + 1}</td>
                        <td className="py-2 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.barcode_nmbr || '-'}</td>
                        <td className="py-2 px-3">{r.pre_name}</td>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{r.first_name} {r.last_name}</td>
                        <td className="py-2 px-3">{r.class}</td>
                        <td className="py-2 px-3">{r.degree || '-'}</td>
                        <td className="py-2 px-3 font-mono">{r.home_phone || '-'}</td>
                        <td className="py-2 px-3">{r.nfc || '-'}</td>
                        <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-200">{formatThaiDate(importExpdate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 11: ปรับสถานะ/ระดับชั้น (mbr_bulk_status)
         ==================================================================== */}
      {activeSubItemId === 'mbr_bulk_status' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">ปรับสถานะ / เลื่อนระดับชั้นสมาชิก</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              กรองรายชื่อสมาชิกตามชั้นเรียนเดิม เลือกสมาชิก แล้วปรับระดับชั้น/ตำแหน่ง สถานะการใช้งาน หรือวันหมดอายุบัตรแบบกลุ่มได้ทันที
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={bulkFilterQuery}
                onChange={e => setBulkFilterQuery(e.target.value)}
                placeholder="ค้นหาชื่อ / รหัสสมาชิก..."
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
              />
              <select
                value={bulkFilterClass}
                onChange={e => setBulkFilterClass(e.target.value)}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">ทุกประเภทสมาชิก</option>
                {allClassOptions.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <select
                value={bulkFilterDegree}
                onChange={e => setBulkFilterDegree(e.target.value)}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">ทุกระดับชั้นเดิม</option>
                {allDegreeOptions.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>

            {/* Bulk update target fields */}
            <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 rounded-xl p-4 space-y-3">
              <div className="font-bold text-indigo-950 dark:text-indigo-200">
                กำหนดค่าใหม่ให้สมาชิกที่เลือก ({bulkSelectedIds.size} คน):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 mb-1">ระดับชั้น/ตำแหน่ง</label>
                  <select
                    value={bulkNewDegree}
                    onChange={e => setBulkNewDegree(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  >
                    <option value="">-- ระดับชั้น/ตำแหน่ง (ไม่เปลี่ยน) --</option>
                    {systemDegreeOptions.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 mb-1">สถานะ</label>
                  <select
                    value={bulkNewActive}
                    onChange={e => setBulkNewActive(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  >
                    <option value="">-- สถานะเดิม --</option>
                    <option value="Y">ใช้งานปกติ (Y)</option>
                    <option value="N">ยกเลิกการใช้งาน (N)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-indigo-900 dark:text-indigo-200 mb-1">วันหมดอายุ</label>
                  <input
                    type="date"
                    value={bulkNewExpdate}
                    onChange={e => setBulkNewExpdate(e.target.value)}
                    title="วันหมดอายุใหม่"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isBulkSaving || bulkSelectedIds.size === 0}
                  onClick={handleApplyBulkStatusUpdate}
                  className="px-5 py-2 bg-[#5346e0] hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                >
                  {isBulkSaving ? 'กำลังอัปเดต...' : `บันทึกปรับระดับชั้น/สถานะ (${bulkSelectedIds.size} คน)`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 sticky top-0 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="py-2 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={bulkFilteredMembers.length > 0 && bulkFilteredMembers.every(m => bulkSelectedIds.has(m.mbrid))}
                        onChange={e => {
                          if (e.target.checked) setBulkSelectedIds(new Set(bulkFilteredMembers.map(m => m.mbrid)));
                          else setBulkSelectedIds(new Set());
                        }}
                      />
                    </th>
                    <th className="py-2 px-3">รหัสสมาชิก</th>
                    <th className="py-2 px-3">ชื่อ - นามสกุล</th>
                    <th className="py-2 px-3">ประเภท</th>
                    <th className="py-2 px-3">ระดับชั้นปัจจุบัน</th>
                    <th className="py-2 px-3">วันหมดอายุ</th>
                    <th className="py-2 px-3">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {bulkFilteredMembers.slice(0, 200).map(m => (
                    <tr key={m.mbrid} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={bulkSelectedIds.has(m.mbrid)}
                          onChange={e => {
                            setBulkSelectedIds(prev => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(m.mbrid);
                              else next.delete(m.mbrid);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{m.barcode_nmbr}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">{getMemberFullName(m)}</td>
                      <td className="py-2 px-3">{getMemberDisplayClass(m) || '-'}</td>
                      <td className="py-2 px-3">{m.degree || '-'}</td>
                      <td className="py-2 px-3 whitespace-nowrap">{formatThaiDate(m.expdate)}</td>
                      <td className="py-2 px-3 font-bold">
                        {m.is_active === 'N' ? (
                          <span className="text-rose-700 dark:text-rose-300">ยกเลิก (N)</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300">ปกติ (Y)</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 12: ยกเลิกการเป็นสมาชิก (mbr_cancel)
         ==================================================================== */}
      {activeSubItemId === 'mbr_cancel' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">ยกเลิกการเป็นสมาชิก (Deactivate Membership)</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ระงับสิทธิ์การยืมหนังสือของสมาชิกที่จบการศึกษา ลาออก หรือพ้นสภาพโดยยังคงประวัติการยืมและค่าปรับไว้ในฐานข้อมูล
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={cancelQuery}
                onChange={e => setCancelQuery(e.target.value)}
                placeholder="ค้นหาชื่อหรือรหัสสมาชิก..."
                className="w-64 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
              />
              <select
                value={cancelFilterDegree}
                onChange={e => setCancelFilterDegree(e.target.value)}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">ทุกระดับชั้น</option>
                {allDegreeOptions.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cancelShowInactive}
                  onChange={e => setCancelShowInactive(e.target.checked)}
                />
                <span>แสดงสมาชิกที่ถูกยกเลิกไปแล้วด้วย</span>
              </label>
            </div>

            <div className="bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl p-4 flex flex-wrap items-end gap-3">
              <div>
                <label className="font-bold text-rose-950 dark:text-rose-200 block mb-1">กำหนดระดับชั้นหลังยกเลิก:</label>
                <select
                  value={cancelNewDegree}
                  onChange={e => setCancelNewDegree(e.target.value)}
                  className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                >
                  <option value="จบการศึกษา">จบการศึกษา</option>
                  <option value="ศิษย์เก่า">ศิษย์เก่า</option>
                  {systemDegreeOptions
                    .filter(d => d !== 'จบการศึกษา' && d !== 'ศิษย์เก่า')
                    .map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  <option value="">คงระดับชั้นเดิมไว้</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-rose-950 dark:text-rose-200 block mb-1">ปรับประเภทสมาชิก (ถ้าต้องการ):</label>
                <select
                  value={cancelNewClass}
                  onChange={e => setCancelNewClass(e.target.value)}
                  className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                >
                  <option value="">คงประเภทเดิม</option>
                  {Array.from(new Set(['ลาออก', ...systemClassOptions])).map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                {cancelShowInactive && (
                  <button
                    type="button"
                    disabled={isCancelling || cancelSelectedIds.size === 0}
                    onClick={() => handleBulkCancelMembers('Y')}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                  >
                    เปิดใช้งานคืน ({cancelSelectedIds.size})
                  </button>
                )}
                <button
                  type="button"
                  disabled={isCancelling || cancelSelectedIds.size === 0}
                  onClick={() => handleBulkCancelMembers('N')}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                >
                  {isCancelling ? 'กำลังดำเนินการ...' : `ยืนยันยกเลิกสมาชิก (${cancelSelectedIds.size} คน)`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 sticky top-0 text-slate-700 dark:text-slate-200">
                  <tr>
                    <th className="py-2 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={cancelFilteredMembers.length > 0 && cancelFilteredMembers.every(m => cancelSelectedIds.has(m.mbrid))}
                        onChange={e => {
                          if (e.target.checked) setCancelSelectedIds(new Set(cancelFilteredMembers.map(m => m.mbrid)));
                          else setCancelSelectedIds(new Set());
                        }}
                      />
                    </th>
                    <th className="py-2 px-3">รหัสสมาชิก</th>
                    <th className="py-2 px-3">ชื่อ - นามสกุล</th>
                    <th className="py-2 px-3">ระดับชั้น</th>
                    <th className="py-2 px-3 text-center">หนังสือค้างส่ง</th>
                    <th className="py-2 px-3 text-right">ค่าปรับค้าง</th>
                    <th className="py-2 px-3">สถานะ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {cancelFilteredMembers.slice(0, 200).map(m => (
                    <tr key={m.mbrid} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={cancelSelectedIds.has(m.mbrid)}
                          onChange={e => {
                            setCancelSelectedIds(prev => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(m.mbrid);
                              else next.delete(m.mbrid);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{m.barcode_nmbr}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">{getMemberFullName(m)}</td>
                      <td className="py-2 px-3">{m.degree || m.class}</td>
                      <td className={`py-2 px-3 text-center font-bold ${Number(m.active_loans_count) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {m.active_loans_count || 0}
                      </td>
                      <td className={`py-2 px-3 text-right font-mono ${Number(m.fine_balance) > 0 ? 'text-rose-700 dark:text-rose-300 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>
                        ฿{Number(m.fine_balance || 0).toFixed(2)}
                      </td>
                      <td className="py-2 px-3 font-bold">
                        {m.is_active === 'N' ? (
                          <span className="text-rose-700 dark:text-rose-300">ยกเลิกแล้ว (N)</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300">ใช้งานปกติ (Y)</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          VIEW 13: รายการสมาชิกทั้งหมด (mbr_list)
         ==================================================================== */}
      {activeSubItemId === 'mbr_list' && (
        <>
        <div className="space-y-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">รายการสมาชิกทั้งหมด</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                ทั้งหมด {directoryMembers.length.toLocaleString('th-TH')} รายการ จากฐานข้อมูล Supabase · เลือกสมาชิกเพื่อพิมพ์เอกสารข้อมูลหรือคลิกที่รายชื่อเพื่อจัดการสมาชิก
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedListMemberIds.size === 0 || isLoadingMemberPrintReports}
                onClick={handleOpenSelectedMembersPrintReport}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {isLoadingMemberPrintReports
                    ? 'กำลังเตรียมเอกสาร...'
                    : `สั่งพิมพ์ข้อมูลสมาชิกที่เลือก${selectedListMemberIds.size > 0 ? ` (${selectedListMemberIds.size})` : ''}`}
                </span>
              </button>
              <button
                type="button"
                onClick={handleExportMembersExcel}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>ส่งออก Excel</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectSubItemId('mbr_add')}
                className="px-3.5 py-2 bg-[#5346e0] hover:bg-indigo-700 text-white font-bold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>เพิ่มสมาชิกใหม่</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex flex-wrap items-center gap-3 text-xs">
            <input
              type="text"
              value={listSearch}
              onChange={e => {
                setListSearch(e.target.value);
                setListPage(1);
              }}
              placeholder="ค้นหาชื่อ นามสกุล รหัสสมาชิก เบอร์โทร..."
              className="w-full sm:w-72 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg"
            />
            <select
              value={listClassFilter}
              onChange={e => {
                setListClassFilter(e.target.value);
                setListPage(1);
              }}
              className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
            >
              <option value="ALL">ทุกประเภทสมาชิก</option>
              {allClassOptions.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={listStatusFilter}
              onChange={e => {
                setListStatusFilter(e.target.value as any);
                setListPage(1);
              }}
              className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
            >
              <option value="ALL">ทุกสถานะ</option>
              <option value="Y">ใช้งานปกติ (Y)</option>
              <option value="N">ยกเลิก (N)</option>
            </select>
            {selectedListMemberIds.size > 0 && (
              <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 px-3 py-1 rounded-lg font-semibold tabular-nums">
                <span>เลือกแล้ว {selectedListMemberIds.size} คน</span>
                <button
                  type="button"
                  onClick={() => setSelectedListMemberIds(new Set())}
                  className="text-rose-700 dark:text-rose-300 hover:underline font-bold cursor-pointer"
                >
                  ล้างที่เลือก
                </button>
              </div>
            )}
            <select
              value={listSortBy}
              onChange={e => setListSortBy(e.target.value as any)}
              className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 ml-auto"
            >
              <option value="mbrid_desc">เรียง: สมาชิกล่าสุด</option>
              <option value="barcode">เรียง: รหัสสมาชิก</option>
              <option value="name">เรียง: ชื่อ ก-ฮ</option>
              <option value="loans">เรียง: ยืมอยู่สูงสุด</option>
              <option value="fines">เรียง: ค่าปรับค้างสูงสุด</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          paginatedDirectoryMembers.length > 0 &&
                          paginatedDirectoryMembers.every(m => selectedListMemberIds.has(m.mbrid))
                        }
                        onChange={e => {
                          setSelectedListMemberIds(prev => {
                            const next = new Set(prev);
                            if (e.target.checked) {
                              paginatedDirectoryMembers.forEach(m => next.add(m.mbrid));
                            } else {
                              paginatedDirectoryMembers.forEach(m => next.delete(m.mbrid));
                            }
                            return next;
                          });
                        }}
                        title="เลือกทั้งหมดในหน้านี้"
                        className="cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">รหัสสมาชิก</th>
                    <th className="py-2.5 px-3">ชื่อ - นามสกุล</th>
                    <th className="py-2.5 px-3">ประเภท</th>
                    <th className="py-2.5 px-3">ระดับชั้น / ห้อง</th>
                    <th className="py-2.5 px-3">โทรศัพท์</th>
                    <th className="py-2.5 px-3 text-center">ยืมอยู่</th>
                    <th className="py-2.5 px-3 text-right">ค่าปรับ (฿)</th>
                    <th className="py-2.5 px-3">สถานะ</th>
                    <th className="py-2.5 px-3 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {paginatedDirectoryMembers.map(m => {
                    const isChecked = selectedListMemberIds.has(m.mbrid);
                    return (
                    <tr
                      key={m.mbrid}
                      onClick={() => handleOpenMemberProfile(m)}
                      className={`hover:bg-indigo-50/50 dark:hover:bg-indigo-950/40 cursor-pointer ${isChecked ? 'bg-amber-50/50 dark:bg-amber-950/40' : ''}`}
                    >
                      <td
                        className="py-2.5 px-3 text-center"
                        onClick={e => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={e => {
                            setSelectedListMemberIds(prev => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(m.mbrid);
                              else next.delete(m.mbrid);
                              return next;
                            });
                          }}
                          className="cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-indigo-700 dark:text-indigo-300">{m.barcode_nmbr}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">
                        {getMemberFullName(m)}
                        {m.nickname ? <span className="font-normal text-slate-500 dark:text-slate-400 ml-1">({m.nickname})</span> : null}
                      </td>
                      <td className="py-2.5 px-3">{getMemberDisplayClass(m) || '-'}</td>
                      <td className="py-2.5 px-3">{m.degree || m.academy || '-'}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{m.home_phone || '-'}</td>
                      <td className={`py-2.5 px-3 text-center font-bold ${Number(m.active_loans_count) > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {m.active_loans_count || 0}
                      </td>
                      <td className={`py-2.5 px-3 text-right font-mono font-bold ${Number(m.fine_balance) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}`}>
                        {Number(m.fine_balance || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-bold">
                        {m.is_active === 'N' ? (
                          <span className="text-rose-700 dark:text-rose-300">ยกเลิก</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300">ปกติ</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className="text-indigo-700 dark:text-indigo-300 font-bold hover:underline">เปิดข้อมูล</span>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>

            {listTotalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs tabular-nums">
                <div className="text-slate-600 dark:text-slate-300">
                  หน้า <strong className="text-slate-900 dark:text-slate-100">{listPage}</strong> / {listTotalPages}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={listPage <= 1}
                    onClick={() => setListPage(p => Math.max(1, p - 1))}
                    className="px-3 py-1 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
                  >
                    ก่อนหน้า
                  </button>
                  <button
                    type="button"
                    disabled={listPage >= listTotalPages}
                    onClick={() => setListPage(p => Math.min(listTotalPages, p + 1))}
                    className="px-3 py-1 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
                  >
                    ถัดไป
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Printable Member Dossier Preview & Print Document */}
        {showMemberPrintPreview && memberPrintReports.length > 0 && (
          <div className="fixed inset-0 z-50 bg-slate-900/70 overflow-y-auto p-4 md:p-8 print:static print:inset-auto print:bg-white print:overflow-visible print:p-0 print:block">
            <div className="max-w-4xl mx-auto space-y-6 print:max-w-none print:space-y-0">
              {/* Top Action Bar (hidden on print) */}
              <div className="sticky top-0 z-10 bg-slate-900 dark:bg-slate-700 text-white rounded-xl px-5 py-3.5 shadow-lg flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="text-xs">
                  <div className="font-bold text-sm">
                    ตัวอย่างเอกสารข้อมูลสมาชิกสำหรับสั่งพิมพ์ ({memberPrintReports.length} รายการ)
                  </div>
                  <div className="text-slate-300">
                    แสดงข้อมูลสมาชิกพร้อมรูป ประวัติการยืม ประวัติการชำระค่าปรับ และประวัติแจ้งชำรุด/แจ้งหาย
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 dark:text-slate-50 font-bold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>สั่งพิมพ์เอกสาร ({memberPrintReports.length} คน)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMemberPrintPreview(false)}
                    className="px-4 py-2 bg-white/15 hover:bg-white/25 text-white font-bold text-xs rounded-lg flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>ปิดหน้าต่าง</span>
                  </button>
                </div>
              </div>

              {/* Member Report Sheets (1 member per sheet section with print page breaks) */}
              {memberPrintReports.map((rep, rIdx) => {
                const m = rep.member as MemberRecord;
                const activeLoansList: any[] = rep.activeLoans || [];
                const loanHistList: any[] = rep.loanHistory || [];
                const accountList: any[] = rep.accounts || [];
                const fineSum = rep.fineSummary || {
                  fineBalance: 0,
                  totalCharged: 0,
                  totalPaid: 0,
                  totalWaived: 0,
                  estimatedActiveOverdueFine: 0
                };
                const dmgList: any[] = rep.damageLostRecords || [];
                const isLast = rIdx === memberPrintReports.length - 1;

                const docCfg = getLibraryDocumentSettings();
                const docContactLine = buildLibraryContactLine(docCfg, { includeEnglishName: true });
                return (
                  <div
                    key={m.mbrid}
                    className={`bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-xl shadow-xl p-6 md:p-8 space-y-5 print:rounded-none print:shadow-none print:p-2 ${
                      !isLast ? 'print:break-after-page' : ''
                    }`}
                    style={{ fontFamily: resolvePdfFontStack(docCfg.pdfFontFamily) }}
                  >
                    {/* 1. Document Header */}
                    <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3 gap-4">
                      <div className="flex items-start gap-3">
                        {docCfg.headerLogoUrl && (
                          <img src={docCfg.headerLogoUrl} alt="Logo" className="w-12 h-12 object-contain shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                            {docCfg.institutionName}
                          </div>
                          <div className="text-xs font-semibold text-blue-700 dark:text-blue-400 mt-0.5">
                            {docCfg.libraryDisplayLine}
                          </div>
                          {docCfg.address && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{docCfg.address}</div>
                          )}
                          {docContactLine && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">{docContactLine}</div>
                          )}
                          <p className="text-sm font-bold text-indigo-900 dark:text-indigo-200 mt-1">
                            เอกสารข้อมูลสมาชิก ประวัติการยืม ค่าปรับ และการแจ้งชำรุด/สูญหาย
                          </p>
                        </div>
                      </div>
                      <div className="text-right text-[11px] text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                        <div>
                          วันที่พิมพ์:{' '}
                          {new Date().toLocaleDateString('th-TH', {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric'
                          })}
                        </div>
                        <div>ผู้พิมพ์รายงาน: {currentOperatorDisplayName}</div>
                        <div className="text-slate-400">
                          รายการที่ {rIdx + 1} / {memberPrintReports.length}
                        </div>
                      </div>
                    </div>

                    {/* 2. Member Profile + Photo */}
                    <div className="border border-slate-300 dark:border-slate-600 rounded-lg p-4 bg-slate-50/60 dark:bg-slate-800/60">
                      <div className="flex flex-col sm:flex-row gap-4 items-start">
                        <MemberAvatar member={m} sizeClass="w-24 h-28" textClass="text-2xl" />
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5 text-xs">
                          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 pb-1 border-b border-slate-200 dark:border-slate-700/80">
                            <span className="text-base font-bold text-slate-900 dark:text-slate-100">
                              {getMemberFullName(m)}
                            </span>
                            {m.nickname && (
                              <span className="text-slate-600 dark:text-slate-300">({m.nickname})</span>
                            )}
                            <span
                              className={`ml-auto px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                m.is_active === 'N'
                                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700/80'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700/80'
                              }`}
                            >
                              {m.is_active === 'N' ? 'ยกเลิกการใช้งาน (N)' : 'สมาชิกใช้งานปกติ (Y)'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">รหัสสมาชิก / บาร์โค้ด:</span>{' '}
                            <strong className="font-mono text-slate-900 dark:text-slate-100">{m.barcode_nmbr || '-'}</strong>{' '}
                            <span className="text-slate-400">(ID: {m.mbrid})</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">ประเภทสมาชิก:</span>{' '}
                            <strong className="text-slate-900 dark:text-slate-100">{getMemberDisplayClass(m) || '-'}</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">ระดับชั้น / ตำแหน่ง:</span>{' '}
                            <strong className="text-slate-900 dark:text-slate-100">{m.degree || '-'}</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">วันหมดอายุบัตร:</span>{' '}
                            <strong className="text-slate-900 dark:text-slate-100">{formatThaiDate(m.expdate)}</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">โทรศัพท์:</span>{' '}
                            <span className="font-mono text-slate-800 dark:text-slate-100">{m.home_phone || m.work_phone || '-'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">อีเมล:</span>{' '}
                            <span className="text-slate-800 dark:text-slate-100">{m.email || '-'}</span>
                          </div>
                          {m.nfc && m.nfc !== '0' && (
                            <div className="sm:col-span-2">
                              <span className="text-slate-500 dark:text-slate-400">Note:</span>{' '}
                              <span className="text-slate-800 dark:text-slate-100">{m.nfc}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Quick Summary Strip */}
                      <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/80 text-xs tabular-nums">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded px-3 py-1.5">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">กำลังยืมอยู่ปัจจุบัน</div>
                          <div className="font-bold text-slate-900 dark:text-slate-100">{activeLoansList.length} เล่ม</div>
                        </div>
                        <div
                          className={`border rounded px-3 py-1.5 ${
                            fineSum.fineBalance > 0
                              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700/80 text-rose-900 dark:text-rose-200'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <div className="text-[11px] opacity-80">สถานะค่าปรับค้างชำระ</div>
                          <div className={`font-bold ${fineSum.fineBalance > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                            {fineSum.fineBalance > 0
                              ? `ค้างชำระ ฿${Number(fineSum.fineBalance).toFixed(2)}`
                              : 'ไม่มีค้างชำระ (฿0.00)'}
                          </div>
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded px-3 py-1.5">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">แจ้งชำรุด / แจ้งหาย</div>
                          <div className={`font-bold ${dmgList.length > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-slate-900 dark:text-slate-100'}`}>
                            {dmgList.length} รายการ
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. Borrowing History (borrow-only, no return rows) */}
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100 border-l-4 border-indigo-600 pl-2">
                        1. ประวัติการยืมทรัพยากรสารสนเทศ ({loanHistList.length} รายการ)
                      </h3>

                      {loanHistList.length === 0 ? (
                        <div className="border border-dashed border-slate-300 dark:border-slate-600 rounded p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                          ไม่มีประวัติการยืมทรัพยากรสารสนเทศในฐานข้อมูล
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse border border-slate-300 dark:border-slate-600 text-[11px] tabular-nums">
                          <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            <tr>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">วันที่ทำรายการ</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">รหัสบาร์โค้ด</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">ชื่อเรื่อง</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">วันที่คืน</th>
                            </tr>
                          </thead>
                          <tbody>
                            {loanHistList.slice(0, 60).map((h, idx) => (
                              <tr key={`${h.bibid}_${h.copyid}_${h.status_begin_dt}_${idx}`}>
                                <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 whitespace-nowrap">
                                  {h.status_begin_dt ? formatThaiDateTime(h.status_begin_dt) : '-'}
                                </td>
                                <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 font-mono">{h.book_barcode || '-'}</td>
                                <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 font-semibold">{h.book_title || '-'}</td>
                                <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 whitespace-nowrap">
                                  {h.returned_dt ? (
                                    formatThaiDateTime(h.returned_dt)
                                  ) : h.is_returned ? (
                                    <span className="text-slate-600 dark:text-slate-300">คืนแล้ว</span>
                                  ) : (
                                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                                      ยังไม่คืน{h.due_back_dt ? ` (กำหนด ${formatThaiDate(h.due_back_dt)})` : ''}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {loanHistList.length > 60 && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 text-right">
                          * แสดง 60 รายการล่าสุดจากทั้งหมด {loanHistList.length} รายการ
                        </div>
                      )}
                    </div>

                    {/* 4. Fine & Payment History (with Outstanding Fine Indicator) */}
                    <div className="space-y-2 break-inside-avoid">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100 border-l-4 border-emerald-600 pl-2">
                          2. ประวัติการชำระค่าปรับ ({accountList.length} รายการ)
                        </h3>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
                          <span>ค่าปรับรวม: <strong>฿{Number(fineSum.totalCharged || 0).toFixed(2)}</strong></span>
                          <span>ชำระแล้ว: <strong className="text-emerald-700 dark:text-emerald-300">฿{Number(fineSum.totalPaid || 0).toFixed(2)}</strong></span>
                          {Number(fineSum.totalWaived || 0) > 0 && (
                            <span>ยกเว้น: <strong className="text-indigo-700 dark:text-indigo-300">฿{Number(fineSum.totalWaived || 0).toFixed(2)}</strong></span>
                          )}
                        </div>
                      </div>

                      {Number(fineSum.fineBalance || 0) > 0 && (
                        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-400 text-rose-900 dark:text-rose-200 rounded px-3 py-2 text-xs font-bold flex items-center justify-between tabular-nums">
                          <span>⚠ สมาชิกมียอดค่าปรับค้างชำระอยู่ในระบบ</span>
                          <span className="text-sm text-rose-700 dark:text-rose-300">ค้างชำระสุทธิ: ฿{Number(fineSum.fineBalance).toFixed(2)}</span>
                        </div>
                      )}

                      {Number(fineSum.estimatedActiveOverdueFine || 0) > 0 && (
                        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200 rounded px-3 py-1.5 text-[11px] font-semibold flex items-center justify-between tabular-nums">
                          <span>หมายเหตุ: มีหนังสือที่กำลังยืมเกินกำหนดส่ง (ยังไม่ส่งคืน) ประเมินค่าปรับสะสมปัจจุบัน</span>
                          <span>฿{Number(fineSum.estimatedActiveOverdueFine).toFixed(2)}</span>
                        </div>
                      )}

                      {accountList.length === 0 ? (
                        <div className="border border-dashed border-slate-300 dark:border-slate-600 rounded p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                          ไม่มีประวัติรายการค่าปรับและการชำระเงิน (ไม่มียอดค้างชำระ)
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse border border-slate-300 dark:border-slate-600 text-[11px] tabular-nums">
                          <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            <tr>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">วันที่ / เวลา</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">ชื่อเรื่อง</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2 text-right">จำนวนเงิน (฿)</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2 text-right">ยอดคงเหลือสะสม (฿)</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1.5 px-2">สถานะ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {accountList.map((acc, idx) => {
                              const st = String(acc.payment_status || '');
                              const isPaid = st === 'ชำระแล้ว';
                              const isUnpaid = st.includes('ค้างชำระ');
                              return (
                                <tr key={`${m.mbrid}_acc_${acc.transid}_${idx}`}>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 whitespace-nowrap">{formatThaiDateTime(acc.create_dt)}</td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2">
                                    {acc.book_title ? (
                                      <div>
                                        <div className="font-semibold text-slate-900 dark:text-slate-100">{acc.book_title}</div>
                                        {acc.description && (
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">{acc.description}</div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="font-semibold text-slate-800 dark:text-slate-100">{acc.description || '-'}</span>
                                    )}
                                  </td>
                                  <td
                                    className={`border border-slate-300 dark:border-slate-600 py-1 px-2 text-right font-mono font-bold ${
                                      Number(acc.amount) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                                    }`}
                                  >
                                    {Number(acc.amount) > 0 ? `+${Number(acc.amount).toFixed(2)}` : Number(acc.amount).toFixed(2)}
                                  </td>
                                  <td
                                    className={`border border-slate-300 dark:border-slate-600 py-1 px-2 text-right font-mono font-bold ${
                                      Number(acc.running_balance || 0) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    ฿{Number(acc.running_balance || 0).toFixed(2)}
                                  </td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 font-bold whitespace-nowrap">
                                    <span
                                      className={
                                        isPaid
                                          ? 'text-emerald-700 dark:text-emerald-300'
                                          : isUnpaid
                                          ? 'text-rose-700 dark:text-rose-300'
                                          : 'text-indigo-700 dark:text-indigo-300'
                                      }
                                    >
                                      {st || '-'}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold">
                            <tr>
                              <td colSpan={3} className="border border-slate-300 dark:border-slate-600 py-1.5 px-2 text-right">
                                ยอดค่าปรับค้างชำระสุทธิ:
                              </td>
                              <td
                                colSpan={2}
                                className={`border border-slate-300 dark:border-slate-600 py-1.5 px-2 text-right font-mono ${
                                  Number(fineSum.fineBalance || 0) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {Number(fineSum.fineBalance || 0) > 0
                                  ? `ค้างชำระ ฿${Number(fineSum.fineBalance).toFixed(2)}`
                                  : '฿0.00 (ไม่มียอดค้างชำระ)'}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      )}
                    </div>

                    {/* 5. Damaged / Lost Book Report History (with compensation status & fine amount) */}
                    <div className="space-y-2 break-inside-avoid">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100 border-l-4 border-rose-600 pl-2">
                        3. ประวัติการแจ้งชำรุด / แจ้งหาย (สถานะการชดใช้และยอดค่าปรับ · {dmgList.length} รายการ)
                      </h3>

                      {dmgList.length === 0 ? (
                        <div className="border border-dashed border-slate-300 dark:border-slate-600 rounded p-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                          ไม่มีประวัติการแจ้งชำรุด / แจ้งหาย
                        </div>
                      ) : (
                        <table className="w-full text-left border-collapse border border-slate-300 dark:border-slate-600 text-[11px] tabular-nums">
                          <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            <tr>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2 text-center w-8">#</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2">วันที่แจ้ง</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2">ประเภท</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2">บาร์โค้ด / รายการหนังสือ</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2 text-right">ยอดค่าปรับ (฿)</th>
                              <th className="border border-slate-300 dark:border-slate-600 py-1 px-2">สถานะการชดใช้</th>
                            </tr>
                          </thead>
                          <tbody>
                            {dmgList.map((d, idx) => {
                              const settled = String(d.compensation_status || '').includes('ชดใช้แล้ว');
                              const unpaid = Number(d.unpaid_amount || 0) > 0 || String(d.compensation_status || '').includes('ยังไม่ชดใช้');
                              return (
                                <tr key={d.id || idx}>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 text-center">{idx + 1}</td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 whitespace-nowrap">
                                    {d.date ? formatThaiDateTime(d.date) : '-'}
                                  </td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 font-bold">
                                    <span className={d.type === 'แจ้งหาย' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-800 dark:text-amber-300'}>
                                      {d.type}
                                    </span>
                                  </td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">{d.book_title || d.description || '-'}</div>
                                    {d.book_barcode && d.book_barcode !== '-' && (
                                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">รหัส: {d.book_barcode}</div>
                                    )}
                                  </td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 text-right font-mono font-bold">
                                    ฿{Number(d.fine_amount || 0).toFixed(2)}
                                  </td>
                                  <td className="border border-slate-300 dark:border-slate-600 py-1 px-2 font-bold">
                                    <span
                                      className={
                                        settled
                                          ? 'text-emerald-700 dark:text-emerald-300'
                                          : unpaid
                                          ? 'text-rose-700 dark:text-rose-300'
                                          : 'text-amber-800 dark:text-amber-300'
                                      }
                                    >
                                      {d.compensation_status || '-'}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* Signature Footer */}
                    <div className="pt-6 grid grid-cols-2 gap-8 text-xs text-center break-inside-avoid">
                      <div>
                        <div className="border-t border-slate-500 pt-1 max-w-[220px] mx-auto">
                          ลายมือชื่อสมาชิก ({getMemberFullName(m)})
                        </div>
                      </div>
                      <div>
                        <div className="border-t border-slate-500 pt-1 max-w-[220px] mx-auto">
                          ลายมือชื่อเจ้าหน้าที่ ({currentOperatorDisplayName})
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </>
      )}

      {/* Lost Book Checkout Confirmation Modal */}
      {lostCheckoutConfirm && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800/70 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-rose-900 dark:text-rose-100">
                  ยืนยันการยืมหนังสือสถานะ "สูญหาย"
                </h3>
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  กรุณาตรวจสอบบาร์โค้ดและชื่อหนังสืออีกครั้งก่อนดำเนินการ
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4 text-sm">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                หนังสือเล่มนี้มีสถานะ <strong className="text-rose-600 dark:text-rose-400">"{lostCheckoutConfirm.book?.status || 'สูญหาย'}"</strong>{' '}
                กรุณาตรวจสอบอีกครั้งว่าบาร์โค้ดและชื่อหนังสือตรงกับเล่มจริงที่ต้องการให้ยืมหรือไม่
              </p>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">ชื่อหนังสือ:</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {lostCheckoutConfirm.book?.title || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">รหัสบาร์โค้ด / เลขทะเบียน:</span>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                    {lostCheckoutConfirm.book?.accession_no || lostCheckoutConfirm.book?.barcode || lostCheckoutConfirm.code}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">สถานะปัจจุบัน:</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400">
                    {lostCheckoutConfirm.book?.status || 'สูญหาย'}
                  </span>
                </div>
                {lostCheckoutConfirm.book?.copy_detail && (
                  <div className="flex justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">รายละเอียด:</span>
                    <span className="text-slate-700 dark:text-slate-200 text-right">
                      {lostCheckoutConfirm.book.copy_detail}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                หากกดยืนยัน ระบบจะเปลี่ยนสถานะหนังสือเล่มนี้เป็น <strong className="text-slate-700 dark:text-slate-200">"ถูกยืมออก"</strong> ให้สมาชิกทันที
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isCheckingOut}
                onClick={() => {
                  setLostCheckoutConfirm(null);
                  setTimeout(() => checkoutBarcodeInputRef.current?.focus(), 60);
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isCheckingOut}
                onClick={async () => {
                  const targetCode = lostCheckoutConfirm.code;
                  setLostCheckoutConfirm(null);
                  await executeCheckoutToMember(targetCode);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isCheckingOut ? 'กำลังบันทึก...' : 'ยืนยันการยืมหนังสือ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared Datalists for class & degree suggestions */}
      <datalist id="iab-member-classes">
        {allClassOptions.map(c => <option key={c} value={c} />)}
      </datalist>
      <datalist id="iab-member-degrees">
        {allDegreeOptions.map(d => <option key={d} value={d} />)}
      </datalist>
    </div>
  );
};

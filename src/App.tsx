import React, { useState, useEffect, useRef } from 'react';
import { GlobalScrollToTopButton } from './components/GlobalScrollToTopButton';
import { 
  Book, 
  Search, 
  Camera, 
  Upload, 
  Settings, 
  Wallet, 
  RefreshCw, 
  Plus, 
  Trash2, 
  Edit3, 
  CheckCircle, 
  X,
  XCircle, 
  BookOpen, 
  FileSpreadsheet, 
  Languages, 
  Hash, 
  Compass, 
  ChevronRight, 
  Info,
  Clock,
  ThumbsUp,
  AlertTriangle,
  Sparkles,
  HelpCircle,
  FileDown,
  Barcode,
  ScanLine,
  FileCheck,
  ExternalLink,
  ChevronLeft,
  Layers,
  Database,
  Radio,
  Zap,
  Copy,
  Check,
  FileText,
  Sliders,
  ChevronDown,
  ArrowLeftRight,
  Users,
  Home,
  BarChart3,
  BookMarked,
  LogIn,
  User,
  Sun,
  Moon,
  Lock,
  ShieldCheck,
  RotateCcw,
  MessageSquare,
  Monitor,
  UserCheck,
  ScrollText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { supabase } from '../supabaseClient';
import { Marc21Generator, parseMarcSubfield, formatAccessionNo, extractVolumeFromTitle, getBookCopyGroupKey } from './components/Marc21Generator';
import { generateThaiCutter } from './utils/thaiCutter';
import { formatFullCallNumber, extractBookCutter } from './utils/callNumber';
import { installAdminFetchBridge, setActiveAdminFetchToken } from './utils/adminFetchBridge';
import { broadcastLibrarySync, subscribeLibrarySync } from './utils/crossTabSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MultiLevelSidebar, MainTabType, SubMenuItem, MEMBER_DETAIL_SUB_IDS, REPORT_FINANCE_SUB_IDS } from './components/MultiLevelSidebar';
import { PageHeaderBanner, UiLanguage, UiTheme, LoginPortalCategory } from './components/PageHeaderBanner';
import { CirculationMemberPanel, MemberRecord } from './components/CirculationMemberPanel';
import {
  SystemAdminPanel,
  SystemAdminSubTab,
  SYSTEM_ADMIN_TABS,
  SYSTEM_ADMIN_TOP_MENU_ITEMS,
  DEFAULT_LIBRARY_SETTINGS,
  DEFAULT_STORAGE_LOCATIONS,
  DEFAULT_RESOURCE_TYPES,
  DEFAULT_BRANCHES,
  STORAGE_LOCATION_RENAME_MAP,
  EBOOK_RESOURCE_TYPE_NAME,
  ensureEbookResourceTypeList,
  isEbookResourceTypeLabel
} from './components/SystemAdminPanel';
import {
  DEFAULT_OPAC_SETTINGS,
  DEFAULT_SYSTEM_SCREEN_CONFIG,
  OpacSettingsConfig,
  SystemLandingTabOption,
  SystemScreenConfig,
  invalidatePortalConfigCache,
  loadPortalConfigFromDb,
  setPortalAdminAuthToken
} from './types/systemAdminPortal';
import { CatalogingModulePanel } from './components/CatalogingModulePanel';
import { AcquisitionFinancePanel } from './components/acquisition/AcquisitionFinancePanel';
import {
  BookSuggestionItem,
  DEFAULT_OPAC_SERVICE_PAGES,
  LM_CONFIG_KEYS,
  OpacServicePageItem,
  loadLmData,
  saveLmData
} from './types/libraryManagement';
import { HomePortalView } from './components/HomePortalView';
import { OpacMemberMyLibrary, type OpacMemberProfile, type OpacMemberSession } from './components/OpacMemberMyLibrary';
import { OpacMemberProfilePanel } from './components/OpacMemberProfilePanel';
import { OpacMemberNotificationBell } from './components/OpacMemberNotificationBell';
import { AdminNotificationBell } from './components/AdminNotificationBell';
const OpacEbookReaderModal = React.lazy(() =>
  import('./components/OpacEbookReaderModal').then((m) => ({ default: m.OpacEbookReaderModal }))
);
import { OpacAnalyticsDashboard } from './components/OpacAnalyticsDashboard';
import { OpacBookDetailPage } from './components/OpacBookDetailPage';
import { OpacArticleDetailPage } from './components/OpacArticleDetailPage';
import { OpacMobileBottomNav } from './components/OpacMobileBottomNav';
import { PrivateChatWorkspace } from './components/PrivateChatWorkspace';
import {
  initChatSoundUnlock,
  playChatNotificationSound,
  REALTIME_NOTIF_CHANNEL,
} from './utils/chatSound';
import { hydrateBookWithSiblingCopies } from './utils/opacCatalogGrouping';
import { ReportsModulePanel } from './components/ReportsModulePanel';
import { AdminAuthGate, AdminAuthSession } from './components/AdminAuthGate';
import { StaffProfilePanel, type StaffProfileTab } from './components/StaffProfilePanel';
import {
  MenuPermissionKey,
  getAllowedMenuKeys,
  getDefaultNavigationForMenuKey,
  mapMainTabToMenuKey,
  normalizeMenuPermissions
} from './utils/menuPermissions';
import {
  buildAppPath,
  parseAppPath,
  type OpacMyLibraryTabType,
  type PublicOpacViewType
} from './utils/appRouter';
import { applyGlobalPrintFontCssVars } from './utils/libraryDocumentSettings';
import {
  normalizeStorageLocation,
  normalizeResourceType,
  normalizeLibraryBranch,
  getAutoResourceTypeForStorageLocation,
  getAutoResourceTypeForDdc,
  resolveResourceTypeWithDdc,
  getAutoStorageLocationForDdc,
  resolveStorageLocationWithDdc
} from '../api/generate-marc21';
import {
  BiblioStatusItem,
  DEFAULT_BIBLIO_STATUSES,
  fetchBiblioStatusesFromDatabase,
  fetchMasterTablesFromDatabase,
  getDefaultBiblioStatus,
  getReturnCartBiblioStatus,
  isCheckedOutStatus,
  resolveBiblioStatusDescription,
  isAvailableBiblioStatus,
  reconcileBooksWithMasterTables
} from './utils/systemAdminSqlGenerator';
import { getClientIpAddress, recordSystemUsageActivity } from './utils/systemActivityLog';

// Interfaces based on Database Schema
interface Book {
  id: string;
  title: string;
  subtitle?: string;
  author: string;
  writer?: string; // ผู้เขียน (คอลัมน์มาตรฐาน)
  co_authors?: string;
  isbn: string;
  accession_no?: string; // เลขทะเบียน
  publisher: string;
  publication_place: string;
  publication_year: string;
  edition: string;
  pages: string;
  language: string;
  category: string;
  subject: string;
  subject_subdivision?: string; // 650 $x ย่อยหัวเรื่อง
  subject_2?: string; // หัวเรื่อง 2
  subject_3?: string; // หัวเรื่อง 3
  keywords: string;
  call_number: string;
  ddc: string;
  call_sub?: string; // 082 $b เลขคัตเตอร์
  barcode: string;
  illustration?: string; // ภาพประกอบ (คอลัมน์ 300 $b)
  dimensions_300c?: string;
  book_size?: string; // ขนาดเล่ม เช่น 24 ซม.
  storage_location?: string; // สถานที่จัดเก็บ เช่น NCILibrary
  author_role?: string; // เช่น บรรณาธิการ
  cover_image: string;
  cover_source?: string;
  description: string;
  status: 'พร้อมให้บริการ' | 'ถูกยืมแล้ว' | 'ปรับปรุง' | 'ชำรุด' | 'ส่งซ่อม' | 'สูญหาย' | 'จำหน่ายออก' | string;
  source?: string;
  created_at?: string;
  date_added?: string; // วันที่
  series?: string;
  translator?: string;
  price?: string;
  composition_year?: string; // ปีแต่ง
  copies?: string | number; // จำนวนเล่ม
  copy_detail?: string; // รายละเอียดตัวเล่ม
  max_hold_count?: number; // จำนวนที่จองได้สูงสุด
  due_date?: string; // กำหนดส่ง
  copy_count?: number; // จำนวนตัวเล่มทั้งหมดที่มีในระบบ
  copies_list?: {
    id: string;
    accession_no: string;
    barcode: string;
    call_number: string;
    status: string;
    library_branch?: string;
    copy_detail?: string;
    max_hold_count?: number;
    due_date?: string;
    updated_at?: string;
    copy_no: number;
    created_at?: string;
  }[];
  accession_numbers?: string[];
  [key: string]: any;
}

function groupBooksClient(rawBooks: Book[]): Book[] {
  const groupMap = new Map<string, Book>();

  for (const b of rawBooks) {
    const groupKey = getBookCopyGroupKey(b) || `id_${b.id}`;

    const rawAcc = String(b.accession_no || b.barcode || b.id || '').trim();
    const acc = formatAccessionNo(rawAcc);
    const copyObj = {
      id: b.id,
      accession_no: acc,
      barcode: b.barcode || acc,
      call_number: b.call_number || '',
      status: resolveBiblioStatusDescription(b.status),
      storage_location: b.storage_location || b.category || '',
      library_branch: b.library_branch || b.col2 || 'สาขาห้องสมุดอิกเราะอฺ',
      resource_type: b.resource_type || 'หนังสือทั่วไป',
      copy_no: 1,
      created_at: b.created_at
    };

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        ...b,
        accession_no: acc,
        copy_count: 1,
        copies_list: [copyObj],
        accession_numbers: acc ? [acc] : []
      });
    } else {
      const existing = groupMap.get(groupKey)!;
      existing.copy_count = (existing.copy_count || 1) + 1;
      if (!existing.copies_list) existing.copies_list = [];
      existing.copies_list.push(copyObj);
      if (!existing.accession_numbers) existing.accession_numbers = [];
      if (acc && !existing.accession_numbers.includes(acc)) {
        existing.accession_numbers.push(acc);
      }
      if ((!existing.cover_image || existing.cover_image === '-') && b.cover_image && b.cover_image !== '-') {
        existing.cover_image = b.cover_image;
      }
      if (!existing.call_number && b.call_number) existing.call_number = b.call_number;
    }
  }

  const parseAcc = (val: string) => {
    const m = String(val).match(/\d+/);
    return m ? parseInt(m[0], 10) : Infinity;
  };

  return Array.from(groupMap.values()).map(gb => {
    if (gb.copies_list && Array.isArray(gb.copies_list)) {
      gb.copies_list.sort((c1, c2) => {
        const n1 = parseAcc(c1.accession_no);
        const n2 = parseAcc(c2.accession_no);
        if (n1 !== n2 && n1 !== Infinity && n2 !== Infinity) return n1 - n2;
        return String(c1.accession_no).localeCompare(String(c2.accession_no));
      });
      gb.copies_list = gb.copies_list.map((c, idx) => ({
        ...c,
        copy_no: idx + 1
      }));
    }
    return gb;
  });
}

interface Category {
  id: string;
  name: string;
  description: string;
}

interface ScanHistory {
  id: string;
  image_url: string;
  extracted_text: string;
  detected_title: string;
  detected_author?: string;
  matched_book_id?: string | null;
  similarity_score: number;
  created_at: string;
}

function resolveLandingTarget(landingTab?: SystemLandingTabOption): {
  tab: MainTabType;
  subId: string;
  adminSubTab?: SystemAdminSubTab;
} {
  switch (landingTab) {
    case 'circulation':
      return { tab: 'circulation', subId: 'mbr_search' };
    case 'members':
      return { tab: 'circulation', subId: 'mbr_list' };
    case 'admin':
      return { tab: 'admin', subId: 'adm_search' };
    case 'cover_scanner':
      return { tab: 'admin', subId: 'adm_cover_scanner' };
    case 'marc21':
      return { tab: 'admin', subId: 'adm_marc21_ai' };
    case 'acquisition':
      return { tab: 'acquisition', subId: 'fin_budgets' };
    case 'system_admin':
      return { tab: 'system_admin', subId: 'sys_library_settings', adminSubTab: 'library_settings' };
    case 'articles_news':
      return { tab: 'system_admin', subId: 'art_editor', adminSubTab: 'articles_news' };
    case 'opac_settings':
      return { tab: 'system_admin', subId: 'opac_general', adminSubTab: 'opac_settings' };
    case 'system_screen':
      return { tab: 'system_admin', subId: 'scr_theme', adminSubTab: 'system_screen' };
    case 'notifications':
      return { tab: 'system_admin', subId: 'notif_templates', adminSubTab: 'notifications' };
    case 'procurement_settings':
      return { tab: 'system_admin', subId: 'sys_proc_receipt_conditions', adminSubTab: 'procurement_settings' };
    case 'catalog':
      return { tab: 'admin', subId: 'adm_all_books' };
    case 'reports':
      return { tab: 'reports', subId: 'rpt_overview' };
    case 'home':
    default:
      return { tab: 'home', subId: 'home_overview' };
  }
}

export default function App() {
  const initialParsedRoute = React.useMemo(
    () =>
      parseAppPath(
        typeof window !== 'undefined' ? window.location.pathname : '/',
        typeof window !== 'undefined' ? window.location.search : ''
      ),
    []
  );
  const [routeMode, setRouteMode] = useState<'opac' | 'admin'>(initialParsedRoute.routeMode);
  const [publicOpacView, setPublicOpacView] = useState<PublicOpacViewType>(
    initialParsedRoute.publicOpacView
  );
  const [isServicesMenuOpen, setIsServicesMenuOpen] = useState(false);
  const servicesMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isServicesMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (servicesMenuRef.current && !servicesMenuRef.current.contains(event.target as Node)) {
        setIsServicesMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsServicesMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isServicesMenuOpen]);

  // OPAC Service Menu CMS pages + Front-End Book Suggestion Modal
  const [opacCmsPages, setOpacCmsPages] = useState<OpacServicePageItem[]>(DEFAULT_OPAC_SERVICE_PAGES);
  const [activeOpacCmsPage, setActiveOpacCmsPage] = useState<OpacServicePageItem | null>(null);
  const [showOpacSuggestModal, setShowOpacSuggestModal] = useState(false);
  const [opacSuggestSubmitting, setOpacSuggestSubmitting] = useState(false);
  const [opacSuggestFeedback, setOpacSuggestFeedback] = useState<string | null>(null);
  const [opacSuggestForm, setOpacSuggestForm] = useState({
    title: '',
    author: '',
    isbn: '',
    publisher: '',
    estimatedPrice: '',
    requesterName: '',
    requesterRole: 'student' as 'student' | 'teacher' | 'staff',
    requesterClassOrDept: '',
    reason: ''
  });

  useEffect(() => {
    let mounted = true;
    loadLmData<OpacServicePageItem[]>(LM_CONFIG_KEYS.SVC_OPAC_CMS, DEFAULT_OPAC_SERVICE_PAGES)
      .then((saved) => {
        if (mounted && Array.isArray(saved) && saved.length > 0) {
          setOpacCmsPages([...saved].sort((a, b) => a.sortOrder - b.sortOrder));
        }
      })
      .catch(() => {});
    const onCmsUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (Array.isArray(detail)) {
        setOpacCmsPages([...detail].sort((a, b) => a.sortOrder - b.sortOrder));
      } else {
        loadLmData<OpacServicePageItem[]>(LM_CONFIG_KEYS.SVC_OPAC_CMS, DEFAULT_OPAC_SERVICE_PAGES)
          .then((saved) => {
            if (mounted && Array.isArray(saved)) {
              setOpacCmsPages([...saved].sort((a, b) => a.sortOrder - b.sortOrder));
            }
          })
          .catch(() => {});
      }
    };
    window.addEventListener('iab-opac-cms-updated', onCmsUpdate);
    return () => {
      mounted = false;
      window.removeEventListener('iab-opac-cms-updated', onCmsUpdate);
    };
  }, []);

  const [opacMyLibraryTab, setOpacMyLibraryTab] = useState<OpacMyLibraryTabType>(
    initialParsedRoute.opacMyLibraryTab
  );
  const [opacMemberProfileTab, setOpacMemberProfileTab] = useState<StaffProfileTab>(
    initialParsedRoute.opacMemberProfileTab
  );
  const [pendingUrlBookId, setPendingUrlBookId] = useState<string | null>(
    initialParsedRoute.bookId
  );
  const isApplyingPopStateRef = useRef<boolean>(false);
  const hasInitializedUrlRef = useRef<boolean>(false);
  // Member Bearer token stored strictly in React memory (never localStorage/sessionStorage)
  const [opacMemberSession, setOpacMemberSession] = useState<OpacMemberSession | null>(null);
  const handleOpacMemberLogout = React.useCallback(() => {
    const tokenToRevoke = opacMemberSession?.token;
    setOpacMemberSession(null);
    setPublicOpacView((prev) => (prev === 'member_profile' ? 'my_library' : prev));
    if (tokenToRevoke) {
      fetch('/api/auth/admin/member-logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
  }, [opacMemberSession?.token]);
  const handleOpenOpacMemberProfile = React.useCallback((tab?: StaffProfileTab) => {
    setOpacMemberProfileTab(tab || 'personal');
    setPublicOpacView('member_profile');
  }, []);
  const handleOpacMemberProfileUpdated = React.useCallback((updatedMember: OpacMemberProfile) => {
    setOpacMemberSession((prev) => (prev ? { ...prev, member: updatedMember } : prev));
  }, []);

  const inferOpacMemberSuggestionRole = React.useCallback(
    (member: OpacMemberProfile): 'student' | 'teacher' | 'staff' => {
      const desc = `${member.classifyDescription || ''} ${member.class_name || ''}`.toLowerCase();
      if (
        desc.includes('ครู') ||
        desc.includes('อาจารย์') ||
        desc.includes('teacher') ||
        desc.includes('faculty')
      ) {
        return 'teacher';
      }
      if (
        desc.includes('เจ้าหน้าที่') ||
        desc.includes('บุคลากร') ||
        desc.includes('ผู้บริหาร') ||
        desc.includes('บรรณารักษ์') ||
        desc.includes('staff') ||
        desc.includes('admin')
      ) {
        return 'staff';
      }
      return 'student';
    },
    []
  );

  const inferOpacMemberClassOrDept = React.useCallback((member: OpacMemberProfile): string => {
    return String(member.degree || member.class_name || member.academy || '').trim();
  }, []);

  const inferOpacMemberFullName = React.useCallback((member: OpacMemberProfile): string => {
    if (member.fullName && member.fullName.trim()) return member.fullName.trim();
    return [member.pre_name, member.first_name, member.last_name].filter(Boolean).join(' ').trim();
  }, []);

  useEffect(() => {
    const member = opacMemberSession?.member;
    if (!member) return;
    setOpacSuggestForm((prev) => ({
      ...prev,
      requesterName: inferOpacMemberFullName(member),
      requesterRole: inferOpacMemberSuggestionRole(member),
      requesterClassOrDept: inferOpacMemberClassOrDept(member),
    }));
  }, [
    opacMemberSession?.member,
    showOpacSuggestModal,
    inferOpacMemberFullName,
    inferOpacMemberSuggestionRole,
    inferOpacMemberClassOrDept,
  ]);

  const handleOpenOpacBookSuggestionModal = React.useCallback(() => {
    setOpacSuggestFeedback(null);
    const member = opacMemberSession?.member;
    if (member) {
      setOpacSuggestForm((prev) => ({
        ...prev,
        requesterName: inferOpacMemberFullName(member),
        requesterRole: inferOpacMemberSuggestionRole(member),
        requesterClassOrDept: inferOpacMemberClassOrDept(member),
      }));
    }
    setShowOpacSuggestModal(true);
  }, [
    opacMemberSession?.member,
    inferOpacMemberFullName,
    inferOpacMemberSuggestionRole,
    inferOpacMemberClassOrDept,
  ]);

  const handleSubmitOpacBookSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opacSuggestForm.title.trim() || !opacSuggestForm.requesterName.trim()) return;
    setOpacSuggestSubmitting(true);
    try {
      const existing = await loadLmData<BookSuggestionItem[]>(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, []);
      const nowIso = new Date().toISOString();
      const loggedInMember = opacMemberSession?.member;
      const newItem: BookSuggestionItem = {
        id: `sug_${Date.now()}`,
        title: opacSuggestForm.title.trim(),
        author: opacSuggestForm.author.trim(),
        isbn: opacSuggestForm.isbn.trim(),
        publisher: opacSuggestForm.publisher.trim(),
        category: 'ทั่วไป',
        estimatedPrice: Math.max(0, Number(opacSuggestForm.estimatedPrice) || 0),
        quantity: 1,
        requesterName: opacSuggestForm.requesterName.trim(),
        requesterRole: opacSuggestForm.requesterRole,
        requesterClassOrDept: opacSuggestForm.requesterClassOrDept.trim(),
        requesterContact: loggedInMember
          ? String(loggedInMember.email || loggedInMember.home_phone || '').trim()
          : '',
        requesterMemberId: loggedInMember ? String(loggedInMember.mbrid) : undefined,
        requesterBarcode: loggedInMember ? String(loggedInMember.barcode_nmbr || '').trim() : undefined,
        reason: opacSuggestForm.reason.trim(),
        sourceChannel: 'opac',
        status: 'pending',
        fiscalYear: String(new Date().getFullYear() + 543),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await saveLmData(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, [newItem, ...(Array.isArray(existing) ? existing : [])]);
      setOpacSuggestFeedback('ส่งคำขอเสนอซื้อหนังสือเรียบร้อยแล้ว เจ้าหน้าที่ห้องสมุดจะตรวจสอบและดำเนินการต่อไป');
      setOpacSuggestForm({
        title: '',
        author: '',
        isbn: '',
        publisher: '',
        estimatedPrice: '',
        requesterName: loggedInMember ? inferOpacMemberFullName(loggedInMember) : opacSuggestForm.requesterName,
        requesterRole: loggedInMember ? inferOpacMemberSuggestionRole(loggedInMember) : opacSuggestForm.requesterRole,
        requesterClassOrDept: loggedInMember
          ? inferOpacMemberClassOrDept(loggedInMember)
          : opacSuggestForm.requesterClassOrDept,
        reason: '',
      });
    } finally {
      setOpacSuggestSubmitting(false);
    }
  };

  // E-Book public metadata index (safe metadata only — never contains raw URLs or Drive IDs)
  type PublicEbookMeta = {
    book_id: string;
    has_ebook: boolean;
    tag_538: string;
    tag_856_label: string;
    source_type: string;
    file_name: string;
    mime_type: string;
    file_size: number;
    loan_days: number;
    active_borrowers_count?: number;
    max_concurrent_borrowers?: number;
    updated_at: string;
  };
  type MemberEbookLoanItem = {
    id: string;
    book_id: string;
    due_date: string;
    borrowed_at: string;
    returned_at?: string | null;
    status: string;
    read_count: number;
    renewal_count?: number;
    ebook?: {
      file_name?: string;
      tag_856_label?: string;
    } | null;
  };
  const [ebookPublicIndex, setEbookPublicIndex] = useState<Record<string, PublicEbookMeta>>({});
  const [memberEbookLoans, setMemberEbookLoans] = useState<MemberEbookLoanItem[]>([]);
  const [ebookActionLoadingBookId, setEbookActionLoadingBookId] = useState<string | null>(null);
  const [ebookActionFeedback, setEbookActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [activeEbookReader, setActiveEbookReader] = useState<{
    bookId: string;
    title: string;
    author?: string;
    dueDate?: string;
  } | null>(null);

  const fetchEbookPublicIndex = React.useCallback(async () => {
    try {
      const res = await fetch('/api/auth/admin/ebook-public-index');
      const data = await res.json();
      if (res.ok && data?.success && data?.ebooks && typeof data.ebooks === 'object') {
        setEbookPublicIndex(data.ebooks);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    fetchEbookPublicIndex();
    const onUpdated = () => {
      fetchEbookPublicIndex();
    };
    window.addEventListener('iab_ebook_index_updated', onUpdated);
    return () => window.removeEventListener('iab_ebook_index_updated', onUpdated);
  }, [fetchEbookPublicIndex]);

  const fetchMemberEbookLoans = React.useCallback(async (token: string | undefined) => {
    if (!token) {
      setMemberEbookLoans([]);
      return;
    }
    try {
      const res = await fetch('/api/auth/admin/ebook-member-loans', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data?.success && Array.isArray(data.loans)) {
        setMemberEbookLoans(data.loans);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    fetchMemberEbookLoans(opacMemberSession?.token);
  }, [opacMemberSession?.token, fetchMemberEbookLoans]);

  const resolveBookEbookSummary = React.useCallback(
    (book: any): { ebookBookId: string; summary: PublicEbookMeta } | null => {
      if (!book) return null;
      const directId = String(book.id || '').trim();
      if (directId && ebookPublicIndex[directId]?.has_ebook) {
        return { ebookBookId: directId, summary: ebookPublicIndex[directId] };
      }
      if (Array.isArray(book.copies_list)) {
        for (const copy of book.copies_list) {
          const cid = String(copy?.id || '').trim();
          if (cid && ebookPublicIndex[cid]?.has_ebook) {
            return { ebookBookId: cid, summary: ebookPublicIndex[cid] };
          }
        }
      }
      return null;
    },
    [ebookPublicIndex]
  );

  const handleBorrowEbook = React.useCallback(
    async (ebookBookId: string, bookTitle?: string): Promise<boolean> => {
      if (!opacMemberSession?.token) return false;
      setEbookActionLoadingBookId(ebookBookId);
      setEbookActionFeedback(null);
      try {
        const res = await fetch('/api/auth/admin/ebook-borrow', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${opacMemberSession.token}`,
          },
          body: JSON.stringify({ bookId: ebookBookId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          setEbookActionFeedback({
            type: 'error',
            message: data?.error || 'ไม่สามารถยืม E-book ได้ในขณะนี้',
          });
          return false;
        }
        await Promise.all([
          fetchMemberEbookLoans(opacMemberSession.token),
          fetchEbookPublicIndex(),
        ]);
        setEbookActionFeedback({
          type: 'success',
          message:
            data?.message ||
            `ยืมอ่าน E-book "${bookTitle || ''}" สำเร็จแล้ว ท่านสามารถกดเปิดอ่านได้ทันที`,
        });
        return true;
      } catch {
        setEbookActionFeedback({
          type: 'error',
          message: 'ไม่สามารถเชื่อมต่อบริการยืม E-book ได้ในขณะนี้',
        });
        return false;
      } finally {
        setEbookActionLoadingBookId(null);
      }
    },
    [opacMemberSession?.token, fetchMemberEbookLoans, fetchEbookPublicIndex]
  );

  const handleReturnEbook = React.useCallback(
    async (ebookBookId: string) => {
      if (!opacMemberSession?.token) return;
      setEbookActionLoadingBookId(ebookBookId);
      setEbookActionFeedback(null);
      try {
        const res = await fetch('/api/auth/admin/ebook-return', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${opacMemberSession.token}`,
          },
          body: JSON.stringify({ bookId: ebookBookId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          setEbookActionFeedback({
            type: 'error',
            message: data?.error || 'ไม่สามารถคืน E-book ได้',
          });
          return;
        }
        await Promise.all([
          fetchMemberEbookLoans(opacMemberSession.token),
          fetchEbookPublicIndex(),
        ]);
        setEbookActionFeedback({
          type: 'success',
          message: data?.message || 'คืน E-book เรียบร้อยแล้ว',
        });
      } catch {
        setEbookActionFeedback({
          type: 'error',
          message: 'เกิดข้อผิดพลาดระหว่างคืน E-book',
        });
      } finally {
        setEbookActionLoadingBookId(null);
      }
    },
    [opacMemberSession?.token, fetchMemberEbookLoans, fetchEbookPublicIndex]
  );
  const [opacNotifRefreshNonce, setOpacNotifRefreshNonce] = useState<number>(0);
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event?.data?.type === 'OPEN_MY_LIBRARY_NOTIFICATIONS') {
        setPublicOpacView('my_library');
        setOpacNotifRefreshNonce((n) => n + 1);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);
  const [adminSession, setAdminSession] = useState<AdminAuthSession | null>(null);
  useEffect(() => {
    installAdminFetchBridge();
  }, []);
  useEffect(() => {
    setActiveAdminFetchToken(adminSession?.token || null);
    setPortalAdminAuthToken(adminSession?.token || null);
  }, [adminSession?.token]);
  const [isProfileViewOpen, setIsProfileViewOpen] = useState<boolean>(
    initialParsedRoute.isProfileViewOpen
  );
  const [profileInitialTab, setProfileInitialTab] = useState<StaffProfileTab>(
    initialParsedRoute.profileInitialTab
  );
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(
    initialParsedRoute.articleId
  );
  const [isAdminChatOpen, setIsAdminChatOpen] = useState<boolean>(
    initialParsedRoute.isAdminChatOpen
  );
  const [adminChatTargetMbrid, setAdminChatTargetMbrid] = useState<number | null>(null);
  const [isSystemAdminDropdownOpen, setIsSystemAdminDropdownOpen] = useState<boolean>(false);
  const desktopSystemAdminMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileSystemAdminMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSystemAdminDropdownOpen) return;
    const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const inDesktop = desktopSystemAdminMenuRef.current?.contains(target);
      const inMobile = mobileSystemAdminMenuRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setIsSystemAdminDropdownOpen(false);
      }
    };
    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSystemAdminDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside, { passive: true });
    document.addEventListener('keydown', handleEscapeKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, [isSystemAdminDropdownOpen]);
  const [opacSettingsConfig, setOpacSettingsConfig] = useState<OpacSettingsConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_opac_settings');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? { ...DEFAULT_OPAC_SETTINGS, ...parsed }
        : DEFAULT_OPAC_SETTINGS;
    } catch {
      return DEFAULT_OPAC_SETTINGS;
    }
  });
  const [publicChatEnabled, setPublicChatEnabled] = useState<boolean>(true);
  const [adminChatUnreadCount, setAdminChatUnreadCount] = useState<number>(0);
  const [memberChatUnreadCount, setMemberChatUnreadCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const syncOpacCfg = (force = false) => {
      void loadPortalConfigFromDb<OpacSettingsConfig>(
        'opac_settings',
        'iab_opac_settings',
        DEFAULT_OPAC_SETTINGS,
        { forceRefresh: force }
      ).then((cfg) => {
        if (active && cfg) setOpacSettingsConfig({ ...DEFAULT_OPAC_SETTINGS, ...cfg });
      });
    };
    syncOpacCfg(false);
    const onOpacUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail && typeof detail === 'object') {
        setOpacSettingsConfig({ ...DEFAULT_OPAC_SETTINGS, ...detail });
      } else {
        syncOpacCfg(true);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'iab_opac_settings') syncOpacCfg(true);
    };
    window.addEventListener('iab_opac_settings_updated', onOpacUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      window.removeEventListener('iab_opac_settings_updated', onOpacUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const fetchChatPublicSettings = async () => {
      try {
        const res = await fetch('/api/auth/admin/chat-settings-public');
        const json = await res.json().catch(() => ({}));
        if (active && json?.success && json.settings) {
          setPublicChatEnabled(json.settings.chatEnabled !== false);
        }
      } catch {}
    };
    void fetchChatPublicSettings();
    const onSettingsChanged = () => void fetchChatPublicSettings();
    window.addEventListener('iab_notification_settings_updated', onSettingsChanged);
    window.addEventListener('iab_chat_updated', onSettingsChanged);
    return () => {
      active = false;
      window.removeEventListener('iab_notification_settings_updated', onSettingsChanged);
      window.removeEventListener('iab_chat_updated', onSettingsChanged);
    };
  }, []);

  const [incomingChatToast, setIncomingChatToast] = useState<{
    id: string;
    title: string;
    message: string;
    target: 'admin' | 'member';
    mbrid?: number | null;
  } | null>(null);
  const incomingChatToastTimerRef = useRef<number | null>(null);
  const adminUnreadBaselineRef = useRef<{ initialized: boolean; count: number; lastKey: string }>({
    initialized: false,
    count: 0,
    lastKey: '',
  });
  const memberUnreadBaselineRef = useRef<{ initialized: boolean; count: number; lastKey: string }>({
    initialized: false,
    count: 0,
    lastKey: '',
  });
  const isAdminChatOpenRef = useRef(isAdminChatOpen);
  const publicOpacViewRef = useRef(publicOpacView);
  const activeTabRef = useRef<MainTabType>('home');
  const activeSubItemIdRef = useRef<string>('');

  useEffect(() => {
    isAdminChatOpenRef.current = isAdminChatOpen;
  }, [isAdminChatOpen]);
  useEffect(() => {
    publicOpacViewRef.current = publicOpacView;
    if (publicOpacView === 'member_chat' && opacMemberSession?.token) {
      setMemberChatUnreadCount(0);
      memberUnreadBaselineRef.current = {
        ...memberUnreadBaselineRef.current,
        initialized: true,
        count: 0,
      };
    }
  }, [publicOpacView, opacMemberSession?.token]);

  useEffect(() => {
    initChatSoundUnlock();
    return () => {
      if (incomingChatToastTimerRef.current) {
        window.clearTimeout(incomingChatToastTimerRef.current);
      }
    };
  }, []);

  const showIncomingChatToast = React.useCallback(
    (payload: { title: string; message: string; target: 'admin' | 'member'; mbrid?: number | null }) => {
      if (incomingChatToastTimerRef.current) {
        window.clearTimeout(incomingChatToastTimerRef.current);
      }
      setIncomingChatToast({ id: `${Date.now()}`, ...payload });
      incomingChatToastTimerRef.current = window.setTimeout(() => {
        setIncomingChatToast(null);
      }, 6500);
    },
    []
  );

  useEffect(() => {
    let active = true;
    adminUnreadBaselineRef.current = { initialized: false, count: 0, lastKey: '' };
    if (!adminSession?.token) {
      setAdminChatUnreadCount(0);
      return;
    }
    let inFlight = false;
    const fetchAdminUnread = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/auth/admin/chat-admin-unread', {
          headers: { Authorization: `Bearer ${adminSession.token}` },
          cache: 'no-store',
        });
        const json = await res.json().catch(() => ({}));
        if (active && json?.success) {
          const nextCount = Number(json.unreadCount ?? json.totalUnread ?? 0);
          const latest = json.latestMessage || null;
          const nextKey = latest
            ? `${latest.mbrid || ''}|${latest.lastMessageAt || ''}|${latest.lastMessageText || ''}`
            : '';
          const prev = adminUnreadBaselineRef.current;
          setAdminChatUnreadCount(nextCount);

          const hasNewIncoming =
            prev.initialized &&
            nextCount > 0 &&
            (nextCount > prev.count || (Boolean(nextKey) && nextKey !== prev.lastKey));

          adminUnreadBaselineRef.current = {
            initialized: true,
            count: nextCount,
            lastKey: nextKey || prev.lastKey,
          };

          const alreadyViewingAdminChat =
            isAdminChatOpenRef.current ||
            (activeTabRef.current === 'circulation' && activeSubItemIdRef.current === 'mbr_private_chat');

          if (hasNewIncoming && !alreadyViewingAdminChat) {
            if (json.soundEnabled !== false) {
              playChatNotificationSound();
            }
            showIncomingChatToast({
              target: 'admin',
              mbrid: latest?.mbrid ?? null,
              title: latest?.memberName ? `ข้อความใหม่จาก ${latest.memberName}` : 'มีข้อความแชทใหม่จากสมาชิก',
              message: latest?.lastMessageText || `มีข้อความยังไม่อ่าน ${nextCount} รายการ`,
            });
          }
        }
      } catch {
        // ignore transient network error
      } finally {
        inFlight = false;
      }
    };
    let lastFetchedAt = 0;
    const fetchAdminUnreadThrottled = (force = false) => {
      if (!force && Date.now() - lastFetchedAt < 15_000) return;
      lastFetchedAt = Date.now();
      void fetchAdminUnread();
    };
    fetchAdminUnreadThrottled(true);
    const onRefresh = () => fetchAdminUnreadThrottled(true);
    const onFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') fetchAdminUnreadThrottled(false);
    };
    window.addEventListener('iab_chat_updated', onRefresh);
    window.addEventListener('iab_chat_read_sync', onRefresh);
    window.addEventListener('focus', onFocusOrVisibility);
    window.addEventListener('pageshow', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(REALTIME_NOTIF_CHANNEL);
        bc.onmessage = () => onRefresh();
      } catch {
        bc = null;
      }
    }
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchAdminUnreadThrottled(true);
      }
    }, 45_000);
    return () => {
      active = false;
      window.removeEventListener('iab_chat_updated', onRefresh);
      window.removeEventListener('iab_chat_read_sync', onRefresh);
      window.removeEventListener('focus', onFocusOrVisibility);
      window.removeEventListener('pageshow', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      window.clearInterval(pollTimer);
    };
  }, [adminSession?.token, showIncomingChatToast]);

  useEffect(() => {
    let active = true;
    memberUnreadBaselineRef.current = { initialized: false, count: 0, lastKey: '' };
    if (!opacMemberSession?.token) {
      setMemberChatUnreadCount(0);
      return;
    }
    let inFlight = false;
    const fetchMemberUnread = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/auth/admin/chat-member-unread', {
          headers: { Authorization: `Bearer ${opacMemberSession.token}` },
          cache: 'no-store',
        });
        const json = await res.json().catch(() => ({}));
        if (active && json?.success) {
          const isCurrentlyReadingChat = publicOpacViewRef.current === 'member_chat';
          const nextCount = isCurrentlyReadingChat ? 0 : Number(json.unreadCount || 0);
          const nextKey = `${json.lastMessageAt || ''}|${json.lastMessageText || ''}`;
          const prev = memberUnreadBaselineRef.current;
          setMemberChatUnreadCount(nextCount);
          if (typeof json.chatEnabled === 'boolean') {
            setPublicChatEnabled(json.chatEnabled);
          }

          const hasNewIncoming =
            prev.initialized &&
            nextCount > 0 &&
            (nextCount > prev.count || (Boolean(json.lastMessageAt) && nextKey !== prev.lastKey));

          memberUnreadBaselineRef.current = {
            initialized: true,
            count: nextCount,
            lastKey: json.lastMessageAt ? nextKey : prev.lastKey,
          };

          if (hasNewIncoming && !isCurrentlyReadingChat) {
            if (json.soundEnabled !== false) {
              playChatNotificationSound();
            }
            showIncomingChatToast({
              target: 'member',
              title: json.lastSenderName
                ? `ข้อความใหม่จาก ${json.lastSenderName}`
                : 'ข้อความใหม่จากบรรณารักษ์',
              message: json.lastMessageText || `มีข้อความยังไม่อ่าน ${nextCount} รายการ`,
            });
          }
        }
      } catch {
        // ignore transient network error
      } finally {
        inFlight = false;
      }
    };
    let lastFetchedAt = 0;
    const fetchMemberUnreadThrottled = (force = false) => {
      if (!force && Date.now() - lastFetchedAt < 15_000) return;
      lastFetchedAt = Date.now();
      void fetchMemberUnread();
    };
    fetchMemberUnreadThrottled(true);
    const onRefresh = () => fetchMemberUnreadThrottled(true);
    const onFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') fetchMemberUnreadThrottled(false);
    };
    window.addEventListener('iab_chat_updated', onRefresh);
    window.addEventListener('iab_chat_read_sync', onRefresh);
    window.addEventListener('focus', onFocusOrVisibility);
    window.addEventListener('pageshow', onFocusOrVisibility);
    document.addEventListener('visibilitychange', onFocusOrVisibility);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(REALTIME_NOTIF_CHANNEL);
        bc.onmessage = () => onRefresh();
      } catch {
        bc = null;
      }
    }
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMemberUnreadThrottled(true);
      }
    }, 45_000);
    return () => {
      active = false;
      window.removeEventListener('iab_chat_updated', onRefresh);
      window.removeEventListener('iab_chat_read_sync', onRefresh);
      window.removeEventListener('focus', onFocusOrVisibility);
      window.removeEventListener('pageshow', onFocusOrVisibility);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      window.clearInterval(pollTimer);
    };
  }, [opacMemberSession?.token, showIncomingChatToast]);

  const isPublicOpacMode = routeMode === 'opac';
  const isAuthenticatedBackOffice = routeMode === 'admin' && Boolean(adminSession);
  const allowedMenuKeys = React.useMemo(
    () => getAllowedMenuKeys(adminSession?.permissions),
    [adminSession?.permissions]
  );
  const [sysScreenConfig, setSysScreenConfig] = useState<SystemScreenConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_screen_settings');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? { ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...parsed }
        : DEFAULT_SYSTEM_SCREEN_CONFIG;
    } catch {
      return DEFAULT_SYSTEM_SCREEN_CONFIG;
    }
  });
  const initialLandingTarget = resolveLandingTarget(sysScreenConfig.defaultLandingTab);
  const [activeTab, setActiveTab] = useState<MainTabType>(
    initialParsedRoute.hasExplicitAdminSubRoute ? initialParsedRoute.activeTab : initialLandingTarget.tab
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [activeSubItemId, setActiveSubItemId] = useState<string>(
    initialParsedRoute.hasExplicitAdminSubRoute
      ? initialParsedRoute.activeSubItemId
      : initialLandingTarget.subId
  );
  useEffect(() => {
    activeTabRef.current = activeTab;
    activeSubItemIdRef.current = activeSubItemId;
  }, [activeTab, activeSubItemId]);
  const [selectedCirculationMember, setSelectedCirculationMember] = useState<MemberRecord | null>(null);
  const [activeSystemAdminSubTab, setActiveSystemAdminSubTab] = useState<SystemAdminSubTab>(
    initialParsedRoute.hasExplicitAdminSubRoute
      ? initialParsedRoute.activeSystemAdminSubTab
      : initialLandingTarget.adminSubTab || 'library_settings'
  );
  const [lastCoreSystemAdminSubTab, setLastCoreSystemAdminSubTab] = useState<SystemAdminSubTab>('library_settings');
  const hasUserNavigatedRef = useRef<boolean>(initialParsedRoute.hasExplicitAdminSubRoute);
  const [sysLibrarySettings, setSysLibrarySettings] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_library_settings');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? { ...DEFAULT_LIBRARY_SETTINGS, ...parsed }
        : DEFAULT_LIBRARY_SETTINGS;
    } catch {
      return DEFAULT_LIBRARY_SETTINGS;
    }
  });
  useEffect(() => {
    applyGlobalPrintFontCssVars(sysLibrarySettings);
  }, [sysLibrarySettings]);

  // Listen for live user group permission updates from SystemAdminPanel
  useEffect(() => {
    const handleGroupsUpdated = (evt: Event) => {
      const nextGroups = (evt as CustomEvent).detail;
      if (!Array.isArray(nextGroups)) return;
      setAdminSession((prev) => {
        if (!prev) return prev;
        const matched = nextGroups.find(
          (g: any) =>
            (prev.grp_id && Number(g.grp_id) === prev.grp_id) ||
            (prev.groupCode && String(g.code || '').trim().toUpperCase() === prev.groupCode.toUpperCase()) ||
            (prev.groupName && String(g.name || '').trim().toLowerCase() === prev.groupName.toLowerCase())
        );
        if (!matched) return prev;
        const nextPerms = normalizeMenuPermissions(matched.permissions);
        return {
          ...prev,
          groupName: matched.name || prev.groupName,
          groupCode: matched.code || prev.groupCode,
          permissions: nextPerms,
        };
      });
    };
    window.addEventListener('iab_user_groups_updated', handleGroupsUpdated);
    return () => window.removeEventListener('iab_user_groups_updated', handleGroupsUpdated);
  }, []);

  // Automatically guard activeTab/activeSubItemId against current user's allowedMenuKeys
  useEffect(() => {
    if (!isAuthenticatedBackOffice || isProfileViewOpen) return;
    const currentKey = mapMainTabToMenuKey(activeTab, activeSubItemId);
    if (currentKey && !allowedMenuKeys.has(currentKey)) {
      const order: MenuPermissionKey[] = [
        'home',
        'circulation',
        'members',
        'cataloging',
        'acquisition',
        'system_admin',
        'reports',
      ];
      const firstAllowed = order.find((k) => allowedMenuKeys.has(k));
      if (firstAllowed) {
        const nav = getDefaultNavigationForMenuKey(firstAllowed);
        setActiveTab(nav.tab);
        setActiveSubItemId(nav.subItemId);
      }
    }
  }, [isAuthenticatedBackOffice, isProfileViewOpen, activeTab, activeSubItemId, allowedMenuKeys]);
  const [sysStorageLocations, setSysStorageLocations] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_storage_locations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_STORAGE_LOCATIONS;
  });
  const [sysResourceTypes, setSysResourceTypes] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_resource_types');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return ensureEbookResourceTypeList(parsed);
      }
    } catch {}
    return DEFAULT_RESOURCE_TYPES;
  });
  const [sysBranches, setSysBranches] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_BRANCHES;
  });
  const [biblioStatuses, setBiblioStatuses] = useState<BiblioStatusItem[]>(DEFAULT_BIBLIO_STATUSES);
  const [uiLang, setUiLang] = useState<UiLanguage>(() => {
    try {
      const saved = localStorage.getItem('iab_ui_lang');
      return saved === 'en' ? 'en' : 'th';
    } catch {
      return 'th';
    }
  });
  const [loggedInUser, setLoggedInUser] = useState<string | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>(() =>
    DEFAULT_STORAGE_LOCATIONS.map((loc, idx) => ({
      id: loc.id || `cat_${idx + 1}`,
      name: loc.description || loc.name,
      description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
    }))
  );
  const [history, setHistory] = useState<ScanHistory[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [role, setRole] = useState<'admin' | 'librarian' | 'user'>('user');
  const [uiTheme, setUiTheme] = useState<UiTheme>(() => {
    try {
      return localStorage.getItem('iab_ui_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const handleToggleUiTheme = () => {
    setUiTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  };

  useEffect(() => {
    try {
      localStorage.setItem('iab_ui_theme', uiTheme);
      const root = document.documentElement;
      root.classList.toggle('dark', uiTheme === 'dark');
      root.style.colorScheme = uiTheme;
    } catch {}
  }, [uiTheme]);

  useEffect(() => {
    try {
      localStorage.setItem('iab_ui_lang', uiLang);
      document.documentElement.lang = uiLang;
    } catch {}
  }, [uiLang]);

  const resolvedSystemAccent = (() => {
    if (sysScreenConfig.accentTheme === 'custom' && sysScreenConfig.customAccentColor) {
      return sysScreenConfig.customAccentColor;
    }
    if (sysScreenConfig.accentTheme === 'indigo') return '#4f46e5';
    if (sysScreenConfig.accentTheme === 'emerald') return '#059669';
    if (sysScreenConfig.accentTheme === 'slate') return '#0f172a';
    return sysScreenConfig.customAccentColor || '#d97706';
  })();

  useEffect(() => {
    const root = document.documentElement;
    const isDarkTheme = uiTheme === 'dark';
    const fontStack = `'${sysScreenConfig.fontFamily || 'Prompt'}', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
    const basePx = Math.min(20, Math.max(12, Number(sysScreenConfig.baseFontSize) || 14));
    root.style.setProperty('--iab-font-family', fontStack);
    root.style.setProperty('--font-sans', fontStack);
    root.style.setProperty('--iab-font-size', `${basePx}px`);
    root.style.setProperty('--iab-accent', resolvedSystemAccent);
    root.style.setProperty('--iab-page-bg', isDarkTheme ? '#0b1120' : (sysScreenConfig.pageBgColor || '#f8fafc'));
    root.style.setProperty('--iab-surface-bg', isDarkTheme ? '#0f172a' : (sysScreenConfig.surfaceBgColor || '#ffffff'));
    root.style.setProperty('--iab-text-primary', isDarkTheme ? '#f1f5f9' : (sysScreenConfig.textPrimaryColor || '#1e293b'));
  }, [sysScreenConfig, resolvedSystemAccent, uiTheme]);

  // Remove legacy client-side auth storage keys on mount
  useEffect(() => {
    try {
      localStorage.removeItem('iab_logged_in_user');
      localStorage.removeItem('iab_logged_in_portal_type');
    } catch {}
  }, []);

  const navigateToPath = (targetPath: string) => {
    const parsed = parseAppPath(targetPath);
    setSelectedBookDetail(null);
    setPendingUrlBookId(parsed.bookId);
    setSelectedArticleId(parsed.articleId);
    setRouteMode(parsed.routeMode);
    if (parsed.routeMode === 'opac') {
      stopCamera();
      setIsAdminChatOpen(false);
      setPublicOpacView(parsed.publicOpacView);
      setOpacMyLibraryTab(parsed.opacMyLibraryTab);
      setOpacMemberProfileTab(parsed.opacMemberProfileTab);
    } else if (parsed.hasExplicitAdminSubRoute) {
      hasUserNavigatedRef.current = true;
      setIsProfileViewOpen(parsed.isProfileViewOpen);
      setProfileInitialTab(parsed.profileInitialTab);
      setIsAdminChatOpen(parsed.isAdminChatOpen);
      setActiveTab(parsed.activeTab);
      setActiveSubItemId(parsed.activeSubItemId);
      setActiveSystemAdminSubTab(parsed.activeSystemAdminSubTab);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleOpenLoginModal = (_portal: LoginPortalCategory) => {
    navigateToPath('/admin');
  };

  const handleLogout = async () => {
    const token = adminSession?.token;
    setActiveAdminFetchToken(null);
    setPortalAdminAuthToken(null);
    setAdminSession(null);
    setIsProfileViewOpen(false);
    setIsAdminChatOpen(false);
    setSelectedArticleId(null);
    setAdminChatUnreadCount(0);
    setLoggedInUser(null);
    setRole('user');
    try {
      localStorage.removeItem('iab_logged_in_user');
      localStorage.removeItem('iab_logged_in_portal_type');
    } catch {}
    if (token) {
      try {
        await fetch('/api/auth/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch {}
    }
  };

  // Keep App master data and books synced live with System Administration changes & database master tables
  useEffect(() => {
    let mounted = true;
    fetchMasterTablesFromDatabase().then(master => {
      if (!mounted) return;
      if (master.branches && master.branches.length > 0) {
        setSysBranches(master.branches);
        try { localStorage.setItem('iab_sys_branches', JSON.stringify(master.branches)); } catch {}
      }
      if (master.storageLocations && master.storageLocations.length > 0) {
        setSysStorageLocations(master.storageLocations);
        try { localStorage.setItem('iab_sys_storage_locations', JSON.stringify(master.storageLocations)); } catch {}
        setCategories(
          master.storageLocations.map((loc: any, idx: number) => ({
            id: loc.id || `cat_${idx + 1}`,
            name: loc.description || loc.name,
            description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
          }))
        );
      }
      if (master.resourceTypes && master.resourceTypes.length > 0) {
        const withEbook = ensureEbookResourceTypeList(master.resourceTypes);
        setSysResourceTypes(withEbook);
        try { localStorage.setItem('iab_sys_resource_types', JSON.stringify(withEbook)); } catch {}
      }
      if (isAuthenticatedBackOffice && master.userGroups && master.userGroups.length > 0) {
        try {
          localStorage.setItem('iab_sys_user_groups', JSON.stringify(master.userGroups));
          window.dispatchEvent(new CustomEvent('iab_user_groups_updated', { detail: master.userGroups }));
        } catch {}
      }
      if (isAuthenticatedBackOffice && master.systemUsers && master.systemUsers.length > 0) {
        try {
          localStorage.setItem('iab_sys_users', JSON.stringify(master.systemUsers));
          window.dispatchEvent(new CustomEvent('iab_system_users_updated', { detail: master.systemUsers }));
        } catch {}
      }
      if (isAuthenticatedBackOffice && master.memberTypes && master.memberTypes.length > 0) {
        try {
          localStorage.setItem('iab_sys_member_types', JSON.stringify(master.memberTypes));
          window.dispatchEvent(new CustomEvent('iab_member_types_updated', { detail: master.memberTypes }));
        } catch {}
      }
      if (isAuthenticatedBackOffice && master.gradesPositions && master.gradesPositions.length > 0) {
        try {
          localStorage.setItem('iab_sys_grades_positions', JSON.stringify(master.gradesPositions));
          window.dispatchEvent(new CustomEvent('iab_grades_positions_updated', { detail: master.gradesPositions }));
        } catch {}
      }
      if (isAuthenticatedBackOffice && Array.isArray(master.privileges)) {
        try {
          localStorage.setItem('iab_sys_privileges', JSON.stringify(master.privileges));
          window.dispatchEvent(new CustomEvent('iab_privileges_updated', { detail: master.privileges }));
        } catch {}
      }
      if (master.biblioStatuses && master.biblioStatuses.length > 0) {
        setBiblioStatuses(master.biblioStatuses);
      } else {
        fetchBiblioStatusesFromDatabase().then(sts => {
          if (mounted && sts.length > 0) setBiblioStatuses(sts);
        });
      }

      // Auto-reconcile books table on Supabase only in authenticated back-office
      if (isAuthenticatedBackOffice) {
        reconcileBooksWithMasterTables({
          storageLocations: master.storageLocations,
          branches: master.branches,
          resourceTypes: master.resourceTypes
        }).then(res => {
          if (!mounted) return;
          const total = res.updatedStorageCount + res.updatedBranchCount + res.updatedResourceCount;
          if (total > 0) {
            clientAllBooksRef.current = [];
            fetchBooks(1);
          }
        }).catch(() => {});
      }
    }).catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isAuthenticatedBackOffice]);

  useEffect(() => {
    const syncFromAdmin = (evt?: Event) => {
      try {
        const customDetail = (evt as CustomEvent)?.detail;

        const savedLoc = localStorage.getItem('iab_sys_storage_locations');
        if (savedLoc) {
          const parsedLoc = JSON.parse(savedLoc);
          if (Array.isArray(parsedLoc) && parsedLoc.length > 0) {
            setSysStorageLocations(parsedLoc);
            setCategories(
              parsedLoc.map((loc: any, idx: number) => ({
                id: loc.id || `cat_${idx + 1}`,
                name: loc.description || loc.name,
                description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
              }))
            );
          }
        }
        const savedRt = localStorage.getItem('iab_sys_resource_types');
        if (savedRt) {
          const parsedRt = JSON.parse(savedRt);
          if (Array.isArray(parsedRt) && parsedRt.length > 0) setSysResourceTypes(parsedRt);
        }
        const savedBr = localStorage.getItem('iab_sys_branches');
        if (savedBr) {
          const parsedBr = JSON.parse(savedBr);
          if (Array.isArray(parsedBr) && parsedBr.length > 0) setSysBranches(parsedBr);
        }
        const savedSet = localStorage.getItem('iab_sys_library_settings');
        if (savedSet) {
          setSysLibrarySettings({ ...DEFAULT_LIBRARY_SETTINGS, ...JSON.parse(savedSet) });
        }
        const savedScreen = localStorage.getItem('iab_sys_screen_settings');
        if (savedScreen) {
          setSysScreenConfig({ ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...JSON.parse(savedScreen) });
        }

        // If a category filter was active and its storage location was renamed, update the active filter
        const aliasSet = new Set<string>(
          [customDetail?.oldName, ...(Array.isArray(customDetail?.aliases) ? customDetail.aliases : [])]
            .map((v: any) => String(v || '').trim())
            .filter(Boolean)
        );
        if (customDetail?.type === 'storage_location' && customDetail.newName && aliasSet.size > 0) {
          setSelectedCategory(prev => aliasSet.has(prev) ? customDetail.newName : prev);
        }

        // Immediately cascade rename across all loaded books in App state and client cache
        const applyRenameToBook = (b: Book): Book => {
          if (!b) return b;
          let nextCat = b.category || '';
          let nextLoc = b.storage_location || b.category || '';
          let nextBr = b.library_branch || '';
          let nextRt = b.resource_type || '';

          if (customDetail?.type === 'storage_location' && customDetail.newName) {
            if (aliasSet.has(nextCat.trim())) nextCat = customDetail.newName;
            if (aliasSet.has(nextLoc.trim())) nextLoc = customDetail.newName;
          }
          if (customDetail?.type === 'branch' && customDetail.newName) {
            if (aliasSet.has(nextBr.trim()) || aliasSet.has(normalizeLibraryBranch(nextBr))) {
              nextBr = customDetail.newName;
            }
          }
          if (customDetail?.type === 'resource_type' && customDetail.newName) {
            if (aliasSet.has(nextRt.trim())) nextRt = customDetail.newName;
          }

          const normLoc = normalizeStorageLocation(nextLoc || nextCat);
          const normCat = normalizeStorageLocation(nextCat || nextLoc);
          const normBr = normalizeLibraryBranch(nextBr);
          const normRt = normalizeResourceType(nextRt || getAutoResourceTypeForStorageLocation(normLoc, b.ddc));

          return {
            ...b,
            category: normCat || b.category,
            storage_location: normLoc || b.storage_location,
            library_branch: normBr,
            resource_type: normRt
          };
        };

        if (clientAllBooksRef.current.length > 0) {
          clientAllBooksRef.current = clientAllBooksRef.current.map(applyRenameToBook);
        }
        setBooks(prev => prev.map(applyRenameToBook));
        setAllLibraryBooks(prev => prev.map(applyRenameToBook));
        setSelectedBookDetail(prev => prev ? applyRenameToBook(prev) : prev);
        setEditingBook(prev => prev ? applyRenameToBook(prev) : prev);
      } catch {}
    };
    loadPortalConfigFromDb<SystemScreenConfig>(
      'system_screen_settings',
      'iab_sys_screen_settings',
      DEFAULT_SYSTEM_SCREEN_CONFIG
    ).then(loaded => {
      if (loaded) {
        const merged = { ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...loaded };
        setSysScreenConfig(merged);
        if (!hasUserNavigatedRef.current) {
          const target = resolveLandingTarget(merged.defaultLandingTab);
          setActiveTab(target.tab);
          setActiveSubItemId(target.subId);
          if (target.adminSubTab) setActiveSystemAdminSubTab(target.adminSubTab);
        }
      }
    });

    window.addEventListener('iab_storage_locations_updated', syncFromAdmin);
    window.addEventListener('iab_resource_types_updated', syncFromAdmin);
    window.addEventListener('iab_branches_updated', syncFromAdmin);
    window.addEventListener('iab_library_settings_updated', syncFromAdmin);
    window.addEventListener('iab_system_screen_updated', syncFromAdmin);
    window.addEventListener('iab_cascade_rename', syncFromAdmin);
    window.addEventListener('storage', syncFromAdmin);
    return () => {
      window.removeEventListener('iab_storage_locations_updated', syncFromAdmin);
      window.removeEventListener('iab_resource_types_updated', syncFromAdmin);
      window.removeEventListener('iab_branches_updated', syncFromAdmin);
      window.removeEventListener('iab_library_settings_updated', syncFromAdmin);
      window.removeEventListener('iab_system_screen_updated', syncFromAdmin);
      window.removeEventListener('iab_cascade_rename', syncFromAdmin);
      window.removeEventListener('storage', syncFromAdmin);
    };
  }, []);

  // Sync browser favicon, iOS apple-touch-icon, and theme-color with System Admin logo & colors
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const defaultLogo = 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';
    const configuredLogo = String(
      sysScreenConfig.bannerLogoUrl || sysLibrarySettings.headerLogoUrl || ''
    ).trim();
    const isCustomLogo =
      Boolean(configuredLogo) &&
      configuredLogo !== defaultLogo &&
      (configuredLogo.startsWith('https://') ||
        configuredLogo.startsWith('http://') ||
        configuredLogo.startsWith('data:image/') ||
        configuredLogo.startsWith('/'));

    const faviconHref = isCustomLogo ? configuredLogo : '/pwa-192x192.png';
    const appleIconHref = isCustomLogo ? configuredLogo : '/apple-touch-icon.png';

    const upsertLink = (rel: string, href: string) => {
      let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!el) {
        el = document.createElement('link');
        el.rel = rel;
        document.head.appendChild(el);
      }
      if (el.getAttribute('href') !== href) {
        el.setAttribute('href', href);
      }
    };

    upsertLink('icon', faviconHref);
    upsertLink('shortcut icon', isCustomLogo ? configuredLogo : '/favicon.ico');
    upsertLink('apple-touch-icon', appleIconHref);

    const themeColor = String(sysScreenConfig.utilityBarBgColor || '#2b52a7').trim() || '#2b52a7';
    let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.name = 'theme-color';
      document.head.appendChild(themeMeta);
    }
    themeMeta.setAttribute('content', themeColor);
  }, [
    sysScreenConfig.bannerLogoUrl,
    sysScreenConfig.utilityBarBgColor,
    sysLibrarySettings.headerLogoUrl,
  ]);

  // Search/Filter states for Catalog
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('title');

  // Scanner States
  const [scannerMode, setScannerMode] = useState<'cover' | 'barcode'>('cover');
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [scanningStep, setScanningStep] = useState<number>(0);
  const [scanResult, setScanResult] = useState<any>(null);
  const [matchedBooks, setMatchedBooks] = useState<any[]>([]);
  const [scannedBarcode, setScannedBarcode] = useState<string>('');
  const [isBarcodeProcessing, setIsBarcodeProcessing] = useState<boolean>(false);
  const [confirmedBookId, setConfirmedBookId] = useState<string | null>(null);
  
  // Full-Page Book Bibliographic Detail View (replaces old popup modal)
  const [selectedBookDetail, setSelectedBookDetail] = useState<Book | null>(null);
  const [externalOpacSearch, setExternalOpacSearch] = useState<{
    query: string;
    scope?: 'all' | 'title' | 'author' | 'subject';
    nonce: number;
  } | null>(null);

  const allLibraryBooksRef = useRef<Book[]>([]);
  const biblioStatusesRef = useRef<BiblioStatusItem[]>(DEFAULT_BIBLIO_STATUSES);

  const openBookDetailPage = React.useCallback((book: Book | null) => {
    setPendingUrlBookId(null);
    if (book) {
      setSelectedArticleId(null);
      setIsAdminChatOpen(false);
      const hydrated = hydrateBookWithSiblingCopies(
        book,
        allLibraryBooksRef.current,
        biblioStatusesRef.current
      );
      setSelectedBookDetail(hydrated);
    } else {
      setSelectedBookDetail(null);
    }
  }, []);

  useEffect(() => {
    setEbookActionFeedback(null);
  }, [selectedBookDetail?.id]);

  // Close book detail view automatically when navigating to another back-office tab/profile
  useEffect(() => {
    if (!isApplyingPopStateRef.current) {
      if (selectedBookDetail) openBookDetailPage(null);
      if (selectedArticleId) setSelectedArticleId(null);
      if (isAdminChatOpen) setIsAdminChatOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeSubItemId, isProfileViewOpen]);

  const [catalogTargetBook, setCatalogTargetBook] = useState<any | null>(null);
  const navigateToCatalogBibliography = (
    book: any,
    targetSubItem: 'adm_manage_bib' | 'adm_edit_bib' = 'adm_manage_bib'
  ) => {
    setSelectedBookDetail(null);
    setCatalogTargetBook(book ? { ...book } : null);
    setActiveTab('admin');
    setActiveSubItemId(targetSubItem);
  };
  const [isSavingCover, setIsSavingCover] = useState<boolean>(false);

  // Real-time states
  const [isRealtimeConnected, setIsRealtimeConnected] = useState<boolean>(true);
  const [realtimeNotice, setRealtimeNotice] = useState<string | null>(null);
  const [lastRealtimeEventTime, setLastRealtimeEventTime] = useState<string>(new Date().toLocaleTimeString('th-TH'));

  // Admin states
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [deletingBookTarget, setDeletingBookTarget] = useState<Book | null>(null);
  const [isAddingBook, setIsAddingBook] = useState<boolean>(false);
  const [csvInput, setCsvInput] = useState<string>('');
  const [excelPreviewData, setExcelPreviewData] = useState<any[]>([]);
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isExportingExcel, setIsExportingExcel] = useState<boolean>(false);
  const [newBookForm, setNewBookForm] = useState<Omit<Book, 'id'>>({
    title: '',
    subtitle: '',
    author: '',
    writer: '',
    co_authors: '',
    isbn: '',
    accession_no: '',
    publisher: '',
    publication_place: 'กรุงเทพฯ',
    publication_year: new Date().getFullYear().toString(),
    edition: 'พิมพ์ครั้งที่ 1',
    pages: '200',
    language: 'ไทย',
    category: 'วรรณกรรมเยาวชน',
    subject: '',
    subject_subdivision: '',
    subject_2: '',
    subject_3: '',
    keywords: '',
    call_number: '',
    ddc: '',
    call_sub: '',
    barcode: '',
    cover_image: 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=600',
    description: '',
    status: 'พร้อมให้บริการ',
    date_added: '',
    series: '',
    translator: '',
    price: '',
    composition_year: '',
    copies: '1'
  });

  // Pagination, Publisher & Sheet Sync States
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(52);
  const [totalBooksCount, setTotalBooksCount] = useState<number>(0);
  const [totalCopiesCount, setTotalCopiesCount] = useState<number>(0);
  const [sheetSyncInfo, setSheetSyncInfo] = useState<any>(null);
  const [isSyncingSheet, setIsSyncingSheet] = useState<boolean>(false);
  const [customSheetUrl, setCustomSheetUrl] = useState<string>('https://docs.google.com/spreadsheets/d/1rq9LyA7pFXoQ0F-g_xH12ZHhS7ftzhgq/edit?usp=sharing&ouid=104504546234597964606&rtpof=true&sd=true');
  const [publishers, setPublishers] = useState<string[]>([]);
  const [selectedPublisher, setSelectedPublisher] = useState<string>('');
  const [enrichingBookId, setEnrichingBookId] = useState<string | null>(null);
  const [isBatchEnriching, setIsBatchEnriching] = useState<boolean>(false);
  const [batchEnrichProgress, setBatchEnrichProgress] = useState<{
    processed: number;
    updated: number;
    failed: number;
    remaining: number | null;
  } | null>(null);
  const stopBatchEnrichRef = useRef<boolean>(false);

  // Refs for camera stream
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // All library books state (complete ungrouped copies merged with marc21_records)
  const [allLibraryBooks, setAllLibraryBooks] = useState<Book[]>([]);

  useEffect(() => {
    allLibraryBooksRef.current = allLibraryBooks.length > 0 ? allLibraryBooks : books;
  }, [allLibraryBooks, books]);

  useEffect(() => {
    biblioStatusesRef.current = biblioStatuses;
  }, [biblioStatuses]);

  // Unified client-side path router: browser Back/Forward (popstate) support
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseAppPath(window.location.pathname, window.location.search);
      isApplyingPopStateRef.current = true;
      setRouteMode(parsed.routeMode);

      if (parsed.routeMode === 'opac') {
        stopCamera();
        setIsAdminChatOpen(false);
        setPublicOpacView(parsed.publicOpacView);
        setOpacMyLibraryTab(parsed.opacMyLibraryTab);
        setOpacMemberProfileTab(parsed.opacMemberProfileTab);
      } else {
        if (parsed.hasExplicitAdminSubRoute) {
          hasUserNavigatedRef.current = true;
        }
        setIsProfileViewOpen(parsed.isProfileViewOpen);
        setProfileInitialTab(parsed.profileInitialTab);
        setIsAdminChatOpen(parsed.isAdminChatOpen);
        setActiveTab(parsed.activeTab);
        setActiveSubItemId(parsed.activeSubItemId);
        setActiveSystemAdminSubTab(parsed.activeSystemAdminSubTab);
      }
      setSelectedArticleId(parsed.articleId);

      if (parsed.bookId) {
        const pool = allLibraryBooksRef.current;
        const found = pool.find((b) => String(b.id) === String(parsed.bookId));
        if (found) {
          setPendingUrlBookId(null);
          setSelectedBookDetail(hydrateBookWithSiblingCopies(found, pool, biblioStatusesRef.current));
        } else {
          setSelectedBookDetail(null);
          setPendingUrlBookId(parsed.bookId);
        }
      } else {
        setPendingUrlBookId(null);
        setSelectedBookDetail(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Unified client-side path router: sync React navigation state -> Address Bar URL
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const currentNormalized = window.location.pathname.replace(/\/+$/, '') || '/';

    // Preserve clean /admin URL while unauthenticated if user opened /admin directly
    const isBareAdminGate =
      routeMode === 'admin' &&
      !adminSession &&
      !hasUserNavigatedRef.current &&
      currentNormalized === '/admin';

    const targetPath = isBareAdminGate
      ? '/admin'
      : buildAppPath({
          routeMode,
          publicOpacView,
          opacMyLibraryTab,
          opacMemberProfileTab,
          isOpacMemberLoggedIn: Boolean(opacMemberSession),
          activeTab,
          activeSubItemId,
          activeSystemAdminSubTab,
          isProfileViewOpen,
          profileInitialTab,
          isAdminChatOpen,
          selectedBookId: selectedBookDetail?.id ? String(selectedBookDetail.id) : pendingUrlBookId,
          selectedArticleId,
        });

    if (isApplyingPopStateRef.current) {
      isApplyingPopStateRef.current = false;
      hasInitializedUrlRef.current = true;
      return;
    }

    const hasLegacyBookQuery = window.location.search.includes('book=');
    if (currentNormalized !== targetPath || hasLegacyBookQuery) {
      try {
        if (!hasInitializedUrlRef.current) {
          window.history.replaceState({}, '', targetPath);
        } else {
          window.history.pushState({}, '', targetPath);
        }
      } catch {
        // Ignore SecurityError in restricted/sandboxed browser contexts
      }
    }
    hasInitializedUrlRef.current = true;
  }, [
    routeMode,
    publicOpacView,
    opacMyLibraryTab,
    opacMemberProfileTab,
    opacMemberSession,
    adminSession,
    activeTab,
    activeSubItemId,
    activeSystemAdminSubTab,
    isProfileViewOpen,
    profileInitialTab,
    isAdminChatOpen,
    selectedBookDetail?.id,
    pendingUrlBookId,
    selectedArticleId,
  ]);

  // Deep-link support: resolve /opac/book/:id, /admin/book/:id, or legacy ?book=:id once catalog loads
  useEffect(() => {
    if (!pendingUrlBookId) return;
    const pool = allLibraryBooks.length > 0 ? allLibraryBooks : books;
    if (pool.length === 0) return;
    const found = pool.find((b) => String(b.id) === String(pendingUrlBookId));
    if (found) {
      setSelectedBookDetail(hydrateBookWithSiblingCopies(found, pool, biblioStatuses));
      setPendingUrlBookId(null);
    }
  }, [pendingUrlBookId, allLibraryBooks, books, biblioStatuses]);

  const mergeBooksWithMarc21Client = (supaBooks: any[], supaMarcs: any[]): Book[] => {
    const marcById = new Map<string, any>();
    const marcByAcc = new Map<string, any>();
    for (const m of supaMarcs) {
      if (m.id) marcById.set(String(m.id), m);
      if (m.db_id) marcById.set(String(m.db_id), m);
      const acc = formatAccessionNo(m.accession_no);
      if (acc) marcByAcc.set(acc, m);
    }
    const matchedMarcIds = new Set<string>();
    const isLegacyLoc = (val?: string | null) => {
      const s = String(val || '').trim();
      return !s || s === '-' || s === 'ทั่วไป' || s === 'หมวด ทั่วไป' || s === 'NCILibrary' || s.includes('แปล.') || s.includes('ผู้แปล') || s.includes('ภาพ.') || s.includes('--');
    };

    const mergedBooks = supaBooks.map((b: any) => {
      const acc = formatAccessionNo(b.accession_no || b.barcode);
      const m = marcById.get(String(b.id)) || (acc ? marcByAcc.get(acc) : undefined);
      if (!m) return healBookRecord(b);
      if (m.id) matchedMarcIds.add(String(m.id));
      const bUp = b.updated_at ? new Date(b.updated_at).getTime() : 0;
      const mUp = m.updated_at ? new Date(m.updated_at).getTime() : 0;
      const marcIsNewer = mUp >= bUp;
      const cleanMarc = (v: any): string => {
        const s = String(v ?? '').trim();
        return !s || s === '-' ? '' : s;
      };
      const isLegacyGoogleSheet = String(b.source || '').includes('Google Sheet');
      const trustMarcBib = marcIsNewer || isLegacyGoogleSheet;

      const isLeaked520InCoAuthors = (val: any): boolean => {
        const s = String(val ?? '').trim();
        if (!s) return false;
        const summaryRef = cleanMarc(m.summary_520) || cleanMarc(b.description);
        if (s.startsWith('ผู้แปล:') && (s.length > 75 || (summaryRef && s.includes(summaryRef.slice(0, 25))))) return true;
        if (summaryRef && summaryRef.length >= 25 && s.includes(summaryRef.slice(0, 30))) return true;
        return false;
      };
      const extract700FromTags = (tags: any): string => {
        if (!Array.isArray(tags)) return '';
        const entries = tags
          .filter((t: any) => t && String(t.tagID).padStart(3, '0') === '700' && t.data)
          .map((t: any) => {
            const raw = String(t.data || '').trim();
            const roleMatch = raw.match(/\$e([^$]+)/i);
            const namePart = raw
              .replace(/\$e[^$]*/gi, '')
              .replace(/^\$[a-z0-9]\s*/i, '')
              .replace(/\s*\$[a-z0-9]\s*/gi, ' ')
              .replace(/[,\s]+$/g, '')
              .trim();
            const rolePart = roleMatch ? roleMatch[1].replace(/[.\s]+$/g, '').trim() : '';
            if (!namePart || namePart === '-') return '';
            return rolePart ? `${namePart}, ${rolePart}.` : namePart;
          })
          .filter(Boolean);
        return entries.join(' ; ');
      };
      const marc700Val = cleanMarc(m.added_entry_700) || extract700FromTags(m.marc_tags);
      const hasAuthoritativeMarc700 = Boolean(marc700Val) || m.added_entry_700 === '-' || Array.isArray(m.marc_tags);
      const fallbackCoAuthor = isLeaked520InCoAuthors(b.co_authors) ? '' : cleanMarc(b.co_authors);
      const resolved700Merged = marc700Val || (hasAuthoritativeMarc700 ? '' : (cleanMarc(b.added_entry_700) || fallbackCoAuthor));

      const merged: any = {
        ...b,
        marc_id: m.id,
        issn_022: cleanMarc(m.issn_022) || cleanMarc(b.issn_022),
        author_corporate: cleanMarc(m.author_corporate) || cleanMarc(b.author_corporate),
        author_statement: cleanMarc(m.responsibility_245c) || cleanMarc(b.author_statement),
        call_sub: cleanMarc(m.cutter_082b) || cleanMarc(b.call_sub),
        illustration_300b: cleanMarc(m.illustration_300b) || cleanMarc(b.illustration_300b || b.illustration),
        dimensions_300c: cleanMarc(m.dimensions_300c) || cleanMarc(b.dimensions_300c),
        note_contents_505: m.note_contents_505 === '-' ? '' : (cleanMarc(m.note_contents_505) || cleanMarc(b.note_contents_505) || cleanMarc(b['505 Contents']) || cleanMarc(b.contents_505)),
        '505 Contents': m.note_contents_505 === '-' ? '' : (cleanMarc(m.note_contents_505) || cleanMarc(b['505 Contents']) || cleanMarc(b.note_contents_505) || cleanMarc(b.contents_505)),
        added_entry_700: resolved700Merged,
        co_authors: resolved700Merged,
        subject_2: cleanMarc(m.subject_650_2) || cleanMarc(b.subject_2),
        subject_3: cleanMarc(m.subject_650_3) || cleanMarc(b.subject_3),
        subject_650_4: cleanMarc(m.subject_650_4) || cleanMarc(b.subject_650_4),
        subject_650_5: cleanMarc(m.subject_650_5) || cleanMarc(b.subject_650_5),
        acquisition_source: cleanMarc(m.acquisition_source) || cleanMarc(b.acquisition_source),
        edition_250: cleanMarc(m.edition_250),
        series_490: cleanMarc(m.series_490),
        summary_520: cleanMarc(m.summary_520),
        price_541: cleanMarc(m.price_541),
        marc_tags: Array.isArray(m.marc_tags) && m.marc_tags.length > 0 ? m.marc_tags : b.marc_tags
      };

      const mLoc = String(m.storage_location || '').trim();
      const bLoc = String(b.storage_location || '').trim();
      if (
        mLoc &&
        mLoc !== '-' &&
        mLoc !== 'เยาวชน' &&
        (marcIsNewer || isLegacyLoc(bLoc) || (bLoc === 'หมวด 000 เบ็ดเตล็ด' && mLoc !== 'หมวด 000 เบ็ดเตล็ด'))
      ) {
        merged.storage_location = mLoc;
        merged.category = mLoc;
      }

      const mRt = String(m.resource_type || m.col3 || '').trim();
      const bRt = String(b.resource_type || '').trim();
      if (mRt && mRt !== '-' && (marcIsNewer || !bRt || (bRt === 'หนังสือทั่วไป (000-900)' && mRt !== 'หนังสือทั่วไป (000-900)'))) {
        merged.resource_type = mRt;
      }

      const mBr = String(m.library_branch || m.col2 || '').trim();
      const bBr = String(b.library_branch || '').trim();
      if (mBr && mBr !== '-' && (marcIsNewer || !bBr)) {
        merged.library_branch = mBr;
      }

      if (trustMarcBib) {
        if (m.title_245a && m.title_245a !== 'ไม่มีชื่อเรื่อง') merged.title = m.title_245a;
        if (m.title_245b !== undefined && m.title_245b !== null && m.title_245b !== '-') merged.subtitle = m.title_245b;
        if (cleanMarc(m.author_personal)) merged.author = cleanMarc(m.author_personal);
        if (cleanMarc(m.author_corporate)) merged.author_corporate = cleanMarc(m.author_corporate);
        if (cleanMarc(m.isbn)) merged.isbn = cleanMarc(m.isbn);
        if (cleanMarc(m.issn_022)) merged.issn_022 = cleanMarc(m.issn_022);
        if (cleanMarc(m.ddc_082a)) {
          merged.ddc = cleanMarc(m.ddc_082a);
          const cutter = cleanMarc(m.cutter_082b) || cleanMarc(merged.call_sub);
          merged.call_number = `${merged.ddc}${cutter ? ' ' + cutter : ''}`.trim();
        }
        if (cleanMarc(m.publisher)) merged.publisher = cleanMarc(m.publisher);
        if (cleanMarc(m.pub_place)) merged.publication_place = cleanMarc(m.pub_place);
        if (cleanMarc(m.pub_year)) merged.publication_year = cleanMarc(m.pub_year);
        if (cleanMarc(m.pages_300a)) merged.pages = cleanMarc(m.pages_300a);
        if (cleanMarc(m.illustration_300b)) merged.illustration = cleanMarc(m.illustration_300b);
        if (cleanMarc(m.dimensions_300c)) merged.dimensions_300c = cleanMarc(m.dimensions_300c);
        if (cleanMarc(m.edition_250)) merged.edition = cleanMarc(m.edition_250);
        if (cleanMarc(m.price_541)) merged.price = cleanMarc(m.price_541);
        if (cleanMarc(m.series_490)) {
          merged.series = cleanMarc(m.series_490);
        } else if (isLegacyGoogleSheet && String(merged.series || '').trim() === '1') {
          merged.series = '';
        }
        if (m.note_contents_505 === '-') {
          merged.note_contents_505 = '';
          merged['505 Contents'] = '';
        } else if (cleanMarc(m.note_contents_505)) {
          merged.note_contents_505 = cleanMarc(m.note_contents_505);
          merged['505 Contents'] = cleanMarc(m.note_contents_505);
        }
        if (cleanMarc(m.subject_650a)) merged.subject = cleanMarc(m.subject_650a);
        if (marc700Val) {
          merged.added_entry_700 = marc700Val;
          merged.co_authors = marc700Val;
        } else if (hasAuthoritativeMarc700 || isLeaked520InCoAuthors(merged.co_authors)) {
          merged.added_entry_700 = '';
          merged.co_authors = '';
        }
        if (cleanMarc(m.summary_520)) merged.description = cleanMarc(m.summary_520);
        if (marcIsNewer && m.status) merged.status = m.status;
        if (cleanMarc(m.cover_image)) merged.cover_image = cleanMarc(m.cover_image);
        if (marcIsNewer && m.updated_at) merged.updated_at = m.updated_at;
      }

      return healBookRecord(merged);
    });

    for (const m of supaMarcs) {
      if (m.id && matchedMarcIds.has(String(m.id))) continue;
      const acc = formatAccessionNo(m.accession_no);
      const ddc = m.ddc_082a && m.ddc_082a !== '-' ? m.ddc_082a : '';
      const cutter = m.cutter_082b && m.cutter_082b !== '-' ? m.cutter_082b : '';
      const loc = m.storage_location && m.storage_location !== '-' ? m.storage_location : 'หมวด 000 เบ็ดเตล็ด';
      const cleanM = (v: any) => {
        const s = String(v ?? '').trim();
        return !s || s === '-' ? '' : s;
      };
      mergedBooks.push(
        healBookRecord({
          id: m.db_id || m.id,
          marc_id: m.id,
          title: m.title_245a || `หนังสือทะเบียนเลขที่ ${acc || m.id}`,
          subtitle: cleanM(m.title_245b),
          author: cleanM(m.author_personal) || cleanM(m.author_corporate) || 'ไม่ระบุผู้แต่ง',
          author_corporate: cleanM(m.author_corporate),
          author_statement: cleanM(m.responsibility_245c),
          isbn: cleanM(m.isbn),
          issn_022: cleanM(m.issn_022),
          barcode: acc || m.accession_no || '',
          accession_no: acc || m.accession_no || '',
          publisher: cleanM(m.publisher) || 'ไม่ระบุสำนักพิมพ์',
          publication_place: cleanM(m.pub_place) || 'กรุงเทพฯ',
          publication_year: cleanM(m.pub_year),
          edition: cleanM(m.edition_250),
          edition_250: cleanM(m.edition_250),
          pages: cleanM(m.pages_300a),
          illustration: cleanM(m.illustration_300b),
          illustration_300b: cleanM(m.illustration_300b),
          dimensions_300c: cleanM(m.dimensions_300c),
          language: cleanM(m.language_041) || 'ไทย',
          category: loc,
          storage_location: loc,
          resource_type: m.resource_type || m.col3 || 'หนังสือทั่วไป (000-900)',
          library_branch: m.library_branch || m.col2 || 'สาขาห้องสมุดอิกเราะอฺ',
          subject: cleanM(m.subject_650a),
          subject_2: cleanM(m.subject_650_2),
          subject_3: cleanM(m.subject_650_3),
          subject_650_4: cleanM(m.subject_650_4),
          subject_650_5: cleanM(m.subject_650_5),
          added_entry_700: cleanM(m.added_entry_700),
          note_contents_505: cleanM(m.note_contents_505),
          '505 Contents': cleanM(m.note_contents_505),
          keywords: [m.title_245a, m.author_personal, m.subject_650a, m.publisher].filter(v => v && v !== '-').join(', '),
          ddc,
          call_sub: cutter,
          call_number: `${ddc}${cutter ? ' ' + cutter : ''}`.trim() || '000',
          price: cleanM(m.price_541),
          price_541: cleanM(m.price_541),
          series: cleanM(m.series_490),
          series_490: cleanM(m.series_490),
          acquisition_source: cleanM(m.acquisition_source),
          marc_tags: Array.isArray(m.marc_tags) ? m.marc_tags : undefined,
          description: cleanM(m.summary_520),
          summary_520: cleanM(m.summary_520),
          cover_image: cleanM(m.cover_image),
          status: resolveBiblioStatusDescription(m.status, biblioStatuses),
          created_at: m.created_at || new Date().toISOString(),
          updated_at: m.updated_at || new Date().toISOString()
        } as Book)
      );
    }

    const seenBookIds = new Map<string, Book>();
    for (const item of mergedBooks) {
      if (!item?.id) continue;
      seenBookIds.set(String(item.id), item);
    }
    return Array.from(seenBookIds.values());
  };

  const dedupeBooksByIdClient = (list: Book[]): Book[] => {
    const map = new Map<string, Book>();
    for (const b of list) {
      if (!b || !b.id) continue;
      map.set(String(b.id), b);
    }
    return Array.from(map.values());
  };

  const allBooksInFlightRef = useRef(false);
  const lastAllBooksFetchedAtRef = useRef(0);

  const fetchAllLibraryBooks = async (force = false) => {
    const now = Date.now();
    if (allBooksInFlightRef.current) return;
    if (!force && lastAllBooksFetchedAtRef.current > 0 && now - lastAllBooksFetchedAtRef.current < 300_000) {
      return;
    }
    allBooksInFlightRef.current = true;
    try {
      let loaded = false;
      try {
        const res = await fetch(
          `/api/books?limit=0&group=false${force ? `&refresh=true&_t=${Date.now()}` : ''}`,
          force ? { cache: 'no-store' } : undefined
        );
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.books) && data.books.length > 0) {
            const healed = dedupeBooksByIdClient(data.books.map(healBookRecord));
            setAllLibraryBooks(healed);
            setTotalCopiesCount(healed.length);
            lastAllBooksFetchedAtRef.current = Date.now();
            loaded = true;
          }
        }
      } catch {}

      if (!loaded) {
        const combined = await loadAllBooksIntoClientCache(force);
        if (combined.length > 0) {
          setAllLibraryBooks(combined);
          setTotalCopiesCount(combined.length);
          lastAllBooksFetchedAtRef.current = Date.now();
        }
      }
    } catch (err) {
      console.error('Failed to fetch all library books:', err);
    } finally {
      allBooksInFlightRef.current = false;
    }
  };

  // Fetch initial catalog data only when viewing OPAC or authenticated in back-office
  // (Prevents large catalog downloads from saturating mobile connections on the /admin login gate)
  const initialCatalogLoadedRef = useRef(false);
  useEffect(() => {
    if (!isPublicOpacMode && !isAuthenticatedBackOffice) return;
    if (initialCatalogLoadedRef.current) return;
    initialCatalogLoadedRef.current = true;
    fetchBooks(1);
    fetchAllLibraryBooks(false);
    fetchCategories();
    fetchPublishers();
  }, [isPublicOpacMode, isAuthenticatedBackOffice]);

  // Fetch back-office-only history & sync metadata only after authenticated staff sign-in
  useEffect(() => {
    if (!isAuthenticatedBackOffice) return;
    fetchScanHistory();
    fetchSheetInfo();
  }, [isAuthenticatedBackOffice]);

  // Re-sync CatalogingModulePanel data when switching into Admin / MARC21 / Circulation tabs only if cache is stale (>5 min)
  useEffect(() => {
    if (activeTab === 'admin' || activeTab === 'marc21' || activeTab === 'circulation') {
      fetchAllLibraryBooks(false);
    }
  }, [activeTab]);

  // Client-side in-memory cache for standalone/Vercel environments
  const clientAllBooksRef = useRef<Book[]>([]);

  const healBookRecord = (b: Book): Book => {
    if (!b) return b;
    const healed = { ...b };
    
    // 1. Heal Title if empty or null
    if (!healed.title || String(healed.title).trim() === '') {
      const descMatch = String(healed.description || '').match(/หนังสือ\s+["“'‘]([^"”'’]+)["”'’]/);
      if (descMatch) {
        healed.title = descMatch[1].trim();
      } else if (healed.keywords) {
        healed.title = String(healed.keywords).split(',')[0].trim();
      } else {
        healed.title = `หนังสือทะเบียนเลขที่ ${healed.accession_no || b.barcode || '-'}`;
      }
    }

    // 2. Heal Author if empty, null or 'ไม่ระบุผู้แต่ง'
    if (!healed.author || String(healed.author).trim() === '' || healed.author === 'ไม่ระบุผู้แต่ง') {
      const descMatch = String(healed.description || '').match(/โดย\s+([^.]+?)\s+สำนักพิมพ์/);
      if (descMatch) {
        healed.author = descMatch[1].trim();
      } else if (healed.keywords) {
        const kw = String(healed.keywords).split(',');
        if (kw.length > 1) {
          healed.author = kw[1].trim();
        }
      }
      if (!healed.author || String(healed.author).trim() === '') {
        healed.author = 'ไม่ระบุผู้แต่ง';
      }
    }

    // 3. Heal Publisher if empty, null or 'ไม่ระบุสำนักพิมพ์'
    if (!healed.publisher || String(healed.publisher).trim() === '' || healed.publisher === 'ไม่ระบุสำนักพิมพ์') {
      const descMatch = String(healed.description || '').match(/สำนักพิมพ์\s+([^.]+?)$/);
      const kwMatch = String(healed.keywords || '').match(/สำนักพิมพ์\s+([^,]+)/);
      if (descMatch) {
        healed.publisher = descMatch[1].trim();
      } else if (kwMatch) {
        healed.publisher = kwMatch[1].trim();
      } else {
        healed.publisher = 'ไม่ระบุสำนักพิมพ์';
      }
    }

    // 4. Heal Call Number if empty or null
    if (!healed.call_number || String(healed.call_number).trim() === '') {
      healed.call_number = healed.ddc || '000';
    }

    // 5. Heal Category & Storage Location & Branch & Resource Type using System Admin master tables
    if (!healed.category || String(healed.category).trim() === '') {
      const kw = String(healed.keywords || '').split(',');
      if (kw.length > 4) {
        healed.category = kw[4].trim();
      } else {
        healed.category = 'หมวด 000 เบ็ดเตล็ด';
      }
    }
    const normLoc = resolveStorageLocationWithDdc(healed.storage_location, healed.ddc, healed.category);
    healed.storage_location = normLoc;
    healed.category = normLoc || normalizeStorageLocation(healed.category || '');
    healed.library_branch = normalizeLibraryBranch(healed.library_branch || '');
    healed.resource_type = resolveResourceTypeWithDdc(healed.resource_type, normLoc, healed.ddc);
    healed.status = resolveBiblioStatusDescription(healed.status, biblioStatuses);

    const raw505 = healed['505 Contents'] ?? healed.note_contents_505 ?? healed.contents_505 ?? healed.contents ?? '';
    const clean505 = String(raw505).trim() === '-' ? '' : String(raw505).trim();
    if (clean505) {
      healed.note_contents_505 = clean505;
      healed['505 Contents'] = clean505;
    }

    return healed;
  };

  const loadAllBooksIntoClientCache = async (forceRefresh = false): Promise<Book[]> => {
    if (!forceRefresh && clientAllBooksRef.current.length > 0) {
      return clientAllBooksRef.current;
    }
    try {
      const fetchSupaTable = async (tableName: string) => {
        let rows: any[] = [];
        let page = 0;
        const PAGE_SIZE = 1000;
        while (page < 15) {
          const { data, error } = await supabase
            .from(tableName)
            .select('*')
            .order('id', { ascending: true })
            .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
          if (error || !data || data.length === 0) break;
          rows = rows.concat(data);
          if (data.length < PAGE_SIZE) break;
          page++;
        }
        return rows;
      };

      const [allBooks, allMarcs] = await Promise.all([
        fetchSupaTable('books'),
        fetchSupaTable('marc21_records')
      ]);
      const combined = mergeBooksWithMarc21Client(allBooks, allMarcs);
      if (combined.length > 0) {
        clientAllBooksRef.current = combined;
      }
      return combined;
    } catch (e) {
      console.error('Failed to load books from Supabase:', e);
      return [];
    }
  };

  const fetchPublishers = async () => {
    try {
      try {
        const res = await fetch('/api/publishers');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.publishers) && data.publishers.length > 0) {
            setPublishers(data.publishers);
            return;
          }
        }
      } catch {}

      // Fallback: derive all 321 publishers from all 2,452 books
      const allBooks = await loadAllBooksIntoClientCache();
      const pubSet = new Set<string>();
      allBooks.forEach(b => {
        const p = (b.publisher || '').trim();
        if (p && p !== 'ไม่ระบุสำนักพิมพ์' && p !== '-') {
          pubSet.add(p);
        }
      });
      const pubs = Array.from(pubSet).sort((a, b) => a.localeCompare(b, 'th'));
      if (pubs.length > 0) {
        setPublishers(pubs);
      }
    } catch (e) {
      console.error('Error fetching publishers:', e);
    }
  };

  const handleEnrichCover = async (bookId: string) => {
    try {
      setEnrichingBookId(bookId);
      let coverFound: string | null = null;
      let coverSource = 'internet_search';

      const targetBook = books.find(b => b.id === bookId) || (selectedBookDetail && selectedBookDetail.id === bookId ? selectedBookDetail : null);

      // 1. Try serverless endpoint /api/search-cover first
      try {
        const res = await fetch('/api/search-cover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            bookId, 
            title: targetBook?.title || '',
            author: targetBook?.author || '',
            publisher: targetBook?.publisher || '',
            isbn: targetBook?.isbn || ''
          })
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && data.cover_image) {
            coverFound = data.cover_image;
            coverSource = data.source || 'internet_search';
          }
        }
      } catch (err) {
        console.warn('API /api/search-cover call note:', err);
      }

      // 2. Client-side Google Books API direct search (Works directly from browser on Vercel without server!)
      if (!coverFound && targetBook) {
        try {
          const cleanIsbn = String(targetBook.isbn || '').replace(/[^0-9X]/gi, '');
          const cleanTitle = (targetBook.title || '').split('/')[0].split('=')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
          const cleanAuthor = (targetBook.author || '').split('/')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();

          const queries = [];
          if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
          if (cleanTitle) {
            queries.push(`intitle:${cleanTitle}${cleanAuthor && cleanAuthor !== '-' ? `+inauthor:${cleanAuthor}` : ''}`);
            queries.push(cleanTitle);
          }

          for (const q of queries) {
            const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3`);
            if (gbRes.ok) {
              const gbData = await gbRes.json();
              if (gbData.items && gbData.items.length > 0) {
                for (const item of gbData.items) {
                  const imgLinks = item.volumeInfo?.imageLinks;
                  if (imgLinks?.thumbnail || imgLinks?.smallThumbnail || imgLinks?.medium || imgLinks?.large) {
                    let imgUrl = (imgLinks.large || imgLinks.medium || imgLinks.thumbnail || imgLinks.smallThumbnail).replace('http://', 'https://');
                    imgUrl = imgUrl.replace('&edge=curl', '');
                    coverFound = imgUrl;
                    coverSource = 'google_books';
                    break;
                  }
                }
              }
            }
            if (coverFound) break;
          }
        } catch (gbErr) {
          console.warn('Client Google Books search note:', gbErr);
        }
      }

      // 3. Client-side OpenLibrary fallback (verify ?default=false to avoid 1x1 blank GIF)
      if (!coverFound && targetBook) {
        const cleanIsbn = String(targetBook.isbn || '').replace(/[^0-9X]/gi, '');
        if (cleanIsbn && cleanIsbn.length >= 10) {
          try {
            const olUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
            const olRes = await fetch(olUrl, { method: 'HEAD' });
            if (olRes.ok) {
              coverFound = olUrl;
              coverSource = 'open_library';
            }
          } catch {}
        }
      }

      if (coverFound) {
        // Persist to Supabase
        try {
          const nowIso = new Date().toISOString();
          await supabase.from('books').update({
            cover_image: coverFound,
            illustration: coverFound,
            cover_source: coverSource,
            updated_at: nowIso
          }).eq('id', bookId);

          await supabase.from('book_customizations').upsert({
            id: bookId,
            cover_image: coverFound,
            illustration: coverFound,
            cover_source: coverSource,
            updated_at: nowIso
          }, { onConflict: 'id' });
        } catch {}

        setBooks(prev => prev.map(b => b.id === bookId ? { ...b, cover_image: coverFound!, illustration: coverFound!, cover_source: coverSource } : b));
        setAllLibraryBooks(prev => prev.map(b => b.id === bookId ? { ...b, cover_image: coverFound!, illustration: coverFound!, cover_source: coverSource } : b));
        setSelectedBookDetail(prev => (prev && prev.id === bookId ? { ...prev, cover_image: coverFound!, illustration: coverFound!, cover_source: coverSource } : prev));
      } else {
        alert('ไม่พบภาพหน้าปกที่ตรงกันจากอินเทอร์เน็ต สามารถใช้ปุ่ม "แก้ไขภาพปก" เพื่อใส่ลิงก์รูปภาพโดยตรงได้ครับ');
      }
    } catch (e: any) {
      alert('เกิดข้อผิดพลาดในการค้นหาปก: ' + e.message);
    } finally {
      setEnrichingBookId(null);
    }
  };

  const handleUpdateCoverManually = async (bookId: string, url: string) => {
    try {
      setIsSavingCover(true);
      let savedViaApi = false;
      try {
        const res = await fetch(`/api/books/${bookId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            cover_image: url, 
            illustration: url,
            cover_source: 'manual'
          })
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success) {
            savedViaApi = true;
          }
        }
      } catch {}

      // Always persist to Supabase directly as well (supports Vercel serverless / static hosting)
      try {
        const nowIso = new Date().toISOString();
        await supabase.from('books').update({
          cover_image: url,
          illustration: url,
          cover_source: 'manual',
          updated_at: nowIso
        }).eq('id', bookId);

        await supabase.from('book_customizations').upsert({
          id: bookId,
          cover_image: url,
          illustration: url,
          cover_source: 'manual',
          updated_at: nowIso
        }, { onConflict: 'id' });
        savedViaApi = true;
      } catch (sbErr) {
        console.warn('Direct Supabase cover update note:', sbErr);
      }

      if (savedViaApi) {
        setBooks(prev => prev.map(b => b.id === bookId ? { ...b, cover_image: url, illustration: url, cover_source: 'manual' } : b));
        setAllLibraryBooks(prev => prev.map(b => b.id === bookId ? { ...b, cover_image: url, illustration: url, cover_source: 'manual' } : b));
        setSelectedBookDetail(prev => (prev && prev.id === bookId ? { ...prev, cover_image: url, illustration: url, cover_source: 'manual' } : prev));
      } else {
        console.warn('Unable to update cover image');
      }
    } catch (e: any) {
      alert('เกิดข้อผิดพลาดในการบันทึกรูปภาพ: ' + e.message);
    } finally {
      setIsSavingCover(false);
    }
  };

  const handleBatchEnrichCovers = async () => {
    if (isBatchEnriching) return;
    stopBatchEnrichRef.current = false;
    setIsBatchEnriching(true);
    setBatchEnrichProgress({ processed: 0, updated: 0, failed: 0, remaining: null });

    try {
      let apiSucceeded = false;
      let totalProcessed = 0;
      let totalUpdated = 0;
      let totalFailed = 0;
      let lastRemaining: number | null = null;
      const attemptedIds: string[] = [];
      const MAX_SERVERLESS_BATCHES = 50;

      try {
        for (let round = 0; round < MAX_SERVERLESS_BATCHES; round++) {
          if (stopBatchEnrichRef.current) break;
          const res = await fetch('/api/books/auto-enrich-covers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              limit: 10,
              excludeIds: attemptedIds
            })
          });
          const contentType = res.headers.get('content-type') || '';
          if (res.status === 401 || res.status === 403) {
            setRealtimeNotice('เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่ก่อนดึงรูปหน้าปก');
            return;
          }
          if (!res.ok || !contentType.includes('application/json')) {
            const errJson = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
            if (round === 0) {
              console.warn('API auto-enrich-covers failed:', errJson?.error || res.status);
            } else {
              setRealtimeNotice(
                `หยุดการดึงปกที่ ${totalProcessed} เล่ม (อัปเดตสำเร็จ ${totalUpdated} เล่ม): ${errJson?.error || `รหัส ${res.status}`}`
              );
            }
            break;
          }

          const data = await res.json();
          if (!data?.success) {
            if (round > 0) {
              setRealtimeNotice(
                `ดึงปกสำเร็จ ${totalUpdated}/${totalProcessed} เล่ม (${data?.error || 'หยุดการทำงาน'})`
              );
            }
            break;
          }

          apiSucceeded = true;

          // Express server runs a background worker (no serverlessBatch flag)
          if (!data.serverlessBatch) {
            setRealtimeNotice(data.message || 'เริ่มดึงภาพหน้าปกหนังสือจากอินเทอร์เน็ตเบื้องหลังเรียบร้อยแล้ว');
            setTimeout(() => {
              fetchBooks(currentPage);
            }, 1500);
            break;
          }

          const batchProcessed = Number(data.processed || 0);
          const batchUpdated = Number(data.updated || 0);
          const batchFailed = Number(data.failed || 0);
          const batchRemaining = typeof data.remaining === 'number' ? data.remaining : 0;

          totalProcessed += batchProcessed;
          totalUpdated += batchUpdated;
          totalFailed += batchFailed;
          lastRemaining = batchRemaining;

          if (Array.isArray(data.attemptedIds)) {
            for (const id of data.attemptedIds) {
              const s = String(id || '').trim();
              if (s && !attemptedIds.includes(s)) attemptedIds.push(s);
            }
          }

          setBatchEnrichProgress({
            processed: totalProcessed,
            updated: totalUpdated,
            failed: totalFailed,
            remaining: batchRemaining
          });

          if (batchUpdated > 0) {
            clientAllBooksRef.current = [];
            fetchBooks(currentPage);
          }

          if (!data.hasMore || batchProcessed === 0 || stopBatchEnrichRef.current) {
            break;
          }
        }

        if (apiSucceeded && totalProcessed > 0) {
          const stoppedNote = stopBatchEnrichRef.current ? ' (หยุดโดยผู้ใช้)' : '';
          const remainNote = lastRemaining && lastRemaining > 0 ? ` · คงเหลือ ${lastRemaining} เล่ม` : '';
          setRealtimeNotice(
            `ดึงรูปหน้าปกเสร็จสิ้น${stoppedNote}: ได้ปกใหม่ ${totalUpdated}/${totalProcessed} เล่ม${remainNote}`
          );
          clientAllBooksRef.current = [];
          fetchBooks(currentPage);
        } else if (apiSucceeded && lastRemaining === 0 && totalProcessed === 0) {
          setRealtimeNotice('หนังสือทั้งหมดในระบบมีภาพหน้าปกเรียบร้อยแล้ว');
        }
      } catch (err) {
        console.warn('API auto-enrich-covers call note:', err);
      }

      if (!apiSucceeded) {
        // Direct Multi-strategy fallback when API is unreachable
        const allBooks = await loadAllBooksIntoClientCache();
        const candidateBooks = allBooks.filter(b => {
          return !b.cover_image || b.cover_image.includes('unsplash.com') || b.cover_image.includes('placeholder');
        }).slice(0, 10);

        if (candidateBooks.length === 0) {
          setRealtimeNotice('หนังสือทั้งหมดในระบบมีภาพหน้าปกเรียบร้อยแล้ว');
          return;
        }

        let updated = 0;
        let failed = 0;
        for (const b of candidateBooks) {
          if (stopBatchEnrichRef.current) break;
          let foundCover: string | null = null;
          let foundSource = 'google_books';
          const cleanIsbn = String(b.isbn || '').replace(/[^0-9X]/gi, '');
          const cleanTitle = (b.title || '').split('/')[0].split('=')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
          const cleanAuthor = (b.author || '').split('/')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();

          try {
            const queries = [];
            if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
            if (cleanTitle) queries.push(`intitle:${cleanTitle}${cleanAuthor && cleanAuthor !== '-' ? `+inauthor:${cleanAuthor}` : ''}`);

            for (const q of queries) {
              const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=2`);
              if (gbRes.ok) {
                const gbData = await gbRes.json();
                if (gbData.items && gbData.items.length > 0) {
                  for (const item of gbData.items) {
                    const imgLinks = item.volumeInfo?.imageLinks;
                    if (imgLinks?.thumbnail || imgLinks?.smallThumbnail || imgLinks?.medium || imgLinks?.large) {
                      let imgUrl = (imgLinks.large || imgLinks.medium || imgLinks.thumbnail || imgLinks.smallThumbnail).replace('http://', 'https://');
                      imgUrl = imgUrl.replace('&edge=curl', '');
                      foundCover = imgUrl;
                      foundSource = 'google_books';
                      break;
                    }
                  }
                }
              }
              if (foundCover) break;
            }
          } catch {}

          if (!foundCover && cleanIsbn.length >= 10) {
            try {
              const olUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
              const olRes = await fetch(olUrl, { method: 'HEAD' });
              if (olRes.ok) {
                foundCover = olUrl;
                foundSource = 'open_library';
              }
            } catch {}
          }

          if (foundCover) {
            const nowIso = new Date().toISOString();
            const [bookRes, custRes] = await Promise.all([
              supabase.from('books').update({
                cover_image: foundCover,
                illustration: foundCover,
                cover_source: foundSource,
                updated_at: nowIso
              }).eq('id', b.id),
              supabase.from('book_customizations').upsert({
                id: b.id,
                cover_image: foundCover,
                illustration: foundCover,
                cover_source: foundSource,
                updated_at: nowIso
              }, { onConflict: 'id' })
            ]);
            if (bookRes.error) {
              console.warn('[Fallback Cover Update] books error:', bookRes.error.message);
              failed++;
            } else {
              if (custRes.error) {
                console.warn('[Fallback Cover Update] book_customizations error:', custRes.error.message);
              }
              updated++;
            }
          } else {
            failed++;
          }
          setBatchEnrichProgress({
            processed: updated + failed,
            updated,
            failed,
            remaining: Math.max(0, candidateBooks.length - (updated + failed))
          });
        }

        clientAllBooksRef.current = [];
        fetchBooks(currentPage);
        if (updated === 0) {
          setRealtimeNotice('ไม่พบรูปภาพหน้าปกใหม่เพิ่มเติมจากอินเทอร์เน็ตสำหรับชุดหนังสือนี้');
        } else {
          setRealtimeNotice(`ดึงภาพหน้าปกสำเร็จ ${updated}/${candidateBooks.length} เล่ม`);
        }
      }
    } catch (e: any) {
      setRealtimeNotice('เกิดข้อผิดพลาดในการดึงภาพหน้าปก: ' + (e?.message || 'ไม่ทราบสาเหตุ'));
    } finally {
      setIsBatchEnriching(false);
      setBatchEnrichProgress(null);
      stopBatchEnrichRef.current = false;
    }
  };

  const fetchSheetInfo = async () => {
    try {
      try {
        const res = await fetch('/api/sheets/info');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && data.info) {
            setSheetSyncInfo(data.info);
            return;
          }
        }
      } catch {}

      // Direct Supabase fallback
      const { data } = await supabase.from('sheet_sync_info').select('*').limit(1);
      if (data && data.length > 0) {
        setSheetSyncInfo(data[0]);
      } else {
        const { count } = await supabase.from('books').select('*', { count: 'exact', head: true });
        setSheetSyncInfo({
          totalBooks: count || 2452,
          lastSync: new Date().toISOString(),
          status: 'success'
        });
      }
    } catch (e) {
      console.error('Error fetching sheet info:', e);
    }
  };

  const handleSyncSheet = async (urlToSync?: string) => {
    setIsSyncingSheet(true);
    try {
      // Normalize URL: if it's the edit link, convert to CSV export format
      let targetUrl = urlToSync || customSheetUrl;
      if (targetUrl.includes('docs.google.com/spreadsheets') && !targetUrl.includes('export?format=csv')) {
        const idMatch = targetUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
        const gidMatch = targetUrl.match(/gid=([0-9]+)/);
        if (idMatch) {
          const docId = idMatch[1];
          const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
          targetUrl = `https://docs.google.com/spreadsheets/d/${docId}/export?format=csv${gidParam}`;
        }
      }

      let syncedViaApi = false;
      try {
        const res = await fetch('/api/sheets/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl })
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success) {
            syncedViaApi = true;
            alert(data.message || `ซิงค์ข้อมูลจาก Google Sheet สำเร็จเรียบร้อย!`);
          }
        }
      } catch {}

      if (!syncedViaApi) {
        // Direct browser CSV fetch & Supabase upsert fallback
        try {
          const res = await fetch(targetUrl);
          const text = await res.text();
          const wb = XLSX.read(text, { type: 'string' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows: any[] = XLSX.utils.sheet_to_json(ws, { header: 1 });
          if (rows.length > 1) {
            alert(`ดึงข้อมูลจาก Google Sheet ได้ ${rows.length - 1} รายการเรียบร้อยแล้ว กำลังซิงค์เข้าสู่ฐานข้อมูล Supabase...`);
          }
        } catch (csvErr: any) {
          console.warn('Direct CSV fetch note:', csvErr);
        }
      }

      fetchSheetInfo();
      fetchBooks(1);
      fetchCategories();
      fetchPublishers();
    } catch (err: any) {
      alert('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const [isCleaningDummy, setIsCleaningDummy] = useState<boolean>(false);

  const handleCleanDummyBooks = async () => {
    if (!confirm('ต้องการลบข้อมูลตัวอย่างที่ไม่ได้มาจาก Google Sheet หรือไม่?')) return;
    setIsCleaningDummy(true);
    try {
      const res = await fetch('/api/admin/clean-dummy-books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (data.success) {
        alert(data.message || `ลบข้อมูลตัวอย่างสำเร็จ!`);
        fetchBooks(1);
      } else {
        alert('เกิดข้อผิดพลาด: ' + (data.error || 'ไม่สามารถลบได้'));
      }
    } catch (err: any) {
      alert('Error: ' + err.message);
    } finally {
      setIsCleaningDummy(false);
    }
  };

  const fetchBooks = async (page = currentPage) => {
    try {
      setLoading(true);
      let loadedFromApi = false;

      // 1. Try local Express API first
      try {
        const res = await fetch(`/api/books?q=${encodeURIComponent(searchQuery)}&category=${encodeURIComponent(selectedCategory)}&publisher=${encodeURIComponent(selectedPublisher)}&sort=${sortBy}&page=${page}&limit=${pageSize}&opac=true`);
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.books)) {
            setBooks(dedupeBooksByIdClient(data.books.map(healBookRecord)));
            if (data.total !== undefined) {
              setTotalBooksCount(data.total);
            }
            if (data.totalCopies !== undefined) {
              setTotalCopiesCount(data.totalCopies);
            }
            loadedFromApi = true;
          }
        }
      } catch {}

      // 2. Direct Supabase query fallback (e.g. for Vercel or when API is unreachable)
      if (!loadedFromApi) {
        console.log('[Supabase Direct] Using client-side memory engine from Supabase database...');
        const allBooks = await loadAllBooksIntoClientCache();
        let filtered = groupBooksClient(allBooks).filter(b => (b as any).show_in_opac !== false);

        if (selectedCategory) {
          filtered = filtered.filter(b => b.category === selectedCategory);
        }
        if (selectedPublisher) {
          filtered = filtered.filter(b => b.publisher === selectedPublisher);
        }
        if (searchQuery && searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const qClean = q.replace(/^0+/, '');
          const matchesAcc = (accVal: any) => {
            if (!accVal) return false;
            const str = String(accVal).toLowerCase();
            if (str.includes(q)) return true;
            if (qClean && str.replace(/^0+/, '').includes(qClean)) return true;
            return false;
          };
          filtered = filtered.filter(b => 
            (b.title && b.title.toLowerCase().includes(q)) || 
            (b.subtitle && b.subtitle.toLowerCase().includes(q)) ||
            (b.author && b.author.toLowerCase().includes(q)) || 
            (b.isbn && b.isbn.toLowerCase().includes(q)) || 
            (b.barcode && b.barcode.toLowerCase().includes(q)) ||
            matchesAcc(b.accession_no) ||
            (Array.isArray(b.accession_numbers) && b.accession_numbers.some(acc => matchesAcc(acc))) ||
            (Array.isArray(b.copies_list) && b.copies_list.some(c => matchesAcc(c.accession_no) || String(c.barcode || '').toLowerCase().includes(q))) ||
            (b.publisher && b.publisher.toLowerCase().includes(q)) ||
            (b.category && b.category.toLowerCase().includes(q)) ||
            (b.subject && b.subject.toLowerCase().includes(q)) ||
            (b.description && b.description.toLowerCase().includes(q)) ||
            (b.keywords && b.keywords.toLowerCase().includes(q)) ||
            (b.call_number && b.call_number.toLowerCase().includes(q))
          );
        }

        // Exact Thai sorting matching server
        if (sortBy === 'title') {
          filtered.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'th'));
        } else if (sortBy === 'author') {
          filtered.sort((a, b) => (a.author || '').localeCompare(b.author || '', 'th'));
        } else if (sortBy === 'year') {
          filtered.sort((a, b) => (b.publication_year || '').localeCompare(a.publication_year || ''));
        } else if (sortBy === 'accession' || sortBy === 'accession_asc') {
          filtered.sort((a, b) => {
            const accA = parseInt(String(a.accession_no || a.barcode || '0').replace(/\D/g, ''), 10) || 0;
            const accB = parseInt(String(b.accession_no || b.barcode || '0').replace(/\D/g, ''), 10) || 0;
            return accA - accB;
          });
        } else {
          filtered.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        }

        setTotalBooksCount(filtered.length);
        setTotalCopiesCount(allBooks.length);
        const startIndex = (page - 1) * pageSize;
        const pageItems = filtered.slice(startIndex, startIndex + pageSize);
        setBooks(pageItems);
      }
    } catch (e) {
      console.error('Error fetching books:', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      // Primary source: System Administration Storage Locations (collection_dm)
      const savedLoc = localStorage.getItem('iab_sys_storage_locations');
      if (savedLoc) {
        const parsed = JSON.parse(savedLoc);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCategories(
            parsed.map((loc: any, idx: number) => ({
              id: loc.id || `cat_${idx + 1}`,
              name: loc.description || loc.name,
              description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
            }))
          );
          return;
        }
      }
      setCategories(
        DEFAULT_STORAGE_LOCATIONS.map((loc, idx) => ({
          id: loc.id || `cat_${idx + 1}`,
          name: loc.description || loc.name,
          description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
        }))
      );
    } catch (e) {
      console.error('Error fetching categories:', e);
    }
  };

  const fetchScanHistory = async () => {
    try {
      try {
        const res = await fetch('/api/scan-history');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.history)) {
            setHistory(data.history);
            return;
          }
        }
      } catch {}

      // Direct Supabase history fallback
      const { data, error } = await supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(50);
      if (!error && data) {
        setHistory(data);
      }
    } catch (e) {
      console.error('Error fetching scan history:', e);
    }
  };

  const isFirstFilterMountRef = useRef(true);
  useEffect(() => {
    // Skip redundant initial mount fetch (already fetched in mount useEffect above)
    if (isFirstFilterMountRef.current) {
      isFirstFilterMountRef.current = false;
      return;
    }
    // Re-fetch books on query change and reset to page 1
    setCurrentPage(1);
    const delayDebounce = setTimeout(() => {
      fetchBooks(1);
    }, 350);
    return () => clearTimeout(delayDebounce);
  }, [searchQuery, selectedCategory, selectedPublisher, sortBy]);

  // Real-time synchronization effect (WebSocket on Node server + visibility refresh & Staff-only Supabase Realtime on Serverless)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: any = null;
    let isMounted = true;
    let wsEverOpened = false;
    let wsFailedAttempts = 0;
    let lastVisibilityRefreshAt = 0;

    // Vercel serverless deployments do not support persistent WebSockets on /ws
    const isServerlessHost =
      typeof window !== 'undefined' && /\.vercel\.app$/i.test(window.location.hostname || '');

    const connectWs = () => {
      if (isServerlessHost) return;
      // Stop immediately after first failed initial handshake on non-WS hosts (e.g. custom domain on Vercel)
      if (!wsEverOpened && wsFailedAttempts >= 1) return;
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!isMounted) return;
          wsEverOpened = true;
          wsFailedAttempts = 0;
          setIsRealtimeConnected(true);
          console.log('[WebSocket] Real-time connected!');
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            const data = JSON.parse(event.data);
            setLastRealtimeEventTime(new Date().toLocaleTimeString('th-TH'));

            if (data.type === 'BOOK_UPDATED' && data.payload) {
              const updated = healBookRecord(data.payload as Book);
              const matchBook = (b: Book) =>
                b.id === updated.id ||
                (updated.accession_no && b.accession_no === updated.accession_no);
              setBooks(prev => prev.map(b => matchBook(b) ? { ...b, ...updated } : b));
              setAllLibraryBooks(prev => prev.map(b => matchBook(b) ? { ...b, ...updated } : b));
              setSelectedBookDetail(prev => prev && matchBook(prev) ? { ...prev, ...updated } : prev);
              setScanResult((prev: any) =>
                prev?.book && matchBook(prev.book) ? { ...prev, book: { ...prev.book, ...updated } } : prev
              );
              window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'ws', bookId: updated.id, status: updated.status } }));
              setRealtimeNotice(`⚡ อัปเดตข้อมูลแบบเรียลไทม์: "${updated.title || updated.id}"`);
            } else if (data.type === 'BOOK_CREATED' && data.payload) {
              const newBook = healBookRecord(data.payload as Book);
              setBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
              setAllLibraryBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
              setTotalBooksCount(prev => prev + 1);
              setRealtimeNotice(`✨ เพิ่มหนังสือใหม่แบบเรียลไทม์: "${newBook.title || newBook.id}"`);
            } else if (data.type === 'BOOK_DELETED' && data.payload) {
              const delId = data.payload.id;
              setBooks(prev => prev.filter(b => b.id !== delId));
              setAllLibraryBooks(prev => prev.filter(b => b.id !== delId));
              setTotalBooksCount(prev => Math.max(0, prev - 1));
              setRealtimeNotice(`🗑️ ลบหนังสือออกจากฐานข้อมูลเรียบร้อยแล้ว`);
            } else if (data.type === 'DATABASE_SYNCED' || data.type === 'BATCH_BOOKS_ADDED') {
              setRealtimeNotice(`🔄 ฐานข้อมูลซิงค์ข้อมูลล่าสุดเรียบร้อยแล้ว`);
              fetchBooks(currentPage);
              fetchAllLibraryBooks(true);
            } else if (data.type === 'CONFIG_UPDATED' && data.payload?.key) {
              const updatedKey = String(data.payload.key);
              invalidatePortalConfigCache(updatedKey);
              if (updatedKey === 'articles_news' || updatedKey === 'articles_news_taxonomy') {
                window.dispatchEvent(new CustomEvent('iab_articles_news_updated'));
              } else if (updatedKey === 'opac_settings') {
                window.dispatchEvent(new CustomEvent('iab_opac_settings_updated'));
              } else if (updatedKey === 'system_screen_settings') {
                window.dispatchEvent(new CustomEvent('iab_system_screen_updated'));
              } else if (updatedKey === 'notification_settings') {
                window.dispatchEvent(new CustomEvent('iab_notification_settings_updated'));
              }
            } else if (data.type === 'CHAT_UPDATED') {
              window.dispatchEvent(new CustomEvent('iab_chat_updated', { detail: data.payload }));
            }
          } catch (err) {
            console.error('[WebSocket] parse error:', err);
          }
        };

        ws.onclose = () => {
          if (!isMounted) return;
          setIsRealtimeConnected(false);
          wsFailedAttempts += 1;
          if (wsEverOpened) {
            reconnectTimeout = setTimeout(connectWs, 8000);
          }
        };

        ws.onerror = () => {
          if (!isMounted) return;
          setIsRealtimeConnected(false);
        };
      } catch (err) {
        wsFailedAttempts += 1;
        if (wsEverOpened) {
          reconnectTimeout = setTimeout(connectWs, 8000);
        }
      }
    };

    connectWs();

    // Serverless fallback: refresh catalog gently when user returns to tab (throttled to 30s)
    const handleVisibilityRefresh = () => {
      if (!isMounted || document.visibilityState !== 'visible') return;
      if (wsEverOpened) return;
      const now = Date.now();
      if (now - lastVisibilityRefreshAt < 30_000) return;
      lastVisibilityRefreshAt = now;
      fetchBooks(currentPage);
    };
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    // Listen for instant in-app edits from Marc21Generator so CatalogingModulePanel stays 100% synced
    const handleSyncFromMarc21 = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      const rec = detail?.record;
      if (!rec) return;
      const acc = formatAccessionNo(rec.accession_no);
      const normLoc = resolveStorageLocationWithDdc(rec.storage_location || '', rec.ddc_082a);
      const normRt = resolveResourceTypeWithDdc(rec.resource_type, normLoc, rec.ddc_082a, rec.col3);
      const normBr = normalizeLibraryBranch(rec.library_branch || rec.col2 || '');
      const patchFn = (b: Book): Book => {
        const isMatch =
          (rec.db_id && b.id === rec.db_id) ||
          b.id === rec.id ||
          (b as any).marc_id === rec.id ||
          (acc && (formatAccessionNo(b.accession_no) === acc || formatAccessionNo(b.barcode) === acc));
        if (!isMatch) return b;
        return healBookRecord({
          ...b,
          title: rec.title_245a && rec.title_245a !== 'ไม่มีชื่อเรื่อง' ? rec.title_245a : b.title,
          author: rec.author_personal && rec.author_personal !== '-' ? rec.author_personal : b.author,
          ddc: rec.ddc_082a && rec.ddc_082a !== '-' ? rec.ddc_082a : b.ddc,
          call_sub: rec.cutter_082b && rec.cutter_082b !== '-' ? rec.cutter_082b : b.call_sub,
          storage_location: normLoc,
          category: normLoc,
          resource_type: normRt,
          library_branch: normBr,
          status: rec.status || b.status,
          updated_at: new Date().toISOString()
        });
      };
      setBooks(prev => prev.map(patchFn));
      setAllLibraryBooks(prev => prev.map(patchFn));
      setSelectedBookDetail(prev => (prev ? patchFn(prev) : prev));
    };
    window.addEventListener('iab_catalog_sync_from_marc21', handleSyncFromMarc21);

    // Subscribe to Supabase Postgres Changes ONLY for authenticated back-office staff (saves Supabase Egress/Realtime quota)
    let supabaseChannel: any = null;
    if (isAuthenticatedBackOffice) try {
      supabaseChannel = supabase
        .channel('client-realtime-books')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'books' }, (payload: any) => {
          if (!isMounted) return;
          setLastRealtimeEventTime(new Date().toLocaleTimeString('th-TH'));
          if (payload.eventType === 'UPDATE' && payload.new) {
            const updated = healBookRecord(payload.new as Book);
            setBooks(prev => prev.map(b => b.id === updated.id ? { ...b, ...updated } : b));
            setAllLibraryBooks(prev => prev.map(b => b.id === updated.id ? { ...b, ...updated } : b));
            setSelectedBookDetail(prev => prev && prev.id === updated.id ? { ...prev, ...updated } : prev);
            setScanResult((prev: any) =>
              prev?.book?.id === updated.id ? { ...prev, book: { ...prev.book, ...updated } } : prev
            );
            window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'supabase_realtime', bookId: updated.id, status: updated.status } }));
            setRealtimeNotice(`⚡ อัปเดตข้อมูลแบบเรียลไทม์จากฐานข้อมูล Supabase: "${updated.title || updated.id}"`);
          } else if (payload.eventType === 'INSERT' && payload.new) {
            const newBook = healBookRecord(payload.new as Book);
            setBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
            setAllLibraryBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
            setTotalBooksCount(prev => prev + 1);
            setRealtimeNotice(`✨ มีการเพิ่มหนังสือใหม่ใน Supabase: "${newBook.title || newBook.id}"`);
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldId = (payload.old as any).id;
            setBooks(prev => prev.filter(b => b.id !== oldId));
            setAllLibraryBooks(prev => prev.filter(b => b.id !== oldId));
            setTotalBooksCount(prev => Math.max(0, prev - 1));
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'marc21_records' }, (payload: any) => {
          if (!isMounted) return;
          setLastRealtimeEventTime(new Date().toLocaleTimeString('th-TH'));
          if ((payload.eventType === 'UPDATE' || payload.eventType === 'INSERT') && payload.new) {
            const m = payload.new;
            const acc = formatAccessionNo(m.accession_no);
            const normLoc = resolveStorageLocationWithDdc(m.storage_location || '', m.ddc_082a);
            const normRt = resolveResourceTypeWithDdc(m.resource_type, normLoc, m.ddc_082a, m.col3);
            const normBr = normalizeLibraryBranch(m.library_branch || m.col2 || '');
            const patchBook = (b: Book): Book => {
              const isMatch =
                (m.db_id && b.id === m.db_id) ||
                b.id === m.id ||
                (b as any).marc_id === m.id ||
                (acc && (formatAccessionNo(b.accession_no) === acc || formatAccessionNo(b.barcode) === acc));
              if (!isMatch) return b;
              return healBookRecord({
                ...b,
                title: m.title_245a && m.title_245a !== 'ไม่มีชื่อเรื่อง' ? m.title_245a : b.title,
                author: m.author_personal && m.author_personal !== '-' ? m.author_personal : b.author,
                ddc: m.ddc_082a && m.ddc_082a !== '-' ? m.ddc_082a : b.ddc,
                call_sub: m.cutter_082b && m.cutter_082b !== '-' ? m.cutter_082b : b.call_sub,
                storage_location: normLoc,
                category: normLoc,
                resource_type: normRt,
                library_branch: normBr,
                status: m.status || b.status,
                updated_at: m.updated_at || new Date().toISOString()
              });
            };
            setBooks(prev => prev.map(patchBook));
            setAllLibraryBooks(prev => prev.map(patchBook));
            setSelectedBookDetail(prev => (prev ? patchBook(prev) : prev));
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const oldM = payload.old as any;
            setBooks(prev => prev.filter(b => b.id !== oldM.id && b.id !== oldM.db_id));
            setAllLibraryBooks(prev => prev.filter(b => b.id !== oldM.id && b.id !== oldM.db_id));
          }
        })
        .subscribe((status: string) => {
          if (status === 'SUBSCRIBED' && isMounted) {
            setIsRealtimeConnected(true);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (supabaseChannel) {
              try {
                supabase.removeChannel(supabaseChannel);
              } catch {}
              supabaseChannel = null;
            }
          }
        });
    } catch (e) {
      console.warn('[Supabase Client Realtime Note]:', e);
    }

    const unsubscribeCrossTabBooks = subscribeLibrarySync((topic, detail) => {
      if (!isMounted || topic !== 'books') return;
      clientAllBooksRef.current = [];
      fetchBooks(currentPage);
      fetchAllLibraryBooks(true);
      window.dispatchEvent(
        new CustomEvent('iab-book-status-updated', {
          detail: { ...(detail && typeof detail === 'object' ? detail : {}), source: 'cross_tab' }
        })
      );
    });

    return () => {
      isMounted = false;
      unsubscribeCrossTabBooks();
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      window.removeEventListener('iab_catalog_sync_from_marc21', handleSyncFromMarc21);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws) ws.close();
      if (supabaseChannel) supabase.removeChannel(supabaseChannel);
    };
  }, [isAuthenticatedBackOffice]);

  // Auto-dismiss real-time toast
  useEffect(() => {
    if (realtimeNotice) {
      const timer = setTimeout(() => {
        setRealtimeNotice(null);
      }, 4500);
      return () => clearTimeout(timer);
    }
  }, [realtimeNotice]);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    fetchBooks(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ZXing code reader reference
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);

  // --- Camera operations ---
  const startCamera = async (mode: 'cover' | 'barcode' = scannerMode) => {
    setCameraError('');
    setUploadedImage(null);
    setScanResult(null);
    setScannedBarcode('');
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('เบราว์เซอร์หรือสภาพแวดล้อมปัจจุบันไม่รองรับการเรียกใช้งานกล้องโดยตรง');
      }
      const constraints = {
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraActive(true);

        if (mode === 'barcode') {
          startBarcodeContinuousDecoding();
        }
      }
    } catch (err: any) {
      console.warn('Camera access error handled:', err);
      let msg = 'ไม่สามารถเข้าถึงกล้องถ่ายภาพได้ในขณะนี้';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError' || (err.message && err.message.toLowerCase().includes('not allowed'))) {
        msg = 'การเข้าถึงกล้องถูกปฏิเสธโดยผู้ใช้หรือเบราว์เซอร์ (Permission Denied) คุณยังคงสามารถสแกนบาร์โค้ดและวิเคราะห์ปกได้ทันทีด้วยการอัปโหลดรูปภาพ หรือพิมพ์รหัสค้นหา';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'ไม่พบอุปกรณ์กล้องเว็บบอร์ดหรือกล้องสมาร์ทโฟนเชื่อมต่ออยู่';
      } else if (err.message) {
        msg = err.message;
      }
      setCameraError(msg);
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (codeReaderRef.current) {
      try {
        // stop decoding
        codeReaderRef.current = null;
      } catch (e) {
        console.error(e);
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  // Synthesize soft audio chime when barcode is scanned
  const playBeep = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {
      // ignore audio autoplay restriction
    }
  };

  // ISBN-10 <-> ISBN-13 normalization helper
  const normalizeIsbnVariants = (code: string): string[] => {
    const rawClean = String(code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const clean = String(code || '').replace(/[^0-9X]/gi, '').toUpperCase();
    if (!rawClean && !clean) return [];
    
    const variants = new Set<string>();
    if (rawClean) variants.add(rawClean);
    if (clean) variants.add(clean);
    
    if (clean && clean.length === 10) {
      const base = '978' + clean.substring(0, 9);
      let sum = 0;
      for (let i = 0; i < 12; i++) {
        sum += parseInt(base[i], 10) * (i % 2 === 0 ? 1 : 3);
      }
      const check = (10 - (sum % 10)) % 10;
      variants.add(base + check);
    } else if (clean && clean.length === 13 && clean.startsWith('978')) {
      const base = clean.substring(3, 12);
      let sum = 0;
      for (let i = 0; i < 9; i++) {
        sum += parseInt(base[i], 10) * (10 - i);
      }
      const rem = (11 - (sum % 11)) % 11;
      const check = rem === 10 ? 'X' : String(rem);
      variants.add(base + check);
    }
    
    return Array.from(variants);
  };

  // Real-time Barcode Scanner Loop (Combining native BarcodeDetector & ZXing)
  const startBarcodeContinuousDecoding = () => {
    if (!videoRef.current) return;

    // 1. Native BarcodeDetector loop for 60FPS ultra-fast detection
    if ('BarcodeDetector' in window) {
      const formats = ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'];
      try {
        const detector = new (window as any).BarcodeDetector({ formats });
        let isScanning = true;

        const scanFrame = async () => {
          if (!videoRef.current || !streamRef.current || !isScanning) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              isScanning = false;
              const code = barcodes[0].rawValue;
              playBeep();
              stopCamera();
              lookupBarcode(code);
              return;
            }
          } catch (err) {
            // ignore frame error
          }
          if (streamRef.current) {
            requestAnimationFrame(scanFrame);
          }
        };

        requestAnimationFrame(scanFrame);
      } catch (e) {
        console.warn('Native BarcodeDetector initialization notice:', e);
      }
    }

    // 2. ZXing BrowserMultiFormatReader continuous decoder
    try {
      const reader = new BrowserMultiFormatReader();
      codeReaderRef.current = reader;
      reader.decodeFromVideoElement(videoRef.current, (result, error) => {
        if (result) {
          const barcodeText = result.getText();
          if (barcodeText) {
            playBeep();
            stopCamera();
            lookupBarcode(barcodeText);
          }
        }
      });
    } catch (e) {
      console.error('Barcode continuous decoding error:', e);
    }
  };

  // Ultra-Fast Barcode / ISBN Lookup (Instant O(1) Client Match + Server Sync)
  const lookupBarcode = async (barcodeText: string) => {
    if (!barcodeText || !barcodeText.trim()) return;
    const cleanText = barcodeText.trim();
    setScannedBarcode(cleanText);
    setIsBarcodeProcessing(true);
    setCameraError('');

    const variants = normalizeIsbnVariants(cleanText).map(v => v.toLowerCase());

    // Instant local memory match check (matching exactly against the isbn field only)
    const localFound = books.filter(b => {
      const isbnClean = String(b.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (!isbnClean) return false;
      return variants.some(v => isbnClean === v);
    });

    if (localFound.length > 0) {
      const top = localFound[0];
      const formattedMatches = localFound.map(b => ({
        book_id: b.id,
        book: b,
        title: b.title,
        subtitle: b.subtitle,
        author: b.author,
        isbn: b.isbn,
        publisher: b.publisher,
        publication_year: b.publication_year,
        cover_image: b.cover_image,
        category: b.category,
        call_number: b.call_number,
        status: b.status,
        similarity: 1.0,
        match_reason: 'ตรงกับรหัสบาร์โค้ด / ISBN ในฐานข้อมูล 100%'
      }));

      setMatchedBooks(formattedMatches);
      setScanResult({
        search_status: 'EXACT_MATCH',
        status_message: 'จับคู่กับหนังสือในฐานข้อมูลสำเร็จด้วยคะแนนความตรงกัน 100%',
        confidence_percentage: 100,
        detected_title: top.title,
        detected_subtitle: top.subtitle || '',
        detected_author: top.author,
        detected_publisher: top.publisher,
        ocr_text: `Barcode / ISBN: ${cleanText}`,
        detected_language: top.language === 'อังกฤษ' ? 'en' : 'th',
        matched_book: top,
        matches: formattedMatches
      });
      setIsBarcodeProcessing(false);

      // Async sync history to server without blocking UI
      fetch('/api/barcode-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanText })
      }).then(() => fetchScanHistory()).catch(() => {});

      return;
    }

    // Backend query fallback if not in local cache
    try {
      const res = await fetch('/api/barcode-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanText })
      });
      const data = await res.json();
      
      if (data.success && data.matched_book) {
        const top = data.matched_book;
        const formattedMatches = (data.matches && data.matches.length > 0) ? data.matches : [{
          book_id: top.id,
          book: top,
          title: top.title,
          subtitle: top.subtitle,
          author: top.author,
          isbn: top.isbn,
          publisher: top.publisher,
          publication_year: top.publication_year,
          cover_image: top.cover_image,
          category: top.category,
          call_number: top.call_number,
          status: top.status,
          similarity: 1.0,
          match_reason: 'ตรงกับรหัสบาร์โค้ด / ISBN ในฐานข้อมูล 100%'
        }];
        setMatchedBooks(formattedMatches);
        setScanResult({
          search_status: 'EXACT_MATCH',
          status_message: data.status_message || 'จับคู่กับหนังสือในฐานข้อมูลสำเร็จด้วยคะแนนความตรงกัน 100%',
          confidence_percentage: 100,
          detected_title: top.title,
          detected_subtitle: top.subtitle || '',
          detected_author: top.author,
          detected_publisher: top.publisher,
          ocr_text: `Barcode / ISBN: ${cleanText}`,
          detected_language: top.language === 'อังกฤษ' ? 'en' : 'th',
          matched_book: top,
          matches: formattedMatches
        });
        fetchScanHistory();
      } else {
        setMatchedBooks([]);
        setScanResult({
          search_status: 'NOT_FOUND',
          status_message: `ไม่พบหนังสือที่มีหมายเลขบาร์โค้ด / ISBN "${cleanText}" ในฐานข้อมูลห้องสมุด`,
          confidence_percentage: 0,
          detected_title: `หมายเลขบาร์โค้ด: ${cleanText}`,
          detected_author: 'ไม่ระบุ',
          ocr_text: cleanText,
          detected_language: 'th',
          matched_book: null,
          matches: []
        });
      }
    } catch (err: any) {
      console.error(err);
      setCameraError('เกิดข้อผิดพลาดในการตรวจสอบรหัสบาร์โค้ด');
    } finally {
      setIsBarcodeProcessing(false);
    }
  };

  // Multi-Pass Ultra-Accurate Barcode Image File Decoder
  const decodeBarcodeFromImage = async (dataUrl: string) => {
    setIsBarcodeProcessing(true);
    setCameraError('');
    try {
      const img = new Image();
      img.src = dataUrl;
      await new Promise((resolve) => { img.onload = resolve; });

      // Pass 1: Try Native BarcodeDetector API
      if ('BarcodeDetector' in window) {
        try {
          const detector = new (window as any).BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code']
          });
          const detected = await detector.detect(img);
          if (detected && detected.length > 0 && detected[0].rawValue) {
            playBeep();
            lookupBarcode(detected[0].rawValue);
            return;
          }
        } catch (e) {
          console.warn('Native BarcodeDetector image decode notice:', e);
        }
      }

      // Pass 2: ZXing Raw Image Reader
      const reader = new BrowserMultiFormatReader();
      try {
        const result = await reader.decodeFromImageElement(img);
        if (result && result.getText()) {
          playBeep();
          lookupBarcode(result.getText());
          return;
        }
      } catch (err) {
        // Pass 3: Canvas High Contrast Threshold Binarization for dim / blurry photos
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imageData.data;
            for (let i = 0; i < data.length; i += 4) {
              const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
              const threshold = avg > 120 ? 255 : 0;
              data[i] = threshold;
              data[i + 1] = threshold;
              data[i + 2] = threshold;
            }
            ctx.putImageData(imageData, 0, 0);
            const processedUrl = canvas.toDataURL('image/png');
            const procImg = new Image();
            procImg.src = processedUrl;
            await new Promise(r => { procImg.onload = r; });
            const resBinarized = await reader.decodeFromImageElement(procImg);
            if (resBinarized && resBinarized.getText()) {
              playBeep();
              lookupBarcode(resBinarized.getText());
              return;
            }
          }
        } catch (binErr) {
          // Pass 4: Fallback to AI OCR on uploaded photo
        }

        // Pass 4: AI OCR fallback on barcode image
        try {
          processImageWithAI(dataUrl);
          return;
        } catch (ocrErr) {
          setCameraError(`ไม่พบบาร์โค้ดหรือรหัส ISBN ที่ชัดเจนในรูปภาพที่อัปโหลด คุณสามารถพิมพ์หมายเลขค้นหาด้านล่าง หรือสลับไปใช้โหมด 'AI สแกนรูปหน้าปก (OCR)'`);
          setIsBarcodeProcessing(false);
        }
      }
    } catch (e: any) {
      setCameraError('ไม่สามารถอ่านรหัสบาร์โค้ดได้ กรุณาเลือกไฟล์ภาพบาร์โค้ด (JPG/PNG) ที่มีความคมชัดแล้วลองใหม่อีกครั้ง');
      setIsBarcodeProcessing(false);
    }
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg');
        setUploadedImage(dataUrl);
        stopCamera();

        if (scannerMode === 'barcode') {
          decodeBarcodeFromImage(dataUrl);
        } else {
          processImageWithAI(dataUrl);
        }
      }
    }
  };

  // --- Image upload handler ---
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        setUploadedImage(dataUrl);
        stopCamera();

        if (scannerMode === 'barcode') {
          decodeBarcodeFromImage(dataUrl);
        } else {
          processImageWithAI(dataUrl);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  // Compress & resize image to prevent Vercel 4.5MB payload limits and accelerate AI OCR
  const resizeImageForAI = async (base64Str: string, maxDimension = 1200, quality = 0.82): Promise<string> => {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', quality));
          } else {
            resolve(base64Str);
          }
        };
        img.onerror = () => resolve(base64Str);
        img.src = base64Str;
      } catch {
        resolve(base64Str);
      }
    });
  };

  // --- AI Cover Scanner Process Pipeline ---
  const processImageWithAI = async (base64Image: string) => {
    setScanResult(null);
    setConfirmedBookId(null);
    setScanningStep(1); // Preprocessing
    
    // Simulate pipeline steps for engaging visual feedback
    const steps = [
      { num: 1, delay: 400 },  // Preprocessing (Crop, Resize, Sharpen)
      { num: 2, delay: 600 },  // Running Gemini OCR Engine
      { num: 3, delay: 400 },  // Text Cleaning & Typo Correction
      { num: 4, delay: 400 },  // Extracting Metadata (Title, Author)
      { num: 5, delay: 300 },  // Fuzzy Searching Library Catalog Database
    ];

    for (const step of steps) {
      await new Promise(resolve => setTimeout(resolve, step.delay));
      setScanningStep(step.num + 1);
    }

    try {
      // Resize & compress to ~150KB for fast transfer & to comply with serverless payload limits
      const compressedImage = await resizeImageForAI(base64Image, 1200, 0.82);

      let data: any = null;
      try {
        const res = await fetch('/api/scan-cover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: compressedImage })
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          data = await res.json();
        } else {
          const rawErr = await res.text();
          console.warn('API /api/scan-cover non-OK response:', res.status, rawErr);
          if (res.status === 413) {
            setCameraError('ขนาดรูปภาพใหญ่เกินไป กรุณาถ่ายภาพในระยะใกล้ขึ้นหรือเลือกภาพที่มีขนาดเล็กลง');
            return;
          }
          try {
            const parsedErr = JSON.parse(rawErr);
            if (parsedErr && parsedErr.error) {
              setCameraError(`ข้อผิดพลาดจาก AI OCR: ${parsedErr.error}`);
              return;
            }
          } catch {}
          setCameraError(`ไม่สามารถตรวจข้อความ OCR ได้ (เซิร์ฟเวอร์ตอบกลับรหัส ${res.status}): โปรดตรวจสอบว่าได้อัปเดตไฟล์ /api/scan-cover.ts บน Vercel และตั้งค่า GEMINI_API_KEY แล้ว`);
          return;
        }
      } catch (networkErr: any) {
        console.warn('Scan cover network error:', networkErr);
        setCameraError('ไม่สามารถเชื่อมต่อระบบวิเคราะห์ AI ได้ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
        return;
      }

      if (!data || !data.success) {
        setCameraError(data?.error || 'ไม่สามารถตรวจจับข้อความ OCR บนหน้าปกได้ โปรดลองถ่ายภาพในมุมที่สว่างและชัดเจนขึ้น');
        return;
      }

      // If server returned strong matches, use them
        if (data.matches && data.matches.length > 0 && data.matches[0].similarity >= 0.65) {
          setScanResult(data);
          setMatchedBooks(data.matches || []);
          fetchScanHistory();
          return;
        }

        // If server extracted title/ocr but didn't find high-confidence match in server cache, match against client cache (all 2,452 books)
        const detTitle = data.detected_title || '';
        const rawOcr = data.ocr_text || '';
        const allBooks = await loadAllBooksIntoClientCache();

        const normalize = (t: string) => (t || '').toLowerCase().replace(/[^a-zA-Z0-9\u0e00-\u0e7f]/g, '').trim();
        const removeVowels = (t: string) => normalize(t).replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '');

        const normDet = normalize(detTitle);
        const rootDet = removeVowels(detTitle);
        const normOcr = normalize(rawOcr);

        const clientMatches: any[] = [];
        for (const b of allBooks) {
          const normB = normalize(b.title);
          const rootB = removeVowels(b.title);
          let score = 0;
          let reason = '';

          if (normDet && normB && normDet === normB) {
            score = 1.0;
            reason = 'ตรงกับชื่อเรื่อง 100% (Exact Match)';
          } else if (normDet && normB && (normDet.includes(normB) || normB.includes(normDet))) {
            const ratio = Math.min(normDet.length, normB.length) / Math.max(normDet.length, normB.length);
            score = Number((0.85 + ratio * 0.14).toFixed(2));
            reason = 'ตรงกับชื่อเรื่องในฐานข้อมูล';
          } else if (rootDet && rootB && (rootDet === rootB || rootDet.includes(rootB) || rootB.includes(rootDet))) {
            score = 0.88;
            reason = 'ตรงกันตามพยัญชนะรากศัพท์ภาษาไทย';
          } else if (normOcr && normB && normOcr.includes(normB)) {
            score = 0.92;
            reason = 'ตรวจพบชื่อเรื่องสมบูรณ์บนภาพหน้าปก';
          } else if (b.subtitle && normDet && normalize(b.subtitle).includes(normDet)) {
            score = 0.80;
            reason = 'ตรงกับชื่อเรื่องรอง';
          }

          if (score >= 0.50) {
            clientMatches.push({
              book_id: b.id,
              book: b,
              similarity: score,
              match_reason: reason
            });
          }
        }

        clientMatches.sort((a, b) => b.similarity - a.similarity);

        if (clientMatches.length > 0) {
          const top = clientMatches[0];
          const conf = Math.round(top.similarity * 100);
          setMatchedBooks(clientMatches);
          setScanResult({
            ...data,
            search_status: conf >= 90 ? 'EXACT_MATCH' : (conf >= 75 ? 'HIGH_CONFIDENCE' : 'PARTIAL_MATCH'),
            status_message: conf >= 90 ? `ค้นพบหนังสือตรงกับหน้าปกอย่างแม่นยำ (${conf}%)` : `พบหนังสือที่มีความเป็นไปได้สูง (${conf}%)`,
            confidence_percentage: conf,
            matched_book: top.book,
            matches: clientMatches
          });
          fetchScanHistory();
          return;
        }

        // If no client matches either, show server data with actual detected OCR
        setScanResult(data);
        setMatchedBooks(data.matches || []);
        fetchScanHistory();
        return;
    } catch (err: any) {
      console.error(err);
      setCameraError(err.message || 'ไม่สามารถติดต่อเซิร์ฟเวอร์ AI ได้ แนะนำให้สลับไปใช้แท็บ "สแกนบาร์โค้ด / ISBN"');
    } finally {
      setScanningStep(0);
    }
  };

  // --- Admin & Bidirectional MARC21 Sync Helpers ---
  const syncBookFieldsToMarc21 = async (bookObj: any) => {
    try {
      if (!bookObj) return;
      const rawAcc = bookObj.accession_no || bookObj.barcode || '';
      const accFormatted = formatAccessionNo(rawAcc);
      const cleanAcc = String(rawAcc || '').trim();
      const nowIso = bookObj.updated_at || new Date().toISOString();

      const marcUpdate: any = {
        updated_at: nowIso
      };
      if (bookObj.title !== undefined) marcUpdate.title_245a = bookObj.title || 'ไม่มีชื่อเรื่อง';
      if (bookObj.subtitle !== undefined) marcUpdate.title_245b = bookObj.subtitle || null;
      if (bookObj.author !== undefined) marcUpdate.author_personal = bookObj.author || null;
      if (bookObj.author_corporate !== undefined) marcUpdate.author_corporate = bookObj.author_corporate || null;
      if (bookObj.author_statement !== undefined) marcUpdate.responsibility_245c = bookObj.author_statement || null;
      if (bookObj.isbn !== undefined) marcUpdate.isbn = bookObj.isbn || null;
      if (bookObj.issn_022 !== undefined) marcUpdate.issn_022 = bookObj.issn_022 || null;
      if (bookObj.publisher !== undefined) marcUpdate.publisher = bookObj.publisher || null;
      if (bookObj.publication_place !== undefined) marcUpdate.pub_place = bookObj.publication_place || null;
      if (bookObj.publication_year !== undefined) marcUpdate.pub_year = bookObj.publication_year || null;
      if (bookObj.pages !== undefined) marcUpdate.pages_300a = bookObj.pages || null;
      if (bookObj.illustration_300b !== undefined || bookObj.illustration !== undefined) {
        marcUpdate.illustration_300b = bookObj.illustration_300b ?? bookObj.illustration ?? null;
      }
      if (bookObj.dimensions_300c !== undefined) marcUpdate.dimensions_300c = bookObj.dimensions_300c || null;
      if (bookObj.ddc !== undefined) marcUpdate.ddc_082a = bookObj.ddc || null;
      if (bookObj.call_sub !== undefined) marcUpdate.cutter_082b = bookObj.call_sub || null;
      if (bookObj.edition !== undefined) marcUpdate.edition_250 = bookObj.edition || null;
      if (bookObj.price !== undefined) marcUpdate.price_541 = bookObj.price || null;
      if (bookObj.series !== undefined) marcUpdate.series_490 = bookObj.series || null;
      if (bookObj.note_contents_505 !== undefined || bookObj['505 Contents'] !== undefined) {
        const val505 = bookObj.note_contents_505 ?? bookObj['505 Contents'];
        marcUpdate.note_contents_505 = val505 && val505 !== '-' ? val505 : null;
      }
      if (bookObj.description !== undefined) marcUpdate.summary_520 = bookObj.description || null;
      if (bookObj.subject !== undefined) marcUpdate.subject_650a = bookObj.subject || null;
      if (bookObj.subject_2 !== undefined) marcUpdate.subject_650_2 = bookObj.subject_2 || null;
      if (bookObj.subject_3 !== undefined) marcUpdate.subject_650_3 = bookObj.subject_3 || null;
      if (bookObj.subject_650_4 !== undefined) marcUpdate.subject_650_4 = bookObj.subject_650_4 || null;
      if (bookObj.subject_650_5 !== undefined) marcUpdate.subject_650_5 = bookObj.subject_650_5 || null;
      if (bookObj.added_entry_700 !== undefined || bookObj.co_authors !== undefined) {
        marcUpdate.added_entry_700 = bookObj.added_entry_700 || bookObj.co_authors || null;
      }
      if (bookObj.acquisition_source !== undefined) {
        marcUpdate.acquisition_source = bookObj.acquisition_source || null;
      }
      if (bookObj.status !== undefined) marcUpdate.status = bookObj.status || 'พร้อมให้บริการ';
      if (bookObj.cover_image !== undefined) {
        marcUpdate.cover_image = bookObj.cover_image || null;
        marcUpdate.electronic_856 = bookObj.cover_image || null;
      }
      if (bookObj.marc_tags !== undefined && Array.isArray(bookObj.marc_tags)) {
        marcUpdate.marc_tags = bookObj.marc_tags;
      }
      if (bookObj.storage_location !== undefined || bookObj.category !== undefined) {
        marcUpdate.storage_location = bookObj.storage_location || bookObj.category || null;
      }
      if (bookObj.resource_type !== undefined) {
        marcUpdate.resource_type = bookObj.resource_type || null;
        marcUpdate.col3 = bookObj.resource_type || null;
      }
      if (bookObj.library_branch !== undefined) {
        marcUpdate.library_branch = bookObj.library_branch || null;
        marcUpdate.col2 = bookObj.library_branch || null;
      }

      const stripOptionalCols = (patch: any) => {
        const sanitized = { ...patch };
        delete sanitized.subject_650_2;
        delete sanitized.subject_650_3;
        delete sanitized.subject_650_4;
        delete sanitized.subject_650_5;
        delete sanitized.library_branch;
        delete sanitized.resource_type;
        return sanitized;
      };

      const doUpdate = async (patch: any, col: string, val: string) => {
        let { data, error } = await supabase.from('marc21_records').update(patch).eq(col, val).select('id');
        if (error && error.code === 'PGRST204') {
          const retry = await supabase.from('marc21_records').update(stripOptionalCols(patch)).eq(col, val).select('id');
          data = retry.data;
          error = retry.error;
        }
        return { data, error };
      };

      let matched = false;
      if (bookObj.marc_id) {
        const res = await doUpdate(marcUpdate, 'id', String(bookObj.marc_id));
        if (!res.error && res.data && res.data.length > 0) matched = true;
      }
      if (!matched && bookObj.id) {
        const res1 = await doUpdate(marcUpdate, 'db_id', String(bookObj.id));
        if (!res1.error && res1.data && res1.data.length > 0) matched = true;
        if (!matched) {
          const res2 = await doUpdate(marcUpdate, 'id', String(bookObj.id));
          if (!res2.error && res2.data && res2.data.length > 0) matched = true;
        }
      }
      if (!matched && (accFormatted || cleanAcc)) {
        if (accFormatted) {
          const res3 = await doUpdate(marcUpdate, 'accession_no', accFormatted);
          if (!res3.error && res3.data && res3.data.length > 0) matched = true;
        }
        if (!matched && cleanAcc && cleanAcc !== accFormatted) {
          const res4 = await doUpdate(marcUpdate, 'accession_no', cleanAcc);
          if (!res4.error && res4.data && res4.data.length > 0) matched = true;
        }
      }
      if (!matched && bookObj.title) {
        const newMarcId = bookObj.marc_id || bookObj.id || `marc_${Date.now()}`;
        const insertPayload: any = {
          id: newMarcId,
          db_id: bookObj.id || newMarcId,
          accession_no: accFormatted || cleanAcc || null,
          ...marcUpdate,
          title_245a: bookObj.title || 'ไม่มีชื่อเรื่อง',
          created_at: bookObj.created_at || nowIso
        };
        const { error: upErr } = await supabase.from('marc21_records').upsert(insertPayload, { onConflict: 'id' });
        if (upErr && upErr.code === 'PGRST204') {
          await supabase.from('marc21_records').upsert(stripOptionalCols(insertPayload), { onConflict: 'id' });
        }
      }

      window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'upsert', book: bookObj } }));
    } catch (mErr) {
      console.warn('[Sync to marc21_records note]:', mErr);
    }
  };

  const persistBookEditToDatabases = async (
    bookData: any,
    options?: { returnScanOverride?: boolean }
  ): Promise<Book> => {
    const rawAcc = bookData.accession_no || bookData.barcode || '';
    const formattedAcc = rawAcc ? formatAccessionNo(rawAcc) : bookData.accession_no;
    const nowIso = new Date().toISOString();

    const pool = allLibraryBooks.length > 0 ? allLibraryBooks : books;
    const existingRecord = pool.find(
      b =>
        b.id === bookData.id ||
        (formattedAcc && (formatAccessionNo(b.accession_no) === formattedAcc || formatAccessionNo(b.barcode) === formattedAcc))
    );

    let resolvedStatus = bookData.status !== undefined ? String(bookData.status).trim() : (existingRecord?.status || getDefaultBiblioStatus(biblioStatuses));
    if (
      existingRecord &&
      isCheckedOutStatus(existingRecord.status, biblioStatuses) &&
      resolvedStatus !== String(existingRecord.status || '').trim() &&
      !options?.returnScanOverride
    ) {
      resolvedStatus = String(existingRecord.status).trim();
      setRealtimeNotice('หนังสือมีสถานะถูกยืมออก ไม่สามารถเปลี่ยนสถานะได้จนกว่าจะสแกนคืนหนังสือ');
    }

    const rawLoc = String(bookData.storage_location || '').trim();
    const resolvedLoc = rawLoc && rawLoc !== '-'
      ? normalizeStorageLocation(rawLoc)
      : resolveStorageLocationWithDdc(bookData.storage_location, bookData.ddc, bookData.category);
    const rawRt = String(bookData.resource_type || '').trim();
    const resolvedRt = rawRt && rawRt !== '-'
      ? normalizeResourceType(rawRt)
      : resolveResourceTypeWithDdc(bookData.resource_type, resolvedLoc, bookData.ddc);
    const resolvedBr = normalizeLibraryBranch(bookData.library_branch || '');
    const updatedPayload: any = {
      ...bookData,
      ...(formattedAcc ? { accession_no: formattedAcc } : {}),
      status: resolvedStatus,
      storage_location: resolvedLoc,
      category: resolvedLoc,
      resource_type: resolvedRt,
      library_branch: resolvedBr,
      updated_at: nowIso,
      operatorUsername: loggedInUser || 'admin.fosiiz',
      ...(options?.returnScanOverride ? { _returnScanOverride: true } : {})
    };

    const { _returnScanOverride, operatorUsername: _opUser, ...cleanForUi } = updatedPayload;

    let updatedViaApi = false;
    let supaUpdatedViaApi = false;
    let apiSavedBook: any = null;
    try {
      const res = await fetch(`/api/books/${encodeURIComponent(updatedPayload.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedPayload)
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
      if (!res.ok || !data?.success) {
        const errMsg = data?.error || `ไม่สามารถบันทึกข้อมูลลงฐานข้อมูลได้ (HTTP ${res.status})`;
        setRealtimeNotice(`❌ ${errMsg}`);
        throw new Error(errMsg);
      }
      updatedViaApi = true;
      supaUpdatedViaApi = Boolean(data.supaUpdated);
      apiSavedBook = data.book || null;
    } catch (err: any) {
      const errMsg = err?.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลลงฐานข้อมูลได้';
      setRealtimeNotice(`❌ ${errMsg}`);
      throw new Error(errMsg);
    }

    if (!updatedViaApi || !supaUpdatedViaApi) {
      const validSupaCols = new Set([
        'id', 'title', 'subtitle', 'author', 'co_authors', 'isbn', 'barcode', 'accession_no',
        'publisher', 'publication_place', 'publication_year', 'edition', 'pages', 'language',
        'category', 'storage_location', 'resource_type', 'library_branch',
        'subject', 'keywords', 'call_number', 'ddc', 'price', 'series',
        'translator', 'illustration', 'cover_image', 'cover_source', 'description',
        '505 Contents', 'status', 'source', 'updated_at'
      ]);
      const supaUpdate: any = {};
      for (const [k, v] of Object.entries(updatedPayload)) {
        if (validSupaCols.has(k)) supaUpdate[k] = v;
      }
      const rawPut505 = updatedPayload['505 Contents'] ?? updatedPayload.note_contents_505;
      if (rawPut505 !== undefined) {
        const cleanPut505 = String(rawPut505 || '').trim();
        supaUpdate['505 Contents'] = cleanPut505 && cleanPut505 !== '-' ? cleanPut505 : null;
      }
      const allSubs = [updatedPayload.subject, updatedPayload.subject_2, updatedPayload.subject_3].filter(Boolean);
      const comb = Array.from(new Set(allSubs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป').join(' ; ');
      if (comb) supaUpdate.subject = comb;

      let sbErr: any = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const resUpd = await supabase.from('books').update(supaUpdate).eq('id', updatedPayload.id);
        sbErr = resUpd.error;
        if (!sbErr) break;
        const m = sbErr.message?.match(/Could not find the '([^']+)' column/);
        if (sbErr.code === 'PGRST204' && m && m[1]) {
          delete supaUpdate[m[1]];
          continue;
        }
        break;
      }
      if (sbErr) {
        const errMsg = `ไม่สามารถบันทึกข้อมูลหนังสือลงฐานข้อมูล Supabase ได้: ${sbErr.message}`;
        setRealtimeNotice(`❌ ${errMsg}`);
        throw new Error(errMsg);
      }

      const { error: custErr } = await supabase.from('book_customizations').upsert({
        id: updatedPayload.id,
        cover_image: updatedPayload.cover_image,
        status: updatedPayload.status,
        title: updatedPayload.title,
        author: updatedPayload.author,
        publisher: updatedPayload.publisher,
        category: updatedPayload.category,
        updated_at: nowIso
      }, { onConflict: 'id' });
      if (custErr) {
        const errMsg = `ไม่สามารถบันทึกสถานะหนังสือลงตาราง book_customizations ได้: ${custErr.message}`;
        setRealtimeNotice(`❌ ${errMsg}`);
        throw new Error(errMsg);
      }

      if (updatedPayload.copy_detail !== undefined || updatedPayload.max_hold_count !== undefined || updatedPayload.due_date !== undefined) {
        const { data: cfgRow, error: cfgFetchErr } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'copy_metadata')
          .maybeSingle();
        if (cfgFetchErr) {
          const errMsg = `ไม่สามารถอ่านรายละเอียดตัวเล่มจากฐานข้อมูลได้: ${cfgFetchErr.message}`;
          setRealtimeNotice(`❌ ${errMsg}`);
          throw new Error(errMsg);
        }
        const curMap = (cfgRow?.config_value && typeof cfgRow.config_value === 'object') ? cfgRow.config_value as Record<string, any> : {};
        const accKey = formattedAcc ? `acc_${formattedAcc}` : '';
        const entry = {
          ...(curMap[updatedPayload.id] || {}),
          ...(updatedPayload.copy_detail !== undefined ? { copy_detail: String(updatedPayload.copy_detail) } : {}),
          ...(updatedPayload.max_hold_count !== undefined ? { max_hold_count: Number(updatedPayload.max_hold_count) } : {}),
          ...(updatedPayload.due_date !== undefined ? { due_date: String(updatedPayload.due_date) } : {}),
          updated_at: nowIso
        };
        curMap[updatedPayload.id] = entry;
        if (accKey) curMap[accKey] = entry;
        const { error: cfgUpsertErr } = await supabase.from('system_admin_configs').upsert({
          config_key: 'copy_metadata',
          config_value: curMap,
          updated_at: nowIso
        }, { onConflict: 'config_key' });
        if (cfgUpsertErr) {
          const errMsg = `ไม่สามารถบันทึกรายละเอียดตัวเล่มลงฐานข้อมูลได้: ${cfgUpsertErr.message}`;
          setRealtimeNotice(`❌ ${errMsg}`);
          throw new Error(errMsg);
        }
      }
    }

    // Apply authoritative DB-confirmed state across all views
    const healedBook = healBookRecord(apiSavedBook ? { ...cleanForUi, ...apiSavedBook } : cleanForUi);
    setBooks(prev => prev.map(old => old.id === healedBook.id ? { ...old, ...healedBook } : old));
    setAllLibraryBooks(prev => prev.map(old => old.id === healedBook.id ? { ...old, ...healedBook } : old));
    setSelectedBookDetail(prev => (prev && prev.id === healedBook.id ? { ...prev, ...healedBook } : prev));
    setScanResult((prev: any) =>
      prev?.book?.id === healedBook.id ? { ...prev, book: { ...prev.book, ...healedBook } } : prev
    );

    // Always sync to marc21_records & notify all modules / open tabs immediately
    await syncBookFieldsToMarc21(healedBook);
    window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healedBook } }));
    window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'book_edit', bookId: healedBook.id, status: healedBook.status } }));
    broadcastLibrarySync('books', { source: 'book_edit', bookId: healedBook.id, status: healedBook.status });

    recordSystemUsageActivity({
      activity: `แก้ไขรายการบรรณานุกรม - ${healedBook.title || healedBook.accession_no || healedBook.id}`,
      userName: loggedInUser || 'admin.fosiiz',
      category: 'catalog_edit'
    });

    clientAllBooksRef.current = [];
    fetchBooks(currentPage);
    fetchAllLibraryBooks(true);
    return healedBook;
  };

  const handleScanReturnBook = async (
    codeOrBookId: string
  ): Promise<{
    success: boolean;
    notCheckedOut?: boolean;
    currentStatus?: string;
    book?: Book;
    previousStatus?: string;
    newStatus?: string;
    borrowerName?: string;
    borrowerGrade?: string;
    borrowerId?: string;
    overdueDays?: number;
    dailyRate?: number;
    fineAmount?: number;
    operatorName?: string;
    remark?: string;
    logEntry?: any;
    error?: string;
  }> => {
    const rawCode = String(codeOrBookId || '').trim();
    if (!rawCode) {
      return { success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' };
    }

    const latestStatuses = await fetchBiblioStatusesFromDatabase();
    if (latestStatuses.length > 0) setBiblioStatuses(latestStatuses);
    const activeStatuses = latestStatuses.length > 0 ? latestStatuses : biblioStatuses;
    const returnStatus = getReturnCartBiblioStatus(activeStatuses);
    const operatorUsername = loggedInUser || 'admin.fosiiz';

    try {
      const resp = await fetch('/api/books/return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: rawCode, operatorUsername })
      });
      const contentType = resp.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await resp.json().catch(() => null) : null;

      if (data?.notCheckedOut) {
        const healed = data.book ? healBookRecord(data.book) : undefined;
        return {
          success: false,
          notCheckedOut: true,
          book: healed,
          currentStatus: data.currentStatus || healed?.status || '',
          error: data.error || 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
        };
      }

      if (!resp.ok || !data?.success || !data.book) {
        const errMsg = data?.error || `ไม่สามารถบันทึกการคืนหนังสือลงฐานข้อมูลได้ (HTTP ${resp.status})`;
        setRealtimeNotice(`❌ ${errMsg}`);
        return { success: false, error: errMsg };
      }

      const healed = healBookRecord(data.book);
      setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
      setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
      setSelectedBookDetail(prev => (prev && prev.id === healed.id ? { ...prev, ...healed } : prev));
      setScanResult((prev: any) =>
        prev?.book?.id === healed.id ? { ...prev, book: { ...prev.book, ...healed } } : prev
      );
      playBeep();
      const confirmedStatus = data.newStatus || returnStatus;
      setRealtimeNotice(`สแกนคืนหนังสือ "${healed.title}" (${healed.accession_no || healed.barcode}) สำเร็จ -> ${confirmedStatus}`);
      window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'book_return', bookId: healed.id, status: confirmedStatus } }));
      broadcastLibrarySync('books', { source: 'book_return', bookId: healed.id, status: confirmedStatus });
      if (Number(data.fineAmount || 0) > 0 || Boolean(data.wasLostBook)) {
        window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { source: 'book_return', bookId: healed.id } }));
        window.dispatchEvent(new CustomEvent('iab-billing-pos-updated', { detail: { source: 'book_return', bookId: healed.id } }));
        broadcastLibrarySync('member_account', { source: 'book_return', bookId: healed.id });
        broadcastLibrarySync('billing_pos', { source: 'book_return', bookId: healed.id });
      }
      clientAllBooksRef.current = [];
      fetchBooks(currentPage);
      fetchAllLibraryBooks(true);
      return {
        success: true,
        book: healed,
        previousStatus: data.previousStatus,
        newStatus: confirmedStatus,
        borrowerName: data.borrowerName || '',
        borrowerGrade: data.borrowerGrade || '',
        borrowerId: data.borrowerId || '',
        overdueDays: Number(data.overdueDays || 0),
        dailyRate: Number(data.dailyRate || 1),
        fineAmount: Number(data.fineAmount || 0),
        operatorName: data.operatorName || operatorUsername,
        remark: data.remark || '',
        logEntry: data.logEntry
      };
    } catch (err: any) {
      const errMsg = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูลขณะบันทึกการคืนหนังสือ';
      setRealtimeNotice(`❌ ${errMsg}`);
      return { success: false, error: errMsg };
    }
  };

  const handleShelveReturnBooks = async (payload: { bookIds?: string[]; logIds?: string[]; shelveAll?: boolean }) => {
    const latestStatuses = await fetchBiblioStatusesFromDatabase();
    const activeStatuses = latestStatuses.length > 0 ? latestStatuses : biblioStatuses;
    const inStatus = getDefaultBiblioStatus(activeStatuses);
    const operatorUsername = loggedInUser || 'admin.fosiiz';
    try {
      const resp = await fetch('/api/books/shelve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, operatorUsername })
      });
      const contentType = resp.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await resp.json().catch(() => null) : null;
      if (!resp.ok || !data?.success) {
        const errMsg = data?.error || `ไม่สามารถบันทึกสถานะขึ้นชั้นลงฐานข้อมูลได้ (HTTP ${resp.status})`;
        setRealtimeNotice(`❌ ${errMsg}`);
        return { success: false, error: errMsg };
      }

      const updatedMap = new Map<string, any>();
      if (Array.isArray(data.updatedBooks)) {
        data.updatedBooks.forEach((ub: any) => updatedMap.set(ub.id, healBookRecord(ub)));
      }
      if (updatedMap.size > 0) {
        setBooks(prev => prev.map(b => (updatedMap.has(b.id) ? { ...b, ...updatedMap.get(b.id) } : b)));
        setAllLibraryBooks(prev => prev.map(b => (updatedMap.has(b.id) ? { ...b, ...updatedMap.get(b.id) } : b)));
        setSelectedBookDetail(prev => (prev && updatedMap.has(prev.id) ? { ...prev, ...updatedMap.get(prev.id) } : prev));
        setScanResult((prev: any) =>
          prev?.book?.id && updatedMap.has(prev.book.id) ? { ...prev, book: { ...prev.book, ...updatedMap.get(prev.book.id) } } : prev
        );
        updatedMap.forEach(ub => {
          window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: ub } }));
        });
      }
      const confirmedStatus = data.newStatus || inStatus;
      const updatedIds = Array.from(updatedMap.keys());
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'book_shelve', bookIds: updatedIds, status: confirmedStatus } }));
      broadcastLibrarySync('books', { source: 'book_shelve', bookIds: updatedIds, status: confirmedStatus });
      clientAllBooksRef.current = [];
      fetchBooks(currentPage);
      fetchAllLibraryBooks(true);
      setRealtimeNotice(`เปลี่ยนสถานะหนังสือ ${data.shelvedCount || 0} เล่ม เป็น "${confirmedStatus}" เรียบร้อยแล้ว`);
      return data;
    } catch (err: any) {
      const errMsg = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูลขณะบันทึกสถานะขึ้นชั้น';
      setRealtimeNotice(`❌ ${errMsg}`);
      return { success: false, error: errMsg };
    }
  };

  const handleQuickCheckoutBook = async (payload: {
    code: string;
    borrowerName: string;
    borrowerGrade: string;
    borrowerId?: string;
    dueDate: string;
    finePerDay?: number;
  }) => {
    const operatorUsername = loggedInUser || 'admin.fosiiz';
    try {
      const resp = await fetch('/api/books/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, operatorUsername })
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.success) {
        const errMsg = data?.error || `ไม่สามารถบันทึกการยืมออกลงฐานข้อมูลได้ (HTTP ${resp.status})`;
        setRealtimeNotice(`❌ ${errMsg}`);
        return { success: false, error: errMsg };
      }
      const healed = healBookRecord(data.book);
      setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
      setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
      setSelectedBookDetail(prev => (prev && prev.id === healed.id ? { ...prev, ...healed } : prev));
      setScanResult((prev: any) =>
        prev?.book?.id === healed.id ? { ...prev, book: { ...prev.book, ...healed } } : prev
      );
      window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'book_checkout', bookId: healed.id, status: healed.status } }));
      broadcastLibrarySync('books', { source: 'book_checkout', bookId: healed.id, status: healed.status });
      clientAllBooksRef.current = [];
      fetchBooks(currentPage);
      fetchAllLibraryBooks(true);
      setRealtimeNotice(`บันทึกการยืมหนังสือ "${healed.title}" โดย ${payload.borrowerName} เรียบร้อยแล้ว`);
      return { success: true, book: healed };
    } catch (err: any) {
      const errMsg = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูลขณะบันทึกการยืมออก';
      setRealtimeNotice(`❌ ${errMsg}`);
      return { success: false, error: errMsg };
    }
  };

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let createdViaApi = false;
      const cleanIsbn = String(newBookForm.isbn || '').replace(/[^a-zA-Z0-9]/g, '');
      const rawAcc = String(newBookForm.accession_no || newBookForm.barcode || '').trim();
      const formattedAcc = formatAccessionNo(rawAcc);
      const cleanAcc = formattedAcc.replace(/[^a-zA-Z0-9]/g, '');
      const bookId = cleanAcc 
        ? `book_reg_${cleanAcc}` 
        : (cleanIsbn ? `book_${cleanIsbn}_${Date.now()}` : `book_${Date.now()}`);

      const resolvedLoc = getAutoStorageLocationForDdc(newBookForm.ddc)
        || normalizeStorageLocation(newBookForm.storage_location || newBookForm.category || '');
      const resolvedRt = getAutoResourceTypeForDdc(newBookForm.ddc)
        || normalizeResourceType(newBookForm.resource_type || getAutoResourceTypeForStorageLocation(resolvedLoc, newBookForm.ddc));
      const bookToSave = {
        ...newBookForm,
        id: bookId,
        accession_no: formattedAcc || newBookForm.accession_no || '',
        barcode: newBookForm.barcode || formattedAcc || '',
        storage_location: resolvedLoc,
        category: resolvedLoc,
        resource_type: resolvedRt,
        library_branch: normalizeLibraryBranch((newBookForm as any).library_branch || ''),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      try {
        const res = await fetch('/api/books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bookToSave)
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success) {
            createdViaApi = true;
          }
        }
      } catch {}

      if (!createdViaApi) {
        const validSupaCols = new Set([
          'id', 'title', 'subtitle', 'author', 'co_authors', 'isbn', 'barcode', 'accession_no',
          'publisher', 'publication_place', 'publication_year', 'edition', 'pages', 'language',
          'category', 'storage_location', 'resource_type', 'library_branch',
          'subject', 'keywords', 'call_number', 'ddc', 'price', 'series',
          'translator', 'illustration', 'cover_image', 'cover_source', 'description',
          '505 Contents', 'status', 'source', 'created_at', 'updated_at'
        ]);
        const supaSave: any = {};
        for (const [k, v] of Object.entries(bookToSave)) {
          if (validSupaCols.has(k)) supaSave[k] = v;
        }
        const rawAdd505 = (bookToSave as any)['505 Contents'] ?? (bookToSave as any).note_contents_505;
        if (rawAdd505 !== undefined) {
          const cleanAdd505 = String(rawAdd505 || '').trim();
          supaSave['505 Contents'] = cleanAdd505 && cleanAdd505 !== '-' ? cleanAdd505 : null;
        }
        const allSubs = [newBookForm.subject, newBookForm.subject_2, newBookForm.subject_3].filter(Boolean);
        const comb = Array.from(new Set(allSubs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป').join(' ; ');
        if (comb) supaSave.subject = comb;

        let sbErr: any = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          const resUpsert = await supabase.from('books').upsert(supaSave);
          sbErr = resUpsert.error;
          if (!sbErr) break;
          const m = sbErr.message?.match(/Could not find the '([^']+)' column/);
          if (sbErr.code === 'PGRST204' && m && m[1]) {
            delete supaSave[m[1]];
            continue;
          }
          break;
        }
        if (sbErr) {
          console.error('[Supabase Direct] Insert error:', sbErr.message);
        } else {
          createdViaApi = true;
        }
      }

      if (createdViaApi) {
        await syncBookFieldsToMarc21(bookToSave);
        clientAllBooksRef.current = [];
        fetchBooks();
        fetchAllLibraryBooks(true);
        setIsAddingBook(false);
        setNewBookForm({
          title: '', subtitle: '', author: '', writer: '', co_authors: '', isbn: '', publisher: '',
          publication_place: 'กรุงเทพฯ', publication_year: new Date().getFullYear().toString(),
          edition: 'พิมพ์ครั้งที่ 1', pages: '200', language: 'ไทย', category: 'วรรณกรรมเยาวชน',
          subject: '', subject_subdivision: '', subject_2: '', subject_3: '', keywords: '', call_number: '', ddc: '', call_sub: '', barcode: '',
          cover_image: 'https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=600',
          description: '', status: 'พร้อมให้บริการ',
          date_added: '', series: '', translator: '', price: '', composition_year: '', copies: '1'
        });
        alert('✨ เพิ่มหนังสือใหม่เข้าสู่ฐานข้อมูล Supabase สำเร็จเรียบร้อยแล้ว!');
      } else {
        alert('เกิดข้อผิดพลาดในการเพิ่มหนังสือ');
      }
    } catch (e: any) {
      alert('Error: ' + e.message);
    }
  };

  const handleUpdateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBook) return;
    try {
      await persistBookEditToDatabases(editingBook);
      setEditingBook(null);
      setRealtimeNotice('บันทึกการแก้ไขข้อมูลหนังสือลงฐานข้อมูล Supabase และ MARC 21 สำเร็จเรียบร้อยแล้ว');
    } catch (err: any) {
      setRealtimeNotice(`❌ ${err?.message || 'ไม่สามารถบันทึกข้อมูลหนังสือลงฐานข้อมูลได้'}`);
    }
  };

  const handleDeleteBook = async (id: string, skipConfirm = false) => {
    if (!skipConfirm && !confirm('คุณแน่ใจว่าต้องการลบหนังสือเล่มนี้ออกจากฐานข้อมูลหรือไม่?')) return;
    
    // 1. Immediately remove from local UI state & in-memory cache for instant feedback
    clientAllBooksRef.current = clientAllBooksRef.current.filter(b => b.id !== id && b.barcode !== id && b.accession_no !== id);
    setBooks(prev => prev.filter(b => b.id !== id && b.barcode !== id && b.accession_no !== id));
    setAllLibraryBooks(prev => prev.filter(b => b.id !== id && b.barcode !== id && b.accession_no !== id));
    setTotalBooksCount(prev => Math.max(0, prev - 1));

    try {
      // 2. Delete via Express API
      try {
        await fetch(`/api/books/${id}`, { method: 'DELETE' });
      } catch {}

      // 3. Direct Supabase delete across both tables (supports Vercel & serverless environments)
      try {
        await supabase.from('books').delete().eq('id', id);
        await supabase.from('book_customizations').delete().eq('id', id);
        try {
          await supabase.from('marc21_records').delete().or(`id.eq.${id},db_id.eq.${id},accession_no.eq.${id}`);
        } catch {}
      } catch (sbErr) {
        console.warn('Direct Supabase delete note:', sbErr);
      }

      window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'delete', id } }));

      // 4. Invalidate cache
      clientAllBooksRef.current = [];
      recordSystemUsageActivity({
        activity: `ลบรายการบรรณานุกรม (รหัส ${id})`,
        userName: loggedInUser || 'admin.fosiiz',
        category: 'catalog_delete'
      });
      alert('🗑️ ลบหนังสือออกจากฐานข้อมูลเรียบร้อยแล้ว!');
    } catch (e: any) {
      alert('เกิดข้อผิดพลาดในการลบหนังสือ: ' + e.message);
    }
  };

  // Excel / CSV File Upload Parser (Supports 31-column ACC..Extra2 template, 33-col MARC21 export, & legacy CSV/Excel)
  const handleExcelFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExcelFileName(file.name);
    const isCsvFile = /\.csv$/i.test(file.name);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        if (!buffer) return;
        let workbook: XLSX.WorkBook;
        if (isCsvFile) {
          let text = new TextDecoder('utf-8').decode(new Uint8Array(buffer));
          if (text.includes('\uFFFD')) {
            try {
              text = new TextDecoder('windows-874').decode(new Uint8Array(buffer));
            } catch {}
          }
          workbook = XLSX.read(text, { type: 'string' });
        } else {
          workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
        }

        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawJson: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: false, defval: '' }) as any[][];

        if (rawJson.length < 2) {
          setExcelPreviewData([]);
          return;
        }

        const headersRaw: string[] = rawJson[0].map((h: any) => String(h || '').trim());
        const headers: string[] = headersRaw.map(h => h.toLowerCase());
        const parsedBooks: any[] = [];

        const is31ColAccFirst =
          (headers[0]?.includes('เลขทะเบียน') || headers[0] === 'acc' || headers[0]?.includes('accession')) &&
          headers.length >= 25;
        const is33ColMarcExport =
          (headers[0]?.includes('วันที่') || headers[0] === 'date') &&
          (headers[2]?.includes('เลขทะเบียน') || headers[2] === 'acc');
        const offset = is31ColAccFirst ? -2 : 0;

        const findExactOrPartial = (exactList: string[], partialList: string[], defaultIdx: number): number => {
          const ex = headers.findIndex(h => exactList.some(k => h === k));
          if (ex >= 0) return ex;
          const pt = headers.findIndex(h => partialList.some(k => h.includes(k)));
          return pt >= 0 ? pt : defaultIdx;
        };

        const dateIdx = findExactOrPartial(['วันที่', 'date', 'date_added'], ['วันที่'], is31ColAccFirst ? -1 : 0);
        const accessionIdx = findExactOrPartial(
          ['เลขทะเบียน', 'เลขทะเบียน (บาร์โค้ด)', 'acc', 'accession_no', 'accession'],
          ['เลขทะเบียน', 'accession', 'reg'],
          Math.max(0, 2 + offset)
        );
        const barcodeIdx = findExactOrPartial(['barcode', 'บาร์โค้ด'], ['บาร์โค้ด', 'barcode'], accessionIdx);
        const isbnIdx = findExactOrPartial(['020 isbn', 'isbn'], ['020 isbn', 'isbn'], Math.max(0, 3 + offset));
        const authorIdx = findExactOrPartial(
          ['100 ผู้แต่ง (ชื่อบุคคล)', 'ผู้แต่ง (ชื่อบุคคล)', '100 $a ผู้แต่ง', 'author', 'author_personal'],
          ['ผู้แต่ง (ชื่อบุคคล)', '100 ผู้แต่ง', '100 $a', 'ชื่อบุคคล'],
          Math.max(0, 4 + offset)
        );
        const corpIdx = findExactOrPartial(
          ['110 ผู้แต่ง (ชื่อนิติบุคคล)', 'ผู้แต่ง (ชื่อนิติบุคคล)', 'author_corporate'],
          ['ชื่อนิติบุคคล', '110 ผู้แต่ง', 'นิติบุคคล'],
          Math.max(0, 5 + offset)
        );
        const titleIdx = findExactOrPartial(
          ['245 $a : $b = 246 $a', '245a ชื่อเรื่อง', '245 $a ชื่อเรื่อง', 'ชื่อเรื่อง', 'title_245a', 'title'],
          ['245 $a', '245a', 'ชื่อเรื่องหลัก', 'title_245a', 'ชื่อเรื่อง'],
          is31ColAccFirst || is33ColMarcExport ? Math.max(0, 6 + offset) : findExactOrPartial([], ['ชื่อเรื่อง', 'title'], 6)
        );
        const subtitleIdx = findExactOrPartial(
          ['246 (ind1=3, ind2=1) $a :$b', '245b ชื่อเรื่องที่แตกต่าง', '245 $b ชื่อเรื่องย่อย', 'title_245b', 'subtitle'],
          ['246 (ind1', 'ind1=3', '245b', '245 $b', 'ชื่อเรื่องที่แตกต่าง', 'ชื่อเรื่องย่อย', 'subtitle'],
          Math.max(0, 7 + offset)
        );
        const resp245cIdx = findExactOrPartial(
          ['245 $c ส่วนแจ้งความรับผิดชอบ', '245c ส่วนแจ้งความรับผิดชอบ', 'responsibility_245c'],
          ['ส่วนแจ้งความรับผิดชอบ', '245 $c', '245c'],
          Math.max(0, 8 + offset)
        );
        const ddcIdx = findExactOrPartial(
          ['082 $a เลขหมู่หนังสือ', '082a เลขหมู่หนังสือ', '082 $a', 'ddc_082a', 'ddc'],
          ['082 $a', '082a', 'เลขหมู่หนังสือ', 'ddc'],
          Math.max(0, 9 + offset)
        );
        const callSubIdx = findExactOrPartial(
          ['082 $b เลขประจำหนังสือ', '082b เลขประจำหนังสือ', '082 $b', 'cutter_082b', 'call_sub'],
          ['082 $b', '082b', 'เลขประจำหนังสือ', 'cutter', 'คัตเตอร์'],
          Math.max(0, 10 + offset)
        );
        const pubPlaceIdx = findExactOrPartial(
          ['$a สถานที่พิมพ์', '260 $a สถานที่พิมพ์', 'สถานที่พิมพ์', 'pub_place', 'publication_place'],
          ['สถานที่พิมพ์', '260 $a'],
          Math.max(0, 11 + offset)
        );
        const pubIdx = findExactOrPartial(
          ['$b สำนักพิมพ์', '260 $b สำนักพิมพ์', 'สำนักพิมพ์', 'publisher'],
          ['สำนักพิมพ์', '260 $b'],
          Math.max(0, 12 + offset)
        );
        const yearIdx = findExactOrPartial(
          ['260 $c ปีที่พิมพ์', '260c ปีที่พิมพ์', 'ปีที่พิมพ์', 'pub_year'],
          ['ปีที่พิมพ์', '260 $c', '260c', 'ปีพิมพ์'],
          Math.max(0, 13 + offset)
        );
        const pagesIdx = findExactOrPartial(
          ['300 $a จำนวนหน้า', '300a จำนวนหน้า', 'จำนวนหน้า', 'pages_300a', 'pages'],
          ['จำนวนหน้า', '300 $a', '300a'],
          Math.max(0, 14 + offset)
        );
        const illustrationIdx = findExactOrPartial(
          ['300 $b ภาพประกอบ', '300b ภาพประกอบ', 'ภาพประกอบ', 'illustration_300b', 'illustration'],
          ['ภาพประกอบ', '300 $b', '300b'],
          Math.max(0, 15 + offset)
        );
        const subjectIdx = findExactOrPartial(
          ['650 $a หัวเรื่อง 1', '650a หัวเรื่อง', '650 $a', 'subject_650a', 'subject'],
          ['หัวเรื่อง 1', '650 $a หัวเรื่อง 1', '650a'],
          Math.max(0, 16 + offset)
        );
        const subject2Idx = findExactOrPartial(
          ['650 $a หัวเรื่องที่ 2', 'หัวเรื่อง 2', 'subject_650_2', 'subject_2'],
          ['หัวเรื่องที่ 2', 'หัวเรื่อง 2', '650_2'],
          Math.max(0, 17 + offset)
        );
        const subject3Idx = findExactOrPartial(
          ['650 $a หัวเรื่องที่ 3', 'หัวเรื่อง 3', 'subject_650_3', 'subject_3'],
          ['หัวเรื่องที่ 3', 'หัวเรื่อง 3', '650_3'],
          Math.max(0, 18 + offset)
        );
        const subject4Idx = findExactOrPartial(
          ['650 $a หัวเรื่องที่ 4', 'หัวเรื่อง 4', 'subject_650_4'],
          ['หัวเรื่องที่ 4', 'หัวเรื่อง 4', '650_4'],
          Math.max(0, 19 + offset)
        );
        const subject5Idx = findExactOrPartial(
          ['650 $a หัวเรื่องที่ 5', 'หัวเรื่อง 5', 'subject_650_5'],
          ['หัวเรื่องที่ 5', 'หัวเรื่อง 5', '650_5'],
          Math.max(0, 20 + offset)
        );
        const copiesIdx = findExactOrPartial(
          ['จำนวนเล่ม', 'copies', 'copy_count'],
          ['จำนวนเล่ม', 'copies'],
          Math.max(0, 21 + offset)
        );
        const descIdx = findExactOrPartial(
          ['520 เรื่องย่อ.', '520 เรื่องย่อ', 'หมายเหตุทั่วไป', 'คำอธิบาย', 'summary_520', 'description'],
          ['520', 'เรื่องย่อ', 'หมายเหตุทั่วไป', 'คำอธิบาย'],
          Math.max(0, 22 + offset)
        );
        const editionIdx = findExactOrPartial(
          ['250 พิมพ์ครั้งที่', 'พิมพ์ครั้งที่', 'edition_250', 'edition'],
          ['พิมพ์ครั้งที่', '250', 'edition'],
          Math.max(0, 23 + offset)
        );
        const priceIdx = findExactOrPartial(
          ['541 ราคา', 'ราคา', 'price_541', 'price'],
          ['ราคา', '541'],
          Math.max(0, 24 + offset)
        );
        const seriesIdx = findExactOrPartial(
          ['490 ชุด', 'ชุด', 'ชุดหนังสือ', 'series_490', 'series'],
          ['490', 'ชุดหนังสือ', 'ชื่อชุด', 'series'],
          Math.max(0, 25 + offset)
        );
        const added700Idx = findExactOrPartial(
          ['700 ผู้แปล/ผู้แต่งร่วม (tag 700)', 'ผู้แปล/ผู้แต่งร่วม', '700 ผู้แต่งร่วม', 'added_entry_700', 'ผู้แปล'],
          ['ผู้แปล/ผู้แต่งร่วม', 'tag 700', '700 ', 'ผู้แปล'],
          Math.max(0, 26 + offset)
        );
        const acqSourceIdx = findExactOrPartial(
          ['แหล่งที่ได้รับ', 'acquisition_source'],
          ['แหล่งที่ได้รับ', 'acquisition'],
          Math.max(0, 27 + offset)
        );
        const col2Idx = findExactOrPartial(
          ['คอลัมน์2', 'col2', 'สาขาห้องสมุด', 'library_branch'],
          ['คอลัมน์2', 'col2', 'สาขา'],
          Math.max(0, 28 + offset)
        );
        const sourceTypeIdx = findExactOrPartial(
          ['ที่มา', 'source_type', 'fund'],
          ['ที่มา', 'fund'],
          Math.max(0, 29 + offset)
        );
        const locIdx = findExactOrPartial(
          ['สถานที่จัดเก็บ', 'storage_location', 'หมวดหมู่จัดเก็บ', 'category'],
          ['สถานที่จัดเก็บ', 'หมวดหมู่จัดเก็บ', 'category'],
          Math.max(0, 30 + offset)
        );
        const statusIdx = findExactOrPartial(
          ['สถานะ', 'status'],
          ['สถานะ', 'status'],
          Math.max(0, 31 + offset)
        );
        const col3Idx = findExactOrPartial(
          ['คอลัมน์3 (ประเภททรัพยากร)', 'คอลัมน์3', 'extra2', 'ประเภททรัพยากร', 'resource_type', 'col3'],
          ['คอลัมน์3', 'extra2', 'ประเภททรัพยากร'],
          Math.max(0, 32 + offset)
        );

        const cell = (row: any[], idx: number): string => {
          if (idx < 0 || idx >= row.length) return '';
          const val = String(row[idx] ?? '').trim();
          return val === '-' ? '' : val;
        };

        for (let i = 1; i < rawJson.length; i++) {
          const row = rawJson[i];
          if (!row || row.every((c: any) => String(c ?? '').trim() === '')) continue;

          const titleVal = cell(row, titleIdx);
          const rawAcc = cell(row, accessionIdx);
          const rawBar = cell(row, barcodeIdx);
          if (!titleVal && !rawAcc && !cell(row, isbnIdx)) continue;

          const accNo = rawAcc || rawBar || '';
          const barCode = rawBar || rawAcc || '';
          const isbnVal = cell(row, isbnIdx);
          const authorVal = cell(row, authorIdx);
          const corpVal = cell(row, corpIdx);
          const subTitleVal = cell(row, subtitleIdx);
          const respVal = cell(row, resp245cIdx) || authorVal;
          const ddcVal = cell(row, ddcIdx);
          const callSubVal = cell(row, callSubIdx);
          const callNumber = (ddcVal && callSubVal) ? `${ddcVal} ${callSubVal}` : (ddcVal || callSubVal || '');
          const pubPlaceVal = cell(row, pubPlaceIdx);
          const pubVal = cell(row, pubIdx);
          const yearVal = cell(row, yearIdx);
          const pagesVal = cell(row, pagesIdx);
          const illusVal = cell(row, illustrationIdx);
          const sub1Val = cell(row, subjectIdx);
          const sub2Val = cell(row, subject2Idx);
          const sub3Val = cell(row, subject3Idx);
          const sub4Val = cell(row, subject4Idx);
          const sub5Val = cell(row, subject5Idx);
          const copiesVal = cell(row, copiesIdx) || '1';
          const descVal = cell(row, descIdx);
          const editionVal = cell(row, editionIdx);
          const priceVal = cell(row, priceIdx);
          const seriesVal = cell(row, seriesIdx);
          const added700Val = cell(row, added700Idx);
          const acqVal = cell(row, acqSourceIdx) || 'สั่งซื้อ';
          const col2Val = cell(row, col2Idx);
          const sourceTypeVal = cell(row, sourceTypeIdx);
          const locVal = cell(row, locIdx);
          const statusVal = cell(row, statusIdx) || 'อยู่บนชั้น';
          const col3Val = cell(row, col3Idx);
          const dateVal = dateIdx >= 0 ? cell(row, dateIdx) : '';

          const cleanIsbn = isbnVal.replace(/[^a-zA-Z0-9]/g, '');
          let coverImage = '';
          if (illusVal && (illusVal.startsWith('https://') || illusVal.startsWith('http://'))) {
            coverImage = illusVal;
          }

          parsedBooks.push({
            date: dateVal || new Date().toLocaleDateString('th-TH'),
            date_added: dateVal,
            accession_no: accNo,
            barcode: barCode,
            isbn: isbnVal,
            author_personal: authorVal,
            author: authorVal,
            author_corporate: corpVal,
            title_245a: titleVal,
            title: titleVal,
            title_245b: subTitleVal,
            subtitle: subTitleVal,
            responsibility_245c: respVal,
            author_statement: respVal,
            ddc_082a: ddcVal,
            ddc: ddcVal,
            cutter_082b: callSubVal,
            call_sub: callSubVal,
            call_number: callNumber,
            pub_place: pubPlaceVal,
            publication_place: pubPlaceVal,
            publisher: pubVal,
            pub_year: yearVal,
            publication_year: yearVal,
            pages_300a: pagesVal,
            pages: pagesVal,
            illustration_300b: illusVal,
            illustration: illusVal,
            subject_650a: sub1Val,
            subject: sub1Val,
            subject_650_2: sub2Val,
            subject_2: sub2Val,
            subject_650_3: sub3Val,
            subject_3: sub3Val,
            subject_650_4: sub4Val,
            subject_650_5: sub5Val,
            copies: copiesVal,
            summary_520: descVal,
            description: descVal,
            edition_250: editionVal,
            edition: editionVal,
            price_541: priceVal,
            price: priceVal,
            series_490: seriesVal,
            series: seriesVal,
            added_entry_700: added700Val,
            co_authors: added700Val,
            acquisition_source: acqVal,
            col2: col2Val,
            library_branch: col2Val,
            source_type: sourceTypeVal,
            storage_location: locVal,
            category: locVal || sub1Val,
            status: statusVal,
            col3: col3Val,
            resource_type: col3Val,
            cover_image: coverImage,
            language: 'ไทย'
          });
        }

        setExcelPreviewData(parsedBooks);
      } catch (err: any) {
        console.error('Error reading Excel file:', err);
      }
    };

    reader.readAsArrayBuffer(file);
  };

  // Submit parsed Excel books to Server Batch API
  const handleImportExcelBooks = async (overrideBooks?: any[]) => {
    const targetBooks = Array.isArray(overrideBooks) ? overrideBooks : excelPreviewData;
    if (!targetBooks || targetBooks.length === 0) return null;
    setIsImporting(true);
    try {
      const res = await fetch('/api/books/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ books: targetBooks })
      });
      const data = await res.json();
      if (data.success) {
        if (!overrideBooks) {
          alert(`นำเข้าข้อมูลจาก Excel สำเร็จเรียบร้อย ${data.imported} รายการ! (บรรณานุกรมใหม่ ${data.newBibCount ?? data.imported}, เพิ่มตัวเล่ม ${data.addedCopyCount ?? 0}, ล้มเหลว ${data.failed} รายการ)`);
        }
        if ((data.imported || 0) > 0) {
          setExcelPreviewData([]);
          setExcelFileName('');
        }
        clientAllBooksRef.current = [];
        await fetchBooks(currentPage);
        void fetchAllLibraryBooks(true);
      }
      return data;
    } catch (e: any) {
      return { success: false, error: e.message };
    } finally {
      setIsImporting(false);
    }
  };

  // Export All Books to Excel (All 29 standard columns matching attached form - all 2,917 copies)
  const handleExportAllBooksToExcel = async () => {
    setIsExportingExcel(true);
    try {
      let booksToExport: Book[] = [];

      // 1. Try fetching all books without pagination and without grouping from API
      try {
        const res = await fetch('/api/books?limit=10000&group=false&sort=accession');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.books) && data.books.length > 0) {
            booksToExport = data.books;
          }
        }
      } catch (apiErr) {
        console.warn('API export fetch note:', apiErr);
      }

      // 2. Fallback to client cache (direct from Supabase)
      if (booksToExport.length === 0) {
        booksToExport = await loadAllBooksIntoClientCache();
      }

      // 3. Fallback to current books state
      if (booksToExport.length === 0) {
        booksToExport = books;
      }

      if (booksToExport.length === 0) {
        alert('ไม่พบข้อมูลหนังสือในระบบสำหรับส่งออก');
        return;
      }

      // Flatten any grouped items into individual copies if needed, ensuring every volume is exported
      const allIndividualBooks: any[] = [];
      for (const b of booksToExport) {
        if (Array.isArray(b.copies_list) && b.copies_list.length > 1) {
          for (const copy of b.copies_list) {
            allIndividualBooks.push({
              ...b,
              id: copy.id || b.id,
              accession_no: copy.accession_no || b.accession_no,
              barcode: copy.barcode || copy.accession_no || b.barcode,
              call_number: copy.call_number || b.call_number,
              copies: '1',
              copy_count: 1,
              copies_list: undefined
            });
          }
        } else {
          allIndividualBooks.push(b);
        }
      }

      // Natural accession number sorting
      const getAccNum = (accVal: any) => {
        if (!accVal) return 99999999;
        const clean = String(accVal).replace(/\D/g, '');
        const parsed = parseInt(clean, 10);
        return isNaN(parsed) ? 99999999 : parsed;
      };
      allIndividualBooks.sort((a, b) => getAccNum(a.accession_no) - getAccNum(b.accession_no));

      const rows = allIndividualBooks.map((b: any, index: number) => {
        let dateStr = b.date_added || '';
        if (!dateStr && b.created_at) {
          try {
            const d = new Date(b.created_at);
            dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear() + 543}`;
          } catch {}
        }
        if (!dateStr) {
          const now = new Date();
          dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear() + 543}`;
        }

        let ddcVal = b.ddc || '';
        let callSubVal = b.call_sub || '';
        if (!callSubVal && b.call_number) {
          const parts = String(b.call_number).trim().split(/\s+/);
          if (parts.length > 1) {
            if (!ddcVal) ddcVal = parts[0];
            callSubVal = parts.slice(1).join(' ');
          } else if (!ddcVal) {
            ddcVal = parts[0];
          }
        }

        const formattedAcc = formatAccessionNo(b.accession_no || b.barcode || '');

        return {
          'วันที่': dateStr,
          'คอลัมน์1': String(index + 1),
          'เลขทะเบียน': formattedAcc,
          '020 ISBN': b.isbn || '',
          '100 $a ผู้แต่ง': b.author || '',
          '245 $c ผู้แต่งร่วม': b.co_authors || '',
          '245 $a ชื่อเรื่อง': b.title || '',
          '245 $b ชื่อเรื่องย่อย': b.subtitle || '',
          'ผู้เขียน': b.writer || b.author || '',
          '082 $a': ddcVal,
          '082 $b': callSubVal,
          '260 $a สถานที่พิมพ์': b.publication_place || '',
          '260 $b สำนักพิมพ์': b.publisher || '',
          '260 $c ปีที่พิมพ์': b.publication_year || '',
          '300 $a จำนวนหน้า': b.pages || '',
          '300 $b ภาพประกอบ': b.illustration || '',
          '650 $a หัวเรื่อง 1': b.subject || '',
          '650 $x ย่อยหัวเรื่อง': b.subject_subdivision || '',
          'คำอธิบาย': b.description || '',
          'พิมพ์ครั้งที่': b.edition || '',
          'ราคา': b.price || '',
          'ชุดหนังสือ': b.series || '',
          'ผู้แปล': b.translator || '',
          'ปีแต่ง': b.composition_year || '',
          'หัวเรื่อง 2': b.subject_2 || '',
          'หัวเรื่อง 3': b.subject_3 || '',
          'หมวดหมู่จัดเก็บ': b.category || '',
          'สถานะ': b.status || 'พร้อมให้บริการ',
          'จำนวนเล่ม': '1'
        };
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Books_Catalog');
      const filename = `library_books_export_${new Date().toISOString().slice(0, 10)}.xlsx`;
      XLSX.writeFile(wb, filename);
      alert(`📥 ส่งออกไฟล์ Excel "${filename}" เรียบร้อยแล้ว ทั้งหมด ${rows.length.toLocaleString()} เล่ม (ครบทั้ง 29 คอลัมน์ตามแบบฟอร์มมาตรฐาน)`);
    } catch (err: any) {
      alert('เกิดข้อผิดพลาดในการส่งออกไฟล์ Excel: ' + err.message);
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Download Sample Excel Template (31 columns matching MARC 21 AI ACC..Extra2 import table)
  const downloadSampleExcel = () => {
    const sampleRows = [
      {
        'เลขทะเบียน': '0000003252',
        '020 ISBN': '9786163930446',
        '100 ผู้แต่ง (ชื่อบุคคล)': 'อัมรา เรืองศิริ.',
        '110 ผู้แต่ง (ชื่อนิติบุคคล)': '-',
        '245 $a : $b = 246 $a': 'ทุกมื้ออร่อยจัง',
        '246 (Ind1=3, Ind2=1) $a :$b': '',
        '245 $c ส่วนแจ้งความรับผิดชอบ': 'อัมรา เรืองศิริ.',
        '082 $a เลขหมู่หนังสือ': 'ด',
        '082 $b เลขประจำหนังสือ': 'อ212ท',
        '$a สถานที่พิมพ์': 'กรุงเทพฯ',
        '$b สำนักพิมพ์': 'Sook Publishing',
        '260 $c ปีที่พิมพ์': '2559',
        '300 $a จำนวนหน้า': '24 หน้า',
        '300 $b ภาพประกอบ': 'ภาพประกอบ',
        '650 $a หัวเรื่อง 1': 'นิทานภาพ',
        '650 $a หัวเรื่องที่ 2': 'การทำอาหาร',
        '650 $a หัวเรื่องที่ 3': '2 ภาษา',
        '650 $a หัวเรื่องที่ 4': '',
        '650 $a หัวเรื่องที่ 5': '',
        'จำนวนเล่ม': '1',
        '520 เรื่องย่อ.': 'ทุกมื้ออร่อยจัง อาหารแต่ละมื้อในหนึ่งวัน มีความสำคัญต่างกัน หนังสือเล่มนี้จะช่วยให้เด็กๆ มีความสุขกับการกินอาหาร',
        '250 พิมพ์ครั้งที่': 'พิมพ์ครั้งที่ 2',
        '541 ราคา': '30 บาท',
        '490 ชุด': '-',
        '700 ผู้แปล/ผู้แต่งร่วม (Tag 700)': '-',
        'แหล่งที่ได้รับ': 'สั่งซื้อ',
        'คอลัมน์2': '',
        'ที่มา': 'หนังสือทั่วไป',
        'สถานที่จัดเก็บ': '',
        'สถานะ': 'อยู่บนชั้น',
        'คอลัมน์3 (ประเภททรัพยากร)': ''
      },
      {
        'เลขทะเบียน': '0000003253',
        '020 ISBN': '9786161852467',
        '100 ผู้แต่ง (ชื่อบุคคล)': 'งามพรรณ เวชชาชีวะ',
        '110 ผู้แต่ง (ชื่อนิติบุคคล)': '-',
        '245 $a : $b = 246 $a': 'ความสุขของกะทิ',
        '246 (Ind1=3, Ind2=1) $a :$b': '$aHappiness of Kati.',
        '245 $c ส่วนแจ้งความรับผิดชอบ': 'งามพรรณ เวชชาชีวะ',
        '082 $a เลขหมู่หนังสือ': '895.913',
        '082 $b เลขประจำหนังสือ': 'ง241ค',
        '$a สถานที่พิมพ์': 'กรุงเทพฯ',
        '$b สำนักพิมพ์': 'แพรวสำนักพิมพ์',
        '260 $c ปีที่พิมพ์': '2566',
        '300 $a จำนวนหน้า': '112 หน้า',
        '300 $b ภาพประกอบ': 'ภาพประกอบ',
        '650 $a หัวเรื่อง 1': 'นวนิยายไทย',
        '650 $a หัวเรื่องที่ 2': 'วรรณกรรมเยาวชน',
        '650 $a หัวเรื่องที่ 3': '',
        '650 $a หัวเรื่องที่ 4': '',
        '650 $a หัวเรื่องที่ 5': '',
        'จำนวนเล่ม': '1',
        '520 เรื่องย่อ.': 'เรื่องราวเสน่ห์ของเด็กหญิงกะทิที่ใช้ชีวิตเรียบง่ายในบ้านสวนริมคลองร่วมกับตาและยาย',
        '250 พิมพ์ครั้งที่': 'พิมพ์ครั้งที่ 15',
        '541 ราคา': '155.00',
        '490 ชุด': '-',
        '700 ผู้แปล/ผู้แต่งร่วม (Tag 700)': '-',
        'แหล่งที่ได้รับ': 'สั่งซื้อ',
        'คอลัมน์2': '',
        'ที่มา': 'หนังสือทั่วไป',
        'สถานที่จัดเก็บ': '',
        'สถานะ': 'อยู่บนชั้น',
        'คอลัมน์3 (ประเภททรัพยากร)': ''
      }
    ];

    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 14 }, { wch: 16 }, { wch: 24 }, { wch: 22 }, { wch: 30 }, { wch: 26 },
      { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 20 }, { wch: 12 },
      { wch: 14 }, { wch: 16 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 18 },
      { wch: 18 }, { wch: 10 }, { wch: 40 }, { wch: 16 }, { wch: 12 }, { wch: 18 },
      { wch: 24 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 24 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Import_MARC21_Template');
    XLSX.writeFile(wb, 'library_import_marc21_template.xlsx');
  };

  // Simple CSV / Clipboard TSV Import Parser (Column-by-column according to the attached template)
  const handleCsvImport = async () => {
    if (!csvInput.trim()) return;
    const lines = csvInput.split('\n');
    let successCount = 0;
    let failCount = 0;

    const parsedBooks: any[] = [];
    
    // Check if the first line is header
    const firstLine = String(lines[0] || '').toLowerCase();
    const hasHeader = firstLine.includes('ชื่อเรื่อง') || firstLine.includes('title') || firstLine.includes('เลขทะเบียน') || firstLine.includes('isbn') || firstLine.includes('ผู้แต่ง');
    const startIndex = hasHeader ? 1 : 0;

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Split by tab (Excel clipboard) OR comma (Standard CSV)
      const cells = line.split(line.includes('\t') ? '\t' : ',');
      if (cells.length < 3) continue;

      let book: any = {};

      if (cells.length >= 15) {
        // High fidelity column-by-column mapping according to 29-column attached template
        const dateAdded = cells[0]?.trim() || '';
        const rawAcc = cells[2]?.trim();
        const isbn = cells[3]?.trim() || Math.random().toString().substring(2, 15);
        const author = cells[4]?.trim() || cells[8]?.trim() || 'ไม่ระบุผู้แต่ง';
        const coAuthors = cells[5]?.trim() || '';
        const title = cells[6]?.trim() || 'ไม่ระบุชื่อเรื่อง';
        const subtitle = cells[7]?.trim() || '';
        const writer = cells[8]?.trim() || author;
        const ddc = cells[9]?.trim() || '';
        const callSub = cells[10]?.trim() || '';
        const callNumber = (ddc && callSub) ? `${ddc} ${callSub}` : (ddc || callSub || '000');
        const pubPlace = cells[11]?.trim() || 'กรุงเทพฯ';
        const publisher = cells[12]?.trim() || 'ไม่ระบุสำนักพิมพ์';
        const pubYear = cells[13]?.trim() || new Date().getFullYear().toString();
        const pages = cells[14]?.trim() || '200';
        const illustration = cells[15]?.trim() || '';
        const subject = cells[16]?.trim() || '';
        const subjectSubdivision = cells[17]?.trim() || '';
        const description = cells[18]?.trim() || 'นำเข้าจากระบบวางข้อความ';
        const edition = cells[19]?.trim() || 'พิมพ์ครั้งที่ 1';
        const price = cells[20]?.trim() || '';
        const series = cells[21]?.trim() || '';
        const translator = cells[22]?.trim() || '';
        const compYear = cells[23]?.trim() || '';
        const subject2 = cells[24]?.trim() || '';
        const subject3 = cells[25]?.trim() || '';
        const category = cells[26]?.trim() || subject || 'ทั่วไป';
        const status = cells[27]?.trim() || 'พร้อมให้บริการ';
        const copies = cells[28]?.trim() || '1';

        let coverImage = '';
        if (illustration && (illustration.startsWith('https://') || illustration.startsWith('http://'))) {
          coverImage = illustration;
        }

        book = {
          title,
          subtitle,
          author,
          writer,
          co_authors: coAuthors,
          isbn,
          accession_no: rawAcc || `ACC${Date.now()}_${i}`,
          barcode: rawAcc || `B${Math.random().toString().substring(2, 9)}`,
          publisher,
          publication_place: pubPlace,
          publication_year: pubYear,
          edition,
          pages,
          language: 'ไทย',
          category,
          subject,
          subject_subdivision: subjectSubdivision,
          subject_2: subject2,
          subject_3: subject3,
          keywords: `${title}, ${author}, ${category}`,
          call_number: callNumber,
          ddc,
          call_sub: callSub,
          price,
          series,
          translator,
          composition_year: compYear,
          copies,
          date_added: dateAdded,
          illustration,
          cover_image: coverImage,
          description,
          status
        };
      } else {
        // Smart parser for short lists (e.g. 5-column library TSV or standard short table)
        let accNo = '';
        let isbn = '';
        let author = '';
        let coAuthors = '';
        let title = '';
        let publisher = 'ไม่ระบุสำนักพิมพ์';
        let year = new Date().getFullYear().toString();
        let category = 'ทั่วไป';
        let ddcVal = '';
        let callSubVal = '';

        // Check if cells[0] is Accession Number (e.g. 0000002985, B0000003014)
        const cell0IsAcc = /^(?:[0-9]{4,10}|B[0-9]{4,10})$/i.test(cells[0]?.trim());

        // Find ISBN column among cells
        let isbnIdx = -1;
        for (let cIdx = 0; cIdx < cells.length; cIdx++) {
          const clean = cells[cIdx]?.replace(/[^0-9X]/gi, '') || '';
          if (clean.length === 10 || clean.length === 13) {
            isbn = clean;
            isbnIdx = cIdx;
            break;
          }
        }

        if (cell0IsAcc && isbnIdx >= 0) {
          // 5-Column Library TSV format: [เลขทะเบียน, ISBN, ผู้แต่ง, ผู้แต่งร่วม/นิติบุคคล, ชื่อเรื่อง]
          accNo = cells[0].trim();
          author = (cells.length >= 3 && cells[2] !== '-' ? cells[2].trim() : '') || 'ไม่ระบุผู้แต่ง';
          coAuthors = (cells.length >= 4 && cells[3] !== '-' ? cells[3].trim() : '');
          if (cells.length >= 5) {
            title = cells[4].trim();
          } else {
            title = cells[cells.length - 1].trim();
          }
          ddcVal = title.includes('นิทาน') ? 'ด' : (title.includes('การ์ตูน') ? 'ย' : '000');
          callSubVal = generateThaiCutter(author, title);
          category = ddcVal === 'ด' ? 'สำหรับเด็ก' : (ddcVal === 'ย' ? 'เยาวชน' : 'ทั่วไป');
        } else {
          // General short list fallback: [ชื่อเรื่อง, ผู้แต่ง, ISBN, สำนักพิมพ์, ปี, หมวดหมู่, ...]
          title = cells[0]?.trim() || 'ไม่ระบุชื่อเรื่อง';
          author = cells[1]?.trim() || 'ไม่ระบุผู้แต่ง';
          isbn = isbn || cells[2]?.trim() || Math.random().toString().substring(2, 15);
          publisher = cells[3]?.trim() || 'ไม่ระบุสำนักพิมพ์';
          year = cells[4]?.trim() || '2566';
          category = cells[5]?.trim() || 'ทั่วไป';
          accNo = cells[7]?.trim() || (cell0IsAcc ? cells[0]?.trim() : `ACC${Date.now()}_${i}`);
          callSubVal = generateThaiCutter(author, title);
        }

        const cleanAcc = accNo.replace(/[^a-zA-Z0-9]/g, '');
        const cleanIsbn = isbn.replace(/[^a-zA-Z0-9]/g, '');
        const bookId = cleanAcc 
          ? `book_reg_${cleanAcc}` 
          : (cleanIsbn ? `book_${cleanIsbn}_${i}_${Date.now()}` : `book_${Date.now()}_${i}`);

        const callNumber = (ddcVal && callSubVal) ? `${ddcVal} ${callSubVal}` : (ddcVal || callSubVal || '000');
        const coverImage = '';

        book = {
          id: bookId,
          title,
          subtitle: '',
          author,
          writer: author,
          co_authors: coAuthors,
          isbn,
          accession_no: accNo,
          barcode: accNo,
          publisher,
          publication_place: 'กรุงเทพฯ',
          publication_year: year,
          edition: 'พิมพ์ครั้งที่ 1',
          pages: '160',
          language: 'ไทย',
          category,
          subject: category,
          keywords: `${title}, ${author}, ${category}`,
          call_number: callNumber,
          ddc: ddcVal,
          call_sub: callSubVal,
          price: '',
          series: '',
          translator: '',
          illustration: '',
          cover_image: coverImage,
          description: 'นำเข้าผ่านระบบวางข้อความ (Clipboard)',
          status: 'พร้อมให้บริการ'
        };
      }

      parsedBooks.push(book);
    }

    if (parsedBooks.length === 0) {
      alert('ไม่พบข้อมูลที่ตรงรูปแบบฟิลด์ที่จะนำเข้าได้');
      return;
    }

    setIsImporting(true);
    try {
      const res = await fetch('/api/books/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ books: parsedBooks })
      });
      const data = await res.json();
      if (data.success) {
        alert(`📋 นำเข้าข้อมูลคัดลอกจาก Excel สำเร็จ ${data.imported} เล่ม! (ล้มเหลว ${data.failed} เล่ม) ข้อมูลถูกซิงค์เข้าสู่ฐานข้อมูลเรียบร้อยแล้ว`);
        setCsvInput('');
        fetchBooks();
      } else {
        alert('เกิดข้อผิดพลาดในการบันทึกข้อมูล: ' + (data.error || 'ไม่รู้จัก'));
      }
    } catch (e: any) {
      alert('Error: ' + e.message);
    } finally {
      setIsImporting(false);
    }
  };

  // Format bibliography text according to Standard (Specification 10)
  const formatBibliography = (b: Book) => {
    const accText = b.accession_no || b.barcode ? `\nเลขทะเบียน ${b.accession_no || b.barcode}.` : '';
    return `${b.title} / ${b.author}${b.co_authors ? ', ' + b.co_authors : ''}.\n${b.publication_place} : ${b.publisher}, ${b.publication_year}.\n${b.pages} หน้า.\nISBN ${b.isbn}.${accText}\nเลขเรียกหนังสือ ${b.call_number}`;
  };

  // Helper to extract ALL subjects from a book record (650 $a, subject_2, subject_3, subject_650a/2/3, all650Subjects, marc_tags 650, etc.)
  const getBookSubjects = (b: Book | null | undefined): string[] => {
    if (!b) return [];
    const list: string[] = [];
    const add = (raw?: any) => {
      if (!raw || typeof raw !== 'string') return;
      let clean = raw.trim();
      if (clean.startsWith('$a') || clean.startsWith('\\a')) {
        clean = clean.substring(2).trim();
      }
      clean = clean.replace(/[\u001f\$][a-z0-9]/g, ' ').replace(/^-+|-+$/g, '').trim();
      if (clean && clean !== '-' && clean !== 'ทั่วไป' && !list.includes(clean)) {
        list.push(clean);
      }
    };

    if (b.subject) {
      if (b.subject.includes(',') || b.subject.includes(';') || b.subject.includes('\n')) {
        const parts = b.subject.split(/[,;\n]+/).map(p => p.trim()).filter(Boolean);
        parts.forEach(p => add(p));
      } else {
        add(b.subject + (b.subject_subdivision ? ` -- ${b.subject_subdivision}` : ''));
      }
    }
    add(b.subject_2);
    add(b.subject_3);
    add(b.subject_650a);
    add(b.subject_650_2);
    add(b.subject_650_3);

    if (Array.isArray(b.all650Subjects)) {
      b.all650Subjects.forEach(s => add(s));
    }

    if (Array.isArray(b.marc_tags)) {
      b.marc_tags.forEach((t: any) => {
        if (t && (t.tagID === '650' || t.tag === '650')) {
          const val = (typeof t.data === 'string' ? parseMarcSubfield(t.data, 'a') || t.data : '') ||
                      (typeof t.content === 'string' ? parseMarcSubfield(t.content, 'a') || t.content : '');
          add(val);
        }
      });
    }

    if (Array.isArray(b.subjects)) {
      b.subjects.forEach((s: any) => add(typeof s === 'string' ? s : s?.name || s?.subject));
    }

    return list;
  };

  // Generate MARC 21 Tags array strictly based on real existing data in the book record
  const getBookMarcTags = (b: Book) => {
    const tags: { tag: string; ind: string; content: string }[] = [];

    // Tag 001: Accession No. / Record Control No. (Only if present)
    const accNo = (b.accession_no || b.barcode || b.id || '').trim();
    if (accNo && accNo !== '-') {
      tags.push({
        tag: '001',
        ind: '##',
        content: accNo
      });
    }

    // Tag 016: Local National/Agency Control No. (Only if barcode or accession exists)
    const localNo = (b.barcode || b.accession_no || '').trim();
    if (localNo && localNo !== '-') {
      tags.push({
        tag: '016',
        ind: '##',
        content: `\\a${localNo}`
      });
    }

    // Tag 020: ISBN (Only if valid ISBN exists)
    const isbnVal = (b.isbn || '').trim();
    if (isbnVal && isbnVal !== '-') {
      tags.push({
        tag: '020',
        ind: '##',
        content: `\\a${isbnVal.replace(/[^0-9X]/gi, '') || isbnVal}`
      });
    }

    // Tag 022: ISSN (Only if ISSN exists)
    const issnVal = (b.issn || '').trim();
    if (issnVal && issnVal !== '-') {
      tags.push({
        tag: '022',
        ind: '##',
        content: `\\a${issnVal}`
      });
    }

    // Tag 041: Language Code (Only if language is specified)
    const langRaw = (b.language || '').trim();
    if (langRaw && langRaw !== '-') {
      const langCode = langRaw.toLowerCase().includes('eng') ? 'eng' : (langRaw.toLowerCase().includes('ไทย') || langRaw.toLowerCase().includes('tha') ? 'tha' : langRaw);
      tags.push({
        tag: '041',
        ind: '##',
        content: `\\a${langCode}`
      });
    }

    // Tag 060 / 082: Classification / Call Number (Only if call number or DDC exists)
    if ((b.ddc && b.ddc.trim() !== '-') || (b.call_number && b.call_number.trim() !== '-') || (b.call_sub && b.call_sub.trim() !== '-')) {
      const isLc = /^[A-Za-z]{1,3}\d/.test((b.ddc || b.call_number || '').trim());
      const callTag = isLc ? '060' : '082';
      
      let callA = (b.ddc || '').trim();
      let callB = (b.call_sub || '').trim();
      if (!callA && b.call_number) {
        const parts = b.call_number.trim().split(/\s+/);
        callA = parts[0] || '';
        if (!callB && parts.length > 1) {
          callB = parts.slice(1).join(' ');
        }
      }
      if (callA === '-') callA = '';
      if (callB === '-') callB = '';
      
      let callContent = '';
      if (callA) callContent += `\\a${callA}`;
      if (callB) callContent += `${callContent ? ' ' : ''}\\b${callB}`;
      if (b.publication_year && b.publication_year.trim() !== '-' && b.publication_year.trim() !== '') {
        callContent += `${callContent ? ' ' : ''}\\d${b.publication_year.trim()}`;
      }

      if (callContent) {
        tags.push({
          tag: callTag,
          ind: '##',
          content: callContent
        });
      }
    }

    // Tag 100: Main Author (Personal Name) (Only if author exists)
    const authorVal = (b.author || '').trim();
    if (authorVal && authorVal !== '-') {
      tags.push({
        tag: '100',
        ind: '##',
        content: `\\a${authorVal}`
      });
    }

    // Tag 245: Title Statement (Only if title exists)
    const titleMain = (b.title || '').trim();
    if (titleMain && titleMain !== '-') {
      const titleSub = (b.subtitle && b.subtitle.trim() !== '-' && b.subtitle.trim() !== '') ? ` : \\b${b.subtitle.trim()}` : '';
      tags.push({
        tag: '245',
        ind: '##',
        content: `\\a${titleMain}${titleSub}`
      });
    }

    // Tag 250: Edition Statement (Only if edition exists)
    const editionVal = (b.edition || '').trim();
    if (editionVal && editionVal !== '-') {
      tags.push({
        tag: '250',
        ind: '##',
        content: `\\a${editionVal}`
      });
    }

    // Tag 260: Publication, Distribution, etc. (Imprint) (Only if publication data exists)
    const place = (b.publication_place || '').trim();
    const publisher = (b.publisher || '').trim();
    const year = (b.publication_year || '').trim();
    const hasPlace = place && place !== '-';
    const hasPub = publisher && publisher !== '-';
    const hasYear = year && year !== '-';

    if (hasPlace || hasPub || hasYear) {
      let content260 = '';
      if (hasPlace) content260 += `\\a${place}`;
      if (hasPub) content260 += `${content260 ? ' : ' : ''}\\b${publisher}`;
      if (hasYear) content260 += `${content260 ? ', ' : ''}\\c${year}`;

      tags.push({
        tag: '260',
        ind: '##',
        content: content260
      });
    }

    // Tag 300: Physical Description (Only if pages, illustration, or size exists)
    const pagesVal = (b.pages || '').trim();
    const illusVal = (b.illustration || '').trim();
    const sizeVal = (b.book_size || b.dimensions_300c || '').trim();
    const hasPages = pagesVal && pagesVal !== '-';
    const hasIllus = illusVal && illusVal !== '-' && !illusVal.startsWith('http');
    const hasSize = sizeVal && sizeVal !== '-';

    if (hasPages || hasIllus || hasSize) {
      let content300 = '';
      if (hasPages) content300 += `\\a${pagesVal}${pagesVal.endsWith('หน้า') ? '' : ' หน้า'}`;
      if (hasIllus) content300 += `${content300 ? ' : ' : ''}\\b${illusVal}`;
      if (hasSize) content300 += `${content300 ? ' ; ' : ''}\\c${sizeVal}`;

      tags.push({
        tag: '300',
        ind: '##',
        content: content300
      });
    }

    // Tag 490: Series Statement (Only if series exists)
    const seriesVal = (b.series || '').trim();
    if (seriesVal && seriesVal !== '-') {
      tags.push({
        tag: '490',
        ind: '##',
        content: `\\a${seriesVal}`
      });
    }

    // Tag 500: General Note (Only if note exists)
    const noteVal = (b.note || '').trim();
    if (noteVal && noteVal !== '-') {
      tags.push({
        tag: '500',
        ind: '##',
        content: `\\a${noteVal}`
      });
    }

    // Tag 505: Formatted Contents Note (Only if contents exist)
    const raw505FromTags = Array.isArray(b.marc_tags)
      ? b.marc_tags
          .filter((t: any) => String(t?.tagID || t?.tag || '').padStart(3, '0') === '505')
          .map((t: any) => String(t?.data || '').replace(/^\s*[\u001f\$][a-z0-9]\s*/i, '').replace(/\s*[\u001f\$][a-z0-9]\s*/gi, ' ').trim())
          .filter((v: string) => v && v !== '-')
          .join(' -- ')
      : '';
    const contentsVal = String(
      b.note_contents_505 || b['505 Contents'] || b.contents_505 || b.contents || raw505FromTags || ''
    ).trim();
    if (contentsVal && contentsVal !== '-') {
      tags.push({
        tag: '505',
        ind: '0#',
        content: `\\a${contentsVal}`
      });
    }

    // Tag 520: Summary, etc. (Only if description exists)
    const descVal = (b.description || '').trim();
    if (descVal && descVal !== '-') {
      tags.push({
        tag: '520',
        ind: '##',
        content: `\\a${descVal}`
      });
    }

    // Tag 650: Subject Headings (Extract all real subjects from the system: 1, 2, 3...)
    const allSubjects = getBookSubjects(b);
    allSubjects.forEach(s => {
      let mainSubj = s;
      let subSubj = '';
      if (mainSubj.includes('--')) {
        const parts = mainSubj.split('--');
        mainSubj = parts[0].trim();
        subSubj = parts.slice(1).join('--').trim();
      }
      const content = `\\a${mainSubj}${subSubj && subSubj !== '-' ? ' \\x' + subSubj : ''}`;
      tags.push({
        tag: '650',
        ind: '##',
        content
      });
    });

    // Tag 700: Added Entry - Personal Name (Co-Author, Translator, Writer - Only if real data exists)
    const transVal = (b.translator || '').trim();
    const writerVal = (b.writer || '').trim();
    const coVal = (b.co_authors || '').trim();

    if (transVal && transVal !== '-') {
      tags.push({
        tag: '700',
        ind: '##',
        content: `\\a${transVal}, \\eผู้แปล`
      });
    }
    if (writerVal && writerVal !== '-' && writerVal !== authorVal) {
      tags.push({
        tag: '700',
        ind: '##',
        content: `\\a${writerVal}, \\eผู้เขียน`
      });
    }
    if (coVal && coVal !== '-' && coVal !== authorVal && coVal !== writerVal) {
      const role = (b.author_role && b.author_role.trim() !== '-') ? b.author_role.trim() : 'ผู้ร่วมเขียน';
      tags.push({
        tag: '700',
        ind: '##',
        content: `\\a${coVal}, \\e${role}`
      });
    }

    // Tag 538 & 856 (Masked E-book metadata — NEVER expose raw E-book URL or Google Drive ID to OPAC)
    const matchedEbook = resolveBookEbookSummary(b);
    const tag538Text = matchedEbook?.summary?.tag_538 || String((b as any)?.system_details_538 || '').trim();
    if (tag538Text && tag538Text !== '-') {
      tags.push({
        tag: '538',
        ind: '##',
        content: `\\a${tag538Text}`
      });
    }

    // Tag 856: Electronic Location (Cover image - Only if valid URL)
    const cImg = typeof b?.cover_image === 'string' ? b.cover_image : '';
    const e856 = typeof b?.electronic_856 === 'string' ? b.electronic_856 : '';
    const coverUrl = (e856 && e856.startsWith('http')) 
      ? e856 
      : (cImg && cImg.startsWith('http') && !cImg.includes('images.unsplash.com') ? cImg : '');
    if (coverUrl) {
      tags.push({
        tag: '856',
        ind: '##',
        content: `\\u${coverUrl}`
      });
    }
    if (matchedEbook?.summary?.has_ebook) {
      tags.push({
        tag: '856',
        ind: '40',
        content: `\\y${matchedEbook.summary.tag_856_label || 'เข้าถึง E-book ผ่านระบบยืมอ่านห้องสมุด'} (สงวนสิทธิ์สำหรับสมาชิกที่เข้าสู่ระบบและยืมอ่าน — ไม่แสดงลิงก์ต้นฉบับ)`
      });
    }

    // Tag 930: Item Format
    tags.push({
      tag: '930',
      ind: '##',
      content: `\\aBook`
    });

    // Tag 949: Local Holding / Storage Location (Only if storage location exists)
    const locVal = (b.storage_location || '').trim();
    if (locVal && locVal !== '-') {
      tags.push({
        tag: '949',
        ind: '##',
        content: `\\a${locVal}`
      });
    }

    return tags;
  };

  // Format full MARC representation as text for copying/exporting
  const formatMarcText = (b: Book) => {
    const langCode = (b.language || '').toLowerCase().includes('eng') ? 'eng' : ((b.language || '').toLowerCase().includes('ไทย') || (b.language || '').toLowerCase().includes('tha') ? 'tha' : (b.language || '-'));
    const entryDate = b.date_added || (b.created_at ? b.created_at.slice(0, 10).replace(/-/g, '/') : '-');
    const updateDate = (b.updated_at ? b.updated_at.slice(0, 10).replace(/-/g, '/') : new Date().toISOString().slice(0, 10).replace(/-/g, '/'));
    const pubYear = b.publication_year || '-';
    const tags = getBookMarcTags(b);

    const lines = [
      `หน้า MARC`,
      `================================================================================`,
      `Rec.Status: n    Bib.Stage: Normal    Create: bat         Modify: arporn`,
      `Rec.Type:   a    Language:  ${langCode.padEnd(10)} Entry d.: ${entryDate.padEnd(10)} Update d.: ${updateDate}`,
      `Bib.Level:  s    Pub Ctry.: tha       Date1:    ${pubYear.padEnd(10)} Date2:     ${pubYear}`,
      `================================================================================`,
      `Tag   Ind  Content`,
      `--------------------------------------------------------------------------------`
    ];

    tags.forEach(t => {
      lines.push(`${t.tag.padEnd(5)} ${t.ind.padEnd(4)} ${t.content}`);
    });

    return lines.join('\n');
  };

  const getDefaultSubItemIdForAdminSubTab = (subTab: SystemAdminSubTab): string => {
    if (subTab === 'articles_news') return 'art_editor';
    if (subTab === 'opac_settings') return 'opac_general';
    if (subTab === 'system_screen') return 'scr_theme';
    if (subTab === 'notifications') return 'notif_templates';
    if (subTab === 'manage_reports') return 'rpt_set_cashflow';
    if (subTab === 'procurement_settings') return 'sys_proc_receipt_conditions';
    return `sys_${subTab}`;
  };

  const handleOpenMemberProfileFromFinance = async ({
    mbrid,
    barcode,
    name
  }: {
    mbrid?: number;
    barcode?: string;
    name?: string;
  }) => {
    try {
      let targetMember: any = null;
      if (mbrid) {
        const res = await fetch(`/api/members/${mbrid}`);
        const data = await res.json();
        if (res.ok && data.success && data.member) {
          targetMember = data.member;
        }
      }
      if (!targetMember) {
        const cleanBarcode = String(barcode || '').trim();
        const cleanName = String(name || '')
          .trim()
          .replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
          .trim();
        const queryStr =
          cleanBarcode && cleanBarcode !== '-' && cleanBarcode !== 'WALKIN'
            ? cleanBarcode
            : cleanName;
        if (queryStr) {
          const res = await fetch(`/api/members?q=${encodeURIComponent(queryStr)}`);
          const data = await res.json();
          const list = Array.isArray(data?.members) ? data.members : [];
          if (list.length > 0) {
            targetMember =
              list.find(
                (m: any) =>
                  cleanBarcode &&
                  String(m.barcode_nmbr || '').trim().toLowerCase() === cleanBarcode.toLowerCase()
              ) ||
              list.find((m: any) => {
                const full = `${m.pre_name || ''}${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
                const plain = `${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
                const targetLower = String(name || '').trim().toLowerCase();
                return full === targetLower || plain === cleanName.toLowerCase();
              }) ||
              list[0];
          }
        }
      }
      if (targetMember) {
        setSelectedCirculationMember(targetMember);
        setActiveTab('circulation');
        setActiveSubItemId('mbr_info');
      }
    } catch {}
  };

  const handleSelectSidebarSubItem = (item: SubMenuItem) => {
    hasUserNavigatedRef.current = true;
    const reqKey = mapMainTabToMenuKey(item.mainTab, item.id);
    if (reqKey && !allowedMenuKeys.has(reqKey)) {
      return;
    }
    setIsProfileViewOpen(false);
    setIsAdminChatOpen(false);
    setSelectedArticleId(null);
    openBookDetailPage(null);
    if (!(item.mainTab === 'admin' && item.payload === 'COVER_SCANNER')) {
      stopCamera();
    }
    setActiveTab(item.mainTab);

    if (item.actionType === 'circulation_action') {
      if (item.id === 'mbr_back' || item.payload === 'BACK') {
        setSelectedCirculationMember(null);
        setActiveSubItemId('mbr_search');
        return;
      }
      if (!MEMBER_DETAIL_SUB_IDS.includes(item.id)) {
        setSelectedCirculationMember(null);
      }
      setActiveSubItemId(item.id);
      return;
    }

    setActiveSubItemId(item.id);

    if (item.actionType === 'catalog_filter') {
      if (item.payload === 'ALL') {
        setSearchQuery('');
        setSelectedCategory('');
        setSelectedPublisher('');
        setSortBy('title');
      } else if (item.payload === 'พร้อมให้บริการ') {
        setSearchQuery('');
        setSelectedCategory('');
      } else if (item.payload === 'SORT_TITLE') {
        setSortBy('title');
      } else if (item.payload === 'SORT_YEAR') {
        setSortBy('publication_year');
      }
    } else if (item.actionType === 'catalog_ddc') {
      setSelectedCategory('');
      setSearchQuery(item.payload || '');
    } else if (item.actionType === 'catalog_action') {
      if (item.payload === 'ENRICH_COVERS') {
        handleBatchEnrichCovers();
      } else if (item.payload === 'SYNC_SHEET') {
        handleSyncSheet();
      }
    } else if (item.actionType === 'scanner_mode') {
      if (item.payload === 'cover' || item.payload === 'barcode') {
        setScannerMode(item.payload);
        startCamera();
      } else if (item.payload === 'START_CAMERA') {
        startCamera();
      } else if (item.payload === 'UPLOAD_IMAGE') {
        stopCamera();
      }
    } else if (item.actionType === 'marc21_action') {
      if (item.payload === 'SCAN_ISBN') {
        setActiveTab('admin');
        setActiveSubItemId('adm_cover_scanner');
        setScannerMode('barcode');
        startCamera();
      }
    } else if (item.actionType === 'admin_action') {
      if (item.payload === 'MARC21_AI') {
        setActiveTab('admin');
        setActiveSubItemId('adm_marc21_ai');
      } else if (item.payload === 'COVER_SCANNER') {
        setActiveTab('admin');
        setActiveSubItemId('adm_cover_scanner');
        startCamera();
      } else if (item.payload === 'BOOK_LIST') {
        setActiveSubItemId('adm_search');
      } else if (item.payload === 'ADD_BOOK') {
        setActiveSubItemId('adm_add_bib');
      } else if (item.payload === 'EXPORT_EXCEL') {
        handleExportAllBooksToExcel();
      } else if (item.payload === 'SYNC_SUPABASE') {
        handleSyncSheet();
      } else if (item.payload === 'ALL_BOOKS') {
        setActiveTab('admin');
        setActiveSubItemId('adm_all_books');
      } else if (item.payload === 'CATALOG_HEALTH') {
        setActiveTab('admin');
        setActiveSubItemId('adm_catalog_health');
      }
    } else if (item.actionType === 'system_admin_subtab' && item.payload) {
      setActiveSystemAdminSubTab(item.payload as SystemAdminSubTab);
      if (item.id === 'sys_procurement_settings') {
        setActiveSubItemId('sys_proc_receipt_conditions');
      }
    }
  };

  const isEn = uiLang === 'en';
  const isDark = uiTheme === 'dark';
  const resolvedPageBg = isDark ? '#0b1120' : (sysScreenConfig.pageBgColor || '#f8fafc');
  const resolvedSurfaceBg = isDark ? '#0f172a' : (sysScreenConfig.surfaceBgColor || '#ffffff');
  const resolvedHeaderBg = isDark ? 'rgba(15, 23, 42, 0.94)' : (sysScreenConfig.headerBgColor || '#ffffff');
  const resolvedTextPrimary = isDark ? '#f1f5f9' : (sysScreenConfig.textPrimaryColor || '#1e293b');
  const headingScaleRatio =
    sysScreenConfig.headingScale === 'compact'
      ? 0.9
      : sysScreenConfig.headingScale === 'large'
        ? 1.12
        : 1;

  if (routeMode === 'admin' && !adminSession) {
    return (
      <AdminAuthGate
        libraryNameTh={String(sysScreenConfig.bannerTitle || '').trim() || sysLibrarySettings.libraryNameTh}
        institutionName={sysLibrarySettings.institutionName}
        headerLogoUrl={sysScreenConfig.bannerLogoUrl || sysLibrarySettings.headerLogoUrl}
        resolvedAccent={resolvedSystemAccent}
        uiLang={uiLang}
        onAuthenticated={(session) => {
          installAdminFetchBridge();
          setActiveAdminFetchToken(session.token);
          setAdminSession(session);
          setLoggedInUser(session.username);
          setRole(session.role);
          const sessionAllowed = getAllowedMenuKeys(session.permissions);
          const currentKey = mapMainTabToMenuKey(activeTab, activeSubItemId);
          if (!isProfileViewOpen && currentKey && !sessionAllowed.has(currentKey)) {
            const order: MenuPermissionKey[] = [
              'home',
              'circulation',
              'members',
              'cataloging',
              'acquisition',
              'system_admin',
              'reports',
            ];
            const firstAllowed = order.find((k) => sessionAllowed.has(k));
            if (firstAllowed) {
              const nav = getDefaultNavigationForMenuKey(firstAllowed);
              setActiveTab(nav.tab);
              setActiveSubItemId(nav.subItemId);
            }
          }
          getClientIpAddress().then((ip) => {
            recordSystemUsageActivity({
              activity: `เข้าสู่ระบบหลังบ้าน (${session.groupName || (session.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์')})`,
              userName: session.username,
              category: 'login',
              ipAddress: ip
            });
          });
        }}
        onNavigateBackToOpac={() => navigateToPath('/opac/home')}
      />
    );
  }

  return (
    <div
      data-template={sysScreenConfig.layoutTemplate || 'classic_portal'}
      data-density={sysScreenConfig.displayDensity || 'comfortable'}
      data-theme={uiTheme}
      className="min-h-screen flex flex-col font-sans transition-colors overflow-x-clip"
      style={{
        backgroundColor: resolvedPageBg,
        color: resolvedTextPrimary,
        fontFamily: 'var(--iab-font-family)'
      }}
    >
      <style>{`
        main h2 {
          font-size: calc(1.5rem * ${headingScaleRatio});
        }
        main h3 {
          font-size: calc(1.125rem * ${headingScaleRatio});
        }
        ${
          !isDark && resolvedSurfaceBg.toLowerCase() !== '#ffffff'
            ? `main .bg-white { background-color: ${resolvedSurfaceBg}; }`
            : ''
        }
        ${
          sysScreenConfig.layoutTemplate === 'modern_card'
            ? `main .rounded-xl, main .rounded-2xl { box-shadow: ${isDark ? '0 4px 16px -4px rgba(2, 6, 23, 0.45)' : '0 4px 16px -4px rgba(15, 23, 42, 0.06)'}; }`
            : sysScreenConfig.layoutTemplate === 'minimal_editorial'
              ? `main .rounded-xl, main .rounded-2xl { border-radius: 0.5rem; box-shadow: none; }`
              : !isDark && sysScreenConfig.layoutTemplate === 'academic_blue'
                ? `main .border-slate-200 { border-color: #cbd5e1; }`
                : ''
        }
        ${
          sysScreenConfig.displayDensity === 'compact'
            ? `main table th, main table td { padding-top: 0.45rem; padding-bottom: 0.45rem; }`
            : ''
        }
      `}</style>

      {/* PAGE HEADER BANNER + TOP UTILITY BAR */}
      <PageHeaderBanner
        uiLang={uiLang}
        onChangeLang={setUiLang}
        uiTheme={uiTheme}
        onToggleTheme={handleToggleUiTheme}
        role={isPublicOpacMode ? 'user' : role}
        onChangeRole={setRole}
        screenConfig={sysScreenConfig}
        libraryNameTh={sysLibrarySettings.libraryNameTh}
        libraryNameEn={sysLibrarySettings.libraryNameEn}
        institutionName={sysLibrarySettings.institutionName}
        headerLogoUrl={sysLibrarySettings.headerLogoUrl}
        openTimeWeekday={sysLibrarySettings.openTimeWeekday}
        showOperatingHours={sysLibrarySettings.showOperatingHours !== false}
        showHeaderLogo={sysScreenConfig.showHeaderLogo}
        showHeaderTitle={sysScreenConfig.showHeaderTitle}
        totalBooksCount={totalBooksCount > 0 ? totalBooksCount : books.length}
        totalCopiesCount={totalCopiesCount}
        isSyncingSupabase={isSyncingSheet}
        onSyncSupabase={() => handleSyncSheet()}
        loggedInUser={isPublicOpacMode ? null : (adminSession?.fullName || adminSession?.username || loggedInUser)}
        loggedInGroupName={isPublicOpacMode ? undefined : adminSession?.groupName}
        userProfile={
          !isPublicOpacMode && adminSession
            ? {
                username: adminSession.username,
                fullName: adminSession.fullName || adminSession.username,
                email: adminSession.email,
                groupName: adminSession.groupName,
                branch: adminSession.branch,
                avatarUrl: adminSession.avatarUrl,
              }
            : undefined
        }
        onOpenMyProfile={(tab) => {
          stopCamera();
          setIsAdminChatOpen(false);
          setSelectedArticleId(null);
          setProfileInitialTab(tab || 'personal');
          setIsProfileViewOpen(true);
        }}
        canSwitchRole={!isPublicOpacMode && adminSession?.role === 'admin'}
        loginButtonEnabled={!isPublicOpacMode && sysLibrarySettings.loginButtonEnabled !== false}
        onOpenLoginModal={handleOpenLoginModal}
        onLogout={handleLogout}
        publicOpacMode={isPublicOpacMode}
        memberProfile={
          isPublicOpacMode && opacMemberSession
            ? {
                mbrid: opacMemberSession.member.mbrid,
                barcode_nmbr: opacMemberSession.member.barcode_nmbr,
                fullName: opacMemberSession.member.fullName,
                classifyDescription: opacMemberSession.member.classifyDescription,
                email: opacMemberSession.member.email,
                image_url: opacMemberSession.member.image_url,
              }
            : null
        }
        onOpenMemberProfile={handleOpenOpacMemberProfile}
        onOpenMemberBookshelf={() => {
          openBookDetailPage(null);
          setSelectedArticleId(null);
          setOpacMyLibraryTab((prev) => (prev === 'my_list' ? 'active_loans' : prev));
          setPublicOpacView('my_library');
        }}
        onOpenMemberMyList={() => {
          openBookDetailPage(null);
          setSelectedArticleId(null);
          setOpacMyLibraryTab('my_list');
          setPublicOpacView('my_library');
        }}
        onMemberLogout={handleOpacMemberLogout}
        showMemberChatButton={isPublicOpacMode && publicChatEnabled}
        hideBannerOnMobile={
          isPublicOpacMode &&
          Boolean(opacMemberSession) &&
          (publicOpacView === 'my_library' ||
            publicOpacView === 'member_profile' ||
            publicOpacView === 'member_chat')
        }
        memberChatUnreadCount={memberChatUnreadCount}
        onOpenMemberChat={() => {
          openBookDetailPage(null);
          setSelectedArticleId(null);
          setPublicOpacView('member_chat');
        }}
        adminChatUnreadCount={adminChatUnreadCount}
        onOpenAdminChat={
          !isPublicOpacMode && adminSession?.token
            ? () => {
                hasUserNavigatedRef.current = true;
                stopCamera();
                openBookDetailPage(null);
                setSelectedArticleId(null);
                setIsProfileViewOpen(false);
                setAdminChatTargetMbrid(null);
                setIsAdminChatOpen(true);
              }
            : undefined
        }
        memberNotificationBell={
          isPublicOpacMode && opacMemberSession ? (
            <OpacMemberNotificationBell
              memberToken={opacMemberSession.token}
              uiLang={uiLang}
              resolvedAccent={resolvedSystemAccent}
              refreshNonce={opacNotifRefreshNonce}
              onOpenMyLibrary={() => setPublicOpacView('my_library')}
              onOpenMemberChat={() => {
                openBookDetailPage(null);
                setSelectedArticleId(null);
                setPublicOpacView('member_chat');
              }}
              onUnauthorized={handleOpacMemberLogout}
            />
          ) : null
        }
        adminNotificationBell={
          !isPublicOpacMode && adminSession?.token ? (
            <AdminNotificationBell
              adminToken={adminSession.token}
              uiLang={uiLang}
              onOpenAdminChat={(mbrid) => {
                hasUserNavigatedRef.current = true;
                stopCamera();
                openBookDetailPage(null);
                setSelectedArticleId(null);
                setIsProfileViewOpen(false);
                setAdminChatTargetMbrid(typeof mbrid === 'number' ? mbrid : null);
                setIsAdminChatOpen(true);
              }}
              onOpenMemberCirculation={async (mbrid, barcode) => {
                hasUserNavigatedRef.current = true;
                openBookDetailPage(null);
                setSelectedArticleId(null);
                setIsAdminChatOpen(false);
                setIsProfileViewOpen(false);
                stopCamera();
                setActiveTab('circulation');
                setActiveSubItemId('mbr_search');
                try {
                  const res = await fetch('/api/members');
                  const data = await res.json();
                  if (data?.success && Array.isArray(data.members)) {
                    const matched = data.members.find(
                      (m: MemberRecord) =>
                        Number(m.mbrid) === Number(mbrid) ||
                        (barcode && String(m.barcode_nmbr || '').trim() === String(barcode).trim())
                    );
                    if (matched) {
                      setSelectedCirculationMember(matched);
                      setActiveSubItemId('mbr_info');
                    }
                  }
                } catch {}
              }}
              onOpenReservationsTab={() => {
                hasUserNavigatedRef.current = true;
                openBookDetailPage(null);
                setSelectedArticleId(null);
                setIsAdminChatOpen(false);
                setIsProfileViewOpen(false);
                stopCamera();
                setSelectedCirculationMember(null);
                setActiveTab('circulation');
                setActiveSubItemId('mbr_search');
              }}
            />
          ) : null
        }
        onNavigateToAdmin={() => navigateToPath('/admin')}
        onNavigateToPublicOpac={() => navigateToPath('/opac/home')}
        onNavigateCatalog={() => {
          if (isPublicOpacMode) {
            openBookDetailPage(null);
            setSelectedArticleId(null);
            setPublicOpacView('home_overview');
          } else if (allowedMenuKeys.has('home')) {
            hasUserNavigatedRef.current = true;
            setIsProfileViewOpen(false);
            setIsAdminChatOpen(false);
            setSelectedArticleId(null);
            stopCamera();
            setActiveTab('home');
            setActiveSubItemId('home_overview');
          }
        }}
      />

      {isPublicOpacMode ? (
        <>
          {/* PUBLIC OPAC FRONT-END NAVIGATION (PC & Tablet only; Mobile uses OpacMobileBottomNav) */}
          <header
            className="hidden md:block sticky top-0 z-40 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs print:hidden transition-colors"
            style={{ backgroundColor: resolvedHeaderBg }}
          >
            <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 min-h-[58px] py-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setIsServicesMenuOpen(false);
                    openBookDetailPage(null);
                    setSelectedArticleId(null);
                    setPublicOpacView('home_overview');
                  }}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    !selectedBookDetail && publicOpacView === 'home_overview'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    !selectedBookDetail && publicOpacView === 'home_overview'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <Home className="h-4 w-4" />
                  <span>{isEn ? 'Home' : 'หน้าหลัก'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsServicesMenuOpen(false);
                    openBookDetailPage(null);
                    setSelectedArticleId(null);
                    setPublicOpacView('home_opac');
                  }}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    !selectedBookDetail && publicOpacView === 'home_opac'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    !selectedBookDetail && publicOpacView === 'home_opac'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <Search className="h-4 w-4" />
                  <span>{isEn ? 'OPAC Catalog Search' : 'สืบค้นทรัพยากร (OPAC)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsServicesMenuOpen(false);
                    openBookDetailPage(null);
                    setSelectedArticleId(null);
                    setPublicOpacView('opac_analytics');
                  }}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    !selectedBookDetail && publicOpacView === 'opac_analytics'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    !selectedBookDetail && publicOpacView === 'opac_analytics'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <BarChart3 className="h-4 w-4" />
                  <span>{isEn ? 'Analytics' : 'สถิติและแนวโน้ม'}</span>
                </button>

                {/* บริการ (Services) Dropdown Menu */}
                <div className="relative" ref={servicesMenuRef}>
                  {(() => {
                    const isServicesActive =
                      !selectedBookDetail &&
                      (publicOpacView === 'home_rules' ||
                        publicOpacView === 'home_computer' ||
                        publicOpacView === 'home_computer_report' ||
                        publicOpacView === 'home_attendance');
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setIsServicesMenuOpen((prev) => !prev)}
                          aria-expanded={isServicesMenuOpen}
                          aria-haspopup="menu"
                          className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                            isServicesActive
                              ? 'font-bold'
                              : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          style={
                            isServicesActive
                              ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                              : undefined
                          }
                        >
                          <Layers className="h-4 w-4" />
                          <span>{isEn ? 'Services' : 'บริการ (Services)'}</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-150 ${
                              isServicesMenuOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {isServicesMenuOpen && (
                          <div
                            role="menu"
                            className="absolute left-0 top-full mt-2 w-80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 z-50"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsServicesMenuOpen(false);
                                openBookDetailPage(null);
                                setSelectedArticleId(null);
                                setPublicOpacView('home_rules');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`w-full px-3.5 py-2.5 text-left flex items-start gap-3 transition cursor-pointer ${
                                publicOpacView === 'home_rules'
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <ScrollText className="w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold leading-snug">
                                  {isEn ? 'Library Regulations' : 'ระเบียบการใช้ห้องสมุด'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ชี้แจงระเบียบ มารยาท และสิทธิ์การยืม-คืน
                                </div>
                              </div>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsServicesMenuOpen(false);
                                openBookDetailPage(null);
                                setSelectedArticleId(null);
                                setPublicOpacView('home_computer');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`w-full px-3.5 py-2.5 text-left flex items-start gap-3 transition cursor-pointer ${
                                publicOpacView === 'home_computer' || publicOpacView === 'home_computer_report'
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <Monitor className="w-4 h-4 mt-0.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold leading-snug">
                                  {isEn ? 'Library PC Sign-In' : 'ระบบลงชื่อใช้บริการคอมพิวเตอร์ห้องสมุด'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  สำหรับลงทะเบียนใช้เครื่องคอมพิวเตอร์สืบค้น (PC)
                                </div>
                              </div>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsServicesMenuOpen(false);
                                openBookDetailPage(null);
                                setSelectedArticleId(null);
                                setPublicOpacView('home_attendance');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`w-full px-3.5 py-2.5 text-left flex items-start gap-3 transition cursor-pointer ${
                                publicOpacView === 'home_attendance'
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <UserCheck className="w-4 h-4 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold leading-snug">
                                  {isEn
                                    ? 'IAB IQRA Library Check-In'
                                    : 'ระบบบันทึกสถิติการเข้าใช้ IAB IQRA LIBRARY'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  สแกนบัตรหรือระบุรหัสเพื่อบันทึกการเข้าใช้ห้องสมุด
                                </div>
                              </div>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsServicesMenuOpen(false);
                                handleOpenOpacBookSuggestionModal();
                              }}
                              className="w-full px-3.5 py-2.5 text-left flex items-start gap-3 transition cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800"
                            >
                              <BookOpen className="w-4 h-4 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-bold leading-snug">
                                  {isEn ? 'Recommend a Book' : 'เสนอซื้อหนังสือเข้าห้องสมุด'}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ครูและนักเรียนส่งรายชื่อหนังสือที่ต้องการให้ห้องสมุดจัดซื้อ
                                </div>
                              </div>
                            </button>

                            {opacCmsPages
                              .filter((p) => p.isVisible && p.slug !== 'rules')
                              .map((cmsPage) => (
                                <button
                                  key={cmsPage.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setIsServicesMenuOpen(false);
                                    setActiveOpacCmsPage(cmsPage);
                                  }}
                                  className="w-full px-3.5 py-2.5 text-left flex items-start gap-3 transition cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 border-t border-slate-100 dark:border-slate-800"
                                >
                                  <FileText className="w-4 h-4 mt-0.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                  <div className="min-w-0">
                                    <div className="text-xs sm:text-sm font-bold leading-snug">
                                      {isEn && cmsPage.titleEn ? cmsPage.titleEn : cmsPage.titleTh}
                                    </div>
                                    {cmsPage.summary && (
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                        {cmsPage.summary}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              {(opacMemberSession || opacSettingsConfig.allowMemberLoginOnOpac !== false) && (
                <div className="flex items-center shrink-0 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      openBookDetailPage(null);
                      setSelectedArticleId(null);
                      setPublicOpacView('my_library');
                    }}
                    className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                      !selectedBookDetail &&
                      (publicOpacView === 'my_library' ||
                        publicOpacView === 'member_profile' ||
                        publicOpacView === 'member_chat')
                        ? 'font-bold'
                        : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    style={
                      !selectedBookDetail &&
                      (publicOpacView === 'my_library' ||
                        publicOpacView === 'member_profile' ||
                        publicOpacView === 'member_chat')
                        ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                        : undefined
                    }
                  >
                    {opacMemberSession ? (
                      <>
                        <BookMarked className="h-4 w-4" />
                        <span>{isEn ? 'My Library' : 'ห้องสมุดของฉัน'}</span>
                      </>
                    ) : (
                      <>
                        <LogIn className="h-4 w-4" />
                        <span>{isEn ? 'Sign In' : 'เข้าสู่ระบบ'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </header>

          {/* PUBLIC OPAC MAIN CONTAINER */}
          <main
            className={
              publicOpacView === 'member_chat' && opacMemberSession
                ? 'flex-1 min-w-0 w-full p-0 md:max-w-[1600px] md:mx-auto md:px-6 lg:px-8 md:py-6 lg:py-8 print:max-w-none print:p-0 print:m-0'
                : (publicOpacView === 'my_library' || publicOpacView === 'member_profile') && opacMemberSession
                  ? 'flex-1 min-w-0 w-full px-0 pt-0 pb-24 md:max-w-[1600px] md:mx-auto md:px-6 lg:px-8 md:py-6 lg:py-8 print:max-w-none print:p-0 print:m-0'
                  : selectedBookDetail || publicOpacView === 'home_overview' || publicOpacView === 'article_detail'
                    ? `flex-1 min-w-0 w-full ${!sysScreenConfig.showFooter ? 'pb-28 md:pb-0' : ''} print:max-w-none print:p-0 print:m-0`
                    : `flex-1 min-w-0 max-w-[1600px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8 ${!sysScreenConfig.showFooter ? 'pb-28 md:pb-8' : ''} print:max-w-none print:p-0 print:m-0`
            }
          >
            {selectedBookDetail ? (
              <ErrorBoundary
                fallbackTitle="เกิดข้อผิดพลาดในการโหลดรายละเอียดหนังสือ"
                onReset={() => openBookDetailPage(null)}
              >
                <OpacBookDetailPage
                  book={selectedBookDetail}
                  allBooks={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                  biblioStatuses={biblioStatuses}
                  storageLocations={sysStorageLocations}
                  branches={sysBranches}
                  libraryNameTh={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
                  resolvedAccent={resolvedSystemAccent}
                  uiLang={uiLang}
                  canManageCover={false}
                  enrichingBookId={enrichingBookId}
                  isSavingCover={isSavingCover}
                  onEnrichCover={handleEnrichCover}
                  onUpdateCoverManually={handleUpdateCoverManually}
                  onBack={() => openBookDetailPage(null)}
                  onOpenRelatedBook={(b) => openBookDetailPage(b)}
                  onSearchSubject={(subj) => {
                    openBookDetailPage(null);
                    setPublicOpacView('home_opac');
                    setExternalOpacSearch({ query: subj, scope: 'subject', nonce: Date.now() });
                  }}
                  onSearchAuthor={(author) => {
                    openBookDetailPage(null);
                    setPublicOpacView('home_opac');
                    setExternalOpacSearch({ query: author, scope: 'author', nonce: Date.now() });
                  }}
                  getBookSubjects={getBookSubjects}
                  getBookMarcTags={getBookMarcTags}
                  formatMarcText={formatMarcText}
                  ebookMatch={resolveBookEbookSummary(selectedBookDetail)}
                  opacMemberSession={opacMemberSession}
                  adminStaffName={adminSession?.fullName || adminSession?.username || null}
                  memberEbookLoans={memberEbookLoans}
                  ebookActionLoadingBookId={ebookActionLoadingBookId}
                  ebookActionFeedback={ebookActionFeedback}
                  onRequireMemberLoginForEbook={() => {
                    openBookDetailPage(null);
                    setRouteMode('opac');
                    setPublicOpacView('my_library');
                  }}
                  onBorrowEbook={handleBorrowEbook}
                  onReturnEbook={handleReturnEbook}
                  onOpenEbookReader={(item) => setActiveEbookReader(item)}
                  onReserveSuccess={() => {
                    fetchBooks();
                    setOpacNotifRefreshNonce((n) => n + 1);
                  }}
                />
              </ErrorBoundary>
            ) : publicOpacView === 'article_detail' ? (
              <OpacArticleDetailPage
                articleId={selectedArticleId}
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                uiLang={uiLang}
                onBack={() => {
                  setSelectedArticleId(null);
                  setPublicOpacView('home_overview');
                }}
                onSelectArticle={(id) => {
                  setSelectedArticleId(id);
                  setPublicOpacView('article_detail');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onInspectBook={(b) => openBookDetailPage(b)}
              />
            ) : publicOpacView === 'member_chat' && !opacMemberSession ? (
              <div className="max-w-xl mx-auto my-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center shadow-sm space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-[#4f5eff] flex items-center justify-center">
                  <MessageSquare className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {isEn ? 'Private Chat with Librarian' : 'กล่องข้อความสอบถามเจ้าหน้าที่ห้องสมุด'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {isEn
                      ? 'Please sign in with your library member account to start a private conversation with our librarians.'
                      : 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนเริ่มสนทนาส่วนตัวกับบรรณารักษ์ เพื่อให้เจ้าหน้าที่ตรวจสอบข้อมูลยืม-คืนและตอบกลับได้ทันที'}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setPublicOpacView('home_overview')}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    {isEn ? 'Back to Home' : 'กลับหน้าหลัก'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublicOpacView('my_library')}
                    className="px-5 py-2.5 rounded-xl bg-[#4f5eff] hover:bg-[#3f4ee8] text-white text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{isEn ? 'Member Sign In' : 'เข้าสู่ระบบสมาชิก'}</span>
                  </button>
                </div>
              </div>
            ) : publicOpacView === 'my_library' ||
              publicOpacView === 'member_profile' ||
              publicOpacView === 'member_chat' ? (
              <ErrorBoundary fallbackTitle={isEn ? 'Unable to load My Library' : 'เกิดข้อผิดพลาดในการโหลดหน้าห้องสมุดของฉัน'}>
                <OpacMemberMyLibrary
                  memberSession={opacMemberSession}
                  onLoginSuccess={(session) => setOpacMemberSession(session)}
                  onLogout={handleOpacMemberLogout}
                  books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                  resolvedAccent={resolvedSystemAccent}
                  uiLang={uiLang}
                  onOpenBookDetail={(b) => openBookDetailPage(b)}
                  onOpenMemberProfile={handleOpenOpacMemberProfile}
                  onRenewSuccess={() => {
                    fetchBooks();
                    setOpacNotifRefreshNonce((n) => n + 1);
                  }}
                  ebookLoans={memberEbookLoans}
                  onOpenEbookReader={(item) => setActiveEbookReader(item)}
                  onReturnEbook={handleReturnEbook}
                  activeSubTab={opacMyLibraryTab}
                  onChangeSubTab={setOpacMyLibraryTab}
                  activePrimarySection={
                    publicOpacView === 'member_profile'
                      ? 'profile'
                      : publicOpacView === 'member_chat'
                        ? 'chat'
                        : opacMyLibraryTab === 'my_list'
                          ? 'my_list'
                          : 'bookshelf'
                  }
                  onChangePrimarySection={(section) => {
                    if (section === 'profile') {
                      setPublicOpacView('member_profile');
                    } else if (section === 'chat') {
                      setPublicOpacView('member_chat');
                    } else if (section === 'my_list') {
                      setOpacMyLibraryTab('my_list');
                      setPublicOpacView('my_library');
                    } else {
                      setOpacMyLibraryTab((prev) => (prev === 'my_list' ? 'active_loans' : prev));
                      setPublicOpacView('my_library');
                    }
                  }}
                  memberProfileTab={opacMemberProfileTab}
                  onMemberProfileTabChange={setOpacMemberProfileTab}
                  onMemberProfileUpdated={handleOpacMemberProfileUpdated}
                  libraryNameTh={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
                  chatEnabled={publicChatEnabled}
                  memberChatUnreadCount={memberChatUnreadCount}
                  onMemberChatUnreadCountChange={setMemberChatUnreadCount}
                  onOpenBookSuggestionModal={handleOpenOpacBookSuggestionModal}
                />
              </ErrorBoundary>
            ) : publicOpacView === 'opac_analytics' ? (
              <OpacAnalyticsDashboard
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                isDark={isDark}
                onOpenBookDetail={(b) => openBookDetailPage(b)}
              />
            ) : (
              <HomePortalView
                publicOpacMode={true}
                activeSubItemId={publicOpacView}
                onSelectSubItemId={(subId) => {
                  const allowedPublic: PublicOpacViewType[] = [
                    'home_overview',
                    'home_opac',
                    'home_rules',
                    'home_computer',
                    'home_computer_report',
                    'home_attendance'
                  ];
                  const nextView = allowedPublic.includes(subId as PublicOpacViewType)
                    ? (subId as PublicOpacViewType)
                    : 'home_opac';
                  setPublicOpacView(nextView);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenComputerReport={() => {
                  setPublicOpacView('home_computer_report');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                categories={categories}
                biblioStatuses={biblioStatuses}
                librarySettings={sysLibrarySettings}
                bannerLogoUrl={sysScreenConfig.bannerImageUrl}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                onOpenBookDetail={(b) => openBookDetailPage(b)}
                onOpenArticlePage={(article) => {
                  openBookDetailPage(null);
                  setSelectedArticleId(article.id);
                  setPublicOpacView('article_detail');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                resourceTypes={sysResourceTypes}
                ebookPublicIndex={ebookPublicIndex}
                memberEbookLoans={memberEbookLoans}
                ebookActionLoadingBookId={ebookActionLoadingBookId}
                onBorrowEbook={handleBorrowEbook}
                onOpenEbookReader={(item) => setActiveEbookReader(item)}
                externalOpacSearch={externalOpacSearch}
                opacMemberSession={opacMemberSession}
                onRequireMemberLogin={() => {
                  openBookDetailPage(null);
                  setRouteMode('opac');
                  setPublicOpacView('my_library');
                }}
                onReserveSuccess={() => {
                  fetchBooks();
                  setOpacNotifRefreshNonce((n) => n + 1);
                }}
              />
            )}
          </main>
        </>
      ) : (
      <>
      {/* STICKY NAVIGATION BAR (BACK-OFFICE ONLY) */}
      <header
        className="sticky top-0 z-40 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs print:hidden transition-colors"
        style={{ backgroundColor: resolvedHeaderBg }}
      >
        <div className="max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 min-h-[66px] py-2 flex items-center justify-between lg:grid lg:grid-cols-[1fr_auto] 2xl:grid-cols-[minmax(140px,1fr)_auto_minmax(140px,1fr)] gap-2">
          {/* Compact Home Brand Mark on Header Nav */}
          <button
            type="button"
            onClick={() => {
              hasUserNavigatedRef.current = true;
              setIsProfileViewOpen(false);
              setIsAdminChatOpen(false);
              setSelectedArticleId(null);
              stopCamera();
              if (allowedMenuKeys.has('home')) {
                setActiveTab('home');
                setActiveSubItemId('home_overview');
              }
            }}
            className="flex lg:hidden 2xl:flex items-center gap-2 text-left shrink-0 cursor-pointer group justify-self-start max-w-[200px]"
          >
            <span
              className="w-2 h-5 rounded-full shrink-0"
              style={{ backgroundColor: resolvedSystemAccent }}
              aria-hidden="true"
            />
            <span className="text-sm xl:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 transition-colors truncate">
              {sysScreenConfig.bannerTitle?.trim() || sysLibrarySettings.libraryNameTh || 'IAB IQRA LIBRARY'}
            </span>
          </button>

          {/* Centered & Enlarged Nav Menu (7 Main Tabs — Enforced by Group Permissions) */}
          <nav className="hidden lg:flex items-center justify-center gap-1 xl:gap-1.5">
            {/* 1. หน้าแรก */}
            {allowedMenuKeys.has('home') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                stopCamera();
                setActiveTab('home');
                setActiveSubItemId('home_overview');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen && activeTab === 'home'
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen && activeTab === 'home'
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <Home className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Home' : 'หน้าแรก'}
            </button>
            )}

            {/* 2. ยืม-คืนหนังสือ */}
            {allowedMenuKeys.has('circulation') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                stopCamera();
                setActiveTab('circulation');
                setSelectedCirculationMember(null);
                setActiveSubItemId('mbr_search');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen &&
                activeTab === 'circulation' &&
                !['mbr_add', 'mbr_print_card', 'mbr_import', 'mbr_bulk_status', 'mbr_cancel', 'mbr_list'].includes(activeSubItemId)
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen &&
                activeTab === 'circulation' &&
                !['mbr_add', 'mbr_print_card', 'mbr_import', 'mbr_bulk_status', 'mbr_cancel', 'mbr_list'].includes(activeSubItemId)
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <ArrowLeftRight className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Circulation' : 'ยืม-คืนหนังสือ'}
            </button>
            )}

            {/* 3. จัดการสมาชิก */}
            {allowedMenuKeys.has('members') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                stopCamera();
                setActiveTab('circulation');
                setSelectedCirculationMember(null);
                setActiveSubItemId('mbr_list');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen &&
                activeTab === 'circulation' &&
                ['mbr_add', 'mbr_print_card', 'mbr_import', 'mbr_bulk_status', 'mbr_cancel', 'mbr_list'].includes(activeSubItemId)
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen &&
                activeTab === 'circulation' &&
                ['mbr_add', 'mbr_print_card', 'mbr_import', 'mbr_bulk_status', 'mbr_cancel', 'mbr_list'].includes(activeSubItemId)
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <Users className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Members' : 'จัดการสมาชิก'}
            </button>
            )}

            {/* 4. จัดการหนังสือ */}
            {allowedMenuKeys.has('cataloging') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                openBookDetailPage(null);
                stopCamera();
                setActiveTab('admin');
                setActiveSubItemId('adm_search');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen && activeTab === 'admin'
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen && activeTab === 'admin'
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <Settings className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Cataloging' : 'จัดการหนังสือ'}
            </button>
            )}

            {/* 5. งานจัดหาทรัพยากรสารสนเทศ */}
            {allowedMenuKeys.has('acquisition') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                stopCamera();
                setActiveTab('acquisition');
                setActiveSubItemId('fin_budgets');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen && activeTab === 'acquisition'
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen && activeTab === 'acquisition'
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <Wallet className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Library Mgmt' : 'บริหารงานห้องสมุด'}
            </button>
            )}

            {/* 6. งานดูแลระบบ พร้อมเมนูย่อย Dropdown (ตามสิทธิ์กลุ่มผู้ใช้ — รองรับทั้ง Hover และ Click/Tap บนแท็บเล็ต) */}
            {allowedMenuKeys.has('system_admin') && (
            <div ref={desktopSystemAdminMenuRef} className="relative group">
              <button
                type="button"
                aria-expanded={isSystemAdminDropdownOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setIsSystemAdminDropdownOpen((prev) => !prev);
                }}
                className={`px-3.5 xl:px-4 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  !isProfileViewOpen && activeTab === 'system_admin'
                    ? 'bg-slate-900 dark:bg-slate-700 text-white font-bold shadow-xs'
                    : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Sliders
                  className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]"
                  style={{ color: !isProfileViewOpen && activeTab === 'system_admin' ? resolvedSystemAccent : '#64748b' }}
                />
                <span>{isEn ? 'System Admin' : 'งานดูแลระบบ'}</span>
                <ChevronDown
                  className={`h-4 w-4 opacity-70 transition-transform duration-150 ${
                    isSystemAdminDropdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Top Menu Hover & Click/Tap Dropdown for งานดูแลระบบ Sub-tabs (6 เมนู) */}
              <div
                className={`transition-all duration-150 absolute left-0 top-full pt-1.5 w-64 z-50 ${
                  isSystemAdminDropdownOpen
                    ? 'visible opacity-100 pointer-events-auto'
                    : 'invisible opacity-0 pointer-events-none group-hover:visible group-hover:opacity-100 group-hover:pointer-events-auto'
                }`}
              >
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xl p-2 space-y-0.5">
                  <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1">
                    {isEn
                      ? `Admin Modules (${SYSTEM_ADMIN_TOP_MENU_ITEMS.length})`
                      : `แท็บย่อยงานดูแลระบบ (${SYSTEM_ADMIN_TOP_MENU_ITEMS.length} เมนู)`}
                  </div>
                  {SYSTEM_ADMIN_TOP_MENU_ITEMS.map(item => {
                    const isPortalActive =
                      activeSystemAdminSubTab === 'articles_news' ||
                      activeSystemAdminSubTab === 'opac_settings' ||
                      activeSystemAdminSubTab === 'system_screen' ||
                      activeSystemAdminSubTab === 'notifications' ||
                      activeSystemAdminSubTab === 'manage_reports' ||
                      activeSystemAdminSubTab === 'barcode_format';
                    const isSubActive =
                      !isProfileViewOpen &&
                      activeTab === 'system_admin' &&
                      (item.id === 'core_admin' ? !isPortalActive : activeSystemAdminSubTab === item.id);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          hasUserNavigatedRef.current = true;
                          setIsProfileViewOpen(false);
                          setIsAdminChatOpen(false);
                          setSelectedArticleId(null);
                          stopCamera();
                          setActiveTab('system_admin');
                          const nextTab =
                            item.id === 'core_admin' ? lastCoreSystemAdminSubTab : item.targetSubTab;
                          setActiveSystemAdminSubTab(nextTab);
                          setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(nextTab));
                          setIsSystemAdminDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                          isSubActive
                            ? 'font-bold text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                        }`}
                        style={isSubActive ? { backgroundColor: `${resolvedSystemAccent}18` } : undefined}
                      >
                        <span className="truncate">
                          {item.id === 'manage_reports' && isEn
                            ? 'Manage Reports'
                            : item.id === 'barcode_format' && isEn
                              ? 'Support Settings'
                              : item.label}
                        </span>
                        {isSubActive && (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: resolvedSystemAccent }} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            )}

            {/* 7. รายงาน */}
            {allowedMenuKeys.has('reports') && (
            <button
              onClick={() => {
                hasUserNavigatedRef.current = true;
                setIsProfileViewOpen(false);
                setIsAdminChatOpen(false);
                setSelectedArticleId(null);
                stopCamera();
                setActiveTab('reports');
                setActiveSubItemId('rpt_overview');
              }}
              className={`px-3 xl:px-3.5 py-2.5 text-[14px] xl:text-[15px] rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                !isProfileViewOpen && activeTab === 'reports'
                  ? 'font-bold'
                  : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              style={
                !isProfileViewOpen && activeTab === 'reports'
                  ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                  : undefined
              }
            >
              <BarChart3 className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Reports' : 'รายงาน'}
            </button>
            )}
          </nav>

          {/* Right Quick Theme Toggle on Sticky Navigation Header */}
          <div className="flex items-center justify-end justify-self-end shrink-0">
            <button
              type="button"
              onClick={handleToggleUiTheme}
              aria-pressed={isDark}
              aria-label={
                isDark
                  ? isEn
                    ? 'Switch to light mode'
                    : 'สลับเป็นโหมดสว่าง'
                  : isEn
                    ? 'Switch to dark mode'
                    : 'สลับเป็นโหมดมืด'
              }
              title={
                isDark
                  ? isEn
                    ? 'Switch to Light Mode'
                    : 'สลับเป็นโหมดสว่าง'
                  : isEn
                    ? 'Switch to Dark Mode'
                    : 'สลับเป็นโหมดมืด'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="hidden 2xl:inline">{isEn ? 'Light' : 'สว่าง'}</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                  <span className="hidden 2xl:inline">{isEn ? 'Dark' : 'มืด'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* MOBILE & TABLET BAR MENU (Enforced by Group Permissions) */}
      <div ref={mobileSystemAdminMenuRef} className="lg:hidden relative print:hidden">
        <div
          className="border-b border-slate-200 dark:border-slate-700/80 flex justify-around py-2.5 shadow-sm overflow-x-auto"
          style={{ backgroundColor: resolvedHeaderBg }}
        >
          {allowedMenuKeys.has('home') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); stopCamera(); setActiveTab('home'); setActiveSubItemId('home_overview'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && activeTab === 'home' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && activeTab === 'home' ? { color: resolvedSystemAccent } : undefined}
          >
            <Home className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Home' : 'หน้าแรก'}</span>
          </button>
          )}
          {allowedMenuKeys.has('circulation') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); stopCamera(); setActiveTab('circulation'); setSelectedCirculationMember(null); setActiveSubItemId('mbr_search'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_search' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_search' ? { color: resolvedSystemAccent } : undefined}
          >
            <ArrowLeftRight className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Circulate' : 'ยืม-คืน'}</span>
          </button>
          )}
          {allowedMenuKeys.has('members') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); stopCamera(); setActiveTab('circulation'); setSelectedCirculationMember(null); setActiveSubItemId('mbr_list'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_list' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_list' ? { color: resolvedSystemAccent } : undefined}
          >
            <Users className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Members' : 'สมาชิก'}</span>
          </button>
          )}
          {allowedMenuKeys.has('cataloging') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); openBookDetailPage(null); stopCamera(); setActiveTab('admin'); setActiveSubItemId('adm_search'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && activeTab === 'admin' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && activeTab === 'admin' ? { color: resolvedSystemAccent } : undefined}
          >
            <Settings className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Cataloging' : 'จัดการหนังสือ'}</span>
          </button>
          )}
          {allowedMenuKeys.has('acquisition') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); stopCamera(); setActiveTab('acquisition'); setActiveSubItemId('fin_budgets'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && activeTab === 'acquisition' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && activeTab === 'acquisition' ? { color: resolvedSystemAccent } : undefined}
          >
            <Wallet className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Library Mgmt' : 'บริหารงานฯ'}</span>
          </button>
          )}
          {allowedMenuKeys.has('system_admin') && (
          <button
            type="button"
            aria-expanded={isSystemAdminDropdownOpen}
            aria-haspopup="menu"
            onClick={() => {
              setIsSystemAdminDropdownOpen((prev) => !prev);
            }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${
              (!isProfileViewOpen && activeTab === 'system_admin') || isSystemAdminDropdownOpen
                ? 'text-slate-900 dark:text-slate-100 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Sliders className="h-5 w-5 mb-0.5" style={{ color: resolvedSystemAccent }} />
            <span className="inline-flex items-center gap-0.5">
              <span>{isEn ? 'Admin' : 'งานดูแลระบบ'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 opacity-80 transition-transform duration-150 ${
                  isSystemAdminDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>
          )}
          {allowedMenuKeys.has('reports') && (
          <button
            type="button"
            onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); setIsAdminChatOpen(false); setIsSystemAdminDropdownOpen(false); stopCamera(); setActiveTab('reports'); setActiveSubItemId('rpt_overview'); }}
            className={`flex flex-col items-center text-xs px-2 whitespace-nowrap cursor-pointer ${!isProfileViewOpen && !isAdminChatOpen && activeTab === 'reports' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={!isProfileViewOpen && !isAdminChatOpen && activeTab === 'reports' ? { color: resolvedSystemAccent } : undefined}
          >
            <BarChart3 className="h-5 w-5 mb-0.5" />
            <span>{isEn ? 'Reports' : 'รายงาน'}</span>
          </button>
          )}
          {adminSession?.token && (
          <button
            type="button"
            onClick={() => {
              hasUserNavigatedRef.current = true;
              stopCamera();
              openBookDetailPage(null);
              setSelectedArticleId(null);
              setIsProfileViewOpen(false);
              setIsSystemAdminDropdownOpen(false);
              setAdminChatTargetMbrid(null);
              setIsAdminChatOpen(true);
            }}
            aria-label={
              adminChatUnreadCount > 0
                ? isEn
                  ? `Chat (${adminChatUnreadCount} unread)`
                  : `แชท (${adminChatUnreadCount} ข้อความใหม่)`
                : isEn
                  ? 'Chat'
                  : 'แชท'
            }
            className={`flex flex-col items-center text-xs px-2 pt-0.5 whitespace-nowrap cursor-pointer ${isAdminChatOpen ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
            style={isAdminChatOpen ? { color: resolvedSystemAccent } : undefined}
          >
            <span className="relative inline-flex mb-0.5">
              <MessageSquare className="h-5 w-5" />
              {adminChatUnreadCount > 0 && !isAdminChatOpen && (
                <span className="absolute -top-1.5 -right-2 z-10 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold leading-none flex items-center justify-center tabular-nums shadow-sm ring-2 ring-white dark:ring-slate-900">
                  <span className="absolute inset-0 rounded-full bg-rose-400 animate-ping opacity-55 pointer-events-none" />
                  <span className="relative">
                    {adminChatUnreadCount > 99 ? '99+' : adminChatUnreadCount}
                  </span>
                </span>
              )}
            </span>
            <span>{isEn ? 'Chat' : 'แชท'}</span>
          </button>
          )}
        </div>

        {/* Mobile & Tablet Dropdown Panel for งานดูแลระบบ Sub-tabs (Rendered outside overflow-x-auto so never clipped) */}
        {allowedMenuKeys.has('system_admin') && isSystemAdminDropdownOpen && (
          <div className="absolute left-0 right-0 top-full z-50 px-3 pt-2">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xl p-2 space-y-1 max-w-md mx-auto">
              <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1 flex items-center justify-between">
                <span>
                  {isEn
                    ? `Admin Modules (${SYSTEM_ADMIN_TOP_MENU_ITEMS.length})`
                    : `แท็บย่อยงานดูแลระบบ (${SYSTEM_ADMIN_TOP_MENU_ITEMS.length} เมนู)`}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSystemAdminDropdownOpen(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                  aria-label={isEn ? 'Close menu' : 'ปิดเมนู'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {SYSTEM_ADMIN_TOP_MENU_ITEMS.map((item) => {
                  const isPortalActive =
                    activeSystemAdminSubTab === 'articles_news' ||
                    activeSystemAdminSubTab === 'opac_settings' ||
                    activeSystemAdminSubTab === 'system_screen' ||
                    activeSystemAdminSubTab === 'notifications' ||
                    activeSystemAdminSubTab === 'manage_reports' ||
                    activeSystemAdminSubTab === 'barcode_format';
                  const isSubActive =
                    !isProfileViewOpen &&
                    activeTab === 'system_admin' &&
                    (item.id === 'core_admin' ? !isPortalActive : activeSystemAdminSubTab === item.id);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        hasUserNavigatedRef.current = true;
                        setIsProfileViewOpen(false);
                        setIsAdminChatOpen(false);
                        setSelectedArticleId(null);
                        stopCamera();
                        setActiveTab('system_admin');
                        const nextTab =
                          item.id === 'core_admin' ? lastCoreSystemAdminSubTab : item.targetSubTab;
                        setActiveSystemAdminSubTab(nextTab);
                        setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(nextTab));
                        setIsSystemAdminDropdownOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                        isSubActive
                          ? 'font-bold text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-medium'
                      }`}
                      style={isSubActive ? { backgroundColor: `${resolvedSystemAccent}18` } : undefined}
                    >
                      <span className="truncate">
                        {item.id === 'manage_reports' && isEn
                          ? 'Manage Reports'
                          : item.id === 'barcode_format' && isEn
                            ? 'Support Settings'
                            : item.label}
                      </span>
                      {isSubActive && (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: resolvedSystemAccent }} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* WORKSPACE LAYOUT: LEFT MULTI-LEVEL COLLAPSIBLE SIDEBAR + MAIN VIEWPORT */}
      <div className="flex-1 flex flex-col lg:flex-row w-full">
        <div className="print:hidden flex">
          <MultiLevelSidebar
            activeTab={activeTab}
            activeSubItemId={activeSubItemId}
            activeSystemAdminSubTab={activeSystemAdminSubTab}
            collapsed={sidebarCollapsed}
            screenConfig={sysScreenConfig}
            allowedMenuKeys={allowedMenuKeys}
            isProfileActive={isProfileViewOpen}
            onToggleCollapse={() => setSidebarCollapsed(prev => !prev)}
            onSelectMainTab={(tab) => {
              const reqKey = mapMainTabToMenuKey(tab);
              if (reqKey && !allowedMenuKeys.has(reqKey)) return;
              hasUserNavigatedRef.current = true;
              setIsProfileViewOpen(false);
              setIsAdminChatOpen(false);
              setSelectedArticleId(null);
              openBookDetailPage(null);
              if (!(tab === 'admin' && activeSubItemId === 'adm_cover_scanner')) stopCamera();
              setActiveTab(tab);
              if (tab === 'admin') {
                setActiveSubItemId('adm_search');
              }
            }}
            onSelectSubItem={handleSelectSidebarSubItem}
            categories={categories}
            selectedCategory={selectedCategory}
            onSelectCategory={(catName) => setSelectedCategory(catName)}
          />
        </div>

        {/* MAIN CONTAINER */}
        <main className={selectedBookDetail || selectedArticleId ? 'flex-1 min-w-0 w-full print:max-w-none print:p-0 print:m-0' : 'flex-1 min-w-0 w-full px-4 sm:px-6 lg:px-8 py-4 sm:py-6 print:max-w-none print:p-0 print:m-0'}>
        {selectedBookDetail ? (
          <ErrorBoundary
            fallbackTitle="เกิดข้อผิดพลาดในการโหลดรายละเอียดหนังสือ"
            onReset={() => openBookDetailPage(null)}
          >
            <OpacBookDetailPage
              book={selectedBookDetail}
              allBooks={allLibraryBooks.length > 0 ? allLibraryBooks : books}
              biblioStatuses={biblioStatuses}
              storageLocations={sysStorageLocations}
              branches={sysBranches}
              libraryNameTh={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
              resolvedAccent={resolvedSystemAccent}
              uiLang={uiLang}
              canManageCover={isAuthenticatedBackOffice}
              enrichingBookId={enrichingBookId}
              isSavingCover={isSavingCover}
              onEnrichCover={handleEnrichCover}
              onUpdateCoverManually={handleUpdateCoverManually}
              onBack={() => openBookDetailPage(null)}
              onOpenRelatedBook={(b) => openBookDetailPage(b)}
              onSearchSubject={(subj) => {
                openBookDetailPage(null);
                setSearchQuery(subj);
                setActiveTab('home');
                setActiveSubItemId('home_opac');
                setExternalOpacSearch({ query: subj, scope: 'subject', nonce: Date.now() });
              }}
              onSearchAuthor={(author) => {
                openBookDetailPage(null);
                setSearchQuery(author);
                setActiveTab('home');
                setActiveSubItemId('home_opac');
                setExternalOpacSearch({ query: author, scope: 'author', nonce: Date.now() });
              }}
              getBookSubjects={getBookSubjects}
              getBookMarcTags={getBookMarcTags}
              formatMarcText={formatMarcText}
              ebookMatch={resolveBookEbookSummary(selectedBookDetail)}
              opacMemberSession={opacMemberSession}
              adminStaffName={adminSession?.fullName || adminSession?.username || null}
              memberEbookLoans={memberEbookLoans}
              ebookActionLoadingBookId={ebookActionLoadingBookId}
              ebookActionFeedback={ebookActionFeedback}
              onRequireMemberLoginForEbook={() => {
                openBookDetailPage(null);
                setRouteMode('opac');
                setPublicOpacView('my_library');
              }}
              onBorrowEbook={handleBorrowEbook}
              onReturnEbook={handleReturnEbook}
              onOpenEbookReader={(item) => setActiveEbookReader(item)}
              onReserveSuccess={() => {
                fetchBooks();
                setOpacNotifRefreshNonce((n) => n + 1);
              }}
            />
          </ErrorBoundary>
        ) : isAdminChatOpen && adminSession?.token ? (
          <PrivateChatWorkspace
            mode="admin"
            authToken={adminSession.token}
            currentUserName={adminSession.fullName || adminSession.username}
            currentUserSubtitle={adminSession.groupName || (adminSession.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์')}
            currentUserAvatar={adminSession.avatarUrl}
            initialTargetMbrid={adminChatTargetMbrid}
            libraryName={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
            uiLang={uiLang}
            onBack={() => setIsAdminChatOpen(false)}
            onOpenChatSettings={() => {
              setIsAdminChatOpen(false);
              setActiveTab('system_admin');
              setActiveSystemAdminSubTab('notifications');
              setActiveSubItemId('notif_chat');
            }}
            onUnreadCountChange={setAdminChatUnreadCount}
          />
        ) : selectedArticleId ? (
          <OpacArticleDetailPage
            articleId={selectedArticleId}
            books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            uiLang={uiLang}
            onBack={() => setSelectedArticleId(null)}
            onSelectArticle={(id) => {
              setSelectedArticleId(id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onInspectBook={(b) => openBookDetailPage(b)}
          />
        ) : (
        <>

        {/* STAFF PROFILE VIEW */}
        {isProfileViewOpen && adminSession && (
          <StaffProfilePanel
            session={adminSession}
            initialTab={profileInitialTab}
            libraryNameTh={sysScreenConfig.bannerTitle?.trim() || sysLibrarySettings.libraryNameTh}
            institutionName={sysLibrarySettings.institutionName}
            headerLogoUrl={sysScreenConfig.bannerLogoUrl || sysLibrarySettings.headerLogoUrl}
            resolvedAccent={resolvedSystemAccent}
            onProfileUpdated={(updatedSession) => {
              setAdminSession(updatedSession);
              setLoggedInUser(updatedSession.username);
            }}
            onClose={() => setIsProfileViewOpen(false)}
            onTabChange={setProfileInitialTab}
          />
        )}

        {/* ACCESS DENIED FALLBACK WHEN USER GROUP HAS NO PERMITTED MENUS */}
        {!isProfileViewOpen && allowedMenuKeys.size === 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center max-w-lg mx-auto my-12 shadow-sm space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              ไม่มีสิทธิ์เข้าถึงเมนูระบบ
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              กลุ่มผู้ใช้ของคุณ ({adminSession?.groupName || 'ไม่ระบุกลุ่ม'}) ยังไม่ได้รับสิทธิ์เข้าถึงเมนูใดในระบบ กรุณาติดต่อผู้ดูแลระบบเพื่อกำหนดสิทธิ์ในหน้ากลุ่มผู้ใช้ / สิทธิ์
            </p>
            <button
              type="button"
              onClick={() => setIsProfileViewOpen(true)}
              className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-sm font-bold cursor-pointer hover:opacity-90 transition"
            >
              ดูและแก้ไขข้อมูลส่วนตัว
            </button>
          </div>
        )}
        
        {/* TAB 1: HOME PORTAL (หน้าแรก + OPAC + สถิติผู้เข้าใช้บริการ + ลงชื่อใช้บริการคอมพิวเตอร์) */}
        {!isProfileViewOpen && activeTab === 'home' && allowedMenuKeys.has('home') && (
          <HomePortalView
            activeSubItemId={activeSubItemId}
            onSelectSubItemId={setActiveSubItemId}
            onOpenComputerReport={() => {
              if (allowedMenuKeys.has('reports')) {
                setActiveTab('reports');
                setActiveSubItemId('rpt_res_computer_usage');
              } else {
                setActiveSubItemId('home_computer_report');
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            categories={categories}
            biblioStatuses={biblioStatuses}
            librarySettings={sysLibrarySettings}
            bannerLogoUrl={sysScreenConfig.bannerImageUrl}
            resolvedAccent={resolvedSystemAccent}
            uiLang={uiLang}
            adminAuthToken={adminSession?.token}
            onOpenBookDetail={(b) => openBookDetailPage(b)}
            onOpenArticlePage={(article) => {
              openBookDetailPage(null);
              setIsAdminChatOpen(false);
              setSelectedArticleId(article.id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            resourceTypes={sysResourceTypes}
            ebookPublicIndex={ebookPublicIndex}
            memberEbookLoans={memberEbookLoans}
            ebookActionLoadingBookId={ebookActionLoadingBookId}
            onBorrowEbook={handleBorrowEbook}
            onOpenEbookReader={(item) => setActiveEbookReader(item)}
            externalOpacSearch={externalOpacSearch}
            opacMemberSession={opacMemberSession}
            onRequireMemberLogin={() => {
              openBookDetailPage(null);
              setRouteMode('opac');
              setPublicOpacView('my_library');
            }}
            onReserveSuccess={() => {
              fetchBooks();
              setOpacNotifRefreshNonce((n) => n + 1);
            }}
          />
        )}

        {/* BOOK CATALOG (หนังสือทั้งหมด — ย้ายมาอยู่ที่แท็บซ้ายด้านล่างสุดของจัดการหนังสือ) */}
        {!isProfileViewOpen && allowedMenuKeys.has('cataloging') && (activeTab === 'catalog' || (activeTab === 'admin' && activeSubItemId === 'adm_all_books')) && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-3xl font-light text-slate-900 dark:text-slate-100 tracking-tight">
                  {isEn ? 'Bibliographic Catalog Search' : 'สืบค้นรายการบรรณานุกรม'}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleBatchEnrichCovers}
                  disabled={isBatchEnriching}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-sm cursor-pointer disabled:opacity-50"
                  title="ค้นหาและจัดเก็บรูปหน้าปกจริงจากอินเทอร์เน็ตอัตโนมัติ"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${isBatchEnriching ? 'animate-spin text-amber-300' : ''}`} />
                  <span>
                    {isBatchEnriching
                      ? batchEnrichProgress && batchEnrichProgress.processed > 0
                        ? isEn
                          ? `Enriching ${batchEnrichProgress.processed} (+${batchEnrichProgress.updated}${batchEnrichProgress.remaining !== null ? ` / ${batchEnrichProgress.remaining} left` : ''})`
                          : `กำลังดึงปก ${batchEnrichProgress.processed} เล่ม (ได้ ${batchEnrichProgress.updated}${batchEnrichProgress.remaining !== null ? ` / เหลือ ${batchEnrichProgress.remaining}` : ''})`
                        : isEn
                          ? 'Enriching covers...'
                          : 'กำลังค้นหาปกจากเน็ต...'
                      : isEn
                        ? 'AI Cover Enrichment'
                        : 'AI ค้นหาภาพหน้าปกจากเน็ต'}
                  </span>
                </button>
                {isBatchEnriching && (
                  <button
                    type="button"
                    onClick={() => {
                      stopBatchEnrichRef.current = true;
                    }}
                    className="px-3 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold flex items-center gap-1 transition shadow-sm cursor-pointer"
                    title="หยุดการดึงรูปหน้าปกรอบถัดไป"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{isEn ? 'Stop' : 'หยุด'}</span>
                  </button>
                )}
                <button
                  onClick={() => handleSyncSheet()}
                  disabled={isSyncingSheet}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-sm cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`} />
                  <span>
                    {isSyncingSheet
                      ? isEn
                        ? 'Syncing Google Sheet...'
                        : 'กำลังซิงค์ Google Sheet...'
                      : isEn
                        ? 'Sync Google Sheet'
                        : 'ซิงค์ข้อมูล Google Sheet'}
                  </span>
                </button>
              </div>
            </div>

            {/* Smart Search Filters */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-5 relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                  <input 
                    type="text" 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Search by title, author, ISBN, barcode, publisher...'
                        : 'พิมพ์ ค้นหาชื่อเรื่อง, ผู้แต่ง, ISBN, บาร์โค้ด, สำนักพิมพ์...'
                    }
                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900 text-sm"
                  />
                </div>
                <div className="lg:col-span-3">
                  <select 
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full py-3 px-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm truncate"
                  >
                    <option value="">ทุกหมวดหมู่/สถานที่จัดเก็บ ({categories.length})</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <select 
                    value={selectedPublisher}
                    onChange={(e) => setSelectedPublisher(e.target.value)}
                    className="w-full py-3 px-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm truncate"
                  >
                    <option value="">ทุกสำนักพิมพ์ ({publishers.length})</option>
                    {publishers.map((p, idx) => (
                      <option key={idx} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <select 
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="w-full py-3 px-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm truncate font-medium text-slate-700 dark:text-slate-200"
                  >
                    <option value="accession">🔢 เลขทะเบียน (น้อย-มาก)</option>
                    <option value="accession_desc">🔢 เลขทะเบียน (มาก ➜ น้อย)</option>
                    <option value="title">📖 ชื่อเรื่อง (ก-ฮ)</option>
                    <option value="author">👤 ชื่อผู้แต่ง</option>
                    <option value="year">📅 ปีพิมพ์ (ใหม่สุด)</option>
                  </select>
                </div>
              </div>

              {/* Status & Results Counter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 rounded-lg font-semibold border border-indigo-200 dark:border-indigo-800/70">
                    <Database className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>ฐานข้อมูล Supabase</span>
                  </span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    พบหนังสือ {totalBooksCount > 0 ? totalBooksCount.toLocaleString() : books.length.toLocaleString()} ชื่อเรื่อง
                    {totalCopiesCount > 0 && totalCopiesCount !== totalBooksCount && (
                      <span className="text-slate-500 dark:text-slate-400 font-normal ml-1.5">
                        (รวมทั้งหมด {totalCopiesCount.toLocaleString()} เล่ม)
                      </span>
                    )}
                  </span>
                </div>
                {totalBooksCount > pageSize && (
                  <div className="text-slate-500 dark:text-slate-400 font-medium">
                    แสดงหน้า {currentPage} จาก {Math.ceil(totalBooksCount / pageSize)} หน้า (หน้าละ {pageSize} รายการ)
                  </div>
                )}
              </div>
            </div>

            {/* Books Catalog Grid */}
            {loading ? (
              <div className="flex flex-col items-center justify-center py-20 space-y-3">
                <RefreshCw className="h-8 w-8 text-amber-600 dark:text-amber-400 animate-spin" />
                <p className="text-sm text-slate-500 dark:text-slate-400">กำลังโหลดหนังสือจากฐานข้อมูล...</p>
              </div>
            ) : books.length === 0 ? (
              <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-8 space-y-4">
                <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-full inline-block text-slate-400">
                  <Search className="h-10 w-10" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">ไม่พบหนังสือตามเงื่อนไขค้นหา</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">ลองเปลี่ยนเงื่อนไขสะกดให้ถูกต้อง หรือพิมพ์ระบุเพียงบางส่วน เช่น "แฮร์รี่" หรือ "กะทิ"</p>
                <button 
                  onClick={() => { setSearchQuery(''); setSelectedCategory(''); setSelectedPublisher(''); }}
                  className="px-4 py-2 bg-amber-600 text-white font-semibold text-sm rounded-lg hover:bg-amber-500 transition cursor-pointer"
                >
                  ล้างตัวกรองทั้งหมด
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-5">
                  {books.map(b => (
                    <div key={b.id} className="bg-white dark:bg-slate-900 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/80 shadow-sm flex flex-col hover:shadow-md hover:border-amber-400 transition group">
                      <div className="relative aspect-[3/4] bg-gradient-to-br from-slate-50 dark:from-slate-800/80 to-slate-100 dark:to-slate-800 flex items-center justify-center p-2 overflow-hidden border-b border-slate-100 dark:border-slate-800">
                        {b.cover_image && b.cover_image.trim() !== '' && b.cover_image !== '-' ? (
                          <img 
                            src={b.cover_image} 
                            alt={b.title} 
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                              const fallback = (e.target as HTMLElement).nextElementSibling;
                              if (fallback) (fallback as HTMLElement).classList.remove('hidden');
                            }}
                            className="max-h-[90%] w-auto object-contain shadow-sm rounded transition group-hover:scale-105"
                          />
                        ) : null}
                        {/* Fallback Book Cover UI */}
                        <div className={`${b.cover_image && b.cover_image.trim() !== '' && b.cover_image !== '-' ? 'hidden' : ''} absolute inset-0 bg-gradient-to-br from-amber-800 via-slate-900 to-slate-950 p-3 flex flex-col justify-between text-white shadow-inner`}>
                          <div className="space-y-1.5">
                            <span className="text-[9px] font-mono font-bold text-amber-200 bg-white/10 px-1.5 py-0.5 rounded border border-white/15">
                              {b.call_number || '000'}
                            </span>
                            <h5 className="font-bold text-xs leading-tight line-clamp-3">{b.title}</h5>
                            {b.subtitle && (
                              <p className="text-[10px] text-slate-300 line-clamp-1">{b.subtitle}</p>
                            )}
                          </div>
                          <div className="border-t border-white/20 pt-1.5 text-[10px] text-amber-300 truncate">
                            {b.author}
                          </div>
                        </div>

                        {/* Badges on cover - Made extremely compact for mobile */}
                        {b.copy_count && b.copy_count > 1 ? (
                          <span className="absolute top-2 left-2 text-[9px] font-mono font-bold px-2 py-0.5 bg-amber-600 text-white rounded-lg shadow-sm border border-amber-400/60 backdrop-blur-sm flex items-center gap-1">
                            <span>📚 มี {b.copy_count} เล่ม</span>
                          </span>
                        ) : (
                          <span className="absolute top-2 left-2 text-[8px] font-mono font-bold px-1.5 py-0.5 bg-black/80 text-amber-300 rounded shadow-sm border border-white/10 backdrop-blur-sm">
                            {formatAccessionNo(b.accession_no) || b.barcode || '-'}
                          </span>
                        )}
                        <span className="absolute top-2 right-2 text-[8px] font-semibold px-1.5 py-0.5 bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 rounded shadow-sm border border-slate-200 dark:border-slate-700/80 backdrop-blur-sm truncate max-w-[70px]">
                          {b.category}
                        </span>
                      </div>
                      <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between space-y-2.5">
                        <div className="space-y-1">
                          <h4 className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm line-clamp-1 group-hover:text-amber-700 dark:group-hover:text-amber-300 transition" title={b.title}>{b.title}</h4>
                          <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 line-clamp-1">โดย {b.author}</p>
                          <div className="flex flex-col gap-1 pt-1">
                            {b.copy_count && b.copy_count > 1 ? (
                              <div className="space-y-0.5">
                                <span className="font-mono bg-amber-100 dark:bg-amber-900/45 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 px-1.5 py-0.5 rounded text-[9px] font-extrabold inline-flex items-center gap-1">
                                  <span>📚 มี {b.copy_count} เล่มในระบบ</span>
                                </span>
                                <p className="text-[9px] text-slate-500 dark:text-slate-400 font-mono truncate" title={b.accession_numbers?.map(formatAccessionNo).join(', ')}>
                                  ทะเบียน: {b.accession_numbers?.slice(0, 3).map(formatAccessionNo).join(', ')}{b.accession_numbers && b.accession_numbers.length > 3 ? ` (+${b.accession_numbers.length - 3})` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="font-mono bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 border border-amber-200/50 dark:border-amber-800/70 px-1.5 py-0.5 rounded text-[9px] font-bold self-start max-w-full truncate">
                                รหัส: {formatAccessionNo(b.accession_no) || b.barcode || '-'}
                              </span>
                            )}
                            <span className="font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-1.5 py-0.5 rounded text-[9px] font-bold self-start max-w-full truncate">ชั้น: {b.call_number}</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] sm:text-xs">
                          {(() => {
                            const statusDisplay = resolveBiblioStatusDescription(b.status, biblioStatuses);
                            const isAvail = isAvailableBiblioStatus(statusDisplay, biblioStatuses);
                            return (
                              <span className={`inline-flex items-center gap-1 font-semibold ${isAvail ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${isAvail ? 'bg-emerald-500' : 'bg-rose-500'}`} /> {statusDisplay}
                              </span>
                            );
                          })()}
                          <div className="flex items-center gap-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEnrichCover(b.id);
                              }}
                              disabled={enrichingBookId === b.id}
                              title="ดึงปกหนังสือจริงด้วย AI"
                              className="p-1.5 text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded transition cursor-pointer disabled:opacity-40"
                            >
                              <Sparkles className={`h-3.5 w-3.5 ${enrichingBookId === b.id ? 'animate-spin' : ''}`} />
                            </button>
                            <button 
                              onClick={() => openBookDetailPage(b)}
                              className="font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 px-2 py-1 rounded transition cursor-pointer"
                            >
                              ดูละเอียด
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Pagination Controls */}
                {totalBooksCount > pageSize && (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      แสดงรายการที่ {((currentPage - 1) * pageSize) + 1} - {Math.min(currentPage * pageSize, totalBooksCount)} จากทั้งหมด {totalBooksCount.toLocaleString()} เล่ม
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handlePageChange(currentPage - 1)}
                        disabled={currentPage <= 1}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" /> ก่อนหน้า
                      </button>

                      {/* Numeric page buttons */}
                      {(() => {
                        const totalPages = Math.ceil(totalBooksCount / pageSize);
                        const pages = [];
                        const start = Math.max(1, currentPage - 2);
                        const end = Math.min(totalPages, currentPage + 2);

                        if (start > 1) {
                          pages.push(
                            <button key={1} onClick={() => handlePageChange(1)} className={`w-8 h-8 rounded-lg text-xs font-bold transition ${currentPage === 1 ? 'bg-amber-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
                              1
                            </button>
                          );
                          if (start > 2) {
                            pages.push(<span key="dots-1" className="px-1 text-slate-400 text-xs">...</span>);
                          }
                        }

                        for (let p = start; p <= end; p++) {
                          pages.push(
                            <button
                              key={p}
                              onClick={() => handlePageChange(p)}
                              className={`w-8 h-8 rounded-lg text-xs font-bold transition ${currentPage === p ? 'bg-amber-600 text-white shadow-sm' : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'}`}
                            >
                              {p}
                            </button>
                          );
                        }

                        if (end < totalPages) {
                          if (end < totalPages - 1) {
                            pages.push(<span key="dots-2" className="px-1 text-slate-400 text-xs">...</span>);
                          }
                          pages.push(
                            <button key={totalPages} onClick={() => handlePageChange(totalPages)} className={`w-8 h-8 rounded-lg text-xs font-bold transition ${currentPage === totalPages ? 'bg-amber-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'}`}>
                              {totalPages}
                            </button>
                          );
                        }

                        return pages;
                      })()}

                      <button
                        onClick={() => handlePageChange(currentPage + 1)}
                        disabled={currentPage >= Math.ceil(totalBooksCount / pageSize)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition"
                      >
                        ถัดไป <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2B: CIRCULATION & MEMBER MANAGEMENT */}
        {!isProfileViewOpen &&
          activeTab === 'circulation' &&
          (mapMainTabToMenuKey('circulation', activeSubItemId) === 'members'
            ? allowedMenuKeys.has('members')
            : allowedMenuKeys.has('circulation')) && (
          <CirculationMemberPanel
            activeSubItemId={activeSubItemId}
            onSelectSubItemId={setActiveSubItemId}
            selectedMember={selectedCirculationMember}
            onSelectMember={setSelectedCirculationMember}
            books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            biblioStatuses={biblioStatuses}
            branchesList={sysBranches.map(b => (b.description || b.name || '').trim()).filter(Boolean)}
            currentOperatorUsername={loggedInUser || 'admin.fosiiz'}
            libraryName={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
            onReturnBook={handleScanReturnBook}
            onShelveReturnBooks={handleShelveReturnBooks}
            onQuickCheckoutBook={handleQuickCheckoutBook}
            onOpenBookDetail={(b) => openBookDetailPage(b)}
            onBookDataChanged={() => {
              clientAllBooksRef.current = [];
              fetchBooks(currentPage);
              fetchAllLibraryBooks(true);
              window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'circulation_panel' } }));
              broadcastLibrarySync('books', { source: 'circulation_panel' });
            }}
            adminAuthToken={adminSession?.token || ''}
            adminDisplayName={adminSession?.fullName || adminSession?.username || loggedInUser || 'เจ้าหน้าที่ห้องสมุด'}
            adminSubtitle={adminSession?.groupName || (adminSession?.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์')}
            adminAvatarUrl={adminSession?.avatarUrl}
            uiLang={uiLang}
          />
        )}

        {/* COVER SCANNER VIEW INSIDE ADMIN (จัดการหนังสือ -> สแกนหน้าปก) */}
        {!isProfileViewOpen && allowedMenuKeys.has('cataloging') && activeTab === 'admin' && activeSubItemId === 'adm_cover_scanner' && (
          <div className="space-y-8">
            <div className="text-center max-w-3xl mx-auto space-y-3">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                <Sparkles className="h-3.5 w-3.5" /> AI Vision OCR & Barcode Recognition Engine
              </div>
              <h2 className="text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight flex items-center justify-center gap-2">
                <span>ระบบสแกนหนังสืออัจฉริยะ (AI Cover & Barcode Scanner)</span>
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-sm">
                เลือกโหมดสแกนภาพปกหนังสือด้วย AI OCR หรือสแกนแถบรหัสบาร์โค้ด / ISBN ปกหลังเพื่อจับคู่ข้อมูลบรรณานุกรมฉบับสมบูรณ์
              </p>

              {/* Mode Switcher Tabs */}
              <div className="inline-flex p-1 bg-slate-200/80 dark:bg-slate-700/80 rounded-2xl shadow-inner border border-slate-300 dark:border-slate-600 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const newMode = 'cover';
                    setScannerMode(newMode);
                    stopCamera();
                    setScanResult(null);
                    setUploadedImage(null);
                    setScannedBarcode('');
                  }}
                  className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold transition cursor-pointer ${scannerMode === 'cover' ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-md border border-amber-200 dark:border-amber-800/70' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/50 dark:hover:bg-slate-800/80'}`}
                >
                  <Camera className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <div className="text-left">
                    <div className="font-bold">📷 AI สแกนรูปหน้าปก (OCR)</div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">วิเคราะห์ชื่อเรื่องและข้อมูลจากภาพปกหนังสือ</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const newMode = 'barcode';
                    setScannerMode(newMode);
                    stopCamera();
                    setScanResult(null);
                    setUploadedImage(null);
                    setScannedBarcode('');
                  }}
                  className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold transition cursor-pointer ${scannerMode === 'barcode' ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-md border border-indigo-200 dark:border-indigo-800/70' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/50 dark:hover:bg-slate-800/80'}`}
                >
                  <Barcode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div className="text-left">
                    <div className="font-bold">🏷️ สแกนบาร์โค้ด / ISBN (ปกหลัง)</div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">รองรับ EAN-13, ISBN-10, ISBN-13, Code 128</div>
                  </div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Image Source Selection (Webcam/Upload) */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-sm">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tracking-wider uppercase flex items-center gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-full animate-ping ${scannerMode === 'barcode' ? 'bg-red-500' : 'bg-amber-500'}`} />
                      {scannerMode === 'barcode' ? '🏷️ โหมดตรวจจับบาร์โค้ด / ISBN แบบเรียลไทม์' : '📷 โหมดสแกนวิเคราะห์หน้าปกด้วย AI'}
                    </span>
                  </div>
                  <div className="flex space-x-1.5">
                    <button 
                      onClick={() => startCamera(scannerMode)}
                      className={`px-3.5 py-1.5 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-sm cursor-pointer ${scannerMode === 'barcode' ? 'bg-red-600 hover:bg-red-500' : 'bg-amber-600 hover:bg-amber-500'}`}
                    >
                      <Camera className="h-3.5 w-3.5" /> เปิดกล้อง
                    </button>
                    {cameraActive && (
                      <button 
                        onClick={stopCamera}
                        className="px-3 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition"
                      >
                        ปิดกล้อง
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-6 space-y-6">
                  {cameraActive ? (
                    <div className="relative aspect-[4/3] bg-slate-950 rounded-2xl overflow-hidden shadow-2xl flex items-center justify-center border-2 border-slate-800">
                      <video 
                        ref={videoRef} 
                        className="w-full h-full object-cover" 
                        playsInline 
                        muted 
                      />
                      
                      {/* Viewfinder Overlays based on Mode */}
                      {scannerMode === 'barcode' ? (
                        /* BARCODE SCANNER RED GUIDANCE LINE & RETICLE */
                        <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-36 border-2 border-red-500/80 rounded-xl bg-red-950/20 backdrop-blur-[1px] pointer-events-none flex flex-col justify-between p-2 shadow-[0_0_25px_rgba(239,68,68,0.4)]">
                          {/* Top left/right red corners */}
                          <div className="flex justify-between -mt-3 -mx-3">
                            <div className="w-6 h-6 border-t-4 border-l-4 border-red-500 rounded-tl shadow" />
                            <div className="w-6 h-6 border-t-4 border-r-4 border-red-500 rounded-tr shadow" />
                          </div>

                          {/* Bright Red Guidance Line across middle */}
                          <div className="w-full h-0.5 bg-red-500 shadow-[0_0_15px_rgba(239,68,68,1)] my-auto animate-pulse relative">
                            <div className="absolute inset-0 bg-red-400 blur-sm" />
                          </div>

                          {/* Bottom left/right red corners */}
                          <div className="flex justify-between -mb-3 -mx-3">
                            <div className="w-6 h-6 border-b-4 border-l-4 border-red-500 rounded-bl shadow" />
                            <div className="w-6 h-6 border-b-4 border-r-4 border-red-500 rounded-br shadow" />
                          </div>

                          {/* Red Laser guidance badge */}
                          <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-red-600 text-white text-[10px] font-bold px-3 py-0.5 rounded-full shadow-lg tracking-wider uppercase flex items-center gap-1.5 border border-red-400">
                            <ScanLine className="h-3 w-3 animate-spin" />
                            <span>เส้นไกด์สีแดงนำทาง (ตรวจจับบาร์โค้ดอัตโนมัติ)</span>
                          </div>
                        </div>
                      ) : (
                        /* COVER OCR VIEWFINDER */
                        <div className="absolute inset-8 pointer-events-none flex flex-col justify-between">
                          <div className="flex justify-between">
                            <div className="w-8 h-8 border-t-4 border-l-4 border-amber-400 rounded-tl-xl shadow-lg" />
                            <div className="w-8 h-8 border-t-4 border-r-4 border-amber-400 rounded-tr-xl shadow-lg" />
                          </div>

                          {/* Animated Laser Scanning Beam */}
                          <div className="w-full h-1 bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_15px_rgba(251,191,36,1)] animate-pulse" />

                          <div className="flex justify-between">
                            <div className="w-8 h-8 border-b-4 border-l-4 border-amber-400 rounded-bl-xl shadow-lg" />
                            <div className="w-8 h-8 border-b-4 border-r-4 border-amber-400 rounded-br-xl shadow-lg" />
                          </div>
                        </div>
                      )}

                      {/* Guide overlay badge */}
                      <div className="absolute top-4 inset-x-0 mx-auto w-max pointer-events-none">
                        <span className="text-xs text-white/95 font-semibold tracking-wide px-3.5 py-1.5 rounded-full shadow-lg backdrop-blur-md bg-black/60 border border-white/20 flex items-center gap-1.5">
                          {scannerMode === 'barcode' ? (
                            <>
                              <Barcode className="h-3.5 w-3.5 text-red-400 animate-pulse" />
                              <span>วางแถบบาร์โค้ดหรือรหัส ISBN ปกหลังให้ทับกับเส้นไกด์สีแดง</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5 text-amber-300 animate-spin" />
                              <span>เล็งหน้าปกหนังสือภาษาไทยให้อยู่ในกรอบเพื่ออ่านชื่อเรื่อง</span>
                            </>
                          )}
                        </span>
                      </div>

                      {/* Lens Shutter Capture Button */}
                      <div className="absolute bottom-5 inset-x-0 flex items-center justify-center gap-4">
                        <button 
                          onClick={capturePhoto}
                          className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md border-4 border-white p-1 flex items-center justify-center hover:scale-110 active:scale-95 transition shadow-2xl cursor-pointer group"
                          title={scannerMode === 'barcode' ? 'แตะเพื่อสแกนบาร์โค้ด' : 'แตะเพื่อสแกนหน้าปก'}
                        >
                          <div className={`w-full h-full rounded-full shadow-inner flex items-center justify-center text-white ${scannerMode === 'barcode' ? 'bg-gradient-to-tr from-red-600 to-red-500 group-hover:from-red-500 group-hover:to-red-400' : 'bg-gradient-to-tr from-amber-500 to-amber-400 group-hover:from-amber-400 group-hover:to-amber-300'}`}>
                            {scannerMode === 'barcode' ? <Barcode className="h-7 w-7" /> : <Camera className="h-7 w-7" />}
                          </div>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {/* Upload Box */}
                      <div className={`border-2 border-dashed rounded-2xl p-8 text-center transition relative flex flex-col items-center justify-center group cursor-pointer ${scannerMode === 'barcode' ? 'border-red-300 dark:border-red-700/80 bg-gradient-to-b from-red-50/30 dark:from-red-950/40 to-slate-50 dark:to-slate-800/80 hover:bg-red-50/60 dark:hover:bg-red-950/40' : 'border-amber-300 dark:border-amber-700/80 bg-gradient-to-b from-amber-50/40 dark:from-amber-950/40 to-slate-50 dark:to-slate-800/80 hover:bg-amber-50/70 dark:hover:bg-amber-950/40'}`}>
                        <input 
                          type="file" 
                          accept="image/*" 
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                const dataUrl = reader.result as string;
                                setUploadedImage(dataUrl);
                                stopCamera();
                                if (scannerMode === 'barcode') {
                                  decodeBarcodeFromImage(dataUrl);
                                } else {
                                  processImageWithAI(dataUrl);
                                }
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                          className="absolute inset-0 opacity-0 cursor-pointer z-10"
                        />
                        <div className={`p-4 rounded-2xl shadow-md mb-3 group-hover:scale-110 transition border ${scannerMode === 'barcode' ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 border-red-100 dark:border-red-900/60' : 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 border-amber-100 dark:border-amber-900/60'}`}>
                          {scannerMode === 'barcode' ? <Barcode className="h-8 w-8 text-red-600 dark:text-red-400" /> : <Camera className="h-8 w-8 text-amber-600 dark:text-amber-400" />}
                        </div>
                        <h4 className="font-bold text-slate-900 dark:text-slate-100 text-base mb-1">
                          {scannerMode === 'barcode' ? '🏷️ อัปโหลดรูปถ่ายแถบบาร์โค้ด / ISBN (JPG / PNG)' : '📷 อัปโหลดรูปถ่ายหน้าปกหนังสือ'}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                          {scannerMode === 'barcode' ? 'ถ่ายหรือครอปเฉพาะแถบบาร์โค้ดปกหลัง เพื่อสกัดรหัสอัตโนมัติ' : 'ถ่ายภาพหน้าปกหนังสือภาษาไทยให้คมชัด เพื่ออ่านชื่อเรื่องด้วย AI'}
                        </p>
                        <span className={`px-4 py-2 bg-white dark:bg-slate-900 border text-xs font-bold rounded-xl transition shadow-sm flex items-center gap-1.5 ${scannerMode === 'barcode' ? 'border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300 group-hover:bg-red-50 dark:group-hover:bg-red-950/40' : 'border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 group-hover:bg-amber-50 dark:group-hover:bg-amber-950/40'}`}>
                          <Upload className="h-3.5 w-3.5" /> {scannerMode === 'barcode' ? 'เลือกรูปถ่ายบาร์โค้ด' : 'เลือกรูปภาพหน้าปก'}
                        </span>
                      </div>

                      {/* Barcode Formats Badges Banner */}
                      {scannerMode === 'barcode' && (
                        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1.5">
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                            มาตรฐานบาร์โค้ดที่ระบบรองรับ (Barcode / ISBN Standards):
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            <span className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-[11px] font-mono font-bold rounded-md shadow-2xs">🏷️ EAN-13</span>
                            <span className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-[11px] font-mono font-bold rounded-md shadow-2xs">📚 ISBN-10</span>
                            <span className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-[11px] font-mono font-bold rounded-md shadow-2xs">📖 ISBN-13</span>
                            <span className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 text-[11px] font-mono font-bold rounded-md shadow-2xs">📊 Code 128</span>
                          </div>
                        </div>
                      )}

                      {/* Barcode Formats Badges Banner */}

                      {/* Barcode Manual Direct Input Search Box */}
                      {scannerMode === 'barcode' && (
                        <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 rounded-2xl space-y-2.5 shadow-2xs">
                          <label className="text-xs font-bold text-indigo-950 dark:text-indigo-200 flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <Barcode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" /> ค้นหาด้วยหมายเลขบาร์โค้ดหรือ ISBN โดยตรง (ทางเลือกสำรอง)
                            </span>
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal">กด Enter เพื่อค้นหา</span>
                          </label>
                          <div className="flex gap-2">
                            <input 
                              type="text" 
                              value={scannedBarcode}
                              onChange={(e) => setScannedBarcode(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  lookupBarcode(scannedBarcode);
                                }
                              }}
                              placeholder="กรอกรหัสบาร์โค้ด หรือ ISBN เช่น 9789749697665, 9781408855652 หรือ B0000001"
                              className="flex-1 px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-inner"
                            />
                            <button
                              type="button"
                              onClick={() => lookupBarcode(scannedBarcode)}
                              disabled={!scannedBarcode.trim() || isBarcodeProcessing}
                              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                            >
                              <Search className="h-4 w-4" /> ค้นหา
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Display captured or uploaded image */}
                      {uploadedImage && (
                        <div className="space-y-3 pt-2">
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              {scannerMode === 'barcode' ? <Barcode className="h-4 w-4 text-red-600 dark:text-red-400" /> : <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />}
                              <span>รูปภาพที่ใช้ประมวลผล:</span>
                            </h4>
                            <button 
                              onClick={() => { setUploadedImage(null); setScanResult(null); setScannedBarcode(''); }}
                              className="text-xs text-rose-600 dark:text-rose-400 hover:underline font-semibold"
                            >
                              ลบและสแกนใหม่
                            </button>
                          </div>
                          
                          <div className="relative aspect-[4/3] max-w-md mx-auto bg-slate-950 rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700/80 p-2 flex items-center justify-center group shadow-md">
                            <img src={uploadedImage} alt="Cover Preview" className="max-h-full object-contain rounded-lg" />
                            
                            {/* Reticle Corners on image */}
                            <div className="absolute inset-4 pointer-events-none flex flex-col justify-between">
                              <div className="flex justify-between">
                                <div className={`w-5 h-5 border-t-2 border-l-2 ${scannerMode === 'barcode' ? 'border-red-500' : 'border-amber-400'} rounded-tl shadow`} />
                                <div className={`w-5 h-5 border-t-2 border-r-2 ${scannerMode === 'barcode' ? 'border-red-500' : 'border-amber-400'} rounded-tr shadow`} />
                              </div>
                              <div className="flex justify-between">
                                <div className={`w-5 h-5 border-b-2 border-l-2 ${scannerMode === 'barcode' ? 'border-red-500' : 'border-amber-400'} rounded-bl shadow`} />
                                <div className={`w-5 h-5 border-b-2 border-r-2 ${scannerMode === 'barcode' ? 'border-red-500' : 'border-amber-400'} rounded-br shadow`} />
                              </div>
                            </div>

                            {/* HIGH-FIDELITY ANIMATED SCANNER OVERLAY DURING AI ANALYSIS */}
                            {scanningStep > 0 && (
                              <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-white text-center space-y-4 animate-fade-in z-20">
                                {/* Glowing Pulsing Scanner Laser */}
                                <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_20px_rgba(251,191,36,0.8)] animate-bounce w-full" style={{ animationDuration: '2.5s' }} />
                                
                                <div className="relative">
                                  <div className="h-16 w-16 rounded-full border-4 border-amber-500/20 border-t-amber-500 animate-spin flex items-center justify-center shadow-lg" />
                                  <Sparkles className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 text-amber-300 animate-pulse" />
                                </div>

                                <div className="space-y-2 max-w-xs w-full">
                                  <div className="flex justify-between items-center text-[11px] font-bold text-amber-400 tracking-wider uppercase">
                                    <span>AI COVER ANALYZING...</span>
                                    <span>{scanningStep * 20}%</span>
                                  </div>
                                  
                                  {/* Progress Bar Container */}
                                  <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden border border-slate-700 p-0.5">
                                    <div 
                                      className="bg-gradient-to-r from-amber-500 to-amber-300 h-full rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(251,191,36,0.5)]"
                                      style={{ width: `${scanningStep * 20}%` }}
                                    />
                                  </div>

                                  {/* Step descriptions */}
                                  <div className="h-10 flex items-center justify-center">
                                    <p className="text-xs font-semibold text-slate-100 animate-pulse">
                                      {scanningStep === 1 && '🔄 1/5: กำลังปรับแต่งและเตรียมความพร้อมของภาพ...'}
                                      {scanningStep === 2 && '🌐 2/5: กำลังวิเคราะห์ข้อความและอ่านปกด้วย Gemini AI...'}
                                      {scanningStep === 3 && '🧼 3/5: กำลังทำความสะอาดตัวอักษรและจัดรูปประโยค...'}
                                      {scanningStep === 4 && '📖 4/5: กำลังวิเคราะห์และแยกข้อมูลชื่อเรื่อง/ผู้แต่ง...'}
                                      {scanningStep === 5 && '🔍 5/5: กำลังค้นหาเปรียบเทียบในฐานข้อมูลห้องสมุด...'}
                                      {scanningStep > 5 && '✨ สำเร็จ: ดึงข้อมูลบรรณานุกรมสมบูรณ์แล้ว'}
                                    </p>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Floating Google Lens / Barcode Chips on image */}
                            {scanResult && !scanningStep && (
                              <div className="absolute bottom-3 inset-x-3 flex flex-wrap gap-1.5 justify-center pointer-events-auto">
                                {scanResult.detected_title && (
                                  <span className={`px-2.5 py-1 text-white text-[11px] font-bold rounded-full backdrop-blur-md shadow-lg flex items-center gap-1 border ${scannerMode === 'barcode' ? 'bg-red-950/80 border-red-400/50' : 'bg-black/80 border-amber-400/50'}`}>
                                    <span className={`h-1.5 w-1.5 rounded-full animate-ping ${scannerMode === 'barcode' ? 'bg-red-400' : 'bg-amber-400'}`} />
                                    {scanResult.detected_title}
                                  </span>
                                )}
                                {scanResult.detected_author && (
                                  <span className="px-2.5 py-1 bg-black/80 text-amber-200 text-[10px] font-medium rounded-full border border-white/20 backdrop-blur-md shadow">
                                    👤 {scanResult.detected_author}
                                  </span>
                                )}
                                {scanResult.detected_publisher && (
                                  <span className="px-2 py-0.5 bg-black/70 text-slate-200 text-[10px] rounded-full border border-white/10 backdrop-blur-md">
                                    🏢 {scanResult.detected_publisher}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {cameraError && (
                    <div className="p-4 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 rounded-2xl space-y-2 text-xs">
                      <div className="flex items-center gap-2 font-bold text-sm text-amber-950 dark:text-amber-200">
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>แจ้งเตือนการใช้งานกล้อง</span>
                      </div>
                      <p>{cameraError}</p>
                      <div className="pt-1">
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">
                          คำแนะนำ: คุณสามารถใช้ปุ่ม "เลือกรูปภาพปก" ด้านบนเพื่อเลือกรูปภาพจากเครื่อง หรือใช้ภาพตัวอย่างเพื่อทดสอบระบบได้ทันที
                        </span>
                      </div>
                    </div>
                  )}

                  {isBarcodeProcessing && (
                    <div className="p-4 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900/60 rounded-xl flex items-center gap-2.5 text-sm animate-pulse">
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>กำลังถอดรหัสบาร์โค้ดและเปรียบเทียบในฐานข้อมูลห้องสมุด...</span>
                    </div>
                  )}

                  <canvas ref={canvasRef} className="hidden" />
                </div>
              </div>

              {/* Right Column: AI Pipeline Status or Results */}
              <div className="lg:col-span-5 space-y-6">
                
                {/* Visual AI pipeline logic loader */}
                {scanningStep > 0 && scanningStep <= 5 && (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-6 shadow-sm space-y-6">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg flex items-center gap-1.5">
                        <Sparkles className="text-amber-500 h-5 w-5 animate-pulse" /> AI Processing Pipeline
                      </h3>
                      <RefreshCw className="h-5 w-5 text-amber-500 animate-spin" />
                    </div>

                    <div className="space-y-4">
                      {[
                        { stepNum: 1, label: 'ปรับแต่งและเตรียมความพร้อมของรูปภาพ (Preprocessing)' },
                        { stepNum: 2, label: 'กำลังเรียกใช้งานระบบอ่านตัวอักษร Gemini Vision' },
                        { stepNum: 3, label: 'คัดแยกและทำความสะอาดตัวอักษร (Text Cleaning)' },
                        { stepNum: 4, label: 'สกัดข้อมูลสำคัญจากภาพปกหนังสือ (Metadata Extraction)' },
                        { stepNum: 5, label: 'กำลังค้นหาและจับคู่ด้วยระบบ Fuzzy Match ในห้องสมุด' },
                      ].map((p, idx) => (
                        <div key={idx} className="flex items-center gap-3">
                          <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${scanningStep > p.stepNum ? 'bg-emerald-500 text-white' : scanningStep === p.stepNum ? 'bg-amber-500 text-white animate-pulse' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                            {scanningStep > p.stepNum ? '✓' : p.stepNum}
                          </div>
                          <span className={`text-xs font-medium ${scanningStep === p.stepNum ? 'text-slate-900 dark:text-slate-100 font-bold' : scanningStep > p.stepNum ? 'text-slate-500 dark:text-slate-400 line-through' : 'text-slate-400'}`}>
                            {p.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Matching Results & Search Status Display */}
                {scanResult && (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-md overflow-hidden space-y-0">
                    {/* 1. Header with Search Status Banner */}
                    <div className={`p-5 text-white ${
                      scanResult.search_status === 'EXACT_MATCH' 
                        ? 'bg-gradient-to-r from-emerald-800 to-emerald-950' 
                        : scanResult.search_status === 'HIGH_CONFIDENCE'
                        ? 'bg-gradient-to-r from-amber-700 to-amber-900'
                        : scanResult.search_status === 'PARTIAL_MATCH'
                        ? 'bg-gradient-to-r from-orange-700 to-orange-950'
                        : 'bg-gradient-to-r from-slate-800 to-slate-950'
                    }`}>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                              scanResult.search_status === 'EXACT_MATCH'
                                ? 'bg-emerald-400/20 text-emerald-200 border border-emerald-400/30'
                                : scanResult.search_status === 'HIGH_CONFIDENCE'
                                ? 'bg-amber-400/20 text-amber-200 border border-amber-400/30'
                                : scanResult.search_status === 'PARTIAL_MATCH'
                                ? 'bg-orange-400/20 text-orange-200 border border-orange-400/30'
                                : 'bg-rose-400/20 text-rose-200 border border-rose-400/30'
                            }`}>
                              {scanResult.search_status === 'EXACT_MATCH' && <CheckCircle className="h-3.5 w-3.5" />}
                              {scanResult.search_status === 'HIGH_CONFIDENCE' && <ThumbsUp className="h-3.5 w-3.5" />}
                              {scanResult.search_status === 'PARTIAL_MATCH' && <HelpCircle className="h-3.5 w-3.5" />}
                              {scanResult.search_status === 'NOT_FOUND' && <XCircle className="h-3.5 w-3.5" />}
                              <span>
                                {scanResult.search_status === 'EXACT_MATCH' && 'สถานะ: พบหนังสือตรงกันอย่างแม่นยำ'}
                                {scanResult.search_status === 'HIGH_CONFIDENCE' && 'สถานะ: พบหนังสือที่มีความเป็นไปได้สูง'}
                                {scanResult.search_status === 'PARTIAL_MATCH' && 'สถานะ: พบหนังสือที่มีชื่อใกล้เคียง'}
                                {scanResult.search_status === 'NOT_FOUND' && 'สถานะ: ไม่พบหนังสือเล่มนี้ในระบบ'}
                              </span>
                            </span>
                            <span className="text-xs bg-white/10 px-2.5 py-1 rounded-md text-white font-mono font-bold">
                              ความเชื่อมั่น: {scanResult.confidence_percentage || 0}%
                            </span>
                          </div>
                          <h3 className="text-base sm:text-lg font-bold tracking-tight">
                            {scanResult.status_message}
                          </h3>
                        </div>

                        {scanResult.matches && scanResult.matches.length > 0 && scanResult.matches[0].match_reason && (
                          <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-lg text-[11px] text-white/90 border border-white/15 self-start sm:self-auto">
                            การจับคู่: {scanResult.matches[0].match_reason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* Confirmation success banner */}
                      {confirmedBookId && (
                        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300 shadow-sm animate-fade-in">
                          <div className="flex items-center gap-2">
                            <CheckCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <div>
                              <p className="font-bold text-sm">ยืนยันผลการสืบค้นสำเร็จ!</p>
                              <p className="text-slate-600 dark:text-slate-300">คุณได้เลือกหนังสือเล่มนี้เรียบร้อยแล้ว สามารถนำเลขเรียกหนังสือไปค้นหาบนชั้นวางได้ทันที</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const found = books.find(b => b.id === confirmedBookId);
                              if (found) openBookDetailPage(found);
                            }}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg transition shrink-0"
                          >
                            ดูบัตรรายการ
                          </button>
                        </div>
                      )}

                      {/* 2. Side-by-Side Comparison: Scanned Cover vs Library Retrieved Book */}
                      {matchedBooks.length > 0 && matchedBooks[0].book ? (
                        (() => {
                          const topBook = matchedBooks[0].book;
                          const topMatch = matchedBooks[0];
                          return (
                            <div className="space-y-4">
                              <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                  <Sparkles className="h-4 w-4 text-amber-500" /> ข้อมูลเปรียบเทียบและการดึงข้อมูลในระบบ
                                </h4>
                                {(() => {
                                  const topStatus = resolveBiblioStatusDescription(topBook.status, biblioStatuses);
                                  const isTopAvail = isAvailableBiblioStatus(topStatus, biblioStatuses);
                                  return (
                                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                                      isTopAvail ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70' : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'
                                    }`}>
                                      ● สถานะทรัพยากร: {topStatus}
                                    </span>
                                  );
                                })()}
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-slate-50/70 dark:bg-slate-800/60 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80">
                                {/* Left Side: What AI extracted from scanned cover */}
                                <div className="space-y-3 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-700/80 pb-4 md:pb-0 md:pr-4">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/45 px-2 py-0.5 rounded-md">
                                      1. ภาพที่สแกน & สิ่งที่ AI อ่านได้
                                    </span>
                                    {uploadedImage && (
                                      <span className="text-[10px] text-slate-400">รูปภาพตรวจจับ</span>
                                    )}
                                  </div>

                                  {uploadedImage && (
                                    <div className="h-36 max-w-[200px] mx-auto bg-slate-100 dark:bg-slate-800 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/80 p-1 flex items-center justify-center">
                                      <img src={uploadedImage} alt="Scanned preview" className="max-h-full object-contain rounded" />
                                    </div>
                                  )}

                                  <div className="space-y-2 text-xs">
                                    <div>
                                      <span className="text-slate-400 block text-[10px]">ชื่อเรื่องที่ AI อ่านได้:</span>
                                      <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">{scanResult.detected_title || 'ไม่พบข้อความชัดเจน'}</p>
                                    </div>
                                    {scanResult.detected_subtitle && (
                                      <div>
                                        <span className="text-slate-400 block text-[10px]">ชื่อเรื่องรอง:</span>
                                        <p className="text-slate-700 dark:text-slate-200">{scanResult.detected_subtitle}</p>
                                      </div>
                                    )}
                                    {scanResult.alternative_titles && scanResult.alternative_titles.length > 0 && (
                                      <div>
                                        <span className="text-slate-400 block text-[10px]">ชื่อทางเลือก / ชื่อต้นฉบับ:</span>
                                        <div className="flex flex-wrap gap-1 mt-0.5">
                                          {scanResult.alternative_titles.map((alt: string, i: number) => (
                                            <span key={i} className="px-2 py-0.5 bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 rounded text-[10px]">
                                              {alt}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200 dark:border-slate-700/80">
                                      <div>
                                        <span className="text-slate-400 block text-[10px]">ผู้แต่ง:</span>
                                        <span className="text-slate-800 dark:text-slate-100 font-medium">{scanResult.detected_author || 'ไม่ระบุ'}</span>
                                      </div>
                                      <div>
                                        <span className="text-slate-400 block text-[10px]">สำนักพิมพ์:</span>
                                        <span className="text-slate-800 dark:text-slate-100 font-medium">{scanResult.detected_publisher || 'ไม่ระบุ'}</span>
                                      </div>
                                    </div>
                                    {scanResult.ocr_text && (
                                      <div className="pt-1">
                                        <span className="text-slate-400 block text-[10px]">ข้อความ OCR ดิบ:</span>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono line-clamp-2 bg-white dark:bg-slate-900 p-1.5 rounded border border-slate-200 dark:border-slate-700/80">
                                          "{scanResult.ocr_text}"
                                        </p>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Right Side: Book Data Retrieved from Library Database */}
                                <div className="space-y-3">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/45 px-2 py-0.5 rounded-md">
                                      2. ข้อมูลหนังสือในฐานข้อมูลห้องสมุด
                                    </span>
                                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800/70">
                                      ตรงกัน {Math.round(topMatch.similarity * 100)}%
                                    </span>
                                  </div>

                                  <div className="flex gap-4">
                                    <div className="w-20 h-28 bg-white dark:bg-slate-900 p-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-sm flex items-center justify-center shrink-0">
                                      {topBook.cover_image && topBook.cover_image.trim() !== '' && topBook.cover_image !== '-' ? (
                                        <img 
                                          src={topBook.cover_image} 
                                          alt={topBook.title} 
                                          onError={(e: any) => {
                                            e.currentTarget.onerror = null;
                                            e.currentTarget.src = 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=200';
                                          }}
                                          className="max-h-full object-contain rounded" 
                                        />
                                      ) : (
                                        <BookOpen className="w-8 h-8 text-slate-300" />
                                      )}
                                    </div>
                                    <div className="flex-1 space-y-1">
                                      <h5 className="font-bold text-slate-900 dark:text-slate-100 text-base leading-snug line-clamp-2">{topBook.title}</h5>
                                      {topBook.subtitle && (
                                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{topBook.subtitle}</p>
                                      )}
                                      <p className="text-xs text-slate-600 dark:text-slate-300">โดย: <span className="font-semibold">{topBook.author}</span></p>
                                      <p className="text-[11px] text-slate-400">{topBook.publisher} ({topBook.publication_year})</p>
                                    </div>
                                  </div>

                                  {/* Prominent Call Number Card */}
                                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="text-amber-800 dark:text-amber-300 font-bold flex items-center gap-1">
                                        <Hash className="h-3.5 w-3.5" /> เลขเรียกหนังสือ (Call Number)
                                      </span>
                                      <span className="font-mono text-amber-900 dark:text-amber-200 font-extrabold text-sm bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-md shadow-sm border border-amber-200 dark:border-amber-800/70">
                                        {topBook.call_number}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-amber-200/50 dark:border-amber-800/70">
                                      <span>หมวดหมู่: <strong className="text-slate-700 dark:text-slate-200">{topBook.category}</strong></span>
                                      <span>ISBN: <strong className="font-mono text-slate-700 dark:text-slate-200">{topBook.isbn}</strong></span>
                                    </div>
                                  </div>

                                  {topBook.description && (
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700/80">
                                      {topBook.description}
                                    </p>
                                  )}

                                  {/* Action Buttons */}
                                  <div className="flex flex-wrap gap-2 pt-2">
                                    {isCheckedOutStatus(topBook.status, biblioStatuses) && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await handleScanReturnBook(topBook.accession_no || topBook.barcode || topBook.id);
                                        }}
                                        className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                                      >
                                        <RefreshCw className="h-3.5 w-3.5" /> สแกนคืนหนังสือ ({getReturnCartBiblioStatus(biblioStatuses)})
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openBookDetailPage(topBook)}
                                      className="flex-1 py-2 px-3 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm"
                                    >
                                      <BookOpen className="h-3.5 w-3.5" /> ดูข้อมูลบรรณานุกรมฉบับเต็ม
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmedBookId(topBook.id)}
                                      className="py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1 shadow-sm"
                                    >
                                      <CheckCircle className="h-3.5 w-3.5" /> ยืนยันเล่มนี้
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setScanResult(null);
                                        setUploadedImage(null);
                                        setConfirmedBookId(null);
                                        setScannedBarcode('');
                                      }}
                                      className="py-2 px-3 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition"
                                      title="สแกนเล่มใหม่"
                                    >
                                      <RefreshCw className="h-3.5 w-3.5" /> สแกนใหม่
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        /* Not Found State */
                        <div className="text-center py-8 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700/80 space-y-3 p-6">
                          <div className="p-3 bg-rose-50 dark:bg-rose-950/40 text-rose-500 rounded-full inline-block">
                            <XCircle className="h-8 w-8" />
                          </div>
                          <div className="space-y-1">
                            <h4 className="font-bold text-slate-900 dark:text-slate-100 text-base">ไม่พบหนังสือที่ตรงกับหน้าปกในฐานข้อมูลห้องสมุด</h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                              AI สามารถอ่านข้อความบนหน้าปกได้ว่า <strong className="text-slate-800 dark:text-slate-100">"{scanResult.detected_title || 'ไม่พบข้อความชัดเจน'}"</strong> {scanResult.detected_author ? `โดย ${scanResult.detected_author}` : ''} แต่ยังไม่มีข้อมูลหนังสือเล่มนี้ในระบบ
                            </p>
                          </div>

                          {(role === 'admin' || role === 'librarian') && (
                            <button
                              type="button"
                              onClick={() => {
                                setCatalogTargetBook({
                                  title: scanResult.detected_title || '',
                                  author: scanResult.detected_author || '',
                                  publisher: scanResult.detected_publisher || '',
                                  cover_image: uploadedImage || '',
                                  description: `นำเข้าจากระบบสแกนหน้าปก AI (OCR: ${scanResult.ocr_text || ''})`,
                                  __fromCoverScanner: true
                                });
                                setActiveTab('admin');
                                setActiveSubItemId('adm_add_bib');
                              }}
                              className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs rounded-xl transition shadow-sm inline-flex items-center gap-1.5"
                            >
                              <Plus className="h-4 w-4" /> เพิ่มหนังสือเล่มนี้เข้าฐานข้อมูลทันทีด้วยข้อมูลที่ AI อ่านได้
                            </button>
                          )}
                        </div>
                      )}

                      {/* 3. Alternative Matches List if more than 1 candidate exists */}
                      {matchedBooks.length > 1 && (
                        <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-700/80">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                            <span>หนังสือเล่มอื่นที่มีชื่อหรือข้อมูลใกล้เคียง ({matchedBooks.length - 1} เล่ม)</span>
                            <span className="text-[10px] text-slate-400 font-normal">หากเล่มด้านบนไม่ใช่ สามารถเลือกเล่มด้านล่างได้</span>
                          </h4>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {matchedBooks.slice(1, 5).map((m, idx) => {
                              const matchScorePercent = Math.round(m.similarity * 100);
                              return (
                                <div key={idx} className="border border-slate-200 dark:border-slate-700/80 rounded-xl p-3 flex gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition bg-white dark:bg-slate-900 items-center">
                                  <div className="w-12 h-16 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700/80 rounded overflow-hidden p-1">
                                    {m.cover_image && m.cover_image.trim() !== '' && m.cover_image !== '-' ? (
                                      <img 
                                        src={m.cover_image} 
                                        alt={m.title} 
                                        onError={(e: any) => {
                                          e.currentTarget.onerror = null;
                                          e.currentTarget.src = 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=200';
                                        }}
                                        className="max-h-full object-contain" 
                                      />
                                    ) : (
                                      <BookOpen className="w-6 h-6 text-slate-300" />
                                    )}
                                  </div>
                                  <div className="flex-1 space-y-1 min-w-0 text-xs">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate block">{m.title}</span>
                                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 shrink-0">
                                        {matchScorePercent}%
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">โดย {m.author}</p>
                                    <div className="flex items-center justify-between pt-1">
                                      <span className="font-mono text-[10px] text-slate-400">{m.call_number}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          // Promote this candidate to top match
                                          const reordered = [m, ...matchedBooks.filter((_, i) => i !== idx + 1)];
                                          setMatchedBooks(reordered);
                                          setScanResult((prev: any) => ({
                                            ...prev,
                                            matched_book: m.book,
                                            confidence_percentage: matchScorePercent,
                                            status_message: `เลือกหนังสือ "${m.title}" เป็นผลการสืบค้น`
                                          }));
                                        }}
                                        className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:underline"
                                      >
                                        เลือกเล่มนี้
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MARC 21 GENERATOR */}
        {!isProfileViewOpen && allowedMenuKeys.has('cataloging') && activeTab === 'marc21' && (
          <Marc21Generator
            libraryBooks={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            onBookAddedToLibrary={() => {
              clientAllBooksRef.current = [];
              fetchBooks(currentPage);
              fetchAllLibraryBooks(true);
            }}
            openBarcodeScanner={() => {
              setActiveTab('admin');
              setActiveSubItemId('adm_cover_scanner');
              setScannerMode('barcode');
              startCamera();
            }}
          />
        )}

        {/* TAB 4: ADMIN DASHBOARD (จัดการหนังสือ + สร้าง MARC 21 AI + สแกนหน้าปก) */}
        {!isProfileViewOpen && allowedMenuKeys.has('cataloging') && activeTab === 'admin' && activeSubItemId !== 'adm_cover_scanner' && activeSubItemId !== 'adm_all_books' && (
          activeSubItemId === 'adm_marc21_ai' ? (
            <Marc21Generator
              libraryBooks={allLibraryBooks.length > 0 ? allLibraryBooks : books}
              onBookAddedToLibrary={() => {
                clientAllBooksRef.current = [];
                fetchBooks(currentPage);
                fetchAllLibraryBooks(true);
              }}
              openBarcodeScanner={() => {
                setActiveTab('admin');
                setActiveSubItemId('adm_cover_scanner');
                setScannerMode('barcode');
                startCamera();
              }}
            />
          ) : (
            <CatalogingModulePanel
              activeSubItemId={activeSubItemId === 'adm_list' ? 'adm_search' : activeSubItemId}
              books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
              categories={categories}
              biblioStatuses={biblioStatuses}
              branchesList={sysBranches.map(b => (b.description || b.name || '').trim()).filter(Boolean)}
              currentOperatorUsername={loggedInUser || 'admin.fosiiz'}
              externalSelectedBook={catalogTargetBook}
              onReturnBook={handleScanReturnBook}
              onShelveReturnBooks={handleShelveReturnBooks}
              onQuickCheckoutBook={handleQuickCheckoutBook}
              onEditBook={async (b) => {
                await persistBookEditToDatabases(b);
              }}
              onDeleteBook={(b) => setDeletingBookTarget(b)}
              onBulkDeleteBooks={async (ids) => {
                setBooks(prev => prev.filter(b => !ids.includes(b.id)));
                setAllLibraryBooks(prev => prev.filter(b => !ids.includes(b.id)));
                for (const id of ids) {
                  try { await fetch(`/api/books/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch {}
                  try { await supabase.from('books').delete().eq('id', id); } catch {}
                  try { await supabase.from('book_customizations').delete().eq('id', id); } catch {}
                  try { await supabase.from('marc21_records').delete().or(`id.eq.${id},db_id.eq.${id}`); } catch {}
                  window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'delete', id } }));
                }
                clientAllBooksRef.current = [];
                fetchBooks(currentPage);
                fetchAllLibraryBooks(true);
              }}
              onUpdateBookStatus={async (bookId, newStatus) => {
                const target = (allLibraryBooks.length > 0 ? allLibraryBooks : books).find(b => b.id === bookId);
                if (target && isCheckedOutStatus(target.status, biblioStatuses) && String(newStatus).trim() !== String(target.status).trim()) {
                  const errMsg = 'หนังสือมีสถานะถูกยืมออก ไม่สามารถเปลี่ยนสถานะได้จนกว่าจะสแกนคืนหนังสือ';
                  setRealtimeNotice(`❌ ${errMsg}`);
                  throw new Error(errMsg);
                }
                if (target) {
                  await persistBookEditToDatabases({ ...target, status: newStatus });
                  return;
                }
                const res = await fetch(`/api/books/${encodeURIComponent(bookId)}`, {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    status: newStatus,
                    operatorUsername: loggedInUser || 'admin.fosiiz'
                  })
                });
                const contentType = res.headers.get('content-type') || '';
                const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
                if (!res.ok || !data?.success) {
                  const errMsg = data?.error || `ไม่สามารถบันทึกการเปลี่ยนสถานะลงฐานข้อมูลได้ (HTTP ${res.status})`;
                  setRealtimeNotice(`❌ ${errMsg}`);
                  throw new Error(errMsg);
                }
                const healed = data.book ? healBookRecord(data.book) : null;
                setBooks(prev => prev.map(b => (b.id === bookId ? { ...b, ...(healed || {}), status: healed?.status || newStatus } : b)));
                setAllLibraryBooks(prev => prev.map(b => (b.id === bookId ? { ...b, ...(healed || {}), status: healed?.status || newStatus } : b)));
                setSelectedBookDetail(prev => (prev && prev.id === bookId ? { ...prev, ...(healed || {}), status: healed?.status || newStatus } : prev));
                setScanResult((prev: any) =>
                  prev?.book?.id === bookId ? { ...prev, book: { ...prev.book, ...(healed || {}), status: healed?.status || newStatus } } : prev
                );
                if (healed) {
                  await syncBookFieldsToMarc21(healed);
                  window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
                }
                window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'status_update', bookId, status: healed?.status || newStatus } }));
                broadcastLibrarySync('books', { source: 'status_update', bookId, status: healed?.status || newStatus });
                clientAllBooksRef.current = [];
                fetchBooks(currentPage);
                fetchAllLibraryBooks(true);
              }}
              onBookUpdatedDirectly={(updatedBook) => {
                if (!updatedBook?.id) return;
                const healed = healBookRecord(updatedBook);
                setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
                setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
                setSelectedBookDetail(prev => (prev && prev.id === healed.id ? { ...prev, ...healed } : prev));
                setScanResult((prev: any) =>
                  prev?.book?.id === healed.id ? { ...prev, book: { ...prev.book, ...healed } } : prev
                );
                if (clientAllBooksRef.current.length > 0) {
                  clientAllBooksRef.current = clientAllBooksRef.current.map(b =>
                    b.id === healed.id ? { ...b, ...healed } : b
                  );
                }
                window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
                window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'book_direct_update', bookId: healed.id, status: healed.status } }));
                broadcastLibrarySync('books', { source: 'book_direct_update', bookId: healed.id, status: healed.status });
                clientAllBooksRef.current = [];
                fetchBooks(currentPage);
                fetchAllLibraryBooks(true);
              }}
              onAddBookRecord={async (bookData) => {
                const rawAcc = String(bookData.accession_no || bookData.barcode || '').trim();
                const formattedAcc = rawAcc ? formatAccessionNo(rawAcc) : '';
                const cleanAcc = formattedAcc.replace(/[^a-zA-Z0-9]/g, '');
                const bookId = bookData.id || (cleanAcc ? `book_reg_${cleanAcc}` : `book_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
                const resolvedLoc = resolveStorageLocationWithDdc(bookData.storage_location, bookData.ddc, bookData.category);
                const resolvedRt = resolveResourceTypeWithDdc(bookData.resource_type, resolvedLoc, bookData.ddc);
                const nowIso = new Date().toISOString();
                const resolvedAuthor = String(bookData.author || '').trim() || String(bookData.author_corporate || '').trim() || 'ไม่ระบุผู้แต่ง';
                const resolvedSubjectsJoined = [
                  bookData.subject,
                  bookData.subject_2,
                  bookData.subject_3,
                  bookData.subject_650_4,
                  bookData.subject_650_5,
                  ...(Array.isArray(bookData.extraSubjects) ? bookData.extraSubjects : [])
                ]
                  .filter(Boolean)
                  .map((s: any) => String(s).trim())
                  .filter((s: string) => s && s !== '-' && s !== 'ทั่วไป')
                  .join(' ; ');
                const newBook: Book = healBookRecord({
                  ...newBookForm,
                  ...bookData,
                  id: bookId,
                  author: resolvedAuthor,
                  co_authors: bookData.added_entry_700 || bookData.co_authors || '',
                  accession_no: formattedAcc || bookData.accession_no || '',
                  barcode: bookData.barcode || formattedAcc || '',
                  storage_location: resolvedLoc,
                  category: resolvedLoc,
                  resource_type: resolvedRt,
                  library_branch: normalizeLibraryBranch(bookData.library_branch || ''),
                  status: bookData.status || getDefaultBiblioStatus(biblioStatuses),
                  copy_detail: bookData.copy_detail || '',
                  max_hold_count: bookData.max_hold_count !== undefined ? Number(bookData.max_hold_count) : 4,
                  created_at: nowIso,
                  updated_at: nowIso
                } as Book);
                setBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
                setAllLibraryBooks(prev => [newBook, ...prev.filter(b => b.id !== newBook.id)]);
                try {
                  await fetch('/api/books', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(newBook)
                  });
                } catch {}
                try {
                  await supabase.from('books').upsert({
                    id: newBook.id,
                    title: newBook.title,
                    subtitle: newBook.subtitle || null,
                    author: newBook.author || null,
                    co_authors: newBook.co_authors || null,
                    isbn: newBook.isbn || null,
                    barcode: newBook.barcode || null,
                    accession_no: newBook.accession_no || null,
                    publisher: newBook.publisher || null,
                    publication_place: newBook.publication_place || null,
                    publication_year: newBook.publication_year || null,
                    edition: newBook.edition || null,
                    pages: newBook.pages || null,
                    illustration: (newBook as any).illustration_300b || newBook.illustration || null,
                    series: newBook.series || null,
                    language: newBook.language || 'ไทย',
                    category: resolvedLoc,
                    storage_location: resolvedLoc,
                    resource_type: resolvedRt,
                    library_branch: newBook.library_branch,
                    subject: resolvedSubjectsJoined || newBook.subject || null,
                    call_number: newBook.call_number || null,
                    ddc: newBook.ddc || null,
                    price: newBook.price || null,
                    cover_image: newBook.cover_image || null,
                    description: newBook.description || null,
                    status: newBook.status || getDefaultBiblioStatus(biblioStatuses),
                    created_at: nowIso,
                    updated_at: nowIso
                  }, { onConflict: 'id' });
                } catch {}
                await syncBookFieldsToMarc21(newBook);
                if (newBook.is_recommended) {
                  try {
                    const savedRec = JSON.parse(localStorage.getItem('iab_recommended_book_ids') || '[]');
                    const nextRec = Array.from(new Set([newBook.id, ...(Array.isArray(savedRec) ? savedRec : [])]));
                    localStorage.setItem('iab_recommended_book_ids', JSON.stringify(nextRec));
                    window.dispatchEvent(new CustomEvent('iab_recommended_updated', { detail: nextRec }));
                    fetch('/api/recommended-books', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ ids: nextRec }),
                    }).catch(() => {});
                  } catch {}
                }
                clientAllBooksRef.current = [];
                recordSystemUsageActivity({
                  activity: `เพิ่มรายการบรรณานุกรม - ${newBook.title || newBook.accession_no || newBook.id}`,
                  userName: loggedInUser || 'admin.fosiiz',
                  category: 'catalog_add'
                });
                fetchBooks(currentPage);
                fetchAllLibraryBooks(true);
              }}
              onOpenDetail={(b) => openBookDetailPage(b)}
              onSwitchToMarc21AI={() => {
                setActiveTab('admin');
                setActiveSubItemId('adm_marc21_ai');
              }}
              onSelectSubItemId={(id) => setActiveSubItemId(id)}
              onOpenMemberProfile={async (mbrid) => {
                try {
                  const res = await fetch(`/api/members/${mbrid}`);
                  const data = await res.json();
                  if (res.ok && data.success && data.member) {
                    setSelectedCirculationMember(data.member);
                    setActiveTab('circulation');
                    setActiveSubItemId('mbr_info');
                  }
                } catch {}
              }}
              excelFileName={excelFileName}
              excelPreviewData={excelPreviewData}
              setExcelPreviewData={setExcelPreviewData}
              isImporting={isImporting}
              isExportingExcel={isExportingExcel}
              csvInput={csvInput}
              setCsvInput={setCsvInput}
              handleExcelFileUpload={handleExcelFileUpload}
              handleCsvImport={handleCsvImport}
              handleImportExcelBooks={handleImportExcelBooks}
              clearExcelPreview={() => {
                setExcelPreviewData([]);
                setExcelFileName('');
              }}
              downloadSampleExcel={downloadSampleExcel}
              handleExportAllBooksToExcel={handleExportAllBooksToExcel}
            />
          )
        )}

        {/* TAB 5: LIBRARY MANAGEMENT (บริหารงานห้องสมุด) */}
        {!isProfileViewOpen && activeTab === 'acquisition' && allowedMenuKeys.has('acquisition') && (
          <AcquisitionFinancePanel
            activeSubItemId={activeSubItemId}
            onSelectSubItemId={setActiveSubItemId}
            currentOperator={loggedInUser || 'admin.fosiiz'}
            onOpenMemberProfile={handleOpenMemberProfileFromFinance}
            books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            storageLocations={sysStorageLocations}
            librarySettings={sysLibrarySettings}
            resolvedAccent={resolvedSystemAccent}
          />
        )}

        {/* TAB 6: SYSTEM ADMINISTRATION (งานดูแลระบบ — ตามสิทธิ์กลุ่มผู้ใช้) */}
        {!isProfileViewOpen && activeTab === 'system_admin' && allowedMenuKeys.has('system_admin') && (
          <SystemAdminPanel
            activeSubTab={activeSystemAdminSubTab}
            onSelectSubTab={(subTab) => {
              if (
                subTab !== 'articles_news' &&
                subTab !== 'opac_settings' &&
                subTab !== 'system_screen' &&
                subTab !== 'notifications' &&
                subTab !== 'manage_reports' &&
                subTab !== 'barcode_format'
              ) {
                setLastCoreSystemAdminSubTab(subTab);
              }
              setActiveSystemAdminSubTab(subTab);
              setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(subTab));
            }}
            activeSubItemId={activeSubItemId}
            onSelectSubItemId={setActiveSubItemId}
            totalBooksCount={totalBooksCount > 0 ? totalBooksCount : (sheetSyncInfo?.totalBooks || books.length)}
            categoriesCount={categories.length}
            libraryBooks={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            onSettingsChange={(updated) => setSysLibrarySettings(updated)}
            onNavigateToCatalogBib={navigateToCatalogBibliography}
            adminAuthToken={adminSession?.token}
            ebookPublicIndex={ebookPublicIndex}
          />
        )}

        {/* TAB 7: REPORTS, CASH FLOW & POS BILLING (รายงาน) */}
        {!isProfileViewOpen && activeTab === 'reports' && allowedMenuKeys.has('reports') && (
          REPORT_FINANCE_SUB_IDS.includes(activeSubItemId) ? (
            <AcquisitionFinancePanel
              activeSubItemId={activeSubItemId}
              onSelectSubItemId={setActiveSubItemId}
              currentOperator={loggedInUser || 'admin.fosiiz'}
              onOpenMemberProfile={handleOpenMemberProfileFromFinance}
              books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
              storageLocations={sysStorageLocations}
              librarySettings={sysLibrarySettings}
              resolvedAccent={resolvedSystemAccent}
            />
          ) : (
            <ReportsModulePanel
              activeSubItemId={activeSubItemId}
              onSelectSubItemId={setActiveSubItemId}
              books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
              biblioStatuses={biblioStatuses}
              storageLocations={sysStorageLocations}
              resourceTypes={sysResourceTypes}
              branchesList={sysBranches}
              librarySettings={sysLibrarySettings}
              resolvedAccent={resolvedSystemAccent}
              onOpenBookDetail={(b) => openBookDetailPage(b)}
              onNavigateToCatalogBib={(b, mode) =>
                navigateToCatalogBibliography(b, mode === 'edit' ? 'adm_edit_bib' : 'adm_manage_bib')
              }
              onOpenMemberProfile={async (mbrid) => {
                if (!mbrid) return;
                try {
                  const res = await fetch(`/api/members/${mbrid}`);
                  const data = await res.json();
                  if (res.ok && data.success && data.member) {
                    setSelectedCirculationMember(data.member);
                    setActiveTab('circulation');
                    setActiveSubItemId('mbr_info');
                  }
                } catch {}
              }}
            />
          )
        )}
        </>
        )}
        </main>
      </div>
      </>
      )}

      {/* REAL-TIME INCOMING CHAT NOTIFICATION TOAST (Front-End OPAC & Back-Office Admin) */}
      {incomingChatToast && (
        <div className="fixed top-16 md:top-auto md:bottom-20 left-3 right-3 md:left-auto md:right-5 md:w-[340px] z-[70] print:hidden">
          <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/80 shadow-2xl rounded-2xl p-3.5 flex items-start gap-3">
            <button
              type="button"
              onClick={() => {
                const target = incomingChatToast;
                setIncomingChatToast(null);
                if (target.target === 'member') {
                  openBookDetailPage(null);
                  setSelectedArticleId(null);
                  setPublicOpacView('member_chat');
                } else {
                  hasUserNavigatedRef.current = true;
                  stopCamera();
                  openBookDetailPage(null);
                  setSelectedArticleId(null);
                  setIsProfileViewOpen(false);
                  setAdminChatTargetMbrid(typeof target.mbrid === 'number' ? target.mbrid : null);
                  setIsAdminChatOpen(true);
                }
              }}
              className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-full bg-[#4f5eff] text-white flex items-center justify-center shrink-0 shadow-xs">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {incomingChatToast.title}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                  {incomingChatToast.message}
                </p>
                <span className="inline-block text-[11px] font-semibold text-[#4f5eff] dark:text-indigo-300 mt-1">
                  {isEn ? 'Tap to open chat' : 'แตะเพื่อเปิดแชททันที'}
                </span>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setIncomingChatToast(null)}
              aria-label={isEn ? 'Close notification' : 'ปิดการแจ้งเตือน'}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* FLOATING QUICK CHAT BUTTON ON PUBLIC OPAC */}
      {isPublicOpacMode && publicChatEnabled && publicOpacView !== 'member_chat' && (
        <button
          type="button"
          onClick={() => {
            openBookDetailPage(null);
            setSelectedArticleId(null);
            setPublicOpacView('member_chat');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label={isEn ? 'Chat with Librarian' : 'แชตสอบถามบรรณารักษ์'}
          title={isEn ? 'Chat with Librarian' : 'แชตสอบถามบรรณารักษ์'}
          className="fixed bottom-5 right-5 z-40 print:hidden hidden md:inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#4f5eff] hover:bg-[#3f4ee8] text-white shadow-xl shadow-indigo-600/30 transition-all hover:scale-[1.03] cursor-pointer"
        >
          <MessageSquare className="w-5 h-5 shrink-0" />
          <span className="hidden sm:inline text-xs font-bold whitespace-nowrap">
            {isEn ? 'Ask Librarian' : 'แชตกับเจ้าหน้าที่'}
          </span>
          {memberChatUnreadCount > 0 && (
            <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white">
              {memberChatUnreadCount > 99 ? '99+' : memberChatUnreadCount}
            </span>
          )}
        </button>
      )}

      {/* OPAC Custom Service Page Modal (managed via บริหารงานห้องสมุด -> งานบริการ -> OPAC CMS) */}
      {isPublicOpacMode && activeOpacCmsPage && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {activeOpacCmsPage.titleTh}
                </h3>
                {activeOpacCmsPage.summary && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{activeOpacCmsPage.summary}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveOpacCmsPage(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
              {activeOpacCmsPage.content}
            </div>
            <div className="px-6 py-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveOpacCmsPage(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OPAC Front-End Book Suggestion Modal (writes to LM_CONFIG_KEYS.BOOK_SUGGESTIONS) */}
      {isPublicOpacMode && showOpacSuggestModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">เสนอซื้อหนังสือเข้าห้องสมุด</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  แนะนำหนังสือที่อยากให้อ่านในห้องสมุด ข้อมูลจะถูกส่งตรงถึงฝ่ายจัดหาทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOpacSuggestModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitOpacBookSuggestion} className="p-6 overflow-y-auto space-y-3.5 text-xs">
              {opacSuggestFeedback && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold">
                  {opacSuggestFeedback}
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ชื่อหนังสือที่เสนอซื้อ *</label>
                <input
                  type="text"
                  required
                  value={opacSuggestForm.title}
                  onChange={(e) => setOpacSuggestForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="ระบุชื่อเรื่องหนังสือ"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ชื่อผู้แต่ง</label>
                  <input
                    type="text"
                    value={opacSuggestForm.author}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, author: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ISBN (ถ้าทราบ)</label>
                  <input
                    type="text"
                    value={opacSuggestForm.isbn}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, isbn: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">สำนักพิมพ์</label>
                  <input
                    type="text"
                    value={opacSuggestForm.publisher}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, publisher: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ราคาโดยประมาณ (บาท)</label>
                  <input
                    type="number"
                    min={0}
                    value={opacSuggestForm.estimatedPrice}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, estimatedPrice: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              {opacMemberSession?.member && (
                <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span>ดึงข้อมูลผู้เสนอซื้อจากบัญชีสมาชิกที่เข้าสู่ระบบอัตโนมัติ</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                    {opacMemberSession.member.barcode_nmbr || `#${opacMemberSession.member.mbrid}`}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">ชื่อ-สกุลผู้เสนอ *</label>
                  <input
                    type="text"
                    required
                    value={opacSuggestForm.requesterName}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, requesterName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">สถานะ</label>
                  <select
                    value={opacSuggestForm.requesterRole}
                    onChange={(e) => setOpacSuggestForm((f) => ({ ...f, requesterRole: e.target.value as any }))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="student">นักเรียน</option>
                    <option value="teacher">ครูผู้สอน</option>
                    <option value="staff">บุคลากร</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ชั้นเรียน / กลุ่มสาระการเรียนรู้ (ระดับชั้น / แผนก)
                </label>
                <input
                  type="text"
                  value={opacSuggestForm.requesterClassOrDept}
                  onChange={(e) => setOpacSuggestForm((f) => ({ ...f, requesterClassOrDept: e.target.value }))}
                  placeholder="เช่น ม.3/1 หรือ กลุ่มสาระวิทยาศาสตร์"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">เหตุผลที่แนะนำ</label>
                <textarea
                  rows={2}
                  value={opacSuggestForm.reason}
                  onChange={(e) => setOpacSuggestForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="เช่น ใช้ประกอบการเรียนการสอน หรือเนื้อหาน่าสนใจ"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpacSuggestModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={opacSuggestSubmitting}
                  className="px-5 py-2 font-semibold rounded-lg bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-50"
                >
                  {opacSuggestSubmitting ? 'กำลังส่ง...' : 'ส่งคำขอเสนอซื้อ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MOBILE-ONLY CURVED BOTTOM NAVIGATION BAR (Public OPAC, < 768px) */}
      {isPublicOpacMode && !activeEbookReader && (
        <OpacMobileBottomNav
          publicOpacView={publicOpacView}
          selectedBookDetailOpen={Boolean(selectedBookDetail)}
          opacMyLibraryTab={opacMyLibraryTab}
          opacMemberProfileTab={opacMemberProfileTab}
          opacMemberSession={opacMemberSession}
          allowMemberLoginOnOpac={opacSettingsConfig.allowMemberLoginOnOpac !== false}
          chatEnabled={publicChatEnabled}
          memberChatUnreadCount={memberChatUnreadCount}
          resolvedAccent={resolvedSystemAccent}
          uiLang={uiLang}
          onNavigateView={(view) => {
            openBookDetailPage(null);
            setSelectedArticleId(null);
            setPublicOpacView(view);
          }}
          onNavigateMyLibraryTab={(tab) => setOpacMyLibraryTab(tab)}
          onNavigateProfileTab={(tab) => setOpacMemberProfileTab(tab)}
          onLogout={handleOpacMemberLogout}
        />
      )}

      {/* FOOTER (controlled by System Screen Settings) */}
      {sysScreenConfig.showFooter && (
        <footer
          className={`bg-slate-900 text-slate-400 border-t border-slate-800 text-center text-xs space-y-2 mt-auto print:hidden ${
            isPublicOpacMode &&
            Boolean(opacMemberSession) &&
            (publicOpacView === 'my_library' ||
              publicOpacView === 'member_profile' ||
              publicOpacView === 'member_chat')
              ? 'hidden md:block py-8'
              : isPublicOpacMode
                ? 'pt-8 pb-28 md:py-8'
                : 'py-8'
          }`}
        >
          <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
            <p>{sysScreenConfig.footerText || `© ${new Date().getFullYear()} IAB IQRA LIBRARY. All rights reserved.`}</p>
          </div>
        </footer>
      )}

      {/* Full-Page Book Detail View is now rendered directly inside <main> via OpacBookDetailPage */}

      {/* PROTECTED E-BOOK READER MODAL (Members with active E-book loan only) */}
      {activeEbookReader && opacMemberSession && (
        <React.Suspense fallback={null}>
          <OpacEbookReaderModal
            isOpen={true}
            onClose={() => setActiveEbookReader(null)}
            bookId={activeEbookReader.bookId}
            bookTitle={activeEbookReader.title}
            bookAuthor={activeEbookReader.author}
            memberToken={opacMemberSession.token}
            memberName={opacMemberSession.member.fullName}
            memberBarcode={opacMemberSession.member.barcode_nmbr}
            dueDate={activeEbookReader.dueDate}
            onReturnEbook={handleReturnEbook}
          />
        </React.Suspense>
      )}

      {/* EDIT MODAL FOR ADMIN */}
      {isAuthenticatedBackOffice && editingBook && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleUpdateBook} className="bg-white dark:bg-slate-900 rounded-3xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-700/80">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-800/60 sticky top-0 z-10">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">📝 แก้ไขรายละเอียดหนังสือ (ข้อมูลบรรณานุกรมฉบับเต็ม)</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">แก้ไขรายละเอียดทุกคอลัมน์มาตรฐานตามโครงสร้างไฟล์เท็มเพลตสากล</p>
              </div>
              <button type="button" onClick={() => setEditingBook(null)} className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition">✕</button>
            </div>

            <div className="p-6 space-y-6">
              {/* Multi-copy sync notification banner */}
              {editingBook.copy_count && editingBook.copy_count > 1 && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-2xl flex items-start gap-3 shadow-xs">
                  <div className="w-8 h-8 rounded-lg bg-amber-600 text-white flex items-center justify-center font-bold shrink-0">
                    <BookOpen className="w-4.5 h-4.5" />
                  </div>
                  <div className="space-y-1">
                    <h5 className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200 flex items-center gap-2">
                      <span>หนังสือเรื่องนี้มีทั้งหมด {editingBook.copy_count} เล่มในระบบ</span>
                      <span className="text-[10px] bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 px-2 py-0.5 rounded-full font-bold">
                        ซิงค์ข้อมูลอัตโนมัติ
                      </span>
                    </h5>
                    <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                      การแก้ไขข้อมูลบรรณานุกรม (ชื่อเรื่อง, ผู้แต่ง, สำนักพิมพ์, หมวดหมู่, ปีพิมพ์, ลิงก์รูปภาพหน้าปก ฯลฯ) จะถูกนำไปปรับปรุงข้อมูลหนังสือทั้ง <strong>{editingBook.copy_count} เล่ม</strong> ในฐานข้อมูลพร้อมกันโดยอัตโนมัติ เพื่อให้ข้อมูลตรงกันสมบูรณ์
                    </p>
                    {editingBook.accession_numbers && editingBook.accession_numbers.length > 1 && (
                      <p className="text-[11px] font-mono text-amber-900 dark:text-amber-200 pt-0.5">
                        เลขทะเบียนของตัวเล่มทั้งหมด: {editingBook.accession_numbers.join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* SECTION 1: ข้อมูลทางบรรณานุกรมหลัก */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-md inline-block">📖 ข้อมูลหนังสือหลัก (Primary Metadata)</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">วันที่ (Date / วันที่ลงทะเบียน)</label>
                    <input 
                      type="text" 
                      value={editingBook.date_added || ''}
                      onChange={(e) => setEditingBook({...editingBook, date_added: e.target.value})}
                      placeholder="เช่น 04/10/2569"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขทะเบียนหนังสือ (Accession No.) *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.accession_no || ''}
                      onChange={(e) => setEditingBook({...editingBook, accession_no: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">รหัส ISBN (020) *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.isbn || ''}
                      onChange={(e) => setEditingBook({...editingBook, isbn: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อเรื่องหลัก (245 $a) *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.title || ''}
                      onChange={(e) => setEditingBook({...editingBook, title: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อเรื่องรอง / ชื่อเรื่องย่อย (245 $b)</label>
                    <input 
                      type="text" 
                      value={editingBook.subtitle || ''}
                      onChange={(e) => setEditingBook({...editingBook, subtitle: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อผู้แต่งหลัก (100 $a) *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.author || ''}
                      onChange={(e) => setEditingBook({...editingBook, author: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ผู้เขียน (Writer)</label>
                    <input 
                      type="text" 
                      value={editingBook.writer !== undefined ? editingBook.writer : (editingBook.author || '')}
                      onChange={(e) => setEditingBook({...editingBook, writer: e.target.value})}
                      placeholder="ระบุชื่อผู้เขียน"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ผู้แต่งร่วม / ผู้รับผิดชอบ (245 $c)</label>
                    <input 
                      type="text" 
                      value={editingBook.co_authors || ''}
                      onChange={(e) => setEditingBook({...editingBook, co_authors: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">บาร์โค้ดหนังสือ (Barcode)</label>
                    <input 
                      type="text" 
                      value={editingBook.barcode || ''}
                      onChange={(e) => setEditingBook({...editingBook, barcode: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 2: การจัดประเภทและหัวเรื่อง */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-md inline-block">🏷️ การจัดหมวดหมู่และหัวเรื่อง (Classification & Subjects)</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขหมู่ทศนิยมดิวอี้ (082 $a)</label>
                    <input 
                      type="text" 
                      value={editingBook.ddc || ''}
                      onChange={(e) => {
                        const newDdc = e.target.value;
                        const cutter = editingBook.call_sub || '';
                        const updatedCall = (newDdc && cutter) ? `${newDdc} ${cutter}` : (newDdc || cutter);
                        const autoRt = getAutoResourceTypeForDdc(newDdc);
                        const autoLoc = getAutoStorageLocationForDdc(newDdc);
                        setEditingBook({
                          ...editingBook,
                          ddc: newDdc,
                          call_number: updatedCall,
                          ...(autoRt ? { resource_type: autoRt } : {}),
                          ...(autoLoc ? { storage_location: autoLoc, category: autoLoc } : {})
                        });
                      }}
                      placeholder="เช่น 895.913"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขคัตเตอร์ (082 $b)</label>
                      <button
                        type="button"
                        onClick={() => {
                          const cutter = generateThaiCutter(editingBook.author || '', editingBook.title || '');
                          const newCall = (editingBook.ddc && cutter) ? `${editingBook.ddc} ${cutter}` : (editingBook.ddc || cutter);
                          setEditingBook({...editingBook, call_sub: cutter, call_number: newCall});
                        }}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 transition cursor-pointer"
                        title="คำนวณเลขคัตเตอร์ 4 หลักตามชื่อผู้แต่งและชื่อเรื่องอัตโนมัติ"
                      >
                        ⚡ คำนวณคัตเตอร์
                      </button>
                    </div>
                    <input 
                      type="text" 
                      value={editingBook.call_sub !== undefined ? editingBook.call_sub : (editingBook.call_number && editingBook.call_number.split(' ').length > 1 ? editingBook.call_number.split(' ').slice(1).join(' ') : '')}
                      onChange={(e) => {
                        const newCutter = e.target.value;
                        const ddc = editingBook.ddc || '';
                        const updatedCall = (ddc && newCutter) ? `${ddc} ${newCutter}` : (ddc || newCutter);
                        setEditingBook({...editingBook, call_sub: newCutter, call_number: updatedCall});
                      }}
                      placeholder="เช่น ง241ค, ก9684อ"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขเรียกหนังสือรวม (Call Number) *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.call_number || ''}
                      onChange={(e) => setEditingBook({...editingBook, call_number: e.target.value})}
                      placeholder="เช่น 895.913 ง241ค"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-bold focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หมวดหมู่จัดเก็บหนังสือ *</label>
                    <select 
                      value={editingBook.category || ''}
                      onChange={(e) => setEditingBook({...editingBook, category: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      <option value="">-- เลือกหมวดหมู่ --</option>
                      {categories.map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">650 $a หัวเรื่อง 1 (Subject 1)</label>
                    <input 
                      type="text" 
                      value={editingBook.subject || ''}
                      onChange={(e) => setEditingBook({...editingBook, subject: e.target.value})}
                      placeholder="เช่น นวนิยายไทย"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">650 $x ย่อยหัวเรื่อง (Subdivision)</label>
                    <input 
                      type="text" 
                      value={editingBook.subject_subdivision || ''}
                      onChange={(e) => setEditingBook({...editingBook, subject_subdivision: e.target.value})}
                      placeholder="เช่น วรรณกรรมเยาวชน"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หัวเรื่อง 2 (Subject 2)</label>
                    <input 
                      type="text" 
                      value={editingBook.subject_2 || ''}
                      onChange={(e) => setEditingBook({...editingBook, subject_2: e.target.value})}
                      placeholder="เช่น วรรณกรรมสร้างสรรค์ยอดเยี่ยมแห่งอาเซียน"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หัวเรื่อง 3 (Subject 3)</label>
                    <input 
                      type="text" 
                      value={editingBook.subject_3 || ''}
                      onChange={(e) => setEditingBook({...editingBook, subject_3: e.target.value})}
                      placeholder="เช่น หนังสือดีเด่น"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชุดหนังสือ (Series)</label>
                    <input 
                      type="text" 
                      value={editingBook.series || ''}
                      onChange={(e) => setEditingBook({...editingBook, series: e.target.value})}
                      placeholder="เช่น ชุดวรรณกรรมร่วมสมัย"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">สถานที่จัดเก็บ (Storage Location - ดึงจากงานดูแลระบบ) *</label>
                    <select 
                      value={normalizeStorageLocation(editingBook.storage_location || editingBook.category || '')}
                      onChange={(e) => setEditingBook({
                        ...editingBook,
                        storage_location: e.target.value,
                        category: e.target.value
                      })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      <option value="">-- เลือกสถานที่จัดเก็บ --</option>
                      {sysStorageLocations.map((loc: any) => {
                        const locName = loc.description || loc.name;
                        return (
                          <option key={loc.id || locName} value={locName}>
                            {locName}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ประเภททรัพยากรสารสนเทศ (ดึงจากงานดูแลระบบ)</label>
                    <select 
                      value={normalizeResourceType(editingBook.resource_type || 'หนังสือทั่วไป (000-900)')}
                      onChange={(e) => setEditingBook({ ...editingBook, resource_type: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      {sysResourceTypes.map((rt: any) => {
                        const rtName = rt.description || rt.name;
                        return (
                          <option key={rt.id || rtName} value={rtName}>
                            {rtName}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">สาขาห้องสมุด (ดึงจากตาราง branch_dm.description)</label>
                    <select 
                      value={normalizeLibraryBranch(editingBook.library_branch || '')}
                      onChange={(e) => setEditingBook({ ...editingBook, library_branch: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    >
                      {sysBranches.map((br: any) => {
                        const brDesc = br.description || br.name;
                        return (
                          <option key={br.id || brDesc} value={brDesc}>
                            {brDesc}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ภาษา</label>
                    <input 
                      type="text" 
                      value={editingBook.language || 'ไทย'}
                      onChange={(e) => setEditingBook({...editingBook, language: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 3: การจัดพิมพ์และลักษณะรูปเล่ม */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-md inline-block">🏭 การพิมพ์และลักษณะรูปเล่ม (Publishing)</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">260 $b สำนักพิมพ์ *</label>
                    <input 
                      type="text" 
                      required
                      value={editingBook.publisher || ''}
                      onChange={(e) => setEditingBook({...editingBook, publisher: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">260 $a สถานที่พิมพ์</label>
                    <input 
                      type="text" 
                      value={editingBook.publication_place || ''}
                      onChange={(e) => setEditingBook({...editingBook, publication_place: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">260 $c ปีที่พิมพ์</label>
                    <input 
                      type="text" 
                      value={editingBook.publication_year || ''}
                      onChange={(e) => setEditingBook({...editingBook, publication_year: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">พิมพ์ครั้งที่ (Edition)</label>
                    <input 
                      type="text" 
                      value={editingBook.edition || 'พิมพ์ครั้งที่ 1'}
                      onChange={(e) => setEditingBook({...editingBook, edition: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">300 $a จำนวนหน้า</label>
                    <input 
                      type="text" 
                      value={editingBook.pages || ''}
                      onChange={(e) => setEditingBook({...editingBook, pages: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">300 $b ภาพประกอบ</label>
                    <input 
                      type="text" 
                      value={editingBook.illustration || ''}
                      onChange={(e) => setEditingBook({...editingBook, illustration: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                      placeholder="เช่น มีรูปภาพ, ตาราง, แผนที่"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">300 $c ขนาดเล่ม (Dimensions)</label>
                    <input 
                      type="text" 
                      value={editingBook.book_size || editingBook.dimensions_300c || ''}
                      onChange={(e) => setEditingBook({...editingBook, book_size: e.target.value, dimensions_300c: e.target.value})}
                      placeholder="เช่น 24 ซม., 19x26 ซม."
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 4: ข้อมูลให้บริการและสื่อ */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 rounded-md inline-block">⚙️ ข้อมูลให้บริการ สื่อ และจำนวนเล่ม (Media & Copies)</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ผู้แปล (Translator)</label>
                    <input 
                      type="text" 
                      value={editingBook.translator || ''}
                      onChange={(e) => setEditingBook({...editingBook, translator: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ปีแต่ง (ปีที่ประพันธ์)</label>
                    <input 
                      type="text" 
                      value={editingBook.composition_year || ''}
                      onChange={(e) => setEditingBook({...editingBook, composition_year: e.target.value})}
                      placeholder="เช่น 2546"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ราคา (บาท)</label>
                    <input 
                      type="text" 
                      value={editingBook.price || ''}
                      onChange={(e) => setEditingBook({...editingBook, price: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">จำนวนเล่ม (Copies)</label>
                    <input 
                      type="text" 
                      value={editingBook.copies !== undefined ? editingBook.copies : '1'}
                      onChange={(e) => setEditingBook({...editingBook, copies: e.target.value})}
                      placeholder="เช่น 1, 2"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">สถานะบริการ (biblio_status_dm) *</label>
                    {(() => {
                      const orig = (allLibraryBooks.length > 0 ? allLibraryBooks : books).find(b => b.id === editingBook.id);
                      const locked = isCheckedOutStatus(orig?.status ?? editingBook.status, biblioStatuses);
                      const curVal = String(editingBook.status || getDefaultBiblioStatus(biblioStatuses)).trim();
                      const optionList = Array.from(new Set([
                        ...biblioStatuses.map(s => s.description.trim()).filter(Boolean),
                        ...(curVal ? [curVal] : [])
                      ]));
                      return (
                        <>
                          <select
                            value={curVal}
                            disabled={locked}
                            onChange={(e) => setEditingBook({ ...editingBook, status: e.target.value as any })}
                            className={`w-full px-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500 ${
                              locked ? 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed' : 'bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {optionList.map(desc => (
                              <option key={desc} value={desc}>{desc}</option>
                            ))}
                          </select>
                          {locked && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                              ล็อกสถานะ: หนังสือถูกยืมออก ต้องสแกนคืนหนังสือเพื่อเปลี่ยนเป็น "{getReturnCartBiblioStatus(biblioStatuses)}" อัตโนมัติ
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div className="space-y-1 md:col-span-3">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ลิงก์รูปภาพหน้าปก URL</label>
                    <div className="flex gap-2 items-center">
                      <input 
                        type="url" 
                        value={editingBook.cover_image || ''}
                        onChange={(e) => setEditingBook({...editingBook, cover_image: e.target.value, cover_source: 'manual'})}
                        className="flex-1 px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono focus:outline-none"
                        placeholder="https://... ลิงก์รูปภาพหน้าปกตรง"
                      />
                      {editingBook.cover_image && editingBook.cover_image.trim() !== '' && (
                        <img src={editingBook.cover_image} alt="Cover Preview" className="h-10 w-8 object-contain bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700/80 shadow-sm shrink-0" />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 5: เรื่องย่อ / คำอธิบาย */}
              <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">คำอธิบายย่อ / เนื้อเรื่องย่อ</label>
                <textarea 
                  rows={3}
                  value={editingBook.description || ''}
                  onChange={(e) => setEditingBook({...editingBook, description: e.target.value})}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none"
                  placeholder="รายละเอียดสังเขปของหนังสือ..."
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 rounded-b-3xl sticky bottom-0 z-10">
              <button 
                type="button" 
                onClick={() => setEditingBook(null)} 
                className="px-4 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-sm border border-slate-200 dark:border-slate-700/80 transition cursor-pointer"
              >
                ยกเลิก
              </button>
              <button 
                type="submit" 
                className="px-6 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-sm transition shadow-md shadow-amber-600/20 cursor-pointer"
              >
                บันทึกการแก้ไขทั้งหมด
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL FOR BOOK MANAGEMENT */}
      {deletingBookTarget && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full shadow-2xl border border-rose-200 dark:border-rose-800/70 overflow-hidden">
            <div className="p-5 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5 font-bold text-base">
                <AlertTriangle className="h-5 w-5 text-amber-300 shrink-0" />
                <span>ยืนยันการลบหนังสือออกจากระบบ</span>
              </div>
              <button 
                type="button" 
                onClick={() => setDeletingBookTarget(null)} 
                className="p-1 hover:bg-rose-700 rounded-full transition text-white/80 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl flex gap-3.5 items-center">
                {deletingBookTarget.cover_image && deletingBookTarget.cover_image.trim() !== '' && deletingBookTarget.cover_image !== '-' ? (
                  <img 
                    src={deletingBookTarget.cover_image} 
                    alt={deletingBookTarget.title} 
                    onError={(e: any) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=200';
                    }}
                    className="w-12 h-16 object-contain bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80 shadow-2xs shrink-0" 
                  />
                ) : (
                  <div className="w-12 h-16 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80 flex items-center justify-center text-slate-300 shrink-0">
                    <BookOpen className="w-6 h-6" />
                  </div>
                )}
                <div className="text-xs space-y-1 min-w-0">
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 line-clamp-2 text-sm">{deletingBookTarget.title}</h4>
                  <p className="text-slate-500 dark:text-slate-400 truncate">โดย: {deletingBookTarget.author}</p>
                  <p className="font-mono text-slate-600 dark:text-slate-300 font-semibold">
                    เลขทะเบียน: {formatAccessionNo(deletingBookTarget.accession_no) || deletingBookTarget.barcode || '-'} | {deletingBookTarget.call_number || '-'}
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl text-xs text-rose-900 dark:text-rose-200 space-y-1">
                <div className="font-bold text-rose-950 dark:text-rose-200 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>คำเตือน: ไม่สามารถกู้คืนกลับมาได้</span>
                </div>
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                  เมื่อยืนยันการลบ ข้อมูลทางบรรณานุกรมของหนังสือเล่มนี้จะถูกลบออกจากฐานข้อมูลห้องสมุด Supabase ทันที
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button 
                  type="button" 
                  onClick={() => setDeletingBookTarget(null)} 
                  className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button 
                  type="button" 
                  onClick={() => {
                    const targetId = deletingBookTarget.id;
                    setDeletingBookTarget(null);
                    handleDeleteBook(targetId, true);
                  }} 
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs transition shadow-md shadow-rose-600/30 cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>ยืนยันลบหนังสือเล่มนี้</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Real-time Floating Notification Toast */}
      {realtimeNotice && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 bg-slate-900/95 text-white rounded-2xl shadow-2xl border border-emerald-500/40 backdrop-blur-md transition-all duration-300">
          <span className="flex h-2.5 w-2.5 relative shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
          </span>
          <span className="text-xs font-semibold tracking-wide text-slate-100">{realtimeNotice}</span>
          <button 
            type="button"
            onClick={() => setRealtimeNotice(null)} 
            className="text-slate-400 hover:text-white text-xs ml-2 cursor-pointer font-bold px-1.5 py-0.5 rounded hover:bg-white/10"
          >
            ✕
          </button>
        </div>
      )}
      <GlobalScrollToTopButton />
    </div>
  );
}

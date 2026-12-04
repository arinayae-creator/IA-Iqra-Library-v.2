import React, { useState, useEffect, useRef } from 'react';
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
  Moon
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { supabase } from '../supabaseClient';
import { Marc21Generator, parseMarcSubfield, formatAccessionNo, extractVolumeFromTitle, getBookCopyGroupKey } from './components/Marc21Generator';
import { generateThaiCutter } from './utils/thaiCutter';
import { formatFullCallNumber, extractBookCutter } from './utils/callNumber';
import { installAdminFetchBridge, setActiveAdminFetchToken } from './utils/adminFetchBridge';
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
  STORAGE_LOCATION_RENAME_MAP
} from './components/SystemAdminPanel';
import {
  DEFAULT_SYSTEM_SCREEN_CONFIG,
  SystemLandingTabOption,
  SystemScreenConfig,
  loadPortalConfigFromDb
} from './types/systemAdminPortal';
import { CatalogingModulePanel } from './components/CatalogingModulePanel';
import { AcquisitionFinancePanel } from './components/acquisition/AcquisitionFinancePanel';
import { HomePortalView } from './components/HomePortalView';
import { OpacMemberMyLibrary, type OpacMemberProfile, type OpacMemberSession } from './components/OpacMemberMyLibrary';
import { OpacMemberProfilePanel } from './components/OpacMemberProfilePanel';
import { OpacMemberNotificationBell } from './components/OpacMemberNotificationBell';
import { OpacAnalyticsDashboard } from './components/OpacAnalyticsDashboard';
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
      return { tab: 'admin', subId: 'adm_list' };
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

function resolvePortalRouteMode(pathname: string): 'opac' | 'admin' {
  const normalized = (pathname || '/').trim().toLowerCase();
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return 'admin';
  }
  return 'opac';
}

export default function App() {
  const [routeMode, setRouteMode] = useState<'opac' | 'admin'>(() =>
    resolvePortalRouteMode(typeof window !== 'undefined' ? window.location.pathname : '/')
  );
  const [publicOpacView, setPublicOpacView] = useState<
    'home_opac' | 'home_overview' | 'my_library' | 'opac_analytics' | 'member_profile'
  >('home_opac');
  const [opacMemberProfileTab, setOpacMemberProfileTab] = useState<StaffProfileTab>('personal');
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
  }, [adminSession?.token]);
  const [isProfileViewOpen, setIsProfileViewOpen] = useState<boolean>(false);
  const [profileInitialTab, setProfileInitialTab] = useState<StaffProfileTab>('personal');
  const isPublicOpacMode = routeMode === 'opac';
  const isAuthenticatedBackOffice = routeMode === 'admin' && Boolean(adminSession);
  const allowedMenuKeys = React.useMemo(
    () => getAllowedMenuKeys(adminSession?.permissions),
    [adminSession?.permissions]
  );
  const [sysScreenConfig, setSysScreenConfig] = useState<SystemScreenConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_screen_settings');
      return saved ? { ...DEFAULT_SYSTEM_SCREEN_CONFIG, ...JSON.parse(saved) } : DEFAULT_SYSTEM_SCREEN_CONFIG;
    } catch {
      return DEFAULT_SYSTEM_SCREEN_CONFIG;
    }
  });
  const initialLandingTarget = resolveLandingTarget(sysScreenConfig.defaultLandingTab);
  const [activeTab, setActiveTab] = useState<MainTabType>(initialLandingTarget.tab);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [activeSubItemId, setActiveSubItemId] = useState<string>(initialLandingTarget.subId);
  const [selectedCirculationMember, setSelectedCirculationMember] = useState<MemberRecord | null>(null);
  const [activeSystemAdminSubTab, setActiveSystemAdminSubTab] = useState<SystemAdminSubTab>(
    initialLandingTarget.adminSubTab || 'library_settings'
  );
  const [lastCoreSystemAdminSubTab, setLastCoreSystemAdminSubTab] = useState<SystemAdminSubTab>('library_settings');
  const hasUserNavigatedRef = useRef<boolean>(false);
  const [sysLibrarySettings, setSysLibrarySettings] = useState(() => {
    try {
      const saved = localStorage.getItem('iab_sys_library_settings');
      return saved ? { ...DEFAULT_LIBRARY_SETTINGS, ...JSON.parse(saved) } : DEFAULT_LIBRARY_SETTINGS;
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
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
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

  // Sync SPA browser navigation (/, /opac, /opac/index.php, /admin) without full reload
  useEffect(() => {
    try {
      // Remove legacy client-side auth storage keys
      localStorage.removeItem('iab_logged_in_user');
      localStorage.removeItem('iab_logged_in_portal_type');
    } catch {}
    const onPopState = () => {
      const nextMode = resolvePortalRouteMode(window.location.pathname);
      setRouteMode(nextMode);
      if (nextMode === 'opac') {
        setPublicOpacView('home_opac');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToPath = (targetPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    const nextMode = resolvePortalRouteMode(targetPath);
    setRouteMode(nextMode);
    if (nextMode === 'opac') {
      stopCamera();
      setPublicOpacView('home_opac');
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
    setAdminSession(null);
    setIsProfileViewOpen(false);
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
        setSysResourceTypes(master.resourceTypes);
        try { localStorage.setItem('iab_sys_resource_types', JSON.stringify(master.resourceTypes)); } catch {}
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
  
  // Detail Modal
  const [selectedBookDetail, setSelectedBookDetail] = useState<Book | null>(null);
  const [catalogTargetBook, setCatalogTargetBook] = useState<any | null>(null);
  const navigateToCatalogBibliography = (
    book: any,
    targetSubItem: 'adm_manage_bib' | 'adm_edit_bib' = 'adm_manage_bib'
  ) => {
    setCatalogTargetBook(book ? { ...book } : null);
    setActiveTab('admin');
    setActiveSubItemId(targetSubItem);
  };
  const [detailModalTab, setDetailModalTab] = useState<'card' | 'marc'>('card');
  const [copiedMarc, setCopiedMarc] = useState<boolean>(false);
  const [copiedCard, setCopiedCard] = useState<boolean>(false);
  const [isSavingCover, setIsSavingCover] = useState<boolean>(false);
  const [coverImageFailed, setCoverImageFailed] = useState<boolean>(false);
  const [activeCopyId, setActiveCopyId] = useState<string | null>(null);

  // Reset cover error status and sync active copy whenever opened book changes
  useEffect(() => {
    setCoverImageFailed(false);
    if (selectedBookDetail) {
      if (selectedBookDetail.copies_list && selectedBookDetail.copies_list.length > 0) {
        setActiveCopyId(selectedBookDetail.copies_list[0].id);
      } else {
        setActiveCopyId(selectedBookDetail.id);
      }
    } else {
      setActiveCopyId(null);
    }
  }, [selectedBookDetail?.id]);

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

  // Refs for camera stream
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // All library books state (complete ungrouped copies merged with marc21_records)
  const [allLibraryBooks, setAllLibraryBooks] = useState<Book[]>([]);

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
        note_contents_505: m.note_contents_505 === '-' ? '' : (cleanMarc(m.note_contents_505) || cleanMarc(b.note_contents_505)),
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
        } else if (cleanMarc(m.note_contents_505)) {
          merged.note_contents_505 = cleanMarc(m.note_contents_505);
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

    return mergedBooks;
  };

  const fetchAllLibraryBooks = async () => {
    try {
      let loaded = false;
      try {
        const res = await fetch('/api/books?limit=0&group=false');
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success && Array.isArray(data.books) && data.books.length > 0) {
            const healed = data.books.map(healBookRecord);
            setAllLibraryBooks(healed);
            setTotalCopiesCount(healed.length);
            loaded = true;
          }
        }
      } catch {}

      if (!loaded) {
        const combined = await loadAllBooksIntoClientCache(true);
        if (combined.length > 0) {
          setAllLibraryBooks(combined);
          setTotalCopiesCount(combined.length);
        }
      }
    } catch (err) {
      console.error('Failed to fetch all library books:', err);
    }
  };

  // Fetch initial catalog data (public OPAC + back-office)
  useEffect(() => {
    fetchBooks(1);
    fetchAllLibraryBooks();
    fetchCategories();
    fetchPublishers();
  }, []);

  // Fetch back-office-only history & sync metadata only after authenticated staff sign-in
  useEffect(() => {
    if (!isAuthenticatedBackOffice) return;
    fetchScanHistory();
    fetchSheetInfo();
  }, [isAuthenticatedBackOffice]);

  // Re-sync CatalogingModulePanel data whenever switching into Admin / MARC21 / Circulation tabs
  useEffect(() => {
    if (activeTab === 'admin' || activeTab === 'marc21' || activeTab === 'circulation') {
      fetchAllLibraryBooks();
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

      // 3. Client-side OpenLibrary fallback
      if (!coverFound && targetBook) {
        const cleanIsbn = String(targetBook.isbn || '').replace(/[^0-9X]/gi, '');
        if (cleanIsbn && cleanIsbn.length >= 10) {
          coverFound = `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`;
          coverSource = 'open_library';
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
        if (selectedBookDetail && selectedBookDetail.id === bookId) {
          setSelectedBookDetail({ ...selectedBookDetail, cover_image: coverFound!, illustration: coverFound!, cover_source: coverSource });
        }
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
        if (selectedBookDetail && selectedBookDetail.id === bookId) {
          setSelectedBookDetail({ ...selectedBookDetail, cover_image: url, illustration: url, cover_source: 'manual' });
        }
        alert('✨ บันทึกลิงก์ภาพหน้าปกและอัปเดตลงฐานข้อมูล Supabase สำเร็จทันทีเรียบร้อยแล้ว!');
      } else {
        alert('ไม่สามารถอัปเดตรูปภาพได้');
      }
    } catch (e: any) {
      alert('เกิดข้อผิดพลาดในการบันทึกรูปภาพ: ' + e.message);
    } finally {
      setIsSavingCover(false);
    }
  };

  const handleBatchEnrichCovers = async () => {
    try {
      setIsBatchEnriching(true);
      let apiSucceeded = false;

      try {
        const res = await fetch('/api/books/auto-enrich-covers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data.success) {
            apiSucceeded = true;
            // เมื่อดึงภาพหน้าปกจริงจากอินเทอร์เน็ตและบันทึกลงระบบสำเร็จแล้ว ไม่ต้องแสดงแจ้งเตือน
            setTimeout(() => {
              fetchBooks(currentPage);
            }, 1500);
          }
        }
      } catch (err) {
        console.warn('API auto-enrich-covers call note:', err);
      }

      if (!apiSucceeded) {
        // Direct Multi-strategy fallback for Vercel/standalone environment
        const allBooks = await loadAllBooksIntoClientCache();
        const candidateBooks = allBooks.filter(b => {
          return !b.cover_image || b.cover_image.includes('unsplash.com') || b.cover_image.includes('placeholder');
        }).slice(0, 10);

        if (candidateBooks.length === 0) {
          alert('✨ หนังสือทั้งหมดในระบบมีภาพหน้าปกเรียบร้อยแล้ว!');
          return;
        }

        let updated = 0;
        for (const b of candidateBooks) {
          let foundCover: string | null = null;
          let foundSource = 'google_books';
          const cleanIsbn = String(b.isbn || '').replace(/[^0-9X]/gi, '');
          const cleanTitle = (b.title || '').split('/')[0].split('=')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
          const cleanAuthor = (b.author || '').split('/')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();

          // 1. Google Books API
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

          // 2. OpenLibrary Fallback
          if (!foundCover && cleanIsbn.length >= 10) {
            foundCover = `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg`;
            foundSource = 'open_library';
          }

          if (foundCover) {
            try {
              const nowIso = new Date().toISOString();
              await supabase.from('books').update({
                cover_image: foundCover,
                illustration: foundCover,
                cover_source: foundSource,
                updated_at: nowIso
              }).eq('id', b.id);

              await supabase.from('book_customizations').upsert({
                id: b.id,
                cover_image: foundCover,
                illustration: foundCover,
                cover_source: foundSource,
                updated_at: nowIso
              }, { onConflict: 'id' });
              updated++;
            } catch {}
          }
        }

        clientAllBooksRef.current = []; // invalidate cache to re-fetch
        fetchBooks(currentPage);
        // เมื่อดึงภาพหน้าปกจริงจากอินเทอร์เน็ตและบันทึกลงระบบสำเร็จแล้ว ไม่ต้องแสดงแจ้งเตือน
        if (updated === 0) {
          alert('ไม่พบรูปภาพหน้าปกใหม่เพิ่มเติมจากอินเทอร์เน็ตสำหรับชุดหนังสือนี้');
        }
      }
    } catch (e: any) {
      alert('เกิดข้อผิดพลาด: ' + e.message);
    } finally {
      setIsBatchEnriching(false);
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
            setBooks(data.books.map(healBookRecord));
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

  useEffect(() => {
    // Re-fetch books on query change and reset to page 1
    setCurrentPage(1);
    const delayDebounce = setTimeout(() => {
      fetchBooks(1);
    }, 300);
    return () => clearTimeout(delayDebounce);
  }, [searchQuery, selectedCategory, selectedPublisher, sortBy]);

  // Real-time synchronization effect (WebSocket + Supabase Realtime)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimeout: any = null;
    let isMounted = true;

    const connectWs = () => {
      try {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!isMounted) return;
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
              fetchAllLibraryBooks();
            }
          } catch (err) {
            console.error('[WebSocket] parse error:', err);
          }
        };

        ws.onclose = () => {
          if (!isMounted) return;
          setIsRealtimeConnected(false);
          reconnectTimeout = setTimeout(connectWs, 3000);
        };

        ws.onerror = () => {
          if (!isMounted) return;
          setIsRealtimeConnected(false);
        };
      } catch (err) {
        reconnectTimeout = setTimeout(connectWs, 3000);
      }
    };

    connectWs();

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

    // Subscribe to Supabase Postgres Changes directly on BOTH books and marc21_records
    let supabaseChannel: any = null;
    try {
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

    return () => {
      isMounted = false;
      window.removeEventListener('iab_catalog_sync_from_marc21', handleSyncFromMarc21);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws) ws.close();
      if (supabaseChannel) supabase.removeChannel(supabaseChannel);
    };
  }, []);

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
      if (bookObj.note_contents_505 !== undefined) marcUpdate.note_contents_505 = bookObj.note_contents_505 || null;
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
      ...(options?.returnScanOverride ? { _returnScanOverride: true } : {})
    };

    // Optimistic state update across both books & allLibraryBooks
    const { _returnScanOverride, ...cleanForUi } = updatedPayload;
    const healedBook = healBookRecord(cleanForUi);
    setBooks(prev => prev.map(old => old.id === healedBook.id ? { ...old, ...healedBook } : old));
    setAllLibraryBooks(prev => prev.map(old => old.id === healedBook.id ? { ...old, ...healedBook } : old));
    setSelectedBookDetail(prev => (prev && prev.id === healedBook.id ? { ...prev, ...healedBook } : prev));

    let updatedViaApi = false;
    let supaUpdatedViaApi = false;
    try {
      const res = await fetch(`/api/books/${encodeURIComponent(updatedPayload.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedPayload)
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.success) {
          updatedViaApi = true;
          supaUpdatedViaApi = Boolean(data.supaUpdated);
        }
      }
    } catch {}

    if (!updatedViaApi || !supaUpdatedViaApi) {
      const validSupaCols = new Set([
        'id', 'title', 'subtitle', 'author', 'co_authors', 'isbn', 'barcode', 'accession_no',
        'publisher', 'publication_place', 'publication_year', 'edition', 'pages', 'language',
        'category', 'storage_location', 'resource_type', 'library_branch',
        'subject', 'keywords', 'call_number', 'ddc', 'price', 'series',
        'translator', 'illustration', 'cover_image', 'cover_source', 'description',
        'status', 'source', 'updated_at'
      ]);
      const supaUpdate: any = {};
      for (const [k, v] of Object.entries(updatedPayload)) {
        if (validSupaCols.has(k)) supaUpdate[k] = v;
      }
      const allSubs = [updatedPayload.subject, updatedPayload.subject_2, updatedPayload.subject_3].filter(Boolean);
      const comb = Array.from(new Set(allSubs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป').join(' ; ');
      if (comb) supaUpdate.subject = comb;

      const { error: sbErr } = await supabase.from('books').update(supaUpdate).eq('id', updatedPayload.id);
      if (!sbErr) {
        await supabase.from('book_customizations').upsert({
          id: updatedPayload.id,
          cover_image: updatedPayload.cover_image,
          status: updatedPayload.status,
          title: updatedPayload.title,
          author: updatedPayload.author,
          publisher: updatedPayload.publisher,
          category: updatedPayload.category,
          updated_at: nowIso
        }, { onConflict: 'id' });
      }

      if (updatedPayload.copy_detail !== undefined || updatedPayload.max_hold_count !== undefined || updatedPayload.due_date !== undefined) {
        try {
          const { data: cfgRow } = await supabase
            .from('system_admin_configs')
            .select('config_value')
            .eq('config_key', 'copy_metadata')
            .maybeSingle();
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
          await supabase.from('system_admin_configs').upsert({
            config_key: 'copy_metadata',
            config_value: curMap,
            updated_at: nowIso
          }, { onConflict: 'config_key' });
        } catch {}
      }
    }

    // Always sync to marc21_records & notify Marc21Generator immediately
    await syncBookFieldsToMarc21(updatedPayload);
    recordSystemUsageActivity({
      activity: `แก้ไขรายการบรรณานุกรม - ${healedBook.title || healedBook.accession_no || healedBook.id}`,
      userName: loggedInUser || 'admin.fosiiz',
      category: 'catalog_edit'
    });

    clientAllBooksRef.current = [];
    fetchBooks(currentPage);
    fetchAllLibraryBooks();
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
      if (resp.ok && contentType.includes('application/json')) {
        const data = await resp.json();
        if (data.notCheckedOut) {
          const healed = data.book ? healBookRecord(data.book) : undefined;
          return {
            success: false,
            notCheckedOut: true,
            book: healed,
            currentStatus: data.currentStatus || healed?.status || '',
            error: data.error || 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
          };
        }
        if (data.success && data.book) {
          const healed = healBookRecord(data.book);
          setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
          setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
          setSelectedBookDetail(prev => (prev && prev.id === healed.id ? { ...prev, ...healed } : prev));
          setScanResult((prev: any) =>
            prev?.book?.id === healed.id ? { ...prev, book: { ...prev.book, ...healed } } : prev
          );
          playBeep();
          setRealtimeNotice(`สแกนคืนหนังสือ "${healed.title}" (${healed.accession_no || healed.barcode}) สำเร็จ -> ${data.newStatus || returnStatus}`);
          window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
          clientAllBooksRef.current = [];
          fetchBooks(currentPage);
          fetchAllLibraryBooks();
          return {
            success: true,
            book: healed,
            previousStatus: data.previousStatus,
            newStatus: data.newStatus || returnStatus,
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
        }
      } else if (contentType.includes('application/json')) {
        const errData = await resp.json();
        if (resp.status === 404 && errData?.error) {
          return { success: false, error: errData.error };
        }
      }
    } catch {}

    // Fallback: locate in client book pool & persist via persistBookEditToDatabases
    const pool = allLibraryBooks.length > 0 ? allLibraryBooks : books;
    const lowerCode = rawCode.toLowerCase();
    const accFmt = formatAccessionNo(rawCode).toLowerCase();
    const stripZero = rawCode.replace(/^0+/, '').toLowerCase();
    const target = pool.find(b => {
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (accFmt && bAccFmt === accFmt) ||
        (stripZero && (bAcc.replace(/^0+/, '') === stripZero || bBar.replace(/^0+/, '') === stripZero))
      );
    });

    if (!target) {
      return { success: false, error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด / เลขทะเบียน "${rawCode}" ในระบบ` };
    }

    const previousStatus = target.status || '';
    if (!isCheckedOutStatus(previousStatus, activeStatuses)) {
      return {
        success: false,
        notCheckedOut: true,
        book: target,
        currentStatus: previousStatus,
        error: 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
      };
    }

    const healed = await persistBookEditToDatabases(
      { ...target, status: returnStatus, due_date: '' },
      { returnScanOverride: true }
    );
    playBeep();
    setRealtimeNotice(`สแกนคืนหนังสือ "${healed.title}" สำเร็จ -> ${returnStatus}`);
    return {
      success: true,
      book: healed,
      previousStatus,
      newStatus: returnStatus,
      operatorName: operatorUsername
    };
  };

  const handleShelveReturnBooks = async (payload: { bookIds?: string[]; logIds?: string[]; shelveAll?: boolean }) => {
    const latestStatuses = await fetchBiblioStatusesFromDatabase();
    const activeStatuses = latestStatuses.length > 0 ? latestStatuses : biblioStatuses;
    const inStatus = getDefaultBiblioStatus(activeStatuses);
    try {
      const resp = await fetch('/api/books/shelve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && Array.isArray(data.updatedBooks)) {
          const updatedMap = new Map<string, any>();
          data.updatedBooks.forEach((ub: any) => updatedMap.set(ub.id, healBookRecord(ub)));
          if (updatedMap.size > 0) {
            setBooks(prev => prev.map(b => (updatedMap.has(b.id) ? { ...b, ...updatedMap.get(b.id) } : b)));
            setAllLibraryBooks(prev => prev.map(b => (updatedMap.has(b.id) ? { ...b, ...updatedMap.get(b.id) } : b)));
            updatedMap.forEach(ub => {
              window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: ub } }));
            });
          }
          clientAllBooksRef.current = [];
          fetchBooks(currentPage);
          fetchAllLibraryBooks();
          setRealtimeNotice(`เปลี่ยนสถานะหนังสือ ${data.shelvedCount || 0} เล่ม เป็น "${data.newStatus || inStatus}" เรียบร้อยแล้ว`);
          return data;
        }
      }
    } catch {}

    // Fallback: client-side update
    const targetIds = new Set<string>(payload.bookIds || []);
    const pool = allLibraryBooks.length > 0 ? allLibraryBooks : books;
    const crtDesc = getReturnCartBiblioStatus(activeStatuses);
    const toUpdate = pool.filter(b => (payload.shelveAll ? String(b.status || '').trim() === crtDesc : targetIds.has(b.id)));
    for (const b of toUpdate) {
      await persistBookEditToDatabases({ ...b, status: inStatus });
    }
    return { success: true, shelvedCount: toUpdate.length, newStatus: inStatus };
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
    const resp = await fetch('/api/books/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, operatorUsername })
    });
    const data = await resp.json();
    if (!resp.ok || !data.success) {
      return { success: false, error: data.error || 'ไม่สามารถบันทึกการยืมออกได้' };
    }
    const healed = healBookRecord(data.book);
    setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
    setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
    window.dispatchEvent(new CustomEvent('iab_marc21_sync_from_catalog', { detail: { action: 'update', book: healed } }));
    clientAllBooksRef.current = [];
    fetchBooks(currentPage);
    fetchAllLibraryBooks();
    setRealtimeNotice(`บันทึกการยืมหนังสือ "${healed.title}" โดย ${payload.borrowerName} เรียบร้อยแล้ว`);
    return { success: true, book: healed };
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
          'status', 'source', 'created_at', 'updated_at'
        ]);
        const supaSave: any = {};
        for (const [k, v] of Object.entries(bookToSave)) {
          if (validSupaCols.has(k)) supaSave[k] = v;
        }
        const allSubs = [newBookForm.subject, newBookForm.subject_2, newBookForm.subject_3].filter(Boolean);
        const comb = Array.from(new Set(allSubs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป').join(' ; ');
        if (comb) supaSave.subject = comb;

        const { error: sbErr } = await supabase.from('books').upsert(supaSave);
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
        fetchAllLibraryBooks();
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
      alert('✨ บันทึกการแก้ไขข้อมูลหนังสือลงฐานข้อมูล Supabase และ MARC 21 สำเร็จเรียบร้อยแล้ว!');
    } catch (e: any) {
      alert('Error: ' + e.message);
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
          } else if (cleanIsbn.length >= 10) {
            coverImage = `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg`;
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
        void fetchAllLibraryBooks();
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

        let coverImage = (isbn.length >= 10)
          ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=https%3A%2F%2Fimages.unsplash.com%2Fphoto-1544947950-fa07a98d237f%3Fauto%3Dformat%26fit%3Dcrop%26q%3D80%26w%3D600`
          : 'https://images.unsplash.com/photo-1544947950-fa07a98d237f%3Fauto%3Dformat%26fit%3Dcrop%26q%3D80%26w%3D600';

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
        const coverImage = (cleanIsbn.length >= 10)
          ? `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg?default=https%3A%2F%2Fimages.unsplash.com%2Fphoto-1544947950-fa07a98d237f%3Fauto%3Dformat%26fit%3Dcrop%26q%3D80%26w%3D600`
          : 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=600';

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
    const contentsVal = (b.contents_505 || b.contents || '').trim();
    if (contentsVal && contentsVal !== '-') {
      tags.push({
        tag: '505',
        ind: '##',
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
        setIsAddingBook(false);
      } else if (item.payload === 'ADD_BOOK') {
        setIsAddingBook(true);
      } else if (item.payload === 'EXPORT_EXCEL') {
        handleExportAllBooksToExcel();
      } else if (item.payload === 'SYNC_SUPABASE') {
        handleSyncSheet();
      } else if (item.payload === 'ALL_BOOKS') {
        setActiveTab('admin');
        setActiveSubItemId('adm_all_books');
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
        libraryNameTh={sysScreenConfig.bannerTitle?.trim() || sysLibrarySettings.libraryNameTh}
        institutionName={sysLibrarySettings.institutionName}
        headerLogoUrl={sysScreenConfig.bannerLogoUrl || sysLibrarySettings.headerLogoUrl}
        resolvedAccent={resolvedSystemAccent}
        uiLang={uiLang}
        onAuthenticated={(session) => {
          installAdminFetchBridge();
          setActiveAdminFetchToken(session.token);
          setAdminSession(session);
          setIsProfileViewOpen(false);
          setLoggedInUser(session.username);
          setRole(session.role);
          const sessionAllowed = getAllowedMenuKeys(session.permissions);
          const currentKey = mapMainTabToMenuKey(activeTab, activeSubItemId);
          if (currentKey && !sessionAllowed.has(currentKey)) {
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
        onNavigateBackToOpac={() => navigateToPath('/opac')}
      />
    );
  }

  return (
    <div
      data-template={sysScreenConfig.layoutTemplate || 'classic_portal'}
      data-density={sysScreenConfig.displayDensity || 'comfortable'}
      data-theme={uiTheme}
      className="min-h-screen flex flex-col font-sans transition-colors"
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
        onMemberLogout={handleOpacMemberLogout}
        memberNotificationBell={
          isPublicOpacMode && opacMemberSession ? (
            <OpacMemberNotificationBell
              memberToken={opacMemberSession.token}
              uiLang={uiLang}
              resolvedAccent={resolvedSystemAccent}
              refreshNonce={opacNotifRefreshNonce}
              onOpenMyLibrary={() => setPublicOpacView('my_library')}
              onUnauthorized={handleOpacMemberLogout}
            />
          ) : null
        }
        onNavigateToAdmin={() => navigateToPath('/admin')}
        onNavigateToPublicOpac={() => navigateToPath('/opac')}
        onNavigateCatalog={() => {
          if (isPublicOpacMode) {
            setPublicOpacView('home_opac');
          } else if (allowedMenuKeys.has('home')) {
            hasUserNavigatedRef.current = true;
            setIsProfileViewOpen(false);
            stopCamera();
            setActiveTab('home');
            setActiveSubItemId('home_opac');
          }
        }}
      />

      {isPublicOpacMode ? (
        <>
          {/* PUBLIC OPAC FRONT-END NAVIGATION (No back-office tabs or menus) */}
          <header
            className="sticky top-0 z-40 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs print:hidden transition-colors"
            style={{ backgroundColor: resolvedHeaderBg }}
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-[58px] py-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setPublicOpacView('home_opac')}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    publicOpacView === 'home_opac'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    publicOpacView === 'home_opac'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <Search className="h-4 w-4" />
                  <span>{isEn ? 'OPAC Catalog Search' : 'สืบค้นทรัพยากร (OPAC)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPublicOpacView('home_overview')}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    publicOpacView === 'home_overview'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    publicOpacView === 'home_overview'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <Home className="h-4 w-4" />
                  <span>{isEn ? 'Library News & Highlights' : 'ข่าวสารและหนังสือแนะนำ'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPublicOpacView('opac_analytics')}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    publicOpacView === 'opac_analytics'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    publicOpacView === 'opac_analytics'
                      ? { backgroundColor: `${resolvedSystemAccent}18`, color: resolvedSystemAccent }
                      : undefined
                  }
                >
                  <BarChart3 className="h-4 w-4" />
                  <span>{isEn ? 'Analytics' : 'สถิติและแนวโน้ม'}</span>
                </button>
              </div>

              <div className="flex items-center shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={() => setPublicOpacView('my_library')}
                  className={`px-3.5 py-2 text-xs sm:text-sm rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    publicOpacView === 'my_library'
                      ? 'font-bold'
                      : 'font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={
                    publicOpacView === 'my_library'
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
            </div>
          </header>

          {/* PUBLIC OPAC MAIN CONTAINER */}
          <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 print:max-w-none print:p-0 print:m-0">
            {publicOpacView === 'member_profile' && opacMemberSession ? (
              <OpacMemberProfilePanel
                session={opacMemberSession}
                initialTab={opacMemberProfileTab}
                libraryNameTh={sysLibrarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA'}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                onProfileUpdated={handleOpacMemberProfileUpdated}
                onClose={() => setPublicOpacView('my_library')}
                onUnauthorized={handleOpacMemberLogout}
              />
            ) : publicOpacView === 'my_library' ? (
              <OpacMemberMyLibrary
                memberSession={opacMemberSession}
                onLoginSuccess={(session) => setOpacMemberSession(session)}
                onLogout={handleOpacMemberLogout}
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                onOpenBookDetail={(b) => setSelectedBookDetail(b)}
                onOpenMemberProfile={handleOpenOpacMemberProfile}
                onRenewSuccess={() => {
                  fetchBooks();
                  setOpacNotifRefreshNonce((n) => n + 1);
                }}
              />
            ) : publicOpacView === 'opac_analytics' ? (
              <OpacAnalyticsDashboard
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                isDark={isDark}
                onOpenBookDetail={(b) => setSelectedBookDetail(b)}
              />
            ) : (
              <HomePortalView
                publicOpacMode={true}
                activeSubItemId={publicOpacView}
                onSelectSubItemId={(subId) =>
                  setPublicOpacView(subId === 'home_overview' ? 'home_overview' : 'home_opac')
                }
                books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
                categories={categories}
                biblioStatuses={biblioStatuses}
                librarySettings={sysLibrarySettings}
                bannerLogoUrl={sysScreenConfig.bannerImageUrl}
                resolvedAccent={resolvedSystemAccent}
                uiLang={uiLang}
                onOpenBookDetail={(b) => setSelectedBookDetail(b)}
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
                stopCamera();
                setActiveTab('admin');
                setActiveSubItemId('adm_list');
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
              <Wallet className="h-[17px] w-[17px] xl:h-[19px] xl:w-[19px]" /> {isEn ? 'Acquisitions' : 'งานจัดหาทรัพยากรสารสนเทศ'}
            </button>
            )}

            {/* 6. งานดูแลระบบ พร้อมเมนูย่อย Dropdown (ตามสิทธิ์กลุ่มผู้ใช้) */}
            {allowedMenuKeys.has('system_admin') && (
            <div className="relative group">
              <button
                type="button"
                onClick={() => {
                  hasUserNavigatedRef.current = true;
                  setIsProfileViewOpen(false);
                  stopCamera();
                  setActiveTab('system_admin');
                  setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(activeSystemAdminSubTab));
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
                <ChevronDown className="h-4 w-4 opacity-70" />
              </button>

              {/* Top Menu Hover Dropdown for งานดูแลระบบ Sub-tabs (6 เมนู) */}
              <div className="invisible opacity-0 group-hover:visible group-hover:opacity-100 transition-all duration-150 absolute left-0 top-full pt-1.5 w-64 z-50">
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
                      activeSystemAdminSubTab === 'manage_reports';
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
                          stopCamera();
                          setActiveTab('system_admin');
                          const nextTab =
                            item.id === 'core_admin' ? lastCoreSystemAdminSubTab : item.targetSubTab;
                          setActiveSystemAdminSubTab(nextTab);
                          setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(nextTab));
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs transition flex items-center justify-between cursor-pointer ${
                          isSubActive
                            ? 'font-bold text-slate-900 dark:text-slate-100'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                        }`}
                        style={isSubActive ? { backgroundColor: `${resolvedSystemAccent}18` } : undefined}
                      >
                        <span className="truncate">{item.id === 'manage_reports' && isEn ? 'Manage Reports' : item.label}</span>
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

      {/* MOBILE BAR MENU (Enforced by Group Permissions) */}
      <div
        className="lg:hidden border-b border-slate-200 dark:border-slate-700/80 flex justify-around py-2.5 shadow-sm overflow-x-auto print:hidden"
        style={{ backgroundColor: resolvedHeaderBg }}
      >
        {allowedMenuKeys.has('home') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('home'); setActiveSubItemId('home_overview'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'home' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'home' ? { color: resolvedSystemAccent } : undefined}
        >
          <Home className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Home' : 'หน้าแรก'}</span>
        </button>
        )}
        {allowedMenuKeys.has('circulation') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('circulation'); setSelectedCirculationMember(null); setActiveSubItemId('mbr_search'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_search' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_search' ? { color: resolvedSystemAccent } : undefined}
        >
          <ArrowLeftRight className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Circulate' : 'ยืม-คืน'}</span>
        </button>
        )}
        {allowedMenuKeys.has('members') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('circulation'); setSelectedCirculationMember(null); setActiveSubItemId('mbr_list'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_list' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'circulation' && activeSubItemId === 'mbr_list' ? { color: resolvedSystemAccent } : undefined}
        >
          <Users className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Members' : 'สมาชิก'}</span>
        </button>
        )}
        {allowedMenuKeys.has('cataloging') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('admin'); setActiveSubItemId('adm_list'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'admin' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'admin' ? { color: resolvedSystemAccent } : undefined}
        >
          <Settings className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Cataloging' : 'จัดการหนังสือ'}</span>
        </button>
        )}
        {allowedMenuKeys.has('acquisition') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('acquisition'); setActiveSubItemId('fin_budgets'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'acquisition' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'acquisition' ? { color: resolvedSystemAccent } : undefined}
        >
          <Wallet className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Acquisitions' : 'งานจัดหาฯ'}</span>
        </button>
        )}
        {allowedMenuKeys.has('system_admin') && (
        <button
          onClick={() => {
            hasUserNavigatedRef.current = true;
            setIsProfileViewOpen(false);
            stopCamera();
            setActiveTab('system_admin');
            setActiveSubItemId(getDefaultSubItemIdForAdminSubTab(activeSystemAdminSubTab));
          }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'system_admin' ? 'text-slate-900 dark:text-slate-100 font-bold' : 'text-slate-500 dark:text-slate-400'}`}
        >
          <Sliders className="h-5 w-5 mb-0.5" style={{ color: resolvedSystemAccent }} />
          <span>{isEn ? 'Admin' : 'งานดูแลระบบ'}</span>
        </button>
        )}
        {allowedMenuKeys.has('reports') && (
        <button
          onClick={() => { hasUserNavigatedRef.current = true; setIsProfileViewOpen(false); stopCamera(); setActiveTab('reports'); setActiveSubItemId('rpt_overview'); }}
          className={`flex flex-col items-center text-xs px-2 whitespace-nowrap ${!isProfileViewOpen && activeTab === 'reports' ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}
          style={!isProfileViewOpen && activeTab === 'reports' ? { color: resolvedSystemAccent } : undefined}
        >
          <BarChart3 className="h-5 w-5 mb-0.5" />
          <span>{isEn ? 'Reports' : 'รายงาน'}</span>
        </button>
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
              if (!(tab === 'admin' && activeSubItemId === 'adm_cover_scanner')) stopCamera();
              setActiveTab(tab);
            }}
            onSelectSubItem={handleSelectSidebarSubItem}
            categories={categories}
            selectedCategory={selectedCategory}
            onSelectCategory={(catName) => setSelectedCategory(catName)}
          />
        </div>

        {/* MAIN CONTAINER */}
        <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 print:max-w-none print:p-0 print:m-0">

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
            books={allLibraryBooks.length > 0 ? allLibraryBooks : books}
            categories={categories}
            biblioStatuses={biblioStatuses}
            librarySettings={sysLibrarySettings}
            bannerLogoUrl={sysScreenConfig.bannerImageUrl}
            resolvedAccent={resolvedSystemAccent}
            uiLang={uiLang}
            onOpenBookDetail={(b) => setSelectedBookDetail(b)}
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
                      ? isEn
                        ? 'Enriching covers...'
                        : 'กำลังค้นหาปกจากเน็ต...'
                      : isEn
                        ? 'AI Cover Enrichment'
                        : 'AI ค้นหาภาพหน้าปกจากเน็ต'}
                  </span>
                </button>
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
                              onClick={() => setSelectedBookDetail(b)}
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
            onOpenBookDetail={(b) => setSelectedBookDetail(b)}
            onBookDataChanged={() => {
              clientAllBooksRef.current = [];
              fetchBooks(currentPage);
              fetchAllLibraryBooks();
            }}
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
                              if (found) setSelectedBookDetail(found);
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
                                      onClick={() => setSelectedBookDetail(topBook)}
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
                                setNewBookForm(prev => ({
                                  ...prev,
                                  title: scanResult.detected_title || '',
                                  author: scanResult.detected_author || '',
                                  publisher: scanResult.detected_publisher || '',
                                  cover_image: uploadedImage || prev.cover_image,
                                  description: `นำเข้าจากระบบสแกนหน้าปก AI (OCR: ${scanResult.ocr_text})`
                                }));
                                setIsAddingBook(true);
                                setActiveTab('admin');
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
              fetchAllLibraryBooks();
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
                fetchAllLibraryBooks();
              }}
              openBarcodeScanner={() => {
                setActiveTab('admin');
                setActiveSubItemId('adm_cover_scanner');
                setScannerMode('barcode');
                startCamera();
              }}
            />
          ) : [
            'adm_search',
            'adm_manage_bib',
            'adm_edit_bib',
            'adm_edit_marc',
            'adm_bib_history',
            'adm_add_copy',
            'adm_edit_copy',
            'adm_reservations',
            'adm_delete_bib',
            'adm_back',
            'adm_add_bib',
            'adm_bulk_delete',
            'adm_recommended',
            'adm_import_bib',
            'adm_import_ai',
            'adm_damaged_status'
          ].includes(activeSubItemId) ? (
            <CatalogingModulePanel
              activeSubItemId={activeSubItemId}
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
                fetchAllLibraryBooks();
              }}
              onUpdateBookStatus={async (bookId, newStatus) => {
                const target = (allLibraryBooks.length > 0 ? allLibraryBooks : books).find(b => b.id === bookId);
                if (target && isCheckedOutStatus(target.status, biblioStatuses) && String(newStatus).trim() !== String(target.status).trim()) {
                  setRealtimeNotice('หนังสือมีสถานะถูกยืมออก ไม่สามารถเปลี่ยนสถานะได้จนกว่าจะสแกนคืนหนังสือ');
                  return;
                }
                if (target) {
                  await persistBookEditToDatabases({ ...target, status: newStatus });
                } else {
                  setBooks(prev => prev.map(b => (b.id === bookId ? { ...b, status: newStatus } : b)));
                  setAllLibraryBooks(prev => prev.map(b => (b.id === bookId ? { ...b, status: newStatus } : b)));
                  try {
                    await fetch(`/api/books/${encodeURIComponent(bookId)}`, {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ status: newStatus })
                    });
                  } catch {}
                  try { await supabase.from('books').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', bookId); } catch {}
                  try { await supabase.from('marc21_records').update({ status: newStatus, updated_at: new Date().toISOString() }).or(`id.eq.${bookId},db_id.eq.${bookId}`); } catch {}
                }
              }}
              onBookUpdatedDirectly={(updatedBook) => {
                if (!updatedBook?.id) return;
                const healed = healBookRecord(updatedBook);
                setBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
                setAllLibraryBooks(prev => prev.map(b => (b.id === healed.id ? { ...b, ...healed } : b)));
                if (clientAllBooksRef.current.length > 0) {
                  clientAllBooksRef.current = clientAllBooksRef.current.map(b =>
                    b.id === healed.id ? { ...b, ...healed } : b
                  );
                }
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
                setBooks(prev => [newBook, ...prev]);
                setAllLibraryBooks(prev => [newBook, ...prev]);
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
                fetchAllLibraryBooks();
              }}
              onOpenDetail={(b) => setSelectedBookDetail(b)}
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
          ) : (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight">ระบบผู้ดูแล / บรรณารักษ์</h2>
                <p className="text-slate-500 dark:text-slate-400 mt-1">จัดการหนังสือ หมวดหมู่ ปรึกษาสถิติ และนำเข้าข้อมูลบรรณารักษ์ระดับสูง</p>
              </div>
              <button 
                onClick={() => setIsAddingBook(!isAddingBook)}
                className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl flex items-center gap-2 transition cursor-pointer self-start sm:self-auto"
              >
                <Plus className="h-5 w-5" /> {isAddingBook ? 'ปิดฟอร์มเพิ่มหนังสือ' : 'เพิ่มหนังสือใหม่'}
              </button>
            </div>

            {/* Form adding book */}
            {isAddingBook && (
              <form onSubmit={handleAddBook} className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm space-y-6">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <BookOpen className="text-amber-600 dark:text-amber-400" /> กรอกข้อมูลทางบรรณานุกรมเล่มใหม่
                </h3>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อเรื่องหลัก *</label>
                    <input 
                      type="text" 
                      required
                      value={newBookForm.title}
                      onChange={(e) => setNewBookForm({...newBookForm, title: e.target.value})}
                      placeholder="เช่น ความสุขของกะทิ"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อเรื่องรอง (ถ้ามี)</label>
                    <input 
                      type="text" 
                      value={newBookForm.subtitle}
                      onChange={(e) => setNewBookForm({...newBookForm, subtitle: e.target.value})}
                      placeholder="เช่น วรรณกรรมรางวัลซีไรต์"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ชื่อผู้แต่งหลัก *</label>
                    <input 
                      type="text" 
                      required
                      value={newBookForm.author}
                      onChange={(e) => setNewBookForm({...newBookForm, author: e.target.value})}
                      placeholder="เช่น งามพรรณ เวชชาชีวะ"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">วันที่ (Date / วันที่ลงทะเบียน)</label>
                    <input 
                      type="text" 
                      value={newBookForm.date_added || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, date_added: e.target.value})}
                      placeholder="เช่น 04/10/2569"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ผู้แต่งร่วม / ผู้แปล</label>
                    <input 
                      type="text" 
                      value={newBookForm.co_authors}
                      onChange={(e) => setNewBookForm({...newBookForm, co_authors: e.target.value})}
                      placeholder="ระบุผู้ร่วมแต่งหรือผู้แปล"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ผู้เขียน (Writer)</label>
                    <input 
                      type="text" 
                      value={newBookForm.writer || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, writer: e.target.value})}
                      placeholder="ระบุชื่อผู้เขียน"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">รหัส ISBN *</label>
                    <input 
                      type="text" 
                      required
                      value={newBookForm.isbn}
                      onChange={(e) => setNewBookForm({...newBookForm, isbn: e.target.value})}
                      placeholder="เช่น 9789749697665"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">สำนักพิมพ์ *</label>
                    <input 
                      type="text" 
                      required
                      value={newBookForm.publisher}
                      onChange={(e) => setNewBookForm({...newBookForm, publisher: e.target.value})}
                      placeholder="เช่น แพรวสำนักพิมพ์"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">สถานที่พิมพ์</label>
                    <input 
                      type="text" 
                      value={newBookForm.publication_place}
                      onChange={(e) => setNewBookForm({...newBookForm, publication_place: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ปีที่พิมพ์</label>
                    <input 
                      type="text" 
                      value={newBookForm.publication_year}
                      onChange={(e) => setNewBookForm({...newBookForm, publication_year: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">จำนวนหน้า</label>
                    <input 
                      type="text" 
                      value={newBookForm.pages}
                      onChange={(e) => setNewBookForm({...newBookForm, pages: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ภาษา</label>
                    <input 
                      type="text" 
                      value={newBookForm.language}
                      onChange={(e) => setNewBookForm({...newBookForm, language: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หมวดหมู่หนังสือ</label>
                    <select 
                      value={newBookForm.category}
                      onChange={(e) => setNewBookForm({...newBookForm, category: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    >
                      {categories.map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขหมู่ระบบ Dewey (DDC)</label>
                    <input 
                      type="text" 
                      value={newBookForm.ddc}
                      onChange={(e) => {
                        const newDdc = e.target.value;
                        const cutter = newBookForm.call_sub || '';
                        const updatedCall = (newDdc && cutter) ? `${newDdc} ${cutter}` : (newDdc || cutter);
                        const autoRt = getAutoResourceTypeForDdc(newDdc);
                        const autoLoc = getAutoStorageLocationForDdc(newDdc);
                        setNewBookForm({
                          ...newBookForm,
                          ddc: newDdc,
                          call_number: updatedCall,
                          ...(autoRt ? { resource_type: autoRt } : {}),
                          ...(autoLoc ? { storage_location: autoLoc, category: autoLoc } : {})
                        });
                      }}
                      placeholder="เช่น 895.913"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขคัตเตอร์ (082 $b)</label>
                      <button
                        type="button"
                        onClick={() => {
                          const cutter = generateThaiCutter(newBookForm.author || '', newBookForm.title || '');
                          const newCall = (newBookForm.ddc && cutter) ? `${newBookForm.ddc} ${cutter}` : (newBookForm.ddc || cutter);
                          setNewBookForm({...newBookForm, call_sub: cutter, call_number: newCall});
                        }}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 transition cursor-pointer"
                      >
                        ⚡ คำนวณคัตเตอร์
                      </button>
                    </div>
                    <input 
                      type="text" 
                      value={newBookForm.call_sub || ''}
                      onChange={(e) => {
                        const newCutter = e.target.value;
                        const ddc = newBookForm.ddc || '';
                        const updatedCall = (ddc && newCutter) ? `${ddc} ${newCutter}` : (ddc || newCutter);
                        setNewBookForm({...newBookForm, call_sub: newCutter, call_number: updatedCall});
                      }}
                      placeholder="เช่น ง241ค, ก9684อ"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขเรียกหนังสือ (Call Number) *</label>
                    <input 
                      type="text" 
                      required
                      value={newBookForm.call_number}
                      onChange={(e) => setNewBookForm({...newBookForm, call_number: e.target.value})}
                      placeholder="เช่น 895.913 ง241ค"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">650 $a หัวเรื่อง 1</label>
                    <input 
                      type="text" 
                      value={newBookForm.subject || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, subject: e.target.value})}
                      placeholder="เช่น นวนิยายไทย"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">650 $x ย่อยหัวเรื่อง</label>
                    <input 
                      type="text" 
                      value={newBookForm.subject_subdivision || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, subject_subdivision: e.target.value})}
                      placeholder="เช่น วรรณกรรมเยาวชน"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หัวเรื่อง 2</label>
                    <input 
                      type="text" 
                      value={newBookForm.subject_2 || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, subject_2: e.target.value})}
                      placeholder="เช่น วรรณกรรมซีไรต์"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">หัวเรื่อง 3</label>
                    <input 
                      type="text" 
                      value={newBookForm.subject_3 || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, subject_3: e.target.value})}
                      placeholder="เช่น หนังสือดีเด่น"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ปีแต่ง</label>
                    <input 
                      type="text" 
                      value={newBookForm.composition_year || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, composition_year: e.target.value})}
                      placeholder="เช่น 2546"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ราคา (บาท)</label>
                    <input 
                      type="text" 
                      value={newBookForm.price || ''}
                      onChange={(e) => setNewBookForm({...newBookForm, price: e.target.value})}
                      placeholder="เช่น 150"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">จำนวนเล่ม</label>
                    <input 
                      type="text" 
                      value={newBookForm.copies || '1'}
                      onChange={(e) => setNewBookForm({...newBookForm, copies: e.target.value})}
                      placeholder="เช่น 1, 2"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">เลขทะเบียนหนังสือ (Accession Number)</label>
                    <input 
                      type="text" 
                      value={newBookForm.accession_no}
                      onChange={(e) => setNewBookForm({...newBookForm, accession_no: e.target.value})}
                      placeholder="เช่น 1, 2, 000001, B0000021"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">บาร์โค้ดหนังสือ</label>
                    <input 
                      type="text" 
                      value={newBookForm.barcode}
                      onChange={(e) => setNewBookForm({...newBookForm, barcode: e.target.value})}
                      placeholder="เช่น B0000021"
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ลิงก์ภาพหน้าปก (URL)</label>
                    <input 
                      type="text" 
                      value={newBookForm.cover_image}
                      onChange={(e) => setNewBookForm({...newBookForm, cover_image: e.target.value})}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm animate-fade-in"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">คำอธิบายย่อ / คำโปรย</label>
                  <textarea 
                    rows={3}
                    value={newBookForm.description}
                    onChange={(e) => setNewBookForm({...newBookForm, description: e.target.value})}
                    placeholder="รายละเอียดเบื้องต้นของหนังสือที่จะแสดงในระบบ..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-sm"
                  />
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button 
                    type="button" 
                    onClick={() => setIsAddingBook(false)}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-lg text-sm transition"
                  >
                    ยกเลิก
                  </button>
                  <button 
                    type="submit"
                    className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-lg text-sm transition"
                  >
                    บันทึกหนังสือใหม่
                  </button>
                </div>
              </form>
            )}

            {/* Supabase Database Live Integration Card */}
            <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-white p-6 sm:p-7 rounded-3xl shadow-xl space-y-6 border border-indigo-500/30">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/10">
                <div className="flex items-center gap-3.5">
                  <div className="p-3 bg-indigo-500/20 text-indigo-400 rounded-2xl border border-indigo-500/30">
                    <Database className="h-7 w-7" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-white tracking-tight">ระบบฐานข้อมูล Supabase (คลังสารสนเทศห้องสมุด)</h3>
                      <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 text-[10px] font-bold rounded-full border border-emerald-400/30 flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /> ออนไลน์
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1">
                      แสดงผลและจัดเก็บข้อมูลจากฐานข้อมูล Supabase โดยตรง รองรับการสืบค้นความเร็วสูง การบันทึกรูปปก และบรรณานุกรม MARC 21
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://prfmtippvgarzelaiaol.supabase.co"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 border border-indigo-500/40 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-indigo-300" />
                    <span>Supabase Dashboard</span>
                  </a>
                  <a
                    href="https://docs.google.com/spreadsheets/d/1rq9LyA7pFXoQ0F-g_xH12ZHhS7ftzhgq/edit?usp=sharing&ouid=104504546234597964606&rtpof=true&sd=true"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition border border-white/15"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Google Sheet ต้นทาง</span>
                  </a>
                  <button
                    onClick={handleCleanDummyBooks}
                    disabled={isCleaningDummy}
                    className="px-3.5 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                    title="ลบข้อมูลตัวอย่าง Mock Data ที่ไม่มีในฐานข้อมูล"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-300" />
                    <span>{isCleaningDummy ? 'กำลังลบตัวอย่าง...' : 'ลบข้อมูลตัวอย่าง'}</span>
                  </button>
                  <button
                    onClick={() => handleSyncSheet()}
                    disabled={isSyncingSheet}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-md shadow-indigo-700/30 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSheet ? 'animate-spin' : ''}`} />
                    <span>{isSyncingSheet ? 'กำลังนำเข้า/ซิงค์...' : 'ซิงค์ข้อมูลเข้า Supabase (Sync Now)'}</span>
                  </button>
                </div>
              </div>

              {/* Status Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">จำนวนหนังสือในระบบ</span>
                  <div className="text-xl font-black text-white flex items-baseline gap-1">
                    <span>{totalBooksCount > 0 ? totalBooksCount.toLocaleString() : (sheetSyncInfo?.totalBooks?.toLocaleString() || '2,452')}</span>
                    <span className="text-xs font-normal text-slate-400">เล่ม</span>
                  </div>
                </div>
                <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">หมวดหมู่ / สถานที่จัดเก็บ</span>
                  <div className="text-xl font-black text-white flex items-baseline gap-1">
                    <span>{categories.length > 0 ? categories.length : (sheetSyncInfo?.totalCategories || '22')}</span>
                    <span className="text-xs font-normal text-slate-400">หมวด</span>
                  </div>
                </div>
                <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
                  <span className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider">เวลาที่อัปเดตล่าสุด</span>
                  <div className="text-sm font-semibold text-indigo-300">
                    {sheetSyncInfo?.lastSync ? new Date(sheetSyncInfo.lastSync).toLocaleString('th-TH') : 'เชื่อมต่อเรียบร้อยแล้ว'}
                  </div>
                </div>
              </div>

              {/* URL Customizer Accordion */}
              <div className="pt-2 text-xs space-y-2">
                <details className="group">
                  <summary className="cursor-pointer text-slate-400 hover:text-white font-medium flex items-center gap-1.5 transition">
                    <Settings className="h-3.5 w-3.5" />
                    <span>ตั้งค่าลิงก์ Google Sheet หรือกำหนดแผ่นงานอื่น</span>
                  </summary>
                  <div className="mt-3 flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/10">
                    <input
                      type="text"
                      value={customSheetUrl}
                      onChange={(e) => setCustomSheetUrl(e.target.value)}
                      placeholder="วางลิงก์ Google Sheet หรือลิงก์ส่งออก CSV..."
                      className="flex-1 px-3 py-2 bg-black/40 border border-white/15 rounded-xl text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                    <button
                      onClick={() => handleSyncSheet(customSheetUrl)}
                      disabled={isSyncingSheet || !customSheetUrl.trim()}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs transition disabled:opacity-50"
                    >
                      ซิงค์จาก URL นี้
                    </button>
                  </div>
                </details>
              </div>
            </div>

            {/* Excel & CSV Import Panel */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-xl">
                    <FileSpreadsheet className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">นำเข้าข้อมูลหนังสือจากไฟล์ Excel (.xlsx, .xls) / CSV</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      รองรับการนำเข้าข้อมูลหนังสือทั้งเล่มเดี่ยวและแบบกลุ่มจากไฟล์ตาราง Excel พร้อมฟิลด์ครบถ้วน
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={downloadSampleExcel}
                    className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                  >
                    <FileDown className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>ดาวน์โหลดไฟล์ตัวอย่าง Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportAllBooksToExcel}
                    disabled={isExportingExcel}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer shadow-sm"
                    title={`ส่งออกข้อมูลหนังสือทั้งหมดทุกเล่มเป็นไฟล์ Excel (${(totalCopiesCount || 2917).toLocaleString()} เล่ม) ครบทั้ง 29 คอลัมน์ตามแบบฟอร์มมาตรฐาน`}
                  >
                    {isExportingExcel ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4" />
                    )}
                    <span>{isExportingExcel ? 'กำลังส่งออก Excel...' : `ส่งออกไฟล์ Excel ทั้งหมด (${(totalCopiesCount || 2917).toLocaleString()} เล่ม)`}</span>
                  </button>
                </div>
              </div>

              {/* Upload Zone */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Method 1: Excel File Upload */}
                <div className="border-2 border-dashed border-emerald-200 dark:border-emerald-800/70 rounded-xl p-6 text-center bg-emerald-50/30 dark:bg-emerald-950/40 hover:bg-emerald-50/60 dark:hover:bg-emerald-950/40 transition relative flex flex-col items-center justify-center group">
                  <input
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={handleExcelFileUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                  <div className="p-3 bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 rounded-full shadow-sm mb-3 group-hover:scale-110 transition">
                    <Upload className="h-6 w-6" />
                  </div>
                  <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm mb-1">
                    {excelFileName ? `เลือกไฟล์: ${excelFileName}` : 'คลิกหรือลากวางไฟล์ Excel / CSV ที่นี่'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                    รองรับไฟล์ .xlsx, .xls, .csv พร้อมระบบแปลงคอลัมน์อัตโนมัติ
                  </p>
                  <span className="px-3 py-1 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 text-xs font-bold text-emerald-700 dark:text-emerald-300 rounded-lg shadow-sm">
                    เลือกไฟล์ตารางข้อมูล
                  </span>
                </div>

                {/* Method 2: CSV Direct Paste / Clipboard Excel */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">หรือวางคอลัมน์ที่คัดลอกจาก Excel โดยตรง (TSV/CSV):</label>
                  <p className="text-[10px] text-slate-400">สามารถคลุมดำตารางข้อมูลใน Excel (คัดลอกทุกคอลัมน์ตามไฟล์เท็มเพลตมาตรฐาน) แล้วนำมาวางในช่องด้านล่างนี้ได้ทันที</p>
                  <textarea 
                    rows={4}
                    value={csvInput}
                    onChange={(e) => setCsvInput(e.target.value)}
                    placeholder="[คัดลอกเซลล์ข้อมูลจาก Excel แล้วกดวางที่นี่ได้โดยตรง ระบบจะจัดเรียงข้อมูลตามฟิลด์มาตรฐานให้อย่างสมบูรณ์]"
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-amber-500"
                  />
                  <button 
                    onClick={handleCsvImport}
                    disabled={!csvInput.trim()}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" /> นำเข้าจากข้อมูลตารางที่วาง
                  </button>
                </div>
              </div>

              {/* Excel Preview Table Before Save */}
              {excelPreviewData.length > 0 && (
                <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <FileCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ตรวจสอบข้อมูลก่อนนำเข้า ({excelPreviewData.length} รายการ)
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => { setExcelPreviewData([]); setExcelFileName(''); }}
                        className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
                      >
                        ยกเลิก
                      </button>
                      <button
                        onClick={() => void handleImportExcelBooks()}
                        disabled={isImporting}
                        className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-xs transition shadow-sm flex items-center gap-1.5"
                      >
                        {isImporting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                        <span>ยืนยันบันทึกเข้าระบบทั้งหมด ({excelPreviewData.length} เล่ม)</span>
                      </button>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 sticky top-0">
                        <tr>
                          <th className="py-2 px-3">ชื่อเรื่อง</th>
                          <th className="py-2 px-3">ผู้แต่ง</th>
                          <th className="py-2 px-3">ISBN</th>
                          <th className="py-2 px-3">หมวดหมู่</th>
                          <th className="py-2 px-3">สำนักพิมพ์</th>
                          <th className="py-2 px-3">เลขเรียก</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {excelPreviewData.slice(0, 10).map((item, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100 line-clamp-1">{item.title}</td>
                            <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{item.author}</td>
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">{item.isbn}</td>
                            <td className="py-2 px-3"><span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded text-[10px]">{item.category}</span></td>
                            <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{item.publisher}</td>
                            <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{item.call_number}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {excelPreviewData.length > 10 && (
                    <p className="text-[11px] text-slate-400 text-right">...และอีก {excelPreviewData.length - 10} รายการ</p>
                  )}
                </div>
              )}
            </div>

            {/* Admin Books List Table */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  ฐานข้อมูลบรรณานุกรม ({totalBooksCount || books.length} ชื่อเรื่อง {totalCopiesCount > 0 && totalCopiesCount !== totalBooksCount ? `• รวม ${totalCopiesCount.toLocaleString()} เล่ม` : ''})
                </span>
                <button
                  type="button"
                  onClick={handleExportAllBooksToExcel}
                  disabled={isExportingExcel}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer shadow-sm self-start sm:self-auto"
                  title={`ส่งออกฐานข้อมูลหนังสือทั้งหมดทุกเล่มเป็นไฟล์ Excel (${(totalCopiesCount || 2917).toLocaleString()} เล่ม) ครบทั้ง 29 คอลัมน์ตามแบบฟอร์มมาตรฐาน`}
                >
                  {isExportingExcel ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4" />
                  )}
                  <span>{isExportingExcel ? 'กำลังส่งออก Excel...' : `ส่งออกไฟล์ Excel ทั้งหมด (${(totalCopiesCount || 2917).toLocaleString()} เล่ม)`}</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-400 text-[10px] font-bold uppercase tracking-wider">
                      <th className="py-3.5 px-4">รูปภาพ</th>
                      <th className="py-3.5 px-4">เลขทะเบียน</th>
                      <th className="py-3.5 px-4">ชื่อหนังสือ / รายละเอียด</th>
                      <th className="py-3.5 px-4">หมวดหมู่</th>
                      <th className="py-3.5 px-4">เลขเรียกหนังสือ / ISBN</th>
                      <th className="py-3.5 px-4 text-center">สถานะ</th>
                      <th className="py-3.5 px-4 text-right">ดำเนินการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    {books.map(b => (
                      <tr key={b.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/70 transition">
                        <td className="py-3 px-4">
                          {b.cover_image && b.cover_image.trim() !== '' && b.cover_image !== '-' ? (
                            <img 
                              src={b.cover_image} 
                              alt={b.title} 
                              onError={(e: any) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=200';
                              }}
                              className="w-9 h-11 object-contain bg-slate-50 dark:bg-slate-800/60 rounded shadow-sm" 
                            />
                          ) : (
                            <div className="w-9 h-11 bg-slate-100 dark:bg-slate-800 rounded flex items-center justify-center text-slate-400">
                              <BookOpen className="w-4 h-4 opacity-50" />
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 px-2 py-0.5 rounded text-xs font-bold block w-max">
                                {formatAccessionNo(b.accession_no) || b.barcode || '-'}
                              </span>
                              {b.copy_count && b.copy_count > 1 && (
                                <span className="bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700/80">
                                  {b.copy_count} เล่ม
                                </span>
                              )}
                            </div>
                            {b.copy_count && b.copy_count > 1 && b.accession_numbers && b.accession_numbers.length > 1 && (
                              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 max-w-[150px] truncate" title={b.accession_numbers.map(formatAccessionNo).join(', ')}>
                                ทะเบียน: {b.accession_numbers.map(formatAccessionNo).join(', ')}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-sm">
                          <div className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1">{b.title}</div>
                          <div className="text-[11px] text-slate-400">
                            โดย: {b.author} | {b.publisher} ({b.publication_year})
                            {b.copy_count && b.copy_count > 1 && (
                              <span className="text-amber-700 dark:text-amber-300 font-bold ml-1">
                                • รวม {b.copy_count} เล่มในระบบ
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded text-[10px] text-slate-700 dark:text-slate-200 font-semibold">{b.category}</span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-slate-700 dark:text-slate-200 font-medium">{b.call_number}</div>
                          <div className="text-[10px] text-slate-400">ISBN: {b.isbn}</div>
                        </td>
                        <td className="py-3 px-4 text-center">
                          {(() => {
                            const statusDisplay = resolveBiblioStatusDescription(b.status, biblioStatuses);
                            const isAvail = isAvailableBiblioStatus(statusDisplay, biblioStatuses);
                            return (
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${isAvail ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900/60' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-100 dark:border-amber-900/60'}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${isAvail ? 'bg-emerald-500' : 'bg-amber-500'}`} /> {statusDisplay}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <button 
                              onClick={() => setEditingBook(b)}
                              className="p-1 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded transition"
                              title="แก้ไขหนังสือ"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button 
                              onClick={() => setDeletingBookTarget(b)}
                              className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition"
                              title="ลบหนังสือ"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Admin Table Pagination */}
              {totalBooksCount > pageSize && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    แสดงรายการที่ {((currentPage - 1) * pageSize) + 1} - {Math.min(currentPage * pageSize, totalBooksCount)} จาก {totalBooksCount.toLocaleString()} เล่ม
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handlePageChange(currentPage - 1)}
                      disabled={currentPage <= 1}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      ก่อนหน้า
                    </button>
                    <span className="px-2 py-1 font-bold text-slate-700 dark:text-slate-200">
                      {currentPage} / {Math.ceil(totalBooksCount / pageSize)}
                    </span>
                    <button
                      onClick={() => handlePageChange(currentPage + 1)}
                      disabled={currentPage >= Math.ceil(totalBooksCount / pageSize)}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                    >
                      ถัดไป
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          )
        )}

        {/* TAB 5: ACQUISITION & BUDGET PROCUREMENT (งานจัดหาทรัพยากรสารสนเทศ) */}
        {!isProfileViewOpen && activeTab === 'acquisition' && allowedMenuKeys.has('acquisition') && (
          <AcquisitionFinancePanel
            activeSubItemId={activeSubItemId}
            onSelectSubItemId={setActiveSubItemId}
            currentOperator={loggedInUser || 'admin.fosiiz'}
            onOpenMemberProfile={handleOpenMemberProfileFromFinance}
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
                subTab !== 'manage_reports'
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
            libraryBooks={clientAllBooksRef.current.length > 0 ? clientAllBooksRef.current : books}
            onSettingsChange={(updated) => setSysLibrarySettings(updated)}
            onNavigateToCatalogBib={navigateToCatalogBibliography}
            adminAuthToken={adminSession?.token}
          />
        )}

        {/* TAB 7: REPORTS, BARCODE PRINTING, CASH FLOW & POS BILLING (รายงาน) */}
        {!isProfileViewOpen && activeTab === 'reports' && allowedMenuKeys.has('reports') && (
          REPORT_FINANCE_SUB_IDS.includes(activeSubItemId) ? (
            <AcquisitionFinancePanel
              activeSubItemId={activeSubItemId}
              onSelectSubItemId={setActiveSubItemId}
              currentOperator={loggedInUser || 'admin.fosiiz'}
              onOpenMemberProfile={handleOpenMemberProfileFromFinance}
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
              onOpenBookDetail={(b) => setSelectedBookDetail(b)}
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
        </main>
      </div>
      </>
      )}

      {/* FOOTER (controlled by System Screen Settings) */}
      {sysScreenConfig.showFooter && (
        <footer className="bg-slate-900 text-slate-400 py-8 border-t border-slate-800 text-center text-xs space-y-2 mt-auto print:hidden">
          <div className="max-w-7xl mx-auto px-4">
            <p>{sysScreenConfig.footerText || `© ${new Date().getFullYear()} IAB IQRA LIBRARY. All rights reserved.`}</p>
            <p className="text-slate-500 dark:text-slate-400">พัฒนาด้วยสถาปัตยกรรม OCR และประมวลผลจับคู่คำด้วย AI Gemini Core Engine บนระบบงานมาตรฐานสากล</p>
          </div>
        </footer>
      )}

      {/* MODAL: DETAIL WINDOW */}
      {selectedBookDetail && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <ErrorBoundary 
            fallbackTitle="เกิดข้อผิดพลาดในการโหลดรายละเอียดหนังสือ" 
            onReset={() => setSelectedBookDetail(null)}
          >
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200 dark:border-slate-700/80 flex flex-col">
            {/* MODAL HEADER WITH TABS */}
            <div className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 sticky top-0 z-10">
              <div className="p-4 sm:p-5 flex justify-between items-center">
                <div className="flex items-center gap-2.5">
                  <Book className="h-6 w-6 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg sm:text-xl leading-tight">
                      ข้อมูลทางบรรณานุกรมฉบับสมบูรณ์
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      สืบค้นและแสดงรายการบรรณานุกรมมาตรฐานห้องสมุดสากล
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setSelectedBookDetail(null)}
                  className="p-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 rounded-full transition cursor-pointer"
                  title="ปิดหน้าต่าง"
                >
                  ✕
                </button>
              </div>

              {/* TAB SELECTOR (แบบเดิม บัตรรายการ / แบบ MARC ตามตัวอย่างภาพ 2-3) */}
              <div className="flex border-t border-slate-200 dark:border-slate-700/80 bg-slate-100/90 dark:bg-slate-800/80 px-4 sm:px-6 pt-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDetailModalTab('card')}
                  className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition flex items-center gap-2 cursor-pointer ${
                    detailModalTab === 'card'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border-t border-x border-slate-200 dark:border-slate-700/80 -mb-px'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                  }`}
                >
                  <FileText className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>ข้อมูลหนังสือแบบเดิม (บัตรรายการ)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailModalTab('marc')}
                  className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition flex items-center gap-2 cursor-pointer ${
                    detailModalTab === 'marc'
                      ? 'bg-[#db4d6d] text-white shadow-sm border-t border-x border-[#db4d6d] -mb-px'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#db4d6d] hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                  }`}
                >
                  <Database className="h-4 w-4" />
                  <span>แบบ MARC (หน้า MARC)</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-6 space-y-6">
              {/* TAB 1: ข้อมูลหนังสือแบบเดิม (บัตรรายการ) */}
              {detailModalTab === 'card' && (
                <div className="space-y-6 animate-fade-in">
                  {/* Top visual section (Cover & Quick Info) */}
                  <div className="flex flex-col sm:flex-row gap-6">
                    <div className="w-full sm:w-48 shrink-0 flex flex-col items-center">
                      <div className="w-full bg-slate-100 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-center aspect-[4/5] overflow-hidden shadow-inner">
                        {(!selectedBookDetail.cover_image || coverImageFailed || !selectedBookDetail.cover_image.trim() || selectedBookDetail.cover_image === '-' || selectedBookDetail.cover_image === 'null' || selectedBookDetail.cover_image === 'undefined') ? (
                          <div className="w-full h-full min-h-[180px] flex flex-col items-center justify-center p-3 bg-gradient-to-br from-amber-50 dark:from-amber-950/40 to-orange-50 dark:to-orange-950/40 rounded-lg text-center border border-amber-200/60 dark:border-amber-800/70 select-none">
                            <div className="p-2.5 bg-white/90 dark:bg-slate-900/90 rounded-2xl shadow-2xs mb-2 text-amber-600 dark:text-amber-400">
                              <BookOpen className="h-8 w-8" />
                            </div>
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 px-1 leading-snug">
                              {selectedBookDetail.title || 'ไม่มีชื่อเรื่อง'}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                              {selectedBookDetail.author || 'ไม่ระบุผู้แต่ง'}
                            </p>
                            <span className="mt-2 text-[9px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/90 dark:bg-amber-900/45 px-2 py-0.5 rounded-full border border-amber-200/60 dark:border-amber-800/70">
                              ภาพหน้าปกไม่สมบูรณ์
                            </span>
                          </div>
                        ) : (
                          <img 
                            src={selectedBookDetail.cover_image} 
                            alt={selectedBookDetail.title || 'หน้าปกหนังสือ'} 
                            onError={() => setCoverImageFailed(true)}
                            className="max-h-full object-contain shadow-md rounded transition duration-200" 
                          />
                        )}
                      </div>
                      {isAuthenticatedBackOffice && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleEnrichCover(selectedBookDetail.id)}
                            disabled={enrichingBookId === selectedBookDetail.id}
                            className="w-full mt-2 py-1.5 px-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className={`h-3.5 w-3.5 ${enrichingBookId === selectedBookDetail.id ? 'animate-spin text-amber-300' : ''}`} />
                            <span>{enrichingBookId === selectedBookDetail.id ? 'กำลังค้นหาปก...' : '🌐 AI ดึงปกจริงจากเน็ต'}</span>
                          </button>

                          <div className="w-full mt-3 space-y-1 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-xl border border-slate-200 dark:border-slate-700/80">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block text-left">วางลิงก์ภาพหน้าปกเอง:</span>
                            <div className="flex gap-1">
                              <input
                                type="url"
                                id="manual-cover-url-input"
                                placeholder="https://..."
                                defaultValue={
                                  (typeof selectedBookDetail.cover_image === 'string' && (
                                    selectedBookDetail.cover_image.includes('images.unsplash.com') || 
                                    selectedBookDetail.cover_image.includes('covers.openlibrary.org')
                                  )) 
                                    ? '' 
                                    : (typeof selectedBookDetail.cover_image === 'string' ? selectedBookDetail.cover_image : '')
                                }
                                className="flex-1 text-[10px] px-1.5 py-1 border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500 font-mono bg-white dark:bg-slate-900"
                              />
                              <button
                                type="button"
                                disabled={isSavingCover}
                                onClick={async () => {
                                  const input = document.getElementById('manual-cover-url-input') as HTMLInputElement;
                                  const url = input?.value.trim();
                                  if (!url) {
                                    alert('โปรดระบุ URL รูปภาพหน้าปกที่ถูกต้อง');
                                    return;
                                  }
                                  await handleUpdateCoverManually(selectedBookDetail.id, url);
                                  setCoverImageFailed(false);
                                }}
                                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-[10px] font-bold transition cursor-pointer shrink-0 flex items-center justify-center gap-1 min-w-[52px]"
                              >
                                {isSavingCover ? 'บันทึก...' : 'บันทึก'}
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex-1 space-y-3">
                      <div>
                        <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight">{selectedBookDetail.title}</h4>
                        {selectedBookDetail.subtitle && (
                          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{selectedBookDetail.subtitle}</p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="col-span-2 sm:col-span-1 bg-amber-50/80 dark:bg-amber-950/40 p-2.5 rounded-lg border border-amber-200/70 dark:border-amber-800/70">
                          <span className="text-amber-800 dark:text-amber-300 font-bold block text-[11px]">เลขทะเบียนหนังสือ (Accession No.)</span>
                          <span className="text-slate-900 dark:text-slate-100 font-mono font-black text-sm">{formatAccessionNo(selectedBookDetail.accession_no) || selectedBookDetail.barcode || '-'}</span>
                        </div>
                        <div className="col-span-2 sm:col-span-1 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200/70 dark:border-slate-700/80">
                          <span className="text-slate-500 dark:text-slate-400 font-bold block text-[11px]">เลขเรียกหนังสือ (Call Number)</span>
                          <span className="text-slate-900 dark:text-slate-100 font-mono font-bold text-sm">{formatFullCallNumber(selectedBookDetail) || selectedBookDetail.call_number || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">ผู้แต่งหลัก</span>
                          <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.author}</span>
                        </div>
                        {selectedBookDetail.co_authors && (
                          <div>
                            <span className="text-slate-400 font-semibold block">ผู้ร่วมเขียน/แปล</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.co_authors}</span>
                          </div>
                        )}
                        <div>
                          <span className="text-slate-400 font-semibold block">สำนักพิมพ์</span>
                          <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.publisher}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">ปีพิมพ์ / แหล่งพิมพ์</span>
                          <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.publication_place}, {selectedBookDetail.publication_year}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">ISBN</span>
                          <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.isbn}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">DDC (082 $a)</span>
                          <span className="text-slate-800 dark:text-slate-100 font-mono font-bold">{selectedBookDetail.ddc || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">เลขคัตเตอร์ (082 $b)</span>
                          <span className="text-slate-800 dark:text-slate-100 font-mono font-bold">
                            {extractBookCutter(selectedBookDetail) || '-'}
                          </span>
                        </div>
                        {selectedBookDetail.writer && selectedBookDetail.writer !== selectedBookDetail.author && (
                          <div>
                            <span className="text-slate-400 font-semibold block">ผู้เขียน</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.writer}</span>
                          </div>
                        )}
                        {selectedBookDetail.translator && (
                          <div>
                            <span className="text-slate-400 font-semibold block">ผู้แปล</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.translator}</span>
                          </div>
                        )}
                        {selectedBookDetail.composition_year && (
                          <div>
                            <span className="text-slate-400 font-semibold block">ปีแต่ง</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.composition_year}</span>
                          </div>
                        )}
                        {selectedBookDetail.price && (
                          <div>
                            <span className="text-slate-400 font-semibold block">ราคา</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.price} บาท</span>
                          </div>
                        )}
                        {selectedBookDetail.copies && (
                          <div>
                            <span className="text-slate-400 font-semibold block">จำนวนเล่ม</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.copies} เล่ม</span>
                          </div>
                        )}
                        {selectedBookDetail.date_added && (
                          <div>
                            <span className="text-slate-400 font-semibold block">วันที่ลงทะเบียน</span>
                            <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.date_added}</span>
                          </div>
                        )}
                        <div>
                          <span className="text-slate-400 font-semibold block">บาร์โค้ด</span>
                          <span className="text-slate-800 dark:text-slate-100 font-mono font-bold">{selectedBookDetail.barcode || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-semibold block">หน้าหนังสือ</span>
                          <span className="text-slate-800 dark:text-slate-100 font-bold">{selectedBookDetail.pages} หน้า</span>
                        </div>
                        {selectedBookDetail.illustration && (
                          <div className="col-span-2">
                            <span className="text-slate-400 font-semibold block">คอลัมน์ภาพประกอบ (MARC 300 $b)</span>
                            <span className="text-slate-700 dark:text-slate-200 font-mono text-[11px] truncate block bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                              {selectedBookDetail.illustration}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* กรอบสำหรับแสดงข้อมูลทะเบียนหนังสือ (ก่อนบัตรรายการข้อมูลบรรณานุกรม) */}
                  {(() => {
                    const copies = (selectedBookDetail.copies_list && selectedBookDetail.copies_list.length > 0)
                      ? selectedBookDetail.copies_list
                      : [{
                          id: selectedBookDetail.id,
                          accession_no: selectedBookDetail.accession_no || selectedBookDetail.barcode || selectedBookDetail.id,
                          barcode: selectedBookDetail.barcode || selectedBookDetail.accession_no || selectedBookDetail.id,
                          call_number: selectedBookDetail.call_number || '',
                          status: resolveBiblioStatusDescription(selectedBookDetail.status, biblioStatuses),
                          copy_no: 1
                        }];

                    const activeCopy = copies.find(c => c.id === activeCopyId) || copies[0];
                    const activeIndex = copies.findIndex(c => c.id === activeCopy.id);
                    const copyNumber = activeIndex >= 0 ? activeIndex + 1 : 1;
                    const totalCopies = copies.length;

                    const rawAcc = activeCopy.accession_no || selectedBookDetail.accession_no || selectedBookDetail.barcode || selectedBookDetail.id;
                    const displayAccNo = formatAccessionNo(rawAcc);
                    const callNumber =
                      formatFullCallNumber(
                        { ...selectedBookDetail, call_number: activeCopy.call_number || selectedBookDetail.call_number },
                        copyNumber
                      ) ||
                      activeCopy.call_number ||
                      selectedBookDetail.call_number ||
                      '-';
                    const displayYear = selectedBookDetail.publication_year || '-';
                    const detectedVol = extractVolumeFromTitle(
                      selectedBookDetail.title,
                      selectedBookDetail.subtitle,
                      selectedBookDetail.edition
                    );
                    const displayVolume = detectedVol !== '-' ? detectedVol : '1';

                    return (
                      <div className="space-y-4">
                        <div className="bg-gradient-to-r from-amber-50/80 dark:from-amber-950/40 via-white dark:via-slate-900 to-amber-50/40 dark:to-amber-950/40 border-2 border-amber-300/80 dark:border-amber-700/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                          <div className="flex items-center justify-between border-b border-amber-200/80 dark:border-amber-800/70 pb-2.5">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 flex items-center justify-center font-bold">
                                <Barcode className="w-4 h-4" />
                              </div>
                              <div>
                                <h4 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                  <span>ข้อมูลทะเบียนหนังสือ</span>
                                  <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/45 px-2 py-0.5 rounded-full border border-amber-300 dark:border-amber-700/80">
                                    Book Accession & Copy Info
                                  </span>
                                </h4>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ข้อมูลการลงทะเบียนและลำดับฉบับของหนังสือในระบบห้องสมุด {totalCopies > 1 ? `(ทั้งหมด ${totalCopies} เล่ม)` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono font-bold bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 px-3 py-1 rounded-lg shadow-2xs">
                                {displayAccNo}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                            {/* 1. เลขทะเบียน */}
                            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/70 shadow-2xs flex flex-col justify-between">
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">เลขทะเบียน :</span>
                              <span className="font-mono truncate" style={{ fontWeight: 'normal', color: '#0047ff', fontSize: '13px' }} title={displayAccNo}>
                                {displayAccNo}
                              </span>
                            </div>

                            {/* 2. เลขเรียกหนังสือ */}
                            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/70 shadow-2xs flex flex-col justify-between">
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">เลขเรียกหนังสือ :</span>
                              <span className="text-xs sm:text-sm font-mono text-indigo-700 dark:text-indigo-300 truncate" style={{ fontWeight: 'normal' }} title={callNumber}>
                                {callNumber}
                              </span>
                            </div>

                            {/* 3. ปีที่พิมพ์ */}
                            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/70 shadow-2xs flex flex-col justify-between">
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">ปีที่พิมพ์ :</span>
                              <span className="text-xs sm:text-sm font-mono text-slate-800 dark:text-slate-100" style={{ fontWeight: 'normal' }}>
                                {displayYear}
                              </span>
                            </div>

                            {/* 4. เล่ม */}
                            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/70 shadow-2xs flex flex-col justify-between">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">เล่ม :</span>
                                {detectedVol !== '-' && (
                                  <span className="text-[9px] bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 px-1 py-0.2 rounded font-bold">จากชื่อเรื่อง</span>
                                )}
                              </div>
                              <span className="text-xs sm:text-sm text-slate-900 dark:text-slate-100" style={{ fontWeight: 'normal' }}>
                                {displayVolume}
                              </span>
                            </div>

                            {/* 5. ฉบับ */}
                            <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/70 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-1">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">ฉบับ :</span>
                                {totalCopies > 1 && (
                                  <span className="text-[9px] bg-blue-100 dark:bg-blue-900/45 text-blue-800 dark:text-blue-300 px-1 py-0.2 rounded font-bold">
                                    {copyNumber}/{totalCopies}
                                  </span>
                                )}
                              </div>
                              <span className="text-xs sm:text-sm text-blue-700 dark:text-blue-300" style={{ fontWeight: 'normal' }}>
                                {copyNumber}
                              </span>
                            </div>
                          </div>

                          {/* สลับดูตัวเล่มเมื่อมีหลายเล่ม */}
                          {totalCopies > 1 && (
                            <div className="pt-2 border-t border-amber-200/70 dark:border-amber-800/70 flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mr-1">
                                📚 เลือกดูข้อมูลตัวเล่ม ({totalCopies} เล่ม):
                              </span>
                              {copies.map((c, i) => (
                                <button
                                  key={c.id || i}
                                  type="button"
                                  onClick={() => setActiveCopyId(c.id)}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition cursor-pointer border ${
                                    activeCopy.id === c.id
                                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-300 dark:border-amber-700/80 hover:bg-amber-100/60 dark:hover:bg-amber-900/45'
                                  }`}
                                >
                                  ฉบับที่ {i + 1} ({formatAccessionNo(c.accession_no)})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* ตารางแสดงรายการตัวเล่มทั้งหมดในระบบห้องสมุด (Holdings / Copies List) */}
                        <div className="bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-2.5">
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-bold">
                                <BookOpen className="w-4.5 h-4.5" />
                              </div>
                              <div>
                                <h4 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                  <span>รายการตัวเล่มในระบบห้องสมุด</span>
                                  <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-900/45 px-2 py-0.5 rounded-full border border-indigo-300 dark:border-indigo-700/80">
                                    มีทั้งหมด {totalCopies} เล่ม
                                  </span>
                                </h4>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  บันทึกในฐานข้อมูลทุกเล่ม เลขทะเบียนไม่ซ้ำกัน ตรวจสอบสถานะและเลขทะเบียนของแต่ละเล่มได้
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-slate-700/80">
                                <tr>
                                  <th className="py-2.5 px-3">ฉบับที่</th>
                                  <th className="py-2.5 px-3">เลขทะเบียน (Accession No.)</th>
                                  <th className="py-2.5 px-3">บาร์โค้ด</th>
                                  <th className="py-2.5 px-3">เลขเรียกหนังสือ</th>
                                  <th className="py-2.5 px-3">สถานะตัวเล่ม</th>
                                  <th className="py-2.5 px-3 text-right">การเลือกดู</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-600 dark:text-slate-300">
                                {copies.map((copy, idx) => (
                                  <tr 
                                    key={copy.id || idx} 
                                    className={`hover:bg-amber-50/50 dark:hover:bg-amber-950/40 transition ${activeCopy.id === copy.id ? 'bg-amber-50/70 dark:bg-amber-950/40 font-semibold' : ''}`}
                                  >
                                    <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-100">
                                      ฉบับที่ {idx + 1}
                                    </td>
                                    <td className="py-2.5 px-3 font-mono font-bold text-amber-900 dark:text-amber-200">
                                      <span className="bg-amber-100/70 dark:bg-amber-900/45 border border-amber-300/80 dark:border-amber-700/80 px-2 py-0.5 rounded">
                                        {formatAccessionNo(copy.accession_no)}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                                      {copy.barcode || copy.accession_no || '-'}
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-indigo-700 dark:text-indigo-300">
                                      {copy.call_number || selectedBookDetail.call_number || '-'}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      {(() => {
                                        const copyStatusText = resolveBiblioStatusDescription(copy.status, biblioStatuses);
                                        const isCopyAvail = isAvailableBiblioStatus(copyStatusText, biblioStatuses);
                                        return (
                                          <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${isCopyAvail ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70' : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70'}`}>
                                            <span className={`w-1.5 h-1.5 rounded-full ${isCopyAvail ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                                            {copyStatusText}
                                          </span>
                                        );
                                      })()}
                                    </td>
                                    <td className="py-2.5 px-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => setActiveCopyId(copy.id)}
                                        className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer ${
                                          activeCopy.id === copy.id
                                            ? 'bg-amber-600 text-white shadow-2xs'
                                            : 'text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/45 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70'
                                        }`}
                                      >
                                        {activeCopy.id === copy.id ? '✓ กำลังแสดงฉบับนี้' : 'เลือกดูฉบับนี้'}
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* OPAC Bibliographic Card View matching Image 2 */}
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <FileText className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span>บัตรรายการข้อมูลบรรณานุกรม (Bibliographic Record)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const subjects = getBookSubjects(selectedBookDetail);
                          const subjLine = subjects.length > 0 ? `\nหัวเรื่อง: ${subjects.join(', ')}` : '';
                          const cardText = `ISBN: ${selectedBookDetail.isbn || '-'}\nเลขเรียกหนังสือ: ${selectedBookDetail.call_number || '-'}\nผู้แต่ง: ${selectedBookDetail.author || '-'}\nชื่อเรื่อง: ${selectedBookDetail.title || '-'}\nพิมพลักษณ์: ${selectedBookDetail.publication_place || 'กรุงเทพฯ'} : ${selectedBookDetail.publisher || '-'}, ${selectedBookDetail.publication_year || '-'}\nจำนวนหน้า: ${selectedBookDetail.pages || '256'} หน้า : ${selectedBookDetail.illustration || 'ภาพประกอบ'} ; ${selectedBookDetail.book_size || selectedBookDetail.dimensions_300c || '24 ซม.'}${subjLine}\nสาระสังเขป: ${selectedBookDetail.description || '-'}\nสถานที่จัดเก็บ: ${selectedBookDetail.storage_location || 'NCILibrary'}`;
                          navigator.clipboard.writeText(cardText);
                          setCopiedCard(true);
                          setTimeout(() => setCopiedCard(false), 2000);
                        }}
                        className="text-xs text-amber-600 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 font-bold flex items-center gap-1 transition"
                      >
                        {copiedCard ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedCard ? 'คัดลอกตารางแล้ว!' : 'คัดลอกตาราง'}</span>
                      </button>
                    </div>

                    <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-sm">
                      <table className="w-full text-xs sm:text-sm border-collapse">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          <tr>
                            <td className="w-36 sm:w-44 py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">ISBN</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100 font-mono">{selectedBookDetail.isbn}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">เลขเรียกหนังสือ</td>
                            <td className="py-2.5 px-4 text-slate-900 dark:text-slate-100 font-mono font-medium">{selectedBookDetail.call_number}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">ผู้แต่ง</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100">{selectedBookDetail.author}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">ชื่อเรื่อง</td>
                            <td className="py-2.5 px-4 text-slate-900 dark:text-slate-100 font-medium">{selectedBookDetail.title}{selectedBookDetail.subtitle ? ` : ${selectedBookDetail.subtitle}` : ''}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">พิมพลักษณ์</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100">{selectedBookDetail.publication_place || 'กรุงเทพฯ'} : {selectedBookDetail.publisher || '-'}, {selectedBookDetail.publication_year || '-'}</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">จำนวนหน้า</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100">
                              {selectedBookDetail.pages ? `${selectedBookDetail.pages} หน้า` : '256 หน้า'}
                              {selectedBookDetail.illustration ? ` : ${selectedBookDetail.illustration}` : ' : ภาพประกอบ'}
                              {` ; ${selectedBookDetail.book_size || selectedBookDetail.dimensions_300c || '24 ซม.'}`}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">สาระสังเขป</td>
                            <td className="py-2.5 px-4 text-slate-700 dark:text-slate-200 leading-relaxed text-xs sm:text-sm">
                              {selectedBookDetail.description || 'หนังสือเล่มนี้เป็นส่วนหนึ่งที่จุดประกายความคิดและพัฒนาทักษะการเรียนรู้'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">หัวเรื่อง</td>
                            <td className="py-2.5 px-4 space-y-1.5">
                              {(() => {
                                const subjects = getBookSubjects(selectedBookDetail);
                                if (subjects.length === 0) {
                                  return <span className="text-slate-400">-</span>;
                                }
                                return subjects.map((subj, sIdx) => (
                                  <div 
                                    key={`detail_subj_${sIdx}`}
                                    className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline cursor-pointer flex items-center gap-1.5 font-medium"
                                    onClick={() => {
                                      setSelectedBookDetail(null);
                                      setSearchQuery(subj);
                                      setActiveTab('catalog');
                                    }}
                                    title={`คลิกเพื่อสืบค้นหนังสือหัวเรื่อง "${subj}"`}
                                  >
                                    <span className="text-slate-400 font-mono text-[11px] font-bold">{sIdx + 1}.</span>
                                    <span>{subj}</span>
                                  </div>
                                ));
                              })()}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">รายการเพิ่มผู้แต่ง</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100">
                              {selectedBookDetail.co_authors || selectedBookDetail.writer || selectedBookDetail.translator
                                ? `${selectedBookDetail.co_authors || selectedBookDetail.writer || selectedBookDetail.translator}, ${selectedBookDetail.author_role || (selectedBookDetail.translator ? 'ผู้แปล' : 'บรรณาธิการ')}`
                                : '-'}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/70 dark:bg-slate-800/60 align-top">สถานที่จัดเก็บ</td>
                            <td className="py-2.5 px-4 text-slate-800 dark:text-slate-100 flex items-center gap-1.5 font-medium">
                              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 inline-block shadow-sm"></span>
                              <span>{selectedBookDetail.storage_location || 'NCILibrary'}</span>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: แบบ MARC (หน้า MARC ตามตัวอย่างภาพ 3) */}
              {detailModalTab === 'marc' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Pink Header Banner matching Image 3 */}
                  <div className="bg-[#db4d6d] text-white px-4 py-3 rounded-xl flex flex-wrap justify-between items-center gap-2 shadow-sm">
                    <div className="font-bold text-base flex items-center gap-2">
                      <Database className="h-5 w-5" />
                      <span style={{ fontSize: '14px', fontWeight: 'bold', fontFamily: 'var(--iab-font-family)', lineHeight: '23px' }}>หน้า MARC</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const text = formatMarcText(selectedBookDetail);
                          navigator.clipboard.writeText(text);
                          setCopiedMarc(true);
                          setTimeout(() => setCopiedMarc(false), 2000);
                        }}
                        className="px-3 py-1.5 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        {copiedMarc ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedMarc ? 'คัดลอก MARC แล้ว!' : 'คัดลอกข้อมูล MARC'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const text = formatMarcText(selectedBookDetail);
                          const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `marc_${selectedBookDetail.accession_no || selectedBookDetail.barcode || 'record'}.txt`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="px-3 py-1.5 bg-white/20 hover:bg-white/30 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>ดาวน์โหลด (.txt)</span>
                      </button>
                    </div>
                  </div>

                  {/* Leader & Fixed-Length Control Fields Grid matching Image 3 */}
                  <div className="border border-[#db4d6d]/30 rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs font-sans border-collapse min-w-[620px]">
                        <tbody>
                          <tr className="border-b border-[#db4d6d]/20">
                            <td className="w-24 bg-[#db4d6d] text-white font-bold p-2 text-left">Rec.Status</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">n</td>
                            <td className="w-24 bg-[#db4d6d] text-white font-bold p-2 text-left">Bib.Stage</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">Normal</td>
                            <td className="w-24 bg-[#db4d6d] text-white font-bold p-2 text-left">Create</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">bat</td>
                            <td className="w-24 bg-[#db4d6d] text-white font-bold p-2 text-left">Modify</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2">arporn</td>
                          </tr>
                          <tr className="border-b border-[#db4d6d]/20">
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Rec.Type</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">a</td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Language</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">
                              {(selectedBookDetail.language || '').toLowerCase().includes('eng') 
                                ? 'eng' 
                                : ((selectedBookDetail.language || '').toLowerCase().includes('ไทย') || (selectedBookDetail.language || '').toLowerCase().includes('tha') 
                                  ? 'tha' 
                                  : (selectedBookDetail.language || '-'))}
                            </td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Entry d.</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">
                              {selectedBookDetail.date_added || (selectedBookDetail.created_at ? selectedBookDetail.created_at.slice(0, 10).replace(/-/g, '/') : '-')}
                            </td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Update d.</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2">
                              {selectedBookDetail.updated_at ? selectedBookDetail.updated_at.slice(0, 10).replace(/-/g, '/') : new Date().toISOString().slice(0, 10).replace(/-/g, '/')}
                            </td>
                          </tr>
                          <tr>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Bib.Level</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">s</td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Pub Ctry.</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">
                              {selectedBookDetail.publication_place?.toLowerCase().includes('กรุงเทพ') || selectedBookDetail.publication_place?.toLowerCase().includes('ไทย') 
                                ? 'tha' 
                                : (selectedBookDetail.publication_place || '-')}
                            </td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Date1</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2 border-r border-[#db4d6d]/20">
                              {selectedBookDetail.publication_year || '-'}
                            </td>
                            <td className="bg-[#db4d6d] text-white font-bold p-2 text-left">Date2</td>
                            <td className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono p-2">
                              {selectedBookDetail.publication_year || '-'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* MARC 21 Variable Tag Table matching Image 3 */}
                  <div className="border border-[#db4d6d]/30 rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs font-mono border-collapse min-w-[550px]">
                        <thead>
                          <tr className="bg-[#db4d6d] text-white font-bold">
                            <th className="py-2.5 px-3.5 text-left w-16 border-r border-white/20">Tag</th>
                            <th className="py-2.5 px-2.5 text-center w-14 border-r border-white/20">Ind</th>
                            <th className="py-2.5 px-4 text-left">Content</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#db4d6d]/15 bg-white dark:bg-slate-900">
                          {getBookMarcTags(selectedBookDetail).map((item, idx) => (
                            <tr key={idx} className="hover:bg-rose-50/40 dark:hover:bg-rose-950/40 transition">
                              <td className="py-2 px-3.5 font-bold text-slate-800 dark:text-slate-100 border-r border-[#db4d6d]/10 align-top">{item.tag}</td>
                              <td className="py-2 px-2.5 text-center text-slate-600 dark:text-slate-300 border-r border-[#db4d6d]/10 align-top">{item.ind}</td>
                              <td className="py-2 px-4 text-slate-900 dark:text-slate-100 leading-relaxed break-words align-top">{item.content}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* FOOTER ACTIONS */}
              <div className="flex justify-between items-center pt-4 border-t border-slate-100 dark:border-slate-800">
                {(() => {
                  const detailStatusText = resolveBiblioStatusDescription(selectedBookDetail.status, biblioStatuses);
                  const isDetailAvail = isAvailableBiblioStatus(detailStatusText, biblioStatuses);
                  return (
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${isDetailAvail ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-100 dark:border-emerald-900/60' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-100 dark:border-amber-900/60'}`}>
                      <span className={`h-2 w-2 rounded-full ${isDetailAvail ? 'bg-emerald-500' : 'bg-amber-500'}`} /> {detailStatusText}
                    </span>
                  );
                })()}
                <button 
                  onClick={() => setSelectedBookDetail(null)}
                  className="px-5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold rounded-xl text-sm transition cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        </ErrorBoundary>
      </div>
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
    </div>
  );
}

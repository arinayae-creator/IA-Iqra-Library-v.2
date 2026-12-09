import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  MapPin,
  Monitor,
  Newspaper,
  Paperclip,
  Pin,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  User,
  UserCheck,
  Users,
  Wifi,
  X
} from 'lucide-react';
import {
  ArticleNewsItem,
  DEFAULT_ARTICLES_NEWS,
  DEFAULT_OPAC_SETTINGS,
  loadPortalConfigFromDb,
  OpacSettingsConfig,
  savePortalConfigToDb
} from '../types/systemAdminPortal';
import {
  BiblioStatusItem,
} from '../utils/systemAdminSqlGenerator';
import {
  THAILAND_TIMEZONE,
  formatThailandClock,
  useThailandClock
} from '../utils/thailandTime';
import { OpacHomeShowcase } from './OpacHomeShowcase';
import { OpacSearchPortalView } from './OpacSearchPortalView';
import {
  AdvancedSearchCondition,
} from './OpacSearchModals';
import {
  DEFAULT_RESOURCE_TYPES,
  EBOOK_RESOURCE_TYPE_NAME,
  ensureEbookResourceTypeList,
  isEbookResourceTypeLabel,
} from './SystemAdminPanel';
import { groupOpacBooksByTitleAndIsbn } from '../utils/opacCatalogGrouping';
import {
  OPAC_MY_LIST_EVENT,
  readOpacMyList,
} from '../utils/opacMyList';

export interface AttendanceLogEntry {
  id: string;
  mbrid: number;
  barcode: string;
  memberName: string;
  degree: string;
  memberClass: string;
  imageUrl?: string;
  purpose: string;
  checkedInAt: string;
}

export interface ComputerUsageLogEntry {
  id: string;
  stationId: string;
  mbrid: number;
  barcode: string;
  memberName: string;
  degree: string;
  purpose: string;
  startedAt: string;
  endedAt: string | null;
  status: 'active' | 'completed';
}

interface HomePortalViewProps {
  activeSubItemId: string;
  onSelectSubItemId: (subId: string) => void;
  books: any[];
  categories: { id: string; name: string }[];
  biblioStatuses?: BiblioStatusItem[];
  librarySettings: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    headerLogoUrl?: string;
    openTimeWeekday?: string;
    openTimeWeekend?: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  bannerLogoUrl?: string;
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  onOpenBookDetail: (book: any) => void;
  publicOpacMode?: boolean;
  resourceTypes?: any[];
  ebookPublicIndex?: Record<
    string,
    {
      has_ebook?: boolean;
      loan_days?: number;
      active_borrowers_count?: number;
      max_concurrent_borrowers?: number;
      file_name?: string;
      mime_type?: string;
      file_size?: number;
    }
  >;
  memberEbookLoans?: Array<{
    id: string;
    book_id: string;
    due_date: string;
    borrowed_at: string;
    returned_at?: string | null;
    status: string;
    read_count: number;
    renewal_count?: number;
  }>;
  ebookActionLoadingBookId?: string | null;
  onBorrowEbook?: (ebookBookId: string, bookTitle: string) => Promise<boolean> | Promise<void> | void;
  onOpenEbookReader?: (item: {
    bookId: string;
    title: string;
    author?: string;
    dueDate?: string;
  }) => void;
  externalOpacSearch?: {
    query: string;
    scope?: 'all' | 'title' | 'author' | 'subject';
    nonce: number;
  } | null;
  opacMemberSession?: {
    token: string;
    member: {
      mbrid: number;
      fullName: string;
      barcode_nmbr?: string;
    };
  } | null;
  onRequireMemberLogin?: () => void;
  onReserveSuccess?: () => void;
}

const ATTENDANCE_LOCAL_KEY = 'iab_library_attendance_logs';
const COMPUTER_LOCAL_KEY = 'iab_computer_usage_logs';
const KEYWORD_LOG_KEY = 'iab_opac_search_keywords';
const BIB_VIEWS_KEY = 'iab_bib_view_counts';

const PC_STATIONS = Array.from({ length: 12 }, (_, idx) => `PC-${String(idx + 1).padStart(2, '0')}`);

const PURPOSE_OPTIONS = [
  'สืบค้นข้อมูล / ทำรายงาน',
  'สืบค้นรายการหนังสือ (OPAC)',
  'พิมพ์งานเอกสาร / นำเสนองาน',
  'เรียนออนไลน์ / แบบฝึกหัด',
  'อ่าน E-Book / สื่อดิจิทัล'
];

export const HomePortalView: React.FC<HomePortalViewProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  books,
  categories,
  biblioStatuses,
  librarySettings,
  bannerLogoUrl,
  resolvedAccent,
  uiLang,
  onOpenBookDetail,
  publicOpacMode = false,
  resourceTypes,
  ebookPublicIndex = {},
  memberEbookLoans = [],
  ebookActionLoadingBookId = null,
  onBorrowEbook,
  onOpenEbookReader,
  externalOpacSearch = null,
  opacMemberSession = null,
  onRequireMemberLogin,
  onReserveSuccess
}) => {
  const effectiveSubItemId =
    publicOpacMode && activeSubItemId !== 'home_overview' ? 'home_opac' : activeSubItemId;
  const isEn = uiLang === 'en';
  const { now } = useThailandClock();

  // Articles & News + OPAC Settings state
  const [articles, setArticles] = useState<ArticleNewsItem[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_articles_news');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_ARTICLES_NEWS;
  });

  const [opacConfig, setOpacConfig] = useState<OpacSettingsConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_opac_settings');
      if (saved) return { ...DEFAULT_OPAC_SETTINGS, ...JSON.parse(saved) };
    } catch {}
    return DEFAULT_OPAC_SETTINGS;
  });

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<ArticleNewsItem[]>(
      'articles_news',
      'iab_sys_articles_news',
      DEFAULT_ARTICLES_NEWS
    ).then(data => {
      if (active && Array.isArray(data) && data.length > 0) setArticles(data);
    });
    loadPortalConfigFromDb<OpacSettingsConfig>(
      'opac_settings',
      'iab_sys_opac_settings',
      DEFAULT_OPAC_SETTINGS
    ).then(data => {
      if (active && data) setOpacConfig({ ...DEFAULT_OPAC_SETTINGS, ...data });
    });

    const onArtUpdate = (e: Event) => {
      const custom = e as CustomEvent<ArticleNewsItem[]>;
      if (Array.isArray(custom.detail)) setArticles(custom.detail);
    };
    const onOpacUpdate = (e: Event) => {
      const custom = e as CustomEvent<OpacSettingsConfig>;
      if (custom.detail) setOpacConfig({ ...DEFAULT_OPAC_SETTINGS, ...custom.detail });
    };
    window.addEventListener('iab_articles_news_updated', onArtUpdate);
    window.addEventListener('iab_opac_settings_updated', onOpacUpdate);
    return () => {
      active = false;
      window.removeEventListener('iab_articles_news_updated', onArtUpdate);
      window.removeEventListener('iab_opac_settings_updated', onOpacUpdate);
    };
  }, []);

  // Recommended IDs sync
  const [recommendedIds, setRecommendedIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('iab_recommended_book_ids') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncRec = () => {
      try {
        const saved = JSON.parse(localStorage.getItem('iab_recommended_book_ids') || '[]');
        if (Array.isArray(saved)) setRecommendedIds(saved);
      } catch {}
    };
    window.addEventListener('iab_recommended_updated', syncRec);
    return () => window.removeEventListener('iab_recommended_updated', syncRec);
  }, []);

  // Members cache (for autocomplete/quick validation in Attendance & Computer Sign-In — back-office only)
  const [membersList, setMembersList] = useState<any[]>([]);
  useEffect(() => {
    if (publicOpacMode) return;
    let active = true;
    fetch('/api/members')
      .then(r => r.json())
      .then(data => {
        if (active && data?.success && Array.isArray(data.members)) {
          setMembersList(data.members);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [publicOpacMode]);

  // -------------------------------------------------------------------------
  // Attendance Logs State
  // -------------------------------------------------------------------------
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem(ATTENDANCE_LOCAL_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [attendanceBarcode, setAttendanceBarcode] = useState('');
  const [isRecordingAttendance, setIsRecordingAttendance] = useState(false);
  const [attendanceNotice, setAttendanceNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastScannedAttendance, setLastScannedAttendance] = useState<AttendanceLogEntry | null>(null);
  const attendanceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (publicOpacMode) return;
    let active = true;
    fetch('/api/attendance')
      .then(r => r.json())
      .then(data => {
        if (active && data?.success && Array.isArray(data.logs)) {
          setAttendanceLogs(data.logs);
          try {
            localStorage.setItem(ATTENDANCE_LOCAL_KEY, JSON.stringify(data.logs));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSubItemId, publicOpacMode]);

  // -------------------------------------------------------------------------
  // Computer Usage Logs State
  // -------------------------------------------------------------------------
  const [computerLogs, setComputerLogs] = useState<ComputerUsageLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem(COMPUTER_LOCAL_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [pcMemberCode, setPcMemberCode] = useState('');
  const [selectedStation, setSelectedStation] = useState('PC-01');
  const [pcPurpose, setPcPurpose] = useState(PURPOSE_OPTIONS[0]);
  const [isRecordingPc, setIsRecordingPc] = useState(false);
  const [pcNotice, setPcNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (publicOpacMode) return;
    let active = true;
    fetch('/api/computer-usage')
      .then(r => r.json())
      .then(data => {
        if (active && data?.success && Array.isArray(data.logs)) {
          setComputerLogs(data.logs);
          try {
            localStorage.setItem(COMPUTER_LOCAL_KEY, JSON.stringify(data.logs));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSubItemId, publicOpacMode]);

  const activePcSessionsMap = useMemo(() => {
    const map = new Map<string, ComputerUsageLogEntry>();
    for (const log of computerLogs) {
      if (log.status === 'active' && !map.has(log.stationId)) {
        map.set(log.stationId, log);
      }
    }
    return map;
  }, [computerLogs]);

  useEffect(() => {
    if (activePcSessionsMap.has(selectedStation)) {
      const firstFree = PC_STATIONS.find(st => !activePcSessionsMap.has(st));
      if (firstFree) setSelectedStation(firstFree);
    }
  }, [activePcSessionsMap, selectedStation]);

  // -------------------------------------------------------------------------
  // Article Reader Modal (increments click views)
  // -------------------------------------------------------------------------
  const [readingArticle, setReadingArticle] = useState<ArticleNewsItem | null>(null);

  const handleOpenArticle = async (article: ArticleNewsItem) => {
    const updatedList = articles.map(a =>
      a.id === article.id
        ? { ...a, views: (a.views || 0) + 1, lastViewedAt: new Date().toISOString() }
        : a
    );
    const updatedTarget = updatedList.find(a => a.id === article.id) || article;
    setArticles(updatedList);
    setReadingArticle(updatedTarget);
    await savePortalConfigToDb('articles_news', 'iab_sys_articles_news', updatedList, 'iab_articles_news_updated');
  };

  // -------------------------------------------------------------------------
  // Book Detail Tracking (logs view count for reports)
  // -------------------------------------------------------------------------
  const handleInspectBook = (book: any) => {
    try {
      const counts = JSON.parse(localStorage.getItem(BIB_VIEWS_KEY) || '{}');
      const key = String(book.id || book.accession_no || book.title);
      counts[key] = {
        id: book.id,
        title: book.title,
        author: book.author,
        accession_no: book.accession_no || book.barcode,
        call_number: book.call_number,
        views: Number(counts[key]?.views || 0) + 1,
        lastViewedAt: new Date().toISOString()
      };
      localStorage.setItem(BIB_VIEWS_KEY, JSON.stringify(counts));
      void fetch('/api/mysql/opac/bib-view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: key, count: counts[key].views })
      }).catch(() => {});
    } catch {}
    onOpenBookDetail(book);
  };

  // -------------------------------------------------------------------------
  // Attendance Actions
  // -------------------------------------------------------------------------
  const todayYmd = useMemo(() => {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, [now]);

  const todayAttendanceLogs = useMemo(
    () => attendanceLogs.filter(item => String(item.checkedInAt || '').slice(0, 10) === todayYmd),
    [attendanceLogs, todayYmd]
  );

  const todayUniqueVisitorsCount = useMemo(() => {
    const keys = new Set<string>();
    for (const row of todayAttendanceLogs) {
      keys.add(row.mbrid > 0 ? `m_${row.mbrid}` : String(row.barcode || row.memberName).toLowerCase());
    }
    return keys.size;
  }, [todayAttendanceLogs]);

  const hourlyStatsToday = useMemo(() => {
    const buckets: Array<{ hour: number; label: string; count: number }> = [];
    for (let h = 7; h <= 18; h++) {
      buckets.push({ hour: h, label: `${String(h).padStart(2, '0')}:00`, count: 0 });
    }
    for (const row of todayAttendanceLogs) {
      const dt = new Date(row.checkedInAt);
      if (Number.isNaN(dt.getTime())) continue;
      const hr = dt.getHours();
      const target = buckets.find(b => b.hour === hr);
      if (target) target.count += 1;
    }
    return buckets;
  }, [todayAttendanceLogs]);

  const handleRecordAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = attendanceBarcode.trim();
    if (!raw || isRecordingAttendance) return;

    setIsRecordingAttendance(true);
    setAttendanceNotice(null);

    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode: raw })
      });
      const data = await res.json();
      if (res.ok && data.success && data.entry) {
        const nextLogs = Array.isArray(data.logs) ? data.logs : [data.entry, ...attendanceLogs];
        setAttendanceLogs(nextLogs);
        setLastScannedAttendance(data.entry);
        try {
          localStorage.setItem(ATTENDANCE_LOCAL_KEY, JSON.stringify(nextLogs));
        } catch {}
        setAttendanceNotice({
          type: 'ok',
          text: `บันทึกเข้าใช้ห้องสมุดสำเร็จ: ${data.entry.memberName}`
        });
        setAttendanceBarcode('');
        attendanceInputRef.current?.focus();
        setIsRecordingAttendance(false);
        return;
      }
    } catch {}

    // Offline / local fallback
    const q = raw.toLowerCase();
    const matched = membersList.find(
      m =>
        String(m.barcode_nmbr || '').toLowerCase() === q ||
        String(m.mbrid || '') === raw ||
        `${m.first_name || ''} ${m.last_name || ''}`.toLowerCase().includes(q)
    );
    const entry: AttendanceLogEntry = {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mbrid: matched?.mbrid || 0,
      barcode: matched?.barcode_nmbr || raw,
      memberName: matched
        ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
        : `ผู้เข้าใช้บริการ (${raw})`,
      degree: matched?.degree || matched?.academy || matched?.workplace || 'นักเรียน/สมาชิก',
      memberClass: matched?.class || 'สมาชิกห้องสมุด',
      imageUrl: matched?.image_url || '',
      purpose: 'เข้าใช้บริการห้องสมุด',
      checkedInAt: new Date().toISOString()
    };
    const nextLogs = [entry, ...attendanceLogs].slice(0, 1500);
    setAttendanceLogs(nextLogs);
    setLastScannedAttendance(entry);
    try {
      localStorage.setItem(ATTENDANCE_LOCAL_KEY, JSON.stringify(nextLogs));
    } catch {}
    setAttendanceNotice({
      type: 'ok',
      text: `บันทึกเข้าใช้ห้องสมุดสำเร็จ: ${entry.memberName}`
    });
    setAttendanceBarcode('');
    attendanceInputRef.current?.focus();
    setIsRecordingAttendance(false);
  };

  const handleDeleteAttendance = async (id: string) => {
    const nextLogs = attendanceLogs.filter(x => x.id !== id);
    setAttendanceLogs(nextLogs);
    try {
      localStorage.setItem(ATTENDANCE_LOCAL_KEY, JSON.stringify(nextLogs));
      await fetch(`/api/attendance/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {}
  };

  // -------------------------------------------------------------------------
  // Computer Sign-In Actions
  // -------------------------------------------------------------------------
  const handleRecordComputerSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = pcMemberCode.trim();
    if (!raw || isRecordingPc) return;

    if (activePcSessionsMap.has(selectedStation)) {
      setPcNotice({ type: 'err', text: `เครื่อง ${selectedStation} กำลังถูกใช้งานอยู่ กรุณาเลือกเครื่องอื่น` });
      return;
    }

    setIsRecordingPc(true);
    setPcNotice(null);

    try {
      const res = await fetch('/api/computer-usage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barcode: raw,
          stationId: selectedStation,
          purpose: pcPurpose
        })
      });
      const data = await res.json();
      if (res.ok && data.success && data.entry) {
        const nextLogs = Array.isArray(data.logs) ? data.logs : [data.entry, ...computerLogs];
        setComputerLogs(nextLogs);
        try {
          localStorage.setItem(COMPUTER_LOCAL_KEY, JSON.stringify(nextLogs));
        } catch {}
        setPcNotice({
          type: 'ok',
          text: `ลงชื่อเข้าใช้ ${selectedStation} สำเร็จ: ${data.entry.memberName}`
        });
        setPcMemberCode('');
        setIsRecordingPc(false);
        return;
      } else if (data?.error) {
        setPcNotice({ type: 'err', text: data.error });
        setIsRecordingPc(false);
        return;
      }
    } catch {}

    // Offline fallback
    const q = raw.toLowerCase();
    const matched = membersList.find(
      m =>
        String(m.barcode_nmbr || '').toLowerCase() === q ||
        String(m.mbrid || '') === raw ||
        `${m.first_name || ''} ${m.last_name || ''}`.toLowerCase().includes(q)
    );
    const entry: ComputerUsageLogEntry = {
      id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stationId: selectedStation,
      mbrid: matched?.mbrid || 0,
      barcode: matched?.barcode_nmbr || raw,
      memberName: matched
        ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
        : raw,
      degree: matched?.degree || matched?.academy || 'นักเรียน/นักศึกษา',
      purpose: pcPurpose,
      startedAt: new Date().toISOString(),
      endedAt: null,
      status: 'active'
    };
    const nextLogs = [entry, ...computerLogs].slice(0, 1000);
    setComputerLogs(nextLogs);
    try {
      localStorage.setItem(COMPUTER_LOCAL_KEY, JSON.stringify(nextLogs));
    } catch {}
    setPcNotice({ type: 'ok', text: `ลงชื่อเข้าใช้ ${selectedStation} สำเร็จ: ${entry.memberName}` });
    setPcMemberCode('');
    setIsRecordingPc(false);
  };

  const handleCheckoutComputer = async (id: string) => {
    const nowIso = new Date().toISOString();
    const nextLogs = computerLogs.map(x =>
      x.id === id ? { ...x, status: 'completed' as const, endedAt: nowIso } : x
    );
    setComputerLogs(nextLogs);
    try {
      localStorage.setItem(COMPUTER_LOCAL_KEY, JSON.stringify(nextLogs));
      await fetch(`/api/computer-usage/${encodeURIComponent(id)}/checkout`, { method: 'POST' });
    } catch {}
  };

  // -------------------------------------------------------------------------
  // OPAC Search & Home Portal Derived Collections
  // -------------------------------------------------------------------------
  const [opacQuery, setOpacQuery] = useState('');
  const [opacScope, setOpacScope] = useState<OpacSettingsConfig['defaultSearchScope']>(
    opacConfig.defaultSearchScope || 'all'
  );
  const [opacCategoryFilter, setOpacCategoryFilter] = useState('');
  const [opacResourceTypeFilter, setOpacResourceTypeFilter] = useState('');
  const [opacSegment, setOpacSegment] = useState<'all' | 'available' | 'ebook' | 'recommended' | 'new'>('all');
  const [opacAlphaFilter, setOpacAlphaFilter] = useState('');
  const [opacSortAlpha, setOpacSortAlpha] = useState(false);
  const [opacAdvancedConditions, setOpacAdvancedConditions] = useState<AdvancedSearchCondition[]>([]);
  const [opacShowAlphaModal, setOpacShowAlphaModal] = useState(false);
  const [opacShowAdvancedModal, setOpacShowAdvancedModal] = useState(false);

  useEffect(() => {
    if (!externalOpacSearch || !externalOpacSearch.query) return;
    setOpacQuery(externalOpacSearch.query);
    if (externalOpacSearch.scope) {
      setOpacScope(externalOpacSearch.scope);
    }
    setOpacCategoryFilter('');
    setOpacResourceTypeFilter('');
    setOpacSegment('all');
    setOpacAlphaFilter('');
    setOpacAdvancedConditions([]);
  }, [externalOpacSearch?.nonce]);

  const effectiveResourceTypes = useMemo(() => {
    const base = Array.isArray(resourceTypes) && resourceTypes.length > 0 ? resourceTypes : DEFAULT_RESOURCE_TYPES;
    return ensureEbookResourceTypeList(base);
  }, [resourceTypes]);

  const checkBookHasEbook = React.useCallback(
    (b: any): boolean => {
      if (!b) return false;
      if (b.has_ebook === true) return true;
      const directId = String(b.id || '').trim();
      if (directId && ebookPublicIndex[directId]?.has_ebook) return true;
      if (Array.isArray(b.copies_list)) {
        for (const copy of b.copies_list) {
          const cid = String(copy?.id || '').trim();
          if (cid && ebookPublicIndex[cid]?.has_ebook) return true;
        }
      }
      return false;
    },
    [ebookPublicIndex]
  );

  // Enrich every book with dual resource type metadata so books with attached E-books
  // belong to BOTH their primary resource type AND "หนังสืออิเล็กทรอนิกส์ (E-book)" simultaneously.
  const enrichedBooks = useMemo(() => {
    return books.map((b) => {
      const hasEbook = checkBookHasEbook(b);
      const primaryRt = String(b.resource_type || '').trim();
      const rtList: string[] = [];
      if (primaryRt) rtList.push(primaryRt);
      if (hasEbook && !rtList.some((x) => isEbookResourceTypeLabel(x))) {
        rtList.push(EBOOK_RESOURCE_TYPE_NAME);
      }
      return {
        ...b,
        has_ebook: hasEbook,
        resource_types: rtList,
      };
    });
  }, [books, checkBookHasEbook]);

  // Group identical Title + ISBN/ISSN copies into 1 catalog entry with copies_list populated
  const groupedCatalogBooks = useMemo(
    () => groupOpacBooksByTitleAndIsbn(enrichedBooks, biblioStatuses),
    [enrichedBooks, biblioStatuses]
  );

  const [savedMyListKeys, setSavedMyListKeys] = useState<Set<string>>(
    () => new Set(readOpacMyList().map((e) => e.key))
  );

  useEffect(() => {
    const syncList = () => setSavedMyListKeys(new Set(readOpacMyList().map((e) => e.key)));
    window.addEventListener(OPAC_MY_LIST_EVENT, syncList);
    return () => window.removeEventListener(OPAC_MY_LIST_EVENT, syncList);
  }, []);

  const ebookTotalCount = useMemo(
    () =>
      groupedCatalogBooks.filter(
        (b) => b.has_ebook || isEbookResourceTypeLabel(b.resource_type)
      ).length,
    [groupedCatalogBooks]
  );

  useEffect(() => {
    setOpacScope(opacConfig.defaultSearchScope || 'all');
  }, [opacConfig.defaultSearchScope]);

  const recordSearchKeyword = (kw: string) => {
    const clean = kw.trim();
    if (clean.length < 2) return;
    try {
      const existing = JSON.parse(localStorage.getItem(KEYWORD_LOG_KEY) || '[]');
      const arr = Array.isArray(existing) ? existing : [];
      const next = [
        { keyword: clean, scope: opacScope, searchedAt: new Date().toISOString() },
        ...arr
      ].slice(0, 500);
      localStorage.setItem(KEYWORD_LOG_KEY, JSON.stringify(next));
      void fetch('/api/mysql/opac/search-keyword', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword: clean, searchScope: opacScope, resultCount: 0 })
      }).catch(() => {});
    } catch {}
  };

  const publishedArticles = useMemo(() => {
    const todayStr = todayYmd;
    return [...articles]
      .filter(a => {
        if (a.isPublished === false || a.publishStatus === 'draft' || a.publishStatus === 'archived') return false;
        if (a.expiresAt && a.expiresAt < todayStr) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
      });
  }, [articles, todayYmd]);

  const recommendedBooks = useMemo(() => {
    const recSet = new Set(recommendedIds);
    const flagged = groupedCatalogBooks.filter(b => b.is_recommended || recSet.has(String(b.id)));
    return (flagged.length > 0 ? flagged : groupedCatalogBooks.slice(0, 8)).slice(0, 10);
  }, [groupedCatalogBooks, recommendedIds]);

  const newArrivalBooks = useMemo(() => {
    return [...groupedCatalogBooks]
      .sort((a, b) => String(b.created_at || b.date_added || '').localeCompare(String(a.created_at || a.date_added || '')))
      .slice(0, 10);
  }, [groupedCatalogBooks]);

  const resolvedLogo =
    bannerLogoUrl?.trim() ||
    librarySettings.headerLogoUrl?.trim() ||
    'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';

  const formattedClock = formatThailandClock(now);
  const formattedFullDate = now.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', {
    timeZone: THAILAND_TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  // -------------------------------------------------------------------------
  // VIEW 3: สถิติผู้เข้าใช้บริการห้องสมุด (home_attendance) — back-office only
  // -------------------------------------------------------------------------
  if (!publicOpacMode && effectiveSubItemId === 'home_attendance') {
    const maxHourly = Math.max(1, ...hourlyStatsToday.map(b => b.count));

    return (
      <div className="space-y-5">
        {/* Top Institutional Banner Header matching image_3b760889.png */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs px-6 py-6 text-center space-y-2.5">
          <div className="flex justify-center">
            <img
              src={resolvedLogo}
              alt={librarySettings.libraryNameTh || 'IAB IQRA Library'}
              referrerPolicy="no-referrer"
              className="h-14 w-auto object-contain"
            />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            ระบบบันทึกสถิติการเข้าใช้{librarySettings.libraryNameTh || 'ห้องสมุดอิกเราะอฺ'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {librarySettings.institutionName || 'โรงเรียนอิบนุอัฟฟานบูรณวิทย์'}
          </p>
          <div className="pt-1 flex justify-center">
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>ประจำวันที่: {formattedFullDate}</span>
            </span>
          </div>
        </div>

        {/* Two-column Kiosk Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left Column (7 cols) */}
          <div className="lg:col-span-7 space-y-5">
            {/* Real-time Clock Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs px-6 py-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 tracking-wide">
                  ขณะนี้เวลา (REAL-TIME)
                </div>
                <div className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 tracking-tight">
                  {formattedClock}
                </div>
              </div>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>สถานะ : กำลังออนไลน์(Online)</span>
              </div>
            </div>

            {/* Scanner / ID Input Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-3">
              <label
                htmlFor="attendance-barcode-input"
                className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100"
              >
                <UserCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>พิมพ์เลขประจำตัวนักเรียน / สแกนบัตรนักเรียน...</span>
              </label>

              <form onSubmit={handleRecordAttendance} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <input
                    id="attendance-barcode-input"
                    ref={attendanceInputRef}
                    type="text"
                    value={attendanceBarcode}
                    onChange={e => setAttendanceBarcode(e.target.value)}
                    list="attendance-members-datalist"
                    placeholder="พิมพ์เลขประจำตัวนักเรียน หรือ สแกนบัตรนักเรียนที่นี่..."
                    className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border-2 border-teal-500 rounded-xl text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                  />
                  <datalist id="attendance-members-datalist">
                    {membersList.slice(0, 60).map(m => (
                      <option key={m.mbrid} value={m.barcode_nmbr || String(m.mbrid)}>
                        {`${m.first_name || ''} ${m.last_name || ''} (${m.degree || m.academy || ''})`.trim()}
                      </option>
                    ))}
                  </datalist>
                </div>
                <button
                  type="submit"
                  disabled={isRecordingAttendance || !attendanceBarcode.trim()}
                  className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm rounded-xl transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isRecordingAttendance ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </form>

              {attendanceNotice && (
                <div
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                    attendanceNotice.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{attendanceNotice.text}</span>
                </div>
              )}
            </div>

            {/* Last Scanned Student Display / Idle Prompt */}
            {lastScannedAttendance ? (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/40 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center overflow-hidden shrink-0">
                    {lastScannedAttendance.imageUrl ? (
                      <img
                        src={lastScannedAttendance.imageUrl}
                        alt={lastScannedAttendance.memberName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-6 h-6 text-teal-600 dark:text-teal-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {lastScannedAttendance.memberName}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      รหัส {lastScannedAttendance.barcode} · {lastScannedAttendance.degree}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">บันทึกเวลาเข้าใช้แล้ว</div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {new Date(lastScannedAttendance.checkedInAt).toLocaleTimeString('th-TH', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}{' '}
                    น.
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 px-5 py-5 text-center text-sm text-slate-500 dark:text-slate-400">
                กรุณาสแกนบัตรนักเรียนเพื่อเริ่มบันทึกสถิติการเข้าใช้ห้องสมุด
              </div>
            )}

            {/* Hourly Usage Chart Card */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                  <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>สถิติจำนวนผู้เข้าใช้งานห้องสมุด</span>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">ช่วงเวลา 07:00 – 18:00 น.</span>
              </div>

              <div className="w-full overflow-x-auto">
                <div className="min-w-[460px] h-48 flex items-end justify-between gap-2 pt-6 pb-2 px-2 border-b border-slate-200 dark:border-slate-700/80">
                  {hourlyStatsToday.map(bucket => {
                    const pct = Math.round((bucket.count / maxHourly) * 100);
                    return (
                      <div key={bucket.hour} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                          {bucket.count > 0 ? bucket.count : ''}
                        </span>
                        <div className="w-full max-w-[28px] bg-slate-100 dark:bg-slate-800 rounded-t-md flex items-end h-32 overflow-hidden">
                          <div
                            className="w-full bg-teal-500 rounded-t-md transition-all duration-300"
                            style={{ height: `${bucket.count > 0 ? Math.max(10, pct) : 0}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">{bucket.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column (5 cols) */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            {/* 2 KPI Counter Boxes */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 text-center">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ผู้เข้าใช้วันนี้ (คน)</div>
                <div className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-1.5">
                  {todayUniqueVisitorsCount.toLocaleString()}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 text-center">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ผู้เข้าใช้วันนี้ (ครั้ง)</div>
                <div className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-1.5">
                  {todayAttendanceLogs.length.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Real-time Recent Visitors List */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 flex-1 flex flex-col min-h-[360px]">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                  <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>รายชื่อผู้เข้าใช้ห้องสมุดล่าสุด</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold tracking-wide">
                  REAL-TIME
                </span>
              </div>

              {todayAttendanceLogs.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-12 text-slate-400 space-y-2">
                  <Users className="w-9 h-9 text-slate-300" />
                  <p className="text-sm">ยังไม่มีผู้เข้าใช้บริการห้องสมุดในวันนี้</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[420px] mt-1">
                  {todayAttendanceLogs.slice(0, 40).map(item => (
                    <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                          {item.imageUrl ? (
                            <img src={item.imageUrl} alt={item.memberName} className="w-full h-full object-cover" />
                          ) : (
                            (item.memberName || 'U').slice(0, 2)
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {item.memberName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.barcode} · {item.degree}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                          {new Date(item.checkedInAt).toLocaleTimeString('th-TH', {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}{' '}
                          น.
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteAttendance(item.id)}
                          title="ลบรายการนี้"
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // VIEW 4: ลงชื่อใช้บริการคอมพิวเตอร์ (home_computer) — back-office only
  // -------------------------------------------------------------------------
  if (!publicOpacMode && effectiveSubItemId === 'home_computer') {
    const todayPcLogs = computerLogs.filter(
      l => String(l.startedAt || '').slice(0, 10) === todayYmd
    );
    const activeCount = activePcSessionsMap.size;
    const freeCount = PC_STATIONS.length - activeCount;

    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="w-12 h-12 rounded-xl text-white flex items-center justify-center shrink-0"
              style={{ backgroundColor: resolvedAccent }}
            >
              <Monitor className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                ระบบลงชื่อใช้บริการคอมพิวเตอร์ห้องสมุด
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {librarySettings.institutionName || 'สถาบันการศึกษาอิบนุอับบาส'} · ประจำวันที่ {formattedFullDate} · เวลา {formattedClock} น.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300">
              เครื่องว่าง: <span className="font-bold text-sm">{freeCount}</span> / {PC_STATIONS.length}
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300">
              กำลังใช้งาน: <span className="font-bold text-sm">{activeCount}</span> เครื่อง
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100">
              วันนี้ทั้งหมด: <span className="font-bold text-sm">{todayPcLogs.length}</span> ครั้ง
            </div>
          </div>
        </div>

        {/* Sign-in Form + Station Selector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>บันทึกเข้าใช้งานเครื่องคอมพิวเตอร์</span>
            </h3>

            <form onSubmit={handleRecordComputerSignIn} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                  รหัสสมาชิก / เลขประจำตัวนักเรียน / ชื่อผู้ใช้บริการ *
                </label>
                <input
                  type="text"
                  value={pcMemberCode}
                  onChange={e => setPcMemberCode(e.target.value)}
                  list="pc-members-datalist"
                  placeholder="สแกนบัตร หรือพิมพ์รหัส / ชื่อสมาชิก..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
                />
                <datalist id="pc-members-datalist">
                  {membersList.slice(0, 60).map(m => (
                    <option key={m.mbrid} value={m.barcode_nmbr || String(m.mbrid)}>
                      {`${m.first_name || ''} ${m.last_name || ''} (${m.degree || m.academy || ''})`.trim()}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">เลือกหมายเลขเครื่อง</label>
                  <select
                    value={selectedStation}
                    onChange={e => setSelectedStation(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {PC_STATIONS.map(st => {
                      const busy = activePcSessionsMap.has(st);
                      return (
                        <option key={st} value={st} disabled={busy}>
                          {st} {busy ? '(ไม่ว่าง - กำลังใช้งาน)' : '(ว่าง)'}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">วัตถุประสงค์การใช้งาน</label>
                  <select
                    value={pcPurpose}
                    onChange={e => setPcPurpose(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-sm text-slate-800 dark:text-slate-100"
                  >
                    {PURPOSE_OPTIONS.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
              </div>

              {pcNotice && (
                <div
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                    pcNotice.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {pcNotice.text}
                </div>
              )}

              <button
                type="submit"
                disabled={isRecordingPc || !pcMemberCode.trim() || freeCount === 0}
                className="w-full py-2.5 text-white font-bold text-sm rounded-xl transition cursor-pointer disabled:opacity-50 shadow-xs"
                style={{ backgroundColor: resolvedAccent }}
              >
                {isRecordingPc ? 'กำลังบันทึก...' : 'ลงชื่อเข้าใช้คอมพิวเตอร์'}
              </button>
            </form>
          </div>

          {/* 12 PC Station Monitor Grid */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ผังสถานะเครื่องคอมพิวเตอร์ให้บริการ ({PC_STATIONS.length} เครื่อง)
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">คลิกเครื่องที่ว่างเพื่อเลือก หรือเช็คเอาท์เมื่อเลิกใช้งาน</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {PC_STATIONS.map(st => {
                const session = activePcSessionsMap.get(st);
                const isSelected = selectedStation === st && !session;
                return (
                  <div
                    key={st}
                    onClick={() => !session && setSelectedStation(st)}
                    className={`rounded-xl border p-3 transition flex flex-col justify-between gap-2 ${
                      session
                        ? 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80'
                        : isSelected
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500/20 cursor-pointer'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">{st}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          session
                            ? 'bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                            : 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {session ? 'กำลังใช้งาน' : 'ว่าง'}
                      </span>
                    </div>

                    {session ? (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate" title={session.memberName}>
                          {session.memberName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          เริ่ม {new Date(session.startedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleCheckoutComputer(session.id);
                          }}
                          className="w-full py-1 px-2 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold rounded-lg transition cursor-pointer"
                        >
                          เลิกใช้งาน / คืนเครื่อง
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 py-2">
                        {isSelected ? 'เลือกเครื่องนี้อยู่' : 'พร้อมให้บริการ'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Today's Computer Usage History Table */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              ประวัติการเข้าใช้บริการคอมพิวเตอร์วันนี้ ({todayPcLogs.length} รายการ)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700/80">
                <tr>
                  <th className="py-2.5 px-4">เครื่อง</th>
                  <th className="py-2.5 px-4">รหัสสมาชิก</th>
                  <th className="py-2.5 px-4">ชื่อผู้ใช้บริการ</th>
                  <th className="py-2.5 px-4">ระดับชั้น/หน่วยงาน</th>
                  <th className="py-2.5 px-4">วัตถุประสงค์</th>
                  <th className="py-2.5 px-4">เวลาเข้า</th>
                  <th className="py-2.5 px-4">เวลาออก</th>
                  <th className="py-2.5 px-4 text-right">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {todayPcLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      ยังไม่มีประวัติการใช้บริการคอมพิวเตอร์ในวันนี้
                    </td>
                  </tr>
                ) : (
                  todayPcLogs.map(row => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{row.stationId}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-200">{row.barcode}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">{row.memberName}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{row.degree}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{row.purpose}</td>
                      <td className="py-2.5 px-4 tabular-nums">
                        {new Date(row.startedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                      </td>
                      <td className="py-2.5 px-4 tabular-nums text-slate-500 dark:text-slate-400">
                        {row.endedAt
                          ? `${new Date(row.endedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {row.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => handleCheckoutComputer(row.id)}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-md font-bold cursor-pointer"
                          >
                            เช็คเอาท์
                          </button>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-300 font-semibold">เสร็จสิ้น</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // VIEW 2: สืบค้นทรัพยากร (OPAC) (home_opac)
  // -------------------------------------------------------------------------
  if (effectiveSubItemId === 'home_opac') {
    return (
      <OpacSearchPortalView
        groupedCatalogBooks={groupedCatalogBooks}
        categories={categories}
        biblioStatuses={biblioStatuses}
        opacConfig={opacConfig}
        effectiveResourceTypes={effectiveResourceTypes}
        ebookTotalCount={ebookTotalCount}
        recommendedIds={recommendedIds}
        resolvedAccent={resolvedAccent}
        uiLang={uiLang}
        publicOpacMode={publicOpacMode}
        savedMyListKeys={savedMyListKeys}
        opacQuery={opacQuery}
        setOpacQuery={setOpacQuery}
        opacScope={opacScope}
        setOpacScope={setOpacScope}
        opacCategoryFilter={opacCategoryFilter}
        setOpacCategoryFilter={setOpacCategoryFilter}
        opacResourceTypeFilter={opacResourceTypeFilter}
        setOpacResourceTypeFilter={setOpacResourceTypeFilter}
        opacSegment={opacSegment}
        setOpacSegment={setOpacSegment}
        opacAlphaFilter={opacAlphaFilter}
        setOpacAlphaFilter={setOpacAlphaFilter}
        opacSortAlpha={opacSortAlpha}
        setOpacSortAlpha={setOpacSortAlpha}
        opacAdvancedConditions={opacAdvancedConditions}
        setOpacAdvancedConditions={setOpacAdvancedConditions}
        opacShowAlphaModal={opacShowAlphaModal}
        setOpacShowAlphaModal={setOpacShowAlphaModal}
        opacShowAdvancedModal={opacShowAdvancedModal}
        setOpacShowAdvancedModal={setOpacShowAdvancedModal}
        recordSearchKeyword={recordSearchKeyword}
        onInspectBook={handleInspectBook}
        opacMemberSession={opacMemberSession}
        onRequireMemberLogin={onRequireMemberLogin}
        onReserveSuccess={onReserveSuccess}
        ebookPublicIndex={ebookPublicIndex}
        memberEbookLoans={memberEbookLoans}
        ebookActionLoadingBookId={ebookActionLoadingBookId}
        onBorrowEbook={onBorrowEbook}
        onOpenEbookReader={onOpenEbookReader}
      />
    );
  }

  // -------------------------------------------------------------------------
  // VIEW 1: หน้าหลัก (home_overview)
  // -------------------------------------------------------------------------
  return (
    <div className="w-full">
      <OpacHomeShowcase
        books={enrichedBooks}
        categories={categories}
        recommendedIds={recommendedIds}
        publishedArticles={publishedArticles}
        opacConfig={opacConfig}
        librarySettings={librarySettings}
        resolvedAccent={resolvedAccent}
        uiLang={uiLang}
        publicOpacMode={publicOpacMode}
        onInspectBook={handleInspectBook}
        onOpenArticle={handleOpenArticle}
        onSelectSubItemId={onSelectSubItemId}
        onNavigateOpacSearch={(opts) => {
          if (opts.query !== undefined) {
            setOpacQuery(opts.query);
            if (opts.query.trim()) recordSearchKeyword(opts.query);
          } else {
            setOpacQuery('');
          }
          setOpacScope(opts.scope || opacConfig.defaultSearchScope || 'all');
          setOpacCategoryFilter(opts.category || '');
          setOpacSegment(opts.segment || 'all');
          setOpacAlphaFilter(opts.alphaChar || '');
          setOpacSortAlpha(Boolean(opts.sortAlpha));
          setOpacAdvancedConditions(opts.advancedConditions || []);
          if (opts.advancedConditions) {
            const firstTerm = opts.advancedConditions.find((c) => c.value.trim())?.value.trim();
            if (firstTerm) recordSearchKeyword(firstTerm);
          }
          onSelectSubItemId('home_opac');
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
      />

      {/* Article Reader Modal */}
      {readingArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{readingArticle.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{readingArticle.publishedAt}</span>
                  <span aria-hidden="true">·</span>
                  <span>โดย {readingArticle.author}</span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">{readingArticle.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReadingArticle(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {readingArticle.coverImageUrl && (
                <img
                  src={readingArticle.coverImageUrl}
                  alt={readingArticle.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-64 object-cover rounded-xl border border-slate-200 dark:border-slate-700/80"
                />
              )}
              <div className="prose prose-sm max-w-none text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                {readingArticle.content
                  .replace(/<br\s*\/?>/gi, '\n')
                  .replace(/<\/p>/gi, '\n\n')
                  .replace(/<[^>]+>/g, '')
                  .trim()}
              </div>

              {readingArticle.attachments && readingArticle.attachments.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5" /> เอกสารแนบดาวน์โหลด
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {readingArticle.attachments.map(att => (
                      <a
                        key={att.id}
                        href={att.dataUrl}
                        download={att.name}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
                      >
                        <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                        <span>{att.name}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {readingArticle.linkedBooks && readingArticle.linkedBooks.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" /> หนังสือที่เกี่ยวข้อง
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {readingArticle.linkedBooks.map(lb => (
                      <button
                        key={lb.id}
                        type="button"
                        onClick={() => {
                          const found = books.find(b => b.id === lb.id);
                          if (found) {
                            setReadingArticle(null);
                            handleInspectBook(found);
                          }
                        }}
                        className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 bg-slate-50 dark:bg-slate-800/60 transition cursor-pointer"
                      >
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{lb.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {lb.author || '-'} · เลขเรียก {lb.call_number || '-'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

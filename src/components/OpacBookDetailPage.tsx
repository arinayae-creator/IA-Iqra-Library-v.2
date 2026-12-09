import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookMarked,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  CalendarClock,
  Check,
  CheckCircle,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileDown,
  FileText,
  Heart,
  LayoutGrid,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  MessageSquare,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { formatAccessionNo, extractVolumeFromTitle } from './Marc21Generator';
import { formatFullCallNumber, extractBookCutter } from '../utils/callNumber';
import {
  resolveBiblioStatusDescription,
  isAvailableBiblioStatus,
} from '../utils/systemAdminSqlGenerator';
import {
  DEFAULT_BRANCHES,
  DEFAULT_STORAGE_LOCATIONS,
  EBOOK_RESOURCE_TYPE_NAME,
  STORAGE_LOCATION_RENAME_MAP,
  isEbookResourceTypeLabel,
} from './SystemAdminPanel';
import {
  OPAC_MY_LIST_EVENT,
  buildOpacBookListKey,
  getOpacMyListStatus,
  toggleOpacMyListItem,
} from '../utils/opacMyList';
import {
  EMPTY_OPAC_HOLDS_SUMMARY,
  OpacHoldsSummary,
  fetchOpacHoldsSummary,
  getCopyActiveHoldCount,
  getMemberMaxReservationsForBook,
  isCopyReservedByCurrentMember,
  requestMemberSelfReserve,
} from '../utils/opacHolds';
import {
  EbookBorrowConfirmModal,
  EbookBorrowConfirmTarget,
  EbookSamplePreviewModal,
} from './EbookBorrowConfirmModal';

export interface PublicEbookSummary {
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
}

export interface MemberEbookLoanBrief {
  id: string;
  book_id: string;
  due_date: string;
  borrowed_at: string;
  returned_at?: string | null;
  status: string;
  read_count: number;
  renewal_count?: number;
}

export interface MarcTagRow {
  tag: string;
  ind: string;
  content: string;
}

interface BookReviewEntry {
  id: string;
  bookId: string;
  role: 'librarian' | 'member';
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface OpacBookDetailPageProps {
  book: any;
  allBooks: any[];
  biblioStatuses: any[];
  storageLocations?: any[];
  branches?: any[];
  libraryNameTh?: string;
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  canManageCover: boolean;
  enrichingBookId: string | null;
  isSavingCover: boolean;
  onEnrichCover: (bookId: string) => Promise<void> | void;
  onUpdateCoverManually: (bookId: string, url: string) => Promise<void> | void;
  onBack: () => void;
  onOpenRelatedBook: (book: any) => void;
  onSearchSubject: (subject: string) => void;
  onSearchAuthor?: (author: string) => void;
  // Helpers from App.tsx
  getBookSubjects: (b: any) => string[];
  getBookMarcTags: (b: any) => MarcTagRow[];
  formatMarcText: (b: any) => string;
  // E-book integration (strictly preserved)
  ebookMatch: { ebookBookId: string; summary: PublicEbookSummary } | null;
  opacMemberSession: {
    token: string;
    member: {
      mbrid: number;
      fullName: string;
      barcode_nmbr?: string;
    };
  } | null;
  adminStaffName?: string | null;
  memberEbookLoans: MemberEbookLoanBrief[];
  ebookActionLoadingBookId: string | null;
  ebookActionFeedback: { type: 'success' | 'error'; message: string } | null;
  onRequireMemberLoginForEbook: () => void;
  onBorrowEbook: (ebookBookId: string, bookTitle: string) => Promise<boolean> | Promise<void> | void;
  onReturnEbook: (ebookBookId: string) => Promise<void> | void;
  onOpenEbookReader: (item: {
    bookId: string;
    title: string;
    author?: string;
    dueDate?: string;
  }) => void;
  onReserveSuccess?: () => void;
}

const BIB_VIEWS_KEY = 'iab_bib_view_counts';
const REVIEWS_KEY = 'iab_opac_book_reviews';

const FALLBACK_COVER_PALETTES = [
  'from-teal-700 to-teal-900',
  'from-sky-700 to-indigo-900',
  'from-slate-700 to-slate-900',
  'from-cyan-700 to-teal-900',
  'from-indigo-600 to-indigo-900',
  'from-emerald-700 to-teal-900',
];

function getFallbackCoverGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COVER_PALETTES[hash % FALLBACK_COVER_PALETTES.length];
}

interface ResolvedSpineColors {
  color1: string;
  hasColor2: boolean;
  color2: string;
  noColor: boolean;
}

function resolveStorageStripeColors(
  storageLocationRaw: string,
  callNumberRaw: string,
  storageList: any[]
): ResolvedSpineColors {
  const effectiveList =
    Array.isArray(storageList) && storageList.length > 0
      ? storageList
      : DEFAULT_STORAGE_LOCATIONS;

  const rawLoc = String(storageLocationRaw || '').trim();
  const renamedLoc = STORAGE_LOCATION_RENAME_MAP[rawLoc] || rawLoc;

  const findExact = (target: string) => {
    const key = target.trim().toLowerCase();
    if (!key) return null;
    return (
      effectiveList.find(
        (loc) =>
          String(loc?.description || '').trim().toLowerCase() === key ||
          String(loc?.name || '').trim().toLowerCase() === key
      ) || null
    );
  };

  let matched = findExact(rawLoc) || findExact(renamedLoc);

  if (!matched && renamedLoc) {
    const low = renamedLoc.toLowerCase();
    // Sort by longest description first so "สำหรับเด็ก (ภาษาฯ)" matches before "สำหรับเด็ก"
    const sorted = [...effectiveList].sort(
      (a, b) =>
        String(b?.description || b?.name || '').length -
        String(a?.description || a?.name || '').length
    );
    matched =
      sorted.find((loc) => {
        const d = String(loc?.description || loc?.name || '').trim().toLowerCase();
        return d && (d.includes(low) || low.includes(d));
      }) || null;
  }

  // Fallback by call number prefix against configured storage locations
  if (!matched) {
    const call = String(callNumberRaw || '').trim();
    const ddcMatch = call.match(/^(\d{3})/);
    if (ddcMatch) {
      const hundred = `${ddcMatch[1][0]}00`;
      matched =
        effectiveList.find((loc) =>
          String(loc?.description || loc?.name || '').includes(`หมวด ${hundred}`)
        ) || null;
    } else if (/^ด(\s|$)/.test(call)) {
      matched = findExact('สำหรับเด็ก') || findExact('สำหรับเด็ก (ภาษาฯ)');
    } else if (/^(อ|Ref)(\s|$)/i.test(call)) {
      matched = findExact('อ้างอิง/Ref');
    } else if (/^น(\s|$)/.test(call)) {
      matched = findExact('นวนิยาย');
    } else if (/^ร(\s|$)/.test(call)) {
      matched = findExact('เรื่องสั้น');
    }
  }

  if (matched) {
    const noColor = Boolean(matched.noColor ?? matched.no_color ?? !matched.color1);
    const hasColor2 = Boolean(
      !noColor &&
        (matched.hasColor2 ?? matched.has_color2) &&
        matched.color2 &&
        String(matched.color2).trim().toLowerCase() !== '#ffffff'
    );
    return {
      color1: noColor ? '' : String(matched.color1 || '').trim(),
      hasColor2,
      color2: hasColor2 ? String(matched.color2 || '').trim() : '',
      noColor,
    };
  }

  return {
    color1: '',
    hasColor2: false,
    color2: '',
    noColor: true,
  };
}

/**
 * Formats a book's call number cleanly into stacked spine lines without duplicates, e.g.:
 *   ย
 *   ฮ161ด
 *   2552
 *   ล.1
 *   ฉ.1
 */
function buildSpineCallLines(book: any, copy: any, copyNumber: number): string[] {
  const rawCall = String(copy?.call_number || book?.call_number || '').trim();
  const rawDdc = String(book?.ddc || '').trim();
  const rawSub = String(book?.call_sub || extractBookCutter(book) || '').trim();
  const rawYear = String(book?.publication_year || '').trim();

  const tokens = rawCall
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((t) => t.trim())
    .filter(Boolean);

  let classLine = '';
  let cutterLine = '';
  let yearLine = '';
  let volLine = '';
  let copyLine = '';

  const yearPattern = /^(2[456]\d{2}|19\d{2}|20\d{2}|ม\.ป\.ป\.?)$/;
  const volPattern = /^(ล\.|เล่ม|v\.|vol\.)/i;
  const copyPattern = /^(ฉ\.|c\.|copy)/i;

  for (const token of tokens) {
    if (copyPattern.test(token)) {
      if (!copyLine) {
        const num = token.replace(/[^0-9]/g, '');
        copyLine = num ? `ฉ.${num}` : token;
      }
      continue;
    }
    if (volPattern.test(token)) {
      if (!volLine) {
        const num = token.replace(/[^0-9]/g, '');
        volLine = num ? `ล.${num}` : token;
      }
      continue;
    }
    if (yearPattern.test(token)) {
      if (!yearLine) yearLine = token;
      continue;
    }
    if (!classLine) {
      classLine = token;
    } else if (!cutterLine) {
      cutterLine = token;
    } else {
      cutterLine = `${cutterLine} ${token}`;
    }
  }

  if (!classLine && rawDdc) classLine = rawDdc;
  if (!cutterLine && rawSub) cutterLine = rawSub;
  if (!yearLine && rawYear && rawYear !== '-' && rawYear !== '0') {
    yearLine = rawYear;
  }

  if (!volLine) {
    const detectedVol = extractVolumeFromTitle(book?.title, book?.subtitle, book?.edition);
    if (detectedVol && detectedVol !== '-') {
      const volDigits = String(detectedVol).replace(/[^0-9]/g, '');
      volLine = volDigits ? `ล.${volDigits}` : `ล.${detectedVol}`;
    }
  }

  if (!copyLine) {
    copyLine = `ฉ.${Math.max(1, Number(copyNumber || 1))}`;
  }

  return [classLine, cutterLine, yearLine, volLine, copyLine].filter(Boolean);
}

function hasValidCoverUrl(url?: string | null): boolean {
  const s = String(url || '').trim();
  if (!s || s === '-' || s === 'null' || s === 'undefined') return false;
  return true;
}

function buildCitationText(book: any, style: 'apa' | 'chicago' | 'mla'): string {
  const author = String(book?.author || '').trim() || '-';
  const title = String(book?.title || '').trim() || '-';
  const subtitle = String(book?.subtitle || '').trim();
  const fullTitle = subtitle ? `${title} : ${subtitle}` : title;
  const year = String(book?.publication_year || '').trim() || 'ม.ป.ป.';
  const place = String(book?.publication_place || '').trim() || 'กรุงเทพฯ';
  const publisher = String(book?.publisher || '').trim() || '-';
  const edition = String(book?.edition || '').trim();

  if (style === 'apa') {
    const edPart = edition ? ` (${edition})` : '';
    return `${author}. (${year}). ${fullTitle}${edPart}. ${place}: ${publisher}.`;
  }
  if (style === 'chicago') {
    const edPart = edition ? ` ${edition}.` : '';
    return `${author}. ${fullTitle}.${edPart} ${place}: ${publisher}, ${year}.`;
  }
  // MLA
  const edPart = edition ? ` ${edition},` : '';
  return `${author}. ${fullTitle}.${edPart} ${publisher}, ${year}.`;
}

export const OpacBookDetailPage: React.FC<OpacBookDetailPageProps> = ({
  book,
  allBooks,
  biblioStatuses,
  storageLocations = DEFAULT_STORAGE_LOCATIONS,
  branches = DEFAULT_BRANCHES,
  libraryNameTh = 'ห้องสมุด IAB IQRA',
  resolvedAccent,
  uiLang,
  canManageCover,
  enrichingBookId,
  isSavingCover,
  onEnrichCover,
  onUpdateCoverManually,
  onBack,
  onOpenRelatedBook,
  onSearchSubject,
  onSearchAuthor,
  getBookSubjects,
  getBookMarcTags,
  formatMarcText,
  ebookMatch,
  opacMemberSession,
  adminStaffName,
  memberEbookLoans,
  ebookActionLoadingBookId,
  ebookActionFeedback,
  onRequireMemberLoginForEbook,
  onBorrowEbook,
  onReturnEbook,
  onOpenEbookReader,
  onReserveSuccess,
}) => {
  const isEn = uiLang === 'en';
  const [coverFailed, setCoverFailed] = useState(false);
  const [coverLightboxOpen, setCoverLightboxOpen] = useState(false);
  const [manualCoverInput, setManualCoverInput] = useState('');
  const [coverInlineFeedback, setCoverInlineFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [itemsViewMode, setItemsViewMode] = useState<'card' | 'table'>('card');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [activeCopyId, setActiveCopyId] = useState<string>('');
  const [citationStyle, setCitationStyle] = useState<'apa' | 'chicago' | 'mla'>('apa');
  const [activeDetailPanel, setActiveDetailPanel] = useState<'none' | 'detailed' | 'marc'>('none');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [viewCount, setViewCount] = useState<number>(1);
  const [isBookmarkedInMyList, setIsBookmarkedInMyList] = useState<boolean>(false);
  const [isFavoriteInMyList, setIsFavoriteInMyList] = useState<boolean>(false);
  const [myListCount, setMyListCount] = useState<number>(0);

  // Self-reservation state & policy summary
  const [holdsSummary, setHoldsSummary] = useState<OpacHoldsSummary>(EMPTY_OPAC_HOLDS_SUMMARY);
  const [reservingCopyId, setReservingCopyId] = useState<string | null>(null);
  const [reserveFeedback, setReserveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingEbookBorrow, setPendingEbookBorrow] = useState<EbookBorrowConfirmTarget | null>(null);
  const [ebookSamplePreviewOpen, setEbookSamplePreviewOpen] = useState(false);

  // Reviews (persisted locally by bookId)
  const [reviews, setReviews] = useState<BookReviewEntry[]>([]);
  const [openReviewRole, setOpenReviewRole] = useState<'librarian' | 'member' | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');

  const bookKey = buildOpacBookListKey(book);
  const defaultBranchName = useMemo(() => {
    const firstBr = Array.isArray(branches) && branches.length > 0 ? branches[0] : DEFAULT_BRANCHES[0];
    return String(firstBr?.description || firstBr?.name || libraryNameTh || 'สาขาห้องสมุดอิกเราะอฺ').trim();
  }, [branches, libraryNameTh]);

  const syncMyListState = React.useCallback(() => {
    const st = getOpacMyListStatus(bookKey);
    setIsBookmarkedInMyList(st.savedBookmark);
    setIsFavoriteInMyList(st.savedFavorite);
    setMyListCount(st.isSaved ? 1 : 0);
  }, [bookKey]);

  // Reset per-book transient states & increment view count smoothly
  useEffect(() => {
    setCoverFailed(false);
    setCoverLightboxOpen(false);
    setCoverInlineFeedback(null);
    setReserveFeedback(null);
    setPendingEbookBorrow(null);
    setEbookSamplePreviewOpen(false);
    setActiveDetailPanel('none');
    setSelectedBranch('all');
    setOpenReviewRole(null);
    setReviewComment('');
    setReviewRating(5);

    const rawCover = typeof book?.cover_image === 'string' ? book.cover_image : '';
    const isAutoPlaceholder =
      rawCover.includes('images.unsplash.com') || rawCover.includes('covers.openlibrary.org');
    setManualCoverInput(isAutoPlaceholder ? '' : rawCover);

    const copiesList =
      Array.isArray(book?.copies_list) && book.copies_list.length > 0 ? book.copies_list : [];
    setActiveCopyId(String(copiesList[0]?.id || book?.id || ''));

    // Read current view count
    try {
      const counts = JSON.parse(localStorage.getItem(BIB_VIEWS_KEY) || '{}');
      const cur = Number(counts[bookKey]?.views || book?.view_count || 0);
      setViewCount(Math.max(1, cur));
    } catch {
      setViewCount(Math.max(1, Number(book?.view_count || 1)));
    }

    syncMyListState();

    // Read reviews for this book
    try {
      const allRevs: BookReviewEntry[] = JSON.parse(localStorage.getItem(REVIEWS_KEY) || '[]');
      setReviews(
        Array.isArray(allRevs) ? allRevs.filter((r) => String(r.bookId) === bookKey) : []
      );
    } catch {
      setReviews([]);
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [bookKey, book?.id, syncMyListState]);

  // Load reservation counts & member hold quota
  const loadHoldsSummary = React.useCallback(async () => {
    const summary = await fetchOpacHoldsSummary(opacMemberSession?.token);
    setHoldsSummary(summary);
  }, [opacMemberSession?.token]);

  useEffect(() => {
    void loadHoldsSummary();
    const onRefresh = () => {
      void loadHoldsSummary();
    };
    window.addEventListener('iab_opac_holds_updated', onRefresh);
    return () => window.removeEventListener('iab_opac_holds_updated', onRefresh);
  }, [loadHoldsSummary]);

  const handleReserveCopy = async (copy: any) => {
    const targetCopyId = String(copy?.id || book?.id || '').trim();
    if (!targetCopyId) return;
    if (!opacMemberSession?.token) {
      setReserveFeedback({
        type: 'error',
        message: isEn
          ? 'Please sign in as a library member before reserving this copy.'
          : 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำการจองหนังสือ',
      });
      onRequireMemberLoginForEbook();
      return;
    }

    setReservingCopyId(targetCopyId);
    setReserveFeedback(null);
    try {
      const res = await requestMemberSelfReserve(opacMemberSession.token, {
        ...book,
        ...copy,
        id: targetCopyId,
      });
      if (!res.ok) {
        setReserveFeedback({
          type: 'error',
          message: res.error || 'ไม่สามารถจองหนังสือฉบับนี้ได้',
        });
      } else {
        const holdDays = res.holdMaxDays || holdsSummary.holdMaxDays;
        const successMsg = res.isOnShelf
          ? `จองฉบับนี้สำเร็จ (สิทธิ์เก็บไว้สูงสุด ${holdDays} วัน) — ระบบได้แจ้งเจ้าหน้าที่ให้นำหนังสือออกจากชั้นมาเก็บไว้ให้ท่านแล้ว`
          : `จองฉบับนี้สำเร็จ (สิทธิ์เก็บไว้สูงสุด ${holdDays} วัน)`;
        setReserveFeedback({ type: 'success', message: successMsg });
        showToast(isEn ? 'Reservation confirmed' : 'จองหนังสือสำเร็จ');
        await loadHoldsSummary();
        onReserveSuccess?.();
      }
    } finally {
      setReservingCopyId(null);
    }
  };

  useEffect(() => {
    const handler = () => syncMyListState();
    window.addEventListener(OPAC_MY_LIST_EVENT, handler);
    return () => window.removeEventListener(OPAC_MY_LIST_EVENT, handler);
  }, [syncMyListState]);

  // Sync manualCoverInput if book cover updates via AI enrich
  useEffect(() => {
    const rawCover = typeof book?.cover_image === 'string' ? book.cover_image : '';
    if (rawCover) {
      setCoverFailed(false);
      if (
        !rawCover.includes('images.unsplash.com') &&
        !rawCover.includes('covers.openlibrary.org')
      ) {
        setManualCoverInput(rawCover);
      }
    }
  }, [book?.cover_image]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const copyWithFeedback = (key: string, text: string, msg: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    showToast(msg);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  const copies = useMemo(() => {
    const fallbackBranch =
      String(book?.library_branch || book?.col2 || '').trim() || defaultBranchName;
    const fallbackLoc =
      String(book?.storage_location || book?.category || '').trim() || libraryNameTh;
    const fallbackRt = String(book?.resource_type || '').trim() || 'หนังสือทั่วไป';

    if (Array.isArray(book?.copies_list) && book.copies_list.length > 0) {
      return book.copies_list.map((c: any, idx: number) => ({
        ...c,
        copy_no: Number(c?.copy_no || idx + 1),
        storage_location: String(c?.storage_location || fallbackLoc).trim(),
        library_branch: String(c?.library_branch || fallbackBranch).trim(),
        resource_type: String(c?.resource_type || fallbackRt).trim(),
      }));
    }
    return [
      {
        id: book?.id || 'copy_1',
        accession_no: book?.accession_no || book?.barcode || book?.id || '-',
        barcode: book?.barcode || book?.accession_no || book?.id || '-',
        call_number: book?.call_number || '',
        status: resolveBiblioStatusDescription(book?.status, biblioStatuses),
        storage_location: fallbackLoc,
        library_branch: fallbackBranch,
        resource_type: fallbackRt,
        copy_no: 1,
        max_hold_count: book?.max_hold_count ?? 4,
      },
    ];
  }, [book, biblioStatuses, defaultBranchName, libraryNameTh]);

  const branchOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of copies) {
      const br = String(c.library_branch || defaultBranchName).trim();
      counts.set(br, (counts.get(br) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [copies, defaultBranchName]);

  const filteredCopies = useMemo(() => {
    if (selectedBranch === 'all') return copies;
    return copies.filter(
      (c: any) => String(c.library_branch || defaultBranchName).trim() === selectedBranch
    );
  }, [copies, selectedBranch, defaultBranchName]);

  const groupedCopiesByBranch = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const c of filteredCopies) {
      const br = String(c.library_branch || defaultBranchName).trim();
      if (!map.has(br)) map.set(br, []);
      map.get(br)!.push(c);
    }
    return Array.from(map.entries()).map(([branchName, items]) => ({
      branchName,
      items,
    }));
  }, [filteredCopies, defaultBranchName]);

  const activeCopy = useMemo(
    () => copies.find((c: any) => String(c.id) === String(activeCopyId)) || copies[0],
    [copies, activeCopyId]
  );
  const activeCopyIndex = useMemo(
    () => Math.max(0, copies.findIndex((c: any) => String(c.id) === String(activeCopy?.id))),
    [copies, activeCopy]
  );

  const availableCopiesCount = useMemo(() => {
    return filteredCopies.filter((c: any) => {
      const desc = resolveBiblioStatusDescription(c.status ?? book?.status, biblioStatuses);
      return isAvailableBiblioStatus(desc, biblioStatuses);
    }).length;
  }, [filteredCopies, book?.status, biblioStatuses]);

  const subjects = useMemo(() => getBookSubjects(book), [book, getBookSubjects]);
  const marcTags = useMemo(() => getBookMarcTags(book), [book, getBookMarcTags]);

  const contents505 = useMemo(() => {
    const direct = String(
      book?.note_contents_505 || book?.['505 Contents'] || book?.contents_505 || book?.contents || ''
    ).trim();
    if (direct && direct !== '-') return direct;
    const tag505 = marcTags.find((t) => String(t.tag || '').trim() === '505');
    if (tag505?.content) {
      return String(tag505.content)
        .replace(/^\s*\\?[a-z0-9]\s*/i, '')
        .replace(/\s*\\?[a-z0-9]\s*/gi, ' ')
        .trim();
    }
    return '';
  }, [book, marcTags]);

  const fullCallNumber = useMemo(
    () =>
      formatFullCallNumber(
        { ...book, call_number: activeCopy?.call_number || book?.call_number },
        activeCopyIndex + 1
      ) ||
      activeCopy?.call_number ||
      book?.call_number ||
      '-',
    [book, activeCopy, activeCopyIndex]
  );

  const displayAccNo = formatAccessionNo(
    activeCopy?.accession_no || book?.accession_no || book?.barcode || book?.id
  );

  const detectedVol = extractVolumeFromTitle(book?.title, book?.subtitle, book?.edition);
  const displayVolume = detectedVol !== '-' ? detectedVol : '1';
  const borrowCount = Number(book?.borrow_count || book?.loan_count || 0);

  const physicalDescription = useMemo(() => {
    const parts: string[] = [];
    if (book?.pages) parts.push(`${book.pages} หน้า`);
    const illus = String(book?.illustration || '').trim();
    if (illus && !/^https?:\/\//i.test(illus)) {
      parts.push(illus);
    }
    const dim = String(book?.book_size || book?.dimensions_300c || '').trim();
    if (dim) parts.push(dim);
    if (parts.length === 0) return '-';
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return `${parts[0]} ; ${parts[1]}`;
    return `${parts[0]} : ${parts[1]} ; ${parts[2]}`;
  }, [book?.pages, book?.illustration, book?.book_size, book?.dimensions_300c]);

  const imprintText = useMemo(() => {
    const place = String(book?.publication_place || '').trim();
    const pub = String(book?.publisher || '').trim();
    const year = String(book?.publication_year || '').trim();
    const left = [place, pub].filter(Boolean).join(' : ');
    const full = [left, year].filter(Boolean).join(', ');
    return full || '-';
  }, [book?.publication_place, book?.publisher, book?.publication_year]);

  const coAuthorDisplay = useMemo(() => {
    const parts: string[] = [];
    if (book?.co_authors) parts.push(String(book.co_authors).trim());
    if (book?.writer && book.writer !== book.author) parts.push(String(book.writer).trim());
    if (book?.translator) parts.push(`${String(book.translator).trim()} (ผู้แปล)`);
    return parts.join(', ');
  }, [book?.co_authors, book?.writer, book?.translator, book?.author]);

  // Related Books (top 6 by shared subject, DDC prefix, category, or author)
  const relatedBooks = useMemo(() => {
    const currentId = String(book?.id || '');
    const currentTitle = String(book?.title || '').trim().toLowerCase();
    const currentDdcPrefix = String(book?.ddc || book?.call_number || '')
      .match(/\d{2,3}/)?.[0]
      ?.slice(0, 2);
    const currentCategory = String(book?.category || book?.storage_location || '').trim().toLowerCase();
    const currentAuthor = String(book?.author || '').trim().toLowerCase();
    const subjectSet = new Set(subjects.map((s) => s.toLowerCase()));

    const seenTitles = new Set<string>([currentTitle]);
    const scored: Array<{ item: any; score: number }> = [];

    for (const candidate of allBooks || []) {
      if (!candidate || String(candidate.id || '') === currentId) continue;
      const candTitle = String(candidate.title || '').trim().toLowerCase();
      if (!candTitle || seenTitles.has(candTitle)) continue;

      let score = 0;
      const candSubjects = getBookSubjects(candidate);
      for (const cs of candSubjects) {
        if (subjectSet.has(cs.toLowerCase())) score += 5;
      }
      const candDdc = String(candidate.ddc || candidate.call_number || '')
        .match(/\d{2,3}/)?.[0]
        ?.slice(0, 2);
      if (currentDdcPrefix && candDdc && currentDdcPrefix === candDdc) score += 3;

      const candCat = String(candidate.category || candidate.storage_location || '').trim().toLowerCase();
      if (currentCategory && candCat && currentCategory === candCat) score += 2;

      const candAuthor = String(candidate.author || '').trim().toLowerCase();
      if (currentAuthor && candAuthor && currentAuthor !== '-' && currentAuthor === candAuthor) {
        score += 4;
      }

      if (score > 0) {
        seenTitles.add(candTitle);
        scored.push({ item: candidate, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const picked = scored.slice(0, 6).map((s) => s.item);

    // If fewer than 6 related books matched, backfill cleanly with catalog books
    if (picked.length < 6) {
      for (const candidate of allBooks || []) {
        if (picked.length >= 6) break;
        if (!candidate || String(candidate.id || '') === currentId) continue;
        const candTitle = String(candidate.title || '').trim().toLowerCase();
        if (!candTitle || seenTitles.has(candTitle)) continue;
        seenTitles.add(candTitle);
        picked.push(candidate);
      }
    }
    return picked;
  }, [allBooks, book, subjects, getBookSubjects]);

  const citationText = useMemo(
    () => buildCitationText(book, citationStyle),
    [book, citationStyle]
  );

  const handleToggleBookmarkList = () => {
    const res = toggleOpacMyListItem(book, 'bookmark');
    setIsBookmarkedInMyList(res.savedBookmark);
    setIsFavoriteInMyList(res.savedFavorite);
    setMyListCount(res.isSaved ? 1 : 0);
    showToast(
      res.added
        ? isEn
          ? 'Bookmarked in My List'
          : 'บันทึกเข้าสู่ลิสต์ของฉันแล้ว'
        : isEn
          ? 'Removed bookmark from My List'
          : 'นำออกจากการบันทึกแล้ว'
    );
  };

  const handleToggleMyList = () => {
    const res = toggleOpacMyListItem(book, 'favorite');
    setIsBookmarkedInMyList(res.savedBookmark);
    setIsFavoriteInMyList(res.savedFavorite);
    setMyListCount(res.isSaved ? 1 : 0);
    showToast(
      res.added
        ? isEn
          ? 'Saved to My Resources (My List)'
          : 'บันทึกเข้าสู่ทรัพยากรของฉัน (ลิสต์ของฉัน) แล้ว'
        : isEn
          ? 'Removed from My Resources'
          : 'นำออกจากทรัพยากรของฉันแล้ว'
    );
  };

  const handleExportRecord = () => {
    const text = formatMarcText(book);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bib_${book?.accession_no || book?.barcode || book?.id || 'record'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(isEn ? 'Exported MARC record (.txt)' : 'ส่งออกข้อมูลบรรณานุกรม (.txt) เรียบร้อยแล้ว');
  };

  const handleCopyCardSummary = () => {
    const subjLine = subjects.length > 0 ? `\nหัวเรื่อง: ${subjects.join(', ')}` : '';
    const cardText = [
      `ชื่อเรื่อง: ${book?.title || '-'}${book?.subtitle ? ` : ${book.subtitle}` : ''}`,
      `ผู้แต่ง: ${book?.author || '-'}`,
      `ISBN: ${book?.isbn || '-'}`,
      `เลขเรียกหนังสือ: ${fullCallNumber}`,
      `พิมพลักษณ์: ${imprintText}`,
      `รูปเล่ม: ${physicalDescription}`,
      `สถานที่จัดเก็บ: ${book?.storage_location || libraryNameTh}`,
      contents505 ? `505 สารบัญเนื้อหาในเล่ม: ${contents505}` : '',
      book?.description ? `เรื่องย่อ: ${book.description}` : '',
    ]
      .filter(Boolean)
      .join('\n') + subjLine;

    copyWithFeedback(
      'card_summary',
      cardText,
      isEn ? 'Copied bibliographic info to clipboard' : 'คัดลอกข้อมูลบรรณานุกรมลงคลิปบอร์ดแล้ว'
    );
  };

  const handleShareLink = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}?book=${encodeURIComponent(String(book?.id || ''))}`
        : '';
    if (navigator.share) {
      try {
        await navigator.share({
          title: book?.title || 'OPAC Bibliographic Record',
          text: `${book?.title || ''} — ${book?.author || libraryNameTh}`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy if cancelled
      }
    }
    copyWithFeedback(
      'share_url',
      shareUrl,
      isEn ? 'Share link copied to clipboard' : 'คัดลอกลิงก์หน้าหนังสือเรียบร้อยแล้ว'
    );
  };

  const handleSaveManualCover = async () => {
    const url = manualCoverInput.trim();
    if (!url) {
      setCoverInlineFeedback({
        type: 'error',
        message: isEn ? 'Please enter a valid cover image URL.' : 'โปรดระบุ URL รูปภาพหน้าปกที่ถูกต้อง',
      });
      return;
    }
    setCoverInlineFeedback(null);
    await onUpdateCoverManually(book.id, url);
    setCoverFailed(false);
    setCoverInlineFeedback({
      type: 'success',
      message: isEn ? 'Cover image saved successfully.' : 'บันทึกลิงก์ภาพหน้าปกเรียบร้อยแล้ว',
    });
  };

  const handleSubmitReview = (role: 'librarian' | 'member') => {
    const trimmed = reviewComment.trim();
    if (!trimmed) return;
    const authorName =
      role === 'librarian'
        ? adminStaffName || 'บรรณารักษ์ห้องสมุด'
        : opacMemberSession?.member?.fullName || 'สมาชิกห้องสมุด';
    const entry: BookReviewEntry = {
      id: `rev_${Date.now()}`,
      bookId: bookKey,
      role,
      authorName,
      rating: reviewRating,
      comment: trimmed,
      createdAt: new Date().toISOString(),
    };
    try {
      const existing: BookReviewEntry[] = JSON.parse(localStorage.getItem(REVIEWS_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])];
      localStorage.setItem(REVIEWS_KEY, JSON.stringify(next));
      setReviews((prev) => [entry, ...prev]);
      setReviewComment('');
      setOpenReviewRole(null);
      showToast(isEn ? 'Review published' : 'บันทึกรีวิวเรียบร้อยแล้ว');
    } catch {}
  };

  const librarianReviews = reviews.filter((r) => r.role === 'librarian');
  const memberReviews = reviews.filter((r) => r.role === 'member');
  const showCoverImage = hasValidCoverUrl(book?.cover_image) && !coverFailed;
  const fallbackGradient = getFallbackCoverGradient(String(book?.title || book?.id || 'book'));
  const hasEbook = Boolean(ebookMatch?.summary?.has_ebook);

  return (
    <div className="min-h-[75vh] w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Subtle Top Breadcrumb & Back Bar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{isEn ? 'Back' : 'ย้อนกลับ'}</span>
            </button>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
            <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap shrink-0">
              {isEn ? 'Bibliographic Record' : 'ข้อมูลทางบรรณานุกรมฉบับสมบูรณ์'}
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 hidden md:block" />
            <span className="text-slate-800 dark:text-slate-200 font-medium truncate hidden md:inline">
              {book?.title || '-'}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {book?.resource_type && <span>{book.resource_type}</span>}
            {hasEbook && !isEbookResourceTypeLabel(book?.resource_type) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-teal-700 dark:text-teal-400">
                  {EBOOK_RESOURCE_TYPE_NAME}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700 dark:text-slate-300">{fullCallNumber}</span>
          </div>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold shadow-lg flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Main 2-Column Editorial Catalog Layout (Inspired by Images 1, 2, 3) */}
      <div className="max-w-7xl xl:max-w-[1400px] xl:w-[1400px] xl:ml-[52px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start xl:w-[1240px] xl:-ml-[13px]">
          {/* =================================================================
              LEFT / PRIMARY COLUMN (8 cols)
             ================================================================= */}
          <div className="lg:col-span-8 space-y-8 min-w-0 xl:w-[786px]">
            {/* TOP HERO: Book Cover + Core Bibliographic Definition List */}
            <div className="flex flex-col sm:flex-row gap-6 sm:gap-8 items-start">
              {/* Cover Column (Full-bleed cover with zero white border) */}
              <div className="w-full sm:w-52 shrink-0 space-y-3">
                <div className="relative aspect-[3/4] w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 shadow-sm flex items-center justify-center">
                  {showCoverImage ? (
                    <img
                      src={book.cover_image}
                      alt={book.title || 'หน้าปกหนังสือ'}
                      referrerPolicy="no-referrer"
                      onError={() => setCoverFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div
                      className={`w-full h-full bg-gradient-to-br ${fallbackGradient} p-4 flex flex-col justify-between text-white select-none`}
                    >
                      <div className="text-[10px] tracking-wider uppercase text-white/75 font-mono truncate">
                        {fullCallNumber !== '-' ? fullCallNumber : 'IAB IQRA'}
                      </div>
                      <div className="space-y-1.5 my-auto text-center px-1">
                        <p className="text-sm font-bold leading-snug line-clamp-4">
                          {book?.title || 'ไม่มีชื่อเรื่อง'}
                        </p>
                        {book?.author && book.author !== '-' && (
                          <p className="text-[11px] text-white/80 line-clamp-2">{book.author}</p>
                        )}
                      </div>
                      <div className="text-[10px] text-white/70 text-center truncate border-t border-white/15 pt-2">
                        {book?.publisher || libraryNameTh}
                      </div>
                    </div>
                  )}

                  {/* Cover Zoom Affordance */}
                  {showCoverImage && (
                    <button
                      type="button"
                      onClick={() => setCoverLightboxOpen(true)}
                      title={isEn ? 'Zoom cover image' : 'ขยายดูภาพหน้าปก'}
                      aria-label={isEn ? 'Zoom cover image' : 'ขยายดูภาพหน้าปก'}
                      className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:scale-105 shadow-sm flex items-center justify-center transition-transform cursor-pointer"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Icon-only Action Bar directly below Book Cover with Hover Tooltips */}
                <div className="grid grid-cols-4 gap-2 pt-0.5">
                  <div className="relative group">
                    <button
                      type="button"
                      onClick={handleExportRecord}
                      title={isEn ? 'Export' : 'ส่งออก'}
                      aria-label={isEn ? 'Export' : 'ส่งออก'}
                      className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold whitespace-nowrap shadow-md z-30"
                    >
                      {isEn ? 'Export' : 'ส่งออก'}
                    </span>
                  </div>

                  <div className="relative group">
                    <button
                      type="button"
                      onClick={handleToggleBookmarkList}
                      title={
                        isBookmarkedInMyList
                          ? isEn
                            ? 'Saved'
                            : 'บันทึกแล้ว'
                          : isEn
                            ? 'Save'
                            : 'บันทึก'
                      }
                      aria-label={
                        isBookmarkedInMyList
                          ? isEn
                            ? 'Saved'
                            : 'บันทึกแล้ว'
                          : isEn
                            ? 'Save'
                            : 'บันทึก'
                      }
                      className={`w-full h-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                        isBookmarkedInMyList
                          ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Bookmark
                        className={`w-4 h-4 ${isBookmarkedInMyList ? 'fill-current' : ''}`}
                      />
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold whitespace-nowrap shadow-md z-30"
                    >
                      {isBookmarkedInMyList
                        ? isEn
                          ? 'Saved'
                          : 'บันทึกแล้ว'
                        : isEn
                          ? 'Save'
                          : 'บันทึก'}
                    </span>
                  </div>

                  <div className="relative group">
                    <button
                      type="button"
                      onClick={handleToggleMyList}
                      title={isEn ? 'My Resources' : 'ทรัพยากรของฉัน'}
                      aria-label={isEn ? 'My Resources' : 'ทรัพยากรของฉัน'}
                      className={`w-full h-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                        isFavoriteInMyList
                          ? 'border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${isFavoriteInMyList ? 'fill-current' : ''}`}
                      />
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold whitespace-nowrap shadow-md z-30"
                    >
                      {isEn ? 'My Resources' : 'ทรัพยากรของฉัน'}
                    </span>
                  </div>

                  <div className="relative group">
                    <button
                      type="button"
                      onClick={handleShareLink}
                      title={isEn ? 'Share' : 'แชร์'}
                      aria-label={isEn ? 'Share' : 'แชร์'}
                      className="w-full h-10 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <span
                      role="tooltip"
                      className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-semibold whitespace-nowrap shadow-md z-30"
                    >
                      {isEn ? 'Share' : 'แชร์'}
                    </span>
                  </div>
                </div>

                {/* PRESERVED: 🌐 AI ดึงปกจริงจากเน็ต + วางลิงก์ภาพหน้าปกเอง */}
                {canManageCover && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onEnrichCover(book.id)}
                      disabled={enrichingBookId === book.id}
                      className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles
                        className={`h-3.5 w-3.5 shrink-0 ${
                          enrichingBookId === book.id ? 'animate-spin text-amber-300' : ''
                        }`}
                      />
                      <span className="truncate">
                        {enrichingBookId === book.id
                          ? 'กำลังค้นหาปก...'
                          : '🌐 AI ดึงปกจริงจากเน็ต'}
                      </span>
                    </button>

                    <div className="w-full space-y-1.5 bg-slate-50 dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                      <label
                        htmlFor="opac-detail-manual-cover-url"
                        className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold block"
                      >
                        วางลิงก์ภาพหน้าปกเอง:
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          id="opac-detail-manual-cover-url"
                          type="url"
                          value={manualCoverInput}
                          onChange={(e) => setManualCoverInput(e.target.value)}
                          placeholder="https://..."
                          className="flex-1 min-w-0 text-[11px] px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={isSavingCover}
                          onClick={handleSaveManualCover}
                          className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {isSavingCover ? 'บันทึก...' : 'บันทึก'}
                        </button>
                      </div>
                      {coverInlineFeedback && (
                        <p
                          className={`text-[11px] leading-snug ${
                            coverInlineFeedback.type === 'success'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {coverInlineFeedback.message}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Bibliographic Core Info Column */}
              <div className="flex-1 min-w-0 space-y-5">
                {/* Title & Subtitle */}
                <div className="space-y-1.5">
                  <div className="flex items-start gap-2.5">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                      style={{
                        backgroundColor: `${resolvedAccent}15`,
                        color: resolvedAccent,
                      }}
                    >
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 leading-snug [text-wrap:balance]">
                        {book?.title || '-'}
                        {book?.author && book.author !== '-' ? ` / ${book.author}` : ''}
                      </h1>
                      {book?.subtitle && (
                        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                          {book.subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Clean Hairline Definition Table (Matching Images 1 & 2) */}
                <dl className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-b border-slate-200 dark:border-slate-800 text-sm">
                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {isEn ? 'Author' : 'ผู้แต่ง'}
                    </dt>
                    <dd className="sm:col-span-9 text-slate-900 dark:text-slate-100 font-medium">
                      {book?.author && book.author !== '-' && onSearchAuthor ? (
                        <button
                          type="button"
                          onClick={() => onSearchAuthor(book.author)}
                          className="text-left hover:underline cursor-pointer"
                          style={{ color: resolvedAccent }}
                        >
                          {book.author}
                        </button>
                      ) : (
                        book?.author || '-'
                      )}
                    </dd>
                  </div>

                  {coAuthorDisplay && (
                    <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                      <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                        {isEn ? 'Contributors' : 'ผู้แต่งร่วม / ผู้แปล'}
                      </dt>
                      <dd className="sm:col-span-9 text-slate-800 dark:text-slate-200">
                        {coAuthorDisplay}
                      </dd>
                    </div>
                  )}

                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      ISBN
                    </dt>
                    <dd className="sm:col-span-9 text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {book?.isbn || '-'}
                    </dd>
                  </div>

                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {isEn ? 'Call Number' : 'เลขเรียกหนังสือ'}
                    </dt>
                    <dd className="sm:col-span-9 text-slate-900 dark:text-slate-100 font-mono font-semibold tabular-nums">
                      {fullCallNumber}
                      {book?.ddc && (
                        <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                          (DDC {book.ddc}
                          {extractBookCutter(book) ? ` · ${extractBookCutter(book)}` : ''})
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {isEn ? 'Imprint' : 'สำนักพิมพ์'}
                    </dt>
                    <dd className="sm:col-span-9 text-slate-800 dark:text-slate-200">
                      {imprintText}
                    </dd>
                  </div>

                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {isEn ? 'Format' : 'รูปเล่ม'}
                    </dt>
                    <dd className="sm:col-span-9 text-slate-800 dark:text-slate-200">
                      {physicalDescription}
                    </dd>
                  </div>

                  <div className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4">
                    <dt className="sm:col-span-3 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {isEn ? 'Location' : 'สถานที่จัดเก็บ'}
                    </dt>
                    <dd className="sm:col-span-9 text-slate-800 dark:text-slate-200">
                      {book?.storage_location || libraryNameTh}
                    </dd>
                  </div>
                </dl>

                {/* COMPACT E-BOOK ACTION BUTTONS (Directly under สถานที่จัดเก็บ, before APA/CHICAGO/MLA — Image 3 style) */}
                {ebookMatch && ebookMatch.summary.has_ebook && (() => {
                  const { ebookBookId, summary } = ebookMatch;
                  const activeEbookLoan = opacMemberSession
                    ? memberEbookLoans.find(
                        (l) => l.book_id === ebookBookId && l.status === 'active'
                      )
                    : null;
                  const isBusy = ebookActionLoadingBookId === ebookBookId;
                  const activeBorrowersCount = Number(summary.active_borrowers_count || 0);
                  const maxConcurrentBorrowers = Number(summary.max_concurrent_borrowers || 10);
                  const isQuotaFull = !activeEbookLoan && activeBorrowersCount >= maxConcurrentBorrowers;

                  return (
                    <div className="pt-4 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-3">
                        {/* Sample / Preview Button (ตัวอย่าง) */}
                        <button
                          type="button"
                          onClick={() => setEbookSamplePreviewOpen(true)}
                          className="px-7 py-2.5 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer whitespace-nowrap"
                        >
                          {isEn ? 'Preview' : 'ตัวอย่าง'}
                        </button>

                        {activeEbookLoan ? (
                          <>
                            {/* Already Borrowed -> Green Read Button (อ่าน) */}
                            <button
                              type="button"
                              onClick={() =>
                                onOpenEbookReader({
                                  bookId: ebookBookId,
                                  title: book.title,
                                  author: book.author,
                                  dueDate: activeEbookLoan.due_date,
                                })
                              }
                              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
                            >
                              <BookOpen className="w-4 h-4" />
                              <span>{isEn ? 'Read' : 'อ่าน'}</span>
                            </button>

                            {/* Red Return Button (คืน) */}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onReturnEbook(ebookBookId)}
                              className="inline-flex items-center justify-center gap-1.5 px-6 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-xs transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              {isBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <RotateCcw className="w-4 h-4" />
                              )}
                              <span>{isBusy ? (isEn ? 'Returning...' : 'กำลังคืน...') : isEn ? 'Return' : 'คืน'}</span>
                            </button>
                          </>
                        ) : isQuotaFull ? (
                          /* Quota Full -> Grey Disabled Button (รอคิวยืม) */
                          <button
                            type="button"
                            disabled
                            className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-sm font-bold cursor-not-allowed whitespace-nowrap"
                          >
                            <span>{isEn ? 'Waitlist' : 'รอคิวยืม'}</span>
                          </button>
                        ) : (
                          /* Available to Borrow -> Green Button (ยืม E-book) with Confirmation Popup */
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (!opacMemberSession?.token) {
                                onRequireMemberLoginForEbook();
                                return;
                              }
                              setPendingEbookBorrow({
                                ebookBookId,
                                title: String(book?.title || ''),
                                author: String(book?.author || ''),
                                loanDays: Number(summary.loan_days || 7),
                                coverImage:
                                  typeof book?.cover_image === 'string'
                                    ? book.cover_image
                                    : undefined,
                              });
                            }}
                            className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {isBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <BookOpen className="w-4 h-4" />
                            )}
                            <span>
                              {isBusy
                                ? isEn
                                  ? 'Borrowing...'
                                  : 'กำลังยืม...'
                                : isEn
                                  ? 'Borrow E-book'
                                  : 'ยืม E-book'}
                            </span>
                          </button>
                        )}
                      </div>

                      {ebookActionFeedback && (
                        <div
                          className={`flex items-center gap-2 text-xs rounded-xl px-3.5 py-2 border ${
                            ebookActionFeedback.type === 'success'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {ebookActionFeedback.type === 'success' ? (
                            <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{ebookActionFeedback.message}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* CITATION GENERATOR (Matching Image 3: APA / CHICAGO / MLA) */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'apa', label: 'APA' },
                      { id: 'chicago', label: 'CHICAGO' },
                      { id: 'mla', label: 'MLA' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCitationStyle(tab.id)}
                      className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        citationStyle === tab.id
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                      style={
                        citationStyle === tab.id
                          ? { borderColor: resolvedAccent, color: resolvedAccent }
                          : undefined
                      }
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyWithFeedback(
                      'citation',
                      citationText,
                      isEn
                        ? `Copied ${citationStyle.toUpperCase()} citation`
                        : `คัดลอกบรรณานุกรมรูปแบบ ${citationStyle.toUpperCase()} แล้ว`
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1.5 px-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'citation' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{isEn ? 'Copy Citation' : 'คัดลอกอ้างอิง'}</span>
                </button>
              </div>
              <div className="p-4 text-sm text-slate-700 dark:text-slate-200 leading-relaxed select-text">
                {citationText}
              </div>
            </div>

            {/* ABSTRACT / SUMMARY (เรื่องย่อ) */}
            <section className="space-y-2">
              <h2 className="!text-[19px] font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Summary / Abstract' : 'เรื่องย่อ / สาระสังเขป'}
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-prose">
                {book?.description?.trim()
                  ? book.description
                  : isEn
                    ? 'No summary available for this bibliographic record.'
                    : 'หนังสือเล่มนี้เป็นทรัพยากรสารสนเทศในระบบห้องสมุดที่พร้อมให้บริการสำหรับการสืบค้นและเรียนรู้'}
              </p>
            </section>

            {/* TAG 505 CONTENTS NOTE (สารบัญเนื้อหาในเล่ม) */}
            {contents505 && (
              <section className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <span>{isEn ? 'Table of Contents (Tag 505)' : '505 สารบัญเนื้อหาในเล่ม'}</span>
                </h2>
                {contents505.includes('--') || contents505.includes('\n') ? (
                  <ul className="space-y-1 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-prose list-disc pl-5">
                    {contents505
                      .split(/\s*--\s*|\r?\n/)
                      .map((part) => part.trim())
                      .filter(Boolean)
                      .map((part, idx) => (
                        <li key={`c505_${idx}`}>{part}</li>
                      ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-prose whitespace-pre-line">
                    {contents505}
                  </p>
                )}
              </section>
            )}

            {/* MARC RECORD & DETAILED BIBLIOGRAPHY SWITCHER BAR (Matching Images 2 & 3) */}
            <section className="space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveDetailPanel((prev) => (prev === 'detailed' ? 'none' : 'detailed'))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeDetailPanel === 'detailed'
                        ? 'text-white border-transparent'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                    style={
                      activeDetailPanel === 'detailed'
                        ? { backgroundColor: resolvedAccent }
                        : undefined
                    }
                  >
                    <FileText className="w-4 h-4" />
                    <span>
                      {isEn ? 'Detailed Bibliography' : 'ข้อมูลบรรณานุกรมอย่างละเอียด'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveDetailPanel((prev) => (prev === 'marc' ? 'none' : 'marc'))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeDetailPanel === 'marc'
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                    }`}
                  >
                    <Database className="w-4 h-4" />
                    <span>MARC Record</span>
                  </button>
                </div>

                {/* Inline Quantitative Stats Strip (Matching Image 2) */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {borrowCount}
                    </span>
                    <span>{isEn ? 'Borrowed' : 'ถูกยืม'}</span>
                  </div>
                  <span className="h-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {viewCount}
                    </span>
                    <span>{isEn ? 'OPAC Views' : 'ดูบน WEB OPAC'}</span>
                  </div>
                  <span className="h-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {myListCount}
                    </span>
                    <span>{isEn ? 'My List' : 'บันทึก MY LIST'}</span>
                  </div>
                </div>
              </div>

              {/* EXPANDED PANEL A: ข้อมูลบรรณานุกรมอย่างละเอียด (Full Bibliographic Card + Accession Info) */}
              {activeDetailPanel === 'detailed' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        บัตรรายการข้อมูลบรรณานุกรมฉบับสมบูรณ์
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        เลขทะเบียน {displayAccNo} · ฉบับที่ {activeCopyIndex + 1}/{copies.length} · เล่ม {displayVolume}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyCardSummary}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>คัดลอกตาราง</span>
                    </button>
                  </div>

                  {/* Quick Accession Summary Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block">เลขทะเบียน</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {displayAccNo}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block">เลขเรียกหนังสือ</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {fullCallNumber}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block">ปีที่พิมพ์</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {book?.publication_year || '-'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-slate-500 dark:text-slate-400 block">เล่ม / ฉบับ</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        เล่ม {displayVolume} · ฉ.{activeCopyIndex + 1}/{copies.length}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 col-span-2 sm:col-span-1">
                      <span className="text-slate-500 dark:text-slate-400 block">ราคา</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {book?.price ? `${book.price} บาท` : '-'}
                      </span>
                    </div>
                  </div>

                  {/* Full Bibliographic Table */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-xs sm:text-sm border-collapse">
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {[
                          { label: 'ISBN', value: book?.isbn || '-', mono: true },
                          { label: 'เลขเรียกหนังสือ', value: fullCallNumber, mono: true },
                          { label: 'DDC / เลขคัตเตอร์', value: `${book?.ddc || '-'} / ${extractBookCutter(book) || '-'}`, mono: true },
                          { label: 'ผู้แต่งหลัก', value: book?.author || '-' },
                          { label: 'ชื่อเรื่อง', value: `${book?.title || '-'}${book?.subtitle ? ` : ${book.subtitle}` : ''}` },
                          { label: 'พิมพลักษณ์', value: imprintText },
                          { label: 'ลักษณะทางกายภาพ', value: physicalDescription },
                          { label: 'รายการเพิ่มผู้แต่ง', value: coAuthorDisplay || '-' },
                          { label: 'วันที่ลงทะเบียน', value: book?.date_added || '-' },
                          { label: 'สถานที่จัดเก็บ', value: book?.storage_location || libraryNameTh },
                          ...(contents505 ? [{ label: '505 สารบัญเนื้อหาในเล่ม', value: contents505 }] : []),
                        ].map((row) => (
                          <tr key={row.label}>
                            <td className="w-36 sm:w-44 py-2.5 px-4 font-semibold text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-800/50 align-top">
                              {row.label}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-slate-900 dark:text-slate-100 ${
                                row.mono ? 'font-mono tabular-nums' : ''
                              }`}
                            >
                              {row.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* EXPANDED PANEL B: MARC 21 RECORD */}
              {activeDetailPanel === 'marc' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <Database className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        MARC 21 Bibliographic Record
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          copyWithFeedback(
                            'marc',
                            formatMarcText(book),
                            'คัดลอกข้อมูล MARC 21 แล้ว'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedKey === 'marc' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>คัดลอก MARC</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportRecord}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        <span>ดาวน์โหลด (.txt)</span>
                      </button>
                    </div>
                  </div>

                  {/* Fixed-Length Control Fields */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[540px]">
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        <tr>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2 w-24">
                            Rec.Status
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100">n</td>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2 w-24">
                            Language
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100">
                            {(book?.language || '').toLowerCase().includes('eng')
                              ? 'eng'
                              : (book?.language || '').toLowerCase().includes('ไทย') ||
                                  (book?.language || '').toLowerCase().includes('tha')
                                ? 'tha'
                                : book?.language || 'tha'}
                          </td>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2 w-24">
                            Entry Date
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                            {book?.date_added ||
                              (book?.created_at
                                ? String(book.created_at).slice(0, 10).replace(/-/g, '/')
                                : '-')}
                          </td>
                        </tr>
                        <tr>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2">
                            Rec.Type
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100">a</td>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2">
                            Pub Ctry.
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100">
                            {String(book?.publication_place || '').includes('กรุงเทพ') ||
                            String(book?.publication_place || '').includes('ไทย')
                              ? 'tha'
                              : book?.publication_place || '-'}
                          </td>
                          <td className="bg-slate-100 dark:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 p-2">
                            Date1
                          </td>
                          <td className="p-2 font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                            {book?.publication_year || '-'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Variable Tags Table */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs font-mono border-collapse min-w-[520px]">
                      <thead>
                        <tr className="bg-slate-900 dark:bg-slate-800 text-white">
                          <th className="py-2.5 px-3 text-left w-16">Tag</th>
                          <th className="py-2.5 px-2 text-center w-14">Ind</th>
                          <th className="py-2.5 px-4 text-left">Content</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {marcTags.map((item, idx) => (
                          <tr
                            key={`${item.tag}_${idx}`}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          >
                            <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100 align-top">
                              {item.tag}
                            </td>
                            <td className="py-2 px-2 text-center text-slate-500 dark:text-slate-400 align-top">
                              {item.ind}
                            </td>
                            <td className="py-2 px-4 text-slate-800 dark:text-slate-200 leading-relaxed break-words align-top">
                              {item.content}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* SUBJECT HEADINGS (หัวเรื่อง — Placed directly above Related Books) */}
            {subjects.length > 0 && (
              <section className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span className="!text-[18px]">{isEn ? 'Subjects' : 'หัวเรื่อง'}</span>
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {subjects.map((subj, idx) => (
                    <button
                      key={`subj_${idx}`}
                      type="button"
                      onClick={() => onSearchSubject(subj)}
                      title={`สืบค้นหนังสือหัวเรื่อง "${subj}"`}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-400 dark:hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {subj}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* RELATED BOOKS SHELF (หนังสือที่เกี่ยวข้อง) */}
            {relatedBooks.length > 0 && (
              <section className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <h2 className="!text-[19px] font-bold text-slate-900 dark:text-slate-100">
                    {isEn ? 'Related Books' : 'หนังสือที่เกี่ยวข้อง'}
                  </h2>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3.5">
                  {relatedBooks.map((rel) => {
                    const relHasCover = hasValidCoverUrl(rel?.cover_image);
                    const relGradient = getFallbackCoverGradient(
                      String(rel?.title || rel?.id || 'rel')
                    );
                    return (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onOpenRelatedBook(rel)}
                        className="group text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl"
                      >
                        <div className="w-full aspect-[3/4] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 shadow-2xs transition-transform duration-200 group-hover:-translate-y-0.5">
                          {relHasCover ? (
                            <img
                              src={rel.cover_image}
                              alt={rel.title || 'ปกหนังสือ'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div
                              className={`w-full h-full bg-gradient-to-br ${relGradient} p-2.5 flex items-center justify-center text-center`}
                            >
                              <span className="text-[11px] font-semibold text-white leading-snug line-clamp-4">
                                {rel.title}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="space-y-0.5 px-0.5">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug group-hover:underline">
                            {rel.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {rel.author || '-'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* LIBRARIAN REVIEWS & MEMBER REVIEWS (บรรณารักษ์รีวิว & สมาชิกรีวิว — Matching Image 1) */}
            <div className="space-y-6 pt-2">
              {/* Librarian Reviews */}
              <section className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <span className="!text-[17px]">{isEn ? 'Librarian Reviews' : 'บรรณารักษ์รีวิว'}</span>
                  </h2>
                  {canManageCover && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenReviewRole((prev) => (prev === 'librarian' ? null : 'librarian'))
                      }
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {openReviewRole === 'librarian' ? 'ยกเลิก' : '+ เขียนรีวิวบรรณารักษ์'}
                    </button>
                  )}
                </div>

                {openReviewRole === 'librarian' && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-3">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setReviewRating(n)}
                          className="p-0.5 cursor-pointer"
                          aria-label={`ให้ ${n} ดาว`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              n <= reviewRating
                                ? 'text-amber-500 fill-amber-500'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="เขียนคำแนะนำหรือรีวิวหนังสือเล่มนี้จากบรรณารักษ์..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleSubmitReview('librarian')}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: resolvedAccent }}
                      >
                        บันทึกรีวิว
                      </button>
                    </div>
                  </div>
                )}

                {librarianReviews.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 py-8 px-4 text-center space-y-2">
                    <MessageSquare className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {isEn ? 'No librarian reviews yet' : 'ยังไม่มีรีวิวจากบรรณารักษ์'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {librarianReviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {rev.authorName}
                          </span>
                          <div className="flex items-center gap-0.5 text-amber-500">
                            {Array.from({ length: rev.rating }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {rev.comment}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Member Reviews */}
              <section className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Users className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <span className="!text-[17px]">{isEn ? 'Member Reviews' : 'สมาชิกรีวิว'}</span>
                  </h2>
                  {opacMemberSession && (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenReviewRole((prev) => (prev === 'member' ? null : 'member'))
                      }
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {openReviewRole === 'member' ? 'ยกเลิก' : '+ เขียนรีวิวสมาชิก'}
                    </button>
                  )}
                </div>

                {openReviewRole === 'member' && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-3">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setReviewRating(n)}
                          className="p-0.5 cursor-pointer"
                          aria-label={`ให้ ${n} ดาว`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              n <= reviewRating
                                ? 'text-amber-500 fill-amber-500'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="แบ่งปันความคิดเห็นหลังอ่านหนังสือเล่มนี้..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleSubmitReview('member')}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: resolvedAccent }}
                      >
                        ส่งรีวิว
                      </button>
                    </div>
                  </div>
                )}

                {memberReviews.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 py-8 px-4 text-center space-y-2">
                    <Users className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" />
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      {isEn ? 'No member reviews yet' : 'ยังไม่มีรีวิวจากสมาชิก'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {memberReviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {rev.authorName}
                          </span>
                          <div className="flex items-center gap-0.5 text-amber-500">
                            {Array.from({ length: rev.rating }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-current" />
                            ))}
                          </div>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {rev.comment}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>

          {/* =================================================================
              RIGHT STICKY SIDEBAR COLUMN (4 cols): รายการตัวเล่ม (Items)
              Matching Images 1 & 2 (Card Spine View + Table View Switcher)
             ================================================================= */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4 min-w-0">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden xl:w-[474px] xl:pt-0 xl:-ml-[32px] xl:h-[385px] xl:overflow-y-auto">
              {/* Header + Card/Table Toggle (Matching Image 2) */}
              <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <BookMarked className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="!text-[18px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      {isEn ? 'Items' : 'รายการตัวเล่ม (Items)'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {copies.length} {isEn ? 'copy(ies)' : 'ฉบับ'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setItemsViewMode('card')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      itemsViewMode === 'card'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Card' : 'การ์ด'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemsViewMode('table')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      itemsViewMode === 'table'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Table' : 'ตาราง'}</span>
                  </button>
                </div>
              </div>

              {/* Availability Status Summary Banner + Policy + Branch Selector */}
              <div className="px-4 pt-4 space-y-3">
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
                    availableCopiesCount > 0
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70'
                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {availableCopiesCount > 0 ? (
                      <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    <span className="tabular-nums truncate">
                      {availableCopiesCount > 0
                        ? isEn
                          ? `${availableCopiesCount} of ${filteredCopies.length} available on shelf`
                          : `พร้อมให้บริการ ${availableCopiesCount} ฉบับ`
                        : isEn
                          ? 'All copies are currently checked out'
                          : 'ขณะนี้ตัวเล่มทั้งหมดกำลังถูกยืม'}
                    </span>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-medium opacity-90 shrink-0 tabular-nums"
                    title="ระยะเวลาสูงสุดในการจอง (ตั้งค่าจากงานดูแลระบบ)"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>{isEn ? `Max ${holdsSummary.holdMaxDays}d` : `จองสูงสุด ${holdsSummary.holdMaxDays} วัน`}</span>
                  </span>
                </div>

                {opacMemberSession && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>{isEn ? 'Your reservation quota' : 'สิทธิ์การจองของคุณ'}</span>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {holdsSummary.myHolds.length} / {getMemberMaxReservationsForBook(holdsSummary, book)}{' '}
                      {isEn ? 'items' : 'เล่ม'}
                    </span>
                  </div>
                )}

                {reserveFeedback && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-xs font-medium flex items-start justify-between gap-2 border ${
                      reserveFeedback.type === 'success'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <span className="leading-relaxed">{reserveFeedback.message}</span>
                    <button
                      type="button"
                      onClick={() => setReserveFeedback(null)}
                      className="text-current opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
                      aria-label="ปิดข้อความแจ้งเตือน"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Branch Selector Dropdown (เลือกสาขา) */}
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                  <select
                    aria-label={isEn ? 'Select library branch' : 'เลือกสาขาห้องสมุด'}
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
                  >
                    <option value="all">
                      {isEn ? `All Branches (${copies.length})` : `ทุกสาขา (${copies.length})`}
                    </option>
                    {branchOptions.map((br) => (
                      <option key={br.name} value={br.name}>
                        {br.name} ({br.count})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Items List Body */}
              <div className="p-4 space-y-4 max-h-[560px] overflow-y-auto">
                {itemsViewMode === 'card' ? (
                  groupedCopiesByBranch.map((group) => (
                    <div key={group.branchName} className="space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                        <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span className="truncate">{group.branchName}</span>
                        <span className="text-slate-400 font-normal tabular-nums shrink-0">
                          ({group.items.length})
                        </span>
                      </div>

                      {group.items.map((copy: any, idx: number) => {
                        const copyNumber = Number(copy.copy_no || idx + 1);
                        const copyStatusDesc = resolveBiblioStatusDescription(
                          copy.status ?? book?.status,
                          biblioStatuses
                        );
                        const isAvail = isAvailableBiblioStatus(copyStatusDesc, biblioStatuses);
                        const copyStorageLoc =
                          String(copy.storage_location || book?.storage_location || libraryNameTh).trim();
                        const copyBarcode = formatAccessionNo(
                          copy.barcode || copy.accession_no || book?.accession_no || book?.id
                        );
                        const spineLines = buildSpineCallLines(book, copy, copyNumber);
                        const stripeMeta = resolveStorageStripeColors(
                          copyStorageLoc,
                          copy.call_number || book?.call_number || '',
                          storageLocations
                        );
                        const isSelected = String(activeCopy?.id) === String(copy.id);

                        const targetCopyId = String(copy.id || book?.id || '');
                        const copyMaxHolds = Math.max(0, Number(copy.max_hold_count ?? book?.max_hold_count ?? 4));
                        const copyHoldCount = getCopyActiveHoldCount(holdsSummary, copy);
                        const alreadyReservedByMe = isCopyReservedByCurrentMember(holdsSummary, copy);
                        const memberMaxRes = getMemberMaxReservationsForBook(holdsSummary, {
                          ...book,
                          resource_type: copy.resource_type || book?.resource_type,
                        });
                        const memberQuotaFull =
                          Boolean(opacMemberSession) &&
                          memberMaxRes > 0 &&
                          holdsSummary.myHolds.length >= memberMaxRes;
                        const queueFull = copyMaxHolds > 0 && copyHoldCount >= copyMaxHolds;
                        const holdNotAllowed = copyMaxHolds <= 0 || (Boolean(opacMemberSession) && memberMaxRes <= 0);
                        const isReservingThis = reservingCopyId === targetCopyId;
                        const canClickReserve =
                          !alreadyReservedByMe && !holdNotAllowed && !queueFull && !memberQuotaFull && !isReservingThis;

                        return (
                          <div
                            key={copy.id || `${group.branchName}_${idx}`}
                            onClick={() => setActiveCopyId(String(copy.id || idx))}
                            className={`rounded-xl border overflow-hidden flex transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-sky-400 dark:border-sky-600 bg-sky-50/30 dark:bg-sky-950/20'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            {/* Spine Call-Number Block with Storage-Location Color Stripes */}
                            <div className="w-[84px] shrink-0 bg-slate-100 dark:bg-slate-800/90 border-r border-slate-200 dark:border-slate-700 flex flex-col items-center justify-between py-2.5 px-1.5 text-center gap-2">
                              {!stripeMeta.noColor && stripeMeta.color1 ? (
                                <div
                                  className="w-full space-y-1"
                                  title={`แถบสีสถานที่จัดเก็บ: ${copyStorageLoc}`}
                                >
                                  <div
                                    className="h-2.5 w-full rounded-xs border border-black/10"
                                    style={{ backgroundColor: stripeMeta.color1 }}
                                  />
                                  {stripeMeta.hasColor2 && stripeMeta.color2 && (
                                    <div
                                      className="h-2.5 w-full rounded-xs border border-black/10"
                                      style={{ backgroundColor: stripeMeta.color2 }}
                                    />
                                  )}
                                </div>
                              ) : (
                                <div className="w-full h-1.5 rounded-xs bg-slate-200 dark:bg-slate-700" />
                              )}

                              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-1.5 w-full space-y-0.5">
                                {spineLines.map((line, lIdx) => (
                                  <div
                                    key={lIdx}
                                    className={`font-mono text-[10px] leading-tight break-words tabular-nums ${
                                      lIdx <= 1
                                        ? 'font-bold text-slate-900 dark:text-slate-100'
                                        : 'font-semibold text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {line}
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Item Details Block */}
                            <div className="flex-1 p-3 min-w-0 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 truncate tabular-nums">
                                  <span className="text-slate-400 font-sans font-normal mr-1">
                                    บาร์โค้ด:
                                  </span>
                                  {copyBarcode}
                                </div>
                                <span
                                  className={`text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 ${
                                    isAvail
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-rose-700 dark:text-rose-400'
                                  }`}
                                >
                                  {isAvail ? (
                                    <CheckCircle className="w-3.5 h-3.5" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copyStatusDesc}</span>
                                </span>
                              </div>

                              <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                                <div className="flex items-center gap-1.5 truncate">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{copyStorageLoc}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                                  <span className="truncate">
                                    {copy.resource_type || book?.resource_type || 'หนังสือทั่วไป'}
                                  </span>
                                  <span className="font-mono tabular-nums shrink-0 text-slate-700 dark:text-slate-300">
                                    ฉบับที่ {copyNumber}
                                  </span>
                                </div>
                              </div>

                              {/* Policy-enforced Reserve Footer */}
                              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                <span
                                  className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums"
                                  title={`จำนวนที่จองได้สูงสุดสำหรับตัวเล่มนี้: ${copyMaxHolds} คิว`}
                                >
                                  {copyMaxHolds > 0
                                    ? isEn
                                      ? `Holds: ${copyHoldCount}/${copyMaxHolds}`
                                      : `คิวจอง ${copyHoldCount}/${copyMaxHolds}`
                                    : isEn
                                      ? 'No holds'
                                      : 'ไม่เปิดจอง'}
                                </span>

                                {alreadyReservedByMe ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold whitespace-nowrap">
                                    <BookmarkCheck className="w-3.5 h-3.5" />
                                    <span>{isEn ? 'Reserved' : 'จองแล้ว'}</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canClickReserve}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleReserveCopy(copy);
                                    }}
                                    title={
                                      holdNotAllowed
                                        ? 'รายการนี้ไม่เปิดให้จอง'
                                        : queueFull
                                          ? `คิวจองเต็มแล้ว (${copyHoldCount}/${copyMaxHolds})`
                                          : memberQuotaFull
                                            ? `คุณจองครบสิทธิ์สูงสุดแล้ว (${holdsSummary.myHolds.length}/${memberMaxRes} เล่ม)`
                                            : isAvail
                                              ? 'จองฉบับนี้ (เจ้าหน้าที่จะได้รับแจ้งให้นำหนังสือออกจากชั้นมาเก็บไว้ให้)'
                                              : 'เข้าคิวจองฉบับนี้'
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                                      canClickReserve
                                        ? 'bg-[#EA580C] hover:bg-[#C2410C] text-white shadow-xs cursor-pointer'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed'
                                    }`}
                                  >
                                    {isReservingThis ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <BookmarkPlus className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {isReservingThis
                                        ? isEn
                                          ? 'Reserving...'
                                          : 'กำลังจอง...'
                                        : holdNotAllowed
                                          ? isEn
                                            ? 'Unavailable'
                                            : 'ไม่เปิดจอง'
                                          : queueFull
                                            ? isEn
                                              ? 'Queue Full'
                                              : 'คิวจองเต็ม'
                                            : memberQuotaFull
                                              ? isEn
                                                ? 'Quota Full'
                                                : 'ครบสิทธิ์จอง'
                                              : isEn
                                                ? 'Reserve'
                                                : 'จอง'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))
                ) : (
                  /* Table View inside Sidebar — 6 Data Columns + Reserve Action */
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-xs text-left border-collapse min-w-[620px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">เลขเรียกหนังสือ</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">สถานที่จัดเก็บ</th>
                          <th className="py-2 px-2 font-semibold text-center whitespace-nowrap">ฉบับที่</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">บาร์โค้ด</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">สาขา</th>
                          <th className="py-2 px-2.5 font-semibold whitespace-nowrap">สถานะ</th>
                          <th className="py-2 px-2.5 font-semibold text-center whitespace-nowrap">จอง</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredCopies.map((copy: any, idx: number) => {
                          const copyNumber = Number(copy.copy_no || idx + 1);
                          const copyStatusDesc = resolveBiblioStatusDescription(
                            copy.status ?? book?.status,
                            biblioStatuses
                          );
                          const isAvail = isAvailableBiblioStatus(copyStatusDesc, biblioStatuses);
                          const copyBarcode = formatAccessionNo(
                            copy.barcode || copy.accession_no || book?.accession_no || book?.id
                          );
                          const copyCallText =
                            buildSpineCallLines(book, copy, copyNumber).join(' ') ||
                            copy.call_number ||
                            book?.call_number ||
                            '-';

                          const targetCopyId = String(copy.id || book?.id || '');
                          const copyMaxHolds = Math.max(0, Number(copy.max_hold_count ?? book?.max_hold_count ?? 4));
                          const copyHoldCount = getCopyActiveHoldCount(holdsSummary, copy);
                          const alreadyReservedByMe = isCopyReservedByCurrentMember(holdsSummary, copy);
                          const memberMaxRes = getMemberMaxReservationsForBook(holdsSummary, {
                            ...book,
                            resource_type: copy.resource_type || book?.resource_type,
                          });
                          const memberQuotaFull =
                            Boolean(opacMemberSession) &&
                            memberMaxRes > 0 &&
                            holdsSummary.myHolds.length >= memberMaxRes;
                          const queueFull = copyMaxHolds > 0 && copyHoldCount >= copyMaxHolds;
                          const holdNotAllowed = copyMaxHolds <= 0 || (Boolean(opacMemberSession) && memberMaxRes <= 0);
                          const isReservingThis = reservingCopyId === targetCopyId;
                          const canClickReserve =
                            !alreadyReservedByMe && !holdNotAllowed && !queueFull && !memberQuotaFull && !isReservingThis;

                          return (
                            <tr
                              key={copy.id || idx}
                              onClick={() => setActiveCopyId(String(copy.id || idx))}
                              className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                                String(activeCopy?.id) === String(copy.id)
                                  ? 'bg-sky-50/50 dark:bg-sky-950/30'
                                  : ''
                              }`}
                            >
                              <td className="py-2.5 px-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                                {copyCallText}
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {copy.storage_location || book?.storage_location || '-'}
                              </td>
                              <td className="py-2.5 px-2 text-center tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {copyNumber}
                              </td>
                              <td className="py-2.5 px-2.5 font-mono text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                                {copyBarcode}
                              </td>
                              <td className="py-2.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                {copy.library_branch || defaultBranchName}
                              </td>
                              <td className="py-2.5 px-2.5 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    isAvail
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-rose-700 dark:text-rose-400'
                                  }`}
                                >
                                  {copyStatusDesc}
                                </span>
                              </td>
                              <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                                {alreadyReservedByMe ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                                    <BookmarkCheck className="w-3 h-3" />
                                    <span>จองแล้ว</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={!canClickReserve}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleReserveCopy(copy);
                                    }}
                                    title={
                                      copyMaxHolds > 0
                                        ? `คิวจอง ${copyHoldCount}/${copyMaxHolds} · จองได้สูงสุด ${holdsSummary.holdMaxDays} วัน`
                                        : 'ไม่เปิดจอง'
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                      canClickReserve
                                        ? 'bg-[#EA580C] hover:bg-[#C2410C] text-white cursor-pointer'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                    }`}
                                  >
                                    {isReservingThis ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <BookmarkPlus className="w-3 h-3" />
                                    )}
                                    <span>
                                      {holdNotAllowed
                                        ? 'ไม่เปิดจอง'
                                        : queueFull
                                          ? `เต็ม (${copyHoldCount}/${copyMaxHolds})`
                                          : memberQuotaFull
                                            ? 'ครบสิทธิ์'
                                            : `จอง (${copyHoldCount}/${copyMaxHolds})`}
                                    </span>
                                  </button>
                                )}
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
          </aside>
        </div>
      </div>

      {/* COVER ZOOM LIGHTBOX */}
      {coverLightboxOpen && showCoverImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCoverLightboxOpen(false)}
        >
          <div
            className="relative max-w-xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setCoverLightboxOpen(false)}
              aria-label="ปิดภาพขยาย"
              className="self-end w-9 h-9 rounded-full bg-white/90 text-slate-900 hover:bg-white flex items-center justify-center shadow-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={book.cover_image}
              alt={book.title || 'หน้าปกหนังสือ'}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto rounded-2xl shadow-2xl border border-white/15 bg-white"
            />
            <p className="text-xs sm:text-sm text-white/90 font-medium text-center">
              {book.title}
            </p>
          </div>
        </div>
      )}
      {/* E-BOOK BORROW CONFIRMATION MODAL */}
      <EbookBorrowConfirmModal
        target={pendingEbookBorrow}
        isSubmitting={Boolean(
          pendingEbookBorrow && ebookActionLoadingBookId === pendingEbookBorrow.ebookBookId
        )}
        uiLang={uiLang}
        onCancel={() => setPendingEbookBorrow(null)}
        onConfirm={async (target) => {
          await onBorrowEbook(target.ebookBookId, target.title);
          setPendingEbookBorrow(null);
        }}
      />

      {/* E-BOOK SAMPLE PREVIEW MODAL (ตัวอย่าง) */}
      {ebookMatch && ebookMatch.summary.has_ebook && (
        <EbookSamplePreviewModal
          open={ebookSamplePreviewOpen}
          bookTitle={String(book?.title || '')}
          bookAuthor={String(book?.author || '')}
          coverImage={typeof book?.cover_image === 'string' ? book.cover_image : undefined}
          description={book?.description}
          contents505={contents505}
          fileSizeBytes={ebookMatch.summary.file_size}
          mimeType={ebookMatch.summary.mime_type}
          fileName={ebookMatch.summary.file_name}
          loanDays={ebookMatch.summary.loan_days}
          activeBorrowersCount={ebookMatch.summary.active_borrowers_count}
          maxConcurrentBorrowers={ebookMatch.summary.max_concurrent_borrowers}
          uiLang={uiLang}
          onClose={() => setEbookSamplePreviewOpen(false)}
        />
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Filter,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import defaultHeroBackdropImg from '../assets/images/library_header_banner_1795332126353.jpg';
import { OpacSettingsConfig } from '../types/systemAdminPortal';
import {
  BiblioStatusItem,
  isAvailableBiblioStatus,
  resolveBiblioStatusDescription,
} from '../utils/systemAdminSqlGenerator';
import { formatFullCallNumber } from '../utils/callNumber';
import {
  ADVANCED_FIELD_OPTIONS,
  ADVANCED_OPERATOR_OPTIONS,
  AdvancedSearchCondition,
  AdvancedSearchModal,
  AlphabeticSearchModal,
  evaluateAdvancedSearchConditions,
} from './OpacSearchModals';
import {
  EBOOK_RESOURCE_TYPE_NAME,
  isEbookResourceTypeLabel,
} from './SystemAdminPanel';
import {
  buildOpacBookListKey,
  toggleOpacMyListItem,
} from '../utils/opacMyList';
import {
  EMPTY_OPAC_HOLDS_SUMMARY,
  OpacHoldsSummary,
  fetchOpacHoldsSummary,
  getCopyActiveHoldCount,
  isBookReservedByCurrentMember,
  requestMemberSelfReserve,
} from '../utils/opacHolds';
import {
  EbookBorrowConfirmModal,
  EbookBorrowConfirmTarget,
} from './EbookBorrowConfirmModal';

export interface OpacSearchPortalViewProps {
  groupedCatalogBooks: any[];
  categories: { id: string; name: string }[];
  biblioStatuses?: BiblioStatusItem[];
  opacConfig: OpacSettingsConfig;
  effectiveResourceTypes: any[];
  ebookTotalCount: number;
  recommendedIds: string[];
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  publicOpacMode: boolean;
  savedMyListKeys: Set<string>;
  // Controlled search state from HomePortalView
  opacQuery: string;
  setOpacQuery: (q: string) => void;
  opacScope: OpacSettingsConfig['defaultSearchScope'];
  setOpacScope: (s: OpacSettingsConfig['defaultSearchScope']) => void;
  opacCategoryFilter: string;
  setOpacCategoryFilter: (c: string) => void;
  opacResourceTypeFilter: string;
  setOpacResourceTypeFilter: (rt: string) => void;
  opacSegment: 'all' | 'available' | 'ebook' | 'recommended' | 'new';
  setOpacSegment: (s: 'all' | 'available' | 'ebook' | 'recommended' | 'new') => void;
  opacAlphaFilter: string;
  setOpacAlphaFilter: (a: string) => void;
  opacSortAlpha: boolean;
  setOpacSortAlpha: (b: boolean) => void;
  opacAdvancedConditions: AdvancedSearchCondition[];
  setOpacAdvancedConditions: (c: AdvancedSearchCondition[]) => void;
  opacShowAlphaModal: boolean;
  setOpacShowAlphaModal: (b: boolean) => void;
  opacShowAdvancedModal: boolean;
  setOpacShowAdvancedModal: (b: boolean) => void;
  recordSearchKeyword: (kw: string) => void;
  onInspectBook: (book: any) => void;
  // Member session & reserve hooks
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
  // E-book self-borrow integration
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
}

type OpacSortOption = 'relevance' | 'title_asc' | 'newest' | 'oldest' | 'author_asc' | 'call_number';

const GRID_COVER_PALETTES = [
  'bg-gradient-to-br from-[#4F46E5] to-[#3730A3]', // Deep indigo (Image 3)
  'bg-gradient-to-br from-[#0F766E] to-[#115E59]', // Deep teal (Image 3)
  'bg-gradient-to-br from-[#0369A1] to-[#0C4A6E]', // Deep ocean blue
  'bg-gradient-to-br from-[#1E3A8A] to-[#172554]', // Institutional lapis
  'bg-gradient-to-br from-[#065F46] to-[#064E3B]', // Forest ink
  'bg-gradient-to-br from-[#334155] to-[#0F172A]', // Architectural slate
];

function getGridCoverPalette(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return GRID_COVER_PALETTES[h % GRID_COVER_PALETTES.length];
}

function parseBookYear(book: any): number | null {
  const raw = String(book?.publication_year || book?.year || '').trim();
  const m = raw.match(/\d{4}/);
  if (!m) return null;
  const yr = parseInt(m[0], 10);
  if (!Number.isFinite(yr) || yr < 1800 || yr > 2700) return null;
  return yr < 2300 ? yr + 543 : yr; // Normalize to Buddhist Era (พ.ศ.) for Thai OPAC display
}

function splitSubjects(raw: unknown): string[] {
  const s = String(raw || '').trim();
  if (!s || s === '-') return [];
  return s
    .split(/[;|,\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && part !== '-');
}

function extractCallPrefix(book: any): string {
  const raw = String(book?.call_number || book?.ddc || '').trim();
  if (!raw || raw === '-') return '';
  const firstToken = raw.split(/\s+/)[0] || '';
  return firstToken.slice(0, 12);
}

function getScopeLabel(scope: OpacSettingsConfig['defaultSearchScope'], isEn: boolean): string {
  switch (scope) {
    case 'title':
      return isEn ? 'TITLE' : 'ชื่อเรื่อง';
    case 'author':
      return isEn ? 'AUTHOR' : 'ผู้แต่ง';
    case 'subject':
      return isEn ? 'SUBJECT' : 'หัวเรื่อง';
    case 'isbn':
      return 'ISBN';
    case 'call_number':
      return isEn ? 'CALL NO.' : 'เลขเรียก';
    default:
      return 'KEYWORD';
  }
}

export const OpacSearchPortalView: React.FC<OpacSearchPortalViewProps> = ({
  groupedCatalogBooks,
  biblioStatuses,
  opacConfig,
  ebookTotalCount,
  recommendedIds,
  resolvedAccent,
  uiLang,
  publicOpacMode,
  savedMyListKeys,
  opacQuery,
  setOpacQuery,
  opacScope,
  setOpacScope,
  opacCategoryFilter,
  setOpacCategoryFilter,
  opacResourceTypeFilter,
  setOpacResourceTypeFilter,
  opacSegment,
  setOpacSegment,
  opacAlphaFilter,
  setOpacAlphaFilter,
  opacSortAlpha,
  setOpacSortAlpha,
  opacAdvancedConditions,
  setOpacAdvancedConditions,
  opacShowAlphaModal,
  setOpacShowAlphaModal,
  opacShowAdvancedModal,
  setOpacShowAdvancedModal,
  recordSearchKeyword,
  onInspectBook,
  opacMemberSession = null,
  onRequireMemberLogin,
  onReserveSuccess,
  ebookPublicIndex = {},
  memberEbookLoans = [],
  ebookActionLoadingBookId = null,
  onBorrowEbook,
  onOpenEbookReader,
}) => {
  const isEn = uiLang === 'en';

  // Local input + "Search within results" refinement chips (Image 3)
  const [searchInput, setSearchInput] = useState(opacQuery);
  const [searchWithinResults, setSearchWithinResults] = useState(false);
  const [refinedQueries, setRefinedQueries] = useState<Array<{ scope: OpacSettingsConfig['defaultSearchScope']; query: string }>>([]);

  // View mode & sort (Images 1, 2, 3)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<OpacSortOption>('relevance');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 320);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Faceted Filters (Images 1 & 3)
  const [branchFilter, setBranchFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [authorFilter, setAuthorFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [callPrefixFilter, setCallPrefixFilter] = useState('');
  const [yearRangeDraft, setYearRangeDraft] = useState<{ min: string; max: string }>({ min: '', max: '' });
  const [appliedYearRange, setAppliedYearRange] = useState<{ min: number | null; max: number | null }>({
    min: null,
    max: null,
  });
  const [expandedFacets, setExpandedFacets] = useState<Record<string, boolean>>({});

  // Live Holds Summary + Reserve/E-book action feedback
  const [holdsSummary, setHoldsSummary] = useState<OpacHoldsSummary>(EMPTY_OPAC_HOLDS_SUMMARY);
  const [reservingBookId, setReservingBookId] = useState<string | null>(null);
  const [reserveFeedback, setReserveFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [pendingEbookBorrow, setPendingEbookBorrow] = useState<EbookBorrowConfirmTarget | null>(null);

  useEffect(() => {
    setSearchInput(opacQuery);
  }, [opacQuery]);

  useEffect(() => {
    let active = true;
    const loadHolds = async () => {
      const data = await fetchOpacHoldsSummary(opacMemberSession?.token);
      if (active) setHoldsSummary(data);
    };
    void loadHolds();
    const onHoldsUpdated = () => {
      void loadHolds();
    };
    window.addEventListener('iab_opac_holds_updated', onHoldsUpdated);
    return () => {
      active = false;
      window.removeEventListener('iab_opac_holds_updated', onHoldsUpdated);
    };
  }, [opacMemberSession?.token]);

  // Helper matching a single query+scope against a grouped catalog book
  const matchesTerm = (b: any, term: string, scope: OpacSettingsConfig['defaultSearchScope']): boolean => {
    const q = term.trim().toLowerCase();
    if (!q) return true;
    const copyMatch = Array.isArray(b.copies_list)
      ? b.copies_list.some(
          (c: any) =>
            String(c.accession_no || '').toLowerCase().includes(q) ||
            String(c.barcode || '').toLowerCase().includes(q) ||
            String(c.call_number || '').toLowerCase().includes(q) ||
            String(c.library_branch || '').toLowerCase().includes(q)
        )
      : false;
    if (scope === 'title') {
      return (
        String(b.title || '').toLowerCase().includes(q) ||
        String(b.subtitle || '').toLowerCase().includes(q)
      );
    }
    if (scope === 'author') {
      return (
        String(b.author || '').toLowerCase().includes(q) ||
        String(b.co_authors || '').toLowerCase().includes(q)
      );
    }
    if (scope === 'subject') {
      return String(b.subject || '').toLowerCase().includes(q);
    }
    if (scope === 'isbn') {
      return String(b.isbn || '').toLowerCase().includes(q);
    }
    if (scope === 'call_number') {
      const fullCall = formatFullCallNumber(b).toLowerCase();
      return (
        String(b.call_number || '').toLowerCase().includes(q) ||
        fullCall.includes(q) ||
        String(b.ddc || '').toLowerCase().includes(q) ||
        copyMatch
      );
    }
    return (
      String(b.title || '').toLowerCase().includes(q) ||
      String(b.subtitle || '').toLowerCase().includes(q) ||
      String(b.author || '').toLowerCase().includes(q) ||
      String(b.co_authors || '').toLowerCase().includes(q) ||
      String(b.subject || '').toLowerCase().includes(q) ||
      String(b.publisher || '').toLowerCase().includes(q) ||
      String(b.isbn || '').toLowerCase().includes(q) ||
      String(b.call_number || '').toLowerCase().includes(q) ||
      formatFullCallNumber(b).toLowerCase().includes(q) ||
      String(b.accession_no || '').toLowerCase().includes(q) ||
      String(b.barcode || '').toLowerCase().includes(q) ||
      String(b.resource_type || '').toLowerCase().includes(q) ||
      copyMatch ||
      (b.has_ebook &&
        (q.includes('e-book') || q.includes('ebook') || q.includes('อิเล็กทรอนิกส์') || q.includes('อีบุ๊ก')))
    );
  };

  // Base search list (before facet sidebar filters) so facet counts reflect current search query
  const searchBaseBooks = useMemo(() => {
    let list = groupedCatalogBooks;

    if (opacSegment === 'available') {
      list = list.filter(
        (b) =>
          b.available_copy_count > 0 ||
          isAvailableBiblioStatus(resolveBiblioStatusDescription(b.status, biblioStatuses), biblioStatuses)
      );
    } else if (opacSegment === 'ebook') {
      list = list.filter((b) => b.has_ebook || isEbookResourceTypeLabel(b.resource_type));
    } else if (opacSegment === 'recommended') {
      const recSet = new Set(recommendedIds);
      const flagged = list.filter((b) => b.is_recommended || recSet.has(String(b.id)));
      list = flagged.length > 0 ? flagged : list;
    }

    if (opacAlphaFilter) {
      const targetChar = opacAlphaFilter.toLowerCase();
      list = list.filter((b) => {
        const cleanTitle = String(b.title || '')
          .trim()
          .replace(/^["'“”‘’(\[{\s]+/, '')
          .toLowerCase();
        return cleanTitle.startsWith(targetChar);
      });
    }

    if (opacQuery.trim()) {
      list = list.filter((b) => matchesTerm(b, opacQuery, opacScope));
    }

    for (const ref of refinedQueries) {
      if (ref.query.trim()) {
        list = list.filter((b) => matchesTerm(b, ref.query, ref.scope));
      }
    }

    if (opacAdvancedConditions.some((c) => c.value.trim().length > 0)) {
      list = list.filter((b) => evaluateAdvancedSearchConditions(b, opacAdvancedConditions));
    }

    return list;
  }, [
    groupedCatalogBooks,
    opacSegment,
    opacAlphaFilter,
    opacQuery,
    opacScope,
    refinedQueries,
    opacAdvancedConditions,
    biblioStatuses,
    recommendedIds,
  ]);

  // Compute global year bounds from searchBaseBooks
  const yearBounds = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const b of searchBaseBooks) {
      const y = parseBookYear(b);
      if (y !== null) {
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 2500, max: 2569, hasYears: false };
    }
    return { min, max, hasYears: true };
  }, [searchBaseBooks]);

  // Compute live facet buckets with counts
  const facets = useMemo(() => {
    const branchCounts = new Map<string, number>();
    const subjectCounts = new Map<string, number>();
    const authorCounts = new Map<string, number>();
    const resourceTypeCounts = new Map<string, number>();
    const locationCounts = new Map<string, number>();
    const languageCounts = new Map<string, number>();
    const callPrefixCounts = new Map<string, number>();

    for (const b of searchBaseBooks) {
      // Branches
      const bList: string[] =
        Array.isArray(b.branches_list) && b.branches_list.length > 0
          ? b.branches_list
          : [String(b.library_branch || 'ห้องสมุดหลัก').trim()];
      for (const br of new Set(bList.filter(Boolean))) {
        branchCounts.set(br, (branchCounts.get(br) || 0) + 1);
      }

      // Subjects
      for (const subj of new Set(splitSubjects(b.subject))) {
        subjectCounts.set(subj, (subjectCounts.get(subj) || 0) + 1);
      }

      // Author
      const auth = String(b.author || '').trim();
      if (auth && auth !== '-') {
        authorCounts.set(auth, (authorCounts.get(auth) || 0) + 1);
      }

      // Resource Type (supporting dual E-book membership)
      const rt = String(b.resource_type || 'หนังสือทั่วไป').trim();
      if (rt) resourceTypeCounts.set(rt, (resourceTypeCounts.get(rt) || 0) + 1);
      if (b.has_ebook && !isEbookResourceTypeLabel(rt)) {
        resourceTypeCounts.set(
          EBOOK_RESOURCE_TYPE_NAME,
          (resourceTypeCounts.get(EBOOK_RESOURCE_TYPE_NAME) || 0) + 1
        );
      }

      // Storage location
      const loc = String(b.storage_location || b.category || '').trim();
      if (loc && loc !== '-') {
        locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1);
      }

      // Language
      const lang = String(b.language || '').trim();
      if (lang && lang !== '-') {
        languageCounts.set(lang, (languageCounts.get(lang) || 0) + 1);
      }

      // Call prefix
      const cp = extractCallPrefix(b);
      if (cp) {
        callPrefixCounts.set(cp, (callPrefixCounts.get(cp) || 0) + 1);
      }
    }

    const toSortedArr = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

    return {
      branches: toSortedArr(branchCounts),
      subjects: toSortedArr(subjectCounts),
      authors: toSortedArr(authorCounts),
      resourceTypes: toSortedArr(resourceTypeCounts),
      locations: toSortedArr(locationCounts),
      languages: toSortedArr(languageCounts),
      callPrefixes: toSortedArr(callPrefixCounts),
    };
  }, [searchBaseBooks]);

  // Apply sidebar facet filters + sort
  const filteredBooks = useMemo(() => {
    let list = searchBaseBooks;

    if (branchFilter) {
      const target = branchFilter.toLowerCase();
      list = list.filter((b) => {
        const bList: string[] =
          Array.isArray(b.branches_list) && b.branches_list.length > 0
            ? b.branches_list
            : [String(b.library_branch || 'ห้องสมุดหลัก').trim()];
        return bList.some((br) => br.toLowerCase() === target);
      });
    }

    if (subjectFilter) {
      const target = subjectFilter.toLowerCase();
      list = list.filter((b) =>
        splitSubjects(b.subject).some((s) => s.toLowerCase() === target)
      );
    }

    if (authorFilter) {
      const target = authorFilter.toLowerCase();
      list = list.filter((b) => String(b.author || '').trim().toLowerCase() === target);
    }

    if (opacResourceTypeFilter) {
      if (isEbookResourceTypeLabel(opacResourceTypeFilter)) {
        list = list.filter((b) => b.has_ebook || isEbookResourceTypeLabel(b.resource_type));
      } else {
        const target = opacResourceTypeFilter.trim().toLowerCase();
        list = list.filter((b) => {
          const primary = String(b.resource_type || '').trim().toLowerCase();
          return primary === target || primary.includes(target);
        });
      }
    }

    if (opacCategoryFilter) {
      const target = opacCategoryFilter.toLowerCase();
      list = list.filter(
        (b) =>
          String(b.storage_location || b.category || '').toLowerCase().includes(target) ||
          (Array.isArray(b.copies_list) &&
            b.copies_list.some((c: any) =>
              String(c.storage_location || '').toLowerCase().includes(target)
            ))
      );
    }

    if (languageFilter) {
      const target = languageFilter.toLowerCase();
      list = list.filter((b) => String(b.language || '').trim().toLowerCase() === target);
    }

    if (callPrefixFilter) {
      const target = callPrefixFilter.toLowerCase();
      list = list.filter((b) => extractCallPrefix(b).toLowerCase() === target);
    }

    if (appliedYearRange.min !== null || appliedYearRange.max !== null) {
      list = list.filter((b) => {
        const y = parseBookYear(b);
        if (y === null) return false;
        if (appliedYearRange.min !== null && y < appliedYearRange.min) return false;
        if (appliedYearRange.max !== null && y > appliedYearRange.max) return false;
        return true;
      });
    }

    const effectiveSort: OpacSortOption = opacSortAlpha && sortBy === 'relevance' ? 'title_asc' : sortBy;
    const sorted = [...list];
    if (effectiveSort === 'title_asc') {
      sorted.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'th'));
    } else if (effectiveSort === 'author_asc') {
      sorted.sort((a, b) => String(a.author || '').localeCompare(String(b.author || ''), 'th'));
    } else if (effectiveSort === 'newest' || opacSegment === 'new') {
      sorted.sort((a, b) => {
        const ya = parseBookYear(a) || 0;
        const yb = parseBookYear(b) || 0;
        if (yb !== ya) return yb - ya;
        return String(b.created_at || b.date_added || '').localeCompare(String(a.created_at || a.date_added || ''));
      });
    } else if (effectiveSort === 'oldest') {
      sorted.sort((a, b) => {
        const ya = parseBookYear(a) || 9999;
        const yb = parseBookYear(b) || 9999;
        return ya - yb;
      });
    } else if (effectiveSort === 'call_number') {
      sorted.sort((a, b) =>
        String(formatFullCallNumber(a) || a.call_number || '').localeCompare(
          String(formatFullCallNumber(b) || b.call_number || ''),
          'th'
        )
      );
    }

    return sorted;
  }, [
    searchBaseBooks,
    branchFilter,
    subjectFilter,
    authorFilter,
    opacResourceTypeFilter,
    opacCategoryFilter,
    languageFilter,
    callPrefixFilter,
    appliedYearRange,
    sortBy,
    opacSortAlpha,
    opacSegment,
  ]);

  const pageSize = viewMode === 'grid' ? 24 : Math.max(12, opacConfig.resultsPerPage || 15);
  const totalPages = Math.max(1, Math.ceil(filteredBooks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = filteredBooks.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, filteredBooks.length);
  const paginatedBooks = useMemo(
    () => filteredBooks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredBooks, safePage, pageSize]
  );

  useEffect(() => {
    setPage(1);
  }, [
    opacQuery,
    opacScope,
    refinedQueries,
    branchFilter,
    subjectFilter,
    authorFilter,
    opacResourceTypeFilter,
    opacCategoryFilter,
    languageFilter,
    callPrefixFilter,
    appliedYearRange,
    opacSegment,
    opacAlphaFilter,
    opacAdvancedConditions,
    sortBy,
    viewMode,
  ]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = searchInput.trim();
    if (searchWithinResults && opacQuery.trim() && clean && clean !== opacQuery.trim()) {
      setRefinedQueries((prev) => [...prev, { scope: opacScope, query: clean }]);
      setSearchInput('');
      recordSearchKeyword(clean);
      return;
    }
    setRefinedQueries([]);
    setOpacQuery(clean);
    if (clean) recordSearchKeyword(clean);
  };

  const handleClearAllFilters = () => {
    setSearchInput('');
    setOpacQuery('');
    setRefinedQueries([]);
    setBranchFilter('');
    setSubjectFilter('');
    setAuthorFilter('');
    setOpacResourceTypeFilter('');
    setOpacCategoryFilter('');
    setLanguageFilter('');
    setCallPrefixFilter('');
    setYearRangeDraft({ min: '', max: '' });
    setAppliedYearRange({ min: null, max: null });
    setOpacSegment('all');
    setOpacAlphaFilter('');
    setOpacSortAlpha(false);
    setOpacAdvancedConditions([]);
  };

  const handleApplyYearRange = () => {
    const minVal = yearRangeDraft.min.trim() ? parseInt(yearRangeDraft.min.trim(), 10) : null;
    const maxVal = yearRangeDraft.max.trim() ? parseInt(yearRangeDraft.max.trim(), 10) : null;
    setAppliedYearRange({
      min: minVal !== null && Number.isFinite(minVal) ? minVal : null,
      max: maxVal !== null && Number.isFinite(maxVal) ? maxVal : null,
    });
  };

  // Pick best copy of a grouped book to reserve (prefer on-shelf copy with open queue, else first copy with open queue)
  const pickReservableCopy = (book: any): any => {
    const copies: any[] =
      Array.isArray(book.copies_list) && book.copies_list.length > 0 ? book.copies_list : [book];
    const hasOpenSlot = (c: any) => {
      const maxH = Number(c.max_hold_count ?? 4);
      if (maxH <= 0) return false;
      return getCopyActiveHoldCount(holdsSummary, c) < maxH;
    };
    const onShelfOpen = copies.find((c) => {
      const desc = resolveBiblioStatusDescription(c.status ?? book.status, biblioStatuses);
      return isAvailableBiblioStatus(desc, biblioStatuses) && hasOpenSlot(c);
    });
    if (onShelfOpen) return onShelfOpen;
    const anyOpen = copies.find(hasOpenSlot);
    return anyOpen || copies[0];
  };

  const resolveEbookForBook = (book: any) => {
    if (!book) return null;
    const directId = String(book.id || '').trim();
    if (directId && ebookPublicIndex?.[directId]?.has_ebook) {
      return { ebookBookId: directId, summary: ebookPublicIndex[directId] };
    }
    if (Array.isArray(book.copies_list)) {
      for (const c of book.copies_list) {
        const cid = String(c?.id || '').trim();
        if (cid && ebookPublicIndex?.[cid]?.has_ebook) {
          return { ebookBookId: cid, summary: ebookPublicIndex[cid] };
        }
      }
    }
    if (book.has_ebook && directId) {
      return {
        ebookBookId: directId,
        summary: {
          has_ebook: true,
          loan_days: 7,
          active_borrowers_count: 0,
          max_concurrent_borrowers: 10,
        },
      };
    }
    return null;
  };

  const handleRequestBorrowEbook = (
    e: React.MouseEvent,
    book: any,
    ebookBookId: string,
    loanDays = 7
  ) => {
    e.stopPropagation();
    if (!opacMemberSession?.token) {
      setReserveFeedback({
        type: 'error',
        message: isEn
          ? 'Please sign in as a library member before borrowing an E-book.'
          : 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำรายการยืม E-book',
      });
      onRequireMemberLogin?.();
      return;
    }
    setPendingEbookBorrow({
      ebookBookId,
      title: String(book?.title || ''),
      author: String(book?.author || ''),
      loanDays: Number(loanDays || 7),
      coverImage: typeof book?.cover_image === 'string' ? book.cover_image : undefined,
    });
  };

  const handleConfirmBorrowEbook = async (target: EbookBorrowConfirmTarget) => {
    if (!onBorrowEbook) {
      setPendingEbookBorrow(null);
      return;
    }
    const ok = await onBorrowEbook(target.ebookBookId, target.title);
    setPendingEbookBorrow(null);
    if (ok !== false) {
      setReserveFeedback({
        type: 'success',
        message: isEn
          ? `Borrowed E-book "${target.title}" successfully. Click "Read" to open it now.`
          : `ยืม E-book "${target.title}" สำเร็จแล้ว ท่านสามารถกดปุ่ม "อ่าน" ได้ทันที`,
      });
    }
  };

  const handleReserveBook = async (e: React.MouseEvent, book: any) => {
    e.stopPropagation();
    if (!opacMemberSession?.token) {
      setReserveFeedback({
        type: 'error',
        message: isEn
          ? 'Please sign in with your library member account before reserving books.'
          : 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำการจองหนังสือด้วยตนเอง',
      });
      onRequireMemberLogin?.();
      return;
    }
    const targetCopy = pickReservableCopy(book);
    if (!targetCopy) return;
    const keyId = String(book.id || targetCopy.id);
    setReservingBookId(keyId);
    setReserveFeedback(null);

    const result = await requestMemberSelfReserve(opacMemberSession.token, targetCopy);
    setReservingBookId(null);

    if (!result.ok) {
      setReserveFeedback({
        type: 'error',
        message: result.error || (isEn ? 'Could not reserve this book.' : 'ไม่สามารถจองหนังสือรายการนี้ได้'),
      });
      if (result.unauthorized) onRequireMemberLogin?.();
      return;
    }

    setReserveFeedback({
      type: 'success',
      message: result.isOnShelf
        ? isEn
          ? `Reserved "${book.title}" — librarian has been notified to pull and hold this on-shelf book for you (pickup within ${result.holdMaxDays} days).`
          : `จองหนังสือ "${book.title}" เรียบร้อยแล้ว! ระบบได้แจ้งเตือนเจ้าหน้าที่ให้นำหนังสือจากชั้นมาเก็บไว้ให้ท่านแล้ว (กำหนดรับภายใน ${result.holdMaxDays} วัน)`
        : isEn
          ? `Reserved "${book.title}" successfully (hold expires ${result.expiresAt}).`
          : `จองหนังสือ "${book.title}" เรียบร้อยแล้ว (กำหนดรับภายใน ${result.expiresAt})`,
    });

    const refreshed = await fetchOpacHoldsSummary(opacMemberSession.token);
    setHoldsSummary(refreshed);
    onReserveSuccess?.();
  };

  const hasAnyActiveFilter = Boolean(
    opacQuery.trim() ||
      refinedQueries.length > 0 ||
      branchFilter ||
      subjectFilter ||
      authorFilter ||
      opacResourceTypeFilter ||
      opacCategoryFilter ||
      languageFilter ||
      callPrefixFilter ||
      appliedYearRange.min !== null ||
      appliedYearRange.max !== null ||
      opacSegment !== 'all' ||
      opacAlphaFilter ||
      opacAdvancedConditions.some((c) => c.value.trim().length > 0)
  );

  // Reusable Facet List Renderer (Image 1 & 3 aesthetic)
  const renderFacetGroup = (
    key: string,
    title: string,
    items: Array<{ label: string; count: number }>,
    activeValue: string,
    onSelect: (val: string) => void
  ) => {
    if (items.length === 0) return null;
    const expanded = Boolean(expandedFacets[key]);
    const visible = expanded ? items.slice(0, 25) : items.slice(0, 6);
    const hasMore = items.length > 6;

    return (
      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 first:border-t-0 first:pt-0">
        <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-2.5">
          {title}
        </h4>
        <ul className="space-y-1.5">
          {visible.map((item) => {
            const isSelected = activeValue.toLowerCase() === item.label.toLowerCase();
            return (
              <li key={item.label}>
                <button
                  type="button"
                  onClick={() => onSelect(isSelected ? '' : item.label)}
                  className={`w-full flex items-center justify-between gap-2 text-left text-[13px] py-1 px-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-bold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate leading-snug">{item.label}</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                      isSelected
                        ? 'bg-orange-600 text-white font-bold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.count.toLocaleString()}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {hasMore && (
          <button
            type="button"
            onClick={() => setExpandedFacets((prev) => ({ ...prev, [key]: !expanded }))}
            className="mt-2 text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
          >
            {expanded
              ? isEn
                ? 'Show less'
                : 'แสดงน้อยลง'
              : isEn
                ? `More (${items.length - 6})...`
                : 'เพิ่มเติม...'}
          </button>
        )}
      </div>
    );
  };

  const facetSidebarContent = (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {isEn ? 'Filters' : 'ตัวกรอง'}
          </h3>
        </div>
        {hasAnyActiveFilter && (
          <button
            type="button"
            onClick={handleClearAllFilters}
            className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
          >
            {isEn ? 'Reset' : 'ล้างทั้งหมด'}
          </button>
        )}
      </div>

      {/* Quick Collection Segment Filter */}
      <div className="space-y-1.5 pb-1">
        <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-2">
          {isEn ? 'Availability & Collection' : 'สถานะ / คอลเลกชัน'}
        </h4>
        <div className="flex flex-col gap-1">
          {[
            { id: 'all' as const, label: isEn ? 'All Resources' : 'ทรัพยากรทั้งหมด' },
            { id: 'available' as const, label: isEn ? 'Available on Shelf' : 'พร้อมให้บริการบนชั้น' },
            {
              id: 'ebook' as const,
              label: isEn ? `E-Book (${ebookTotalCount})` : `หนังสืออิเล็กทรอนิกส์ (${ebookTotalCount})`,
            },
            ...(opacConfig.showRecommendedBooks
              ? [{ id: 'recommended' as const, label: isEn ? 'Recommended Books' : 'หนังสือแนะนำ' }]
              : []),
            ...(opacConfig.showNewArrivals
              ? [{ id: 'new' as const, label: isEn ? 'New Arrivals' : 'ทรัพยากรมาใหม่' }]
              : []),
          ].map((seg) => (
            <button
              key={seg.id}
              type="button"
              onClick={() => setOpacSegment(seg.id)}
              className={`text-left text-[13px] py-1.5 px-2.5 rounded-lg transition-colors cursor-pointer ${
                opacSegment === seg.id
                  ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-bold'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              {seg.label}
            </button>
          ))}
        </div>
      </div>

      {renderFacetGroup(
        'branch',
        isEn ? 'Library Branch' : 'สาขาห้องสมุด',
        facets.branches,
        branchFilter,
        setBranchFilter
      )}

      {renderFacetGroup(
        'subject',
        isEn ? 'Subject' : 'หัวเรื่อง',
        facets.subjects,
        subjectFilter,
        setSubjectFilter
      )}

      {renderFacetGroup(
        'author',
        isEn ? 'Author' : 'ผู้แต่ง',
        facets.authors,
        authorFilter,
        setAuthorFilter
      )}

      {/* Publication Year Filter (Image 1 slider + inputs + button) */}
      {yearBounds.hasYears && (
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500">
            {isEn ? 'Publication Year (B.E.)' : 'ปีพิมพ์'}
          </h4>
          <input
            type="range"
            min={yearBounds.min}
            max={yearBounds.max}
            value={
              yearRangeDraft.min && Number.isFinite(parseInt(yearRangeDraft.min, 10))
                ? Math.max(yearBounds.min, Math.min(yearBounds.max, parseInt(yearRangeDraft.min, 10)))
                : yearBounds.min
            }
            onChange={(e) =>
              setYearRangeDraft((prev) => ({
                min: e.target.value,
                max: prev.max || String(yearBounds.max),
              }))
            }
            className="w-full accent-indigo-600 cursor-pointer"
            aria-label={isEn ? 'Start publication year' : 'ปีพิมพ์เริ่มต้น'}
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              placeholder={String(yearBounds.min)}
              value={yearRangeDraft.min}
              onChange={(e) => setYearRangeDraft((prev) => ({ ...prev, min: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-orange-500"
            />
            <input
              type="number"
              placeholder={String(yearBounds.max)}
              value={yearRangeDraft.max}
              onChange={(e) => setYearRangeDraft((prev) => ({ ...prev, max: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-orange-500"
            />
          </div>
          <button
            type="button"
            onClick={handleApplyYearRange}
            className="w-full py-1.5 px-3 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
          >
            {isEn ? 'Apply Year Filter' : 'ตัวกรอง'}
          </button>
        </div>
      )}

      {renderFacetGroup(
        'resourceType',
        isEn ? 'Resource Type' : 'ประเภทแหล่งที่มา',
        facets.resourceTypes,
        opacResourceTypeFilter,
        setOpacResourceTypeFilter
      )}

      {renderFacetGroup(
        'location',
        isEn ? 'Shelf / Location' : 'สถานที่/ตำแหน่ง',
        facets.locations,
        opacCategoryFilter,
        setOpacCategoryFilter
      )}

      {renderFacetGroup(
        'language',
        isEn ? 'Language' : 'ภาษา',
        facets.languages,
        languageFilter,
        setLanguageFilter
      )}

      {renderFacetGroup(
        'callPrefix',
        isEn ? 'Call Number' : 'เลขเรียกหนังสือ',
        facets.callPrefixes,
        callPrefixFilter,
        setCallPrefixFilter
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* =====================================================================
          HERO SEARCH BANNER (Matching Image 3 dark library backdrop + sleek bar)
         ===================================================================== */}
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-sm border border-slate-800/80">
        <img
          src={opacConfig.opacSearchBannerBgUrl || defaultHeroBackdropImg}
          alt={isEn ? 'Library catalog shelves' : 'ชั้นหนังสือห้องสมุด'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-slate-950/80 via-slate-900/75 to-slate-950/88"
        />

        <div className="relative z-10 px-4 sm:px-8 py-8 sm:py-10 max-w-5xl mx-auto space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-center sm:text-left">
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                {opacConfig.opacTitle ||
                  (isEn ? 'Online Public Access Catalog (OPAC)' : 'ระบบสืบค้นทรัพยากรสารสนเทศออนไลน์ (OPAC)')}
              </h2>
              {opacConfig.opacSubtitle && (
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  {opacConfig.opacSubtitle}
                </p>
              )}
            </div>
            {!publicOpacMode && opacConfig.opacUrl && (
              <a
                href={opacConfig.opacUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/15 text-xs font-semibold text-white shrink-0 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isEn ? 'External OPAC' : 'เปิดลิงก์ OPAC ภายนอก'}</span>
              </a>
            )}
          </div>

          {/* Centered Glass Search Pill (Image 3) */}
          <form onSubmit={handleSubmitSearch} className="space-y-3">
            <div className="flex items-center rounded-full bg-slate-900/75 backdrop-blur-md border border-white/25 focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-400/30 transition shadow-lg">
              <div className="relative flex items-center shrink-0 border-r border-white/20">
                <select
                  value={opacScope}
                  onChange={(e) => setOpacScope(e.target.value as OpacSettingsConfig['defaultSearchScope'])}
                  aria-label={isEn ? 'Search scope' : 'ขอบเขตการสืบค้น'}
                  className="appearance-none bg-transparent text-white text-xs sm:text-sm font-semibold pl-5 pr-8 py-3.5 focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-slate-900 text-white">
                    KEYWORD
                  </option>
                  <option value="title" className="bg-slate-900 text-white">
                    {isEn ? 'TITLE' : 'ชื่อเรื่อง'}
                  </option>
                  <option value="author" className="bg-slate-900 text-white">
                    {isEn ? 'AUTHOR' : 'ผู้แต่ง'}
                  </option>
                  <option value="subject" className="bg-slate-900 text-white">
                    {isEn ? 'SUBJECT' : 'หัวเรื่อง'}
                  </option>
                  <option value="isbn" className="bg-slate-900 text-white">
                    ISBN
                  </option>
                  <option value="call_number" className="bg-slate-900 text-white">
                    {isEn ? 'CALL NO.' : 'เลขเรียกหนังสือ'}
                  </option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-white/75 absolute right-2.5 pointer-events-none" />
              </div>

              <input
                type="text"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!searchWithinResults) {
                    setOpacQuery(e.target.value);
                  }
                }}
                placeholder={
                  searchWithinResults
                    ? isEn
                      ? 'Add keyword to refine current results and press Enter...'
                      : 'พิมพ์คำค้นเพิ่มเติมเพื่อกรองจากผลลัพธ์เดิม แล้วกด Enter...'
                    : isEn
                      ? 'Search title, author, subject, ISBN, call number, or E-book...'
                      : 'พิมพ์คำค้นหา ชื่อหนังสือ ผู้แต่ง หัวเรื่อง ISBN เลขเรียก หรือ E-book...'
                }
                className="flex-1 min-w-0 bg-transparent px-4 py-3.5 text-sm sm:text-[15px] text-white placeholder:text-slate-300/75 focus:outline-none"
              />

              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    if (!searchWithinResults) setOpacQuery('');
                  }}
                  aria-label={isEn ? 'Clear search' : 'ล้างคำค้นหา'}
                  className="p-2 text-slate-300 hover:text-white transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <button
                type="submit"
                aria-label={isEn ? 'Search catalog' : 'สืบค้น'}
                className="mr-1.5 p-2.5 rounded-full bg-orange-600 hover:bg-orange-500 text-white transition cursor-pointer shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>
            </div>

            {/* Bottom Utility Row: Alphabetic / Advanced links + ค้นจากผลลัพธ์เดิม toggle (Image 3) */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-200 font-medium">
                <button
                  type="button"
                  onClick={() => setOpacShowAlphaModal(true)}
                  className="inline-flex items-center gap-1.5 hover:text-orange-300 transition cursor-pointer"
                >
                  <span className="font-serif font-bold text-sm leading-none">T</span>
                  <span>{isEn ? 'Alphabetic Search' : 'การสืบค้นตามลำดับตัวอักษร'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpacShowAdvancedModal(true)}
                  className="inline-flex items-center gap-1.5 hover:text-orange-300 transition cursor-pointer"
                >
                  <span>{isEn ? 'Advanced Search' : 'การสืบค้นขั้นสูง'}</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-100 font-medium">
                <button
                  type="button"
                  role="switch"
                  aria-checked={searchWithinResults}
                  onClick={() => setSearchWithinResults((v) => !v)}
                  className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${
                    searchWithinResults ? 'bg-orange-500' : 'bg-white/30'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                      searchWithinResults ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
                <span>{isEn ? 'Search within results' : 'ค้นจากผลลัพธ์เดิม'}</span>
              </label>
            </div>
          </form>
        </div>
      </section>

      {/* Modals preserved */}
      <AlphabeticSearchModal
        open={opacShowAlphaModal}
        onClose={() => setOpacShowAlphaModal(false)}
        books={groupedCatalogBooks}
        uiLang={uiLang}
        onInspectBook={onInspectBook}
        onSearchInOpac={({ query, scope }) => {
          setOpacQuery(query);
          setSearchInput(query);
          setOpacScope(scope);
          setOpacSortAlpha(true);
          if (query.trim()) recordSearchKeyword(query);
        }}
      />

      <AdvancedSearchModal
        open={opacShowAdvancedModal}
        onClose={() => setOpacShowAdvancedModal(false)}
        initialConditions={opacAdvancedConditions}
        uiLang={uiLang}
        onSubmitSearch={(conditions) => {
          setOpacAdvancedConditions(conditions);
          const firstTerm = conditions.find((c) => c.value.trim())?.value.trim();
          if (firstTerm) recordSearchKeyword(firstTerm);
        }}
      />

      {/* =====================================================================
          SEARCH SUMMARY BAR (Matching Images 1 & 3: ผลการสืบค้น + removable chips)
         ===================================================================== */}
      {hasAnyActiveFilter && (
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-[13px]">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200 mr-1">
            <Search className="w-3.5 h-3.5 text-slate-500" />
            <span>{isEn ? 'Search Results:' : 'ผลการสืบค้น:'}</span>
          </span>

          {opacQuery.trim() && (
            <button
              type="button"
              onClick={() => {
                setOpacQuery('');
                setSearchInput('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-orange-400 bg-orange-50/80 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-semibold hover:bg-orange-100 dark:hover:bg-orange-900/50 transition cursor-pointer"
            >
              <span>
                {getScopeLabel(opacScope, isEn)}: {opacQuery.trim()}
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {refinedQueries.map((rq, idx) => (
            <button
              key={`${rq.scope}_${rq.query}_${idx}`}
              type="button"
              onClick={() => setRefinedQueries((prev) => prev.filter((_, i) => i !== idx))}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-orange-400 bg-orange-50/80 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-semibold hover:bg-orange-100 transition cursor-pointer"
            >
              <span>
                {getScopeLabel(rq.scope, isEn)}: {rq.query}
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          ))}

          {branchFilter && (
            <button
              type="button"
              onClick={() => setBranchFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>สาขา: {branchFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {subjectFilter && (
            <button
              type="button"
              onClick={() => setSubjectFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>หัวเรื่อง: {subjectFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {authorFilter && (
            <button
              type="button"
              onClick={() => setAuthorFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>ผู้แต่ง: {authorFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {opacResourceTypeFilter && (
            <button
              type="button"
              onClick={() => setOpacResourceTypeFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>ประเภท: {opacResourceTypeFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {opacCategoryFilter && (
            <button
              type="button"
              onClick={() => setOpacCategoryFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>สถานที่: {opacCategoryFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {languageFilter && (
            <button
              type="button"
              onClick={() => setLanguageFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>ภาษา: {languageFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {callPrefixFilter && (
            <button
              type="button"
              onClick={() => setCallPrefixFilter('')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>เลขเรียก: {callPrefixFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {(appliedYearRange.min !== null || appliedYearRange.max !== null) && (
            <button
              type="button"
              onClick={() => {
                setAppliedYearRange({ min: null, max: null });
                setYearRangeDraft({ min: '', max: '' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>
                ปีพิมพ์: {appliedYearRange.min || '...'} - {appliedYearRange.max || '...'}
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {opacAlphaFilter && (
            <button
              type="button"
              onClick={() => {
                setOpacAlphaFilter('');
                setOpacSortAlpha(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:border-orange-400 cursor-pointer"
            >
              <span>ขึ้นต้นด้วย: {opacAlphaFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {opacAdvancedConditions.some((c) => c.value.trim().length > 0) && (
            <button
              type="button"
              onClick={() => setOpacAdvancedConditions([])}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold cursor-pointer"
            >
              <span>
                ขั้นสูง:{' '}
                {opacAdvancedConditions
                  .filter((c) => c.value.trim())
                  .map((c) => {
                    const fm = ADVANCED_FIELD_OPTIONS.find((f) => f.value === c.field);
                    const om = ADVANCED_OPERATOR_OPTIONS.find((o) => o.value === c.operator);
                    return `${fm?.labelTh || c.field} ${om?.labelTh || ''} "${c.value}"`;
                  })
                  .join(' · ')}
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Reserve Feedback Banner */}
      {reserveFeedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 border ${
            reserveFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {reserveFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            )}
            <span>{reserveFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setReserveFeedback(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            {isEn ? 'Close' : 'ปิด'}
          </button>
        </div>
      )}

      {/* =====================================================================
          TWO-COLUMN FACETED LAYOUT (Left Sidebar + Right Results)
         ===================================================================== */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        {/* Mobile Filter Toggle Button */}
        <div className="w-full lg:hidden">
          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-slate-800 dark:text-slate-100 shadow-2xs cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Filter className="w-4 h-4 text-orange-600" />
              <span>{isEn ? 'Filters' : 'ตัวกรองการค้นหา'}</span>
            </span>
            <ChevronDown className={`w-4 h-4 transition-transform ${mobileFilterOpen ? 'rotate-180' : ''}`} />
          </button>
          {mobileFilterOpen && <div className="mt-3">{facetSidebarContent}</div>}
        </div>

        {/* Desktop Faceted Filter Sidebar */}
        <aside className="hidden lg:block w-[272px] xl:w-[285px] shrink-0 lg:sticky lg:top-20">
          {facetSidebarContent}
        </aside>

        {/* Right Results Column */}
        <div className="flex-1 min-w-0 w-full space-y-5">
          {/* Top Results Toolbar (Images 1, 2, 3) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
              {isEn ? (
                <>
                  Showing <span className="text-orange-600 dark:text-orange-400 font-bold">{startIdx.toLocaleString()}</span> to{' '}
                  <span className="text-orange-600 dark:text-orange-400 font-bold">{endIdx.toLocaleString()}</span> of{' '}
                  <span className="text-orange-600 dark:text-orange-400 font-bold">{filteredBooks.length.toLocaleString()}</span>{' '}
                  results
                </>
              ) : (
                <>
                  แสดง <span className="text-orange-600 dark:text-orange-400 font-bold">{startIdx.toLocaleString()}</span> ถึง{' '}
                  <span className="text-orange-600 dark:text-orange-400 font-bold">{endIdx.toLocaleString()}</span> จาก{' '}
                  <span className="text-orange-600 dark:text-orange-400 font-bold">{filteredBooks.length.toLocaleString()}</span>{' '}
                  รายการ
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              {/* Sort Selector (Image 3 options) */}
              <div className="relative flex items-center">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as OpacSortOption)}
                  aria-label={isEn ? 'Sort results' : 'เรียงลำดับผลลัพธ์'}
                  className="appearance-none pl-8 pr-8 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-xs sm:text-[13px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
                >
                  <option value="relevance">{isEn ? 'Relevance' : 'ความเกี่ยวข้อง'}</option>
                  <option value="title_asc">{isEn ? 'Title (A-Z)' : 'ชื่อเรื่อง (ก-ฮ)'}</option>
                  <option value="newest">{isEn ? 'Newest First' : 'ใหม่ที่สุดก่อน'}</option>
                  <option value="oldest">{isEn ? 'Oldest First' : 'เก่าที่สุดก่อน'}</option>
                  <option value="author_asc">{isEn ? 'Author (A-Z)' : 'ผู้แต่ง (ก-ฮ)'}</option>
                  <option value="call_number">{isEn ? 'Call Number' : 'เลขเรียก'}</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
              </div>

              {/* Grid / List View Switcher (Images 1, 2, 3) */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label={isEn ? 'Grid view' : 'มุมมองการ์ด'}
                  title={isEn ? 'Grid view' : 'มุมมองการ์ด'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label={isEn ? 'List view' : 'มุมมองรายการ'}
                  title={isEn ? 'List view' : 'มุมมองรายการ'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Empty State */}
          {paginatedBooks.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3 shadow-xs">
              <Search className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'No resources matched your search' : 'ไม่พบทรัพยากรที่ตรงกับเงื่อนไขการค้นหา'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Try adjusting keywords or clearing filters to explore the full catalog.'
                  : 'ลองเปลี่ยนคำค้นหา หรือล้างตัวกรองเพื่อดูรายการทรัพยากรทั้งหมด'}
              </p>
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition cursor-pointer"
              >
                {isEn ? 'Show All Resources' : 'แสดงรายการทั้งหมด'}
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            /* =================================================================
               GRID VIEW (Matching Image 3: 4-col tall cards + clean covers + Reserve)
               ================================================================= */
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-5">
              {paginatedBooks.map((book) => {
                const totalCopies = Number(book.copy_count || book.copies_list?.length || 1);
                const availCopies = Number(book.available_copy_count ?? 0);
                const statusDesc = resolveBiblioStatusDescription(book.status, biblioStatuses);
                const isAvail =
                  availCopies > 0 || isAvailableBiblioStatus(statusDesc, biblioStatuses);
                const hasCover =
                  book.cover_image &&
                  String(book.cover_image).trim() !== '' &&
                  book.cover_image !== '-';
                const branches: string[] =
                  Array.isArray(book.branches_list) && book.branches_list.length > 0
                    ? book.branches_list
                    : [String(book.library_branch || 'ห้องสมุดหลัก').trim()];
                const listKey = buildOpacBookListKey(book);
                const isSaved = savedMyListKeys.has(listKey);
                const alreadyReserved = isBookReservedByCurrentMember(holdsSummary, book);
                const isReserving = reservingBookId === String(book.id);
                const targetCopy = pickReservableCopy(book);
                const maxHold = Number(targetCopy?.max_hold_count ?? 4);
                const copyHolds = targetCopy ? getCopyActiveHoldCount(holdsSummary, targetCopy) : 0;
                const holdQueueFull = maxHold <= 0 || copyHolds >= maxHold;
                const palette = getGridCoverPalette(String(book.id || book.title));
                const ebookInfo = resolveEbookForBook(book);
                const activeEbookLoan =
                  ebookInfo && opacMemberSession
                    ? memberEbookLoans.find(
                        (l) => l.book_id === ebookInfo.ebookBookId && l.status === 'active'
                      )
                    : null;
                const ebookActiveCount = Number(ebookInfo?.summary?.active_borrowers_count || 0);
                const ebookMaxBorrowers = Number(ebookInfo?.summary?.max_concurrent_borrowers || 10);
                const ebookQuotaFull =
                  Boolean(ebookInfo) && !activeEbookLoan && ebookActiveCount >= ebookMaxBorrowers;
                const isBorrowingEbook =
                  Boolean(ebookInfo) && ebookActionLoadingBookId === ebookInfo?.ebookBookId;

                return (
                  <article
                    key={book.id}
                    onClick={() => onInspectBook(book)}
                    className="group bg-white dark:bg-slate-900 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-orange-300 dark:hover:border-orange-700 transition overflow-hidden flex flex-col cursor-pointer"
                  >
                    {/* Cover / Typographic Art Frame */}
                    <div className="relative aspect-[3/4] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                      {opacConfig.showBookCovers && hasCover ? (
                        <img
                          src={book.cover_image}
                          alt={book.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                        />
                      ) : (
                        <div
                          className={`w-full h-full ${palette} p-3 sm:p-5 flex items-center justify-center text-center`}
                        >
                          <p className="text-xs sm:text-sm font-semibold text-white/95 leading-relaxed line-clamp-4">
                            {book.title}
                          </p>
                        </div>
                      )}

                      {/* Top-right Save/Bookmark Circular Icon (Image 3) */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleOpacMyListItem(book, 'bookmark');
                        }}
                        title={isSaved ? (isEn ? 'Saved in My List' : 'บันทึกไว้แล้ว') : isEn ? 'Save to My List' : 'บันทึก'}
                        aria-label={isSaved ? 'ลบออกจากรายการบันทึก' : 'บันทึกหนังสือ'}
                        className={`absolute top-2 right-2 sm:top-3 sm:right-3 w-7 h-7 sm:w-8 sm:h-8 rounded-full shadow-md flex items-center justify-center transition cursor-pointer ${
                          isSaved
                            ? 'bg-orange-600 text-white'
                            : 'bg-white/95 text-orange-600 hover:bg-orange-50'
                        }`}
                      >
                        {isSaved ? (
                          <Bookmark className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                        ) : (
                          <BookmarkPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        )}
                      </button>
                    </div>

                    {/* Card Metadata Body */}
                    <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between gap-2 sm:gap-3">
                      <div className="space-y-0.5 sm:space-y-1">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">
                          {book.title}
                        </h3>
                        <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 truncate">
                          {book.author || '-'}
                        </p>
                        <p className="text-[10px] sm:text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                          {formatFullCallNumber(book) || book.call_number || '-'}
                        </p>
                        <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {branches[0]}
                        </p>
                      </div>

                      <div className="space-y-1.5 sm:space-y-2 pt-2 sm:pt-2.5 border-t border-slate-100 dark:border-slate-800">
                        {/* Clean unboxed metadata row */}
                        <div className="flex items-center justify-between gap-1 sm:gap-2 text-[10px] sm:text-[11px]">
                          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium truncate">
                            <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span className="truncate">
                              {book.has_ebook ? 'E-book' : book.resource_type || 'Book'}
                            </span>
                          </span>
                          {opacConfig.showAvailabilityBadge && (
                            <span
                              className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                                isAvail
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {isAvail
                                  ? isEn
                                    ? 'Available'
                                    : 'พร้อมบริการ'
                                  : isEn
                                    ? 'Checked out'
                                    : totalCopies > 1
                                      ? `0/${totalCopies} ว่าง`
                                      : statusDesc}
                              </span>
                            </span>
                          )}
                        </div>

                        {/* E-book Borrow / Read / Waitlist Button (Only when book has attached E-book) */}
                        {ebookInfo && (
                          <button
                            type="button"
                            disabled={ebookQuotaFull || isBorrowingEbook}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (activeEbookLoan) {
                                onOpenEbookReader?.({
                                  bookId: ebookInfo.ebookBookId,
                                  title: book.title,
                                  author: book.author,
                                  dueDate: activeEbookLoan.due_date,
                                });
                              } else {
                                handleRequestBorrowEbook(
                                  e,
                                  book,
                                  ebookInfo.ebookBookId,
                                  ebookInfo.summary.loan_days || 7
                                );
                              }
                            }}
                            className={`w-full py-1.5 sm:py-2 px-2 sm:px-3 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition whitespace-nowrap ${
                              ebookQuotaFull
                                ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer disabled:opacity-60'
                            }`}
                          >
                            {isBorrowingEbook ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <BookOpen className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {activeEbookLoan
                                ? isEn
                                  ? 'Read'
                                  : 'อ่าน'
                                : ebookQuotaFull
                                  ? isEn
                                    ? 'Waitlist'
                                    : 'รอคิวยืม'
                                  : isEn
                                    ? 'Borrow E-book'
                                    : 'ยืม E-book'}
                            </span>
                          </button>
                        )}

                        {/* Self-Reserve Button */}
                        <button
                          type="button"
                          disabled={alreadyReserved || isReserving || holdQueueFull}
                          onClick={(e) => void handleReserveBook(e, book)}
                          className={`w-full py-1.5 sm:py-2 px-2 sm:px-3 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                            alreadyReserved
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : holdQueueFull
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                                : 'bg-orange-600 hover:bg-orange-700 text-white shadow-2xs'
                          }`}
                        >
                          {isReserving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : alreadyReserved ? (
                            <BookmarkCheck className="w-3.5 h-3.5" />
                          ) : (
                            <CalendarClock className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {alreadyReserved
                              ? isEn
                                ? 'Reserved'
                                : 'จองแล้ว'
                              : holdQueueFull
                                ? maxHold <= 0
                                  ? isEn
                                    ? 'Not Reservable'
                                    : 'ไม่เปิดจอง'
                                  : isEn
                                    ? 'Queue Full'
                                    : 'คิวจองเต็ม'
                                : isEn
                                  ? 'Reserve'
                                  : 'จองหนังสือ'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* =================================================================
               LIST VIEW (Matching Images 1 & 2: Left cover + Structured Metadata + Reserve & Save)
               ================================================================= */
            <div className="space-y-4">
              {paginatedBooks.map((book) => {
                const totalCopies = Number(book.copy_count || book.copies_list?.length || 1);
                const availCopies = Number(book.available_copy_count ?? 0);
                const statusDesc = resolveBiblioStatusDescription(book.status, biblioStatuses);
                const isAvail =
                  availCopies > 0 || isAvailableBiblioStatus(statusDesc, biblioStatuses);
                const hasCover =
                  book.cover_image &&
                  String(book.cover_image).trim() !== '' &&
                  book.cover_image !== '-';
                const branches: string[] =
                  Array.isArray(book.branches_list) && book.branches_list.length > 0
                    ? book.branches_list
                    : [String(book.library_branch || 'ห้องสมุดหลัก').trim()];
                const listKey = buildOpacBookListKey(book);
                const isSaved = savedMyListKeys.has(listKey);
                const alreadyReserved = isBookReservedByCurrentMember(holdsSummary, book);
                const isReserving = reservingBookId === String(book.id);
                const targetCopy = pickReservableCopy(book);
                const maxHold = Number(targetCopy?.max_hold_count ?? 4);
                const copyHolds = targetCopy ? getCopyActiveHoldCount(holdsSummary, targetCopy) : 0;
                const holdQueueFull = maxHold <= 0 || copyHolds >= maxHold;
                const palette = getGridCoverPalette(String(book.id || book.title));
                const publisherLine = [book.publisher, book.publication_year]
                  .map((v) => String(v || '').trim())
                  .filter((v) => v && v !== '-')
                  .join(', ');
                const ebookInfo = resolveEbookForBook(book);
                const activeEbookLoan =
                  ebookInfo && opacMemberSession
                    ? memberEbookLoans.find(
                        (l) => l.book_id === ebookInfo.ebookBookId && l.status === 'active'
                      )
                    : null;
                const ebookActiveCount = Number(ebookInfo?.summary?.active_borrowers_count || 0);
                const ebookMaxBorrowers = Number(ebookInfo?.summary?.max_concurrent_borrowers || 10);
                const ebookQuotaFull =
                  Boolean(ebookInfo) && !activeEbookLoan && ebookActiveCount >= ebookMaxBorrowers;
                const isBorrowingEbook =
                  Boolean(ebookInfo) && ebookActionLoadingBookId === ebookInfo?.ebookBookId;

                return (
                  <article
                    key={book.id}
                    onClick={() => onInspectBook(book)}
                    className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-orange-300 dark:hover:border-orange-700 transition overflow-hidden flex flex-col sm:flex-row cursor-pointer"
                  >
                    {/* Left Cover Column (Image 2) */}
                    {opacConfig.showBookCovers && (
                      <div className="sm:w-44 md:w-48 shrink-0 bg-slate-50/90 dark:bg-slate-800/50 p-4 flex items-center justify-center border-b sm:border-b-0 sm:border-r border-slate-100 dark:border-slate-800">
                        <div className="w-32 sm:w-full max-w-[152px] aspect-[3/4] rounded-xl overflow-hidden shadow-sm border border-slate-200/70 dark:border-slate-700">
                          {hasCover ? (
                            <img
                              src={book.cover_image}
                              alt={book.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            />
                          ) : (
                            <div
                              className={`w-full h-full ${palette} p-3 flex items-center justify-center text-center`}
                            >
                              <span className="text-xs font-semibold text-white/95 line-clamp-4 leading-snug">
                                {book.title}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Right Bibliographic Body (Image 2) */}
                    <div className="flex-1 p-5 flex flex-col justify-between min-w-0">
                      <div>
                        <h3 className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors">
                          {book.title}
                        </h3>

                        <dl className="mt-3.5 grid grid-cols-[96px_1fr] sm:grid-cols-[118px_1fr] gap-x-3 gap-y-1.5 text-xs sm:text-[13px]">
                          <dt className="font-semibold text-slate-600 dark:text-slate-400">
                            {isEn ? 'Author' : 'ผู้แต่ง'}
                          </dt>
                          <dd className="text-slate-800 dark:text-slate-200 truncate">
                            {book.author || '-'}
                          </dd>

                          {book.subtitle && String(book.subtitle).trim() !== '-' && (
                            <>
                              <dt className="font-semibold text-slate-600 dark:text-slate-400">
                                {isEn ? 'Other Title' : 'ชื่อเรื่องอื่น'}
                              </dt>
                              <dd className="text-slate-700 dark:text-slate-300 truncate">
                                {book.subtitle}
                              </dd>
                            </>
                          )}

                          {publisherLine && (
                            <>
                              <dt className="font-semibold text-slate-600 dark:text-slate-400">
                                {isEn ? 'Publisher' : 'สำนักพิมพ์'}
                              </dt>
                              <dd className="text-slate-700 dark:text-slate-300 truncate">
                                {publisherLine}
                              </dd>
                            </>
                          )}

                          <dt className="font-semibold text-slate-600 dark:text-slate-400">
                            {isEn ? 'Call Number' : 'เลขเรียก'}
                          </dt>
                          <dd className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {formatFullCallNumber(book) || book.call_number || '-'}
                          </dd>

                          <dt className="font-semibold text-slate-600 dark:text-slate-400">
                            {isEn ? 'Branch' : 'สาขาห้องสมุด'}
                          </dt>
                          <dd className="text-slate-700 dark:text-slate-300 space-y-0.5">
                            {branches.map((br) => (
                              <div key={br} className="flex items-center gap-1.5">
                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                <span className="truncate">{br}</span>
                              </div>
                            ))}
                          </dd>
                        </dl>
                      </div>

                      {/* Bottom Footer Row (Image 2 + Reserve button) */}
                      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                            <BookOpen className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span>
                              {book.has_ebook
                                ? `${book.resource_type || 'Book'} · E-book`
                                : book.resource_type || 'Book'}
                            </span>
                          </span>

                          {opacConfig.showAvailabilityBadge && (
                            <span
                              className={`inline-flex items-center gap-1.5 font-bold tabular-nums ${
                                isAvail
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>
                                {totalCopies > 1
                                  ? isAvail
                                    ? isEn
                                      ? `Available (${availCopies}/${totalCopies})`
                                      : `พร้อมบริการ (${availCopies}/${totalCopies} ฉบับ)`
                                    : isEn
                                      ? `Checked out (0/${totalCopies})`
                                      : `ไม่ว่าง (0/${totalCopies} ฉบับ)`
                                  : isAvail
                                    ? isEn
                                      ? 'Available'
                                      : 'พร้อมบริการ'
                                    : statusDesc}
                              </span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {ebookInfo && (
                            <button
                              type="button"
                              disabled={ebookQuotaFull || isBorrowingEbook}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (activeEbookLoan) {
                                  onOpenEbookReader?.({
                                    bookId: ebookInfo.ebookBookId,
                                    title: book.title,
                                    author: book.author,
                                    dueDate: activeEbookLoan.due_date,
                                  });
                                } else {
                                  handleRequestBorrowEbook(
                                    e,
                                    book,
                                    ebookInfo.ebookBookId,
                                    ebookInfo.summary.loan_days || 7
                                  );
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                                ebookQuotaFull
                                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer disabled:opacity-60'
                              }`}
                            >
                              {isBorrowingEbook ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <BookOpen className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {activeEbookLoan
                                  ? isEn
                                    ? 'Read'
                                    : 'อ่าน'
                                  : ebookQuotaFull
                                    ? isEn
                                      ? 'Waitlist'
                                      : 'รอคิวยืม'
                                    : isEn
                                      ? 'Borrow E-book'
                                      : 'ยืม E-book'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={alreadyReserved || isReserving || holdQueueFull}
                            onClick={(e) => void handleReserveBook(e, book)}
                            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                              alreadyReserved
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : holdQueueFull
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                                  : 'bg-orange-600 hover:bg-orange-700 text-white shadow-2xs'
                            }`}
                          >
                            {isReserving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : alreadyReserved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <CalendarClock className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {alreadyReserved
                                ? isEn
                                  ? 'Reserved'
                                  : 'จองแล้ว'
                                : holdQueueFull
                                  ? maxHold <= 0
                                    ? isEn
                                      ? 'Not Reservable'
                                      : 'ไม่เปิดจอง'
                                    : isEn
                                      ? 'Queue Full'
                                      : 'คิวจองเต็ม'
                                  : isEn
                                    ? 'Reserve'
                                    : 'จองหนังสือ'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleOpacMyListItem(book, 'bookmark');
                            }}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                              isSaved
                                ? 'border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {isSaved ? (
                              <Bookmark className="w-3.5 h-3.5 fill-current" />
                            ) : (
                              <BookmarkPlus className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isSaved
                                ? isEn
                                  ? 'Saved'
                                  : 'บันทึกแล้ว'
                                : isEn
                                  ? 'Save'
                                  : 'บันทึก'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
              <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                {isEn
                  ? `Page ${safePage} of ${totalPages} (${filteredBooks.length.toLocaleString()} items)`
                  : `หน้า ${safePage} / ${totalPages} (${filteredBooks.length.toLocaleString()} รายการ)`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Previous' : 'ก่อนหน้า'}</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <span>{isEn ? 'Next' : 'ถัดไป'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* E-book Borrow Confirmation Popup */}
      <EbookBorrowConfirmModal
        target={pendingEbookBorrow}
        isSubmitting={Boolean(
          pendingEbookBorrow && ebookActionLoadingBookId === pendingEbookBorrow.ebookBookId
        )}
        uiLang={uiLang}
        onCancel={() => setPendingEbookBorrow(null)}
        onConfirm={handleConfirmBorrowEbook}
      />
    </div>
  );
};

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  BookOpen,
  Search,
  Plus,
  Trash2,
  Award,
  Upload,
  Sparkles,
  Folder,
  AlertTriangle,
  Check,
  Edit3,
  RefreshCw,
  FileSpreadsheet,
  FileDown,
  Barcode,
  CheckSquare,
  Square,
  Star,
  Wrench,
  Eye,
  X,
  LayoutList,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Info,
  ListFilter,
  Copy,
  Database,
  FileText,
  ImageIcon,
  Loader2,
  CheckCircle2,
  Tags,
  Users,
  ShieldCheck,
  Library,
  ClipboardPaste,
  Building,
  XCircle,
  SlidersHorizontal,
  RotateCw
} from 'lucide-react';
import defaultHeroBackdropImg from '../assets/images/library_header_banner_1795332126353.jpg';
import {
  DEFAULT_OPAC_SETTINGS,
  loadPortalConfigFromDb,
  type OpacSettingsConfig,
} from '../types/systemAdminPortal';
import { AlphabeticSearchModal } from './OpacSearchModals';
import {
  EbookMarcSection,
  createEmptyEbookFormState,
  type EbookFormState,
} from './EbookMarcSection';
import {
  DEFAULT_STORAGE_LOCATIONS,
  DEFAULT_RESOURCE_TYPES,
  DEFAULT_BRANCHES,
  EBOOK_RESOURCE_TYPE_NAME,
  isEbookResourceTypeLabel,
} from './SystemAdminPanel';
import {
  Marc21Record,
  generateThaiCutter,
  generateMarcTagsFromRecord,
  normalizeStorageLocation,
  normalizeResourceType,
  normalizeLibraryBranch,
  getAutoResourceTypeForStorageLocation,
  getAutoResourceTypeForDdc,
  resolveResourceTypeWithDdc,
  getAutoStorageLocationForDdc,
  resolveStorageLocationWithDdc
} from '../../api/generate-marc21';
import {
  BiblioStatusItem,
  DEFAULT_BIBLIO_STATUSES,
  fetchBiblioStatusesFromDatabase,
  getDefaultBiblioStatus,
  getReturnCartBiblioStatus,
  isCheckedOutStatus,
  resolveBiblioStatusDescription,
  isAvailableBiblioStatus
} from '../utils/systemAdminSqlGenerator';
import {
  formatAccessionNo,
  calculateThaiCutter,
  findExistingAuthorBaseCutter,
  getExistingOrCalculatedCutter,
  getAutoDdcForStorageLocation,
  getAuthorTitleWorkMark,
  getPureAuthorCutter,
  STANDARD_LIBRARY_AUTHORS,
  STANDARD_SUBJECT_DDC_MAPPINGS,
  DEFAULT_SUBJECT_HEADINGS,
  STANDARD_700_ROLES_LIST,
  parseAddedEntry700Parts,
  formatAddedEntry700,
  attachRoleToAddedEntry700,
  extractAllSubjectsAndDdc,
  isCorporateAuthor,
  isSameBookForCopy,
  getBookCopyGroupKey,
  MARC21_COLUMNS
} from './Marc21Generator';
import { DdcClassificationModal } from './DdcClassificationModal';
import { ReturnBookScanView } from './ReturnBookScanView';
import { CatalogHealthCenter } from './CatalogHealthCenter';
import { supabase } from '../../supabaseClient';

export interface AdvancedConditionRow {
  id: string;
  operator: 'AND' | 'OR' | 'NOT';
  field: string;
  value: string;
}

interface ReturnBookScanResult {
  success: boolean;
  notCheckedOut?: boolean;
  currentStatus?: string;
  book?: any;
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
}

interface ReturnSessionLogItem {
  id: string;
  bookId: string;
  time: string;
  barcode: string;
  title: string;
  copy_detail: string;
  resource_type: string;
  borrowerName: string;
  borrowerGrade: string;
  borrowerId: string;
  operatorName: string;
  previousStatus: string;
  newStatus: string;
  overdueDays: number;
  fineAmount: number;
  remark: string;
  shelvedAt?: string;
}

interface CatalogingModulePanelProps {
  activeSubItemId: string;
  books: any[];
  categories: { id: string; name: string }[];
  biblioStatuses?: BiblioStatusItem[];
  branchesList?: string[];
  currentOperatorUsername?: string;
  onReturnBook?: (codeOrBookId: string) => Promise<ReturnBookScanResult>;
  onShelveReturnBooks?: (payload: { bookIds?: string[]; logIds?: string[]; shelveAll?: boolean }) => Promise<any>;
  onQuickCheckoutBook?: (payload: {
    code: string;
    borrowerName: string;
    borrowerGrade: string;
    borrowerId?: string;
    dueDate: string;
    finePerDay?: number;
  }) => Promise<{ success: boolean; book?: any; error?: string }>;
  onEditBook: (book: any) => void | Promise<void>;
  onDeleteBook: (book: any) => void;
  onBulkDeleteBooks: (bookIds: string[]) => void | Promise<void>;
  onUpdateBookStatus: (bookId: string, newStatus: string, note?: string) => void | Promise<void>;
  onBookUpdatedDirectly?: (updatedBook: any) => void;
  onAddBookRecord: (bookData: any) => void | Promise<void>;
  onOpenDetail: (book: any) => void;
  onSwitchToMarc21AI: () => void;
  onSelectSubItemId: (subItemId: string) => void;
  onOpenMemberProfile?: (mbrid: number) => void;
  externalSelectedBook?: any | null;
  // Excel/CSV import props from App
  excelFileName: string;
  excelPreviewData: any[];
  setExcelPreviewData?: React.Dispatch<React.SetStateAction<any[]>>;
  isImporting: boolean;
  isExportingExcel: boolean;
  csvInput: string;
  setCsvInput: (val: string) => void;
  handleExcelFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleCsvImport: () => void;
  handleImportExcelBooks: (overrideBooks?: any[]) => Promise<any>;
  clearExcelPreview: () => void;
  downloadSampleExcel: () => void;
  handleExportAllBooksToExcel: () => void;
}

export const formatSubjectList = (sub1?: string, sub2?: string, sub3?: string): string => {
  const subs = [sub1, sub2, sub3].filter(Boolean).map(s => String(s).trim()).filter(Boolean);
  if (subs.length === 0) return '-';
  if (subs[0].startsWith('[') && subs[0].endsWith(']')) {
    return subs[0];
  }
  return JSON.stringify(subs);
};

export const BookCoverItem: React.FC<{
  book: any;
  mode: 'list' | 'grid';
  onPreview?: () => void;
}> = ({ book, mode, onPreview }) => {
  const [imgError, setImgError] = useState(false);
  const rawCover = typeof book.cover_image === 'string' ? book.cover_image.trim() : '';
  const hasCover = rawCover !== '' && rawCover !== '-' && !rawCover.includes('default-cover') && !imgError;

  if (mode === 'list') {
    return (
      <div className="shrink-0 w-32 h-44 sm:w-36 sm:h-48 md:w-40 md:h-52 bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-600 shadow-2xs overflow-hidden flex items-center justify-center relative p-1">
        {hasCover ? (
          <img
            src={rawCover}
            alt={book.title}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover rounded-xs"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#3b7389] via-[#488399] to-[#2c5f73] p-2.5 text-white flex flex-col justify-between rounded-xs relative border border-white/25 shadow-inner select-none overflow-hidden">
            <div className="space-y-1 z-10">
              <span className="text-[8px] font-mono font-bold text-teal-200 bg-white/10 px-1 py-0.5 rounded border border-white/20 inline-block">
                {book.call_number || '000'}
              </span>
              <h5 className="font-bold text-xs leading-tight text-white line-clamp-3">
                {book.title}
              </h5>
              {book.subtitle && (
                <p className="text-[9px] text-teal-100 line-clamp-1">{book.subtitle}</p>
              )}
            </div>

            <div className="z-10 flex items-end justify-between border-t border-white/20 pt-1">
              <div className="text-[8px] font-black tracking-wider uppercase text-white/90 leading-tight">
                BOOK<br />COVER
              </div>
              <div className="text-[8px] text-teal-200 truncate max-w-[70px]">
                {book.author}
              </div>
            </div>

            <div className="absolute right-0.5 top-1/2 -translate-y-1/2 text-[7px] font-bold tracking-widest uppercase text-white/25 rotate-90 origin-center pointer-events-none">
              BOOK COVER
            </div>
          </div>
        )}
      </div>
    );
  }

  // Grid / Card Mode Cover
  return (
    <div className="aspect-[3/4] w-full rounded-xl overflow-hidden relative bg-slate-100 dark:bg-slate-800 flex items-center justify-center my-2 shadow-inner border border-slate-100 dark:border-slate-800 group">
      {hasCover ? (
        <img
          src={rawCover}
          alt={book.title}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#3b7389] via-[#488399] to-[#2c5f73] p-3 text-white flex flex-col justify-between relative border border-white/20 shadow-inner select-none overflow-hidden">
          <div className="space-y-1 z-10">
            <span className="text-[8px] font-mono font-bold text-teal-200 bg-white/10 px-1.5 py-0.5 rounded border border-white/20 inline-block">
              {book.call_number || '000'}
            </span>
            <h5 className="font-bold text-xs leading-tight text-white line-clamp-3">
              {book.title}
            </h5>
          </div>
          <div className="z-10 border-t border-white/20 pt-1 text-[9px] text-teal-100 truncate">
            {book.author}
          </div>
        </div>
      )}

      {onPreview && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onPreview();
          }}
          className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition flex items-center justify-center cursor-pointer"
        >
          <span className="px-3 py-1 bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 text-xs font-bold rounded shadow-sm hover:bg-white dark:hover:bg-slate-800">
            Preview
          </span>
        </button>
      )}
    </div>
  );
};

export const CatalogingModulePanel: React.FC<CatalogingModulePanelProps> = ({
  activeSubItemId,
  books,
  categories,
  biblioStatuses,
  branchesList,
  currentOperatorUsername,
  onReturnBook,
  onShelveReturnBooks,
  onQuickCheckoutBook,
  onEditBook,
  onDeleteBook,
  onBulkDeleteBooks,
  onUpdateBookStatus,
  onBookUpdatedDirectly,
  onAddBookRecord,
  onOpenDetail,
  onSwitchToMarc21AI,
  onSelectSubItemId,
  onOpenMemberProfile,
  externalSelectedBook,
  excelFileName,
  excelPreviewData,
  setExcelPreviewData,
  isImporting,
  isExportingExcel,
  csvInput,
  setCsvInput,
  handleExcelFileUpload,
  handleCsvImport,
  handleImportExcelBooks,
  clearExcelPreview,
  downloadSampleExcel,
  handleExportAllBooksToExcel
}) => {
  // ---------------------------------------------------------------------------
  // 0. Configurable Banner Background from OPAC Settings (catalogingSearchBannerBgUrl)
  // ---------------------------------------------------------------------------
  const [catalogingBannerBgUrl, setCatalogingBannerBgUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_opac_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return String(parsed?.catalogingSearchBannerBgUrl || '');
      }
    } catch {}
    return '';
  });

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<OpacSettingsConfig>('opac_settings', 'iab_sys_opac_settings', DEFAULT_OPAC_SETTINGS).then(
      loaded => {
        if (active && loaded) {
          setCatalogingBannerBgUrl(String(loaded.catalogingSearchBannerBgUrl || ''));
        }
      }
    );
    const onOpacUpdated = (e: Event) => {
      const detail = (e as CustomEvent).detail as Partial<OpacSettingsConfig> | undefined;
      if (detail && 'catalogingSearchBannerBgUrl' in detail) {
        setCatalogingBannerBgUrl(String(detail.catalogingSearchBannerBgUrl || ''));
      } else {
        loadPortalConfigFromDb<OpacSettingsConfig>('opac_settings', 'iab_sys_opac_settings', DEFAULT_OPAC_SETTINGS, {
          forceRefresh: true
        }).then(loaded => {
          if (active && loaded) setCatalogingBannerBgUrl(String(loaded.catalogingSearchBannerBgUrl || ''));
        });
      }
    };
    window.addEventListener('iab_opac_settings_updated', onOpacUpdated);
    return () => {
      active = false;
      window.removeEventListener('iab_opac_settings_updated', onOpacUpdated);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 1. Dynamic Storage Locations, Resource Types, Branches & Biblio Statuses from DB
  // ---------------------------------------------------------------------------
  const getSavedStorageLocations = (): string[] => {
    try {
      const saved = localStorage.getItem('iab_sys_storage_locations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const list = parsed.map((l: any) => (l.description || l.name || '').trim()).filter(Boolean);
          if (list.length > 0) return list;
        }
      }
    } catch {}
    return DEFAULT_STORAGE_LOCATIONS.map(l => l.description);
  };

  const getSavedResourceTypes = (): string[] => {
    try {
      const saved = localStorage.getItem('iab_sys_resource_types');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const names = parsed.map((r: any) => (r.description || r.name || '').trim()).filter(Boolean);
          if (names.length > 0) return Array.from(new Set(names));
        }
      }
    } catch {}
    return DEFAULT_RESOURCE_TYPES.map((r: any) => r.description || r.name);
  };

  const getSavedBranches = (): string[] => {
    if (branchesList && branchesList.length > 0) return branchesList;
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const names = parsed.map((b: any) => (b.description || b.name || '').trim()).filter(Boolean);
          if (names.length > 0) return Array.from(new Set(names));
        }
      }
    } catch {}
    return DEFAULT_BRANCHES.map((b: any) => b.description || b.name);
  };

  const getSavedGradesPositions = (): string[] => {
    try {
      const saved = localStorage.getItem('iab_sys_grades_positions');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const names = parsed.map((g: any) => (g.name || g.description || '').trim()).filter(Boolean);
          if (names.length > 0) return Array.from(new Set(names));
        }
      }
    } catch {}
    return [];
  };

  const [storageLocationsList, setStorageLocationsList] = useState<string[]>(getSavedStorageLocations);
  const [resourceTypesList, setResourceTypesList] = useState<string[]>(getSavedResourceTypes);
  const [branchesOptions, setBranchesOptions] = useState<string[]>(getSavedBranches);
  const [gradesSuggestionsList, setGradesSuggestionsList] = useState<string[]>(getSavedGradesPositions);
  const [localBiblioStatuses, setLocalBiblioStatuses] = useState<BiblioStatusItem[]>(
    biblioStatuses && biblioStatuses.length > 0 ? biblioStatuses : DEFAULT_BIBLIO_STATUSES
  );

  useEffect(() => {
    if (biblioStatuses && biblioStatuses.length > 0) {
      setLocalBiblioStatuses(biblioStatuses);
    }
  }, [biblioStatuses]);

  useEffect(() => {
    if (branchesList && branchesList.length > 0) {
      setBranchesOptions(branchesList);
    }
  }, [branchesList]);

  useEffect(() => {
    let mounted = true;
    fetchBiblioStatusesFromDatabase().then(sts => {
      if (mounted && sts.length > 0) {
        setLocalBiblioStatuses(sts);
      }
    });
    return () => {
      mounted = false;
    };
  }, [activeSubItemId]);

  useEffect(() => {
    const syncAdminMasterData = () => {
      const nextLocs = getSavedStorageLocations();
      const nextResTypes = getSavedResourceTypes();
      const nextBranches = getSavedBranches();
      setStorageLocationsList(nextLocs);
      setResourceTypesList(nextResTypes);
      setBranchesOptions(nextBranches);
      setBibForm(prev => ({
        ...prev,
        category: normalizeStorageLocation(prev.category),
        resource_type: normalizeResourceType(prev.resource_type)
      }));
      setAdvStorageLocation(prev => (prev === 'ALL' ? 'ALL' : normalizeStorageLocation(prev)));
      setAdvResourceType(prev => (prev === 'ALL' ? 'ALL' : normalizeResourceType(prev)));
      setAiDefaultLocation(prev => normalizeStorageLocation(prev));
      setMarcoDefaultLocation(prev => normalizeStorageLocation(prev));
      setMarcoDefaultResType(prev => normalizeResourceType(prev));
      setImportDefaultStorage(prev => (nextLocs.includes(prev) ? prev : (nextLocs[0] || normalizeStorageLocation(prev))));
      setImportDefaultResourceType(prev => (nextResTypes.includes(prev) ? prev : (nextResTypes[0] || normalizeResourceType(prev))));
      setImportDefaultBranch(prev => (nextBranches.includes(prev) ? prev : (nextBranches[0] || prev)));
      setGradesSuggestionsList(getSavedGradesPositions());
    };
    window.addEventListener('iab_storage_locations_updated', syncAdminMasterData);
    window.addEventListener('iab_resource_types_updated', syncAdminMasterData);
    window.addEventListener('iab_branches_updated', syncAdminMasterData);
    window.addEventListener('iab_grades_positions_updated', syncAdminMasterData);
    window.addEventListener('iab_cascade_rename', syncAdminMasterData);
    window.addEventListener('storage', syncAdminMasterData);
    return () => {
      window.removeEventListener('iab_storage_locations_updated', syncAdminMasterData);
      window.removeEventListener('iab_resource_types_updated', syncAdminMasterData);
      window.removeEventListener('iab_branches_updated', syncAdminMasterData);
      window.removeEventListener('iab_grades_positions_updated', syncAdminMasterData);
      window.removeEventListener('iab_cascade_rename', syncAdminMasterData);
      window.removeEventListener('storage', syncAdminMasterData);
    };
  }, []);


  // ---------------------------------------------------------------------------
  // 2. State for "ค้นหา" (adm_search) - Sleek Library Banner + Unified Search
  // ---------------------------------------------------------------------------
  const [barcodeInput, setBarcodeInput] = useState('');
  const [keywordField, setKeywordField] = useState('all');
  const [keywordInput, setKeywordInput] = useState('');
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [showCatalogAlphaModal, setShowCatalogAlphaModal] = useState(false);
  const [searchWithinResults, setSearchWithinResults] = useState(false);
  const [withinResultFilters, setWithinResultFilters] = useState<Array<{ field: string; query: string }>>([]);
  const [catalogAlphaFilter, setCatalogAlphaFilter] = useState('');
  const [sortCatalogAlpha, setSortCatalogAlpha] = useState(false);

  const [advPrimaryField, setAdvPrimaryField] = useState('title');
  const [advPrimaryValue, setAdvPrimaryValue] = useState('');
  const [advConditions, setAdvConditions] = useState<AdvancedConditionRow[]>([
    { id: 'cond_1', operator: 'AND', field: 'title', value: '' }
  ]);
  const [advPubYear, setAdvPubYear] = useState('');
  const [advLanguage, setAdvLanguage] = useState('ALL');
  const [advResourceType, setAdvResourceType] = useState('ALL');
  const [advStorageLocation, setAdvStorageLocation] = useState('ALL');
  const [advStartDate, setAdvStartDate] = useState('');
  const [advEndDate, setAdvEndDate] = useState('');

  // Side Facet Filter state (live dynamic facets matching /opac/search behavior)
  const [selectedFacetResourceType, setSelectedFacetResourceType] = useState<string>('ALL');
  const [selectedFacetStorageLocation, setSelectedFacetStorageLocation] = useState<string>('ALL');
  const [selectedFacetBranch, setSelectedFacetBranch] = useState<string>('ALL');
  const [selectedFacetSubject, setSelectedFacetSubject] = useState<string>('ALL');
  const [selectedFacetAuthor, setSelectedFacetAuthor] = useState<string>('ALL');
  const [selectedFacetPublisher, setSelectedFacetPublisher] = useState<string>('ALL');
  const [selectedFacetLanguage, setSelectedFacetLanguage] = useState<string>('ALL');
  const [selectedFacetPubYear, setSelectedFacetPubYear] = useState<string>('ALL');
  const [selectedFacetYearRange, setSelectedFacetYearRange] = useState<{ min: number | null; max: number | null }>({
    min: null,
    max: null
  });
  const [yearRangeDraft, setYearRangeDraft] = useState<{ min: string; max: string }>({ min: '', max: '' });
  const [expandedCatalogFacets, setExpandedCatalogFacets] = useState<Record<string, boolean>>({});
  const [failedCoverIds, setFailedCoverIds] = useState<Record<string, boolean>>({});
  const [isRotatingCover, setIsRotatingCover] = useState<boolean>(false);
  const [ebookPublicMap, setEbookPublicMap] = useState<Record<string, { has_ebook?: boolean }>>({});

  useEffect(() => {
    let active = true;
    const loadEbookIndex = () => {
      fetch('/api/auth/admin/ebook-public-index')
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (active && data?.ebooks && typeof data.ebooks === 'object') {
            setEbookPublicMap(data.ebooks);
          }
        })
        .catch(() => {});
    };
    loadEbookIndex();
    window.addEventListener('iab_ebook_index_updated', loadEbookIndex);
    return () => {
      active = false;
      window.removeEventListener('iab_ebook_index_updated', loadEbookIndex);
    };
  }, []);

  const handleClearFacetFilters = () => {
    setSelectedFacetResourceType('ALL');
    setSelectedFacetStorageLocation('ALL');
    setSelectedFacetBranch('ALL');
    setSelectedFacetSubject('ALL');
    setSelectedFacetAuthor('ALL');
    setSelectedFacetPublisher('ALL');
    setSelectedFacetLanguage('ALL');
    setSelectedFacetPubYear('ALL');
    setSelectedFacetYearRange({ min: null, max: null });
    setYearRangeDraft({ min: '', max: '' });
  };

  // Handle "ย้อนกลับ" (adm_back) sidebar tab navigation
  useEffect(() => {
    if (activeSubItemId === 'adm_back') {
      onSelectSubItemId('adm_search');
    }
  }, [activeSubItemId, onSelectSubItemId]);

  const [activeSearchMode, setActiveSearchMode] = useState<'none' | 'barcode' | 'keyword' | 'advanced'>('none');
  const [toastNotice, setToastNotice] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showNotice = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastNotice({ msg, type });
    setTimeout(() => setToastNotice(prev => (prev?.msg === msg ? null : prev)), type === 'error' ? 5500 : 3500);
  };

  const handleAddConditionRow = () => {
    setAdvConditions(prev => [
      ...prev,
      { id: `cond_${Date.now()}_${prev.length}`, operator: 'AND', field: 'title', value: '' }
    ]);
  };

  const handleRemoveConditionRow = (id: string) => {
    if (advConditions.length <= 1) return;
    setAdvConditions(prev => prev.filter(c => c.id !== id));
  };

  // Selected Book for "จัดการบรรณานุกรม" (adm_manage_bib) & "แก้ไขข้อมูลรายการบรรณานุกรม" (adm_edit_bib)
  const [selectedBook, setSelectedBook] = useState<any>(() => {
    if (externalSelectedBook) return externalSelectedBook;
    if (books && books.length > 0) {
      const drEgg = books.find(b => String(b.title || '').includes('Dr.Egg'));
      return drEgg || books[0];
    }
    return null;
  });

  useEffect(() => {
    if (!externalSelectedBook) return;
    if (externalSelectedBook.__fromCoverScanner) {
      setBibForm((prev) => ({
        ...createInitialBibForm(),
        title: externalSelectedBook.title || prev.title,
        author: externalSelectedBook.author || prev.author,
        publisher: externalSelectedBook.publisher || prev.publisher,
        cover_image: externalSelectedBook.cover_image || prev.cover_image,
        description: externalSelectedBook.description || prev.description,
      }));
      return;
    }
    const match = books.find(
      b =>
        (externalSelectedBook.id && b.id === externalSelectedBook.id) ||
        (externalSelectedBook.accession_no && b.accession_no === externalSelectedBook.accession_no) ||
        (externalSelectedBook.barcode && b.barcode === externalSelectedBook.barcode)
    );
    setSelectedBook(match || externalSelectedBook);
  }, [externalSelectedBook, books]);

  useEffect(() => {
    if (!books || books.length === 0) return;
    if (!selectedBook) {
      const drEgg = books.find(b => String(b.title || '').includes('Dr.Egg'));
      setSelectedBook(drEgg || books[0]);
      return;
    }
    if (activeSubItemId !== 'adm_edit_bib') {
      const fresh = books.find(
        b =>
          b.id === selectedBook.id ||
          (selectedBook.accession_no && b.accession_no === selectedBook.accession_no)
      );
      if (fresh && fresh !== selectedBook) {
        setSelectedBook(fresh);
      }
    }
  }, [books, selectedBook, activeSubItemId]);

  // Live Book Reservations Queue for adm_reservations
  const [bookReservations, setBookReservations] = useState<any[]>([]);
  const [isLoadingBookReservations, setIsLoadingBookReservations] = useState(false);

  const fetchBookReservations = async (bookId: string) => {
    if (!bookId) {
      setBookReservations([]);
      return;
    }
    setIsLoadingBookReservations(true);
    try {
      const res = await fetch(`/api/reservations?bookId=${encodeURIComponent(bookId)}`);
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.reservations)) {
        setBookReservations(data.reservations);
      } else {
        setBookReservations([]);
      }
    } catch {
      setBookReservations([]);
    } finally {
      setIsLoadingBookReservations(false);
    }
  };

  useEffect(() => {
    if (activeSubItemId === 'adm_reservations' && selectedBook?.id) {
      fetchBookReservations(selectedBook.id);
    }
  }, [activeSubItemId, selectedBook?.id]);

  // E-book (MARC Tag 538 & 856 + Google Drive File) state for Cataloging Add / Edit / Manage views
  const [addEbookForm, setAddEbookForm] = useState<EbookFormState>(createEmptyEbookFormState);
  const [editEbookForm, setEditEbookForm] = useState<EbookFormState>(createEmptyEbookFormState);
  const [isLoadingEditEbook, setIsLoadingEditEbook] = useState(false);
  const [editEbookHadSavedRecord, setEditEbookHadSavedRecord] = useState(false);

  useEffect(() => {
    const shouldFetchEbook =
      Boolean(selectedBook?.id) &&
      (activeSubItemId === 'adm_edit_bib' ||
        activeSubItemId === 'adm_manage_bib' ||
        activeSubItemId === 'adm_back');
    if (!shouldFetchEbook || !selectedBook?.id) {
      return;
    }
    let cancelled = false;
    setIsLoadingEditEbook(true);
    fetch(`/api/auth/admin/ebook-admin-detail?bookId=${encodeURIComponent(selectedBook.id)}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success && data?.ebook) {
          const eb = data.ebook;
          setEditEbookForm({
            tag_538: String(eb.tag_538 || ''),
            tag_856_url: String(eb.tag_856_url || ''),
            tag_856_label: String(eb.tag_856_label || ''),
            file_name: String(eb.file_name || ''),
            drive_file_id: String(eb.drive_file_id || ''),
            drive_folder_id: String(eb.drive_folder_id || '13v6q4MVwQrV9httopfmQkIBDxWA9bBan'),
            mime_type: String(eb.mime_type || ''),
            file_size: Number(eb.file_size || 0),
            loan_days: Number(eb.loan_days || 7),
          });
          setEditEbookHadSavedRecord(true);
        } else {
          setEditEbookForm(createEmptyEbookFormState());
          setEditEbookHadSavedRecord(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEditEbookForm(createEmptyEbookFormState());
          setEditEbookHadSavedRecord(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingEditEbook(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSubItemId, selectedBook?.id]);

  const persistEbookMetadataForBook = async (
    bookId: string,
    formState: EbookFormState,
    hadExisting: boolean
  ): Promise<void> => {
    const hasEbookPayload = Boolean(
      formState.drive_file_id.trim() || formState.tag_856_url.trim()
    );
    try {
      if (hasEbookPayload) {
        const res = await fetch('/api/auth/admin/ebook-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            book_id: bookId,
            tag_538: formState.tag_538.trim(),
            tag_856_url: formState.tag_856_url.trim(),
            tag_856_label: formState.tag_856_label.trim(),
            file_name: formState.file_name.trim(),
            drive_file_id: formState.drive_file_id.trim(),
            drive_folder_id: formState.drive_folder_id.trim() || '13v6q4MVwQrV9httopfmQkIBDxWA9bBan',
            mime_type: formState.mime_type.trim(),
            file_size: Number(formState.file_size || 0),
            loan_days: Number(formState.loan_days || 7),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          showNotice(`บันทึกข้อมูลบรรณานุกรมแล้ว แต่บันทึก E-book ไม่สำเร็จ: ${data?.error || res.status}`);
        } else {
          setEditEbookHadSavedRecord(true);
        }
      } else if (hadExisting) {
        await fetch('/api/auth/admin/ebook-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookId }),
        });
        setEditEbookHadSavedRecord(false);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('iab_ebook_index_updated'));
      }
    } catch {
      showNotice('ไม่สามารถเชื่อมต่อบริการบันทึกข้อมูล E-book ได้ในขณะนี้');
    }
  };

  const handleCancelBookReservation = async (resId: string) => {
    if (!selectedBook?.id) return;
    try {
      const res = await fetch(`/api/reservations/${encodeURIComponent(resId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok && data.success) {
        await fetchBookReservations(selectedBook.id);
      }
    } catch {}
  };

  // Perform search from hero banner, barcode scan, or advanced panel
  const handlePerformSearchAndNavigate = (mode: 'barcode' | 'keyword' | 'advanced') => {
    if (mode === 'keyword' && searchWithinResults && keywordInput.trim()) {
      const refinedQuery = keywordInput.trim();
      const nextFilters = [...withinResultFilters, { field: keywordField, query: refinedQuery }];
      setWithinResultFilters(nextFilters);
      setKeywordInput('');
      setActiveSearchMode('keyword');
      setSearchPage(1);
      showNotice(`กรองเพิ่มเติมจากผลลัพธ์เดิมด้วยคำว่า "${refinedQuery}"`);
      return;
    }

    setActiveSearchMode(mode);
    setSearchPage(1);
    let matches = books;
    if (mode === 'barcode' && barcodeInput.trim()) {
      const q = barcodeInput.trim().toLowerCase();
      matches = books.filter(b =>
        String(b.barcode || '').toLowerCase().includes(q) ||
        String(b.accession_no || '').toLowerCase().includes(q) ||
        String(b.isbn || '').toLowerCase().includes(q) ||
        (Array.isArray(b.accession_numbers) && b.accession_numbers.some((acc: string) => String(acc).toLowerCase().includes(q)))
      );
    } else if (mode === 'keyword' && keywordInput.trim()) {
      matches = books.filter(b => matchBookByField(b, keywordField, keywordInput));
    } else if (mode === 'advanced') {
      matches = books.filter(b => {
        let result = matchBookByField(b, advPrimaryField, advPrimaryValue);
        for (const cond of advConditions) {
          if (!cond.value.trim()) continue;
          const matched = matchBookByField(b, cond.field, cond.value);
          if (cond.operator === 'AND') result = result && matched;
          else if (cond.operator === 'OR') result = result || matched;
          else if (cond.operator === 'NOT') result = result && !matched;
        }
        if (advPubYear.trim()) {
          if (!String(b.publication_year || '').includes(advPubYear.trim())) return false;
        }
        if (advLanguage !== 'ALL') {
          const bookLang = String(b.language || 'ไทย').toLowerCase();
          if (!bookLang.includes(advLanguage.toLowerCase())) return false;
        }
        if (advResourceType !== 'ALL') {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          const bookResType = resolveResourceTypeWithDdc(b.resource_type, bookLoc, b.ddc);
          if (bookResType !== advResourceType && !String(b.category || '').includes(advResourceType)) return false;
        }
        if (advStorageLocation !== 'ALL') {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          if (bookLoc !== advStorageLocation && b.category !== advStorageLocation) return false;
        }
        return true;
      });
    }

    if (matches.length > 0) {
      if ((mode === 'barcode' || (mode === 'keyword' && (keywordField === 'barcode' || keywordField === 'accession'))) && matches.length === 1) {
        setSelectedBook(matches[0]);
        showNotice(`พบรายการ "${matches[0].title}" - กำลังเปิดข้อมูลบรรณานุกรม`);
        onSelectSubItemId('adm_manage_bib');
      } else {
        showNotice(`พบ ${matches.length.toLocaleString('th-TH')} รายการที่ตรงกับคำค้นหา`);
      }
    } else {
      showNotice('ไม่พบรายการบรรณานุกรมที่ตรงกับเงื่อนไขการค้นหา');
    }
  };

  const handleClearAdvancedSearch = () => {
    setBarcodeInput('');
    setKeywordInput('');
    setWithinResultFilters([]);
    setSearchWithinResults(false);
    setCatalogAlphaFilter('');
    setSortCatalogAlpha(false);
    setAdvPrimaryField('title');
    setAdvPrimaryValue('');
    setAdvConditions([{ id: 'cond_1', operator: 'AND', field: 'title', value: '' }]);
    setAdvPubYear('');
    setAdvLanguage('ALL');
    setAdvResourceType('ALL');
    setAdvStorageLocation('ALL');
    setAdvStartDate('');
    setAdvEndDate('');
    setActiveSearchMode('none');
  };

  const cleanMarcDataDisplay = (raw: any): string => {
    const s = String(raw || '').trim();
    if (!s || s === '-' || s === 'null' || s === 'undefined') return '';
    return s
      .replace(/^\s*[\u001f\$][a-z0-9]\s*/i, '')
      .replace(/\s*[\u001f\$][a-z0-9]\s*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const extractBookMarcTagSubfieldValue = (book: any, tagID: string, subfieldCode?: string): string => {
    if (!book || !Array.isArray(book.marc_tags)) return '';
    const normTag = String(tagID || '').trim().padStart(3, '0');
    const match = book.marc_tags.find((t: any) => t && String(t.tagID || '').trim().padStart(3, '0') === normTag && t.data);
    if (!match || !match.data) return '';
    const raw = String(match.data || '').trim();
    if (!raw || raw === '-') return '';
    if (!subfieldCode) return cleanMarcDataDisplay(raw);
    const code = subfieldCode.replace('$', '').toLowerCase();
    const regex = new RegExp(`[\\u001f\\$]${code}([^\\u001f\\$]*)`, 'i');
    const m = raw.match(regex);
    if (!m || !m[1]) return '';
    return m[1].replace(/[\s\/:;=,]+$/g, '').trim();
  };

  const format650TagData = (raw: string): string => {
    const s = String(raw || '').trim();
    if (!s || s === '-') return '';
    if (!/[\u001f\$][a-z0-9]/i.test(s)) return s;
    const parts: string[] = [];
    const matches = Array.from(s.matchAll(/[\u001f\$]([a-z0-9])([^\u001f\$]*)/gi));
    matches.forEach(m => {
      const code = m[1].toLowerCase();
      const val = m[2].replace(/[\s.;,]+$/g, '').trim();
      if (!val || val === '-') return;
      if (code === 'a') parts.push(val);
      else parts.push(val);
    });
    return parts.join(' -- ').trim();
  };

  const extractBookSubjects650List = (book: any): string[] => {
    if (!book) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    const pushSubj = (val: any) => {
      const str = format650TagData(String(val || ''));
      if (!str || str === '-' || str === 'ทั่วไป' || str === 'null' || str === 'undefined') return;
      const key = str.toLowerCase().replace(/[\s.]+$/g, '');
      if (!seen.has(key)) {
        seen.add(key);
        result.push(str);
      }
    };

    pushSubj(book.subject);
    pushSubj(book.subject_2);
    pushSubj(book.subject_3);
    pushSubj(book.subject_650a);
    pushSubj(book.subject_650_2);
    pushSubj(book.subject_650_3);
    pushSubj(book.subject_650_4);
    pushSubj(book.subject_650_5);
    if (Array.isArray(book.extraSubjects)) {
      book.extraSubjects.forEach((s: any) => pushSubj(s));
    }
    if (Array.isArray(book.all650Subjects)) {
      book.all650Subjects.forEach((s: any) => pushSubj(s));
    }
    if (Array.isArray(book.marc_tags)) {
      book.marc_tags
        .filter((t: any) => t && String(t.tagID || '').trim().padStart(3, '0') === '650' && t.data)
        .forEach((t: any) => pushSubj(t.data));
    }
    return result;
  };

  const extractBookAuthorsSearchList = (b: any): string[] => {
    if (!b) return [];
    const out: string[] = [];
    const pushVal = (v: any) => {
      const s = cleanMarcDataDisplay(v);
      if (s && s !== 'ไม่ระบุผู้แต่ง') out.push(s);
    };
    pushVal(b.author);
    pushVal(b.co_authors);
    pushVal(b.author_corporate);
    pushVal(b.added_entry_700);
    pushVal(b.author_statement);
    if (Array.isArray(b.authors_100)) b.authors_100.forEach(pushVal);
    if (Array.isArray(b.corporate_110)) b.corporate_110.forEach(pushVal);
    if (Array.isArray(b.contributors_700)) {
      b.contributors_700.forEach((c: any) => {
        pushVal(c);
        const parsed = parseAddedEntry700Parts(String(c || ''));
        if (parsed.name) pushVal(parsed.name);
      });
    }
    if (Array.isArray(b.marc_tags)) {
      b.marc_tags
        .filter((t: any) => t && ['100', '110', '700'].includes(String(t.tagID || '').trim().padStart(3, '0')) && t.data)
        .forEach((t: any) => {
          pushVal(t.data);
          const parsed = parseAddedEntry700Parts(cleanMarcDataDisplay(t.data));
          if (parsed.name) pushVal(parsed.name);
        });
    }
    return out;
  };

  const normalizeSearchToken = (s: any): string =>
    String(s || '')
      .toLowerCase()
      .replace(/[\u001f\$][a-z0-9]\s*/gi, ' ')
      .replace(/[\s.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const navigateToSearchByTagValue = (field: 'author' | 'subject', rawValue: string) => {
    let cleaned = cleanMarcDataDisplay(rawValue).replace(/[\s.]+$/g, '').trim();
    if (field === 'author') {
      const parsed = parseAddedEntry700Parts(cleaned);
      if (parsed.name) cleaned = parsed.name.replace(/[\s.]+$/g, '').trim();
    }
    if (!cleaned || cleaned === '-') return;
    handleClearFacetFilters();
    setBarcodeInput('');
    setKeywordField(field);
    setKeywordInput(cleaned);
    setActiveSearchMode('keyword');
    setSearchPage(1);
    onSelectSubItemId('adm_search');
    showNotice(`แสดงรายการหนังสือทั้งหมดที่มี${field === 'author' ? 'ผู้แต่ง' : 'หัวเรื่อง'}: "${cleaned}"`);
  };

  const matchBookByField = (b: any, field: string, query: string): boolean => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const nq = normalizeSearchToken(query);
    const hasBarcodeMatch =
      String(b.barcode || '').toLowerCase().includes(q) ||
      String(b.accession_no || '').toLowerCase().includes(q) ||
      (Array.isArray(b.accession_numbers) &&
        b.accession_numbers.some((acc: string) => String(acc || '').toLowerCase().includes(q))) ||
      (Array.isArray(b.copies_list) &&
        b.copies_list.some(
          (cp: any) =>
            String(cp?.barcode || '').toLowerCase().includes(q) ||
            String(cp?.accession_no || '').toLowerCase().includes(q)
        ));

    switch (field) {
      case 'all':
        return (
          String(b.title || '').toLowerCase().includes(q) ||
          String(b.subtitle || '').toLowerCase().includes(q) ||
          String(b.author || '').toLowerCase().includes(q) ||
          String(b.co_authors || '').toLowerCase().includes(q) ||
          String(b.isbn || '').toLowerCase().includes(q) ||
          String(b.issn_022 || '').toLowerCase().includes(q) ||
          String(b.call_number || '').toLowerCase().includes(q) ||
          String(b.ddc || '').toLowerCase().includes(q) ||
          String(b.publisher || '').toLowerCase().includes(q) ||
          String(b.subject || '').toLowerCase().includes(q) ||
          String(b.subject_2 || '').toLowerCase().includes(q) ||
          String(b.subject_3 || '').toLowerCase().includes(q) ||
          String(b.id || '').toLowerCase().includes(q) ||
          hasBarcodeMatch ||
          extractBookAuthorsSearchList(b).some(a => normalizeSearchToken(a).includes(nq)) ||
          extractBookSubjects650List(b).some(s => normalizeSearchToken(s).includes(nq))
        );
      case 'barcode':
      case 'accession':
        return hasBarcodeMatch;
      case 'title':
        return String(b.title || '').toLowerCase().includes(q) || String(b.subtitle || '').toLowerCase().includes(q);
      case 'author': {
        if (String(b.author || '').toLowerCase().includes(q) || String(b.co_authors || '').toLowerCase().includes(q)) {
          return true;
        }
        return extractBookAuthorsSearchList(b).some(a => normalizeSearchToken(a).includes(nq));
      }
      case 'isbn':
        return String(b.isbn || '').toLowerCase().includes(q) || String(b.issn_022 || '').toLowerCase().includes(q);
      case 'call_number':
        return String(b.call_number || '').toLowerCase().includes(q) || String(b.ddc || '').toLowerCase().includes(q);
      case 'subject': {
        const directMatch =
          String(b.subject || '').toLowerCase().includes(q) ||
          String(b.subject_2 || '').toLowerCase().includes(q) ||
          String(b.subject_3 || '').toLowerCase().includes(q);
        if (directMatch) return true;
        return extractBookSubjects650List(b).some(s => normalizeSearchToken(s).includes(nq));
      }
      case 'publisher':
        return String(b.publisher || '').toLowerCase().includes(q);
      default:
        return String(b.title || '').toLowerCase().includes(q);
    }
  };

  const parseCatalogBookYear = (b: any): number | null => {
    const raw = String(b?.publication_year || '').trim();
    const match = raw.match(/\d{4}/);
    if (match) {
      const y = parseInt(match[0], 10);
      if (y >= 1800 && y <= 2700) return y < 2400 ? y + 543 : y;
    }
    const pubMatch = String(b?.publisher || '').match(/(25\d{2}|24\d{2}|19\d{2}|20\d{2})/);
    if (pubMatch) {
      const y = parseInt(pubMatch[1], 10);
      if (y >= 1800 && y <= 2700) return y < 2400 ? y + 543 : y;
    }
    return null;
  };

  const catalogBookHasEbook = (b: any): boolean => {
    if (!b) return false;
    if (b.has_ebook === true || String(b.ebook_file_name || '').trim() !== '') return true;
    const directId = String(b.id || '').trim();
    if (directId && ebookPublicMap[directId]?.has_ebook) return true;
    if (Array.isArray(b.copies_list)) {
      for (const cp of b.copies_list) {
        const cid = String(cp?.id || '').trim();
        if (cid && ebookPublicMap[cid]?.has_ebook) return true;
        if (cp?.has_ebook === true) return true;
      }
    }
    return false;
  };

  const searchBaseBooks = useMemo(() => {
    let list = books;

    // 1. Text Search Filtering (Barcode / Keyword / Advanced)
    if (activeSearchMode === 'barcode' && barcodeInput.trim()) {
      const q = barcodeInput.trim().toLowerCase();
      list = list.filter(b =>
        String(b.barcode || '').toLowerCase().includes(q) ||
        String(b.accession_no || '').toLowerCase().includes(q) ||
        String(b.isbn || '').toLowerCase().includes(q) ||
        (Array.isArray(b.accession_numbers) && b.accession_numbers.some((acc: string) => String(acc).toLowerCase().includes(q)))
      );
    } else if (activeSearchMode === 'keyword' && keywordInput.trim()) {
      list = list.filter(b => matchBookByField(b, keywordField, keywordInput));
    } else if (activeSearchMode === 'advanced') {
      list = list.filter(b => {
        let result = matchBookByField(b, advPrimaryField, advPrimaryValue);
        for (const cond of advConditions) {
          if (!cond.value.trim()) continue;
          const matched = matchBookByField(b, cond.field, cond.value);
          if (cond.operator === 'AND') result = result && matched;
          else if (cond.operator === 'OR') result = result || matched;
          else if (cond.operator === 'NOT') result = result && !matched;
        }
        if (!result) return false;
        if (advPubYear.trim() && !String(b.publication_year || '').includes(advPubYear.trim())) return false;
        if (advLanguage !== 'ALL') {
          const bookLang = String(b.language || 'ไทย').toLowerCase();
          if (!bookLang.includes(advLanguage.toLowerCase())) return false;
        }
        if (advResourceType !== 'ALL') {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          const bookResType = resolveResourceTypeWithDdc(b.resource_type, bookLoc, b.ddc);
          if (bookResType !== advResourceType && !String(b.category || '').includes(advResourceType)) return false;
        }
        if (advStorageLocation !== 'ALL') {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          if (bookLoc !== advStorageLocation && b.category !== advStorageLocation) return false;
        }
        return true;
      });
    } else {
      // Immediate input filter as user types even if form submit hasn't fired
      if (barcodeInput.trim()) {
        const q = barcodeInput.trim().toLowerCase();
        list = list.filter(b =>
          String(b.barcode || '').toLowerCase().includes(q) ||
          String(b.accession_no || '').toLowerCase().includes(q) ||
          String(b.isbn || '').toLowerCase().includes(q) ||
          (Array.isArray(b.accession_numbers) && b.accession_numbers.some((acc: string) => String(acc).toLowerCase().includes(q)))
        );
      } else if (keywordInput.trim()) {
        list = list.filter(b => matchBookByField(b, keywordField, keywordInput));
      }
    }

    // 1b. Search Within Results (Stacked refinement filters)
    if (withinResultFilters.length > 0) {
      for (const wf of withinResultFilters) {
        if (wf.query.trim()) {
          list = list.filter(b => matchBookByField(b, wf.field, wf.query));
        }
      }
    }

    // 1c. Alphabetic Starts-With Filter (when set)
    if (catalogAlphaFilter.trim()) {
      const prefix = catalogAlphaFilter.trim().toLowerCase();
      list = list.filter(b => String(b.title || '').trim().toLowerCase().startsWith(prefix));
    }

    return list;
  }, [
    books,
    activeSearchMode,
    barcodeInput,
    keywordField,
    keywordInput,
    withinResultFilters,
    catalogAlphaFilter,
    advPrimaryField,
    advPrimaryValue,
    advConditions,
    advPubYear,
    advLanguage,
    advResourceType,
    advStorageLocation
  ]);

  const catalogYearBounds = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const b of searchBaseBooks) {
      const y = parseCatalogBookYear(b);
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

  // Dynamic live facet counts computed exclusively from the current searchBaseBooks
  const catalogFacets = useMemo(() => {
    const branchCounts = new Map<string, number>();
    const subjectCounts = new Map<string, number>();
    const resourceTypeCounts = new Map<string, number>();
    const locationCounts = new Map<string, number>();
    const authorCounts = new Map<string, number>();
    const publisherCounts = new Map<string, number>();
    const languageCounts = new Map<string, number>();
    const pubYearCounts = new Map<string, number>();

    for (const b of searchBaseBooks) {
      const bList: string[] =
        Array.isArray(b.branches_list) && b.branches_list.length > 0
          ? b.branches_list
          : [String(b.library_branch || '').trim()];
      for (const br of new Set(bList.filter(v => Boolean(v) && v !== '-'))) {
        branchCounts.set(br, (branchCounts.get(br) || 0) + 1);
      }

      for (const subj of new Set(extractBookSubjects650List(b))) {
        subjectCounts.set(subj, (subjectCounts.get(subj) || 0) + 1);
      }

      const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
      const resType = String(resolveResourceTypeWithDdc(b.resource_type, bookLoc, b.ddc) || '').trim();
      if (resType && resType !== '-') {
        resourceTypeCounts.set(resType, (resourceTypeCounts.get(resType) || 0) + 1);
      }
      if (catalogBookHasEbook(b) && !isEbookResourceTypeLabel(resType)) {
        resourceTypeCounts.set(
          EBOOK_RESOURCE_TYPE_NAME,
          (resourceTypeCounts.get(EBOOK_RESOURCE_TYPE_NAME) || 0) + 1
        );
      }

      const locClean = String(bookLoc || '').trim();
      if (locClean && locClean !== '-') {
        locationCounts.set(locClean, (locationCounts.get(locClean) || 0) + 1);
      }

      const auth = cleanMarcDataDisplay(b.author || '');
      if (auth && auth !== '-' && auth !== 'ไม่ระบุผู้แต่ง') {
        authorCounts.set(auth, (authorCounts.get(auth) || 0) + 1);
      }

      const pub = cleanMarcDataDisplay(b.publisher || '');
      if (pub && pub !== '-') {
        publisherCounts.set(pub, (publisherCounts.get(pub) || 0) + 1);
      }

      const lang = String(b.language || '').trim();
      if (lang && lang !== '-') {
        languageCounts.set(lang, (languageCounts.get(lang) || 0) + 1);
      }

      const yr = parseCatalogBookYear(b);
      if (yr !== null) {
        const yKey = String(yr);
        pubYearCounts.set(yKey, (pubYearCounts.get(yKey) || 0) + 1);
      }
    }

    const toSortedArr = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'th'));

    return {
      branches: toSortedArr(branchCounts),
      subjects: toSortedArr(subjectCounts),
      resourceTypes: toSortedArr(resourceTypeCounts),
      locations: toSortedArr(locationCounts),
      authors: toSortedArr(authorCounts),
      publishers: toSortedArr(publisherCounts),
      languages: toSortedArr(languageCounts),
      pubYears: Array.from(pubYearCounts.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => Number(b.label) - Number(a.label))
    };
  }, [searchBaseBooks, ebookPublicMap]);

  const searchedBooks = useMemo(() => {
    let list = searchBaseBooks;

    if (selectedFacetBranch !== 'ALL') {
      const target = selectedFacetBranch.toLowerCase();
      list = list.filter(b => {
        const bList: string[] =
          Array.isArray(b.branches_list) && b.branches_list.length > 0
            ? b.branches_list
            : [String(b.library_branch || '').trim()];
        return bList.some(br => String(br || '').trim().toLowerCase() === target);
      });
    }

    if (selectedFacetSubject !== 'ALL') {
      const target = selectedFacetSubject.toLowerCase();
      list = list.filter(b =>
        extractBookSubjects650List(b).some(s => s.toLowerCase() === target)
      );
    }

    if (selectedFacetResourceType !== 'ALL') {
      if (isEbookResourceTypeLabel(selectedFacetResourceType)) {
        list = list.filter(b => {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          const rType = resolveResourceTypeWithDdc(b.resource_type, bookLoc, b.ddc);
          return (
            catalogBookHasEbook(b) ||
            isEbookResourceTypeLabel(rType) ||
            isEbookResourceTypeLabel(b.resource_type)
          );
        });
      } else {
        const target = selectedFacetResourceType.toLowerCase();
        list = list.filter(b => {
          const bookLoc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
          const rType = resolveResourceTypeWithDdc(b.resource_type, bookLoc, b.ddc);
          return rType.toLowerCase() === target || String(b.resource_type || '').toLowerCase() === target;
        });
      }
    }

    if (selectedFacetStorageLocation !== 'ALL') {
      const target = selectedFacetStorageLocation.toLowerCase();
      list = list.filter(b => {
        const loc = resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category);
        return loc.toLowerCase() === target || String(b.category || '').toLowerCase() === target;
      });
    }

    if (selectedFacetAuthor !== 'ALL') {
      const target = selectedFacetAuthor.toLowerCase();
      list = list.filter(b => cleanMarcDataDisplay(b.author || '').toLowerCase() === target);
    }

    if (selectedFacetPublisher !== 'ALL') {
      const target = selectedFacetPublisher.toLowerCase();
      list = list.filter(b => cleanMarcDataDisplay(b.publisher || '').toLowerCase() === target);
    }

    if (selectedFacetLanguage !== 'ALL') {
      const target = selectedFacetLanguage.toLowerCase();
      list = list.filter(b => String(b.language || '').trim().toLowerCase() === target);
    }

    if (selectedFacetPubYear !== 'ALL') {
      list = list.filter(b => {
        const yr = parseCatalogBookYear(b);
        return yr !== null ? String(yr) === selectedFacetPubYear : String(b.publication_year || '').includes(selectedFacetPubYear);
      });
    }

    if (selectedFacetYearRange.min !== null || selectedFacetYearRange.max !== null) {
      list = list.filter(b => {
        const y = parseCatalogBookYear(b);
        if (y === null) return false;
        if (selectedFacetYearRange.min !== null && y < selectedFacetYearRange.min) return false;
        if (selectedFacetYearRange.max !== null && y > selectedFacetYearRange.max) return false;
        return true;
      });
    }

    if (sortCatalogAlpha) {
      list = [...list].sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'th'));
    }

    return list;
  }, [
    searchBaseBooks,
    sortCatalogAlpha,
    ebookPublicMap,
    selectedFacetBranch,
    selectedFacetSubject,
    selectedFacetResourceType,
    selectedFacetStorageLocation,
    selectedFacetAuthor,
    selectedFacetPublisher,
    selectedFacetLanguage,
    selectedFacetPubYear,
    selectedFacetYearRange
  ]);

  // ---------------------------------------------------------------------------
  // View Mode & Pagination for "ค้นหา" (adm_search)
  // ---------------------------------------------------------------------------
  const [searchViewMode, setSearchViewMode] = useState<'list' | 'grid'>('list');
  const [searchPage, setSearchPage] = useState<number>(1);
  const [searchPageInput, setSearchPageInput] = useState<string>('1');
  const searchPageSize = 30; // 30 items per page (matches 2,537 / 30 = 85 pages in screenshot)

  const totalPages = Math.max(1, Math.ceil(searchedBooks.length / searchPageSize));

  useEffect(() => {
    setSearchPageInput(String(searchPage));
  }, [searchPage]);

  useEffect(() => {
    if (searchPage > totalPages) {
      setSearchPage(totalPages);
    }
  }, [totalPages, searchPage]);

  // Reset to page 1 whenever search criteria, mode, or side facet changes
  useEffect(() => {
    setSearchPage(1);
  }, [
    activeSearchMode,
    barcodeInput,
    keywordInput,
    advPrimaryValue,
    selectedFacetBranch,
    selectedFacetSubject,
    selectedFacetResourceType,
    selectedFacetStorageLocation,
    selectedFacetAuthor,
    selectedFacetPublisher,
    selectedFacetLanguage,
    selectedFacetPubYear,
    selectedFacetYearRange
  ]);

  const rotateImage90ClockwiseDataUrl = async (rawSrc: string): Promise<string> => {
    const src = String(rawSrc || '').trim();
    if (!src || src === '-') {
      throw new Error('ไม่มีรูปปกหนังสือสำหรับหมุน');
    }
    let objectUrlToRevoke: string | null = null;
    try {
      let loadUrl = src;
      if (!src.startsWith('data:') && !src.startsWith('blob:')) {
        try {
          const resp = await fetch(src, { mode: 'cors' });
          if (resp.ok) {
            const blob = await resp.blob();
            objectUrlToRevoke = URL.createObjectURL(blob);
            loadUrl = objectUrlToRevoke;
          }
        } catch {
          loadUrl = src;
        }
      }
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        if (!loadUrl.startsWith('data:') && !loadUrl.startsWith('blob:')) {
          el.crossOrigin = 'anonymous';
        }
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('ไม่สามารถโหลดรูปภาพเพื่อหมุนได้'));
        el.src = loadUrl;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        throw new Error('ขนาดรูปภาพไม่ถูกต้อง');
      }
      const canvas = document.createElement('canvas');
      canvas.width = h;
      canvas.height = w;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ');
      }
      ctx.translate(h / 2, w / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -w / 2, -h / 2);
      return canvas.toDataURL('image/jpeg', 0.9);
    } finally {
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    }
  };

  const paginatedBooks = useMemo(() => {
    const start = (searchPage - 1) * searchPageSize;
    return searchedBooks.slice(start, start + searchPageSize);
  }, [searchedBooks, searchPage, searchPageSize]);

  const handlePageInputChange = (val: string) => {
    setSearchPageInput(val);
  };

  const handlePageInputSubmit = () => {
    const num = parseInt(searchPageInput.trim(), 10);
    if (!isNaN(num) && num >= 1 && num <= totalPages) {
      setSearchPage(num);
    } else {
      setSearchPageInput(String(searchPage));
    }
  };

  // ---------------------------------------------------------------------------
  // 3. State & Authority Control Engine for "เพิ่มรายการบรรณานุกรม" (adm_add_bib)
  // ---------------------------------------------------------------------------
  const createInitialBibForm = () => ({
    isbn: '',
    issn_022: '',
    ddc: '',
    call_sub: '',
    call_number: '',
    author: '',
    authors_100: [''] as string[],
    author_corporate: '',
    corporate_110: [''] as string[],
    title: '',
    author_statement: '',
    subtitle: '',
    titles_246: [''] as string[],
    edition: 'พิมพ์ครั้งที่ 1',
    publication_place: 'กรุงเทพฯ',
    publisher: '',
    publication_year: (new Date().getFullYear() + 543).toString(),
    pages: '',
    illustration: 'ภาพประกอบ',
    dimensions_300c: '21 ซม.',
    series: '',
    note_contents_505: '',
    description: '',
    price: '',
    subject: '',
    subject_2: '',
    subject_3: '',
    subject_650_4: '',
    subject_650_5: '',
    extraSubjects: [] as string[],
    added_entry_700: '',
    contributors_700: [''] as string[],
    acquisition_source: 'สั่งซื้อ',
    show_in_opac: true,
    is_recommended: false,
    extra_marc_fields: [] as Array<{ id: string; tagID: string; tagLabel?: string; indc1: string; indc2: string; data: string }>,
    accession_no: '',
    barcode: '',
    library_branch: getSavedBranches()[0] || 'สาขาห้องสมุดอิกเราะอฺ',
    resource_type: 'หนังสือทั่วไป (000-900)',
    storage_location: 'หมวด 000 เบ็ดเตล็ด',
    category: 'หมวด 000 เบ็ดเตล็ด',
    status: getDefaultBiblioStatus(localBiblioStatuses),
    language: 'ไทย',
    cover_image: '',
    copies: '1',
    co_authors: ''
  });

  const [bibForm, setBibForm] = useState(createInitialBibForm);
  const [addBibTab, setAddBibTab] = useState<'fields' | 'card'>('fields');
  const [isCutterManual, setIsCutterManual] = useState(false);
  const [includeYearInCutter, setIncludeYearInCutter] = useState(false);
  const [isBibDdcModalOpen, setIsBibDdcModalOpen] = useState(false);
  const [isSavingNewBib, setIsSavingNewBib] = useState(false);
  const [copiedAddCutter, setCopiedAddCutter] = useState(false);
  const [isFetchingBibCover, setIsFetchingBibCover] = useState(false);
  const [identifierLookup, setIdentifierLookup] = useState<{
    status: 'idle' | 'loading' | 'found' | 'not_found';
    matchedField: 'isbn' | 'issn' | null;
    queryKey: string;
    matchedBook: any | null;
    existingCount: number;
    existingAccessions: string[];
    autoFilled: boolean;
    pendingOverwrite: boolean;
  }>({
    status: 'idle',
    matchedField: null,
    queryKey: '',
    matchedBook: null,
    existingCount: 0,
    existingAccessions: [],
    autoFilled: false,
    pendingOverwrite: false
  });
  const lastLookupKeyRef = useRef<string>('');
  const identifierAutoFilledRef = useRef<boolean>(false);

  // UC-TAL ThaiLIS Search state for "เพิ่มรายการบรรณานุกรมใหม่"
  const [uctalKeyword, setUctalKeyword] = useState('');
  const [uctalRegion, setUctalRegion] = useState('');
  const [uctalResults, setUctalResults] = useState<any[]>([]);
  const [isUctalLoading, setIsUctalLoading] = useState(false);
  const [isUctalPanelOpen, setIsUctalPanelOpen] = useState(false);
  const [uctalTotalFound, setUctalTotalFound] = useState<number | null>(null);
  const [viewingUctalMarcDetail, setViewingUctalMarcDetail] = useState<any | null>(null);
  const [selectedUctalHoldingLib, setSelectedUctalHoldingLib] = useState<any | null>(null);

  // Supabase marc21_records cache for deep Authority Control ("การควบคุมรายการหลักฐาน")
  const [marcAuthorityRows, setMarcAuthorityRows] = useState<any[]>([]);
  const [isLoadingAuthority, setIsLoadingAuthority] = useState(false);
  const [hasLoadedAuthorityRows, setHasLoadedAuthorityRows] = useState(false);

  // Supabase authority_control table rows (acid, ac_type, call_nmbr1, authority)
  const [authorityDbRows, setAuthorityDbRows] = useState<
    Array<{ acid: number; ac_type: string; call_nmbr1: string; authority: string }>
  >([]);
  const [isLoadingAuthorityDb, setIsLoadingAuthorityDb] = useState(false);
  const [hasLoadedAuthorityDb, setHasLoadedAuthorityDb] = useState(false);
  const [isSyncingAuthoritySubjects, setIsSyncingAuthoritySubjects] = useState(false);
  const [authoritySourceFilter, setAuthoritySourceFilter] = useState<'all' | 'db' | 'catalog'>('all');

  // USMARC Schema (usmarc_block_dm, usmarc_tag_dm, usmarc_subfield_dm, usmarc_indicator_dm)
  const [usmarcSchema, setUsmarcSchema] = useState<{
    blocks: any[];
    tags: any[];
    subfields: any[];
    indicators: any[];
  } | null>(null);
  const [isLoadingUsmarcSchema, setIsLoadingUsmarcSchema] = useState(false);
  const [usmarcPickerModal, setUsmarcPickerModal] = useState<{
    isOpen: boolean;
    targetMode: 'add' | 'edit' | 'marc_table';
    expandedBlocks: Record<string, boolean>;
    expandedTags: Record<string, boolean>;
    search: string;
  }>({
    isOpen: false,
    targetMode: 'add',
    expandedBlocks: { '0': true, '2': true, '5': true, '6': true },
    expandedTags: {},
    search: ''
  });

  // Editable MARC 21 table state for "แก้ไขระเบียน MARC 21" (adm_edit_marc)
  type EditableMarcRow = {
    id: string;
    tagID: string;
    indc1: string;
    indc2: string;
    data: string;
    fromInternet?: boolean;
  };
  const [editMarcRows, setEditMarcRows] = useState<EditableMarcRow[]>([]);
  const [editingMarcRowId, setEditingMarcRowId] = useState<string | null>(null);
  const [editMarcLoadedKey, setEditMarcLoadedKey] = useState<string>('');
  const [isSavingEditMarc, setIsSavingEditMarc] = useState(false);
  const [editMarcDirty, setEditMarcDirty] = useState(false);

  const CORE_FIXED_MARC_TAGS = new Set([
    '000', 'Leader', 'LEADER', '001', '003', '005', '008', '020', '022', '040', '041', '082',
    '100', '110', '245', '246', '250', '260', '300', '490', '505', '520',
    '541', '650', '700', '856', '990'
  ]);

  const stripSubfieldPrefix = (raw: string): string => {
    const s = String(raw || '').trim();
    if (!s || s === '-') return '';
    return s.replace(/^\$[a-z0-9]\s*/i, '').trim();
  };

  const getBookAuthors100 = (book: any): string[] => {
    if (!book) return [''];
    if (Array.isArray(book.authors_100) && book.authors_100.length > 0) return book.authors_100;
    if (Array.isArray(book.marc_tags)) {
      const t100 = book.marc_tags
        .filter((t: any) => t && String(t.tagID) === '100' && t.data)
        .map((t: any) => stripSubfieldPrefix(t.data))
        .filter(Boolean);
      if (t100.length > 0) return t100;
    }
    return [book.author && book.author !== '-' ? String(book.author) : ''];
  };

  const getBookCorporate110 = (book: any): string[] => {
    if (!book) return [''];
    if (Array.isArray(book.corporate_110) && book.corporate_110.length > 0) return book.corporate_110;
    if (Array.isArray(book.marc_tags)) {
      const t110 = book.marc_tags
        .filter((t: any) => t && String(t.tagID) === '110' && t.data)
        .map((t: any) => stripSubfieldPrefix(t.data))
        .filter(Boolean);
      if (t110.length > 0) return t110;
    }
    return [book.author_corporate && book.author_corporate !== '-' ? String(book.author_corporate) : ''];
  };

  const getBookTitles246 = (book: any): string[] => {
    if (!book) return [''];
    if (Array.isArray(book.titles_246) && book.titles_246.length > 0) return book.titles_246;
    if (Array.isArray(book.marc_tags)) {
      const t246 = book.marc_tags
        .filter((t: any) => t && String(t.tagID) === '246' && t.data)
        .map((t: any) => String(t.data).trim())
        .filter(Boolean);
      if (t246.length > 0) return t246;
    }
    const base = book.subtitle && book.subtitle !== '-' ? String(book.subtitle) : '';
    return [base];
  };

  const getBookContributors700 = (book: any): string[] => {
    if (!book) return [''];
    const summaryRef = String(book.summary_520 || book.description || '').trim();
    const isLeaked520 = (val: string): boolean => {
      const s = String(val || '').trim();
      if (!s) return false;
      if (s.startsWith('ผู้แปล:') && (s.length > 75 || (summaryRef.length >= 20 && s.includes(summaryRef.slice(0, 25))))) return true;
      if (summaryRef.length >= 25 && s.includes(summaryRef.slice(0, 30))) return true;
      return false;
    };
    if (Array.isArray(book.contributors_700) && book.contributors_700.length > 0) {
      const cleaned = book.contributors_700.map((v: any) => String(v || '').trim()).filter((v: string) => v && v !== '-' && !isLeaked520(v));
      return cleaned.length > 0 ? cleaned : [''];
    }
    if (Array.isArray(book.marc_tags)) {
      const t700 = book.marc_tags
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
        .filter((v: string) => v && !isLeaked520(v));
      if (t700.length > 0) return t700;
    }
    const hasAuthoritativeMarc =
      Boolean(book.marc_id) ||
      (Array.isArray(book.marc_tags) && book.marc_tags.length > 0) ||
      book.added_entry_700 !== undefined;
    const raw = hasAuthoritativeMarc
      ? String(book.added_entry_700 || '').trim()
      : String(book.added_entry_700 || book.co_authors || '').trim();
    if (!raw || raw === '-' || isLeaked520(raw)) return [''];
    const split = raw
      .split(/\s*;\s*/)
      .map(s => s.trim())
      .filter(s => s && s !== '-' && !isLeaked520(s));
    return split.length > 0 ? split : [''];
  };

  const getBookSubjects650 = (book: any): string[] => {
    if (!book) return [''];
    if (Array.isArray(book.subjects_650) && book.subjects_650.length > 0) return book.subjects_650;
    const extracted = extractBookSubjects650List(book);
    return extracted.length > 0 ? extracted : [''];
  };

  const getBookExtraMarcFields = (
    book: any
  ): Array<{ id: string; tagID: string; tagLabel?: string; indc1: string; indc2: string; data: string }> => {
    if (!book) return [];
    if (Array.isArray(book.extra_marc_fields)) return book.extra_marc_fields;
    if (Array.isArray(book.marc_tags)) {
      return book.marc_tags
        .filter((t: any) => t && t.tagID && !CORE_FIXED_MARC_TAGS.has(String(t.tagID).padStart(3, '0')))
        .map((t: any, idx: number) => ({
          id: `ext_${t.tagID}_${idx}`,
          tagID: String(t.tagID).padStart(3, '0'),
          indc1: String(t.indc1 || ''),
          indc2: String(t.indc2 || ''),
          data: String(t.data || '')
        }));
    }
    return [];
  };

  const loadAuthorityRecordsFromDb = async (force = false) => {
    if (isLoadingAuthority || (hasLoadedAuthorityRows && !force)) return;
    setIsLoadingAuthority(true);
    try {
      const { data, error } = await supabase
        .from('marc21_records')
        .select('id, db_id, accession_no, isbn, issn_022, author_personal, author_corporate, title_245a, title_245b, responsibility_245c, ddc_082a, cutter_082b, edition_250, pub_place, pub_year, publisher, pages_300a, illustration_300b, dimensions_300c, series_490, series_uniform_830, note_contents_505, summary_520, price_541, subject_650a, subject_650_2, subject_650_3, subject_650_4, subject_650_5, added_entry_700, acquisition_source, cover_image, electronic_856, storage_location, resource_type, library_branch, marc_tags, updated_at')
        .limit(5000);
      if (!error && Array.isArray(data)) {
        setMarcAuthorityRows(data);
        setHasLoadedAuthorityRows(true);
      }
    } catch (err) {
      console.warn('[Authority Control] Failed to load marc21_records:', err);
    } finally {
      setIsLoadingAuthority(false);
    }
  };

  const loadAuthorityDbRows = async (force = false) => {
    if (isLoadingAuthorityDb || (hasLoadedAuthorityDb && !force)) return;
    setIsLoadingAuthorityDb(true);
    try {
      const resp = await fetch('/api/authority-control');
      if (resp.ok) {
        const json = await resp.json();
        if (json.success && Array.isArray(json.rows)) {
          setAuthorityDbRows(json.rows);
          setHasLoadedAuthorityDb(true);
          return;
        }
      }
    } catch {}
    try {
      const all: any[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from('authority_control')
          .select('acid, ac_type, call_nmbr1, authority')
          .range(from, from + 999);
        if (error || !data || data.length === 0) break;
        all.push(...data);
        if (data.length < 1000) break;
        from += 1000;
      }
      if (all.length > 0) {
        setAuthorityDbRows(all);
        setHasLoadedAuthorityDb(true);
      }
    } catch (err) {
      console.warn('[authority_control] Load note:', err);
    } finally {
      setIsLoadingAuthorityDb(false);
    }
  };

  const loadUsmarcSchema = async (force = false) => {
    if (isLoadingUsmarcSchema || (usmarcSchema && !force)) return;
    setIsLoadingUsmarcSchema(true);
    try {
      const resp = await fetch('/api/usmarc-schema');
      if (resp.ok) {
        const json = await resp.json();
        if (json.success && Array.isArray(json.blocks)) {
          setUsmarcSchema({
            blocks: json.blocks,
            tags: json.tags || [],
            subfields: json.subfields || [],
            indicators: json.indicators || []
          });
          return;
        }
      }
    } catch {}
    try {
      const [bRes, tRes, sRes, iRes] = await Promise.all([
        supabase.from('usmarc_block_dm').select('*'),
        supabase.from('usmarc_tag_dm').select('*').limit(500),
        supabase.from('usmarc_subfield_dm').select('*').limit(3000),
        supabase.from('usmarc_indicator_dm').select('*').limit(2000)
      ]);
      setUsmarcSchema({
        blocks: (bRes.data || []).sort((a: any, b: any) => Number(a.block_nmbr) - Number(b.block_nmbr)),
        tags: (tRes.data || []).sort((a: any, b: any) => Number(a.tag) - Number(b.tag)),
        subfields: sRes.data || [],
        indicators: iRes.data || []
      });
    } catch (err) {
      console.warn('[usmarc] Schema load note:', err);
    } finally {
      setIsLoadingUsmarcSchema(false);
    }
  };

  const handleSyncAllSubjectsToAuthorityDb = async () => {
    setIsSyncingAuthoritySubjects(true);
    try {
      const resp = await fetch('/api/authority-control/sync', { method: 'POST' });
      if (resp.ok) {
        const data = await resp.json();
        await loadAuthorityDbRows(true);
        showNotice(
          `บันทึกหัวเรื่องในระบบลงตาราง Authority Control สำเร็จ (เพิ่มใหม่ ${data.inserted ?? 0} รายการ • รวมทั้งหมด ${(data.totalInTable ?? 0).toLocaleString()} รายการ)`
        );
      } else {
        showNotice('ไม่สามารถซิงค์ข้อมูลหัวเรื่องลง Authority Control ได้');
      }
    } catch {
      showNotice('เกิดข้อผิดพลาดระหว่างซิงค์ข้อมูล Authority Control');
    } finally {
      setIsSyncingAuthoritySubjects(false);
    }
  };

  const handleAddSingleAuthorityToDb = async (authorityText: string, ddcCode = '') => {
    const clean = String(authorityText || '').trim();
    if (!clean) return;
    try {
      const resp = await fetch('/api/authority-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authority: clean, call_nmbr1: ddcCode.trim(), ac_type: 'topic' })
      });
      if (resp.ok) {
        await loadAuthorityDbRows(true);
        showNotice(`บันทึกหัวเรื่อง "${clean}" ลงตาราง Authority Control แล้ว`);
      }
    } catch {}
  };

  const handleFetchAiCoverForBibForm = async (mode: 'add' | 'edit') => {
    const src = mode === 'add' ? bibForm : selectedBook;
    if (!src) return;
    setIsFetchingBibCover(true);
    try {
      const cleanIsbn = String(src.isbn || '').replace(/[^0-9X]/gi, '');
      const cleanTitle = String(src.title || '').split('/')[0].split('=')[0].trim();
      const cleanAuthor = String(src.author || '').trim();
      const cleanPublisher = String(src.publisher || '').trim();

      if (!cleanIsbn && !cleanTitle) {
        showNotice('⚠️ กรุณาระบุชื่อเรื่อง หรือ ISBN เพื่อให้ AI ดึงปกหนังสือจริง');
        return;
      }

      let foundUrl: string | null = null;
      let sourceName = '';

      try {
        const res = await fetch('/api/search-cover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isbn: cleanIsbn, title: cleanTitle, author: cleanAuthor, publisher: cleanPublisher })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.cover_image) {
            foundUrl = data.cover_image;
            sourceName = data.source === 'google_books' ? 'Google Books AI' : (data.source || 'AI Web Search');
          }
        }
      } catch {}

      if (!foundUrl) {
        try {
          const queries: string[] = [];
          if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
          if (cleanTitle) {
            const cleanT = cleanTitle.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
            const cleanA = cleanAuthor.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').trim();
            if (cleanA && cleanA !== '-') queries.push(`intitle:${cleanT}+inauthor:${cleanA}`);
            queries.push(cleanT);
          }
          for (const q of queries) {
            const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5`);
            if (gbRes.ok) {
              const gbData = await gbRes.json();
              if (Array.isArray(gbData.items)) {
                for (const item of gbData.items) {
                  const imgLinks = item.volumeInfo?.imageLinks;
                  if (imgLinks?.thumbnail || imgLinks?.smallThumbnail || imgLinks?.medium || imgLinks?.large) {
                    let img = (imgLinks.large || imgLinks.medium || imgLinks.thumbnail || imgLinks.smallThumbnail).replace('http://', 'https://');
                    img = img.replace('&edge=curl', '');
                    foundUrl = img;
                    sourceName = 'Google Books AI';
                    break;
                  }
                }
              }
            }
            if (foundUrl) break;
          }
        } catch {}
      }

      if (!foundUrl && cleanIsbn.length >= 10) {
        try {
          const olUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
          const olCheck = await fetch(olUrl, { method: 'HEAD' });
          if (olCheck.ok) {
            foundUrl = olUrl;
            sourceName = 'OpenLibrary';
          }
        } catch {}
      }

      if (foundUrl) {
        if (mode === 'add') {
          setBibForm(prev => ({ ...prev, cover_image: foundUrl || '' }));
        } else {
          setSelectedBook((prev: any) => (prev ? { ...prev, cover_image: foundUrl, electronic_856: foundUrl } : prev));
        }
        showNotice(`🖼️ ดึงปกหนังสือจริงด้วย AI สำเร็จ (${sourceName})`);
      } else {
        showNotice('⚠️ AI ไม่พบรูปปกหนังสือจริง สามารถวางลิงก์ (.jpg, .png, .webp) ได้ด้วยตนเอง');
      }
    } finally {
      setIsFetchingBibCover(false);
    }
  };

  useEffect(() => {
    if (activeSubItemId === 'adm_add_bib' || activeSubItemId === 'adm_edit_bib') {
      loadAuthorityRecordsFromDb();
      loadAuthorityDbRows();
    }
    if (activeSubItemId === 'adm_edit_marc') {
      loadUsmarcSchema();
    }
  }, [activeSubItemId]);

  const MARC_TAG_THAI_DESCRIPTIONS: Record<string, { title: string; subfields?: Record<string, string> }> = {
    Leader: { title: 'ลีดเดอร์ — ข้อมูลกำกับลักษณะระเบียน (Leader)' },
    '000': { title: 'ลีดเดอร์ — ข้อมูลกำกับลักษณะระเบียน (Leader)' },
    '001': { title: 'หมายเลขควบคุมระเบียน (Control Number)' },
    '003': { title: 'รหัสหน่วยงานเจ้าของระเบียน (Control Number Identifier)' },
    '005': { title: 'วันและเวลาที่แก้ไขล่าสุด (Date and Time of Latest Transaction)' },
    '008': { title: 'เขตข้อมูลความยาวคงที่ (Fixed-Length Data Elements)' },
    '010': { title: 'เลขควบคุมหอสมุดรัฐสภาอเมริกัน (LCCN)', subfields: { a: 'เลข LCCN' } },
    '020': { title: 'เลขมาตรฐานสากลประจำหนังสือ (ISBN)', subfields: { a: 'เลข ISBN', c: 'ราคา / เงื่อนไขการจัดหา', q: 'หมายเหตุจำแนก' } },
    '022': { title: 'เลขมาตรฐานสากลประจำวารสาร (ISSN)', subfields: { a: 'เลข ISSN' } },
    '035': { title: 'หมายเลขควบคุมระบบ (System Control Number)', subfields: { a: 'หมายเลขระบบ' } },
    '040': { title: 'แหล่งที่ลงรายการ / สถาบันผู้วิเคราะห์ (Cataloging Source)', subfields: { a: 'หน่วยงานต้นฉบับ', b: 'ภาษาที่ลงรายการ', c: 'หน่วยงานบันทึกข้อมูล', d: 'หน่วยงานปรับแก้' } },
    '041': { title: 'รหัสภาษาของทรัพยากร (Language Code)', subfields: { a: 'ภาษาเนื้อหา', h: 'ภาษาต้นฉบับ' } },
    '050': { title: 'เลขเรียกหนังสือระบบ LC (LC Call Number)', subfields: { a: 'เลขหมู่ LC', b: 'เลขประจำหนังสือ' } },
    '082': { title: 'เลขหมู่ทศนิยมดิวอี้ (DDC) และเลขประจำหนังสือ (Cutter)', subfields: { a: 'เลขหมู่ DDC', b: 'เลขประจำหนังสือ (Cutter)' } },
    '084': { title: 'เลขหมู่ระบบอื่น ๆ (Other Classification Number)', subfields: { a: 'เลขหมู่', b: 'เลขประจำหนังสือ' } },
    '100': { title: 'ชื่อผู้แต่ง (บุคคล) — รายการหลัก (Main Entry - Personal Name)', subfields: { a: 'ชื่อบุคคล', c: 'คำนำหน้า/ยศ', d: 'ปีเกิด-ปีตาย', e: 'บทบาทหน้าที่' } },
    '110': { title: 'ชื่อหน่วยงานหลัก / ผู้แต่ง (นิติบุคคล) (Main Entry - Corporate Name)', subfields: { a: 'ชื่อหน่วยงานหลัก', b: 'หน่วยงานย่อย' } },
    '111': { title: 'ชื่อการประชุม — รายการหลัก (Main Entry - Meeting Name)', subfields: { a: 'ชื่อการประชุม' } },
    '130': { title: 'ชื่อเรื่องแบบฉบับ — รายการหลัก (Uniform Title)', subfields: { a: 'ชื่อเรื่องแบบฉบับ' } },
    '240': { title: 'ชื่อเรื่องแบบฉบับ (Uniform Title)', subfields: { a: 'ชื่อเรื่องแบบฉบับ' } },
    '245': { title: 'ชื่อเรื่อง และส่วนแจ้งความรับผิดชอบ (Title Statement)', subfields: { a: 'ชื่อเรื่องหลัก', b: 'ชื่อเรื่องรอง/ส่วนขยายชื่อเรื่อง', c: 'ส่วนแจ้งความรับผิดชอบ' } },
    '246': { title: 'ชื่อเรื่องคู่ขนาน / ชื่อเรื่องแปรผัน (Varying Form of Title)', subfields: { a: 'ชื่อเรื่องคู่ขนาน', b: 'ส่วนขยายชื่อเรื่อง' } },
    '250': { title: 'ครั้งที่พิมพ์ (Edition Statement)', subfields: { a: 'ครั้งที่พิมพ์' } },
    '260': { title: 'สถานที่พิมพ์ สำนักพิมพ์ ปีที่พิมพ์ (Publication, Distribution)', subfields: { a: 'สถานที่พิมพ์', b: 'สำนักพิมพ์', c: 'ปีที่พิมพ์' } },
    '264': { title: 'ข้อมูลการผลิต การพิมพ์ และลิขสิทธิ์ (Production, Publication)', subfields: { a: 'สถานที่พิมพ์', b: 'สำนักพิมพ์', c: 'ปีที่พิมพ์' } },
    '300': { title: 'จำนวนหน้า ภาพประกอบ และขนาดเล่ม (Physical Description)', subfields: { a: 'จำนวนหน้า/เล่ม', b: 'ภาพประกอบ', c: 'ขนาดเล่ม' } },
    '490': { title: 'ชื่อชุด / ซีรีส์ (Series Statement)', subfields: { a: 'ชื่อชุด/ซีรีส์', v: 'ลำดับที่ในชุด' } },
    '500': { title: 'หมายเหตุทั่วไป (General Note)', subfields: { a: 'หมายเหตุทั่วไป' } },
    '504': { title: 'หมายเหตุบรรณานุกรม / ดรรชนี (Bibliography Note)', subfields: { a: 'หมายเหตุบรรณานุกรม' } },
    '505': { title: 'สารบัญเนื้อหาในเล่ม (Formatted Contents Note)', subfields: { a: 'สารบัญเนื้อหา' } },
    '520': { title: 'เรื่องย่อ / สาระสังเขป (Summary)', subfields: { a: 'เรื่องย่อ/สาระสังเขป' } },
    '541': { title: 'ราคา / แหล่งที่ได้มาเฉพาะ (Immediate Source of Acquisition)', subfields: { a: 'แหล่งที่ได้มา', c: 'ราคา/วิธีการได้มา', h: 'ราคา' } },
    '600': { title: 'หัวเรื่อง — ชื่อบุคคล (Subject - Personal Name)', subfields: { a: 'ชื่อบุคคล', x: 'หัวเรื่องย่อยทั่วไป' } },
    '610': { title: 'หัวเรื่อง — ชื่อนิติบุคคล (Subject - Corporate Name)', subfields: { a: 'ชื่อนิติบุคคล' } },
    '630': { title: 'หัวเรื่อง — ชื่อเรื่องแบบฉบับ (Subject - Uniform Title)', subfields: { a: 'ชื่อเรื่องแบบฉบับ' } },
    '650': { title: 'หัวเรื่อง (Subject - Topical Term)', subfields: { a: 'คำหัวเรื่อง', x: 'หัวเรื่องย่อยทั่วไป', y: 'หัวเรื่องย่อยเวลา', z: 'หัวเรื่องย่อยภูมิศาสตร์' } },
    '651': { title: 'หัวเรื่อง — ชื่อภูมิศาสตร์ (Subject - Geographic Name)', subfields: { a: 'ชื่อสถานที่/ภูมิศาสตร์' } },
    '700': { title: 'ผู้แต่งร่วม / ผู้แปล / ผู้วาดภาพ (Added Entry - Personal Name)', subfields: { a: 'ชื่อบุคคล', e: 'บทบาทหน้าที่' } },
    '710': { title: 'หน่วยงานร่วม (Added Entry - Corporate Name)', subfields: { a: 'ชื่อนิติบุคคล', b: 'หน่วยงานย่อย' } },
    '740': { title: 'ชื่อเรื่องสัมพันธ์ / ชื่อเรื่องเพิ่มเติม (Added Entry - Related Title)', subfields: { a: 'ชื่อเรื่อง' } },
    '830': { title: 'ชื่อชุดแบบฉบับ — รายการเพิ่ม (Series Added Entry)', subfields: { a: 'ชื่อชุด' } },
    '852': { title: 'ตำแหน่งที่ตั้ง / เลขเรียกท้องถิ่น (Location)', subfields: { a: 'ห้องสมุด', b: 'หมวดหมู่/สถานที่จัดเก็บ', h: 'เลขเรียก' } },
    '856': { title: 'URL รูปภาพหน้าปก / แหล่งเข้าถึงอิเล็กทรอนิกส์ (Electronic Access)', subfields: { u: 'ลิงก์ URL', y: 'ข้อความลิงก์' } },
    '907': { title: 'หมายเลขระเบียนท้องถิ่น (Local Bib ID)', subfields: { a: 'รหัสระเบียน', b: 'รหัสสถาบัน' } },
    '990': { title: 'แหล่งที่ได้รับ (Acquisition Source)', subfields: { a: 'แหล่งที่ได้รับ' } }
  };

  const isMarcControlTag = (tagID: string): boolean => {
    const t = String(tagID || '').trim().toUpperCase();
    if (!t) return false;
    if (t === 'LEADER') return true;
    const n = parseInt(t, 10);
    return !isNaN(n) && n >= 0 && n <= 9;
  };

  const extractMarcSubfieldCodes = (tagID: string, data: string): string[] => {
    if (isMarcControlTag(tagID)) return [];
    const matches = Array.from(String(data || '').matchAll(/[\u001f\$]([a-z0-9])/gi));
    return matches.map(m => `$${m[1].toLowerCase()}`);
  };

  const getMarcTagExplainText = (tagID: string, data: string): { main: string; detail: string } => {
    const rawTag = String(tagID || '').trim();
    const upperTag = rawTag.toUpperCase();
    const normTag = upperTag === 'LEADER' ? 'Leader' : (/^\d+$/.test(rawTag) ? rawTag.padStart(3, '0') : rawTag);
    const preset = MARC_TAG_THAI_DESCRIPTIONS[normTag];
    const codes = extractMarcSubfieldCodes(normTag, data);

    const dbTag = usmarcSchema?.tags?.find((t: any) => String(t.tag).padStart(3, '0') === normTag);
    const dbSubfields = (usmarcSchema?.subfields || []).filter((sf: any) => String(sf.tag).padStart(3, '0') === normTag);

    const main = preset?.title || dbTag?.description || (normTag ? `เขตข้อมูล MARC ${normTag}` : 'ระบุเลขแท็ก MARC');

    let detail = '';
    if (isMarcControlTag(normTag)) {
      detail = 'เขตข้อมูลควบคุม (Control Field — ไม่มีรหัสเขตข้อมูลย่อย)';
    } else if (codes.length > 0) {
      const uniqueCodes = Array.from(new Set(codes));
      const parts = uniqueCodes
        .map(code => {
          const letter = code.replace('$', '');
          const thSf = preset?.subfields?.[letter];
          const dbSf = dbSubfields.find((sf: any) => String(sf.subfield_cd).toLowerCase() === letter)?.description;
          const desc = thSf || dbSf || '';
          return desc ? `${code} ${desc}` : code;
        })
        .filter(Boolean);
      detail = parts.join(' • ');
    } else if (dbSubfields.length > 0) {
      detail = `รองรับเขตข้อมูลย่อย: ${dbSubfields.slice(0, 4).map((sf: any) => `$${sf.subfield_cd} ${sf.description}`).join(', ')}`;
    }
    return { main, detail };
  };

  const buildInitialMarcRowsForBook = (book: any): EditableMarcRow[] => {
    if (!book) return [];
    const baseList =
      Array.isArray(book.marc_tags) && book.marc_tags.length > 0
        ? book.marc_tags
        : generateMarcTagsFromRecord({
            id: book.id,
            date: book.date_added || '',
            col1: '1',
            accession_no: book.accession_no || book.barcode || '',
            isbn: book.isbn || '-',
            issn_022: book.issn_022 || '-',
            author_personal: book.author || '-',
            author_corporate: book.author_corporate || '-',
            authors_100: getBookAuthors100(book),
            corporate_110: getBookCorporate110(book),
            title_245a: book.title || '-',
            title_245b: book.subtitle || '-',
            titles_246: getBookTitles246(book),
            responsibility_245c: book.author_statement || '-',
            ddc_082a: book.ddc || '000',
            cutter_082b: book.call_sub || '-',
            pub_place: book.publication_place || 'กรุงเทพฯ',
            publisher: book.publisher || '-',
            pub_year: book.publication_year || '-',
            pages_300a: book.pages || '-',
            illustration_300b: book.illustration || '-',
            dimensions_300c: book.dimensions_300c || '-',
            subject_650a: book.subject || '-',
            subject_650_2: book.subject_2 || '-',
            subject_650_3: book.subject_3 || '-',
            subject_650_4: book.subject_650_4 || '-',
            subject_650_5: book.subject_650_5 || '-',
            copies: book.copies || '1',
            note_contents_505: book.note_contents_505 || '-',
            summary_520: book.description || '-',
            edition_250: book.edition || '-',
            price_541: book.price || '-',
            series_490: book.series || '-',
            added_entry_700: book.added_entry_700 || '-',
            contributors_700: getBookContributors700(book),
            acquisition_source: book.acquisition_source || 'สั่งซื้อ',
            electronic_856: book.cover_image || '-',
            cover_image: book.cover_image || '',
            extra_marc_fields: getBookExtraMarcFields(book),
            col2: book.library_branch || '',
            source_type: book.resource_type || '',
            col3: book.resource_type || '',
            storage_location: book.storage_location || book.category || '',
            status: book.status || ''
          });

    return baseList.map((t: any, idx: number) => ({
      id: `marc_edit_${book.id || 'book'}_${idx}_${String(t?.tagID || '')}`,
      tagID: String(t?.tagID || '').trim(),
      indc1: String(t?.indc1 || ''),
      indc2: String(t?.indc2 || ''),
      data: String(t?.data || ''),
      ...(t?.fromInternet ? { fromInternet: true } : {})
    }));
  };

  useEffect(() => {
    if (activeSubItemId !== 'adm_edit_marc' || !selectedBook) return;
    const key = `${selectedBook.id || ''}__${selectedBook.updated_at || ''}`;
    if (editMarcLoadedKey !== key && !editMarcDirty) {
      setEditMarcRows(buildInitialMarcRowsForBook(selectedBook));
      setEditMarcLoadedKey(key);
      setEditingMarcRowId(null);
    }
  }, [activeSubItemId, selectedBook?.id, selectedBook?.updated_at]);

  const handleSaveEditMarcRows = async () => {
    if (!selectedBook) return;
    const cleanRows = editMarcRows
      .map(r => {
        const rawTag = String(r.tagID || '').trim();
        const normTag = rawTag.toUpperCase() === 'LEADER' ? 'Leader' : (/^\d+$/.test(rawTag) ? rawTag.padStart(3, '0') : rawTag);
        return {
          tagID: normTag,
          indc1: String(r.indc1 || '').slice(0, 1),
          indc2: String(r.indc2 || '').slice(0, 1),
          data: String(r.data || '').trim(),
          ...(r.fromInternet ? { fromInternet: true } : {})
        };
      })
      .filter(r => r.tagID !== '');

    if (cleanRows.length === 0) {
      showNotice('กรุณามีแท็ก MARC 21 อย่างน้อย 1 แท็กก่อนบันทึก');
      return;
    }

    const cleanPunct = (s: string) =>
      String(s || '')
        .replace(/[\s\/:;=,]+$/, '')
        .replace(/^[\s\/:;=,]+/, '')
        .trim();
    const stripSubs = (s: string) =>
      String(s || '')
        .replace(/^\s*[\u001f\$][a-z0-9]\s*/i, '')
        .replace(/\s*[\u001f\$][a-z0-9]\s*/gi, ' ')
        .trim();
    const byTag = (tagId: string) => cleanRows.filter(t => String(t.tagID).padStart(3, '0') === tagId);

    const t020 = byTag('020');
    const nextIsbn = t020.length > 0 ? cleanPunct(parseUctalMarcSubfield(t020[0].data, 'a') || stripSubs(t020[0].data)) : '';
    const t022 = byTag('022');
    const nextIssn = t022.length > 0 ? cleanPunct(parseUctalMarcSubfield(t022[0].data, 'a') || stripSubs(t022[0].data)) : '-';

    const t082 = byTag('082');
    const nextDdc = t082.length > 0 ? cleanPunct(parseUctalMarcSubfield(t082[0].data, 'a') || stripSubs(t082[0].data)) : '';
    const nextCutter = t082.length > 0 ? cleanPunct(parseUctalMarcSubfield(t082[0].data, 'b')) : '';
    const nextCallNumber = [nextDdc, nextCutter].filter(Boolean).join(' ');

    const next100s = byTag('100')
      .map(t => cleanPunct(parseUctalMarcSubfield(t.data, 'a') || stripSubs(t.data)))
      .filter(v => v && v !== '-');
    const next110s = byTag('110')
      .map(t => {
        const a = parseUctalMarcSubfield(t.data, 'a');
        const b = parseUctalMarcSubfield(t.data, 'b');
        return cleanPunct([a, b].filter(Boolean).join(' ') || stripSubs(t.data));
      })
      .filter(v => v && v !== '-');

    const t245 = byTag('245');
    let nextTitle = selectedBook.title || '';
    let nextAuthorStatement = '';
    if (t245.length > 0) {
      const a = cleanPunct(parseUctalMarcSubfield(t245[0].data, 'a'));
      const b = cleanPunct(parseUctalMarcSubfield(t245[0].data, 'b'));
      const c = cleanPunct(parseUctalMarcSubfield(t245[0].data, 'c'));
      if (a) nextTitle = b ? `${a} : ${b}` : a;
      else nextTitle = cleanPunct(stripSubs(t245[0].data)) || nextTitle;
      nextAuthorStatement = c;
    }

    const next246s = byTag('246')
      .map(t => {
        const a = cleanPunct(parseUctalMarcSubfield(t.data, 'a'));
        const b = cleanPunct(parseUctalMarcSubfield(t.data, 'b'));
        if (a && b) return `${a} : ${b}`;
        return a || cleanPunct(stripSubs(t.data));
      })
      .filter(v => v && v !== '-');

    const t250 = byTag('250');
    const nextEdition = t250.length > 0 ? cleanPunct(parseUctalMarcSubfield(t250[0].data, 'a') || stripSubs(t250[0].data)) : '';

    const t260 = byTag('260').length > 0 ? byTag('260') : byTag('264');
    const nextPubPlace = t260.length > 0 ? cleanPunct(parseUctalMarcSubfield(t260[0].data, 'a')) : '';
    const nextPublisher = t260.length > 0 ? cleanPunct(parseUctalMarcSubfield(t260[0].data, 'b')) : '';
    const nextPubYear = t260.length > 0 ? cleanPunct(parseUctalMarcSubfield(t260[0].data, 'c')).replace(/\.$/, '').trim() : '';

    const t300 = byTag('300');
    const nextPages = t300.length > 0 ? cleanPunct(parseUctalMarcSubfield(t300[0].data, 'a') || stripSubs(t300[0].data)) : '';
    const nextIllus = t300.length > 0 ? cleanPunct(parseUctalMarcSubfield(t300[0].data, 'b')) : '';
    const nextDim = t300.length > 0 ? cleanPunct(parseUctalMarcSubfield(t300[0].data, 'c')) : '';

    const t490 = byTag('490');
    const nextSeries = t490.length > 0
      ? (() => {
          const sa = cleanPunct(parseUctalMarcSubfield(t490[0].data, 'a'));
          const sv = cleanPunct(parseUctalMarcSubfield(t490[0].data, 'v'));
          return sv ? `${sa} ; ${sv}` : (sa || cleanPunct(stripSubs(t490[0].data)));
        })()
      : '';

    const t505 = byTag('505');
    const nextNote505 = t505.length > 0
      ? t505.map(t => cleanPunct(parseUctalMarcSubfield(t.data, 'a') || stripSubs(t.data))).filter(Boolean).join(' -- ')
      : '';

    const t520 = byTag('520');
    const nextDesc = t520.length > 0
      ? t520.map(t => (parseUctalMarcSubfield(t.data, 'a') || stripSubs(t.data)).trim()).filter(Boolean).join('\n')
      : '';

    const t541 = byTag('541');
    const nextPrice = t541.length > 0
      ? cleanPunct(parseUctalMarcSubfield(t541[0].data, 'c') || parseUctalMarcSubfield(t541[0].data, 'h') || stripSubs(t541[0].data))
      : '';

    const next650s = byTag('650')
      .map(t => {
        const a = cleanPunct(parseUctalMarcSubfield(t.data, 'a'));
        const subs = [parseUctalMarcSubfield(t.data, 'x'), parseUctalMarcSubfield(t.data, 'y'), parseUctalMarcSubfield(t.data, 'z')]
          .map(x => cleanPunct(x))
          .filter(Boolean);
        return a ? (subs.length > 0 ? `${a} -- ${subs.join(' -- ')}` : a) : cleanPunct(stripSubs(t.data));
      })
      .filter(v => v && v !== '-');

    const next700s = byTag('700')
      .map(t => {
        const namePart = cleanPunct(parseUctalMarcSubfield(t.data, 'a') || '');
        const rolePart = cleanPunct(parseUctalMarcSubfield(t.data, 'e') || '').replace(/\.$/, '').trim();
        const fallback = namePart || cleanPunct(stripSubs(t.data));
        if (!fallback || fallback === '-') return '';
        return rolePart ? `${fallback}, ${rolePart}.` : fallback;
      })
      .filter(Boolean);

    const t856 = byTag('856');
    const nextCover = t856.length > 0 ? (parseUctalMarcSubfield(t856[0].data, 'u') || stripSubs(t856[0].data)).trim() : '';

    const t990 = byTag('990');
    const nextAcqSource = t990.length > 0
      ? cleanPunct(parseUctalMarcSubfield(t990[0].data, 'a') || stripSubs(t990[0].data))
      : (selectedBook.acquisition_source || 'สั่งซื้อ');

    const nextExtraFields = cleanRows
      .filter(t => t.tagID && !CORE_FIXED_MARC_TAGS.has(String(t.tagID).padStart(3, '0')) && !['Leader', 'LEADER'].includes(String(t.tagID)))
      .map((t, idx) => ({
        id: `ext_${t.tagID}_${idx}`,
        tagID: String(t.tagID).padStart(3, '0'),
        indc1: t.indc1 || '',
        indc2: t.indc2 || '',
        data: t.data
      }));

    const joined700 = next700s.join(' ; ');
    const nowIso = new Date().toISOString();

    const bookToSave = {
      ...selectedBook,
      isbn: nextIsbn,
      issn_022: nextIssn,
      ddc: nextDdc || selectedBook.ddc || '',
      call_sub: nextCutter,
      call_number: nextCallNumber || selectedBook.call_number || '',
      author: next100s[0] || (next110s[0] ? '' : 'ไม่ระบุผู้แต่ง'),
      authors_100: next100s,
      author_corporate: next110s[0] || '',
      corporate_110: next110s,
      title: nextTitle,
      author_statement: nextAuthorStatement,
      subtitle: next246s[0] || '',
      titles_246: next246s,
      edition: nextEdition,
      publication_place: nextPubPlace,
      publisher: nextPublisher,
      publication_year: nextPubYear,
      pages: nextPages,
      illustration: nextIllus,
      illustration_300b: nextIllus,
      dimensions_300c: nextDim,
      series: nextSeries,
      note_contents_505: nextNote505,
      '505 Contents': nextNote505,
      description: nextDesc,
      price: nextPrice,
      subject: next650s[0] || '',
      subject_2: next650s[1] || '',
      subject_3: next650s[2] || '',
      subject_650_4: next650s[3] || '',
      subject_650_5: next650s[4] || '',
      added_entry_700: joined700,
      co_authors: joined700,
      contributors_700: next700s,
      cover_image: nextCover,
      acquisition_source: nextAcqSource,
      extra_marc_fields: nextExtraFields,
      marc_tags: cleanRows,
      updated_at: nowIso
    };

    setIsSavingEditMarc(true);
    try {
      setSelectedBook(bookToSave);
      await onEditBook(bookToSave);
      setEditMarcDirty(false);
      setEditingMarcRowId(null);
      setEditMarcLoadedKey(`${bookToSave.id || ''}__${nowIso}`);
      showNotice(`บันทึกระเบียน MARC 21 (${cleanRows.length} แท็ก) ของ "${nextTitle}" ลงฐานข้อมูลเรียบร้อยแล้ว`);
    } catch {
      showNotice('เกิดข้อผิดพลาดในการบันทึกระเบียน MARC 21');
    } finally {
      setIsSavingEditMarc(false);
    }
  };

  const normalizeIdentifierCode = (val: any) =>
    String(val || '')
      .replace(/[^0-9X]/gi, '')
      .toUpperCase();

  const applyMatchedBookToBibForm = (matched: any, matchedField: 'isbn' | 'issn') => {
    if (!matched) return;
    const cleanStr = (v: any, fallback = '') => {
      const s = String(v || '').trim();
      if (!s || s === '-' || s === 'ไม่ระบุผู้แต่ง' || s === 'ไม่ระบุสำนักพิมพ์' || s === 'ไม่มีชื่อเรื่อง') {
        return fallback;
      }
      return s;
    };

    const next100 = getBookAuthors100(matched).map(s => cleanStr(s)).filter(Boolean);
    const next110 = getBookCorporate110(matched).map(s => cleanStr(s)).filter(Boolean);
    const next246 = getBookTitles246(matched).map(s => cleanStr(s)).filter(Boolean);
    const next700 = getBookContributors700(matched).map(s => cleanStr(s)).filter(Boolean);

    const rawSubjects: string[] = [];
    const pushSub = (val: any) => {
      const str = cleanStr(val);
      if (!str || str === 'ทั่วไป') return;
      for (const part of str.split(/\s*;\s*/)) {
        const t = part.trim();
        if (t && t !== '-' && t !== 'ทั่วไป' && !rawSubjects.includes(t)) {
          rawSubjects.push(t);
        }
      }
    };
    pushSub(matched.subject || matched.subject_650a);
    pushSub(matched.subject_2 || matched.subject_650_2);
    pushSub(matched.subject_3 || matched.subject_650_3);
    pushSub(matched.subject_650_4);
    pushSub(matched.subject_650_5);
    if (Array.isArray(matched.all650Subjects)) {
      matched.all650Subjects.forEach((s: any) => pushSub(s));
    }
    if (Array.isArray(matched.marc_tags)) {
      matched.marc_tags
        .filter((t: any) => t && String(t.tagID) === '650' && t.data)
        .forEach((t: any) => pushSub(stripSubfieldPrefix(t.data)));
    }

    const extractTagText = (tagId: string): string => {
      if (!Array.isArray(matched.marc_tags)) return '';
      const foundTag = matched.marc_tags.find((t: any) => t && String(t.tagID).padStart(3, '0') === tagId && t.data);
      if (!foundTag) return '';
      const raw = String(foundTag.data || '')
        .replace(/^\$[a-z0-9]\s*/i, '')
        .replace(/\s*\$[a-z0-9]\s*/gi, ' ')
        .trim();
      return !raw || raw === '-' ? '' : raw;
    };

    const isLegacySheet = String(matched.source || '').includes('Google Sheet');
    const resolvedEdition =
      cleanStr(matched.edition_250) ||
      cleanStr(extractTagText('250')) ||
      cleanStr(matched.edition, 'พิมพ์ครั้งที่ 1');
    const resolvedSeries =
      cleanStr(matched.series_490) ||
      cleanStr(extractTagText('490')) ||
      (isLegacySheet && String(matched.series || '').trim() === '1' ? '' : cleanStr(matched.series));
    const resolvedNote505 =
      matched.note_contents_505 === '-'
        ? cleanStr(extractTagText('505'))
        : (cleanStr(matched.note_contents_505) || cleanStr(extractTagText('505')));
    const resolvedSummary520 =
      cleanStr(matched.summary_520) ||
      cleanStr(extractTagText('520')) ||
      cleanStr(matched.description);
    const resolvedPrice541 =
      cleanStr(matched.price_541) ||
      cleanStr(extractTagText('541')) ||
      cleanStr(matched.price);

    const ddcVal = cleanStr(matched.ddc_082a || matched.ddc);
    const cutterVal = cleanStr(matched.cutter_082b || matched.call_sub);
    const callNoVal = cleanStr(matched.call_number) || (ddcVal && cutterVal ? `${ddcVal} ${cutterVal}` : ddcVal || cutterVal);
    const resolvedLoc = normalizeStorageLocation(cleanStr(matched.storage_location || matched.category, 'หมวด 000 เบ็ดเตล็ด'));
    const resolvedRt = normalizeResourceType(
      cleanStr(matched.resource_type || matched.source_type || matched.col3) ||
        getAutoResourceTypeForStorageLocation(resolvedLoc, ddcVal)
    );
    const resolvedBranch = normalizeLibraryBranch(
      cleanStr(matched.library_branch || matched.col2, getSavedBranches()[0] || 'สาขาห้องสมุดอิกเราะอฺ')
    );
    const nextCover = cleanStr(matched.cover_image || matched.electronic_856);
    const nextExtraFields = getBookExtraMarcFields(matched);

    setIsCutterManual(Boolean(cutterVal));
    identifierAutoFilledRef.current = true;

    setBibForm(prev => ({
      ...prev,
      isbn: matchedField === 'isbn' ? (prev.isbn || cleanStr(matched.isbn)) : (cleanStr(matched.isbn) || prev.isbn),
      issn_022: matchedField === 'issn' ? (prev.issn_022 || cleanStr(matched.issn_022)) : (cleanStr(matched.issn_022) || prev.issn_022),
      ddc: ddcVal,
      call_sub: cutterVal,
      call_number: callNoVal,
      author: next100[0] || '',
      authors_100: next100.length > 0 ? next100 : [''],
      author_corporate: next110[0] || '',
      corporate_110: next110.length > 0 ? next110 : [''],
      title: cleanStr(matched.title_245a || matched.title),
      author_statement: cleanStr(matched.responsibility_245c || matched.author_statement || next100[0] || next110[0]),
      subtitle: next246[0] || '',
      titles_246: next246.length > 0 ? next246 : [''],
      edition: resolvedEdition,
      publication_place: cleanStr(matched.pub_place || matched.publication_place, 'กรุงเทพฯ'),
      publisher: cleanStr(matched.publisher),
      publication_year: cleanStr(matched.pub_year || matched.publication_year, prev.publication_year),
      pages: cleanStr(matched.pages_300a || matched.pages),
      illustration: cleanStr(matched.illustration_300b || matched.illustration, 'ภาพประกอบ'),
      dimensions_300c: cleanStr(matched.dimensions_300c, '21 ซม.'),
      series: resolvedSeries,
      note_contents_505: resolvedNote505,
      description: resolvedSummary520,
      price: resolvedPrice541,
      subject: rawSubjects[0] || '',
      subject_2: rawSubjects[1] || '',
      subject_3: rawSubjects[2] || '',
      subject_650_4: rawSubjects[3] || '',
      subject_650_5: rawSubjects[4] || '',
      extraSubjects: rawSubjects.slice(5),
      added_entry_700: next700.join(' ; '),
      contributors_700: next700.length > 0 ? next700 : [''],
      co_authors: next700.join(' ; '),
      acquisition_source: cleanStr(matched.acquisition_source, 'สั่งซื้อ'),
      show_in_opac: matched.show_in_opac !== undefined ? Boolean(matched.show_in_opac) : true,
      is_recommended: Boolean(matched.is_recommended),
      extra_marc_fields: nextExtraFields,
      library_branch: resolvedBranch,
      resource_type: resolvedRt,
      storage_location: resolvedLoc,
      category: resolvedLoc,
      language: cleanStr(matched.language, 'ไทย'),
      cover_image: nextCover
    }));
  };

  const parseUctalMarcSubfield = (dataStr: string, subfieldCode: string): string => {
    if (!dataStr) return '';
    const escaped = subfieldCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`[\\u001f\\$]${escaped}\\s*([^\\u001f\\$]*)`, 'i');
    const m = String(dataStr).match(regex);
    return m ? m[1].trim() : '';
  };

  const handleSearchUctal = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!uctalKeyword.trim()) return;
    setIsUctalLoading(true);
    try {
      const res = await fetch('/api/uctal-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keyword: uctalKeyword.trim(),
          region: uctalRegion,
          pageno: 1,
          perpage: 15
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.results)) {
          setUctalResults(data.results);
          setUctalTotalFound(data.found ?? data.results.length);
          setIsUctalPanelOpen(true);
          if (data.results.length === 0) {
            showNotice('ไม่พบรายการหนังสือในฐานข้อมูล UC-TAL');
          } else {
            showNotice(`พบ ${data.found || data.results.length} รายการจากสหบรรณานุกรมสถาบันอุดมศึกษาไทย (UC-TAL)`);
          }
        } else {
          showNotice(data.error || 'ไม่สามารถค้นหาข้อมูลจาก UC-TAL ได้');
        }
      } else {
        showNotice('ไม่สามารถเชื่อมต่อกับบริการ UC-TAL Web Services ได้');
      }
    } catch (err) {
      console.warn('UC-TAL search error:', err);
      showNotice('เกิดข้อผิดพลาดในการเชื่อมต่อ UC-TAL');
    } finally {
      setIsUctalLoading(false);
    }
  };

  const handleImportUctalToBibForm = (item: any, selectedLibrary?: any) => {
    if (!item) return;

    const cleanStr = (v: any, fallback = '') => {
      const s = String(v || '').trim();
      if (
        !s ||
        s === '-' ||
        s === 'ไม่ระบุผู้แต่ง' ||
        s === 'ไม่ระบุสำนักพิมพ์' ||
        s === 'ไม่มีชื่อเรื่อง'
      ) {
        return fallback;
      }
      return s;
    };
    const cleanPunct = (raw: string) =>
      String(raw || '')
        .replace(/[\s\/:;=,]+$/, '')
        .replace(/^[\s\/:;=,]+/, '')
        .trim();
    const stripAnySubfields = (raw: string) =>
      String(raw || '')
        .replace(/^\s*[\u001f\$][a-z0-9]\s*/i, '')
        .replace(/\s*[\u001f\$][a-z0-9]\s*/gi, ' ')
        .trim();

    let rawMarcList: Array<{ tagID: string; indc1?: string; indc2?: string; data: string; fromInternet?: boolean }> = [];
    if (Array.isArray(item.marcRaw) && item.marcRaw.length > 0) {
      rawMarcList = JSON.parse(JSON.stringify(item.marcRaw));
    } else if (Array.isArray(item.marc_tags) && item.marc_tags.length > 0) {
      rawMarcList = JSON.parse(JSON.stringify(item.marc_tags));
    }

    const institutionSymbol = selectedLibrary?.symbol || selectedLibrary?.locationSymbol || '';
    const institutionName = selectedLibrary?.nameTh || selectedLibrary?.locationNameTh || '';

    const tagsById = (tagId: string) =>
      rawMarcList.filter(t => t && String(t.tagID || '').padStart(3, '0') === tagId && String(t.data || '').trim());

    // 020 ISBN & $c Price
    const tags020 = tagsById('020');
    let rawIsbn = cleanStr(item.isbn);
    if (!rawIsbn && tags020.length > 0) {
      rawIsbn = cleanPunct(parseUctalMarcSubfield(tags020[0].data, 'a') || stripAnySubfields(tags020[0].data));
    }
    let priceFrom020 = '';
    for (const t of tags020) {
      const c = parseUctalMarcSubfield(t.data, 'c');
      if (c) {
        priceFrom020 = cleanPunct(c).replace(/\.$/, '').trim();
        if (priceFrom020) break;
      }
    }

    // 022 ISSN
    const tags022 = tagsById('022');
    const rawIssn =
      cleanStr(item.issn_022) ||
      (tags022.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags022[0].data, 'a') || stripAnySubfields(tags022[0].data)) : '');

    // 082 $a DDC & $b Cutter
    const tags082 = tagsById('082');
    const ddcFromTag = tags082.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags082[0].data, 'a')) : '';
    const ddcVal = cleanStr(item.ddc_082a || item.ddc || ddcFromTag);
    const cutterFromTag = tags082.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags082[0].data, 'b')) : '';

    // 100 Personal Authors (Repeatable)
    const authors100FromMarc = tagsById('100')
      .map(t => cleanStr(parseUctalMarcSubfield(t.data, 'a') || stripAnySubfields(t.data)))
      .filter(Boolean);
    const next100 =
      authors100FromMarc.length > 0
        ? Array.from(new Set(authors100FromMarc))
        : [cleanStr(item.author_personal || item.author)].filter(Boolean);

    // 110 Corporate Authors (Repeatable)
    const corp110FromMarc = tagsById('110')
      .map(t => {
        const a = parseUctalMarcSubfield(t.data, 'a');
        const b = parseUctalMarcSubfield(t.data, 'b');
        const joined = [a, b].filter(Boolean).join(' ').trim();
        return cleanStr(joined || stripAnySubfields(t.data));
      })
      .filter(Boolean);
    const next110 =
      corp110FromMarc.length > 0
        ? Array.from(new Set(corp110FromMarc))
        : [cleanStr(item.author_corporate)].filter(Boolean);

    // 245 Title & Statement of Responsibility
    const tags245 = tagsById('245');
    let titleFull = '';
    let resp245c = '';
    if (tags245.length > 0) {
      const a = cleanPunct(parseUctalMarcSubfield(tags245[0].data, 'a'));
      const b = cleanPunct(parseUctalMarcSubfield(tags245[0].data, 'b'));
      const c = cleanPunct(parseUctalMarcSubfield(tags245[0].data, 'c'));
      if (a) {
        titleFull = b ? `${a} : ${b}` : a;
      } else {
        titleFull = cleanPunct(stripAnySubfields(tags245[0].data));
      }
      resp245c = c;
    }
    if (!titleFull) {
      const rawT = cleanStr(item.title_245a || item.title);
      titleFull = cleanPunct(rawT.split(/\s+\/\s+/)[0] || rawT);
    }
    if (!resp245c) {
      resp245c = cleanPunct(cleanStr(item.responsibility_245c || item.responsibility)) || next100[0] || next110[0] || '';
    }

    // 246 Varying / Parallel Titles (Repeatable)
    const titles246FromMarc = tagsById('246')
      .map(t => {
        const a = cleanPunct(parseUctalMarcSubfield(t.data, 'a'));
        const b = cleanPunct(parseUctalMarcSubfield(t.data, 'b'));
        if (a && b) return `${a} : ${b}`;
        return a || cleanPunct(stripAnySubfields(t.data));
      })
      .filter(s => s && s !== '-');
    const next246 =
      titles246FromMarc.length > 0
        ? Array.from(new Set(titles246FromMarc))
        : [cleanStr(item.title_varying_246) || cleanStr(item.title_245b)].filter(Boolean);

    // 250 Edition
    const tags250 = tagsById('250');
    const edition250 =
      (tags250.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags250[0].data, 'a') || stripAnySubfields(tags250[0].data)) : '') ||
      cleanStr(item.edition_250) ||
      'พิมพ์ครั้งที่ 1';

    // 260 Imprint ($a Place, $b Publisher, $c Year)
    const tags260 = tagsById('260').length > 0 ? tagsById('260') : tagsById('264');
    const pubPlaceFromTag = tags260.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags260[0].data, 'a')) : '';
    const publisherFromTag = tags260.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags260[0].data, 'b')) : '';
    const pubYearFromTag = tags260.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags260[0].data, 'c')).replace(/\.$/, '').trim() : '';

    const resolvedPubPlace = cleanPunct(cleanStr(item.pubPlace || item.pub_place || pubPlaceFromTag, 'กรุงเทพฯ')) || 'กรุงเทพฯ';
    const resolvedPublisher = cleanPunct(cleanStr(item.publisher || publisherFromTag));
    const resolvedPubYear = cleanPunct(cleanStr(item.pubYear || item.pub_year || pubYearFromTag));

    // Cutter (082 $b) after resolving author, title, year
    const rawCutterVal = cleanStr(item.cutter_082b || item.cutter || cutterFromTag) ||
      generateThaiCutter(next100[0] || next110[0] || '', titleFull);
    const cutterVal = String(rawCutterVal || '').replace(/\s+\d{4}$/, '').trim();
    const callNoVal = ddcVal && cutterVal ? `${ddcVal} ${cutterVal}` : (ddcVal || cutterVal);

    // 300 Physical Description
    const tags300 = tagsById('300');
    const pagesFromTag = tags300.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags300[0].data, 'a')) : '';
    const illusFromTag = tags300.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags300[0].data, 'b')) : '';
    const dimFromTag = tags300.length > 0 ? cleanPunct(parseUctalMarcSubfield(tags300[0].data, 'c')) : '';

    const resolvedPages = cleanPunct(cleanStr(item.pages_300a || item.pages || pagesFromTag));
    const resolvedIllus = cleanPunct(cleanStr(item.illustration_300b || illusFromTag, 'ภาพประกอบ'));
    const resolvedDim = cleanPunct(cleanStr(item.dimensions_300c || dimFromTag, '21 ซม.'));

    // 490 Series
    const tags490 = tagsById('490');
    let series490 = '';
    if (tags490.length > 0) {
      const sa = cleanPunct(parseUctalMarcSubfield(tags490[0].data, 'a'));
      const sv = cleanPunct(parseUctalMarcSubfield(tags490[0].data, 'v'));
      series490 = sv ? `${sa} ; ${sv}` : (sa || cleanPunct(stripAnySubfields(tags490[0].data)));
    }
    if (!series490) {
      series490 = cleanStr(item.series_490 || item.series);
    }

    // 505 Contents Note
    const tags505 = tagsById('505');
    const note505 =
      cleanStr(item.note_contents_505) ||
      (tags505.length > 0
        ? tags505.map(t => cleanStr(parseUctalMarcSubfield(t.data, 'a') || stripAnySubfields(t.data))).filter(Boolean).join(' -- ')
        : '');

    // 520 Summary
    const tags520 = tagsById('520');
    const summary520 =
      cleanStr(item.summary_520 || item.summary) ||
      (tags520.length > 0 ? cleanStr(parseUctalMarcSubfield(tags520[0].data, 'a') || stripAnySubfields(tags520[0].data)) : '');

    // 541 Price
    const tags541 = tagsById('541');
    const priceFrom541Tag = tags541.length > 0
      ? cleanStr(parseUctalMarcSubfield(tags541[0].data, 'c') || parseUctalMarcSubfield(tags541[0].data, 'h') || stripAnySubfields(tags541[0].data))
      : '';
    const resolvedPrice = cleanStr(priceFrom020 || item.price_541 || priceFrom541Tag);

    // 650 Subject Headings (All headings cleanly mapped)
    const rawSubjects: string[] = [];
    const pushSub = (val: any) => {
      const s = cleanStr(val);
      if (!s || s === 'ทั่วไป') return;
      for (const part of s.split(/\s*;\s*/)) {
        const cleanPart = cleanPunct(part);
        if (cleanPart && cleanPart !== '-' && cleanPart !== 'ทั่วไป' && !rawSubjects.includes(cleanPart)) {
          rawSubjects.push(cleanPart);
        }
      }
    };
    tagsById('650').forEach(t => {
      const a = cleanPunct(parseUctalMarcSubfield(t.data, 'a'));
      const subs = [
        parseUctalMarcSubfield(t.data, 'x'),
        parseUctalMarcSubfield(t.data, 'y'),
        parseUctalMarcSubfield(t.data, 'z')
      ]
        .map(x => cleanPunct(x))
        .filter(Boolean);
      const heading = a ? (subs.length > 0 ? `${a} -- ${subs.join(' -- ')}` : a) : stripAnySubfields(t.data);
      pushSub(heading);
    });
    if (Array.isArray(item.all650Subjects)) {
      item.all650Subjects.forEach((s: any) => pushSub(s));
    }
    pushSub(item.subject_650a || item.subject);
    pushSub(item.subject_650_2);
    pushSub(item.subject_650_3);
    pushSub(item.subject_650_4);
    pushSub(item.subject_650_5);

    // 700 Added Entries (Contributors + Role $e)
    const next700FromMarc = tagsById('700')
      .map(t => {
        const namePart = cleanPunct(parseUctalMarcSubfield(t.data, 'a') || '');
        const rolePart = cleanPunct(parseUctalMarcSubfield(t.data, 'e') || '').replace(/\.$/, '').trim();
        const fallbackName = namePart || cleanPunct(stripAnySubfields(t.data));
        if (!fallbackName || fallbackName === '-') return '';
        return rolePart ? `${fallbackName}, ${rolePart}.` : fallbackName;
      })
      .filter(Boolean);
    const next700 =
      next700FromMarc.length > 0
        ? Array.from(new Set(next700FromMarc))
        : cleanStr(item.added_entry_700)
            .split(/\s*;\s*/)
            .map(s => s.trim())
            .filter(s => s && s !== '-');

    // 856 $u Cover image
    const tags856 = tagsById('856');
    const cover856 =
      cleanStr(item.coverImage || item.cover_image || item.electronic_856) ||
      (tags856.length > 0 ? cleanStr(parseUctalMarcSubfield(tags856[0].data, 'u') || stripAnySubfields(tags856[0].data)) : '');

    // 041 Language
    const langCode = cleanStr(item.language_041 || (tagsById('041')[0] ? parseUctalMarcSubfield(tagsById('041')[0].data, 'a') : '')).toLowerCase();
    const resolvedLang = langCode.startsWith('eng') ? 'อังกฤษ' : langCode.startsWith('ara') ? 'อาหรับ' : langCode.startsWith('chi') ? 'จีน' : 'ไทย';

    // Extra non-core MARC tags (e.g., 050, 084, 500, 504, 600, 610, 651, 710, 740, 830, 907...)
    const extraFields = rawMarcList
      .filter(t => t && t.tagID && !CORE_FIXED_MARC_TAGS.has(String(t.tagID).padStart(3, '0')) && !['Leader', 'LEADER'].includes(String(t.tagID)))
      .map((t, idx) => ({
        id: `uctal_ext_${t.tagID}_${idx}_${Date.now()}`,
        tagID: String(t.tagID).padStart(3, '0'),
        tagLabel: `UC-TAL Tag ${String(t.tagID).padStart(3, '0')}`,
        indc1: String(t.indc1 || ''),
        indc2: String(t.indc2 || ''),
        data: String(t.data || '').trim()
      }))
      .filter(f => f.data !== '');

    // Auto Storage Location & Resource Type from DDC
    const autoLoc = ddcVal
      ? (getAutoStorageLocationForDdc(ddcVal) || (ddcVal.startsWith('ด') ? 'สำหรับเด็ก' : ddcVal.startsWith('ย') ? 'การ์ตูน ความรู้ทั่วไป' : ''))
      : '';
    const resolvedLoc = normalizeStorageLocation(autoLoc || 'หมวด 000 เบ็ดเตล็ด');
    const autoRt = ddcVal
      ? (getAutoResourceTypeForDdc(ddcVal) || getAutoResourceTypeForStorageLocation(resolvedLoc, ddcVal))
      : '';
    const resolvedRt = normalizeResourceType(autoRt || 'หนังสือทั่วไป (000-900)');

    // Prevent debounced local ISBN lookup from overwriting imported UC-TAL tags
    const normIsbn = normalizeIdentifierCode(rawIsbn);
    const normIssn = normalizeIdentifierCode(rawIssn);
    if (normIsbn.length >= 10) {
      lastLookupKeyRef.current = `isbn:${normIsbn}`;
    } else if (normIssn.length >= 8) {
      lastLookupKeyRef.current = `issn:${normIssn}`;
    } else {
      lastLookupKeyRef.current = '';
    }
    identifierAutoFilledRef.current = false;
    setIdentifierLookup({
      status: 'idle',
      matchedField: null,
      queryKey: '',
      matchedBook: null,
      existingCount: 0,
      existingAccessions: [],
      autoFilled: false,
      pendingOverwrite: false
    });

    setIsCutterManual(Boolean(cutterVal));

    setBibForm(prev => ({
      ...prev,
      isbn: rawIsbn || prev.isbn,
      issn_022: rawIssn || prev.issn_022,
      ddc: ddcVal,
      call_sub: cutterVal,
      call_number: callNoVal,
      author: next100[0] || '',
      authors_100: next100.length > 0 ? next100 : [''],
      author_corporate: next110[0] || '',
      corporate_110: next110.length > 0 ? next110 : [''],
      title: titleFull,
      author_statement: resp245c,
      subtitle: next246[0] || '',
      titles_246: next246.length > 0 ? next246 : [''],
      edition: edition250,
      publication_place: resolvedPubPlace,
      publisher: resolvedPublisher,
      publication_year: resolvedPubYear || prev.publication_year,
      pages: resolvedPages,
      illustration: resolvedIllus,
      dimensions_300c: resolvedDim,
      series: series490,
      note_contents_505: note505,
      description: summary520,
      price: resolvedPrice,
      subject: rawSubjects[0] || '',
      subject_2: rawSubjects[1] || '',
      subject_3: rawSubjects[2] || '',
      subject_650_4: rawSubjects[3] || '',
      subject_650_5: rawSubjects[4] || '',
      extraSubjects: rawSubjects.slice(5),
      added_entry_700: next700.join(' ; '),
      contributors_700: next700.length > 0 ? next700 : [''],
      co_authors: next700.join(' ; '),
      acquisition_source: institutionName
        ? `สหบรรณานุกรม UC-TAL (${institutionSymbol || institutionName})`
        : 'สหบรรณานุกรม UC-TAL',
      extra_marc_fields: extraFields,
      resource_type: resolvedRt,
      storage_location: resolvedLoc,
      category: resolvedLoc,
      language: resolvedLang,
      cover_image: cover856
    }));

    setAddBibTab('fields');
    setViewingUctalMarcDetail(null);
    showNotice(
      `นำเข้าข้อมูลบรรณานุกรมและแท็ก MARC 21 จาก UC-TAL "${titleFull || item.title}" ลงในฟอร์มอัตโนมัติเรียบร้อยแล้ว${
        institutionSymbol ? ` (สถาบัน: ${institutionSymbol})` : ''
      }`
    );
  };

  const findLocalBookByIdentifier = (rawIsbn: string, rawIssn: string) => {
    const normIsbn = normalizeIdentifierCode(rawIsbn);
    const normIssn = normalizeIdentifierCode(rawIssn);
    const matchVal = (candidate: any, rawQ: string, normQ: string) => {
      const s = String(candidate || '').trim();
      if (!s || s === '-') return false;
      if (rawQ && s.toLowerCase() === rawQ.toLowerCase()) return true;
      const cn = normalizeIdentifierCode(s);
      return Boolean(cn && normQ && cn === normQ);
    };

    const mappedMarcs = marcAuthorityRows.map((m: any) => ({
      ...m,
      title: m.title_245a || '',
      subtitle: m.title_245b || '',
      author: m.author_personal || '',
      author_corporate: m.author_corporate || '',
      author_statement: m.responsibility_245c || '',
      ddc: m.ddc_082a || '',
      call_sub: m.cutter_082b || '',
      edition: m.edition_250 && m.edition_250 !== '-' ? m.edition_250 : '',
      publication_place: m.pub_place || '',
      publication_year: m.pub_year || '',
      pages: m.pages_300a && m.pages_300a !== '-' ? m.pages_300a : '',
      illustration: m.illustration_300b && m.illustration_300b !== '-' ? m.illustration_300b : '',
      dimensions_300c: m.dimensions_300c && m.dimensions_300c !== '-' ? m.dimensions_300c : '',
      series: m.series_490 && m.series_490 !== '-' ? m.series_490 : '',
      note_contents_505: m.note_contents_505 && m.note_contents_505 !== '-' ? m.note_contents_505 : '',
      description: m.summary_520 && m.summary_520 !== '-' ? m.summary_520 : '',
      price: m.price_541 && m.price_541 !== '-' ? m.price_541 : '',
      subject: m.subject_650a || '',
      subject_2: m.subject_650_2 || '',
      subject_3: m.subject_650_3 || '',
      subject_650_4: m.subject_650_4 || '',
      subject_650_5: m.subject_650_5 || '',
      added_entry_700: m.added_entry_700 && m.added_entry_700 !== '-' ? m.added_entry_700 : '',
      co_authors: m.added_entry_700 && m.added_entry_700 !== '-' ? m.added_entry_700 : '',
      acquisition_source: m.acquisition_source || ''
    }));

    const pool: any[] = [
      ...mappedMarcs,
      ...books
    ];

    const matchedList = pool.filter(item => {
      if ((rawIsbn || normIsbn) && matchVal(item.isbn, rawIsbn, normIsbn)) return true;
      if ((rawIssn || normIssn) && matchVal(item.issn_022, rawIssn, normIssn)) return true;
      return false;
    });

    if (matchedList.length === 0) return null;
    const score = (b: any) => {
      let sc = 0;
      if (b.title && b.title !== '-') sc += 4;
      if (b.author && b.author !== '-' && b.author !== 'ไม่ระบุผู้แต่ง') sc += 3;
      if (b.ddc && b.ddc !== '-' && b.ddc !== '000') sc += 2;
      if (b.publisher && b.publisher !== '-') sc += 2;
      if (b.cover_image && b.cover_image !== '-') sc += 2;
      if (Array.isArray(b.marc_tags) && b.marc_tags.length > 0) sc += 3;
      return sc;
    };
    const sorted = [...matchedList].sort((a, b) => score(b) - score(a));
    const accessions = Array.from(
      new Set(sorted.map(b => formatAccessionNo(b.accession_no || b.barcode)).filter(Boolean))
    );
    return {
      book: sorted[0],
      existingCount: accessions.length || sorted.length,
      existingAccessions: accessions
    };
  };

  const performIdentifierLookup = async (
    rawIsbn: string,
    rawIssn: string,
    options?: { forceApply?: boolean; explicitField?: 'isbn' | 'issn' }
  ) => {
    const cleanIsbn = rawIsbn.trim();
    const cleanIssn = rawIssn.trim();
    const normIsbn = normalizeIdentifierCode(cleanIsbn);
    const normIssn = normalizeIdentifierCode(cleanIssn);
    const preferField: 'isbn' | 'issn' =
      options?.explicitField || (normIsbn.length >= 10 || cleanIsbn.length >= 10 ? 'isbn' : 'issn');
    const queryIsbn = preferField === 'isbn' ? cleanIsbn : '';
    const queryIssn = preferField === 'issn' ? cleanIssn : '';
    const queryKey = `${preferField}:${preferField === 'isbn' ? normIsbn || cleanIsbn : normIssn || cleanIssn}`;

    if (!queryIsbn && !queryIssn) return;

    lastLookupKeyRef.current = queryKey;
    const canAutoOverwrite =
      Boolean(options?.forceApply) ||
      bibForm.title.trim() === '' ||
      identifierAutoFilledRef.current;

    // 1. Instant local match first
    const localHit = findLocalBookByIdentifier(queryIsbn, queryIssn);
    if (localHit && localHit.book) {
      if (canAutoOverwrite) {
        applyMatchedBookToBibForm(localHit.book, preferField);
        setIdentifierLookup({
          status: 'found',
          matchedField: preferField,
          queryKey,
          matchedBook: localHit.book,
          existingCount: localHit.existingCount,
          existingAccessions: localHit.existingAccessions,
          autoFilled: true,
          pendingOverwrite: false
        });
      } else {
        setIdentifierLookup({
          status: 'found',
          matchedField: preferField,
          queryKey,
          matchedBook: localHit.book,
          existingCount: localHit.existingCount,
          existingAccessions: localHit.existingAccessions,
          autoFilled: false,
          pendingOverwrite: true
        });
      }
    } else {
      setIdentifierLookup(prev => ({
        ...prev,
        status: 'loading',
        matchedField: preferField,
        queryKey
      }));
    }

    // 2. Authoritative server + Supabase lookup for full MARC 21 metadata
    try {
      const params = new URLSearchParams();
      if (queryIsbn) params.set('isbn', queryIsbn);
      if (queryIssn) params.set('issn', queryIssn);
      const resp = await fetch(`/api/books/lookup-identifier?${params.toString()}`);
      if (!resp.ok) {
        if (!localHit) {
          setIdentifierLookup(prev => (prev.queryKey === queryKey ? { ...prev, status: 'not_found' } : prev));
        }
        return;
      }
      const data = await resp.json();
      if (lastLookupKeyRef.current !== queryKey) return;

      if (data.success && data.found && data.book) {
        const shouldApplyNow =
          Boolean(options?.forceApply) ||
          canAutoOverwrite;
        if (shouldApplyNow) {
          applyMatchedBookToBibForm(data.book, preferField);
          setIdentifierLookup({
            status: 'found',
            matchedField: preferField,
            queryKey,
            matchedBook: data.book,
            existingCount: Number(data.existingCount || 1),
            existingAccessions: Array.isArray(data.existingAccessions) ? data.existingAccessions : [],
            autoFilled: true,
            pendingOverwrite: false
          });
          if (options?.forceApply) {
            showNotice(`ดึงข้อมูลบรรณานุกรม "${data.book.title || ''}" จากฐานข้อมูลเรียบร้อยแล้ว`);
          }
        } else {
          setIdentifierLookup({
            status: 'found',
            matchedField: preferField,
            queryKey,
            matchedBook: data.book,
            existingCount: Number(data.existingCount || 1),
            existingAccessions: Array.isArray(data.existingAccessions) ? data.existingAccessions : [],
            autoFilled: false,
            pendingOverwrite: true
          });
        }
      } else if (!localHit) {
        setIdentifierLookup({
          status: 'not_found',
          matchedField: preferField,
          queryKey,
          matchedBook: null,
          existingCount: 0,
          existingAccessions: [],
          autoFilled: false,
          pendingOverwrite: false
        });
      }
    } catch {
      if (!localHit && lastLookupKeyRef.current === queryKey) {
        setIdentifierLookup(prev => ({ ...prev, status: 'not_found' }));
      }
    }
  };

  // Auto-lookup existing bibliography when typing/scanning valid 020 ISBN (>=10 chars) or 022 ISSN (>=8 chars)
  useEffect(() => {
    if (activeSubItemId !== 'adm_add_bib') return;
    const normIsbn = normalizeIdentifierCode(bibForm.isbn);
    const normIssn = normalizeIdentifierCode(bibForm.issn_022);

    const hasValidIsbn = normIsbn.length >= 10;
    const hasValidIssn = normIssn.length >= 8;

    if (!hasValidIsbn && !hasValidIssn) {
      if (identifierLookup.status !== 'idle') {
        lastLookupKeyRef.current = '';
        setIdentifierLookup({
          status: 'idle',
          matchedField: null,
          queryKey: '',
          matchedBook: null,
          existingCount: 0,
          existingAccessions: [],
          autoFilled: false,
          pendingOverwrite: false
        });
      }
      return;
    }

    const nextField: 'isbn' | 'issn' = hasValidIsbn ? 'isbn' : 'issn';
    const nextKey = `${nextField}:${nextField === 'isbn' ? normIsbn : normIssn}`;
    if (lastLookupKeyRef.current === nextKey) return;

    const timer = setTimeout(() => {
      void performIdentifierLookup(bibForm.isbn, bibForm.issn_022, { explicitField: nextField });
    }, 320);
    return () => clearTimeout(timer);
  }, [activeSubItemId, bibForm.isbn, bibForm.issn_022]);

  // Combined pseudo Marc21Record[] pool from books prop + marc21_records in Supabase
  const combinedAuthorityMarcRecords = useMemo<Marc21Record[]>(() => {
    const byKey = new Map<string, any>();
    for (const m of marcAuthorityRows) {
      const key = String(m.id || m.db_id || m.accession_no || Math.random());
      byKey.set(key, { ...m });
    }
    for (const b of books) {
      const acc = formatAccessionNo(b.accession_no || b.barcode);
      const existing = byKey.get(String(b.marc_id || '')) || byKey.get(String(b.id || '')) ||
        (acc ? Array.from(byKey.values()).find(r => formatAccessionNo(r.accession_no) === acc) : undefined);
      const mapped = {
        id: b.marc_id || b.id,
        db_id: b.id,
        accession_no: acc || b.accession_no || b.barcode || '',
        isbn: b.isbn || '',
        issn_022: b.issn_022 || '',
        author_personal: b.author || '',
        author_corporate: b.author_corporate || '',
        title_245a: b.title || '',
        title_245b: b.subtitle || '',
        responsibility_245c: b.author_statement || '',
        ddc_082a: b.ddc || '',
        cutter_082b: b.call_sub || (b.call_number && String(b.call_number).includes(' ') ? String(b.call_number).split(' ').slice(1).join(' ') : ''),
        pub_place: b.publication_place || '',
        publisher: b.publisher || '',
        pub_year: b.publication_year || '',
        series_490: b.series || '',
        subject_650a: b.subject || '',
        subject_650_2: b.subject_2 || '',
        subject_650_3: b.subject_3 || '',
        subject_650_4: b.subject_650_4 || '',
        subject_650_5: b.subject_650_5 || '',
        added_entry_700: b.added_entry_700 || b.co_authors || '',
        storage_location: b.storage_location || b.category || ''
      };
      if (existing) {
        Object.keys(mapped).forEach(k => {
          if (!existing[k] && (mapped as any)[k]) existing[k] = (mapped as any)[k];
        });
      } else {
        byKey.set(String(b.id), mapped);
      }
    }
    return Array.from(byKey.values()) as Marc21Record[];
  }, [books, marcAuthorityRows]);

  // Extract clean 4-digit publication year from 260 $c
  const extractYearDigits = (rawYear?: string): string => {
    const m = String(rawYear || '').match(/\b(1\d{3}|2\d{3})\b/);
    return m ? m[1] : '';
  };

  // Find existing author base cutter checking BOTH 100 Personal and 110 Corporate in DB + Standards
  const findSystemAuthorCutterInfo = (author100: string, corp110: string) => {
    const clean100 = String(author100 || '').trim();
    const clean110 = String(corp110 || '').trim();
    const primary = (clean100 && clean100 !== '-') ? clean100 : ((clean110 && clean110 !== '-') ? clean110 : '');
    if (!primary) return { primary: '', baseCutter: null as string | null, matchedCount: 0 };

    const directBase = findExistingAuthorBaseCutter(primary, combinedAuthorityMarcRecords);
    if (directBase) {
      const lower = primary.toLowerCase();
      const matchedCount = combinedAuthorityMarcRecords.filter(r =>
        String(r.author_personal || '').trim().toLowerCase() === lower ||
        String(r.author_corporate || '').trim().toLowerCase() === lower
      ).length;
      return { primary, baseCutter: directBase, matchedCount };
    }

    // Also inspect author_corporate across records
    const lower = primary.toLowerCase();
    let matchedCount = 0;
    let corpBase: string | null = null;
    for (const r of combinedAuthorityMarcRecords) {
      const rCorp = String(r.author_corporate || '').trim().toLowerCase();
      const rPers = String(r.author_personal || '').trim().toLowerCase();
      if (rCorp === lower || rPers === lower) {
        matchedCount++;
        if (!corpBase && r.cutter_082b && r.cutter_082b !== '-') {
          const pure = getPureAuthorCutter(r.cutter_082b, primary);
          if (pure && pure !== '-') corpBase = pure;
        }
      }
    }
    return { primary, baseCutter: corpBase, matchedCount };
  };

  // Compute smart Cutter (082 $b) from 100/110 Author, 245 Title, 260 Year
  const computeSmartCutterFromFields = (opts: {
    author: string;
    author_corporate: string;
    title: string;
    publication_year: string;
    ddc: string;
    forceAppendYear?: boolean;
  }) => {
    const clean100 = String(opts.author || '').trim();
    const clean110 = String(opts.author_corporate || '').trim();
    const primaryAuthor = (clean100 && clean100 !== '-') ? clean100 : ((clean110 && clean110 !== '-') ? clean110 : '');
    const cleanTitle = String(opts.title || '').trim();
    const cleanYear = extractYearDigits(opts.publication_year);
    const cleanDdc = String(opts.ddc || '').trim();

    if (!primaryAuthor && !cleanTitle) {
      return {
        cutter: '',
        baseOnly: '',
        sysBase: null as string | null,
        isFromSystem: false,
        hasCollision: false,
        collisionBooks: [] as any[],
        yearAppended: false
      };
    }

    const { baseCutter: sysBase } = findSystemAuthorCutterInfo(clean100, clean110);
    const existingCuttersSet = new Set(
      combinedAuthorityMarcRecords.map(r => r.cutter_082b).filter((c): c is string => Boolean(c && c !== '-'))
    );

    let baseCutter = '';
    let isFromSystem = false;
    if (sysBase) {
      const workMark = getAuthorTitleWorkMark(cleanTitle || 'หนังสือ');
      baseCutter = `${sysBase}${workMark}`;
      isFromSystem = true;
    } else {
      const res = getExistingOrCalculatedCutter(
        primaryAuthor || cleanTitle,
        cleanTitle || primaryAuthor,
        combinedAuthorityMarcRecords,
        existingCuttersSet
      );
      baseCutter = res.cutter;
      isFromSystem = res.isFromExistingSystem;
    }

    // Check if calculated baseCutter (+ ddc) already exists in DB (possible different year/edition collision)
    const normalizedBase = baseCutter.trim().toLowerCase();
    const collisionBooks = combinedAuthorityMarcRecords.filter(r => {
      const rCutter = String(r.cutter_082b || '').trim().toLowerCase();
      if (!rCutter) return false;
      const cutterMatches = rCutter === normalizedBase || rCutter.startsWith(normalizedBase + ' ');
      if (!cutterMatches) return false;
      if (cleanDdc && String(r.ddc_082a || '').trim() && String(r.ddc_082a || '').trim() !== cleanDdc) {
        return false;
      }
      return true;
    });

    const hasSameYearCollision = collisionBooks.some(r => extractYearDigits(r.pub_year) === cleanYear);
    const hasDifferentYearCollision = collisionBooks.length > 0 && !hasSameYearCollision;
    const shouldAppendYear = Boolean(cleanYear && (opts.forceAppendYear || hasDifferentYearCollision));
    const finalCutter = shouldAppendYear ? `${baseCutter} ${cleanYear}`.trim() : baseCutter;

    return {
      cutter: finalCutter,
      baseOnly: baseCutter,
      sysBase,
      isFromSystem,
      hasCollision: collisionBooks.length > 0,
      collisionBooks,
      yearAppended: shouldAppendYear
    };
  };

  // Auto-calculate Cutter (082 $b) whenever 100/110, 245, 260, or includeYearInCutter updates (when not manually overridden)
  useEffect(() => {
    if (activeSubItemId !== 'adm_add_bib' || isCutterManual) return;
    const res = computeSmartCutterFromFields({
      author: bibForm.author,
      author_corporate: bibForm.author_corporate,
      title: bibForm.title,
      publication_year: bibForm.publication_year,
      ddc: bibForm.ddc,
      forceAppendYear: includeYearInCutter
    });
    const nextCallNumber = bibForm.ddc && res.cutter
      ? `${bibForm.ddc} ${res.cutter}`
      : (bibForm.ddc || res.cutter);
    setBibForm(prev => {
      if (prev.call_sub === res.cutter && prev.call_number === nextCallNumber) return prev;
      return {
        ...prev,
        call_sub: res.cutter,
        call_number: nextCallNumber
      };
    });
  }, [
    activeSubItemId,
    isCutterManual,
    includeYearInCutter,
    bibForm.author,
    bibForm.author_corporate,
    bibForm.title,
    bibForm.publication_year,
    bibForm.ddc,
    combinedAuthorityMarcRecords.length
  ]);

  // Next auto-generated Accession No.
  const suggestNextAccessionNo = (): string => {
    let maxNum = 0;
    const scanVal = (v?: string) => {
      const m = String(v || '').match(/\d+/);
      if (m) {
        const n = parseInt(m[0], 10);
        if (!Number.isNaN(n) && n > maxNum && n < 999999999) maxNum = n;
      }
    };
    books.forEach(b => {
      scanVal(b.accession_no);
      scanVal(b.barcode);
    });
    marcAuthorityRows.forEach(m => scanVal(m.accession_no));
    return formatAccessionNo(String(maxNum + 1)) || '0000000001';
  };

  // Aggregated Authority Control Index across books + marc21_records + authority_control + standard lists
  const authorityCatalog = useMemo(() => {
    type AuthEntry = {
      value: string;
      count: number;
      cutter?: string;
      ddc?: string;
      pubPlace?: string;
      role?: string;
      sampleTitles: string[];
      isStandard?: boolean;
      fromAuthorityDb?: boolean;
      acid?: number;
      acType?: string;
    };

    const addToMap = (
      map: Map<string, AuthEntry>,
      rawVal: string | undefined | null,
      meta: Partial<AuthEntry> = {}
    ) => {
      const val = String(rawVal || '').trim();
      if (!val || val === '-' || val === 'ไม่ระบุผู้แต่ง' || val === 'ไม่ระบุสำนักพิมพ์' || val === 'ทั่วไป') return;
      const key = val.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        if (!meta.isStandard && !meta.fromAuthorityDb) existing.count += 1;
        if (!existing.cutter && meta.cutter && meta.cutter !== '-') existing.cutter = meta.cutter;
        if (!existing.ddc && meta.ddc && meta.ddc !== '-') existing.ddc = meta.ddc;
        if (!existing.pubPlace && meta.pubPlace && meta.pubPlace !== '-') existing.pubPlace = meta.pubPlace;
        if (!existing.role && meta.role) existing.role = meta.role;
        if (meta.isStandard) existing.isStandard = true;
        if (meta.fromAuthorityDb) existing.fromAuthorityDb = true;
        if (meta.acid && !existing.acid) existing.acid = meta.acid;
        if (meta.acType && !existing.acType) existing.acType = meta.acType;
        if (meta.sampleTitles) {
          meta.sampleTitles.forEach(t => {
            if (t && !existing.sampleTitles.includes(t) && existing.sampleTitles.length < 4) {
              existing.sampleTitles.push(t);
            }
          });
        }
      } else {
        map.set(key, {
          value: val,
          count: (meta.isStandard || meta.fromAuthorityDb) ? 0 : 1,
          cutter: meta.cutter && meta.cutter !== '-' ? meta.cutter : undefined,
          ddc: meta.ddc && meta.ddc !== '-' ? meta.ddc : undefined,
          pubPlace: meta.pubPlace && meta.pubPlace !== '-' ? meta.pubPlace : undefined,
          role: meta.role,
          sampleTitles: (meta.sampleTitles || []).filter(Boolean).slice(0, 4),
          isStandard: Boolean(meta.isStandard),
          fromAuthorityDb: Boolean(meta.fromAuthorityDb),
          acid: meta.acid,
          acType: meta.acType
        });
      }
    };

    const authors100Map = new Map<string, AuthEntry>();
    const corporate110Map = new Map<string, AuthEntry>();
    const publishers260bMap = new Map<string, AuthEntry>();
    const pubPlaces260aMap = new Map<string, AuthEntry>();
    const series490Map = new Map<string, AuthEntry>();
    const subjects650Map = new Map<string, AuthEntry>();
    const contributors700Map = new Map<string, AuthEntry>();

    // 1. Seed standards
    STANDARD_LIBRARY_AUTHORS.forEach(item => {
      if (item.type === 'corporate') {
        addToMap(corporate110Map, item.authorName, { cutter: item.authorCutter, isStandard: true });
      } else {
        addToMap(authors100Map, item.authorName, { cutter: item.authorCutter, isStandard: true });
      }
    });
    [
      'กรมศิลปากร', 'สำนักงานราชบัณฑิตยสภา', 'สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน',
      'กระทรวงศึกษาธิการ', 'กระทรวงสาธารณสุข', 'สำนักงานกองทุนสนับสนุนการสร้างเสริมสุขภาพ (สสส.)',
      'สำนักพิมพ์จุฬาลงกรณ์มหาวิทยาลัย', 'มหาวิทยาลัยธรรมศาสตร์', 'หอสมุดแห่งชาติ',
      'สมาคมห้องสมุดแห่งประเทศไทย'
    ].forEach(c => addToMap(corporate110Map, c, { isStandard: true }));

    [
      'นานมีบุ๊คส์', 'ซีเอ็ดยูเคชั่น', 'อมรินทร์พริ้นติ้ง แอนด์ พับลิชชิ่ง', 'มติชน', 'แจ่มใส',
      'สถาพรบุ๊คส์', 'แสงดาว', 'สำนักพิมพ์จุฬาลงกรณ์มหาวิทยาลัย', 'สยามอินเตอร์คอมิกส์',
      'เนชั่นบุ๊คส์', 'แปลน ฟอร์ คิดส์', 'สำนักพิมพ์ต้นคิด', 'มูลนิธิปัญญาความรู้'
    ].forEach(p => addToMap(publishers260bMap, p, { pubPlace: 'กรุงเทพฯ', isStandard: true }));

    [
      'กรุงเทพฯ', 'นนทบุรี', 'ปทุมธานี', 'เชียงใหม่', 'ขอนแก่น', 'สงขลา', 'ชลบุรี', 'นครราชสีมา', 'ปัตตานี', 'ยะลา', 'นราธิวาส'
    ].forEach(pl => addToMap(pubPlaces260aMap, pl, { isStandard: true }));

    [
      'การ์ตูนความรู้พัฒนาตนเอง ชุด Girl Power', 'ชุด เอาชีวิตรอด', 'ชุด ผจญภัยไร้พรมแดน',
      'ชุด ล่าขุมทรัพย์สุดขอบฟ้า', 'ชุด ครอบครัวตึ๋งหนืด', 'ชุด พ่อรวยสอนลูก', 'ชุด วิทยาศาสตร์แสนสนุก'
    ].forEach(s => addToMap(series490Map, s, { isStandard: true }));

    STANDARD_SUBJECT_DDC_MAPPINGS.forEach(m => {
      addToMap(subjects650Map, m.subject, { ddc: m.ddc, isStandard: true });
    });
    DEFAULT_SUBJECT_HEADINGS.forEach(s => {
      addToMap(subjects650Map, s, { isStandard: true });
    });

    // 1.5 Seed real Authority Control table rows from Supabase (authority_control)
    authorityDbRows.forEach(row => {
      addToMap(subjects650Map, row.authority, {
        ddc: row.call_nmbr1 && row.call_nmbr1 !== '-' ? row.call_nmbr1 : undefined,
        fromAuthorityDb: true,
        acid: row.acid,
        acType: row.ac_type || 'topic'
      });
    });

    // 2. Aggregate real catalog records
    combinedAuthorityMarcRecords.forEach(r => {
      const title = String(r.title_245a || '').trim();
      const ddc = String(r.ddc_082a || '').trim();
      const rawCutter = String(r.cutter_082b || '').trim();

      if (r.author_personal) {
        const pure = getPureAuthorCutter(rawCutter, r.author_personal);
        addToMap(authors100Map, r.author_personal, {
          cutter: pure && pure !== '-' ? pure : rawCutter,
          sampleTitles: title ? [title] : []
        });
        if (isCorporateAuthor(r.author_personal)) {
          addToMap(corporate110Map, r.author_personal, {
            cutter: pure && pure !== '-' ? pure : rawCutter,
            sampleTitles: title ? [title] : []
          });
        }
      }
      if (r.author_corporate) {
        const pureCorp = getPureAuthorCutter(rawCutter, r.author_corporate);
        addToMap(corporate110Map, r.author_corporate, {
          cutter: pureCorp && pureCorp !== '-' ? pureCorp : rawCutter,
          sampleTitles: title ? [title] : []
        });
      }
      if (r.publisher) {
        addToMap(publishers260bMap, r.publisher, {
          pubPlace: r.pub_place || '',
          sampleTitles: title ? [title] : []
        });
      }
      if (r.pub_place) {
        addToMap(pubPlaces260aMap, r.pub_place, { sampleTitles: title ? [title] : [] });
      }
      if (r.series_490) {
        addToMap(series490Map, r.series_490, { sampleTitles: title ? [title] : [] });
      }
      if (r.series_uniform_830) {
        addToMap(series490Map, r.series_uniform_830, { sampleTitles: title ? [title] : [] });
      }

      const { subjects } = extractAllSubjectsAndDdc(r);
      subjects.forEach(subj => {
        addToMap(subjects650Map, subj, {
          ddc: ddc && ddc !== '-' ? ddc : undefined,
          sampleTitles: title ? [title] : []
        });
      });

      if (r.added_entry_700) {
        String(r.added_entry_700).split(/\s*;\s*/).forEach(partRaw => {
          if (!partRaw.trim()) return;
          const parts = parseAddedEntry700Parts(partRaw);
          const formatted = parts.formatted && parts.formatted !== '-' ? parts.formatted : partRaw.trim();
          addToMap(contributors700Map, formatted, {
            role: parts.role,
            sampleTitles: title ? [title] : []
          });
        });
      }
    });

    const sortEntries = (m: Map<string, AuthEntry>) =>
      Array.from(m.values()).sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (Boolean(b.fromAuthorityDb) !== Boolean(a.fromAuthorityDb)) return b.fromAuthorityDb ? 1 : -1;
        return a.value.localeCompare(b.value, 'th');
      });

    return {
      authors100: sortEntries(authors100Map),
      corporate110: sortEntries(corporate110Map),
      publishers260b: sortEntries(publishers260bMap),
      pubPlaces260a: sortEntries(pubPlaces260aMap),
      series490: sortEntries(series490Map),
      subjects650: sortEntries(subjects650Map),
      contributors700: sortEntries(contributors700Map)
    };
  }, [combinedAuthorityMarcRecords, authorityDbRows]);

  // Interactive Authority Control Modal ("การควบคุมรายการหลักฐาน - ตรวจสอบ")
  type AuthorityControlType =
    | 'cutter'
    | 'author_100'
    | 'author_110'
    | 'publisher_260b'
    | 'series_490'
    | 'subject_650'
    | 'contributor_700';

  const [authorityModal, setAuthorityModal] = useState<{
    isOpen: boolean;
    type: AuthorityControlType;
    targetMode: 'add' | 'edit';
    subjectSlot?: string;
    rowIndex?: number;
    initialQuery: string;
  }>({
    isOpen: false,
    type: 'author_100',
    targetMode: 'add',
    initialQuery: ''
  });
  const [authoritySearchQuery, setAuthoritySearchQuery] = useState('');
  const [openInlineSuggestionField, setOpenInlineSuggestionField] = useState<string | null>(null);

  const openAuthorityControlModal = (
    type: AuthorityControlType,
    targetMode: 'add' | 'edit',
    initialQuery = '',
    subjectSlot?: string,
    rowIndex?: number
  ) => {
    loadAuthorityRecordsFromDb();
    loadAuthorityDbRows();
    setAuthoritySourceFilter('all');
    setAuthoritySearchQuery(initialQuery && initialQuery !== '-' ? initialQuery : '');
    setAuthorityModal({
      isOpen: true,
      type,
      targetMode,
      subjectSlot,
      rowIndex,
      initialQuery: initialQuery || ''
    });
  };

  // Apply selected Author 100 (supports repeatable row index)
  const applyAuthor100ToAddForm = (authorName: string, rowIdx = 0) => {
    const clean = authorName.trim();
    const nextAuthors = [...(bibForm.authors_100 && bibForm.authors_100.length > 0 ? bibForm.authors_100 : [bibForm.author || ''])];
    nextAuthors[rowIdx] = clean;
    const primaryAuthor = nextAuthors.find(a => a.trim()) || clean;
    const res = computeSmartCutterFromFields({
      author: primaryAuthor,
      author_corporate: bibForm.author_corporate,
      title: bibForm.title,
      publication_year: bibForm.publication_year,
      ddc: bibForm.ddc,
      forceAppendYear: includeYearInCutter
    });
    setIsCutterManual(false);
    setBibForm(prev => ({
      ...prev,
      author: primaryAuthor,
      authors_100: nextAuthors,
      author_statement: (!prev.author_statement || prev.author_statement === prev.author) ? primaryAuthor : prev.author_statement,
      call_sub: res.cutter || prev.call_sub,
      call_number: prev.ddc && (res.cutter || prev.call_sub) ? `${prev.ddc} ${res.cutter || prev.call_sub}` : (res.cutter || prev.call_sub || prev.ddc)
    }));
  };

  // Apply selected Corporate Author 110 (supports repeatable row index)
  const applyAuthor110ToAddForm = (corpName: string, rowIdx = 0) => {
    const clean = corpName.trim();
    const nextCorps = [...(bibForm.corporate_110 && bibForm.corporate_110.length > 0 ? bibForm.corporate_110 : [bibForm.author_corporate || ''])];
    nextCorps[rowIdx] = clean;
    const primaryCorp = nextCorps.find(c => c.trim()) || clean;
    const res = computeSmartCutterFromFields({
      author: bibForm.author,
      author_corporate: primaryCorp,
      title: bibForm.title,
      publication_year: bibForm.publication_year,
      ddc: bibForm.ddc,
      forceAppendYear: includeYearInCutter
    });
    setIsCutterManual(false);
    setBibForm(prev => ({
      ...prev,
      author_corporate: primaryCorp,
      corporate_110: nextCorps,
      author_statement: (!prev.author_statement && (!prev.author || prev.author === '-')) ? primaryCorp : prev.author_statement,
      call_sub: (!prev.author || prev.author === '-') ? (res.cutter || prev.call_sub) : prev.call_sub,
      call_number: prev.ddc && ((!prev.author || prev.author === '-') ? (res.cutter || prev.call_sub) : prev.call_sub)
        ? `${prev.ddc} ${(!prev.author || prev.author === '-') ? (res.cutter || prev.call_sub) : prev.call_sub}`
        : prev.call_number
    }));
  };

  // Build live MARC 21 Record & Tags from bibForm
  const bibFormMarcRecordPreview = useMemo<Marc21Record>(() => {
    const accNo = formatAccessionNo(bibForm.accession_no || bibForm.barcode) || '0000000001';
    const ddc = bibForm.ddc.trim() || '000';
    const clean100s = (bibForm.authors_100 || [bibForm.author]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
    const clean110s = (bibForm.corporate_110 || [bibForm.author_corporate]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
    const clean246s = (bibForm.titles_246 || [bibForm.subtitle]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
    const clean700s = (bibForm.contributors_700 || [bibForm.added_entry_700]).map(s => String(s || '').trim()).filter(s => s && s !== '-');

    const primary100 = clean100s[0] || bibForm.author.trim();
    const primary110 = clean110s[0] || bibForm.author_corporate.trim();
    const cutter = bibForm.call_sub.trim() || computeSmartCutterFromFields({
      author: primary100,
      author_corporate: primary110,
      title: bibForm.title,
      publication_year: bibForm.publication_year,
      ddc: bibForm.ddc,
      forceAppendYear: includeYearInCutter
    }).cutter || '-';

    const allSubjects = [
      bibForm.subject,
      bibForm.subject_2,
      bibForm.subject_3,
      bibForm.subject_650_4,
      bibForm.subject_650_5,
      ...(Array.isArray(bibForm.extraSubjects) ? bibForm.extraSubjects : [])
    ]
      .map(s => String(s || '').trim())
      .filter(s => s && s !== '-');

    const baseRec: Marc21Record = {
      id: `preview_${accNo}`,
      date: new Date().toLocaleDateString('th-TH'),
      col1: '1',
      accession_no: accNo,
      isbn: bibForm.isbn.trim() || '-',
      issn_022: bibForm.issn_022.trim() || '-',
      author_personal: primary100 || '-',
      author_corporate: primary110 || '-',
      authors_100: clean100s,
      corporate_110: clean110s,
      title_245a: bibForm.title.trim() || '-',
      title_245b: clean246s[0] || bibForm.subtitle.trim() || '-',
      titles_246: clean246s,
      responsibility_245c: bibForm.author_statement.trim() || primary100 || primary110 || '-',
      ddc_082a: ddc,
      cutter_082b: cutter,
      edition_250: bibForm.edition.trim() || '-',
      pub_place: bibForm.publication_place.trim() || 'กรุงเทพฯ',
      publisher: bibForm.publisher.trim() || '-',
      pub_year: bibForm.publication_year.trim() || '-',
      pages_300a: bibForm.pages.trim() || '-',
      illustration_300b: bibForm.illustration.trim() || '-',
      dimensions_300c: bibForm.dimensions_300c.trim() || '-',
      series_490: bibForm.series.trim() || '-',
      note_contents_505: bibForm.note_contents_505.trim() || '-',
      summary_520: bibForm.description.trim() || '-',
      price_541: bibForm.price.trim() || '-',
      subject_650a: allSubjects[0] || '-',
      subject_650_2: allSubjects[1] || '-',
      subject_650_3: allSubjects[2] || '-',
      subject_650_4: allSubjects[3] || '-',
      subject_650_5: allSubjects[4] || '-',
      all650Subjects: allSubjects,
      added_entry_700: clean700s.join(' ; ') || '-',
      contributors_700: clean700s,
      system_details_538: addEbookForm.tag_538.trim() || '-',
      electronic_856: bibForm.cover_image.trim() || '-',
      ebook_label_856:
        addEbookForm.drive_file_id || addEbookForm.tag_856_url.trim()
          ? addEbookForm.tag_856_label.trim() || 'ยืมอ่าน E-book ผ่านระบบห้องสมุด'
          : '-',
      ebook_file_name: addEbookForm.file_name.trim() || '-',
      cover_image: bibForm.cover_image.trim() || '',
      copies: bibForm.copies || '1',
      acquisition_source: bibForm.acquisition_source.trim() || 'สั่งซื้อ',
      extra_marc_fields: (bibForm.extra_marc_fields || [])
        .filter(f => f.tagID.trim() && f.data.trim())
        .map(f => ({
          tagID: f.tagID.trim().padStart(3, '0'),
          indc1: f.indc1 || '',
          indc2: f.indc2 || '',
          data: f.data.trim()
        })),
      col2: bibForm.library_branch,
      library_branch: bibForm.library_branch,
      source_type: bibForm.resource_type,
      col3: bibForm.resource_type,
      resource_type: bibForm.resource_type,
      storage_location: bibForm.storage_location || bibForm.category,
      status: bibForm.status || getDefaultBiblioStatus(localBiblioStatuses),
      marc_tags: []
    };
    baseRec.marc_tags = generateMarcTagsFromRecord(baseRec);
    return baseRec;
  }, [bibForm, localBiblioStatuses, includeYearInCutter, addEbookForm]);

  const handleSaveNewBib = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bibForm.title.trim()) {
      showNotice('กรุณากรอกชื่อเรื่อง (245 $a)');
      return;
    }
    setIsSavingNewBib(true);
    try {
      const clean100s = (bibForm.authors_100 || [bibForm.author]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
      const clean110s = (bibForm.corporate_110 || [bibForm.author_corporate]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
      const clean246s = (bibForm.titles_246 || [bibForm.subtitle]).map(s => String(s || '').trim()).filter(s => s && s !== '-');
      const clean700s = (bibForm.contributors_700 || [bibForm.added_entry_700]).map(s => String(s || '').trim()).filter(s => s && s !== '-');

      const primary100 = clean100s[0] || bibForm.author.trim();
      const primary110 = clean110s[0] || bibForm.author_corporate.trim();
      const joined700 = clean700s.join(' ; ') || bibForm.added_entry_700.trim();

      const smart = computeSmartCutterFromFields({
        author: primary100,
        author_corporate: primary110,
        title: bibForm.title,
        publication_year: bibForm.publication_year,
        ddc: bibForm.ddc,
        forceAppendYear: includeYearInCutter
      });
      const cutter = bibForm.call_sub.trim() || smart.cutter;
      const ddcVal = bibForm.ddc.trim();
      const callNo = bibForm.call_number.trim() || (ddcVal && cutter ? `${ddcVal} ${cutter}` : ddcVal || cutter);
      const resolvedLoc = normalizeStorageLocation(bibForm.storage_location || bibForm.category);
      const resolvedRt = normalizeResourceType(bibForm.resource_type || getAutoResourceTypeForStorageLocation(resolvedLoc, ddcVal));
      const rawAcc = bibForm.accession_no.trim() || suggestNextAccessionNo();
      const formattedAcc = formatAccessionNo(rawAcc) || rawAcc;
      const resolvedAuthor = primary100 || primary110 || 'ไม่ระบุผู้แต่ง';
      const bookId = `book_reg_${formattedAcc.replace(/[^a-zA-Z0-9]/g, '') || Date.now()}`;

      await onAddBookRecord({
        ...bibForm,
        id: bookId,
        author: resolvedAuthor,
        authors_100: clean100s,
        author_corporate: primary110,
        corporate_110: clean110s,
        subtitle: clean246s[0] || bibForm.subtitle.trim(),
        titles_246: clean246s,
        co_authors: joined700 || bibForm.co_authors.trim(),
        added_entry_700: joined700,
        contributors_700: clean700s,
        acquisition_source: bibForm.acquisition_source.trim() || 'สั่งซื้อ',
        show_in_opac: bibForm.show_in_opac !== false,
        is_recommended: Boolean(bibForm.is_recommended),
        extra_marc_fields: bibFormMarcRecordPreview.extra_marc_fields || [],
        accession_no: formattedAcc,
        barcode: formattedAcc,
        call_sub: cutter,
        call_number: callNo,
        ddc: ddcVal,
        storage_location: resolvedLoc,
        category: resolvedLoc,
        resource_type: resolvedRt,
        library_branch: bibForm.library_branch,
        illustration_300b: bibForm.illustration,
        dimensions_300c: bibForm.dimensions_300c,
        note_contents_505: bibForm.note_contents_505.trim(),
        '505 Contents': bibForm.note_contents_505.trim(),
        issn_022: bibForm.issn_022.trim(),
        marc_tags: bibFormMarcRecordPreview.marc_tags,
        system_details_538: addEbookForm.tag_538.trim(),
        electronic_856: bibForm.cover_image.trim(),
        status: bibForm.status || getDefaultBiblioStatus(localBiblioStatuses),
        date_added: new Date().toLocaleDateString('th-TH')
      });

      if (addEbookForm.drive_file_id.trim() || addEbookForm.tag_856_url.trim()) {
        await persistEbookMetadataForBook(bookId, addEbookForm, false);
      }

      if (bibForm.is_recommended) {
        const nextRec = Array.from(new Set([bookId, ...recommendedIds]));
        setRecommendedIds(nextRec);
        try {
          localStorage.setItem('iab_recommended_book_ids', JSON.stringify(nextRec));
          await fetch('/api/recommended-books', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: nextRec })
          });
        } catch {}
      }

      showNotice(`เพิ่มรายการบรรณานุกรม MARC 21 "${bibForm.title}" (เลขทะเบียน ${formattedAcc}) เรียบร้อยแล้ว`);
      setBibForm(createInitialBibForm());
      setAddEbookForm(createEmptyEbookFormState());
      setIsCutterManual(false);
      identifierAutoFilledRef.current = false;
      lastLookupKeyRef.current = '';
      setIdentifierLookup({
        status: 'idle',
        matchedField: null,
        queryKey: '',
        matchedBook: null,
        existingCount: 0,
        existingAccessions: [],
        autoFilled: false,
        pendingOverwrite: false
      });
      setAddBibTab('fields');
      loadAuthorityRecordsFromDb(true);
      loadAuthorityDbRows(true);
    } finally {
      setIsSavingNewBib(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 4. State for "ลบหลายบรรณานุกรม" (adm_bulk_delete)
  // ---------------------------------------------------------------------------
  const [bulkSearchQuery, setBulkSearchQuery] = useState('');
  const [bulkCategoryFilter, setBulkCategoryFilter] = useState('ALL');
  const [selectedBulkIds, setSelectedBulkIds] = useState<Set<string>>(new Set());
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  const filteredBulkBooks = useMemo(() => {
    return books.filter(b => {
      if (bulkCategoryFilter !== 'ALL') {
        const normCat = normalizeStorageLocation(b.category || '');
        if (normCat !== bulkCategoryFilter && b.category !== bulkCategoryFilter) return false;
      }
      if (bulkSearchQuery.trim()) {
        const q = bulkSearchQuery.trim().toLowerCase();
        return (
          String(b.title || '').toLowerCase().includes(q) ||
          String(b.author || '').toLowerCase().includes(q) ||
          String(b.barcode || '').toLowerCase().includes(q) ||
          String(b.accession_no || '').toLowerCase().includes(q) ||
          String(b.isbn || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [books, bulkSearchQuery, bulkCategoryFilter]);

  const toggleBulkSelect = (id: string) => {
    setSelectedBulkIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBulkSelectAll = () => {
    const visibleIds = filteredBulkBooks.slice(0, 100).map(b => b.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedBulkIds.has(id));
    if (allSelected) {
      setSelectedBulkIds(new Set());
    } else {
      setSelectedBulkIds(new Set(visibleIds));
    }
  };

  const confirmBulkDeleteAction = () => {
    const ids = Array.from(selectedBulkIds);
    if (ids.length === 0) return;
    onBulkDeleteBooks(ids);
    setSelectedBulkIds(new Set());
    setShowBulkDeleteConfirm(false);
    showNotice(`ลบรายการบรรณานุกรมที่เลือกจำนวน ${ids.length} รายการเรียบร้อยแล้ว`);
  };

  // ---------------------------------------------------------------------------
  // 5. State for "หนังสือแนะนำ" (adm_recommended)
  // ---------------------------------------------------------------------------
  const [recommendedIds, setRecommendedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('iab_recommended_book_ids');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [recSearchQuery, setRecSearchQuery] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/recommended-books');
        if (res.ok) {
          const data = await res.json();
          if (mounted && data.success && Array.isArray(data.ids) && data.ids.length > 0) {
            setRecommendedIds(data.ids);
            try {
              localStorage.setItem('iab_recommended_book_ids', JSON.stringify(data.ids));
            } catch {}
            return;
          }
        }
      } catch {}
      if (mounted && recommendedIds.length === 0 && books.length > 0) {
        const initialIds = books.filter(b => b.is_recommended).map(b => b.id);
        const fallbackIds = initialIds.length > 0 ? initialIds : books.slice(0, 6).map(b => b.id);
        setRecommendedIds(fallbackIds);
        try {
          localStorage.setItem('iab_recommended_book_ids', JSON.stringify(fallbackIds));
        } catch {}
      }
    })();

    const onUpdated = (ev: any) => {
      if (Array.isArray(ev?.detail)) {
        setRecommendedIds(ev.detail);
      } else {
        try {
          const saved = localStorage.getItem('iab_recommended_book_ids');
          if (saved) setRecommendedIds(JSON.parse(saved));
        } catch {}
      }
    };
    window.addEventListener('iab_recommended_updated', onUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('iab_recommended_updated', onUpdated);
    };
  }, [books.length]);

  const syncRecommendedIdsToServer = async (nextIds: string[]) => {
    try {
      localStorage.setItem('iab_recommended_book_ids', JSON.stringify(nextIds));
    } catch {}
    try {
      await fetch('/api/recommended-books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: nextIds })
      });
    } catch {}
  };

  const toggleRecommendedBook = (bookId: string) => {
    setRecommendedIds(prev => {
      const exists = prev.includes(bookId);
      const updated = exists ? prev.filter(id => id !== bookId) : [bookId, ...prev];
      void syncRecommendedIdsToServer(updated);
      return updated;
    });
  };

  // ---------------------------------------------------------------------------
  // 5b. State & Helpers for "การนำเข้าข้อมูลบรรณานุกรม (Excel / CSV)" (adm_import_bib)
  // ---------------------------------------------------------------------------
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const [importDefaultStorage, setImportDefaultStorage] = useState<string>(() => storageLocationsList[0] || '000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์');
  const [importDefaultResourceType, setImportDefaultResourceType] = useState<string>(() => resourceTypesList[0] || 'หนังสือทั่วไป (000-900)');
  const [importDefaultShowInOpac, setImportDefaultShowInOpac] = useState<'true' | 'false'>('true');
  const [importDefaultBranch, setImportDefaultBranch] = useState<string>(() => branchesOptions[0] || 'ห้องสมุดอิกเราะอุ');
  const [overrideDefaultsForAll, setOverrideDefaultsForAll] = useState<boolean>(false);
  const [showImportVerifyModal, setShowImportVerifyModal] = useState<boolean>(false);
  const [showPasteImportBox, setShowPasteImportBox] = useState<boolean>(false);
  const [importResultSummary, setImportResultSummary] = useState<{
    imported: number;
    newBibCount: number;
    addedCopyCount: number;
    failed: number;
    items: any[];
    failedItems: Array<{ row: number; accession_no: string; title: string; reason: string }>;
    error?: string;
  } | null>(null);

  // Exact 31 columns matching Marc21Generator from ACC (เลขทะเบียน) to EXTRA2 (คอลัมน์3 ประเภททรัพยากร)
  const IMPORT_MARC21_COLUMNS = useMemo(() => MARC21_COLUMNS.slice(2, 33), []);

  const getImportRowCellValue = (row: any, key: string): string => {
    if (!row) return '';
    const direct = row[key];
    if (direct !== undefined && direct !== null && String(direct).trim() !== '' && String(direct).trim() !== '-') {
      return String(direct).trim();
    }
    switch (key) {
      case 'accession_no':
        return String(row.accession_no || row.barcode || '').trim();
      case 'author_personal':
        return String(row.author_personal || row.author || '').trim();
      case 'title_245a':
        return String(row.title_245a || row.title || '').trim();
      case 'title_245b':
        return String(row.title_245b || row.subtitle || '').trim();
      case 'responsibility_245c':
        return String(row.responsibility_245c || row.author_statement || row.author_personal || row.author || '').trim();
      case 'ddc_082a':
        return String(row.ddc_082a || row.ddc || '').trim();
      case 'cutter_082b':
        return String(row.cutter_082b || row.call_sub || '').trim();
      case 'pub_place':
        return String(row.pub_place || row.publication_place || '').trim();
      case 'pub_year':
        return String(row.pub_year || row.publication_year || '').trim();
      case 'pages_300a':
        return String(row.pages_300a || row.pages || '').trim();
      case 'illustration_300b':
        return String(row.illustration_300b || row.illustration || '').trim();
      case 'subject_650a':
        return String(row.subject_650a || row.subject || '').trim();
      case 'subject_650_2':
        return String(row.subject_650_2 || row.subject_2 || '').trim();
      case 'subject_650_3':
        return String(row.subject_650_3 || row.subject_3 || '').trim();
      case 'summary_520':
        return String(row.summary_520 || row.description || '').trim();
      case 'edition_250':
        return String(row.edition_250 || row.edition || '').trim();
      case 'price_541':
        return String(row.price_541 || row.price || '').trim();
      case 'series_490':
        return String(row.series_490 || row.series || '').trim();
      case 'added_entry_700':
        return String(row.added_entry_700 || row.co_authors || '').trim();
      case 'col2':
        return String(row.col2 || row.library_branch || '').trim();
      case 'storage_location':
        return String(row.storage_location || row.category || '').trim();
      case 'col3':
        return String(row.col3 || row.resource_type || '').trim();
      default:
        return '';
    }
  };

  const resolvedImportPreviewItems = useMemo(() => {
    const cleanField = (v: any) => {
      const s = String(v ?? '').trim();
      return s === '-' || s === 'null' || s === 'undefined' ? '' : s;
    };
    const normTitleKey = (t: any) =>
      String(t || '')
        .toLowerCase()
        .replace(/[\s\/:;=.,\-]+/g, ' ')
        .trim();

    const existingAccByBranch = new Set<string>();
    const existingBibKeySet = new Set<string>();

    (books || []).forEach((eb: any) => {
      const br = String(eb.library_branch || eb.col2 || 'DEFAULT').trim().toLowerCase();
      const acc = formatAccessionNo(eb.accession_no || eb.barcode || '');
      if (acc) existingAccByBranch.add(`${br}__${acc}`);
      const bibKey = getBookCopyGroupKey(eb);
      if (bibKey) existingBibKeySet.add(bibKey);
    });

    const batchAccByBranch = new Set<string>();
    const batchBibKeySet = new Set<string>();

    return (excelPreviewData || []).map((row: any, idx: number) => {
      const rawLoc = cleanField(row.storage_location || row.category);
      const rawResType = cleanField(row.col3 || row.resource_type);
      const rawBranch = cleanField(row.col2 || row.library_branch);

      const resolvedLoc = normalizeStorageLocation(
        overrideDefaultsForAll ? importDefaultStorage : (rawLoc || importDefaultStorage)
      );
      const resolvedResType = normalizeResourceType(
        overrideDefaultsForAll ? importDefaultResourceType : (rawResType || importDefaultResourceType)
      );
      const resolvedBranch = overrideDefaultsForAll
        ? importDefaultBranch
        : (rawBranch || importDefaultBranch);
      const resolvedShowInOpac = importDefaultShowInOpac === 'true';

      const titleVal = cleanField(row.title_245a || row.title);
      const rawAcc = cleanField(row.accession_no || row.barcode);
      const formattedAcc = rawAcc ? formatAccessionNo(rawAcc) : '';
      const branchKey = resolvedBranch.trim().toLowerCase();
      const rowBibKey = getBookCopyGroupKey(row);

      let statusType: 'new_bib' | 'copy' | 'error' = 'new_bib';
      let statusReason = '';

      if (!titleVal) {
        statusType = 'error';
        statusReason = 'ไม่มีข้อมูลชื่อเรื่อง (245 $a)';
      } else if (formattedAcc && (existingAccByBranch.has(`${branchKey}__${formattedAcc}`) || batchAccByBranch.has(`${branchKey}__${formattedAcc}`))) {
        statusType = 'error';
        statusReason = `เลขทะเบียน ${formattedAcc} ซ้ำในสาขา ${resolvedBranch}`;
      } else {
        // Strictly match by ISBN/ISSN when present; fallback to title only when neither has ISBN/ISSN
        const matchesBib = Boolean(rowBibKey && (existingBibKeySet.has(rowBibKey) || batchBibKeySet.has(rowBibKey)));
        statusType = matchesBib ? 'copy' : 'new_bib';
        if (formattedAcc) batchAccByBranch.add(`${branchKey}__${formattedAcc}`);
        if (rowBibKey) batchBibKeySet.add(rowBibKey);
      }

      const ddcVal = cleanField(row.ddc_082a || row.ddc);
      const cutterVal = cleanField(row.cutter_082b || row.call_sub);
      const resolvedRecord = {
        ...row,
        title: titleVal,
        title_245a: titleVal,
        accession_no: formattedAcc || rawAcc,
        barcode: formattedAcc || rawAcc,
        ddc: ddcVal,
        ddc_082a: ddcVal,
        call_sub: cutterVal,
        cutter_082b: cutterVal,
        call_number: cleanField(row.call_number) || [ddcVal, cutterVal].filter(Boolean).join(' '),
        storage_location: resolvedLoc,
        category: resolvedLoc,
        resource_type: resolvedResType,
        col3: resolvedResType,
        library_branch: resolvedBranch,
        col2: resolvedBranch,
        show_in_opac: resolvedShowInOpac,
        status: cleanField(row.status) || 'อยู่บนชั้น'
      };

      return {
        index: idx,
        resolvedRecord,
        statusType,
        statusReason
      };
    });
  }, [excelPreviewData, books, importDefaultStorage, importDefaultResourceType, importDefaultShowInOpac, importDefaultBranch, overrideDefaultsForAll]);

  const handleRemovePreviewRow = (rowIndex: number) => {
    if (setExcelPreviewData) {
      setExcelPreviewData(prev => prev.filter((_, idx) => idx !== rowIndex));
    }
  };

  const handlePasteTsvIntoPreview = () => {
    const rawText = (csvInput || '').trim();
    if (!rawText) {
      showNotice('กรุณาวางข้อมูลจาก Excel ก่อน');
      return;
    }
    const lines = rawText.split(/\r?\n/).filter(l => l.trim() !== '');
    if (lines.length === 0) return;

    const splitLine = (line: string): string[] => {
      if (line.includes('\t')) return line.split('\t').map(c => c.trim());
      const out: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };

    const firstCells = splitLine(lines[0]).map(c => c.toLowerCase());
    const hasHeader =
      firstCells[0]?.includes('เลขทะเบียน') ||
      firstCells[0]?.includes('วันที่') ||
      firstCells[0] === 'acc' ||
      firstCells[2]?.includes('เลขทะเบียน');
    const is33Col =
      firstCells[0]?.includes('วันที่') ||
      firstCells[0] === 'date' ||
      splitLine(lines[0]).length >= 33;

    const dataStartIdx = hasHeader ? 1 : 0;
    const offset = is33Col ? 2 : 0;
    const parsedRows: any[] = [];

    for (let i = dataStartIdx; i < lines.length; i++) {
      const cols = splitLine(lines[i]);
      if (cols.every(c => !c)) continue;
      const getCol = (idx: number) => {
        const val = (cols[idx + offset] ?? '').trim();
        return val === '-' ? '' : val;
      };
      const acc = getCol(0);
      const isbn = getCol(1);
      const authorPersonal = getCol(2);
      const authorCorp = getCol(3);
      const title245a = getCol(4);
      const title245b = getCol(5);
      const resp245c = getCol(6) || authorPersonal;
      const ddc082a = getCol(7);
      const cutter082b = getCol(8);
      const pubPlace = getCol(9);
      const publisher = getCol(10);
      const pubYear = getCol(11);
      const pages300a = getCol(12);
      const illus300b = getCol(13);
      const sub1 = getCol(14);
      const sub2 = getCol(15);
      const sub3 = getCol(16);
      const sub4 = getCol(17);
      const sub5 = getCol(18);
      const copies = getCol(19) || '1';
      const summary520 = getCol(20);
      const edition250 = getCol(21);
      const price541 = getCol(22);
      const series490 = getCol(23);
      const added700 = getCol(24);
      const acqSource = getCol(25) || 'สั่งซื้อ';
      const col2 = getCol(26);
      const sourceType = getCol(27);
      const storageLoc = getCol(28);
      const status = getCol(29) || 'อยู่บนชั้น';
      const col3 = getCol(30);

      if (!title245a && !acc && !isbn) continue;
      const cleanIsbn = isbn.replace(/[^a-zA-Z0-9]/g, '');
      parsedRows.push({
        accession_no: acc,
        barcode: acc,
        isbn,
        author_personal: authorPersonal,
        author: authorPersonal,
        author_corporate: authorCorp,
        title_245a: title245a,
        title: title245a,
        title_245b: title245b,
        subtitle: title245b,
        responsibility_245c: resp245c,
        author_statement: resp245c,
        ddc_082a: ddc082a,
        ddc: ddc082a,
        cutter_082b: cutter082b,
        call_sub: cutter082b,
        call_number: [ddc082a, cutter082b].filter(Boolean).join(' '),
        pub_place: pubPlace,
        publication_place: pubPlace,
        publisher,
        pub_year: pubYear,
        publication_year: pubYear,
        pages_300a: pages300a,
        pages: pages300a,
        illustration_300b: illus300b,
        illustration: illus300b,
        subject_650a: sub1,
        subject: sub1,
        subject_650_2: sub2,
        subject_2: sub2,
        subject_650_3: sub3,
        subject_3: sub3,
        subject_650_4: sub4,
        subject_650_5: sub5,
        copies,
        summary_520: summary520,
        description: summary520,
        edition_250: edition250,
        edition: edition250,
        price_541: price541,
        price: price541,
        series_490: series490,
        series: series490,
        added_entry_700: added700,
        co_authors: added700,
        acquisition_source: acqSource,
        col2,
        library_branch: col2,
        source_type: sourceType,
        storage_location: storageLoc,
        category: storageLoc || sub1,
        status,
        col3,
        resource_type: col3,
        cover_image: '',
        language: 'ไทย'
      });
    }

    if (parsedRows.length === 0) {
      handleCsvImport();
      return;
    }

    if (setExcelPreviewData) {
      setExcelPreviewData(parsedRows);
      setCsvInput('');
      setShowPasteImportBox(false);
      setImportResultSummary(null);
      showNotice(`นำข้อมูลเข้าตารางตัวอย่างแล้ว ${parsedRows.length} รายการ`);
    } else {
      handleCsvImport();
    }
  };

  const handleConfirmVerifiedImport = async () => {
    if (resolvedImportPreviewItems.length === 0) return;
    const payload = resolvedImportPreviewItems.map(item => item.resolvedRecord);
    const result = await handleImportExcelBooks(payload);
    setShowImportVerifyModal(false);
    if (result && result.success) {
      setImportResultSummary({
        imported: result.imported ?? 0,
        newBibCount: result.newBibCount ?? result.imported ?? 0,
        addedCopyCount: result.addedCopyCount ?? 0,
        failed: result.failed ?? 0,
        items: Array.isArray(result.items) ? result.items : [],
        failedItems: Array.isArray(result.failedItems) ? result.failedItems : []
      });
      if (importFileInputRef.current) {
        importFileInputRef.current.value = '';
      }
      showNotice(`นำเข้าสำเร็จ: บรรณานุกรมใหม่ ${result.newBibCount ?? 0} | เพิ่มตัวเล่ม ${result.addedCopyCount ?? 0} | ไม่สำเร็จ ${result.failed ?? 0}`);
    } else {
      setImportResultSummary({
        imported: 0,
        newBibCount: 0,
        addedCopyCount: 0,
        failed: payload.length,
        items: [],
        failedItems: [
          {
            row: 1,
            accession_no: '-',
            title: 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล',
            reason: result?.error || 'ไม่สามารถบันทึกข้อมูลเข้าสู่ระบบได้'
          }
        ],
        error: result?.error || 'ไม่สามารถบันทึกข้อมูลได้'
      });
    }
  };

  // ---------------------------------------------------------------------------
  // 6. State for "นำเข้าบรรณานุกรม ผ่าน AI" (adm_import_ai)
  // ---------------------------------------------------------------------------
  const [aiInputText, setAiInputText] = useState('');
  const [aiDefaultLocation, setAiDefaultLocation] = useState('หมวด 000 เบ็ดเตล็ด');
  const [aiGeneratedItems, setAiGeneratedItems] = useState<any[]>([]);
  const [isAiGenerating, setIsAiGenerating] = useState(false);

  const handleAnalyzeWithAI = async () => {
    const lines = aiInputText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      showNotice('กรุณาระบุชื่อหนังสือ หรือรหัส ISBN อย่างน้อย 1 รายการ');
      return;
    }
    setIsAiGenerating(true);
    try {
      const results: any[] = [];
      for (const line of lines.slice(0, 10)) {
        try {
          const resp = await fetch('/api/generate-marc21', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: line })
          });
          if (resp.ok) {
            const data = await resp.json();
            const rec = data.record || data;
            if (rec && (rec.title_245a || rec.title)) {
              const loc = normalizeStorageLocation(rec.storage_location || aiDefaultLocation);
              results.push({
                title: rec.title_245a || rec.title || line,
                subtitle: rec.title_245b || '',
                author: rec.author_100a || rec.author || 'ไม่ระบุผู้แต่ง',
                isbn: rec.isbn_020a || rec.isbn || '',
                publisher: rec.publisher_260b || rec.publisher || 'ไม่ระบุสำนักพิมพ์',
                publication_place: rec.pub_place_260a || 'กรุงเทพฯ',
                publication_year: rec.pub_year_260c || (new Date().getFullYear() + 543).toString(),
                pages: rec.extent_300a || '200',
                ddc: rec.ddc_082a || '000',
                call_sub: rec.cutter_082b || generateThaiCutter(rec.author_100a || '', rec.title_245a || line),
                call_number: `${rec.ddc_082a || '000'} ${rec.cutter_082b || generateThaiCutter(rec.author_100a || '', rec.title_245a || line)}`,
                category: loc,
                resource_type: getAutoResourceTypeForDdc(rec.ddc_082a)
                  || (rec.resource_type || getAutoResourceTypeForStorageLocation(loc, rec.ddc_082a)),
                subject: rec.subject_650a || 'ทั่วไป',
                price: rec.price_541e || '150'
              });
              continue;
            }
          }
        } catch {}
        // Fallback intelligent local parsing if API offline
        const cutter = generateThaiCutter('ผู้แต่ง', line);
        const loc = normalizeStorageLocation(aiDefaultLocation);
        results.push({
          title: line,
          subtitle: '',
          author: 'ไม่ระบุผู้แต่ง',
          isbn: /^\d{10,13}$/.test(line.replace(/[- ]/g, '')) ? line : '',
          publisher: 'สำนักพิมพ์มาตรฐาน',
          publication_place: 'กรุงเทพฯ',
          publication_year: (new Date().getFullYear() + 543).toString(),
          pages: '200',
          ddc: '000',
          call_sub: cutter,
          call_number: `000 ${cutter}`,
          category: loc,
          resource_type: getAutoResourceTypeForStorageLocation(loc),
          subject: 'ความรู้ทั่วไป',
          price: '150'
        });
      }
      setAiGeneratedItems(results);
      showNotice(`AI วิเคราะห์ข้อมูลบรรณานุกรมสำเร็จ ${results.length} รายการ`);
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleSaveAiGeneratedItems = () => {
    if (aiGeneratedItems.length === 0) return;
    aiGeneratedItems.forEach((item, idx) => {
      onAddBookRecord({
        ...item,
        accession_no: String(books.length + idx + 1).padStart(6, '0'),
        barcode: `B${String(books.length + idx + 1).padStart(6, '0')}`,
        status: getDefaultBiblioStatus(localBiblioStatuses),
        date_added: new Date().toLocaleDateString('th-TH')
      });
    });
    showNotice(`นำเข้าบรรณานุกรมผ่าน AI จำนวน ${aiGeneratedItems.length} รายการเข้าสู่ระบบเรียบร้อยแล้ว`);
    setAiGeneratedItems([]);
    setAiInputText('');
  };

  // ---------------------------------------------------------------------------
  // 7. State for "นำเข้าข้อมูลจาก Marco หลายรายการ" (adm_import_marco)
  // ---------------------------------------------------------------------------
  const [marcoRawText, setMarcoRawText] = useState('');
  const [marcoDefaultLocation, setMarcoDefaultLocation] = useState('หมวด 000 เบ็ดเตล็ด');
  const [marcoDefaultResType, setMarcoDefaultResType] = useState('หนังสือทั่วไป (000-900)');
  const [marcoPreviewItems, setMarcoPreviewItems] = useState<any[]>([]);

  const handleParseMarcoText = (raw: string) => {
    const blocks = raw
      .split(/\n\s*\n|^=LDR/m)
      .map(b => b.trim())
      .filter(Boolean);

    const parsedList: any[] = [];
    blocks.forEach((block, index) => {
      const lines = block.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      let title = '';
      let author = '';
      let isbn = '';
      let publisher = '';
      let pubYear = '';
      let ddc = '';
      let cutter = '';
      let subject = '';

      lines.forEach(line => {
        if (line.includes('245') || line.startsWith('ชื่อเรื่อง:')) {
          title = line.replace(/^(=?245\s+[0-9\\#]{0,2}\s*\$a|ชื่อเรื่อง:)/i, '').split('$b')[0].replace(/[\$a-z0-9]/gi, ' ').trim();
        } else if (line.includes('100') || line.startsWith('ผู้แต่ง:')) {
          author = line.replace(/^(=?100\s+[0-9\\#]{0,2}\s*\$a|ผู้แต่ง:)/i, '').replace(/[\$a-z0-9]/gi, ' ').trim();
        } else if (line.includes('020') || line.startsWith('ISBN:')) {
          isbn = line.replace(/^(=?020\s+[0-9\\#]{0,2}\s*\$a|ISBN:)/i, '').replace(/[^0-9Xx-]/g, '').trim();
        } else if (line.includes('082') || line.startsWith('DDC:')) {
          const matchA = line.match(/\$a\s*([^\$]+)/);
          const matchB = line.match(/\$b\s*([^\$]+)/);
          ddc = matchA ? matchA[1].trim() : line.replace(/^(=?082\s+[0-9\\#]{0,2}|DDC:)/i, '').trim();
          if (matchB) cutter = matchB[1].trim();
        } else if (line.includes('260') || line.includes('264')) {
          const matchB = line.match(/\$b\s*([^\$]+)/);
          const matchC = line.match(/\$c\s*([^\$]+)/);
          if (matchB) publisher = matchB[1].replace(/[,:;]$/, '').trim();
          if (matchC) pubYear = matchC[1].replace(/[^0-9]/g, '').trim();
        } else if (line.includes('650')) {
          subject = line.replace(/^=?650\s+[0-9\\#]{0,2}\s*\$a/i, '').replace(/[\$a-z0-9]/gi, ' ').trim();
        }
      });

      // Also support simple delimited line (Title | Author | ISBN | DDC)
      if (!title && lines.length === 1) {
        const parts = lines[0].split(/\t|\||,/).map(s => s.trim());
        title = parts[0] || `รายการ Marco #${index + 1}`;
        author = parts[1] || 'ไม่ระบุผู้แต่ง';
        isbn = parts[2] || '';
        ddc = parts[3] || '000';
      }

      if (title) {
        const finalCutter = cutter || generateThaiCutter(author || '', title);
        const finalDdc = ddc || '000';
        parsedList.push({
          title,
          author: author || 'ไม่ระบุผู้แต่ง',
          isbn,
          publisher: publisher || 'ไม่ระบุสำนักพิมพ์',
          publication_year: pubYear || (new Date().getFullYear() + 543).toString(),
          ddc: finalDdc,
          call_sub: finalCutter,
          call_number: `${finalDdc} ${finalCutter}`,
          category: marcoDefaultLocation,
          resource_type: marcoDefaultResType,
          subject: subject || 'ทั่วไป'
        });
      }
    });

    setMarcoPreviewItems(parsedList);
    if (parsedList.length > 0) {
      showNotice(`อ่านข้อมูลจาก Marco สำเร็จ ${parsedList.length} รายการ`);
    } else {
      showNotice('ไม่พบรูปแบบข้อมูล Marco ที่ถูกต้อง กรุณาตรวจสอบข้อมูลที่นำเข้า');
    }
  };

  const handleMarcoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const content = String(ev.target?.result || '');
      setMarcoRawText(content);
      handleParseMarcoText(content);
    };
    reader.readAsText(file);
  };

  const handleConfirmMarcoImport = () => {
    if (marcoPreviewItems.length === 0) return;
    marcoPreviewItems.forEach((item, idx) => {
      onAddBookRecord({
        ...item,
        accession_no: String(books.length + idx + 1).padStart(6, '0'),
        barcode: `B${String(books.length + idx + 1).padStart(6, '0')}`,
        status: getDefaultBiblioStatus(localBiblioStatuses),
        date_added: new Date().toLocaleDateString('th-TH')
      });
    });
    showNotice(`นำเข้าข้อมูลจาก Marco จำนวน ${marcoPreviewItems.length} รายการเรียบร้อยแล้ว`);
    setMarcoPreviewItems([]);
    setMarcoRawText('');
  };

  // ---------------------------------------------------------------------------
  // 8. State for "เปลี่ยนสถานะหนังสือชำรุด" (adm_damaged_status) & Copy / Return Management
  // ---------------------------------------------------------------------------
  const [damageBarcodeInput, setDamageBarcodeInput] = useState('');
  const [damageTargetStatus, setDamageTargetStatus] = useState(() => {
    const mndRow = DEFAULT_BIBLIO_STATUSES.find(s => s.code === 'mnd');
    return mndRow?.description || 'ชำรุด รอซ่อมแซม';
  });
  const [damageNoteInput, setDamageNoteInput] = useState('');
  const [damageSearchFilter, setDamageSearchFilter] = useState('');
  const [damageHistoryNotes, setDamageHistoryNotes] = useState<Record<string, { note: string; updatedAt: string }>>(() => {
    try {
      const saved = localStorage.getItem('iab_damaged_books_notes');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });

  // Hydrate damaged book notes from Supabase on mount so notes sync across sessions/devices
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'catalog_damaged_books_notes')
          .maybeSingle();
        if (active && data?.config_value && typeof data.config_value === 'object') {
          setDamageHistoryNotes((prev) => {
            const merged = { ...(data.config_value as Record<string, { note: string; updatedAt: string }>), ...prev };
            try {
              localStorage.setItem('iab_damaged_books_notes', JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);
  const [lostPriceModal, setLostPriceModal] = useState<{
    book: any;
    targetStatus: string;
    note: string;
    isCheckedOut: boolean;
    borrowerName?: string;
    borrowerId?: string;
    dueDate?: string;
    overdueDays?: number;
    overdueFine?: number;
    alertMessage: string;
  } | null>(null);
  const [lostPriceInput, setLostPriceInput] = useState('');
  const [lostNoteInput, setLostNoteInput] = useState('');
  const [isSubmittingLostReport, setIsSubmittingLostReport] = useState(false);
  const [lastLostReportSummary, setLastLostReportSummary] = useState<{
    title: string;
    barcode: string;
    newStatus: string;
    wasCheckedOut: boolean;
    borrowerName?: string;
    resolvedMbrid?: number | null;
    bookPrice: number;
    overdueDays: number;
    overdueFine: number;
    processingFeeAdded?: number;
    totalRecordedFine: number;
  } | null>(null);

  // Sync damageTargetStatus to match live biblio_status_dm description once loaded
  useEffect(() => {
    if (localBiblioStatuses.length > 0) {
      const exists = localBiblioStatuses.some(s => s.description === damageTargetStatus);
      if (!exists) {
        const mnd = localBiblioStatuses.find(s => s.code.toLowerCase() === 'mnd');
        setDamageTargetStatus(mnd?.description || localBiblioStatuses[0].description);
      }
    }
  }, [localBiblioStatuses]);

  // All sibling copies of selectedBook for "จำนวนเล่ม" table
  // Same title with DIFFERENT ISBN or ISSN will be separated as distinct bibliographic records (not copy #2)
  const relatedCopies = useMemo(() => {
    if (!selectedBook) return [];
    const matched = books.filter(b => b.id === selectedBook.id || isSameBookForCopy(selectedBook, b));
    const deduped = Array.from(new Map(matched.map(item => [item.id, item])).values());
    deduped.sort((a, b) => {
      const n1 = parseInt(String(a.accession_no || a.barcode || '0').replace(/\D/g, ''), 10) || 0;
      const n2 = parseInt(String(b.accession_no || b.barcode || '0').replace(/\D/g, ''), 10) || 0;
      return n1 - n2;
    });
    return deduped;
  }, [books, selectedBook]);

  // Live Biblio Status History (biblio_status_hist + biblio_status_dm + member) for adm_bib_history
  const [bibHistorySubTab, setBibHistorySubTab] = useState<'book' | 'ebook'>('book');
  const [bibHistoryRows, setBibHistoryRows] = useState<any[]>([]);
  const [isLoadingBibHistory, setIsLoadingBibHistory] = useState(false);
  const [bibEbookHistoryRows, setBibEbookHistoryRows] = useState<any[]>([]);
  const [bibEbookSummary, setBibEbookSummary] = useState<any | null>(null);
  const [isLoadingBibEbookHistory, setIsLoadingBibEbookHistory] = useState(false);

  const fetchBibHistory = async (targetBook?: any, copiesList?: any[]) => {
    const bookToQuery = targetBook || selectedBook;
    if (!bookToQuery?.id) {
      setBibHistoryRows([]);
      return;
    }
    setIsLoadingBibHistory(true);
    try {
      const ids = Array.from(
        new Set([bookToQuery.id, ...(copiesList || relatedCopies).map((c: any) => c.id)].filter(Boolean))
      );
      const qs = ids.length > 0 ? `?copyIds=${encodeURIComponent(ids.join(','))}` : '';
      const res = await fetch(`/api/books/${encodeURIComponent(bookToQuery.id)}/history${qs}`);
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.history)) {
        setBibHistoryRows(data.history);
      } else {
        setBibHistoryRows([]);
      }
    } catch {
      setBibHistoryRows([]);
    } finally {
      setIsLoadingBibHistory(false);
    }
  };

  const fetchBibEbookHistory = async (targetBook?: any, copiesList?: any[]) => {
    const bookToQuery = targetBook || selectedBook;
    if (!bookToQuery?.id) {
      setBibEbookHistoryRows([]);
      setBibEbookSummary(null);
      return;
    }
    setIsLoadingBibEbookHistory(true);
    try {
      const idSet = new Set(
        [bookToQuery.id, ...(copiesList || relatedCopies).map((c: any) => c.id)]
          .filter(Boolean)
          .map((x) => String(x).trim())
      );
      const res = await fetch('/api/auth/admin/ebook-admin-loans');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        const matchedLoans = Array.isArray(data.loans)
          ? data.loans.filter((loan: any) => idSet.has(String(loan?.book_id || '').trim()))
          : [];
        setBibEbookHistoryRows(matchedLoans);
        const matchedEbook = Array.isArray(data.availableEbooks)
          ? data.availableEbooks.find((item: any) => idSet.has(String(item?.book_id || '').trim())) || null
          : null;
        setBibEbookSummary(matchedEbook);
      } else {
        setBibEbookHistoryRows([]);
        setBibEbookSummary(null);
      }
    } catch {
      setBibEbookHistoryRows([]);
      setBibEbookSummary(null);
    } finally {
      setIsLoadingBibEbookHistory(false);
    }
  };

  // Copy Management: Add Copy & Edit Copy states
  const [addCopyForm, setAddCopyForm] = useState({
    barcode: '',
    copy_detail: '',
    library_branch: '',
    status: '',
    max_hold_count: 4
  });
  const [isSavingAddCopy, setIsSavingAddCopy] = useState(false);

  const [editingCopyOriginal, setEditingCopyOriginal] = useState<any | null>(null);
  const [editCopyForm, setEditCopyForm] = useState({
    barcode: '',
    copy_detail: '',
    library_branch: '',
    status: '',
    max_hold_count: 4
  });
  const [isSavingEditCopy, setIsSavingEditCopy] = useState(false);

  useEffect(() => {
    if (!selectedBook?.id) return;
    if (activeSubItemId === 'adm_bib_history') {
      fetchBibHistory(selectedBook, relatedCopies);
      fetchBibEbookHistory(selectedBook, relatedCopies);
      return;
    }
    if (activeSubItemId === 'adm_manage_bib' || activeSubItemId === 'adm_edit_copy') {
      const copiesToCheck =
        activeSubItemId === 'adm_edit_copy' && editingCopyOriginal
          ? [editingCopyOriginal]
          : relatedCopies.length > 0
            ? relatedCopies
            : [selectedBook];
      const hasLostWithoutDetail = copiesToCheck.some((c: any) => {
        const stDesc = resolveBiblioStatusDescription(c.status, localBiblioStatuses).toLowerCase();
        const isLost = stDesc.includes('หาย') || stDesc.includes('lost') || stDesc === 'lst';
        const detail = String(c.copy_detail || '').trim();
        return isLost && (!detail || detail === '-');
      });
      if (hasLostWithoutDetail) {
        fetchBibHistory(selectedBook, relatedCopies);
      }
    }
  }, [activeSubItemId, selectedBook?.id, editingCopyOriginal?.id, relatedCopies.length]);

  useEffect(() => {
    if (!editingCopyOriginal?.id || !books?.length) return;
    const freshCopy = books.find(b => b.id === editingCopyOriginal.id);
    if (freshCopy && freshCopy !== editingCopyOriginal) {
      setEditingCopyOriginal(freshCopy);
    }
  }, [books, editingCopyOriginal]);

  useEffect(() => {
    const handleBookStatusUpdated = () => {
      if (selectedBook?.id && (activeSubItemId === 'adm_bib_history' || activeSubItemId === 'adm_manage_bib' || activeSubItemId === 'adm_edit_copy')) {
        void fetchBibHistory(selectedBook, relatedCopies);
        if (activeSubItemId === 'adm_bib_history') {
          void fetchBibEbookHistory(selectedBook, relatedCopies);
        }
      }
      if (activeSubItemId === 'adm_return_book') {
        void loadReturnCartLogs();
      }
    };
    window.addEventListener('iab-book-status-updated', handleBookStatusUpdated as EventListener);
    return () => {
      window.removeEventListener('iab-book-status-updated', handleBookStatusUpdated as EventListener);
    };
  }, [activeSubItemId, selectedBook?.id, relatedCopies.length]);

  // Return Scan state ("สแกนคืนหนังสือ")
  const [returnBarcodeInput, setReturnBarcodeInput] = useState('');
  const [isReturningBook, setIsReturningBook] = useState(false);
  const [lastReturnResult, setLastReturnResult] = useState<ReturnBookScanResult | null>(null);
  const [returnSessionLog, setReturnSessionLog] = useState<ReturnSessionLogItem[]>([]);
  const [selectedReturnLogIds, setSelectedReturnLogIds] = useState<Set<string>>(new Set());
  const [isShelvingBooks, setIsShelvingBooks] = useState(false);

  // Member Fines Modal state ("ดูรายการค่าปรับของสมาชิกท่านนี้")
  const [finesModalTarget, setFinesModalTarget] = useState<{
    borrowerName: string;
    borrowerGrade?: string;
    borrowerId?: string;
  } | null>(null);
  const [memberFinesList, setMemberFinesList] = useState<any[]>([]);
  const [memberTotalUnpaidFines, setMemberTotalUnpaidFines] = useState<number>(0);
  const [isLoadingFines, setIsLoadingFines] = useState(false);

  // Quick Checkout Form state on Return Scan view
  const [showQuickCheckoutForm, setShowQuickCheckoutForm] = useState(false);
  const [checkoutCodeInput, setCheckoutCodeInput] = useState('');
  const [checkoutBorrowerName, setCheckoutBorrowerName] = useState('');
  const [checkoutBorrowerGrade, setCheckoutBorrowerGrade] = useState('');
  const [checkoutDueDate, setCheckoutDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  });
  const [checkoutFinePerDay, setCheckoutFinePerDay] = useState('');
  const [isSubmittingCheckout, setIsSubmittingCheckout] = useState(false);

  const resolveCopyDetailWithLostFallback = (copy: any): string => {
    if (!copy) return '';
    let detail = String(copy.copy_detail || '').trim();
    if (detail === '-') detail = '';
    if (detail) return detail;

    const statusDesc = resolveBiblioStatusDescription(copy.status, localBiblioStatuses).trim().toLowerCase();
    const isLost =
      statusDesc.includes('หาย') ||
      statusDesc.includes('lost') ||
      statusDesc === 'lst' ||
      localBiblioStatuses.some(
        st => st.code.toLowerCase() === 'lst' && st.description.trim().toLowerCase() === statusDesc
      );
    if (!isLost) return '';

    const copyBarcode = formatAccessionNo(copy.accession_no) || String(copy.barcode || '').trim();
    const cleanPersonName = (raw: string) =>
      String(raw || '')
        .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();

    const matchedLostHist = bibHistoryRows.find((h: any) => {
      const hCd = String(h.status_cd || '').trim().toLowerCase();
      const hSt = String(h.new_status || '').trim().toLowerCase();
      const isHistLost = hCd === 'lst' || hSt.includes('หาย') || hSt.includes('lost');
      if (!isHistLost) return false;
      const hBar = formatAccessionNo(h.barcode || '') || String(h.barcode || '').trim();
      return (
        String(h.book_id || '') === String(copy.id || '') ||
        (copyBarcode && copyBarcode !== '-' && hBar === copyBarcode)
      );
    });

    let lostByName = cleanPersonName(matchedLostHist?.member_name || '');
    if (!lostByName) {
      const noteEntry = damageHistoryNotes[copy.id]?.note || '';
      const borrowerMatch = noteEntry.match(/ผู้ยืม\s*:\s*([^,)\n]+)/);
      if (borrowerMatch && borrowerMatch[1] && borrowerMatch[1].trim() !== '-') {
        lostByName = cleanPersonName(borrowerMatch[1]);
      }
    }
    return lostByName ? `แจ้งหายโดย ${lostByName}` : '';
  };

  const openEditCopyForBook = (copy: any) => {
    const defBr = normalizeLibraryBranch(copy.library_branch || branchesOptions[0] || '');
    const defStatus = String(copy.status || getDefaultBiblioStatus(localBiblioStatuses)).trim();
    const prefilledDetail = resolveCopyDetailWithLostFallback(copy);
    setEditingCopyOriginal(copy);
    setEditCopyForm({
      barcode: formatAccessionNo(copy.accession_no) || copy.barcode || '',
      copy_detail: prefilledDetail,
      library_branch: defBr,
      status: defStatus,
      max_hold_count: Number(copy.max_hold_count ?? 4)
    });
    onSelectSubItemId('adm_edit_copy');
  };

  useEffect(() => {
    if (activeSubItemId !== 'adm_edit_copy') return;
    const targetCopy = editingCopyOriginal || selectedBook;
    if (!targetCopy) return;
    const resolved = resolveCopyDetailWithLostFallback(targetCopy);
    if (!resolved) return;
    setEditCopyForm(prev => {
      if (prev.copy_detail && prev.copy_detail.trim() && prev.copy_detail.trim() !== '-') {
        return prev;
      }
      return { ...prev, copy_detail: resolved };
    });
  }, [activeSubItemId, editingCopyOriginal?.id, selectedBook?.id, bibHistoryRows, damageHistoryNotes]);

  useEffect(() => {
    if (activeSubItemId === 'adm_add_copy' && selectedBook) {
      const defBr = normalizeLibraryBranch(selectedBook.library_branch || branchesOptions[0] || '');
      const defSt = getDefaultBiblioStatus(localBiblioStatuses);
      setAddCopyForm({
        barcode: '',
        copy_detail: '',
        library_branch: defBr,
        status: defSt,
        max_hold_count: 4
      });
    }
  }, [activeSubItemId, selectedBook?.id, branchesOptions, localBiblioStatuses]);

  const mapServerLogToUi = (l: any): ReturnSessionLogItem => ({
    id: String(l.id || `${l.bookId}_${Date.now()}`),
    bookId: String(l.bookId || l.book_id || ''),
    time: String(l.time || '-'),
    barcode: String(l.barcode || ''),
    title: String(l.title || ''),
    copy_detail: String(l.copy_detail || ''),
    resource_type: String(l.resource_type || 'หนังสือทั่วไป (000-900)'),
    borrowerName: String(l.borrower_name || l.borrowerName || ''),
    borrowerGrade: String(l.borrower_grade || l.borrowerGrade || ''),
    borrowerId: String(l.borrower_id || l.borrowerId || ''),
    operatorName: String(l.operator_name || l.operatorName || currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ'),
    previousStatus: String(l.previous_status || l.previousStatus || '-'),
    newStatus: String(l.current_status || l.newStatus || getReturnCartBiblioStatus(localBiblioStatuses)),
    overdueDays: Number(l.overdue_days || l.overdueDays || 0),
    fineAmount: Number(l.fine_amount || l.fineAmount || 0),
    remark: String(l.remark || ''),
    shelvedAt: l.shelved_at || l.shelvedAt
  });

  const loadReturnCartLogs = async () => {
    try {
      const resp = await fetch('/api/return-cart');
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && Array.isArray(data.logs)) {
          setReturnSessionLog(data.logs.map(mapServerLogToUi));
        }
      }
    } catch {}
  };

  useEffect(() => {
    if (activeSubItemId === 'adm_return_book') {
      loadReturnCartLogs();
    }
  }, [activeSubItemId]);

  const openMemberFinesModal = async (target: { borrowerName: string; borrowerGrade?: string; borrowerId?: string }) => {
    setFinesModalTarget(target);
    setIsLoadingFines(true);
    try {
      const params = new URLSearchParams();
      if (target.borrowerName) params.set('borrowerName', target.borrowerName);
      if (target.borrowerId) params.set('borrowerId', target.borrowerId);
      const resp = await fetch(`/api/fines?${params.toString()}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          setMemberFinesList(Array.isArray(data.fines) ? data.fines : []);
          setMemberTotalUnpaidFines(Number(data.totalUnpaid || 0));
        }
      }
    } catch {
      setMemberFinesList([]);
      setMemberTotalUnpaidFines(0);
    } finally {
      setIsLoadingFines(false);
    }
  };

  const handlePayFineRecord = async (fineId: string) => {
    try {
      const resp = await fetch(`/api/fines/${encodeURIComponent(fineId)}/pay`, { method: 'POST' });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          setMemberFinesList(prev => prev.map(f => (f.id === fineId ? { ...f, status: 'paid', paid_at: data.fine?.paid_at } : f)));
          setMemberTotalUnpaidFines(prev => {
            const paidItem = memberFinesList.find(f => f.id === fineId);
            return Math.max(0, Number((prev - Number(paidItem?.amount || 0)).toFixed(2)));
          });
          showNotice('บันทึกการรับชำระค่าปรับเรียบร้อยแล้ว');
        }
      }
    } catch {}
  };

  const executeScanReturn = async (rawCode: string) => {
    const code = String(rawCode || '').trim();
    if (!code) {
      showNotice('กรุณาสแกนหรือกรอกรหัสบาร์โค้ด / เลขทะเบียนหนังสือ');
      return;
    }
    setIsReturningBook(true);
    try {
      let res: ReturnBookScanResult;
      if (onReturnBook) {
        res = await onReturnBook(code);
      } else {
        const found = books.find(b => {
          const lc = code.toLowerCase();
          return (
            String(b.id || '').toLowerCase() === lc ||
            String(b.barcode || '').toLowerCase() === lc ||
            String(b.accession_no || '').toLowerCase() === lc ||
            String(b.accession_no || '').replace(/^0+/, '').toLowerCase() === lc.replace(/^0+/, '')
          );
        });
        if (!found) {
          res = { success: false, error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด/เลขทะเบียน "${code}"` };
        } else if (!isCheckedOutStatus(found.status, localBiblioStatuses)) {
          res = {
            success: false,
            notCheckedOut: true,
            book: found,
            currentStatus: found.status || getDefaultBiblioStatus(localBiblioStatuses),
            error: 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
          };
        } else {
          const returnSt = getReturnCartBiblioStatus(localBiblioStatuses);
          const prevSt = found.status || '';
          await onEditBook({ ...found, status: returnSt, due_date: '' });
          res = {
            success: true,
            book: { ...found, status: returnSt },
            previousStatus: prevSt,
            newStatus: returnSt,
            borrowerName: found.borrower_name || '',
            borrowerGrade: found.borrower_grade || '',
            operatorName: currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ'
          };
        }
      }
      setLastReturnResult(res);
      if (res.success && res.book) {
        const bc = formatAccessionNo(res.book.accession_no) || res.book.barcode || code;
        const entry: ReturnSessionLogItem = res.logEntry
          ? mapServerLogToUi(res.logEntry)
          : {
              id: `${res.book.id}_${Date.now()}`,
              bookId: res.book.id,
              time: new Date().toLocaleTimeString('th-TH', { hour12: false }),
              barcode: bc,
              title: res.book.title || '',
              copy_detail: res.book.copy_detail || '',
              resource_type: res.book.resource_type || 'หนังสือทั่วไป (000-900)',
              borrowerName: res.borrowerName || '',
              borrowerGrade: res.borrowerGrade || '',
              borrowerId: res.borrowerId || '',
              operatorName: res.operatorName || currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ',
              previousStatus: res.previousStatus || '-',
              newStatus: res.newStatus || getReturnCartBiblioStatus(localBiblioStatuses),
              overdueDays: Number(res.overdueDays || 0),
              fineAmount: Number(res.fineAmount || 0),
              remark:
                res.remark ||
                ((res.fineAmount || 0) > 0
                  ? `มีค่าปรับ ${Number(res.fineAmount).toFixed(2)} บาท (เกินกำหนด ${res.overdueDays || 0} วัน)`
                  : 'รอขึ้นชั้นให้บริการ')
            };
        setReturnSessionLog(prev => [
          entry,
          ...prev.filter(item => !(item.bookId === entry.bookId && item.newStatus === entry.newStatus))
        ]);
        const who = entry.borrowerName
          ? `${entry.borrowerName}${entry.borrowerGrade ? ' ' + entry.borrowerGrade : ''} `
          : '';
        showNotice(`${who}คืนหนังสือ : ${res.book.title} (${bc}) สำเร็จ:เรียบร้อยแล้ว`);
        setReturnBarcodeInput('');
      } else {
        showNotice(res.error || 'ไม่สามารถดำเนินการคืนหนังสือได้');
        if (res.notCheckedOut) {
          setReturnBarcodeInput('');
        }
      }
    } finally {
      setIsReturningBook(false);
    }
  };

  const executeShelveBooks = async (mode: 'selected' | 'all') => {
    const returnCartDesc = getReturnCartBiblioStatus(localBiblioStatuses);
    const inStatusDesc = getDefaultBiblioStatus(localBiblioStatuses);
    const pendingItems = returnSessionLog.filter(
      item => String(item.newStatus || '').trim() === returnCartDesc
    );
    const targetItems =
      mode === 'all'
        ? pendingItems
        : pendingItems.filter(item => selectedReturnLogIds.has(item.id));

    if (targetItems.length === 0) {
      showNotice('กรุณาเลือกรายการที่อยู่ในสถานะ "อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ"');
      return;
    }

    setIsShelvingBooks(true);
    try {
      const payload =
        mode === 'all'
          ? {
              shelveAll: true,
              bookIds: targetItems.map(i => i.bookId),
              logIds: targetItems.map(i => i.id)
            }
          : {
              bookIds: targetItems.map(i => i.bookId),
              logIds: targetItems.map(i => i.id)
            };

      if (!onShelveReturnBooks) {
        showNotice('ไม่พบฟังก์ชันบันทึกสถานะขึ้นชั้นลงฐานข้อมูล', 'error');
        return;
      }

      const res = await onShelveReturnBooks(payload);
      if (!res || res.success === false) {
        showNotice(res?.error || 'ไม่สามารถบันทึกสถานะขึ้นชั้นลงฐานข้อมูลได้', 'error');
        return;
      }

      if (Array.isArray(res.logs)) {
        setReturnSessionLog(res.logs.map(mapServerLogToUi));
      } else {
        await loadReturnCartLogs();
      }

      setSelectedReturnLogIds(prev => {
        const next = new Set(prev);
        targetItems.forEach(t => next.delete(t.id));
        return next;
      });
      showNotice(`เปลี่ยนสถานะหนังสือจำนวน ${res.shelvedCount ?? targetItems.length} รายการ เป็น "${res.newStatus || inStatusDesc}" เรียบร้อยแล้ว`);
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการบันทึกสถานะขึ้นชั้นลงฐานข้อมูล', 'error');
    } finally {
      setIsShelvingBooks(false);
    }
  };

  const [lostCheckoutConfirm, setLostCheckoutConfirm] = useState<any | null>(null);

  const executeQuickCheckout = async () => {
    if (!onQuickCheckoutBook) return;
    setIsSubmittingCheckout(true);
    try {
      const res = await onQuickCheckoutBook({
        code: checkoutCodeInput.trim(),
        borrowerName: checkoutBorrowerName.trim(),
        borrowerGrade: checkoutBorrowerGrade.trim(),
        dueDate: checkoutDueDate,
        finePerDay: checkoutFinePerDay.trim() !== '' ? Number(checkoutFinePerDay) : undefined
      });
      if (res.success) {
        showNotice(`บันทึกการยืมออก "${res.book?.title}" โดย ${checkoutBorrowerName.trim()} เรียบร้อยแล้ว`);
        setCheckoutCodeInput('');
        setCheckoutBorrowerName('');
        setCheckoutBorrowerGrade('');
        setCheckoutFinePerDay('');
        setShowQuickCheckoutForm(false);
      } else {
        showNotice(res.error || 'ไม่สามารถบันทึกการยืมออกได้');
      }
    } finally {
      setIsSubmittingCheckout(false);
    }
  };

  const handleSubmitQuickCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onQuickCheckoutBook) return;
    if (!checkoutCodeInput.trim() || !checkoutBorrowerName.trim()) {
      showNotice('กรุณาระบุรหัสบาร์โค้ดและชื่อผู้ยืม');
      return;
    }
    const clean = checkoutCodeInput.trim();
    const lower = clean.toLowerCase();
    const fmt = formatAccessionNo(clean).toLowerCase();
    const stripped = clean.replace(/^0+/, '').toLowerCase();
    const matched =
      books.find(b => {
        const bId = String(b.id || '').toLowerCase();
        const bBar = String(b.barcode || '').trim().toLowerCase();
        const bAcc = String(b.accession_no || '').trim().toLowerCase();
        const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
        return (
          bId === lower ||
          bBar === lower ||
          bAcc === lower ||
          (fmt && bAccFmt === fmt) ||
          (stripped && (bAcc.replace(/^0+/, '') === stripped || bBar.replace(/^0+/, '') === stripped))
        );
      }) || null;
    if (matched && isLostStatusTarget(matched.status || '')) {
      setLostCheckoutConfirm(matched);
      return;
    }
    await executeQuickCheckout();
  };

  const isLostStatusTarget = (statusText: string) => {
    const s = String(statusText || '').trim().toLowerCase();
    if (!s) return false;
    if (s.includes('หาย') || s.includes('lost') || s === 'lst') return true;
    return localBiblioStatuses.some(
      st => st.code.toLowerCase() === 'lst' && st.description.trim().toLowerCase() === s
    );
  };

  const parseCatalogBookPrice = (raw: any): number => {
    if (raw === null || raw === undefined) return 0;
    if (typeof raw === 'number' && !Number.isNaN(raw)) return Math.max(0, raw);
    const m = String(raw).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!m) return 0;
    const n = parseFloat(m[1]);
    return Number.isNaN(n) ? 0 : Math.max(0, n);
  };

  const triggerReportBookLost = async (
    book: any,
    targetStatus: string,
    noteText: string,
    explicitPrice?: number
  ) => {
    setIsSubmittingLostReport(true);
    try {
      const res = await fetch('/api/books/report-lost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          code: book.accession_no || book.barcode || book.id,
          targetStatus,
          note: noteText,
          bookPrice: explicitPrice && explicitPrice > 0 ? explicitPrice : undefined,
          operatorUsername: currentOperatorUsername
        })
      });
      const data = await res.json();
      if (data?.requirePrice) {
        setLostPriceModal({
          book: data.book || book,
          targetStatus,
          note: noteText,
          isCheckedOut: Boolean(data.isCheckedOut),
          borrowerName: data.borrowerName || book.borrower_name || '',
          borrowerId: data.borrowerId || book.borrower_id || '',
          dueDate: data.dueDate || book.due_date || '',
          overdueDays: Number(data.overdueDays || 0),
          overdueFine: Number(data.overdueFine || 0),
          alertMessage:
            data.error ||
            `หนังสือ "${book.title}" ยังไม่ได้ระบุราคาในระบบ กรุณาระบุราคาหนังสือก่อนส่งข้อมูลแจ้งหาย`
        });
        setLostPriceInput('');
        setLostNoteInput(noteText || '');
        return;
      }
      if (!res.ok || !data?.success) {
        showNotice(data?.error || 'ไม่สามารถบันทึกแจ้งหนังสือหายได้');
        return;
      }

      if (data.book) {
        onBookUpdatedDirectly?.(data.book);
      }
      const updatedNotes = {
        ...damageHistoryNotes,
        [book.id]: {
          note:
            noteText ||
            (data.wasCheckedOut
              ? `แจ้งหาย (ผู้ยืม: ${data.borrowerName || '-'}, ราคาหนังสือ ${data.bookPrice} บาท${
                  data.overdueFine > 0 ? `, ค่าปรับเกินกำหนด ${data.overdueFine} บาท` : ''
                })`
              : `แจ้งหาย (ราคาหนังสือ ${data.bookPrice} บาท)`),
          updatedAt: new Date().toLocaleString('th-TH')
        }
      };
      setDamageHistoryNotes(updatedNotes);
      try {
        localStorage.setItem('iab_damaged_books_notes', JSON.stringify(updatedNotes));
      } catch {}
      void fetch('/api/mysql/catalog/damaged-notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: { [String(book.id)]: (updatedNotes as Record<string, { note?: string }>)[String(book.id)]?.note || '' }
        })
      }).catch(() => {});

      setLastLostReportSummary({
        title: book.title || '-',
        barcode: book.accession_no || book.barcode || '-',
        newStatus: data.newStatus || targetStatus,
        wasCheckedOut: Boolean(data.wasCheckedOut),
        borrowerName: data.borrowerName || '',
        resolvedMbrid: data.resolvedMbrid ?? null,
        bookPrice: Number(data.bookPrice || 0),
        overdueDays: Number(data.overdueDays || 0),
        overdueFine: Number(data.overdueFine || 0),
        processingFeeAdded: Number(data.processingFeeAdded || 0),
        totalRecordedFine: Number(data.totalRecordedFine || 0)
      });
      window.dispatchEvent(new CustomEvent('iab-member-account-updated'));
      window.dispatchEvent(new CustomEvent('iab-billing-pos-updated'));
      window.dispatchEvent(new CustomEvent('iab-book-status-updated', { detail: { source: 'report_lost', bookId: book.id, status: data.newStatus || targetStatus } }));

      setLostPriceModal(null);
      setLostPriceInput('');
      setDamageBarcodeInput('');
      setDamageNoteInput('');

      const lostWarnings: string[] = Array.isArray(data.warnings) ? data.warnings : [];
      if (lostWarnings.length > 0) {
        showNotice(
          `บันทึกแจ้งหาย "${book.title}" แล้ว แต่พบคำเตือนการซิงก์: ${lostWarnings.join(' · ')}`
        );
      } else if (data.wasCheckedOut && data.resolvedMbrid) {
        showNotice(
          `แจ้งหาย "${book.title}" สำเร็จ — คืนหนังสือและบันทึกค่าปรับเข้าบัญชี ${data.borrowerName || 'ผู้ยืม'} รวม ฿${Number(
            data.totalRecordedFine || 0
          ).toFixed(2)} เรียบร้อยแล้ว`
        );
      } else {
        showNotice(`เปลี่ยนสถานะหนังสือ "${book.title}" เป็น "${data.newStatus || targetStatus}" เรียบร้อยแล้ว`);
      }
    } catch (err: any) {
      showNotice(err?.message || 'เกิดข้อผิดพลาดในการบันทึกแจ้งหนังสือหาย');
    } finally {
      setIsSubmittingLostReport(false);
    }
  };

  const handleConfirmLostWithPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lostPriceModal) return;
    const priceNum = parseCatalogBookPrice(lostPriceInput);
    if (priceNum <= 0) {
      showNotice('กรุณาระบุราคาหนังสือที่มากกว่า 0 บาท');
      return;
    }
    await triggerReportBookLost(
      lostPriceModal.book,
      lostPriceModal.targetStatus,
      lostNoteInput.trim(),
      priceNum
    );
  };

  const handleQuickBarcodeDamageUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = damageBarcodeInput.trim().toLowerCase();
    if (!code) {
      showNotice('กรุณากรอกรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ');
      return;
    }
    const found = books.find(b =>
      String(b.barcode || '').toLowerCase() === code ||
      String(b.accession_no || '').toLowerCase() === code ||
      String(b.isbn || '').toLowerCase() === code ||
      String(b.accession_no || '').replace(/^0+/, '') === code.replace(/^0+/, '')
    );
    if (!found) {
      showNotice(`ไม่พบหนังสือที่มีรหัสบาร์โค้ด/เลขทะเบียน "${damageBarcodeInput}"`);
      return;
    }

    // กรณีแจ้งหาย: ทำคืนอัตโนมัติ (ถ้าถูกยืมอยู่) + เปลี่ยนสถานะเป็นหาย + ตรวจราคาหนังสือ + บันทึกค่าปรับเข้าบัญชีผู้ยืมทันที
    if (isLostStatusTarget(damageTargetStatus)) {
      await triggerReportBookLost(found, damageTargetStatus, damageNoteInput.trim());
      return;
    }

    if (isCheckedOutStatus(found.status, localBiblioStatuses) && damageTargetStatus.trim() !== String(found.status || '').trim()) {
      showNotice(`ไม่สามารถเปลี่ยนสถานะ "${found.title}" ได้ เนื่องจากสถานะปัจจุบันเป็น "${found.status}" กรุณาสแกนคืนหนังสือก่อน (หรือเลือกสถานะสูญหายเพื่อแจ้งหาย)`, 'error');
      return;
    }
    try {
      await onUpdateBookStatus(found.id, damageTargetStatus, damageNoteInput);
    } catch (err: any) {
      showNotice(err?.message || 'ไม่สามารถบันทึกการเปลี่ยนสถานะหนังสือลงฐานข้อมูลได้', 'error');
      return;
    }
    const updatedNotes = {
      ...damageHistoryNotes,
      [found.id]: {
        note: damageNoteInput || `เปลี่ยนสถานะเป็น ${damageTargetStatus}`,
        updatedAt: new Date().toLocaleString('th-TH')
      }
    };
    setDamageHistoryNotes(updatedNotes);
    try {
      localStorage.setItem('iab_damaged_books_notes', JSON.stringify(updatedNotes));
    } catch {}
    try {
      const noteRes = await fetch('/api/mysql/catalog/damaged-notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes: { [String(found.id)]: (updatedNotes as Record<string, { note?: string }>)[String(found.id)]?.note || '' }
        })
      });
      if (!noteRes.ok) {
        showNotice(`เปลี่ยนสถานะ "${found.title}" เป็น "${damageTargetStatus}" แล้ว แต่ไม่สามารถบันทึกหมายเหตุลงฐานข้อมูลได้`, 'error');
        setDamageBarcodeInput('');
        setDamageNoteInput('');
        return;
      }
    } catch {
      showNotice(`เปลี่ยนสถานะ "${found.title}" เป็น "${damageTargetStatus}" แล้ว แต่ไม่สามารถบันทึกหมายเหตุลงฐานข้อมูลได้`, 'error');
      setDamageBarcodeInput('');
      setDamageNoteInput('');
      return;
    }
    showNotice(`เปลี่ยนสถานะหนังสือ "${found.title}" เป็น "${damageTargetStatus}" เรียบร้อยแล้ว`);
    setDamageBarcodeInput('');
    setDamageNoteInput('');
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastNotice && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-xl border flex items-center gap-2.5 text-xs font-bold animate-fade-in max-w-md ${
            toastNotice.type === 'error'
              ? 'bg-rose-700 text-white border-rose-500'
              : 'bg-slate-900 dark:bg-slate-700 text-white border-slate-700'
          }`}
        >
          {toastNotice.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-amber-200 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toastNotice.msg}</span>
        </div>
      )}

      {/* =====================================================================
          VIEW 1: ค้นหา (adm_search) - Dark Glassmorphic Library Banner
         ===================================================================== */}
      {(activeSubItemId === 'adm_search' || activeSubItemId === 'adm_list') && (
        <div className="space-y-6">
          {/* HERO SEARCH BANNER */}
          <section className="relative overflow-hidden rounded-2xl bg-slate-950 text-white shadow-sm border border-slate-800/80">
            <img
              src={catalogingBannerBgUrl || defaultHeroBackdropImg}
              alt="ชั้นหนังสือห้องสมุด"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center opacity-35"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-slate-950/80 via-slate-900/75 to-slate-950/88"
            />

            <div className="relative z-10 px-4 sm:px-8 py-8 sm:py-10 max-w-5xl mx-auto space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-center sm:text-left">
                <div>
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                    งานลงรายการบรรณานุกรม
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                    ค้นหาและจัดการระเบียนบรรณานุกรม · บาร์โค้ด เลขทะเบียน ชื่อเรื่อง ผู้แต่ง หัวเรื่อง ISBN หรือเลขเรียกหนังสือ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSubItemId('adm_add_bib')}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/20 bg-white/10 hover:bg-white/15 text-xs font-semibold text-white shrink-0 transition cursor-pointer whitespace-nowrap self-center sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>เพิ่มรายการบรรณานุกรม</span>
                </button>
              </div>

              {/* Centered Glass Search Pill */}
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handlePerformSearchAndNavigate('keyword');
                }}
                className="space-y-3"
              >
                <div className="flex items-center rounded-full bg-slate-900/75 backdrop-blur-md border border-white/25 focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-400/30 transition shadow-lg">
                  <div className="relative flex items-center shrink-0 border-r border-white/20">
                    <select
                      value={keywordField}
                      onChange={e => setKeywordField(e.target.value)}
                      aria-label="ขอบเขตการสืบค้นบรรณานุกรม"
                      className="appearance-none bg-transparent text-white text-xs sm:text-sm font-semibold pl-5 pr-8 py-3.5 focus:outline-none cursor-pointer"
                    >
                      <option value="all" className="bg-slate-900 text-white">
                        KEYWORD
                      </option>
                      <option value="barcode" className="bg-slate-900 text-white">
                        บาร์โค้ด / ทะเบียน
                      </option>
                      <option value="title" className="bg-slate-900 text-white">
                        ชื่อเรื่อง
                      </option>
                      <option value="author" className="bg-slate-900 text-white">
                        ผู้แต่ง
                      </option>
                      <option value="subject" className="bg-slate-900 text-white">
                        หัวเรื่อง
                      </option>
                      <option value="isbn" className="bg-slate-900 text-white">
                        ISBN / ISSN
                      </option>
                      <option value="call_number" className="bg-slate-900 text-white">
                        เลขเรียกหนังสือ
                      </option>
                      <option value="publisher" className="bg-slate-900 text-white">
                        สำนักพิมพ์
                      </option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-white/75 absolute right-2.5 pointer-events-none" />
                  </div>

                  <input
                    type="text"
                    value={keywordInput}
                    onChange={e => {
                      setKeywordInput(e.target.value);
                      if (barcodeInput) setBarcodeInput('');
                      if (activeSearchMode !== 'keyword' && e.target.value.trim()) {
                        setActiveSearchMode('keyword');
                      }
                    }}
                    placeholder={
                      searchWithinResults
                        ? 'พิมพ์คำค้นเพิ่มเติมเพื่อกรองจากผลลัพธ์เดิม แล้วกด Enter...'
                        : 'พิมพ์คำค้นหา ชื่อหนังสือ ผู้แต่ง หัวเรื่อง ISBN เลขเรียก หรือรหัสบาร์โค้ด...'
                    }
                    className="flex-1 min-w-0 bg-transparent px-4 py-3.5 text-sm sm:text-[15px] text-white placeholder:text-slate-300/75 focus:outline-none"
                  />

                  {(keywordInput || barcodeInput) && (
                    <button
                      type="button"
                      onClick={() => {
                        setKeywordInput('');
                        setBarcodeInput('');
                      }}
                      aria-label="ล้างคำค้นหา"
                      className="p-2 text-slate-300 hover:text-white transition cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="submit"
                    aria-label="ค้นหาบรรณานุกรม"
                    className="mr-1.5 p-2.5 rounded-full bg-orange-600 hover:bg-orange-500 text-white transition cursor-pointer shrink-0"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>

                {/* Bottom Utility Row: Alphabetic / Advanced + ค้นจากผลลัพธ์เดิม switch */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-200 font-medium">
                    <button
                      type="button"
                      onClick={() => setShowCatalogAlphaModal(true)}
                      className="inline-flex items-center gap-1.5 hover:text-orange-300 transition cursor-pointer"
                    >
                      <span className="font-serif font-bold text-sm leading-none">T</span>
                      <span>การสืบค้นตามลำดับตัวอักษร</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAdvancedOpen(prev => !prev)}
                      className={`inline-flex items-center gap-1.5 transition cursor-pointer ${
                        isAdvancedOpen ? 'text-orange-300 font-semibold' : 'hover:text-orange-300'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>การสืบค้นขั้นสูง</span>
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-100 font-medium">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={searchWithinResults}
                      onClick={() => {
                        setSearchWithinResults(prev => {
                          const next = !prev;
                          if (next && keywordInput.trim()) {
                            setWithinResultFilters(curr => [
                              ...curr,
                              { field: keywordField, query: keywordInput.trim() }
                            ]);
                            setKeywordInput('');
                          }
                          return next;
                        });
                      }}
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
                    <span>ค้นจากผลลัพธ์เดิม</span>
                  </label>
                </div>
              </form>
            </div>
          </section>

          {/* Alphabetic Search Modal for Cataloging */}
          <AlphabeticSearchModal
            open={showCatalogAlphaModal}
            onClose={() => setShowCatalogAlphaModal(false)}
            books={books}
            uiLang="th"
            onInspectBook={(b) => {
              setSelectedBook(b);
              onSelectSubItemId('adm_manage_bib');
            }}
            onSearchInOpac={({ query, scope }) => {
              setKeywordInput(query);
              setKeywordField(scope);
              setActiveSearchMode('keyword');
              setSortCatalogAlpha(true);
              setSearchPage(1);
            }}
          />

          {/* Expandable Advanced Search Panel */}
          {isAdvancedOpen && (
            <form
              onSubmit={e => {
                e.preventDefault();
                handlePerformSearchAndNavigate('advanced');
              }}
              className="bg-white dark:bg-slate-900 p-5 sm:p-6 border border-slate-200 dark:border-slate-700/80 rounded-2xl shadow-xs space-y-5"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    การสืบค้นขั้นสูง (Advanced Cataloging Search)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAdvancedOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  aria-label="ปิดการสืบค้นขั้นสูง"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Condition Rows */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={advPrimaryField}
                    onChange={e => setAdvPrimaryField(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 min-w-[140px]"
                  >
                    <option value="title">ชื่อเรื่อง</option>
                    <option value="author">ผู้แต่ง</option>
                    <option value="isbn">ISBN / ISSN</option>
                    <option value="call_number">เลขเรียกหนังสือ</option>
                    <option value="subject">หัวเรื่อง</option>
                    <option value="publisher">สำนักพิมพ์</option>
                    <option value="barcode">บาร์โค้ด / เลขทะเบียน</option>
                  </select>
                  <input
                    type="text"
                    value={advPrimaryValue}
                    onChange={e => setAdvPrimaryValue(e.target.value)}
                    placeholder="ระบุคำค้นหลัก..."
                    className="w-full sm:w-[420px] px-3.5 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                  />
                </div>

                {advConditions.map((cond, idx) => (
                  <div key={cond.id} className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={cond.operator}
                      onChange={e => {
                        const val = e.target.value as 'AND' | 'OR' | 'NOT';
                        setAdvConditions(prev =>
                          prev.map(c => (c.id === cond.id ? { ...c, operator: val } : c))
                        );
                      }}
                      className="px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100"
                    >
                      <option value="AND">และ (AND)</option>
                      <option value="OR">หรือ (OR)</option>
                      <option value="NOT">ไม่ใช่ (NOT)</option>
                    </select>

                    <select
                      value={cond.field}
                      onChange={e => {
                        const val = e.target.value;
                        setAdvConditions(prev =>
                          prev.map(c => (c.id === cond.id ? { ...c, field: val } : c))
                        );
                      }}
                      className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 min-w-[140px]"
                    >
                      <option value="title">ชื่อเรื่อง</option>
                      <option value="author">ผู้แต่ง</option>
                      <option value="isbn">ISBN / ISSN</option>
                      <option value="call_number">เลขเรียกหนังสือ</option>
                      <option value="subject">หัวเรื่อง</option>
                      <option value="publisher">สำนักพิมพ์</option>
                      <option value="barcode">บาร์โค้ด / เลขทะเบียน</option>
                    </select>

                    <input
                      type="text"
                      value={cond.value}
                      onChange={e => {
                        const val = e.target.value;
                        setAdvConditions(prev =>
                          prev.map(c => (c.id === cond.id ? { ...c, value: val } : c))
                        );
                      }}
                      placeholder="ระบุเงื่อนไขเพิ่มเติม..."
                      className="w-full sm:w-[420px] px-3.5 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                    />

                    {idx === advConditions.length - 1 && (
                      <button
                        type="button"
                        onClick={handleAddConditionRow}
                        className="text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 cursor-pointer px-1.5 py-1"
                        title="เพิ่มเงื่อนไขการค้นหา"
                      >
                        + เพิ่มเงื่อนไข
                      </button>
                    )}
                    {advConditions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveConditionRow(cond.id)}
                        className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer px-1.5 py-1"
                        title="ลบเงื่อนไขนี้"
                      >
                        ลบ
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">ปีที่ตีพิมพ์</label>
                  <input
                    type="text"
                    value={advPubYear}
                    onChange={e => setAdvPubYear(e.target.value)}
                    placeholder="เช่น 2566"
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">ภาษา</label>
                  <select
                    value={advLanguage}
                    onChange={e => setAdvLanguage(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">ทุกภาษา</option>
                    <option value="ไทย">ภาษาไทย</option>
                    <option value="อังกฤษ">ภาษาอังกฤษ</option>
                    <option value="จีน">ภาษาจีน</option>
                    <option value="อาหรับ">ภาษาอาหรับ</option>
                    <option value="มลายู">ภาษามลายู</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">ประเภททรัพยากรสารสนเทศ</label>
                  <select
                    value={advResourceType}
                    onChange={e => setAdvResourceType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">ทุกประเภท</option>
                    {resourceTypesList.map(rt => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">หมวดหมู่/สถานที่จัดเก็บ</label>
                  <select
                    value={advStorageLocation}
                    onChange={e => setAdvStorageLocation(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">ทุกสถานที่จัดเก็บ</option>
                    {storageLocationsList.map(loc => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAdvancedOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  onClick={handleClearAdvancedSearch}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  ล้างเงื่อนไข
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-orange-600 hover:bg-orange-500 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  ค้นหาขั้นสูง
                </button>
              </div>
            </form>
          )}

          {/* Stacked Search-Within-Results Chips */}
          {(withinResultFilters.length > 0 || catalogAlphaFilter) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">เงื่อนไขที่กรองซ้อน:</span>
              {withinResultFilters.map((wf, i) => (
                <button
                  key={`${wf.field}_${wf.query}_${i}`}
                  type="button"
                  onClick={() => setWithinResultFilters(prev => prev.filter((_, idx) => idx !== i))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-200 border border-orange-200 dark:border-orange-800/70 font-medium cursor-pointer hover:bg-orange-100 dark:hover:bg-orange-900/50 transition"
                >
                  <span>{wf.query}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              {catalogAlphaFilter && (
                <button
                  type="button"
                  onClick={() => setCatalogAlphaFilter('')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-medium cursor-pointer"
                >
                  <span>ขึ้นต้น: {catalogAlphaFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* Search Results & Facet Filter Section */}
          <div className="pt-2 space-y-4 overflow-x-hidden">
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              {/* Left Column: Book Cards List & Pagination */}
              <div className="flex-1 min-w-0 w-full space-y-4">
                {/* Search Count Header & Active Filters Bar */}
                <div className="flex flex-wrap items-center justify-between text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 gap-2">
                  <div>
                    แสดงรายการที่ <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{searchedBooks.length > 0 ? (searchPage - 1) * searchPageSize + 1 : 0} - {Math.min(searchPage * searchPageSize, searchedBooks.length)}</span> จากทั้งหมด <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{searchedBooks.length.toLocaleString('th-TH')}</span> รายการ
                  </div>

                  {(selectedFacetBranch !== 'ALL' ||
                    selectedFacetSubject !== 'ALL' ||
                    selectedFacetResourceType !== 'ALL' ||
                    selectedFacetStorageLocation !== 'ALL' ||
                    selectedFacetAuthor !== 'ALL' ||
                    selectedFacetPublisher !== 'ALL' ||
                    selectedFacetLanguage !== 'ALL' ||
                    selectedFacetPubYear !== 'ALL' ||
                    selectedFacetYearRange.min !== null ||
                    selectedFacetYearRange.max !== null ||
                    barcodeInput.trim() !== '' ||
                    keywordInput.trim() !== '' ||
                    withinResultFilters.length > 0 ||
                    catalogAlphaFilter !== '' ||
                    activeSearchMode !== 'none') && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClearAdvancedSearch();
                        handleClearFacetFilters();
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-700 dark:text-rose-300 font-bold rounded-md border border-rose-200 dark:border-rose-800/70 transition cursor-pointer text-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>ล้างคำค้นและตัวกรองทั้งหมด</span>
                    </button>
                  )}
                </div>

                {/* Cards List */}
                {searchedBooks.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-8 text-center space-y-3">
                    <BookOpen className="w-12 h-12 text-slate-300 mx-auto" />
                    <div className="text-base font-bold text-slate-800 dark:text-slate-100">ไม่พบรายการหนังสือที่ตรงกับเงื่อนไขการค้นหา</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">ลองเปลี่ยนคำค้นหา หรือกดล้างตัวกรองเพื่อดูหนังสือทั้งหมดที่มีในระบบ</p>
                    <button
                      type="button"
                      onClick={() => {
                        handleClearAdvancedSearch();
                        handleClearFacetFilters();
                      }}
                      className="px-4 py-2 bg-[#5346e0] text-white font-bold text-xs rounded-lg hover:bg-indigo-700 transition cursor-pointer"
                    >
                      แสดงหนังสือทั้งหมด ({books.length.toLocaleString('th-TH')} เล่ม)
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {paginatedBooks.map(b => {
                      const rawCover = typeof b.cover_image === 'string' ? b.cover_image.trim() : '';
                      const hasValidCover =
                        rawCover !== '' &&
                        rawCover !== '-' &&
                        !rawCover.includes('default-cover') &&
                        !failedCoverIds[String(b.id)];
                      return (
                        <div
                          key={b.id}
                          className="flex flex-col sm:flex-row items-start gap-4 cursor-pointer group min-w-0"
                          onClick={() => {
                            setSelectedBook(b);
                            onSelectSubItemId('adm_manage_bib');
                          }}
                        >
                          {/* Book Cover Image (Strict 4:5 Aspect Ratio) */}
                          <div className="w-28 sm:w-32 aspect-[4/5] shrink-0 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700/80 shadow-xs flex items-center justify-center">
                            {hasValidCover ? (
                              <img
                                src={rawCover}
                                alt={b.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                                onError={() => {
                                  setFailedCoverIds(prev => ({ ...prev, [String(b.id)]: true }));
                                }}
                              />
                            ) : (
                              <div className="flex flex-col items-center justify-center p-2 text-center text-slate-400 dark:text-slate-500 gap-1.5">
                                <BookOpen className="w-8 h-8" />
                                <span className="text-[10px] font-semibold line-clamp-2 leading-tight">{b.title}</span>
                              </div>
                            )}
                          </div>

                          {/* Blue/Purple Outline Box */}
                          <div className="flex-1 min-w-0 w-full bg-white dark:bg-slate-900 border-2 border-[#5b86e5] group-hover:border-[#36d1dc] rounded-2xl p-4 transition shadow-2xs space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-[#2b5876] transition line-clamp-1">
                                {b.title}
                              </h4>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {b.show_in_opac === false && (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-[10px] font-bold">
                                    ซ่อนจาก OPAC
                                  </span>
                                )}
                                {(b.is_recommended || recommendedIds.includes(b.id)) && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[10px] font-bold">
                                    ★ หนังสือแนะนำ
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">ประเภททรัพยากรสารสนเทศ : </span>
                              <span>
                                {resolveResourceTypeWithDdc(b.resource_type, b.storage_location || b.category || '', b.ddc)}
                              </span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">สถานที่จัดเก็บ : </span>
                              <span>{resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category) || '-'}</span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">ผู้แต่ง : </span>
                              <span>{b.author || '-'}</span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">ผู้แปล : </span>
                              <span>
                                {b.author_statement
                                  ? `โดย : ${b.author_statement}`
                                  : b.author
                                  ? `โดย : ${b.author}`
                                  : '-'}
                              </span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">สำนักพิมพ์ : </span>
                              <span>
                                {b.publisher || 'กรุงเทพฯ'}{' '}
                                {b.publication_year ? `[${b.publication_year}]` : ''}
                              </span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-200 flex flex-wrap gap-x-4">
                              <span>
                                <span className="font-bold">เลข ISBN : </span>
                                <span>{(b.isbn && b.isbn !== '-') ? b.isbn : '-'}</span>
                              </span>
                              {((b.issn_022 && b.issn_022 !== '-') || extractBookMarcTagSubfieldValue(b, '022', 'a')) && (
                                <span>
                                  <span className="font-bold">เลข ISSN : </span>
                                  <span>{(b.issn_022 && b.issn_022 !== '-') ? b.issn_022 : extractBookMarcTagSubfieldValue(b, '022', 'a')}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-slate-700 dark:text-slate-200">
                              <span className="font-bold">เลขเรียกหนังสือ : </span>
                              <span>{b.call_number || '-'}</span>
                            </div>
                            {/* Combined Status & Barcode Row */}
                            <div className="text-slate-700 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 mt-1">
                              {/* Left: Status */}
                              {(() => {
                                const resolvedStatus = resolveBiblioStatusDescription(b.status, localBiblioStatuses);
                                const isAvail = isAvailableBiblioStatus(resolvedStatus, localBiblioStatuses);
                                const isLoaned = isCheckedOutStatus(resolvedStatus, localBiblioStatuses);
                                return (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold">สถานะ : </span>
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shadow-2xs ${
                                      isAvail
                                        ? 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80'
                                        : isLoaned
                                        ? 'bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80'
                                        : 'bg-rose-100 dark:bg-rose-900/45 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700/80'
                                    }`}>
                                      <span className={`w-1.5 h-1.5 rounded-full ${
                                        isAvail
                                          ? 'bg-emerald-500'
                                          : isLoaned
                                          ? 'bg-amber-500'
                                          : 'bg-rose-500'
                                      }`}></span>
                                      <span>{resolvedStatus}</span>
                                    </span>
                                  </div>
                                );
                              })()}

                              {/* Right: Barcode / Accession No. */}
                              <div className="flex items-center gap-1.5 text-right ml-auto">
                                <span className="font-bold">รหัสบาร์โค้ด / เลขทะเบียน : </span>
                                <span className="font-mono bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700/80 font-semibold">
                                  {b.barcode || b.accession_no || (Array.isArray(b.accession_numbers) && b.accession_numbers.length > 0 ? b.accession_numbers[0] : '-')}
                                </span>
                                {b.copy_count && b.copy_count > 1 && (
                                  <span className="text-[11px] bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full font-bold border border-indigo-200 dark:border-indigo-800/70">
                                    มี {b.copy_count} เล่มในระบบ
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Bottom Pagination controls matching 2,537 titles pagination */}
                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-700/80 text-xs gap-3">
                    <div className="text-slate-600 dark:text-slate-300">
                      หน้า <span className="font-bold text-slate-900 dark:text-slate-100">{searchPage}</span> จาก <span className="font-bold text-slate-900 dark:text-slate-100">{totalPages}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={searchPage <= 1}
                        onClick={() => setSearchPage(prev => Math.max(1, prev - 1))}
                        className="px-3 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        ก่อนหน้า
                      </button>

                      {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                        let pageNum = searchPage;
                        if (searchPage <= 3) pageNum = i + 1;
                        else if (searchPage >= totalPages - 2) pageNum = totalPages - 4 + i;
                        else pageNum = searchPage - 2 + i;
                        if (pageNum < 1 || pageNum > totalPages) return null;

                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setSearchPage(pageNum)}
                            className={`w-8 h-8 rounded text-xs font-bold transition cursor-pointer ${
                              searchPage === pageNum
                                ? 'bg-[#5346e0] text-white shadow-xs'
                                : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        disabled={searchPage >= totalPages}
                        onClick={() => setSearchPage(prev => Math.min(totalPages, prev + 1))}
                        className="px-3 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        ถัดไป
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Live Dynamic Facet Filters matching /opac/search data with Original Colors */}
              <div className="w-full lg:w-64 xl:w-72 shrink-0 space-y-3">
                {/* Header Panel with Clear Filters Button */}
                <div className="flex items-center justify-between bg-slate-900 dark:bg-slate-700 text-white px-3.5 py-2.5 rounded-lg shadow-2xs">
                  <span className="font-bold text-xs flex items-center gap-1.5">
                    <ListFilter className="w-4 h-4 text-indigo-400" />
                    <span>ตัวกรองค้นหา</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleClearFacetFilters}
                    className="px-2 py-0.5 bg-white/20 hover:bg-white/30 text-white rounded text-[11px] font-semibold transition cursor-pointer"
                  >
                    ล้างตัวกรอง
                  </button>
                </div>

                {[
                  {
                    key: 'branch',
                    title: 'สาขาห้องสมุด',
                    allLabel: 'ทุกสาขา',
                    items: catalogFacets.branches,
                    active: selectedFacetBranch,
                    onSelect: setSelectedFacetBranch
                  },
                  {
                    key: 'resourceType',
                    title: 'ประเภททรัพยากรสารสนเทศ',
                    allLabel: 'ทุกประเภท',
                    items: catalogFacets.resourceTypes,
                    active: selectedFacetResourceType,
                    onSelect: setSelectedFacetResourceType
                  },
                  {
                    key: 'location',
                    title: 'สถานที่จัดเก็บ',
                    allLabel: 'ทุกสถานที่จัดเก็บ',
                    items: catalogFacets.locations,
                    active: selectedFacetStorageLocation,
                    onSelect: setSelectedFacetStorageLocation
                  },
                  {
                    key: 'subject',
                    title: 'หัวเรื่อง',
                    allLabel: 'ทุกหัวเรื่อง',
                    items: catalogFacets.subjects,
                    active: selectedFacetSubject,
                    onSelect: setSelectedFacetSubject
                  },
                  {
                    key: 'author',
                    title: 'ผู้แต่ง',
                    allLabel: 'ทุกผู้แต่ง',
                    items: catalogFacets.authors,
                    active: selectedFacetAuthor,
                    onSelect: setSelectedFacetAuthor
                  },
                  {
                    key: 'publisher',
                    title: 'สำนักพิมพ์',
                    allLabel: 'ทุกสำนักพิมพ์',
                    items: catalogFacets.publishers,
                    active: selectedFacetPublisher,
                    onSelect: setSelectedFacetPublisher
                  },
                  {
                    key: 'language',
                    title: 'ภาษา',
                    allLabel: 'ทุกภาษา',
                    items: catalogFacets.languages,
                    active: selectedFacetLanguage,
                    onSelect: setSelectedFacetLanguage
                  }
                ]
                  .filter(group => group.items.length > 0 || group.active !== 'ALL')
                  .map(group => {
                    const isExpanded = Boolean(expandedCatalogFacets[group.key]);
                    const visibleItems = isExpanded ? group.items.slice(0, 30) : group.items.slice(0, 6);
                    const hasMore = group.items.length > 6;
                    return (
                      <div
                        key={group.key}
                        className="bg-[#f0f4fc] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden"
                      >
                        <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-200 dark:border-slate-700/80 bg-[#e3ecfc] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100">
                          <span className="truncate">{group.title}</span>
                          <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                        </div>
                        <div className="p-2.5 text-xs space-y-1 max-h-64 overflow-y-auto">
                          <button
                            type="button"
                            onClick={() => group.onSelect('ALL')}
                            className={`w-full text-left px-2.5 py-1.5 rounded transition flex items-center justify-between gap-2 cursor-pointer ${
                              group.active === 'ALL'
                                ? 'bg-[#5346e0] text-white font-bold'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                            }`}
                          >
                            <span className="truncate">{group.allLabel}</span>
                            <span
                              className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                                group.active === 'ALL'
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {searchBaseBooks.length.toLocaleString('th-TH')}
                            </span>
                          </button>
                          {visibleItems.map(item => {
                            const isSelected = group.active.toLowerCase() === item.label.toLowerCase();
                            return (
                              <button
                                key={item.label}
                                type="button"
                                onClick={() => group.onSelect(isSelected ? 'ALL' : item.label)}
                                className={`w-full text-left px-2.5 py-1.5 rounded transition flex items-center justify-between gap-2 cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#5346e0] text-white font-bold'
                                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                                }`}
                              >
                                <span className="truncate">{item.label}</span>
                                <span
                                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                                    isSelected
                                      ? 'bg-white/20 text-white'
                                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {item.count.toLocaleString('th-TH')}
                                </span>
                              </button>
                            );
                          })}
                          {hasMore && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCatalogFacets(prev => ({
                                  ...prev,
                                  [group.key]: !isExpanded
                                }))
                              }
                              className="w-full text-left px-2.5 pt-1.5 text-[11px] font-bold text-[#5346e0] dark:text-indigo-300 hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'แสดงน้อยลง' : `+ เพิ่มเติม (${group.items.length - 6})`}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                {/* Facet: ปีพิมพ์ (Dynamic Slider & Min/Max + Matching Year Buckets) */}
                {(catalogYearBounds.hasYears || catalogFacets.pubYears.length > 0) && (
                  <div className="bg-[#f0f4fc] dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-200 dark:border-slate-700/80 bg-[#e3ecfc] dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <span>ปีพิมพ์ (พ.ศ.)</span>
                      <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                    </div>
                    <div className="p-2.5 text-xs space-y-2">
                      {catalogYearBounds.hasYears && (
                        <div className="space-y-2 pb-2 border-b border-slate-200/80 dark:border-slate-700/80">
                          <input
                            type="range"
                            min={catalogYearBounds.min}
                            max={catalogYearBounds.max}
                            value={
                              yearRangeDraft.min && Number.isFinite(parseInt(yearRangeDraft.min, 10))
                                ? Math.max(
                                    catalogYearBounds.min,
                                    Math.min(catalogYearBounds.max, parseInt(yearRangeDraft.min, 10))
                                  )
                                : catalogYearBounds.min
                            }
                            onChange={e =>
                              setYearRangeDraft(prev => ({
                                min: e.target.value,
                                max: prev.max || String(catalogYearBounds.max)
                              }))
                            }
                            className="w-full accent-[#5346e0] cursor-pointer"
                            aria-label="ปีพิมพ์เริ่มต้น"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="number"
                              placeholder={String(catalogYearBounds.min)}
                              value={yearRangeDraft.min}
                              onChange={e => setYearRangeDraft(prev => ({ ...prev, min: e.target.value }))}
                              className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#5346e0]"
                            />
                            <input
                              type="number"
                              placeholder={String(catalogYearBounds.max)}
                              value={yearRangeDraft.max}
                              onChange={e => setYearRangeDraft(prev => ({ ...prev, max: e.target.value }))}
                              className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#5346e0]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const parsedMin = yearRangeDraft.min.trim() ? parseInt(yearRangeDraft.min.trim(), 10) : null;
                              const parsedMax = yearRangeDraft.max.trim() ? parseInt(yearRangeDraft.max.trim(), 10) : null;
                              setSelectedFacetYearRange({
                                min: parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : null,
                                max: parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null
                              });
                              setSelectedFacetPubYear('ALL');
                            }}
                            className="w-full py-1 px-2.5 rounded bg-[#5346e0] hover:bg-indigo-700 text-white font-bold text-[11px] transition cursor-pointer"
                          >
                            กรองช่วงปีพิมพ์
                          </button>
                        </div>
                      )}

                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFacetPubYear('ALL');
                            setSelectedFacetYearRange({ min: null, max: null });
                            setYearRangeDraft({ min: '', max: '' });
                          }}
                          className={`w-full text-left px-2.5 py-1 rounded transition flex items-center justify-between gap-2 cursor-pointer ${
                            selectedFacetPubYear === 'ALL' &&
                            selectedFacetYearRange.min === null &&
                            selectedFacetYearRange.max === null
                              ? 'bg-[#5346e0] text-white font-bold'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                          }`}
                        >
                          <span>ทุกปีพิมพ์</span>
                        </button>
                        {(expandedCatalogFacets.pubYear ? catalogFacets.pubYears.slice(0, 24) : catalogFacets.pubYears.slice(0, 6)).map(yr => {
                          const isSelected = selectedFacetPubYear === yr.label;
                          return (
                            <button
                              key={yr.label}
                              type="button"
                              onClick={() => {
                                setSelectedFacetYearRange({ min: null, max: null });
                                setSelectedFacetPubYear(isSelected ? 'ALL' : yr.label);
                              }}
                              className={`w-full text-left px-2.5 py-1 rounded transition flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#5346e0] text-white font-bold'
                                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/80'
                              }`}
                            >
                              <span>พ.ศ. {yr.label}</span>
                              <span
                                className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {yr.count.toLocaleString('th-TH')}
                              </span>
                            </button>
                          );
                        })}
                        {catalogFacets.pubYears.length > 6 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCatalogFacets(prev => ({
                                ...prev,
                                pubYear: !prev.pubYear
                              }))
                            }
                            className="w-full text-left px-2.5 pt-1 text-[11px] font-bold text-[#5346e0] dark:text-indigo-300 hover:underline cursor-pointer"
                          >
                            {expandedCatalogFacets.pubYear
                              ? 'แสดงน้อยลง'
                              : `+ เพิ่มเติม (${catalogFacets.pubYears.length - 6})`}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>
      )}

      {/* =====================================================================
          VIEW 2: จัดการบรรณานุกรม (adm_manage_bib)
         ===================================================================== */}
      {(activeSubItemId === 'adm_manage_bib' || activeSubItemId === 'adm_back') && selectedBook && (
        <div className="space-y-6 text-xs text-slate-800 dark:text-slate-100">
          {/* Top Section 1: รายการบรรณานุกรม (with Cover Image on Top-Right) */}
          <div>
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 p-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50 font-bold text-slate-800 dark:text-slate-100 rounded-t-lg">
              รายการบรรณานุกรม:
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-b-lg overflow-hidden shadow-2xs flex flex-col lg:flex-row">
              {/* Left Column: Bibliographic Fields */}
              <div className="flex-1 min-w-0 divide-y divide-slate-200 dark:divide-slate-700/80">
                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">ประเภททรัพยากรสารสนเทศ:</div>
                  <div className="sm:col-span-8 font-medium">
                    {resolveResourceTypeWithDdc(selectedBook.resource_type, selectedBook.storage_location || selectedBook.category || '', selectedBook.ddc)}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">หมวดหมู่/สถานที่จัดเก็บ:</div>
                  <div className="sm:col-span-8 font-medium">
                    {resolveStorageLocationWithDdc(selectedBook.storage_location, selectedBook.ddc, selectedBook.category)}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">เลขหมู่:</div>
                  <div className="sm:col-span-8 font-mono font-medium">
                    {selectedBook.call_number || 'ย ป271ดส 2567 ล.1'}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">245 ชื่อเรื่อง :</div>
                  <div className="sm:col-span-8 font-bold text-slate-900 dark:text-slate-100">
                    {selectedBook.title}
                    {selectedBook.subtitle ? ` = ${selectedBook.subtitle}` : ''}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">245 ส่วนแจ้งความรับผิดชอบ :</div>
                  <div className="sm:col-span-8 font-medium">
                    {selectedBook.author_statement || selectedBook.co_authors || 'Park, Song-eui.'}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">100 ผู้แต่ง(บุคคล) :</div>
                  <div className="sm:col-span-8 font-medium space-y-1">
                    {getBookAuthors100(selectedBook).filter(Boolean).length > 0 ? (
                      getBookAuthors100(selectedBook).filter(Boolean).map((auth, idx) => (
                        <div key={`v100_${idx}`}>
                          <button
                            type="button"
                            onClick={() => navigateToSearchByTagValue('author', auth)}
                            title="คลิกเพื่อค้นหารายการหนังสือทั้งหมดของผู้แต่งท่านนี้"
                            className="text-emerald-700 dark:text-emerald-300 underline font-semibold hover:text-emerald-900 dark:hover:text-emerald-200 cursor-pointer text-left"
                          >
                            {idx > 0 ? `คนที่ ${idx + 1}: ` : ''}{auth}
                          </button>
                        </div>
                      ))
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">แสดงใน OPAC:</div>
                  <div className="sm:col-span-8 font-medium flex flex-wrap items-center gap-3">
                    <span className={selectedBook.show_in_opac === false ? 'text-rose-700 dark:text-rose-300 font-bold' : 'text-emerald-700 dark:text-emerald-300 font-bold'}>
                      {selectedBook.show_in_opac === false ? 'ไม่แสดง (ซ่อนจาก OPAC)' : 'ใช่ (แสดงใน OPAC)'}
                    </span>
                    {(selectedBook.is_recommended || recommendedIds.includes(selectedBook.id)) && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-[11px] font-bold">
                        ★ หนังสือแนะนำ
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 p-3 gap-2 bg-teal-50/35 dark:bg-teal-950/20">
                  <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                    538 / 856 ไฟล์และลิงก์ E-book :
                  </div>
                  <div className="sm:col-span-8 font-medium space-y-1">
                    {isLoadingEditEbook ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        กำลังตรวจสอบข้อมูล E-book...
                      </span>
                    ) : editEbookForm.drive_file_id || editEbookForm.tag_856_url.trim() ? (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-600 text-white text-[11px] font-bold">
                            <BookOpen className="w-3 h-3" />
                            พร้อมให้สมาชิกยืมอ่าน E-book ({editEbookForm.loan_days || 7} วัน)
                          </span>
                          {editEbookForm.file_name && (
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                              ไฟล์: {editEbookForm.file_name}
                            </span>
                          )}
                          {editEbookForm.tag_856_url.trim() && (
                            <span className="text-[11px] text-teal-700 dark:text-teal-300 font-semibold">
                              • มีลิงก์ URL (856 $u)
                            </span>
                          )}
                        </div>
                        {editEbookForm.tag_538.trim() && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">538 $a:</span> {editEbookForm.tag_538}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                        <span>ยังไม่ได้แนบไฟล์หรือลิงก์ E-book (จะไม่แสดงปุ่มยืม E-book ในหน้าบ้าน OPAC)</span>
                        <button
                          type="button"
                          onClick={() => onSelectSubItemId('adm_edit_bib')}
                          className="text-teal-700 dark:text-teal-300 underline font-semibold cursor-pointer"
                        >
                          เพิ่ม E-book (Tag 538/856)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column (Top-Right of รายการบรรณานุกรม): ปกหนังสือ 4:5 + หมุนรูปภาพ / ลบภาพออก */}
              <div className="w-full lg:w-56 shrink-0 p-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-700/80 bg-slate-50/40 dark:bg-slate-800/30 flex flex-col items-center justify-start gap-3">
                <div className="w-36 aspect-[4/5] bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg overflow-hidden relative flex items-center justify-center shadow-xs">
                  {selectedBook.cover_image &&
                  selectedBook.cover_image !== '-' &&
                  !String(selectedBook.cover_image).includes('default-cover') &&
                  !failedCoverIds[String(selectedBook.id)] ? (
                    <img
                      src={selectedBook.cover_image}
                      alt={selectedBook.title}
                      className="w-full h-full object-cover"
                      onError={() => {
                        setFailedCoverIds(prev => ({ ...prev, [String(selectedBook.id)]: true }));
                      }}
                    />
                  ) : (
                    <div className="p-3 text-center flex flex-col items-center justify-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <BookOpen className="w-8 h-8 opacity-60" />
                      <span className="text-[11px] font-bold line-clamp-3 leading-tight">{selectedBook.title}</span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 text-xs font-semibold">
                  <button
                    type="button"
                    disabled={
                      isRotatingCover ||
                      !selectedBook.cover_image ||
                      selectedBook.cover_image === '-' ||
                      String(selectedBook.cover_image).includes('default-cover')
                    }
                    onClick={async () => {
                      setIsRotatingCover(true);
                      try {
                        const rotatedDataUrl = await rotateImage90ClockwiseDataUrl(selectedBook.cover_image);
                        const updated = { ...selectedBook, cover_image: rotatedDataUrl };
                        setFailedCoverIds(prev => ({ ...prev, [String(selectedBook.id)]: false }));
                        setSelectedBook(updated);
                        await onEditBook(updated);
                        showNotice('หมุนรูปภาพปก 90° และบันทึกลงฐานข้อมูลเรียบร้อยแล้ว');
                      } catch (err: any) {
                        showNotice(err?.message || 'ไม่สามารถหมุนรูปภาพปกได้ (แหล่งภาพต้นทางไม่อนุญาตให้แก้ไขข้ามโดเมน)');
                      } finally {
                        setIsRotatingCover(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isRotatingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
                    <span>หมุนรูปภาพ</span>
                  </button>
                  <button
                    type="button"
                    disabled={!selectedBook.cover_image || selectedBook.cover_image === '-'}
                    onClick={async () => {
                      const updated = { ...selectedBook, cover_image: '-' };
                      setSelectedBook(updated);
                      await onEditBook(updated);
                      showNotice('ลบภาพปกออกและอัปเดตฐานข้อมูลเรียบร้อยแล้ว');
                    }}
                    className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ลบภาพออก</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: จำนวนเล่ม & Table matching image_15ec280f.png */}
          <div className="flex items-center justify-between font-bold pt-2">
            <div className="text-sm">
              จำนวนเล่ม: <button
                type="button"
                onClick={() => onSelectSubItemId('adm_add_copy')}
                className="text-emerald-700 dark:text-emerald-300 underline hover:text-emerald-900 dark:hover:text-emerald-200 cursor-pointer ml-1"
              >
                เพิ่มรายการตัวเล่ม
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#e8f4f0] dark:bg-emerald-950/35 border-b border-[#d5e8e1] dark:border-emerald-900/50 text-slate-800 dark:text-slate-100 font-bold">
                <tr>
                  <th className="p-2.5 text-center">เปลี่ยนแปลง</th>
                  <th className="p-2.5">รหัสบาร์โค้ด</th>
                  <th className="p-2.5">รายละเอียด</th>
                  <th className="p-2.5">สถานภาพ</th>
                  <th className="p-2.5">สาขาห้องสมุด</th>
                  <th className="p-2.5">เปลี่ยนแปลงล่าสุดเมื่อ</th>
                  <th className="p-2.5">กำหนดส่ง</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(relatedCopies.length > 0 ? relatedCopies : [selectedBook]).map(copy => {
                  const copyBarcode = formatAccessionNo(copy.accession_no) || copy.barcode || '-';
                  const copyStatusDisplay = resolveBiblioStatusDescription(copy.status, localBiblioStatuses);
                  const copyCheckedOut = isCheckedOutStatus(copyStatusDisplay, localBiblioStatuses);
                  const copyAvailable = isAvailableBiblioStatus(copyStatusDisplay, localBiblioStatuses);
                  const resolvedCopyDetail = resolveCopyDetailWithLostFallback(copy);
                  const updatedDisplay = copy.updated_at
                    ? new Date(copy.updated_at).toLocaleString('th-TH', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : '-';
                  return (
                    <tr key={copy.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="p-2.5 text-center">
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditCopyForBook(copy)}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                            title="แก้ไขข้อมูลสำเนา"
                            aria-label="แก้ไขข้อมูลสำเนา"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBook(copy)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer transition"
                            title="ลบสำเนานี้"
                            aria-label="ลบสำเนานี้"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          {copyCheckedOut && (
                            <button
                              type="button"
                              onClick={() => {
                                setReturnBarcodeInput(copyBarcode);
                                onSelectSubItemId('adm_return_book');
                              }}
                              className="px-1.5 py-0.5 bg-indigo-600 text-white rounded text-[10px] hover:bg-indigo-500 cursor-pointer"
                            >
                              สแกนคืน
                            </button>
                          )}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                        {copyBarcode}
                      </td>
                      <td
                        className={`p-2.5 ${
                          resolvedCopyDetail.includes('แจ้งหายโดย')
                            ? 'text-rose-700 dark:text-rose-300 font-medium'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {resolvedCopyDetail || '-'}
                      </td>
                      <td className={`p-2.5 font-bold ${copyCheckedOut ? 'text-amber-700 dark:text-amber-300' : copyAvailable ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                        {copyStatusDisplay}
                      </td>
                      <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-100">
                        {normalizeLibraryBranch(copy.library_branch || branchesOptions[0] || '')}
                      </td>
                      <td className="p-2.5 text-slate-600 dark:text-slate-300 font-mono">
                        {updatedDisplay}
                      </td>
                      <td className="p-2.5 text-slate-500 dark:text-slate-400">{copy.due_date || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Bottom Section 4: รายการบรรณานุกรมอย่างละเอียด (แสดงทุก MARC Tag ที่มีข้อมูล + โยงค้นหาผู้แต่ง/หัวเรื่อง) */}
          <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 p-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50 font-bold text-slate-800 dark:text-slate-100 rounded-t-lg flex items-center justify-between gap-2">
            <span>รายการบรรณานุกรมอย่างละเอียด:</span>
            <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
              คลิกที่ชื่อผู้แต่ง (100/110/700) หรือหัวเรื่อง (650) เพื่อค้นหารายการหนังสือทั้งหมดที่ใช้ร่วมกัน
            </span>
          </div>
          {(() => {
            const cleanDetail = (v: any): string => {
              const s = cleanMarcDataDisplay(v);
              return s && s !== '-' ? s : '';
            };
            const val020 = cleanDetail(selectedBook.isbn) || extractBookMarcTagSubfieldValue(selectedBook, '020', 'a');
            const val022 = cleanDetail(selectedBook.issn_022) || extractBookMarcTagSubfieldValue(selectedBook, '022', 'a');
            const val082a = cleanDetail(selectedBook.ddc) || extractBookMarcTagSubfieldValue(selectedBook, '082', 'a');
            const val082b = cleanDetail(selectedBook.call_sub) || extractBookMarcTagSubfieldValue(selectedBook, '082', 'b');
            const authors100 = getBookAuthors100(selectedBook).map(cleanDetail).filter(Boolean);
            const corp110 = getBookCorporate110(selectedBook).map(cleanDetail).filter(Boolean);
            const val245Title = cleanDetail(selectedBook.title) || extractBookMarcTagSubfieldValue(selectedBook, '245', 'a');
            const val245Sub = cleanDetail(selectedBook.subtitle) || extractBookMarcTagSubfieldValue(selectedBook, '245', 'b');
            const val245Resp = cleanDetail(selectedBook.author_statement) || extractBookMarcTagSubfieldValue(selectedBook, '245', 'c');
            const titles246 = getBookTitles246(selectedBook).map(v => String(v || '').trim()).filter(v => v && v !== '-');
            const val250 = cleanDetail(selectedBook.edition) || extractBookMarcTagSubfieldValue(selectedBook, '250', 'a');
            const val260a = cleanDetail(selectedBook.publication_place) || extractBookMarcTagSubfieldValue(selectedBook, '260', 'a');
            const val260b = cleanDetail(selectedBook.publisher) || extractBookMarcTagSubfieldValue(selectedBook, '260', 'b');
            const val260c = cleanDetail(selectedBook.publication_year) || extractBookMarcTagSubfieldValue(selectedBook, '260', 'c');
            const val300a = cleanDetail(selectedBook.pages) || extractBookMarcTagSubfieldValue(selectedBook, '300', 'a');
            const val300b =
              cleanDetail(selectedBook.illustration) ||
              cleanDetail(selectedBook.illustration_300b) ||
              extractBookMarcTagSubfieldValue(selectedBook, '300', 'b');
            const val300c = cleanDetail(selectedBook.dimensions_300c) || extractBookMarcTagSubfieldValue(selectedBook, '300', 'c');
            const val490 = cleanDetail(selectedBook.series) || extractBookMarcTagSubfieldValue(selectedBook, '490', 'a');
            const val505 =
              cleanDetail(selectedBook.note_contents_505) ||
              cleanDetail(selectedBook['505 Contents']) ||
              extractBookMarcTagSubfieldValue(selectedBook, '505', 'a');
            const val520 =
              cleanDetail(selectedBook.description) ||
              cleanDetail(selectedBook.summary_520) ||
              extractBookMarcTagSubfieldValue(selectedBook, '520', 'a');
            const val541 = cleanDetail(selectedBook.price) || extractBookMarcTagSubfieldValue(selectedBook, '541', 'c') || extractBookMarcTagSubfieldValue(selectedBook, '541', 'a');
            const subjects650 = extractBookSubjects650List(selectedBook);
            const contribs700 = getBookContributors700(selectedBook).map(cleanDetail).filter(Boolean);
            const val856 =
              (selectedBook.cover_image && selectedBook.cover_image !== '-' ? String(selectedBook.cover_image).trim() : '') ||
              (selectedBook.electronic_856 && selectedBook.electronic_856 !== '-' ? String(selectedBook.electronic_856).trim() : '') ||
              extractBookMarcTagSubfieldValue(selectedBook, '856', 'u');
            const val990 = cleanDetail(selectedBook.acquisition_source) || extractBookMarcTagSubfieldValue(selectedBook, '990', 'a');

            const handledDetailTags = new Set([
              '020', '022', '082', '100', '110', '245', '246', '250', '260',
              '300', '490', '505', '520', '541', '650', '700', '856', '990'
            ]);

            const rawMarcRows = Array.isArray(selectedBook.marc_tags) ? selectedBook.marc_tags : [];
            const extraFromBib = Array.isArray(selectedBook.extra_marc_fields) ? selectedBook.extra_marc_fields : [];
            const otherTagRows: Array<{ key: string; tagLabel: string; value: string; sortKey: string }> = [];
            const seenOther = new Set<string>();

            [...rawMarcRows, ...extraFromBib].forEach((t: any, idx: number) => {
              if (!t || !t.tagID) return;
              const rawTag = String(t.tagID).trim();
              const upper = rawTag.toUpperCase();
              const normTag = upper === 'LEADER' ? 'Leader' : (/^\d+$/.test(rawTag) ? rawTag.padStart(3, '0') : rawTag);
              if (handledDetailTags.has(normTag)) return;
              const rawData = String(t.data || '').trim();
              if (!rawData || rawData === '-') return;
              const formattedVal = isMarcControlTag(normTag) ? rawData : cleanMarcDataDisplay(rawData);
              if (!formattedVal || formattedVal === '-') return;
              const dedupeKey = `${normTag}::${formattedVal}`;
              if (seenOther.has(dedupeKey)) return;
              seenOther.add(dedupeKey);
              const explain = getMarcTagExplainText(normTag, rawData);
              otherTagRows.push({
                key: `other_${normTag}_${idx}`,
                tagLabel: `${normTag} ${explain.main} :`,
                value: formattedVal,
                sortKey: normTag === 'Leader' ? '000' : normTag
              });
            });
            otherTagRows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

            const controlOrEarlyTags = otherTagRows.filter(r => r.sortKey < '020');
            const midAndLateOtherTags = otherTagRows.filter(r => r.sortKey >= '020');

            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-b-lg overflow-hidden shadow-2xs divide-y divide-slate-200 dark:divide-slate-700/80">
                {controlOrEarlyTags.map(row => (
                  <div key={row.key} className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">{row.tagLabel}</div>
                    <div className="sm:col-span-8 font-mono text-slate-700 dark:text-slate-200 break-all">{row.value}</div>
                  </div>
                ))}

                {val020 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">020 ISBN ชุดที่ 1 :</div>
                    <div className="sm:col-span-8 font-mono">{val020}</div>
                  </div>
                )}

                {val022 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">022 ISSN :</div>
                    <div className="sm:col-span-8 font-mono">{val022}</div>
                  </div>
                )}

                {(val082a || val082b) && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">082 เลขหมู่ DDC / เลขผู้แต่ง :</div>
                    <div className="sm:col-span-8 font-mono font-semibold text-slate-800 dark:text-slate-100">
                      {[val082a, val082b].filter(Boolean).join(' ')}
                    </div>
                  </div>
                )}

                {authors100.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">100 ผู้แต่ง(บุคคล) :</div>
                    <div className="sm:col-span-8 flex flex-wrap gap-2">
                      {authors100.map((auth, idx) => (
                        <button
                          key={`d100_${idx}`}
                          type="button"
                          onClick={() => navigateToSearchByTagValue('author', auth)}
                          title="คลิกเพื่อค้นหาหนังสือทั้งหมดของผู้แต่งท่านนี้"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 font-semibold underline cursor-pointer transition"
                        >
                          <Search className="w-3 h-3 shrink-0" />
                          <span>{auth}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {corp110.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">110 ชื่อหน่วยงานหลัก ผู้แต่ง(นิติบุคคล) :</div>
                    <div className="sm:col-span-8 flex flex-wrap gap-2">
                      {corp110.map((corp, idx) => (
                        <button
                          key={`d110_${idx}`}
                          type="button"
                          onClick={() => navigateToSearchByTagValue('author', corp)}
                          title="คลิกเพื่อค้นหาหนังสือทั้งหมดของหน่วยงานนี้"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 font-bold underline cursor-pointer transition"
                        >
                          <Search className="w-3 h-3 shrink-0" />
                          <span>{corp}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {val245Title && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">245 ชื่อเรื่อง / ส่วนแจ้งความรับผิดชอบ :</div>
                    <div className="sm:col-span-8 font-medium text-slate-900 dark:text-slate-100">
                      <span className="font-bold">{val245Title}</span>
                      {val245Sub ? ` : ${val245Sub}` : ''}
                      {val245Resp ? ` / ${val245Resp}` : ''}
                    </div>
                  </div>
                )}

                {titles246.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">246 ชื่อเรื่องเพิ่มเติม :</div>
                    <div className="sm:col-span-8 font-medium space-y-1">
                      {titles246.map((t246, idx) => (
                        <div key={`d246_${idx}`}>{cleanMarcDataDisplay(t246)}</div>
                      ))}
                    </div>
                  </div>
                )}

                {val250 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">250 ครั้งที่พิมพ์ :</div>
                    <div className="sm:col-span-8">{val250}</div>
                  </div>
                )}

                {val260a && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $a สถานที่พิมพ์ :</div>
                    <div className="sm:col-span-8">{val260a}</div>
                  </div>
                )}

                {val260b && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $b สำนักพิมพ์ :</div>
                    <div className="sm:col-span-8 font-bold">{val260b}</div>
                  </div>
                )}

                {val260c && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $c ปีที่พิมพ์ :</div>
                    <div className="sm:col-span-8">{val260c}</div>
                  </div>
                )}

                {val300a && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $a จำนวนหน้า :</div>
                    <div className="sm:col-span-8">{val300a}</div>
                  </div>
                )}

                {val300b && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $b ภาพประกอบ :</div>
                    <div className="sm:col-span-8">{val300b}</div>
                  </div>
                )}

                {val300c && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $c ขนาดเล่ม :</div>
                    <div className="sm:col-span-8">{val300c}</div>
                  </div>
                )}

                {val490 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">490 ชื่อชุด / ซีรีส์ :</div>
                    <div className="sm:col-span-8 font-medium">{val490}</div>
                  </div>
                )}

                {val505 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">505 สารบัญเนื้อหาในเล่ม :</div>
                    <div className="sm:col-span-8 whitespace-pre-line text-slate-700 dark:text-slate-200 leading-relaxed">{val505}</div>
                  </div>
                )}

                {val520 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">520 เรื่องย่อ / สาระสังเขป :</div>
                    <div className="sm:col-span-8 whitespace-pre-line text-slate-700 dark:text-slate-200 leading-relaxed">{val520}</div>
                  </div>
                )}

                {val541 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">541 ราคา :</div>
                    <div className="sm:col-span-8 font-bold text-amber-900 dark:text-amber-200">{val541}</div>
                  </div>
                )}

                {subjects650.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                      650 หัวเรื่อง ({subjects650.length}) :
                    </div>
                    <div className="sm:col-span-8 flex flex-wrap gap-2">
                      {subjects650.map((subj, idx) => (
                        <button
                          key={`d650_${idx}`}
                          type="button"
                          onClick={() => navigateToSearchByTagValue('subject', subj)}
                          title="คลิกเพื่อค้นหาหนังสือทั้งหมดที่ใช้หัวเรื่องเดียวกัน"
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 font-semibold underline cursor-pointer transition"
                        >
                          <Tags className="w-3 h-3 shrink-0" />
                          <span>{subj}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {contribs700.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">700 ผู้แต่งร่วม / ผู้แปล / ผู้วาดภาพ :</div>
                    <div className="sm:col-span-8 flex flex-wrap gap-2">
                      {contribs700.map((contrib, idx) => {
                        const parsed = parseAddedEntry700Parts(contrib);
                        const searchName = parsed.name || contrib;
                        return (
                          <button
                            key={`d700_${idx}`}
                            type="button"
                            onClick={() => navigateToSearchByTagValue('author', searchName)}
                            title="คลิกเพื่อค้นหาหนังสือทั้งหมดที่มีผู้แต่งร่วมท่านนี้"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 font-semibold underline cursor-pointer transition"
                          >
                            <Search className="w-3 h-3 shrink-0" />
                            <span>{contrib}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {val856 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">856 $u URL รูปภาพหน้าปก / แหล่งเข้าถึง :</div>
                    <div className="sm:col-span-8 font-mono text-indigo-700 dark:text-indigo-300 break-all">{val856}</div>
                  </div>
                )}

                {val990 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">990 แหล่งที่ได้รับ :</div>
                    <div className="sm:col-span-8 font-semibold text-slate-800 dark:text-slate-100">{val990}</div>
                  </div>
                )}

                {midAndLateOtherTags.map(row => (
                  <div key={row.key} className="grid grid-cols-1 sm:grid-cols-12 p-3">
                    <div className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">{row.tagLabel}</div>
                    <div className="sm:col-span-8 text-slate-800 dark:text-slate-100 break-words">{row.value}</div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* =====================================================================
          VIEW 3: แก้ไขข้อมูลรายการบรรณานุกรม (adm_edit_bib) - Exact Match to PDF
         ===================================================================== */}
      {activeSubItemId === 'adm_edit_bib' && selectedBook && (() => {
        const edit100List = getBookAuthors100(selectedBook);
        const edit110List = getBookCorporate110(selectedBook);
        const edit246List = getBookTitles246(selectedBook);
        const edit650List = getBookSubjects650(selectedBook);
        const edit700List = getBookContributors700(selectedBook);
        const editExtraMarcFields = getBookExtraMarcFields(selectedBook);

        const edit022Val =
          selectedBook.issn_022 !== undefined
            ? (selectedBook.issn_022 === '-' ? '' : selectedBook.issn_022 || '')
            : extractBookMarcTagSubfieldValue(selectedBook, '022', 'a');
        const edit260aVal =
          selectedBook.publication_place !== undefined
            ? (selectedBook.publication_place === '-' ? '' : selectedBook.publication_place || '')
            : (extractBookMarcTagSubfieldValue(selectedBook, '260', 'a') || 'กรุงเทพฯ');
        const edit300aVal =
          selectedBook.pages !== undefined
            ? (selectedBook.pages === '-' ? '' : selectedBook.pages || '')
            : extractBookMarcTagSubfieldValue(selectedBook, '300', 'a');
        const edit300bVal =
          selectedBook.illustration !== undefined
            ? (selectedBook.illustration === '-' ? '' : selectedBook.illustration || '')
            : selectedBook.illustration_300b !== undefined
              ? (selectedBook.illustration_300b === '-' ? '' : selectedBook.illustration_300b || '')
              : extractBookMarcTagSubfieldValue(selectedBook, '300', 'b');
        const edit300cVal =
          selectedBook.dimensions_300c !== undefined
            ? (selectedBook.dimensions_300c === '-' ? '' : selectedBook.dimensions_300c || '')
            : extractBookMarcTagSubfieldValue(selectedBook, '300', 'c');
        const edit490Val =
          selectedBook.series !== undefined
            ? (selectedBook.series === '-' ? '' : selectedBook.series || '')
            : extractBookMarcTagSubfieldValue(selectedBook, '490', 'a');
        const edit505Val =
          selectedBook.note_contents_505 !== undefined
            ? (selectedBook.note_contents_505 === '-' ? '' : selectedBook.note_contents_505 || '')
            : selectedBook['505 Contents'] !== undefined
              ? (selectedBook['505 Contents'] === '-' ? '' : selectedBook['505 Contents'] || '')
              : extractBookMarcTagSubfieldValue(selectedBook, '505', 'a');
        const edit520Val =
          selectedBook.description !== undefined
            ? (selectedBook.description === '-' ? '' : selectedBook.description || '')
            : selectedBook.summary_520 !== undefined
              ? (selectedBook.summary_520 === '-' ? '' : selectedBook.summary_520 || '')
              : extractBookMarcTagSubfieldValue(selectedBook, '520', 'a');

        const updateEditSubjects650 = (nextList: string[]) => {
          const clean = nextList.map(s => String(s || '').trim()).filter(s => s && s !== '-');
          setSelectedBook({
            ...selectedBook,
            subjects_650: nextList,
            subject: nextList[0] ?? '',
            subject_2: nextList[1] ?? '',
            subject_3: nextList[2] ?? '',
            subject_650_4: nextList[3] ?? '',
            subject_650_5: nextList[4] ?? '',
            extraSubjects: clean.slice(5),
            all650Subjects: clean
          });
        };

        const isEditRecommended =
          selectedBook.is_recommended !== undefined
            ? Boolean(selectedBook.is_recommended)
            : recommendedIds.includes(selectedBook.id);
        const isEditShowInOpac = selectedBook.show_in_opac !== false;

        return (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-6 shadow-2xs space-y-5 text-xs text-slate-800 dark:text-slate-100">
          <p className="text-xs font-bold text-[#204080] dark:text-blue-300">เครื่องหมาย * บังคับใส่ข้อมูล.</p>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700/80 pb-2">
            Edit รายการบรรณานุกรม:
          </h2>

          <form
            onSubmit={async e => {
              e.preventDefault();
              const explicitLoc = String(selectedBook.storage_location || '').trim();
              const resolvedLoc = explicitLoc && explicitLoc !== '-'
                ? normalizeStorageLocation(explicitLoc)
                : resolveStorageLocationWithDdc(selectedBook.storage_location, selectedBook.ddc, selectedBook.category);
              const explicitRt = String(selectedBook.resource_type || '').trim();
              const resolvedRt = explicitRt && explicitRt !== '-'
                ? normalizeResourceType(explicitRt)
                : resolveResourceTypeWithDdc(selectedBook.resource_type, resolvedLoc, selectedBook.ddc);

              const clean100s = edit100List.map(s => String(s || '').trim()).filter(s => s && s !== '-');
              const clean110s = edit110List.map(s => String(s || '').trim()).filter(s => s && s !== '-');
              const clean246s = edit246List.map(s => String(s || '').trim()).filter(s => s && s !== '-');
              const clean650s = edit650List.map(s => String(s || '').trim()).filter(s => s && s !== '-' && s !== 'ทั่วไป');
              const clean700s = edit700List.map(s => String(s || '').trim()).filter(s => s && s !== '-');
              const cleanExtraFields = editExtraMarcFields
                .filter(f => f.tagID.trim() && f.data.trim())
                .map(f => ({
                  tagID: f.tagID.trim().padStart(3, '0'),
                  indc1: f.indc1 || '',
                  indc2: f.indc2 || '',
                  data: f.data.trim()
                }));

              const primary100 = clean100s[0] || selectedBook.author || '';
              const primary110 = clean110s[0] || selectedBook.author_corporate || '';
              const joined700 = clean700s.join(' ; ');
              const acqSource = String(selectedBook.acquisition_source || '').trim() || 'สั่งซื้อ';

              const final022 = edit022Val.trim();
              const final260a = edit260aVal.trim() || 'กรุงเทพฯ';
              const final300a = edit300aVal.trim();
              const final300b = edit300bVal.trim();
              const final300c = edit300cVal.trim();
              const final490 = edit490Val.trim();
              const final505 = edit505Val.trim();
              const final520 = edit520Val.trim();

              const generatedMarc = generateMarcTagsFromRecord({
                id: selectedBook.id,
                date: selectedBook.date_added || new Date().toLocaleDateString('th-TH'),
                col1: '1',
                accession_no: formatAccessionNo(selectedBook.accession_no || selectedBook.barcode) || '',
                isbn: selectedBook.isbn || '-',
                issn_022: final022 || '-',
                author_personal: primary100 || '-',
                author_corporate: primary110 || '-',
                authors_100: clean100s,
                corporate_110: clean110s,
                title_245a: selectedBook.title || '-',
                title_245b: clean246s[0] || selectedBook.subtitle || '-',
                titles_246: clean246s,
                responsibility_245c: selectedBook.author_statement || primary100 || primary110 || '-',
                ddc_082a: selectedBook.ddc || '000',
                cutter_082b: selectedBook.call_sub || '-',
                pub_place: final260a,
                publisher: selectedBook.publisher || '-',
                pub_year: selectedBook.publication_year || '-',
                pages_300a: final300a || '-',
                illustration_300b: final300b || '-',
                dimensions_300c: final300c || '-',
                subject_650a: clean650s[0] || '-',
                subject_650_2: clean650s[1] || '-',
                subject_650_3: clean650s[2] || '-',
                subject_650_4: clean650s[3] || '-',
                subject_650_5: clean650s[4] || '-',
                extraSubjects: clean650s.slice(5),
                copies: selectedBook.copies || '1',
                note_contents_505: final505 || '-',
                summary_520: final520 || '-',
                edition_250: selectedBook.edition || '-',
                price_541: selectedBook.price || '-',
                series_490: final490 || '-',
                added_entry_700: joined700 || '-',
                contributors_700: clean700s,
                acquisition_source: acqSource,
                system_details_538: editEbookForm.tag_538.trim() || '-',
                electronic_856: selectedBook.cover_image || '-',
                ebook_label_856:
                  editEbookForm.drive_file_id || editEbookForm.tag_856_url.trim()
                    ? editEbookForm.tag_856_label.trim() || 'ยืมอ่าน E-book ผ่านระบบห้องสมุด'
                    : '-',
                ebook_file_name: editEbookForm.file_name.trim() || '-',
                cover_image: selectedBook.cover_image || '',
                extra_marc_fields: cleanExtraFields,
                col2: selectedBook.library_branch || '',
                source_type: resolvedRt,
                col3: resolvedRt,
                storage_location: resolvedLoc,
                status: selectedBook.status || 'อยู่บนชั้น'
              });

              const bookToSave = {
                ...selectedBook,
                issn_022: final022,
                author: primary100 || selectedBook.author || 'ไม่ระบุผู้แต่ง',
                authors_100: clean100s,
                author_corporate: primary110,
                corporate_110: clean110s,
                subtitle: clean246s[0] || selectedBook.subtitle || '',
                titles_246: clean246s,
                publication_place: final260a,
                pages: final300a,
                illustration: final300b,
                illustration_300b: final300b,
                dimensions_300c: final300c,
                series: final490,
                note_contents_505: final505,
                '505 Contents': final505,
                description: final520,
                summary_520: final520,
                system_details_538: editEbookForm.tag_538.trim(),
                subject: clean650s[0] || '',
                subject_2: clean650s[1] || '',
                subject_3: clean650s[2] || '',
                subject_650_4: clean650s[3] || '',
                subject_650_5: clean650s[4] || '',
                extraSubjects: clean650s.slice(5),
                all650Subjects: clean650s,
                subjects_650: clean650s,
                added_entry_700: joined700,
                co_authors: joined700,
                contributors_700: clean700s,
                acquisition_source: acqSource,
                show_in_opac: isEditShowInOpac,
                is_recommended: isEditRecommended,
                extra_marc_fields: cleanExtraFields,
                marc_tags: generatedMarc,
                resource_type: resolvedRt,
                storage_location: resolvedLoc,
                category: resolvedLoc
              };
              setSelectedBook(bookToSave);
              await onEditBook(bookToSave);
              await persistEbookMetadataForBook(bookToSave.id, editEbookForm, editEbookHadSavedRecord);

              const nextRecIds = isEditRecommended
                ? Array.from(new Set([bookToSave.id, ...recommendedIds]))
                : recommendedIds.filter(id => id !== bookToSave.id);
              setRecommendedIds(nextRecIds);
              void syncRecommendedIdsToServer(nextRecIds);
              loadAuthorityDbRows(true);

              showNotice(`บันทึกการแก้ไขรายการบรรณานุกรม "${bookToSave.title}" ลงฐานข้อมูลและ MARC 21 เรียบร้อยแล้ว`);
              onSelectSubItemId('adm_manage_bib');
            }}
            onClick={() => {
              if (openInlineSuggestionField) setOpenInlineSuggestionField(null);
            }}
            className="space-y-4 max-w-6xl"
          >
            {/* Top Core Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3">
              <label className="sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200">ประเภททรัพยากรสารสนเทศ:</label>
              <div className="sm:col-span-9">
                <select
                  value={resolveResourceTypeWithDdc(selectedBook.resource_type, selectedBook.storage_location || selectedBook.category || '', selectedBook.ddc) || resourceTypesList[0]}
                  onChange={e => setSelectedBook({ ...selectedBook, resource_type: e.target.value })}
                  className="w-72 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900 font-medium"
                >
                  {resourceTypesList.map(rt => (
                    <option key={rt} value={rt}>{rt}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3">
              <label className="sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200">สถานที่จัดเก็บ:</label>
              <div className="sm:col-span-9">
                <select
                  value={resolveStorageLocationWithDdc(selectedBook.storage_location, selectedBook.ddc, selectedBook.category) || storageLocationsList[0]}
                  onChange={e => {
                    const nextLoc = normalizeStorageLocation(e.target.value);
                    const autoRt = normalizeResourceType(getAutoResourceTypeForStorageLocation(nextLoc, selectedBook.ddc));
                    setSelectedBook({
                      ...selectedBook,
                      storage_location: nextLoc,
                      category: nextLoc,
                      resource_type: autoRt
                    });
                  }}
                  className="w-96 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900 font-medium"
                >
                  {storageLocationsList.map(loc => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-3">
              <label className="sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200 pt-1">เลขเรียกหนังสือ:</label>
              <div className="sm:col-span-9 space-y-2">
                <div className="flex items-center gap-3">
                  <span className="w-48 text-[11px] text-slate-600 dark:text-slate-300">082 เลขหมู่ระบบทศนิยมดิวอี้</span>
                  <input
                    type="text"
                    value={selectedBook.ddc || ''}
                    onChange={e => {
                      const newDdc = e.target.value;
                      const cutter = selectedBook.call_sub || '';
                      const updatedCall = newDdc && cutter ? `${newDdc} ${cutter}` : (newDdc || cutter || selectedBook.call_number);
                      const autoRt = getAutoResourceTypeForDdc(newDdc);
                      const autoLoc = getAutoStorageLocationForDdc(newDdc);
                      setSelectedBook({
                        ...selectedBook,
                        ddc: newDdc,
                        call_number: updatedCall,
                        ...(autoRt ? { resource_type: autoRt } : {}),
                        ...(autoLoc ? { storage_location: autoLoc, category: autoLoc } : {})
                      });
                    }}
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-48 text-[11px] text-slate-600 dark:text-slate-300">082 เลขผู้แต่ง</span>
                  <input
                    type="text"
                    value={selectedBook.call_sub || ''}
                    onChange={e => {
                      const newCutter = e.target.value;
                      setSelectedBook({
                        ...selectedBook,
                        call_sub: newCutter,
                        call_number: `${selectedBook.ddc || ''} ${newCutter}`.trim()
                      });
                    }}
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-48 text-[11px] text-slate-600 dark:text-slate-300">082 ปีที่พิมพ์</span>
                  <input
                    type="text"
                    value={selectedBook.publication_year || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, publication_year: e.target.value })}
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3">
              <div className="sm:col-span-3" />
              <div className="sm:col-span-9 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const smart = computeSmartCutterFromFields({
                      author: edit100List[0] || selectedBook.author || '',
                      author_corporate: edit110List[0] || selectedBook.author_corporate || '',
                      title: selectedBook.title || '',
                      publication_year: selectedBook.publication_year || '',
                      ddc: selectedBook.ddc || ''
                    });
                    const cutter = smart.cutter || generateThaiCutter(selectedBook.author || '', selectedBook.title || '');
                    setSelectedBook({
                      ...selectedBook,
                      call_sub: cutter,
                      call_number: `${selectedBook.ddc || '000'} ${cutter}`.trim()
                    });
                    showNotice(
                      smart.isFromSystem
                        ? `สร้างเลขประจำหนังสือ "${cutter}" (อ้างอิงเลขผู้แต่งในระบบ) เรียบร้อย`
                        : `สร้างเลขประจำหนังสือ "${cutter}" เรียบร้อย`
                    );
                  }}
                  className="px-3 py-1 bg-[#d9534f] hover:bg-[#c9302c] text-white font-bold rounded text-[11px] shadow-2xs cursor-pointer"
                >
                  สร้างเลขประจำหนังสือจาก (100/110 ผู้แต่ง, 245 ชื่อเรื่อง, 260 ปีพิมพ์)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openAuthorityControlModal(
                      'cutter',
                      'edit',
                      selectedBook.call_sub || selectedBook.author || selectedBook.title || ''
                    )
                  }
                  className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-[10px] shadow-2xs cursor-pointer"
                >
                  การควบคุมรายการหลักฐาน • ตรวจสอบ
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 pt-1">
              <label className="sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200">แสดงใน OPAC:</label>
              <div className="sm:col-span-9 flex items-center gap-2">
                <input
                  id="edit_show_in_opac"
                  type="checkbox"
                  checked={isEditShowInOpac}
                  onChange={e => setSelectedBook({ ...selectedBook, show_in_opac: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded cursor-pointer"
                />
                <label htmlFor="edit_show_in_opac" className="text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  {isEditShowInOpac ? 'แสดงรายการหนังสือนี้ในหน้าสืบค้น OPAC' : 'ซ่อนจากหน้าสืบค้น OPAC'}
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3">
              <label className="sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200">เพิ่มในหนังสือแนะนำ:</label>
              <div className="sm:col-span-9 flex items-center gap-2">
                <input
                  id="edit_is_recommended"
                  type="checkbox"
                  checked={isEditRecommended}
                  onChange={e => setSelectedBook({ ...selectedBook, is_recommended: e.target.checked })}
                  className="w-4 h-4 text-amber-600 dark:text-amber-400 rounded cursor-pointer"
                />
                <label htmlFor="edit_is_recommended" className="text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  {isEditRecommended ? '★ แสดงเป็นหนังสือแนะนำประจำห้องสมุด' : 'ตั้งเป็นหนังสือแนะนำ'}
                </label>
              </div>
            </div>

            {/* MARC Section Header */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#00008b] dark:text-indigo-300">
                ส่วนการลงรายการ Marc: <span className="text-slate-700 dark:text-slate-200 font-semibold">ฟิลด์ MARC 21</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  loadUsmarcSchema();
                  setUsmarcPickerModal(prev => ({ ...prev, isOpen: true, targetMode: 'edit', search: '' }));
                }}
                className="px-3 py-1 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                เพิ่มฟิลด์ MARC 21 เพิ่มเติม (เขตข้อมูล MARC)
              </button>
            </div>

            {/* MARC Form Rows */}
            <div className="space-y-3 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">020 ISBN ชุดที่ 1 :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.isbn || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, isbn: e.target.value })}
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">022 ISSN :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={edit022Val}
                    onChange={e => setSelectedBook({ ...selectedBook, issn_022: e.target.value })}
                    placeholder="เช่น 0123-4567"
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                  />
                </div>
              </div>

              {/* 100 Repeatable Personal Authors */}
              <div className="space-y-2">
                {edit100List.map((authVal, idx) => (
                  <div key={`edit100_${idx}`} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2" onClick={e => e.stopPropagation()}>
                    <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                      100 ผู้แต่ง(บุคคล) คนที่ {idx + 1} :
                    </label>
                    <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={authVal}
                        onChange={e => {
                          const next = [...edit100List];
                          next[idx] = e.target.value;
                          setSelectedBook({ ...selectedBook, authors_100: next, author: next[0] || '' });
                        }}
                        className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                      />
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">การควบคุมรายการหลักฐาน</span>
                      <button
                        type="button"
                        onClick={() => openAuthorityControlModal('author_100', 'edit', authVal || '', undefined, idx)}
                        className="px-3 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                      >
                        ตรวจสอบ
                      </button>
                      {idx === 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedBook({ ...selectedBook, authors_100: [...edit100List, ''] })}
                          title="เพิ่มผู้แต่ง(บุคคล) คนถัดไป"
                          className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = edit100List.filter((_, i) => i !== idx);
                            setSelectedBook({ ...selectedBook, authors_100: next, author: next[0] || '' });
                          }}
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* 110 Repeatable Corporate Authors */}
              <div className="space-y-2">
                {edit110List.map((corpVal, idx) => (
                  <div key={`edit110_${idx}`} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2" onClick={e => e.stopPropagation()}>
                    <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                      110 ชื่อหน่วยงานหลัก ผู้แต่ง(นิติบุคคล) ที่ {idx + 1} :
                    </label>
                    <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={corpVal}
                        onChange={e => {
                          const next = [...edit110List];
                          next[idx] = e.target.value;
                          setSelectedBook({ ...selectedBook, corporate_110: next, author_corporate: next[0] || '' });
                        }}
                        className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                      />
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">การควบคุมรายการหลักฐาน</span>
                      <button
                        type="button"
                        onClick={() => openAuthorityControlModal('author_110', 'edit', corpVal || '', undefined, idx)}
                        className="px-3 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                      >
                        ตรวจสอบ
                      </button>
                      {idx === 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedBook({ ...selectedBook, corporate_110: [...edit110List, ''] })}
                          title="เพิ่มผู้แต่ง(นิติบุคคล) ที่ถัดไป"
                          className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = edit110List.filter((_, i) => i !== idx);
                            setSelectedBook({ ...selectedBook, corporate_110: next, author_corporate: next[0] || '' });
                          }}
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">245 ชื่อเรื่อง :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.title || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, title: e.target.value })}
                    className="w-[450px] max-w-full px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">245 ส่วนแจ้งความรับผิดชอบ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.author_statement || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, author_statement: e.target.value })}
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              {/* 246 Repeatable Alt Titles */}
              <div className="space-y-2">
                {edit246List.map((t246Val, idx) => (
                  <div key={`edit246_${idx}`} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                    <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                      246 ชื่อเรื่องเพิ่มเติมที่ {idx + 1} :
                    </label>
                    <div className="sm:col-span-8 flex items-center gap-2">
                      <input
                        type="text"
                        value={t246Val}
                        onChange={e => {
                          const next = [...edit246List];
                          next[idx] = e.target.value;
                          setSelectedBook({ ...selectedBook, titles_246: next, subtitle: next[0] || '' });
                        }}
                        placeholder="$aTitle :$bSubtitle."
                        className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                      />
                      {idx === 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedBook({ ...selectedBook, titles_246: [...edit246List, ''] })}
                          title="เพิ่มชื่อเรื่องเพิ่มเติม 246"
                          className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = edit246List.filter((_, i) => i !== idx);
                            setSelectedBook({ ...selectedBook, titles_246: next, subtitle: next[0] || '' });
                          }}
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">250 ครั้งที่พิมพ์ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.edition || 'พิมพ์ครั้งที่ 1'}
                    onChange={e => setSelectedBook({ ...selectedBook, edition: e.target.value })}
                    className="w-52 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $a สถานที่พิมพ์ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={edit260aVal}
                    onChange={e => setSelectedBook({ ...selectedBook, publication_place: e.target.value })}
                    placeholder="เช่น กรุงเทพฯ"
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $b สำนักพิมพ์ :</label>
                <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={selectedBook.publisher || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, publisher: e.target.value })}
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">การควบคุมรายการหลักฐาน</span>
                  <button
                    type="button"
                    onClick={() => openAuthorityControlModal('publisher_260b', 'edit', selectedBook.publisher || '')}
                    className="px-3 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                  >
                    ตรวจสอบ
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">260 $c ปีที่พิมพ์ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.publication_year || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, publication_year: e.target.value })}
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $a จำนวนหน้า :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={edit300aVal}
                    onChange={e => setSelectedBook({ ...selectedBook, pages: e.target.value })}
                    placeholder="เช่น 240 หน้า"
                    className="w-52 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $b ภาพประกอบ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={edit300bVal}
                    onChange={e =>
                      setSelectedBook({ ...selectedBook, illustration: e.target.value, illustration_300b: e.target.value })
                    }
                    placeholder="เช่น ภาพประกอบ, ภาพสี"
                    className="w-52 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">300 $c ขนาดเล่ม :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={edit300cVal}
                    onChange={e => setSelectedBook({ ...selectedBook, dimensions_300c: e.target.value })}
                    placeholder="เช่น 21 ซม."
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">490 ชื่อชุด / ซีรีส์ :</label>
                <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={edit490Val}
                    onChange={e => setSelectedBook({ ...selectedBook, series: e.target.value })}
                    placeholder="ชื่อชุด / ซีรีส์"
                    className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">การควบคุมรายการหลักฐาน</span>
                  <button
                    type="button"
                    onClick={() => openAuthorityControlModal('series_490', 'edit', edit490Val || '')}
                    className="px-3 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                  >
                    ตรวจสอบ
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200 pt-1">505 สารบัญเนื้อหาในเล่ม :</label>
                <div className="sm:col-span-8">
                  <textarea
                    rows={3}
                    value={edit505Val}
                    onChange={e =>
                      setSelectedBook({
                        ...selectedBook,
                        note_contents_505: e.target.value,
                        '505 Contents': e.target.value,
                      })
                    }
                    placeholder="เช่น บทที่ 1 ... -- บทที่ 2 ... -- บทที่ 3 ..."
                    className="w-[450px] max-w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs leading-relaxed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200 pt-1">520 เรื่องย่อ / สาระสังเขป :</label>
                <div className="sm:col-span-8">
                  <textarea
                    rows={3}
                    value={edit520Val}
                    onChange={e =>
                      setSelectedBook({ ...selectedBook, description: e.target.value, summary_520: e.target.value })
                    }
                    placeholder="เรื่องย่อ / สาระสังเขปของหนังสือ..."
                    className="w-[450px] max-w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs leading-relaxed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">541 ราคา :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={selectedBook.price || ''}
                    onChange={e => setSelectedBook({ ...selectedBook, price: e.target.value })}
                    className="w-40 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-bold"
                  />
                </div>
              </div>

              {/* 650 Repeatable Subject Headings (ทุกหัวเรื่องที่มีข้อมูล) */}
              <div className="space-y-2">
                {edit650List.map((subjVal, idx) => (
                  <div key={`edit650_${idx}`} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2" onClick={e => e.stopPropagation()}>
                    <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                      650 หัวเรื่องทั่วไป {idx + 1} :
                    </label>
                    <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={subjVal}
                        onChange={e => {
                          const next = [...edit650List];
                          next[idx] = e.target.value;
                          updateEditSubjects650(next);
                        }}
                        placeholder={`หัวเรื่องที่ ${idx + 1}`}
                        className="w-72 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                      />
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">การควบคุมรายการหลักฐาน</span>
                      <button
                        type="button"
                        onClick={() => openAuthorityControlModal('subject_650', 'edit', subjVal || '', `edit_${idx}`, idx)}
                        className="px-3 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                      >
                        ตรวจสอบ
                      </button>
                      {idx === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateEditSubjects650([...edit650List, ''])}
                          title="เพิ่มหัวเรื่อง 650"
                          className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const next = edit650List.filter((_, i) => i !== idx);
                            updateEditSubjects650(next.length > 0 ? next : ['']);
                          }}
                          title="ลบหัวเรื่องนี้"
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* 700 Repeatable Added Entries */}
              <div className="space-y-2">
                {edit700List.map((contribVal, idx) => {
                  const p700 = parseAddedEntry700Parts(contribVal || '');
                  return (
                    <div key={`edit700_${idx}`} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2" onClick={e => e.stopPropagation()}>
                      <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">
                        700 ผู้แต่งร่วม คนที่ {idx + 1} :
                      </label>
                      <div className="sm:col-span-8 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={p700.name}
                          onChange={e => {
                            const next = [...edit700List];
                            next[idx] = formatAddedEntry700(e.target.value, p700.role);
                            const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                            setSelectedBook({ ...selectedBook, contributors_700: next, added_entry_700: joined, co_authors: joined });
                          }}
                          placeholder="ชื่อผู้แปล / ผู้วาดภาพ / ผู้แต่งร่วม"
                          className="w-52 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                        />
                        <select
                          value={p700.role}
                          onChange={e => {
                            const next = [...edit700List];
                            next[idx] = attachRoleToAddedEntry700(contribVal || p700.name, e.target.value);
                            const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                            setSelectedBook({ ...selectedBook, contributors_700: next, added_entry_700: joined, co_authors: joined });
                          }}
                          className="px-2 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900"
                        >
                          <option value="">-- บทบาท --</option>
                          {STANDARD_700_ROLES_LIST.map(r => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => openAuthorityControlModal('contributor_700', 'edit', contribVal || '', undefined, idx)}
                          className="px-2.5 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[11px] font-bold rounded-full shadow-2xs cursor-pointer"
                        >
                          ตรวจสอบ
                        </button>
                        {idx === 0 ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBook({ ...selectedBook, contributors_700: [...edit700List, ''] })}
                            title="เพิ่มผู้แต่งร่วม 700"
                            className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const next = edit700List.filter((_, i) => i !== idx);
                              const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                              setSelectedBook({ ...selectedBook, contributors_700: next, added_entry_700: joined, co_authors: joined });
                            }}
                            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 856 $u URL รูปภาพหน้าปก + ดึงปกหนังสือจริงด้วย AI */}
              <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2 pt-1">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200 pt-1">856 $u URL รูปภาพหน้าปก :</label>
                <div className="sm:col-span-8 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={selectedBook.cover_image && selectedBook.cover_image !== '-' ? selectedBook.cover_image : ''}
                      onChange={e => setSelectedBook({ ...selectedBook, cover_image: e.target.value, electronic_856: e.target.value })}
                      placeholder="วางลิงก์รูปภาพ (.jpg, .png, .webp) หรือกดปุ่มดึงปกด้วย AI"
                      className="w-72 sm:w-80 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={isFetchingBibCover}
                      onClick={() => handleFetchAiCoverForBibForm('edit')}
                      className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {isFetchingBibCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      ดึงปกหนังสือจริงด้วย AI
                    </button>
                    {selectedBook.cover_image && selectedBook.cover_image !== '-' && (
                      <button
                        type="button"
                        onClick={() => setSelectedBook({ ...selectedBook, cover_image: '', electronic_856: '' })}
                        className="px-2 py-1 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 rounded text-[11px] font-bold cursor-pointer"
                      >
                        ล้างรูป
                      </button>
                    )}
                  </div>
                  {selectedBook.cover_image && selectedBook.cover_image !== '-' && (
                    <img
                      key={selectedBook.cover_image}
                      src={selectedBook.cover_image}
                      alt="ตัวอย่างปกหนังสือ"
                      referrerPolicy="no-referrer"
                      className="w-16 h-22 object-cover rounded border border-slate-300 dark:border-slate-600 shadow-2xs"
                      onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                  )}
                </div>
              </div>

              {/* 538 & 856 E-book URL / Google Drive File Upload */}
              <div className="pt-2">
                <EbookMarcSection
                  variant="edit"
                  value={editEbookForm}
                  onChange={setEditEbookForm}
                  isLoadingExisting={isLoadingEditEbook}
                  onNotice={showNotice}
                />
              </div>

              {/* 990 แหล่งที่ได้รับ */}
              <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">990 แหล่งที่ได้รับ :</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    list="acquisition_source_list"
                    value={selectedBook.acquisition_source ?? 'สั่งซื้อ'}
                    onChange={e => setSelectedBook({ ...selectedBook, acquisition_source: e.target.value })}
                    placeholder="เช่น สั่งซื้อ, บริจาค, แลกเปลี่ยน"
                    className="w-48 px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded text-xs"
                  />
                  <datalist id="acquisition_source_list">
                    <option value="สั่งซื้อ" />
                    <option value="บริจาค" />
                    <option value="แลกเปลี่ยน" />
                    <option value="จัดทำเอง" />
                    <option value="สมนาคุณ" />
                    <option value="งบประมาณโรงเรียน" />
                  </datalist>
                </div>
              </div>

              {/* ฟิลด์ MARC 21 เพิ่มเติม (USMARC) */}
              {editExtraMarcFields.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                  <div className="font-bold text-indigo-800 dark:text-indigo-300 text-xs">ฟิลด์ MARC 21 เพิ่มเติม (USMARC):</div>
                  {editExtraMarcFields.map((ef, idx) => (
                    <div key={ef.id || idx} className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/60 p-2 rounded border border-slate-200 dark:border-slate-700/80">
                      <input
                        type="text"
                        maxLength={3}
                        value={ef.tagID}
                        onChange={e => {
                          const next = [...editExtraMarcFields];
                          next[idx] = { ...ef, tagID: e.target.value };
                          setSelectedBook({ ...selectedBook, extra_marc_fields: next });
                        }}
                        className="w-14 px-2 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono font-bold text-indigo-700 dark:text-indigo-300 text-center"
                        placeholder="Tag"
                      />
                      <input
                        type="text"
                        maxLength={1}
                        value={ef.indc1}
                        onChange={e => {
                          const next = [...editExtraMarcFields];
                          next[idx] = { ...ef, indc1: e.target.value };
                          setSelectedBook({ ...selectedBook, extra_marc_fields: next });
                        }}
                        className="w-10 px-1.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-center"
                        placeholder="I1"
                      />
                      <input
                        type="text"
                        maxLength={1}
                        value={ef.indc2}
                        onChange={e => {
                          const next = [...editExtraMarcFields];
                          next[idx] = { ...ef, indc2: e.target.value };
                          setSelectedBook({ ...selectedBook, extra_marc_fields: next });
                        }}
                        className="w-10 px-1.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-center"
                        placeholder="I2"
                      />
                      <input
                        type="text"
                        value={ef.data}
                        onChange={e => {
                          const next = [...editExtraMarcFields];
                          next[idx] = { ...ef, data: e.target.value };
                          setSelectedBook({ ...selectedBook, extra_marc_fields: next });
                        }}
                        className="flex-1 min-w-[200px] px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono"
                        placeholder="$a ข้อมูลฟิลด์ย่อย..."
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = editExtraMarcFields.filter((_, i) => i !== idx);
                          setSelectedBook({ ...selectedBook, extra_marc_fields: next });
                        }}
                        className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Bottom Form Actions */}
            <div className="flex items-center gap-3 pt-5 border-t border-slate-200 dark:border-slate-700/80">
              <button
                type="submit"
                className="px-6 py-1.5 bg-[#d9534f] hover:bg-[#c9302c] text-white font-bold text-xs rounded shadow-xs cursor-pointer"
              >
                บันทึก
              </button>
              <button
                type="button"
                onClick={() => onSelectSubItemId('adm_manage_bib')}
                className="px-6 py-1.5 bg-[#d9534f] hover:bg-[#c9302c] text-white font-bold text-xs rounded shadow-xs cursor-pointer"
              >
                ยกเลิก
              </button>
            </div>
          </form>
        </div>
        );
      })()}

      {/* VIEW: แก้ไขระเบียน MARC (adm_edit_marc) */}
      {activeSubItemId === 'adm_edit_marc' && selectedBook && (() => {
        const cleanCardPart = (s: any) =>
          String(s || '')
            .replace(/[\s\/:;=,]+$/, '')
            .replace(/^[\s\/:;=,]+/, '')
            .replace(/\.+$/, '')
            .trim();
        const stripSubsCard = (s: string) =>
          String(s || '')
            .replace(/^\s*[\u001f\$][a-z0-9]\s*/i, '')
            .replace(/\s*[\u001f\$][a-z0-9]\s*/gi, ' ')
            .trim();
        const findFirstRow = (tagId: string) =>
          editMarcRows.find(r => String(r.tagID || '').trim().padStart(3, '0') === tagId);

        const r020 = findFirstRow('020');
        const r082 = findFirstRow('082');
        const r100 = findFirstRow('100');
        const r110 = findFirstRow('110');
        const r245 = findFirstRow('245');
        const r250 = findFirstRow('250');
        const r260 = findFirstRow('260') || findFirstRow('264');
        const r300 = findFirstRow('300');
        const r490 = findFirstRow('490');
        const r650s = editMarcRows.filter(r => String(r.tagID || '').trim().padStart(3, '0') === '650');

        const cardDdc = (r082 ? cleanCardPart(parseUctalMarcSubfield(r082.data, 'a') || stripSubsCard(r082.data)) : '') || cleanCardPart(selectedBook.ddc) || '000';
        const cardCutter = (r082 ? cleanCardPart(parseUctalMarcSubfield(r082.data, 'b')) : '') || cleanCardPart(selectedBook.call_sub) || '-';
        const cardAuthor =
          (r100 ? cleanCardPart(parseUctalMarcSubfield(r100.data, 'a') || stripSubsCard(r100.data)) : '') ||
          (r110 ? cleanCardPart(parseUctalMarcSubfield(r110.data, 'a') || stripSubsCard(r110.data)) : '') ||
          cleanCardPart(selectedBook.author || selectedBook.author_corporate) ||
          'ไม่ระบุผู้แต่ง';

        const cardTitleA = (r245 ? cleanCardPart(parseUctalMarcSubfield(r245.data, 'a') || stripSubsCard(r245.data)) : '') || cleanCardPart(selectedBook.title) || '(ไม่มีชื่อเรื่อง)';
        const cardTitleB = r245 ? cleanCardPart(parseUctalMarcSubfield(r245.data, 'b')) : cleanCardPart(selectedBook.subtitle);
        const cardRespC = (r245 ? cleanCardPart(parseUctalMarcSubfield(r245.data, 'c')) : '') || cleanCardPart(selectedBook.author_statement);
        const cardEdition = (r250 ? cleanCardPart(parseUctalMarcSubfield(r250.data, 'a') || stripSubsCard(r250.data)) : '') || cleanCardPart(selectedBook.edition);
        const cardPubPlace = (r260 ? cleanCardPart(parseUctalMarcSubfield(r260.data, 'a')) : '') || cleanCardPart(selectedBook.publication_place) || 'กรุงเทพฯ';
        const cardPublisher = (r260 ? cleanCardPart(parseUctalMarcSubfield(r260.data, 'b')) : '') || cleanCardPart(selectedBook.publisher) || '-';
        const cardPubYear = (r260 ? cleanCardPart(parseUctalMarcSubfield(r260.data, 'c')) : '') || cleanCardPart(selectedBook.publication_year) || '-';

        const cardPages = (r300 ? cleanCardPart(parseUctalMarcSubfield(r300.data, 'a') || stripSubsCard(r300.data)) : '') || cleanCardPart(selectedBook.pages) || '-';
        const cardIllus = (r300 ? cleanCardPart(parseUctalMarcSubfield(r300.data, 'b')) : '') || cleanCardPart(selectedBook.illustration) || '-';
        const cardDim = (r300 ? cleanCardPart(parseUctalMarcSubfield(r300.data, 'c')) : '') || cleanCardPart(selectedBook.dimensions_300c) || '';
        const cardSeries = (r490 ? cleanCardPart(parseUctalMarcSubfield(r490.data, 'a') || stripSubsCard(r490.data)) : '') || cleanCardPart(selectedBook.series);
        const cardIsbn = (r020 ? cleanCardPart(parseUctalMarcSubfield(r020.data, 'a') || stripSubsCard(r020.data)) : '') || cleanCardPart(selectedBook.isbn);

        const cardSubjects = r650s.length > 0
          ? r650s
              .map(r => {
                const a = cleanCardPart(parseUctalMarcSubfield(r.data, 'a'));
                const subs = [parseUctalMarcSubfield(r.data, 'x'), parseUctalMarcSubfield(r.data, 'y'), parseUctalMarcSubfield(r.data, 'z')]
                  .map(x => cleanCardPart(x))
                  .filter(Boolean);
                return a ? (subs.length > 0 ? `${a} -- ${subs.join(' -- ')}` : a) : cleanCardPart(stripSubsCard(r.data));
              })
              .filter(s => s && s !== '-' && s !== 'ทั่วไป')
          : [selectedBook.subject, selectedBook.subject_2, selectedBook.subject_3, selectedBook.subject_650_4, selectedBook.subject_650_5]
              .map(s => cleanCardPart(s))
              .filter(s => s && s !== '-' && s !== 'ทั่วไป');

        const handleAddEmptyMarcRow = () => {
          const newId = `marc_new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          setEditMarcRows(prev => [
            ...prev,
            { id: newId, tagID: '500', indc1: '', indc2: '', data: '$a' }
          ]);
          setEditingMarcRowId(newId);
          setEditMarcDirty(true);
        };

        const updateMarcRowField = (rowId: string, patch: Partial<EditableMarcRow>) => {
          setEditMarcRows(prev => prev.map(r => (r.id === rowId ? { ...r, ...patch } : r)));
          setEditMarcDirty(true);
        };

        const updateSingleRowSubfieldCode = (row: EditableMarcRow, newCodeRaw: string) => {
          const cleaned = newCodeRaw.replace(/[^a-z0-9]/gi, '').slice(0, 1).toLowerCase();
          if (!cleaned) return;
          const nextPrefix = `$${cleaned}`;
          const currentData = String(row.data || '');
          const nextData = /^\s*[\u001f\$][a-z0-9]/i.test(currentData)
            ? currentData.replace(/^\s*[\u001f\$][a-z0-9]/i, nextPrefix)
            : `${nextPrefix}${currentData}`;
          updateMarcRowField(row.id, { data: nextData });
        };

        const appendSubfieldToRow = (row: EditableMarcRow, code: string) => {
          const c = code.replace(/[^a-z0-9]/gi, '').slice(0, 1).toLowerCase();
          if (!c) return;
          const currentData = String(row.data || '').trimEnd();
          const sep = currentData && !currentData.endsWith(' ') ? ' ' : '';
          updateMarcRowField(row.id, { data: `${currentData}${sep}$${c}` });
        };

        const deleteMarcRow = (rowId: string) => {
          setEditMarcRows(prev => prev.filter(r => r.id !== rowId));
          if (editingMarcRowId === rowId) setEditingMarcRowId(null);
          setEditMarcDirty(true);
        };

        return (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl p-6 shadow-2xs space-y-5 text-xs">
            {/* Top Action Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700/80 pb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  แก้ไขระเบียน MARC 21 : {cardTitleA}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  เลขทะเบียน: <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{formatAccessionNo(selectedBook.accession_no || selectedBook.barcode) || '-'}</span>
                  {editMarcDirty && (
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800/70">
                      มีการแก้ไขที่ยังไม่บันทึก
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editMarcDirty && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditMarcRows(buildInitialMarcRowsForBook(selectedBook));
                      setEditMarcDirty(false);
                      setEditingMarcRowId(null);
                      showNotice('คืนค่าระเบียน MARC 21 เดิมเรียบร้อยแล้ว');
                    }}
                    className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl cursor-pointer"
                  >
                    คืนค่าเดิม
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveEditMarcRows}
                  disabled={isSavingEditMarc}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  {isSavingEditMarc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{isSavingEditMarc ? 'กำลังบันทึก...' : 'บันทึกการแก้ไขระเบียน MARC 21'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectSubItemId('adm_manage_bib')}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  กลับหน้าจัดการบรรณานุกรม
                </button>
              </div>
            </div>

            {/* ตัวอย่างบัตรรายการบรรณานุกรม (BIBLIOGRAPHIC CARD PREVIEW) matching image_5c703857.png */}
            <div className="p-5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl space-y-3">
              <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                ตัวอย่างบัตรรายการบรรณานุกรม (Bibliographic Card Preview)
              </h3>
              <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl p-5 font-serif text-sm text-slate-800 dark:text-slate-100 space-y-2 shadow-2xs">
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="w-32 shrink-0 font-mono text-xs font-bold text-indigo-800 dark:text-indigo-300 border-r border-slate-200 dark:border-slate-700/80 pr-3">
                    <div>{cardDdc}</div>
                    <div>{cardCutter}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{cardPubYear !== '-' ? cardPubYear : ''}</div>
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {cardAuthor}
                    </div>
                    <div className="pl-4">
                      <span className="font-bold">{cardTitleA}</span>
                      {cardTitleB ? ` : ${cardTitleB}` : ''}
                      {cardRespC ? ` / ${cardRespC}` : ''}.
                      {' -- '}
                      {cardEdition ? `${cardEdition}. -- ` : ''}
                      {cardPubPlace} : {cardPublisher}, {cardPubYear}.
                    </div>
                    <div className="pl-4 text-xs text-slate-600 dark:text-slate-300">
                      {cardPages}
                      {cardIllus && cardIllus !== '-' ? ` : ${cardIllus}` : ''}
                      {cardDim && cardDim !== '-' ? ` ; ${cardDim}` : ''}.
                      {cardSeries && cardSeries !== '-' ? ` -- (${cardSeries})` : ''}
                    </div>
                    {cardIsbn && cardIsbn !== '-' && (
                      <div className="pl-4 text-xs font-mono">ISBN {cardIsbn}</div>
                    )}
                    {cardSubjects.length > 0 && (
                      <div className="pl-4 text-xs text-slate-700 dark:text-slate-200 pt-1">
                        {cardSubjects.map((s, i) => `${i + 1}. ${s}${s.endsWith('.') ? '' : '.'}`).join('  ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Editable MARC 21 Tag Table with dark header matching image_5c703857.png */}
            <div className="border border-slate-200 dark:border-slate-700/80 rounded-2xl overflow-hidden shadow-2xs">
              <div className="bg-slate-900 dark:bg-slate-700 text-white px-4 py-3 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span>ตัวอย่างระเบียนแท็ก MARC 21 ({editMarcRows.length} แท็ก)</span>
                  <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-slate-300 font-normal">
                    คลิกปุ่ม "แก้ไข" หรือคลิกแถวเพื่อแก้ไขข้อมูล / กด "ลบ" เพื่อลบแท็ก
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddEmptyMarcRow}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    เพิ่มแท็ก MARC 21
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      loadUsmarcSchema();
                      setUsmarcPickerModal(prev => ({ ...prev, isOpen: true, targetMode: 'marc_table', search: '' }));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 dark:text-slate-50 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    เลือกแท็กจาก USMARC
                  </button>
                  <span className="font-mono text-[11px] text-emerald-300 pl-1">
                    {formatAccessionNo(selectedBook.accession_no || selectedBook.barcode) || '-'}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#e8f4f0] dark:bg-emerald-950/35 border-b border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 font-bold">
                    <tr>
                      <th className="py-2.5 px-3 w-20">Tag</th>
                      <th className="py-2.5 px-2 w-14 text-center">Ind1</th>
                      <th className="py-2.5 px-2 w-14 text-center">Ind2</th>
                      <th className="py-2.5 px-3 w-40">รหัสเขตข้อมูลย่อย</th>
                      <th className="py-2.5 px-3 min-w-[230px]">คำอธิบาย</th>
                      <th className="py-2.5 px-3 min-w-[260px]">Data Subfields</th>
                      <th className="py-2.5 px-3 w-28 text-center">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {editMarcRows.map((row) => {
                      const isRowEditing = editingMarcRowId === row.id;
                      const isControl = isMarcControlTag(row.tagID);
                      const subfieldCodes = extractMarcSubfieldCodes(row.tagID, row.data);
                      const explain = getMarcTagExplainText(row.tagID, row.data);
                      const normTagStr = String(row.tagID || '').trim().padStart(3, '0');
                      const availSubfields = (usmarcSchema?.subfields || []).filter(
                        (sf: any) => String(sf.tag).padStart(3, '0') === normTagStr
                      );

                      return (
                        <tr
                          key={row.id}
                          onClick={() => {
                            if (!isRowEditing) setEditingMarcRowId(row.id);
                          }}
                          className={`transition-colors ${
                            isRowEditing ? 'bg-indigo-50/50 dark:bg-indigo-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer'
                          }`}
                        >
                          {/* Tag */}
                          <td className="py-2.5 px-3 align-top font-mono">
                            {isRowEditing ? (
                              <input
                                type="text"
                                maxLength={6}
                                value={row.tagID}
                                onClick={e => e.stopPropagation()}
                                onChange={e => updateMarcRowField(row.id, { tagID: e.target.value })}
                                className="w-16 px-2 py-1 bg-white dark:bg-slate-900 border border-indigo-400 rounded font-bold text-indigo-700 dark:text-indigo-300 text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                            ) : (
                              <span className="font-bold text-indigo-700 dark:text-indigo-300">{row.tagID || '-'}</span>
                            )}
                          </td>

                          {/* Ind1 */}
                          <td className="py-2.5 px-2 align-top text-center font-mono">
                            {isRowEditing ? (
                              <input
                                type="text"
                                maxLength={1}
                                value={row.indc1}
                                onClick={e => e.stopPropagation()}
                                onChange={e => updateMarcRowField(row.id, { indc1: e.target.value })}
                                placeholder="#"
                                className="w-10 px-1 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                            ) : (
                              <span className="text-slate-600 dark:text-slate-300">{row.indc1 && row.indc1.trim() ? row.indc1 : '#'}</span>
                            )}
                          </td>

                          {/* Ind2 */}
                          <td className="py-2.5 px-2 align-top text-center font-mono">
                            {isRowEditing ? (
                              <input
                                type="text"
                                maxLength={1}
                                value={row.indc2}
                                onClick={e => e.stopPropagation()}
                                onChange={e => updateMarcRowField(row.id, { indc2: e.target.value })}
                                placeholder="#"
                                className="w-10 px-1 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-center focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                              />
                            ) : (
                              <span className="text-slate-600 dark:text-slate-300">{row.indc2 && row.indc2.trim() ? row.indc2 : '#'}</span>
                            )}
                          </td>

                          {/* รหัสเขตข้อมูลย่อย (Subfield Codes) — right after Ind2 */}
                          <td className="py-2.5 px-3 align-top font-mono">
                            {isControl ? (
                              <span className="text-[11px] text-slate-400 font-sans italic">- (ควบคุม)</span>
                            ) : isRowEditing ? (
                              <div className="space-y-1.5" onClick={e => e.stopPropagation()}>
                                <div className="flex flex-wrap items-center gap-1">
                                  {subfieldCodes.length <= 1 ? (
                                    <div className="flex items-center gap-1">
                                      <span className="text-slate-500 dark:text-slate-400 font-bold">$</span>
                                      <input
                                        type="text"
                                        maxLength={1}
                                        value={(subfieldCodes[0] || '$a').replace('$', '')}
                                        onChange={e => updateSingleRowSubfieldCode(row, e.target.value)}
                                        className="w-8 px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700/80 rounded text-center font-bold text-indigo-700 dark:text-indigo-300"
                                        title="เปลี่ยนรหัสเขตข้อมูลย่อยหลัก (เช่น a, b, c, u)"
                                      />
                                    </div>
                                  ) : (
                                    subfieldCodes.map((c, cIdx) => (
                                      <span
                                        key={`${c}_${cIdx}`}
                                        className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/45 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-bold"
                                      >
                                        {c}
                                      </span>
                                    ))
                                  )}
                                  <select
                                    value=""
                                    onChange={e => {
                                      if (e.target.value) appendSubfieldToRow(row, e.target.value);
                                    }}
                                    className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-[10px] font-sans font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                    title="แทรกรหัสเขตข้อมูลย่อยเพิ่มในช่อง Data"
                                  >
                                    <option value="">+ $</option>
                                    {(availSubfields.length > 0
                                      ? availSubfields.map((sf: any) => String(sf.subfield_cd))
                                      : ['a', 'b', 'c', 'd', 'e', 'u', 'v', 'x', 'y', 'z']
                                    ).map(cd => (
                                      <option key={cd} value={cd}>
                                        +${cd}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ) : subfieldCodes.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {Array.from(new Set(subfieldCodes)).map(c => (
                                  <span
                                    key={c}
                                    className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-bold"
                                  >
                                    {c}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">-</span>
                            )}
                          </td>

                          {/* คำอธิบาย (Tag & Subfield Meaning) — right after รหัสเขตข้อมูลย่อย */}
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-semibold text-slate-800 dark:text-slate-100 leading-snug">{explain.main}</div>
                            {explain.detail && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{explain.detail}</div>
                            )}
                          </td>

                          {/* Data Subfields */}
                          <td className="py-2.5 px-3 align-top font-mono">
                            {isRowEditing ? (
                              <div onClick={e => e.stopPropagation()}>
                                {String(row.data || '').length > 75 || ['500', '504', '505', '520'].includes(normTagStr) ? (
                                  <textarea
                                    rows={3}
                                    value={row.data}
                                    onChange={e => updateMarcRowField(row.id, { data: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    value={row.data}
                                    onChange={e => updateMarcRowField(row.id, { data: e.target.value })}
                                    className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                                  />
                                )}
                              </div>
                            ) : (
                              <div className="text-slate-800 dark:text-slate-100 break-words leading-relaxed">{row.data || '-'}</div>
                            )}
                          </td>

                          {/* จัดการ (แก้ไข / ลบ) */}
                          <td className="py-2.5 px-3 align-top text-center" onClick={e => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingMarcRowId(isRowEditing ? null : row.id)}
                                title={isRowEditing ? 'เสร็จสิ้นแถวนี้' : 'แก้ไขแถวนี้'}
                                className={`p-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                                  isRowEditing
                                    ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                    : 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                                }`}
                              >
                                {isRowEditing ? <Check className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteMarcRow(row.id)}
                                title="ลบแท็กนี้"
                                className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {editMarcRows.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          ยังไม่มีข้อมูลแท็ก MARC 21 กดปุ่ม "+ เพิ่มแท็ก MARC 21" ด้านบนเพื่อเพิ่มรายการ
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddEmptyMarcRow}
                  className="px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  เพิ่มแท็ก MARC 21
                </button>
                <button
                  type="button"
                  onClick={() => {
                    loadUsmarcSchema();
                    setUsmarcPickerModal(prev => ({ ...prev, isOpen: true, targetMode: 'marc_table', search: '' }));
                  }}
                  className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  เลือกแท็กจาก USMARC
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSubItemId('adm_manage_bib')}
                  className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  ยกเลิก / กลับ
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditMarcRows}
                  disabled={isSavingEditMarc}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingEditMarc ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{isSavingEditMarc ? 'กำลังบันทึก...' : 'บันทึกการแก้ไขระเบียน MARC 21'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: History (adm_bib_history) */}
      {activeSubItemId === 'adm_bib_history' && selectedBook && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-5 shadow-2xs space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ประวัติการบันทึกและแก้ไขระเบียน (History)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedBook.title} · แยกแท็บประวัติยืม-คืนหนังสือตัวเล่ม และประวัติการยืม-คืน E-book
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  fetchBibHistory(selectedBook, relatedCopies);
                  fetchBibEbookHistory(selectedBook, relatedCopies);
                }}
                disabled={isLoadingBibHistory || isLoadingBibEbookHistory}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${(isLoadingBibHistory || isLoadingBibEbookHistory) ? 'animate-spin' : ''}`} />
                <span>รีเฟรช</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectSubItemId('adm_manage_bib')}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                กลับหน้าจัดการบรรณานุกรม
              </button>
            </div>
          </div>

          {/* Sub-Tabs: หนังสือตัวเล่ม vs E-book */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBibHistorySubTab('book')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                bibHistorySubTab === 'book'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <span>ประวัติหนังสือ ({bibHistoryRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setBibHistorySubTab('ebook')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                bibHistorySubTab === 'ebook'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <span>ประวัติ E-book ({bibEbookHistoryRows.length})</span>
            </button>
          </div>

          {bibHistorySubTab === 'book' ? (
            isLoadingBibHistory ? (
              <div className="py-10 text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-300" />
                <span>กำลังโหลดประวัติหนังสือจากฐานข้อมูล...</span>
              </div>
            ) : bibHistoryRows.length === 0 ? (
              <div className="py-10 text-center text-slate-500 dark:text-slate-400">
                ยังไม่มีประวัติการยืม-คืนสำหรับหนังสือรายการนี้ในตาราง biblio_status_hist
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#e8f4f0] dark:bg-emerald-950/35 border-b border-[#d5e8e1] dark:border-emerald-900/50 text-slate-800 dark:text-slate-100 font-bold">
                    <tr>
                      <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">วันที่</th>
                      <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">เลขรหัสบาร์โค้ด</th>
                      <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">New Status</th>
                      <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">Member</th>
                      <th className="py-2.5 px-3">Due Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 tabular-nums">
                    {bibHistoryRows.map((row, idx) => {
                      const beginDt = row.status_begin_dt ? new Date(String(row.status_begin_dt).replace(' ', 'T')) : null;
                      const datePart =
                        beginDt && !Number.isNaN(beginDt.getTime())
                          ? beginDt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
                          : String(row.status_begin_dt || '-').slice(0, 10);
                      const timePart =
                        beginDt && !Number.isNaN(beginDt.getTime())
                          ? beginDt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false })
                          : '';
                      const dueDt = row.due_back_dt ? new Date(String(row.due_back_dt).replace(' ', 'T')) : null;
                      const dueFormatted =
                        dueDt && !Number.isNaN(dueDt.getTime())
                          ? dueDt.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
                          : row.due_back_dt
                          ? String(row.due_back_dt).slice(0, 10)
                          : '';
                      const newStatusDisplay =
                        row.new_status || resolveBiblioStatusDescription(row.status_cd, localBiblioStatuses);

                      return (
                        <tr key={`${row.bibid}_${row.copyid}_${row.status_begin_dt}_${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-slate-800 dark:text-slate-100">
                            {timePart ? `${datePart}/${timePart} น.` : datePart}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 font-mono text-slate-800 dark:text-slate-100">
                            {row.barcode || String(row.copyid).padStart(10, '0')}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100">
                            {newStatusDisplay}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">
                            {row.mbrid > 0 && row.member_name ? (
                              onOpenMemberProfile ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenMemberProfile(Number(row.mbrid))}
                                  className="text-emerald-700 dark:text-emerald-300 underline hover:text-emerald-900 dark:hover:text-emerald-200 font-medium cursor-pointer text-left"
                                >
                                  {row.member_name}
                                </button>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-300 underline font-medium">{row.member_name}</span>
                              )
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-800 dark:text-slate-100">
                            {dueFormatted}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="space-y-3">
              {/* E-book Summary Banner */}
              {bibEbookSummary ? (
                <div className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold">
                        E-BOOK แนบในระเบียนนี้
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {bibEbookSummary.file_name || bibEbookSummary.tag_856_label || selectedBook.title}
                      </span>
                    </div>
                    {bibEbookSummary.tag_538 && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Tag 538: {bibEbookSummary.tag_538}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200">
                      กำลังยืมอยู่: {Number(bibEbookSummary.active_borrowers_count || 0)} / {Number(bibEbookSummary.max_concurrent_borrowers || 10)} คน
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                      ระยะเวลายืม {bibEbookSummary.loan_days || 7} วัน · คืนอัตโนมัติ (ไม่มีค่าปรับ)
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/40 p-3 text-[11px] text-slate-600 dark:text-slate-300">
                  รายการบรรณานุกรมนี้ยังไม่ได้แนบไฟล์หรือลิงก์ E-book (สามารถแนบได้ที่หน้าแก้ไขระเบียนในแท็ก 538 และ 856)
                </div>
              )}

              {isLoadingBibEbookHistory ? (
                <div className="py-10 text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600 dark:text-teal-300" />
                  <span>กำลังโหลดประวัติการยืม-คืน E-book...</span>
                </div>
              ) : bibEbookHistoryRows.length === 0 ? (
                <div className="py-10 text-center text-slate-500 dark:text-slate-400">
                  ยังไม่มีประวัติการยืม-คืน E-book สำหรับหนังสือรายการนี้
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-teal-50/90 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-900/60 text-slate-800 dark:text-slate-100 font-bold">
                      <tr>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50">วันที่ยืม</th>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50">สถานะ E-book</th>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50">สมาชิก</th>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50">กำหนดส่งคืน</th>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50">วันที่คืน / คืนอัตโนมัติ</th>
                        <th className="py-2.5 px-3 border-r border-teal-200/70 dark:border-teal-900/50 text-center">เปิดอ่าน</th>
                        <th className="py-2.5 px-3">ผู้ให้บริการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 tabular-nums">
                      {bibEbookHistoryRows.map((row: any, idx: number) => {
                        const formatDt = (val?: string | null) => {
                          if (!val) return '-';
                          const d = new Date(val);
                          if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
                          return `${d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })} ${d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false })} น.`;
                        };
                        const statusMeta =
                          row.status === 'active'
                            ? { label: 'กำลังยืมอยู่', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200' }
                            : row.status === 'expired'
                            ? { label: 'คืนอัตโนมัติ (ครบกำหนด)', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200' }
                            : { label: 'คืนแล้ว', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' };

                        return (
                          <tr key={`${row.id || row.book_id}_${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-slate-800 dark:text-slate-100">
                              {formatDt(row.borrowed_at)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">
                              {Number(row.mbrid) > 0 ? (
                                onOpenMemberProfile ? (
                                  <button
                                    type="button"
                                    onClick={() => onOpenMemberProfile(Number(row.mbrid))}
                                    className="text-emerald-700 dark:text-emerald-300 underline hover:text-emerald-900 dark:hover:text-emerald-200 font-medium cursor-pointer text-left"
                                  >
                                    {row.member_name || `สมาชิก #${row.mbrid}`}
                                    {row.member_barcode ? ` (${row.member_barcode})` : ''}
                                  </button>
                                ) : (
                                  <span className="font-medium text-slate-800 dark:text-slate-100">
                                    {row.member_name || `สมาชิก #${row.mbrid}`}
                                    {row.member_barcode ? ` (${row.member_barcode})` : ''}
                                  </span>
                                )
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-slate-800 dark:text-slate-100">
                              {formatDt(row.due_date)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {row.returned_at ? formatDt(row.returned_at) : '-'}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-center font-semibold text-slate-700 dark:text-slate-200">
                              {Number(row.read_count || 0)} ครั้ง
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {row.operator_name || 'ยืมด้วยตนเอง (OPAC)'}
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
        </div>
      )}

      {/* VIEW: เพิ่มรายการตัวเล่ม (adm_add_copy) */}
      {activeSubItemId === 'adm_add_copy' && selectedBook && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-6 shadow-2xs space-y-4 text-xs text-slate-800 dark:text-slate-100">
          <p className="text-xs font-bold text-[#204080] dark:text-blue-300">เครื่องหมาย * บังคับใส่ข้อมูล.</p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const rawBc = addCopyForm.barcode.trim();
              if (!rawBc) {
                showNotice('กรุณาระบุรหัสบาร์โค้ด / เลขทะเบียน');
                return;
              }
              setIsSavingAddCopy(true);
              try {
                const formattedAcc = formatAccessionNo(rawBc) || rawBc;
                const cleanAcc = formattedAcc.replace(/[^a-zA-Z0-9]/g, '');
                const newId = cleanAcc ? `book_reg_${cleanAcc}` : `book_${Date.now()}`;
                const resolvedLoc = resolveStorageLocationWithDdc(selectedBook.storage_location, selectedBook.ddc, selectedBook.category);
                const resolvedRt = resolveResourceTypeWithDdc(selectedBook.resource_type, resolvedLoc, selectedBook.ddc);
                const chosenStatus = addCopyForm.status || getDefaultBiblioStatus(localBiblioStatuses);
                const chosenBranch = normalizeLibraryBranch(addCopyForm.library_branch || branchesOptions[0] || '');
                await onAddBookRecord({
                  ...selectedBook,
                  id: newId,
                  accession_no: formattedAcc,
                  barcode: formattedAcc,
                  copy_detail: addCopyForm.copy_detail.trim(),
                  library_branch: chosenBranch,
                  status: chosenStatus,
                  max_hold_count: Number(addCopyForm.max_hold_count ?? 4),
                  storage_location: resolvedLoc,
                  category: resolvedLoc,
                  resource_type: resolvedRt,
                  due_date: '',
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString()
                });
                showNotice(`เพิ่มรายการตัวเล่ม "${formattedAcc}" สำหรับ "${selectedBook.title}" ลงฐานข้อมูลเรียบร้อยแล้ว`);
                onSelectSubItemId('adm_manage_bib');
              } finally {
                setIsSavingAddCopy(false);
              }
            }}
            className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden max-w-6xl divide-y divide-slate-200 dark:divide-slate-700/80"
          >
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 font-bold text-slate-800 dark:text-slate-100 flex items-center justify-between">
              <span>เพิ่มรายการตัวเล่ม: {selectedBook.title}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
              <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">* รหัสบาร์โค้ด:</label>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  required
                  value={addCopyForm.barcode}
                  onChange={e => setAddCopyForm({ ...addCopyForm, barcode: e.target.value })}
                  placeholder="เช่น 0000002846"
                  className="w-60 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-xs bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
              <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">รายละเอียด:</label>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={addCopyForm.copy_detail}
                  onChange={e => setAddCopyForm({ ...addCopyForm, copy_detail: e.target.value })}
                  placeholder="ระบุรายละเอียดตัวเล่ม (ถ้ามี) เช่น ปกแข็ง, ชุดที่ 2"
                  className="w-full max-w-md px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
              <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">สาขาห้องสมุด:</label>
              <div className="sm:col-span-8">
                <select
                  value={addCopyForm.library_branch || branchesOptions[0] || ''}
                  onChange={e => setAddCopyForm({ ...addCopyForm, library_branch: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs bg-white dark:bg-slate-900 min-w-[200px]"
                >
                  {Array.from(new Set([...branchesOptions, addCopyForm.library_branch].filter(Boolean))).map(br => (
                    <option key={br} value={br}>{br}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
              <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">สถานภาพ:</label>
              <div className="sm:col-span-8">
                <select
                  value={addCopyForm.status || getDefaultBiblioStatus(localBiblioStatuses)}
                  onChange={e => setAddCopyForm({ ...addCopyForm, status: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs bg-white dark:bg-slate-900 min-w-[240px]"
                >
                  {localBiblioStatuses.map(st => (
                    <option key={st.code + st.description} value={st.description}>
                      {st.description}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
              <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">จำนวนที่จองได้สูงสุด :</label>
              <div className="sm:col-span-8">
                <select
                  value={addCopyForm.max_hold_count}
                  onChange={e => setAddCopyForm({ ...addCopyForm, max_hold_count: Number(e.target.value) })}
                  className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs bg-white dark:bg-slate-900 w-24"
                >
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-4 flex items-center justify-center gap-3 bg-slate-50/50 dark:bg-slate-800/60">
              <button
                type="submit"
                disabled={isSavingAddCopy}
                className="px-6 py-1.5 bg-[#e73827] hover:bg-[#d62818] text-white font-bold rounded-full shadow-xs cursor-pointer disabled:opacity-60"
              >
                {isSavingAddCopy ? 'กำลังบันทึก...' : 'บันทึก'}
              </button>
              <button
                type="button"
                onClick={() => onSelectSubItemId('adm_manage_bib')}
                className="px-6 py-1.5 bg-[#e73827] hover:bg-[#d62818] text-white font-bold rounded-full shadow-xs cursor-pointer"
              >
                ยกเลิก
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW: แก้ไขรายการตัวเล่ม (adm_edit_copy) matching image_2b94f608.png */}
      {activeSubItemId === 'adm_edit_copy' && (editingCopyOriginal || selectedBook) && (() => {
        const targetCopy = editingCopyOriginal || selectedBook;
        const originalStatus = String(targetCopy.status || '').trim();
        const isStatusLocked = isCheckedOutStatus(originalStatus, localBiblioStatuses);
        const returnCartDesc = getReturnCartBiblioStatus(localBiblioStatuses);
        const statusOptionList = Array.from(new Set([
          ...localBiblioStatuses.map(s => s.description.trim()).filter(Boolean),
          ...(editCopyForm.status ? [editCopyForm.status.trim()] : [])
        ]));

        return (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-6 shadow-2xs space-y-4 text-xs text-slate-800 dark:text-slate-100">
            <p className="text-xs font-bold text-[#204080] dark:text-blue-300">เครื่องหมาย * บังคับใส่ข้อมูล.</p>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const rawBc = editCopyForm.barcode.trim();
                if (!rawBc) {
                  showNotice('กรุณาระบุรหัสบาร์โค้ด');
                  return;
                }
                setIsSavingEditCopy(true);
                try {
                  const formattedAcc = formatAccessionNo(rawBc) || rawBc;
                  const finalStatus = isStatusLocked ? originalStatus : editCopyForm.status;
                  const updatedCopy = {
                    ...targetCopy,
                    barcode: formattedAcc,
                    accession_no: formattedAcc,
                    copy_detail: editCopyForm.copy_detail.trim(),
                    library_branch: normalizeLibraryBranch(editCopyForm.library_branch || branchesOptions[0] || ''),
                    status: finalStatus,
                    max_hold_count: Number(editCopyForm.max_hold_count ?? 4),
                    updated_at: new Date().toISOString()
                  };
                  await onEditBook(updatedCopy);
                  if (selectedBook && selectedBook.id === updatedCopy.id) {
                    setSelectedBook(updatedCopy);
                  }
                  setEditingCopyOriginal(updatedCopy);
                  showNotice(`บันทึกการแก้ไขรายการตัวเล่ม "${formattedAcc}" ลงฐานข้อมูลเรียบร้อยแล้ว`);
                  onSelectSubItemId('adm_manage_bib');
                } catch (err: any) {
                  showNotice(err?.message || 'ไม่สามารถบันทึกการแก้ไขรายการตัวเล่มลงฐานข้อมูลได้', 'error');
                } finally {
                  setIsSavingEditCopy(false);
                }
              }}
              className="border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-hidden max-w-6xl divide-y divide-slate-200 dark:divide-slate-700/80"
            >
              <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 font-bold text-slate-800 dark:text-slate-100">
                แก้ไขรายการตัวเล่ม:
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">* รหัสบาร์โค้ด:</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    required
                    value={editCopyForm.barcode}
                    onChange={e => setEditCopyForm({ ...editCopyForm, barcode: e.target.value })}
                    className="w-60 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded font-mono text-xs bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">รายละเอียด:</label>
                <div className="sm:col-span-8">
                  <input
                    type="text"
                    value={editCopyForm.copy_detail}
                    onChange={e => setEditCopyForm({ ...editCopyForm, copy_detail: e.target.value })}
                    placeholder="ระบุรายละเอียดตัวเล่ม (ถ้ามี)"
                    className="w-full max-w-md px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">สาขาห้องสมุด:</label>
                <div className="sm:col-span-8">
                  <select
                    value={editCopyForm.library_branch || branchesOptions[0] || ''}
                    onChange={e => setEditCopyForm({ ...editCopyForm, library_branch: e.target.value })}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs bg-white dark:bg-slate-900 min-w-[200px]"
                  >
                    {Array.from(new Set([...branchesOptions, editCopyForm.library_branch].filter(Boolean))).map(br => (
                      <option key={br} value={br}>{br}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-start p-3 gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200 pt-1.5">สถานภาพ:</label>
                <div className="sm:col-span-8 space-y-2">
                  <select
                    value={isStatusLocked ? originalStatus : editCopyForm.status}
                    disabled={isStatusLocked}
                    onChange={e => setEditCopyForm({ ...editCopyForm, status: e.target.value })}
                    className={`px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs min-w-[240px] ${
                      isStatusLocked ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed' : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {statusOptionList.map(desc => (
                      <option key={desc} value={desc}>{desc}</option>
                    ))}
                  </select>
                  {isStatusLocked && (
                    <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-lg text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 max-w-lg">
                      <span>
                        หนังสือเล่มนี้มีสถานะ <strong>"{originalStatus}"</strong> ไม่สามารถเปลี่ยนตัวเลือกอื่นได้ จนกว่าจะสแกนคืนหนังสือ (ระบบจะเปลี่ยนเป็น <strong>"{returnCartDesc}"</strong> อัตโนมัติ)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setReturnBarcodeInput(editCopyForm.barcode);
                          onSelectSubItemId('adm_return_book');
                        }}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-md cursor-pointer shrink-0"
                      >
                        ไปหน้าสแกนคืนหนังสือ
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 items-center p-3 gap-2">
                <label className="sm:col-span-4 font-semibold text-slate-700 dark:text-slate-200">จำนวนที่จองได้สูงสุด :</label>
                <div className="sm:col-span-8">
                  <select
                    value={editCopyForm.max_hold_count}
                    onChange={e => setEditCopyForm({ ...editCopyForm, max_hold_count: Number(e.target.value) })}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-xl font-semibold text-xs bg-white dark:bg-slate-900 w-24"
                  >
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-4 flex items-center justify-center gap-3 bg-slate-50/50 dark:bg-slate-800/60">
                <button
                  type="submit"
                  disabled={isSavingEditCopy}
                  className="px-6 py-1.5 bg-[#e73827] hover:bg-[#d62818] text-white font-bold rounded-full shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {isSavingEditCopy ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectSubItemId('adm_manage_bib')}
                  className="px-6 py-1.5 bg-[#e73827] hover:bg-[#d62818] text-white font-bold rounded-full shadow-xs cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* VIEW: รายการจอง (adm_reservations) */}
      {activeSubItemId === 'adm_reservations' && selectedBook && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl p-6 shadow-2xs space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">รายการจองหนังสือ (Reservations Queue)</h2>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedBook.title} ({selectedBook.accession_no || selectedBook.barcode || selectedBook.id})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectSubItemId('adm_manage_bib')}
              className="px-3 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              กลับหน้าจัดการบรรณานุกรม
            </button>
          </div>
          {isLoadingBookReservations ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400 font-semibold bg-slate-50 dark:bg-slate-800/60 border rounded-lg">
              กำลังโหลดข้อมูลคิวการจอง...
            </div>
          ) : bookReservations.length === 0 ? (
            <div className="p-8 text-center text-slate-500 dark:text-slate-400 font-semibold bg-slate-50 dark:bg-slate-800/60 border rounded-lg">
              ขณะนี้ยังไม่มีสมาชิกจองหนังสือเรื่อง "{selectedBook.title}"
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700/80 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#e8f4f0] dark:bg-emerald-950/35 border-b border-[#d5e8e1] dark:border-emerald-900/50 text-slate-800 dark:text-slate-100 font-bold">
                  <tr>
                    <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">เลขรหัสบาร์โค้ด</th>
                    <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">เริ่มจองเมื่อ</th>
                    <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">สมาชิก</th>
                    <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">สถานภาพ</th>
                    <th className="py-2.5 px-3 border-r border-[#d5e8e1] dark:border-emerald-900/50">กำหนดคืน</th>
                    <th className="py-2.5 px-3 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 tabular-nums">
                  {bookReservations.map(r => {
                    const beginDt = r.reserved_at ? new Date(String(r.reserved_at).replace(' ', 'T')) : null;
                    const datePart =
                      beginDt && !Number.isNaN(beginDt.getTime())
                        ? beginDt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
                        : String(r.reserved_at || '-').slice(0, 10);
                    const timePart =
                      beginDt && !Number.isNaN(beginDt.getTime())
                        ? beginDt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false })
                        : '';
                    const dueDt = r.book_due_date ? new Date(String(r.book_due_date).replace(' ', 'T')) : null;
                    const dueFormatted =
                      dueDt && !Number.isNaN(dueDt.getTime())
                        ? dueDt.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })
                        : r.book_due_date
                        ? String(r.book_due_date).slice(0, 10)
                        : '';
                    const bookStatusDisplay = resolveBiblioStatusDescription(
                      r.book_status || selectedBook.status,
                      localBiblioStatuses
                    );

                    return (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {r.barcode || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {timePart ? `${datePart}/${timePart} น.` : datePart}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80">
                          {Number(r.mbrid) > 0 && r.member_name ? (
                            onOpenMemberProfile ? (
                              <button
                                type="button"
                                onClick={() => onOpenMemberProfile(Number(r.mbrid))}
                                className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 underline font-medium cursor-pointer text-left"
                              >
                                {r.member_name}
                              </button>
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-300 font-medium">{r.member_name}</span>
                            )
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {bookStatusDisplay}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {dueFormatted || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCancelBookReservation(r.id)}
                            className="px-2.5 py-1 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 rounded font-bold cursor-pointer"
                          >
                            ยกเลิกการจอง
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
      )}

      {/* VIEW: ลบรายการ (adm_delete_bib) */}
      {activeSubItemId === 'adm_delete_bib' && selectedBook && (
        <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 rounded-xl p-6 shadow-2xs space-y-4 text-xs">
          <h2 className="text-base font-bold text-rose-700 dark:text-rose-300 border-b pb-2">ยืนยันการลบรายการบรรณานุกรม</h2>
          <p className="text-slate-700 dark:text-slate-200">
            คุณต้องการลบรายการบรรณานุกรมเรื่อง <strong className="text-slate-900 dark:text-slate-100 font-bold">"{selectedBook.title}"</strong> ออกจากระบบใช่หรือไม่?
          </p>
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                onDeleteBook(selectedBook);
                showNotice(`ลบรายการ "${selectedBook.title}" เรียบร้อยแล้ว`);
                onSelectSubItemId('adm_search');
              }}
              className="px-5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded shadow-xs"
            >
              ยืนยันการลบ
            </button>
            <button
              type="button"
              onClick={() => onSelectSubItemId('adm_manage_bib')}
              className="px-5 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 font-bold rounded shadow-xs"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 2: เพิ่มรายการบรรณานุกรมใหม่ (adm_add_bib) - MARC 21 Standard Layout
         ===================================================================== */}
      {activeSubItemId === 'adm_add_bib' && (() => {
        const authors100List = (bibForm.authors_100 && bibForm.authors_100.length > 0)
          ? bibForm.authors_100
          : [bibForm.author || ''];
        const corp110List = (bibForm.corporate_110 && bibForm.corporate_110.length > 0)
          ? bibForm.corporate_110
          : [bibForm.author_corporate || ''];
        const titles246List = (bibForm.titles_246 && bibForm.titles_246.length > 0)
          ? bibForm.titles_246
          : [bibForm.subtitle || ''];
        const contrib700List = (bibForm.contributors_700 && bibForm.contributors_700.length > 0)
          ? bibForm.contributors_700
          : [bibForm.added_entry_700 || ''];
        const addExtraMarcFields = bibForm.extra_marc_fields || [];

        const smartCutterState = computeSmartCutterFromFields({
          author: authors100List[0] || bibForm.author,
          author_corporate: corp110List[0] || bibForm.author_corporate,
          title: bibForm.title,
          publication_year: bibForm.publication_year,
          ddc: bibForm.ddc,
          forceAppendYear: includeYearInCutter
        });
        const sysAuthorInfo = findSystemAuthorCutterInfo(
          authors100List[0] || bibForm.author,
          corp110List[0] || bibForm.author_corporate
        );

        const filterSuggestions = (
          items: typeof authorityCatalog.authors100,
          query: string
        ) => {
          const q = String(query || '').trim().toLowerCase();
          if (!q) return items.slice(0, 8);
          return items.filter(it => it.value.toLowerCase().includes(q)).slice(0, 10);
        };

        const renderAuthorityBadgeBtn = (
          type: AuthorityControlType,
          queryValue: string,
          subjectSlot?: string,
          rowIndex?: number
        ) => (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">การควบคุมรายการหลักฐาน</span>
            <button
              type="button"
              onClick={() => openAuthorityControlModal(type, 'add', queryValue, subjectSlot, rowIndex)}
              className="px-2.5 py-1 bg-[#e14b46] hover:bg-[#c9302c] text-white text-[10px] font-bold rounded-full shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
            >
              ตรวจสอบ
            </button>
          </div>
        );

        const subjectSlots: Array<{ key: 'subject' | 'subject_2' | 'subject_3' | 'subject_650_4' | 'subject_650_5'; label: string }> = [
          { key: 'subject', label: '650 $a หัวเรื่อง 1' },
          { key: 'subject_2', label: '650 $a หัวเรื่อง 2' },
          { key: 'subject_3', label: '650 $a หัวเรื่อง 3' },
          { key: 'subject_650_4', label: '650 $a หัวเรื่อง 4' },
          { key: 'subject_650_5', label: '650 $a หัวเรื่อง 5' }
        ];

        return (
          <div className="space-y-5">
            {/* Header Bar matching MARC 21 Edit View */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 flex items-center justify-center shrink-0">
                  <Edit3 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">เพิ่มรายการบรรณานุกรมใหม่ (MARC 21)</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    เรียงช่องข้อมูลตามเลขมาตรฐาน MARC 21 • คำนวณเลขประจำหนังสือจาก (100/110, 245, 260) • ตรวจสอบรายการหลักฐานจากฐานข้อมูลได้ทันที
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    loadAuthorityRecordsFromDb(true);
                    loadAuthorityDbRows(true);
                  }}
                  className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  title="ดึงข้อมูลหลักฐานล่าสุดจากฐานข้อมูล"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${(isLoadingAuthority || isLoadingAuthorityDb) ? 'animate-spin' : ''}`} />
                  ซิงค์หลักฐาน ({(combinedAuthorityMarcRecords.length + authorityDbRows.length).toLocaleString()})
                </button>
                <button
                  type="button"
                  onClick={() => onSelectSubItemId('adm_search')}
                  className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  กลับหน้าค้นหาบรรณานุกรม
                </button>
              </div>
            </div>

            {/* UC-TAL Services Search Box (สหบรรณานุกรมสถาบันอุดมศึกษาไทย https://uc.thailis.or.th) */}
            <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-white p-5 sm:p-6 rounded-3xl shadow-xl border border-indigo-500/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-amber-500 to-amber-400 text-slate-950 dark:text-slate-50 font-black shadow-lg shadow-amber-500/20">
                    <Library className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white flex items-center gap-2">
                        <span>UC-TAL Search</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                          Web Services (REST)
                        </span>
                      </h2>
                    </div>
                    <p className="text-xs text-indigo-200/80">
                      สืบค้นข้อมูลบรรณานุกรมและแท็ก MARC 21 จากสหบรรณานุกรมสถาบันอุดมศึกษาไทย (
                      <a href="https://uc.thailis.or.th" target="_blank" rel="noreferrer" className="underline hover:text-white">
                        uc.thailis.or.th
                      </a>
                      )
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsUctalPanelOpen(!isUctalPanelOpen)}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    {isUctalPanelOpen ? (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        <span>ซ่อนผลลัพธ์ ({uctalResults.length})</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        <span>แสดงผลลัพธ์ ({uctalResults.length})</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Search Inputs: Keyword & Library Scope Dropdown */}
              <form onSubmit={handleSearchUctal} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6 relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={uctalKeyword}
                    onChange={e => setUctalKeyword(e.target.value)}
                    placeholder="Enter keyword / ISBN / Title / Author (เช่น โต๊ะโตะจัง, สุดยอดความคิด, 9786160401628)..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-xs sm:text-sm text-white placeholder-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:bg-slate-800 transition"
                    disabled={isUctalLoading}
                  />
                </div>

                <div className="sm:col-span-3">
                  <select
                    value={uctalRegion}
                    onChange={e => setUctalRegion(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-xs sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400 cursor-pointer"
                    disabled={isUctalLoading}
                  >
                    <option value="">All libraries (ทุกสถาบันอุดมศึกษา)</option>
                    <option value="1">1=ภาคกลาง (กทม.และปริมณฑล: CU, TU, MU, SU, KU...)</option>
                    <option value="2">2=ภาคเหนือ (CMU, CMRU, MJU...)</option>
                    <option value="3">3=ภาคตะวันออกเฉียงเหนือ (KKU, MSU, UBU...)</option>
                    <option value="4">4=ภาคใต้ (PSU, WU, TSU, SKRU...)</option>
                  </select>
                </div>

                <div className="sm:col-span-3 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={isUctalLoading || !uctalKeyword.trim()}
                    className="w-full py-2.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 dark:text-slate-50 font-extrabold text-xs sm:text-sm rounded-xl transition shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer shrink-0"
                  >
                    {isUctalLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-slate-950 dark:text-slate-50" />
                        <span>กำลังสืบค้น...</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4 text-slate-950 dark:text-slate-50" />
                        <span>ค้นหาใน UC-TAL</span>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* UC-TAL Search Results */}
              {isUctalPanelOpen && (
                uctalResults.length > 0 ? (
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200">
                      <span>ผลการสืบค้นจาก UC-TAL ทั้งหมด {uctalTotalFound ?? uctalResults.length} รายการ:</span>
                      <span className="text-[11px] text-amber-300">
                        กดปุ่ม "นำเข้าข้อมูลลงฟอร์ม" เพื่อเพิ่มข้อมูลตามแท็ก MARC 21 อัตโนมัติ
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
                      {uctalResults.map((item, i) => (
                        <div
                          key={item.bibId || i}
                          className="p-3.5 bg-slate-800/90 border border-slate-700/80 rounded-2xl flex flex-col justify-between gap-3 hover:border-amber-400/60 transition shadow-sm"
                        >
                          <div className="flex items-start gap-3">
                            {item.coverImage && item.coverImage.trim() !== '' ? (
                              <img
                                src={item.coverImage}
                                alt={item.title}
                                className="w-14 h-20 object-cover rounded-lg shadow-md border border-slate-700 shrink-0"
                                onError={(e: any) => { e.currentTarget.style.display = 'none'; }}
                              />
                            ) : (
                              <div className="w-14 h-20 bg-slate-700/50 rounded-lg flex items-center justify-center text-slate-400 text-xs shrink-0">
                                <BookOpen className="w-6 h-6 opacity-40" />
                              </div>
                            )}

                            <div className="flex-1 min-w-0 space-y-1">
                              <h4 className="text-xs sm:text-sm font-bold text-white line-clamp-2" title={item.title}>
                                {item.title}
                              </h4>
                              <p className="text-xs text-slate-300 truncate">
                                <span className="text-slate-400">ผู้แต่ง:</span> {item.author || item.responsibility || '-'}
                              </p>
                              <p className="text-xs text-slate-300 truncate">
                                <span className="text-slate-400">สำนักพิมพ์:</span> {item.publisher || '-'} ({item.pubYear || '-'})
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                                {item.isbn && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-700 text-indigo-300 font-mono">
                                    ISBN: {item.isbn}
                                  </span>
                                )}
                                {item.ddc && item.ddc !== '000' && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 font-mono">
                                    DDC: {item.ddc}
                                  </span>
                                )}
                                {item.price_541 && item.price_541 !== '-' && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 font-mono font-medium">
                                    541 ราคา: {item.price_541}
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 font-bold">
                                  {item.librariesCount || (Array.isArray(item.libraries) ? item.libraries.length : 0)} สถาบัน
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* University Holdings Interactive Chips */}
                          {Array.isArray(item.libraries) && item.libraries.length > 0 && (
                            <div className="bg-slate-900/70 p-2.5 rounded-xl border border-slate-700/80 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-amber-300 flex items-center gap-1">
                                  <span>สถาบันที่ถือครอง ({item.libraries.length} สถาบัน):</span>
                                </span>
                                <span className="text-[10px] text-slate-400">คลิกที่ชื่อเพื่อดู MARC Tag เฉพาะแห่ง</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto pr-1">
                                {item.libraries.map((lib: any, lIdx: number) => (
                                  <button
                                    key={lIdx}
                                    type="button"
                                    onClick={() => {
                                      setSelectedUctalHoldingLib(lib);
                                      setViewingUctalMarcDetail(item);
                                    }}
                                    title={`คลิกเพื่อดูและนำเข้า MARC Tag ของ ${lib.nameTh || ''} (${lib.symbol})`}
                                    className="px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-amber-400 hover:text-slate-950 dark:hover:text-slate-50 text-slate-200 text-[11px] font-medium transition cursor-pointer border border-slate-700 flex items-center gap-1 group shadow-sm"
                                  >
                                    <span className="font-mono font-bold text-amber-300 group-hover:text-slate-950 dark:group-hover:text-slate-50">{lib.symbol}</span>
                                    <span className="truncate max-w-[140px]">{lib.nameTh || lib.nameEn}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-700/50">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUctalHoldingLib(null);
                                setViewingUctalMarcDetail(item);
                              }}
                              className="px-2.5 py-1.5 bg-slate-700/80 hover:bg-slate-600 text-amber-300 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>ดู MARC Tag</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleImportUctalToBibForm(item)}
                              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>นำเข้าข้อมูลลงฟอร์ม</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="py-5 text-center text-xs text-slate-400 border-t border-white/10">
                    กรอกคำค้นหา (เช่น ชื่อเรื่อง, ผู้แต่ง หรือ ISBN) แล้วกด "ค้นหาใน UC-TAL" เพื่อดึงรายการบรรณานุกรม
                  </div>
                )
              )}
            </div>

            <form
              onSubmit={handleSaveNewBib}
              onClick={() => {
                if (openInlineSuggestionField) setOpenInlineSuggestionField(null);
              }}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden"
            >
              {/* Tabs matching Screenshot 1 (image_a598d5cb.png) */}
              <div className="px-6 pt-4 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddBibTab('fields')}
                    className={`px-4 py-2.5 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
                      addBibTab === 'fields'
                        ? 'bg-white dark:bg-slate-900 border-indigo-600 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <Database className="w-4 h-4" />
                    ฟอร์มเพิ่มข้อมูล MARC 21 (ข้อมูลแท็ก)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddBibTab('card')}
                    className={`px-4 py-2.5 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
                      addBibTab === 'card'
                        ? 'bg-white dark:bg-slate-900 border-indigo-600 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    ตัวอย่างบัตรรายการ & แท็ก MARC 21
                  </button>
                </div>

                <div className="pb-2 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-lg font-bold border border-indigo-100 dark:border-indigo-900/60">
                    เลขทะเบียน: {formatAccessionNo(bibForm.accession_no) || suggestNextAccessionNo()}
                  </span>
                  {bibForm.ddc && (
                    <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded-lg font-mono font-bold border border-emerald-100 dark:border-emerald-900/60">
                      Call No: {bibForm.call_number || `${bibForm.ddc} ${bibForm.call_sub}`.trim()}
                    </span>
                  )}
                </div>
              </div>

              {/* TAB 1: MARC 21 Standard Ordered Fields (3-column grid) */}
              {addBibTab === 'fields' && (
                <div className="p-6 space-y-5">
                  {/* OPAC Visibility & Recommended Book Checkboxes + Extra USMARC Field Button */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-6">
                      <label htmlFor="add_show_in_opac" className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                        <input
                          id="add_show_in_opac"
                          type="checkbox"
                          checked={bibForm.show_in_opac !== false}
                          onChange={e => setBibForm(prev => ({ ...prev, show_in_opac: e.target.checked }))}
                          className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rounded cursor-pointer"
                        />
                        <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>แสดงใน OPAC</span>
                      </label>
                      <label htmlFor="add_is_recommended" className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
                        <input
                          id="add_is_recommended"
                          type="checkbox"
                          checked={Boolean(bibForm.is_recommended)}
                          onChange={e => setBibForm(prev => ({ ...prev, is_recommended: e.target.checked }))}
                          className="w-4 h-4 text-amber-500 rounded cursor-pointer"
                        />
                        <Star className={`w-3.5 h-3.5 ${bibForm.is_recommended ? 'fill-amber-400 text-amber-500' : 'text-amber-500'}`} />
                        <span>เพิ่มในหนังสือแนะนำ</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        loadUsmarcSchema();
                        setUsmarcPickerModal(prev => ({ ...prev, isOpen: true, targetMode: 'add', search: '' }));
                      }}
                      className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      เพิ่มฟิลด์ MARC 21 เพิ่มเติม (เขตข้อมูล MARC)
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {/* 020 ISBN */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">020 ISBN</label>
                        {bibForm.isbn.trim() && (
                          <button
                            type="button"
                            onClick={() => void performIdentifierLookup(bibForm.isbn, bibForm.issn_022, { forceApply: true, explicitField: 'isbn' })}
                            className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                            ดึงข้อมูลที่มี
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={bibForm.isbn}
                        onChange={e => setBibForm({ ...bibForm, isbn: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && bibForm.isbn.trim()) {
                            e.preventDefault();
                            void performIdentifierLookup(bibForm.isbn, bibForm.issn_022, { forceApply: true, explicitField: 'isbn' });
                          }
                        }}
                        placeholder="เช่น 9786160403264 (กรอกแล้วดึงข้อมูลเดิมอัตโนมัติ)"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono font-bold text-indigo-700 dark:text-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 022 ISSN */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">022 ISSN</label>
                        {bibForm.issn_022.trim() && (
                          <button
                            type="button"
                            onClick={() => void performIdentifierLookup(bibForm.isbn, bibForm.issn_022, { forceApply: true, explicitField: 'issn' })}
                            className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Search className="w-3 h-3" />
                            ดึงข้อมูลที่มี
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={bibForm.issn_022}
                        onChange={e => setBibForm({ ...bibForm, issn_022: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && bibForm.issn_022.trim()) {
                            e.preventDefault();
                            void performIdentifierLookup(bibForm.isbn, bibForm.issn_022, { forceApply: true, explicitField: 'issn' });
                          }
                        }}
                        placeholder="เช่น 0123-4567 (กรอกแล้วดึงข้อมูลเดิมอัตโนมัติ)"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 082 $a DDC */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">082 $a เลขหมู่หนังสือ (DDC)</label>
                        <button
                          type="button"
                          onClick={() => setIsBibDdcModalOpen(true)}
                          className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <ListFilter className="w-3 h-3" />
                          ตารางหมู่ DDC
                        </button>
                      </div>
                      <input
                        type="text"
                        value={bibForm.ddc}
                        onChange={e => {
                          const ddc = e.target.value;
                          const autoRt = getAutoResourceTypeForDdc(ddc);
                          const autoLoc = getAutoStorageLocationForDdc(ddc);
                          setBibForm(prev => ({
                            ...prev,
                            ddc,
                            call_number: ddc && prev.call_sub ? `${ddc} ${prev.call_sub}` : (ddc || prev.call_sub),
                            ...(autoRt ? { resource_type: autoRt } : {}),
                            ...(autoLoc ? { storage_location: autoLoc, category: autoLoc } : {})
                          }));
                        }}
                        placeholder="เช่น 808.5, 500, ย, ด"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono font-bold text-emerald-700 dark:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
                      />
                    </div>

                    {/* Auto-lookup status banner for 020 ISBN / 022 ISSN */}
                    {identifierLookup.status === 'loading' && (
                      <div className="md:col-span-3 sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-xs text-indigo-700 dark:text-indigo-300 font-medium flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>กำลังตรวจสอบข้อมูลบรรณานุกรมจาก {identifierLookup.matchedField === 'issn' ? '022 ISSN' : '020 ISBN'} ในฐานข้อมูล...</span>
                      </div>
                    )}

                    {identifierLookup.status === 'found' && identifierLookup.matchedBook && (
                      <div
                        className={`md:col-span-3 sm:col-span-2 p-3 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          identifierLookup.pendingOverwrite
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 text-xs">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              identifierLookup.pendingOverwrite ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          />
                          <div className="space-y-0.5">
                            <div className="font-bold">
                              {identifierLookup.pendingOverwrite
                                ? `พบข้อมูลบรรณานุกรมเดิมที่ตรงกับ ${identifierLookup.matchedField === 'issn' ? '022 ISSN' : '020 ISBN'} ในระบบ`
                                : `ดึงข้อมูลจาก ${identifierLookup.matchedField === 'issn' ? '022 ISSN' : '020 ISBN'} ที่มีอยู่เดิมมาแสดงอัตโนมัติแล้ว`}
                            </div>
                            <div className="text-[11px] opacity-90">
                              <span className="font-semibold">{identifierLookup.matchedBook.title || '-'}</span>
                              {identifierLookup.matchedBook.author && identifierLookup.matchedBook.author !== '-'
                                ? ` • ผู้แต่ง: ${identifierLookup.matchedBook.author}`
                                : ''}
                              {` • มีในระบบแล้ว ${identifierLookup.existingCount} เล่ม`}
                              {identifierLookup.existingAccessions.length > 0
                                ? ` (เลขทะเบียน: ${identifierLookup.existingAccessions.slice(0, 5).join(', ')}${
                                    identifierLookup.existingAccessions.length > 5 ? ' ...' : ''
                                  })`
                                : ''}
                            </div>
                            {!identifierLookup.pendingOverwrite && (
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                                ระบบเว้นเลขทะเบียนใหม่ให้เป็นตัวเล่มถัดไปอัตโนมัติ (สามารถแก้ไขข้อมูลก่อนบันทึกได้)
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {identifierLookup.pendingOverwrite ? (
                            <button
                              type="button"
                              onClick={() => {
                                applyMatchedBookToBibForm(
                                  identifierLookup.matchedBook,
                                  identifierLookup.matchedField || 'isbn'
                                );
                                setIdentifierLookup(prev => ({
                                  ...prev,
                                  autoFilled: true,
                                  pendingOverwrite: false
                                }));
                                showNotice(`ดึงข้อมูลบรรณานุกรม "${identifierLookup.matchedBook.title || ''}" มาแสดงเรียบร้อยแล้ว`);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              ดึงข้อมูลมาแสดงแทนที่
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const keepIsbn = bibForm.isbn;
                                const keepIssn = bibForm.issn_022;
                                const keepAcc = bibForm.accession_no;
                                identifierAutoFilledRef.current = false;
                                setIsCutterManual(false);
                                setBibForm({
                                  ...createInitialBibForm(),
                                  isbn: keepIsbn,
                                  issn_022: keepIssn,
                                  accession_no: keepAcc,
                                  barcode: keepAcc
                                });
                                setIdentifierLookup(prev => ({
                                  ...prev,
                                  autoFilled: false,
                                  pendingOverwrite: true
                                }));
                              }}
                              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 text-[11px] font-bold cursor-pointer"
                            >
                              ล้างข้อมูลที่ดึงมา
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 082 $b เลขประจำหนังสือ (Cutter) — คำนวณอัตโนมัติจาก 100/110, 245, 260 + ตรวจสอบรายการหลักฐาน */}
                    <div className="md:col-span-3 p-3.5 rounded-2xl bg-emerald-50/40 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            082 $b เลขประจำหนังสือ (Cutter)
                          </label>
                          {sysAuthorInfo.baseCutter && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold border border-emerald-200 dark:border-emerald-800/70">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                              มีในระบบ ({sysAuthorInfo.baseCutter})
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (!sysAuthorInfo.baseCutter) {
                                openAuthorityControlModal('cutter', 'add', bibForm.author || bibForm.author_corporate || bibForm.title);
                                return;
                              }
                              const nextRes = computeSmartCutterFromFields({
                                author: bibForm.author,
                                author_corporate: bibForm.author_corporate,
                                title: bibForm.title,
                                publication_year: bibForm.publication_year,
                                ddc: bibForm.ddc,
                                forceAppendYear: includeYearInCutter
                              });
                              setIsCutterManual(false);
                              setBibForm(prev => ({
                                ...prev,
                                call_sub: nextRes.cutter,
                                call_number: prev.ddc && nextRes.cutter ? `${prev.ddc} ${nextRes.cutter}` : (nextRes.cutter || prev.ddc)
                              }));
                              showNotice(`ใช้เลขผู้แต่งจากฐานข้อมูล (${sysAuthorInfo.baseCutter}) เรียบร้อยแล้ว`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold border border-indigo-200 dark:border-indigo-800/70 cursor-pointer"
                          >
                            <Users className="w-3 h-3" />
                            ใช้เลขในระบบ
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsCutterManual(false);
                              const fresh = computeSmartCutterFromFields({
                                author: bibForm.author,
                                author_corporate: bibForm.author_corporate,
                                title: bibForm.title,
                                publication_year: bibForm.publication_year,
                                ddc: bibForm.ddc,
                                forceAppendYear: includeYearInCutter
                              });
                              setBibForm(prev => ({
                                ...prev,
                                call_sub: fresh.cutter,
                                call_number: prev.ddc && fresh.cutter ? `${prev.ddc} ${fresh.cutter}` : (fresh.cutter || prev.ddc)
                              }));
                              showNotice(`คำนวณเลขประจำหนังสือใหม่: ${fresh.cutter || '-'}`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/45 text-blue-700 dark:text-blue-300 text-[11px] font-bold border border-blue-200 dark:border-blue-800/70 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            คำนวณใหม่ (สูตรมาตรฐาน)
                          </button>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer ml-1">
                            <input
                              type="checkbox"
                              checked={includeYearInCutter}
                              onChange={e => {
                                setIsCutterManual(false);
                                setIncludeYearInCutter(e.target.checked);
                              }}
                              className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 rounded"
                            />
                            แนบปีพิมพ์ 260 ({extractYearDigits(bibForm.publication_year) || 'พ.ศ.'})
                          </label>
                        </div>
                        {renderAuthorityBadgeBtn('cutter', bibForm.call_sub || bibForm.author || bibForm.title)}
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1 max-w-md">
                          <input
                            type="text"
                            value={bibForm.call_sub}
                            onChange={e => {
                              const cutter = e.target.value;
                              setIsCutterManual(true);
                              setBibForm(prev => ({
                                ...prev,
                                call_sub: cutter,
                                call_number: prev.ddc && cutter ? `${prev.ddc} ${cutter}` : (cutter || prev.ddc)
                              }));
                            }}
                            placeholder="สร้างอัตโนมัติจาก 100/110 ผู้แต่ง + 245 ชื่อเรื่อง + 260 ปีพิมพ์"
                            className="w-full pl-3.5 pr-10 py-2 bg-white dark:bg-slate-900 border border-emerald-400 rounded-xl text-sm font-mono font-bold text-emerald-900 dark:text-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!bibForm.call_sub) return;
                              navigator.clipboard?.writeText(bibForm.call_sub);
                              setCopiedAddCutter(true);
                              setTimeout(() => setCopiedAddCutter(false), 1500);
                            }}
                            title="คัดลอกเลข Cutter"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer"
                          >
                            {copiedAddCutter ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                          </button>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          คำนวณจาก: <span className="font-semibold text-slate-800 dark:text-slate-100">100/110 ผู้แต่ง</span> + <span className="font-semibold text-slate-800 dark:text-slate-100">245 ชื่อเรื่อง</span> + <span className="font-semibold text-slate-800 dark:text-slate-100">260 ปีที่พิมพ์</span>
                          {smartCutterState.hasCollision && (
                            <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800/70">
                              พบหนังสือเลขคล้ายกัน {smartCutterState.collisionBooks.length} เล่ม
                              {smartCutterState.yearAppended ? ' (เติมปี 260 แยกฉบับให้แล้ว)' : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 100 ผู้แต่ง (บุคคล) - Repeatable with + */}
                    <div className="md:col-span-3 sm:col-span-2 space-y-2.5">
                      {authors100List.map((authVal, idx) => (
                        <div key={`add100_${idx}`} className="relative" onClick={e => e.stopPropagation()}>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              100 ผู้แต่ง (ชื่อบุคคล) คนที่ {idx + 1}
                            </label>
                            <div className="flex items-center gap-2">
                              {renderAuthorityBadgeBtn('author_100', authVal, undefined, idx)}
                              {idx === 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBibForm(prev => ({
                                      ...prev,
                                      authors_100: [...authors100List, '']
                                    }))
                                  }
                                  title="เพิ่มผู้แต่ง(บุคคล) คนถัดไป"
                                  className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = authors100List.filter((_, i) => i !== idx);
                                    const primary = next[0] || '';
                                    setBibForm(prev => ({
                                      ...prev,
                                      authors_100: next,
                                      author: primary
                                    }));
                                  }}
                                  title="ลบผู้แต่งคนนี้"
                                  className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={authVal}
                            onFocus={() => setOpenInlineSuggestionField(`author_100_${idx}`)}
                            onChange={e => {
                              const val = e.target.value;
                              const next = [...authors100List];
                              next[idx] = val;
                              const primary = next[0] || '';
                              setIsCutterManual(false);
                              setOpenInlineSuggestionField(`author_100_${idx}`);
                              setBibForm(prev => ({
                                ...prev,
                                authors_100: next,
                                author: primary,
                                author_statement:
                                  idx === 0 && (!prev.author_statement || prev.author_statement === prev.author)
                                    ? primary
                                    : prev.author_statement
                              }));
                            }}
                            placeholder="เช่น ไอบราว., โน, จี-ยอง. (คลิกเพื่อดูรายการหลักฐานที่มีอยู่)"
                            className="w-full px-3.5 py-2.5 bg-blue-50/40 dark:bg-blue-950/40 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                          {openInlineSuggestionField === `author_100_${idx}` && (() => {
                            const list = filterSuggestions(authorityCatalog.authors100, authVal);
                            if (list.length === 0) return null;
                            return (
                              <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                {list.map(item => (
                                  <button
                                    key={item.value}
                                    type="button"
                                    onClick={() => {
                                      applyAuthor100ToAddForm(item.value, idx);
                                      setOpenInlineSuggestionField(null);
                                    }}
                                    className="w-full px-3.5 py-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                  >
                                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{item.value}</span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {item.cutter && (
                                        <span className="px-1.5 py-0.5 bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 rounded font-mono text-[10px] font-bold">
                                          {item.cutter}
                                        </span>
                                      )}
                                      <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded text-[10px]">
                                        {item.count > 0 ? `${item.count} เล่ม` : 'มาตรฐาน'}
                                      </span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      ))}
                    </div>

                    {/* 110 ชื่อหน่วยงานหลัก ผู้แต่ง (นิติบุคคล) - Repeatable with + */}
                    <div className="md:col-span-3 sm:col-span-2 space-y-2.5">
                      {corp110List.map((corpVal, idx) => (
                        <div key={`add110_${idx}`} className="relative" onClick={e => e.stopPropagation()}>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              110 ชื่อหน่วยงานหลัก / ผู้แต่ง (นิติบุคคล) ที่ {idx + 1}
                            </label>
                            <div className="flex items-center gap-2">
                              {renderAuthorityBadgeBtn('author_110', corpVal, undefined, idx)}
                              {idx === 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBibForm(prev => ({
                                      ...prev,
                                      corporate_110: [...corp110List, '']
                                    }))
                                  }
                                  title="เพิ่มผู้แต่ง(นิติบุคคล) ที่ถัดไป"
                                  className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = corp110List.filter((_, i) => i !== idx);
                                    setBibForm(prev => ({
                                      ...prev,
                                      corporate_110: next,
                                      author_corporate: next[0] || ''
                                    }));
                                  }}
                                  title="ลบรายการนี้"
                                  className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={corpVal}
                            onFocus={() => setOpenInlineSuggestionField(`author_110_${idx}`)}
                            onChange={e => {
                              const next = [...corp110List];
                              next[idx] = e.target.value;
                              setIsCutterManual(false);
                              setOpenInlineSuggestionField(`author_110_${idx}`);
                              setBibForm(prev => ({
                                ...prev,
                                corporate_110: next,
                                author_corporate: next[0] || ''
                              }));
                            }}
                            placeholder="เช่น กรมศิลปากร, สำนักงานราชบัณฑิตยสภา, กระทรวงศึกษาธิการ หรือ -"
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                          {openInlineSuggestionField === `author_110_${idx}` && (() => {
                            const list = filterSuggestions(authorityCatalog.corporate110, corpVal);
                            if (list.length === 0) return null;
                            return (
                              <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                {list.map(item => (
                                  <button
                                    key={item.value}
                                    type="button"
                                    onClick={() => {
                                      applyAuthor110ToAddForm(item.value, idx);
                                      setOpenInlineSuggestionField(null);
                                    }}
                                    className="w-full px-3.5 py-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                  >
                                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{item.value}</span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {item.cutter && (
                                        <span className="px-1.5 py-0.5 bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 rounded font-mono text-[10px] font-bold">
                                          {item.cutter}
                                        </span>
                                      )}
                                      <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded text-[10px]">
                                        {item.count > 0 ? `${item.count} เล่ม` : 'มาตรฐาน'}
                                      </span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      ))}
                    </div>

                    {/* 245 $a : $b */}
                    <div className="md:col-span-3">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        245 $a : $b = 246 $a (ชื่อเรื่องเต็ม / ชื่อเรื่องคู่ขนาน) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={bibForm.title}
                        onChange={e => setBibForm({ ...bibForm, title: e.target.value })}
                        placeholder="เช่น 46 วิธี ฝึกวันละนิด ฉลาดคิด ฉลาดพูด"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 245 $c ส่วนแจ้งความรับผิดชอบ */}
                    <div className="md:col-span-3">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                        245 $c ส่วนแจ้งความรับผิดชอบ (ชื่อผู้แต่งอย่างเดียว ไม่ใส่ชื่อผู้วาดภาพประกอบ และชื่อผู้แปล)
                      </label>
                      <input
                        type="text"
                        value={bibForm.author_statement}
                        onChange={e => setBibForm({ ...bibForm, author_statement: e.target.value })}
                        placeholder="เช่น โน, จี-ยอง."
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 246 ชื่อเรื่องคู่ขนาน/เพิ่มเติม (Repeatable +) */}
                    <div className="md:col-span-3 space-y-2">
                      {titles246List.map((t246Val, idx) => (
                        <div key={`add246_${idx}`}>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              246 (Ind1=3, Ind2=1) $a :$b (ชื่อเรื่องคู่ขนาน/เพิ่มเติม ที่ {idx + 1})
                            </label>
                            {idx === 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setBibForm(prev => ({
                                    ...prev,
                                    titles_246: [...titles246List, '']
                                  }))
                                }
                                title="เพิ่มชื่อเรื่องเพิ่มเติม 246"
                                className="w-6 h-6 rounded-full bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = titles246List.filter((_, i) => i !== idx);
                                  setBibForm(prev => ({
                                    ...prev,
                                    titles_246: next,
                                    subtitle: next[0] || ''
                                  }));
                                }}
                                title="ลบรายการนี้"
                                className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={t246Val}
                            onChange={e => {
                              const next = [...titles246List];
                              next[idx] = e.target.value;
                              setBibForm(prev => ({
                                ...prev,
                                titles_246: next,
                                subtitle: next[0] || ''
                              }));
                            }}
                            placeholder="$aTitle :$bSubtitle."
                            className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                        </div>
                      ))}
                    </div>

                    {/* 250 พิมพ์ครั้งที่ */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">250 พิมพ์ครั้งที่ (Edition)</label>
                      <input
                        type="text"
                        list="add_bib_edition_list"
                        value={bibForm.edition}
                        onChange={e => setBibForm({ ...bibForm, edition: e.target.value })}
                        placeholder="เช่น พิมพ์ครั้งที่ 1"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                      <datalist id="add_bib_edition_list">
                        <option value="พิมพ์ครั้งที่ 1" />
                        <option value="พิมพ์ครั้งที่ 2" />
                        <option value="พิมพ์ครั้งที่ 3" />
                        <option value="ฉบับปรับปรุง" />
                      </datalist>
                    </div>

                    {/* 260 $a สถานที่พิมพ์ */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">260 $a สถานที่พิมพ์</label>
                      <input
                        type="text"
                        list="add_bib_pub_place_list"
                        value={bibForm.publication_place}
                        onChange={e => setBibForm({ ...bibForm, publication_place: e.target.value })}
                        placeholder="เช่น กรุงเทพฯ"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                      <datalist id="add_bib_pub_place_list">
                        {authorityCatalog.pubPlaces260a.slice(0, 30).map(pl => (
                          <option key={pl.value} value={pl.value} />
                        ))}
                      </datalist>
                    </div>

                    {/* 260 $b สำนักพิมพ์ + Authority Control */}
                    <div className="relative" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-between gap-1 mb-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">260 $b สำนักพิมพ์</label>
                        {renderAuthorityBadgeBtn('publisher_260b', bibForm.publisher)}
                      </div>
                      <input
                        type="text"
                        value={bibForm.publisher}
                        onFocus={() => setOpenInlineSuggestionField('publisher_260b')}
                        onChange={e => {
                          setOpenInlineSuggestionField('publisher_260b');
                          setBibForm({ ...bibForm, publisher: e.target.value });
                        }}
                        placeholder="เช่น นานมีบุ๊คส์, ซีเอ็ด"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                      {openInlineSuggestionField === 'publisher_260b' && (() => {
                        const list = filterSuggestions(authorityCatalog.publishers260b, bibForm.publisher);
                        if (list.length === 0) return null;
                        return (
                          <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                            {list.map(item => (
                              <button
                                key={item.value}
                                type="button"
                                onClick={() => {
                                  setBibForm(prev => ({
                                    ...prev,
                                    publisher: item.value,
                                    publication_place: item.pubPlace || prev.publication_place
                                  }));
                                  setOpenInlineSuggestionField(null);
                                }}
                                className="w-full px-3.5 py-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{item.value}</span>
                                <span className="flex items-center gap-1 shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                                  {item.pubPlace && <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">{item.pubPlace}</span>}
                                  <span>{item.count > 0 ? `${item.count} เล่ม` : 'มาตรฐาน'}</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 260 $c ปีที่พิมพ์ */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">260 $c ปีที่พิมพ์</label>
                      <input
                        type="text"
                        value={bibForm.publication_year}
                        onChange={e => setBibForm({ ...bibForm, publication_year: e.target.value })}
                        placeholder="เช่น 2567"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 300 $a จำนวนหน้า */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">300 $a จำนวนหน้า</label>
                      <input
                        type="text"
                        value={bibForm.pages}
                        onChange={e => setBibForm({ ...bibForm, pages: e.target.value })}
                        placeholder="เช่น 158 หน้า"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 300 $b ภาพประกอบ */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">300 $b ภาพประกอบ</label>
                      <input
                        type="text"
                        value={bibForm.illustration}
                        onChange={e => setBibForm({ ...bibForm, illustration: e.target.value })}
                        placeholder="เช่น ภาพประกอบ"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 300 $c ขนาดเล่ม */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">300 $c ขนาดเล่ม</label>
                      <input
                        type="text"
                        value={bibForm.dimensions_300c}
                        onChange={e => setBibForm({ ...bibForm, dimensions_300c: e.target.value })}
                        placeholder="เช่น 21 ซม."
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 490 ชุด / ซีรีส์ + Authority Control */}
                    <div className="md:col-span-2 relative" onClick={e => e.stopPropagation()}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">490 ชื่อชุด / ซีรีส์</label>
                        {renderAuthorityBadgeBtn('series_490', bibForm.series)}
                      </div>
                      <input
                        type="text"
                        value={bibForm.series}
                        onFocus={() => setOpenInlineSuggestionField('series_490')}
                        onChange={e => {
                          setOpenInlineSuggestionField('series_490');
                          setBibForm({ ...bibForm, series: e.target.value });
                        }}
                        placeholder="เช่น การ์ตูนความรู้พัฒนาตนเอง ชุด Girl Power หรือ -"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                      {openInlineSuggestionField === 'series_490' && (() => {
                        const list = filterSuggestions(authorityCatalog.series490, bibForm.series);
                        if (list.length === 0) return null;
                        return (
                          <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                            {list.map(item => (
                              <button
                                key={item.value}
                                type="button"
                                onClick={() => {
                                  setBibForm(prev => ({ ...prev, series: item.value }));
                                  setOpenInlineSuggestionField(null);
                                }}
                                className="w-full px-3.5 py-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{item.value}</span>
                                <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded text-[10px] shrink-0">
                                  {item.count > 0 ? `${item.count} เล่ม` : 'มาตรฐาน'}
                                </span>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                    </div>

                    {/* 541 ราคา */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">541 ราคา (บาท)</label>
                      <input
                        type="text"
                        value={bibForm.price}
                        onChange={e => setBibForm({ ...bibForm, price: e.target.value })}
                        placeholder="เช่น 195 บาท"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 505 สารบัญเนื้อหาในเล่ม */}
                    <div className="md:col-span-3">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">505 สารบัญเนื้อหาในเล่ม</label>
                      <textarea
                        rows={2}
                        value={bibForm.note_contents_505}
                        onChange={e => setBibForm({ ...bibForm, note_contents_505: e.target.value })}
                        placeholder="บทที่ 1 ... -- บทที่ 2 ... -- บทที่ 3 ..."
                        className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 520 เรื่องย่อ */}
                    <div className="md:col-span-3">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">520 เรื่องย่อ / สาระสังเขป</label>
                      <textarea
                        rows={2}
                        value={bibForm.description}
                        onChange={e => setBibForm({ ...bibForm, description: e.target.value })}
                        placeholder="คำอธิบายเนื้อหาหรือสาระสำคัญของหนังสือ..."
                        className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>

                    {/* 650 หัวเรื่อง (1..5 + Extra) with Authority Control */}
                    <div className="md:col-span-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Tags className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">650 หัวเรื่อง (Subject Headings)</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setBibForm(prev => ({
                              ...prev,
                              extraSubjects: [...(prev.extraSubjects || []), '']
                            }))
                          }
                          className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 rounded-lg text-[11px] font-bold border border-indigo-200 dark:border-indigo-800/70 cursor-pointer flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          เพิ่มหัวเรื่อง (650) เพิ่มเติม
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {subjectSlots.map(slot => (
                          <div key={slot.key} className="space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{slot.label}</label>
                              {renderAuthorityBadgeBtn('subject_650', (bibForm as any)[slot.key] || '', slot.key)}
                            </div>
                            <input
                              type="text"
                              list="add_bib_subjects_datalist"
                              value={(bibForm as any)[slot.key] || ''}
                              onChange={e => setBibForm(prev => ({ ...prev, [slot.key]: e.target.value }))}
                              placeholder="เลือกหรือพิมพ์หัวเรื่อง เช่น การ์ตูน--เศรษฐศาสตร์"
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                            />
                          </div>
                        ))}

                        {(bibForm.extraSubjects || []).map((val, idx) => (
                          <div key={`extra_${idx}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">650 $a หัวเรื่อง {6 + idx}</label>
                              <div className="flex items-center gap-1.5">
                                {renderAuthorityBadgeBtn('subject_650', val, `extra_${idx}`)}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBibForm(prev => ({
                                      ...prev,
                                      extraSubjects: prev.extraSubjects.filter((_, i) => i !== idx)
                                    }))
                                  }
                                  className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-0.5 cursor-pointer"
                                  title="ลบหัวเรื่องนี้"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              list="add_bib_subjects_datalist"
                              value={val}
                              onChange={e => {
                                const next = [...(bibForm.extraSubjects || [])];
                                next[idx] = e.target.value;
                                setBibForm(prev => ({ ...prev, extraSubjects: next }));
                              }}
                              placeholder="พิมพ์หัวเรื่องเพิ่มเติม..."
                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs"
                            />
                          </div>
                        ))}
                      </div>
                      <datalist id="add_bib_subjects_datalist">
                        {authorityCatalog.subjects650.slice(0, 120).map(s => (
                          <option key={s.value} value={s.value} />
                        ))}
                      </datalist>
                    </div>

                    {/* 700 ผู้ร่วมรับผิดชอบ + บทบาทหน้าที่ + Authority Control (Repeatable +) */}
                    <div className="md:col-span-3 p-4 rounded-2xl bg-indigo-50/40 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/70 space-y-3">
                      {contrib700List.map((contribVal, idx) => {
                        const row700 = parseAddedEntry700Parts(contribVal || '');
                        return (
                          <div key={`add700_${idx}`} className="space-y-2 relative" onClick={e => e.stopPropagation()}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                700 ผู้แต่งร่วม / ผู้แปล / ผู้วาดภาพประกอบ คนที่ {idx + 1} (และบทบาทหน้าที่)
                              </label>
                              <div className="flex items-center gap-2">
                                {renderAuthorityBadgeBtn('contributor_700', contribVal, undefined, idx)}
                                {idx === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setBibForm(prev => ({
                                        ...prev,
                                        contributors_700: [...contrib700List, '']
                                      }))
                                    }
                                    title="เพิ่มผู้แต่งร่วม 700"
                                    className="w-6 h-6 rounded-full bg-white dark:bg-slate-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center justify-center font-bold cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = contrib700List.filter((_, i) => i !== idx);
                                      const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                                      setBibForm(prev => ({
                                        ...prev,
                                        contributors_700: next,
                                        added_entry_700: joined,
                                        co_authors: joined
                                      }));
                                    }}
                                    title="ลบรายการนี้"
                                    className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                              <div className="md:col-span-8 relative">
                                <input
                                  type="text"
                                  value={row700.name}
                                  onFocus={() => setOpenInlineSuggestionField(`contributor_700_${idx}`)}
                                  onChange={e => {
                                    const next = [...contrib700List];
                                    next[idx] = formatAddedEntry700(e.target.value, row700.role);
                                    const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                                    setOpenInlineSuggestionField(`contributor_700_${idx}`);
                                    setBibForm(prev => ({
                                      ...prev,
                                      contributors_700: next,
                                      added_entry_700: joined,
                                      co_authors: joined
                                    }));
                                  }}
                                  placeholder="ระบุชื่อผู้ร่วมรับผิดชอบ (ไม่ต้องใส่คำว่า ผู้แปล/ผู้วาดด้านหน้า)"
                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                                />
                                {openInlineSuggestionField === `contributor_700_${idx}` && (() => {
                                  const list = filterSuggestions(authorityCatalog.contributors700, row700.name);
                                  if (list.length === 0) return null;
                                  return (
                                    <div className="absolute z-30 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                      {list.map(item => (
                                        <button
                                          key={item.value}
                                          type="button"
                                          onClick={() => {
                                            const next = [...contrib700List];
                                            next[idx] = item.value;
                                            const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                                            setBibForm(prev => ({
                                              ...prev,
                                              contributors_700: next,
                                              added_entry_700: joined,
                                              co_authors: joined
                                            }));
                                            setOpenInlineSuggestionField(null);
                                          }}
                                          className="w-full px-3.5 py-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-xs cursor-pointer"
                                        >
                                          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{item.value}</span>
                                          <span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded text-[10px] shrink-0">
                                            {item.count} เล่ม
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  );
                                })()}
                              </div>
                              <div className="md:col-span-4">
                                <select
                                  value={row700.role}
                                  onChange={e => {
                                    const next = [...contrib700List];
                                    next[idx] = attachRoleToAddedEntry700(contribVal || row700.name, e.target.value);
                                    const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
                                    setBibForm(prev => ({
                                      ...prev,
                                      contributors_700: next,
                                      added_entry_700: joined,
                                      co_authors: joined
                                    }));
                                  }}
                                  className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                                >
                                  <option value="">-- เลือกบทบาทหน้าที่ (700 $e) --</option>
                                  {STANDARD_700_ROLES_LIST.map(r => (
                                    <option key={r} value={r}>{r}</option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* ข้อมูลตัวเล่ม & การจัดเก็บ (Holdings & Call Number) */}
                    <div className="md:col-span-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-200">เลขทะเบียน (Accession No.)</label>
                          <button
                            type="button"
                            onClick={() => {
                              const nextAcc = suggestNextAccessionNo();
                              setBibForm(prev => ({ ...prev, accession_no: nextAcc, barcode: nextAcc }));
                            }}
                            className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            สร้างอัตโนมัติ
                          </button>
                        </div>
                        <input
                          type="text"
                          value={bibForm.accession_no}
                          onChange={e => setBibForm({ ...bibForm, accession_no: e.target.value, barcode: e.target.value })}
                          placeholder={`ว่างไว้เพื่อใช้ ${suggestNextAccessionNo()}`}
                          className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">สาขาห้องสมุด</label>
                        <select
                          value={normalizeLibraryBranch(bibForm.library_branch)}
                          onChange={e => setBibForm({ ...bibForm, library_branch: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
                        >
                          {(branchesList && branchesList.length > 0 ? branchesList : getSavedBranches()).map(b => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">ประเภททรัพยากรสารสนเทศ</label>
                        <select
                          value={normalizeResourceType(bibForm.resource_type)}
                          onChange={e => setBibForm({ ...bibForm, resource_type: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
                        >
                          {resourceTypesList.map(rt => (
                            <option key={rt} value={rt}>{rt}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">สถานที่จัดเก็บ</label>
                        <select
                          value={normalizeStorageLocation(bibForm.storage_location || bibForm.category)}
                          onChange={e => {
                            const loc = normalizeStorageLocation(e.target.value);
                            const autoRes = normalizeResourceType(getAutoResourceTypeForStorageLocation(loc, bibForm.ddc));
                            const suggestedDdc = !bibForm.ddc.trim() ? getAutoDdcForStorageLocation(loc) : '';
                            setBibForm(prev => {
                              const nextDdc = suggestedDdc || prev.ddc;
                              return {
                                ...prev,
                                storage_location: loc,
                                category: loc,
                                resource_type: autoRes,
                                ...(suggestedDdc ? { ddc: suggestedDdc } : {}),
                                call_number: nextDdc && prev.call_sub ? `${nextDdc} ${prev.call_sub}` : (nextDdc || prev.call_sub)
                              };
                            });
                          }}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
                        >
                          {storageLocationsList.map(loc => (
                            <option key={loc} value={loc}>{loc}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">สถานภาพตัวเล่ม</label>
                        <select
                          value={bibForm.status || getDefaultBiblioStatus(localBiblioStatuses)}
                          onChange={e => setBibForm({ ...bibForm, status: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
                        >
                          {localBiblioStatuses.map(st => (
                            <option key={st.code} value={st.description}>{st.description}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">เลขเรียกหนังสือ (Call Number)</label>
                        <input
                          type="text"
                          value={bibForm.call_number}
                          onChange={e => setBibForm({ ...bibForm, call_number: e.target.value })}
                          placeholder="เช่น 808.5 น82ส"
                          className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono font-bold text-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">990 แหล่งที่ได้รับ</label>
                        <input
                          type="text"
                          list="acquisition_source_list_add"
                          value={bibForm.acquisition_source ?? 'สั่งซื้อ'}
                          onChange={e => setBibForm({ ...bibForm, acquisition_source: e.target.value })}
                          placeholder="เช่น สั่งซื้อ, บริจาค, แลกเปลี่ยน"
                          className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm"
                        />
                        <datalist id="acquisition_source_list_add">
                          <option value="สั่งซื้อ" />
                          <option value="บริจาค" />
                          <option value="แลกเปลี่ยน" />
                          <option value="จัดทำเอง" />
                          <option value="สมนาคุณ" />
                          <option value="งบประมาณโรงเรียน" />
                        </datalist>
                      </div>
                    </div>

                    {/* 856 $u URL รูปภาพหน้าปก + ดึงปกหนังสือจริงด้วย AI + Preview */}
                    <div className="md:col-span-3 flex flex-col sm:flex-row items-start sm:items-end gap-4">
                      <div className="flex-1 w-full space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                          856 $u URL รูปภาพหน้าปก
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={bibForm.cover_image}
                            onChange={e => setBibForm({ ...bibForm, cover_image: e.target.value })}
                            placeholder="วาง URL ลิงก์รูปภาพหน้าปก (.jpg, .png, .webp) หรือกดปุ่มดึงปกหนังสือจริงด้วย AI"
                            className="flex-1 min-w-[260px] px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl text-sm font-mono"
                          />
                          <button
                            type="button"
                            disabled={isFetchingBibCover}
                            onClick={() => handleFetchAiCoverForBibForm('add')}
                            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            {isFetchingBibCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                            ดึงปกหนังสือจริงด้วย AI
                          </button>
                          {bibForm.cover_image.trim() && (
                            <button
                              type="button"
                              onClick={() => setBibForm({ ...bibForm, cover_image: '' })}
                              className="px-3 py-2.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/45 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                            >
                              ล้างรูป
                            </button>
                          )}
                        </div>
                      </div>
                      {bibForm.cover_image.trim() && (
                        <img
                          key={bibForm.cover_image.trim()}
                          src={bibForm.cover_image.trim()}
                          alt="ตัวอย่างหน้าปก"
                          referrerPolicy="no-referrer"
                          className="w-16 h-22 object-cover rounded-lg border border-slate-200 dark:border-slate-700/80 shadow-2xs shrink-0"
                          onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                        />
                      )}
                    </div>

                    {/* 538 & 856 E-book URL / Google Drive File Upload */}
                    <EbookMarcSection
                      variant="add"
                      value={addEbookForm}
                      onChange={setAddEbookForm}
                      onNotice={showNotice}
                    />

                    {/* ฟิลด์ MARC 21 เพิ่มเติม (USMARC) */}
                    <div className="md:col-span-3 p-4 rounded-2xl bg-indigo-50/30 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/70 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                          ฟิลด์ MARC 21 เพิ่มเติม (เลือกจากตารางมาตรฐาน USMARC)
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            loadUsmarcSchema();
                            setUsmarcPickerModal(prev => ({ ...prev, isOpen: true, targetMode: 'add', search: '' }));
                          }}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          เพิ่มฟิลด์ MARC 21 เพิ่มเติม (เขตข้อมูล MARC)
                        </button>
                      </div>
                      {addExtraMarcFields.length === 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          หากต้องการเพิ่มแท็ก MARC 21 นอกเหนือจากช่องพื้นฐาน (เช่น 040, 041, 240, 500, 504, 651) คลิกปุ่มด้านขวาเพื่อเลือกจากเขตข้อมูล MARC
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {addExtraMarcFields.map((ef, idx) => (
                            <div key={ef.id || idx} className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80">
                              <input
                                type="text"
                                maxLength={3}
                                value={ef.tagID}
                                onChange={e => {
                                  const next = [...addExtraMarcFields];
                                  next[idx] = { ...ef, tagID: e.target.value };
                                  setBibForm(prev => ({ ...prev, extra_marc_fields: next }));
                                }}
                                className="w-16 px-2 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono font-bold text-indigo-700 dark:text-indigo-300 text-center text-xs"
                                placeholder="Tag"
                              />
                              <input
                                type="text"
                                maxLength={1}
                                value={ef.indc1}
                                onChange={e => {
                                  const next = [...addExtraMarcFields];
                                  next[idx] = { ...ef, indc1: e.target.value };
                                  setBibForm(prev => ({ ...prev, extra_marc_fields: next }));
                                }}
                                className="w-10 px-1.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-center text-xs"
                                placeholder="I1"
                              />
                              <input
                                type="text"
                                maxLength={1}
                                value={ef.indc2}
                                onChange={e => {
                                  const next = [...addExtraMarcFields];
                                  next[idx] = { ...ef, indc2: e.target.value };
                                  setBibForm(prev => ({ ...prev, extra_marc_fields: next }));
                                }}
                                className="w-10 px-1.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-center text-xs"
                                placeholder="I2"
                              />
                              <input
                                type="text"
                                value={ef.data}
                                onChange={e => {
                                  const next = [...addExtraMarcFields];
                                  next[idx] = { ...ef, data: e.target.value };
                                  setBibForm(prev => ({ ...prev, extra_marc_fields: next }));
                                }}
                                className="flex-1 min-w-[220px] px-2.5 py-1 border border-slate-300 dark:border-slate-600 rounded font-mono text-xs"
                                placeholder="$a ข้อมูลฟิลด์ย่อย..."
                              />
                              {ef.tagLabel && (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 hidden sm:inline truncate max-w-[180px]" title={ef.tagLabel}>
                                  ({ef.tagLabel})
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const next = addExtraMarcFields.filter((_, i) => i !== idx);
                                  setBibForm(prev => ({ ...prev, extra_marc_fields: next }));
                                }}
                                className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 p-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: ตัวอย่างบัตรรายการ & แท็ก MARC 21 */}
              {addBibTab === 'card' && (
                <div className="p-6 space-y-6">
                  {/* บัตรรายการแบบมาตรฐาน */}
                  <div className="p-5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl space-y-3">
                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      ตัวอย่างบัตรรายการบรรณานุกรม (Bibliographic Card Preview)
                    </h3>
                    <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl p-5 font-serif text-sm text-slate-800 dark:text-slate-100 space-y-2 shadow-2xs">
                      <div className="flex flex-col sm:flex-row gap-4">
                        <div className="w-32 shrink-0 font-mono text-xs font-bold text-indigo-800 dark:text-indigo-300 border-r border-slate-200 dark:border-slate-700/80 pr-3">
                          <div>{bibForm.ddc || '000'}</div>
                          <div>{bibForm.call_sub || '-'}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{bibForm.publication_year || ''}</div>
                        </div>
                        <div className="flex-1 space-y-1.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {bibForm.author || bibForm.author_corporate || 'ไม่ระบุผู้แต่ง'}
                          </div>
                          <div className="pl-4">
                            <span className="font-bold">{bibForm.title || '(ยังไม่ได้กรอกชื่อเรื่อง 245 $a)'}</span>
                            {bibForm.subtitle ? ` : ${bibForm.subtitle}` : ''}
                            {bibForm.author_statement ? ` / ${bibForm.author_statement}.` : ''}
                            {' -- '}
                            {bibForm.edition ? `${bibForm.edition}. -- ` : ''}
                            {bibForm.publication_place || 'กรุงเทพฯ'} : {bibForm.publisher || '-'}, {bibForm.publication_year || '-'}.
                          </div>
                          <div className="pl-4 text-xs text-slate-600 dark:text-slate-300">
                            {bibForm.pages || '-'} : {bibForm.illustration || '-'} ; {bibForm.dimensions_300c || '-'}.
                            {bibForm.series ? ` -- (${bibForm.series})` : ''}
                          </div>
                          {bibForm.isbn && <div className="pl-4 text-xs font-mono">ISBN {bibForm.isbn}</div>}
                          {bibFormMarcRecordPreview.all650Subjects && bibFormMarcRecordPreview.all650Subjects.length > 0 && (
                            <div className="pl-4 text-xs text-slate-700 dark:text-slate-200 pt-1">
                              {bibFormMarcRecordPreview.all650Subjects.map((s, i) => `${i + 1}. ${s}`).join('  ')}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ตารางแท็ก MARC 21 */}
                  <div className="border border-slate-200 dark:border-slate-700/80 rounded-2xl overflow-hidden">
                    <div className="bg-slate-900 dark:bg-slate-700 text-white px-4 py-2.5 text-xs font-bold flex items-center justify-between">
                      <span>ตัวอย่างระเบียนแท็ก MARC 21 ({(bibFormMarcRecordPreview.marc_tags || []).length} แท็ก)</span>
                      <span className="font-mono text-[11px] text-emerald-300">
                        {formatAccessionNo(bibForm.accession_no) || suggestNextAccessionNo()}
                      </span>
                    </div>
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700/80">
                        <tr>
                          <th className="py-2 px-3 text-left w-16">TAG</th>
                          <th className="py-2 px-3 text-left w-14">IND</th>
                          <th className="py-2 px-3 text-left">DATA (SUBFIELDS)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                        {(bibFormMarcRecordPreview.marc_tags || []).map((t, i) => (
                          <tr key={`${t.tagID}_${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                            <td className="py-2 px-3 font-bold text-indigo-700 dark:text-indigo-300">{t.tagID}</td>
                            <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{t.indc1 || '#'}{t.indc2 || '#'}</td>
                            <td className="py-2 px-3 text-slate-800 dark:text-slate-100 break-words">{t.data}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setBibForm(createInitialBibForm());
                    setIsCutterManual(false);
                    setIncludeYearInCutter(false);
                  }}
                  className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  ล้างฟอร์มเริ่มใหม่
                </button>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectSubItemId('adm_search')}
                    className="px-5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingNewBib}
                    className="px-6 py-2 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-xs border border-[#c62818] flex items-center gap-2 cursor-pointer"
                  >
                    {isSavingNewBib ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    {isSavingNewBib ? 'กำลังบันทึกลงฐานข้อมูล...' : 'บันทึกรายการบรรณานุกรม MARC 21'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* =====================================================================
          VIEW 3: ลบหลายบรรณานุกรม (adm_bulk_delete)
         ===================================================================== */}
      {activeSubItemId === 'adm_bulk_delete' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Trash2 className="w-7 h-7 text-rose-600 dark:text-rose-400" />
              <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">ลบหลายบรรณานุกรม</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ค้นหาและเลือกรายการบรรณานุกรมที่ต้องการลบออกเป็นกลุ่มพร้อมกัน
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={selectedBulkIds.size === 0}
              onClick={() => setShowBulkDeleteConfirm(true)}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm cursor-pointer self-start sm:self-auto"
            >
              <Trash2 className="w-4 h-4" />
              <span>ลบรายการที่เลือก ({selectedBulkIds.size} รายการ)</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                กรองและเลือกรายการบรรณานุกรมที่ต้องการลบ
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                เลือกแล้ว {selectedBulkIds.size} รายการ
              </span>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bulkSearchQuery}
                  onChange={e => setBulkSearchQuery(e.target.value)}
                  placeholder="ค้นหาด้วยชื่อเรื่อง, ผู้แต่ง, เลขทะเบียน, บาร์โค้ด หรือ ISBN..."
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
                />
              </div>
              <select
                value={bulkCategoryFilter}
                onChange={e => setBulkCategoryFilter(e.target.value)}
                className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">ทุกสถานที่จัดเก็บ</option>
                {storageLocationsList.map(loc => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <button
                        type="button"
                        onClick={toggleBulkSelectAll}
                        className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        {filteredBulkBooks.slice(0, 100).length > 0 &&
                        filteredBulkBooks.slice(0, 100).every(b => selectedBulkIds.has(b.id)) ? (
                          <CheckSquare className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                    <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                    <th className="py-2.5 px-3">ผู้แต่ง</th>
                    <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                    <th className="py-2.5 px-3">เลขเรียกหนังสือ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredBulkBooks.slice(0, 100).map(b => {
                    const isChecked = selectedBulkIds.has(b.id);
                    return (
                      <tr
                        key={b.id}
                        onClick={() => toggleBulkSelect(b.id)}
                        className={`cursor-pointer transition ${
                          isChecked ? 'bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-50 dark:hover:bg-rose-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-center">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-rose-600 dark:text-rose-400 inline" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 inline" />
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                          {b.accession_no || b.barcode || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">{b.title}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{b.author || '-'}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded text-[11px]">
                            {normalizeStorageLocation(b.category || '')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{b.call_number || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Confirmation Modal */}
          {showBulkDeleteConfirm && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-slate-700/80">
                <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="w-7 h-7 shrink-0" />
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">ยืนยันการลบหลายบรรณานุกรม</h3>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  คุณต้องการลบรายการบรรณานุกรมที่เลือกจำนวนทั้งหมด{' '}
                  <strong className="text-rose-600 dark:text-rose-400 font-bold">{selectedBulkIds.size} รายการ</strong>{' '}
                  ออกจากฐานข้อมูลใช่หรือไม่?
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkDeleteConfirm(false)}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={confirmBulkDeleteAction}
                    className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    ยืนยันลบ {selectedBulkIds.size} รายการ
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          VIEW 4: หนังสือแนะนำ (adm_recommended)
         ===================================================================== */}
      {activeSubItemId === 'adm_recommended' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Award className="w-7 h-7 text-amber-500" />
              <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">จัดการหนังสือแนะนำ (Recommended Books)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  คัดเลือกและกำหนดหนังสือแนะนำประจำห้องสมุดเพื่อแสดงผลในหน้าสืบค้น OPAC
                </p>
              </div>
            </div>
            <span className="px-3.5 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 rounded-full text-xs font-bold">
              หนังสือแนะนำปัจจุบัน: {recommendedIds.length} เล่ม
            </span>
          </div>

          {/* Current Recommended Books Grid */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                รายการหนังสือแนะนำที่กำลังแสดงผล ({recommendedIds.length} รายการ)
              </h3>
            </div>
            <div className="p-4">
              {recommendedIds.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  ยังไม่มีรายการหนังสือแนะนำ กรุณาคลิกปุ่ม "ตั้งเป็นหนังสือแนะนำ" จากตารางด้านล่าง
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {books
                    .filter(b => recommendedIds.includes(b.id))
                    .map(b => (
                      <div
                        key={b.id}
                        className="p-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/40 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500 text-white text-[10px] font-bold mb-1">
                            <Star className="w-3 h-3 fill-white" /> แนะนำ
                          </span>
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{b.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            ผู้แต่ง: {b.author || '-'} | {b.call_number || '-'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleRecommendedBook(b.id)}
                          className="px-2.5 py-1 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          นำออก
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* Search & Toggle Recommended from All Books */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                เลือกหนังสือจากคลังเพื่อตั้งเป็นหนังสือแนะนำ
              </span>
              <input
                type="text"
                value={recSearchQuery}
                onChange={e => setRecSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อเรื่อง, ผู้แต่ง, เลขเรียก..."
                className="w-full sm:w-72 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
              />
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">เลขทะเบียน</th>
                    <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                    <th className="py-2.5 px-3">ผู้แต่ง</th>
                    <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                    <th className="py-2.5 px-3 text-right">สถานะหนังสือแนะนำ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {books
                    .filter(b => {
                      if (!recSearchQuery.trim()) return true;
                      const q = recSearchQuery.toLowerCase();
                      return (
                        String(b.title || '').toLowerCase().includes(q) ||
                        String(b.author || '').toLowerCase().includes(q) ||
                        String(b.call_number || '').toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 60)
                    .map(b => {
                      const isRec = recommendedIds.includes(b.id);
                      return (
                        <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                            {b.accession_no || b.barcode || '-'}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">{b.title}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{b.author || '-'}</td>
                          <td className="py-2.5 px-3">{normalizeStorageLocation(b.category || '')}</td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => toggleRecommendedBook(b.id)}
                              className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                                isRec
                                  ? 'bg-amber-500 text-white shadow-2xs'
                                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-200 hover:text-amber-800 dark:hover:text-amber-300'
                              }`}
                            >
                              {isRec ? '★ แนะนำแล้ว (คลิกเพื่อยกเลิก)' : '+ ตั้งเป็นหนังสือแนะนำ'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 5: นำเข้าบรรณานุกรม (adm_import_bib)
         ===================================================================== */}
      {activeSubItemId === 'adm_import_bib' && (
        <div className="space-y-5">
          {/* Header & Action Links */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/45 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shadow-2xs">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight">การนำเข้าข้อมูลบรรณานุกรม</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    นำเข้าไฟล์ Excel (.xlsx, .xls) หรือ CSV ตามรูปแบบมาตรฐาน MARC 21 (คอลัมน์ ACC เลขทะเบียน – EXTRA2 ประเภททรัพยากร)
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowPasteImportBox(prev => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>{showPasteImportBox ? 'ซ่อนช่องวางข้อมูลจาก Excel' : 'วางข้อมูลจาก Excel (TSV / CSV)'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={downloadSampleExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer transition"
              >
                <FileDown className="w-4 h-4" />
                <span>ไฟล์ต้นแบบ</span>
              </button>
            </div>
          </div>

          {/* Import Result Summary Banner */}
          {importResultSummary && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-sm overflow-hidden">
              <div className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b ${
                importResultSummary.failed > 0 && importResultSummary.imported === 0
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70'
                  : 'bg-[#e8f4f0] dark:bg-emerald-950/35 border-[#d5e8e1] dark:border-emerald-900/50'
              }`}>
                <div className="flex items-center gap-2">
                  {importResultSummary.imported > 0 ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">ผลลัพธ์การนำเข้าข้อมูล</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setImportResultSummary(null)}
                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-white/70 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                  title="ปิดสรุปผล"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    เพิ่มบรรณานุกรมใหม่ {importResultSummary.newBibCount} รายการ
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-indigo-800 dark:text-indigo-300 font-bold text-xs">
                    <Copy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    เพิ่มตัวเล่ม {importResultSummary.addedCopyCount} รายการ
                  </span>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs ${
                    importResultSummary.failed > 0
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
                  }`}>
                    <AlertTriangle className={`w-4 h-4 ${importResultSummary.failed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
                    นำเข้าไม่สำเร็จ {importResultSummary.failed} รายการ
                  </span>
                </div>

                {importResultSummary.failedItems.length > 0 && (
                  <div className="bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl p-3 space-y-1.5">
                    <p className="text-xs font-bold text-rose-800 dark:text-rose-300">รายละเอียดรายการที่นำเข้าไม่สำเร็จ:</p>
                    <ul className="space-y-1 text-xs text-rose-700 dark:text-rose-300 max-h-40 overflow-y-auto">
                      {importResultSummary.failedItems.map((fi, fIdx) => (
                        <li key={fIdx} className="flex items-start gap-2">
                          <span className="font-mono font-bold shrink-0">แถว {fi.row}:</span>
                          <span>
                            [{fi.accession_no}] {fi.title} — <strong>{fi.reason}</strong>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Main Card: Upload Bar + Preview Spreadsheet Table + Defaults + Confirm Trigger */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            {/* ImportFileUpload Control Bar */}
            <div className="p-4 sm:p-5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 shadow-2xs">
                    ImportFileUpload
                  </span>

                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => {
                      setImportResultSummary(null);
                      handleExcelFileUpload(e);
                    }}
                    className="hidden"
                  />

                  <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl overflow-hidden shadow-2xs">
                    <button
                      type="button"
                      onClick={() => importFileInputRef.current?.click()}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs border-r border-slate-300 dark:border-slate-600 cursor-pointer transition"
                    >
                      เลือกไฟล์
                    </button>
                    <span className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300 min-w-[180px] max-w-[280px] truncate">
                      {excelFileName || 'ไม่ได้เลือกไฟล์ใด'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!excelPreviewData.length) {
                        importFileInputRef.current?.click();
                      } else {
                        showNotice(`ไฟล์พร้อมแสดงผลในตารางแล้ว (${excelPreviewData.length} รายการ)`);
                      }
                    }}
                    className="px-5 py-2 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d32f2f] text-white font-bold rounded-full text-xs shadow-sm cursor-pointer transition active:scale-95 flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>UploadFileImport</span>
                  </button>
                </div>

                {excelPreviewData.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 rounded-full text-xs font-bold">
                      พร้อมตรวจสอบ {excelPreviewData.length} รายการ
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        clearExcelPreview();
                        if (importFileInputRef.current) importFileInputRef.current.value = '';
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-slate-200 dark:border-slate-700/80 cursor-pointer transition"
                    >
                      ล้างตาราง
                    </button>
                  </div>
                )}
              </div>

              {/* Optional TSV/CSV Paste Box */}
              {showPasteImportBox && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                    วางแถวข้อมูลที่คัดลอกจาก Excel (คอลัมน์ ACC เลขทะเบียน ถึง EXTRA2 ประเภททรัพยากร):
                  </label>
                  <textarea
                    rows={4}
                    value={csvInput}
                    onChange={e => setCsvInput(e.target.value)}
                    placeholder="วางแถวข้อมูลจาก Excel (คั่นด้วย Tab หรือ Comma) ที่นี่..."
                    className="w-full p-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePasteTsvIntoPreview}
                      disabled={!csvInput.trim()}
                      className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold rounded-lg text-xs cursor-pointer transition"
                    >
                      แสดงในตารางตัวอย่าง
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPasteImportBox(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      ปิด
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* MARC 21 AI Style Spreadsheet Table (ACC to EXTRA2: 31 Columns) */}
            <div className="overflow-x-auto max-h-[430px] border-b border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                <thead className="sticky top-0 z-20 bg-slate-800 text-white font-semibold select-none shadow-md">
                  <tr className="border-b border-slate-700 divide-x divide-slate-700">
                    <th className="p-3 w-12 text-center bg-slate-900 sticky left-0 z-30">
                      #
                    </th>
                    <th className="p-3 w-16 text-center bg-slate-900 sticky left-12 z-30">
                      จัดการ
                    </th>
                    {IMPORT_MARC21_COLUMNS.map((col) => (
                      <th key={col.key} className={`p-3 font-semibold text-slate-200 ${col.width}`}>
                        <div className="flex flex-col">
                          <span className="text-[10px] font-mono text-emerald-400 tracking-wider">
                            {col.tag}
                          </span>
                          <span className="truncate" title={col.label}>
                            {col.label.replace(/\n/g, ' ')}
                          </span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 bg-white dark:bg-slate-900">
                  {resolvedImportPreviewItems.length === 0 ? (
                    <tr>
                      <td colSpan={IMPORT_MARC21_COLUMNS.length + 2} className="p-10 text-center text-slate-400">
                        <FileSpreadsheet className="w-11 h-11 mx-auto mb-2.5 opacity-35 text-emerald-600 dark:text-emerald-400" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">ยังไม่มีข้อมูลรายการบรรณานุกรมในตารางตัวอย่าง</p>
                        <p className="text-xs text-slate-400 mt-1">
                          กรุณาดาวน์โหลด &quot;ไฟล์ต้นแบบ&quot; หรือกด &quot;เลือกไฟล์&quot; (.xlsx, .xls, .csv) เพื่อแสดงข้อมูลตามคอลัมน์ MARC 21
                        </p>
                      </td>
                    </tr>
                  ) : (
                    resolvedImportPreviewItems.map((item, rowIdx) => {
                      const r = item.resolvedRecord;
                      const isErr = item.statusType === 'error';
                      return (
                        <tr
                          key={`import_row_${rowIdx}`}
                          className={`hover:bg-emerald-50/50 dark:hover:bg-emerald-950/40 transition-colors divide-x divide-slate-100 dark:divide-slate-800 ${
                            isErr
                              ? 'bg-rose-50/40 dark:bg-rose-950/40'
                              : rowIdx % 2 === 1
                              ? 'bg-slate-50/40 dark:bg-slate-800/60'
                              : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <td className="p-2.5 text-center font-mono font-bold text-slate-500 dark:text-slate-400 bg-inherit sticky left-0 z-10 shadow-[1px_0_0_0_rgba(0,0,0,0.05)]">
                            {rowIdx + 1}
                          </td>
                          <td className="p-2 text-center bg-inherit sticky left-12 z-10 shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)]">
                            <button
                              type="button"
                              onClick={() => handleRemovePreviewRow(rowIdx)}
                              title="ลบแถวนี้ออกจากการนำเข้า"
                              className="p-1.5 text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/45 rounded-lg transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                          {IMPORT_MARC21_COLUMNS.map((col) => {
                            const val = getImportRowCellValue(r, col.key);
                            if (col.key === 'accession_no') {
                              return (
                                <td key={col.key} className="p-2.5 font-mono">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`font-bold px-1.5 py-0.5 rounded text-xs ${
                                      isErr
                                        ? 'text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/45 border border-rose-300 dark:border-rose-700/80'
                                        : 'text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800'
                                    }`}>
                                      {val || '-'}
                                    </span>
                                    {isErr && (
                                      <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/45 px-1.5 py-0.5 rounded" title={item.statusReason}>
                                        ตรวจสอบ
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            }
                            if (col.key === 'isbn') {
                              return <td key={col.key} className="p-2.5 font-mono text-indigo-700 dark:text-indigo-300 font-semibold">{val || '-'}</td>;
                            }
                            if (col.key === 'title_245a') {
                              return (
                                <td key={col.key} className="p-2.5 font-semibold text-slate-900 dark:text-slate-100 max-w-xs truncate" title={val}>
                                  {val || <span className="text-rose-600 dark:text-rose-400 italic">- ไม่มีชื่อเรื่อง -</span>}
                                </td>
                              );
                            }
                            if (col.key === 'ddc_082a') {
                              return <td key={col.key} className="p-2.5 font-bold font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/40 text-center">{val || '-'}</td>;
                            }
                            if (col.key === 'cutter_082b') {
                              return (
                                <td key={col.key} className="p-2.5 font-mono text-center">
                                  <span className="inline-block bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200/80 dark:border-emerald-800/70 font-bold text-emerald-800 dark:text-emerald-300">
                                    {val || '-'}
                                  </span>
                                </td>
                              );
                            }
                            if (col.key.startsWith('subject_650')) {
                              return (
                                <td key={col.key} className="p-2.5">
                                  {val ? (
                                    <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 font-medium">
                                      {val}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                              );
                            }
                            if (col.key === 'summary_520') {
                              return (
                                <td key={col.key} className="p-2.5 text-slate-600 dark:text-slate-300 max-w-xs truncate" title={val}>
                                  {val || '-'}
                                </td>
                              );
                            }
                            if (col.key === 'status') {
                              return (
                                <td key={col.key} className="p-2.5">
                                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                    val === 'สูญหาย' ? 'bg-rose-100 dark:bg-rose-900/45 text-rose-700 dark:text-rose-300' : 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300'
                                  }`}>
                                    {val || 'อยู่บนชั้น'}
                                  </span>
                                </td>
                              );
                            }
                            if (col.key === 'storage_location' || col.key === 'col3' || col.key === 'col2') {
                              return (
                                <td key={col.key} className="p-2.5 font-medium text-slate-700 dark:text-slate-200">
                                  {val || '-'}
                                </td>
                              );
                            }
                            return (
                              <td key={col.key} className="p-2.5 text-slate-700 dark:text-slate-200 max-w-xs truncate" title={val}>
                                {val || '-'}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* ค่าตั้งต้น (Defaults Section below Table matching Image 1) */}
            <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">ค่าตั้งต้น:</h3>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={overrideDefaultsForAll}
                    onChange={e => setOverrideDefaultsForAll(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 cursor-pointer"
                  />
                  <span>ใช้ค่าตั้งต้นด้านล่างแทนข้อมูลเดิมในไฟล์ทุกแถว (หากไม่ติ๊กจะเติมให้เฉพาะแถวที่เว้นว่าง)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-[200px_minmax(0,380px)] gap-y-3.5 gap-x-4 items-center text-xs">
                <label className="font-bold text-slate-800 dark:text-slate-100">สถานที่จัดเก็บ:</label>
                <select
                  value={importDefaultStorage}
                  onChange={e => setImportDefaultStorage(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 cursor-pointer"
                >
                  {storageLocationsList.map(loc => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>

                <label className="font-bold text-slate-800 dark:text-slate-100">ประเภททรัพยากรสารสนเทศ:</label>
                <select
                  value={importDefaultResourceType}
                  onChange={e => setImportDefaultResourceType(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 cursor-pointer"
                >
                  {resourceTypesList.map(rt => (
                    <option key={rt} value={rt}>{rt}</option>
                  ))}
                </select>

                <label className="font-bold text-slate-800 dark:text-slate-100">แสดงใน OPAC:</label>
                <select
                  value={importDefaultShowInOpac}
                  onChange={e => setImportDefaultShowInOpac(e.target.value as 'true' | 'false')}
                  className="w-36 px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 cursor-pointer"
                >
                  <option value="true">ใช่</option>
                  <option value="false">ไม่ใช่</option>
                </select>

                <label className="font-bold text-slate-800 dark:text-slate-100">สาขาห้องสมุด:</label>
                <select
                  value={importDefaultBranch}
                  onChange={e => setImportDefaultBranch(e.target.value)}
                  className="w-full max-w-[260px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 cursor-pointer"
                >
                  {branchesOptions.map(br => (
                    <option key={br} value={br}>{br}</option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={excelPreviewData.length === 0 || isImporting}
                  onClick={() => setShowImportVerifyModal(true)}
                  className="px-7 py-2.5 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d32f2f] disabled:opacity-45 text-white font-bold rounded-full text-xs shadow-sm cursor-pointer transition active:scale-95 flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>นำเข้าข้อมูล</span>
                </button>
                {excelPreviewData.length === 0 && (
                  <span className="text-xs text-slate-400">
                    กรุณาเลือกไฟล์ Excel/CSV หรือวางข้อมูลเพื่อเปิดหน้าต่างตรวจสอบและยืนยันการนำเข้า
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ===============================================================
              Verification Popup Modal (Image 2 Reference)
             =============================================================== */}
          {showImportVerifyModal && (
            <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6">
              <div className="relative bg-white dark:bg-slate-900 w-full max-w-5xl max-h-[90vh] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div className="px-5 py-3.5 bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                    <div>
                      <h3 className="text-sm font-black">ตรวจสอบรายการข้อมูลบรรณานุกรมก่อนยืนยันนำเข้า</h3>
                      <p className="text-[11px] text-slate-300">
                        ทั้งหมด {resolvedImportPreviewItems.length} รายการ (สาขา: {importDefaultBranch} | แสดงใน OPAC: {importDefaultShowInOpac === 'true' ? 'ใช่' : 'ไม่ใช่'})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowImportVerifyModal(false)}
                    className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center border border-slate-600 cursor-pointer transition"
                    title="ปิดหน้าต่าง"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Modal Body: Cards per item */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-slate-100/70 dark:bg-slate-800/80">
                  {resolvedImportPreviewItems.map((item, idx) => {
                    const r = item.resolvedRecord;
                    const v = (val: any) => {
                      const s = String(val ?? '').trim();
                      return s === '' ? '-' : s;
                    };
                    const verifyRows: Array<{ label: string; value: string }> = [
                      { label: 'เลขทะเบียน', value: v(r.accession_no) },
                      { label: 'ISBN', value: v(r.isbn) },
                      { label: 'ผู้แต่ง (ชื่อบุคคล)', value: v(r.author_personal || r.author) },
                      { label: 'ผู้แต่ง (ชื่อนิติบุคคล)', value: v(r.author_corporate) },
                      { label: 'ชื่อเรื่อง', value: v(r.title_245a || r.title) },
                      { label: 'ส่วนแจ้งความรับผิดชอบ', value: v(r.responsibility_245c || r.author_statement) },
                      { label: 'เลขหมู่หนังสือ', value: v(r.ddc_082a || r.ddc) },
                      { label: 'เลขประจำหนังสือ', value: v(r.cutter_082b || r.call_sub) },
                      { label: 'สถานที่พิมพ์', value: v(r.pub_place || r.publication_place) },
                      { label: 'สำนักพิมพ์', value: v(r.publisher) },
                      { label: 'ปีที่พิมพ์', value: v(r.pub_year || r.publication_year) },
                      { label: 'จำนวนหน้า', value: v(r.pages_300a || r.pages) },
                      { label: 'ภาพประกอบ', value: v(r.illustration_300b || r.illustration) },
                      { label: 'หัวเรื่อง', value: v(r.subject_650a || r.subject) },
                      { label: 'หัวเรื่อง 2', value: v(r.subject_650_2 || r.subject_2) },
                      { label: 'หัวเรื่อง 3', value: v(r.subject_650_3 || r.subject_3) },
                      { label: 'หัวเรื่อง 4', value: v(r.subject_650_4) },
                      { label: 'หัวเรื่อง 5', value: v(r.subject_650_5) },
                      { label: 'จำนวนเล่ม', value: v(r.copies || '1') },
                      { label: 'หมายเหตุทั่วไป', value: v(r.summary_520 || r.description) },
                      { label: 'พิมพ์ครั้งที่', value: v(r.edition_250 || r.edition) },
                      { label: 'ราคา', value: v(r.price_541 || r.price) },
                      { label: 'ชุด', value: v(r.series_490 || r.series) },
                      { label: 'ผู้แปล/ผู้แต่งร่วม', value: v(r.added_entry_700 || r.co_authors) },
                      { label: 'แหล่งที่ได้รับ', value: v(r.acquisition_source) },
                      { label: 'สถานที่จัดเก็บ / ประเภท', value: `${v(r.storage_location)} | ${v(r.resource_type)} (${v(r.library_branch)})` }
                    ];

                    return (
                      <div
                        key={`verify_card_${idx}`}
                        className="rounded-xl border border-slate-800/80 overflow-hidden bg-white dark:bg-slate-900 shadow-sm"
                      >
                        <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-slate-300 dark:border-slate-600 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-black text-slate-900 dark:text-slate-100">
                            รายการที่ : {idx + 1}
                          </span>
                          {item.statusType === 'error' ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 dark:bg-rose-900/45 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700/80">
                              ข้อผิดพลาด: {item.statusReason}
                            </span>
                          ) : item.statusType === 'copy' ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 dark:bg-indigo-900/45 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700/80">
                              เพิ่มตัวเล่ม (พบข้อมูลบรรณานุกรมเดิมในระบบ)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80">
                              เพิ่มบรรณานุกรมใหม่
                            </span>
                          )}
                        </div>
                        <table className="w-full text-xs border-collapse">
                          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/80">
                            {verifyRows.map((vr, vrIdx) => (
                              <tr key={vrIdx}>
                                <td className="w-48 sm:w-56 px-3.5 py-1.5 bg-[#e3e1dc]/65 dark:bg-slate-800/70 font-bold text-slate-800 dark:text-slate-100 align-top border-r border-slate-200 dark:border-slate-700/80">
                                  {vr.label}
                                </td>
                                <td className="px-3.5 py-1.5 bg-slate-50/70 dark:bg-slate-800/60 text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">
                                  {vr.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>

                {/* Modal Footer */}
                <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowImportVerifyModal(false)}
                    disabled={isImporting}
                    className="px-5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-full text-xs cursor-pointer transition"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={handleConfirmVerifiedImport}
                    className="px-8 py-2.5 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d32f2f] disabled:opacity-50 text-white font-bold rounded-full text-xs shadow-md cursor-pointer transition active:scale-95 flex items-center gap-2"
                  >
                    {isImporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>กำลังบันทึกข้อมูล...</span>
                      </>
                    ) : (
                      <span>นำเข้าข้อมูล</span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          VIEW 6: นำเข้าบรรณานุกรม ผ่าน AI (adm_import_ai)
         ===================================================================== */}
      {activeSubItemId === 'adm_import_ai' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
              <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">นำเข้าบรรณานุกรม ผ่าน AI</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  วิเคราะห์ชื่อเรื่องหรือ ISBN ด้วย AI เพื่อสร้างระเบียนบรรณานุกรม เลขหมู่ดิวอี้ เลขผู้แต่ง และสถานที่จัดเก็บอัตโนมัติ
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSwitchToMarc21AI}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer self-start sm:self-auto"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>เปิดตารางปฏิบัติการ MARC 21 AI เต็มรูปแบบ</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ระบุรายการชื่อหนังสือ หรือรหัส ISBN (บรรทัดละ 1 รายการ)
              </h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                    สถานที่จัดเก็บเริ่มต้น (กรณี AI ไม่ระบุหมวดเฉพาะ):
                  </label>
                  <select
                    value={aiDefaultLocation}
                    onChange={e => setAiDefaultLocation(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {storageLocationsList.map(loc => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                  รายการชื่อเรื่อง หรือ ISBN ที่ต้องการให้ AI วิเคราะห์บรรณานุกรม:
                </label>
                <textarea
                  rows={5}
                  value={aiInputText}
                  onChange={e => setAiInputText(e.target.value)}
                  placeholder={`ตัวอย่าง:\nเพราะเป็นวัยรุ่นจึงเจ็บปวด\n9786160451234\nครอบครัวตึ๋งหนืด ตอน ตึ๋งหนืดกู้วิกฤต`}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleAnalyzeWithAI}
                  disabled={isAiGenerating}
                  className="px-6 py-2 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] disabled:opacity-50 text-white font-bold text-xs rounded-full shadow-xs border border-[#c62818] flex items-center gap-2 cursor-pointer"
                >
                  {isAiGenerating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{isAiGenerating ? 'กำลังวิเคราะห์ด้วย AI...' : 'วิเคราะห์บรรณานุกรมด้วย AI'}</span>
                </button>
                {aiGeneratedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveAiGeneratedItems}
                    className="px-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-full shadow-xs cursor-pointer"
                  >
                    บันทึกเข้าคลังหนังสือทั้งหมด ({aiGeneratedItems.length} รายการ)
                  </button>
                )}
              </div>

              {aiGeneratedItems.length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-3">ชื่อเรื่อง</th>
                        <th className="py-2 px-3">ผู้แต่ง</th>
                        <th className="py-2 px-3">เลขเรียกหนังสือ</th>
                        <th className="py-2 px-3">ประเภททรัพยากร</th>
                        <th className="py-2 px-3">สถานที่จัดเก็บ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {aiGeneratedItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{item.title}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{item.author}</td>
                          <td className="py-2 px-3 font-mono font-bold text-emerald-800 dark:text-emerald-300">{item.call_number}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{item.resource_type}</td>
                          <td className="py-2 px-3">
                            <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 rounded text-[11px] font-semibold">
                              {item.category}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 7: นำเข้าข้อมูลจาก Marco หลายรายการ (adm_import_marco)
         ===================================================================== */}
      {activeSubItemId === 'adm_import_marco' && (
        <div className="space-y-6">
          <div className="flex items-center gap-2.5">
            <Folder className="w-7 h-7 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">นำเข้าข้อมูลจาก Marco หลายรายการ</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                นำเข้าข้อมูลบรรณานุกรมแบบกลุ่มจากไฟล์ Marco / MARC (.mrc, .mrk, .txt, .csv) พร้อมกำหนดประเภททรัพยากรและสถานที่จัดเก็บ
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ตั้งค่าการนำเข้าข้อมูลจาก Marco หลายรายการ
              </h3>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                    ประเภททรัพยากรสารสนเทศ:
                  </label>
                  <select
                    value={marcoDefaultResType}
                    onChange={e => setMarcoDefaultResType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {resourceTypesList.map(rt => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                    หมวดหมู่ / สถานที่จัดเก็บ:
                  </label>
                  <select
                    value={marcoDefaultLocation}
                    onChange={e => {
                      const loc = e.target.value;
                      setMarcoDefaultLocation(loc);
                      setMarcoDefaultResType(getAutoResourceTypeForStorageLocation(loc));
                    }}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {storageLocationsList.map(loc => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                    อัปโหลดไฟล์ Marco (.mrk, .mrc, .txt, .csv):
                  </label>
                  <input
                    type="file"
                    accept=".mrk,.mrc,.txt,.csv,.iso"
                    onChange={handleMarcoFileUpload}
                    className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-800 hover:file:bg-amber-100 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block mb-1">
                  หรือวางข้อมูล Marco / MARC Tag หลายรายการที่นี่:
                </label>
                <textarea
                  rows={6}
                  value={marcoRawText}
                  onChange={e => setMarcoRawText(e.target.value)}
                  placeholder={`=020  \\\\$a9786160450000\n=082  04$a500$bก111ว\n=100  1\\$aสมชาย ใจดี\n=245  10$aวิทยาศาสตร์น่ารู้\n=260  \\\\$aกรุงเทพฯ :$bนานมีบุ๊คส์,$c2568`}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleParseMarcoText(marcoRawText)}
                  className="px-6 py-2 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] text-white font-bold text-xs rounded-full shadow-xs border border-[#c62818] cursor-pointer"
                >
                  ตรวจสอบข้อมูล Marco
                </button>
                {marcoPreviewItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleConfirmMarcoImport}
                    className="px-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-full shadow-xs cursor-pointer"
                  >
                    ยืนยันนำเข้าทั้งหมด ({marcoPreviewItems.length} รายการ)
                  </button>
                )}
              </div>

              {marcoPreviewItems.length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2 px-3">ลำดับ</th>
                        <th className="py-2 px-3">ชื่อเรื่อง</th>
                        <th className="py-2 px-3">ผู้แต่ง</th>
                        <th className="py-2 px-3">ISBN</th>
                        <th className="py-2 px-3">เลขเรียกหนังสือ</th>
                        <th className="py-2 px-3">สถานที่จัดเก็บ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {marcoPreviewItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="py-2 px-3 font-mono">{idx + 1}</td>
                          <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{item.title}</td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{item.author}</td>
                          <td className="py-2 px-3 font-mono">{item.isbn || '-'}</td>
                          <td className="py-2 px-3 font-mono font-bold text-slate-800 dark:text-slate-100">{item.call_number}</td>
                          <td className="py-2 px-3">{item.category}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 8A: สแกนคืนหนังสือ (adm_return_book)
         ===================================================================== */}
      {activeSubItemId === 'adm_return_book' && (
        <ReturnBookScanView
          headingTitle="สแกนคืนหนังสือ (Return Book Scan)"
          books={books}
          biblioStatuses={localBiblioStatuses}
          branchesList={branchesOptions}
          gradesSuggestionsList={gradesSuggestionsList}
          currentOperatorUsername={currentOperatorUsername}
          onReturnBook={onReturnBook}
          onShelveReturnBooks={onShelveReturnBooks}
          onQuickCheckoutBook={onQuickCheckoutBook}
          onFallbackEditBook={onEditBook}
          onViewBookDetail={book => {
            setSelectedBook(book);
            onSelectSubItemId('adm_manage_bib');
          }}
          onNotice={msg => showNotice(msg)}
        />
      )}

      {/* =====================================================================
          VIEW 7B: ศูนย์ตรวจสุขภาพฐานข้อมูลหนังสือ (adm_catalog_health)
         ===================================================================== */}
      {activeSubItemId === 'adm_catalog_health' && (
        <CatalogHealthCenter
          books={books}
          biblioStatuses={localBiblioStatuses}
          onEditBook={onEditBook}
          onBulkDeleteBooks={onBulkDeleteBooks}
          onBookUpdatedDirectly={onBookUpdatedDirectly}
          onOpenEditBook={book => {
            setSelectedBook(book);
            onSelectSubItemId('adm_edit_bib');
          }}
          onNotice={msg => showNotice(msg)}
        />
      )}

      {/* =====================================================================
          VIEW 8: เปลี่ยนสถานะหนังสือชำรุด (adm_damaged_status)
         ===================================================================== */}
      {activeSubItemId === 'adm_damaged_status' && (() => {
        const defaultStatusDesc = getDefaultBiblioStatus(localBiblioStatuses);
        const mndDesc = localBiblioStatuses.find(s => s.code.toLowerCase() === 'mnd')?.description || 'ชำรุด รอซ่อมแซม';
        const lstDesc = localBiblioStatuses.find(s => s.code.toLowerCase() === 'lst')?.description || 'สูญหาย';
        return (
          <div className="space-y-6">
            <div className="flex items-center gap-2.5">
              <Wrench className="w-7 h-7 text-rose-600 dark:text-rose-400" />
              <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">เปลี่ยนสถานะหนังสือชำรุด / แจ้งหาย / ซ่อมบำรุง</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  กรณีแจ้งหายสำหรับหนังสือที่กำลังถูกยืม ระบบจะทำคืน เปลี่ยนสถานะเป็นสูญหาย และบันทึกราคาหนังสือ + ค่าปรับเกินกำหนดลงในบัญชีค่าปรับของผู้ยืม (member_account) ทันที พร้อมแสดงในรายงานสถานภาพทรัพยากร (หาย/ชำรุด)
                </p>
              </div>
            </div>

            {/* Quick Barcode Status Change Box */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
              <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  เปลี่ยนสถานะหนังสือด่วนด้วยรหัสบาร์โค้ด / เลขทะเบียน:
                </h3>
              </div>
              <form onSubmit={handleQuickBarcodeDamageUpdate} className="p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3 space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">รหัสบาร์โค้ด / เลขทะเบียน:</label>
                  <input
                    type="text"
                    value={damageBarcodeInput}
                    onChange={e => setDamageBarcodeInput(e.target.value)}
                    placeholder="เช่น 000001 หรือ 0000000284"
                    className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-sm font-mono focus:outline-none focus:ring-1 focus:ring-red-500"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">เปลี่ยนสถานภาพเป็น (biblio_status_dm):</label>
                  <select
                    value={damageTargetStatus}
                    onChange={e => setDamageTargetStatus(e.target.value)}
                    className="w-full px-3 py-1.5 bg-gradient-to-b from-white dark:from-slate-900 to-slate-100 dark:to-slate-800 border border-slate-300 dark:border-slate-600 rounded text-xs font-bold text-slate-800 dark:text-slate-100"
                  >
                    {localBiblioStatuses.map(st => (
                      <option key={st.code + st.description} value={st.description}>
                        {st.description}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">หมายเหตุการชำรุด / แจ้งหาย:</label>
                  <input
                    type="text"
                    value={damageNoteInput}
                    onChange={e => setDamageNoteInput(e.target.value)}
                    placeholder="เช่น สันกาวหลุด, ผู้ยืมแจ้งทำหนังสือหาย..."
                    className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={isSubmittingLostReport}
                    className="w-full px-4 py-1.5 bg-gradient-to-b from-[#f85032] to-[#e73827] hover:from-[#e73827] hover:to-[#d62818] disabled:opacity-50 text-white font-bold text-xs rounded-full shadow-xs border border-[#c62818] cursor-pointer"
                  >
                    {isSubmittingLostReport ? 'กำลังบันทึก...' : 'บันทึกสถานะ'}
                  </button>
                </div>
              </form>
            </div>

            {/* Summary Banner After Reporting Lost Book */}
            {lastLostReportSummary && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="font-bold text-amber-950 dark:text-amber-200 text-sm">
                    บันทึกแจ้งหนังสือหายเรียบร้อยแล้ว: {lastLostReportSummary.title} ({lastLostReportSummary.barcode})
                  </div>
                  <div className="text-amber-900 dark:text-amber-200">
                    สถานภาพปัจจุบัน: <strong>{lastLostReportSummary.newStatus}</strong> (แสดงในรายงานสถานภาพทรัพยากร หาย/ชำรุด แล้ว)
                    {lastLostReportSummary.wasCheckedOut && (
                      <>
                        {' · '}ทำคืนจากผู้ยืม: <strong>{lastLostReportSummary.borrowerName || '-'}</strong>
                        {' · '}บันทึกลงหน้าค่าปรับ (member_account): ค่าหนังสือ <strong>฿{lastLostReportSummary.bookPrice.toFixed(2)}</strong>
                        {Number(lastLostReportSummary.processingFeeAdded || 0) > 0 && (
                          <>
                            {' + '}ค่าดำเนินการแจ้งหนังสือหาย <strong>฿{Number(lastLostReportSummary.processingFeeAdded).toFixed(2)}</strong>
                          </>
                        )}
                        {lastLostReportSummary.overdueFine > 0 && (
                          <>
                            {' + '}ค่าปรับเกินกำหนด ({lastLostReportSummary.overdueDays} วัน) <strong>฿{lastLostReportSummary.overdueFine.toFixed(2)}</strong>
                          </>
                        )}
                        {' = '}รวม <strong>฿{lastLostReportSummary.totalRecordedFine.toFixed(2)}</strong>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {lastLostReportSummary.resolvedMbrid && onOpenMemberProfile && (
                    <button
                      type="button"
                      onClick={() => onOpenMemberProfile(lastLostReportSummary.resolvedMbrid!)}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap"
                    >
                      เปิดหน้าบัญชีผู้ยืม
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLastLostReportSummary(null)}
                    className="p-1.5 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 cursor-pointer"
                    aria-label="ปิดแถบสรุป"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Table of Books to Change Status */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  รายการหนังสือในระบบ (เล่มที่ถูกยืมออกสามารถกด &ldquo;แจ้งหาย&rdquo; เพื่อทำคืนและบันทึกค่าปรับเข้าบัญชีผู้ยืมได้ทันที)
                </span>
                <input
                  type="text"
                  value={damageSearchFilter}
                  onChange={e => setDamageSearchFilter(e.target.value)}
                  placeholder="ค้นหาชื่อเรื่อง, เลขทะเบียน, ผู้ยืม, สถานภาพ..."
                  className="w-full sm:w-80 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs"
                />
              </div>
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">เลขทะเบียน</th>
                      <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                      <th className="py-2.5 px-3 text-right">ราคา (฿)</th>
                      <th className="py-2.5 px-3">สถานที่จัดเก็บ</th>
                      <th className="py-2.5 px-3 text-center">สถานภาพปัจจุบัน</th>
                      <th className="py-2.5 px-3">ผู้ยืม / หมายเหตุ</th>
                      <th className="py-2.5 px-3 text-right">เปลี่ยนสถานภาพด่วน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {books
                      .filter(b => {
                        if (!damageSearchFilter.trim()) return true;
                        const q = damageSearchFilter.toLowerCase();
                        return (
                          String(b.title || '').toLowerCase().includes(q) ||
                          String(b.accession_no || '').toLowerCase().includes(q) ||
                          String(b.barcode || '').toLowerCase().includes(q) ||
                          String(b.borrower_name || '').toLowerCase().includes(q) ||
                          String(b.status || '').toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 80)
                      .map(b => {
                        const curStatus = resolveBiblioStatusDescription(b.status, localBiblioStatuses);
                        const isCheckedOut = isCheckedOutStatus(curStatus, localBiblioStatuses);
                        const isDefaultAvailable = isAvailableBiblioStatus(curStatus, localBiblioStatuses);
                        const priceVal = parseCatalogBookPrice(b.price);
                        return (
                          <tr key={b.id} className={!isDefaultAvailable ? 'bg-rose-50/40 dark:bg-rose-950/40 hover:bg-rose-50/70 dark:hover:bg-rose-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'}>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-800 dark:text-slate-100">
                              {b.accession_no || b.barcode || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">{b.title}</td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {priceVal > 0 ? (
                                <span className="font-bold text-slate-800 dark:text-slate-100">{priceVal.toFixed(2)}</span>
                              ) : (
                                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">ยังไม่ระบุราคา</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                              {resolveStorageLocationWithDdc(b.storage_location, b.ddc, b.category)}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                  isDefaultAvailable
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                                    : isCheckedOut
                                      ? 'bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80'
                                      : 'bg-rose-100 dark:bg-rose-900/45 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700/80'
                                }`}
                              >
                                {curStatus}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 text-[11px]">
                              {isCheckedOut && b.borrower_name ? (
                                <div>
                                  <div className="font-semibold text-amber-900 dark:text-amber-200">ผู้ยืม: {b.borrower_name}</div>
                                  {b.due_date && <div className="text-[10px] text-slate-500 dark:text-slate-400">กำหนดคืน: {String(b.due_date).slice(0, 10)}</div>}
                                </div>
                              ) : (
                                damageHistoryNotes[b.id]?.note || '-'
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {isCheckedOut ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isSubmittingLostReport}
                                    onClick={() => triggerReportBookLost(b, lstDesc, damageNoteInput.trim())}
                                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                    title="ทำคืนหนังสือ เปลี่ยนสถานะเป็นสูญหาย และบันทึกค่าปรับลงบัญชีผู้ยืมทันที"
                                  >
                                    แจ้งหาย ({lstDesc})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => executeScanReturn(b.accession_no || b.barcode || b.id)}
                                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    สแกนคืนหนังสือ
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await onUpdateBookStatus(b.id, mndDesc);
                                        showNotice(`ตั้งสถานภาพ "${b.title}" เป็น ${mndDesc} เรียบร้อยแล้ว`);
                                      } catch (err: any) {
                                        showNotice(err?.message || 'ไม่สามารถบันทึกสถานะลงฐานข้อมูลได้', 'error');
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    {mndDesc}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSubmittingLostReport}
                                    onClick={() => triggerReportBookLost(b, lstDesc, damageNoteInput.trim())}
                                    className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-white rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    {lstDesc}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await onUpdateBookStatus(b.id, defaultStatusDesc);
                                        showNotice(`คืนสถานภาพ "${b.title}" เป็น ${defaultStatusDesc} เรียบร้อยแล้ว`);
                                      } catch (err: any) {
                                        showNotice(err?.message || 'ไม่สามารถบันทึกสถานะลงฐานข้อมูลได้', 'error');
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                  >
                                    {defaultStatusDesc}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* MODAL: MISSING BOOK PRICE ALERT BEFORE SUBMITTING LOST BOOK */}
            {lostPriceModal && (
              <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-2xl overflow-hidden">
                  <div className="px-5 py-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <h3 className="text-sm font-bold">กรุณาระบุราคาหนังสือก่อนส่งข้อมูลแจ้งหาย</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLostPriceModal(null)}
                      className="p-1 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/45 text-amber-900 dark:text-amber-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <form onSubmit={handleConfirmLostWithPrice} className="p-5 space-y-4 text-xs">
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl text-rose-900 dark:text-rose-200 font-semibold">
                      {lostPriceModal.alertMessage}
                    </div>

                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl space-y-1.5">
                      <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">{lostPriceModal.book.title}</div>
                      <div className="text-slate-600 dark:text-slate-300 font-mono">
                        บาร์โค้ด / เลขทะเบียน: {lostPriceModal.book.accession_no || lostPriceModal.book.barcode || '-'}
                      </div>
                      {lostPriceModal.isCheckedOut && (
                        <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700/80 space-y-1 text-slate-700 dark:text-slate-200">
                          <div>
                            ผู้ยืมปัจจุบัน: <strong>{lostPriceModal.borrowerName || '-'}</strong>
                            {lostPriceModal.borrowerId ? ` (${lostPriceModal.borrowerId})` : ''}
                          </div>
                          {lostPriceModal.dueDate && (
                            <div>วันกำหนดส่ง: <span className="font-mono">{lostPriceModal.dueDate}</span></div>
                          )}
                          {(lostPriceModal.overdueFine || 0) > 0 && (
                            <div className="text-rose-700 dark:text-rose-300 font-bold">
                              ค่าปรับค้างส่งเกินกำหนด ({lostPriceModal.overdueDays} วัน): ฿{Number(lostPriceModal.overdueFine || 0).toFixed(2)} (จะถูกบันทึกเข้าบัญชีผู้ยืมพร้อมราคาหนังสือ)
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 dark:text-slate-100 mb-1">
                        ราคาหนังสือ (บาท) * <span className="font-normal text-slate-500 dark:text-slate-400">(ระบบจะบันทึกกลับไปยังข้อมูลหนังสือและบัญชีค่าปรับผู้ยืม)</span>
                      </label>
                      <input
                        type="number"
                        required
                        min="1"
                        step="0.01"
                        autoFocus
                        value={lostPriceInput}
                        onChange={e => setLostPriceInput(e.target.value)}
                        placeholder="เช่น 175"
                        className="w-full px-3 py-2 border border-amber-400 rounded-lg font-mono text-base font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุเพิ่มเติม (ถ้ามี)</label>
                      <input
                        type="text"
                        value={lostNoteInput}
                        onChange={e => setLostNoteInput(e.target.value)}
                        placeholder="เช่น ผู้ยืมแจ้งทำหายระหว่างเดินทาง"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                      <button
                        type="button"
                        onClick={() => setLostPriceModal(null)}
                        className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-bold cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingLostReport}
                        className="px-5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-lg font-bold cursor-pointer"
                      >
                        {isSubmittingLostReport ? 'กำลังบันทึก...' : 'ยืนยันแจ้งหายและบันทึกค่าปรับ'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
      })()}
      {/* DDC Classification Picker Modal for adm_add_bib */}
      <DdcClassificationModal
        isOpen={isBibDdcModalOpen}
        onClose={() => setIsBibDdcModalOpen(false)}
        onSelectDdc={(ddcCode) => {
          const autoRt = getAutoResourceTypeForDdc(ddcCode);
          const autoLoc = getAutoStorageLocationForDdc(ddcCode);
          setBibForm(prev => ({
            ...prev,
            ddc: ddcCode,
            call_number: ddcCode && prev.call_sub ? `${ddcCode} ${prev.call_sub}` : (ddcCode || prev.call_sub),
            ...(autoRt ? { resource_type: autoRt } : {}),
            ...(autoLoc ? { storage_location: autoLoc, category: autoLoc } : {})
          }));
          setIsBibDdcModalOpen(false);
        }}
      />

      {/* Interactive Authority Control Modal ("การควบคุมรายการหลักฐาน - ตรวจสอบ") */}
      {authorityModal.isOpen && (() => {
        const typeTitleMap: Record<AuthorityControlType, string> = {
          cutter: '082 $b เลขประจำหนังสือ (Cutter) & ผู้แต่ง/ชื่อเรื่อง/ปีพิมพ์',
          author_100: '100 ผู้แต่ง (บุคคล)',
          author_110: '110 ชื่อหน่วยงานหลัก / ผู้แต่ง (นิติบุคคล)',
          publisher_260b: '260 $b สำนักพิมพ์',
          series_490: '490 ชื่อชุด / ซีรีส์',
          subject_650: '650 หัวเรื่อง (Subject Headings) • Authority Control DB',
          contributor_700: '700 ผู้แต่งร่วม / ผู้ร่วมรับผิดชอบ'
        };

        const rawList = (() => {
          switch (authorityModal.type) {
            case 'author_100':
              return authorityCatalog.authors100;
            case 'author_110':
              return authorityCatalog.corporate110;
            case 'publisher_260b':
              return authorityCatalog.publishers260b;
            case 'series_490':
              return authorityCatalog.series490;
            case 'subject_650':
              return authorityCatalog.subjects650.filter(it => {
                if (authoritySourceFilter === 'db') return Boolean(it.fromAuthorityDb);
                if (authoritySourceFilter === 'catalog') return it.count > 0;
                return true;
              });
            case 'contributor_700':
              return authorityCatalog.contributors700;
            case 'cutter':
            default:
              return [...authorityCatalog.authors100, ...authorityCatalog.corporate110];
          }
        })();

        const q = authoritySearchQuery.trim().toLowerCase();
        const filteredEntries = q
          ? rawList.filter(
              it =>
                it.value.toLowerCase().includes(q) ||
                (it.cutter && it.cutter.toLowerCase().includes(q)) ||
                (it.ddc && it.ddc.toLowerCase().includes(q)) ||
                (it.pubPlace && it.pubPlace.toLowerCase().includes(q)) ||
                (it.acid && String(it.acid).includes(q))
            )
          : rawList;

        const exactEntry = q
          ? rawList.find(it => it.value.toLowerCase() === q)
          : undefined;

        const targetAuthor100 = authorityModal.targetMode === 'add'
          ? (bibForm.authors_100?.[0] || bibForm.author)
          : (getBookAuthors100(selectedBook)[0] || selectedBook?.author || '');
        const targetCorp110 = authorityModal.targetMode === 'add'
          ? (bibForm.corporate_110?.[0] || bibForm.author_corporate)
          : (getBookCorporate110(selectedBook)[0] || selectedBook?.author_corporate || '');
        const targetTitle245 = authorityModal.targetMode === 'add' ? bibForm.title : (selectedBook?.title || '');
        const targetYear260 = authorityModal.targetMode === 'add' ? bibForm.publication_year : (selectedBook?.publication_year || '');
        const targetDdc082 = authorityModal.targetMode === 'add' ? bibForm.ddc : (selectedBook?.ddc || '');

        const liveSmartCutter = computeSmartCutterFromFields({
          author: targetAuthor100,
          author_corporate: targetCorp110,
          title: targetTitle245,
          publication_year: targetYear260,
          ddc: targetDdc082,
          forceAppendYear: includeYearInCutter
        });

        const matchingCutterRecords = authorityModal.type === 'cutter'
          ? combinedAuthorityMarcRecords
              .filter(r => {
                const rc = String(r.cutter_082b || '').toLowerCase();
                const ra = String(r.author_personal || '').toLowerCase();
                const rcorp = String(r.author_corporate || '').toLowerCase();
                const rt = String(r.title_245a || '').toLowerCase();
                if (!q) {
                  return liveSmartCutter.baseOnly && rc.startsWith(liveSmartCutter.baseOnly.toLowerCase().slice(0, 3));
                }
                return rc.includes(q) || ra.includes(q) || rcorp.includes(q) || rt.includes(q);
              })
              .slice(0, 40)
          : [];

        const applySelectedAuthorityItem = (entry: {
          value: string;
          cutter?: string;
          ddc?: string;
          pubPlace?: string;
          role?: string;
        }) => {
          const rIdx = authorityModal.rowIndex ?? 0;
          if (authorityModal.targetMode === 'add') {
            if (authorityModal.type === 'author_100') {
              applyAuthor100ToAddForm(entry.value, rIdx);
            } else if (authorityModal.type === 'author_110') {
              applyAuthor110ToAddForm(entry.value, rIdx);
            } else if (authorityModal.type === 'publisher_260b') {
              setBibForm(prev => ({
                ...prev,
                publisher: entry.value,
                publication_place: entry.pubPlace || prev.publication_place
              }));
            } else if (authorityModal.type === 'series_490') {
              setBibForm(prev => ({ ...prev, series: entry.value }));
            } else if (authorityModal.type === 'subject_650') {
              const slot = authorityModal.subjectSlot || 'subject';
              setBibForm(prev => {
                const nextDdc = !prev.ddc.trim() && entry.ddc ? entry.ddc : prev.ddc;
                const nextCall = nextDdc && prev.call_sub ? `${nextDdc} ${prev.call_sub}` : prev.call_number;
                if (slot.startsWith('extra_')) {
                  const idx = parseInt(slot.replace('extra_', ''), 10);
                  const arr = [...(prev.extraSubjects || [])];
                  if (!Number.isNaN(idx)) arr[idx] = entry.value;
                  return { ...prev, extraSubjects: arr, ddc: nextDdc, call_number: nextCall };
                }
                return { ...prev, [slot]: entry.value, ddc: nextDdc, call_number: nextCall };
              });
            } else if (authorityModal.type === 'contributor_700') {
              setBibForm(prev => {
                const arr = [...(prev.contributors_700 && prev.contributors_700.length > 0 ? prev.contributors_700 : [prev.added_entry_700 || ''])];
                arr[rIdx] = entry.value;
                const joined = arr.map(v => v.trim()).filter(Boolean).join(' ; ');
                return {
                  ...prev,
                  contributors_700: arr,
                  added_entry_700: joined,
                  co_authors: joined
                };
              });
            } else if (authorityModal.type === 'cutter') {
              const nextCutter = entry.cutter
                ? `${entry.cutter}${getAuthorTitleWorkMark(bibForm.title || 'หนังสือ')}`
                : liveSmartCutter.cutter;
              setIsCutterManual(false);
              setBibForm(prev => ({
                ...prev,
                author: isCorporateAuthor(entry.value) ? prev.author : entry.value,
                author_corporate: isCorporateAuthor(entry.value) ? entry.value : prev.author_corporate,
                call_sub: nextCutter,
                call_number: prev.ddc && nextCutter ? `${prev.ddc} ${nextCutter}` : (nextCutter || prev.ddc)
              }));
            }
          } else if (selectedBook) {
            if (authorityModal.type === 'author_100') {
              const next = [...getBookAuthors100(selectedBook)];
              next[rIdx] = entry.value;
              setSelectedBook({ ...selectedBook, authors_100: next, author: next[0] || '' });
            } else if (authorityModal.type === 'author_110') {
              const next = [...getBookCorporate110(selectedBook)];
              next[rIdx] = entry.value;
              setSelectedBook({ ...selectedBook, corporate_110: next, author_corporate: next[0] || '' });
            } else if (authorityModal.type === 'publisher_260b') {
              setSelectedBook({
                ...selectedBook,
                publisher: entry.value,
                publication_place: entry.pubPlace || selectedBook.publication_place
              });
            } else if (authorityModal.type === 'series_490') {
              setSelectedBook({ ...selectedBook, series: entry.value });
            } else if (authorityModal.type === 'subject_650') {
              const next = [...getBookSubjects650(selectedBook)];
              next[rIdx] = entry.value;
              const clean = next.map(s => String(s || '').trim()).filter(s => s && s !== '-');
              setSelectedBook({
                ...selectedBook,
                subjects_650: next,
                subject: next[0] ?? '',
                subject_2: next[1] ?? '',
                subject_3: next[2] ?? '',
                subject_650_4: next[3] ?? '',
                subject_650_5: next[4] ?? '',
                extraSubjects: clean.slice(5),
                all650Subjects: clean,
                ddc: !selectedBook.ddc && entry.ddc ? entry.ddc : selectedBook.ddc
              });
            } else if (authorityModal.type === 'contributor_700') {
              const next = [...getBookContributors700(selectedBook)];
              next[rIdx] = entry.value;
              const joined = next.map(v => v.trim()).filter(Boolean).join(' ; ');
              setSelectedBook({
                ...selectedBook,
                contributors_700: next,
                added_entry_700: joined,
                co_authors: joined
              });
            } else if (authorityModal.type === 'cutter') {
              const nextCutter = entry.cutter
                ? `${entry.cutter}${getAuthorTitleWorkMark(selectedBook.title || 'หนังสือ')}`
                : liveSmartCutter.cutter;
              setSelectedBook({
                ...selectedBook,
                call_sub: nextCutter,
                call_number: `${selectedBook.ddc || '000'} ${nextCutter}`.trim()
              });
            }
          }
          showNotice(`ใช้รายการหลักฐาน "${entry.value}" เรียบร้อยแล้ว`);
          setAuthorityModal(prev => ({ ...prev, isOpen: false }));
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-[#e14b46]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      การควบคุมรายการหลักฐาน (Authority Control)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {typeTitleMap[authorityModal.type]} • ตรวจสอบและเลือกรายการที่มีอยู่แล้วในฐานข้อมูล
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      loadAuthorityRecordsFromDb(true);
                      loadAuthorityDbRows(true);
                    }}
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${(isLoadingAuthority || isLoadingAuthorityDb) ? 'animate-spin' : ''}`} />
                    รีเฟรช
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthorityModal(prev => ({ ...prev, isOpen: false }))}
                    className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Search & Status Banner */}
              <div className="p-4 border-b border-slate-200 dark:border-slate-700/80 space-y-3 bg-white dark:bg-slate-900">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={authoritySearchQuery}
                    onChange={e => setAuthoritySearchQuery(e.target.value)}
                    placeholder="พิมพ์คำค้นหาเพื่อตรวจสอบรายการที่มีในระบบ (หรือเลขหมู่ DDC)..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-600 rounded-xl text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>

                {authorityModal.type === 'subject_650' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAuthoritySourceFilter('all')}
                        className={`px-2.5 py-1 rounded-full font-bold border cursor-pointer ${
                          authoritySourceFilter === 'all'
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        ทั้งหมด ({authorityCatalog.subjects650.length.toLocaleString()})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthoritySourceFilter('db')}
                        className={`px-2.5 py-1 rounded-full font-bold border cursor-pointer ${
                          authoritySourceFilter === 'db'
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70 hover:bg-purple-100 dark:hover:bg-purple-900/45'
                        }`}
                      >
                        🏛️ ตาราง Authority Control ({authorityDbRows.length.toLocaleString()})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthoritySourceFilter('catalog')}
                        className={`px-2.5 py-1 rounded-full font-bold border cursor-pointer ${
                          authoritySourceFilter === 'catalog'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/45'
                        }`}
                      >
                        📚 จากบรรณานุกรม ({authorityCatalog.subjects650.filter(s => s.count > 0).length.toLocaleString()})
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={isSyncingAuthoritySubjects}
                      onClick={handleSyncAllSubjectsToAuthorityDb}
                      className="px-3 py-1 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {isSyncingAuthoritySubjects ? <Loader2 className="w-3 h-3 animate-spin" /> : <Database className="w-3 h-3" />}
                      บันทึกหัวเรื่องในระบบลง Authority Control
                    </button>
                  </div>
                )}

                {q && (
                  <div
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border ${
                      exactEntry
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <span>
                      {exactEntry
                        ? `✅ พบรายการ "${exactEntry.value}" ตรงกันในระบบแล้ว (${
                            exactEntry.fromAuthorityDb
                              ? `Authority DB #${exactEntry.acid || '-'}`
                              : exactEntry.count > 0
                                ? `ใช้แล้ว ${exactEntry.count} เล่ม`
                                : 'รายการมาตรฐานห้องสมุด'
                          })`
                        : `ℹ️ ไม่พบ "${authoritySearchQuery}" ตรงกันทุกตัวอักษร — พบรายการที่คล้ายกัน ${filteredEntries.length} รายการด้านล่าง`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {exactEntry && (
                        <button
                          type="button"
                          onClick={() => applySelectedAuthorityItem(exactEntry)}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          ใช้รายการนี้เลย
                        </button>
                      )}
                      {authorityModal.type === 'subject_650' && (!exactEntry || !exactEntry.fromAuthorityDb) && (
                        <button
                          type="button"
                          onClick={() => handleAddSingleAuthorityToDb(authoritySearchQuery.trim(), targetDdc082)}
                          className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          + บันทึก "{authoritySearchQuery.trim()}" ลงตาราง Authority Control
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {authorityModal.type === 'cutter' && (
                  <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-indigo-900 dark:text-indigo-200">
                        ผลการคำนวณเลขประจำหนังสืออัตโนมัติ (100/110 + 245 + 260):{' '}
                        <span className="font-mono text-sm text-emerald-700 dark:text-emerald-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70">
                          {liveSmartCutter.cutter || '-'}
                        </span>
                      </span>
                      {liveSmartCutter.cutter && (
                        <button
                          type="button"
                          onClick={() => {
                            if (authorityModal.targetMode === 'add') {
                              setIsCutterManual(false);
                              setBibForm(prev => ({
                                ...prev,
                                call_sub: liveSmartCutter.cutter,
                                call_number: prev.ddc ? `${prev.ddc} ${liveSmartCutter.cutter}` : liveSmartCutter.cutter
                              }));
                            } else if (selectedBook) {
                              setSelectedBook({
                                ...selectedBook,
                                call_sub: liveSmartCutter.cutter,
                                call_number: `${selectedBook.ddc || '000'} ${liveSmartCutter.cutter}`.trim()
                              });
                            }
                            showNotice(`ใช้เลขประจำหนังสือ "${liveSmartCutter.cutter}" เรียบร้อยแล้ว`);
                            setAuthorityModal(prev => ({ ...prev, isOpen: false }));
                          }}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          ใช้เลขที่คำนวณนี้
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                      ผู้แต่ง: <b>{targetAuthor100 || targetCorp110 || '-'}</b> • ชื่อเรื่อง: <b>{targetTitle245 || '-'}</b> • ปีพิมพ์: <b>{targetYear260 || '-'}</b>
                      {liveSmartCutter.hasCollision && ` • ⚠️ พบหนังสือเลขใกล้เคียงในระบบ ${liveSmartCutter.collisionBooks.length} เล่ม`}
                    </p>
                  </div>
                )}
              </div>

              {/* Scrollable Authority Results */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-slate-50/50 dark:bg-slate-800/60">
                {authorityModal.type === 'cutter' && matchingCutterRecords.length > 0 && (
                  <div className="mb-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 px-1">
                      หนังสือที่มีเลขประจำหนังสือ / ผู้แต่งใกล้เคียงในฐานข้อมูล ({matchingCutterRecords.length} รายการ)
                    </div>
                    {matchingCutterRecords.map(rec => (
                      <div
                        key={`cutter_rec_${rec.id}`}
                        className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between gap-3 hover:border-indigo-300 dark:hover:border-indigo-700/80"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 rounded font-mono text-xs font-bold">
                              {rec.ddc_082a || '-'} {rec.cutter_082b || '-'}
                            </span>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{rec.title_245a || '-'}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            100/110: {rec.author_personal !== '-' ? rec.author_personal : (rec.author_corporate || '-')} • 260 $c: {rec.pub_year || '-'} • ทะเบียน: {rec.accession_no || '-'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const cVal = String(rec.cutter_082b || '').trim();
                            if (!cVal || cVal === '-') return;
                            if (authorityModal.targetMode === 'add') {
                              setIsCutterManual(true);
                              setBibForm(prev => ({
                                ...prev,
                                call_sub: cVal,
                                call_number: prev.ddc ? `${prev.ddc} ${cVal}` : cVal
                              }));
                            } else if (selectedBook) {
                              setSelectedBook({
                                ...selectedBook,
                                call_sub: cVal,
                                call_number: `${selectedBook.ddc || '000'} ${cVal}`.trim()
                              });
                            }
                            showNotice(`คัดลอกเลข Cutter "${cVal}" มาใช้งานแล้ว`);
                            setAuthorityModal(prev => ({ ...prev, isOpen: false }));
                          }}
                          className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-700 dark:text-slate-200 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-colors"
                        >
                          ใช้เลขนี้
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {filteredEntries.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 text-sm">
                    ไม่พบรายการหลักฐานที่ตรงกับคำค้นหา
                  </div>
                ) : (
                  filteredEntries.slice(0, 150).map(entry => (
                    <div
                      key={`${entry.acid || ''}_${entry.value}`}
                      className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between gap-3 hover:border-indigo-300 dark:hover:border-indigo-700/80 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{entry.value}</span>
                          {entry.fromAuthorityDb && (
                            <span className="px-2 py-0.5 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 rounded-full text-[10px] font-bold border border-purple-200 dark:border-purple-800/70">
                              🏛️ Authority Control {entry.acid ? `#${entry.acid}` : ''}
                            </span>
                          )}
                          {entry.count > 0 ? (
                            <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-full text-[10px] font-bold border border-indigo-100 dark:border-indigo-900/60">
                              มีในระบบ {entry.count} เล่ม
                            </span>
                          ) : !entry.fromAuthorityDb ? (
                            <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-full text-[10px] font-semibold">
                              รายการมาตรฐาน
                            </span>
                          ) : null}
                          {entry.cutter && (
                            <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded font-mono text-[10px] font-bold border border-emerald-200 dark:border-emerald-800/70">
                              Cutter: {entry.cutter}
                            </span>
                          )}
                          {entry.ddc && (
                            <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 rounded font-mono text-[10px] font-bold border border-amber-200 dark:border-amber-800/70">
                              DDC: {entry.ddc}
                            </span>
                          )}
                          {entry.pubPlace && (
                            <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded text-[10px]">
                              สถานที่พิมพ์: {entry.pubPlace}
                            </span>
                          )}
                        </div>
                        {entry.sampleTitles.length > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            ตัวอย่าง: {entry.sampleTitles.join(' / ')}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => applySelectedAuthorityItem(entry)}
                        className="px-3.5 py-1.5 bg-[#e14b46] hover:bg-[#c9302c] text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        เลือกใช้รายการนี้
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* USMARC Tree Field Picker Modal ("เขตข้อมูล MARC" matching image_66070577.png) */}
      {usmarcPickerModal.isOpen && (() => {
        const blocks = usmarcSchema?.blocks || [];
        const tags = usmarcSchema?.tags || [];
        const subfields = usmarcSchema?.subfields || [];
        const indicators = usmarcSchema?.indicators || [];
        const searchQ = usmarcPickerModal.search.trim().toLowerCase();

        const addExtraMarcRow = (tagStr: string, tagDesc: string, subfieldCd = 'a', sfDesc = '') => {
          const newEntry = {
            id: `usmarc_${tagStr}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            tagID: tagStr,
            tagLabel: sfDesc ? `${tagDesc} — $${subfieldCd} ${sfDesc}` : tagDesc,
            indc1: ' ',
            indc2: ' ',
            data: `$${subfieldCd} `
          };
          if (usmarcPickerModal.targetMode === 'marc_table') {
            setEditMarcRows(prev => [
              ...prev,
              {
                id: newEntry.id,
                tagID: tagStr,
                indc1: '',
                indc2: '',
                data: `$${subfieldCd}`
              }
            ]);
            setEditingMarcRowId(newEntry.id);
            setEditMarcDirty(true);
          } else if (usmarcPickerModal.targetMode === 'add') {
            setBibForm(prev => ({
              ...prev,
              extra_marc_fields: [...(prev.extra_marc_fields || []), newEntry]
            }));
          } else if (selectedBook) {
            setSelectedBook({
              ...selectedBook,
              extra_marc_fields: [...getBookExtraMarcFields(selectedBook), newEntry]
            });
          }
          showNotice(`เพิ่มฟิลด์ MARC ${tagStr} $${subfieldCd} (${tagDesc}) เรียบร้อยแล้ว`);
          setUsmarcPickerModal(prev => ({ ...prev, isOpen: false }));
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-600 shadow-2xl w-full max-w-2xl max-h-[86vh] flex flex-col overflow-hidden">
              {/* Top Navy Header matching reference screenshot (image_66070577.png) */}
              <div className="px-5 py-3 bg-[#002244] text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-sky-300" />
                  <h3 className="text-sm font-bold">เขตข้อมูล MARC (USMARC)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setUsmarcPickerModal(prev => ({ ...prev, isOpen: false }))}
                  className="text-xs text-sky-200 hover:text-white underline font-semibold cursor-pointer"
                >
                  ปิดหน้าต่างนี้
                </button>
              </div>

              {/* Search Filter */}
              <div className="p-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={usmarcPickerModal.search}
                    onChange={e => setUsmarcPickerModal(prev => ({ ...prev, search: e.target.value }))}
                    placeholder="ค้นหาแท็ก MARC หรือคำอธิบาย (เช่น 040, 240, 500, 504, 651)..."
                    className="w-full pl-9 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadUsmarcSchema(true)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingUsmarcSchema ? 'animate-spin' : ''}`} />
                  โหลดใหม่
                </button>
              </div>

              {/* Tree View Body */}
              <div className="flex-1 overflow-y-auto p-4 text-xs space-y-2 bg-white dark:bg-slate-900">
                <div className="font-bold text-slate-700 dark:text-slate-200 pb-1">เลือกเขตข้อมูล:</div>
                {isLoadingUsmarcSchema && !usmarcSchema ? (
                  <div className="py-12 text-center text-slate-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
                    <span>กำลังโหลดโครงสร้างตาราง usmarc จากฐานข้อมูล...</span>
                  </div>
                ) : blocks.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">
                    ไม่พบข้อมูลตาราง usmarc_block_dm ในฐานข้อมูล
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {blocks.map((blk: any) => {
                      const blkKey = String(blk.block_nmbr);
                      const blockTagsAll = tags.filter((t: any) => String(t.block_nmbr) === blkKey);
                      const filteredTags = searchQ
                        ? blockTagsAll.filter((t: any) => {
                            const tStr = String(t.tag).padStart(3, '0');
                            const tDesc = String(t.description || '').toLowerCase();
                            return tStr.includes(searchQ) || tDesc.includes(searchQ);
                          })
                        : blockTagsAll;
                      if (searchQ && filteredTags.length === 0) return null;
                      const isBlockOpen = Boolean(searchQ) || Boolean(usmarcPickerModal.expandedBlocks[blkKey]);

                      return (
                        <div key={`blk_${blkKey}`} className="border border-slate-100 dark:border-slate-800 rounded-lg">
                          <button
                            type="button"
                            onClick={() =>
                              setUsmarcPickerModal(prev => ({
                                ...prev,
                                expandedBlocks: { ...prev.expandedBlocks, [blkKey]: !isBlockOpen }
                              }))
                            }
                            className="w-full px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                          >
                            <span className="w-4 h-4 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-[11px] font-mono text-emerald-700 dark:text-emerald-300 shrink-0">
                              {isBlockOpen ? '−' : '+'}
                            </span>
                            <span>
                              {blkKey} - {blk.description}
                            </span>
                            <span className="ml-auto text-[10px] font-normal text-slate-400">
                              ({filteredTags.length} แท็ก)
                            </span>
                          </button>

                          {isBlockOpen && (
                            <div className="pl-7 pr-2 pb-2 space-y-1">
                              {filteredTags.map((t: any) => {
                                const tagStr = String(t.tag).padStart(3, '0');
                                const isTagOpen = Boolean(usmarcPickerModal.expandedTags[tagStr]);
                                const tagSubfields = subfields.filter((sf: any) => Number(sf.tag) === Number(t.tag));
                                const tagInds = indicators.filter((ind: any) => Number(ind.tag) === Number(t.tag));

                                return (
                                  <div key={`tag_${tagStr}`} className="border-l border-slate-200 dark:border-slate-700/80 pl-2">
                                    <div className="flex items-center justify-between gap-2 py-1 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/40 rounded px-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setUsmarcPickerModal(prev => ({
                                            ...prev,
                                            expandedTags: { ...prev.expandedTags, [tagStr]: !isTagOpen }
                                          }))
                                        }
                                        className="flex items-center gap-2 text-left font-semibold text-slate-700 dark:text-slate-200 cursor-pointer min-w-0"
                                      >
                                        <span className="w-4 h-4 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-[10px] font-mono text-emerald-700 dark:text-emerald-300 shrink-0">
                                          {isTagOpen ? '−' : '+'}
                                        </span>
                                        <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{tagStr}</span>
                                        <span className="truncate">- {t.description}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          addExtraMarcRow(
                                            tagStr,
                                            t.description || '',
                                            tagSubfields[0]?.subfield_cd || 'a',
                                            tagSubfields[0]?.description || ''
                                          )
                                        }
                                        className="px-2 py-0.5 bg-[#e14b46] hover:bg-[#c9302c] text-white rounded text-[10px] font-bold shrink-0 cursor-pointer"
                                      >
                                        เลือกแท็กนี้
                                      </button>
                                    </div>

                                    {isTagOpen && (
                                      <div className="pl-7 pr-2 py-1.5 space-y-1.5 text-[11px]">
                                        {(t.ind1_description !== 'Undefined' || t.ind2_description !== 'Undefined' || tagInds.length > 0) && (
                                          <div className="p-2 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 space-y-0.5">
                                            <div>
                                              <span className="font-bold">Ind 1:</span> {t.ind1_description || 'Undefined'} •{' '}
                                              <span className="font-bold">Ind 2:</span> {t.ind2_description || 'Undefined'}
                                            </div>
                                            {tagInds.length > 0 && (
                                              <div className="flex flex-wrap gap-1 pt-0.5">
                                                {tagInds.slice(0, 10).map((ind: any, idx2: number) => (
                                                  <span key={idx2} className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded text-[10px]">
                                                    I{ind.indicator_nmbr}={ind.indicator_cd || '#'}: {ind.description}
                                                  </span>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {tagSubfields.length === 0 ? (
                                          <div className="text-slate-400 italic">ไม่มีรายการฟิลด์ย่อย (คลิก "เลือกแท็กนี้" ด้านขวาเพื่อใช้งาน)</div>
                                        ) : (
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                                            {tagSubfields.map((sf: any) => (
                                              <button
                                                key={`${tagStr}_${sf.subfield_cd}`}
                                                type="button"
                                                onClick={() =>
                                                  addExtraMarcRow(tagStr, t.description || '', sf.subfield_cd, sf.description || '')
                                                }
                                                className="px-2 py-1 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700/80 rounded text-left flex items-center justify-between gap-2 cursor-pointer"
                                              >
                                                <span className="truncate">
                                                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">${sf.subfield_cd}</span>{' '}
                                                  <span className="text-slate-700 dark:text-slate-200">{sf.description}</span>
                                                </span>
                                                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">+ เพิ่ม</span>
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* UC-TAL MARC Tag Detail Inspection & Import Modal */}
      {viewingUctalMarcDetail && (() => {
        let baseTagsList: Array<{ tagID: string; indc1?: string; indc2?: string; data: string; fromInternet?: boolean }> = [];
        if (Array.isArray(viewingUctalMarcDetail.marcRaw) && viewingUctalMarcDetail.marcRaw.length > 0) {
          baseTagsList = JSON.parse(JSON.stringify(viewingUctalMarcDetail.marcRaw));
        }

        // Ensure Tag 520 reflects enriched summary if available
        const enrichedSummary = viewingUctalMarcDetail.summary_520 || viewingUctalMarcDetail.summary;
        if (enrichedSummary) {
          const idx520 = baseTagsList.findIndex(t => t.tagID === '520');
          if (idx520 !== -1) {
            baseTagsList[idx520].data = `$a${enrichedSummary}`;
            baseTagsList[idx520].fromInternet = true;
          } else {
            const insIdx = baseTagsList.findIndex(t => parseInt(t.tagID, 10) >= 600);
            const tag520 = { tagID: '520', indc1: '', indc2: '', data: `$a${enrichedSummary}`, fromInternet: true };
            if (insIdx !== -1) baseTagsList.splice(insIdx, 0, tag520);
            else baseTagsList.push(tag520);
          }
        }

        // Ensure Tag 541 reflects retail price if available
        const enrichedPrice = viewingUctalMarcDetail.price_541 || viewingUctalMarcDetail.price;
        if (enrichedPrice && enrichedPrice !== '-') {
          const priceStr = enrichedPrice.includes('บาท') ? enrichedPrice : `${enrichedPrice} บาท`;
          const idx541 = baseTagsList.findIndex(t => t.tagID === '541');
          if (idx541 !== -1) {
            baseTagsList[idx541].data = `$c${priceStr}`;
          } else {
            const insIdx = baseTagsList.findIndex(t => parseInt(t.tagID, 10) >= 600);
            const tag541 = { tagID: '541', indc1: '', indc2: '', data: `$c${priceStr}` };
            if (insIdx !== -1) baseTagsList.splice(insIdx, 0, tag541);
            else baseTagsList.push(tag541);
          }
        }

        const marcTagsList = [...baseTagsList];
        const instSymbol = selectedUctalHoldingLib?.symbol || selectedUctalHoldingLib?.locationSymbol;
        if (instSymbol) {
          const idx040 = marcTagsList.findIndex(t => t.tagID === '040');
          const tag040Obj = { tagID: '040', indc1: '', indc2: '', data: `$a${instSymbol}$c${instSymbol}` };
          if (idx040 >= 0) marcTagsList[idx040] = tag040Obj;
          else {
            const ins040 = marcTagsList.findIndex(t => parseInt(t.tagID, 10) >= 41 || parseInt(t.tagID, 10) >= 100);
            if (ins040 >= 0) marcTagsList.splice(ins040, 0, tag040Obj);
            else marcTagsList.push(tag040Obj);
          }

          const idx003 = marcTagsList.findIndex(t => t.tagID === '003');
          const tag003Obj = { tagID: '003', indc1: '', indc2: '', data: `UCTAL-${instSymbol}` };
          if (idx003 >= 0) marcTagsList[idx003] = tag003Obj;
          else {
            const ins003 = marcTagsList.findIndex(t => parseInt(t.tagID, 10) >= 5);
            if (ins003 >= 0) marcTagsList.splice(ins003, 0, tag003Obj);
            else marcTagsList.push(tag003Obj);
          }

          const idx907 = marcTagsList.findIndex(t => t.tagID === '907');
          const localBibVal = viewingUctalMarcDetail.bibId || 'b0000000';
          const tag907Obj = { tagID: '907', indc1: '', indc2: '', data: `$a${localBibVal}-$b${instSymbol}` };
          if (idx907 >= 0) marcTagsList[idx907] = tag907Obj;
          else marcTagsList.push(tag907Obj);
        }

        const handleCopyUctalMarcContent = () => {
          const lines = marcTagsList.map(t => `${t.tagID}\t${t.indc1 || ' '}\t${t.indc2 || ' '}\t${t.data}`);
          navigator.clipboard?.writeText(lines.join('\n')).then(() => {
            showNotice('คัดลอกข้อมูล MARC 21 ทั้งหมดลงคลิปบอร์ดแล้ว');
          });
        };

        const holdingLibs = Array.isArray(viewingUctalMarcDetail.libraries) ? viewingUctalMarcDetail.libraries : [];

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 max-h-[94vh] flex flex-col justify-between space-y-3.5">
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700/80">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">MARC</h3>
                  {selectedUctalHoldingLib ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/45 text-amber-900 dark:text-amber-200 font-bold text-xs border border-amber-300 dark:border-amber-700/80 flex items-center gap-1">
                      <span>สถาบัน: {selectedUctalHoldingLib.nameTh || selectedUctalHoldingLib.symbol} ({selectedUctalHoldingLib.symbol})</span>
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700/80">
                      ข้อมูลกลาง UC-TAL (All Libraries)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewingUctalMarcDetail(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Holding Institutions Switcher Bar */}
              {holdingLibs.length > 0 && (
                <div className="bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      เลือกดูระเบียน MARC ตามสถาบันที่ถือครอง ({holdingLibs.length} สถาบัน):
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">คลิกเพื่อสลับและดูข้อมูลของแต่ละสถาบัน</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto pr-1">
                    <button
                      type="button"
                      onClick={() => setSelectedUctalHoldingLib(null)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        selectedUctalHoldingLib === null
                          ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-sm'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      ข้อมูลกลาง (UC-TAL)
                    </button>
                    {holdingLibs.map((lib: any, lIdx: number) => {
                      const isSelected = selectedUctalHoldingLib?.symbol === lib.symbol || selectedUctalHoldingLib?.nameTh === lib.nameTh;
                      return (
                        <button
                          key={lIdx}
                          type="button"
                          onClick={() => setSelectedUctalHoldingLib(lib)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950 dark:text-slate-50 font-bold shadow-sm ring-2 ring-amber-400'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-amber-300 dark:hover:border-amber-700/80'
                          }`}
                        >
                          <span className="font-mono text-[10px] px-1 rounded bg-slate-100/80 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100">{lib.symbol}</span>
                          <span>{lib.nameTh || lib.nameEn}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MARC Tag Table */}
              <div className="flex-1 overflow-y-auto max-h-[56vh] pr-1">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-slate-100">
                      <th className="py-2.5 px-3 font-bold w-24 sm:w-28">Tag</th>
                      <th className="py-2.5 px-3 font-bold w-24 sm:w-28">Indicator1</th>
                      <th className="py-2.5 px-3 font-bold w-24 sm:w-28">Indicator2</th>
                      <th className="py-2.5 px-3 font-bold">Subfield</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                    {marcTagsList.map((tag, tIdx) => (
                      <tr key={tIdx} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100 align-top">
                          <div className="flex items-center gap-1.5">
                            <span>{tag.tagID}</span>
                            {tag.tagID === '520' && tag.fromInternet && (
                              <span className="text-[10px] font-normal px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 hidden sm:inline">
                                เรื่องย่อจากอินเทอร์เน็ต
                              </span>
                            )}
                            {tag.tagID === '040' && selectedUctalHoldingLib && (
                              <span className="text-[10px] font-mono px-1 rounded bg-amber-100 dark:bg-amber-900/45 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/70 hidden sm:inline">
                                {selectedUctalHoldingLib.symbol}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 align-top font-mono">
                          {tag.indc1 && tag.indc1.trim() ? tag.indc1 : ''}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 align-top font-mono">
                          {tag.indc2 && tag.indc2.trim() ? tag.indc2 : ''}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 dark:text-slate-100 break-words leading-relaxed align-top">
                          {tag.data}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Modal Footer */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyUctalMarcContent}
                    className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>คัดลอก MARC ทั้งหมด</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleImportUctalToBibForm(viewingUctalMarcDetail, selectedUctalHoldingLib)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {selectedUctalHoldingLib
                        ? `นำเข้าข้อมูลลงฟอร์ม (ดึงข้อมูลทั้งหมดของ ${selectedUctalHoldingLib.symbol})`
                        : 'นำเข้าข้อมูลลงฟอร์ม (ดึงข้อมูลตาม Tag ทั้งหมด)'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setViewingUctalMarcDetail(null)}
                  className="px-6 py-2 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-950 dark:text-indigo-200 font-medium text-xs sm:text-sm rounded-xl transition cursor-pointer shadow-sm"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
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
                หนังสือเล่มนี้มีสถานะ <strong className="text-rose-600 dark:text-rose-400">"{lostCheckoutConfirm.status || 'สูญหาย'}"</strong>{' '}
                กรุณาตรวจสอบอีกครั้งว่าบาร์โค้ดและชื่อหนังสือตรงกับเล่มจริงที่ต้องการให้ยืมหรือไม่
              </p>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">ชื่อหนังสือ:</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">{lostCheckoutConfirm.title || '-'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">รหัสบาร์โค้ด / เลขทะเบียน:</span>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                    {lostCheckoutConfirm.accession_no || lostCheckoutConfirm.barcode || checkoutCodeInput}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">สถานะปัจจุบัน:</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400">{lostCheckoutConfirm.status || 'สูญหาย'}</span>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingCheckout}
                onClick={() => setLostCheckoutConfirm(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSubmittingCheckout}
                onClick={async () => {
                  setLostCheckoutConfirm(null);
                  await executeQuickCheckout();
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingCheckout ? 'กำลังบันทึก...' : 'ยืนยันการยืมหนังสือ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

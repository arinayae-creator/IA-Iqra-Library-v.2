import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  Barcode,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  Globe,
  Hash,
  Infinity as InfinityIcon,
  Languages,
  Layers,
  Link2,
  Pencil,
  PlusCircle,
  QrCode,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Type,
  User,
  X,
} from 'lucide-react';
import { formatFullCallNumber } from '../utils/callNumber';

// ---------------------------------------------------------------------------
// Shared Advanced Search Types & Evaluation Engine
// ---------------------------------------------------------------------------
export type AdvancedSearchField =
  | 'all'
  | 'title'
  | 'author'
  | 'isbn'
  | 'issn'
  | 'call_number'
  | 'barcode'
  | 'bib_id'
  | 'publication_year'
  | 'library_branch'
  | 'series'
  | 'subject'
  | 'language'
  | 'country'
  | 'resource_type';

export type AdvancedSearchOperator = 'contains' | 'equals' | 'starts_with' | 'not_contains';
export type AdvancedSearchBoolean = 'AND' | 'OR' | 'NOT';

export interface AdvancedSearchCondition {
  id: string;
  booleanOp: AdvancedSearchBoolean;
  field: AdvancedSearchField;
  operator: AdvancedSearchOperator;
  value: string;
}

export interface AdvancedFieldOption {
  value: AdvancedSearchField;
  labelTh: string;
  labelEn: string;
  icon: React.FC<{ className?: string }>;
}

export const ADVANCED_FIELD_OPTIONS: AdvancedFieldOption[] = [
  { value: 'all', labelTh: 'ทุกฟิลด์', labelEn: 'All Fields', icon: InfinityIcon },
  { value: 'title', labelTh: 'ชื่อเรื่อง', labelEn: 'Title', icon: Type },
  { value: 'author', labelTh: 'ผู้แต่ง', labelEn: 'Author', icon: User },
  { value: 'isbn', labelTh: 'ISBN', labelEn: 'ISBN', icon: QrCode },
  { value: 'issn', labelTh: 'ISSN', labelEn: 'ISSN', icon: Hash },
  { value: 'call_number', labelTh: 'เลขเรียกหนังสือ', labelEn: 'Call Number', icon: Tag },
  { value: 'barcode', labelTh: 'บาร์โค้ด', labelEn: 'Barcode', icon: Barcode },
  { value: 'bib_id', labelTh: 'เลข Bib', labelEn: 'Bib ID', icon: Hash },
  { value: 'publication_year', labelTh: 'ปีที่พิมพ์', labelEn: 'Publication Year', icon: Calendar },
  { value: 'library_branch', labelTh: 'ชื่อสาขา', labelEn: 'Branch Name', icon: Building2 },
  { value: 'series', labelTh: 'ชื่อชุด', labelEn: 'Series', icon: Layers },
  { value: 'subject', labelTh: 'หัวเรื่อง', labelEn: 'Subject', icon: Layers },
  { value: 'language', labelTh: 'ภาษา', labelEn: 'Language', icon: Languages },
  { value: 'country', labelTh: 'ประเทศ', labelEn: 'Country', icon: Globe },
  { value: 'resource_type', labelTh: 'ประเภททรัพยากร', labelEn: 'Resource Type', icon: BookOpen },
];

export const ADVANCED_OPERATOR_OPTIONS: Array<{
  value: AdvancedSearchOperator;
  labelTh: string;
  labelEn: string;
}> = [
  { value: 'contains', labelTh: 'มีคำว่า', labelEn: 'Contains' },
  { value: 'equals', labelTh: 'ตรงกับคำว่า', labelEn: 'Exact Match' },
  { value: 'starts_with', labelTh: 'ขึ้นต้นด้วย', labelEn: 'Starts With' },
  { value: 'not_contains', labelTh: 'ไม่มีคำว่า', labelEn: 'Does Not Contain' },
];

function getFieldTextValues(book: any, field: AdvancedSearchField): string[] {
  const fullCall = formatFullCallNumber(book);
  const copyBarcodes = Array.isArray(book?.copies_list)
    ? book.copies_list.flatMap((c: any) => [String(c?.barcode || ''), String(c?.accession_no || '')])
    : [];
  const accNums = Array.isArray(book?.accession_numbers) ? book.accession_numbers.map(String) : [];

  switch (field) {
    case 'title':
      return [book?.title, book?.subtitle, book?.title_245a, book?.title_245b].filter(Boolean).map(String);
    case 'author':
      return [book?.author, book?.co_authors, book?.author_corporate].filter(Boolean).map(String);
    case 'isbn':
      return [book?.isbn].filter(Boolean).map(String);
    case 'issn':
      return [book?.issn].filter(Boolean).map(String);
    case 'call_number':
      return [fullCall, book?.call_number, book?.ddc, book?.cutter_number].filter(Boolean).map(String);
    case 'barcode':
      return [book?.barcode, book?.accession_no, ...accNums, ...copyBarcodes].filter(Boolean).map(String);
    case 'bib_id':
      return [book?.id, book?.bibid, book?.bib_id].filter(Boolean).map(String);
    case 'publication_year':
      return [book?.publication_year, book?.year].filter(Boolean).map(String);
    case 'library_branch':
      return [book?.library_branch, book?.storage_location].filter(Boolean).map(String);
    case 'series':
      return [book?.series, book?.series_title, book?.collection].filter(Boolean).map(String);
    case 'subject':
      return [book?.subject, book?.keywords, book?.category].filter(Boolean).map(String);
    case 'language':
      return [book?.language, book?.lang].filter(Boolean).map(String);
    case 'country':
      return [book?.country, book?.publication_place, book?.pub_place].filter(Boolean).map(String);
    case 'resource_type':
      return [
        book?.resource_type,
        book?.material_type,
        book?.category,
        ...(Array.isArray(book?.resource_types) ? book.resource_types : []),
        ...(book?.has_ebook ? ['หนังสืออิเล็กทรอนิกส์ (E-book)', 'E-book', 'ebook', 'อีบุ๊ก'] : []),
      ]
        .filter(Boolean)
        .map(String);
    case 'all':
    default:
      return [
        book?.title,
        book?.subtitle,
        book?.author,
        book?.co_authors,
        book?.isbn,
        book?.issn,
        fullCall,
        book?.call_number,
        book?.ddc,
        book?.barcode,
        book?.accession_no,
        book?.id,
        book?.publication_year,
        book?.publisher,
        book?.publication_place,
        book?.library_branch,
        book?.storage_location,
        book?.series,
        book?.subject,
        book?.keywords,
        book?.language,
        book?.resource_type,
        ...(Array.isArray(book?.resource_types) ? book.resource_types : []),
        ...(book?.has_ebook ? ['หนังสืออิเล็กทรอนิกส์ (E-book)', 'E-book', 'ebook'] : []),
        book?.category,
        book?.description,
        ...accNums,
        ...copyBarcodes,
      ]
        .filter(Boolean)
        .map(String);
  }
}

function matchSingleCondition(book: any, cond: AdvancedSearchCondition): boolean {
  const q = cond.value.trim().toLowerCase();
  if (!q) return true;
  const haystacks = getFieldTextValues(book, cond.field).map((s) => s.trim().toLowerCase());

  switch (cond.operator) {
    case 'equals':
      return haystacks.some((h) => h === q);
    case 'starts_with':
      return haystacks.some((h) => h.startsWith(q));
    case 'not_contains':
      return haystacks.every((h) => !h.includes(q));
    case 'contains':
    default:
      return haystacks.some((h) => h.includes(q));
  }
}

export function evaluateAdvancedSearchConditions(
  book: any,
  conditions: AdvancedSearchCondition[]
): boolean {
  const active = conditions.filter((c) => c.value.trim().length > 0);
  if (active.length === 0) return true;

  let result = matchSingleCondition(book, active[0]);
  for (let i = 1; i < active.length; i++) {
    const cond = active[i];
    const matched = matchSingleCondition(book, cond);
    if (cond.booleanOp === 'OR') {
      result = result || matched;
    } else if (cond.booleanOp === 'NOT') {
      result = result && !matched;
    } else {
      result = result && matched;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 1. ALPHABETIC SEARCH MODAL (Matching Image 1 — image_cf5e1d25.png)
// ---------------------------------------------------------------------------
type AlphabeticField = 'title' | 'author' | 'subject' | 'call_number' | 'publisher';

interface AlphabeticSearchModalProps {
  open: boolean;
  onClose: () => void;
  books: any[];
  uiLang: 'th' | 'en';
  onInspectBook: (book: any) => void;
  onSearchInOpac: (opts: { query: string; scope: 'all' | 'title' | 'author' | 'subject' | 'isbn' | 'call_number' }) => void;
}

const ALPHA_FIELDS: Array<{
  value: AlphabeticField;
  labelTh: string;
  labelEn: string;
  headingEn: string;
  unitTh: string;
  unitEn: string;
}> = [
  { value: 'title', labelTh: 'ชื่อเรื่อง', labelEn: 'Title', headingEn: 'TITLE', unitTh: 'ชื่อเรื่อง', unitEn: 'titles' },
  { value: 'author', labelTh: 'ผู้แต่ง', labelEn: 'Author', headingEn: 'AUTHOR', unitTh: 'ผู้แต่ง', unitEn: 'authors' },
  { value: 'subject', labelTh: 'หัวเรื่อง', labelEn: 'Subject', headingEn: 'SUBJECT', unitTh: 'หัวเรื่อง', unitEn: 'subjects' },
  { value: 'call_number', labelTh: 'เลขเรียกหนังสือ', labelEn: 'Call Number', headingEn: 'CALL NO.', unitTh: 'รายการ', unitEn: 'items' },
  { value: 'publisher', labelTh: 'สำนักพิมพ์', labelEn: 'Publisher', headingEn: 'PUBLISHER', unitTh: 'สำนักพิมพ์', unitEn: 'publishers' },
];

export const AlphabeticSearchModal: React.FC<AlphabeticSearchModalProps> = ({
  open,
  onClose,
  books,
  uiLang,
  onInspectBook,
  onSearchInOpac,
}) => {
  const isEn = uiLang === 'en';
  const [selectedField, setSelectedField] = useState<AlphabeticField>('title');
  const [inputValue, setInputValue] = useState('');
  const [submittedField, setSubmittedField] = useState<AlphabeticField>('title');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(50);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeFieldMeta = useMemo(
    () => ALPHA_FIELDS.find((f) => f.value === submittedField) || ALPHA_FIELDS[0],
    [submittedField]
  );

  // Build alphabetically sorted entries from real catalog data
  const alphabeticResults = useMemo(() => {
    const q = submittedQuery.trim().toLowerCase();
    const normalizeLeading = (s: string) =>
      s
        .trim()
        .replace(/^["'“”‘’(\[{\s]+/, '')
        .toLowerCase();

    if (submittedField === 'title' || submittedField === 'call_number') {
      const list = books
        .map((b) => {
          const title = String(b.title || '').trim();
          const author = String(b.author || '').trim();
          const callNo = formatFullCallNumber(b) || String(b.call_number || '').trim();
          const displayLabel =
            submittedField === 'title'
              ? author && author !== '-' && author !== 'ไม่ระบุผู้แต่ง'
                ? `${title} / ${author}`
                : title
              : `${callNo || '-'} · ${title}`;
          const sortKey = submittedField === 'title' ? title : callNo;
          return {
            key: String(b.id || displayLabel),
            label: displayLabel,
            sortKey,
            book: b,
            searchValue: submittedField === 'title' ? title : callNo,
            count: 1,
          };
        })
        .filter((item) => {
          if (!item.sortKey) return false;
          if (!q) return true;
          const clean = normalizeLeading(item.sortKey);
          return clean.startsWith(q) || item.label.toLowerCase().includes(q);
        })
        .sort((a, b) => {
          // Prioritize entries starting with query, then locale alphabetical sort
          if (q) {
            const aStarts = normalizeLeading(a.sortKey).startsWith(q) ? 0 : 1;
            const bStarts = normalizeLeading(b.sortKey).startsWith(q) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
          }
          return a.sortKey.localeCompare(b.sortKey, 'th');
        });
      return list;
    }

    // Group distinct author / subject / publisher headings alphabetically
    const map = new Map<string, { label: string; count: number; sampleBook: any }>();
    for (const b of books) {
      const raw =
        submittedField === 'author'
          ? String(b.author || '')
          : submittedField === 'subject'
            ? String(b.subject || b.category || '')
            : String(b.publisher || '');
      const cleanVal = raw.trim();
      if (!cleanVal || cleanVal === '-') continue;
      const existing = map.get(cleanVal);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(cleanVal, { label: cleanVal, count: 1, sampleBook: b });
      }
    }

    return Array.from(map.values())
      .filter((entry) => {
        if (!q) return true;
        const clean = normalizeLeading(entry.label);
        return clean.startsWith(q) || entry.label.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (q) {
          const aStarts = normalizeLeading(a.label).startsWith(q) ? 0 : 1;
          const bStarts = normalizeLeading(b.label).startsWith(q) ? 0 : 1;
          if (aStarts !== bStarts) return aStarts - bStarts;
        }
        return a.label.localeCompare(b.label, 'th');
      })
      .map((entry) => ({
        key: `${submittedField}_${entry.label}`,
        label: entry.count > 1 ? `${entry.label} (${entry.count})` : entry.label,
        sortKey: entry.label,
        book: entry.count === 1 ? entry.sampleBook : null,
        searchValue: entry.label,
        count: entry.count,
      }));
  }, [books, submittedField, submittedQuery]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedField(selectedField);
    setSubmittedQuery(inputValue);
    setVisibleLimit(50);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#f8fafc] dark:bg-slate-950 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Top Close Strip + Search Card (Image 1) */}
        <div className="p-5 sm:p-7 pb-4 space-y-5 overflow-y-auto flex-1">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-[0_8px_30px_rgba(15,23,42,0.06)] p-5 sm:p-7 space-y-5 relative">
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close' : 'ปิด'}
              className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1 pr-8">
              <div className="flex items-center gap-2.5">
                <ArrowDownAZ className="w-7 h-7 text-[#166cc2] dark:text-sky-400 shrink-0" />
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                  Alphabetic Search
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isEn ? 'Browse resources alphabetically' : 'Browse resources alphabetically · ค้นหาและไล่ดูทรัพยากรตามลำดับตัวอักษร'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Combined Field Selector + Keyword Input with Vertical Divider (Image 1) */}
              <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus-within:ring-2 focus-within:ring-[#166cc2] focus-within:border-[#166cc2] transition overflow-hidden">
                <div className="relative shrink-0 border-r border-slate-200 dark:border-slate-700">
                  <select
                    value={selectedField}
                    onChange={(e) => {
                      const next = e.target.value as AlphabeticField;
                      setSelectedField(next);
                      setSubmittedField(next);
                      setVisibleLimit(50);
                    }}
                    aria-label={isEn ? 'Browse field' : 'เลือกเขตข้อมูล'}
                    className="appearance-none bg-transparent pl-4 pr-9 py-3.5 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                  >
                    {ALPHA_FIELDS.map((f) => (
                      <option key={f.value} value={f.value} className="bg-white dark:bg-slate-900">
                        {isEn ? f.labelEn : f.labelTh}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    setSubmittedQuery(e.target.value);
                    setVisibleLimit(50);
                  }}
                  placeholder={isEn ? 'Type starting word or letter (e.g. A, History)...' : 'พิมพ์คำหรือตัวอักษรขึ้นต้น เช่น รัก, ก, วิทยาศาสตร์...'}
                  autoFocus
                  className="flex-1 min-w-0 bg-transparent px-4 py-3.5 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />

                {inputValue && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputValue('');
                      setSubmittedQuery('');
                    }}
                    aria-label="ล้างคำค้น"
                    className="p-2 mr-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="submit"
                  className="w-full py-3 rounded-full bg-[#166cc2] hover:bg-[#11569c] text-white text-sm sm:text-base font-bold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>{isEn ? 'Search' : 'สืบค้น'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Results Summary & Table (Matching Image 1) */}
          <div className="space-y-3">
            <div className="px-1 space-y-1">
              <div className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-1.5 flex-wrap">
                <span className="text-[#166cc2] dark:text-sky-400">{activeFieldMeta.headingEn}:</span>
                <span className="text-slate-900 dark:text-slate-100">
                  {submittedQuery.trim() || (isEn ? 'All A–Z / ก–ฮ' : 'ทั้งหมด (ก–ฮ / A–Z)')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                <BookOpen className="w-4 h-4 text-slate-400" />
                <span>
                  <strong className="text-slate-700 dark:text-slate-200">
                    {alphabeticResults.length.toLocaleString()}
                  </strong>{' '}
                  {isEn ? activeFieldMeta.unitEn : activeFieldMeta.unitTh}
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs overflow-hidden">
              {/* Table Header */}
              <div className="grid grid-cols-[56px_1fr_52px] items-center px-4 sm:px-6 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-bold tracking-wider text-slate-400 dark:text-slate-500">
                <div className="text-center">#</div>
                <div>LIST</div>
                <div />
              </div>

              {alphabeticResults.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  {isEn
                    ? 'No matching resources found for this alphabetical query.'
                    : 'ไม่พบรายการที่ตรงกับคำขึ้นต้นที่ค้นหา'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {alphabeticResults.slice(0, visibleLimit).map((item, idx) => (
                    <div
                      key={item.key}
                      onClick={() => {
                        if (item.book && (submittedField === 'title' || submittedField === 'call_number')) {
                          onClose();
                          onInspectBook(item.book);
                        } else {
                          const mappedScope =
                            submittedField === 'publisher' ? 'all' : submittedField;
                          onClose();
                          onSearchInOpac({ query: item.searchValue, scope: mappedScope });
                        }
                      }}
                      className="grid grid-cols-[56px_1fr_52px] items-center px-4 sm:px-6 py-3.5 hover:bg-sky-50/50 dark:hover:bg-slate-800/60 transition cursor-pointer group"
                    >
                      <div className="flex justify-center">
                        <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold tabular-nums flex items-center justify-center">
                          {idx + 1}
                        </span>
                      </div>

                      <div className="text-sm font-semibold text-slate-800 dark:text-slate-100 pr-3 truncate group-hover:text-[#166cc2] dark:group-hover:text-sky-400 transition-colors">
                        {item.label}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const mappedScope =
                              submittedField === 'publisher' ? 'all' : submittedField;
                            onClose();
                            onSearchInOpac({ query: item.searchValue, scope: mappedScope });
                          }}
                          aria-label={`ค้นหา ${item.searchValue}`}
                          className="w-9 h-9 rounded-full bg-sky-50 dark:bg-sky-950/60 hover:bg-[#166cc2] text-[#166cc2] dark:text-sky-400 hover:text-white flex items-center justify-center transition cursor-pointer"
                        >
                          <Search className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {alphabeticResults.length > visibleLimit && (
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 50)}
                    className="px-5 py-2 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#166cc2] dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    {isEn
                      ? `Load more (${alphabeticResults.length - visibleLimit} remaining)`
                      : `แสดงเพิ่มเติม (เหลืออีก ${(alphabeticResults.length - visibleLimit).toLocaleString()} รายการ)`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. ADVANCED SEARCH MODAL (Matching Image 2 — image_7634b477.png)
// ---------------------------------------------------------------------------
interface AdvancedSearchModalProps {
  open: boolean;
  onClose: () => void;
  initialConditions?: AdvancedSearchCondition[];
  uiLang: 'th' | 'en';
  onSubmitSearch: (conditions: AdvancedSearchCondition[]) => void;
}

function createDefaultAdvancedRows(): AdvancedSearchCondition[] {
  return [
    { id: 'adv_row_1', booleanOp: 'AND', field: 'all', operator: 'contains', value: '' },
    { id: 'adv_row_2', booleanOp: 'AND', field: 'title', operator: 'contains', value: '' },
    { id: 'adv_row_3', booleanOp: 'AND', field: 'author', operator: 'contains', value: '' },
  ];
}

const FieldIconDropdown: React.FC<{
  value: AdvancedSearchField;
  onChange: (next: AdvancedSearchField) => void;
  isEn: boolean;
}> = ({ value, onChange, isEn }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [menuOpen]);

  const current = ADVANCED_FIELD_OPTIONS.find((o) => o.value === value) || ADVANCED_FIELD_OPTIONS[0];
  const CurrentIcon = current.icon;

  return (
    <div ref={containerRef} className="relative min-w-[168px] flex-1 sm:flex-none">
      <span className="absolute -top-2 left-3.5 z-10 px-1.5 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-400 dark:text-slate-500 leading-none">
        {isEn ? 'Field' : 'ฟิลด์'}
      </span>
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-400 text-sm font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
      >
        <span className="flex items-center gap-2 truncate">
          <CurrentIcon className="w-4 h-4 text-[#0284c7] dark:text-sky-400 shrink-0" />
          <span className="truncate">{isEn ? current.labelEn : current.labelTh}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#0284c7] dark:text-sky-400 shrink-0 transition-transform ${
            menuOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menuOpen && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-56 max-h-72 overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5">
          {ADVANCED_FIELD_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setMenuOpen(false);
                }}
                className={`w-full px-4 py-2.5 text-left text-sm flex items-center gap-3 transition cursor-pointer ${
                  active
                    ? 'bg-sky-50 dark:bg-sky-950/70 text-[#0284c7] dark:text-sky-300 font-bold'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium'
                }`}
              >
                <Icon className="w-4 h-4 text-[#0284c7] dark:text-sky-400 shrink-0" />
                <span>{isEn ? opt.labelEn : opt.labelTh}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const AdvancedSearchModal: React.FC<AdvancedSearchModalProps> = ({
  open,
  onClose,
  initialConditions,
  uiLang,
  onSubmitSearch,
}) => {
  const isEn = uiLang === 'en';
  const [rows, setRows] = useState<AdvancedSearchCondition[]>(() =>
    initialConditions && initialConditions.length > 0
      ? initialConditions
      : createDefaultAdvancedRows()
  );

  useEffect(() => {
    if (!open) return;
    if (initialConditions && initialConditions.length > 0) {
      setRows(initialConditions);
    }
  }, [open, initialConditions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateRow = (id: string, patch: Partial<AdvancedSearchCondition>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `adv_row_${Date.now()}_${prev.length}`,
        booleanOp: 'AND',
        field: 'all',
        operator: 'contains',
        value: '',
      },
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [{ ...prev[0], value: '', field: 'all', operator: 'contains' }];
      }
      return prev.filter((r) => r.id !== id);
    });
  };

  const handleReset = () => {
    setRows(createDefaultAdvancedRows());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitSearch(rows);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[90vh] rounded-3xl bg-gradient-to-br from-[#f6fdff] via-white to-[#eefbff] dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 border border-sky-100 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-sky-100/90 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {isEn ? 'Advanced Search' : 'การสืบค้นขั้นสูง (Advanced Search)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Combine multiple metadata fields and boolean conditions to narrow catalog results.'
                : 'กำหนดเงื่อนไขและเชื่อมโยงหลายฟิลด์พร้อมกันเพื่อสืบค้นทรัพยากรสารสนเทศอย่างแม่นยำ'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'ปิด'}
            className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/80 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dynamic Condition Rows (Matching Image 2) */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 sm:p-7 space-y-4 overflow-y-auto flex-1">
            {rows.map((row, index) => (
              <div
                key={row.id}
                className="rounded-2xl border border-sky-100/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-[0_4px_16px_rgba(14,116,144,0.05)] px-4 sm:px-5 py-4 flex flex-wrap lg:flex-nowrap items-center gap-3.5"
              >
                {/* Row 2+: เชื่อมโยง (Boolean Operator) */}
                {index > 0 && (
                  <div className="relative w-[112px] shrink-0">
                    <span className="absolute -top-2 left-3.5 z-10 px-1.5 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                      {isEn ? 'Link' : 'เชื่อมโยง'}
                    </span>
                    <Link2 className="w-3.5 h-3.5 text-[#0284c7] dark:text-sky-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={row.booleanOp}
                      onChange={(e) =>
                        updateRow(row.id, { booleanOp: e.target.value as AdvancedSearchBoolean })
                      }
                      aria-label={isEn ? 'Boolean operator' : 'ตัวเชื่อมโยง'}
                      className="w-full appearance-none pl-9 pr-8 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-400 cursor-pointer"
                    >
                      <option value="AND">{isEn ? 'AND' : 'และ'}</option>
                      <option value="OR">{isEn ? 'OR' : 'หรือ'}</option>
                      <option value="NOT">{isEn ? 'NOT' : 'ไม่รวม'}</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#0284c7] dark:text-sky-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                )}

                {/* ฟิลด์ (Custom Icon Field Dropdown with all 15 fields) */}
                <FieldIconDropdown
                  value={row.field}
                  onChange={(nextField) => updateRow(row.id, { field: nextField })}
                  isEn={isEn}
                />

                {/* เงื่อนไข (Condition Operator) */}
                <div className="relative min-w-[144px] shrink-0">
                  <span className="absolute -top-2 left-3.5 z-10 px-1.5 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                    {isEn ? 'Condition' : 'เงื่อนไข'}
                  </span>
                  <select
                    value={row.operator}
                    onChange={(e) =>
                      updateRow(row.id, { operator: e.target.value as AdvancedSearchOperator })
                    }
                    aria-label={isEn ? 'Match condition' : 'เงื่อนไขการค้นหา'}
                    className="w-full appearance-none pl-4 pr-9 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-sky-400 cursor-pointer"
                  >
                    {ADVANCED_OPERATOR_OPTIONS.map((op) => (
                      <option key={op.value} value={op.value}>
                        {isEn ? op.labelEn : op.labelTh}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#0284c7] dark:text-sky-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Enter Keyword Input */}
                <div className="relative flex-1 min-w-[200px]">
                  <span className="absolute -top-2 left-3.5 z-10 px-1.5 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-400 dark:text-slate-500 leading-none">
                    Enter Keyword
                  </span>
                  <Pencil className="w-3.5 h-3.5 text-[#0284c7] dark:text-sky-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={row.value}
                    onChange={(e) => updateRow(row.id, { value: e.target.value })}
                    placeholder="Enter Keyword"
                    className="w-full pl-10 pr-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                  />
                </div>

                {/* Delete Row Button */}
                <button
                  type="button"
                  onClick={() => removeRow(row.id)}
                  aria-label={isEn ? 'Remove condition' : 'ลบเงื่อนไข'}
                  className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200/80 dark:border-rose-800 text-rose-500 dark:text-rose-400 flex items-center justify-center shrink-0 transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {/* Footer Bar (Matching Image 2: รีเซ็ต | เพิ่มเงื่อนไข + ค้นหา) */}
          <div className="px-5 sm:px-7 py-4 border-t border-sky-100/90 dark:border-slate-800 bg-white/80 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isEn ? 'Reset' : 'รีเซ็ต'}</span>
            </button>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-[#0284c7] dark:text-sky-300 text-sm font-bold transition cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{isEn ? 'Add Condition' : 'เพิ่มเงื่อนไข'}</span>
              </button>

              <button
                type="submit"
                className="inline-flex items-center gap-2 px-7 py-2.5 rounded-full bg-gradient-to-r from-[#0284c7] to-[#06b6d4] hover:from-[#0369a1] hover:to-[#0891b2] text-white text-sm font-bold shadow-[0_6px_18px_rgba(2,132,199,0.3)] transition cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>{isEn ? 'Search' : 'ค้นหา'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

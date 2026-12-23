import {
  getAutoResourceTypeForDdc,
  getAutoResourceTypeForStorageLocation,
  getAutoStorageLocationForDdc,
  getClientStorageLocationsList,
  normalizeResourceType,
  normalizeStorageLocation,
  resolveResourceTypeWithDdc,
  resolveStorageLocationWithDdc,
} from '../../api/generate-marc21';
import {
  type BiblioStatusItem,
  isCheckedOutStatus,
} from './systemAdminSqlGenerator';

export type DuplicateGroupType =
  | 'barcode_collision'
  | 'metadata_conflict'
  | 'duplicate_no_barcode';

export type IssueSeverity = 'critical' | 'warning';

export interface DuplicateGroup {
  id: string;
  type: DuplicateGroupType;
  severity: IssueSeverity;
  matchKey: string;
  matchLabel: string;
  reason: string;
  books: any[];
  masterBookId: string;
  checkedOutBookIds: string[];
  deletableBookIds: string[];
  diffFields: string[];
  canSyncMetadata: boolean;
}

export interface MissingCoverItem {
  bookId: string;
  book: any;
  reason: 'missing' | 'placeholder_url' | 'invalid_url';
  reasonLabel: string;
  normalizedIsbn: string;
  hasIsbn: boolean;
  siblingCoverUrl: string | null;
  siblingBookId: string | null;
  siblingBookTitle: string | null;
  categoryLabel: string;
}

export type CategoryChangedField = 'ddc' | 'storage_location' | 'category' | 'resource_type';

export interface CategoryIssueItem {
  bookId: string;
  book: any;
  confidence: 'high' | 'medium';
  issues: string[];
  changedFields: CategoryChangedField[];
  currentDdc: string;
  currentStorageLocation: string;
  currentCategory: string;
  currentResourceType: string;
  suggestedDdc: string;
  suggestedStorageLocation: string;
  suggestedCategory: string;
  suggestedResourceType: string;
}

export interface CatalogHealthSummary {
  totalBooks: number;
  duplicateGroupCount: number;
  barcodeCollisionGroupCount: number;
  metadataConflictGroupCount: number;
  duplicateInvolvedBookCount: number;
  missingCoverCount: number;
  missingCoverPlaceholderCount: number;
  missingCoverWithSiblingCount: number;
  missingCoverWithIsbnCount: number;
  categoryIssueCount: number;
  highConfidenceCategoryIssueCount: number;
  healthyBookCount: number;
  analyzedAt: string;
}

export interface CatalogHealthReport {
  summary: CatalogHealthSummary;
  duplicateGroups: DuplicateGroup[];
  missingCoverItems: MissingCoverItem[];
  categoryIssues: CategoryIssueItem[];
}

const GENERIC_PLACEHOLDERS = new Set([
  '',
  '-',
  '--',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  'ทั่วไป',
  'หมวด ทั่วไป',
  'ncilibrary',
]);

export function cleanTextValue(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s || s === '-' || s === '--') return '';
  return s;
}

export function isBookCheckedOutProtected(
  status: unknown,
  biblioStatuses?: BiblioStatusItem[]
): boolean {
  const raw = String(status ?? '').trim();
  if (!raw) return false;
  if (isCheckedOutStatus(raw, biblioStatuses)) return true;
  const lower = raw.toLowerCase();
  return (
    raw === 'ยืมออก' ||
    raw === 'กำลังยืม' ||
    raw === 'กำลังถูกยืม' ||
    raw.includes('ถูกยืม') ||
    lower === 'out' ||
    lower === 'checked out' ||
    lower === 'borrowed'
  );
}

export function normalizeIsbnValue(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .toUpperCase()
    .replace(/[^0-9X]/g, '');
  if (cleaned.length !== 10 && cleaned.length !== 13) return '';
  if (/^0+$/.test(cleaned)) return '';
  return cleaned;
}

export function normalizeScanCode(raw: unknown): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!s || s === '-' || s === '--' || s === 'N/A' || s === 'NULL' || s === 'UNDEFINED') {
    return '';
  }
  return s;
}

export function normalizeTitleAuthorKey(title: unknown, author: unknown): string {
  const normPart = (val: unknown) =>
    String(val ?? '')
      .toLowerCase()
      .split('/')[0]
      .replace(/[^\u0E00-\u0E7Fa-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const t = normPart(title);
  if (!t || t.length < 2) return '';
  const a = normPart(author);
  return `${t}||${a}`;
}

export function isPlaceholderCoverUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s === '-' || s === '--') return false;
  const lower = s.toLowerCase();
  if (lower.includes('images.unsplash.com/photo-1544947950')) return true;
  if (lower.includes('default=https%3a%2f%2fimages.unsplash.com') || lower.includes('default=https://images.unsplash.com')) {
    return true;
  }
  if (lower.includes('covers.openlibrary.org/b/isbn/') && !lower.includes('default=false')) {
    return true;
  }
  return false;
}

export function isValidCoverImageUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s === '-' || s === '--') return false;
  const lower = s.toLowerCase();
  if (
    lower.includes('default-cover') ||
    lower.includes('no-cover') ||
    lower.includes('placeholder') ||
    lower === 'null' ||
    lower === 'undefined' ||
    isPlaceholderCoverUrl(s)
  ) {
    return false;
  }
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    s.startsWith('/') ||
    lower.startsWith('data:image/')
  ) {
    return s.length >= 8;
  }
  return false;
}

export function hasInvalidNonEmptyCover(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s === '-' || s === '--') return false;
  if (isPlaceholderCoverUrl(s)) return false;
  return !isValidCoverImageUrl(s);
}

export function extractDdcCodeFromBook(book: any): { code: string; fromCallNumber: boolean } {
  const direct = cleanTextValue(book?.ddc);
  if (direct) {
    return { code: direct, fromCallNumber: false };
  }
  const callNo = cleanTextValue(book?.call_number);
  if (!callNo) return { code: '', fromCallNumber: false };

  // Match Thai prefixes (นว, รส, อ, บ, ย, ด) or 3-digit Dewey numbers (000-999 with optional decimals)
  const prefixMatch = callNo.match(/^(นว|รส|อ|บ|ย|ด)(?=\s|$|[0-9ก-ฮ])/);
  if (prefixMatch) {
    return { code: prefixMatch[1], fromCallNumber: true };
  }
  const numericMatch = callNo.match(/^(\d{3}(?:\.\d+)?)(?=\s|$|\/|[^\d.])/);
  if (numericMatch) {
    return { code: numericMatch[1], fromCallNumber: true };
  }
  return { code: '', fromCallNumber: false };
}

function isEbookTypeText(value: string): boolean {
  const lower = String(value || '').trim().toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('e-book') ||
    lower.includes('ebook') ||
    lower.includes('อีบุ๊ก') ||
    lower.includes('อีบุ๊ค') ||
    lower.includes('อิเล็กทรอนิกส์')
  );
}

function extractNumericHundredFromLocation(loc: string): number | null {
  const m = String(loc || '').match(/\b([0-9])00\b/);
  if (!m) return null;
  return Number(m[1]) * 100;
}

function extractNumericHundredFromDdc(ddc: string): number | null {
  const m = String(ddc || '').trim().match(/^(\d{3})(?:\.\d+)?(?=\s|$|\/|[^\d.])/);
  if (!m) return null;
  const n = Number(m[1]);
  if (Number.isNaN(n) || n < 0 || n >= 1000) return null;
  return Math.floor(n / 100) * 100;
}

export function computeBookCompletenessScore(book: any): number {
  let score = 0;
  if (isValidCoverImageUrl(book?.cover_image)) score += 22;
  if (normalizeIsbnValue(book?.isbn)) score += 14;
  if (cleanTextValue(book?.title)) score += 10;
  if (cleanTextValue(book?.author)) score += 10;
  if (cleanTextValue(book?.ddc)) score += 10;
  if (cleanTextValue(book?.call_number)) score += 8;
  if (cleanTextValue(book?.publisher)) score += 6;
  if (cleanTextValue(book?.publication_year)) score += 5;
  if (cleanTextValue(book?.subject)) score += 5;
  if (cleanTextValue(book?.storage_location) && !GENERIC_PLACEHOLDERS.has(cleanTextValue(book?.storage_location).toLowerCase())) {
    score += 5;
  }
  if (cleanTextValue(book?.resource_type)) score += 3;
  if (Number(book?.price) > 0) score += 2;
  return score;
}

/**
 * Build a safe bibliographic patch from a master record to a sibling copy.
 * Strictly preserves copy-level identity and circulation state (id, accession_no, barcode, status).
 */
export function buildMasterMetadataSyncPatch(masterBook: any, targetBook: any): any {
  const next = { ...targetBook };
  const masterCover = isValidCoverImageUrl(masterBook?.cover_image) ? String(masterBook.cover_image).trim() : '';
  const targetHasCover = isValidCoverImageUrl(targetBook?.cover_image);

  const bibFields: Array<{ key: string; overwriteIfDifferent: boolean }> = [
    { key: 'title', overwriteIfDifferent: true },
    { key: 'subtitle', overwriteIfDifferent: false },
    { key: 'author', overwriteIfDifferent: true },
    { key: 'isbn', overwriteIfDifferent: false },
    { key: 'publisher', overwriteIfDifferent: false },
    { key: 'publication_place', overwriteIfDifferent: false },
    { key: 'publication_year', overwriteIfDifferent: false },
    { key: 'pages', overwriteIfDifferent: false },
    { key: 'ddc', overwriteIfDifferent: true },
    { key: 'call_number', overwriteIfDifferent: true },
    { key: 'storage_location', overwriteIfDifferent: true },
    { key: 'category', overwriteIfDifferent: true },
    { key: 'resource_type', overwriteIfDifferent: true },
    { key: 'subject', overwriteIfDifferent: false },
  ];

  for (const field of bibFields) {
    const masterVal = cleanTextValue(masterBook?.[field.key]);
    if (!masterVal) continue;
    const targetVal = cleanTextValue(targetBook?.[field.key]);
    if (field.overwriteIfDifferent || !targetVal) {
      next[field.key] = masterVal;
    }
  }

  if (masterCover && !targetHasCover) {
    next.cover_image = masterCover;
    next.illustration = masterCover;
    if (masterBook?.cover_source) {
      next.cover_source = masterBook.cover_source;
    }
  }

  // Keep category synchronized with storage_location
  if (cleanTextValue(next.storage_location)) {
    next.category = next.storage_location;
  }

  return next;
}

function getCanonicalMaster(groupBooks: any[], biblioStatuses?: BiblioStatusItem[]): any {
  return [...groupBooks].sort((a, b) => {
    const aOut = isBookCheckedOutProtected(a?.status, biblioStatuses) ? 1 : 0;
    const bOut = isBookCheckedOutProtected(b?.status, biblioStatuses) ? 1 : 0;
    if (aOut !== bOut) return bOut - aOut; // Prefer keeping checked-out record as master
    const scoreDiff = computeBookCompletenessScore(b) - computeBookCompletenessScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  })[0];
}

function detectMetadataDiffFields(groupBooks: any[]): string[] {
  const diffs: string[] = [];
  const checkField = (label: string, getter: (b: any) => string) => {
    const vals = new Set(groupBooks.map(getter));
    if (vals.size > 1) diffs.push(label);
  };

  checkField('ชื่อเรื่อง', (b) => cleanTextValue(b?.title).toLowerCase());
  checkField('ผู้แต่ง', (b) => cleanTextValue(b?.author).toLowerCase());
  checkField('เลขหมู่ DDC', (b) => extractDdcCodeFromBook(b).code.toLowerCase());
  checkField('หมวดจัดเก็บ', (b) => cleanTextValue(b?.storage_location || b?.category));
  checkField('ประเภททรัพยากร', (b) => cleanTextValue(b?.resource_type));
  checkField('ภาพหน้าปก', (b) => (isValidCoverImageUrl(b?.cover_image) ? 'has_cover' : 'missing'));

  return diffs;
}

export function analyzeCatalogHealth(
  books: any[],
  biblioStatuses?: BiblioStatusItem[]
): CatalogHealthReport {
  const safeBooks = Array.isArray(books) ? books.filter((b) => b && b.id) : [];
  const locList = getClientStorageLocationsList();
  const activeLocNames = new Set(
    locList.flatMap((l) => [l.description, l.name]).filter(Boolean)
  );
  const defaultLoc000 = normalizeStorageLocation('หมวด 000 เบ็ดเตล็ด');
  const defaultRtGeneral = normalizeResourceType('หนังสือทั่วไป (000-900)');

  // Pre-build lookup maps for sibling covers & sibling DDC/location
  const isbnCoverMap = new Map<string, { url: string; bookId: string; title: string }>();
  const titleAuthorCoverMap = new Map<string, { url: string; bookId: string; title: string }>();
  const isbnBestClassification = new Map<
    string,
    { ddc: string; storage_location: string; resource_type: string }
  >();

  for (const book of safeBooks) {
    const isbn = normalizeIsbnValue(book.isbn);
    const titleKey = normalizeTitleAuthorKey(book.title, book.author);

    if (isValidCoverImageUrl(book.cover_image)) {
      const coverInfo = {
        url: String(book.cover_image).trim(),
        bookId: String(book.id),
        title: cleanTextValue(book.title) || '-',
      };
      if (isbn && !isbnCoverMap.has(isbn)) {
        isbnCoverMap.set(isbn, coverInfo);
      }
      if (titleKey && !titleAuthorCoverMap.has(titleKey)) {
        titleAuthorCoverMap.set(titleKey, coverInfo);
      }
    }

    if (isbn) {
      const { code: ddcCode } = extractDdcCodeFromBook(book);
      const rawLoc = cleanTextValue(book.storage_location || book.category);
      const normLoc = rawLoc ? normalizeStorageLocation(rawLoc) : '';
      const rawRt = cleanTextValue(book.resource_type);
      const normRt = rawRt ? normalizeResourceType(rawRt) : '';
      const isSpecificLoc = Boolean(normLoc && normLoc !== defaultLoc000);
      if (ddcCode || isSpecificLoc) {
        const existing = isbnBestClassification.get(isbn);
        const existingScore =
          (existing?.ddc ? 2 : 0) +
          (existing?.storage_location && existing.storage_location !== defaultLoc000 ? 2 : 0);
        const currentScore = (ddcCode ? 2 : 0) + (isSpecificLoc ? 2 : 0);
        if (!existing || currentScore > existingScore) {
          isbnBestClassification.set(isbn, {
            ddc: ddcCode,
            storage_location: normLoc,
            resource_type: normRt,
          });
        }
      }
    }
  }

  // =========================================================================
  // 1. DUPLICATE ANALYSIS
  // =========================================================================
  const duplicateGroups: DuplicateGroup[] = [];
  const barcodeBuckets = new Map<string, any[]>();
  const isbnBuckets = new Map<string, any[]>();
  const titleAuthorBuckets = new Map<string, any[]>();

  for (const book of safeBooks) {
    const code = normalizeScanCode(book.accession_no || book.barcode);
    if (code) {
      const arr = barcodeBuckets.get(code) || [];
      arr.push(book);
      barcodeBuckets.set(code, arr);
    }

    const isbn = normalizeIsbnValue(book.isbn);
    if (isbn) {
      const arr = isbnBuckets.get(isbn) || [];
      arr.push(book);
      isbnBuckets.set(isbn, arr);
    } else {
      const taKey = normalizeTitleAuthorKey(book.title, book.author);
      if (taKey) {
        const arr = titleAuthorBuckets.get(taKey) || [];
        arr.push(book);
        titleAuthorBuckets.set(taKey, arr);
      }
    }
  }

  // 1A. Barcode / Accession collisions (CRITICAL)
  const barcodeCollisionBookPairs = new Set<string>();
  for (const [code, list] of barcodeBuckets.entries()) {
    if (list.length < 2) continue;
    const master = getCanonicalMaster(list, biblioStatuses);
    const checkedOutIds = list
      .filter((b) => isBookCheckedOutProtected(b.status, biblioStatuses))
      .map((b) => String(b.id));
    const deletableIds = list
      .filter((b) => String(b.id) !== String(master.id) && !checkedOutIds.includes(String(b.id)))
      .map((b) => String(b.id));
    const diffFields = detectMetadataDiffFields(list);
    for (const b of list) {
      barcodeCollisionBookPairs.add(String(b.id));
    }

    duplicateGroups.push({
      id: `dup_barcode_${code}`,
      type: 'barcode_collision',
      severity: 'critical',
      matchKey: code,
      matchLabel: `รหัสทะเบียน / บาร์โค้ดซ้ำ: ${code}`,
      reason: `พบ ${list.length} รายการใช้รหัสทะเบียน/บาร์โค้ดเดียวกัน (${code}) อาจทำให้การสแกนยืม-คืนจับผิดเล่ม`,
      books: list,
      masterBookId: String(master.id),
      checkedOutBookIds: checkedOutIds,
      deletableBookIds: deletableIds,
      diffFields,
      canSyncMetadata: diffFields.length > 0,
    });
  }

  // 1B. ISBN & Title+Author groups (metadata conflict or duplicate without distinct barcode)
  const inspectBiblioGroup = (
    prefix: 'isbn' | 'title',
    key: string,
    label: string,
    list: any[]
  ) => {
    if (list.length < 2) return;
    // Skip if all members are already in a single identical barcode collision group
    const allSameBarcode =
      new Set(list.map((b) => normalizeScanCode(b.accession_no || b.barcode))).size === 1;
    const firstCode = normalizeScanCode(list[0]?.accession_no || list[0]?.barcode);
    if (allSameBarcode && firstCode) return;

    const missingCodeCount = list.filter((b) => !normalizeScanCode(b.accession_no || b.barcode)).length;
    const diffFields = detectMetadataDiffFields(list);

    // Only flag if:
    // (a) copies have conflicting bibliographic metadata (DDC / shelf / resource type / cover / title / author), OR
    // (b) 2+ copies lack accession/barcode numbers (likely accidental duplicate import rather than distinct copies)
    const hasNoBarcodeDuplicate = missingCodeCount >= 2;
    const hasConflict = diffFields.length > 0;
    if (!hasNoBarcodeDuplicate && !hasConflict) return;

    const master = getCanonicalMaster(list, biblioStatuses);
    const checkedOutIds = list
      .filter((b) => isBookCheckedOutProtected(b.status, biblioStatuses))
      .map((b) => String(b.id));

    // Only allow deleting copies that do NOT have a distinct barcode or are duplicate missing-barcode records
    const deletableIds = list
      .filter((b) => {
        if (String(b.id) === String(master.id)) return false;
        if (checkedOutIds.includes(String(b.id))) return false;
        return hasNoBarcodeDuplicate && !normalizeScanCode(b.accession_no || b.barcode);
      })
      .map((b) => String(b.id));

    const type: DuplicateGroupType = hasNoBarcodeDuplicate
      ? 'duplicate_no_barcode'
      : 'metadata_conflict';

    const reason = hasNoBarcodeDuplicate
      ? `พบ ${list.length} รายการซ้ำกันโดยไม่มีรหัสทะเบียนแยกตัวเล่ม (${missingCodeCount} เล่มไม่มีบาร์โค้ด)`
      : `ตัวเล่มของหนังสือเรื่องเดียวกัน (${list.length} เล่ม) มีข้อมูลไม่ตรงกันในช่อง: ${diffFields.join(', ')}`;

    duplicateGroups.push({
      id: `dup_${prefix}_${key}`,
      type,
      severity: 'warning',
      matchKey: key,
      matchLabel: label,
      reason,
      books: list,
      masterBookId: String(master.id),
      checkedOutBookIds: checkedOutIds,
      deletableBookIds: deletableIds,
      diffFields,
      canSyncMetadata: hasConflict,
    });
  };

  for (const [isbn, list] of isbnBuckets.entries()) {
    inspectBiblioGroup('isbn', isbn, `ISBN ${isbn}`, list);
  }
  for (const [taKey, list] of titleAuthorBuckets.entries()) {
    const displayTitle = cleanTextValue(list[0]?.title) || 'ไม่ระบุชื่อเรื่อง';
    inspectBiblioGroup('title', taKey, `ชื่อเรื่องซ้ำ: ${displayTitle}`, list);
  }

  // Sort critical barcode collisions first, then largest group count
  duplicateGroups.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (b.books.length !== a.books.length) return b.books.length - a.books.length;
    return a.matchLabel.localeCompare(b.matchLabel, 'th');
  });

  // =========================================================================
  // 2. MISSING / INVALID COVER ANALYSIS
  // =========================================================================
  const missingCoverItems: MissingCoverItem[] = [];

  for (const book of safeBooks) {
    if (isValidCoverImageUrl(book.cover_image)) continue;

    const placeholderUrl = isPlaceholderCoverUrl(book.cover_image);
    const invalidUrl = hasInvalidNonEmptyCover(book.cover_image);
    const isbn = normalizeIsbnValue(book.isbn);
    const titleKey = normalizeTitleAuthorKey(book.title, book.author);

    const siblingMatch =
      (isbn && isbnCoverMap.get(isbn)) ||
      (titleKey && titleAuthorCoverMap.get(titleKey)) ||
      null;
    const validSibling =
      siblingMatch && siblingMatch.bookId !== String(book.id) ? siblingMatch : null;

    missingCoverItems.push({
      bookId: String(book.id),
      book,
      reason: placeholderUrl ? 'placeholder_url' : invalidUrl ? 'invalid_url' : 'missing',
      reasonLabel: placeholderUrl
        ? 'ลิงก์ปกปลอม / ภาพแทน (OpenLibrary/สต็อก)'
        : invalidUrl
          ? 'ลิงก์รูปปกไม่ถูกต้อง'
          : 'ยังไม่มีภาพหน้าปก',
      normalizedIsbn: isbn,
      hasIsbn: Boolean(isbn),
      siblingCoverUrl: validSibling ? validSibling.url : null,
      siblingBookId: validSibling ? validSibling.bookId : null,
      siblingBookTitle: validSibling ? validSibling.title : null,
      categoryLabel: cleanTextValue(book.storage_location || book.category) || 'ไม่ระบุหมวดหมู่',
    });
  }

  // Prioritize items with sibling cover (instant 0-API fix), then items with ISBN
  missingCoverItems.sort((a, b) => {
    const aRank = a.siblingCoverUrl ? 0 : a.hasIsbn ? 1 : 2;
    const bRank = b.siblingCoverUrl ? 0 : b.hasIsbn ? 1 : 2;
    if (aRank !== bRank) return aRank - bRank;
    return cleanTextValue(a.book?.title).localeCompare(cleanTextValue(b.book?.title), 'th');
  });

  // =========================================================================
  // 3. CATEGORY / DDC / RESOURCE TYPE ACCURACY ANALYSIS
  // =========================================================================
  const categoryIssues: CategoryIssueItem[] = [];

  for (const book of safeBooks) {
    const issues: string[] = [];
    const changedFields: CategoryChangedField[] = [];
    let confidence: 'high' | 'medium' = 'high';

    const directDdc = cleanTextValue(book.ddc);
    const { code: extractedDdc, fromCallNumber } = extractDdcCodeFromBook(book);
    const isbn = normalizeIsbnValue(book.isbn);
    const siblingClass = isbn ? isbnBestClassification.get(isbn) : undefined;

    let suggestedDdc = directDdc;
    if (!directDdc && extractedDdc && fromCallNumber) {
      suggestedDdc = extractedDdc;
      changedFields.push('ddc');
      issues.push(`ไม่มีเลขหมู่ DDC แต่ดึงจากเลขเรียกหนังสือได้ (${extractedDdc})`);
    } else if (!directDdc && siblingClass?.ddc) {
      suggestedDdc = siblingClass.ddc;
      changedFields.push('ddc');
      issues.push(`ไม่มีเลขหมู่ DDC แต่พบเลขหมู่จากเล่ม ISBN เดียวกัน (${siblingClass.ddc})`);
    }

    const effectiveDdc = suggestedDdc || directDdc;
    const currentStorageLoc = cleanTextValue(book.storage_location);
    const currentCategory = cleanTextValue(book.category);
    const currentResourceType = cleanTextValue(book.resource_type);

    // Resolve target storage_location
    let suggestedStorageLoc = currentStorageLoc;
    const ddcAutoLoc = effectiveDdc ? getAutoStorageLocationForDdc(effectiveDdc) : null;
    const currentLocLower = currentStorageLoc.toLowerCase();
    const isGenericCurrentLoc =
      !currentStorageLoc ||
      GENERIC_PLACEHOLDERS.has(currentLocLower) ||
      currentStorageLoc === defaultLoc000;

    if (!currentStorageLoc) {
      const resolved = resolveStorageLocationWithDdc(
        currentCategory || siblingClass?.storage_location || '',
        effectiveDdc,
        currentCategory
      );
      suggestedStorageLoc = resolved;
      changedFields.push('storage_location');
      issues.push(`ไม่ระบุตำแหน่งจัดเก็บ/หมวดชั้นวาง → แนะนำ "${resolved}"`);
    } else if (!activeLocNames.has(currentStorageLoc)) {
      const resolved = resolveStorageLocationWithDdc(currentStorageLoc, effectiveDdc, currentCategory);
      if (resolved && resolved !== currentStorageLoc) {
        suggestedStorageLoc = resolved;
        changedFields.push('storage_location');
        issues.push(`ชื่อหมวดจัดเก็บ "${currentStorageLoc}" ไม่ตรงรายการมาตรฐานระบบ → แนะนำ "${resolved}"`);
      }
    } else if (ddcAutoLoc && ddcAutoLoc !== currentStorageLoc) {
      // Check if current location is generic 000 or a conflicting numeric hundred group (e.g. หมวด 200 vs DDC 530)
      const currentHundred = extractNumericHundredFromLocation(currentStorageLoc);
      const ddcHundred = extractNumericHundredFromDdc(effectiveDdc);
      const isNumericMismatch =
        currentHundred !== null && ddcHundred !== null && currentHundred !== ddcHundred;

      if (isGenericCurrentLoc || isNumericMismatch) {
        suggestedStorageLoc = ddcAutoLoc;
        changedFields.push('storage_location');
        issues.push(
          `เลขหมู่ DDC "${effectiveDdc}" ไม่ตรงกับหมวด "${currentStorageLoc}" → แนะนำ "${ddcAutoLoc}"`
        );
      }
    } else if (
      isGenericCurrentLoc &&
      siblingClass?.storage_location &&
      siblingClass.storage_location !== defaultLoc000 &&
      siblingClass.storage_location !== currentStorageLoc
    ) {
      suggestedStorageLoc = siblingClass.storage_location;
      changedFields.push('storage_location');
      confidence = 'medium';
      issues.push(
        `หมวดจัดเก็บยังเป็นค่าเริ่มต้น ขณะที่เล่ม ISBN เดียวกันอยู่ใน "${siblingClass.storage_location}"`
      );
    }

    // Category should match canonical storage_location
    const suggestedCategory = suggestedStorageLoc || normalizeStorageLocation(currentCategory || '');
    if (suggestedCategory && currentCategory !== suggestedCategory) {
      changedFields.push('category');
      if (!currentCategory || GENERIC_PLACEHOLDERS.has(currentCategory.toLowerCase())) {
        issues.push(`หมวดหมู่หนังสือว่างหรือไม่มาตรฐาน → ปรับให้ตรงกับ "${suggestedCategory}"`);
      } else if (!changedFields.includes('storage_location')) {
        issues.push(
          `หมวดหมู่ ("${currentCategory}") ไม่ตรงกับหมวดจัดเก็บ ("${suggestedCategory}")`
        );
      }
    }

    // Resolve target resource_type (never downgrade explicit E-book)
    let suggestedResourceType = currentResourceType;
    const isCurrentEbook = isEbookTypeText(currentResourceType);
    if (!isCurrentEbook) {
      const ddcAutoRt = effectiveDdc ? getAutoResourceTypeForDdc(effectiveDdc) : null;
      const locAutoRt = suggestedStorageLoc
        ? getAutoResourceTypeForStorageLocation(suggestedStorageLoc, effectiveDdc)
        : defaultRtGeneral;

      if (!currentResourceType) {
        const resolvedRt = resolveResourceTypeWithDdc(
          siblingClass?.resource_type || '',
          suggestedStorageLoc,
          effectiveDdc
        );
        suggestedResourceType = resolvedRt;
        changedFields.push('resource_type');
        issues.push(`ไม่ระบุประเภททรัพยากร → แนะนำ "${resolvedRt}"`);
      } else {
        const normCurrentRt = normalizeResourceType(currentResourceType);
        if (normCurrentRt !== currentResourceType) {
          suggestedResourceType = normCurrentRt;
          changedFields.push('resource_type');
          issues.push(`ชื่อประเภททรัพยากรไม่ตรงมาตรฐานระบบ → แนะนำ "${normCurrentRt}"`);
        } else if (ddcAutoRt && normCurrentRt === defaultRtGeneral && ddcAutoRt !== normCurrentRt) {
          suggestedResourceType = ddcAutoRt;
          changedFields.push('resource_type');
          issues.push(`เลขหมู่ "${effectiveDdc}" ควรเป็นประเภท "${ddcAutoRt}" แทน "${normCurrentRt}"`);
        } else if (
          normCurrentRt === defaultRtGeneral &&
          locAutoRt !== defaultRtGeneral &&
          locAutoRt !== normCurrentRt
        ) {
          suggestedResourceType = locAutoRt;
          changedFields.push('resource_type');
          confidence = 'medium';
          issues.push(`หมวด "${suggestedStorageLoc}" ควรเป็นประเภท "${locAutoRt}"`);
        }
      }
    }

    if (changedFields.length > 0) {
      categoryIssues.push({
        bookId: String(book.id),
        book,
        confidence,
        issues,
        changedFields,
        currentDdc: directDdc || '-',
        currentStorageLocation: currentStorageLoc || '-',
        currentCategory: currentCategory || '-',
        currentResourceType: currentResourceType || '-',
        suggestedDdc: suggestedDdc || directDdc,
        suggestedStorageLocation: suggestedStorageLoc || currentStorageLoc,
        suggestedCategory,
        suggestedResourceType: suggestedResourceType || currentResourceType,
      });
    }
  }

  // Sort high-confidence and multi-field fixes first
  categoryIssues.sort((a, b) => {
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    if (b.changedFields.length !== a.changedFields.length) {
      return b.changedFields.length - a.changedFields.length;
    }
    return cleanTextValue(a.book?.title).localeCompare(cleanTextValue(b.book?.title), 'th');
  });

  // Compute unique unhealthy book IDs for accurate healthy count
  const affectedIds = new Set<string>();
  const dupBookIds = new Set<string>();
  for (const g of duplicateGroups) {
    for (const b of g.books) {
      const id = String(b.id);
      affectedIds.add(id);
      dupBookIds.add(id);
    }
  }
  for (const m of missingCoverItems) affectedIds.add(m.bookId);
  for (const c of categoryIssues) affectedIds.add(c.bookId);

  const summary: CatalogHealthSummary = {
    totalBooks: safeBooks.length,
    duplicateGroupCount: duplicateGroups.length,
    barcodeCollisionGroupCount: duplicateGroups.filter((g) => g.type === 'barcode_collision').length,
    metadataConflictGroupCount: duplicateGroups.filter((g) => g.type !== 'barcode_collision').length,
    duplicateInvolvedBookCount: dupBookIds.size,
    missingCoverCount: missingCoverItems.length,
    missingCoverPlaceholderCount: missingCoverItems.filter((m) => m.reason === 'placeholder_url').length,
    missingCoverWithSiblingCount: missingCoverItems.filter((m) => Boolean(m.siblingCoverUrl)).length,
    missingCoverWithIsbnCount: missingCoverItems.filter((m) => m.hasIsbn).length,
    categoryIssueCount: categoryIssues.length,
    highConfidenceCategoryIssueCount: categoryIssues.filter((c) => c.confidence === 'high').length,
    healthyBookCount: Math.max(0, safeBooks.length - affectedIds.size),
    analyzedAt: new Date().toISOString(),
  };

  return {
    summary,
    duplicateGroups,
    missingCoverItems,
    categoryIssues,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCatalogHealthCsv(report: CatalogHealthReport): string {
  const rows: string[][] = [
    ['ประเภทปัญหา', 'ระดับความสำคัญ', 'รหัสทะเบียน/บาร์โค้ด', 'ISBN', 'ชื่อหนังสือ', 'ผู้แต่ง', 'รายละเอียดปัญหา', 'คำแนะนำการแก้ไข'],
  ];

  for (const g of report.duplicateGroups) {
    for (const b of g.books) {
      const isMaster = String(b.id) === g.masterBookId;
      rows.push([
        g.type === 'barcode_collision' ? 'บาร์โค้ดซ้ำ' : 'ข้อมูลหนังสือซ้ำ',
        g.severity === 'critical' ? 'เร่งด่วน' : 'ควรตรวจสอบ',
        cleanTextValue(b.accession_no || b.barcode) || '-',
        cleanTextValue(b.isbn) || '-',
        cleanTextValue(b.title) || '-',
        cleanTextValue(b.author) || '-',
        g.reason,
        isMaster ? 'ต้นฉบับสมบูรณ์ที่สุด (เก็บไว้)' : g.deletableBookIds.includes(String(b.id)) ? 'สามารถลบรายการซ้ำหรือซิงค์ข้อมูลได้' : 'ซิงค์ข้อมูลบรรณานุกรมจากต้นฉบับ',
      ]);
    }
  }

  for (const m of report.missingCoverItems) {
    rows.push([
      'ปกหนังสือหาย',
      'ควรตรวจสอบ',
      cleanTextValue(m.book.accession_no || m.book.barcode) || '-',
      m.normalizedIsbn || '-',
      cleanTextValue(m.book.title) || '-',
      cleanTextValue(m.book.author) || '-',
      m.reasonLabel,
      m.siblingCoverUrl
        ? 'คัดลอกรูปปกจากเล่ม ISBN เดียวกันในระบบได้ทันที'
        : m.hasIsbn
          ? 'ค้นหาปกอัตโนมัติด้วย ISBN'
          : 'ค้นหาปกด้วยชื่อเรื่องหรืออัปโหลดปกเอง',
    ]);
  }

  for (const c of report.categoryIssues) {
    rows.push([
      'หมวดหมู่ / DDC',
      c.confidence === 'high' ? 'แนะนำสูง' : 'ควรตรวจสอบ',
      cleanTextValue(c.book.accession_no || c.book.barcode) || '-',
      cleanTextValue(c.book.isbn) || '-',
      cleanTextValue(c.book.title) || '-',
      cleanTextValue(c.book.author) || '-',
      c.issues.join(' | '),
      `DDC: ${c.suggestedDdc || '-'} / หมวด: ${c.suggestedStorageLocation || '-'} / ประเภท: ${c.suggestedResourceType || '-'}`,
    ]);
  }

  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
}

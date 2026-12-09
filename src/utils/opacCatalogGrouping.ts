import { formatAccessionNo } from '../components/Marc21Generator';
import {
  resolveBiblioStatusDescription,
  isAvailableBiblioStatus,
} from './systemAdminSqlGenerator';

export interface GroupedOpacCopy {
  id: string;
  accession_no: string;
  barcode: string;
  call_number: string;
  status: string;
  storage_location: string;
  library_branch: string;
  resource_type: string;
  copy_no: number;
  created_at?: string;
}

function normalizeTitleKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s:;=,/\\.\-_()[\]"'“”‘’]+/g, '');
}

function normalizeIdentifier(raw?: string | null, minDigits = 7): string {
  const s = String(raw || '').trim();
  if (!s || s === '-' || s === '0') return '';
  const cleaned = s.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (cleaned.length < minDigits) return '';
  return cleaned;
}

function extractIdentifierFromBook(book: any, field: 'isbn' | 'issn'): string {
  const minLen = field === 'isbn' ? 9 : 7;
  const direct = normalizeIdentifier(
    field === 'isbn' ? book?.isbn : book?.issn_022 || book?.issn,
    minLen
  );
  if (direct) return direct;

  if (Array.isArray(book?.marc_tags)) {
    const tagCode = field === 'isbn' ? '020' : '022';
    const found = book.marc_tags.find(
      (t: any) => String(t?.tag || '').trim() === tagCode && String(t?.data || t?.content || '').trim()
    );
    if (found) {
      const rawData = String(found.data || found.content || '');
      const subA = rawData.match(/\$a([^$]+)/i)?.[1] || rawData;
      const parsed = normalizeIdentifier(subA, minLen);
      if (parsed) return parsed;
    }
  }
  return '';
}

/**
 * Deduplication key for Public OPAC:
 * Groups copies that share the SAME title AND the SAME ISBN/ISSN.
 * When a record has no ISBN/ISSN, groups copies with the same normalized title + subtitle.
 */
export function getOpacDedupGroupKey(book: any): string {
  if (!book) return '';
  const titleKey = normalizeTitleKey(book.title_245a || book.title);
  const isbn = extractIdentifierFromBook(book, 'isbn');
  const issn = extractIdentifierFromBook(book, 'issn');

  if (titleKey && (isbn || issn)) {
    return `ti:${titleKey}|isbn:${isbn}|issn:${issn}`;
  }
  if (titleKey && titleKey.length >= 2) {
    const subKey = normalizeTitleKey(book.subtitle);
    return subKey ? `t:${titleKey}|sub:${subKey}` : `t:${titleKey}`;
  }
  if (isbn || issn) {
    return `idonly|isbn:${isbn}|issn:${issn}`;
  }
  return `single:${String(book.id || book.accession_no || Math.random())}`;
}

function parseNumericAcc(val: string): number {
  const m = String(val || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
}

export function groupOpacBooksByTitleAndIsbn<T extends Record<string, any>>(
  rawBooks: T[],
  biblioStatuses: any[] = [],
  defaultBranch = 'สาขาห้องสมุดอิกเราะอฺ'
): Array<
  T & {
    copies_list: GroupedOpacCopy[];
    copy_count: number;
    available_copy_count: number;
    branches_list: string[];
    accession_numbers: string[];
  }
> {
  if (!Array.isArray(rawBooks) || rawBooks.length === 0) return [];

  const groupMap = new Map<
    string,
    {
      rep: T;
      copyMap: Map<string, GroupedOpacCopy>;
      hasEbook: boolean;
      resourceTypes: string[];
    }
  >();

  for (const b of rawBooks) {
    if (!b) continue;
    const key = getOpacDedupGroupKey(b);
    const branchFallback =
      String(b.library_branch || b.col2 || '').trim() || defaultBranch;
    const locFallback =
      String(b.storage_location || b.category || '').trim() || '-';
    const rtFallback = String(b.resource_type || '').trim() || 'หนังสือทั่วไป';

    const sourceCopies: any[] =
      Array.isArray(b.copies_list) && b.copies_list.length > 0
        ? b.copies_list
        : [
            {
              id: b.id,
              accession_no: b.accession_no || b.barcode || b.id,
              barcode: b.barcode || b.accession_no || b.id,
              call_number: b.call_number || '',
              status: b.status,
              storage_location: locFallback,
              library_branch: branchFallback,
              resource_type: rtFallback,
              copy_no: 1,
              created_at: b.created_at,
            },
          ];

    let bucket = groupMap.get(key);
    if (!bucket) {
      bucket = {
        rep: { ...b },
        copyMap: new Map<string, GroupedOpacCopy>(),
        hasEbook: Boolean(b.has_ebook),
        resourceTypes: Array.isArray(b.resource_types) ? [...b.resource_types] : [],
      };
      groupMap.set(key, bucket);
    } else {
      // Enrich representative with best available metadata (cover, call_number, isbn, summary, ebook)
      const rep = bucket.rep as any;
      if ((!rep.cover_image || rep.cover_image === '-') && b.cover_image && b.cover_image !== '-') {
        rep.cover_image = b.cover_image;
      }
      if (!rep.call_number && b.call_number) rep.call_number = b.call_number;
      if (!rep.isbn && b.isbn) rep.isbn = b.isbn;
      if (!rep.description && b.description) rep.description = b.description;
      if (!rep.subject && b.subject) rep.subject = b.subject;
      if (b.has_ebook) bucket.hasEbook = true;
      if (Array.isArray(b.resource_types)) {
        for (const rt of b.resource_types) {
          if (rt && !bucket.resourceTypes.includes(rt)) bucket.resourceTypes.push(rt);
        }
      }
      // Prefer an available copy's status on the representative
      const repAvail = isAvailableBiblioStatus(
        resolveBiblioStatusDescription(rep.status, biblioStatuses),
        biblioStatuses
      );
      const curAvail = isAvailableBiblioStatus(
        resolveBiblioStatusDescription(b.status, biblioStatuses),
        biblioStatuses
      );
      if (!repAvail && curAvail) {
        rep.status = b.status;
      }
    }

    for (const sc of sourceCopies) {
      const rawAcc = String(sc.accession_no || sc.barcode || sc.id || b.id || '').trim();
      const formattedAcc = formatAccessionNo(rawAcc) || rawAcc;
      const copyId = String(sc.id || b.id || formattedAcc);
      const copyKey = formattedAcc ? `acc:${formattedAcc}` : `id:${copyId}`;
      const statusDesc = resolveBiblioStatusDescription(
        sc.status ?? b.status,
        biblioStatuses
      );

      if (!bucket.copyMap.has(copyKey)) {
        bucket.copyMap.set(copyKey, {
          id: copyId,
          accession_no: formattedAcc,
          barcode: formatAccessionNo(sc.barcode || sc.accession_no || b.barcode || b.accession_no || copyId) || formattedAcc,
          call_number: String(sc.call_number || b.call_number || '').trim(),
          status: statusDesc,
          storage_location:
            String(sc.storage_location || b.storage_location || b.category || '').trim() ||
            locFallback,
          library_branch:
            String(sc.library_branch || b.library_branch || b.col2 || '').trim() ||
            branchFallback,
          resource_type:
            String(sc.resource_type || b.resource_type || '').trim() || rtFallback,
          copy_no: Number(sc.copy_no || 1),
          created_at: sc.created_at || b.created_at,
        });
      }
    }
  }

  return Array.from(groupMap.values()).map(({ rep, copyMap, hasEbook, resourceTypes }) => {
    const sortedCopies = Array.from(copyMap.values())
      .sort((a, b) => {
        const na = parseNumericAcc(a.accession_no || a.barcode);
        const nb = parseNumericAcc(b.accession_no || b.barcode);
        if (na !== nb && na !== Number.MAX_SAFE_INTEGER && nb !== Number.MAX_SAFE_INTEGER) {
          return na - nb;
        }
        return String(a.accession_no || a.id).localeCompare(String(b.accession_no || b.id));
      })
      .map((c, idx) => ({
        ...c,
        copy_no: idx + 1,
      }));

    const availableCount = sortedCopies.filter((c) =>
      isAvailableBiblioStatus(resolveBiblioStatusDescription(c.status, biblioStatuses), biblioStatuses)
    ).length;

    const branchesList = Array.from(
      new Set(sortedCopies.map((c) => c.library_branch).filter(Boolean))
    );
    const accessionNumbers = Array.from(
      new Set(sortedCopies.map((c) => c.accession_no).filter(Boolean))
    );

    return {
      ...rep,
      has_ebook: hasEbook || Boolean((rep as any).has_ebook),
      resource_types:
        resourceTypes.length > 0 ? resourceTypes : (rep as any).resource_types || [],
      copies_list: sortedCopies,
      copy_count: sortedCopies.length,
      available_copy_count: availableCount,
      branches_list: branchesList,
      accession_numbers: accessionNumbers,
    };
  });
}

/**
 * Hydrate a single selected book with all sibling copies from allBooks
 * matching the same normalized Title + ISBN/ISSN so Items always displays every copy.
 */
export function hydrateBookWithSiblingCopies<T extends Record<string, any>>(
  book: T,
  allBooks: T[],
  biblioStatuses: any[] = [],
  defaultBranch = 'สาขาห้องสมุดอิกเราะอฺ'
): T {
  if (!book) return book;
  const targetKey = getOpacDedupGroupKey(book);
  const matching = (Array.isArray(allBooks) ? allBooks : []).filter(
    (candidate) => candidate && getOpacDedupGroupKey(candidate) === targetKey
  );
  if (matching.length === 0) {
    const grouped = groupOpacBooksByTitleAndIsbn([book], biblioStatuses, defaultBranch);
    return (grouped[0] as unknown as T) || book;
  }
  // Ensure the clicked book itself is included first so its primary id/metadata is preserved
  const combined = [book, ...matching.filter((m) => String(m.id) !== String(book.id))];
  const grouped = groupOpacBooksByTitleAndIsbn(combined, biblioStatuses, defaultBranch);
  return (grouped[0] as unknown as T) || book;
}

import { generateThaiCutter } from './thaiCutter';

const INVALID_TOKEN_RE = /^(null|undefined|nan|-+|n\/a|none)$/i;
const YEAR_TOKEN_RE = /^(19\d{2}|20\d{2}|24\d{2}|25\d{2}|26\d{2})$/;
const COPY_TOKEN_RE = /^(?:ฉ\.?|ฉบับ|c\.?)\s*(\d+)$/i;
const VOLUME_TOKEN_RE = /^(?:ล\.?|เล่ม|v\.?|vol\.?)\s*(\d+)$/i;

function cleanTokenList(raw: unknown): string[] {
  const str = String(raw ?? '').trim();
  if (!str) return [];
  // Normalize space after ฉ. / ล. when someone typed "ฉ. 1" or "ล. 2"
  const normalized = str
    .replace(/(ฉ\.|ฉบับ|ล\.|เล่ม|v\.|vol\.|c\.)\s+(\d+)/gi, '$1$2')
    .replace(/\s+/g, ' ');
  return normalized
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !INVALID_TOKEN_RE.test(t));
}

function extractValidYear(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str || INVALID_TOKEN_RE.test(str) || str === '0' || /^ม\.ป\.ป\.?$/.test(str)) {
    return '';
  }
  const match = str.match(/\b(2[456]\d{2}|19\d{2}|20\d{2})\b/);
  return match ? match[1] : '';
}

function parsePositiveCopyNo(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const m = str.match(/(\d+)/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  return Number.isFinite(num) && num >= 1 ? num : null;
}

export interface CallNumberBookLike {
  id?: string | number | null;
  call_number?: string | null;
  ddc?: string | null;
  call_sub?: string | null;
  author?: string | null;
  title?: string | null;
  publication_year?: string | number | null;
  copy_no?: number | string | null;
  accession_no?: string | null;
  barcode?: string | null;
  isbn?: string | null;
  copies_list?: Array<{ id?: string; accession_no?: string; barcode?: string; copy_no?: number }> | null;
}

/**
 * Formats a book's Call Number into the full Thai library standard:
 *   [เลขเรียกหนังสือ/DDC] [เลขคัตเตอร์] [ปีที่พิมพ์] [ล.X (optional)] [ฉ.X]
 * Example: ด อ542ต 2560 ฉ.1
 *
 * - Strips dirty literal "null"/"undefined" tokens
 * - Preserves existing Cutter if present; generates Thai Author Cutter when missing
 * - Appends 4-digit publication year when available
 * - Appends copy number `ฉ.X` (defaulting to `ฉ.1`) without duplicating existing tokens
 */
export function formatFullCallNumber(
  book: CallNumberBookLike | null | undefined,
  explicitCopyNo?: number | string | null
): string {
  if (!book) return '';

  const callTokens = cleanTokenList(book.call_number);
  const ddcTokens = cleanTokenList(book.ddc);
  const subTokens = cleanTokenList(book.call_sub);

  let ddcPart = '';
  let cutterPart = '';
  let yearPart = '';
  let volumePart = '';
  let copyPart = '';

  for (let i = 0; i < callTokens.length; i++) {
    const tok = callTokens[i];
    if (/^ม\.ป\.ป\.?$/.test(tok)) continue;

    const copyMatch = tok.match(COPY_TOKEN_RE);
    if (copyMatch) {
      copyPart = `ฉ.${parseInt(copyMatch[1], 10)}`;
      continue;
    }

    const volMatch = tok.match(VOLUME_TOKEN_RE);
    if (volMatch) {
      volumePart = `ล.${parseInt(volMatch[1], 10)}`;
      continue;
    }

    if (YEAR_TOKEN_RE.test(tok)) {
      if (!yearPart) yearPart = tok;
      continue;
    }

    if (!ddcPart) {
      ddcPart = tok;
      continue;
    }

    if (!cutterPart) {
      cutterPart = tok;
      continue;
    }
  }

  if (!ddcPart && ddcTokens.length > 0) {
    ddcPart = ddcTokens[0];
  }

  if (!cutterPart && subTokens.length > 0) {
    const subCandidate = subTokens.find(
      (t) => !YEAR_TOKEN_RE.test(t) && !COPY_TOKEN_RE.test(t) && !VOLUME_TOKEN_RE.test(t)
    );
    if (subCandidate) cutterPart = subCandidate;
  }

  if (!cutterPart && (book.author || book.title)) {
    const cleanAuthor = String(book.author || '').trim();
    const cleanTitle = String(book.title || '').trim();
    if (cleanAuthor || cleanTitle) {
      const effectiveAuthor =
        cleanAuthor && cleanAuthor !== '-' && cleanAuthor !== 'ไม่ระบุผู้แต่ง' ? cleanAuthor : '';
      cutterPart = generateThaiCutter(effectiveAuthor, cleanTitle);
    }
  }

  if (!yearPart) {
    yearPart = extractValidYear(book.publication_year);
  }

  // Explicit copyNo takes precedence if provided (e.g. rendering a specific copy row ฉ.2)
  const explicitNum = parsePositiveCopyNo(explicitCopyNo);
  if (explicitNum) {
    copyPart = `ฉ.${explicitNum}`;
  } else if (!copyPart) {
    let resolvedCopy = parsePositiveCopyNo(book.copy_no);
    if (!resolvedCopy && Array.isArray(book.copies_list) && book.copies_list.length > 0) {
      const targetId = String(book.id || '').trim();
      const targetAcc = String(book.accession_no || book.barcode || '').trim();
      const matched = book.copies_list.find(
        (c) =>
          (targetId && String(c.id || '').trim() === targetId) ||
          (targetAcc &&
            (String(c.accession_no || '').trim() === targetAcc ||
              String(c.barcode || '').trim() === targetAcc))
      );
      resolvedCopy = parsePositiveCopyNo(matched?.copy_no) || 1;
    }
    copyPart = `ฉ.${resolvedCopy || 1}`;
  }

  const parts = [ddcPart, cutterPart, yearPart, volumePart, copyPart].filter(Boolean);
  return parts.join(' ').trim();
}

/**
 * Extracts only the Cutter token (082 $b) from a book record, falling back to Thai Cutter generation.
 */
export function extractBookCutter(book: CallNumberBookLike | null | undefined): string {
  if (!book) return '';
  const subTokens = cleanTokenList(book.call_sub).filter(
    (t) => !YEAR_TOKEN_RE.test(t) && !COPY_TOKEN_RE.test(t) && !VOLUME_TOKEN_RE.test(t)
  );
  if (subTokens.length > 0) return subTokens[0];

  const callTokens = cleanTokenList(book.call_number);
  for (let i = 1; i < callTokens.length; i++) {
    const t = callTokens[i];
    if (!YEAR_TOKEN_RE.test(t) && !COPY_TOKEN_RE.test(t) && !VOLUME_TOKEN_RE.test(t) && !/^ม\.ป\.ป\.?$/.test(t)) {
      return t;
    }
  }

  const cleanAuthor = String(book.author || '').trim();
  const cleanTitle = String(book.title || '').trim();
  if (cleanAuthor || cleanTitle) {
    const effectiveAuthor =
      cleanAuthor && cleanAuthor !== '-' && cleanAuthor !== 'ไม่ระบุผู้แต่ง' ? cleanAuthor : '';
    return generateThaiCutter(effectiveAuthor, cleanTitle);
  }
  return '';
}

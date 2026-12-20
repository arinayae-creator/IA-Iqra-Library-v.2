import type {
  BillingNoticeBookItem,
  BillingNoticeInvoice,
  CashFlowEntry,
  FinancialReceipt,
  ReceiptLineItem,
} from '../types/acquisitionFinance';

export const DEFAULT_LOST_BOOK_PROCESSING_FEE = 50;

export const COMBINED_OVERDUE_AND_LOST_LABEL = 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด';
export const LOST_DAMAGED_FINE_LABEL = 'ค่าปรับหนังสือหาย/ชำรุด';
export const OVERDUE_FINE_LABEL = 'ค่าปรับเกินกำหนด';

export type UnifiedOpacFeeType =
  | 'ค่าปรับ'
  | 'เครดิต'
  | 'ค่าปรับหนังสือหาย/ชำรุด'
  | 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด';

export function formatBahtCompact(val: number | string | null | undefined): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

export function roundMoney(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Number(val.toFixed(2));
}

export function extractYmdDate(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const dt = new Date(s.replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

export function getBangkokTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Format a Date or ISO timestamp into `YYYY-MM-DD HH:mm:ss` in Asia/Bangkok (UTC+7)
 * suitable for PostgreSQL/MySQL `timestamp without time zone` columns.
 * - Empty input -> current Bangkok wall-clock time (never raw UTC).
 * - Date-only `YYYY-MM-DD` -> `YYYY-MM-DD 00:00:00`.
 * - Timezone-less `YYYY-MM-DD[ T]HH:mm:ss` -> preserved as Bangkok wall-clock time.
 * - ISO string with `Z` or `±HH:mm` offset -> converted accurately to Asia/Bangkok (UTC+7).
 */
export function formatBangkokDbDatetime(isoOrDate?: string | Date | null): string {
  const formatDateInBangkok = (dt: Date): string => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(dt);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hourRaw = get('hour');
    const hour = hourRaw === '24' ? '00' : hourRaw;
    return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
  };

  if (!isoOrDate) return formatDateInBangkok(new Date());
  if (isoOrDate instanceof Date) {
    return Number.isNaN(isoOrDate.getTime()) ? formatDateInBangkok(new Date()) : formatDateInBangkok(isoOrDate);
  }
  const s = String(isoOrDate).trim();
  if (!s) return formatDateInBangkok(new Date());
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00:00`;
  // Already a timezone-less DB datetime string (no Z and no +HH:mm / -HH:mm after time part)
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)) {
    return s.slice(0, 19).replace('T', ' ');
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateInBangkok(parsed);
  }
  return s.slice(0, 19).replace('T', ' ');
}

export function extractBarcodeFromAccountDesc(desc?: string | null): string {
  const s = String(desc || '');
  const m = s.match(/barcode\s*=\s*([A-Za-z0-9_-]+)/i);
  if (m?.[1]) return m[1].trim();
  const m2 = s.match(/บาร์โค้ด\s*([A-Za-z0-9_-]+)/i);
  if (m2?.[1]) return m2[1].trim();
  return '';
}

export function extractOverdueDaysFromAccountDesc(desc?: string | null): number {
  const s = String(desc || '');
  const m = s.match(/เกินกำหนด\s*(\d+)\s*วัน/);
  if (m?.[1]) return Math.max(0, parseInt(m[1], 10) || 0);
  const m2 = s.match(/ล่าช้า\s*(\d+)\s*วัน/);
  if (m2?.[1]) return Math.max(0, parseInt(m2[1], 10) || 0);
  return 0;
}

export function extractLostBookTitleFromDesc(desc?: string | null): string {
  let s = String(desc || '').trim();
  if (!s) return 'หนังสือห้องสมุด';
  // Remove leading prefixes like "แจ้งหนังสือหาย: " or "ค่าชดใช้หนังสือสูญหาย: " or "ค่าปรับเกินกำหนด X วัน (แจ้งหนังสือหาย): "
  s = s.replace(/^ค่าปรับเกินกำหนด\s*\d*\s*วัน\s*\(แจ้งหนังสือหาย\)\s*:\s*/i, '');
  s = s.replace(/^(?:แจ้งหนังสือหาย|แจ้งหนังสือชำรุด|ค่าชดใช้หนังสือสูญหาย|ค่าชดใช้หนังสือหาย|ค่าซ่อมหนังสือชำรุด|ค่าปรับหนังสือหาย\/ชำรุด)\s*:\s*/i, '');
  // Remove trailing "(barcode=...)" and optional note after it
  s = s.replace(/\s*\(\s*barcode\s*=[^)]*\).*$/i, '').trim();
  return s || 'หนังสือห้องสมุด';
}

export function cleanBookTitleForCashflow(raw?: string | null): string {
  let s = String(raw || '').trim();
  if (!s) return 'หนังสือห้องสมุด';
  s = s.replace(/^\d+\.\s*/, '');
  s = s.replace(
    /^(?:ชำระค่าปรับหนังสือหาย\/ชำรุด|ชำระค่าปรับหนังสือหาย|ชำระค่าปรับหนังสือชำรุด|ค่าปรับ\/ค่าชดใช้หนังสือหาย|ค่าปรับ\/ค่าซ่อมหนังสือชำรุด|ค่าชดใช้หนังสือสูญหาย|ค่าชดใช้หนังสือหาย|ค่าซ่อมหนังสือชำรุด|ค่าปรับหนังสือหาย\/ชำรุด|แจ้งหนังสือหาย|แจ้งหนังสือชำรุด)\s*:\s*/i,
    ''
  );
  s = s.replace(/\s*\(\s*barcode\s*=[^)]*\).*$/i, '');
  s = s.replace(/\s*\((?:เงินสด|โอนเงิน[^)]*|โอนผ่าน[^)]*|QR[^)]*|พร้อมเพย์[^)]*|เช็ค[^)]*)\)\s*$/i, '');
  s = s.replace(/\s+\d+\s*เล่ม\s+[\d,]+(?:\.\d+)?\s*บาท\s*$/i, '');
  s = s.replace(/\s+[\d,]+(?:\.\d+)?\s*บาท\s*$/i, '');
  return s.trim() || 'หนังสือห้องสมุด';
}

export function parsePaymentDescriptionForSplit(
  desc: string,
  totalAmt: number
): Array<{
  description: string;
  amount: number;
  categoryTag: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
  bookTitle?: string;
  overdueDays?: number;
}> {
  const raw = String(desc || '').trim();
  if (!raw || !raw.includes('+')) return [];
  // Strip trailing payment method e.g. "(เงินสด)"
  const stripped = raw
    .replace(/\s*\((?:เงินสด|โอนเงิน[^)]*|โอนผ่าน[^)]*|QR[^)]*|พร้อมเพย์[^)]*|เช็ค[^)]*)\)\s*$/i, '')
    .trim();
  const parts = stripped
    .split(/\s*\+\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return [];

  const parsed: Array<{
    description: string;
    amount: number;
    categoryTag: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
    bookTitle?: string;
    overdueDays?: number;
  }> = [];

  for (const part of parts) {
    const amtMatch = part.match(/([\d,]+(?:\.\d+)?)\s*บาท\s*$/);
    const amt = amtMatch ? roundMoney(parseFloat(amtMatch[1].replace(/,/g, ''))) : 0;
    if (amt <= 0) continue;

    if (/ค่าดำเนินการ/.test(part)) {
      parsed.push({
        description: `ค่าดำเนินการ ${formatBahtCompact(amt)} บาท`,
        amount: amt,
        categoryTag: 'processing_fee',
      });
    } else if (/ค่าปรับเกินกำหนด|เกินกำหนด|ค้างส่ง/.test(part) && !/ชำระค่าปรับหนังสือหาย|แจ้งหนังสือหาย/.test(part)) {
      const days = extractOverdueDaysFromAccountDesc(part);
      parsed.push({
        description: part,
        amount: amt,
        categoryTag: 'overdue_fine',
        overdueDays: days,
      });
    } else {
      const cleanTitle = cleanBookTitleForCashflow(part);
      parsed.push({
        description: part,
        amount: amt,
        categoryTag: 'lost_fine',
        bookTitle: cleanTitle,
      });
    }
  }

  if (parsed.length < 2) return [];
  const sum = roundMoney(parsed.reduce((s, p) => s + p.amount, 0));
  if (totalAmt > 0 && Math.abs(sum - roundMoney(totalAmt)) > 0.05) {
    return [];
  }
  return parsed;
}

export function isProcessingFeeAccountRow(row: {
  transaction_type_cd?: string;
  description?: string;
  amount?: number;
}): boolean {
  const amt = Number(row?.amount || 0);
  const cd = String(row?.transaction_type_cd || '').trim().toLowerCase();
  if (amt <= 0 && !cd.startsWith('+')) return false;
  const desc = String(row?.description || '').trim();
  return /ค่าดำเนินการ/.test(desc);
}

export function isOverdueChargeAccountRow(row: {
  transaction_type_cd?: string;
  description?: string;
  amount?: number;
}): boolean {
  const amt = Number(row?.amount || 0);
  const cd = String(row?.transaction_type_cd || '').trim().toLowerCase();
  if (amt <= 0 && !cd.startsWith('+')) return false;
  const desc = String(row?.description || '').trim();
  if (/ค่าดำเนินการ/.test(desc)) return false;
  if (/^ค่าปรับเกินกำหนด/.test(desc)) return true;
  if (/เกินกำหนด|ค้างส่ง|ค่าปรับล่าสุด|ล่าช้า/.test(desc) && !/^แจ้งหนังสือหาย|^แจ้งหนังสือชำรุด|^ค่าชดใช้หนังสือ/.test(desc)) {
    return true;
  }
  return false;
}

export function isLostBookChargeAccountRow(row: {
  transaction_type_cd?: string;
  description?: string;
  amount?: number;
}): boolean {
  const amt = Number(row?.amount || 0);
  const cd = String(row?.transaction_type_cd || '').trim().toLowerCase();
  if (amt <= 0 && !cd.startsWith('+')) return false;
  const desc = String(row?.description || '').trim();
  if (/ค่าดำเนินการ/.test(desc)) return false;
  if (/^ค่าปรับเกินกำหนด/.test(desc)) return false;
  if (cd === '+n') return true;
  return /แจ้งหนังสือหาย|แจ้งหนังสือชำรุด|หนังสือสูญหาย|ค่าชดใช้หนังสือ|หนังสือหาย|หนังสือชำรุด|lost|damaged/i.test(desc);
}

export function isOverdueFromLostReportAccountRow(row: {
  transaction_type_cd?: string;
  description?: string;
  amount?: number;
}): boolean {
  if (!isOverdueChargeAccountRow(row)) return false;
  const desc = String(row?.description || '').trim();
  return /แจ้งหนังสือหาย|แจ้งหนังสือชำรุด|หนังสือหาย|สูญหาย/.test(desc);
}

export function resolveUnifiedFineCategory(params: {
  hasLostOrDamaged: boolean;
  hasOverdue: boolean;
  fallbackCategory?: string;
}): string {
  if (params.hasLostOrDamaged && params.hasOverdue) {
    return COMBINED_OVERDUE_AND_LOST_LABEL;
  }
  if (params.hasLostOrDamaged) {
    return LOST_DAMAGED_FINE_LABEL;
  }
  if (params.hasOverdue) {
    return OVERDUE_FINE_LABEL;
  }
  return params.fallbackCategory || OVERDUE_FINE_LABEL;
}

export function resolveUnifiedOpacFeeType(params: {
  hasLostOrDamaged: boolean;
  hasOverdue: boolean;
  isCredit?: boolean;
}): UnifiedOpacFeeType {
  if (params.isCredit) return 'เครดิต';
  if (params.hasLostOrDamaged && params.hasOverdue) {
    return COMBINED_OVERDUE_AND_LOST_LABEL;
  }
  if (params.hasLostOrDamaged) {
    return LOST_DAMAGED_FINE_LABEL;
  }
  return 'ค่าปรับ';
}

/**
 * Determine whether a `transaction_type_dm` entry or `member_account` row represents a fine/fee payment
 * (e.g. `-p` ชำระค่าปรับ, `-q` ชำระค่าดำเนินการห้องสมุด, `-r` ชำระค่าปรับหนังสือหาย/ชำรุด)
 * as opposed to a charge (`+c`, `+n`) or non-cash credit/waiver (`-s` เครดิต, `-c`, `-r` ลดหนี้/ยกเว้น).
 */
export function isPaymentTransactionCodeOrDesc(
  code?: string | null,
  description?: string | null
): boolean {
  const cd = String(code || '').trim().toLowerCase();
  const desc = String(description || '').trim();
  if (cd.startsWith('+')) return false;
  if (cd === '-p' || cd === '-q' || cd === '-p_lost') return true;
  if (cd === '-c' || cd === '-s') return false;
  if (cd.startsWith('-')) {
    if (/ยกเว้น|ลดหนี้|เครดิต|waive|credit/i.test(desc)) return false;
    if (/ชำระ/.test(desc)) return true;
  }
  return false;
}

export type MemberAccountCategoryKind = 'overdue' | 'lost_damaged' | 'credit';

/**
 * Classify a member_account row or form description into:
 * - 'overdue'      -> ค่าปรับเกินกำหนด (+c) / ชำระค่าปรับเกินกำหนด (-p)
 * - 'lost_damaged' -> ค่าปรับหนังสือหาย/ชำรุด (+n) / ชำระค่าปรับหนังสือหาย/ชำรุด (-r)
 *                     (includes lost/damaged books AND processing fees ค่าดำเนินการ)
 * - 'credit'       -> เครดิต / ลดหนี้ / ยกเว้น (-s)
 */
export function classifyMemberAccountCategory(params: {
  code?: string | null;
  description?: string | null;
  amount?: number | null;
}): MemberAccountCategoryKind {
  const cd = String(params.code || '').trim().toLowerCase();
  const desc = String(params.description || '').trim();
  const amt = Number(params.amount ?? 0);
  const isDebit = cd.startsWith('+') || (cd === '' && amt > 0);

  if (
    !isDebit &&
    (cd === '-s' ||
      cd === '-c' ||
      (/ยกเว้น|ลดหนี้|เครดิต|waive|credit/i.test(desc) && !/ชำระ/.test(desc)))
  ) {
    return 'credit';
  }

  // 1. Overdue-specific descriptions (including "ค่าปรับเกินกำหนด X วัน (แจ้งหนังสือหาย): ...")
  if (/^(?:ชำระ)?(?:ค่าปรับ)?เกินกำหนด|^ค่าปรับล่าสุด|^ชำระค่าปรับค้างส่ง|^ค่าปรับค้างส่ง/.test(desc)) {
    return 'overdue';
  }

  // 2. Lost/damaged book OR processing fee -> lost_damaged
  const hasProcFee = /ค่าดำเนินการ/.test(desc);
  const hasLostDamaged =
    /หนังสือหาย|หนังสือชำรุด|สูญหาย|ชำรุด|ชดใช้หนังสือ|แจ้งหนังสือหาย|แจ้งหนังสือชำรุด|ค่าซ่อมหนังสือ|lost|damaged/i.test(
      desc
    );
  if (hasProcFee || hasLostDamaged) {
    return 'lost_damaged';
  }

  // 3. Any other overdue/late keyword -> overdue
  if (/เกินกำหนด|ค้างส่ง|ล่าช้า|overdue/i.test(desc)) {
    return 'overdue';
  }

  // 4. Fallback to transaction code
  if (cd === '+n' || cd === '-r' || cd === '-q' || cd === '-p_lost') {
    return 'lost_damaged';
  }
  return 'overdue';
}

export function resolveMemberAccountDisplayLabel(params: {
  code?: string | null;
  description?: string | null;
  amount?: number | null;
  dbTypeDescription?: string | null;
}): string {
  const cd = String(params.code || '').trim().toLowerCase();
  const amt = Number(params.amount ?? 0);
  const isDebit = cd.startsWith('+') || amt > 0;
  const isPay =
    !isDebit && isPaymentTransactionCodeOrDesc(cd, params.dbTypeDescription || params.description);
  const kind = classifyMemberAccountCategory(params);

  if (isDebit) {
    return kind === 'lost_damaged' ? 'ค่าปรับหนังสือหาย/ชำรุด' : 'ค่าปรับเกินกำหนด';
  }
  if (isPay) {
    return kind === 'lost_damaged' ? 'ชำระค่าปรับหนังสือหาย/ชำรุด' : 'ชำระค่าปรับเกินกำหนด';
  }
  if (kind === 'credit') {
    return String(params.dbTypeDescription || '').trim() || 'เครดิต';
  }
  return String(params.dbTypeDescription || '').trim() || 'รายการปรับปรุงบัญชี';
}

export interface LostBookRoundBook {
  transid: number;
  title: string;
  barcode: string;
  price: number;
  remaining: number;
  createDt: string;
}

export interface LostBookRoundOverdue {
  transid: number;
  title: string;
  barcode: string;
  days: number;
  amount: number;
  remaining: number;
  createDt: string;
}

export interface MemberLostBookRoundSummary {
  roundDate: string; // YYYY-MM-DD (Bangkok calendar date)
  books: LostBookRoundBook[];
  booksTotal: number;
  booksRemaining: number;
  processingFeeTransid: number | null;
  hasRecordedProcessingFee: boolean;
  roundKey?: string;
  roundSeq?: number;
  processingFee: number;
  processingFeeRemaining: number;
  overdueItems: LostBookRoundOverdue[];
  overdueDays: number;
  overdueTotal: number;
  overdueRemaining: number;
  lostPlusProcTotal: number;
  lostPlusProcRemaining: number;
  grandTotal: number;
  grandRemaining: number;
  paidAmount: number;
  isFullyPaid: boolean;
  autoPaymentNote: string;
  autoFullPaymentNote: string;
}

export interface AccountRowLike {
  mbrid?: number;
  transid: number;
  create_dt?: string;
  transaction_type_cd?: string;
  amount: number;
  description?: string;
}

/**
 * FIFO-reconcile a member's account rows and group lost/damaged book charges into billing rounds.
 * Enforces:
 * - Same-day UNPAID lost books share 1 round and 1 x 50 THB processing fee (combined invoice & receipt).
 * - If an earlier round on the SAME day was ALREADY paid/settled before a newer lost/overdue charge occurred,
 *   the newer charge starts a SEPARATE same-day round so Round 2 never pulls in Round 1's already-paid items.
 * - Different-day lost books are strictly separated into distinct rounds.
 * - Overdue fines linked by `(แจ้งหนังสือหาย)` or same book barcode attach ONLY to their chronologically matching round.
 */
export function analyzeMemberLostBookRounds(
  accounts: AccountRowLike[],
  defaultProcessingFee = DEFAULT_LOST_BOOK_PROCESSING_FEE
): {
  rounds: MemberLostBookRoundSummary[];
  unpaidRounds: MemberLostBookRoundSummary[];
  chargeRemainingMap: Map<number, { paid: number; remaining: number; lastPaidAt: string; lastPaidTransid: number }>;
} {
  const asc = [...(accounts || [])].sort((a, b) => Number(a.transid || 0) - Number(b.transid || 0));

  type ChargeSlot = {
    tx: AccountRowLike;
    transid: number;
    kind: 'lost_book' | 'processing_fee' | 'overdue' | 'other';
    ymd: string;
    barcode: string;
    original: number;
    paid: number;
    remaining: number;
    lastPaidAt: string;
    lastPaidTransid: number;
  };

  const chargeSlots: ChargeSlot[] = [];
  for (const tx of asc) {
    const amt = Number(tx.amount || 0);
    const cd = String(tx.transaction_type_cd || '').trim().toLowerCase();
    if (amt <= 0 || cd.startsWith('-')) continue;
    const kind: ChargeSlot['kind'] = isProcessingFeeAccountRow(tx)
      ? 'processing_fee'
      : isLostBookChargeAccountRow(tx)
        ? 'lost_book'
        : isOverdueChargeAccountRow(tx)
          ? 'overdue'
          : 'other';
    const orig = roundMoney(amt);
    chargeSlots.push({
      tx,
      transid: Number(tx.transid),
      kind,
      ymd: extractYmdDate(tx.create_dt),
      barcode: extractBarcodeFromAccountDesc(tx.description).toLowerCase(),
      original: orig,
      paid: 0,
      remaining: orig,
      lastPaidAt: '',
      lastPaidTransid: 0,
    });
  }

  const paymentsPool = asc
    .filter((tx) => {
      const cd = String(tx.transaction_type_cd || '').trim().toLowerCase();
      if (isPaymentTransactionCodeOrDesc(cd, tx.description)) return true;
      return Number(tx.amount || 0) < 0 && cd !== '-c';
    })
    .map((tx) => ({
      transid: Number(tx.transid || 0),
      remaining: roundMoney(Math.abs(Number(tx.amount || 0))),
      paidAt: String(tx.create_dt || ''),
      ymd: extractYmdDate(tx.create_dt),
      desc: String(tx.description || ''),
      barcode: extractBarcodeFromAccountDesc(tx.description).toLowerCase(),
    }));

  // Scope-aware chronological FIFO allocation:
  // Always prefer charges created AT OR BEFORE the payment transid (c.transid <= p.transid) first
  // so an earlier payment (e.g. Round 1 at 01:41) can NEVER accidentally settle a later Round 2 charge (02:51).
  const applyPaymentToPredicate = (
    p: (typeof paymentsPool)[number],
    predicate: (c: ChargeSlot) => boolean,
    allowFutureCharges = false
  ) => {
    for (const c of chargeSlots) {
      if (p.remaining <= 0.009) break;
      if (c.remaining <= 0.009) continue;
      if (!allowFutureCharges && p.transid > 0 && c.transid > p.transid) continue;
      if (!predicate(c)) continue;
      const take = Math.min(p.remaining, c.remaining);
      p.remaining = roundMoney(p.remaining - take);
      c.remaining = roundMoney(c.remaining - take);
      if (c.remaining <= 0.009) c.remaining = 0;
      c.paid = roundMoney(c.paid + take);
      c.lastPaidAt = p.paidAt;
      if (p.transid > c.lastPaidTransid) c.lastPaidTransid = p.transid;
    }
  };

  for (const p of paymentsPool) {
    if (p.remaining <= 0.009) continue;
    const mentionsLostOrProc = /หาย|ชำรุด|ชดใช้|สูญหาย|ค่าดำเนินการ/.test(p.desc);
    const mentionsOverdue = /เกินกำหนด|ค้างส่ง/.test(p.desc);

    if (mentionsLostOrProc && !mentionsOverdue) {
      applyPaymentToPredicate(
        p,
        (c) => (c.kind === 'lost_book' || c.kind === 'processing_fee') && Boolean(p.ymd && c.ymd === p.ymd)
      );
      applyPaymentToPredicate(p, (c) => c.kind === 'lost_book' || c.kind === 'processing_fee');
      applyPaymentToPredicate(p, () => true);
      if (p.remaining > 0.009) applyPaymentToPredicate(p, () => true, true);
    } else if (mentionsOverdue && !mentionsLostOrProc) {
      applyPaymentToPredicate(
        p,
        (c) =>
          c.kind === 'overdue' &&
          (Boolean(p.barcode && c.barcode === p.barcode) || Boolean(p.ymd && c.ymd === p.ymd))
      );
      applyPaymentToPredicate(p, (c) => c.kind === 'overdue');
      applyPaymentToPredicate(p, () => true);
      if (p.remaining > 0.009) applyPaymentToPredicate(p, () => true, true);
    } else {
      applyPaymentToPredicate(p, () => true);
      if (p.remaining > 0.009) applyPaymentToPredicate(p, () => true, true);
    }
  }

  const chargeRemainingMap = new Map<
    number,
    { paid: number; remaining: number; lastPaidAt: string; lastPaidTransid: number }
  >();
  for (const c of chargeSlots) {
    chargeRemainingMap.set(c.transid, {
      paid: c.paid,
      remaining: c.remaining <= 0.009 ? 0 : c.remaining,
      lastPaidAt: c.lastPaidAt,
      lastPaidTransid: c.lastPaidTransid,
    });
  }

  type WorkingRound = {
    roundKey: string;
    roundDate: string;
    roundSeq: number;
    minTransid: number;
    maxSettledTransid: number;
    books: LostBookRoundBook[];
    barcodes: Set<string>;
    processingFeeTransid: number | null;
    processingFee: number;
    processingFeeRemaining: number;
    overdueItems: LostBookRoundOverdue[];
  };

  // Pass 1: group lost book charges by calendar date, splitting into a new same-day round
  // whenever the previous round on that date was ALREADY fully settled before this charge was created
  // (or already contains the exact same book barcode).
  const roundsByDate = new Map<string, WorkingRound[]>();
  const allWorkingRounds: WorkingRound[] = [];

  for (const tx of asc) {
    if (!isLostBookChargeAccountRow(tx)) continue;
    const roundDate = extractYmdDate(tx.create_dt) || getBangkokTodayYmd();
    const tid = Number(tx.transid);
    const state = chargeRemainingMap.get(tid) || {
      paid: 0,
      remaining: roundMoney(Math.abs(Number(tx.amount || 0))),
      lastPaidAt: '',
      lastPaidTransid: 0,
    };
    const barcode = extractBarcodeFromAccountDesc(tx.description);
    const barcodeLower = barcode.toLowerCase();
    const title = extractLostBookTitleFromDesc(tx.description);

    const dateList = roundsByDate.get(roundDate) || [];
    const latestRound = dateList.length > 0 ? dateList[dateList.length - 1] : null;

    const latestWasAlreadySettledBeforeThisTx = Boolean(
      latestRound &&
        latestRound.books.length > 0 &&
        latestRound.books.every((b) => {
          const bs = chargeRemainingMap.get(b.transid);
          return Boolean(bs && bs.remaining <= 0.009 && bs.lastPaidTransid > 0 && bs.lastPaidTransid < tid);
        })
    );
    const latestAlreadyHasSameBarcode = Boolean(
      latestRound && barcodeLower && latestRound.barcodes.has(barcodeLower)
    );

    let targetRound: WorkingRound;
    if (!latestRound || latestWasAlreadySettledBeforeThisTx || latestAlreadyHasSameBarcode) {
      const seq = dateList.length + 1;
      targetRound = {
        roundKey: seq === 1 ? roundDate : `${roundDate}#${seq}`,
        roundDate,
        roundSeq: seq,
        minTransid: tid,
        maxSettledTransid: state.remaining <= 0.009 ? state.lastPaidTransid : 0,
        books: [],
        barcodes: new Set<string>(),
        processingFeeTransid: null,
        processingFee: 0,
        processingFeeRemaining: 0,
        overdueItems: [],
      };
      dateList.push(targetRound);
      roundsByDate.set(roundDate, dateList);
      allWorkingRounds.push(targetRound);
    } else {
      targetRound = latestRound;
      if (tid < targetRound.minTransid) targetRound.minTransid = tid;
      if (state.remaining <= 0.009 && state.lastPaidTransid > targetRound.maxSettledTransid) {
        targetRound.maxSettledTransid = state.lastPaidTransid;
      }
    }

    targetRound.books.push({
      transid: tid,
      title,
      barcode,
      price: roundMoney(Math.abs(Number(tx.amount || 0))),
      remaining: state.remaining,
      createDt: String(tx.create_dt || ''),
    });
    if (barcodeLower) targetRound.barcodes.add(barcodeLower);
  }

  // Pass 2: attach processing fee rows to their chronologically matching round on that date
  for (const tx of asc) {
    if (!isProcessingFeeAccountRow(tx)) continue;
    const tid = Number(tx.transid);
    const txDate = extractYmdDate(tx.create_dt);
    const descDateMatch = String(tx.description || '').match(/(\d{4}-\d{2}-\d{2})/);
    const targetDate = (descDateMatch && roundsByDate.has(descDateMatch[1]) ? descDateMatch[1] : txDate) || '';
    const dateRounds = targetDate ? roundsByDate.get(targetDate) : undefined;
    if (!dateRounds || dateRounds.length === 0) continue;

    const state = chargeRemainingMap.get(tid) || {
      paid: 0,
      remaining: roundMoney(Math.abs(Number(tx.amount || 0))),
      lastPaidAt: '',
      lastPaidTransid: 0,
    };

    // Match the round on targetDate that does not already have a processing fee (preferring minTransid <= tid, or unpaid if fee is unpaid)
    let matchedRound: WorkingRound | undefined =
      [...dateRounds]
        .reverse()
        .find((r) => r.processingFeeTransid === null && r.minTransid <= tid) ||
      dateRounds.find((r) => r.processingFeeTransid === null) ||
      dateRounds[dateRounds.length - 1];

    if (!matchedRound) continue;
    matchedRound.processingFeeTransid = tid;
    matchedRound.processingFee = roundMoney(matchedRound.processingFee + Math.abs(Number(tx.amount || 0)));
    matchedRound.processingFeeRemaining = roundMoney(matchedRound.processingFeeRemaining + state.remaining);
  }

  // Pass 3: attach overdue fine rows belonging to a lost book round
  // CRITICAL: NEVER pull an already-paid overdue charge (settled BEFORE a newer round started)
  // or a different book's already-paid overdue charge into a newer round!
  for (const tx of asc) {
    if (!isOverdueChargeAccountRow(tx)) continue;
    const tid = Number(tx.transid);
    const txDate = extractYmdDate(tx.create_dt);
    const barcode = extractBarcodeFromAccountDesc(tx.description);
    const barcodeLower = barcode.toLowerCase();
    const isExplicitLostOverdue = isOverdueFromLostReportAccountRow(tx);
    const state = chargeRemainingMap.get(tid) || {
      paid: 0,
      remaining: roundMoney(Math.abs(Number(tx.amount || 0))),
      lastPaidAt: '',
      lastPaidTransid: 0,
    };
    const isAlreadySettled = state.remaining <= 0.009 && state.lastPaidTransid > 0;

    const isCompatibleChronologically = (r: WorkingRound): boolean => {
      // If this overdue charge was ALREADY completely paid BEFORE round r's first lost-book charge was even created,
      // it belongs to an earlier already-settled round and MUST NOT bleed into round r!
      if (isAlreadySettled && state.lastPaidTransid < r.minTransid) {
        return false;
      }
      return true;
    };

    let matchedRound: WorkingRound | undefined;

    // 1) Exact barcode match on the same date (prefer chronologically compatible round)
    if (barcodeLower && txDate && roundsByDate.has(txDate)) {
      const sameDateRounds = roundsByDate.get(txDate)!;
      matchedRound =
        [...sameDateRounds]
          .reverse()
          .find((r) => r.barcodes.has(barcodeLower) && isCompatibleChronologically(r)) ||
        sameDateRounds.find((r) => r.barcodes.has(barcodeLower));
    }

    // 2) Exact barcode match across any date (e.g. overdue created at slightly different time)
    if (!matchedRound && barcodeLower) {
      matchedRound =
        [...allWorkingRounds]
          .reverse()
          .find((r) => r.barcodes.has(barcodeLower) && isCompatibleChronologically(r));
    }

    // 3) Explicit "(แจ้งหนังสือหาย)" on the same date ONLY if NOT already paid before the round started
    //    AND either has no conflicting barcode or is still unpaid with an unpaid round on the same day.
    if (!matchedRound && isExplicitLostOverdue && txDate && roundsByDate.has(txDate)) {
      const sameDateRounds = roundsByDate.get(txDate)!;
      matchedRound = [...sameDateRounds]
        .reverse()
        .find((r) => {
          if (!isCompatibleChronologically(r)) return false;
          // If the overdue row specifies a barcode that doesn't match any book in round r,
          // only merge if BOTH this overdue row and round r are still UNPAID (same-day unpaid merge rule).
          if (barcodeLower && r.barcodes.size > 0 && !r.barcodes.has(barcodeLower)) {
            const roundStillUnpaid = r.books.some((b) => b.remaining > 0.009) || r.processingFeeRemaining > 0.009;
            return state.remaining > 0.009 && roundStillUnpaid;
          }
          return true;
        });
    }

    if (!matchedRound) continue;

    matchedRound.overdueItems.push({
      transid: tid,
      title: extractLostBookTitleFromDesc(tx.description),
      barcode,
      days: extractOverdueDaysFromAccountDesc(tx.description),
      amount: roundMoney(Math.abs(Number(tx.amount || 0))),
      remaining: state.remaining,
      createDt: String(tx.create_dt || ''),
    });
  }

  const rounds: MemberLostBookRoundSummary[] = allWorkingRounds
    .sort((a, b) => a.roundDate.localeCompare(b.roundDate) || a.minTransid - b.minTransid)
    .map((r) => {
      const booksTotal = roundMoney(r.books.reduce((s, b) => s + b.price, 0));
      const booksRemaining = roundMoney(r.books.reduce((s, b) => s + b.remaining, 0));
      const hasRecordedProcessingFee = r.processingFeeTransid !== null;
      const overdueTotal = roundMoney(r.overdueItems.reduce((s, o) => s + o.amount, 0));
      const overdueRemaining = roundMoney(r.overdueItems.reduce((s, o) => s + o.remaining, 0));
      const overdueDays = r.overdueItems.reduce((s, o) => s + o.days, 0);

      // Only count a processing fee when an actual processing-fee charge row exists in member_account.
      // Manual lost-book charges where the operator opted out of the processing fee must NOT invent phantom debt.
      const effectiveProcFee = hasRecordedProcessingFee ? r.processingFee : 0;
      const effectiveProcRemaining = hasRecordedProcessingFee ? r.processingFeeRemaining : 0;

      const lostPlusProcTotal = roundMoney(booksTotal + effectiveProcFee);
      const lostPlusProcRemaining = roundMoney(booksRemaining + effectiveProcRemaining);
      const grandTotal = roundMoney(booksTotal + effectiveProcFee + overdueTotal);
      const grandRemaining = roundMoney(booksRemaining + effectiveProcRemaining + overdueRemaining);
      const paidAmount = roundMoney(Math.max(0, grandTotal - grandRemaining));

      const bookNoteParts = r.books.map(
        (b) => `${b.title} ${formatBahtCompact(b.price)} บาท`
      );
      const procPart = effectiveProcFee > 0 ? ` + ค่าดำเนินการ ${formatBahtCompact(effectiveProcFee)} บาท` : '';
      const autoPaymentNote = `ชำระค่าปรับหนังสือหาย: ${bookNoteParts.join(', ')}${procPart}`;
      const overduePart =
        overdueTotal > 0
          ? ` + ค่าปรับเกินกำหนด${overdueDays > 0 ? ` ${overdueDays} วัน` : ''} ${formatBahtCompact(overdueTotal)} บาท`
          : '';
      const autoFullPaymentNote = `${autoPaymentNote}${overduePart}`;

      return {
        roundDate: r.roundDate,
        roundKey: r.roundKey,
        roundSeq: r.roundSeq,
        books: r.books,
        booksTotal,
        booksRemaining,
        processingFeeTransid: r.processingFeeTransid,
        hasRecordedProcessingFee,
        processingFee: effectiveProcFee,
        processingFeeRemaining: effectiveProcRemaining,
        overdueItems: r.overdueItems,
        overdueDays,
        overdueTotal,
        overdueRemaining,
        lostPlusProcTotal,
        lostPlusProcRemaining,
        grandTotal,
        grandRemaining,
        paidAmount,
        isFullyPaid: grandRemaining <= 0.009,
        autoPaymentNote,
        autoFullPaymentNote,
      };
    });

  const unpaidRounds = rounds.filter((r) => !r.isFullyPaid);
  return { rounds, unpaidRounds, chargeRemainingMap };
}

/**
 * Build an automatic human-readable Thai description & suggested amount for a member fine payment
 * based on remaining unpaid charges in `member_account`.
 * Examples:
 * - Only overdue fine remains: "ชำระค่าปรับเกินกำหนด 5 วัน : เจาะๆ เน้นๆ Tense+Passive Voice"
 * - Lost book + processing fee: "ชำระค่าปรับหนังสือหาย: เจาะๆ เน้นๆ Tense+Passive Voice 50 บาท + ค่าดำเนินการ 50 บาท"
 * - Lost + processing + overdue: "ชำระค่าปรับหนังสือหาย: เจาะๆ เน้นๆ Tense+Passive Voice 50 บาท + ค่าดำเนินการ 50 บาท + ค่าปรับเกินกำหนด 5 วัน 5 บาท"
 */
export function buildAutoFinePaymentSuggestion(
  accounts: AccountRowLike[],
  options?: {
    defaultProcessingFee?: number;
    mode?: 'all' | 'overdue_only' | 'lost_only' | 'processing_only';
    roundDate?: string;
    targetAmount?: number;
  }
): { amount: number; description: string } {
  const defaultFee = options?.defaultProcessingFee ?? DEFAULT_LOST_BOOK_PROCESSING_FEE;
  const mode = options?.mode || 'all';
  const analysis = analyzeMemberLostBookRounds(accounts || [], defaultFee);
  const asc = [...(accounts || [])].sort((a, b) => Number(a.transid || 0) - Number(b.transid || 0));

  const targetRound = options?.roundDate
    ? analysis.unpaidRounds.find((r) => r.roundDate === options.roundDate) || analysis.unpaidRounds[0]
    : analysis.unpaidRounds[0];

  if (mode === 'overdue_only') {
    const unpaidOvRows: Array<{ title: string; barcode: string; days: number; remaining: number }> = [];
    for (const tx of asc) {
      const amt = Number(tx.amount || 0);
      const cd = String(tx.transaction_type_cd || '').trim().toLowerCase();
      if (amt <= 0 || cd.startsWith('-')) continue;
      if (!isOverdueChargeAccountRow(tx)) continue;
      const st = analysis.chargeRemainingMap.get(Number(tx.transid));
      const rem = st ? st.remaining : roundMoney(amt);
      if (rem <= 0.009) continue;
      const rawDesc = String(tx.description || '').trim();
      const barcode = extractBarcodeFromAccountDesc(rawDesc);
      const days = extractOverdueDaysFromAccountDesc(rawDesc);
      let cleanTitle = extractLostBookTitleFromDesc(rawDesc)
        .replace(/^ค่าปรับล่าสุด\s*/i, '')
        .replace(/^ค่าปรับเกินกำหนด\s*\d*\s*วัน\s*(?::|-)?\s*/i, '')
        .replace(/^เกินกำหนด\s*\d*\s*วัน\s*(?::|-)?\s*/i, '')
        .replace(/\s*เกินกำหนด\s*\d*\s*วัน.*$/i, '')
        .trim();
      if (/^ค่าปรับ/i.test(cleanTitle)) cleanTitle = '';
      unpaidOvRows.push({
        title: cleanTitle && cleanTitle !== 'หนังสือห้องสมุด' ? cleanTitle : '',
        barcode,
        days,
        remaining: rem,
      });
    }
    const ovTotal = roundMoney(unpaidOvRows.reduce((s, x) => s + x.remaining, 0));
    if (unpaidOvRows.length === 0 || ovTotal <= 0.009) {
      return { amount: 0, description: '' };
    }
    const desc = unpaidOvRows
      .map((o) => {
        const dayTxt = o.days > 0 ? ` ${o.days} วัน` : '';
        if (o.title) return `ชำระค่าปรับเกินกำหนด${dayTxt} : ${o.title}`;
        if (o.barcode) return `ชำระค่าปรับเกินกำหนด${dayTxt} (บาร์โค้ด ${o.barcode})`;
        return `ชำระค่าปรับเกินกำหนด${dayTxt} ${formatBahtCompact(o.remaining)} บาท`;
      })
      .join(', ');
    return { amount: ovTotal, description: desc };
  }

  if (mode === 'processing_only') {
    const procAmt = targetRound && targetRound.processingFeeRemaining > 0.009
      ? targetRound.processingFeeRemaining
      : roundMoney(
          asc
            .filter((tx) => Number(tx.amount || 0) > 0 && isProcessingFeeAccountRow(tx))
            .reduce((s, tx) => s + (analysis.chargeRemainingMap.get(Number(tx.transid))?.remaining ?? 0), 0)
        ) || roundMoney(defaultFee);
    return {
      amount: procAmt,
      description: `ชำระค่าดำเนินการแจ้งหนังสือหาย ${formatBahtCompact(procAmt)} บาท`,
    };
  }

  if (mode === 'lost_only' && targetRound) {
    const unpaidBooks = targetRound.books.filter((b) => b.remaining > 0.009);
    const hasProcRem = targetRound.processingFeeRemaining > 0.009;
    const lostAmt = roundMoney(
      targetRound.lostPlusProcRemaining > 0.009 ? targetRound.lostPlusProcRemaining : targetRound.grandRemaining
    );
    if (unpaidBooks.length > 0 || hasProcRem) {
      const parts: string[] = [];
      if (unpaidBooks.length > 0) {
        parts.push(
          `ชำระค่าปรับหนังสือหาย: ${unpaidBooks
            .map((b) => `${b.title} ${formatBahtCompact(b.remaining)} บาท`)
            .join(', ')}`
        );
      }
      if (hasProcRem) {
        parts.push(
          unpaidBooks.length > 0
            ? `ค่าดำเนินการ ${formatBahtCompact(targetRound.processingFeeRemaining)} บาท`
            : `ชำระค่าดำเนินการแจ้งหนังสือหาย ${formatBahtCompact(targetRound.processingFeeRemaining)} บาท`
        );
      }
      return { amount: lostAmt, description: parts.join(' + ') };
    }
    // If lost book & processing fee are already paid and only overdue remains in this round, describe the overdue fine!
    const unpaidOv = targetRound.overdueItems.filter((o) => o.remaining > 0.009);
    if (unpaidOv.length > 0) {
      const desc = unpaidOv
        .map((o) => {
          const dayTxt = o.days > 0 ? ` ${o.days} วัน` : '';
          const titleTxt = o.title && o.title !== 'หนังสือห้องสมุด' ? ` : ${o.title}` : o.barcode ? ` (${o.barcode})` : '';
          return `ชำระค่าปรับเกินกำหนด${dayTxt}${titleTxt}`;
        })
        .join(', ');
      return { amount: targetRound.overdueRemaining, description: desc };
    }
  }

  // Gather ALL unpaid positive charge rows in member_account
  const unpaidLost: Array<{ title: string; remaining: number }> = [];
  let unpaidProcTotal = 0;
  const unpaidOverdue: Array<{ title: string; barcode: string; days: number; remaining: number; rawDesc: string }> = [];
  const unpaidOther: Array<{ desc: string; remaining: number }> = [];

  for (const tx of asc) {
    const amt = Number(tx.amount || 0);
    const cd = String(tx.transaction_type_cd || '').trim().toLowerCase();
    if (amt <= 0 || cd.startsWith('-')) continue;
    const st = analysis.chargeRemainingMap.get(Number(tx.transid));
    const rem = st ? st.remaining : roundMoney(amt);
    if (rem <= 0.009) continue;

    if (isProcessingFeeAccountRow(tx)) {
      unpaidProcTotal = roundMoney(unpaidProcTotal + rem);
    } else if (isLostBookChargeAccountRow(tx)) {
      unpaidLost.push({
        title: extractLostBookTitleFromDesc(tx.description),
        remaining: rem,
      });
    } else if (isOverdueChargeAccountRow(tx)) {
      const rawDesc = String(tx.description || '').trim();
      const barcode = extractBarcodeFromAccountDesc(rawDesc);
      const days = extractOverdueDaysFromAccountDesc(rawDesc);
      // Extract clean title for overdue rows (strip "ค่าปรับล่าสุด (barcode=...)", "ค่าปรับเกินกำหนด X วัน (แจ้งหนังสือหาย):", etc.)
      let cleanTitle = extractLostBookTitleFromDesc(rawDesc)
        .replace(/^ค่าปรับล่าสุด\s*/i, '')
        .replace(/^ค่าปรับเกินกำหนด\s*\d*\s*วัน\s*(?::|-)?\s*/i, '')
        .replace(/^เกินกำหนด\s*\d*\s*วัน\s*(?::|-)?\s*/i, '')
        .replace(/\s*เกินกำหนด\s*\d*\s*วัน.*$/i, '')
        .trim();
      if (/^ค่าปรับ/i.test(cleanTitle)) cleanTitle = '';
      unpaidOverdue.push({
        title: cleanTitle && cleanTitle !== 'หนังสือห้องสมุด' ? cleanTitle : '',
        barcode,
        days,
        remaining: rem,
        rawDesc,
      });
    } else {
      unpaidOther.push({
        desc: String(tx.description || '').trim(),
        remaining: rem,
      });
    }
  }

  const totalUnpaid = roundMoney(
    unpaidLost.reduce((s, x) => s + x.remaining, 0) +
      unpaidProcTotal +
      unpaidOverdue.reduce((s, x) => s + x.remaining, 0) +
      unpaidOther.reduce((s, x) => s + x.remaining, 0)
  );

  // Case 1: Only overdue fine(s) remain unpaid -> crisp, clear overdue description
  if (unpaidLost.length === 0 && unpaidProcTotal <= 0.009 && unpaidOverdue.length > 0 && unpaidOther.length === 0) {
    const desc = unpaidOverdue
      .map((o) => {
        const dayTxt = o.days > 0 ? ` ${o.days} วัน` : '';
        if (o.title) return `ชำระค่าปรับเกินกำหนด${dayTxt} : ${o.title}`;
        if (o.barcode) return `ชำระค่าปรับเกินกำหนด${dayTxt} (บาร์โค้ด ${o.barcode})`;
        return `ชำระค่าปรับเกินกำหนด${dayTxt} ${formatBahtCompact(o.remaining)} บาท`;
      })
      .join(', ');
    return { amount: totalUnpaid, description: desc };
  }

  // Case 2: Lost book / processing fee (+ optional overdue)
  const sections: string[] = [];
  if (unpaidLost.length > 0) {
    sections.push(
      `ชำระค่าปรับหนังสือหาย: ${unpaidLost
        .map((b) => `${b.title} ${formatBahtCompact(b.remaining)} บาท`)
        .join(', ')}`
    );
  }
  if (unpaidProcTotal > 0.009) {
    sections.push(
      unpaidLost.length > 0
        ? `ค่าดำเนินการ ${formatBahtCompact(unpaidProcTotal)} บาท`
        : `ชำระค่าดำเนินการแจ้งหนังสือหาย ${formatBahtCompact(unpaidProcTotal)} บาท`
    );
  }
  if (unpaidOverdue.length > 0) {
    const ovTotal = roundMoney(unpaidOverdue.reduce((s, x) => s + x.remaining, 0));
    const ovDays = unpaidOverdue.reduce((s, x) => s + x.days, 0);
    const ovLabel =
      unpaidOverdue.length === 1 && unpaidOverdue[0].title && sections.length === 0
        ? `ชำระค่าปรับเกินกำหนด${ovDays > 0 ? ` ${ovDays} วัน` : ''} : ${unpaidOverdue[0].title}`
        : `ค่าปรับเกินกำหนด${ovDays > 0 ? ` ${ovDays} วัน` : ''} ${formatBahtCompact(ovTotal)} บาท`;
    sections.push(ovLabel);
  }
  if (unpaidOther.length > 0) {
    for (const o of unpaidOther) {
      if (o.desc) {
        sections.push(
          sections.length === 0
            ? (o.desc.startsWith('ชำระ') ? o.desc : `ชำระ${o.desc}`)
            : o.desc
        );
      }
    }
  }

  if (sections.length > 0) {
    return { amount: totalUnpaid, description: sections.join(' + ') };
  }

  const fallbackAmt = roundMoney(options?.targetAmount || totalUnpaid);
  return {
    amount: fallbackAmt,
    description: fallbackAmt > 0 ? `ชำระค่าปรับ ${formatBahtCompact(fallbackAmt)} บาท` : '',
  };
}

/**
 * Build standardized itemized line items for Billing Notices, POS Receipts, and OPAC Fine Documents:
 * 1. ค่าปรับ/ค่าชดใช้หนังสือหาย: [ชื่อหนังสือ 1] 1 เล่ม [ราคา] บาท
 * 2. ค่าปรับ/ค่าชดใช้หนังสือหาย: [ชื่อหนังสือ 2] 1 เล่ม [ราคา] บาท
 * 3. ค่าดำเนินการแจ้งหนังสือหาย 50 บาท
 * 4. ค่าปรับเกินกำหนด [จำนวน] วัน [ยอด] บาท (ถ้ามี)
 */
export function buildConsolidatedLostNoticeItems(params: {
  books?: BillingNoticeBookItem[];
  bookTitle?: string;
  bookReplacementAmount?: number;
  processingFee?: number;
  processingFeeWaived?: boolean;
  processingFeeWaivedReason?: string;
  overdueDays?: number;
  overdueFineAmount?: number;
  incidentSubtype?: 'lost' | 'damaged';
  fallbackDescription?: string;
  fallbackAmount?: number;
  preserveOriginalAmounts?: boolean;
}): Array<ReceiptLineItem & { barcode?: string; bookTitle?: string; dueDate?: string; overdueDays?: number; waived?: boolean }> {
  const incidentWord = params.incidentSubtype === 'damaged' ? 'ชำรุด' : 'หาย';
  const keepOriginal = Boolean(params.preserveOriginalAmounts);
  const items: Array<
    ReceiptLineItem & { barcode?: string; bookTitle?: string; dueDate?: string; overdueDays?: number; waived?: boolean }
  > = [];

  const validBooks = Array.isArray(params.books) ? params.books.filter((b) => b && (b.title || b.barcode)) : [];
  if (validBooks.length > 0) {
    for (const bk of validBooks) {
      const title = String(bk.title || params.bookTitle || 'หนังสือห้องสมุด').trim();
      const origPrice = roundMoney(Number(bk.originalPrice ?? bk.price ?? 0));
      const barcodeSuffix = bk.barcode && bk.barcode !== '-' ? ` [บาร์โค้ด ${bk.barcode}]` : '';
      if (bk.waived && !keepOriginal) {
        const reasonTag = bk.waivedReason ? ` - ${bk.waivedReason}` : '';
        const origPricePart = origPrice > 0 ? ` ${formatBahtCompact(origPrice)} บาท` : '';
        items.push({
          description: `ค่าปรับ/ค่าชดใช้หนังสือ${incidentWord}: ${title}${barcodeSuffix} 1 เล่ม${origPricePart} (ลดหย่อน${reasonTag})`,
          amount: 0,
          quantity: 1,
          unitPrice: 0,
          unitLabel: 'เล่ม',
          categoryTag: 'lost_fine',
          barcode: String(bk.barcode || '').trim() || undefined,
          bookTitle: title,
          dueDate: bk.dueDate ? String(bk.dueDate).slice(0, 10) : undefined,
          waived: true,
        });
        continue;
      }
      const price = keepOriginal ? origPrice : roundMoney(Number(bk.price || 0));
      if (price <= 0) continue;
      items.push({
        description: `ค่าปรับ/ค่าชดใช้หนังสือ${incidentWord}: ${title} 1 เล่ม ${formatBahtCompact(price)} บาท`,
        amount: price,
        quantity: 1,
        unitPrice: price,
        unitLabel: 'เล่ม',
        categoryTag: 'lost_fine',
        barcode: String(bk.barcode || '').trim() || undefined,
        bookTitle: title,
        dueDate: bk.dueDate ? String(bk.dueDate).slice(0, 10) : undefined,
      });
    }
  } else if (Number(params.bookReplacementAmount || 0) > 0) {
    const price = roundMoney(Number(params.bookReplacementAmount || 0));
    const title = String(params.bookTitle || params.fallbackDescription || 'หนังสือห้องสมุด').trim();
    items.push({
      description: `ค่าปรับ/ค่าชดใช้หนังสือ${incidentWord}: ${title} 1 เล่ม ${formatBahtCompact(price)} บาท`,
      amount: price,
      quantity: 1,
      unitPrice: price,
      unitLabel: 'เล่ม',
      categoryTag: 'lost_fine',
      bookTitle: title,
    });
  }

  const procFee = roundMoney(Number(params.processingFee || 0));
  if (params.processingFeeWaived && !keepOriginal) {
    const reasonTag = params.processingFeeWaivedReason ? ` - ${params.processingFeeWaivedReason}` : '';
    const procFeePart = procFee > 0 ? ` ${formatBahtCompact(procFee)} บาท` : '';
    items.push({
      description: `ค่าดำเนินการแจ้งหนังสือ${incidentWord}${procFeePart} (ลดหย่อน${reasonTag})`,
      amount: 0,
      quantity: 1,
      unitPrice: 0,
      unitLabel: 'ฉบับ',
      categoryTag: 'processing_fee',
      waived: true,
    });
  } else if (procFee > 0) {
    items.push({
      description: `ค่าดำเนินการแจ้งหนังสือ${incidentWord} ${formatBahtCompact(procFee)} บาท`,
      amount: procFee,
      quantity: 1,
      unitPrice: procFee,
      unitLabel: 'ฉบับ',
      categoryTag: 'processing_fee',
    });
  }

  const overdueAmt = roundMoney(Number(params.overdueFineAmount || 0));
  const overdueDays = Math.max(0, Math.floor(Number(params.overdueDays || 0)));
  if (overdueAmt > 0) {
    items.push({
      description: `ค่าปรับเกินกำหนด${overdueDays > 0 ? ` ${overdueDays} วัน` : ''} ${formatBahtCompact(overdueAmt)} บาท`,
      amount: overdueAmt,
      quantity: 1,
      unitPrice: overdueAmt,
      unitLabel: 'รายการ',
      categoryTag: 'overdue_fine',
      overdueDays,
    });
  }

  if (items.length === 0) {
    const amt = roundMoney(Number(params.fallbackAmount || 0));
    items.push({
      description: String(params.fallbackDescription || params.bookTitle || `ค่าปรับหนังสือ${incidentWord}`).trim(),
      amount: amt,
      quantity: 1,
      unitPrice: amt,
      unitLabel: 'รายการ',
      categoryTag: 'lost_fine',
    });
  }

  return items;
}

export function buildNoticeSummaryDescription(params: {
  books?: BillingNoticeBookItem[];
  bookTitle?: string;
  processingFee?: number;
  processingFeeWaived?: boolean;
  processingFeeWaivedReason?: string;
  overdueDays?: number;
  overdueFineAmount?: number;
  incidentSubtype?: 'lost' | 'damaged';
}): string {
  const incidentWord = params.incidentSubtype === 'damaged' ? 'ชำรุด' : 'หาย';
  const books = Array.isArray(params.books) ? params.books.filter((b) => b && b.title) : [];
  const bookPart =
    books.length > 0
      ? books
          .map((b) =>
            b.waived
              ? `${b.title} (0.00 บาท - ลดหย่อน${b.waivedReason ? `: ${b.waivedReason}` : ''})`
              : `${b.title} (${formatBahtCompact(b.price)} บาท)`
          )
          .join(', ')
      : params.bookTitle || '1 เล่ม';
  const parts: string[] = [`แจ้งหนังสือ${incidentWord}: ${bookPart}`];
  const procFee = roundMoney(Number(params.processingFee || 0));
  if (params.processingFeeWaived) {
    parts.push(`ค่าดำเนินการ 0.00 บาท (ลดหย่อน)`);
  } else if (procFee > 0) {
    parts.push(`ค่าดำเนินการ ${formatBahtCompact(procFee)} บาท`);
  }
  const ovAmt = roundMoney(Number(params.overdueFineAmount || 0));
  const ovDays = Math.max(0, Math.floor(Number(params.overdueDays || 0)));
  if (ovAmt > 0) {
    parts.push(`ค่าปรับเกินกำหนด${ovDays > 0 ? ` ${ovDays} วัน` : ''} ${formatBahtCompact(ovAmt)} บาท`);
  }
  return parts.join(' + ');
}

export interface SplitCashflowInput {
  baseId: string;
  date: string;
  receiptNo: string;
  linkedReceiptId?: string;
  linkedMemberAccountKey?: string;
  payerName: string;
  payerCode?: string;
  memberMbrid?: number;
  memberBarcode?: string;
  memberName?: string;
  memberDepartment?: string;
  paymentMethod: 'cash' | 'transfer' | 'qr';
  paymentMethodLabel: string;
  recordedBy: string;
  items: Array<ReceiptLineItem & { bookTitle?: string; barcode?: string; overdueDays?: number }>;
  totalAmount: number;
  lostFineCategory?: string;
  processingFeeCategory?: string;
  overdueFineCategory?: string;
  fallbackCategory?: string;
  notes?: string;
}

/**
 * Requirement 5: Split income into separate CashFlow sub-entries:
 * - Each lost/damaged book separately
 * - 50 THB processing fee (1 entry per receipt)
 * - Overdue fine separately (only if > 0)
 * Sum of sub-entries strictly equals `totalAmount`.
 */
export function buildSplitCashflowEntries(input: SplitCashflowInput): CashFlowEntry[] {
  const lostCat = input.lostFineCategory || LOST_DAMAGED_FINE_LABEL;
  const procCat = input.processingFeeCategory || 'ค่าดำเนินการห้องสมุด';
  const overdueCat = input.overdueFineCategory || OVERDUE_FINE_LABEL;
  const fallbackCat = input.fallbackCategory || OVERDUE_FINE_LABEL;

  const validItems = (input.items || []).filter((it) => Number(it?.amount || 0) > 0.009);
  const hasLostItems = validItems.some(
    (it) =>
      it.categoryTag === 'lost_fine' ||
      (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(String(it.description || '')) &&
        !/ค่าดำเนินการ/.test(String(it.description || '')) &&
        !/^ค่าปรับเกินกำหนด/.test(String(it.description || '').trim()))
  );
  const hasProcItems = validItems.some(
    (it) => it.categoryTag === 'processing_fee' || /ค่าดำเนินการ/.test(String(it.description || ''))
  );
  const hasOverdueItems = validItems.some(
    (it) =>
      it.categoryTag === 'overdue_fine' ||
      /^ค่าปรับเกินกำหนด/.test(String(it.description || '').trim())
  );

  const memberMeta = {
    ...(input.memberMbrid ? { memberMbrid: input.memberMbrid } : {}),
    ...(input.memberBarcode || input.payerCode
      ? { memberBarcode: input.memberBarcode || input.payerCode }
      : {}),
    ...(input.memberName || input.payerName
      ? { memberName: input.memberName || input.payerName }
      : {}),
    ...(input.memberDepartment ? { memberDepartment: input.memberDepartment } : {}),
  };

  const displayName = String(input.memberName || input.payerName || '').trim() || '-';
  const displayCode = String(input.memberBarcode || input.payerCode || '').trim();
  const memberDisplay =
    displayCode && displayCode !== '-' ? `${displayName} (${displayCode})` : displayName;
  const methodLabelTrim = String(input.paymentMethodLabel || '').trim();
  const methodSuffix = methodLabelTrim ? ` (${methodLabelTrim})` : '';

  const shouldSplit = validItems.length > 1 || hasLostItems || hasProcItems;
  const targetTotal = roundMoney(Number(input.totalAmount || 0));

  if (!shouldSplit || validItems.length === 0) {
    const singleDesc = validItems[0]?.description || 'รับชำระค่าปรับห้องสมุด';
    const singleCat = hasProcItems
      ? procCat
      : hasLostItems
        ? lostCat
        : hasOverdueItems
          ? overdueCat
          : fallbackCat;
    return [
      {
        id: `cf_${input.baseId}`,
        type: 'income',
        date: input.date,
        documentDate: input.date,
        documentNo: input.receiptNo,
        category: singleCat,
        title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} - ${singleDesc}`,
        referenceNo: input.receiptNo,
        paymentMethod: input.paymentMethod,
        paymentMethodLabel: input.paymentMethodLabel,
        amount: targetTotal,
        ...(input.linkedReceiptId ? { linkedReceiptId: input.linkedReceiptId } : {}),
        ...(input.linkedMemberAccountKey ? { linkedMemberAccountKey: input.linkedMemberAccountKey } : {}),
        ...memberMeta,
        recordedBy: input.recordedBy,
        notes: input.notes || `ดึงอัตโนมัติจากบัญชีค่าปรับสมาชิก${methodSuffix}`,
      },
    ];
  }

  const entries: CashFlowEntry[] = [];
  let bookIdx = 0;
  let procSum = 0;
  let overdueSum = 0;
  let overdueDaysMax = 0;
  const otherItems: typeof validItems = [];

  for (const it of validItems) {
    const desc = String(it.description || '').trim();
    const amt = roundMoney(Number(it.amount || 0));
    if (amt <= 0) continue;

    if (it.categoryTag === 'processing_fee' || /ค่าดำเนินการ/.test(desc)) {
      procSum = roundMoney(procSum + amt);
    } else if (
      it.categoryTag === 'overdue_fine' ||
      /^ค่าปรับเกินกำหนด/.test(desc)
    ) {
      overdueSum = roundMoney(overdueSum + amt);
      overdueDaysMax += Number(it.overdueDays || extractOverdueDaysFromAccountDesc(desc) || 0);
    } else if (
      it.categoryTag === 'lost_fine' ||
      /หาย|ชำรุด|ชดใช้|สูญหาย/.test(desc)
    ) {
      bookIdx += 1;
      const cleanTitle = cleanBookTitleForCashflow(it.bookTitle || extractLostBookTitleFromDesc(desc) || desc);
      const isDamagedOnly = /ชำรุด|ซ่อม/.test(desc) && !/หาย|สูญหาย/.test(desc);
      const actionPrefix = isDamagedOnly ? 'ชำระค่าปรับหนังสือชำรุด' : 'ชำระค่าปรับหนังสือหาย';
      entries.push({
        id: `cf_${input.baseId}_book_${bookIdx}`,
        type: 'income',
        date: input.date,
        documentDate: input.date,
        documentNo: input.receiptNo,
        category: lostCat,
        title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} - ${actionPrefix}: ${cleanTitle} ${formatBahtCompact(amt)} บาท${methodSuffix}`,
        referenceNo: input.receiptNo,
        paymentMethod: input.paymentMethod,
        paymentMethodLabel: input.paymentMethodLabel,
        amount: amt,
        ...(input.linkedReceiptId ? { linkedReceiptId: input.linkedReceiptId } : {}),
        ...(input.linkedMemberAccountKey ? { linkedMemberAccountKey: input.linkedMemberAccountKey } : {}),
        ...memberMeta,
        recordedBy: input.recordedBy,
        notes: input.notes || `แยกรายการค่าปรับหนังสือหาย/ชำรุด${methodSuffix}`,
      });
    } else {
      otherItems.push(it);
    }
  }

  if (procSum > 0) {
    entries.push({
      id: `cf_${input.baseId}_proc`,
      type: 'income',
      date: input.date,
      documentDate: input.date,
      documentNo: input.receiptNo,
      category: procCat,
      title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} - ค่าดำเนินการ ${formatBahtCompact(procSum)} บาท${methodSuffix}`,
      referenceNo: input.receiptNo,
      paymentMethod: input.paymentMethod,
      paymentMethodLabel: input.paymentMethodLabel,
      amount: procSum,
      ...(input.linkedReceiptId ? { linkedReceiptId: input.linkedReceiptId } : {}),
      ...(input.linkedMemberAccountKey ? { linkedMemberAccountKey: input.linkedMemberAccountKey } : {}),
      ...memberMeta,
      recordedBy: input.recordedBy,
      notes: input.notes || `แยกรายการค่าดำเนินการห้องสมุด${methodSuffix}`,
    });
  }

  if (overdueSum > 0) {
    entries.push({
      id: `cf_${input.baseId}_overdue`,
      type: 'income',
      date: input.date,
      documentDate: input.date,
      documentNo: input.receiptNo,
      category: overdueCat,
      title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} - ค่าปรับเกินกำหนด${overdueDaysMax > 0 ? ` ${overdueDaysMax} วัน` : ''} ${formatBahtCompact(overdueSum)} บาท${methodSuffix}`,
      referenceNo: input.receiptNo,
      paymentMethod: input.paymentMethod,
      paymentMethodLabel: input.paymentMethodLabel,
      amount: overdueSum,
      ...(input.linkedReceiptId ? { linkedReceiptId: input.linkedReceiptId } : {}),
      ...(input.linkedMemberAccountKey ? { linkedMemberAccountKey: input.linkedMemberAccountKey } : {}),
      ...memberMeta,
      recordedBy: input.recordedBy,
      notes: input.notes || `แยกรายการค่าปรับเกินกำหนด${methodSuffix}`,
    });
  }

  otherItems.forEach((it, idx) => {
    entries.push({
      id: `cf_${input.baseId}_item_${idx + 1}`,
      type: 'income',
      date: input.date,
      documentDate: input.date,
      documentNo: input.receiptNo,
      category: fallbackCat,
      title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} - ${it.description}${methodSuffix}`,
      referenceNo: input.receiptNo,
      paymentMethod: input.paymentMethod,
      paymentMethodLabel: input.paymentMethodLabel,
      amount: roundMoney(Number(it.amount || 0)),
      ...(input.linkedReceiptId ? { linkedReceiptId: input.linkedReceiptId } : {}),
      ...(input.linkedMemberAccountKey ? { linkedMemberAccountKey: input.linkedMemberAccountKey } : {}),
      ...memberMeta,
      recordedBy: input.recordedBy,
      notes: input.notes || `บันทึกรายรับจากใบเสร็จ ${input.receiptNo}`,
    });
  });

  // Reconcile sum to strictly equal targetTotal (handles waivers/discounts cleanly)
  const currentSum = roundMoney(entries.reduce((s, e) => s + Number(e.amount || 0), 0));
  const diff = roundMoney(targetTotal - currentSum);
  if (Math.abs(diff) >= 0.01 && entries.length > 0) {
    if (diff > 0) {
      // Extra amount beyond itemized lines -> adjust first entry or append adjustment
      entries[0] = { ...entries[0], amount: roundMoney(entries[0].amount + diff) };
    } else {
      // Discount/waiver reduced net total -> deduct proportionally from end without going negative
      let toReduce = Math.abs(diff);
      for (let i = entries.length - 1; i >= 0 && toReduce > 0.009; i--) {
        const take = Math.min(entries[i].amount, toReduce);
        entries[i] = { ...entries[i], amount: roundMoney(entries[i].amount - take) };
        toReduce = roundMoney(toReduce - take);
      }
    }
  }

  return entries.filter((e) => Number(e.amount || 0) > 0.009);
}

/**
 * Helper to check if a BillingNoticeInvoice represents a combined overdue + lost/damaged notice.
 */
export function getNoticeDisplayTypeLabel(notice: BillingNoticeInvoice): string {
  if (notice.reasonType === 'damaged_lost') {
    const hasOverdue =
      Number(notice.overdueFineAmount || 0) > 0 ||
      /ค่าปรับเกินกำหนด/.test(String(notice.accountCategory || ''));
    return hasOverdue ? COMBINED_OVERDUE_AND_LOST_LABEL : LOST_DAMAGED_FINE_LABEL;
  }
  if (notice.reasonType === 'overdue_fine') return 'ใบแจ้งค่าปรับค้างส่งเกินกำหนด';
  if (notice.reasonType === 'membership_fee') return 'ค่าธรรมเนียมสมัคร/ต่ออายุสมาชิก';
  if (notice.reasonType === 'printing_service') return 'ค่าบริการถ่ายเอกสาร/พิมพ์งาน';
  return notice.accountCategory || 'ใบแจ้งหนี้ค่าบริการห้องสมุด';
}

export function buildReceiptItemsFromNotice(
  notice: BillingNoticeInvoice
): ReceiptLineItem[] {
  if (notice.reasonType === 'damaged_lost') {
    return buildConsolidatedLostNoticeItems({
      books: notice.books,
      bookTitle: notice.bookTitle,
      bookReplacementAmount: notice.bookReplacementAmount,
      processingFee: notice.processingFee,
      processingFeeWaived: notice.processingFeeWaived,
      processingFeeWaivedReason: notice.processingFeeWaivedReason || notice.waiverReason,
      overdueDays: notice.overdueDays,
      overdueFineAmount: notice.overdueFineAmount,
      incidentSubtype: notice.incidentSubtype,
      fallbackDescription: notice.description,
      fallbackAmount: notice.netAmount,
    }).map(({ description, amount, quantity, unitPrice, unitLabel, categoryTag }) => ({
      description,
      amount,
      quantity,
      unitPrice,
      unitLabel,
      categoryTag,
    }));
  }

  if (notice.reasonType === 'overdue_fine' && Array.isArray(notice.books) && notice.books.length > 0) {
    return notice.books.map((bk) => {
      const amt = roundMoney(
        Number(bk.overdueFine || (notice.books!.length === 1 ? notice.netAmount : 0))
      );
      const days = Number(bk.overdueDays || notice.overdueDays || 0);
      return {
        description: `ค่าปรับเกินกำหนด${days > 0 ? ` ${days} วัน` : ''}: ${bk.title || notice.bookTitle || notice.description} ${formatBahtCompact(amt)} บาท`,
        amount: amt,
        quantity: 1,
        unitPrice: amt,
        unitLabel: 'รายการ',
        categoryTag: 'overdue_fine' as const,
      };
    });
  }

  return [
    {
      description: `${notice.description}${notice.bookTitle && !notice.description.includes(notice.bookTitle) ? ` (${notice.bookTitle})` : ''}`,
      amount: roundMoney(Number(notice.netAmount || notice.originalAmount || 0)),
      quantity: 1,
      unitPrice: roundMoney(Number(notice.netAmount || notice.originalAmount || 0)),
      unitLabel: 'รายการ',
      categoryTag: notice.reasonType === 'overdue_fine' ? 'overdue_fine' : 'general',
    },
  ];
}

export function enrichReceiptItemsWithLinkedNotice(
  receiptItems: ReceiptLineItem[] | undefined | null,
  receiptTotal: number,
  linkedNotice?: BillingNoticeInvoice | null
): ReceiptLineItem[] {
  const baseItems = Array.isArray(receiptItems) ? receiptItems : [];
  if (!linkedNotice || linkedNotice.reasonType !== 'damaged_lost') {
    return baseItems;
  }
  const hasWaivedItems =
    Boolean(linkedNotice.processingFeeWaived) ||
    (Array.isArray(linkedNotice.books) && linkedNotice.books.some((b) => Boolean(b.waived))) ||
    linkedNotice.compensationOption === 'replace_book' ||
    linkedNotice.compensationOption === 'found_book';
  if (!hasWaivedItems) {
    return baseItems;
  }

  const hasBookLine = baseItems.some(
    (it) =>
      it.categoryTag === 'lost_fine' ||
      (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(String(it.description || '')) &&
        !/ค่าดำเนินการ/.test(String(it.description || '')) &&
        !/^ค่าปรับเกินกำหนด/.test(String(it.description || '').trim()))
  );
  const hasProcLine = baseItems.some(
    (it) =>
      it.categoryTag === 'processing_fee' ||
      /ค่าดำเนินการ/.test(String(it.description || ''))
  );
  // Also refresh legacy waived descriptions that wrote "0.00 บาท (ลดหย่อน" without full book/proc price info
  const hasLegacyWaivedZeroText = baseItems.some(
    (it) => Number(it.amount || 0) === 0 && /0\.00\s*บาท\s*\(ลดหย่อน/.test(String(it.description || ''))
  );

  if (hasBookLine && hasProcLine && !hasLegacyWaivedZeroText) {
    return baseItems;
  }

  const normalizedNotice: BillingNoticeInvoice = {
    ...linkedNotice,
    books: Array.isArray(linkedNotice.books)
      ? linkedNotice.books.map((b) => ({
          ...b,
          waived:
            b.waived ||
            linkedNotice.compensationOption === 'replace_book' ||
            linkedNotice.compensationOption === 'found_book',
          waivedReason: b.waivedReason || linkedNotice.waiverReason,
        }))
      : linkedNotice.books,
    processingFeeWaived:
      linkedNotice.processingFeeWaived ||
      linkedNotice.compensationOption === 'replace_book' ||
      linkedNotice.compensationOption === 'found_book',
    processingFeeWaivedReason: linkedNotice.processingFeeWaivedReason || linkedNotice.waiverReason,
  };

  const rebuilt = buildReceiptItemsFromNotice(normalizedNotice);
  if (rebuilt.length === 0) return baseItems;

  const targetTotal = roundMoney(Number(receiptTotal || 0));
  const rebuiltSum = roundMoney(rebuilt.reduce((s, it) => s + Number(it.amount || 0), 0));
  if (Math.abs(rebuiltSum - targetTotal) >= 0.01 && targetTotal > 0) {
    const overdueIdx = rebuilt.findIndex(
      (it) => it.categoryTag === 'overdue_fine' || /^ค่าปรับเกินกำหนด/.test(String(it.description || '').trim())
    );
    if (overdueIdx >= 0) {
      const otherSum = roundMoney(
        rebuilt.reduce((s, it, i) => (i === overdueIdx ? s : s + Number(it.amount || 0)), 0)
      );
      const adjustedOverdue = roundMoney(Math.max(0, targetTotal - otherSum));
      const days = Number(linkedNotice.overdueDays || 0);
      rebuilt[overdueIdx] = {
        ...rebuilt[overdueIdx],
        description: `ค่าปรับเกินกำหนด${days > 0 ? ` ${days} วัน` : ''} ${formatBahtCompact(adjustedOverdue)} บาท`,
        amount: adjustedOverdue,
        unitPrice: adjustedOverdue,
      };
    } else if (rebuiltSum === 0) {
      const days = Number(linkedNotice.overdueDays || 0);
      rebuilt.push({
        description: `ค่าปรับเกินกำหนด${days > 0 ? ` ${days} วัน` : ''} ${formatBahtCompact(targetTotal)} บาท`,
        amount: targetTotal,
        quantity: 1,
        unitPrice: targetTotal,
        unitLabel: 'รายการ',
        categoryTag: 'overdue_fine',
      });
    }
  }

  return rebuilt;
}

export function normalizeReceiptTotal(receipt: FinancialReceipt): number {
  if (Array.isArray(receipt.items) && receipt.items.length > 0) {
    const sum = roundMoney(receipt.items.reduce((s, it) => s + Number(it.amount || 0), 0));
    if (sum > 0) return sum;
  }
  return roundMoney(Number(receipt.totalAmount || 0));
}

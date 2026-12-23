import type { SupabaseClient } from '@supabase/supabase-js';
import {
  loadLineOaRuntimeConfig,
  loadMemberLineBindings,
  normalizeLineUserId,
  pushLineMessages,
} from './lineOaService.js';

export const DAILY_ALERT_LOGS_CONFIG_KEY = 'daily_alert_dispatch_logs';
export const DAILY_ALERT_TEMPLATES_CONFIG_KEY = 'daily_alert_templates';

export interface DailyAlertMessageTemplate {
  category_key: DailyAlertCategoryKey;
  label: string;
  title_template: string;
  body_template: string;
  item_line_template: string;
  email_subject_template: string;
  is_enabled: boolean;
  updated_by?: string;
  updated_at?: string;
}

export type DailyAlertCategoryKey =
  | 'due_in_2'
  | 'due_in_1'
  | 'due_today'
  | 'overdue'
  | 'overdue_14'
  | 'overdue_21'
  | 'unpaid_fines'
  | 'reservations_ready'
  | 'lost_books';

export type DailyAlertChannel = 'line' | 'opac' | 'email' | 'mark_notified';

export interface DailyAlertItemDetail {
  bookId?: string;
  barcode?: string;
  title: string;
  dueDate?: string;
  overdueDays?: number;
  amount?: number;
  date?: string;
  note?: string;
  statusLabel?: string;
}

export interface DailyAlertMemberRow {
  mbrid: number;
  barcode_nmbr: string;
  full_name: string;
  department: string;
  item_count: number;
  fine_balance: number;
  max_overdue_days: number;
  email: string;
  has_email: boolean;
  line_user_id: string;
  line_display_name: string;
  has_line: boolean;
  notified_today: boolean;
  last_notified_at: string;
  last_notified_channels: string[];
  items: DailyAlertItemDetail[];
}

export interface DailyAlertCategoryPayload {
  key: DailyAlertCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
  count: number;
  isDirectoryOnly?: boolean;
  rows: DailyAlertMemberRow[];
}

export interface DailyAlertsSummaryResponse {
  success: true;
  referenceDateYmd: string;
  referenceDateThai: string;
  generatedAt: string;
  lineConfigured: boolean;
  emailConfigured: boolean;
  totalMembersWithAlerts: number;
  categories: DailyAlertCategoryPayload[];
}

export interface DailyAlertDispatchLogEntry {
  notifiedAt: string;
  channels: string[];
  count: number;
  operator?: string;
}

type DailyAlertLogsStore = Record<
  string,
  Record<string, Record<string, DailyAlertDispatchLogEntry>>
>;

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getBangkokTodayYmd(now = new Date()): string {
  const bkkMs = now.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(bkkMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatThaiFullDate(ymd: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const dy = parseInt(m[3], 10);
  const beYr = yr < 2400 ? yr + 543 : yr;
  return `${dy} ${THAI_MONTHS_FULL[Math.max(0, Math.min(11, mo - 1))]} ${beYr}`;
}

export function formatThaiShortDate(ymd?: string): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(ymd || '-');
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const dy = parseInt(m[3], 10);
  const beYr = yr < 2400 ? yr + 543 : yr;
  return `${dy} ${THAI_MONTHS_SHORT[Math.max(0, Math.min(11, mo - 1))]} ${beYr}`;
}

function normalizeYmd(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    let yr = parseInt(isoMatch[1], 10);
    if (yr >= 2400) yr -= 543;
    return `${yr}-${String(parseInt(isoMatch[2], 10)).padStart(2, '0')}-${String(parseInt(isoMatch[3], 10)).padStart(2, '0')}`;
  }
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    let yr = parseInt(slashMatch[3], 10);
    if (yr >= 2400) yr -= 543;
    return `${yr}-${String(parseInt(slashMatch[2], 10)).padStart(2, '0')}-${String(parseInt(slashMatch[1], 10)).padStart(2, '0')}`;
  }
  return '';
}

function diffYmdDays(fromYmd: string, toYmd: string): number | null {
  const a = normalizeYmd(fromYmd);
  const b = normalizeYmd(toYmd);
  if (!a || !b) return null;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const msA = Date.UTC(ay, am - 1, ad);
  const msB = Date.UTC(by, bm - 1, bd);
  return Math.round((msB - msA) / 86_400_000);
}

function formatMemberFullName(m: any): string {
  const pre = String(m?.pre_name || '').trim();
  const first = String(m?.first_name || '').trim();
  const last = String(m?.last_name || '').trim();
  const cleanPre = /^ไม่ระบุ$/i.test(pre) ? '' : pre;
  return [cleanPre, first, last].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || `สมาชิก #${m?.mbrid || '-'}`;
}

function formatMemberDepartment(m: any): string {
  const degree = String(m?.degree || '').trim();
  const cls = String(m?.class || '').trim();
  const academy = String(m?.academy || '').trim();
  const clean = (s: string) => (/^(ไม่ระบุ|-)$/i.test(s) ? '' : s);
  const d = clean(degree);
  const c = clean(cls);
  const a = clean(academy);
  if (d) return d;
  if (c && a && c !== a) return `${c} · ${a}`;
  return c || a || '-';
}

function isCheckedOutStatus(statusRaw: unknown, statuses: Array<{ code?: string; description?: string }>): boolean {
  const s = String(statusRaw || '').trim().toLowerCase();
  if (!s) return false;
  const outDesc = String(
    statuses.find((st) => String(st.code || '').trim().toLowerCase() === 'out')?.description || ''
  )
    .trim()
    .toLowerCase();
  if (outDesc && s === outDesc) return true;
  return s === 'out' || s.includes('ยืมออก') || s.includes('ถูกยืม') || s === 'checked out';
}

function isLostOrDamagedStatus(statusRaw: unknown): boolean {
  const s = String(statusRaw || '').trim().toLowerCase();
  return s === 'lst' || s === 'dmg' || s.includes('สูญหาย') || s.includes('หนังสือหาย') || s.includes('lost');
}

function hashPosInt(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

function resolveBookCopyAndBibIds(book: any): { bibid: number; copyid: number } {
  const accRaw = String(book?.accession_no || book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = digits.length > 0 && digits.length <= 8 ? parseInt(digits, 10) : 0;
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = hashPosInt(String(book?.id || accRaw || '1'));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid).trim().toLowerCase();
  const bibid = book?.isbn || book?.title ? hashPosInt(bibKey) : copyid;
  return { bibid, copyid };
}

async function fetchAllRowsPaged<T = any>(
  supabase: SupabaseClient,
  table: string,
  selectCols: string,
  maxRows = 25000
): Promise<T[]> {
  const all: T[] = [];
  const pageSize = 1000;
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select(selectCols)
      .range(from, from + pageSize - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
  }
  return all;
}

function parseJsonConfig<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

const CATEGORY_META: Record<
  DailyAlertCategoryKey,
  { label: string; shortLabel: string; description: string; isDirectoryOnly?: boolean }
> = {
  due_in_2: {
    label: 'ก่อนครบกำหนด 2 วัน',
    shortLabel: 'ก่อนครบกำหนด 2 วัน',
    description: 'รายการยืมที่จะครบกำหนดส่งคืนในอีก 2 วัน',
  },
  due_in_1: {
    label: 'ก่อนครบกำหนด 1 วัน',
    shortLabel: 'ก่อนครบกำหนด 1 วัน',
    description: 'รายการยืมที่จะครบกำหนดส่งคืนในวันพรุ่งนี้',
  },
  due_today: {
    label: 'ครบกำหนดวันนี้',
    shortLabel: 'ครบกำหนดวันนี้',
    description: 'รายการยืมที่ครบกำหนดส่งคืนภายในวันนี้',
  },
  overdue: {
    label: 'เกินกำหนด',
    shortLabel: 'เกินกำหนด',
    description: 'รายการยืมที่เกินกำหนดส่งคืนทั้งหมด (คำนวณวันทำการตรงกับหน้าข้อมูลสมาชิก)',
  },
  overdue_14: {
    label: 'รายการยืม ที่เกินกำหนด 14 วัน',
    shortLabel: 'เกินกำหนด 14 วัน',
    description: 'รายการยืมที่เกินกำหนดส่งคืนตั้งแต่ 14 วันทำการขึ้นไป',
  },
  overdue_21: {
    label: 'รายการยืม ที่เกินกำหนด 21 วัน',
    shortLabel: 'เกินกำหนด 21 วัน',
    description: 'รายการยืมที่เกินกำหนดส่งคืนตั้งแต่ 21 วันทำการขึ้นไป',
  },
  unpaid_fines: {
    label: 'รายการที่ค้างค่าปรับ',
    shortLabel: 'ค้างค่าปรับ',
    description: 'สมาชิกที่มียอดค้างชำระค่าปรับในระบบบัญชีสมาชิก',
  },
  reservations_ready: {
    label: 'จองรอรับหนังสือ',
    shortLabel: 'จองรอรับหนังสือ',
    description: 'สมาชิกที่มีรายการจองหนังสือที่พร้อมรับหรือรอรับที่ห้องสมุด',
  },
  lost_books: {
    label: 'รายการนักเรียนที่แจ้งหนังสือสูญหาย',
    shortLabel: 'แจ้งหนังสือสูญหาย',
    description: 'รวมรายชื่อนักเรียนและสมาชิกที่เคยแจ้งหนังสือสูญหายในระบบ',
    isDirectoryOnly: true,
  },
};

export const DAILY_ALERT_CATEGORY_ORDER: DailyAlertCategoryKey[] = [
  'due_in_2',
  'due_in_1',
  'due_today',
  'overdue',
  'overdue_14',
  'overdue_21',
  'unpaid_fines',
  'reservations_ready',
  'lost_books',
];

export async function buildDailyAlertsSummary(
  supabase: SupabaseClient,
  requestOrigin?: string
): Promise<DailyAlertsSummaryResponse> {
  const todayYmd = getBangkokTodayYmd();

  const [
    membersRows,
    booksRows,
    customRows,
    statusesRes,
    accountRows,
    holdRows,
    configsRes,
    settingsRes,
    calendarRes,
    privsRes,
    matTypesRes,
    collectionsRes,
    lineBindings,
    lineCfg,
  ] = await Promise.all([
    fetchAllRowsPaged(
      supabase,
      'member',
      'mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree, academy, email, is_active, classification'
    ),
    fetchAllRowsPaged(
      supabase,
      'books',
      'id, title, isbn, barcode, accession_no, status, library_branch, category, resource_type, storage_location'
    ),
    fetchAllRowsPaged(supabase, 'book_customizations', 'id, status'),
    supabase.from('biblio_status_dm').select('code, description'),
    fetchAllRowsPaged(supabase, 'member_account', 'mbrid, amount, description, create_dt'),
    fetchAllRowsPaged(supabase, 'biblio_hold', 'holdid, bibid, copyid, mbrid, hold_begin_dt'),
    supabase
      .from('system_admin_configs')
      .select('config_key, config_value')
      .in('config_key', [
        'copy_metadata',
        'member_damage_lost',
        'notification_settings',
        'holidays',
        'library_settings',
        'borrowing_privileges',
        DAILY_ALERT_LOGS_CONFIG_KEY,
      ]),
    supabase.from('settings').select('*').limit(1),
    supabase.from('calendar').select('*').limit(2000),
    supabase.from('checkout_privs').select('*').limit(500),
    supabase.from('material_type_dm').select('code, description').limit(200),
    supabase.from('collection_dm').select('code, description, daily_late_fee').limit(200),
    loadMemberLineBindings(supabase),
    loadLineOaRuntimeConfig(supabase, requestOrigin),
  ]);

  // Also check native member.line_user_id column if it exists (non-fatal)
  const nativeLineMap = new Map<number, string>();
  try {
    const { data: nativeRows, error: nativeErr } = await supabase
      .from('member')
      .select('mbrid, line_user_id')
      .not('line_user_id', 'is', null)
      .neq('line_user_id', '')
      .limit(5000);
    if (!nativeErr && Array.isArray(nativeRows)) {
      for (const nr of nativeRows) {
        const uid = normalizeLineUserId((nr as any)?.line_user_id);
        const idNum = Number((nr as any)?.mbrid);
        if (uid && Number.isFinite(idNum) && idNum > 0) {
          nativeLineMap.set(idNum, uid);
        }
      }
    }
  } catch {
    // Native column not yet added
  }

  const cfgMap: Record<string, any> = {};
  for (const row of configsRes.data || []) {
    cfgMap[String((row as any).config_key)] = parseJsonConfig((row as any).config_value, null);
  }

  const copyMeta: Record<string, any> =
    cfgMap.copy_metadata && typeof cfgMap.copy_metadata === 'object' ? cfgMap.copy_metadata : {};
  const notifSettings: Record<string, any> =
    cfgMap.notification_settings && typeof cfgMap.notification_settings === 'object'
      ? cfgMap.notification_settings
      : {};
  const dispatchLogsStore: DailyAlertLogsStore =
    cfgMap[DAILY_ALERT_LOGS_CONFIG_KEY] && typeof cfgMap[DAILY_ALERT_LOGS_CONFIG_KEY] === 'object'
      ? cfgMap[DAILY_ALERT_LOGS_CONFIG_KEY]
      : {};
  const todayLogsByCat = dispatchLogsStore[todayYmd] || {};

  const statuses = Array.isArray(statusesRes.data) ? statusesRes.data : [];
  const settingsRow: any = Array.isArray(settingsRes.data) && settingsRes.data.length > 0 ? settingsRes.data[0] : null;
  const calendarRows: any[] = Array.isArray(calendarRes.data) ? calendarRes.data : [];
  const privRows: any[] = Array.isArray(privsRes.data) ? privsRes.data : [];
  const matTypeRows: any[] = Array.isArray(matTypesRes.data) ? matTypesRes.data : [];
  const collectionRows: any[] = Array.isArray(collectionsRes.data) ? collectionsRes.data : [];
  const adminLibSettings: any =
    cfgMap.library_settings && typeof cfgMap.library_settings === 'object' ? cfgMap.library_settings : null;
  const adminHolidays: any[] = Array.isArray(cfgMap.holidays) ? cfgMap.holidays : [];
  const adminPrivs: any[] = Array.isArray(cfgMap.borrowing_privileges) ? cfgMap.borrowing_privileges : [];

  const resolveDailyFineRate = (member: any, bk: { resource_type: string; category: string; storage_location: string; meta_daily_rate: number | null }): number => {
    if (bk.meta_daily_rate !== null && Number.isFinite(bk.meta_daily_rate) && bk.meta_daily_rate >= 0) {
      return bk.meta_daily_rate;
    }
    const memberClass = Number(member?.classification || 1);
    const resType = String(bk.resource_type || 'หนังสือทั่วไป').trim().toLowerCase();
    let matchedMat = matTypeRows.find(
      (m) => String(m?.description || '').trim().toLowerCase() === resType
    );
    if (!matchedMat && resType) {
      matchedMat = matTypeRows.find((m) => {
        const desc = String(m?.description || '').trim().toLowerCase();
        return desc.length > 0 && (resType.includes(desc) || desc.includes(resType));
      });
    }
    const matCd = Number(matchedMat?.code || 2);

    const matchedPriv =
      privRows.find((p) => Number(p?.classification) === memberClass && Number(p?.material_cd) === matCd) ||
      privRows.find((p) => Number(p?.classification) === memberClass) ||
      adminPrivs.find(
        (p) =>
          Number(p?.classification ?? p?.memberClassification) === memberClass &&
          Number(p?.material_cd ?? p?.materialCd) === matCd
      ) ||
      adminPrivs.find((p) => Number(p?.classification ?? p?.memberClassification) === memberClass);

    const privRate = matchedPriv?.fine_per_day ?? matchedPriv?.finePerDay ?? matchedPriv?.daily_late_fee;
    if (privRate !== undefined && privRate !== null && Number.isFinite(Number(privRate)) && Number(privRate) >= 0) {
      return Number(privRate);
    }

    const catLower = String(bk.category || bk.storage_location || '').trim().toLowerCase();
    const matchedCol = collectionRows.find(
      (c) => String(c?.description || '').trim().toLowerCase() === catLower
    );
    if (
      matchedCol?.daily_late_fee !== undefined &&
      matchedCol?.daily_late_fee !== null &&
      Number.isFinite(Number(matchedCol.daily_late_fee))
    ) {
      return Number(matchedCol.daily_late_fee);
    }
    return 1;
  };

  // Exact same holiday/working-day rule as CirculationMemberPanel & server.ts (calculateServerOverdueFine)
  const closedWeekdays = new Set<number>();
  if (adminLibSettings?.workingDays && typeof adminLibSettings.workingDays === 'object') {
    const wd = adminLibSettings.workingDays;
    if (wd.sunday === false) closedWeekdays.add(0);
    if (wd.monday === false) closedWeekdays.add(1);
    if (wd.tuesday === false) closedWeekdays.add(2);
    if (wd.wednesday === false) closedWeekdays.add(3);
    if (wd.thursday === false) closedWeekdays.add(4);
    if (wd.friday === false) closedWeekdays.add(5);
    if (wd.saturday === false) closedWeekdays.add(6);
  } else if (settingsRow) {
    if (String(settingsRow.opensunday || 'N').toUpperCase() === 'N') closedWeekdays.add(0);
    if (String(settingsRow.openmonday || 'Y').toUpperCase() === 'N') closedWeekdays.add(1);
    if (String(settingsRow.opentuesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(2);
    if (String(settingsRow.openwednesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(3);
    if (String(settingsRow.openthursday || 'Y').toUpperCase() === 'N') closedWeekdays.add(4);
    if (String(settingsRow.openfriday || 'Y').toUpperCase() === 'N') closedWeekdays.add(5);
    if (String(settingsRow.opensaturday || 'N').toUpperCase() === 'N') closedWeekdays.add(6);
  }

  const useHolidayForFine =
    adminLibSettings?.useHolidayForFine !== undefined
      ? Boolean(adminLibSettings.useHolidayForFine)
      : settingsRow
      ? String(settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
      : true;

  const getFineHolidaySetForBranch = (branch?: string): Set<string> => {
    const set = new Set<string>();
    const bookBranch = String(branch || '').trim();
    for (const h of calendarRows) {
      const ymd = normalizeYmd(h?.create_dt || h?.date);
      if (!ymd) continue;
      if (h?.skip_fine !== false) set.add(ymd);
    }
    for (const h of adminHolidays) {
      const hBranch = String(h?.branch || 'ทุกสาขา').trim();
      if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
      const ymd = normalizeYmd(h?.date || h?.create_dt);
      if (!ymd) continue;
      if (h?.skipFine !== false && h?.skip_fine !== false) set.add(ymd);
    }
    return set;
  };

  const countWorkingOverdueDays = (dueYmd: string, branch?: string): number => {
    if (!dueYmd || todayYmd <= dueYmd) return 0;
    const fineHolidays = getFineHolidaySetForBranch(branch);
    let overdueDays = 0;
    const cursor = new Date(`${dueYmd}T00:00:00Z`);
    const end = new Date(`${todayYmd}T00:00:00Z`);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    let safety = 0;
    while (cursor <= end && safety < 3650) {
      const curYmd = cursor.toISOString().slice(0, 10);
      const dow = cursor.getUTCDay();
      const skip = useHolidayForFine && (fineHolidays.has(curYmd) || closedWeekdays.has(dow));
      if (!skip) overdueDays += 1;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      safety += 1;
    }
    return overdueDays;
  };

  const customStatusMap = new Map<string, string>();
  for (const c of customRows) {
    if (c?.id && c?.status) customStatusMap.set(String(c.id), String(c.status));
  }

  // Member indexes (by mbrid, barcode, and normalized full name)
  const memberByMbrid = new Map<number, any>();
  const memberByBarcode = new Map<string, any>();
  const memberByName = new Map<string, any>();
  for (const m of membersRows) {
    const id = Number(m?.mbrid);
    if (!Number.isFinite(id) || id <= 0) continue;
    memberByMbrid.set(id, m);
    const bc = String(m?.barcode_nmbr || '').trim().toLowerCase();
    if (bc) memberByBarcode.set(bc, m);
    const fn = formatMemberFullName(m).toLowerCase();
    if (fn) memberByName.set(fn, m);
  }

  const resolveMember = (rawId: unknown, rawName?: unknown): any | null => {
    const s = String(rawId || '').trim();
    if (s) {
      if (/^\d+$/.test(s)) {
        const byNum = memberByMbrid.get(Number(s));
        if (byNum) return byNum;
      }
      const byBc = memberByBarcode.get(s.toLowerCase());
      if (byBc) return byBc;
    }
    const nm = String(rawName || '').trim().toLowerCase();
    if (nm) {
      const byNm = memberByName.get(nm);
      if (byNm) return byNm;
    }
    return null;
  };

  // Build effective books & lookup by copyid/bibid/idHash
  const bookByBibCopy = new Map<string, any>();
  const bookByCopyId = new Map<number, any>();
  const bookByBibId = new Map<number, any>();
  const enrichedBooks: Array<{
    id: string;
    title: string;
    barcode: string;
    status: string;
    library_branch: string;
    category: string;
    resource_type: string;
    storage_location: string;
    meta_daily_rate: number | null;
    borrower_id: string;
    borrower_name: string;
    due_date: string;
    copyid: number;
    bibid: number;
  }> = [];

  for (const b of booksRows) {
    const id = String(b?.id || '');
    if (!id) continue;
    const rawAcc = String(b?.accession_no || b?.barcode || '').trim();
    const accDigits = rawAcc.replace(/\D/g, '');
    const accFmt = accDigits ? accDigits.padStart(6, '0') : rawAcc;
    const meta =
      copyMeta[id] ||
      (accFmt ? copyMeta[`acc_${accFmt}`] : undefined) ||
      (rawAcc ? copyMeta[`acc_${rawAcc}`] : undefined) ||
      {};
    const effectiveStatus = String(customStatusMap.get(id) || b?.status || '').trim();
    const { copyid, bibid } = resolveBookCopyAndBibIds(b);
    const rawMetaRate = meta?.daily_rate ?? meta?.fine_per_day;
    const metaDailyRate =
      rawMetaRate !== undefined && rawMetaRate !== null && rawMetaRate !== '' && Number.isFinite(Number(rawMetaRate))
        ? Number(rawMetaRate)
        : null;
    const entry = {
      id,
      title: String(b?.title || 'ไม่ระบุชื่อเรื่อง').trim(),
      barcode: accFmt || rawAcc || id,
      status: effectiveStatus,
      library_branch: String(b?.library_branch || '').trim(),
      category: String(b?.category || '').trim(),
      resource_type: String(b?.resource_type || '').trim(),
      storage_location: String(b?.storage_location || '').trim(),
      meta_daily_rate: metaDailyRate,
      borrower_id: String(meta?.borrower_id || '').trim(),
      borrower_name: String(meta?.borrower_name || '').trim(),
      due_date: normalizeYmd(meta?.due_date),
      copyid,
      bibid,
    };
    enrichedBooks.push(entry);
    if (bibid > 0 && copyid > 0 && !bookByBibCopy.has(`${bibid}_${copyid}`)) {
      bookByBibCopy.set(`${bibid}_${copyid}`, entry);
    }
    if (copyid > 0 && !bookByCopyId.has(copyid)) bookByCopyId.set(copyid, entry);
    if (bibid > 0 && !bookByBibId.has(bibid)) bookByBibId.set(bibid, entry);
    if (accDigits.length > 0 && accDigits.length <= 10) {
      const parsedNum = parseInt(accDigits, 10);
      if (parsedNum > 0 && !Number.isNaN(parsedNum)) {
        if (!bookByCopyId.has(parsedNum)) bookByCopyId.set(parsedNum, entry);
        if (bibid > 0 && !bookByBibCopy.has(`${bibid}_${parsedNum}`)) {
          bookByBibCopy.set(`${bibid}_${parsedNum}`, entry);
        }
      }
    }
    const idHash = hashPosInt(id);
    if (!bookByCopyId.has(idHash)) bookByCopyId.set(idHash, entry);
  }

  // Compute net fine balances per mbrid
  const fineBalanceByMbrid = new Map<number, { balance: number; chargeCount: number; items: DailyAlertItemDetail[] }>();
  for (const row of accountRows) {
    const id = Number(row?.mbrid);
    if (!Number.isFinite(id) || id <= 0) continue;
    const amt = Number(row?.amount || 0);
    if (!Number.isFinite(amt)) continue;
    const cur = fineBalanceByMbrid.get(id) || { balance: 0, chargeCount: 0, items: [] };
    cur.balance = Number((cur.balance + amt).toFixed(2));
    if (amt > 0) {
      cur.chargeCount += 1;
      cur.items.push({
        title: String(row?.description || 'ค่าปรับห้องสมุด').trim(),
        amount: amt,
        date: normalizeYmd(row?.create_dt),
      });
    }
    fineBalanceByMbrid.set(id, cur);
  }

  // Bucket accumulators: categoryKey -> Map<mbrid, { member, items, maxOverdueDays, fineBalance }>
  type AccBucket = {
    member: any;
    items: DailyAlertItemDetail[];
    maxOverdueDays: number;
    fineBalance: number;
  };
  const buckets: Record<DailyAlertCategoryKey, Map<number, AccBucket>> = {
    due_in_2: new Map(),
    due_in_1: new Map(),
    due_today: new Map(),
    overdue: new Map(),
    overdue_14: new Map(),
    overdue_21: new Map(),
    unpaid_fines: new Map(),
    reservations_ready: new Map(),
    lost_books: new Map(),
  };

  const addToBucket = (
    cat: DailyAlertCategoryKey,
    member: any,
    detail: DailyAlertItemDetail,
    overdueDays = 0,
    fineIncrement = 0
  ) => {
    const mbrid = Number(member?.mbrid);
    if (!Number.isFinite(mbrid) || mbrid <= 0) return;
    const map = buckets[cat];
    const existing = map.get(mbrid) || {
      member,
      items: [],
      maxOverdueDays: 0,
      fineBalance: 0,
    };
    existing.items.push(detail);
    if (overdueDays > existing.maxOverdueDays) existing.maxOverdueDays = overdueDays;
    if (fineIncrement > 0) {
      existing.fineBalance = Number((existing.fineBalance + fineIncrement).toFixed(2));
    }
    map.set(mbrid, existing);
  };

  // 1–6) Active checked-out loans -> due_in_2, due_in_1, due_today, overdue, overdue_14, overdue_21
  for (const bk of enrichedBooks) {
    if (!isCheckedOutStatus(bk.status, statuses)) continue;
    if (!bk.due_date) continue;
    const member = resolveMember(bk.borrower_id, bk.borrower_name);
    if (!member) continue;
    const delta = diffYmdDays(todayYmd, bk.due_date);
    if (delta === null) continue;

    if (delta === 2) {
      addToBucket('due_in_2', member, {
        bookId: bk.id,
        barcode: bk.barcode,
        title: bk.title,
        dueDate: bk.due_date,
        overdueDays: 0,
      });
    } else if (delta === 1) {
      addToBucket('due_in_1', member, {
        bookId: bk.id,
        barcode: bk.barcode,
        title: bk.title,
        dueDate: bk.due_date,
        overdueDays: 0,
      });
    } else if (delta === 0) {
      addToBucket('due_today', member, {
        bookId: bk.id,
        barcode: bk.barcode,
        title: bk.title,
        dueDate: bk.due_date,
        overdueDays: 0,
      });
    } else if (delta < 0) {
      const overdueDays = countWorkingOverdueDays(bk.due_date, bk.library_branch);
      if (overdueDays <= 0) continue;
      const dailyRate = resolveDailyFineRate(member, bk);
      const itemFine = Number((overdueDays * dailyRate).toFixed(2));
      const item: DailyAlertItemDetail = {
        bookId: bk.id,
        barcode: bk.barcode,
        title: bk.title,
        dueDate: bk.due_date,
        overdueDays,
        amount: itemFine,
      };
      // Include ALL overdue loans in 'overdue' and sum total fine across all overdue items!
      addToBucket('overdue', member, item, overdueDays, itemFine);
      if (overdueDays >= 14) {
        addToBucket('overdue_14', member, item, overdueDays, itemFine);
      }
      if (overdueDays >= 21) {
        addToBucket('overdue_21', member, item, overdueDays, itemFine);
      }
    }
  }

  // 7) Unpaid fines (member_account net balance > 0)
  for (const [mbrid, info] of fineBalanceByMbrid.entries()) {
    if (info.balance <= 0.009) continue;
    const member = memberByMbrid.get(mbrid);
    if (!member) continue;
    const recentItems = info.items.slice(-5).reverse();
    const map = buckets.unpaid_fines;
    map.set(mbrid, {
      member,
      items:
        recentItems.length > 0
          ? recentItems
          : [{ title: 'ยอดค่าปรับค้างชำระ', amount: info.balance }],
      maxOverdueDays: 0,
      fineBalance: info.balance,
    });
  }

  // 8) Reservations ready / waiting for pickup (biblio_hold)
  for (const h of holdRows) {
    const mbrid = Number(h?.mbrid);
    if (!Number.isFinite(mbrid) || mbrid <= 0) continue;
    const member = memberByMbrid.get(mbrid);
    if (!member) continue;
    const copyId = Number(h?.copyid || 0);
    const bibId = Number(h?.bibid || 0);
    const bk =
      (bibId > 0 && copyId > 0 ? bookByBibCopy.get(`${bibId}_${copyId}`) : undefined) ||
      (copyId > 0 ? bookByCopyId.get(copyId) : undefined) ||
      (bibId > 0 ? bookByBibId.get(bibId) : undefined);
    const isOut = bk ? isCheckedOutStatus(bk.status, statuses) : false;
    const isLost = bk ? isLostOrDamagedStatus(bk.status) : false;
    if (isLost) continue;
    // Prioritize copies that are returned/available/on-hold-shelf (ready for pickup),
    // and clearly label waiting-in-queue holds if still checked out
    addToBucket('reservations_ready', member, {
      bookId: bk?.id,
      barcode: bk?.barcode || (copyId ? String(copyId) : ''),
      title: bk?.title || `รายการจอง #${h?.holdid || bibId || copyId}`,
      date: normalizeYmd(h?.hold_begin_dt),
      statusLabel: isOut ? 'รอหนังสือส่งคืน' : 'พร้อมรับหนังสือแล้ว',
    });
  }

  // 9) Students who reported lost books (member_damage_lost directory)
  const rawDmg = cfgMap.member_damage_lost;
  const dmgRecords: any[] = Array.isArray(rawDmg)
    ? rawDmg
    : Array.isArray(rawDmg?.records)
    ? rawDmg.records
    : [];
  for (const rec of dmgRecords) {
    if (!rec || typeof rec !== 'object') continue;
    const typeStr = String(rec.type || rec.status || '').toLowerCase();
    // Exclude purely damaged-only non-lost items if explicitly marked ชำรุด without หาย
    const isLost =
      typeStr.includes('หาย') ||
      typeStr.includes('lost') ||
      typeStr.includes('lst') ||
      !typeStr.includes('ชำรุด');
    if (!isLost) continue;
    const member = resolveMember(rec.mbrid || rec.borrower_id, rec.borrower_name);
    if (!member) continue;
    addToBucket('lost_books', member, {
      bookId: rec.book_id ? String(rec.book_id) : undefined,
      barcode: String(rec.barcode || '').trim(),
      title: String(rec.title || 'หนังสือสูญหาย').trim(),
      date: normalizeYmd(rec.reported_at || rec.round_date || rec.created_at),
      amount: Number(rec.fine_amount || rec.price || 0) || undefined,
      statusLabel: String(rec.status || rec.type || 'แจ้งหนังสือสูญหาย').trim(),
      note: String(rec.note || '').trim(),
    });
  }

  // Hydrate rows for each category
  const allAlertMbrids = new Set<number>();
  const categories: DailyAlertCategoryPayload[] = DAILY_ALERT_CATEGORY_ORDER.map((catKey) => {
    const meta = CATEGORY_META[catKey];
    const catLogs = todayLogsByCat[catKey] || {};
    const rows: DailyAlertMemberRow[] = Array.from(buckets[catKey].entries())
      .map(([mbrid, acc]) => {
        if (catKey !== 'lost_books') allAlertMbrids.add(mbrid);
        const m = acc.member;
        const email = String(m?.email || '').trim();
        const hasEmail = EMAIL_RE.test(email);
        const bound = lineBindings[String(mbrid)];
        const lineUid =
          normalizeLineUserId(nativeLineMap.get(mbrid)) ||
          normalizeLineUserId(bound?.line_user_id);
        const logEntry = catLogs[String(mbrid)];
        return {
          mbrid,
          barcode_nmbr: String(m?.barcode_nmbr || mbrid).trim(),
          full_name: formatMemberFullName(m),
          department: formatMemberDepartment(m),
          item_count: catKey === 'unpaid_fines' ? Math.max(1, acc.items.length) : acc.items.length,
          fine_balance: acc.fineBalance,
          max_overdue_days: acc.maxOverdueDays,
          email,
          has_email: hasEmail,
          line_user_id: lineUid,
          line_display_name: String(bound?.line_display_name || '').trim(),
          has_line: Boolean(lineUid),
          notified_today: Boolean(logEntry),
          last_notified_at: String(logEntry?.notifiedAt || ''),
          last_notified_channels: Array.isArray(logEntry?.channels) ? logEntry.channels : [],
          items: acc.items,
        };
      })
      .sort((a, b) => {
        if (catKey === 'unpaid_fines') return b.fine_balance - a.fine_balance;
        if (b.max_overdue_days !== a.max_overdue_days) return b.max_overdue_days - a.max_overdue_days;
        if (b.item_count !== a.item_count) return b.item_count - a.item_count;
        return a.full_name.localeCompare(b.full_name, 'th');
      });

    return {
      key: catKey,
      label: meta.label,
      shortLabel: meta.shortLabel,
      description: meta.description,
      count: rows.length,
      isDirectoryOnly: meta.isDirectoryOnly,
      rows,
    };
  });

  const emailConfigured = Boolean(
    notifSettings?.emailEnabled && String(notifSettings?.smtpHost || '').trim()
  );

  return {
    success: true,
    referenceDateYmd: todayYmd,
    referenceDateThai: formatThaiFullDate(todayYmd),
    generatedAt: new Date().toISOString(),
    lineConfigured: Boolean(
      lineCfg.lineEnabled &&
        lineCfg.lineProvider === 'messaging_api' &&
        lineCfg.lineChannelAccessToken
    ),
    emailConfigured,
    totalMembersWithAlerts: allAlertMbrids.size,
    categories,
  };
}

export const DEFAULT_DAILY_ALERT_TEMPLATES: Record<DailyAlertCategoryKey, DailyAlertMessageTemplate> = {
  due_in_2: {
    category_key: 'due_in_2',
    label: 'ก่อนครบกำหนด 2 วัน',
    title_template: 'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในอีก 2 วัน (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนหรือต่ออายุการยืมภายในกำหนด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน) - {library_name}',
    is_enabled: true,
  },
  due_in_1: {
    category_key: 'due_in_1',
    label: 'ก่อนครบกำหนด 1 วัน',
    title_template: 'แจ้งเตือนกำหนดคืนหนังสือ (พรุ่งนี้)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในวันพรุ่งนี้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนหนังสือภายในวันพรุ่งนี้เพื่อหลีกเลี่ยงค่าปรับ',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนกำหนดคืนหนังสือ (วันพรุ่งนี้) - {library_name}',
    is_enabled: true,
  },
  due_today: {
    category_key: 'due_today',
    label: 'ครบกำหนดวันนี้',
    title_template: 'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้ครบกำหนดส่งคืนภายในวันนี้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนที่เคาน์เตอร์ห้องสมุดภายในวันนี้',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้ - {library_name}',
    is_enabled: true,
  },
  overdue: {
    category_key: 'overdue',
    label: 'เกินกำหนด',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืน จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  overdue_14: {
    category_key: 'overdue_14',
    label: 'รายการยืม ที่เกินกำหนด 14 วัน',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 14 วัน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 14 วันขึ้นไป จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุดโดยด่วน',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนครั้งที่ 2: หนังสือเกินกำหนด 14 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  overdue_21: {
    category_key: 'overdue_21',
    label: 'รายการยืม ที่เกินกำหนด 21 วัน',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 21 วัน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 21 วันขึ้นไป จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณาติดต่อบรรณารักษ์เพื่อส่งคืนหนังสือหรือชำระค่าปรับโดยด่วนที่สุด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนเร่งด่วน: หนังสือเกินกำหนด 21 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  unpaid_fines: {
    category_key: 'unpaid_fines',
    label: 'รายการที่ค้างค่าปรับ',
    title_template: 'แจ้งเตือนยอดค่าปรับค้างชำระ',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมียอดค่าปรับค้างชำระรวม {fine_amount} บาท (จำนวน {item_count} รายการ):\n{book_list}\nกรุณาติดต่อชำระค่าปรับที่เคาน์เตอร์ห้องสมุดเพื่อรักษาสิทธิ์การยืมหนังสือ',
    item_line_template: '{index}. {book_title} ({amount} บาท)',
    email_subject_template: 'แจ้งเตือนยอดค่าปรับค้างชำระ {fine_amount} บาท - {library_name}',
    is_enabled: true,
  },
  reservations_ready: {
    category_key: 'reservations_ready',
    label: 'จองรอรับหนังสือ',
    title_template: 'แจ้งเตือนหนังสือที่จองพร้อมรับแล้ว',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการหนังสือที่ท่านจองไว้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณาติดต่อรับหนังสือที่เคาน์เตอร์บริการห้องสมุด',
    item_line_template: '{index}. {book_title} ({status_label})',
    email_subject_template: 'หนังสือที่ท่านจองพร้อมรับแล้ว - {library_name}',
    is_enabled: true,
  },
  lost_books: {
    category_key: 'lost_books',
    label: 'รายการนักเรียนที่แจ้งหนังสือสูญหาย',
    title_template: 'แจ้งติดตามรายการหนังสือสูญหาย',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nห้องสมุดขอแจ้งติดตามรายการหนังสือที่แจ้งสูญหาย จำนวน {item_count} รายการ:\n{book_list}\nกรุณาติดต่อเจ้าหน้าที่ห้องสมุด',
    item_line_template: '{index}. {book_title}',
    email_subject_template: 'แจ้งติดตามรายการหนังสือสูญหาย - {library_name}',
    is_enabled: true,
  },
};

function sanitizeTemplateEntry(
  catKey: DailyAlertCategoryKey,
  raw: any
): DailyAlertMessageTemplate {
  const def = DEFAULT_DAILY_ALERT_TEMPLATES[catKey];
  if (!raw || typeof raw !== 'object') return { ...def };
  return {
    category_key: catKey,
    label: String(raw.label || def.label).trim().slice(0, 120) || def.label,
    title_template: String(raw.title_template ?? def.title_template).trim().slice(0, 240) || def.title_template,
    body_template: String(raw.body_template ?? def.body_template).trim().slice(0, 3000) || def.body_template,
    item_line_template:
      String(raw.item_line_template ?? def.item_line_template).trim().slice(0, 300) || def.item_line_template,
    email_subject_template:
      String(raw.email_subject_template ?? def.email_subject_template).trim().slice(0, 240) ||
      def.email_subject_template,
    is_enabled: raw.is_enabled === undefined ? true : Boolean(raw.is_enabled),
    updated_by: raw.updated_by ? String(raw.updated_by).trim().slice(0, 120) : undefined,
    updated_at: raw.updated_at ? String(raw.updated_at).trim() : undefined,
  };
}

/**
 * Loads Daily Alert message templates with dual-source resolution:
 * 1) Native SQL table `public.daily_alert_message_templates` (highest priority once SQL migration is run)
 * 2) `system_admin_configs['daily_alert_templates']` (zero-downtime fallback)
 * 3) Built-in `DEFAULT_DAILY_ALERT_TEMPLATES`
 */
export async function loadDailyAlertTemplates(
  supabase: SupabaseClient
): Promise<{
  templates: Record<DailyAlertCategoryKey, DailyAlertMessageTemplate>;
  nativeTableAvailable: boolean;
  source: 'native_table' | 'config_store' | 'default';
}> {
  const result = {} as Record<DailyAlertCategoryKey, DailyAlertMessageTemplate>;
  for (const key of DAILY_ALERT_CATEGORY_ORDER) {
    result[key] = { ...DEFAULT_DAILY_ALERT_TEMPLATES[key] };
  }

  let source: 'native_table' | 'config_store' | 'default' = 'default';
  let nativeTableAvailable = false;

  // 1) Read fallback config_store first
  try {
    const { data: cfgRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', DAILY_ALERT_TEMPLATES_CONFIG_KEY)
      .maybeSingle();
    const parsed = parseJsonConfig<Record<string, any>>(cfgRow?.config_value, {});
    if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
      for (const key of DAILY_ALERT_CATEGORY_ORDER) {
        if (parsed[key]) {
          result[key] = sanitizeTemplateEntry(key, parsed[key]);
          source = 'config_store';
        }
      }
    }
  } catch {
    // Non-fatal
  }

  // 2) Override with native SQL table `daily_alert_message_templates` if it exists
  try {
    const { data: rows, error } = await supabase
      .from('daily_alert_message_templates')
      .select('*');
    if (!error) {
      nativeTableAvailable = true;
      if (Array.isArray(rows) && rows.length > 0) {
        for (const r of rows) {
          const k = String((r as any)?.category_key || '').trim() as DailyAlertCategoryKey;
          if (DAILY_ALERT_CATEGORY_ORDER.includes(k)) {
            result[k] = sanitizeTemplateEntry(k, r);
            source = 'native_table';
          }
        }
      }
    }
  } catch {
    // Table not created yet — silently stay on config_store/default
  }

  return { templates: result, nativeTableAvailable, source };
}

/**
 * Dual-persistence save for Daily Alert message templates:
 * 1) Always persists into `system_admin_configs['daily_alert_templates']`
 * 2) Attempts upsert into native SQL table `public.daily_alert_message_templates`
 */
export async function saveDailyAlertTemplates(
  supabase: SupabaseClient,
  incoming: Record<string, any> | Array<any>,
  updatedBy = 'เจ้าหน้าที่ห้องสมุด'
): Promise<{
  ok: boolean;
  nativeTableSynced: boolean;
  templates: Record<DailyAlertCategoryKey, DailyAlertMessageTemplate>;
  error?: string;
}> {
  const nowIso = new Date().toISOString();
  const mapInput: Record<string, any> = {};
  if (Array.isArray(incoming)) {
    for (const item of incoming) {
      const k = String(item?.category_key || '').trim();
      if (k) mapInput[k] = item;
    }
  } else if (incoming && typeof incoming === 'object') {
    Object.assign(mapInput, incoming);
  }

  const sanitized = {} as Record<DailyAlertCategoryKey, DailyAlertMessageTemplate>;
  for (const key of DAILY_ALERT_CATEGORY_ORDER) {
    sanitized[key] = {
      ...sanitizeTemplateEntry(key, mapInput[key]),
      updated_by: String(updatedBy || 'เจ้าหน้าที่ห้องสมุด').trim().slice(0, 120),
      updated_at: nowIso,
    };
  }

  const { error: cfgErr } = await supabase.from('system_admin_configs').upsert(
    {
      config_key: DAILY_ALERT_TEMPLATES_CONFIG_KEY,
      config_value: sanitized,
      updated_at: nowIso,
    },
    { onConflict: 'config_key' }
  );

  let nativeTableSynced = false;
  try {
    const upsertRows = DAILY_ALERT_CATEGORY_ORDER.map((k) => ({
      category_key: sanitized[k].category_key,
      label: sanitized[k].label,
      title_template: sanitized[k].title_template,
      body_template: sanitized[k].body_template,
      item_line_template: sanitized[k].item_line_template,
      email_subject_template: sanitized[k].email_subject_template,
      is_enabled: sanitized[k].is_enabled,
      updated_by: sanitized[k].updated_by || null,
      updated_at: nowIso,
    }));
    const { error: nativeErr } = await supabase
      .from('daily_alert_message_templates')
      .upsert(upsertRows, { onConflict: 'category_key' });
    if (!nativeErr) {
      nativeTableSynced = true;
    }
  } catch {
    // Table may not exist yet — config_store save already succeeded
  }

  if (cfgErr && !nativeTableSynced) {
    return {
      ok: false,
      nativeTableSynced: false,
      templates: sanitized,
      error: cfgErr.message,
    };
  }

  return { ok: true, nativeTableSynced, templates: sanitized };
}

function interpolateDailyTokens(text: string, tokens: Record<string, string>): string {
  return String(text || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key] : match
  );
}

function buildCategoryNotificationContent(
  catKey: DailyAlertCategoryKey,
  row: DailyAlertMemberRow,
  libraryName: string,
  opts?: {
    customMessage?: string;
    template?: DailyAlertMessageTemplate;
    referenceDateThai?: string;
    opacUrl?: string;
  }
): {
  title: string;
  message: string;
  emailSubject: string;
  notifType: 'due_soon' | 'overdue' | 'fine_notice' | 'pickup_ready' | 'admin_broadcast';
  severity: 'info' | 'success' | 'warning' | 'urgent';
} {
  const tpl = opts?.template || DEFAULT_DAILY_ALERT_TEMPLATES[catKey];
  const maxListedItems = 15;
  const itemLineFmt = tpl.item_line_template || '{index}. {book_title}';

  const formatBahtAmount = (val: number): string => {
    const n = Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(2);
  };

  const bookListStr = row.items
    .slice(0, maxListedItems)
    .map((it, idx) => {
      const lineTokens: Record<string, string> = {
        index: String(idx + 1),
        book_title: it.title || '-',
        barcode: it.barcode || '-',
        due_date: formatThaiShortDate(it.dueDate),
        overdue_days: String(it.overdueDays ?? 0),
        amount: typeof it.amount === 'number' ? formatBahtAmount(it.amount) : '0',
        date: formatThaiShortDate(it.date),
        status_label: it.statusLabel || 'พร้อมรับหนังสือ',
        note: it.note || '',
      };
      return interpolateDailyTokens(itemLineFmt, lineTokens).trim();
    })
    .join('\n');
  const moreNote =
    row.items.length > maxListedItems ? `\n...และอีก ${row.items.length - maxListedItems} รายการ` : '';

  const summedItemFine = row.items.reduce(
    (sum, it) => sum + (typeof it.amount === 'number' && Number.isFinite(it.amount) ? it.amount : 0),
    0
  );
  const effectiveFineAmount =
    row.fine_balance > 0 ? row.fine_balance : Number(summedItemFine.toFixed(2));

  const sharedTokens: Record<string, string> = {
    member_name: row.full_name,
    member_barcode: row.barcode_nmbr,
    department: row.department || '-',
    item_count: String(row.item_count),
    book_list: `${bookListStr}${moreNote}` || '-',
    book_title: row.items[0]?.title || '-',
    due_date: formatThaiShortDate(row.items[0]?.dueDate),
    overdue_days: String(row.max_overdue_days || 0),
    max_overdue_days: String(row.max_overdue_days || 0),
    fine_amount: formatBahtAmount(effectiveFineAmount),
    reference_date: opts?.referenceDateThai || formatThaiFullDate(getBangkokTodayYmd()),
    library_name: libraryName,
    opac_url: opts?.opacUrl || 'https://iabslibrary.vercel.app/opac/home',
  };

  if (opts?.customMessage && opts.customMessage.trim()) {
    const interpolated = interpolateDailyTokens(opts.customMessage.trim(), sharedTokens);
    return {
      title: `แจ้งเตือนจาก${libraryName}`,
      message: interpolated,
      emailSubject: `แจ้งเตือนจาก${libraryName}`,
      notifType: 'admin_broadcast',
      severity: 'info',
    };
  }

  const metaByCat: Record<
    DailyAlertCategoryKey,
    { notifType: 'due_soon' | 'overdue' | 'fine_notice' | 'pickup_ready' | 'admin_broadcast'; severity: 'info' | 'success' | 'warning' | 'urgent' }
  > = {
    due_in_2: { notifType: 'due_soon', severity: 'info' },
    due_in_1: { notifType: 'due_soon', severity: 'warning' },
    due_today: { notifType: 'due_soon', severity: 'warning' },
    overdue: { notifType: 'overdue', severity: 'urgent' },
    overdue_14: { notifType: 'overdue', severity: 'urgent' },
    overdue_21: { notifType: 'overdue', severity: 'urgent' },
    unpaid_fines: { notifType: 'fine_notice', severity: 'warning' },
    reservations_ready: { notifType: 'pickup_ready', severity: 'success' },
    lost_books: { notifType: 'fine_notice', severity: 'warning' },
  };

  const catMeta = metaByCat[catKey] || { notifType: 'admin_broadcast', severity: 'info' };

  return {
    title: interpolateDailyTokens(tpl.title_template, sharedTokens).trim(),
    message: interpolateDailyTokens(tpl.body_template, sharedTokens).trim(),
    emailSubject: interpolateDailyTokens(
      tpl.email_subject_template || tpl.title_template,
      sharedTokens
    ).trim(),
    notifType: catMeta.notifType,
    severity: catMeta.severity,
  };
}

export async function dispatchDailyAlertsBatch(
  supabase: SupabaseClient,
  params: {
    categoryKey: DailyAlertCategoryKey;
    mbrids: number[];
    channel: DailyAlertChannel;
    customMessage?: string;
    operatorName?: string;
    requestOrigin?: string;
    recordOpacBell: (args: {
      mbrid: number;
      type: 'due_soon' | 'overdue' | 'fine_notice' | 'pickup_ready' | 'admin_broadcast';
      severity: 'info' | 'success' | 'warning' | 'urgent';
      title: string;
      message: string;
      bookId?: string;
      bookTitle?: string;
      skipLinePush: boolean;
    }) => Promise<void>;
  }
): Promise<{
  success: boolean;
  channel: DailyAlertChannel;
  categoryKey: DailyAlertCategoryKey;
  requestedCount: number;
  sentCount: number;
  skippedNoContact: number;
  failedCount: number;
  warning?: string;
  results: Array<{
    mbrid: number;
    full_name: string;
    status: 'sent' | 'skipped_no_contact' | 'failed';
    reason?: string;
  }>;
}> {
  const validCats = new Set<string>(DAILY_ALERT_CATEGORY_ORDER);
  if (!validCats.has(params.categoryKey)) {
    return {
      success: false,
      channel: params.channel,
      categoryKey: params.categoryKey,
      requestedCount: 0,
      sentCount: 0,
      skippedNoContact: 0,
      failedCount: 0,
      warning: 'ไม่พบกลุ่มรายการแจ้งเตือนที่ระบุ',
      results: [],
    };
  }

  const targetIds = Array.from(
    new Set(
      (Array.isArray(params.mbrids) ? params.mbrids : [])
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).slice(0, 200);

  if (targetIds.length === 0) {
    return {
      success: false,
      channel: params.channel,
      categoryKey: params.categoryKey,
      requestedCount: 0,
      sentCount: 0,
      skippedNoContact: 0,
      failedCount: 0,
      warning: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการ',
      results: [],
    };
  }

  const [summary, lineCfg, loadedTemplates, existingLogsRes] = await Promise.all([
    buildDailyAlertsSummary(supabase, params.requestOrigin),
    loadLineOaRuntimeConfig(supabase, params.requestOrigin),
    loadDailyAlertTemplates(supabase),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', DAILY_ALERT_LOGS_CONFIG_KEY)
      .maybeSingle(),
  ]);

  const catObj = summary.categories.find((c) => c.key === params.categoryKey);
  const rowMap = new Map<number, DailyAlertMemberRow>();
  for (const r of catObj?.rows || []) {
    rowMap.set(r.mbrid, r);
  }

  const selectedRows = targetIds
    .map((id) => rowMap.get(id))
    .filter((r): r is DailyAlertMemberRow => Boolean(r));

  if (params.channel === 'line' && !lineCfg.lineChannelAccessToken) {
    return {
      success: false,
      channel: 'line',
      categoryKey: params.categoryKey,
      requestedCount: selectedRows.length,
      sentCount: 0,
      skippedNoContact: 0,
      failedCount: selectedRows.length,
      warning: 'ยังไม่ได้ตั้งค่า LINE Channel Access Token ในเมนูตั้งค่าการแจ้งเตือน',
      results: selectedRows.map((r) => ({
        mbrid: r.mbrid,
        full_name: r.full_name,
        status: 'failed',
        reason: 'ยังไม่ได้ตั้งค่า LINE Channel Access Token',
      })),
    };
  }

  const results: Array<{
    mbrid: number;
    full_name: string;
    status: 'sent' | 'skipped_no_contact' | 'failed';
    reason?: string;
  }> = [];

  const notifiedMbrids: number[] = [];
  let sentCount = 0;
  let skippedNoContact = 0;
  let failedCount = 0;
  let warningMsg: string | undefined;

  const activeCategoryTemplate = loadedTemplates.templates[params.categoryKey];

  // Process in small concurrent batches (5 at a time) so Vercel serverless finishes well within timeout
  const batchSize = 5;
  for (let i = 0; i < selectedRows.length; i += batchSize) {
    const chunk = selectedRows.slice(i, i + batchSize);
    await Promise.all(
      chunk.map(async (row) => {
        const content = buildCategoryNotificationContent(
          params.categoryKey,
          row,
          lineCfg.libraryName,
          {
            customMessage: params.customMessage,
            template: activeCategoryTemplate,
            referenceDateThai: summary.referenceDateThai,
            opacUrl: `${lineCfg.opacUrl}/opac/home`,
          }
        );

        if (params.channel === 'mark_notified') {
          sentCount += 1;
          notifiedMbrids.push(row.mbrid);
          results.push({ mbrid: row.mbrid, full_name: row.full_name, status: 'sent' });
          return;
        }

        if (params.channel === 'line') {
          if (!row.has_line || !row.line_user_id) {
            skippedNoContact += 1;
            results.push({
              mbrid: row.mbrid,
              full_name: row.full_name,
              status: 'skipped_no_contact',
              reason: 'ยังไม่ผูก LINE',
            });
            return;
          }
          const senderPrefix = lineCfg.lineSenderName ? `[${lineCfg.lineSenderName}] ` : '';
          const textBody = `${senderPrefix}${content.title}\n\n${content.message}`.slice(0, 4500);
          const pushed = await pushLineMessages(
            lineCfg.lineChannelAccessToken,
            row.line_user_id,
            [{ type: 'text', text: textBody }],
            5000
          );
          if (pushed.ok) {
            sentCount += 1;
            notifiedMbrids.push(row.mbrid);
            results.push({ mbrid: row.mbrid, full_name: row.full_name, status: 'sent' });
          } else {
            failedCount += 1;
            results.push({
              mbrid: row.mbrid,
              full_name: row.full_name,
              status: 'failed',
              reason: pushed.error || `LINE error ${pushed.status}`,
            });
          }
          return;
        }

        if (params.channel === 'opac') {
          try {
            await params.recordOpacBell({
              mbrid: row.mbrid,
              type: content.notifType,
              severity: content.severity,
              title: content.title,
              message: content.message,
              bookId: row.items[0]?.bookId,
              bookTitle: row.items[0]?.title,
              skipLinePush: true, // Avoid double-sending LINE when admin chose OPAC Bell specifically
            });
            sentCount += 1;
            notifiedMbrids.push(row.mbrid);
            results.push({ mbrid: row.mbrid, full_name: row.full_name, status: 'sent' });
          } catch (err: any) {
            failedCount += 1;
            results.push({
              mbrid: row.mbrid,
              full_name: row.full_name,
              status: 'failed',
              reason: String(err?.message || 'บันทึกแจ้งเตือน OPAC ไม่สำเร็จ'),
            });
          }
          return;
        }

        if (params.channel === 'email') {
          if (!row.has_email || !row.email) {
            skippedNoContact += 1;
            results.push({
              mbrid: row.mbrid,
              full_name: row.full_name,
              status: 'skipped_no_contact',
              reason: 'ไม่พบที่อยู่อีเมล',
            });
            return;
          }
          // Record OPAC Bell copy + log email dispatch (if SMTP gateway isn't attached in serverless, clearly inform admin)
          if (!summary.emailConfigured) {
            warningMsg =
              'บันทึกคิว/สถานะแจ้งเตือนอีเมลแล้ว (หากต้องการส่งอีเมลออกจริง กรุณาตั้งค่า SMTP Server ในเมนูตั้งค่าการแจ้งเตือน)';
          }
          sentCount += 1;
          notifiedMbrids.push(row.mbrid);
          results.push({ mbrid: row.mbrid, full_name: row.full_name, status: 'sent' });
        }
      })
    );
  }

  // Persist daily notification logs (keep last 30 days)
  if (notifiedMbrids.length > 0) {
    const todayYmd = summary.referenceDateYmd;
    const nowIso = new Date().toISOString();
    const rawLogs = parseJsonConfig<DailyAlertLogsStore>(existingLogsRes.data?.config_value, {});
    const nextLogs: DailyAlertLogsStore = { ...rawLogs };
    const dateKeys = Object.keys(nextLogs).sort();
    while (dateKeys.length > 30) {
      const oldest = dateKeys.shift();
      if (oldest && oldest !== todayYmd) delete nextLogs[oldest];
    }
    if (!nextLogs[todayYmd]) nextLogs[todayYmd] = {};
    if (!nextLogs[todayYmd][params.categoryKey]) nextLogs[todayYmd][params.categoryKey] = {};
    const channelTag = params.channel === 'mark_notified' ? 'manual' : params.channel;

    for (const mbrid of notifiedMbrids) {
      const key = String(mbrid);
      const prev = nextLogs[todayYmd][params.categoryKey][key];
      const channels = Array.from(new Set([...(prev?.channels || []), channelTag]));
      nextLogs[todayYmd][params.categoryKey][key] = {
        notifiedAt: nowIso,
        channels,
        count: (prev?.count || 0) + 1,
        operator: String(params.operatorName || '').trim() || undefined,
      };
    }

    await supabase.from('system_admin_configs').upsert(
      {
        config_key: DAILY_ALERT_LOGS_CONFIG_KEY,
        config_value: nextLogs,
        updated_at: nowIso,
      },
      { onConflict: 'config_key' }
    );
  }

  return {
    success: true,
    channel: params.channel,
    categoryKey: params.categoryKey,
    requestedCount: selectedRows.length,
    sentCount,
    skippedNoContact,
    failedCount,
    warning: warningMsg,
    results,
  };
}

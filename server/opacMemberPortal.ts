import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as webpushModule from 'web-push';

const webpush: typeof webpushModule = (webpushModule as any).default || webpushModule;
import { formatFullCallNumber } from '../src/utils/callNumber';
import { handleEbookAction } from './ebookService';
import { getAdminUnreadChatSummary, handlePrivateChatAction } from './privateChatService';
import {
  buildUnifiedMemberOverdueHistory,
  ensureLostBookProcessingFeeForMember,
} from './fineBillingSyncService';
import {
  clearAdminNotificationsInStore,
  clearMemberNotificationsInStore,
  getMemberPushSubscriptions,
  insertAdminReserveAlert,
  insertMemberBroadcastEvent,
  insertMemberNotificationEvent,
  loadAdminNotificationData,
  loadMemberNotificationContext,
  markMemberNotificationsReadInStore,
  pruneExpiredNotificationsInDb,
  saveMemberPushSubscriptions,
  updateAdminNotificationsReadInStore,
} from './highVolumeLogsStore';
import { dispatchLinePushForMemberNotification } from './lineOaService';

export interface MemberSessionPayload {
  sub: string;
  mbrid: number;
  barcode: string;
  fullName: string;
  role: 'member';
  jti: string;
  iat: number;
  exp: number;
}

export interface MemberHistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
}

export interface MemberLoginHistoryEntry {
  id: string;
  at: string;
  detail: string;
}

interface MemberProfileExtra {
  loginHistory?: MemberLoginHistoryEntry[];
  editHistory?: MemberHistoryEntry[];
}

export interface SafeMemberProfile {
  mbrid: number;
  barcode_nmbr: string;
  username: string;
  pre_name: string;
  first_name: string;
  last_name: string;
  nickname: string;
  fullName: string;
  classification: number;
  classifyDescription: string;
  class_name: string;
  degree: string;
  academy: string;
  email: string;
  home_phone: string;
  address: string;
  image_url: string;
  is_active: string;
  create_dt: string;
  last_activity_dt: string;
  expdate: string;
  expired_dt: string;
}

export interface OpacPortalDeps {
  supabase: SupabaseClient;
  signPayload: (payload: Record<string, any>) => string;
  verifyRawBearer: (req: any) => Record<string, any> | null;
  verifyAdminBearer?: (req: any) => Record<string, any> | null;
  timingSafeStringEqual: (a: string, b: string) => boolean;
  revokedTokenIds: Set<string>;
  onBookRenewed?: (payload: {
    bookId: string;
    dueDate: string;
    renewalCount: number;
    updatedAt: string;
  }) => void;
  onChatUpdated?: (payload: {
    conversationId: string;
    mbrid: number;
    senderRole: 'member' | 'admin';
    updatedAt: string;
  }) => void;
}

const MEMBER_TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const EMPTY_MD5 = 'd41d8cd98f00b204e9800998ecf8427e';
const MEMBER_PROFILES_CONFIG_KEY = 'member_profiles_audit';
const MEMBER_NOTIFICATIONS_CONFIG_KEY = 'member_notifications_store';
const ADMIN_NOTIFICATIONS_CONFIG_KEY = 'admin_notifications_store';
const MAX_AVATAR_DATA_URL_LENGTH = 350_000;
const MIN_MEMBER_PASSWORD_LENGTH = 4;

interface StoredAdminReserveAlert {
  id: string;
  type: 'self_reserve';
  holdid: number;
  bibid: number;
  copyid: number;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_class: string;
  book_id: string;
  book_title: string;
  book_barcode: string;
  call_number: string;
  storage_location: string;
  library_branch: string;
  book_status: string;
  is_on_shelf: boolean;
  reserved_at: string;
  expires_at: string;
  created_at: string;
  acknowledged?: boolean;
  acknowledged_by?: string;
  acknowledged_at?: string;
}

interface AdminNotificationStore {
  reserveAlerts?: StoredAdminReserveAlert[];
  readIds?: string[];
  acknowledgedHoldIds?: number[];
  dismissedIds?: string[];
  dismissedHoldIds?: number[];
}

// Short-lived cache for lightweight OPAC holds summary to minimize Supabase Egress
let cachedHoldsSummary: { ts: number; holds: any[]; holdMaxDays: number } | null = null;
const HOLDS_SUMMARY_TTL_MS = 15_000;

export type MemberNotificationType =
  | 'due_soon'
  | 'overdue'
  | 'overdue_14'
  | 'renewed'
  | 'renewal_limit_3'
  | 'checkout'
  | 'reserve'
  | 'cancel_reserve'
  | 'return'
  | 'pickup_ready'
  | 'membership_expiry'
  | 'fine_notice'
  | 'admin_broadcast'
  | 'chat_reply';

export interface MemberNotificationItem {
  id: string;
  type: MemberNotificationType;
  severity: 'info' | 'success' | 'warning' | 'urgent';
  title: string;
  message: string;
  bookId?: string;
  bookTitle?: string;
  createdAt: string;
  read: boolean;
}

interface StoredMemberNotificationEvent {
  id: string;
  type: MemberNotificationType;
  severity: 'info' | 'success' | 'warning' | 'urgent';
  title: string;
  message: string;
  bookId?: string;
  bookTitle?: string;
  createdAt: string;
}

interface MemberPushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
  createdAt: string;
}

interface MemberNotificationBucket {
  events?: StoredMemberNotificationEvent[];
  readIds?: string[];
  dismissedIds?: string[];
  clearedBeforeIso?: string;
  pushSubscriptions?: MemberPushSubscriptionRecord[];
}

// Valid columns that actually exist on the Supabase `books` table
const BOOKS_SAFE_SELECT =
  'id, title, subtitle, author, isbn, barcode, accession_no, call_number, ddc, publication_year, category, resource_type, cover_image, status, library_branch, storage_location, updated_at';
// Lightweight projection for notification checks (omits cover_image to minimize Supabase Egress)
const BOOKS_LITE_SELECT =
  'id, title, author, barcode, accession_no, call_number, ddc, publication_year, category, resource_type, status, storage_location, updated_at';

function getBangkokTodayYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || String(new Date().getFullYear());
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function normalizeDateToYmd(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    let yr = parseInt(isoMatch[1], 10);
    if (yr >= 2400) yr -= 543;
    const mo = String(parseInt(isoMatch[2], 10)).padStart(2, '0');
    const dy = String(parseInt(isoMatch[3], 10)).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    let yr = parseInt(dmyMatch[3], 10);
    if (yr >= 2400) yr -= 543;
    const mo = String(parseInt(dmyMatch[2], 10)).padStart(2, '0');
    const dy = String(parseInt(dmyMatch[1], 10)).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd}T00:00:00Z`).getTime();
  const b = new Date(`${toYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

interface OpacLibraryCalendarData {
  settingsRow: any | null;
  calRows: any[];
  holidaysConfig: any[];
  adminLibSettings: any | null;
}

async function fetchOpacLibraryCalendar(
  supabase: any,
  prefetched?: {
    settingsRow?: any | null;
    holidaysConfig?: any[];
    adminLibSettings?: any | null;
  }
): Promise<OpacLibraryCalendarData> {
  const needSettings = prefetched?.settingsRow === undefined;
  const needConfigs = prefetched?.holidaysConfig === undefined || prefetched?.adminLibSettings === undefined;
  const [setRes, calRes, cfgRes] = await Promise.all([
    needSettings
      ? supabase
          .from('settings')
          .select('*')
          .limit(1)
          .then((r: any) => r, () => ({ data: [] as any[] }))
      : Promise.resolve({ data: prefetched?.settingsRow ? [prefetched.settingsRow] : [] }),
    supabase
      .from('library_calendar')
      .select('create_dt, skip_fine, branch')
      .then((r: any) => r, () => ({ data: [] as any[] })),
    needConfigs
      ? supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['holidays', 'library_settings'])
          .then((r: any) => r, () => ({ data: [] as any[] }))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  let holidaysConfig = Array.isArray(prefetched?.holidaysConfig) ? prefetched!.holidaysConfig : [];
  let adminLibSettings = prefetched?.adminLibSettings ?? null;
  for (const row of cfgRes.data || []) {
    if (row.config_key === 'holidays' && Array.isArray(row.config_value)) {
      holidaysConfig = row.config_value;
    } else if (row.config_key === 'library_settings' && row.config_value && typeof row.config_value === 'object') {
      adminLibSettings = row.config_value;
    }
  }
  const settingsRow = Array.isArray(setRes.data) && setRes.data.length > 0 ? setRes.data[0] : null;
  const calRows = Array.isArray(calRes.data) ? calRes.data : [];
  return { settingsRow, calRows, holidaysConfig, adminLibSettings };
}

function countOpacOverdueFineDays(
  dueYmd: string,
  todayYmd: string,
  cal: OpacLibraryCalendarData | null | undefined,
  libraryBranch?: string | null
): number {
  if (!dueYmd || !todayYmd || todayYmd <= dueYmd) return 0;
  if (!cal) return Math.max(0, diffDaysYmd(dueYmd, todayYmd));

  const bookBranch = String(libraryBranch || '').trim();
  const fineHolidaySet = new Set<string>();

  for (const h of cal.calRows || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = normalizeDateToYmd(h?.create_dt);
    if (!ymd) continue;
    if (h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }
  for (const h of cal.holidaysConfig || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = normalizeDateToYmd(h?.date || h?.create_dt);
    if (!ymd) continue;
    if (h?.skipFine !== false && h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }

  const closedWeekdays = new Set<number>();
  const adminLibSettings = cal.adminLibSettings;
  const settingsRow = cal.settingsRow;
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

  let overdueDays = 0;
  const cursor = new Date(`${dueYmd}T00:00:00Z`);
  const end = new Date(`${todayYmd}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) return 0;
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  let safety = 0;
  while (cursor <= end && safety < 3650) {
    const curYmd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    const skipThisDay = useHolidayForFine && (fineHolidaySet.has(curYmd) || closedWeekdays.has(dow));
    if (!skipThisDay) overdueDays += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return overdueDays;
}

function addDaysToYmd(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return getBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, days));
  return dt.toISOString().slice(0, 10);
}

function shiftDaysYmd(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return getBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function toDbDatetimeString(isoOrDate?: string | null): string {
  const fmtBangkok = (dt: Date): string => {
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
    const hour = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
  };
  if (!isoOrDate) return fmtBangkok(new Date());
  const s = String(isoOrDate).trim();
  if (!s) return fmtBangkok(new Date());
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00:00`;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)) {
    return s.slice(0, 19).replace('T', ' ');
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return fmtBangkok(d);
  return s.slice(0, 19).replace('T', ' ');
}

function formatAccessionNo(val: unknown): string {
  const raw = String(val || '').trim();
  if (!raw || raw === '-') return '';
  if (/^\d+$/.test(raw) && raw.length < 10) {
    return raw.padStart(10, '0');
  }
  if (/^b\d+$/i.test(raw)) {
    return raw.slice(1).padStart(10, '0');
  }
  return raw;
}

function hashStringToPositiveInt(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

function resolveBookNumericIds(book: any): { bibid: number; copyid: number } {
  const accRaw = formatAccessionNo(book?.accession_no) || String(book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = 0;
  if (digits.length > 0 && digits.length <= 8) {
    copyid = parseInt(digits, 10);
  }
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = hashStringToPositiveInt(String(book?.id || accRaw || Date.now()));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid)
    .trim()
    .toLowerCase();
  const bibid = book?.isbn || book?.title ? hashStringToPositiveInt(bibKey) : copyid;
  return { bibid, copyid };
}

function computeCopyNoByBookId(books: any[]): Map<string, number> {
  const groups = new Map<string, any[]>();
  for (const b of books || []) {
    const cleanIsbn = String(b?.isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
    const cleanTitle = String(b?.title || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();
    const key =
      cleanIsbn.length >= 10
        ? `isbn:${cleanIsbn}`
        : cleanTitle.length >= 3
          ? `title:${cleanTitle}`
          : `id:${String(b?.id || '')}`;
    const list = groups.get(key) || [];
    list.push(b);
    groups.set(key, list);
  }

  const parseAccNum = (b: any) => {
    const m = String(b?.accession_no || b?.barcode || '').match(/\d+/);
    return m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
  };

  const result = new Map<string, number>();
  for (const list of groups.values()) {
    list.sort((a, b) => {
      const n1 = parseAccNum(a);
      const n2 = parseAccNum(b);
      if (n1 !== n2) return n1 - n2;
      return String(a?.id || '').localeCompare(String(b?.id || ''));
    });
    list.forEach((b, idx) => {
      if (b?.id !== undefined && b?.id !== null) {
        result.set(String(b.id), idx + 1);
      }
    });
  }
  return result;
}

function isCheckedOutStatus(status: unknown, statuses: any[]): boolean {
  const s = String(status || '').trim().toLowerCase();
  if (!s) return false;
  if (
    s === 'out' ||
    s === 'checked_out' ||
    s === 'borrowed' ||
    s === 'ยืมออก' ||
    s === 'ถูกยืม' ||
    s === 'ถูกยืมออก' ||
    s.includes('ยืมออก') ||
    s.includes('ถูกยืม')
  ) {
    return true;
  }
  for (const st of statuses || []) {
    const code = String(st?.code || '').trim().toLowerCase();
    const desc = String(st?.description || '').trim().toLowerCase();
    if (code === 'out' && (s === desc || s === code)) return true;
  }
  return false;
}

function applyCopyMetadata(book: any, copyMetadata: Record<string, any>): any {
  if (!book || !copyMetadata) return book;
  const rawAcc = String(book.accession_no || book.barcode || '').trim();
  const acc = formatAccessionNo(rawAcc);
  const meta =
    copyMetadata[book.id] ||
    (rawAcc ? copyMetadata[`acc_${rawAcc}`] : undefined) ||
    (acc ? copyMetadata[`acc_${acc}`] : undefined);
  if (!meta || typeof meta !== 'object') return book;
  return {
    ...book,
    due_date: book.due_date ? book.due_date : meta.due_date || '',
    checkout_date: book.checkout_date ? book.checkout_date : meta.checkout_date || '',
    borrower_name: book.borrower_name ? book.borrower_name : meta.borrower_name || '',
    borrower_id: book.borrower_id ? book.borrower_id : meta.borrower_id || '',
    max_hold_count:
      book.max_hold_count !== undefined && book.max_hold_count !== null
        ? Number(book.max_hold_count)
        : meta.max_hold_count !== undefined && meta.max_hold_count !== null
          ? Number(meta.max_hold_count)
          : 4,
    renewal_count:
      book.renewal_count !== undefined && book.renewal_count !== null
        ? Number(book.renewal_count)
        : Number(meta.renewal_count ?? 0),
    fine_per_day:
      book.fine_per_day !== undefined && book.fine_per_day !== null
        ? Number(book.fine_per_day)
        : meta.fine_per_day !== undefined && meta.fine_per_day !== null
          ? Number(meta.fine_per_day)
          : null,
  };
}

function buildFullName(row: any): string {
  const pre = row?.pre_name && row.pre_name !== 'ไม่ระบุ' ? String(row.pre_name).trim() : '';
  const first = String(row?.first_name || '').trim();
  const last = String(row?.last_name || '').trim();
  return `${pre}${first} ${last}`.trim() || String(row?.barcode_nmbr || `สมาชิก #${row?.mbrid || ''}`);
}

function toSafeMemberProfile(row: any, classifyMap?: Map<number, string>): SafeMemberProfile {
  const classification = Number(row?.classification || 1);
  const expRaw = String(row?.expdate || row?.expired_dt || '').trim();
  return {
    mbrid: Number(row?.mbrid || 0),
    barcode_nmbr: String(row?.barcode_nmbr || '').trim(),
    username: String(row?.username || row?.barcode_nmbr || '').trim(),
    pre_name: String(row?.pre_name || '').trim(),
    first_name: String(row?.first_name || '').trim(),
    last_name: String(row?.last_name || '').trim(),
    nickname: String(row?.nickname || '').trim(),
    fullName: buildFullName(row),
    classification,
    classifyDescription:
      String(row?.class || '').trim() ||
      classifyMap?.get(classification) ||
      (classification === 1 ? 'นักเรียน/นักศึกษา' : 'สมาชิกห้องสมุด'),
    class_name: String(row?.class || '').trim(),
    degree: String(row?.degree || '').trim(),
    academy: String(row?.academy || '').trim(),
    email: String(row?.email || '').trim(),
    home_phone: String(row?.home_phone || '').trim(),
    address: String(row?.address || '').trim(),
    image_url: String(row?.image_url || '').trim(),
    is_active: String(row?.is_active || 'Y').trim().toUpperCase(),
    create_dt: String(row?.create_dt || '').trim(),
    last_activity_dt: String(row?.last_activity_dt || '').trim(),
    expdate: expRaw,
    expired_dt: expRaw,
  };
}

function classifyReaderGroupServer(rawDegree?: string | null, rawClass?: string | null): string {
  const deg = String(rawDegree || '').trim();
  const cls = String(rawClass || '').trim();
  const combined = `${deg} ${cls}`.trim();
  if (!deg || deg === '-') {
    if (/ศิษย์เก่า|ลาออก/.test(cls)) return cls;
    if (/นักศึกษา/.test(cls)) return 'นักศึกษา';
    if (/จบการศึกษา/.test(cls)) return 'จบการศึกษา';
    return 'บุคลากร';
  }

  if (/ศิษย์เก่า|ลาออก/.test(deg)) return deg;
  if (/นักศึกษา/.test(deg)) return deg;
  if (/จบการศึกษา/.test(deg)) return deg;

  const primaryMatch = deg.match(/ประถม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (primaryMatch) return `ประถมศึกษาปีที่ ${primaryMatch[1]}`;
  const shortPrimaryMatch = deg.match(/^ป\.?\s*(\d+)/);
  if (shortPrimaryMatch) return `ประถมศึกษาปีที่ ${shortPrimaryMatch[1]}`;

  const secondaryMatch = deg.match(/มัธยม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (secondaryMatch) return `มัธยมศึกษาปีที่ ${secondaryMatch[1]}`;
  const shortSecondaryMatch = deg.match(/^ม\.?\s*(\d+)/);
  if (shortSecondaryMatch) return `มัธยมศึกษาปีที่ ${shortSecondaryMatch[1]}`;

  const kinderMatch = deg.match(/อนุบาล(?:ปีที่)?\s*(\d+)/);
  if (kinderMatch) return `อนุบาลปีที่ ${kinderMatch[1]}`;
  const shortKinderMatch = deg.match(/^อ\.?\s*(\d+)/);
  if (shortKinderMatch) return `อนุบาลปีที่ ${shortKinderMatch[1]}`;
  if (/เตรียมอนุบาล/.test(deg)) return 'เตรียมอนุบาล';

  const vocMatch = deg.match(/(ปวช\.?|ปวส\.?)\s*(\d+)/);
  if (vocMatch) return `${vocMatch[1].replace(/\.?$/, '.')} ${vocMatch[2]}`;

  if (/ศิษย์เก่า|ลาออก/.test(combined)) return deg;
  if (/นักศึกษา/.test(combined)) return 'นักศึกษา';
  if (/จบการศึกษา/.test(combined)) return 'จบการศึกษา';

  return 'บุคลากร';
}

async function fetchPagedTableLite(
  supabase: SupabaseClient,
  table: string,
  selectCols: string,
  applyFilter?: (q: any) => any,
  maxPages = 10
): Promise<any[]> {
  const pageSize = 1000;
  const rows: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    try {
      let query: any = supabase.from(table).select(selectCols).range(page * pageSize, (page + 1) * pageSize - 1);
      if (applyFilter) query = applyFilter(query);
      const { data, error } = await query;
      if (error || !Array.isArray(data) || data.length === 0) break;
      rows.push(...data);
      if (data.length < pageSize) break;
    } catch {
      break;
    }
  }
  return rows;
}

async function computeMemberReaderStats(params: {
  supabase: SupabaseClient;
  memberRow: any;
  memberBarcode: string;
  currentPhysicalBorrowsFloor: number;
  classifyMap: Map<number, string>;
  ebookRegistryFallback?: any[];
  readingLogsConfigFallback?: any[];
}): Promise<{
  overallReaderRank: number | null;
  overallReadersTotal: number;
  gradeReaderRank: number | null;
  gradeReadersTotal: number;
  readerGradeGroup: string;
  readingLogsCount: number;
}> {
  const {
    supabase,
    memberRow,
    memberBarcode,
    currentPhysicalBorrowsFloor,
    classifyMap,
    ebookRegistryFallback = [],
    readingLogsConfigFallback = [],
  } = params;

  const currentMbrid = Number(memberRow?.mbrid || 0);
  const currentGradeGroup = classifyReaderGroupServer(
    memberRow?.degree || memberRow?.academy || memberRow?.workplace,
    memberRow?.class || classifyMap.get(Number(memberRow?.classification || 1))
  );

  const [allMembers, allBorrowHist, dbEbookLoans, dbReadingLogsRes] = await Promise.all([
    fetchPagedTableLite(supabase, 'member', 'mbrid, degree, academy, workplace, class, classification', undefined, 10),
    fetchPagedTableLite(
      supabase,
      'biblio_status_hist',
      'mbrid, status_cd',
      (q) => q.in('status_cd', ['out', 'rnw', 'OUT', 'RNW']),
      12
    ),
    fetchPagedTableLite(supabase, 'ebook_loans', 'id, mbrid', undefined, 6),
    supabase
      .from('reading_logs')
      .select('id, mbrid')
      .eq('mbrid', currentMbrid)
      .limit(500)
      .then((r) => (Array.isArray(r?.data) ? r.data : []), () => [] as any[]),
  ]);

  const groupByMbrid = new Map<number, string>();
  for (const m of allMembers) {
    const id = Number(m?.mbrid || 0);
    if (!id) continue;
    groupByMbrid.set(
      id,
      classifyReaderGroupServer(
        m?.degree || m?.academy || m?.workplace,
        m?.class || classifyMap.get(Number(m?.classification || 1))
      )
    );
  }
  if (currentMbrid > 0) {
    groupByMbrid.set(currentMbrid, currentGradeGroup);
  }

  const borrowCountByMbrid = new Map<number, number>();
  for (const h of allBorrowHist) {
    const id = Number(h?.mbrid || 0);
    if (!id) continue;
    borrowCountByMbrid.set(id, (borrowCountByMbrid.get(id) || 0) + 1);
  }

  const seenEbookLoanIds = new Set<string>();
  let currentMemberEbookCount = 0;
  const countEbookRow = (row: any) => {
    const id = Number(row?.mbrid || 0);
    if (!id) return;
    const loanKey = String(row?.id || '').trim();
    if (loanKey) {
      if (seenEbookLoanIds.has(loanKey)) return;
      seenEbookLoanIds.add(loanKey);
    }
    borrowCountByMbrid.set(id, (borrowCountByMbrid.get(id) || 0) + 1);
    if (id === currentMbrid) currentMemberEbookCount += 1;
  };
  for (const row of dbEbookLoans) countEbookRow(row);
  if (Array.isArray(ebookRegistryFallback)) {
    for (const row of ebookRegistryFallback) countEbookRow(row);
  }

  if (currentMbrid > 0) {
    const floorTotal = Math.max(0, currentPhysicalBorrowsFloor) + currentMemberEbookCount;
    if (floorTotal > (borrowCountByMbrid.get(currentMbrid) || 0)) {
      borrowCountByMbrid.set(currentMbrid, floorTotal);
    }
  }

  const allScores: Array<{ mbrid: number; count: number; group: string }> = [];
  for (const [mbrid, count] of borrowCountByMbrid.entries()) {
    if (count <= 0) continue;
    allScores.push({
      mbrid,
      count,
      group: groupByMbrid.get(mbrid) || 'บุคลากร',
    });
  }

  const myCount = borrowCountByMbrid.get(currentMbrid) || 0;
  const overallReadersTotal = allScores.length;
  const overallReaderRank =
    myCount > 0 ? 1 + allScores.filter((s) => s.count > myCount).length : null;

  const sameGradeScores = allScores.filter((s) => s.group === currentGradeGroup);
  const gradeReadersTotal = sameGradeScores.length;
  const gradeReaderRank =
    myCount > 0 ? 1 + sameGradeScores.filter((s) => s.count > myCount).length : null;

  // Reading logs count (optional DB table + optional system_admin_configs array)
  const seenReadingIds = new Set<string>();
  const barLower = String(memberBarcode || '').trim().toLowerCase();
  for (const r of dbReadingLogsRes) {
    seenReadingIds.add(String(r?.id || `db_${seenReadingIds.size}`));
  }
  if (Array.isArray(readingLogsConfigFallback)) {
    for (const r of readingLogsConfigFallback) {
      if (!r) continue;
      const matches =
        Number(r.mbrid || 0) === currentMbrid ||
        (Boolean(barLower) && String(r.barcode || r.member_barcode || '').trim().toLowerCase() === barLower);
      if (!matches) continue;
      seenReadingIds.add(String(r.id || `cfg_${seenReadingIds.size}`));
    }
  }

  return {
    overallReaderRank,
    overallReadersTotal,
    gradeReaderRank,
    gradeReadersTotal,
    readerGradeGroup: currentGradeGroup,
    readingLogsCount: seenReadingIds.size,
  };
}

function hashMemberPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptMemberPassword(password: string, salt: string, expectedHashHex: string): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function verifyMemberPassword(
  rawPassword: string,
  memberRow: any,
  timingSafeStringEqual: (a: string, b: string) => boolean
): boolean {
  if (!rawPassword) return false;
  const stored = String(memberRow?.password || '').trim();
  const barcode = String(memberRow?.barcode_nmbr || '').trim();
  const mbridStr = String(memberRow?.mbrid || '').trim();

  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    return verifyScryptMemberPassword(rawPassword, parts[1], parts[2]);
  }

  if (stored && stored.toLowerCase() !== EMPTY_MD5) {
    if (/^[a-f0-9]{32}$/i.test(stored)) {
      const md5Hex = crypto.createHash('md5').update(rawPassword).digest('hex');
      if (timingSafeStringEqual(md5Hex.toLowerCase(), stored.toLowerCase())) {
        return true;
      }
      return false;
    }
    return timingSafeStringEqual(rawPassword, stored);
  }

  if (barcode && timingSafeStringEqual(rawPassword, barcode)) return true;
  if (mbridStr && timingSafeStringEqual(rawPassword, mbridStr)) return true;
  return false;
}

function validateMemberAvatarInput(raw: unknown): { valid: boolean; value: string; error?: string } {
  const str = String(raw ?? '').trim();
  if (!str) return { valid: true, value: '' };

  if (/^preset:av_(0[1-9]|[12][0-9]|30)$/.test(str)) {
    return { valid: true, value: str };
  }

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    if (str.length > MAX_AVATAR_DATA_URL_LENGTH) {
      return {
        valid: false,
        value: '',
        error: 'ขนาดไฟล์รูปประจำตัวใหญ่เกินไป กรุณาเลือกรูปภาพที่มีขนาดเล็กลง (ไม่เกิน 250 KB)',
      };
    }
    return { valid: true, value: str };
  }

  try {
    const parsed = new URL(str);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && str.length <= 1024) {
      return { valid: true, value: parsed.toString() };
    }
  } catch {
    // invalid URL
  }

  return {
    valid: false,
    value: '',
    error: 'รูปแบบรูปประจำตัวไม่ถูกต้อง รองรับเฉพาะรูปภาพ PNG, JPG, WebP หรือรูปประจำตัวมาตรฐานในระบบ',
  };
}

function verifyMemberSession(req: any, deps: OpacPortalDeps): MemberSessionPayload | null {
  const parsed = deps.verifyRawBearer(req);
  if (!parsed) return null;
  if (parsed.role !== 'member') return null;
  if (typeof parsed.mbrid !== 'number' || parsed.mbrid <= 0) return null;
  if (!parsed.jti || deps.revokedTokenIds.has(String(parsed.jti))) return null;
  if (typeof parsed.exp !== 'number' || Math.floor(Date.now() / 1000) >= parsed.exp) return null;
  return parsed as MemberSessionPayload;
}

function verifyStaffSession(
  req: any,
  deps: OpacPortalDeps
): { ok: true; sub: string; role: string; fullName: string } | { ok: false; status: 401 | 403 } {
  const parsed = deps.verifyRawBearer(req);
  if (!parsed) return { ok: false, status: 401 };
  if (!parsed.jti || deps.revokedTokenIds.has(String(parsed.jti))) return { ok: false, status: 401 };
  if (typeof parsed.exp !== 'number' || Math.floor(Date.now() / 1000) >= parsed.exp) return { ok: false, status: 401 };
  if (parsed.role !== 'admin' && parsed.role !== 'librarian') return { ok: false, status: 403 };
  return {
    ok: true,
    sub: String(parsed.sub || 'staff'),
    role: String(parsed.role),
    fullName: String(parsed.fullName || parsed.sub || 'เจ้าหน้าที่ห้องสมุด'),
  };
}

function interpolateBackOfficeTemplate(templateText: string, vars: Record<string, string>): string {
  let out = String(templateText || '');
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out.replace(/\s*\n\s*/g, ' · ').trim().slice(0, 420);
}

async function loadMemberAuditStore(
  supabase: SupabaseClient
): Promise<Record<string, MemberProfileExtra>> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', MEMBER_PROFILES_CONFIG_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value as Record<string, MemberProfileExtra>;
    }
  } catch {
    // Ignore
  }
  return {};
}

async function saveMemberAuditStore(
  supabase: SupabaseClient,
  store: Record<string, MemberProfileExtra>
): Promise<void> {
  try {
    await supabase.from('system_admin_configs').upsert(
      [
        {
          config_key: MEMBER_PROFILES_CONFIG_KEY,
          config_value: store,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'config_key' }
    );
  } catch {
    // Non-fatal
  }
}

let cachedDbVapidConfig: { publicKey: string; privateKey: string; subject: string } | null = null;
const WEB_PUSH_VAPID_CONFIG_KEY = 'web_push_vapid_keys';
const ADMIN_PUSH_SUBS_CONFIG_KEY = 'admin_push_subscriptions';

function getServerVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim();
  if (publicKey && privateKey) return { publicKey, privateKey, subject };
  return cachedDbVapidConfig;
}

async function getOrCreateServerVapidConfig(
  supabase: SupabaseClient
): Promise<{ publicKey: string; privateKey: string; subject: string } | null> {
  const existing = getServerVapidConfig();
  if (existing) return existing;
  try {
    const { data } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', WEB_PUSH_VAPID_CONFIG_KEY)
      .maybeSingle();
    const val = data?.config_value as any;
    if (val && typeof val.publicKey === 'string' && typeof val.privateKey === 'string' && val.publicKey && val.privateKey) {
      cachedDbVapidConfig = {
        publicKey: val.publicKey.trim(),
        privateKey: val.privateKey.trim(),
        subject: String(val.subject || process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim(),
      };
      return cachedDbVapidConfig;
    }
    if (typeof webpush.generateVAPIDKeys === 'function') {
      const keys = webpush.generateVAPIDKeys();
      const generated = {
        publicKey: String(keys.publicKey || '').trim(),
        privateKey: String(keys.privateKey || '').trim(),
        subject: String(process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim(),
      };
      if (generated.publicKey && generated.privateKey) {
        cachedDbVapidConfig = generated;
        await supabase.from('system_admin_configs').upsert(
          [{ config_key: WEB_PUSH_VAPID_CONFIG_KEY, config_value: generated, updated_at: new Date().toISOString() }],
          { onConflict: 'config_key' }
        );
        return cachedDbVapidConfig;
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function loadAdminPushSubscriptions(supabase: SupabaseClient): Promise<MemberPushSubscriptionRecord[]> {
  try {
    const { data } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', ADMIN_PUSH_SUBS_CONFIG_KEY)
      .maybeSingle();
    const raw = data?.config_value;
    if (Array.isArray(raw)) {
      return raw.filter((s: any) => s && typeof s.endpoint === 'string' && s.keys?.p256dh && s.keys?.auth);
    }
  } catch {
    // ignore
  }
  return [];
}

async function saveAdminPushSubscriptions(
  supabase: SupabaseClient,
  subs: MemberPushSubscriptionRecord[]
): Promise<void> {
  try {
    await supabase.from('system_admin_configs').upsert(
      [
        {
          config_key: ADMIN_PUSH_SUBS_CONFIG_KEY,
          config_value: subs.slice(0, 30),
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'config_key' }
    );
  } catch {
    // ignore
  }
}

function isSafePushEndpointUrl(rawUrl: unknown): string | null {
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 1024) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^127\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^0\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function loadAdminNotificationStore(
  supabase: SupabaseClient
): Promise<AdminNotificationStore> {
  return (await loadAdminNotificationData(supabase, 500)) as AdminNotificationStore;
}

async function recordAdminSelfReserveAlert(
  supabase: SupabaseClient,
  alert: Omit<StoredAdminReserveAlert, 'id' | 'type' | 'created_at'>
): Promise<void> {
  try {
    const nextAlert: StoredAdminReserveAlert = {
      ...alert,
      id: `admin_res_${alert.holdid || Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'self_reserve',
      created_at: new Date().toISOString(),
    };
    await insertAdminReserveAlert(supabase, nextAlert);
    const adminSubs = await loadAdminPushSubscriptions(supabase);
    if (adminSubs.length > 0) {
      const expired = await dispatchWebPushToSubscriptions(
        adminSubs,
        {
          title: 'สมาชิกจองหนังสือใหม่จากหน้าบ้าน OPAC',
          body: `${alert.member_name} จอง "${alert.book_title}" (${alert.is_on_shelf ? 'หนังสืออยู่บนชั้น - รอหยิบเก็บ' : 'จองคิวรอส่งคืน'})`,
          tag: nextAlert.id,
          url: '/',
        },
        supabase
      );
      if (expired.length > 0) {
        const expSet = new Set(expired);
        await saveAdminPushSubscriptions(
          supabase,
          adminSubs.filter((s) => !expSet.has(s.endpoint))
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

async function dispatchWebPushToSubscriptions(
  subscriptions: MemberPushSubscriptionRecord[],
  payload: { title: string; body: string; tag: string; url?: string },
  supabase?: SupabaseClient
): Promise<string[]> {
  const vapid = supabase ? await getOrCreateServerVapidConfig(supabase) : getServerVapidConfig();
  if (!vapid || !Array.isArray(subscriptions) || subscriptions.length === 0) return [];
  const expiredEndpoints: string[] = [];
  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  } catch {
    return [];
  }

  const bodyStr = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || '/opac',
  });

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const safeEndpoint = isSafePushEndpointUrl(sub?.endpoint);
      if (!safeEndpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return;
      try {
        await webpush.sendNotification(
          {
            endpoint: safeEndpoint,
            keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
          },
          bodyStr,
          { TTL: 86400 }
        );
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0);
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(safeEndpoint);
        }
      }
    })
  );

  return expiredEndpoints;
}

export async function recordMemberNotification(
  supabase: SupabaseClient,
  params: {
    mbrid: number;
    type: MemberNotificationType;
    severity?: 'info' | 'success' | 'warning' | 'urgent';
    title: string;
    message: string;
    bookId?: string;
    bookTitle?: string;
    skipLinePush?: boolean;
  }
): Promise<void> {
  if (!params.mbrid || params.mbrid <= 0) return;
  try {
    const nowIso = new Date().toISOString();
    const id = `evt_${params.type}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const entry: StoredMemberNotificationEvent = {
      id,
      type: params.type,
      severity: params.severity || 'info',
      title: String(params.title || '').slice(0, 140),
      message: String(params.message || '').slice(0, 400),
      bookId: params.bookId ? String(params.bookId) : undefined,
      bookTitle: params.bookTitle ? String(params.bookTitle).slice(0, 180) : undefined,
      createdAt: nowIso,
    };

    await Promise.all([
      insertMemberNotificationEvent(supabase, params.mbrid, entry, (subs) =>
        dispatchWebPushToSubscriptions(
          subs,
          {
            title: entry.title,
            body: entry.message,
            tag: id,
            url: '/opac',
          },
          supabase
        )
      ),
      dispatchLinePushForMemberNotification(supabase, {
        mbrid: params.mbrid,
        type: params.type,
        title: entry.title,
        message: entry.message,
        skipLinePush: params.skipLinePush,
      }),
    ]);
    invalidateMemberNotificationsCache(params.mbrid);
  } catch {
    // Non-fatal
  }
}

function formatThaiShortYmd(ymd?: string | null): string {
  const s = String(ymd || '').trim();
  if (!s) return '-';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  const thMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const dy = parseInt(m[3], 10);
  const beYr = yr < 2400 ? yr + 543 : yr;
  return `${dy} ${thMonths[Math.max(0, Math.min(11, mo - 1))]} ${beYr}`;
}

const PAGED_BOOKS_CACHE_TTL_MS = 180_000;
const pagedBooksCache = new Map<string, { ts: number; rows: any[] }>();
const pagedBooksInFlight = new Map<string, Promise<any[]>>();

const NOTIFICATIONS_CACHE_TTL_MS = 30_000;
let adminNotificationsCache: { ts: number; payload: any } | null = null;
const memberNotificationsCache = new Map<number, { ts: number; payload: any }>();
let lastNotifPruneAt = 0;

function invalidateAdminNotificationsCache(): void {
  adminNotificationsCache = null;
}

function invalidateMemberNotificationsCache(mbrid?: number): void {
  if (typeof mbrid === 'number' && mbrid > 0) {
    memberNotificationsCache.delete(mbrid);
  } else {
    memberNotificationsCache.clear();
  }
}

const OPAC_ANALYTICS_RAW_TTL_MS = 300_000;
let expressOpacAnalyticsCache: { ts: number; data: any } | null = null;
let expressOpacAnalyticsInFlight: Promise<any> | null = null;

async function fetchPagedBooks(supabase: SupabaseClient, selectCols: string): Promise<any[]> {
  const now = Date.now();
  const cached = pagedBooksCache.get(selectCols);
  if (cached && now - cached.ts < PAGED_BOOKS_CACHE_TTL_MS) {
    return cached.rows;
  }
  const existing = pagedBooksInFlight.get(selectCols);
  if (existing) {
    return existing;
  }
  const task = (async () => {
    const all: any[] = [];
    const pageSize = 1000;
    for (let from = 0; from < 25000; from += pageSize) {
      const { data, error } = await supabase
        .from('books')
        .select(selectCols)
        .range(from, from + pageSize - 1);
      if (error || !Array.isArray(data) || data.length === 0) break;
      all.push(...data);
      if (data.length < pageSize) break;
    }
    pagedBooksCache.set(selectCols, { ts: Date.now(), rows: all });
    return all;
  })().finally(() => {
    pagedBooksInFlight.delete(selectCols);
  });
  pagedBooksInFlight.set(selectCols, task);
  return task;
}

function resolvePrivilegeForLoan(
  memberClassification: number,
  book: any,
  privRows: any[],
  matRows: any[],
  colRows: any[]
): {
  renewalLimit: number;
  loanDays: number;
  dailyFineRate: number;
  resourceType: string;
  materialCd: number;
  maxReservations: number;
} {
  const resourceType = String(book?.resource_type || 'หนังสือทั่วไป').trim();
  const lowerRes = resourceType.toLowerCase();

  let matchedMat = (matRows || []).find(
    (m) => String(m?.description || '').trim().toLowerCase() === lowerRes
  );
  if (!matchedMat) {
    matchedMat = (matRows || []).find((m) => {
      const desc = String(m?.description || '').trim().toLowerCase();
      return desc.length > 0 && (lowerRes.includes(desc) || desc.includes(lowerRes));
    });
  }
  const matCd = Number(matchedMat?.code || 2);

  const matchedPriv =
    (privRows || []).find(
      (p) => Number(p?.classification) === memberClassification && Number(p?.material_cd) === matCd
    ) ||
    (privRows || []).find((p) => Number(p?.classification) === memberClassification) ||
    (privRows || [])[0];

  const matchedCol = (colRows || []).find(
    (c) =>
      String(c?.description || '').trim().toLowerCase() ===
      String(book?.category || '').trim().toLowerCase()
  );

  const renewalLimit =
    matchedPriv && matchedPriv.renewal_limit !== undefined && matchedPriv.renewal_limit !== null
      ? Number(matchedPriv.renewal_limit)
      : 3;
  const maxReservations =
    matchedPriv &&
    (matchedPriv.max_reservations !== undefined && matchedPriv.max_reservations !== null
      ? Number(matchedPriv.max_reservations)
      : matchedPriv.maxReservations !== undefined && matchedPriv.maxReservations !== null
        ? Number(matchedPriv.maxReservations)
        : 3);
  const privLoanDays = matchedPriv?.loan_days ?? matchedPriv?.days_due_back;
  const privFineRate = matchedPriv?.fine_per_day ?? matchedPriv?.daily_late_fee;
  const loanDays =
    privLoanDays !== undefined && privLoanDays !== null
      ? Math.max(1, Number(privLoanDays))
      : matchedCol?.days_due_back
        ? Math.max(1, Number(matchedCol.days_due_back))
        : 7;
  const dailyFineRate =
    book?.fine_per_day !== undefined && book?.fine_per_day !== null && Number(book.fine_per_day) >= 0
      ? Number(book.fine_per_day)
      : privFineRate !== undefined && privFineRate !== null
        ? Number(privFineRate)
        : matchedCol?.daily_late_fee !== undefined && matchedCol?.daily_late_fee !== null
          ? Number(matchedCol.daily_late_fee)
          : 1;

  return {
    renewalLimit,
    loanDays,
    dailyFineRate,
    resourceType,
    materialCd: matCd,
    maxReservations: Number.isFinite(maxReservations) ? Math.max(0, maxReservations) : 3,
  };
}

function isLoanBelongingToMember(book: any, member: SafeMemberProfile): boolean {
  const mbridStr = String(member.mbrid);
  const barLower = member.barcode_nmbr.toLowerCase();
  const fullNoPre = `${member.first_name} ${member.last_name}`.trim().toLowerCase();
  const fullWithPre = `${member.pre_name && member.pre_name !== 'ไม่ระบุ' ? member.pre_name : ''}${member.first_name} ${member.last_name}`
    .trim()
    .toLowerCase();

  const bid = String(book?.borrower_id || '').trim().toLowerCase();
  const bname = String(book?.borrower_name || '').trim().toLowerCase();

  if (bid && (bid === mbridStr || (barLower && bid === barLower))) {
    return true;
  }
  if (!bid && bname && (bname === fullNoPre || bname === fullWithPre)) {
    return true;
  }
  return false;
}

async function findMemberByIdentifier(
  supabase: SupabaseClient,
  identifier: string
): Promise<any | null> {
  const clean = String(identifier || '').trim();
  if (!clean) return null;

  const queries: Array<PromiseLike<any>> = [
    supabase.from('member').select('*').ilike('barcode_nmbr', clean).limit(1),
    supabase.from('member').select('*').ilike('email', clean).limit(1),
  ];

  if (/^\d+$/.test(clean)) {
    const numId = parseInt(clean, 10);
    if (!Number.isNaN(numId) && numId > 0) {
      queries.unshift(supabase.from('member').select('*').eq('mbrid', numId).limit(1));
    }
  }

  const results = await Promise.all(queries);
  for (const res of results) {
    if (!res?.error && Array.isArray(res?.data) && res.data.length > 0) {
      return res.data[0];
    }
  }

  try {
    const uRes = await supabase.from('member').select('*').ilike('username', clean).limit(1);
    if (!uRes.error && Array.isArray(uRes.data) && uRes.data.length > 0) {
      return uRes.data[0];
    }
  } catch {
    // Column optional
  }

  return null;
}

function extractBarcodeFromText(text: string): string {
  const m = String(text || '').match(/barcode\s*=\s*([A-Za-z0-9_-]+)/i);
  return m ? m[1].trim() : '';
}

function extractOverdueDaysFromText(text: string): number {
  const m = String(text || '').match(/เกินกำหนด\s*(\d+)\s*วัน/i);
  if (m) return parseInt(m[1], 10) || 0;
  const mEn = String(text || '').match(/overdue\s*(\d+)\s*day/i);
  return mEn ? parseInt(mEn[1], 10) || 0 : 0;
}

function extractTitleHintFromAccountDesc(desc: string): string {
  const clean = String(desc || '').trim();
  const lostMatch = clean.match(/แจ้งหนังสือ(?:หาย|ชำรุด)\s*:\s*([^(]+)/i);
  if (lostMatch && lostMatch[1]) return lostMatch[1].trim();
  return '';
}

export async function handleOpacMemberAndAnalyticsAction(
  cleanAction: string,
  req: any,
  res: any,
  deps: OpacPortalDeps
): Promise<boolean> {
  const method = String(req.method || 'GET').toUpperCase();
  const { supabase } = deps;

  // ==========================================================================
  // 0. E-Book Cataloging Metadata, Member Self-Borrowing & Protected Reader
  // ==========================================================================
  if (cleanAction.startsWith('ebook-')) {
    const handledEbook = await handleEbookAction(cleanAction, req, res, {
      supabase,
      verifyAdmin: (r) => {
        if (deps.verifyAdminBearer && deps.verifyAdminBearer(r)) return true;
        return verifyStaffSession(r, deps).ok;
      },
      verifyMember: (r) => {
        const m = verifyMemberSession(r, deps);
        if (!m) return null;
        return { mbrid: m.mbrid, barcode: m.barcode, fullName: m.fullName };
      },
    });
    if (handledEbook) return true;
  }

  // ==========================================================================
  // 0b. Private Chat between Admin and OPAC Members
  // ==========================================================================
  if (cleanAction.startsWith('chat-')) {
    const handledChat = await handlePrivateChatAction(cleanAction, req, res, {
      supabase,
      verifyMemberSession: (r) => {
        const m = verifyMemberSession(r, deps);
        if (!m) return null;
        return { mbrid: m.mbrid, barcode_nmbr: m.barcode, fullName: m.fullName };
      },
      verifyAdminBearer: (r) => {
        if (deps.verifyAdminBearer) {
          const verified = deps.verifyAdminBearer(r);
          if (verified) return verified as any;
        }
        const staff = verifyStaffSession(r, deps);
        return staff.ok ? ({ sub: staff.sub || 'admin', fullName: staff.fullName || staff.sub || 'เจ้าหน้าที่', role: staff.role || 'admin' } as any) : null;
      },
      recordMemberNotification: async (sb, mbrid, entry) => {
        if (!sb) return;
        await recordMemberNotification(sb, {
          mbrid,
          type: (entry.type as MemberNotificationType) || 'chat_reply',
          severity: 'info',
          title: entry.title,
          message: entry.body,
          bookId: entry.bookId,
          bookTitle: entry.bookTitle,
        });
      },
      onChatUpdated: deps.onChatUpdated,
    });
    if (handledChat) return true;
  }

  // ==========================================================================
  // 1. POST /api/auth/admin/member-login
  // ==========================================================================
  if (cleanAction === 'member-login' && method === 'POST') {
    try {
      const identifier = String(req.body?.identifier || req.body?.barcode || req.body?.username || '').trim();
      const password = String(req.body?.password || '');

      if (!identifier || !password) {
        res.status(400).json({
          success: false,
          error: 'กรุณากรอกรหัสสมาชิก (Barcode/รหัสนักเรียน) และรหัสผ่านให้ครบถ้วน',
        });
        return true;
      }

      if (identifier.length > 120 || password.length > 128) {
        res.status(400).json({ success: false, error: 'ข้อมูลเข้าสู่ระบบไม่ถูกต้อง' });
        return true;
      }

      const memberRow = await findMemberByIdentifier(supabase, identifier);
      if (!memberRow) {
        res.status(401).json({
          success: false,
          error: 'รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง',
        });
        return true;
      }

      if (String(memberRow.is_active || 'Y').trim().toUpperCase() === 'N') {
        res.status(403).json({
          success: false,
          error: 'บัญชีสมาชิกนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อบรรณารักษ์',
        });
        return true;
      }

      const validPassword = verifyMemberPassword(password, memberRow, deps.timingSafeStringEqual);
      if (!validPassword) {
        res.status(401).json({
          success: false,
          error: 'รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง',
        });
        return true;
      }

      const [clsRes, auditStore] = await Promise.all([
        supabase.from('mbr_classify_dm').select('code, description'),
        loadMemberAuditStore(supabase),
      ]);
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) {
        classifyMap.set(Number(c.code), String(c.description || ''));
      }

      const safeMember = toSafeMemberProfile(memberRow, classifyMap);
      const nowIso = new Date().toISOString();
      const nowSec = Math.floor(Date.now() / 1000);
      const exp = nowSec + MEMBER_TOKEN_TTL_SECONDS;
      const payload: MemberSessionPayload = {
        sub: safeMember.barcode_nmbr || `member_${safeMember.mbrid}`,
        mbrid: safeMember.mbrid,
        barcode: safeMember.barcode_nmbr,
        fullName: safeMember.fullName,
        role: 'member',
        jti: crypto.randomBytes(16).toString('hex'),
        iat: nowSec,
        exp,
      };
      const token = deps.signPayload(payload);

      // Update last_activity_dt & append login history non-fatally
      const mKey = String(safeMember.mbrid);
      const existingExtra = auditStore[mKey] || {};
      const nextLoginHistory: MemberLoginHistoryEntry[] = [
        {
          id: `mlogin_${Date.now()}`,
          at: nowIso,
          detail: `เข้าสู่ระบบหน้าบ้าน OPAC (${safeMember.classifyDescription})`,
        },
        ...(Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : []),
      ].slice(0, 40);

      await Promise.allSettled([
        supabase
          .from('member')
          .update({ last_activity_dt: toDbDatetimeString(nowIso) })
          .eq('mbrid', safeMember.mbrid),
        saveMemberAuditStore(supabase, {
          ...auditStore,
          [mKey]: { ...existingExtra, loginHistory: nextLoginHistory },
        }),
      ]);

      res.json({
        success: true,
        token,
        expiresAt: exp * 1000,
        member: safeMember,
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบสมาชิก กรุณาลองใหม่อีกครั้ง',
      });
      return true;
    }
  }

  // ==========================================================================
  // 2. GET /api/auth/admin/member-status
  // ==========================================================================
  if (cleanAction === 'member-status' && method === 'GET') {
    try {
      const session = verifyMemberSession(req, deps);
      if (!session) {
        res.json({ success: true, authenticated: false, member: null });
        return true;
      }

      const [memberRes, clsRes] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
      ]);

      if (memberRes.error || !memberRes.data) {
        res.json({ success: true, authenticated: false, member: null });
        return true;
      }

      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) {
        classifyMap.set(Number(c.code), String(c.description || ''));
      }

      res.json({
        success: true,
        authenticated: true,
        member: toSafeMemberProfile(memberRes.data, classifyMap),
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบสถานะสมาชิกได้' });
      return true;
    }
  }

  // ==========================================================================
  // 3. POST /api/auth/admin/member-logout
  // ==========================================================================
  if (cleanAction === 'member-logout' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (session?.jti) {
      deps.revokedTokenIds.add(session.jti);
    }
    res.json({ success: true });
    return true;
  }

  // ==========================================================================
  // 3b. GET /api/auth/admin/member-profile (Strictly scoped to session.mbrid)
  // ==========================================================================
  if (cleanAction === 'member-profile' && method === 'GET') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนดูข้อมูลโปรไฟล์' });
      return true;
    }
    try {
      const [memberRes, clsRes, auditStore] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
        loadMemberAuditStore(supabase),
      ]);
      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
        return true;
      }
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) {
        classifyMap.set(Number(c.code), String(c.description || ''));
      }
      const safeMember = toSafeMemberProfile(memberRes.data, classifyMap);
      const extra = auditStore[String(safeMember.mbrid)] || {};

      res.json({
        success: true,
        profile: {
          ...safeMember,
          loginHistory: Array.isArray(extra.loginHistory) ? extra.loginHistory : [],
          editHistory: Array.isArray(extra.editHistory) ? extra.editHistory : [],
        },
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลโปรไฟล์สมาชิกได้' });
      return true;
    }
  }

  // ==========================================================================
  // 3c. PUT /api/auth/admin/member-profile (Updates Supabase `member` table + audit history)
  // ==========================================================================
  if (cleanAction === 'member-profile' && method === 'PUT') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนแก้ไขข้อมูลส่วนตัว' });
      return true;
    }

    const preName = String(req.body?.pre_name ?? '').trim();
    const firstName = String(req.body?.first_name ?? '').trim();
    const lastName = String(req.body?.last_name ?? '').trim();
    const nickname = String(req.body?.nickname ?? '').trim();
    const homePhone = String(req.body?.home_phone ?? '').trim();
    const email = String(req.body?.email ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const avatarCheck = validateMemberAvatarInput(req.body?.image_url);
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (!firstName || firstName.length > 100) {
      res.status(400).json({ success: false, error: 'กรุณาระบุชื่อจริง (1–100 ตัวอักษร)' });
      return true;
    }
    if (lastName.length > 100 || preName.length > 40 || nickname.length > 60) {
      res.status(400).json({ success: false, error: 'ความยาวชื่อหรือชื่อเล่นเกินกำหนด' });
      return true;
    }
    if (homePhone.length > 40) {
      res.status(400).json({ success: false, error: 'เบอร์โทรศัพท์ยาวเกินกำหนด' });
      return true;
    }
    if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      res.status(400).json({ success: false, error: 'รูปแบบอีเมลไม่ถูกต้อง' });
      return true;
    }
    if (address.length > 500) {
      res.status(400).json({ success: false, error: 'ที่อยู่ต้องไม่เกิน 500 ตัวอักษร' });
      return true;
    }
    if (!avatarCheck.valid) {
      res.status(400).json({ success: false, error: avatarCheck.error });
      return true;
    }
    if (newPassword || confirmPassword) {
      if (newPassword.length < MIN_MEMBER_PASSWORD_LENGTH || newPassword.length > 128) {
        res.status(400).json({
          success: false,
          error: `กรุณากำหนดรหัสผ่านใหม่อย่างน้อย ${MIN_MEMBER_PASSWORD_LENGTH} ตัวอักษร`,
        });
        return true;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ success: false, error: 'รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน' });
        return true;
      }
    }

    try {
      const [memberRes, clsRes, auditStore] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
        loadMemberAuditStore(supabase),
      ]);
      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิก' });
        return true;
      }

      const prevRow = memberRes.data;
      const changedFields: string[] = [];
      if (String(prevRow.pre_name || '').trim() !== preName) changedFields.push('คำนำหน้า');
      if (String(prevRow.first_name || '').trim() !== firstName || String(prevRow.last_name || '').trim() !== lastName) {
        changedFields.push('ชื่อ-นามสกุล');
      }
      if (String(prevRow.nickname || '').trim() !== nickname) changedFields.push('ชื่อเล่น');
      if (String(prevRow.home_phone || '').trim() !== homePhone) changedFields.push('เบอร์โทร');
      if (String(prevRow.email || '').trim() !== email) changedFields.push('อีเมล');
      if (String(prevRow.address || '').trim() !== address) changedFields.push('ที่อยู่');
      if (String(prevRow.image_url || '').trim() !== avatarCheck.value) changedFields.push('รูปประจำตัว');
      if (newPassword) changedFields.push('รหัสผ่าน');

      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        pre_name: preName,
        first_name: firstName,
        last_name: lastName,
        nickname,
        home_phone: homePhone,
        email,
        address,
        image_url: avatarCheck.value,
        last_change_dt: toDbDatetimeString(nowIso),
      };

      if (newPassword) {
        updatePayload.password = hashMemberPasswordScrypt(newPassword);
      }

      let { error: updErr } = await supabase
        .from('member')
        .update(updatePayload)
        .eq('mbrid', session.mbrid);

      // Graceful fallback if legacy `member.password` column is VARCHAR(32/64) and rejects scrypt$ length
      if (updErr && newPassword && (updErr.code === '22001' || String(updErr.message || '').toLowerCase().includes('too long'))) {
        updatePayload.password = crypto.createHash('md5').update(newPassword).digest('hex');
        const retry = await supabase
          .from('member')
          .update(updatePayload)
          .eq('mbrid', session.mbrid);
        updErr = retry.error;
      }

      if (updErr) {
        res.status(500).json({
          success: false,
          error: 'ไม่สามารถบันทึกข้อมูลส่วนตัวลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง',
        });
        return true;
      }

      const { data: updatedRow } = await supabase
        .from('member')
        .select('*')
        .eq('mbrid', session.mbrid)
        .maybeSingle();

      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) {
        classifyMap.set(Number(c.code), String(c.description || ''));
      }
      const safeMember = toSafeMemberProfile(updatedRow || { ...prevRow, ...updatePayload }, classifyMap);

      const mKey = String(safeMember.mbrid);
      const existingExtra = auditStore[mKey] || {};
      const nextEditHistory: MemberHistoryEntry[] = [
        {
          id: `medit_${Date.now()}`,
          at: nowIso,
          action: newPassword ? 'แก้ไขข้อมูลส่วนตัวและรหัสผ่าน' : 'แก้ไขข้อมูลส่วนตัว',
          summary:
            changedFields.length > 0
              ? `อัปเดต ${changedFields.join(', ')}`
              : 'บันทึกข้อมูลโปรไฟล์ส่วนตัว',
        },
        ...(Array.isArray(existingExtra.editHistory) ? existingExtra.editHistory : []),
      ].slice(0, 50);

      await saveMemberAuditStore(supabase, {
        ...auditStore,
        [mKey]: { ...existingExtra, editHistory: nextEditHistory },
      });

      res.json({
        success: true,
        passwordChanged: Boolean(newPassword),
        profile: {
          ...safeMember,
          loginHistory: Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : [],
          editHistory: nextEditHistory,
        },
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลโปรไฟล์สมาชิก',
      });
      return true;
    }
  }

  // ==========================================================================
  // 4. GET /api/auth/admin/member-library (strictly scoped to session.mbrid)
  // ==========================================================================
  if (cleanAction === 'member-library' && method === 'GET') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนเข้าดูข้อมูลห้องสมุดของฉัน',
      });
      return true;
    }

    try {
      const [
        memberRes,
        clsRes,
        matRes,
        privRes,
        colRes,
        configsRes,
        settingsRes,
        holdsRes,
        histRes,
        accRes,
        booksRaw,
      ] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
        supabase.from('material_type_dm').select('code, description'),
        supabase.from('checkout_privs').select('*'),
        supabase.from('collection_dm').select('*'),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', [
            'copy_metadata',
            'library_attendance_logs',
            'computer_usage_logs',
            'biblio_statuses',
            'library_settings',
            'holidays',
            'acq_billing_pos_data',
            'finance_report_settings',
            'ebook_loans_registry',
            'member_reading_logs',
          ]),
        supabase
          .from('settings')
          .select('*')
          .limit(1)
          .then((r) => r, () => ({ data: [] as any[] })),
        supabase
          .from('biblio_hold')
          .select('bibid, copyid, holdid, hold_begin_dt, mbrid')
          .order('hold_begin_dt', { ascending: true })
          .order('holdid', { ascending: true }),
        supabase
          .from('biblio_status_hist')
          .select('bibid, copyid, status_cd, status_begin_dt, due_back_dt, mbrid, renewal_count')
          .eq('mbrid', session.mbrid)
          .order('status_begin_dt', { ascending: false })
          .limit(300),
        supabase
          .from('member_account')
          .select('transid, mbrid, create_dt, transaction_type_cd, amount, description')
          .eq('mbrid', session.mbrid)
          .order('transid', { ascending: true })
          .limit(200),
        fetchPagedBooks(supabase, BOOKS_SAFE_SELECT),
      ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิกนี้ในระบบ' });
        return true;
      }

      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) {
        classifyMap.set(Number(c.code), String(c.description || ''));
      }
      const member = toSafeMemberProfile(memberRes.data, classifyMap);
      const isSuspended = member.is_active === 'N';

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) {
        configMap[row.config_key] = row.config_value;
      }
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? configMap.copy_metadata
          : {};
      const biblioStatuses: any[] = Array.isArray(configMap.biblio_statuses)
        ? configMap.biblio_statuses
        : [];

      // Index books by copyid (10-digit hash + raw numeric fallback), bibid, barcode, accession_no
      const copyNoMap = computeCopyNoByBookId(booksRaw);
      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const bookByBarcode = new Map<string, any>();
      const enrichedBooks = booksRaw.map((b) => {
        const mergedRaw = applyCopyMetadata(b, copyMetadata);
        const formattedAcc = formatAccessionNo(mergedRaw.accession_no);
        const copyNo = copyNoMap.get(String(mergedRaw.id)) || 1;
        const fullCallNumber = formatFullCallNumber(mergedRaw, copyNo);
        const merged = {
          ...mergedRaw,
          accession_no: formattedAcc || String(mergedRaw.accession_no || '').trim(),
          barcode: formattedAcc || String(mergedRaw.barcode || '').trim(),
          copy_no: copyNo,
          call_number: fullCallNumber || String(mergedRaw.call_number || '').trim(),
        };
        const ids = resolveBookNumericIds(merged);
        if (!bookByCopyId.has(ids.copyid)) bookByCopyId.set(ids.copyid, merged);
        // Also index hashed book.id & legacy short numeric accession so every hold/history row resolves
        const hashedId = hashStringToPositiveInt(String(merged.id || ''));
        if (!bookByCopyId.has(hashedId)) bookByCopyId.set(hashedId, merged);
        const rawAccDigits = String(b.accession_no || b.barcode || '').replace(/\D/g, '');
        if (rawAccDigits.length > 0 && rawAccDigits.length <= 8) {
          const shortCopyId = parseInt(rawAccDigits, 10);
          if (shortCopyId > 0 && !bookByCopyId.has(shortCopyId)) {
            bookByCopyId.set(shortCopyId, merged);
          }
        }
        if (!bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, merged);
        const barRaw = String(merged.barcode || '').trim().toLowerCase();
        const accRaw = String(merged.accession_no || '').trim().toLowerCase();
        if (barRaw) {
          bookByBarcode.set(barRaw, merged);
          bookByBarcode.set(barRaw.replace(/^0+/, ''), merged);
        }
        if (accRaw) {
          bookByBarcode.set(accRaw, merged);
          bookByBarcode.set(accRaw.replace(/^0+/, ''), merged);
        }
        return { book: merged, ids };
      });

      const allHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const todayYmd = getBangkokTodayYmd();

      // 1. Active Loans from Supabase books + copy_metadata overlay (with biblio_status_hist self-healing fallback)
      const latestHistByCopyId = new Map<number, any>();
      for (const h of histRes.data || []) {
        const cid = Number(h.copyid);
        if (cid && !latestHistByCopyId.has(cid)) {
          latestHistByCopyId.set(cid, h);
        }
      }
      const libCalendar = await fetchOpacLibraryCalendar(supabase, {
        settingsRow: Array.isArray(settingsRes?.data) && settingsRes.data.length > 0 ? settingsRes.data[0] : null,
        holidaysConfig: Array.isArray(configMap.holidays) ? configMap.holidays : [],
        adminLibSettings: configMap.library_settings || null,
      });

      const activeLoans = enrichedBooks
        .map(({ book, ids }) => {
          if (isCheckedOutStatus(book.status, biblioStatuses) && !isLoanBelongingToMember(book, member)) {
            const hasBorrowerMeta = Boolean(String(book.borrower_id || '').trim() || String(book.borrower_name || '').trim());
            const latestHist = !hasBorrowerMeta ? latestHistByCopyId.get(ids.copyid) : null;
            const scd = String(latestHist?.status_cd || '').trim().toLowerCase();
            if (latestHist && (scd === 'out' || scd === 'rnw')) {
              return {
                book: {
                  ...book,
                  borrower_id: String(member.mbrid),
                  due_date: normalizeDateToYmd(latestHist.due_back_dt) || book.due_date || '',
                  checkout_date: normalizeDateToYmd(latestHist.status_begin_dt) || book.checkout_date || '',
                  renewal_count: Number(latestHist.renewal_count ?? book.renewal_count ?? 0),
                },
                ids,
              };
            }
          }
          return { book, ids };
        })
        .filter(
          ({ book }) =>
            isCheckedOutStatus(book.status, biblioStatuses) && isLoanBelongingToMember(book, member)
        )
        .map(({ book, ids }) => {
          const priv = resolvePrivilegeForLoan(
            member.classification,
            book,
            privRes.data || [],
            matRes.data || [],
            colRes.data || []
          );
          const dueDateYmd = normalizeDateToYmd(book.due_date) || '';
          const checkoutDateYmd = normalizeDateToYmd(book.checkout_date) || '';
          const daysRemaining = dueDateYmd ? diffDaysYmd(todayYmd, dueDateYmd) : 0;
          const overdueDays =
            dueDateYmd && todayYmd > dueDateYmd
              ? countOpacOverdueFineDays(dueDateYmd, todayYmd, libCalendar, book.library_branch)
              : 0;
          const estimatedFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          const renewalCount = Number(book.renewal_count || 0);

          const otherHolds = allHolds.filter(
            (h: any) =>
              Number(h.mbrid) !== member.mbrid &&
              (Number(h.copyid) === ids.copyid || Number(h.bibid) === ids.bibid)
          );
          const heldByOthers = otherHolds.length > 0;

          let renewBlockedReason = '';
          if (isSuspended) {
            renewBlockedReason = 'บัญชีสมาชิกถูกระงับการใช้งานชั่วคราว';
          } else if (heldByOthers) {
            renewBlockedReason = 'มีสมาชิกท่านอื่นจองต่ออยู่ ไม่สามารถยืมต่อได้';
          } else if (priv.renewalLimit <= 0) {
            renewBlockedReason = 'ประเภททรัพยากรนี้ไม่อนุญาตให้ยืมต่อ';
          } else if (renewalCount >= priv.renewalLimit) {
            renewBlockedReason = `ยืมต่อครบสิทธิ์สูงสุดแล้ว (${renewalCount}/${priv.renewalLimit} ครั้ง)`;
          }

          return {
            book_id: String(book.id),
            title: String(book.title || 'ไม่ระบุชื่อเรื่อง'),
            subtitle: String(book.subtitle || ''),
            author: String(book.author || ''),
            isbn: String(book.isbn || ''),
            call_number: String(book.call_number || ''),
            barcode: String(book.barcode || book.accession_no || ''),
            accession_no: String(book.accession_no || ''),
            category: String(book.category || 'ทั่วไป'),
            resource_type: priv.resourceType,
            cover_image: String(book.cover_image || ''),
            checkout_date: checkoutDateYmd,
            due_date: dueDateYmd,
            days_remaining: daysRemaining,
            overdue_days: overdueDays,
            daily_fine_rate: priv.dailyFineRate,
            estimated_fine: estimatedFine,
            renewal_count: renewalCount,
            renewal_limit: priv.renewalLimit,
            loan_days: priv.loanDays,
            held_by_others: heldByOthers,
            other_hold_count: otherHolds.length,
            can_renew: !renewBlockedReason,
            renew_blocked_reason: renewBlockedReason,
          };
        })
        .sort((a, b) => (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31'));

      // 2. Member's Own Reservations (enriched with cover, barcode, full call number, pickup due date & countdown)
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;
      const hldHistRows = (Array.isArray(histRes.data) ? histRes.data : []).filter(
        (hr: any) => String(hr?.status_cd || '').trim().toLowerCase() === 'hld'
      );

      const reservations = allHolds
        .filter((h: any) => Number(h.mbrid) === member.mbrid)
        .map((h: any) => {
          const bibid = Number(h.bibid || 0);
          const copyid = Number(h.copyid || 0);
          const holdid = Number(h.holdid || 0);
          const matchedBook = bookByCopyId.get(copyid) || bookByBibId.get(bibid) || null;
          const queueForCopy = allHolds.filter(
            (x: any) => Number(x.copyid) === copyid || (bibid > 0 && Number(x.bibid) === bibid)
          );
          const pos = queueForCopy.findIndex((x: any) => Number(x.holdid) === holdid);
          const checkedOutNow = Boolean(
            matchedBook && isCheckedOutStatus(matchedBook.status, biblioStatuses)
          );
          const checkoutDateYmd = checkedOutNow
            ? normalizeDateToYmd(matchedBook?.checkout_date) || ''
            : '';
          const dueDateYmd = checkedOutNow
            ? normalizeDateToYmd(matchedBook?.due_date) || ''
            : '';
          const holdBeginYmd = normalizeDateToYmd(h.hold_begin_dt) || todayYmd;
          const matchedHldHist = hldHistRows.find(
            (hr: any) => Number(hr.copyid) === copyid && Boolean(normalizeDateToYmd(hr.due_back_dt))
          );
          const pickupDueDateYmd =
            (matchedHldHist ? normalizeDateToYmd(matchedHldHist.due_back_dt) : null) ||
            (checkedOutNow && dueDateYmd
              ? addDaysToYmd(dueDateYmd, holdMaxDays)
              : addDaysToYmd(holdBeginYmd, holdMaxDays));
          const pickupDaysRemaining = pickupDueDateYmd ? diffDaysYmd(todayYmd, pickupDueDateYmd) : 0;
          const barcodeVal = matchedBook
            ? formatAccessionNo(matchedBook.accession_no) ||
              String(matchedBook.barcode || '').trim() ||
              String(matchedBook.id || '')
            : String(copyid || '');

          return {
            id: `hold_${bibid}_${copyid}_${holdid}`,
            holdid,
            bibid,
            copyid,
            book_id: matchedBook ? String(matchedBook.id) : '',
            barcode: barcodeVal,
            title: matchedBook ? String(matchedBook.title || '') : `หนังสือรหัส #${copyid}`,
            author: matchedBook ? String(matchedBook.author || '') : '',
            call_number: matchedBook ? String(matchedBook.call_number || '') : '',
            cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
            checkout_date: checkoutDateYmd,
            due_date: dueDateYmd,
            pickup_due_date: pickupDueDateYmd,
            pickup_days_remaining: pickupDaysRemaining,
            is_checked_out: checkedOutNow,
            book_status: matchedBook ? String(matchedBook.status || '').trim() : '',
            hold_begin_dt: String(h.hold_begin_dt || ''),
            queue_position: pos >= 0 ? pos + 1 : 1,
            total_in_queue: Math.max(1, queueForCopy.length),
          };
        });

      // 3. Borrowing History List — reconstruct complete loan cycles with real book titles,
      //    checkout date, due date, return date, renewal count, and total times borrowed
      const histRows = Array.isArray(histRes.data) ? histRes.data : [];
      const chronological = [...histRows].sort((a: any, b: any) =>
        String(a.status_begin_dt || '').localeCompare(String(b.status_begin_dt || ''))
      );

      interface LoanCycleRecord {
        id: string;
        book_id: string;
        bibid: number;
        copyid: number;
        title: string;
        author: string;
        call_number: string;
        barcode: string;
        cover_image: string;
        status_cd: string;
        status_label: string;
        borrowed_at: string;
        due_date: string;
        returned_at: string;
        renewal_count: number;
        borrow_times: number;
      }

      const cycles: LoanCycleRecord[] = [];
      const openCycleByCopy = new Map<number, LoanCycleRecord>();
      const borrowCountByBookKey = new Map<string, number>();

      const resolveHistBook = (row: any) =>
        bookByCopyId.get(Number(row.copyid)) || bookByBibId.get(Number(row.bibid)) || null;

      for (let i = 0; i < chronological.length; i++) {
        const row = chronological[i];
        const code = String(row.status_cd || '').trim().toLowerCase();
        const copyid = Number(row.copyid || 0);
        const bibid = Number(row.bibid || 0);
        const matchedBook = resolveHistBook(row);
        const bookKey = matchedBook ? String(matchedBook.id) : `copy_${copyid}`;
        const bookTitle = matchedBook ? String(matchedBook.title || '').trim() : `หนังสือ #${copyid}`;

        if (code === 'out') {
          const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
          borrowCountByBookKey.set(bookKey, nextBorrowNum);
          const cycle: LoanCycleRecord = {
            id: `loan_${copyid}_${row.status_begin_dt}_${i}`,
            book_id: matchedBook ? String(matchedBook.id) : '',
            bibid,
            copyid,
            title: bookTitle,
            author: matchedBook ? String(matchedBook.author || '') : '',
            call_number: matchedBook ? String(matchedBook.call_number || '') : '',
            barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
            cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
            status_cd: 'out',
            status_label: 'กำลังยืม',
            borrowed_at: String(row.status_begin_dt || ''),
            due_date: normalizeDateToYmd(row.due_back_dt) || '',
            returned_at: '',
            renewal_count: Number(row.renewal_count || 0),
            borrow_times: nextBorrowNum,
          };
          cycles.push(cycle);
          openCycleByCopy.set(copyid, cycle);
        } else if (code === 'rnw') {
          const existing = openCycleByCopy.get(copyid);
          if (existing) {
            existing.due_date = normalizeDateToYmd(row.due_back_dt) || existing.due_date;
            existing.renewal_count = Math.max(existing.renewal_count + 1, Number(row.renewal_count || 1));
            existing.status_cd = 'rnw';
            existing.status_label = 'ยืมต่อ';
          } else {
            const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
            borrowCountByBookKey.set(bookKey, nextBorrowNum);
            const cycle: LoanCycleRecord = {
              id: `rnw_${copyid}_${row.status_begin_dt}_${i}`,
              book_id: matchedBook ? String(matchedBook.id) : '',
              bibid,
              copyid,
              title: bookTitle,
              author: matchedBook ? String(matchedBook.author || '') : '',
              call_number: matchedBook ? String(matchedBook.call_number || '') : '',
              barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
              cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
              status_cd: 'rnw',
              status_label: 'ยืมต่อ',
              borrowed_at: String(row.status_begin_dt || ''),
              due_date: normalizeDateToYmd(row.due_back_dt) || '',
              returned_at: '',
              renewal_count: Math.max(1, Number(row.renewal_count || 1)),
              borrow_times: nextBorrowNum,
            };
            cycles.push(cycle);
            openCycleByCopy.set(copyid, cycle);
          }
        } else if (code === 'crt' || code === 'in' || code === 'lst') {
          const existing = openCycleByCopy.get(copyid);
          if (existing) {
            existing.returned_at = String(row.status_begin_dt || '');
            if (!existing.due_date && row.due_back_dt) {
              existing.due_date = normalizeDateToYmd(row.due_back_dt) || '';
            }
            existing.status_cd = code === 'lst' ? 'lst' : 'returned';
            existing.status_label = code === 'lst' ? 'แจ้งหาย/ชำรุด' : 'คืนแล้ว';
            openCycleByCopy.delete(copyid);
          } else if (code === 'crt' || code === 'lst') {
            // Historical return/lost entry whose initial checkout predates history
            const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
            borrowCountByBookKey.set(bookKey, nextBorrowNum);
            cycles.push({
              id: `ret_${copyid}_${row.status_begin_dt}_${i}`,
              book_id: matchedBook ? String(matchedBook.id) : '',
              bibid,
              copyid,
              title: bookTitle,
              author: matchedBook ? String(matchedBook.author || '') : '',
              call_number: matchedBook ? String(matchedBook.call_number || '') : '',
              barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
              cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
              status_cd: code === 'lst' ? 'lst' : 'returned',
              status_label: code === 'lst' ? 'แจ้งหาย/ชำรุด' : 'คืนแล้ว',
              borrowed_at: normalizeDateToYmd(row.due_back_dt)
                ? shiftDaysYmd(normalizeDateToYmd(row.due_back_dt)!, -7)
                : String(row.status_begin_dt || ''),
              due_date: normalizeDateToYmd(row.due_back_dt) || '',
              returned_at: String(row.status_begin_dt || ''),
              renewal_count: Number(row.renewal_count || 0),
              borrow_times: nextBorrowNum,
            });
          }
        }
      }

      // Ensure every currently active loan is reflected & synchronized with latest due_date / renewal_count
      for (const loan of activeLoans) {
        const matchOpen = cycles.find((c) => c.book_id === loan.book_id && !c.returned_at);
        if (matchOpen) {
          matchOpen.due_date = loan.due_date || matchOpen.due_date;
          matchOpen.renewal_count = Math.max(matchOpen.renewal_count, loan.renewal_count);
          matchOpen.status_cd = loan.renewal_count > 0 ? 'rnw' : 'out';
          matchOpen.status_label = loan.renewal_count > 0 ? 'ยืมต่อ' : 'กำลังยืม';
        } else {
          const nextBorrowNum = (borrowCountByBookKey.get(loan.book_id) || 0) + 1;
          borrowCountByBookKey.set(loan.book_id, nextBorrowNum);
          cycles.push({
            id: `active_cycle_${loan.book_id}`,
            book_id: loan.book_id,
            bibid: 0,
            copyid: 0,
            title: loan.title,
            author: loan.author,
            call_number: loan.call_number,
            barcode: loan.barcode,
            cover_image: loan.cover_image,
            status_cd: loan.renewal_count > 0 ? 'rnw' : 'out',
            status_label: loan.renewal_count > 0 ? 'ยืมต่อ' : 'กำลังยืม',
            borrowed_at: loan.checkout_date || todayYmd,
            due_date: loan.due_date,
            returned_at: '',
            renewal_count: loan.renewal_count,
            borrow_times: nextBorrowNum,
          });
        }
      }

      // Update each cycle's borrow_times to show total borrow count for that book by this member
      const borrowingHistory = cycles
        .map((c) => {
          const key = c.book_id || `copy_${c.copyid}`;
          return {
            ...c,
            borrow_times: borrowCountByBookKey.get(key) || c.borrow_times || 1,
          };
        })
        .sort((a, b) => (b.borrowed_at || '').localeCompare(a.borrowed_at || ''));

      // System Letterhead / Document Settings (merged from system_admin_configs.library_settings & settings table)
      const settingsRow = Array.isArray(settingsRes?.data) && settingsRes.data[0] ? settingsRes.data[0] : {};
      const libCfg = configMap.library_settings && typeof configMap.library_settings === 'object' ? configMap.library_settings : {};
      const documentSettings = {
        institutionName: String(
          libCfg.institutionName || settingsRow.institution_name || 'สถาบันการศึกษาอิบนุอับบาส'
        ).trim(),
        libraryNameTh: String(
          libCfg.libraryNameTh || settingsRow.library_name || 'IAB IQRA LIBRARY'
        ).trim(),
        libraryNameEn: String(
          libCfg.libraryNameEn || settingsRow.library_name_en || ''
        ).trim(),
        taxId: String(libCfg.taxId || settingsRow.tax_id || '').trim(),
        headerLogoUrl: String(
          libCfg.headerLogoUrl || settingsRow.library_image_url || 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png'
        ).trim(),
        address: String(libCfg.address || settingsRow.library_address || '')
          .trim()
          .replace(/^ที่อยู่\s*/, ''),
        phone: String(libCfg.phone || settingsRow.library_phone || '').trim(),
        lineId: String(libCfg.lineId || settingsRow.line_id || '').trim(),
        email: String(libCfg.email || libCfg.centralEmail || settingsRow.email_settings || '').trim(),
      };

      // 4. Unified Overdue & Lost-Book Fine History (100% synced with Billing Notices & Receipts)
      let accountRows = Array.isArray(accRes.data) ? accRes.data : [];
      try {
        const procCheck = await ensureLostBookProcessingFeeForMember({
          supabase,
          mbrid: member.mbrid,
        });
        if (procCheck.insertedRows.length > 0) {
          const { data: refreshedAcc } = await supabase
            .from('member_account')
            .select('transid, mbrid, create_dt, transaction_type_cd, amount, description')
            .eq('mbrid', member.mbrid)
            .order('transid', { ascending: true })
            .limit(200);
          if (Array.isArray(refreshedAcc)) accountRows = refreshedAcc;
        }
      } catch {}

      const [finNoticesRes, finReceiptsRes] = await Promise.all([
        supabase
          .from('fin_billing_notices')
          .select('*')
          .limit(300)
          .then((r) => r, () => ({ data: [] as any[] })),
        supabase
          .from('fin_receipts')
          .select('*')
          .limit(300)
          .then((r) => r, () => ({ data: [] as any[] })),
      ]);

      const billingPosCfg =
        configMap.acq_billing_pos_data && typeof configMap.acq_billing_pos_data === 'object'
          ? configMap.acq_billing_pos_data
          : {};
      const posNoticesRaw = [
        ...(Array.isArray(finNoticesRes?.data) ? finNoticesRes.data : []),
        ...(Array.isArray(billingPosCfg.notices) ? billingPosCfg.notices : []),
      ];
      const posReceiptsRaw = [
        ...(Array.isArray(finReceiptsRes?.data) ? finReceiptsRes.data : []),
        ...(Array.isArray(billingPosCfg.receipts) ? billingPosCfg.receipts : []),
      ];
      const rawProcFeeVal = configMap.finance_report_settings?.defaultProcessingFee;
      const parsedProcFee =
        rawProcFeeVal !== undefined && rawProcFeeVal !== null && String(rawProcFeeVal).trim() !== ''
          ? Number(rawProcFeeVal)
          : NaN;
      const defaultProcFee = Number.isFinite(parsedProcFee) && parsedProcFee >= 0 ? parsedProcFee : 50;

      const unifiedFines = buildUnifiedMemberOverdueHistory({
        member,
        accountRows,
        posNoticesRaw,
        posReceiptsRaw,
        activeLoans,
        borrowingHistory,
        bookByBarcode,
        defaultProcessingFee: defaultProcFee,
      });
      const overdueHistory = unifiedFines.overdueHistory;
      const fineBalance = unifiedFines.fineBalance;

      // 5. Usage History (Attendance + Computer Usage strictly for session.mbrid / barcode)
      const [attTableRes, pcTableRes] = await Promise.all([
        supabase
          .from('library_attendance_logs')
          .select('*')
          .eq('mbrid', member.mbrid)
          .order('checked_in_at', { ascending: false })
          .limit(200)
          .then((r) => r, () => ({ data: null, error: true })),
        supabase
          .from('library_computer_usage_logs')
          .select('*')
          .eq('mbrid', member.mbrid)
          .order('started_at', { ascending: false })
          .limit(200)
          .then((r) => r, () => ({ data: null, error: true })),
      ]);

      const barLower = member.barcode_nmbr.toLowerCase();
      const matchesMemberLog = (item: any): boolean => {
        if (!item) return false;
        if (Number(item.mbrid || 0) === member.mbrid) return true;
        const itemBar = String(item.barcode || '').trim().toLowerCase();
        if (barLower && itemBar && itemBar === barLower) return true;
        return false;
      };

      const usageById = new Map<
        string,
        {
          id: string;
          type: 'attendance' | 'computer';
          timestamp: string;
          endedAt: string;
          stationId: string;
          purpose: string;
          status: string;
          durationMinutes: number | null;
        }
      >();

      const addAttendanceRow = (item: any) => {
        const ts = String(item.checkedInAt || item.checked_in_at || '').trim();
        const id = String(item.id || `att_${ts}`);
        if (!id || usageById.has(id)) return;
        usageById.set(id, {
          id,
          type: 'attendance',
          timestamp: ts,
          endedAt: '',
          stationId: '',
          purpose: String(item.purpose || 'เข้าใช้บริการห้องสมุด'),
          status: 'เช็กอินแล้ว',
          durationMinutes: null,
        });
      };

      const addComputerRow = (item: any) => {
        const started = String(item.startedAt || item.started_at || '').trim();
        const ended = String(item.endedAt || item.ended_at || '').trim();
        const id = String(item.id || `pc_${started}`);
        if (!id || usageById.has(id)) return;
        let durationMinutes: number | null = null;
        if (started && ended) {
          const diffMs = new Date(ended).getTime() - new Date(started).getTime();
          if (!Number.isNaN(diffMs) && diffMs >= 0) {
            durationMinutes = Math.max(1, Math.round(diffMs / 60_000));
          }
        }
        usageById.set(id, {
          id,
          type: 'computer',
          timestamp: started,
          endedAt: ended,
          stationId: String(item.stationId || item.station_id || 'PC'),
          purpose: String(item.purpose || 'ใช้เครื่องคอมพิวเตอร์ห้องสมุด'),
          status: String(item.status || (ended ? 'completed' : 'active')),
          durationMinutes,
        });
      };

      if (Array.isArray(attTableRes?.data)) {
        for (const r of attTableRes.data) {
          if (matchesMemberLog(r)) addAttendanceRow(r);
        }
      }
      if (Array.isArray(configMap.library_attendance_logs)) {
        for (const r of configMap.library_attendance_logs) {
          if (matchesMemberLog(r)) addAttendanceRow(r);
        }
      }

      if (Array.isArray(pcTableRes?.data)) {
        for (const r of pcTableRes.data) {
          if (matchesMemberLog(r)) addComputerRow(r);
        }
      }
      if (Array.isArray(configMap.computer_usage_logs)) {
        for (const r of configMap.computer_usage_logs) {
          if (matchesMemberLog(r)) addComputerRow(r);
        }
      }

      const usageHistory = Array.from(usageById.values()).sort((a, b) =>
        (b.timestamp || '').localeCompare(a.timestamp || '')
      );
      const attendanceCheckinCount = usageHistory.filter((u) => u.type === 'attendance').length;
      const computerUsageCount = usageHistory.filter((u) => u.type === 'computer').length;

      const readerStats = await computeMemberReaderStats({
        supabase,
        memberRow: memberRes.data,
        memberBarcode: member.barcode_nmbr,
        currentPhysicalBorrowsFloor: borrowingHistory.length,
        classifyMap,
        ebookRegistryFallback: Array.isArray(configMap.ebook_loans_registry) ? configMap.ebook_loans_registry : [],
        readingLogsConfigFallback: Array.isArray(configMap.member_reading_logs) ? configMap.member_reading_logs : [],
      });

      res.json({
        success: true,
        member,
        documentSettings,
        activeLoans,
        reservations,
        borrowingHistory,
        overdueHistory,
        usageHistory,
        summary: {
          activeLoansCount: activeLoans.length,
          overdueActiveCount: activeLoans.filter((l) => l.overdue_days > 0).length,
          totalBorrowingsCount: borrowingHistory.length,
          totalOverdueHistoryCount: overdueHistory.length,
          totalUsageCount: usageHistory.length,
          attendanceCheckinCount,
          computerUsageCount,
          reservationsCount: reservations.length,
          fineBalance: Math.max(0, fineBalance),
          overallReaderRank: readerStats.overallReaderRank,
          overallReadersTotal: readerStats.overallReadersTotal,
          gradeReaderRank: readerStats.gradeReaderRank,
          gradeReadersTotal: readerStats.gradeReadersTotal,
          readerGradeGroup: readerStats.readerGradeGroup,
          readingLogsCount: readerStats.readingLogsCount,
        },
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถโหลดข้อมูลห้องสมุดของฉันได้ กรุณาลองใหม่อีกครั้ง',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5. POST /api/auth/admin/member-renew (Member self-renewal with hold check)
  // ==========================================================================
  if (cleanAction === 'member-renew' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการยืมต่อ',
      });
      return true;
    }

    const bookId = String(req.body?.bookId || '').trim();
    if (!bookId || bookId.length > 128) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการหนังสือที่ต้องการยืมต่อ' });
      return true;
    }

    try {
      const [memberRes, bookRes, configsRes, matRes, privRes, colRes, holdsRes] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('books').select(BOOKS_SAFE_SELECT).eq('id', bookId).maybeSingle(),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'biblio_statuses']),
        supabase.from('material_type_dm').select('code, description'),
        supabase.from('checkout_privs').select('*'),
        supabase.from('collection_dm').select('*'),
        supabase.from('biblio_hold').select('bibid, copyid, holdid, mbrid'),
      ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
        return true;
      }
      const member = toSafeMemberProfile(memberRes.data);
      if (member.is_active === 'N') {
        res.status(403).json({
          success: false,
          error: 'บัญชีสมาชิกถูกระงับการใช้งานชั่วคราว ไม่สามารถยืมต่อได้',
        });
        return true;
      }

      if (bookRes.error || !bookRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลหนังสือรายการนี้' });
        return true;
      }

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) {
        configMap[row.config_key] = row.config_value;
      }
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? { ...configMap.copy_metadata }
          : {};
      const biblioStatuses: any[] = Array.isArray(configMap.biblio_statuses)
        ? configMap.biblio_statuses
        : [];

      const book = applyCopyMetadata(bookRes.data, copyMetadata);
      if (!isCheckedOutStatus(book.status, biblioStatuses) || !isLoanBelongingToMember(book, member)) {
        res.status(403).json({
          success: false,
          error: 'ไม่สามารถยืมต่อรายการนี้ได้ เนื่องจากไม่ใช่รายการที่ท่านกำลังยืมอยู่',
        });
        return true;
      }

      const ids = resolveBookNumericIds(book);
      const allHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const heldByOther = allHolds.some(
        (h: any) =>
          Number(h.mbrid) !== member.mbrid &&
          (Number(h.copyid) === ids.copyid || Number(h.bibid) === ids.bibid)
      );
      if (heldByOther) {
        res.status(400).json({
          success: false,
          error: 'ไม่สามารถยืมต่อได้ เนื่องจากหนังสือเล่มนี้มีสมาชิกท่านอื่นจองต่ออยู่',
        });
        return true;
      }

      const priv = resolvePrivilegeForLoan(
        member.classification,
        book,
        privRes.data || [],
        matRes.data || [],
        colRes.data || []
      );
      const currentRenewalCount = Number(book.renewal_count || 0);
      if (priv.renewalLimit <= 0) {
        res.status(400).json({
          success: false,
          error: 'ประเภททรัพยากรนี้ไม่อนุญาตให้ยืมต่อออนไลน์',
        });
        return true;
      }
      if (currentRenewalCount >= priv.renewalLimit) {
        res.status(400).json({
          success: false,
          error: `หนังสือเล่มนี้ยืมต่อครบสิทธิ์สูงสุดแล้ว (${currentRenewalCount}/${priv.renewalLimit} ครั้ง)`,
        });
        return true;
      }

      const todayYmd = getBangkokTodayYmd();
      const curDueYmd = normalizeDateToYmd(book.due_date) || todayYmd;
      const baseYmd = curDueYmd > todayYmd ? curDueYmd : todayYmd;
      const nextDueYmd = addDaysToYmd(baseYmd, priv.loanDays);
      const nextRenewalCount = currentRenewalCount + 1;
      const nowIso = new Date().toISOString();

      // 1. Update copy_metadata in system_admin_configs (back-office source of truth for due_date & renewal_count)
      const rawAcc = String(book.accession_no || book.barcode || '').trim();
      const cleanAcc = formatAccessionNo(rawAcc);
      const prevEntry =
        copyMetadata[book.id] ||
        (rawAcc ? copyMetadata[`acc_${rawAcc}`] : undefined) ||
        (cleanAcc ? copyMetadata[`acc_${cleanAcc}`] : {}) ||
        {};
      const nextEntry = {
        ...prevEntry,
        due_date: nextDueYmd,
        renewal_count: nextRenewalCount,
        updated_at: nowIso,
      };
      copyMetadata[book.id] = nextEntry;
      if (rawAcc) copyMetadata[`acc_${rawAcc}`] = nextEntry;
      if (cleanAcc) copyMetadata[`acc_${cleanAcc}`] = nextEntry;

      await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'copy_metadata',
          config_value: copyMetadata,
          updated_at: nowIso,
        },
        { onConflict: 'config_key' }
      );

      // 2. Touch books.updated_at in Supabase
      try {
        await supabase.from('books').update({ updated_at: nowIso }).eq('id', book.id);
      } catch {
        // Non-fatal
      }

      // 3. Record 'rnw' event in biblio_status_hist
      try {
        await supabase.from('biblio_status_hist').insert({
          bibid: ids.bibid,
          copyid: ids.copyid,
          status_cd: 'rnw',
          status_begin_dt: toDbDatetimeString(nowIso),
          due_back_dt: `${nextDueYmd} 00:00:00`,
          mbrid: member.mbrid,
          renewal_count: nextRenewalCount,
          user_id: null,
        });
      } catch {
        // Non-fatal
      }

      // 4. Update member last_activity_dt
      try {
        await supabase
          .from('member')
          .update({ last_activity_dt: toDbDatetimeString(nowIso) })
          .eq('mbrid', member.mbrid);
      } catch {
        // Non-fatal
      }

      // 5. Notify local Express server cache & WebSocket so back-office updates immediately
      if (deps.onBookRenewed) {
        try {
          deps.onBookRenewed({
            bookId: String(book.id),
            dueDate: nextDueYmd,
            renewalCount: nextRenewalCount,
            updatedAt: nowIso,
          });
        } catch {
          // Non-fatal
        }
      }

      // 6. Emit member renewal notifications (and 3x renewal limit alert when reached)
      const bookTitleStr = String(book.title || 'หนังสือห้องสมุด');
      void recordMemberNotification(supabase, {
        mbrid: member.mbrid,
        type: 'renewed',
        severity: 'success',
        title: 'แจ้งเตือนการต่ออายุหนังสือสำเร็จ',
        message: `ต่ออายุ "${bookTitleStr}" สำเร็จ (ครั้งที่ ${nextRenewalCount}/${priv.renewalLimit}) กำหนดส่งคืนใหม่วันที่ ${formatThaiShortYmd(nextDueYmd)}`,
        bookId: String(book.id),
        bookTitle: bookTitleStr,
      });
      if (nextRenewalCount >= 3) {
        void recordMemberNotification(supabase, {
          mbrid: member.mbrid,
          type: 'renewal_limit_3',
          severity: 'warning',
          title: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
          message: `หนังสือ "${bookTitleStr}" ต่ออายุครบ 3 ครั้งแล้ว กรุณานำมาส่งคืนภายในวันที่ ${formatThaiShortYmd(nextDueYmd)}`,
          bookId: String(book.id),
          bookTitle: bookTitleStr,
        });
      }

      res.json({
        success: true,
        bookId: String(book.id),
        title: String(book.title || ''),
        dueDate: nextDueYmd,
        renewalCount: nextRenewalCount,
        renewalLimit: priv.renewalLimit,
        loanDays: priv.loanDays,
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการขอยืมต่อหนังสือ กรุณาลองใหม่อีกครั้ง',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5b. POST /api/auth/admin/member-cancel-hold (Strictly scoped to session.mbrid)
  // ==========================================================================
  if (cleanAction === 'member-cancel-hold' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนยกเลิกรายการจองหนังสือ',
      });
      return true;
    }

    const holdid = Number(req.body?.holdid);
    const bibid =
      req.body?.bibid !== undefined && req.body?.bibid !== null && req.body?.bibid !== ''
        ? Number(req.body.bibid)
        : null;
    const copyid =
      req.body?.copyid !== undefined && req.body?.copyid !== null && req.body?.copyid !== ''
        ? Number(req.body.copyid)
        : null;

    if (!Number.isInteger(holdid) || holdid <= 0) {
      res.status(400).json({
        success: false,
        error: 'รหัสรายการจองไม่ถูกต้อง',
      });
      return true;
    }
    if (bibid !== null && (!Number.isInteger(bibid) || bibid < 0)) {
      res.status(400).json({ success: false, error: 'ข้อมูลรายการจองไม่ถูกต้อง' });
      return true;
    }
    if (copyid !== null && (!Number.isInteger(copyid) || copyid < 0)) {
      res.status(400).json({ success: false, error: 'ข้อมูลรายการจองไม่ถูกต้อง' });
      return true;
    }

    try {
      let findQuery = supabase
        .from('biblio_hold')
        .select('holdid, bibid, copyid, mbrid')
        .eq('holdid', holdid)
        .eq('mbrid', session.mbrid);
      if (bibid !== null && bibid > 0) findQuery = findQuery.eq('bibid', bibid);
      if (copyid !== null && copyid > 0) findQuery = findQuery.eq('copyid', copyid);

      const { data: matchedHolds, error: findErr } = await findQuery.limit(1);
      if (findErr) {
        res.status(500).json({
          success: false,
          error: 'ไม่สามารถตรวจสอบรายการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง',
        });
        return true;
      }

      const targetHold = Array.isArray(matchedHolds) && matchedHolds.length > 0 ? matchedHolds[0] : null;
      if (!targetHold) {
        res.status(404).json({
          success: false,
          error: 'ไม่พบรายการจองหนังสือนี้ในบัญชีของท่าน หรือถูกยกเลิกไปแล้ว',
        });
        return true;
      }

      const { error: delErr } = await supabase
        .from('biblio_hold')
        .delete()
        .eq('holdid', Number(targetHold.holdid))
        .eq('bibid', Number(targetHold.bibid))
        .eq('copyid', Number(targetHold.copyid))
        .eq('mbrid', session.mbrid);

      if (delErr) {
        res.status(500).json({
          success: false,
          error: 'ไม่สามารถยกเลิกการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง',
        });
        return true;
      }

      try {
        await supabase
          .from('member')
          .update({ last_activity_dt: toDbDatetimeString(new Date().toISOString()) })
          .eq('mbrid', session.mbrid);
      } catch {
        // Non-fatal
      }

      const cancelledTitle = String(req.body?.bookTitle || '').trim() || `รายการจอง #${targetHold.holdid}`;
      void recordMemberNotification(supabase, {
        mbrid: session.mbrid,
        type: 'cancel_reserve',
        severity: 'info',
        title: 'แจ้งเตือนการยกเลิกจองหนังสือ',
        message: `ท่านได้ยกเลิกการจองหนังสือ "${cancelledTitle}" เรียบร้อยแล้ว`,
        bookId: req.body?.bookId ? String(req.body.bookId) : undefined,
        bookTitle: cancelledTitle,
      });

      cachedHoldsSummary = null;
      res.json({
        success: true,
        holdid: Number(targetHold.holdid),
        bibid: Number(targetHold.bibid),
        copyid: Number(targetHold.copyid),
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการยกเลิกรายการจองหนังสือ',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5b2. POST /api/auth/admin/member-reserve (Self-reservation with full policy enforcement + admin alert)
  // ==========================================================================
  if (cleanAction === 'member-reserve' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการจองหนังสือ',
      });
      return true;
    }

    const rawCode = String(
      req.body?.bookId || req.body?.code || req.body?.barcode || req.body?.accession_no || ''
    ).trim();
    if (!rawCode) {
      res.status(400).json({ success: false, error: 'กรุณาระบุหนังสือที่ต้องการจอง' });
      return true;
    }

    try {
      const formattedAcc = formatAccessionNo(rawCode);
      const candidates = Array.from(
        new Set([rawCode, formattedAcc, rawCode.replace(/^0+/, '')].filter(Boolean))
      );

      let targetBookRaw: any = null;
      for (const col of ['id', 'accession_no', 'barcode']) {
        const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
        if (data && data.length > 0) {
          targetBookRaw = data[0];
          break;
        }
      }

      if (!targetBookRaw) {
        res.status(404).json({
          success: false,
          error: 'ไม่พบข้อมูลหนังสือรายการนี้ในฐานข้อมูลห้องสมุด',
        });
        return true;
      }

      const [memberRes, matRes, privRes, colRes, configsRes, settingsRes, allHoldsRes, booksLite] =
        await Promise.all([
          supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('material_type_dm').select('code, description'),
          supabase.from('checkout_privs').select('*'),
          supabase.from('collection_dm').select('*'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'opac_settings', 'member_privileges']),
          supabase.from('settings').select('hold_max_days').limit(1),
          supabase.from('biblio_hold').select('holdid, bibid, copyid, mbrid, hold_begin_dt'),
          fetchPagedBooks(supabase, BOOKS_LITE_SELECT),
        ]);

      const memberRow = memberRes.data;
      if (!memberRow) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิก' });
        return true;
      }
      if (String(memberRow.is_active || 'Y').trim().toUpperCase() === 'N') {
        res.status(403).json({
          success: false,
          error: 'บัญชีสมาชิกของท่านถูกระงับการใช้งาน ไม่สามารถจองหนังสือได้',
        });
        return true;
      }

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) {
        configMap[row.config_key] = row.config_value;
      }
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? configMap.copy_metadata
          : {};
      const biblioStatuses: any[] = Array.isArray(configMap.biblio_statuses)
        ? configMap.biblio_statuses
        : [];

      const targetBook = applyCopyMetadata(targetBookRaw, copyMetadata);
      const memberProfile = toSafeMemberProfile(memberRow);
      const checkedOutNow = isCheckedOutStatus(targetBook.status, biblioStatuses);

      if (checkedOutNow && isLoanBelongingToMember(targetBook, memberProfile)) {
        res.status(400).json({
          success: false,
          error: 'ท่านกำลังยืมหนังสือเล่มนี้อยู่แล้ว ไม่สามารถจองซ้ำได้',
        });
        return true;
      }

      const { bibid, copyid } = resolveBookNumericIds(targetBook);
      const allHolds = Array.isArray(allHoldsRes.data) ? allHoldsRes.data : [];

      // 1. Prevent duplicate reservation by the same member on this book/copy
      const dupHold = allHolds.find(
        (h: any) =>
          Number(h.mbrid) === session.mbrid &&
          (Number(h.copyid) === copyid || (bibid > 0 && Number(h.bibid) === bibid))
      );
      if (dupHold) {
        res.status(409).json({
          success: false,
          error: 'ท่านได้จองหนังสือเล่มนี้ไว้เรียบร้อยแล้ว',
        });
        return true;
      }

      // 2. Enforce copy-level max_hold_count (จำนวนที่จองได้สูงสุด จากหน้าแก้ไขรายการตัวเล่ม)
      const maxHoldCountRaw = Number(targetBook.max_hold_count ?? 4);
      const maxHoldCount = Number.isFinite(maxHoldCountRaw) ? Math.max(0, Math.floor(maxHoldCountRaw)) : 4;
      if (maxHoldCount <= 0) {
        res.status(400).json({
          success: false,
          error: 'ตัวเล่มนี้ไม่ได้เปิดสิทธิ์ให้จอง (จำนวนที่จองได้สูงสุด = 0)',
        });
        return true;
      }

      const activeCopyHolds = allHolds.filter(
        (h: any) => Number(h.copyid) === copyid && (bibid <= 0 || Number(h.bibid) === bibid)
      ).length;
      if (activeCopyHolds >= maxHoldCount) {
        res.status(409).json({
          success: false,
          error: `คิวจองตัวเล่มนี้เต็มแล้ว (${activeCopyHolds}/${maxHoldCount} คิว)`,
        });
        return true;
      }

      // 3. Enforce system admin member privilege: จองได้สูงสุด (เล่ม) (checkout_privs.max_reservations)
      const privRows = Array.isArray(privRes.data) && privRes.data.length > 0
        ? privRes.data
        : Array.isArray(configMap.member_privileges)
          ? configMap.member_privileges
          : [];
      const matRows = Array.isArray(matRes.data) ? matRes.data : [];
      const colRows = Array.isArray(colRes.data) ? colRes.data : [];

      const priv = resolvePrivilegeForLoan(
        memberProfile.classification,
        targetBook,
        privRows,
        matRows,
        colRows
      );

      if (priv.maxReservations <= 0) {
        res.status(400).json({
          success: false,
          error: `สิทธิ์สมาชิกประเภท "${memberProfile.classifyDescription}" ไม่อนุญาตให้จองทรัพยากรประเภท "${priv.resourceType}" (จองได้สูงสุด 0 เล่ม)`,
        });
        return true;
      }

      // Map book numeric IDs to material_cd to accurately count member's active holds of same resource type
      const copyIdToBook = new Map<number, any>();
      const bibIdToBook = new Map<number, any>();
      for (const bk of booksLite || []) {
        const ids = resolveBookNumericIds(bk);
        if (ids.copyid > 0) copyIdToBook.set(ids.copyid, bk);
        if (ids.bibid > 0 && !bibIdToBook.has(ids.bibid)) bibIdToBook.set(ids.bibid, bk);
      }

      const memberActiveHolds = allHolds.filter((h: any) => Number(h.mbrid) === session.mbrid);
      const sameTypeActiveHolds = memberActiveHolds.filter((h: any) => {
        const matchedBk =
          copyIdToBook.get(Number(h.copyid)) || bibIdToBook.get(Number(h.bibid));
        if (!matchedBk) return true;
        const holdPriv = resolvePrivilegeForLoan(
          memberProfile.classification,
          matchedBk,
          privRows,
          matRows,
          colRows
        );
        return holdPriv.materialCd === priv.materialCd;
      }).length;

      if (sameTypeActiveHolds >= priv.maxReservations) {
        res.status(409).json({
          success: false,
          error: `ท่านจองทรัพยากรประเภท "${priv.resourceType}" ครบสิทธิ์สูงสุดแล้ว (${sameTypeActiveHolds}/${priv.maxReservations} เล่ม)`,
        });
        return true;
      }

      // 4. Enforce system admin ระยะเวลาสูงสุดในการจอง (library_settings.maxReservationDays / hold_max_days)
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.maxReservationDays ??
          configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          configMap.opac_settings?.maxReservationDays ??
          7
      );
      const holdMaxDays =
        Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;

      const todayYmd = getBangkokTodayYmd();
      const dueDateYmd = checkedOutNow ? normalizeDateToYmd(targetBook.due_date) : null;
      const expiresAt =
        checkedOutNow && dueDateYmd && dueDateYmd > todayYmd
          ? addDaysToYmd(dueDateYmd, holdMaxDays)
          : addDaysToYmd(todayYmd, holdMaxDays);

      const nowIso = new Date().toISOString();
      const holdBeginDt = toDbDatetimeString(nowIso);

      const { data: insertedHold, error: holdErr } = await supabase
        .from('biblio_hold')
        .insert({
          bibid,
          copyid,
          hold_begin_dt: holdBeginDt,
          mbrid: session.mbrid,
        })
        .select('*')
        .single();

      if (holdErr || !insertedHold) {
        res.status(500).json({
          success: false,
          error: holdErr?.message || 'ไม่สามารถบันทึกรายการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง',
        });
        return true;
      }

      cachedHoldsSummary = null;

      try {
        const { error: histErr } = await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'hld',
          status_begin_dt: holdBeginDt,
          due_back_dt: `${expiresAt} 00:00:00`,
          mbrid: session.mbrid,
          renewal_count: 0,
          user_id: null,
        });
        if (histErr) console.warn('[opacMemberPortal reserve] biblio_status_hist insert warning:', histErr.message);
      } catch {
        // Non-fatal history log
      }

      try {
        await supabase
          .from('member')
          .update({ last_activity_dt: holdBeginDt })
          .eq('mbrid', session.mbrid);
      } catch {
        // Non-fatal
      }

      const isOnShelf = !checkedOutNow;
      const bookBarcode =
        formatAccessionNo(targetBook.accession_no) || String(targetBook.barcode || targetBook.id || '');
      const storageLoc = String(targetBook.storage_location || targetBook.category || '-').trim();
      const libraryBranch = String(targetBook.library_branch || 'ห้องสมุดหลัก').trim();

      // Record member notification
      void recordMemberNotification(supabase, {
        mbrid: session.mbrid,
        type: isOnShelf ? 'pickup_ready' : 'reserve',
        severity: isOnShelf ? 'success' : 'info',
        title: isOnShelf ? 'จองหนังสือสำเร็จ (แจ้งเจ้าหน้าที่เก็บหนังสือแล้ว)' : 'แจ้งเตือนการจองหนังสือสำเร็จ',
        message: isOnShelf
          ? `ท่านได้จองหนังสือ "${targetBook.title || rawCode}" (อยู่บนชั้น) เจ้าหน้าที่ได้รับแจ้งเตือนเพื่อนำหนังสือเก็บไว้ให้แล้ว กรุณามารับภายในวันที่ ${expiresAt} (ระยะเวลาจอง ${holdMaxDays} วัน)`
          : `ท่านได้ทำการจองหนังสือ "${targetBook.title || rawCode}" (คิวที่ ${activeCopyHolds + 1}/${maxHoldCount}) กำหนดรับหนังสือภายในวันที่ ${expiresAt}`,
        bookId: String(targetBook.id || rawCode),
        bookTitle: String(targetBook.title || ''),
      });

      // Record Admin Notification (so staff know immediately — especially to pull on-shelf books!)
      await recordAdminSelfReserveAlert(supabase, {
        holdid: Number(insertedHold.holdid),
        bibid: Number(insertedHold.bibid),
        copyid: Number(insertedHold.copyid),
        mbrid: session.mbrid,
        member_name: memberProfile.fullName,
        member_barcode: memberProfile.barcode_nmbr || String(session.mbrid),
        member_class: memberProfile.classifyDescription,
        book_id: String(targetBook.id || rawCode),
        book_title: String(targetBook.title || rawCode),
        book_barcode: bookBarcode,
        call_number: String(targetBook.call_number || '-'),
        storage_location: storageLoc,
        library_branch: libraryBranch,
        book_status: String(targetBook.status || (isOnShelf ? 'อยู่บนชั้น' : 'ถูกยืม')),
        is_on_shelf: isOnShelf,
        reserved_at: holdBeginDt,
        expires_at: expiresAt,
      });

      res.status(200).json({
        success: true,
        is_on_shelf: isOnShelf,
        admin_notified: true,
        hold_max_days: holdMaxDays,
        copy_hold_count: activeCopyHolds + 1,
        copy_max_hold_count: maxHoldCount,
        member_active_holds: sameTypeActiveHolds + 1,
        member_max_reservations: priv.maxReservations,
        reservation: {
          id: `hold_${insertedHold.bibid}_${insertedHold.copyid}_${insertedHold.holdid}`,
          holdid: Number(insertedHold.holdid),
          bibid: Number(insertedHold.bibid),
          copyid: Number(insertedHold.copyid),
          mbrid: session.mbrid,
          book_id: String(targetBook.id || rawCode),
          barcode: bookBarcode,
          title: String(targetBook.title || ''),
          reserved_at: holdBeginDt,
          expires_at: expiresAt,
          is_on_shelf: isOnShelf,
        },
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการจองหนังสือ กรุณาลองใหม่อีกครั้ง',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5b3. GET /api/auth/admin/opac-holds-summary (Lightweight hold counts & member quota for OPAC UI)
  // ==========================================================================
  if (cleanAction === 'opac-holds-summary' && method === 'GET') {
    try {
      const nowMs = Date.now();
      let holds: any[] = [];
      let holdMaxDays = 7;

      if (cachedHoldsSummary && nowMs - cachedHoldsSummary.ts < HOLDS_SUMMARY_TTL_MS) {
        holds = cachedHoldsSummary.holds;
        holdMaxDays = cachedHoldsSummary.holdMaxDays;
      } else {
        const [holdsRes, cfgRes, settingsRes] = await Promise.all([
          supabase.from('biblio_hold').select('holdid, bibid, copyid, mbrid, hold_begin_dt'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['library_settings', 'opac_settings']),
          supabase.from('settings').select('hold_max_days').limit(1),
        ]);
        holds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
        const cfgMap: Record<string, any> = {};
        for (const r of cfgRes.data || []) cfgMap[r.config_key] = r.config_value;
        const rawDays = Number(
          cfgMap.library_settings?.maxReservationDays ??
            cfgMap.library_settings?.holdMaxDays ??
            (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
            cfgMap.opac_settings?.maxReservationDays ??
            7
        );
        holdMaxDays = Number.isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : 7;
        cachedHoldsSummary = { ts: nowMs, holds, holdMaxDays };
      }

      const copyHoldCounts: Record<string, number> = {};
      const bibHoldCounts: Record<string, number> = {};
      for (const h of holds) {
        const bKey = String(Number(h.bibid || 0));
        const cKey = String(Number(h.copyid || 0));
        const pairKey = `${bKey}_${cKey}`;
        copyHoldCounts[pairKey] = (copyHoldCounts[pairKey] || 0) + 1;
        if (cKey !== '0') {
          copyHoldCounts[`c_${cKey}`] = (copyHoldCounts[`c_${cKey}`] || 0) + 1;
        }
        if (bKey !== '0') {
          bibHoldCounts[bKey] = (bibHoldCounts[bKey] || 0) + 1;
        }
      }

      const session = verifyMemberSession(req, deps);
      let myHolds: Array<{ holdid: number; bibid: number; copyid: number; hold_begin_dt: string }> = [];
      let memberMaxReservations: Record<string, number> = {};
      let defaultMaxReservations = 3;

      if (session) {
        myHolds = holds
          .filter((h: any) => Number(h.mbrid) === session.mbrid)
          .map((h: any) => ({
            holdid: Number(h.holdid || 0),
            bibid: Number(h.bibid || 0),
            copyid: Number(h.copyid || 0),
            hold_begin_dt: String(h.hold_begin_dt || ''),
          }));

        const [memberRes, privRes, matRes] = await Promise.all([
          supabase.from('member').select('classification').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('checkout_privs').select('*'),
          supabase.from('material_type_dm').select('code, description'),
        ]);
        const cls = Number(memberRes.data?.classification || 1);
        const matByCode = new Map<number, string>();
        for (const m of matRes.data || []) {
          matByCode.set(Number(m.code), String(m.description || '').trim().toLowerCase());
        }
        for (const p of privRes.data || []) {
          if (Number(p.classification) !== cls) continue;
          const maxR = Number(p.max_reservations ?? 3);
          const desc = matByCode.get(Number(p.material_cd));
          if (desc) memberMaxReservations[desc] = maxR;
          if (Number(p.material_cd) === 2) defaultMaxReservations = maxR;
        }
      }

      res.json({
        success: true,
        holdMaxDays,
        copyHoldCounts,
        bibHoldCounts,
        myHolds,
        memberMaxReservations,
        defaultMaxReservations,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลการจองได้' });
      return true;
    }
  }

  // ==========================================================================
  // 5b4. GET /api/auth/admin/admin-notifications (Staff Bell: Overdue 14+ days & Member Self-Reserves)
  // ==========================================================================
  if (cleanAction === 'admin-notifications' && method === 'GET') {
    const staff = verifyStaffSession(req, deps);
    if (!staff.ok) {
      res.status(staff.status).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนดูการแจ้งเตือน',
      });
      return true;
    }

    const forceRefresh = String(req.query?.force || '') === '1' || String(req.query?.force || '') === 'true';
    if (!forceRefresh && adminNotificationsCache && Date.now() - adminNotificationsCache.ts < NOTIFICATIONS_CACHE_TTL_MS) {
      res.json(adminNotificationsCache.payload);
      return true;
    }

    try {
      const [booksLite, configsRes, holdsRes, membersRes, adminStore] = await Promise.all([
        fetchPagedBooks(supabase, BOOKS_LITE_SELECT),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'holidays', 'notification_settings']),
        supabase
          .from('biblio_hold')
          .select('holdid, bibid, copyid, mbrid, hold_begin_dt, user_id')
          .order('hold_begin_dt', { ascending: false })
          .limit(200),
        supabase
          .from('member')
          .select('mbrid, barcode_nmbr, pre_name, first_name, last_name, degree, class, home_phone'),
        loadAdminNotificationStore(supabase),
      ]);

      const configMap: Record<string, any> = {};
      for (const r of configsRes.data || []) configMap[r.config_key] = r.config_value;
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? configMap.copy_metadata
          : {};
      const biblioStatuses: any[] = Array.isArray(configMap.biblio_statuses)
        ? configMap.biblio_statuses
        : [];
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.maxReservationDays ??
          configMap.library_settings?.holdMaxDays ??
          7
      );
      const holdMaxDays =
        Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;

      const notifSettingsCfg =
        configMap.notification_settings && typeof configMap.notification_settings === 'object'
          ? configMap.notification_settings
          : null;
      const resolveAdminMaxDays = (typeKey: string): number => {
        const mapVal = notifSettingsCfg?.displayDurationDaysByType?.[typeKey];
        const raw = Number(mapVal ?? notifSettingsCfg?.defaultDisplayDurationDays ?? 14);
        if (!Number.isFinite(raw) || raw < 1) return 14;
        return Math.min(365, Math.floor(raw));
      };
      const isAdminAlertExpired = (createdAtIso: string, maxDays: number): boolean => {
        const ms = Date.parse(String(createdAtIso || ''));
        if (!Number.isFinite(ms)) return false;
        return Date.now() - ms > maxDays * 86_400_000;
      };
      const adminOverdueMaxDays = resolveAdminMaxDays('admin_overdue_14plus');
      const adminReserveMaxDays = resolveAdminMaxDays('admin_self_reserve');
      const dbRetentionDays = Number(notifSettingsCfg?.databaseRetentionDays ?? 90);
      if (Date.now() - lastNotifPruneAt > 30 * 60 * 1000) {
        lastNotifPruneAt = Date.now();
        void pruneExpiredNotificationsInDb(supabase, dbRetentionDays).catch(() => {});
      }

      const todayYmd = getBangkokTodayYmd();
      const readSet = new Set<string>(Array.isArray(adminStore.readIds) ? adminStore.readIds : []);
      const ackHoldSet = new Set<number>(
        Array.isArray(adminStore.acknowledgedHoldIds) ? adminStore.acknowledgedHoldIds : []
      );
      const dismissedSet = new Set<string>(
        Array.isArray(adminStore.dismissedIds) ? adminStore.dismissedIds : []
      );
      const dismissedHoldSet = new Set<number>(
        Array.isArray(adminStore.dismissedHoldIds) ? adminStore.dismissedHoldIds : []
      );

      const memberById = new Map<number, any>();
      const memberByBarcode = new Map<string, any>();
      for (const m of membersRes.data || []) {
        if (m.mbrid) memberById.set(Number(m.mbrid), m);
        if (m.barcode_nmbr) memberByBarcode.set(String(m.barcode_nmbr).trim().toLowerCase(), m);
      }

      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const overdueItems: Array<{
        id: string;
        category: 'overdue_14plus';
        severity: 'urgent';
        book_id: string;
        book_title: string;
        book_barcode: string;
        call_number: string;
        mbrid: number;
        member_name: string;
        member_barcode: string;
        member_grade: string;
        member_phone: string;
        due_date: string;
        overdue_days: number;
        created_at: string;
        read: boolean;
      }> = [];

      const adminLibCalendar = await fetchOpacLibraryCalendar(supabase, {
        holidaysConfig: Array.isArray(configMap.holidays) ? configMap.holidays : [],
        adminLibSettings: configMap.library_settings || null,
      });

      for (const rawBk of booksLite || []) {
        const bk = applyCopyMetadata(rawBk, copyMetadata);
        const ids = resolveBookNumericIds(bk);
        if (ids.copyid > 0) bookByCopyId.set(ids.copyid, bk);
        if (ids.bibid > 0 && !bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, bk);

        if (!isCheckedOutStatus(bk.status, biblioStatuses)) continue;
        const dueYmd = normalizeDateToYmd(bk.due_date);
        if (!dueYmd) continue;
        const overdueDays =
          todayYmd > dueYmd ? countOpacOverdueFineDays(dueYmd, todayYmd, adminLibCalendar, bk.library_branch) : 0;
        if (overdueDays < 14) continue;

        const rawBorrowerId = String(bk.borrower_id || '').trim();
        const matchedMember =
          (/^\d+$/.test(rawBorrowerId) ? memberById.get(parseInt(rawBorrowerId, 10)) : undefined) ||
          (rawBorrowerId ? memberByBarcode.get(rawBorrowerId.toLowerCase()) : undefined);
        const memberName = matchedMember
          ? buildFullName(matchedMember)
          : String(bk.borrower_name || rawBorrowerId || 'ไม่ระบุชื่อสมาชิก');
        const memberBarcode = matchedMember
          ? String(matchedMember.barcode_nmbr || matchedMember.mbrid)
          : rawBorrowerId;

        const alertId = `overdue14_${bk.id}_${dueYmd}`;
        if (dismissedSet.has(alertId)) continue;
        const alertCreatedAt = `${addDaysToYmd(dueYmd, 14)}T00:00:00.000Z`;
        if (isAdminAlertExpired(alertCreatedAt, adminOverdueMaxDays)) continue;
        overdueItems.push({
          id: alertId,
          category: 'overdue_14plus',
          severity: 'urgent',
          book_id: String(bk.id || ''),
          book_title: String(bk.title || '-'),
          book_barcode: formatAccessionNo(bk.accession_no) || String(bk.barcode || bk.id || '-'),
          call_number: String(bk.call_number || '-'),
          mbrid: matchedMember ? Number(matchedMember.mbrid) : 0,
          member_name: memberName,
          member_barcode: memberBarcode,
          member_grade: String(matchedMember?.degree || bk.borrower_grade || ''),
          member_phone: String(matchedMember?.home_phone || ''),
          due_date: dueYmd,
          overdue_days: overdueDays,
          created_at: alertCreatedAt,
          read: readSet.has(alertId),
        });
      }

      overdueItems.sort((a, b) => b.overdue_days - a.overdue_days);

      // Build self-reservation alerts (combine stored alerts + live active holds)
      const activeHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const activeHoldIdSet = new Set<number>(activeHolds.map((h: any) => Number(h.holdid || 0)));
      const storedByHoldId = new Map<number, StoredAdminReserveAlert>();
      for (const a of adminStore.reserveAlerts || []) {
        if (a && Number(a.holdid) > 0) {
          storedByHoldId.set(Number(a.holdid), a);
        }
      }

      const selfReserveItems: Array<{
        id: string;
        category: 'self_reserve';
        severity: 'warning' | 'info';
        holdid: number;
        mbrid: number;
        member_name: string;
        member_barcode: string;
        member_class: string;
        book_id: string;
        book_title: string;
        book_barcode: string;
        call_number: string;
        storage_location: string;
        library_branch: string;
        is_on_shelf: boolean;
        reserved_at: string;
        expires_at: string;
        created_at: string;
        acknowledged: boolean;
        read: boolean;
      }> = [];

      const seenHoldIds = new Set<number>();

      // 1) Stored self-reserve alerts within configured display duration and NOT acknowledged/dismissed
      for (const a of adminStore.reserveAlerts || []) {
        const hid = Number(a.holdid || 0);
        if (hid > 0 && seenHoldIds.has(hid)) continue;
        const createdAtIso = a.created_at || a.reserved_at || '';
        if (isAdminAlertExpired(createdAtIso, adminReserveMaxDays)) continue;
        const isActive = hid > 0 && activeHoldIdSet.has(hid);
        const createdMs = Date.parse(createdAtIso);
        const isRecent = Number.isFinite(createdMs) && Date.now() - createdMs <= adminReserveMaxDays * 86_400_000;
        if (!isActive && !isRecent) continue;
        if (hid > 0) seenHoldIds.add(hid);

        const alertId = a.id || `admin_res_${hid}`;
        const ack = Boolean(a.acknowledged) || (hid > 0 && ackHoldSet.has(hid));
        if (ack || dismissedSet.has(alertId) || (hid > 0 && dismissedHoldSet.has(hid))) continue;

        selfReserveItems.push({
          id: alertId,
          category: 'self_reserve',
          severity: a.is_on_shelf ? 'warning' : 'info',
          holdid: hid,
          mbrid: Number(a.mbrid || 0),
          member_name: a.member_name || 'สมาชิกห้องสมุด',
          member_barcode: a.member_barcode || String(a.mbrid || ''),
          member_class: a.member_class || '',
          book_id: a.book_id || '',
          book_title: a.book_title || '-',
          book_barcode: a.book_barcode || '-',
          call_number: a.call_number || '-',
          storage_location: a.storage_location || '-',
          library_branch: a.library_branch || '',
          is_on_shelf: Boolean(a.is_on_shelf),
          reserved_at: a.reserved_at || a.created_at,
          expires_at: a.expires_at || '',
          created_at: createdAtIso,
          acknowledged: ack,
          read: ack || readSet.has(alertId),
        });
      }

      // 2) Live self-reserve rows in biblio_hold where user_id is null/0 (self-reserved via OPAC)
      for (const h of activeHolds) {
        const hid = Number(h.holdid || 0);
        if (hid <= 0 || seenHoldIds.has(hid)) continue;
        // If user_id is set and non-zero, it was placed by a staff member; self-reservations have null/0 user_id
        if (h.user_id !== null && h.user_id !== undefined && Number(h.user_id) > 0) continue;
        seenHoldIds.add(hid);

        const alertId = `admin_res_${hid}`;
        const ack = ackHoldSet.has(hid);
        if (ack || dismissedSet.has(alertId) || dismissedHoldSet.has(hid)) continue;

        const createdAtIso = String(h.hold_begin_dt || new Date().toISOString());
        if (isAdminAlertExpired(createdAtIso, adminReserveMaxDays)) continue;

        const bk = bookByCopyId.get(Number(h.copyid)) || bookByBibId.get(Number(h.bibid));
        const mem = memberById.get(Number(h.mbrid));
        const isOnShelf = bk ? !isCheckedOutStatus(bk.status, biblioStatuses) : false;
        const beginYmd = normalizeDateToYmd(h.hold_begin_dt) || todayYmd;

        selfReserveItems.push({
          id: alertId,
          category: 'self_reserve',
          severity: isOnShelf ? 'warning' : 'info',
          holdid: hid,
          mbrid: Number(h.mbrid || 0),
          member_name: mem ? buildFullName(mem) : `สมาชิก #${h.mbrid}`,
          member_barcode: String(mem?.barcode_nmbr || h.mbrid || ''),
          member_class: String(mem?.class || ''),
          book_id: String(bk?.id || ''),
          book_title: String(bk?.title || `รายการจอง #${hid}`),
          book_barcode: bk ? formatAccessionNo(bk.accession_no) || String(bk.barcode || bk.id) : '-',
          call_number: String(bk?.call_number || '-'),
          storage_location: String(bk?.storage_location || bk?.category || '-'),
          library_branch: String(bk?.library_branch || ''),
          is_on_shelf: isOnShelf,
          reserved_at: String(h.hold_begin_dt || ''),
          expires_at: addDaysToYmd(beginYmd, holdMaxDays),
          created_at: createdAtIso,
          acknowledged: ack,
          read: ack || readSet.has(alertId),
        });
      }

      selfReserveItems.sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );

      const unreadOverdueCount = overdueItems.filter((x) => !x.read).length;
      const unreadReserveCount = selfReserveItems.filter((x) => !x.read).length;
      const onShelfReserveCount = selfReserveItems.filter((x) => x.is_on_shelf && !x.acknowledged).length;

      const [vapid, adminSubs] = await Promise.all([
        getOrCreateServerVapidConfig(supabase),
        loadAdminPushSubscriptions(supabase),
      ]);

      const payload = {
        success: true,
        overdueItems,
        selfReserveItems,
        chatItems: [],
        counts: {
          total: overdueItems.length + selfReserveItems.length,
          unread: unreadOverdueCount + unreadReserveCount,
          overdue14: overdueItems.length,
          unreadOverdue14: unreadOverdueCount,
          selfReserve: selfReserveItems.length,
          unreadSelfReserve: unreadReserveCount,
          onShelfPending: onShelfReserveCount,
          unreadChat: 0,
        },
        pushConfigured: Boolean(vapid),
        vapidPublicKey: vapid?.publicKey || null,
        hasPushSubscription: adminSubs.length > 0,
        generatedAt: new Date().toISOString(),
      };
      adminNotificationsCache = { ts: Date.now(), payload };
      res.json(payload);
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถโหลดรายการแจ้งเตือนเจ้าหน้าที่ได้',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5b4b. POST /api/auth/admin/admin-push-subscribe (Staff Web Push Subscription)
  // ==========================================================================
  if (cleanAction === 'admin-push-subscribe' && method === 'POST') {
    const staff = verifyStaffSession(req, deps);
    if (!staff.ok) {
      res.status(staff.status).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ',
      });
      return true;
    }
    try {
      const mode = String(req.body?.mode || 'subscribe').trim().toLowerCase();
      const existingSubs = await loadAdminPushSubscriptions(supabase);

      if (mode === 'unsubscribe') {
        const endpoint = String(req.body?.endpoint || '').trim();
        const nextSubs = endpoint ? existingSubs.filter((s) => s.endpoint !== endpoint) : [];
        await saveAdminPushSubscriptions(supabase, nextSubs);
        res.json({ success: true, subscribed: nextSubs.length > 0 });
        return true;
      }

      if (mode === 'test') {
        const vapid = await getOrCreateServerVapidConfig(supabase);
        if (vapid && existingSubs.length > 0) {
          await dispatchWebPushToSubscriptions(
            existingSubs,
            {
              title: 'ทดสอบการแจ้งเตือนเจ้าหน้าที่ IAB IQRA LIBRARY',
              body: 'ระบบ Web Push Notification สำหรับเจ้าหน้าที่พร้อมรับแจ้งเตือนนอกเบราว์เซอร์แล้ว',
              tag: `admin_test_push_${Date.now()}`,
              url: '/',
            },
            supabase
          );
        }
        res.json({ success: true, pushed: Boolean(vapid && existingSubs.length > 0) });
        return true;
      }

      const sub = req.body?.subscription;
      const safeEndpoint = isSafePushEndpointUrl(sub?.endpoint);
      const p256dh = String(sub?.keys?.p256dh || '').trim();
      const authKey = String(sub?.keys?.auth || '').trim();
      if (!safeEndpoint || !p256dh || !authKey || p256dh.length > 256 || authKey.length > 256) {
        res.status(400).json({ success: false, error: 'ข้อมูล Push Subscription ไม่ถูกต้อง' });
        return true;
      }
      const nextSub: MemberPushSubscriptionRecord = {
        endpoint: safeEndpoint,
        keys: { p256dh, auth: authKey },
        deviceLabel: String(req.body?.deviceLabel || req.headers['user-agent'] || '').slice(0, 120),
        createdAt: new Date().toISOString(),
      };
      const merged = [nextSub, ...existingSubs.filter((s) => s.endpoint !== safeEndpoint)].slice(0, 30);
      await saveAdminPushSubscriptions(supabase, merged);
      res.json({ success: true, subscribed: true, count: merged.length });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถบันทึกการรับแจ้งเตือนเจ้าหน้าที่ได้' });
      return true;
    }
  }

  // ==========================================================================
  // 5b5. POST /api/auth/admin/admin-notifications-read (Acknowledge / Mark read)
  // ==========================================================================
  if (cleanAction === 'admin-notifications-read' && method === 'POST') {
    invalidateAdminNotificationsCache();
    const staff = verifyStaffSession(req, deps);
    if (!staff.ok) {
      res.status(staff.status).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ',
      });
      return true;
    }

    try {
      const ids: string[] = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
        : req.body?.id
          ? [String(req.body.id).trim()]
          : [];
      const holdid = Number(req.body?.holdid || 0);

      await updateAdminNotificationsReadInStore(supabase, {
        ids,
        holdid: Number.isFinite(holdid) && holdid > 0 ? Math.floor(holdid) : 0,
        dismiss: req.body?.dismiss === true,
        staffName: staff.fullName,
      });
      res.json({ success: true });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5b6. POST /api/auth/admin/admin-notifications-clear (Dismiss / Clear alerts)
  // ==========================================================================
  if (cleanAction === 'admin-notifications-clear' && method === 'POST') {
    invalidateAdminNotificationsCache();
    const staff = verifyStaffSession(req, deps);
    if (!staff.ok) {
      res.status(staff.status).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ',
      });
      return true;
    }

    try {
      const scope = String(req.body?.scope || '').trim();
      const ids: string[] = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
        : req.body?.id
          ? [String(req.body.id).trim()]
          : [];
      const holdids: number[] = Array.isArray(req.body?.holdids)
        ? req.body.holdids.map((x: any) => Number(x || 0)).filter((n: number) => Number.isFinite(n) && n > 0)
        : Number(req.body?.holdid || 0) > 0
          ? [Number(req.body.holdid)]
          : [];

      await clearAdminNotificationsInStore(supabase, {
        scope,
        ids,
        holdids,
        staffName: staff.fullName,
      });
      res.json({ success: true });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถล้างรายการแจ้งเตือนได้',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5c. GET /api/auth/admin/member-notifications (In-App Bell + Push Metadata)
  // ==========================================================================
  if (cleanAction === 'member-notifications' && method === 'GET') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนดูการแจ้งเตือน',
      });
      return true;
    }

    const forceRefresh = String(req.query?.force || '') === '1' || String(req.query?.force || '') === 'true';
    const cachedMem = memberNotificationsCache.get(session.mbrid);
    if (!forceRefresh && cachedMem && Date.now() - cachedMem.ts < NOTIFICATIONS_CACHE_TTL_MS) {
      res.json(cachedMem.payload);
      return true;
    }

    try {
      const [
        memberRes,
        configsRes,
        settingsRes,
        holdsRes,
        histRes,
        accRes,
        privRes,
        matRes,
        colRes,
        booksRaw,
        notifStore,
      ] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'holidays', 'notification_settings']),
        supabase
          .from('settings')
          .select('*')
          .limit(1)
          .then((r) => r, () => ({ data: [] as any[] })),
        supabase
          .from('biblio_hold')
          .select('bibid, copyid, holdid, hold_begin_dt, mbrid')
          .order('hold_begin_dt', { ascending: true })
          .order('holdid', { ascending: true }),
        supabase
          .from('biblio_status_hist')
          .select('bibid, copyid, status_cd, status_begin_dt, due_back_dt, mbrid, renewal_count')
          .eq('mbrid', session.mbrid)
          .order('status_begin_dt', { ascending: false })
          .limit(40),
        supabase
          .from('member_account')
          .select('transid, amount, description, create_dt')
          .eq('mbrid', session.mbrid)
          .limit(200)
          .then((r) => r, () => ({ data: [] as any[] })),
        supabase.from('checkout_privs').select('*'),
        supabase.from('material_type_dm').select('code, description'),
        supabase.from('collection_dm').select('*'),
        fetchPagedBooks(supabase, BOOKS_LITE_SELECT),
        loadMemberNotificationContext(supabase, session.mbrid),
      ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
        return true;
      }

      const member = toSafeMemberProfile(memberRes.data);
      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? configMap.copy_metadata : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;
      const memberDbRetentionDays = Number(configMap.notification_settings?.databaseRetentionDays ?? 90);
      void pruneExpiredNotificationsInDb(supabase, memberDbRetentionDays).catch(() => {});

      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const enrichedBooks = booksRaw.map((b) => {
        const mergedRaw = applyCopyMetadata(b, copyMetadata);
        const formattedAcc = formatAccessionNo(mergedRaw.accession_no);
        const merged = {
          ...mergedRaw,
          accession_no: formattedAcc || String(mergedRaw.accession_no || '').trim(),
          barcode: formattedAcc || String(mergedRaw.barcode || '').trim(),
        };
        const ids = resolveBookNumericIds(merged);
        if (!bookByCopyId.has(ids.copyid)) bookByCopyId.set(ids.copyid, merged);
        const hashedId = hashStringToPositiveInt(String(merged.id || ''));
        if (!bookByCopyId.has(hashedId)) bookByCopyId.set(hashedId, merged);
        const rawAccDigits = String(b.accession_no || b.barcode || '').replace(/\D/g, '');
        if (rawAccDigits.length > 0 && rawAccDigits.length <= 8) {
          const shortCopyId = parseInt(rawAccDigits, 10);
          if (shortCopyId > 0 && !bookByCopyId.has(shortCopyId)) bookByCopyId.set(shortCopyId, merged);
        }
        if (!bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, merged);
        return { book: merged, ids };
      });

      const todayYmd = getBangkokTodayYmd();
      const nowIso = new Date().toISOString();
      const bucket = (notifStore?.bucket || {}) as MemberNotificationBucket;
      const broadcastBucket = (notifStore?.broadcastBucket || {}) as MemberNotificationBucket;
      const readSet = new Set<string>(Array.isArray(bucket.readIds) ? bucket.readIds : []);
      const dismissedSet = new Set<string>(Array.isArray(bucket.dismissedIds) ? bucket.dismissedIds : []);
      const clearedBeforeIso = typeof bucket.clearedBeforeIso === 'string' ? bucket.clearedBeforeIso : '';
      const notifById = new Map<string, MemberNotificationItem>();

      // Back-office NotificationManager templates & display duration config (default 14 days / 2 weeks)
      const backOfficeNotifCfg =
        configMap.notification_settings && typeof configMap.notification_settings === 'object'
          ? configMap.notification_settings
          : null;
      const resolveMemberMaxDays = (typeKey: string): number => {
        const mapVal = backOfficeNotifCfg?.displayDurationDaysByType?.[typeKey];
        const raw = Number(mapVal ?? backOfficeNotifCfg?.defaultDisplayDurationDays ?? 14);
        if (!Number.isFinite(raw) || raw < 1) return 14;
        return Math.min(365, Math.floor(raw));
      };
      const isMemberNotifExpired = (createdAtIso: string, typeKey: string): boolean => {
        const ms = Date.parse(String(createdAtIso || ''));
        if (!Number.isFinite(ms)) return false;
        return Date.now() - ms > resolveMemberMaxDays(typeKey) * 86_400_000;
      };

      const pushNotif = (item: Omit<MemberNotificationItem, 'read'>, opts?: { bypassClearedBefore?: boolean }) => {
        if (!item.id || notifById.has(item.id)) return;
        if (dismissedSet.has(item.id)) return;
        if (isMemberNotifExpired(item.createdAt, item.type)) return;
        if (clearedBeforeIso && !opts?.bypassClearedBefore && item.createdAt && item.createdAt <= clearedBeforeIso) {
          return;
        }
        notifById.set(item.id, { ...item, read: readSet.has(item.id) });
      };

      const backOfficeTemplates: any[] = Array.isArray(backOfficeNotifCfg?.templates)
        ? backOfficeNotifCfg.templates
        : [];
      const findBoTemplate = (eventKey: string) =>
        backOfficeTemplates.find((t: any) => String(t?.eventKey || '') === eventKey) || null;
      const libraryDisplayName = String(configMap.library_settings?.libraryNameTh || 'IAB IQRA LIBRARY');
      const dueSoonTpl = findBoTemplate('return_reminder');
      const dueSoonWindowDays = Math.max(
        1,
        Math.min(14, Math.abs(Number(dueSoonTpl?.daysOffset ?? -2)) || 2)
      );
      const overdueTpl = findBoTemplate('overdue_notice');
      const membershipExpiryTpl = findBoTemplate('membership_expiry');
      const fineNoticeTpl = findBoTemplate('fine_notice');

      const memberNotifCalendar = await fetchOpacLibraryCalendar(supabase, {
        settingsRow: Array.isArray(settingsRes?.data) && settingsRes.data.length > 0 ? settingsRes.data[0] : null,
        holidaysConfig: Array.isArray(configMap.holidays) ? configMap.holidays : [],
        adminLibSettings: configMap.library_settings || null,
      });

      // A. Live status alerts from active loans (due_soon, overdue, overdue_14, renewal_limit_3)
      for (const { book } of enrichedBooks) {
        if (!isCheckedOutStatus(book.status, biblioStatuses) || !isLoanBelongingToMember(book, member)) {
          continue;
        }
        const dueDateYmd = normalizeDateToYmd(book.due_date) || '';
        const daysRemaining = dueDateYmd ? diffDaysYmd(todayYmd, dueDateYmd) : 0;
        const overdueDays =
          dueDateYmd && todayYmd > dueDateYmd
            ? countOpacOverdueFineDays(dueDateYmd, todayYmd, memberNotifCalendar, book.library_branch)
            : 0;
        const renewalCount = Number(book.renewal_count || 0);
        const titleStr = String(book.title || 'หนังสือห้องสมุด');
        const priv = resolvePrivilegeForLoan(
          member.classification,
          book,
          privRes.data || [],
          matRes.data || [],
          colRes.data || []
        );

        if (overdueDays > 14) {
          const estFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          pushNotif({
            id: `alert_overdue14_${book.id}_${dueDateYmd}`,
            type: 'overdue_14',
            severity: 'urgent',
            title: 'แจ้งเตือนสิ่งพิมพ์เกินกำหนดส่ง เกิน 14 วัน',
            message: `หนังสือ "${titleStr}" เกินกำหนดส่งแล้ว ${overdueDays} วัน (กำหนดส่ง ${formatThaiShortYmd(dueDateYmd)}) ค่าปรับประมาณการ ฿${estFine.toFixed(2)} กรุณานำมาส่งคืนโดยด่วน`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${addDaysToYmd(dueDateYmd, 14)}T00:00:00.000Z`,
          });
        } else if (overdueDays >= 1) {
          const estFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          const boMsg =
            overdueTpl && overdueTpl.enabled !== false && overdueTpl.lineMessage
              ? interpolateBackOfficeTemplate(overdueTpl.lineMessage, {
                  member_name: member.fullName,
                  member_barcode: member.barcode_nmbr || String(member.mbrid),
                  book_title: titleStr,
                  book_barcode: String(book.barcode || book.accession_no || ''),
                  due_date: formatThaiShortYmd(dueDateYmd),
                  overdue_days: String(overdueDays),
                  fine_amount: estFine.toFixed(2),
                  library_name: libraryDisplayName,
                })
              : '';
          pushNotif({
            id: `alert_overdue_${book.id}_${dueDateYmd}`,
            type: 'overdue',
            severity: 'urgent',
            title: overdueTpl?.title || 'แจ้งเตือนสิ่งพิมพ์เกินกำหนดส่ง',
            message:
              boMsg ||
              `หนังสือ "${titleStr}" เกินกำหนดส่ง ${overdueDays} วัน (กำหนดส่ง ${formatThaiShortYmd(dueDateYmd)}) ค่าปรับประมาณการ ฿${estFine.toFixed(2)}`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${addDaysToYmd(dueDateYmd, 1)}T00:00:00.000Z`,
          });
        } else if (dueDateYmd && daysRemaining >= 0 && daysRemaining <= dueSoonWindowDays) {
          pushNotif({
            id: `alert_duesoon_${book.id}_${dueDateYmd}`,
            type: 'due_soon',
            severity: 'warning',
            title: dueSoonTpl?.title || 'แจ้งเตือนสิ่งพิมพ์ใกล้ครบกำหนดส่ง',
            message:
              daysRemaining === 0
                ? `หนังสือ "${titleStr}" ครบกำหนดส่งคืนวันนี้ (${formatThaiShortYmd(dueDateYmd)})`
                : `หนังสือ "${titleStr}" ใกล้ครบกำหนดส่ง เหลือเวลาอีก ${daysRemaining} วัน (กำหนดส่ง ${formatThaiShortYmd(dueDateYmd)})`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${addDaysToYmd(dueDateYmd, -dueSoonWindowDays)}T00:00:00.000Z`,
          });
        }

        if (renewalCount >= 3) {
          pushNotif({
            id: `alert_rnw3_${book.id}_${renewalCount}`,
            type: 'renewal_limit_3',
            severity: 'warning',
            title: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
            message: `หนังสือ "${titleStr}" ได้ต่ออายุครบ ${renewalCount} ครั้งแล้ว กรุณานำส่งคืนภายในวันที่ ${formatThaiShortYmd(dueDateYmd)}`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: String(book.updated_at || `${todayYmd}T00:00:00.000Z`),
          });
        }
      }

      // A2. Back-office template alerts: membership expiry & unpaid fine balance
      const expYmd = normalizeDateToYmd(member.expdate || member.expired_dt) || '';
      if (expYmd && (!membershipExpiryTpl || membershipExpiryTpl.enabled !== false)) {
        const expDaysLeft = diffDaysYmd(todayYmd, expYmd);
        const expThreshold = Math.max(1, Math.min(60, Math.abs(Number(membershipExpiryTpl?.daysOffset ?? -7)) || 7));
        if (expDaysLeft <= expThreshold) {
          pushNotif({
            id: `alert_mbrexp_${member.mbrid}_${expYmd}`,
            type: 'membership_expiry',
            severity: expDaysLeft < 0 ? 'urgent' : 'warning',
            title: membershipExpiryTpl?.title || 'แจ้งเตือนบัตรสมาชิกใกล้หมดอายุ',
            message:
              expDaysLeft < 0
                ? `บัตรสมาชิกของท่านหมดอายุแล้วตั้งแต่วันที่ ${formatThaiShortYmd(expYmd)} กรุณาติดต่อต่ออายุที่ ${libraryDisplayName}`
                : `บัตรสมาชิกของท่านจะหมดอายุในวันที่ ${formatThaiShortYmd(expYmd)} (เหลืออีก ${expDaysLeft} วัน) กรุณาติดต่อต่ออายุที่ ${libraryDisplayName}`,
            createdAt: `${addDaysToYmd(expYmd, -expThreshold)}T00:00:00.000Z`,
          });
        }
      }

      const accRows = Array.isArray(accRes?.data) ? accRes.data : [];
      const unpaidBalance = Number(
        accRows.reduce((sum: number, tx: any) => sum + Number(tx?.amount || 0), 0).toFixed(2)
      );
      if (unpaidBalance > 0 && (!fineNoticeTpl || fineNoticeTpl.enabled !== false)) {
        const latestFineDt = accRows
          .map((tx: any) => String(tx?.create_dt || '').trim())
          .filter(Boolean)
          .sort()
          .pop();
        const fineCreatedAt = latestFineDt
          ? (latestFineDt.includes('T') ? latestFineDt : latestFineDt.replace(' ', 'T') + (latestFineDt.endsWith('Z') ? '' : 'Z'))
          : `${todayYmd}T00:00:00.000Z`;
        pushNotif({
          id: `alert_fine_${member.mbrid}_${unpaidBalance.toFixed(2)}`,
          type: 'fine_notice',
          severity: 'warning',
          title: fineNoticeTpl?.title || 'แจ้งเตือนยอดค้างชำระค่าปรับห้องสมุด',
          message: `ท่านมียอดค้างชำระค่าปรับ / ค่าบริการห้องสมุดคงเหลือ ฿${unpaidBalance.toFixed(2)} กรุณาติดต่อชำระได้ที่เคาน์เตอร์ ${libraryDisplayName}`,
          createdAt: fineCreatedAt,
        });
      }

      // A3. Back-office Broadcasts sent to all members via Notification Manager
      for (const ev of Array.isArray(broadcastBucket.events) ? broadcastBucket.events : []) {
        pushNotif({
          id: ev.id,
          type: ev.type || 'admin_broadcast',
          severity: ev.severity || 'info',
          title: ev.title,
          message: ev.message,
          bookId: ev.bookId,
          bookTitle: ev.bookTitle,
          createdAt: ev.createdAt,
        });
      }

      // B. Live pickup-ready alerts from member's reservations
      const allHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const histRows = Array.isArray(histRes.data) ? histRes.data : [];
      const hldHistRows = histRows.filter((hr: any) => String(hr?.status_cd || '').trim().toLowerCase() === 'hld');

      for (const h of allHolds) {
        if (Number(h.mbrid) !== member.mbrid) continue;
        const bibid = Number(h.bibid || 0);
        const copyid = Number(h.copyid || 0);
        const holdid = Number(h.holdid || 0);
        const matchedBook = bookByCopyId.get(copyid) || bookByBibId.get(bibid) || null;
        const queueForCopy = allHolds.filter(
          (x: any) => Number(x.copyid) === copyid || (bibid > 0 && Number(x.bibid) === bibid)
        );
        const pos = queueForCopy.findIndex((x: any) => Number(x.holdid) === holdid);
        const queuePos = pos >= 0 ? pos + 1 : 1;
        const checkedOutNow = Boolean(matchedBook && isCheckedOutStatus(matchedBook.status, biblioStatuses));
        const holdBeginYmd = normalizeDateToYmd(h.hold_begin_dt) || todayYmd;
        const matchedHldHist = hldHistRows.find(
          (hr: any) => Number(hr.copyid) === copyid && Boolean(normalizeDateToYmd(hr.due_back_dt))
        );
        const pickupDueYmd =
          (matchedHldHist ? normalizeDateToYmd(matchedHldHist.due_back_dt) : null) ||
          addDaysToYmd(holdBeginYmd, holdMaxDays);
        const pickupDaysLeft = pickupDueYmd ? diffDaysYmd(todayYmd, pickupDueYmd) : 0;
        const titleStr = matchedBook ? String(matchedBook.title || '') : `หนังสือรหัส #${copyid}`;

        if (!checkedOutNow && queuePos === 1) {
          const countdownText =
            pickupDaysLeft > 0
              ? `เหลือเวลาอีก ${pickupDaysLeft} วัน`
              : pickupDaysLeft === 0
                ? 'วันสุดท้ายของกำหนดรับวันนี้'
                : `เกินกำหนดรับแล้ว ${Math.abs(pickupDaysLeft)} วัน`;
          pushNotif({
            id: `alert_pickup_${holdid}_${pickupDueYmd}`,
            type: 'pickup_ready',
            severity: pickupDaysLeft < 0 ? 'warning' : 'success',
            title: 'แจ้งเตือนมารับหนังสือจอง',
            message: `หนังสือ "${titleStr}" พร้อมให้มารับที่ห้องสมุดแล้ว กำหนดรับหนังสือ ${formatThaiShortYmd(pickupDueYmd)} (${countdownText})`,
            bookId: matchedBook ? String(matchedBook.id) : undefined,
            bookTitle: titleStr,
            createdAt: String(h.hold_begin_dt || nowIso),
          });
        }
      }

      // C. Persisted real-time action notifications (checkout, return, renewed, renewal_limit_3, reserve, cancel_reserve, pickup_ready)
      for (const ev of Array.isArray(bucket.events) ? bucket.events : []) {
        pushNotif({
          id: ev.id,
          type: ev.type,
          severity: ev.severity || 'info',
          title: ev.title,
          message: ev.message,
          bookId: ev.bookId,
          bookTitle: ev.bookTitle,
          createdAt: ev.createdAt,
        });
      }

      // D. Backfill recent circulation history events (out, rnw, crt, hld) so members always see accurate logs
      const existingTypesByBookDay = new Set(
        Array.from(notifById.values()).map(
          (n) => `${n.type}_${n.bookId || n.bookTitle || ''}_${String(n.createdAt || '').slice(0, 10)}`
        )
      );
      for (let i = 0; i < Math.min(histRows.length, 20); i++) {
        const hr = histRows[i];
        const code = String(hr.status_cd || '').trim().toLowerCase();
        const matchedBook = bookByCopyId.get(Number(hr.copyid)) || bookByBibId.get(Number(hr.bibid)) || null;
        const titleStr = matchedBook ? String(matchedBook.title || '') : `หนังสือ #${hr.copyid}`;
        const bookIdStr = matchedBook ? String(matchedBook.id) : '';
        const dtStr = String(hr.status_begin_dt || nowIso);
        const dayKey = dtStr.slice(0, 10);
        const dtKey = dtStr.replace(/[^0-9]/g, '').slice(0, 14) || dayKey;
        const dueYmd = normalizeDateToYmd(hr.due_back_dt) || '';

        if (code === 'out' && !existingTypesByBookDay.has(`checkout_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_out_${hr.copyid}_${dtKey}`,
            type: 'checkout',
            severity: 'info',
            title: 'แจ้งเตือนการยืมหนังสือออก',
            message: `ท่านได้ยืมหนังสือ "${titleStr}" กำหนดส่งคืนวันที่ ${formatThaiShortYmd(dueYmd)}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if (code === 'rnw' && !existingTypesByBookDay.has(`renewed_${bookIdStr || titleStr}_${dayKey}`)) {
          const rnwCnt = Number(hr.renewal_count || 1);
          pushNotif({
            id: `hist_rnw_${hr.copyid}_${dtKey}`,
            type: rnwCnt >= 3 ? 'renewal_limit_3' : 'renewed',
            severity: rnwCnt >= 3 ? 'warning' : 'success',
            title: rnwCnt >= 3 ? 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง' : 'แจ้งเตือนการต่ออายุหนังสือ',
            message: `ต่ออายุหนังสือ "${titleStr}" (ครั้งที่ ${rnwCnt}) กำหนดส่งคืนใหม่วันที่ ${formatThaiShortYmd(dueYmd)}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if ((code === 'crt' || code === 'in') && !existingTypesByBookDay.has(`return_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_ret_${hr.copyid}_${dtKey}`,
            type: 'return',
            severity: 'success',
            title: 'แจ้งเตือนการคืนหนังสือเรียบร้อย',
            message: `ระบบได้รับคืนหนังสือ "${titleStr}" เรียบร้อยแล้ว ขอบคุณที่ใช้บริการห้องสมุด`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if (code === 'hld' && !existingTypesByBookDay.has(`reserve_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_hld_${hr.copyid}_${dtKey}`,
            type: 'reserve',
            severity: 'info',
            title: 'แจ้งเตือนการจองหนังสือ',
            message: `ท่านได้ทำการจองหนังสือ "${titleStr}" กำหนดรับหนังสือภายในวันที่ ${formatThaiShortYmd(dueYmd || addDaysToYmd(dayKey || todayYmd, holdMaxDays))}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        }
      }

      const severityOrder = { urgent: 0, warning: 1, success: 2, info: 3 };
      const notifications = Array.from(notifById.values())
        .filter((n) => n.type !== 'chat_reply')
        .sort((a, b) => {
          if (a.read !== b.read) return a.read ? 1 : -1;
          const timeCmp = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
          if (timeCmp !== 0) return timeCmp;
          return (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3);
        })
        .slice(0, 50);

      const unreadCount = notifications.filter((n) => !n.read).length;
      const vapid = await getOrCreateServerVapidConfig(supabase);
      const hasPushSubscription =
        Array.isArray(bucket.pushSubscriptions) && bucket.pushSubscriptions.length > 0;

      const memberPayload = {
        success: true,
        notifications,
        unreadCount,
        pushConfigured: Boolean(vapid),
        vapidPublicKey: vapid?.publicKey || null,
        hasPushSubscription,
      };
      memberNotificationsCache.set(session.mbrid, { ts: Date.now(), payload: memberPayload });
      res.json(memberPayload);
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถโหลดข้อมูลการแจ้งเตือนได้',
      });
      return true;
    }
  }

  // ==========================================================================
  // 5d. POST /api/auth/admin/member-notifications-read (Mark Read)
  // ==========================================================================
  if (cleanAction === 'member-notifications-read' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำรายการ' });
      return true;
    }

    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const cleanIds = rawIds
      .map((x: unknown) => String(x || '').trim())
      .filter((s: string) => s.length > 0 && s.length <= 140)
      .slice(0, 120);

    if (cleanIds.length === 0) {
      res.json({ success: true, readCount: 0 });
      return true;
    }

    try {
      await markMemberNotificationsReadInStore(supabase, session.mbrid, cleanIds);
      invalidateMemberNotificationsCache(session.mbrid);
      res.json({ success: true, readCount: cleanIds.length });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถอัปเดตสถานะการอ่านการแจ้งเตือนได้' });
      return true;
    }
  }

  // ==========================================================================
  // 5d2. POST /api/auth/admin/member-notifications-clear (Delete / Clear All)
  // ==========================================================================
  if (cleanAction === 'member-notifications-clear' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (session) invalidateMemberNotificationsCache(session.mbrid);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนลบการแจ้งเตือน' });
      return true;
    }

    const clearAll = Boolean(req.body?.clearAll);
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const cleanIds = rawIds
      .map((x: unknown) => String(x || '').trim())
      .filter((s: string) => s.length > 0 && s.length <= 140)
      .slice(0, 200);

    if (!clearAll && cleanIds.length === 0) {
      res.json({ success: true, clearedCount: 0 });
      return true;
    }

    try {
      const clearedCount = await clearMemberNotificationsInStore(supabase, session.mbrid, {
        clearAll,
        cleanIds,
      });

      res.json({
        success: true,
        clearAll,
        clearedCount,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถลบหรือล้างรายการแจ้งเตือนได้' });
      return true;
    }
  }

  // ==========================================================================
  // 5d3. POST /api/auth/admin/member-notifications-broadcast (Back-Office Dispatch)
  // ==========================================================================
  if (cleanAction === 'member-notifications-broadcast' && method === 'POST') {
    const staffCheck = verifyStaffSession(req, deps);
    if (!staffCheck.ok) {
      res.status(staffCheck.status).json({
        success: false,
        error:
          staffCheck.status === 401
            ? 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนส่งการแจ้งเตือน'
            : 'เฉพาะเจ้าหน้าที่หรือผู้ดูแลระบบเท่านั้นที่สามารถส่งแจ้งเตือนได้',
      });
      return true;
    }

    const ALLOWED_TYPES = new Set<MemberNotificationType>([
      'due_soon',
      'overdue',
      'overdue_14',
      'renewed',
      'renewal_limit_3',
      'checkout',
      'reserve',
      'cancel_reserve',
      'return',
      'pickup_ready',
      'membership_expiry',
      'fine_notice',
      'admin_broadcast',
    ]);
    const ALLOWED_SEVERITIES = new Set(['info', 'success', 'warning', 'urgent']);

    const targetMode = String(req.body?.targetMode || 'all').trim().toLowerCase() === 'member' ? 'member' : 'all';
    const memberIdentifier = String(req.body?.memberIdentifier || '').trim();
    const rawType = String(req.body?.type || 'admin_broadcast').trim() as MemberNotificationType;
    const type: MemberNotificationType = ALLOWED_TYPES.has(rawType) ? rawType : 'admin_broadcast';
    const rawSeverity = String(req.body?.severity || 'info').trim();
    const severity = (ALLOWED_SEVERITIES.has(rawSeverity) ? rawSeverity : 'info') as
      | 'info'
      | 'success'
      | 'warning'
      | 'urgent';
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const message = String(req.body?.message || '').trim().slice(0, 500);

    if (!title || !message) {
      res.status(400).json({ success: false, error: 'กรุณาระบุหัวข้อและข้อความแจ้งเตือนให้ครบถ้วน' });
      return true;
    }

    try {
      const nowIso = new Date().toISOString();
      const id = `bo_${type}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      if (targetMode === 'member') {
        if (!memberIdentifier) {
          res.status(400).json({ success: false, error: 'กรุณาระบุรหัสสมาชิกหรือบาร์โค้ดผู้รับ' });
          return true;
        }
        const safeId = memberIdentifier.replace(/[,()]/g, '').trim();
        let targetMember: any = null;
        if (/^\d+$/.test(safeId)) {
          const { data } = await supabase
            .from('member')
            .select('mbrid, barcode_nmbr, first_name, last_name, pre_name')
            .or(`barcode_nmbr.eq.${safeId},mbrid.eq.${parseInt(safeId, 10)}`)
            .limit(1);
          targetMember = Array.isArray(data) && data.length > 0 ? data[0] : null;
        } else {
          const { data } = await supabase
            .from('member')
            .select('mbrid, barcode_nmbr, first_name, last_name, pre_name')
            .eq('barcode_nmbr', safeId)
            .limit(1);
          targetMember = Array.isArray(data) && data.length > 0 ? data[0] : null;
        }

        if (!targetMember || !targetMember.mbrid) {
          res.status(404).json({ success: false, error: `ไม่พบสมาชิกรหัส "${memberIdentifier}" ในระบบ` });
          return true;
        }

        const entry: StoredMemberNotificationEvent = {
          id,
          type,
          severity,
          title,
          message,
          createdAt: nowIso,
        };
        await insertMemberNotificationEvent(supabase, Number(targetMember.mbrid), entry, (subs) =>
          dispatchWebPushToSubscriptions(
            subs,
            {
              title,
              body: message,
              tag: id,
              url: '/opac',
            },
            supabase
          )
        );

        const recipientName = `${targetMember.pre_name && targetMember.pre_name !== 'ไม่ระบุ' ? targetMember.pre_name : ''}${targetMember.first_name || ''} ${targetMember.last_name || ''}`.trim();
        res.json({
          success: true,
          id,
          targetMode: 'member',
          recipientMbrid: Number(targetMember.mbrid),
          recipientName: recipientName || String(targetMember.barcode_nmbr || targetMember.mbrid),
          message: `ส่งการแจ้งเตือน "${title}" ไปยังกระดิ่ง OPAC ของ ${recipientName || targetMember.barcode_nmbr} เรียบร้อยแล้ว`,
        });
        return true;
      }

      // Broadcast to all OPAC members
      const entry: StoredMemberNotificationEvent = {
        id,
        type,
        severity,
        title,
        message,
        createdAt: nowIso,
      };
      const { pushedDevices } = await insertMemberBroadcastEvent(supabase, entry, (subs) =>
        dispatchWebPushToSubscriptions(
          subs,
          {
            title,
            body: message,
            tag: id,
            url: '/opac',
          },
          supabase
        )
      );

      res.json({
        success: true,
        id,
        targetMode: 'all',
        pushedDevices,
        message: `ส่งประกาศแจ้งเตือน "${title}" ไปยังกระดิ่ง OPAC ของสมาชิกทุกคนเรียบร้อยแล้ว`,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถส่งการแจ้งเตือนไปยังหน้า OPAC ได้' });
      return true;
    }
  }

  // ==========================================================================
  // 5e. POST /api/auth/admin/member-push-subscribe (Web Push Subscription)
  // ==========================================================================
  if (cleanAction === 'member-push-subscribe' && method === 'POST') {
    const session = verifyMemberSession(req, deps);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนตั้งค่าการแจ้งเตือน' });
      return true;
    }

    const mode = String(req.body?.action || 'subscribe').trim().toLowerCase();

    try {
      const existingSubs = await getMemberPushSubscriptions(supabase, session.mbrid);

      if (mode === 'unsubscribe') {
        const endpoint = String(req.body?.endpoint || '').trim();
        const nextSubs = endpoint
          ? existingSubs.filter((s) => s.endpoint !== endpoint)
          : [];
        await saveMemberPushSubscriptions(supabase, session.mbrid, nextSubs);
        res.json({ success: true, subscribed: nextSubs.length > 0 });
        return true;
      }

      if (mode === 'test') {
        const vapid = await getOrCreateServerVapidConfig(supabase);
        if (vapid && existingSubs.length > 0) {
          await dispatchWebPushToSubscriptions(
            existingSubs,
            {
              title: 'ทดสอบการแจ้งเตือนห้องสมุด IAB IQRA LIBRARY',
              body: 'ระบบการแจ้งเตือนผ่านเบราว์เซอร์และมือถือพร้อมใช้งานแล้ว',
              tag: `test_push_${Date.now()}`,
              url: '/opac',
            },
            supabase
          );
        }
        res.json({ success: true, pushed: Boolean(vapid && existingSubs.length > 0) });
        return true;
      }

      const sub = req.body?.subscription;
      const safeEndpoint = isSafePushEndpointUrl(sub?.endpoint);
      const p256dh = String(sub?.keys?.p256dh || '').trim();
      const authKey = String(sub?.keys?.auth || '').trim();

      if (
        !safeEndpoint ||
        !p256dh ||
        !authKey ||
        p256dh.length > 256 ||
        authKey.length > 256 ||
        !/^[A-Za-z0-9+/=_-]+$/.test(p256dh) ||
        !/^[A-Za-z0-9+/=_-]+$/.test(authKey)
      ) {
        res.status(400).json({
          success: false,
          error: 'ข้อมูลการสมัครรับแจ้งเตือน Push ไม่ถูกต้อง',
        });
        return true;
      }

      const deviceLabel = String(req.body?.deviceLabel || '').trim().slice(0, 80);
      const nextSub: MemberPushSubscriptionRecord = {
        endpoint: safeEndpoint,
        keys: { p256dh, auth: authKey },
        deviceLabel: deviceLabel || 'Web Browser',
        createdAt: new Date().toISOString(),
      };
      const nextSubs = [nextSub, ...existingSubs.filter((s) => s.endpoint !== safeEndpoint)].slice(0, 5);

      await saveMemberPushSubscriptions(supabase, session.mbrid, nextSubs);

      res.json({ success: true, subscribed: true, subscriptionCount: nextSubs.length });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถบันทึกการตั้งค่าการแจ้งเตือน Push ได้',
      });
      return true;
    }
  }

  // ==========================================================================
  // 6. GET /api/auth/admin/opac-analytics (Public non-PII Scan, Search & Circulation Trends)
  // ==========================================================================
  if (cleanAction === 'opac-analytics' && method === 'GET') {
    try {
      const fetchPagedTable = async (tableName: string, columns: string, maxRows = 10000): Promise<any[]> => {
        const rows: any[] = [];
        const pageSize = 1000;
        let from = 0;
        while (rows.length < maxRows) {
          const { data, error } = await supabase
            .from(tableName)
            .select(columns)
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          rows.push(...data);
          if (data.length < pageSize) break;
          from += pageSize;
        }
        return rows;
      };

      const loadExpressAnalyticsSnapshot = async () => {
        const now = Date.now();
        if (expressOpacAnalyticsCache && now - expressOpacAnalyticsCache.ts < OPAC_ANALYTICS_RAW_TTL_MS) {
          return expressOpacAnalyticsCache.data;
        }
        if (expressOpacAnalyticsInFlight) {
          return expressOpacAnalyticsInFlight;
        }
        const task = Promise.all([
          supabase
            .from('scan_history')
            .select(
              'id, detected_title, detected_author, matched_book_id, similarity_score, search_status, created_at'
            )
            .order('created_at', { ascending: false })
            .limit(500)
            .then((r) => r, () => ({ data: [], error: true })),
          supabase
            .from('opac_search_keyword_logs')
            .select('keyword, created_at')
            .order('created_at', { ascending: false })
            .limit(1000)
            .then((r) => r, () => ({ data: [], error: true })),
          supabase
            .from('opac_bib_view_counts')
            .select('book_id, view_count, updated_at')
            .then((r) => r, () => ({ data: [], error: true })),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['opac_search_keyword_logs', 'opac_bib_view_counts', 'copy_metadata']),
          fetchPagedBooks(
            supabase,
            'id, title, author, category, storage_location, resource_type, call_number, ddc, publication_year, isbn, accession_no, barcode, cover_image, status, updated_at'
          ),
          fetchPagedTable('biblio_status_hist', 'bibid, copyid, status_cd, status_begin_dt, mbrid', 15000).catch(
            () => []
          ),
          fetchPagedTable(
            'member',
            'mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree, academy, image_url',
            10000
          ).catch(() => []),
          supabase
            .from('biblio_status_dm')
            .select('code, description')
            .then((r) => r, () => ({ data: [] })),
        ])
          .then((tuple) => {
            expressOpacAnalyticsCache = { ts: Date.now(), data: tuple };
            return tuple;
          })
          .finally(() => {
            expressOpacAnalyticsInFlight = null;
          });
        expressOpacAnalyticsInFlight = task;
        return task;
      };

      const [scansRes, kwTableRes, viewsTableRes, configsRes, booksRaw, histRows, memberRows, statusRes] =
        await loadExpressAnalyticsSnapshot();

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) {
        configMap[row.config_key] = row.config_value;
      }
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? configMap.copy_metadata
          : {};
      const statuses = Array.isArray(statusRes?.data) ? statusRes.data : [];

      const bookById = new Map<string, any>();
      const bookByLowerTitle = new Map<string, any>();
      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      for (const b of booksRaw) {
        const idStr = String(b.id || '').trim();
        if (idStr) bookById.set(idStr, b);
        const titleLower = String(b.title || '').trim().toLowerCase();
        if (titleLower && !bookByLowerTitle.has(titleLower)) {
          bookByLowerTitle.set(titleLower, b);
        }
        const { bibid, copyid } = resolveBookNumericIds(b);
        if (copyid > 0 && !bookByCopyId.has(copyid)) bookByCopyId.set(copyid, b);
        if (bibid > 0 && !bookByBibId.has(bibid)) bookByBibId.set(bibid, b);
      }

      const keywordLogEntries: Array<{ keyword: string; created_at: string }> = [];
      const seenKwKeys = new Set<string>();
      const pushKw = (kw: unknown, ts: unknown) => {
        const cleanKw = String(kw || '').trim();
        if (!cleanKw || cleanKw.length < 2) return;
        const cleanTs = String(ts || '').trim();
        const dedupeKey = `${cleanKw.toLowerCase()}|${cleanTs.slice(0, 19)}`;
        if (seenKwKeys.has(dedupeKey)) return;
        seenKwKeys.add(dedupeKey);
        keywordLogEntries.push({ keyword: cleanKw, created_at: cleanTs });
      };

      if (Array.isArray(kwTableRes?.data)) {
        for (const r of kwTableRes.data) pushKw(r.keyword, r.created_at);
      }
      if (Array.isArray(configMap.opac_search_keyword_logs)) {
        for (const r of configMap.opac_search_keyword_logs) {
          pushKw(r?.keyword, r?.created_at || r?.ts || r?.timestamp);
        }
      }

      const viewCountByBookId = new Map<string, number>();
      if (Array.isArray(viewsTableRes?.data)) {
        for (const r of viewsTableRes.data) {
          const bid = String(r.book_id || '').trim();
          const cnt = Number(r.view_count || 0);
          if (bid && cnt > 0) {
            viewCountByBookId.set(bid, Math.max(viewCountByBookId.get(bid) || 0, cnt));
          }
        }
      }
      const cfgViews = configMap.opac_bib_view_counts;
      if (cfgViews && typeof cfgViews === 'object' && !Array.isArray(cfgViews)) {
        for (const [bid, cnt] of Object.entries(cfgViews)) {
          const n = Number(cnt || 0);
          if (bid && n > 0) {
            viewCountByBookId.set(bid, Math.max(viewCountByBookId.get(bid) || 0, n));
          }
        }
      }

      const scans = Array.isArray(scansRes?.data) ? scansRes.data : [];
      const scanCountByBookId = new Map<string, number>();
      const scanCountByTitle = new Map<
        string,
        { title: string; author: string; category: string; bookId: string; coverImage: string; count: number }
      >();
      const categoryScanCounts = new Map<string, number>();
      const timelineMap = new Map<string, { scans: number; searches: number }>();

      let matchedScans = 0;
      const recentScans: Array<{
        id: string;
        detected_title: string;
        detected_author: string;
        matched_book_id: string;
        category: string;
        search_status: string;
        similarity_score: number;
        created_at: string;
      }> = [];

      for (const s of scans) {
        const matchedId = String(s.matched_book_id || '').trim();
        const detTitle = String(s.detected_title || '').trim();
        const book =
          (matchedId ? bookById.get(matchedId) : undefined) ||
          (detTitle ? bookByLowerTitle.get(detTitle.toLowerCase()) : undefined);
        const category = String(book?.category || 'ทั่วไป').trim() || 'ทั่วไป';
        const isMatched = Boolean(matchedId || s.search_status === 'found' || book);
        if (isMatched) matchedScans += 1;

        if (book) {
          const bid = String(book.id);
          scanCountByBookId.set(bid, (scanCountByBookId.get(bid) || 0) + 1);
          categoryScanCounts.set(category, (categoryScanCounts.get(category) || 0) + 1);
        } else if (detTitle) {
          const key = detTitle.toLowerCase();
          const prev = scanCountByTitle.get(key);
          scanCountByTitle.set(key, {
            title: detTitle,
            author: String(s.detected_author || ''),
            category: 'สแกนหน้าปก',
            bookId: '',
            coverImage: '',
            count: (prev?.count || 0) + 1,
          });
        }

        const ymd = normalizeDateToYmd(s.created_at);
        if (ymd) {
          const bucket = timelineMap.get(ymd) || { scans: 0, searches: 0 };
          bucket.scans += 1;
          timelineMap.set(ymd, bucket);
        }

        if (recentScans.length < 20) {
          recentScans.push({
            id: String(s.id || ''),
            detected_title: detTitle || String(book?.title || 'ไม่ระบุชื่อเรื่อง'),
            detected_author: String(s.detected_author || book?.author || ''),
            matched_book_id: book ? String(book.id) : matchedId,
            category,
            search_status: String(s.search_status || (isMatched ? 'found' : 'not_found')),
            similarity_score: Number(s.similarity_score || 0),
            created_at: String(s.created_at || ''),
          });
        }
      }

      const keywordAgg = new Map<string, { keyword: string; count: number; lastSearchedAt: string }>();
      for (const entry of keywordLogEntries) {
        const key = entry.keyword.toLowerCase();
        const prev = keywordAgg.get(key);
        keywordAgg.set(key, {
          keyword: prev?.keyword || entry.keyword,
          count: (prev?.count || 0) + 1,
          lastSearchedAt:
            prev && prev.lastSearchedAt > entry.created_at ? prev.lastSearchedAt : entry.created_at,
        });

        const ymd = normalizeDateToYmd(entry.created_at);
        if (ymd) {
          const bucket = timelineMap.get(ymd) || { scans: 0, searches: 0 };
          bucket.searches += 1;
          timelineMap.set(ymd, bucket);
        }
      }

      const topSearchedKeywords = Array.from(keywordAgg.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 12);

      const bookEngagementMap = new Map<
        string,
        {
          bookId: string;
          title: string;
          author: string;
          category: string;
          callNumber: string;
          coverImage: string;
          viewCount: number;
          scanCount: number;
          searchMatches: number;
          totalScore: number;
        }
      >();

      const addBookEngagement = (
        book: any,
        patch: { viewCount?: number; scanCount?: number; searchMatches?: number }
      ) => {
        const bid = String(book.id);
        const prev = bookEngagementMap.get(bid) || {
          bookId: bid,
          title: String(book.title || 'ไม่ระบุชื่อเรื่อง'),
          author: String(book.author || ''),
          category: String(book.category || 'ทั่วไป').trim() || 'ทั่วไป',
          callNumber: formatFullCallNumber(book) || String(book.call_number || ''),
          coverImage: String(book.cover_image || ''),
          viewCount: 0,
          scanCount: 0,
          searchMatches: 0,
          totalScore: 0,
        };
        prev.viewCount += patch.viewCount || 0;
        prev.scanCount += patch.scanCount || 0;
        prev.searchMatches += patch.searchMatches || 0;
        prev.totalScore = prev.viewCount + prev.scanCount * 2 + prev.searchMatches;
        bookEngagementMap.set(bid, prev);
      };

      let totalViews = 0;
      for (const [bid, cnt] of viewCountByBookId.entries()) {
        totalViews += cnt;
        const b = bookById.get(bid);
        if (b) addBookEngagement(b, { viewCount: cnt });
      }
      for (const [bid, cnt] of scanCountByBookId.entries()) {
        const b = bookById.get(bid);
        if (b) addBookEngagement(b, { scanCount: cnt });
      }

      for (const kw of topSearchedKeywords) {
        const q = kw.keyword.toLowerCase();
        if (q.length < 2) continue;
        let matched = 0;
        for (const b of booksRaw) {
          if (String(b.title || '').toLowerCase().includes(q)) {
            addBookEngagement(b, { searchMatches: kw.count });
            matched += 1;
            if (matched >= 3) break;
          }
        }
      }

      const topSearchedBooks = [
        ...Array.from(bookEngagementMap.values()),
        ...Array.from(scanCountByTitle.values()).map((u, idx) => ({
          bookId: `unmatched_scan_${idx}`,
          title: u.title,
          author: u.author,
          category: u.category,
          callNumber: '',
          coverImage: '',
          viewCount: 0,
          scanCount: u.count,
          searchMatches: 0,
          totalScore: u.count * 2,
        })),
      ]
        .sort((a, b) => b.totalScore - a.totalScore)
        .slice(0, 12);

      const categoryMap = new Map<
        string,
        { category: string; bookCount: number; scanCount: number; viewCount: number }
      >();
      for (const b of booksRaw) {
        const cat = String(b.category || 'ไม่ระบุหมวดหมู่').trim() || 'ไม่ระบุหมวดหมู่';
        const prev = categoryMap.get(cat) || {
          category: cat,
          bookCount: 0,
          scanCount: 0,
          viewCount: 0,
        };
        prev.bookCount += 1;
        prev.viewCount += viewCountByBookId.get(String(b.id)) || 0;
        categoryMap.set(cat, prev);
      }
      for (const [cat, cnt] of categoryScanCounts.entries()) {
        const prev = categoryMap.get(cat) || {
          category: cat,
          bookCount: 0,
          scanCount: 0,
          viewCount: 0,
        };
        prev.scanCount += cnt;
        categoryMap.set(cat, prev);
      }

      const totalBooks = booksRaw.length;
      const categoryDistribution = Array.from(categoryMap.values())
        .sort((a, b) => b.bookCount - a.bookCount || b.scanCount + b.viewCount - (a.scanCount + a.viewCount))
        .map((c) => ({
          ...c,
          percentage: totalBooks > 0 ? Number(((c.bookCount / totalBooks) * 100).toFixed(1)) : 0,
        }));

      const activityTimeline = Array.from(timelineMap.entries())
        .map(([date, counts]) => ({ date, scans: counts.scans, searches: counts.searches }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-30);

      // ----------------------------------------------------------------------
      // Circulation Analytics: Daily Borrow/Return Trend, Yearly Borrow Stats,
      // Monthly Top Readers (with Grade filter), Monthly Top Borrowed Books
      // ----------------------------------------------------------------------
      const extractGradeGroup = (rawGrade: string): string => {
        const clean = String(rawGrade || '').trim();
        if (!clean || clean === 'ไม่ระบุระดับชั้น') return 'ไม่ระบุระดับชั้น';
        // Strip room number suffix e.g. "ประถมศึกษาปีที่ 3/3" -> "ประถมศึกษาปีที่ 3"
        const stripped = clean.replace(/\s*\/\s*\d+\s*$/, '').trim();
        return stripped || clean;
      };

      const memberInfoById = new Map<
        number,
        {
          mbrid: number;
          fullName: string;
          grade: string;
          gradeGroup: string;
          memberType: string;
          imageUrl: string;
        }
      >();
      const memberIdByBarcode = new Map<string, number>();
      const allGradeGroupSet = new Set<string>();
      const allRoomSet = new Set<string>();

      for (const m of memberRows) {
        const mid = Number(m?.mbrid || 0);
        if (!mid) continue;
        const grade = String(m?.degree || m?.academy || '').trim() || 'ไม่ระบุระดับชั้น';
        const gradeGroup = extractGradeGroup(grade);
        const memberType = String(m?.class || '').trim() || 'สมาชิกห้องสมุด';
        const imgUrl = String(m?.image_url || '').trim();
        const safeImg = /^https?:\/\//i.test(imgUrl) || imgUrl.startsWith('/') ? imgUrl : '';
        memberInfoById.set(mid, {
          mbrid: mid,
          fullName: buildFullName(m),
          grade,
          gradeGroup,
          memberType,
          imageUrl: safeImg,
        });
        const bar = String(m?.barcode_nmbr || '').trim().toLowerCase();
        if (bar) memberIdByBarcode.set(bar, mid);
        if (gradeGroup && gradeGroup !== 'ไม่ระบุระดับชั้น') allGradeGroupSet.add(gradeGroup);
        if (grade && grade !== 'ไม่ระบุระดับชั้น') allRoomSet.add(grade);
      }

      type CircEvent = {
        kind: 'borrow' | 'return';
        ymd: string;
        yearMonth: string;
        year: number;
        copyid: number;
        bibid: number;
        mbrid: number;
        bookId?: string;
      };
      const circEvents: CircEvent[] = [];
      const seenBorrowKeys = new Set<string>();

      for (const h of histRows) {
        const cd = String(h?.status_cd || '').trim().toLowerCase();
        const ymd = normalizeDateToYmd(h?.status_begin_dt);
        if (!ymd) continue;
        const year = Number(ymd.slice(0, 4));
        const yearMonth = ymd.slice(0, 7);
        if (!Number.isFinite(year) || year < 2000 || year > 2150) continue;
        const copyid = Number(h?.copyid || 0);
        const bibid = Number(h?.bibid || 0);
        const mbrid = Number(h?.mbrid || 0);

        if (cd === 'out') {
          seenBorrowKeys.add(`${copyid}|${mbrid}|${ymd}`);
          circEvents.push({ kind: 'borrow', ymd, yearMonth, year, copyid, bibid, mbrid });
        } else if (cd === 'in' || cd === 'crt') {
          circEvents.push({ kind: 'return', ymd, yearMonth, year, copyid, bibid, mbrid });
        }
      }

      // Supplement with currently checked-out books not already captured in biblio_status_hist
      const todayBangkok = getBangkokTodayYmd();
      for (const rawB of booksRaw) {
        const metaBook = applyCopyMetadata(rawB, copyMetadata);
        if (!isCheckedOutStatus(metaBook.status, statuses)) continue;
        const ymd =
          normalizeDateToYmd(metaBook.checkout_date) ||
          normalizeDateToYmd(metaBook.updated_at) ||
          todayBangkok;
        const year = Number(ymd.slice(0, 4));
        const yearMonth = ymd.slice(0, 7);
        const { bibid, copyid } = resolveBookNumericIds(metaBook);
        const rawBorrower = String(metaBook.borrower_id || '').trim();
        let mbrid = 0;
        if (/^\d+$/.test(rawBorrower) && memberInfoById.has(Number(rawBorrower))) {
          mbrid = Number(rawBorrower);
        } else if (rawBorrower && memberIdByBarcode.has(rawBorrower.toLowerCase())) {
          mbrid = memberIdByBarcode.get(rawBorrower.toLowerCase()) || 0;
        }
        const dedupeKey = `${copyid}|${mbrid}|${ymd}`;
        if (!seenBorrowKeys.has(dedupeKey)) {
          seenBorrowKeys.add(dedupeKey);
          circEvents.push({
            kind: 'borrow',
            ymd,
            yearMonth,
            year,
            copyid,
            bibid,
            mbrid,
            bookId: String(metaBook.id || ''),
          });
        }
      }

      const dailyCircMap = new Map<string, { borrows: number; returns: number }>();
      const yearlyCircMap = new Map<number, { borrows: number; returns: number }>();
      const monthBorrowCountMap = new Map<string, number>();
      const availableMonthSet = new Set<string>([todayBangkok.slice(0, 7)]);

      let totalBorrows = 0;
      let totalReturns = 0;

      for (const ev of circEvents) {
        availableMonthSet.add(ev.yearMonth);
        const dBucket = dailyCircMap.get(ev.ymd) || { borrows: 0, returns: 0 };
        const yBucket = yearlyCircMap.get(ev.year) || { borrows: 0, returns: 0 };
        if (ev.kind === 'borrow') {
          dBucket.borrows += 1;
          yBucket.borrows += 1;
          totalBorrows += 1;
          monthBorrowCountMap.set(ev.yearMonth, (monthBorrowCountMap.get(ev.yearMonth) || 0) + 1);
        } else {
          dBucket.returns += 1;
          yBucket.returns += 1;
          totalReturns += 1;
        }
        dailyCircMap.set(ev.ymd, dBucket);
        yearlyCircMap.set(ev.year, yBucket);
      }

      const availableMonths = Array.from(availableMonthSet).sort((a, b) => b.localeCompare(a));
      const rawMonthParam = String(req.query?.month || '').trim();
      const latestBorrowMonth =
        Array.from(monthBorrowCountMap.keys()).sort((a, b) => b.localeCompare(a))[0] ||
        todayBangkok.slice(0, 7);
      const selectedMonth =
        rawMonthParam === 'all' || /^\d{4}-\d{2}$/.test(rawMonthParam)
          ? rawMonthParam
          : latestBorrowMonth;

      const dailyCirculationTrend = Array.from(dailyCircMap.entries())
        .map(([date, c]) => ({ date, borrows: c.borrows, returns: c.returns }))
        .sort((a, b) => a.date.localeCompare(b.date));

      const yearlyBorrowingStats = Array.from(yearlyCircMap.entries())
        .map(([year, c]) => ({
          year,
          buddhistYear: year + 543,
          borrows: c.borrows,
          returns: c.returns,
        }))
        .sort((a, b) => a.year - b.year);

      const readerAgg = new Map<
        number,
        {
          mbrid: number;
          fullName: string;
          grade: string;
          gradeGroup: string;
          memberType: string;
          imageUrl: string;
          borrowCount: number;
          returnCount: number;
        }
      >();
      const borrowedBookAgg = new Map<
        string,
        {
          bookId: string;
          title: string;
          author: string;
          category: string;
          callNumber: string;
          coverImage: string;
          borrowCount: number;
        }
      >();

      let monthlyBorrows = 0;
      let monthlyReturns = 0;

      for (const ev of circEvents) {
        if (selectedMonth !== 'all' && ev.yearMonth !== selectedMonth) continue;

        if (ev.kind === 'borrow') {
          monthlyBorrows += 1;
          if (ev.mbrid > 0) {
            const info = memberInfoById.get(ev.mbrid) || {
              mbrid: ev.mbrid,
              fullName: `สมาชิก #${ev.mbrid}`,
              grade: 'ไม่ระบุระดับชั้น',
              gradeGroup: 'ไม่ระบุระดับชั้น',
              memberType: 'สมาชิกห้องสมุด',
              imageUrl: '',
            };
            const prevR = readerAgg.get(ev.mbrid) || { ...info, borrowCount: 0, returnCount: 0 };
            prevR.borrowCount += 1;
            readerAgg.set(ev.mbrid, prevR);
          }

          const matchedBook =
            (ev.bookId ? bookById.get(ev.bookId) : undefined) ||
            (ev.copyid > 0 ? bookByCopyId.get(ev.copyid) : undefined) ||
            (ev.bibid > 0 ? bookByBibId.get(ev.bibid) : undefined);
          const bKey = matchedBook ? String(matchedBook.id) : `copy_${ev.copyid || ev.bibid}`;
          const prevB = borrowedBookAgg.get(bKey) || {
            bookId: matchedBook ? String(matchedBook.id) : bKey,
            title: String(matchedBook?.title || `ทรัพยากร #${ev.copyid || ev.bibid}`),
            author: String(matchedBook?.author || ''),
            category: String(matchedBook?.category || 'ทั่วไป').trim() || 'ทั่วไป',
            callNumber: matchedBook ? formatFullCallNumber(matchedBook) || String(matchedBook.call_number || '') : '',
            coverImage: String(matchedBook?.cover_image || ''),
            borrowCount: 0,
          };
          prevB.borrowCount += 1;
          borrowedBookAgg.set(bKey, prevB);
        } else {
          monthlyReturns += 1;
          if (ev.mbrid > 0 && readerAgg.has(ev.mbrid)) {
            const prevR = readerAgg.get(ev.mbrid)!;
            prevR.returnCount += 1;
          }
        }
      }

      const monthlyTopReaders = Array.from(readerAgg.values())
        .filter((r) => r.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || b.returnCount - a.returnCount || a.fullName.localeCompare(b.fullName, 'th'))
        .slice(0, 100);

      const monthlyTopBorrowedBooks = Array.from(borrowedBookAgg.values())
        .filter((b) => b.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || a.title.localeCompare(b.title, 'th'))
        .slice(0, 20);

      const availableGrades = Array.from(allGradeGroupSet).sort((a, b) => a.localeCompare(b, 'th'));
      const availableRooms = Array.from(allRoomSet).sort((a, b) => a.localeCompare(b, 'th'));

      // Top Categories Book sorted by total borrow count (across all recorded borrows)
      const borrowedCatAgg = new Map<
        string,
        { category: string; borrowCount: number; bookIds: Set<string>; sampleBookId: string; sampleCoverImage: string }
      >();
      const isGoodCover = (v: unknown) => {
        const s = String(v || '').trim();
        return Boolean(s && s !== '-' && s !== 'null' && s !== 'undefined' && (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/') || s.startsWith('data:image/')));
      };
      for (const ev of circEvents) {
        if (ev.kind !== 'borrow') continue;
        const matchedBook =
          (ev.bookId ? bookById.get(ev.bookId) : undefined) ||
          (ev.copyid > 0 ? bookByCopyId.get(ev.copyid) : undefined) ||
          (ev.bibid > 0 ? bookByBibId.get(ev.bibid) : undefined);
        if (!matchedBook) continue;
        const rawCat = String(matchedBook.storage_location || matchedBook.category || '').trim();
        const catName = rawCat && rawCat !== '-' ? rawCat : 'ทั่วไป';
        const prev = borrowedCatAgg.get(catName) || {
          category: catName,
          borrowCount: 0,
          bookIds: new Set<string>(),
          sampleBookId: String(matchedBook.id || ''),
          sampleCoverImage: isGoodCover(matchedBook.cover_image) ? String(matchedBook.cover_image) : '',
        };
        prev.borrowCount += 1;
        if (matchedBook.id) prev.bookIds.add(String(matchedBook.id));
        if (!prev.sampleCoverImage && isGoodCover(matchedBook.cover_image)) {
          prev.sampleBookId = String(matchedBook.id || '');
          prev.sampleCoverImage = String(matchedBook.cover_image);
        }
        borrowedCatAgg.set(catName, prev);
      }
      const topBorrowedCategories = Array.from(borrowedCatAgg.values())
        .filter((c) => c.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || b.bookIds.size - a.bookIds.size || a.category.localeCompare(b.category, 'th'))
        .slice(0, 16)
        .map((c) => ({
          category: c.category,
          borrowCount: c.borrowCount,
          bookCount: c.bookIds.size,
          sampleBookId: c.sampleBookId,
          sampleCoverImage: c.sampleCoverImage,
        }));

      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      res.json({
        success: true,
        totals: {
          totalBooks,
          totalScans: scans.length,
          matchedScans,
          totalSearches: keywordLogEntries.length,
          totalViews,
          uniqueCategories: categoryDistribution.length,
          totalBorrows,
          totalReturns,
          monthlyBorrows,
          monthlyReturns,
          activeReadersMonth: monthlyTopReaders.length,
        },
        topSearchedKeywords,
        topSearchedBooks,
        categoryDistribution,
        topBorrowedCategories,
        activityTimeline,
        recentScans,
        dailyCirculationTrend,
        yearlyBorrowingStats,
        selectedMonth,
        availableMonths,
        availableGrades,
        availableRooms,
        monthlyTopReaders,
        monthlyTopBorrowedBooks,
        generatedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      res.status(500).json({
        success: false,
        error: 'ไม่สามารถโหลดข้อมูลสถิติและแนวโน้มได้',
      });
      return true;
    }
  }

  return false;
}

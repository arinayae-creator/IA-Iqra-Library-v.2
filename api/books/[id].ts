import crypto from 'crypto';
import { supabase } from '../../supabaseClient.js';
import fs from 'fs';
import path from 'path';
import { getBangkokTodayYmd } from '../../src/utils/lostBookBillingRules.js';
import {
  ensureLostBookProcessingFeeForMember,
  reconcileAllBillingNoticesWithMemberAccounts,
  resolveLostBookCase,
  upsertLostBookBillingNotice,
} from '../../server/fineBillingSyncService.js';
import { dispatchLinePushForMemberNotification } from '../../server/lineOaService.js';

function applySafeCors(req: any, res: any, methods: string) {
  const origin = String(req?.headers?.origin || '').trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim().toLowerCase();
  if (origin && host) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() === host) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {}
  }
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, X-Requested-With');
  res.setHeader('Cache-Control', 'no-store');
}

function b64UrlDecode(input: string): string {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, 'base64').toString('utf8');
}

function b64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

let cachedSigningSecret = '';
async function verifyVercelAdminBearer(req: any): Promise<boolean> {
  const headers: any = req?.headers || {};
  const auth = headers.authorization || headers.Authorization;
  let token = '';
  if (auth && typeof auth === 'string') {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) token = m[1].trim();
  }
  if (!token) {
    const cookieHeader = headers.cookie || headers.Cookie;
    const origin = String(headers.origin || headers.Origin || '').trim();
    const host = String(headers['x-forwarded-host'] || headers.host || headers.Host || '').split(',')[0].trim().toLowerCase();
    let sameOrigin = !origin;
    if (origin && host) {
      try { sameOrigin = new URL(origin).host.toLowerCase() === host; } catch { sameOrigin = false; }
    }
    if (cookieHeader && typeof cookieHeader === 'string' && sameOrigin) {
      for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx !== -1 && part.slice(0, idx).trim() === 'iab_admin_session') {
          token = decodeURIComponent(part.slice(idx + 1).trim());
          break;
        }
      }
    }
  }
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  let secret = String(process.env.SESSION_SECRET || '').trim() || cachedSigningSecret;
  if (!secret) {
    try {
      const { data } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'admin_session_secret')
        .maybeSingle();
      const s = String((data?.config_value as any)?.secret || '').trim();
      if (s.length >= 32) {
        cachedSigningSecret = s;
        secret = s;
      }
    } catch {}
  }
  if (!secret) return false;
  const [header, body, sig] = parts;
  const expected = b64UrlEncode(crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest());
  const aBuf = Buffer.from(sig, 'utf8');
  const bBuf = Buffer.from(expected, 'utf8');
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) return false;
  try {
    const parsed = JSON.parse(b64UrlDecode(body));
    if (!parsed || (parsed.role !== 'admin' && parsed.role !== 'librarian')) return false;
    if (typeof parsed.exp !== 'number' || Math.floor(Date.now() / 1000) >= parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

function formatAcc(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s || s === '-') return '';
  if (/^\d+$/.test(s) && s.length < 10) return s.padStart(10, '0');
  if (/^b\d+$/i.test(s)) return s.slice(1).padStart(10, '0');
  return s;
}

function bangkokTodayYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}

function addDaysYmd(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return bangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, days));
  return dt.toISOString().slice(0, 10);
}

function hashPosInt(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 100000000 + (Math.abs(h) % 1900000000);
}

function bangkokDbDatetime(isoOrDate?: string | null): string {
  const dt = isoOrDate ? new Date(isoOrDate) : new Date();
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(safe);
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hh = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year')}-${pick('month')}-${pick('day')} ${hh}:${pick('minute')}:${pick('second')}`;
}

function parseBookPriceNumber(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const m = String(raw).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return Number.isNaN(n) ? 0 : Math.max(0, n);
}

function resolveStatusCodeForApi(statusOrCode: unknown, statuses: any[] = []): string {
  const raw = String(statusOrCode || '').trim();
  if (!raw) return 'in';
  const lower = raw.toLowerCase();
  const byCode = (statuses || []).find((st: any) => String(st.code || '').trim().toLowerCase() === lower);
  if (byCode) return String(byCode.code).trim().toLowerCase();
  const byDesc = (statuses || []).find((st: any) => String(st.description || '').trim().toLowerCase() === lower);
  if (byDesc) return String(byDesc.code).trim().toLowerCase();
  if (lower.includes('รถเข็น') || lower.includes('รอขึ้นชั้น')) return 'crt';
  if (lower.includes('หาย') || lower.includes('สูญหาย') || lower.includes('lost')) return 'lst';
  if (lower.includes('ชำรุด') || lower.includes('ซ่อม') || lower.includes('mend') || lower.includes('damage')) return 'mnd';
  if (lower.includes('ถูกยืม') || lower.includes('checked out')) return 'out';
  if (lower.includes('จอง') || lower.includes('hold')) return 'hld';
  if (lower.includes('อยู่บนชั้น') || lower.includes('พร้อมให้บริการ')) return 'in';
  if (lower.includes('ไม่พร้อม') || lower.includes('จัดแสดง') || lower.includes('dis')) return 'dis';
  return 'in';
}

interface FullLibraryCalendarData {
  settingsRow: any | null;
  calRows: any[];
  holidaysConfig: any[];
  adminLibSettings: any | null;
}

function normalizeYmdStr(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dt);
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}

async function fetchFullLibraryCalendar(cfgMap?: Record<string, any>): Promise<FullLibraryCalendarData> {
  const needCfg = !cfgMap || (cfgMap.holidays === undefined && cfgMap.library_settings === undefined);
  const [setRes, calRes, cfgRes] = await Promise.all([
    supabase.from('settings').select('*').limit(1).then((r) => r, () => ({ data: [] as any[] })),
    supabase.from('calendar').select('create_dt, skip_fine, branch').then((r) => r, () => ({ data: [] as any[] })),
    needCfg
      ? supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['holidays', 'library_settings'])
          .then((r) => r, () => ({ data: [] as any[] }))
      : Promise.resolve({ data: [] as any[] }),
  ]);
  let holidaysConfig = Array.isArray(cfgMap?.holidays) ? cfgMap!.holidays : [];
  let adminLibSettings = cfgMap?.library_settings && typeof cfgMap.library_settings === 'object' ? cfgMap.library_settings : null;
  for (const row of cfgRes.data || []) {
    if (row.config_key === 'holidays' && Array.isArray(row.config_value)) holidaysConfig = row.config_value;
    else if (row.config_key === 'library_settings' && row.config_value && typeof row.config_value === 'object') adminLibSettings = row.config_value;
  }
  const settingsRow = Array.isArray(setRes.data) && setRes.data.length > 0 ? setRes.data[0] : null;
  const calRows = Array.isArray(calRes.data) ? calRes.data : [];
  return { settingsRow, calRows, holidaysConfig, adminLibSettings };
}

function buildClosedWeekdaysSet(cal: FullLibraryCalendarData): Set<number> {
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
  return closedWeekdays;
}

function countOverdueFineDaysWithCalendar(
  dueYmd: string,
  todayYmd: string,
  cal: FullLibraryCalendarData | null | undefined,
  libraryBranch?: string
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(todayYmd) || todayYmd <= dueYmd) {
    return 0;
  }
  if (!cal) {
    const diffMs = new Date(`${todayYmd}T00:00:00Z`).getTime() - new Date(`${dueYmd}T00:00:00Z`).getTime();
    return Math.max(0, Math.floor(diffMs / 86400000));
  }
  const branchKey = String(libraryBranch || '').trim();
  const fineHolidaySet = new Set<string>();
  for (const h of cal.calRows || []) {
    const hb = String(h?.branch || 'ทุกสาขา').trim();
    if (hb !== 'ทุกสาขา' && branchKey && hb !== branchKey) continue;
    const ymd = normalizeYmdStr(h?.create_dt);
    if (ymd && h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }
  for (const h of cal.holidaysConfig || []) {
    const hb = String(h?.branch || 'ทุกสาขา').trim();
    if (hb !== 'ทุกสาขา' && branchKey && hb !== branchKey) continue;
    const ymd = normalizeYmdStr(h?.date || h?.create_dt);
    if (ymd && h?.skipFine !== false && h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }
  const closedWeekdays = buildClosedWeekdaysSet(cal);
  const useHolidayForFine =
    cal.adminLibSettings?.useHolidayForFine !== undefined
      ? Boolean(cal.adminLibSettings.useHolidayForFine)
      : cal.settingsRow
        ? String(cal.settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
        : true;

  let count = 0;
  const cursor = new Date(`${dueYmd}T00:00:00Z`);
  const end = new Date(`${todayYmd}T00:00:00Z`);
  let guard = 0;
  while (cursor < end && guard < 3650) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
    const ymd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    if (useHolidayForFine && (fineHolidaySet.has(ymd) || closedWeekdays.has(dow))) continue;
    count++;
  }
  return count;
}

function calculateDueDateWithCalendar(
  baseYmd: string,
  loanDays: number,
  cal: FullLibraryCalendarData | null | undefined,
  libraryBranch?: string
): string {
  const rawDue = addDaysYmd(baseYmd, Math.max(1, loanDays));
  if (!cal) return rawDue;
  const useHolidayForReturn =
    cal.adminLibSettings?.useHolidayForReturnDate !== undefined
      ? Boolean(cal.adminLibSettings.useHolidayForReturnDate)
      : cal.settingsRow
        ? String(cal.settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
        : true;
  if (!useHolidayForReturn) return rawDue;
  const branchKey = String(libraryBranch || '').trim();
  const returnHolidaySet = new Set<string>();
  for (const h of cal.calRows || []) {
    const hb = String(h?.branch || 'ทุกสาขา').trim();
    if (hb !== 'ทุกสาขา' && branchKey && hb !== branchKey) continue;
    const ymd = normalizeYmdStr(h?.create_dt);
    if (ymd) returnHolidaySet.add(ymd);
  }
  for (const h of cal.holidaysConfig || []) {
    const hb = String(h?.branch || 'ทุกสาขา').trim();
    if (hb !== 'ทุกสาขา' && branchKey && hb !== branchKey) continue;
    const ymd = normalizeYmdStr(h?.date || h?.create_dt);
    if (ymd && h?.skipReturnDate !== false) returnHolidaySet.add(ymd);
  }
  const closedWeekdays = buildClosedWeekdaysSet(cal);
  const cursor = new Date(`${rawDue}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime())) return rawDue;
  let guard = 0;
  while (guard < 60) {
    const ymd = cursor.toISOString().slice(0, 10);
    if (!returnHolidaySet.has(ymd) && !closedWeekdays.has(cursor.getUTCDay())) return ymd;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
  }
  return cursor.toISOString().slice(0, 10);
}

async function resolveStaffInfo(
  operatorUsername?: string,
  operatorName?: string
): Promise<{ userid: number | null; fullName: string }> {
  const u = String(operatorUsername || '').trim();
  const n = String(operatorName || '').trim();
  const uLow = u.toLowerCase();
  const nLow = n.toLowerCase();
  if (uLow || nLow) {
    try {
      const { data } = await supabase.from('staff').select('userid, username, first_name, last_name');
      for (const s of data || []) {
        const su = String(s.username || '').trim().toLowerCase();
        const sfull = `${s.first_name || ''} ${s.last_name || ''}`.trim();
        const sfullLow = sfull.toLowerCase();
        if ((uLow && su === uLow) || (nLow && (sfullLow === nLow || su === nLow))) {
          return { userid: Number(s.userid) || null, fullName: sfull || u || n || 'เจ้าหน้าที่ห้องสมุด' };
        }
      }
    } catch {}
  }
  return { userid: null, fullName: n || u || 'เจ้าหน้าที่ห้องสมุด' };
}

async function resolveStaffUserId(operatorUsername?: string, operatorName?: string): Promise<number | null> {
  const info = await resolveStaffInfo(operatorUsername, operatorName);
  return info.userid;
}

function resolveBookIds(book: any): { bibid: number; copyid: number } {
  const accRaw = formatAcc(book?.accession_no) || String(book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = digits.length > 0 && digits.length <= 8 ? parseInt(digits, 10) : 0;
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = hashPosInt(String(book?.id || accRaw || Date.now()));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid).trim().toLowerCase();
  const bibid = book?.isbn || book?.title ? hashPosInt(bibKey) : copyid;
  return { bibid, copyid };
}

async function findBookByCodeOrId(codeOrId: string, explicitBookId?: string): Promise<any | null> {
  if (explicitBookId) {
    const { data } = await supabase.from('books').select('*').eq('id', String(explicitBookId)).maybeSingle();
    if (data) return data;
  }
  const raw = String(codeOrId || '').trim();
  if (!raw) return null;
  const acc10 = formatAcc(raw);
  const acc8 = /^\d+$/.test(raw) && raw.length < 8 ? raw.padStart(8, '0') : '';
  const stripped = raw.replace(/^0+/, '');
  const candidates = Array.from(new Set([raw, acc10, acc8, stripped].filter(Boolean)));
  for (const col of ['accession_no', 'barcode', 'id', 'isbn']) {
    const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
    if (data && data.length > 0) return data[0];
  }
  return null;
}

async function loadCopyMetaAndConfigs(keys: string[]): Promise<{ cfgMap: Record<string, any>; copyMeta: Record<string, any> }> {
  const allKeys = Array.from(new Set(['copy_metadata', 'book_copy_metadata', ...keys]));
  const { data } = await supabase
    .from('system_admin_configs')
    .select('config_key, config_value')
    .in('config_key', allKeys);
  const cfgMap: Record<string, any> = {};
  for (const row of data || []) cfgMap[row.config_key] = row.config_value;
  const legacy = cfgMap.book_copy_metadata && typeof cfgMap.book_copy_metadata === 'object' ? cfgMap.book_copy_metadata : {};
  const primary = cfgMap.copy_metadata && typeof cfgMap.copy_metadata === 'object' ? cfgMap.copy_metadata : {};
  return { cfgMap, copyMeta: { ...legacy, ...primary } };
}

function isCheckedOutStatus(statusVal: string, statuses: any[]): boolean {
  const s = String(statusVal || '').trim().toLowerCase();
  if (!s) return false;
  if (s === 'out' || s === 'checked_out' || s === 'borrowed' || s.includes('ยืมออก') || s.includes('ถูกยืม')) return true;
  return (statuses || []).some(
    (st: any) => String(st.code || '').trim().toLowerCase() === 'out' && String(st.description || '').trim().toLowerCase() === s
  );
}

export default async function handler(req: any, res: any) {
  applySafeCors(req, res, 'GET,OPTIONS,POST,PUT,DELETE');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const { id } = req.query;
  if (!id) {
    return res.status(400).json({ success: false, error: 'Book ID is required' });
  }

  const actionKey = String(id).trim().toLowerCase();

  // Require Admin Bearer token for all mutating operations on /api/books/*
  if (req.method !== 'GET') {
    const isAdmin = await verifyVercelAdminBearer(req);
    if (!isAdmin) {
      return res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนดำเนินการ',
      });
    }
  }

  // 0a. GET /api/books/auto-enrich-status (direct handler to prevent Vercel [id].ts route collision)
  if (req.method === 'GET' && actionKey === 'auto-enrich-status') {
    try {
      const { data: cfgRow, error: cfgErr } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'cover_auto_enrich_status')
        .maybeSingle();
      if (cfgErr) {
        return res.status(500).json({ success: false, error: `ไม่สามารถอ่านสถานะการดึงปกอัตโนมัติได้: ${cfgErr.message}` });
      }
      const status =
        cfgRow?.config_value && typeof cfgRow.config_value === 'object'
          ? cfgRow.config_value
          : { isRunning: false, total: 0, processed: 0, updated: 0, failed: 0, lastRunAt: null };
      return res.status(200).json({ success: true, ...status });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถอ่านสถานะการดึงปกอัตโนมัติได้' });
    }
  }

  // 0b. POST /api/books/auto-enrich-covers (direct handler to prevent Vercel [id].ts route collision)
  if (req.method === 'POST' && actionKey === 'auto-enrich-covers') {
    try {
      const lookupCoverUrl = async (titleRaw: string, isbnRaw = '', authorRaw = ''): Promise<string> => {
        const cleanIsbn = String(isbnRaw || '').replace(/[^0-9X]/gi, '');
        const cleanTitle = String(titleRaw || '').split('/')[0].split('=')[0].trim();
        const cleanAuthor = String(authorRaw || '').replace(/\.$/, '').trim();
        const queries: string[] = [];
        if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
        if (cleanTitle) {
          queries.push(`intitle:${cleanTitle}${cleanAuthor && cleanAuthor !== '-' ? ` inauthor:${cleanAuthor}` : ''}`);
          queries.push(cleanTitle);
        }
        for (const q of queries) {
          try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 4500);
            const r = await fetch(
              `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3`,
              { signal: ctrl.signal }
            );
            clearTimeout(t);
            if (r.ok) {
              const j: any = await r.json();
              for (const item of j?.items || []) {
                const links = item?.volumeInfo?.imageLinks;
                const rawUrl = links?.large || links?.medium || links?.thumbnail || links?.smallThumbnail || '';
                if (rawUrl) return String(rawUrl).replace(/^http:/i, 'https:').replace('&edge=curl', '');
              }
            }
          } catch {}
        }
        if (cleanIsbn.length >= 10) {
          try {
            const olUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 3500);
            const headRes = await fetch(olUrl, { method: 'HEAD', signal: ctrl.signal });
            clearTimeout(t);
            if (headRes.ok) return olUrl;
          } catch {}
        }
        return '';
      };

      const maxBatch = Math.min(Math.max(Number(req.body?.limit || 12), 1), 20);
      const { data: missingBooks, error: loadErr } = await supabase
        .from('books')
        .select('id, title, author, isbn, cover_image')
        .or('cover_image.is.null,cover_image.eq.')
        .limit(maxBatch);
      if (loadErr) {
        return res.status(500).json({ success: false, error: `ไม่สามารถดึงรายการหนังสือที่ยังไม่มีปกได้: ${loadErr.message}` });
      }
      const targets = Array.isArray(missingBooks) ? missingBooks : [];
      let updated = 0;
      let failed = 0;
      const warnings: string[] = [];
      const nowIso = new Date().toISOString();
      for (const bk of targets) {
        const url = await lookupCoverUrl(bk.title, bk.isbn, bk.author);
        if (url) {
          const [updBookRes, updCustRes] = await Promise.all([
            supabase.from('books').update({ cover_image: url, updated_at: nowIso }).eq('id', bk.id),
            supabase.from('book_customizations').upsert({ id: bk.id, cover_image: url, updated_at: nowIso }, { onConflict: 'id' }),
          ]);
          if (updBookRes.error || updCustRes.error) {
            failed += 1;
            warnings.push(`บันทึกปกหนังสือ "${bk.title || bk.id}" ไม่สำเร็จ: ${updBookRes.error?.message || updCustRes.error?.message}`);
          } else {
            updated += 1;
          }
        } else {
          failed += 1;
        }
      }
      const statusPayload = {
        isRunning: false,
        total: targets.length,
        processed: targets.length,
        updated,
        failed,
        lastRunAt: nowIso,
      };
      const { error: statusErr } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'cover_auto_enrich_status', config_value: statusPayload, updated_at: nowIso },
        { onConflict: 'config_key' }
      );
      if (statusErr) {
        warnings.push(`บันทึกสถานะ cover_auto_enrich_status ไม่สำเร็จ: ${statusErr.message}`);
      }
      return res.status(200).json({
        success: true,
        message: `ดึงรูปหน้าปกอัตโนมัติสำเร็จ ${updated}/${targets.length} รายการ`,
        ...statusPayload,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถดึงรูปหน้าปกอัตโนมัติได้' });
    }
  }

  // 1. GET /api/books/lookup-identifier
  if (req.method === 'GET' && actionKey === 'lookup-identifier') {
    try {
      const q = String(req.query?.q || req.query?.code || req.query?.isbn || '').trim();
      if (!q) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุเลข ISBN บาร์โค้ด หรือเลขทะเบียน' });
      }
      const matched = await findBookByCodeOrId(q);
      if (!matched) {
        return res.status(200).json({ success: true, found: false, book: null });
      }
      const [{ copyMeta }, customRes, isAdmin] = await Promise.all([
        loadCopyMetaAndConfigs([]),
        supabase.from('book_customizations').select('*').eq('id', matched.id).maybeSingle(),
        verifyVercelAdminBearer(req).catch(() => false),
      ]);
      const merged: any = { ...matched };
      if (customRes.data) {
        for (const [k, v] of Object.entries(customRes.data)) {
          if (v !== null && v !== undefined && v !== '') merged[k] = v;
        }
      }
      const acc = formatAcc(merged.accession_no || merged.barcode);
      const meta = copyMeta[merged.id] || (acc ? copyMeta[`acc_${acc}`] : undefined) || {};
      const full = { ...merged, ...meta, accession_no: acc || merged.accession_no || '' };
      if (!isAdmin) {
        delete full.borrower_name;
        delete full.borrower_id;
        delete full.borrower_grade;
        delete full.checked_out_by;
      }
      return res.status(200).json({ success: true, found: true, book: full });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ค้นหาข้อมูลไม่สำเร็จ' });
    }
  }

  // 2. POST /api/books/return
  if (req.method === 'POST' && actionKey === 'return') {
    try {
      const { code, bookId, operatorUsername, operatorName: explicitOperatorName } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
      }

      const matchedBook = await findBookByCodeOrId(rawCode, bookId ? String(bookId) : undefined);
      if (!matchedBook) {
        return res.status(404).json({
          success: false,
          error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด / เลขทะเบียน "${rawCode}" ในระบบ`,
        });
      }

      const [statusRes, { cfgMap, copyMeta }, customRes] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        loadCopyMetaAndConfigs(['return_cart_logs', 'member_fines', 'holidays', 'library_settings', 'opac_member_notifications']),
        supabase.from('book_customizations').select('status').eq('id', matchedBook.id).maybeSingle(),
      ]);

      const statuses = statusRes.data || [];
      const rawAcc = String(matchedBook.accession_no || matchedBook.barcode || '').trim();
      const accFmt = formatAcc(rawAcc);
      const meta =
        copyMeta[matchedBook.id] ||
        (accFmt ? copyMeta[`acc_${accFmt}`] : undefined) ||
        (rawAcc ? copyMeta[`acc_${rawAcc}`] : undefined) ||
        {};

      const prevStatus = String(customRes?.data?.status || matchedBook.status || '').trim();
      const lostStatusDesc = String(
        statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'lst')?.description || ''
      ).trim();
      const isCurrentlyLost = Boolean(
        prevStatus &&
          ((lostStatusDesc && prevStatus === lostStatusDesc) ||
            /สูญหาย|หนังสือหาย|\blost\b|^lst$/i.test(prevStatus))
      );

      if (isCurrentlyLost) {
        const nowIso = new Date().toISOString();
        const staffInfo = await resolveStaffInfo(operatorUsername, explicitOperatorName);
        const operatorName = staffInfo.fullName;
        const resolution = await resolveLostBookCase({
          supabase,
          bookId: matchedBook.id,
          barcode: accFmt || rawCode,
          title: matchedBook.title || '',
          resolutionType: 'found_book',
          operatorName,
          statuses,
        });

        const cleanedCopyDetail = String(meta.copy_detail || matchedBook.copy_detail || '')
          .replace(/\s*\|\s*แจ้งหายโดย[^|]*/g, '')
          .replace(/^แจ้งหายโดย[^|]*(\|\s*)?/g, '')
          .trim();

        const clearedEntry = {
          ...meta,
          copy_detail: cleanedCopyDetail,
          borrower_name: '',
          borrower_grade: '',
          borrower_id: '',
          due_date: '',
          checkout_date: '',
          checked_out_by: '',
          renewal_count: 0,
          returned_at: nowIso,
          updated_at: nowIso,
        };
        copyMeta[matchedBook.id] = clearedEntry;
        if (accFmt) copyMeta[`acc_${accFmt}`] = clearedEntry;
        if (rawAcc && rawAcc !== accFmt) copyMeta[`acc_${rawAcc}`] = clearedEntry;

        const remarkParts: string[] = ['พบหนังสือหาย — เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการอัตโนมัติ'];
        if (resolution.voidedReceiptNos.length > 0) {
          remarkParts.push(`ยกเลิกใบเสร็จ ${resolution.voidedReceiptNos.join(', ')} (พบหนังสือ)`);
        }
        if (resolution.remainingOverdueAmount > 0) {
          remarkParts.push(`คงเหลือค่าปรับเกินกำหนด ฿${resolution.remainingOverdueAmount.toFixed(2)}`);
        }
        const remark = remarkParts.join(' · ');

        const existingLogs: any[] = Array.isArray(cfgMap.return_cart_logs) ? cfgMap.return_cart_logs : [];
        const newLog = {
          id: `rc_${Date.now()}`,
          book_id: matchedBook.id,
          bookId: matchedBook.id,
          barcode: accFmt || rawCode,
          accession_no: accFmt || rawCode,
          title: matchedBook.title || '',
          author: matchedBook.author || '',
          borrower_name: String(matchedBook.borrower_name || meta.borrower_name || '').trim(),
          borrower_grade: String(matchedBook.borrower_grade || meta.borrower_grade || '').trim(),
          borrower_id: String(matchedBook.borrower_id || meta.borrower_id || '').trim(),
          due_date: String(matchedBook.due_date || meta.due_date || '').trim().slice(0, 10),
          returned_at: nowIso,
          overdue_days: 0,
          fine_amount: resolution.remainingOverdueAmount,
          operator_name: operatorName,
          previous_status: prevStatus,
          current_status: resolution.targetBookStatus,
          new_status: resolution.targetBookStatus,
          remark,
        };
        const nextLogs = [newLog, ...existingLogs].slice(0, 300);

        await supabase.from('system_admin_configs').upsert(
          [
            { config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso },
            { config_key: 'return_cart_logs', config_value: nextLogs, updated_at: nowIso },
          ],
          { onConflict: 'config_key' }
        );

        const updatedBook = {
          ...matchedBook,
          ...clearedEntry,
          status: resolution.targetBookStatus,
        };

        return res.status(200).json({
          success: true,
          wasLostBook: true,
          lostResolution: resolution,
          book: updatedBook,
          previousStatus: prevStatus,
          newStatus: resolution.targetBookStatus,
          fineAmount: resolution.remainingOverdueAmount,
          operatorName,
          remark,
          logEntry: newLog,
          returnLog: newLog,
        });
      }

      if (!isCheckedOutStatus(prevStatus, statuses)) {
        return res.json({
          success: false,
          notCheckedOut: true,
          code: 'NOT_CHECKED_OUT',
          book: { ...matchedBook, ...meta },
          currentStatus: prevStatus,
          error: 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป',
        });
      }

      const crtRow = statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'crt');
      const returnStatus = String(crtRow?.description || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ').trim();
      const nowIso = new Date().toISOString();
      const nowBangkokDt = bangkokDbDatetime(nowIso);
      const todayYmd = bangkokTodayYmd();
      const fullCal = await fetchFullLibraryCalendar(cfgMap);

      const borrowerId = String(matchedBook.borrower_id || meta.borrower_id || '').trim();
      const borrowerName = String(matchedBook.borrower_name || meta.borrower_name || '').trim();
      const borrowerGrade = String(matchedBook.borrower_grade || meta.borrower_grade || '').trim();
      const dueDateStr = String(matchedBook.due_date || meta.due_date || '').trim().slice(0, 10);
      const dailyRate = Number(matchedBook.fine_per_day ?? meta.fine_per_day ?? 1) || 1;

      const overdueDays =
        /^\d{4}-\d{2}-\d{2}$/.test(dueDateStr) && todayYmd > dueDateStr
          ? countOverdueFineDaysWithCalendar(dueDateStr, todayYmd, fullCal, matchedBook.library_branch)
          : 0;
      const fineAmount = Number((overdueDays * dailyRate).toFixed(2));
      const staffInfo = await resolveStaffInfo(operatorUsername, explicitOperatorName);
      const operatorName = staffInfo.fullName;

      let resolvedMbrid: number | null = null;
      if (borrowerId) {
        if (/^\d+$/.test(borrowerId)) {
          const { data: mRow } = await supabase.from('member').select('mbrid').eq('mbrid', Number(borrowerId)).limit(1);
          if (mRow && mRow.length > 0) resolvedMbrid = Number(mRow[0].mbrid);
        }
        if (!resolvedMbrid) {
          const { data: mBar } = await supabase.from('member').select('mbrid').eq('barcode_nmbr', borrowerId).limit(1);
          if (mBar && mBar.length > 0) resolvedMbrid = Number(mBar[0].mbrid);
        }
      }

      const clearedEntry = {
        ...meta,
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        due_date: '',
        checkout_date: '',
        checked_out_by: '',
        renewal_count: 0,
        returned_at: nowIso,
        updated_at: nowIso,
      };
      copyMeta[matchedBook.id] = clearedEntry;
      if (accFmt) copyMeta[`acc_${accFmt}`] = clearedEntry;
      if (rawAcc && rawAcc !== accFmt) copyMeta[`acc_${rawAcc}`] = clearedEntry;

      const remark =
        fineAmount > 0 ? `มีค่าปรับ ${fineAmount.toFixed(2)} บาท (เกินกำหนด ${overdueDays} วัน)` : 'คืนตรงกำหนด';
      const existingLogs: any[] = Array.isArray(cfgMap.return_cart_logs) ? cfgMap.return_cart_logs : [];
      const newLog = {
        id: `rc_${Date.now()}`,
        book_id: matchedBook.id,
        bookId: matchedBook.id,
        barcode: accFmt || rawCode,
        accession_no: accFmt || rawCode,
        title: matchedBook.title || '',
        author: matchedBook.author || '',
        call_number: matchedBook.call_number || '',
        storage_location: matchedBook.storage_location || matchedBook.category || '',
        borrower_name: borrowerName,
        borrower_grade: borrowerGrade,
        borrower_id: borrowerId,
        due_date: dueDateStr,
        returned_at: nowIso,
        overdue_days: overdueDays,
        daily_rate: dailyRate,
        fine_amount: fineAmount,
        operator_name: operatorName,
        previous_status: prevStatus,
        current_status: returnStatus,
        new_status: returnStatus,
        remark,
      };
      const nextLogs = [newLog, ...existingLogs].slice(0, 300);

      const cfgUpserts: any[] = [
        { config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso },
        { config_key: 'return_cart_logs', config_value: nextLogs, updated_at: nowIso },
      ];

      if (fineAmount > 0) {
        const prevFines: any[] = Array.isArray(cfgMap.member_fines) ? cfgMap.member_fines : [];
        const fineEntry = {
          id: `fine_${matchedBook.id}_${Date.now()}`,
          member_key: (borrowerId || `${borrowerName}_${borrowerGrade}`.trim() || matchedBook.id).toLowerCase(),
          borrower_name: borrowerName || 'ไม่ระบุชื่อผู้ยืม',
          borrower_grade: borrowerGrade,
          borrower_id: borrowerId || (resolvedMbrid ? String(resolvedMbrid) : ''),
          book_id: matchedBook.id,
          barcode: accFmt || rawCode,
          title: matchedBook.title || '',
          due_date: dueDateStr,
          returned_at: nowIso,
          overdue_days: overdueDays,
          daily_rate: dailyRate,
          amount: fineAmount,
          status: 'unpaid',
          operator_name: operatorName,
          note: remark,
        };
        cfgUpserts.push({ config_key: 'member_fines', config_value: [fineEntry, ...prevFines].slice(0, 1000), updated_at: nowIso });
      }

      const { bibid, copyid } = resolveBookIds(matchedBook);
      const [bookUpdRes, custUpdRes, cfgUpdRes, returnHistRes, holdQueueRes] = await Promise.all([
        supabase.from('books').update({ status: returnStatus, updated_at: nowIso }).eq('id', matchedBook.id),
        supabase.from('book_customizations').upsert({ id: matchedBook.id, status: returnStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase.from('system_admin_configs').upsert(cfgUpserts, { onConflict: 'config_key' }),
        supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'crt',
          status_begin_dt: nowBangkokDt,
          due_back_dt: dueDateStr ? `${dueDateStr} 00:00:00` : null,
          mbrid: resolvedMbrid,
          renewal_count: 0,
          user_id: staffInfo.userid,
        }),
        supabase.from('biblio_hold').select('*').eq('copyid', copyid).order('hold_begin_dt', { ascending: true }).limit(1),
      ]);
      if (bookUpdRes.error) {
        return res.status(500).json({ success: false, error: `อัปเดตสถานะหนังสือไม่สำเร็จ: ${bookUpdRes.error.message}` });
      }
      if (custUpdRes.error) {
        return res.status(500).json({ success: false, error: `อัปเดตสถานะตัวเล่ม (book_customizations) ไม่สำเร็จ: ${custUpdRes.error.message}` });
      }
      if (cfgUpdRes.error) {
        console.error('[POST /api/books/return] system_admin_configs upsert error:', cfgUpdRes.error.message);
      }
      if (returnHistRes?.error) {
        console.warn('[POST /api/books/return] biblio_status_hist insert warning:', returnHistRes.error.message);
      }

      if (resolvedMbrid) {
        await supabase.from('member').update({ last_activity_dt: nowBangkokDt }).eq('mbrid', resolvedMbrid);
      }

      if (fineAmount > 0 && resolvedMbrid) {
        const { data: maxTx } = await supabase
          .from('member_account')
          .select('transid')
          .eq('mbrid', resolvedMbrid)
          .order('transid', { ascending: false })
          .limit(1);
        const nextTransId = maxTx && maxTx.length > 0 ? Number(maxTx[0].transid) + 1 : 1;
        const { error: accInsErr } = await supabase.from('member_account').insert({
          mbrid: resolvedMbrid,
          transid: nextTransId,
          create_dt: nowBangkokDt,
          create_userid: staffInfo.userid || 1,
          transaction_type_cd: '+c',
          amount: fineAmount,
          description: `ค่าปรับคืนหนังสือเกินกำหนด ${overdueDays} วัน: ${matchedBook.title || accFmt} (barcode=${accFmt || rawCode})`,
        });
        if (accInsErr) {
          console.error('[POST /api/books/return] member_account insert error:', accInsErr.message);
        } else {
          try {
            await reconcileAllBillingNoticesWithMemberAccounts(
              supabase,
              operatorName || 'ระบบคืนหนังสือ'
            );
          } catch (recErr: any) {
            console.warn('[POST /api/books/return] billing notice sync warning:', recErr?.message || recErr);
          }
        }
      }

      // Record member return & next-hold pickup_ready notifications (non-fatal)
      try {
        const notifStore: Record<string, any[]> =
          cfgMap.opac_member_notifications && typeof cfgMap.opac_member_notifications === 'object'
            ? { ...cfgMap.opac_member_notifications }
            : {};
        let notifChanged = false;
        const lineTasks: PromiseLike<any>[] = [];
        if (resolvedMbrid) {
          const returnMsg =
            fineAmount > 0
              ? `รับคืนหนังสือ "${matchedBook.title || accFmt}" แล้ว มีค่าปรับเกินกำหนด ${overdueDays} วัน (${fineAmount.toFixed(2)} บาท)`
              : `รับคืนหนังสือ "${matchedBook.title || accFmt}" เรียบร้อยแล้ว`;
          const mk = String(resolvedMbrid);
          const list = Array.isArray(notifStore[mk]) ? [...notifStore[mk]] : [];
          const retEventId = `mn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          list.unshift({
            id: retEventId,
            type: 'return',
            severity: fineAmount > 0 ? 'warning' : 'success',
            title: 'รับคืนหนังสือเรียบร้อยแล้ว',
            message: returnMsg,
            bookId: matchedBook.id,
            bookTitle: matchedBook.title || '',
            createdAt: nowIso,
            read: false,
          });
          notifStore[mk] = list.slice(0, 60);
          notifChanged = true;
          lineTasks.push(
            supabase.from('member_notifications').upsert(
              [
                {
                  id: retEventId,
                  mbrid: resolvedMbrid,
                  type: 'return',
                  severity: fineAmount > 0 ? 'warning' : 'success',
                  title: 'รับคืนหนังสือเรียบร้อยแล้ว',
                  message: returnMsg,
                  book_id: String(matchedBook.id || '').slice(0, 80) || null,
                  book_title: String(matchedBook.title || '').slice(0, 500) || null,
                  is_read: false,
                  is_dismissed: false,
                  created_at: nowIso,
                },
              ],
              { onConflict: 'id' }
            ),
            dispatchLinePushForMemberNotification(supabase, {
              mbrid: resolvedMbrid,
              type: 'return',
              title: 'รับคืนหนังสือเรียบร้อยแล้ว',
              message: returnMsg,
            })
          );
        }
        const nextHold = Array.isArray(holdQueueRes?.data) && holdQueueRes.data.length > 0 ? holdQueueRes.data[0] : null;
        if (nextHold && Number(nextHold.mbrid) > 0) {
          const pickupMsg = `หนังสือ "${matchedBook.title || accFmt}" ถูกส่งคืนเข้าห้องสมุดแล้ว กรุณาติดต่อรับหนังสือที่เคาน์เตอร์บริการ`;
          const hk = String(nextHold.mbrid);
          const list = Array.isArray(notifStore[hk]) ? [...notifStore[hk]] : [];
          const pickEventId = `mn_pick_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          list.unshift({
            id: pickEventId,
            type: 'pickup_ready',
            severity: 'success',
            title: 'หนังสือที่คุณจองพร้อมรับแล้ว',
            message: pickupMsg,
            bookId: matchedBook.id,
            bookTitle: matchedBook.title || '',
            createdAt: nowIso,
            read: false,
          });
          notifStore[hk] = list.slice(0, 60);
          notifChanged = true;
          lineTasks.push(
            supabase.from('member_notifications').upsert(
              [
                {
                  id: pickEventId,
                  mbrid: Number(nextHold.mbrid),
                  type: 'pickup_ready',
                  severity: 'success',
                  title: 'หนังสือที่คุณจองพร้อมรับแล้ว',
                  message: pickupMsg,
                  book_id: String(matchedBook.id || '').slice(0, 80) || null,
                  book_title: String(matchedBook.title || '').slice(0, 500) || null,
                  is_read: false,
                  is_dismissed: false,
                  created_at: nowIso,
                },
              ],
              { onConflict: 'id' }
            ),
            dispatchLinePushForMemberNotification(supabase, {
              mbrid: Number(nextHold.mbrid),
              type: 'pickup_ready',
              title: 'หนังสือที่คุณจองพร้อมรับแล้ว',
              message: pickupMsg,
            })
          );
        }
        if (notifChanged) {
          lineTasks.push(
            supabase.from('system_admin_configs').upsert(
              { config_key: 'opac_member_notifications', config_value: notifStore, updated_at: nowIso },
              { onConflict: 'config_key' }
            )
          );
        }
        if (lineTasks.length > 0) {
          await Promise.allSettled(lineTasks);
        }
      } catch {}

      return res.status(200).json({
        success: true,
        book: {
          ...matchedBook,
          status: returnStatus,
          borrower_name: '',
          borrower_grade: '',
          borrower_id: '',
          due_date: '',
          checkout_date: '',
          renewal_count: 0,
          updated_at: nowIso,
        },
        previousStatus: prevStatus,
        newStatus: returnStatus,
        borrowerName,
        borrowerGrade,
        borrowerId,
        operatorName,
        remark,
        overdueDays,
        dailyRate,
        fineAmount,
        logEntry: newLog,
        returnLog: newLog,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถรับคืนหนังสือได้' });
    }
  }

  // 3. POST /api/books/checkout (full validation + holiday-aware due date + hold fulfillment)
  if (req.method === 'POST' && actionKey === 'checkout') {
    try {
      const { code, bookId, borrowerName, borrowerGrade, borrowerId, dueDate, finePerDay, operatorName, operatorUsername, overrideLimit } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
      }
      const targetBook = await findBookByCodeOrId(rawCode, bookId ? String(bookId) : undefined);
      if (!targetBook) {
        return res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในระบบ` });
      }
      const { bibid, copyid } = resolveBookIds(targetBook);
      const [statusRes, { cfgMap, copyMeta }, customRes, holdRes] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        loadCopyMetaAndConfigs(['holidays', 'library_settings']),
        supabase.from('book_customizations').select('status').eq('id', targetBook.id).maybeSingle(),
        supabase.from('biblio_hold').select('*').eq('copyid', copyid).order('hold_begin_dt', { ascending: true }),
      ]);
      const statuses = statusRes.data || [];
      const curStatus = String(customRes?.data?.status || targetBook.status || '').trim();
      if (isCheckedOutStatus(curStatus, statuses)) {
        return res.status(400).json({ success: false, error: `หนังสือ "${targetBook.title}" มีสถานะถูกยืมออกอยู่แล้ว` });
      }

      // Resolve member if borrowerId provided
      const bIdStr = String(borrowerId || '').trim();
      let memberRow: any = null;
      if (bIdStr) {
        if (/^\d+$/.test(bIdStr)) {
          const { data } = await supabase.from('member').select('*').eq('mbrid', Number(bIdStr)).maybeSingle();
          if (data) memberRow = data;
        }
        if (!memberRow) {
          const { data } = await supabase.from('member').select('*').eq('barcode_nmbr', bIdStr).maybeSingle();
          if (data) memberRow = data;
        }
      }
      const resolvedMbrid = memberRow ? Number(memberRow.mbrid) : (/^\d+$/.test(bIdStr) ? Number(bIdStr) : null);

      if (memberRow && String(memberRow.is_active || 'Y').toUpperCase() === 'N') {
        return res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกระงับการใช้งาน ไม่สามารถยืมหนังสือได้' });
      }
      if (!overrideLimit && resolvedMbrid) {
        const [{ data: accRows }, { data: privRows }] = await Promise.all([
          supabase.from('member_account').select('amount').eq('mbrid', resolvedMbrid),
          supabase.from('checkout_privs').select('*').eq('classification', Number(memberRow?.classification || 1)),
        ]);
        const fineBal = Number((accRows || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
        if (fineBal > 0.009) {
          return res.status(400).json({
            success: false,
            error: `สมาชิกมียอดค่าปรับค้างชำระ ${fineBal.toFixed(2)} บาท กรุณาชำระค่าปรับก่อนยืมหนังสือ`,
          });
        }
        const activeHolds = holdRes.data || [];
        if (activeHolds.length > 0 && Number(activeHolds[0].mbrid) !== resolvedMbrid) {
          return res.status(400).json({
            success: false,
            error: `หนังสือ "${targetBook.title}" ถูกจองไว้โดยสมาชิกรายอื่น (คิวแรก mbrid #${activeHolds[0].mbrid})`,
          });
        }
        const maxPrivLimit = Math.max(0, ...((privRows || []).map((p: any) => Number(p.checkout_limit || 0))));
        if (maxPrivLimit > 0) {
          const curLoans = Object.values(copyMeta).filter(
            (m: any) =>
              m &&
              String(m.borrower_id || '').trim() &&
              (String(m.borrower_id).trim() === String(resolvedMbrid) ||
                (memberRow?.barcode_nmbr && String(m.borrower_id).trim() === String(memberRow.barcode_nmbr).trim()))
          ).length;
          // Deduplicate acc_ mirror entries by dividing or counting unique book keys
          const uniqueActiveBookIds = new Set<string>();
          for (const [k, m] of Object.entries(copyMeta)) {
            if (k.startsWith('acc_') || !m || typeof m !== 'object') continue;
            const bid = String((m as any).borrower_id || '').trim();
            if (bid && (bid === String(resolvedMbrid) || (memberRow?.barcode_nmbr && bid === String(memberRow.barcode_nmbr).trim()))) {
              uniqueActiveBookIds.add(k);
            }
          }
          if (uniqueActiveBookIds.size >= maxPrivLimit && curLoans >= maxPrivLimit) {
            return res.status(400).json({
              success: false,
              error: `สมาชิกยืมหนังสือครบตามสิทธิ์แล้ว (${uniqueActiveBookIds.size}/${maxPrivLimit} เล่ม)`,
            });
          }
        }
      }

      const outRow = statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'out');
      const outStatus = String(outRow?.description || 'ถูกยืมออก').trim();
      const todayYmd = bangkokTodayYmd();
      const checkoutCal = await fetchFullLibraryCalendar(cfgMap);
      const finalDue =
        normalizeYmdStr(dueDate) ||
        calculateDueDateWithCalendar(todayYmd, 7, checkoutCal, targetBook.library_branch);
      const nowIso = new Date().toISOString();
      const nowBangkokDt = bangkokDbDatetime(nowIso);
      const accFmt = formatAcc(targetBook.accession_no || targetBook.barcode);
      const existingMeta = copyMeta[targetBook.id] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
      const rate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay)) ? Number(finePerDay) : 1;
      const staffInfo = await resolveStaffInfo(operatorUsername, operatorName);
      const metaEntry = {
        ...existingMeta,
        borrower_name: String(borrowerName || '').trim(),
        borrower_grade: String(borrowerGrade || '').trim(),
        borrower_id: resolvedMbrid ? String(resolvedMbrid) : bIdStr,
        checkout_date: todayYmd,
        due_date: finalDue,
        fine_per_day: rate,
        checked_out_by: staffInfo.fullName,
        renewal_count: 0,
        updated_at: nowIso,
      };
      copyMeta[targetBook.id] = metaEntry;
      if (accFmt) copyMeta[`acc_${accFmt}`] = metaEntry;

      const ops: PromiseLike<any>[] = [
        supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', targetBook.id),
        supabase.from('book_customizations').upsert({ id: targetBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase.from('system_admin_configs').upsert({ config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso }, { onConflict: 'config_key' }),
        supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'out',
          status_begin_dt: nowBangkokDt,
          due_back_dt: `${finalDue} 00:00:00`,
          mbrid: resolvedMbrid,
          renewal_count: 0,
          user_id: staffInfo.userid,
        }),
      ];
      if (resolvedMbrid) {
        ops.push(supabase.from('biblio_hold').delete().eq('mbrid', resolvedMbrid).eq('copyid', copyid));
        ops.push(supabase.from('member').update({ last_activity_dt: nowBangkokDt }).eq('mbrid', resolvedMbrid));
      }
      const [bookUpdRes, , , checkoutHistRes] = await Promise.all(ops);
      if (bookUpdRes?.error) {
        return res.status(500).json({ success: false, error: `บันทึกสถานะยืมไม่สำเร็จ: ${bookUpdRes.error.message}` });
      }
      if (checkoutHistRes?.error) {
        console.warn('[POST /api/books/checkout] biblio_status_hist insert warning:', checkoutHistRes.error.message);
      }

      // Real-time OPAC Bell + LINE OA notification on checkout (non-fatal)
      if (resolvedMbrid) {
        const checkoutMsg = `คุณได้ยืมหนังสือ "${targetBook.title || accFmt}" กำหนดส่งคืนวันที่ ${finalDue}`;
        const checkoutEvtId = `evt_checkout_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await Promise.allSettled([
          supabase.from('member_notifications').upsert(
            [
              {
                id: checkoutEvtId,
                mbrid: resolvedMbrid,
                type: 'checkout',
                severity: 'info',
                title: 'ทำรายการยืมหนังสือสำเร็จ',
                message: checkoutMsg,
                book_id: String(targetBook.id || '').slice(0, 80) || null,
                book_title: String(targetBook.title || '').slice(0, 500) || null,
                is_read: false,
                is_dismissed: false,
                created_at: nowIso,
              },
            ],
            { onConflict: 'id' }
          ),
          dispatchLinePushForMemberNotification(supabase, {
            mbrid: resolvedMbrid,
            type: 'checkout',
            title: 'ทำรายการยืมหนังสือสำเร็จ',
            message: checkoutMsg,
          }),
        ]);
      }

      return res.status(200).json({
        success: true,
        book: { ...targetBook, status: outStatus, ...metaEntry, updated_at: nowIso },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถบันทึกการยืมหนังสือได้' });
    }
  }

  // 4. POST /api/books/shelve (supports shelveAll, logIds, bookIds + clears return_cart_logs)
  if (req.method === 'POST' && actionKey === 'shelve') {
    try {
      const { bookIds, bookId, code, logIds, shelveAll, operatorUsername, operatorName } = req.body || {};
      const [statusRes, { cfgMap }, staffInfo] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        loadCopyMetaAndConfigs(['return_cart_logs']),
        resolveStaffInfo(operatorUsername, operatorName),
      ]);
      const statuses = statusRes.data || [];
      const inRow = statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'in');
      const inStatus = String(inRow?.description || 'อยู่บนชั้น').trim();
      const crtRow = statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'crt');
      const crtDesc = String(crtRow?.description || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ').trim();
      const isCrtStatus = (st: unknown) => {
        const s = String(st || '').trim().toLowerCase();
        return s === 'crt' || s === crtDesc.toLowerCase() || s.includes('รถเข็น') || s.includes('รอขึ้นชั้น');
      };

      const existingLogs: any[] = Array.isArray(cfgMap.return_cart_logs) ? cfgMap.return_cart_logs : [];
      const targetLogIdSet = new Set<string>(Array.isArray(logIds) ? logIds.map((x: any) => String(x || '').trim()).filter(Boolean) : []);
      const targetBookIdSet = new Set<string>();
      if (Array.isArray(bookIds)) {
        for (const x of bookIds) {
          const s = String(x || '').trim();
          if (s) targetBookIdSet.add(s);
        }
      }
      if (bookId) targetBookIdSet.add(String(bookId).trim());
      if (code) targetBookIdSet.add(String(code).trim());

      if (shelveAll) {
        for (const l of existingLogs) {
          if (l && !l.shelved_at && !l.shelvedAt) {
            const bid = String(l.book_id || l.bookId || l.barcode || '').trim();
            if (bid) targetBookIdSet.add(bid);
            if (l.id) targetLogIdSet.add(String(l.id));
          }
        }
        const { data: crtBooks } = await supabase.from('books').select('id, status');
        for (const cb of crtBooks || []) {
          if (isCrtStatus(cb.status) && cb.id) targetBookIdSet.add(String(cb.id));
        }
      } else if (targetLogIdSet.size > 0) {
        for (const l of existingLogs) {
          if (l?.id && targetLogIdSet.has(String(l.id))) {
            const bid = String(l.book_id || l.bookId || l.barcode || '').trim();
            if (bid) targetBookIdSet.add(bid);
          }
        }
      }

      const idsToShelve = Array.from(targetBookIdSet).filter(Boolean);
      if (idsToShelve.length === 0) {
        return res.status(200).json({
          success: true,
          shelvedCount: 0,
          newStatus: inStatus,
          status: inStatus,
          updatedBooks: [],
          books: [],
          logs: existingLogs.filter((l: any) => l && !l.shelved_at && !l.shelvedAt),
        });
      }

      const nowIso = new Date().toISOString();
      const nowBangkokDt = bangkokDbDatetime(nowIso);
      const shelved: any[] = [];
      const shelvedBookIdSet = new Set<string>();
      const resolvedTargets: Array<{ bk: any; bibid: number; copyid: number }> = [];
      for (const rawTarget of idsToShelve.slice(0, 200)) {
        const bk = await findBookByCodeOrId(rawTarget, rawTarget);
        if (!bk) continue;
        const { bibid, copyid } = resolveBookIds(bk);
        resolvedTargets.push({ bk, bibid, copyid });
      }

      // Resolve true mbrid from latest 'crt' history row so member history / OPAC / reports immediately update to "อยู่บนชั้น"
      const targetCopyIds = resolvedTargets.map((t) => t.copyid).filter((n) => n > 0);
      const latestCrtMbridByCopy = new Map<number, number>();
      if (targetCopyIds.length > 0) {
        const { data: crtHistRows } = await supabase
          .from('biblio_status_hist')
          .select('copyid, mbrid, status_cd, status_begin_dt')
          .in('copyid', targetCopyIds)
          .in('status_cd', ['crt', 'CRT'])
          .order('status_begin_dt', { ascending: false })
          .limit(Math.max(100, targetCopyIds.length * 4));
        for (const hr of crtHistRows || []) {
          const cid = Number(hr.copyid || 0);
          const mid = Number(hr.mbrid || 0);
          if (cid > 0 && mid > 0 && !latestCrtMbridByCopy.has(cid)) {
            latestCrtMbridByCopy.set(cid, mid);
          }
        }
      }

      for (const { bk, bibid, copyid } of resolvedTargets) {
        let shelveMbrid = latestCrtMbridByCopy.get(copyid) || 0;
        if (!shelveMbrid) {
          const logMatch = existingLogs.find(
            (l: any) => l && (String(l.book_id || l.bookId || '') === String(bk.id)) && l.borrower_id
          );
          if (logMatch?.borrower_id) {
            const rawBid = String(logMatch.borrower_id).trim();
            const { data: mBar } = await supabase.from('member').select('mbrid').eq('barcode_nmbr', rawBid).limit(1);
            if (mBar && mBar.length > 0) {
              shelveMbrid = Number(mBar[0].mbrid);
            } else {
              const parsedM = parseInt(rawBid, 10);
              if (!Number.isNaN(parsedM) && String(parsedM) === rawBid) {
                const { data: mRow } = await supabase.from('member').select('mbrid').eq('mbrid', parsedM).limit(1);
                if (mRow && mRow.length > 0) shelveMbrid = Number(mRow[0].mbrid);
              }
            }
          }
        }

        const [bkUpdRes, custUpdRes, shelveHistRes] = await Promise.all([
          supabase.from('books').update({ status: inStatus, updated_at: nowIso }).eq('id', bk.id),
          supabase.from('book_customizations').upsert({ id: bk.id, status: inStatus, updated_at: nowIso }, { onConflict: 'id' }),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'in',
            status_begin_dt: nowBangkokDt,
            mbrid: shelveMbrid,
            renewal_count: 0,
            user_id: staffInfo.userid,
          }),
        ]);
        if (bkUpdRes.error) {
          return res.status(500).json({
            success: false,
            error: `ไม่สามารถบันทึกสถานะ "${inStatus}" ลงฐานข้อมูลได้: ${bkUpdRes.error.message}`,
          });
        }
        if (custUpdRes.error) {
          return res.status(500).json({
            success: false,
            error: `ไม่สามารถบันทึกสถานะตัวเล่มลงฐานข้อมูลได้: ${custUpdRes.error.message}`,
          });
        }
        if (shelveHistRes?.error) {
          console.warn('[POST /api/books/shelve] biblio_status_hist insert warning:', shelveHistRes.error.message);
        }
        shelvedBookIdSet.add(String(bk.id));
        shelved.push({ ...bk, status: inStatus, updated_at: nowIso });
      }

      const nextLogs = existingLogs.map((l: any) => {
        if (!l) return l;
        const lBid = String(l.book_id || l.bookId || '').trim();
        const lId = String(l.id || '').trim();
        if (shelveAll || (lId && targetLogIdSet.has(lId)) || (lBid && shelvedBookIdSet.has(lBid))) {
          return { ...l, shelved_at: nowIso, current_status: inStatus, new_status: inStatus };
        }
        return l;
      });
      const { error: cartUpdErr } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'return_cart_logs', config_value: nextLogs, updated_at: nowIso },
        { onConflict: 'config_key' }
      );
      if (cartUpdErr) {
        return res.status(500).json({
          success: false,
          error: `อัปเดตรายการรถเข็นคืนหนังสือไม่สำเร็จ: ${cartUpdErr.message}`,
        });
      }
      const remainingActiveLogs = nextLogs.filter((l: any) => l && !l.shelved_at && !l.shelvedAt);

      return res.status(200).json({
        success: true,
        shelvedCount: shelved.length,
        newStatus: inStatus,
        status: inStatus,
        updatedBooks: shelved,
        books: shelved,
        logs: remainingActiveLogs,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถนำหนังสือขึ้นชั้นได้' });
    }
  }

  // 5. POST /api/books/report-lost
  if (req.method === 'POST' && actionKey === 'report-lost') {
    try {
      const {
        bookId,
        code,
        type,
        targetStatus,
        mbrid,
        bookPrice,
        fineAmount,
        note,
        operatorUsername,
        operatorName: explicitOperatorName,
      } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุหนังสือที่ต้องการแจ้งชำรุด/สูญหาย' });
      }
      const bk = await findBookByCodeOrId(rawCode, bookId ? String(bookId) : undefined);
      if (!bk) {
        return res.status(404).json({ success: false, error: 'ไม่พบหนังสือรายการนี้ในฐานข้อมูล' });
      }

      const [statusRes, customRes, { copyMeta, cfgMap }, staffInfo] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        supabase.from('book_customizations').select('*').eq('id', bk.id).maybeSingle(),
        loadCopyMetaAndConfigs(['member_damage_lost', 'member_fines', 'holidays', 'library_settings']),
        resolveStaffInfo(operatorUsername, explicitOperatorName),
      ]);
      const fullCal = await fetchFullLibraryCalendar(cfgMap);

      const statuses = statusRes.data || [];
      const customData = (customRes?.data as any) || {};
      const accFmt = formatAcc(customData.accession_no || bk.accession_no || customData.barcode || bk.barcode);
      const prevMeta = copyMeta[bk.id] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
      const mergedBook: any = { ...bk };
      for (const [k, v] of Object.entries(customData)) {
        if (v !== null && v !== undefined && v !== '') mergedBook[k] = v;
      }
      const existingBook: any = { ...mergedBook, ...prevMeta };
      const previousStatus = String(existingBook.status || '').trim();
      const isCheckedOut = isCheckedOutStatus(previousStatus, statuses);

      const isLost =
        type !== undefined && type !== null && String(type).trim() !== ''
          ? String(type).toLowerCase().includes('lost') || String(type).includes('หาย')
          : !String(targetStatus || '').includes('ชำรุด') && !String(targetStatus || '').includes('ซ่อม');
      const statusCd = isLost ? 'lst' : 'mnd';
      const lstRow = statuses.find(
        (st: any) =>
          String(st.code || '').trim().toLowerCase() === statusCd ||
          (isLost && String(st.description || '').includes('สูญหาย'))
      );
      const newStatus =
        (targetStatus && String(targetStatus).trim()) ||
        String(lstRow?.description || (isLost ? 'สูญหาย' : 'ชำรุด/ซ่อมแซม')).trim();

      const accDisplay = accFmt || String(existingBook.barcode || rawCode).trim();
      const borrowerName = String(existingBook.borrower_name || '').trim();
      const borrowerGrade = String(existingBook.borrower_grade || '').trim();
      const borrowerId = String(existingBook.borrower_id || '').trim();
      const dueDateStr = String(existingBook.due_date || '').trim().slice(0, 10);
      let checkoutDateStr = String(existingBook.checkout_date || '').trim().slice(0, 10);
      const todayYmd = getBangkokTodayYmd();

      const dailyRate =
        existingBook.fine_per_day !== null &&
        existingBook.fine_per_day !== undefined &&
        !Number.isNaN(Number(existingBook.fine_per_day))
          ? Number(existingBook.fine_per_day)
          : 1;
      let overdueDays = 0;
      let overdueFine = 0;
      if (isCheckedOut && dueDateStr && todayYmd > dueDateStr) {
        overdueDays = countOverdueFineDaysWithCalendar(
          dueDateStr,
          todayYmd,
          fullCal,
          existingBook.library_branch
        );
        overdueFine = Number((overdueDays * dailyRate).toFixed(2));
      }

      const existingPriceNum = parseBookPriceNumber(existingBook.price ?? customData.price ?? bk.price);
      const suppliedPriceNum = parseBookPriceNumber(
        bookPrice !== undefined && bookPrice !== null && String(bookPrice).trim() !== ''
          ? bookPrice
          : fineAmount
      );
      const finalPrice = suppliedPriceNum > 0 ? suppliedPriceNum : existingPriceNum;

      if (isLost && finalPrice <= 0) {
        return res.status(200).json({
          success: false,
          requirePrice: true,
          code: 'PRICE_REQUIRED',
          book: existingBook,
          isCheckedOut,
          borrowerName,
          borrowerGrade,
          borrowerId,
          dueDate: dueDateStr,
          overdueDays,
          overdueFine,
          error: `หนังสือ "${existingBook.title}" ยังไม่ได้ระบุราคาในระบบ กรุณาระบุราคาหนังสือก่อนส่งข้อมูลแจ้งหาย`,
        });
      }

      const nowIso = new Date().toISOString();
      const nowBangkokDt = bangkokDbDatetime(nowIso);
      const noteStr = String(note || '').trim();
      const finalPriceStr = finalPrice > 0 ? String(finalPrice) : String(existingBook.price || '');

      // Resolve borrower mbrid (explicit mbrid, or borrowerId by mbrid / barcode_nmbr, or borrowerName)
      let resolvedMbrid: number | null = mbrid && Number(mbrid) > 0 ? Number(mbrid) : null;
      if (!resolvedMbrid && isCheckedOut && (borrowerId || borrowerName)) {
        if (borrowerId) {
          if (/^\d+$/.test(borrowerId)) {
            const { data: mRow } = await supabase
              .from('member')
              .select('mbrid')
              .eq('mbrid', Number(borrowerId))
              .limit(1);
            if (mRow && mRow.length > 0) resolvedMbrid = Number(mRow[0].mbrid);
          }
          if (!resolvedMbrid) {
            const { data: mBar } = await supabase
              .from('member')
              .select('mbrid')
              .eq('barcode_nmbr', borrowerId)
              .limit(1);
            if (mBar && mBar.length > 0) resolvedMbrid = Number(mBar[0].mbrid);
          }
        }
        if (!resolvedMbrid && borrowerName) {
          const parts = borrowerName
            .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
            .trim()
            .split(/\s+/);
          if (parts[0]) {
            const { data: mNameRows } = await supabase
              .from('member')
              .select('mbrid, first_name, last_name')
              .ilike('first_name', `%${parts[0]}%`)
              .limit(10);
            const matched = (mNameRows || []).find((r: any) => {
              const full = `${r.first_name || ''} ${r.last_name || ''}`.trim();
              return borrowerName.includes(full) || full.includes(parts.join(' '));
            });
            if (matched) resolvedMbrid = Number(matched.mbrid);
          }
        }
      }

      const lostIncidentId = `lost_${bk.id}_${Date.now()}`;
      const recordedTransactions: any[] = [];
      let processingFeeAdded = 0;
      let syncedBillingNotice: any = null;

      // Record lost-book fine, overdue fine, 50 THB processing fee, and consolidated billing notice
      if (resolvedMbrid && (isCheckedOut || Number(mbrid || 0) > 0)) {
        let lostChargeCode = '+n';
        let overdueChargeCode = '+c';
        try {
          const { data: txTypes } = await supabase.from('transaction_type_dm').select('code, description');
          const plusTypes = (txTypes || []).filter((t: any) => String(t.code || '').trim().startsWith('+'));
          const lostType =
            plusTypes.find((t: any) => String(t.code || '').trim().toLowerCase() === '+n') ||
            plusTypes.find((t: any) => /หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(t.description || '')));
          if (lostType?.code) lostChargeCode = String(lostType.code).trim();
          const overType =
            plusTypes.find((t: any) => String(t.code || '').trim().toLowerCase() === '+c') ||
            plusTypes.find(
              (t: any) =>
                /เกินกำหนด|ค้างส่ง|overdue/i.test(String(t.description || '')) &&
                !/หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(t.description || ''))
            );
          if (overType?.code) overdueChargeCode = String(overType.code).trim();
        } catch {}

        const syncWarnings: string[] = [];
        const { data: maxTx } = await supabase
          .from('member_account')
          .select('transid')
          .eq('mbrid', resolvedMbrid)
          .order('transid', { ascending: false })
          .limit(1);
        let nextTransId = maxTx && maxTx.length > 0 ? Number(maxTx[0].transid) + 1 : 1;

        if (finalPrice > 0) {
          const txBookRow = {
            mbrid: resolvedMbrid,
            transid: nextTransId++,
            create_dt: nowBangkokDt,
            create_userid: staffInfo.userid || 1,
            transaction_type_cd: lostChargeCode,
            amount: finalPrice,
            description: `${isLost ? 'แจ้งหนังสือหาย' : 'ค่าซ่อมหนังสือชำรุด'}: ${existingBook.title || accDisplay} (barcode=${accDisplay})${noteStr ? ` - ${noteStr}` : ''}`,
          };
          const { data: insertedBookTx, error: bookTxErr } = await supabase
            .from('member_account')
            .insert(txBookRow)
            .select('*')
            .maybeSingle();
          if (bookTxErr) {
            console.error('[POST /api/books/report-lost] member_account book fine insert error:', bookTxErr);
            syncWarnings.push(`บันทึกค่าชดใช้หนังสือลงบัญชีสมาชิกไม่สำเร็จ: ${bookTxErr.message}`);
          } else if (insertedBookTx) {
            recordedTransactions.push(insertedBookTx);
          }
        }

        if (overdueFine > 0) {
          const txOverRow = {
            mbrid: resolvedMbrid,
            transid: nextTransId++,
            create_dt: nowBangkokDt,
            create_userid: staffInfo.userid || 1,
            transaction_type_cd: overdueChargeCode,
            amount: overdueFine,
            description: `ค่าปรับเกินกำหนด ${overdueDays} วัน (แจ้งหนังสือหาย): ${existingBook.title || accDisplay} (barcode=${accDisplay})`,
          };
          const { data: insertedOverTx, error: overTxErr } = await supabase
            .from('member_account')
            .insert(txOverRow)
            .select('*')
            .maybeSingle();
          if (overTxErr) {
            console.error('[POST /api/books/report-lost] member_account overdue insert error:', overTxErr);
            syncWarnings.push(`บันทึกค่าปรับเกินกำหนดลงบัญชีสมาชิกไม่สำเร็จ: ${overTxErr.message}`);
          } else if (insertedOverTx) {
            recordedTransactions.push(insertedOverTx);
          }
          // Overdue fine from a lost-book report is consolidated directly inside the LIB-* damaged_lost billing notice
          // (do NOT insert a standalone fine_lost_* record into legacy member_fines, which would create a duplicate INV-* notice).
        }

        if (isLost) {
          try {
            const procRes = await ensureLostBookProcessingFeeForMember({
              supabase,
              mbrid: resolvedMbrid,
              targetRoundDate: todayYmd,
              createUserId: staffInfo.userid || 1,
              forceForTargetDate: true,
            });
            for (const pr of procRes.insertedRows || []) {
              recordedTransactions.push(pr);
              processingFeeAdded = Number((processingFeeAdded + Math.abs(Number(pr.amount || 0))).toFixed(2));
            }
          } catch (procErr: any) {
            console.error('[POST /api/books/report-lost] processing fee sync error:', procErr);
            syncWarnings.push(`ไม่สามารถสร้างรายการค่าดำเนินการแจ้งหนังสือหายอัตโนมัติได้: ${procErr?.message || String(procErr)}`);
          }

          if (!checkoutDateStr && resolvedMbrid) {
            try {
              const { copyid: lookupCopyId } = resolveBookIds(existingBook);
              const { data: outHist } = await supabase
                .from('biblio_status_hist')
                .select('status_begin_dt')
                .eq('mbrid', resolvedMbrid)
                .eq('copyid', lookupCopyId)
                .eq('status_cd', 'out')
                .order('status_begin_dt', { ascending: false })
                .limit(1);
              if (outHist && outHist.length > 0 && outHist[0].status_begin_dt) {
                checkoutDateStr = String(outHist[0].status_begin_dt).trim().slice(0, 10);
              }
            } catch {}
          }

          try {
            const ntcRes = await upsertLostBookBillingNotice({
              supabase,
              mbrid: resolvedMbrid,
              roundDate: todayYmd,
              incidentId: lostIncidentId,
              book: {
                bookId: bk.id,
                barcode: accDisplay,
                coverImage: existingBook.cover_image || '',
                title: existingBook.title || '-',
                author: existingBook.author || '',
                isbn: existingBook.isbn || '',
                publisher: existingBook.publisher || '',
                publicationYear: existingBook.publication_year || '',
                price: finalPrice,
                incidentId: lostIncidentId,
                borrowedAt: checkoutDateStr || undefined,
                dueDate: dueDateStr,
                overdueDays,
                overdueFine,
              },
              overdueDays,
              overdueFine,
              operatorName: staffInfo.fullName,
            });
            syncedBillingNotice = ntcRes;
          } catch (ntcErr: any) {
            console.error('[POST /api/books/report-lost] billing notice sync error:', ntcErr);
            syncWarnings.push(`ไม่สามารถสร้าง/อัปเดตใบแจ้งหนี้หนังสือหายได้: ${ntcErr?.message || String(ntcErr)}`);
          }
        }

        const { error: memberActErr } = await supabase
          .from('member')
          .update({ last_activity_dt: nowBangkokDt })
          .eq('mbrid', resolvedMbrid);
        if (memberActErr) {
          console.warn('[POST /api/books/report-lost] member last_activity_dt update warning:', memberActErr.message);
        }
        (req as any).__lostSyncWarnings = syncWarnings;
      }

      let resolvedReporterName = borrowerName;
      if (!resolvedReporterName && resolvedMbrid) {
        try {
          const { data: mInfo } = await supabase
            .from('member')
            .select('first_name, last_name')
            .eq('mbrid', resolvedMbrid)
            .maybeSingle();
          if (mInfo) {
            resolvedReporterName = `${String((mInfo as any).first_name || '').trim()} ${String((mInfo as any).last_name || '').trim()}`.trim();
          }
        } catch {}
      }
      if (!resolvedReporterName) {
        resolvedReporterName = staffInfo.fullName;
      }
      const cleanReporterName = resolvedReporterName
        .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      const prevDetailRaw = String(prevMeta.copy_detail || existingBook.copy_detail || '').trim();
      const prevDetailClean = prevDetailRaw === '-' ? '' : prevDetailRaw;
      const lostDetailTag = isLost && cleanReporterName ? `แจ้งหายโดย ${cleanReporterName}` : '';
      const nextCopyDetail = lostDetailTag
        ? !prevDetailClean || /^แจ้งหายโดย\b/.test(prevDetailClean)
          ? lostDetailTag
          : prevDetailClean.includes(lostDetailTag)
            ? prevDetailClean
            : `${prevDetailClean} · ${lostDetailTag}`
        : prevDetailClean;

      const clearedMeta = {
        ...prevMeta,
        copy_detail: nextCopyDetail,
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        due_date: '',
        checkout_date: '',
        fine_per_day: null,
        checked_out_by: '',
        renewal_count: 0,
        returned_at: isCheckedOut ? nowIso : prevMeta.returned_at || '',
        updated_at: nowIso,
      };
      copyMeta[bk.id] = clearedMeta;
      if (accFmt) copyMeta[`acc_${accFmt}`] = clearedMeta;

      const totalRecordedFine = Number((finalPrice + overdueFine + processingFeeAdded).toFixed(2));
      const dmgList = Array.isArray(cfgMap.member_damage_lost)
        ? [...cfgMap.member_damage_lost]
        : Array.isArray((cfgMap.member_damage_lost as any)?.records)
          ? [...(cfgMap.member_damage_lost as any).records]
          : [];
      const dmgRecord = {
        id: lostIncidentId,
        book_id: bk.id,
        barcode: accDisplay,
        title: existingBook.title || '-',
        author: existingBook.author || '',
        isbn: existingBook.isbn || '',
        publisher: existingBook.publisher || '',
        publication_year: existingBook.publication_year || '',
        cover_image: existingBook.cover_image || '',
        type: isLost ? 'แจ้งหาย' : 'แจ้งชำรุด',
        status: newStatus,
        mbrid: resolvedMbrid,
        borrower_name: borrowerName || resolvedReporterName || '',
        price: finalPrice,
        checkout_date: checkoutDateStr,
        borrowed_at: checkoutDateStr,
        due_date: dueDateStr,
        overdue_days: overdueDays,
        overdue_fine: overdueFine,
        processing_fee: processingFeeAdded,
        fine_amount: totalRecordedFine,
        paid_amount: 0,
        unpaid_amount: totalRecordedFine,
        notice_id: syncedBillingNotice?.id || '',
        notice_no: syncedBillingNotice?.noticeNo || '',
        round_date: todayYmd,
        note:
          noteStr ||
          `แจ้งหนังสือหาย (ราคาหนังสือ ${finalPrice} บาท${processingFeeAdded > 0 ? ` + ค่าดำเนินการ ${processingFeeAdded} บาท` : ''}${overdueFine > 0 ? ` + ค่าปรับเกินกำหนด ${overdueFine} บาท` : ''})`,
        operator_name: staffInfo.fullName,
        reported_at: nowIso,
      };
      const nextDmg = [dmgRecord, ...dmgList].slice(0, 500);
      const { bibid, copyid } = resolveBookIds(existingBook);

      const [bookUpdRes, custUpdRes, cfgUpdRes, lostHistRes] = await Promise.all([
        supabase
          .from('books')
          .update({ status: newStatus, ...(finalPriceStr ? { price: finalPriceStr } : {}), updated_at: nowIso })
          .eq('id', bk.id),
        supabase.from('book_customizations').upsert(
          { id: bk.id, status: newStatus, updated_at: nowIso },
          { onConflict: 'id' }
        ),
        supabase.from('system_admin_configs').upsert(
          [
            { config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso },
            { config_key: 'member_damage_lost', config_value: nextDmg, updated_at: nowIso },
          ],
          { onConflict: 'config_key' }
        ),
        supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: statusCd,
          status_begin_dt: nowBangkokDt,
          due_back_dt: dueDateStr ? `${dueDateStr} 00:00:00` : null,
          mbrid: resolvedMbrid,
          renewal_count: Number(prevMeta?.renewal_count || 0),
          user_id: staffInfo.userid,
        }),
      ]);
      const finalWarnings: string[] = Array.isArray((req as any).__lostSyncWarnings) ? [...(req as any).__lostSyncWarnings] : [];
      if (bookUpdRes?.error || cfgUpdRes?.error) {
        return res.status(500).json({
          success: false,
          error: `ไม่สามารถบันทึกสถานะหนังสือสูญหาย/ชำรุดลงฐานข้อมูลได้: ${bookUpdRes?.error?.message || cfgUpdRes?.error?.message}`,
          warnings: finalWarnings,
        });
      }
      if (custUpdRes?.error) {
        finalWarnings.push(`อัปเดต book_customizations ไม่สำเร็จ: ${custUpdRes.error.message}`);
      }
      if (lostHistRes?.error) {
        console.warn('[POST /api/books/report-lost] biblio_status_hist insert warning:', lostHistRes.error.message);
        finalWarnings.push(`บันทึกประวัติสถานะหนังสือ (biblio_status_hist) ไม่สำเร็จ: ${lostHistRes.error.message}`);
      }

      const updatedBook = {
        ...existingBook,
        ...clearedMeta,
        status: newStatus,
        price: finalPriceStr,
        copy_detail: nextCopyDetail,
        updated_at: nowIso,
      };

      if (resolvedMbrid) {
        const lostMsg = `บันทึกแจ้งหนังสือสูญหาย/ชำรุดเรื่อง "${existingBook.title || ''}"${totalRecordedFine > 0 ? ` ยอดค่าปรับ/ค่าชดเชย ${totalRecordedFine.toFixed(2)} บาท` : ''}`;
        await Promise.allSettled([
          dispatchLinePushForMemberNotification(supabase, {
            mbrid: resolvedMbrid,
            type: 'fine',
            title: 'แจ้งรายการหนังสือสูญหาย/ชำรุด',
            message: lostMsg,
          }),
        ]);
      }

      return res.status(200).json({
        success: true,
        book: updatedBook,
        previousStatus,
        newStatus,
        wasCheckedOut: isCheckedOut,
        borrowerName,
        resolvedMbrid,
        bookPrice: finalPrice,
        overdueDays,
        overdueFine,
        processingFeeAdded,
        totalRecordedFine,
        recordedTransactions,
        record: dmgRecord,
        billingNotice: syncedBillingNotice,
        ...(finalWarnings.length > 0 ? { warnings: finalWarnings } : {}),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถบันทึกแจ้งชำรุด/สูญหายได้' });
    }
  }

  // 6. GET /api/books/:id
  if (req.method === 'GET') {
    try {
      const [{ data: supaBook }, customRes, { copyMeta }, isAdmin] = await Promise.all([
        supabase.from('books').select('*').eq('id', String(id)).maybeSingle(),
        supabase.from('book_customizations').select('*').eq('id', String(id)).maybeSingle(),
        loadCopyMetaAndConfigs([]),
        verifyVercelAdminBearer(req).catch(() => false),
      ]);

      let baseBook: any = supaBook || null;
      if (!baseBook) {
        const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
        if (fs.existsSync(cachePath)) {
          const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
          if (parsed && Array.isArray(parsed.books)) {
            baseBook = parsed.books.find((b: any) => b.id === id) || null;
          }
        }
      }
      if (!baseBook) {
        return res.status(404).json({ success: false, error: 'Book not found' });
      }

      const merged: any = { ...baseBook };
      if (customRes.data) {
        for (const [k, v] of Object.entries(customRes.data)) {
          if (v !== null && v !== undefined && v !== '') merged[k] = v;
        }
      }
      const acc = formatAcc(merged.accession_no || merged.barcode);
      const meta = copyMeta[merged.id] || (acc ? copyMeta[`acc_${acc}`] : undefined) || {};
      const enriched: any = { ...merged, ...meta, accession_no: acc || merged.accession_no || '' };
      if (!isAdmin) {
        delete enriched.borrower_name;
        delete enriched.borrower_id;
        delete enriched.borrower_grade;
        delete enriched.checked_out_by;
      }
      return res.status(200).json({ success: true, book: enriched });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 7. PUT /api/books/:id (CHECKED_OUT_LOCKED guard, loud error reporting, full metadata/recommended/MARC/sibling sync)
  if (req.method === 'PUT') {
    try {
      const bookData = req.body || {};
      const updated_at = new Date().toISOString();
      const [{ data: existingRow }, statusRes, { cfgMap, copyMeta }] = await Promise.all([
        supabase.from('books').select('*').eq('id', String(id)).maybeSingle(),
        supabase.from('biblio_status_dm').select('code, description'),
        loadCopyMetaAndConfigs(['recommended_book_ids', 'return_cart_logs']),
      ]);
      const statuses = statusRes.data || [];
      if (
        existingRow &&
        bookData.status !== undefined &&
        String(bookData.status || '').trim() !== String(existingRow.status || '').trim() &&
        isCheckedOutStatus(String(existingRow.status || ''), statuses) &&
        !bookData.forceStatusOverride
      ) {
        return res.status(409).json({
          success: false,
          code: 'CHECKED_OUT_LOCKED',
          error: 'ไม่สามารถเปลี่ยนสถานะหนังสือที่กำลังถูกยืมออกได้ กรุณาดำเนินการผ่านเมนูรับคืนหรือแจ้งหายแทน',
        });
      }

      const accFmt = formatAcc(bookData.accession_no || bookData.barcode || existingRow?.accession_no);
      const raw505 = bookData['505 Contents'] ?? bookData.note_contents_505;
      const val505 = raw505 !== undefined ? (String(raw505 || '').trim() === '-' ? null : String(raw505 || '').trim() || null) : undefined;

      const supaUpdatePayload: any = {
        ...(bookData.title !== undefined ? { title: bookData.title } : {}),
        ...(bookData.subtitle !== undefined ? { subtitle: bookData.subtitle } : {}),
        ...(bookData.author !== undefined ? { author: bookData.author } : {}),
        ...(bookData.co_authors !== undefined ? { co_authors: bookData.co_authors } : {}),
        ...(bookData.isbn !== undefined ? { isbn: bookData.isbn } : {}),
        ...(accFmt || bookData.barcode !== undefined ? { barcode: accFmt || bookData.barcode } : {}),
        ...(accFmt || bookData.accession_no !== undefined ? { accession_no: accFmt || bookData.accession_no } : {}),
        ...(bookData.publisher !== undefined ? { publisher: bookData.publisher } : {}),
        ...(bookData.publication_place !== undefined ? { publication_place: bookData.publication_place } : {}),
        ...(bookData.publication_year !== undefined ? { publication_year: bookData.publication_year } : {}),
        ...(bookData.edition !== undefined ? { edition: bookData.edition } : {}),
        ...(bookData.pages !== undefined ? { pages: bookData.pages } : {}),
        ...(bookData.language !== undefined ? { language: bookData.language } : {}),
        ...(bookData.category !== undefined ? { category: bookData.category } : {}),
        ...(bookData.subject !== undefined ? { subject: bookData.subject } : {}),
        ...(bookData.keywords !== undefined ? { keywords: bookData.keywords } : {}),
        ...(bookData.call_number !== undefined ? { call_number: bookData.call_number } : {}),
        ...(bookData.ddc !== undefined ? { ddc: bookData.ddc } : {}),
        ...(bookData.price !== undefined ? { price: bookData.price } : {}),
        ...(bookData.series !== undefined ? { series: bookData.series } : {}),
        ...(bookData.translator !== undefined ? { translator: bookData.translator } : {}),
        ...(bookData.illustration !== undefined || bookData.cover_image !== undefined
          ? { illustration: bookData.illustration || bookData.cover_image }
          : {}),
        ...(bookData.cover_image !== undefined ? { cover_image: bookData.cover_image } : {}),
        ...(bookData.cover_source !== undefined ? { cover_source: bookData.cover_source } : {}),
        ...(bookData.description !== undefined ? { description: bookData.description } : {}),
        ...(val505 !== undefined ? { '505 Contents': val505 } : {}),
        ...(bookData.status !== undefined ? { status: bookData.status } : {}),
        ...(bookData.resource_type !== undefined ? { resource_type: bookData.resource_type } : {}),
        ...(bookData.storage_location !== undefined ? { storage_location: bookData.storage_location } : {}),
        ...(bookData.library_branch !== undefined ? { library_branch: bookData.library_branch } : {}),
        updated_at,
      };

      let bookErr: any = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const resUpd = await supabase.from('books').update(supaUpdatePayload).eq('id', String(id));
        bookErr = resUpd.error;
        if (!bookErr) break;
        const m = bookErr.message?.match(/Could not find the '([^']+)' column/);
        if (bookErr.code === 'PGRST204' && m && m[1]) {
          delete supaUpdatePayload[m[1]];
          continue;
        }
        break;
      }
      if (bookErr) {
        return res.status(500).json({ success: false, error: `บันทึกข้อมูลหนังสือไม่สำเร็จ: ${bookErr.message}` });
      }

      const custPayload: Record<string, any> = {
        id: String(id),
        cover_image: bookData.cover_image ?? existingRow?.cover_image,
        illustration: bookData.illustration || bookData.cover_image || existingRow?.illustration,
        cover_source: bookData.cover_source || existingRow?.cover_source || 'manual',
        status: bookData.status ?? existingRow?.status,
        title: bookData.title ?? existingRow?.title,
        author: bookData.author ?? existingRow?.author,
        publisher: bookData.publisher ?? existingRow?.publisher,
        category: bookData.category ?? existingRow?.category,
        call_number: bookData.call_number ?? existingRow?.call_number,
        updated_at,
      };
      let custUpdErr: any = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const resCust = await supabase.from('book_customizations').upsert(custPayload, { onConflict: 'id' });
        custUpdErr = resCust.error;
        if (!custUpdErr) break;
        const m = custUpdErr.message?.match(/Could not find the '([^']+)' column/);
        if (custUpdErr.code === 'PGRST204' && m && m[1]) {
          delete custPayload[m[1]];
          continue;
        }
        break;
      }
      if (custUpdErr) {
        return res.status(500).json({ success: false, error: `บันทึกสถานะตัวเล่มไม่สำเร็จ: ${custUpdErr.message}` });
      }

      // Sync bibliographic fields across sibling copies if requested or ISBN matches
      if (bookData.syncSiblingCopies !== false && existingRow?.isbn && String(existingRow.isbn).replace(/[^0-9X]/gi, '').length >= 10) {
        const sibPatch: Record<string, any> = { updated_at };
        for (const k of ['title', 'subtitle', 'author', 'co_authors', 'publisher', 'publication_place', 'publication_year', 'edition', 'pages', 'language', 'category', 'subject', 'keywords', 'call_number', 'ddc', 'series', 'translator', 'cover_image', 'description']) {
          if (bookData[k] !== undefined) sibPatch[k] = bookData[k];
        }
        if (Object.keys(sibPatch).length > 1) {
          await supabase.from('books').update(sibPatch).eq('isbn', existingRow.isbn).neq('id', String(id));
        }
      }

      // Persist copy_metadata + recommended_book_ids + return_cart_logs reconciliation + biblio_status_hist
      const cfgUpserts: any[] = [];
      if (
        bookData.show_in_opac !== undefined ||
        bookData.is_recommended !== undefined ||
        bookData.copy_detail !== undefined ||
        bookData.fine_per_day !== undefined ||
        bookData.fine_per_day_custom !== undefined ||
        bookData.max_hold_count !== undefined ||
        bookData.acquisition_source !== undefined
      ) {
        const prevRaw = copyMeta[String(id)] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
        const { marc_tags: _ignoredMarc, ...prev } = prevRaw as Record<string, any>;
        const nextEntry = {
          ...prev,
          ...(bookData.show_in_opac !== undefined ? { show_in_opac: Boolean(bookData.show_in_opac) } : {}),
          ...(bookData.is_recommended !== undefined ? { is_recommended: Boolean(bookData.is_recommended) } : {}),
          ...(bookData.copy_detail !== undefined ? { copy_detail: String(bookData.copy_detail || '') } : {}),
          ...(bookData.fine_per_day !== undefined ? { fine_per_day: bookData.fine_per_day } : {}),
          ...(bookData.fine_per_day_custom !== undefined ? { fine_per_day_custom: Boolean(bookData.fine_per_day_custom) } : {}),
          ...(bookData.max_hold_count !== undefined ? { max_hold_count: Number(bookData.max_hold_count) } : {}),
          ...(bookData.acquisition_source !== undefined ? { acquisition_source: String(bookData.acquisition_source || '') } : {}),
          updated_at,
        };
        copyMeta[String(id)] = nextEntry;
        if (accFmt) copyMeta[`acc_${accFmt}`] = nextEntry;
        cfgUpserts.push({ config_key: 'copy_metadata', config_value: copyMeta, updated_at });
      }
      if (bookData.is_recommended !== undefined) {
        const recSet = new Set<string>(Array.isArray(cfgMap.recommended_book_ids) ? cfgMap.recommended_book_ids.map((x: any) => String(x)) : []);
        if (bookData.is_recommended) recSet.add(String(id));
        else recSet.delete(String(id));
        cfgUpserts.push({ config_key: 'recommended_book_ids', config_value: Array.from(recSet), updated_at });
      }

      const prevStatusTrim = String(existingRow?.status || '').trim();
      const nextStatusTrim = bookData.status !== undefined ? String(bookData.status || '').trim() : prevStatusTrim;
      if (bookData.status !== undefined && nextStatusTrim && nextStatusTrim !== prevStatusTrim) {
        const nextStatusCd = resolveStatusCodeForApi(nextStatusTrim, statuses);
        const putStaffInfo = await resolveStaffInfo(
          bookData.operatorUsername || bookData.operator_username,
          bookData.operatorName || bookData.operator_name
        );
        const mergedForIds = { ...(existingRow || {}), ...bookData, id: String(id), accession_no: accFmt || existingRow?.accession_no };
        const { bibid, copyid } = resolveBookIds(mergedForIds);
        const { error: statusHistErr } = await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: nextStatusCd,
          status_begin_dt: bangkokDbDatetime(updated_at),
          due_back_dt: null,
          mbrid: 0,
          renewal_count: 0,
          user_id: putStaffInfo.userid,
        });
        if (statusHistErr) {
          console.warn('[PUT /api/books/:id] biblio_status_hist insert warning:', statusHistErr.message);
        }
        if (nextStatusCd !== 'crt' && Array.isArray(cfgMap.return_cart_logs)) {
          const prevLogs: any[] = cfgMap.return_cart_logs;
          const filteredLogs = prevLogs.filter(
            (l: any) => String(l?.book_id || l?.bookId || '') !== String(id)
          );
          if (filteredLogs.length !== prevLogs.length) {
            cfgUpserts.push({ config_key: 'return_cart_logs', config_value: filteredLogs, updated_at });
          }
        }
      }

      if (cfgUpserts.length > 0) {
        const { error: cfgErr } = await supabase.from('system_admin_configs').upsert(cfgUpserts, { onConflict: 'config_key' });
        if (cfgErr) {
          console.warn('[PUT /api/books/:id] system_admin_configs upsert warning:', cfgErr.message);
        }
      }
      if (Array.isArray(bookData.marc_tags) && bookData.marc_tags.length > 0) {
        await supabase
          .from('marc21_records')
          .upsert(
            {
              book_id: String(id),
              tag_020_isbn: String(bookData.isbn || existingRow?.isbn || ''),
              tag_082_ddc: String(bookData.call_number || existingRow?.call_number || ''),
              tag_100_author: String(bookData.author || existingRow?.author || ''),
              tag_245_title: String(bookData.title || existingRow?.title || ''),
              tag_520_summary: String(bookData.description || existingRow?.description || ''),
              tag_650_subjects: String(bookData.subject || existingRow?.subject || ''),
              marc_fields_json: bookData.marc_tags,
              updated_at,
            },
            { onConflict: 'book_id' }
          )
          .then(() => {}, () => {});
      }

      return res.status(200).json({
        success: true,
        supaUpdated: true,
        id,
        book: { ...existingRow, ...bookData, id, updated_at },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // 8. DELETE /api/books/:id
  if (req.method === 'DELETE') {
    try {
      await Promise.all([
        supabase.from('books').delete().eq('id', String(id)),
        supabase.from('book_customizations').delete().eq('id', String(id)),
      ]);
      return res.status(200).json({ success: true, id, message: 'Book deleted successfully' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}

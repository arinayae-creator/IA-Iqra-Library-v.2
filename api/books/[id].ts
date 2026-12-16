import crypto from 'crypto';
import { supabase } from '../../supabaseClient.js';
import fs from 'fs';
import path from 'path';
import { getBangkokTodayYmd } from '../../src/utils/lostBookBillingRules.js';
import {
  ensureLostBookProcessingFeeForMember,
  resolveLostBookCase,
  upsertLostBookBillingNotice,
} from '../../server/fineBillingSyncService.js';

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

function countOverdueFineDaysWithCalendar(
  dueYmd: string,
  todayYmd: string,
  calendarCfg: any,
  libraryBranch?: string
): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(todayYmd) || todayYmd <= dueYmd) {
    return 0;
  }
  const holidays = new Set<string>();
  const closedWeekdays = new Set<number>();
  if (calendarCfg && typeof calendarCfg === 'object') {
    const branchKey = String(libraryBranch || '').trim();
    const rawHols = Array.isArray(calendarCfg.holidays)
      ? calendarCfg.holidays
      : Array.isArray(calendarCfg.closedDates)
        ? calendarCfg.closedDates
        : [];
    for (const h of rawHols) {
      if (typeof h === 'string') {
        const ymd = h.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) holidays.add(ymd);
      } else if (h && typeof h === 'object') {
        const hb = String(h.branch || h.library_branch || '').trim();
        if (!hb || !branchKey || hb === 'ทุกสาขา' || hb === branchKey) {
          const ymd = String(h.date || h.ymd || '').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) holidays.add(ymd);
        }
      }
    }
    const rawClosedDays = Array.isArray(calendarCfg.closedDays)
      ? calendarCfg.closedDays
      : Array.isArray(calendarCfg.weeklyClosedDays)
        ? calendarCfg.weeklyClosedDays
        : [];
    for (const d of rawClosedDays) {
      const n = Number(d);
      if (Number.isInteger(n) && n >= 0 && n <= 6) closedWeekdays.add(n);
    }
  }
  let count = 0;
  const cursor = new Date(`${dueYmd}T00:00:00Z`);
  const end = new Date(`${todayYmd}T00:00:00Z`);
  let guard = 0;
  while (cursor < end && guard < 3650) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
    const ymd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    if (holidays.has(ymd) || closedWeekdays.has(dow)) continue;
    count++;
  }
  return count;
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
        loadCopyMetaAndConfigs(['return_cart_logs']),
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
        const operatorName = String(explicitOperatorName || operatorUsername || 'เจ้าหน้าที่ห้องสมุด').trim();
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
          bookId: matchedBook.id,
          barcode: accFmt || rawCode,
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
      const todayYmd = bangkokTodayYmd();

      const borrowerId = String(matchedBook.borrower_id || meta.borrower_id || '').trim();
      const borrowerName = String(matchedBook.borrower_name || meta.borrower_name || '').trim();
      const borrowerGrade = String(matchedBook.borrower_grade || meta.borrower_grade || '').trim();
      const dueDateStr = String(matchedBook.due_date || meta.due_date || '').trim().slice(0, 10);
      const dailyRate = Number(matchedBook.fine_per_day ?? meta.fine_per_day ?? 1) || 1;

      let overdueDays = 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dueDateStr) && todayYmd > dueDateStr) {
        const diffMs = new Date(`${todayYmd}T00:00:00Z`).getTime() - new Date(`${dueDateStr}T00:00:00Z`).getTime();
        overdueDays = Math.max(0, Math.floor(diffMs / 86400000));
      }
      const fineAmount = Number((overdueDays * dailyRate).toFixed(2));
      const operatorName = String(explicitOperatorName || operatorUsername || 'เจ้าหน้าที่ห้องสมุด').trim();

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
        updated_at: nowIso,
      };
      copyMeta[matchedBook.id] = clearedEntry;
      if (accFmt) copyMeta[`acc_${accFmt}`] = clearedEntry;
      if (rawAcc && rawAcc !== accFmt) copyMeta[`acc_${rawAcc}`] = clearedEntry;

      const existingLogs: any[] = Array.isArray(cfgMap.return_cart_logs) ? cfgMap.return_cart_logs : [];
      const newLog = {
        id: `rc_${Date.now()}`,
        bookId: matchedBook.id,
        barcode: accFmt || rawCode,
        title: matchedBook.title || '',
        author: matchedBook.author || '',
        borrower_name: borrowerName,
        borrower_grade: borrowerGrade,
        borrower_id: borrowerId,
        due_date: dueDateStr,
        returned_at: nowIso,
        overdue_days: overdueDays,
        fine_amount: fineAmount,
        operator_name: operatorName,
        remark: fineAmount > 0 ? `มีค่าปรับ ${fineAmount.toFixed(2)} บาท (เกินกำหนด ${overdueDays} วัน)` : 'คืนตรงกำหนด',
      };
      const nextLogs = [newLog, ...existingLogs].slice(0, 300);

      await Promise.all([
        supabase.from('books').update({ status: returnStatus, updated_at: nowIso }).eq('id', matchedBook.id),
        supabase.from('book_customizations').upsert({ id: matchedBook.id, status: returnStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase.from('system_admin_configs').upsert(
          [
            { config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso },
            { config_key: 'return_cart_logs', config_value: nextLogs, updated_at: nowIso },
          ],
          { onConflict: 'config_key' }
        ),
      ]);

      const { bibid, copyid } = resolveBookIds(matchedBook);
      const returnStaffId = await resolveStaffUserId((req.body || {}).operatorUsername, operatorName);
      const { error: returnHistErr } = await supabase.from('biblio_status_hist').insert({
        bibid,
        copyid,
        status_cd: 'crt',
        status_begin_dt: bangkokDbDatetime(nowIso),
        due_back_dt: dueDateStr ? `${dueDateStr} 00:00:00` : null,
        mbrid: resolvedMbrid,
        renewal_count: 0,
        user_id: returnStaffId,
      });
      if (returnHistErr) {
        console.warn('[POST /api/books/return] biblio_status_hist insert warning:', returnHistErr.message);
      }

      if (fineAmount > 0 && resolvedMbrid) {
        const { data: maxTx } = await supabase
          .from('member_account')
          .select('transid')
          .eq('mbrid', resolvedMbrid)
          .order('transid', { ascending: false })
          .limit(1);
        const nextTransId = maxTx && maxTx.length > 0 ? Number(maxTx[0].transid) + 1 : 1;
        await supabase.from('member_account').insert({
          mbrid: resolvedMbrid,
          transid: nextTransId,
          create_dt: nowIso.replace('T', ' ').slice(0, 19),
          create_userid: 1,
          transaction_type_cd: '+c',
          amount: fineAmount,
          description: `ค่าปรับคืนหนังสือเกินกำหนด ${overdueDays} วัน: ${matchedBook.title || accFmt}`,
        });
      }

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
        overdueDays,
        dailyRate,
        fineAmount,
        returnLog: newLog,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถรับคืนหนังสือได้' });
    }
  }

  // 3. POST /api/books/checkout
  if (req.method === 'POST' && actionKey === 'checkout') {
    try {
      const { code, bookId, borrowerName, borrowerGrade, borrowerId, dueDate, finePerDay, operatorName } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
      }
      const targetBook = await findBookByCodeOrId(rawCode, bookId ? String(bookId) : undefined);
      if (!targetBook) {
        return res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในระบบ` });
      }
      const [statusRes, { copyMeta }, customRes] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        loadCopyMetaAndConfigs([]),
        supabase.from('book_customizations').select('status').eq('id', targetBook.id).maybeSingle(),
      ]);
      const statuses = statusRes.data || [];
      const curStatus = String(customRes?.data?.status || targetBook.status || '').trim();
      if (isCheckedOutStatus(curStatus, statuses)) {
        return res.status(400).json({ success: false, error: `หนังสือ "${targetBook.title}" มีสถานะถูกยืมออกอยู่แล้ว` });
      }
      const outRow = statuses.find((st: any) => String(st.code || '').trim().toLowerCase() === 'out');
      const outStatus = String(outRow?.description || 'ถูกยืมออก').trim();
      const todayYmd = bangkokTodayYmd();
      const finalDue = String(dueDate || '').trim().slice(0, 10) || addDaysYmd(todayYmd, 7);
      const nowIso = new Date().toISOString();
      const accFmt = formatAcc(targetBook.accession_no || targetBook.barcode);
      const existingMeta = copyMeta[targetBook.id] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
      const rate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay)) ? Number(finePerDay) : 1;
      const metaEntry = {
        ...existingMeta,
        borrower_name: String(borrowerName || '').trim(),
        borrower_grade: String(borrowerGrade || '').trim(),
        borrower_id: String(borrowerId || '').trim(),
        checkout_date: todayYmd,
        due_date: finalDue,
        fine_per_day: rate,
        checked_out_by: String(operatorName || 'เจ้าหน้าที่ห้องสมุด').trim(),
        renewal_count: 0,
        updated_at: nowIso,
      };
      copyMeta[targetBook.id] = metaEntry;
      if (accFmt) copyMeta[`acc_${accFmt}`] = metaEntry;

      const { bibid, copyid } = resolveBookIds(targetBook);
      const mbridNum = /^\d+$/.test(String(borrowerId || '').trim()) ? Number(borrowerId) : null;
      const checkoutStaffId = await resolveStaffUserId((req.body || {}).operatorUsername, operatorName);
      const [, , , checkoutHistRes] = await Promise.all([
        supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', targetBook.id),
        supabase.from('book_customizations').upsert({ id: targetBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase.from('system_admin_configs').upsert({ config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso }, { onConflict: 'config_key' }),
        supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'out',
          status_begin_dt: bangkokDbDatetime(nowIso),
          due_back_dt: `${finalDue} 00:00:00`,
          mbrid: mbridNum,
          renewal_count: 0,
          user_id: checkoutStaffId,
        }),
      ]);
      if (checkoutHistRes?.error) {
        console.warn('[POST /api/books/checkout] biblio_status_hist insert warning:', checkoutHistRes.error.message);
      }

      return res.status(200).json({
        success: true,
        book: { ...targetBook, status: outStatus, ...metaEntry, updated_at: nowIso },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถบันทึกการยืมหนังสือได้' });
    }
  }

  // 4. POST /api/books/shelve
  if (req.method === 'POST' && actionKey === 'shelve') {
    try {
      const { bookIds, bookId, code } = req.body || {};
      const idsToShelve: string[] = Array.isArray(bookIds)
        ? bookIds.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [String(bookId || code || '').trim()].filter(Boolean);
      if (idsToShelve.length === 0) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุรายการหนังสือที่ต้องการนำขึ้นชั้น' });
      }
      const { data: statusData } = await supabase.from('biblio_status_dm').select('code, description');
      const inRow = (statusData || []).find((st: any) => String(st.code || '').trim().toLowerCase() === 'in');
      const inStatus = String(inRow?.description || 'อยู่บนชั้น').trim();
      const nowIso = new Date().toISOString();

      const shelved: any[] = [];
      for (const rawTarget of idsToShelve.slice(0, 100)) {
        const bk = await findBookByCodeOrId(rawTarget, rawTarget);
        if (!bk) continue;
        const { bibid, copyid } = resolveBookIds(bk);
        const [, , shelveHistRes] = await Promise.all([
          supabase.from('books').update({ status: inStatus, updated_at: nowIso }).eq('id', bk.id),
          supabase.from('book_customizations').upsert({ id: bk.id, status: inStatus, updated_at: nowIso }, { onConflict: 'id' }),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'in',
            status_begin_dt: bangkokDbDatetime(nowIso),
            mbrid: null,
            renewal_count: 0,
            user_id: null,
          }),
        ]);
        if (shelveHistRes?.error) {
          console.warn('[POST /api/books/shelve] biblio_status_hist insert warning:', shelveHistRes.error.message);
        }
        shelved.push({ ...bk, status: inStatus, updated_at: nowIso });
      }

      return res.status(200).json({ success: true, shelvedCount: shelved.length, books: shelved, status: inStatus });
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
        loadCopyMetaAndConfigs(['member_damage_lost', 'member_fines', 'library_calendar']),
        resolveStaffInfo(operatorUsername, explicitOperatorName),
      ]);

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
          cfgMap.library_calendar,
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
          const lostType = plusTypes.find((t: any) => /หาย|สูญหาย|ชำรุด|lost/i.test(String(t.description || '')));
          if (lostType?.code) lostChargeCode = String(lostType.code).trim();
          const overType = plusTypes.find((t: any) => /เกินกำหนด|ค่าปรับ|charge/i.test(String(t.description || '')));
          if (overType?.code) overdueChargeCode = String(overType.code).trim();
        } catch {}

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
          const { data: insertedBookTx } = await supabase
            .from('member_account')
            .insert(txBookRow)
            .select('*')
            .maybeSingle();
          if (insertedBookTx) recordedTransactions.push(insertedBookTx);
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
          const { data: insertedOverTx } = await supabase
            .from('member_account')
            .insert(txOverRow)
            .select('*')
            .maybeSingle();
          if (insertedOverTx) recordedTransactions.push(insertedOverTx);

          const prevFines = Array.isArray(cfgMap.member_fines) ? cfgMap.member_fines : [];
          const fineEntry = {
            id: `fine_lost_${bk.id}_${Date.now()}`,
            member_key: (borrowerId || `${borrowerName}_${borrowerGrade}`.trim() || bk.id).toLowerCase(),
            borrower_name: borrowerName || 'ไม่ระบุชื่อผู้ยืม',
            borrower_grade: borrowerGrade,
            borrower_id: borrowerId,
            book_id: bk.id,
            barcode: accDisplay,
            title: existingBook.title || '',
            due_date: dueDateStr,
            returned_at: nowIso,
            overdue_days: overdueDays,
            daily_rate: dailyRate,
            amount: overdueFine,
            status: 'unpaid',
            operator_name: staffInfo.fullName,
            note: `ค่าปรับเกินกำหนด ${overdueDays} วัน (แจ้งหนังสือหาย)`,
          };
          await supabase.from('system_admin_configs').upsert(
            { config_key: 'member_fines', config_value: [fineEntry, ...prevFines], updated_at: nowIso },
            { onConflict: 'config_key' }
          );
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
          } catch (procErr) {
            console.warn('[POST /api/books/report-lost] processing fee sync warning:', procErr);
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
                dueDate: dueDateStr,
                overdueDays,
                overdueFine,
              },
              overdueDays,
              overdueFine,
              operatorName: staffInfo.fullName,
            });
            syncedBillingNotice = ntcRes;
          } catch (ntcErr) {
            console.warn('[POST /api/books/report-lost] billing notice sync warning:', ntcErr);
          }
        }

        await supabase
          .from('member')
          .update({ last_activity_dt: nowBangkokDt })
          .eq('mbrid', resolvedMbrid);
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

      const [, , , lostHistRes] = await Promise.all([
        supabase
          .from('books')
          .update({ status: newStatus, ...(finalPriceStr ? { price: finalPriceStr } : {}), updated_at: nowIso })
          .eq('id', bk.id),
        supabase.from('book_customizations').upsert(
          { id: bk.id, status: newStatus, ...(finalPriceStr ? { price: finalPriceStr } : {}), updated_at: nowIso },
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
      if (lostHistRes?.error) {
        console.warn('[POST /api/books/report-lost] biblio_status_hist insert warning:', lostHistRes.error.message);
      }

      const updatedBook = {
        ...existingBook,
        ...clearedMeta,
        status: newStatus,
        price: finalPriceStr,
        copy_detail: nextCopyDetail,
        updated_at: nowIso,
      };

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

  // 7. PUT /api/books/:id
  if (req.method === 'PUT') {
    try {
      const bookData = req.body || {};
      const updated_at = new Date().toISOString();
      const accFmt = formatAcc(bookData.accession_no || bookData.barcode);

      const raw505 = bookData['505 Contents'] ?? bookData.note_contents_505;
      const val505 = raw505 !== undefined ? (String(raw505 || '').trim() === '-' ? null : String(raw505 || '').trim() || null) : undefined;

      const supaUpdatePayload: any = {
        title: bookData.title,
        subtitle: bookData.subtitle,
        author: bookData.author,
        co_authors: bookData.co_authors,
        isbn: bookData.isbn,
        barcode: accFmt || bookData.barcode,
        accession_no: accFmt || bookData.accession_no,
        publisher: bookData.publisher,
        publication_place: bookData.publication_place,
        publication_year: bookData.publication_year,
        edition: bookData.edition,
        pages: bookData.pages,
        language: bookData.language,
        category: bookData.category,
        subject: bookData.subject,
        keywords: bookData.keywords,
        call_number: bookData.call_number,
        ddc: bookData.ddc,
        price: bookData.price,
        series: bookData.series,
        translator: bookData.translator,
        illustration: bookData.illustration || bookData.cover_image,
        cover_image: bookData.cover_image,
        cover_source: bookData.cover_source,
        description: bookData.description,
        ...(val505 !== undefined ? { '505 Contents': val505 } : {}),
        status: bookData.status,
        resource_type: bookData.resource_type,
        storage_location: bookData.storage_location,
        library_branch: bookData.library_branch,
        updated_at,
      };

      let bookErr: any = null;
      for (let attempt = 0; attempt < 4; attempt++) {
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

      if (bookErr) console.warn('Supabase books update warning:', bookErr.message);

      await supabase.from('book_customizations').upsert(
        {
          id: String(id),
          cover_image: bookData.cover_image,
          illustration: bookData.illustration || bookData.cover_image,
          cover_source: bookData.cover_source || 'manual',
          status: bookData.status,
          title: bookData.title,
          author: bookData.author,
          publisher: bookData.publisher,
          category: bookData.category,
          call_number: bookData.call_number,
          resource_type: bookData.resource_type,
          storage_location: bookData.storage_location,
          updated_at,
        },
        { onConflict: 'id' }
      );

      // Persist copy_metadata overlay fields when present
      if (
        bookData.show_in_opac !== undefined ||
        bookData.is_recommended !== undefined ||
        bookData.copy_detail !== undefined ||
        bookData.fine_per_day !== undefined
      ) {
        const { copyMeta } = await loadCopyMetaAndConfigs([]);
        const prevRaw = copyMeta[String(id)] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
        const { marc_tags: _ignoredMarc, ...prev } = prevRaw as Record<string, any>;
        const nextEntry = {
          ...prev,
          ...(bookData.show_in_opac !== undefined ? { show_in_opac: Boolean(bookData.show_in_opac) } : {}),
          ...(bookData.is_recommended !== undefined ? { is_recommended: Boolean(bookData.is_recommended) } : {}),
          ...(bookData.copy_detail !== undefined ? { copy_detail: String(bookData.copy_detail || '') } : {}),
          ...(bookData.fine_per_day !== undefined ? { fine_per_day: bookData.fine_per_day } : {}),
          updated_at,
        };
        copyMeta[String(id)] = nextEntry;
        if (accFmt) copyMeta[`acc_${accFmt}`] = nextEntry;
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'copy_metadata', config_value: copyMeta, updated_at },
          { onConflict: 'config_key' }
        );
      }

      return res.status(200).json({ success: true, id, book: { id, ...bookData, updated_at } });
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

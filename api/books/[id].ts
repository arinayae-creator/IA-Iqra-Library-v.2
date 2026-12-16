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

function resolveBookIds(book: any): { bibid: number; copyid: number } {
  const accRaw = formatAcc(book?.accession_no) || String(book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = digits.length > 0 && digits.length <= 8 ? parseInt(digits, 10) : 0;
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    const regMatch = String(book?.id || '').match(/^book_reg_(\d+)$/);
    copyid = regMatch ? Number(regMatch[1]) : hashPosInt(String(book?.id || accRaw || Date.now()));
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
      await supabase.from('biblio_status_hist').insert({
        bibid,
        copyid,
        status_cd: 'crt',
        status_begin_dt: nowIso.replace('T', ' ').slice(0, 19),
        due_back_dt: dueDateStr ? `${dueDateStr} 00:00:00` : null,
        mbrid: resolvedMbrid,
      });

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
      await Promise.all([
        supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', targetBook.id),
        supabase.from('book_customizations').upsert({ id: targetBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase.from('system_admin_configs').upsert({ config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso }, { onConflict: 'config_key' }),
        supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'out',
          status_begin_dt: nowIso.replace('T', ' ').slice(0, 19),
          due_back_dt: `${finalDue} 00:00:00`,
          mbrid: mbridNum,
        }),
      ]);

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
        await Promise.all([
          supabase.from('books').update({ status: inStatus, updated_at: nowIso }).eq('id', bk.id),
          supabase.from('book_customizations').upsert({ id: bk.id, status: inStatus, updated_at: nowIso }, { onConflict: 'id' }),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'in',
            status_begin_dt: nowIso.replace('T', ' ').slice(0, 19),
            mbrid: null,
          }),
        ]);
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
      const { bookId, code, type, mbrid, fineAmount, note, operatorName } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุหนังสือที่ต้องการแจ้งชำรุด/สูญหาย' });
      }
      const bk = await findBookByCodeOrId(rawCode, bookId ? String(bookId) : undefined);
      if (!bk) {
        return res.status(404).json({ success: false, error: 'ไม่พบหนังสือรายการนี้ในฐานข้อมูล' });
      }
      const isLost = String(type || 'lost').toLowerCase().includes('lost') || String(type || '').includes('หาย');
      const statusCd = isLost ? 'lst' : 'mnd';
      const newStatus = isLost ? 'สูญหาย' : 'ชำรุด/ซ่อมแซม';
      const nowIso = new Date().toISOString();
      const { copyMeta, cfgMap } = await loadCopyMetaAndConfigs(['member_damage_lost']);
      const accFmt = formatAcc(bk.accession_no || bk.barcode);
      const prevMeta = copyMeta[bk.id] || (accFmt ? copyMeta[`acc_${accFmt}`] : {}) || {};
      const resolvedMbrid = mbrid ? Number(mbrid) : /^\d+$/.test(String(prevMeta.borrower_id || '')) ? Number(prevMeta.borrower_id) : null;

      let resolvedReporterName = String(prevMeta.borrower_name || '').trim();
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
        resolvedReporterName = String(operatorName || '').trim();
      }
      const cleanReporterName = resolvedReporterName
        .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      const prevDetailRaw = String(prevMeta.copy_detail || bk.copy_detail || '').trim();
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
        renewal_count: 0,
        updated_at: nowIso,
      };
      copyMeta[bk.id] = clearedMeta;
      if (accFmt) copyMeta[`acc_${accFmt}`] = clearedMeta;

      const dmgList = Array.isArray(cfgMap.member_damage_lost) ? [...cfgMap.member_damage_lost] : [];
      const lostIncidentId = `lost_${bk.id}_${Date.now()}`;
      const dmgRecord = {
        id: lostIncidentId,
        book_id: bk.id,
        barcode: accFmt || bk.barcode || bk.id,
        title: bk.title || '',
        type: isLost ? 'แจ้งหาย' : 'แจ้งชำรุด',
        status: newStatus,
        mbrid: resolvedMbrid,
        borrower_name: prevMeta.borrower_name || resolvedReporterName || '',
        price: Number(fineAmount || 0),
        fine_amount: Number(fineAmount || 0),
        round_date: nowIso.slice(0, 10),
        note: String(note || '').trim(),
        operator_name: String(operatorName || 'เจ้าหน้าที่ห้องสมุด').trim(),
        reported_at: nowIso,
      };
      const nextDmg = [dmgRecord, ...dmgList].slice(0, 500);
      const { bibid, copyid } = resolveBookIds(bk);

      await Promise.all([
        supabase.from('books').update({ status: newStatus, updated_at: nowIso }).eq('id', bk.id),
        supabase.from('book_customizations').upsert({ id: bk.id, status: newStatus, updated_at: nowIso }, { onConflict: 'id' }),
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
          status_begin_dt: nowIso.replace('T', ' ').slice(0, 19),
          mbrid: resolvedMbrid,
        }),
      ]);

      let processingFeeAdded = 0;
      let syncedBillingNotice: any = null;
      if (resolvedMbrid && Number(fineAmount || 0) > 0) {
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
          amount: Number(fineAmount),
          description: `${isLost ? 'แจ้งหนังสือหาย' : 'ค่าซ่อมหนังสือชำรุด'}: ${bk.title || accFmt} (barcode=${accFmt || bk.barcode || bk.id})`,
        });

        if (isLost) {
          const todayYmd = getBangkokTodayYmd();
          try {
            const procRes = await ensureLostBookProcessingFeeForMember({
              supabase,
              mbrid: resolvedMbrid,
              targetRoundDate: todayYmd,
              createUserId: 1,
              forceForTargetDate: true,
            });
            processingFeeAdded = procRes.insertedRows.reduce(
              (sum, row) => Number((sum + Math.abs(Number(row.amount || 0))).toFixed(2)),
              0
            );
          } catch {}
          try {
            const ntcRes = await upsertLostBookBillingNotice({
              supabase,
              mbrid: resolvedMbrid,
              roundDate: todayYmd,
              book: {
                bookId: bk.id,
                barcode: accFmt || bk.barcode || bk.id,
                coverImage: bk.cover_image || '',
                title: bk.title || '-',
                author: bk.author || '',
                isbn: bk.isbn || '',
                publisher: bk.publisher || '',
                publicationYear: bk.publication_year || '',
                price: Number(fineAmount || 0),
                dueDate: String(prevMeta.due_date || ''),
                overdueDays: 0,
                overdueFine: 0,
              },
              overdueDays: 0,
              overdueFine: 0,
              operatorName: String(operatorName || 'เจ้าหน้าที่ห้องสมุด').trim(),
            });
            syncedBillingNotice = ntcRes;
          } catch {}
        }
      }

      return res.status(200).json({
        success: true,
        book: { ...bk, status: newStatus, copy_detail: nextCopyDetail, updated_at: nowIso },
        record: dmgRecord,
        processingFeeAdded,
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

import crypto from 'crypto';
import { supabase } from '../supabaseClient.js';
import fs from 'fs';
import path from 'path';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb',
    },
  },
};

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
    } catch {
      // Ignore invalid origin
    }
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

function formatAccessionNo(raw?: string | number | null): string {
  const s = String(raw ?? '').trim();
  if (!s || s === '-') return '';
  if (/^\d+$/.test(s) && s.length < 10) return s.padStart(10, '0');
  if (/^b\d+$/i.test(s)) return s.slice(1).padStart(10, '0');
  return s;
}

function healBookRecord(b: any): any {
  if (!b) return b;
  const healed = { ...b };

  if (!healed.title || String(healed.title).trim() === '') {
    const descMatch = String(healed.description || '').match(/หนังสือ\s+["“'‘]([^"”'’]+)["”'’]/);
    if (descMatch) {
      healed.title = descMatch[1].trim();
    } else if (healed.keywords) {
      healed.title = String(healed.keywords).split(',')[0].trim();
    } else {
      healed.title = `หนังสือทะเบียนเลขที่ ${healed.accession_no || healed.barcode || '-'}`;
    }
  }

  if (!healed.author || String(healed.author).trim() === '' || healed.author === 'ไม่ระบุผู้แต่ง') {
    const descMatch = String(healed.description || '').match(/โดย\s+([^.]+?)\s+สำนักพิมพ์/);
    if (descMatch) {
      healed.author = descMatch[1].trim();
    } else if (healed.keywords) {
      const kw = String(healed.keywords).split(',');
      if (kw.length > 1) healed.author = kw[1].trim();
    }
    if (!healed.author || String(healed.author).trim() === '') {
      healed.author = 'ไม่ระบุผู้แต่ง';
    }
  }

  if (!healed.publisher || String(healed.publisher).trim() === '' || healed.publisher === 'ไม่ระบุสำนักพิมพ์') {
    const descMatch = String(healed.description || '').match(/สำนักพิมพ์\s+([^.]+?)$/);
    const kwMatch = String(healed.keywords || '').match(/สำนักพิมพ์\s+([^,]+)/);
    if (descMatch) healed.publisher = descMatch[1].trim();
    else if (kwMatch) healed.publisher = kwMatch[1].trim();
    else healed.publisher = 'ไม่ระบุสำนักพิมพ์';
  }

  if (!healed.call_number || String(healed.call_number).trim() === '') {
    const ddcVal = healed.ddc || '000';
    const kw = String(healed.keywords || '').toLowerCase();
    const cutMatch = kw.match(/หมวด\s*(\d+)/) || kw.match(/หมวด\s*([ก-ฮ])/);
    healed.call_number = `${ddcVal} ${cutMatch ? cutMatch[0] : ''}`.trim();
  }

  if (!healed.category || String(healed.category).trim() === '') {
    const kw = String(healed.keywords || '').split(',');
    if (kw.length > 4) healed.category = kw[4].trim();
    else healed.category = 'ทั่วไป';
  }

  const raw505 = healed['505 Contents'] ?? healed.note_contents_505 ?? healed.contents_505 ?? healed.contents ?? '';
  const clean505 = String(raw505).trim() === '-' ? '' : String(raw505).trim();
  if (clean505) {
    healed.note_contents_505 = clean505;
    healed['505 Contents'] = clean505;
  }

  const accFmt = formatAccessionNo(healed.accession_no || healed.barcode);
  if (accFmt) {
    healed.accession_no = accFmt;
    if (!healed.barcode || /^\d+$/.test(String(healed.barcode).trim())) {
      healed.barcode = accFmt;
    }
  }
  return healed;
}

function applyCopyMeta(b: any, copyMeta: Record<string, any>, recSet: Set<string>): any {
  const acc = formatAccessionNo(b.accession_no || b.barcode);
  const rawAcc = String(b.accession_no || b.barcode || '').trim();
  const meta =
    copyMeta[b.id] ||
    (acc ? copyMeta[`acc_${acc}`] : undefined) ||
    (rawAcc ? copyMeta[`acc_${rawAcc}`] : undefined);
  const isRecByList = recSet.has(String(b.id));
  if (!meta || typeof meta !== 'object') {
    return isRecByList ? { ...b, is_recommended: true } : b;
  }
  return {
    ...b,
    copy_detail: b.copy_detail !== undefined && b.copy_detail !== '' ? b.copy_detail : (meta.copy_detail || ''),
    max_hold_count: b.max_hold_count !== undefined ? b.max_hold_count : (meta.max_hold_count ?? 4),
    due_date: b.due_date !== undefined && b.due_date !== '' ? b.due_date : (meta.due_date || ''),
    checkout_date: b.checkout_date !== undefined && b.checkout_date !== '' ? b.checkout_date : (meta.checkout_date || ''),
    borrower_name: b.borrower_name !== undefined && b.borrower_name !== '' ? b.borrower_name : (meta.borrower_name || ''),
    borrower_grade: b.borrower_grade !== undefined && b.borrower_grade !== '' ? b.borrower_grade : (meta.borrower_grade || ''),
    borrower_id: b.borrower_id !== undefined && b.borrower_id !== '' ? b.borrower_id : (meta.borrower_id || ''),
    fine_per_day: b.fine_per_day !== undefined && b.fine_per_day !== null ? b.fine_per_day : (meta.fine_per_day ?? null),
    fine_per_day_custom: b.fine_per_day_custom !== undefined ? Boolean(b.fine_per_day_custom) : Boolean(meta.fine_per_day_custom),
    renewal_count: b.renewal_count !== undefined && b.renewal_count !== null ? Number(b.renewal_count) : Number(meta.renewal_count ?? 0),
    checked_out_by: b.checked_out_by !== undefined && b.checked_out_by !== '' ? b.checked_out_by : (meta.checked_out_by || ''),
    acquisition_source: b.acquisition_source && b.acquisition_source !== '-' ? b.acquisition_source : (meta.acquisition_source || b.acquisition_source || ''),
    show_in_opac: b.show_in_opac !== undefined ? b.show_in_opac : (meta.show_in_opac !== undefined ? meta.show_in_opac : true),
    is_recommended: b.is_recommended !== undefined ? b.is_recommended : (meta.is_recommended !== undefined ? meta.is_recommended : isRecByList),
    marc_tags: Array.isArray(b.marc_tags) && b.marc_tags.length > 0 ? b.marc_tags : (Array.isArray(meta.marc_tags) ? meta.marc_tags : b.marc_tags),
  };
}

const BOOKS_CACHE_TTL_MS = 120_000;
let booksSnapshotCache: {
  ts: number;
  supaBooks: any[];
  customData: any[];
  cfgRows: any[];
} | null = null;
let booksSnapshotInFlight: Promise<{
  supaBooks: any[];
  customData: any[];
  cfgRows: any[];
}> | null = null;

function invalidateBooksSnapshotCache() {
  booksSnapshotCache = null;
}

async function fetchAllBooksPaged(): Promise<any[]> {
  const all: any[] = [];
  const pageSize = 1000;
  for (let from = 0; from < 25000; from += pageSize) {
    const { data, error } = await supabase
      .from('books')
      .select('*')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

async function fetchAllCustomizationsPaged(): Promise<any[]> {
  const all: any[] = [];
  const pageSize = 1000;
  for (let from = 0; from < 25000; from += pageSize) {
    const { data, error } = await supabase
      .from('book_customizations')
      .select('*')
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
  }
  return all;
}

async function getCachedBooksSnapshot(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && booksSnapshotCache && now - booksSnapshotCache.ts < BOOKS_CACHE_TTL_MS) {
    // Delta-refresh mutated books/customizations + fresh copy_metadata so status changes appear immediately
    const sinceIso = new Date(Math.max(0, booksSnapshotCache.ts - 5000)).toISOString();
    try {
      const [deltaBooksRes, deltaCustomRes, freshCfgRes] = await Promise.all([
        supabase.from('books').select('*').gte('updated_at', sinceIso).limit(500),
        supabase.from('book_customizations').select('*').gte('updated_at', sinceIso).limit(500),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'book_copy_metadata', 'recommended_book_ids']),
      ]);
      let nextBooks = booksSnapshotCache.supaBooks;
      const deltaBooks = Array.isArray(deltaBooksRes.data) ? deltaBooksRes.data : [];
      if (deltaBooks.length > 0) {
        const idxMap = new Map<string, number>();
        for (let i = 0; i < nextBooks.length; i++) {
          if (nextBooks[i]?.id) idxMap.set(String(nextBooks[i].id), i);
        }
        nextBooks = [...nextBooks];
        for (const row of deltaBooks) {
          const id = String((row as any)?.id || '');
          if (!id) continue;
          const idx = idxMap.get(id);
          if (idx !== undefined) nextBooks[idx] = row;
          else {
            idxMap.set(id, nextBooks.length);
            nextBooks.push(row);
          }
        }
      }
      let nextCustom = booksSnapshotCache.customData;
      const deltaCustom = Array.isArray(deltaCustomRes.data) ? deltaCustomRes.data : [];
      if (deltaCustom.length > 0) {
        const cIdxMap = new Map<string, number>();
        for (let i = 0; i < nextCustom.length; i++) {
          if (nextCustom[i]?.id) cIdxMap.set(String(nextCustom[i].id), i);
        }
        nextCustom = [...nextCustom];
        for (const row of deltaCustom) {
          const id = String((row as any)?.id || '');
          if (!id) continue;
          const idx = cIdxMap.get(id);
          if (idx !== undefined) nextCustom[idx] = row;
          else {
            cIdxMap.set(id, nextCustom.length);
            nextCustom.push(row);
          }
        }
      }
      const nextCfg = Array.isArray(freshCfgRes.data) && freshCfgRes.data.length > 0
        ? freshCfgRes.data
        : booksSnapshotCache.cfgRows;
      booksSnapshotCache = {
        ts: now,
        supaBooks: nextBooks,
        customData: nextCustom,
        cfgRows: nextCfg,
      };
    } catch {
      // Non-fatal fallback to existing snapshot
    }
    return booksSnapshotCache;
  }
  if (!forceRefresh && booksSnapshotInFlight) {
    return booksSnapshotInFlight;
  }
  const promise = Promise.all([
    fetchAllBooksPaged().catch(() => [] as any[]),
    fetchAllCustomizationsPaged().catch(() => [] as any[]),
    supabase
      .from('system_admin_configs')
      .select('config_key, config_value')
      .in('config_key', ['copy_metadata', 'book_copy_metadata', 'recommended_book_ids'])
      .then((r) => r, () => ({ data: [] })),
  ])
    .then(([supaBooks, customData, cfgRes]) => {
      const snap = {
        ts: Date.now(),
        supaBooks,
        customData: Array.isArray(customData) ? customData : [],
        cfgRows: Array.isArray((cfgRes as any)?.data) ? (cfgRes as any).data : [],
      };
      booksSnapshotCache = snap;
      return snap;
    })
    .finally(() => {
      booksSnapshotInFlight = null;
    });
  booksSnapshotInFlight = promise;
  return promise;
}

export default async function handler(req: any, res: any) {
  applySafeCors(req, res, 'GET,OPTIONS,POST');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    try {
      const qSearch = req.query.q ? String(req.query.q).toLowerCase() : '';
      const qCategory = req.query.category ? String(req.query.category) : '';
      const qPublisher = req.query.publisher ? String(req.query.publisher) : '';
      const qSort = req.query.sort ? String(req.query.sort) : 'title';
      const isOpacReq = String(req.query.opac || '').toLowerCase() === 'true';
      const forceRefresh = String(req.query.refresh || '').toLowerCase() === 'true';

      const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
      let cachedData: any = null;
      try {
        if (fs.existsSync(cachePath)) {
          cachedData = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        }
      } catch {}

      const [snapshot, isAdmin] = await Promise.all([
        getCachedBooksSnapshot(forceRefresh),
        verifyVercelAdminBearer(req).catch(() => false),
      ]);

      const supaBooks = snapshot.supaBooks;
      const customData = snapshot.customData;
      const cfgMap: Record<string, any> = {};
      for (const r of snapshot.cfgRows) cfgMap[r.config_key] = r.config_value;
      const copyMeta: Record<string, any> = {
        ...(cfgMap.book_copy_metadata && typeof cfgMap.book_copy_metadata === 'object' ? cfgMap.book_copy_metadata : {}),
        ...(cfgMap.copy_metadata && typeof cfgMap.copy_metadata === 'object' ? cfgMap.copy_metadata : {}),
      };
      const recSet = new Set<string>(
        Array.isArray(cfgMap.recommended_book_ids) ? cfgMap.recommended_book_ids.map((x: any) => String(x)) : []
      );

      const mergedBooksMap = new Map<string, any>();

      if (cachedData && Array.isArray(cachedData.books)) {
        cachedData.books.forEach((b: any) => {
          mergedBooksMap.set(b.id, { ...b, source: b.source || 'Google Sheet (MARC 21)' });
        });
      }

      if (supaBooks.length > 0) {
        supaBooks.forEach((sb: any) => {
          const cb = mergedBooksMap.get(sb.id);
          const healedSb = healBookRecord(sb);
          if (!cb) {
            mergedBooksMap.set(healedSb.id, { ...healedSb, source: healedSb.source || 'ฐานข้อมูล Supabase' });
          } else {
            const sbTime = sb.updated_at ? new Date(sb.updated_at).getTime() : 0;
            const cbTime = cb.updated_at ? new Date(cb.updated_at).getTime() : 0;
            if (sbTime >= cbTime) {
              mergedBooksMap.set(healedSb.id, { ...cb, ...healedSb, source: healedSb.source || cb.source || 'ฐานข้อมูล Supabase' });
            }
          }
        });
      }

      if (customData.length > 0) {
        customData.forEach((custom: any) => {
          if (mergedBooksMap.has(custom.id)) {
            const merged = { ...mergedBooksMap.get(custom.id) };
            for (const [key, val] of Object.entries(custom)) {
              if (val !== null && val !== undefined && val !== '') {
                merged[key] = val;
              }
            }
            mergedBooksMap.set(custom.id, merged);
          }
        });
      }

      const shouldGroup = String(req.query.group ?? '') !== 'false';
      const recommendedOnly = String(req.query.recommended || '').toLowerCase() === 'true';

      let books = Array.from(mergedBooksMap.values()).map((b) => {
        const healed = healBookRecord(b);
        const enriched = applyCopyMeta(healed, copyMeta, recSet);
        if (!isAdmin) {
          const { borrower_name: _bn, borrower_id: _bi, borrower_grade: _bg, checked_out_by: _cb, ...publicBook } = enriched;
          return publicBook;
        }
        return enriched;
      });
      const totalCopies = books.length;

      if (isOpacReq) {
        books = books.filter((b) => b.show_in_opac !== false);
      }
      if (recommendedOnly) {
        books = books.filter((b) => Boolean(b.is_recommended) || recSet.has(String(b.id)));
      }

      if (shouldGroup) {
        const cleanIdCode = (raw: any, mode: 'isbn' | 'issn'): string => {
          const s = String(raw || '').replace(/[^0-9xX]/g, '').toUpperCase();
          if (mode === 'isbn') return s.length === 10 || s.length === 13 ? s : '';
          return s.length === 8 ? s : '';
        };
        const groupMap = new Map<string, any>();
        for (const b of books) {
          const isbnKey = cleanIdCode(b.isbn, 'isbn');
          const issnKey = cleanIdCode(b.issn, 'issn');
          const cleanTitle = String(b.title || b.title_245a || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();
          const groupKey = isbnKey && issnKey
            ? `isbn:${isbnKey}|issn:${issnKey}`
            : isbnKey
              ? `isbn:${isbnKey}`
              : issnKey
                ? `issn:${issnKey}`
                : cleanTitle.length >= 3
                  ? `title:${cleanTitle}`
                  : `id:${b.id}`;

          const rawAcc = String(b.accession_no || b.barcode || b.id || '').trim();
          const acc = formatAccessionNo(rawAcc);
          const copyObj = {
            id: b.id,
            accession_no: acc,
            barcode: b.barcode || acc,
            call_number: b.call_number || '',
            status: b.status || 'อยู่บนชั้น',
            library_branch: b.library_branch || '',
            copy_detail: b.copy_detail || '',
            max_hold_count: b.max_hold_count ?? 4,
            due_date: b.due_date || '',
            updated_at: b.updated_at || '',
            created_at: b.created_at,
          };

          if (!groupMap.has(groupKey)) {
            groupMap.set(groupKey, {
              ...b,
              accession_no: acc,
              copy_count: 1,
              copies_list: [copyObj],
              accession_numbers: acc ? [acc] : [],
            });
          } else {
            const existing = groupMap.get(groupKey)!;
            existing.copy_count = (existing.copy_count || 1) + 1;
            existing.copies_list.push(copyObj);
            if (acc && !existing.accession_numbers.includes(acc)) {
              existing.accession_numbers.push(acc);
            }
            if ((!existing.cover_image || existing.cover_image === '-') && b.cover_image && b.cover_image !== '-') {
              existing.cover_image = b.cover_image;
            }
            if (!existing.call_number && b.call_number) existing.call_number = b.call_number;
            if (!existing.ddc && b.ddc) existing.ddc = b.ddc;
          }
        }
        const parseAccNum = (val: string) => {
          const m = String(val).match(/\d+/);
          return m ? parseInt(m[0], 10) : Infinity;
        };
        books = Array.from(groupMap.values()).map((gb) => {
          if (Array.isArray(gb.copies_list)) {
            gb.copies_list.sort((c1: any, c2: any) => {
              const n1 = parseAccNum(c1.accession_no);
              const n2 = parseAccNum(c2.accession_no);
              if (n1 !== n2 && n1 !== Infinity && n2 !== Infinity) return n1 - n2;
              return String(c1.accession_no).localeCompare(String(c2.accession_no));
            });
            gb.copies_list = gb.copies_list.map((c: any, idx: number) => ({ ...c, copy_no: idx + 1 }));
          }
          return gb;
        });
      }

      if (qCategory) {
        books = books.filter((b) => b.category === qCategory);
      }

      if (qPublisher) {
        books = books.filter((b) => b.publisher === qPublisher);
      }

      if (qSearch) {
        const qSearchClean = qSearch.replace(/^0+/, '');
        const matchesAcc = (accVal: any) => {
          if (!accVal) return false;
          const str = String(accVal).toLowerCase();
          if (str.includes(qSearch)) return true;
          if (qSearchClean && str.replace(/^0+/, '').includes(qSearchClean)) return true;
          return false;
        };
        books = books.filter((b) =>
          (b.title && b.title.toLowerCase().includes(qSearch)) ||
          (b.subtitle && b.subtitle.toLowerCase().includes(qSearch)) ||
          (b.author && b.author.toLowerCase().includes(qSearch)) ||
          (b.isbn && b.isbn.toLowerCase().includes(qSearch)) ||
          (b.barcode && b.barcode.toLowerCase().includes(qSearch)) ||
          matchesAcc(b.accession_no) ||
          (Array.isArray(b.accession_numbers) && b.accession_numbers.some((acc: string) => matchesAcc(acc))) ||
          (Array.isArray(b.copies_list) && b.copies_list.some((c: any) => matchesAcc(c.accession_no) || String(c.barcode || '').toLowerCase().includes(qSearch))) ||
          (b.publisher && b.publisher.toLowerCase().includes(qSearch)) ||
          (b.category && b.category.toLowerCase().includes(qSearch)) ||
          (b.subject && b.subject.toLowerCase().includes(qSearch)) ||
          (b.description && b.description.toLowerCase().includes(qSearch)) ||
          (b.keywords && b.keywords.toLowerCase().includes(qSearch)) ||
          (b.call_number && b.call_number.toLowerCase().includes(qSearch))
        );
      }

      const parseAccession = (val: any): { num: number; raw: string } => {
        if (val === undefined || val === null) return { num: Infinity, raw: '' };
        const s = String(val).trim();
        const match = s.match(/\d+/);
        const num = match ? parseInt(match[0], 10) : Infinity;
        return { num, raw: s };
      };

      if (qSort === 'accession' || qSort === 'accession_asc') {
        books.sort((a, b) => {
          const accA = a.accession_no || a.barcode || '';
          const accB = b.accession_no || b.barcode || '';
          const pA = parseAccession(accA);
          const pB = parseAccession(accB);
          if (pA.num !== pB.num && pA.num !== Infinity && pB.num !== Infinity) return pA.num - pB.num;
          return String(accA).localeCompare(String(accB), undefined, { numeric: true });
        });
      } else if (qSort === 'accession_desc') {
        books.sort((a, b) => {
          const accA = a.accession_no || a.barcode || '';
          const accB = b.accession_no || b.barcode || '';
          const pA = parseAccession(accA);
          const pB = parseAccession(accB);
          if (pA.num !== pB.num && pA.num !== Infinity && pB.num !== Infinity) return pB.num - pA.num;
          return String(accB).localeCompare(String(accA), undefined, { numeric: true });
        });
      } else if (qSort === 'title') {
        books.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'th'));
      } else if (qSort === 'year') {
        books.sort((a, b) => (b.publication_year || '').localeCompare(a.publication_year || ''));
      } else if (qSort === 'author') {
        books.sort((a, b) => (a.author || '').localeCompare(b.author || '', 'th'));
      }

      const page = parseInt(req.query.page as string) || 1;
      const limitNum = parseInt(req.query.limit as string) || 0;
      const total = books.length;

      // Enable Vercel Edge CDN caching ONLY for public non-refresh GET requests; never cache admin/refresh responses
      if (!isAdmin && !forceRefresh) {
        res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=120');
      } else {
        res.setHeader('Cache-Control', 'no-store');
      }

      if (limitNum > 0) {
        const startIndex = (page - 1) * limitNum;
        const paginatedBooks = books.slice(startIndex, startIndex + limitNum);
        return res.status(200).json({
          success: true,
          books: paginatedBooks,
          total,
          totalCopies,
          page,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        });
      }
      return res.status(200).json({ success: true, books, total, totalCopies });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'POST') {
    const isAdmin = await verifyVercelAdminBearer(req);
    if (!isAdmin) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนเพิ่มรายการหนังสือ' });
    }
    try {
      const bookData = req.body || {};
      if (!bookData?.title || !String(bookData.title).trim()) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุชื่อเรื่อง (Title)' });
      }

      const cleanIsbn = String(bookData.isbn || '').replace(/[^a-zA-Z0-9]/g, '');
      const accFmt = formatAccessionNo(bookData.accession_no || bookData.barcode);
      const bookId =
        bookData.id ||
        (accFmt ? `book_reg_${accFmt}` : cleanIsbn ? `book_${cleanIsbn}_${Date.now()}` : `book_${Date.now()}`);
      const nowIso = new Date().toISOString();

      const raw505 = bookData['505 Contents'] ?? bookData.note_contents_505 ?? '';
      const val505 = String(raw505).trim() === '-' ? '' : String(raw505).trim();
      const data: any = {
        ...bookData,
        id: bookId,
        title: String(bookData.title).trim(),
        author: String(bookData.author || 'ไม่ระบุผู้แต่ง').trim(),
        isbn: String(bookData.isbn || '').trim(),
        accession_no: accFmt || bookData.accession_no || '',
        barcode: accFmt || bookData.barcode || '',
        ...(val505 ? { '505 Contents': val505, note_contents_505: val505 } : {}),
        created_at: bookData.created_at || nowIso,
        updated_at: nowIso,
      };

      const supaPayload = { ...data };
      let bErr: any = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const resUpsert = await supabase.from('books').upsert(supaPayload, { onConflict: 'id' });
        bErr = resUpsert.error;
        if (!bErr) break;
        const m = bErr.message?.match(/Could not find the '([^']+)' column/);
        if (bErr.code === 'PGRST204' && m && m[1]) {
          delete supaPayload[m[1]];
          continue;
        }
        break;
      }
      if (bErr) throw new Error(bErr.message);

      const custPayload: Record<string, any> = {
        id: bookId,
        cover_image: data.cover_image,
        illustration: data.illustration || data.cover_image,
        cover_source: data.cover_source || 'manual',
        status: data.status,
        title: data.title,
        author: data.author,
        publisher: data.publisher,
        category: data.category,
        call_number: data.call_number,
        updated_at: nowIso,
      };
      for (let attempt = 0; attempt < 6; attempt++) {
        const resCust = await supabase.from('book_customizations').upsert(custPayload, { onConflict: 'id' });
        if (!resCust.error) break;
        const m = resCust.error.message?.match(/Could not find the '([^']+)' column/);
        if (resCust.error.code === 'PGRST204' && m && m[1]) {
          delete custPayload[m[1]];
          continue;
        }
        break;
      }

      // Persist copy_metadata, recommended_book_ids, and marc21_records
      try {
        const { data: cfgRows } = await supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'recommended_book_ids']);
        const cMap: Record<string, any> = {};
        for (const r of cfgRows || []) cMap[r.config_key] = r.config_value;
        const copyMeta: Record<string, any> =
          cMap.copy_metadata && typeof cMap.copy_metadata === 'object' ? { ...cMap.copy_metadata } : {};
        const metaEntry = {
          show_in_opac: data.show_in_opac !== undefined ? Boolean(data.show_in_opac) : true,
          is_recommended: Boolean(data.is_recommended),
          copy_detail: String(data.copy_detail || ''),
          acquisition_source: String(data.acquisition_source || ''),
          fine_per_day: data.fine_per_day ?? null,
          max_hold_count: data.max_hold_count ?? 4,
          updated_at: nowIso,
        };
        copyMeta[bookId] = metaEntry;
        if (accFmt) copyMeta[`acc_${accFmt}`] = metaEntry;
        const cfgUpserts: any[] = [{ config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso }];
        if (data.is_recommended) {
          const recSet = new Set<string>(Array.isArray(cMap.recommended_book_ids) ? cMap.recommended_book_ids.map((x: any) => String(x)) : []);
          recSet.add(bookId);
          cfgUpserts.push({ config_key: 'recommended_book_ids', config_value: Array.from(recSet), updated_at: nowIso });
        }
        await supabase.from('system_admin_configs').upsert(cfgUpserts, { onConflict: 'config_key' });
        if (Array.isArray(data.marc_tags) && data.marc_tags.length > 0) {
          await supabase.from('marc21_records').upsert(
            {
              book_id: bookId,
              tag_020_isbn: data.isbn,
              tag_082_ddc: String(data.call_number || ''),
              tag_100_author: data.author,
              tag_245_title: data.title,
              tag_520_summary: String(data.description || ''),
              tag_650_subjects: String(data.subject || ''),
              marc_fields_json: data.marc_tags,
              updated_at: nowIso,
            },
            { onConflict: 'book_id' }
          );
        }
      } catch {}

      invalidateBooksSnapshotCache();
      return res.status(201).json({ success: true, id: bookId, book: data });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}

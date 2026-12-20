import crypto from 'crypto';
import { supabase } from '../../supabaseClient.js';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

const DEFAULT_GOOGLE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1IXKv6ZCq5AdUxZcKYsUz1IY3uH9qBxnMTTuYgeT7RRg/export?format=csv&gid=889338917';

async function saveBatchBooksToSupabase(books: any[]) {
  if (!books || books.length === 0) return;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < books.length; i += CHUNK_SIZE) {
    const chunk = books.slice(i, i + CHUNK_SIZE).map((b) => ({
      id: b.id,
      title: b.title || '',
      subtitle: b.subtitle || null,
      author: b.author || null,
      co_authors: b.co_authors || null,
      isbn: b.isbn || null,
      barcode: b.barcode || null,
      accession_no: b.accession_no || null,
      publisher: b.publisher || null,
      publication_place: b.publication_place || null,
      publication_year: b.publication_year || null,
      edition: b.edition || null,
      pages: b.pages || null,
      language: b.language || 'ไทย',
      category: b.category || null,
      subject: b.subject || null,
      keywords: b.keywords || null,
      call_number: b.call_number || null,
      ddc: b.ddc || null,
      price: b.price || null,
      series: b.series || null,
      translator: b.translator || null,
      illustration: b.illustration || null,
      cover_image: b.cover_image || null,
      cover_source: b.cover_source || null,
      description: b.description || null,
      status: b.status || 'พร้อมให้บริการ',
      source: b.source || 'Google Sheet (MARC 21)',
      updated_at: b.updated_at || new Date().toISOString(),
    }));
    const { error } = await supabase.from('books').upsert(chunk, { onConflict: 'id' });
    if (error) {
      console.warn('[Supabase Sync] Chunk upsert error:', error.message);
    }
  }
}

function resolveAction(req: any): string {
  const qAction = req?.query?.action;
  if (typeof qAction === 'string' && qAction.trim()) return qAction.trim();
  if (Array.isArray(qAction) && qAction[0]) return String(qAction[0]).trim();
  const urlPath = String(req?.url || '').split('?')[0];
  const match = urlPath.match(/\/api\/sheets\/([^/]+)\/?$/i);
  return match ? decodeURIComponent(match[1]) : '';
}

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

function validateGoogleSheetUrl(rawUrl: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1024) {
    return { ok: false, error: 'URL ของ Google Sheet ไม่ถูกต้อง' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'รูปแบบ URL ของ Google Sheet ไม่ถูกต้อง' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'รองรับเฉพาะลิงก์ HTTPS ของ Google Sheets เท่านั้น' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'docs.google.com' && host !== 'spreadsheets.google.com') {
    return { ok: false, error: 'อนุญาตให้ซิงก์ข้อมูลจากโดเมน Google Sheets เท่านั้น' };
  }
  if (!parsed.pathname.startsWith('/spreadsheets/')) {
    return { ok: false, error: 'พาธของลิงก์ Google Sheets ไม่ถูกต้อง' };
  }
  let normalized = parsed.toString();
  if (!normalized.includes('export?format=csv') && !normalized.includes('output=csv')) {
    const idMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9-_]+)/);
    const gidMatch = normalized.match(/gid=([0-9]+)/);
    if (idMatch) {
      const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
      normalized = `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv${gidParam}`;
    }
  }
  return { ok: true, url: normalized };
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

export default async function handler(req: any, res: any) {
  applySafeCors(req, res, 'GET,OPTIONS,POST');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const action = resolveAction(req);

  if (action === 'info') {
    if (req.method !== 'GET') {
      return res.status(405).json({ success: false, error: 'Method Not Allowed' });
    }

    try {
      const { data, error } = await supabase.from('sheet_sync_info').select('*').limit(1);
      if (!error && data && data.length > 0) {
        return res.status(200).json({ success: true, info: data[0] });
      }

      const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
      let booksCount = 2452;
      if (fs.existsSync(cachePath)) {
        try {
          const raw = fs.readFileSync(cachePath, 'utf8');
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.books)) {
            booksCount = parsed.books.length;
          }
        } catch {}
      }

      const defaultInfo = {
        url: DEFAULT_GOOGLE_SHEET_URL,
        totalBooks: booksCount,
        lastSync: new Date().toISOString(),
        status: 'success',
      };

      return res.status(200).json({ success: true, info: defaultInfo });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (action === 'sync') {
    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method Not Allowed' });
    }

    const isAdmin = await verifyVercelAdminBearer(req);
    if (!isAdmin) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนซิงก์ Google Sheets' });
    }

    try {
      const rawSheetUrl = req.body?.url || DEFAULT_GOOGLE_SHEET_URL;
      const validated = validateGoogleSheetUrl(rawSheetUrl);
      if (!validated.ok) {
        return res.status(400).json({ success: false, error: validated.error });
      }
      const sheetUrl = validated.url;
      const response = await fetch(sheetUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        redirect: 'follow',
      });

      if (!response.ok) {
        return res.status(400).json({
          success: false,
          error: `Failed to fetch Google Sheet: ${response.status} ${response.statusText}`,
        });
      }

      const csvText = await response.text();
      const workbook = XLSX.read(csvText, { type: 'string' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const rows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

      if (rows.length < 2) {
        return res
          .status(400)
          .json({ success: false, error: 'Google Sheet does not contain enough data.' });
      }

      const categoriesSet = new Set<string>();
      let booksToSave: any[] = [];

      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.length < 7) continue;

        const rawTitle = String(r[6] || '').trim();
        if (!rawTitle) continue;

        let title = rawTitle;
        let subtitle = String(r[7] || '').trim();

        if (rawTitle.includes(' = ')) {
          const parts = rawTitle.split(' = ');
          title = parts[0].trim();
          if (!subtitle && parts[1]) {
            subtitle = parts[1].split(' / ')[0].trim();
          }
        }
        if (title.includes(' / ')) {
          title = title.split(' / ')[0].trim();
        }
        title = title.replace(/[/:]\s*$/, '').trim();

        const author = String(r[4] || r[5] || r[8] || 'ไม่ระบุผู้แต่ง')
          .replace(/[/]\s*$/, '')
          .trim();
        const rawAccession = String(r[2] || '').trim();
        const accessionNo = rawAccession || String(i);
        const barcode = rawAccession || `B${String(i).padStart(7, '0')}`;
        const isbn = String(r[3] || '').trim() || barcode;
        const ddc = String(r[9] || '').trim();
        const callSub = String(r[10] || '').trim();
        const callNumber = ddc && callSub ? `${ddc} ${callSub}` : ddc || callSub || '000';
        const pubPlace = String(r[11] || 'กรุงเทพฯ').trim();
        const publisher = String(r[12] || 'ไม่ระบุสำนักพิมพ์').trim();
        const pubYear = String(r[13] || '').trim() || '2560';
        const pages = String(r[14] || '200').trim();
        const subject = String(r[16] || '').trim();
        const shelfCategory = String(r[26] || '').trim();
        const category = shelfCategory || subject || 'ทั่วไป';
        categoriesSet.add(category);

        const desc =
          String(r[18] || '').trim() ||
          `หนังสือ "${title}" โดย ${author} สำนักพิมพ์ ${publisher}`;
        const edition = String(r[19] || 'พิมพ์ครั้งที่ 1').trim();
        const price = String(r[20] || '').trim();
        const series = String(r[21] || '').trim();
        const translator = String(r[22] || '').trim();
        const rawStatus = String(r[27] || '').trim();
        const status =
          rawStatus === 'ถูกยืม' || rawStatus === 'ถูกยืมแล้ว'
            ? 'ถูกยืมแล้ว'
            : 'พร้อมให้บริการ';

        const bookId = rawAccession
          ? `book_reg_${rawAccession}`
          : barcode
            ? `book_reg_${barcode}`
            : `book_${isbn.replace(/[^a-zA-Z0-9]/g, '')}`;

        const rawIllustration = String(r[15] || '').trim();
        const cleanIsbn = isbn.replace(/[^a-zA-Z0-9]/g, '');
        let coverImage =
          cleanIsbn.length >= 10
            ? `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg?default=https%3A%2F%2Fimages.unsplash.com%2Fphoto-1544947950-fa07a98d237f%3Fauto%3Dformat%26fit%3Dcrop%26q%3D80%26w%3D600`
            : 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=600';

        if (
          rawIllustration &&
          (rawIllustration.startsWith('https://') ||
            (rawIllustration.startsWith('http://') && !rawIllustration.includes('localhost')))
        ) {
          coverImage = rawIllustration;
        }

        booksToSave.push({
          id: bookId,
          title,
          subtitle,
          author,
          co_authors: translator ? `ผู้แปล: ${translator}` : '',
          isbn,
          barcode,
          accession_no: accessionNo,
          publisher,
          publication_place: pubPlace,
          publication_year: pubYear,
          edition,
          pages,
          language: 'ไทย',
          category,
          subject,
          keywords: `${title}, ${author}, ${category}, ${publisher}, ${subject}`,
          call_number: callNumber,
          ddc,
          price,
          series,
          translator,
          illustration: rawIllustration,
          cover_image: coverImage,
          description: desc,
          status,
          source: 'Google Sheet (MARC 21)',
          updated_at: new Date().toISOString(),
        });
      }

      try {
        const { data: customData } = await supabase.from('book_customizations').select('*');
        if (customData && customData.length > 0) {
          const customMap = new Map();
          customData.forEach((item) => customMap.set(item.id, item));
          booksToSave = booksToSave.map((b) => {
            if (customMap.has(b.id)) {
              return { ...b, ...customMap.get(b.id) };
            }
            return b;
          });
        }
      } catch {}

      await saveBatchBooksToSupabase(booksToSave);

      const syncInfo = {
        id: 'current',
        url: sheetUrl,
        total_books: booksToSave.length,
        total_categories: categoriesSet.size,
        last_sync: new Date().toISOString(),
        status: 'success',
      };
      const warnings: string[] = [];
      const { error: syncInfoErr } = await supabase.from('sheet_sync_info').upsert(syncInfo);
      if (syncInfoErr) {
        console.warn('[Google Sheet Sync] sheet_sync_info upsert warning:', syncInfoErr.message);
        warnings.push(`บันทึกประวัติการซิงค์ไม่สำเร็จ: ${syncInfoErr.message}`);
      }

      try {
        const catArray = Array.from(categoriesSet).map((name, idx) => ({
          id: `cat_sheet_${idx + 1}`,
          name,
          description: `หมวดหมู่/สถานที่จัดเก็บ: ${name}`,
        }));
        const { error: catErr } = await supabase.from('categories').upsert(catArray, { onConflict: 'name' });
        if (catErr) {
          console.warn('[Google Sheet Sync] categories upsert warning:', catErr.message);
          warnings.push(`อัปเดตหมวดหมู่ไม่สำเร็จ: ${catErr.message}`);
        }
      } catch (catEx: any) {
        console.warn('[Google Sheet Sync] categories upsert exception:', catEx?.message || catEx);
        warnings.push(`อัปเดตหมวดหมู่ไม่สำเร็จ: ${catEx?.message || String(catEx)}`);
      }

      return res.status(200).json({
        success: true,
        url: sheetUrl,
        totalBooks: booksToSave.length,
        totalCategories: categoriesSet.size,
        lastSync: syncInfo.last_sync,
        status: 'success',
        message: `ซิงค์ข้อมูลสำเร็จจำนวน ${booksToSave.length} เล่ม และ ${categoriesSet.size} หมวดหมู่ ลงฐานข้อมูล Supabase เรียบร้อย`,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    } catch (err: any) {
      console.error('Google Sheet Sync Error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(404).json({ success: false, error: 'Not Found' });
}

import crypto from 'crypto';
import { supabase } from '../../supabaseClient.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

async function saveBatchBooksToSupabase(books: any[]) {
  if (!books || books.length === 0) return;
  const CHUNK_SIZE = 150;
  for (let i = 0; i < books.length; i += CHUNK_SIZE) {
    const chunk = books.slice(i, i + CHUNK_SIZE).map(b => ({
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
      '505 Contents': b['505 Contents'] || b.note_contents_505 || null,
      status: b.status || 'พร้อมให้บริการ',
      resource_type: b.resource_type || null,
      storage_location: b.storage_location || null,
      library_branch: b.library_branch || null,
      source: b.source || 'Imported Excel/CSV',
      updated_at: b.updated_at || new Date().toISOString()
    }));
    let chunkToSave = chunk;
    let error: any = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const resUp = await supabase.from('books').upsert(chunkToSave, { onConflict: 'id' });
      error = resUp.error;
      if (!error) break;
      const m = error.message?.match(/Could not find the '([^']+)' column/);
      if (error.code === 'PGRST204' && m && m[1]) {
        const missingCol = m[1];
        chunkToSave = chunkToSave.map((item: any) => {
          const copy = { ...item };
          delete copy[missingCol];
          return copy;
        });
        continue;
      }
      break;
    }
    if (error) {
      throw new Error(`Supabase batch upsert failed: ${error.message}`);
    }
  }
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
  applySafeCors(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const isAdmin = await verifyVercelAdminBearer(req);
  if (!isAdmin) {
    return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนนำเข้าหนังสือ' });
  }

  try {
    const { books } = req.body;
    if (!Array.isArray(books) || books.length === 0) {
      return res.status(400).json({ success: false, error: 'Books array is required.' });
    }

    const results = {
      imported: 0,
      failed: 0,
      items: [] as any[]
    };

    const batchBooks: any[] = [];

    for (let i = 0; i < books.length; i++) {
      const b = books[i];
      if (!b?.title || !String(b.title).trim()) {
        results.failed++;
        continue;
      }

      const cleanIsbn = String(b.isbn || '').replace(/[^a-zA-Z0-9]/g, '');
      const rawAcc = String(b.accession_no || b.barcode || '').trim();
      const accFmt = /^\d+$/.test(rawAcc) && rawAcc.length < 10 ? rawAcc.padStart(10, '0') : rawAcc;
      const bookId = b.id || (accFmt ? `book_reg_${accFmt}` : `book_${cleanIsbn || `${Date.now()}_${i}`}`);

      const data = {
        id: bookId,
        title: String(b.title || '').trim(),
        subtitle: String(b.subtitle || '').trim(),
        author: String(b.author || 'ไม่ระบุผู้แต่ง').trim(),
        co_authors: String(b.co_authors || '').trim(),
        isbn: String(b.isbn || '').trim(),
        publisher: String(b.publisher || 'ไม่ระบุสำนักพิมพ์').trim(),
        publication_place: String(b.publication_place || 'กรุงเทพฯ').trim(),
        publication_year: String(b.publication_year || new Date().getFullYear()).trim(),
        edition: String(b.edition || 'พิมพ์ครั้งที่ 1').trim(),
        pages: String(b.pages || '200').trim(),
        language: String(b.language || 'ไทย').trim(),
        category: String(b.category || 'ทั่วไป').trim(),
        subject: String(b.subject || '').trim(),
        keywords: String(b.keywords || '').trim(),
        call_number: String(b.call_number || '000').trim(),
        ddc: String(b.ddc || '').trim(),
        barcode: accFmt || `B${Math.random().toString().substring(2, 9)}`,
        accession_no: accFmt,
        cover_image: String(b.cover_image || 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=600').trim(),
        description: String(b.description || 'นำเข้าจากระบบพอร์ตไฟล์').trim(),
        '505 Contents': String(b['505 Contents'] || b.note_contents_505 || '').trim() || null,
        status: String(b.status || '').trim() || 'พร้อมให้บริการ',
        resource_type: String(b.resource_type || '').trim(),
        storage_location: String(b.storage_location || '').trim(),
        library_branch: String(b.library_branch || '').trim(),
        price: String(b.price || '').trim(),
        series: String(b.series || '').trim(),
        translator: String(b.translator || '').trim(),
        illustration: String(b.illustration || '').trim(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      batchBooks.push(data);
      results.imported++;
      results.items.push({ id: bookId, title: data.title });
    }

    // Save batch books directly in chunks to Supabase
    await saveBatchBooksToSupabase(batchBooks);

    // Upsert categories in Supabase
    const warnings: string[] = [];
    try {
      const categoriesSet = new Set<string>();
      batchBooks.forEach(b => {
        if (b.category) categoriesSet.add(b.category);
      });
      if (categoriesSet.size > 0) {
        const catArray = Array.from(categoriesSet).map((name, idx) => ({
          id: `cat_batch_${idx + 1}_${Date.now()}`,
          name,
          description: `หมวดหมู่: ${name}`
        }));
        const { error: catErr } = await supabase.from('categories').upsert(catArray, { onConflict: 'name' });
        if (catErr) {
          console.warn('[Batch API] categories upsert warning:', catErr.message);
          warnings.push(`อัปเดตหมวดหมู่ไม่สำเร็จ: ${catErr.message}`);
        }
      }
    } catch (catEx: any) {
      console.warn('[Batch API] categories upsert exception:', catEx?.message || catEx);
      warnings.push(`อัปเดตหมวดหมู่ไม่สำเร็จ: ${catEx?.message || String(catEx)}`);
    }

    return res.status(200).json({ success: true, ...results, ...(warnings.length > 0 ? { warnings } : {}) });
  } catch (err: any) {
    console.error('[Batch API Error]:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
}

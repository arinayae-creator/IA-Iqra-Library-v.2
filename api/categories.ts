import crypto from 'crypto';
import { supabase } from '../supabaseClient.js';
import fs from 'fs';
import path from 'path';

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
  applySafeCors(req, res, 'GET,POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    try {
      const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
      let cachedData: any = null;
      try {
        if (fs.existsSync(cachePath)) {
          cachedData = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        }
      } catch {}

      let supaCategories: any[] = [];
      try {
        const { data, error } = await supabase.from('categories').select('*');
        if (!error && data) supaCategories = data;
      } catch {}

      const mergedCategoriesMap = new Map<string, any>();
      const fallbackCategories = [
        { id: 'cat_1', name: 'วรรณกรรมเยาวชน', description: 'หนังสือและเรื่องสั้นสำหรับเด็กและเยาวชน' },
        { id: 'cat_2', name: 'นวนิยายแฟนตาซี', description: 'นิยายจินตนาการ เวทมนตร์ คาถา' },
        { id: 'cat_3', name: 'พัฒนาตนเอง', description: 'เทคนิคการคิด การจัดระเบียบชีวิต' },
      ];
      fallbackCategories.forEach((c) => mergedCategoriesMap.set(c.name, c));

      if (cachedData && Array.isArray(cachedData.categories)) {
        cachedData.categories.forEach((c: any) => mergedCategoriesMap.set(c.name, c));
      }
      supaCategories.forEach((c: any) => mergedCategoriesMap.set(c.name, c));

      const categories = Array.from(mergedCategoriesMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'th'));
      return res.status(200).json({ success: true, categories });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'POST') {
    const isAdmin = await verifyVercelAdminBearer(req);
    if (!isAdmin) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนเพิ่มหมวดหมู่' });
    }
    try {
      const { name, description } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ success: false, error: 'Name is required' });
      }
      const catId = `cat_${Date.now()}`;
      const data = { id: catId, name: String(name).trim(), description: String(description || '').trim() };
      const { error } = await supabase.from('categories').upsert(data, { onConflict: 'name' });
      if (error) throw new Error(error.message);
      return res.status(201).json({ success: true, id: catId, category: data });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}

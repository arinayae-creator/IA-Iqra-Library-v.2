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
}

export default async function handler(req: any, res: any) {
  applySafeCors(req, res, 'GET,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  try {
    const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
    let cachedData: any = null;
    try {
      if (fs.existsSync(cachePath)) {
        cachedData = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      }
    } catch {}

    const supaBooks: any[] = [];
    const pageSize = 1000;
    try {
      for (let from = 0; from < 25000; from += pageSize) {
        const { data, error } = await supabase
          .from('books')
          .select('publisher')
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error || !Array.isArray(data) || data.length === 0) break;
        supaBooks.push(...data);
        if (data.length < pageSize) break;
      }
    } catch {}

    const pubSet = new Set<string>();
    if (cachedData && Array.isArray(cachedData.books)) {
      cachedData.books.forEach((b: any) => {
        const p = b.publisher;
        if (p && typeof p === 'string' && p.trim() && p.trim() !== 'ไม่ระบุสำนักพิมพ์' && p.trim() !== '-') {
          pubSet.add(p.trim());
        }
      });
    }
    supaBooks.forEach((sb: any) => {
      const p = sb.publisher;
      if (p && typeof p === 'string' && p.trim() && p.trim() !== 'ไม่ระบุสำนักพิมพ์' && p.trim() !== '-') {
        pubSet.add(p.trim());
      }
    });

    const publishers = Array.from(pubSet).sort((a, b) => a.localeCompare(b, 'th'));
    return res.status(200).json({ success: true, publishers });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

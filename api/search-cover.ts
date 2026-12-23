import { supabase } from '../supabaseClient.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '1mb',
    },
  },
};

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 4500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/gi, '/')
    .replace(/\\u002f/gi, '/');
}

function isUsableCoverCandidate(url: string): boolean {
  if (!url || !url.startsWith('https://')) return false;
  const lower = url.toLowerCase();
  if (
    lower.includes('.svg') ||
    lower.includes('avatar') ||
    lower.includes('favicon') ||
    lower.includes('logo') ||
    lower.includes('sprite') ||
    lower.includes('blank.') ||
    lower.includes('1x1')
  ) {
    return false;
  }
  return true;
}

function scoreCoverHost(url: string): number {
  const lower = url.toLowerCase();
  if (
    lower.includes('se-ed.com') ||
    lower.includes('naiin.com') ||
    lower.includes('chulabook.com') ||
    lower.includes('b2s.co.th') ||
    lower.includes('mebmarket.com') ||
    lower.includes('ookbee.com') ||
    lower.includes('books.google') ||
    lower.includes('googleapis.com')
  ) {
    return 3;
  }
  if (
    lower.includes('susercontent.com') ||
    lower.includes('lnwfile.com') ||
    lower.includes('media-amazon.com') ||
    lower.includes('images-na.ssl-images-amazon.com') ||
    lower.includes('openlibrary.org')
  ) {
    return 2;
  }
  return 1;
}

// Helper: Real Internet Book Cover Search (Google Books, Bing Images, DuckDuckGo & Verified OpenLibrary)
async function searchInternetBookCover(
  title: string,
  author = '',
  publisher = '',
  isbn = ''
): Promise<{ url: string; source: string } | null> {
  const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
  const cleanTitle = (title || '')
    .split('/')[0]
    .split('=')[0]
    .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanAuthor = (author || '')
    .split('/')[0]
    .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanPublisher = (publisher || '')
    .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Google Books API (try ISBN first, then Title + Author, then Title)
  try {
    const gbApiKey = process.env.GOOGLE_BOOKS_API_KEY || '';
    const keyParam = gbApiKey ? `&key=${encodeURIComponent(gbApiKey)}` : '';
    const gbQueries: string[] = [];
    if (cleanIsbn.length >= 10) gbQueries.push(`isbn:${cleanIsbn}`);
    if (cleanTitle && cleanAuthor && cleanAuthor !== '-') {
      gbQueries.push(`intitle:${cleanTitle}+inauthor:${cleanAuthor}`);
    }
    if (cleanTitle) gbQueries.push(`intitle:${cleanTitle}`);

    for (const q of gbQueries) {
      const gbRes = await fetchWithTimeout(
        `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5${keyParam}`,
        {},
        4000
      );
      if (gbRes.status === 429) break; // Quota limited on shared IP — move straight to next source
      if (gbRes.ok) {
        const gbData = await gbRes.json();
        if (Array.isArray(gbData.items) && gbData.items.length > 0) {
          for (const item of gbData.items) {
            const imgLinks = item.volumeInfo?.imageLinks;
            if (imgLinks?.large || imgLinks?.medium || imgLinks?.thumbnail || imgLinks?.smallThumbnail) {
              let imgUrl = (
                imgLinks.large ||
                imgLinks.medium ||
                imgLinks.thumbnail ||
                imgLinks.smallThumbnail
              ).replace('http://', 'https://');
              imgUrl = imgUrl.replace('&edge=curl', '');
              return { url: imgUrl, source: 'google_books' };
            }
          }
        }
      }
    }
  } catch (e) {
    console.error('Google Books API search notice:', e);
  }

  // 2. Bing Images Live Search (reliable from Vercel AWS datacenter IPs where DuckDuckGo blocks)
  try {
    const bingQueries: string[] = [];
    if (cleanIsbn.length >= 10 && cleanTitle) {
      bingQueries.push(`หนังสือ "${cleanTitle}" ${cleanIsbn}`);
    }
    if (cleanTitle) {
      bingQueries.push(`ปกหนังสือ "${cleanTitle}" ${cleanAuthor || cleanPublisher}`.trim());
    } else if (cleanIsbn.length >= 10) {
      bingQueries.push(`book cover ${cleanIsbn}`);
    }

    for (const query of bingQueries) {
      const bingRes = await fetchWithTimeout(
        `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
          },
        },
        5000
      );
      if (!bingRes.ok) continue;
      const html = await bingRes.text();

      const murlMatches = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/g)]
        .map((m) => decodeHtmlEntities(m[1]).replace(/^http:\/\//i, 'https://'))
        .filter(isUsableCoverCandidate);

      if (murlMatches.length > 0) {
        const sorted = [...new Set(murlMatches)].sort((a, b) => scoreCoverHost(b) - scoreCoverHost(a));
        return { url: sorted[0], source: 'bing_search' };
      }

      // Fallback to Bing's own HTTPS thumbnail mirror (turl) if murl wasn't present
      const turlMatches = [...html.matchAll(/turl&quot;:&quot;(https:\/\/tse\d+\.mm\.bing\.net\/[^&]+?)&quot;/g)]
        .map((m) => decodeHtmlEntities(m[1]));
      if (turlMatches.length > 0) {
        return { url: turlMatches[0], source: 'bing_search' };
      }
    }
  } catch (e) {
    console.error('Bing image search notice:', e);
  }

  // 3. DuckDuckGo Image Live Search (secondary fallback)
  try {
    const query = `ปกหนังสือ "${cleanTitle}" ${cleanAuthor || cleanPublisher}`.trim();
    if (cleanTitle) {
      const pageRes = await fetchWithTimeout(
        `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          },
        },
        4000
      );
      const html = await pageRes.text();
      const vqdMatch = html.match(/vqd=([\d-]+)/) || html.match(/vqd="([\d-]+)"/);
      if (vqdMatch) {
        const vqd = vqdMatch[1];
        const imgRes = await fetchWithTimeout(
          `https://duckduckgo.com/i.js?l=th-th&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=,,,`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              Referer: 'https://duckduckgo.com/',
            },
          },
          4000
        );
        if (imgRes.ok) {
          const data = await imgRes.json();
          if (Array.isArray(data.results) && data.results.length > 0) {
            const valid = data.results.find((r: any) => isUsableCoverCandidate(String(r?.image || '')));
            if (valid) {
              return { url: valid.image, source: 'internet_search' };
            }
          }
        }
      }
    }
  } catch (e) {
    console.error('DuckDuckGo image search notice:', e);
  }

  // 4. Open Library by ISBN (STRICTLY verify with ?default=false so we never return a 1x1 blank GIF!)
  if (cleanIsbn.length >= 10) {
    try {
      const verifyUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
      const headRes = await fetchWithTimeout(verifyUrl, { method: 'HEAD' }, 3500);
      if (headRes.ok) {
        return {
          url: verifyUrl,
          source: 'open_library',
        };
      }
    } catch (e) {
      console.error('OpenLibrary cover verification notice:', e);
    }
  }

  return null;
}

export default async function handler(req: any, res: any) {
  const origin = String(req?.headers?.origin || '').trim();
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim().toLowerCase();
  if (origin && host) {
    try {
      if (new URL(origin).host.toLowerCase() === host) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {}
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, X-Requested-With');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {}
    }
    const { bookId, title, author, publisher, isbn } = body || {};

    let targetTitle = title || '';
    let targetAuthor = author || '';
    let targetPublisher = publisher || '';
    let targetIsbn = isbn || '';

    // If only bookId is passed, fetch details from Supabase
    if (bookId && (!targetTitle || targetTitle.trim() === '')) {
      try {
        const { data: book } = await supabase.from('books').select('*').eq('id', bookId).single();
        if (book) {
          targetTitle = book.title || '';
          targetAuthor = book.author || '';
          targetPublisher = book.publisher || '';
          targetIsbn = book.isbn || '';
        }
      } catch (sbErr) {
        console.warn('Fetch book details from Supabase note:', sbErr);
      }
    }

    if (!targetTitle && !targetIsbn) {
      return res.status(400).json({ success: false, error: 'Title or ISBN is required to search cover' });
    }

    const result = await searchInternetBookCover(targetTitle, targetAuthor, targetPublisher, targetIsbn);

    if (result && result.url) {
      // If bookId is present, persist to Supabase
      if (bookId) {
        const nowIso = new Date().toISOString();
        const updatePayload = {
          cover_image: result.url,
          illustration: result.url,
          cover_source: result.source,
          updated_at: nowIso,
        };
        try {
          await supabase.from('books').update(updatePayload).eq('id', bookId);
          await supabase.from('book_customizations').upsert({ id: bookId, ...updatePayload }, { onConflict: 'id' });
        } catch (sbUpdateErr) {
          console.warn('Update cover to Supabase note:', sbUpdateErr);
        }
      }

      return res.status(200).json({
        success: true,
        cover_image: result.url,
        illustration: result.url,
        source: result.source,
        message: 'ค้นพบและบันทึกภาพหน้าปกจากอินเทอร์เน็ตสำเร็จ',
      });
    }

    return res.status(200).json({
      success: false,
      message: 'ไม่พบภาพหน้าปกที่ตรงกันจากอินเทอร์เน็ต',
    });
  } catch (error: any) {
    console.error('API /api/search-cover error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'เกิดข้อผิดพลาดในการค้นหาภาพปก',
    });
  }
}

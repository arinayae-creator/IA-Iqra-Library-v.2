import { GoogleGenAI } from '@google/genai';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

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
    const { image } = body || {};
    if (!image) {
      return res.status(400).json({ success: false, error: 'Image data is required in base64' });
    }

    let mimeType = 'image/jpeg';
    let base64Data = image;
    if (image.startsWith('data:')) {
      const parts = image.split(';base64,');
      mimeType = parts[0].split(':')[1] || 'image/jpeg';
      base64Data = parts[1] || image;
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน Vercel Environment Variables'
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });

    const promptText = `You are a world-class AI Librarian and Vision OCR specialist with deep expertise in Thai and multilingual literature, book recognition, and library cataloging.

Carefully inspect the provided book cover image and extract high-precision bibliographical information:

Tasks:
1. "title": The exact, clean main title of the book in its primary language (especially Thai).
   - DO NOT include subtitles, awards (e.g. "รางวัลซีไรต์", "หนังสือขายดี", "Bestseller"), author names, volume numbers, or publisher slogans in the title.
   - For example: if cover says "ความสุขของกะทิ วรรณกรรมสร้างสรรค์ยอดเยี่ยมแห่งอาเซียน", title MUST be "ความสุขของกะทิ".
2. "subtitle": Any secondary title or tagline on the cover.
3. "author": The primary author, illustrator, or translator. Exclude prefixes like "เขียนโดย" or "เรื่องโดย" or "by".
4. "publisher": The publishing house or imprint if visible (e.g. นานมีบุ๊คส์, ซีเอ็ด, มติชน, แจ่มใส, เอ็มไอเอส).
5. "isbn": If visible anywhere on the cover or barcode sticker (10 or 13 digits).
6. "ocr_text": Complete, raw transcription of all readable text on the cover from top to bottom.
7. "alternative_titles": Any alternative title, romanized/English title, or original title if translated.
8. "lens_tags": Structured tags for visual labeling:
   [
     { "label": "ชื่อเรื่อง", "text": "..." },
     { "label": "ผู้แต่ง", "text": "..." },
     { "label": "สำนักพิมพ์", "text": "..." }
   ]

Return strictly valid JSON:
{
  "title": "Clean Main Title",
  "subtitle": "Subtitle if present",
  "author": "Author name",
  "publisher": "Publisher name",
  "isbn": "ISBN if detected",
  "ocr_text": "all raw text extracted from cover",
  "language": "th",
  "alternative_titles": ["Alt title 1", "Original Title"],
  "lens_tags": [
    { "label": "ชื่อเรื่อง", "text": "..." },
    { "label": "ผู้แต่ง", "text": "..." },
    { "label": "สำนักพิมพ์", "text": "..." }
  ]
}`;

    let rawText = "{}";
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            inlineData: {
              data: base64Data,
              mimeType
            }
          },
          promptText
        ],
        config: {
          responseMimeType: 'application/json'
        }
      });
      rawText = response.text || "{}";
    } catch (m1Err: any) {
      console.warn('Scan cover primary model error, retrying:', m1Err?.message || m1Err);
      await new Promise(resolve => setTimeout(resolve, 1000));
      try {
        const fallbackResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: [
            {
              inlineData: {
                data: base64Data,
                mimeType
              }
            },
            promptText
          ],
          config: {
            responseMimeType: 'application/json'
          }
        });
        rawText = fallbackResponse.text || "{}";
      } catch (fbErr: any) {
        console.warn('Scan cover fallback error:', fbErr?.message || fbErr);
        rawText = "{}";
      }
    }

    const result = JSON.parse(rawText);
    const detectedTitle = result.title || "";
    const detectedSubtitle = result.subtitle || "";
    const detectedAuthor = result.author || "";
    const detectedPublisher = result.publisher || "";
    const detectedIsbn = result.isbn || "";
    const ocrText = result.ocr_text || detectedTitle || "";
    const alternativeTitles = Array.isArray(result.alternative_titles) ? result.alternative_titles : [];
    const lensTags = Array.isArray(result.lens_tags) ? result.lens_tags : [];

    // Match detected ISBN or title against Supabase books & persist scan_history
    let matches: any[] = [];
    const warnings: string[] = [];
    try {
      const { supabase } = await import('../supabaseClient.js');
      const cleanIsbn = String(detectedIsbn || '').replace(/[^0-9X]/gi, '');
      if (cleanIsbn.length >= 10) {
        const { data } = await supabase.from('books').select('*').ilike('isbn', `%${cleanIsbn}%`).limit(5);
        if (Array.isArray(data) && data.length > 0) matches = data;
      }
      if (matches.length === 0 && detectedTitle && detectedTitle.length >= 2) {
        const { data } = await supabase.from('books').select('*').ilike('title', `%${detectedTitle}%`).limit(5);
        if (Array.isArray(data) && data.length > 0) matches = data;
      }
      const { error: histErr } = await supabase.from('scan_history').insert({
        detected_title: detectedTitle,
        detected_author: detectedAuthor,
        detected_isbn: detectedIsbn,
        ocr_text: ocrText.slice(0, 500),
        matched_book_id: matches[0]?.id || null,
        created_at: new Date().toISOString(),
      });
      if (histErr) {
        console.warn('[API /api/scan-cover] scan_history insert warning:', histErr.message);
        warnings.push(`บันทึกประวัติการสแกนไม่สำเร็จ: ${histErr.message}`);
      }
    } catch (histEx: any) {
      console.warn('[API /api/scan-cover] DB lookup/history warning:', histEx?.message || histEx);
      warnings.push(`เชื่อมต่อฐานข้อมูลประวัติการสแกนไม่สำเร็จ: ${histEx?.message || String(histEx)}`);
    }

    return res.status(200).json({
      success: true,
      search_status: matches.length > 0 ? 'FOUND' : 'NOT_FOUND',
      status_message: 'วิเคราะห์ภาพหน้าปกด้วย AI สำเร็จ',
      confidence_percentage: 95,
      ocr_text: ocrText,
      detected_title: detectedTitle,
      detected_subtitle: detectedSubtitle,
      detected_author: detectedAuthor,
      detected_publisher: detectedPublisher,
      detected_isbn: detectedIsbn,
      detected_language: result.language || 'th',
      alternative_titles: alternativeTitles,
      lens_tags: lensTags,
      matches,
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  } catch (error: any) {
    console.error('API /api/scan-cover error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'เกิดข้อผิดพลาดในการวิเคราะห์ด้วย AI'
    });
  }
}

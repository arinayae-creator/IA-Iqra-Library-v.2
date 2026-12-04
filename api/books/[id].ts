import { supabase } from '../../supabaseClient';
import fs from 'fs';
import path from 'path';

export default async function handler(req: any, res: any) {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST,PUT,DELETE');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      req.body = {};
    }
  }

  const { id } = req.query;
  if (!id) {
    return res.status(400).json({ success: false, error: 'Book ID is required' });
  }

  if (req.method === 'POST' && String(id).trim().toLowerCase() === 'return') {
    try {
      const { code, bookId, operatorUsername, operatorName: explicitOperatorName } = req.body || {};
      const rawCode = String(code || bookId || '').trim();
      if (!rawCode) {
        return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
      }

      const formatAcc = (v: unknown) => {
        const s = String(v ?? '').trim();
        if (!s) return '';
        return /^\d+$/.test(s) && s.length < 10 ? s.padStart(10, '0') : s;
      };
      const formattedAcc = formatAcc(rawCode);
      const formattedAcc8 = /^\d+$/.test(rawCode) && rawCode.length < 8 ? rawCode.padStart(8, '0') : '';
      const strippedZero = rawCode.replace(/^0+/, '');

      let matchedBook: any = null;
      if (bookId) {
        const { data } = await supabase.from('books').select('*').eq('id', String(bookId)).maybeSingle();
        if (data) matchedBook = data;
      }
      if (!matchedBook) {
        const candidates = Array.from(new Set([rawCode, formattedAcc, formattedAcc8, strippedZero].filter(Boolean)));
        for (const col of ['accession_no', 'barcode', 'id']) {
          const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
          if (data && data.length > 0) {
            matchedBook = data[0];
            break;
          }
        }
      }

      if (!matchedBook) {
        return res.status(404).json({
          success: false,
          error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด / เลขทะเบียน "${rawCode}" ในระบบ`,
        });
      }

      const [statusRes, metaRes, customRes] = await Promise.all([
        supabase.from('biblio_status_dm').select('code, description'),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'book_copy_metadata', 'return_cart_logs']),
        supabase.from('book_customizations').select('status').eq('id', matchedBook.id).maybeSingle(),
      ]);

      const statuses = statusRes.data || [];
      const cfgMap: Record<string, any> = {};
      for (const row of metaRes.data || []) cfgMap[row.config_key] = row.config_value;
      const legacyCopyMeta =
        cfgMap.book_copy_metadata && typeof cfgMap.book_copy_metadata === 'object' ? cfgMap.book_copy_metadata : {};
      const primaryCopyMeta =
        cfgMap.copy_metadata && typeof cfgMap.copy_metadata === 'object' ? cfgMap.copy_metadata : {};
      const copyMeta: Record<string, any> = { ...legacyCopyMeta, ...primaryCopyMeta };

      const rawAcc = String(matchedBook.accession_no || matchedBook.barcode || '').trim();
      const accFmt = formatAcc(rawAcc);
      const meta =
        copyMeta[matchedBook.id] ||
        (accFmt ? copyMeta[`acc_${accFmt}`] : undefined) ||
        (rawAcc ? copyMeta[`acc_${rawAcc}`] : undefined) ||
        {};

      const prevStatus = String(customRes?.data?.status || matchedBook.status || '').trim();
      const lowerStatus = prevStatus.toLowerCase();
      const isOut =
        lowerStatus === 'out' ||
        lowerStatus === 'checked_out' ||
        lowerStatus === 'borrowed' ||
        lowerStatus.includes('ยืมออก') ||
        lowerStatus.includes('ถูกยืม') ||
        statuses.some(
          (st: any) =>
            String(st.code || '').trim().toLowerCase() === 'out' &&
            String(st.description || '').trim().toLowerCase() === lowerStatus
        );

      if (!isOut) {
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
      const todayParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const todayYmd = `${todayParts.find((p) => p.type === 'year')?.value}-${todayParts.find((p) => p.type === 'month')?.value}-${todayParts.find((p) => p.type === 'day')?.value}`;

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
        supabase
          .from('book_customizations')
          .upsert({ id: matchedBook.id, status: returnStatus, updated_at: nowIso }, { onConflict: 'id' }),
        supabase
          .from('system_admin_configs')
          .upsert(
            [
              { config_key: 'copy_metadata', config_value: copyMeta, updated_at: nowIso },
              { config_key: 'return_cart_logs', config_value: nextLogs, updated_at: nowIso },
            ],
            { onConflict: 'config_key' }
          ),
      ]);

      const hashPosInt = (str: string) => {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
          h ^= str.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return (h >>> 0) % 2147483000 || 1;
      };
      const regMatch = String(matchedBook.id || '').match(/^book_reg_(\d+)$/);
      const copyid = regMatch ? Number(regMatch[1]) : hashPosInt(String(matchedBook.id || rawCode));
      const bibKey = String(matchedBook.isbn || matchedBook.title || matchedBook.id).trim().toLowerCase();
      const bibid = hashPosInt(bibKey);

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

      const updatedBook = {
        ...matchedBook,
        status: returnStatus,
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        due_date: '',
        checkout_date: '',
        renewal_count: 0,
        updated_at: nowIso,
      };

      return res.status(200).json({
        success: true,
        book: updatedBook,
        overdueDays,
        dailyRate,
        fineAmount,
        returnLog: newLog,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถรับคืนหนังสือได้' });
    }
  }

  if (req.method === 'GET') {
    try {
      // 1. Try fetching from Supabase first
      const { data: supaBook, error: supaErr } = await supabase
        .from('books')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!supaErr && supaBook) {
        return res.status(200).json({ success: true, book: supaBook });
      }

      // 2. Fallback to reading from local JSON cache
      const cachePath = path.join(process.cwd(), 'books_cache_v2.json');
      if (fs.existsSync(cachePath)) {
        const raw = fs.readFileSync(cachePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.books)) {
          const matched = parsed.books.find((b: any) => b.id === id);
          if (matched) {
            return res.status(200).json({ success: true, book: matched });
          }
        }
      }

      return res.status(404).json({ success: false, error: 'Book not found' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'PUT') {
    try {
      const bookData = req.body;
      const updated_at = new Date().toISOString();

      const supaUpdatePayload: any = {
        updated_at,
        ...bookData
      };

      // Perform update in Supabase 'books'
      const { error: bErr } = await supabase
        .from('books')
        .update(supaUpdatePayload)
        .eq('id', id);

      if (bErr) {
        throw new Error(bErr.message);
      }

      // Also persist to book_customizations table to ensure it survives any sheet syncs
      await supabase.from('book_customizations').upsert({
        id,
        cover_image: bookData.cover_image,
        illustration: bookData.illustration || bookData.cover_image,
        cover_source: bookData.cover_source || 'manual',
        status: bookData.status,
        title: bookData.title,
        author: bookData.author,
        publisher: bookData.publisher,
        category: bookData.category,
        call_number: bookData.call_number,
        updated_at
      }, { onConflict: 'id' });

      return res.status(200).json({ success: true, id, book: { id, ...bookData, updated_at } });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  if (req.method === 'DELETE') {
    try {
      // Delete from Supabase 'books' & 'book_customizations'
      await supabase.from('books').delete().eq('id', id);
      await supabase.from('book_customizations').delete().eq('id', id);

      return res.status(200).json({ success: true, id, message: 'Book deleted successfully' });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  return res.status(405).json({ success: false, error: 'Method Not Allowed' });
}

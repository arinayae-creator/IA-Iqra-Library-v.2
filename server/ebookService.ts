import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID =
  process.env.GOOGLE_DRIVE_EBOOK_FOLDER_ID || '13v6q4MVwQrV9httopfmQkIBDxWA9bBan';

const EBOOK_REGISTRY_CONFIG_KEY = 'book_ebooks_registry';
const EBOOK_LOANS_CONFIG_KEY = 'ebook_loans_registry';
const PUBLIC_INDEX_TTL_MS = 120_000; // 2 minutes to conserve Supabase Egress
const MAX_STREAM_BYTES = 45 * 1024 * 1024; // 45 MB cap
export const MAX_CONCURRENT_EBOOK_BORROWERS = 10; // 1 E-book file = max 10 active borrowers simultaneously

export interface StoredEbookRecord {
  id: string;
  book_id: string;
  tag_538: string;
  tag_856_url: string;
  tag_856_label: string;
  source_type: 'drive_file' | 'external_url' | 'both';
  file_name: string;
  drive_file_id: string;
  drive_folder_id: string;
  mime_type: string;
  file_size: number;
  loan_days: number;
  is_active: boolean;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

export interface PublicEbookSummary {
  book_id: string;
  has_ebook: boolean;
  tag_538: string;
  tag_856_label: string;
  source_type: 'drive_file' | 'external_url' | 'both';
  file_name: string;
  mime_type: string;
  file_size: number;
  loan_days: number;
  active_borrowers_count?: number;
  max_concurrent_borrowers?: number;
  updated_at: string;
}

export interface StoredEbookLoan {
  id: string;
  book_id: string;
  ebook_id: string;
  mbrid: number;
  member_barcode: string;
  member_name: string;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  status: 'active' | 'returned' | 'expired';
  read_count: number;
  last_read_at: string | null;
  operator_name?: string;
  renewal_count?: number;
  created_at: string;
  updated_at: string;
}

export interface EbookActionContext {
  supabase: SupabaseClient;
  verifyAdmin: (req: any) => Promise<boolean> | boolean;
  verifyMember: (req: any) => { mbrid: number; barcode: string; fullName: string } | null;
}

let cachedAllEbooks: { ts: number; map: Map<string, StoredEbookRecord> } | null = null;
let cachedAllEbooksInFlight: Promise<Map<string, StoredEbookRecord>> | null = null;
let cachedServiceAccountToken: { token: string; exp: number } | null = null;
let legacyMigrationAttemptedTs = 0;

export function invalidateEbookCache(): void {
  cachedAllEbooks = null;
}

async function syncEbookIndicatorsToCatalogTables(
  supabase: SupabaseClient,
  bookId: string,
  payload: { tag_538: string; file_name: string; has_ebook: boolean }
): Promise<void> {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) return;
  const nowIso = new Date().toISOString();

  // 1. Update `books` table
  let accessionNo = '';
  try {
    const { data: updatedBook } = await supabase
      .from('books')
      .update({
        system_details_538: payload.tag_538,
        ebook_file_name: payload.file_name,
        has_ebook: payload.has_ebook,
        updated_at: nowIso,
      })
      .eq('id', cleanId)
      .select('accession_no')
      .maybeSingle();
    if (updatedBook?.accession_no) {
      accessionNo = String(updatedBook.accession_no).trim();
    }
  } catch {}

  // 2. Update `marc21_records` table (match by `id`, fallback by `accession_no`)
  try {
    const marcPayload: Record<string, any> = {
      system_details_538: payload.tag_538,
      ebook_file_name: payload.file_name,
      updated_at: nowIso,
    };
    const { data: updatedMarc, error: marcErr } = await supabase
      .from('marc21_records')
      .update({ ...marcPayload, has_ebook: payload.has_ebook })
      .eq('id', cleanId)
      .select('id');

    let matchedMarc = !marcErr && Array.isArray(updatedMarc) && updatedMarc.length > 0;
    if (marcErr && String(marcErr.code || '') === '42703') {
      const retry = await supabase
        .from('marc21_records')
        .update(marcPayload)
        .eq('id', cleanId)
        .select('id');
      matchedMarc = !retry.error && Array.isArray(retry.data) && retry.data.length > 0;
    }

    if (!matchedMarc && accessionNo) {
      const retryByAcc = await supabase
        .from('marc21_records')
        .update(marcPayload)
        .eq('accession_no', accessionNo);
      if (retryByAcc.error && String(retryByAcc.error.code || '') === '42703') {
        await supabase
          .from('marc21_records')
          .update({ ebook_file_name: payload.file_name })
          .eq('accession_no', accessionNo);
      }
    }
  } catch {}
}

async function migrateLegacyEbookRegistriesIfWritable(supabase: SupabaseClient): Promise<void> {
  const now = Date.now();
  if (now - legacyMigrationAttemptedTs < 5 * 60_000) return;
  legacyMigrationAttemptedTs = now;

  try {
    // 1. Migrate book_ebooks_registry -> book_ebooks + books + marc21_records
    const ebookReg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    const ebookEntries = Object.values(ebookReg).filter((v) => v && v.book_id);
    const syncedBookEbookIds = new Map<string, string>();

    for (const rec of ebookEntries) {
      const hasContent = Boolean(
        rec.is_active !== false &&
          ((rec.drive_file_id && rec.drive_file_id.trim()) ||
            (rec.tag_856_url && rec.tag_856_url.trim()))
      );
      if (!hasContent) continue;

      // Always keep books & marc21_records columns in sync
      await syncEbookIndicatorsToCatalogTables(supabase, rec.book_id, {
        tag_538: rec.tag_538 || '',
        file_name: rec.file_name || '',
        has_ebook: true,
      });

      // Attempt upsert into public.book_ebooks
      try {
        const { data, error } = await supabase
          .from('book_ebooks')
          .upsert(
            {
              book_id: rec.book_id,
              tag_538: rec.tag_538 || '',
              tag_856_url: rec.tag_856_url || '',
              tag_856_label: rec.tag_856_label || '',
              source_type: rec.source_type || 'drive_file',
              file_name: rec.file_name || '',
              drive_file_id: rec.drive_file_id || '',
              drive_folder_id: rec.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID,
              mime_type: rec.mime_type || 'application/pdf',
              file_size: Number(rec.file_size || 0),
              loan_days: Math.max(1, Math.min(90, Number(rec.loan_days || 7))),
              is_active: true,
              uploaded_by: rec.uploaded_by || '',
              updated_at: rec.updated_at || new Date().toISOString(),
            },
            { onConflict: 'book_id' }
          )
          .select('id,book_id')
          .maybeSingle();
        if (!error && data?.id) {
          syncedBookEbookIds.set(String(rec.book_id), String(data.id));
        }
      } catch {}
    }

    // 2. Migrate ebook_loans_registry -> ebook_loans (only if book_ebooks / ebook_loans are writable)
    if (syncedBookEbookIds.size > 0) {
      const loanReg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
      const { data: existingLoans, error: existingErr } = await supabase
        .from('ebook_loans')
        .select('id,book_id,mbrid,borrowed_at')
        .limit(1000);
      if (!existingErr && Array.isArray(existingLoans)) {
        const existingKeys = new Set(
          existingLoans.map((x: any) => `${x.book_id}__${x.mbrid}__${String(x.borrowed_at || '').slice(0, 19)}`)
        );
        for (const list of Object.values(loanReg)) {
          if (!Array.isArray(list)) continue;
          for (const loan of list) {
            if (!loan?.book_id || !loan?.mbrid) continue;
            const key = `${loan.book_id}__${loan.mbrid}__${String(loan.borrowed_at || '').slice(0, 19)}`;
            if (existingKeys.has(key)) continue;
            const fkEbookId = syncedBookEbookIds.get(String(loan.book_id)) || null;
            const baseRow: Record<string, any> = {
              book_id: loan.book_id,
              ebook_id: fkEbookId,
              mbrid: Number(loan.mbrid),
              member_barcode: loan.member_barcode || '',
              member_name: loan.member_name || '',
              borrowed_at: loan.borrowed_at || new Date().toISOString(),
              due_date: loan.due_date || new Date().toISOString(),
              returned_at: loan.returned_at || null,
              status: loan.status || 'active',
              read_count: Number(loan.read_count || 0),
              last_read_at: loan.last_read_at || null,
            };
            const { error: insErr } = await supabase.from('ebook_loans').insert({
              ...baseRow,
              operator_name: loan.operator_name || 'ยืมผ่าน OPAC (ตนเอง)',
              renewal_count: Number(loan.renewal_count || 0),
            });
            if (insErr && String(insErr.code || '') === '42703') {
              await supabase.from('ebook_loans').insert(baseRow);
            }
          }
        }
      }
    }
  } catch {}
}

function isMissingTableError(err: any): boolean {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('relation')
  );
}

function isPrivateOrForbiddenHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export function validateSafeExternalUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isPrivateOrForbiddenHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractGoogleDriveFileIdFromUrl(rawUrl: string): string | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase();
    if (!host.endsWith('google.com') && !host.endsWith('googleusercontent.com')) return null;
    const m1 = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
    if (m1) return m1[1];
    const m2 = u.searchParams.get('id');
    if (m2 && /^[a-zA-Z0-9_-]{10,120}$/.test(m2)) return m2;
    return null;
  } catch {
    return null;
  }
}

export function toPublicEbookSummary(
  rec: StoredEbookRecord,
  activeBorrowersCount?: number
): PublicEbookSummary {
  const hasContent = Boolean(
    rec.is_active &&
      ((rec.drive_file_id && rec.drive_file_id.trim()) ||
        (rec.tag_856_url && rec.tag_856_url.trim()))
  );
  return {
    book_id: rec.book_id,
    has_ebook: hasContent,
    tag_538: rec.tag_538 || '',
    tag_856_label: rec.tag_856_label || '',
    source_type: rec.source_type,
    file_name: rec.file_name || '',
    mime_type: rec.mime_type || 'application/pdf',
    file_size: Number(rec.file_size || 0),
    loan_days: Math.max(1, Math.min(90, Number(rec.loan_days || 7))),
    active_borrowers_count:
      typeof activeBorrowersCount === 'number' ? activeBorrowersCount : undefined,
    max_concurrent_borrowers: MAX_CONCURRENT_EBOOK_BORROWERS,
    updated_at: rec.updated_at || '',
  };
}

async function readConfigRegistry<T>(supabase: SupabaseClient, key: string): Promise<Record<string, T>> {
  const { data } = await supabase
    .from('system_admin_configs')
    .select('config_value')
    .eq('config_key', key)
    .maybeSingle();
  const val = data?.config_value;
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, T>;
  }
  return {};
}

async function writeConfigRegistry<T>(
  supabase: SupabaseClient,
  key: string,
  value: Record<string, T>
): Promise<void> {
  await supabase.from('system_admin_configs').upsert(
    {
      config_key: key,
      config_value: value,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'config_key' }
  );
}

export async function loadAllEbookRecords(
  supabase: SupabaseClient,
  forceRefresh = false
): Promise<Map<string, StoredEbookRecord>> {
  const now = Date.now();
  if (!forceRefresh && cachedAllEbooks && now - cachedAllEbooks.ts < PUBLIC_INDEX_TTL_MS) {
    return cachedAllEbooks.map;
  }
  if (!forceRefresh && cachedAllEbooksInFlight) {
    return cachedAllEbooksInFlight;
  }

  const loader = (async () => {
    const map = new Map<string, StoredEbookRecord>();
    // 1. Always merge fallback config registry first so items saved before SQL migration remain available
    try {
      const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
      for (const [k, v] of Object.entries(reg)) {
        if (v && v.book_id) {
          map.set(String(v.book_id || k), v);
        }
      }
    } catch {}

    // 2. Overlay authoritative Supabase `book_ebooks` table when present
    try {
      const { data, error } = await supabase
        .from('book_ebooks')
        .select('*')
        .eq('is_active', true);
      if (!error && Array.isArray(data)) {
        for (const row of data as any[]) {
          if (!row?.book_id) continue;
          map.set(String(row.book_id), {
            id: String(row.id),
            book_id: String(row.book_id),
            tag_538: String(row.tag_538 || ''),
            tag_856_url: String(row.tag_856_url || ''),
            tag_856_label: String(row.tag_856_label || ''),
            source_type:
              row.source_type === 'external_url' || row.source_type === 'both'
                ? row.source_type
                : 'drive_file',
            file_name: String(row.file_name || ''),
            drive_file_id: String(row.drive_file_id || ''),
            drive_folder_id: String(row.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID),
            mime_type: String(row.mime_type || 'application/pdf'),
            file_size: Number(row.file_size || 0),
            loan_days: Math.max(1, Math.min(90, Number(row.loan_days || 7))),
            is_active: row.is_active !== false,
            uploaded_by: String(row.uploaded_by || ''),
            created_at: String(row.created_at || ''),
            updated_at: String(row.updated_at || ''),
          });
        }
      }
    } catch {}

    // Trigger best-effort one-time sync of any legacy registry items into Supabase tables
    void migrateLegacyEbookRegistriesIfWritable(supabase);

    cachedAllEbooks = { ts: Date.now(), map };
    return map;
  })().finally(() => {
    cachedAllEbooksInFlight = null;
  });

  cachedAllEbooksInFlight = loader;
  return loader;
}

export async function getEbookRecordByBookId(
  supabase: SupabaseClient,
  bookId: string
): Promise<StoredEbookRecord | null> {
  const cleanBookId = String(bookId || '').trim();
  if (!cleanBookId) return null;
  const map = await loadAllEbookRecords(supabase);
  return map.get(cleanBookId) || null;
}

async function saveEbookRecord(
  supabase: SupabaseClient,
  input: {
    book_id: string;
    tag_538?: string;
    tag_856_url?: string;
    tag_856_label?: string;
    file_name?: string;
    drive_file_id?: string;
    drive_folder_id?: string;
    mime_type?: string;
    file_size?: number;
    loan_days?: number;
    uploaded_by?: string;
  }
): Promise<StoredEbookRecord> {
  const bookId = String(input.book_id || '').trim();
  if (!bookId) throw new Error('กรุณาระบุรหัสหนังสือ (book_id)');

  const rawUrl = String(input.tag_856_url || '').trim();
  const safeUrl = rawUrl ? validateSafeExternalUrl(rawUrl) : '';
  if (rawUrl && safeUrl === null) {
    throw new Error('ลิงก์ URL แท็ก 856 ไม่ถูกต้องหรือไม่ปลอดภัย (รองรับเฉพาะ https:// หรือ http:// สาธารณะ)');
  }

  let driveFileId = String(input.drive_file_id || '').trim();
  if (driveFileId && !/^[a-zA-Z0-9_-]{10,120}$/.test(driveFileId)) {
    throw new Error('รหัสไฟล์ Google Drive ไม่ถูกต้อง');
  }
  if (!driveFileId && safeUrl) {
    const extracted = extractGoogleDriveFileIdFromUrl(safeUrl);
    if (extracted) driveFileId = extracted;
  }

  const hasDrive = Boolean(driveFileId);
  const hasUrl = Boolean(safeUrl);
  if (!hasDrive && !hasUrl) {
    throw new Error('กรุณาแนบไฟล์ E-book หรือระบุลิงก์ URL ในแท็ก 856 อย่างน้อย 1 รายการ');
  }

  const sourceType: 'drive_file' | 'external_url' | 'both' =
    hasDrive && hasUrl ? 'both' : hasDrive ? 'drive_file' : 'external_url';

  const nowIso = new Date().toISOString();
  const loanDays = Math.max(1, Math.min(90, Math.round(Number(input.loan_days || 7) || 7)));

  const record: StoredEbookRecord = {
    id: crypto.randomUUID(),
    book_id: bookId,
    tag_538: String(input.tag_538 || '').trim(),
    tag_856_url: safeUrl || '',
    tag_856_label: String(input.tag_856_label || '').trim(),
    source_type: sourceType,
    file_name: String(input.file_name || '').trim(),
    drive_file_id: driveFileId,
    drive_folder_id: String(input.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID).trim(),
    mime_type: String(input.mime_type || 'application/pdf').trim(),
    file_size: Math.max(0, Number(input.file_size || 0) || 0),
    loan_days: loanDays,
    is_active: true,
    uploaded_by: String(input.uploaded_by || '').trim(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Try dedicated Supabase table `book_ebooks` first
  let savedToTable = false;
  try {
    const { data, error } = await supabase
      .from('book_ebooks')
      .upsert(
        {
          book_id: record.book_id,
          tag_538: record.tag_538,
          tag_856_url: record.tag_856_url,
          tag_856_label: record.tag_856_label,
          source_type: record.source_type,
          file_name: record.file_name,
          drive_file_id: record.drive_file_id,
          drive_folder_id: record.drive_folder_id,
          mime_type: record.mime_type,
          file_size: record.file_size,
          loan_days: record.loan_days,
          is_active: true,
          uploaded_by: record.uploaded_by,
          updated_at: nowIso,
        },
        { onConflict: 'book_id' }
      )
      .select()
      .maybeSingle();

    if (!error && data) {
      record.id = String(data.id || record.id);
      record.created_at = String(data.created_at || record.created_at);
      savedToTable = true;
    } else if (error && !isMissingTableError(error)) {
      console.warn('[E-book] book_ebooks upsert warning:', error.message);
    }
  } catch {}

  // Always mirror into fallback config registry if table isn't created yet (and keep synced)
  if (!savedToTable) {
    const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    if (reg[bookId]?.id) {
      record.id = reg[bookId].id;
      record.created_at = reg[bookId].created_at || record.created_at;
    }
    reg[bookId] = record;
    await writeConfigRegistry(supabase, EBOOK_REGISTRY_CONFIG_KEY, reg);
  }

  // Sync safe indicator columns on both `books` and `marc21_records`
  await syncEbookIndicatorsToCatalogTables(supabase, bookId, {
    tag_538: record.tag_538,
    file_name: record.file_name,
    has_ebook: true,
  });

  invalidateEbookCache();
  return record;
}

async function deleteEbookRecord(supabase: SupabaseClient, bookId: string): Promise<void> {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) return;

  try {
    await supabase.from('book_ebooks').delete().eq('book_id', cleanId);
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    if (reg[cleanId]) {
      delete reg[cleanId];
      await writeConfigRegistry(supabase, EBOOK_REGISTRY_CONFIG_KEY, reg);
    }
  } catch {}

  await syncEbookIndicatorsToCatalogTables(supabase, cleanId, {
    tag_538: '',
    file_name: '',
    has_ebook: false,
  });

  invalidateEbookCache();
}

function normalizeStoredLoanRow(row: any, nowMs: number): { loan: StoredEbookLoan; expiredNow: boolean } {
  const dueMs = row.due_date ? new Date(row.due_date).getTime() : 0;
  let status: 'active' | 'returned' | 'expired' =
    row.status === 'returned' || row.status === 'expired' ? row.status : 'active';
  let returnedAt: string | null = row.returned_at ? String(row.returned_at) : null;
  let expiredNow = false;

  if (status === 'active' && dueMs > 0 && dueMs < nowMs) {
    status = 'expired';
    returnedAt = returnedAt || String(row.due_date);
    expiredNow = true;
  }

  return {
    expiredNow,
    loan: {
      id: String(row.id),
      book_id: String(row.book_id),
      ebook_id: String(row.ebook_id || ''),
      mbrid: Number(row.mbrid),
      member_barcode: String(row.member_barcode || ''),
      member_name: String(row.member_name || ''),
      borrowed_at: String(row.borrowed_at || ''),
      due_date: String(row.due_date || ''),
      returned_at: returnedAt,
      status,
      read_count: Number(row.read_count || 0),
      last_read_at: row.last_read_at ? String(row.last_read_at) : null,
      operator_name: String(row.operator_name || 'ยืมผ่าน OPAC (ตนเอง)'),
      renewal_count: Number(row.renewal_count || 0),
      created_at: String(row.created_at || ''),
      updated_at: String(row.updated_at || ''),
    },
  };
}

async function loadAllEbookLoans(
  supabase: SupabaseClient,
  filter?: { mbrid?: number; bookId?: string; status?: 'active' | 'returned' | 'expired' | 'all' }
): Promise<StoredEbookLoan[]> {
  const nowMs = Date.now();
  const byId = new Map<string, StoredEbookLoan>();
  let loadedFromTable = false;

  try {
    let q = supabase
      .from('ebook_loans')
      .select('*')
      .order('borrowed_at', { ascending: false })
      .limit(1000);
    if (filter?.mbrid && filter.mbrid > 0) {
      q = q.eq('mbrid', filter.mbrid);
    }
    if (filter?.bookId) {
      q = q.eq('book_id', filter.bookId);
    }
    const { data, error } = await q;
    if (!error && Array.isArray(data)) {
      loadedFromTable = true;
      for (const row of data as any[]) {
        const { loan, expiredNow } = normalizeStoredLoanRow(row, nowMs);
        if (expiredNow) {
          supabase
            .from('ebook_loans')
            .update({
              status: 'expired',
              returned_at: loan.returned_at,
              updated_at: new Date().toISOString(),
            })
            .eq('id', loan.id)
            .then(() => {}, () => {});
        }
        byId.set(loan.id, loan);
      }
    }
  } catch {}

  // Also merge fallback config registry (or use exclusively when ebook_loans table isn't created yet)
  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    let dirty = false;
    const keys = filter?.mbrid && filter.mbrid > 0 ? [String(filter.mbrid)] : Object.keys(reg);
    for (const k of keys) {
      const list = Array.isArray(reg[k]) ? reg[k] : [];
      const updatedList: StoredEbookLoan[] = [];
      for (const item of list) {
        const { loan, expiredNow } = normalizeStoredLoanRow(item, nowMs);
        if (expiredNow) dirty = true;
        updatedList.push(loan);
        if (!loadedFromTable || !byId.has(loan.id)) {
          if (filter?.bookId && loan.book_id !== filter.bookId) continue;
          byId.set(loan.id, loan);
        }
      }
      if (dirty) {
        reg[k] = updatedList;
      }
    }
    if (dirty) {
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg).catch(() => {});
    }
  } catch {}

  let loans = Array.from(byId.values());
  if (filter?.mbrid && filter.mbrid > 0) {
    loans = loans.filter((l) => l.mbrid === filter.mbrid);
  }
  if (filter?.bookId) {
    loans = loans.filter((l) => l.book_id === filter.bookId);
  }
  if (filter?.status && filter.status !== 'all') {
    loans = loans.filter((l) => l.status === filter.status);
  }
  loans.sort((a, b) => {
    const ta = new Date(a.borrowed_at || a.created_at || 0).getTime();
    const tb = new Date(b.borrowed_at || b.created_at || 0).getTime();
    return tb - ta;
  });
  return loans;
}

async function getActiveBorrowerCountsByBook(supabase: SupabaseClient): Promise<Map<string, number>> {
  const activeLoans = await loadAllEbookLoans(supabase, { status: 'active' });
  const counts = new Map<string, number>();
  for (const loan of activeLoans) {
    counts.set(loan.book_id, (counts.get(loan.book_id) || 0) + 1);
  }
  return counts;
}

async function loadMemberEbookLoans(
  supabase: SupabaseClient,
  mbrid: number
): Promise<StoredEbookLoan[]> {
  return loadAllEbookLoans(supabase, { mbrid });
}

class EbookConcurrentLimitError extends Error {
  activeCount: number;
  maxCount: number;
  constructor(activeCount: number, maxCount: number) {
    super(
      `E-book เล่มนี้มีผู้ยืมอ่านครบจำนวนสูงสุด ${maxCount} คนแล้ว (${activeCount}/${maxCount}) กรุณารอให้ผู้ยืมก่อนหน้าคืนอย่างน้อย 1 คน หรือรอระบบคืนอัตโนมัติเมื่อครบกำหนด`
    );
    this.name = 'EbookConcurrentLimitError';
    this.activeCount = activeCount;
    this.maxCount = maxCount;
  }
}

async function createMemberEbookLoan(
  supabase: SupabaseClient,
  member: { mbrid: number; barcode: string; fullName: string },
  ebook: StoredEbookRecord,
  operatorName = 'ยืมผ่าน OPAC (ตนเอง)'
): Promise<StoredEbookLoan> {
  // Check ALL active non-expired loans for this E-book file across all members
  const bookActiveLoans = await loadAllEbookLoans(supabase, {
    bookId: ebook.book_id,
    status: 'active',
  });

  const alreadyActive = bookActiveLoans.find((l) => l.mbrid === member.mbrid);
  if (alreadyActive) {
    return alreadyActive;
  }

  // Enforce 1 E-book file = max 10 concurrent borrowers simultaneously
  if (bookActiveLoans.length >= MAX_CONCURRENT_EBOOK_BORROWERS) {
    throw new EbookConcurrentLimitError(bookActiveLoans.length, MAX_CONCURRENT_EBOOK_BORROWERS);
  }

  const now = new Date();
  const due = new Date(now.getTime() + Math.max(1, ebook.loan_days || 7) * 86_400_000);
  const nowIso = now.toISOString();
  const dueIso = due.toISOString();

  const newLoan: StoredEbookLoan = {
    id: crypto.randomUUID(),
    book_id: ebook.book_id,
    ebook_id: ebook.id,
    mbrid: member.mbrid,
    member_barcode: member.barcode,
    member_name: member.fullName,
    borrowed_at: nowIso,
    due_date: dueIso,
    returned_at: null,
    status: 'active',
    read_count: 0,
    last_read_at: null,
    operator_name: operatorName,
    renewal_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let savedToTable = false;
  try {
    const baseInsert = {
      book_id: newLoan.book_id,
      ebook_id: /^[0-9a-f-]{36}$/i.test(ebook.id) ? ebook.id : null,
      mbrid: newLoan.mbrid,
      member_barcode: newLoan.member_barcode,
      member_name: newLoan.member_name,
      borrowed_at: nowIso,
      due_date: dueIso,
      status: 'active',
      read_count: 0,
    };
    let { data, error } = await supabase
      .from('ebook_loans')
      .insert({
        ...baseInsert,
        operator_name: newLoan.operator_name,
        renewal_count: 0,
      })
      .select()
      .maybeSingle();

    if (error && String(error.code || '') === '42703') {
      const retry = await supabase
        .from('ebook_loans')
        .insert(baseInsert)
        .select()
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (!error && data) {
      newLoan.id = String(data.id);
      savedToTable = true;
    } else if (error && !isMissingTableError(error)) {
      console.warn('[E-book] ebook_loans insert warning:', error.message);
    }
  } catch {}

  // Always keep config fallback in sync for operator_name / renewal_count & pre-migration environments
  if (!savedToTable) {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(member.mbrid)]) ? reg[String(member.mbrid)] : [];
    reg[String(member.mbrid)] = [newLoan, ...list].slice(0, 150);
    await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
  }

  return newLoan;
}

async function renewMemberEbookLoan(
  supabase: SupabaseClient,
  mbrid: number,
  bookId?: string,
  loanId?: string,
  extraDays = 7
): Promise<StoredEbookLoan | null> {
  const loans = await loadMemberEbookLoans(supabase, mbrid);
  const target = loans.find(
    (l) =>
      l.status === 'active' &&
      ((loanId && l.id === loanId) || (bookId && l.book_id === bookId))
  );
  if (!target) return null;

  const currentRenewals = Number(target.renewal_count || 0);
  if (currentRenewals >= 3) {
    throw new Error('รายการนี้ยืมต่อครบจำนวนสูงสุด 3 ครั้งแล้ว');
  }

  const baseMs = Math.max(Date.now(), new Date(target.due_date || Date.now()).getTime());
  const nextDueIso = new Date(baseMs + Math.max(1, extraDays) * 86_400_000).toISOString();
  const nowIso = new Date().toISOString();
  const updated: StoredEbookLoan = {
    ...target,
    due_date: nextDueIso,
    renewal_count: currentRenewals + 1,
    updated_at: nowIso,
  };

  try {
    const { error } = await supabase
      .from('ebook_loans')
      .update({ due_date: nextDueIso, renewal_count: currentRenewals + 1, updated_at: nowIso })
      .eq('id', target.id);
    if (error && String(error.code || '') === '42703') {
      await supabase
        .from('ebook_loans')
        .update({ due_date: nextDueIso, updated_at: nowIso })
        .eq('id', target.id);
    }
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    const idx = list.findIndex((item) => item.id === target.id);
    if (idx >= 0) {
      list[idx] = updated;
      reg[String(mbrid)] = list;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
    }
  } catch {}

  return updated;
}

async function returnMemberEbookLoan(
  supabase: SupabaseClient,
  mbrid: number,
  bookId?: string,
  loanId?: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let updatedTable = false;

  try {
    let q = supabase
      .from('ebook_loans')
      .update({ status: 'returned', returned_at: nowIso, updated_at: nowIso })
      .eq('mbrid', mbrid)
      .eq('status', 'active');
    if (loanId) q = q.eq('id', loanId);
    else if (bookId) q = q.eq('book_id', bookId);
    const { data, error } = await q.select('id');
    if (!error && Array.isArray(data) && data.length > 0) {
      updatedTable = true;
    }
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    let changed = false;
    for (const item of list) {
      const match =
        item.status === 'active' &&
        ((loanId && item.id === loanId) || (bookId && item.book_id === bookId));
      if (match) {
        item.status = 'returned';
        item.returned_at = nowIso;
        item.updated_at = nowIso;
        changed = true;
      }
    }
    if (changed) {
      reg[String(mbrid)] = list;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
      return true;
    }
  } catch {}

  return updatedTable;
}

async function recordEbookReadHit(
  supabase: SupabaseClient,
  mbrid: number,
  loan: StoredEbookLoan
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const { error } = await supabase
      .from('ebook_loans')
      .update({
        read_count: (loan.read_count || 0) + 1,
        last_read_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', loan.id)
      .eq('mbrid', mbrid);
    if (!error) return;
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    const target = list.find((l) => l.id === loan.id);
    if (target) {
      target.read_count = (target.read_count || 0) + 1;
      target.last_read_at = nowIso;
      target.updated_at = nowIso;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
    }
  } catch {}
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function getGoogleServiceAccountAccessToken(): Promise<string | null> {
  const raw = String(process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceAccountToken && cachedServiceAccountToken.exp > nowSec + 60) {
    return cachedServiceAccountToken.token;
  }
  try {
    const sa = JSON.parse(raw);
    if (!sa?.client_email || !sa?.private_key) return null;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    const sig = base64UrlEncode(signer.sign(sa.private_key));
    const jwt = `${header}.${payload}.${sig}`;
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(jwt)}`,
    });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    if (!data?.access_token) return null;
    cachedServiceAccountToken = {
      token: String(data.access_token),
      exp: nowSec + Number(data.expires_in || 3500),
    };
    return cachedServiceAccountToken.token;
  } catch {
    return null;
  }
}

async function fetchGoogleDriveFileBytes(
  driveFileId: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const cleanId = String(driveFileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanId)) {
    throw new Error('รหัสไฟล์ไม่ถูกต้อง');
  }

  // Strategy 1: Server-side Google Service Account (works even for private Drive folders)
  const saToken = await getGoogleServiceAccountAccessToken();
  if (saToken) {
    const apiRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${saToken}` },
      }
    );
    if (apiRes.ok) {
      const ab = await apiRes.arrayBuffer();
      if (ab.byteLength > MAX_STREAM_BYTES) {
        throw new Error('ไฟล์ E-book มีขนาดใหญ่เกินขีดจำกัดการสตรีม');
      }
      return {
        buffer: Buffer.from(ab),
        contentType: apiRes.headers.get('content-type') || 'application/pdf',
      };
    }
  }

  // Strategy 2: Direct Google Drive download endpoint (works when folder has "Anyone with the link" sharing)
  const directCandidates = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(cleanId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(cleanId)}&confirm=t`,
  ];

  for (const url of directCandidates) {
    const resp = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'IAB-Library-Ebook-Reader/1.0',
      },
    });
    if (!resp.ok) continue;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const ab = await resp.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_STREAM_BYTES) continue;
    // Detect Google Sign-in HTML interstitial (means folder/file is private and needs Service Account or link sharing)
    if (ct.includes('text/html')) {
      const headText = Buffer.from(ab.slice(0, 1024)).toString('utf8').toLowerCase();
      if (headText.includes('accounts.google.com') || headText.includes('servicelogin')) {
        continue;
      }
    }
    return {
      buffer: Buffer.from(ab),
      contentType: ct || 'application/pdf',
    };
  }

  throw new Error(
    'ไม่สามารถดึงไฟล์ E-book จาก Google Drive ได้ กรุณาตรวจสอบสิทธิ์โฟลเดอร์ Google Drive (แชร์แบบ "ทุกคนที่มีลิงก์สามารถดูได้") หรือตั้งค่า GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON'
  );
}

async function fetchExternalEbookBytes(
  rawUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const safeUrl = validateSafeExternalUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('ลิงก์ปลายทาง E-book ไม่ผ่านเกณฑ์ความปลอดภัย');
  }

  // If external URL is itself a Google Drive link, fetch via Drive downloader so PDFs render cleanly
  const driveId = extractGoogleDriveFileIdFromUrl(safeUrl);
  if (driveId) {
    return fetchGoogleDriveFileBytes(driveId);
  }

  let currentUrl = safeUrl;
  for (let hops = 0; hops < 4; hops++) {
    const resp = await fetch(currentUrl, {
      redirect: 'manual',
      headers: {
        'User-Agent': 'IAB-Library-Ebook-Reader/1.0',
        Accept: 'application/pdf,image/*,text/plain,text/html;q=0.9,*/*;q=0.8',
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) break;
      const nextResolved = new URL(loc, currentUrl).toString();
      const validatedNext = validateSafeExternalUrl(nextResolved);
      if (!validatedNext) {
        throw new Error('ปลายทาง Redirect ไม่ผ่านเกณฑ์ความปลอดภัย');
      }
      currentUrl = validatedNext;
      continue;
    }

    if (!resp.ok) {
      throw new Error(`ไม่สามารถดึงเนื้อหา E-book จากแหล่งข้อมูลได้ (HTTP ${resp.status})`);
    }

    const ab = await resp.arrayBuffer();
    if (ab.byteLength > MAX_STREAM_BYTES) {
      throw new Error('ไฟล์ E-book มีขนาดใหญ่เกินกว่าที่ระบบรองรับ');
    }
    return {
      buffer: Buffer.from(ab),
      contentType: resp.headers.get('content-type') || 'application/octet-stream',
    };
  }

  throw new Error('ไม่สามารถเข้าถึงปลายทาง E-book ได้');
}

function detectContentKind(contentType: string, fileName: string, buf: Buffer): string {
  const ct = contentType.toLowerCase();
  const fn = fileName.toLowerCase();
  if (
    ct.includes('application/pdf') ||
    fn.endsWith('.pdf') ||
    (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF')
  ) {
    return 'pdf';
  }
  if (ct.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(fn)) {
    return 'image';
  }
  if (ct.includes('text/plain') || fn.endsWith('.txt')) {
    return 'text';
  }
  if (ct.includes('text/html')) {
    return 'html';
  }
  if (ct.includes('epub') || fn.endsWith('.epub')) {
    return 'epub';
  }
  return 'binary';
}

/**
 * Unified handler for all E-book API actions under `/api/auth/admin/ebook-*`.
 * Returns `true` if handled, `false` otherwise.
 */
export async function handleEbookAction(
  action: string,
  req: any,
  res: any,
  ctx: EbookActionContext
): Promise<boolean> {
  const method = String(req?.method || 'GET').toUpperCase();
  const cleanAction = String(action || '').trim().toLowerCase();

  // 1. GET /api/auth/admin/ebook-public-index — Public safe metadata map (NO URLs or Drive IDs!)
  if (cleanAction === 'ebook-public-index' && method === 'GET') {
    try {
      const [map, activeCounts] = await Promise.all([
        loadAllEbookRecords(ctx.supabase),
        getActiveBorrowerCountsByBook(ctx.supabase),
      ]);
      const ebooks: Record<string, PublicEbookSummary> = {};
      for (const [bookId, rec] of map.entries()) {
        const pub = toPublicEbookSummary(rec, activeCounts.get(bookId) || 0);
        if (pub.has_ebook) {
          ebooks[bookId] = pub;
        }
      }
      res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
      res.status(200).json({ success: true, ebooks });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 2. GET /api/auth/admin/ebook-admin-detail?bookId=... — Admin-only full metadata
  if (cleanAction === 'ebook-admin-detail' && method === 'GET') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดูรายละเอียด E-book' });
      return true;
    }
    const bookId = String(req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }
    try {
      const rec = await getEbookRecordByBookId(ctx.supabase, bookId);
      res.status(200).json({ success: true, ebook: rec });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดข้อมูลไม่สำเร็จ' });
      return true;
    }
  }

  // 3. POST /api/auth/admin/ebook-save — Admin-only save/update E-book (Tag 538 + Tag 856 / Drive file)
  if (cleanAction === 'ebook-save' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนบันทึกข้อมูล E-book' });
      return true;
    }
    try {
      const body = req?.body || {};
      const saved = await saveEbookRecord(ctx.supabase, {
        book_id: body.book_id || body.bookId,
        tag_538: body.tag_538,
        tag_856_url: body.tag_856_url,
        tag_856_label: body.tag_856_label,
        file_name: body.file_name,
        drive_file_id: body.drive_file_id,
        drive_folder_id: body.drive_folder_id,
        mime_type: body.mime_type,
        file_size: body.file_size,
        loan_days: body.loan_days,
        uploaded_by: body.uploaded_by,
      });
      res.status(200).json({
        success: true,
        ebook: saved,
        publicSummary: toPublicEbookSummary(saved),
      });
      return true;
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'บันทึกข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 4. POST or DELETE /api/auth/admin/ebook-delete — Admin-only remove E-book attachment
  if (cleanAction === 'ebook-delete' && (method === 'POST' || method === 'DELETE')) {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนลบข้อมูล E-book' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }
    try {
      await deleteEbookRecord(ctx.supabase, bookId);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ลบข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 5. GET /api/auth/admin/ebook-member-loans — Logged-in library member's E-book loans
  if (cleanAction === 'ebook-member-loans' && method === 'GET') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนใช้งาน' });
      return true;
    }
    try {
      const [loans, ebooksMap] = await Promise.all([
        loadMemberEbookLoans(ctx.supabase, member.mbrid),
        loadAllEbookRecords(ctx.supabase),
      ]);
      const enriched = loans.map((l) => {
        const eb = ebooksMap.get(l.book_id);
        return {
          ...l,
          ebook: eb ? toPublicEbookSummary(eb) : null,
        };
      });
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).json({ success: true, loans: enriched });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดรายการยืม E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 6. POST /api/auth/admin/ebook-borrow — Logged-in member borrows an E-book (ONLY for books with E-book!)
  if (cleanAction === 'ebook-borrow' && method === 'POST') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำรายการยืม E-book' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรหัสหนังสือ' });
      return true;
    }
    try {
      const ebook = await getEbookRecordByBookId(ctx.supabase, bookId);
      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(400).json({
          success: false,
          error: 'หนังสือเล่มนี้ไม่มีไฟล์หรือลิงก์ E-book สำหรับยืมอ่านด้วยตนเอง',
        });
        return true;
      }
      const loan = await createMemberEbookLoan(ctx.supabase, member, ebook, 'ยืมผ่าน OPAC (ตนเอง)');
      const counts = await getActiveBorrowerCountsByBook(ctx.supabase);
      res.status(200).json({
        success: true,
        loan: {
          ...loan,
          ebook: toPublicEbookSummary(ebook, counts.get(ebook.book_id) || 1),
        },
      });
      return true;
    } catch (err: any) {
      if (err instanceof EbookConcurrentLimitError) {
        res.status(409).json({
          success: false,
          code: 'EBOOK_CONCURRENT_LIMIT_REACHED',
          activeCount: err.activeCount,
          maxCount: err.maxCount,
          error: err.message,
        });
        return true;
      }
      res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถทำรายการยืม E-book ได้' });
      return true;
    }
  }

  // 7. POST /api/auth/admin/ebook-return — Logged-in member returns an active E-book loan
  if (cleanAction === 'ebook-return' && method === 'POST') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำรายการ' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!bookId && !loanId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืมที่ต้องการคืน' });
      return true;
    }
    try {
      await returnMemberEbookLoan(ctx.supabase, member.mbrid, bookId || undefined, loanId || undefined);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7b. GET /api/auth/admin/ebook-admin-loans — Admin list all E-book loans (for Circulation History, Member Detail & Cataloging History)
  if (cleanAction === 'ebook-admin-loans' && method === 'GET') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดูประวัติการยืม-คืน E-book' });
      return true;
    }
    try {
      const mbridParam = Number(req?.query?.mbrid || 0);
      const statusParam = String(req?.query?.status || 'all').trim().toLowerCase();
      const validStatus =
        statusParam === 'active' || statusParam === 'returned' || statusParam === 'expired'
          ? statusParam
          : 'all';

      const [loans, ebooksMap, activeCounts] = await Promise.all([
        loadAllEbookLoans(ctx.supabase, {
          mbrid: mbridParam > 0 ? mbridParam : undefined,
          status: validStatus,
        }),
        loadAllEbookRecords(ctx.supabase),
        getActiveBorrowerCountsByBook(ctx.supabase),
      ]);

      const enrichedLoans = loans.map((l) => {
        const eb = ebooksMap.get(l.book_id);
        return {
          ...l,
          fine_amount: 0,
          auto_return_note: 'คืนอัตโนมัติเมื่อครบกำหนด (ไม่มีค่าปรับ)',
          ebook: eb ? toPublicEbookSummary(eb, activeCounts.get(l.book_id) || 0) : null,
        };
      });

      const availableEbooks: PublicEbookSummary[] = [];
      for (const [bId, rec] of ebooksMap.entries()) {
        const pub = toPublicEbookSummary(rec, activeCounts.get(bId) || 0);
        if (pub.has_ebook) {
          availableEbooks.push(pub);
        }
      }

      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).json({
        success: true,
        loans: enrichedLoans,
        availableEbooks,
        maxConcurrentBorrowers: MAX_CONCURRENT_EBOOK_BORROWERS,
      });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดประวัติการยืม-คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7c. POST /api/auth/admin/ebook-admin-borrow — Staff checks out an E-book for a member (10 concurrent limit enforced)
  if (cleanAction === 'ebook-admin-borrow' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการยืม E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const memberBarcode = String(req?.body?.memberBarcode || req?.body?.member_barcode || '').trim();
    const memberName = String(req?.body?.memberName || req?.body?.member_name || '').trim();
    const operatorName = String(req?.body?.operatorName || req?.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด').trim();

    if (!mbrid || mbrid <= 0 || !bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุข้อมูลสมาชิกและ E-book ที่ต้องการยืม' });
      return true;
    }
    try {
      const ebook = await getEbookRecordByBookId(ctx.supabase, bookId);
      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(400).json({ success: false, error: 'หนังสือเล่มนี้ยังไม่ได้แนบไฟล์หรือลิงก์ E-book' });
        return true;
      }
      const loan = await createMemberEbookLoan(
        ctx.supabase,
        { mbrid, barcode: memberBarcode, fullName: memberName || `สมาชิก #${mbrid}` },
        ebook,
        operatorName
      );
      const counts = await getActiveBorrowerCountsByBook(ctx.supabase);
      res.status(200).json({
        success: true,
        loan: {
          ...loan,
          fine_amount: 0,
          ebook: toPublicEbookSummary(ebook, counts.get(ebook.book_id) || 1),
        },
      });
      return true;
    } catch (err: any) {
      if (err instanceof EbookConcurrentLimitError) {
        res.status(409).json({
          success: false,
          code: 'EBOOK_CONCURRENT_LIMIT_REACHED',
          activeCount: err.activeCount,
          maxCount: err.maxCount,
          error: err.message,
        });
        return true;
      }
      res.status(500).json({ success: false, error: err?.message || 'ทำรายการยืม E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7d. POST /api/auth/admin/ebook-admin-return — Staff returns a member's active E-book loan
  if (cleanAction === 'ebook-admin-return' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการคืน E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!mbrid || (!bookId && !loanId)) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืม E-book ที่ต้องการคืน' });
      return true;
    }
    try {
      await returnMemberEbookLoan(ctx.supabase, mbrid, bookId || undefined, loanId || undefined);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7e. POST /api/auth/admin/ebook-admin-renew — Staff renews an active E-book loan (no fines)
  if (cleanAction === 'ebook-admin-renew' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการยืมต่อ E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!mbrid || (!bookId && !loanId)) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืม E-book ที่ต้องการยืมต่อ' });
      return true;
    }
    try {
      const ebook = bookId ? await getEbookRecordByBookId(ctx.supabase, bookId) : null;
      const renewed = await renewMemberEbookLoan(
        ctx.supabase,
        mbrid,
        bookId || undefined,
        loanId || undefined,
        ebook?.loan_days || 7
      );
      if (!renewed) {
        res.status(404).json({ success: false, error: 'ไม่พบรายการยืม E-book ที่กำลังยืมอยู่' });
        return true;
      }
      res.status(200).json({ success: true, loan: renewed });
      return true;
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'ยืมต่อ E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 8. GET /api/auth/admin/ebook-stream?bookId=... — Protected proxy stream (NEVER exposes raw URL or Drive link!)
  if (cleanAction === 'ebook-stream' && method === 'GET') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนเปิดอ่าน E-book' });
      return true;
    }
    const bookId = String(req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }

    try {
      const [ebook, loans] = await Promise.all([
        getEbookRecordByBookId(ctx.supabase, bookId),
        loadMemberEbookLoans(ctx.supabase, member.mbrid),
      ]);

      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(404).json({ success: false, error: 'ไม่พบไฟล์หรือข้อมูล E-book ของหนังสือเล่มนี้' });
        return true;
      }

      const activeLoan = loans.find((l) => l.book_id === bookId && l.status === 'active');
      if (!activeLoan) {
        res.status(403).json({
          success: false,
          error: 'ท่านยังไม่ได้ทำรายการยืม E-book เล่มนี้ หรือรายการยืมหมดอายุแล้ว',
        });
        return true;
      }

      // Fetch bytes server-side without ever exposing original Google Drive or external URL to client
      let fetched: { buffer: Buffer; contentType: string };
      if (ebook.drive_file_id) {
        fetched = await fetchGoogleDriveFileBytes(ebook.drive_file_id);
      } else if (ebook.tag_856_url) {
        fetched = await fetchExternalEbookBytes(ebook.tag_856_url);
      } else {
        res.status(404).json({ success: false, error: 'ไม่พบต้นทางไฟล์ E-book' });
        return true;
      }

      void recordEbookReadHit(ctx.supabase, member.mbrid, activeLoan);

      const kind = detectContentKind(fetched.contentType, ebook.file_name, fetched.buffer);
      let safeContentType = fetched.contentType || ebook.mime_type || 'application/octet-stream';
      if (kind === 'pdf') safeContentType = 'application/pdf';

      res.setHeader('Content-Type', safeContentType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Ebook-Content-Kind', kind);
      res.setHeader('X-Ebook-Loan-Due', activeLoan.due_date);
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.status(200).send(fetched.buffer);
      return true;
    } catch (err: any) {
      res.status(502).json({
        success: false,
        error: err?.message || 'ไม่สามารถโหลดเนื้อหา E-book จากระบบจัดเก็บได้',
      });
      return true;
    }
  }

  return false;
}

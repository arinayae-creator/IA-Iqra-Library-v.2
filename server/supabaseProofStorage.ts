import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabase as anonSupabase } from '../supabaseClient.js';

export const PROOFS_BUCKET =
  (process.env.SUPABASE_PROOFS_BUCKET || 'acquisition-proofs').trim() || 'acquisition-proofs';

export const VALID_PROOF_PATH_RE =
  /^(slips|receipts)\/\d{4}\/\d{2}\/[a-zA-Z0-9_-]{1,64}_[0-9]{10,16}\.(webp|pdf)$/;

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'application/pdf',
]);

const MAX_COMPRESSED_IMAGE_UPLOAD_BYTES = 150 * 1024; // 150 KB server safety ceiling (client targets <= 100 KB)
const MAX_PDF_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const VAULT_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.private_proofs_vault')
  : path.resolve(process.cwd(), '.private_proofs_vault');

// In-memory CSPRNG fallback when PROOF_SIGNING_SECRET env is not set
const IN_MEMORY_SIGNING_SECRET = crypto.randomBytes(32);

function getSigningSecret(): Buffer | string {
  const envSecret = process.env.PROOF_SIGNING_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  return IN_MEMORY_SIGNING_SECRET;
}

let cachedServiceClient: SupabaseClient | null | undefined;
let bucketEnsured = false;

function getStorageSupabaseClient(): { client: SupabaseClient | null; isServiceRole: boolean } {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://prfmtippvgarzelaiaol.supabase.co').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (serviceKey && url.startsWith('http')) {
    if (cachedServiceClient === undefined) {
      cachedServiceClient = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return { client: cachedServiceClient, isServiceRole: true };
  }
  return { client: anonSupabase, isServiceRole: false };
}

async function ensurePrivateBucketExists(client: SupabaseClient, isServiceRole: boolean): Promise<void> {
  if (bucketEnsured || !isServiceRole) return;
  try {
    const { data, error } = await client.storage.getBucket(PROOFS_BUCKET);
    if (!error && data) {
      bucketEnsured = true;
      return;
    }
    const { error: createErr } = await client.storage.createBucket(PROOFS_BUCKET, {
      public: false,
      fileSizeLimit: MAX_PDF_UPLOAD_BYTES,
      allowedMimeTypes: ['image/webp', 'image/jpeg', 'image/png', 'application/pdf'],
    });
    if (!createErr) {
      bucketEnsured = true;
    }
  } catch {
    // Non-fatal; upload call below will report actual error
  }
}

export function sanitizeUserSlug(operatorName: string): string {
  const cleaned = String(operatorName || 'staff')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || 'staff';
}

export function buildOrganizedProofPath(params: {
  kind: 'slip' | 'receipt';
  operatorName: string;
  ext: 'webp' | 'pdf';
  now?: Date;
}): string {
  const d = params.now || new Date();
  const bkkStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
  }).format(d);
  const [year, month] = bkkStr.split('-');
  const folder = params.kind === 'slip' ? 'slips' : 'receipts';
  const userSlug = sanitizeUserSlug(params.operatorName);
  const ts = d.getTime();
  const candidate = `${folder}/${year || '2026'}/${month || '12'}/${userSlug}_${ts}.${params.ext}`;
  if (!VALID_PROOF_PATH_RE.test(candidate)) {
    return `${folder}/${year || '2026'}/${month || '12'}/staff_${ts}.${params.ext}`;
  }
  return candidate;
}

export function isValidProofStoragePath(storagePath: unknown): storagePath is string {
  return typeof storagePath === 'string' && VALID_PROOF_PATH_RE.test(storagePath.trim());
}

function resolveVaultFilePath(storagePath: string): string | null {
  if (!isValidProofStoragePath(storagePath)) return null;
  const resolved = path.resolve(VAULT_DIR, storagePath);
  if (!resolved.startsWith(VAULT_DIR + path.sep)) return null;
  return resolved;
}

function proofBlobConfigKey(storagePath: string): string {
  const digest = crypto.createHash('sha256').update(storagePath).digest('hex').slice(0, 24);
  return `acq_proof_blob_${digest}`;
}

export interface UploadProofResult {
  ok: boolean;
  path: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  storageBackend: 'supabase-storage' | 'supabase-table' | 'supabase-config' | 'server-vault';
  error?: string;
}

export async function uploadProofObject(params: {
  kind: 'slip' | 'receipt';
  operatorName: string;
  fileName: string;
  mimeType: string;
  dataBase64: string;
}): Promise<UploadProofResult> {
  const mime = String(params.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
    return {
      ok: false,
      path: '',
      mimeType: mime,
      fileName: params.fileName,
      sizeBytes: 0,
      storageBackend: 'supabase-storage',
      error: 'Unsupported MIME type',
    };
  }

  const rawBase64 = String(params.dataBase64 || '')
    .replace(/^data:[^;]+;base64,/, '')
    .replace(/\s+/g, '');
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    return {
      ok: false,
      path: '',
      mimeType: mime,
      fileName: params.fileName,
      sizeBytes: 0,
      storageBackend: 'supabase-storage',
      error: 'Empty or invalid base64 file payload',
    };
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  const isPdf = mime === 'application/pdf';
  const maxBytes = isPdf ? MAX_PDF_UPLOAD_BYTES : MAX_COMPRESSED_IMAGE_UPLOAD_BYTES;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    return {
      ok: false,
      path: '',
      mimeType: mime,
      fileName: params.fileName,
      sizeBytes: buffer.length,
      storageBackend: 'supabase-storage',
      error: isPdf
        ? 'PDF size exceeds 10 MB limit'
        : 'Compressed image exceeds server ceiling (150 KB)',
    };
  }

  const ext: 'webp' | 'pdf' = isPdf ? 'pdf' : 'webp';
  const finalMime = isPdf ? 'application/pdf' : mime;
  const storagePath = buildOrganizedProofPath({
    kind: params.kind,
    operatorName: params.operatorName,
    ext,
  });
  const cleanFileName = String(params.fileName || path.basename(storagePath)).slice(0, 255);

  const { client, isServiceRole } = getStorageSupabaseClient();

  // 1. Primary: Supabase Storage Private Bucket
  if (client) {
    await ensurePrivateBucketExists(client, isServiceRole);
    try {
      const { error: uploadErr } = await client.storage
        .from(PROOFS_BUCKET)
        .upload(storagePath, buffer, {
          contentType: finalMime,
          upsert: true,
          cacheControl: '3600',
        });
      if (!uploadErr) {
        return {
          ok: true,
          path: storagePath,
          mimeType: finalMime,
          fileName: cleanFileName,
          sizeBytes: buffer.length,
          storageBackend: 'supabase-storage',
        };
      }
    } catch {
      // Fall through to secondary Supabase private table / local private vault
    }

    // 2. Secondary: Supabase private table acq_proof_files (keeps main tables storing path only)
    try {
      const { error: tableErr } = await client.from('acq_proof_files').upsert(
        [
          {
            storage_path: storagePath,
            mime_type: finalMime,
            file_name: cleanFileName,
            file_size_bytes: buffer.length,
            data_base64: rawBase64,
            uploaded_by: String(params.operatorName || 'staff').slice(0, 120),
            created_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'storage_path' }
      );
      if (!tableErr) {
        return {
          ok: true,
          path: storagePath,
          mimeType: finalMime,
          fileName: cleanFileName,
          sizeBytes: buffer.length,
          storageBackend: 'supabase-table',
        };
      }
    } catch {
      // Fall through to persistent Supabase per-file config blob
    }

    // 2b. Persistent per-file Supabase fallback (system_admin_configs row per proof file)
    // Prevents ephemeral /tmp loss on Vercel serverless when Storage bucket or acq_proof_files table isn't provisioned.
    try {
      const blobKey = proofBlobConfigKey(storagePath);
      const { error: cfgErr } = await client.from('system_admin_configs').upsert(
        {
          config_key: blobKey,
          config_value: {
            storagePath,
            mimeType: finalMime,
            fileName: cleanFileName,
            sizeBytes: buffer.length,
            dataBase64: rawBase64,
            uploadedBy: String(params.operatorName || 'staff').slice(0, 120),
            createdAt: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
      if (!cfgErr) {
        return {
          ok: true,
          path: storagePath,
          mimeType: finalMime,
          fileName: cleanFileName,
          sizeBytes: buffer.length,
          storageBackend: 'supabase-config',
        };
      }
    } catch {
      // Fall through to private server vault
    }
  }

  // 3. Tertiary: Server-side private vault directory (never publicly served)
  const resolvedVaultPath = resolveVaultFilePath(storagePath);
  if (!resolvedVaultPath) {
    return {
      ok: false,
      path: '',
      mimeType: finalMime,
      fileName: cleanFileName,
      sizeBytes: buffer.length,
      storageBackend: 'server-vault',
      error: 'Invalid storage path resolution',
    };
  }
  await fs.promises.mkdir(path.dirname(resolvedVaultPath), { recursive: true });
  await fs.promises.writeFile(resolvedVaultPath, buffer);
  await fs.promises.writeFile(
    `${resolvedVaultPath}.meta.json`,
    JSON.stringify({ mimeType: finalMime, fileName: cleanFileName, sizeBytes: buffer.length }),
    'utf8'
  );

  return {
    ok: true,
    path: storagePath,
    mimeType: finalMime,
    fileName: cleanFileName,
    sizeBytes: buffer.length,
    storageBackend: 'server-vault',
  };
}

function signProofTokenPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest('base64url');
}

export function mintHmacSignedProofToken(storagePath: string, expiresInSeconds: number): {
  token: string;
  expiresAt: number;
} {
  const exp = Date.now() + expiresInSeconds * 1000;
  const nonce = crypto.randomBytes(8).toString('hex');
  const payload = JSON.stringify({ p: storagePath, exp, n: nonce });
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = signProofTokenPayload(payloadB64);
  return { token: `${payloadB64}.${sig}`, expiresAt: exp };
}

export function verifyHmacSignedProofToken(token: string): { valid: boolean; path?: string; expired?: boolean } {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { valid: false };
  }
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return { valid: false };

  const expectedSig = signProofTokenPayload(payloadB64);
  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || !isValidProofStoragePath(parsed.p)) {
      return { valid: false };
    }
    if (Date.now() > parsed.exp) {
      return { valid: false, expired: true };
    }
    return { valid: true, path: parsed.p };
  } catch {
    return { valid: false };
  }
}

export interface SignedUrlResponse {
  ok: boolean;
  signedUrl?: string;
  expiresIn: number;
  expiresAt: string;
  source?: 'supabase-storage' | 'server-signed';
  error?: string;
}

export async function createSignedProofAccessUrl(
  storagePath: string,
  expiresInSeconds = 60
): Promise<SignedUrlResponse> {
  const cleanPath = String(storagePath || '').trim();
  if (!isValidProofStoragePath(cleanPath)) {
    return {
      ok: false,
      expiresIn: expiresInSeconds,
      expiresAt: new Date().toISOString(),
      error: 'Invalid proof storage path',
    };
  }

  const clampedTtl = Math.min(300, Math.max(15, Math.round(Number(expiresInSeconds) || 60)));
  const { client } = getStorageSupabaseClient();

  if (client) {
    try {
      const { data, error } = await client.storage
        .from(PROOFS_BUCKET)
        .createSignedUrl(cleanPath, clampedTtl);
      if (!error && data?.signedUrl) {
        return {
          ok: true,
          signedUrl: data.signedUrl,
          expiresIn: clampedTtl,
          expiresAt: new Date(Date.now() + clampedTtl * 1000).toISOString(),
          source: 'supabase-storage',
        };
      }
    } catch {
      // Fallback to HMAC signed token URL if stored in secondary table or vault
    }
  }

  const { token, expiresAt } = mintHmacSignedProofToken(cleanPath, clampedTtl);
  return {
    ok: true,
    signedUrl: `/api/acquisition/proofs/object?token=${encodeURIComponent(token)}`,
    expiresIn: clampedTtl,
    expiresAt: new Date(expiresAt).toISOString(),
    source: 'server-signed',
  };
}

export async function fetchProofObjectBytes(storagePath: string): Promise<{
  found: boolean;
  buffer?: Buffer;
  mimeType?: string;
  fileName?: string;
}> {
  if (!isValidProofStoragePath(storagePath)) return { found: false };
  const defaultMime = storagePath.endsWith('.pdf') ? 'application/pdf' : 'image/webp';
  const defaultName = path.basename(storagePath);

  const { client } = getStorageSupabaseClient();
  if (client) {
    // Try Supabase Storage download
    try {
      const { data, error } = await client.storage.from(PROOFS_BUCKET).download(storagePath);
      if (!error && data) {
        const arrBuf = await data.arrayBuffer();
        return {
          found: true,
          buffer: Buffer.from(arrBuf),
          mimeType: data.type || defaultMime,
          fileName: defaultName,
        };
      }
    } catch {}

    // Try Supabase acq_proof_files table
    try {
      const { data, error } = await client
        .from('acq_proof_files')
        .select('mime_type, file_name, data_base64')
        .eq('storage_path', storagePath)
        .maybeSingle();
      if (!error && data?.data_base64) {
        return {
          found: true,
          buffer: Buffer.from(String(data.data_base64), 'base64'),
          mimeType: String(data.mime_type || defaultMime),
          fileName: String(data.file_name || defaultName),
        };
      }
    } catch {}

    // Try persistent per-file Supabase config blob (acq_proof_blob_<hash>)
    try {
      const blobKey = proofBlobConfigKey(storagePath);
      const { data, error } = await client
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', blobKey)
        .maybeSingle();
      const val = data?.config_value as
        | { dataBase64?: string; mimeType?: string; fileName?: string }
        | undefined;
      if (!error && val?.dataBase64) {
        return {
          found: true,
          buffer: Buffer.from(String(val.dataBase64), 'base64'),
          mimeType: String(val.mimeType || defaultMime),
          fileName: String(val.fileName || defaultName),
        };
      }
    } catch {}
  }

  // Try private server vault
  const resolvedVaultPath = resolveVaultFilePath(storagePath);
  if (resolvedVaultPath && fs.existsSync(resolvedVaultPath)) {
    const buffer = await fs.promises.readFile(resolvedVaultPath);
    let mimeType = defaultMime;
    let fileName = defaultName;
    try {
      const metaRaw = await fs.promises.readFile(`${resolvedVaultPath}.meta.json`, 'utf8');
      const meta = JSON.parse(metaRaw);
      if (meta?.mimeType) mimeType = String(meta.mimeType);
      if (meta?.fileName) fileName = String(meta.fileName);
    } catch {}
    return { found: true, buffer, mimeType, fileName };
  }

  return { found: false };
}

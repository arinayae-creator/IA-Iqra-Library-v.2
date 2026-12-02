import imageCompression from 'browser-image-compression';
import { ALLOWED_PROOF_MIME_TYPES, MAX_PROOF_FILE_SIZE_BYTES } from '../types/acquisitionFinance';
import { resolveProofFileMimeType } from '../components/acquisition/ProofFilePreview';

export const MAX_COMPRESSED_PROOF_IMAGE_BYTES = 100 * 1024; // 100 KB target ceiling
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 60;

export interface PreparedProofFile {
  kind: 'slip' | 'receipt';
  fileName: string;
  mimeType: string;
  originalSizeBytes: number;
  compressedSizeBytes: number;
  blob: Blob;
  previewUrl: string;
  isPdf: boolean;
  existingStoragePath?: string;
}

export interface UploadedProofMeta {
  fileName: string;
  mimeType: string;
  /** Holds ONLY the Supabase Storage Path (e.g. slips/2026/12/user_12345.webp) for new uploads, or legacy dataUrl */
  dataUrl: string;
  storagePath?: string;
  sizeBytes?: number;
}

export function isProofStoragePath(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^(slips|receipts)\/\d{4}\/\d{2}\/[a-zA-Z0-9_-]+_[0-9]+\.(webp|pdf)$/.test(trimmed);
}

export function formatFileSizeKb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function replaceExtWithWebp(name: string): string {
  const clean = (name || 'proof').trim();
  const idx = clean.lastIndexOf('.');
  const base = idx > 0 ? clean.slice(0, idx) : clean;
  return `${base}.webp`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(blob);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageUnder100Kb(file: File): Promise<Blob> {
  const passes = [
    { maxSizeMB: 0.095, maxWidthOrHeight: 1600, initialQuality: 0.82 },
    { maxSizeMB: 0.085, maxWidthOrHeight: 1200, initialQuality: 0.65 },
    { maxSizeMB: 0.075, maxWidthOrHeight: 960, initialQuality: 0.5 },
    { maxSizeMB: 0.06, maxWidthOrHeight: 760, initialQuality: 0.38 },
  ];

  let current: File | Blob = file;
  for (const pass of passes) {
    const compressed = await imageCompression(current as File, {
      maxSizeMB: pass.maxSizeMB,
      maxWidthOrHeight: pass.maxWidthOrHeight,
      useWebWorker: true,
      fileType: 'image/webp',
      initialQuality: pass.initialQuality,
      alwaysKeepResolution: false,
    });
    current = compressed;
    if (compressed.size <= MAX_COMPRESSED_PROOF_IMAGE_BYTES) {
      return compressed;
    }
  }
  return current;
}

/**
 * Compresses image files client-side via browser-image-compression to <= 100 KB (WebP),
 * or validates PDF files up to 10 MB, ready for upload to organized private storage.
 */
export async function prepareAcquisitionProofFile(
  file: File,
  kind: 'slip' | 'receipt'
): Promise<PreparedProofFile> {
  const resolvedMime = resolveProofFileMimeType(file);
  if (!resolvedMime || !ALLOWED_PROOF_MIME_TYPES.includes(resolvedMime)) {
    throw new Error('รองรับเฉพาะไฟล์ภาพ (JPG, PNG, WEBP) หรือไฟล์เอกสาร PDF เท่านั้น');
  }
  if (file.size > MAX_PROOF_FILE_SIZE_BYTES) {
    throw new Error('ขนาดไฟล์ต้นฉบับต้องไม่เกิน 10 MB');
  }

  if (resolvedMime === 'application/pdf') {
    return {
      kind,
      fileName: file.name,
      mimeType: 'application/pdf',
      originalSizeBytes: file.size,
      compressedSizeBytes: file.size,
      blob: file,
      previewUrl: URL.createObjectURL(file),
      isPdf: true,
    };
  }

  const compressedBlob = await compressImageUnder100Kb(file);
  const webpName = replaceExtWithWebp(file.name);
  return {
    kind,
    fileName: webpName,
    mimeType: compressedBlob.type || 'image/webp',
    originalSizeBytes: file.size,
    compressedSizeBytes: compressedBlob.size,
    blob: compressedBlob,
    previewUrl: URL.createObjectURL(compressedBlob),
    isPdf: false,
  };
}

/**
 * Uploads a prepared compressed WebP/PDF to private storage at
 * slips/YYYY/MM/{user}_{timestamp}.webp (or receipts/YYYY/MM/...) and returns ONLY the Storage Path.
 */
export async function uploadPreparedAcquisitionProof(
  prepared: PreparedProofFile,
  operatorName: string
): Promise<UploadedProofMeta> {
  if (prepared.existingStoragePath) {
    return {
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      dataUrl: prepared.existingStoragePath,
      storagePath: prepared.existingStoragePath,
      sizeBytes: prepared.compressedSizeBytes,
    };
  }

  const dataBase64 = await blobToBase64(prepared.blob);
  const safeOp = (operatorName || 'staff').trim() || 'staff';
  const res = await fetch('/api/acquisition/proofs/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Acquisition-Operator': encodeURIComponent(safeOp),
    },
    body: JSON.stringify({
      kind: prepared.kind,
      operatorName: safeOp,
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      dataBase64,
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success || !json?.path) {
    throw new Error(json?.error || 'อัปโหลดไฟล์ไปยังพื้นที่จัดเก็บไม่สำเร็จ');
  }

  return {
    fileName: json.fileName || prepared.fileName,
    mimeType: json.mimeType || prepared.mimeType,
    dataUrl: json.path,
    storagePath: json.path,
    sizeBytes: Number(json.sizeBytes || prepared.compressedSizeBytes),
  };
}

export interface SignedProofAccess {
  url: string;
  isSigned: boolean;
  expiresIn: number;
  expiresAt: string;
  source?: string;
}

/**
 * Requests a short-lived Signed URL (default 60s) from the backend when given a storage path.
 * Legacy data: URLs pass through unchanged.
 */
export async function fetchSignedProofUrl(
  pathOrUrl: string,
  operatorName = 'staff',
  expiresIn = DEFAULT_SIGNED_URL_TTL_SECONDS
): Promise<SignedProofAccess> {
  const clean = String(pathOrUrl || '').trim();
  if (!clean) {
    throw new Error('ไม่พบที่อยู่ไฟล์แนบ');
  }
  if (!isProofStoragePath(clean)) {
    return {
      url: clean,
      isSigned: false,
      expiresIn: 0,
      expiresAt: '',
      source: 'legacy',
    };
  }

  const safeOp = (operatorName || 'staff').trim() || 'staff';
  const res = await fetch('/api/acquisition/proofs/signed-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Acquisition-Operator': encodeURIComponent(safeOp),
    },
    body: JSON.stringify({ path: clean, expiresIn }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success || !json?.signedUrl) {
    throw new Error(json?.error || 'ไม่สามารถสร้าง Signed URL ชั่วคราวได้');
  }

  return {
    url: String(json.signedUrl),
    isSigned: true,
    expiresIn: Number(json.expiresIn || expiresIn),
    expiresAt: String(json.expiresAt || ''),
    source: json.source,
  };
}

/**
 * Resolves a storage path via a 60s Signed URL and preloads it as an in-memory data URL
 * so A4 iframe srcDoc print views render immediately without timing/expiry issues.
 */
export async function resolveProofForPrint(
  pathOrUrl: string,
  operatorName = 'staff'
): Promise<string> {
  const clean = String(pathOrUrl || '').trim();
  if (!clean) return '';
  if (!isProofStoragePath(clean)) return clean;

  const access = await fetchSignedProofUrl(clean, operatorName, DEFAULT_SIGNED_URL_TTL_SECONDS);
  const res = await fetch(access.url);
  if (!res.ok) return access.url;
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

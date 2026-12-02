import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, FileText, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { ALLOWED_PROOF_MIME_TYPES } from '../../types/acquisitionFinance';
import {
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  fetchSignedProofUrl,
  isProofStoragePath,
} from '../../utils/acquisitionProofStorage';

export const PROOF_FILE_INPUT_ACCEPT =
  'application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

export function resolveProofFileMimeType(file: File): string | null {
  const rawType = (file.type || '').trim().toLowerCase();
  const lowerName = (file.name || '').trim().toLowerCase();

  if (
    rawType === 'application/pdf' ||
    rawType === 'application/x-pdf' ||
    lowerName.endsWith('.pdf')
  ) {
    return 'application/pdf';
  }
  if (rawType === 'image/jpeg' || rawType === 'image/jpg' || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (rawType === 'image/png' || lowerName.endsWith('.png')) {
    return 'image/png';
  }
  if (rawType === 'image/webp' || lowerName.endsWith('.webp')) {
    return 'image/webp';
  }
  if (ALLOWED_PROOF_MIME_TYPES.includes(rawType)) {
    return rawType;
  }
  return null;
}

export function normalizeDataUrlForMime(dataUrl: string, mimeType: string): string {
  if (!dataUrl || !mimeType) return dataUrl;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1 || !dataUrl.startsWith('data:')) return dataUrl;
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (header.toLowerCase().includes(mimeType.toLowerCase())) {
    return dataUrl;
  }
  const isBase64 = header.toLowerCase().includes(';base64');
  return `data:${mimeType}${isBase64 ? ';base64' : ''},${payload}`;
}

export function isPdfProofFile(file?: {
  fileName?: string;
  mimeType?: string;
  dataUrl?: string;
  storagePath?: string;
} | null): boolean {
  if (!file) return false;
  const mime = (file.mimeType || '').toLowerCase();
  const name = (file.fileName || '').toLowerCase();
  const url = (file.dataUrl || '').toLowerCase();
  const path = (file.storagePath || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime === 'application/x-pdf' ||
    url.startsWith('data:application/pdf') ||
    url.endsWith('.pdf') ||
    path.endsWith('.pdf') ||
    name.endsWith('.pdf')
  );
}

export function dataUrlToBlobUrl(dataUrl: string, fallbackMime = 'application/pdf'): string | null {
  try {
    if (!dataUrl) return null;
    if (!dataUrl.startsWith('data:')) return dataUrl;
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const meta = dataUrl.slice(5, commaIdx);
    const dataPart = dataUrl.slice(commaIdx + 1);
    const mime = meta.split(';')[0]?.trim() || fallbackMime;
    const isBase64 = meta.toLowerCase().includes('base64');

    let bytes: Uint8Array;
    if (isBase64) {
      const binary = atob(dataPart);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
    } else {
      const decoded = decodeURIComponent(dataPart);
      bytes = new TextEncoder().encode(decoded);
    }

    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime || fallbackMime });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

let activePdfPrintBlobUrl: string | null = null;

export async function triggerPdfBlobPrint(
  dataUrlOrPath: string,
  frameId: string,
  operatorName = 'staff'
): Promise<boolean> {
  let targetUrl = dataUrlOrPath;
  if (isProofStoragePath(dataUrlOrPath)) {
    try {
      const access = await fetchSignedProofUrl(dataUrlOrPath, operatorName, DEFAULT_SIGNED_URL_TTL_SECONDS);
      const res = await fetch(access.url);
      if (!res.ok) return false;
      const blob = await res.blob();
      targetUrl = URL.createObjectURL(blob);
    } catch {
      return false;
    }
  } else if (dataUrlOrPath.startsWith('http') || dataUrlOrPath.startsWith('/api/')) {
    try {
      const res = await fetch(dataUrlOrPath);
      if (res.ok) {
        const blob = await res.blob();
        targetUrl = URL.createObjectURL(blob);
      }
    } catch {}
  }

  const blobUrl = dataUrlToBlobUrl(targetUrl, 'application/pdf');
  if (!blobUrl) return false;

  if (activePdfPrintBlobUrl && activePdfPrintBlobUrl.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(activePdfPrintBlobUrl);
    } catch {}
  }
  activePdfPrintBlobUrl = blobUrl;

  const existing = document.getElementById(frameId);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const iframe = document.createElement('iframe');
  iframe.id = frameId;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = blobUrl;

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {}
  };

  iframe.onload = () => {
    setTimeout(doPrint, 350);
  };
  document.body.appendChild(iframe);
  setTimeout(doPrint, 1200);
  return true;
}

interface PdfBlobFrameProps {
  dataUrl: string;
  fileName?: string;
  className?: string;
}

export const PdfBlobFrame: React.FC<PdfBlobFrameProps> = ({
  dataUrl,
  fileName,
  className = 'w-full h-[460px] rounded-lg bg-white dark:bg-slate-900',
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let revokedUrl: string | null = null;
    if (dataUrl.startsWith('data:')) {
      const nextUrl = dataUrlToBlobUrl(dataUrl, 'application/pdf');
      if (nextUrl && nextUrl.startsWith('blob:')) revokedUrl = nextUrl;
      setBlobUrl(nextUrl);
    } else {
      setBlobUrl(dataUrl);
    }
    return () => {
      if (revokedUrl) {
        try {
          URL.revokeObjectURL(revokedUrl);
        } catch {}
      }
    };
  }, [dataUrl]);

  if (!blobUrl) {
    return (
      <div className="w-full p-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col items-center justify-center gap-2 text-center text-xs text-slate-600 dark:text-slate-300">
        <FileText className="w-8 h-8 text-rose-500" />
        <div className="font-semibold">{fileName || 'เอกสาร PDF'}</div>
        <a
          href={dataUrl}
          download={fileName || 'receipt.pdf'}
          className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 text-white rounded-md font-semibold inline-flex items-center gap-1.5"
        >
          <FileDown className="w-3.5 h-3.5" /> ดาวน์โหลดไฟล์ PDF
        </a>
      </div>
    );
  }

  return (
    <iframe
      src={blobUrl}
      title={fileName || 'PDF Document'}
      className={className}
    />
  );
};

interface SignedProofViewerProps {
  pathOrUrl: string;
  fileName?: string;
  mimeType?: string;
  operatorName?: string;
  alt?: string;
  imageClassName?: string;
  pdfClassName?: string;
  ttlSeconds?: number;
  onResolvedUrl?: (resolvedUrl: string | null) => void;
}

export const SignedProofViewer: React.FC<SignedProofViewerProps> = ({
  pathOrUrl,
  fileName,
  mimeType,
  operatorName = 'staff',
  alt = 'Proof preview',
  imageClassName = 'max-h-[480px] w-auto object-contain rounded-lg',
  pdfClassName = 'w-full h-[460px] rounded-lg bg-white dark:bg-slate-900',
  ttlSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
  onResolvedUrl,
}) => {
  const isStoragePath = isProofStoragePath(pathOrUrl);
  const isPdf = isPdfProofFile({
    fileName,
    mimeType,
    dataUrl: pathOrUrl,
    storagePath: isStoragePath ? pathOrUrl : undefined,
  });

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(isStoragePath ? null : pathOrUrl);
  const [loading, setLoading] = useState<boolean>(isStoragePath);
  const [error, setError] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(isStoragePath ? ttlSeconds : 0);

  const loadUrl = useCallback(async () => {
    if (!isStoragePath) {
      setResolvedUrl(pathOrUrl);
      setLoading(false);
      setError(null);
      setRemainingSec(0);
      onResolvedUrl?.(pathOrUrl);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const access = await fetchSignedProofUrl(pathOrUrl, operatorName, ttlSeconds);
      setResolvedUrl(access.url);
      setRemainingSec(access.expiresIn || ttlSeconds);
      onResolvedUrl?.(access.url);
    } catch (err: any) {
      setResolvedUrl(null);
      setRemainingSec(0);
      setError(err?.message || 'ไม่สามารถสร้างลิงก์ชั่วคราวได้');
      onResolvedUrl?.(null);
    } finally {
      setLoading(false);
    }
  }, [isStoragePath, pathOrUrl, operatorName, ttlSeconds, onResolvedUrl]);

  useEffect(() => {
    loadUrl();
  }, [loadUrl]);

  useEffect(() => {
    if (!isStoragePath || remainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          onResolvedUrl?.(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isStoragePath, remainingSec, onResolvedUrl]);

  return (
    <div className="w-full flex flex-col items-center gap-2">
      {isStoragePath && (
        <div className="w-full flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-600 dark:text-slate-300 print:hidden">
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate font-mono text-[10px]" title={pathOrUrl}>
              {pathOrUrl}
            </span>
          </span>
          <div className="inline-flex items-center gap-2 shrink-0">
            {remainingSec > 0 ? (
              <span className="text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
                Signed URL · {remainingSec} วินาที
              </span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                ลิงก์หมดอายุแล้ว
              </span>
            )}
            <button
              type="button"
              onClick={loadUrl}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              {remainingSec > 0 ? 'รีเฟรช 60 วิ' : 'ขอ Signed URL ใหม่'}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex flex-col items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
          <span>กำลังสร้าง Signed URL ชั่วคราว (60 วินาที)...</span>
        </div>
      ) : error ? (
        <div className="py-10 flex flex-col items-center gap-2 text-center text-xs text-rose-600 dark:text-rose-400">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadUrl}
            className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 font-semibold cursor-pointer"
          >
            ลองสร้างลิงก์อีกครั้ง
          </button>
        </div>
      ) : isStoragePath && remainingSec <= 0 ? (
        <div className="py-10 flex flex-col items-center gap-2 text-center text-xs text-slate-500 dark:text-slate-400">
          <span>ลิงก์ชั่วคราว (60 วินาที) หมดอายุแล้วเพื่อความปลอดภัยของข้อมูลการเงิน</span>
          <button
            type="button"
            onClick={loadUrl}
            className="px-3.5 py-1.5 bg-slate-900 dark:bg-slate-700 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> สร้าง Signed URL ใหม่ (60 วินาที)
          </button>
        </div>
      ) : resolvedUrl ? (
        isPdf ? (
          <PdfBlobFrame dataUrl={resolvedUrl} fileName={fileName} className={pdfClassName} />
        ) : (
          <img src={resolvedUrl} alt={alt} className={imageClassName} />
        )
      ) : null}
    </div>
  );
};

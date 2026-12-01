import React, { useEffect, useState } from 'react';
import { FileDown, FileText } from 'lucide-react';
import { ALLOWED_PROOF_MIME_TYPES } from '../../types/acquisitionFinance';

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
} | null): boolean {
  if (!file) return false;
  const mime = (file.mimeType || '').toLowerCase();
  const name = (file.fileName || '').toLowerCase();
  const url = (file.dataUrl || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    mime === 'application/x-pdf' ||
    url.startsWith('data:application/pdf') ||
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

export function triggerPdfBlobPrint(dataUrl: string, frameId: string): boolean {
  const blobUrl = dataUrlToBlobUrl(dataUrl, 'application/pdf');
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
  className = 'w-full h-[460px] rounded-lg bg-white dark:bg-slate-900'
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const nextUrl = dataUrlToBlobUrl(dataUrl, 'application/pdf');
    setBlobUrl(nextUrl);
    return () => {
      if (nextUrl && nextUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(nextUrl);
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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';

// Resolve bundled self-hosted PDF.js v6 assets (worker, WASM decoders for JPX/JBIG2/ICC, CMaps, Standard Fonts)
function getPdfjsAssetBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/pdfjs/`;
  }
  return '/pdfjs/';
}

pdfjsLib.GlobalWorkerOptions.workerSrc = `${getPdfjsAssetBaseUrl()}pdf.worker.min.mjs`;

function buildPdfDocumentParams(data: Uint8Array) {
  const base = getPdfjsAssetBaseUrl();
  return {
    data,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    useSystemFonts: true,
    isEvalSupported: false,
  };
}

export interface OpacEbookReaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookId: string;
  bookTitle: string;
  bookAuthor?: string;
  memberToken: string;
  memberName: string;
  memberBarcode: string;
  dueDate?: string;
  onReturnEbook?: (bookId: string) => Promise<void>;
}

type ReaderContentState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'pdf'; numPages: number }
  | { kind: 'image'; width: number; height: number }
  | { kind: 'text'; text: string }
  | { kind: 'html'; html: string };

function formatThaiDueDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function stripDangerousHtml(rawHtml: string): string {
  // Defense-in-depth before passing into <iframe sandbox="" srcDoc={...}>
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, 'blocked:');
}

export const OpacEbookReaderModal: React.FC<OpacEbookReaderModalProps> = ({
  isOpen,
  onClose,
  bookId,
  bookTitle,
  bookAuthor,
  memberToken,
  memberName,
  memberBarcode,
  dueDate,
  onReturnEbook,
}) => {
  const [contentState, setContentState] = useState<ReaderContentState>({ kind: 'idle' });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1.15);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [pageRenderError, setPageRenderError] = useState<string | null>(null);
  const [renderRetryNonce, setRenderRetryNonce] = useState(0);
  const [resolvedDueDate, setResolvedDueDate] = useState<string>(dueDate || '');
  const [isReturning, setIsReturning] = useState(false);

  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<any>(null);
  const renderTaskRef = useRef<any>(null);
  const loadedImageBitmapRef = useRef<HTMLImageElement | null>(null);

  // Clean up pdf.js document on unmount or book change
  const destroyPdfDoc = useCallback(() => {
    try {
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    } catch {
      // ignore
    }
    try {
      if (pdfDocRef.current) {
        pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    } catch {
      // ignore
    }
    loadedImageBitmapRef.current = null;
  }, []);

  // Block Save/Print/View-Source shortcuts while reader is open
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 's' || key === 'p' || key === 'u')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (contentState.kind === 'pdf') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          setCurrentPage((p) => Math.min(contentState.numPages, p + 1));
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          setCurrentPage((p) => Math.max(1, p - 1));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose, contentState]);

  // Fetch protected stream bytes via authenticated server proxy (original URL / Drive link is NEVER sent to browser)
  useEffect(() => {
    if (!isOpen || !bookId || !memberToken) return;
    let cancelled = false;
    const controller = new AbortController();

    destroyPdfDoc();
    setContentState({ kind: 'loading' });
    setCurrentPage(1);
    setPageInput('1');
    setResolvedDueDate(dueDate || '');

    (async () => {
      try {
        const res = await fetch(
          `/api/auth/admin/ebook-stream?bookId=${encodeURIComponent(bookId)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${memberToken}`,
            },
            signal: controller.signal,
          }
        );

        if (!res.ok) {
          let errMsg = `ไม่สามารถเปิดอ่าน E-book ได้ (HTTP ${res.status})`;
          try {
            const errJson = await res.json();
            if (errJson?.error) errMsg = String(errJson.error);
          } catch {
            // ignore non-json
          }
          if (!cancelled) {
            setContentState({ kind: 'error', message: errMsg });
          }
          return;
        }

        const kindHeader = (res.headers.get('X-Ebook-Content-Kind') || '').toLowerCase();
        const dueHeader = res.headers.get('X-Ebook-Loan-Due') || '';
        if (dueHeader && !cancelled) {
          setResolvedDueDate(dueHeader);
        }

        const buffer = await res.arrayBuffer();
        if (cancelled) return;

        if (kindHeader === 'pdf') {
          const loadingTask = pdfjsLib.getDocument(buildPdfDocumentParams(new Uint8Array(buffer)));
          const pdfDoc = await loadingTask.promise;
          if (cancelled) {
            void loadingTask.destroy();
            return;
          }
          pdfDocRef.current = pdfDoc;
          setContentState({ kind: 'pdf', numPages: pdfDoc.numPages });
          return;
        }

        if (kindHeader === 'image') {
          const blob = new Blob([buffer], {
            type: res.headers.get('Content-Type') || 'image/png',
          });
          const tempUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(tempUrl);
            if (cancelled) return;
            loadedImageBitmapRef.current = img;
            setContentState({
              kind: 'image',
              width: img.naturalWidth || 800,
              height: img.naturalHeight || 1100,
            });
          };
          img.onerror = () => {
            URL.revokeObjectURL(tempUrl);
            if (!cancelled) {
              setContentState({
                kind: 'error',
                message: 'ไม่สามารถแสดงผลรูปภาพ E-book ได้',
              });
            }
          };
          img.src = tempUrl;
          return;
        }

        if (kindHeader === 'text') {
          const decoded = new TextDecoder('utf-8').decode(buffer);
          setContentState({ kind: 'text', text: decoded });
          return;
        }

        if (kindHeader === 'html') {
          const decoded = new TextDecoder('utf-8').decode(buffer);
          setContentState({ kind: 'html', html: stripDangerousHtml(decoded) });
          return;
        }

        // Fallback: try pdfjs in case content-type was generic octet-stream for a PDF
        try {
          const loadingTask = pdfjsLib.getDocument(buildPdfDocumentParams(new Uint8Array(buffer)));
          const pdfDoc = await loadingTask.promise;
          if (cancelled) {
            void loadingTask.destroy();
            return;
          }
          pdfDocRef.current = pdfDoc;
          setContentState({ kind: 'pdf', numPages: pdfDoc.numPages });
        } catch {
          setContentState({
            kind: 'error',
            message:
              'รูปแบบไฟล์นี้ยังไม่รองรับการแสดงผลโดยตรงบนเบราว์เซอร์ (แนะนำให้อัปโหลดไฟล์ PDF เพื่อการอ่านที่สมบูรณ์ที่สุด)',
          });
        }
      } catch (err: any) {
        if (cancelled || err?.name === 'AbortError') return;
        setContentState({
          kind: 'error',
          message: err?.message || 'เกิดข้อผิดพลาดระหว่างโหลดเนื้อหา E-book',
        });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      destroyPdfDoc();
    };
  }, [isOpen, bookId, memberToken, dueDate, destroyPdfDoc]);

  // Render active PDF page onto protected <canvas>
  useEffect(() => {
    if (contentState.kind !== 'pdf' || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;
    setPageInput(String(currentPage));
    setIsRenderingPage(true);
    setPageRenderError(null);

    (async () => {
      try {
        // Safely cancel and await settlement of any prior renderTask to prevent
        // PDF.js "Cannot use the same canvas during multiple render() operations" blank canvas bugs
        const prevTask = renderTaskRef.current;
        if (prevTask) {
          renderTaskRef.current = null;
          try {
            prevTask.cancel();
            await prevTask.promise;
          } catch {
            // Expected RenderingCancelledException
          }
        }
        if (cancelled || !pdfDocRef.current || !canvasRef.current) return;

        const page = await pdfDocRef.current.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: zoom });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.max(1, Math.floor(viewport.width))}px`;
        canvas.style.height = `${Math.max(1, Math.floor(viewport.height))}px`;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        const renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform,
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (renderTaskRef.current === renderTask) {
          renderTaskRef.current = null;
        }
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          console.error('[OpacEbookReaderModal] PDF page render error:', err);
          setPageRenderError(
            err?.message
              ? `ไม่สามารถแสดงผลหน้า ${currentPage} ได้ (${err.message})`
              : `ไม่สามารถแสดงผลหน้า ${currentPage} ได้ กรุณาลองใหม่อีกครั้ง`
          );
        }
      } finally {
        if (!cancelled) setIsRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [contentState, currentPage, zoom, renderRetryNonce]);

  // Render loaded image onto protected <canvas>
  useEffect(() => {
    if (contentState.kind !== 'image' || !loadedImageBitmapRef.current || !canvasRef.current) return;
    const img = loadedImageBitmapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = Math.floor(img.naturalWidth * zoom);
    const h = Math.floor(img.naturalHeight * zoom);
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
  }, [contentState, zoom]);

  const toggleFullscreen = async () => {
    if (!modalRootRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await modalRootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen may be blocked inside iframe — fallback gracefully
      setIsFullscreen((prev) => !prev);
    }
  };

  const handleReturnClick = async () => {
    if (!onReturnEbook || isReturning) return;
    setIsReturning(true);
    try {
      await onReturnEbook(bookId);
      onClose();
    } finally {
      setIsReturning(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={modalRootRef}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-[130] bg-slate-950/92 backdrop-blur-sm flex flex-col select-none print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`ตัวอ่าน E-book: ${bookTitle}`}
    >
      {/* Top Reader Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-900 border-b border-slate-800 text-white shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate max-w-[240px] sm:max-w-[420px]">
              {bookTitle}
            </div>
            <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
              {bookAuthor && <span className="truncate max-w-[180px]">{bookAuthor}</span>}
              <span className="inline-flex items-center gap-1 text-teal-400 font-semibold">
                <Lock className="w-3 h-3" />
                โหมดอ่านปลอดภัย (สงวนสิทธิ์ดาวน์โหลด)
              </span>
              {resolvedDueDate && (
                <span className="text-amber-300">
                  กำหนดคืน: {formatThaiDueDate(resolvedDueDate)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center / Right Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {contentState.kind === 'pdf' && (
            <div className="inline-flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-xl px-2 py-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                title="หน้าก่อนหน้า"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const num = parseInt(pageInput, 10);
                  if (!Number.isNaN(num) && num >= 1 && num <= contentState.numPages) {
                    setCurrentPage(num);
                  } else {
                    setPageInput(String(currentPage));
                  }
                }}
                className="flex items-center gap-1 text-xs"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  className="w-10 text-center bg-slate-900 border border-slate-600 rounded px-1 py-0.5 text-xs font-mono text-white"
                />
                <span className="text-slate-400">/ {contentState.numPages}</span>
              </form>
              <button
                type="button"
                disabled={currentPage >= contentState.numPages}
                onClick={() => setCurrentPage((p) => Math.min(contentState.numPages, p + 1))}
                className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                title="หน้าถัดไป"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {(contentState.kind === 'pdf' || contentState.kind === 'image') && (
            <div className="inline-flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-xl px-2 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                className="p-1 rounded-lg hover:bg-slate-700 cursor-pointer"
                title="ย่อหน้ากระดาษ"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono w-11 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                className="p-1 rounded-lg hover:bg-slate-700 cursor-pointer"
                title="ขยายหน้ากระดาษ"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
            title={isFullscreen ? 'ย่อหน้าต่าง' : 'เต็มหน้าจอ'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {onReturnEbook && (
            <button
              type="button"
              disabled={isReturning}
              onClick={handleReturnClick}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition"
            >
              {isReturning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>คืน E-book</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer transition"
          >
            <X className="w-4 h-4" />
            <span>ปิดหน้าต่าง</span>
          </button>
        </div>
      </div>

      {/* Main Protected Reading Stage */}
      <div className="relative flex-1 overflow-auto flex items-start justify-center p-4 sm:p-6 bg-slate-950">
        {contentState.kind === 'loading' && (
          <div className="my-auto flex flex-col items-center gap-3 text-slate-300">
            <Loader2 className="w-9 h-9 animate-spin text-teal-400" />
            <div className="text-sm font-semibold">กำลังโหลดเนื้อหา E-book ผ่านระบบคุ้มครองสิทธิ์...</div>
            <div className="text-xs text-slate-500">โปรดรอสักครู่</div>
          </div>
        )}

        {contentState.kind === 'error' && (
          <div className="my-auto max-w-md w-full rounded-2xl bg-slate-900 border border-rose-800/70 p-6 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
            <div className="text-sm font-bold text-white">ไม่สามารถเปิดอ่าน E-book ได้</div>
            <p className="text-xs text-slate-300 leading-relaxed">{contentState.message}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
            >
              กลับหน้ารายละเอียดหนังสือ
            </button>
          </div>
        )}

        {(contentState.kind === 'pdf' || contentState.kind === 'image') && (
          <div className="relative inline-block shadow-2xl rounded-lg overflow-hidden bg-white">
            <canvas ref={canvasRef} className="block max-w-none pointer-events-none" />

            {/* Subtle Diagonal Patron Watermark */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around overflow-hidden opacity-[0.11] select-none"
            >
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="-rotate-24 whitespace-nowrap text-slate-900 font-black tracking-widest text-sm sm:text-base"
                >
                  {`${memberName || 'สมาชิกห้องสมุด'} • ${memberBarcode || ''} • E-BOOK LIBRARY`}
                </div>
              ))}
            </div>

            {isRenderingPage && (
              <div className="absolute inset-0 bg-slate-950/20 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
              </div>
            )}

            {pageRenderError && !isRenderingPage && (
              <div className="absolute inset-0 bg-slate-900/85 flex flex-col items-center justify-center p-6 text-center gap-3">
                <AlertTriangle className="w-8 h-8 text-amber-400" />
                <p className="text-xs sm:text-sm text-slate-200 max-w-sm leading-relaxed">
                  {pageRenderError}
                </p>
                <button
                  type="button"
                  onClick={() => setRenderRetryNonce((n) => n + 1)}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
                >
                  ลองโหลดหน้านี้อีกครั้ง
                </button>
              </div>
            )}
          </div>
        )}

        {contentState.kind === 'text' && (
          <div className="relative max-w-3xl w-full rounded-2xl bg-white text-slate-800 p-6 sm:p-10 shadow-2xl leading-relaxed text-sm sm:text-base whitespace-pre-wrap select-none">
            {contentState.text}
          </div>
        )}

        {contentState.kind === 'html' && (
          <div className="relative w-full max-w-4xl h-full min-h-[75vh] rounded-2xl overflow-hidden bg-white shadow-2xl">
            <iframe
              title={bookTitle}
              sandbox=""
              srcDoc={contentState.html}
              className="w-full h-full border-0"
            />
          </div>
        )}
      </div>

      {/* Bottom Status Strip */}
      <div className="px-4 py-2 bg-slate-900 border-t border-slate-800 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
          <span>
            ผู้ยืมอ่าน: <strong className="text-slate-200">{memberName}</strong> ({memberBarcode})
          </span>
        </div>
        <span>สงวนสิทธิ์การอ่านเฉพาะภายในระบบห้องสมุด ไม่สามารถดาวน์โหลดหรือเข้าถึงไฟล์ต้นฉบับได้</span>
      </div>
    </div>
  );
};

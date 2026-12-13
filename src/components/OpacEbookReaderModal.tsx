import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Eye,
  Hand,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

// Resolve bundled self-hosted PDF.js v6 legacy assets (iOS Safari compatible worker, WASM decoders, CMaps, Standard Fonts)
function getPdfjsAssetBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/pdfjs/`;
  }
  return '/pdfjs/';
}

pdfjsLib.GlobalWorkerOptions.workerSrc = `${getPdfjsAssetBaseUrl()}pdf.worker.legacy.min.mjs`;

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

type EyeCareThemeId = 'normal' | 'eye_care' | 'sepia' | 'night';
type PageTurnMode = 'flip' | 'swipe';

interface CachedPageRender {
  dataUrl: string;
  width: number;
  height: number;
  scaleKey: string;
}

interface PageTurnState {
  direction: 'next' | 'prev';
  fromPage: number;
  toPage: number;
  progress: number; // 0 -> 1
  isDragging: boolean;
  isAnimating: boolean;
}

const EYE_CARE_STORAGE_KEY = 'iab_ebook_eye_care_theme';
const TURN_MODE_STORAGE_KEY = 'iab_ebook_turn_mode';
const BRIGHTNESS_STORAGE_KEY = 'iab_ebook_brightness';
const SWIPE_HINT_SEEN_KEY = 'iab_ebook_swipe_hint_seen';

const EYE_CARE_THEMES: Record<
  EyeCareThemeId,
  {
    id: EyeCareThemeId;
    label: string;
    shortLabel: string;
    description: string;
    stageBgClass: string;
    chromeBgClass: string;
    pageFilter: string;
    warmOverlayColor: string | null;
    paperBg: string;
    textPanelClass: string;
    swatchBg: string;
    swatchRing: string;
  }
> = {
  normal: {
    id: 'normal',
    label: 'ปกติ (สีต้นฉบับ)',
    shortLabel: 'ปกติ',
    description: 'แสดงสีและแสงตามต้นฉบับหนังสือ',
    stageBgClass: 'bg-slate-950',
    chromeBgClass: 'bg-slate-900/95 border-slate-800 text-white',
    pageFilter: 'none',
    warmOverlayColor: null,
    paperBg: '#ffffff',
    textPanelClass: 'bg-white text-slate-800',
    swatchBg: '#ffffff',
    swatchRing: '#94a3b8',
  },
  eye_care: {
    id: 'eye_care',
    label: 'ถนอมสายตา (ลดแสงสีฟ้า)',
    shortLabel: 'ถนอมสายตา',
    description: 'กรองแสงสีฟ้าโทนอุ่นนวล อ่านได้นานไม่แสบตา',
    stageBgClass: 'bg-[#1c1914]',
    chromeBgClass: 'bg-[#252019]/95 border-[#3a3126] text-amber-50',
    pageFilter: 'sepia(24%) saturate(90%) brightness(96%) contrast(97%)',
    warmOverlayColor: 'rgba(255, 206, 134, 0.14)',
    paperBg: '#fbf4e4',
    textPanelClass: 'bg-[#fbf4e4] text-[#3a2f1d]',
    swatchBg: '#f6e3be',
    swatchRing: '#d97706',
  },
  sepia: {
    id: 'sepia',
    label: 'กระดาษซีเปีย (Sepia)',
    shortLabel: 'ซีเปีย',
    description: 'โทนกระดาษถนอมสายตาสีครีมอ่อนคล้ายหนังสือพิมพ์จริง',
    stageBgClass: 'bg-[#dfd4c1]',
    chromeBgClass: 'bg-[#33291f]/95 border-[#4a3c2d] text-amber-50',
    pageFilter: 'sepia(42%) saturate(85%) brightness(94%) contrast(95%)',
    warmOverlayColor: 'rgba(225, 188, 128, 0.18)',
    paperBg: '#f4e7cf',
    textPanelClass: 'bg-[#f4e7cf] text-[#3b2c1a]',
    swatchBg: '#e8d2a9',
    swatchRing: '#92400e',
  },
  night: {
    id: 'night',
    label: 'โหมดกลางคืน (Night)',
    shortLabel: 'กลางคืน',
    description: 'พื้นหลังมืด ลดความจ้าสำหรับอ่านในที่แสงน้อย',
    stageBgClass: 'bg-[#07080c]',
    chromeBgClass: 'bg-[#101218]/95 border-slate-800 text-slate-100',
    pageFilter: 'invert(88%) hue-rotate(180deg) brightness(90%) contrast(92%)',
    warmOverlayColor: null,
    paperBg: '#16181e',
    textPanelClass: 'bg-[#151821] text-slate-200',
    swatchBg: '#181c26',
    swatchRing: '#6366f1',
  },
};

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
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, 'blocked:');
}

function readStoredEyeCareTheme(): EyeCareThemeId {
  try {
    const saved = localStorage.getItem(EYE_CARE_STORAGE_KEY);
    if (saved === 'normal' || saved === 'eye_care' || saved === 'sepia' || saved === 'night') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'normal';
}

function readStoredTurnMode(): PageTurnMode {
  try {
    const saved = localStorage.getItem(TURN_MODE_STORAGE_KEY);
    if (saved === 'flip' || saved === 'swipe') return saved;
  } catch {
    // ignore
  }
  return 'flip';
}

function readStoredBrightness(): number {
  try {
    const raw = Number(localStorage.getItem(BRIGHTNESS_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= 55 && raw <= 100) return Math.round(raw);
  } catch {
    // ignore
  }
  return 100;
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
  const [zoomMultiplier, setZoomMultiplier] = useState(1); // 1 = exact Fit-to-Screen
  const [basePageSize, setBasePageSize] = useState<{ width: number; height: number } | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight - 160 : 620,
  });

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [eyeCareTheme, setEyeCareTheme] = useState<EyeCareThemeId>(() => readStoredEyeCareTheme());
  const [turnMode, setTurnMode] = useState<PageTurnMode>(() => readStoredTurnMode());
  const [brightness, setBrightness] = useState<number>(() => readStoredBrightness());
  const [showDisplaySettings, setShowDisplaySettings] = useState(false);
  const [showGestureHint, setShowGestureHint] = useState(false);

  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [pageRenderError, setPageRenderError] = useState<string | null>(null);
  const [renderRetryNonce, setRenderRetryNonce] = useState(0);
  const [resolvedDueDate, setResolvedDueDate] = useState<string>(dueDate || '');
  const [isReturning, setIsReturning] = useState(false);

  // Page bitmap snapshots (keyed by page number) for silky 3D Page Flip & Swipe transitions
  const [pageCacheVersion, setPageCacheVersion] = useState(0);
  const [turnState, setTurnState] = useState<PageTurnState | null>(null);

  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<any>(null);
  const renderTaskRef = useRef<any>(null);
  const loadedImageBitmapRef = useRef<HTMLImageElement | null>(null);
  const pageCacheRef = useRef<Map<number, CachedPageRender>>(new Map());
  const prefetchBusyRef = useRef<Set<number>>(new Set());
  const animFrameRef = useRef<number | null>(null);
  const turnStateRef = useRef<PageTurnState | null>(null);

  // Touch / Mouse gesture tracking
  const gestureRef = useRef<{
    active: boolean;
    pointerType: 'touch' | 'mouse';
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    direction: 'next' | 'prev' | null;
    fromPage: number;
    toPage: number;
    moved: boolean;
  }>({
    active: false,
    pointerType: 'touch',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    lockedAxis: 'none',
    direction: null,
    fromPage: 1,
    toPage: 1,
    moved: false,
  });

  useEffect(() => {
    turnStateRef.current = turnState;
  }, [turnState]);

  // Persist user reading preferences
  useEffect(() => {
    try {
      localStorage.setItem(EYE_CARE_STORAGE_KEY, eyeCareTheme);
    } catch {
      // ignore
    }
  }, [eyeCareTheme]);

  useEffect(() => {
    try {
      localStorage.setItem(TURN_MODE_STORAGE_KEY, turnMode);
    } catch {
      // ignore
    }
  }, [turnMode]);

  useEffect(() => {
    try {
      localStorage.setItem(BRIGHTNESS_STORAGE_KEY, String(brightness));
    } catch {
      // ignore
    }
  }, [brightness]);

  // Sync native browser fullscreen exit (e.g. pressing ESC or Android back)
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // Only auto-exit if native fullscreen had actually engaged
        setIsFullscreen(false);
        setHudVisible(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isFullscreen]);

  // Lock background page scroll while reader modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Observe reading stage dimensions for exact Fit-to-Screen calculation on mobile/tablet/desktop
  useEffect(() => {
    if (!isOpen || !stageRef.current) return;
    const el = stageRef.current;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setStageSize((prev) => {
          if (Math.abs(prev.width - rect.width) < 2 && Math.abs(prev.height - rect.height) < 2) {
            return prev;
          }
          return { width: rect.width, height: rect.height };
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('orientationchange', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', updateSize);
    };
  }, [isOpen, isFullscreen]);

  // Show a gentle one-time swipe/flip tip when PDF loads on touch/mobile screens
  useEffect(() => {
    if (contentState.kind !== 'pdf' || contentState.numPages <= 1) return;
    try {
      if (localStorage.getItem(SWIPE_HINT_SEEN_KEY)) return;
      localStorage.setItem(SWIPE_HINT_SEEN_KEY, '1');
    } catch {
      // ignore
    }
    setShowGestureHint(true);
    const t = window.setTimeout(() => setShowGestureHint(false), 3800);
    return () => window.clearTimeout(t);
  }, [contentState]);

  // Compute optimal PDF render scale so page fits viewport cleanly without horizontal cropping on mobile
  const effectivePdfScale = useMemo(() => {
    if (!basePageSize) return 1;
    const padX = isFullscreen ? (stageSize.width < 640 ? 8 : 28) : stageSize.width < 640 ? 14 : 40;
    const padY = isFullscreen ? (stageSize.width < 640 ? 12 : 28) : stageSize.width < 640 ? 18 : 36;
    const availW = Math.max(200, stageSize.width - padX * 2);
    const availH = Math.max(240, stageSize.height - padY * 2);
    const fitScale = Math.min(availW / basePageSize.width, availH / basePageSize.height);
    const clampedFit = Math.max(0.32, Math.min(2.2, fitScale));
    return Number(Math.max(0.3, Math.min(3.2, clampedFit * zoomMultiplier)).toFixed(3));
  }, [basePageSize, stageSize, isFullscreen, zoomMultiplier]);

  const renderedPageDims = useMemo(() => {
    if (!basePageSize) {
      return {
        width: Math.min(360, Math.max(240, stageSize.width - 28)),
        height: Math.min(500, Math.max(320, stageSize.height - 36)),
      };
    }
    return {
      width: Math.max(1, Math.floor(basePageSize.width * effectivePdfScale)),
      height: Math.max(1, Math.floor(basePageSize.height * effectivePdfScale)),
    };
  }, [basePageSize, effectivePdfScale, stageSize]);

  const scaleCacheKey = `${Math.round(effectivePdfScale * 100)}`;

  const cancelTurnAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  // Clean up pdf.js document on unmount or book change
  const destroyPdfDoc = useCallback(() => {
    cancelTurnAnimation();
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
    pageCacheRef.current.clear();
    prefetchBusyRef.current.clear();
    loadedImageBitmapRef.current = null;
    setBasePageSize(null);
    setTurnState(null);
  }, [cancelTurnAnimation]);

  // Animate a page turn smoothly (either completing 0->1 or snapping back ->0)
  const animateTurnTo = useCallback(
    (
      initial: PageTurnState,
      targetProgress: 0 | 1,
      durationMs = 380
    ) => {
      cancelTurnAnimation();
      const startProgress = initial.progress;
      const startTime = performance.now();
      const delta = targetProgress - startProgress;

      if (Math.abs(delta) < 0.005) {
        if (targetProgress === 1) {
          setCurrentPage(initial.toPage);
        }
        setTurnState(null);
        return;
      }

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        // Smooth ease-out cubic for tactile paper settle
        const eased = 1 - Math.pow(1 - t, 3);
        const nextProgress = startProgress + delta * eased;

        if (t < 1) {
          setTurnState({
            ...initial,
            progress: nextProgress,
            isDragging: false,
            isAnimating: true,
          });
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          if (targetProgress === 1) {
            setCurrentPage(initial.toPage);
          }
          setTurnState(null);
        }
      };

      setTurnState({
        ...initial,
        isDragging: false,
        isAnimating: true,
      });
      animFrameRef.current = requestAnimationFrame(step);
    },
    [cancelTurnAnimation]
  );

  // Trigger an animated flip/swipe to the next or previous page
  const triggerPageStep = useCallback(
    (direction: 'next' | 'prev') => {
      if (contentState.kind !== 'pdf') return;
      const targetPage =
        direction === 'next'
          ? Math.min(contentState.numPages, currentPage + 1)
          : Math.max(1, currentPage - 1);
      if (targetPage === currentPage) return;

      // If another animation is already running, commit immediately and start next cleanly
      if (turnStateRef.current?.isAnimating) {
        cancelTurnAnimation();
        setTurnState(null);
        setCurrentPage(targetPage);
        return;
      }

      // If we have cached snapshots (or current page), play the smooth 3D flip/swipe animation
      const startState: PageTurnState = {
        direction,
        fromPage: currentPage,
        toPage: targetPage,
        progress: 0.01,
        isDragging: false,
        isAnimating: true,
      };
      animateTurnTo(startState, 1, turnMode === 'flip' ? 420 : 280);
    },
    [contentState, currentPage, animateTurnTo, cancelTurnAnimation, turnMode]
  );

  // Block Save/Print/View-Source shortcuts + support keyboard page flip while reader is open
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
        if (showDisplaySettings) {
          setShowDisplaySettings(false);
          return;
        }
        if (isFullscreen) {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          setIsFullscreen(false);
          setHudVisible(true);
          return;
        }
        onClose();
        return;
      }
      // Ignore arrow shortcuts while typing inside the page-number input
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (contentState.kind === 'pdf') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
          e.preventDefault();
          triggerPageStep('next');
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          e.preventDefault();
          triggerPageStep('prev');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose, contentState, isFullscreen, showDisplaySettings, triggerPageStep]);

  // Fetch protected stream bytes via authenticated server proxy (original URL / Drive link is NEVER sent to browser)
  useEffect(() => {
    if (!isOpen || !bookId || !memberToken) return;
    let cancelled = false;
    const controller = new AbortController();

    destroyPdfDoc();
    setContentState({ kind: 'loading' });
    setCurrentPage(1);
    setPageInput('1');
    setZoomMultiplier(1);
    setResolvedDueDate(dueDate || '');
    setShowDisplaySettings(false);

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
          try {
            const firstPage = await pdfDoc.getPage(1);
            const vp = firstPage.getViewport({ scale: 1 });
            if (!cancelled) {
              setBasePageSize({ width: vp.width, height: vp.height });
            }
          } catch {
            // fallback handled in render effect
          }
          if (!cancelled) {
            setContentState({ kind: 'pdf', numPages: pdfDoc.numPages });
          }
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
            const natW = img.naturalWidth || 800;
            const natH = img.naturalHeight || 1100;
            setBasePageSize({ width: natW, height: natH });
            setContentState({
              kind: 'image',
              width: natW,
              height: natH,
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
          try {
            const firstPage = await pdfDoc.getPage(1);
            const vp = firstPage.getViewport({ scale: 1 });
            if (!cancelled) {
              setBasePageSize({ width: vp.width, height: vp.height });
            }
          } catch {
            // ignore
          }
          if (!cancelled) {
            setContentState({ kind: 'pdf', numPages: pdfDoc.numPages });
          }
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

  // Helper to pre-render an adjacent PDF page into an offscreen bitmap snapshot for instant 3D Page Flip / Swipe
  const prefetchAdjacentPage = useCallback(
    async (pageNum: number, scale: number, cacheKey: string) => {
      if (!pdfDocRef.current) return;
      if (pageNum < 1 || pageNum > pdfDocRef.current.numPages) return;
      const existing = pageCacheRef.current.get(pageNum);
      if (existing && existing.scaleKey === cacheKey) return;
      if (prefetchBusyRef.current.has(pageNum)) return;

      prefetchBusyRef.current.add(pageNum);
      try {
        const page = await pdfDocRef.current.getPage(pageNum);
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        const viewport = page.getViewport({ scale });
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.floor(viewport.width * dpr));
        offscreen.height = Math.max(1, Math.floor(viewport.height * dpr));
        const ctx = offscreen.getContext('2d');
        if (!ctx) return;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        await page.render({
          canvas: offscreen,
          canvasContext: ctx,
          viewport,
          transform,
        }).promise;

        const dataUrl = offscreen.toDataURL('image/jpeg', 0.88);
        pageCacheRef.current.set(pageNum, {
          dataUrl,
          width: Math.max(1, Math.floor(viewport.width)),
          height: Math.max(1, Math.floor(viewport.height)),
          scaleKey: cacheKey,
        });

        // Keep cache lean (max 9 nearby pages in memory)
        if (pageCacheRef.current.size > 9) {
          const keys = Array.from(pageCacheRef.current.keys()).sort(
            (a, b) => Math.abs(b - currentPage) - Math.abs(a - currentPage)
          );
          while (pageCacheRef.current.size > 7 && keys.length > 0) {
            const farPage = keys.shift();
            if (typeof farPage === 'number' && farPage !== currentPage) {
              pageCacheRef.current.delete(farPage);
            }
          }
        }
        setPageCacheVersion((v) => v + 1);
      } catch {
        // Non-fatal prefetch error
      } finally {
        prefetchBusyRef.current.delete(pageNum);
      }
    },
    [currentPage]
  );

  // Render active PDF page onto protected <canvas> & warm adjacent page snapshots
  useEffect(() => {
    if (contentState.kind !== 'pdf' || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;
    setPageInput(String(currentPage));
    setIsRenderingPage(true);
    setPageRenderError(null);

    (async () => {
      try {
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

        const unscaledVp = page.getViewport({ scale: 1 });
        setBasePageSize((prev) => {
          if (
            prev &&
            Math.abs(prev.width - unscaledVp.width) < 1 &&
            Math.abs(prev.height - unscaledVp.height) < 1
          ) {
            return prev;
          }
          return { width: unscaledVp.width, height: unscaledVp.height };
        });

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: effectivePdfScale });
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
        if (cancelled) return;

        // Snapshot current rendered page into cache for instant next flip/swipe
        try {
          const snapUrl = canvas.toDataURL('image/jpeg', 0.9);
          pageCacheRef.current.set(currentPage, {
            dataUrl: snapUrl,
            width: Math.max(1, Math.floor(viewport.width)),
            height: Math.max(1, Math.floor(viewport.height)),
            scaleKey: scaleCacheKey,
          });
          setPageCacheVersion((v) => v + 1);
        } catch {
          // ignore snapshot failures
        }

        // Pre-render immediate next & previous pages smoothly in background
        if (currentPage < contentState.numPages) {
          void prefetchAdjacentPage(currentPage + 1, effectivePdfScale, scaleCacheKey);
        }
        if (currentPage > 1) {
          void prefetchAdjacentPage(currentPage - 1, effectivePdfScale, scaleCacheKey);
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
  }, [contentState, currentPage, effectivePdfScale, scaleCacheKey, renderRetryNonce, prefetchAdjacentPage]);

  // Render loaded image onto protected <canvas>
  useEffect(() => {
    if (contentState.kind !== 'image' || !loadedImageBitmapRef.current || !canvasRef.current) return;
    const img = loadedImageBitmapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = Math.max(1, Math.floor(img.naturalWidth * effectivePdfScale));
    const h = Math.max(1, Math.floor(img.naturalHeight * effectivePdfScale));
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
  }, [contentState, effectivePdfScale]);

  // True Fullscreen (Native API on Desktop/Android + Immersive Full-Viewport Mode on iPhone Safari / iFrame)
  const toggleFullscreen = async () => {
    const nextFs = !isFullscreen;
    setShowDisplaySettings(false);

    if (nextFs) {
      setIsFullscreen(true);
      setHudVisible(false);
      if (modalRootRef.current && typeof modalRootRef.current.requestFullscreen === 'function') {
        try {
          await modalRootRef.current.requestFullscreen();
        } catch {
          // Gracefully continue with Immersive Full-Viewport mode (iOS Safari / iFrame)
        }
      }
    } else {
      setIsFullscreen(false);
      setHudVisible(true);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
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

  // =========================================================================
  // INTERACTIVE FINGER SWIPE / 3D PAGE FLIP GESTURE HANDLERS
  // =========================================================================
  const canInteractiveTurn = contentState.kind === 'pdf' && contentState.numPages > 1 && zoomMultiplier <= 1.05;

  const beginGesture = (clientX: number, clientY: number, pointerType: 'touch' | 'mouse') => {
    if (!canInteractiveTurn) return;
    if (turnStateRef.current?.isAnimating) return;

    gestureRef.current = {
      active: true,
      pointerType,
      startX: clientX,
      startY: clientY,
      lastX: clientX,
      lastTime: performance.now(),
      velocityX: 0,
      lockedAxis: 'none',
      direction: null,
      fromPage: currentPage,
      toPage: currentPage,
      moved: false,
    };
  };

  const moveGesture = (clientX: number, clientY: number) => {
    const g = gestureRef.current;
    if (!g.active || contentState.kind !== 'pdf') return;

    const dx = clientX - g.startX;
    const dy = clientY - g.startY;
    const now = performance.now();
    const dt = Math.max(1, now - g.lastTime);
    g.velocityX = (clientX - g.lastX) / dt;
    g.lastX = clientX;
    g.lastTime = now;

    if (g.lockedAxis === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        g.lockedAxis = 'vertical';
        return;
      }
      g.lockedAxis = 'horizontal';
      g.moved = true;
      setShowDisplaySettings(false);
      setShowGestureHint(false);
    }

    if (g.lockedAxis !== 'horizontal') return;

    const dir: 'next' | 'prev' = dx < 0 ? 'next' : 'prev';
    const targetPage =
      dir === 'next'
        ? Math.min(contentState.numPages, currentPage + 1)
        : Math.max(1, currentPage - 1);

    if (targetPage === currentPage) {
      // Edge rubber-band feedback when at first/last page
      setTurnState(null);
      return;
    }

    g.direction = dir;
    g.fromPage = currentPage;
    g.toPage = targetPage;

    const dragSpan = Math.max(180, renderedPageDims.width * 0.85);
    const rawProgress = Math.min(0.98, Math.max(0.01, Math.abs(dx) / dragSpan));

    setTurnState({
      direction: dir,
      fromPage: currentPage,
      toPage: targetPage,
      progress: rawProgress,
      isDragging: true,
      isAnimating: false,
    });
  };

  const endGesture = (clientX: number) => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;

    const activeTurn = turnStateRef.current;

    // Case 1: User dragged horizontally -> complete flip or spring back
    if (g.lockedAxis === 'horizontal' && activeTurn && g.direction) {
      const fastFlick =
        (g.direction === 'next' && g.velocityX < -0.32) ||
        (g.direction === 'prev' && g.velocityX > 0.32);
      const shouldCommit = activeTurn.progress >= 0.22 || fastFlick;
      animateTurnTo(activeTurn, shouldCommit ? 1 : 0, shouldCommit ? 300 : 220);
      return;
    }

    // Case 2: Clean Tap (no drag) -> Tap edges to flip page, tap center to toggle Fullscreen HUD
    if (!g.moved && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const relX = (clientX - rect.left) / Math.max(1, rect.width);

      if (showDisplaySettings) {
        setShowDisplaySettings(false);
        return;
      }

      if (contentState.kind === 'pdf' && contentState.numPages > 1) {
        if (relX < 0.18 && currentPage > 1) {
          triggerPageStep('prev');
          return;
        }
        if (relX > 0.82 && currentPage < contentState.numPages) {
          triggerPageStep('next');
          return;
        }
      }

      // Tap center toggles HUD overlay when in fullscreen mode
      if (isFullscreen) {
        setHudVisible((v) => !v);
      }
    }
  };

  if (!isOpen) return null;

  const activeTheme = EYE_CARE_THEMES[eyeCareTheme];
  const combinedPageFilter =
    brightness < 100
      ? activeTheme.pageFilter === 'none'
        ? `brightness(${brightness}%)`
        : `${activeTheme.pageFilter} brightness(${brightness}%)`
      : activeTheme.pageFilter;

  // Resolve cached page images for interactive Flip / Swipe layers
  void pageCacheVersion;
  const currentSnap = pageCacheRef.current.get(currentPage);
  const turningFromSnap = turnState ? pageCacheRef.current.get(turnState.fromPage) : null;
  const turningToSnap = turnState ? pageCacheRef.current.get(turnState.toPage) : null;

  const renderWatermarkOverlay = (darkPaper = false) => (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-around overflow-hidden opacity-[0.10] select-none"
    >
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className={`-rotate-24 whitespace-nowrap font-black tracking-widest text-xs sm:text-base ${
            darkPaper ? 'text-white' : 'text-slate-900'
          }`}
        >
          {`${memberName || 'สมาชิกห้องสมุด'} • ${memberBarcode || ''} • E-BOOK LIBRARY`}
        </div>
      ))}
    </div>
  );

  // =========================================================================
  // EYE-CARE & READING MODE SETTINGS POPOVER (Shared in Normal & Fullscreen)
  // =========================================================================
  const renderDisplaySettingsPopover = () => {
    if (!showDisplaySettings) return null;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute right-3 sm:right-5 top-14 z-50 w-[300px] sm:w-[332px] rounded-2xl bg-slate-900/98 border border-slate-700/90 text-white shadow-2xl p-4 space-y-4 backdrop-blur-md"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs font-bold text-teal-300">
            <Eye className="w-4 h-4" />
            <span>ตั้งค่าการอ่าน & โหมดถนอมสายตา</span>
          </div>
          <button
            type="button"
            onClick={() => setShowDisplaySettings(false)}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1. Eye-Care Color Modes */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-slate-400">โหมดสีและถนอมสายตา</div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(EYE_CARE_THEMES) as EyeCareThemeId[]).map((tid) => {
              const t = EYE_CARE_THEMES[tid];
              const selected = eyeCareTheme === tid;
              const Icon =
                tid === 'normal' ? Sun : tid === 'eye_care' ? Eye : tid === 'sepia' ? Coffee : Moon;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => setEyeCareTheme(tid)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    selected
                      ? 'border-teal-400 bg-teal-500/15 text-white ring-1 ring-teal-400/50'
                      : 'border-slate-700/80 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-full border shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: t.swatchBg, borderColor: t.swatchRing }}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 ${
                        tid === 'night' ? 'text-indigo-300' : 'text-slate-800'
                      }`}
                    />
                  </span>
                  <span className="text-xs font-semibold truncate">{t.shortLabel}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-400 leading-snug">
            {activeTheme.description}
          </p>
        </div>

        {/* 2. Brightness Dimmer */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-400">ความสว่างหน้ากระดาษ</span>
            <span className="font-mono font-bold text-teal-300 tabular-nums">{brightness}%</span>
          </div>
          <input
            type="range"
            min={55}
            max={100}
            step={5}
            value={brightness}
            onChange={(e) => setBrightness(Number(e.target.value))}
            aria-label="ความสว่างหน้ากระดาษ"
            className="w-full accent-teal-500 cursor-pointer"
          />
        </div>

        {/* 3. Page Turn Effect Selector (Page Flip vs Page Swipe) */}
        {contentState.kind === 'pdf' && (
          <div className="space-y-2 pt-1 border-t border-slate-800">
            <div className="text-[11px] font-semibold text-slate-400">
              รูปแบบการเปิดหน้า (ปัดนิ้วซ้าย-ขวา)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTurnMode('flip')}
                className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  turnMode === 'flip'
                    ? 'border-teal-400 bg-teal-500/15 text-white'
                    : 'border-slate-700/80 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>พลิกหน้า (Flipbook)</span>
              </button>
              <button
                type="button"
                onClick={() => setTurnMode('swipe')}
                className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  turnMode === 'swipe'
                    ? 'border-teal-400 bg-teal-500/15 text-white'
                    : 'border-slate-700/80 bg-slate-800/70 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span>ปัดหน้า (Swipe)</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={modalRootRef}
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed inset-0 ${
        isFullscreen ? 'z-[200]' : 'z-[130]'
      } h-[100dvh] w-screen ${activeTheme.stageBgClass} flex flex-col select-none [-webkit-touch-callout:none] print:hidden transition-colors duration-300`}
      role="dialog"
      aria-modal="true"
      aria-label={`ตัวอ่าน E-book: ${bookTitle}`}
    >
      {/* =====================================================================
          TOP READER BAR (Compact on Mobile; Auto-Hiding Floating HUD in Fullscreen)
         ===================================================================== */}
      {(!isFullscreen || hudVisible) && (
        <div
          className={`${
            isFullscreen
              ? 'absolute top-0 inset-x-0 z-40 backdrop-blur-md shadow-xl'
              : 'relative z-40 shrink-0'
          } ${activeTheme.chromeBgClass} border-b px-3 sm:px-4 py-2 sm:py-2.5 transition-all`}
          style={
            isFullscreen
              ? { paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }
              : undefined
          }
        >
          <div className="flex items-center justify-between gap-2">
            {/* Title & Security Tag */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold truncate max-w-[165px] sm:max-w-[340px] lg:max-w-[440px]">
                  {bookTitle}
                </div>
                <div className="text-[10px] sm:text-[11px] opacity-75 flex items-center gap-2 truncate">
                  {bookAuthor && <span className="truncate max-w-[120px] hidden sm:inline">{bookAuthor}</span>}
                  <span className="inline-flex items-center gap-1 text-teal-400 font-semibold shrink-0">
                    <Lock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                    <span className="hidden xs:inline">โหมดอ่านปลอดภัย</span>
                  </span>
                  {resolvedDueDate && (
                    <span className="text-amber-300 shrink-0 hidden md:inline">
                      กำหนดคืน: {formatThaiDueDate(resolvedDueDate)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right Quick Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Desktop Page Navigator */}
              {contentState.kind === 'pdf' && (
                <div className="hidden lg:inline-flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-xl px-1.5 py-1">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => triggerPageStep('prev')}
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
                    onClick={() => triggerPageStep('next')}
                    className="p-1 rounded-lg hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                    title="หน้าถัดไป"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Desktop Zoom Controls */}
              {(contentState.kind === 'pdf' || contentState.kind === 'image') && (
                <div className="hidden md:inline-flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-xl px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => setZoomMultiplier((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
                    className="p-1 rounded-lg hover:bg-slate-700 cursor-pointer"
                    title="ย่อหน้ากระดาษ"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomMultiplier(1)}
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded hover:bg-slate-700 cursor-pointer tabular-nums"
                    title="ปรับขนาดพอดีจอ"
                  >
                    {zoomMultiplier === 1 ? 'พอดีจอ' : `${Math.round(zoomMultiplier * 100)}%`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomMultiplier((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                    className="p-1 rounded-lg hover:bg-slate-700 cursor-pointer"
                    title="ขยายหน้ากระดาษ"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Eye-Care & Display Settings Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowDisplaySettings((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  eyeCareTheme !== 'normal' || showDisplaySettings
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
                title="โหมดถนอมสายตา & รูปแบบพลิกหน้า"
              >
                <Eye className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {eyeCareTheme === 'normal' ? 'ถนอมสายตา' : activeTheme.shortLabel}
                </span>
              </button>

              {/* Fullscreen / Immersive Toggle Button */}
              <button
                type="button"
                onClick={toggleFullscreen}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  isFullscreen
                    ? 'bg-teal-600 border-teal-500 text-white'
                    : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
                title={isFullscreen ? 'ออกจากเต็มหน้าจอ' : 'อ่านแบบเต็มหน้าจอ'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                <span className="hidden sm:inline">{isFullscreen ? 'ย่อจอ' : 'เต็มจอ'}</span>
              </button>

              {/* Return E-book (hidden inside fullscreen HUD to keep uncluttered, visible in normal bar) */}
              {!isFullscreen && onReturnEbook && (
                <button
                  type="button"
                  disabled={isReturning}
                  onClick={handleReturnClick}
                  className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition"
                  title="คืน E-book"
                >
                  {isReturning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">คืน E-book</span>
                </button>
              )}

              {/* Close Reader */}
              <button
                type="button"
                onClick={() => {
                  if (document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-slate-700/90 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer transition"
                title="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">ปิด</span>
              </button>
            </div>
          </div>

          {renderDisplaySettingsPopover()}
        </div>
      )}

      {/* Floating Minimal Fullscreen Controls (Always Accessible When Fullscreen HUD Is Hidden) */}
      {isFullscreen && !hudVisible && (
        <>
          <button
            type="button"
            onClick={() => setHudVisible(true)}
            aria-label="แสดงแถบเครื่องมือ"
            className="fixed right-3 z-40 w-9 h-9 rounded-full bg-slate-900/55 hover:bg-slate-900/80 border border-white/15 text-white/90 backdrop-blur-md flex items-center justify-center shadow-lg transition cursor-pointer"
            style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
            title="แสดงเมนูควบคุม"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          {contentState.kind === 'pdf' && (
            <div
              className="fixed left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-slate-900/55 border border-white/15 text-white/90 text-[11px] font-semibold tabular-nums backdrop-blur-md pointer-events-none"
              style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              {currentPage} / {contentState.numPages}
            </div>
          )}
        </>
      )}

      {/* =====================================================================
          MAIN PROTECTED READING STAGE (Interactive 3D Page Flip & Page Swipe)
         ===================================================================== */}
      <div
        ref={stageRef}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          beginGesture(e.touches[0].clientX, e.touches[0].clientY, 'touch');
        }}
        onTouchMove={(e) => {
          if (e.touches.length !== 1) return;
          moveGesture(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchEnd={(e) => {
          const touch = e.changedTouches[0];
          if (touch) endGesture(touch.clientX);
        }}
        onTouchCancel={() => {
          gestureRef.current.active = false;
          if (turnStateRef.current) animateTurnTo(turnStateRef.current, 0, 180);
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          beginGesture(e.clientX, e.clientY, 'mouse');
        }}
        onMouseMove={(e) => {
          if (!gestureRef.current.active) return;
          moveGesture(e.clientX, e.clientY);
        }}
        onMouseUp={(e) => {
          if (!gestureRef.current.active) return;
          endGesture(e.clientX);
        }}
        onMouseLeave={() => {
          if (!gestureRef.current.active) return;
          gestureRef.current.active = false;
          if (turnStateRef.current) animateTurnTo(turnStateRef.current, 0, 180);
        }}
        className={`relative flex-1 min-h-0 ${
          zoomMultiplier > 1.05 ? 'overflow-auto' : 'overflow-hidden'
        } flex items-center justify-center ${
          isFullscreen ? 'p-1.5 sm:p-5' : 'p-2.5 sm:p-5'
        } ${activeTheme.stageBgClass} transition-colors duration-300 touch-pan-y`}
      >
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

        {/* ===================================================================
            PDF & IMAGE BOOK STAGE WITH 3D FLIPBOOK & SWIPE TRANSITION LAYER
           =================================================================== */}
        {(contentState.kind === 'pdf' || contentState.kind === 'image') && (
          <div
            className="relative flex items-center justify-center"
            style={{
              perspective: '1800px',
              width: `${renderedPageDims.width}px`,
              height: `${renderedPageDims.height}px`,
            }}
          >
            {/* Desktop Quick Side Flip Arrows (outside page on wider screens) */}
            {contentState.kind === 'pdf' && contentState.numPages > 1 && (
              <>
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerPageStep('prev');
                  }}
                  aria-label="พลิกไปหน้าก่อนหน้า"
                  className="hidden sm:flex absolute -left-14 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900/95 border border-white/15 text-white items-center justify-center shadow-lg disabled:opacity-25 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={currentPage >= contentState.numPages}
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerPageStep('next');
                  }}
                  aria-label="พลิกไปหน้าถัดไป"
                  className="hidden sm:flex absolute -right-14 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900/95 border border-white/15 text-white items-center justify-center shadow-lg disabled:opacity-25 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {/* BASE LIVE CANVAS LAYER (Always mounted so PDF.js renders cleanly without flickering) */}
            <div
              className="relative w-full h-full rounded-lg overflow-hidden shadow-[0_18px_45px_rgba(0,0,0,0.45)] transition-opacity duration-150"
              style={{
                backgroundColor: activeTheme.paperBg,
                opacity: turnState ? 0 : 1,
              }}
            >
              <canvas
                ref={canvasRef}
                className="block max-w-none pointer-events-none"
                style={{ filter: combinedPageFilter }}
              />

              {/* Eye-Care Soft Warm Paper Overlay */}
              {activeTheme.warmOverlayColor && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundColor: activeTheme.warmOverlayColor,
                    mixBlendMode: 'multiply',
                  }}
                />
              )}

              {/* Subtle Book Spine Inner Shadow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/15 via-black/5 to-transparent"
              />

              {/* Subtle Curled Page Corner Affordance (Bottom-Right) in Flipbook Mode */}
              {contentState.kind === 'pdf' &&
                turnMode === 'flip' &&
                currentPage < contentState.numPages &&
                !isRenderingPage && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 right-0 w-8 h-8 opacity-75"
                    style={{
                      background:
                        'linear-gradient(135deg, transparent 48%, rgba(15,23,42,0.16) 50%, rgba(255,255,255,0.92) 53%, rgba(226,232,240,0.95) 100%)',
                      boxShadow: '-2px -2px 6px rgba(15,23,42,0.18)',
                      borderTopLeftRadius: '6px',
                    }}
                  />
                )}

              {renderWatermarkOverlay(eyeCareTheme === 'night')}

              {isRenderingPage && (
                <div className="absolute inset-0 bg-slate-950/15 flex items-center justify-center">
                  <Loader2 className="w-7 h-7 animate-spin text-teal-500" />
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

            {/* ===============================================================
                INTERACTIVE 3D FLIPBOOK OVERLAY (When Swiping / Flipping Page)
               =============================================================== */}
            {turnState && turnMode === 'flip' && (() => {
              const p = turnState.progress; // 0 -> 1
              const isNext = turnState.direction === 'next';

              // For NEXT: underlying = toPage (next), turning leaf = fromPage (current) swinging 0deg -> -180deg
              // For PREV: underlying = fromPage (current), turning leaf = toPage (prev) swinging -180deg -> 0deg
              const underSnap = isNext ? turningToSnap : turningFromSnap || currentSnap;
              const leafSnap = isNext ? turningFromSnap || currentSnap : turningToSnap;
              const leafPageNum = isNext ? turnState.fromPage : turnState.toPage;
              const underPageNum = isNext ? turnState.toPage : turnState.fromPage;

              const angleDeg = isNext ? -180 * p : -180 * (1 - p);
              const curlIntensity = Math.sin(p * Math.PI); // peaks at 0.5 (90deg mid-flip)
              const underShadowOpacity = isNext ? 0.42 * (1 - p) : 0.42 * p;

              return (
                <div
                  className="pointer-events-none absolute inset-0 rounded-lg"
                  style={{ transformStyle: 'preserve-3d' }}
                >
                  {/* 1. REVEALED UNDERLYING PAGE */}
                  <div
                    className="absolute inset-0 rounded-lg overflow-hidden shadow-2xl"
                    style={{ backgroundColor: activeTheme.paperBg }}
                  >
                    {underSnap ? (
                      <img
                        src={underSnap.dataUrl}
                        alt={`หน้า ${underPageNum}`}
                        draggable={false}
                        className="w-full h-full object-contain select-none"
                        style={{ filter: combinedPageFilter }}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400">
                        <Loader2 className="w-6 h-6 animate-spin text-teal-500" />
                        <span className="text-xs font-semibold">หน้า {underPageNum}</span>
                      </div>
                    )}
                    {activeTheme.warmOverlayColor && (
                      <div
                        className="absolute inset-0"
                        style={{
                          backgroundColor: activeTheme.warmOverlayColor,
                          mixBlendMode: 'multiply',
                        }}
                      />
                    )}
                    {renderWatermarkOverlay(eyeCareTheme === 'night')}

                    {/* Realistic Cast Shadow from the lifting leaf onto the page underneath */}
                    <div
                      className="absolute inset-0"
                      style={{
                        background: `linear-gradient(90deg, rgba(0,0,0,${(underShadowOpacity * 0.95).toFixed(3)}) 0%, rgba(0,0,0,${(underShadowOpacity * 0.45).toFixed(3)}) ${Math.round(
                          (isNext ? 1 - p : p) * 70 + 10
                        )}%, rgba(0,0,0,0) 100%)`,
                      }}
                    />
                  </div>

                  {/* 2. TURNING 3D PAPER LEAF (Front Face + Realistic Curved Paper Back Face) */}
                  <div
                    className="absolute inset-0"
                    style={{
                      transformOrigin: 'left center',
                      transformStyle: 'preserve-3d',
                      transform: `rotateY(${angleDeg.toFixed(2)}deg)`,
                      willChange: 'transform',
                    }}
                  >
                    {/* Front side of turning sheet */}
                    <div
                      className="absolute inset-0 rounded-lg overflow-hidden"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        backgroundColor: activeTheme.paperBg,
                        boxShadow: `0 12px 34px rgba(0,0,0,${(0.25 + curlIntensity * 0.35).toFixed(2)})`,
                      }}
                    >
                      {leafSnap ? (
                        <img
                          src={leafSnap.dataUrl}
                          alt={`หน้า ${leafPageNum}`}
                          draggable={false}
                          className="w-full h-full object-contain select-none"
                          style={{ filter: combinedPageFilter }}
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400">
                          <Loader2 className="w-6 h-6 animate-spin text-teal-500" />
                          <span className="text-xs font-semibold">หน้า {leafPageNum}</span>
                        </div>
                      )}
                      {activeTheme.warmOverlayColor && (
                        <div
                          className="absolute inset-0"
                          style={{
                            backgroundColor: activeTheme.warmOverlayColor,
                            mixBlendMode: 'multiply',
                          }}
                        />
                      )}
                      {renderWatermarkOverlay(eyeCareTheme === 'night')}

                      {/* Dynamic Paper Curl Lighting Specular & Spine Shadow */}
                      <div
                        className="absolute inset-0"
                        style={{
                          background: `linear-gradient(90deg, rgba(0,0,0,${(0.18 * curlIntensity).toFixed(3)}) 0%, rgba(255,255,255,${(0.32 * curlIntensity).toFixed(3)}) 58%, rgba(0,0,0,${(0.22 * curlIntensity).toFixed(3)}) 94%, rgba(0,0,0,${(0.36 * curlIntensity).toFixed(3)}) 100%)`,
                        }}
                      />

                      {/* Curled outer corner fold highlight */}
                      <div
                        className="absolute bottom-0 right-0"
                        style={{
                          width: `${Math.round(20 + curlIntensity * 46)}px`,
                          height: `${Math.round(20 + curlIntensity * 46)}px`,
                          background:
                            'linear-gradient(135deg, transparent 48%, rgba(15,23,42,0.22) 50%, rgba(255,255,255,0.94) 55%, rgba(226,232,240,0.98) 100%)',
                          boxShadow: '-3px -3px 10px rgba(15,23,42,0.22)',
                          borderTopLeftRadius: '10px',
                          opacity: Math.min(1, curlIntensity * 1.4),
                        }}
                      />
                    </div>

                    {/* Back side of turning paper leaf (visible after passing 90 degrees) */}
                    <div
                      className="absolute inset-0 rounded-lg overflow-hidden"
                      style={{
                        transform: 'rotateY(180deg)',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        backgroundColor: eyeCareTheme === 'night' ? '#1c1f28' : '#f4efe6',
                        boxShadow: `0 12px 32px rgba(0,0,0,${(0.25 + curlIntensity * 0.3).toFixed(2)})`,
                      }}
                    >
                      {leafSnap && (
                        <img
                          src={leafSnap.dataUrl}
                          alt=""
                          draggable={false}
                          className="w-full h-full object-contain opacity-[0.14] scale-x-[-1] select-none"
                          style={{ filter: combinedPageFilter }}
                        />
                      )}
                      <div
                        className="absolute inset-0"
                        style={{
                          background: `linear-gradient(270deg, rgba(0,0,0,${(0.22 * curlIntensity).toFixed(3)}) 0%, rgba(255,255,255,${(0.24 * curlIntensity).toFixed(3)}) 45%, rgba(0,0,0,${(0.18 * curlIntensity).toFixed(3)}) 100%)`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ===============================================================
                INTERACTIVE PAGE SWIPE OVERLAY (Crisp Horizontal Slide Mode)
               =============================================================== */}
            {turnState && turnMode === 'swipe' && (() => {
              const p = turnState.progress;
              const isNext = turnState.direction === 'next';
              const fromSnap = turningFromSnap || currentSnap;
              const toSnap = turningToSnap;
              const fromTx = isNext ? -p * 105 : p * 105;
              const toTx = isNext ? (1 - p) * 105 : -(1 - p) * 105;

              return (
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
                  {/* Outgoing page */}
                  <div
                    className="absolute inset-0 rounded-lg overflow-hidden shadow-xl"
                    style={{
                      backgroundColor: activeTheme.paperBg,
                      transform: `translate3d(${fromTx.toFixed(2)}%, 0, 0) scale(${(1 - p * 0.03).toFixed(3)})`,
                      willChange: 'transform',
                    }}
                  >
                    {fromSnap && (
                      <img
                        src={fromSnap.dataUrl}
                        alt={`หน้า ${turnState.fromPage}`}
                        draggable={false}
                        className="w-full h-full object-contain select-none"
                        style={{ filter: combinedPageFilter }}
                      />
                    )}
                    {activeTheme.warmOverlayColor && (
                      <div
                        className="absolute inset-0"
                        style={{
                          backgroundColor: activeTheme.warmOverlayColor,
                          mixBlendMode: 'multiply',
                        }}
                      />
                    )}
                    {renderWatermarkOverlay(eyeCareTheme === 'night')}
                  </div>

                  {/* Incoming page */}
                  <div
                    className="absolute inset-0 rounded-lg overflow-hidden shadow-2xl"
                    style={{
                      backgroundColor: activeTheme.paperBg,
                      transform: `translate3d(${toTx.toFixed(2)}%, 0, 0)`,
                      willChange: 'transform',
                    }}
                  >
                    {toSnap ? (
                      <img
                        src={toSnap.dataUrl}
                        alt={`หน้า ${turnState.toPage}`}
                        draggable={false}
                        className="w-full h-full object-contain select-none"
                        style={{ filter: combinedPageFilter }}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-slate-400">
                        <Loader2 className="w-6 h-6 animate-spin text-teal-500" />
                        <span className="text-xs font-semibold">หน้า {turnState.toPage}</span>
                      </div>
                    )}
                    {activeTheme.warmOverlayColor && (
                      <div
                        className="absolute inset-0"
                        style={{
                          backgroundColor: activeTheme.warmOverlayColor,
                          mixBlendMode: 'multiply',
                        }}
                      />
                    )}
                    {renderWatermarkOverlay(eyeCareTheme === 'night')}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* First-time Gesture Hint Pill */}
        {showGestureHint && contentState.kind === 'pdf' && (
          <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-slate-900/90 border border-teal-500/50 text-white text-xs font-semibold shadow-xl flex items-center gap-2 whitespace-nowrap backdrop-blur-md">
            <Hand className="w-4 h-4 text-teal-400 shrink-0" />
            <span>ปัดนิ้วซ้าย-ขวาเพื่อพลิกหน้าหนังสือ · แตะกลางจอซ่อนแถบเมนู</span>
          </div>
        )}

        {contentState.kind === 'text' && (
          <div
            className={`relative max-w-3xl w-full max-h-full overflow-y-auto rounded-2xl p-6 sm:p-10 shadow-2xl leading-relaxed text-sm sm:text-base whitespace-pre-wrap select-none transition-colors ${activeTheme.textPanelClass}`}
            style={{ filter: brightness < 100 ? `brightness(${brightness}%)` : undefined }}
          >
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
              style={{ filter: combinedPageFilter }}
            />
          </div>
        )}
      </div>

      {/* =====================================================================
          BOTTOM MOBILE-FRIENDLY READER BAR / FLOATING FULLSCREEN HUD
         ===================================================================== */}
      {(!isFullscreen || hudVisible) && (
        <div
          className={`${
            isFullscreen
              ? 'absolute bottom-0 inset-x-0 z-40 backdrop-blur-md shadow-2xl'
              : 'relative z-30 shrink-0'
          } ${activeTheme.chromeBgClass} border-t px-3 sm:px-4 py-2 space-y-2 transition-all`}
          style={{
            paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
          }}
        >
          {/* Interactive Page Scrubber + Quick Mobile Zoom & Flip Controls */}
          {contentState.kind === 'pdf' && (
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => triggerPageStep('prev')}
                aria-label="หน้าก่อนหน้า"
                className="w-8 h-8 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-slate-700 flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <input
                type="range"
                min={1}
                max={Math.max(1, contentState.numPages)}
                value={currentPage}
                onChange={(e) => setCurrentPage(Number(e.target.value))}
                aria-label="เลื่อนเลือกหน้าหนังสือ"
                className="flex-1 min-w-0 accent-teal-500 cursor-pointer h-1.5"
              />

              <button
                type="button"
                disabled={currentPage >= contentState.numPages}
                onClick={() => triggerPageStep('next')}
                aria-label="หน้าถัดไป"
                className="w-8 h-8 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-slate-700 flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <span className="text-[11px] sm:text-xs font-mono font-bold tabular-nums opacity-90 shrink-0 min-w-[46px] text-right">
                {currentPage}/{contentState.numPages}
              </span>

              {/* Compact Mobile Zoom Controls */}
              <div className="flex md:hidden items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoomMultiplier((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
                  aria-label="ย่อขนาด"
                  className="w-7 h-7 rounded-lg bg-slate-800/90 border border-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMultiplier(1)}
                  className="px-1.5 h-7 rounded-lg bg-slate-800/90 border border-slate-700 text-[10px] font-mono tabular-nums cursor-pointer"
                  title="พอดีจอ"
                >
                  {zoomMultiplier === 1 ? 'พอดี' : `${Math.round(zoomMultiplier * 100)}%`}
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMultiplier((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                  aria-label="ขยายขนาด"
                  className="w-7 h-7 rounded-lg bg-slate-800/90 border border-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Patron Security Strip (compact 1-line on mobile) */}
          <div className="text-[10px] sm:text-[11px] opacity-75 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-400 shrink-0" />
              <span className="truncate">
                ผู้ยืมอ่าน: <strong className="opacity-100">{memberName}</strong> ({memberBarcode})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {contentState.kind === 'pdf' && (
                <button
                  type="button"
                  onClick={() => setTurnMode((m) => (m === 'flip' ? 'swipe' : 'flip'))}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/15 text-[10px] font-semibold cursor-pointer"
                  title="สลับโหมดพลิกหน้า / ปัดหน้า"
                >
                  {turnMode === 'flip' ? (
                    <>
                      <Layers className="w-3 h-3 text-teal-300" />
                      <span>พลิกหน้า (Flipbook)</span>
                    </>
                  ) : (
                    <>
                      <Hand className="w-3 h-3 text-teal-300" />
                      <span>ปัดหน้า (Swipe)</span>
                    </>
                  )}
                </button>
              )}
              <span className="hidden lg:inline">
                สงวนสิทธิ์การอ่านเฉพาะภายในระบบห้องสมุด ไม่สามารถดาวน์โหลดได้
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Monitor,
  Newspaper,
  Pin,
  Search,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import heroCloudsBg from '../assets/images/opac_hero_library_clouds_1796359765702.jpg';
import { ArticleNewsItem, OpacSettingsConfig } from '../types/systemAdminPortal';
import { formatFullCallNumber } from '../utils/callNumber';
import {
  AdvancedSearchCondition,
  AdvancedSearchModal,
  AlphabeticSearchModal,
} from './OpacSearchModals';

interface OpacHomeShowcaseProps {
  books: any[];
  categories: { id: string; name: string }[];
  recommendedIds: string[];
  publishedArticles: ArticleNewsItem[];
  opacConfig: OpacSettingsConfig;
  librarySettings: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    openTimeWeekday?: string;
    openTimeWeekend?: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  publicOpacMode: boolean;
  onInspectBook: (book: any) => void;
  onOpenArticle: (article: ArticleNewsItem) => void;
  onNavigateOpacSearch: (opts: {
    query?: string;
    scope?: OpacSettingsConfig['defaultSearchScope'];
    category?: string;
    segment?: 'all' | 'available' | 'recommended' | 'new';
    sortAlpha?: boolean;
    alphaChar?: string;
    advancedConditions?: AdvancedSearchCondition[];
  }) => void;
  onSelectSubItemId: (subId: string) => void;
}

interface AnalyticsMonthPayload {
  selectedMonth?: string;
  availableMonths?: string[];
  topSearchedBooks?: Array<{
    bookId: string;
    title: string;
    author: string;
    category: string;
    callNumber: string;
    coverImage: string;
    viewCount: number;
    scanCount: number;
    totalScore: number;
  }>;
  monthlyTopBorrowedBooks?: Array<{
    bookId: string;
    title: string;
    author: string;
    category: string;
    callNumber: string;
    coverImage: string;
    borrowCount: number;
  }>;
  topBorrowedCategories?: Array<{
    category: string;
    borrowCount: number;
    bookCount: number;
    sampleBookId: string;
    sampleCoverImage: string;
  }>;
}

const HOME_ANALYTICS_CLIENT_TTL_MS = 300_000;
const homeAnalyticsClientCache = new Map<string, { ts: number; payload: AnalyticsMonthPayload }>();

const BIB_VIEWS_KEY = 'iab_bib_view_counts';

const THAI_MONTH_NAMES = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const EN_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const FALLBACK_COVER_PALETTES = [
  'from-[#1c727e] to-[#12525c]',
  'from-[#2c5d87] to-[#1c4063]',
  'from-[#115e6d] to-[#0a414d]',
  'from-[#355c7d] to-[#223e57]',
  'from-[#1d6370] to-[#11424c]',
  'from-[#265077] to-[#183552]',
];

function getValidCoverUrl(book: any): string {
  const raw = String(book?.cover_image || book?.coverImage || '').trim();
  if (!raw || raw === '-' || raw === 'null' || raw === 'undefined') return '';
  if (raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('/') || raw.startsWith('data:image/')) {
    return raw;
  }
  return '';
}

function getFallbackPalette(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COVER_PALETTES[hash % FALLBACK_COVER_PALETTES.length];
}

function formatMonthLabel(ym: string, isEn: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  if (mo < 1 || mo > 12) return ym;
  if (isEn) {
    return `${EN_MONTH_NAMES[mo - 1]} ${yr}`;
  }
  return `${THAI_MONTH_NAMES[mo - 1]} ${yr + 543}`;
}

function formatShortMonthOnly(ym: string, isEn: boolean): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) return ym;
  const mo = parseInt(m[2], 10);
  if (mo < 1 || mo > 12) return ym;
  return isEn ? EN_MONTH_NAMES[mo - 1] : THAI_MONTH_NAMES[mo - 1];
}

function getRecentMonths(count = 12): string[] {
  const list: string[] = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    const dt = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    list.push(ym);
  }
  return list;
}

const BookCoverArtwork: React.FC<{
  book: any;
  className?: string;
  compact?: boolean;
}> = ({ book, className = '', compact = false }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const coverUrl = getValidCoverUrl(book);
  const title = String(book?.title || 'ไม่ระบุชื่อเรื่อง');
  const palette = getFallbackPalette(String(book?.id || title));

  if (coverUrl && !imgFailed) {
    return (
      <img
        src={coverUrl}
        alt={title}
        referrerPolicy="no-referrer"
        loading="lazy"
        draggable={false}
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-cover select-none ${className}`}
      />
    );
  }

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${palette} text-white flex flex-col items-center justify-center text-center select-none ${
        compact ? 'p-2' : 'p-4'
      } ${className}`}
    >
      <div
        className={`font-semibold leading-snug text-white/95 line-clamp-4 ${
          compact ? 'text-[9px]' : 'text-xs sm:text-[13px]'
        }`}
      >
        {title}
      </div>
      {!compact && (book?.call_number || book?.ddc) && (
        <div className="mt-2.5 text-[10px] font-mono text-white/65 truncate max-w-full">
          {formatFullCallNumber(book) || book.call_number || book.ddc}
        </div>
      )}
    </div>
  );
};

interface BookCarouselRowProps {
  title: string;
  subtitle: string;
  books: any[];
  viewAllLabel: string;
  onViewAll: () => void;
  onInspectBook: (book: any) => void;
  emptyText: string;
  autoSlideIntervalMs?: number;
  alwaysShowArrows?: boolean;
  pauseAutoSlide?: boolean;
}

const BookCarouselRow: React.FC<BookCarouselRowProps> = ({
  title,
  subtitle,
  books,
  viewAllLabel,
  onViewAll,
  onInspectBook,
  emptyText,
  autoSlideIntervalMs,
  alwaysShowArrows = false,
  pauseAutoSlide = false,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const animFrameRef = useRef<number | null>(null);
  const dragStateRef = useRef({ isDown: false, startX: 0, startScrollLeft: 0, moved: false });
  const [isDragging, setIsDragging] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [autoSlideResetNonce, setAutoSlideResetNonce] = useState(0);

  const cancelSmoothAnim = () => {
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    const el = scrollerRef.current;
    if (el) {
      el.style.scrollSnapType = '';
      el.style.scrollBehavior = '';
    }
  };

  const animateScrollTo = (targetLeft: number, durationMs = 950) => {
    const el = scrollerRef.current;
    if (!el) return;
    cancelSmoothAnim();

    const startLeft = el.scrollLeft;
    const distance = targetLeft - startLeft;
    if (Math.abs(distance) < 1) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      el.scrollLeft = targetLeft;
      return;
    }

    el.style.scrollSnapType = 'none';
    el.style.scrollBehavior = 'auto';
    const startTime = performance.now();

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      el.scrollLeft = startLeft + distance * easeInOutCubic(progress);

      if (progress < 1) {
        animFrameRef.current = window.requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
        el.style.scrollSnapType = '';
        el.style.scrollBehavior = '';
      }
    };

    animFrameRef.current = window.requestAnimationFrame(step);
  };

  const syncScrollMetrics = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(maxScroll > 8 && el.scrollLeft < maxScroll - 8);
    setScrollProgress(maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 0);
  };

  useEffect(() => {
    syncScrollMetrics();
    const el = scrollerRef.current;
    const onResize = () => syncScrollMetrics();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncScrollMetrics());
      ro.observe(el);
    }
    const t = window.setTimeout(syncScrollMetrics, 180);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(t);
      if (ro) ro.disconnect();
      cancelSmoothAnim();
    };
  }, [books.length]);

  const getSingleCardStep = (): number => {
    const el = scrollerRef.current;
    if (!el) return 206;
    const firstCard = el.firstElementChild as HTMLElement | null;
    if (!firstCard) return 206;
    const style = window.getComputedStyle(el);
    const gap = parseFloat(style.columnGap || style.gap || '20') || 20;
    return firstCard.offsetWidth + gap;
  };

  // Optional auto-slide: slow, smooth rAF glide advancing 1 book every interval (e.g. 3000ms) and looping endlessly
  useEffect(() => {
    if (!autoSlideIntervalMs || autoSlideIntervalMs <= 0 || books.length <= 1) return;
    if (isHovering || isDragging || pauseAutoSlide) {
      cancelSmoothAnim();
      return;
    }

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const el = scrollerRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (maxScroll <= 8) return;

      if (el.scrollLeft >= maxScroll - 14) {
        animateScrollTo(0, 1200);
        return;
      }

      const cards = Array.from(el.children) as HTMLElement[];
      if (cards.length <= 1) return;
      const baseOffset = cards[0].offsetLeft;
      const currentLeft = el.scrollLeft + baseOffset;

      // Advance smoothly to the exact next book card
      const nextCard = cards.find((card) => card.offsetLeft > currentLeft + 12);
      if (!nextCard) {
        animateScrollTo(0, 1200);
      } else {
        const targetLeft = Math.min(maxScroll, Math.max(0, nextCard.offsetLeft - baseOffset));
        animateScrollTo(targetLeft, 950);
      }
    }, autoSlideIntervalMs);

    return () => {
      window.clearInterval(timer);
      cancelSmoothAnim();
    };
  }, [autoSlideIntervalMs, books.length, isHovering, isDragging, pauseAutoSlide, autoSlideResetNonce]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    cancelSmoothAnim();
    const step = autoSlideIntervalMs
      ? getSingleCardStep()
      : Math.max(380, Math.floor(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
    setAutoSlideResetNonce((n) => n + 1);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    cancelSmoothAnim();
    dragStateRef.current = {
      isDown: true,
      startX: e.pageX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    const el = scrollerRef.current;
    if (!st.isDown || !el) return;
    const dx = e.pageX - st.startX;
    if (Math.abs(dx) > 6) {
      st.moved = true;
    }
    if (st.moved) {
      e.preventDefault();
      el.scrollLeft = st.startScrollLeft - dx * 1.15;
    }
  };

  const endMouseDrag = () => {
    if (!dragStateRef.current.isDown) return;
    dragStateRef.current.isDown = false;
    setIsDragging(false);
    setAutoSlideResetNonce((n) => n + 1);
    setTimeout(() => {
      dragStateRef.current.moved = false;
    }, 40);
  };

  const showLeftBtn = alwaysShowArrows ? books.length > 0 : canScrollLeft;
  const showRightBtn = alwaysShowArrows ? books.length > 0 : canScrollRight;

  return (
    <section
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => {
        setIsHovering(false);
        endMouseDrag();
      }}
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
            {title}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {alwaysShowArrows && books.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollByAmount(-1)}
                disabled={!canScrollLeft}
                aria-label="เลื่อนซ้าย"
                className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 shadow-xs flex items-center justify-center hover:bg-[#1565c0] hover:text-white hover:border-[#1565c0] disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-800 disabled:hover:text-slate-700 dark:disabled:hover:text-slate-100 disabled:hover:border-slate-200 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollByAmount(1)}
                disabled={!canScrollRight}
                aria-label="เลื่อนขวา"
                className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 shadow-xs flex items-center justify-center hover:bg-[#1565c0] hover:text-white hover:border-[#1565c0] disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-800 disabled:hover:text-slate-700 dark:disabled:hover:text-slate-100 disabled:hover:border-slate-200 disabled:cursor-not-allowed transition cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1565c0] hover:bg-[#0f4c94] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{viewAllLabel}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {books.length === 0 ? (
        <div className="py-12 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative group/slider">
            {/* Subtle Left Edge Fade + Arrow */}
            {showLeftBtn && (
              <>
                {canScrollLeft && (
                  <div className="hidden sm:block pointer-events-none absolute left-0 top-0 bottom-4 w-12 bg-gradient-to-r from-[#f8fafc] dark:from-slate-950 to-transparent z-10" />
                )}
                <button
                  type="button"
                  onClick={() => scrollByAmount(-1)}
                  disabled={alwaysShowArrows && !canScrollLeft}
                  aria-label="เลื่อนซ้าย"
                  className={`${
                    alwaysShowArrows ? 'flex' : 'hidden sm:flex'
                  } absolute -left-2 sm:-left-3.5 top-[36%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 shadow-lg items-center justify-center hover:bg-[#1565c0] hover:text-white hover:border-[#1565c0] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer`}
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              </>
            )}

            <div
              ref={scrollerRef}
              onScroll={syncScrollMetrics}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={endMouseDrag}
              onMouseLeave={endMouseDrag}
              className={`flex gap-5 overflow-x-auto pb-3 pt-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                isDragging ? 'cursor-grabbing select-none' : 'scroll-smooth snap-x snap-mandatory cursor-grab'
              }`}
            >
              {books.map((book, idx) => (
                <button
                  key={`${book.id || 'bk'}_${idx}`}
                  type="button"
                  onClick={() => {
                    if (dragStateRef.current.moved) return;
                    onInspectBook(book);
                  }}
                  className="w-[154px] sm:w-[172px] lg:w-[186px] shrink-0 snap-start text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1565c0] rounded-xl"
                >
                  <div className="aspect-[2/3] w-full rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shadow-[0_6px_18px_rgba(15,23,42,0.10)] group-hover:shadow-[0_14px_28px_rgba(15,23,42,0.18)] transition-all duration-200 group-hover:-translate-y-1.5">
                    <BookCoverArtwork book={book} />
                  </div>
                  <div className="mt-2.5 space-y-0.5 px-0.5">
                    <h3 className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 group-hover:text-[#1565c0] dark:group-hover:text-sky-400 transition-colors">
                      {book.title || 'ไม่ระบุชื่อเรื่อง'}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {book.author || '-'}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {/* Subtle Right Edge Fade + Arrow */}
            {showRightBtn && (
              <>
                {canScrollRight && (
                  <div className="hidden sm:block pointer-events-none absolute right-0 top-0 bottom-4 w-12 bg-gradient-to-l from-[#f8fafc] dark:from-slate-950 to-transparent z-10" />
                )}
                <button
                  type="button"
                  onClick={() => scrollByAmount(1)}
                  disabled={alwaysShowArrows && !canScrollRight}
                  aria-label="เลื่อนขวา"
                  className={`${
                    alwaysShowArrows ? 'flex' : 'hidden sm:flex'
                  } absolute -right-2 sm:-right-3.5 top-[36%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 shadow-lg items-center justify-center hover:bg-[#1565c0] hover:text-white hover:border-[#1565c0] disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer`}
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Slim Horizontal Scroll Progress Track */}
          {(canScrollLeft || canScrollRight) && (
            <div className="w-full h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1565c0] dark:bg-sky-400 transition-transform duration-150"
                style={{
                  width: '28%',
                  transform: `translateX(${scrollProgress * 257}%)`,
                }}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
};

interface BookCoverGalleryModalProps {
  open: boolean;
  title: string;
  books: any[];
  isEn: boolean;
  onClose: () => void;
  onInspectBook: (book: any) => void;
}

const GALLERY_ITEMS_PER_PAGE = 50;

const BookCoverGalleryModal: React.FC<BookCoverGalleryModalProps> = ({
  open,
  title,
  books,
  isEn,
  onClose,
  onInspectBook,
}) => {
  const [page, setPage] = useState(1);
  const bodyRef = useRef<HTMLDivElement>(null);

  const totalPages = Math.max(1, Math.ceil(books.length / GALLERY_ITEMS_PER_PAGE));

  useEffect(() => {
    if (open) {
      setPage(1);
    }
  }, [open, title]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const startIndex = (page - 1) * GALLERY_ITEMS_PER_PAGE;
  const pageBooks = books.slice(startIndex, startIndex + GALLERY_ITEMS_PER_PAGE);
  const displayFrom = books.length === 0 ? 0 : startIndex + 1;
  const displayTo = Math.min(books.length, startIndex + pageBooks.length);

  const goToPage = (nextPage: number) => {
    const clamped = Math.min(totalPages, Math.max(1, nextPage));
    setPage(clamped);
    if (bodyRef.current) {
      bodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[45] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
    >
      <div className="w-full max-w-6xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-[28px] shadow-[0_24px_64px_rgba(15,23,42,0.32)] border border-slate-200/80 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 px-6 sm:px-8 py-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {isEn
                ? `Showing ${displayFrom.toLocaleString()}–${displayTo.toLocaleString()} of ${books.length.toLocaleString()} titles · 50 per page`
                : `แสดงรายการที่ ${displayFrom.toLocaleString()}–${displayTo.toLocaleString()} จากทั้งหมด ${books.length.toLocaleString()} รายการ · หน้าละ 50 รายการ`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'ปิดหน้าต่าง'}
            className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable 5-Column Book Cover Grid */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
          {pageBooks.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              {isEn ? 'No books available in this list.' : 'ยังไม่มีรายการหนังสือในหมวดนี้'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-5 gap-y-7">
              {pageBooks.map((book, idx) => (
                <button
                  key={`gal_${book.id || 'bk'}_${startIndex + idx}`}
                  type="button"
                  onClick={() => onInspectBook(book)}
                  className="group flex flex-col items-center text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1565c0] rounded-2xl"
                >
                  <div className="w-full aspect-[4/4.6] rounded-[20px] bg-white dark:bg-slate-800/95 border border-slate-100 dark:border-slate-700/80 shadow-[0_6px_22px_rgba(15,23,42,0.08)] group-hover:shadow-[0_14px_30px_rgba(15,23,42,0.16)] group-hover:-translate-y-1 transition-all duration-200 p-4 flex items-center justify-center">
                    <div className="w-[76%] h-[88%] rounded-[4px] overflow-hidden bg-slate-100 dark:bg-slate-700 shadow-[0_6px_14px_rgba(15,23,42,0.18)]">
                      <BookCoverArtwork book={book} />
                    </div>
                  </div>
                  <h3 className="mt-2.5 text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 px-1 group-hover:text-[#1565c0] dark:group-hover:text-sky-400 transition-colors">
                    {book.title || 'ไม่ระบุชื่อเรื่อง'}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 px-1">
                    {book.author || '-'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer with Prev / Next Buttons (50 items per page) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 sm:px-8 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/95 shrink-0">
          <div className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 tabular-nums">
            {isEn
              ? `Page ${page.toLocaleString()} of ${totalPages.toLocaleString()}`
              : `หน้า ${page.toLocaleString()} / ${totalPages.toLocaleString()}`}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => goToPage(page - 1)}
              disabled={page <= 1}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-[#1565c0] hover:text-white hover:border-[#1565c0] disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-800 disabled:hover:text-slate-700 dark:disabled:hover:text-slate-200 disabled:hover:border-slate-200 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{isEn ? 'Prev' : 'Prev / ก่อนหน้า'}</span>
            </button>

            <button
              type="button"
              onClick={() => goToPage(page + 1)}
              disabled={page >= totalPages}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1565c0] hover:bg-[#0f4c94] text-white text-xs sm:text-sm font-bold shadow-xs disabled:opacity-40 disabled:hover:bg-[#1565c0] disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'ถัดไป / Next'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const OpacHomeShowcase: React.FC<OpacHomeShowcaseProps> = ({
  books,
  categories,
  recommendedIds,
  publishedArticles,
  opacConfig,
  librarySettings,
  resolvedAccent,
  uiLang,
  publicOpacMode,
  onInspectBook,
  onOpenArticle,
  onNavigateOpacSearch,
  onSelectSubItemId,
}) => {
  const isEn = uiLang === 'en';

  // Hero Search State & Modals
  const [heroQuery, setHeroQuery] = useState('');
  const [heroScope, setHeroScope] = useState<OpacSettingsConfig['defaultSearchScope']>(
    opacConfig.defaultSearchScope || 'all'
  );
  useEffect(() => {
    if (opacConfig.defaultSearchScope) {
      setHeroScope(opacConfig.defaultSearchScope);
    }
  }, [opacConfig.defaultSearchScope]);
  const [showAlphaModal, setShowAlphaModal] = useState(false);
  const [showAdvancedModal, setShowAdvancedModal] = useState(false);
  const [galleryModalState, setGalleryModalState] = useState<{
    open: boolean;
    title: string;
    books: any[];
  }>({ open: false, title: '', books: [] });

  // Analytics & Monthly Popular Books State
  const defaultMonths = useMemo(() => getRecentMonths(12), []);
  const [selectedPopularMonth, setSelectedPopularMonth] = useState<string>(defaultMonths[0]);
  const [availableMonths, setAvailableMonths] = useState<string[]>(defaultMonths);
  const [analyticsData, setAnalyticsData] = useState<AnalyticsMonthPayload | null>(null);
  const [isLoadingMonthly, setIsLoadingMonthly] = useState(false);

  // Scroll-to-top visibility
  const [showBackToTop, setShowBackToTop] = useState(false);

  // Refs for Popular Shelf & Top Categories horizontal sliders
  const popularShelfRef = useRef<HTMLDivElement>(null);
  const topCatScrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 420);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    const cacheKey = selectedPopularMonth || 'default';
    const cached = homeAnalyticsClientCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < HOME_ANALYTICS_CLIENT_TTL_MS) {
      setAnalyticsData(cached.payload);
      if (Array.isArray(cached.payload.availableMonths) && cached.payload.availableMonths.length > 0) {
        const merged = Array.from(new Set([...cached.payload.availableMonths, ...defaultMonths])).sort((a, b) =>
          b.localeCompare(a)
        );
        setAvailableMonths(merged);
      }
      setIsLoadingMonthly(false);
      return;
    }

    setIsLoadingMonthly(true);
    const qs = selectedPopularMonth ? `?month=${encodeURIComponent(selectedPopularMonth)}` : '';
    fetch(`/api/auth/admin/opac-analytics${qs}`, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const payload: AnalyticsMonthPayload = json.data || json;
        homeAnalyticsClientCache.set(cacheKey, { ts: Date.now(), payload });
        setAnalyticsData(payload);
        if (Array.isArray(payload.availableMonths) && payload.availableMonths.length > 0) {
          const merged = Array.from(new Set([...payload.availableMonths, ...defaultMonths])).sort((a, b) =>
            b.localeCompare(a)
          );
          setAvailableMonths(merged);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingMonthly(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPopularMonth, defaultMonths]);

  // Fast book lookup map for resolving analytics entries to full live catalog records
  const bookLookup = useMemo(() => {
    const byId = new Map<string, any>();
    const byTitle = new Map<string, any>();
    for (const b of books) {
      if (b?.id) byId.set(String(b.id), b);
      const t = String(b?.title || '').trim().toLowerCase();
      if (t && !byTitle.has(t)) byTitle.set(t, b);
    }
    return { byId, byTitle };
  }, [books]);

  // 1. หนังสือใหม่ (New Arrivals — respects opacConfig.newArrivalsDays window when enough dated titles exist)
  const allNewArrivalBooks = useMemo(() => {
    const sorted = [...books].sort((a, b) => {
      const dA = String(a.created_at || a.date_added || '');
      const dB = String(b.created_at || b.date_added || '');
      if (dA !== dB) return dB.localeCompare(dA);
      return String(b.accession_no || b.id || '').localeCompare(String(a.accession_no || a.id || ''));
    });
    const daysWindow = Math.max(1, Number(opacConfig.newArrivalsDays || 30));
    const cutoffMs = Date.now() - daysWindow * 24 * 60 * 60 * 1000;
    const withinWindow = sorted.filter((b) => {
      const rawDate = b.created_at || b.date_added;
      if (!rawDate) return false;
      const ms = Date.parse(String(rawDate));
      return Number.isFinite(ms) && ms >= cutoffMs;
    });
    return withinWindow.length >= 4 ? withinWindow : sorted;
  }, [books, opacConfig.newArrivalsDays]);

  const newArrivalBooks = useMemo(() => allNewArrivalBooks.slice(0, 24), [allNewArrivalBooks]);

  // 2. หนังสือแนะนำให้อ่าน (Recommended Books — full list for gallery + carousel subset)
  const allRecommendedBooks = useMemo(() => {
    const recSet = new Set(recommendedIds.map(String));
    const flagged = books.filter((b) => Boolean(b.is_recommended) || recSet.has(String(b.id)));
    if (flagged.length >= 6) return flagged;
    const seen = new Set(flagged.map((b) => String(b.id)));
    const extras = books.filter((b) => !seen.has(String(b.id)) && getValidCoverUrl(b) !== '');
    const rest = books.filter((b) => !seen.has(String(b.id)) && getValidCoverUrl(b) === '');
    return [...flagged, ...extras, ...rest];
  }, [books, recommendedIds]);

  const recommendedBooks = useMemo(() => allRecommendedBooks.slice(0, 24), [allRecommendedBooks]);

  // 3. เปิดดูมากที่สุด (Most Viewed — full ranked list for gallery + carousel subset)
  const allMostViewedBooks = useMemo(() => {
    const scoreMap = new Map<string, { book: any; score: number }>();

    if (Array.isArray(analyticsData?.topSearchedBooks)) {
      for (const item of analyticsData.topSearchedBooks) {
        const matched =
          bookLookup.byId.get(String(item.bookId)) ||
          bookLookup.byTitle.get(String(item.title || '').trim().toLowerCase()) || {
            id: item.bookId,
            title: item.title,
            author: item.author,
            category: item.category,
            call_number: item.callNumber,
            cover_image: item.coverImage,
          };
        const key = String(matched.id || item.title);
        const s = Number(item.viewCount || 0) * 3 + Number(item.totalScore || 0);
        const prev = scoreMap.get(key);
        scoreMap.set(key, { book: matched, score: (prev?.score || 0) + s });
      }
    }

    try {
      const localRaw = JSON.parse(localStorage.getItem(BIB_VIEWS_KEY) || '{}');
      if (localRaw && typeof localRaw === 'object') {
        for (const [k, val] of Object.entries<any>(localRaw)) {
          const views = typeof val === 'number' ? val : Number(val?.views || 0);
          if (views <= 0) continue;
          const matched =
            bookLookup.byId.get(String(val?.id || k)) ||
            bookLookup.byTitle.get(String(val?.title || '').trim().toLowerCase());
          if (!matched) continue;
          const key = String(matched.id);
          const prev = scoreMap.get(key);
          scoreMap.set(key, { book: matched, score: (prev?.score || 0) + views * 4 });
        }
      }
    } catch {}

    const ranked = Array.from(scoreMap.values())
      .sort((a, b) => b.score - a.score)
      .map((x) => x.book);

    const seen = new Set(ranked.map((b) => String(b.id)));
    const coverFirst = books.filter((b) => !seen.has(String(b.id)) && getValidCoverUrl(b) !== '');
    const remaining = books.filter((b) => !seen.has(String(b.id)) && getValidCoverUrl(b) === '');
    return [...ranked, ...coverFirst, ...remaining];
  }, [analyticsData, bookLookup, books]);

  const mostViewedBooks = useMemo(() => allMostViewedBooks.slice(0, 24), [allMostViewedBooks]);

  // 4. หนังสือยอดนิยมประจำเดือน (Monthly Popular Books — 20 Ranked Shelf)
  const popularMonthlyBooks = useMemo(() => {
    const picked: Array<{ book: any; borrowCount: number }> = [];
    const seen = new Set<string>();

    if (Array.isArray(analyticsData?.monthlyTopBorrowedBooks)) {
      for (const item of analyticsData.monthlyTopBorrowedBooks) {
        const matched =
          bookLookup.byId.get(String(item.bookId)) ||
          bookLookup.byTitle.get(String(item.title || '').trim().toLowerCase()) || {
            id: item.bookId,
            title: item.title,
            author: item.author,
            category: item.category,
            call_number: item.callNumber,
            cover_image: item.coverImage,
          };
        const key = String(matched.id || item.title);
        if (seen.has(key)) continue;
        seen.add(key);
        picked.push({ book: matched, borrowCount: Number(item.borrowCount || 0) });
      }
    }

    if (picked.length < 20) {
      const pool = [...mostViewedBooks, ...recommendedBooks, ...books];
      for (const b of pool) {
        if (picked.length >= 20) break;
        const key = String(b.id || b.title);
        if (seen.has(key)) continue;
        seen.add(key);
        picked.push({ book: b, borrowCount: 0 });
      }
    }

    return picked.slice(0, 20);
  }, [analyticsData, bookLookup, mostViewedBooks, recommendedBooks, books]);

  const openBookGallery = (galleryTitle: string, list: any[]) => {
    setGalleryModalState({
      open: true,
      title: galleryTitle,
      books: list,
    });
  };

  // 5. Top Categories Book — Ranked by Most Borrowed Categories (with catalog fallback only if < 6 borrowed categories exist)
  const topCategoryItems = useMemo(() => {
    // Build catalog map for cover lookup and book counts per category
    const catalogMap = new Map<string, { name: string; bookCount: number; sampleBook: any | null }>();
    for (const b of books) {
      const rawCat = String(b.storage_location || b.category || '').trim();
      const catName = rawCat && rawCat !== '-' ? rawCat : isEn ? 'General Collection' : 'ทั่วไป';
      const existing = catalogMap.get(catName);
      const hasCover = getValidCoverUrl(b) !== '';
      if (!existing) {
        catalogMap.set(catName, { name: catName, bookCount: 1, sampleBook: b });
      } else {
        existing.bookCount += 1;
        if (hasCover && (!existing.sampleBook || !getValidCoverUrl(existing.sampleBook))) {
          existing.sampleBook = b;
        }
      }
    }

    const result: Array<{
      name: string;
      borrowCount: number;
      bookCount: number;
      sampleBook: any | null;
    }> = [];
    const seen = new Set<string>();

    // Primary source: Categories with the highest number of borrows from circulation history
    if (Array.isArray(analyticsData?.topBorrowedCategories) && analyticsData.topBorrowedCategories.length > 0) {
      for (const item of analyticsData.topBorrowedCategories) {
        const catName = String(item.category || '').trim();
        if (!catName || seen.has(catName)) continue;
        seen.add(catName);
        const catCatalog = catalogMap.get(catName);
        const sampleFromId = item.sampleBookId ? bookLookup.byId.get(String(item.sampleBookId)) : null;
        const sampleBook =
          (sampleFromId && getValidCoverUrl(sampleFromId) ? sampleFromId : null) ||
          (catCatalog?.sampleBook && getValidCoverUrl(catCatalog.sampleBook) ? catCatalog.sampleBook : null) ||
          (item.sampleCoverImage
            ? { id: item.sampleBookId || catName, title: catName, cover_image: item.sampleCoverImage }
            : sampleFromId || catCatalog?.sampleBook || null);
        result.push({
          name: catName,
          borrowCount: Number(item.borrowCount || 0),
          bookCount: catCatalog?.bookCount || Number(item.bookCount || 0),
          sampleBook,
        });
      }
    }

    // Only pad if fewer than 6 categories have recorded borrows so the shelf remains visually balanced
    if (result.length < 6) {
      const sortedFallback = Array.from(catalogMap.values()).sort((a, b) => b.bookCount - a.bookCount);
      for (const fc of sortedFallback) {
        if (result.length >= 12) break;
        if (seen.has(fc.name)) continue;
        seen.add(fc.name);
        result.push({
          name: fc.name,
          borrowCount: 0,
          bookCount: fc.bookCount,
          sampleBook: fc.sampleBook,
        });
      }
    }

    if (result.length === 0 && categories.length > 0) {
      for (const c of categories.slice(0, 12)) {
        result.push({ name: c.name, borrowCount: 0, bookCount: 0, sampleBook: null });
      }
    }

    return result.slice(0, 12);
  }, [analyticsData?.topBorrowedCategories, books, bookLookup.byId, categories, isEn]);

  const scopeOptions: Array<{ value: OpacSettingsConfig['defaultSearchScope']; label: string }> = isEn
    ? [
        { value: 'all', label: 'Keyword' },
        { value: 'title', label: 'Title' },
        { value: 'author', label: 'Author' },
        { value: 'isbn', label: 'ISBN' },
        { value: 'call_number', label: 'Call No.' },
        { value: 'subject', label: 'Subject' },
      ]
    : [
        { value: 'all', label: 'Keyword' },
        { value: 'title', label: 'ชื่อเรื่อง' },
        { value: 'author', label: 'ผู้แต่ง' },
        { value: 'isbn', label: 'ISBN' },
        { value: 'call_number', label: 'เลขเรียก' },
        { value: 'subject', label: 'หัวเรื่อง' },
      ];

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigateOpacSearch({
      query: heroQuery.trim(),
      scope: heroScope,
      segment: 'all',
    });
  };

  const scrollContainer = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    const step = Math.max(320, Math.floor(el.clientWidth * 0.75));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <div className="w-full space-y-14 pb-12">
      {/* =====================================================================
          1. FULL-WIDTH HERO SEARCH BANNER (100% Edge-to-Edge, No Side Gaps, No Outer Rounded)
      ===================================================================== */}
      <section className="relative w-full overflow-hidden min-h-[380px] sm:min-h-[440px] lg:min-h-[480px] flex items-center justify-center px-4 sm:px-6 lg:px-8 py-14 border-b border-slate-200/70 dark:border-slate-800">
        {/* Background illustration */}
        <img
          src={opacConfig.homeSearchBannerBgUrl || heroCloudsBg}
          alt={librarySettings.libraryNameTh || 'IAB IQRA Library'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
        />
        {/* Subtle atmospheric overlay for balanced light/dark contrast */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-200/30 via-sky-100/15 to-slate-200/35 dark:from-slate-950/75 dark:via-slate-900/70 dark:to-slate-950/85 pointer-events-none" />

        {/* Back-office quick shortcuts (only when signed into back-office) */}
        {!publicOpacMode && (
          <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectSubItemId('home_attendance')}
              className="px-3.5 py-2 rounded-xl bg-white/90 dark:bg-slate-900/90 hover:bg-white text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 font-semibold text-xs flex items-center gap-1.5 shadow-sm backdrop-blur-sm transition cursor-pointer whitespace-nowrap"
            >
              <UserCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>{isEn ? 'Attendance' : 'บันทึกเข้าใช้ห้องสมุด'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectSubItemId('home_computer')}
              className="px-3.5 py-2 rounded-xl bg-white/90 dark:bg-slate-900/90 hover:bg-white text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 font-semibold text-xs flex items-center gap-1.5 shadow-sm backdrop-blur-sm transition cursor-pointer whitespace-nowrap"
            >
              <Monitor className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{isEn ? 'Computer Log' : 'ลงชื่อใช้คอมพิวเตอร์'}</span>
            </button>
          </div>
        )}

        {/* Full max-w Frosted Glass Search Card */}
        <div className="relative z-10 w-full max-w-7xl mx-auto rounded-[28px] bg-slate-500/35 dark:bg-slate-900/75 backdrop-blur-md border border-white/45 dark:border-slate-700/80 shadow-[0_20px_50px_rgba(15,23,42,0.18)] px-5 sm:px-10 lg:px-14 py-9 sm:py-12 text-center space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white drop-shadow-[0_2px_8px_rgba(15,23,42,0.28)]">
              {isEn ? 'Search Library Catalog' : 'สืบค้นหนังสือ'}
            </h1>
            {opacConfig.opacWelcomeBanner && (
              <p className="text-xs sm:text-sm text-white/90 drop-shadow-[0_1px_4px_rgba(15,23,42,0.25)] max-w-3xl mx-auto line-clamp-1">
                {opacConfig.opacWelcomeBanner}
              </p>
            )}
          </div>

          {/* Pill Search Bar */}
          {opacConfig.showSearchBar !== false && (
            <>
              <form
                onSubmit={handleHeroSubmit}
                className="w-full flex items-center gap-2 bg-white dark:bg-slate-950 rounded-full p-1.5 sm:p-2 shadow-[0_10px_28px_rgba(15,23,42,0.14)] border border-white/80 dark:border-slate-800"
              >
                <div className="relative shrink-0">
                  <select
                    value={heroScope}
                    onChange={(e) => setHeroScope(e.target.value as OpacSettingsConfig['defaultSearchScope'])}
                    aria-label={isEn ? 'Search field' : 'ขอบเขตการสืบค้น'}
                    className="appearance-none bg-slate-100/95 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm rounded-full pl-4 pr-8 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#143269] transition cursor-pointer"
                  >
                    {scopeOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <input
                  type="text"
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  placeholder={isEn ? 'Search books, authors, ISBN, call number...' : 'สืบค้น...'}
                  className="flex-1 min-w-0 bg-transparent px-2 sm:px-3 py-2 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />

                <button
                  type="submit"
                  aria-label={isEn ? 'Search' : 'ค้นหา'}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[#13326b] hover:bg-[#0c234d] text-white flex items-center justify-center shrink-0 shadow-md transition-transform duration-150 active:scale-95 cursor-pointer"
                >
                  <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </form>

              {/* Secondary Inline Action Links -> Open Alphabetic & Advanced Modals */}
              <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-xs sm:text-sm font-semibold text-white">
                <button
                  type="button"
                  onClick={() => setShowAlphaModal(true)}
                  className="inline-flex items-center gap-2 hover:text-sky-100 transition-colors cursor-pointer drop-shadow-[0_1px_4px_rgba(15,23,42,0.3)]"
                >
                  <span className="font-serif text-base leading-none font-bold">T</span>
                  <span>{isEn ? 'Alphabetic Search' : 'การสืบค้นตามลำดับตัวอักษร'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdvancedModal(true)}
                  className="inline-flex items-center gap-2 hover:text-sky-100 transition-colors cursor-pointer drop-shadow-[0_1px_4px_rgba(15,23,42,0.3)]"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>{isEn ? 'Advanced Search' : 'การสืบค้นขั้นสูง'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          2. หนังสือใหม่ (Horizontal Book Cover Carousel — Smooth Auto-slide 1 book / 3s)
      ===================================================================== */}
      {opacConfig.showNewArrivals !== false && (
        <BookCarouselRow
          title={isEn ? 'New Arrivals' : 'หนังสือใหม่'}
          subtitle={
            isEn
              ? `Freshly cataloged titles (last ${opacConfig.newArrivalsDays || 30} days).`
              : `หนังสือออกใหม่ย้อนหลัง ${opacConfig.newArrivalsDays || 30} วัน ลองอ่านกันหรือยัง?`
          }
          books={newArrivalBooks}
          viewAllLabel={isEn ? 'View All' : 'ดูทั้งหมด'}
          onViewAll={() => openBookGallery(isEn ? 'New Arrivals' : 'หนังสือใหม่', allNewArrivalBooks)}
          onInspectBook={onInspectBook}
          emptyText={isEn ? 'No new arrivals available yet.' : 'ยังไม่มีรายการหนังสือใหม่ในขณะนี้'}
          autoSlideIntervalMs={3000}
          pauseAutoSlide={galleryModalState.open || showAlphaModal || showAdvancedModal}
        />
      )}

      {/* =====================================================================
          3. หนังสือยอดนิยม — Full-Width Ranked Bookshelf Carousel (Top 20)
      ===================================================================== */}
      {opacConfig.showPopularBooks !== false && (
      <section className="w-full bg-[#efedf8] dark:bg-slate-900/90 border-y border-indigo-100/90 dark:border-slate-800 py-9 sm:py-11">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
                {isEn ? 'Most Popular Books' : 'หนังสือยอดนิยม'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {isEn
                  ? 'Top 20 borrowed titles ranked on our monthly reading shelf.'
                  : 'หนังสือยอดนิยม 20 อันดับที่มีผู้ยืมอ่านมากที่สุด ลองอ่านกันหรือยัง?'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <span>{isEn ? 'Month' : 'ประจำเดือน'}</span>
                <div className="relative">
                  <select
                    value={selectedPopularMonth}
                    onChange={(e) => setSelectedPopularMonth(e.target.value)}
                    aria-label={isEn ? 'Select month' : 'เลือกประจำเดือน'}
                    className="appearance-none bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl pl-4 pr-10 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 shadow-2xs focus:outline-none focus:ring-2 focus:ring-violet-500 cursor-pointer"
                  >
                    {availableMonths.map((ym) => (
                      <option key={ym} value={ym}>
                        {formatShortMonthOnly(ym, isEn)} ({formatMonthLabel(ym, isEn)})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </label>
            </div>
          </div>

          {/* Ranked Bookshelf Slider (Top 20) */}
          <div className="relative px-2 sm:px-8">
            <button
              type="button"
              onClick={() => scrollContainer(popularShelfRef, -1)}
              aria-label="เลื่อนชั้นหนังสือซ้าย"
              className="flex absolute left-0 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full items-center justify-center text-violet-500 hover:text-violet-700 dark:text-violet-400 dark:hover:text-violet-200 bg-white/75 dark:bg-slate-800/80 sm:bg-transparent hover:bg-white/90 dark:hover:bg-slate-800/90 shadow-sm sm:shadow-none transition cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.5]" />
            </button>

            <div className="relative">
              <div
                ref={popularShelfRef}
                className={`flex items-end gap-7 sm:gap-9 overflow-x-auto scroll-smooth snap-x snap-mandatory px-5 pt-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-opacity duration-200 ${
                  isLoadingMonthly ? 'opacity-60' : 'opacity-100'
                }`}
              >
                {popularMonthlyBooks.map((entry, idx) => {
                  const rank = idx + 1;
                  const book = entry.book;
                  const isTwoDigit = rank >= 10;
                  return (
                    <button
                      key={`pop_${book.id || idx}_${selectedPopularMonth}`}
                      type="button"
                      onClick={() => onInspectBook(book)}
                      className="relative w-[156px] sm:w-[178px] shrink-0 snap-start group cursor-pointer text-left focus-visible:outline-none"
                      title={`${rank}. ${book.title || ''}`}
                    >
                      <div className="relative aspect-[2/3] w-full rounded-sm overflow-visible">
                        <div className="w-full h-full rounded-sm overflow-hidden bg-white dark:bg-slate-800 shadow-[0_8px_20px_rgba(15,23,42,0.16)] group-hover:shadow-[0_14px_28px_rgba(15,23,42,0.24)] transition-transform duration-200 group-hover:-translate-y-1.5">
                          <BookCoverArtwork book={book} />
                        </div>

                        <span
                          aria-hidden="true"
                          className={`absolute -bottom-2 z-10 font-black leading-none select-none tabular-nums tracking-tighter text-[#7c3aed] dark:text-violet-400 pointer-events-none ${
                            isTwoDigit
                              ? '-left-3 text-[50px] sm:text-[56px]'
                              : '-left-4 text-6xl sm:text-[68px]'
                          }`}
                          style={{
                            WebkitTextStroke: '3px #ffffff',
                            paintOrder: 'stroke fill',
                            textShadow: '0 4px 12px rgba(124, 58, 237, 0.22)',
                          }}
                        >
                          {rank}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* White Floating Bookshelf Ledge */}
              <div className="w-full h-3.5 rounded-sm bg-white dark:bg-slate-800 shadow-[0_8px_18px_rgba(15,23,42,0.14)] border-t border-white dark:border-slate-700/70" />

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                <span>
                  {isEn
                    ? `Showing top ${popularMonthlyBooks.length} popular titles for ${formatMonthLabel(selectedPopularMonth, true)}`
                    : `แสดงอันดับหนังสือยอดนิยม ${popularMonthlyBooks.length} อันดับ ประจำเดือน${formatMonthLabel(selectedPopularMonth, false)} · คลิกที่ปกเพื่อดูรายละเอียดและยืม/จอง`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    openBookGallery(
                      isEn ? 'All Library Resources (OPAC)' : 'รายการหนังสือทั้งหมดใน OPAC',
                      allNewArrivalBooks
                    )
                  }
                  className="font-bold text-[#7c3aed] dark:text-violet-400 hover:underline cursor-pointer"
                >
                  {isEn ? 'Browse full catalog →' : 'ดูรายการทั้งหมดใน OPAC →'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => scrollContainer(popularShelfRef, 1)}
              aria-label="เลื่อนชั้นหนังสือขวา"
              className="flex absolute right-0 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full items-center justify-center text-violet-600 hover:text-violet-800 dark:text-violet-400 dark:hover:text-violet-200 bg-white/75 dark:bg-slate-800/80 sm:bg-transparent hover:bg-white/90 dark:hover:bg-slate-800/90 shadow-sm sm:shadow-none transition cursor-pointer"
            >
              <ChevronRight className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </section>
      )}

      {/* =====================================================================
          4. หนังสือแนะนำให้อ่าน (Horizontal Book Cover Carousel — With Prominent Arrows)
      ===================================================================== */}
      {opacConfig.showRecommendedBooks !== false && (
        <BookCarouselRow
          title={isEn ? 'Recommended Reading' : 'หนังสือแนะนำให้อ่าน'}
          subtitle={
            isEn
              ? 'Curated librarian picks selected for readers this term.'
              : 'หนังสือแนะนำให้อ่าน คัดสรรโดยบรรณารักษ์ ลองอ่านกันหรือยัง?'
          }
          books={recommendedBooks}
          viewAllLabel={isEn ? 'View All' : 'ดูทั้งหมด'}
          onViewAll={() =>
            openBookGallery(isEn ? 'Recommended Reading' : 'หนังสือแนะนำให้อ่าน', allRecommendedBooks)
          }
          onInspectBook={onInspectBook}
          emptyText={isEn ? 'No recommended books yet.' : 'ยังไม่มีรายการหนังสือแนะนำในขณะนี้'}
          alwaysShowArrows
        />
      )}

      {/* =====================================================================
          5. เปิดดูมากที่สุด (Horizontal Book Cover Carousel)
      ===================================================================== */}
      <BookCarouselRow
        title={isEn ? 'Most Viewed' : 'เปิดดูมากที่สุด'}
        subtitle={
          isEn
            ? 'Titles receiving the highest reader interest across the catalog.'
            : 'หนังสือเปิดดูมากที่สุด ลองอ่านกันหรือยัง?'
        }
        books={mostViewedBooks}
        viewAllLabel={isEn ? 'View All' : 'ดูทั้งหมด'}
        onViewAll={() => openBookGallery(isEn ? 'Most Viewed' : 'เปิดดูมากที่สุด', allMostViewedBooks)}
        onInspectBook={onInspectBook}
        emptyText={isEn ? 'No viewed books recorded yet.' : 'ยังไม่มีสถิติการเปิดดูหนังสือในขณะนี้'}
      />

      {/* =====================================================================
          6. Top Categories Book — Full-Width Framed Circular Medallion Carousel
      ===================================================================== */}
      <section className="w-full bg-[#cfe0e8] dark:bg-slate-900/95 py-12 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="relative border-[1.5px] border-[#1d5b79] dark:border-sky-700/80 rounded-[26px] px-5 sm:px-10 pt-11 pb-9">
            <h2 className="absolute -top-5 left-1/2 -translate-x-1/2 bg-[#cfe0e8] dark:bg-slate-900 px-5 sm:px-7 text-xl sm:text-[26px] font-extrabold tracking-tight text-[#0c2d48] dark:text-sky-100 whitespace-nowrap">
              Top Categories Book
            </h2>

            <button
              type="button"
              onClick={() => scrollContainer(topCatScrollerRef, -1)}
              aria-label="หมวดหมู่ก่อนหน้า"
              className="hidden sm:flex absolute -left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#4c849d] hover:bg-[#1d5b79] text-white shadow-md items-center justify-center transition cursor-pointer border-2 border-[#cfe0e8] dark:border-slate-900"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div
              ref={topCatScrollerRef}
              className="flex gap-6 sm:gap-8 overflow-x-auto scroll-smooth snap-x snap-mandatory py-2 px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {topCategoryItems.map((cat, idx) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => onNavigateOpacSearch({ category: cat.name })}
                  className="w-[164px] sm:w-[184px] shrink-0 snap-start flex flex-col items-center group cursor-pointer focus-visible:outline-none"
                >
                  <div className="relative w-[156px] h-[156px] sm:w-[172px] sm:h-[172px] rounded-full bg-white dark:bg-slate-800 shadow-[0_6px_20px_rgba(12,45,72,0.08)] flex items-center justify-center transition-transform duration-200 group-hover:scale-[1.04]">
                    <div className="absolute inset-2.5 rounded-full border-[1.5px] border-dashed border-indigo-400/85 dark:border-sky-400/55 pointer-events-none animate-dashed-ring-spin" />
                    <span className="absolute top-1.5 right-2.5 z-20 w-8 h-8 rounded-full bg-[#0c2d48] dark:bg-sky-500 text-white text-xs font-bold tabular-nums flex items-center justify-center shadow-sm">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="relative z-10 w-[76px] h-[106px] sm:w-[82px] sm:h-[114px] rounded-[4px] overflow-hidden shadow-[0_6px_14px_rgba(15,23,42,0.22)]">
                      {cat.sampleBook ? (
                        <BookCoverArtwork book={cat.sampleBook} compact />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#1d5b79] to-[#0c2d48] flex items-center justify-center p-2 text-[10px] font-bold text-white text-center">
                          {cat.name}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 text-center px-1">
                    <div className="text-xs sm:text-sm font-bold text-[#0c2d48] dark:text-slate-100 leading-snug line-clamp-2 group-hover:text-[#1565c0] dark:group-hover:text-sky-300 transition-colors">
                      {cat.name}{' '}
                      <span className="tabular-nums font-semibold text-[#1d5b79] dark:text-sky-300">
                        {cat.borrowCount > 0
                          ? isEn
                            ? `(${cat.borrowCount.toLocaleString()} borrows)`
                            : `(ยืม ${cat.borrowCount.toLocaleString()} ครั้ง)`
                          : `(${cat.bookCount.toLocaleString()})`}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => scrollContainer(topCatScrollerRef, 1)}
              aria-label="หมวดหมู่ถัดไป"
              className="hidden sm:flex absolute -right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#4c849d] hover:bg-[#1d5b79] text-white shadow-md items-center justify-center transition cursor-pointer border-2 border-[#cfe0e8] dark:border-slate-900"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          7. ข่าวสาร บทความ และเวลาทำการห้องสมุด
      ===================================================================== */}
      {opacConfig.showNewsSection !== false && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 text-lg font-extrabold text-slate-900 dark:text-slate-100">
                <Newspaper className="w-5 h-5" style={{ color: resolvedAccent }} />
                <span>{isEn ? 'Library News & Announcements' : 'ข่าวสาร บทความ และประชาสัมพันธ์ห้องสมุด'}</span>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {publishedArticles.length} {isEn ? 'published' : 'เรื่องที่เผยแพร่'}
              </span>
            </div>

            {publishedArticles.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                {isEn ? 'No published announcements yet.' : 'ยังไม่มีข่าวสารหรือประกาศที่เผยแพร่ในขณะนี้'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {publishedArticles.slice(0, 6).map((art) => (
                  <article
                    key={art.id}
                    onClick={() => onOpenArticle(art)}
                    className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/60 rounded-xl px-2.5 -mx-2.5 transition cursor-pointer"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {art.isPinned && <Pin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />}
                        <span className="font-semibold text-slate-700 dark:text-slate-200">{art.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{art.publishedAt}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {isEn
                            ? `${(art.views || 0).toLocaleString()} views`
                            : `อ่าน ${(art.views || 0).toLocaleString()} ครั้ง`}
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {art.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {art.summary}
                      </p>
                    </div>
                    <span className="text-xs font-bold shrink-0" style={{ color: resolvedAccent }}>
                      {isEn ? 'Read more →' : 'อ่านต่อ →'}
                    </span>
                  </article>
                ))}
              </div>
            )}
          </div>

          <aside className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <Clock className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>{isEn ? 'Opening Hours & Contact' : 'เวลาทำการและข้อมูลติดต่อ'}</span>
            </h3>
            <div className="space-y-3.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <div>
                <div className="text-xs font-medium text-slate-400">{isEn ? 'Monday – Friday' : 'วันจันทร์ – ศุกร์'}</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {librarySettings.openTimeWeekday || '08:00 - 17:00 น.'}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-400">
                  {isEn ? 'Saturday / Weekend' : 'วันเสาร์ / สุดสัปดาห์'}
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {librarySettings.openTimeWeekend || 'เสาร์ 09:00 - 15:00 น.'}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-400">{isEn ? 'Library Desk' : 'ติดต่องานบริการ'}</div>
                <div className="font-medium text-slate-800 dark:text-slate-100 mt-0.5">
                  {librarySettings.phone || '02-529-1919'} · {librarySettings.email || 'library@iabs.ac.th'}
                </div>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isEn ? 'Total Catalog Titles' : 'ทรัพยากรทั้งหมดในระบบ'}</span>
                <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {books.length.toLocaleString()} {isEn ? 'titles' : 'รายการ'}
                </span>
              </div>
              {opacConfig.opacFooterNote && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {opacConfig.opacFooterNote}
                </div>
              )}
            </div>
          </aside>
        </section>
      )}

      {/* Book Cover Gallery Popup Modal (50 items/page with Prev / Next) */}
      <BookCoverGalleryModal
        open={galleryModalState.open}
        title={galleryModalState.title}
        books={galleryModalState.books}
        isEn={isEn}
        onClose={() => setGalleryModalState((prev) => ({ ...prev, open: false }))}
        onInspectBook={onInspectBook}
      />

      {/* Alphabetic Search Popup Modal (Image 1) */}
      <AlphabeticSearchModal
        open={showAlphaModal}
        onClose={() => setShowAlphaModal(false)}
        books={books}
        uiLang={uiLang}
        onInspectBook={onInspectBook}
        onSearchInOpac={({ query, scope }) => {
          onNavigateOpacSearch({ query, scope, sortAlpha: true });
        }}
      />

      {/* Advanced Search Popup Modal (Image 2) */}
      <AdvancedSearchModal
        open={showAdvancedModal}
        onClose={() => setShowAdvancedModal(false)}
        uiLang={uiLang}
        onSubmitSearch={(conditions) => {
          onNavigateOpacSearch({ advancedConditions: conditions });
        }}
      />

      {/* Floating Scroll-to-Top Button */}
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label={isEn ? 'Back to top' : 'กลับขึ้นด้านบน'}
          className="fixed bottom-6 right-6 z-30 w-11 h-11 rounded-xl bg-[#0b5573] hover:bg-[#083f56] text-white shadow-lg flex items-center justify-center transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}
    </div>
  );
};

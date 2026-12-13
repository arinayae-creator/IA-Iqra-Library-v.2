import React from 'react';

interface RoundedPaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  accentColor?: string;
  isEn?: boolean;
  className?: string;
}

function buildVisiblePages(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) {
    pages.push('ellipsis');
  } else {
    for (let p = 2; p < start; p++) pages.push(p);
  }

  for (let p = start; p <= end; p++) {
    pages.push(p);
  }

  if (end < totalPages - 1) {
    pages.push('ellipsis');
  } else {
    for (let p = end + 1; p < totalPages; p++) pages.push(p);
  }

  pages.push(totalPages);
  return pages;
}

export const RoundedPagination: React.FC<RoundedPaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  accentColor = '#4f5eff',
  isEn = false,
  className = '',
}) => {
  if (totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);
  const visiblePages = buildVisiblePages(safePage, totalPages);

  const handleSelectPage = (nextPage: number, btnEl?: HTMLElement | null) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped === safePage) return;
    onPageChange(clamped);
    // Smoothly return to top of nearest scrollable container or window when switching pages
    let parent = btnEl?.parentElement || null;
    while (parent && parent !== document.body) {
      const style = window.getComputedStyle(parent);
      if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && parent.scrollTop > 40) {
        try {
          parent.scrollTo({ top: 0, behavior: 'smooth' });
        } catch {
          parent.scrollTop = 0;
        }
        return;
      }
      parent = parent.parentElement;
    }
    if (window.scrollY > 120) {
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        window.scrollTo(0, 0);
      }
    }
  };

  return (
    <div
      className={`px-3.5 sm:px-5 py-3.5 sm:py-4 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3 ${className}`}
    >
      {/* Left: Range summary + optional per-page selector */}
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 sm:gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        <span>
          {isEn
            ? `Showing ${startItem.toLocaleString()}–${endItem.toLocaleString()} of ${totalItems.toLocaleString()} items`
            : `แสดงรายการที่ ${startItem.toLocaleString()}–${endItem.toLocaleString()} จากทั้งหมด ${totalItems.toLocaleString()} รายการ`}
        </span>

        {onPageSizeChange && totalItems > Math.min(...pageSizeOptions) && (
          <label className="inline-flex items-center gap-1.5">
            <span>{isEn ? 'Per page:' : 'แสดง:'}</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={isEn ? 'Items per page' : 'จำนวนรายการต่อหน้า'}
              className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2.5 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} {isEn ? 'rows' : 'รายการ'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Right: Circular Rounded Pagination Buttons */}
      <nav
        aria-label={isEn ? 'Pagination' : 'การแบ่งหน้า'}
        className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5"
      >
        <button
          type="button"
          onClick={(e) => handleSelectPage(safePage - 1, e.currentTarget)}
          disabled={safePage <= 1}
          aria-label={isEn ? 'Previous page' : 'หน้าก่อนหน้า'}
          className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-sm font-medium flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer select-none"
        >
          &laquo;
        </button>

        {visiblePages.map((entry, idx) =>
          entry === 'ellipsis' ? (
            <span
              key={`ellipsis_${idx}`}
              className="w-7 sm:w-8 h-9 flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 select-none"
              aria-hidden="true"
            >
              &hellip;
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              onClick={(e) => handleSelectPage(entry, e.currentTarget)}
              aria-current={entry === safePage ? 'page' : undefined}
              className={`w-9 h-9 rounded-full text-xs sm:text-sm tabular-nums flex items-center justify-center transition-all cursor-pointer select-none ${
                entry === safePage
                  ? 'text-white font-semibold border border-transparent shadow-sm'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
              style={entry === safePage ? { backgroundColor: accentColor } : undefined}
            >
              {entry}
            </button>
          )
        )}

        <button
          type="button"
          onClick={(e) => handleSelectPage(safePage + 1, e.currentTarget)}
          disabled={safePage >= totalPages}
          aria-label={isEn ? 'Next page' : 'หน้าถัดไป'}
          className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-sm font-medium flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer select-none"
        >
          &raquo;
        </button>
      </nav>
    </div>
  );
};

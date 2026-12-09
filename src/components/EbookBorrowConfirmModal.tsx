import React, { useMemo } from 'react';
import { BookOpen, CalendarClock, FileText, Loader2, X } from 'lucide-react';
import { THAILAND_TIMEZONE } from '../utils/thailandTime';

export interface EbookBorrowConfirmTarget {
  ebookBookId: string;
  title: string;
  author?: string;
  loanDays?: number;
  coverImage?: string;
}

interface EbookBorrowConfirmModalProps {
  target: EbookBorrowConfirmTarget | null;
  isSubmitting?: boolean;
  uiLang?: 'th' | 'en';
  onCancel: () => void;
  onConfirm: (target: EbookBorrowConfirmTarget) => void | Promise<void>;
}

export function formatEbookDueDateTime(loanDays = 7, uiLang: 'th' | 'en' = 'th') {
  const days = Math.max(1, Number(loanDays || 7));
  const due = new Date(Date.now() + days * 86_400_000);
  if (uiLang === 'en') {
    const dateStr = due.toLocaleDateString('en-GB', {
      timeZone: THAILAND_TIMEZONE,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const timeStr = due.toLocaleTimeString('en-GB', {
      timeZone: THAILAND_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return { dateStr, timeStr, days };
  }
  const dateStr = due.toLocaleDateString('th-TH', {
    timeZone: THAILAND_TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeStr = `${due.toLocaleTimeString('th-TH', {
    timeZone: THAILAND_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })} น.`;
  return { dateStr, timeStr, days };
}

export const EbookBorrowConfirmModal: React.FC<EbookBorrowConfirmModalProps> = ({
  target,
  isSubmitting = false,
  uiLang = 'th',
  onCancel,
  onConfirm,
}) => {
  const isEn = uiLang === 'en';
  const dueInfo = useMemo(
    () => (target ? formatEbookDueDateTime(target.loanDays || 7, uiLang) : null),
    [target, uiLang]
  );

  if (!target || !dueInfo) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-2xs flex items-center justify-center p-4"
      onClick={() => {
        if (!isSubmitting) onCancel();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ebook-borrow-confirm-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <h3
              id="ebook-borrow-confirm-title"
              className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
            >
              {isEn ? 'Confirm E-book Borrowing' : 'ยืนยันการยืม E-book'}
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            aria-label={isEn ? 'Close' : 'ปิดหน้าต่าง'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3.5">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {isEn ? (
              <>
                Do you want to borrow{' '}
                <strong className="text-slate-900 dark:text-white">&ldquo;{target.title}&rdquo;</strong>?
                Due on{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {dueInfo.dateStr}
                </strong>{' '}
                at{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {dueInfo.timeStr}
                </strong>
              </>
            ) : (
              <>
                คุณต้องการยืมหนังสือ{' '}
                <strong className="text-slate-900 dark:text-white">{target.title}</strong>{' '}
                กำหนดคืนวันที่{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {dueInfo.dateStr}
                </strong>{' '}
                เวลา{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {dueInfo.timeStr}
                </strong>
              </>
            )}
          </p>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 rounded-xl px-3.5 py-2.5">
            <CalendarClock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {isEn
                ? `Loan period ${dueInfo.days} days · Automatic return with no overdue fines`
                : `ระยะเวลายืม ${dueInfo.days} วัน · ระบบคืนอัตโนมัติเมื่อครบกำหนด ไม่มีค่าปรับ`}
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            {isEn ? 'Cancel' : 'ยกเลิก'}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void onConfirm(target)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <BookOpen className="w-4 h-4" />
            )}
            <span>
              {isSubmitting
                ? isEn
                  ? 'Borrowing...'
                  : 'กำลังทำรายการ...'
                : isEn
                  ? 'Confirm Borrow'
                  : 'ยืนยันการยืม'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface EbookSamplePreviewModalProps {
  open: boolean;
  bookTitle: string;
  bookAuthor?: string;
  coverImage?: string;
  description?: string;
  contents505?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  fileName?: string;
  loanDays?: number;
  activeBorrowersCount?: number;
  maxConcurrentBorrowers?: number;
  uiLang?: 'th' | 'en';
  onClose: () => void;
}

function formatFileSizeLabel(bytes?: number): string {
  const n = Number(bytes || 0);
  if (!n || Number.isNaN(n)) return '-';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function resolveFileFormatLabel(mimeType?: string, fileName?: string): string {
  const fn = String(fileName || '').toLowerCase();
  const mt = String(mimeType || '').toLowerCase();
  if (mt.includes('pdf') || fn.endsWith('.pdf')) return 'PDF';
  if (mt.includes('epub') || fn.endsWith('.epub')) return 'EPUB';
  if (mt.includes('image') || /\.(png|jpe?g|webp)$/.test(fn)) return 'IMAGE';
  if (mt.includes('html') || fn.endsWith('.html')) return 'HTML';
  return 'E-BOOK';
}

export const EbookSamplePreviewModal: React.FC<EbookSamplePreviewModalProps> = ({
  open,
  bookTitle,
  bookAuthor,
  coverImage,
  description,
  contents505,
  fileSizeBytes,
  mimeType,
  fileName,
  loanDays = 7,
  activeBorrowersCount = 0,
  maxConcurrentBorrowers = 10,
  uiLang = 'th',
  onClose,
}) => {
  if (!open) return null;
  const isEn = uiLang === 'en';
  const remaining = Math.max(0, maxConcurrentBorrowers - activeBorrowersCount);
  const formatLabel = resolveFileFormatLabel(mimeType, fileName);
  const sizeLabel = formatFileSizeLabel(fileSizeBytes);
  const hasCover = Boolean(coverImage && String(coverImage).trim() !== '' && coverImage !== '-');

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {isEn ? 'E-book Preview' : 'ตัวอย่างข้อมูล E-book'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'ปิดหน้าต่าง'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex items-start gap-4">
            {hasCover && (
              <img
                src={coverImage}
                alt={bookTitle}
                referrerPolicy="no-referrer"
                className="w-20 h-28 object-cover rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
              />
            )}
            <div className="min-w-0 space-y-1">
              <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                {bookTitle}
              </h4>
              {bookAuthor && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isEn ? 'Author:' : 'ผู้แต่ง:'} {bookAuthor}
                </p>
              )}
              <div className="pt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isEn ? 'Available' : 'คงเหลือ'}
                  </div>
                  <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {remaining}/{maxConcurrentBorrowers}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isEn ? 'Format' : 'รูปแบบไฟล์'}
                  </div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {formatLabel}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isEn ? 'Size' : 'ขนาดไฟล์'}
                  </div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {sizeLabel}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h5 className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {isEn ? 'Summary / Synopsis' : 'เรื่องย่อ / รายละเอียด'}
            </h5>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {description?.trim()
                ? description
                : isEn
                  ? 'Borrow this E-book to read the full content securely inside the library reader.'
                  : 'กดปุ่มยืม E-book เพื่อเปิดอ่านเนื้อหาฉบับเต็มผ่านตัวอ่านออนไลน์ของห้องสมุดได้ทันที'}
            </p>
          </div>

          {contents505 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h5 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {isEn ? 'Table of Contents' : 'สารบัญเนื้อหาในเล่ม'}
              </h5>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {contents505}
              </p>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            {isEn
              ? `Loan duration: ${loanDays} days (automatic return, no overdue fines).`
              : `ระยะเวลายืม ${loanDays} วัน คืนอัตโนมัติเมื่อครบกำหนด ไม่มีค่าปรับ · สงวนสิทธิ์การอ่านภายในตัวอ่านห้องสมุด`}
          </p>
        </div>

        <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:opacity-90 text-white text-xs font-bold cursor-pointer transition"
          >
            {isEn ? 'Close' : 'ปิดหน้าต่าง'}
          </button>
        </div>
      </div>
    </div>
  );
};

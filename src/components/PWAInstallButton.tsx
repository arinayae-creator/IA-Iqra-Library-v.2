import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, PlusSquare, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  uiLang?: 'th' | 'en';
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  uiLang = 'th',
  compact = true,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isEn = uiLang === 'en';

  // Hide automatically when already running as an installed full-screen standalone PWA
  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-1.5 rounded-md bg-white/15 hover:bg-white/25 border border-white/25 text-white font-medium transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
          compact ? 'py-1 px-2 text-xs' : 'py-1.5 px-3 text-xs sm:text-sm'
        }`}
        title={isEn ? 'Install Library App' : 'ติดตั้งแอปลงหน้าจอหลัก'}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{isEn ? 'Install App' : 'ติดตั้งแอป'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-md bg-white/15 hover:bg-white/25 border border-white/25 text-white font-medium transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
            compact ? 'py-1 px-2 text-xs' : 'py-1.5 px-3 text-xs sm:text-sm'
          }`}
          title={isEn ? 'Add to Home Screen (Full-Screen App)' : 'เพิ่มลงหน้าจอโฮม (เปิดแบบเต็มจอ)'}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Add App' : 'ติดตั้งแอป'}</span>
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          Boolean(document.body) &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={isEn ? 'Install on iPhone / iPad' : 'วิธีติดตั้งแอปบน iPhone / iPad'}
              onClick={() => setShowIOSGuide(false)}
              className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-slate-800 dark:text-slate-100"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <img
                      src="/apple-touch-icon.png"
                      alt="IAB IQRA LIBRARY"
                      className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white object-contain shrink-0"
                    />
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {isEn ? 'Add to Home Screen' : 'ติดตั้งแอปลงหน้าจอโฮม'}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isEn ? 'Full-screen mode without browser bar' : 'เปิดใช้งานเต็มหน้าจอไร้แถบ URL บน iOS'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label={isEn ? 'Close' : 'ปิด'}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      {isEn
                        ? 'Open this website in Safari (if opened inside LINE/Facebook, tap the compass icon to open in Safari first).'
                        : 'เปิดเว็บไซต์นี้ผ่านแอป Safari (หากเปิดจาก LINE หรือแอปอื่น ให้กดปุ่มเข็มทิศมุมขวาล่างเพื่อเปิดใน Safari ก่อน)'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {isEn ? 'Tap the' : 'แตะปุ่ม'}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        <Share className="w-3.5 h-3.5" />
                        {isEn ? 'Share' : 'แชร์'}
                      </strong>
                      {isEn ? 'button at the bottom of Safari.' : 'ที่แถบด้านล่างของ Safari'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {isEn ? 'Select' : 'เลื่อนลงแล้วเลือก'}
                      <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                        <PlusSquare className="w-3.5 h-3.5" />
                        {isEn ? 'Add to Home Screen' : 'เพิ่มไปยังหน้าจอโฮม'}
                      </strong>
                      {isEn ? 'then tap Add.' : 'แล้วกด เพิ่ม'}
                    </span>
                  </li>
                </ol>

                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 transition cursor-pointer"
                >
                  {isEn ? 'Got it' : 'เข้าใจแล้ว'}
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};

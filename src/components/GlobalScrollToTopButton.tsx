import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';

interface GlobalScrollToTopButtonProps {
  accentColor?: string;
}

export const GlobalScrollToTopButton: React.FC<GlobalScrollToTopButtonProps> = ({
  accentColor,
}) => {
  const [visible, setVisible] = useState(false);
  const activeScrollerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const THRESHOLD = 240;

    const evaluateVisibility = (target?: EventTarget | null) => {
      const winY =
        window.scrollY ||
        document.documentElement?.scrollTop ||
        document.body?.scrollTop ||
        0;

      if (
        target &&
        target !== window &&
        target !== document &&
        target instanceof HTMLElement
      ) {
        const isScrollable = target.scrollHeight > target.clientHeight + 40;
        if (isScrollable) {
          if (target.scrollTop > THRESHOLD) {
            activeScrollerRef.current = target;
            setVisible(true);
            return;
          }
          if (activeScrollerRef.current === target && target.scrollTop <= THRESHOLD) {
            activeScrollerRef.current = null;
          }
        }
      }

      if (activeScrollerRef.current) {
        if (!document.contains(activeScrollerRef.current) || activeScrollerRef.current.scrollTop <= THRESHOLD) {
          activeScrollerRef.current = null;
        }
      }

      setVisible(winY > THRESHOLD || Boolean(activeScrollerRef.current));
    };

    const onWindowScroll = () => evaluateVisibility(window);
    const onCaptureScroll = (evt: Event) => evaluateVisibility(evt.target);

    window.addEventListener('scroll', onWindowScroll, { passive: true });
    document.addEventListener('scroll', onCaptureScroll, { passive: true, capture: true });
    evaluateVisibility(window);

    return () => {
      window.removeEventListener('scroll', onWindowScroll);
      document.removeEventListener('scroll', onCaptureScroll, true);
    };
  }, []);

  if (!visible) return null;

  const handleScrollToTop = () => {
    const scroller = activeScrollerRef.current;
    if (scroller && document.contains(scroller) && scroller.scrollTop > 0) {
      try {
        scroller.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        scroller.scrollTop = 0;
      }
    }
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const bg = accentColor || '#0b5573';

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      aria-label="เลื่อนกลับขึ้นด้านบน"
      title="เลื่อนกลับขึ้นด้านบน"
      className="fixed right-4 bottom-[96px] md:right-6 md:bottom-6 z-[115] print:hidden w-11 h-11 rounded-full text-white shadow-lg flex items-center justify-center transition-all duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer"
      style={{
        backgroundColor: bg,
        boxShadow: '0 10px 24px -6px rgba(15, 23, 42, 0.45)',
      }}
    >
      <ArrowUp className="w-5 h-5" strokeWidth={2.4} />
    </button>
  );
};

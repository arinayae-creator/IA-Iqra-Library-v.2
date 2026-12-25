import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, CheckCircle2, Clock, Loader2, Maximize2, Minimize2, Wifi } from 'lucide-react';
import {
  findLoanConfirmation,
  formatThaiConfirmDateTime,
  loadStudentDisplayStateFromDb,
  loadStudentLoanConfirmations,
  mergeConfirmationRecords,
  playStudentConfirmChime,
  postStudentDisplayMessage,
  readStudentDisplayStateLocal,
  readStudentLoanConfirmationsLocal,
  recordStudentLoanConfirmations,
  StudentCheckoutDisplayState,
  StudentLoanConfirmationRecord,
  subscribeRealtimeConnectionStatus,
  subscribeStudentDisplayMessages,
} from '../utils/studentCheckoutDisplay';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';

function formatThaiCompactDate(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return s.slice(0, 10);
  return dt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

function getMemberInitials(fullName: string): string {
  const cleaned = String(fullName || '')
    .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`;
  }
  return cleaned.slice(0, 2) || 'ส';
}

export const StudentCheckoutDisplayPage: React.FC = () => {
  const [displayState, setDisplayState] = useState<StudentCheckoutDisplayState | null>(() =>
    readStudentDisplayStateLocal()
  );
  const [confirmations, setConfirmations] = useState<StudentLoanConfirmationRecord[]>(() =>
    readStudentLoanConfirmationsLocal()
  );
  const [isRealtimeLive, setIsRealtimeLive] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [justConfirmedAt, setJustConfirmedAt] = useState<string | null>(null);
  const [justConfirmedCount, setJustConfirmedCount] = useState<number>(0);
  const [brokenCoverIds, setBrokenCoverIds] = useState<Set<string>>(() => new Set());
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Track last realtime push so an older in-flight HTTP poll never reverts a fresher realtime push
  const lastRealtimeStateAtRef = useRef<number>(0);
  const lastAppliedUpdatedAtRef = useRef<string>(displayState?.updatedAt || '');

  // Live clock for idle screen
  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  // Track fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Reset per-member UI state whenever active member changes
  useEffect(() => {
    setAvatarFailed(false);
    setJustConfirmedAt(null);
    setJustConfirmedCount(0);
    setBrokenCoverIds(new Set());
  }, [displayState?.member?.mbrid, displayState?.member?.imageUrl]);

  const applyIncomingState = useCallback((incoming: StudentCheckoutDisplayState | null, source: 'realtime' | 'poll') => {
    if (!incoming) return;
    const now = Date.now();
    if (source === 'realtime') {
      lastRealtimeStateAtRef.current = now;
      lastAppliedUpdatedAtRef.current = incoming.updatedAt || '';
      setDisplayState(incoming);
      return;
    }
    // For HTTP poll: skip if a realtime push arrived within the last 1200ms and has a newer/different updatedAt
    if (now - lastRealtimeStateAtRef.current < 1200 && incoming.updatedAt === lastAppliedUpdatedAtRef.current) {
      return;
    }
    setDisplayState((prev) => {
      if (!prev) {
        lastAppliedUpdatedAtRef.current = incoming.updatedAt || '';
        return incoming;
      }
      // Always accept remote update whenever updatedAt or session/member/loan count differs (no clock-skew blocking)
      const sameUpdatedAt = Boolean(incoming.updatedAt && prev.updatedAt === incoming.updatedAt);
      const sameMember = (prev.member?.mbrid || 0) === (incoming.member?.mbrid || 0);
      const sameLoanCount = (prev.activeLoans?.length || 0) === (incoming.activeLoans?.length || 0);
      if (sameUpdatedAt && sameMember && sameLoanCount) {
        return prev;
      }
      // If a realtime push just arrived < 1.5s ago, only accept poll if incoming timestamp is strictly >= prev
      if (now - lastRealtimeStateAtRef.current < 1500) {
        const prevMs = Date.parse(prev.updatedAt || '') || 0;
        const nextMs = Date.parse(incoming.updatedAt || '') || 0;
        if (nextMs < prevMs) return prev;
      }
      lastAppliedUpdatedAtRef.current = incoming.updatedAt || '';
      return incoming;
    });
  }, []);

  const refreshFromRemote = useCallback(async () => {
    const [remoteState, remoteConfirmations] = await Promise.all([
      loadStudentDisplayStateFromDb(),
      loadStudentLoanConfirmations(true),
    ]);
    if (remoteState) {
      applyIncomingState(remoteState, 'poll');
    }
    if (Array.isArray(remoteConfirmations)) {
      setConfirmations((prev) => mergeConfirmationRecords(remoteConfirmations, prev));
    }
  }, [applyIncomingState]);

  // Subscribe to instant cross-device realtime channels + resilient zero-cache polling
  useEffect(() => {
    void refreshFromRemote();
    postStudentDisplayMessage({ type: 'REQUEST_LATEST_STATE', sentAt: Date.now() });

    const unsubConn = subscribeRealtimeConnectionStatus((connected) => {
      setIsRealtimeLive(connected);
      if (connected) {
        postStudentDisplayMessage({ type: 'REQUEST_LATEST_STATE', sentAt: Date.now() });
      }
    });

    const unsubscribe = subscribeStudentDisplayMessages((msg) => {
      if (msg.type === 'DISPLAY_STATE_UPDATED' && msg.state) {
        applyIncomingState(msg.state, 'realtime');
      } else if (msg.type === 'STUDENT_CONFIRMED' && Array.isArray(msg.records)) {
        setConfirmations((prev) => mergeConfirmationRecords(msg.records, prev));
      }
    });

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromRemote();
        postStudentDisplayMessage({ type: 'REQUEST_LATEST_STATE', sentAt: Date.now() });
      }
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);

    // Lightweight 1.8s zero-cache fallback poll in case school Wi-Fi blocks WebSockets
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshFromRemote();
      }
    }, 1800);

    return () => {
      unsubConn();
      unsubscribe();
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(pollTimer);
    };
  }, [applyIncomingState, refreshFromRemote]);

  const member = displayState?.member || null;
  const activeLoans = displayState?.activeLoans || [];

  const loansWithStatus = useMemo(() => {
    if (!member) return [];
    return activeLoans.map((loan) => {
      const match = findLoanConfirmation(confirmations, {
        mbrid: member.mbrid,
        memberBarcode: member.barcode,
        memberName: member.fullName,
        bookId: loan.bookId,
        bookBarcode: loan.barcode || loan.accessionNo,
        checkoutDate: loan.checkoutDate,
      });
      return {
        loan,
        confirmation: match,
      };
    });
  }, [activeLoans, confirmations, member]);

  const unconfirmedLoans = useMemo(
    () => loansWithStatus.filter((x) => !x.confirmation).map((x) => x.loan),
    [loansWithStatus]
  );

  const confirmedCount = loansWithStatus.length - unconfirmedLoans.length;
  const allConfirmed = loansWithStatus.length > 0 && unconfirmedLoans.length === 0;

  const latestConfirmationTime = useMemo(() => {
    if (justConfirmedAt) return justConfirmedAt;
    const times = loansWithStatus
      .map((x) => x.confirmation?.confirmedAt)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    return times[0] || null;
  }, [justConfirmedAt, loansWithStatus]);

  const handleConfirmLoans = async () => {
    if (!member || unconfirmedLoans.length === 0 || isConfirming) return;
    setIsConfirming(true);
    try {
      const result = await recordStudentLoanConfirmations(
        member,
        unconfirmedLoans,
        displayState?.operatorName
      );
      setConfirmations(result.allRecords);
      setJustConfirmedAt(result.confirmedAt);
      setJustConfirmedCount(result.newRecords.length);
      playStudentConfirmChime();
    } finally {
      setIsConfirming(false);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const libraryName = displayState?.libraryName || 'ห้องสมุดโรงเรียน';
  const resolvedAvatar = member?.imageUrl ? resolveStaffAvatarSrc(member.imageUrl) : '';
  const loanCount = loansWithStatus.length;

  const dateLine = nowClock.toLocaleDateString('th-TH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const timeLine = nowClock.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Single-row adaptive container & card sizing for 11×17 cm landscape tablet (zero vertical scroll!)
  const useHorizontalScroll = loanCount > 5;
  const rowContainerClass =
    loanCount === 1
      ? 'justify-center'
      : loanCount === 2
        ? 'justify-center max-w-[660px] mx-auto w-full'
        : loanCount === 3
          ? 'justify-center max-w-[920px] mx-auto w-full'
          : useHorizontalScroll
            ? 'justify-start overflow-x-auto snap-x snap-mandatory pb-1'
            : 'justify-center w-full';

  const cardWidthClass =
    loanCount === 1
      ? 'w-[250px] sm:w-[290px] md:w-[320px] shrink-0'
      : useHorizontalScroll
        ? 'w-[164px] sm:w-[184px] md:w-[200px] shrink-0 snap-start'
        : 'flex-1 min-w-0';

  const isCompactCard = loanCount >= 4;

  // ============================================================================
  // IDLE / STANDBY VIEW (Fixed 100dvh Landscape, Zero Scroll)
  // ============================================================================
  if (!member) {
    return (
      <div className="h-dvh w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col justify-between px-5 sm:px-8 py-4 sm:py-5 select-none">
        {/* Top Minimal Brand + Live Clock */}
        <div className="flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {displayState?.libraryLogoUrl ? (
              <img
                src={displayState.libraryLogoUrl}
                alt={libraryName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-base sm:text-lg font-bold text-slate-900 truncate leading-tight">
                {libraryName}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Wifi className={`w-3.5 h-3.5 ${isRealtimeLive ? 'text-emerald-600' : 'text-slate-400'}`} />
                <span>{isRealtimeLive ? 'เชื่อมต่อเรียลไทม์พร้อมรับข้อมูล' : 'กำลังเชื่อมต่ออัตโนมัติ'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right tabular-nums">
              <div className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-none">{timeLine} น.</div>
              <div className="text-xs text-slate-500 mt-0.5">{dateLine}</div>
            </div>
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'ออกจากเต็มหน้าจอ' : 'ขยายเต็มหน้าจอ'}
              className="w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Center Serene Welcome Card */}
        <main className="flex-1 min-h-0 flex items-center justify-center px-2">
          <div className="max-w-2xl w-full bg-white rounded-3xl border border-slate-200/90 shadow-xs px-8 py-7 sm:py-10 flex items-center gap-6 sm:gap-8">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
              <BookOpen className="w-10 h-10 sm:w-12 sm:h-12" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-2 text-left">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight text-balance">
                ยินดีต้อนรับสู่ห้องสมุด
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                เมื่อคุณครูเปิดข้อมูลสมาชิกหรือสแกนบาร์โค้ดหนังสือ หน้าจอนี้จะแสดงชื่อและหน้าปกหนังสือให้อัตโนมัติทันทีเพื่อให้นักเรียนตรวจสอบและกดยืนยันการยืม
              </p>
            </div>
          </div>
        </main>

        {/* Quiet Footer */}
        <footer className="text-center text-[11px] text-slate-400 shrink-0">
          จอเสริมตรวจสอบและยืนยันการยืมหนังสือด้วยตนเอง · อัปเดตอัตโนมัติแบบเรียลไทม์
        </footer>
      </div>
    );
  }

  // ============================================================================
  // ACTIVE STUDENT LANDSCAPE VIEW (11×17 cm Tablet: Fixed 100dvh, Single-Row Books, Zero Vertical Scroll)
  // ============================================================================
  return (
    <div className="h-dvh w-screen overflow-hidden bg-slate-100/80 text-slate-900 flex flex-col select-none">
      {/* BAND 1: Compact Modern Student Identity Bar */}
      <header className="shrink-0 bg-white border-b border-slate-200/90 px-4 sm:px-6 py-2.5 sm:py-3">
        <div className="flex items-center justify-between gap-4">
          {/* Student Photo + Identity */}
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            {resolvedAvatar && !avatarFailed ? (
              <img
                src={resolvedAvatar}
                alt={member.fullName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-slate-200 bg-slate-100 shrink-0 shadow-2xs"
              />
            ) : (
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-900 text-white flex items-center justify-center text-xl sm:text-2xl font-bold shrink-0">
                {getMemberInitials(member.fullName)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 leading-tight truncate">
                  {member.fullName}
                </h1>
                {member.nickname ? (
                  <span className="text-sm sm:text-lg font-semibold text-slate-500 shrink-0">
                    ({member.nickname})
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-600 mt-0.5 tabular-nums truncate">
                <span>
                  รหัส <strong className="font-mono text-slate-900">{member.barcode || `#${member.mbrid}`}</strong>
                </span>
                {member.degree && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-semibold text-slate-800">{member.degree}</span>
                  </>
                )}
                {member.classifyDescription && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="truncate">{member.classifyDescription}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Summary Metrics + Realtime Status + Fullscreen */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            <div className="text-right tabular-nums">
              <div className="flex items-baseline justify-end gap-1.5">
                <span className="text-xs sm:text-sm text-slate-500 font-medium">กำลังยืม</span>
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {loanCount}
                </span>
                <span className="text-xs sm:text-sm font-bold text-slate-600">เล่ม</span>
              </div>
              <div className="flex items-center justify-end gap-2 text-[11px] sm:text-xs text-slate-500 mt-0.5">
                {loanCount > 0 ? (
                  <span className={allConfirmed ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {allConfirmed
                      ? 'ยืนยันครบแล้ว'
                      : `ยืนยันแล้ว ${confirmedCount} · รอยืนยัน ${unconfirmedLoans.length}`}
                  </span>
                ) : (
                  <span>รอสแกนหนังสือ</span>
                )}
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Wifi className={`w-3 h-3 ${isRealtimeLive ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <span className="hidden sm:inline">{isRealtimeLive ? 'เรียลไทม์' : 'ซิงค์อัตโนมัติ'}</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'ออกจากเต็มหน้าจอ' : 'ขยายเต็มหน้าจอ'}
              className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* BAND 2: Fixed-Height Single-Row Book Stage (ALL Books in ONE Horizontal Row, Zero Vertical Scroll) */}
      <main className="flex-1 min-h-0 px-4 sm:px-6 py-3 sm:py-4 flex flex-col">
        {loanCount === 0 ? (
          <div className="flex-1 min-h-0 flex items-center justify-center">
            <div className="bg-white rounded-3xl border border-slate-200/90 px-8 py-7 max-w-xl w-full flex items-center gap-5 shadow-2xs">
              <div className="w-16 h-16 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-8 h-8" />
              </div>
              <div className="text-left space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  ยังไม่มีหนังสือที่กำลังยืมอยู่
                </h2>
                <p className="text-sm text-slate-500">
                  เมื่อคุณครูสแกนบาร์โค้ดหนังสือ ปกหนังสือจะปรากฏขึ้นมาบนหน้าจอนี้ทันที
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className={`flex-1 min-h-0 flex flex-nowrap items-stretch gap-3 sm:gap-4 ${rowContainerClass}`}>
            {loansWithStatus.map(({ loan, confirmation }, index) => {
              const isConfirmed = Boolean(confirmation);
              const coverKey = `${loan.bookId}_${loan.barcode}`;
              const hasCover = Boolean(loan.coverImage && loan.coverImage.trim() && !brokenCoverIds.has(coverKey));

              return (
                <article
                  key={`${loan.bookId || loan.barcode}_${index}`}
                  className={`${cardWidthClass} h-full min-h-0 rounded-2xl bg-white border-2 overflow-hidden flex flex-col transition-all ${
                    isConfirmed
                      ? 'border-emerald-400 shadow-xs'
                      : 'border-slate-200/95 shadow-sm'
                  }`}
                >
                  {/* Adaptive Full-Height Book Cover Zone */}
                  <div className="relative flex-1 min-h-0 bg-slate-50 flex items-center justify-center p-2.5 sm:p-3 overflow-hidden">
                    {hasCover ? (
                      <img
                        src={loan.coverImage}
                        alt={loan.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenCoverIds((prev) => {
                            const next = new Set(prev);
                            next.add(coverKey);
                            return next;
                          })
                        }
                        className="max-h-full max-w-full w-auto h-full object-contain rounded-lg shadow-sm"
                      />
                    ) : (
                      <div className="h-full max-h-full aspect-[3/4] max-w-full rounded-xl bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950 text-white p-3 flex flex-col justify-between shadow-sm">
                        <div className="flex items-center justify-between text-slate-300 text-[11px] font-mono">
                          <span>#{index + 1}</span>
                          <BookOpen className="w-3.5 h-3.5" />
                        </div>
                        <div className="text-xs sm:text-sm font-bold leading-snug line-clamp-3">
                          {loan.title}
                        </div>
                        <div className="text-[10px] text-slate-300 truncate">
                          {loan.author || libraryName}
                        </div>
                      </div>
                    )}

                    {/* Confirmed Check Overlay */}
                    {isConfirmed && (
                      <div className="absolute top-2 right-2 w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-md">
                        <Check className="w-4 h-4" strokeWidth={3} />
                      </div>
                    )}
                  </div>

                  {/* Compact Clean Book Footer */}
                  <div className="shrink-0 px-3 py-2 sm:py-2.5 border-t border-slate-100 bg-white space-y-1">
                    <h2
                      title={loan.title}
                      className={`${
                        isCompactCard ? 'text-xs sm:text-sm line-clamp-1' : 'text-sm sm:text-base line-clamp-2'
                      } font-bold text-slate-900 leading-snug`}
                    >
                      {loan.title}
                    </h2>
                    <div className="flex items-center justify-between gap-1.5 text-[11px] sm:text-xs tabular-nums">
                      <span className="text-slate-500 truncate">
                        คืน <strong className="text-slate-800 font-semibold">{formatThaiCompactDate(loan.dueDate)}</strong>
                      </span>
                      {isConfirmed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>ยืนยันแล้ว</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-semibold shrink-0">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>รอยืนยัน</span>
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* BAND 3: Ergonomic Fixed-in-Layout Bottom Action Dock (Never Overlaps Books) */}
      {loanCount > 0 && (
        <footer className="shrink-0 bg-white border-t border-slate-200/90 px-4 sm:px-6 py-2.5 sm:py-3">
          {unconfirmedLoans.length > 0 ? (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  ตรวจสอบชื่อและปกหนังสือของหนูให้ครบทุกเล่ม
                </div>
                <div className="text-xs sm:text-sm text-slate-500 tabular-nums truncate">
                  รายการรอยืนยัน <strong className="text-slate-800">{unconfirmedLoans.length} เล่ม</strong> · กดปุ่มสีเขียวเพื่อยืนยันว่ายืมด้วยตนเอง
                </div>
              </div>

              <button
                type="button"
                disabled={isConfirming}
                onClick={handleConfirmLoans}
                className="min-h-[54px] sm:min-h-[60px] px-7 sm:px-10 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] disabled:opacity-60 text-white font-extrabold text-lg sm:text-2xl shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-3 whitespace-nowrap shrink-0 cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
              >
                {isConfirming ? (
                  <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" strokeWidth={2.5} />
                )}
                <span>{isConfirming ? 'กำลังบันทึก...' : 'ยืนยันการยืม'}</span>
              </button>
            </div>
          ) : (
            <div className="w-full rounded-2xl bg-emerald-50 border border-emerald-200 px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-4 text-emerald-900">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Check className="w-5 h-5 sm:w-6 sm:h-6" strokeWidth={3} />
                </div>
                <div className="min-w-0">
                  <div className="text-base sm:text-xl font-extrabold text-emerald-900 truncate">
                    ยืนยันการยืมเรียบร้อยแล้ว
                  </div>
                  <div className="text-xs sm:text-sm text-emerald-700 truncate">
                    ขอบคุณครับ/ค่ะ ขอให้สนุกกับการอ่านหนังสือ
                    {justConfirmedCount > 0 ? ` (ยืนยัน ${justConfirmedCount} เล่ม)` : ''}
                  </div>
                </div>
              </div>
              {latestConfirmationTime && (
                <div className="text-right text-xs sm:text-sm font-semibold text-emerald-800 tabular-nums shrink-0">
                  {formatThaiConfirmDateTime(latestConfirmationTime)}
                </div>
              )}
            </div>
          )}
        </footer>
      )}
    </div>
  );
};

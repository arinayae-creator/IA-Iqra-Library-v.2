import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, CheckCircle2, Clock, Loader2, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import {
  findLoanConfirmation,
  formatThaiConfirmDateTime,
  loadStudentDisplayStateFromDb,
  loadStudentLoanConfirmations,
  playStudentConfirmChime,
  postStudentDisplayMessage,
  readStudentDisplayStateLocal,
  readStudentLoanConfirmationsLocal,
  recordStudentLoanConfirmations,
  StudentCheckoutDisplayState,
  StudentLoanConfirmationRecord,
  subscribeStudentDisplayMessages,
} from '../utils/studentCheckoutDisplay';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';

function formatThaiShortDate(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return s.slice(0, 10);
  return dt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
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
  const [isConfirming, setIsConfirming] = useState(false);
  const [justConfirmedAt, setJustConfirmedAt] = useState<string | null>(null);
  const [justConfirmedCount, setJustConfirmedCount] = useState<number>(0);
  const [brokenCoverIds, setBrokenCoverIds] = useState<Set<string>>(() => new Set());
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Live clock for idle & header display
  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Reset avatar fallback whenever member changes
  useEffect(() => {
    setAvatarFailed(false);
    setJustConfirmedAt(null);
    setJustConfirmedCount(0);
  }, [displayState?.member?.mbrid, displayState?.member?.imageUrl]);

  const refreshFromRemote = useCallback(async () => {
    const [remoteState, remoteConfirmations] = await Promise.all([
      loadStudentDisplayStateFromDb(),
      loadStudentLoanConfirmations(true),
    ]);
    if (remoteState) {
      setDisplayState((prev) => {
        if (!prev) return remoteState;
        const prevTs = new Date(prev.updatedAt || 0).getTime();
        const nextTs = new Date(remoteState.updatedAt || 0).getTime();
        return nextTs >= prevTs ? remoteState : prev;
      });
    }
    if (Array.isArray(remoteConfirmations)) {
      setConfirmations(remoteConfirmations);
    }
  }, []);

  // Initial load + instant BroadcastChannel subscription + lightweight cross-device polling
  useEffect(() => {
    void refreshFromRemote();
    postStudentDisplayMessage({ type: 'REQUEST_LATEST_STATE', sentAt: Date.now() });

    const unsubscribe = subscribeStudentDisplayMessages((msg) => {
      if (msg.type === 'DISPLAY_STATE_UPDATED' && msg.state) {
        setDisplayState(msg.state);
      } else if (msg.type === 'STUDENT_CONFIRMED' && Array.isArray(msg.records)) {
        setConfirmations((prev) => [...msg.records, ...prev]);
      }
    });

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshFromRemote();
      }
    }, 2500);

    return () => {
      unsubscribe();
      window.clearInterval(pollTimer);
    };
  }, [refreshFromRemote]);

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

  const gridColsClass =
    loansWithStatus.length <= 1
      ? 'grid-cols-1 max-w-md mx-auto'
      : loansWithStatus.length === 2
        ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto'
        : loansWithStatus.length === 3
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 max-w-5xl mx-auto'
          : 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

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

  // ============================================================================
  // IDLE / STANDBY VIEW (No student selected at desk yet)
  // ============================================================================
  if (!member) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between p-6 sm:p-10 select-none">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {displayState?.libraryLogoUrl ? (
              <img
                src={displayState.libraryLogoUrl}
                alt={libraryName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-contain bg-white border border-slate-200 p-1"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                <BookOpen className="w-6 h-6" />
              </div>
            )}
            <div className="text-lg sm:text-xl font-bold text-slate-900">{libraryName}</div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right text-xs sm:text-sm text-slate-500 tabular-nums">
              <div>{dateLine}</div>
              <div className="font-bold text-slate-700 text-base">{timeLine} น.</div>
            </div>
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'ออกจากเต็มหน้าจอ' : 'ขยายเต็มหน้าจอ'}
              className="w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center transition cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <main className="flex-1 flex flex-col items-center justify-center text-center max-w-2xl mx-auto py-12 space-y-6">
          <div className="w-28 h-28 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-center text-emerald-600">
            <BookOpen className="w-14 h-14" strokeWidth={1.75} />
          </div>
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-5xl font-bold text-slate-900 tracking-tight text-balance">
              ยินดีต้อนรับสู่ห้องสมุด
            </h1>
            <p className="text-lg sm:text-xl text-slate-600 leading-relaxed">
              หน้าจอตรวจสอบรายการยืมหนังสือสำหรับนักเรียนและสมาชิก
            </p>
            <p className="text-sm sm:text-base text-slate-500">
              เมื่อคุณครูหรือบรรณารักษ์เปิดข้อมูลสมาชิกและสแกนหนังสือ รายชื่อและปกหนังสือจะแสดงบนหน้าจอนี้โดยอัตโนมัติ
            </p>
          </div>
        </main>

        <footer className="text-center text-xs text-slate-400">
          จอเสริมตรวจสอบและยืนยันการยืมหนังสือด้วยตนเอง · {libraryName}
        </footer>
      </div>
    );
  }

  // ============================================================================
  // ACTIVE STUDENT CHECKOUT CONFIRMATION VIEW
  // ============================================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Student Profile Section (No Nav Bar, Pure Identity Banner) */}
      <section className="bg-white border-b border-slate-200 px-5 sm:px-8 py-5 sm:py-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 sm:gap-6 min-w-0">
            {resolvedAvatar && !avatarFailed ? (
              <img
                src={resolvedAvatar}
                alt={member.fullName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border-2 border-slate-200 bg-slate-100 shrink-0 shadow-xs"
              />
            ) : (
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-3xl sm:text-4xl font-bold shrink-0 shadow-xs">
                {getMemberInitials(member.fullName)}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <div className="text-xs sm:text-sm font-medium text-slate-500">
                สวัสดี! กรุณาตรวจสอบชื่อและหนังสือที่ยืมให้ถูกต้อง
              </div>
              <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 leading-tight truncate">
                {member.fullName}
                {member.nickname ? (
                  <span className="text-slate-500 font-semibold text-xl sm:text-2xl ml-2">
                    ({member.nickname})
                  </span>
                ) : null}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:text-base text-slate-600 tabular-nums">
                <span>
                  รหัสสมาชิก <strong className="font-mono text-slate-900">{member.barcode || `#${member.mbrid}`}</strong>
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
                    <span>{member.classifyDescription}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-5 shrink-0 border-t md:border-t-0 border-slate-100 pt-3 md:pt-0">
            <div className="text-left md:text-right tabular-nums">
              <div className="text-xs sm:text-sm text-slate-500">หนังสือที่กำลังยืมทั้งหมด</div>
              <div className="text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none mt-1">
                {loansWithStatus.length} <span className="text-lg font-bold text-slate-500">เล่ม</span>
              </div>
              {loansWithStatus.length > 0 && (
                <div className="text-xs sm:text-sm mt-1 font-medium text-slate-600">
                  {allConfirmed
                    ? 'ยืนยันครบทุกรายการแล้ว'
                    : `ยืนยันแล้ว ${confirmedCount} เล่ม · รอยืนยัน ${unconfirmedLoans.length} เล่ม`}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'ออกจากเต็มหน้าจอ' : 'ขยายเต็มหน้าจอ'}
              className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </section>

      {/* Main Book Covers Display Area */}
      <main className="flex-1 px-5 sm:px-8 py-6 sm:py-8 pb-36 sm:pb-40">
        <div className="max-w-7xl mx-auto">
          {loansWithStatus.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 sm:p-16 text-center max-w-2xl mx-auto mt-6 space-y-4">
              <div className="w-20 h-20 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <BookOpen className="w-10 h-10" />
              </div>
              <h2 className="text-2xl font-bold text-slate-800">
                ยังไม่มีหนังสือที่กำลังยืมอยู่
              </h2>
              <p className="text-base text-slate-500">
                เมื่อคุณครูสแกนบาร์โค้ดหนังสือที่ต้องการยืม ปกหนังสือและรายการจะแสดงขึ้นมาทันที
              </p>
            </div>
          ) : (
            <div className={`grid gap-5 sm:gap-6 ${gridColsClass}`}>
              {loansWithStatus.map(({ loan, confirmation }, index) => {
                const isConfirmed = Boolean(confirmation);
                const coverKey = `${loan.bookId}_${loan.barcode}`;
                const hasCover = Boolean(loan.coverImage && loan.coverImage.trim() && !brokenCoverIds.has(coverKey));

                return (
                  <article
                    key={`${loan.bookId || loan.barcode}_${index}`}
                    className={`rounded-3xl bg-white border-2 overflow-hidden flex flex-col transition-all ${
                      isConfirmed
                        ? 'border-emerald-400 shadow-sm'
                        : 'border-slate-200 shadow-md'
                    }`}
                  >
                    {/* Large Book Cover Area */}
                    <div className="relative h-64 sm:h-72 bg-slate-100/90 flex items-center justify-center p-4 overflow-hidden">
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
                          className="h-full w-auto max-w-full object-contain rounded-xl shadow-md"
                        />
                      ) : (
                        <div className="w-44 h-56 rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-slate-800 text-white p-4 flex flex-col justify-between shadow-md">
                          <div className="flex items-center justify-between text-indigo-200 text-xs font-mono">
                            <span>#{index + 1}</span>
                            <BookOpen className="w-4 h-4" />
                          </div>
                          <div className="text-sm font-bold leading-snug line-clamp-4">
                            {loan.title}
                          </div>
                          <div className="text-[11px] text-indigo-200 truncate">
                            {loan.author || libraryName}
                          </div>
                        </div>
                      )}

                      {/* Confirmation Check Overlay on Confirmed Book */}
                      {isConfirmed && (
                        <div className="absolute top-3 right-3 w-11 h-11 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg">
                          <Check className="w-6 h-6" strokeWidth={3} />
                        </div>
                      )}
                    </div>

                    {/* Book Information */}
                    <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug line-clamp-2">
                          {loan.title}
                        </h2>
                        <div className="text-sm text-slate-500 truncate">
                          {loan.author || 'ไม่ระบุผู้แต่ง'}
                          {loan.accessionNo || loan.barcode ? (
                            <span className="font-mono text-xs text-slate-400 ml-2">
                              ({loan.accessionNo || loan.barcode})
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-sm tabular-nums">
                        <div className="text-slate-600">
                          กำหนดคืน{' '}
                          <strong className="text-slate-900 font-bold">
                            {formatThaiShortDate(loan.dueDate)}
                          </strong>
                        </div>
                        {isConfirmed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold whitespace-nowrap">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>ยืนยันแล้ว</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-semibold whitespace-nowrap">
                            <Clock className="w-4 h-4" />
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
        </div>
      </main>

      {/* Fixed Bottom Giant Confirmation CTA Bar */}
      {loansWithStatus.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-5 sm:px-8 py-4 sm:py-5 shadow-[0_-8px_30px_rgba(15,23,42,0.08)]">
          <div className="max-w-4xl mx-auto">
            {unconfirmedLoans.length > 0 ? (
              <button
                type="button"
                disabled={isConfirming}
                onClick={handleConfirmLoans}
                className="w-full min-h-[76px] sm:min-h-[88px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.985] disabled:opacity-60 text-white font-extrabold transition-all shadow-xl shadow-emerald-600/25 flex items-center justify-center gap-4 px-6 py-4 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
              >
                {isConfirming ? (
                  <Loader2 className="w-9 h-9 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" strokeWidth={2.5} />
                )}
                <div className="text-left">
                  <div className="text-2xl sm:text-4xl leading-none tracking-tight">
                    {isConfirming ? 'กำลังบันทึกการยืนยัน...' : 'ยืนยันการยืม'}
                  </div>
                  <div className="text-sm sm:text-base font-medium text-emerald-100 mt-1 tabular-nums">
                    ตรวจสอบแล้วว่าเป็นหนังสือของฉันจริง ({unconfirmedLoans.length} เล่ม) — กดปุ่มนี้เพื่อยืนยัน
                  </div>
                </div>
              </button>
            ) : (
              <div className="w-full min-h-[76px] sm:min-h-[84px] rounded-2xl bg-emerald-50 border-2 border-emerald-400 px-6 py-4 flex items-center justify-center gap-4 text-emerald-900">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Check className="w-7 h-7 sm:w-8 sm:h-8" strokeWidth={3} />
                </div>
                <div className="text-left">
                  <div className="text-xl sm:text-3xl font-extrabold text-emerald-800 flex items-center gap-2">
                    <span>ยืนยันการยืมเรียบร้อยแล้ว!</span>
                    <Sparkles className="w-6 h-6 text-emerald-600 hidden sm:inline" />
                  </div>
                  <div className="text-sm sm:text-base text-emerald-700 mt-0.5 tabular-nums">
                    ขอบคุณครับ/ค่ะ ขอให้สนุกกับการอ่านหนังสือ
                    {justConfirmedCount > 0 ? ` (ยืนยัน ${justConfirmedCount} เล่ม)` : ''}
                    {latestConfirmationTime ? ` · เวลา ${formatThaiConfirmDateTime(latestConfirmationTime)}` : ''}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

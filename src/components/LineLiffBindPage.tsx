import React, { useEffect, useState, useCallback } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CreditCard,
  AlertCircle,
  Loader2,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  ExternalLink,
} from 'lucide-react';

declare global {
  interface Window {
    liff?: {
      init: (config: { liffId: string }) => Promise<void>;
      isLoggedIn: () => boolean;
      isInClient: () => boolean;
      login: (config?: { redirectUri?: string }) => void;
      getAccessToken: () => string | null;
      getProfile: () => Promise<{
        userId: string;
        displayName: string;
        pictureUrl?: string;
        statusMessage?: string;
      }>;
      closeWindow: () => void;
    };
  }
}

interface LinePublicConfig {
  lineEnabled: boolean;
  lineLiffId: string;
  lineSenderName: string;
  libraryName: string;
  opacUrl: string;
  lineWelcomeTitle: string;
  lineWelcomeSubtitle: string;
}

interface LineIdentityState {
  accessToken: string;
  linkToken: string;
  isInClient: boolean;
  userId: string;
  displayName: string;
  pictureUrl: string;
  method: 'liff' | 'webhook_link' | 'none';
}

interface BoundMemberInfo {
  mbrid: number;
  barcode_nmbr: string;
  full_name: string;
  member_class: string;
  line_user_id: string;
  linked_at?: string;
}

const LIFF_SDK_URL = 'https://static.line-scdn.net/liff/edge/2/sdk.js';

function loadLiffSdkScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') return reject(new Error('No window'));
    if (window.liff) return resolve();
    const existing = document.querySelector(`script[src="${LIFF_SDK_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('ไม่สามารถโหลด LINE LIFF SDK ได้')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = LIFF_SDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('ไม่สามารถโหลด LINE LIFF SDK ได้'));
    document.head.appendChild(script);
  });
}

function maskLineUserId(uid: string): string {
  const s = String(uid || '').trim();
  if (s.length <= 12) return s;
  return `${s.slice(0, 6)}••••••${s.slice(-6)}`;
}

export const LineLiffBindPage: React.FC = () => {
  const [config, setConfig] = useState<LinePublicConfig>({
    lineEnabled: true,
    lineLiffId: '',
    lineSenderName: 'IAB Library',
    libraryName: 'ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์',
    opacUrl: typeof window !== 'undefined' ? window.location.origin : '',
    lineWelcomeTitle: 'ผูกบัญชีสมาชิกห้องสมุด',
    lineWelcomeSubtitle:
      'กรอกรหัสสมาชิกของคุณเพื่อเชื่อมกับบัญชี LINE นี้ สำหรับรับแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และรายการจองอัตโนมัติ',
  });

  const [identity, setIdentity] = useState<LineIdentityState>({
    accessToken: '',
    linkToken: '',
    isInClient: false,
    userId: '',
    displayName: '',
    pictureUrl: '',
    method: 'none',
  });

  const [phase, setPhase] = useState<'loading' | 'ready' | 'bound' | 'no_context' | 'error'>('loading');
  const [statusMessage, setStatusMessage] = useState<string>('กำลังเชื่อมต่อกับบัญชี LINE ของคุณ...');
  const [errorBanner, setErrorBanner] = useState<string>('');
  const [successNote, setSuccessNote] = useState<string>('');

  const [boundMember, setBoundMember] = useState<BoundMemberInfo | null>(null);
  const [activeLoansCount, setActiveLoansCount] = useState<number>(0);

  const [barcode, setBarcode] = useState<string>('');
  const [verifyName, setVerifyName] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmingUnlink, setConfirmingUnlink] = useState<boolean>(false);
  const [unlinking, setUnlinking] = useState<boolean>(false);

  const checkServerStatus = useCallback(
    async (accessToken: string, linkToken: string, isInClient: boolean, fallbackProfile?: { userId?: string; displayName?: string; pictureUrl?: string }) => {
      const res = await fetch('/api/line/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken, linkToken }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'ไม่สามารถตรวจสอบบัญชี LINE ได้');
      }
      const prof = json.profile || {};
      setIdentity({
        accessToken,
        linkToken,
        isInClient,
        userId: String(prof.userId || fallbackProfile?.userId || ''),
        displayName: String(prof.displayName || fallbackProfile?.displayName || ''),
        pictureUrl: String(prof.pictureUrl || fallbackProfile?.pictureUrl || ''),
        method: prof.method === 'liff' ? 'liff' : 'webhook_link',
      });
      if (json.linked && json.member) {
        setBoundMember(json.member);
        setActiveLoansCount(Number(json.activeLoansCount || 0));
        setPhase('bound');
      } else {
        setBoundMember(null);
        setActiveLoansCount(0);
        setPhase('ready');
      }
    },
    []
  );

  const initFlow = useCallback(async () => {
    setPhase('loading');
    setErrorBanner('');
    setSuccessNote('');
    setStatusMessage('กำลังเชื่อมต่อระบบห้องสมุด...');

    try {
      const cfgRes = await fetch('/api/line/config', { cache: 'no-store' });
      const cfgJson = await cfgRes.json().catch(() => ({}));
      if (cfgJson?.success) {
        setConfig((prev) => ({
          ...prev,
          lineEnabled: Boolean(cfgJson.lineEnabled ?? true),
          lineLiffId: String(cfgJson.lineLiffId || '').trim(),
          lineSenderName: String(cfgJson.lineSenderName || prev.lineSenderName),
          libraryName: String(cfgJson.libraryName || prev.libraryName),
          opacUrl: String(cfgJson.opacUrl || prev.opacUrl),
          lineWelcomeTitle: String(cfgJson.lineWelcomeTitle || prev.lineWelcomeTitle),
          lineWelcomeSubtitle: String(cfgJson.lineWelcomeSubtitle || prev.lineWelcomeSubtitle),
        }));
      }

      const params = new URLSearchParams(window.location.search);
      const urlLinkToken = String(params.get('t') || '').trim();
      const liffId = String(cfgJson?.lineLiffId || '').trim();

      // Mode 1: LINE LIFF (preferred — runs natively inside LINE app & extracts userId automatically)
      if (liffId) {
        setStatusMessage('กำลังเชื่อมต่อ LINE LIFF...');
        await loadLiffSdkScript();
        if (!window.liff) {
          throw new Error('ไม่สามารถเริ่มต้น LINE LIFF SDK ได้');
        }
        await window.liff.init({ liffId });
        const inClient = Boolean(window.liff.isInClient());

        if (!window.liff.isLoggedIn()) {
          if (urlLinkToken) {
            // Fallback to signed webhook token if user opened outside LINE without logging in
            await checkServerStatus('', urlLinkToken, false);
            return;
          }
          setStatusMessage('กำลังเข้าสู่ระบบด้วยบัญชี LINE...');
          window.liff.login({ redirectUri: window.location.href });
          return;
        }

        const accessToken = String(window.liff.getAccessToken() || '').trim();
        let fallbackProfile: { userId?: string; displayName?: string; pictureUrl?: string } = {};
        try {
          const p = await window.liff.getProfile();
          fallbackProfile = {
            userId: p.userId,
            displayName: p.displayName,
            pictureUrl: p.pictureUrl,
          };
        } catch {
          // Server will still resolve profile directly from accessToken
        }

        if (accessToken) {
          setStatusMessage('กำลังตรวจสอบสถานะสมาชิก...');
          await checkServerStatus(accessToken, urlLinkToken, inClient, fallbackProfile);
          return;
        }
      }

      // Mode 2: Signed Webhook link token (?t=...) when LIFF ID isn't configured yet
      if (urlLinkToken) {
        setStatusMessage('กำลังตรวจสอบลิงก์ยืนยันตัวตนจาก LINE OA...');
        await checkServerStatus('', urlLinkToken, false);
        return;
      }

      // Neither LIFF nor signed token available (opened directly in external browser)
      setPhase('no_context');
    } catch (err: any) {
      setErrorBanner(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อบัญชี LINE');
      setPhase('error');
    }
  }, [checkServerStatus]);

  useEffect(() => {
    document.title = 'ผูกบัญชีสมาชิก LINE OA · ห้องสมุด';
    void initFlow();
  }, [initFlow]);

  const handleSubmitBind = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBarcode = barcode.trim();
    if (!cleanBarcode) {
      setErrorBanner('กรุณากรอกรหัสสมาชิก (Member ID) ก่อนกดยืนยัน');
      return;
    }
    setSubmitting(true);
    setErrorBanner('');
    setSuccessNote('');

    try {
      const res = await fetch('/api/line/bind-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: identity.accessToken,
          linkToken: identity.linkToken,
          barcode: cleanBarcode,
          verifyName: verifyName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorBanner(json?.error || 'ไม่สามารถผูกบัญชีสมาชิกได้ กรุณาตรวจสอบรหัสสมาชิกอีกครั้ง');
        return;
      }
      setBoundMember(json.member);
      setSuccessNote('ผูกบัญชีสมาชิกกับ LINE OA เรียบร้อยแล้ว ระบบจะแจ้งเตือนรายการห้องสมุดผ่านแชตนี้โดยอัตโนมัติ');
      setPhase('bound');
      setBarcode('');
      setVerifyName('');
    } catch {
      setErrorBanner('ไม่สามารถติดต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlink = async () => {
    setUnlinking(true);
    setErrorBanner('');
    try {
      const res = await fetch('/api/line/unlink-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: identity.accessToken,
          linkToken: identity.linkToken,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorBanner(json?.error || 'ไม่สามารถยกเลิกการผูกบัญชีได้');
        return;
      }
      setBoundMember(null);
      setConfirmingUnlink(false);
      setSuccessNote('ยกเลิกการผูกบัญชีเดิมเรียบร้อยแล้ว สามารถกรอกรหัสสมาชิกใหม่ได้ทันที');
      setPhase('ready');
    } catch {
      setErrorBanner('ไม่สามารถติดต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่');
    } finally {
      setUnlinking(false);
    }
  };

  const handleCloseLiff = () => {
    if (window.liff && window.liff.isInClient()) {
      window.liff.closeWindow();
    } else {
      window.location.href = '/opac/home';
    }
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col">
      {/* Compact Brand Header */}
      <header className="bg-slate-900 text-white px-5 pt-6 pb-8">
        <div className="max-w-md mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-emerald-400">
                {config.lineSenderName}
              </p>
              <h1 className="text-base font-bold leading-snug truncate">
                {config.libraryName}
              </h1>
            </div>
          </div>
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            ผูกบัญชีสมาชิกด้วยรหัสสมาชิก เพื่อรับแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และสถานะการจองผ่าน LINE อัตโนมัติ
          </p>
        </div>
      </header>

      {/* Main Content Surface */}
      <main className="flex-1 px-4 -mt-4 pb-10">
        <div className="max-w-md mx-auto space-y-4">
          {/* Loading State */}
          {phase === 'loading' && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center">
              <Loader2 className="w-9 h-9 text-emerald-600 animate-spin mx-auto" />
              <p className="mt-4 text-sm font-semibold text-slate-800">{statusMessage}</p>
              <p className="mt-1 text-xs text-slate-500">โปรดรอสักครู่ ระบบกำลังยืนยันตัวตนจากบัญชี LINE</p>
            </section>
          )}

          {/* Error Banner */}
          {errorBanner && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3.5 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorBanner}</span>
            </div>
          )}

          {/* Success Banner */}
          {successNote && (
            <div
              role="status"
              className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3.5 text-sm flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{successNote}</span>
            </div>
          )}

          {/* Verified LINE Identity Strip (shown on ready & bound) */}
          {(phase === 'ready' || phase === 'bound') && identity.userId && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex items-center gap-3.5">
              {identity.pictureUrl ? (
                <img
                  src={identity.pictureUrl}
                  alt={identity.displayName || 'LINE Profile'}
                  className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-6 h-6 text-emerald-600" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>ยืนยันบัญชี LINE อัตโนมัติแล้ว</span>
                </div>
                <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                  {identity.displayName || 'ผู้ใช้งาน LINE'}
                </p>
                <p className="text-xs font-mono text-slate-500 tabular-nums">
                  ID: {maskLineUserId(identity.userId)}
                </p>
              </div>
            </section>
          )}

          {/* State: Not Yet Linked -> Member Barcode Binding Form */}
          {phase === 'ready' && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
              <div className="flex items-center gap-2.5 mb-4">
                <CreditCard className="w-5 h-5 text-slate-700 shrink-0" />
                <h2 className="text-base font-bold text-slate-900">กรอกรหัสสมาชิกห้องสมุด</h2>
              </div>

              <form onSubmit={handleSubmitBind} className="space-y-4">
                <div>
                  <label
                    htmlFor="line-bind-barcode"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    รหัสสมาชิก / เลขประจำตัวนักเรียน <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="line-bind-barcode"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoFocus
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="เช่น 691377"
                    className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    ใช้รหัสเดียวกับบัตรสมาชิกห้องสมุดหรือรหัสนักเรียนที่ลงทะเบียนไว้
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="line-bind-name"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    ชื่อจริง <span className="text-xs font-normal text-slate-500">(ไม่บังคับ — ช่วยยืนยันความถูกต้อง)</span>
                  </label>
                  <input
                    id="line-bind-name"
                    type="text"
                    autoComplete="given-name"
                    value={verifyName}
                    onChange={(e) => setVerifyName(e.target.value)}
                    placeholder="เช่น ซุลฮา (ปล่อยว่างได้)"
                    className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[52px] rounded-xl bg-[#06C755] hover:bg-[#05b24c] active:bg-[#049e43] disabled:opacity-60 text-white font-bold text-base shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>กำลังตรวจสอบและผูกบัญชี...</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-5 h-5" />
                      <span>ยืนยันผูกบัญชีสมาชิก</span>
                    </>
                  )}
                </button>
              </form>
            </section>
          )}

          {/* State: Already Bound -> Member Confirmation Card */}
          {phase === 'bound' && boundMember && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-5">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">เชื่อมต่อบัญชีสมาชิกแล้ว</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    บัญชี LINE ของคุณพร้อมรับแจ้งเตือนจากห้องสมุดแล้ว
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60 px-4">
                <div className="py-3 flex justify-between gap-3 text-sm">
                  <dt className="text-slate-500 shrink-0">ชื่อสมาชิก</dt>
                  <dd className="font-bold text-slate-900 text-right">{boundMember.full_name}</dd>
                </div>
                <div className="py-3 flex justify-between gap-3 text-sm">
                  <dt className="text-slate-500 shrink-0">รหัสสมาชิก</dt>
                  <dd className="font-mono font-bold text-slate-900 tabular-nums text-right">
                    {boundMember.barcode_nmbr}
                  </dd>
                </div>
                {boundMember.member_class && (
                  <div className="py-3 flex justify-between gap-3 text-sm">
                    <dt className="text-slate-500 shrink-0">กลุ่ม / ชั้นเรียน</dt>
                    <dd className="font-medium text-slate-800 text-right">{boundMember.member_class}</dd>
                  </div>
                )}
                <div className="py-3 flex justify-between gap-3 text-sm">
                  <dt className="text-slate-500 shrink-0">หนังสือที่ยืมอยู่</dt>
                  <dd className="font-bold text-slate-900 tabular-nums text-right">
                    {activeLoansCount} เล่ม
                  </dd>
                </div>
              </dl>

              <div className="space-y-2.5 pt-1">
                {identity.isInClient && (
                  <button
                    type="button"
                    onClick={handleCloseLiff}
                    className="w-full min-h-[50px] rounded-xl bg-[#06C755] hover:bg-[#05b24c] text-white font-bold text-base transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageCircle className="w-5 h-5" />
                    <span>ปิดหน้าต่างกลับเข้าแชต LINE</span>
                  </button>
                )}

                <a
                  href="/opac/home"
                  className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>เปิดหน้าสืบค้นหนังสือ OPAC</span>
                </a>

                {!confirmingUnlink ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingUnlink(true)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-sm font-medium transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>เปลี่ยนรหัสสมาชิก / ยกเลิกการผูกบัญชี</span>
                  </button>
                ) : (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2.5">
                    <p className="text-xs font-medium text-rose-900 leading-relaxed">
                      ยืนยันยกเลิกการผูกบัญชีสมาชิก {boundMember.barcode_nmbr} ออกจากบัญชี LINE นี้?
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmingUnlink(false)}
                        disabled={unlinking}
                        className="min-h-[44px] rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        onClick={handleUnlink}
                        disabled={unlinking}
                        className="min-h-[44px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {unlinking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>ยืนยันยกเลิก</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* State: Opened Outside LINE without LIFF ID or Signed Token */}
          {phase === 'no_context' && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-6 h-6 text-amber-600" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">กรุณาเปิดผ่านแอป LINE ห้องสมุด</h2>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                    หน้านี้ต้องเปิดจากปุ่ม <strong>“ผูกบัญชีสมาชิก”</strong> ในข้อความต้อนรับ หรือจาก <strong>Rich Menu</strong> ของ LINE OA ห้องสมุด เพื่อให้ระบบดึง LINE User ID ของคุณได้โดยอัตโนมัติ
                  </p>
                </div>
              </div>

              <ol className="text-xs text-slate-600 space-y-2 bg-slate-50 rounded-xl p-4 border border-slate-200 list-decimal list-inside">
                <li>เปิดแอป LINE แล้วเพิ่มเพื่อน LINE OA ของห้องสมุด</li>
                <li>กดปุ่ม “ผูกบัญชีสมาชิกด้วยรหัสสมาชิก” ในข้อความต้อนรับ หรือกดที่เมนูด้านล่าง (Rich Menu)</li>
                <li>กรอกรหัสสมาชิกแล้วกดยืนยัน หน้าเว็บจะบันทึก LINE User ID ให้ทันที</li>
              </ol>

              <a
                href="/opac/home"
                className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <BookOpen className="w-4 h-4" />
                <span>กลับหน้าหลักห้องสมุด OPAC</span>
              </a>
            </section>
          )}

          {/* State: Recoverable Error */}
          {phase === 'error' && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3 text-center">
              <p className="text-sm text-slate-600">
                ไม่สามารถยืนยันตัวตนจาก LINE ได้ในขณะนี้ กรุณาลองโหลดใหม่อีกครั้ง
              </p>
              <button
                type="button"
                onClick={() => void initFlow()}
                className="w-full min-h-[48px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>ลองเชื่อมต่อใหม่</span>
              </button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

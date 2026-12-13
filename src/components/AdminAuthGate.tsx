import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
  AlertCircle,
  Loader2,
  Users,
} from 'lucide-react';

export interface AdminAuthSession {
  token: string;
  userid?: number;
  username: string;
  fullName?: string;
  email?: string;
  phone?: string;
  address?: string;
  avatarUrl?: string;
  role: 'admin' | 'librarian';
  grp_id?: number;
  groupName?: string;
  groupCode?: string;
  branch?: string;
  permissions?: string[];
  expiresAt?: number;
}

interface RoleGroupSummary {
  grp_id: number;
  code: string;
  name: string;
  mappedRole: 'admin' | 'librarian';
  permissionsCount?: number;
}

interface AdminAuthGateProps {
  libraryNameTh?: string;
  institutionName?: string;
  headerLogoUrl?: string;
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  onAuthenticated: (session: AdminAuthSession) => void;
  onNavigateBackToOpac: () => void;
}

interface AuthStatusResponse {
  success: boolean;
  envPasscodeConfigured?: boolean;
  hasSystemUsers?: boolean;
  claimed?: boolean;
  authenticated?: boolean;
  roleGroups?: RoleGroupSummary[];
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  libraryNameTh,
  institutionName,
  headerLogoUrl,
  resolvedAccent,
  uiLang,
  onAuthenticated,
  onNavigateBackToOpac,
}) => {
  const isEn = uiLang === 'en';
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsFirstRunSetup, setNeedsFirstRunSetup] = useState(false);
  const [hasSystemUsers, setHasSystemUsers] = useState(false);
  const [roleGroups, setRoleGroups] = useState<RoleGroupSummary[]>([]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resolvedLogo =
    headerLogoUrl?.trim() || 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';

  const fetchAuthWithRetry = async (
    input: RequestInfo | URL,
    init?: RequestInit,
    maxAttempts = 2
  ): Promise<Response> => {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(input, {
          cache: 'no-store',
          credentials: 'same-origin',
          ...init,
        });
        if (
          attempt < maxAttempts &&
          (res.status === 502 || res.status === 503 || res.status === 504)
        ) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
        return res;
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
      }
    }
    throw lastError || new Error('Network error');
  };

  useEffect(() => {
    let active = true;
    fetchAuthWithRetry('/api/auth/admin/status', { cache: 'no-store' })
      .then(async (res) => {
        const rawText = await res.text();
        let data: AuthStatusResponse | null = null;
        try {
          data = rawText ? (JSON.parse(rawText) as AuthStatusResponse) : null;
        } catch {
          data = null;
        }
        if (!res.ok || !data) {
          throw new Error(`HTTP ${res.status}`);
        }
        return data;
      })
      .then((data: AuthStatusResponse) => {
        if (!active) return;
        const envConfigured = Boolean(data?.envPasscodeConfigured);
        const claimed = Boolean(data?.claimed);
        setHasSystemUsers(Boolean(data?.hasSystemUsers));
        setRoleGroups(Array.isArray(data?.roleGroups) ? data.roleGroups : []);
        setNeedsFirstRunSetup(!envConfigured && !claimed);
      })
      .catch(() => {
        if (active) {
          setErrorMsg(
            isEn
              ? 'Unable to reach authentication service. Please refresh and try again.'
              : 'ไม่สามารถเชื่อมต่อระบบตรวจสอบสิทธิ์ได้ กรุณาลองใหม่อีกครั้ง'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [isEn]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    const cleanUser = username.trim();
    if (!cleanUser) {
      setErrorMsg(isEn ? 'Please enter your username.' : 'กรุณากรอกชื่อบัญชีผู้ใช้งาน (Username)');
      return;
    }
    if (!password) {
      setErrorMsg(isEn ? 'Please enter your password.' : 'กรุณากรอกรหัสผ่าน');
      return;
    }

    if (needsFirstRunSetup) {
      if (password.length < 8) {
        setErrorMsg(
          isEn
            ? 'Password must be at least 8 characters.'
            : 'กรุณากำหนดรหัสผ่านอย่างน้อย 8 ตัวอักษร'
        );
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg(
          isEn
            ? 'Password confirmation does not match.'
            : 'ยืนยันรหัสผ่านไม่ตรงกัน กรุณาตรวจสอบอีกครั้ง'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsFirstRunSetup ? '/api/auth/admin/claim' : '/api/auth/admin/login';
      const res = await fetchAuthWithRetry(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: cleanUser,
          password,
        }),
      });
      const rawText = await res.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!data) {
        setErrorMsg(
          isEn
            ? `Authentication server returned an invalid response (HTTP ${res.status}).`
            : `เซิร์ฟเวอร์ตรวจสอบสิทธิ์ไม่พร้อมใช้งานชั่วคราว (HTTP ${res.status}) กรุณาตรวจสอบการอัปเดตบน Vercel`
        );
        return;
      }

      if (!res.ok || !data?.success || !data?.token) {
        if (data?.needsSetup) {
          setNeedsFirstRunSetup(true);
        }
        setErrorMsg(
          data?.error ||
            (isEn
              ? 'Authentication failed. Please check your credentials.'
              : 'เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อบัญชีและรหัสผ่านอีกครั้ง')
        );
        return;
      }

      onAuthenticated({
        token: String(data.token),
        userid: typeof data.user?.userid === 'number' ? data.user.userid : undefined,
        username: String(data.user?.username || cleanUser),
        fullName: String(data.user?.fullName || data.user?.username || cleanUser),
        email: data.user?.email ? String(data.user.email) : undefined,
        phone: data.user?.phone ? String(data.user.phone) : undefined,
        address: data.user?.address ? String(data.user.address) : undefined,
        avatarUrl: data.user?.avatarUrl ? String(data.user.avatarUrl) : undefined,
        role: data.user?.role === 'librarian' ? 'librarian' : 'admin',
        grp_id: typeof data.user?.grp_id === 'number' ? data.user.grp_id : undefined,
        groupName: data.user?.groupName ? String(data.user.groupName) : undefined,
        groupCode: data.user?.groupCode ? String(data.user.groupCode) : undefined,
        branch: data.user?.branch ? String(data.user.branch) : undefined,
        permissions: Array.isArray(data.user?.permissions) ? data.user.permissions : undefined,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : undefined,
      });
    } catch {
      setErrorMsg(
        isEn
          ? 'Network error while verifying credentials.'
          : 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ กรุณาลองใหม่'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center px-4 py-10"
      style={{ paddingTop: 'calc(2.5rem + env(safe-area-inset-top, 0px))' }}
    >
      <div className="w-full max-w-md space-y-5">
        {/* Back to Public OPAC Link */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onNavigateBackToOpac}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isEn ? 'Back to Public OPAC (/opac)' : 'กลับหน้าสืบค้น OPAC (/opac)'}</span>
          </button>
          <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">/admin</span>
        </div>

        {/* Main Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
          {/* Header */}
          <div className="px-6 py-6 text-white space-y-3" style={{ backgroundColor: resolvedAccent }}>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-white/95 p-1.5 shadow-sm flex items-center justify-center shrink-0">
                <img
                  src={resolvedLogo}
                  alt={libraryNameTh || 'IAB IQRA Library'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/80">
                  {isEn ? 'Library Back-Office Portal' : 'ระบบจัดการหลังบ้านห้องสมุด'}
                </p>
                <h1 className="text-lg font-bold leading-snug truncate">
                  {libraryNameTh || 'ห้องสมุดอิกเราะอฺ (IAB IQRA)'}
                </h1>
                {institutionName && <p className="text-xs text-white/80 truncate">{institutionName}</p>}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {loadingStatus ? (
              <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: resolvedAccent }} />
                <span className="text-xs font-medium">
                  {isEn ? 'Checking staff directory & permissions...' : 'กำลังตรวจสอบข้อมูลบัญชีผู้ใช้งานระบบ...'}
                </span>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-bold text-base">
                    {needsFirstRunSetup ? (
                      <>
                        <KeyRound className="w-5 h-5" style={{ color: resolvedAccent }} />
                        <span>
                          {isEn ? 'First-Run Admin Account Setup' : 'ตั้งค่าบัญชีผู้ดูแลระบบครั้งแรก'}
                        </span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-5 h-5" style={{ color: resolvedAccent }} />
                        <span>
                          {isEn ? 'Staff & Librarian Sign In' : 'เข้าสู่ระบบเจ้าหน้าที่ / บรรณารักษ์'}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {needsFirstRunSetup
                      ? isEn
                        ? 'No system user account has been configured yet. Create your initial administrator credentials below.'
                        : 'ยังไม่มีบัญชีผู้ใช้งานระบบ กรุณากำหนดชื่อผู้ใช้งานและรหัสผ่านผู้ดูแลระบบครั้งแรก'
                      : hasSystemUsers
                        ? isEn
                          ? 'Sign in using your System Users account. Your role and permissions are assigned automatically from User Groups.'
                          : 'เข้าสู่ระบบด้วยชื่อบัญชีและรหัสผ่านจาก “บัญชีผู้ใช้งานระบบ” โดยระบบจะกำหนดบทบาทอัตโนมัติตาม “กลุ่มผู้ใช้ / สิทธิ์”'
                        : isEn
                          ? 'Sign in with your administrator username and password.'
                          : 'เข้าสู่ระบบด้วยชื่อผู้ใช้งานและรหัสผ่านผู้ดูแลระบบเพื่อจัดการงานห้องสมุด'}
                  </p>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Username */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-auth-username"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      {isEn ? 'System Username' : 'ชื่อบัญชีผู้ใช้งานระบบ (Username)'}
                    </label>
                    <input
                      id="admin-auth-username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={
                        isEn ? 'Enter your system username' : 'กรอกชื่อบัญชี เช่น admin.fosiiz'
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                    />
                  </div>

                  {/* Password */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-auth-password"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      {needsFirstRunSetup
                        ? isEn
                          ? 'Create Admin Password (min 8 chars)'
                          : 'กำหนดรหัสผ่านผู้ดูแลระบบ (อย่างน้อย 8 ตัวอักษร)'
                        : isEn
                          ? 'Password'
                          : 'รหัสผ่าน (Password)'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={needsFirstRunSetup ? 'new-password' : 'current-password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm Password (First-Run Setup only) */}
                  {needsFirstRunSetup && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-auth-confirm-password"
                        className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        {isEn ? 'Confirm Password' : 'ยืนยันรหัสผ่านอีกครั้ง'}
                      </label>
                      <input
                        id="admin-auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                      />
                    </div>
                  )}

                  {/* Dynamic Role Mapping Summary from กลุ่มผู้ใช้ / สิทธิ์ */}
                  {!needsFirstRunSetup && roleGroups.length > 0 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        <Users className="w-3.5 h-3.5 shrink-0" style={{ color: resolvedAccent }} />
                        <span>
                          {isEn
                            ? 'Automatic Role Mapping (from User Groups)'
                            : 'บทบาทตามการตั้งค่า “กลุ่มผู้ใช้ / สิทธิ์” (กำหนดอัตโนมัติ)'}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {roleGroups.map((grp) => {
                          const isAdminRole = grp.mappedRole === 'admin';
                          return (
                            <div
                              key={grp.grp_id}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-slate-600 dark:text-slate-300 truncate">
                                {grp.name}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 font-semibold shrink-0 ${
                                  isAdminRole
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-indigo-700 dark:text-indigo-300'
                                }`}
                              >
                                {isAdminRole ? (
                                  <ShieldCheck className="w-3 h-3" />
                                ) : (
                                  <UserCheck className="w-3 h-3" />
                                )}
                                <span>
                                  {isAdminRole
                                    ? isEn
                                      ? 'Admin Role'
                                      : 'บทบาทผู้ดูแลระบบ'
                                    : isEn
                                      ? 'Librarian Role'
                                      : 'บทบาทบรรณารักษ์'}
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl text-white font-bold text-sm shadow-sm transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                    style={{ backgroundColor: resolvedAccent }}
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {needsFirstRunSetup
                        ? isEn
                          ? 'Save Admin Account & Enter Back-Office'
                          : 'บันทึกบัญชีผู้ดูแลและเข้าสู่ระบบหลังบ้าน'
                        : isEn
                          ? 'Sign In to Back-Office'
                          : 'เข้าสู่ระบบหลังบ้าน'}
                    </span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

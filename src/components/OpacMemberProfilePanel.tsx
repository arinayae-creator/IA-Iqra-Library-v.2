import React, { useEffect, useMemo, useRef, useState } from 'react';
import imageCompression from 'browser-image-compression';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileEdit,
  History,
  Image as ImageIcon,
  Loader2,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
  User,
  X,
  XCircle,
} from 'lucide-react';
import type { OpacMemberProfile, OpacMemberSession } from './OpacMemberMyLibrary';
import type { StaffProfileTab } from './StaffProfilePanel';
import { RoundedPagination } from './RoundedPagination';
import {
  STAFF_AVATAR_PRESETS,
  getPresetAvatarUrl,
  resolveStaffAvatarSrc,
} from '../utils/staffAvatars';

interface MemberLoginHistoryEntry {
  id: string;
  at: string;
  detail: string;
}

interface MemberEditHistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
}

interface MemberFullProfile extends OpacMemberProfile {
  loginHistory: MemberLoginHistoryEntry[];
  editHistory: MemberEditHistoryEntry[];
}

interface OpacMemberProfilePanelProps {
  session: OpacMemberSession;
  initialTab?: StaffProfileTab;
  libraryNameTh?: string;
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  onProfileUpdated: (updatedMember: OpacMemberProfile) => void;
  onClose: () => void;
  onUnauthorized?: () => void;
  onTabChange?: (tab: StaffProfileTab) => void;
  embedded?: boolean;
}

const PRE_NAME_OPTIONS = ['ไม่ระบุ', 'เด็กชาย', 'เด็กหญิง', 'นาย', 'นาง', 'นางสาว', 'อ.', 'ดร.'];

function formatThaiDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const s = String(dateStr).trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatThaiDateTime(iso?: string | null): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

function getMemberInitials(firstName?: string, lastName?: string, fallback?: string): string {
  const f = String(firstName || '').trim().charAt(0);
  const l = String(lastName || '').trim().charAt(0);
  return `${f}${l}`.trim() || String(fallback || '?').slice(0, 2).toUpperCase();
}

// Identical native SVG Barcode renderer used in Back-Office "พิมพ์บัตรสมาชิกห้องสมุด"
const MemberCardBarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const clean = String(code || '000000').trim();
  const bars = useMemo(() => {
    const out: { x: number; w: number }[] = [];
    let x = 2;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean.charCodeAt(i);
      const widths = [
        ((ch % 3) + 1) * 1.1,
        (((ch >> 2) % 2) + 1) * 1.1,
        (((ch >> 4) % 3) + 1) * 1.1,
        1.1,
      ];
      for (let j = 0; j < widths.length; j++) {
        if (j % 2 === 0) out.push({ x, w: widths[j] });
        x += widths[j] + 0.9;
      }
    }
    return { bars: out, totalWidth: Math.max(x + 4, 80) };
  }, [clean]);

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${bars.totalWidth} 26`}
        className="w-full max-w-[160px] h-7"
        aria-label={`บาร์โค้ด ${clean}`}
      >
        {bars.bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={0} width={b.w} height={24} fill="#0f172a" />
        ))}
      </svg>
      <span className="text-[10px] font-mono font-bold tracking-widest text-slate-900 dark:text-slate-100 tabular-nums">
        *{clean}*
      </span>
    </div>
  );
};

export const OpacMemberProfilePanel: React.FC<OpacMemberProfilePanelProps> = ({
  session,
  initialTab = 'personal',
  libraryNameTh = 'ห้องสมุด IAB IQRA',
  resolvedAccent,
  uiLang,
  onProfileUpdated,
  onClose,
  onUnauthorized,
  onTabChange,
  embedded = false,
}) => {
  const isEn = uiLang === 'en';
  const [activeSubTab, setActiveSubTab] = useState<StaffProfileTab>(initialTab);
  const [loginHistoryPage, setLoginHistoryPage] = useState(1);
  const [loginHistoryPageSize, setLoginHistoryPageSize] = useState(10);
  const [editHistoryPage, setEditHistoryPage] = useState(1);
  const [editHistoryPageSize, setEditHistoryPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [profile, setProfile] = useState<MemberFullProfile>({
    ...session.member,
    nickname: session.member.nickname || '',
    address: session.member.address || '',
    expdate: session.member.expdate || session.member.expired_dt || '',
    loginHistory: [],
    editHistory: [],
  });

  // Editable draft fields
  const [preName, setPreName] = useState(session.member.pre_name || '');
  const [firstName, setFirstName] = useState(session.member.first_name || '');
  const [lastName, setLastName] = useState(session.member.last_name || '');
  const [nickname, setNickname] = useState(session.member.nickname || '');
  const [homePhone, setHomePhone] = useState(session.member.home_phone || '');
  const [email, setEmail] = useState(session.member.email || '');
  const [address, setAddress] = useState(session.member.address || '');
  const [imageUrl, setImageUrl] = useState(session.member.image_url || '');

  // Password change fields
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const newPwdInputRef = useRef<HTMLInputElement | null>(null);

  // Avatar Picker Modal
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [cardAvatarFailed, setCardAvatarFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setCardAvatarFailed(false);
  }, [imageUrl, profile.image_url]);

  const showToastMessage = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/auth/admin/member-profile', {
          headers: {
            Authorization: `Bearer ${session.token}`,
            Accept: 'application/json',
          },
        });
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (active && res.ok && data?.success && data.profile) {
          const p: MemberFullProfile = data.profile;
          setProfile(p);
          setPreName(p.pre_name || '');
          setFirstName(p.first_name || '');
          setLastName(p.last_name || '');
          setNickname(p.nickname || '');
          setHomePhone(p.home_phone || '');
          setEmail(p.email || '');
          setAddress(p.address || '');
          setImageUrl(p.image_url || '');
        }
      } catch {
        // Keep session fallback values
      } finally {
        if (active) setLoading(false);
      }
    };
    loadProfile();
    return () => {
      active = false;
    };
  }, [session.token, onUnauthorized]);

  const handleResetForm = () => {
    setPreName(profile.pre_name || '');
    setFirstName(profile.first_name || '');
    setLastName(profile.last_name || '');
    setNickname(profile.nickname || '');
    setHomePhone(profile.home_phone || '');
    setEmail(profile.email || '');
    setAddress(profile.address || '');
    setImageUrl(profile.image_url || '');
    setNewPassword('');
    setConfirmPassword('');
    setPwdError(null);
    showToastMessage('success', isEn ? 'Changes reverted to last saved values.' : 'คืนค่าข้อมูลตามที่บันทึกไว้ล่าสุดแล้ว');
  };

  const handleFileAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarError(null);

    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setAvatarError('รองรับเฉพาะไฟล์รูปภาพ PNG, JPG หรือ WebP เท่านั้น');
      return;
    }

    setUploadingAvatar(true);
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.16,
        maxWidthOrHeight: 400,
        useWebWorker: true,
        fileType: 'image/webp',
      });
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read_failed'));
        reader.readAsDataURL(compressed);
      });
      if (dataUrl.length > 340_000) {
        setAvatarError('ไฟล์รูปภาพมีขนาดใหญ่เกินไป กรุณาเลือกรูปที่เล็กลง');
        return;
      }
      setImageUrl(dataUrl);
      setShowAvatarModal(false);
      showToastMessage('success', 'อัปโหลดรูปประจำตัวแล้ว กดปุ่ม "บันทึก" เพื่อยืนยันการเปลี่ยนแปลง');
    } catch {
      setAvatarError('ไม่สามารถบีบอัดหรืออ่านไฟล์รูปภาพได้ กรุณาลองใหม่');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);

    if (newPassword || confirmPassword) {
      if (newPassword.length < 4) {
        setPwdError('กรุณากำหนดรหัสผ่านใหม่อย่างน้อย 4 ตัวอักษร');
        return;
      }
      if (newPassword !== confirmPassword) {
        setPwdError('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch('/api/auth/admin/member-profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          nickname: nickname.trim(),
          home_phone: homePhone.trim(),
          email: email.trim(),
          address: address.trim(),
          image_url: imageUrl.trim(),
          ...(newPassword ? { newPassword, confirmPassword } : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data.profile) {
        showToastMessage('error', data?.error || 'ไม่สามารถบันทึกข้อมูลส่วนตัวได้ กรุณาลองใหม่');
        return;
      }

      const updated: MemberFullProfile = data.profile;
      setProfile(updated);
      setPreName(updated.pre_name || '');
      setFirstName(updated.first_name || '');
      setLastName(updated.last_name || '');
      setNickname(updated.nickname || '');
      setHomePhone(updated.home_phone || '');
      setEmail(updated.email || '');
      setAddress(updated.address || '');
      setImageUrl(updated.image_url || '');
      setNewPassword('');
      setConfirmPassword('');
      onProfileUpdated(updated);

      showToastMessage(
        'success',
        data.passwordChanged
          ? 'บันทึกข้อมูลส่วนตัวและเปลี่ยนรหัสผ่านสำเร็จ (เชื่อมโยงกับฐานข้อมูลสมาชิกแล้ว)'
          : 'บันทึกข้อมูลส่วนตัวและรูปประจำตัวสำเร็จ (เชื่อมโยงกับฐานข้อมูลสมาชิกแล้ว)'
      );
    } catch {
      showToastMessage('error', 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลได้');
    } finally {
      setSaving(false);
    }
  };

  const resolvedAvatarSrc = resolveStaffAvatarSrc(imageUrl);
  const resolvedCardAvatarSrc = resolveStaffAvatarSrc(profile.image_url || imageUrl);
  const memberInitials = getMemberInitials(firstName || profile.first_name, lastName || profile.last_name, profile.barcode_nmbr);
  const isSuspended = profile.is_active === 'N';

  const primaryTabs: Array<{
    id: StaffProfileTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'personal',
      label: isEn ? 'Personal Profile' : 'ประวัติส่วนตัว',
      icon: <User className="w-4 h-4" />,
    },
    {
      id: 'id_card',
      label: isEn ? 'Member ID Card' : 'บัตรประจำตัว',
      icon: <CreditCard className="w-4 h-4" />,
    },
  ];

  const activityTabs: Array<{
    id: StaffProfileTab;
    label: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    {
      id: 'login_history',
      label: isEn ? 'Sign-In History' : 'ประวัติเข้าใช้งาน',
      icon: <History className="w-4 h-4" />,
      count: profile.loginHistory.length,
    },
    {
      id: 'edit_history',
      label: isEn ? 'Edit History' : 'ประวัติแก้ไขข้อมูล',
      icon: <FileEdit className="w-4 h-4" />,
      count: profile.editHistory.length,
    },
  ];

  const loginTotalPages = Math.max(1, Math.ceil(profile.loginHistory.length / loginHistoryPageSize));
  const safeLoginPage = Math.min(loginHistoryPage, loginTotalPages);
  const loginStartIdx = (safeLoginPage - 1) * loginHistoryPageSize;
  const paginatedLoginHistory = profile.loginHistory.slice(
    loginStartIdx,
    loginStartIdx + loginHistoryPageSize
  );

  const editTotalPages = Math.max(1, Math.ceil(profile.editHistory.length / editHistoryPageSize));
  const safeEditPage = Math.min(editHistoryPage, editTotalPages);
  const editStartIdx = (safeEditPage - 1) * editHistoryPageSize;
  const paginatedEditHistory = profile.editHistory.slice(
    editStartIdx,
    editStartIdx + editHistoryPageSize
  );

  const activeAccent = resolvedAccent || '#4f5eff';

  return (
    <div className={embedded ? 'w-full' : 'max-w-[1600px] mx-auto'}>
      {/* Inline Toast */}
      {toast && (
        <div
          role="status"
          className={`${embedded ? 'mx-4 sm:mx-6 mt-4' : 'mb-4'} px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 shadow-sm ${
            toast.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Card with Vertical Left Sidebar Menu (Image 2 Style) */}
      <div
        className={
          embedded
            ? 'bg-white dark:bg-slate-900 overflow-hidden'
            : 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden'
        }
      >
        <div className="flex flex-col lg:flex-row min-h-[480px]">
          {/* Left Vertical Sidebar Navigation (Hidden on mobile when embedded — mobile uses Quick Menu) */}
          <aside
            className={`print:hidden w-full lg:w-[272px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 sm:p-4 ${
              embedded ? 'hidden md:block' : ''
            }`}
          >
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className="w-full mb-3 flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isEn ? 'Back' : 'กลับ'}</span>
              </button>
            )}

            {/* Primary Account Group */}
            <nav className="space-y-1" aria-label={isEn ? 'Account menu' : 'เมนูบัญชีผู้ใช้'}>
              {primaryTabs.map((tab) => {
                const active = activeSubTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveSubTab(tab.id);
                      onTabChange?.(tab.id);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-left text-xs sm:text-[13px] transition-colors cursor-pointer ${
                      active
                        ? 'font-bold bg-indigo-50/90 dark:bg-indigo-950/50'
                        : 'font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: `${activeAccent}14`,
                            color: activeAccent,
                          }
                        : undefined
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span
                        className={`shrink-0 ${
                          active ? '' : 'text-slate-400 dark:text-slate-500'
                        }`}
                        style={active ? { color: activeAccent } : undefined}
                      >
                        {tab.icon}
                      </span>
                      <span className="truncate">{tab.label}</span>
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Divider + Activity Section Header */}
            <div className="my-3.5 border-t border-slate-100 dark:border-slate-800" />
            <div className="px-3.5 mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {isEn ? 'Activity' : 'ประวัติบัญชี'}
              </span>
            </div>

            <nav className="space-y-1" aria-label={isEn ? 'Account activity menu' : 'เมนูประวัติบัญชี'}>
              {activityTabs.map((tab) => {
                const active = activeSubTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveSubTab(tab.id);
                      onTabChange?.(tab.id);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-left text-xs sm:text-[13px] transition-colors cursor-pointer ${
                      active
                        ? 'font-bold bg-indigo-50/90 dark:bg-indigo-950/50'
                        : 'font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: `${activeAccent}14`,
                            color: activeAccent,
                          }
                        : undefined
                    }
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span
                        className={`shrink-0 ${
                          active ? '' : 'text-slate-400 dark:text-slate-500'
                        }`}
                        style={active ? { color: activeAccent } : undefined}
                      >
                        {tab.icon}
                      </span>
                      <span className="truncate">{tab.label}</span>
                    </span>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-orange-100/95 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Main Content Body */}
          <div className="flex-1 min-w-0">
            {embedded && (
              <div className="md:hidden px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activeSubTab === 'personal'
                    ? isEn
                      ? 'Personal Profile'
                      : 'ประวัติส่วนตัว'
                    : activeSubTab === 'id_card'
                      ? isEn
                        ? 'Member ID Card'
                        : 'บัตรประจำตัวสมาชิก'
                      : activeSubTab === 'login_history'
                        ? isEn
                          ? 'Sign-In History'
                          : 'ประวัติเข้าใช้งาน'
                        : isEn
                          ? 'Edit History'
                          : 'ประวัติแก้ไขข้อมูล'}
                </h2>
              </div>
            )}
            {loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span>{isEn ? 'Loading member profile...' : 'กำลังโหลดข้อมูลโปรไฟล์สมาชิก...'}</span>
              </div>
            ) : (
              <div className="p-4 sm:p-8">
            {/* ==============================================================
                TAB 1: ประวัติส่วนตัว (Personal Profile + Password + Avatar)
               ============================================================== */}
            {activeSubTab === 'personal' && (
              <form onSubmit={handleSaveProfile} className="max-w-2xl mx-auto space-y-6">
                {/* Large Avatar Header */}
                <div className="flex flex-col items-center text-center">
                  <div className="w-36 h-36 rounded-full overflow-hidden ring-4 ring-sky-500/35 bg-gradient-to-tr from-sky-500 to-cyan-300 flex items-center justify-center text-white font-bold text-4xl shadow-md">
                    {resolvedAvatarSrc ? (
                      <img
                        src={resolvedAvatarSrc}
                        alt={profile.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{memberInitials}</span>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 font-medium">
                    {isEn ? 'Recommended size 400x400 px' : 'แนะนำรูปขนาด 400x400 px'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarError(null);
                      setShowAvatarModal(true);
                    }}
                    className="mt-2.5 inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>{isEn ? 'Upload / Choose Avatar' : 'อัพโหลดรูป / เลือกรูปประจำตัว'}</span>
                  </button>
                </div>

                {/* Form Rows */}
                <div className="space-y-4 pt-2">
                  {/* Barcode / Username + Change Password Button */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                      {isEn ? 'Member ID' : 'รหัสสมาชิก'}
                    </label>
                    <div className="sm:col-span-9 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                      <input
                        type="text"
                        readOnly
                        value={profile.barcode_nmbr || `#${profile.mbrid}`}
                        className="flex-1 min-w-[160px] px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-sm font-mono tabular-nums cursor-not-allowed"
                      />
                      <button
                        type="button"
                        onClick={() => newPwdInputRef.current?.focus()}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-amber-400 hover:bg-amber-500 text-slate-900 font-bold text-xs sm:text-sm shadow-xs transition whitespace-nowrap cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Change Password' : 'เปลี่ยนรหัสผ่าน'}</span>
                      </button>
                    </div>
                  </div>

                  {/* New Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label
                      htmlFor="member-new-pwd"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isEn ? 'New Password' : 'เปลี่ยนรหัสผ่าน'}
                    </label>
                    <div className="sm:col-span-9 relative">
                      <input
                        ref={newPwdInputRef}
                        id="member-new-pwd"
                        type={showNewPwd ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          setPwdError(null);
                        }}
                        placeholder={
                          isEn
                            ? 'Enter new password (min 4 chars, leave blank to keep)'
                            : 'กรอกรหัสผ่านใหม่ อย่างน้อย 4 ตัวอักษร (เว้นว่างหากไม่เปลี่ยน)'
                        }
                        className="w-full pl-4 pr-11 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPwd((v) => !v)}
                        aria-label="Toggle new password visibility"
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label
                      htmlFor="member-confirm-pwd"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isEn ? 'Confirm Password' : 'ยืนยันรหัสผ่าน'}
                    </label>
                    <div className="sm:col-span-9 relative">
                      <input
                        id="member-confirm-pwd"
                        type={showConfirmPwd ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setPwdError(null);
                        }}
                        placeholder={
                          isEn ? 'Re-enter new password to confirm' : 'กรอกรหัสผ่านใหม่อีกครั้งเพื่อยืนยัน'
                        }
                        className="w-full pl-4 pr-11 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPwd((v) => !v)}
                        aria-label="Toggle confirm password visibility"
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {pwdError && (
                    <div className="sm:pl-[25%] text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{pwdError}</span>
                    </div>
                  )}

                  {/* Prefix + First Name + Last Name (Read-only — contact librarian to modify) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2 sm:gap-4">
                    <label className="sm:col-span-3 sm:pt-2.5 text-sm font-bold text-slate-800 dark:text-slate-200">
                      {isEn ? 'Prefix & Full Name' : 'คำนำหน้า / ชื่อ-สกุล'}
                    </label>
                    <div className="sm:col-span-9 space-y-1.5">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <input
                          type="text"
                          readOnly
                          disabled
                          value={preName && preName !== 'ไม่ระบุ' ? preName : '-'}
                          aria-label="คำนำหน้า"
                          className="sm:col-span-3 px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-sm cursor-not-allowed"
                        />
                        <input
                          type="text"
                          readOnly
                          disabled
                          value={firstName || '-'}
                          aria-label={isEn ? 'First name' : 'ชื่อจริง'}
                          className="sm:col-span-4 px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-sm cursor-not-allowed"
                        />
                        <input
                          type="text"
                          readOnly
                          disabled
                          value={lastName || '-'}
                          aria-label={isEn ? 'Last name' : 'นามสกุล'}
                          className="sm:col-span-5 px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-sm cursor-not-allowed"
                        />
                      </div>
                      <p className="text-[11.5px] text-slate-500 dark:text-slate-400 px-1">
                        {isEn
                          ? 'Prefix, first name, and last name cannot be edited directly. Please contact a librarian if a correction is needed.'
                          : 'ไม่สามารถแก้ไขคำนำหน้า ชื่อ และนามสกุลด้วยตนเองได้ หากต้องการเปลี่ยนแปลงกรุณาติดต่อบรรณารักษ์'}
                      </p>
                    </div>
                  </div>

                  {/* Nickname */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label
                      htmlFor="member-nickname"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isEn ? 'Nickname' : 'ชื่อเล่น'}
                    </label>
                    <div className="sm:col-span-9">
                      <input
                        id="member-nickname"
                        type="text"
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        placeholder={isEn ? 'Enter nickname' : 'ระบุชื่อเล่น'}
                        className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Phone */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label
                      htmlFor="member-phone"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isEn ? 'Phone Number' : 'เบอร์โทร'}
                    </label>
                    <div className="sm:col-span-9">
                      <input
                        id="member-phone"
                        type="tel"
                        value={homePhone}
                        onChange={(e) => setHomePhone(e.target.value)}
                        placeholder={isEn ? 'e.g. 081-234-5678' : 'ระบุเบอร์โทรศัพท์'}
                        className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <label
                      htmlFor="member-email"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200"
                    >
                      {isEn ? 'Email' : 'อีเมล'}
                    </label>
                    <div className="sm:col-span-9">
                      <input
                        id="member-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={isEn ? 'member@example.com' : 'ระบุอีเมลสำหรับติดต่อ'}
                        className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Address */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-start gap-2 sm:gap-4">
                    <label
                      htmlFor="member-address"
                      className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200 sm:pt-2.5"
                    >
                      {isEn ? 'Address' : 'ที่อยู่'}
                    </label>
                    <div className="sm:col-span-9">
                      <textarea
                        id="member-address"
                        rows={3}
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder={isEn ? 'Contact address' : 'ระบุที่อยู่สำหรับติดต่อ'}
                        className="w-full px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                      />
                    </div>
                  </div>

                  {/* Member Type / Class (Read-only badges) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4 pt-1">
                    <span className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                      {isEn ? 'Member Type' : 'ประเภทสมาชิก'}
                    </span>
                    <div className="sm:col-span-9 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{profile.classifyDescription}</span>
                      </span>
                      {(profile.degree || profile.academy) && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold">
                          <span>{profile.degree || profile.academy}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Account Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-4">
                    <span className="sm:col-span-3 text-sm font-bold text-slate-800 dark:text-slate-200">
                      {isEn ? 'Status' : 'สถานะผู้ใช้งาน'}
                    </span>
                    <div className="sm:col-span-9">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold text-white ${
                          isSuspended ? 'bg-rose-600' : 'bg-emerald-600'
                        }`}
                      >
                        {isSuspended ? <XCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        <span>{isSuspended ? 'ระงับชั่วคราว' : 'ใช้งานปกติ'}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bottom Actions */}
                <div className="border-t border-slate-200/80 dark:border-slate-800 pt-6 flex items-center justify-center gap-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-7 py-2.5 rounded-full border border-blue-500 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-semibold text-sm transition cursor-pointer disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    <span>{saving ? 'กำลังบันทึก...' : isEn ? 'Save' : 'บันทึก'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForm}
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-7 py-2.5 rounded-full border border-rose-400 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold text-sm transition cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-4 h-4" />
                    <span>{isEn ? 'Cancel' : 'ยกเลิก'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* ==============================================================
                TAB 2: บัตรประจำตัว (Exact Replica of "พิมพ์บัตรสมาชิกห้องสมุด")
               ============================================================== */}
            {activeSubTab === 'id_card' && (
              <div className="max-w-xl mx-auto space-y-6">
                <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <CreditCard className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      <span>{isEn ? 'Library Member ID Card' : 'บัตรประจำตัวสมาชิกห้องสมุด'}</span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn
                        ? 'Digital library card synced directly with your member account.'
                        : 'รูปแบบเดียวกับบัตรสมาชิกห้องสมุดสำหรับใช้ยืม-คืนและเช็กอินเข้าใช้บริการ'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{isEn ? 'Print Card' : 'พิมพ์บัตรสมาชิก'}</span>
                  </button>
                </div>

                {/* Exact Member Print Card Markup matching CirculationMemberPanel.tsx */}
                <div className="py-4 flex justify-center">
                  <div className="w-full max-w-[390px] bg-white dark:bg-slate-900 border-2 border-slate-800 rounded-xl overflow-hidden shadow-md break-inside-avoid">
                    <div className="bg-slate-900 dark:bg-slate-700 text-white px-4 py-2 flex items-center justify-between">
                      <span className="font-bold text-xs tracking-wide truncate">{libraryNameTh}</span>
                      <span className="text-[10px] text-amber-300 font-semibold shrink-0 ml-2">
                        บัตรสมาชิกห้องสมุด
                      </span>
                    </div>
                    <div className="p-3.5 flex items-center gap-3.5">
                      {resolvedCardAvatarSrc && !cardAvatarFailed ? (
                        <img
                          src={resolvedCardAvatarSrc}
                          alt={profile.fullName}
                          referrerPolicy="no-referrer"
                          onError={() => setCardAvatarFailed(true)}
                          className="w-16 h-20 object-cover rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-20 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex flex-col items-center justify-center font-bold select-none shrink-0">
                          <span className="text-lg">{memberInitials}</span>
                          <span className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                            {profile.barcode_nmbr || `#${profile.mbrid}`}
                          </span>
                        </div>
                      )}
                      <div className="flex-1 min-w-0 text-xs space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">
                          {profile.fullName}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300 truncate">
                          ประเภท: {profile.classifyDescription || '-'}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300 truncate">
                          ระดับชั้น/ห้อง: {profile.degree || profile.academy || '-'}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 text-[11px] tabular-nums">
                          หมดอายุ: {formatThaiDate(profile.expdate || profile.expired_dt)}
                        </div>
                      </div>
                    </div>
                    <div className="px-3.5 pb-2.5 pt-1 border-t border-slate-100 dark:border-slate-800 flex justify-center bg-slate-50 dark:bg-slate-800/60">
                      <MemberCardBarcodeSvg code={profile.barcode_nmbr || String(profile.mbrid)} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ==============================================================
                TAB 3: ประวัติเข้าใช้งาน (Login History)
               ============================================================== */}
            {activeSubTab === 'login_history' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <History className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{isEn ? 'Sign-In History' : 'ประวัติการเข้าสู่ระบบของฉัน'}</span>
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {profile.loginHistory.length} {isEn ? 'records' : 'รายการ'}
                  </span>
                </div>

                {profile.loginHistory.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    {isEn ? 'No sign-in history recorded yet.' : 'ยังไม่มีบันทึกประวัติการเข้าสู่ระบบ'}
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4 w-14 text-center">{isEn ? '#' : 'ลำดับ'}</th>
                            <th className="py-3 px-4">{isEn ? 'Date / Time' : 'วันที่ - เวลา'}</th>
                            <th className="py-3 px-4">{isEn ? 'Detail' : 'รายละเอียด'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                          {paginatedLoginHistory.map((item, idx) => (
                            <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="py-3 px-4 text-xs text-center text-slate-500 tabular-nums">
                                {loginStartIdx + idx + 1}
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                {formatThaiDateTime(item.at)}
                              </td>
                              <td className="py-3 px-4 text-sm text-slate-800 dark:text-slate-200">
                                {item.detail}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <RoundedPagination
                      currentPage={safeLoginPage}
                      totalItems={profile.loginHistory.length}
                      pageSize={loginHistoryPageSize}
                      onPageChange={setLoginHistoryPage}
                      onPageSizeChange={(size) => {
                        setLoginHistoryPageSize(size);
                        setLoginHistoryPage(1);
                      }}
                      accentColor={activeAccent}
                      isEn={isEn}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ==============================================================
                TAB 4: ประวัติแก้ไขข้อมูล (Profile Edit History)
               ============================================================== */}
            {activeSubTab === 'edit_history' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <FileEdit className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{isEn ? 'Profile Edit History' : 'ประวัติการแก้ไขข้อมูลส่วนตัว'}</span>
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {profile.editHistory.length} {isEn ? 'records' : 'รายการ'}
                  </span>
                </div>

                {profile.editHistory.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    {isEn ? 'No profile changes recorded yet.' : 'ยังไม่มีประวัติการแก้ไขข้อมูลส่วนตัว'}
                  </div>
                ) : (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4 w-14 text-center">{isEn ? '#' : 'ลำดับ'}</th>
                            <th className="py-3 px-4">{isEn ? 'Date / Time' : 'วันที่ - เวลา'}</th>
                            <th className="py-3 px-4">{isEn ? 'Action' : 'กิจกรรม'}</th>
                            <th className="py-3 px-4">{isEn ? 'Summary' : 'รายละเอียดการแก้ไข'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                          {paginatedEditHistory.map((item, idx) => (
                            <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="py-3 px-4 text-xs text-center text-slate-500 tabular-nums">
                                {editStartIdx + idx + 1}
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                {formatThaiDateTime(item.at)}
                              </td>
                              <td className="py-3 px-4 text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {item.action}
                              </td>
                              <td className="py-3 px-4 text-sm text-slate-700 dark:text-slate-300">
                                {item.summary}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <RoundedPagination
                      currentPage={safeEditPage}
                      totalItems={profile.editHistory.length}
                      pageSize={editHistoryPageSize}
                      onPageChange={setEditHistoryPage}
                      onPageSizeChange={(size) => {
                        setEditHistoryPageSize(size);
                        setEditHistoryPage(1);
                      }}
                      accentColor={activeAccent}
                      isEn={isEn}
                    />
                  </div>
                )}
              </div>
            )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ====================================================================
          AVATAR PICKER & UPLOAD MODAL
         ==================================================================== */}
      {showAvatarModal && (
        <div
          className="fixed inset-0 z-[100] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAvatarModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <User className="w-4 h-4 text-blue-600" />
                  <span>{isEn ? 'Choose or Upload Avatar' : 'เลือกรูปประจำตัว หรืออัปโหลดรูปภาพ'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'Select a preset character or upload your own photo (PNG, JPG, WebP).'
                    : 'เลือกรูปประจำตัวสำเร็จรูปด้านล่าง หรืออัปโหลดภาพถ่ายของท่านเอง'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Upload Section */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20">
                <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {isEn ? 'Upload from your device' : 'อัปโหลดรูปภาพจากเครื่องของท่าน'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn ? 'Auto-resized to 400x400 px (PNG, JPG, WebP)' : 'ระบบจะปรับขนาดอัตโนมัติที่ 400x400 px'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileAvatarUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition cursor-pointer disabled:opacity-60"
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>{uploadingAvatar ? 'กำลังอัปโหลด...' : isEn ? 'Choose Image' : 'เลือกไฟล์รูปภาพ'}</span>
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl('');
                        setShowAvatarModal(false);
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {isEn ? 'Remove' : 'ลบรูป'}
                    </button>
                  )}
                </div>
              </div>

              {avatarError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{avatarError}</span>
                </div>
              )}

              {/* Preset Avatars Grid */}
              <div>
                <h4 className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-3">
                  {isEn ? 'Preset Avatars' : 'รูปประจำตัวสำเร็จรูป (30 แบบ)'}
                </h4>
                <div className="grid grid-cols-5 sm:grid-cols-6 gap-3">
                  {STAFF_AVATAR_PRESETS.map((preset) => {
                    const presetVal = `preset:${preset.id}`;
                    const selected = imageUrl === presetVal;
                    const src = getPresetAvatarUrl(preset.id);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.label}
                        onClick={() => {
                          setImageUrl(presetVal);
                          setShowAvatarModal(false);
                        }}
                        className={`relative aspect-square rounded-full overflow-hidden border-2 transition cursor-pointer ${
                          selected
                            ? 'border-blue-600 ring-2 ring-blue-400/50 scale-105'
                            : 'border-slate-200 dark:border-slate-700 hover:border-blue-400 hover:scale-105'
                        }`}
                      >
                        <img
                          src={src}
                          alt={preset.label}
                          className="w-full h-full object-cover"
                        />
                        {selected && (
                          <span className="absolute inset-0 bg-blue-600/25 flex items-center justify-center">
                            <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                              <Check className="w-3.5 h-3.5" />
                            </span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import imageCompression from 'browser-image-compression';
import {
  User,
  Image as ImageIcon,
  RefreshCw,
  Save,
  X,
  CheckCircle2,
  XCircle,
  CreditCard,
  History,
  FileEdit,
  ShieldCheck,
  Building2,
  Printer,
  Upload,
  Eye,
  EyeOff,
  Lock,
  Loader2,
  AlertCircle,
  Check,
  ArrowLeft,
} from 'lucide-react';
import type { AdminAuthSession } from './AdminAuthGate';
import {
  STAFF_AVATAR_PRESETS,
  getPresetAvatarUrl,
  resolveStaffAvatarSrc,
} from '../utils/staffAvatars';

interface ProfileHistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
}

interface LoginHistoryEntry {
  id: string;
  at: string;
  detail: string;
}

interface StaffProfileData {
  userid: number;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  avatarUrl: string;
  role: 'admin' | 'librarian';
  grp_id?: number;
  groupName: string;
  groupCode: string;
  branch: string;
  status: string;
  suspended: boolean;
  lastLogin: string;
  permissions: string[];
  editHistory: ProfileHistoryEntry[];
  loginHistory: LoginHistoryEntry[];
}

export type StaffProfileTab = 'personal' | 'id_card' | 'login_history' | 'edit_history';

interface StaffProfilePanelProps {
  session: AdminAuthSession;
  initialTab?: StaffProfileTab;
  libraryNameTh?: string;
  institutionName?: string;
  headerLogoUrl?: string;
  resolvedAccent: string;
  onProfileUpdated: (updatedSession: AdminAuthSession) => void;
  onClose?: () => void;
  onTabChange?: (tab: StaffProfileTab) => void;
}

type ProfileTab = StaffProfileTab;

function formatThaiDateTime(iso: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const StaffProfilePanel: React.FC<StaffProfilePanelProps> = ({
  session,
  initialTab = 'personal',
  libraryNameTh,
  institutionName,
  headerLogoUrl,
  resolvedAccent,
  onProfileUpdated,
  onClose,
  onTabChange,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<ProfileTab>(initialTab);

  useEffect(() => {
    setActiveSubTab(initialTab);
  }, [initialTab]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [profile, setProfile] = useState<StaffProfileData>({
    userid: session.userid || 0,
    username: session.username,
    fullName: session.fullName || session.username,
    email: session.email || '',
    phone: session.phone || '',
    address: session.address || '',
    avatarUrl: session.avatarUrl || '',
    role: session.role,
    grp_id: session.grp_id,
    groupName: session.groupName || '',
    groupCode: session.groupCode || '',
    branch: session.branch || 'ทุกสาขา',
    status: 'ใช้งานปกติ',
    suspended: false,
    lastLogin: '',
    permissions: session.permissions || [],
    editHistory: [],
    loginHistory: [],
  });

  // Editable form draft
  const [fullName, setFullName] = useState(session.fullName || session.username);
  const [phone, setPhone] = useState(session.phone || '');
  const [email, setEmail] = useState(session.email || '');
  const [address, setAddress] = useState(session.address || '');
  const [avatarUrl, setAvatarUrl] = useState(session.avatarUrl || '');

  // Avatar Picker Modal
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline Change Password fields in ประวัติส่วนตัว
  const [showCurrentPwdPrompt, setShowCurrentPwdPrompt] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const currentPwdInputRef = useRef<HTMLInputElement | null>(null);
  const newPwdInputRef = useRef<HTMLInputElement | null>(null);

  const showToastMessage = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  };

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/auth/admin/profile', {
          headers: {
            Authorization: `Bearer ${session.token}`,
          },
        });
        const data = await res.json();
        if (active && res.ok && data?.success && data.profile) {
          const p: StaffProfileData = data.profile;
          setProfile(p);
          setFullName(p.fullName || p.username);
          setPhone(p.phone || '');
          setEmail(p.email || '');
          setAddress(p.address || '');
          setAvatarUrl(p.avatarUrl || '');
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
  }, [session.token]);

  const handleResetForm = () => {
    setFullName(profile.fullName || profile.username);
    setPhone(profile.phone || '');
    setEmail(profile.email || '');
    setAddress(profile.address || '');
    setAvatarUrl(profile.avatarUrl || '');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPwdError(null);
    setShowCurrentPwdPrompt(false);
    showToastMessage('success', 'คืนค่าข้อมูลตามที่บันทึกไว้ล่าสุดแล้ว');
  };

  const syncLocalSystemUsersMetadata = (patch: {
    userid?: number;
    username: string;
    fullName: string;
    email: string;
    phone: string;
    address: string;
    avatarUrl: string;
    lastPasswordReset?: string;
    passwordUpdatedAt?: string;
  }) => {
    try {
      const raw = localStorage.getItem('iab_sys_users');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const unameLower = patch.username.trim().toLowerCase();
      const updated = parsed.map((u: any) => {
        const match =
          String(u?.username || '').trim().toLowerCase() === unameLower ||
          (patch.userid && Number(u?.userid) === patch.userid);
        if (!match) return u;
        const { password: _pwd, pwd: _rawPwd, ...rest } = u || {};
        return {
          ...rest,
          fullName: patch.fullName,
          email: patch.email,
          phone: patch.phone,
          address: patch.address,
          avatarUrl: patch.avatarUrl,
          ...(patch.lastPasswordReset ? { lastPasswordReset: patch.lastPasswordReset } : {}),
          ...(patch.passwordUpdatedAt ? { passwordUpdatedAt: patch.passwordUpdatedAt } : {}),
        };
      });
      localStorage.setItem('iab_sys_users', JSON.stringify(updated));
    } catch {
      // Ignore storage fallback error
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);

    const trimmedFullName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();
    const trimmedAddress = address.trim();

    if (!trimmedFullName) {
      showToastMessage('error', 'กรุณากรอกชื่อ-นามสกุลผู้ใช้งาน');
      return;
    }

    const wantsPasswordChange = Boolean(newPassword || confirmPassword);
    if (wantsPasswordChange) {
      if (newPassword.length < 6 || newPassword.length > 128) {
        const msg = 'รหัสผ่านใหม่ต้องมีความยาว 6–128 ตัวอักษร';
        setPwdError(msg);
        showToastMessage('error', msg);
        newPwdInputRef.current?.focus();
        return;
      }
      if (newPassword !== confirmPassword) {
        const msg = 'รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน';
        setPwdError(msg);
        showToastMessage('error', msg);
        return;
      }
      if (!currentPassword) {
        const msg = 'กรุณากรอกรหัสผ่านปัจจุบันเพื่อยืนยันตัวตนก่อนเปลี่ยนรหัสผ่าน';
        setPwdError(msg);
        setShowCurrentPwdPrompt(true);
        showToastMessage('error', msg);
        window.setTimeout(() => currentPwdInputRef.current?.focus(), 50);
        return;
      }
    }

    const profileChanged =
      trimmedFullName !== (profile.fullName || '') ||
      trimmedPhone !== (profile.phone || '') ||
      trimmedEmail !== (profile.email || '') ||
      trimmedAddress !== (profile.address || '') ||
      avatarUrl !== (profile.avatarUrl || '');

    setSaving(true);
    try {
      let pwdUpdatedInfo: { passwordUpdatedAt?: string; lastPasswordReset?: string } = {};
      let latestEditHistory = profile.editHistory;

      // 1. Update password first if user entered a new password
      if (wantsPasswordChange) {
        const pwdRes = await fetch('/api/auth/admin/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const pwdData = await pwdRes.json().catch(() => ({}));
        if (!pwdRes.ok || !pwdData?.success) {
          const errMsg = pwdData?.error || 'ไม่สามารถเปลี่ยนรหัสผ่านได้';
          setPwdError(errMsg);
          showToastMessage('error', errMsg);
          return;
        }
        if (Array.isArray(pwdData.editHistory)) {
          latestEditHistory = pwdData.editHistory;
          setProfile((prev) => ({ ...prev, editHistory: pwdData.editHistory }));
        }
        pwdUpdatedInfo = {
          passwordUpdatedAt: pwdData.passwordUpdatedAt || new Date().toISOString(),
          lastPasswordReset: pwdData.lastPasswordReset || new Date().toLocaleDateString('th-TH'),
        };
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPwdError(null);
        setShowCurrentPwdPrompt(false);
      }

      // 2. Update profile metadata if not password-only OR if profile fields changed
      if (!wantsPasswordChange || profileChanged) {
        const res = await fetch('/api/auth/admin/profile', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({
            fullName: trimmedFullName,
            phone: trimmedPhone,
            email: trimmedEmail,
            address: trimmedAddress,
            avatarUrl,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          showToastMessage('error', data?.error || 'ไม่สามารถบันทึกข้อมูลส่วนตัวได้');
          return;
        }

        const updated: StaffProfileData = data.profile;
        setProfile(updated);
        setFullName(updated.fullName);
        setPhone(updated.phone);
        setEmail(updated.email);
        setAddress(updated.address);
        setAvatarUrl(updated.avatarUrl);

        const nextSession: AdminAuthSession = {
          ...session,
          token: data.token || session.token,
          expiresAt: data.expiresAt || session.expiresAt,
          userid: updated.userid || session.userid,
          username: updated.username,
          fullName: updated.fullName,
          email: updated.email,
          phone: updated.phone,
          address: updated.address,
          avatarUrl: updated.avatarUrl,
          grp_id: updated.grp_id ?? session.grp_id,
          groupName: updated.groupName || session.groupName,
          groupCode: updated.groupCode || session.groupCode,
          branch: updated.branch || session.branch,
          permissions: updated.permissions || session.permissions,
        };
        onProfileUpdated(nextSession);

        syncLocalSystemUsersMetadata({
          userid: updated.userid,
          username: updated.username,
          fullName: updated.fullName,
          email: updated.email,
          phone: updated.phone,
          address: updated.address,
          avatarUrl: updated.avatarUrl,
          ...pwdUpdatedInfo,
        });

        window.dispatchEvent(
          new CustomEvent('iab_staff_profile_updated', {
            detail: {
              userid: updated.userid,
              username: updated.username,
              fullName: updated.fullName,
              email: updated.email,
              phone: updated.phone,
              address: updated.address,
              avatarUrl: updated.avatarUrl,
              ...pwdUpdatedInfo,
            },
          })
        );

        showToastMessage(
          'success',
          wantsPasswordChange
            ? 'บันทึกข้อมูลส่วนตัว เปลี่ยนรหัสผ่าน และอัปเดตฐานข้อมูลและตั้งค่าผู้ใช้งานระบบเรียบร้อยแล้ว'
            : 'บันทึกข้อมูลส่วนตัวและเชื่อมโยงกับบัญชีผู้ใช้งานระบบเรียบร้อยแล้ว'
        );
      } else {
        // Password-only update
        syncLocalSystemUsersMetadata({
          userid: profile.userid,
          username: profile.username,
          fullName: profile.fullName,
          email: profile.email,
          phone: profile.phone,
          address: profile.address,
          avatarUrl: profile.avatarUrl,
          ...pwdUpdatedInfo,
        });

        window.dispatchEvent(
          new CustomEvent('iab_staff_profile_updated', {
            detail: {
              userid: profile.userid,
              username: profile.username,
              fullName: profile.fullName,
              email: profile.email,
              phone: profile.phone,
              address: profile.address,
              avatarUrl: profile.avatarUrl,
              editHistory: latestEditHistory,
              ...pwdUpdatedInfo,
            },
          })
        );

        showToastMessage(
          'success',
          'เปลี่ยนรหัสผ่านสำเร็จ และอัปเดตลงฐานข้อมูลและตั้งค่าผู้ใช้งานระบบเรียบร้อยแล้ว'
        );
      }
    } catch {
      showToastMessage('error', 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกข้อมูลได้');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError(null);

    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type.toLowerCase())) {
      setAvatarError('รองรับเฉพาะไฟล์ภาพ PNG, JPG หรือ WebP เท่านั้น');
      return;
    }

    setUploadingAvatar(true);
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.14,
        maxWidthOrHeight: 600,
        useWebWorker: true,
        fileType: 'image/webp',
      });
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(compressed);
      });
      if (!dataUrl || dataUrl.length > 340_000) {
        setAvatarError('รูปภาพมีขนาดใหญ่เกินไป กรุณาเลือกรูปภาพที่มีขนาดเล็กลง');
        return;
      }
      setAvatarUrl(dataUrl);
      setShowAvatarModal(false);
      showToastMessage('success', 'อัปโหลดรูปประจำตัวแล้ว กดปุ่ม "บันทึก" เพื่อยืนยันการเปลี่ยนแปลง');
    } catch {
      setAvatarError('ไม่สามารถประมวลผลไฟล์รูปภาพได้ กรุณาลองเลือกไฟล์อื่น');
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const resolvedAvatarSrc = resolveStaffAvatarSrc(avatarUrl);
  const resolvedLogo =
    headerLogoUrl?.trim() || 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';

  return (
    <div className="space-y-5">
      {/* Toast feedback */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-sm font-semibold border ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Main White Card Container matching reference Screenshot #3 */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* Top Tab Navigation */}
        <div className="border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 sm:gap-6">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 py-3.5 pr-3 border-r border-slate-200 dark:border-slate-800 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">กลับ</span>
              </button>
            )}

            {(
              [
                { id: 'personal', label: 'ประวัติส่วนตัว' },
                { id: 'id_card', label: 'บัตรประจำตัว' },
                { id: 'login_history', label: 'ประวัติเข้าใช้งาน' },
                { id: 'edit_history', label: 'ประวัติแก้ไขข้อมูล' },
              ] as { id: ProfileTab; label: string }[]
            ).map((tab) => {
              const isActive = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveSubTab(tab.id);
                    onTabChange?.(tab.id);
                  }}
                  className={`py-4 px-3 text-sm sm:text-[15px] whitespace-nowrap transition-colors border-b-2 cursor-pointer ${
                    isActive
                      ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white font-bold'
                      : 'border-transparent text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-semibold'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-7 h-7 animate-spin" style={{ color: resolvedAccent }} />
            <span className="text-sm font-medium">กำลังโหลดข้อมูลโปรไฟล์ผู้ใช้งาน...</span>
          </div>
        ) : activeSubTab === 'personal' ? (
          /* TAB 1: ประวัติส่วนตัว */
          <form onSubmit={handleSaveProfile} className="p-6 sm:p-10 max-w-4xl mx-auto">
            {/* Avatar Section */}
            <div className="flex flex-col items-center text-center mb-8">
              <div className="relative group">
                <div className="w-36 h-36 sm:w-40 sm:h-40 rounded-full overflow-hidden border-4 border-slate-100 dark:border-slate-800 shadow-md bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] flex items-center justify-center">
                  {resolvedAvatarSrc ? (
                    <img
                      src={resolvedAvatarSrc}
                      alt={fullName || profile.username}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-16 h-16 text-white" />
                  )}
                </div>
              </div>

              <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 mt-3">
                แนะนำรูปขนาด 400x400 px
              </p>

              <button
                type="button"
                onClick={() => {
                  setAvatarError(null);
                  setShowAvatarModal(true);
                }}
                className="mt-2.5 inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-500 hover:bg-blue-600 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>อัพโหลดรูป / เลือกรูปประจำตัว</span>
              </button>
            </div>

            {/* Form Fields */}
            <div className="space-y-4">
              {/* Username + เปลี่ยนรหัสผ่าน */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Username
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <input
                    type="text"
                    value={profile.username}
                    disabled
                    className="flex-1 px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 text-sm font-mono cursor-not-allowed"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPwdError(null);
                      setShowCurrentPwdPrompt(true);
                      window.setTimeout(() => {
                        if (!currentPassword) {
                          currentPwdInputRef.current?.focus();
                        } else {
                          newPwdInputRef.current?.focus();
                        }
                      }, 40);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-500 text-slate-900 font-bold text-sm shadow-xs transition cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>เปลี่ยนรหัสผ่าน</span>
                  </button>
                </div>
              </div>

              {(showCurrentPwdPrompt || Boolean(newPassword || confirmPassword || currentPassword)) && (
                <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-start gap-2 sm:gap-4">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200 pt-2.5 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span>รหัสผ่านปัจจุบัน</span>
                  </label>
                  <div className="space-y-1.5">
                    <div className="relative">
                      <input
                        ref={currentPwdInputRef}
                        type={showPwdFields ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => {
                          setCurrentPassword(e.target.value);
                          if (pwdError) setPwdError(null);
                        }}
                        autoComplete="current-password"
                        placeholder="กรอกรหัสผ่านปัจจุบันเพื่อยืนยันตัวตน"
                        className="w-full px-4 py-2.5 pr-11 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwdFields((v) => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        title={showPwdFields ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                      >
                        {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium px-2">
                      ระบุรหัสผ่านปัจจุบันเพื่อยืนยันตัวตนเมื่อเปลี่ยนรหัสผ่านใหม่
                    </p>
                  </div>
                </div>
              )}

              {/* เปลี่ยนรหัสผ่าน (รหัสผ่านใหม่) */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  เปลี่ยนรหัสผ่าน
                </label>
                <div className="relative">
                  <input
                    ref={newPwdInputRef}
                    type={showPwdFields ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (e.target.value) setShowCurrentPwdPrompt(true);
                      if (pwdError) setPwdError(null);
                    }}
                    autoComplete="new-password"
                    placeholder="กรอกรหัสผ่านใหม่ อย่างน้อย 6 ตัวอักษร (เว้นว่างหากไม่เปลี่ยน)"
                    className="w-full px-4 py-2.5 pr-11 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwdFields((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showPwdFields ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  >
                    {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* ยืนยันรหัสผ่าน */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-start gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200 pt-2.5">
                  ยืนยันรหัสผ่าน
                </label>
                <div className="space-y-1.5">
                  <div className="relative">
                    <input
                      type={showPwdFields ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (e.target.value) setShowCurrentPwdPrompt(true);
                        if (pwdError) setPwdError(null);
                      }}
                      autoComplete="new-password"
                      placeholder="กรอกรหัสผ่านใหม่อีกครั้งเพื่อยืนยัน"
                      className={`w-full px-4 py-2.5 pr-11 rounded-full border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 ${
                        confirmPassword && newPassword !== confirmPassword
                          ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500/30 focus:border-rose-500'
                          : confirmPassword && newPassword === confirmPassword && newPassword.length >= 6
                            ? 'border-emerald-400 dark:border-emerald-600 focus:ring-emerald-500/30 focus:border-emerald-500'
                            : 'border-slate-200 dark:border-slate-700 focus:ring-blue-500/30 focus:border-blue-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwdFields((v) => !v)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      title={showPwdFields ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    >
                      {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {pwdError ? (
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold px-2 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{pwdError}</span>
                    </p>
                  ) : newPassword && confirmPassword ? (
                    newPassword === confirmPassword ? (
                      newPassword.length >= 6 ? (
                        <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold px-2 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>รหัสผ่านใหม่และการยืนยันรหัสผ่านตรงกัน</span>
                        </p>
                      ) : (
                        <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold px-2">
                          รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร
                        </p>
                      )
                    ) : (
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold px-2">
                        รหัสผ่านใหม่และยืนยันรหัสผ่านยังไม่ตรงกัน
                      </p>
                    )
                  ) : null}
                </div>
              </div>

              {/* ชื่อผู้ใช้งาน */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  ชื่อผู้ใช้งาน
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="ระบุชื่อ-นามสกุล"
                  className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* เบอร์โทร */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  เบอร์โทร
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="เช่น 081-919-4562"
                  className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* อีเมล */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  อีเมล
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="เช่น name@iabiqra.ac.th"
                  className="w-full px-4 py-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* ที่อยู่ */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-start gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200 pt-2.5">
                  ที่อยู่
                </label>
                <textarea
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="ระบุที่อยู่สำหรับติดต่อ"
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* กลุ่มผู้ใช้ / สาขาประจำการ (เชื่อมโยงกับบัญชีผู้ใช้งานระบบ) */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  กลุ่มผู้ใช้ / สาขา
                </label>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold border border-indigo-200/70 dark:border-indigo-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {profile.groupName || (profile.role === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                    <Building2 className="w-3.5 h-3.5" />
                    {profile.branch || 'ทุกสาขา'}
                  </span>
                </div>
              </div>

              {/* สถานะผู้ใช้งาน */}
              <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4">
                <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  สถานะผู้ใช้งาน
                </label>
                <div>
                  {profile.suspended ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-rose-500 text-white text-xs font-bold">
                      <XCircle className="w-3.5 h-3.5" />
                      <span>ระงับการใช้งาน</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 text-white text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>ใช้งานปกติ</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Action Buttons matching Screenshot #3 */}
            <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 min-w-[120px] px-6 py-2.5 rounded-full border border-blue-500 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 font-bold text-sm transition cursor-pointer disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? 'กำลังบันทึก...' : 'บันทึก'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetForm}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 min-w-[120px] px-6 py-2.5 rounded-full border border-rose-400 text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-sm transition cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>ยกเลิก</span>
              </button>
            </div>
          </form>
        ) : activeSubTab === 'id_card' ? (
          /* TAB 2: บัตรประจำตัวเจ้าหน้าที่ */
          <div className="p-6 sm:p-10 max-w-2xl mx-auto space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <CreditCard className="w-5 h-5" style={{ color: resolvedAccent }} />
                  บัตรประจำตัวเจ้าหน้าที่ห้องสมุด
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ข้อมูลเชื่อมโยงโดยตรงจากบัญชีผู้ใช้งานระบบ ({profile.username})
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-bold transition cursor-pointer print:hidden"
              >
                <Printer className="w-4 h-4" />
                <span>พิมพ์บัตร</span>
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-lg bg-white dark:bg-slate-950">
              <div
                className="px-6 py-4 text-white flex items-center gap-3"
                style={{ backgroundColor: resolvedAccent }}
              >
                <img
                  src={resolvedLogo}
                  alt="Library Logo"
                  className="w-11 h-11 rounded-xl bg-white p-1 object-contain shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold opacity-90 truncate">
                    {institutionName || 'สถาบันการศึกษาอิบนุอับบาส'}
                  </div>
                  <div className="text-base font-extrabold tracking-tight truncate">
                    {libraryNameTh || 'IAB IQRA LIBRARY'}
                  </div>
                </div>
              </div>

              <div className="p-6 flex flex-col sm:flex-row items-center sm:items-start gap-6">
                <div className="w-28 h-28 rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] flex items-center justify-center shrink-0">
                  {resolvedAvatarSrc ? (
                    <img
                      src={resolvedAvatarSrc}
                      alt={profile.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-12 h-12 text-white" />
                  )}
                </div>

                <div className="flex-1 space-y-2 text-center sm:text-left min-w-0">
                  <div className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                    {profile.fullName}
                  </div>
                  <div className="text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                    {profile.groupName || 'เจ้าหน้าที่ห้องสมุด'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 text-xs text-slate-600 dark:text-slate-300">
                    <div>
                      <span className="font-bold text-slate-400">Username:</span>{' '}
                      <span className="font-mono font-semibold">{profile.username}</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-400">รหัสเจ้าหน้าที่:</span>{' '}
                      <span className="font-mono font-semibold">
                        STF-{String(profile.userid || 1).padStart(4, '0')}
                      </span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-bold text-slate-400">สาขาประจำการ:</span>{' '}
                      <span>{profile.branch || 'ทุกสาขา'}</span>
                    </div>
                    {profile.phone && (
                      <div>
                        <span className="font-bold text-slate-400">โทร:</span> {profile.phone}
                      </div>
                    )}
                    {profile.email && (
                      <div className="truncate">
                        <span className="font-bold text-slate-400">อีเมล:</span> {profile.email}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="px-6 py-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>สิทธิ์เข้าถึงเมนู: {profile.permissions.length} เมนูหลัก</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  สถานะ: {profile.status}
                </span>
              </div>
            </div>
          </div>
        ) : activeSubTab === 'login_history' ? (
          /* TAB 3: ประวัติเข้าใช้งาน */
          <div className="p-6 sm:p-8 max-w-4xl mx-auto space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5" style={{ color: resolvedAccent }} />
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ประวัติการเข้าสู่ระบบของ {profile.fullName}
              </h3>
            </div>
            {profile.loginHistory.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                ยังไม่มีประวัติการเข้าสู่ระบบเพิ่มเติม
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">วัน-เวลา</th>
                      <th className="py-3 px-4">รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {profile.loginHistory.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatThaiDateTime(item.at)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800 dark:text-slate-200">
                          {item.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          /* TAB 4: ประวัติแก้ไขข้อมูล */
          <div className="p-6 sm:p-8 max-w-4xl mx-auto space-y-4">
            <div className="flex items-center gap-2">
              <FileEdit className="w-5 h-5" style={{ color: resolvedAccent }} />
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                ประวัติการแก้ไขข้อมูลส่วนตัวและรหัสผ่าน
              </h3>
            </div>
            {profile.editHistory.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                ยังไม่มีประวัติการแก้ไขข้อมูลส่วนตัว
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">วัน-เวลา</th>
                      <th className="py-3 px-4">รายการ</th>
                      <th className="py-3 px-4">รายละเอียด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {profile.editHistory.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatThaiDateTime(item.at)}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {item.action}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                          {item.summary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* AVATAR PICKER MODAL matching Screenshot #4 */}
      {showAvatarModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAvatarModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2">
                <User className="w-5 h-5" />
                <span>เลือกรูปประจำตัว</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAvatarModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Upload Button */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadAvatarFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-3 px-4 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>
                    {uploadingAvatar
                      ? 'กำลังบีบอัดและเตรียมรูปภาพ...'
                      : 'อัพโหลดรูปประจำตัว ขนาดแนะนำ 600 x 600 pixel'}
                  </span>
                </button>
                {avatarError && (
                  <p className="mt-2 text-xs text-rose-600 dark:text-rose-400 font-medium text-center">
                    {avatarError}
                  </p>
                )}
              </div>

              {/* Divider */}
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200 dark:border-slate-700" />
                <span className="px-3 py-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-md absolute">
                  หรือเลือกรูปประจำตัว
                </span>
              </div>

              {/* 6-column Circular Preset Avatar Grid */}
              <div className="grid grid-cols-5 sm:grid-cols-6 gap-3 pt-1">
                {STAFF_AVATAR_PRESETS.map((preset) => {
                  const presetKey = `preset:${preset.id}`;
                  const isSelected = avatarUrl === presetKey;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      onClick={() => {
                        setAvatarUrl(presetKey);
                        setShowAvatarModal(false);
                      }}
                      className={`relative rounded-full p-0.5 transition transform hover:scale-105 cursor-pointer ${
                        isSelected
                          ? 'ring-3 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900'
                          : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600'
                      }`}
                    >
                      <img
                        src={getPresetAvatarUrl(preset.id)}
                        alt={preset.label}
                        className="w-full aspect-square rounded-full object-cover"
                      />
                      {isSelected && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {avatarUrl && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarUrl('');
                      setShowAvatarModal(false);
                    }}
                    className="text-xs font-semibold text-rose-500 hover:text-rose-600 cursor-pointer"
                  >
                    ล้างรูปประจำตัว (ใช้ไอคอนเริ่มต้น)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

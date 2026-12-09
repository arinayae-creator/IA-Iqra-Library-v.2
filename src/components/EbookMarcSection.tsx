import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  FileText,
  HardDrive,
  Link2,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  deleteEbookFromGoogleDrive,
  getGoogleDriveAccessToken,
  getGoogleDriveUser,
  GOOGLE_DRIVE_EBOOK_FOLDER_ID,
  initGoogleDriveAuth,
  signInGoogleDrive,
  signOutGoogleDrive,
  uploadEbookToGoogleDrive,
  validateEbookUploadFile,
} from '../utils/googleDriveAuth';

export interface EbookFormState {
  tag_538: string;
  tag_856_url: string;
  tag_856_label: string;
  file_name: string;
  drive_file_id: string;
  drive_folder_id: string;
  mime_type: string;
  file_size: number;
  loan_days: number;
}

export const createEmptyEbookFormState = (): EbookFormState => ({
  tag_538: '',
  tag_856_url: '',
  tag_856_label: '',
  file_name: '',
  drive_file_id: '',
  drive_folder_id: GOOGLE_DRIVE_EBOOK_FOLDER_ID,
  mime_type: '',
  file_size: 0,
  loan_days: 7,
});

interface EbookMarcSectionProps {
  value: EbookFormState;
  onChange: (next: EbookFormState) => void;
  variant?: 'add' | 'edit';
  isLoadingExisting?: boolean;
  onNotice?: (message: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const TAG_538_PRESETS = [
  'ไฟล์ PDF / อ่านผ่านระบบยืมอ่าน E-book ห้องสมุด (ต้องเข้าสู่ระบบสมาชิก)',
  'E-book ออนไลน์ / รองรับการอ่านบนเว็บเบราว์เซอร์สำหรับสมาชิกห้องสมุด',
  'เอกสารอิเล็กทรอนิกส์ (PDF/Image) / สงวนสิทธิ์การดาวน์โหลดต้นฉบับ',
];

export const EbookMarcSection: React.FC<EbookMarcSectionProps> = ({
  value,
  onChange,
  variant = 'add',
  isLoadingExisting = false,
  onNotice,
}) => {
  const [driveUser, setDriveUser] = useState<User | null>(() => getGoogleDriveUser());
  const [hasDriveToken, setHasDriveToken] = useState<boolean>(() => Boolean(getGoogleDriveAccessToken()));
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveSuccessMsg, setDriveSuccessMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Explicit confirmation dialog state before modifying/deleting an existing Google Drive file
  const [confirmModal, setConfirmModal] = useState<
    | null
    | {
        mode: 'delete';
        fileName: string;
        driveFileId: string;
      }
    | {
        mode: 'replace';
        oldFileName: string;
        oldDriveFileId: string;
        nextFile: File;
      }
  >(null);
  const [isExecutingDriveDelete, setIsExecutingDriveDelete] = useState(false);

  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      (user) => {
        setDriveUser(user);
        setHasDriveToken(Boolean(getGoogleDriveAccessToken()));
      },
      () => {
        setDriveUser(getGoogleDriveUser());
        setHasDriveToken(Boolean(getGoogleDriveAccessToken()));
      }
    );
    return () => unsub();
  }, []);

  const handleGoogleSignIn = async () => {
    setDriveError(null);
    setDriveSuccessMsg(null);
    setIsSigningInGoogle(true);
    try {
      const { user } = await signInGoogleDrive();
      setDriveUser(user);
      setHasDriveToken(true);
      setDriveSuccessMsg(`เชื่อมต่อ Google Drive (${user.email || user.displayName || 'บัญชี Google'}) สำเร็จแล้ว`);
    } catch (err: any) {
      setDriveError(err?.message || 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setDriveError(null);
    setDriveSuccessMsg(null);
    try {
      await signOutGoogleDrive();
      setDriveUser(null);
      setHasDriveToken(false);
    } catch (err: any) {
      setDriveError(err?.message || 'ไม่สามารถออกจากระบบ Google ได้');
    }
  };

  const performActualUpload = async (file: File) => {
    setDriveError(null);
    setDriveSuccessMsg(null);
    setIsUploading(true);
    setUploadProgress(5);
    try {
      if (!getGoogleDriveAccessToken()) {
        const { user } = await signInGoogleDrive();
        setDriveUser(user);
        setHasDriveToken(true);
      }

      const uploaded = await uploadEbookToGoogleDrive(file, (pct) => {
        setUploadProgress(pct);
      });

      const nextTag538 =
        value.tag_538.trim() ||
        `ไฟล์ ${uploaded.fileName.toLowerCase().endsWith('.pdf') ? 'PDF' : 'E-book'} / อ่านผ่านระบบยืมอ่าน E-book ห้องสมุด (ต้องเข้าสู่ระบบสมาชิก)`;
      const nextLabel = value.tag_856_label.trim() || 'ยืมอ่าน E-book ผ่านระบบห้องสมุด';

      onChange({
        ...value,
        tag_538: nextTag538,
        tag_856_label: nextLabel,
        file_name: uploaded.fileName,
        drive_file_id: uploaded.driveFileId,
        drive_folder_id: uploaded.folderId,
        mime_type: uploaded.mimeType,
        file_size: uploaded.fileSize,
      });

      setDriveSuccessMsg(`อัปโหลดไฟล์ "${uploaded.fileName}" ไปยัง Google Drive สำเร็จแล้ว (รอการกดบันทึกบรรณานุกรม)`);
      if (onNotice) {
        onNotice(`อัปโหลดไฟล์ E-book "${uploaded.fileName}" เข้าสู่ Google Drive เรียบร้อยแล้ว`);
      }
    } catch (err: any) {
      if (err?.message === 'NEED_GOOGLE_AUTH') {
        setDriveError('กรุณาคลิก "Sign in with Google" เพื่อเชื่อมต่อ Google Drive ก่อนอัปโหลดไฟล์');
      } else {
        setDriveError(err?.message || 'อัปโหลดไฟล์ไปยัง Google Drive ไม่สำเร็จ');
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDriveError(null);
    const validationErr = validateEbookUploadFile(file);
    if (validationErr) {
      setDriveError(validationErr);
      e.target.value = '';
      return;
    }

    // If a Google Drive file is already attached, ask for explicit confirmation before replacing it
    if (value.drive_file_id && value.file_name) {
      setConfirmModal({
        mode: 'replace',
        oldFileName: value.file_name,
        oldDriveFileId: value.drive_file_id,
        nextFile: file,
      });
      e.target.value = '';
      return;
    }

    await performActualUpload(file);
  };

  const handleConfirmModalAction = async () => {
    if (!confirmModal) return;
    setIsExecutingDriveDelete(true);
    setDriveError(null);
    try {
      if (confirmModal.mode === 'delete') {
        // Attempt Drive file removal if user is signed in with Drive scope; otherwise unlink metadata cleanly
        if (getGoogleDriveAccessToken() && confirmModal.driveFileId) {
          try {
            await deleteEbookFromGoogleDrive(confirmModal.driveFileId);
          } catch (driveErr: any) {
            setDriveError(
              `ยกเลิกการแนบไฟล์ในฟอร์มแล้ว (หมายเหตุ Google Drive: ${driveErr?.message || 'ไม่สามารถลบไฟล์ต้นฉบับได้'})`
            );
          }
        }
        onChange({
          ...value,
          file_name: '',
          drive_file_id: '',
          mime_type: '',
          file_size: 0,
        });
        setDriveSuccessMsg(`นำไฟล์ "${confirmModal.fileName}" ออกจากรายการบรรณานุกรมแล้ว (กดบันทึกเพื่อยืนยัน)`);
        setConfirmModal(null);
      } else if (confirmModal.mode === 'replace') {
        const { oldDriveFileId, nextFile } = confirmModal;
        setConfirmModal(null);
        await performActualUpload(nextFile);
        if (getGoogleDriveAccessToken() && oldDriveFileId) {
          try {
            await deleteEbookFromGoogleDrive(oldDriveFileId);
          } catch {
            // Non-fatal if old file cleanup fails
          }
        }
      }
    } finally {
      setIsExecutingDriveDelete(false);
    }
  };

  const hasAttachedEbook = Boolean(value.drive_file_id || value.tag_856_url.trim());

  return (
    <div
      className={
        variant === 'add'
          ? 'md:col-span-3 rounded-2xl border border-teal-200/80 dark:border-teal-800/70 bg-gradient-to-br from-teal-50/60 via-white to-sky-50/40 dark:from-teal-950/35 dark:via-slate-900 dark:to-sky-950/25 p-4 sm:p-5 space-y-4 shadow-2xs'
          : 'rounded-xl border border-teal-200/80 dark:border-teal-800/70 bg-teal-50/35 dark:bg-teal-950/25 p-4 space-y-3.5'
      }
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-200/70 dark:border-teal-800/60 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-xs shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-extrabold text-teal-950 dark:text-teal-100 flex items-center gap-2">
              <span>ข้อมูล E-book และทรัพยากรอิเล็กทรอนิกส์ (MARC Tag 538 &amp; 856)</span>
              {hasAttachedEbook && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  เปิดให้สมาชิกยืมอ่าน E-book
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
              ระบุลิงก์ URL หรืออัปโหลดไฟล์ E-book เพื่อเปิดให้สมาชิกห้องสมุดที่เข้าสู่ระบบยืมอ่านผ่านหน้าเว็บได้อย่างปลอดภัย
            </p>
          </div>
        </div>
        {isLoadingExisting && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            กำลังโหลดข้อมูล E-book...
          </span>
        )}
      </div>

      {/* Tag 538: System Details Note */}
      <div className="space-y-1.5">
        <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
          538 $a หมายเหตุรายละเอียดระบบในการเข้าถึง (System Details Note)
        </label>
        <input
          type="text"
          value={value.tag_538}
          onChange={(e) => onChange({ ...value, tag_538: e.target.value })}
          placeholder="เช่น ไฟล์ PDF / อ่านผ่านระบบยืมอ่าน E-book ห้องสมุด (ต้องเข้าสู่ระบบสมาชิก)"
          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 outline-none"
        />
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">ข้อความแนะนำ:</span>
          {TAG_538_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onChange({ ...value, tag_538: preset })}
              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-900/40 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300 cursor-pointer transition"
            >
              {preset.slice(0, 38)}...
            </button>
          ))}
        </div>
      </div>

      {/* Tag 856: E-book URL & Display Text */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-7 space-y-1.5">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Link2 className="w-3.5 h-3.5 text-teal-600" />
            <span>856 $u ลิงก์ URL เข้าถึง E-book (ซ่อนจากผู้ใช้งานหน้าบ้าน)</span>
          </label>
          <input
            type="url"
            value={value.tag_856_url}
            onChange={(e) => onChange({ ...value, tag_856_url: e.target.value })}
            placeholder="https://... (ลิงก์ไฟล์ PDF หรือ E-book ออนไลน์ — หากอัปโหลดไฟล์ด้านล่างสามารถเว้นว่างได้)"
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-mono focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 outline-none"
          />
        </div>
        <div className="md:col-span-3 space-y-1.5">
          <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
            856 $y ข้อความอธิบายลิงก์
          </label>
          <input
            type="text"
            value={value.tag_856_label}
            onChange={(e) => onChange({ ...value, tag_856_label: e.target.value })}
            placeholder="เช่น ยืมอ่าน E-book ออนไลน์"
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 outline-none"
          />
        </div>
        <div className="md:col-span-2 space-y-1.5">
          <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
            กำหนดยืม (วัน)
          </label>
          <input
            type="number"
            min={1}
            max={60}
            value={value.loan_days || 7}
            onChange={(e) =>
              onChange({
                ...value,
                loan_days: Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 7)),
              })
            }
            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold text-center focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 outline-none"
          />
        </div>
      </div>

      {/* Google Drive E-book File Upload Box */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/90 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                อัปโหลดไฟล์ E-book เก็บต้นฉบับบน Google Drive (บันทึกชื่อไฟล์ลง Supabase)
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                โฟลเดอร์ปลายทาง: {GOOGLE_DRIVE_EBOOK_FOLDER_ID}
              </div>
            </div>
          </div>

          {/* Official Google Sign-In / Connected Account Controls */}
          <div className="flex items-center gap-2">
            {hasDriveToken && driveUser ? (
              <>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="max-w-[180px] truncate">{driveUser.email || driveUser.displayName || 'เชื่อมต่อแล้ว'}</span>
                </span>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition"
                >
                  <LogOut className="w-3 h-3" />
                  ออกจาก Google
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isSigningInGoogle}
                onClick={handleGoogleSignIn}
                className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-[#1f1f1f] border border-[#747775] text-xs font-medium shadow-2xs cursor-pointer disabled:opacity-60 transition"
              >
                {isSigningInGoogle ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        </div>

        {/* Upload Button & Current Attached File Card */}
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.epub,.txt,.png,.jpg,.jpeg,.webp"
            onChange={handleFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer transition"
          >
            {isUploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CloudUpload className="w-4 h-4" />
            )}
            <span>{value.drive_file_id ? 'เปลี่ยนไฟล์ E-book ใหม่' : 'เลือกไฟล์อัปโหลดเข้า Google Drive'}</span>
          </button>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            รองรับไฟล์ PDF (แนะนำ), EPUB, TXT, รูปภาพ ขนาดไม่เกิน 40 MB
          </span>
        </div>

        {/* Upload Progress Bar */}
        {isUploading && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-teal-700 dark:text-teal-300">
              <span>กำลังอัปโหลดไฟล์เข้าสู่ Google Drive...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-teal-600 transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Attached File Summary */}
        {value.drive_file_id && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                  {value.file_name || 'ไฟล์ E-book ที่แนบไว้'}
                </div>
                <div className="text-[10px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
                  <span>ชนิด: {value.mime_type || 'application/pdf'}</span>
                  <span>•</span>
                  <span>ขนาด: {formatBytes(value.file_size)}</span>
                  <span>•</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                    จัดเก็บต้นฉบับใน Google Drive แล้ว
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setConfirmModal({
                  mode: 'delete',
                  fileName: value.file_name || 'ไฟล์ E-book',
                  driveFileId: value.drive_file_id,
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold cursor-pointer transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ลบไฟล์แนบ
            </button>
          </div>
        )}

        {/* Alerts */}
        {driveError && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{driveError}</span>
          </div>
        )}
        {driveSuccessMsg && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{driveSuccessMsg}</span>
          </div>
        )}
      </div>

      {/* Security & Access Policy Note */}
      <div className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100/70 dark:bg-slate-800/60 px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/70">
        <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-slate-800 dark:text-slate-100">การคุ้มครองสิทธิ์ไฟล์ E-book:</span>{' '}
          หน้าบ้าน OPAC จะแสดงปุ่มยืมอ่าน E-book เฉพาะหนังสือที่แนบลิงก์หรือไฟล์ไว้เท่านั้น โดยสมาชิกต้องเข้าสู่ระบบก่อนจึงจะยืมและเปิดอ่านผ่านตัวอ่านในระบบได้ และจะไม่มีการเปิดเผยลิงก์ต้นฉบับหรือไฟล์ Google Drive ให้ผู้ใช้งานเข้าถึงโดยตรง
          <span className="inline-flex items-center gap-0.5 ml-1.5 text-teal-700 dark:text-teal-300 font-semibold">
            <Lock className="w-3 h-3" />
            Protected Reader
          </span>
        </div>
      </div>

      {/* Mandatory Confirmation Dialog for Deleting / Replacing Google Drive File */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>
                  {confirmModal.mode === 'delete'
                    ? 'ยืนยันการลบไฟล์ E-book จาก Google Drive'
                    : 'ยืนยันการเปลี่ยนทับไฟล์ E-book เดิม'}
                </span>
              </div>
              <button
                type="button"
                disabled={isExecutingDriveDelete}
                onClick={() => setConfirmModal(null)}
                className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
              {confirmModal.mode === 'delete' ? (
                <p>
                  ท่านต้องการลบไฟล์แนบ <span className="font-bold text-slate-900 dark:text-white">&ldquo;{confirmModal.fileName}&rdquo;</span> ออกจากรายการบรรณานุกรม (รวมถึงลบไฟล์ต้นฉบับบน Google Drive หากเชื่อมต่อบัญชีไว้) ใช่หรือไม่?
                </p>
              ) : (
                <p>
                  รายการนี้มีไฟล์เดิมคือ <span className="font-bold text-slate-900 dark:text-white">&ldquo;{confirmModal.oldFileName}&rdquo;</span> อยู่แล้ว ต้องการอัปโหลดไฟล์ใหม่ <span className="font-bold text-teal-700 dark:text-teal-300">&ldquo;{confirmModal.nextFile.name}&rdquo;</span> เข้ามาแทนที่และลบไฟล์เดิมบน Google Drive ใช่หรือไม่?
                </p>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                การดำเนินการนี้จะแก้ไขไฟล์ใน Google Drive โดยตรง โปรดตรวจสอบให้แน่ใจก่อนกดยืนยัน
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={isExecutingDriveDelete}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isExecutingDriveDelete}
                onClick={handleConfirmModalAction}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {isExecutingDriveDelete && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{confirmModal.mode === 'delete' ? 'ยืนยันการลบไฟล์' : 'ยืนยันการเปลี่ยนไฟล์'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

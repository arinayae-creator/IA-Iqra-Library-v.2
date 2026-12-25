import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Bookmark,
  ChevronDown,
  Clock,
  CreditCard,
  Database,
  ExternalLink,
  Library,
  LogIn,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Power,
  Sun,
  User,
  UserCheck,
  Globe,
  Lock,
  MessageSquare
} from 'lucide-react';
import defaultHeaderBannerImg from '../assets/images/library_header_banner_1795332126353.jpg';
import { SystemScreenConfig } from '../types/systemAdminPortal';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';
import type { StaffProfileTab } from './StaffProfilePanel';

export type UiLanguage = 'th' | 'en';
export type UiTheme = 'light' | 'dark';
export type LoginPortalCategory = 'student_staff' | 'external' | 'librarian_admin';
export type AppUserRole = 'user' | 'librarian' | 'admin';

interface PageHeaderBannerProps {
  uiLang: UiLanguage;
  onChangeLang: (lang: UiLanguage) => void;
  uiTheme: UiTheme;
  onToggleTheme: () => void;
  role: AppUserRole;
  onChangeRole: (role: AppUserRole) => void;
  screenConfig?: SystemScreenConfig;
  libraryNameTh?: string;
  libraryNameEn?: string;
  institutionName?: string;
  headerLogoUrl?: string;
  openTimeWeekday?: string;
  showOperatingHours?: boolean;
  showHeaderLogo?: boolean;
  showHeaderTitle?: boolean;
  totalBooksCount: number;
  totalCopiesCount?: number;
  isSyncingSupabase?: boolean;
  onSyncSupabase: () => void;
  loggedInUser: string | null;
  loggedInGroupName?: string;
  userProfile?: {
    username: string;
    fullName: string;
    email?: string;
    groupName?: string;
    branch?: string;
    avatarUrl?: string;
  };
  onOpenMyProfile?: (tab?: StaffProfileTab) => void;
  canSwitchRole?: boolean;
  loginButtonEnabled?: boolean;
  onOpenLoginModal: (portalCategory: LoginPortalCategory) => void;
  onLogout: () => void;
  onNavigateCatalog: () => void;
  publicOpacMode?: boolean;
  onNavigateToAdmin?: () => void;
  onNavigateToPublicOpac?: () => void;
  memberProfile?: {
    mbrid: number;
    barcode_nmbr: string;
    fullName: string;
    classifyDescription: string;
    email?: string;
    image_url?: string;
  } | null;
  onOpenMemberProfile?: (tab?: StaffProfileTab) => void;
  onOpenMemberBookshelf?: () => void;
  onOpenMemberMyList?: () => void;
  onMemberLogout?: () => void;
  memberNotificationBell?: React.ReactNode;
  adminNotificationBell?: React.ReactNode;
  adminChatUnreadCount?: number;
  onOpenAdminChat?: () => void;
  memberChatUnreadCount?: number;
  onOpenMemberChat?: () => void;
  showMemberChatButton?: boolean;
  hideBannerOnMobile?: boolean;
}

const UkFlagIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-4' }) => (
  <svg viewBox="0 0 60 36" className={className} aria-hidden="true">
    <clipPath id="uk-clip">
      <rect width="60" height="36" rx="1.5" />
    </clipPath>
    <g clipPath="url(#uk-clip)">
      <rect width="60" height="36" fill="#012169" />
      <path d="M0,0 L60,36 M60,0 L0,36" stroke="#FFFFFF" strokeWidth="6" />
      <path d="M0,0 L60,36 M60,0 L0,36" stroke="#C8102E" strokeWidth="3" />
      <path d="M30,0 V36 M0,18 H60" stroke="#FFFFFF" strokeWidth="10" />
      <path d="M30,0 V36 M0,18 H60" stroke="#C8102E" strokeWidth="6" />
    </g>
  </svg>
);

const ThaiFlagIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-4' }) => (
  <svg viewBox="0 0 60 36" className={className} aria-hidden="true">
    <rect width="60" height="36" rx="1.5" fill="#A51931" />
    <rect y="6" width="60" height="24" fill="#F4F5F8" />
    <rect y="12" width="60" height="12" fill="#2D2A4A" />
  </svg>
);

export const PageHeaderBanner: React.FC<PageHeaderBannerProps> = ({
  uiLang,
  onChangeLang,
  uiTheme,
  onToggleTheme,
  role,
  onChangeRole,
  screenConfig,
  libraryNameTh,
  libraryNameEn,
  institutionName,
  headerLogoUrl,
  openTimeWeekday,
  showOperatingHours = true,
  showHeaderLogo = true,
  showHeaderTitle = true,
  totalBooksCount,
  totalCopiesCount = 0,
  isSyncingSupabase = false,
  onSyncSupabase,
  loggedInUser,
  loggedInGroupName,
  userProfile,
  onOpenMyProfile,
  canSwitchRole = false,
  loginButtonEnabled = true,
  onOpenLoginModal,
  onLogout,
  onNavigateCatalog,
  publicOpacMode = false,
  onNavigateToAdmin,
  onNavigateToPublicOpac,
  memberProfile = null,
  onOpenMemberProfile,
  onOpenMemberBookshelf,
  onOpenMemberMyList,
  onMemberLogout,
  memberNotificationBell,
  adminNotificationBell,
  adminChatUnreadCount = 0,
  onOpenAdminChat,
  memberChatUnreadCount = 0,
  onOpenMemberChat,
  showMemberChatButton = false,
  hideBannerOnMobile = false
}) => {
  const [openMenu, setOpenMenu] = useState<'preview' | 'profile' | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const resolvedProfileAvatar = resolveStaffAvatarSrc(userProfile?.avatarUrl);
  const profileDisplayName =
    userProfile?.fullName?.trim() || userProfile?.username || loggedInUser || 'ผู้ใช้งานระบบ';
  const profileDisplayRole =
    userProfile?.groupName?.trim() || loggedInGroupName || (role === 'admin' ? 'ผู้ดูแลระบบ' : 'บรรณารักษ์');
  const profileDisplayEmail = userProfile?.email?.trim() || userProfile?.username || '';
  const profileInitials = profileDisplayName.slice(0, 2).toUpperCase();

  const resolvedMemberAvatar = resolveStaffAvatarSrc(memberProfile?.image_url);
  const memberDisplayName = memberProfile?.fullName?.trim() || memberProfile?.barcode_nmbr || 'สมาชิกห้องสมุด';
  const memberCodeLabel = memberProfile?.barcode_nmbr?.trim() || (memberProfile ? `#${memberProfile.mbrid}` : '');
  const memberTypeLabel = memberProfile?.classifyDescription?.trim() || 'สมาชิกห้องสมุด';
  const memberEmailLabel = memberProfile?.email?.trim() || '';
  const memberInitials = memberDisplayName.slice(0, 2).toUpperCase();

  useEffect(() => {
    setBannerImgFailed(false);
  }, [screenConfig?.bannerImageUrl]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const isEn = uiLang === 'en';
  const isDark = uiTheme === 'dark';

  const utilityBarBg = isDark
    ? (screenConfig?.utilityBarBgColor && screenConfig.utilityBarBgColor !== '#2b52a7'
        ? screenConfig.utilityBarBgColor
        : '#0f172a')
    : (screenConfig?.utilityBarBgColor || '#2b52a7');
  const bannerOverlay = screenConfig?.bannerOverlayColor || '#121629';
  const resolvedAccent = screenConfig?.customAccentColor || '#d97706';
  const bannerImgSrc = screenConfig?.bannerImageUrl?.trim()
    ? screenConfig.bannerImageUrl.trim()
    : defaultHeaderBannerImg;
  const resolvedLogoSrc =
    screenConfig?.bannerLogoUrl?.trim() ||
    headerLogoUrl ||
    'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png';

  const displayTitle = isEn
    ? 'IAB IQRA LIBRARY'
    : screenConfig?.bannerTitle?.trim() || libraryNameTh || 'IAB IQRA LIBRARY';
  const displaySubtitle = isEn
    ? 'Smart Academic Library & Digital Archive · Ibn Abbas Institute'
    : screenConfig?.bannerSubtitle?.trim() ||
      `${libraryNameEn || 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก'} · ${institutionName || 'สถาบันการศึกษาอิบนุอับบาส'}`;
  const displayBadge =
    screenConfig?.bannerBadgeText?.trim() || 'MARC 21 · OPAC · AI Cataloging';

  const hoursLabel = isEn
    ? 'Open: Mon - Fri 08:00 - 17:00'
    : `เปิดบริการ: ${openTimeWeekday || 'จันทร์ - ศุกร์ 08:00 - 17:00 น.'}`;

  const bannerPadClass =
    screenConfig?.bannerHeightMode === 'compact'
      ? 'py-3 sm:py-3.5'
      : screenConfig?.bannerHeightMode === 'tall'
        ? 'py-6 sm:py-8'
        : 'py-4 sm:py-5';

  const showPreviewDropdown =
    !publicOpacMode &&
    (screenConfig?.showMarc21PreviewBadge !== false ||
      screenConfig?.showSupabaseSyncButton !== false);

  return (
    <div className="print:hidden relative w-full text-white" style={{ backgroundColor: bannerOverlay }}>
      {/* TOP UTILITY STRIP: บทบาท ▾ | Preview ▾ | EN/TH Flags */}
      <div
        ref={menuContainerRef}
        className="relative z-50 border-b border-white/15 text-white transition-colors"
        style={{ backgroundColor: utilityBarBg, paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 min-h-11 py-1 flex items-center justify-between gap-4">
          {/* Left quiet institutional caption */}
          <div className="hidden md:flex items-center gap-2 text-xs text-blue-100/90 truncate">
            <span>{institutionName || (isEn ? 'Ibn Abbas Academic Institute' : 'สถาบันการศึกษาอิบนุอับบาส')}</span>
            {showOperatingHours && (
              <>
                <span aria-hidden="true" className="text-blue-200/60">·</span>
                <span className="truncate">{hoursLabel}</span>
              </>
            )}
          </div>

          {/* Right Utility Controls: Staff Portal | Preview ▼ | [UK][TH] | Profile Avatar */}
          <div className="flex items-center gap-2 sm:gap-3.5 ml-auto text-xs sm:text-[13px] font-medium">
            {/* 0.5 Portal Switcher: Staff Portal (/admin) on public OPAC */}
            {publicOpacMode && onNavigateToAdmin && (
              <button
                type="button"
                onClick={onNavigateToAdmin}
                className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-md bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>{isEn ? 'Staff Back-Office' : 'สำหรับเจ้าหน้าที่'}</span>
              </button>
            )}

            {/* 2. Preview Dropdown (replacing บุคคลภายนอก -> houses MARC21 Preview & ฐานข้อมูล Supabase) */}
            {showPreviewDropdown && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'preview' ? null : 'preview'))}
                  aria-expanded={openMenu === 'preview'}
                  className="inline-flex items-center gap-1.5 py-1.5 px-2 rounded-md text-white hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Preview</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      openMenu === 'preview' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {openMenu === 'preview' && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                    <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-[11px] font-bold text-slate-400">
                        {isEn ? 'Preview & Database Tools' : 'เครื่องมือ Preview และฐานข้อมูล'}
                      </p>
                    </div>

                    {screenConfig?.showMarc21PreviewBadge !== false && (
                      <a
                        href="https://ais-pre-cixcmspiytr5hozs4mesz5-681517703334.asia-southeast1.run.app"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setOpenMenu(null)}
                        className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center justify-between gap-2 text-emerald-800 dark:text-emerald-300 font-bold cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <ExternalLink className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>MARC21 (Preview)</span>
                        </span>
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          {isEn ? 'Open' : 'เปิดหน้าหลัก'}
                        </span>
                      </a>
                    )}

                    {screenConfig?.showSupabaseSyncButton !== false && (
                      <button
                        type="button"
                        disabled={isSyncingSupabase}
                        onClick={() => {
                          setOpenMenu(null);
                          onSyncSupabase();
                        }}
                        className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/40 flex items-center justify-between gap-2 text-indigo-800 dark:text-indigo-300 font-semibold cursor-pointer disabled:opacity-60"
                      >
                        <span className="flex items-center gap-2">
                          <Database
                            className={`w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 ${
                              isSyncingSupabase ? 'animate-spin' : ''
                            }`}
                          />
                          <span>{isEn ? 'Supabase Database' : 'ฐานข้อมูล Supabase'}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-900 dark:text-indigo-200 font-mono text-[11px] tabular-nums">
                          {totalBooksCount > 0 ? totalBooksCount.toLocaleString() : '2,452'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 3. Flag Language Switcher ([UK Flag] [Thai Flag]) */}
            <div
              className="flex items-center gap-1 pl-2 border-l border-white/25"
              role="group"
              aria-label={isEn ? 'Language switcher' : 'เปลี่ยนภาษา'}
            >
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                title="English"
                aria-label="Switch language to English"
                aria-pressed={uiLang === 'en'}
                className={`p-0.5 rounded-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  uiLang === 'en'
                    ? 'ring-2 ring-amber-300 opacity-100 scale-105'
                    : 'opacity-80 hover:opacity-100'
                }`}
              >
                <UkFlagIcon className="w-6 h-4 rounded-[2px] shadow-xs block" />
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('th')}
                title="ภาษาไทย"
                aria-label="เปลี่ยนเป็นภาษาไทย"
                aria-pressed={uiLang === 'th'}
                className={`p-0.5 rounded-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  uiLang === 'th'
                    ? 'ring-2 ring-amber-300 opacity-100 scale-105'
                    : 'opacity-80 hover:opacity-100'
                }`}
              >
                <ThaiFlagIcon className="w-6 h-4 rounded-[2px] shadow-xs block" />
              </button>
            </div>

            {/* 4. Top-Right Staff Private Chat & Notification Bell (beside Language Switcher) */}
            {!publicOpacMode && (onOpenAdminChat || adminNotificationBell) && (
              <div className="flex items-center gap-1.5 pl-2 border-l border-white/25">
                {onOpenAdminChat && (
                  <button
                    type="button"
                    onClick={onOpenAdminChat}
                    aria-label={
                      isEn
                        ? `Private chat (${adminChatUnreadCount} unread)`
                        : `แชตส่วนตัวกับสมาชิก (${adminChatUnreadCount} ข้อความใหม่)`
                    }
                    title={isEn ? 'Private Chat with Members' : 'แชตส่วนตัวกับสมาชิก'}
                    className="relative inline-flex items-center justify-center w-8 h-8 rounded-lg text-white/95 hover:bg-white/15 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                  >
                    <MessageSquare className="w-4 h-4" />
                    {adminChatUnreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none tabular-nums shadow-sm ring-1 ring-white/90">
                        <span className="absolute inset-0 rounded-full bg-rose-500 animate-ping opacity-45 pointer-events-none" />
                        <span className="relative">{adminChatUnreadCount > 99 ? '99+' : adminChatUnreadCount}</span>
                      </span>
                    )}
                  </button>
                )}
                {adminNotificationBell}
              </div>
            )}

            {/* 5. Top-Right Staff Profile Avatar & Dropdown Popover (beside Language Switcher) */}
            {!publicOpacMode && userProfile && (
              <div className="relative flex items-center pl-2.5 border-l border-white/25">
                <button
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
                  aria-expanded={openMenu === 'profile'}
                  aria-label={isEn ? 'Open user profile menu' : 'เปิดเมนูโปรไฟล์ผู้ใช้งาน'}
                  title={`${profileDisplayName} (${profileDisplayRole})`}
                  className={`relative w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    openMenu === 'profile'
                      ? 'ring-2 ring-amber-300 scale-105'
                      : 'ring-2 ring-emerald-400/90 hover:ring-amber-300'
                  }`}
                >
                  <span className="w-full h-full rounded-full overflow-hidden bg-gradient-to-tr from-sky-500 to-cyan-300 flex items-center justify-center text-white font-bold text-xs shadow-sm">
                    {resolvedProfileAvatar ? (
                      <img
                        src={resolvedProfileAvatar}
                        alt={profileDisplayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{profileInitials}</span>
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2"
                    style={{ borderColor: utilityBarBg }}
                  />
                </button>

                {openMenu === 'profile' && (
                  <div className="absolute right-0 top-full mt-2 w-[315px] sm:w-[335px] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-700 p-5 z-50">
                    {/* Popover Title */}
                    <h3 className="text-[15px] font-bold text-slate-900 dark:text-white mb-4">
                      {isEn ? 'User Profile' : 'โปรไฟล์ผู้ใช้งาน'}
                    </h3>

                    {/* User Summary Block */}
                    <div className="flex items-center gap-3.5">
                      <div className="w-16 h-16 rounded-full overflow-hidden ring-2 ring-emerald-500/35 bg-gradient-to-tr from-sky-500 to-cyan-300 text-white flex items-center justify-center font-bold text-lg shrink-0 shadow-sm">
                        {resolvedProfileAvatar ? (
                          <img
                            src={resolvedProfileAvatar}
                            alt={profileDisplayName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{profileInitials}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[15px] font-bold text-slate-900 dark:text-white truncate leading-snug">
                          {profileDisplayName}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                          <Award className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                          <span className="truncate">{profileDisplayRole}</span>
                        </div>
                        {profileDisplayEmail && (
                          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                            <Mail className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                            <span className="truncate">{profileDisplayEmail}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="border-t border-slate-200/80 dark:border-slate-800 my-4" />

                    {/* Action Items */}
                    <div className="space-y-2">
                      {/* 1. โปรไฟล์ของฉัน */}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenMyProfile?.('personal');
                        }}
                        className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                          <User className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                            {isEn ? 'My Profile' : 'โปรไฟล์ของฉัน'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isEn ? 'Account settings & avatar' : 'ตั้งค่าบัญชีผู้ใช้'}
                          </div>
                        </div>
                      </button>

                      {/* 2. บัตรประจำตัว */}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenMyProfile?.('id_card');
                        }}
                        className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                          <CreditCard className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                            {isEn ? 'Staff ID Card' : 'บัตรประจำตัว'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isEn ? 'Digital staff card details' : 'ข้อมูลบัตรประจำตัวเจ้าหน้าที่'}
                          </div>
                        </div>
                      </button>

                      {/* 4. Illustrated Day/Night Theme Switch Row */}
                      <div className="flex items-center gap-3.5 pt-1">
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                          {isDark ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isDark}
                          aria-label={isDark ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
                          onClick={onToggleTheme}
                          className={`relative w-[92px] h-[38px] rounded-full overflow-hidden border transition-all duration-300 cursor-pointer shadow-inner focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                            isDark
                              ? 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-800 border-slate-700'
                              : 'bg-gradient-to-r from-sky-600 via-sky-500 to-sky-300 border-sky-200'
                          }`}
                        >
                          {/* Decorative Clouds (Light) or Stars (Dark) */}
                          {!isDark ? (
                            <svg
                              viewBox="0 0 92 38"
                              className="absolute inset-0 w-full h-full pointer-events-none"
                              aria-hidden="true"
                            >
                              <circle cx="52" cy="18" r="16" fill="#7dd3fc" fillOpacity="0.35" />
                              <circle cx="72" cy="32" r="12" fill="#e0f2fe" />
                              <circle cx="84" cy="24" r="11" fill="#f0f9ff" />
                              <circle cx="58" cy="36" r="10" fill="#ffffff" />
                              <circle cx="76" cy="36" r="9" fill="#ffffff" />
                            </svg>
                          ) : (
                            <svg
                              viewBox="0 0 92 38"
                              className="absolute inset-0 w-full h-full pointer-events-none"
                              aria-hidden="true"
                            >
                              <circle cx="16" cy="12" r="1.4" fill="#fde68a" />
                              <circle cx="28" cy="24" r="1.1" fill="#ffffff" />
                              <circle cx="38" cy="10" r="1.3" fill="#e0e7ff" />
                              <circle cx="20" cy="28" r="0.9" fill="#cbd5e1" />
                              <circle cx="44" cy="22" r="1" fill="#fde68a" />
                            </svg>
                          )}
                          {/* Sun / Moon Sliding Knob */}
                          <span
                            className={`absolute top-1 w-[30px] h-[30px] rounded-full transition-all duration-300 shadow-md flex items-center justify-center ${
                              isDark
                                ? 'left-[57px] bg-slate-200'
                                : 'left-1 bg-amber-300 ring-2 ring-amber-200/70'
                            }`}
                          >
                            {isDark && (
                              <span className="w-2 h-2 rounded-full bg-slate-300/90 -translate-x-1 -translate-y-0.5" />
                            )}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Sign Out Outline Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onLogout();
                      }}
                      className="mt-5 w-full py-2.5 px-4 rounded-full border border-rose-500 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <Power className="w-4 h-4 shrink-0" />
                      <span>{isEn ? 'Sign Out' : 'ออกจากระบบ'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 5.5 Top-Right OPAC Member Chat & Notification Bell */}
            {publicOpacMode && ((showMemberChatButton && onOpenMemberChat) || memberNotificationBell) && (
              <div className="flex items-center gap-1.5 pl-2 border-l border-white/25">
                {showMemberChatButton && onOpenMemberChat && (
                  <button
                    type="button"
                    onClick={onOpenMemberChat}
                    aria-label={
                      isEn
                        ? `Chat with Librarian (${memberChatUnreadCount} unread)`
                        : `แชตสอบถามบรรณารักษ์ (${memberChatUnreadCount} ข้อความใหม่)`
                    }
                    title={isEn ? 'Chat with Librarian' : 'แชตสอบถามบรรณารักษ์'}
                    className="relative flex items-center justify-center w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white transition-all cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    {memberChatUnreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none flex items-center justify-center border border-white shadow-sm tabular-nums">
                        <span className="absolute inset-0 rounded-full bg-rose-400 animate-ping opacity-50 pointer-events-none" />
                        <span className="relative">{memberChatUnreadCount > 99 ? '99+' : memberChatUnreadCount}</span>
                      </span>
                    )}
                  </button>
                )}
                {memberNotificationBell}
              </div>
            )}

            {/* 6. Top-Right OPAC Member Profile Card & Popover (beside Language Switcher) */}
            {publicOpacMode && memberProfile && (
              <div className="relative flex items-center pl-2.5 border-l border-white/25">
                <button
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
                  aria-expanded={openMenu === 'profile'}
                  aria-label={isEn ? 'Open member profile menu' : 'เปิดเมนูโปรไฟล์สมาชิก'}
                  title={`${memberCodeLabel} · ${memberDisplayName} (${memberTypeLabel})`}
                  className={`flex items-center gap-2.5 pl-1 pr-2 py-0.5 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    openMenu === 'profile'
                      ? 'bg-white/20 ring-1 ring-amber-300/80'
                      : 'hover:bg-white/10'
                  }`}
                >
                  <span
                    className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition ${
                      openMenu === 'profile'
                        ? 'ring-2 ring-amber-300'
                        : 'ring-2 ring-emerald-400/90'
                    }`}
                  >
                    <span className="w-full h-full rounded-full overflow-hidden bg-gradient-to-tr from-sky-500 to-cyan-300 flex items-center justify-center text-white font-bold text-xs shadow-sm">
                      {resolvedMemberAvatar ? (
                        <img
                          src={resolvedMemberAvatar}
                          alt={memberDisplayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{memberInitials}</span>
                      )}
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2"
                      style={{ borderColor: utilityBarBg }}
                    />
                  </span>

                  <div className="hidden sm:flex flex-col items-start text-left leading-tight max-w-[230px] min-w-0">
                    <div className="flex items-center gap-1.5 w-full min-w-0">
                      {memberCodeLabel && (
                        <span className="font-mono text-[10px] font-bold text-amber-200 tabular-nums shrink-0">
                          {memberCodeLabel}
                        </span>
                      )}
                      <span className="text-xs font-bold text-white truncate">
                        {memberDisplayName}
                      </span>
                    </div>
                    <span className="text-[10px] text-blue-100/90 truncate max-w-full">
                      {memberTypeLabel}
                    </span>
                  </div>

                  <ChevronDown
                    className={`w-3.5 h-3.5 text-white/80 shrink-0 transition-transform ${
                      openMenu === 'profile' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {openMenu === 'profile' && (
                  <div className="absolute right-0 top-full mt-2 w-[315px] sm:w-[340px] bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-700 p-5 z-50">
                    {/* Popover Title */}
                    <h3 className="text-[15px] font-bold text-slate-900 dark:text-white mb-4">
                      {isEn ? 'Member Profile' : 'โปรไฟล์ผู้ใช้งาน'}
                    </h3>

                    {/* Member Summary Block */}
                    <div className="flex items-center gap-3.5">
                      <div className="w-16 h-16 rounded-full overflow-hidden ring-2 ring-emerald-500/35 bg-gradient-to-tr from-sky-500 to-cyan-300 text-white flex items-center justify-center font-bold text-lg shrink-0 shadow-sm">
                        {resolvedMemberAvatar ? (
                          <img
                            src={resolvedMemberAvatar}
                            alt={memberDisplayName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{memberInitials}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[15px] font-bold text-slate-900 dark:text-white truncate leading-snug">
                          {memberDisplayName}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                          <Award className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                          <span className="truncate">
                            {memberCodeLabel ? `${memberCodeLabel} · ` : ''}{memberTypeLabel}
                          </span>
                        </div>
                        {memberEmailLabel && (
                          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                            <Mail className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                            <span className="truncate">{memberEmailLabel}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="border-t border-slate-200/80 dark:border-slate-800 my-4" />

                    {/* Action Items */}
                    <div className="space-y-2">
                      {/* 1. โปรไฟล์ของฉัน */}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenMemberProfile?.('personal');
                        }}
                        className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                          <User className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                            {isEn ? 'My Profile' : 'โปรไฟล์ของฉัน'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isEn ? 'Account settings & avatar' : 'ตั้งค่าบัญชีผู้ใช้'}
                          </div>
                        </div>
                      </button>

                      {/* 2. บัตรประจำตัว */}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenMemberProfile?.('id_card');
                        }}
                        className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                          <CreditCard className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                            {isEn ? 'Member ID Card' : 'บัตรประจำตัว'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {isEn ? 'Digital library member card' : 'ข้อมูลบัตรประจำตัวสมาชิก'}
                          </div>
                        </div>
                      </button>

                      {/* 3. ชั้นหนังสือ */}
                      {onOpenMemberBookshelf && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenMemberBookshelf();
                          }}
                          className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                        >
                          <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                            <Library className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                              {isEn ? 'Bookshelf' : 'ชั้นหนังสือ'}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {isEn ? 'Active loans, holds & history' : 'หนังสือที่กำลังยืม จอง และประวัติ'}
                            </div>
                          </div>
                        </button>
                      )}

                      {/* 4. ลิสต์ของฉัน */}
                      {onOpenMemberMyList && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenMemberMyList();
                          }}
                          className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                        >
                          <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                            <Bookmark className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                              {isEn ? 'My List' : 'ลิสต์ของฉัน'}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {isEn ? 'Saved & bookmarked titles' : 'รายการหนังสือที่บันทึกไว้'}
                            </div>
                          </div>
                        </button>
                      )}

                      {/* 5. แชท */}
                      {showMemberChatButton && onOpenMemberChat && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            onOpenMemberChat();
                          }}
                          className="w-full text-left flex items-center gap-3.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/80 transition cursor-pointer group"
                        >
                          <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 group-hover:bg-slate-300/70 dark:group-hover:bg-slate-700 transition">
                            <MessageSquare className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                                {isEn ? 'Chat' : 'แชท'}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {isEn ? 'Message box with librarian' : 'กล่องข้อความสอบถามบรรณารักษ์'}
                              </div>
                            </div>
                            {memberChatUnreadCount > 0 && (
                              <span className="min-w-[22px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {memberChatUnreadCount > 99 ? '99+' : memberChatUnreadCount}
                              </span>
                            )}
                          </div>
                        </button>
                      )}

                      {/* 6. Illustrated Day/Night Theme Switch Row */}
                      <div className="flex items-center gap-3.5 pt-1">
                        <div className="w-11 h-11 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                          {isDark ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isDark}
                          aria-label={isDark ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
                          onClick={onToggleTheme}
                          className={`relative w-[92px] h-[38px] rounded-full overflow-hidden border transition-all duration-300 cursor-pointer shadow-inner focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                            isDark
                              ? 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-800 border-slate-700'
                              : 'bg-gradient-to-r from-sky-600 via-sky-500 to-sky-300 border-sky-200'
                          }`}
                        >
                          {!isDark ? (
                            <svg
                              viewBox="0 0 92 38"
                              className="absolute inset-0 w-full h-full pointer-events-none"
                              aria-hidden="true"
                            >
                              <circle cx="52" cy="18" r="16" fill="#7dd3fc" fillOpacity="0.35" />
                              <circle cx="72" cy="32" r="12" fill="#e0f2fe" />
                              <circle cx="84" cy="24" r="11" fill="#f0f9ff" />
                              <circle cx="58" cy="36" r="10" fill="#ffffff" />
                              <circle cx="76" cy="36" r="9" fill="#ffffff" />
                            </svg>
                          ) : (
                            <svg
                              viewBox="0 0 92 38"
                              className="absolute inset-0 w-full h-full pointer-events-none"
                              aria-hidden="true"
                            >
                              <circle cx="16" cy="12" r="1.4" fill="#fde68a" />
                              <circle cx="28" cy="24" r="1.1" fill="#ffffff" />
                              <circle cx="38" cy="10" r="1.3" fill="#e0e7ff" />
                              <circle cx="20" cy="28" r="0.9" fill="#cbd5e1" />
                              <circle cx="44" cy="22" r="1" fill="#fde68a" />
                            </svg>
                          )}
                          <span
                            className={`absolute top-1 w-[30px] h-[30px] rounded-full transition-all duration-300 shadow-md flex items-center justify-center ${
                              isDark
                                ? 'left-[57px] bg-slate-200'
                                : 'left-1 bg-amber-300 ring-2 ring-amber-200/70'
                            }`}
                          >
                            {isDark && (
                              <span className="w-2 h-2 rounded-full bg-slate-300/90 -translate-x-1 -translate-y-0.5" />
                            )}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Sign Out Outline Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onMemberLogout?.();
                      }}
                      className="mt-5 w-full py-2.5 px-4 rounded-full border border-rose-500 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <Power className="w-4 h-4 shrink-0" />
                      <span>{isEn ? 'Sign Out' : 'ออกจากระบบ'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ARCHITECTURAL PAGE HEADER BANNER */}
      <div
        className={`relative overflow-hidden border-b-2 ${hideBannerOnMobile ? 'hidden md:block' : ''}`}
        style={{
          backgroundColor: bannerOverlay,
          borderBottomColor: resolvedAccent
        }}
      >
        {!bannerImgFailed && (
          <img
            src={bannerImgSrc}
            alt={isEn ? 'IAB IQRA Library Hall' : 'โถงบริการห้องสมุด IAB IQRA LIBRARY'}
            referrerPolicy="no-referrer"
            onError={() => setBannerImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
          />
        )}
        {/* Measured scrim for WCAG contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background: `linear-gradient(90deg, ${bannerOverlay}f0 0%, ${bannerOverlay}cc 55%, ${utilityBarBg}b5 100%)`
          }}
        />

        <div
          className={`relative z-10 max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 ${bannerPadClass} flex flex-col md:flex-row md:items-center justify-between gap-4`}
        >
          {/* Left Zone: Logo Emblem + Institutional Title & Subtitle */}
          <div
            onClick={onNavigateCatalog}
            className="flex items-center gap-3.5 sm:gap-4 cursor-pointer group min-w-0"
          >
            {showHeaderLogo && (
              <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl bg-white/95 p-1.5 shadow-md ring-1 ring-white/25 shrink-0 flex items-center justify-center">
                <img
                  src={resolvedLogoSrc}
                  alt={displayTitle}
                  referrerPolicy="no-referrer"
                  onError={e => {
                    (e.target as HTMLImageElement).src =
                      'https://i.postimg.cc/DnrRnn1M/loko-h-xngsm-d-2.png';
                  }}
                  className="h-full w-full object-contain"
                />
              </div>
            )}

            {showHeaderTitle && (
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white leading-tight group-hover:text-amber-300 transition-colors">
                    {displayTitle}
                  </h1>
                  <span className="text-[11px] sm:text-xs font-medium text-amber-300/95 tracking-wide">
                    {displayBadge}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-200/95 truncate">
                  {displaySubtitle}
                </p>
                {showOperatingHours && (
                  <p className="text-[11px] text-slate-300/90 flex items-center gap-1.5 pt-0.5 md:hidden">
                    <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                    <span className="truncate">{hoursLabel}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Zone: Live Collection Summary + Quick Actions */}
          <div className="flex items-center justify-between md:justify-end gap-4 sm:gap-5 shrink-0 border-t border-white/10 pt-2.5 md:border-t-0 md:pt-0">
            <div className="flex items-center gap-4 text-xs">
              <div className="text-left md:text-right">
                <div className="text-slate-300 text-[11px]">
                  {isEn ? 'Catalog Records' : 'ทรัพยากรในคลัง'}
                </div>
                <div className="font-semibold text-white text-sm sm:text-base tabular-nums">
                  {totalBooksCount > 0 ? totalBooksCount.toLocaleString() : '—'}{' '}
                  <span className="text-xs font-normal text-amber-300">
                    {isEn ? 'titles' : 'ชื่อเรื่อง'}
                    {totalCopiesCount > totalBooksCount
                      ? ` · ${totalCopiesCount.toLocaleString()} ${isEn ? 'copies' : 'เล่ม'}`
                      : ''}
                  </span>
                </div>
              </div>
            </div>

            {!publicOpacMode && (onNavigateToPublicOpac || loginButtonEnabled) && (
              <>
                <div className="h-7 w-px bg-white/20 hidden sm:block" aria-hidden="true" />

                <div className="flex items-center gap-2 shrink-0">
                  {onNavigateToPublicOpac && (
                    <>
                      <a
                        href="/student-display"
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          isEn
                            ? 'Open Second-Screen Student Checkout Confirmation Display'
                            : 'เปิดหน้าจอเสริมฝั่งผู้ยืม (จอที่สองสำหรับให้นักเรียนตรวจและกดยืนยันการยืม)'
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-300/40 text-sky-100 font-semibold text-xs shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                      >
                        <Monitor className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span>{isEn ? 'Student Screen' : 'จอเสริมผู้ยืม'}</span>
                      </a>
                      <button
                        type="button"
                        onClick={onNavigateToPublicOpac}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-300/40 text-emerald-100 font-semibold text-xs shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                      >
                        <Globe className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                        <span>{isEn ? 'Public OPAC' : 'หน้าบ้าน OPAC'}</span>
                      </button>
                    </>
                  )}

                  {loginButtonEnabled && !loggedInUser && (
                    <button
                      type="button"
                      onClick={() => onOpenLoginModal('student_staff')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/12 hover:bg-white/20 text-white border border-white/25 font-semibold text-xs transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5 text-amber-300" />
                      <span>{isEn ? 'Sign In' : 'เข้าสู่ระบบ'}</span>
                    </button>
                  )}

                  {loginButtonEnabled && loggedInUser && !userProfile && (
                    <button
                      type="button"
                      onClick={onLogout}
                      title={isEn ? 'Click to sign out' : 'คลิกเพื่อออกจากระบบ'}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-rose-500/25 text-emerald-100 hover:text-rose-100 border border-emerald-400/35 hover:border-rose-400/45 font-semibold text-xs transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                      <span className="max-w-[120px] truncate">{loggedInUser}</span>
                      <LogOut className="w-3 h-3 opacity-80" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

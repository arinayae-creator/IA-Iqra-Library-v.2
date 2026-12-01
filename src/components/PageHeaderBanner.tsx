import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Database,
  ExternalLink,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck
} from 'lucide-react';
import defaultHeaderBannerImg from '../assets/images/library_header_banner_1795332126353.jpg';
import { SystemScreenConfig } from '../types/systemAdminPortal';
import {
  formatThailandClock,
  formatThailandFullDate,
  formatThailandShortDate,
  useThailandClock
} from '../utils/thailandTime';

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
  loginButtonEnabled?: boolean;
  onOpenLoginModal: (portalCategory: LoginPortalCategory) => void;
  onLogout: () => void;
  onNavigateCatalog: () => void;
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
  loginButtonEnabled = true,
  onOpenLoginModal,
  onLogout,
  onNavigateCatalog
}) => {
  const [openMenu, setOpenMenu] = useState<'role' | 'preview' | null>(null);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const { now: thailandNow } = useThailandClock();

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

  const roleLabels: Record<AppUserRole, string> = isEn
    ? { user: 'Member', librarian: 'Librarian', admin: 'Admin' }
    : { user: 'สมาชิกทั่วไป', librarian: 'บรรณารักษ์', admin: 'ผู้ดูแลระบบ' };

  const bannerPadClass =
    screenConfig?.bannerHeightMode === 'compact'
      ? 'py-3 sm:py-3.5'
      : screenConfig?.bannerHeightMode === 'tall'
        ? 'py-6 sm:py-8'
        : 'py-4 sm:py-5';

  const showRoleDropdown = screenConfig?.showRoleSwitcher !== false;
  const showPreviewDropdown =
    screenConfig?.showMarc21PreviewBadge !== false ||
    screenConfig?.showSupabaseSyncButton !== false;

  return (
    <div className="print:hidden relative w-full text-white" style={{ backgroundColor: bannerOverlay }}>
      {/* TOP UTILITY STRIP: บทบาท ▾ | Preview ▾ | EN/TH Flags */}
      <div
        ref={menuContainerRef}
        className="relative z-50 border-b border-white/15 text-white transition-colors"
        style={{ backgroundColor: utilityBarBg }}
      >
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between gap-4">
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

          {/* Right Utility Controls: [Thailand Live Clock] | บทบาท ▼ | Preview ▼ | Theme | [UK][TH] */}
          <div className="flex items-center gap-2.5 sm:gap-4 ml-auto text-xs sm:text-[13px] font-medium">
            {/* 0. Real-time Thailand World Clock (Asia/Bangkok, UTC+7) beside Role Switcher */}
            <div
              className={`inline-flex items-center gap-1.5 text-white/95 whitespace-nowrap shrink-0 select-none ${
                showRoleDropdown ? 'pr-2.5 sm:pr-4 border-r border-white/25' : ''
              }`}
              title={
                isEn
                  ? `Thailand Standard Time (UTC+7 · Asia/Bangkok) — ${formatThailandFullDate(thailandNow, 'en')} ${formatThailandClock(thailandNow)}`
                  : `เวลาประเทศไทย (UTC+7 · Asia/Bangkok) — ${formatThailandFullDate(thailandNow, 'th')} เวลา ${formatThailandClock(thailandNow)} น.`
              }
              aria-label={isEn ? 'Thailand real-time clock' : 'เวลาประเทศไทยแบบเรียลไทม์'}
            >
              <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline text-blue-100/95 font-normal">
                {formatThailandShortDate(thailandNow, uiLang)}
              </span>
              <span className="hidden lg:inline text-blue-200/60" aria-hidden="true">·</span>
              <span className="font-mono font-semibold tabular-nums tracking-tight text-white">
                {formatThailandClock(thailandNow)}
              </span>
              <span className="text-[11px] text-amber-200/95 font-medium">
                {isEn ? 'ICT' : 'น.'}
              </span>
            </div>

            {/* 1. บทบาท Dropdown (replacing นักศึกษา/บุคลากร) */}
            {showRoleDropdown && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(prev => (prev === 'role' ? null : 'role'))}
                  aria-expanded={openMenu === 'role'}
                  className="inline-flex items-center gap-1.5 py-1.5 px-2 rounded-md text-white hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>
                    {isEn ? `Role: ${roleLabels[role]}` : `บทบาท: ${roleLabels[role]}`}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      openMenu === 'role' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {openMenu === 'role' && (
                  <div className="absolute right-0 top-full mt-1.5 w-64 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                    <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-[11px] font-bold text-slate-400 dark:text-slate-400">
                        {isEn ? 'Select Active Role' : 'สลับบทบาทผู้ใช้งานระบบ'}
                      </p>
                      {loggedInUser && (
                        <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                          {isEn ? `Signed in: ${loggedInUser}` : `เข้าสู่ระบบแล้ว: ${loggedInUser}`}
                        </p>
                      )}
                    </div>
                    {(['user', 'librarian', 'admin'] as AppUserRole[]).map(rKey => {
                      const isActive = role === rKey;
                      return (
                        <button
                          key={rKey}
                          type="button"
                          onClick={() => {
                            onChangeRole(rKey);
                            setOpenMenu(null);
                          }}
                          className={`w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer ${
                            isActive
                              ? 'font-bold text-slate-900 dark:text-slate-50 bg-amber-50/70 dark:bg-amber-950/40'
                              : 'text-slate-700 dark:text-slate-200 font-medium'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <ShieldCheck
                              className="w-4 h-4 shrink-0"
                              style={{ color: isActive ? resolvedAccent : '#64748b' }}
                            />
                            <span>
                              {isEn ? `Role: ${roleLabels[rKey]}` : `บทบาท: ${roleLabels[rKey]}`}
                            </span>
                          </span>
                          {isActive && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                        </button>
                      );
                    })}

                    {loginButtonEnabled && (
                      <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-1">
                        {loggedInUser ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              onLogout();
                            }}
                            className="w-full text-left px-3.5 py-2 text-xs hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-2.5 cursor-pointer"
                          >
                            <LogOut className="w-4 h-4 shrink-0" />
                            <span>{isEn ? 'Sign Out' : 'ออกจากระบบ'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(null);
                              onOpenLoginModal('student_staff');
                            }}
                            className="w-full text-left px-3.5 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold flex items-center gap-2.5 cursor-pointer"
                          >
                            <LogIn className="w-4 h-4 shrink-0" style={{ color: resolvedAccent }} />
                            <span>{isEn ? 'Sign In to Account' : 'เข้าสู่ระบบบัญชีผู้ใช้งาน'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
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

            {/* 3. Theme Mode Toggle (Light / Dark) */}
            <div className="flex items-center pl-2 border-l border-white/25">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-pressed={isDark}
                aria-label={
                  isDark
                    ? isEn
                      ? 'Switch to light mode'
                      : 'สลับเป็นโหมดสว่าง'
                    : isEn
                      ? 'Switch to dark mode'
                      : 'สลับเป็นโหมดมืด'
                }
                title={
                  isDark
                    ? isEn
                      ? 'Switch to Light Mode'
                      : 'สลับเป็นโหมดสว่าง'
                    : isEn
                      ? 'Switch to Dark Mode'
                      : 'สลับเป็นโหมดมืด'
                }
                className="inline-flex items-center gap-1.5 py-1 px-2.5 rounded-md bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                {isDark ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="hidden sm:inline">{isEn ? 'Light' : 'โหมดสว่าง'}</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-blue-100 shrink-0" />
                    <span className="hidden sm:inline">{isEn ? 'Dark' : 'โหมดมืด'}</span>
                  </>
                )}
              </button>
            </div>

            {/* 4. Flag Language Switcher ([UK Flag] [Thai Flag]) */}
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
          </div>
        </div>
      </div>

      {/* ARCHITECTURAL PAGE HEADER BANNER */}
      <div
        className="relative overflow-hidden border-b-2"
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

            <div className="h-7 w-px bg-white/20 hidden sm:block" aria-hidden="true" />

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onNavigateCatalog}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-white font-bold text-xs shadow-sm transition whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90"
                style={{ backgroundColor: resolvedAccent }}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{isEn ? 'Search Catalog' : 'สืบค้นหนังสือ'}</span>
              </button>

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

              {loginButtonEnabled && loggedInUser && (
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
          </div>
        </div>
      </div>
    </div>
  );
};

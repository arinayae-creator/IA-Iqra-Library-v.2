import React, { useEffect, useState } from 'react';
import {
  Home,
  Search,
  LayoutGrid,
  Send,
  User,
  LogIn,
  LogOut,
  X,
  BookOpen,
  BookMarked,
  BookPlus,
  BookmarkCheck,
  History,
  AlertCircle,
  Clock,
  Heart,
  BarChart3,
  CreditCard,
  UserCircle2,
  ShieldCheck,
  FileEdit,
  UserCheck,
  ScrollText,
} from 'lucide-react';
import type { OpacMyLibraryTabType, PublicOpacViewType } from '../utils/appRouter';
import type { StaffProfileTab } from './StaffProfilePanel';
import type { OpacMemberSession } from './OpacMemberMyLibrary';
import type { UiLanguage } from './PageHeaderBanner';

interface OpacMobileBottomNavProps {
  publicOpacView: PublicOpacViewType;
  selectedBookDetailOpen: boolean;
  opacMyLibraryTab: OpacMyLibraryTabType;
  opacMemberProfileTab: StaffProfileTab;
  opacMemberSession: OpacMemberSession | null;
  allowMemberLoginOnOpac: boolean;
  chatEnabled: boolean;
  memberChatUnreadCount: number;
  resolvedAccent: string;
  uiLang: UiLanguage;
  onNavigateView: (view: PublicOpacViewType) => void;
  onNavigateMyLibraryTab: (tab: OpacMyLibraryTabType) => void;
  onNavigateProfileTab: (tab: StaffProfileTab) => void;
  onLogout: () => void;
}

interface CircularMenuItem {
  key: string;
  labelTh: string;
  labelEn: string;
  icon: React.ReactNode;
  active?: boolean;
  badge?: number;
  danger?: boolean;
  onClick: () => void;
}

export const OpacMobileBottomNav: React.FC<OpacMobileBottomNavProps> = ({
  publicOpacView,
  selectedBookDetailOpen,
  opacMyLibraryTab,
  opacMemberProfileTab,
  opacMemberSession,
  allowMemberLoginOnOpac,
  chatEnabled,
  memberChatUnreadCount,
  resolvedAccent,
  uiLang,
  onNavigateView,
  onNavigateMyLibraryTab,
  onNavigateProfileTab,
  onLogout,
}) => {
  const isEn = uiLang === 'en';
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const isLoggedIn = Boolean(opacMemberSession);

  useEffect(() => {
    setAvatarFailed(false);
  }, [opacMemberSession?.member?.image_url]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const scrollToTopSmooth = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoHome = () => {
    setMenuOpen(false);
    onNavigateView('home_overview');
    scrollToTopSmooth();
  };

  const handleGoBookshelf = () => {
    setMenuOpen(false);
    onNavigateMyLibraryTab('active_loans');
    onNavigateView('my_library');
    scrollToTopSmooth();
  };

  const handleGoSearch = () => {
    setMenuOpen(false);
    onNavigateView('home_opac');
    scrollToTopSmooth();
  };

  const handleGoChatOrAnalytics = () => {
    setMenuOpen(false);
    if (chatEnabled) {
      onNavigateView('member_chat');
    } else {
      onNavigateView('opac_analytics');
    }
    scrollToTopSmooth();
  };

  const handleGoProfileOrSignIn = () => {
    setMenuOpen(false);
    if (isLoggedIn) {
      onNavigateProfileTab('personal');
      onNavigateView('member_profile');
    } else {
      onNavigateView('my_library');
    }
    scrollToTopSmooth();
  };

  const handleSelectMyLibraryTab = (tab: OpacMyLibraryTabType) => {
    setMenuOpen(false);
    onNavigateMyLibraryTab(tab);
    onNavigateView('my_library');
    scrollToTopSmooth();
  };

  const handleSelectProfileTab = (tab: StaffProfileTab) => {
    setMenuOpen(false);
    onNavigateProfileTab(tab);
    onNavigateView('member_profile');
    scrollToTopSmooth();
  };

  const handleSelectAnalytics = () => {
    setMenuOpen(false);
    onNavigateView('opac_analytics');
    scrollToTopSmooth();
  };

  const handleSelectChat = () => {
    setMenuOpen(false);
    onNavigateView('member_chat');
    scrollToTopSmooth();
  };

  const isHomeActive =
    !selectedBookDetailOpen &&
    (publicOpacView === 'home_overview' || publicOpacView === 'article_detail');
  const isBookshelfActive =
    !selectedBookDetailOpen &&
    publicOpacView === 'my_library' &&
    isLoggedIn &&
    opacMyLibraryTab !== 'my_list';
  const isChatOrStatsActive =
    !selectedBookDetailOpen &&
    (chatEnabled ? publicOpacView === 'member_chat' : publicOpacView === 'opac_analytics');
  const isProfileActive =
    !selectedBookDetailOpen &&
    (isLoggedIn ? publicOpacView === 'member_profile' : publicOpacView === 'my_library');
  const isMenuRouteActive =
    selectedBookDetailOpen ||
    publicOpacView === 'home_opac' ||
    publicOpacView === 'home_rules' ||
    publicOpacView === 'home_attendance' ||
    publicOpacView === 'home_computer' ||
    publicOpacView === 'home_computer_report' ||
    (chatEnabled && publicOpacView === 'opac_analytics') ||
    (isLoggedIn && publicOpacView === 'my_library' && opacMyLibraryTab === 'my_list');
  const visibleUnreadChatCount =
    chatEnabled && isLoggedIn && publicOpacView !== 'member_chat'
      ? Math.max(0, Number(memberChatUnreadCount || 0))
      : 0;

  const memberName = opacMemberSession?.member?.fullName || '';
  const memberInitials =
    memberName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join('')
      .toUpperCase() || 'M';

  // Section 1: เมนูลัด (8 items = 2 balanced rows of 4 circular medallions)
  const quickShortcutItems: CircularMenuItem[] = [
    {
      key: 'search',
      labelTh: 'สืบค้นหนังสือ',
      labelEn: 'Catalog',
      icon: <Search className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'home_opac',
      onClick: handleGoSearch,
    },
    {
      key: 'active_loans',
      labelTh: 'กำลังยืม',
      labelEn: 'Loans',
      icon: <BookOpen className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'active_loans',
      onClick: () => handleSelectMyLibraryTab('active_loans'),
    },
    {
      key: 'reservations',
      labelTh: 'รายการจอง',
      labelEn: 'Holds',
      icon: <BookmarkCheck className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'reservations',
      onClick: () => handleSelectMyLibraryTab('reservations'),
    },
    {
      key: 'my_list',
      labelTh: 'ลิสต์ของฉัน',
      labelEn: 'My List',
      icon: <Heart className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'my_list',
      onClick: () => handleSelectMyLibraryTab('my_list'),
    },
    {
      key: 'id_card',
      labelTh: 'บัตรสมาชิก',
      labelEn: 'ID Card',
      icon: <CreditCard className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'member_profile' && opacMemberProfileTab === 'id_card',
      onClick: () => handleSelectProfileTab('id_card'),
    },
    ...(chatEnabled
      ? [
          {
            key: 'chat',
            labelTh: 'กล่องข้อความ',
            labelEn: 'Messages',
            icon: <Send className="w-[21px] h-[21px]" strokeWidth={2} />,
            active: publicOpacView === 'member_chat',
            badge: visibleUnreadChatCount > 0 ? visibleUnreadChatCount : undefined,
            onClick: handleSelectChat,
          },
        ]
      : []),
    {
      key: 'analytics',
      labelTh: 'สถิติแนวโน้ม',
      labelEn: 'Analytics',
      icon: <BarChart3 className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'opac_analytics',
      onClick: handleSelectAnalytics,
    },
    {
      key: 'profile_personal',
      labelTh: 'ข้อมูลส่วนตัว',
      labelEn: 'Profile',
      icon: <UserCircle2 className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'member_profile' && opacMemberProfileTab === 'personal',
      onClick: () => handleSelectProfileTab('personal'),
    },
  ];

  // Section 2: ประวัติและบัญชีของฉัน (4-col circular medallions)
  const historyAndAccountItems: CircularMenuItem[] = [
    {
      key: 'borrowing_history',
      labelTh: 'ประวัติยืม-คืน',
      labelEn: 'Loan Log',
      icon: <History className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'borrowing_history',
      onClick: () => handleSelectMyLibraryTab('borrowing_history'),
    },
    {
      key: 'overdue_history',
      labelTh: 'ค้างส่ง/ค่าปรับ',
      labelEn: 'Overdue',
      icon: <AlertCircle className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'overdue_history',
      onClick: () => handleSelectMyLibraryTab('overdue_history'),
    },
    {
      key: 'book_suggestions',
      labelTh: 'เสนอซื้อของฉัน',
      labelEn: 'Suggestions',
      icon: <BookPlus className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'book_suggestions',
      onClick: () => handleSelectMyLibraryTab('book_suggestions'),
    },
    {
      key: 'usage_history',
      labelTh: 'เข้าใช้บริการ',
      labelEn: 'Visits',
      icon: <Clock className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'my_library' && opacMyLibraryTab === 'usage_history',
      onClick: () => handleSelectMyLibraryTab('usage_history'),
    },
    {
      key: 'login_history',
      labelTh: 'ประวัติเข้าใช้',
      labelEn: 'Sign-ins',
      icon: <ShieldCheck className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'member_profile' && opacMemberProfileTab === 'login_history',
      onClick: () => handleSelectProfileTab('login_history'),
    },
    {
      key: 'edit_history',
      labelTh: 'ประวัติแก้ไข',
      labelEn: 'Edit Log',
      icon: <FileEdit className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'member_profile' && opacMemberProfileTab === 'edit_history',
      onClick: () => handleSelectProfileTab('edit_history'),
    },
    {
      key: 'home',
      labelTh: 'หน้าหลัก',
      labelEn: 'Home',
      icon: <Home className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: isHomeActive,
      onClick: handleGoHome,
    },
    {
      key: 'rules',
      labelTh: 'ระเบียบห้องสมุด',
      labelEn: 'Rules',
      icon: <ScrollText className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'home_rules',
      onClick: () => {
        setMenuOpen(false);
        onNavigateView('home_rules');
        scrollToTopSmooth();
      },
    },
    {
      key: 'attendance',
      labelTh: 'สถิติเข้าใช้',
      labelEn: 'Check-In',
      icon: <UserCheck className="w-[22px] h-[22px]" strokeWidth={2} />,
      active: publicOpacView === 'home_attendance',
      onClick: () => {
        setMenuOpen(false);
        onNavigateView('home_attendance');
        scrollToTopSmooth();
      },
    },
    {
      key: 'logout',
      labelTh: 'ออกจากระบบ',
      labelEn: 'Sign Out',
      icon: <LogOut className="w-[22px] h-[22px]" strokeWidth={2} />,
      danger: true,
      onClick: () => {
        setMenuOpen(false);
        onLogout();
      },
    },
  ];

  const renderCircularMenuGrid = (items: CircularMenuItem[]) => (
    <div className="grid grid-cols-4 gap-x-2 gap-y-5">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onClick}
          className="group flex flex-col items-center gap-2 focus-visible:outline-none cursor-pointer"
        >
          <span className="relative inline-flex">
            <span
              className={`w-[54px] h-[54px] rounded-full flex items-center justify-center text-white shadow-sm transition-transform duration-150 group-active:scale-95 ${
                item.active ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-slate-900' : ''
              }`}
              style={
                item.danger
                  ? {
                      background: 'linear-gradient(145deg, #f43f5e 0%, #e11d48 100%)',
                    }
                  : {
                      background: `linear-gradient(145deg, ${resolvedAccent} 0%, ${resolvedAccent}cc 100%)`,
                      ['--tw-ring-color' as string]: resolvedAccent,
                    }
              }
            >
              {item.icon}
            </span>
            {item.badge && item.badge > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-slate-900">
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </span>
          <span
            className={`text-[11.5px] leading-tight text-center line-clamp-2 max-w-[78px] ${
              item.danger
                ? 'font-medium text-rose-600 dark:text-rose-400'
                : item.active
                  ? 'font-bold'
                  : 'font-medium text-slate-700 dark:text-slate-200'
            }`}
            style={!item.danger && item.active ? { color: resolvedAccent } : undefined}
          >
            {isEn ? item.labelEn : item.labelTh}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      {/* MOBILE-ONLY MENU BOTTOM SHEET DRAWER (Circular Icon Grid Style, Login-Gated) */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden print:hidden flex flex-col justify-end bg-slate-950/55 backdrop-blur-[2px] animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? 'Library Menu' : 'เมนูลัดห้องสมุด'}
          onClick={() => setMenuOpen(false)}
        >
          <div
            className="w-full max-h-[86vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-[28px] shadow-2xl border-t border-slate-200/80 dark:border-slate-800 overflow-hidden"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag Handle */}
            <div className="pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700" />
            </div>

            {!isLoggedIn ? (
              /* LOGIN-REQUIRED GATE */
              <div className="px-6 pt-3 pb-5 text-center space-y-5">
                <div className="flex justify-end -mb-2">
                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    aria-label={isEn ? 'Close' : 'ปิด'}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div
                  className="w-16 h-16 mx-auto rounded-full flex items-center justify-center shadow-sm text-white"
                  style={{
                    background: `linear-gradient(145deg, ${resolvedAccent} 0%, ${resolvedAccent}cc 100%)`,
                  }}
                >
                  <LogIn className="w-7 h-7" />
                </div>

                <div className="space-y-2 max-w-xs mx-auto">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {isEn ? 'Member Sign In Required' : 'กรุณาเข้าสู่ระบบก่อนใช้งานเมนู'}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {isEn
                      ? 'Sign in with your library member account to open quick shortcuts for your bookshelf, reservations, saved lists, member ID card, and more.'
                      : 'เข้าสู่ระบบสมาชิกห้องสมุดเพื่อเปิดใช้งานเมนูลัด ชั้นหนังสือ รายการจอง ลิสต์ของฉัน บัตรประจำตัว และบริการทั้งหมด'}
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 pt-1">
                  {allowMemberLoginOnOpac && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateView('my_library');
                        scrollToTopSmooth();
                      }}
                      className="w-full h-12 rounded-2xl text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-transform cursor-pointer"
                      style={{ backgroundColor: resolvedAccent }}
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{isEn ? 'Sign In to Member Account' : 'เข้าสู่ระบบสมาชิก'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="w-full h-11 rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {isEn ? 'Close' : 'ปิดหน้าต่าง'}
                  </button>
                </div>
              </div>
            ) : (
              /* LOGGED-IN MEMBER CIRCULAR ICON-GRID MENU (Matching Image 1 with App Theme) */
              <>
                {/* Top Member Account Header */}
                <div className="px-5 pt-2 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {opacMemberSession?.member?.image_url && !avatarFailed ? (
                      <img
                        src={opacMemberSession.member.image_url}
                        alt={memberName}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="w-12 h-12 rounded-full object-cover ring-2 ring-slate-100 dark:ring-slate-800 shadow-xs shrink-0"
                      />
                    ) : (
                      <div
                        className="w-12 h-12 rounded-full flex items-center justify-center font-bold text-sm text-white shadow-xs shrink-0"
                        style={{
                          background: `linear-gradient(145deg, ${resolvedAccent} 0%, ${resolvedAccent}cc 100%)`,
                        }}
                      >
                        {memberInitials}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-slate-900 dark:text-slate-100 truncate">
                        {memberName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {opacMemberSession?.member?.barcode_nmbr}
                        {opacMemberSession?.member?.classifyDescription
                          ? ` · ${opacMemberSession.member.classifyDescription}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    aria-label={isEn ? 'Close menu' : 'ปิดเมนู'}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Scrollable Circular Medallion Sections */}
                <div className="flex-1 overflow-y-auto px-5 py-5 space-y-7">
                  {/* Section 1: เมนูลัด */}
                  <div className="space-y-4">
                    <div className="pb-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                      <h4 className="text-[15px] font-bold text-slate-800 dark:text-slate-100">
                        {isEn ? 'Quick Shortcuts' : 'เมนูลัด'}
                      </h4>
                    </div>
                    {renderCircularMenuGrid(quickShortcutItems)}
                  </div>

                  {/* Section 2: ประวัติและบัญชีของฉัน */}
                  <div className="space-y-4 pb-2">
                    <div className="pb-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                      <h4 className="text-[15px] font-bold text-slate-800 dark:text-slate-100">
                        {isEn ? 'History & Account' : 'ประวัติและบัญชีของฉัน'}
                      </h4>
                    </div>
                    {renderCircularMenuGrid(historyAndAccountItems)}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MOBILE-ONLY CURVED BOTTOM NAVIGATION BAR (< 768px) */}
      <nav
        aria-label={isEn ? 'Mobile navigation' : 'แถบนำทางบนมือถือ'}
        className="fixed bottom-0 inset-x-0 z-40 md:hidden print:hidden select-none"
      >
        <div className="relative w-full drop-shadow-[0_-6px_20px_rgba(15,23,42,0.08)] dark:drop-shadow-[0_-6px_22px_rgba(0,0,0,0.45)]">
          {/* 3-Piece Responsive Curved-Notch Surface (Never stretches center curve) */}
          <div className="pointer-events-none flex items-end w-full h-[68px]">
            <div className="flex-1 h-full bg-white dark:bg-slate-900 rounded-tl-[24px] border-t border-slate-200/80 dark:border-slate-800" />
            <svg
              width="116"
              height="68"
              viewBox="0 0 116 68"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="w-[116px] h-[68px] shrink-0 block -mx-[0.5px]"
            >
              <path
                d="M 0 0.5 L 8 0.5 C 21 0.5 23 40 58 40 C 93 40 95 0.5 108 0.5 L 116 0.5 L 116 68 L 0 68 Z"
                className="fill-white dark:fill-slate-900"
              />
              <path
                d="M 0 0.5 L 8 0.5 C 21 0.5 23 40 58 40 C 93 40 95 0.5 108 0.5 L 116 0.5"
                className="stroke-slate-200/80 dark:stroke-slate-800"
                strokeWidth="1"
              />
            </svg>
            <div className="flex-1 h-full bg-white dark:bg-slate-900 rounded-tr-[24px] border-t border-slate-200/80 dark:border-slate-800" />
          </div>

          {/* Safe-Area Bottom Extension (iOS Home Indicator) */}
          <div
            className="bg-white dark:bg-slate-900 w-full"
            style={{ height: 'env(safe-area-inset-bottom, 0px)' }}
          />

          {/* Elevated Center Circular FAB (Menu - No lock badge) */}
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={isEn ? 'Menu' : 'เมนู'}
            aria-expanded={menuOpen}
            className="absolute left-1/2 -translate-x-1/2 -top-[24px] w-[56px] h-[56px] rounded-full flex items-center justify-center transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer"
            style={
              menuOpen || isMenuRouteActive
                ? {
                    backgroundColor: resolvedAccent,
                    color: '#ffffff',
                    boxShadow: `0 10px 24px -6px ${resolvedAccent}80, 0 2px 8px rgba(15,23,42,0.12)`,
                  }
                : {
                    boxShadow:
                      '0 8px 22px -4px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08)',
                  }
            }
          >
            <span
              className={`w-full h-full rounded-full flex items-center justify-center border transition-colors ${
                menuOpen || isMenuRouteActive
                  ? 'border-transparent'
                  : 'bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700'
              }`}
              style={!menuOpen && !isMenuRouteActive ? { color: resolvedAccent } : undefined}
            >
              {menuOpen ? (
                <X className="w-6 h-6" strokeWidth={2.2} />
              ) : (
                <LayoutGrid className="w-[23px] h-[23px]" strokeWidth={2} />
              )}
            </span>
          </button>

          {/* 5-Slot Interactive Touch Grid */}
          <div className="absolute inset-x-0 top-0 h-[68px] grid grid-cols-5 items-end px-1 pb-2">
            {/* Slot 1: Home */}
            <button
              type="button"
              onClick={handleGoHome}
              aria-current={isHomeActive ? 'page' : undefined}
              className="min-h-[54px] w-full flex flex-col items-center justify-end gap-1 rounded-xl transition-colors active:scale-95 focus-visible:outline-none cursor-pointer"
              style={isHomeActive ? { color: resolvedAccent } : undefined}
            >
              <Home
                className={`w-[22px] h-[22px] transition-colors ${
                  isHomeActive ? '' : 'text-slate-500 dark:text-slate-400'
                }`}
                strokeWidth={isHomeActive ? 2.3 : 1.85}
              />
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isHomeActive
                    ? 'font-bold'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Home' : 'หน้าหลัก'}
              </span>
            </button>

            {/* Slot 2: Bookshelf (Changed from Search) */}
            <button
              type="button"
              onClick={handleGoBookshelf}
              aria-current={isBookshelfActive ? 'page' : undefined}
              className="min-h-[54px] w-full flex flex-col items-center justify-end gap-1 rounded-xl transition-colors active:scale-95 focus-visible:outline-none cursor-pointer"
              style={isBookshelfActive ? { color: resolvedAccent } : undefined}
            >
              <BookMarked
                className={`w-[22px] h-[22px] transition-colors ${
                  isBookshelfActive ? '' : 'text-slate-500 dark:text-slate-400'
                }`}
                strokeWidth={isBookshelfActive ? 2.3 : 1.85}
              />
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isBookshelfActive
                    ? 'font-bold'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Bookshelf' : 'ชั้นหนังสือ'}
              </span>
            </button>

            {/* Slot 3: Center Menu Label (paired with elevated FAB above) */}
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="min-h-[26px] w-full flex flex-col items-center justify-end rounded-xl focus-visible:outline-none cursor-pointer"
              style={menuOpen || isMenuRouteActive ? { color: resolvedAccent } : undefined}
            >
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  menuOpen || isMenuRouteActive
                    ? 'font-bold'
                    : 'font-semibold text-slate-700 dark:text-slate-200'
                }`}
              >
                {isEn ? 'Menu' : 'เมนู'}
              </span>
            </button>

            {/* Slot 4: Message / Chat (or Analytics fallback if chat disabled) */}
            <button
              type="button"
              onClick={handleGoChatOrAnalytics}
              aria-current={isChatOrStatsActive ? 'page' : undefined}
              aria-label={
                chatEnabled
                  ? visibleUnreadChatCount > 0
                    ? isEn
                      ? `Chat (${visibleUnreadChatCount} unread messages)`
                      : `แชท (${visibleUnreadChatCount} ข้อความใหม่ยังไม่อ่าน)`
                    : isEn
                      ? 'Chat'
                      : 'แชท'
                  : isEn
                    ? 'Stats'
                    : 'สถิติ'
              }
              className="relative min-h-[54px] w-full flex flex-col items-center justify-end gap-1 rounded-xl transition-colors active:scale-95 focus-visible:outline-none cursor-pointer"
              style={isChatOrStatsActive ? { color: resolvedAccent } : undefined}
            >
              <span className="relative inline-flex overflow-visible">
                {chatEnabled ? (
                  <Send
                    className={`w-[21px] h-[21px] transition-colors ${
                      isChatOrStatsActive ? '' : 'text-slate-500 dark:text-slate-400'
                    }`}
                    strokeWidth={isChatOrStatsActive ? 2.25 : 1.85}
                  />
                ) : (
                  <BarChart3
                    className={`w-[22px] h-[22px] transition-colors ${
                      isChatOrStatsActive ? '' : 'text-slate-500 dark:text-slate-400'
                    }`}
                    strokeWidth={isChatOrStatsActive ? 2.3 : 1.85}
                  />
                )}
                {visibleUnreadChatCount > 0 && (
                  <span className="absolute -top-2 -right-2.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums shadow-sm ring-2 ring-white dark:ring-slate-900">
                    <span className="absolute inset-0 rounded-full bg-rose-400 animate-ping opacity-55 pointer-events-none" />
                    <span className="relative">
                      {visibleUnreadChatCount > 99 ? '99+' : visibleUnreadChatCount}
                    </span>
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isChatOrStatsActive
                    ? 'font-bold'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {chatEnabled ? (isEn ? 'Chat' : 'แชท') : isEn ? 'Stats' : 'สถิติ'}
              </span>
            </button>

            {/* Slot 5: Profile / Sign In */}
            <button
              type="button"
              onClick={handleGoProfileOrSignIn}
              aria-current={isProfileActive ? 'page' : undefined}
              className="min-h-[54px] w-full flex flex-col items-center justify-end gap-1 rounded-xl transition-colors active:scale-95 focus-visible:outline-none cursor-pointer"
              style={isProfileActive ? { color: resolvedAccent } : undefined}
            >
              {isLoggedIn && opacMemberSession?.member?.image_url && !avatarFailed ? (
                <img
                  src={opacMemberSession.member.image_url}
                  alt={memberName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-[23px] h-[23px] rounded-full object-cover ring-2"
                  style={{
                    borderColor: isProfileActive ? resolvedAccent : 'transparent',
                    ['--tw-ring-color' as string]: isProfileActive ? resolvedAccent : 'transparent',
                  }}
                />
              ) : (
                <User
                  className={`w-[22px] h-[22px] transition-colors ${
                    isProfileActive ? '' : 'text-slate-500 dark:text-slate-400'
                  }`}
                  strokeWidth={isProfileActive ? 2.3 : 1.85}
                />
              )}
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isProfileActive
                    ? 'font-bold'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {isLoggedIn
                  ? isEn
                    ? 'Profile'
                    : 'โปรไฟล์'
                  : isEn
                    ? 'Sign In'
                    : 'เข้าสู่ระบบ'}
              </span>
            </button>
          </div>
        </div>
      </nav>
    </>
  );
};

import type { MainTabType } from '../components/MultiLevelSidebar';
import type { SystemAdminSubTab } from '../components/SystemAdminPanel';
import type { StaffProfileTab } from '../components/StaffProfilePanel';

export type PortalRouteMode = 'opac' | 'admin';

export type PublicOpacViewType =
  | 'home_overview'
  | 'home_opac'
  | 'opac_analytics'
  | 'home_rules'
  | 'home_computer'
  | 'home_computer_report'
  | 'home_attendance'
  | 'my_library'
  | 'member_profile'
  | 'article_detail'
  | 'member_chat';

export type OpacMyLibraryTabType =
  | 'active_loans'
  | 'reservations'
  | 'book_suggestions'
  | 'borrowing_history'
  | 'overdue_history'
  | 'usage_history'
  | 'my_list';

export interface ParsedAppRoute {
  routeMode: PortalRouteMode;
  publicOpacView: PublicOpacViewType;
  opacMyLibraryTab: OpacMyLibraryTabType;
  opacMemberProfileTab: StaffProfileTab;
  activeTab: MainTabType;
  activeSubItemId: string;
  activeSystemAdminSubTab: SystemAdminSubTab;
  isProfileViewOpen: boolean;
  profileInitialTab: StaffProfileTab;
  isAdminChatOpen: boolean;
  bookId: string | null;
  articleId: string | null;
  hasExplicitAdminSubRoute: boolean;
  shouldCanonicalize: boolean;
}

export interface BuildAppPathState {
  routeMode: PortalRouteMode;
  publicOpacView: PublicOpacViewType;
  opacMyLibraryTab: OpacMyLibraryTabType;
  opacMemberProfileTab: StaffProfileTab;
  isOpacMemberLoggedIn: boolean;
  activeTab: MainTabType;
  activeSubItemId: string;
  activeSystemAdminSubTab: SystemAdminSubTab;
  isProfileViewOpen: boolean;
  profileInitialTab: StaffProfileTab;
  isAdminChatOpen?: boolean;
  selectedBookId: string | null;
  selectedArticleId?: string | null;
}

const PROFILE_TAB_TO_SLUG: Record<StaffProfileTab, string> = {
  personal: 'personal',
  id_card: 'id-card',
  login_history: 'login-history',
  edit_history: 'edit-history',
};

const SLUG_TO_PROFILE_TAB: Record<string, StaffProfileTab> = {
  personal: 'personal',
  'id-card': 'id_card',
  id_card: 'id_card',
  'login-history': 'login_history',
  login_history: 'login_history',
  'edit-history': 'edit_history',
  edit_history: 'edit_history',
};

const MY_LIBRARY_TAB_TO_SLUG: Record<OpacMyLibraryTabType, string> = {
  active_loans: 'loans',
  reservations: 'holds',
  book_suggestions: 'suggestions',
  borrowing_history: 'history',
  overdue_history: 'overdue',
  usage_history: 'usage',
  my_list: 'my-list',
};

const SLUG_TO_MY_LIBRARY_TAB: Record<string, OpacMyLibraryTabType> = {
  loans: 'active_loans',
  'active-loans': 'active_loans',
  active_loans: 'active_loans',
  ebooks: 'active_loans',
  holds: 'reservations',
  reservations: 'reservations',
  suggestions: 'book_suggestions',
  'book-suggestions': 'book_suggestions',
  book_suggestions: 'book_suggestions',
  history: 'borrowing_history',
  'borrowing-history': 'borrowing_history',
  borrowing_history: 'borrowing_history',
  overdue: 'overdue_history',
  fines: 'overdue_history',
  'overdue-history': 'overdue_history',
  overdue_history: 'overdue_history',
  usage: 'usage_history',
  'usage-history': 'usage_history',
  usage_history: 'usage_history',
  'my-list': 'my_list',
  my_list: 'my_list',
  mylist: 'my_list',
};

const HOME_SUB_TO_SLUG: Record<string, string> = {
  home_overview: '',
  home_daily_alerts: 'daily-alerts',
  home_opac: 'opac',
  home_rules: 'rules',
  home_attendance: 'attendance',
  home_computer: 'computer',
  home_computer_report: 'computer-report',
};

const SLUG_TO_HOME_SUB: Record<string, string> = {
  '': 'home_overview',
  overview: 'home_overview',
  'daily-alerts': 'home_daily_alerts',
  daily_alerts: 'home_daily_alerts',
  opac: 'home_opac',
  rules: 'home_rules',
  attendance: 'home_attendance',
  computer: 'home_computer',
  'computer-report': 'home_computer_report',
};

const MEMBER_SECTION_SUB_IDS = new Set([
  'mbr_list',
  'mbr_add',
  'mbr_print_card',
  'mbr_import',
  'mbr_bulk_status',
  'mbr_cancel',
]);

const CIRCULATION_SUB_TO_PATH: Record<string, string> = {
  mbr_search: '/admin/circulation/search',
  mbr_info: '/admin/circulation/member-info',
  mbr_edit: '/admin/circulation/member-edit',
  mbr_delete: '/admin/circulation/member-delete',
  mbr_account: '/admin/circulation/member-account',
  mbr_lost_items: '/admin/circulation/member-lost-items',
  mbr_history: '/admin/circulation/member-history',
  mbr_private_chat: '/admin/circulation/member-chat',
  circ_return: '/admin/circulation/return',
  mbr_list: '/admin/members/list',
  mbr_add: '/admin/members/add',
  mbr_print_card: '/admin/members/print-card',
  mbr_import: '/admin/members/import',
  mbr_bulk_status: '/admin/members/bulk-status',
  mbr_cancel: '/admin/members/cancel',
};

const SLUG_TO_CIRCULATION_SUB: Record<string, string> = {
  '': 'mbr_search',
  search: 'mbr_search',
  'member-info': 'mbr_info',
  info: 'mbr_info',
  'member-edit': 'mbr_edit',
  edit: 'mbr_edit',
  'member-delete': 'mbr_delete',
  'member-account': 'mbr_account',
  account: 'mbr_account',
  'member-lost-items': 'mbr_lost_items',
  'lost-items': 'mbr_lost_items',
  'member-history': 'mbr_history',
  history: 'mbr_history',
  'member-chat': 'mbr_private_chat',
  return: 'circ_return',
  members: 'mbr_list',
  list: 'mbr_list',
  add: 'mbr_add',
  'add-member': 'mbr_add',
  'print-card': 'mbr_print_card',
  import: 'mbr_import',
  'bulk-status': 'mbr_bulk_status',
  cancel: 'mbr_cancel',
};

const SLUG_TO_MEMBERS_SUB: Record<string, string> = {
  '': 'mbr_list',
  list: 'mbr_list',
  add: 'mbr_add',
  'print-card': 'mbr_print_card',
  import: 'mbr_import',
  'bulk-status': 'mbr_bulk_status',
  cancel: 'mbr_cancel',
};

const CATALOGING_SUB_TO_SLUG: Record<string, string> = {
  adm_search: 'search',
  adm_list: 'search',
  adm_manage_bib: 'manage-bib',
  adm_edit_bib: 'edit-bib',
  adm_edit_marc: 'edit-marc',
  adm_bib_history: 'history',
  adm_add_copy: 'add-copy',
  adm_reservations: 'reservations',
  adm_delete_bib: 'delete-bib',
  adm_add_bib: 'add-bib',
  adm_bulk_delete: 'bulk-delete',
  adm_recommended: 'recommended',
  adm_import_bib: 'import',
  adm_marc21_ai: 'marc21-ai',
  adm_cover_scanner: 'scanner',
  adm_damaged_status: 'damaged-status',
  adm_catalog_health: 'catalog-health',
  adm_all_books: 'all-books',
};

const SLUG_TO_CATALOGING_SUB: Record<string, string> = {
  '': 'adm_search',
  search: 'adm_search',
  list: 'adm_search',
  'manage-bib': 'adm_manage_bib',
  'edit-bib': 'adm_edit_bib',
  'edit-marc': 'adm_edit_marc',
  history: 'adm_bib_history',
  'add-copy': 'adm_add_copy',
  reservations: 'adm_reservations',
  'delete-bib': 'adm_delete_bib',
  'add-bib': 'adm_add_bib',
  'bulk-delete': 'adm_bulk_delete',
  recommended: 'adm_recommended',
  import: 'adm_import_bib',
  'marc21-ai': 'adm_marc21_ai',
  scanner: 'adm_cover_scanner',
  'damaged-status': 'adm_damaged_status',
  'catalog-health': 'adm_catalog_health',
  'all-books': 'adm_all_books',
};

const ACQUISITION_SUB_TO_SLUG: Record<string, string> = {
  // 1. งานจัดหา บริหารงบและแผน
  acq_suggestions: 'suggestions',
  fin_budgets: 'budgets',
  acq_po: 'po',
  acq_receipt_invoice: 'receipt-invoice',
  acq_project_management: 'projects',
  acq_reports: 'reports',
  acq_budget_docs: 'budget-docs',
  // 2. งานเทคนิคและซ่อมบำรุง
  tech_repair_weeding: 'tech-repair',
  tech_cover_design: 'tech-cover-design',
  tech_stocktaking: 'tech-stocktaking',
  // 3. งานพิมพ์และสนับสนุน
  rpt_bcd_horizontal: 'print-barcode-horizontal',
  rpt_bcd_qr_4col: 'print-qr-4col',
  rpt_bcd_qr_5col: 'print-qr-5col',
  rpt_bcd_vertical: 'print-barcode-vertical',
  rpt_bcd_callno: 'print-callno',
  rpt_bcd_callno_color: 'print-callno-color',
  prt_member_cards: 'print-member-cards',
  prt_shelf_guides: 'print-shelf-guides',
  // 4. งานส่งเสริมการอ่าน
  promo_activities: 'promo-activities',
  promo_reading_points: 'promo-reading-points',
  promo_leaderboard: 'promo-leaderboard',
  promo_certificates: 'promo-certificates',
  // 5. งานบริการ
  svc_opac_cms: 'svc-opac-cms',
  svc_room_booking: 'svc-room-booking',
  svc_book_suggestions: 'svc-book-suggestions',
  svc_pc_logs: 'svc-pc-logs',
  svc_gate_counter: 'svc-gate-counter',
  // 6. งานเอกสารและสารบรรณ
  doc_registry: 'doc-registry',
  doc_templates: 'doc-templates',
  doc_inventory: 'doc-inventory',
};

const SLUG_TO_ACQUISITION_SUB: Record<string, string> = {
  '': 'fin_budgets',
  suggestions: 'acq_suggestions',
  budgets: 'fin_budgets',
  po: 'acq_po',
  'receipt-invoice': 'acq_receipt_invoice',
  projects: 'acq_project_management',
  reports: 'acq_reports',
  'budget-docs': 'acq_budget_docs',
  'tech-repair': 'tech_repair_weeding',
  'tech-cover-design': 'tech_cover_design',
  'tech-stocktaking': 'tech_stocktaking',
  'print-barcode-horizontal': 'rpt_bcd_horizontal',
  'print-qr-4col': 'rpt_bcd_qr_4col',
  'print-qr-5col': 'rpt_bcd_qr_5col',
  'print-barcode-vertical': 'rpt_bcd_vertical',
  'print-callno': 'rpt_bcd_callno',
  'print-callno-color': 'rpt_bcd_callno_color',
  'print-member-cards': 'prt_member_cards',
  'print-shelf-guides': 'prt_shelf_guides',
  'promo-activities': 'promo_activities',
  'promo-reading-points': 'promo_reading_points',
  'promo-leaderboard': 'promo_leaderboard',
  'promo-certificates': 'promo_certificates',
  'svc-opac-cms': 'svc_opac_cms',
  'svc-room-booking': 'svc_room_booking',
  'svc-book-suggestions': 'svc_book_suggestions',
  'svc-pc-logs': 'svc_pc_logs',
  'svc-gate-counter': 'svc_gate_counter',
  'doc-registry': 'doc_registry',
  'doc-templates': 'doc_templates',
  'doc-inventory': 'doc_inventory',
};

interface SystemRouteEntry {
  slug: string;
  subTab: SystemAdminSubTab;
  subItemId: string;
}

const SYSTEM_ROUTE_ENTRIES: SystemRouteEntry[] = [
  { slug: 'library-settings', subTab: 'library_settings', subItemId: 'sys_library_settings' },
  { slug: 'branches', subTab: 'library_branches', subItemId: 'sys_library_branches' },
  { slug: 'holidays', subTab: 'holiday_calendar', subItemId: 'sys_holiday_calendar' },
  { slug: 'user-groups', subTab: 'user_groups', subItemId: 'sys_user_groups' },
  { slug: 'users', subTab: 'system_users', subItemId: 'sys_system_users' },
  { slug: 'member-types', subTab: 'member_types', subItemId: 'sys_member_types' },
  { slug: 'grades-positions', subTab: 'grades_positions', subItemId: 'sys_grades_positions' },
  { slug: 'resource-types', subTab: 'resource_types', subItemId: 'sys_resource_types' },
  { slug: 'storage-locations', subTab: 'storage_locations', subItemId: 'sys_storage_locations' },
  { slug: 'borrowing-privileges', subTab: 'borrowing_privileges', subItemId: 'sys_borrowing_privileges' },
  { slug: 'procurement/receipt-conditions', subTab: 'procurement_settings', subItemId: 'sys_proc_receipt_conditions' },
  { slug: 'procurement/account-categories', subTab: 'procurement_settings', subItemId: 'sys_proc_account_categories' },
  { slug: 'procurement/expense-categories', subTab: 'procurement_settings', subItemId: 'sys_proc_expense_categories' },
  { slug: 'procurement/budget-categories', subTab: 'procurement_settings', subItemId: 'sys_proc_budget_categories' },
  { slug: 'procurement/payment-methods', subTab: 'procurement_settings', subItemId: 'sys_proc_payment_methods' },
  { slug: 'barcode-format', subTab: 'barcode_format', subItemId: 'sys_barcode_format' },
  { slug: 'backup-logs', subTab: 'backup_logs', subItemId: 'sys_backup_logs' },
  { slug: 'articles/editor', subTab: 'articles_news', subItemId: 'art_editor' },
  { slug: 'articles/categories', subTab: 'articles_news', subItemId: 'art_categories_tags' },
  { slug: 'articles/publish', subTab: 'articles_news', subItemId: 'art_publish_settings' },
  { slug: 'articles/list', subTab: 'articles_news', subItemId: 'art_list' },
  { slug: 'opac/general', subTab: 'opac_settings', subItemId: 'opac_general' },
  { slug: 'opac/display', subTab: 'opac_settings', subItemId: 'opac_display' },
  { slug: 'opac/member-preview', subTab: 'opac_settings', subItemId: 'opac_member_preview' },
  { slug: 'screen/theme', subTab: 'system_screen', subItemId: 'scr_theme' },
  { slug: 'screen/widgets', subTab: 'system_screen', subItemId: 'scr_widgets' },
  { slug: 'notifications/templates', subTab: 'notifications', subItemId: 'notif_templates' },
  { slug: 'notifications/daily-alerts', subTab: 'notifications', subItemId: 'notif_daily_alerts' },
  { slug: 'notifications/duration', subTab: 'notifications', subItemId: 'notif_duration' },
  { slug: 'notifications/channels', subTab: 'notifications', subItemId: 'notif_channels' },
  { slug: 'notifications/chat', subTab: 'notifications', subItemId: 'notif_chat' },
  { slug: 'notifications/preview', subTab: 'notifications', subItemId: 'notif_preview_test' },
  { slug: 'report-settings/cashflow', subTab: 'manage_reports', subItemId: 'rpt_set_cashflow' },
  { slug: 'report-settings/billing', subTab: 'manage_reports', subItemId: 'rpt_set_billing' },
  { slug: 'report-settings/categories', subTab: 'manage_reports', subItemId: 'rpt_set_categories' },
];

const SYSTEM_SUB_ITEM_TO_SLUG = new Map<string, string>(
  SYSTEM_ROUTE_ENTRIES.map((e) => [e.subItemId, e.slug])
);
const SYSTEM_SUB_TAB_TO_DEFAULT_SLUG = new Map<SystemAdminSubTab, string>();
for (const entry of SYSTEM_ROUTE_ENTRIES) {
  if (!SYSTEM_SUB_TAB_TO_DEFAULT_SLUG.has(entry.subTab)) {
    SYSTEM_SUB_TAB_TO_DEFAULT_SLUG.set(entry.subTab, entry.slug);
  }
}
const SLUG_TO_SYSTEM_ROUTE = new Map<string, SystemRouteEntry>(
  SYSTEM_ROUTE_ENTRIES.map((e) => [e.slug, e])
);

// Friendly top-level aliases for system admin sections
const SYSTEM_ALIAS_TO_SLUG: Record<string, string> = {
  '': 'library-settings',
  procurement: 'procurement/receipt-conditions',
  articles: 'articles/editor',
  opac: 'opac/general',
  screen: 'screen/theme',
  notifications: 'notifications/templates',
  'report-settings': 'report-settings/cashflow',
};

function reportIdToSlug(subItemId: string): string {
  const clean = String(subItemId || 'rpt_overview').trim();
  if (!clean || clean === 'rpt_overview') return 'overview';
  if (clean.startsWith('rpt_')) {
    return clean.slice(4).replace(/_/g, '-');
  }
  return clean.replace(/_/g, '-');
}

function reportSlugToId(slug: string): string {
  const clean = String(slug || '').trim().toLowerCase();
  if (!clean || clean === 'overview') return 'rpt_overview';
  if (clean.startsWith('fin-') || clean.startsWith('pos-')) {
    return clean.replace(/-/g, '_');
  }
  if (clean.startsWith('rpt-')) {
    return clean.replace(/-/g, '_');
  }
  return `rpt_${clean.replace(/-/g, '_')}`;
}

function normalizePathname(rawPathname: string): string {
  const withoutQuery = String(rawPathname || '/').split('?')[0].split('#')[0];
  const trimmed = withoutQuery.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function resolvePortalRouteMode(pathname: string): PortalRouteMode {
  const normalized = normalizePathname(pathname).toLowerCase();
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return 'admin';
  }
  return 'opac';
}

export function parseAppPath(
  rawPathname: string,
  rawSearch = ''
): ParsedAppRoute {
  const normalized = normalizePathname(rawPathname);
  const lower = normalized.toLowerCase();
  const segments = normalized.split('/').filter(Boolean);
  const lowerSegments = segments.map((s) => s.toLowerCase());

  // Legacy ?book=<id> fallback support
  let legacyBookId: string | null = null;
  if (rawSearch) {
    try {
      const params = new URLSearchParams(rawSearch);
      const qBook = params.get('book');
      if (qBook && qBook.trim()) legacyBookId = qBook.trim();
    } catch {}
  }

  const base: ParsedAppRoute = {
    routeMode: 'opac',
    publicOpacView: 'home_overview',
    opacMyLibraryTab: 'active_loans',
    opacMemberProfileTab: 'personal',
    activeTab: 'home',
    activeSubItemId: 'home_overview',
    activeSystemAdminSubTab: 'library_settings',
    isProfileViewOpen: false,
    profileInitialTab: 'personal',
    isAdminChatOpen: false,
    bookId: legacyBookId,
    articleId: null,
    hasExplicitAdminSubRoute: false,
    shouldCanonicalize: false,
  };

  // Root / or /opac or /opac/index.php -> canonical /opac/home
  if (
    lower === '/' ||
    lower === '/opac' ||
    lower === '/opac/index.php' ||
    lower === '/index.html'
  ) {
    return {
      ...base,
      routeMode: 'opac',
      publicOpacView: 'home_overview',
      shouldCanonicalize: true,
    };
  }

  // =========================================================================
  // OPAC ROUTES (/opac/...)
  // =========================================================================
  if (lowerSegments[0] === 'opac') {
    const section = lowerSegments[1] || 'home';
    const sub = lowerSegments[2] || '';

    if (section === 'home') {
      return { ...base, routeMode: 'opac', publicOpacView: 'home_overview' };
    }
    if (section === 'search') {
      return { ...base, routeMode: 'opac', publicOpacView: 'home_opac' };
    }
    if (section === 'analytics') {
      return { ...base, routeMode: 'opac', publicOpacView: 'opac_analytics' };
    }
    if (section === 'services') {
      if (sub === 'rules') {
        return { ...base, routeMode: 'opac', publicOpacView: 'home_rules' };
      }
      if (sub === 'computer') {
        return { ...base, routeMode: 'opac', publicOpacView: 'home_computer' };
      }
      if (sub === 'computer-report') {
        return { ...base, routeMode: 'opac', publicOpacView: 'home_computer_report' };
      }
      if (sub === 'attendance') {
        return { ...base, routeMode: 'opac', publicOpacView: 'home_attendance' };
      }
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'home_rules',
        shouldCanonicalize: true,
      };
    }
    if (section === 'book' && segments[2]) {
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'home_opac',
        bookId: safeDecodeSegment(segments[2]),
      };
    }
    if (section === 'login') {
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'my_library',
        opacMyLibraryTab: 'active_loans',
      };
    }
    if (section === 'my-library') {
      const mappedTab = SLUG_TO_MY_LIBRARY_TAB[sub] || 'active_loans';
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'my_library',
        opacMyLibraryTab: mappedTab,
        shouldCanonicalize: sub === '' || !SLUG_TO_MY_LIBRARY_TAB[sub],
      };
    }
    if (section === 'profile') {
      const mappedProfileTab = SLUG_TO_PROFILE_TAB[sub] || 'personal';
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'member_profile',
        opacMemberProfileTab: mappedProfileTab,
        shouldCanonicalize: sub === '' || !SLUG_TO_PROFILE_TAB[sub],
      };
    }

    if (section === 'articles' || section === 'article') {
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'article_detail',
        articleId: segments[2] ? safeDecodeSegment(segments[2]) : null,
      };
    }
    if (section === 'chat') {
      return {
        ...base,
        routeMode: 'opac',
        publicOpacView: 'member_chat',
      };
    }

    return {
      ...base,
      routeMode: 'opac',
      publicOpacView: 'home_overview',
      shouldCanonicalize: true,
    };
  }

  // =========================================================================
  // ADMIN ROUTES (/admin/...)
  // =========================================================================
  if (lowerSegments[0] === 'admin') {
    const section = lowerSegments[1] || '';
    const rest = lowerSegments.slice(2).join('/');

    if (!section) {
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'home',
        activeSubItemId: 'home_overview',
        hasExplicitAdminSubRoute: false,
        shouldCanonicalize: false,
      };
    }

    if (section === 'book' && segments[2]) {
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'home',
        activeSubItemId: 'home_opac',
        bookId: safeDecodeSegment(segments[2]),
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'articles' || section === 'article') {
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'home',
        activeSubItemId: 'home_overview',
        articleId: segments[2] ? safeDecodeSegment(segments[2]) : null,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'chat') {
      return {
        ...base,
        routeMode: 'admin',
        isAdminChatOpen: true,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'profile') {
      const mappedTab = SLUG_TO_PROFILE_TAB[rest] || 'personal';
      return {
        ...base,
        routeMode: 'admin',
        isProfileViewOpen: true,
        profileInitialTab: mappedTab,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'home') {
      const subId = SLUG_TO_HOME_SUB[rest] || 'home_overview';
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'home',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'circulation') {
      const subId = SLUG_TO_CIRCULATION_SUB[rest] || 'mbr_search';
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'circulation',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'members') {
      const subId = SLUG_TO_MEMBERS_SUB[rest] || 'mbr_list';
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'circulation',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'cataloging') {
      const mapped = SLUG_TO_CATALOGING_SUB[rest];
      const subId =
        mapped ||
        (rest ? `adm_${rest.replace(/-/g, '_')}` : 'adm_search');
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'admin',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'acquisition' || section === 'management') {
      const subId = SLUG_TO_ACQUISITION_SUB[rest] || 'fin_budgets';
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'acquisition',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'system') {
      const canonicalSlug = SYSTEM_ALIAS_TO_SLUG[rest] ?? rest;
      const matched = SLUG_TO_SYSTEM_ROUTE.get(canonicalSlug);
      if (matched) {
        return {
          ...base,
          routeMode: 'admin',
          activeTab: 'system_admin',
          activeSubItemId: matched.subItemId,
          activeSystemAdminSubTab: matched.subTab,
          hasExplicitAdminSubRoute: true,
        };
      }
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'system_admin',
        activeSubItemId: 'sys_library_settings',
        activeSystemAdminSubTab: 'library_settings',
        hasExplicitAdminSubRoute: true,
      };
    }

    if (section === 'reports') {
      const subId = reportSlugToId(rest);
      if (subId.startsWith('rpt_bcd_')) {
        return {
          ...base,
          routeMode: 'admin',
          activeTab: 'acquisition',
          activeSubItemId: subId,
          hasExplicitAdminSubRoute: true,
        };
      }
      return {
        ...base,
        routeMode: 'admin',
        activeTab: 'reports',
        activeSubItemId: subId,
        hasExplicitAdminSubRoute: true,
      };
    }

    return {
      ...base,
      routeMode: 'admin',
      activeTab: 'home',
      activeSubItemId: 'home_overview',
      hasExplicitAdminSubRoute: true,
    };
  }

  // Unknown non-admin path -> default to /opac/home
  return {
    ...base,
    routeMode: 'opac',
    publicOpacView: 'home_overview',
    shouldCanonicalize: true,
  };
}

export function buildAppPath(state: BuildAppPathState): string {
  const cleanBookId = state.selectedBookId ? encodeURIComponent(String(state.selectedBookId).trim()) : '';
  const cleanArticleId = state.selectedArticleId ? encodeURIComponent(String(state.selectedArticleId).trim()) : '';

  if (state.routeMode === 'opac') {
    if (cleanBookId) {
      return `/opac/book/${cleanBookId}`;
    }
    if (state.publicOpacView === 'article_detail' || cleanArticleId) {
      return cleanArticleId ? `/opac/articles/${cleanArticleId}` : '/opac/articles';
    }
    if (state.publicOpacView === 'member_chat') {
      return '/opac/chat';
    }
    if (state.publicOpacView === 'home_overview') {
      return '/opac/home';
    }
    if (state.publicOpacView === 'home_opac') {
      return '/opac/search';
    }
    if (state.publicOpacView === 'opac_analytics') {
      return '/opac/analytics';
    }
    if (state.publicOpacView === 'home_rules') {
      return '/opac/services/rules';
    }
    if (state.publicOpacView === 'home_computer') {
      return '/opac/services/computer';
    }
    if (state.publicOpacView === 'home_computer_report') {
      return '/opac/services/computer-report';
    }
    if (state.publicOpacView === 'home_attendance') {
      return '/opac/services/attendance';
    }
    if (state.publicOpacView === 'member_profile') {
      if (!state.isOpacMemberLoggedIn) {
        return '/opac/login';
      }
      const slug = PROFILE_TAB_TO_SLUG[state.opacMemberProfileTab] || 'personal';
      return `/opac/profile/${slug}`;
    }
    if (state.publicOpacView === 'my_library') {
      if (!state.isOpacMemberLoggedIn) {
        return '/opac/login';
      }
      const slug = MY_LIBRARY_TAB_TO_SLUG[state.opacMyLibraryTab] || 'loans';
      return `/opac/my-library/${slug}`;
    }
    return '/opac/home';
  }

  // Admin portal paths
  if (cleanBookId) {
    return `/admin/book/${cleanBookId}`;
  }
  if (cleanArticleId) {
    return `/admin/articles/${cleanArticleId}`;
  }
  if (state.isAdminChatOpen) {
    return '/admin/chat';
  }
  if (state.isProfileViewOpen) {
    const slug = PROFILE_TAB_TO_SLUG[state.profileInitialTab] || 'personal';
    return `/admin/profile/${slug}`;
  }

  if (state.activeTab === 'home') {
    const slug = HOME_SUB_TO_SLUG[state.activeSubItemId] ?? '';
    return slug ? `/admin/home/${slug}` : '/admin/home';
  }

  if (state.activeTab === 'circulation') {
    if (CIRCULATION_SUB_TO_PATH[state.activeSubItemId]) {
      return CIRCULATION_SUB_TO_PATH[state.activeSubItemId];
    }
    return MEMBER_SECTION_SUB_IDS.has(state.activeSubItemId)
      ? '/admin/members/list'
      : '/admin/circulation/search';
  }

  if (state.activeTab === 'admin' || state.activeTab === 'catalog' || state.activeTab === 'marc21' || state.activeTab === 'scanner') {
    if (state.activeTab === 'catalog') {
      return '/admin/cataloging/all-books';
    }
    if (state.activeTab === 'marc21') {
      return '/admin/cataloging/marc21-ai';
    }
    if (state.activeTab === 'scanner') {
      return '/admin/cataloging/scanner';
    }
    const slug =
      CATALOGING_SUB_TO_SLUG[state.activeSubItemId] ||
      String(state.activeSubItemId || 'search')
        .replace(/^adm_/, '')
        .replace(/_/g, '-');
    return `/admin/cataloging/${slug}`;
  }

  if (state.activeTab === 'acquisition') {
    const slug = ACQUISITION_SUB_TO_SLUG[state.activeSubItemId] || 'budgets';
    return `/admin/acquisition/${slug}`;
  }

  if (state.activeTab === 'system_admin') {
    const bySubItem = SYSTEM_SUB_ITEM_TO_SLUG.get(state.activeSubItemId);
    const bySubTab = SYSTEM_SUB_TAB_TO_DEFAULT_SLUG.get(state.activeSystemAdminSubTab);
    const slug = bySubItem || bySubTab || 'library-settings';
    return `/admin/system/${slug}`;
  }

  if (state.activeTab === 'reports') {
    const slug = reportIdToSlug(state.activeSubItemId);
    return `/admin/reports/${slug}`;
  }

  return '/admin/home';
}

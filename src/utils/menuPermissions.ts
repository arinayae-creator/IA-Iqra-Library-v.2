export type MenuPermissionKey =
  | 'home'
  | 'circulation'
  | 'members'
  | 'cataloging'
  | 'acquisition'
  | 'system_admin'
  | 'reports';

export interface SystemMenuPermissionDef {
  key: MenuPermissionKey;
  label: string;
  shortLabel: string;
  enLabel: string;
  description: string;
}

export const SYSTEM_MENU_PERMISSIONS: SystemMenuPermissionDef[] = [
  {
    key: 'home',
    label: 'หน้าแรก',
    shortLabel: 'หน้าแรก',
    enLabel: 'Home',
    description: 'หน้าแรก สืบค้น OPAC สถิติผู้เข้าใช้บริการ และลงชื่อใช้คอมพิวเตอร์',
  },
  {
    key: 'circulation',
    label: 'ยืม-คืนหนังสือ',
    shortLabel: 'ยืม-คืน',
    enLabel: 'Circulation',
    description: 'บริการยืม-คืน ต่ออายุ การจอง และค่าปรับทรัพยากร',
  },
  {
    key: 'members',
    label: 'จัดการสมาชิก',
    shortLabel: 'จัดการสมาชิก',
    enLabel: 'Members',
    description: 'ทะเบียนสมาชิก เพิ่ม/แก้ไข พิมพ์บัตรสมาชิก และนำเข้าข้อมูล',
  },
  {
    key: 'cataloging',
    label: 'จัดการหนังสือ',
    shortLabel: 'จัดการหนังสือ',
    enLabel: 'Cataloging',
    description: 'ลงรายการบรรณานุกรม MARC 21 สแกนหน้าปก และพิมพ์สัน/บาร์โค้ด',
  },
  {
    key: 'acquisition',
    label: 'บริหารงานห้องสมุด',
    shortLabel: 'บริหารงานฯ',
    enLabel: 'Library Mgmt',
    description: 'จัดหา บริหารงบและแผน งานเทคนิค งานพิมพ์ ส่งเสริมการอ่าน งานบริการ และสารบรรณ',
  },
  {
    key: 'system_admin',
    label: 'งานดูแลระบบ',
    shortLabel: 'งานดูแลระบบ',
    enLabel: 'System Admin',
    description: 'ตั้งค่าห้องสมุด กลุ่มผู้ใช้ บัญชีผู้ใช้งานระบบ และโครงสร้างฐานข้อมูล',
  },
  {
    key: 'reports',
    label: 'รายงาน',
    shortLabel: 'รายงาน',
    enLabel: 'Reports',
    description: 'รายงานสถิติ ทรัพยากร การยืม-คืน การเงิน และเอกสารราชการ',
  },
];

export const ALL_CANONICAL_MENU_LABELS: string[] = SYSTEM_MENU_PERMISSIONS.map((m) => m.label);

export const CANONICAL_MENU_LABEL_SET = new Set<string>(ALL_CANONICAL_MENU_LABELS);

const LABEL_TO_KEY = new Map<string, MenuPermissionKey>(
  SYSTEM_MENU_PERMISSIONS.map((m) => [m.label, m.key])
);

const KEY_TO_LABEL = new Map<MenuPermissionKey, string>(
  SYSTEM_MENU_PERMISSIONS.map((m) => [m.key, m.label])
);

export interface LegacyStaffGroupFlags {
  admin_flg?: string | boolean;
  circ_flg?: string | boolean;
  circ_mbr_flg?: string | boolean;
  catalog_flg?: string | boolean;
  reports_flg?: string | boolean;
}

function isFlagYes(val: string | boolean | undefined): boolean {
  if (typeof val === 'boolean') return val;
  return String(val || '').trim().toUpperCase() === 'Y';
}

/**
 * Normalizes a staff_group.permissions array into the exact 7 canonical Thai menu labels.
 * - If `rawPermissions` is already an array containing ONLY canonical labels (including empty `[]`),
 *   it is respected verbatim (so unchecking any menu is strictly preserved).
 * - If `rawPermissions` contains legacy labels (e.g. 'บริการยืม-คืน', 'รายงานสถิติ', 'ตั้งค่าดูแลระบบ',
 *   'สร้าง MARC 21', 'สแกนหน้าปก', 'สืบค้น OPAC', 'สมาชิกภาพ'), they are migrated cleanly to the 7 menus.
 * - If `rawPermissions` is null/undefined/not an array, falls back to legacy *_flg columns.
 */
export function normalizeMenuPermissions(
  rawPermissions: unknown,
  legacyFlags?: LegacyStaffGroupFlags
): string[] {
  if (Array.isArray(rawPermissions)) {
    const cleaned = rawPermissions.map((p) => String(p || '').trim()).filter(Boolean);

    // If empty array, respect empty (or fall back only if legacyFlags explicitly provided and array was empty on old DB)
    if (cleaned.length === 0) {
      if (
        legacyFlags &&
        (isFlagYes(legacyFlags.admin_flg) ||
          isFlagYes(legacyFlags.circ_flg) ||
          isFlagYes(legacyFlags.circ_mbr_flg) ||
          isFlagYes(legacyFlags.catalog_flg) ||
          isFlagYes(legacyFlags.reports_flg))
      ) {
        return deriveMenuPermissionsFromFlags(legacyFlags);
      }
      return [];
    }

    const hasAnyLegacyLabel = cleaned.some((label) => !CANONICAL_MENU_LABEL_SET.has(label));
    if (!hasAnyLegacyLabel) {
      // Preserve canonical order and deduplicate
      const chosen = new Set(cleaned);
      return ALL_CANONICAL_MENU_LABELS.filter((label) => chosen.has(label));
    }

    // Migrate legacy labels cleanly
    const migrated = new Set<string>(['หน้าแรก']);
    for (const item of cleaned) {
      if (CANONICAL_MENU_LABEL_SET.has(item)) {
        migrated.add(item);
        continue;
      }
      if (item === 'บริการยืม-คืน') {
        migrated.add('ยืม-คืนหนังสือ');
      } else if (item === 'สมาชิกภาพ' || item === 'จัดการสมาชิก') {
        migrated.add('จัดการสมาชิก');
      } else if (item === 'สร้าง MARC 21' || item === 'สแกนหน้าปก' || item === 'จัดการหนังสือ') {
        migrated.add('จัดการหนังสือ');
      } else if (item === 'ตั้งค่าดูแลระบบ' || item === 'งานดูแลระบบ') {
        migrated.add('งานดูแลระบบ');
        migrated.add('บริหารงานห้องสมุด');
      } else if (item === 'รายงานสถิติ' || item === 'รายงาน') {
        migrated.add('รายงาน');
      } else if (item === 'สืบค้น OPAC') {
        migrated.add('หน้าแรก');
      } else if (item.includes('จัดหา') || item.includes('บริหารงาน')) {
        migrated.add('บริหารงานห้องสมุด');
      }
    }
    return ALL_CANONICAL_MENU_LABELS.filter((label) => migrated.has(label));
  }

  if (legacyFlags) {
    return deriveMenuPermissionsFromFlags(legacyFlags);
  }
  return ['หน้าแรก'];
}

export function deriveMenuPermissionsFromFlags(flags: LegacyStaffGroupFlags): string[] {
  const result = new Set<string>(['หน้าแรก']);
  if (isFlagYes(flags.circ_flg)) result.add('ยืม-คืนหนังสือ');
  if (isFlagYes(flags.circ_mbr_flg)) result.add('จัดการสมาชิก');
  if (isFlagYes(flags.catalog_flg)) result.add('จัดการหนังสือ');
  if (isFlagYes(flags.admin_flg)) {
    result.add('บริหารงานห้องสมุด');
    result.add('งานดูแลระบบ');
  }
  if (isFlagYes(flags.reports_flg)) result.add('รายงาน');
  return ALL_CANONICAL_MENU_LABELS.filter((label) => result.has(label));
}

export function getAllowedMenuKeys(permissions: string[] | undefined | null): Set<MenuPermissionKey> {
  if (!permissions) {
    // Fallback for sessions without explicit permissions array (e.g. server env passcode admin)
    return new Set<MenuPermissionKey>(SYSTEM_MENU_PERMISSIONS.map((m) => m.key));
  }
  const normalized = normalizeMenuPermissions(permissions);
  const allowed = new Set<MenuPermissionKey>();
  for (const label of normalized) {
    const key = LABEL_TO_KEY.get(label);
    if (key) allowed.add(key);
  }
  return allowed;
}

export function hasMenuPermission(
  permissions: string[] | undefined | null,
  menuKey: MenuPermissionKey
): boolean {
  return getAllowedMenuKeys(permissions).has(menuKey);
}

export function getMenuLabelByKey(menuKey: MenuPermissionKey): string {
  return KEY_TO_LABEL.get(menuKey) || menuKey;
}

export function mapMainTabToMenuKey(
  mainTab: string,
  activeSubItemId?: string
): MenuPermissionKey | null {
  if (mainTab === 'home') return 'home';
  if (mainTab === 'circulation') {
    const memberMgmtSubIds = [
      'mbr_add',
      'mbr_print_card',
      'mbr_import',
      'mbr_bulk_status',
      'mbr_cancel',
      'mbr_list',
    ];
    if (activeSubItemId && memberMgmtSubIds.includes(activeSubItemId)) {
      return 'members';
    }
    return 'circulation';
  }
  if (mainTab === 'admin' || mainTab === 'catalog' || mainTab === 'marc21' || mainTab === 'scanner') {
    return 'cataloging';
  }
  if (mainTab === 'acquisition') return 'acquisition';
  if (mainTab === 'system_admin') return 'system_admin';
  if (mainTab === 'reports') return 'reports';
  return null;
}

export function getDefaultNavigationForMenuKey(menuKey: MenuPermissionKey): {
  tab: 'home' | 'circulation' | 'admin' | 'acquisition' | 'system_admin' | 'reports';
  subItemId: string;
} {
  switch (menuKey) {
    case 'home':
      return { tab: 'home', subItemId: 'home_overview' };
    case 'circulation':
      return { tab: 'circulation', subItemId: 'mbr_search' };
    case 'members':
      return { tab: 'circulation', subItemId: 'mbr_list' };
    case 'cataloging':
      return { tab: 'admin', subItemId: 'adm_search' };
    case 'acquisition':
      return { tab: 'acquisition', subItemId: 'fin_budgets' };
    case 'system_admin':
      return { tab: 'system_admin', subItemId: 'sys_general' };
    case 'reports':
      return { tab: 'reports', subItemId: 'rpt_overview' };
  }
}

import { supabase } from '../../supabaseClient';
import { normalizeMenuPermissions } from './menuPermissions';

export interface SystemAdminFullData {
  librarySettings: any;
  userGroups: any[];
  systemUsers: any[];
  memberTypes: any[];
  gradesPositions: any[];
  holidays: any[];
  holidayTypes: string[];
  holidayTypeColors?: Record<string, string>;
  resourceTypes: any[];
  storageLocations: any[];
  branches: any[];
  privileges: any[];
  barcodeConfig: any;
  auditLogs?: any[];
}

export const DEFAULT_BORROWING_PRIVILEGE_RULE = {
  maxBooks: 6,
  loanDays: 7,
  finePerDay: 1,
  maxRenewals: 3,
  maxReservations: 3
};

function extractNumericCode(item: any, prefixRegex: RegExp, fieldKeys: string[]): number {
  for (const key of fieldKeys) {
    const val = Number(item?.[key]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  const idMatch = String(item?.id || '').match(prefixRegex);
  if (idMatch) {
    const val = Number(idMatch[1]);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return 0;
}

/**
 * Canonical mapping between a Storage Location (`collection_dm`) and its linked
 * Resource Type (`material_type_dm` / `checkout_privs.material_cd`), matching
 * MARC21 auto-mapping rules and dynamic custom resource type names.
 * Note: standalone non-book collections without a dedicated resource type (e.g. เกมการศึกษา, โสตทัศนวัสดุ with loanDays === 0)
 * return null unless a matching custom resource type exists so they stay independent from หนังสือทั่วไป (000-900).
 */
export function resolveLinkedResourceTypeForStorageLocation(
  loc: any,
  resourceTypes: any[] = []
): { material_cd: number; resourceType: string } | null {
  const locId = String(loc?.id || '').trim();
  const locCd = Number(loc?.collection_cd || (locId.match(/^loc_(\d+)$/)?.[1] ?? 0));
  const locName = String(loc?.description || loc?.name || '').trim();
  const locLower = locName.toLowerCase();
  const loanDays = Number(loc?.loanDays ?? loc?.days_due_back ?? 5);

  const normalizedResources = (resourceTypes || [])
    .map((rt, idx) => ({
      material_cd: extractNumericCode(rt, /^rt_(\d+)$/, ['material_cd']) || idx + 1,
      name: String(rt?.description || rt?.name || '').trim()
    }))
    .filter(rt => rt.name !== '');

  const findRtByCodeOrKeyword = (preferredCd: number, keywords: string[]) => {
    const exactMatch = normalizedResources.find(
      rt => locName && (rt.name === locName || rt.name.toLowerCase() === locLower)
    );
    if (exactMatch) return { material_cd: exactMatch.material_cd, resourceType: exactMatch.name };

    const byKeyword = normalizedResources.find(rt =>
      keywords.some(kw => rt.name.toLowerCase().includes(kw.toLowerCase()))
    );
    if (byKeyword) return { material_cd: byKeyword.material_cd, resourceType: byKeyword.name };

    const byCode = normalizedResources.find(rt => rt.material_cd === preferredCd);
    if (byCode) return { material_cd: byCode.material_cd, resourceType: byCode.name };

    return { material_cd: preferredCd, resourceType: keywords[0] || 'หนังสือทั่วไป (000-900)' };
  };

  if (!locName && !(locCd > 0)) return null;

  // 0. Exact resource type name match
  if (locName) {
    const exactRt = normalizedResources.find(rt => rt.name.toLowerCase() === locLower);
    if (exactRt) {
      return { material_cd: exactRt.material_cd, resourceType: exactRt.name };
    }
  }

  // 1. วารสาร (rt_1)
  if (locCd === 21 || locId === 'loc_21' || locName.includes('วารสาร') || locName.includes('นิตยสาร')) {
    return findRtByCodeOrKeyword(1, ['วารสาร']);
  }

  // 2. หนังสือต่างประเทศ (rt_2)
  if (locCd === 23 || locId === 'loc_23' || locName.includes('ต่างประเทศ')) {
    return findRtByCodeOrKeyword(2, ['หนังสือต่างประเทศ']);
  }

  // 3. หนังสือเยาวชน / การ์ตูน (rt_7)
  if (locCd === 11 || locCd === 12 || locCd === 13 || locCd === 14 || locName.includes('การ์ตูน')) {
    return findRtByCodeOrKeyword(7, ['หนังสือเยาวชน']);
  }

  // 4. หนังสือวรรณกรรมเยาวชน (rt_4)
  if (locCd === 18 || locCd === 25 || locName.includes('นวนิยาย') || locName.includes('เรื่องสั้น') || locName.includes('วรรณกรรม')) {
    return findRtByCodeOrKeyword(4, ['หนังสือวรรณกรรมเยาวชน']);
  }

  // 5. หนังสืออ้างอิง (rt_6)
  if (locCd === 19 || locCd === 22 || locCd === 27 || locName.includes('อ้างอิง') || locName.includes('สารานุกรม') || locName.includes('พจนานุกรม') || locLower.includes('ref')) {
    return findRtByCodeOrKeyword(6, ['หนังสืออ้างอิง']);
  }

  // 6. แบบเรียน คู่มือติวสอบ (rt_8)
  if (locCd === 20 || locName.includes('แบบเรียน') || locName.includes('คู่มือติวสอบ')) {
    return findRtByCodeOrKeyword(8, ['แบบเรียน']);
  }

  // 7. หนังสือสำหรับเด็ก (rt_5)
  if (locCd === 15 || locCd === 16 || locCd === 17 || locName.includes('สำหรับเด็ก') || locName.includes('เด็ก')) {
    return findRtByCodeOrKeyword(5, ['หนังสือสำหรับเด็ก']);
  }

  // 8. Standalone non-book / non-loanable corners without a matching resource type
  if (
    locCd === 24 ||
    locCd === 26 ||
    locName.includes('เกมการศึกษา') ||
    locName.includes('บอร์ดเกม') ||
    locName.includes('โสตทัศนวัสดุ')
  ) {
    const dynamicRt = normalizedResources.find(rt =>
      locName.includes(rt.name) || rt.name.includes(locName)
    );
    return dynamicRt ? { material_cd: dynamicRt.material_cd, resourceType: dynamicRt.name } : null;
  }

  // 9. หมวด 000 - 900 -> หนังสือทั่วไป (000-900) (rt_3)
  if (locCd >= 1 && locCd <= 10) {
    return findRtByCodeOrKeyword(3, ['หนังสือทั่วไป']);
  }

  // Dynamic keyword inclusion against existing resourceTypes for custom locations
  const substringMatch = normalizedResources.find(
    rt => locLower.includes(rt.name.toLowerCase()) || rt.name.toLowerCase().includes(locLower)
  );
  if (substringMatch) {
    return { material_cd: substringMatch.material_cd, resourceType: substringMatch.name };
  }

  if (loanDays <= 0) {
    return null;
  }

  return findRtByCodeOrKeyword(3, ['หนังสือทั่วไป']);
}

export function isStorageLocationLinkedToMaterial(
  loc: any,
  materialCd: number,
  resourceTypes: any[] = [],
  resourceTypeName?: string
): boolean {
  const linked = resolveLinkedResourceTypeForStorageLocation(loc, resourceTypes);
  if (!linked) return false;
  if (Number(materialCd) > 0 && Number(linked.material_cd) === Number(materialCd)) {
    return true;
  }
  const targetRt = String(resourceTypeName || '').trim();
  return Boolean(targetRt && linked.resourceType === targetRt);
}

/**
 * Builds the full Borrowing Privileges Matrix automatically from all active
 * Member Types (`mbr_classify_dm`) × all active Resource Types (`material_type_dm`),
 * ordered by Member Type code ASC, then Resource Type code ASC.
 * Preserves existing customized privilege values and populates new pairs with defaults:
 * maxBooks: 6, loanDays: 7, finePerDay: linked collection_dm.daily_late_fee or 1, maxRenewals: 3, maxReservations: 3.
 */
export function buildBorrowingPrivilegeMatrix(
  memberTypes: any[],
  resourceTypes: any[],
  existingPrivileges: any[] = [],
  storageLocations: any[] = []
): any[] {
  const sortedMemberTypes = [...(memberTypes || [])]
    .map((mt, idx) => ({
      mt,
      clsCd: extractNumericCode(mt, /^mt_(\d+)$/, ['dbCode', 'code_num']) || idx + 1,
      name: String(mt?.name || mt?.description || '').trim()
    }))
    .filter(x => x.name !== '')
    .sort((a, b) => a.clsCd - b.clsCd);

  const sortedResourceTypes = [...(resourceTypes || [])]
    .map((rt, idx) => ({
      rt,
      matCd: extractNumericCode(rt, /^rt_(\d+)$/, ['material_cd']) || idx + 1,
      name: String(rt?.description || rt?.name || '').trim()
    }))
    .filter(x => x.name !== '')
    .sort((a, b) => a.matCd - b.matCd);

  // Build map from material_cd -> linked storage location daily_late_fee (for initial seeding)
  const linkedLocFineByMatCd = new Map<number, number>();
  for (const loc of storageLocations || []) {
    const fee = Number(loc?.finePerDay ?? loc?.daily_late_fee);
    if (!Number.isFinite(fee) || fee < 0) continue;
    const linked = resolveLinkedResourceTypeForStorageLocation(loc, resourceTypes);
    if (linked && !linkedLocFineByMatCd.has(linked.material_cd)) {
      linkedLocFineByMatCd.set(linked.material_cd, fee);
    }
  }

  const byCompositeKey = new Map<string, any>();
  const byNamePair = new Map<string, any>();
  for (const p of existingPrivileges || []) {
    const matCd = Number(p.material_cd ?? 0);
    const clsCd = Number(p.classification ?? 0);
    if (matCd > 0 && clsCd > 0) {
      byCompositeKey.set(`${matCd}:${clsCd}`, p);
    }
    const mName = String(p.memberType || p.member_type || '').trim();
    const rName = String(p.resourceType || p.resource_type || '').trim();
    if (mName && rName) {
      byNamePair.set(`${mName}:::${rName}`, p);
    }
  }

  const matrix: any[] = [];
  for (const { clsCd, name: memberType } of sortedMemberTypes) {
    for (const { matCd, name: resourceType } of sortedResourceTypes) {
      const existing =
        byCompositeKey.get(`${matCd}:${clsCd}`) ||
        byNamePair.get(`${memberType}:::${resourceType}`);

      const maxBooks = existing?.maxBooks ?? existing?.checkout_limit;
      const loanDays = existing?.loanDays ?? existing?.loan_days;
      const finePerDay = existing?.finePerDay ?? existing?.fine_per_day;
      const maxRenewals = existing?.maxRenewals ?? existing?.renewal_limit;
      const maxReservations = existing?.maxReservations ?? existing?.max_reservations;
      const fallbackFine = linkedLocFineByMatCd.get(matCd) ?? DEFAULT_BORROWING_PRIVILEGE_RULE.finePerDay;

      matrix.push({
        id: `prv_${matCd}_${clsCd}`,
        material_cd: matCd,
        classification: clsCd,
        memberType,
        resourceType,
        maxBooks: maxBooks !== undefined && maxBooks !== null ? Number(maxBooks) : DEFAULT_BORROWING_PRIVILEGE_RULE.maxBooks,
        loanDays: loanDays !== undefined && loanDays !== null ? Number(loanDays) : DEFAULT_BORROWING_PRIVILEGE_RULE.loanDays,
        finePerDay: finePerDay !== undefined && finePerDay !== null ? Number(finePerDay) : fallbackFine,
        maxRenewals: maxRenewals !== undefined && maxRenewals !== null ? Number(maxRenewals) : DEFAULT_BORROWING_PRIVILEGE_RULE.maxRenewals,
        maxReservations: maxReservations !== undefined && maxReservations !== null ? Number(maxReservations) : DEFAULT_BORROWING_PRIVILEGE_RULE.maxReservations
      });
    }
  }

  return matrix;
}

const escSql = (val: any): string => {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  const s = String(val).replace(/'/g, "''");
  return `'${s}'`;
};

const escMySql = (val: any): string => {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'boolean') return val ? '1' : '0';
  const s = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
  return `'${s}'`;
};

/**
 * Generates PostgreSQL / Supabase SQL script for ALL System Administration tables
 * modeled after mylib2020 schema + relational links across the entire application.
 */
export function generateSupabaseSystemAdminSql(data: SystemAdminFullData): string {
  const s = data.librarySettings || {};
  const w = s.workingDays || {};

  const branchRows = (data.branches || [])
    .map((b, i) => {
      const codeNum = i + 1;
      const bCode = b.code || `BR-0${codeNum}`;
      const desc = b.name || `สาขาที่ ${codeNum}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      return `  (${codeNum}, ${escSql(bCode)}, ${escSql(desc)}, ${escSql(defFlg)}, ${escSql(b.building || '')}, ${escSql(b.librarian || '')}, ${escSql(b.phone || '')}, ${escSql(b.openHours || '')}, ${escSql(b.status || 'เปิดให้บริการ')})`;
    })
    .join(',\n');

  const collectionRows = (data.storageLocations || [])
    .map((loc, i) => {
      const codeNum = i + 1;
      const desc = loc.description || loc.name || `หมวด ${codeNum}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      const days = Number(loc.loanDays ?? 5);
      const fee = Number(loc.finePerDay ?? 1.0).toFixed(2);
      const c1 = loc.noColor ? null : loc.color1 || null;
      const c2 = loc.noColor || !loc.hasColor2 ? null : loc.color2 || null;
      const hasC2 = Boolean(!loc.noColor && loc.hasColor2);
      const noCol = Boolean(loc.noColor);
      const cnt = Number(loc.itemCount ?? 0);
      return `  (${codeNum}, ${escSql(desc)}, ${escSql(defFlg)}, ${days}, ${fee}, ${escSql(c1)}, ${escSql(c2)}, ${hasC2 ? 'TRUE' : 'FALSE'}, ${noCol ? 'TRUE' : 'FALSE'}, ${cnt})`;
    })
    .join(',\n');

  const materialRows = (data.resourceTypes || [])
    .map((rt, i) => {
      const codeNum = i + 1;
      const desc = rt.name || `ทรัพยากร ${codeNum}`;
      const defFlg = rt.name?.includes('หนังสือทั่วไป') ? 'Y' : 'N';
      const img = rt.imageFile || 'catalog.png';
      const cnt = Number(rt.itemCount ?? 0);
      const marcArr = JSON.stringify(rt.marcFields || ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700']);
      return `  (${codeNum}, ${escSql(desc)}, ${escSql(defFlg)}, ${escSql(img)}, ${cnt}, ${escSql(marcArr)}::jsonb)`;
    })
    .join(',\n');

  const mbrClassifyRows = (data.memberTypes || [])
    .map((mt, i) => {
      const codeNum = i + 1;
      const mtCode = mt.code || `MEM-0${codeNum}`;
      const desc = mt.name || `สมาชิก ${codeNum}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      const maxFines = Number(mt.maxFine ?? 100).toFixed(2);
      const durYears = Number(mt.durationYears ?? 3);
      const durDays = Number(mt.durationDays ?? durYears * 365);
      const annualFee = Number(mt.annualFee ?? 0).toFixed(2);
      const depositFee = Number(mt.depositFee ?? 0).toFixed(2);
      const renewalFee = Number(mt.cardRenewalFee ?? 0).toFixed(2);
      return `  (${codeNum}, ${escSql(mtCode)}, ${escSql(desc)}, ${escSql(defFlg)}, ${maxFines}, ${durYears}, ${durDays}, ${annualFee}, ${depositFee}, ${renewalFee}, ${escSql(mt.status || 'ใช้งานปกติ')})`;
    })
    .join(',\n');

  const mbrDegreeRows = (data.gradesPositions || [])
    .map((gp, i) => {
      const codeNum = i + 1;
      const gpCode = gp.code || `GP-0${codeNum}`;
      const desc = gp.name || `ระดับชั้น ${codeNum}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      return `  (${codeNum}, ${escSql(gpCode)}, ${escSql(desc)}, ${escSql(defFlg)}, ${escSql(gp.mappedMemberType || '')})`;
    })
    .join(',\n');

  const calendarDmRows = (data.holidayTypes || [])
    .map((ht, i) => {
      const codeNum = i + 1;
      const defFlg = i === 0 ? 'Y' : 'N';
      return `  (${codeNum}, ${escSql(ht)}, ${escSql(defFlg)})`;
    })
    .join(',\n');

  const calendarRows = (data.holidays || [])
    .map((h, i) => {
      const idNum = i + 1;
      const typeIdx = Math.max(1, (data.holidayTypes || []).indexOf(h.type) + 1);
      const rawDate = String(h.date || '2026-01-01');
      // Convert Buddhist Era year (e.g. 2569-01-01) to Gregorian for SQL DATE if >= 2400
      const parts = rawDate.split('-');
      let sqlDate = rawDate;
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        if (y > 2400) sqlDate = `${y - 543}-${parts[1]}-${parts[2]}`;
      }
      return `  (${idNum}, ${escSql(sqlDate)}, ${typeIdx}, ${escSql(h.name || '')}, ${h.skipFine !== false ? 'TRUE' : 'FALSE'}, ${escSql(h.branch || 'ทุกสาขา')})`;
    })
    .join(',\n');

  const privRows = (data.privileges || [])
    .map((p, i) => {
      const matCode = Number(p.material_cd ?? i + 1);
      const classCode = Number(p.classification ?? i + 1);
      return `  (${matCode}, ${classCode}, ${escSql(p.memberType || '')}, ${escSql(p.resourceType || '')}, ${Number(p.maxBooks ?? 6)}, ${Number(p.maxRenewals ?? 3)}, ${Number(p.loanDays ?? 7)}, ${Number(p.finePerDay ?? 1).toFixed(2)}, ${Number(p.maxReservations ?? 3)})`;
    })
    .join(',\n');

  const staffGroupRows = (data.userGroups || [])
    .map((g, i) => {
      const grpId = i + 1;
      const perms: string[] = Array.isArray(g.permissions) ? g.permissions : [];
      const isAdmin = perms.includes('ตั้งค่าดูแลระบบ') || perms.includes('งานดูแลระบบ') ? 'Y' : 'N';
      const isCirc = perms.includes('บริการยืม-คืน') ? 'Y' : 'N';
      const isMbr = perms.includes('จัดการสมาชิก') || perms.includes('สมาชิกภาพ') ? 'Y' : 'N';
      const isCat = perms.includes('จัดการหนังสือ') || perms.includes('สร้าง MARC 21') ? 'Y' : 'N';
      const isRep = perms.includes('รายงานสถิติ') ? 'Y' : 'N';
      const isSusp = g.status === 'ระงับชั่วคราว' ? 'Y' : 'N';
      return `  (${grpId}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, ${escSql(g.code || `GRP-0${grpId}`)}, ${escSql(g.name || '')}, ${escSql(isSusp)}, ${escSql(isAdmin)}, ${escSql(isCirc)}, ${escSql(isMbr)}, ${escSql(isCat)}, ${escSql(isRep)}, ${escSql(JSON.stringify(perms))}::jsonb, ${escSql(g.description || '')})`;
    })
    .join(',\n');

  const staffRows = (data.systemUsers || [])
    .map((u, i) => {
      const userId = i + 1;
      const nameParts = String(u.fullName || '').trim().split(/\s+/);
      const firstName = nameParts[0] || u.username || '';
      const lastName = nameParts.slice(1).join(' ') || '-';
      const isAdmin = String(u.groupName || '').includes('ผู้ดูแลระบบ') ? 'Y' : 'N';
      const isSusp = u.status === 'ระงับชั่วคราว' ? 'Y' : 'N';
      return `  (${userId}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, ${escSql(u.username || `user_${userId}`)}, md5(${escSql(u.password || 'admin1234')}), ${escSql(lastName)}, ${escSql(firstName)}, ${escSql(isSusp)}, ${escSql(isAdmin)}, 'Y', 'Y', 'Y', 'Y', 1, ${escSql(u.email || '')}, ${escSql(u.phone || '')}, ${escSql(u.branch || 'ทุกสาขา')}, ${escSql(u.groupName || '')})`;
    })
    .join(',\n');

  const bc = data.barcodeConfig || {};

  return `-- =======================================================================================
-- สคริปต์ฐานข้อมูลงานดูแลระบบทั้งหมด (System Administration Master Schema - Supabase / PostgreSQL)
-- โครงสร้างอ้างอิงตามมาตรฐาน mylib2020 และเชื่อมโยงกับทุกหน้าของระบบห้องสมุดอัจฉริยะ
-- (สถานที่จัดเก็บ collection_dm, ประเภททรัพยากร material_type_dm, สาขาห้องสมุด branch_dm ฯลฯ)
-- =======================================================================================

-- 1. ตารางตั้งค่าห้องสมุดหลัก (settings & settings_sbs)
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  library_name VARCHAR(128) DEFAULT 'IAB IQRA LIBRARY',
  library_name_en VARCHAR(255),
  institution_name VARCHAR(255),
  tax_id VARCHAR(64),
  library_code VARCHAR(50),
  marc_org_code VARCHAR(50),
  library_address TEXT,
  library_image_url TEXT,
  use_image_flg CHAR(1) NOT NULL DEFAULT 'Y',
  library_hours VARCHAR(128),
  library_hours_weekend VARCHAR(128),
  library_phone VARCHAR(40),
  line_id VARCHAR(120),
  library_url TEXT,
  opac_url TEXT,
  session_timeout SMALLINT NOT NULL DEFAULT 120,
  items_per_page SMALLINT NOT NULL DEFAULT 30,
  version VARCHAR(10) NOT NULL DEFAULT '2026.1',
  themeid SMALLINT NOT NULL DEFAULT 1,
  purge_history_after_months SMALLINT NOT NULL DEFAULT 12,
  block_checkouts_when_fines_due CHAR(1) NOT NULL DEFAULT 'Y',
  hold_max_days SMALLINT NOT NULL DEFAULT 7,
  locale VARCHAR(8) NOT NULL DEFAULT 'th',
  charset VARCHAR(20) DEFAULT 'utf-8',
  html_lang_attr VARCHAR(8) DEFAULT 'th',
  font_normal VARCHAR(40) DEFAULT 'Prompt',
  font_size SMALLINT DEFAULT 16,
  inactive_member_after_days SMALLINT DEFAULT 90,
  is_holiday CHAR(1) DEFAULT 'Y',
  openMonday CHAR(1) DEFAULT 'Y',
  openTuesday CHAR(1) DEFAULT 'Y',
  openWednesday CHAR(1) DEFAULT 'Y',
  openThursday CHAR(1) DEFAULT 'Y',
  openFriday CHAR(1) DEFAULT 'Y',
  openSaturday CHAR(1) DEFAULT 'N',
  openSunday CHAR(1) DEFAULT 'N',
  borrow_use_holiday SMALLINT DEFAULT 1,
  email_settings VARCHAR(250),
  recommend_hld SMALLINT DEFAULT 1,
  text_card TEXT,
  max_date_borrow_new_book INTEGER DEFAULT 7,
  max_date_borrow_recommend INTEGER DEFAULT 7,
  status INTEGER DEFAULT 1,
  footer TEXT,
  show_datetime INTEGER DEFAULT 1,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE settings ADD COLUMN IF NOT EXISTS tax_id VARCHAR(64);
ALTER TABLE settings ADD COLUMN IF NOT EXISTS line_id VARCHAR(120);
ALTER TABLE settings DISABLE ROW LEVEL SECURITY;

INSERT INTO settings (
  id, library_name, library_name_en, institution_name, tax_id, library_code, marc_org_code, library_address,
  library_image_url, use_image_flg, library_hours, library_hours_weekend, library_phone, line_id, library_url, opac_url,
  session_timeout, items_per_page, block_checkouts_when_fines_due, hold_max_days,
  font_normal, font_size, inactive_member_after_days, is_holiday,
  openMonday, openTuesday, openWednesday, openThursday, openFriday, openSaturday, openSunday,
  borrow_use_holiday, email_settings, recommend_hld, text_card, max_date_borrow_new_book, max_date_borrow_recommend
) VALUES (
  1,
  ${escSql(s.libraryNameTh || 'IAB IQRA LIBRARY')},
  ${escSql(s.libraryNameEn || 'ระบบสืบค้นหนังสืออัจฉริยะจากหน้าปก')},
  ${escSql(s.institutionName || 'สถาบันการศึกษาอิบนุอับบาส')},
  ${escSql(s.taxId || '')},
  ${escSql(s.libraryCode || 'TH-IAB01')},
  ${escSql(s.marcOrgCode || 'UCTAL-IAB')},
  ${escSql(s.address || '')},
  ${escSql(s.headerLogoUrl || '')},
  ${s.loginButtonEnabled !== false ? "'Y'" : "'N'"},
  ${escSql(s.openTimeWeekday || 'จันทร์ - ศุกร์ 08:00 - 17:00 น.')},
  ${escSql(s.openTimeWeekend || 'เสาร์ 09:00 - 15:00 น.')},
  ${escSql(s.phone || '02-529-1919')},
  ${escSql(s.lineId || '')},
  ${escSql(s.website || '')},
  ${escSql(s.opacUrl || '')},
  ${Number(s.sessionTimeoutMinutes ?? 120)},
  ${Number(s.searchResultsPerPage ?? 30)},
  ${s.blockLoanWhenFined !== false ? "'Y'" : "'N'"},
  ${Number(s.maxReservationDays ?? 7)},
  ${escSql(s.pdfFontFamily || 'Prompt')},
  ${Number(s.pdfFontSize ?? 16)},
  ${Number(s.inactiveMemberUpdateDays ?? 90)},
  ${s.useHolidayForFine !== false ? "'Y'" : "'N'"},
  ${w.monday !== false ? "'Y'" : "'N'"},
  ${w.tuesday !== false ? "'Y'" : "'N'"},
  ${w.wednesday !== false ? "'Y'" : "'N'"},
  ${w.thursday !== false ? "'Y'" : "'N'"},
  ${w.friday !== false ? "'Y'" : "'N'"},
  ${w.saturday ? "'Y'" : "'N'"},
  ${w.sunday ? "'Y'" : "'N'"},
  ${s.useHolidayForReturnDate !== false ? 1 : 0},
  ${escSql(s.email || s.centralEmail || 'library@iabs.ac.th')},
  ${s.recommendedBookReservable !== false ? 1 : 0},
  ${escSql(s.memberCardBackText || '')},
  ${Number(s.newBookMaxLoanDays ?? 7)},
  ${Number(s.recommendedBookMaxLoanDays ?? 7)}
) ON CONFLICT (id) DO UPDATE SET
  library_name = EXCLUDED.library_name,
  library_name_en = EXCLUDED.library_name_en,
  institution_name = EXCLUDED.institution_name,
  tax_id = EXCLUDED.tax_id,
  library_address = EXCLUDED.library_address,
  library_image_url = EXCLUDED.library_image_url,
  library_hours = EXCLUDED.library_hours,
  library_phone = EXCLUDED.library_phone,
  line_id = EXCLUDED.line_id,
  email_settings = EXCLUDED.email_settings,
  font_normal = EXCLUDED.font_normal,
  font_size = EXCLUDED.font_size,
  opac_url = EXCLUDED.opac_url,
  session_timeout = EXCLUDED.session_timeout,
  items_per_page = EXCLUDED.items_per_page,
  block_checkouts_when_fines_due = EXCLUDED.block_checkouts_when_fines_due,
  hold_max_days = EXCLUDED.hold_max_days,
  text_card = EXCLUDED.text_card,
  updated_at = CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS settings_sbs (
  fld_id VARCHAR(100) PRIMARY KEY,
  fld_value VARCHAR(250) NOT NULL
);
ALTER TABLE settings_sbs DISABLE ROW LEVEL SECURITY;

INSERT INTO settings_sbs (fld_id, fld_value) VALUES
  ('accession_digits', ${escSql(String(bc.accessionDigits ?? 10))}),
  ('accession_prefix', ${escSql(String(bc.prefix ?? ''))}),
  ('next_accession_number', ${escSql(String(bc.nextAccessionNumber ?? '0000003200'))}),
  ('barcode_symbology', ${escSql(String(bc.barcodeSymbology ?? 'Code 128 (ISO/IEC 15417)'))}),
  ('spine_label_format', ${escSql(String(bc.spineLabelFormat ?? 'DDC (082 $a) + เลขผู้แต่งไทย (082 $b) + ปีพิมพ์/เล่ม + ฉบับที่'))})
ON CONFLICT (fld_id) DO UPDATE SET fld_value = EXCLUDED.fld_value;

-- 2. ตารางสาขาห้องสมุด (branch_dm และ library_branches)
-- เชื่อมโยงกับหน้าสร้าง MARC 21 AI, หน้าจัดการหนังสือ และผู้ใช้งานระบบ
CREATE TABLE IF NOT EXISTS branch_dm (
  code SMALLINT PRIMARY KEY,
  branch_code VARCHAR(30) UNIQUE,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg VARCHAR(50) DEFAULT 'N',
  building TEXT,
  librarian TEXT,
  phone VARCHAR(50),
  open_hours TEXT,
  status VARCHAR(40) DEFAULT 'เปิดให้บริการ',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE branch_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO branch_dm (code, branch_code, description, default_flg, building, librarian, phone, open_hours, status)
VALUES
${branchRows}
ON CONFLICT (code) DO UPDATE SET
  branch_code = EXCLUDED.branch_code,
  description = EXCLUDED.description,
  default_flg = EXCLUDED.default_flg,
  building = EXCLUDED.building,
  librarian = EXCLUDED.librarian,
  phone = EXCLUDED.phone,
  open_hours = EXCLUDED.open_hours,
  status = EXCLUDED.status,
  updated_at = CURRENT_TIMESTAMP;

-- 3. ตารางสถานที่จัดเก็บ (collection_dm และ storage_locations)
-- ข้อมูลหลักสำหรับดึงชื่อสถานที่จัดเก็บ วันยืม ค่าปรับ และแถบสีสันหนังสือไปแสดงในทุกหน้าของระบบ
CREATE TABLE IF NOT EXISTS collection_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  days_due_back SMALLINT NOT NULL DEFAULT 5,
  daily_late_fee NUMERIC(6,2) NOT NULL DEFAULT 1.00,
  color1 VARCHAR(15) DEFAULT NULL,
  color2 VARCHAR(15) DEFAULT NULL,
  has_color2 BOOLEAN DEFAULT FALSE,
  no_color BOOLEAN DEFAULT FALSE,
  item_count INTEGER DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE collection_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO collection_dm (code, description, default_flg, days_due_back, daily_late_fee, color1, color2, has_color2, no_color, item_count)
VALUES
${collectionRows}
ON CONFLICT (code) DO UPDATE SET
  description = EXCLUDED.description,
  default_flg = EXCLUDED.default_flg,
  days_due_back = EXCLUDED.days_due_back,
  daily_late_fee = EXCLUDED.daily_late_fee,
  color1 = EXCLUDED.color1,
  color2 = EXCLUDED.color2,
  has_color2 = EXCLUDED.has_color2,
  no_color = EXCLUDED.no_color,
  item_count = EXCLUDED.item_count,
  updated_at = CURRENT_TIMESTAMP;

-- 4. ตารางประเภททรัพยากรสารสนเทศ (material_type_dm และ material_usmarc_xref)
-- ข้อมูลหลักสำหรับดึงประเภททรัพยากรสารสนเทศและแท็ก MARC 21 ไปใช้ในทุกหน้าของระบบ
CREATE TABLE IF NOT EXISTS material_type_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  image_file VARCHAR(128) DEFAULT 'catalog.png',
  item_count INTEGER DEFAULT 0,
  marc_fields JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE material_type_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO material_type_dm (code, description, default_flg, image_file, item_count, marc_fields)
VALUES
${materialRows}
ON CONFLICT (code) DO UPDATE SET
  description = EXCLUDED.description,
  default_flg = EXCLUDED.default_flg,
  image_file = EXCLUDED.image_file,
  item_count = EXCLUDED.item_count,
  marc_fields = EXCLUDED.marc_fields,
  updated_at = CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS material_usmarc_xref (
  xref_id SERIAL PRIMARY KEY,
  materialCd INTEGER NOT NULL DEFAULT 0,
  tag CHAR(3) NOT NULL DEFAULT '',
  subfieldCd CHAR(1) NOT NULL DEFAULT '',
  descr VARCHAR(64) NOT NULL DEFAULT '',
  required CHAR(1) NOT NULL DEFAULT 'N',
  cntrltype CHAR(1) NOT NULL DEFAULT ''
);
ALTER TABLE material_usmarc_xref DISABLE ROW LEVEL SECURITY;

-- 5. ตารางการกำหนดประเภทสมาชิก (mbr_classify_dm)
CREATE TABLE IF NOT EXISTS mbr_classify_dm (
  code SMALLINT PRIMARY KEY,
  member_code VARCHAR(30) UNIQUE,
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  max_fines NUMERIC(8,2) NOT NULL DEFAULT 100.00,
  duration_years SMALLINT DEFAULT 3,
  duration_days INTEGER DEFAULT 1095,
  annual_fee NUMERIC(8,2) DEFAULT 0.00,
  deposit_fee NUMERIC(8,2) DEFAULT 0.00,
  card_renewal_fee NUMERIC(8,2) DEFAULT 0.00,
  status VARCHAR(40) DEFAULT 'ใช้งานปกติ',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE mbr_classify_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO mbr_classify_dm (code, member_code, description, default_flg, max_fines, duration_years, duration_days, annual_fee, deposit_fee, card_renewal_fee, status)
VALUES
${mbrClassifyRows}
ON CONFLICT (code) DO UPDATE SET
  member_code = EXCLUDED.member_code,
  description = EXCLUDED.description,
  max_fines = EXCLUDED.max_fines,
  duration_years = EXCLUDED.duration_years,
  duration_days = EXCLUDED.duration_days,
  annual_fee = EXCLUDED.annual_fee,
  deposit_fee = EXCLUDED.deposit_fee,
  card_renewal_fee = EXCLUDED.card_renewal_fee,
  status = EXCLUDED.status,
  updated_at = CURRENT_TIMESTAMP;

-- 6. ตารางการกำหนดระดับชั้น/ตำแหน่ง (mbr_degree_dm)
CREATE TABLE IF NOT EXISTS mbr_degree_dm (
  code SMALLINT PRIMARY KEY,
  degree_code VARCHAR(30),
  description VARCHAR(80) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N',
  mapped_member_type VARCHAR(80),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE mbr_degree_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO mbr_degree_dm (code, degree_code, description, default_flg, mapped_member_type)
VALUES
${mbrDegreeRows}
ON CONFLICT (code) DO UPDATE SET
  degree_code = EXCLUDED.degree_code,
  description = EXCLUDED.description,
  mapped_member_type = EXCLUDED.mapped_member_type,
  updated_at = CURRENT_TIMESTAMP;

-- 7. ตารางประเภทวันหยุด (calendar_dm) และปฏิทินวันหยุด (calendar)
CREATE TABLE IF NOT EXISTS calendar_dm (
  code SMALLINT PRIMARY KEY,
  description VARCHAR(255) NOT NULL UNIQUE,
  default_flg CHAR(1) NOT NULL DEFAULT 'N'
);
ALTER TABLE calendar_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO calendar_dm (code, description, default_flg)
VALUES
${calendarDmRows}
ON CONFLICT (code) DO UPDATE SET
  description = EXCLUDED.description,
  default_flg = EXCLUDED.default_flg;

CREATE TABLE IF NOT EXISTS calendar (
  cldrid SMALLINT PRIMARY KEY,
  create_dt DATE NOT NULL,
  calendar_cd SMALLINT DEFAULT 1 REFERENCES calendar_dm(code) ON DELETE SET NULL,
  description TEXT,
  skip_fine BOOLEAN DEFAULT TRUE,
  branch VARCHAR(80) DEFAULT 'ทุกสาขา'
);
ALTER TABLE calendar DISABLE ROW LEVEL SECURITY;

INSERT INTO calendar (cldrid, create_dt, calendar_cd, description, skip_fine, branch)
VALUES
${calendarRows}
ON CONFLICT (cldrid) DO UPDATE SET
  create_dt = EXCLUDED.create_dt,
  calendar_cd = EXCLUDED.calendar_cd,
  description = EXCLUDED.description,
  skip_fine = EXCLUDED.skip_fine,
  branch = EXCLUDED.branch;

-- 8. ตารางสิทธิการยืมทรัพยากรสารสนเทศ (checkout_privs)
CREATE TABLE IF NOT EXISTS checkout_privs (
  material_cd SMALLINT NOT NULL,
  classification SMALLINT NOT NULL,
  member_type VARCHAR(80),
  resource_type VARCHAR(120),
  checkout_limit SMALLINT NOT NULL DEFAULT 6,
  renewal_limit SMALLINT NOT NULL DEFAULT 3,
  loan_days SMALLINT NOT NULL DEFAULT 7,
  fine_per_day NUMERIC(6,2) NOT NULL DEFAULT 1.00,
  max_reservations SMALLINT NOT NULL DEFAULT 3,
  PRIMARY KEY (material_cd, classification)
);
ALTER TABLE checkout_privs DISABLE ROW LEVEL SECURITY;

INSERT INTO checkout_privs (material_cd, classification, member_type, resource_type, checkout_limit, renewal_limit, loan_days, fine_per_day, max_reservations)
VALUES
${privRows}
ON CONFLICT (material_cd, classification) DO UPDATE SET
  member_type = EXCLUDED.member_type,
  resource_type = EXCLUDED.resource_type,
  checkout_limit = EXCLUDED.checkout_limit,
  renewal_limit = EXCLUDED.renewal_limit,
  loan_days = EXCLUDED.loan_days,
  fine_per_day = EXCLUDED.fine_per_day,
  max_reservations = EXCLUDED.max_reservations;

-- 9. ตารางกลุ่มผู้ใช้งานระบบ (staff_group) และผู้ใช้งานระบบ (staff)
CREATE TABLE IF NOT EXISTS staff_group (
  grp_id INTEGER PRIMARY KEY,
  create_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_userid INTEGER NOT NULL DEFAULT 1,
  group_code VARCHAR(30),
  group_name VARCHAR(80),
  suspended_flg CHAR(1) NOT NULL DEFAULT 'N',
  admin_flg CHAR(1) NOT NULL DEFAULT 'N',
  circ_flg CHAR(1) NOT NULL DEFAULT 'Y',
  circ_mbr_flg CHAR(1) NOT NULL DEFAULT 'Y',
  catalog_flg CHAR(1) NOT NULL DEFAULT 'Y',
  reports_flg CHAR(1) NOT NULL DEFAULT 'Y',
  permissions JSONB DEFAULT '[]'::jsonb,
  description TEXT
);
ALTER TABLE staff_group DISABLE ROW LEVEL SECURITY;

INSERT INTO staff_group (grp_id, create_dt, last_change_dt, last_change_userid, group_code, group_name, suspended_flg, admin_flg, circ_flg, circ_mbr_flg, catalog_flg, reports_flg, permissions, description)
VALUES
${staffGroupRows}
ON CONFLICT (grp_id) DO UPDATE SET
  group_code = EXCLUDED.group_code,
  group_name = EXCLUDED.group_name,
  suspended_flg = EXCLUDED.suspended_flg,
  admin_flg = EXCLUDED.admin_flg,
  circ_flg = EXCLUDED.circ_flg,
  circ_mbr_flg = EXCLUDED.circ_mbr_flg,
  catalog_flg = EXCLUDED.catalog_flg,
  reports_flg = EXCLUDED.reports_flg,
  permissions = EXCLUDED.permissions,
  description = EXCLUDED.description,
  last_change_dt = CURRENT_TIMESTAMP;

CREATE TABLE IF NOT EXISTS staff (
  userid INTEGER PRIMARY KEY,
  create_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_dt TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_change_userid INTEGER NOT NULL DEFAULT 1,
  username VARCHAR(40) NOT NULL UNIQUE,
  pwd TEXT NOT NULL,
  last_name VARCHAR(60) NOT NULL,
  first_name VARCHAR(60),
  suspended_flg CHAR(1) NOT NULL DEFAULT 'N',
  admin_flg CHAR(1) NOT NULL DEFAULT 'N',
  circ_flg CHAR(1) NOT NULL DEFAULT 'Y',
  circ_mbr_flg CHAR(1) NOT NULL DEFAULT 'Y',
  catalog_flg CHAR(1) NOT NULL DEFAULT 'Y',
  reports_flg CHAR(1) NOT NULL DEFAULT 'Y',
  grp_id INTEGER DEFAULT 1,
  email VARCHAR(128),
  phone VARCHAR(30),
  branch VARCHAR(80) DEFAULT 'ทุกสาขา',
  group_name VARCHAR(80),
  avatar_url TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  login_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  edit_history JSONB NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE staff DISABLE ROW LEVEL SECURITY;
ALTER TABLE staff ALTER COLUMN pwd TYPE TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT '';
ALTER TABLE staff ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE staff ADD COLUMN IF NOT EXISTS login_history JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS edit_history JSONB NOT NULL DEFAULT '[]'::jsonb;

INSERT INTO staff (userid, create_dt, last_change_dt, last_change_userid, username, pwd, last_name, first_name, suspended_flg, admin_flg, circ_flg, circ_mbr_flg, catalog_flg, reports_flg, grp_id, email, phone, branch, group_name)
VALUES
${staffRows}
ON CONFLICT (userid) DO UPDATE SET
  username = EXCLUDED.username,
  last_name = EXCLUDED.last_name,
  first_name = EXCLUDED.first_name,
  suspended_flg = EXCLUDED.suspended_flg,
  admin_flg = EXCLUDED.admin_flg,
  email = EXCLUDED.email,
  phone = EXCLUDED.phone,
  branch = EXCLUDED.branch,
  group_name = EXCLUDED.group_name,
  last_change_dt = CURRENT_TIMESTAMP;

-- 10. ตารางสถานะตัวเล่มหนังสือ (biblio_status_dm) และตารางบรรณานุกรมเชื่อมโยง (biblio, biblio_copy, biblio_log)
CREATE TABLE IF NOT EXISTS biblio_status_dm (
  code CHAR(3) PRIMARY KEY,
  description VARCHAR(40) NOT NULL,
  default_flg CHAR(1) NOT NULL DEFAULT 'N'
);
ALTER TABLE biblio_status_dm DISABLE ROW LEVEL SECURITY;

INSERT INTO biblio_status_dm (code, description, default_flg) VALUES
  ('in', 'พร้อมให้บริการ', 'Y'),
  ('out', 'ถูกยืมออก', 'N'),
  ('mnd', 'ชำรุด / ส่งซ่อม', 'N'),
  ('hld', 'ติดจอง', 'N'),
  ('lst', 'สูญหาย', 'N')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

-- 11. ตาราง Master Sync สำหรับตั้งค่าระบบทั้งหมด (system_admin_configs)
-- ใช้ซิงค์และดึงข้อมูลตั้งค่าระบบทุกหมวดแบบ Real-time ข้ามอุปกรณ์
CREATE TABLE IF NOT EXISTS system_admin_configs (
  config_key VARCHAR(64) PRIMARY KEY,
  config_value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE system_admin_configs DISABLE ROW LEVEL SECURITY;

-- 12. เชื่อมโยงคอลัมน์สาขา (library_branch ดึงจาก branch_dm.description), ประเภททรัพยากร (resource_type), สถานที่จัดเก็บ (storage_location)
-- เข้ากับตาราง marc21_records และ books
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS library_branch TEXT DEFAULT ${escSql((data.branches?.[0] as any)?.description || data.branches?.[0]?.name || 'สาขาห้องสมุดอิกเราะอฺ')};
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS resource_type TEXT DEFAULT 'หนังสือทั่วไป (000-900)';
ALTER TABLE marc21_records ADD COLUMN IF NOT EXISTS storage_location TEXT DEFAULT 'หมวด 000 เบ็ดเตล็ด';

ALTER TABLE books ADD COLUMN IF NOT EXISTS library_branch TEXT DEFAULT ${escSql((data.branches?.[0] as any)?.description || data.branches?.[0]?.name || 'สาขาห้องสมุดอิกเราะอฺ')};
ALTER TABLE books ADD COLUMN IF NOT EXISTS resource_type TEXT DEFAULT 'หนังสือทั่วไป (000-900)';
ALTER TABLE books ADD COLUMN IF NOT EXISTS storage_location TEXT DEFAULT 'หมวด 000 เบ็ดเตล็ด';

UPDATE marc21_records SET library_branch = ${escSql((data.branches?.[0] as any)?.description || data.branches?.[0]?.name || 'สาขาห้องสมุดอิกเราะอฺ')} WHERE library_branch IS NULL OR library_branch = '' OR library_branch = 'สาขาห้องสมุดอิกเราะ';
UPDATE books SET library_branch = ${escSql((data.branches?.[0] as any)?.description || data.branches?.[0]?.name || 'สาขาห้องสมุดอิกเราะอฺ')} WHERE library_branch IS NULL OR library_branch = '' OR library_branch = 'สาขาห้องสมุดอิกเราะ';

-- 13. PostgreSQL Triggers สำหรับอัปเดตตาราง books และ marc21_records อัตโนมัติเมื่อมีการแก้ไข description ใน collection_dm / branch_dm / material_type_dm โดยตรงบน Supabase
CREATE OR REPLACE FUNCTION sync_collection_dm_to_books()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.description IS DISTINCT FROM OLD.description THEN
    IF to_regclass('public.books') IS NOT NULL THEN
      UPDATE books
      SET storage_location = NEW.description,
          category = CASE WHEN category = OLD.description THEN NEW.description ELSE category END,
          updated_at = CURRENT_TIMESTAMP
      WHERE storage_location = OLD.description OR category = OLD.description;
    END IF;
    IF to_regclass('public.marc21_records') IS NOT NULL THEN
      UPDATE marc21_records
      SET storage_location = NEW.description,
          updated_at = CURRENT_TIMESTAMP
      WHERE storage_location = OLD.description;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_collection_dm_to_books ON collection_dm;
CREATE TRIGGER trg_sync_collection_dm_to_books
AFTER UPDATE OF description ON collection_dm
FOR EACH ROW
EXECUTE FUNCTION sync_collection_dm_to_books();

CREATE OR REPLACE FUNCTION sync_branch_dm_to_books()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.description IS DISTINCT FROM OLD.description THEN
    IF to_regclass('public.books') IS NOT NULL THEN
      UPDATE books
      SET library_branch = NEW.description,
          updated_at = CURRENT_TIMESTAMP
      WHERE library_branch = OLD.description;
    END IF;
    IF to_regclass('public.marc21_records') IS NOT NULL THEN
      UPDATE marc21_records
      SET library_branch = NEW.description,
          col2 = CASE WHEN col2 = OLD.description THEN NEW.description ELSE col2 END,
          updated_at = CURRENT_TIMESTAMP
      WHERE library_branch = OLD.description OR col2 = OLD.description;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_branch_dm_to_books ON branch_dm;
CREATE TRIGGER trg_sync_branch_dm_to_books
AFTER UPDATE OF description ON branch_dm
FOR EACH ROW
EXECUTE FUNCTION sync_branch_dm_to_books();

CREATE OR REPLACE FUNCTION sync_material_type_dm_to_books()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.description IS DISTINCT FROM OLD.description THEN
    IF to_regclass('public.books') IS NOT NULL THEN
      UPDATE books
      SET resource_type = NEW.description,
          updated_at = CURRENT_TIMESTAMP
      WHERE resource_type = OLD.description;
    END IF;
    IF to_regclass('public.marc21_records') IS NOT NULL THEN
      UPDATE marc21_records
      SET resource_type = NEW.description,
          col3 = CASE WHEN col3 = OLD.description THEN NEW.description ELSE col3 END,
          updated_at = CURRENT_TIMESTAMP
      WHERE resource_type = OLD.description OR col3 = OLD.description;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_material_type_dm_to_books ON material_type_dm;
CREATE TRIGGER trg_sync_material_type_dm_to_books
AFTER UPDATE OF description ON material_type_dm
FOR EACH ROW
EXECUTE FUNCTION sync_material_type_dm_to_books();

-- =========================================================================
-- 12. ตารางส่วนเสริมครบทุกโมดูลของระบบ (Supabase / PostgreSQL)
-- หมวด A: งานจัดหาทรัพยากร จัดซื้อจัดจ้าง และควบคุมงบประมาณ
-- หมวด B: การเงิน กระแสเงินสด ปิดยอดประจำวัน และ POS ค่าปรับ
-- หมวด C: ระบบบริหารโครงการและรายงานผล PDCA
-- หมวด D: พอร์ทัล บทความ OPAC แจ้งเตือน ลงเวลาเข้าใช้ และบันทึกกิจกรรม
-- หมวด E: หนังสือชำรุด สถิติ OPAC ตั้งค่าเลขทะเบียนแยกสาขา และหนังสือแนะนำ
-- =========================================================================

CREATE TABLE IF NOT EXISTS acq_annual_budget_caps (
  fiscal_year VARCHAR(10) NOT NULL,
  project_name VARCHAR(255) NOT NULL,
  cap_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (fiscal_year, project_name)
);
ALTER TABLE acq_annual_budget_caps DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_fiscal_funds (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  project_category VARCHAR(255) NOT NULL,
  allocated_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  committed_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  spent_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_fiscal_funds DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_purchase_orders (
  id VARCHAR(64) PRIMARY KEY,
  po_number VARCHAR(64) UNIQUE NOT NULL,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  vendor_name VARCHAR(255) NOT NULL,
  vendor_contact VARCHAR(255),
  fund_id VARCHAR(64) NOT NULL,
  fund_name VARCHAR(255) NOT NULL,
  order_date DATE NOT NULL,
  expected_date DATE,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_approval',
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  discount_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_by VARCHAR(120) NOT NULL,
  approved_by VARCHAR(120),
  approved_at TIMESTAMP WITH TIME ZONE,
  receipt_image_name VARCHAR(255),
  receipt_image_mime_type VARCHAR(100),
  receipt_image_data_url TEXT,
  vendor_logo_data_url TEXT,
  vendor_header_name VARCHAR(255),
  vendor_header_address TEXT,
  vendor_header_contact VARCHAR(255),
  substitute_receipt_id VARCHAR(64),
  substitute_receipt_no VARCHAR(64),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_purchase_orders DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_purchase_order_items (
  id VARCHAR(64) PRIMARY KEY,
  po_id VARCHAR(64) NOT NULL REFERENCES acq_purchase_orders(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(500) NOT NULL,
  author VARCHAR(255),
  isbn VARCHAR(64),
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00
);
ALTER TABLE acq_purchase_order_items DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_goods_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  delivery_note_no VARCHAR(120) NOT NULL,
  vendor_name VARCHAR(255) NOT NULL,
  received_date DATE NOT NULL,
  received_by VARCHAR(120) NOT NULL,
  total_qty_received INTEGER NOT NULL DEFAULT 0,
  receipt_condition VARCHAR(64) NOT NULL DEFAULT 'complete',
  items_summary TEXT,
  notes TEXT,
  receipt_image_name VARCHAR(255),
  receipt_image_mime_type VARCHAR(100),
  receipt_image_data_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_goods_receipts DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_vendor_invoices (
  id VARCHAR(64) PRIMARY KEY,
  invoice_no VARCHAR(64) NOT NULL,
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  delivery_note_no VARCHAR(120),
  vendor_name VARCHAR(255) NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE,
  amount_before_vat NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  vat_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'unpaid',
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_vendor_invoices DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_payment_vouchers (
  id VARCHAR(64) PRIMARY KEY,
  voucher_no VARCHAR(64) UNIQUE NOT NULL,
  invoice_id VARCHAR(64),
  invoice_no VARCHAR(64),
  po_id VARCHAR(64) NOT NULL,
  po_number VARCHAR(64) NOT NULL,
  vendor_name VARCHAR(255) NOT NULL,
  payment_date DATE NOT NULL,
  payment_method VARCHAR(64) NOT NULL,
  reference_no VARCHAR(120),
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  paid_by VARCHAR(120) NOT NULL,
  proof_file_name VARCHAR(255),
  proof_mime_type VARCHAR(100),
  proof_data_url TEXT,
  substitute_receipt_id VARCHAR(64),
  substitute_receipt_no VARCHAR(64),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_payment_vouchers DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_substitute_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  po_id VARCHAR(64),
  po_number VARCHAR(64),
  payment_voucher_id VARCHAR(64),
  payment_voucher_no VARCHAR(64),
  receipt_date DATE NOT NULL,
  vendor_logo_data_url TEXT,
  vendor_header_name VARCHAR(255),
  vendor_header_address TEXT,
  vendor_header_contact VARCHAR(255),
  payee_name VARCHAR(255) NOT NULL,
  payee_id_card VARCHAR(64),
  payee_address TEXT,
  payee_phone VARCHAR(64),
  payment_method VARCHAR(64) NOT NULL,
  payment_method_label VARCHAR(120),
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reason TEXT,
  payer_name VARCHAR(120),
  approver_name VARCHAR(120),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_substitute_receipts DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_substitute_receipt_items (
  id VARCHAR(64) PRIMARY KEY,
  substitute_receipt_id VARCHAR(64) NOT NULL REFERENCES acq_substitute_receipts(id) ON DELETE CASCADE,
  line_order INTEGER NOT NULL DEFAULT 1,
  description VARCHAR(500) NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1.00,
  unit VARCHAR(64) DEFAULT 'เล่ม',
  unit_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00
);
ALTER TABLE acq_substitute_receipt_items DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_budget_documents (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  category VARCHAR(64) NOT NULL,
  document_no VARCHAR(120) NOT NULL,
  document_date DATE NOT NULL,
  title VARCHAR(500) NOT NULL,
  department VARCHAR(160),
  reference_no VARCHAR(120),
  amount NUMERIC(14, 2),
  notes TEXT,
  file_name VARCHAR(255),
  file_mime_type VARCHAR(100),
  file_data_url TEXT,
  file_size BIGINT,
  uploaded_by VARCHAR(120) NOT NULL,
  uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_budget_documents DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS acq_master_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  receipt_conditions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  account_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expense_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  budget_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  payment_methods_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_master_settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_cashflow_entries (
  id VARCHAR(80) PRIMARY KEY,
  entry_type VARCHAR(16) NOT NULL,
  entry_date DATE NOT NULL,
  document_date DATE,
  document_no VARCHAR(120),
  category VARCHAR(160) NOT NULL,
  item_type VARCHAR(160),
  title VARCHAR(500) NOT NULL,
  reference_no VARCHAR(120),
  payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
  payment_method_label VARCHAR(120),
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  fund_id VARCHAR(64),
  linked_receipt_id VARCHAR(64),
  linked_po_id VARCHAR(64),
  linked_member_account_key VARCHAR(120),
  member_mbrid INTEGER,
  member_barcode VARCHAR(64),
  member_name VARCHAR(255),
  member_department VARCHAR(160),
  attachment_name VARCHAR(255),
  attachment_mime_type VARCHAR(100),
  attachment_data_url TEXT,
  recorded_by VARCHAR(120) NOT NULL,
  notes TEXT,
  is_voided BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE fin_cashflow_entries DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_daily_cash_closings (
  id VARCHAR(64) PRIMARY KEY,
  closing_date DATE NOT NULL,
  opening_float NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_cash_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_cash_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_transfer_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_transfer_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_net_transfer NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  expected_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  counted_drawer_cash NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  counted_bank_transfer NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  cash_variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  transfer_variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  variance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  receipt_count INTEGER NOT NULL DEFAULT 0,
  closed_by VARCHAR(120) NOT NULL,
  closed_at TIMESTAMP WITH TIME ZONE NOT NULL,
  notes TEXT
);
ALTER TABLE fin_daily_cash_closings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_fine_summary_archives (
  id VARCHAR(64) PRIMARY KEY,
  doc_no VARCHAR(64) NOT NULL,
  title VARCHAR(255) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  category_filter VARCHAR(120),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_by VARCHAR(120) NOT NULL,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  record_count INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  records_json JSONB NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE fin_fine_summary_archives DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_billing_notices (
  id VARCHAR(64) PRIMARY KEY,
  notice_no VARCHAR(64) UNIQUE NOT NULL,
  member_mbrid INTEGER,
  member_barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  member_class VARCHAR(120),
  reason_type VARCHAR(32) NOT NULL,
  account_category VARCHAR(160),
  incident_subtype VARCHAR(16),
  book_title VARCHAR(500),
  books_json JSONB,
  overdue_days INTEGER DEFAULT 0,
  overdue_fine_amount NUMERIC(14, 2) DEFAULT 0.00,
  book_replacement_amount NUMERIC(14, 2) DEFAULT 0.00,
  processing_fee NUMERIC(14, 2) DEFAULT 0.00,
  compensation_option VARCHAR(32),
  librarian_name VARCHAR(120),
  description TEXT NOT NULL,
  original_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  waived_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  net_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'unpaid',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  due_date DATE NOT NULL,
  receipt_no VARCHAR(64),
  backend_fine_id VARCHAR(64),
  waiver_reason TEXT,
  approved_by VARCHAR(120),
  payload_json JSONB
);
ALTER TABLE fin_billing_notices DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_receipts (
  id VARCHAR(64) PRIMARY KEY,
  receipt_no VARCHAR(64) UNIQUE NOT NULL,
  notice_id VARCHAR(64),
  notice_no VARCHAR(64),
  payer_name VARCHAR(255) NOT NULL,
  payer_code VARCHAR(64) NOT NULL,
  payer_class VARCHAR(120),
  account_category VARCHAR(160),
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(32) NOT NULL DEFAULT 'cash',
  payment_method_label VARCHAR(120),
  receipt_format VARCHAR(32) NOT NULL DEFAULT 'paper',
  issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
  issued_by VARCHAR(120) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'issued',
  notes TEXT,
  void_reason TEXT,
  voided_by VARCHAR(120),
  voided_at TIMESTAMP WITH TIME ZONE
);
ALTER TABLE fin_receipts DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_void_waiver_audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  action_type VARCHAR(32) NOT NULL,
  document_no VARCHAR(64) NOT NULL,
  target_name VARCHAR(255) NOT NULL,
  original_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  adjusted_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  reason TEXT NOT NULL,
  approved_by VARCHAR(120) NOT NULL,
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE fin_void_waiver_audit_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS fin_report_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  default_opening_float NUMERIC(14, 2) NOT NULL DEFAULT 1000.00,
  variance_alert_threshold NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  require_note_on_variance BOOLEAN NOT NULL DEFAULT TRUE,
  auto_sync_member_fines BOOLEAN NOT NULL DEFAULT TRUE,
  fine_summary_prefix VARCHAR(16) NOT NULL DEFAULT 'FNS',
  closing_approver_title VARCHAR(255),
  fine_summary_footer_note TEXT,
  notice_prefix VARCHAR(16) NOT NULL DEFAULT 'INV',
  lost_notice_prefix VARCHAR(16) NOT NULL DEFAULT 'LIB',
  receipt_prefix VARCHAR(16) NOT NULL DEFAULT 'RCP',
  default_processing_fee NUMERIC(14, 2) NOT NULL DEFAULT 50.00,
  default_due_days INTEGER NOT NULL DEFAULT 14,
  require_approver_for_waiver_void BOOLEAN NOT NULL DEFAULT TRUE,
  bank_name VARCHAR(160),
  bank_account_no VARCHAR(64),
  bank_account_name VARCHAR(255),
  prompt_pay_id VARCHAR(64),
  notice_footer_note TEXT,
  receipt_footer_note TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE fin_report_settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS school_project_proposals (
  id VARCHAR(64) PRIMARY KEY,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  sequence_no VARCHAR(32),
  catalog_project_id VARCHAR(64),
  title VARCHAR(500) NOT NULL,
  responsible_name VARCHAR(255) NOT NULL,
  responsible_position VARCHAR(255),
  department VARCHAR(64) NOT NULL DEFAULT 'งานสนับสนุน',
  plan_level VARCHAR(64) NOT NULL DEFAULT 'ทั้งสองระดับ',
  nature VARCHAR(64) NOT NULL DEFAULT 'โครงการต่อเนื่อง',
  status VARCHAR(32) NOT NULL DEFAULT 'draft',
  linked_fund_id VARCHAR(255),
  linked_fund_code VARCHAR(255),
  linked_fund_name VARCHAR(255),
  total_planned_income NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  total_planned_expense NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  target_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  policy_alignment JSONB,
  rationale TEXT,
  activities JSONB,
  pdca_phases JSONB,
  income_items JSONB,
  expense_groups JSONB,
  support_info JSONB,
  expected_benefits JSONB,
  executive_approvals JSONB,
  payload JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE school_project_proposals DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS school_project_evaluations (
  id VARCHAR(64) PRIMARY KEY,
  proposal_id VARCHAR(64) NOT NULL REFERENCES school_project_proposals(id) ON DELETE CASCADE,
  fiscal_year VARCHAR(10) NOT NULL DEFAULT '2569',
  memo_doc_no VARCHAR(120),
  memo_date DATE,
  objective_achieved VARCHAR(32) NOT NULL DEFAULT 'achieved',
  schedule_status VARCHAR(32) NOT NULL DEFAULT 'on_time',
  planned_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  actual_expense_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  outcome_average_percent NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  opec_quality_level SMALLINT NOT NULL DEFAULT 5,
  opec_quality_label VARCHAR(120),
  income_rows JSONB,
  expense_rows JSONB,
  output_rows JSONB,
  outcome_rows JSONB,
  community_participation JSONB,
  summary_notes JSONB,
  photos JSONB,
  attachments JSONB,
  payload JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE school_project_evaluations DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS portal_articles_news (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(500) NOT NULL,
  category VARCHAR(120) NOT NULL,
  tags_json JSONB DEFAULT '[]'::jsonb,
  summary TEXT,
  content TEXT,
  cover_image_url TEXT,
  media_url TEXT,
  attachments_json JSONB DEFAULT '[]'::jsonb,
  linked_books_json JSONB DEFAULT '[]'::jsonb,
  author VARCHAR(120),
  published_at VARCHAR(32),
  publish_status VARCHAR(32) NOT NULL DEFAULT 'published',
  scheduled_at VARCHAR(32),
  expires_at VARCHAR(32),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  featured_on_opac BOOLEAN NOT NULL DEFAULT FALSE,
  views INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_articles_news DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS portal_opac_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  opac_title VARCHAR(255) NOT NULL,
  opac_subtitle TEXT,
  opac_welcome_banner TEXT,
  opac_url TEXT,
  default_search_scope VARCHAR(32) NOT NULL DEFAULT 'all',
  results_per_page INTEGER NOT NULL DEFAULT 20,
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_opac_settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS portal_system_screen_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  layout_template VARCHAR(64) NOT NULL DEFAULT 'classic_portal',
  accent_theme VARCHAR(32) NOT NULL DEFAULT 'amber',
  font_family VARCHAR(64) NOT NULL DEFAULT 'Prompt',
  banner_title VARCHAR(255),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_system_screen_settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS portal_notification_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  line_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  line_provider VARCHAR(32) NOT NULL DEFAULT 'messaging_api',
  line_sender_name VARCHAR(120),
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_sender_name VARCHAR(160),
  email_sender_address VARCHAR(160),
  smtp_host VARCHAR(160),
  smtp_port INTEGER NOT NULL DEFAULT 587,
  auto_send_daily_time VARCHAR(10) DEFAULT '08:30',
  templates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  config_json JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE portal_notification_settings DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS library_attendance_logs (
  id VARCHAR(64) PRIMARY KEY,
  mbrid INTEGER NOT NULL DEFAULT 0,
  barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  degree VARCHAR(160),
  member_class VARCHAR(120),
  image_url TEXT,
  purpose VARCHAR(255),
  checked_in_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE library_attendance_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS library_computer_usage_logs (
  id VARCHAR(64) PRIMARY KEY,
  station_id VARCHAR(32) NOT NULL,
  mbrid INTEGER NOT NULL DEFAULT 0,
  barcode VARCHAR(64) NOT NULL,
  member_name VARCHAR(255) NOT NULL,
  degree VARCHAR(160),
  purpose VARCHAR(255),
  started_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ended_at TIMESTAMP WITH TIME ZONE,
  status VARCHAR(32) NOT NULL DEFAULT 'active'
);
ALTER TABLE library_computer_usage_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS system_usage_logs (
  id VARCHAR(64) PRIMARY KEY,
  activity VARCHAR(500) NOT NULL,
  user_name VARCHAR(120) NOT NULL,
  ip_address VARCHAR(64),
  category VARCHAR(64) NOT NULL DEFAULT 'system',
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE system_usage_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id VARCHAR(64) PRIMARY KEY,
  template_id VARCHAR(64),
  template_title VARCHAR(255) NOT NULL,
  channel VARCHAR(16) NOT NULL,
  recipient_name VARCHAR(255) NOT NULL,
  recipient_barcode VARCHAR(64),
  recipient_contact VARCHAR(255),
  book_title VARCHAR(500),
  status VARCHAR(64) NOT NULL,
  delivery_mode VARCHAR(16) NOT NULL DEFAULT 'preview',
  sent_at TIMESTAMP WITH TIME ZONE NOT NULL
);
ALTER TABLE notification_delivery_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS catalog_damaged_books_notes (
  book_id VARCHAR(80) PRIMARY KEY,
  note_text TEXT NOT NULL,
  updated_by VARCHAR(120),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE catalog_damaged_books_notes DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS opac_search_keyword_logs (
  id BIGSERIAL PRIMARY KEY,
  keyword VARCHAR(255) NOT NULL,
  search_scope VARCHAR(32) NOT NULL DEFAULT 'all',
  result_count INTEGER NOT NULL DEFAULT 0,
  searched_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE opac_search_keyword_logs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS opac_bib_view_counts (
  book_id VARCHAR(80) PRIMARY KEY,
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE opac_bib_view_counts DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS branch_accession_configs (
  branch_name VARCHAR(160) PRIMARY KEY,
  prefix VARCHAR(32) DEFAULT '',
  digits INTEGER NOT NULL DEFAULT 10,
  next_number VARCHAR(64) NOT NULL DEFAULT '0000000001',
  config_json JSONB,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE branch_accession_configs DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS recommended_books (
  book_id VARCHAR(80) PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE recommended_books DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS member_notifications (
  id VARCHAR(120) PRIMARY KEY,
  mbrid INTEGER NOT NULL DEFAULT 0,
  type VARCHAR(48) NOT NULL DEFAULT 'info',
  severity VARCHAR(24) NOT NULL DEFAULT 'info',
  title VARCHAR(500) NOT NULL,
  message TEXT NOT NULL,
  book_id VARCHAR(80),
  book_title VARCHAR(500),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE member_notifications DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_created ON member_notifications(mbrid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_member_notifications_mbrid_active ON member_notifications(mbrid, is_dismissed, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS member_notification_states (
  mbrid INTEGER PRIMARY KEY,
  cleared_before_iso TIMESTAMP WITH TIME ZONE,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  push_subscriptions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE member_notification_states DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS admin_notifications (
  id VARCHAR(120) PRIMARY KEY,
  type VARCHAR(48) NOT NULL DEFAULT 'self_reserve',
  holdid INTEGER,
  bibid INTEGER,
  copyid INTEGER,
  mbrid INTEGER,
  member_name VARCHAR(255),
  member_barcode VARCHAR(64),
  member_class VARCHAR(120),
  book_id VARCHAR(80),
  book_title VARCHAR(500),
  book_barcode VARCHAR(64),
  call_number VARCHAR(120),
  storage_location VARCHAR(255),
  library_branch VARCHAR(160),
  book_status VARCHAR(64),
  is_on_shelf BOOLEAN NOT NULL DEFAULT FALSE,
  reserved_at VARCHAR(64),
  expires_at VARCHAR(64),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by VARCHAR(120),
  acknowledged_at TIMESTAMP WITH TIME ZONE,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE admin_notifications DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_admin_notifications_created ON admin_notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_holdid ON admin_notifications(holdid);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_active ON admin_notifications(is_dismissed, is_acknowledged, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_notification_states (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  read_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  acknowledged_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_hold_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE admin_notification_states DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS system_admin_audit_logs (
  id VARCHAR(80) PRIMARY KEY,
  time_label VARCHAR(64) NOT NULL,
  actor VARCHAR(120) NOT NULL,
  action TEXT NOT NULL,
  module VARCHAR(120) NOT NULL DEFAULT 'งานดูแลระบบ',
  status VARCHAR(48) NOT NULL DEFAULT 'สำเร็จ',
  logged_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE system_admin_audit_logs DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_logged_at ON system_admin_audit_logs(logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_module ON system_admin_audit_logs(module);
CREATE INDEX IF NOT EXISTS idx_sys_audit_logs_actor ON system_admin_audit_logs(actor);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'acquisition-proofs',
  'acquisition-proofs',
  FALSE,
  10485760,
  ARRAY['image/webp', 'image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS acq_proof_files (
  storage_path VARCHAR(255) PRIMARY KEY,
  mime_type VARCHAR(100) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  data_base64 TEXT NOT NULL,
  uploaded_by VARCHAR(120),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE acq_proof_files DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS chat_conversations (
  id VARCHAR(64) PRIMARY KEY,
  mbrid INTEGER NOT NULL UNIQUE,
  member_barcode VARCHAR(64) NOT NULL DEFAULT '',
  member_name VARCHAR(255) NOT NULL DEFAULT '',
  member_avatar TEXT,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  unread_for_admin INTEGER NOT NULL DEFAULT 0,
  unread_for_member INTEGER NOT NULL DEFAULT 0,
  last_message_text TEXT,
  last_message_sender VARCHAR(16),
  last_message_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE chat_conversations DISABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS chat_messages (
  id VARCHAR(64) PRIMARY KEY,
  conversation_id VARCHAR(64) NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  mbrid INTEGER NOT NULL,
  sender_role VARCHAR(16) NOT NULL,
  sender_name VARCHAR(255) NOT NULL,
  sender_avatar TEXT,
  content TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_time ON chat_messages (conversation_id, created_at);
ALTER TABLE chat_messages DISABLE ROW LEVEL SECURITY;
`;
}

/**
 * Generates MySQL / MariaDB SQL script matching the exact structure of mylib2020.sql
 * populated with the current System Administration settings.
 */
export function generateMySqlMylib2020Sql(data: SystemAdminFullData): string {
  const s = data.librarySettings || {};
  const w = s.workingDays || {};

  const branchRows = (data.branches || [])
    .map((b, i) => `(${i + 1}, ${escMySql(b.name)}, ${escMySql(i === 0 ? 'Y' : 'N')})`)
    .join(',\n');

  const collectionRows = (data.storageLocations || [])
    .map((loc, i) => {
      const desc = loc.description || loc.name || `หมวด ${i + 1}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      const days = Number(loc.loanDays ?? 5);
      const fee = Number(loc.finePerDay ?? 1.0).toFixed(2);
      const c1 = loc.noColor ? null : loc.color1 || null;
      const c2 = loc.noColor || !loc.hasColor2 ? null : loc.color2 || null;
      return `(${i + 1}, ${escMySql(desc)}, ${escMySql(defFlg)}, ${days}, ${fee}, ${escMySql(c1)}, ${escMySql(c2)})`;
    })
    .join(',\n');

  const materialRows = (data.resourceTypes || [])
    .map((rt, i) => {
      const desc = rt.name || `ทรัพยากร ${i + 1}`;
      const defFlg = rt.name?.includes('หนังสือทั่วไป') ? 'Y' : 'N';
      return `(${i + 1}, ${escMySql(desc)}, ${escMySql(defFlg)}, ${escMySql(rt.imageFile || 'catalog.png')})`;
    })
    .join(',\n');

  const mbrClassifyRows = (data.memberTypes || [])
    .map((mt, i) => {
      const desc = mt.name || `สมาชิก ${i + 1}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      const maxFines = Number(mt.maxFine ?? 100).toFixed(2);
      return `(${i + 1}, ${escMySql(desc)}, ${escMySql(defFlg)}, ${maxFines})`;
    })
    .join(',\n');

  const mbrDegreeRows = (data.gradesPositions || [])
    .map((gp, i) => {
      const desc = gp.name || `ระดับชั้น ${i + 1}`;
      const defFlg = i === 0 ? 'Y' : 'N';
      return `(${i + 1}, ${escMySql(desc)}, ${escMySql(defFlg)})`;
    })
    .join(',\n');

  const calendarDmRows = (data.holidayTypes || [])
    .map((ht, i) => `(${i + 1}, ${escMySql(ht)}, ${escMySql(i === 0 ? 'Y' : 'N')})`)
    .join(',\n');

  const calendarRows = (data.holidays || [])
    .map((h, i) => {
      const typeIdx = Math.max(1, (data.holidayTypes || []).indexOf(h.type) + 1);
      const rawDate = String(h.date || '2026-01-01');
      const parts = rawDate.split('-');
      let sqlDate = rawDate;
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        if (y > 2400) sqlDate = `${y - 543}-${parts[1]}-${parts[2]}`;
      }
      return `(${i + 1}, ${escMySql(sqlDate)}, ${typeIdx}, ${escMySql(h.name || '')})`;
    })
    .join(',\n');

  const privRows = (data.privileges || [])
    .map((p, i) => `(${i + 1}, ${i + 1}, ${Number(p.maxBooks ?? 5)}, ${Number(p.maxRenewals ?? 1)})`)
    .join(',\n');

  const staffGroupRows = (data.userGroups || [])
    .map((g, i) => {
      const grpId = i + 1;
      const perms = normalizeMenuPermissions(g.permissions);
      const isAdmin = perms.includes('งานดูแลระบบ') ? 'Y' : 'N';
      const isCirc = perms.includes('ยืม-คืนหนังสือ') ? 'Y' : 'N';
      const isMbr = perms.includes('จัดการสมาชิก') ? 'Y' : 'N';
      const isCat = perms.includes('จัดการหนังสือ') ? 'Y' : 'N';
      const isRep = perms.includes('รายงาน') ? 'Y' : 'N';
      const isSusp = g.status === 'ระงับชั่วคราว' ? 'Y' : 'N';
      return `(${grpId}, NOW(), NOW(), 1, ${escMySql(String(g.name || '').slice(0, 30))}, ${escMySql(isSusp)}, ${escMySql(isAdmin)}, ${escMySql(isCirc)}, ${escMySql(isMbr)}, ${escMySql(isCat)}, ${escMySql(isRep)})`;
    })
    .join(',\n');

  const staffRows = (data.systemUsers || [])
    .map((u, i) => {
      const userId = i + 1;
      const nameParts = String(u.fullName || '').trim().split(/\s+/);
      const firstName = nameParts[0] || u.username || '';
      const lastName = nameParts.slice(1).join(' ') || '-';
      const isAdmin = String(u.groupName || '').includes('ผู้ดูแลระบบ') ? 'Y' : 'N';
      const isSusp = u.status === 'ระงับชั่วคราว' ? 'Y' : 'N';
      return `(${userId}, NOW(), NOW(), 1, ${escMySql(String(u.username || '').slice(0, 20))}, MD5(${escMySql(u.password || 'admin1234')}), ${escMySql(lastName.slice(0, 30))}, ${escMySql(firstName.slice(0, 30))}, ${escMySql(isSusp)}, ${escMySql(isAdmin)}, 'Y', 'Y', 'Y', 'Y', 1)`;
    })
    .join(',\n');

  return `-- phpMyAdmin SQL Dump
-- Database: \`library@iabs\` (System Administration & Master Lookup Tables)
-- โครงสร้างตารางและข้อมูลตั้งค่าระบบห้องสมุดทั้งหมดสำหรับเชื่อมโยงทุกหน้าในระบบ

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";
SET NAMES utf8mb4;

-- --------------------------------------------------------
-- 1. Table structure & data for \`branch_dm\` (สาขาห้องสมุด)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`branch_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(80) NOT NULL,
  \`default_flg\` varchar(50) DEFAULT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`branch_dm\` (\`code\`, \`description\`, \`default_flg\`) VALUES
${branchRows};

-- --------------------------------------------------------
-- 2. Table structure & data for \`collection_dm\` (สถานที่จัดเก็บ & แถบสีสันหนังสือ)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`collection_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(80) NOT NULL,
  \`default_flg\` char(1) NOT NULL,
  \`days_due_back\` tinyint(3) UNSIGNED NOT NULL,
  \`daily_late_fee\` decimal(4,2) NOT NULL,
  \`color1\` varchar(7) DEFAULT NULL,
  \`color2\` varchar(7) DEFAULT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`collection_dm\` (\`code\`, \`description\`, \`default_flg\`, \`days_due_back\`, \`daily_late_fee\`, \`color1\`, \`color2\`) VALUES
${collectionRows};

-- --------------------------------------------------------
-- 3. Table structure & data for \`material_type_dm\` (ประเภททรัพยากรสารสนเทศ)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`material_type_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(40) NOT NULL,
  \`default_flg\` char(1) NOT NULL,
  \`image_file\` varchar(128) DEFAULT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`material_type_dm\` (\`code\`, \`description\`, \`default_flg\`, \`image_file\`) VALUES
${materialRows};

-- --------------------------------------------------------
-- 4. Table structure & data for \`mbr_classify_dm\` (ประเภทสมาชิก & เพดานค่าปรับ)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`mbr_classify_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(40) NOT NULL,
  \`default_flg\` char(1) NOT NULL,
  \`max_fines\` decimal(6,2) NOT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`mbr_classify_dm\` (\`code\`, \`description\`, \`default_flg\`, \`max_fines\`) VALUES
${mbrClassifyRows};

-- --------------------------------------------------------
-- 5. Table structure & data for \`mbr_degree_dm\` (ระดับชั้น/ตำแหน่ง)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`mbr_degree_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(40) NOT NULL,
  \`default_flg\` char(1) NOT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`mbr_degree_dm\` (\`code\`, \`description\`, \`default_flg\`) VALUES
${mbrDegreeRows};

-- --------------------------------------------------------
-- 6. Table structure & data for \`calendar_dm\` & \`calendar\` (ประเภทวันหยุด & ปฏิทินวันหยุด)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`calendar_dm\` (
  \`code\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`description\` varchar(255) NOT NULL,
  \`default_flg\` char(1) NOT NULL,
  PRIMARY KEY (\`code\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`calendar_dm\` (\`code\`, \`description\`, \`default_flg\`) VALUES
${calendarDmRows};

CREATE TABLE IF NOT EXISTS \`calendar\` (
  \`cldrid\` smallint(6) NOT NULL AUTO_INCREMENT,
  \`create_dt\` date NOT NULL,
  \`calendar_cd\` smallint(6) DEFAULT NULL,
  \`description\` text,
  PRIMARY KEY (\`cldrid\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`calendar\` (\`cldrid\`, \`create_dt\`, \`calendar_cd\`, \`description\`) VALUES
${calendarRows};

-- --------------------------------------------------------
-- 7. Table structure & data for \`checkout_privs\` (สิทธิการยืมทรัพยากรสารสนเทศ)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`checkout_privs\` (
  \`material_cd\` smallint(6) NOT NULL,
  \`classification\` smallint(6) NOT NULL,
  \`checkout_limit\` tinyint(3) UNSIGNED NOT NULL,
  \`renewal_limit\` tinyint(3) UNSIGNED NOT NULL DEFAULT '1',
  PRIMARY KEY (\`material_cd\`,\`classification\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`checkout_privs\` (\`material_cd\`, \`classification\`, \`checkout_limit\`, \`renewal_limit\`) VALUES
${privRows};

-- --------------------------------------------------------
-- 8. Table structure & data for \`staff_group\` & \`staff\` (กลุ่มผู้ใช้และผู้ใช้งานระบบ)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`staff_group\` (
  \`grp_id\` int(11) NOT NULL AUTO_INCREMENT,
  \`create_dt\` datetime NOT NULL,
  \`last_change_dt\` datetime NOT NULL,
  \`last_change_userid\` int(11) NOT NULL,
  \`group_name\` varchar(30) DEFAULT NULL,
  \`suspended_flg\` char(1) NOT NULL,
  \`admin_flg\` char(1) NOT NULL,
  \`circ_flg\` char(1) NOT NULL,
  \`circ_mbr_flg\` char(1) NOT NULL,
  \`catalog_flg\` char(1) NOT NULL,
  \`reports_flg\` char(1) NOT NULL,
  PRIMARY KEY (\`grp_id\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`staff_group\` (\`grp_id\`, \`create_dt\`, \`last_change_dt\`, \`last_change_userid\`, \`group_name\`, \`suspended_flg\`, \`admin_flg\`, \`circ_flg\`, \`circ_mbr_flg\`, \`catalog_flg\`, \`reports_flg\`) VALUES
${staffGroupRows};

CREATE TABLE IF NOT EXISTS \`staff\` (
  \`userid\` int(11) NOT NULL AUTO_INCREMENT,
  \`create_dt\` datetime NOT NULL,
  \`last_change_dt\` datetime NOT NULL,
  \`last_change_userid\` int(11) NOT NULL,
  \`username\` varchar(40) NOT NULL,
  \`pwd\` varchar(255) NOT NULL,
  \`last_name\` varchar(60) NOT NULL,
  \`first_name\` varchar(60) DEFAULT NULL,
  \`suspended_flg\` char(1) NOT NULL,
  \`admin_flg\` char(1) NOT NULL,
  \`circ_flg\` char(1) NOT NULL,
  \`circ_mbr_flg\` char(1) NOT NULL,
  \`catalog_flg\` char(1) NOT NULL,
  \`reports_flg\` char(1) NOT NULL,
  \`grp_id\` int(11) DEFAULT NULL,
  \`avatar_url\` mediumtext,
  \`address\` text,
  \`login_history\` longtext,
  \`edit_history\` longtext,
  PRIMARY KEY (\`userid\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

REPLACE INTO \`staff\` (\`userid\`, \`create_dt\`, \`last_change_dt\`, \`last_change_userid\`, \`username\`, \`pwd\`, \`last_name\`, \`first_name\`, \`suspended_flg\`, \`admin_flg\`, \`circ_flg\`, \`circ_mbr_flg\`, \`catalog_flg\`, \`reports_flg\`, \`grp_id\`) VALUES
${staffRows};

-- --------------------------------------------------------
-- 9. Table structure & data for \`settings\` (ตั้งค่าห้องสมุด)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`settings\` (
  \`library_name\` varchar(128) DEFAULT NULL,
  \`library_image_url\` text,
  \`use_image_flg\` char(1) NOT NULL,
  \`library_hours\` varchar(128) DEFAULT NULL,
  \`library_phone\` varchar(40) DEFAULT NULL,
  \`library_url\` text,
  \`opac_url\` text,
  \`session_timeout\` smallint(6) NOT NULL,
  \`items_per_page\` tinyint(4) NOT NULL,
  \`version\` varchar(10) NOT NULL,
  \`themeid\` smallint(6) NOT NULL,
  \`purge_history_after_months\` smallint(6) NOT NULL,
  \`block_checkouts_when_fines_due\` char(1) NOT NULL,
  \`hold_max_days\` smallint(6) NOT NULL,
  \`locale\` varchar(8) NOT NULL,
  \`charset\` varchar(20) DEFAULT NULL,
  \`html_lang_attr\` varchar(8) DEFAULT NULL,
  \`font_normal\` varchar(20) DEFAULT 'THSarabunNew',
  \`font_size\` tinyint(3) DEFAULT '14',
  \`inactive_member_after_days\` smallint(6) DEFAULT '90',
  \`is_holiday\` char(1) DEFAULT NULL,
  \`openMonday\` char(1) DEFAULT NULL,
  \`openTuesday\` char(1) DEFAULT NULL,
  \`openWednesday\` char(1) DEFAULT NULL,
  \`openThursday\` char(1) DEFAULT NULL,
  \`openFriday\` char(1) DEFAULT NULL,
  \`openSaturday\` char(1) DEFAULT NULL,
  \`openSunday\` char(1) DEFAULT NULL,
  \`borrow_use_holiday\` int(1) DEFAULT '0',
  \`email_settings\` varchar(250) DEFAULT NULL,
  \`recommend_hld\` int(1) DEFAULT '0',
  \`text_card\` text,
  \`max_date_borrow_new_book\` int(11) DEFAULT '7',
  \`max_date_borrow_recommend\` int(11) DEFAULT '7',
  \`status\` int(11) DEFAULT '1',
  \`footer\` text,
  \`show_datetime\` int(11) DEFAULT '1',
  \`tax_id\` varchar(64) DEFAULT NULL,
  \`line_id\` varchar(120) DEFAULT NULL
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

DELETE FROM \`settings\`;
INSERT INTO \`settings\` VALUES (
  ${escMySql(s.libraryNameTh || 'IAB IQRA LIBRARY')},
  ${escMySql(s.headerLogoUrl || '')},
  ${s.loginButtonEnabled !== false ? "'Y'" : "'N'"},
  ${escMySql(s.openTimeWeekday || 'จันทร์ - ศุกร์ 08:00 - 17:00 น.')},
  ${escMySql(s.phone || '02-529-1919')},
  ${escMySql(s.website || '')},
  ${escMySql(s.opacUrl || '')},
  ${Number(s.sessionTimeoutMinutes ?? 120)},
  ${Number(s.searchResultsPerPage ?? 30)},
  '2026.1',
  1,
  12,
  ${s.blockLoanWhenFined !== false ? "'Y'" : "'N'"},
  ${Number(s.maxReservationDays ?? 7)},
  'th',
  'utf-8',
  'th',
  ${escMySql(s.pdfFontFamily || 'Prompt')},
  ${Number(s.pdfFontSize ?? 16)},
  ${Number(s.inactiveMemberUpdateDays ?? 90)},
  ${s.useHolidayForFine !== false ? "'Y'" : "'N'"},
  ${w.monday !== false ? "'Y'" : "'N'"},
  ${w.tuesday !== false ? "'Y'" : "'N'"},
  ${w.wednesday !== false ? "'Y'" : "'N'"},
  ${w.thursday !== false ? "'Y'" : "'N'"},
  ${w.friday !== false ? "'Y'" : "'N'"},
  ${w.saturday ? "'Y'" : "'N'"},
  ${w.sunday ? "'Y'" : "'N'"},
  ${s.useHolidayForReturnDate !== false ? 1 : 0},
  ${escMySql(s.email || s.centralEmail || 'library@iabs.ac.th')},
  ${s.recommendedBookReservable !== false ? 1 : 0},
  ${escMySql(s.memberCardBackText || '')},
  ${Number(s.newBookMaxLoanDays ?? 7)},
  ${Number(s.recommendedBookMaxLoanDays ?? 7)},
  1,
  ${escMySql(s.institutionName || 'สถาบันการศึกษาอิบนุอับบาส')},
  1,
  ${escMySql(s.taxId || '')},
  ${escMySql(s.lineId || '')}
);

-- --------------------------------------------------------
-- 10. Table structure for \`biblio\` & \`biblio_copy\` (เชื่อมโยง material_cd -> material_type_dm, collection_cd -> collection_dm, branch_cd -> branch_dm)
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS \`biblio\` (
  \`bibid\` int(11) NOT NULL AUTO_INCREMENT,
  \`create_dt\` datetime NOT NULL,
  \`last_change_dt\` datetime NOT NULL,
  \`last_change_userid\` int(11) NOT NULL,
  \`material_cd\` smallint(6) NOT NULL,
  \`collection_cd\` smallint(6) NOT NULL,
  \`call_nmbr1\` varchar(20) DEFAULT NULL,
  \`call_nmbr2\` varchar(20) DEFAULT NULL,
  \`call_nmbr3\` varchar(20) DEFAULT NULL,
  \`title\` text,
  \`title_remainder\` text,
  \`responsibility_stmt\` text,
  \`author\` text,
  \`topic1\` text,
  \`topic2\` text,
  \`topic3\` text,
  \`topic4\` text,
  \`topic5\` text,
  \`opac_flg\` char(1) NOT NULL DEFAULT 'Y',
  \`has_cover\` char(1) DEFAULT 'N',
  PRIMARY KEY (\`bibid\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

CREATE TABLE IF NOT EXISTS \`biblio_copy\` (
  \`bibid\` int(11) NOT NULL,
  \`copyid\` int(11) NOT NULL AUTO_INCREMENT,
  \`create_dt\` datetime NOT NULL,
  \`copy_desc\` varchar(160) DEFAULT NULL,
  \`barcode_nmbr\` varchar(20) NOT NULL,
  \`status_cd\` char(3) NOT NULL DEFAULT 'in',
  \`status_begin_dt\` datetime NOT NULL,
  \`due_back_dt\` date DEFAULT NULL,
  \`mbrid\` int(11) DEFAULT NULL,
  \`renewal_count\` tinyint(3) UNSIGNED NOT NULL DEFAULT '0',
  \`branch_cd\` int(11) DEFAULT '1',
  \`user_create\` int(11) DEFAULT NULL,
  \`user_action\` int(11) DEFAULT NULL,
  \`max_holding\` int(11) DEFAULT '3',
  PRIMARY KEY (\`bibid\`,\`copyid\`),
  KEY \`barcode_index\` (\`barcode_nmbr\`),
  KEY \`mbr_index\` (\`mbrid\`)
) ENGINE=MyISAM DEFAULT CHARSET=utf8;

-- =======================================================================================
-- ตารางส่วนเสริมที่สร้างเพิ่มเติมให้ครบทุกโมดูลของระบบ (InnoDB / utf8mb4)
-- หมวด A: งานจัดหาทรัพยากร จัดซื้อจัดจ้าง และควบคุมงบประมาณ
-- หมวด B: การเงิน กระแสเงินสด ปิดยอดประจำวัน และ POS ค่าปรับ
-- หมวด C: ระบบบริหารโครงการและรายงานผล PDCA
-- หมวด D: พอร์ทัล บทความ OPAC แจ้งเตือน เข้าใช้ห้องสมุด คอมพิวเตอร์ และบันทึกกิจกรรม
-- หมวด E: หนังสือชำรุด สถิติ OPAC ตั้งค่าเลขทะเบียนแยกสาขา และหนังสือแนะนำ
-- =======================================================================================

CREATE TABLE IF NOT EXISTS \`acq_annual_budget_caps\` (
  \`fiscal_year\` VARCHAR(10) NOT NULL,
  \`project_name\` VARCHAR(255) NOT NULL,
  \`cap_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`fiscal_year\`, \`project_name\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_fiscal_funds\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`code\` VARCHAR(64) NOT NULL,
  \`name\` VARCHAR(255) NOT NULL,
  \`project_category\` VARCHAR(255) NOT NULL,
  \`allocated_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`committed_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`spent_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`notes\` TEXT DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_acq_funds_fy\` (\`fiscal_year\`),
  INDEX \`idx_acq_funds_code\` (\`code\`),
  INDEX \`idx_acq_funds_project\` (\`project_category\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_purchase_orders\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`po_number\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`vendor_name\` VARCHAR(255) NOT NULL,
  \`vendor_contact\` VARCHAR(255) DEFAULT NULL,
  \`fund_id\` VARCHAR(64) NOT NULL,
  \`fund_name\` VARCHAR(255) NOT NULL,
  \`order_date\` DATE NOT NULL,
  \`expected_date\` DATE DEFAULT NULL,
  \`status\` ENUM('draft','pending_approval','approved','ordered','received','cancelled') NOT NULL DEFAULT 'pending_approval',
  \`subtotal\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`discount_total\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`net_total\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`notes\` TEXT DEFAULT NULL,
  \`created_by\` VARCHAR(120) NOT NULL,
  \`approved_by\` VARCHAR(120) DEFAULT NULL,
  \`approved_at\` DATETIME DEFAULT NULL,
  \`receipt_image_name\` VARCHAR(255) DEFAULT NULL,
  \`receipt_image_mime_type\` VARCHAR(100) DEFAULT NULL,
  \`receipt_image_data_url\` LONGTEXT DEFAULT NULL,
  \`vendor_logo_data_url\` LONGTEXT DEFAULT NULL,
  \`vendor_header_name\` VARCHAR(255) DEFAULT NULL,
  \`vendor_header_address\` TEXT DEFAULT NULL,
  \`vendor_header_contact\` VARCHAR(255) DEFAULT NULL,
  \`substitute_receipt_id\` VARCHAR(64) DEFAULT NULL,
  \`substitute_receipt_no\` VARCHAR(64) DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_acq_po_number\` (\`po_number\`),
  INDEX \`idx_acq_po_fy\` (\`fiscal_year\`),
  INDEX \`idx_acq_po_fund\` (\`fund_id\`),
  INDEX \`idx_acq_po_status\` (\`status\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_purchase_order_items\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`po_id\` VARCHAR(64) NOT NULL,
  \`line_order\` INT NOT NULL DEFAULT 1,
  \`title\` VARCHAR(500) NOT NULL,
  \`author\` VARCHAR(255) DEFAULT NULL,
  \`isbn\` VARCHAR(64) DEFAULT NULL,
  \`quantity\` INT NOT NULL DEFAULT 1,
  \`unit_price\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`discount_percent\` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  \`line_total\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_acq_poi_po_id\` (\`po_id\`),
  CONSTRAINT \`fk_acq_poi_po\` FOREIGN KEY (\`po_id\`) REFERENCES \`acq_purchase_orders\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_goods_receipts\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`receipt_no\` VARCHAR(64) NOT NULL,
  \`po_id\` VARCHAR(64) NOT NULL,
  \`po_number\` VARCHAR(64) NOT NULL,
  \`delivery_note_no\` VARCHAR(120) NOT NULL,
  \`vendor_name\` VARCHAR(255) NOT NULL,
  \`received_date\` DATE NOT NULL,
  \`received_by\` VARCHAR(120) NOT NULL,
  \`total_qty_received\` INT NOT NULL DEFAULT 0,
  \`receipt_condition\` VARCHAR(64) NOT NULL DEFAULT 'complete',
  \`items_summary\` TEXT DEFAULT NULL,
  \`notes\` TEXT DEFAULT NULL,
  \`receipt_image_name\` VARCHAR(255) DEFAULT NULL,
  \`receipt_image_mime_type\` VARCHAR(100) DEFAULT NULL,
  \`receipt_image_data_url\` LONGTEXT DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_acq_gr_no\` (\`receipt_no\`),
  INDEX \`idx_acq_gr_po_id\` (\`po_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_vendor_invoices\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`invoice_no\` VARCHAR(64) NOT NULL,
  \`po_id\` VARCHAR(64) NOT NULL,
  \`po_number\` VARCHAR(64) NOT NULL,
  \`delivery_note_no\` VARCHAR(120) DEFAULT NULL,
  \`vendor_name\` VARCHAR(255) NOT NULL,
  \`invoice_date\` DATE NOT NULL,
  \`due_date\` DATE DEFAULT NULL,
  \`amount_before_vat\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`vat_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`net_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`status\` ENUM('unpaid','paid') NOT NULL DEFAULT 'unpaid',
  \`notes\` TEXT DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_acq_vi_po_id\` (\`po_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_payment_vouchers\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`voucher_no\` VARCHAR(64) NOT NULL,
  \`invoice_id\` VARCHAR(64) DEFAULT NULL,
  \`invoice_no\` VARCHAR(64) DEFAULT NULL,
  \`po_id\` VARCHAR(64) NOT NULL,
  \`po_number\` VARCHAR(64) NOT NULL,
  \`vendor_name\` VARCHAR(255) NOT NULL,
  \`payment_date\` DATE NOT NULL,
  \`payment_method\` VARCHAR(64) NOT NULL,
  \`reference_no\` VARCHAR(120) DEFAULT NULL,
  \`amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`paid_by\` VARCHAR(120) NOT NULL,
  \`proof_file_name\` VARCHAR(255) DEFAULT NULL,
  \`proof_mime_type\` VARCHAR(100) DEFAULT NULL,
  \`proof_data_url\` LONGTEXT DEFAULT NULL,
  \`substitute_receipt_id\` VARCHAR(64) DEFAULT NULL,
  \`substitute_receipt_no\` VARCHAR(64) DEFAULT NULL,
  \`notes\` TEXT DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_acq_pv_no\` (\`voucher_no\`),
  INDEX \`idx_acq_pv_po_id\` (\`po_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_substitute_receipts\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`receipt_no\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`po_id\` VARCHAR(64) DEFAULT NULL,
  \`po_number\` VARCHAR(64) DEFAULT NULL,
  \`payment_voucher_id\` VARCHAR(64) DEFAULT NULL,
  \`payment_voucher_no\` VARCHAR(64) DEFAULT NULL,
  \`receipt_date\` DATE NOT NULL,
  \`vendor_logo_data_url\` LONGTEXT DEFAULT NULL,
  \`vendor_header_name\` VARCHAR(255) DEFAULT NULL,
  \`vendor_header_address\` TEXT DEFAULT NULL,
  \`vendor_header_contact\` VARCHAR(255) DEFAULT NULL,
  \`payee_name\` VARCHAR(255) NOT NULL,
  \`payee_id_card\` VARCHAR(64) DEFAULT NULL,
  \`payee_address\` TEXT DEFAULT NULL,
  \`payee_phone\` VARCHAR(64) DEFAULT NULL,
  \`payment_method\` VARCHAR(64) NOT NULL,
  \`payment_method_label\` VARCHAR(120) DEFAULT NULL,
  \`total_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`reason\` TEXT DEFAULT NULL,
  \`payer_name\` VARCHAR(120) DEFAULT NULL,
  \`approver_name\` VARCHAR(120) DEFAULT NULL,
  \`notes\` TEXT DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_acq_sr_no\` (\`receipt_no\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_substitute_receipt_items\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`substitute_receipt_id\` VARCHAR(64) NOT NULL,
  \`line_order\` INT NOT NULL DEFAULT 1,
  \`description\` VARCHAR(500) NOT NULL,
  \`quantity\` DECIMAL(12, 2) NOT NULL DEFAULT 1.00,
  \`unit\` VARCHAR(64) DEFAULT 'เล่ม',
  \`unit_price\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_acq_sri_sr_id\` (\`substitute_receipt_id\`),
  CONSTRAINT \`fk_acq_sri_sr\` FOREIGN KEY (\`substitute_receipt_id\`) REFERENCES \`acq_substitute_receipts\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_budget_documents\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`category\` ENUM('budget_doc','approval_letter','receipt_voucher','official_receipt','procurement_doc','project_report') NOT NULL,
  \`document_no\` VARCHAR(120) NOT NULL,
  \`document_date\` DATE NOT NULL,
  \`title\` VARCHAR(500) NOT NULL,
  \`department\` VARCHAR(160) DEFAULT NULL,
  \`reference_no\` VARCHAR(120) DEFAULT NULL,
  \`amount\` DECIMAL(14, 2) DEFAULT NULL,
  \`notes\` TEXT DEFAULT NULL,
  \`file_name\` VARCHAR(255) DEFAULT NULL,
  \`file_mime_type\` VARCHAR(100) DEFAULT NULL,
  \`file_data_url\` LONGTEXT DEFAULT NULL,
  \`file_size\` BIGINT DEFAULT NULL,
  \`uploaded_by\` VARCHAR(120) NOT NULL,
  \`uploaded_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_acq_bdoc_fy\` (\`fiscal_year\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`acq_master_settings\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`receipt_conditions_json\` LONGTEXT NOT NULL,
  \`account_categories_json\` LONGTEXT NOT NULL,
  \`expense_categories_json\` LONGTEXT NOT NULL,
  \`budget_categories_json\` LONGTEXT NOT NULL,
  \`payment_methods_json\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_cashflow_entries\` (
  \`id\` VARCHAR(80) NOT NULL,
  \`entry_type\` ENUM('income','expense') NOT NULL,
  \`entry_date\` DATE NOT NULL,
  \`document_date\` DATE DEFAULT NULL,
  \`document_no\` VARCHAR(120) DEFAULT NULL,
  \`category\` VARCHAR(160) NOT NULL,
  \`item_type\` VARCHAR(160) DEFAULT NULL,
  \`title\` VARCHAR(500) NOT NULL,
  \`reference_no\` VARCHAR(120) DEFAULT NULL,
  \`payment_method\` ENUM('cash','transfer','qr','cheque') NOT NULL DEFAULT 'cash',
  \`payment_method_label\` VARCHAR(120) DEFAULT NULL,
  \`amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`fund_id\` VARCHAR(64) DEFAULT NULL,
  \`linked_receipt_id\` VARCHAR(64) DEFAULT NULL,
  \`linked_po_id\` VARCHAR(64) DEFAULT NULL,
  \`linked_member_account_key\` VARCHAR(120) DEFAULT NULL,
  \`member_mbrid\` INT DEFAULT NULL,
  \`member_barcode\` VARCHAR(64) DEFAULT NULL,
  \`member_name\` VARCHAR(255) DEFAULT NULL,
  \`member_department\` VARCHAR(160) DEFAULT NULL,
  \`attachment_name\` VARCHAR(255) DEFAULT NULL,
  \`attachment_mime_type\` VARCHAR(100) DEFAULT NULL,
  \`attachment_data_url\` LONGTEXT DEFAULT NULL,
  \`recorded_by\` VARCHAR(120) NOT NULL,
  \`notes\` TEXT DEFAULT NULL,
  \`is_voided\` TINYINT(1) NOT NULL DEFAULT 0,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_fin_cf_date\` (\`entry_date\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_daily_cash_closings\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`closing_date\` DATE NOT NULL,
  \`opening_float\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_cash_income\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_cash_expense\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_transfer_income\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_transfer_expense\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_net_transfer\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`expected_expense\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`counted_drawer_cash\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`counted_bank_transfer\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`cash_variance\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`transfer_variance\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`variance\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`receipt_count\` INT NOT NULL DEFAULT 0,
  \`closed_by\` VARCHAR(120) NOT NULL,
  \`closed_at\` DATETIME NOT NULL,
  \`notes\` TEXT DEFAULT NULL,
  PRIMARY KEY (\`id\`),
  INDEX \`idx_fin_close_date\` (\`closing_date\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_fine_summary_archives\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`doc_no\` VARCHAR(64) NOT NULL,
  \`title\` VARCHAR(255) NOT NULL,
  \`start_date\` DATE NOT NULL,
  \`end_date\` DATE NOT NULL,
  \`category_filter\` VARCHAR(120) DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL,
  \`created_by\` VARCHAR(120) NOT NULL,
  \`total_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`record_count\` INT NOT NULL DEFAULT 0,
  \`notes\` TEXT DEFAULT NULL,
  \`records_json\` LONGTEXT NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_billing_notices\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`notice_no\` VARCHAR(64) NOT NULL,
  \`member_mbrid\` INT DEFAULT NULL,
  \`member_barcode\` VARCHAR(64) NOT NULL,
  \`member_name\` VARCHAR(255) NOT NULL,
  \`member_class\` VARCHAR(120) DEFAULT NULL,
  \`reason_type\` ENUM('overdue_fine','damaged_lost','membership_fee','printing_service','other') NOT NULL,
  \`account_category\` VARCHAR(160) DEFAULT NULL,
  \`incident_subtype\` ENUM('lost','damaged') DEFAULT NULL,
  \`book_title\` VARCHAR(500) DEFAULT NULL,
  \`books_json\` LONGTEXT DEFAULT NULL,
  \`overdue_days\` INT DEFAULT 0,
  \`overdue_fine_amount\` DECIMAL(14, 2) DEFAULT 0.00,
  \`book_replacement_amount\` DECIMAL(14, 2) DEFAULT 0.00,
  \`processing_fee\` DECIMAL(14, 2) DEFAULT 0.00,
  \`compensation_option\` ENUM('pay_money','replace_book','undecided') DEFAULT NULL,
  \`librarian_name\` VARCHAR(120) DEFAULT NULL,
  \`description\` TEXT NOT NULL,
  \`original_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`waived_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`net_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`status\` ENUM('unpaid','paid','waived','voided') NOT NULL DEFAULT 'unpaid',
  \`created_at\` DATETIME NOT NULL,
  \`due_date\` DATE NOT NULL,
  \`receipt_no\` VARCHAR(64) DEFAULT NULL,
  \`backend_fine_id\` VARCHAR(64) DEFAULT NULL,
  \`waiver_reason\` TEXT DEFAULT NULL,
  \`approved_by\` VARCHAR(120) DEFAULT NULL,
  \`payload_json\` LONGTEXT DEFAULT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_fin_notice_no\` (\`notice_no\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_receipts\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`receipt_no\` VARCHAR(64) NOT NULL,
  \`notice_id\` VARCHAR(64) DEFAULT NULL,
  \`notice_no\` VARCHAR(64) DEFAULT NULL,
  \`payer_name\` VARCHAR(255) NOT NULL,
  \`payer_code\` VARCHAR(64) NOT NULL,
  \`payer_class\` VARCHAR(120) DEFAULT NULL,
  \`account_category\` VARCHAR(160) DEFAULT NULL,
  \`items_json\` LONGTEXT NOT NULL,
  \`total_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`payment_method\` ENUM('cash','transfer','qr') NOT NULL DEFAULT 'cash',
  \`payment_method_label\` VARCHAR(120) DEFAULT NULL,
  \`receipt_format\` ENUM('paper','e_receipt') NOT NULL DEFAULT 'paper',
  \`issued_at\` DATETIME NOT NULL,
  \`issued_by\` VARCHAR(120) NOT NULL,
  \`status\` ENUM('issued','voided') NOT NULL DEFAULT 'issued',
  \`notes\` TEXT DEFAULT NULL,
  \`void_reason\` TEXT DEFAULT NULL,
  \`voided_by\` VARCHAR(120) DEFAULT NULL,
  \`voided_at\` DATETIME DEFAULT NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_fin_receipt_no\` (\`receipt_no\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_void_waiver_audit_logs\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`action_type\` ENUM('void_receipt','waive_fine','void_notice') NOT NULL,
  \`document_no\` VARCHAR(64) NOT NULL,
  \`target_name\` VARCHAR(255) NOT NULL,
  \`original_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`adjusted_amount\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`reason\` TEXT NOT NULL,
  \`approved_by\` VARCHAR(120) NOT NULL,
  \`logged_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`fin_report_settings\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`default_opening_float\` DECIMAL(14, 2) NOT NULL DEFAULT 1000.00,
  \`variance_alert_threshold\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`require_note_on_variance\` TINYINT(1) NOT NULL DEFAULT 1,
  \`auto_sync_member_fines\` TINYINT(1) NOT NULL DEFAULT 1,
  \`fine_summary_prefix\` VARCHAR(16) NOT NULL DEFAULT 'FNS',
  \`closing_approver_title\` VARCHAR(255) DEFAULT NULL,
  \`fine_summary_footer_note\` TEXT DEFAULT NULL,
  \`notice_prefix\` VARCHAR(16) NOT NULL DEFAULT 'INV',
  \`lost_notice_prefix\` VARCHAR(16) NOT NULL DEFAULT 'LIB',
  \`receipt_prefix\` VARCHAR(16) NOT NULL DEFAULT 'RCP',
  \`default_processing_fee\` DECIMAL(14, 2) NOT NULL DEFAULT 50.00,
  \`default_due_days\` INT NOT NULL DEFAULT 14,
  \`require_approver_for_waiver_void\` TINYINT(1) NOT NULL DEFAULT 1,
  \`bank_name\` VARCHAR(160) DEFAULT NULL,
  \`bank_account_no\` VARCHAR(64) DEFAULT NULL,
  \`bank_account_name\` VARCHAR(255) DEFAULT NULL,
  \`prompt_pay_id\` VARCHAR(64) DEFAULT NULL,
  \`notice_footer_note\` TEXT DEFAULT NULL,
  \`receipt_footer_note\` TEXT DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`school_project_proposals\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`sequence_no\` VARCHAR(32) DEFAULT NULL,
  \`catalog_project_id\` VARCHAR(64) DEFAULT NULL,
  \`title\` VARCHAR(500) NOT NULL,
  \`responsible_name\` VARCHAR(255) NOT NULL,
  \`responsible_position\` VARCHAR(255) DEFAULT NULL,
  \`department\` VARCHAR(64) NOT NULL DEFAULT 'งานสนับสนุน',
  \`plan_level\` VARCHAR(64) NOT NULL DEFAULT 'ทั้งสองระดับ',
  \`nature\` VARCHAR(64) NOT NULL DEFAULT 'โครงการต่อเนื่อง',
  \`status\` ENUM('draft','pending_approval','approved','completed') NOT NULL DEFAULT 'draft',
  \`linked_fund_id\` VARCHAR(255) DEFAULT NULL,
  \`linked_fund_code\` VARCHAR(255) DEFAULT NULL,
  \`linked_fund_name\` VARCHAR(255) DEFAULT NULL,
  \`total_planned_income\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`total_planned_expense\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`target_average_percent\` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  \`policy_alignment_json\` LONGTEXT DEFAULT NULL,
  \`rationale\` LONGTEXT DEFAULT NULL,
  \`activities_json\` LONGTEXT DEFAULT NULL,
  \`pdca_phases_json\` LONGTEXT DEFAULT NULL,
  \`income_items_json\` LONGTEXT DEFAULT NULL,
  \`expense_groups_json\` LONGTEXT DEFAULT NULL,
  \`support_info_json\` LONGTEXT DEFAULT NULL,
  \`expected_benefits_json\` LONGTEXT DEFAULT NULL,
  \`executive_approvals_json\` LONGTEXT DEFAULT NULL,
  \`payload_json\` LONGTEXT NOT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`school_project_evaluations\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`proposal_id\` VARCHAR(64) NOT NULL,
  \`fiscal_year\` VARCHAR(10) NOT NULL DEFAULT '2569',
  \`memo_doc_no\` VARCHAR(120) DEFAULT NULL,
  \`memo_date\` DATE DEFAULT NULL,
  \`objective_achieved\` ENUM('achieved','not_achieved') NOT NULL DEFAULT 'achieved',
  \`schedule_status\` ENUM('on_time','delayed') NOT NULL DEFAULT 'on_time',
  \`planned_expense_total\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`actual_expense_total\` DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
  \`outcome_average_percent\` DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  \`opec_quality_level\` TINYINT NOT NULL DEFAULT 5,
  \`opec_quality_label\` VARCHAR(120) DEFAULT NULL,
  \`income_rows_json\` LONGTEXT DEFAULT NULL,
  \`expense_rows_json\` LONGTEXT DEFAULT NULL,
  \`output_rows_json\` LONGTEXT DEFAULT NULL,
  \`outcome_rows_json\` LONGTEXT DEFAULT NULL,
  \`community_participation_json\` LONGTEXT DEFAULT NULL,
  \`summary_notes_json\` LONGTEXT DEFAULT NULL,
  \`photos_json\` LONGTEXT DEFAULT NULL,
  \`attachments_json\` LONGTEXT DEFAULT NULL,
  \`payload_json\` LONGTEXT NOT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  CONSTRAINT \`fk_spe_proposal\` FOREIGN KEY (\`proposal_id\`) REFERENCES \`school_project_proposals\` (\`id\`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`portal_articles_news\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`title\` VARCHAR(500) NOT NULL,
  \`category\` VARCHAR(120) NOT NULL,
  \`tags_json\` TEXT DEFAULT NULL,
  \`summary\` TEXT DEFAULT NULL,
  \`content\` LONGTEXT DEFAULT NULL,
  \`cover_image_url\` LONGTEXT DEFAULT NULL,
  \`media_url\` TEXT DEFAULT NULL,
  \`attachments_json\` LONGTEXT DEFAULT NULL,
  \`linked_books_json\` LONGTEXT DEFAULT NULL,
  \`author\` VARCHAR(120) DEFAULT NULL,
  \`published_at\` VARCHAR(32) DEFAULT NULL,
  \`publish_status\` ENUM('draft','published','scheduled','archived') NOT NULL DEFAULT 'published',
  \`scheduled_at\` VARCHAR(32) DEFAULT NULL,
  \`expires_at\` VARCHAR(32) DEFAULT NULL,
  \`is_published\` TINYINT(1) NOT NULL DEFAULT 1,
  \`is_pinned\` TINYINT(1) NOT NULL DEFAULT 0,
  \`featured_on_opac\` TINYINT(1) NOT NULL DEFAULT 0,
  \`views\` INT NOT NULL DEFAULT 0,
  \`last_viewed_at\` DATETIME DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`portal_opac_settings\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`opac_title\` VARCHAR(255) NOT NULL,
  \`opac_subtitle\` TEXT DEFAULT NULL,
  \`opac_welcome_banner\` TEXT DEFAULT NULL,
  \`opac_url\` TEXT DEFAULT NULL,
  \`default_search_scope\` VARCHAR(32) NOT NULL DEFAULT 'all',
  \`results_per_page\` INT NOT NULL DEFAULT 20,
  \`config_json\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`portal_system_screen_settings\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`layout_template\` VARCHAR(64) NOT NULL DEFAULT 'classic_portal',
  \`accent_theme\` VARCHAR(32) NOT NULL DEFAULT 'amber',
  \`font_family\` VARCHAR(64) NOT NULL DEFAULT 'Prompt',
  \`banner_title\` VARCHAR(255) DEFAULT NULL,
  \`config_json\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`portal_notification_settings\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`line_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
  \`line_provider\` VARCHAR(32) NOT NULL DEFAULT 'messaging_api',
  \`line_sender_name\` VARCHAR(120) DEFAULT NULL,
  \`email_enabled\` TINYINT(1) NOT NULL DEFAULT 1,
  \`email_sender_name\` VARCHAR(160) DEFAULT NULL,
  \`email_sender_address\` VARCHAR(160) DEFAULT NULL,
  \`smtp_host\` VARCHAR(160) DEFAULT NULL,
  \`smtp_port\` INT NOT NULL DEFAULT 587,
  \`auto_send_daily_time\` VARCHAR(10) DEFAULT '08:30',
  \`templates_json\` LONGTEXT NOT NULL,
  \`config_json\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`library_attendance_logs\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`mbrid\` INT NOT NULL DEFAULT 0,
  \`barcode\` VARCHAR(64) NOT NULL,
  \`member_name\` VARCHAR(255) NOT NULL,
  \`degree\` VARCHAR(160) DEFAULT NULL,
  \`member_class\` VARCHAR(120) DEFAULT NULL,
  \`image_url\` LONGTEXT DEFAULT NULL,
  \`purpose\` VARCHAR(255) DEFAULT NULL,
  \`checked_in_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`library_computer_usage_logs\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`station_id\` VARCHAR(32) NOT NULL,
  \`mbrid\` INT NOT NULL DEFAULT 0,
  \`barcode\` VARCHAR(64) NOT NULL,
  \`member_name\` VARCHAR(255) NOT NULL,
  \`degree\` VARCHAR(160) DEFAULT NULL,
  \`purpose\` VARCHAR(255) DEFAULT NULL,
  \`started_at\` DATETIME NOT NULL,
  \`ended_at\` DATETIME DEFAULT NULL,
  \`status\` ENUM('active','completed') NOT NULL DEFAULT 'active',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`system_usage_logs\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`activity\` VARCHAR(500) NOT NULL,
  \`user_name\` VARCHAR(120) NOT NULL,
  \`ip_address\` VARCHAR(64) DEFAULT NULL,
  \`category\` VARCHAR(64) NOT NULL DEFAULT 'system',
  \`logged_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`notification_delivery_logs\` (
  \`id\` VARCHAR(64) NOT NULL,
  \`template_id\` VARCHAR(64) DEFAULT NULL,
  \`template_title\` VARCHAR(255) NOT NULL,
  \`channel\` ENUM('LINE','Email') NOT NULL,
  \`recipient_name\` VARCHAR(255) NOT NULL,
  \`recipient_barcode\` VARCHAR(64) DEFAULT NULL,
  \`recipient_contact\` VARCHAR(255) DEFAULT NULL,
  \`book_title\` VARCHAR(500) DEFAULT NULL,
  \`status\` VARCHAR(64) NOT NULL,
  \`delivery_mode\` ENUM('live','preview') NOT NULL DEFAULT 'preview',
  \`sent_at\` DATETIME NOT NULL,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`catalog_damaged_books_notes\` (
  \`book_id\` VARCHAR(80) NOT NULL,
  \`note_text\` TEXT NOT NULL,
  \`updated_by\` VARCHAR(120) DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`book_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`opac_search_keyword_logs\` (
  \`id\` BIGINT NOT NULL AUTO_INCREMENT,
  \`keyword\` VARCHAR(255) NOT NULL,
  \`search_scope\` VARCHAR(32) NOT NULL DEFAULT 'all',
  \`result_count\` INT NOT NULL DEFAULT 0,
  \`searched_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`opac_bib_view_counts\` (
  \`book_id\` VARCHAR(80) NOT NULL,
  \`view_count\` INT NOT NULL DEFAULT 0,
  \`last_viewed_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`book_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`branch_accession_configs\` (
  \`branch_name\` VARCHAR(160) NOT NULL,
  \`prefix\` VARCHAR(32) DEFAULT '',
  \`digits\` INT NOT NULL DEFAULT 10,
  \`next_number\` VARCHAR(64) NOT NULL DEFAULT '0000000001',
  \`config_json\` TEXT DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`branch_name\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`recommended_books\` (
  \`book_id\` VARCHAR(80) NOT NULL,
  \`sort_order\` INT NOT NULL DEFAULT 0,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`book_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`member_notifications\` (
  \`id\` VARCHAR(120) NOT NULL,
  \`mbrid\` INT NOT NULL DEFAULT 0,
  \`type\` VARCHAR(48) NOT NULL DEFAULT 'info',
  \`severity\` VARCHAR(24) NOT NULL DEFAULT 'info',
  \`title\` VARCHAR(500) NOT NULL,
  \`message\` TEXT NOT NULL,
  \`book_id\` VARCHAR(80) DEFAULT NULL,
  \`book_title\` VARCHAR(500) DEFAULT NULL,
  \`is_read\` TINYINT(1) NOT NULL DEFAULT 0,
  \`is_dismissed\` TINYINT(1) NOT NULL DEFAULT 0,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_member_notifications_mbrid_created\` (\`mbrid\`, \`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`member_notification_states\` (
  \`mbrid\` INT NOT NULL,
  \`cleared_before_iso\` DATETIME DEFAULT NULL,
  \`read_ids_json\` LONGTEXT DEFAULT NULL,
  \`dismissed_ids_json\` LONGTEXT DEFAULT NULL,
  \`push_subscriptions_json\` LONGTEXT DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`mbrid\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`admin_notifications\` (
  \`id\` VARCHAR(120) NOT NULL,
  \`type\` VARCHAR(48) NOT NULL DEFAULT 'self_reserve',
  \`holdid\` INT DEFAULT NULL,
  \`bibid\` INT DEFAULT NULL,
  \`copyid\` INT DEFAULT NULL,
  \`mbrid\` INT DEFAULT NULL,
  \`member_name\` VARCHAR(255) DEFAULT NULL,
  \`member_barcode\` VARCHAR(64) DEFAULT NULL,
  \`member_class\` VARCHAR(120) DEFAULT NULL,
  \`book_id\` VARCHAR(80) DEFAULT NULL,
  \`book_title\` VARCHAR(500) DEFAULT NULL,
  \`book_barcode\` VARCHAR(64) DEFAULT NULL,
  \`call_number\` VARCHAR(120) DEFAULT NULL,
  \`storage_location\` VARCHAR(255) DEFAULT NULL,
  \`library_branch\` VARCHAR(160) DEFAULT NULL,
  \`book_status\` VARCHAR(64) DEFAULT NULL,
  \`is_on_shelf\` TINYINT(1) NOT NULL DEFAULT 0,
  \`reserved_at\` VARCHAR(64) DEFAULT NULL,
  \`expires_at\` VARCHAR(64) DEFAULT NULL,
  \`is_read\` TINYINT(1) NOT NULL DEFAULT 0,
  \`is_acknowledged\` TINYINT(1) NOT NULL DEFAULT 0,
  \`acknowledged_by\` VARCHAR(120) DEFAULT NULL,
  \`acknowledged_at\` DATETIME DEFAULT NULL,
  \`is_dismissed\` TINYINT(1) NOT NULL DEFAULT 0,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_admin_notifications_created\` (\`created_at\`),
  KEY \`idx_admin_notifications_holdid\` (\`holdid\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`admin_notification_states\` (
  \`id\` TINYINT NOT NULL DEFAULT 1,
  \`read_ids_json\` LONGTEXT DEFAULT NULL,
  \`acknowledged_hold_ids_json\` LONGTEXT DEFAULT NULL,
  \`dismissed_ids_json\` LONGTEXT DEFAULT NULL,
  \`dismissed_hold_ids_json\` LONGTEXT DEFAULT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`system_admin_audit_logs\` (
  \`id\` VARCHAR(80) NOT NULL,
  \`time_label\` VARCHAR(64) NOT NULL,
  \`actor\` VARCHAR(120) NOT NULL,
  \`action\` TEXT NOT NULL,
  \`module\` VARCHAR(120) NOT NULL DEFAULT 'งานดูแลระบบ',
  \`status\` VARCHAR(48) NOT NULL DEFAULT 'สำเร็จ',
  \`logged_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  KEY \`idx_sys_audit_logs_logged_at\` (\`logged_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`system_admin_configs\` (
  \`config_key\` VARCHAR(64) NOT NULL,
  \`config_value\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`config_key\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS \`marc21_records\` (
  \`id\` VARCHAR(80) NOT NULL,
  \`accession_no\` VARCHAR(64) DEFAULT NULL,
  \`isbn\` VARCHAR(64) DEFAULT NULL,
  \`title_245a\` TEXT NOT NULL,
  \`author_personal\` TEXT DEFAULT NULL,
  \`library_branch\` VARCHAR(160) DEFAULT NULL,
  \`resource_type\` VARCHAR(160) DEFAULT NULL,
  \`storage_location\` VARCHAR(160) DEFAULT NULL,
  \`status\` VARCHAR(64) DEFAULT 'พร้อมให้บริการ',
  \`marc_tags_json\` LONGTEXT DEFAULT NULL,
  \`payload_json\` LONGTEXT NOT NULL,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

COMMIT;
`;
}

/**
 * Syncs System Administration configuration to Supabase Cloud tables (when available)
 * so all settings and master lookup tables (collection_dm, material_type_dm, branch_dm, etc.)
 * are persisted on the database and linked across the entire system.
 */
export async function syncSystemAdminToSupabase(data: SystemAdminFullData): Promise<{ ok: boolean; syncedTables: string[]; errors?: Record<string, string> }> {
  const syncedTables: string[] = [];
  const tableErrors: Record<string, string> = {};

  // Always mirror System Administration data to MySQL (when MYSQL_* env vars are configured)
  let mysqlSynced = false;
  try {
    const mysqlRes = await fetch('/api/mysql/sync-system-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (mysqlRes.ok) {
      const mysqlJson = await mysqlRes.json();
      if (mysqlJson?.success && Array.isArray(mysqlJson.syncedTables)) {
        mysqlSynced = true;
        mysqlJson.syncedTables.forEach((t: string) => {
          if (!syncedTables.includes(`mysql:${t}`)) syncedTables.push(`mysql:${t}`);
        });
      }
    }
  } catch {}

  if (!supabase) {
    return {
      ok: mysqlSynced,
      syncedTables,
      errors: mysqlSynced ? undefined : { client: 'Supabase client unavailable' }
    };
  }

  const nowIso = new Date().toISOString();

  try {
    // 1. Upsert into system_admin_configs (excluding member_types until mbr_classify_dm succeeds cleanly)
    const configEntries = [
      { config_key: 'library_settings', config_value: data.librarySettings, updated_at: nowIso },
      { config_key: 'user_groups', config_value: data.userGroups, updated_at: nowIso },
      {
        config_key: 'system_users',
        config_value: Array.isArray(data.systemUsers)
          ? data.systemUsers.map((u: any) => {
              const { password: _omittedPwd, pwd: _omittedRawPwd, ...safeUser } = u || {};
              return safeUser;
            })
          : [],
        updated_at: nowIso
      },
      { config_key: 'grades_positions', config_value: data.gradesPositions, updated_at: nowIso },
      { config_key: 'holidays', config_value: data.holidays, updated_at: nowIso },
      { config_key: 'holiday_types', config_value: data.holidayTypes, updated_at: nowIso },
      ...(data.holidayTypeColors
        ? [{ config_key: 'holiday_type_colors', config_value: data.holidayTypeColors, updated_at: nowIso }]
        : []),
      { config_key: 'resource_types', config_value: data.resourceTypes, updated_at: nowIso },
      { config_key: 'storage_locations', config_value: data.storageLocations, updated_at: nowIso },
      { config_key: 'branches', config_value: data.branches, updated_at: nowIso },
      { config_key: 'barcode_config', config_value: data.barcodeConfig, updated_at: nowIso }
    ];
    const { error: cfgErr } = await supabase.from('system_admin_configs').upsert(configEntries, { onConflict: 'config_key' });
    if (!cfgErr) syncedTables.push('system_admin_configs');
    else {
      console.warn('[Supabase system_admin_configs Sync Warning]:', cfgErr.message || cfgErr);
      tableErrors.system_admin_configs = cfgErr.message || 'ไม่สามารถบันทึกลง system_admin_configs ได้';
    }

    // 1a. Sync system_admin_audit_logs into dedicated indexed table (additive upsert; falls back to JSON key if table not yet created)
    if (Array.isArray(data.auditLogs) && data.auditLogs.length > 0) {
      try {
        const auditRows = data.auditLogs
          .filter((l: any) => l && (l.id || l.action))
          .map((l: any, idx: number) => ({
            id: String(l.id || `log_${Date.now()}_${idx}`).slice(0, 80),
            time_label: String(l.time || l.time_label || '').slice(0, 64),
            actor: String(l.actor || 'system').slice(0, 120),
            action: String(l.action || ''),
            module: String(l.module || 'งานดูแลระบบ').slice(0, 120),
            status: String(l.status || 'สำเร็จ').slice(0, 48),
            logged_at: l.loggedAt || l.logged_at || nowIso
          }));
        const { error: auditErr } = await supabase
          .from('system_admin_audit_logs')
          .upsert(auditRows.slice(0, 500), { onConflict: 'id' });
        if (!auditErr) {
          syncedTables.push('system_admin_audit_logs');
        } else {
          await supabase
            .from('system_admin_configs')
            .upsert(
              [{ config_key: 'system_admin_audit_logs', config_value: data.auditLogs.slice(0, 500), updated_at: nowIso }],
              { onConflict: 'config_key' }
            );
        }
      } catch {
        // Non-fatal fallback
      }
    }

    // 1b. Sync settings & calendar tables when librarySettings / holidays are present
    if (data.librarySettings) {
      try {
        const s = data.librarySettings;
        const w = s.workingDays || {};
        const basePayload: Record<string, any> = {
          id: 1,
          library_name: s.libraryNameTh || 'IAB IQRA LIBRARY',
          library_name_en: s.libraryNameEn ?? '',
          institution_name: s.institutionName || 'สถาบันการศึกษาอิบนุอับบาส',
          library_address: s.address ?? '',
          library_image_url: s.headerLogoUrl ?? '',
          library_phone: s.phone ?? '',
          email_settings: s.email || s.centralEmail || '',
          font_normal: s.pdfFontFamily || 'Prompt',
          font_size: Number(s.pdfFontSize ?? 16),
          block_checkouts_when_fines_due: s.blockLoanWhenFined !== false ? 'Y' : 'N',
          hold_max_days: Number(s.maxReservationDays ?? 7),
          is_holiday: s.useHolidayForFine !== false ? 'Y' : 'N',
          borrow_use_holiday: s.useHolidayForReturnDate !== false ? 1 : 0,
          openmonday: w.monday !== false ? 'Y' : 'N',
          opentuesday: w.tuesday !== false ? 'Y' : 'N',
          openwednesday: w.wednesday !== false ? 'Y' : 'N',
          openthursday: w.thursday !== false ? 'Y' : 'N',
          openfriday: w.friday !== false ? 'Y' : 'N',
          opensaturday: w.saturday ? 'Y' : 'N',
          opensunday: w.sunday ? 'Y' : 'N',
          updated_at: nowIso
        };
        const { error: extErr } = await supabase
          .from('settings')
          .upsert(
            [{ ...basePayload, tax_id: s.taxId ?? '', line_id: s.lineId ?? '' }],
            { onConflict: 'id' }
          );
        if (extErr) {
          const { error: baseErr } = await supabase.from('settings').upsert([basePayload], { onConflict: 'id' });
          if (baseErr) {
            tableErrors.settings = baseErr.message || 'ไม่สามารถบันทึกลงตาราง settings ได้';
          } else {
            syncedTables.push('settings');
          }
        } else {
          syncedTables.push('settings');
        }
      } catch (err: any) {
        tableErrors.settings = err?.message || 'ไม่สามารถบันทึกลงตาราง settings ได้';
      }
    }

    if (Array.isArray(data.holidays)) {
      try {
        const calRows = data.holidays
          .map((h: any, idx: number) => {
            const rawDate = String(h?.date || '').trim();
            const m = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
            let adDate = '';
            if (m) {
              let y = parseInt(m[1], 10);
              if (y > 2400) y -= 543;
              adDate = `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
            }
            return {
              cldrid: idx + 1,
              create_dt: adDate,
              calendar_cd: String(h?.type || '').includes('พิเศษ') ? 2 : String(h?.type || '').includes('ปิด') ? 3 : 1,
              description: String(h?.name || '').trim(),
              skip_fine: h?.skipFine !== false,
              branch: String(h?.branch || 'ทุกสาขา').trim() || 'ทุกสาขา'
            };
          })
          .filter((r: any) => r.create_dt && r.description);
        await supabase.from('calendar').delete().gt('cldrid', calRows.length);
        if (calRows.length > 0) {
          await supabase.from('calendar').upsert(calRows, { onConflict: 'cldrid' });
        }
        syncedTables.push('calendar');
      } catch {}
    }

    // 2. Upsert collection_dm & categories (for Storage Locations across all pages)
    if (Array.isArray(data.storageLocations)) {
      const collectionPayload = data.storageLocations.map((loc, idx) => ({
        code: idx + 1,
        description: (loc.description || loc.name || `หมวด ${idx + 1}`).trim(),
        default_flg: idx === 0 ? 'Y' : 'N',
        days_due_back: Number(loc.loanDays ?? 5),
        daily_late_fee: Number(loc.finePerDay ?? 1.0),
        color1: loc.noColor ? null : loc.color1 || null,
        color2: loc.noColor || !loc.hasColor2 ? null : loc.color2 || null,
        has_color2: Boolean(!loc.noColor && loc.hasColor2),
        no_color: Boolean(loc.noColor),
        item_count: Number(loc.itemCount ?? 0),
        updated_at: nowIso
      }));

      await supabase.from('collection_dm').delete().gt('code', collectionPayload.length);
      if (collectionPayload.length > 0) {
        let { error: colErr } = await supabase.from('collection_dm').upsert(collectionPayload, { onConflict: 'code' });
        if (colErr && colErr.code === '23505') {
          await supabase.from('collection_dm').delete().gte('code', 1);
          const retry = await supabase.from('collection_dm').upsert(collectionPayload, { onConflict: 'code' });
          colErr = retry.error;
        }
        if (!colErr) syncedTables.push('collection_dm');
        else console.warn('[Supabase collection_dm Sync Warning]:', colErr.message || colErr);

        // Also sync to categories table so legacy queries to `categories` get the exact storage locations
        const catPayload = data.storageLocations.map((loc, idx) => ({
          id: loc.id || `cat_${idx + 1}`,
          name: (loc.description || loc.name || `หมวด ${idx + 1}`).trim(),
          description: `ยืมได้ ${loc.loanDays ?? 5} วัน | ค่าปรับ ${loc.finePerDay ?? 1} บาท/วัน`
        }));
        await supabase.from('categories').upsert(catPayload, { onConflict: 'id' });
      } else {
        syncedTables.push('collection_dm');
      }
    }

    // 3. Upsert material_type_dm (for Resource Types)
    if (Array.isArray(data.resourceTypes)) {
      const matPayload = data.resourceTypes.map((rt, idx) => {
        const desc = (rt.description || rt.name || `ประเภท ${idx + 1}`).trim();
        return {
          code: idx + 1,
          description: desc,
          default_flg: desc.includes('หนังสือทั่วไป') ? 'Y' : 'N',
          image_file: rt.imageFile || 'catalog.png',
          item_count: Number(rt.itemCount ?? 0),
          marc_fields: Array.isArray(rt.marcFields) ? rt.marcFields : [],
          updated_at: nowIso
        };
      });

      await supabase.from('material_type_dm').delete().gt('code', matPayload.length);
      if (matPayload.length > 0) {
        let { error: matErr } = await supabase.from('material_type_dm').upsert(matPayload, { onConflict: 'code' });
        if (matErr && matErr.code === '23505') {
          await supabase.from('material_type_dm').delete().gte('code', 1);
          const retry = await supabase.from('material_type_dm').upsert(matPayload, { onConflict: 'code' });
          matErr = retry.error;
        }
        if (!matErr) syncedTables.push('material_type_dm');
        else console.warn('[Supabase material_type_dm Sync Warning]:', matErr.message || matErr);
      } else {
        syncedTables.push('material_type_dm');
      }
    }

    // 4. Upsert branch_dm (using description field of branch_dm as primary branch name)
    if (Array.isArray(data.branches)) {
      const brDmPayload = data.branches.map((b, idx) => {
        const desc = (b.description || b.name || `สาขาที่ ${idx + 1}`).trim();
        return {
          code: idx + 1,
          branch_code: (b.branch_code || b.code || `BR-0${idx + 1}`).trim(),
          description: desc,
          default_flg: idx === 0 ? 'Y' : 'N',
          building: b.building || '',
          librarian: b.librarian || '',
          phone: b.phone || '',
          open_hours: b.openHours || '',
          status: b.status || 'เปิดให้บริการ',
          updated_at: nowIso
        };
      });

      await supabase.from('branch_dm').delete().gt('code', brDmPayload.length);
      if (brDmPayload.length > 0) {
        let { error: brDmErr } = await supabase.from('branch_dm').upsert(brDmPayload, { onConflict: 'code' });
        if (brDmErr && brDmErr.code === '23505') {
          await supabase.from('branch_dm').delete().gte('code', 1);
          const retry = await supabase.from('branch_dm').upsert(brDmPayload, { onConflict: 'code' });
          brDmErr = retry.error;
        }
        if (!brDmErr) syncedTables.push('branch_dm');
        else console.warn('[Supabase branch_dm Sync Warning]:', brDmErr.message || brDmErr);
      } else {
        syncedTables.push('branch_dm');
      }
    }

    // 5. Upsert staff_group (with stable grp_id & safe delete for removed groups)
    if (Array.isArray(data.userGroups)) {
      const { data: existingGrps } = await supabase.from('staff_group').select('grp_id');
      const usedGrpIds = new Set<number>();
      let nextGrpId = (existingGrps || []).reduce((m: number, r: any) => Math.max(m, Number(r.grp_id || 0)), 0);
      for (const g of data.userGroups) {
        const parsedId = Number(g.grp_id || (String(g.id || '').match(/^ug_(\d+)$/)?.[1] ?? 0));
        if (parsedId > 0 && !usedGrpIds.has(parsedId)) {
          usedGrpIds.add(parsedId);
          nextGrpId = Math.max(nextGrpId, parsedId);
        }
      }
      const grpPayload = data.userGroups.map((g, idx) => {
        const rawParsed = Number(g.grp_id || (String(g.id || '').match(/^ug_(\d+)$/)?.[1] ?? 0));
        let grpId = rawParsed;
        if (!(grpId > 0)) {
          nextGrpId += 1;
          grpId = nextGrpId;
        }
        const perms = normalizeMenuPermissions(g.permissions);
        const hasAdmin = perms.includes('งานดูแลระบบ');
        const hasCirc = perms.includes('ยืม-คืนหนังสือ');
        const hasMbr = perms.includes('จัดการสมาชิก');
        const hasCat = perms.includes('จัดการหนังสือ');
        const hasRep = perms.includes('รายงาน');
        return {
          grp_id: grpId,
          create_dt: g.create_dt || nowIso,
          last_change_dt: nowIso,
          last_change_userid: 1,
          group_code: String(g.code || `GRP-0${idx + 1}`).trim(),
          group_name: String(g.name || `กลุ่มผู้ใช้ ${idx + 1}`).trim(),
          suspended_flg: g.status === 'ใช้งานปกติ' ? 'N' : 'Y',
          admin_flg: hasAdmin ? 'Y' : 'N',
          circ_flg: hasCirc ? 'Y' : 'N',
          circ_mbr_flg: hasMbr ? 'Y' : 'N',
          catalog_flg: hasCat ? 'Y' : 'N',
          reports_flg: hasRep ? 'Y' : 'N',
          permissions: perms,
          description: String(g.description || '').trim()
        };
      });
      const keepGrpIds = new Set(grpPayload.map(p => p.grp_id));
      for (const ex of existingGrps || []) {
        if (!keepGrpIds.has(Number(ex.grp_id))) {
          await supabase.from('staff_group').delete().eq('grp_id', ex.grp_id);
        }
      }
      if (grpPayload.length > 0) {
        const { error: grpErr } = await supabase.from('staff_group').upsert(grpPayload, { onConflict: 'grp_id' });
        if (!grpErr) syncedTables.push('staff_group');
        else console.warn('[Supabase staff_group Sync Warning]:', grpErr.message || grpErr);
      } else {
        syncedTables.push('staff_group');
      }
    }

    // 6. Upsert staff (with stable userid & safe delete for removed staff)
    if (Array.isArray(data.systemUsers)) {
      const { data: existingStaff } = await supabase.from('staff').select('userid, pwd');
      const existingPwdMap = new Map<number, string>();
      let nextUserId = 0;
      for (const s of existingStaff || []) {
        const uid = Number(s.userid || 0);
        if (uid > 0) existingPwdMap.set(uid, s.pwd || '');
        if (uid > nextUserId) nextUserId = uid;
      }
      const staffPayload = data.systemUsers.map((u, idx) => {
        const rawParsed = Number(u.userid || (String(u.id || '').match(/^usr_(\d+)$/)?.[1] ?? 0));
        let userid = rawParsed;
        if (!(userid > 0)) {
          nextUserId += 1;
          userid = nextUserId;
        }
        const full = String(u.fullName || u.username || `ผู้ใช้งาน ${idx + 1}`).trim();
        const parts = full.split(/\s+/).filter(Boolean);
        const firstName = u.firstName !== undefined ? String(u.firstName).trim() : (parts[0] || full);
        const lastName = u.lastName !== undefined ? String(u.lastName).trim() : parts.slice(1).join(' ');
        const matchedGrp = Array.isArray(data.userGroups)
          ? data.userGroups.find((g: any) => g.name === u.groupName)
          : null;
        const resolvedGrpId = Number(
          matchedGrp?.grp_id ||
            (String(matchedGrp?.id || '').match(/^ug_(\d+)$/)?.[1] ?? 0) ||
            u.grp_id ||
            1
        );
        const grpPerms: string[] = Array.isArray(matchedGrp?.permissions) ? matchedGrp.permissions : [];
        const isSuspended = u.status && u.status !== 'ใช้งานปกติ';
        const pwdVal =
          u.password && String(u.password).trim()
            ? String(u.password).trim()
            : existingPwdMap.get(userid) || '!locked';
        return {
          userid,
          create_dt: u.create_dt || nowIso,
          last_change_dt: nowIso,
          last_change_userid: 1,
          username: String(u.username || `user${userid}`).trim(),
          pwd: pwdVal,
          first_name: firstName,
          last_name: lastName,
          suspended_flg: isSuspended ? 'Y' : 'N',
          admin_flg:
            grpPerms.includes('ตั้งค่าดูแลระบบ') ||
            grpPerms.includes('งานดูแลระบบ') ||
            String(u.groupName || '').includes('สูงสุด')
              ? 'Y'
              : 'N',
          circ_flg: 'Y',
          circ_mbr_flg: 'Y',
          catalog_flg: 'Y',
          reports_flg: 'Y',
          grp_id: resolvedGrpId,
          email: String(u.email || '').trim(),
          phone: String(u.phone || '').trim(),
          branch: String(u.branch || 'ทุกสาขา').trim(),
          group_name: String(u.groupName || '').trim()
        };
      });
      const keepUserIds = new Set(staffPayload.map(p => p.userid));
      for (const ex of existingStaff || []) {
        if (!keepUserIds.has(Number(ex.userid))) {
          await supabase.from('staff').delete().eq('userid', ex.userid);
        }
      }
      if (staffPayload.length > 0) {
        const { error: stErr } = await supabase.from('staff').upsert(staffPayload, { onConflict: 'userid' });
        if (!stErr) syncedTables.push('staff');
        else console.warn('[Supabase staff Sync Warning]:', stErr.message || stErr);
      } else {
        syncedTables.push('staff');
      }
    }

    // 7. Upsert mbr_classify_dm (preserving existing DB `code` PKs & deleting removed codes)
    if (Array.isArray(data.memberTypes)) {
      const { data: existingCls } = await supabase.from('mbr_classify_dm').select('code, member_code, description');
      let maxClsCode = (existingCls || []).reduce((m: number, r: any) => Math.max(m, Number(r.code || 0)), 0);
      for (const mt of data.memberTypes) {
        const parsedCode = Number(mt.dbCode || (String(mt.id || '').match(/^mt_(\d+)$/)?.[1] ?? 0));
        if (parsedCode > maxClsCode) maxClsCode = parsedCode;
      }
      const mbrPayload = data.memberTypes.map((mt, idx) => {
        const parsedCode = Number(mt.dbCode || (String(mt.id || '').match(/^mt_(\d+)$/)?.[1] ?? 0));
        let code = parsedCode;
        if (!(code > 0)) {
          maxClsCode += 1;
          code = maxClsCode;
        }
        const years = Number(mt.durationYears ?? (Math.round(Number(mt.durationDays || 1095) / 365) || 3));
        return {
          code,
          member_code: String(mt.code || `MEM-0${code}`).trim(),
          description: String(mt.name || `สมาชิก ${idx + 1}`).trim(),
          default_flg: idx === 0 ? 'Y' : 'N',
          max_fines: Number(mt.maxFine ?? 100),
          duration_years: years,
          duration_days: Number(mt.durationDays ?? years * 365),
          annual_fee: Number(mt.annualFee ?? 0),
          deposit_fee: Number(mt.depositFee ?? 0),
          card_renewal_fee: Number(mt.cardRenewalFee ?? 0),
          status: mt.status || 'ใช้งานปกติ',
          updated_at: nowIso
        };
      });

      // Check for duplicate member_code or description inside payload before touching DB
      const seenDescs = new Map<string, number>();
      const seenCodes = new Map<string, number>();
      const internalDupErrors: string[] = [];
      for (const row of mbrPayload) {
        const descKey = row.description.toLowerCase();
        const codeKey = row.member_code.toLowerCase();
        if (seenDescs.has(descKey)) {
          internalDupErrors.push(`ชื่อประเภทสมาชิก "${row.description}" ซ้ำกัน (รหัส ${row.member_code})`);
        } else {
          seenDescs.set(descKey, row.code);
        }
        if (seenCodes.has(codeKey)) {
          internalDupErrors.push(`รหัสประเภท "${row.member_code}" ซ้ำกัน`);
        } else {
          seenCodes.set(codeKey, row.code);
        }
      }

      const keepClsCodes = new Set(mbrPayload.map(p => p.code));
      const deleteErrors: string[] = [];
      for (const ex of existingCls || []) {
        if (!keepClsCodes.has(Number(ex.code))) {
          const { error: delErr } = await supabase.from('mbr_classify_dm').delete().eq('code', ex.code);
          if (delErr) {
            deleteErrors.push(delErr.message || `ไม่สามารถลบรหัส ${ex.code} ได้`);
          }
        }
      }

      if (deleteErrors.length > 0) {
        tableErrors.mbr_classify_dm = deleteErrors.join('; ');
      }

      if (mbrPayload.length > 0) {
        const { error: mbrErr } = await supabase.from('mbr_classify_dm').upsert(mbrPayload, { onConflict: 'code' });
        if (!mbrErr) {
          syncedTables.push('mbr_classify_dm');
          if (internalDupErrors.length === 0) {
            await supabase.from('system_admin_configs').upsert(
              [{ config_key: 'member_types', config_value: data.memberTypes, updated_at: nowIso }],
              { onConflict: 'config_key' }
            );
          }
        } else {
          console.warn('[Supabase mbr_classify_dm Sync Warning]:', mbrErr.message || mbrErr);
          // Row-by-row fallback so valid rows update even if one row hits unique constraint 23505
          const rowErrors: string[] = [];
          const swappedRows: any[] = [];
          for (const row of mbrPayload) {
            const { error: singleErr } = await supabase.from('mbr_classify_dm').upsert(row, { onConflict: 'code' });
            if (singleErr) {
              if (singleErr.code === '23505' && internalDupErrors.length === 0) {
                // Might be a swap between two existing codes; temporarily clear unique values on swapped row
                swappedRows.push(row);
              } else {
                rowErrors.push(
                  singleErr.code === '23505'
                    ? `ชื่อ "${row.description}" หรือรหัส "${row.member_code}" ซ้ำกับข้อมูลที่มีอยู่ใน mbr_classify_dm`
                    : singleErr.message || 'ไม่สามารถบันทึกข้อมูลลง mbr_classify_dm ได้'
                );
              }
            }
          }
          if (swappedRows.length > 0) {
            for (const row of swappedRows) {
              await supabase
                .from('mbr_classify_dm')
                .update({ description: `__tmp_${row.code}_${Date.now()}`, member_code: `__tmp_${row.code}_${Date.now()}` })
                .eq('code', row.code);
            }
            for (const row of swappedRows) {
              const { error: retryErr } = await supabase.from('mbr_classify_dm').upsert(row, { onConflict: 'code' });
              if (retryErr) {
                rowErrors.push(
                  retryErr.code === '23505'
                    ? `ชื่อ "${row.description}" หรือรหัส "${row.member_code}" ซ้ำกับข้อมูลที่มีอยู่ใน mbr_classify_dm`
                    : retryErr.message || 'ไม่สามารถบันทึกข้อมูลลง mbr_classify_dm ได้'
                );
              }
            }
          }
          if (rowErrors.length === 0 && !tableErrors.mbr_classify_dm) {
            syncedTables.push('mbr_classify_dm');
            await supabase.from('system_admin_configs').upsert(
              [{ config_key: 'member_types', config_value: data.memberTypes, updated_at: nowIso }],
              { onConflict: 'config_key' }
            );
          } else {
            tableErrors.mbr_classify_dm = Array.from(new Set([...(internalDupErrors.length ? internalDupErrors : []), ...rowErrors, ...(tableErrors.mbr_classify_dm ? [tableErrors.mbr_classify_dm] : [])])).join(' | ');
          }
        }
      } else if (!tableErrors.mbr_classify_dm) {
        syncedTables.push('mbr_classify_dm');
      }
    }

    // 8. Upsert mbr_degree_dm (preserving existing DB `code` PKs & deleting removed codes)
    if (Array.isArray(data.gradesPositions)) {
      const { data: existingDeg } = await supabase.from('mbr_degree_dm').select('code');
      let maxDegCode = (existingDeg || []).reduce((m: number, r: any) => Math.max(m, Number(r.code || 0)), 0);
      for (const gp of data.gradesPositions) {
        const parsedCode = Number(gp.dbCode || (String(gp.id || '').match(/^gp_(\d+)$/)?.[1] ?? 0));
        if (parsedCode > maxDegCode) maxDegCode = parsedCode;
      }
      const degPayload = data.gradesPositions.map((gp, idx) => {
        const parsedCode = Number(gp.dbCode || (String(gp.id || '').match(/^gp_(\d+)$/)?.[1] ?? 0));
        let code = parsedCode;
        if (!(code > 0)) {
          maxDegCode += 1;
          code = maxDegCode;
        }
        return {
          code,
          degree_code: String(gp.code || `GP-0${code}`).trim(),
          description: String(gp.name || `ระดับชั้น ${idx + 1}`).trim(),
          default_flg: idx === 0 ? 'Y' : 'N',
          mapped_member_type: String(gp.mappedMemberType || '').trim(),
          updated_at: nowIso
        };
      });
      const keepDegCodes = new Set(degPayload.map(p => p.code));
      for (const ex of existingDeg || []) {
        if (!keepDegCodes.has(Number(ex.code))) {
          await supabase.from('mbr_degree_dm').delete().eq('code', ex.code);
        }
      }
      if (degPayload.length > 0) {
        const { error: degErr } = await supabase.from('mbr_degree_dm').upsert(degPayload, { onConflict: 'code' });
        if (!degErr) syncedTables.push('mbr_degree_dm');
        else {
          console.warn('[Supabase mbr_degree_dm Sync Warning]:', degErr.message || degErr);
          tableErrors.mbr_degree_dm = degErr.message || 'ไม่สามารถบันทึกข้อมูลลง mbr_degree_dm ได้';
        }
      } else {
        syncedTables.push('mbr_degree_dm');
      }
    }

    // 9. Upsert checkout_privs (Composite PK: material_cd, classification)
    if (Array.isArray(data.privileges)) {
      const { data: existingPrivs } = await supabase.from('checkout_privs').select('material_cd, classification');
      const clsCodeByName = new Map<string, number>();
      for (const mt of data.memberTypes || []) {
        const name = String(mt.name || '').trim();
        const code = Number(mt.dbCode || (String(mt.id || '').match(/^mt_(\d+)$/)?.[1] ?? 0));
        if (name && code > 0) clsCodeByName.set(name, code);
      }
      const matCodeByName = new Map<string, number>();
      for (const rt of data.resourceTypes || []) {
        const name = String(rt.description || rt.name || '').trim();
        const code = Number(rt.material_cd || (String(rt.id || '').match(/^rt_(\d+)$/)?.[1] ?? 0));
        if (name && code > 0) matCodeByName.set(name, code);
      }

      let maxMatCd = (existingPrivs || []).reduce((m: number, r: any) => Math.max(m, Number(r.material_cd || 0)), 0);
      for (const rt of data.resourceTypes || []) {
        const c = Number(rt.material_cd || (String(rt.id || '').match(/^rt_(\d+)$/)?.[1] ?? 0));
        if (c > maxMatCd) maxMatCd = c;
      }

      const normalizedMatrix =
        Array.isArray(data.memberTypes) &&
        data.memberTypes.length > 0 &&
        Array.isArray(data.resourceTypes) &&
        data.resourceTypes.length > 0
          ? buildBorrowingPrivilegeMatrix(data.memberTypes, data.resourceTypes, data.privileges, data.storageLocations || [])
          : data.privileges;

      const seenPrivKeys = new Set<string>();
      const internalPrivErrors: string[] = [];
      const privPayload = normalizedMatrix.map((prv: any, idx: number) => {
        const mType = String(prv.memberType || '').trim();
        const rType = String(prv.resourceType || '').trim();

        let clsCode =
          mType === 'ทุกประเภทสมาชิก'
            ? 0
            : Number(
                prv.classification !== undefined && prv.classification !== null && Number(prv.classification) >= 0
                  ? prv.classification
                  : clsCodeByName.get(mType) ?? (idx + 1)
              );
        if (mType !== 'ทุกประเภทสมาชิก' && clsCodeByName.has(mType)) {
          clsCode = clsCodeByName.get(mType)!;
        }

        let matCd =
          rType === 'ทุกประเภททรัพยากร'
            ? 0
            : prv.material_cd !== undefined && prv.material_cd !== null && Number(prv.material_cd) >= 0
            ? Number(prv.material_cd)
            : matCodeByName.get(rType) ?? -1;
        if (rType !== 'ทุกประเภททรัพยากร' && matCodeByName.has(rType) && !(Number(prv.material_cd) > 0 && prv.material_cd !== undefined)) {
          matCd = matCodeByName.get(rType)!;
        }
        if (matCd < 0) {
          maxMatCd += 1;
          matCd = maxMatCd;
        }

        const key = `${matCd}:${clsCode}`;
        if (seenPrivKeys.has(key)) {
          internalPrivErrors.push(`สิทธิการยืมสำหรับ "${mType}" และ "${rType}" ซ้ำกัน`);
        } else {
          seenPrivKeys.add(key);
        }

        return {
          material_cd: matCd,
          classification: clsCode,
          member_type: mType || 'ทุกประเภทสมาชิก',
          resource_type: rType || 'ทุกประเภททรัพยากร',
          checkout_limit: Number(prv.maxBooks ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxBooks),
          renewal_limit: Number(prv.maxRenewals ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxRenewals),
          loan_days: Number(prv.loanDays ?? DEFAULT_BORROWING_PRIVILEGE_RULE.loanDays),
          fine_per_day: Number(prv.finePerDay ?? DEFAULT_BORROWING_PRIVILEGE_RULE.finePerDay),
          max_reservations: Number(prv.maxReservations ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxReservations)
        };
      });

      if (internalPrivErrors.length > 0) {
        tableErrors.checkout_privs = Array.from(new Set(internalPrivErrors)).join(' | ');
      } else {
        const keepPrivKeys = new Set(privPayload.map(p => `${p.material_cd}:${p.classification}`));
        const delErrors: string[] = [];
        for (const ex of existingPrivs || []) {
          const exKey = `${Number(ex.material_cd)}:${Number(ex.classification)}`;
          if (!keepPrivKeys.has(exKey)) {
            const { error: delErr } = await supabase
              .from('checkout_privs')
              .delete()
              .eq('material_cd', ex.material_cd)
              .eq('classification', ex.classification);
            if (delErr) delErrors.push(delErr.message || 'ไม่สามารถลบข้อมูลเดิมใน checkout_privs ได้');
          }
        }
        if (delErrors.length > 0) {
          tableErrors.checkout_privs = delErrors.join('; ');
        } else if (privPayload.length > 0) {
          const { error: privErr } = await supabase
            .from('checkout_privs')
            .upsert(privPayload, { onConflict: 'material_cd,classification' });
          if (!privErr) {
            syncedTables.push('checkout_privs');
            await supabase.from('system_admin_configs').upsert(
              [{ config_key: 'privileges', config_value: normalizedMatrix, updated_at: nowIso }],
              { onConflict: 'config_key' }
            );
          } else {
            console.warn('[Supabase checkout_privs Sync Warning]:', privErr.message || privErr);
            tableErrors.checkout_privs = privErr.message || 'ไม่สามารถบันทึกข้อมูลลง checkout_privs ได้';
          }
        } else {
          syncedTables.push('checkout_privs');
          await supabase.from('system_admin_configs').upsert(
            [{ config_key: 'privileges', config_value: [], updated_at: nowIso }],
            { onConflict: 'config_key' }
          );
        }
      }
    }

    // 10. Best-effort sync settings_sbs (barcode / accession defaults)
    if (data.barcodeConfig && typeof data.barcodeConfig === 'object') {
      try {
        const bc = data.barcodeConfig;
        const sbsRows = [
          { fld_id: 'accession_digits', fld_value: String(bc.accessionDigits ?? 10) },
          { fld_id: 'accession_prefix', fld_value: String(bc.prefix ?? '') },
          { fld_id: 'next_accession_number', fld_value: String(bc.nextAccessionNumber ?? '0000003200') },
          { fld_id: 'barcode_symbology', fld_value: String(bc.barcodeSymbology ?? 'Code 128 (ISO/IEC 15417)') },
          { fld_id: 'spine_label_format', fld_value: String(bc.spineLabelFormat ?? 'DDC (082 $a) + เลขผู้แต่งไทย (082 $b) + ปีพิมพ์/เล่ม + ฉบับที่') },
        ];
        const { error: sbsErr } = await supabase.from('settings_sbs').upsert(sbsRows, { onConflict: 'fld_id' });
        if (!sbsErr) syncedTables.push('settings_sbs');
      } catch {}
    }

    // 11. Best-effort sync calendar_dm (holiday types)
    if (Array.isArray(data.holidayTypes)) {
      try {
        const calDmRows = data.holidayTypes
          .map((ht: any, idx: number) => {
            const label = typeof ht === 'string' ? ht : String(ht?.name || ht?.description || '');
            return {
              code: idx + 1,
              description: label.trim() || `ประเภทวันหยุด ${idx + 1}`,
              default_flg: idx === 0 ? 'Y' : 'N',
            };
          })
          .filter((r) => Boolean(r.description));
        await supabase.from('calendar_dm').delete().gt('code', calDmRows.length);
        if (calDmRows.length > 0) {
          const { error: calDmErr } = await supabase.from('calendar_dm').upsert(calDmRows, { onConflict: 'code' });
          if (!calDmErr) syncedTables.push('calendar_dm');
        } else {
          syncedTables.push('calendar_dm');
        }
      } catch {}
    }

    return { ok: Object.keys(tableErrors).length === 0, syncedTables, errors: tableErrors };
  } catch (err: any) {
    console.warn('syncSystemAdminToSupabase note:', err);
    return { ok: false, syncedTables, errors: { ...tableErrors, unexpected: err?.message || String(err) } };
  }
}

export interface BiblioStatusItem {
  code: string;
  description: string;
  default_flg: string;
}

export const DEFAULT_BIBLIO_STATUSES: BiblioStatusItem[] = [
  { code: 'in', description: 'อยู่บนชั้น', default_flg: 'Y' },
  { code: 'out', description: 'ถูกยืมออก', default_flg: 'N' },
  { code: 'mnd', description: 'ชำรุด รอซ่อมแซม', default_flg: 'N' },
  { code: 'dis', description: 'อยู่บนชั้นจัดแสดง', default_flg: 'N' },
  { code: 'hld', description: 'ถูกจอง', default_flg: 'N' },
  { code: 'lst', description: 'สูญหาย', default_flg: 'N' },
  { code: 'ln', description: 'จุดพักหนังสือ (รอขึ้นชั้น)', default_flg: 'N' },
  { code: 'ord', description: 'อยู่ระหว่างติดแถบ QR ใหม่', default_flg: 'N' },
  { code: 'crt', description: 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ', default_flg: 'N' }
];

export function isCheckedOutStatus(status: string | null | undefined, statuses: BiblioStatusItem[] = []): boolean {
  const s = String(status || '').trim();
  if (!s) return false;
  if (s === 'ถูกยืมออก' || s === 'ถูกยืม' || s === 'ถูกยืมแล้ว') return true;
  const outRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'out');
  if (outRow && String(outRow.description || '').trim() === s) return true;
  return false;
}

export function getDefaultBiblioStatus(statuses: BiblioStatusItem[] = []): string {
  const def = statuses.find(st => String(st.default_flg || '').trim().toUpperCase() === 'Y');
  if (def && def.description.trim()) return def.description.trim();
  const inRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'in');
  if (inRow && inRow.description.trim()) return inRow.description.trim();
  return statuses[0]?.description?.trim() || 'อยู่บนชั้น';
}

export function getReturnCartBiblioStatus(statuses: BiblioStatusItem[] = []): string {
  const crtRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'crt');
  if (crtRow && crtRow.description.trim()) return crtRow.description.trim();
  return 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ';
}

export function resolveBiblioStatusDescription(
  statusOrCode: string | null | undefined,
  statuses: BiblioStatusItem[] = DEFAULT_BIBLIO_STATUSES
): string {
  const raw = String(statusOrCode || '').trim();
  const list = Array.isArray(statuses) && statuses.length > 0 ? statuses : DEFAULT_BIBLIO_STATUSES;
  if (!raw) return getDefaultBiblioStatus(list);

  const lower = raw.toLowerCase();
  const byCode = list.find(st => String(st.code || '').trim().toLowerCase() === lower);
  if (byCode && byCode.description.trim()) return byCode.description.trim();

  const byDesc = list.find(st => String(st.description || '').trim() === raw);
  if (byDesc && byDesc.description.trim()) return byDesc.description.trim();

  if (lower === 'rnw') {
    const outRow = list.find(st => String(st.code || '').trim().toLowerCase() === 'out');
    return outRow?.description?.trim() ? `ยืมต่อ (${outRow.description.trim()})` : 'ยืมต่อ';
  }
  if (raw === 'ถูกยืม' || raw === 'ถูกยืมแล้ว' || raw === 'ถูกยืมออก') {
    const outRow = list.find(st => String(st.code || '').trim().toLowerCase() === 'out');
    return outRow?.description?.trim() || 'ถูกยืมออก';
  }
  if (raw === 'พร้อมให้บริการ') {
    const hasExactReady = list.some(st => String(st.description || '').trim() === 'พร้อมให้บริการ');
    return hasExactReady ? 'พร้อมให้บริการ' : getDefaultBiblioStatus(list);
  }
  return raw;
}

export function isAvailableBiblioStatus(
  statusOrCode: string | null | undefined,
  statuses: BiblioStatusItem[] = DEFAULT_BIBLIO_STATUSES
): boolean {
  const resolved = resolveBiblioStatusDescription(statusOrCode, statuses);
  const def = getDefaultBiblioStatus(statuses);
  return resolved === def || resolved === 'พร้อมให้บริการ' || resolved === 'อยู่บนชั้น';
}

export async function fetchBiblioStatusesFromDatabase(): Promise<BiblioStatusItem[]> {
  try {
    if (supabase) {
      const { data, error } = await supabase
        .from('biblio_status_dm')
        .select('code, description, default_flg');
      if (!error && Array.isArray(data) && data.length > 0) {
        const cleaned = data
          .map((row: any) => ({
            code: String(row.code || '').trim(),
            description: String(row.description || '').trim(),
            default_flg: String(row.default_flg || 'N').trim().toUpperCase()
          }))
          .filter((row: BiblioStatusItem) => row.description !== '');
        if (cleaned.length > 0) {
          cleaned.sort((a, b) => {
            if (a.default_flg === 'Y' && b.default_flg !== 'Y') return -1;
            if (b.default_flg === 'Y' && a.default_flg !== 'Y') return 1;
            return 0;
          });
          return cleaned;
        }
      }
    }
  } catch (err) {
    console.warn('fetchBiblioStatusesFromDatabase Supabase note:', err);
  }

  try {
    const resp = await fetch('/api/biblio-statuses');
    if (resp.ok) {
      const json = await resp.json();
      if (json.success && Array.isArray(json.statuses) && json.statuses.length > 0) {
        return json.statuses;
      }
    }
  } catch {}

  return DEFAULT_BIBLIO_STATUSES;
}

/**
 * Fetches master lookup tables directly from the database:
 * - branch_dm (reading the `description` field as the official branch name, e.g. สาขาห้องสมุดอิกเราะอฺ)
 * - collection_dm (reading `description` as storage location name)
 * - material_type_dm (reading `description` as resource type name)
 * - biblio_status_dm (reading `code`, `description`, `default_flg` as item copy statuses)
 */
export async function fetchMasterTablesFromDatabase(): Promise<{
  branches?: any[];
  storageLocations?: any[];
  resourceTypes?: any[];
  biblioStatuses?: BiblioStatusItem[];
  userGroups?: any[];
  systemUsers?: any[];
  memberTypes?: any[];
  gradesPositions?: any[];
  privileges?: any[];
  librarySettings?: any;
  holidays?: any[];
  holidayTypes?: string[];
  holidayTypeColors?: Record<string, string>;
  barcodeConfig?: any;
  auditLogs?: any[];
}> {
  if (!supabase) return {};
  const result: {
    branches?: any[];
    storageLocations?: any[];
    resourceTypes?: any[];
    biblioStatuses?: BiblioStatusItem[];
    userGroups?: any[];
    systemUsers?: any[];
    memberTypes?: any[];
    gradesPositions?: any[];
    privileges?: any[];
    librarySettings?: any;
    holidays?: any[];
    holidayTypes?: string[];
    holidayTypeColors?: Record<string, string>;
    barcodeConfig?: any;
    auditLogs?: any[];
  } = {};

  try {
    // 1. Query branch_dm (using `description` field as primary branch name)
    const { data: branchDmRows, error: brErr } = await supabase
      .from('branch_dm')
      .select('*')
      .order('code', { ascending: true });

    if (!brErr && Array.isArray(branchDmRows) && branchDmRows.length > 0) {
      result.branches = branchDmRows.map((row: any, idx: number) => {
        const desc = String(row.description || row.name || '').trim();
        return {
          id: `br_${row.code ?? idx + 1}`,
          code: row.branch_code || `BR-0${row.code ?? idx + 1}`,
          branch_code: row.branch_code || `BR-0${row.code ?? idx + 1}`,
          branch_cd: row.code ?? idx + 1,
          description: desc,
          name: desc,
          building: row.building || 'อาคารศูนย์การเรียนรู้',
          librarian: row.librarian || 'เจ้าหน้าที่ประจำสาขา',
          phone: row.phone || '02-529-1919',
          openHours: row.open_hours || 'จันทร์ - ศุกร์ 08:00 - 16:30 น.',
          status: row.status || 'เปิดให้บริการ'
        };
      });
    }

    // 2. Query collection_dm (using `description` field as storage location name)
    const { data: colDmRows, error: colErr } = await supabase
      .from('collection_dm')
      .select('*')
      .order('code', { ascending: true });

    if (!colErr && Array.isArray(colDmRows) && colDmRows.length > 0) {
      result.storageLocations = colDmRows.map((row: any, idx: number) => {
        const desc = String(row.description || '').trim();
        return {
          id: `loc_${row.code ?? idx + 1}`,
          collection_cd: row.code ?? idx + 1,
          description: desc,
          name: desc,
          loanDays: Number(row.days_due_back ?? 5),
          finePerDay: Number(row.daily_late_fee ?? 1.0),
          color1: row.color1 || '',
          hasColor2: Boolean(row.has_color2 || (row.color2 && row.color2 !== '#ffffff')),
          color2: row.color2 || '#ffffff',
          noColor: Boolean(row.no_color || !row.color1),
          itemCount: Number(row.item_count ?? 0)
        };
      });
    }

    // 3. Query material_type_dm (using `description` field as resource type name)
    const { data: matDmRows, error: matErr } = await supabase
      .from('material_type_dm')
      .select('*')
      .order('code', { ascending: true });

    if (!matErr && Array.isArray(matDmRows) && matDmRows.length > 0) {
      result.resourceTypes = matDmRows.map((row: any, idx: number) => {
        const desc = String(row.description || '').trim();
        return {
          id: `rt_${row.code ?? idx + 1}`,
          material_cd: row.code ?? idx + 1,
          description: desc,
          name: desc,
          imageFile: row.image_file || 'catalog.png',
          iconType: row.image_file === 'shim.gif' ? 'none' : row.image_file === 'book.gif' ? 'book' : row.image_file === 'catalog.png' ? 'catalog' : 'color',
          itemCount: Number(row.item_count ?? 0),
          marcFields: Array.isArray(row.marc_fields) ? row.marc_fields : ['008', '020', '040', '082', '100', '245', '250', '260', '300', '500', '650', '700']
        };
      });
    }

    // 4. Query biblio_status_dm
    const { data: statusDmRows, error: stErr } = await supabase
      .from('biblio_status_dm')
      .select('code, description, default_flg');
    if (!stErr && Array.isArray(statusDmRows) && statusDmRows.length > 0) {
      const cleaned = statusDmRows
        .map((row: any) => ({
          code: String(row.code || '').trim(),
          description: String(row.description || '').trim(),
          default_flg: String(row.default_flg || 'N').trim().toUpperCase()
        }))
        .filter((row: BiblioStatusItem) => row.description !== '');
      cleaned.sort((a, b) => {
        if (a.default_flg === 'Y' && b.default_flg !== 'Y') return -1;
        if (b.default_flg === 'Y' && a.default_flg !== 'Y') return 1;
        return 0;
      });
      result.biblioStatuses = cleaned;
    }

    // 5. Query staff_group -> userGroups, staff, mbr_classify_dm, mbr_degree_dm, checkout_privs, member
    const [grpRes, staffRes, clsRes, degRes, privRes, memClassRes] = await Promise.all([
      supabase.from('staff_group').select('*').order('grp_id', { ascending: true }),
      supabase.from('staff').select('*').order('userid', { ascending: true }),
      supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true }),
      supabase.from('mbr_degree_dm').select('*').order('code', { ascending: true }),
      supabase.from('checkout_privs').select('*').order('classification', { ascending: true }).order('material_cd', { ascending: true }),
      supabase.from('member').select('class, classification')
    ]);

    const staffRows = !staffRes.error && Array.isArray(staffRes.data) ? staffRes.data : [];
    const staffCountByGrpId = new Map<number, number>();
    const staffCountByGrpName = new Map<string, number>();
    for (const s of staffRows) {
      const gid = Number(s.grp_id || 0);
      if (gid > 0) staffCountByGrpId.set(gid, (staffCountByGrpId.get(gid) || 0) + 1);
      const gname = String(s.group_name || '').trim();
      if (gname) staffCountByGrpName.set(gname, (staffCountByGrpName.get(gname) || 0) + 1);
    }

    if (!grpRes.error && Array.isArray(grpRes.data) && grpRes.data.length > 0) {
      result.userGroups = grpRes.data.map((row: any, idx: number) => {
        const grpId = Number(row.grp_id ?? idx + 1);
        const gName = String(row.group_name || '').trim();
        const perms = normalizeMenuPermissions(row.permissions, {
          admin_flg: row.admin_flg,
          circ_flg: row.circ_flg,
          circ_mbr_flg: row.circ_mbr_flg,
          catalog_flg: row.catalog_flg,
          reports_flg: row.reports_flg
        });
        return {
          id: `ug_${grpId}`,
          grp_id: grpId,
          code: String(row.group_code || `GRP-0${grpId}`).trim(),
          name: gName || `กลุ่มผู้ใช้ ${grpId}`,
          memberCount: staffCountByGrpName.get(gName) ?? staffCountByGrpId.get(grpId) ?? 0,
          permissions: perms,
          status: row.suspended_flg === 'Y' ? 'ระงับชั่วคราว' : 'ใช้งานปกติ',
          description: String(row.description || '').trim(),
          create_dt: row.create_dt
        };
      });
    }

    if (!staffRes.error && Array.isArray(staffRes.data) && staffRes.data.length > 0) {
      const grpNameMap = new Map<number, string>();
      for (const g of result.userGroups || []) {
        grpNameMap.set(Number(g.grp_id), g.name);
      }
      result.systemUsers = staffRes.data.map((row: any, idx: number) => {
        const uid = Number(row.userid ?? idx + 1);
        const firstName = String(row.first_name || '').trim();
        const lastName = String(row.last_name || '').trim();
        const fullName = `${firstName} ${lastName}`.trim() || String(row.username || '');
        const lastDt = row.last_change_dt
          ? new Date(row.last_change_dt).toLocaleString('th-TH', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit'
            })
          : '-';
        let editHist: any[] = [];
        if (Array.isArray(row.edit_history)) {
          editHist = row.edit_history;
        } else if (typeof row.edit_history === 'string' && row.edit_history.trim()) {
          try {
            const parsed = JSON.parse(row.edit_history);
            if (Array.isArray(parsed)) editHist = parsed;
          } catch {}
        }
        const latestPwdEntry = editHist.find((h: any) =>
          String(h?.action || '').includes('รหัสผ่าน')
        );
        const passwordUpdatedAt = latestPwdEntry?.at ? String(latestPwdEntry.at) : '';
        const lastPasswordReset = passwordUpdatedAt
          ? new Date(passwordUpdatedAt).toLocaleDateString('th-TH')
          : '';
        return {
          id: `usr_${uid}`,
          userid: uid,
          username: String(row.username || '').trim(),
          firstName,
          lastName,
          fullName,
          email: String(row.email || '').trim(),
          phone: String(row.phone || '').trim(),
          address: String(row.address || '').trim(),
          avatarUrl: String(row.avatar_url || '').trim(),
          grp_id: Number(row.grp_id || 1),
          groupName: String(row.group_name || grpNameMap.get(Number(row.grp_id || 1)) || '').trim(),
          branch: String(row.branch || 'ทุกสาขา').trim(),
          lastLogin: lastDt,
          ...(lastPasswordReset ? { lastPasswordReset, passwordUpdatedAt } : {}),
          status: row.suspended_flg === 'Y' ? 'ระงับชั่วคราว' : 'ใช้งานปกติ',
          create_dt: row.create_dt
        };
      });
    }

    // Count members per class/classification from member table
    // Link: member.class <-> mbr_classify_dm.description, and member.classification <-> mbr_classify_dm.code
    const memRows = !memClassRes.error && Array.isArray(memClassRes.data) ? memClassRes.data : [];
    const countByClassDesc = new Map<string, number>();
    const countBlankByClassCode = new Map<number, number>();
    for (const m of memRows) {
      const clsDesc = String(m.class || '').trim();
      const clsCode = Number(m.classification || 0);
      if (clsDesc) {
        countByClassDesc.set(clsDesc, (countByClassDesc.get(clsDesc) || 0) + 1);
      } else if (clsCode > 0) {
        countBlankByClassCode.set(clsCode, (countBlankByClassCode.get(clsCode) || 0) + 1);
      }
    }

    if (!clsRes.error && Array.isArray(clsRes.data) && clsRes.data.length > 0) {
      result.memberTypes = clsRes.data.map((row: any, idx: number) => {
        const dbCode = Number(row.code ?? idx + 1);
        const desc = String(row.description || '').trim();
        const durDays = Number(row.duration_days ?? 1095);
        const durYears = Number(row.duration_years ?? (Math.round(durDays / 365) || 3));
        const liveCount = (countByClassDesc.get(desc) || 0) + (countBlankByClassCode.get(dbCode) || 0);
        return {
          id: `mt_${dbCode}`,
          dbCode,
          code: String(row.member_code || String(dbCode)).trim(),
          name: desc || `ประเภท ${dbCode}`,
          durationYears: durYears,
          durationDays: durDays,
          maxFine: Number(row.max_fines ?? 100),
          annualFee: Number(row.annual_fee ?? 0),
          depositFee: Number(row.deposit_fee ?? 0),
          cardRenewalFee: Number(row.card_renewal_fee ?? 0),
          memberCount: liveCount,
          status: row.status || 'ใช้งานปกติ'
        };
      });
    }

    if (!degRes.error && Array.isArray(degRes.data) && degRes.data.length > 0) {
      result.gradesPositions = degRes.data.map((row: any, idx: number) => {
        const dbCode = Number(row.code ?? idx + 1);
        return {
          id: `gp_${dbCode}`,
          dbCode,
          code: String(row.degree_code || String(dbCode)).trim(),
          name: String(row.description || '').trim(),
          mappedMemberType: String(row.mapped_member_type || '').trim()
        };
      });
    }

    if (!privRes.error && Array.isArray(privRes.data)) {
      const clsDescByCode = new Map<number, string>();
      for (const c of clsRes.data || []) {
        clsDescByCode.set(Number(c.code), String(c.description || '').trim());
      }
      const matDescByCode = new Map<number, string>();
      for (const r of result.resourceTypes || []) {
        matDescByCode.set(Number(r.material_cd), String(r.description || r.name || '').trim());
      }
      const rawExistingPrivs = privRes.data.map((row: any) => {
        const matCd = Number(row.material_cd ?? 0);
        const clsCd = Number(row.classification ?? 0);
        const fallbackMember = clsCd === 0 ? 'ทุกประเภทสมาชิก' : clsDescByCode.get(clsCd) || `ประเภท ${clsCd}`;
        const fallbackResource = matCd === 0 ? 'ทุกประเภททรัพยากร' : matDescByCode.get(matCd) || `ทรัพยากร ${matCd}`;
        return {
          id: `prv_${matCd}_${clsCd}`,
          material_cd: matCd,
          classification: clsCd,
          memberType: String(row.member_type || fallbackMember).trim(),
          resourceType: String(row.resource_type || fallbackResource).trim(),
          maxBooks: Number(row.checkout_limit ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxBooks),
          loanDays: Number(row.loan_days ?? DEFAULT_BORROWING_PRIVILEGE_RULE.loanDays),
          finePerDay: Number(row.fine_per_day ?? DEFAULT_BORROWING_PRIVILEGE_RULE.finePerDay),
          maxRenewals: Number(row.renewal_limit ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxRenewals),
          maxReservations: Number(row.max_reservations ?? DEFAULT_BORROWING_PRIVILEGE_RULE.maxReservations)
        };
      });

      if (
        result.memberTypes &&
        result.memberTypes.length > 0 &&
        result.resourceTypes &&
        result.resourceTypes.length > 0
      ) {
        const fullMatrix = buildBorrowingPrivilegeMatrix(
          result.memberTypes,
          result.resourceTypes,
          rawExistingPrivs,
          result.storageLocations || []
        );
        result.privileges = fullMatrix;

        // Auto-sync missing combinations, label updates, or removed member/resource pairs to checkout_privs
        const dbRowByKey = new Map<string, any>();
        for (const r of privRes.data) {
          dbRowByKey.set(`${Number(r.material_cd)}:${Number(r.classification)}`, r);
        }
        const matrixKeys = new Set(fullMatrix.map(p => `${p.material_cd}:${p.classification}`));
        const toUpsert = fullMatrix
          .filter(p => {
            const dbRow = dbRowByKey.get(`${p.material_cd}:${p.classification}`);
            if (!dbRow) return true;
            return (
              String(dbRow.member_type || '').trim() !== p.memberType ||
              String(dbRow.resource_type || '').trim() !== p.resourceType
            );
          })
          .map(p => ({
            material_cd: p.material_cd,
            classification: p.classification,
            member_type: p.memberType,
            resource_type: p.resourceType,
            checkout_limit: p.maxBooks,
            renewal_limit: p.maxRenewals,
            loan_days: p.loanDays,
            fine_per_day: p.finePerDay,
            max_reservations: p.maxReservations
          }));
        const staleRows = privRes.data.filter(
          (r: any) => !matrixKeys.has(`${Number(r.material_cd)}:${Number(r.classification)}`)
        );

        if (toUpsert.length > 0) {
          await supabase
            .from('checkout_privs')
            .upsert(toUpsert, { onConflict: 'material_cd,classification' });
        }
        for (const st of staleRows) {
          await supabase
            .from('checkout_privs')
            .delete()
            .eq('material_cd', st.material_cd)
            .eq('classification', st.classification);
        }
        if (toUpsert.length > 0 || staleRows.length > 0) {
          await supabase.from('system_admin_configs').upsert(
            [{ config_key: 'privileges', config_value: fullMatrix, updated_at: new Date().toISOString() }],
            { onConflict: 'config_key' }
          );
        }
      } else {
        result.privileges = rawExistingPrivs;
      }
    }

    // 6. Hydrate JSON System Admin configs + normalized fallbacks (library_settings, holidays, holiday_types, barcode_config, audit_logs)
    const [sysCfgRes, settingsRowRes, calRes, calDmRes, sbsRes, auditTableRes] = await Promise.all([
      supabase
        .from('system_admin_configs')
        .select('config_key, config_value')
        .in('config_key', ['library_settings', 'holidays', 'holiday_types', 'holiday_type_colors', 'barcode_config', 'system_admin_audit_logs']),
      supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('calendar').select('*').order('cldrid', { ascending: true }),
      supabase.from('calendar_dm').select('*').order('code', { ascending: true }),
      supabase.from('settings_sbs').select('fld_id, fld_value'),
      supabase
        .from('system_admin_audit_logs')
        .select('id, time_label, actor, action, module, status, logged_at')
        .order('logged_at', { ascending: false })
        .limit(500)
    ]);

    const cfgMap = new Map<string, any>();
    if (!sysCfgRes.error && Array.isArray(sysCfgRes.data)) {
      for (const row of sysCfgRes.data) {
        if (row?.config_key && row.config_value !== undefined && row.config_value !== null) {
          cfgMap.set(String(row.config_key), row.config_value);
        }
      }
    }

    if (cfgMap.has('library_settings') && typeof cfgMap.get('library_settings') === 'object') {
      result.librarySettings = cfgMap.get('library_settings');
    } else if (!settingsRowRes.error && settingsRowRes.data) {
      const s = settingsRowRes.data as any;
      result.librarySettings = {
        libraryNameTh: s.library_name || 'IAB IQRA LIBRARY',
        libraryNameEn: s.library_name_en || '',
        institutionName: s.institution_name || 'สถาบันการศึกษาอิบนุอับบาส',
        address: s.library_address || '',
        headerLogoUrl: s.library_image_url || '',
        phone: s.library_phone || '',
        email: s.email_settings || '',
        taxId: s.tax_id || '',
        lineId: s.line_id || '',
        pdfFontFamily: s.font_normal || 'Prompt',
        pdfFontSize: Number(s.font_size ?? 16),
        blockLoanWhenFined: s.block_checkouts_when_fines_due !== 'N',
        maxReservationDays: Number(s.hold_max_days ?? 7),
        useHolidayForFine: s.is_holiday !== 'N',
        useHolidayForReturnDate: Number(s.borrow_use_holiday ?? 1) !== 0,
        workingDays: {
          monday: s.openmonday !== 'N',
          tuesday: s.opentuesday !== 'N',
          wednesday: s.openwednesday !== 'N',
          thursday: s.openthursday !== 'N',
          friday: s.openfriday !== 'N',
          saturday: s.opensaturday === 'Y',
          sunday: s.opensunday === 'Y',
        }
      };
    }

    if (Array.isArray(cfgMap.get('holidays'))) {
      result.holidays = cfgMap.get('holidays');
    } else if (!calRes.error && Array.isArray(calRes.data) && calRes.data.length > 0) {
      result.holidays = calRes.data.map((row: any, idx: number) => {
        const dt = String(row.create_dt || '').trim();
        const m = dt.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const beDate = m
          ? `${parseInt(m[1], 10) < 2400 ? parseInt(m[1], 10) + 543 : parseInt(m[1], 10)}-${m[2]}-${m[3]}`
          : dt;
        const typeCd = Number(row.calendar_cd ?? 1);
        return {
          id: `hol_db_${row.cldrid ?? idx + 1}`,
          date: beDate,
          name: String(row.description || '').trim(),
          type: typeCd === 2 ? 'วันหยุดพิเศษ' : typeCd === 3 ? 'วันปิดทำการประจำสัปดาห์' : 'วันหยุดราชการ',
          skipFine: row.skip_fine !== false,
          branch: String(row.branch || 'ทุกสาขา').trim() || 'ทุกสาขา',
        };
      });
    }

    if (Array.isArray(cfgMap.get('holiday_types')) && cfgMap.get('holiday_types').length > 0) {
      result.holidayTypes = cfgMap.get('holiday_types')
        .map((ht: any) => (typeof ht === 'string' ? ht.trim() : String(ht?.name || ht?.description || '').trim()))
        .filter(Boolean);
    } else if (!calDmRes.error && Array.isArray(calDmRes.data) && calDmRes.data.length > 0) {
      const dmTypes = calDmRes.data
        .map((row: any) => String(row.description || '').trim())
        .filter((d: string) => Boolean(d) && !/^ประเภทวันหยุด \d+$/.test(d));
      if (dmTypes.length > 0) {
        result.holidayTypes = dmTypes;
      }
    }

    if (cfgMap.has('holiday_type_colors') && cfgMap.get('holiday_type_colors') && typeof cfgMap.get('holiday_type_colors') === 'object') {
      result.holidayTypeColors = cfgMap.get('holiday_type_colors');
    }

    if (cfgMap.has('barcode_config') && typeof cfgMap.get('barcode_config') === 'object') {
      result.barcodeConfig = cfgMap.get('barcode_config');
    } else if (!sbsRes.error && Array.isArray(sbsRes.data) && sbsRes.data.length > 0) {
      const sbsMap = new Map<string, string>(
        sbsRes.data.map((r: any) => [String(r.fld_id || ''), String(r.fld_value || '')])
      );
      result.barcodeConfig = {
        accessionDigits: Number(sbsMap.get('accession_digits') || 10),
        prefix: sbsMap.get('accession_prefix') || '',
        nextAccessionNumber: sbsMap.get('next_accession_number') || '0000003200',
        barcodeSymbology: sbsMap.get('barcode_symbology') || 'Code 128 (ISO/IEC 15417)',
        spineLabelFormat: sbsMap.get('spine_label_format') || 'DDC (082 $a) + เลขผู้แต่งไทย (082 $b) + ปีพิมพ์/เล่ม + ฉบับที่',
        printLibraryHeader: true,
        printCallNumberOnBarcode: true,
      };
    }

    if (!auditTableRes.error && Array.isArray(auditTableRes.data) && auditTableRes.data.length > 0) {
      result.auditLogs = auditTableRes.data.map((r: any) => ({
        id: String(r.id),
        time: String(r.time_label || ''),
        actor: String(r.actor || 'system'),
        action: String(r.action || ''),
        module: String(r.module || 'งานดูแลระบบ'),
        status: String(r.status || 'สำเร็จ'),
        loggedAt: r.logged_at ? String(r.logged_at) : undefined,
      }));
    } else if (Array.isArray(cfgMap.get('system_admin_audit_logs'))) {
      result.auditLogs = cfgMap.get('system_admin_audit_logs');
    }
  } catch (err) {
    console.warn('fetchMasterTablesFromDatabase note:', err);
  }

  return result;
}

const CANONICAL_STORAGE_ALIASES: Record<number, string[]> = {
  1: ['หมวด 000 เบ็ดเตล็ด', '000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์', 'หมวด 000 ความรู้ทั่วไป วิทยาการคอมพิวเตอร์', 'หมวด 000', 'หมวด 0', '000', 'ทั่วไป', 'NCILibrary'],
  2: ['หมวด 100 ปรัชญาและจิตวิทยา', '100 ปรัชญา จิตวิทยา', 'หมวด 100 ปรัชญา จิตวิทยา', 'หมวด 100', '100'],
  3: ['หมวด 200 ศาสนา', '200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ', 'หมวด 200 ศาสนา เทววิทยา พิธีกรรมและความเชื่อ', 'หมวด 200', '200'],
  4: ['หมวด 300 สังคมศาสตร์', '300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี', 'หมวด 300 สังคมศาสตร์ รัฐศาสตร์ กฎหมาย ปัญหาสังคม การศึกษา และประเพณี', 'หมวด 300', '300'],
  5: ['หมวด 400 ภาษาศาสตร์', '400 ภาษาศาสตร์', 'หมวด 400', '400'],
  6: ['หมวด 500 วิทยาศาสตร์', 'หมวด 500 วิทยศาสตร์', '500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์', 'หมวด 500 วิทยาศาสตร์ธรรมชาติและคณิตศาสตร์', 'หมวด 500', '500'],
  7: ['หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี', '600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)', 'หมวด 600 เทคโนโลยี (วิทยาศาสตร์ประยุกต์)', 'หมวด 600', '600'],
  8: ['หมวด 700 ศิลปกรรมและการบันเทิง', '700 ศิลปะ กีฬา และนันทนาการ', 'หมวด 700 ศิลปะ กีฬา และนันทนาการ', 'หมวด 700', '700'],
  9: ['หมวด 800 วรรณคดี วรรณกรรม', 'หมวด 800 วรรณคดี', '800 วรรณคดี วรรณกรรม และการประพันธ์', 'หมวด 800 วรรณคดี วรรณกรรม และการประพันธ์', 'หมวด 800', '800'],
  10: ['หมวด 900 ประวัติศาสตร์และภูมิศาสตร์', '900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ', 'หมวด 900 ประวัติศาสตร์ ภูมิศาสตร์ และชีวประวัติ', 'หมวด 900', '900'],
  11: ['การ์ตูน วิทย์/คณิต', 'การ์ตูนความรู้ วิทย์ คณิตและเทคโนโลยี'],
  12: ['การ์ตูน ความรู้ทั่วไป', 'การ์ตูนความรู้ หมวดความรู้ทั่วไป'],
  13: ['การ์ตูน ภาษา/วรรณกรรม', 'การ์ตูนความรู้ หมวดภาษาและวรรณกรรม'],
  14: ['การ์ตูน สังคม', 'การ์ตูนความรู้ หมวดสังคม ศาสนา และวัฒนธรรม'],
  15: ['สำหรับเด็ก (ภาษาฯ)', 'นิทาน 2 ภาษา'],
  16: ['สำหรับเด็ก', 'นิทานทั่วไป'],
  17: ['สำหรับเด็ก (ศาสนา)', 'นิทานอิสลาม'],
  18: ['นวนิยาย', 'นิยาย (Novel)', 'นิยาย'],
  19: ['อ้างอิง/Ref', 'อ้างอิง'],
  20: ['แบบเรียน', 'มุมคู่มือเตรียมสอบ / แบบเรียน', 'มุมคู่มือเตรียมสอบ/แบบเรียน'],
  21: ['วารสาร', 'มุมวารสาร'],
  22: ['สารานุกรม'],
  23: ['หนังสือต่างประเทศ'],
  24: ['เกมการศึกษา / บอร์ดเกม'],
  25: ['เรื่องสั้น', 'เรื่องสั้น (Short Story)'],
  26: ['โสตทัศนวัสดุ'],
  27: ['พจนานุกรม']
};

const CANONICAL_BRANCH_ALIASES: Record<number, string[]> = {
  1: ['สาขาห้องสมุดอิกเราะอฺ', 'สาขาห้องสมุดอิกเราะ', 'ห้องสมุดอิกเราะ', 'ห้องสมุดอิกเราะอฺ'],
  2: ['สาขาห้องสมุดอัลนูร', 'สาขาห้องสมุดอันนูร', 'ห้องสมุดอัลนูร', 'ห้องสมุดอันนูร']
};

const CANONICAL_RESOURCE_ALIASES: Record<number, string[]> = {
  1: ['วารสาร', 'นิตยสาร'],
  2: ['หนังสือต่างประเทศ'],
  3: ['หนังสือทั่วไป (000-900)', 'หนังสือทั่วไป'],
  4: ['หนังสือวรรณกรรมเยาวชน', 'หนังสือวรรณกรรม'],
  5: ['หนังสือสำหรับเด็ก', 'หนังสือภาพสำหรับเด็ก'],
  6: ['หนังสืออ้างอิง'],
  7: ['หนังสือเยาวชน', 'หนังสือการ์ตูนเยาวชน'],
  8: ['แบบเรียน คู่มือติวสอบ', 'แบบเรียน']
};

function getAliasesForMasterItem(
  type: 'branch' | 'storage_location' | 'resource_type',
  itemId?: string,
  code?: number,
  oldVal?: string,
  newVal?: string,
  otherActiveNames: Set<string> = new Set()
): string[] {
  let numCode = code;
  if (!numCode && itemId) {
    const m = String(itemId).match(/^(?:loc|br|rt)_(\d+)$/);
    if (m) numCode = parseInt(m[1], 10);
  }
  const sourceMap =
    type === 'storage_location'
      ? CANONICAL_STORAGE_ALIASES
      : type === 'branch'
      ? CANONICAL_BRANCH_ALIASES
      : CANONICAL_RESOURCE_ALIASES;

  const collected = new Set<string>();
  if (oldVal) collected.add(oldVal);
  if (numCode && sourceMap[numCode]) {
    sourceMap[numCode].forEach(a => collected.add(a));
  }
  if (oldVal) {
    // Also check if oldVal matches any canonical bucket
    for (const list of Object.values(sourceMap)) {
      if (list.includes(oldVal)) {
        list.forEach(a => collected.add(a));
      }
    }
  }
  // Remove newVal and any description currently used by another active master row
  return Array.from(collected).filter(v => v && v !== newVal && !otherActiveNames.has(v));
}

/**
 * Cascades a rename of a Branch (`branch_dm.description`), Storage Location (`collection_dm.description`),
 * or Resource Type (`material_type_dm.description`) across:
 * 1) Persistent Rename Map (`iab_sys_rename_map`)
 * 2) IndexedDB (`iabs_marc21_idb` -> `records`) & LocalStorage (`iabs_marc21_records`) even if MARC 21 tab is unmounted
 * 3) Live CustomEvent (`iab_cascade_rename`) so App.tsx, Marc21Generator.tsx, and CatalogingModulePanel.tsx update immediately
 * 4) Express backend (`/api/admin/cascade-rename`)
 * 5) Supabase tables (`branch_dm`, `collection_dm`, `material_type_dm`, `marc21_records`, `books`)
 */
export async function cascadeMasterRename(params: {
  type: 'branch' | 'storage_location' | 'resource_type';
  itemId?: string;
  code?: number;
  oldName: string;
  newName: string;
  aliases?: string[];
  activeDescriptions?: string[];
}): Promise<{ ok: boolean; updatedBooksCount: number; error?: string }> {
  const oldVal = (params.oldName || '').trim();
  const newVal = (params.newName || '').trim();
  if (!oldVal || !newVal || oldVal === newVal) {
    return { ok: true, updatedBooksCount: 0 };
  }

  const otherActiveNames = new Set(
    (params.activeDescriptions || [])
      .map(s => String(s || '').trim())
      .filter(s => s && s !== oldVal && s !== newVal)
  );

  const matchValues = Array.from(
    new Set([
      oldVal,
      ...(params.aliases || []),
      ...getAliasesForMasterItem(params.type, params.itemId, params.code, oldVal, newVal, otherActiveNames)
    ].map(s => String(s || '').trim()).filter(s => s && s !== newVal && !otherActiveNames.has(s)))
  );
  const matchSet = new Set(matchValues);

  // 1. Update persistent rename map in localStorage
  try {
    const saved = localStorage.getItem('iab_sys_rename_map');
    const parsed = saved ? JSON.parse(saved) : {};
    const mapObj = {
      branches: parsed?.branches || {},
      storage_locations: parsed?.storage_locations || {},
      resource_types: parsed?.resource_types || {}
    };
    const targetKey =
      params.type === 'branch'
        ? 'branches'
        : params.type === 'storage_location'
        ? 'storage_locations'
        : 'resource_types';

    matchValues.forEach(mv => {
      mapObj[targetKey][mv] = newVal;
    });
    // Also update any previous old keys that pointed to oldVal
    Object.keys(mapObj[targetKey]).forEach(k => {
      if (matchSet.has(mapObj[targetKey][k])) {
        mapObj[targetKey][k] = newVal;
      }
    });
    localStorage.setItem('iab_sys_rename_map', JSON.stringify(mapObj));
  } catch {}

  // 2. Update localStorage MARC 21 records (`iabs_marc21_records`)
  try {
    const savedMarc = localStorage.getItem('iabs_marc21_records');
    if (savedMarc) {
      const parsedMarc = JSON.parse(savedMarc);
      if (Array.isArray(parsedMarc)) {
        const updatedMarc = parsedMarc.map((r: any) => {
          if (params.type === 'branch') {
            const curBr = (r.library_branch || r.col2 || '').trim();
            if (matchSet.has(curBr) || (!curBr && (params.itemId === 'br_1' || params.code === 1))) {
              return { ...r, library_branch: newVal, col2: newVal };
            }
          } else if (params.type === 'storage_location') {
            if (matchSet.has((r.storage_location || '').trim())) {
              return { ...r, storage_location: newVal };
            }
          } else if (params.type === 'resource_type') {
            if (matchSet.has((r.resource_type || '').trim())) {
              return { ...r, resource_type: newVal, col3: newVal };
            }
          }
          return r;
        });
        localStorage.setItem('iabs_marc21_records', JSON.stringify(updatedMarc));
      }
    }
  } catch {}

  // 3. Update IndexedDB MARC 21 records (`iabs_marc21_idb` -> `records`)
  try {
    if (typeof indexedDB !== 'undefined') {
      const req = indexedDB.open('iabs_marc21_idb', 1);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('records')) {
          db.close();
          return;
        }
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        const getReq = store.get('all_records');
        getReq.onsuccess = () => {
          const arr = getReq.result;
          if (Array.isArray(arr)) {
            const updatedArr = arr.map((r: any) => {
              if (params.type === 'branch') {
                const curBr = (r.library_branch || r.col2 || '').trim();
                if (matchSet.has(curBr) || (!curBr && (params.itemId === 'br_1' || params.code === 1))) {
                  return { ...r, library_branch: newVal, col2: newVal };
                }
              } else if (params.type === 'storage_location') {
                if (matchSet.has((r.storage_location || '').trim())) {
                  return { ...r, storage_location: newVal };
                }
              } else if (params.type === 'resource_type') {
                if (matchSet.has((r.resource_type || '').trim())) {
                  return { ...r, resource_type: newVal, col3: newVal };
                }
              }
              return r;
            });
            store.put(updatedArr, 'all_records');
          }
        };
        tx.oncomplete = () => db.close();
      };
    }
  } catch {}

  // 4. Broadcast live event to all mounted components
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('iab_cascade_rename', {
        detail: {
          type: params.type,
          itemId: params.itemId,
          oldName: oldVal,
          newName: newVal,
          aliases: matchValues
        }
      })
    );
  }

  let updatedBooksCount = 0;
  let errorMsg: string | undefined;

  // 5. Notify Express backend to update in-memory cachedBooks & books_cache_v2.json
  try {
    if (typeof fetch !== 'undefined') {
      const apiRes = await fetch('/api/admin/cascade-rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: params.type,
          itemId: params.itemId,
          oldName: oldVal,
          newName: newVal,
          aliases: matchValues
        })
      });
      if (apiRes.ok) {
        const apiData = await apiRes.json().catch(() => null);
        if (apiData && typeof apiData.supabaseUpdatedCount === 'number') {
          updatedBooksCount = Math.max(updatedBooksCount, apiData.supabaseUpdatedCount);
        }
      }
    }
  } catch {}

  // 6. Update Supabase database records directly as well (works even without backend or serverless)
  if (supabase) {
    try {
      const nowIso = new Date().toISOString();
      if (params.type === 'branch') {
        await supabase.from('branch_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ library_branch: newVal, col2: newVal, updated_at: nowIso }).in('library_branch', matchValues);
        await supabase.from('marc21_records').update({ col2: newVal, updated_at: nowIso }).in('col2', matchValues);
        const { count, error } = await supabase
          .from('books')
          .update({ library_branch: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('library_branch', matchValues);
        if (error) errorMsg = error.message;
        else if (typeof count === 'number') updatedBooksCount = Math.max(updatedBooksCount, count);
      } else if (params.type === 'storage_location') {
        await supabase.from('collection_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ storage_location: newVal, updated_at: nowIso }).in('storage_location', matchValues);
        const r1 = await supabase
          .from('books')
          .update({ storage_location: newVal, category: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('storage_location', matchValues);
        const r2 = await supabase
          .from('books')
          .update({ category: newVal, storage_location: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('category', matchValues);
        if (r1.error) errorMsg = r1.error.message;
        else if (r2.error) errorMsg = r2.error.message;
        const totalUpdated = (r1.count || 0) + (r2.count || 0);
        if (totalUpdated > 0) updatedBooksCount = Math.max(updatedBooksCount, r1.count || 0, r2.count || 0);
      } else if (params.type === 'resource_type') {
        await supabase.from('material_type_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ resource_type: newVal, col3: newVal, updated_at: nowIso }).in('resource_type', matchValues);
        await supabase.from('marc21_records').update({ col3: newVal, updated_at: nowIso }).in('col3', matchValues);
        const { count, error } = await supabase
          .from('books')
          .update({ resource_type: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('resource_type', matchValues);
        if (error) errorMsg = error.message;
        else if (typeof count === 'number') updatedBooksCount = Math.max(updatedBooksCount, count);
      }
    } catch (err: any) {
      errorMsg = err?.message || String(err);
      console.warn('Supabase cascade rename note:', err);
    }
  }

  return { ok: !errorMsg, updatedBooksCount, error: errorMsg };
}

/**
 * Reconciles `books` (`storage_location`, `category`, `library_branch`, `resource_type`) and `marc21_records`
 * against the authoritative master tables on Supabase (`collection_dm`, `branch_dm`, `material_type_dm`),
 * fixing any drift caused by editing `collection_dm` directly in Supabase Table Editor.
 */
export async function reconcileBooksWithMasterTables(overrides?: {
  storageLocations?: any[];
  branches?: any[];
  resourceTypes?: any[];
}): Promise<{
  ok: boolean;
  updatedStorageCount: number;
  updatedBranchCount: number;
  updatedResourceCount: number;
  details: string[];
}> {
  const details: string[] = [];
  let updatedStorageCount = 0;
  let updatedBranchCount = 0;
  let updatedResourceCount = 0;

  if (!supabase) {
    return { ok: false, updatedStorageCount, updatedBranchCount, updatedResourceCount, details };
  }

  try {
    const dbMaster = await fetchMasterTablesFromDatabase();
    const storageList = (dbMaster.storageLocations && dbMaster.storageLocations.length > 0)
      ? dbMaster.storageLocations
      : (overrides?.storageLocations || []);
    const branchList = (dbMaster.branches && dbMaster.branches.length > 0)
      ? dbMaster.branches
      : (overrides?.branches || []);
    const resourceList = (dbMaster.resourceTypes && dbMaster.resourceTypes.length > 0)
      ? dbMaster.resourceTypes
      : (overrides?.resourceTypes || []);

    // Read persistent rename map if any
    let renameMap: { branches: Record<string, string>; storage_locations: Record<string, string>; resource_types: Record<string, string> } = {
      branches: {},
      storage_locations: {},
      resource_types: {}
    };
    try {
      const saved = localStorage.getItem('iab_sys_rename_map');
      if (saved) {
        const parsed = JSON.parse(saved);
        renameMap = {
          branches: parsed?.branches || {},
          storage_locations: parsed?.storage_locations || {},
          resource_types: parsed?.resource_types || {}
        };
      }
    } catch {}

    // Scan distinct storage_location, category, library_branch, resource_type currently in Supabase `books`
    const distinctLocs = new Set<string>();
    const distinctBranches = new Set<string>();
    const distinctResTypes = new Set<string>();
    let page = 0;
    const PAGE_SIZE = 1000;
    while (page < 15) {
      const { data, error } = await supabase
        .from('books')
        .select('storage_location, category, library_branch, resource_type')
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
      if (error || !data || data.length === 0) break;
      for (const row of data as any[]) {
        if (row.storage_location) distinctLocs.add(String(row.storage_location).trim());
        if (row.category) distinctLocs.add(String(row.category).trim());
        if (row.library_branch) distinctBranches.add(String(row.library_branch).trim());
        if (row.resource_type) distinctResTypes.add(String(row.resource_type).trim());
      }
      if (data.length < PAGE_SIZE) break;
      page++;
    }

    // 1. Reconcile collection_dm -> books.storage_location & category
    if (storageList.length > 0) {
      const activeStorageNames = new Set(
        storageList.map((l: any) => String(l.description || l.name || '').trim()).filter(Boolean)
      );
      const storageByCode = new Map<number, string>();
      storageList.forEach((l: any, idx: number) => {
        const code = Number(l.collection_cd ?? idx + 1);
        const desc = String(l.description || l.name || '').trim();
        if (desc) storageByCode.set(code, desc);
      });

      const resolveTargetStorage = (rawVal: string): string | null => {
        if (!rawVal || activeStorageNames.has(rawVal)) return null;
        // 1) Explicit rename map
        let mapped = renameMap.storage_locations[rawVal];
        if (mapped && activeStorageNames.has(mapped)) return mapped;
        // 2) Canonical code aliases (loc_1..loc_26)
        for (const [codeStr, aliases] of Object.entries(CANONICAL_STORAGE_ALIASES)) {
          const code = Number(codeStr);
          if (aliases.includes(rawVal)) {
            const target = storageByCode.get(code);
            if (target && target !== rawVal) return target;
          }
        }
        // 3) Dewey category group match (e.g. "หมวด 000 ..." -> code 1 if its description starts with "หมวด 0")
        const ddcMatch = rawVal.match(/^หมวด\s*(\d)\d{2,3}\b/);
        if (ddcMatch) {
          const groupCode = parseInt(ddcMatch[1], 10) + 1;
          const target = storageByCode.get(groupCode);
          if (target && target !== rawVal) return target;
        }
        return null;
      };

      const targetToOlds = new Map<string, string[]>();
      distinctLocs.forEach(oldVal => {
        const target = resolveTargetStorage(oldVal);
        if (target) {
          const list = targetToOlds.get(target) || [];
          list.push(oldVal);
          targetToOlds.set(target, list);
        }
      });

      for (const [targetDesc, oldValues] of targetToOlds.entries()) {
        const matchedLoc = storageList.find((l: any) => String(l.description || l.name || '').trim() === targetDesc);
        const res = await cascadeMasterRename({
          type: 'storage_location',
          itemId: matchedLoc?.id,
          code: matchedLoc?.collection_cd,
          oldName: oldValues[0],
          newName: targetDesc,
          aliases: oldValues,
          activeDescriptions: Array.from(activeStorageNames)
        });
        updatedStorageCount += res.updatedBooksCount;
        details.push(`${oldValues.join(', ')} -> ${targetDesc} (${res.updatedBooksCount} เล่ม)`);
      }
    }

    // 2. Reconcile branch_dm -> books.library_branch
    if (branchList.length > 0) {
      const activeBranchNames = new Set(
        branchList.map((b: any) => String(b.description || b.name || '').trim()).filter(Boolean)
      );
      const branchByCode = new Map<number, string>();
      branchList.forEach((b: any, idx: number) => {
        const code = Number(b.branch_cd ?? idx + 1);
        const desc = String(b.description || b.name || '').trim();
        if (desc) branchByCode.set(code, desc);
      });

      const branchToOlds = new Map<string, string[]>();
      distinctBranches.forEach(oldVal => {
        if (!oldVal || activeBranchNames.has(oldVal)) return;
        let target: string | undefined = renameMap.branches[oldVal];
        if (!target || !activeBranchNames.has(target)) {
          for (const [codeStr, aliases] of Object.entries(CANONICAL_BRANCH_ALIASES)) {
            if (aliases.includes(oldVal) || (codeStr === '1' && oldVal.includes('อิกเราะ')) || (codeStr === '2' && (oldVal.includes('อัลนูร') || oldVal.includes('อันนูร')))) {
              target = branchByCode.get(Number(codeStr));
              break;
            }
          }
        }
        if ((!target || !activeBranchNames.has(target)) && branchList.length > 0) {
          const prefixMatches = Array.from(activeBranchNames).filter(
            name => (oldVal.length >= 6 && name.startsWith(oldVal.slice(0, 6))) || (name.length >= 6 && oldVal.startsWith(name.slice(0, 6)))
          );
          if (prefixMatches.length === 1) {
            target = prefixMatches[0];
          }
        }
        if (target && activeBranchNames.has(target) && target !== oldVal) {
          const list = branchToOlds.get(target) || [];
          list.push(oldVal);
          branchToOlds.set(target, list);
        }
      });

      for (const [targetDesc, oldValues] of branchToOlds.entries()) {
        const matchedBr = branchList.find((b: any) => String(b.description || b.name || '').trim() === targetDesc);
        const res = await cascadeMasterRename({
          type: 'branch',
          itemId: matchedBr?.id,
          code: matchedBr?.branch_cd,
          oldName: oldValues[0],
          newName: targetDesc,
          aliases: oldValues,
          activeDescriptions: Array.from(activeBranchNames)
        });
        updatedBranchCount += res.updatedBooksCount;
      }
    }

    // 3. Reconcile material_type_dm -> books.resource_type
    if (resourceList.length > 0) {
      const activeRtNames = new Set(
        resourceList.map((r: any) => String(r.description || r.name || '').trim()).filter(Boolean)
      );
      const rtByCode = new Map<number, string>();
      resourceList.forEach((r: any, idx: number) => {
        const code = Number(r.material_cd ?? idx + 1);
        const desc = String(r.description || r.name || '').trim();
        if (desc) rtByCode.set(code, desc);
      });

      const rtToOlds = new Map<string, string[]>();
      distinctResTypes.forEach(oldVal => {
        if (!oldVal || activeRtNames.has(oldVal)) return;
        let target: string | undefined = renameMap.resource_types[oldVal];
        if (!target || !activeRtNames.has(target)) {
          for (const [codeStr, aliases] of Object.entries(CANONICAL_RESOURCE_ALIASES)) {
            if (aliases.includes(oldVal)) {
              target = rtByCode.get(Number(codeStr));
              break;
            }
          }
        }
        if ((!target || !activeRtNames.has(target)) && resourceList.length > 0) {
          const prefixMatches = Array.from(activeRtNames).filter(
            name => (oldVal.length >= 6 && name.startsWith(oldVal.slice(0, 6))) || (name.length >= 6 && oldVal.startsWith(name.slice(0, 6)))
          );
          if (prefixMatches.length === 1) {
            target = prefixMatches[0];
          }
        }
        if (target && activeRtNames.has(target) && target !== oldVal) {
          const list = rtToOlds.get(target) || [];
          list.push(oldVal);
          rtToOlds.set(target, list);
        }
      });

      for (const [targetDesc, oldValues] of rtToOlds.entries()) {
        const matchedRt = resourceList.find((r: any) => String(r.description || r.name || '').trim() === targetDesc);
        const res = await cascadeMasterRename({
          type: 'resource_type',
          itemId: matchedRt?.id,
          code: matchedRt?.material_cd,
          oldName: oldValues[0],
          newName: targetDesc,
          aliases: oldValues,
          activeDescriptions: Array.from(activeRtNames)
        });
        updatedResourceCount += res.updatedBooksCount;
      }
    }

    return { ok: true, updatedStorageCount, updatedBranchCount, updatedResourceCount, details };
  } catch (err) {
    console.warn('reconcileBooksWithMasterTables note:', err);
    return { ok: false, updatedStorageCount, updatedBranchCount, updatedResourceCount, details };
  }
}



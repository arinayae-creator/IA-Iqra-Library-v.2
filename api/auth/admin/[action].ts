import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as webpushModule from 'web-push';
import ExcelJS from 'exceljs';
import { GoogleGenAI } from '@google/genai';
import { handlePrivateChatAction } from '../../../server/privateChatService.js';
import {
  uploadProofObject,
  createSignedProofAccessUrl,
  verifyHmacSignedProofToken,
  fetchProofObjectBytes,
  isValidProofStoragePath,
} from '../../../server/supabaseProofStorage.js';
import {
  buildMemberLostItemsData,
  buildNormalizedMemberAccountPaymentEntries,
  buildUnifiedMemberOverdueHistory,
  cascadeDeleteFinanceRecord,
  cascadeDeleteMemberAccountTransaction,
  ensureLostBookProcessingFeeForMember,
  reconcileAllBillingNoticesWithMemberAccounts,
  resolveDefaultProcessingFee,
  resolveLostBookCase,
  syncMemberAccountEditToBillingAndReceipts,
  syncMemberPaymentToBillingAndCashflow,
  updateFinanceRecordWithSync,
  waiveBillingNoticeWithSync,
} from '../../../server/fineBillingSyncService.js';
import {
  analyzeMemberLostBookRounds,
  buildAutoFinePaymentSuggestion,
  formatBangkokDbDatetime,
  getBangkokTodayYmd,
  isPaymentTransactionCodeOrDesc,
} from '../../../src/utils/lostBookBillingRules.js';
import {
  bindLineUserToMemberByBarcode,
  deployDefaultLineRichMenu,
  dispatchLinePushForMemberNotification,
  findMemberByLineUserId,
  handleLineWebhookEvents,
  hydrateMemberWithLineBinding,
  isValidLineUserId,
  loadLineOaRuntimeConfig,
  loadMemberLineBindings,
  normalizeLineUserId,
  pushLineMessages,
  saveMemberLineBinding,
  verifyLineCallerIdentity,
  verifyLineWebhookSignature,
} from '../../../server/lineOaService.js';
import {
  buildDailyAlertsSummary,
  dispatchDailyAlertsBatch,
  loadDailyAlertTemplates,
  saveDailyAlertTemplates,
  type DailyAlertCategoryKey,
  type DailyAlertChannel,
} from '../../../server/dailyAlertsService.js';

const webpush: typeof webpushModule = (webpushModule as any).default || webpushModule;

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

type StaffRole = 'admin' | 'librarian';

interface StaffGroupRecord {
  grp_id: number;
  code: string;
  name: string;
  adminFlg: boolean;
  suspended: boolean;
  permissions: string[];
  mappedRole: StaffRole;
}

interface StaffProfileHistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
}

interface StaffAccountRecord {
  userid: number;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  avatarUrl: string;
  loginHistory: Array<{ id: string; at: string; detail: string }>;
  editHistory: StaffProfileHistoryEntry[];
  lastLogin: string;
  pwd: string;
  suspended: boolean;
  adminFlg: boolean;
  grp_id: number;
  groupName: string;
  groupCode: string;
  branch: string;
  permissions: string[];
  mappedRole: StaffRole;
}

interface StaffProfileExtra {
  avatarUrl?: string;
  address?: string;
  editHistory?: StaffProfileHistoryEntry[];
  loginHistory?: Array<{ id: string; at: string; detail: string }>;
}

interface AdminSessionPayload {
  sub: string;
  userid?: number;
  fullName?: string;
  role: StaffRole;
  grp_id?: number;
  groupName?: string;
  groupCode?: string;
  branch?: string;
  permissions?: string[];
  jti: string;
  iat: number;
  exp: number;
}

interface StoredAdminCredential {
  username: string;
  role: StaffRole;
  salt: string;
  hash: string;
  claimedAt: string;
}

const ALL_CANONICAL_MENU_LABELS: string[] = [
  'หน้าแรก',
  'ยืม-คืนหนังสือ',
  'จัดการสมาชิก',
  'จัดการหนังสือ',
  'งานจัดหาทรัพยากรสารสนเทศ',
  'งานดูแลระบบ',
  'รายงาน',
];
const CANONICAL_MENU_LABEL_SET = new Set<string>(ALL_CANONICAL_MENU_LABELS);

const PRIVATE_AUTH_CONFIG_KEY = 'admin_auth_secret';
const PRIVATE_SIGNING_SECRET_KEY = 'admin_session_secret';
const PRIVATE_PROFILES_CONFIG_KEY = 'staff_profiles';
const TOKEN_TTL_SECONDS = 12 * 60 * 60;
const MIN_CLAIM_PASSWORD_LENGTH = 8;
const MIN_STAFF_PASSWORD_LENGTH = 6;
const MAX_AVATAR_DATA_URL_LENGTH = 350_000;

let cachedSupabase: SupabaseClient | null = null;
let activeSigningSecret = '';
let signingSecretPromise: Promise<string> | null = null;
const revokedTokenIds = new Set<string>();
let claimInProgress = false;

function getSupabase(): SupabaseClient {
  if (cachedSupabase) return cachedSupabase;
  const rawUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  ).trim();
  const supabaseUrl =
    rawUrl.startsWith('http://') || rawUrl.startsWith('https://')
      ? rawUrl
      : 'https://prfmtippvgarzelaiaol.supabase.co';

  const rawKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
  ).trim();
  const supabaseKey =
    rawKey && !rawKey.startsWith('http')
      ? rawKey
      : 'sb_publishable_hMux2AAB-kBd2zRyJdNUNg_Hiqzba0r';

  cachedSupabase = createClient(supabaseUrl, supabaseKey);
  return cachedSupabase;
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

function isFlagYes(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  return String(val || '').trim().toUpperCase() === 'Y';
}

function deriveMenuPermissionsFromFlags(flags: {
  admin_flg?: unknown;
  circ_flg?: unknown;
  circ_mbr_flg?: unknown;
  catalog_flg?: unknown;
  reports_flg?: unknown;
}): string[] {
  const result = new Set<string>(['หน้าแรก']);
  if (isFlagYes(flags.circ_flg)) result.add('ยืม-คืนหนังสือ');
  if (isFlagYes(flags.circ_mbr_flg)) result.add('จัดการสมาชิก');
  if (isFlagYes(flags.catalog_flg)) result.add('จัดการหนังสือ');
  if (isFlagYes(flags.admin_flg)) {
    result.add('งานจัดหาทรัพยากรสารสนเทศ');
    result.add('งานดูแลระบบ');
  }
  if (isFlagYes(flags.reports_flg)) result.add('รายงาน');
  return ALL_CANONICAL_MENU_LABELS.filter((label) => result.has(label));
}

function normalizeMenuPermissions(
  rawPermissions: unknown,
  legacyFlags?: {
    admin_flg?: unknown;
    circ_flg?: unknown;
    circ_mbr_flg?: unknown;
    catalog_flg?: unknown;
    reports_flg?: unknown;
  }
): string[] {
  if (Array.isArray(rawPermissions)) {
    const cleaned = rawPermissions.map((p) => String(p || '').trim()).filter(Boolean);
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
      const chosen = new Set(cleaned);
      return ALL_CANONICAL_MENU_LABELS.filter((label) => chosen.has(label));
    }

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
        migrated.add('งานจัดหาทรัพยากรสารสนเทศ');
      } else if (item === 'รายงานสถิติ' || item === 'รายงาน') {
        migrated.add('รายงาน');
      } else if (item === 'สืบค้น OPAC') {
        migrated.add('หน้าแรก');
      } else if (item.includes('จัดหา')) {
        migrated.add('งานจัดหาทรัพยากรสารสนเทศ');
      }
    }
    return ALL_CANONICAL_MENU_LABELS.filter((label) => migrated.has(label));
  }

  if (legacyFlags) {
    return deriveMenuPermissionsFromFlags(legacyFlags);
  }
  return ['หน้าแรก'];
}

async function getConfigValue<T = unknown>(configKey: string): Promise<T | null> {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', configKey)
      .maybeSingle();
    if (error || data?.config_value === undefined || data?.config_value === null) return null;
    return data.config_value as T;
  } catch {
    return null;
  }
}

async function saveConfigValue(configKey: string, value: unknown): Promise<boolean> {
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from('system_admin_configs').upsert(
      [{ config_key: configKey, config_value: value, updated_at: new Date().toISOString() }],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

async function ensureSessionSigningSecret(): Promise<string> {
  if (activeSigningSecret) return activeSigningSecret;
  if (signingSecretPromise) return signingSecretPromise;

  signingSecretPromise = (async () => {
    const envSecret = process.env.SESSION_SIGNING_SECRET?.trim();
    if (envSecret) {
      activeSigningSecret = envSecret;
      return activeSigningSecret;
    }

    try {
      const existing = await getConfigValue<any>(PRIVATE_SIGNING_SECRET_KEY);
      const storedSecret =
        typeof existing === 'string'
          ? existing.trim()
          : typeof existing?.secret === 'string'
            ? String(existing.secret).trim()
            : '';
      if (storedSecret.length >= 32) {
        activeSigningSecret = storedSecret;
        return activeSigningSecret;
      }

      const generated = crypto.randomBytes(32).toString('hex');
      await saveConfigValue(PRIVATE_SIGNING_SECRET_KEY, {
        secret: generated,
        createdAt: new Date().toISOString(),
      });
      activeSigningSecret = generated;
      return activeSigningSecret;
    } catch {
      activeSigningSecret = crypto.randomBytes(32).toString('hex');
      return activeSigningSecret;
    } finally {
      signingSecretPromise = null;
    }
  })();

  return signingSecretPromise;
}

function getCurrentSigningSecret(): string {
  if (!activeSigningSecret) {
    activeSigningSecret =
      process.env.SESSION_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
  }
  return activeSigningSecret;
}

function hashPasswordScryptString(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function hashPasswordScrypt(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt, hash: derived.toString('hex') };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyScryptPassword(password: string, salt: string, expectedHashHex: string): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function verifyStoredStaffPassword(
  rawPassword: string,
  storedPwd: string
): { valid: boolean; needsRehash: boolean } {
  const trimmedStored = String(storedPwd || '').trim();
  if (!rawPassword || !trimmedStored || trimmedStored === '!locked') {
    return { valid: false, needsRehash: false };
  }

  if (trimmedStored.startsWith('scrypt$')) {
    const parts = trimmedStored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    return {
      valid: verifyScryptPassword(rawPassword, parts[1], parts[2]),
      needsRehash: false,
    };
  }

  if (/^[a-f0-9]{32}$/i.test(trimmedStored)) {
    const md5Hex = crypto.createHash('md5').update(rawPassword).digest('hex');
    const matched = timingSafeStringEqual(md5Hex.toLowerCase(), trimmedStored.toLowerCase());
    return { valid: matched, needsRehash: matched };
  }

  const matched = timingSafeStringEqual(rawPassword, trimmedStored);
  return { valid: matched, needsRehash: matched };
}

function validateAvatarInput(raw: unknown): { valid: boolean; value: string; error?: string } {
  const str = String(raw ?? '').trim();
  if (!str) return { valid: true, value: '' };

  if (/^preset:av_(0[1-9]|[12][0-9]|30)$/.test(str)) {
    return { valid: true, value: str };
  }

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    if (str.length > MAX_AVATAR_DATA_URL_LENGTH) {
      return {
        valid: false,
        value: '',
        error: 'ขนาดไฟล์รูปประจำตัวใหญ่เกินไป กรุณาเลือกรูปภาพที่มีขนาดเล็กลง (ไม่เกิน 250 KB)',
      };
    }
    return { valid: true, value: str };
  }

  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'https:' && str.length <= 1024) {
      return { valid: true, value: parsed.toString() };
    }
  } catch {
    // invalid URL
  }

  return {
    valid: false,
    value: '',
    error: 'รูปแบบรูปประจำตัวไม่ถูกต้อง รองรับเฉพาะรูปภาพ PNG, JPG, WebP หรือรูปประจำตัวมาตรฐานในระบบ',
  };
}

function getProfileKey(username: string): string {
  return String(username || '').trim().toLowerCase();
}

function parseJsonArrayField<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function updateStaffExtendedColumns(
  userid: number,
  cols: Partial<{
    avatar_url: string;
    address: string;
    login_history: Array<{ id: string; at: string; detail: string }>;
    edit_history: StaffProfileHistoryEntry[];
  }>
): Promise<boolean> {
  if (!userid || Object.keys(cols).length === 0) return false;
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from('staff').update(cols).eq('userid', userid);
    return !error;
  } catch {
    return false;
  }
}

function resolveStaffRoleFromGroup(
  groupName: string,
  groupCode: string,
  adminFlg: boolean,
  permissions: string[]
): StaffRole {
  const nameLower = String(groupName || '').trim().toLowerCase();
  const codeUpper = String(groupCode || '').trim().toUpperCase();

  if (
    nameLower.includes('ยุวบรรณารักษ์') ||
    nameLower.includes('อาสาสมัคร') ||
    nameLower.includes('junior') ||
    nameLower.includes('volunteer') ||
    codeUpper.includes('STUDENT') ||
    codeUpper.includes('JUNIOR') ||
    codeUpper.includes('VOLUNTEER')
  ) {
    return 'librarian';
  }

  if (
    adminFlg ||
    codeUpper.includes('ADMIN') ||
    codeUpper.includes('LIB') ||
    nameLower.includes('ผู้ดูแลระบบ') ||
    nameLower.includes('admin') ||
    nameLower.includes('บรรณารักษ์') ||
    nameLower.includes('librarian') ||
    permissions.includes('ตั้งค่าดูแลระบบ') ||
    permissions.includes('งานดูแลระบบ')
  ) {
    return 'admin';
  }

  return 'librarian';
}

async function loadStaffDirectoryFromDb(): Promise<{
  groups: StaffGroupRecord[];
  staff: StaffAccountRecord[];
}> {
  const groups: StaffGroupRecord[] = [];
  const staff: StaffAccountRecord[] = [];
  const supabase = getSupabase();

  try {
    const [grpRes, staffRes] = await Promise.all([
      supabase.from('staff_group').select('*').order('grp_id', { ascending: true }),
      supabase.from('staff').select('*').order('userid', { ascending: true }),
    ]);

    if (!grpRes.error && Array.isArray(grpRes.data) && grpRes.data.length > 0) {
      for (let i = 0; i < grpRes.data.length; i++) {
        const row: any = grpRes.data[i];
        const grpId = Number(row.grp_id ?? i + 1);
        const code = String(row.group_code || `GRP-0${grpId}`).trim();
        const name = String(row.group_name || `กลุ่มผู้ใช้ ${grpId}`).trim();
        const perms = normalizeMenuPermissions(row.permissions, {
          admin_flg: row.admin_flg,
          circ_flg: row.circ_flg,
          circ_mbr_flg: row.circ_mbr_flg,
          catalog_flg: row.catalog_flg,
          reports_flg: row.reports_flg,
        });
        const adminFlg = row.admin_flg === 'Y' || perms.includes('งานดูแลระบบ');
        const suspended = row.suspended_flg === 'Y';
        groups.push({
          grp_id: grpId,
          code,
          name,
          adminFlg,
          suspended,
          permissions: perms,
          mappedRole: resolveStaffRoleFromGroup(name, code, adminFlg, perms),
        });
      }
    } else {
      const grpList = await getConfigValue<any[]>('user_groups');
      const list = Array.isArray(grpList) ? grpList : [];
      for (let i = 0; i < list.length; i++) {
        const g: any = list[i];
        const grpId = Number(g.grp_id || (String(g.id || '').match(/^ug_(\d+)$/)?.[1] ?? i + 1));
        const code = String(g.code || `GRP-0${grpId}`).trim();
        const name = String(g.name || `กลุ่มผู้ใช้ ${grpId}`).trim();
        const perms = normalizeMenuPermissions(g.permissions);
        const adminFlg = perms.includes('งานดูแลระบบ') || code.toUpperCase().includes('ADMIN');
        const suspended = Boolean(g.status && g.status !== 'ใช้งานปกติ');
        groups.push({
          grp_id: grpId,
          code,
          name,
          adminFlg,
          suspended,
          permissions: perms,
          mappedRole: resolveStaffRoleFromGroup(name, code, adminFlg, perms),
        });
      }
    }

    const groupById = new Map<number, StaffGroupRecord>();
    const groupByName = new Map<string, StaffGroupRecord>();
    for (const g of groups) {
      groupById.set(g.grp_id, g);
      groupByName.set(g.name.toLowerCase(), g);
    }

    if (!staffRes.error && Array.isArray(staffRes.data) && staffRes.data.length > 0) {
      for (let i = 0; i < staffRes.data.length; i++) {
        const row: any = staffRes.data[i];
        const userid = Number(row.userid ?? i + 1);
        const username = String(row.username || '').trim();
        if (!username) continue;
        const firstName = String(row.first_name || '').trim();
        const lastName = String(row.last_name || '').trim();
        const fullName = `${firstName} ${lastName}`.trim() || username;
        const grpId = Number(row.grp_id || 0);
        const rawGroupName = String(row.group_name || '').trim();
        const matchedGroup =
          (grpId > 0 ? groupById.get(grpId) : undefined) ||
          (rawGroupName ? groupByName.get(rawGroupName.toLowerCase()) : undefined);

        const effectiveGroupName = matchedGroup?.name || rawGroupName || 'เจ้าหน้าที่ห้องสมุด';
        const effectiveGroupCode = matchedGroup?.code || '';
        const effectivePerms = matchedGroup ? matchedGroup.permissions : ['หน้าแรก'];
        const effectiveAdminFlg = matchedGroup ? matchedGroup.adminFlg : row.admin_flg === 'Y';
        const mappedRole = matchedGroup
          ? matchedGroup.mappedRole
          : resolveStaffRoleFromGroup(
              effectiveGroupName,
              effectiveGroupCode,
              effectiveAdminFlg,
              effectivePerms
            );

        staff.push({
          userid,
          username,
          fullName,
          email: String(row.email || '').trim(),
          phone: String(row.phone || '').trim(),
          address: String(row.address || '').trim(),
          avatarUrl: String(row.avatar_url || '').trim(),
          loginHistory: parseJsonArrayField<{ id: string; at: string; detail: string }>(
            row.login_history
          ),
          editHistory: parseJsonArrayField<StaffProfileHistoryEntry>(row.edit_history),
          lastLogin: String(row.last_change_dt || '').trim(),
          pwd: String(row.pwd || ''),
          suspended: row.suspended_flg === 'Y' || Boolean(matchedGroup?.suspended),
          adminFlg: effectiveAdminFlg,
          grp_id: matchedGroup?.grp_id || grpId || 1,
          groupName: effectiveGroupName,
          groupCode: effectiveGroupCode,
          branch: String(row.branch || 'ทุกสาขา').trim(),
          permissions: effectivePerms,
          mappedRole,
        });
      }
    }
  } catch {
    // Keep empty if DB unreachable
  }

  return { groups, staff };
}

async function loadStaffProfilesStore(): Promise<Record<string, StaffProfileExtra>> {
  const val = await getConfigValue<Record<string, StaffProfileExtra>>(PRIVATE_PROFILES_CONFIG_KEY);
  return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
}

async function saveStaffProfilesStore(store: Record<string, StaffProfileExtra>): Promise<void> {
  await saveConfigValue(PRIVATE_PROFILES_CONFIG_KEY, store);
}

async function loadStoredCredential(): Promise<StoredAdminCredential | null> {
  const val = await getConfigValue<Partial<StoredAdminCredential>>(PRIVATE_AUTH_CONFIG_KEY);
  if (
    val &&
    typeof val.username === 'string' &&
    typeof val.salt === 'string' &&
    typeof val.hash === 'string' &&
    val.username.trim() &&
    val.salt.trim() &&
    val.hash.trim()
  ) {
    return {
      username: val.username.trim(),
      role: val.role === 'librarian' ? 'librarian' : 'admin',
      salt: val.salt,
      hash: val.hash,
      claimedAt: String(val.claimedAt || new Date().toISOString()),
    };
  }
  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64').toString('utf8');
}

function signRawPayload(payload: Record<string, any>): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', getCurrentSigningSecret())
    .update(data)
    .digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

function verifyRawBearerPayload(req: any): Record<string, any> | null {
  const auth = req?.headers?.authorization || req?.headers?.Authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : null;
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getCurrentSigningSecret()).update(data).digest()
  );
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function signToken(payload: AdminSessionPayload): string {
  return signRawPayload(payload);
}

function verifyTokenString(token: string): AdminSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getCurrentSigningSecret()).update(data).digest()
  );
  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as AdminSessionPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number' || !parsed.jti) {
      return null;
    }
    if (parsed.role !== 'admin' && parsed.role !== 'librarian') return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    if (Math.floor(Date.now() / 1000) >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

const ADMIN_SESSION_COOKIE_NAME = 'iab_admin_session';

function isHttpsReq(req: any): boolean {
  const headers: any = req?.headers || {};
  const proto = String(headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  const origin = String(headers.origin || headers.Origin || '').toLowerCase();
  return origin.startsWith('https://');
}

function setAdminSessionCookie(req: any, res: any, token: string): void {
  const secureAttrs = isHttpsReq(req)
    ? '; Secure; SameSite=None; Partitioned'
    : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api; HttpOnly; Max-Age=${TOKEN_TTL_SECONDS}${secureAttrs}`
  );
}

function clearAdminSessionCookie(req: any, res: any): void {
  const secureAttrs = isHttpsReq(req)
    ? '; Secure; SameSite=None; Partitioned'
    : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; Max-Age=0${secureAttrs}`
  );
}

function isSameOriginOrNoOrigin(req: any): boolean {
  const headers: any = req?.headers || {};
  const origin = String(headers.origin || headers.Origin || '').trim();
  if (!origin) return true;
  const host = String(headers['x-forwarded-host'] || headers.host || headers.Host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function verifyAdminBearerToken(req: any): AdminSessionPayload | null {
  const headers: any = req?.headers || {};
  const auth = headers.authorization || headers.Authorization;
  if (auth && typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    const token = match ? match[1].trim() : null;
    if (token) return verifyTokenString(token);
  }
  const cookieHeader = headers.cookie || headers.Cookie;
  if (cookieHeader && typeof cookieHeader === 'string' && isSameOriginOrNoOrigin(req)) {
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === ADMIN_SESSION_COOKIE_NAME) {
        const token = decodeURIComponent(part.slice(idx + 1).trim());
        if (token) return verifyTokenString(token);
      }
    }
  }
  return null;
}

function issueSessionToken(params: {
  username: string;
  userid?: number;
  fullName?: string;
  role: StaffRole;
  grp_id?: number;
  groupName?: string;
  groupCode?: string;
  branch?: string;
  permissions?: string[];
}): { token: string; expiresAt: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + TOKEN_TTL_SECONDS;
  const payload: AdminSessionPayload = {
    sub: params.username,
    userid: params.userid,
    fullName: params.fullName,
    role: params.role,
    grp_id: params.grp_id,
    groupName: params.groupName,
    groupCode: params.groupCode,
    branch: params.branch,
    permissions: params.permissions,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: nowSec,
    exp,
  };
  return { token: signToken(payload), expiresAt: exp * 1000 };
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const trimmed = String(fullName || '').trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return { firstName: trimmed, lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function resolveActionFromRequest(req: any): string {
  if (req?.query?.__route) {
    return 'members-proxy';
  }
  const urlPath = String(req?.url || '').split('?')[0];
  if (
    urlPath === '/api/members' ||
    urlPath.startsWith('/api/members/') ||
    urlPath === '/api/return-cart' ||
    urlPath === '/api/transaction-types' ||
    urlPath === '/api/reservations' ||
    urlPath.startsWith('/api/reservations/') ||
    urlPath.startsWith('/api/db/config/') ||
    urlPath.startsWith('/api/mysql/') ||
    urlPath === '/api/supabase/status' ||
    urlPath === '/api/search-book-summary' ||
    urlPath.startsWith('/api/acquisition/proofs/') ||
    urlPath === '/api/books/auto-enrich-covers' ||
    urlPath === '/api/books/auto-enrich-status' ||
    urlPath === '/api/biblio-statuses' ||
    urlPath === '/api/categories' ||
    urlPath === '/api/publishers' ||
    urlPath === '/api/recommended-books' ||
    urlPath === '/api/fines' ||
    urlPath.startsWith('/api/fines/') ||
    urlPath.startsWith('/api/reports/') ||
    urlPath === '/api/attendance' ||
    urlPath.startsWith('/api/attendance/') ||
    urlPath === '/api/computer-usage' ||
    urlPath.startsWith('/api/computer-usage/') ||
    urlPath === '/api/authority-control' ||
    urlPath.startsWith('/api/authority-control/') ||
    urlPath === '/api/scan-history' ||
    urlPath.startsWith('/api/system/') ||
    urlPath === '/api/client-ip' ||
    urlPath === '/api/usmarc-schema' ||
    urlPath.startsWith('/api/admin/') ||
    urlPath.startsWith('/api/notifications/') ||
    urlPath.startsWith('/api/line/') ||
    /^\/api\/books\/[^/]+\/history\/?$/i.test(urlPath) ||
    /^\/api\/books\/[^/]+\/search-cover\/?$/i.test(urlPath)
  ) {
    return 'members-proxy';
  }
  const qAction = req?.query?.action;
  if (typeof qAction === 'string' && qAction.trim()) {
    return qAction.trim().toLowerCase();
  }
  if (Array.isArray(qAction) && qAction[0]) {
    return String(qAction[0]).trim().toLowerCase();
  }
  const match = urlPath.match(/\/api\/auth\/admin\/([^/]+)\/?$/i);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : '';
}

export default async function handler(req: any, res: any) {
  try {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, X-Requested-With, X-Acquisition-Operator'
  );

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (typeof req.body === 'string' && req.body.trim()) {
    req.rawBody = req.body;
    try {
      req.body = JSON.parse(req.body);
    } catch {
      req.body = {};
    }
  }

  await ensureSessionSigningSecret();
  const action = resolveActionFromRequest(req);
  const method = String(req.method || 'GET').toUpperCase();
  const supabase = getSupabase();

  if (action === 'members-proxy') {
    await handleVercelMembersProxy(req, res, supabase);
    return;
  }

  if (action === 'status' && method === 'GET') {
    try {
      const envPasscodeConfigured = Boolean(getEnvAdminPasscode());
      const [directory, stored, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        envPasscodeConfigured ? Promise.resolve(null) : loadStoredCredential(),
        loadStaffProfilesStore(),
      ]);

      const activeStaffCount = directory.staff.filter((s) => !s.suspended).length;
      const hasSystemUsers = activeStaffCount > 0;
      const session = verifyAdminBearerToken(req);

      const roleGroups = directory.groups
        .filter((g) => !g.suspended)
        .map((g) => ({
          grp_id: g.grp_id,
          code: g.code,
          name: g.name,
          mappedRole: g.mappedRole,
          permissionsCount: g.permissions.length,
        }));

      let userResponse: Record<string, any> | null = null;
      if (session) {
        const liveStaff = directory.staff.find(
          (s) =>
            (session.userid && s.userid === session.userid) ||
            s.username.toLowerCase() === session.sub.toLowerCase()
        );
        const extra = profilesStore[getProfileKey(liveStaff?.username || session.sub)] || {};
        userResponse = {
          userid: liveStaff?.userid ?? session.userid,
          username: liveStaff?.username ?? session.sub,
          fullName: liveStaff?.fullName || session.fullName || session.sub,
          email: liveStaff?.email || '',
          phone: liveStaff?.phone || '',
          address: liveStaff?.address || extra.address || '',
          avatarUrl: liveStaff?.avatarUrl || extra.avatarUrl || '',
          role: liveStaff?.mappedRole || session.role,
          grp_id: liveStaff?.grp_id ?? session.grp_id,
          groupName: liveStaff?.groupName || session.groupName || '',
          groupCode: liveStaff?.groupCode || session.groupCode || '',
          branch: liveStaff?.branch || session.branch || '',
          permissions: liveStaff
            ? liveStaff.permissions
            : session.permissions || ALL_CANONICAL_MENU_LABELS,
        };
      }

      return res.json({
        success: true,
        envPasscodeConfigured,
        hasSystemUsers,
        claimed: envPasscodeConfigured || hasSystemUsers || Boolean(stored),
        authenticated: Boolean(session),
        roleGroups,
        user: userResponse,
      });
    } catch {
      return res.status(500).json({ success: false, error: 'Failed to inspect admin auth status' });
    }
  }

  if (action === 'claim' && method === 'POST') {
    if (getEnvAdminPasscode()) {
      return res.status(409).json({
        success: false,
        error: 'ระบบถูกกำหนดรหัสผ่านผู้ดูแลผ่านการตั้งค่าเซิร์ฟเวอร์ (ADMIN_PASSCODE) แล้ว กรุณาเข้าสู่ระบบโดยตรง',
      });
    }
    if (claimInProgress) {
      return res.status(409).json({
        success: false,
        error: 'กำลังดำเนินการตั้งค่าผู้ดูแลระบบอยู่ กรุณารอสักครู่',
      });
    }

    claimInProgress = true;
    try {
      const [directory, existing] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential(),
      ]);
      if (existing || directory.staff.some((s) => !s.suspended)) {
        return res.status(409).json({
          success: false,
          error: 'มีบัญชีผู้ใช้งานระบบพร้อมใช้งานแล้ว กรุณาเข้าสู่ระบบด้วยชื่อผู้ใช้งานและรหัสผ่านของคุณ',
        });
      }

      const rawUsername = String(req.body?.username || '').trim();
      const rawPassword = String(req.body?.password || '');

      if (!rawUsername || rawUsername.length < 3 || rawUsername.length > 64) {
        return res.status(400).json({
          success: false,
          error: 'กรุณาระบุชื่อผู้ใช้งานความยาว 3–64 ตัวอักษร',
        });
      }
      if (!/^[a-zA-Z0-9._@-]+$/.test(rawUsername)) {
        return res.status(400).json({
          success: false,
          error: 'ชื่อผู้ใช้งานใช้ได้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข และ . _ @ - เท่านั้น',
        });
      }
      if (rawPassword.length < MIN_CLAIM_PASSWORD_LENGTH || rawPassword.length > 128) {
        return res.status(400).json({
          success: false,
          error: `กรุณากำหนดรหัสผ่านอย่างน้อย ${MIN_CLAIM_PASSWORD_LENGTH} ตัวอักษร`,
        });
      }

      const { salt, hash } = hashPasswordScrypt(rawPassword);
      const cred: StoredAdminCredential = {
        username: rawUsername,
        role: 'admin',
        salt,
        hash,
        claimedAt: new Date().toISOString(),
      };
      await saveConfigValue(PRIVATE_AUTH_CONFIG_KEY, cred);

      const { token, expiresAt } = issueSessionToken({
        username: cred.username,
        fullName: cred.username,
        role: cred.role,
        groupName: 'ผู้ดูแลระบบ (Super Administrator)',
        permissions: ALL_CANONICAL_MENU_LABELS,
      });
      setAdminSessionCookie(req, res, token);
      return res.status(201).json({
        success: true,
        token,
        expiresAt,
        user: {
          username: cred.username,
          fullName: cred.username,
          role: cred.role,
          groupName: 'ผู้ดูแลระบบ (Super Administrator)',
          permissions: ALL_CANONICAL_MENU_LABELS,
        },
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'ไม่สามารถตั้งค่าบัญชีผู้ดูแลระบบได้ กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      claimInProgress = false;
    }
  }

  if (action === 'login' && method === 'POST') {
    try {
      const rawUsername = String(req.body?.username || '').trim();
      const rawPassword = String(req.body?.password || '');

      if (!rawUsername || !rawPassword) {
        return res.status(400).json({
          success: false,
          error: 'กรุณากรอกชื่อผู้ใช้งานและรหัสผ่านให้ครบถ้วน',
        });
      }

      const envPasscode = getEnvAdminPasscode();
      const [directory, storedClaimed, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential(),
        loadStaffProfilesStore(),
      ]);

      const matchedStaff = directory.staff.find(
        (u) => u.username.toLowerCase() === rawUsername.toLowerCase()
      );

      if (matchedStaff) {
        if (matchedStaff.suspended) {
          return res.status(403).json({
            success: false,
            error: 'บัญชีผู้ใช้งานหรือกลุ่มผู้ใช้นี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ',
          });
        }

        let authenticated = false;
        let shouldUpgradeHash = false;

        if (envPasscode && timingSafeStringEqual(rawPassword, envPasscode)) {
          authenticated = true;
        }

        if (!authenticated) {
          const check = verifyStoredStaffPassword(rawPassword, matchedStaff.pwd);
          if (check.valid) {
            authenticated = true;
            shouldUpgradeHash = check.needsRehash;
          }
        }

        if (
          !authenticated &&
          storedClaimed &&
          timingSafeStringEqual(rawUsername.toLowerCase(), storedClaimed.username.toLowerCase()) &&
          verifyScryptPassword(rawPassword, storedClaimed.salt, storedClaimed.hash)
        ) {
          authenticated = true;
        }

        if (!authenticated) {
          return res.status(401).json({
            success: false,
            error: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง',
          });
        }

        const nowIso = new Date().toISOString();
        const pKey = getProfileKey(matchedStaff.username);
        const existingExtra = profilesStore[pKey] || {};
        const prevLoginHistory =
          matchedStaff.loginHistory.length > 0
            ? matchedStaff.loginHistory
            : Array.isArray(existingExtra.loginHistory)
              ? existingExtra.loginHistory
              : [];
        const nextLoginHistory = [
          {
            id: `login_${Date.now()}`,
            at: nowIso,
            detail: `เข้าสู่ระบบหลังบ้าน (${matchedStaff.groupName})`,
          },
          ...prevLoginHistory,
        ].slice(0, 30);

        const updateStaffLastLogin = async () => {
          try {
            if (shouldUpgradeHash) {
              const { error: upgradeErr } = await supabase
                .from('staff')
                .update({
                  pwd: hashPasswordScryptString(rawPassword),
                  last_change_dt: nowIso,
                })
                .eq('userid', matchedStaff.userid);
              if (upgradeErr) {
                await supabase
                  .from('staff')
                  .update({ last_change_dt: nowIso })
                  .eq('userid', matchedStaff.userid);
              }
            } else {
              await supabase
                .from('staff')
                .update({ last_change_dt: nowIso })
                .eq('userid', matchedStaff.userid);
            }
          } catch {
            // Non-fatal metadata update
          }
        };

        await Promise.race([
          Promise.allSettled([
            updateStaffLastLogin(),
            updateStaffExtendedColumns(matchedStaff.userid, {
              login_history: nextLoginHistory,
            }),
            saveStaffProfilesStore({
              ...profilesStore,
              [pKey]: {
                ...existingExtra,
                avatarUrl: matchedStaff.avatarUrl || existingExtra.avatarUrl || '',
                address: matchedStaff.address || existingExtra.address || '',
                loginHistory: nextLoginHistory,
              },
            }),
          ]),
          new Promise<void>((resolve) => setTimeout(resolve, 1800)),
        ]);

        const { token, expiresAt } = issueSessionToken({
          userid: matchedStaff.userid,
          username: matchedStaff.username,
          fullName: matchedStaff.fullName,
          role: matchedStaff.mappedRole,
          grp_id: matchedStaff.grp_id,
          groupName: matchedStaff.groupName,
          groupCode: matchedStaff.groupCode,
          branch: matchedStaff.branch,
          permissions: matchedStaff.permissions,
        });
        setAdminSessionCookie(req, res, token);

        return res.json({
          success: true,
          token,
          expiresAt,
          user: {
            userid: matchedStaff.userid,
            username: matchedStaff.username,
            fullName: matchedStaff.fullName,
            email: matchedStaff.email,
            phone: matchedStaff.phone,
            address: matchedStaff.address || existingExtra.address || '',
            avatarUrl: matchedStaff.avatarUrl || existingExtra.avatarUrl || '',
            role: matchedStaff.mappedRole,
            grp_id: matchedStaff.grp_id,
            groupName: matchedStaff.groupName,
            groupCode: matchedStaff.groupCode,
            branch: matchedStaff.branch,
            permissions: matchedStaff.permissions,
          },
        });
      }

      if (envPasscode && timingSafeStringEqual(rawPassword, envPasscode)) {
        const pKey = getProfileKey(rawUsername);
        const existingExtra = profilesStore[pKey] || {};
        const { token, expiresAt } = issueSessionToken({
          username: rawUsername,
          fullName: rawUsername,
          role: 'admin',
          groupName: 'ผู้ดูแลระบบ (Server Passcode)',
          permissions: ALL_CANONICAL_MENU_LABELS,
        });
        setAdminSessionCookie(req, res, token);
        return res.json({
          success: true,
          token,
          expiresAt,
          user: {
            username: rawUsername,
            fullName: rawUsername,
            avatarUrl: existingExtra.avatarUrl || '',
            address: existingExtra.address || '',
            role: 'admin',
            groupName: 'ผู้ดูแลระบบ (Server Passcode)',
            permissions: ALL_CANONICAL_MENU_LABELS,
          },
        });
      }

      if (
        storedClaimed &&
        timingSafeStringEqual(rawUsername.toLowerCase(), storedClaimed.username.toLowerCase()) &&
        verifyScryptPassword(rawPassword, storedClaimed.salt, storedClaimed.hash)
      ) {
        const pKey = getProfileKey(storedClaimed.username);
        const existingExtra = profilesStore[pKey] || {};
        const { token, expiresAt } = issueSessionToken({
          username: storedClaimed.username,
          fullName: storedClaimed.username,
          role: storedClaimed.role,
          groupName: 'ผู้ดูแลระบบ (Super Administrator)',
          permissions: ALL_CANONICAL_MENU_LABELS,
        });
        setAdminSessionCookie(req, res, token);
        return res.json({
          success: true,
          token,
          expiresAt,
          user: {
            username: storedClaimed.username,
            fullName: storedClaimed.username,
            avatarUrl: existingExtra.avatarUrl || '',
            address: existingExtra.address || '',
            role: storedClaimed.role,
            groupName: 'ผู้ดูแลระบบ (Super Administrator)',
            permissions: ALL_CANONICAL_MENU_LABELS,
          },
        });
      }

      if (!envPasscode && directory.staff.length === 0 && !storedClaimed) {
        return res.status(403).json({
          success: false,
          needsSetup: true,
          error: 'ยังไม่ได้ตั้งค่าบัญชีผู้ดูแลระบบครั้งแรก กรุณาตั้งค่าบัญชีก่อนเข้าสู่ระบบ',
        });
      }

      return res.status(401).json({
        success: false,
        error: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง',
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการตรวจสอบสิทธิ์ผู้ใช้งานระบบ',
      });
    }
  }

  if (action === 'profile' && method === 'GET') {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนดูข้อมูลส่วนตัว' });
    }

    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore(),
      ]);

      const matchedStaff = directory.staff.find(
        (s) =>
          (session.userid && s.userid === session.userid) ||
          s.username.toLowerCase() === session.sub.toLowerCase()
      );

      const effectiveUsername = matchedStaff?.username || session.sub;
      const extra = profilesStore[getProfileKey(effectiveUsername)] || {};
      const resolvedEditHistory =
        matchedStaff && matchedStaff.editHistory.length > 0
          ? matchedStaff.editHistory
          : Array.isArray(extra.editHistory)
            ? extra.editHistory
            : [];
      const resolvedLoginHistory =
        matchedStaff && matchedStaff.loginHistory.length > 0
          ? matchedStaff.loginHistory
          : Array.isArray(extra.loginHistory)
            ? extra.loginHistory
            : [];

      return res.json({
        success: true,
        profile: {
          userid: matchedStaff?.userid ?? session.userid ?? 0,
          username: effectiveUsername,
          fullName: matchedStaff?.fullName || session.fullName || effectiveUsername,
          email: matchedStaff?.email || '',
          phone: matchedStaff?.phone || '',
          address: matchedStaff?.address || extra.address || '',
          avatarUrl: matchedStaff?.avatarUrl || extra.avatarUrl || '',
          role: matchedStaff?.mappedRole || session.role,
          grp_id: matchedStaff?.grp_id ?? session.grp_id,
          groupName: matchedStaff?.groupName || session.groupName || '',
          groupCode: matchedStaff?.groupCode || session.groupCode || '',
          branch: matchedStaff?.branch || session.branch || 'ทุกสาขา',
          status: matchedStaff?.suspended ? 'ระงับชั่วคราว' : 'ใช้งานปกติ',
          suspended: Boolean(matchedStaff?.suspended),
          lastLogin: matchedStaff?.lastLogin || '',
          permissions: matchedStaff
            ? matchedStaff.permissions
            : session.permissions || ALL_CANONICAL_MENU_LABELS,
          editHistory: resolvedEditHistory,
          loginHistory: resolvedLoginHistory,
        },
      });
    } catch {
      return res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลโปรไฟล์ได้' });
    }
  }

  if (action === 'profile' && method === 'PUT') {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนแก้ไขข้อมูลส่วนตัว' });
    }

    const fullName = String(req.body?.fullName ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const email = String(req.body?.email ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const avatarCheck = validateAvatarInput(req.body?.avatarUrl);

    if (!fullName || fullName.length > 120) {
      return res.status(400).json({
        success: false,
        error: 'กรุณาระบุชื่อ-นามสกุลผู้ใช้งาน (1–120 ตัวอักษร)',
      });
    }
    if (phone.length > 40) {
      return res.status(400).json({ success: false, error: 'เบอร์โทรศัพท์ยาวเกินกำหนด' });
    }
    if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return res.status(400).json({ success: false, error: 'รูปแบบอีเมลไม่ถูกต้อง' });
    }
    if (address.length > 500) {
      return res.status(400).json({ success: false, error: 'ที่อยู่ต้องไม่เกิน 500 ตัวอักษร' });
    }
    if (!avatarCheck.valid) {
      return res.status(400).json({ success: false, error: avatarCheck.error });
    }

    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore(),
      ]);

      const matchedStaff = directory.staff.find(
        (s) =>
          (session.userid && s.userid === session.userid) ||
          s.username.toLowerCase() === session.sub.toLowerCase()
      );

      const effectiveUsername = matchedStaff?.username || session.sub;
      const nowIso = new Date().toISOString();
      const { firstName, lastName } = splitFullName(fullName);

      const changedFields: string[] = [];
      if (matchedStaff && matchedStaff.fullName !== fullName) changedFields.push('ชื่อ-นามสกุล');
      if (matchedStaff && matchedStaff.phone !== phone) changedFields.push('เบอร์โทร');
      if (matchedStaff && matchedStaff.email !== email) changedFields.push('อีเมล');

      const pKey = getProfileKey(effectiveUsername);
      const existingExtra = profilesStore[pKey] || {};
      const prevAddress = matchedStaff?.address || existingExtra.address || '';
      const prevAvatarUrl = matchedStaff?.avatarUrl || existingExtra.avatarUrl || '';
      if (prevAddress !== address) changedFields.push('ที่อยู่');
      if (prevAvatarUrl !== avatarCheck.value) changedFields.push('รูปประจำตัว');

      const prevEditHistory =
        matchedStaff && matchedStaff.editHistory.length > 0
          ? matchedStaff.editHistory
          : Array.isArray(existingExtra.editHistory)
            ? existingExtra.editHistory
            : [];
      const prevLoginHistory =
        matchedStaff && matchedStaff.loginHistory.length > 0
          ? matchedStaff.loginHistory
          : Array.isArray(existingExtra.loginHistory)
            ? existingExtra.loginHistory
            : [];

      const nextEditHistory: StaffProfileHistoryEntry[] = [
        {
          id: `edit_${Date.now()}`,
          at: nowIso,
          action: 'แก้ไขข้อมูลส่วนตัว',
          summary:
            changedFields.length > 0
              ? `อัปเดต ${changedFields.join(', ')}`
              : 'บันทึกข้อมูลโปรไฟล์ส่วนตัว',
        },
        ...prevEditHistory,
      ].slice(0, 50);

      if (matchedStaff) {
        const { error: updateErr } = await supabase
          .from('staff')
          .update({
            first_name: firstName,
            last_name: lastName,
            email,
            phone,
            last_change_dt: nowIso,
          })
          .eq('userid', matchedStaff.userid);

        if (updateErr) {
          return res.status(500).json({
            success: false,
            error: 'ไม่สามารถบันทึกข้อมูลลงตารางผู้ใช้งานระบบ (staff) ได้',
          });
        }

        await updateStaffExtendedColumns(matchedStaff.userid, {
          avatar_url: avatarCheck.value,
          address,
          edit_history: nextEditHistory,
          login_history: prevLoginHistory,
        });
      }

      try {
        const existingUsers = await getConfigValue<any[]>('system_users');
        if (Array.isArray(existingUsers)) {
          const nextUsers = existingUsers.map((u: any) => {
            if (
              String(u?.username || '').trim().toLowerCase() === effectiveUsername.toLowerCase() ||
              (matchedStaff && Number(u?.userid) === matchedStaff.userid)
            ) {
              return {
                ...u,
                fullName,
                email,
                phone,
                address,
                avatarUrl: avatarCheck.value,
              };
            }
            return u;
          });
          await saveConfigValue('system_users', nextUsers);
        }
      } catch {
        // Non-fatal mirror sync
      }

      const nextProfileExtra: StaffProfileExtra = {
        ...existingExtra,
        avatarUrl: avatarCheck.value,
        address,
        editHistory: nextEditHistory,
        loginHistory: prevLoginHistory,
      };
      await saveStaffProfilesStore({
        ...profilesStore,
        [pKey]: nextProfileExtra,
      });

      const effectivePerms = matchedStaff
        ? matchedStaff.permissions
        : session.permissions || ALL_CANONICAL_MENU_LABELS;

      const { token, expiresAt } = issueSessionToken({
        userid: matchedStaff?.userid ?? session.userid,
        username: effectiveUsername,
        fullName,
        role: matchedStaff?.mappedRole || session.role,
        grp_id: matchedStaff?.grp_id ?? session.grp_id,
        groupName: matchedStaff?.groupName || session.groupName || '',
        groupCode: matchedStaff?.groupCode || session.groupCode || '',
        branch: matchedStaff?.branch || session.branch || 'ทุกสาขา',
        permissions: effectivePerms,
      });
      setAdminSessionCookie(req, res, token);

      return res.json({
        success: true,
        token,
        expiresAt,
        profile: {
          userid: matchedStaff?.userid ?? session.userid ?? 0,
          username: effectiveUsername,
          fullName,
          email,
          phone,
          address,
          avatarUrl: avatarCheck.value,
          role: matchedStaff?.mappedRole || session.role,
          grp_id: matchedStaff?.grp_id ?? session.grp_id,
          groupName: matchedStaff?.groupName || session.groupName || '',
          groupCode: matchedStaff?.groupCode || session.groupCode || '',
          branch: matchedStaff?.branch || session.branch || 'ทุกสาขา',
          status: matchedStaff?.suspended ? 'ระงับชั่วคราว' : 'ใช้งานปกติ',
          suspended: Boolean(matchedStaff?.suspended),
          lastLogin: nowIso,
          permissions: effectivePerms,
          editHistory: nextEditHistory,
          loginHistory: prevLoginHistory,
        },
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลส่วนตัว',
      });
    }
  }

  if (action === 'change-password' && method === 'POST') {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบก่อนเปลี่ยนรหัสผ่าน' });
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword) {
      return res.status(400).json({ success: false, error: 'กรุณากรอกรหัสผ่านปัจจุบัน' });
    }
    if (newPassword.length < MIN_STAFF_PASSWORD_LENGTH || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        error: `กรุณากำหนดรหัสผ่านใหม่อย่างน้อย ${MIN_STAFF_PASSWORD_LENGTH} ตัวอักษร`,
      });
    }

    try {
      const [directory, storedClaimed, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential(),
        loadStaffProfilesStore(),
      ]);

      const matchedStaff = directory.staff.find(
        (s) =>
          (session.userid && s.userid === session.userid) ||
          s.username.toLowerCase() === session.sub.toLowerCase()
      );

      if (!matchedStaff) {
        if (
          storedClaimed &&
          timingSafeStringEqual(session.sub.toLowerCase(), storedClaimed.username.toLowerCase())
        ) {
          if (!verifyScryptPassword(currentPassword, storedClaimed.salt, storedClaimed.hash)) {
            return res.status(401).json({ success: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
          }
          const { salt, hash } = hashPasswordScrypt(newPassword);
          await saveConfigValue(PRIVATE_AUTH_CONFIG_KEY, { ...storedClaimed, salt, hash });
          return res.json({ success: true });
        }
        return res.status(400).json({
          success: false,
          error: 'บัญชีนี้ใช้รหัสผ่านจากเซิร์ฟเวอร์ (ADMIN_PASSCODE) ไม่สามารถเปลี่ยนจากหน้านี้ได้',
        });
      }

      const envPasscode = getEnvAdminPasscode();
      const verified =
        verifyStoredStaffPassword(currentPassword, matchedStaff.pwd).valid ||
        Boolean(envPasscode && timingSafeStringEqual(currentPassword, envPasscode));

      if (!verified) {
        return res.status(401).json({
          success: false,
          error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
        });
      }

      const nowIso = new Date().toISOString();
      const hashedPwd = hashPasswordScryptString(newPassword);
      const { error } = await supabase
        .from('staff')
        .update({ pwd: hashedPwd, last_change_dt: nowIso })
        .eq('userid', matchedStaff.userid);

      if (error) {
        const isTooLong =
          error.code === '22001' || String(error.message || '').toLowerCase().includes('too long');
        return res.status(500).json({
          success: false,
          error: isTooLong
            ? 'คอลัมน์ pwd ในตาราง staff สั้นเกินไป กรุณารันคำสั่ง SQL: ALTER TABLE public.staff ALTER COLUMN pwd TYPE TEXT;'
            : 'ไม่สามารถอัปเดตรหัสผ่านใหม่ลงฐานข้อมูลได้',
        });
      }

      const pKey = getProfileKey(matchedStaff.username);
      const existingExtra = profilesStore[pKey] || {};
      const prevEditHistory =
        matchedStaff.editHistory.length > 0
          ? matchedStaff.editHistory
          : Array.isArray(existingExtra.editHistory)
            ? existingExtra.editHistory
            : [];
      const nextEditHistory: StaffProfileHistoryEntry[] = [
        {
          id: `pwd_${Date.now()}`,
          at: nowIso,
          action: 'เปลี่ยนรหัสผ่าน',
          summary: 'เปลี่ยนรหัสผ่านเข้าสู่ระบบด้วยตนเอง (เข้ารหัส scrypt)',
        },
        ...prevEditHistory,
      ].slice(0, 50);

      await updateStaffExtendedColumns(matchedStaff.userid, {
        edit_history: nextEditHistory,
      });
      await saveStaffProfilesStore({
        ...profilesStore,
        [pKey]: { ...existingExtra, editHistory: nextEditHistory },
      });

      const lastPasswordResetLabel = new Date(nowIso).toLocaleDateString('th-TH');
      try {
        const existingUsers = await getConfigValue<any[]>('system_users');
        if (Array.isArray(existingUsers)) {
          const nextUsers = existingUsers.map((u: any) => {
            if (
              String(u?.username || '').trim().toLowerCase() === matchedStaff.username.toLowerCase() ||
              Number(u?.userid) === matchedStaff.userid
            ) {
              const { password: _pwd, pwd: _rawPwd, ...rest } = u || {};
              return {
                ...rest,
                lastPasswordReset: lastPasswordResetLabel,
                passwordUpdatedAt: nowIso,
              };
            }
            return u;
          });
          await saveConfigValue('system_users', nextUsers);
        }
      } catch {
        // Non-fatal mirror sync
      }

      return res.json({
        success: true,
        editHistory: nextEditHistory,
        passwordUpdatedAt: nowIso,
        lastPasswordReset: lastPasswordResetLabel,
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการเปลี่ยนรหัสผ่าน',
      });
    }
  }

  if (action === 'staff-profiles' && method === 'GET') {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore(),
      ]);
      const safeMap: Record<
        string,
        { avatarUrl?: string; address?: string; lastPasswordReset?: string; passwordUpdatedAt?: string }
      > = {};
      const getLatestPwdAt = (hist?: StaffProfileHistoryEntry[]): string => {
        if (!Array.isArray(hist)) return '';
        const found = hist.find((h) => String(h?.action || '').includes('รหัสผ่าน'));
        return found?.at ? String(found.at) : '';
      };
      for (const [k, v] of Object.entries(profilesStore)) {
        const pwdAt = getLatestPwdAt(v?.editHistory);
        safeMap[k] = {
          avatarUrl: v?.avatarUrl || '',
          address: v?.address || '',
          ...(pwdAt
            ? {
                passwordUpdatedAt: pwdAt,
                lastPasswordReset: new Date(pwdAt).toLocaleDateString('th-TH'),
              }
            : {}),
        };
      }
      for (const s of directory.staff) {
        const key = getProfileKey(s.username);
        const existing = safeMap[key] || {};
        const pwdAt = getLatestPwdAt(s.editHistory) || existing.passwordUpdatedAt || '';
        safeMap[key] = {
          avatarUrl: s.avatarUrl || existing.avatarUrl || '',
          address: s.address || existing.address || '',
          ...(pwdAt
            ? {
                passwordUpdatedAt: pwdAt,
                lastPasswordReset: new Date(pwdAt).toLocaleDateString('th-TH'),
              }
            : {}),
        };
      }
      return res.json({ success: true, profiles: safeMap });
    } catch {
      return res.status(500).json({ success: false, error: 'Failed to load staff profiles' });
    }
  }

  if (action === 'staff-password' && method === 'POST') {
    const session = verifyAdminBearerToken(req);
    if (!session || session.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'เฉพาะผู้ดูแลระบบและบรรณารักษ์ที่มีสิทธิ์เท่านั้นจึงจะเปลี่ยนรหัสผ่านบัญชีผู้ใช้งานระบบได้',
      });
    }

    const userid = Number(req.body?.userid || 0);
    const username = String(req.body?.username || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    if (!userid && !username) {
      return res.status(400).json({
        success: false,
        error: 'กรุณาระบุบัญชีผู้ใช้งานที่ต้องการตั้งรหัสผ่าน',
      });
    }
    if (newPassword.length < MIN_STAFF_PASSWORD_LENGTH || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        error: `กรุณากำหนดรหัสผ่านอย่างน้อย ${MIN_STAFF_PASSWORD_LENGTH} ตัวอักษร`,
      });
    }

    try {
      const nowIso = new Date().toISOString();
      const hashedPwd = hashPasswordScryptString(newPassword);
      let query = supabase
        .from('staff')
        .update({ pwd: hashedPwd, last_change_dt: nowIso });

      if (userid > 0) {
        query = query.eq('userid', userid);
      } else {
        query = query.ilike('username', username);
      }

      const { error } = await query;
      if (error) {
        const isTooLong =
          error.code === '22001' || String(error.message || '').toLowerCase().includes('too long');
        return res.status(500).json({
          success: false,
          error: isTooLong
            ? 'คอลัมน์ pwd ในตาราง staff สั้นเกินไป กรุณารันคำสั่ง SQL: ALTER TABLE public.staff ALTER COLUMN pwd TYPE TEXT;'
            : 'ไม่สามารถบันทึกรหัสผ่านที่เข้ารหัสลงฐานข้อมูลได้',
        });
      }

      const lastPasswordResetLabel = new Date(nowIso).toLocaleDateString('th-TH');
      try {
        const existingUsers = await getConfigValue<any[]>('system_users');
        if (Array.isArray(existingUsers)) {
          const nextUsers = existingUsers.map((u: any) => {
            const matchById = userid > 0 && Number(u?.userid) === userid;
            const matchByName =
              Boolean(username) &&
              String(u?.username || '').trim().toLowerCase() === username.toLowerCase();
            if (matchById || matchByName) {
              const { password: _pwd, pwd: _rawPwd, ...rest } = u || {};
              return {
                ...rest,
                lastPasswordReset: lastPasswordResetLabel,
                passwordUpdatedAt: nowIso,
              };
            }
            return u;
          });
          await saveConfigValue('system_users', nextUsers);
        }
      } catch {
        // Non-fatal mirror sync
      }

      return res.json({
        success: true,
        passwordUpdatedAt: nowIso,
        lastPasswordReset: lastPasswordResetLabel,
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการบันทึกรหัสผ่านผู้ใช้งานระบบ',
      });
    }
  }

  if (action === 'logout' && method === 'POST') {
    const session = verifyAdminBearerToken(req);
    if (session?.jti) {
      revokedTokenIds.add(session.jti);
    }
    clearAdminSessionCookie(req, res);
    return res.json({ success: true });
  }

  // Self-contained OPAC Member Portal & Public Scan/Search Analytics actions
  const handledByOpac = await handleVercelOpacMemberAndAnalytics(action, method, req, res, supabase);
  if (handledByOpac) {
    return;
  }

  return res.status(404).json({ success: false, error: 'Auth endpoint not found' });
  } catch (err: any) {
    console.error('[api/auth/admin] Unhandled error:', err);
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'เกิดข้อผิดพลาดภายในระบบตรวจสอบสิทธิ์ กรุณาลองใหม่อีกครั้ง',
      });
    }
  }
}

// ============================================================================
// SELF-CONTAINED OPAC MEMBER PORTAL & ANALYTICS HANDLERS (Vercel parity)
// ============================================================================

const OPAC_EMPTY_MD5 = 'd41d8cd98f00b204e9800998ecf8427e';
const OPAC_MEMBER_PROFILES_KEY = 'member_profiles_audit';
const OPAC_MAX_AVATAR_LEN = 350_000;
const OPAC_MIN_MEMBER_PWD_LEN = 4;
const OPAC_BOOKS_SAFE_SELECT =
  'id, title, subtitle, author, isbn, barcode, accession_no, call_number, ddc, publication_year, category, resource_type, cover_image, status, library_branch, storage_location, updated_at';
// Lightweight projection for notification checks (omits cover_image to minimize Supabase Egress)
const OPAC_BOOKS_LITE_SELECT =
  'id, title, author, barcode, accession_no, call_number, ddc, publication_year, category, resource_type, status, storage_location, updated_at';

function opacBangkokTodayYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || String(new Date().getFullYear());
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function opacNormalizeYmd(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    let yr = parseInt(isoMatch[1], 10);
    if (yr >= 2400) yr -= 543;
    return `${yr}-${String(parseInt(isoMatch[2], 10)).padStart(2, '0')}-${String(parseInt(isoMatch[3], 10)).padStart(2, '0')}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    let yr = parseInt(dmyMatch[3], 10);
    if (yr >= 2400) yr -= 543;
    return `${yr}-${String(parseInt(dmyMatch[2], 10)).padStart(2, '0')}-${String(parseInt(dmyMatch[1], 10)).padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function opacDiffDays(fromYmd: string, toYmd: string): number {
  const a = new Date(`${fromYmd}T00:00:00Z`).getTime();
  const b = new Date(`${toYmd}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

interface OpacLibraryCalendarData {
  settingsRow: any;
  calRows: any[];
  holidaysConfig: any[];
  adminLibSettings: any;
}

async function opacFetchLibraryCalendar(
  supabase: SupabaseClient,
  prefetched?: { settingsRow?: any; holidaysConfig?: any[]; adminLibSettings?: any }
): Promise<OpacLibraryCalendarData> {
  const needSettings = prefetched?.settingsRow === undefined;
  const needCfg = prefetched?.holidaysConfig === undefined || prefetched?.adminLibSettings === undefined;
  const [setRes, calRes, cfgRes] = await Promise.all([
    needSettings
      ? supabase.from('settings').select('*').limit(1).then((r) => r, () => ({ data: [] as any[] }))
      : Promise.resolve({ data: prefetched?.settingsRow ? [prefetched.settingsRow] : [] }),
    supabase
      .from('calendar')
      .select('create_dt, skip_fine, branch')
      .then((r) => r, () => ({ data: [] as any[] })),
    needCfg
      ? supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['holidays', 'library_settings'])
          .then((r) => r, () => ({ data: [] as any[] }))
      : Promise.resolve({ data: [] as any[] }),
  ]);

  let holidaysConfig = Array.isArray(prefetched?.holidaysConfig) ? prefetched!.holidaysConfig : [];
  let adminLibSettings = prefetched?.adminLibSettings ?? null;
  for (const row of cfgRes.data || []) {
    if (row.config_key === 'holidays' && Array.isArray(row.config_value)) {
      holidaysConfig = row.config_value;
    } else if (row.config_key === 'library_settings' && row.config_value && typeof row.config_value === 'object') {
      adminLibSettings = row.config_value;
    }
  }
  const settingsRow = Array.isArray(setRes.data) && setRes.data.length > 0 ? setRes.data[0] : null;
  const calRows = Array.isArray(calRes.data) ? calRes.data : [];
  return { settingsRow, calRows, holidaysConfig, adminLibSettings };
}

function opacCountOverdueFineDays(
  dueYmd: string,
  todayYmd: string,
  cal: OpacLibraryCalendarData | null | undefined,
  libraryBranch?: string | null
): number {
  if (!dueYmd || !todayYmd || todayYmd <= dueYmd) return 0;
  if (!cal) return Math.max(0, opacDiffDays(dueYmd, todayYmd));

  const bookBranch = String(libraryBranch || '').trim();
  const fineHolidaySet = new Set<string>();

  for (const h of cal.calRows || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = opacNormalizeYmd(h?.create_dt);
    if (!ymd) continue;
    if (h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }
  for (const h of cal.holidaysConfig || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = opacNormalizeYmd(h?.date || h?.create_dt);
    if (!ymd) continue;
    if (h?.skipFine !== false && h?.skip_fine !== false) fineHolidaySet.add(ymd);
  }

  const closedWeekdays = new Set<number>();
  const adminLibSettings = cal.adminLibSettings;
  const settingsRow = cal.settingsRow;
  if (adminLibSettings?.workingDays && typeof adminLibSettings.workingDays === 'object') {
    const wd = adminLibSettings.workingDays;
    if (wd.sunday === false) closedWeekdays.add(0);
    if (wd.monday === false) closedWeekdays.add(1);
    if (wd.tuesday === false) closedWeekdays.add(2);
    if (wd.wednesday === false) closedWeekdays.add(3);
    if (wd.thursday === false) closedWeekdays.add(4);
    if (wd.friday === false) closedWeekdays.add(5);
    if (wd.saturday === false) closedWeekdays.add(6);
  } else if (settingsRow) {
    if (String(settingsRow.opensunday || 'N').toUpperCase() === 'N') closedWeekdays.add(0);
    if (String(settingsRow.openmonday || 'Y').toUpperCase() === 'N') closedWeekdays.add(1);
    if (String(settingsRow.opentuesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(2);
    if (String(settingsRow.openwednesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(3);
    if (String(settingsRow.openthursday || 'Y').toUpperCase() === 'N') closedWeekdays.add(4);
    if (String(settingsRow.openfriday || 'Y').toUpperCase() === 'N') closedWeekdays.add(5);
    if (String(settingsRow.opensaturday || 'N').toUpperCase() === 'N') closedWeekdays.add(6);
  }

  const useHolidayForFine =
    adminLibSettings?.useHolidayForFine !== undefined
      ? Boolean(adminLibSettings.useHolidayForFine)
      : settingsRow
        ? String(settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
        : true;

  let overdueDays = 0;
  const cursor = new Date(`${dueYmd}T00:00:00Z`);
  const end = new Date(`${todayYmd}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) return 0;
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  let safety = 0;
  while (cursor <= end && safety < 3650) {
    const curYmd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    const skipThisDay = useHolidayForFine && (fineHolidaySet.has(curYmd) || closedWeekdays.has(dow));
    if (!skipThisDay) overdueDays += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return overdueDays;
}

function opacAddDays(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return opacBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, days));
  return dt.toISOString().slice(0, 10);
}

function opacCalculateDueDateWithCalendar(
  baseYmd: string,
  loanDays: number,
  cal: OpacLibraryCalendarData | null | undefined,
  libraryBranch?: string | null
): string {
  const rawDue = opacAddDays(baseYmd, Math.max(1, loanDays));
  if (!cal) return rawDue;

  const adminLibSettings = cal.adminLibSettings;
  const settingsRow = cal.settingsRow;
  const useHolidayForReturnDate =
    adminLibSettings?.useHolidayForReturnDate !== undefined
      ? Boolean(adminLibSettings.useHolidayForReturnDate)
      : settingsRow
        ? String(settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
        : true;
  if (!useHolidayForReturnDate) return rawDue;

  const bookBranch = String(libraryBranch || '').trim();
  const returnHolidaySet = new Set<string>();
  for (const h of cal.calRows || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = opacNormalizeYmd(h?.create_dt);
    if (ymd) returnHolidaySet.add(ymd);
  }
  for (const h of cal.holidaysConfig || []) {
    const hBranch = String(h?.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = opacNormalizeYmd(h?.date || h?.create_dt);
    if (ymd && h?.skipReturnDate !== false) returnHolidaySet.add(ymd);
  }

  const closedWeekdays = new Set<number>();
  if (adminLibSettings?.workingDays && typeof adminLibSettings.workingDays === 'object') {
    const wd = adminLibSettings.workingDays;
    if (wd.sunday === false) closedWeekdays.add(0);
    if (wd.monday === false) closedWeekdays.add(1);
    if (wd.tuesday === false) closedWeekdays.add(2);
    if (wd.wednesday === false) closedWeekdays.add(3);
    if (wd.thursday === false) closedWeekdays.add(4);
    if (wd.friday === false) closedWeekdays.add(5);
    if (wd.saturday === false) closedWeekdays.add(6);
  } else if (settingsRow) {
    if (String(settingsRow.opensunday || 'N').toUpperCase() === 'N') closedWeekdays.add(0);
    if (String(settingsRow.openmonday || 'Y').toUpperCase() === 'N') closedWeekdays.add(1);
    if (String(settingsRow.opentuesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(2);
    if (String(settingsRow.openwednesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(3);
    if (String(settingsRow.openthursday || 'Y').toUpperCase() === 'N') closedWeekdays.add(4);
    if (String(settingsRow.openfriday || 'Y').toUpperCase() === 'N') closedWeekdays.add(5);
    if (String(settingsRow.opensaturday || 'N').toUpperCase() === 'N') closedWeekdays.add(6);
  }

  const cursor = new Date(`${rawDue}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime())) return rawDue;
  let safety = 0;
  while (safety < 60) {
    const curYmd = cursor.toISOString().slice(0, 10);
    if (!returnHolidaySet.has(curYmd) && !closedWeekdays.has(cursor.getUTCDay())) {
      return curYmd;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety += 1;
  }
  return cursor.toISOString().slice(0, 10);
}

function opacShiftDays(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return opacBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function opacDbDatetime(isoOrDate?: string | null): string {
  return formatBangkokDbDatetime(isoOrDate);
}

function opacFormatAcc(val: unknown): string {
  const raw = String(val || '').trim();
  if (!raw || raw === '-') return '';
  if (/^\d+$/.test(raw) && raw.length < 10) return raw.padStart(10, '0');
  if (/^b\d+$/i.test(raw)) return raw.slice(1).padStart(10, '0');
  return raw;
}

function opacHashPositiveInt(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

function opacResolveBookIds(book: any): { bibid: number; copyid: number } {
  const accRaw = opacFormatAcc(book?.accession_no) || String(book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = digits.length > 0 && digits.length <= 8 ? parseInt(digits, 10) : 0;
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = opacHashPositiveInt(String(book?.id || accRaw || Date.now()));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid).trim().toLowerCase();
  const bibid = book?.isbn || book?.title ? opacHashPositiveInt(bibKey) : copyid;
  return { bibid, copyid };
}

const OPAC_THAI_CONSONANT_TABLE: Record<string, number> = {
  ก: 1, ข: 1, ค: 1, ฆ: 1, ง: 2, จ: 2, ฉ: 2, ช: 2, ซ: 2, ฌ: 2,
  ญ: 3, ฎ: 3, ฏ: 3, ฐ: 3, ฑ: 3, ฒ: 3, ณ: 4, ด: 4, ต: 4, ถ: 4, ท: 4, ธ: 4,
  น: 5, บ: 5, ป: 5, ผ: 5, ฝ: 5, พ: 6, ฟ: 6, ภ: 6, ม: 6, ย: 6,
  ร: 7, ล: 7, ว: 7, ศ: 8, ษ: 8, ส: 8, ห: 9, ฬ: 9, อ: 9, ฮ: 9, ฤ: 1, ฦ: 1,
};
const OPAC_THAI_VOWEL_TABLE: Record<string, number> = {
  ะ: 1, 'ั': 1, า: 2, ำ: 2, 'ิ': 3, 'ี': 3, 'ึ': 3, 'ื': 3, 'ุ': 4, 'ู': 4,
  เ: 5, แ: 8, โ: 8, ใ: 9, ไ: 9,
};
const OPAC_FRONT_VOWELS = ['เ', 'แ', 'โ', 'ใ', 'ไ'];

function opacGenerateThaiCutter(author: string, title: string): string {
  let cleanAuthor = (author || '').trim();
  cleanAuthor = cleanAuthor
    .replace(/^(นาย|นาง|นางสาว|ดร\.|ศ\.|รศ\.|ผศ\.|หม่อม|ม\.ร\.ว\.|ม\.ล\.|อาจารย์|พี่|ป้า|น้า|ลุง|ครู)/g, '')
    .trim();
  let targetChars = cleanAuthor.replace(/[^\u0E00-\u0E7Fa-zA-Z]/g, '').split('');
  if (targetChars.length === 0) {
    targetChars = (title || '')
      .replace(/^[0-9\s"“'‘\(\[\{]+/g, '')
      .replace(/[^\u0E00-\u0E7Fa-zA-Z]/g, '')
      .split('');
  }
  if (targetChars.length === 0) return 'ม1000ก';
  const digitsArray: number[] = [];
  const c0 = targetChars[0] || '';
  let initialChar = '';
  let startIndex = 1;
  if (OPAC_FRONT_VOWELS.includes(c0)) {
    initialChar = targetChars[1] || 'ก';
    digitsArray.push(OPAC_THAI_VOWEL_TABLE[c0] || 5);
    startIndex = 2;
  } else {
    initialChar = c0;
    startIndex = 1;
  }
  for (let i = startIndex; i < targetChars.length && digitsArray.length < 4; i++) {
    const ch = targetChars[i];
    if (ch === '์' || ch === '็' || ch === '่' || ch === '้' || ch === '๊' || ch === '๋') continue;
    const code = OPAC_THAI_VOWEL_TABLE[ch] !== undefined ? OPAC_THAI_VOWEL_TABLE[ch] : OPAC_THAI_CONSONANT_TABLE[ch];
    if (code !== undefined) digitsArray.push(code);
  }
  while (digitsArray.length < 4) {
    digitsArray.push(digitsArray.length < 2 ? 1 : 0);
  }
  let cleanTitle = (title || '').replace(/^[0-9\s"“'‘\(\[\{]+/g, '').trim();
  if (OPAC_FRONT_VOWELS.includes(cleanTitle.charAt(0))) cleanTitle = cleanTitle.substring(1);
  return `${initialChar}${digitsArray.slice(0, 4).join('')}${cleanTitle.charAt(0) || ''}`;
}

function opacComputeCopyNoMap(books: any[]): Map<string, number> {
  const groups = new Map<string, any[]>();
  for (const b of books || []) {
    const cleanIsbn = String(b?.isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
    const cleanTitle = String(b?.title || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();
    const key =
      cleanIsbn.length >= 10
        ? `isbn:${cleanIsbn}`
        : cleanTitle.length >= 3
          ? `title:${cleanTitle}`
          : `id:${String(b?.id || '')}`;
    const list = groups.get(key) || [];
    list.push(b);
    groups.set(key, list);
  }
  const parseAccNum = (b: any) => {
    const m = String(b?.accession_no || b?.barcode || '').match(/\d+/);
    return m ? parseInt(m[0], 10) : Number.MAX_SAFE_INTEGER;
  };
  const result = new Map<string, number>();
  for (const list of groups.values()) {
    list.sort((a, b) => {
      const n1 = parseAccNum(a);
      const n2 = parseAccNum(b);
      if (n1 !== n2) return n1 - n2;
      return String(a?.id || '').localeCompare(String(b?.id || ''));
    });
    list.forEach((b, idx) => {
      if (b?.id !== undefined && b?.id !== null) result.set(String(b.id), idx + 1);
    });
  }
  return result;
}

function opacFormatFullCallNumber(book: any, explicitCopyNo?: number | null): string {
  if (!book) return '';
  const invalidRe = /^(null|undefined|nan|-+|n\/a|none)$/i;
  const yearRe = /^(19\d{2}|20\d{2}|24\d{2}|25\d{2}|26\d{2})$/;
  const copyRe = /^(?:ฉ\.?|ฉบับ|c\.?)\s*(\d+)$/i;
  const volRe = /^(?:ล\.?|เล่ม|v\.?|vol\.?)\s*(\d+)$/i;

  const tokenize = (raw: unknown) =>
    String(raw ?? '')
      .trim()
      .replace(/(ฉ\.|ฉบับ|ล\.|เล่ม|v\.|vol\.|c\.)\s+(\d+)/gi, '$1$2')
      .replace(/\s+/g, ' ')
      .split(' ')
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !invalidRe.test(t));

  const callTokens = tokenize(book.call_number);
  const ddcTokens = tokenize(book.ddc);
  const subTokens = tokenize(book.call_sub);

  let ddcPart = '';
  let cutterPart = '';
  let yearPart = '';
  let volumePart = '';
  let copyPart = '';

  for (const tok of callTokens) {
    if (/^ม\.ป\.ป\.?$/.test(tok)) continue;
    const cm = tok.match(copyRe);
    if (cm) {
      copyPart = `ฉ.${parseInt(cm[1], 10)}`;
      continue;
    }
    const vm = tok.match(volRe);
    if (vm) {
      volumePart = `ล.${parseInt(vm[1], 10)}`;
      continue;
    }
    if (yearRe.test(tok)) {
      if (!yearPart) yearPart = tok;
      continue;
    }
    if (!ddcPart) {
      ddcPart = tok;
      continue;
    }
    if (!cutterPart) {
      cutterPart = tok;
      continue;
    }
  }

  if (!ddcPart && ddcTokens.length > 0) ddcPart = ddcTokens[0];
  if (!cutterPart && subTokens.length > 0) {
    const candidate = subTokens.find((t) => !yearRe.test(t) && !copyRe.test(t) && !volRe.test(t));
    if (candidate) cutterPart = candidate;
  }
  if (!cutterPart && (book.author || book.title)) {
    const cleanAuthor = String(book.author || '').trim();
    const cleanTitle = String(book.title || '').trim();
    if (cleanAuthor || cleanTitle) {
      const effectiveAuthor =
        cleanAuthor && cleanAuthor !== '-' && cleanAuthor !== 'ไม่ระบุผู้แต่ง' ? cleanAuthor : '';
      cutterPart = opacGenerateThaiCutter(effectiveAuthor, cleanTitle);
    }
  }
  if (!yearPart) {
    const yStr = String(book.publication_year ?? '').trim();
    if (yStr && !invalidRe.test(yStr) && yStr !== '0' && !/^ม\.ป\.ป\.?$/.test(yStr)) {
      const ym = yStr.match(/\b(2[456]\d{2}|19\d{2}|20\d{2})\b/);
      if (ym) yearPart = ym[1];
    }
  }
  if (typeof explicitCopyNo === 'number' && Number.isFinite(explicitCopyNo) && explicitCopyNo >= 1) {
    copyPart = `ฉ.${Math.floor(explicitCopyNo)}`;
  } else if (!copyPart) {
    const cn = Number(book.copy_no || 0);
    copyPart = `ฉ.${Number.isFinite(cn) && cn >= 1 ? Math.floor(cn) : 1}`;
  }

  return [ddcPart, cutterPart, yearPart, volumePart, copyPart].filter(Boolean).join(' ').trim();
}

function opacIsCheckedOut(status: unknown, statuses: any[]): boolean {
  const s = String(status || '').trim().toLowerCase();
  if (!s) return false;
  if (
    s === 'out' ||
    s === 'checked_out' ||
    s === 'borrowed' ||
    s === 'ยืมออก' ||
    s === 'ถูกยืม' ||
    s === 'ถูกยืมออก' ||
    s.includes('ยืมออก') ||
    s.includes('ถูกยืม')
  ) {
    return true;
  }
  for (const st of statuses || []) {
    const code = String(st?.code || '').trim().toLowerCase();
    const desc = String(st?.description || '').trim().toLowerCase();
    if (code === 'out' && (s === desc || s === code)) return true;
  }
  return false;
}

function opacApplyCopyMeta(book: any, copyMetadata: Record<string, any>): any {
  if (!book || !copyMetadata) return book;
  const rawAcc = String(book.accession_no || book.barcode || '').trim();
  const acc = opacFormatAcc(rawAcc);
  const meta =
    copyMetadata[book.id] ||
    (acc ? copyMetadata[`acc_${acc}`] : undefined) ||
    (rawAcc ? copyMetadata[`acc_${rawAcc}`] : undefined);
  if (!meta || typeof meta !== 'object') return book;
  return {
    ...book,
    due_date: book.due_date ? book.due_date : meta.due_date || '',
    checkout_date: book.checkout_date ? book.checkout_date : meta.checkout_date || '',
    borrower_name: book.borrower_name ? book.borrower_name : meta.borrower_name || '',
    borrower_grade: book.borrower_grade ? book.borrower_grade : meta.borrower_grade || '',
    borrower_id: book.borrower_id ? book.borrower_id : meta.borrower_id || '',
    checked_out_by: book.checked_out_by ? book.checked_out_by : meta.checked_out_by || '',
    max_hold_count:
      book.max_hold_count !== undefined && book.max_hold_count !== null
        ? Number(book.max_hold_count)
        : meta.max_hold_count !== undefined && meta.max_hold_count !== null
          ? Number(meta.max_hold_count)
          : 4,
    fine_per_day_custom:
      book.fine_per_day_custom !== undefined
        ? Boolean(book.fine_per_day_custom)
        : Boolean(meta.fine_per_day_custom),
    renewal_count:
      book.renewal_count !== undefined && book.renewal_count !== null
        ? Number(book.renewal_count)
        : Number(meta.renewal_count ?? 0),
    fine_per_day:
      book.fine_per_day !== undefined && book.fine_per_day !== null
        ? Number(book.fine_per_day)
        : meta.fine_per_day !== undefined && meta.fine_per_day !== null
          ? Number(meta.fine_per_day)
          : null,
  };
}

function opacSafeMember(row: any, classifyMap?: Map<number, string>) {
  const classification = Number(row?.classification || 1);
  const pre = row?.pre_name && row.pre_name !== 'ไม่ระบุ' ? String(row.pre_name).trim() : '';
  const first = String(row?.first_name || '').trim();
  const last = String(row?.last_name || '').trim();
  const fullName = `${pre}${first} ${last}`.trim() || String(row?.barcode_nmbr || `สมาชิก #${row?.mbrid || ''}`);
  const expRaw = String(row?.expdate || row?.expired_dt || '').trim();
  return {
    mbrid: Number(row?.mbrid || 0),
    barcode_nmbr: String(row?.barcode_nmbr || '').trim(),
    username: String(row?.username || row?.barcode_nmbr || '').trim(),
    pre_name: String(row?.pre_name || '').trim(),
    first_name: first,
    last_name: last,
    nickname: String(row?.nickname || '').trim(),
    fullName,
    classification,
    classifyDescription:
      String(row?.class || '').trim() ||
      classifyMap?.get(classification) ||
      (classification === 1 ? 'นักเรียน/นักศึกษา' : 'สมาชิกห้องสมุด'),
    class_name: String(row?.class || '').trim(),
    degree: String(row?.degree || '').trim(),
    academy: String(row?.academy || '').trim(),
    email: String(row?.email || '').trim(),
    home_phone: String(row?.home_phone || '').trim(),
    address: String(row?.address || '').trim(),
    image_url: String(row?.image_url || '').trim(),
    is_active: String(row?.is_active || 'Y').trim().toUpperCase(),
    create_dt: String(row?.create_dt || '').trim(),
    last_activity_dt: String(row?.last_activity_dt || '').trim(),
    expdate: expRaw,
    expired_dt: expRaw,
  };
}

function opacClassifyReaderGroup(rawDegree?: string | null, rawClass?: string | null): string {
  const deg = String(rawDegree || '').trim();
  const cls = String(rawClass || '').trim();
  const combined = `${deg} ${cls}`.trim();
  if (!deg || deg === '-') {
    if (/ศิษย์เก่า|ลาออก/.test(cls)) return cls;
    if (/นักศึกษา/.test(cls)) return 'นักศึกษา';
    if (/จบการศึกษา/.test(cls)) return 'จบการศึกษา';
    return 'บุคลากร';
  }

  if (/ศิษย์เก่า|ลาออก/.test(deg)) return deg;
  if (/นักศึกษา/.test(deg)) return deg;
  if (/จบการศึกษา/.test(deg)) return deg;

  const primaryMatch = deg.match(/ประถม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (primaryMatch) return `ประถมศึกษาปีที่ ${primaryMatch[1]}`;
  const shortPrimaryMatch = deg.match(/^ป\.?\s*(\d+)/);
  if (shortPrimaryMatch) return `ประถมศึกษาปีที่ ${shortPrimaryMatch[1]}`;

  const secondaryMatch = deg.match(/มัธยม(?:ศึกษา)?(?:ปีที่)?\s*(\d+)/);
  if (secondaryMatch) return `มัธยมศึกษาปีที่ ${secondaryMatch[1]}`;
  const shortSecondaryMatch = deg.match(/^ม\.?\s*(\d+)/);
  if (shortSecondaryMatch) return `มัธยมศึกษาปีที่ ${shortSecondaryMatch[1]}`;

  const kinderMatch = deg.match(/อนุบาล(?:ปีที่)?\s*(\d+)/);
  if (kinderMatch) return `อนุบาลปีที่ ${kinderMatch[1]}`;
  const shortKinderMatch = deg.match(/^อ\.?\s*(\d+)/);
  if (shortKinderMatch) return `อนุบาลปีที่ ${shortKinderMatch[1]}`;
  if (/เตรียมอนุบาล/.test(deg)) return 'เตรียมอนุบาล';

  const vocMatch = deg.match(/(ปวช\.?|ปวส\.?)\s*(\d+)/);
  if (vocMatch) return `${vocMatch[1].replace(/\.?$/, '.')} ${vocMatch[2]}`;

  if (/ศิษย์เก่า|ลาออก/.test(combined)) return deg;
  if (/นักศึกษา/.test(combined)) return 'นักศึกษา';
  if (/จบการศึกษา/.test(combined)) return 'จบการศึกษา';

  return 'บุคลากร';
}

async function opacFetchPagedTableLite(
  supabase: any,
  table: string,
  selectCols: string,
  applyFilter?: (q: any) => any,
  maxPages = 10
): Promise<any[]> {
  const pageSize = 1000;
  const rows: any[] = [];
  for (let page = 0; page < maxPages; page++) {
    try {
      let query: any = supabase.from(table).select(selectCols).range(page * pageSize, (page + 1) * pageSize - 1);
      if (applyFilter) query = applyFilter(query);
      const { data, error } = await query;
      if (error || !Array.isArray(data) || data.length === 0) break;
      rows.push(...data);
      if (data.length < pageSize) break;
    } catch {
      break;
    }
  }
  return rows;
}

async function opacComputeMemberReaderStats(params: {
  supabase: any;
  memberRow: any;
  memberBarcode: string;
  currentPhysicalBorrowsFloor: number;
  classifyMap: Map<number, string>;
  ebookRegistryFallback?: any[];
  readingLogsConfigFallback?: any[];
}): Promise<{
  overallReaderRank: number | null;
  overallReadersTotal: number;
  gradeReaderRank: number | null;
  gradeReadersTotal: number;
  readerGradeGroup: string;
  readingLogsCount: number;
}> {
  const {
    supabase,
    memberRow,
    memberBarcode,
    currentPhysicalBorrowsFloor,
    classifyMap,
    ebookRegistryFallback = [],
    readingLogsConfigFallback = [],
  } = params;

  const currentMbrid = Number(memberRow?.mbrid || 0);
  const currentGradeGroup = opacClassifyReaderGroup(
    memberRow?.degree || memberRow?.academy || memberRow?.workplace,
    memberRow?.class || classifyMap.get(Number(memberRow?.classification || 1))
  );

  const [allMembers, allBorrowHist, dbEbookLoans, dbReadingLogsRes] = await Promise.all([
    opacFetchPagedTableLite(supabase, 'member', 'mbrid, degree, academy, workplace, class, classification', undefined, 10),
    opacFetchPagedTableLite(
      supabase,
      'biblio_status_hist',
      'mbrid, status_cd',
      (q) => q.in('status_cd', ['out', 'rnw', 'OUT', 'RNW']),
      12
    ),
    opacFetchPagedTableLite(supabase, 'ebook_loans', 'id, mbrid', undefined, 6),
    supabase
      .from('reading_logs')
      .select('id, mbrid')
      .eq('mbrid', currentMbrid)
      .limit(500)
      .then((r: any) => (Array.isArray(r?.data) ? r.data : []), () => [] as any[]),
  ]);

  const groupByMbrid = new Map<number, string>();
  for (const m of allMembers) {
    const id = Number(m?.mbrid || 0);
    if (!id) continue;
    groupByMbrid.set(
      id,
      opacClassifyReaderGroup(
        m?.degree || m?.academy || m?.workplace,
        m?.class || classifyMap.get(Number(m?.classification || 1))
      )
    );
  }
  if (currentMbrid > 0) {
    groupByMbrid.set(currentMbrid, currentGradeGroup);
  }

  const borrowCountByMbrid = new Map<number, number>();
  for (const h of allBorrowHist) {
    const id = Number(h?.mbrid || 0);
    if (!id) continue;
    borrowCountByMbrid.set(id, (borrowCountByMbrid.get(id) || 0) + 1);
  }

  const seenEbookLoanIds = new Set<string>();
  let currentMemberEbookCount = 0;
  const countEbookRow = (row: any) => {
    const id = Number(row?.mbrid || 0);
    if (!id) return;
    const loanKey = String(row?.id || '').trim();
    if (loanKey) {
      if (seenEbookLoanIds.has(loanKey)) return;
      seenEbookLoanIds.add(loanKey);
    }
    borrowCountByMbrid.set(id, (borrowCountByMbrid.get(id) || 0) + 1);
    if (id === currentMbrid) currentMemberEbookCount += 1;
  };
  for (const row of dbEbookLoans) countEbookRow(row);
  if (Array.isArray(ebookRegistryFallback)) {
    for (const row of ebookRegistryFallback) countEbookRow(row);
  }

  if (currentMbrid > 0) {
    const floorTotal = Math.max(0, currentPhysicalBorrowsFloor) + currentMemberEbookCount;
    if (floorTotal > (borrowCountByMbrid.get(currentMbrid) || 0)) {
      borrowCountByMbrid.set(currentMbrid, floorTotal);
    }
  }

  const allScores: Array<{ mbrid: number; count: number; group: string }> = [];
  for (const [mbrid, count] of borrowCountByMbrid.entries()) {
    if (count <= 0) continue;
    allScores.push({
      mbrid,
      count,
      group: groupByMbrid.get(mbrid) || 'บุคลากร',
    });
  }

  const myCount = borrowCountByMbrid.get(currentMbrid) || 0;
  const overallReadersTotal = allScores.length;
  const overallReaderRank =
    myCount > 0 ? 1 + allScores.filter((s) => s.count > myCount).length : null;

  const sameGradeScores = allScores.filter((s) => s.group === currentGradeGroup);
  const gradeReadersTotal = sameGradeScores.length;
  const gradeReaderRank =
    myCount > 0 ? 1 + sameGradeScores.filter((s) => s.count > myCount).length : null;

  const seenReadingIds = new Set<string>();
  const barLower = String(memberBarcode || '').trim().toLowerCase();
  for (const r of dbReadingLogsRes) {
    seenReadingIds.add(String(r?.id || `db_${seenReadingIds.size}`));
  }
  if (Array.isArray(readingLogsConfigFallback)) {
    for (const r of readingLogsConfigFallback) {
      if (!r) continue;
      const matches =
        Number(r.mbrid || 0) === currentMbrid ||
        (Boolean(barLower) && String(r.barcode || r.member_barcode || '').trim().toLowerCase() === barLower);
      if (!matches) continue;
      seenReadingIds.add(String(r.id || `cfg_${seenReadingIds.size}`));
    }
  }

  return {
    overallReaderRank,
    overallReadersTotal,
    gradeReaderRank,
    gradeReadersTotal,
    readerGradeGroup: currentGradeGroup,
    readingLogsCount: seenReadingIds.size,
  };
}

function opacHashMemberPwdScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function opacVerifyMemberPwd(rawPassword: string, memberRow: any): boolean {
  if (!rawPassword) return false;
  const stored = String(memberRow?.password || '').trim();
  const barcode = String(memberRow?.barcode_nmbr || '').trim();
  const mbridStr = String(memberRow?.mbrid || '').trim();

  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    return parts.length === 3 ? verifyScryptPassword(rawPassword, parts[1], parts[2]) : false;
  }
  if (stored && stored.toLowerCase() !== OPAC_EMPTY_MD5) {
    if (/^[a-f0-9]{32}$/i.test(stored)) {
      const md5Hex = crypto.createHash('md5').update(rawPassword).digest('hex');
      return timingSafeStringEqual(md5Hex.toLowerCase(), stored.toLowerCase());
    }
    return timingSafeStringEqual(rawPassword, stored);
  }
  if (barcode && timingSafeStringEqual(rawPassword, barcode)) return true;
  if (mbridStr && timingSafeStringEqual(rawPassword, mbridStr)) return true;
  return false;
}

function opacValidateMemberAvatar(raw: unknown): { valid: boolean; value: string; error?: string } {
  const str = String(raw ?? '').trim();
  if (!str) return { valid: true, value: '' };
  if (/^preset:av_(0[1-9]|[12][0-9]|30)$/.test(str)) {
    return { valid: true, value: str };
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    if (str.length > OPAC_MAX_AVATAR_LEN) {
      return {
        valid: false,
        value: '',
        error: 'ขนาดไฟล์รูปประจำตัวใหญ่เกินไป กรุณาเลือกรูปภาพที่มีขนาดเล็กลง (ไม่เกิน 250 KB)',
      };
    }
    return { valid: true, value: str };
  }
  try {
    const parsed = new URL(str);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && str.length <= 1024) {
      return { valid: true, value: parsed.toString() };
    }
  } catch {
    // invalid URL
  }
  return {
    valid: false,
    value: '',
    error: 'รูปแบบรูปประจำตัวไม่ถูกต้อง รองรับเฉพาะรูปภาพ PNG, JPG, WebP หรือรูปประจำตัวมาตรฐานในระบบ',
  };
}

function opacVerifyMemberSession(req: any): { mbrid: number; barcode: string; fullName: string; jti: string } | null {
  const parsed = verifyRawBearerPayload(req);
  if (!parsed || parsed.role !== 'member') return null;
  if (typeof parsed.mbrid !== 'number' || parsed.mbrid <= 0) return null;
  if (!parsed.jti || revokedTokenIds.has(String(parsed.jti))) return null;
  if (typeof parsed.exp !== 'number' || Math.floor(Date.now() / 1000) >= parsed.exp) return null;
  return parsed as any;
}

async function opacLoadMemberAudit(supabase: SupabaseClient): Promise<Record<string, any>> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', OPAC_MEMBER_PROFILES_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value as Record<string, any>;
    }
  } catch {
    // Ignore
  }
  return {};
}

async function opacSaveMemberAudit(supabase: SupabaseClient, store: Record<string, any>): Promise<void> {
  try {
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: OPAC_MEMBER_PROFILES_KEY, config_value: store, updated_at: new Date().toISOString() }],
      { onConflict: 'config_key' }
    );
  } catch {
    // Non-fatal
  }
}

type OpacMemberNotificationType =
  | 'due_soon'
  | 'overdue'
  | 'overdue_14'
  | 'renewed'
  | 'renewal_limit_3'
  | 'checkout'
  | 'reserve'
  | 'cancel_reserve'
  | 'return'
  | 'pickup_ready'
  | 'membership_expiry'
  | 'fine_notice'
  | 'admin_broadcast'
  | 'chat_reply';

const OPAC_MEMBER_NOTIFICATIONS_KEY = 'member_notifications_store';
const OPAC_ADMIN_NOTIFICATIONS_KEY = 'admin_notifications_store';

function opacIsMissingTableErr(error: any): boolean {
  if (!error) return false;
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || error?.details || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42501' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('not exist')) ||
    msg.includes('row-level security') ||
    msg.includes('permission denied')
  );
}

async function opacLoadLegacyAdminNotificationStore(supabase: SupabaseClient): Promise<any> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', OPAC_ADMIN_NOTIFICATIONS_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value;
    }
  } catch {
    // Ignore
  }
  return { reserveAlerts: [], readIds: [], acknowledgedHoldIds: [], dismissedIds: [], dismissedHoldIds: [] };
}

async function opacSaveAdminNotificationStore(supabase: SupabaseClient, store: any): Promise<void> {
  try {
    const trimmed = {
      reserveAlerts: Array.isArray(store.reserveAlerts) ? store.reserveAlerts.slice(0, 200) : [],
      readIds: Array.isArray(store.readIds) ? Array.from(new Set(store.readIds)).slice(-400) : [],
      acknowledgedHoldIds: Array.isArray(store.acknowledgedHoldIds)
        ? Array.from(new Set(store.acknowledgedHoldIds)).slice(-300)
        : [],
      dismissedIds: Array.isArray(store.dismissedIds)
        ? Array.from(new Set(store.dismissedIds)).slice(-500)
        : [],
      dismissedHoldIds: Array.isArray(store.dismissedHoldIds)
        ? Array.from(new Set(store.dismissedHoldIds)).slice(-400)
        : [],
    };
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: OPAC_ADMIN_NOTIFICATIONS_KEY, config_value: trimmed, updated_at: new Date().toISOString() }],
      { onConflict: 'config_key' }
    );
  } catch {
    // Non-fatal
  }
}

async function opacLoadAdminNotificationStore(supabase: SupabaseClient): Promise<any> {
  try {
    const [rowsRes, stateRes, legacy] = await Promise.all([
      supabase.from('admin_notifications').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('admin_notification_states').select('*').eq('id', 1).maybeSingle(),
      opacLoadLegacyAdminNotificationStore(supabase),
    ]);
    if (opacIsMissingTableErr(rowsRes.error) || opacIsMissingTableErr(stateRes.error)) {
      return legacy;
    }
    const stateRow = stateRes.data || null;
    const readSet = new Set<string>([
      ...(Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : []),
      ...(Array.isArray(legacy?.readIds) ? legacy.readIds.map(String) : []),
    ]);
    const ackHoldSet = new Set<number>([
      ...(Array.isArray(stateRow?.acknowledged_hold_ids_json)
        ? stateRow.acknowledged_hold_ids_json.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : []),
      ...(Array.isArray(legacy?.acknowledgedHoldIds)
        ? legacy.acknowledgedHoldIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : []),
    ]);
    const dismissedSet = new Set<string>([
      ...(Array.isArray(stateRow?.dismissed_ids_json) ? stateRow.dismissed_ids_json.map(String) : []),
      ...(Array.isArray(legacy?.dismissedIds) ? legacy.dismissedIds.map(String) : []),
    ]);
    const dismissedHoldSet = new Set<number>([
      ...(Array.isArray(stateRow?.dismissed_hold_ids_json)
        ? stateRow.dismissed_hold_ids_json.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : []),
      ...(Array.isArray(legacy?.dismissedHoldIds)
        ? legacy.dismissedHoldIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
        : []),
    ]);
    const alertByKey = new Map<string, any>();
    for (const row of rowsRes.data || []) {
      const id = String((row as any).id || '');
      const holdid = Number((row as any).holdid || 0);
      if ((row as any).is_read && id) readSet.add(id);
      if ((row as any).is_acknowledged && holdid > 0) ackHoldSet.add(holdid);
      if ((row as any).is_dismissed) {
        if (id) dismissedSet.add(id);
        if (holdid > 0) dismissedHoldSet.add(holdid);
      }
      const key = holdid > 0 ? `hold_${holdid}` : id;
      if (key && !alertByKey.has(key)) {
        alertByKey.set(key, {
          id,
          type: 'self_reserve',
          holdid,
          bibid: Number((row as any).bibid || 0),
          copyid: Number((row as any).copyid || 0),
          mbrid: Number((row as any).mbrid || 0),
          member_name: String((row as any).member_name || ''),
          member_barcode: String((row as any).member_barcode || ''),
          member_class: String((row as any).member_class || ''),
          book_id: String((row as any).book_id || ''),
          book_title: String((row as any).book_title || ''),
          book_barcode: String((row as any).book_barcode || ''),
          call_number: String((row as any).call_number || ''),
          storage_location: String((row as any).storage_location || ''),
          library_branch: String((row as any).library_branch || ''),
          book_status: String((row as any).book_status || ''),
          is_on_shelf: Boolean((row as any).is_on_shelf),
          reserved_at: String((row as any).reserved_at || ''),
          expires_at: String((row as any).expires_at || ''),
          created_at: String((row as any).created_at || new Date().toISOString()),
          acknowledged: Boolean((row as any).is_acknowledged),
          acknowledged_by: (row as any).acknowledged_by ? String((row as any).acknowledged_by) : undefined,
          acknowledged_at: (row as any).acknowledged_at ? String((row as any).acknowledged_at) : undefined,
        });
      }
    }
    for (const a of Array.isArray(legacy?.reserveAlerts) ? legacy.reserveAlerts : []) {
      const id = String(a?.id || '');
      const holdid = Number(a?.holdid || 0);
      if (a?.acknowledged && holdid > 0) ackHoldSet.add(holdid);
      const key = holdid > 0 ? `hold_${holdid}` : id;
      if (key && !alertByKey.has(key)) alertByKey.set(key, a);
    }
    const reserveAlerts = Array.from(alertByKey.values()).sort((a, b) =>
      String(b.created_at || '').localeCompare(String(a.created_at || ''))
    );
    return {
      reserveAlerts,
      readIds: Array.from(readSet),
      acknowledgedHoldIds: Array.from(ackHoldSet),
      dismissedIds: Array.from(dismissedSet),
      dismissedHoldIds: Array.from(dismissedHoldSet),
    };
  } catch {
    return await opacLoadLegacyAdminNotificationStore(supabase);
  }
}

async function opacRecordAdminSelfReserveAlert(supabase: SupabaseClient, alert: Record<string, any>): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const id = `admin_res_${alert.holdid || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextAlert = { ...alert, id, type: 'self_reserve', created_at: nowIso };
    const { error } = await supabase.from('admin_notifications').upsert(
      [
        {
          id: id.slice(0, 120),
          type: 'self_reserve',
          holdid: Number(alert.holdid || 0) || null,
          bibid: Number(alert.bibid || 0) || null,
          copyid: Number(alert.copyid || 0) || null,
          mbrid: Number(alert.mbrid || 0) || null,
          member_name: String(alert.member_name || '').slice(0, 255),
          member_barcode: String(alert.member_barcode || '').slice(0, 64),
          member_class: String(alert.member_class || '').slice(0, 120),
          book_id: String(alert.book_id || '').slice(0, 80),
          book_title: String(alert.book_title || '').slice(0, 500),
          book_barcode: String(alert.book_barcode || '').slice(0, 64),
          call_number: String(alert.call_number || '').slice(0, 120),
          storage_location: String(alert.storage_location || '').slice(0, 255),
          library_branch: String(alert.library_branch || '').slice(0, 160),
          book_status: String(alert.book_status || '').slice(0, 64),
          is_on_shelf: Boolean(alert.is_on_shelf),
          reserved_at: String(alert.reserved_at || '').slice(0, 64),
          expires_at: String(alert.expires_at || '').slice(0, 64),
          is_read: false,
          is_acknowledged: false,
          is_dismissed: false,
          created_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );
    if (error) {
      const store = await opacLoadLegacyAdminNotificationStore(supabase);
      const existing = Array.isArray(store.reserveAlerts) ? store.reserveAlerts : [];
      store.reserveAlerts = [
        nextAlert,
        ...existing.filter((x: any) => Number(x.holdid) !== Number(alert.holdid)),
      ].slice(0, 200);
      await opacSaveAdminNotificationStore(supabase, store);
    }
    const adminSubs = await opacLoadAdminPushSubscriptions(supabase);
    if (adminSubs.length > 0) {
      const expired = await opacDispatchWebPush(
        adminSubs,
        {
          title: 'สมาชิกจองหนังสือใหม่จากหน้าบ้าน OPAC',
          body: `${String(alert.member_name || 'สมาชิก')} จอง "${String(alert.book_title || 'ทรัพยากร')}" (${alert.is_on_shelf ? 'หนังสืออยู่บนชั้น - รอหยิบเก็บ' : 'จองคิวรอส่งคืน'})`,
          tag: id,
          url: '/',
        },
        supabase
      );
      if (expired.length > 0) {
        const expSet = new Set(expired);
        await opacSaveAdminPushSubscriptions(
          supabase,
          adminSubs.filter((s: any) => !expSet.has(s.endpoint))
        );
      }
    }
  } catch {
    // Non-fatal
  }
}

function opacVerifyStaffSession(
  req: any
): { ok: true; sub: string; role: string; fullName: string } | { ok: false; status: 401 | 403 } {
  const parsed = verifyRawBearerPayload(req);
  if (!parsed) return { ok: false, status: 401 };
  if (!parsed.jti || revokedTokenIds.has(String(parsed.jti))) return { ok: false, status: 401 };
  if (typeof parsed.exp !== 'number' || Math.floor(Date.now() / 1000) >= parsed.exp) return { ok: false, status: 401 };
  if (parsed.role !== 'admin' && parsed.role !== 'librarian') return { ok: false, status: 403 };
  return {
    ok: true,
    sub: String(parsed.sub || 'staff'),
    role: String(parsed.role),
    fullName: String(parsed.fullName || parsed.sub || 'เจ้าหน้าที่ห้องสมุด'),
  };
}

function opacInterpolateBackOfficeTemplate(templateText: string, vars: Record<string, string>): string {
  let out = String(templateText || '');
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(v);
  }
  return out.replace(/\s*\n\s*/g, ' · ').trim().slice(0, 420);
}

let opacCachedDbVapidConfig: { publicKey: string; privateKey: string; subject: string } | null = null;
const OPAC_WEB_PUSH_VAPID_KEY = 'web_push_vapid_keys';
const OPAC_ADMIN_PUSH_SUBS_KEY = 'admin_push_subscriptions';

function opacGetServerVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim();
  if (publicKey && privateKey) return { publicKey, privateKey, subject };
  return opacCachedDbVapidConfig;
}

async function opacGetOrCreateServerVapidConfig(
  supabase: SupabaseClient
): Promise<{ publicKey: string; privateKey: string; subject: string } | null> {
  const existing = opacGetServerVapidConfig();
  if (existing) return existing;
  try {
    const { data } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', OPAC_WEB_PUSH_VAPID_KEY)
      .maybeSingle();
    const val = data?.config_value as any;
    if (val && typeof val.publicKey === 'string' && typeof val.privateKey === 'string' && val.publicKey && val.privateKey) {
      opacCachedDbVapidConfig = {
        publicKey: val.publicKey.trim(),
        privateKey: val.privateKey.trim(),
        subject: String(val.subject || process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim(),
      };
      return opacCachedDbVapidConfig;
    }
    if (typeof webpush.generateVAPIDKeys === 'function') {
      const keys = webpush.generateVAPIDKeys();
      const generated = {
        publicKey: String(keys.publicKey || '').trim(),
        privateKey: String(keys.privateKey || '').trim(),
        subject: String(process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim(),
      };
      if (generated.publicKey && generated.privateKey) {
        opacCachedDbVapidConfig = generated;
        await supabase.from('system_admin_configs').upsert(
          [{ config_key: OPAC_WEB_PUSH_VAPID_KEY, config_value: generated, updated_at: new Date().toISOString() }],
          { onConflict: 'config_key' }
        );
        return opacCachedDbVapidConfig;
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function opacLoadAdminPushSubscriptions(supabase: SupabaseClient): Promise<any[]> {
  try {
    const { data } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', OPAC_ADMIN_PUSH_SUBS_KEY)
      .maybeSingle();
    if (Array.isArray(data?.config_value)) {
      return data.config_value.filter((s: any) => s && typeof s.endpoint === 'string' && s.keys?.p256dh && s.keys?.auth);
    }
  } catch {
    // ignore
  }
  return [];
}

async function opacSaveAdminPushSubscriptions(supabase: SupabaseClient, subs: any[]): Promise<void> {
  try {
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: OPAC_ADMIN_PUSH_SUBS_KEY, config_value: subs.slice(0, 30), updated_at: new Date().toISOString() }],
      { onConflict: 'config_key' }
    );
  } catch {
    // ignore
  }
}

function opacIsSafePushEndpointUrl(rawUrl: unknown): string | null {
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 1024) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^127\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^0\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function opacLoadMemberNotificationStore(supabase: SupabaseClient): Promise<Record<string, any>> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', OPAC_MEMBER_NOTIFICATIONS_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value as Record<string, any>;
    }
  } catch {
    // Ignore
  }
  return {};
}

async function opacSaveMemberNotificationStore(supabase: SupabaseClient, store: Record<string, any>): Promise<void> {
  try {
    await supabase.from('system_admin_configs').upsert(
      [{ config_key: OPAC_MEMBER_NOTIFICATIONS_KEY, config_value: store, updated_at: new Date().toISOString() }],
      { onConflict: 'config_key' }
    );
  } catch {
    // Non-fatal
  }
}

async function opacDispatchWebPush(
  subscriptions: Array<{ endpoint: string; keys: { p256dh: string; auth: string } }>,
  payload: { title: string; body: string; tag: string; url?: string },
  supabase?: SupabaseClient
): Promise<string[]> {
  const vapid = supabase ? await opacGetOrCreateServerVapidConfig(supabase) : opacGetServerVapidConfig();
  if (!vapid || !Array.isArray(subscriptions) || subscriptions.length === 0) return [];
  const expiredEndpoints: string[] = [];
  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  } catch {
    return [];
  }
  const bodyStr = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || '/opac',
  });
  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      const safeEndpoint = opacIsSafePushEndpointUrl(sub?.endpoint);
      if (!safeEndpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return;
      try {
        await webpush.sendNotification(
          { endpoint: safeEndpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
          bodyStr,
          { TTL: 86400 }
        );
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0);
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(safeEndpoint);
        }
      }
    })
  );
  return expiredEndpoints;
}

async function opacLoadMemberNotificationContext(
  supabase: SupabaseClient,
  mbrid: number
): Promise<{ bucket: any; broadcastBucket: any }> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) return { bucket: {}, broadcastBucket: {} };
  try {
    const [eventsRes, broadcastRes, stateRes, legacy] = await Promise.all([
      supabase
        .from('member_notifications')
        .select('id, type, severity, title, message, book_id, book_title, is_read, is_dismissed, created_at')
        .eq('mbrid', safeMbrid)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('member_notifications')
        .select('id, type, severity, title, message, book_id, book_title, created_at')
        .eq('mbrid', 0)
        .eq('is_dismissed', false)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('member_notification_states')
        .select('cleared_before_iso, read_ids_json, dismissed_ids_json, push_subscriptions_json')
        .eq('mbrid', safeMbrid)
        .maybeSingle(),
      opacLoadMemberNotificationStore(supabase),
    ]);
    const legacyBucket = legacy[String(safeMbrid)] || {};
    const legacyBroadcast = legacy._broadcasts || {};
    if (
      opacIsMissingTableErr(eventsRes.error) ||
      opacIsMissingTableErr(broadcastRes.error) ||
      opacIsMissingTableErr(stateRes.error)
    ) {
      return { bucket: legacyBucket, broadcastBucket: legacyBroadcast };
    }
    const stateRow = stateRes.data || null;
    const readSet = new Set<string>([
      ...(Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : []),
      ...(Array.isArray(legacyBucket.readIds) ? legacyBucket.readIds.map(String) : []),
    ]);
    const dismissedSet = new Set<string>([
      ...(Array.isArray(stateRow?.dismissed_ids_json) ? stateRow.dismissed_ids_json.map(String) : []),
      ...(Array.isArray(legacyBucket.dismissedIds) ? legacyBucket.dismissedIds.map(String) : []),
    ]);
    const eventMap = new Map<string, any>();
    for (const row of eventsRes.data || []) {
      const id = String((row as any).id || '');
      if (!id) continue;
      if ((row as any).is_read) readSet.add(id);
      if ((row as any).is_dismissed) {
        dismissedSet.add(id);
        continue;
      }
      if (!eventMap.has(id)) {
        eventMap.set(id, {
          id,
          type: String((row as any).type || 'info'),
          severity: String((row as any).severity || 'info'),
          title: String((row as any).title || ''),
          message: String((row as any).message || ''),
          bookId: (row as any).book_id ? String((row as any).book_id) : undefined,
          bookTitle: (row as any).book_title ? String((row as any).book_title) : undefined,
          createdAt: String((row as any).created_at || new Date().toISOString()),
        });
      }
    }
    for (const ev of Array.isArray(legacyBucket.events) ? legacyBucket.events : []) {
      if (ev?.id && !dismissedSet.has(ev.id) && !eventMap.has(ev.id)) eventMap.set(ev.id, ev);
    }
    const broadcastMap = new Map<string, any>();
    for (const row of broadcastRes.data || []) {
      const id = String((row as any).id || '');
      if (id && !broadcastMap.has(id)) {
        broadcastMap.set(id, {
          id,
          type: String((row as any).type || 'admin_broadcast'),
          severity: String((row as any).severity || 'info'),
          title: String((row as any).title || ''),
          message: String((row as any).message || ''),
          bookId: (row as any).book_id ? String((row as any).book_id) : undefined,
          bookTitle: (row as any).book_title ? String((row as any).book_title) : undefined,
          createdAt: String((row as any).created_at || new Date().toISOString()),
        });
      }
    }
    for (const ev of Array.isArray(legacyBroadcast.events) ? legacyBroadcast.events : []) {
      if (ev?.id && !broadcastMap.has(ev.id)) broadcastMap.set(ev.id, ev);
    }
    const subMap = new Map<string, any>();
    for (const s of [
      ...(Array.isArray(stateRow?.push_subscriptions_json) ? stateRow.push_subscriptions_json : []),
      ...(Array.isArray(legacyBucket.pushSubscriptions) ? legacyBucket.pushSubscriptions : []),
    ]) {
      if (s?.endpoint && !subMap.has(s.endpoint)) subMap.set(s.endpoint, s);
    }
    const tblClr = stateRow?.cleared_before_iso ? String(stateRow.cleared_before_iso) : '';
    const legClr = typeof legacyBucket.clearedBeforeIso === 'string' ? legacyBucket.clearedBeforeIso : '';
    const mergedClearedBefore = !tblClr ? legClr || undefined : !legClr ? tblClr : tblClr >= legClr ? tblClr : legClr;
    return {
      bucket: {
        events: Array.from(eventMap.values()).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
        readIds: Array.from(readSet),
        dismissedIds: Array.from(dismissedSet),
        clearedBeforeIso: mergedClearedBefore,
        pushSubscriptions: Array.from(subMap.values()),
      },
      broadcastBucket: {
        events: Array.from(broadcastMap.values()).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      },
    };
  } catch {
    const legacy = await opacLoadMemberNotificationStore(supabase);
    return { bucket: legacy[String(safeMbrid)] || {}, broadcastBucket: legacy._broadcasts || {} };
  }
}

async function opacRecordMemberNotification(
  supabase: SupabaseClient,
  params: {
    mbrid: number;
    type: OpacMemberNotificationType;
    severity?: 'info' | 'success' | 'warning' | 'urgent';
    title: string;
    message: string;
    bookId?: string;
    bookTitle?: string;
    skipLinePush?: boolean;
  }
): Promise<void> {
  if (!params.mbrid || params.mbrid <= 0) return;
  try {
    const safeMbrid = Math.floor(Number(params.mbrid));
    const nowIso = new Date().toISOString();
    const id = `evt_${params.type}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const entry = {
      id,
      type: params.type,
      severity: params.severity || 'info',
      title: String(params.title || '').slice(0, 140),
      message: String(params.message || '').slice(0, 400),
      bookId: params.bookId ? String(params.bookId) : undefined,
      bookTitle: params.bookTitle ? String(params.bookTitle).slice(0, 180) : undefined,
      createdAt: nowIso,
    };

    const { error: insErr } = await supabase.from('member_notifications').upsert(
      [
        {
          id: id.slice(0, 120),
          mbrid: safeMbrid,
          type: String(entry.type).slice(0, 48),
          severity: entry.severity,
          title: entry.title,
          message: entry.message,
          book_id: entry.bookId ? entry.bookId.slice(0, 80) : null,
          book_title: entry.bookTitle ? entry.bookTitle.slice(0, 500) : null,
          is_read: false,
          is_dismissed: false,
          created_at: nowIso,
        },
      ],
      { onConflict: 'id' }
    );

    if (insErr) {
      const store = await opacLoadMemberNotificationStore(supabase);
      const key = String(safeMbrid);
      const bucket = store[key] || {};
      const nextEvents = [entry, ...(Array.isArray(bucket.events) ? bucket.events : [])].slice(0, 60);
      let nextSubs = Array.isArray(bucket.pushSubscriptions) ? bucket.pushSubscriptions : [];
      if (nextSubs.length > 0) {
        const expired = await opacDispatchWebPush(
          nextSubs,
          {
            title: entry.title,
            body: entry.message,
            tag: id,
            url: '/opac',
          },
          supabase
        );
        if (expired.length > 0) {
          nextSubs = nextSubs.filter((s: any) => !expired.includes(s.endpoint));
        }
      }
      await opacSaveMemberNotificationStore(supabase, {
        ...store,
        [key]: { ...bucket, events: nextEvents, pushSubscriptions: nextSubs },
      });
      await dispatchLinePushForMemberNotification(supabase, {
        mbrid: safeMbrid,
        type: params.type,
        title: entry.title,
        message: entry.message,
        skipLinePush: params.skipLinePush,
      });
      return;
    }

    const { data: stateRow, error: stateErr } = await supabase
      .from('member_notification_states')
      .select('push_subscriptions_json')
      .eq('mbrid', safeMbrid)
      .maybeSingle();
    const postTasks: Promise<any>[] = [
      dispatchLinePushForMemberNotification(supabase, {
        mbrid: safeMbrid,
        type: params.type,
        title: entry.title,
        message: entry.message,
        skipLinePush: params.skipLinePush,
      }),
    ];
    if (!stateErr && Array.isArray(stateRow?.push_subscriptions_json) && stateRow.push_subscriptions_json.length > 0) {
      const subs = stateRow.push_subscriptions_json;
      postTasks.push(
        (async () => {
          const expired = await opacDispatchWebPush(
            subs,
            {
              title: entry.title,
              body: entry.message,
              tag: id,
              url: '/opac',
            },
            supabase
          );
          if (expired.length > 0) {
            await supabase
              .from('member_notification_states')
              .update({
                push_subscriptions_json: subs.filter((s: any) => !expired.includes(s.endpoint)),
                updated_at: nowIso,
              })
              .eq('mbrid', safeMbrid);
          }
        })()
      );
    }
    await Promise.allSettled(postTasks);
  } catch {
    // Non-fatal
  }
}

function opacFormatThaiShortYmd(ymd?: string | null): string {
  const s = String(ymd || '').trim();
  if (!s) return '-';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s;
  const thMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const dy = parseInt(m[3], 10);
  const beYr = yr < 2400 ? yr + 543 : yr;
  return `${dy} ${thMonths[Math.max(0, Math.min(11, mo - 1))]} ${beYr}`;
}

const OPAC_BOOKS_CACHE_TTL_MS = 180_000;
const opacPagedBooksCache = new Map<string, { ts: number; rows: any[] }>();
const opacPagedBooksInFlight = new Map<string, Promise<any[]>>();

const OPAC_ANALYTICS_CACHE_TTL_MS = 300_000;
let opacAnalyticsRawCache: { ts: number; data: any } | null = null;
let opacAnalyticsRawInFlight: Promise<any> | null = null;

function vercelPatchOpacBooksCache(bookId: string, patch: Record<string, any>) {
  if (!bookId) return;
  for (const entry of opacPagedBooksCache.values()) {
    const idx = entry.rows.findIndex((r: any) => String(r?.id || '') === String(bookId));
    if (idx !== -1) {
      entry.rows[idx] = { ...entry.rows[idx], ...patch };
    }
  }
}

async function vercelResolveStaffUserId(
  supabase: SupabaseClient,
  operatorUsername?: string,
  operatorName?: string
): Promise<number | null> {
  const u = String(operatorUsername || '').trim().toLowerCase();
  const n = String(operatorName || '').trim().toLowerCase();
  if (!u && !n) return null;
  try {
    const { data } = await supabase.from('staff').select('userid, username, first_name, last_name');
    for (const s of data || []) {
      const su = String(s.username || '').trim().toLowerCase();
      const sfull = `${s.first_name || ''} ${s.last_name || ''}`.trim().toLowerCase();
      if ((u && su === u) || (n && (sfull === n || su === n))) {
        return Number(s.userid) || null;
      }
    }
  } catch {}
  return null;
}

async function opacFetchPagedBooks(supabase: SupabaseClient, selectCols: string): Promise<any[]> {
  const now = Date.now();
  const cached = opacPagedBooksCache.get(selectCols);
  const includesCover = selectCols.includes('cover_image');
  const customSelect = includesCover
    ? 'id, status, title, author, cover_image, call_number, category, updated_at'
    : 'id, status, title, author, call_number, category, updated_at';

  if (cached && now - cached.ts < OPAC_BOOKS_CACHE_TTL_MS) {
    // Delta-refresh rows mutated in ANY serverless instance since cache timestamp (~15ms)
    const sinceIso = new Date(Math.max(0, cached.ts - 5000)).toISOString();
    try {
      const [deltaBooksRes, deltaCustomRes] = await Promise.all([
        supabase.from('books').select(selectCols).gte('updated_at', sinceIso).limit(500),
        supabase.from('book_customizations').select(customSelect).gte('updated_at', sinceIso).limit(500),
      ]);
      const deltaBooks = Array.isArray(deltaBooksRes.data) ? deltaBooksRes.data : [];
      const deltaCustom = Array.isArray(deltaCustomRes.data) ? deltaCustomRes.data : [];
      if (deltaBooks.length > 0 || deltaCustom.length > 0) {
        const indexById = new Map<string, number>();
        for (let i = 0; i < cached.rows.length; i++) {
          const rid = String(cached.rows[i]?.id || '');
          if (rid) indexById.set(rid, i);
        }
        const nextRows = [...cached.rows];
        for (const dbRow of deltaBooks) {
          const rid = String((dbRow as any)?.id || '');
          if (!rid) continue;
          const idx = indexById.get(rid);
          if (idx !== undefined) {
            nextRows[idx] = { ...nextRows[idx], ...(dbRow as any) };
          } else {
            indexById.set(rid, nextRows.length);
            nextRows.push(dbRow);
          }
        }
        for (const cRow of deltaCustom) {
          const rid = String((cRow as any)?.id || '');
          if (!rid) continue;
          const idx = indexById.get(rid);
          if (idx !== undefined) {
            const merged: Record<string, any> = { ...nextRows[idx] };
            for (const [k, v] of Object.entries(cRow as any)) {
              if (k !== 'updated_at' && v !== null && v !== undefined && v !== '') {
                merged[k] = v;
              }
            }
            nextRows[idx] = merged;
          }
        }
        opacPagedBooksCache.set(selectCols, { ts: now, rows: nextRows });
        return nextRows;
      }
      cached.ts = now;
    } catch {
      // Non-fatal fallback to cached rows
    }
    return cached.rows;
  }
  const existingPromise = opacPagedBooksInFlight.get(selectCols);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async () => {
    const all: any[] = [];
    const customRows: any[] = [];
    const pageSize = 1000;
    await Promise.all([
      (async () => {
        for (let from = 0; from < 25000; from += pageSize) {
          const { data, error } = await supabase
            .from('book_customizations')
            .select(customSelect)
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          customRows.push(...data);
          if (data.length < pageSize) break;
        }
      })().catch(() => {}),
      (async () => {
        for (let from = 0; from < 25000; from += pageSize) {
          const { data, error } = await supabase
            .from('books')
            .select(selectCols)
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          all.push(...data);
          if (data.length < pageSize) break;
        }
      })(),
    ]);

    let mergedList = all;
    if (customRows.length > 0) {
      const customMap = new Map<string, any>();
      for (const row of customRows) {
        if (row?.id) customMap.set(String(row.id), row);
      }
      mergedList = all.map((b) => {
        const custom = customMap.get(String(b?.id || ''));
        if (!custom) return b;
        const merged: Record<string, any> = { ...b };
        for (const [k, v] of Object.entries(custom)) {
          if (k !== 'updated_at' && v !== null && v !== undefined && v !== '') {
            merged[k] = v;
          }
        }
        return merged;
      });
    }
    opacPagedBooksCache.set(selectCols, { ts: Date.now(), rows: mergedList });
    return mergedList;
  })().finally(() => {
    opacPagedBooksInFlight.delete(selectCols);
  });

  opacPagedBooksInFlight.set(selectCols, task);
  return task;
}

function opacResolvePriv(memberClass: number, book: any, privRows: any[], matRows: any[], colRows: any[]) {
  const resourceType = String(book?.resource_type || 'หนังสือทั่วไป').trim();
  const lowerRes = resourceType.toLowerCase();
  const matchedMat =
    (matRows || []).find((m) => String(m?.description || '').trim().toLowerCase() === lowerRes) ||
    (matRows || []).find((m) => {
      const d = String(m?.description || '').trim().toLowerCase();
      return d && (lowerRes.includes(d) || d.includes(lowerRes));
    });
  const matCd = Number(matchedMat?.code || 3);
  const matchedPriv =
    (privRows || []).find((p) => Number(p?.classification) === memberClass && Number(p?.material_cd) === matCd) ||
    (privRows || []).find((p) => Number(p?.classification) === memberClass) ||
    (privRows || [])[0];
  const matchedCol = (colRows || []).find(
    (c) => String(c?.description || '').trim().toLowerCase() === String(book?.category || '').trim().toLowerCase()
  );
  const privLoanDays = matchedPriv?.loan_days ?? matchedPriv?.days_due_back;
  const privFineRate = matchedPriv?.fine_per_day ?? matchedPriv?.daily_late_fee;
  const rawMaxRes =
    matchedPriv &&
    (matchedPriv.max_reservations !== undefined && matchedPriv.max_reservations !== null
      ? Number(matchedPriv.max_reservations)
      : matchedPriv.maxReservations !== undefined && matchedPriv.maxReservations !== null
        ? Number(matchedPriv.maxReservations)
        : 3);
  return {
    renewalLimit:
      matchedPriv && matchedPriv.renewal_limit !== undefined && matchedPriv.renewal_limit !== null
        ? Number(matchedPriv.renewal_limit)
        : 3,
    loanDays:
      privLoanDays !== undefined && privLoanDays !== null
        ? Math.max(1, Number(privLoanDays))
        : matchedCol?.days_due_back
          ? Math.max(1, Number(matchedCol.days_due_back))
          : 7,
    dailyFineRate:
      book?.fine_per_day !== undefined && book?.fine_per_day !== null && Number(book.fine_per_day) >= 0
        ? Number(book.fine_per_day)
        : privFineRate !== undefined && privFineRate !== null
          ? Number(privFineRate)
          : matchedCol?.daily_late_fee !== undefined && matchedCol?.daily_late_fee !== null
            ? Number(matchedCol.daily_late_fee)
            : 1,
    resourceType,
    materialCd: matCd,
    maxReservations: Number.isFinite(rawMaxRes) ? Math.max(0, rawMaxRes) : 3,
  };
}

function opacLoanMatchesMember(book: any, member: ReturnType<typeof opacSafeMember>): boolean {
  const mbridStr = String(member.mbrid);
  const barLower = member.barcode_nmbr.toLowerCase();
  const fullNoPre = `${member.first_name} ${member.last_name}`.trim().toLowerCase();
  const fullWithPre = `${member.pre_name && member.pre_name !== 'ไม่ระบุ' ? member.pre_name : ''}${member.first_name} ${member.last_name}`.trim().toLowerCase();
  const bid = String(book?.borrower_id || '').trim().toLowerCase();
  const bname = String(book?.borrower_name || '').trim().toLowerCase();
  if (bid && (bid === mbridStr || (barLower && bid === barLower))) return true;
  if (!bid && bname && (bname === fullNoPre || bname === fullWithPre)) return true;
  return false;
}

async function opacFindMember(supabase: SupabaseClient, identifier: string): Promise<any | null> {
  const clean = String(identifier || '').trim();
  if (!clean) return null;
  const queries: Array<PromiseLike<any>> = [
    supabase.from('member').select('*').ilike('barcode_nmbr', clean).limit(1),
    supabase.from('member').select('*').ilike('email', clean).limit(1),
  ];
  if (/^\d+$/.test(clean)) {
    const numId = parseInt(clean, 10);
    if (!Number.isNaN(numId) && numId > 0) {
      queries.unshift(supabase.from('member').select('*').eq('mbrid', numId).limit(1));
    }
  }
  const results = await Promise.all(queries);
  for (const r of results) {
    if (!r?.error && Array.isArray(r?.data) && r.data.length > 0) return r.data[0];
  }
  try {
    const uRes = await supabase.from('member').select('*').ilike('username', clean).limit(1);
    if (!uRes.error && Array.isArray(uRes.data) && uRes.data.length > 0) return uRes.data[0];
  } catch {
    // Optional column
  }
  return null;
}

function opacExtractBarcodeFromText(text: string): string {
  const m = String(text || '').match(/barcode\s*=\s*([A-Za-z0-9_-]+)/i);
  return m ? m[1].trim() : '';
}

function opacExtractOverdueDaysFromText(text: string): number {
  const m = String(text || '').match(/เกินกำหนด\s*(\d+)\s*วัน/i);
  if (m) return parseInt(m[1], 10) || 0;
  const mEn = String(text || '').match(/overdue\s*(\d+)\s*day/i);
  return mEn ? parseInt(mEn[1], 10) || 0 : 0;
}

function opacExtractTitleHintFromDesc(desc: string): string {
  const clean = String(desc || '').trim();
  const lostMatch = clean.match(/แจ้งหนังสือ(?:หาย|ชำรุด)\s*:\s*([^(]+)/i);
  if (lostMatch && lostMatch[1]) return lostMatch[1].trim();
  return '';
}

async function handleVercelOpacMemberAndAnalytics(
  cleanAction: string,
  method: string,
  req: any,
  res: any,
  supabase: SupabaseClient
): Promise<boolean> {
  if (cleanAction.startsWith('ebook-')) {
    const handledEbook = await handleEbookAction(cleanAction, req, res, {
      supabase,
      verifyAdmin: (r) => Boolean(verifyAdminBearerToken(r)) || opacVerifyStaffSession(r).ok,
      verifyMember: (r) => {
        const m = opacVerifyMemberSession(r);
        if (!m) return null;
        return { mbrid: m.mbrid, barcode: m.barcode, fullName: m.fullName };
      },
    });
    if (handledEbook) return true;
  }

  if (cleanAction.startsWith('chat-')) {
    const handledChat = await handlePrivateChatAction(cleanAction, req, res, {
      supabase,
      verifyMemberSession: (r) => {
        const m = opacVerifyMemberSession(r);
        if (!m) return null;
        return { mbrid: m.mbrid, barcode_nmbr: m.barcode, fullName: m.fullName };
      },
      verifyAdminBearer: (r) => {
        const verified = verifyAdminBearerToken(r);
        if (verified) return verified as any;
        const staff = opacVerifyStaffSession(r);
        return staff.ok
          ? ({
              sub: staff.sub || 'admin',
              fullName: staff.fullName || staff.sub || 'เจ้าหน้าที่',
              role: staff.role || 'admin',
            } as any)
          : null;
      },
      recordMemberNotification: async (sb, mbrid, entry) => {
        if (!sb) return;
        await opacRecordMemberNotification(sb, {
          mbrid,
          type: (entry.type as OpacMemberNotificationType) || 'chat_reply',
          severity: 'info',
          title: entry.title,
          message: entry.body,
          bookId: entry.bookId,
          bookTitle: entry.bookTitle,
        });
      },
    });
    if (handledChat) return true;
  }

  if (cleanAction === 'member-login' && method === 'POST') {
    try {
      const identifier = String(req.body?.identifier || req.body?.barcode || req.body?.username || '').trim();
      const password = String(req.body?.password || '');
      if (!identifier || !password) {
        res.status(400).json({ success: false, error: 'กรุณากรอกรหัสสมาชิก (Barcode/รหัสนักเรียน) และรหัสผ่านให้ครบถ้วน' });
        return true;
      }
      if (identifier.length > 120 || password.length > 128) {
        res.status(400).json({ success: false, error: 'ข้อมูลเข้าสู่ระบบไม่ถูกต้อง' });
        return true;
      }
      const memberRow = await opacFindMember(supabase, identifier);
      if (!memberRow) {
        res.status(401).json({ success: false, error: 'รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง' });
        return true;
      }
      if (String(memberRow.is_active || 'Y').trim().toUpperCase() === 'N') {
        res.status(403).json({ success: false, error: 'บัญชีสมาชิกนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อบรรณารักษ์' });
        return true;
      }
      if (!opacVerifyMemberPwd(password, memberRow)) {
        res.status(401).json({ success: false, error: 'รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง' });
        return true;
      }
      const [clsRes, auditStore] = await Promise.all([
        supabase.from('mbr_classify_dm').select('code, description'),
        opacLoadMemberAudit(supabase),
      ]);
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) classifyMap.set(Number(c.code), String(c.description || ''));
      const safeMember = opacSafeMember(memberRow, classifyMap);
      const nowIso = new Date().toISOString();
      const nowSec = Math.floor(Date.now() / 1000);
      const exp = nowSec + TOKEN_TTL_SECONDS;
      const token = signRawPayload({
        sub: safeMember.barcode_nmbr || `member_${safeMember.mbrid}`,
        mbrid: safeMember.mbrid,
        barcode: safeMember.barcode_nmbr,
        fullName: safeMember.fullName,
        role: 'member',
        jti: crypto.randomBytes(16).toString('hex'),
        iat: nowSec,
        exp,
      });

      const mKey = String(safeMember.mbrid);
      const existingExtra = auditStore[mKey] || {};
      const nextLoginHistory = [
        {
          id: `mlogin_${Date.now()}`,
          at: nowIso,
          detail: `เข้าสู่ระบบหน้าบ้าน OPAC (${safeMember.classifyDescription})`,
        },
        ...(Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : []),
      ].slice(0, 40);

      await Promise.race([
        Promise.allSettled([
          supabase
            .from('member')
            .update({ last_activity_dt: opacDbDatetime(nowIso) })
            .eq('mbrid', safeMember.mbrid),
          opacSaveMemberAudit(supabase, {
            ...auditStore,
            [mKey]: { ...existingExtra, loginHistory: nextLoginHistory },
          }),
        ]),
        new Promise<void>((resolve) => setTimeout(resolve, 1800)),
      ]);

      res.json({ success: true, token, expiresAt: exp * 1000, member: safeMember });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบสมาชิก กรุณาลองใหม่อีกครั้ง' });
      return true;
    }
  }

  if (cleanAction === 'member-status' && method === 'GET') {
    try {
      const session = opacVerifyMemberSession(req);
      if (!session) {
        res.json({ success: true, authenticated: false, member: null });
        return true;
      }
      const [memberRes, clsRes] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
      ]);
      if (memberRes.error || !memberRes.data) {
        res.json({ success: true, authenticated: false, member: null });
        return true;
      }
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) classifyMap.set(Number(c.code), String(c.description || ''));
      res.json({ success: true, authenticated: true, member: opacSafeMember(memberRes.data, classifyMap) });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบสถานะสมาชิกได้' });
      return true;
    }
  }

  if (cleanAction === 'member-logout' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (session?.jti) revokedTokenIds.add(session.jti);
    res.json({ success: true });
    return true;
  }

  if (cleanAction === 'member-profile' && method === 'GET') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนดูข้อมูลโปรไฟล์' });
      return true;
    }
    try {
      const [memberRes, clsRes, auditStore] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
        opacLoadMemberAudit(supabase),
      ]);
      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
        return true;
      }
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) classifyMap.set(Number(c.code), String(c.description || ''));
      const safeMember = opacSafeMember(memberRes.data, classifyMap);
      const extra = auditStore[String(safeMember.mbrid)] || {};
      res.json({
        success: true,
        profile: {
          ...safeMember,
          loginHistory: Array.isArray(extra.loginHistory) ? extra.loginHistory : [],
          editHistory: Array.isArray(extra.editHistory) ? extra.editHistory : [],
        },
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลโปรไฟล์สมาชิกได้' });
      return true;
    }
  }

  if (cleanAction === 'member-profile' && method === 'PUT') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนแก้ไขข้อมูลส่วนตัว' });
      return true;
    }
    const nickname = String(req.body?.nickname ?? '').trim();
    const homePhone = String(req.body?.home_phone ?? '').trim();
    const email = String(req.body?.email ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    const avatarCheck = opacValidateMemberAvatar(req.body?.image_url);
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (nickname.length > 60) {
      res.status(400).json({ success: false, error: 'ความยาวชื่อเล่นเกินกำหนด' });
      return true;
    }
    if (homePhone.length > 40) {
      res.status(400).json({ success: false, error: 'เบอร์โทรศัพท์ยาวเกินกำหนด' });
      return true;
    }
    if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      res.status(400).json({ success: false, error: 'รูปแบบอีเมลไม่ถูกต้อง' });
      return true;
    }
    if (address.length > 500) {
      res.status(400).json({ success: false, error: 'ที่อยู่ต้องไม่เกิน 500 ตัวอักษร' });
      return true;
    }
    if (!avatarCheck.valid) {
      res.status(400).json({ success: false, error: avatarCheck.error });
      return true;
    }
    if (newPassword || confirmPassword) {
      if (newPassword.length < OPAC_MIN_MEMBER_PWD_LEN || newPassword.length > 128) {
        res.status(400).json({
          success: false,
          error: `กรุณากำหนดรหัสผ่านใหม่อย่างน้อย ${OPAC_MIN_MEMBER_PWD_LEN} ตัวอักษร`,
        });
        return true;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ success: false, error: 'รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน' });
        return true;
      }
    }

    try {
      const [memberRes, clsRes, auditStore] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('mbr_classify_dm').select('code, description'),
        opacLoadMemberAudit(supabase),
      ]);
      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิก' });
        return true;
      }
      const prevRow = memberRes.data;
      const changedFields: string[] = [];
      if (String(prevRow.nickname || '').trim() !== nickname) changedFields.push('ชื่อเล่น');
      if (String(prevRow.home_phone || '').trim() !== homePhone) changedFields.push('เบอร์โทร');
      if (String(prevRow.email || '').trim() !== email) changedFields.push('อีเมล');
      if (String(prevRow.address || '').trim() !== address) changedFields.push('ที่อยู่');
      if (String(prevRow.image_url || '').trim() !== avatarCheck.value) changedFields.push('รูปประจำตัว');
      if (newPassword) changedFields.push('รหัสผ่าน');

      const nowIso = new Date().toISOString();
      const updatePayload: Record<string, any> = {
        nickname,
        home_phone: homePhone,
        email,
        address,
        image_url: avatarCheck.value,
        last_change_dt: opacDbDatetime(nowIso),
      };
      if (newPassword) {
        updatePayload.password = opacHashMemberPwdScrypt(newPassword);
      }

      let { error: updErr } = await supabase.from('member').update(updatePayload).eq('mbrid', session.mbrid);
      if (updErr && newPassword && (updErr.code === '22001' || String(updErr.message || '').toLowerCase().includes('too long'))) {
        updatePayload.password = crypto.createHash('md5').update(newPassword).digest('hex');
        const retry = await supabase.from('member').update(updatePayload).eq('mbrid', session.mbrid);
        updErr = retry.error;
      }
      if (updErr) {
        res.status(500).json({ success: false, error: 'ไม่สามารถบันทึกข้อมูลส่วนตัวลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง' });
        return true;
      }

      const { data: updatedRow } = await supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle();
      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) classifyMap.set(Number(c.code), String(c.description || ''));
      const safeMember = opacSafeMember(updatedRow || { ...prevRow, ...updatePayload }, classifyMap);

      const mKey = String(safeMember.mbrid);
      const existingExtra = auditStore[mKey] || {};
      const nextEditHistory = [
        {
          id: `medit_${Date.now()}`,
          at: nowIso,
          action: newPassword ? 'แก้ไขข้อมูลส่วนตัวและรหัสผ่าน' : 'แก้ไขข้อมูลส่วนตัว',
          summary: changedFields.length > 0 ? `อัปเดต ${changedFields.join(', ')}` : 'บันทึกข้อมูลโปรไฟล์ส่วนตัว',
        },
        ...(Array.isArray(existingExtra.editHistory) ? existingExtra.editHistory : []),
      ].slice(0, 50);

      await opacSaveMemberAudit(supabase, {
        ...auditStore,
        [mKey]: { ...existingExtra, editHistory: nextEditHistory },
      });

      res.json({
        success: true,
        passwordChanged: Boolean(newPassword),
        profile: {
          ...safeMember,
          loginHistory: Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : [],
          editHistory: nextEditHistory,
        },
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลโปรไฟล์สมาชิก' });
      return true;
    }
  }

  if (cleanAction === 'member-library' && method === 'GET') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนเข้าดูข้อมูลห้องสมุดของฉัน' });
      return true;
    }
    try {
      const [memberRes, clsRes, matRes, privRes, colRes, configsRes, holdsRes, histRes, accRes, settingsRes, finNoticesRes, finReceiptsRes, booksRaw] =
        await Promise.all([
          supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('mbr_classify_dm').select('code, description'),
          supabase.from('material_type_dm').select('code, description'),
          supabase.from('checkout_privs').select('*'),
          supabase.from('collection_dm').select('*'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['copy_metadata', 'library_attendance_logs', 'computer_usage_logs', 'biblio_statuses', 'library_settings', 'holidays', 'acq_billing_pos_data', 'ebook_loans_registry', 'member_reading_logs']),
          supabase
            .from('biblio_hold')
            .select('bibid, copyid, holdid, hold_begin_dt, mbrid')
            .order('hold_begin_dt', { ascending: true })
            .order('holdid', { ascending: true }),
          supabase
            .from('biblio_status_hist')
            .select('bibid, copyid, status_cd, status_begin_dt, due_back_dt, mbrid, renewal_count')
            .eq('mbrid', session.mbrid)
            .order('status_begin_dt', { ascending: false })
            .limit(300),
          supabase
            .from('member_account')
            .select('transid, mbrid, create_dt, transaction_type_cd, amount, description')
            .eq('mbrid', session.mbrid)
            .order('transid', { ascending: true })
            .limit(200),
          supabase
            .from('settings')
            .select('*')
            .limit(1)
            .then((r) => r, () => ({ data: [] })),
          supabase
            .from('fin_billing_notices')
            .select('*')
            .limit(300)
            .then((r) => r, () => ({ data: null })),
          supabase
            .from('fin_receipts')
            .select('*')
            .limit(300)
            .then((r) => r, () => ({ data: null })),
          opacFetchPagedBooks(supabase, OPAC_BOOKS_SAFE_SELECT),
        ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิกนี้ในระบบ' });
        return true;
      }

      const classifyMap = new Map<number, string>();
      for (const c of clsRes.data || []) classifyMap.set(Number(c.code), String(c.description || ''));
      const member = opacSafeMember(memberRes.data, classifyMap);
      const isSuspended = member.is_active === 'N';

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? configMap.copy_metadata : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];

      const copyNoMap = opacComputeCopyNoMap(booksRaw);
      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const bookByBarcode = new Map<string, any>();
      const enrichedBooks = booksRaw.map((b) => {
        const mergedRaw = opacApplyCopyMeta(b, copyMetadata);
        const formattedAcc = opacFormatAcc(mergedRaw.accession_no);
        const copyNo = copyNoMap.get(String(mergedRaw.id)) || 1;
        const fullCallNumber = opacFormatFullCallNumber(mergedRaw, copyNo);
        const merged = {
          ...mergedRaw,
          accession_no: formattedAcc || String(mergedRaw.accession_no || '').trim(),
          barcode: formattedAcc || String(mergedRaw.barcode || '').trim(),
          copy_no: copyNo,
          call_number: fullCallNumber || String(mergedRaw.call_number || '').trim(),
        };
        const ids = opacResolveBookIds(merged);
        if (!bookByCopyId.has(ids.copyid)) bookByCopyId.set(ids.copyid, merged);
        const hashedId = opacHashPositiveInt(String(merged.id || ''));
        if (!bookByCopyId.has(hashedId)) bookByCopyId.set(hashedId, merged);
        const rawAccDigits = String(b.accession_no || b.barcode || '').replace(/\D/g, '');
        if (rawAccDigits.length > 0 && rawAccDigits.length <= 8) {
          const shortCopyId = parseInt(rawAccDigits, 10);
          if (shortCopyId > 0 && !bookByCopyId.has(shortCopyId)) {
            bookByCopyId.set(shortCopyId, merged);
          }
        }
        if (!bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, merged);
        const barRaw = String(merged.barcode || '').trim().toLowerCase();
        const accRaw = String(merged.accession_no || '').trim().toLowerCase();
        if (barRaw) {
          bookByBarcode.set(barRaw, merged);
          bookByBarcode.set(barRaw.replace(/^0+/, ''), merged);
        }
        if (accRaw) {
          bookByBarcode.set(accRaw, merged);
          bookByBarcode.set(accRaw.replace(/^0+/, ''), merged);
        }
        return { book: merged, ids };
      });

      const allHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const todayYmd = opacBangkokTodayYmd();

      const latestHistByCopyId = new Map<number, any>();
      for (const h of histRes.data || []) {
        const cid = Number(h.copyid);
        if (cid && !latestHistByCopyId.has(cid)) latestHistByCopyId.set(cid, h);
      }
      const libCalendar = await opacFetchLibraryCalendar(supabase, {
        settingsRow: Array.isArray(settingsRes?.data) && settingsRes.data.length > 0 ? settingsRes.data[0] : null,
        holidaysConfig: Array.isArray(configMap.holidays) ? configMap.holidays : [],
        adminLibSettings: configMap.library_settings || null,
      });

      const activeLoans = enrichedBooks
        .map(({ book, ids }) => {
          if (opacIsCheckedOut(book.status, biblioStatuses) && !opacLoanMatchesMember(book, member)) {
            const hasBorrowerMeta = Boolean(String(book.borrower_id || '').trim() || String(book.borrower_name || '').trim());
            const latestHist = !hasBorrowerMeta ? latestHistByCopyId.get(ids.copyid) : null;
            const scd = String(latestHist?.status_cd || '').trim().toLowerCase();
            if (latestHist && (scd === 'out' || scd === 'rnw')) {
              return {
                book: {
                  ...book,
                  borrower_id: String(member.mbrid),
                  due_date: opacNormalizeYmd(latestHist.due_back_dt) || book.due_date || '',
                  checkout_date: opacNormalizeYmd(latestHist.status_begin_dt) || book.checkout_date || '',
                  renewal_count: Number(latestHist.renewal_count ?? book.renewal_count ?? 0),
                },
                ids,
              };
            }
          }
          return { book, ids };
        })
        .filter(({ book }) => opacIsCheckedOut(book.status, biblioStatuses) && opacLoanMatchesMember(book, member))
        .map(({ book, ids }) => {
          const priv = opacResolvePriv(member.classification, book, privRes.data || [], matRes.data || [], colRes.data || []);
          const dueDateYmd = opacNormalizeYmd(book.due_date) || '';
          const checkoutDateYmd = opacNormalizeYmd(book.checkout_date) || '';
          const daysRemaining = dueDateYmd ? opacDiffDays(todayYmd, dueDateYmd) : 0;
          const overdueDays =
            dueDateYmd && todayYmd > dueDateYmd
              ? opacCountOverdueFineDays(dueDateYmd, todayYmd, libCalendar, book.library_branch)
              : 0;
          const estimatedFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          const renewalCount = Number(book.renewal_count || 0);
          const otherHolds = allHolds.filter(
            (h: any) => Number(h.mbrid) !== member.mbrid && (Number(h.copyid) === ids.copyid || Number(h.bibid) === ids.bibid)
          );
          const heldByOthers = otherHolds.length > 0;
          let renewBlockedReason = '';
          if (isSuspended) renewBlockedReason = 'บัญชีสมาชิกถูกระงับการใช้งานชั่วคราว';
          else if (heldByOthers) renewBlockedReason = 'มีสมาชิกท่านอื่นจองต่ออยู่ ไม่สามารถยืมต่อได้';
          else if (priv.renewalLimit <= 0) renewBlockedReason = 'ประเภททรัพยากรนี้ไม่อนุญาตให้ยืมต่อ';
          else if (renewalCount >= priv.renewalLimit) {
            renewBlockedReason = `ยืมต่อครบสิทธิ์สูงสุดแล้ว (${renewalCount}/${priv.renewalLimit} ครั้ง)`;
          }
          return {
            book_id: String(book.id),
            title: String(book.title || 'ไม่ระบุชื่อเรื่อง'),
            subtitle: String(book.subtitle || ''),
            author: String(book.author || ''),
            isbn: String(book.isbn || ''),
            call_number: String(book.call_number || ''),
            barcode: String(book.barcode || book.accession_no || ''),
            accession_no: String(book.accession_no || ''),
            category: String(book.category || 'ทั่วไป'),
            resource_type: priv.resourceType,
            cover_image: String(book.cover_image || ''),
            checkout_date: checkoutDateYmd,
            due_date: dueDateYmd,
            days_remaining: daysRemaining,
            overdue_days: overdueDays,
            daily_fine_rate: priv.dailyFineRate,
            estimated_fine: estimatedFine,
            renewal_count: renewalCount,
            renewal_limit: priv.renewalLimit,
            loan_days: priv.loanDays,
            held_by_others: heldByOthers,
            other_hold_count: otherHolds.length,
            can_renew: !renewBlockedReason,
            renew_blocked_reason: renewBlockedReason,
          };
        })
        .sort((a, b) => (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31'));

      const holdMaxDaysRaw = Number(
        configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;
      const hldHistRows = (Array.isArray(histRes.data) ? histRes.data : []).filter(
        (hr: any) => String(hr?.status_cd || '').trim().toLowerCase() === 'hld'
      );

      const reservations = allHolds
        .filter((h: any) => Number(h.mbrid) === member.mbrid)
        .map((h: any) => {
          const bibid = Number(h.bibid || 0);
          const copyid = Number(h.copyid || 0);
          const holdid = Number(h.holdid || 0);
          const matchedBook = bookByCopyId.get(copyid) || bookByBibId.get(bibid) || null;
          const queueForCopy = allHolds.filter(
            (x: any) => Number(x.copyid) === copyid || (bibid > 0 && Number(x.bibid) === bibid)
          );
          const pos = queueForCopy.findIndex((x: any) => Number(x.holdid) === holdid);
          const checkedOutNow = Boolean(matchedBook && opacIsCheckedOut(matchedBook.status, biblioStatuses));
          const checkoutDateYmd = checkedOutNow ? opacNormalizeYmd(matchedBook?.checkout_date) || '' : '';
          const dueDateYmd = checkedOutNow ? opacNormalizeYmd(matchedBook?.due_date) || '' : '';
          const holdBeginYmd = opacNormalizeYmd(h.hold_begin_dt) || todayYmd;
          const matchedHldHist = hldHistRows.find(
            (hr: any) => Number(hr.copyid) === copyid && Boolean(opacNormalizeYmd(hr.due_back_dt))
          );
          const pickupDueDateYmd =
            (matchedHldHist ? opacNormalizeYmd(matchedHldHist.due_back_dt) : null) ||
            (checkedOutNow && dueDateYmd
              ? opacAddDays(dueDateYmd, holdMaxDays)
              : opacAddDays(holdBeginYmd, holdMaxDays));
          const pickupDaysRemaining = pickupDueDateYmd ? opacDiffDays(todayYmd, pickupDueDateYmd) : 0;
          const barcodeVal = matchedBook
            ? opacFormatAcc(matchedBook.accession_no) || String(matchedBook.barcode || '').trim() || String(matchedBook.id || '')
            : String(copyid || '');
          return {
            id: `hold_${bibid}_${copyid}_${holdid}`,
            holdid,
            bibid,
            copyid,
            book_id: matchedBook ? String(matchedBook.id) : '',
            barcode: barcodeVal,
            title: matchedBook ? String(matchedBook.title || '') : `หนังสือรหัส #${copyid}`,
            author: matchedBook ? String(matchedBook.author || '') : '',
            call_number: matchedBook ? String(matchedBook.call_number || '') : '',
            cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
            checkout_date: checkoutDateYmd,
            due_date: dueDateYmd,
            pickup_due_date: pickupDueDateYmd,
            pickup_days_remaining: pickupDaysRemaining,
            is_checked_out: checkedOutNow,
            book_status: matchedBook ? String(matchedBook.status || '').trim() : '',
            hold_begin_dt: String(h.hold_begin_dt || ''),
            queue_position: pos >= 0 ? pos + 1 : 1,
            total_in_queue: Math.max(1, queueForCopy.length),
          };
        });

      // Paired Borrowing History Cycles (7 requested columns)
      const histRows = Array.isArray(histRes.data) ? histRes.data : [];
      const chronological = [...histRows].sort((a: any, b: any) =>
        String(a.status_begin_dt || '').localeCompare(String(b.status_begin_dt || ''))
      );
      const crtStatusDesc =
        String(
          biblioStatuses.find((s: any) => String(s?.code || '').trim().toLowerCase() === 'crt')?.description || ''
        ).trim() || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ';
      const inStatusDesc =
        String(
          biblioStatuses.find((s: any) => String(s?.code || '').trim().toLowerCase() === 'in')?.description || ''
        ).trim() || 'อยู่บนชั้น';
      const cycles: any[] = [];
      const openCycleByCopy = new Map<number, any>();
      const lastCrtCycleByCopy = new Map<number, any>();
      const borrowCountByBookKey = new Map<string, number>();

      for (let i = 0; i < chronological.length; i++) {
        const row = chronological[i];
        const code = String(row.status_cd || '').trim().toLowerCase();
        const copyid = Number(row.copyid || 0);
        const bibid = Number(row.bibid || 0);
        const matchedBook = bookByCopyId.get(copyid) || bookByBibId.get(bibid) || null;
        const bookKey = matchedBook ? String(matchedBook.id) : `copy_${copyid}`;
        const bookTitle = matchedBook ? String(matchedBook.title || '').trim() : `หนังสือ #${copyid}`;

        if (code === 'out') {
          const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
          borrowCountByBookKey.set(bookKey, nextBorrowNum);
          const cycle = {
            id: `loan_${copyid}_${row.status_begin_dt}_${i}`,
            book_id: matchedBook ? String(matchedBook.id) : '',
            bibid,
            copyid,
            title: bookTitle,
            author: matchedBook ? String(matchedBook.author || '') : '',
            call_number: matchedBook ? String(matchedBook.call_number || '') : '',
            barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
            cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
            status_cd: 'out',
            status_label: 'กำลังยืม',
            borrowed_at: String(row.status_begin_dt || ''),
            due_date: opacNormalizeYmd(row.due_back_dt) || '',
            returned_at: '',
            renewal_count: Number(row.renewal_count || 0),
            borrow_times: nextBorrowNum,
          };
          cycles.push(cycle);
          openCycleByCopy.set(copyid, cycle);
          lastCrtCycleByCopy.delete(copyid);
        } else if (code === 'rnw') {
          const existing = openCycleByCopy.get(copyid);
          if (existing) {
            existing.due_date = opacNormalizeYmd(row.due_back_dt) || existing.due_date;
            existing.renewal_count = Math.max(existing.renewal_count + 1, Number(row.renewal_count || 1));
            existing.status_cd = 'rnw';
            existing.status_label = 'ยืมต่อ';
          } else {
            const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
            borrowCountByBookKey.set(bookKey, nextBorrowNum);
            const cycle = {
              id: `rnw_${copyid}_${row.status_begin_dt}_${i}`,
              book_id: matchedBook ? String(matchedBook.id) : '',
              bibid,
              copyid,
              title: bookTitle,
              author: matchedBook ? String(matchedBook.author || '') : '',
              call_number: matchedBook ? String(matchedBook.call_number || '') : '',
              barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
              cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
              status_cd: 'rnw',
              status_label: 'ยืมต่อ',
              borrowed_at: String(row.status_begin_dt || ''),
              due_date: opacNormalizeYmd(row.due_back_dt) || '',
              returned_at: '',
              renewal_count: Math.max(1, Number(row.renewal_count || 1)),
              borrow_times: nextBorrowNum,
            };
            cycles.push(cycle);
            openCycleByCopy.set(copyid, cycle);
          }
        } else if (code === 'crt' || code === 'in' || code === 'lst') {
          const existing = openCycleByCopy.get(copyid);
          if (existing) {
            existing.returned_at = String(row.status_begin_dt || '');
            if (!existing.due_date && row.due_back_dt) {
              existing.due_date = opacNormalizeYmd(row.due_back_dt) || '';
            }
            if (code === 'lst') {
              existing.status_cd = 'lst';
              existing.status_label = 'แจ้งหาย/ชำรุด';
              lastCrtCycleByCopy.delete(copyid);
            } else if (code === 'crt') {
              existing.status_cd = 'crt';
              existing.status_label = crtStatusDesc;
              lastCrtCycleByCopy.set(copyid, existing);
            } else {
              existing.status_cd = 'in';
              existing.status_label = inStatusDesc;
              lastCrtCycleByCopy.delete(copyid);
            }
            openCycleByCopy.delete(copyid);
          } else if (code === 'in' && lastCrtCycleByCopy.has(copyid)) {
            const crtCycle = lastCrtCycleByCopy.get(copyid);
            crtCycle.status_cd = 'in';
            crtCycle.status_label = inStatusDesc;
            lastCrtCycleByCopy.delete(copyid);
          } else if (code === 'crt' || code === 'lst') {
            const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
            borrowCountByBookKey.set(bookKey, nextBorrowNum);
            const dueY = opacNormalizeYmd(row.due_back_dt);
            const created = {
              id: `ret_${copyid}_${row.status_begin_dt}_${i}`,
              book_id: matchedBook ? String(matchedBook.id) : '',
              bibid,
              copyid,
              title: bookTitle,
              author: matchedBook ? String(matchedBook.author || '') : '',
              call_number: matchedBook ? String(matchedBook.call_number || '') : '',
              barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
              cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
              status_cd: code === 'lst' ? 'lst' : 'crt',
              status_label: code === 'lst' ? 'แจ้งหาย/ชำรุด' : crtStatusDesc,
              borrowed_at: dueY ? opacShiftDays(dueY, -7) : String(row.status_begin_dt || ''),
              due_date: dueY || '',
              returned_at: String(row.status_begin_dt || ''),
              renewal_count: Number(row.renewal_count || 0),
              borrow_times: nextBorrowNum,
            };
            cycles.push(created);
            if (code === 'crt') {
              lastCrtCycleByCopy.set(copyid, created);
            }
          }
        }
      }

      for (const loan of activeLoans) {
        const matchOpen = cycles.find((c) => c.book_id === loan.book_id && !c.returned_at);
        if (matchOpen) {
          matchOpen.due_date = loan.due_date || matchOpen.due_date;
          matchOpen.renewal_count = Math.max(matchOpen.renewal_count, loan.renewal_count);
          matchOpen.status_cd = loan.renewal_count > 0 ? 'rnw' : 'out';
          matchOpen.status_label = loan.renewal_count > 0 ? 'ยืมต่อ' : 'กำลังยืม';
        } else {
          const nextBorrowNum = (borrowCountByBookKey.get(loan.book_id) || 0) + 1;
          borrowCountByBookKey.set(loan.book_id, nextBorrowNum);
          cycles.push({
            id: `active_cycle_${loan.book_id}`,
            book_id: loan.book_id,
            bibid: 0,
            copyid: 0,
            title: loan.title,
            author: loan.author,
            call_number: loan.call_number,
            barcode: loan.barcode,
            cover_image: loan.cover_image,
            status_cd: loan.renewal_count > 0 ? 'rnw' : 'out',
            status_label: loan.renewal_count > 0 ? 'ยืมต่อ' : 'กำลังยืม',
            borrowed_at: loan.checkout_date || todayYmd,
            due_date: loan.due_date,
            returned_at: '',
            renewal_count: loan.renewal_count,
            borrow_times: nextBorrowNum,
          });
        }
      }

      const borrowingHistory = cycles
        .map((c) => {
          const key = c.book_id || `copy_${c.copyid}`;
          return { ...c, borrow_times: borrowCountByBookKey.get(key) || c.borrow_times || 1 };
        })
        .sort((a, b) => (b.borrowed_at || '').localeCompare(a.borrowed_at || ''));

      // System Letterhead / Document Settings (merged from system_admin_configs.library_settings & settings table)
      const settingsRow = Array.isArray(settingsRes?.data) && settingsRes.data[0] ? settingsRes.data[0] : {};
      const libCfg = configMap.library_settings && typeof configMap.library_settings === 'object' ? configMap.library_settings : {};
      const documentSettings = {
        institutionName: String(
          libCfg.institutionName || settingsRow.institution_name || 'สถาบันการศึกษาอิบนุอับบาส'
        ).trim(),
        libraryNameTh: String(
          libCfg.libraryNameTh || settingsRow.library_name || 'IAB IQRA LIBRARY'
        ).trim(),
        libraryNameEn: String(
          libCfg.libraryNameEn || settingsRow.library_name_en || ''
        ).trim(),
        taxId: String(libCfg.taxId || settingsRow.tax_id || '').trim(),
        headerLogoUrl: String(
          libCfg.headerLogoUrl || settingsRow.library_image_url || 'https://i.postimg.cc/rwpf96n1/loko-h-xngsm-d-2.png'
        ).trim(),
        address: String(libCfg.address || settingsRow.library_address || '')
          .trim()
          .replace(/^ที่อยู่\s*/, ''),
        phone: String(libCfg.phone || settingsRow.library_phone || '').trim(),
        lineId: String(libCfg.lineId || settingsRow.line_id || '').trim(),
        email: String(libCfg.email || libCfg.centralEmail || settingsRow.email_settings || '').trim(),
      };

      // Unified OPAC Overdue & Lost-Book Fine History (100% synced with Billing Notices & Receipts)
      let accountRows = Array.isArray(accRes.data) ? accRes.data : [];
      try {
        const procCheck = await ensureLostBookProcessingFeeForMember({
          supabase,
          mbrid: member.mbrid,
        });
        if (procCheck.insertedRows.length > 0) {
          const { data: refreshedAcc } = await supabase
            .from('member_account')
            .select('transid, mbrid, create_dt, transaction_type_cd, amount, description')
            .eq('mbrid', member.mbrid)
            .order('transid', { ascending: true })
            .limit(200);
          if (Array.isArray(refreshedAcc)) accountRows = refreshedAcc;
        }
      } catch {}

      const billingPosCfg =
        configMap.acq_billing_pos_data && typeof configMap.acq_billing_pos_data === 'object'
          ? configMap.acq_billing_pos_data
          : {};
      const posNoticesRaw = [
        ...(Array.isArray(finNoticesRes?.data) ? finNoticesRes.data : []),
        ...(Array.isArray(billingPosCfg.notices) ? billingPosCfg.notices : []),
      ];
      const posReceiptsRaw = [
        ...(Array.isArray(finReceiptsRes?.data) ? finReceiptsRes.data : []),
        ...(Array.isArray(billingPosCfg.receipts) ? billingPosCfg.receipts : []),
      ];

      const unifiedFines = buildUnifiedMemberOverdueHistory({
        member,
        accountRows,
        posNoticesRaw,
        posReceiptsRaw,
        activeLoans,
        borrowingHistory,
        bookByBarcode,
      });
      const overdueHistory = unifiedFines.overdueHistory;
      const fineBalance = unifiedFines.fineBalance;

      const [attTableRes, pcTableRes] = await Promise.all([
        supabase
          .from('library_attendance_logs')
          .select('*')
          .eq('mbrid', member.mbrid)
          .order('checked_in_at', { ascending: false })
          .limit(200)
          .then((r) => r, () => ({ data: null })),
        supabase
          .from('library_computer_usage_logs')
          .select('*')
          .eq('mbrid', member.mbrid)
          .order('started_at', { ascending: false })
          .limit(200)
          .then((r) => r, () => ({ data: null })),
      ]);

      const barLower = member.barcode_nmbr.toLowerCase();
      const matchesLog = (item: any) =>
        Boolean(item) &&
        (Number(item.mbrid || 0) === member.mbrid ||
          (Boolean(barLower) && String(item.barcode || '').trim().toLowerCase() === barLower));

      const usageById = new Map<string, any>();
      const pushAtt = (item: any) => {
        const ts = String(item.checkedInAt || item.checked_in_at || '').trim();
        const id = String(item.id || `att_${ts}`);
        if (!id || usageById.has(id)) return;
        usageById.set(id, {
          id,
          type: 'attendance',
          timestamp: ts,
          endedAt: '',
          stationId: '',
          purpose: String(item.purpose || 'เข้าใช้บริการห้องสมุด'),
          status: 'เช็กอินแล้ว',
          durationMinutes: null,
        });
      };
      const pushPc = (item: any) => {
        const started = String(item.startedAt || item.started_at || '').trim();
        const ended = String(item.endedAt || item.ended_at || '').trim();
        const id = String(item.id || `pc_${started}`);
        if (!id || usageById.has(id)) return;
        let durationMinutes: number | null = null;
        if (started && ended) {
          const diffMs = new Date(ended).getTime() - new Date(started).getTime();
          if (!Number.isNaN(diffMs) && diffMs >= 0) durationMinutes = Math.max(1, Math.round(diffMs / 60_000));
        }
        usageById.set(id, {
          id,
          type: 'computer',
          timestamp: started,
          endedAt: ended,
          stationId: String(item.stationId || item.station_id || 'PC'),
          purpose: String(item.purpose || 'ใช้เครื่องคอมพิวเตอร์ห้องสมุด'),
          status: String(item.status || (ended ? 'completed' : 'active')),
          durationMinutes,
        });
      };

      for (const r of attTableRes?.data || []) if (matchesLog(r)) pushAtt(r);
      for (const r of Array.isArray(configMap.library_attendance_logs) ? configMap.library_attendance_logs : []) {
        if (matchesLog(r)) pushAtt(r);
      }
      for (const r of pcTableRes?.data || []) if (matchesLog(r)) pushPc(r);
      for (const r of Array.isArray(configMap.computer_usage_logs) ? configMap.computer_usage_logs : []) {
        if (matchesLog(r)) pushPc(r);
      }
      const usageHistory = Array.from(usageById.values()).sort((a, b) =>
        (b.timestamp || '').localeCompare(a.timestamp || '')
      );
      const attendanceCheckinCount = usageHistory.filter((u) => u.type === 'attendance').length;
      const computerUsageCount = usageHistory.filter((u) => u.type === 'computer').length;

      const readerStats = await opacComputeMemberReaderStats({
        supabase,
        memberRow: memberRes.data,
        memberBarcode: member.barcode_nmbr,
        currentPhysicalBorrowsFloor: borrowingHistory.length,
        classifyMap,
        ebookRegistryFallback: Array.isArray(configMap.ebook_loans_registry) ? configMap.ebook_loans_registry : [],
        readingLogsConfigFallback: Array.isArray(configMap.member_reading_logs) ? configMap.member_reading_logs : [],
      });

      res.json({
        success: true,
        member,
        documentSettings,
        activeLoans,
        reservations,
        borrowingHistory,
        overdueHistory,
        usageHistory,
        summary: {
          activeLoansCount: activeLoans.length,
          overdueActiveCount: activeLoans.filter((l) => l.overdue_days > 0).length,
          totalBorrowingsCount: borrowingHistory.length,
          totalOverdueHistoryCount: overdueHistory.length,
          totalUsageCount: usageHistory.length,
          attendanceCheckinCount,
          computerUsageCount,
          reservationsCount: reservations.length,
          fineBalance: Math.max(0, fineBalance),
          overallReaderRank: readerStats.overallReaderRank,
          overallReadersTotal: readerStats.overallReadersTotal,
          gradeReaderRank: readerStats.gradeReaderRank,
          gradeReadersTotal: readerStats.gradeReadersTotal,
          readerGradeGroup: readerStats.readerGradeGroup,
          readingLogsCount: readerStats.readingLogsCount,
        },
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลห้องสมุดของฉันได้ กรุณาลองใหม่อีกครั้ง' });
      return true;
    }
  }

  if (cleanAction === 'member-renew' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการยืมต่อ' });
      return true;
    }
    const bookId = String(req.body?.bookId || '').trim();
    if (!bookId || bookId.length > 128) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการหนังสือที่ต้องการยืมต่อ' });
      return true;
    }
    try {
      const [memberRes, bookRes, configsRes, matRes, privRes, colRes, holdsRes] = await Promise.all([
        supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
        supabase.from('books').select(OPAC_BOOKS_SAFE_SELECT).eq('id', bookId).maybeSingle(),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'biblio_statuses']),
        supabase.from('material_type_dm').select('code, description'),
        supabase.from('checkout_privs').select('*'),
        supabase.from('collection_dm').select('*'),
        supabase.from('biblio_hold').select('bibid, copyid, holdid, mbrid'),
      ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
        return true;
      }
      const member = opacSafeMember(memberRes.data);
      if (member.is_active === 'N') {
        res.status(403).json({ success: false, error: 'บัญชีสมาชิกถูกระงับการใช้งานชั่วคราว ไม่สามารถยืมต่อได้' });
        return true;
      }
      if (bookRes.error || !bookRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลหนังสือรายการนี้' });
        return true;
      }

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? { ...configMap.copy_metadata } : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];

      const book = opacApplyCopyMeta(bookRes.data, copyMetadata);
      if (!opacIsCheckedOut(book.status, biblioStatuses) || !opacLoanMatchesMember(book, member)) {
        res.status(403).json({ success: false, error: 'ไม่สามารถยืมต่อรายการนี้ได้ เนื่องจากไม่ใช่รายการที่ท่านกำลังยืมอยู่' });
        return true;
      }

      const ids = opacResolveBookIds(book);
      const heldByOther = (holdsRes.data || []).some(
        (h: any) => Number(h.mbrid) !== member.mbrid && (Number(h.copyid) === ids.copyid || Number(h.bibid) === ids.bibid)
      );
      if (heldByOther) {
        res.status(400).json({ success: false, error: 'ไม่สามารถยืมต่อได้ เนื่องจากหนังสือเล่มนี้มีสมาชิกท่านอื่นจองต่ออยู่' });
        return true;
      }

      const priv = opacResolvePriv(member.classification, book, privRes.data || [], matRes.data || [], colRes.data || []);
      const currentRenewalCount = Number(book.renewal_count || 0);
      if (priv.renewalLimit <= 0) {
        res.status(400).json({ success: false, error: 'ประเภททรัพยากรนี้ไม่อนุญาตให้ยืมต่อออนไลน์' });
        return true;
      }
      if (currentRenewalCount >= priv.renewalLimit) {
        res.status(400).json({
          success: false,
          error: `หนังสือเล่มนี้ยืมต่อครบสิทธิ์สูงสุดแล้ว (${currentRenewalCount}/${priv.renewalLimit} ครั้ง)`,
        });
        return true;
      }

      const todayYmd = opacBangkokTodayYmd();
      const curDueYmd = opacNormalizeYmd(book.due_date) || todayYmd;
      const nextDueYmd = opacAddDays(curDueYmd > todayYmd ? curDueYmd : todayYmd, priv.loanDays);
      const nextRenewalCount = currentRenewalCount + 1;
      const nowIso = new Date().toISOString();

      const rawAcc = String(book.accession_no || book.barcode || '').trim();
      const cleanAcc = opacFormatAcc(rawAcc);
      const prevEntry =
        copyMetadata[book.id] ||
        (rawAcc ? copyMetadata[`acc_${rawAcc}`] : undefined) ||
        (cleanAcc ? copyMetadata[`acc_${cleanAcc}`] : {}) ||
        {};
      const nextEntry = { ...prevEntry, due_date: nextDueYmd, renewal_count: nextRenewalCount, updated_at: nowIso };
      copyMetadata[book.id] = nextEntry;
      if (rawAcc) copyMetadata[`acc_${rawAcc}`] = nextEntry;
      if (cleanAcc) copyMetadata[`acc_${cleanAcc}`] = nextEntry;

      await supabase.from('system_admin_configs').upsert(
        { config_key: 'copy_metadata', config_value: copyMetadata, updated_at: nowIso },
        { onConflict: 'config_key' }
      );
      try {
        await supabase.from('books').update({ updated_at: nowIso }).eq('id', book.id);
      } catch {
        // Non-fatal
      }
      try {
        await supabase.from('biblio_status_hist').insert({
          bibid: ids.bibid,
          copyid: ids.copyid,
          status_cd: 'rnw',
          status_begin_dt: opacDbDatetime(nowIso),
          due_back_dt: `${nextDueYmd} 00:00:00`,
          mbrid: member.mbrid,
          renewal_count: nextRenewalCount,
          user_id: null,
        });
      } catch {
        // Non-fatal
      }
      try {
        await supabase.from('member').update({ last_activity_dt: opacDbDatetime(nowIso) }).eq('mbrid', member.mbrid);
      } catch {
        // Non-fatal
      }

      await opacRecordMemberNotification(supabase, {
        mbrid: member.mbrid,
        type: 'renewed',
        severity: 'success',
        title: 'แจ้งเตือนการต่ออายุ',
        message: `ต่ออายุหนังสือ "${String(book.title || book.id)}" สำเร็จ (ครั้งที่ ${nextRenewalCount}/${priv.renewalLimit}) กำหนดส่งคืนใหม่วันที่ ${opacFormatThaiShortYmd(nextDueYmd)}`,
        bookId: String(book.id),
        bookTitle: String(book.title || ''),
      });
      if (nextRenewalCount >= 3) {
        await opacRecordMemberNotification(supabase, {
          mbrid: member.mbrid,
          type: 'renewal_limit_3',
          severity: 'warning',
          title: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
          message: `หนังสือ "${String(book.title || book.id)}" ต่ออายุครบ ${nextRenewalCount} ครั้งแล้ว ไม่สามารถต่ออายุเพิ่มได้ กรุณานำส่งคืนภายใน ${opacFormatThaiShortYmd(nextDueYmd)}`,
          bookId: String(book.id),
          bookTitle: String(book.title || ''),
        });
      }

      res.json({
        success: true,
        bookId: String(book.id),
        title: String(book.title || ''),
        dueDate: nextDueYmd,
        renewalCount: nextRenewalCount,
        renewalLimit: priv.renewalLimit,
        loanDays: priv.loanDays,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการขอยืมต่อหนังสือ กรุณาลองใหม่อีกครั้ง' });
      return true;
    }
  }

  if (cleanAction === 'member-cancel-hold' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนยกเลิกรายการจองหนังสือ' });
      return true;
    }

    const holdid = Number(req.body?.holdid);
    const bibid =
      req.body?.bibid !== undefined && req.body?.bibid !== null && req.body?.bibid !== ''
        ? Number(req.body.bibid)
        : null;
    const copyid =
      req.body?.copyid !== undefined && req.body?.copyid !== null && req.body?.copyid !== ''
        ? Number(req.body.copyid)
        : null;

    if (!Number.isInteger(holdid) || holdid <= 0) {
      res.status(400).json({ success: false, error: 'รหัสรายการจองไม่ถูกต้อง' });
      return true;
    }
    if (bibid !== null && (!Number.isInteger(bibid) || bibid < 0)) {
      res.status(400).json({ success: false, error: 'ข้อมูลรายการจองไม่ถูกต้อง' });
      return true;
    }
    if (copyid !== null && (!Number.isInteger(copyid) || copyid < 0)) {
      res.status(400).json({ success: false, error: 'ข้อมูลรายการจองไม่ถูกต้อง' });
      return true;
    }

    try {
      let findQuery = supabase
        .from('biblio_hold')
        .select('holdid, bibid, copyid, mbrid')
        .eq('holdid', holdid)
        .eq('mbrid', session.mbrid);
      if (bibid !== null && bibid > 0) findQuery = findQuery.eq('bibid', bibid);
      if (copyid !== null && copyid > 0) findQuery = findQuery.eq('copyid', copyid);

      const { data: matchedHolds, error: findErr } = await findQuery.limit(1);
      if (findErr) {
        res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบรายการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง' });
        return true;
      }

      const targetHold = Array.isArray(matchedHolds) && matchedHolds.length > 0 ? matchedHolds[0] : null;
      if (!targetHold) {
        res.status(404).json({ success: false, error: 'ไม่พบรายการจองหนังสือนี้ในบัญชีของท่าน หรือถูกยกเลิกไปแล้ว' });
        return true;
      }

      const { error: delErr } = await supabase
        .from('biblio_hold')
        .delete()
        .eq('holdid', Number(targetHold.holdid))
        .eq('bibid', Number(targetHold.bibid))
        .eq('copyid', Number(targetHold.copyid))
        .eq('mbrid', session.mbrid);

      if (delErr) {
        res.status(500).json({ success: false, error: 'ไม่สามารถยกเลิกการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง' });
        return true;
      }

      try {
        await supabase
          .from('member')
          .update({ last_activity_dt: opacDbDatetime(new Date().toISOString()) })
          .eq('mbrid', session.mbrid);
      } catch {
        // Non-fatal
      }

      const bookTitle = String(req.body?.bookTitle || '').trim();
      const bookId = String(req.body?.bookId || '').trim();
      await opacRecordMemberNotification(supabase, {
        mbrid: session.mbrid,
        type: 'cancel_reserve',
        severity: 'info',
        title: 'แจ้งเตือนการยกเลิกจองหนังสือ',
        message: `ยกเลิกการจองหนังสือ "${bookTitle || `รายการ #${targetHold.holdid}`}" เรียบร้อยแล้ว`,
        bookId: bookId || undefined,
        bookTitle: bookTitle || undefined,
      });

      res.json({
        success: true,
        holdid: Number(targetHold.holdid),
        bibid: Number(targetHold.bibid),
        copyid: Number(targetHold.copyid),
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการยกเลิกรายการจองหนังสือ' });
      return true;
    }
  }

  if (cleanAction === 'member-reserve' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการจองหนังสือ' });
      return true;
    }

    const rawCode = String(
      req.body?.bookId || req.body?.code || req.body?.barcode || req.body?.accession_no || ''
    ).trim();
    if (!rawCode) {
      res.status(400).json({ success: false, error: 'กรุณาระบุหนังสือที่ต้องการจอง' });
      return true;
    }

    try {
      const formattedAcc = opacFormatAcc(rawCode);
      const candidates = Array.from(
        new Set([rawCode, formattedAcc, rawCode.replace(/^0+/, '')].filter(Boolean))
      );

      let targetBookRaw: any = null;
      for (const col of ['id', 'accession_no', 'barcode']) {
        const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
        if (data && data.length > 0) {
          targetBookRaw = data[0];
          break;
        }
      }

      if (!targetBookRaw) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลหนังสือรายการนี้ในฐานข้อมูลห้องสมุด' });
        return true;
      }

      const [memberRes, matRes, privRes, colRes, configsRes, settingsRes, allHoldsRes, booksLite] =
        await Promise.all([
          supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('material_type_dm').select('code, description'),
          supabase.from('checkout_privs').select('*'),
          supabase.from('collection_dm').select('*'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'opac_settings', 'member_privileges']),
          supabase.from('settings').select('hold_max_days').limit(1),
          supabase.from('biblio_hold').select('holdid, bibid, copyid, mbrid, hold_begin_dt'),
          opacFetchPagedBooks(supabase, OPAC_BOOKS_LITE_SELECT),
        ]);

      const memberRow = memberRes.data;
      if (!memberRow) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิก' });
        return true;
      }
      if (String(memberRow.is_active || 'Y').trim().toUpperCase() === 'N') {
        res.status(403).json({ success: false, error: 'บัญชีสมาชิกของท่านถูกระงับการใช้งาน ไม่สามารถจองหนังสือได้' });
        return true;
      }

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? configMap.copy_metadata : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];

      const targetBook = opacApplyCopyMeta(targetBookRaw, copyMetadata);
      const memberProfile = opacSafeMember(memberRow);
      const checkedOutNow = opacIsCheckedOut(targetBook.status, biblioStatuses);

      if (checkedOutNow && opacLoanMatchesMember(targetBook, memberProfile)) {
        res.status(400).json({ success: false, error: 'ท่านกำลังยืมหนังสือเล่มนี้อยู่แล้ว ไม่สามารถจองซ้ำได้' });
        return true;
      }

      const { bibid, copyid } = opacResolveBookIds(targetBook);
      const allHolds = Array.isArray(allHoldsRes.data) ? allHoldsRes.data : [];

      const dupHold = allHolds.find(
        (h: any) =>
          Number(h.mbrid) === session.mbrid &&
          (Number(h.copyid) === copyid || (bibid > 0 && Number(h.bibid) === bibid))
      );
      if (dupHold) {
        res.status(409).json({ success: false, error: 'ท่านได้จองหนังสือเล่มนี้ไว้เรียบร้อยแล้ว' });
        return true;
      }

      const maxHoldCountRaw = Number(targetBook.max_hold_count ?? 4);
      const maxHoldCount = Number.isFinite(maxHoldCountRaw) ? Math.max(0, Math.floor(maxHoldCountRaw)) : 4;
      if (maxHoldCount <= 0) {
        res.status(400).json({
          success: false,
          error: 'ตัวเล่มนี้ไม่ได้เปิดสิทธิ์ให้จอง (จำนวนที่จองได้สูงสุด = 0)',
        });
        return true;
      }

      const activeCopyHolds = allHolds.filter(
        (h: any) => Number(h.copyid) === copyid && (bibid <= 0 || Number(h.bibid) === bibid)
      ).length;
      if (activeCopyHolds >= maxHoldCount) {
        res.status(409).json({
          success: false,
          error: `คิวจองตัวเล่มนี้เต็มแล้ว (${activeCopyHolds}/${maxHoldCount} คิว)`,
        });
        return true;
      }

      const privRows =
        Array.isArray(privRes.data) && privRes.data.length > 0
          ? privRes.data
          : Array.isArray(configMap.member_privileges)
            ? configMap.member_privileges
            : [];
      const matRows = Array.isArray(matRes.data) ? matRes.data : [];
      const colRows = Array.isArray(colRes.data) ? colRes.data : [];
      const priv = opacResolvePriv(memberProfile.classification, targetBook, privRows, matRows, colRows);

      if (priv.maxReservations <= 0) {
        res.status(400).json({
          success: false,
          error: `สิทธิ์สมาชิกประเภท "${memberProfile.classifyDescription}" ไม่อนุญาตให้จองทรัพยากรประเภท "${priv.resourceType}" (จองได้สูงสุด 0 เล่ม)`,
        });
        return true;
      }

      const copyIdToBook = new Map<number, any>();
      const bibIdToBook = new Map<number, any>();
      for (const bk of booksLite || []) {
        const ids = opacResolveBookIds(bk);
        if (ids.copyid > 0) copyIdToBook.set(ids.copyid, bk);
        if (ids.bibid > 0 && !bibIdToBook.has(ids.bibid)) bibIdToBook.set(ids.bibid, bk);
      }

      const sameTypeActiveHolds = allHolds
        .filter((h: any) => Number(h.mbrid) === session.mbrid)
        .filter((h: any) => {
          const matchedBk = copyIdToBook.get(Number(h.copyid)) || bibIdToBook.get(Number(h.bibid));
          if (!matchedBk) return true;
          return opacResolvePriv(memberProfile.classification, matchedBk, privRows, matRows, colRows).materialCd === priv.materialCd;
        }).length;

      if (sameTypeActiveHolds >= priv.maxReservations) {
        res.status(409).json({
          success: false,
          error: `ท่านจองทรัพยากรประเภท "${priv.resourceType}" ครบสิทธิ์สูงสุดแล้ว (${sameTypeActiveHolds}/${priv.maxReservations} เล่ม)`,
        });
        return true;
      }

      const holdMaxDaysRaw = Number(
        configMap.library_settings?.maxReservationDays ??
          configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          configMap.opac_settings?.maxReservationDays ??
          7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;

      const todayYmd = opacBangkokTodayYmd();
      const dueDateYmd = checkedOutNow ? opacNormalizeYmd(targetBook.due_date) : null;
      const expiresAt =
        checkedOutNow && dueDateYmd && dueDateYmd > todayYmd
          ? opacAddDays(dueDateYmd, holdMaxDays)
          : opacAddDays(todayYmd, holdMaxDays);

      const nowIso = new Date().toISOString();
      const holdBeginDt = opacDbDatetime(nowIso);

      const { data: insertedHold, error: holdErr } = await supabase
        .from('biblio_hold')
        .insert({
          bibid,
          copyid,
          hold_begin_dt: holdBeginDt,
          mbrid: session.mbrid,
        })
        .select('*')
        .single();

      if (holdErr || !insertedHold) {
        res.status(500).json({
          success: false,
          error: holdErr?.message || 'ไม่สามารถบันทึกรายการจองหนังสือได้ กรุณาลองใหม่อีกครั้ง',
        });
        return true;
      }

      try {
        const { error: hldHistErr } = await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'hld',
          status_begin_dt: holdBeginDt,
          due_back_dt: `${expiresAt} 00:00:00`,
          mbrid: session.mbrid,
          renewal_count: 0,
          user_id: null,
        });
        if (hldHistErr) console.warn('[member-reserve] biblio_status_hist insert warning:', hldHistErr.message);
      } catch {}

      try {
        await supabase.from('member').update({ last_activity_dt: holdBeginDt }).eq('mbrid', session.mbrid);
      } catch {}

      const isOnShelf = !checkedOutNow;
      const bookBarcode = opacFormatAcc(targetBook.accession_no) || String(targetBook.barcode || targetBook.id || '');
      const storageLoc = String(targetBook.storage_location || targetBook.category || '-').trim();
      const libraryBranch = String(targetBook.library_branch || 'ห้องสมุดหลัก').trim();

      await opacRecordMemberNotification(supabase, {
        mbrid: session.mbrid,
        type: isOnShelf ? 'pickup_ready' : 'reserve',
        severity: isOnShelf ? 'success' : 'info',
        title: isOnShelf ? 'จองหนังสือสำเร็จ (แจ้งเจ้าหน้าที่เก็บหนังสือแล้ว)' : 'แจ้งเตือนการจองหนังสือสำเร็จ',
        message: isOnShelf
          ? `ท่านได้จองหนังสือ "${targetBook.title || rawCode}" (อยู่บนชั้น) เจ้าหน้าที่ได้รับแจ้งเตือนเพื่อนำหนังสือเก็บไว้ให้แล้ว กรุณามารับภายในวันที่ ${opacFormatThaiShortYmd(expiresAt)}`
          : `ท่านได้ทำการจองหนังสือ "${targetBook.title || rawCode}" (คิวที่ ${activeCopyHolds + 1}/${maxHoldCount}) กำหนดรับหนังสือภายในวันที่ ${opacFormatThaiShortYmd(expiresAt)}`,
        bookId: String(targetBook.id || rawCode),
        bookTitle: String(targetBook.title || ''),
      });

      await opacRecordAdminSelfReserveAlert(supabase, {
        holdid: Number(insertedHold.holdid),
        bibid: Number(insertedHold.bibid),
        copyid: Number(insertedHold.copyid),
        mbrid: session.mbrid,
        member_name: memberProfile.fullName,
        member_barcode: memberProfile.barcode_nmbr || String(session.mbrid),
        member_class: memberProfile.classifyDescription,
        book_id: String(targetBook.id || rawCode),
        book_title: String(targetBook.title || rawCode),
        book_barcode: bookBarcode,
        call_number: String(targetBook.call_number || '-'),
        storage_location: storageLoc,
        library_branch: libraryBranch,
        book_status: String(targetBook.status || (isOnShelf ? 'อยู่บนชั้น' : 'ถูกยืม')),
        is_on_shelf: isOnShelf,
        reserved_at: holdBeginDt,
        expires_at: expiresAt,
      });

      res.status(200).json({
        success: true,
        is_on_shelf: isOnShelf,
        admin_notified: true,
        hold_max_days: holdMaxDays,
        copy_hold_count: activeCopyHolds + 1,
        copy_max_hold_count: maxHoldCount,
        member_active_holds: sameTypeActiveHolds + 1,
        member_max_reservations: priv.maxReservations,
        reservation: {
          id: `hold_${insertedHold.bibid}_${insertedHold.copyid}_${insertedHold.holdid}`,
          holdid: Number(insertedHold.holdid),
          bibid: Number(insertedHold.bibid),
          copyid: Number(insertedHold.copyid),
          mbrid: session.mbrid,
          book_id: String(targetBook.id || rawCode),
          barcode: bookBarcode,
          title: String(targetBook.title || ''),
          reserved_at: holdBeginDt,
          expires_at: expiresAt,
          is_on_shelf: isOnShelf,
        },
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการจองหนังสือ กรุณาลองใหม่อีกครั้ง' });
      return true;
    }
  }

  if (cleanAction === 'opac-holds-summary' && method === 'GET') {
    try {
      const [holdsRes, cfgRes, settingsRes] = await Promise.all([
        supabase.from('biblio_hold').select('holdid, bibid, copyid, mbrid, hold_begin_dt'),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['library_settings', 'opac_settings']),
        supabase.from('settings').select('hold_max_days').limit(1),
      ]);
      const holds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const cfgMap: Record<string, any> = {};
      for (const r of cfgRes.data || []) cfgMap[r.config_key] = r.config_value;
      const rawDays = Number(
        cfgMap.library_settings?.maxReservationDays ??
          cfgMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          cfgMap.opac_settings?.maxReservationDays ??
          7
      );
      const holdMaxDays = Number.isFinite(rawDays) && rawDays > 0 ? Math.floor(rawDays) : 7;

      const copyHoldCounts: Record<string, number> = {};
      const bibHoldCounts: Record<string, number> = {};
      for (const h of holds) {
        const bKey = String(Number(h.bibid || 0));
        const cKey = String(Number(h.copyid || 0));
        copyHoldCounts[`${bKey}_${cKey}`] = (copyHoldCounts[`${bKey}_${cKey}`] || 0) + 1;
        if (cKey !== '0') copyHoldCounts[`c_${cKey}`] = (copyHoldCounts[`c_${cKey}`] || 0) + 1;
        if (bKey !== '0') bibHoldCounts[bKey] = (bibHoldCounts[bKey] || 0) + 1;
      }

      const session = opacVerifyMemberSession(req);
      let myHolds: any[] = [];
      const memberMaxReservations: Record<string, number> = {};
      let defaultMaxReservations = 3;

      if (session) {
        myHolds = holds
          .filter((h: any) => Number(h.mbrid) === session.mbrid)
          .map((h: any) => ({
            holdid: Number(h.holdid || 0),
            bibid: Number(h.bibid || 0),
            copyid: Number(h.copyid || 0),
            hold_begin_dt: String(h.hold_begin_dt || ''),
          }));
        const [memberRes, privRes, matRes] = await Promise.all([
          supabase.from('member').select('classification').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('checkout_privs').select('*'),
          supabase.from('material_type_dm').select('code, description'),
        ]);
        const cls = Number(memberRes.data?.classification || 1);
        const matByCode = new Map<number, string>();
        for (const m of matRes.data || []) matByCode.set(Number(m.code), String(m.description || '').trim().toLowerCase());
        for (const p of privRes.data || []) {
          if (Number(p.classification) !== cls) continue;
          const maxR = Number(p.max_reservations ?? 3);
          const desc = matByCode.get(Number(p.material_cd));
          if (desc) memberMaxReservations[desc] = maxR;
          if (Number(p.material_cd) === 2) defaultMaxReservations = maxR;
        }
      }

      res.json({
        success: true,
        holdMaxDays,
        copyHoldCounts,
        bibHoldCounts,
        myHolds,
        memberMaxReservations,
        defaultMaxReservations,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลการจองได้' });
      return true;
    }
  }

  if (cleanAction === 'admin-notifications' && method === 'GET') {
    const staff = opacVerifyStaffSession(req);
    if (!staff.ok) {
      res.status(staff.status).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดูการแจ้งเตือน' });
      return true;
    }
    try {
      const [booksLite, configsRes, holdsRes, membersRes, adminStore] = await Promise.all([
        opacFetchPagedBooks(supabase, OPAC_BOOKS_LITE_SELECT),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'notification_settings']),
        supabase
          .from('biblio_hold')
          .select('holdid, bibid, copyid, mbrid, hold_begin_dt, user_id')
          .order('hold_begin_dt', { ascending: false })
          .limit(200),
        supabase
          .from('member')
          .select('mbrid, barcode_nmbr, pre_name, first_name, last_name, degree, class, home_phone'),
        opacLoadAdminNotificationStore(supabase),
      ]);

      const configMap: Record<string, any> = {};
      for (const r of configsRes.data || []) configMap[r.config_key] = r.config_value;
      const copyMetadata =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? configMap.copy_metadata : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.maxReservationDays ?? configMap.library_settings?.holdMaxDays ?? 7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;

      const notifSettingsCfg =
        configMap.notification_settings && typeof configMap.notification_settings === 'object'
          ? configMap.notification_settings
          : null;
      const resolveAdminMaxDays = (typeKey: string): number => {
        const mapVal = notifSettingsCfg?.displayDurationDaysByType?.[typeKey];
        const raw = Number(mapVal ?? notifSettingsCfg?.defaultDisplayDurationDays ?? 14);
        if (!Number.isFinite(raw) || raw < 1) return 14;
        return Math.min(365, Math.floor(raw));
      };
      const isAdminAlertExpired = (createdAtIso: string, maxDays: number): boolean => {
        const ms = Date.parse(String(createdAtIso || ''));
        if (!Number.isFinite(ms)) return false;
        return Date.now() - ms > maxDays * 86_400_000;
      };
      const adminOverdueMaxDays = resolveAdminMaxDays('admin_overdue_14plus');
      const adminReserveMaxDays = resolveAdminMaxDays('admin_self_reserve');
      const dbRetentionDaysRaw = Number(notifSettingsCfg?.databaseRetentionDays ?? 90);
      const dbRetentionDays =
        Number.isFinite(dbRetentionDaysRaw) && dbRetentionDaysRaw >= 14
          ? Math.min(365, Math.floor(dbRetentionDaysRaw))
          : 90;
      void (async () => {
        try {
          const g = globalThis as any;
          const nowMs = Date.now();
          if (g.__iabLastNotifPruneMs && nowMs - g.__iabLastNotifPruneMs < 30 * 60 * 1000) return;
          g.__iabLastNotifPruneMs = nowMs;
          const cutoffMs = nowMs - dbRetentionDays * 86_400_000;
          const cutoffIso = new Date(cutoffMs).toISOString();
          await supabase.from('member_notifications').delete().lt('created_at', cutoffIso).then(() => {}, () => {});
          await supabase.from('admin_notifications').delete().lt('created_at', cutoffIso).then(() => {}, () => {});
          const { data: legacyRows } = await supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['member_notifications_store', 'admin_notifications_store']);
          for (const row of legacyRows || []) {
            if (row.config_key === 'member_notifications_store' && row.config_value && typeof row.config_value === 'object') {
              let dirty = false;
              const nextMap: Record<string, any> = {};
              for (const [k, b] of Object.entries(row.config_value as Record<string, any>)) {
                if (b && Array.isArray(b.events)) {
                  const kept = b.events.filter((ev: any) => {
                    const ms = Date.parse(String(ev?.createdAt || ''));
                    return !Number.isFinite(ms) || ms >= cutoffMs;
                  });
                  if (kept.length !== b.events.length) dirty = true;
                  nextMap[k] = { ...b, events: kept };
                } else {
                  nextMap[k] = b;
                }
              }
              if (dirty) {
                await supabase.from('system_admin_configs').upsert(
                  [{ config_key: 'member_notifications_store', config_value: nextMap, updated_at: new Date().toISOString() }],
                  { onConflict: 'config_key' }
                );
              }
            }
            if (row.config_key === 'admin_notifications_store' && row.config_value && typeof row.config_value === 'object') {
              const val: any = row.config_value;
              if (Array.isArray(val.reserveAlerts)) {
                const kept = val.reserveAlerts.filter((a: any) => {
                  const ms = Date.parse(String(a?.created_at || ''));
                  return !Number.isFinite(ms) || ms >= cutoffMs;
                });
                if (kept.length !== val.reserveAlerts.length) {
                  await supabase.from('system_admin_configs').upsert(
                    [{ config_key: 'admin_notifications_store', config_value: { ...val, reserveAlerts: kept }, updated_at: new Date().toISOString() }],
                    { onConflict: 'config_key' }
                  );
                }
              }
            }
          }
        } catch {}
      })();

      const todayYmd = opacBangkokTodayYmd();
      const readSet = new Set<string>(Array.isArray(adminStore.readIds) ? adminStore.readIds : []);
      const ackHoldSet = new Set<number>(Array.isArray(adminStore.acknowledgedHoldIds) ? adminStore.acknowledgedHoldIds : []);
      const dismissedSet = new Set<string>(Array.isArray(adminStore.dismissedIds) ? adminStore.dismissedIds : []);
      const dismissedHoldSet = new Set<number>(Array.isArray(adminStore.dismissedHoldIds) ? adminStore.dismissedHoldIds : []);

      const memberById = new Map<number, any>();
      const memberByBarcode = new Map<string, any>();
      for (const m of membersRes.data || []) {
        if (m.mbrid) memberById.set(Number(m.mbrid), m);
        if (m.barcode_nmbr) memberByBarcode.set(String(m.barcode_nmbr).trim().toLowerCase(), m);
      }

      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const overdueItems: any[] = [];

      for (const rawBk of booksLite || []) {
        const bk = opacApplyCopyMeta(rawBk, copyMetadata);
        const ids = opacResolveBookIds(bk);
        if (ids.copyid > 0) bookByCopyId.set(ids.copyid, bk);
        if (ids.bibid > 0 && !bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, bk);
        if (!opacIsCheckedOut(bk.status, biblioStatuses)) continue;
        const dueYmd = opacNormalizeYmd(bk.due_date);
        if (!dueYmd) continue;
        const overdueDays = opacDiffDays(dueYmd, todayYmd);
        if (overdueDays < 14) continue;

        const rawBorrowerId = String(bk.borrower_id || '').trim();
        const matchedMember =
          (/^\d+$/.test(rawBorrowerId) ? memberById.get(parseInt(rawBorrowerId, 10)) : undefined) ||
          (rawBorrowerId ? memberByBarcode.get(rawBorrowerId.toLowerCase()) : undefined);
        const memberName = matchedMember
          ? opacSafeMember(matchedMember).fullName
          : String(bk.borrower_name || rawBorrowerId || 'ไม่ระบุชื่อสมาชิก');
        const alertId = `overdue14_${bk.id}_${dueYmd}`;
        if (dismissedSet.has(alertId)) continue;
        const alertCreatedAt = `${opacAddDays(dueYmd, 14)}T00:00:00.000Z`;
        if (isAdminAlertExpired(alertCreatedAt, adminOverdueMaxDays)) continue;
        overdueItems.push({
          id: alertId,
          category: 'overdue_14plus',
          severity: 'urgent',
          book_id: String(bk.id || ''),
          book_title: String(bk.title || '-'),
          book_barcode: opacFormatAcc(bk.accession_no) || String(bk.barcode || bk.id || '-'),
          call_number: String(bk.call_number || '-'),
          mbrid: matchedMember ? Number(matchedMember.mbrid) : 0,
          member_name: memberName,
          member_barcode: matchedMember ? String(matchedMember.barcode_nmbr || matchedMember.mbrid) : rawBorrowerId,
          member_grade: String(matchedMember?.degree || bk.borrower_grade || ''),
          member_phone: String(matchedMember?.home_phone || ''),
          due_date: dueYmd,
          overdue_days: overdueDays,
          created_at: alertCreatedAt,
          read: readSet.has(alertId),
        });
      }
      overdueItems.sort((a, b) => b.overdue_days - a.overdue_days);

      const activeHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const activeHoldIdSet = new Set<number>(activeHolds.map((h: any) => Number(h.holdid || 0)));
      const selfReserveItems: any[] = [];
      const seenHoldIds = new Set<number>();

      for (const a of adminStore.reserveAlerts || []) {
        const hid = Number(a.holdid || 0);
        if (hid > 0 && seenHoldIds.has(hid)) continue;
        const createdAtIso = a.created_at || a.reserved_at || '';
        if (isAdminAlertExpired(createdAtIso, adminReserveMaxDays)) continue;
        const isActive = hid > 0 && activeHoldIdSet.has(hid);
        const createdMs = Date.parse(createdAtIso);
        const isRecent = Number.isFinite(createdMs) && Date.now() - createdMs <= adminReserveMaxDays * 86_400_000;
        if (!isActive && !isRecent) continue;
        if (hid > 0) seenHoldIds.add(hid);
        const alertId = a.id || `admin_res_${hid}`;
        const ack = Boolean(a.acknowledged) || (hid > 0 && ackHoldSet.has(hid));
        if (ack || dismissedSet.has(alertId) || (hid > 0 && dismissedHoldSet.has(hid))) continue;
        selfReserveItems.push({
          ...a,
          id: alertId,
          category: 'self_reserve',
          severity: a.is_on_shelf ? 'warning' : 'info',
          created_at: createdAtIso,
          acknowledged: ack,
          read: ack || readSet.has(alertId),
        });
      }

      for (const h of activeHolds) {
        const hid = Number(h.holdid || 0);
        if (hid <= 0 || seenHoldIds.has(hid)) continue;
        if (h.user_id !== null && h.user_id !== undefined && Number(h.user_id) > 0) continue;
        seenHoldIds.add(hid);
        const alertId = `admin_res_${hid}`;
        const ack = ackHoldSet.has(hid);
        if (ack || dismissedSet.has(alertId) || dismissedHoldSet.has(hid)) continue;
        const createdAtIso = String(h.hold_begin_dt || new Date().toISOString());
        if (isAdminAlertExpired(createdAtIso, adminReserveMaxDays)) continue;
        const bk = bookByCopyId.get(Number(h.copyid)) || bookByBibId.get(Number(h.bibid));
        const mem = memberById.get(Number(h.mbrid));
        const isOnShelf = bk ? !opacIsCheckedOut(bk.status, biblioStatuses) : false;
        const beginYmd = opacNormalizeYmd(h.hold_begin_dt) || todayYmd;
        selfReserveItems.push({
          id: alertId,
          category: 'self_reserve',
          severity: isOnShelf ? 'warning' : 'info',
          holdid: hid,
          mbrid: Number(h.mbrid || 0),
          member_name: mem ? opacSafeMember(mem).fullName : `สมาชิก #${h.mbrid}`,
          member_barcode: String(mem?.barcode_nmbr || h.mbrid || ''),
          member_class: String(mem?.class || ''),
          book_id: String(bk?.id || ''),
          book_title: String(bk?.title || `รายการจอง #${hid}`),
          book_barcode: bk ? opacFormatAcc(bk.accession_no) || String(bk.barcode || bk.id) : '-',
          call_number: String(bk?.call_number || '-'),
          storage_location: String(bk?.storage_location || bk?.category || '-'),
          library_branch: String(bk?.library_branch || ''),
          is_on_shelf: isOnShelf,
          reserved_at: String(h.hold_begin_dt || ''),
          expires_at: opacAddDays(beginYmd, holdMaxDays),
          created_at: createdAtIso,
          acknowledged: ack,
          read: ack || readSet.has(alertId),
        });
      }

      selfReserveItems.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const unreadOverdueCount = overdueItems.filter((x) => !x.read).length;
      const unreadReserveCount = selfReserveItems.filter((x) => !x.read).length;
      const onShelfReserveCount = selfReserveItems.filter((x) => x.is_on_shelf && !x.acknowledged).length;

      const [vapid, adminSubs] = await Promise.all([
        opacGetOrCreateServerVapidConfig(supabase),
        opacLoadAdminPushSubscriptions(supabase),
      ]);

      res.json({
        success: true,
        overdueItems,
        selfReserveItems,
        counts: {
          total: overdueItems.length + selfReserveItems.length,
          unread: unreadOverdueCount + unreadReserveCount,
          overdue14: overdueItems.length,
          unreadOverdue14: unreadOverdueCount,
          selfReserve: selfReserveItems.length,
          unreadSelfReserve: unreadReserveCount,
          onShelfPending: onShelfReserveCount,
        },
        pushConfigured: Boolean(vapid),
        vapidPublicKey: vapid?.publicKey || null,
        hasPushSubscription: adminSubs.length > 0,
        generatedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดรายการแจ้งเตือนเจ้าหน้าที่ได้' });
      return true;
    }
  }

  if (cleanAction === 'admin-push-subscribe' && method === 'POST') {
    const staff = opacVerifyStaffSession(req);
    if (!staff.ok) {
      res.status(staff.status).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ' });
      return true;
    }
    try {
      const mode = String(req.body?.mode || 'subscribe').trim().toLowerCase();
      const existingSubs = await opacLoadAdminPushSubscriptions(supabase);

      if (mode === 'unsubscribe') {
        const endpoint = String(req.body?.endpoint || '').trim();
        const nextSubs = endpoint ? existingSubs.filter((s: any) => s.endpoint !== endpoint) : [];
        await opacSaveAdminPushSubscriptions(supabase, nextSubs);
        res.json({ success: true, subscribed: nextSubs.length > 0 });
        return true;
      }

      if (mode === 'test') {
        const vapid = await opacGetOrCreateServerVapidConfig(supabase);
        if (vapid && existingSubs.length > 0) {
          await opacDispatchWebPush(
            existingSubs,
            {
              title: 'ทดสอบการแจ้งเตือนเจ้าหน้าที่ IAB IQRA LIBRARY',
              body: 'ระบบ Web Push Notification สำหรับเจ้าหน้าที่พร้อมรับแจ้งเตือนนอกเบราว์เซอร์แล้ว',
              tag: `admin_test_push_${Date.now()}`,
              url: '/',
            },
            supabase
          );
        }
        res.json({ success: true, pushed: Boolean(vapid && existingSubs.length > 0) });
        return true;
      }

      const sub = req.body?.subscription;
      const safeEndpoint = opacIsSafePushEndpointUrl(sub?.endpoint);
      const p256dh = String(sub?.keys?.p256dh || '').trim();
      const authKey = String(sub?.keys?.auth || '').trim();
      if (!safeEndpoint || !p256dh || !authKey || p256dh.length > 256 || authKey.length > 256) {
        res.status(400).json({ success: false, error: 'ข้อมูล Push Subscription ไม่ถูกต้อง' });
        return true;
      }
      const nextSub = {
        endpoint: safeEndpoint,
        keys: { p256dh, auth: authKey },
        userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
        createdAt: new Date().toISOString(),
      };
      const merged = [nextSub, ...existingSubs.filter((s: any) => s.endpoint !== safeEndpoint)].slice(0, 30);
      await opacSaveAdminPushSubscriptions(supabase, merged);
      res.json({ success: true, subscribed: true, count: merged.length });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถบันทึกการรับแจ้งเตือนเจ้าหน้าที่ได้' });
      return true;
    }
  }

  if (cleanAction === 'admin-notifications-read' && method === 'POST') {
    const staff = opacVerifyStaffSession(req);
    if (!staff.ok) {
      res.status(staff.status).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ' });
      return true;
    }
    try {
      const nowIso = new Date().toISOString();
      const ids: string[] = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
        : req.body?.id
          ? [String(req.body.id).trim()]
          : [];
      const holdid = Number(req.body?.holdid || 0);
      const { data: stateRow, error: stateErr } = await supabase
        .from('admin_notification_states')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      const saveLegacyRead = async () => {
        const store = await opacLoadLegacyAdminNotificationStore(supabase);
        const readSet = new Set<string>(Array.isArray(store.readIds) ? store.readIds : []);
        for (const id of ids) readSet.add(id);
        store.readIds = Array.from(readSet);
        if (holdid > 0 || req.body?.dismiss === true) {
          const dismissedSet = new Set<string>(Array.isArray(store.dismissedIds) ? store.dismissedIds : []);
          for (const id of ids) dismissedSet.add(id);
          if (holdid > 0) dismissedSet.add(`admin_res_${holdid}`);
          store.dismissedIds = Array.from(dismissedSet);
        }
        if (holdid > 0) {
          const ackSet = new Set<number>(Array.isArray(store.acknowledgedHoldIds) ? store.acknowledgedHoldIds : []);
          ackSet.add(holdid);
          store.acknowledgedHoldIds = Array.from(ackSet);
          const dismissedHoldSet = new Set<number>(Array.isArray(store.dismissedHoldIds) ? store.dismissedHoldIds : []);
          dismissedHoldSet.add(holdid);
          store.dismissedHoldIds = Array.from(dismissedHoldSet);
          if (Array.isArray(store.reserveAlerts)) {
            store.reserveAlerts = store.reserveAlerts.map((a: any) =>
              Number(a.holdid) === holdid
                ? { ...a, acknowledged: true, acknowledged_by: staff.fullName, acknowledged_at: nowIso }
                : a
            );
          }
        }
        await opacSaveAdminNotificationStore(supabase, store);
      };

      if (stateErr) {
        await saveLegacyRead();
      } else {
        let tableErr: any = null;
        if (ids.length > 0) {
          const patch: Record<string, any> = { is_read: true };
          if (holdid > 0 || req.body?.dismiss === true) patch.is_dismissed = true;
          const { error } = await supabase.from('admin_notifications').update(patch).in('id', ids);
          if (error) tableErr = error;
        }
        if (holdid > 0) {
          const { error } = await supabase
            .from('admin_notifications')
            .update({
              is_read: true,
              is_acknowledged: true,
              is_dismissed: true,
              acknowledged_by: staff.fullName.slice(0, 120),
              acknowledged_at: nowIso,
            })
            .eq('holdid', holdid);
          if (error) tableErr = error;
        }
        const readSet = new Set<string>(Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : []);
        for (const id of ids) readSet.add(id);
        const dismissedSet = new Set<string>(
          Array.isArray(stateRow?.dismissed_ids_json) ? stateRow.dismissed_ids_json.map(String) : []
        );
        if (holdid > 0 || req.body?.dismiss === true) {
          for (const id of ids) dismissedSet.add(id);
          if (holdid > 0) dismissedSet.add(`admin_res_${holdid}`);
        }
        const ackSet = new Set<number>(
          Array.isArray(stateRow?.acknowledged_hold_ids_json) ? stateRow.acknowledged_hold_ids_json.map(Number) : []
        );
        const dismissedHoldSet = new Set<number>(
          Array.isArray(stateRow?.dismissed_hold_ids_json) ? stateRow.dismissed_hold_ids_json.map(Number) : []
        );
        if (holdid > 0) {
          ackSet.add(holdid);
          dismissedHoldSet.add(holdid);
        }
        const { error: upsertErr } = await supabase.from('admin_notification_states').upsert(
          [
            {
              id: 1,
              read_ids_json: Array.from(readSet).slice(-1500),
              acknowledged_hold_ids_json: Array.from(ackSet).filter((n) => n > 0).slice(-1500),
              dismissed_ids_json: Array.from(dismissedSet).slice(-1500),
              dismissed_hold_ids_json: Array.from(dismissedHoldSet).filter((n) => n > 0).slice(-1500),
              updated_at: nowIso,
            },
          ],
          { onConflict: 'id' }
        );
        if (tableErr || upsertErr) {
          await saveLegacyRead();
        }
      }
      res.json({ success: true });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถอัปเดตสถานะการแจ้งเตือนได้' });
      return true;
    }
  }

  if (cleanAction === 'admin-notifications-clear' && method === 'POST') {
    const staff = opacVerifyStaffSession(req);
    if (!staff.ok) {
      res.status(staff.status).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดำเนินการ' });
      return true;
    }
    try {
      const nowIso = new Date().toISOString();
      const scope = String(req.body?.scope || '').trim();
      const ids: string[] = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x: any) => String(x || '').trim()).filter(Boolean)
        : req.body?.id
          ? [String(req.body.id).trim()]
          : [];
      const holdids: number[] = Array.isArray(req.body?.holdids)
        ? req.body.holdids.map((x: any) => Number(x || 0)).filter((n: number) => Number.isFinite(n) && n > 0)
        : Number(req.body?.holdid || 0) > 0
          ? [Number(req.body.holdid)]
          : [];

      const { data: stateRow, error: stateErr } = await supabase
        .from('admin_notification_states')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      const saveLegacyClear = async () => {
        const store = await opacLoadLegacyAdminNotificationStore(supabase);
        const readSet = new Set<string>(Array.isArray(store.readIds) ? store.readIds : []);
        const dismissedSet = new Set<string>(Array.isArray(store.dismissedIds) ? store.dismissedIds : []);
        const ackHoldSet = new Set<number>(Array.isArray(store.acknowledgedHoldIds) ? store.acknowledgedHoldIds : []);
        const dismissedHoldSet = new Set<number>(Array.isArray(store.dismissedHoldIds) ? store.dismissedHoldIds : []);
        for (const id of ids) {
          readSet.add(id);
          dismissedSet.add(id);
        }
        for (const hid of holdids) {
          ackHoldSet.add(hid);
          dismissedHoldSet.add(hid);
          dismissedSet.add(`admin_res_${hid}`);
        }
        if (scope === 'all' || scope === 'self_reserve') {
          for (const alert of store.reserveAlerts || []) {
            const aid = String(alert?.id || '').trim();
            const ahid = Number(alert?.holdid || 0);
            if (aid) {
              readSet.add(aid);
              dismissedSet.add(aid);
            }
            if (ahid > 0) {
              ackHoldSet.add(ahid);
              dismissedHoldSet.add(ahid);
              dismissedSet.add(`admin_res_${ahid}`);
            }
          }
        }
        if (Array.isArray(store.reserveAlerts)) {
          store.reserveAlerts = store.reserveAlerts.map((a: any) => {
            const aid = String(a?.id || '').trim();
            const ahid = Number(a?.holdid || 0);
            const matched =
              scope === 'all' ||
              scope === 'self_reserve' ||
              (aid && dismissedSet.has(aid)) ||
              (ahid > 0 && dismissedHoldSet.has(ahid));
            return matched
              ? {
                  ...a,
                  acknowledged: true,
                  acknowledged_by: a.acknowledged_by || staff.fullName,
                  acknowledged_at: a.acknowledged_at || nowIso,
                }
              : a;
          });
        }
        store.readIds = Array.from(readSet);
        store.dismissedIds = Array.from(dismissedSet);
        store.acknowledgedHoldIds = Array.from(ackHoldSet);
        store.dismissedHoldIds = Array.from(dismissedHoldSet);
        await opacSaveAdminNotificationStore(supabase, store);
      };

      if (stateErr) {
        await saveLegacyClear();
      } else {
        const readSet = new Set<string>(Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : []);
        const dismissedSet = new Set<string>(
          Array.isArray(stateRow?.dismissed_ids_json) ? stateRow.dismissed_ids_json.map(String) : []
        );
        const ackHoldSet = new Set<number>(
          Array.isArray(stateRow?.acknowledged_hold_ids_json) ? stateRow.acknowledged_hold_ids_json.map(Number) : []
        );
        const dismissedHoldSet = new Set<number>(
          Array.isArray(stateRow?.dismissed_hold_ids_json) ? stateRow.dismissed_hold_ids_json.map(Number) : []
        );
        for (const id of ids) {
          readSet.add(id);
          dismissedSet.add(id);
        }
        for (const hid of holdids) {
          ackHoldSet.add(hid);
          dismissedHoldSet.add(hid);
          dismissedSet.add(`admin_res_${hid}`);
        }
        const patch = {
          is_read: true,
          is_dismissed: true,
          is_acknowledged: true,
          acknowledged_by: staff.fullName.slice(0, 120),
          acknowledged_at: nowIso,
        };
        let tableErr: any = null;
        if (scope === 'all' || scope === 'self_reserve') {
          const { data: activeRows } = await supabase
            .from('admin_notifications')
            .select('id, holdid')
            .eq('is_dismissed', false);
          for (const r of activeRows || []) {
            if (r.id) {
              readSet.add(String(r.id));
              dismissedSet.add(String(r.id));
            }
            const hid = Number(r.holdid || 0);
            if (hid > 0) {
              ackHoldSet.add(hid);
              dismissedHoldSet.add(hid);
              dismissedSet.add(`admin_res_${hid}`);
            }
          }
          const { error } = await supabase.from('admin_notifications').update(patch).eq('is_dismissed', false);
          if (error) tableErr = error;
        } else {
          if (ids.length > 0) {
            const { error } = await supabase.from('admin_notifications').update(patch).in('id', ids);
            if (error) tableErr = error;
          }
          if (holdids.length > 0) {
            const { error } = await supabase.from('admin_notifications').update(patch).in('holdid', holdids);
            if (error) tableErr = error;
          }
        }
        const { error: upsertErr } = await supabase.from('admin_notification_states').upsert(
          [
            {
              id: 1,
              read_ids_json: Array.from(readSet).slice(-1500),
              acknowledged_hold_ids_json: Array.from(ackHoldSet).filter((n) => n > 0).slice(-1500),
              dismissed_ids_json: Array.from(dismissedSet).slice(-1500),
              dismissed_hold_ids_json: Array.from(dismissedHoldSet).filter((n) => n > 0).slice(-1500),
              updated_at: nowIso,
            },
          ],
          { onConflict: 'id' }
        );
        if (tableErr || upsertErr) {
          await saveLegacyClear();
        }
      }
      res.json({ success: true });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถล้างรายการแจ้งเตือนได้' });
      return true;
    }
  }

  if (cleanAction === 'member-notifications' && method === 'GET') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนดูการแจ้งเตือน' });
      return true;
    }
    try {
      const [memberRes, matRes, privRes, colRes, configsRes, holdsRes, histRes, accRes, settingsRes, booksRaw, notifStore] =
        await Promise.all([
          supabase.from('member').select('*').eq('mbrid', session.mbrid).maybeSingle(),
          supabase.from('material_type_dm').select('code, description'),
          supabase.from('checkout_privs').select('*'),
          supabase.from('collection_dm').select('*'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'holidays', 'notification_settings']),
          supabase
            .from('biblio_hold')
            .select('bibid, copyid, holdid, hold_begin_dt, mbrid')
            .order('hold_begin_dt', { ascending: true })
            .order('holdid', { ascending: true }),
          supabase
            .from('biblio_status_hist')
            .select('bibid, copyid, status_cd, status_begin_dt, due_back_dt, mbrid, renewal_count')
            .eq('mbrid', session.mbrid)
            .order('status_begin_dt', { ascending: false })
            .limit(80),
          supabase
            .from('member_account')
            .select('transid, amount, description, create_dt')
            .eq('mbrid', session.mbrid)
            .limit(200)
            .then((r) => r, () => ({ data: [] as any[] })),
          supabase
            .from('settings')
            .select('hold_max_days')
            .limit(1)
            .then((r) => r, () => ({ data: [] })),
          opacFetchPagedBooks(supabase, OPAC_BOOKS_LITE_SELECT),
          opacLoadMemberNotificationContext(supabase, session.mbrid),
        ]);

      if (memberRes.error || !memberRes.data) {
        res.status(404).json({ success: false, error: 'ไม่พบข้อมูลบัญชีสมาชิกนี้ในระบบ' });
        return true;
      }

      const member = opacSafeMember(memberRes.data);
      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object' ? configMap.copy_metadata : {};
      const biblioStatuses = Array.isArray(configMap.biblio_statuses) ? configMap.biblio_statuses : [];
      const holdMaxDaysRaw = Number(
        configMap.library_settings?.holdMaxDays ??
          (Array.isArray(settingsRes?.data) && settingsRes.data[0]?.hold_max_days) ??
          7
      );
      const holdMaxDays = Number.isFinite(holdMaxDaysRaw) && holdMaxDaysRaw > 0 ? Math.floor(holdMaxDaysRaw) : 7;
      const memberDbRetentionRaw = Number(configMap.notification_settings?.databaseRetentionDays ?? 90);
      const memberDbRetentionDays =
        Number.isFinite(memberDbRetentionRaw) && memberDbRetentionRaw >= 14
          ? Math.min(365, Math.floor(memberDbRetentionRaw))
          : 90;
      void (async () => {
        try {
          const g = globalThis as any;
          const nowMs = Date.now();
          if (g.__iabLastNotifPruneMs && nowMs - g.__iabLastNotifPruneMs < 30 * 60 * 1000) return;
          g.__iabLastNotifPruneMs = nowMs;
          const cutoffMs = nowMs - memberDbRetentionDays * 86_400_000;
          const cutoffIso = new Date(cutoffMs).toISOString();
          await supabase.from('member_notifications').delete().lt('created_at', cutoffIso).then(() => {}, () => {});
          await supabase.from('admin_notifications').delete().lt('created_at', cutoffIso).then(() => {}, () => {});
        } catch {}
      })();

      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      const enrichedBooks = booksRaw.map((b) => {
        const mergedRaw = opacApplyCopyMeta(b, copyMetadata);
        const formattedAcc = opacFormatAcc(mergedRaw.accession_no);
        const merged = {
          ...mergedRaw,
          accession_no: formattedAcc || String(mergedRaw.accession_no || '').trim(),
          barcode: formattedAcc || String(mergedRaw.barcode || '').trim(),
        };
        const ids = opacResolveBookIds(merged);
        if (!bookByCopyId.has(ids.copyid)) bookByCopyId.set(ids.copyid, merged);
        const hashedId = opacHashPositiveInt(String(merged.id || ''));
        if (!bookByCopyId.has(hashedId)) bookByCopyId.set(hashedId, merged);
        const rawAccDigits = String(b.accession_no || b.barcode || '').replace(/\D/g, '');
        if (rawAccDigits.length > 0 && rawAccDigits.length <= 8) {
          const shortCopyId = parseInt(rawAccDigits, 10);
          if (shortCopyId > 0 && !bookByCopyId.has(shortCopyId)) bookByCopyId.set(shortCopyId, merged);
        }
        if (!bookByBibId.has(ids.bibid)) bookByBibId.set(ids.bibid, merged);
        return { book: merged, ids };
      });

      const todayYmd = opacBangkokTodayYmd();
      const nowIso = new Date().toISOString();
      const bucket = notifStore?.bucket || {};
      const broadcastBucket = notifStore?.broadcastBucket || {};
      const readSet = new Set<string>(Array.isArray(bucket.readIds) ? bucket.readIds : []);
      const dismissedSet = new Set<string>(Array.isArray(bucket.dismissedIds) ? bucket.dismissedIds : []);
      const clearedBeforeIso = typeof bucket.clearedBeforeIso === 'string' ? bucket.clearedBeforeIso : '';
      const notifById = new Map<string, any>();

      const backOfficeNotifCfg =
        configMap.notification_settings && typeof configMap.notification_settings === 'object'
          ? configMap.notification_settings
          : null;
      const resolveMemberMaxDays = (typeKey: string): number => {
        const mapVal = backOfficeNotifCfg?.displayDurationDaysByType?.[typeKey];
        const raw = Number(mapVal ?? backOfficeNotifCfg?.defaultDisplayDurationDays ?? 14);
        if (!Number.isFinite(raw) || raw < 1) return 14;
        return Math.min(365, Math.floor(raw));
      };
      const isMemberNotifExpired = (createdAtIso: string, typeKey: string): boolean => {
        const ms = Date.parse(String(createdAtIso || ''));
        if (!Number.isFinite(ms)) return false;
        return Date.now() - ms > resolveMemberMaxDays(typeKey) * 86_400_000;
      };

      const pushNotif = (item: any, opts?: { bypassClearedBefore?: boolean }) => {
        if (!item.id || notifById.has(item.id)) return;
        if (dismissedSet.has(item.id)) return;
        if (isMemberNotifExpired(item.createdAt, item.type)) return;
        if (clearedBeforeIso && !opts?.bypassClearedBefore && item.createdAt && item.createdAt <= clearedBeforeIso) {
          return;
        }
        notifById.set(item.id, { ...item, read: readSet.has(item.id) });
      };

      const backOfficeTemplates: any[] = Array.isArray(backOfficeNotifCfg?.templates)
        ? backOfficeNotifCfg.templates
        : [];
      const findBoTemplate = (eventKey: string) =>
        backOfficeTemplates.find((t: any) => String(t?.eventKey || '') === eventKey) || null;
      const libraryDisplayName = String(configMap.library_settings?.libraryNameTh || 'IAB IQRA LIBRARY');
      const dueSoonTpl = findBoTemplate('return_reminder');
      const dueSoonWindowDays = Math.max(1, Math.min(14, Math.abs(Number(dueSoonTpl?.daysOffset ?? -2)) || 2));
      const overdueTpl = findBoTemplate('overdue_notice');
      const membershipExpiryTpl = findBoTemplate('membership_expiry');
      const fineNoticeTpl = findBoTemplate('fine_notice');

      const notifLibCalendar = await opacFetchLibraryCalendar(supabase, {
        holidaysConfig: Array.isArray(configMap.holidays) ? configMap.holidays : [],
        adminLibSettings: configMap.library_settings || null,
      });

      for (const { book } of enrichedBooks) {
        if (!opacIsCheckedOut(book.status, biblioStatuses) || !opacLoanMatchesMember(book, member)) continue;
        const dueDateYmd = opacNormalizeYmd(book.due_date) || '';
        const daysRemaining = dueDateYmd ? opacDiffDays(todayYmd, dueDateYmd) : 0;
        const overdueDays =
          dueDateYmd && todayYmd > dueDateYmd
            ? opacCountOverdueFineDays(dueDateYmd, todayYmd, notifLibCalendar, book.library_branch)
            : 0;
        const renewalCount = Number(book.renewal_count || 0);
        const titleStr = String(book.title || 'หนังสือห้องสมุด');
        const priv = opacResolvePriv(member.classification, book, privRes.data || [], matRes.data || [], colRes.data || []);

        if (overdueDays > 14) {
          const estFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          pushNotif({
            id: `alert_overdue14_${book.id}_${dueDateYmd}`,
            type: 'overdue_14',
            severity: 'urgent',
            title: 'แจ้งเตือนสิ่งพิมพ์เกินกำหนดส่ง เกิน 14 วัน',
            message: `หนังสือ "${titleStr}" เกินกำหนดส่งแล้ว ${overdueDays} วัน (กำหนดส่ง ${opacFormatThaiShortYmd(dueDateYmd)}) ค่าปรับประมาณการ ฿${estFine.toFixed(2)} กรุณานำมาส่งคืนโดยด่วน`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${opacAddDays(dueDateYmd, 14)}T00:00:00.000Z`,
          });
        } else if (overdueDays >= 1) {
          const estFine = Number((overdueDays * priv.dailyFineRate).toFixed(2));
          const boMsg =
            overdueTpl && overdueTpl.enabled !== false && overdueTpl.lineMessage
              ? opacInterpolateBackOfficeTemplate(overdueTpl.lineMessage, {
                  member_name: member.fullName,
                  member_barcode: member.barcode_nmbr || String(member.mbrid),
                  book_title: titleStr,
                  book_barcode: String(book.barcode || book.accession_no || ''),
                  due_date: opacFormatThaiShortYmd(dueDateYmd),
                  overdue_days: String(overdueDays),
                  fine_amount: estFine.toFixed(2),
                  library_name: libraryDisplayName,
                })
              : '';
          pushNotif({
            id: `alert_overdue_${book.id}_${dueDateYmd}`,
            type: 'overdue',
            severity: 'urgent',
            title: overdueTpl?.title || 'แจ้งเตือนสิ่งพิมพ์เกินกำหนดส่ง',
            message:
              boMsg ||
              `หนังสือ "${titleStr}" เกินกำหนดส่ง ${overdueDays} วัน (กำหนดส่ง ${opacFormatThaiShortYmd(dueDateYmd)}) ค่าปรับประมาณการ ฿${estFine.toFixed(2)}`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${opacAddDays(dueDateYmd, 1)}T00:00:00.000Z`,
          });
        } else if (dueDateYmd && daysRemaining >= 0 && daysRemaining <= dueSoonWindowDays) {
          pushNotif({
            id: `alert_duesoon_${book.id}_${dueDateYmd}`,
            type: 'due_soon',
            severity: 'warning',
            title: dueSoonTpl?.title || 'แจ้งเตือนสิ่งพิมพ์ใกล้ครบกำหนดส่ง',
            message:
              daysRemaining === 0
                ? `หนังสือ "${titleStr}" ครบกำหนดส่งคืนวันนี้ (${opacFormatThaiShortYmd(dueDateYmd)})`
                : `หนังสือ "${titleStr}" ใกล้ครบกำหนดส่ง เหลือเวลาอีก ${daysRemaining} วัน (กำหนดส่ง ${opacFormatThaiShortYmd(dueDateYmd)})`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: `${opacAddDays(dueDateYmd, -dueSoonWindowDays)}T00:00:00.000Z`,
          });
        }

        if (renewalCount >= 3) {
          pushNotif({
            id: `alert_rnw3_${book.id}_${renewalCount}`,
            type: 'renewal_limit_3',
            severity: 'warning',
            title: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
            message: `หนังสือ "${titleStr}" ได้ต่ออายุครบ ${renewalCount} ครั้งแล้ว กรุณานำส่งคืนภายในวันที่ ${opacFormatThaiShortYmd(dueDateYmd)}`,
            bookId: String(book.id),
            bookTitle: titleStr,
            createdAt: String(book.updated_at || `${todayYmd}T00:00:00.000Z`),
          });
        }
      }

      const expYmd = opacNormalizeYmd(member.expdate || member.expired_dt) || '';
      if (expYmd && (!membershipExpiryTpl || membershipExpiryTpl.enabled !== false)) {
        const expDaysLeft = opacDiffDays(todayYmd, expYmd);
        const expThreshold = Math.max(1, Math.min(60, Math.abs(Number(membershipExpiryTpl?.daysOffset ?? -7)) || 7));
        if (expDaysLeft <= expThreshold) {
          pushNotif({
            id: `alert_mbrexp_${member.mbrid}_${expYmd}`,
            type: 'membership_expiry',
            severity: expDaysLeft < 0 ? 'urgent' : 'warning',
            title: membershipExpiryTpl?.title || 'แจ้งเตือนบัตรสมาชิกใกล้หมดอายุ',
            message:
              expDaysLeft < 0
                ? `บัตรสมาชิกของท่านหมดอายุแล้วตั้งแต่วันที่ ${opacFormatThaiShortYmd(expYmd)} กรุณาติดต่อต่ออายุที่ ${libraryDisplayName}`
                : `บัตรสมาชิกของท่านจะหมดอายุในวันที่ ${opacFormatThaiShortYmd(expYmd)} (เหลืออีก ${expDaysLeft} วัน) กรุณาติดต่อต่ออายุที่ ${libraryDisplayName}`,
            createdAt: `${opacAddDays(expYmd, -expThreshold)}T00:00:00.000Z`,
          });
        }
      }

      const accRows = Array.isArray(accRes?.data) ? accRes.data : [];
      const unpaidBalance = Number(
        accRows.reduce((sum: number, tx: any) => sum + Number(tx?.amount || 0), 0).toFixed(2)
      );
      if (unpaidBalance > 0 && (!fineNoticeTpl || fineNoticeTpl.enabled !== false)) {
        const latestFineDt = accRows
          .map((tx: any) => String(tx?.create_dt || '').trim())
          .filter(Boolean)
          .sort()
          .pop();
        const fineCreatedAt = latestFineDt
          ? (latestFineDt.includes('T') ? latestFineDt : latestFineDt.replace(' ', 'T') + (latestFineDt.endsWith('Z') ? '' : 'Z'))
          : `${todayYmd}T00:00:00.000Z`;
        pushNotif({
          id: `alert_fine_${member.mbrid}_${unpaidBalance.toFixed(2)}`,
          type: 'fine_notice',
          severity: 'warning',
          title: fineNoticeTpl?.title || 'แจ้งเตือนยอดค้างชำระค่าปรับห้องสมุด',
          message: `ท่านมียอดค้างชำระค่าปรับ / ค่าบริการห้องสมุดคงเหลือ ฿${unpaidBalance.toFixed(2)} กรุณาติดต่อชำระได้ที่เคาน์เตอร์ ${libraryDisplayName}`,
          createdAt: fineCreatedAt,
        });
      }

      for (const ev of Array.isArray(broadcastBucket.events) ? broadcastBucket.events : []) {
        pushNotif({
          id: ev.id,
          type: ev.type || 'admin_broadcast',
          severity: ev.severity || 'info',
          title: ev.title,
          message: ev.message,
          bookId: ev.bookId,
          bookTitle: ev.bookTitle,
          createdAt: ev.createdAt,
        });
      }

      const allHolds = Array.isArray(holdsRes.data) ? holdsRes.data : [];
      const histRows = Array.isArray(histRes.data) ? histRes.data : [];
      const hldHistRows = histRows.filter((hr: any) => String(hr?.status_cd || '').trim().toLowerCase() === 'hld');

      for (const h of allHolds) {
        if (Number(h.mbrid) !== member.mbrid) continue;
        const bibid = Number(h.bibid || 0);
        const copyid = Number(h.copyid || 0);
        const holdid = Number(h.holdid || 0);
        const matchedBook = bookByCopyId.get(copyid) || bookByBibId.get(bibid) || null;
        const queueForCopy = allHolds.filter(
          (x: any) => Number(x.copyid) === copyid || (bibid > 0 && Number(x.bibid) === bibid)
        );
        const pos = queueForCopy.findIndex((x: any) => Number(x.holdid) === holdid);
        const queuePos = pos >= 0 ? pos + 1 : 1;
        const checkedOutNow = Boolean(matchedBook && opacIsCheckedOut(matchedBook.status, biblioStatuses));
        const holdBeginYmd = opacNormalizeYmd(h.hold_begin_dt) || todayYmd;
        const matchedHldHist = hldHistRows.find(
          (hr: any) => Number(hr.copyid) === copyid && Boolean(opacNormalizeYmd(hr.due_back_dt))
        );
        const pickupDueYmd =
          (matchedHldHist ? opacNormalizeYmd(matchedHldHist.due_back_dt) : null) ||
          opacAddDays(holdBeginYmd, holdMaxDays);
        const pickupDaysLeft = pickupDueYmd ? opacDiffDays(todayYmd, pickupDueYmd) : 0;
        const titleStr = matchedBook ? String(matchedBook.title || '') : `หนังสือรหัส #${copyid}`;

        if (!checkedOutNow && queuePos === 1) {
          const countdownText =
            pickupDaysLeft > 0
              ? `เหลือเวลาอีก ${pickupDaysLeft} วัน`
              : pickupDaysLeft === 0
                ? 'วันสุดท้ายของกำหนดรับวันนี้'
                : `เกินกำหนดรับแล้ว ${Math.abs(pickupDaysLeft)} วัน`;
          pushNotif({
            id: `alert_pickup_${holdid}_${pickupDueYmd}`,
            type: 'pickup_ready',
            severity: pickupDaysLeft < 0 ? 'warning' : 'success',
            title: 'แจ้งเตือนมารับหนังสือจอง',
            message: `หนังสือ "${titleStr}" พร้อมให้มารับที่ห้องสมุดแล้ว กำหนดรับหนังสือ ${opacFormatThaiShortYmd(pickupDueYmd)} (${countdownText})`,
            bookId: matchedBook ? String(matchedBook.id) : undefined,
            bookTitle: titleStr,
            createdAt: String(h.hold_begin_dt || nowIso),
          });
        }
      }

      for (const ev of Array.isArray(bucket.events) ? bucket.events : []) {
        pushNotif({
          id: ev.id,
          type: ev.type,
          severity: ev.severity || 'info',
          title: ev.title,
          message: ev.message,
          bookId: ev.bookId,
          bookTitle: ev.bookTitle,
          createdAt: ev.createdAt,
        });
      }

      const existingTypesByBookDay = new Set(
        Array.from(notifById.values()).map(
          (n) => `${n.type}_${n.bookId || n.bookTitle || ''}_${String(n.createdAt || '').slice(0, 10)}`
        )
      );
      for (let i = 0; i < Math.min(histRows.length, 20); i++) {
        const hr = histRows[i];
        const code = String(hr.status_cd || '').trim().toLowerCase();
        const matchedBook = bookByCopyId.get(Number(hr.copyid)) || bookByBibId.get(Number(hr.bibid)) || null;
        const titleStr = matchedBook ? String(matchedBook.title || '') : `หนังสือ #${hr.copyid}`;
        const bookIdStr = matchedBook ? String(matchedBook.id) : '';
        const dtStr = String(hr.status_begin_dt || nowIso);
        const dayKey = dtStr.slice(0, 10);
        const dtKey = dtStr.replace(/[^0-9]/g, '').slice(0, 14) || dayKey;
        const dueYmd = opacNormalizeYmd(hr.due_back_dt) || '';

        if (code === 'out' && !existingTypesByBookDay.has(`checkout_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_out_${hr.copyid}_${dtKey}`,
            type: 'checkout',
            severity: 'info',
            title: 'แจ้งเตือนการยืมหนังสือออก',
            message: `ท่านได้ยืมหนังสือ "${titleStr}" กำหนดส่งคืนวันที่ ${opacFormatThaiShortYmd(dueYmd)}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if (code === 'rnw' && !existingTypesByBookDay.has(`renewed_${bookIdStr || titleStr}_${dayKey}`)) {
          const rnwCnt = Number(hr.renewal_count || 1);
          pushNotif({
            id: `hist_rnw_${hr.copyid}_${dtKey}`,
            type: rnwCnt >= 3 ? 'renewal_limit_3' : 'renewed',
            severity: rnwCnt >= 3 ? 'warning' : 'success',
            title: rnwCnt >= 3 ? 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง' : 'แจ้งเตือนการต่ออายุหนังสือ',
            message: `ต่ออายุหนังสือ "${titleStr}" (ครั้งที่ ${rnwCnt}) กำหนดส่งคืนใหม่วันที่ ${opacFormatThaiShortYmd(dueYmd)}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if ((code === 'crt' || code === 'in') && !existingTypesByBookDay.has(`return_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_ret_${hr.copyid}_${dtKey}`,
            type: 'return',
            severity: 'success',
            title: 'แจ้งเตือนการคืนหนังสือเรียบร้อย',
            message: `ระบบได้รับคืนหนังสือ "${titleStr}" เรียบร้อยแล้ว ขอบคุณที่ใช้บริการห้องสมุด`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        } else if (code === 'hld' && !existingTypesByBookDay.has(`reserve_${bookIdStr || titleStr}_${dayKey}`)) {
          pushNotif({
            id: `hist_hld_${hr.copyid}_${dtKey}`,
            type: 'reserve',
            severity: 'info',
            title: 'แจ้งเตือนการจองหนังสือ',
            message: `ท่านได้ทำการจองหนังสือ "${titleStr}" กำหนดรับหนังสือภายในวันที่ ${opacFormatThaiShortYmd(dueYmd || opacAddDays(dayKey || todayYmd, holdMaxDays))}`,
            bookId: bookIdStr || undefined,
            bookTitle: titleStr,
            createdAt: dtStr,
          });
        }
      }

      const severityOrder: Record<string, number> = { urgent: 0, warning: 1, success: 2, info: 3 };
      const notifications = Array.from(notifById.values())
        .sort((a, b) => {
          if (a.read !== b.read) return a.read ? 1 : -1;
          const timeCmp = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
          if (timeCmp !== 0) return timeCmp;
          return (severityOrder[a.severity] ?? 3) - (severityOrder[b.severity] ?? 3);
        })
        .slice(0, 50);

      const unreadCount = notifications.filter((n) => !n.read).length;
      const vapid = await opacGetOrCreateServerVapidConfig(supabase);
      const hasPushSubscription = Array.isArray(bucket.pushSubscriptions) && bucket.pushSubscriptions.length > 0;

      res.json({
        success: true,
        notifications,
        unreadCount,
        pushConfigured: Boolean(vapid),
        vapidPublicKey: vapid?.publicKey || null,
        hasPushSubscription,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลการแจ้งเตือนได้' });
      return true;
    }
  }

  if (cleanAction === 'member-notifications-read' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำรายการ' });
      return true;
    }
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const cleanIds = rawIds
      .map((x: unknown) => String(x || '').trim())
      .filter((s: string) => s.length > 0 && s.length <= 140)
      .slice(0, 120);
    if (cleanIds.length === 0) {
      res.json({ success: true, readCount: 0 });
      return true;
    }
    try {
      const saveLegacyMemberRead = async () => {
        const store = await opacLoadMemberNotificationStore(supabase);
        const key = String(session.mbrid);
        const bucket = store[key] || {};
        const existingRead = Array.isArray(bucket.readIds) ? bucket.readIds : [];
        const mergedRead = Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 500);
        await opacSaveMemberNotificationStore(supabase, {
          ...store,
          [key]: { ...bucket, readIds: mergedRead },
        });
      };

      const { error: updErr } = await supabase
        .from('member_notifications')
        .update({ is_read: true })
        .eq('mbrid', session.mbrid)
        .in('id', cleanIds);
      if (updErr) {
        await saveLegacyMemberRead();
      } else {
        const { data: stateRow, error: stateErr } = await supabase
          .from('member_notification_states')
          .select('read_ids_json, dismissed_ids_json, cleared_before_iso, push_subscriptions_json')
          .eq('mbrid', session.mbrid)
          .maybeSingle();
        if (stateErr) {
          await saveLegacyMemberRead();
        } else {
          const existingRead = Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : [];
          const { error: upsertErr } = await supabase.from('member_notification_states').upsert(
            [
              {
                mbrid: session.mbrid,
                cleared_before_iso: stateRow?.cleared_before_iso ?? null,
                read_ids_json: Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 1000),
                dismissed_ids_json: stateRow?.dismissed_ids_json ?? [],
                push_subscriptions_json: stateRow?.push_subscriptions_json ?? [],
                updated_at: new Date().toISOString(),
              },
            ],
            { onConflict: 'mbrid' }
          );
          if (upsertErr) await saveLegacyMemberRead();
        }
      }
      res.json({ success: true, readCount: cleanIds.length });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถอัปเดตสถานะการอ่านการแจ้งเตือนได้' });
      return true;
    }
  }

  if (cleanAction === 'member-notifications-clear' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนลบการแจ้งเตือน' });
      return true;
    }
    const clearAll = Boolean(req.body?.clearAll);
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const cleanIds = rawIds
      .map((x: unknown) => String(x || '').trim())
      .filter((s: string) => s.length > 0 && s.length <= 140)
      .slice(0, 200);
    if (!clearAll && cleanIds.length === 0) {
      res.json({ success: true, clearedCount: 0 });
      return true;
    }
    try {
      const nowIso = new Date().toISOString();
      let clearedCount = clearAll ? Math.max(cleanIds.length, 1) : cleanIds.length;
      const saveLegacyMemberClear = async () => {
        const store = await opacLoadMemberNotificationStore(supabase);
        const key = String(session.mbrid);
        const bucket = store[key] || {};
        const existingDismissed = Array.isArray(bucket.dismissedIds) ? bucket.dismissedIds : [];
        const existingRead = Array.isArray(bucket.readIds) ? bucket.readIds : [];
        const existingEvents = Array.isArray(bucket.events) ? bucket.events : [];
        const idSet = new Set<string>(cleanIds);
        const nextEvents = clearAll ? [] : existingEvents.filter((ev: any) => !idSet.has(ev.id));
        const nextDismissed = Array.from(new Set([...cleanIds, ...existingDismissed])).slice(0, 600);
        const nextRead = Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 600);
        const nextClearedBefore = clearAll ? nowIso : bucket.clearedBeforeIso;
        await opacSaveMemberNotificationStore(supabase, {
          ...store,
          [key]: { ...bucket, events: nextEvents, readIds: nextRead, dismissedIds: nextDismissed, clearedBeforeIso: nextClearedBefore },
        });
        clearedCount = clearAll ? Math.max(cleanIds.length, existingEvents.length, 1) : cleanIds.length;
      };

      const notifQuery = clearAll
        ? supabase.from('member_notifications').update({ is_dismissed: true, is_read: true }).eq('mbrid', session.mbrid)
        : supabase
            .from('member_notifications')
            .update({ is_dismissed: true, is_read: true })
            .eq('mbrid', session.mbrid)
            .in('id', cleanIds);
      const { error: updErr } = await notifQuery;
      if (updErr) {
        await saveLegacyMemberClear();
      } else {
        const { data: stateRow, error: stateErr } = await supabase
          .from('member_notification_states')
          .select('read_ids_json, dismissed_ids_json, cleared_before_iso, push_subscriptions_json')
          .eq('mbrid', session.mbrid)
          .maybeSingle();
        if (stateErr) {
          await saveLegacyMemberClear();
        } else {
          const existingDismissed = Array.isArray(stateRow?.dismissed_ids_json)
            ? stateRow.dismissed_ids_json.map(String)
            : [];
          const existingRead = Array.isArray(stateRow?.read_ids_json) ? stateRow.read_ids_json.map(String) : [];
          const { error: upsertErr } = await supabase.from('member_notification_states').upsert(
            [
              {
                mbrid: session.mbrid,
                cleared_before_iso: clearAll ? nowIso : stateRow?.cleared_before_iso ?? null,
                read_ids_json: Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 1000),
                dismissed_ids_json: Array.from(new Set([...cleanIds, ...existingDismissed])).slice(0, 1000),
                push_subscriptions_json: stateRow?.push_subscriptions_json ?? [],
                updated_at: nowIso,
              },
            ],
            { onConflict: 'mbrid' }
          );
          if (upsertErr) await saveLegacyMemberClear();
        }
      }
      res.json({ success: true, clearAll, clearedCount });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถลบหรือล้างรายการแจ้งเตือนได้' });
      return true;
    }
  }

  if (cleanAction === 'member-notifications-broadcast' && method === 'POST') {
    const staffCheck = opacVerifyStaffSession(req);
    if (!staffCheck.ok) {
      res.status(staffCheck.status).json({
        success: false,
        error:
          staffCheck.status === 401
            ? 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนส่งการแจ้งเตือน'
            : 'เฉพาะเจ้าหน้าที่หรือผู้ดูแลระบบเท่านั้นที่สามารถส่งแจ้งเตือนได้',
      });
      return true;
    }
    const ALLOWED_TYPES = new Set<OpacMemberNotificationType>([
      'due_soon',
      'overdue',
      'overdue_14',
      'renewed',
      'renewal_limit_3',
      'checkout',
      'reserve',
      'cancel_reserve',
      'return',
      'pickup_ready',
      'membership_expiry',
      'fine_notice',
      'admin_broadcast',
    ]);
    const ALLOWED_SEVERITIES = new Set(['info', 'success', 'warning', 'urgent']);
    const targetMode = String(req.body?.targetMode || 'all').trim().toLowerCase() === 'member' ? 'member' : 'all';
    const memberIdentifier = String(req.body?.memberIdentifier || '').trim();
    const rawType = String(req.body?.type || 'admin_broadcast').trim() as OpacMemberNotificationType;
    const type: OpacMemberNotificationType = ALLOWED_TYPES.has(rawType) ? rawType : 'admin_broadcast';
    const rawSeverity = String(req.body?.severity || 'info').trim();
    const severity = (ALLOWED_SEVERITIES.has(rawSeverity) ? rawSeverity : 'info') as
      | 'info'
      | 'success'
      | 'warning'
      | 'urgent';
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const message = String(req.body?.message || '').trim().slice(0, 500);
    if (!title || !message) {
      res.status(400).json({ success: false, error: 'กรุณาระบุหัวข้อและข้อความแจ้งเตือนให้ครบถ้วน' });
      return true;
    }
    try {
      const nowIso = new Date().toISOString();
      const id = `bo_${type}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      if (targetMode === 'member') {
        if (!memberIdentifier) {
          res.status(400).json({ success: false, error: 'กรุณาระบุรหัสสมาชิกหรือบาร์โค้ดผู้รับ' });
          return true;
        }
        const safeId = memberIdentifier.replace(/[,()]/g, '').trim();
        let targetMember: any = null;
        if (/^\d+$/.test(safeId)) {
          const { data } = await supabase
            .from('member')
            .select('mbrid, barcode_nmbr, first_name, last_name, pre_name')
            .or(`barcode_nmbr.eq.${safeId},mbrid.eq.${parseInt(safeId, 10)}`)
            .limit(1);
          targetMember = Array.isArray(data) && data.length > 0 ? data[0] : null;
        } else {
          const { data } = await supabase
            .from('member')
            .select('mbrid, barcode_nmbr, first_name, last_name, pre_name')
            .eq('barcode_nmbr', safeId)
            .limit(1);
          targetMember = Array.isArray(data) && data.length > 0 ? data[0] : null;
        }
        if (!targetMember || !targetMember.mbrid) {
          res.status(404).json({ success: false, error: `ไม่พบสมาชิกรหัส "${memberIdentifier}" ในระบบ` });
          return true;
        }
        await opacRecordMemberNotification(supabase, {
          mbrid: Number(targetMember.mbrid),
          type,
          severity,
          title,
          message,
        });
        const recipientName = `${targetMember.pre_name && targetMember.pre_name !== 'ไม่ระบุ' ? targetMember.pre_name : ''}${targetMember.first_name || ''} ${targetMember.last_name || ''}`.trim();
        res.json({
          success: true,
          id,
          targetMode: 'member',
          recipientMbrid: Number(targetMember.mbrid),
          recipientName: recipientName || String(targetMember.barcode_nmbr || targetMember.mbrid),
          message: `ส่งการแจ้งเตือน "${title}" ไปยังกระดิ่ง OPAC ของ ${recipientName || targetMember.barcode_nmbr} เรียบร้อยแล้ว`,
        });
        return true;
      }

      const { error: insErr } = await supabase.from('member_notifications').upsert(
        [
          {
            id: id.slice(0, 120),
            mbrid: 0,
            type: String(type).slice(0, 48),
            severity,
            title,
            message,
            is_read: false,
            is_dismissed: false,
            created_at: nowIso,
          },
        ],
        { onConflict: 'id' }
      );
      let pushedDevices = 0;
      if (insErr) {
        const store = await opacLoadMemberNotificationStore(supabase);
        const broadcastBucket = store._broadcasts || {};
        const entry = { id, type, severity, title, message, createdAt: nowIso };
        const nextBroadcasts = [entry, ...(Array.isArray(broadcastBucket.events) ? broadcastBucket.events : [])].slice(0, 40);
        const allSubs: any[] = [];
        for (const [k, b] of Object.entries(store)) {
          if (k === '_broadcasts') continue;
          if (Array.isArray((b as any)?.pushSubscriptions)) allSubs.push(...(b as any).pushSubscriptions);
        }
        pushedDevices = allSubs.length;
        let expiredSet = new Set<string>();
        if (allSubs.length > 0) {
          expiredSet = new Set(await opacDispatchWebPush(allSubs, { title, body: message, tag: id, url: '/opac' }, supabase));
        }
        const nextStore: Record<string, any> = {
          ...store,
          _broadcasts: { ...broadcastBucket, events: nextBroadcasts },
        };
        if (expiredSet.size > 0) {
          for (const [k, b] of Object.entries(nextStore)) {
            if (k === '_broadcasts' || !Array.isArray(b?.pushSubscriptions)) continue;
            nextStore[k] = {
              ...b,
              pushSubscriptions: b.pushSubscriptions.filter((s: any) => !expiredSet.has(s.endpoint)),
            };
          }
        }
        await opacSaveMemberNotificationStore(supabase, nextStore);
      } else {
        const { data: stateRows } = await supabase
          .from('member_notification_states')
          .select('mbrid, push_subscriptions_json');
        const allSubs: any[] = [];
        for (const r of stateRows || []) {
          if (Array.isArray(r.push_subscriptions_json)) allSubs.push(...r.push_subscriptions_json);
        }
        pushedDevices = allSubs.length;
        if (allSubs.length > 0) {
          const expired = await opacDispatchWebPush(allSubs, { title, body: message, tag: id, url: '/opac' }, supabase);
          if (expired.length > 0) {
            const expSet = new Set(expired);
            for (const r of stateRows || []) {
              if (!Array.isArray(r.push_subscriptions_json)) continue;
              const filtered = r.push_subscriptions_json.filter((s: any) => !expSet.has(s.endpoint));
              if (filtered.length !== r.push_subscriptions_json.length) {
                await supabase
                  .from('member_notification_states')
                  .update({ push_subscriptions_json: filtered, updated_at: nowIso })
                  .eq('mbrid', r.mbrid);
              }
            }
          }
        }
      }
      res.json({
        success: true,
        id,
        targetMode: 'all',
        pushedDevices,
        message: `ส่งประกาศแจ้งเตือน "${title}" ไปยังกระดิ่ง OPAC ของสมาชิกทุกคนเรียบร้อยแล้ว`,
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถส่งการแจ้งเตือนไปยังหน้า OPAC ได้' });
      return true;
    }
  }

  if (cleanAction === 'member-push-subscribe' && method === 'POST') {
    const session = opacVerifyMemberSession(req);
    if (!session) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนตั้งค่าการแจ้งเตือน' });
      return true;
    }
    const mode = String(req.body?.action || 'subscribe').trim().toLowerCase();
    try {
      const { data: stateRow, error: stateErr } = await supabase
        .from('member_notification_states')
        .select('cleared_before_iso, read_ids_json, dismissed_ids_json, push_subscriptions_json')
        .eq('mbrid', session.mbrid)
        .maybeSingle();
      const useLegacy = opacIsMissingTableErr(stateErr);
      const legacyStore = useLegacy ? await opacLoadMemberNotificationStore(supabase) : null;
      const key = String(session.mbrid);
      const legacyBucket = legacyStore ? legacyStore[key] || {} : {};
      const existingSubs: any[] = useLegacy
        ? Array.isArray(legacyBucket.pushSubscriptions)
          ? legacyBucket.pushSubscriptions
          : []
        : Array.isArray(stateRow?.push_subscriptions_json)
          ? stateRow.push_subscriptions_json
          : [];

      const persistSubs = async (nextSubs: any[]) => {
        if (useLegacy && legacyStore) {
          await opacSaveMemberNotificationStore(supabase, {
            ...legacyStore,
            [key]: { ...legacyBucket, pushSubscriptions: nextSubs },
          });
        } else {
          await supabase.from('member_notification_states').upsert(
            [
              {
                mbrid: session.mbrid,
                cleared_before_iso: stateRow?.cleared_before_iso ?? null,
                read_ids_json: stateRow?.read_ids_json ?? [],
                dismissed_ids_json: stateRow?.dismissed_ids_json ?? [],
                push_subscriptions_json: nextSubs,
                updated_at: new Date().toISOString(),
              },
            ],
            { onConflict: 'mbrid' }
          );
        }
      };

      if (mode === 'unsubscribe') {
        const endpoint = String(req.body?.endpoint || '').trim();
        const nextSubs = endpoint ? existingSubs.filter((s: any) => s.endpoint !== endpoint) : [];
        await persistSubs(nextSubs);
        res.json({ success: true, subscribed: nextSubs.length > 0 });
        return true;
      }

      if (mode === 'test') {
        const vapid = await opacGetOrCreateServerVapidConfig(supabase);
        if (vapid && existingSubs.length > 0) {
          await opacDispatchWebPush(
            existingSubs,
            {
              title: 'ทดสอบการแจ้งเตือนห้องสมุด IAB IQRA LIBRARY',
              body: 'ระบบการแจ้งเตือนผ่านเบราว์เซอร์และมือถือพร้อมใช้งานแล้ว',
              tag: `test_push_${Date.now()}`,
              url: '/opac',
            },
            supabase
          );
        }
        res.json({ success: true, pushed: Boolean(vapid && existingSubs.length > 0) });
        return true;
      }

      const sub = req.body?.subscription;
      const safeEndpoint = opacIsSafePushEndpointUrl(sub?.endpoint);
      const p256dh = String(sub?.keys?.p256dh || '').trim();
      const authKey = String(sub?.keys?.auth || '').trim();
      if (
        !safeEndpoint ||
        !p256dh ||
        !authKey ||
        p256dh.length > 256 ||
        authKey.length > 256 ||
        !/^[A-Za-z0-9+/=_-]+$/.test(p256dh) ||
        !/^[A-Za-z0-9+/=_-]+$/.test(authKey)
      ) {
        res.status(400).json({ success: false, error: 'ข้อมูลการสมัครรับแจ้งเตือน Push ไม่ถูกต้อง' });
        return true;
      }

      const deviceLabel = String(req.body?.deviceLabel || '').trim().slice(0, 80);
      const nextSub = {
        endpoint: safeEndpoint,
        keys: { p256dh, auth: authKey },
        deviceLabel: deviceLabel || 'Web Browser',
        createdAt: new Date().toISOString(),
      };
      const nextSubs = [nextSub, ...existingSubs.filter((s: any) => s.endpoint !== safeEndpoint)].slice(0, 5);
      await persistSubs(nextSubs);
      res.json({ success: true, subscribed: true, subscriptionCount: nextSubs.length });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถบันทึกการตั้งค่าการแจ้งเตือน Push ได้' });
      return true;
    }
  }

  if (cleanAction === 'opac-analytics' && method === 'GET') {
    try {
      const fetchPagedTable = async (tableName: string, columns: string, maxRows = 10000): Promise<any[]> => {
        const rows: any[] = [];
        const pageSize = 1000;
        let from = 0;
        while (rows.length < maxRows) {
          const { data, error } = await supabase
            .from(tableName)
            .select(columns)
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          rows.push(...data);
          if (data.length < pageSize) break;
          from += pageSize;
        }
        return rows;
      };

      const loadAnalyticsSnapshot = async () => {
        const now = Date.now();
        if (opacAnalyticsRawCache && now - opacAnalyticsRawCache.ts < OPAC_ANALYTICS_CACHE_TTL_MS) {
          return opacAnalyticsRawCache.data;
        }
        if (opacAnalyticsRawInFlight) {
          return opacAnalyticsRawInFlight;
        }
        const task = Promise.all([
          supabase
            .from('scan_history')
            .select('id, detected_title, detected_author, matched_book_id, similarity_score, search_status, created_at')
            .order('created_at', { ascending: false })
            .limit(500)
            .then((r) => r, () => ({ data: [] })),
          supabase
            .from('opac_search_keyword_logs')
            .select('keyword, created_at')
            .order('created_at', { ascending: false })
            .limit(1000)
            .then((r) => r, () => ({ data: [] })),
          supabase
            .from('opac_bib_view_counts')
            .select('book_id, view_count, updated_at')
            .then((r) => r, () => ({ data: [] })),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['opac_search_keyword_logs', 'opac_bib_view_counts', 'copy_metadata']),
          opacFetchPagedBooks(
            supabase,
            'id, title, author, category, storage_location, resource_type, call_number, ddc, publication_year, isbn, accession_no, barcode, cover_image, status, updated_at'
          ),
          fetchPagedTable('biblio_status_hist', 'bibid, copyid, status_cd, status_begin_dt, mbrid', 15000).catch(
            () => []
          ),
          fetchPagedTable(
            'member',
            'mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree, academy, image_url',
            10000
          ).catch(() => []),
          supabase
            .from('biblio_status_dm')
            .select('code, description')
            .then((r) => r, () => ({ data: [] })),
        ])
          .then((tuple) => {
            opacAnalyticsRawCache = { ts: Date.now(), data: tuple };
            return tuple;
          })
          .finally(() => {
            opacAnalyticsRawInFlight = null;
          });
        opacAnalyticsRawInFlight = task;
        return task;
      };

      const [scansRes, kwTableRes, viewsTableRes, configsRes, booksRaw, histRows, memberRows, statusRes] =
        await loadAnalyticsSnapshot();

      const configMap: Record<string, any> = {};
      for (const row of configsRes.data || []) configMap[row.config_key] = row.config_value;
      const copyMetadata: Record<string, any> =
        configMap.copy_metadata && typeof configMap.copy_metadata === 'object'
          ? configMap.copy_metadata
          : {};
      const statuses = Array.isArray(statusRes?.data) ? statusRes.data : [];

      const bookById = new Map<string, any>();
      const bookByLowerTitle = new Map<string, any>();
      const bookByCopyId = new Map<number, any>();
      const bookByBibId = new Map<number, any>();
      for (const b of booksRaw) {
        const idStr = String(b.id || '').trim();
        if (idStr) bookById.set(idStr, b);
        const tl = String(b.title || '').trim().toLowerCase();
        if (tl && !bookByLowerTitle.has(tl)) bookByLowerTitle.set(tl, b);
        const { bibid, copyid } = opacResolveBookIds(b);
        if (copyid > 0 && !bookByCopyId.has(copyid)) bookByCopyId.set(copyid, b);
        if (bibid > 0 && !bookByBibId.has(bibid)) bookByBibId.set(bibid, b);
      }

      const keywordLogEntries: Array<{ keyword: string; created_at: string }> = [];
      const seenKw = new Set<string>();
      const pushKw = (kw: unknown, ts: unknown) => {
        const cleanKw = String(kw || '').trim();
        if (!cleanKw || cleanKw.length < 2) return;
        const cleanTs = String(ts || '').trim();
        const key = `${cleanKw.toLowerCase()}|${cleanTs.slice(0, 19)}`;
        if (seenKw.has(key)) return;
        seenKw.add(key);
        keywordLogEntries.push({ keyword: cleanKw, created_at: cleanTs });
      };
      for (const r of kwTableRes?.data || []) pushKw(r.keyword, r.created_at);
      for (const r of Array.isArray(configMap.opac_search_keyword_logs) ? configMap.opac_search_keyword_logs : []) {
        pushKw(r?.keyword, r?.created_at || r?.ts || r?.timestamp);
      }

      const viewCountByBookId = new Map<string, number>();
      for (const r of viewsTableRes?.data || []) {
        const bid = String(r.book_id || '').trim();
        const cnt = Number(r.view_count || 0);
        if (bid && cnt > 0) viewCountByBookId.set(bid, Math.max(viewCountByBookId.get(bid) || 0, cnt));
      }
      if (configMap.opac_bib_view_counts && typeof configMap.opac_bib_view_counts === 'object' && !Array.isArray(configMap.opac_bib_view_counts)) {
        for (const [bid, cnt] of Object.entries(configMap.opac_bib_view_counts)) {
          const n = Number(cnt || 0);
          if (bid && n > 0) viewCountByBookId.set(bid, Math.max(viewCountByBookId.get(bid) || 0, n));
        }
      }

      const scans = Array.isArray(scansRes?.data) ? scansRes.data : [];
      const scanCountByBookId = new Map<string, number>();
      const scanCountByTitle = new Map<string, any>();
      const categoryScanCounts = new Map<string, number>();
      const timelineMap = new Map<string, { scans: number; searches: number }>();
      let matchedScans = 0;
      const recentScans: any[] = [];

      for (const s of scans) {
        const matchedId = String(s.matched_book_id || '').trim();
        const detTitle = String(s.detected_title || '').trim();
        const book =
          (matchedId ? bookById.get(matchedId) : undefined) ||
          (detTitle ? bookByLowerTitle.get(detTitle.toLowerCase()) : undefined);
        const category = String(book?.category || 'ทั่วไป').trim() || 'ทั่วไป';
        const isMatched = Boolean(matchedId || s.search_status === 'found' || book);
        if (isMatched) matchedScans += 1;
        if (book) {
          const bid = String(book.id);
          scanCountByBookId.set(bid, (scanCountByBookId.get(bid) || 0) + 1);
          categoryScanCounts.set(category, (categoryScanCounts.get(category) || 0) + 1);
        } else if (detTitle) {
          const key = detTitle.toLowerCase();
          const prev = scanCountByTitle.get(key);
          scanCountByTitle.set(key, {
            title: detTitle,
            author: String(s.detected_author || ''),
            category: 'สแกนหน้าปก',
            count: (prev?.count || 0) + 1,
          });
        }
        const ymd = opacNormalizeYmd(s.created_at);
        if (ymd) {
          const bucket = timelineMap.get(ymd) || { scans: 0, searches: 0 };
          bucket.scans += 1;
          timelineMap.set(ymd, bucket);
        }
        if (recentScans.length < 20) {
          recentScans.push({
            id: String(s.id || ''),
            detected_title: detTitle || String(book?.title || 'ไม่ระบุชื่อเรื่อง'),
            detected_author: String(s.detected_author || book?.author || ''),
            matched_book_id: book ? String(book.id) : matchedId,
            category,
            search_status: String(s.search_status || (isMatched ? 'found' : 'not_found')),
            similarity_score: Number(s.similarity_score || 0),
            created_at: String(s.created_at || ''),
          });
        }
      }

      const kwAgg = new Map<string, { keyword: string; count: number; lastSearchedAt: string }>();
      for (const entry of keywordLogEntries) {
        const key = entry.keyword.toLowerCase();
        const prev = kwAgg.get(key);
        kwAgg.set(key, {
          keyword: prev?.keyword || entry.keyword,
          count: (prev?.count || 0) + 1,
          lastSearchedAt: prev && prev.lastSearchedAt > entry.created_at ? prev.lastSearchedAt : entry.created_at,
        });
        const ymd = opacNormalizeYmd(entry.created_at);
        if (ymd) {
          const bucket = timelineMap.get(ymd) || { scans: 0, searches: 0 };
          bucket.searches += 1;
          timelineMap.set(ymd, bucket);
        }
      }
      const topSearchedKeywords = Array.from(kwAgg.values()).sort((a, b) => b.count - a.count).slice(0, 12);

      const bookEng = new Map<string, any>();
      const addEng = (book: any, patch: { viewCount?: number; scanCount?: number; searchMatches?: number }) => {
        const bid = String(book.id);
        const prev = bookEng.get(bid) || {
          bookId: bid,
          title: String(book.title || 'ไม่ระบุชื่อเรื่อง'),
          author: String(book.author || ''),
          category: String(book.category || 'ทั่วไป').trim() || 'ทั่วไป',
          callNumber: opacFormatFullCallNumber(book) || String(book.call_number || ''),
          coverImage: String(book.cover_image || ''),
          viewCount: 0,
          scanCount: 0,
          searchMatches: 0,
          totalScore: 0,
        };
        prev.viewCount += patch.viewCount || 0;
        prev.scanCount += patch.scanCount || 0;
        prev.searchMatches += patch.searchMatches || 0;
        prev.totalScore = prev.viewCount + prev.scanCount * 2 + prev.searchMatches;
        bookEng.set(bid, prev);
      };

      let totalViews = 0;
      for (const [bid, cnt] of viewCountByBookId.entries()) {
        totalViews += cnt;
        const b = bookById.get(bid);
        if (b) addEng(b, { viewCount: cnt });
      }
      for (const [bid, cnt] of scanCountByBookId.entries()) {
        const b = bookById.get(bid);
        if (b) addEng(b, { scanCount: cnt });
      }
      for (const kw of topSearchedKeywords) {
        const q = kw.keyword.toLowerCase();
        if (q.length < 2) continue;
        let matched = 0;
        for (const b of booksRaw) {
          if (String(b.title || '').toLowerCase().includes(q)) {
            addEng(b, { searchMatches: kw.count });
            matched += 1;
            if (matched >= 3) break;
          }
        }
      }

      const topSearchedBooks = [
        ...Array.from(bookEng.values()),
        ...Array.from(scanCountByTitle.values()).map((u, idx) => ({
          bookId: `unmatched_scan_${idx}`,
          title: u.title,
          author: u.author,
          category: u.category,
          callNumber: '',
          coverImage: '',
          viewCount: 0,
          scanCount: u.count,
          searchMatches: 0,
          totalScore: u.count * 2,
        })),
      ]
        .sort((a, b) => b.totalScore - a.totalScore)
        .slice(0, 12);

      const categoryMap = new Map<string, { category: string; bookCount: number; scanCount: number; viewCount: number }>();
      for (const b of booksRaw) {
        const cat = String(b.category || 'ไม่ระบุหมวดหมู่').trim() || 'ไม่ระบุหมวดหมู่';
        const prev = categoryMap.get(cat) || { category: cat, bookCount: 0, scanCount: 0, viewCount: 0 };
        prev.bookCount += 1;
        prev.viewCount += viewCountByBookId.get(String(b.id)) || 0;
        categoryMap.set(cat, prev);
      }
      for (const [cat, cnt] of categoryScanCounts.entries()) {
        const prev = categoryMap.get(cat) || { category: cat, bookCount: 0, scanCount: 0, viewCount: 0 };
        prev.scanCount += cnt;
        categoryMap.set(cat, prev);
      }

      const totalBooks = booksRaw.length;
      const categoryDistribution = Array.from(categoryMap.values())
        .sort((a, b) => b.bookCount - a.bookCount || b.scanCount + b.viewCount - (a.scanCount + a.viewCount))
        .map((c) => ({
          ...c,
          percentage: totalBooks > 0 ? Number(((c.bookCount / totalBooks) * 100).toFixed(1)) : 0,
        }));

      const activityTimeline = Array.from(timelineMap.entries())
        .map(([date, counts]) => ({ date, scans: counts.scans, searches: counts.searches }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-30);

      // Circulation Analytics & Monthly Leaderboards
      const extractGradeGroup = (rawGrade: string): string => {
        const clean = String(rawGrade || '').trim();
        if (!clean || clean === 'ไม่ระบุระดับชั้น') return 'ไม่ระบุระดับชั้น';
        const stripped = clean.replace(/\s*\/\s*\d+\s*$/, '').trim();
        return stripped || clean;
      };

      const memberInfoById = new Map<number, any>();
      const memberIdByBarcode = new Map<string, number>();
      const allGradeGroupSet = new Set<string>();
      const allRoomSet = new Set<string>();

      for (const m of memberRows) {
        const mid = Number(m?.mbrid || 0);
        if (!mid) continue;
        const pre = m?.pre_name && m.pre_name !== 'ไม่ระบุ' ? String(m.pre_name).trim() : '';
        const fullName = `${pre}${String(m?.first_name || '').trim()} ${String(m?.last_name || '').trim()}`.trim() || String(m?.barcode_nmbr || `สมาชิก #${mid}`);
        const grade = String(m?.degree || m?.academy || '').trim() || 'ไม่ระบุระดับชั้น';
        const gradeGroup = extractGradeGroup(grade);
        const memberType = String(m?.class || '').trim() || 'สมาชิกห้องสมุด';
        const imgUrl = String(m?.image_url || '').trim();
        const safeImg = /^https?:\/\//i.test(imgUrl) || imgUrl.startsWith('/') ? imgUrl : '';
        memberInfoById.set(mid, {
          mbrid: mid,
          fullName,
          grade,
          gradeGroup,
          memberType,
          imageUrl: safeImg,
        });
        const bar = String(m?.barcode_nmbr || '').trim().toLowerCase();
        if (bar) memberIdByBarcode.set(bar, mid);
        if (gradeGroup && gradeGroup !== 'ไม่ระบุระดับชั้น') allGradeGroupSet.add(gradeGroup);
        if (grade && grade !== 'ไม่ระบุระดับชั้น') allRoomSet.add(grade);
      }

      const circEvents: Array<{
        kind: 'borrow' | 'return';
        ymd: string;
        yearMonth: string;
        year: number;
        copyid: number;
        bibid: number;
        mbrid: number;
        bookId?: string;
      }> = [];
      const seenBorrowKeys = new Set<string>();

      for (const h of histRows) {
        const cd = String(h?.status_cd || '').trim().toLowerCase();
        const ymd = opacNormalizeYmd(h?.status_begin_dt);
        if (!ymd) continue;
        const year = Number(ymd.slice(0, 4));
        const yearMonth = ymd.slice(0, 7);
        if (!Number.isFinite(year) || year < 2000 || year > 2150) continue;
        const copyid = Number(h?.copyid || 0);
        const bibid = Number(h?.bibid || 0);
        const mbrid = Number(h?.mbrid || 0);
        if (cd === 'out') {
          seenBorrowKeys.add(`${copyid}|${mbrid}|${ymd}`);
          circEvents.push({ kind: 'borrow', ymd, yearMonth, year, copyid, bibid, mbrid });
        } else if (cd === 'in' || cd === 'crt') {
          circEvents.push({ kind: 'return', ymd, yearMonth, year, copyid, bibid, mbrid });
        }
      }

      const todayBangkok = opacBangkokTodayYmd();
      for (const rawB of booksRaw) {
        const metaBook = opacApplyCopyMeta(rawB, copyMetadata);
        if (!opacIsCheckedOut(metaBook.status, statuses)) continue;
        const ymd = opacNormalizeYmd(metaBook.checkout_date) || opacNormalizeYmd(metaBook.updated_at) || todayBangkok;
        const year = Number(ymd.slice(0, 4));
        const yearMonth = ymd.slice(0, 7);
        const { bibid, copyid } = opacResolveBookIds(metaBook);
        const rawBorrower = String(metaBook.borrower_id || '').trim();
        let mbrid = 0;
        if (/^\d+$/.test(rawBorrower) && memberInfoById.has(Number(rawBorrower))) {
          mbrid = Number(rawBorrower);
        } else if (rawBorrower && memberIdByBarcode.has(rawBorrower.toLowerCase())) {
          mbrid = memberIdByBarcode.get(rawBorrower.toLowerCase()) || 0;
        }
        const dedupeKey = `${copyid}|${mbrid}|${ymd}`;
        if (!seenBorrowKeys.has(dedupeKey)) {
          seenBorrowKeys.add(dedupeKey);
          circEvents.push({
            kind: 'borrow',
            ymd,
            yearMonth,
            year,
            copyid,
            bibid,
            mbrid,
            bookId: String(metaBook.id || ''),
          });
        }
      }

      const dailyCircMap = new Map<string, { borrows: number; returns: number }>();
      const yearlyCircMap = new Map<number, { borrows: number; returns: number }>();
      const monthBorrowCountMap = new Map<string, number>();
      const availableMonthSet = new Set<string>([todayBangkok.slice(0, 7)]);
      let totalBorrows = 0;
      let totalReturns = 0;

      for (const ev of circEvents) {
        availableMonthSet.add(ev.yearMonth);
        const dBucket = dailyCircMap.get(ev.ymd) || { borrows: 0, returns: 0 };
        const yBucket = yearlyCircMap.get(ev.year) || { borrows: 0, returns: 0 };
        if (ev.kind === 'borrow') {
          dBucket.borrows += 1;
          yBucket.borrows += 1;
          totalBorrows += 1;
          monthBorrowCountMap.set(ev.yearMonth, (monthBorrowCountMap.get(ev.yearMonth) || 0) + 1);
        } else {
          dBucket.returns += 1;
          yBucket.returns += 1;
          totalReturns += 1;
        }
        dailyCircMap.set(ev.ymd, dBucket);
        yearlyCircMap.set(ev.year, yBucket);
      }

      const availableMonths = Array.from(availableMonthSet).sort((a, b) => b.localeCompare(a));
      const rawMonthParam = String(req.query?.month || '').trim();
      const latestBorrowMonth =
        Array.from(monthBorrowCountMap.keys()).sort((a, b) => b.localeCompare(a))[0] ||
        todayBangkok.slice(0, 7);
      const selectedMonth =
        rawMonthParam === 'all' || /^\d{4}-\d{2}$/.test(rawMonthParam) ? rawMonthParam : latestBorrowMonth;

      const dailyCirculationTrend = Array.from(dailyCircMap.entries())
        .map(([date, c]) => ({ date, borrows: c.borrows, returns: c.returns }))
        .sort((a, b) => a.date.localeCompare(b.date));
      const yearlyBorrowingStats = Array.from(yearlyCircMap.entries())
        .map(([year, c]) => ({ year, buddhistYear: year + 543, borrows: c.borrows, returns: c.returns }))
        .sort((a, b) => a.year - b.year);

      const readerAgg = new Map<number, any>();
      const borrowedBookAgg = new Map<string, any>();
      let monthlyBorrows = 0;
      let monthlyReturns = 0;

      for (const ev of circEvents) {
        if (selectedMonth !== 'all' && ev.yearMonth !== selectedMonth) continue;
        if (ev.kind === 'borrow') {
          monthlyBorrows += 1;
          if (ev.mbrid > 0) {
            const info = memberInfoById.get(ev.mbrid) || {
              mbrid: ev.mbrid,
              fullName: `สมาชิก #${ev.mbrid}`,
              grade: 'ไม่ระบุระดับชั้น',
              gradeGroup: 'ไม่ระบุระดับชั้น',
              memberType: 'สมาชิกห้องสมุด',
              imageUrl: '',
            };
            const prevR = readerAgg.get(ev.mbrid) || { ...info, borrowCount: 0, returnCount: 0 };
            prevR.borrowCount += 1;
            readerAgg.set(ev.mbrid, prevR);
          }
          const matchedBook =
            (ev.bookId ? bookById.get(ev.bookId) : undefined) ||
            (ev.copyid > 0 ? bookByCopyId.get(ev.copyid) : undefined) ||
            (ev.bibid > 0 ? bookByBibId.get(ev.bibid) : undefined);
          const bKey = matchedBook ? String(matchedBook.id) : `copy_${ev.copyid || ev.bibid}`;
          const prevB = borrowedBookAgg.get(bKey) || {
            bookId: matchedBook ? String(matchedBook.id) : bKey,
            title: String(matchedBook?.title || `ทรัพยากร #${ev.copyid || ev.bibid}`),
            author: String(matchedBook?.author || ''),
            category: String(matchedBook?.category || 'ทั่วไป').trim() || 'ทั่วไป',
            callNumber: matchedBook ? opacFormatFullCallNumber(matchedBook) || String(matchedBook.call_number || '') : '',
            coverImage: String(matchedBook?.cover_image || ''),
            borrowCount: 0,
          };
          prevB.borrowCount += 1;
          borrowedBookAgg.set(bKey, prevB);
        } else {
          monthlyReturns += 1;
          if (ev.mbrid > 0 && readerAgg.has(ev.mbrid)) {
            readerAgg.get(ev.mbrid).returnCount += 1;
          }
        }
      }

      const monthlyTopReaders = Array.from(readerAgg.values())
        .filter((r) => r.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || b.returnCount - a.returnCount || a.fullName.localeCompare(b.fullName, 'th'))
        .slice(0, 100);
      const monthlyTopBorrowedBooks = Array.from(borrowedBookAgg.values())
        .filter((b) => b.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || a.title.localeCompare(b.title, 'th'))
        .slice(0, 20);

      // Top Categories Book sorted by total borrow count (across all recorded borrows)
      const borrowedCatAgg = new Map<
        string,
        { category: string; borrowCount: number; bookIds: Set<string>; sampleBookId: string; sampleCoverImage: string }
      >();
      const isGoodCover = (v: unknown) => {
        const s = String(v || '').trim();
        return Boolean(s && s !== '-' && s !== 'null' && s !== 'undefined' && (s.startsWith('http://') || s.startsWith('https://') || s.startsWith('/') || s.startsWith('data:image/')));
      };
      for (const ev of circEvents) {
        if (ev.kind !== 'borrow') continue;
        const matchedBook =
          (ev.bookId ? bookById.get(ev.bookId) : undefined) ||
          (ev.copyid > 0 ? bookByCopyId.get(ev.copyid) : undefined) ||
          (ev.bibid > 0 ? bookByBibId.get(ev.bibid) : undefined);
        if (!matchedBook) continue;
        const rawCat = String(matchedBook.storage_location || matchedBook.category || '').trim();
        const catName = rawCat && rawCat !== '-' ? rawCat : 'ทั่วไป';
        const prev = borrowedCatAgg.get(catName) || {
          category: catName,
          borrowCount: 0,
          bookIds: new Set<string>(),
          sampleBookId: String(matchedBook.id || ''),
          sampleCoverImage: isGoodCover(matchedBook.cover_image) ? String(matchedBook.cover_image) : '',
        };
        prev.borrowCount += 1;
        if (matchedBook.id) prev.bookIds.add(String(matchedBook.id));
        if (!prev.sampleCoverImage && isGoodCover(matchedBook.cover_image)) {
          prev.sampleBookId = String(matchedBook.id || '');
          prev.sampleCoverImage = String(matchedBook.cover_image);
        }
        borrowedCatAgg.set(catName, prev);
      }
      const topBorrowedCategories = Array.from(borrowedCatAgg.values())
        .filter((c) => c.borrowCount > 0)
        .sort((a, b) => b.borrowCount - a.borrowCount || b.bookIds.size - a.bookIds.size || a.category.localeCompare(b.category, 'th'))
        .slice(0, 16)
        .map((c) => ({
          category: c.category,
          borrowCount: c.borrowCount,
          bookCount: c.bookIds.size,
          sampleBookId: c.sampleBookId,
          sampleCoverImage: c.sampleCoverImage,
        }));

      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=600');
      res.json({
        success: true,
        totals: {
          totalBooks,
          totalScans: scans.length,
          matchedScans,
          totalSearches: keywordLogEntries.length,
          totalViews,
          uniqueCategories: categoryDistribution.length,
          totalBorrows,
          totalReturns,
          monthlyBorrows,
          monthlyReturns,
          activeReadersMonth: monthlyTopReaders.length,
        },
        topSearchedKeywords,
        topSearchedBooks,
        categoryDistribution,
        topBorrowedCategories,
        activityTimeline,
        recentScans,
        dailyCirculationTrend,
        yearlyBorrowingStats,
        selectedMonth,
        availableMonths,
        availableGrades: Array.from(allGradeGroupSet).sort((a, b) => a.localeCompare(b, 'th')),
        availableRooms: Array.from(allRoomSet).sort((a, b) => a.localeCompare(b, 'th')),
        monthlyTopReaders,
        monthlyTopBorrowedBooks,
        generatedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดข้อมูลสถิติและแนวโน้มได้' });
      return true;
    }
  }

  return false;
}

// ============================================================================
// VERCEL SERVERLESS MEMBERS & CIRCULATION PROXY
// Handles /api/members*, /api/return-cart, /api/transaction-types, /api/reservations*
// routed via vercel.json rewrites without exceeding the 12-function Hobby limit.
// ============================================================================
function vercelMd5Hex(val: string): string {
  return crypto.createHash('md5').update(String(val ?? ''), 'utf8').digest('hex');
}

function vercelNormalizeMemberRecord(row: any) {
  const rawActive = String(row?.is_active ?? 'Y').trim().toUpperCase();
  const isActive = rawActive === 'N' ? 'N' : 'Y';
  const barcodeStr = String(row?.barcode_nmbr || '').trim();
  const { password: rawPwdRaw, ...restRow } = row || {};
  const rawPwd = String(rawPwdRaw || '').trim();
  const emptyMd5 = 'd41d8cd98f00b204e9800998ecf8427e';
  const isEmptyPwd = !rawPwd || rawPwd.toLowerCase() === emptyMd5;
  const isBarcodePwd = Boolean(barcodeStr && rawPwd.toLowerCase() === vercelMd5Hex(barcodeStr));
  const isPlaintextPwd = Boolean(rawPwd && !/^[a-f0-9]{32}$/i.test(rawPwd) && !rawPwd.startsWith('scrypt$'));
  const passwordEditable = isBarcodePwd || isEmptyPwd ? barcodeStr : isPlaintextPwd ? rawPwd : '';
  const hasCustomPassword = !isEmptyPwd && !isBarcodePwd && !isPlaintextPwd;
  return {
    ...restRow,
    mbrid: Number(row?.mbrid || 0),
    classification: Number(row?.classification || 1),
    is_active: isActive,
    pre_name: String(row?.pre_name || '').trim(),
    first_name: String(row?.first_name || '').trim(),
    last_name: String(row?.last_name || '').trim(),
    class: String(row?.class || '').trim(),
    degree: String(row?.degree || '').trim(),
    academy: String(row?.academy || '').trim(),
    barcode_nmbr: barcodeStr,
    username: String(row?.first_name || row?.username || '').trim(),
    nfc: String(row?.nfc ?? '').trim(),
    password_editable: passwordEditable,
    has_custom_password: hasCustomPassword,
  };
}

async function vercelFetchAllRows(supabase: SupabaseClient, tableName: string, columns = '*'): Promise<any[]> {
  const rows: any[] = [];
  const pageSize = 1000;
  let from = 0;
  while (from < 20000) {
    const { data, error } = await supabase
      .from(tableName)
      .select(columns)
      .range(from, from + pageSize - 1);
    if (error || !Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function vercelLoadCopyMetadata(supabase: SupabaseClient): Promise<Record<string, any>> {
  const { data } = await supabase
    .from('system_admin_configs')
    .select('config_key, config_value')
    .in('config_key', ['copy_metadata', 'book_copy_metadata']);
  const rows = Array.isArray(data) ? data : [];
  const legacy = rows.find((r: any) => r?.config_key === 'book_copy_metadata')?.config_value;
  const primary = rows.find((r: any) => r?.config_key === 'copy_metadata')?.config_value;
  return {
    ...(legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? legacy : {}),
    ...(primary && typeof primary === 'object' && !Array.isArray(primary) ? primary : {}),
  };
}

async function vercelSaveCopyMetadata(supabase: SupabaseClient, copyMeta: Record<string, any>): Promise<void> {
  const sanitized: Record<string, any> = {};
  for (const [k, v] of Object.entries(copyMeta || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'marc_tags' in v) {
      const { marc_tags: _ignored, ...rest } = v as Record<string, any>;
      sanitized[k] = rest;
    } else {
      sanitized[k] = v;
    }
  }
  await supabase.from('system_admin_configs').upsert(
    {
      config_key: 'copy_metadata',
      config_value: sanitized,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'config_key' }
  );
}

async function vercelResolvePrivilege(supabase: SupabaseClient, member: any, book?: any) {
  const [clsRes, matRes, privRes, colRes] = await Promise.all([
    supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true }),
    supabase.from('material_type_dm').select('*').order('code', { ascending: true }),
    supabase.from('checkout_privs').select('*').order('classification', { ascending: true }),
    supabase.from('collection_dm').select('*').order('code', { ascending: true }),
  ]);
  const classes = clsRes.data || [];
  const materials = matRes.data || [];
  const privs = privRes.data || [];
  const collections = colRes.data || [];
  const clsTrim = String(member?.class || '').trim();
  const matchedCls =
    (clsTrim ? classes.find((c: any) => String(c.description || '').trim() === clsTrim) : null) ||
    classes.find((c: any) => Number(c.code) === Number(member?.classification || 1)) ||
    classes[0];
  const clsCode = matchedCls ? Number(matchedCls.code) : Number(member?.classification || 1);
  const resolved = opacResolvePriv(clsCode, book || {}, privs, materials, collections);
  const matrix = privs
    .filter((p: any) => Number(p.classification) === clsCode)
    .map((p: any) => ({
      material_cd: Number(p.material_cd),
      classification: Number(p.classification),
      memberType: String(p.member_type || matchedCls?.description || clsTrim || '').trim(),
      resourceType: String(p.resource_type || '').trim(),
      checkoutLimit: Number(p.checkout_limit ?? 6),
      loanDays: Number(p.loan_days ?? 7),
      finePerDay: Number(p.fine_per_day ?? 1),
      renewalLimit: Number(p.renewal_limit ?? 3),
      maxReservations: Number(p.max_reservations ?? 3),
    }));
  const matchedPriv =
    matrix.find((p) => resolved.resourceType && p.resourceType === resolved.resourceType) ||
    matrix[0];
  return {
    classifyCode: clsCode,
    classifyDescription: clsTrim || String(matchedCls?.description || 'สมาชิกห้องสมุด'),
    materialCd: matchedPriv?.material_cd ?? 3,
    resourceType: resolved.resourceType,
    maxFines: Number(matchedCls?.max_fines ?? 100),
    checkoutLimit: matchedPriv?.checkoutLimit ?? 6,
    renewalLimit: resolved.renewalLimit,
    loanDays: resolved.loanDays,
    finePerDay: resolved.dailyFineRate,
    maxReservations: matchedPriv?.maxReservations ?? 3,
    matrix,
  };
}

const VERCEL_VALID_CONFIG_KEY_RE = /^[a-z0-9_]{1,64}$/;
const VERCEL_PRIVATE_CONFIG_KEYS = new Set([
  'admin_auth_secret',
  'admin_session_secret',
  'staff_profiles',
  'member_notifications_store',
  'member_profiles_audit',
]);
const VERCEL_ADMIN_SENSITIVE_CONFIG_KEYS = new Set([
  'system_users',
  'staff_groups',
  'member_fines',
  'return_cart_logs',
  'system_admin_full',
  'acq_procurement_data',
  'acq_cashflow_data',
  'member_damage_lost',
  'copy_metadata',
  'book_copy_metadata',
  'library_attendance_logs',
  'computer_usage_logs',
]);

function vercelIsValidConfigKey(key: string): boolean {
  if (typeof key !== 'string' || !VERCEL_VALID_CONFIG_KEY_RE.test(key)) return false;
  if (VERCEL_PRIVATE_CONFIG_KEYS.has(key)) return false;
  if (key.startsWith('admin_auth_') || key.includes('secret')) return false;
  return true;
}

function vercelRequiresAdminAuth(method: string, routePath: string): boolean {
  const m = method.toUpperCase();
  const p = routePath.replace(/\/+$/, '');
  if (p === '/api/members' || p.startsWith('/api/members/')) return true;
  if (p === '/api/fines' || p.startsWith('/api/fines/')) return true;
  if (p === '/api/reports/circulation-data') return true;
  if (p === '/api/return-cart' || p === '/api/transaction-types') return true;
  if (p === '/api/reservations' || p.startsWith('/api/reservations/')) return true;
  if (p.startsWith('/api/admin/')) return true;
  if (p === '/api/notifications/test-send' && m === 'POST') return true;
  if (p === '/api/notifications/daily-alerts' || p.startsWith('/api/notifications/daily-alerts/')) return true;
  if (p === '/api/line/rich-menu/deploy' && m === 'POST') return true;
  if (p === '/api/line/send-member' && m === 'POST') return true;
  if (p === '/api/line/bindings' && m === 'GET') return true;
  if (p === '/api/recommended-books' && m === 'POST') return true;
  if (p === '/api/categories' && m === 'POST') return true;
  if ((p === '/api/authority-control' || p === '/api/authority-control/sync') && m === 'POST') return true;
  if ((p === '/api/attendance' || p.startsWith('/api/attendance/')) && m !== 'GET') return true;
  if ((p === '/api/computer-usage' || p.startsWith('/api/computer-usage/')) && m !== 'GET') return true;
  if (
    p === '/api/mysql/init-schema' ||
    p === '/api/mysql/sync-system-admin' ||
    p === '/api/mysql/sync-projects' ||
    p === '/api/mysql/catalog/damaged-notes' ||
    p === '/api/mysql/marc21/sync'
  ) {
    return true;
  }
  if (p === '/api/books/auto-enrich-covers' && m === 'POST') return true;
  if (/^\/api\/books\/[^/]+\/search-cover$/i.test(p) && m === 'POST') return true;
  if (p.startsWith('/api/mysql/config/') && m !== 'GET') {
    if (p === '/api/mysql/config/student_checkout_confirmations') return false;
    return true;
  }
  return false;
}

async function handleVercelMembersProxy(req: any, res: any, supabase: SupabaseClient): Promise<void> {
  const method = String(req.method || 'GET').toUpperCase();
  const rawRouteParam = Array.isArray(req.query?.__route)
    ? req.query.__route[0]
    : req.query?.__route;
  const fallbackUrlPath = String(req.url || '').split('?')[0];
  const routePath = String(rawRouteParam || fallbackUrlPath || '')
    .split('?')[0]
    .replace(/\/+$/, '');

  // Enforce server-side Admin Bearer authentication for all protected routes
  if (vercelRequiresAdminAuth(method, routePath)) {
    const adminSession = verifyAdminBearerToken(req);
    if (!adminSession) {
      res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนดำเนินการ',
      });
      return;
    }
  }

  try {
    // 0a. GET /api/system/world-time
    if (routePath === '/api/system/world-time' && method === 'GET') {
      const now = new Date();
      res.status(200).json({
        success: true,
        epochMs: now.getTime(),
        iso: now.toISOString(),
        timezone: 'Asia/Bangkok',
        source: 'server-ntp',
      });
      return;
    }

    // 0b. GET /api/client-ip
    if (routePath === '/api/client-ip' && method === 'GET') {
      const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
      const ip = fwd || String(req.headers?.['x-real-ip'] || req.socket?.remoteAddress || '0.0.0.0');
      res.status(200).json({ success: true, ip });
      return;
    }

    // 0c. GET /api/usmarc-schema
    if (routePath === '/api/usmarc-schema' && method === 'GET') {
      res.status(200).json({
        success: true,
        tags: [
          { tag: '020', label: 'ISBN', subfields: ['a', 'c'] },
          { tag: '082', label: 'Dewey Decimal Call Number', subfields: ['a', 'b', '2'] },
          { tag: '100', label: 'Main Entry - Personal Name', subfields: ['a', 'd', 'e'] },
          { tag: '245', label: 'Title Statement', subfields: ['a', 'b', 'c'] },
          { tag: '250', label: 'Edition Statement', subfields: ['a'] },
          { tag: '260', label: 'Publication, Distribution', subfields: ['a', 'b', 'c'] },
          { tag: '300', label: 'Physical Description', subfields: ['a', 'b', 'c'] },
          { tag: '490', label: 'Series Statement', subfields: ['a', 'v'] },
          { tag: '520', label: 'Summary', subfields: ['a'] },
          { tag: '650', label: 'Subject Added Entry', subfields: ['a', 'x', 'y'] },
          { tag: '700', label: 'Added Entry - Personal Name', subfields: ['a', 'e'] },
          { tag: '856', label: 'Electronic Location and Access', subfields: ['u'] },
        ],
      });
      return;
    }

    // 0d. GET /api/biblio-statuses
    if (routePath === '/api/biblio-statuses' && method === 'GET') {
      const fallbackStatuses = [
        { code: 'in', description: 'อยู่บนชั้น', default_flg: 'Y' },
        { code: 'out', description: 'ถูกยืมออก', default_flg: 'N' },
        { code: 'crt', description: 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ', default_flg: 'N' },
        { code: 'hld', description: 'ถูกจอง', default_flg: 'N' },
        { code: 'lst', description: 'สูญหาย', default_flg: 'N' },
        { code: 'mnd', description: 'ชำรุด/ซ่อมแซม', default_flg: 'N' },
      ];
      const { data, error } = await supabase.from('biblio_status_dm').select('*').order('code', { ascending: true });
      const list = !error && Array.isArray(data) && data.length > 0 ? data : fallbackStatuses;
      res.status(200).json({ success: true, statuses: list });
      return;
    }

    // 0d-2. GET & POST /api/categories (consolidated to save Vercel function quota)
    if (routePath === '/api/categories') {
      if (method === 'GET') {
        let supaCategories: any[] = [];
        try {
          const { data, error } = await supabase.from('categories').select('*');
          if (!error && Array.isArray(data)) supaCategories = data;
        } catch {}
        const mergedMap = new Map<string, any>();
        const fallbackCategories = [
          { id: 'cat_1', name: 'วรรณกรรมเยาวชน', description: 'หนังสือและเรื่องสั้นสำหรับเด็กและเยาวชน' },
          { id: 'cat_2', name: 'นวนิยายแฟนตาซี', description: 'นิยายจินตนาการ เวทมนตร์ คาถา' },
          { id: 'cat_3', name: 'พัฒนาตนเอง', description: 'เทคนิคการคิด การจัดระเบียบชีวิต' },
        ];
        fallbackCategories.forEach((c) => mergedMap.set(c.name, c));
        supaCategories.forEach((c: any) => {
          if (c?.name) mergedMap.set(String(c.name), c);
        });
        const categories = Array.from(mergedMap.values()).sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || ''), 'th')
        );
        res.status(200).json({ success: true, categories });
        return;
      }
      if (method === 'POST') {
        const { name, description } = req.body || {};
        if (!name || !String(name).trim()) {
          res.status(400).json({ success: false, error: 'Name is required' });
          return;
        }
        const catId = `cat_${Date.now()}`;
        const data = {
          id: catId,
          name: String(name).trim(),
          description: String(description || '').trim(),
        };
        const { error } = await supabase.from('categories').upsert(data, { onConflict: 'name' });
        if (error) {
          res.status(500).json({ success: false, error: error.message });
          return;
        }
        res.status(201).json({ success: true, id: catId, category: data });
        return;
      }
    }

    // 0d-3. GET /api/publishers (consolidated to save Vercel function quota)
    if (routePath === '/api/publishers' && method === 'GET') {
      const pubSet = new Set<string>();
      const pageSize = 1000;
      try {
        for (let from = 0; from < 25000; from += pageSize) {
          const { data, error } = await supabase
            .from('books')
            .select('publisher')
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (error || !Array.isArray(data) || data.length === 0) break;
          for (const row of data) {
            const p = String((row as any)?.publisher || '').trim();
            if (p && p !== 'ไม่ระบุสำนักพิมพ์' && p !== '-') pubSet.add(p);
          }
          if (data.length < pageSize) break;
        }
      } catch {}
      const publishers = Array.from(pubSet).sort((a, b) => a.localeCompare(b, 'th'));
      res.status(200).json({ success: true, publishers });
      return;
    }

    // 0e. GET & POST /api/recommended-books
    if (routePath === '/api/recommended-books') {
      if (method === 'GET') {
        const { data } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'recommended_book_ids')
          .maybeSingle();
        const ids = Array.isArray(data?.config_value) ? data.config_value.map((x: any) => String(x)).filter(Boolean) : [];
        res.status(200).json({ success: true, bookIds: ids, ids });
        return;
      }
      if (method === 'POST') {
        const rawIds = Array.isArray(req.body?.bookIds) ? req.body.bookIds : Array.isArray(req.body?.ids) ? req.body.ids : [];
        const cleanIds = Array.from(new Set(rawIds.map((x: any) => String(x || '').trim()).filter(Boolean)));
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'recommended_book_ids', config_value: cleanIds, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, bookIds: cleanIds, ids: cleanIds });
        return;
      }
    }

    // 0f. GET /api/db/config/:configKey & GET/PUT /api/mysql/config/:configKey
    const cfgRouteMatch = routePath.match(/^\/api\/(?:db|mysql)\/config\/([^/]+)$/i);
    if (cfgRouteMatch) {
      const configKey = decodeURIComponent(cfgRouteMatch[1]).trim();
      if (!vercelIsValidConfigKey(configKey)) {
        res.status(400).json({ success: false, error: 'Invalid config key' });
        return;
      }
      if (method === 'GET') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        if (VERCEL_ADMIN_SENSITIVE_CONFIG_KEYS.has(configKey) && !verifyAdminBearerToken(req)) {
          res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนอ่านข้อมูลตั้งค่าส่วนนี้' });
          return;
        }
        const { data, error } = await supabase
          .from('system_admin_configs')
          .select('config_value, updated_at')
          .eq('config_key', configKey)
          .maybeSingle();
        if (!error && data && data.config_value !== undefined) {
          res.status(200).json({
            success: true,
            source: 'supabase',
            configured: true,
            updatedAt: data.updated_at || null,
            value: data.config_value,
          });
          return;
        }
        res.status(200).json({ success: false, source: 'none', configured: false, value: null });
        return;
      }
      if (method === 'PUT') {
        if (!req.body || !('value' in req.body)) {
          res.status(400).json({ success: false, error: 'Missing value in request body' });
          return;
        }
        const { error } = await supabase.from('system_admin_configs').upsert(
          { config_key: configKey, config_value: req.body.value, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
        res.status(error ? 500 : 200).json({
          success: !error,
          configured: false,
          synced: !error,
          supabaseSynced: !error,
          mysqlSynced: false,
        });
        return;
      }
    }

    // 0g. /api/mysql/* sync & OPAC telemetry routes
    if (routePath === '/api/mysql/status' && method === 'GET') {
      res.status(200).json({
        success: true,
        configured: false,
        connected: false,
        schemaReady: false,
        tableCount: 0,
        primaryDatabase: 'supabase',
        message: 'ระบบออนไลน์ใช้ฐานข้อมูล Supabase เป็นหลัก (ไม่ได้เชื่อมต่อ MySQL ภายนอก)',
      });
      return;
    }
    if (routePath === '/api/mysql/init-schema' && method === 'POST') {
      res.status(200).json({
        success: false,
        configured: false,
        primaryDatabase: 'supabase',
        message: 'ระบบออนไลน์บน Vercel ใช้ฐานข้อมูล Supabase เป็นหลัก ไม่จำเป็นต้องสร้างตาราง MySQL',
      });
      return;
    }
    if (routePath === '/api/mysql/sync-system-admin' && method === 'POST') {
      const { error } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'system_admin_full', config_value: req.body || {}, updated_at: new Date().toISOString() },
        { onConflict: 'config_key' }
      );
      res.status(error ? 500 : 200).json({ success: !error, configured: false, supabaseSynced: !error, syncedTables: [] });
      return;
    }
    if (routePath === '/api/mysql/sync-projects' && method === 'POST') {
      const { error } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'acq_project_management', config_value: req.body || {}, updated_at: new Date().toISOString() },
        { onConflict: 'config_key' }
      );
      res.status(error ? 500 : 200).json({
        success: !error,
        configured: false,
        supabaseSynced: !error,
        error: error?.message,
      });
      return;
    }
    if (routePath === '/api/mysql/opac/search-keyword' && method === 'POST') {
      const kw = String(req.body?.keyword || '').trim().slice(0, 160);
      if (kw) {
        const nowIso = new Date().toISOString();
        const { data: cfgRow } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'opac_search_keyword_logs')
          .maybeSingle();
        const existing = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
        const next = [{ keyword: kw, created_at: nowIso }, ...existing].slice(0, 1000);
        const [, cfgRes] = await Promise.all([
          supabase.from('opac_search_keyword_logs').insert({ keyword: kw, created_at: nowIso }).then((r) => r, () => null),
          supabase.from('system_admin_configs').upsert(
            { config_key: 'opac_search_keyword_logs', config_value: next, updated_at: nowIso },
            { onConflict: 'config_key' }
          ),
        ]);
        if (cfgRes?.error) {
          console.error('[POST /api/mysql/opac/search-keyword] upsert error:', cfgRes.error);
          res.status(500).json({ success: false, error: cfgRes.error.message });
          return;
        }
      }
      res.status(200).json({ success: true });
      return;
    }
    if (routePath === '/api/mysql/opac/bib-view' && method === 'POST') {
      const bookId = String(req.body?.bookId || req.body?.id || '').trim().slice(0, 128);
      if (bookId) {
        const nowIso = new Date().toISOString();
        const { data: cfgRow } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'opac_bib_view_counts')
          .maybeSingle();
        const map: Record<string, number> =
          cfgRow?.config_value && typeof cfgRow.config_value === 'object' && !Array.isArray(cfgRow.config_value)
            ? { ...(cfgRow.config_value as Record<string, number>) }
            : {};
        map[bookId] = Number(map[bookId] || 0) + 1;
        const [, cfgRes] = await Promise.all([
          supabase
            .from('opac_bib_view_counts')
            .upsert({ book_id: bookId, view_count: map[bookId], updated_at: nowIso }, { onConflict: 'book_id' })
            .then((r) => r, () => null),
          supabase.from('system_admin_configs').upsert(
            { config_key: 'opac_bib_view_counts', config_value: map, updated_at: nowIso },
            { onConflict: 'config_key' }
          ),
        ]);
        if (cfgRes?.error) {
          console.error('[POST /api/mysql/opac/bib-view] upsert error:', cfgRes.error);
          res.status(500).json({ success: false, error: cfgRes.error.message });
          return;
        }
      }
      res.status(200).json({ success: true });
      return;
    }
    if ((routePath === '/api/mysql/logs/usage' || routePath === '/api/mysql/logs/notification') && method === 'POST') {
      const cfgKey = routePath.endsWith('usage') ? 'system_usage_logs' : 'notification_delivery_logs';
      const nowIso = new Date().toISOString();
      const { data: cfgRow } = await supabase.from('system_admin_configs').select('config_value').eq('config_key', cfgKey).maybeSingle();
      const list = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
      const next = [{ ...(req.body || {}), created_at: nowIso }, ...list].slice(0, 500);
      const { error: logErr } = await supabase.from('system_admin_configs').upsert(
        { config_key: cfgKey, config_value: next, updated_at: nowIso },
        { onConflict: 'config_key' }
      );
      if (logErr) {
        console.error(`[POST ${routePath}] upsert error:`, logErr);
        res.status(500).json({ success: false, error: logErr.message });
        return;
      }
      res.status(200).json({ success: true });
      return;
    }
    if (routePath === '/api/mysql/catalog/damaged-notes' && method === 'PUT') {
      const { error: dmgErr } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'catalog_damaged_notes', config_value: req.body || {}, updated_at: new Date().toISOString() },
        { onConflict: 'config_key' }
      );
      if (dmgErr) {
        console.error('[PUT /api/mysql/catalog/damaged-notes] upsert error:', dmgErr);
        res.status(500).json({ success: false, error: dmgErr.message });
        return;
      }
      res.status(200).json({ success: true });
      return;
    }
    if (routePath === '/api/mysql/marc21/sync' && method === 'POST') {
      const rawRecords: any[] = Array.isArray(req.body?.records)
        ? req.body.records
        : Array.isArray(req.body)
          ? req.body
          : req.body?.record
            ? [req.body.record]
            : [];
      const nowIso = new Date().toISOString();
      let synced = 0;
      const errors: string[] = [];
      for (const rec of rawRecords) {
        if (!rec || typeof rec !== 'object') continue;
        const bookId = String(rec.book_id || rec.id || '').trim();
        if (!bookId) continue;
        const payload = {
          book_id: bookId,
          leader: String(rec.leader || '00000nam a2200000 a 4500'),
          control_001: String(rec.control_001 || bookId),
          control_005: String(rec.control_005 || nowIso.replace(/[-:T.Z]/g, '').slice(0, 14)),
          control_008: String(rec.control_008 || ''),
          tag_020_isbn: String(rec.tag_020_isbn || rec.isbn || ''),
          tag_082_ddc: String(rec.tag_082_ddc || rec.call_number || ''),
          tag_100_author: String(rec.tag_100_author || rec.author || ''),
          tag_245_title: String(rec.tag_245_title || rec.title || ''),
          tag_260_imprint: String(rec.tag_260_imprint || ''),
          tag_300_physical: String(rec.tag_300_physical || ''),
          tag_520_summary: String(rec.tag_520_summary || rec.description || ''),
          tag_650_subjects: String(rec.tag_650_subjects || rec.subjects || ''),
          marc_fields_json: Array.isArray(rec.marc_fields_json)
            ? rec.marc_fields_json
            : Array.isArray(rec.fields)
              ? rec.fields
              : [],
          updated_at: nowIso,
        };
        const { error: mErr } = await supabase
          .from('marc21_records')
          .upsert(payload, { onConflict: 'book_id' });
        if (mErr) errors.push(`${bookId}: ${mErr.message}`);
        else synced += 1;
      }
      res.status(errors.length > 0 && synced === 0 ? 500 : 200).json({
        success: errors.length === 0 || synced > 0,
        synced,
        supabaseSynced: synced > 0,
        mysqlSynced: false,
        errors: errors.length > 0 ? errors : undefined,
      });
      return;
    }

    // 0g-2. GET /api/supabase/status
    if (routePath === '/api/supabase/status' && method === 'GET') {
      const [bRes, cRes, custRes] = await Promise.all([
        supabase.from('books').select('*', { count: 'exact', head: true }),
        supabase.from('categories').select('*', { count: 'exact', head: true }),
        supabase.from('book_customizations').select('*', { count: 'exact', head: true }),
      ]);
      let rlsBlocked = false;
      let rlsMessage = '';
      const testId = `rls_ping_${Date.now()}`;
      const testPing = await supabase.from('books').insert([{ id: testId, title: 'test_ping' }]).select();
      if (testPing.error) {
        rlsBlocked = true;
        rlsMessage = testPing.error.message;
      } else {
        await supabase.from('books').delete().eq('id', testId);
      }
      res.status(200).json({
        success: true,
        connected: !bRes.error,
        booksCount: bRes.count ?? 0,
        categoriesCount: cRes.count ?? 0,
        customCount: custRes.count ?? 0,
        rlsBlocked,
        rlsMessage,
        serverMemoryCount: bRes.count ?? 0,
        source: 'ฐานข้อมูล Supabase (Supabase DB)',
      });
      return;
    }

    // 0g-3. POST /api/search-book-summary
    if (routePath === '/api/search-book-summary' && method === 'POST') {
      const { title, author = '', isbn = '', series = '' } = req.body || {};
      if (!title || !String(title).trim()) {
        res.status(400).json({ success: false, error: 'กรุณาระบุชื่อหนังสือเพื่อค้นหาเรื่องย่อ' });
        return;
      }
      const cleanTitle = String(title).split('/')[0].split('=')[0].replace(/[\/:]\s*$/, '').trim();
      const cleanIsbn = String(isbn || '').replace(/[^0-9X]/gi, '');
      const cleanAuthor = String(author || '').replace(/\.$/, '').trim();
      if (cleanIsbn === '9786160447848' || cleanTitle.includes('ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์')) {
        res.status(200).json({
          success: true,
          summary:
            'ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์ (ฉบับการ์ตูน) เบ็คเดินทางมาแวนคูเวอร์เพื่อส่งโดเรมีเรียนภาษาและศิลปะ พวกเขาได้เจอพี่บาร์ต และรับฟังเรื่องราวของคาราเด็กสาวชาวพื้นเมืองที่ถูกขโมยแร็กคูนไป ทั้งสองจึงอาสาช่วยตามหาแร็กคูนด้วยการแกะรอยคำใบ้ของคนร้าย แต่การผจญภัยในเมืองที่เต็มไปด้วยธรรมชาติอันงดงามอย่างแวนคูเวอร์กลับเต็มไปด้วยอุปสรรคนับไม่ถ้วน!',
          source: 'SE-ED / Naiin Book Metadata',
        });
        return;
      }
      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || '';
      if (apiKey) {
        const aiClient = new GoogleGenAI({ apiKey });
        const prompt = `ใช้เครื่องมือ Google Search ค้นหาข้อมูลภาพรวมเกี่ยวกับหนังสือเล่มนี้จากแหล่งข้อมูลต่างๆ เช่น ร้านหนังสือชั้นนำ (SE-ED, นายอินทร์, ศูนย์หนังสือจุฬาฯ), สำนักพิมพ์ หรือ Google:
ชื่อหนังสือ: "${cleanTitle}"
${cleanAuthor && cleanAuthor !== '-' ? `ผู้แต่ง: "${cleanAuthor}"` : ''}
${cleanIsbn ? `ISBN: "${cleanIsbn}"` : ''}
${series && series !== '-' ? `ชุดหนังสือ: "${series}"` : ''}

คำสั่งประมวลผล:
1. เรียบเรียงและสรุปเนื้อหาโดยสังเขป (Synopsis) ให้ถูกต้อง กระชับ สละสลวย สำหรับลงบันทึกในระเบียนบรรณานุกรมห้องสมุด MARC 21 Tag 520 (ความยาว 2-4 ประโยค)
2. ตอบเฉพาะเนื้อหาข้อความเรื่องย่อภาษาไทยเท่านั้น ไม่มีคำเกริ่นนำและไม่มีคำลงท้าย`;
        try {
          const aiRes = await aiClient.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
            config: { tools: [{ googleSearch: {} }] },
          });
          const txt = String(aiRes.text || '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
          if (txt.length > 20) {
            res.status(200).json({ success: true, summary: txt, source: 'Google Search & Gemini Grounding' });
            return;
          }
        } catch {
          try {
            const fbPrompt = `เขียนเรื่องย่อสังเขปภาษาไทย สำหรับหนังสือชื่อ "${cleanTitle}" ${cleanAuthor && cleanAuthor !== '-' ? `โดย ${cleanAuthor}` : ''} ความยาว 2-3 ประโยค ตอบเฉพาะข้อความเรื่องย่อเท่านั้น`;
            const fbRes = await aiClient.models.generateContent({
              model: 'gemini-2.5-flash-lite',
              contents: fbPrompt,
            });
            const fbTxt = String(fbRes.text || '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
            if (fbTxt.length > 15) {
              res.status(200).json({ success: true, summary: fbTxt, source: 'Gemini Flash Lite Summary' });
              return;
            }
          } catch {}
        }
      }
      res.status(200).json({
        success: true,
        summary: `หนังสือเรื่อง "${cleanTitle}" ${cleanAuthor && cleanAuthor !== '-' ? `ผลงานโดย ${cleanAuthor}` : ''} นำเสนอเนื้อหาสาระ ทัศนคติ และสารประโยชน์อันทรงคุณค่าแก่การอ่าน เหมาะสำหรับนักเรียน นักศึกษา และผู้สนใจทั่วไป`,
        source: 'Synthesized Bibliographic Summary',
      });
      return;
    }

    // 0g-4. Cover search & batch auto-enrichment routes on serverless
    const lookupCoverUrlServerless = async (titleRaw: string, isbnRaw = '', authorRaw = ''): Promise<string> => {
      const cleanIsbn = String(isbnRaw || '').replace(/[^0-9X]/gi, '');
      const cleanTitle = String(titleRaw || '').split('/')[0].split('=')[0].trim();
      const cleanAuthor = String(authorRaw || '').replace(/\.$/, '').trim();
      const queries: string[] = [];
      if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
      if (cleanTitle) {
        queries.push(`intitle:${cleanTitle}${cleanAuthor && cleanAuthor !== '-' ? ` inauthor:${cleanAuthor}` : ''}`);
        queries.push(cleanTitle);
      }
      for (const q of queries) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 4500);
          const r = await fetch(
            `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=3`,
            { signal: ctrl.signal }
          );
          clearTimeout(t);
          if (r.ok) {
            const j: any = await r.json();
            for (const item of j?.items || []) {
              const links = item?.volumeInfo?.imageLinks;
              const rawUrl = links?.large || links?.medium || links?.thumbnail || links?.smallThumbnail || '';
              if (rawUrl) return String(rawUrl).replace(/^http:/i, 'https:').replace('&edge=curl', '');
            }
          }
        } catch {}
      }
      if (cleanIsbn.length >= 10) {
        try {
          const olUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 3500);
          const headRes = await fetch(olUrl, { method: 'HEAD', signal: ctrl.signal });
          clearTimeout(t);
          if (headRes.ok) return olUrl;
        } catch {}
      }
      return '';
    };

    const bookSearchCoverMatch = routePath.match(/^\/api\/books\/([^/]+)\/search-cover$/i);
    if (bookSearchCoverMatch && method === 'POST') {
      const targetBookId = decodeURIComponent(bookSearchCoverMatch[1]).trim();
      const { data: bk } = await supabase.from('books').select('*').eq('id', targetBookId).maybeSingle();
      if (!bk) {
        res.status(404).json({ success: false, error: 'ไม่พบหนังสือที่ระบุ' });
        return;
      }
      const coverUrl = await lookupCoverUrlServerless(
        req.body?.title || bk.title,
        req.body?.isbn || bk.isbn,
        req.body?.author || bk.author
      );
      if (!coverUrl) {
        res.status(200).json({ success: false, coverUrl: '', message: 'ไม่พบรูปหน้าปกที่ตรงกัน' });
        return;
      }
      const nowIso = new Date().toISOString();
      const [bookUpdRes, custUpdRes] = await Promise.all([
        supabase.from('books').update({ cover_image: coverUrl, updated_at: nowIso }).eq('id', targetBookId),
        supabase.from('book_customizations').upsert({ id: targetBookId, cover_image: coverUrl, updated_at: nowIso }, { onConflict: 'id' }),
      ]);
      if (bookUpdRes.error) {
        res.status(500).json({
          success: false,
          error: `พบรูปหน้าปกแล้ว แต่บันทึกลงตาราง books ไม่สำเร็จ: ${bookUpdRes.error.message}`,
        });
        return;
      }
      vercelPatchOpacBooksCache(targetBookId, { cover_image: coverUrl, updated_at: nowIso });
      res.status(200).json({
        success: true,
        coverUrl,
        bookId: targetBookId,
        ...(custUpdRes.error ? { warning: `บันทึก book_customizations ไม่สำเร็จ: ${custUpdRes.error.message}` } : {}),
      });
      return;
    }

    if (routePath === '/api/books/auto-enrich-status' && method === 'GET') {
      const { data: cfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'cover_auto_enrich_status')
        .maybeSingle();
      const status = cfgRow?.config_value && typeof cfgRow.config_value === 'object'
        ? cfgRow.config_value
        : { isRunning: false, total: 0, processed: 0, updated: 0, failed: 0, lastRunAt: null };
      res.status(200).json({ success: true, ...status });
      return;
    }

    if (routePath === '/api/books/auto-enrich-covers' && method === 'POST') {
      const maxBatch = Math.min(Math.max(Number(req.body?.limit || 10), 1), 20);
      const rawExclude = Array.isArray(req.body?.excludeIds) ? req.body.excludeIds : [];
      const excludeSet = new Set<string>(
        rawExclude
          .slice(0, 5000)
          .map((id: any) => String(id || '').trim())
          .filter(Boolean)
      );

      const { data: missingBooks, error: queryErr } = await supabase
        .from('books')
        .select('id, title, author, isbn, cover_image')
        .or('cover_image.is.null,cover_image.eq.')
        .order('id', { ascending: true })
        .limit(Math.min(5000, excludeSet.size + maxBatch + 50));

      if (queryErr) {
        res.status(500).json({
          success: false,
          error: `ไม่สามารถดึงรายการหนังสือที่ยังไม่มีภาพหน้าปกได้: ${queryErr.message}`,
        });
        return;
      }

      const unattempted = (Array.isArray(missingBooks) ? missingBooks : []).filter(
        (bk: any) => !excludeSet.has(String(bk.id || '').trim())
      );
      const targets = unattempted.slice(0, maxBatch);
      const remaining = Math.max(0, unattempted.length - targets.length);

      let updated = 0;
      let failed = 0;
      const warnings: string[] = [];
      const attemptedIds: string[] = [];
      const nowIso = new Date().toISOString();

      for (const bk of targets) {
        attemptedIds.push(String(bk.id));
        const url = await lookupCoverUrlServerless(bk.title, bk.isbn, bk.author);
        if (url) {
          const [bookUpdRes, custUpdRes] = await Promise.all([
            supabase.from('books').update({ cover_image: url, updated_at: nowIso }).eq('id', bk.id),
            supabase.from('book_customizations').upsert({ id: bk.id, cover_image: url, updated_at: nowIso }, { onConflict: 'id' }),
          ]);
          if (bookUpdRes.error) {
            failed += 1;
            warnings.push(`บันทึกปกหนังสือ ${bk.id} ไม่สำเร็จ: ${bookUpdRes.error.message}`);
          } else {
            if (custUpdRes.error) {
              warnings.push(`บันทึก custom ปก ${bk.id} ไม่สำเร็จ: ${custUpdRes.error.message}`);
            }
            vercelPatchOpacBooksCache(bk.id, { cover_image: url, updated_at: nowIso });
            updated += 1;
          }
        } else {
          failed += 1;
        }
      }

      const statusPayload = {
        isRunning: false,
        total: targets.length,
        processed: targets.length,
        updated,
        failed,
        remaining,
        hasMore: remaining > 0 && targets.length > 0,
        lastRunAt: nowIso,
      };
      const { error: statusUpdErr } = await supabase.from('system_admin_configs').upsert(
        { config_key: 'cover_auto_enrich_status', config_value: statusPayload, updated_at: nowIso },
        { onConflict: 'config_key' }
      );
      if (statusUpdErr) {
        warnings.push(`บันทึกสถานะการดึงปกไม่สำเร็จ: ${statusUpdErr.message}`);
      }

      res.status(200).json({
        success: true,
        serverlessBatch: true,
        message: `ดึงรูปหน้าปกอัตโนมัติสำเร็จ ${updated}/${targets.length} รายการ${remaining > 0 ? ` (คงเหลืออีก ${remaining} รายการ)` : ''}`,
        attemptedIds,
        ...statusPayload,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
      return;
    }

    // 0g-5. Acquisition proof storage routes (/api/acquisition/proofs/*)
    const assertProofOperatorRequest = (): boolean => {
      const xRequestedWith = String(req.headers?.['x-requested-with'] || '');
      const operatorHeader = String(req.headers?.['x-acquisition-operator'] || '').trim();
      const authHeader = String(req.headers?.authorization || '').trim();
      if (authHeader.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (verifyTokenString(token)) return true;
      }
      const host = String(req.headers?.host || '').toLowerCase();
      const origin = String(req.headers?.origin || '');
      if (origin && host) {
        try {
          if (new URL(origin).host.toLowerCase() !== host) return false;
        } catch {
          return false;
        }
      }
      return xRequestedWith === 'XMLHttpRequest' && operatorHeader.length > 0;
    };

    if (routePath === '/api/acquisition/proofs/upload' && method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      if (!assertProofOperatorRequest()) {
        res.status(403).json({ success: false, error: 'Unauthorized proof upload request' });
        return;
      }
      const kind = req.body?.kind === 'receipt' ? 'receipt' : req.body?.kind === 'slip' ? 'slip' : null;
      const operatorName = String(req.body?.operatorName || req.headers?.['x-acquisition-operator'] || '').trim();
      const fileName = String(req.body?.fileName || '').trim();
      const mimeType = String(req.body?.mimeType || '').trim();
      const dataBase64 = String(req.body?.dataBase64 || '').trim();
      if (!kind || !operatorName || !mimeType || !dataBase64) {
        res.status(400).json({ success: false, error: 'Missing required proof upload fields' });
        return;
      }
      const result = await uploadProofObject({ kind, operatorName, fileName, mimeType, dataBase64 });
      if (!result.ok) {
        res.status(400).json({ success: false, error: result.error || 'Proof upload rejected' });
        return;
      }
      res.status(200).json({
        success: true,
        path: result.path,
        mimeType: result.mimeType,
        fileName: result.fileName,
        sizeBytes: result.sizeBytes,
        storageBackend: result.storageBackend,
      });
      return;
    }

    if (routePath === '/api/acquisition/proofs/signed-url' && method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      if (!assertProofOperatorRequest()) {
        res.status(403).json({ success: false, error: 'Unauthorized signed URL request' });
        return;
      }
      const storagePath = String(req.body?.path || '').trim();
      const expiresIn = Number(req.body?.expiresIn || 60);
      if (!isValidProofStoragePath(storagePath)) {
        res.status(400).json({ success: false, error: 'Invalid proof storage path' });
        return;
      }
      const signed = await createSignedProofAccessUrl(storagePath, expiresIn);
      if (!signed.ok || !signed.signedUrl) {
        res.status(404).json({ success: false, error: signed.error || 'Unable to generate signed URL' });
        return;
      }
      res.status(200).json({
        success: true,
        signedUrl: signed.signedUrl,
        expiresIn: signed.expiresIn,
        expiresAt: signed.expiresAt,
        source: signed.source,
      });
      return;
    }

    if (routePath === '/api/acquisition/proofs/object' && method === 'GET') {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const token = String(req.query?.token || '').trim();
      const verified = verifyHmacSignedProofToken(token);
      if (!verified.valid || !verified.path) {
        res.status(verified.expired ? 410 : 403).json({
          success: false,
          error: verified.expired ? 'Signed URL has expired' : 'Invalid or tampered signed URL',
        });
        return;
      }
      const obj = await fetchProofObjectBytes(verified.path);
      if (!obj.found || !obj.buffer) {
        res.status(404).json({ success: false, error: 'Proof file not found' });
        return;
      }
      res.setHeader('Content-Type', obj.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(obj.fileName || 'proof')}"`);
      res.status(200).send(obj.buffer);
      return;
    }

    // 0h. GET /api/scan-history
    if (routePath === '/api/scan-history' && method === 'GET') {
      const { data } = await supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(100);
      res.status(200).json({ success: true, history: data || [], scans: data || [] });
      return;
    }

    // 0i. GET /api/books/:bookId/history
    const bookHistMatch = routePath.match(/^\/api\/books\/([^/]+)\/history$/i);
    if (bookHistMatch && method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const targetBookId = decodeURIComponent(bookHistMatch[1]).trim();
      const extraCopyIds = String(req.query?.copyIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const idCandidates = Array.from(new Set([targetBookId, ...extraCopyIds].filter(Boolean)));
      const { data: matchedBooks } = await supabase
        .from('books')
        .select('*')
        .in('id', idCandidates);
      const copyIdBookMap = new Map<number, any>();
      for (const mb of matchedBooks || []) {
        const { copyid } = opacResolveBookIds(mb);
        if (copyid > 0 && !copyIdBookMap.has(copyid)) copyIdBookMap.set(copyid, mb);
      }
      for (const rawId of extraCopyIds) {
        const num = parseInt(rawId.replace(/\D/g, ''), 10);
        if (num > 0 && !copyIdBookMap.has(num)) {
          copyIdBookMap.set(num, (matchedBooks || [])[0] || { id: targetBookId, accession_no: opacFormatAcc(rawId) });
        }
      }
      const copyIds = Array.from(copyIdBookMap.keys());
      if (copyIds.length === 0) {
        res.status(200).json({ success: true, history: [] });
        return;
      }
      const [{ data: hist, error: histErr }, { data: members }, { data: statuses }] = await Promise.all([
        supabase
          .from('biblio_status_hist')
          .select('*')
          .in('copyid', copyIds)
          .neq('status_cd', 'hld')
          .order('status_begin_dt', { ascending: false })
          .limit(200),
        supabase.from('member').select('mbrid, pre_name, first_name, last_name, barcode_nmbr'),
        supabase.from('biblio_status_dm').select('code, description'),
      ]);
      if (histErr) {
        res.status(500).json({ success: false, error: histErr.message });
        return;
      }
      const memMap = new Map<number, any>();
      for (const m of members || []) memMap.set(Number(m.mbrid), m);
      const stMap = new Map<string, string>();
      for (const st of statuses || []) stMap.set(String(st.code || '').toLowerCase(), String(st.description || ''));
      const enriched = (hist || [])
        .filter((h: any) => String(h.status_cd || '').trim().toLowerCase() !== 'hld')
        .map((h: any) => {
          const matchedCopy = copyIdBookMap.get(Number(h.copyid));
          const mbridNum = Number(h.mbrid || 0);
          const m = mbridNum > 0 ? memMap.get(mbridNum) : null;
          const cd = String(h.status_cd || '').trim().toLowerCase();
          const newStatus = cd === 'rnw' ? 'ยืมต่อ' : stMap.get(cd) || cd;
          const showDue = cd === 'out' || cd === 'rnw';
          const memberName = m
            ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name || ''} ${m.last_name || ''}`.trim()
            : '';
          return {
            ...h,
            bibid: Number(h.bibid || 0),
            copyid: Number(h.copyid || 0),
            book_id: matchedCopy?.id || targetBookId,
            barcode:
              opacFormatAcc(matchedCopy?.accession_no || matchedCopy?.barcode) ||
              String(h.copyid).padStart(10, '0'),
            status_cd: cd,
            new_status: newStatus,
            status_description: newStatus,
            mbrid: mbridNum,
            member_name: memberName,
            member_barcode: m?.barcode_nmbr || '',
            due_back_dt: showDue ? h.due_back_dt || null : null,
            renewal_count: Number(h.renewal_count || 0),
          };
        });
      res.status(200).json({ success: true, history: enriched });
      return;
    }

    // 0j. GET/POST/DELETE /api/attendance
    if (routePath === '/api/attendance' || routePath.startsWith('/api/attendance/')) {
      const { data: cfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'library_attendance_logs')
        .maybeSingle();
      const existing: any[] = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
      if (method === 'GET' && routePath === '/api/attendance') {
        res.status(200).json({ success: true, logs: existing });
        return;
      }
      if (method === 'POST' && routePath === '/api/attendance') {
        const rawCode = String(req.body?.barcode || req.body?.query || '').trim();
        if (!rawCode) {
          res.status(400).json({ success: false, error: 'กรุณาระบุเลขประจำตัวนักเรียนหรือสแกนบัตรสมาชิก' });
          return;
        }
        const memRows = await vercelFetchAllRows(supabase, 'member');
        const q = rawCode.toLowerCase();
        const matched =
          memRows.find(
            (m: any) =>
              String(m.barcode_nmbr || '').toLowerCase() === q ||
              String(m.mbrid || '') === rawCode ||
              String(m.username || '').toLowerCase() === q
          ) || memRows.find((m: any) => `${m.first_name || ''} ${m.last_name || ''}`.toLowerCase().includes(q));
        const nowIso = new Date().toISOString();
        const entry = {
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          mbrid: Number(matched?.mbrid || 0),
          barcode: String(matched?.barcode_nmbr || rawCode),
          memberName: matched
            ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
            : `ผู้เข้าใช้บริการ (${rawCode})`,
          degree: String(matched?.degree || matched?.academy || matched?.workplace || 'บุคคลทั่วไป/นักเรียน'),
          memberClass: String(matched?.class || (matched ? 'สมาชิกห้องสมุด' : 'บุคคลภายนอก')),
          imageUrl: String(matched?.image_url || ''),
          purpose: String(req.body?.purpose || 'เข้าใช้บริการห้องสมุด'),
          checkedInAt: nowIso,
        };
        const updated = [entry, ...existing].slice(0, 1500);
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'library_attendance_logs', config_value: updated, updated_at: nowIso },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, entry, logs: updated, matchedMember: Boolean(matched) });
        return;
      }
      const attDelMatch = routePath.match(/^\/api\/attendance\/([^/]+)$/);
      if (method === 'DELETE' && attDelMatch) {
        const targetId = decodeURIComponent(attDelMatch[1]);
        const updated = existing.filter((x: any) => x.id !== targetId);
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'library_attendance_logs', config_value: updated, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, logs: updated });
        return;
      }
    }

    // 0k. GET/POST /api/computer-usage & POST /api/computer-usage/:id/checkout
    if (routePath === '/api/computer-usage' || routePath.startsWith('/api/computer-usage/')) {
      const { data: cfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'computer_usage_logs')
        .maybeSingle();
      const existing: any[] = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
      if (method === 'GET' && routePath === '/api/computer-usage') {
        res.status(200).json({ success: true, logs: existing });
        return;
      }
      if (method === 'POST' && routePath === '/api/computer-usage') {
        const rawCode = String(req.body?.barcode || req.body?.memberName || '').trim();
        const rawMbrid = req.body?.mbrid ? Number(req.body.mbrid) : 0;
        const rawMemberName = String(req.body?.memberName || '').trim();
        const rawDegree = String(req.body?.degree || '').trim();
        const userType = req.body?.userType === 'staff' ? 'staff' : 'student';
        const durationMinutes = Number(req.body?.durationMinutes || 30) || 30;
        const clientDeviceId = String(req.body?.clientDeviceId || '').trim();
        const stationId = String(req.body?.stationId || 'PC-01').trim();
        const purpose = String(req.body?.purpose || 'สืบค้นข้อมูล / ทำรายงาน').trim();
        if (!rawCode && !rawMemberName) {
          res.status(400).json({ success: false, error: 'กรุณาระบุรหัสสมาชิกหรือชื่อผู้ใช้บริการ' });
          return;
        }
        if (existing.some((x: any) => x.stationId === stationId && x.status === 'active')) {
          res.status(400).json({ success: false, error: `เครื่อง ${stationId} กำลังถูกใช้งานอยู่ กรุณาเลือกเครื่องที่ว่าง` });
          return;
        }
        const memRows = await vercelFetchAllRows(supabase, 'member');
        const q = rawCode.toLowerCase();
        const matched = memRows.find(
          (m: any) =>
            (rawMbrid > 0 && Number(m.mbrid) === rawMbrid) ||
            String(m.barcode_nmbr || '').toLowerCase() === q ||
            String(m.mbrid || '') === rawCode ||
            String(m.username || '').toLowerCase() === q
        );
        const nowIso = new Date().toISOString();
        const entry = {
          id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          stationId,
          mbrid: Number(matched?.mbrid || rawMbrid || 0),
          barcode: String(matched?.barcode_nmbr || rawCode),
          memberName: matched
            ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
            : rawMemberName || rawCode,
          degree: String(matched?.degree || matched?.academy || rawDegree || (userType === 'staff' ? 'บุคลากร' : 'นักเรียน/นักศึกษา')),
          purpose,
          startedAt: nowIso,
          endedAt: null,
          status: 'active',
          userType,
          durationMinutes,
          ...(clientDeviceId ? { clientDeviceId } : {}),
        };
        const updated = [entry, ...existing].slice(0, 1000);
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'computer_usage_logs', config_value: updated, updated_at: nowIso },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, entry, logs: updated });
        return;
      }
      const pcOutMatch = routePath.match(/^\/api\/computer-usage\/([^/]+)\/checkout$/);
      if (method === 'POST' && pcOutMatch) {
        const targetId = decodeURIComponent(pcOutMatch[1]);
        const reqDeviceId = String(req.body?.clientDeviceId || '').trim();
        const target = existing.find((x: any) => x.id === targetId);
        if (target?.clientDeviceId && reqDeviceId !== target.clientDeviceId) {
          res.status(403).json({
            success: false,
            error: 'ไม่สามารถกดเลิกใช้งาน / คืนเครื่องของผู้ใช้งานจากเครื่องอื่นได้',
          });
          return;
        }
        const nowIso = new Date().toISOString();
        const updated = existing.map((x: any) => (x.id === targetId ? { ...x, status: 'completed', endedAt: nowIso } : x));
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'computer_usage_logs', config_value: updated, updated_at: nowIso },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, logs: updated });
        return;
      }
    }

    // 0l. GET/POST /api/authority-control & /api/authority-control/sync
    if (routePath === '/api/authority-control' || routePath === '/api/authority-control/sync') {
      const { data: cfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'authority_control_records')
        .maybeSingle();
      const records: any[] = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
      if (method === 'GET') {
        res.status(200).json({ success: true, records, items: records });
        return;
      }
      if (method === 'POST' && routePath === '/api/authority-control/sync') {
        const booksRaw = await opacFetchPagedBooks(supabase, 'id, author, subject, publisher');
        const map = new Map<string, any>();
        for (const r of records) if (r?.term) map.set(`${r.type || 'author'}:${String(r.term).toLowerCase()}`, r);
        for (const b of booksRaw) {
          const auth = String(b.author || '').trim();
          if (auth && auth !== 'ไม่ระบุผู้แต่ง' && auth !== '-') {
            const k = `author:${auth.toLowerCase()}`;
            const cur = map.get(k) || { id: `auth_${map.size + 1}`, type: 'author', term: auth, usageCount: 0 };
            cur.usageCount = Number(cur.usageCount || 0) + 1;
            map.set(k, cur);
          }
        }
        const nextList = Array.from(map.values()).slice(0, 2000);
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'authority_control_records', config_value: nextList, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, records: nextList, syncedCount: nextList.length });
        return;
      }
      if (method === 'POST') {
        const item = { id: `auth_${Date.now()}`, ...(req.body || {}), updated_at: new Date().toISOString() };
        const nextList = [item, ...records.filter((r: any) => r.id !== item.id)].slice(0, 2000);
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'authority_control_records', config_value: nextList, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
        res.status(200).json({ success: true, record: item, records: nextList });
        return;
      }
    }

    // 0m. /api/fines/* endpoints (Full Vercel parity with server.ts)
    if (routePath === '/api/fines' || routePath.startsWith('/api/fines/')) {
      // GET /api/fines/lookup-book-cover
      if (routePath === '/api/fines/lookup-book-cover' && method === 'GET') {
        const qCode = String(req.query?.barcode || req.query?.title || '').trim();
        let cover = '';
        if (qCode) {
          const booksRaw = await opacFetchPagedBooks(supabase, 'id, title, accession_no, barcode, cover_image');
          const lower = qCode.toLowerCase();
          const matched = booksRaw.find(
            (b) =>
              String(b.accession_no || '').toLowerCase() === lower ||
              String(b.barcode || '').toLowerCase() === lower ||
              String(b.title || '').toLowerCase().includes(lower)
          );
          cover = String(matched?.cover_image || '');
        }
        res.status(200).json({ success: true, cover_image: cover });
        return;
      }

      // GET /api/fines/outstanding-summary
      if (routePath === '/api/fines/outstanding-summary' && method === 'GET') {
        const [accRows, memRows, clsRes, booksRaw, cfgRes, privRes, matRes, colRes] = await Promise.all([
          vercelFetchAllRows(supabase, 'member_account'),
          vercelFetchAllRows(supabase, 'member'),
          supabase.from('mbr_classify_dm').select('code, description'),
          opacFetchPagedBooks(supabase, OPAC_BOOKS_LITE_SELECT),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['copy_metadata', 'biblio_statuses', 'holidays', 'library_settings']),
          supabase.from('checkout_privs').select('*'),
          supabase.from('material_type_dm').select('code, description'),
          supabase.from('collection_dm').select('*'),
        ]);
        const clsMap = new Map<number, string>();
        for (const c of clsRes.data || []) clsMap.set(Number(c.code), String(c.description || '').trim());
        const memMap = new Map<number, any>();
        const memByBarcode = new Map<string, any>();
        for (const m of memRows) {
          memMap.set(Number(m.mbrid), m);
          const bar = String(m.barcode_nmbr || '').trim().toLowerCase();
          if (bar) memByBarcode.set(bar, m);
        }
        const cfgMap: Record<string, any> = {};
        for (const r of cfgRes.data || []) cfgMap[String(r.config_key)] = r.config_value;
        const copyMeta = cfgMap.copy_metadata && typeof cfgMap.copy_metadata === 'object' ? cfgMap.copy_metadata : {};
        const biblioStatuses = Array.isArray(cfgMap.biblio_statuses) ? cfgMap.biblio_statuses : [];
        const libCalendar = await opacFetchLibraryCalendar(supabase, {
          holidaysConfig: Array.isArray(cfgMap.holidays) ? cfgMap.holidays : [],
          adminLibSettings: cfgMap.library_settings || null,
        });

        const balMap = new Map<number, { balance: number; lastChargeDt: string; lastDesc: string }>();
        for (const r of accRows) {
          const mid = Number(r.mbrid || 0);
          if (!mid) continue;
          const cur = balMap.get(mid) || { balance: 0, lastChargeDt: '', lastDesc: '' };
          const amt = Number(r.amount || 0);
          cur.balance = Number((cur.balance + amt).toFixed(2));
          if (amt > 0 && (!cur.lastChargeDt || String(r.create_dt || '') > cur.lastChargeDt)) {
            cur.lastChargeDt = String(r.create_dt || '');
            cur.lastDesc = String(r.description || '').trim();
          }
          balMap.set(mid, cur);
        }
        const outstandingMembers: any[] = [];
        for (const [mid, stat] of balMap.entries()) {
          if (stat.balance <= 0.009) continue;
          const m = memMap.get(mid);
          const fullName = m ? `${String(m.first_name || '').trim()} ${String(m.last_name || '').trim()}`.trim() : `สมาชิก #${mid}`;
          const cls = String(m?.class || '').trim() || clsMap.get(Number(m?.classification || 0)) || '';
          const deg = String(m?.degree || '').trim();
          const department = Array.from(new Set([cls, deg].filter((p) => p && p !== '-' && p !== 'ไม่ระบุ'))).join(', ') || '-';
          outstandingMembers.push({
            mbrid: mid,
            barcode_nmbr: String(m?.barcode_nmbr || mid),
            member_name: fullName,
            department,
            outstanding_amount: stat.balance,
            last_charge_dt: stat.lastChargeDt,
            last_description: stat.lastDesc || 'ค่าปรับค้างชำระ',
          });
        }
        outstandingMembers.sort((a, b) => b.outstanding_amount - a.outstanding_amount);

        const todayYmd = opacBangkokTodayYmd();
        const overdueBooks: any[] = [];
        for (const rawBk of booksRaw || []) {
          const fmtAcc = opacFormatAcc(rawBk.accession_no);
          const meta =
            (rawBk.id ? copyMeta[String(rawBk.id)] : null) ||
            (fmtAcc ? copyMeta[`acc_${fmtAcc}`] : null) ||
            {};
          const b = { ...rawBk, ...meta };
          if (!opacIsCheckedOut(b.status, biblioStatuses)) continue;
          const dueStr = opacNormalizeYmd(b.due_date) || '';
          if (!dueStr || todayYmd <= dueStr) continue;
          const overdueDays = opacCountOverdueFineDays(dueStr, todayYmd, libCalendar, b.library_branch);
          if (overdueDays <= 0) continue;
          const rawBid = String(b.borrower_id || '').trim();
          const matchedMem =
            (/^\d+$/.test(rawBid) ? memMap.get(Number(rawBid)) : undefined) ||
            (rawBid ? memByBarcode.get(rawBid.toLowerCase()) : undefined);
          const priv = opacResolvePriv(
            Number(matchedMem?.classification || 1),
            b,
            privRes.data || [],
            matRes.data || [],
            colRes.data || []
          );
          const dailyRate = priv.dailyFineRate;
          const estimatedFine = Number((overdueDays * dailyRate).toFixed(2));
          overdueBooks.push({
            book_id: b.id,
            barcode: opacFormatAcc(b.accession_no) || b.accession_no || b.barcode || '-',
            title: b.title || '-',
            borrower_name: b.borrower_name || (matchedMem ? `${matchedMem.first_name || ''} ${matchedMem.last_name || ''}`.trim() : '-'),
            borrower_id: rawBid,
            due_date: dueStr,
            overdue_days: overdueDays,
            daily_fine_rate: dailyRate,
            estimated_fine: estimatedFine,
          });
        }
        overdueBooks.sort((a, b) => b.estimated_fine - a.estimated_fine);

        const totalOutstandingAccount = Number(outstandingMembers.reduce((s, r) => s + r.outstanding_amount, 0).toFixed(2));
        const totalOverdueEstimated = Number(overdueBooks.reduce((s, b) => s + b.estimated_fine, 0).toFixed(2));
        res.status(200).json({
          success: true,
          totalOutstanding: totalOutstandingAccount,
          totalOutstandingAccount,
          count: outstandingMembers.length,
          outstandingMemberCount: outstandingMembers.length,
          members: outstandingMembers,
          outstandingMembers,
          overdueBooks,
          overdueBookCount: overdueBooks.length,
          totalOverdueEstimated,
          grandTotalPending: Number((totalOutstandingAccount + totalOverdueEstimated).toFixed(2)),
        });
        return;
      }

      // GET /api/fines/member-account-payments
      if (routePath === '/api/fines/member-account-payments' && method === 'GET') {
        const [accRows, memRows, classifyRes, cfgRowsRes] = await Promise.all([
          vercelFetchAllRows(supabase, 'member_account'),
          vercelFetchAllRows(supabase, 'member', 'mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree, classification'),
          supabase.from('mbr_classify_dm').select('code, description'),
          supabase
            .from('system_admin_configs')
            .select('config_key, config_value')
            .in('config_key', ['acq_cashflow_data', 'acq_billing_pos_data']),
        ]);
        const cfgMap: Record<string, any> = {};
        for (const row of cfgRowsRes.data || []) cfgMap[String(row.config_key)] = row.config_value;

        const normalized = buildNormalizedMemberAccountPaymentEntries({
          accRows,
          memberRows: memRows,
          classifyRows: classifyRes.data || [],
          posConfig: cfgMap.acq_billing_pos_data || null,
          cashflowConfig: cfgMap.acq_cashflow_data || null,
        });
        res.status(200).json({ success: true, ...normalized, payments: normalized.paymentRecords });
        return;
      }

      // POST /api/fines/sync-billing-notices
      if (routePath === '/api/fines/sync-billing-notices' && method === 'POST') {
        const result = await reconcileAllBillingNoticesWithMemberAccounts(
          supabase,
          req.body?.operatorName || req.body?.operator_name
        );
        res.status(200).json({ success: true, ...result });
        return;
      }

      // POST /api/fines/cascade-delete
      if (routePath === '/api/fines/cascade-delete' && method === 'POST') {
        const targetType = String(req.body?.targetType || '').trim();
        const targetId = String(req.body?.targetId || '').trim();
        if (!['cashflow', 'receipt', 'void_receipt', 'notice'].includes(targetType) || !targetId) {
          res.status(400).json({ success: false, error: 'ข้อมูลรายการที่ต้องการลบไม่ครบถ้วน' });
          return;
        }
        const result = await cascadeDeleteFinanceRecord({
          supabase,
          targetType: targetType as any,
          targetId,
          reason: req.body?.reason,
          approvedBy: req.body?.approvedBy,
          operatorName: req.body?.operatorName || req.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด',
        });
        res.status(200).json(result);
        return;
      }

      // POST /api/fines/waive-notice
      if (routePath === '/api/fines/waive-notice' && method === 'POST') {
        const noticeId = String(req.body?.noticeId || '').trim();
        const waiveAmount = Number(req.body?.waiveAmount || 0);
        const reason = String(req.body?.reason || '').trim();
        const approvedBy = String(req.body?.approvedBy || req.body?.operatorName || 'เจ้าหน้าที่ห้องสมุด').trim();
        if (!noticeId || Number.isNaN(waiveAmount) || waiveAmount <= 0) {
          res.status(400).json({ success: false, error: 'กรุณาระบุใบแจ้งหนี้และจำนวนเงินลดหย่อนที่มากกว่า 0' });
          return;
        }
        const result = await waiveBillingNoticeWithSync({
          supabase,
          noticeId,
          waiveAmount,
          reason,
          approvedBy,
          operatorName: String(req.body?.operatorName || approvedBy),
        });
        res.status(result.success ? 200 : 400).json(result);
        return;
      }

      // POST /api/fines/sync-update
      if (routePath === '/api/fines/sync-update' && method === 'POST') {
        const targetType = String(req.body?.targetType || '').trim();
        const payload = req.body?.payload;
        if (!['receipt', 'cashflow', 'notice'].includes(targetType) || !payload || !payload.id) {
          res.status(400).json({ success: false, error: 'ข้อมูลรายการที่ต้องการแก้ไขไม่ครบถ้วน' });
          return;
        }
        const result = await updateFinanceRecordWithSync({
          supabase,
          targetType: targetType as 'receipt' | 'cashflow' | 'notice',
          payload,
          operatorName: String(req.body?.operatorName || 'เจ้าหน้าที่ห้องสมุด'),
        });
        res.status(result.success ? 200 : 400).json(result);
        return;
      }

      // GET /api/fines/member-billing-candidates (full Express parity)
      if (routePath === '/api/fines/member-billing-candidates' && method === 'GET') {
        const [memRows, accRows, booksRaw, copyMeta, statusRes, txTypeRes, clsRes, libCal] = await Promise.all([
          vercelFetchAllRows(supabase, 'member'),
          vercelFetchAllRows(supabase, 'member_account'),
          opacFetchPagedBooks(supabase, 'id, title, author, isbn, publisher, publication_year, price, cover_image, status, accession_no, barcode, library_branch'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
          supabase.from('transaction_type_dm').select('code, description'),
          supabase.from('mbr_classify_dm').select('code, description'),
          opacFetchLibraryCalendar(supabase),
        ]);
        const statuses = statusRes.data || [];
        const txDescMap = new Map<string, string>();
        for (const t of txTypeRes.data || []) {
          txDescMap.set(String(t.code || '').trim().toLowerCase(), String(t.description || '').trim());
        }
        const clsMap = new Map<number, string>();
        for (const c of clsRes.data || []) {
          clsMap.set(Number(c.code), String(c.description || '').trim());
        }
        const todayYmd = opacBangkokTodayYmd();

        const accStats = new Map<
          number,
          {
            balance: number;
            chargeCount: number;
            latestChargeDt: string;
            latestChargeDesc: string;
            latestChargeTypeDesc: string;
            hasLost: boolean;
            hasDamaged: boolean;
            hasOverdue: boolean;
          }
        >();
        const accRowsByMbrid = new Map<number, any[]>();
        for (const r of accRows || []) {
          const mid = Number(r.mbrid || 0);
          if (!mid) continue;
          if (!accRowsByMbrid.has(mid)) accRowsByMbrid.set(mid, []);
          accRowsByMbrid.get(mid)!.push(r);
          const cur = accStats.get(mid) || {
            balance: 0,
            chargeCount: 0,
            latestChargeDt: '',
            latestChargeDesc: '',
            latestChargeTypeDesc: '',
            hasLost: false,
            hasDamaged: false,
            hasOverdue: false,
          };
          const amt = Number(r.amount || 0);
          const cd = String(r.transaction_type_cd || '').trim();
          const txDesc = txDescMap.get(cd.toLowerCase()) || '';
          const desc = String(r.description || '').trim();
          cur.balance = Number((cur.balance + amt).toFixed(2));
          if (amt > 0 || cd.startsWith('+')) {
            cur.chargeCount += 1;
            const dt = String(r.create_dt || '');
            if (!cur.latestChargeDt || dt >= cur.latestChargeDt) {
              cur.latestChargeDt = dt;
              cur.latestChargeDesc = desc;
              cur.latestChargeTypeDesc = txDesc;
            }
          }
          accStats.set(mid, cur);
        }
        for (const [mid, rows] of accRowsByMbrid.entries()) {
          const cur = accStats.get(mid);
          if (!cur) continue;
          const analysis = analyzeMemberLostBookRounds(rows);
          const lostTransIds = new Set<number>();
          for (const r of analysis.rounds) {
            for (const b of r.books) lostTransIds.add(b.transid);
            if (r.processingFeeTransid) lostTransIds.add(r.processingFeeTransid);
          }
          const unpaidStandaloneRows = rows.filter((row: any) => {
            const tid = Number(row.transid || 0);
            if (lostTransIds.has(tid)) return false;
            return (analysis.chargeRemainingMap.get(tid)?.remaining ?? 0) > 0.009;
          });
          cur.hasLost = analysis.unpaidRounds.length > 0;
          cur.hasDamaged = unpaidStandaloneRows.some((row: any) =>
            /ชำรุด|ซ่อม|damage|เสียหาย/i.test(String(row.description || ''))
          );
          cur.hasOverdue =
            unpaidStandaloneRows.some((row: any) =>
              /เกินกำหนด|ค้างส่ง|overdue|ล่าช้า|ค่าปรับเพิ่มเติม|ค่าปรับ/i.test(String(row.description || ''))
            ) || analysis.unpaidRounds.some((r) => r.overdueRemaining > 0.009);
        }

        const overdueByKey = new Map<string, { count: number; estFine: number; maxDays: number; books: any[] }>();
        const lostBookByKey = new Map<string, 'lost' | 'damaged'>();
        for (const rawB of booksRaw) {
          const b = opacApplyCopyMeta(rawB, copyMeta);
          const bid = String(b.borrower_id || '').trim().toLowerCase();
          if (!bid) continue;
          const st = String(b.status || '').trim();
          if (st.includes('สูญหาย') || statuses.some((s: any) => String(s.code || '').toLowerCase() === 'lst' && s.description === st)) {
            lostBookByKey.set(bid, 'lost');
          } else if (st.includes('ชำรุด') || statuses.some((s: any) => String(s.code || '').toLowerCase() === 'mnd' && s.description === st)) {
            if (!lostBookByKey.has(bid)) lostBookByKey.set(bid, 'damaged');
          }
          if (opacIsCheckedOut(b.status, statuses)) {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            if (dueYmd && todayYmd > dueYmd) {
              const days = opacCountOverdueFineDays(dueYmd, todayYmd, libCal, b.library_branch);
              if (days > 0) {
                const rate = Number(b.fine_per_day ?? b.daily_fine_rate ?? 1) || 1;
                const bookFine = Number((days * rate).toFixed(2));
                const cur = overdueByKey.get(bid) || { count: 0, estFine: 0, maxDays: 0, books: [] };
                cur.count += 1;
                cur.estFine = Number((cur.estFine + bookFine).toFixed(2));
                if (days > cur.maxDays) cur.maxDays = days;
                cur.books.push({
                  bookId: String(b.id || ''),
                  barcode: opacFormatAcc(b.accession_no || b.barcode) || String(b.accession_no || b.barcode || '-'),
                  title: String(b.title || '-'),
                  author: String(b.author || ''),
                  isbn: String(b.isbn || '-'),
                  publisher: String(b.publisher || '-'),
                  publicationYear: String(b.publication_year || '-'),
                  price: Number(b.price || 0) || 0,
                  dueDate: dueYmd,
                  overdueDays: days,
                  overdueFine: bookFine,
                  coverImage: b.cover_image && b.cover_image !== '-' ? String(b.cover_image) : undefined,
                });
                overdueByKey.set(bid, cur);
              }
            }
          }
        }

        const candidates = memRows
          .map((raw) => {
            const m = vercelNormalizeMemberRecord(raw);
            const stat = accStats.get(m.mbrid);
            const idKey = String(m.mbrid);
            const barKey = String(m.barcode_nmbr || '').trim().toLowerCase();
            const ov = overdueByKey.get(idKey) || (barKey ? overdueByKey.get(barKey) : undefined);
            const lostFromBook = lostBookByKey.get(idKey) || (barKey ? lostBookByKey.get(barKey) : undefined);
            const fineBalance = Number((stat?.balance || 0).toFixed(2));
            const hasUnpaidBalance = fineBalance > 0.009;
            const overdueCount = ov?.count || 0;
            const overdueEstimated = ov?.estFine || 0;
            const maxOverdueDays = ov?.maxDays || 0;
            const overdueBooks = ov?.books || [];
            const chargeCount = hasUnpaidBalance ? stat?.chargeCount || 0 : 0;
            const hasLost = hasUnpaidBalance && Boolean(stat?.hasLost || lostFromBook === 'lost');
            const hasDamaged = hasUnpaidBalance && Boolean(stat?.hasDamaged || lostFromBook === 'damaged');
            const hasLostOrDamaged = hasLost || hasDamaged;
            let suggestedReason: 'damaged_lost' | 'overdue_fine' | 'membership_fee' | 'printing_service' | 'other' = 'overdue_fine';
            const latestCombined = `${stat?.latestChargeTypeDesc || ''} ${stat?.latestChargeDesc || ''}`;
            if (hasLostOrDamaged) suggestedReason = 'damaged_lost';
            else if (overdueCount > 0 || (hasUnpaidBalance && stat?.hasOverdue)) suggestedReason = 'overdue_fine';
            else if (hasUnpaidBalance && /สมาชิก|ต่ออายุ/i.test(latestCombined)) suggestedReason = 'membership_fee';
            else if (hasUnpaidBalance && /ถ่ายเอกสาร|พิมพ์งาน|ปริ้น/i.test(latestCombined)) suggestedReason = 'printing_service';
            const priority = (hasLostOrDamaged && hasUnpaidBalance ? 5 : 0) + (hasUnpaidBalance ? 3 : 0) + (overdueCount > 0 ? 2 : 0);
            const classLabel = [String(m.class || '').trim() || clsMap.get(m.classification) || '', String(m.degree || '').trim()]
              .filter(Boolean)
              .join(' ');
            return {
              mbrid: m.mbrid,
              barcode_nmbr: String(m.barcode_nmbr || m.mbrid),
              full_name: `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim(),
              member_class: classLabel || '-',
              fine_balance: Math.max(0, fineBalance),
              charge_count: chargeCount,
              has_lost_or_damaged: hasLostOrDamaged,
              incident_subtype: hasLost ? 'lost' : hasDamaged ? 'damaged' : null,
              overdue_count: overdueCount,
              overdue_estimated: overdueEstimated,
              max_overdue_days: maxOverdueDays,
              overdue_books: overdueBooks,
              latest_charge_desc: stat?.latestChargeDesc || stat?.latestChargeTypeDesc || '',
              latest_charge_dt: stat?.latestChargeDt || '',
              suggested_reason_type: suggestedReason,
              priority,
            };
          })
          .sort((a, b) =>
            b.priority !== a.priority
              ? b.priority - a.priority
              : b.fine_balance !== a.fine_balance
                ? b.fine_balance - a.fine_balance
                : b.overdue_estimated !== a.overdue_estimated
                  ? b.overdue_estimated - a.overdue_estimated
                  : b.mbrid - a.mbrid
          );
        res.status(200).json({ success: true, total: candidates.length, candidates });
        return;
      }

      // GET /api/fines/member-billing-detail/:mbrid (full Express parity)
      const billDetMatch = routePath.match(/^\/api\/fines\/member-billing-detail\/(\d+)$/);
      if (billDetMatch && method === 'GET') {
        const targetMbrid = parseInt(billDetMatch[1], 10);
        const [{ data: mData }, accRes, booksRaw, copyMeta, statusRes, histRes, txTypeRes, mfCfgRes, billLibCal] = await Promise.all([
          supabase.from('member').select('*').eq('mbrid', targetMbrid).maybeSingle(),
          supabase.from('member_account').select('*').eq('mbrid', targetMbrid).order('transid', { ascending: false }),
          opacFetchPagedBooks(supabase, 'id, title, author, isbn, publisher, publication_year, price, status, accession_no, barcode, cover_image, resource_type, library_branch'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
          supabase.from('biblio_status_hist').select('*').eq('mbrid', targetMbrid).order('status_begin_dt', { ascending: false }).limit(200),
          supabase.from('transaction_type_dm').select('code, description'),
          supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_fines').maybeSingle(),
          opacFetchLibraryCalendar(supabase),
        ]);
        if (!mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
          return;
        }
        const member = vercelNormalizeMemberRecord(mData);
        const safeMem = opacSafeMember(mData);
        const statuses = statusRes.data || [];
        const todayYmd = opacBangkokTodayYmd();
        const accounts = accRes.data || [];
        const fineBalance = Number(accounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
        const txDescMap = new Map<string, string>();
        for (const t of txTypeRes.data || []) {
          txDescMap.set(String(t.code || '').trim().toLowerCase(), String(t.description || '').trim());
        }

        const byBarcode = new Map<string, any>();
        const byStrippedBarcode = new Map<string, any>();
        const dueByCopyId = new Map<number, string>();
        const borrowedByCopyId = new Map<number, string>();
        for (const h of histRes.data || []) {
          const cid = Number(h.copyid || 0);
          if (cid && h.due_back_dt && !dueByCopyId.has(cid)) {
            dueByCopyId.set(cid, String(h.due_back_dt).slice(0, 10));
          }
          if (cid && String(h.status_cd || '').trim().toLowerCase() === 'out' && h.status_begin_dt && !borrowedByCopyId.has(cid)) {
            borrowedByCopyId.set(cid, String(h.status_begin_dt).slice(0, 10));
          }
        }
        const allBooks = booksRaw.map((rawB) => {
          const b = opacApplyCopyMeta(rawB, copyMeta);
          for (const c of [opacFormatAcc(b.accession_no), b.accession_no, b.barcode].map((v) => String(v || '').trim()).filter(Boolean)) {
            const lc = c.toLowerCase();
            if (!byBarcode.has(lc)) byBarcode.set(lc, b);
            const st = lc.replace(/^0+/, '');
            if (st.length >= 3 && !byStrippedBarcode.has(st)) byStrippedBarcode.set(st, b);
          }
          return b;
        });
        const findBookFromText = (text: string): any | null => {
          const explicitBar = text.match(/barcode\s*=\s*([A-Za-z0-9\-]+)/i);
          if (explicitBar) {
            const k = explicitBar[1].trim().toLowerCase();
            return byBarcode.get(k) || byStrippedBarcode.get(k.replace(/^0+/, '')) || null;
          }
          const digitMatch = text.match(/\b(\d{6,12})\b/);
          if (digitMatch) {
            const k = digitMatch[1].toLowerCase();
            return byBarcode.get(k) || byStrippedBarcode.get(k.replace(/^0+/, '')) || null;
          }
          return null;
        };
        const buildBookItem = (b: any, opts: { borrowedAt?: string; dueDate?: string; overdueDays?: number; overdueFine?: number; incidentType: 'lost' | 'damaged' | 'overdue' }) => {
          const borrowedAtVal = String(opts.borrowedAt || b.borrowed_at || b.checkout_date || '').slice(0, 10);
          return {
            bookId: String(b.id || ''),
            barcode: opacFormatAcc(b.accession_no || b.barcode) || String(b.barcode || b.accession_no || b.id || '-'),
            coverImage: String(b.cover_image || ''),
            title: String(b.title || 'หนังสือห้องสมุด'),
            author: String(b.author || ''),
            isbn: String(b.isbn || ''),
            publisher: String(b.publisher || ''),
            publicationYear: String(b.publication_year || ''),
            price: Number(String(b.price || 0).replace(/[^0-9.]/g, '')) || 0,
            ...(borrowedAtVal ? { borrowedAt: borrowedAtVal } : {}),
            dueDate: opts.dueDate || String(b.due_date || '').slice(0, 10),
            overdueDays: Number(opts.overdueDays || 0),
            overdueFine: Number(opts.overdueFine || 0),
            incidentType: opts.incidentType,
          };
        };

        const activeOverdueLoans = allBooks
          .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem))
          .map((b) => {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            const overdueDays = dueYmd && todayYmd > dueYmd ? opacCountOverdueFineDays(dueYmd, todayYmd, billLibCal, b.library_branch) : 0;
            const rate = Number(b.fine_per_day ?? 1) || 1;
            return { ...b, overdue_days: overdueDays, daily_rate: rate, estimated_fine: Number((overdueDays * rate).toFixed(2)) };
          });

        const analysis = analyzeMemberLostBookRounds(accounts as any[]);
        const lostDamagedBooksMap = new Map<string, any>();
        const overdueBooksMap = new Map<string, any>();
        let detectedIncident: 'lost' | 'damaged' | null = null;
        let parsedOverdueDaysFromAcc = 0;
        let parsedOverdueFineFromAcc = 0;
        let hasMembershipCharge = false;
        let hasPrintingCharge = false;

        for (const r of analysis.unpaidRounds) {
          detectedIncident = 'lost';
          for (const rb of r.books) {
            const ovMatch = (r.overdueItems || []).find(
              (ov) =>
                rb.barcode &&
                ov.barcode &&
                ov.barcode.replace(/^0+/, '').toLowerCase() === rb.barcode.replace(/^0+/, '').toLowerCase()
            );
            const ovDays = ovMatch?.days || 0;
            const ovFine = ovMatch?.amount || 0;
            const matched =
              (rb.barcode
                ? byBarcode.get(rb.barcode.toLowerCase()) ||
                  byStrippedBarcode.get(rb.barcode.replace(/^0+/, '').toLowerCase())
                : null) || findBookFromText(rb.title || '');
            const bObj = matched
              ? buildBookItem(matched, {
                  dueDate: dueByCopyId.get(opacResolveBookIds(matched).copyid) || String(matched.due_date || '').slice(0, 10),
                  overdueDays: ovDays,
                  overdueFine: ovFine,
                  incidentType: 'lost',
                })
              : {
                  bookId: '',
                  barcode: rb.barcode || '-',
                  coverImage: '',
                  title: rb.title || 'หนังสือสูญหาย',
                  author: '',
                  isbn: '',
                  publisher: '',
                  publicationYear: '',
                  price: rb.price,
                  dueDate: '',
                  overdueDays: ovDays,
                  overdueFine: ovFine,
                  incidentType: 'lost' as const,
                };
            if (bObj.price <= 0 && rb.price > 0) bObj.price = rb.price;
            if (!lostDamagedBooksMap.has(bObj.barcode)) lostDamagedBooksMap.set(bObj.barcode, bObj);
          }
        }

        for (const row of accounts) {
          const tid = Number(row.transid || 0);
          const rem = analysis.chargeRemainingMap.get(tid)?.remaining ?? 0;
          if (rem <= 0.009) continue;
          const desc = String(row.description || '').trim();
          const txDesc = txDescMap.get(String(row.transaction_type_cd || '').trim().toLowerCase()) || '';
          const combined = `${txDesc} ${desc}`;
          if (/สมาชิก|ต่ออายุ/i.test(combined)) hasMembershipCharge = true;
          if (/ถ่ายเอกสาร|พิมพ์งาน|ปริ้น/i.test(combined)) hasPrintingCharge = true;
          const isOverdue = /เกินกำหนด|ค้างส่ง|overdue|ล่าช้า/i.test(combined);
          const isLost = /หาย|สูญหาย|lost/i.test(combined) && !/ค่าดำเนินการ/.test(combined);
          const isDmg = /ชำรุด|ซ่อม|damage|เสียหาย/i.test(combined);
          const daysMatch = combined.match(/(?:เกินกำหนด|ค้างส่ง|ล่าช้า)\s*(\d+)\s*วัน/);
          const matchedDays = daysMatch ? parseInt(daysMatch[1], 10) : 0;
          if (isOverdue && matchedDays > 0) {
            parsedOverdueDaysFromAcc += matchedDays;
            parsedOverdueFineFromAcc = Number((parsedOverdueFineFromAcc + rem).toFixed(2));
          }
          const matchedBook = findBookFromText(desc);
          if (isLost || isDmg) {
            const subtype: 'lost' | 'damaged' = isLost ? 'lost' : 'damaged';
            if (!detectedIncident || subtype === 'lost') detectedIncident = subtype;
            if (matchedBook) {
              const bObj = buildBookItem(matchedBook, {
                dueDate: dueByCopyId.get(opacResolveBookIds(matchedBook).copyid) || String(matchedBook.due_date || '').slice(0, 10),
                overdueDays: matchedDays,
                overdueFine: isOverdue ? rem : 0,
                incidentType: subtype,
              });
              if (bObj.price <= 0 && rem > 0 && !isOverdue) bObj.price = rem;
              if (!lostDamagedBooksMap.has(bObj.barcode)) lostDamagedBooksMap.set(bObj.barcode, bObj);
            }
          } else if (matchedBook && isOverdue) {
            const bObj = buildBookItem(matchedBook, {
              dueDate: dueByCopyId.get(opacResolveBookIds(matchedBook).copyid) || String(matchedBook.due_date || '').slice(0, 10),
              overdueDays: matchedDays,
              overdueFine: rem,
              incidentType: 'overdue',
            });
            if (!overdueBooksMap.has(bObj.barcode)) overdueBooksMap.set(bObj.barcode, bObj);
          }
        }

        for (const loan of activeOverdueLoans) {
          if (Number(loan.overdue_days || 0) <= 0) continue;
          const bObj = buildBookItem(loan, {
            borrowedAt: borrowedByCopyId.get(opacResolveBookIds(loan).copyid) || String((loan as any).borrowed_at || '').slice(0, 10),
            dueDate: String(loan.due_date || '').slice(0, 10),
            overdueDays: Number(loan.overdue_days || 0),
            overdueFine: Number(loan.estimated_fine || 0),
            incidentType: 'overdue',
          });
          if (lostDamagedBooksMap.has(bObj.barcode)) {
            const ex = lostDamagedBooksMap.get(bObj.barcode)!;
            if (!ex.dueDate && bObj.dueDate) ex.dueDate = bObj.dueDate;
            if (ex.overdueDays <= 0 && bObj.overdueDays > 0) {
              ex.overdueDays = bObj.overdueDays;
              ex.overdueFine = bObj.overdueFine;
            }
          } else if (!overdueBooksMap.has(bObj.barcode)) {
            overdueBooksMap.set(bObj.barcode, bObj);
          }
        }

        const memberFinesList: any[] = Array.isArray(mfCfgRes.data?.config_value) ? mfCfgRes.data.config_value : [];
        for (const mf of memberFinesList) {
          if (mf.status !== 'unpaid') continue;
          const mKey = String(mf.borrower_id || '').trim().toLowerCase();
          if (mKey !== String(member.mbrid) && mKey !== String(member.barcode_nmbr || '').trim().toLowerCase()) continue;
          const barKey = String(mf.barcode || '').trim().toLowerCase();
          const matched = byBarcode.get(barKey) || byStrippedBarcode.get(barKey.replace(/^0+/, ''));
          const bObj = matched
            ? buildBookItem(matched, {
                dueDate: String(mf.due_date || '').slice(0, 10),
                overdueDays: Number(mf.overdue_days || 0),
                overdueFine: Number(mf.amount || 0),
                incidentType: 'overdue',
              })
            : {
                bookId: String(mf.book_id || ''),
                barcode: String(mf.barcode || '-'),
                coverImage: '',
                title: String(mf.title || 'หนังสือห้องสมุด'),
                author: '',
                isbn: '',
                publisher: '',
                publicationYear: '',
                price: 0,
                dueDate: String(mf.due_date || '').slice(0, 10),
                overdueDays: Number(mf.overdue_days || 0),
                overdueFine: Number(mf.amount || 0),
                incidentType: 'overdue' as const,
              };
          if (!lostDamagedBooksMap.has(bObj.barcode) && !overdueBooksMap.has(bObj.barcode)) {
            overdueBooksMap.set(bObj.barcode, bObj);
          }
        }

        const lostDamagedBooks = Array.from(lostDamagedBooksMap.values());
        const overdueBooks = Array.from(overdueBooksMap.values());
        let detectedReasonType: 'damaged_lost' | 'overdue_fine' | 'membership_fee' | 'printing_service' | 'other' = 'overdue_fine';
        if (detectedIncident || lostDamagedBooks.length > 0) detectedReasonType = 'damaged_lost';
        else if (overdueBooks.length > 0 || parsedOverdueFineFromAcc > 0) detectedReasonType = 'overdue_fine';
        else if (hasMembershipCharge) detectedReasonType = 'membership_fee';
        else if (hasPrintingCharge) detectedReasonType = 'printing_service';

        const activeBooks = detectedReasonType === 'damaged_lost' ? lostDamagedBooks : overdueBooks;
        const bookReplacementAmount = Number(lostDamagedBooks.reduce((s, b) => s + Number(b.price || 0), 0).toFixed(2));
        const booksOverdueDays = activeBooks.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
        const booksOverdueFine = Number(activeBooks.reduce((s, b) => s + Number(b.overdueFine || 0), 0).toFixed(2));
        const overdueDays = booksOverdueDays > 0 ? booksOverdueDays : parsedOverdueDaysFromAcc;
        const overdueFineAmount =
          booksOverdueFine > 0
            ? booksOverdueFine
            : parsedOverdueFineFromAcc > 0
              ? parsedOverdueFineFromAcc
              : detectedReasonType === 'overdue_fine' && fineBalance > 0
                ? fineBalance
                : 0;
        const liveProcCfg = detectedReasonType === 'damaged_lost' ? await resolveDefaultProcessingFee(supabase) : null;
        const processingFee = detectedReasonType === 'damaged_lost' ? Number(liveProcCfg?.fee ?? 50) : 0;
        const suggestedTotalAmount =
          detectedReasonType === 'damaged_lost'
            ? Number((bookReplacementAmount + overdueFineAmount + processingFee).toFixed(2))
            : detectedReasonType === 'overdue_fine'
              ? Number((overdueFineAmount > 0 ? overdueFineAmount : Math.max(0, fineBalance)).toFixed(2))
              : Math.max(0, fineBalance);

        res.status(200).json({
          success: true,
          member: {
            ...member,
            barcode_nmbr: String(member.barcode_nmbr || member.mbrid),
            full_name: safeMem.fullName,
            member_class: [member.class, member.degree].filter(Boolean).join(' ') || '-',
          },
          fineBalance,
          accounts,
          activeLoans: activeOverdueLoans,
          overdueLoans: activeOverdueLoans.filter((l) => l.overdue_days > 0),
          detectedReasonType,
          detectedIncidentSubtype: detectedIncident || 'lost',
          lostDamagedBooks,
          overdueBooks,
          activeBooks,
          overdueDays,
          overdueFineAmount,
          bookReplacementAmount,
          processingFee,
          suggestedTotalAmount,
        });
        return;
      }

      // POST /api/fines/:id/pay
      const payFineMatch = routePath.match(/^\/api\/fines\/([^/]+)\/pay$/);
      if (payFineMatch && method === 'POST') {
        const fineId = decodeURIComponent(payFineMatch[1]);
        const { data: cfgRow } = await supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_fines').maybeSingle();
        const fines: any[] = Array.isArray(cfgRow?.config_value) ? [...cfgRow.config_value] : [];
        const idx = fines.findIndex((f) => f.id === fineId);
        if (idx === -1) {
          res.status(404).json({ success: false, error: 'ไม่พบรายการค่าปรับนี้' });
          return;
        }
        const prevFine = fines[idx];
        const nowIso = new Date().toISOString();
        fines[idx] = { ...prevFine, status: 'paid', paid_at: nowIso };
        const { error: payUpsertErr } = await supabase
          .from('system_admin_configs')
          .upsert({ config_key: 'member_fines', config_value: fines, updated_at: nowIso }, { onConflict: 'config_key' });
        if (payUpsertErr) {
          console.error('[POST /api/fines/:id/pay] upsert error:', payUpsertErr);
          res.status(500).json({ success: false, error: `ไม่สามารถบันทึกสถานะชำระค่าปรับได้: ${payUpsertErr.message}` });
          return;
        }

        const warnings: string[] = [];
        const skipMemberAccountSync = Boolean(req.body?.skipMemberAccountSync);
        const fineAmount = Number(prevFine?.amount || 0);
        if (!skipMemberAccountSync && prevFine?.status !== 'paid' && fineAmount > 0) {
          try {
            const borrowerId = String(prevFine?.borrower_id || '').trim();
            const borrowerName = String(prevFine?.borrower_name || '').trim();
            let memberRow: any = null;
            if (borrowerId && borrowerId !== '-') {
              const { data } = await supabase
                .from('member')
                .select('mbrid, barcode_nmbr, first_name, last_name, classification')
                .eq('barcode_nmbr', borrowerId)
                .maybeSingle();
              memberRow = data || null;
            }
            if (!memberRow && borrowerName) {
              const cleanName = borrowerName.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim();
              const parts = cleanName.split(/\s+/).filter(Boolean);
              if (parts.length >= 2) {
                const { data } = await supabase
                  .from('member')
                  .select('mbrid, barcode_nmbr, first_name, last_name, classification')
                  .ilike('first_name', `%${parts[0]}%`)
                  .ilike('last_name', `%${parts.slice(1).join(' ')}%`)
                  .limit(1);
                if (Array.isArray(data) && data[0]) memberRow = data[0];
              }
            }
            if (memberRow?.mbrid) {
              const mbrid = Number(memberRow.mbrid);
              const { data: existingAcc } = await supabase
                .from('member_account')
                .select('transid, amount, transaction_type_cd, description')
                .eq('mbrid', mbrid)
                .order('transid', { ascending: false });
              const currentBalance = (existingAcc || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
              if (currentBalance > 0.009) {
                const payAmt = Number(Math.min(fineAmount, currentBalance).toFixed(2));
                const nextTransId = existingAcc && existingAcc.length > 0 ? Number(existingAcc[0].transid) + 1 : 1;
                const nowBkk = formatBangkokDbDatetime();
                const rawCh = String(req.body?.payment_method || '').toLowerCase();
                const payMethod: 'cash' | 'transfer' | 'qr' =
                  rawCh === 'qr' ? 'qr' : rawCh === 'transfer' ? 'transfer' : 'cash';
                const methodLabel =
                  String(req.body?.payment_method_label || '').trim() ||
                  (payMethod === 'qr' ? 'QR Payment' : payMethod === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด');
                const desc = `ชำระค่าปรับ: ${prevFine?.title || prevFine?.book_title || fineId} (${methodLabel})`;
                const { data: insertedTx, error: maInsErr } = await supabase
                  .from('member_account')
                  .insert({
                    mbrid,
                    transid: nextTransId,
                    create_dt: nowBkk,
                    create_userid: 1,
                    transaction_type_cd: '-p',
                    amount: -Math.abs(payAmt),
                    description: desc,
                  })
                  .select('*')
                  .maybeSingle();
                if (maInsErr) {
                  warnings.push(`บันทึกรายการรับชำระเข้าบัญชีสมาชิกไม่สำเร็จ: ${maInsErr.message}`);
                } else if (insertedTx) {
                  await syncMemberPaymentToBillingAndCashflow({
                    supabase,
                    mbrid,
                    insertedTx: {
                      transid: Number(insertedTx.transid),
                      create_dt: insertedTx.create_dt || nowBkk,
                      amount: Number(insertedTx.amount || -Math.abs(payAmt)),
                      description: insertedTx.description || desc,
                    },
                    absAmt: payAmt,
                    finalDesc: desc,
                    validMethod: payMethod,
                    methodLabel,
                    operatorName: String(req.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด'),
                  });
                }
              }
            }
          } catch (syncErr: any) {
            console.error('[POST /api/fines/:id/pay] member_account sync error:', syncErr);
            warnings.push(`ซิงก์ยอดชำระเข้าบัญชีสมาชิก/การเงินไม่สำเร็จ: ${syncErr?.message || String(syncErr)}`);
          }
        }

        res.status(200).json({
          success: true,
          fine: fines[idx],
          ...(warnings.length > 0 ? { warnings } : {}),
        });
        return;
      }

      // GET /api/fines
      if (routePath === '/api/fines' && method === 'GET') {
        const { data: cfgRow } = await supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_fines').maybeSingle();
        let fines: any[] = Array.isArray(cfgRow?.config_value) ? cfgRow.config_value : [];
        const qName = String(req.query?.borrowerName || '').trim().toLowerCase();
        const qId = String(req.query?.borrowerId || '').trim().toLowerCase();
        if (qName || qId) {
          fines = fines.filter(
            (f) =>
              (qId && String(f.borrower_id || '').trim().toLowerCase() === qId) ||
              (qName && String(f.borrower_name || '').trim().toLowerCase() === qName)
          );
        }
        const totalUnpaid = Number(
          fines.filter((f) => f.status === 'unpaid').reduce((sum, f) => sum + Number(f.amount || 0), 0).toFixed(2)
        );
        res.status(200).json({ success: true, fines, totalUnpaid });
        return;
      }
    }

    // 0n. GET /api/reports/circulation-data
    if (routePath === '/api/reports/circulation-data' && method === 'GET') {
      const [booksRaw, copyMeta, statusRes, histRes, memRows, accRows, holdsRes, scanRes, staffRes, clsRes, txTypeRes, dmgCfgRes] = await Promise.all([
        opacFetchPagedBooks(supabase, 'id, title, author, isbn, accession_no, barcode, call_number, status, category, resource_type, storage_location, library_branch'),
        vercelLoadCopyMetadata(supabase),
        supabase.from('biblio_status_dm').select('code, description'),
        supabase.from('biblio_status_hist').select('*').order('status_begin_dt', { ascending: false }).limit(3000),
        vercelFetchAllRows(supabase, 'member'),
        vercelFetchAllRows(supabase, 'member_account'),
        supabase.from('biblio_hold').select('*').order('hold_begin_dt', { ascending: false }).limit(1000),
        supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('staff').select('userid, username, first_name, last_name'),
        supabase.from('mbr_classify_dm').select('code, description'),
        supabase.from('transaction_type_dm').select('code, description'),
        supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_damage_lost').maybeSingle(),
      ]);
      const statuses = statusRes.data || [];
      const clsMap = new Map<number, string>();
      for (const c of clsRes.data || []) clsMap.set(Number(c.code), String(c.description || '').trim());
      const staffMap = new Map<number, string>();
      for (const s of staffRes.data || []) staffMap.set(Number(s.userid), `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || ''));
      const txDescMap = new Map<string, string>();
      for (const t of txTypeRes.data || []) txDescMap.set(String(t.code || '').trim().toLowerCase(), String(t.description || '').trim());
      const classifyAccountCat = (code: string, desc: string, txDesc: string) => {
        const comb = `${txDesc} ${desc}`;
        if (code.startsWith('-') && isPaymentTransactionCodeOrDesc(code, comb)) return 'payment';
        if (code.startsWith('-')) return 'credit';
        if (/หาย|สูญหาย|ชำรุด|lost|damage/i.test(comb)) return 'lost_damaged';
        if (/ดำเนินการ/i.test(comb)) return 'processing_fee';
        return 'overdue_fine';
      };

      const bookByCopyId = new Map<number, any>();
      const bookByBibCopy = new Map<string, any>();
      const bookByBibId = new Map<number, any>();
      const loanCountMap = new Map<string, number>();
      for (const rawB of booksRaw) {
        const b = opacApplyCopyMeta(rawB, copyMeta);
        const { bibid, copyid } = opacResolveBookIds(b);
        if (copyid > 0 && !bookByCopyId.has(copyid)) bookByCopyId.set(copyid, b);
        if (bibid > 0 && copyid > 0 && !bookByBibCopy.has(`${bibid}_${copyid}`)) {
          bookByBibCopy.set(`${bibid}_${copyid}`, b);
        }
        if (bibid > 0 && !bookByBibId.has(bibid)) bookByBibId.set(bibid, b);

        const rawAccStr = String(b.accession_no || b.barcode || '').trim();
        const rawDigits = rawAccStr.replace(/\D/g, '');
        if (rawDigits.length > 0 && rawDigits.length <= 10) {
          const parsedNum = parseInt(rawDigits, 10);
          if (parsedNum > 0 && !Number.isNaN(parsedNum)) {
            if (!bookByCopyId.has(parsedNum)) bookByCopyId.set(parsedNum, b);
            if (bibid > 0 && !bookByBibCopy.has(`${bibid}_${parsedNum}`)) {
              bookByBibCopy.set(`${bibid}_${parsedNum}`, b);
            }
          }
        }
        if (b.id) {
          const idHash = opacHashPositiveInt(String(b.id));
          if (!bookByCopyId.has(idHash)) bookByCopyId.set(idHash, b);
        }

        if (opacIsCheckedOut(b.status, statuses) && b.borrower_id) {
          const k = String(b.borrower_id).trim().toLowerCase();
          loanCountMap.set(k, (loanCountMap.get(k) || 0) + 1);
        }
      }
      const resolveMatchedBook = (bibidRaw: any, copyidRaw: any) => {
        const bid = Number(bibidRaw || 0);
        const cid = Number(copyidRaw || 0);
        return (
          (bid > 0 && cid > 0 ? bookByBibCopy.get(`${bid}_${cid}`) : null) ||
          (cid > 0 ? bookByCopyId.get(cid) : null) ||
          (bid > 0 ? bookByBibId.get(bid) : null) ||
          null
        );
      };

      const memberFineStats = new Map<
        number,
        {
          charged: number;
          paid: number;
          balance: number;
          lastDt: string;
          categories: Set<string>;
          latestDesc: string;
          txCount: number;
        }
      >();
      for (const a of accRows || []) {
        const mid = Number(a.mbrid || 0);
        if (!mid) continue;
        const cur = memberFineStats.get(mid) || {
          charged: 0,
          paid: 0,
          balance: 0,
          lastDt: '',
          categories: new Set<string>(),
          latestDesc: '',
          txCount: 0,
        };
        const amt = Number(a.amount || 0);
        const cd = String(a.transaction_type_cd || '').trim();
        const txDesc = txDescMap.get(cd.toLowerCase()) || '';
        const cat = classifyAccountCat(cd, String(a.description || ''), txDesc);
        cur.balance = Number((cur.balance + amt).toFixed(2));
        if (amt > 0) cur.charged = Number((cur.charged + amt).toFixed(2));
        else cur.paid = Number((cur.paid + Math.abs(amt)).toFixed(2));
        cur.txCount += 1;
        cur.categories.add(cat);
        const dt = String(a.create_dt || '');
        if (!cur.lastDt || dt >= cur.lastDt) {
          cur.lastDt = dt;
          if (amt > 0) cur.latestDesc = String(a.description || txDesc || '');
        }
        memberFineStats.set(mid, cur);
      }

      const memberById = new Map<number, any>();
      const enrichedMembers = memRows.map((raw) => {
        const m = vercelNormalizeMemberRecord(raw);
        const fStat = memberFineStats.get(m.mbrid);
        const resolved = {
          ...m,
          class: String(m.class || '').trim() || clsMap.get(m.classification) || '',
          active_loans_count: Math.max(
            loanCountMap.get(String(m.mbrid)) || 0,
            m.barcode_nmbr ? loanCountMap.get(m.barcode_nmbr.toLowerCase()) || 0 : 0
          ),
          fine_charged_total: fStat?.charged || 0,
          fine_paid_total: fStat?.paid || 0,
          fine_balance: fStat?.balance || 0,
          last_transaction_dt: fStat?.lastDt || '',
          account_categories: fStat ? Array.from(fStat.categories) : [],
          latest_fine_description: fStat?.latestDesc || '',
          tx_count: fStat?.txCount || 0,
        };
        memberById.set(m.mbrid, resolved);
        return resolved;
      });
      const stMap = new Map<string, string>();
      for (const st of statuses) stMap.set(String(st.code || '').toLowerCase(), String(st.description || ''));
      const resolveStatusDesc = (rawStatus: unknown) => {
        const raw = String(rawStatus || '').trim();
        if (!raw) return '';
        const lower = raw.toLowerCase();
        return stMap.get(lower) || raw;
      };
      res.setHeader('Cache-Control', 'no-store');
      const rawHistoryList = histRes.data || [];
      const ascByCopy = new Map<number, any[]>();
      for (const h of [...rawHistoryList].reverse()) {
        const cid = Number(h.copyid || 0);
        if (!cid) continue;
        const arr = ascByCopy.get(cid) || [];
        arr.push(h);
        ascByCopy.set(cid, arr);
      }
      const pairedReturnDt = new WeakMap<any, string | null>();
      const pairedCheckoutRow = new WeakMap<any, any | null>();
      for (const [, events] of ascByCopy.entries()) {
        events.sort((a, b) => String(a.status_begin_dt || '').localeCompare(String(b.status_begin_dt || '')));
        let lastOut: any | null = null;
        let lastReturnedOut: any | null = null;
        for (const ev of events) {
          const cd = String(ev.status_cd || '').trim().toLowerCase();
          if (cd === 'out' || cd === 'rnw') {
            if (cd === 'out') {
              lastOut = ev;
              pairedCheckoutRow.set(ev, ev);
            } else {
              pairedCheckoutRow.set(ev, lastOut || ev);
              if (!lastOut) lastOut = ev;
            }
            lastReturnedOut = null;
            pairedReturnDt.set(ev, null);
          } else if (cd === 'crt') {
            pairedCheckoutRow.set(ev, lastOut);
            pairedReturnDt.set(ev, ev.status_begin_dt || null);
            if (lastOut && !pairedReturnDt.get(lastOut)) {
              pairedReturnDt.set(lastOut, ev.status_begin_dt || null);
            }
            if (lastOut) {
              for (const prevEv of events) {
                if (prevEv === ev) break;
                if (
                  String(prevEv.status_cd || '').trim().toLowerCase() === 'rnw' &&
                  pairedCheckoutRow.get(prevEv) === lastOut &&
                  !pairedReturnDt.get(prevEv)
                ) {
                  pairedReturnDt.set(prevEv, ev.status_begin_dt || null);
                }
              }
            }
            lastReturnedOut = lastOut;
            lastOut = null;
          } else if (cd === 'in') {
            const refOut = lastOut || lastReturnedOut;
            pairedCheckoutRow.set(ev, refOut);
            pairedReturnDt.set(ev, ev.status_begin_dt || null);
            if (lastOut && !pairedReturnDt.get(lastOut)) {
              pairedReturnDt.set(lastOut, ev.status_begin_dt || null);
            }
            if (lastOut) {
              for (const prevEv of events) {
                if (prevEv === ev) break;
                if (
                  String(prevEv.status_cd || '').trim().toLowerCase() === 'rnw' &&
                  pairedCheckoutRow.get(prevEv) === lastOut &&
                  !pairedReturnDt.get(prevEv)
                ) {
                  pairedReturnDt.set(prevEv, ev.status_begin_dt || null);
                }
              }
            }
            lastOut = null;
            lastReturnedOut = null;
          }
        }
      }

      const history: any[] = rawHistoryList.map((h: any) => {
        const b = resolveMatchedBook(h.bibid, h.copyid);
        const linkedOut = pairedCheckoutRow.get(h) || null;
        const mbridNum = Number(h.mbrid || linkedOut?.mbrid || 0);
        const m = mbridNum > 0 ? memberById.get(mbridNum) : null;
        const cd = String(h.status_cd || '').trim().toLowerCase();
        const isOutOrRnw = cd === 'out' || cd === 'rnw';
        const isInOrCrt = cd === 'in' || cd === 'crt';
        const checkoutDt = isOutOrRnw ? h.status_begin_dt : linkedOut?.status_begin_dt || null;
        const returnDt = isInOrCrt ? h.status_begin_dt : pairedReturnDt.get(h) || null;
        const dueBackDt = h.due_back_dt || linkedOut?.due_back_dt || null;
        return {
          ...h,
          mbrid: mbridNum,
          status_cd: cd,
          status_description: cd === 'rnw' ? 'ยืมต่อ' : stMap.get(cd) || cd,
          checkout_dt: checkoutDt,
          return_dt: returnDt,
          due_back_dt: dueBackDt,
          is_returned: Boolean(returnDt),
          book_id: b?.id || '',
          book_title: b?.title || `รายการทรัพยากร #${h.copyid}`,
          book_author: b?.author || '-',
          book_barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : String(h.copyid),
          call_number: b?.call_number || '-',
          storage_location: b?.storage_location || b?.category || '-',
          resource_type: b?.resource_type || '-',
          category: b?.category || '-',
          library_branch: b?.library_branch || '',
          book_status: b ? resolveStatusDesc(b.status) : '',
          member_name: m ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim() : '-',
          member_barcode: m?.barcode_nmbr || '',
          member_class: m?.class || '',
          member_degree: m?.degree || '',
          operator_name: (h.user_id ? staffMap.get(Number(h.user_id)) : '') || b?.checked_out_by || '-',
        };
      });
      const existingOutKeys = new Set<string>();
      for (const h of history) {
        if (h.status_cd === 'out' || h.status_cd === 'rnw') {
          if (h.book_id && h.mbrid) existingOutKeys.add(`${h.book_id}_${h.mbrid}`);
          if (h.copyid && h.mbrid) existingOutKeys.add(`c_${h.copyid}_${h.mbrid}`);
        }
      }
      const memberByBarcode = new Map<string, any>();
      for (const m of enrichedMembers) {
        if (m.barcode_nmbr) memberByBarcode.set(String(m.barcode_nmbr).trim().toLowerCase(), m);
      }
      const staffIdByName = new Map<string, number>();
      for (const s of staffRes.data || []) {
        const full = `${s.first_name || ''} ${s.last_name || ''}`.trim().toLowerCase();
        if (full) staffIdByName.set(full, Number(s.userid));
        if (s.username) staffIdByName.set(String(s.username).trim().toLowerCase(), Number(s.userid));
      }
      const missingOutInserts: any[] = [];
      for (const rawB of booksRaw) {
        const b = opacApplyCopyMeta(rawB, copyMeta);
        if (!opacIsCheckedOut(b.status, statuses)) continue;
        const bidRaw = String(b.borrower_id || '').trim();
        const m =
          (/^\d+$/.test(bidRaw) ? memberById.get(Number(bidRaw)) : null) ||
          (bidRaw ? memberByBarcode.get(bidRaw.toLowerCase()) : null) ||
          null;
        const mbridNum = m ? Number(m.mbrid) : (/^\d+$/.test(bidRaw) ? Number(bidRaw) : 0);
        if (!mbridNum) continue;
        const { bibid, copyid } = opacResolveBookIds(b);
        if (existingOutKeys.has(`${b.id}_${mbridNum}`) || existingOutKeys.has(`c_${copyid}_${mbridNum}`)) continue;
        const checkoutDt = b.updated_at
          ? opacDbDatetime(b.updated_at)
          : `${opacNormalizeYmd(b.checkout_date) || opacBangkokTodayYmd()} 09:00:00`;
        const dueYmd = opacNormalizeYmd(b.due_date) || '';
        const dueBackDt = dueYmd ? `${dueYmd} 00:00:00` : null;
        const opName = String(b.checked_out_by || '').trim();
        const opUserId = opName ? staffIdByName.get(opName.toLowerCase()) ?? null : null;
        const synthRow = {
          bibid,
          copyid,
          status_cd: 'out',
          status_begin_dt: checkoutDt,
          due_back_dt: dueBackDt,
          mbrid: mbridNum,
          renewal_count: Number(b.renewal_count || 0),
          user_id: opUserId,
        };
        missingOutInserts.push(synthRow);
        existingOutKeys.add(`${b.id}_${mbridNum}`);
        history.push({
          ...synthRow,
          status_description: stMap.get('out') || 'ถูกยืมออก',
          book_id: b.id || '',
          book_title: b.title || `รายการทรัพยากร #${copyid}`,
          book_author: b.author || '-',
          book_barcode: opacFormatAcc(b.accession_no || b.barcode) || b.id,
          call_number: b.call_number || '-',
          storage_location: b.storage_location || b.category || '-',
          resource_type: b.resource_type || '-',
          category: b.category || '-',
          library_branch: b.library_branch || '',
          book_status: resolveStatusDesc(b.status),
          member_name: m
            ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim()
            : String(b.borrower_name || '-'),
          member_barcode: m?.barcode_nmbr || bidRaw,
          member_class: m?.class || '',
          member_degree: m?.degree || '',
          operator_name: (opUserId ? staffMap.get(opUserId) : '') || opName || '-',
        });
      }
      if (missingOutInserts.length > 0) {
        history.sort((a, b) => String(b.status_begin_dt || '').localeCompare(String(a.status_begin_dt || '')));
        void supabase.from('biblio_status_hist').insert(missingOutInserts).then(() => {}, () => {});
      }
      const hldHistRows = rawHistoryList.filter((h: any) => String(h.status_cd || '').trim().toLowerCase() === 'hld');
      const reservations = (holdsRes.data || []).map((h: any) => {
        const bibid = Number(h.bibid || 0);
        const copyid = Number(h.copyid || 0);
        const holdid = Number(h.holdid || 0);
        const mbrid = Number(h.mbrid || 0);
        const userId = h.user_id !== null && h.user_id !== undefined ? Number(h.user_id) : null;
        const b = resolveMatchedBook(bibid, copyid);
        const m = mbrid > 0 ? memberById.get(mbrid) : null;
        const memberName = m
          ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim()
          : mbrid > 0
            ? `สมาชิก #${mbrid}`
            : '-';
        const memberBarcode = m?.barcode_nmbr || (mbrid > 0 ? String(mbrid) : '');
        const bookBarcode = b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : copyid > 0 ? String(copyid) : '';
        const checkedOutNow = Boolean(b && opacIsCheckedOut(b.status, statuses));
        const borrowerIdStr = String(b?.borrower_id || '').trim().toLowerCase();
        const checkedOutByReserver =
          checkedOutNow &&
          Boolean(
            borrowerIdStr &&
              (borrowerIdStr === String(mbrid).toLowerCase() ||
                (memberBarcode && borrowerIdStr === memberBarcode.toLowerCase()))
          );
        const matchedHist = hldHistRows.find(
          (hr: any) => Number(hr.copyid) === copyid && Number(hr.mbrid) === mbrid && hr.due_back_dt
        );
        const holdDt = h.hold_begin_dt || h.created_at || '';
        return {
          ...h,
          id: `hold_${bibid}_${copyid}_${holdid}`,
          holdid,
          bibid,
          copyid,
          user_id: userId,
          mbrid,
          member_name: memberName,
          member_barcode: memberBarcode,
          member_class: m?.class || '-',
          member_degree: m?.degree || '',
          book_id: b?.id || '',
          book_title: b?.title || `รายการทรัพยากร #${copyid || bibid}`,
          title: b?.title || `รายการทรัพยากร #${copyid || bibid}`,
          book_barcode: bookBarcode,
          barcode: bookBarcode,
          accession_no: bookBarcode,
          call_number: b?.call_number || '',
          resource_type: b?.resource_type || '-',
          storage_location: b?.storage_location || b?.category || '-',
          library_branch: b?.library_branch || '',
          book_status: b ? resolveStatusDesc(b.status) : '',
          book_author: b?.author || '',
          status: 'active',
          hold_begin_dt: holdDt,
          reserved_at: holdDt,
          expires_at: matchedHist?.due_back_dt ? String(matchedHist.due_back_dt).slice(0, 10) : '',
          operator_name: (userId && staffMap.get(userId)) || '-',
          borrower_id: b?.borrower_id || '',
          is_checked_out: checkedOutNow,
          is_checked_out_by_reserver: checkedOutByReserver,
        };
      });
      const accounts = accRows.map((a) => {
        const m = a.mbrid ? memberById.get(Number(a.mbrid)) : null;
        const cd = String(a.transaction_type_cd || '').trim();
        const txDesc = txDescMap.get(cd.toLowerCase()) || cd;
        return {
          ...a,
          transaction_type_desc: txDesc,
          account_category: classifyAccountCat(cd, String(a.description || ''), txDesc),
          member_name: m ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim() : `สมาชิก #${a.mbrid}`,
          member_barcode: m?.barcode_nmbr || '',
          member_class: m?.class || '',
        };
      });
      const rawDmg = dmgCfgRes.data?.config_value;
      const damageLostRecords = Array.isArray(rawDmg)
        ? rawDmg
        : Array.isArray((rawDmg as any)?.records)
          ? (rawDmg as any).records
          : [];
      res.status(200).json({
        success: true,
        history,
        members: enrichedMembers,
        accounts,
        reservations,
        scans: scanRes.data || [],
        damageLostRecords,
      });
      return;
    }

    // 0o. Admin maintenance & test notification endpoints (full real implementations)
    if (routePath === '/api/admin/cascade-rename' && method === 'POST') {
      const { type, oldName, newName } = req.body || {};
      const oldTrim = String(oldName || '').trim();
      const newTrim = String(newName || '').trim();
      if (!type || !oldTrim || !newTrim || oldTrim === newTrim) {
        res.status(400).json({ success: false, error: 'กรุณาระบุประเภทและชื่อเก่า/ชื่อใหม่ให้ครบถ้วน' });
        return;
      }
      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      const col =
        type === 'storage_location' || type === 'collection'
          ? 'storage_location'
          : type === 'resource_type' || type === 'material_type'
            ? 'resource_type'
            : type === 'branch' || type === 'library_branch'
              ? 'library_branch'
              : type === 'category'
                ? 'category'
                : '';
      if (!col) {
        res.status(400).json({ success: false, error: `ไม่รองรับประเภทการเปลี่ยนชื่อ "${type}"` });
        return;
      }
      const { data: matchedRows, error: updErr } = await supabase
        .from('books')
        .update({ [col]: newTrim, updated_at: nowIso })
        .eq(col, oldTrim)
        .select('id');
      if (updErr) {
        res.status(500).json({ success: false, error: updErr.message });
        return;
      }
      updatedCount = (matchedRows || []).length;
      if (col === 'storage_location') {
        await supabase.from('collection_dm').update({ description: newTrim }).eq('description', oldTrim);
      } else if (col === 'resource_type') {
        await supabase.from('material_type_dm').update({ description: newTrim }).eq('description', oldTrim);
      }
      res.status(200).json({ success: true, updatedCount, column: col, oldName: oldTrim, newName: newTrim });
      return;
    }

    if (routePath === '/api/admin/clean-dummy-books' && method === 'POST') {
      const { data: dummyRows } = await supabase
        .from('books')
        .select('id, title')
        .or('id.like.dummy_%,id.like.rls_ping_%,title.eq.test_ping');
      const ids = (dummyRows || []).map((r: any) => String(r.id)).filter(Boolean);
      let deletedCount = 0;
      if (ids.length > 0) {
        const { error: delErr } = await supabase.from('books').delete().in('id', ids);
        if (delErr) {
          res.status(500).json({ success: false, error: delErr.message });
          return;
        }
        await supabase.from('book_customizations').delete().in('id', ids);
        deletedCount = ids.length;
      }
      res.status(200).json({ success: true, deletedCount });
      return;
    }

    if (routePath === '/api/notifications/daily-alerts' && method === 'GET') {
      const reqHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'iabslibrary.vercel.app').split(',')[0].trim();
      const reqProto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
      const summary = await buildDailyAlertsSummary(supabase, `${reqProto}://${reqHost}`);
      res.status(200).json(summary);
      return;
    }

    if (routePath === '/api/notifications/daily-alerts/dispatch' && method === 'POST') {
      const body = req.body || {};
      const categoryKey = String(body.categoryKey || '').trim() as DailyAlertCategoryKey;
      const rawChannel = String(body.channel || '').trim();
      const allowedChannels: DailyAlertChannel[] = ['line', 'opac', 'email', 'mark_notified'];
      if (!allowedChannels.includes(rawChannel as DailyAlertChannel)) {
        res.status(400).json({ success: false, error: 'ช่องทางแจ้งเตือนไม่ถูกต้อง' });
        return;
      }
      const mbrids = Array.isArray(body.mbrids) ? body.mbrids : [];
      const customMessage = typeof body.customMessage === 'string' ? body.customMessage.slice(0, 1000) : undefined;
      const adminSession = verifyAdminBearerToken(req);
      const reqHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'iabslibrary.vercel.app').split(',')[0].trim();
      const reqProto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();

      const result = await dispatchDailyAlertsBatch(supabase, {
        categoryKey,
        mbrids,
        channel: rawChannel as DailyAlertChannel,
        customMessage,
        operatorName: adminSession?.fullName || adminSession?.sub || 'เจ้าหน้าที่ห้องสมุด',
        requestOrigin: `${reqProto}://${reqHost}`,
        recordOpacBell: async (args) => {
          await opacRecordMemberNotification(supabase, args);
        },
      });
      res.status(result.success ? 200 : 400).json(result);
      return;
    }

    if (routePath === '/api/notifications/daily-alerts/templates' && method === 'GET') {
      const loaded = await loadDailyAlertTemplates(supabase);
      res.status(200).json({
        success: true,
        ...loaded,
      });
      return;
    }

    if (routePath === '/api/notifications/daily-alerts/templates' && (method === 'PUT' || method === 'POST')) {
      const body = req.body || {};
      const templatesInput = body.templates ?? body;
      const adminSession = verifyAdminBearerToken(req);
      const saved = await saveDailyAlertTemplates(
        supabase,
        templatesInput,
        adminSession?.fullName || adminSession?.sub || 'เจ้าหน้าที่ห้องสมุด'
      );
      res.status(saved.ok ? 200 : 500).json({
        success: saved.ok,
        nativeTableSynced: saved.nativeTableSynced,
        templates: saved.templates,
        error: saved.error,
      });
      return;
    }

    if (routePath === '/api/notifications/test-send' && method === 'POST') {
      const body = req.body || {};
      const channel = body.channel === 'email' ? 'email' : 'line';
      const templateTitle = String(body.templateTitle || 'แจ้งเตือนห้องสมุด').trim();
      if (channel === 'line') {
        const token = String(body.lineChannelAccessToken || '').trim();
        const provider = body.lineProvider === 'line_notify' ? 'line_notify' : 'messaging_api';
        const recipientId = String(body.lineTestRecipientId || '').trim();
        const renderedLine = String(body.renderedLine || '').trim();
        if (!renderedLine) {
          res.status(400).json({ success: false, message: 'ไม่พบข้อความสำหรับทดสอบส่งผ่าน LINE' });
          return;
        }
        if (token) {
          if (provider === 'line_notify') {
            const lineRes = await fetch('https://notify-api.line.me/api/notify', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ message: `\n${renderedLine}` }).toString(),
            });
            if (!lineRes.ok) {
              const errTxt = await lineRes.text();
              res.status(400).json({
                success: false,
                message: `LINE Notify ตอบกลับผิดพลาด (${lineRes.status}): ${errTxt.slice(0, 120)}`,
              });
              return;
            }
            res.status(200).json({
              success: true,
              mode: 'live',
              message: `ส่งข้อความทดสอบ "${templateTitle}" ผ่าน LINE Notify สำเร็จแล้ว`,
            });
            return;
          }
          if (recipientId) {
            if (!isValidLineUserId(recipientId)) {
              res.status(400).json({
                success: false,
                message: `ค่า "${recipientId}" ไม่ใช่ LINE User ID ที่ถูกต้อง (Messaging API ต้องใช้ User ID ที่ขึ้นต้นด้วยตัว U ยาว 33 ตัวอักษร ไม่ใช่ @ID — ให้นักเรียน/เจ้าหน้าที่ผูกบัญชีผ่าน LINE OA ก่อน)`,
              });
              return;
            }
            const lineRes = await fetch('https://api.line.me/v2/bot/message/push', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ to: recipientId, messages: [{ type: 'text', text: renderedLine }] }),
            });
            if (!lineRes.ok) {
              const errTxt = await lineRes.text();
              res.status(400).json({
                success: false,
                message: `LINE Messaging API ตอบกลับผิดพลาด (${lineRes.status}): ${errTxt.slice(0, 120)}`,
              });
              return;
            }
            res.status(200).json({
              success: true,
              mode: 'live',
              message: `ส่งข้อความทดสอบ "${templateTitle}" ไปยัง LINE User ID (${recipientId}) สำเร็จแล้ว`,
            });
            return;
          }
        }
        res.status(200).json({
          success: true,
          mode: 'preview',
          message: `ตรวจสอบและจำลองข้อความ LINE "${templateTitle}" เรียบร้อยแล้ว (หากต้องการส่งจริงให้ใส่ Token และ LINE User ID)`,
        });
        return;
      }
      const emailRecipient = String(body.emailRecipient || '').trim();
      const renderedSubject = String(body.renderedSubject || '').trim();
      const renderedEmailBody = String(body.renderedEmailBody || '').trim();
      if (!renderedSubject || !renderedEmailBody) {
        res.status(400).json({ success: false, message: 'กรุณาระบุหัวข้อและเนื้อหาอีเมลให้ครบถ้วน' });
        return;
      }
      res.status(200).json({
        success: true,
        mode: 'preview',
        message: `ตรวจสอบและจำลองอีเมล "${templateTitle}" สำหรับ ${emailRecipient || 'สมาชิกตัวอย่าง'} เรียบร้อยแล้ว`,
      });
      return;
    }

    // LINE OA Webhook, LIFF Binding, Rich Menu & Direct Push Routes
    if (routePath.startsWith('/api/line/')) {
      const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
      const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
      const requestOrigin = host
        ? `${proto}://${host}`
        : String(process.env.APP_URL || 'https://iabslibrary.vercel.app').replace(/\/+$/, '');

      if (routePath === '/api/line/config' && method === 'GET') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        res.status(200).json({
          success: true,
          lineEnabled: cfg.lineEnabled,
          lineLiffId: cfg.lineLiffId,
          lineSenderName: cfg.lineSenderName,
          libraryName: cfg.libraryName,
          opacUrl: cfg.opacUrl,
          lineWelcomeTitle: cfg.lineWelcomeTitle,
          lineWelcomeSubtitle: cfg.lineWelcomeSubtitle,
          lineRichMenuId: cfg.lineRichMenuId,
          hasChannelAccessToken: Boolean(cfg.lineChannelAccessToken),
          hasWebhookSecret: Boolean(cfg.lineChannelSecret),
        });
        return;
      }

      if (routePath === '/api/line/webhook' && method === 'POST') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        const signature = req.headers?.['x-line-signature'] as string | undefined;
        const rawCandidate = req.rawBody || JSON.stringify(req.body || {});
        const sigValid =
          verifyLineWebhookSignature(rawCandidate, signature, cfg.lineChannelSecret) ||
          (req.rawBody && verifyLineWebhookSignature(JSON.stringify(req.body || {}), signature, cfg.lineChannelSecret));
        if (!sigValid) {
          res.status(401).json({ success: false, error: 'Invalid LINE webhook signature' });
          return;
        }
        const result = await handleLineWebhookEvents(supabase, req.body || {}, requestOrigin);
        res.status(200).json({ success: true, ...result });
        return;
      }

      if (routePath === '/api/line/status' && method === 'POST') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        const identity = await verifyLineCallerIdentity(
          { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
          cfg
        );
        if (!identity.ok) {
          res.status(401).json({ success: false, error: identity.error });
          return;
        }
        const found = await findMemberByLineUserId(supabase, identity.userId);
        if (!found) {
          res.status(200).json({
            success: true,
            linked: false,
            profile: {
              userId: identity.userId,
              displayName: identity.displayName || '',
              pictureUrl: identity.pictureUrl || '',
              method: identity.method,
            },
            member: null,
            activeLoansCount: 0,
          });
          return;
        }
        const [booksRaw, copyMeta, statusRes] = await Promise.all([
          opacFetchPagedBooks(supabase, 'id, status, accession_no, barcode'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
        ]);
        const safeMem = opacSafeMember(found.member);
        const statuses = statusRes.data || [];
        const activeLoansCount = booksRaw
          .map((b) => opacApplyCopyMeta(b, copyMeta))
          .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem)).length;
        const fullName = `${found.member.pre_name || ''} ${found.member.first_name || ''} ${found.member.last_name || ''}`
          .replace(/^ไม่ระบุ\s*/i, '')
          .trim();
        res.status(200).json({
          success: true,
          linked: true,
          profile: {
            userId: identity.userId,
            displayName: identity.displayName || found.binding.line_display_name || '',
            pictureUrl: identity.pictureUrl || found.binding.line_picture_url || '',
            method: identity.method,
          },
          member: {
            mbrid: Number(found.member.mbrid),
            barcode_nmbr: String(found.member.barcode_nmbr || ''),
            full_name: fullName,
            member_class: [found.member.class, found.member.degree].filter(Boolean).join(' · '),
            line_user_id: identity.userId,
            linked_at: found.binding.linked_at,
          },
          activeLoansCount,
        });
        return;
      }

      if (routePath === '/api/line/bind-member' && method === 'POST') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        const identity = await verifyLineCallerIdentity(
          { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
          cfg
        );
        if (!identity.ok) {
          res.status(401).json({ success: false, error: identity.error });
          return;
        }
        const result = await bindLineUserToMemberByBarcode(
          supabase,
          {
            lineUserId: identity.userId,
            displayName: identity.displayName,
            pictureUrl: identity.pictureUrl,
            barcode: String(req.body?.barcode || ''),
            verifyName: String(req.body?.verifyName || ''),
            linkedVia: identity.method,
          },
          cfg
        );
        if (!result.ok) {
          res.status(result.status).json({ success: false, error: result.error });
          return;
        }
        res.status(200).json({
          success: true,
          member: result.member,
          nativeColumnUpdated: result.nativeColumnUpdated,
        });
        return;
      }

      if (routePath === '/api/line/unlink-member' && method === 'POST') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        const identity = await verifyLineCallerIdentity(
          { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
          cfg
        );
        if (!identity.ok) {
          res.status(401).json({ success: false, error: identity.error });
          return;
        }
        const found = await findMemberByLineUserId(supabase, identity.userId);
        if (found?.member) {
          await saveMemberLineBinding(supabase, {
            mbrid: Number(found.member.mbrid),
            barcode_nmbr: String(found.member.barcode_nmbr || ''),
            line_user_id: '',
            linked_via: identity.method,
          });
        }
        res.status(200).json({ success: true });
        return;
      }

      if (routePath === '/api/line/bindings' && method === 'GET') {
        const [bindingsMap, memRows] = await Promise.all([
          loadMemberLineBindings(supabase),
          vercelFetchAllRows(supabase, 'member'),
        ]);
        const memberById = new Map<number, any>();
        for (const m of memRows) memberById.set(Number(m.mbrid), m);
        const list: any[] = [];
        const seenMbrids = new Set<number>();
        for (const rec of Object.values(bindingsMap)) {
          if (!rec?.line_user_id) continue;
          const m = memberById.get(Number(rec.mbrid));
          seenMbrids.add(Number(rec.mbrid));
          list.push({
            mbrid: Number(rec.mbrid),
            barcode_nmbr: m?.barcode_nmbr || rec.barcode_nmbr || '',
            full_name: m
              ? `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.replace(/^ไม่ระบุ\s*/i, '').trim()
              : rec.barcode_nmbr || `สมาชิก #${rec.mbrid}`,
            class: m?.class || '',
            degree: m?.degree || '',
            line_user_id: rec.line_user_id,
            line_display_name: rec.line_display_name || '',
            linked_at: rec.linked_at || '',
            linked_via: rec.linked_via || 'liff',
          });
        }
        for (const m of memRows) {
          const uid = normalizeLineUserId(m?.line_user_id);
          if (uid && !seenMbrids.has(Number(m.mbrid))) {
            list.push({
              mbrid: Number(m.mbrid),
              barcode_nmbr: m.barcode_nmbr || '',
              full_name: `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.replace(/^ไม่ระบุ\s*/i, '').trim(),
              class: m.class || '',
              degree: m.degree || '',
              line_user_id: uid,
              line_display_name: '',
              linked_at: m.last_change_dt || '',
              linked_via: 'admin',
            });
          }
        }
        list.sort((a, b) => String(b.linked_at || '').localeCompare(String(a.linked_at || '')));
        res.status(200).json({ success: true, total: list.length, bindings: list });
        return;
      }

      if (routePath === '/api/line/rich-menu/deploy' && method === 'POST') {
        const result = await deployDefaultLineRichMenu(
          supabase,
          {
            imageBase64Png: String(req.body?.imageBase64Png || ''),
            channelAccessToken: req.body?.channelAccessToken,
            liffId: req.body?.liffId,
            opacUrl: req.body?.opacUrl,
          },
          requestOrigin
        );
        if (!result.ok) {
          res.status(400).json({ success: false, error: result.error });
          return;
        }
        res.status(200).json({ success: true, richMenuId: result.richMenuId, bindUrl: result.bindUrl });
        return;
      }

      if (routePath === '/api/line/send-member' && method === 'POST') {
        const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
        const token = String(req.body?.lineChannelAccessToken || cfg.lineChannelAccessToken || '').trim();
        const messageText = String(req.body?.message || '').trim();
        if (!messageText) {
          res.status(400).json({ success: false, error: 'กรุณาระบุข้อความที่ต้องการส่ง' });
          return;
        }
        let targetUid = normalizeLineUserId(req.body?.lineUserId);
        const mbrid = req.body?.mbrid ? Number(req.body.mbrid) : 0;
        if (!targetUid && mbrid > 0) {
          const bindings = await loadMemberLineBindings(supabase);
          targetUid = normalizeLineUserId(bindings[String(mbrid)]?.line_user_id);
          if (!targetUid) {
            const { data: mRow } = await supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle();
            targetUid = normalizeLineUserId((mRow as any)?.line_user_id);
          }
        }
        if (!targetUid) {
          res.status(400).json({ success: false, error: 'สมาชิกนี้ยังไม่ได้ผูกบัญชี LINE OA (ยังไม่มี LINE User ID)' });
          return;
        }
        const pushed = await pushLineMessages(token, targetUid, [{ type: 'text', text: messageText }]);
        if (!pushed.ok) {
          res.status(400).json({
            success: false,
            error: `ส่งข้อความ LINE ไม่สำเร็จ (${pushed.status}): ${pushed.error || 'ไม่สามารถติดต่อ LINE API ได้'}`,
          });
          return;
        }
        res.status(200).json({
          success: true,
          to: targetUid,
          message: `ส่งข้อความผ่าน LINE ไปยัง ${targetUid} เรียบร้อยแล้ว`,
        });
        return;
      }
    }

    // 1. GET /api/transaction-types
    if (routePath === '/api/transaction-types' && method === 'GET') {
      const fallbackTypes = [
        { code: '-p', description: 'ชำระค่าปรับ', default_flg: 'Y' },
        { code: '+c', description: 'ค่าปรับ', default_flg: 'N' },
        { code: '-r', description: 'ลดหนี้ / ยกเว้นค่าปรับ', default_flg: 'N' },
      ];
      const { data, error } = await supabase
        .from('transaction_type_dm')
        .select('code, description, default_flg');
      if (error || !Array.isArray(data) || data.length === 0) {
        res.status(200).json({ success: true, types: fallbackTypes, source: 'fallback' });
        return;
      }
      const normalized = data
        .map((r: any) => ({
          code: String(r.code || '').trim(),
          description: String(r.description || '').trim(),
          default_flg: String(r.default_flg || 'N').trim(),
        }))
        .filter((r) => r.code && r.description);
      res.status(200).json({
        success: true,
        types: normalized.length > 0 ? normalized : fallbackTypes,
        source: 'transaction_type_dm',
      });
      return;
    }

    // 2. GET /api/return-cart (exclude shelved + include synthetic crt books)
    if (routePath === '/api/return-cart' && method === 'GET') {
      const [{ data: cfgData }, statusRes, booksRaw] = await Promise.all([
        supabase.from('system_admin_configs').select('config_value').eq('config_key', 'return_cart_logs').maybeSingle(),
        supabase.from('biblio_status_dm').select('code, description'),
        opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, storage_location, category, updated_at'),
      ]);
      const statuses = statusRes.data || [];
      const crtRow = statuses.find((s: any) => String(s.code || '').trim().toLowerCase() === 'crt');
      const crtDesc = String(crtRow?.description || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ').trim();
      const isCrtStatus = (st: unknown) => {
        const s = String(st || '').trim().toLowerCase();
        return s === 'crt' || s === crtDesc.toLowerCase() || s.includes('รถเข็น') || s.includes('รอขึ้นชั้น');
      };
      const rawLogs: any[] = Array.isArray(cfgData?.config_value) ? cfgData.config_value : [];
      const bookById = new Map<string, any>();
      for (const b of booksRaw) bookById.set(String(b.id), b);

      const activeLogs = rawLogs.filter((l: any) => {
        if (!l || l.shelved_at || l.shelvedAt) return false;
        const bk = l.book_id ? bookById.get(String(l.book_id)) : null;
        if (bk) return isCrtStatus(bk.status);
        return isCrtStatus(l.new_status || l.current_status || crtDesc);
      });
      const loggedBookIds = new Set(activeLogs.map((l: any) => String(l.book_id || '')).filter(Boolean));
      for (const b of booksRaw) {
        if (!isCrtStatus(b.status) || loggedBookIds.has(String(b.id))) continue;
        activeLogs.push({
          id: `crt_${b.id}`,
          book_id: b.id,
          title: b.title || '',
          author: b.author || '',
          barcode: opacFormatAcc(b.accession_no || b.barcode) || b.accession_no || b.barcode || b.id,
          accession_no: opacFormatAcc(b.accession_no || b.barcode) || b.accession_no || '',
          call_number: b.call_number || '',
          storage_location: b.storage_location || b.category || '',
          new_status: b.status || crtDesc,
          current_status: b.status || crtDesc,
          returned_at: b.updated_at || new Date().toISOString(),
          operator_name: '-',
          remark: 'รายการค้างบนรถเข็นรอขึ้นชั้น',
        });
      }
      res.status(200).json({ success: true, logs: activeLogs, crtStatus: crtDesc });
      return;
    }

    // 3. GET /api/reservations
    if (routePath === '/api/reservations' && method === 'GET') {
      const mbridFilter = req.query?.mbrid ? parseInt(String(req.query.mbrid), 10) : null;
      let query = supabase.from('biblio_hold').select('*').order('hold_begin_dt', { ascending: false });
      if (mbridFilter && !Number.isNaN(mbridFilter)) query = query.eq('mbrid', mbridFilter);
      const { data: holds } = await query.limit(500);
      const booksRaw = await opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, category');
      const copyBookMap = new Map<number, any>();
      for (const b of booksRaw) {
        const { copyid } = opacResolveBookIds(b);
        if (!copyBookMap.has(copyid)) copyBookMap.set(copyid, b);
      }
      const list = (holds || []).map((h: any) => {
        const b = copyBookMap.get(Number(h.copyid));
        return {
          id: `hold_${h.bibid}_${h.copyid}_${h.holdid}`,
          holdid: Number(h.holdid),
          bibid: Number(h.bibid),
          copyid: Number(h.copyid),
          mbrid: Number(h.mbrid),
          book_id: b?.id || '',
          barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : String(h.copyid),
          title: b?.title || `รายการ #${h.copyid}`,
          call_number: b?.call_number || '',
          status: 'active',
          reserved_at: h.hold_begin_dt || '',
        };
      });
      res.status(200).json({ success: true, reservations: list });
      return;
    }

    // 4. DELETE /api/reservations/:id
    const delResMatch = routePath.match(/^\/api\/reservations\/([^/]+)$/);
    if (delResMatch && method === 'DELETE') {
      const resId = decodeURIComponent(delResMatch[1]).trim();
      const comp = resId.match(/^hold_(\d+)_(\d+)_(\d+)$/);
      let deleted: any[] | null = null;
      if (comp) {
        const r = await supabase
          .from('biblio_hold')
          .delete()
          .eq('bibid', Number(comp[1]))
          .eq('copyid', Number(comp[2]))
          .eq('holdid', Number(comp[3]))
          .select('holdid, mbrid, copyid');
        deleted = r.data;
      } else if (/^\d+$/.test(resId)) {
        const r = await supabase
          .from('biblio_hold')
          .delete()
          .eq('holdid', Number(resId))
          .select('holdid, mbrid, copyid');
        deleted = r.data;
      } else {
        res.status(404).json({ success: false, error: 'ไม่พบรายการจองที่ต้องการยกเลิก' });
        return;
      }
      if (!deleted || deleted.length === 0) {
        res.status(404).json({ success: false, error: 'ไม่พบรายการจองที่ต้องการยกเลิก' });
        return;
      }
      res.status(200).json({ success: true });
      return;
    }

    // 5. GET /api/members/meta
    if (routePath === '/api/members/meta' && method === 'GET') {
      const [clsRes, degRes, matRes, privRes, staffRes, memRows] = await Promise.all([
        supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true }),
        supabase.from('mbr_degree_dm').select('*').order('code', { ascending: true }),
        supabase.from('material_type_dm').select('*').order('code', { ascending: true }),
        supabase.from('checkout_privs').select('*').order('classification', { ascending: true }).order('material_cd', { ascending: true }),
        supabase.from('staff').select('userid, username, first_name, last_name, suspended_flg').order('userid', { ascending: true }),
        vercelFetchAllRows(supabase, 'member', 'class, degree, academy'),
      ]);
      const staffList = (staffRes.data || []).map((s: any) => ({
        staffid: s.userid,
        username: String(s.username || '').trim(),
        fullName: `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim(),
        suspended_flg: s.suspended_flg,
      }));
      const distinctClasses = Array.from(new Set(memRows.map((m) => String(m?.class || '').trim()).filter(Boolean))).sort();
      const distinctDegrees = Array.from(new Set(memRows.map((m) => String(m?.degree || '').trim()).filter(Boolean))).sort();
      const distinctAcademies = Array.from(new Set(memRows.map((m) => String(m?.academy || '').trim()).filter(Boolean))).sort();
      res.status(200).json({
        success: true,
        classifications: clsRes.data || [],
        degrees: degRes.data || [],
        materialTypes: matRes.data || [],
        checkoutPrivs: privRes.data || [],
        staffList,
        distinctClasses,
        distinctDegrees,
        distinctAcademies,
      });
      return;
    }

    // 6. GET /api/members
    if (routePath === '/api/members' && method === 'GET') {
      const [memRows, accRows, booksRaw, copyMeta, statusRes, lineBindings] = await Promise.all([
        vercelFetchAllRows(supabase, 'member'),
        vercelFetchAllRows(supabase, 'member_account', 'mbrid, amount'),
        opacFetchPagedBooks(supabase, 'id, status, accession_no, barcode'),
        vercelLoadCopyMetadata(supabase),
        supabase.from('biblio_status_dm').select('code, description'),
        loadMemberLineBindings(supabase),
      ]);
      const statuses = statusRes.data || [];
      const balanceMap = new Map<number, number>();
      for (const row of accRows) {
        const id = Number(row.mbrid);
        balanceMap.set(id, Number(((balanceMap.get(id) || 0) + Number(row.amount || 0)).toFixed(2)));
      }
      const loanCountMap = new Map<string, number>();
      for (const rawB of booksRaw) {
        if (!opacIsCheckedOut(rawB.status, statuses)) continue;
        const metaB = opacApplyCopyMeta(rawB, copyMeta);
        const bid = String(metaB.borrower_id || '').trim().toLowerCase();
        if (bid) loanCountMap.set(bid, (loanCountMap.get(bid) || 0) + 1);
      }
      let members = memRows.map((raw) => {
        const m = hydrateMemberWithLineBinding(vercelNormalizeMemberRecord(raw), lineBindings);
        const byMbrid = loanCountMap.get(String(m.mbrid)) || 0;
        const byBar = m.barcode_nmbr ? loanCountMap.get(m.barcode_nmbr.toLowerCase()) || 0 : 0;
        return {
          ...m,
          fine_balance: balanceMap.get(m.mbrid) || 0,
          active_loans_count: Math.max(byMbrid, byBar),
        };
      });
      members.sort((a, b) => b.mbrid - a.mbrid);

      const q = String(req.query?.q || '').trim().toLowerCase();
      if (q) {
        members = members.filter((m) =>
          `${m.pre_name} ${m.first_name} ${m.last_name} ${m.nickname || ''} ${m.barcode_nmbr} ${m.username || ''} ${m.home_phone || ''} ${m.degree || ''} ${m.academy || ''} ${m.class || ''} ${m.line_user_id || ''} ${m.line_display_name || ''}`
            .toLowerCase()
            .includes(q)
        );
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ success: true, total: members.length, members });
      return;
    }

    // 7. POST /api/members (Create new member)
    if (routePath === '/api/members' && method === 'POST') {
      const body = req.body || {};
      const firstName = String(body.first_name || '').trim();
      const lastName = String(body.last_name || '').trim();
      const barcodeNmbr = String(body.barcode_nmbr || '').trim();
      if (!firstName || !barcodeNmbr) {
        res.status(400).json({ success: false, error: 'กรุณากรอกรหัสบาร์โค้ด/รหัสสมาชิก และชื่อจริง' });
        return;
      }
      const { data: dupBar } = await supabase
        .from('member')
        .select('mbrid, first_name, last_name')
        .eq('barcode_nmbr', barcodeNmbr)
        .limit(1);
      if (dupBar && dupBar.length > 0) {
        res.status(400).json({
          success: false,
          error: `รหัสสมาชิก/บาร์โค้ด "${barcodeNmbr}" มีอยู่ในระบบแล้ว (${dupBar[0].first_name} ${dupBar[0].last_name})`,
        });
        return;
      }
      const { data: maxRow } = await supabase
        .from('member')
        .select('mbrid')
        .order('mbrid', { ascending: false })
        .limit(1);
      const nextMbrid = maxRow && maxRow.length > 0 ? Number(maxRow[0].mbrid) + 1 : 1;
      const nowStr = opacDbDatetime();
      const classStr = String(body.class || '').trim() || 'นักเรียน';
      const insertRow = {
        mbrid: nextMbrid,
        barcode_nmbr: barcodeNmbr,
        create_dt: nowStr,
        last_change_dt: nowStr,
        last_change_userid: 1,
        last_activity_dt: nowStr,
        pre_name: String(body.pre_name || 'ไม่ระบุ').trim(),
        first_name: firstName,
        last_name: lastName,
        nickname: String(body.nickname || '').trim(),
        sex: String(body.sex || '').trim(),
        age: String(body.age || '').trim().slice(0, 3),
        address: String(body.address || '').trim(),
        home_phone: String(body.home_phone || '').trim().slice(0, 15),
        work_phone: String(body.work_phone || '').trim().slice(0, 15),
        email: String(body.email || '').trim(),
        classification: body.classification !== undefined && body.classification !== '' ? Number(body.classification) : 1,
        class: classStr,
        degree: String(body.degree || '').trim(),
        academy: String(body.academy || '').trim(),
        workplace: String(body.workplace || classStr).trim(),
        is_active: body.is_active === 'N' ? 'N' : 'Y',
        username: firstName,
        password: vercelMd5Hex(String(body.password || barcodeNmbr).trim()),
        image_url: String(body.image_url || '').trim(),
        expdate: body.expdate ? String(body.expdate).slice(0, 10) : opacAddDays(opacBangkokTodayYmd(), 365 * 3),
        nfc: String(body.nfc ?? '').trim(),
      };
      const { data: inserted, error } = await supabase.from('member').insert(insertRow).select('*').single();
      if (error) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      const rawLineUid = String(body.line_user_id || '').trim();
      if (rawLineUid) {
        await saveMemberLineBinding(supabase, {
          mbrid: Number(inserted.mbrid),
          barcode_nmbr: barcodeNmbr,
          line_user_id: rawLineUid,
          linked_via: 'admin',
        });
      }
      const freshBindings = await loadMemberLineBindings(supabase);
      res.status(200).json({
        success: true,
        member: hydrateMemberWithLineBinding(vercelNormalizeMemberRecord(inserted), freshBindings),
      });
      return;
    }

    // 8. POST /api/members/bulk-update
    if (routePath === '/api/members/bulk-update' && method === 'POST') {
      const { mbrids, updates } = req.body || {};
      if (!Array.isArray(mbrids) || mbrids.length === 0) {
        res.status(400).json({ success: false, error: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการ' });
        return;
      }
      const cleanIds = mbrids.map((id: any) => Number(id)).filter((n: number) => !Number.isNaN(n) && n > 0);
      const patch: Record<string, any> = { last_change_dt: opacDbDatetime() };
      if (updates?.is_active !== undefined) patch.is_active = updates.is_active === 'N' ? 'N' : 'Y';
      if (updates?.class !== undefined && String(updates.class).trim() !== '') patch.class = String(updates.class).trim();
      if (updates?.classification !== undefined && updates.classification !== '') patch.classification = Number(updates.classification);
      if (updates?.degree !== undefined && String(updates.degree).trim() !== '') patch.degree = String(updates.degree).trim();
      if (updates?.academy !== undefined && String(updates.academy).trim() !== '') patch.academy = String(updates.academy).trim();
      if (updates?.expdate !== undefined && String(updates.expdate).trim() !== '') patch.expdate = String(updates.expdate).slice(0, 10);
      const { data, error } = await supabase.from('member').update(patch).in('mbrid', cleanIds).select('mbrid');
      if (error) {
        res.status(400).json({ success: false, error: error.message });
        return;
      }
      res.status(200).json({ success: true, updatedCount: data?.length || cleanIds.length });
      return;
    }

    // 9. POST /api/members/batch
    if (routePath === '/api/members/batch' && method === 'POST') {
      const { members: inputMembers, defaultExpdate } = req.body || {};
      if (!Array.isArray(inputMembers) || inputMembers.length === 0) {
        res.status(400).json({ success: false, error: 'ไม่พบรายการสมาชิกสำหรับนำเข้า' });
        return;
      }
      const fallbackExpdate =
        defaultExpdate && String(defaultExpdate).trim()
          ? String(defaultExpdate).trim().slice(0, 10)
          : opacAddDays(opacBangkokTodayYmd(), 365 * 3);
      const existingRows = await vercelFetchAllRows(supabase, 'member', 'mbrid, barcode_nmbr');
      const existingBarcodes = new Set(existingRows.map((r) => String(r.barcode_nmbr || '').trim().toLowerCase()).filter(Boolean));
      let nextMbrid = existingRows.reduce((max, r) => Math.max(max, Number(r.mbrid || 0)), 0) + 1;
      const nowStr = opacDbDatetime();
      const toInsert: any[] = [];
      let skipped = 0;
      const failedItems: any[] = [];
      inputMembers.slice(0, 1000).forEach((raw: any, idx: number) => {
        const barcode = String(raw.barcode_nmbr || '').trim();
        const firstName = String(raw.first_name || '').trim();
        const lastName = String(raw.last_name || '').trim();
        if (!barcode || !firstName) {
          failedItems.push({ row: idx + 1, barcode, name: `${firstName} ${lastName}`.trim(), reason: 'ขาดรหัสสมาชิกหรือชื่อจริง' });
          return;
        }
        if (existingBarcodes.has(barcode.toLowerCase())) {
          skipped++;
          failedItems.push({ row: idx + 1, barcode, name: `${firstName} ${lastName}`.trim(), reason: 'รหัสสมาชิกซ้ำในระบบ' });
          return;
        }
        existingBarcodes.add(barcode.toLowerCase());
        const finalClass = String(raw.class || '').trim() || 'นักเรียน';
        toInsert.push({
          mbrid: nextMbrid++,
          barcode_nmbr: barcode,
          create_dt: nowStr,
          last_change_dt: nowStr,
          last_change_userid: 1,
          last_activity_dt: nowStr,
          pre_name: String(raw.pre_name || 'ไม่ระบุ').trim(),
          first_name: firstName,
          last_name: lastName,
          nickname: String(raw.nickname || '').trim(),
          sex: String(raw.sex || '').trim(),
          age: String(raw.age || '').trim().slice(0, 3),
          address: String(raw.address || '').trim(),
          home_phone: String(raw.home_phone || '').trim().slice(0, 15),
          work_phone: String(raw.work_phone || '').trim().slice(0, 15),
          email: String(raw.email || '').trim(),
          classification: raw.classification ? Number(raw.classification) : 1,
          class: finalClass,
          degree: String(raw.degree || '').trim(),
          academy: String(raw.academy || '').trim(),
          workplace: String(raw.workplace || finalClass).trim(),
          is_active: String(raw.is_active || 'Y').toUpperCase() === 'N' ? 'N' : 'Y',
          username: firstName,
          password: vercelMd5Hex(String(raw.password || barcode).trim()),
          image_url: String(raw.image_url || '').trim(),
          expdate: raw.expdate ? String(raw.expdate).slice(0, 10) : fallbackExpdate,
          nfc: String(raw.nfc ?? '').trim(),
        });
      });
      if (toInsert.length > 0) {
        for (let i = 0; i < toInsert.length; i += 200) {
          const { error } = await supabase.from('member').insert(toInsert.slice(i, i + 200));
          if (error) {
            res.status(400).json({ success: false, error: error.message });
            return;
          }
        }
      }
      res.status(200).json({ success: true, imported: toInsert.length, skipped, failed: failedItems.length, failedItems });
      return;
    }

    // 9.5 POST /api/members/import-template (ExcelJS with Dropdown Validations)
    if (routePath === '/api/members/import-template' && method === 'POST') {
      const body = req.body || {};
      let classOptions: string[] = Array.isArray(body.classOptions)
        ? body.classOptions.map((s: any) => String(s || '').trim()).filter(Boolean)
        : [];
      let degreeOptions: string[] = Array.isArray(body.degreeOptions)
        ? body.degreeOptions.map((s: any) => String(s || '').trim()).filter(Boolean)
        : [];
      if (classOptions.length === 0) {
        const { data: clsRows } = await supabase.from('mbr_classify_dm').select('description').order('code', { ascending: true });
        classOptions = (clsRows || []).map((r: any) => String(r.description || '').trim()).filter(Boolean);
      }
      if (degreeOptions.length === 0) {
        const { data: degRows } = await supabase.from('mbr_degree_dm').select('description').order('code', { ascending: true });
        degreeOptions = (degRows || []).map((r: any) => String(r.description || '').trim()).filter(Boolean);
      }
      const preNameOptions = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง', 'อ.', 'ดร.', 'ไม่ระบุ'];
      const sexOptions = ['ชาย', 'หญิง', 'ไม่ระบุ'];
      if (classOptions.length === 0) classOptions = ['นักเรียน', 'บุคลากร'];
      if (degreeOptions.length === 0) degreeOptions = ['ประถมศึกษาปีที่ 1'];

      const wb = new ExcelJS.Workbook();
      wb.creator = 'IAB Library System';
      wb.created = new Date();
      const ws = wb.addWorksheet('Members_Template');
      const optSheet = wb.addWorksheet('Dropdown_Options', { state: 'hidden' });
      optSheet.getRow(1).values = ['คำนำหน้า', 'เพศ', 'ประเภทสมาชิก', 'ระดับชั้น/ตำแหน่ง'];
      const maxOptLen = Math.max(preNameOptions.length, sexOptions.length, classOptions.length, degreeOptions.length);
      for (let i = 0; i < maxOptLen; i++) {
        optSheet.getRow(i + 2).values = [
          preNameOptions[i] ?? '',
          sexOptions[i] ?? '',
          classOptions[i] ?? '',
          degreeOptions[i] ?? '',
        ];
      }
      ws.columns = [
        { header: 'รหัสสมาชิก (barcode_nmbr)', key: 'barcode_nmbr', width: 24 },
        { header: 'คำนำหน้า (pre_name)', key: 'pre_name', width: 20 },
        { header: 'ชื่อจริง (first_name)', key: 'first_name', width: 20 },
        { header: 'นามสกุล (last_name)', key: 'last_name', width: 20 },
        { header: 'ชื่อเล่น (nickname)', key: 'nickname', width: 16 },
        { header: 'เพศ (sex)', key: 'sex', width: 14 },
        { header: 'อายุ (age)', key: 'age', width: 12 },
        { header: 'ประเภทสมาชิก (class)', key: 'class', width: 26 },
        { header: 'ระดับชั้น/ตำแหน่ง (degree)', key: 'degree', width: 26 },
        { header: 'เบอร์โทรศัพท์ (home_phone)', key: 'home_phone', width: 20 },
        { header: 'อีเมล (email)', key: 'email', width: 24 },
        { header: 'ที่อยู่ (address)', key: 'address', width: 28 },
        { header: 'ลิงก์รูปภาพ (image_url)', key: 'image_url', width: 32 },
        { header: 'รหัสผ่าน OPAC (password)', key: 'password', width: 22 },
        { header: 'Note (nfc)', key: 'nfc', width: 24 },
      ];
      const headerRow = ws.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 24;
      ws.addRow({
        barcode_nmbr: '680001',
        pre_name: 'เด็กชาย',
        first_name: 'สมชาย',
        last_name: 'ใจดี',
        nickname: 'ชาย',
        sex: 'ชาย',
        age: '11',
        class: classOptions[0],
        degree: degreeOptions[0],
        home_phone: '0812345678',
        email: 'somchai@example.com',
        address: 'อ.เมือง จ.ปัตตานี',
        image_url: '',
        password: '',
        nfc: '',
      });
      const preRange = `'Dropdown_Options'!$A$2:$A$${preNameOptions.length + 1}`;
      const sexRange = `'Dropdown_Options'!$B$2:$B$${sexOptions.length + 1}`;
      const clsRange = `'Dropdown_Options'!$C$2:$C$${classOptions.length + 1}`;
      const degRange = `'Dropdown_Options'!$D$2:$D$${degreeOptions.length + 1}`;
      for (let rowIdx = 2; rowIdx <= 500; rowIdx++) {
        ws.getCell(`B${rowIdx}`).dataValidation = { type: 'list', allowBlank: true, formulae: [preRange] };
        ws.getCell(`F${rowIdx}`).dataValidation = { type: 'list', allowBlank: true, formulae: [sexRange] };
        ws.getCell(`H${rowIdx}`).dataValidation = { type: 'list', allowBlank: true, formulae: [clsRange] };
        ws.getCell(`I${rowIdx}`).dataValidation = { type: 'list', allowBlank: true, formulae: [degRange] };
      }
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const buffer = await wb.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader(
        'Content-Disposition',
        "attachment; filename*=UTF-8''%E0%B9%81%E0%B8%9A%E0%B8%9A%E0%B8%9F%E0%B8%AD%E0%B8%A3%E0%B9%8C%E0%B8%A1%E0%B8%99%E0%B8%B3%E0%B9%80%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%82%E0%B9%89%E0%B8%AD%E0%B8%A1%E0%B8%B9%E0%B8%A5%E0%B8%AA%E0%B8%A1%E0%B8%B2%E0%B8%8A%E0%B8%B4%E0%B8%81.xlsx"
      );
      res.status(200).send(Buffer.from(buffer));
      return;
    }

    // 10. POST /api/members/print-report (full Express parity)
    if (routePath === '/api/members/print-report' && method === 'POST') {
      const rawIds: any[] = Array.isArray(req.body?.mbrids) ? req.body.mbrids : [];
      const cleanIds = Array.from(new Set(rawIds.map((v) => parseInt(String(v), 10)).filter((n) => !Number.isNaN(n) && n > 0))).slice(0, 200);
      if (cleanIds.length === 0) {
        res.status(400).json({ success: false, error: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการเพื่อพิมพ์เอกสาร' });
        return;
      }
      const [membersRes, histRes, accRes, booksRaw, copyMeta, statusRes, staffRes, dmgCfgRes, printLibCal] = await Promise.all([
        supabase.from('member').select('*').in('mbrid', cleanIds),
        supabase.from('biblio_status_hist').select('*').in('mbrid', cleanIds).order('status_begin_dt', { ascending: false }).limit(2000),
        supabase.from('member_account').select('*').in('mbrid', cleanIds).order('transid', { ascending: false }).limit(2000),
        opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, storage_location, category, library_branch'),
        vercelLoadCopyMetadata(supabase),
        supabase.from('biblio_status_dm').select('code, description'),
        supabase.from('staff').select('userid, username, first_name, last_name'),
        supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_damage_lost').maybeSingle(),
        opacFetchLibraryCalendar(supabase),
      ]);
      const statuses = statusRes.data || [];
      const stMap = new Map<string, string>();
      for (const s of statuses) stMap.set(String(s.code || '').toLowerCase(), String(s.description || ''));
      const staffMap = new Map<number, string>();
      for (const s of staffRes.data || []) staffMap.set(Number(s.userid), `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || ''));
      const bookByCopyId = new Map<number, any>();
      const allBooks = booksRaw.map((rawB) => {
        const b = opacApplyCopyMeta(rawB, copyMeta);
        const { copyid } = opacResolveBookIds(b);
        if (copyid > 0 && !bookByCopyId.has(copyid)) bookByCopyId.set(copyid, b);
        return b;
      });
      const rawDmg = dmgCfgRes.data?.config_value;
      const allDmg: any[] = Array.isArray(rawDmg) ? rawDmg : Array.isArray((rawDmg as any)?.records) ? (rawDmg as any).records : [];
      const todayYmd = opacBangkokTodayYmd();

      const reports = (membersRes.data || []).map((rawM: any) => {
        const m = vercelNormalizeMemberRecord(rawM);
        const safeMem = opacSafeMember(rawM);
        const accounts = (accRes.data || []).filter((a: any) => Number(a.mbrid) === m.mbrid);
        const history = (histRes.data || [])
          .filter((h: any) => Number(h.mbrid) === m.mbrid)
          .map((h: any) => {
            const b = bookByCopyId.get(Number(h.copyid));
            const cd = String(h.status_cd || '').trim().toLowerCase();
            return {
              ...h,
              status_cd: cd,
              status_description: cd === 'rnw' ? 'ยืมต่อ' : stMap.get(cd) || cd,
              book_title: b?.title || `รายการทรัพยากร #${h.copyid}`,
              book_barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : String(h.copyid),
              operator_name: (h.user_id ? staffMap.get(Number(h.user_id)) : '') || '-',
            };
          });
        const activeLoans = allBooks
          .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem))
          .map((b) => {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            const overdueDays = dueYmd && todayYmd > dueYmd ? opacCountOverdueFineDays(dueYmd, todayYmd, printLibCal, b.library_branch) : 0;
            const rate = Number(b.fine_per_day ?? 1) || 1;
            return {
              ...b,
              barcode: opacFormatAcc(b.accession_no || b.barcode) || b.barcode || b.id,
              overdue_days: overdueDays,
              estimated_fine: Number((overdueDays * rate).toFixed(2)),
            };
          });
        const damageLostRecords = allDmg.filter((d: any) => Number(d?.mbrid) === m.mbrid);
        const fineBalance = Number(accounts.reduce((s: number, a: any) => s + Number(a.amount || 0), 0).toFixed(2));
        return {
          member: m,
          history,
          accounts,
          fineBalance,
          activeLoans,
          damageLostRecords,
          damageLostReports: damageLostRecords,
        };
      });
      res.status(200).json({ success: true, reports });
      return;
    }

    // 11. Single-member sub-routes: /api/members/:mbrid[/:sub[/:subId]]
    const memberRouteMatch = routePath.match(/^\/api\/members\/(\d+)(?:\/([a-z-]+)(?:\/(\d+))?)?$/i);
    if (memberRouteMatch) {
      const mbrid = parseInt(memberRouteMatch[1], 10);
      const subAction = String(memberRouteMatch[2] || '').toLowerCase();
      const subId = memberRouteMatch[3] ? parseInt(memberRouteMatch[3], 10) : null;

      // 11a. GET /api/members/:mbrid
      if (!subAction && method === 'GET') {
        res.setHeader('Cache-Control', 'no-store');
        const [{ data: mData, error: mErr }, lineBindings] = await Promise.all([
          supabase.from('member').select('*').eq('mbrid', mbrid).single(),
          loadMemberLineBindings(supabase),
        ]);
        if (mErr || !mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิกนี้ในระบบ' });
          return;
        }
        const member = hydrateMemberWithLineBinding(vercelNormalizeMemberRecord(mData), lineBindings);
        const safeMem = opacSafeMember(mData);
        const [booksRaw, copyMeta, statusRes, histRes, accRes, holdsRes, staffRes, privConfig, memberLibCal] = await Promise.all([
          opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, category, resource_type, storage_location, cover_image'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
          supabase.from('biblio_status_hist').select('*').eq('mbrid', mbrid).order('status_begin_dt', { ascending: false }).limit(200),
          supabase.from('member_account').select('*').eq('mbrid', mbrid).order('transid', { ascending: false }),
          supabase.from('biblio_hold').select('*').eq('mbrid', mbrid).order('hold_begin_dt', { ascending: false }),
          supabase.from('staff').select('userid, username, first_name, last_name'),
          vercelResolvePrivilege(supabase, member),
          opacFetchLibraryCalendar(supabase),
        ]);
        const accounts = accRes.data || [];
        const statuses = statusRes.data || [];
        const todayYmd = opacBangkokTodayYmd();
        const latestHistByCopyId = new Map<number, any>();
        for (const h of histRes.data || []) {
          const cid = Number(h.copyid);
          if (cid && !latestHistByCopyId.has(cid)) latestHistByCopyId.set(cid, h);
        }
        const copyIdBookMap = new Map<number, any>();
        const activeLoans: any[] = [];
        for (const rawB of booksRaw) {
          let b = opacApplyCopyMeta(rawB, copyMeta);
          const { copyid } = opacResolveBookIds(b);
          if (opacIsCheckedOut(b.status, statuses) && !opacLoanMatchesMember(b, safeMem)) {
            const hasBorrowerMeta = Boolean(String(b.borrower_id || '').trim() || String(b.borrower_name || '').trim());
            const latestHist = !hasBorrowerMeta ? latestHistByCopyId.get(copyid) : null;
            const scd = String(latestHist?.status_cd || '').trim().toLowerCase();
            if (latestHist && (scd === 'out' || scd === 'rnw')) {
              b = {
                ...b,
                borrower_id: String(member.mbrid),
                due_date: opacNormalizeYmd(latestHist.due_back_dt) || b.due_date || '',
                checkout_date: opacNormalizeYmd(latestHist.status_begin_dt) || b.checkout_date || '',
                renewal_count: Number(latestHist.renewal_count ?? b.renewal_count ?? 0),
              };
            }
          }
          if (!copyIdBookMap.has(copyid)) copyIdBookMap.set(copyid, b);
          const rawAccDigits = String(b.accession_no || b.barcode || '').replace(/\D/g, '');
          if (rawAccDigits.length > 0 && rawAccDigits.length <= 10) {
            const parsedNum = parseInt(rawAccDigits, 10);
            if (parsedNum > 0 && !Number.isNaN(parsedNum) && !copyIdBookMap.has(parsedNum)) {
              copyIdBookMap.set(parsedNum, b);
            }
          }
          if (b.id) {
            const idHash = opacHashPositiveInt(String(b.id));
            if (!copyIdBookMap.has(idHash)) copyIdBookMap.set(idHash, b);
          }
          if (opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem)) {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            const overdueDays =
              dueYmd && todayYmd > dueYmd
                ? opacCountOverdueFineDays(dueYmd, todayYmd, memberLibCal, b.library_branch)
                : 0;
            const dailyRate =
              b.fine_per_day !== null && b.fine_per_day !== undefined && !Number.isNaN(Number(b.fine_per_day))
                ? Number(b.fine_per_day)
                : Number(privConfig.finePerDay ?? 1);
            const formattedAcc = opacFormatAcc(b.accession_no || b.barcode);
            activeLoans.push({
              ...b,
              accession_no: formattedAcc || b.accession_no || '',
              barcode: formattedAcc || b.barcode || b.accession_no || b.id,
              storage_location: b.storage_location || b.category || '-',
              checked_out_by: b.checked_out_by || '-',
              overdue_days: overdueDays,
              estimated_fine: Number((overdueDays * dailyRate).toFixed(2)),
              daily_rate: dailyRate,
            });
          }
        }
        const staffMap = new Map<number, string>();
        const staffIdByName = new Map<string, number>();
        for (const s of staffRes.data || []) {
          const full = `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '');
          staffMap.set(Number(s.userid), full);
          if (full) staffIdByName.set(full.toLowerCase(), Number(s.userid));
          if (s.username) staffIdByName.set(String(s.username).trim().toLowerCase(), Number(s.userid));
        }
        const statusDescMap = new Map<string, string>();
        for (const st of statuses) {
          statusDescMap.set(String(st.code || '').trim().toLowerCase(), String(st.description || '').trim());
        }
        const history: any[] = (histRes.data || []).map((h: any) => {
          const b = copyIdBookMap.get(Number(h.copyid));
          const cd = String(h.status_cd || '').trim().toLowerCase();
          return {
            ...h,
            status_cd: cd,
            status_description: cd === 'rnw' ? 'ยืมต่อ' : statusDescMap.get(cd) || cd,
            book_id: b?.id || '',
            book_title: b?.title || `รายการทรัพยากร #${h.copyid}`,
            book_author: b?.author || '',
            book_barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.accession_no || b.barcode || String(h.copyid) : String(h.copyid),
            call_number: b?.call_number || '',
            storage_location: b?.storage_location || b?.category || '-',
            resource_type: b?.resource_type || '-',
            operator_name: (h.user_id ? staffMap.get(Number(h.user_id)) : '') || b?.checked_out_by || '-',
          };
        });
        // Self-heal any currently active loan missing its 'out' record in biblio_status_hist
        const existingOutBookIds = new Set<string>();
        const existingOutCopyIds = new Set<number>();
        for (const h of history) {
          if (h.status_cd === 'out' || h.status_cd === 'rnw') {
            if (h.book_id) existingOutBookIds.add(String(h.book_id));
            if (h.copyid) existingOutCopyIds.add(Number(h.copyid));
          }
        }
        const missingOutRows: any[] = [];
        for (const loan of activeLoans) {
          const { bibid, copyid } = opacResolveBookIds(loan);
          if (existingOutBookIds.has(String(loan.id)) || existingOutCopyIds.has(copyid)) continue;
          const checkoutDt = loan.updated_at
            ? opacDbDatetime(loan.updated_at)
            : `${opacNormalizeYmd(loan.checkout_date) || todayYmd} 09:00:00`;
          const dueYmd = opacNormalizeYmd(loan.due_date) || '';
          const dueBackDt = dueYmd ? `${dueYmd} 00:00:00` : null;
          const opName = String(loan.checked_out_by || '').trim();
          const opUserId = opName && opName !== '-' ? staffIdByName.get(opName.toLowerCase()) ?? null : null;
          const synthRow = {
            bibid,
            copyid,
            status_cd: 'out',
            status_begin_dt: checkoutDt,
            due_back_dt: dueBackDt,
            mbrid,
            renewal_count: Number(loan.renewal_count || 0),
            user_id: opUserId,
          };
          missingOutRows.push(synthRow);
          history.push({
            ...synthRow,
            status_description: statusDescMap.get('out') || 'ถูกยืมออก',
            book_id: loan.id || '',
            book_title: loan.title || `รายการทรัพยากร #${copyid}`,
            book_author: loan.author || '',
            book_barcode: loan.barcode || loan.accession_no || String(copyid),
            call_number: loan.call_number || '',
            storage_location: loan.storage_location || loan.category || '-',
            resource_type: loan.resource_type || '-',
            operator_name: (opUserId ? staffMap.get(opUserId) : '') || opName || '-',
          });
        }
        if (missingOutRows.length > 0) {
          history.sort((a, b) => String(b.status_begin_dt || '').localeCompare(String(a.status_begin_dt || '')));
          void supabase.from('biblio_status_hist').insert(missingOutRows).then(() => {}, () => {});
        }
        const fineBalance = Number(accounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
        const reservations = (holdsRes.data || []).map((h: any) => {
          const b = copyIdBookMap.get(Number(h.copyid));
          const reservedYmd = opacNormalizeYmd(h.hold_begin_dt) || todayYmd;
          return {
            id: `hold_${h.bibid}_${h.copyid}_${h.holdid}`,
            holdid: Number(h.holdid),
            bibid: Number(h.bibid),
            copyid: Number(h.copyid),
            mbrid,
            member_name: safeMem.fullName,
            member_barcode: member.barcode_nmbr,
            member_class: privConfig.classifyDescription,
            book_id: b?.id || '',
            barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : String(h.copyid),
            title: b?.title || `รายการ #${h.copyid}`,
            call_number: b?.call_number || '',
            book_author: b?.author || '',
            status: 'active',
            reserved_at: h.hold_begin_dt || '',
            expires_at: opacAddDays(reservedYmd, 7),
            is_checked_out: b ? opacIsCheckedOut(b.status, statuses) : false,
          };
        });
        let lostItems: any[] = [];
        let billingNotices: any[] = [];
        let billingReceipts: any[] = [];
        try {
          const lostData = await buildMemberLostItemsData({
            supabase,
            mbrid,
            member,
            accounts,
          });
          lostItems = lostData.lostItems;
          billingNotices = lostData.billingNotices;
          billingReceipts = lostData.billingReceipts;
        } catch {}

        res.status(200).json({
          success: true,
          member: {
            ...member,
            fine_balance: fineBalance,
            active_loans_count: activeLoans.length,
            active_reservations_count: reservations.length,
          },
          activeLoans,
          history,
          accounts,
          fineBalance,
          privileges: privConfig,
          privilegeMatrix: privConfig.matrix || [],
          reservations,
          lostItems,
          billingNotices,
          billingReceipts,
        });
        return;
      }

      // 11b. PUT /api/members/:mbrid
      if (!subAction && method === 'PUT') {
        const body = req.body || {};
        const updatePayload: Record<string, any> = { last_change_dt: opacDbDatetime() };
        const allowedFields = [
          'barcode_nmbr', 'pre_name', 'first_name', 'last_name', 'nickname', 'sex', 'age',
          'address', 'home_phone', 'work_phone', 'email', 'classification', 'class',
          'degree', 'academy', 'workplace', 'is_active', 'username', 'image_url', 'expdate', 'nfc',
        ];
        for (const key of allowedFields) {
          if (body[key] !== undefined) {
            if (key === 'classification') updatePayload[key] = Number(body[key] || 1);
            else if (key === 'is_active') updatePayload[key] = body[key] === 'N' ? 'N' : 'Y';
            else if (key === 'expdate') updatePayload[key] = body[key] ? String(body[key]).slice(0, 10) : null;
            else if (key === 'home_phone' || key === 'work_phone') updatePayload[key] = String(body[key] || '').trim().slice(0, 15);
            else if (key === 'age') updatePayload[key] = String(body[key] || '').trim().slice(0, 3);
            else if (key === 'first_name') {
              updatePayload.first_name = String(body.first_name ?? '').trim();
              updatePayload.username = String(body.first_name ?? '').trim();
            } else updatePayload[key] = String(body[key] ?? '').trim();
          }
        }
        if (body.password !== undefined && String(body.password).trim() !== '') {
          updatePayload.password = vercelMd5Hex(String(body.password).trim());
        }
        const { data: updated, error } = await supabase
          .from('member')
          .update(updatePayload)
          .eq('mbrid', mbrid)
          .select('*')
          .single();
        if (error) {
          res.status(400).json({ success: false, error: error.message });
          return;
        }
        if (body.line_user_id !== undefined) {
          const rawLineUid = String(body.line_user_id || '').trim();
          if (rawLineUid && !isValidLineUserId(rawLineUid)) {
            res.status(400).json({
              success: false,
              error: 'รูปแบบ LINE User ID ไม่ถูกต้อง (ต้องขึ้นต้นด้วยตัว U ยาว 33 ตัวอักษร หรือปล่อยว่างเพื่อยกเลิกการผูก)',
            });
            return;
          }
          await saveMemberLineBinding(supabase, {
            mbrid,
            barcode_nmbr: String(updated.barcode_nmbr || body.barcode_nmbr || '').trim(),
            line_user_id: rawLineUid,
            linked_via: 'admin',
          });
        }
        const freshBindings = await loadMemberLineBindings(supabase);
        res.status(200).json({
          success: true,
          member: hydrateMemberWithLineBinding(vercelNormalizeMemberRecord(updated), freshBindings),
        });
        return;
      }

      // 11c. DELETE /api/members/:mbrid (block if active checked-out loans exist)
      if (!subAction && method === 'DELETE') {
        const [{ data: mData }, booksRaw, copyMeta, statusRes] = await Promise.all([
          supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle(),
          opacFetchPagedBooks(supabase, 'id, title, status, accession_no, barcode'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
        ]);
        if (mData) {
          const safeMem = opacSafeMember(mData);
          const statuses = statusRes.data || [];
          const activeLoansCount = booksRaw
            .map((b) => opacApplyCopyMeta(b, copyMeta))
            .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem)).length;
          if (activeLoansCount > 0) {
            res.status(400).json({
              success: false,
              error: `ไม่สามารถลบสมาชิกนี้ได้ เนื่องจากยังมีหนังสือที่ยืมค้างอยู่ ${activeLoansCount} เล่ม กรุณารับคืนหนังสือให้ครบก่อน`,
            });
            return;
          }
        }
        await Promise.all([
          supabase.from('member_account').delete().eq('mbrid', mbrid),
          supabase.from('biblio_status_hist').delete().eq('mbrid', mbrid),
          supabase.from('biblio_hold').delete().eq('mbrid', mbrid),
        ]);
        const { error } = await supabase.from('member').delete().eq('mbrid', mbrid);
        if (error) {
          res.status(400).json({ success: false, error: error.message });
          return;
        }
        res.status(200).json({ success: true });
        return;
      }

      // 11d. POST /api/members/:mbrid/checkout (full validation + holiday-aware due date)
      if (subAction === 'checkout' && method === 'POST') {
        const { data: mData } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
        if (!mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
          return;
        }
        const member = vercelNormalizeMemberRecord(mData);
        const safeMem = opacSafeMember(mData);
        if (member.is_active === 'N') {
          res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกระงับการใช้งาน ไม่สามารถยืมหนังสือได้' });
          return;
        }
        const { code, dueDate, finePerDay, operatorName, operatorUsername, overrideLimit } = req.body || {};
        const rawCode = String(code || '').trim();
        if (!rawCode) {
          res.status(400).json({ success: false, error: 'กรุณาสแกนหรือระบุรหัสบาร์โค้ด / เลขทะเบียนหนังสือ' });
          return;
        }
        const formattedAcc = opacFormatAcc(rawCode);
        const strippedZero = rawCode.replace(/^0+/, '');
        const candidates = Array.from(new Set([rawCode, formattedAcc, strippedZero].filter(Boolean)));
        let targetBook: any = null;
        for (const col of ['accession_no', 'barcode', 'id']) {
          const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
          if (data && data.length > 0) {
            targetBook = data[0];
            break;
          }
        }
        if (!targetBook) {
          res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในฐานข้อมูล` });
          return;
        }
        const { bibid, copyid } = opacResolveBookIds(targetBook);
        const [statusRes, copyMeta, priv, accRes, booksRaw, holdRes, checkoutCal] = await Promise.all([
          supabase.from('biblio_status_dm').select('code, description'),
          vercelLoadCopyMetadata(supabase),
          vercelResolvePrivilege(supabase, member, targetBook),
          supabase.from('member_account').select('amount').eq('mbrid', mbrid),
          opacFetchPagedBooks(supabase, 'id, status, accession_no, barcode'),
          supabase.from('biblio_hold').select('*').eq('copyid', copyid).order('hold_begin_dt', { ascending: true }),
          opacFetchLibraryCalendar(supabase),
        ]);
        const statuses = statusRes.data || [];
        if (opacIsCheckedOut(targetBook.status, statuses)) {
          res.status(400).json({ success: false, error: `หนังสือ "${targetBook.title}" มีสถานะถูกยืมออกอยู่` });
          return;
        }
        if (!overrideLimit) {
          const fineBalance = Number((accRes.data || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          if (fineBalance > 0.009) {
            res.status(400).json({
              success: false,
              error: `สมาชิกมียอดค่าปรับค้างชำระ ${fineBalance.toFixed(2)} บาท กรุณาชำระค่าปรับก่อนยืมหนังสือ`,
            });
            return;
          }
          if (priv.checkoutLimit <= 0 || priv.loanDays <= 0) {
            res.status(400).json({ success: false, error: 'สมาชิกไม่มีสิทธิ์ยืมทรัพยากรประเภทนี้' });
            return;
          }
          const activeLoansCount = booksRaw
            .map((b) => opacApplyCopyMeta(b, copyMeta))
            .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem)).length;
          if (activeLoansCount >= priv.checkoutLimit) {
            res.status(400).json({
              success: false,
              error: `สมาชิกยืมหนังสือครบตามสิทธิ์แล้ว (${activeLoansCount}/${priv.checkoutLimit} เล่ม)`,
            });
            return;
          }
          const activeHolds = holdRes.data || [];
          if (activeHolds.length > 0 && Number(activeHolds[0].mbrid) !== mbrid) {
            res.status(400).json({
              success: false,
              error: `หนังสือ "${targetBook.title}" ถูกจองไว้โดยสมาชิกรายอื่น (คิวแรก mbrid #${activeHolds[0].mbrid})`,
            });
            return;
          }
        }
        const outRow = statuses.find((s: any) => String(s.code || '').trim().toLowerCase() === 'out');
        const outStatus = String(outRow?.description || 'ถูกยืมออก').trim();
        const todayYmd = opacBangkokTodayYmd();
        const normalizedDue =
          opacNormalizeYmd(dueDate) ||
          opacCalculateDueDateWithCalendar(todayYmd, priv.loanDays, checkoutCal, targetBook.library_branch);
        const rate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay)) ? Number(finePerDay) : priv.finePerDay;
        const fullName = safeMem.fullName;
        const borrowerGrade = member.academy || member.degree || member.class || '';
        const opName = String(operatorName || operatorUsername || 'เจ้าหน้าที่ห้องสมุด').trim();
        const nowIso = new Date().toISOString();
        const accKey = opacFormatAcc(targetBook.accession_no || targetBook.barcode);
        const existingEntry =
          copyMeta[targetBook.id] || (accKey ? copyMeta[`acc_${accKey}`] : undefined) || {};
        const metaEntry = {
          ...existingEntry,
          borrower_name: fullName,
          borrower_grade: borrowerGrade,
          borrower_id: String(mbrid),
          checkout_date: todayYmd,
          due_date: normalizedDue,
          fine_per_day: rate,
          checked_out_by: opName,
          renewal_count: 0,
          updated_at: nowIso,
        };
        copyMeta[targetBook.id] = metaEntry;
        if (accKey) copyMeta[`acc_${accKey}`] = metaEntry;
        const staffUserId = await vercelResolveStaffUserId(supabase, operatorUsername, opName);
        const statusBeginDt = opacDbDatetime(nowIso);
        const [, , , , histInsertRes] = await Promise.all([
          vercelSaveCopyMetadata(supabase, copyMeta),
          supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', targetBook.id),
          supabase.from('book_customizations').upsert({ id: targetBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' }),
          supabase.from('biblio_hold').delete().eq('mbrid', mbrid).eq('copyid', copyid),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'out',
            status_begin_dt: statusBeginDt,
            due_back_dt: `${normalizedDue} 00:00:00`,
            mbrid,
            renewal_count: 0,
            user_id: staffUserId,
          }),
          supabase.from('member').update({ last_activity_dt: statusBeginDt }).eq('mbrid', mbrid),
        ]);
        if (histInsertRes?.error) {
          console.warn('[POST /api/members/:mbrid/checkout] biblio_status_hist insert warning:', histInsertRes.error.message);
        }
        vercelPatchOpacBooksCache(targetBook.id, { status: outStatus, updated_at: nowIso });
        void opacRecordMemberNotification(supabase, {
          mbrid,
          type: 'checkout',
          severity: 'info',
          title: 'แจ้งเตือนการยืมหนังสือออก',
          message: `ยืมหนังสือ "${targetBook.title || targetBook.id}" เรียบร้อยแล้ว กำหนดส่งคืน ${normalizedDue}`,
          bookId: targetBook.id,
          bookTitle: targetBook.title || '',
        }).catch(() => {});
        const formattedBookAcc = accKey || targetBook.accession_no || targetBook.barcode || targetBook.id;
        res.status(200).json({
          success: true,
          book: {
            ...targetBook,
            accession_no: formattedBookAcc,
            barcode: formattedBookAcc,
            status: outStatus,
            ...metaEntry,
            overdue_days: 0,
            estimated_fine: 0,
            daily_rate: rate,
            updated_at: nowIso,
          },
          historyEntry: {
            bibid,
            copyid,
            status_cd: 'out',
            status_description: outStatus,
            status_begin_dt: statusBeginDt,
            due_back_dt: `${normalizedDue} 00:00:00`,
            mbrid,
            renewal_count: 0,
            user_id: staffUserId,
            book_id: targetBook.id,
            book_title: targetBook.title || '',
            book_author: targetBook.author || '',
            book_barcode: formattedBookAcc,
            call_number: targetBook.call_number || '',
            storage_location: targetBook.storage_location || targetBook.category || '-',
            resource_type: targetBook.resource_type || '-',
            operator_name: opName,
          },
          appliedPrivilege: priv,
        });
        return;
      }

      // 11e. POST /api/members/:mbrid/renew (hold check + holiday-aware due date)
      if (subAction === 'renew' && method === 'POST') {
        const { bookId, newDueDate } = req.body || {};
        if (!bookId) {
          res.status(400).json({ success: false, error: 'ข้อมูลสำหรับยืมต่อไม่ครบถ้วน' });
          return;
        }
        const [{ data: bData }, { data: mData }, copyMeta, renewCal] = await Promise.all([
          supabase.from('books').select('*').eq('id', String(bookId)).maybeSingle(),
          supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle(),
          vercelLoadCopyMetadata(supabase),
          opacFetchLibraryCalendar(supabase),
        ]);
        if (!bData) {
          res.status(404).json({ success: false, error: 'ไม่พบหนังสือรายการนี้' });
          return;
        }
        const existingBook = opacApplyCopyMeta(bData, copyMeta);
        const { bibid, copyid } = opacResolveBookIds(existingBook);
        const [{ data: holdsOnCopy }, priv] = await Promise.all([
          supabase.from('biblio_hold').select('mbrid').eq('copyid', copyid).neq('mbrid', mbrid).limit(1),
          vercelResolvePrivilege(supabase, mData ? vercelNormalizeMemberRecord(mData) : { mbrid, classification: 1 }, existingBook),
        ]);
        if (holdsOnCopy && holdsOnCopy.length > 0) {
          res.status(400).json({ success: false, error: 'ไม่สามารถยืมต่อได้ เนื่องจากมีสมาชิกรายอื่นจองหนังสือเล่มนี้อยู่' });
          return;
        }
        const currentRenewCount = Number(existingBook.renewal_count || 0);
        if (priv.renewalLimit <= 0 || currentRenewCount >= priv.renewalLimit) {
          res.status(400).json({ success: false, error: `หนังสือเล่มนี้ยืมต่อครบสิทธิ์แล้ว (${currentRenewCount}/${priv.renewalLimit} ครั้ง)` });
          return;
        }
        const todayYmd = opacBangkokTodayYmd();
        const curDue = opacNormalizeYmd(existingBook.due_date) || todayYmd;
        const baseYmd = curDue > todayYmd ? curDue : todayYmd;
        const nextDue =
          opacNormalizeYmd(newDueDate) ||
          opacCalculateDueDateWithCalendar(baseYmd, priv.loanDays, renewCal, existingBook.library_branch);
        const nextRenewalCount = currentRenewCount + 1;
        const nowIso = new Date().toISOString();
        const accKey = opacFormatAcc(existingBook.accession_no || existingBook.barcode);
        const updatedMeta = { ...(copyMeta[existingBook.id] || {}), due_date: nextDue, renewal_count: nextRenewalCount, updated_at: nowIso };
        copyMeta[existingBook.id] = updatedMeta;
        if (accKey) copyMeta[`acc_${accKey}`] = updatedMeta;
        const renewStaffId = await vercelResolveStaffUserId(supabase, req.body?.operatorUsername, req.body?.operatorName);
        const renewDt = opacDbDatetime(nowIso);
        const [, renewHistRes] = await Promise.all([
          vercelSaveCopyMetadata(supabase, copyMeta),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'rnw',
            status_begin_dt: renewDt,
            due_back_dt: `${nextDue} 00:00:00`,
            mbrid,
            renewal_count: nextRenewalCount,
            user_id: renewStaffId,
          }),
          supabase.from('member').update({ last_activity_dt: renewDt }).eq('mbrid', mbrid),
        ]);
        if (renewHistRes?.error) {
          console.warn('[POST /api/members/:mbrid/renew] biblio_status_hist insert warning:', renewHistRes.error.message);
        }
        res.status(200).json({
          success: true,
          book: { ...existingBook, due_date: nextDue, renewal_count: nextRenewalCount },
          renewalCount: nextRenewalCount,
          dueDate: nextDue,
          appliedPrivilege: priv,
        });
        return;
      }

      // 11f. POST /api/members/:mbrid/reserve (active check + duplicate guard + dynamic holdMaxDays)
      if (subAction === 'reserve' && method === 'POST') {
        const { data: mData } = await supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle();
        if (!mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
          return;
        }
        if (String(mData.is_active || 'Y').toUpperCase() === 'N') {
          res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกระงับการใช้งาน ไม่สามารถจองหนังสือได้' });
          return;
        }
        const { code, bookId } = req.body || {};
        const rawCode = String(code || bookId || '').trim();
        if (!rawCode) {
          res.status(400).json({ success: false, error: 'กรุณาระบุรหัสหนังสือที่ต้องการจอง' });
          return;
        }
        const formattedAcc = opacFormatAcc(rawCode);
        const candidates = Array.from(new Set([rawCode, formattedAcc, rawCode.replace(/^0+/, '')].filter(Boolean)));
        let targetBook: any = null;
        for (const col of ['id', 'accession_no', 'barcode']) {
          const { data } = await supabase.from('books').select('*').in(col, candidates).limit(1);
          if (data && data.length > 0) {
            targetBook = data[0];
            break;
          }
        }
        if (!targetBook) {
          res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในระบบ` });
          return;
        }
        const { bibid, copyid } = opacResolveBookIds(targetBook);
        const [{ data: dupHolds }, { data: libCfgRow }, { data: setRows }] = await Promise.all([
          supabase.from('biblio_hold').select('holdid').eq('copyid', copyid).eq('mbrid', mbrid).limit(1),
          supabase.from('system_admin_configs').select('config_value').eq('config_key', 'library_settings').maybeSingle(),
          supabase.from('settings').select('hold_max_days').limit(1),
        ]);
        if (dupHolds && dupHolds.length > 0) {
          res.status(400).json({ success: false, error: 'สมาชิกได้ทำการจองหนังสือเล่มนี้อยู่แล้ว' });
          return;
        }
        const holdMaxDays = Math.max(
          1,
          Number((libCfgRow?.config_value as any)?.holdMaxDays ?? setRows?.[0]?.hold_max_days ?? 7) || 7
        );
        const nowIso = new Date().toISOString();
        const holdBeginDt = opacDbDatetime(nowIso);
        const expiresAt = opacAddDays(opacBangkokTodayYmd(), holdMaxDays);
        const { data: insertedHold, error: holdErr } = await supabase
          .from('biblio_hold')
          .insert({ bibid, copyid, hold_begin_dt: holdBeginDt, mbrid })
          .select('*')
          .single();
        if (holdErr || !insertedHold) {
          res.status(500).json({ success: false, error: holdErr?.message || 'ไม่สามารถบันทึกการจองได้' });
          return;
        }
        const reserveStaffId = await vercelResolveStaffUserId(supabase, req.body?.operatorUsername, req.body?.operatorName);
        const { error: resHistErr } = await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'hld',
          status_begin_dt: holdBeginDt,
          due_back_dt: `${expiresAt} 00:00:00`,
          mbrid,
          renewal_count: 0,
          user_id: reserveStaffId,
        });
        if (resHistErr) {
          console.warn('[POST /api/members/:mbrid/reserve] biblio_status_hist insert warning:', resHistErr.message);
        }
        void opacRecordMemberNotification(supabase, {
          mbrid,
          type: 'reserve',
          severity: 'info',
          title: 'บันทึกการจองหนังสือเรียบร้อยแล้ว',
          message: `จองหนังสือ "${targetBook.title || targetBook.id}" สำเร็จ (วันหมดอายุการจอง ${expiresAt})`,
          bookId: targetBook.id,
          bookTitle: targetBook.title || '',
        }).catch(() => {});
        res.status(200).json({
          success: true,
          reservation: {
            id: `hold_${insertedHold.bibid}_${insertedHold.copyid}_${insertedHold.holdid}`,
            holdid: Number(insertedHold.holdid),
            bibid: Number(insertedHold.bibid),
            copyid: Number(insertedHold.copyid),
            mbrid,
            book_id: targetBook.id,
            title: targetBook.title || '',
            reserved_at: holdBeginDt,
            expires_at: expiresAt,
          },
        });
        return;
      }

      // 11g. POST /api/members/:mbrid/account & PUT/DELETE /api/members/:mbrid/account/:transid
      if (subAction === 'account') {
        if (method === 'POST' && !subId) {
          const {
            transaction_type_cd,
            amount,
            description,
            payment_method,
            payment_method_label,
            operator_name,
            payment_scope,
            round_date,
            include_processing_fee,
            skip_cashflow_sync,
            skip_billing_sync,
          } = req.body || {};
          const txType = String(transaction_type_cd || '').trim();
          const numAmt = Number(amount);
          if (!txType || (!txType.startsWith('+') && !txType.startsWith('-')) || Number.isNaN(numAmt) || numAmt <= 0) {
            res.status(400).json({ success: false, error: 'ข้อมูลรายการบัญชีไม่ถูกต้อง' });
            return;
          }
          let dbTxTypeDesc = '';
          if (txType.startsWith('-')) {
            try {
              const { data: txTypeRow } = await supabase
                .from('transaction_type_dm')
                .select('code, description')
                .eq('code', txType)
                .maybeSingle();
              dbTxTypeDesc = String(txTypeRow?.description || '').trim();
            } catch {}
          }
          const isPaymentTx =
            isPaymentTransactionCodeOrDesc(txType, dbTxTypeDesc || description) ||
            Boolean(payment_method) ||
            payment_scope === 'lost_damaged' ||
            payment_scope === 'processing_fee';
          const rawChannel = String(payment_method || '').toLowerCase();
          const validMethod: 'cash' | 'transfer' | 'qr' =
            rawChannel === 'qr' || /qr|พร้อมเพย์|promptpay/i.test(String(payment_method_label || ''))
              ? 'qr'
              : rawChannel === 'transfer' || /โอน|ธนาคาร|bank/i.test(String(payment_method_label || ''))
                ? 'transfer'
                : 'cash';
          const methodLabel =
            String(payment_method_label || '').trim() ||
            (validMethod === 'qr' ? 'QR Payment' : validMethod === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด');
          let resolvedDesc = String(description || '').trim();
          if (!resolvedDesc && isPaymentTx) {
            try {
              const { data: existingMemberAcc } = await supabase
                .from('member_account')
                .select('*')
                .eq('mbrid', mbrid)
                .order('transid', { ascending: true });
              if (Array.isArray(existingMemberAcc) && existingMemberAcc.length > 0) {
                const auto = buildAutoFinePaymentSuggestion(existingMemberAcc, {
                  mode:
                    payment_scope === 'processing_fee' || /ดำเนินการ/.test(dbTxTypeDesc)
                      ? 'processing_only'
                      : payment_scope === 'lost_damaged' || /หาย|ชำรุด/.test(dbTxTypeDesc)
                        ? 'lost_only'
                        : 'all',
                  roundDate: round_date || undefined,
                  targetAmount: numAmt,
                });
                if (auto.description) resolvedDesc = auto.description;
              }
            } catch {}
          }
          const baseDesc = String(
            resolvedDesc ||
              (isPaymentTx
                ? `ชำระค่าปรับ ${numAmt} บาท`
                : txType.startsWith('-')
                  ? `ยกเว้นค่าปรับ ${numAmt} บาท`
                  : `ค่าปรับเพิ่มเติม ${numAmt} บาท`)
          ).trim();
          const finalDesc =
            isPaymentTx && !baseDesc.includes(methodLabel) ? `${baseDesc} (${methodLabel})` : baseDesc;

          const signedAmt = txType.startsWith('-') ? -Math.abs(numAmt) : Math.abs(numAmt);
          const { data: maxTx } = await supabase
            .from('member_account')
            .select('transid')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false })
            .limit(1);
          const nextTransId = maxTx && maxTx.length > 0 ? Number(maxTx[0].transid) + 1 : 1;
          const createDt = opacDbDatetime();
          const insertedRow = {
            mbrid,
            transid: nextTransId,
            create_dt: createDt,
            create_userid: 1,
            transaction_type_cd: txType,
            amount: signedAmt,
            description: finalDesc,
          };
          const { error: insErr } = await supabase.from('member_account').insert(insertedRow);
          if (insErr) {
            res.status(400).json({ success: false, error: insErr.message });
            return;
          }

          let syncedCashflowEntries: any[] = [];
          let syncedCashflowEntry: any = null;
          let issuedReceipt: any = null;
          let updatedNoticeIds: string[] = [];
          let updatedNotice: any = null;
          let partialPaymentRemaining = 0;
          const maKey = `ma_${mbrid}_${nextTransId}`;
          const syncWarnings: string[] = [];

          if (isPaymentTx && (!skip_cashflow_sync || !skip_billing_sync)) {
            try {
              const syncRes = await syncMemberPaymentToBillingAndCashflow({
                supabase,
                mbrid,
                insertedTx: insertedRow,
                absAmt: Number(Math.abs(numAmt).toFixed(2)),
                finalDesc,
                validMethod,
                methodLabel,
                operatorName: operator_name,
                paymentScope: payment_scope,
                roundDate: round_date,
                skipBillingSync: Boolean(skip_billing_sync),
                skipCashflowSync: Boolean(skip_cashflow_sync),
              });
              syncedCashflowEntries = syncRes.cashflowEntries || [];
              syncedCashflowEntry = syncRes.cashflowEntry || null;
              issuedReceipt = syncRes.issuedReceipt || null;
              updatedNoticeIds = syncRes.updatedNoticeIds || [];
              updatedNotice = syncRes.updatedNotice || null;
              partialPaymentRemaining = syncRes.partialPaymentRemaining || 0;
            } catch (syncErr: any) {
              console.error('[POST /api/members/:mbrid/account] billing/cashflow sync error:', syncErr);
              syncWarnings.push(
                `บันทึกฝั่งสมาชิกสำเร็จแล้ว แต่ซิงก์ใบเสร็จ/รายรับ-รายจ่ายไม่สำเร็จ: ${syncErr?.message || String(syncErr)}`
              );
            }
          } else if (txType.startsWith('+')) {
            if (Boolean(include_processing_fee)) {
              try {
                await ensureLostBookProcessingFeeForMember({
                  supabase,
                  mbrid,
                  targetRoundDate: getBangkokTodayYmd(),
                  forceForTargetDate: true,
                });
              } catch (procErr: any) {
                console.error('[POST /api/members/:mbrid/account] processing fee sync error:', procErr);
                syncWarnings.push(
                  `ไม่สามารถสร้างรายการค่าดำเนินการแจ้งหนังสือหายอัตโนมัติได้: ${procErr?.message || String(procErr)}`
                );
              }
            }
            if (!skip_billing_sync) {
              try {
                await reconcileAllBillingNoticesWithMemberAccounts(
                  supabase,
                  String(operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ')
                );
              } catch (recErr: any) {
                console.error('[POST /api/members/:mbrid/account] billing notice sync error:', recErr);
                syncWarnings.push(
                  `บันทึกรายการค่าปรับฝั่งสมาชิกแล้ว แต่สร้าง/อัปเดตใบแจ้งหนี้อัตโนมัติไม่สำเร็จ: ${recErr?.message || String(recErr)}`
                );
              }
            }
          } else if (txType.startsWith('-') && !skip_billing_sync) {
            try {
              await reconcileAllBillingNoticesWithMemberAccounts(
                supabase,
                String(operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ')
              );
            } catch (recErr: any) {
              console.error('[POST /api/members/:mbrid/account] billing notice waiver sync error:', recErr);
              syncWarnings.push(
                `บันทึกรายการลดหย่อนฝั่งสมาชิกแล้ว แต่ซิงก์ใบแจ้งหนี้อัตโนมัติไม่สำเร็จ: ${recErr?.message || String(recErr)}`
              );
            }
          }

          const { data: accounts } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          const fineBalance = Number((accounts || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          res.status(200).json({
            success: true,
            transaction: insertedRow,
            linkedMemberAccountKey: maKey,
            accounts: accounts || [],
            fineBalance,
            cashflowEntry: syncedCashflowEntry,
            cashflowEntries: syncedCashflowEntries,
            issuedReceipt,
            updatedNoticeIds,
            updatedNotice,
            partialPaymentRemaining,
            ...(syncWarnings.length > 0 ? { warnings: syncWarnings } : {}),
          });
          return;
        }
        if (method === 'PUT' && subId) {
          const { transaction_type_cd, amount, description, payment_method, payment_method_label } = req.body || {};
          const txType = String(transaction_type_cd || '').trim();
          const numAmt = Number(amount);
          if (!txType || Number.isNaN(numAmt) || numAmt <= 0) {
            res.status(400).json({ success: false, error: 'ข้อมูลรายการบัญชีไม่ถูกต้อง' });
            return;
          }
          const finalDesc = String(description || '').trim();
          const signedAmt = txType.startsWith('-') ? -Math.abs(numAmt) : Math.abs(numAmt);
          const { error: updErr } = await supabase
            .from('member_account')
            .update({
              transaction_type_cd: txType,
              amount: signedAmt,
              description: finalDesc,
            })
            .eq('mbrid', mbrid)
            .eq('transid', subId);
          if (updErr) {
            res.status(400).json({ success: false, error: updErr.message });
            return;
          }
          // Sync corresponding cashflow entry if present
          const syncWarnings: string[] = [];
          try {
            const isPaymentTx = isPaymentTransactionCodeOrDesc(txType, finalDesc) || Boolean(payment_method);
            const rawChannel = String(payment_method || '').toLowerCase();
            const validMethod: 'cash' | 'transfer' | 'qr' =
              rawChannel === 'qr' || /qr|พร้อมเพย์|promptpay/i.test(String(payment_method_label || finalDesc))
                ? 'qr'
                : rawChannel === 'transfer' || /โอน|ธนาคาร|bank/i.test(String(payment_method_label || finalDesc))
                  ? 'transfer'
                  : 'cash';
            const methodLabel =
              String(payment_method_label || '').trim() ||
              (validMethod === 'qr' ? 'QR Payment' : validMethod === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด');
            const maKey = `ma_${mbrid}_${subId}`;
            const { data: cfgRow } = await supabase
              .from('system_admin_configs')
              .select('config_value')
              .eq('config_key', 'acq_cashflow_data')
              .maybeSingle();
            if (cfgRow?.config_value && typeof cfgRow.config_value === 'object') {
              const currentCf = cfgRow.config_value as { entries?: any[]; closings?: any[] };
              const existingEntries = Array.isArray(currentCf.entries) ? currentCf.entries : [];
              let nextEntries = existingEntries;
              if (isPaymentTx) {
                const exists = existingEntries.some(
                  (e: any) => e.id === `cf_${maKey}` || e.linkedMemberAccountKey === maKey
                );
                if (exists) {
                  nextEntries = existingEntries.map((e: any) =>
                    e.id === `cf_${maKey}` || e.linkedMemberAccountKey === maKey
                      ? {
                          ...e,
                          amount: Number(Math.abs(numAmt).toFixed(2)),
                          paymentMethod: validMethod,
                          paymentMethodLabel: methodLabel,
                          title: finalDesc ? `รับชำระค่าปรับสมาชิก — ${finalDesc}` : e.title,
                        }
                      : e
                  );
                }
              } else {
                nextEntries = existingEntries.filter(
                  (e: any) => e.id !== `cf_${maKey}` && e.linkedMemberAccountKey !== maKey
                );
              }
              if (nextEntries !== existingEntries) {
                const { error: cfUpdErr } = await supabase.from('system_admin_configs').upsert(
                  {
                    config_key: 'acq_cashflow_data',
                    config_value: { ...currentCf, entries: nextEntries },
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: 'config_key' }
                );
                if (cfUpdErr) {
                  console.error('[PUT /api/members/:mbrid/account/:transid] cashflow upsert error:', cfUpdErr);
                  syncWarnings.push(`อัปเดตรายรับ-รายจ่ายไม่สำเร็จ: ${cfUpdErr.message}`);
                }
              }
            }
          } catch (cfErr: any) {
            console.error('[PUT /api/members/:mbrid/account/:transid] cashflow sync error:', cfErr);
            syncWarnings.push(`ซิงก์รายรับ-รายจ่ายไม่สำเร็จ: ${cfErr?.message || String(cfErr)}`);
          }
          try {
            const isPaymentTxForRcp = isPaymentTransactionCodeOrDesc(txType, finalDesc) || Boolean(payment_method);
            const rawChRcp = String(payment_method || '').toLowerCase();
            const validMethodRcp: 'cash' | 'transfer' | 'qr' =
              rawChRcp === 'qr' || /qr|พร้อมเพย์|promptpay/i.test(String(payment_method_label || finalDesc))
                ? 'qr'
                : rawChRcp === 'transfer' || /โอน|ธนาคาร|bank/i.test(String(payment_method_label || finalDesc))
                  ? 'transfer'
                  : 'cash';
            const methodLabelRcp =
              String(payment_method_label || '').trim() ||
              (validMethodRcp === 'qr' ? 'QR Payment' : validMethodRcp === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด');
            await syncMemberAccountEditToBillingAndReceipts({
              supabase,
              mbrid,
              transid: Number(subId),
              isPaymentTx: isPaymentTxForRcp,
              absAmount: Math.abs(numAmt),
              paymentMethod: validMethodRcp,
              paymentMethodLabel: methodLabelRcp,
            });
          } catch (rcpErr: any) {
            console.error('[PUT /api/members/:mbrid/account/:transid] receipt sync error:', rcpErr);
            syncWarnings.push(`ซิงก์ใบเสร็จรับเงินไม่สำเร็จ: ${rcpErr?.message || String(rcpErr)}`);
          }
          try {
            await reconcileAllBillingNoticesWithMemberAccounts(supabase, String(req.body?.operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ'));
          } catch (recErr: any) {
            console.error('[PUT /api/members/:mbrid/account/:transid] billing reconcile error:', recErr);
            syncWarnings.push(`ซิงก์สถานะใบแจ้งหนี้ไม่สำเร็จ: ${recErr?.message || String(recErr)}`);
          }
          const { data: accounts } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          const fineBalance = Number((accounts || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          res.status(200).json({
            success: true,
            accounts: accounts || [],
            fineBalance,
            ...(syncWarnings.length > 0 ? { warnings: syncWarnings } : {}),
          });
          return;
        }
        if (method === 'DELETE' && subId) {
          const { data: targetRow } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .eq('transid', subId)
            .maybeSingle();

          const { error: delErr } = await supabase
            .from('member_account')
            .delete()
            .eq('mbrid', mbrid)
            .eq('transid', subId);
          if (delErr) {
            res.status(400).json({ success: false, error: delErr.message });
            return;
          }

          let cascadeSummary;
          try {
            cascadeSummary = await cascadeDeleteMemberAccountTransaction({
              supabase,
              mbrid,
              transid: Number(subId),
              deletedRow: targetRow || null,
            });
          } catch (syncErr: any) {
            console.error('[member_account DELETE -> cascade] Sync error:', syncErr);
            res.status(500).json({
              success: false,
              error: syncErr?.message || 'ลบรายการค่าปรับแล้วแต่ไม่สามารถซิงก์ลบใบแจ้งหนี้/ใบเสร็จในฐานข้อมูลได้',
            });
            return;
          }

          const { data: accounts, error: accReadErr } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          if (accReadErr) {
            res.status(500).json({ success: false, error: accReadErr.message });
            return;
          }
          const fineBalance = Number((accounts || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          res.status(200).json({
            success: true,
            accounts: accounts || [],
            fineBalance,
            billingNotices: cascadeSummary.billingNotices,
            billingReceipts: cascadeSummary.billingReceipts,
            cascade: {
              removedCashflowCount: cascadeSummary.removedCashflowCount,
              removedNoticeCount: cascadeSummary.removedNoticeCount,
              removedReceiptCount: cascadeSummary.removedReceiptCount,
              removedMemberFinesCount: cascadeSummary.removedMemberFinesCount,
            },
          });
          return;
        }
      }

      // 11h. POST /api/members/:mbrid/resolve-lost-book
      if (subAction === 'resolve-lost-book' && method === 'POST') {
        const {
          resolution_type,
          book_id,
          barcode,
          title,
          round_date,
          round_key,
          charge_transid,
          lost_record_id,
          notice_id,
          operator_name,
        } = req.body || {};

        if (resolution_type !== 'replace_book' && resolution_type !== 'found_book') {
          res.status(400).json({
            success: false,
            error: 'รูปแบบการชดใช้ต้องเป็น replace_book หรือ found_book',
          });
          return;
        }

        const staffName = String(operator_name || 'เจ้าหน้าที่ห้องสมุด').trim();
        const resolution = await resolveLostBookCase({
          supabase,
          mbrid,
          bookId: book_id ? String(book_id).trim() : undefined,
          barcode: barcode ? String(barcode).trim() : undefined,
          title: title ? String(title).trim() : undefined,
          roundDate: round_date ? String(round_date).trim() : undefined,
          roundKey: round_key ? String(round_key).trim() : undefined,
          chargeTransid: charge_transid ? Number(charge_transid) : undefined,
          lostRecordId: lost_record_id ? String(lost_record_id).trim() : undefined,
          noticeId: notice_id ? String(notice_id).trim() : undefined,
          resolutionType: resolution_type,
          operatorName: staffName,
        });

        const { data: memberRow } = await supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle();
        const lostData = memberRow
          ? await buildMemberLostItemsData({
              supabase,
              mbrid,
              member: memberRow,
              accounts: resolution.accounts,
            })
          : { lostItems: [], billingNotices: [], billingReceipts: [] };

        res.status(200).json({
          success: true,
          resolution,
          accounts: resolution.accounts,
          fineBalance: resolution.fineBalance,
          lostItems: lostData.lostItems,
          billingNotices: lostData.billingNotices,
          billingReceipts: lostData.billingReceipts,
        });
        return;
      }
    }

    res.status(404).json({ success: false, error: `Unknown member route: ${method} ${routePath}` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูลสมาชิก' });
  }
}

// ============================================================================
// SELF-CONTAINED E-BOOK SERVICE (Vercel ESM parity — zero relative imports)
// ============================================================================
const DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID =
  process.env.GOOGLE_DRIVE_EBOOK_FOLDER_ID || '13v6q4MVwQrV9httopfmQkIBDxWA9bBan';

const EBOOK_REGISTRY_CONFIG_KEY = 'book_ebooks_registry';
const EBOOK_LOANS_CONFIG_KEY = 'ebook_loans_registry';
const PUBLIC_INDEX_TTL_MS = 120_000; // 2 minutes to conserve Supabase Egress
const MAX_STREAM_BYTES = 45 * 1024 * 1024; // 45 MB cap
const MAX_CONCURRENT_EBOOK_BORROWERS = 10; // 1 E-book file = max 10 active borrowers simultaneously

interface StoredEbookRecord {
  id: string;
  book_id: string;
  tag_538: string;
  tag_856_url: string;
  tag_856_label: string;
  source_type: 'drive_file' | 'external_url' | 'both';
  file_name: string;
  drive_file_id: string;
  drive_folder_id: string;
  mime_type: string;
  file_size: number;
  loan_days: number;
  is_active: boolean;
  uploaded_by: string;
  created_at: string;
  updated_at: string;
}

interface PublicEbookSummary {
  book_id: string;
  has_ebook: boolean;
  tag_538: string;
  tag_856_label: string;
  source_type: 'drive_file' | 'external_url' | 'both';
  file_name: string;
  mime_type: string;
  file_size: number;
  loan_days: number;
  active_borrowers_count?: number;
  max_concurrent_borrowers?: number;
  updated_at: string;
}

interface StoredEbookLoan {
  id: string;
  book_id: string;
  ebook_id: string;
  mbrid: number;
  member_barcode: string;
  member_name: string;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  status: 'active' | 'returned' | 'expired';
  read_count: number;
  last_read_at: string | null;
  operator_name?: string;
  renewal_count?: number;
  created_at: string;
  updated_at: string;
}

interface EbookActionContext {
  supabase: SupabaseClient;
  verifyAdmin: (req: any) => Promise<boolean> | boolean;
  verifyMember: (req: any) => { mbrid: number; barcode: string; fullName: string } | null;
}

let cachedAllEbooks: { ts: number; map: Map<string, StoredEbookRecord> } | null = null;
let cachedAllEbooksInFlight: Promise<Map<string, StoredEbookRecord>> | null = null;
let cachedServiceAccountToken: { token: string; exp: number } | null = null;
let legacyMigrationAttemptedTs = 0;

function invalidateEbookCache(): void {
  cachedAllEbooks = null;
}

async function syncEbookIndicatorsToCatalogTables(
  supabase: SupabaseClient,
  bookId: string,
  payload: { tag_538: string; file_name: string; has_ebook: boolean }
): Promise<void> {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) return;
  const nowIso = new Date().toISOString();

  // 1. Update `books` table
  let accessionNo = '';
  try {
    const { data: updatedBook } = await supabase
      .from('books')
      .update({
        system_details_538: payload.tag_538,
        ebook_file_name: payload.file_name,
        has_ebook: payload.has_ebook,
        updated_at: nowIso,
      })
      .eq('id', cleanId)
      .select('accession_no')
      .maybeSingle();
    if (updatedBook?.accession_no) {
      accessionNo = String(updatedBook.accession_no).trim();
    }
  } catch {}

  // 2. Update `marc21_records` table (match by `id`, fallback by `accession_no`)
  try {
    const marcPayload: Record<string, any> = {
      system_details_538: payload.tag_538,
      ebook_file_name: payload.file_name,
      updated_at: nowIso,
    };
    const { data: updatedMarc, error: marcErr } = await supabase
      .from('marc21_records')
      .update({ ...marcPayload, has_ebook: payload.has_ebook })
      .eq('id', cleanId)
      .select('id');

    let matchedMarc = !marcErr && Array.isArray(updatedMarc) && updatedMarc.length > 0;
    if (marcErr && String(marcErr.code || '') === '42703') {
      const retry = await supabase
        .from('marc21_records')
        .update(marcPayload)
        .eq('id', cleanId)
        .select('id');
      matchedMarc = !retry.error && Array.isArray(retry.data) && retry.data.length > 0;
    }

    if (!matchedMarc && accessionNo) {
      const retryByAcc = await supabase
        .from('marc21_records')
        .update(marcPayload)
        .eq('accession_no', accessionNo);
      if (retryByAcc.error && String(retryByAcc.error.code || '') === '42703') {
        await supabase
          .from('marc21_records')
          .update({ ebook_file_name: payload.file_name })
          .eq('accession_no', accessionNo);
      }
    }
  } catch {}
}

async function migrateLegacyEbookRegistriesIfWritable(supabase: SupabaseClient): Promise<void> {
  const now = Date.now();
  if (now - legacyMigrationAttemptedTs < 5 * 60_000) return;
  legacyMigrationAttemptedTs = now;

  try {
    // 1. Migrate book_ebooks_registry -> book_ebooks + books + marc21_records
    const ebookReg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    const ebookEntries = Object.values(ebookReg).filter((v) => v && v.book_id);
    const syncedBookEbookIds = new Map<string, string>();

    for (const rec of ebookEntries) {
      const hasContent = Boolean(
        rec.is_active !== false &&
          ((rec.drive_file_id && rec.drive_file_id.trim()) ||
            (rec.tag_856_url && rec.tag_856_url.trim()))
      );
      if (!hasContent) continue;

      // Always keep books & marc21_records columns in sync
      await syncEbookIndicatorsToCatalogTables(supabase, rec.book_id, {
        tag_538: rec.tag_538 || '',
        file_name: rec.file_name || '',
        has_ebook: true,
      });

      // Attempt upsert into public.book_ebooks
      try {
        const { data, error } = await supabase
          .from('book_ebooks')
          .upsert(
            {
              book_id: rec.book_id,
              tag_538: rec.tag_538 || '',
              tag_856_url: rec.tag_856_url || '',
              tag_856_label: rec.tag_856_label || '',
              source_type: rec.source_type || 'drive_file',
              file_name: rec.file_name || '',
              drive_file_id: rec.drive_file_id || '',
              drive_folder_id: rec.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID,
              mime_type: rec.mime_type || 'application/pdf',
              file_size: Number(rec.file_size || 0),
              loan_days: Math.max(1, Math.min(90, Number(rec.loan_days || 7))),
              is_active: true,
              uploaded_by: rec.uploaded_by || '',
              updated_at: rec.updated_at || new Date().toISOString(),
            },
            { onConflict: 'book_id' }
          )
          .select('id,book_id')
          .maybeSingle();
        if (!error && data?.id) {
          syncedBookEbookIds.set(String(rec.book_id), String(data.id));
        }
      } catch {}
    }

    // 2. Migrate ebook_loans_registry -> ebook_loans (only if book_ebooks / ebook_loans are writable)
    if (syncedBookEbookIds.size > 0) {
      const loanReg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
      const { data: existingLoans, error: existingErr } = await supabase
        .from('ebook_loans')
        .select('id,book_id,mbrid,borrowed_at')
        .limit(1000);
      if (!existingErr && Array.isArray(existingLoans)) {
        const existingKeys = new Set(
          existingLoans.map((x: any) => `${x.book_id}__${x.mbrid}__${String(x.borrowed_at || '').slice(0, 19)}`)
        );
        for (const list of Object.values(loanReg)) {
          if (!Array.isArray(list)) continue;
          for (const loan of list) {
            if (!loan?.book_id || !loan?.mbrid) continue;
            const key = `${loan.book_id}__${loan.mbrid}__${String(loan.borrowed_at || '').slice(0, 19)}`;
            if (existingKeys.has(key)) continue;
            const fkEbookId = syncedBookEbookIds.get(String(loan.book_id)) || null;
            const baseRow: Record<string, any> = {
              book_id: loan.book_id,
              ebook_id: fkEbookId,
              mbrid: Number(loan.mbrid),
              member_barcode: loan.member_barcode || '',
              member_name: loan.member_name || '',
              borrowed_at: loan.borrowed_at || new Date().toISOString(),
              due_date: loan.due_date || new Date().toISOString(),
              returned_at: loan.returned_at || null,
              status: loan.status || 'active',
              read_count: Number(loan.read_count || 0),
              last_read_at: loan.last_read_at || null,
            };
            const { error: insErr } = await supabase.from('ebook_loans').insert({
              ...baseRow,
              operator_name: loan.operator_name || 'ยืมผ่าน OPAC (ตนเอง)',
              renewal_count: Number(loan.renewal_count || 0),
            });
            if (insErr && String(insErr.code || '') === '42703') {
              await supabase.from('ebook_loans').insert(baseRow);
            }
          }
        }
      }
    }
  } catch {}
}

function isMissingTableError(err: any): boolean {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('relation')
  );
}

function isPrivateOrForbiddenHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function validateSafeExternalUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isPrivateOrForbiddenHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractGoogleDriveFileIdFromUrl(rawUrl: string): string | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase();
    if (!host.endsWith('google.com') && !host.endsWith('googleusercontent.com')) return null;
    const m1 = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
    if (m1) return m1[1];
    const m2 = u.searchParams.get('id');
    if (m2 && /^[a-zA-Z0-9_-]{10,120}$/.test(m2)) return m2;
    return null;
  } catch {
    return null;
  }
}

function toPublicEbookSummary(
  rec: StoredEbookRecord,
  activeBorrowersCount?: number
): PublicEbookSummary {
  const hasContent = Boolean(
    rec.is_active &&
      ((rec.drive_file_id && rec.drive_file_id.trim()) ||
        (rec.tag_856_url && rec.tag_856_url.trim()))
  );
  return {
    book_id: rec.book_id,
    has_ebook: hasContent,
    tag_538: rec.tag_538 || '',
    tag_856_label: rec.tag_856_label || '',
    source_type: rec.source_type,
    file_name: rec.file_name || '',
    mime_type: rec.mime_type || 'application/pdf',
    file_size: Number(rec.file_size || 0),
    loan_days: Math.max(1, Math.min(90, Number(rec.loan_days || 7))),
    active_borrowers_count:
      typeof activeBorrowersCount === 'number' ? activeBorrowersCount : undefined,
    max_concurrent_borrowers: MAX_CONCURRENT_EBOOK_BORROWERS,
    updated_at: rec.updated_at || '',
  };
}

async function readConfigRegistry<T>(supabase: SupabaseClient, key: string): Promise<Record<string, T>> {
  const { data } = await supabase
    .from('system_admin_configs')
    .select('config_value')
    .eq('config_key', key)
    .maybeSingle();
  const val = data?.config_value;
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, T>;
  }
  return {};
}

async function writeConfigRegistry<T>(
  supabase: SupabaseClient,
  key: string,
  value: Record<string, T>
): Promise<void> {
  await supabase.from('system_admin_configs').upsert(
    {
      config_key: key,
      config_value: value,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'config_key' }
  );
}

async function loadAllEbookRecords(
  supabase: SupabaseClient,
  forceRefresh = false
): Promise<Map<string, StoredEbookRecord>> {
  const now = Date.now();
  if (!forceRefresh && cachedAllEbooks && now - cachedAllEbooks.ts < PUBLIC_INDEX_TTL_MS) {
    return cachedAllEbooks.map;
  }
  if (!forceRefresh && cachedAllEbooksInFlight) {
    return cachedAllEbooksInFlight;
  }

  const loader = (async () => {
    const map = new Map<string, StoredEbookRecord>();
    // 1. Always merge fallback config registry first so items saved before SQL migration remain available
    try {
      const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
      for (const [k, v] of Object.entries(reg)) {
        if (v && v.book_id) {
          map.set(String(v.book_id || k), v);
        }
      }
    } catch {}

    // 2. Overlay authoritative Supabase `book_ebooks` table when present
    try {
      const { data, error } = await supabase
        .from('book_ebooks')
        .select('*')
        .eq('is_active', true);
      if (!error && Array.isArray(data)) {
        for (const row of data as any[]) {
          if (!row?.book_id) continue;
          map.set(String(row.book_id), {
            id: String(row.id),
            book_id: String(row.book_id),
            tag_538: String(row.tag_538 || ''),
            tag_856_url: String(row.tag_856_url || ''),
            tag_856_label: String(row.tag_856_label || ''),
            source_type:
              row.source_type === 'external_url' || row.source_type === 'both'
                ? row.source_type
                : 'drive_file',
            file_name: String(row.file_name || ''),
            drive_file_id: String(row.drive_file_id || ''),
            drive_folder_id: String(row.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID),
            mime_type: String(row.mime_type || 'application/pdf'),
            file_size: Number(row.file_size || 0),
            loan_days: Math.max(1, Math.min(90, Number(row.loan_days || 7))),
            is_active: row.is_active !== false,
            uploaded_by: String(row.uploaded_by || ''),
            created_at: String(row.created_at || ''),
            updated_at: String(row.updated_at || ''),
          });
        }
      }
    } catch {}

    // Trigger best-effort one-time sync of any legacy registry items into Supabase tables
    void migrateLegacyEbookRegistriesIfWritable(supabase);

    cachedAllEbooks = { ts: Date.now(), map };
    return map;
  })().finally(() => {
    cachedAllEbooksInFlight = null;
  });

  cachedAllEbooksInFlight = loader;
  return loader;
}

async function getEbookRecordByBookId(
  supabase: SupabaseClient,
  bookId: string
): Promise<StoredEbookRecord | null> {
  const cleanBookId = String(bookId || '').trim();
  if (!cleanBookId) return null;
  const map = await loadAllEbookRecords(supabase);
  return map.get(cleanBookId) || null;
}

async function saveEbookRecord(
  supabase: SupabaseClient,
  input: {
    book_id: string;
    tag_538?: string;
    tag_856_url?: string;
    tag_856_label?: string;
    file_name?: string;
    drive_file_id?: string;
    drive_folder_id?: string;
    mime_type?: string;
    file_size?: number;
    loan_days?: number;
    uploaded_by?: string;
  }
): Promise<StoredEbookRecord> {
  const bookId = String(input.book_id || '').trim();
  if (!bookId) throw new Error('กรุณาระบุรหัสหนังสือ (book_id)');

  const rawUrl = String(input.tag_856_url || '').trim();
  const safeUrl = rawUrl ? validateSafeExternalUrl(rawUrl) : '';
  if (rawUrl && safeUrl === null) {
    throw new Error('ลิงก์ URL แท็ก 856 ไม่ถูกต้องหรือไม่ปลอดภัย (รองรับเฉพาะ https:// หรือ http:// สาธารณะ)');
  }

  let driveFileId = String(input.drive_file_id || '').trim();
  if (driveFileId && !/^[a-zA-Z0-9_-]{10,120}$/.test(driveFileId)) {
    throw new Error('รหัสไฟล์ Google Drive ไม่ถูกต้อง');
  }
  if (!driveFileId && safeUrl) {
    const extracted = extractGoogleDriveFileIdFromUrl(safeUrl);
    if (extracted) driveFileId = extracted;
  }

  const hasDrive = Boolean(driveFileId);
  const hasUrl = Boolean(safeUrl);
  if (!hasDrive && !hasUrl) {
    throw new Error('กรุณาแนบไฟล์ E-book หรือระบุลิงก์ URL ในแท็ก 856 อย่างน้อย 1 รายการ');
  }

  const sourceType: 'drive_file' | 'external_url' | 'both' =
    hasDrive && hasUrl ? 'both' : hasDrive ? 'drive_file' : 'external_url';

  const nowIso = new Date().toISOString();
  const loanDays = Math.max(1, Math.min(90, Math.round(Number(input.loan_days || 7) || 7)));

  const record: StoredEbookRecord = {
    id: crypto.randomUUID(),
    book_id: bookId,
    tag_538: String(input.tag_538 || '').trim(),
    tag_856_url: safeUrl || '',
    tag_856_label: String(input.tag_856_label || '').trim(),
    source_type: sourceType,
    file_name: String(input.file_name || '').trim(),
    drive_file_id: driveFileId,
    drive_folder_id: String(input.drive_folder_id || DEFAULT_GOOGLE_DRIVE_EBOOK_FOLDER_ID).trim(),
    mime_type: String(input.mime_type || 'application/pdf').trim(),
    file_size: Math.max(0, Number(input.file_size || 0) || 0),
    loan_days: loanDays,
    is_active: true,
    uploaded_by: String(input.uploaded_by || '').trim(),
    created_at: nowIso,
    updated_at: nowIso,
  };

  // Try dedicated Supabase table `book_ebooks` first
  let savedToTable = false;
  try {
    const { data, error } = await supabase
      .from('book_ebooks')
      .upsert(
        {
          book_id: record.book_id,
          tag_538: record.tag_538,
          tag_856_url: record.tag_856_url,
          tag_856_label: record.tag_856_label,
          source_type: record.source_type,
          file_name: record.file_name,
          drive_file_id: record.drive_file_id,
          drive_folder_id: record.drive_folder_id,
          mime_type: record.mime_type,
          file_size: record.file_size,
          loan_days: record.loan_days,
          is_active: true,
          uploaded_by: record.uploaded_by,
          updated_at: nowIso,
        },
        { onConflict: 'book_id' }
      )
      .select()
      .maybeSingle();

    if (!error && data) {
      record.id = String(data.id || record.id);
      record.created_at = String(data.created_at || record.created_at);
      savedToTable = true;
    } else if (error && !isMissingTableError(error)) {
      console.warn('[E-book] book_ebooks upsert warning:', error.message);
    }
  } catch {}

  // Always mirror into fallback config registry if table isn't created yet (and keep synced)
  if (!savedToTable) {
    const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    if (reg[bookId]?.id) {
      record.id = reg[bookId].id;
      record.created_at = reg[bookId].created_at || record.created_at;
    }
    reg[bookId] = record;
    await writeConfigRegistry(supabase, EBOOK_REGISTRY_CONFIG_KEY, reg);
  }

  // Sync safe indicator columns on both `books` and `marc21_records`
  await syncEbookIndicatorsToCatalogTables(supabase, bookId, {
    tag_538: record.tag_538,
    file_name: record.file_name,
    has_ebook: true,
  });

  invalidateEbookCache();
  return record;
}

async function deleteEbookRecord(supabase: SupabaseClient, bookId: string): Promise<void> {
  const cleanId = String(bookId || '').trim();
  if (!cleanId) return;

  try {
    await supabase.from('book_ebooks').delete().eq('book_id', cleanId);
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookRecord>(supabase, EBOOK_REGISTRY_CONFIG_KEY);
    if (reg[cleanId]) {
      delete reg[cleanId];
      await writeConfigRegistry(supabase, EBOOK_REGISTRY_CONFIG_KEY, reg);
    }
  } catch {}

  await syncEbookIndicatorsToCatalogTables(supabase, cleanId, {
    tag_538: '',
    file_name: '',
    has_ebook: false,
  });

  invalidateEbookCache();
}

function normalizeStoredLoanRow(row: any, nowMs: number): { loan: StoredEbookLoan; expiredNow: boolean } {
  const dueMs = row.due_date ? new Date(row.due_date).getTime() : 0;
  let status: 'active' | 'returned' | 'expired' =
    row.status === 'returned' || row.status === 'expired' ? row.status : 'active';
  let returnedAt: string | null = row.returned_at ? String(row.returned_at) : null;
  let expiredNow = false;

  if (status === 'active' && dueMs > 0 && dueMs < nowMs) {
    status = 'expired';
    returnedAt = returnedAt || String(row.due_date);
    expiredNow = true;
  }

  return {
    expiredNow,
    loan: {
      id: String(row.id),
      book_id: String(row.book_id),
      ebook_id: String(row.ebook_id || ''),
      mbrid: Number(row.mbrid),
      member_barcode: String(row.member_barcode || ''),
      member_name: String(row.member_name || ''),
      borrowed_at: String(row.borrowed_at || ''),
      due_date: String(row.due_date || ''),
      returned_at: returnedAt,
      status,
      read_count: Number(row.read_count || 0),
      last_read_at: row.last_read_at ? String(row.last_read_at) : null,
      operator_name: String(row.operator_name || 'ยืมผ่าน OPAC (ตนเอง)'),
      renewal_count: Number(row.renewal_count || 0),
      created_at: String(row.created_at || ''),
      updated_at: String(row.updated_at || ''),
    },
  };
}

async function loadAllEbookLoans(
  supabase: SupabaseClient,
  filter?: { mbrid?: number; bookId?: string; status?: 'active' | 'returned' | 'expired' | 'all' }
): Promise<StoredEbookLoan[]> {
  const nowMs = Date.now();
  const byId = new Map<string, StoredEbookLoan>();
  let loadedFromTable = false;

  try {
    let q = supabase
      .from('ebook_loans')
      .select('*')
      .order('borrowed_at', { ascending: false })
      .limit(1000);
    if (filter?.mbrid && filter.mbrid > 0) {
      q = q.eq('mbrid', filter.mbrid);
    }
    if (filter?.bookId) {
      q = q.eq('book_id', filter.bookId);
    }
    const { data, error } = await q;
    if (!error && Array.isArray(data)) {
      loadedFromTable = true;
      for (const row of data as any[]) {
        const { loan, expiredNow } = normalizeStoredLoanRow(row, nowMs);
        if (expiredNow) {
          supabase
            .from('ebook_loans')
            .update({
              status: 'expired',
              returned_at: loan.returned_at,
              updated_at: new Date().toISOString(),
            })
            .eq('id', loan.id)
            .then(() => {}, () => {});
        }
        byId.set(loan.id, loan);
      }
    }
  } catch {}

  // Also merge fallback config registry (or use exclusively when ebook_loans table isn't created yet)
  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    let dirty = false;
    const keys = filter?.mbrid && filter.mbrid > 0 ? [String(filter.mbrid)] : Object.keys(reg);
    for (const k of keys) {
      const list = Array.isArray(reg[k]) ? reg[k] : [];
      const updatedList: StoredEbookLoan[] = [];
      for (const item of list) {
        const { loan, expiredNow } = normalizeStoredLoanRow(item, nowMs);
        if (expiredNow) dirty = true;
        updatedList.push(loan);
        if (!loadedFromTable || !byId.has(loan.id)) {
          if (filter?.bookId && loan.book_id !== filter.bookId) continue;
          byId.set(loan.id, loan);
        }
      }
      if (dirty) {
        reg[k] = updatedList;
      }
    }
    if (dirty) {
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg).catch(() => {});
    }
  } catch {}

  let loans = Array.from(byId.values());
  if (filter?.mbrid && filter.mbrid > 0) {
    loans = loans.filter((l) => l.mbrid === filter.mbrid);
  }
  if (filter?.bookId) {
    loans = loans.filter((l) => l.book_id === filter.bookId);
  }
  if (filter?.status && filter.status !== 'all') {
    loans = loans.filter((l) => l.status === filter.status);
  }
  loans.sort((a, b) => {
    const ta = new Date(a.borrowed_at || a.created_at || 0).getTime();
    const tb = new Date(b.borrowed_at || b.created_at || 0).getTime();
    return tb - ta;
  });
  return loans;
}

async function getActiveBorrowerCountsByBook(supabase: SupabaseClient): Promise<Map<string, number>> {
  const activeLoans = await loadAllEbookLoans(supabase, { status: 'active' });
  const counts = new Map<string, number>();
  for (const loan of activeLoans) {
    counts.set(loan.book_id, (counts.get(loan.book_id) || 0) + 1);
  }
  return counts;
}

async function loadMemberEbookLoans(
  supabase: SupabaseClient,
  mbrid: number
): Promise<StoredEbookLoan[]> {
  return loadAllEbookLoans(supabase, { mbrid });
}

class EbookConcurrentLimitError extends Error {
  activeCount: number;
  maxCount: number;
  constructor(activeCount: number, maxCount: number) {
    super(
      `E-book เล่มนี้มีผู้ยืมอ่านครบจำนวนสูงสุด ${maxCount} คนแล้ว (${activeCount}/${maxCount}) กรุณารอให้ผู้ยืมก่อนหน้าคืนอย่างน้อย 1 คน หรือรอระบบคืนอัตโนมัติเมื่อครบกำหนด`
    );
    this.name = 'EbookConcurrentLimitError';
    this.activeCount = activeCount;
    this.maxCount = maxCount;
  }
}

async function createMemberEbookLoan(
  supabase: SupabaseClient,
  member: { mbrid: number; barcode: string; fullName: string },
  ebook: StoredEbookRecord,
  operatorName = 'ยืมผ่าน OPAC (ตนเอง)'
): Promise<StoredEbookLoan> {
  // Check ALL active non-expired loans for this E-book file across all members
  const bookActiveLoans = await loadAllEbookLoans(supabase, {
    bookId: ebook.book_id,
    status: 'active',
  });

  const alreadyActive = bookActiveLoans.find((l) => l.mbrid === member.mbrid);
  if (alreadyActive) {
    return alreadyActive;
  }

  // Enforce 1 E-book file = max 10 concurrent borrowers simultaneously
  if (bookActiveLoans.length >= MAX_CONCURRENT_EBOOK_BORROWERS) {
    throw new EbookConcurrentLimitError(bookActiveLoans.length, MAX_CONCURRENT_EBOOK_BORROWERS);
  }

  const now = new Date();
  const due = new Date(now.getTime() + Math.max(1, ebook.loan_days || 7) * 86_400_000);
  const nowIso = now.toISOString();
  const dueIso = due.toISOString();

  const newLoan: StoredEbookLoan = {
    id: crypto.randomUUID(),
    book_id: ebook.book_id,
    ebook_id: ebook.id,
    mbrid: member.mbrid,
    member_barcode: member.barcode,
    member_name: member.fullName,
    borrowed_at: nowIso,
    due_date: dueIso,
    returned_at: null,
    status: 'active',
    read_count: 0,
    last_read_at: null,
    operator_name: operatorName,
    renewal_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };

  let savedToTable = false;
  try {
    const baseInsert = {
      book_id: newLoan.book_id,
      ebook_id: /^[0-9a-f-]{36}$/i.test(ebook.id) ? ebook.id : null,
      mbrid: newLoan.mbrid,
      member_barcode: newLoan.member_barcode,
      member_name: newLoan.member_name,
      borrowed_at: nowIso,
      due_date: dueIso,
      status: 'active',
      read_count: 0,
    };
    let { data, error } = await supabase
      .from('ebook_loans')
      .insert({
        ...baseInsert,
        operator_name: newLoan.operator_name,
        renewal_count: 0,
      })
      .select()
      .maybeSingle();

    if (error && String(error.code || '') === '42703') {
      const retry = await supabase
        .from('ebook_loans')
        .insert(baseInsert)
        .select()
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (!error && data) {
      newLoan.id = String(data.id);
      savedToTable = true;
    } else if (error && !isMissingTableError(error)) {
      console.warn('[E-book] ebook_loans insert warning:', error.message);
    }
  } catch {}

  // Always keep config fallback in sync for operator_name / renewal_count & pre-migration environments
  if (!savedToTable) {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(member.mbrid)]) ? reg[String(member.mbrid)] : [];
    reg[String(member.mbrid)] = [newLoan, ...list].slice(0, 150);
    await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
  }

  return newLoan;
}

async function renewMemberEbookLoan(
  supabase: SupabaseClient,
  mbrid: number,
  bookId?: string,
  loanId?: string,
  extraDays = 7
): Promise<StoredEbookLoan | null> {
  const loans = await loadMemberEbookLoans(supabase, mbrid);
  const target = loans.find(
    (l) =>
      l.status === 'active' &&
      ((loanId && l.id === loanId) || (bookId && l.book_id === bookId))
  );
  if (!target) return null;

  const currentRenewals = Number(target.renewal_count || 0);
  if (currentRenewals >= 3) {
    throw new Error('รายการนี้ยืมต่อครบจำนวนสูงสุด 3 ครั้งแล้ว');
  }

  const baseMs = Math.max(Date.now(), new Date(target.due_date || Date.now()).getTime());
  const nextDueIso = new Date(baseMs + Math.max(1, extraDays) * 86_400_000).toISOString();
  const nowIso = new Date().toISOString();
  const updated: StoredEbookLoan = {
    ...target,
    due_date: nextDueIso,
    renewal_count: currentRenewals + 1,
    updated_at: nowIso,
  };

  try {
    const { error } = await supabase
      .from('ebook_loans')
      .update({ due_date: nextDueIso, renewal_count: currentRenewals + 1, updated_at: nowIso })
      .eq('id', target.id);
    if (error && String(error.code || '') === '42703') {
      await supabase
        .from('ebook_loans')
        .update({ due_date: nextDueIso, updated_at: nowIso })
        .eq('id', target.id);
    }
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    const idx = list.findIndex((item) => item.id === target.id);
    if (idx >= 0) {
      list[idx] = updated;
      reg[String(mbrid)] = list;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
    }
  } catch {}

  return updated;
}

async function returnMemberEbookLoan(
  supabase: SupabaseClient,
  mbrid: number,
  bookId?: string,
  loanId?: string
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let updatedTable = false;

  try {
    let q = supabase
      .from('ebook_loans')
      .update({ status: 'returned', returned_at: nowIso, updated_at: nowIso })
      .eq('mbrid', mbrid)
      .eq('status', 'active');
    if (loanId) q = q.eq('id', loanId);
    else if (bookId) q = q.eq('book_id', bookId);
    const { data, error } = await q.select('id');
    if (!error && Array.isArray(data) && data.length > 0) {
      updatedTable = true;
    }
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    let changed = false;
    for (const item of list) {
      const match =
        item.status === 'active' &&
        ((loanId && item.id === loanId) || (bookId && item.book_id === bookId));
      if (match) {
        item.status = 'returned';
        item.returned_at = nowIso;
        item.updated_at = nowIso;
        changed = true;
      }
    }
    if (changed) {
      reg[String(mbrid)] = list;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
      return true;
    }
  } catch {}

  return updatedTable;
}

async function recordEbookReadHit(
  supabase: SupabaseClient,
  mbrid: number,
  loan: StoredEbookLoan
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const { error } = await supabase
      .from('ebook_loans')
      .update({
        read_count: (loan.read_count || 0) + 1,
        last_read_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', loan.id)
      .eq('mbrid', mbrid);
    if (!error) return;
  } catch {}

  try {
    const reg = await readConfigRegistry<StoredEbookLoan[]>(supabase, EBOOK_LOANS_CONFIG_KEY);
    const list = Array.isArray(reg[String(mbrid)]) ? reg[String(mbrid)] : [];
    const target = list.find((l) => l.id === loan.id);
    if (target) {
      target.read_count = (target.read_count || 0) + 1;
      target.last_read_at = nowIso;
      target.updated_at = nowIso;
      await writeConfigRegistry(supabase, EBOOK_LOANS_CONFIG_KEY, reg);
    }
  } catch {}
}

function ebookBase64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function getGoogleServiceAccountAccessToken(): Promise<string | null> {
  const raw = String(process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceAccountToken && cachedServiceAccountToken.exp > nowSec + 60) {
    return cachedServiceAccountToken.token;
  }
  try {
    const sa = JSON.parse(raw);
    if (!sa?.client_email || !sa?.private_key) return null;
    const header = ebookBase64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = ebookBase64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    const sig = ebookBase64UrlEncode(signer.sign(sa.private_key));
    const jwt = `${header}.${payload}.${sig}`;
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(jwt)}`,
    });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    if (!data?.access_token) return null;
    cachedServiceAccountToken = {
      token: String(data.access_token),
      exp: nowSec + Number(data.expires_in || 3500),
    };
    return cachedServiceAccountToken.token;
  } catch {
    return null;
  }
}

async function fetchGoogleDriveFileBytes(
  driveFileId: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const cleanId = String(driveFileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanId)) {
    throw new Error('รหัสไฟล์ไม่ถูกต้อง');
  }

  // Strategy 1: Server-side Google Service Account (works even for private Drive folders)
  const saToken = await getGoogleServiceAccountAccessToken();
  if (saToken) {
    const apiRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${saToken}` },
      }
    );
    if (apiRes.ok) {
      const ab = await apiRes.arrayBuffer();
      if (ab.byteLength > MAX_STREAM_BYTES) {
        throw new Error('ไฟล์ E-book มีขนาดใหญ่เกินขีดจำกัดการสตรีม');
      }
      return {
        buffer: Buffer.from(ab),
        contentType: apiRes.headers.get('content-type') || 'application/pdf',
      };
    }
  }

  // Strategy 2: Direct Google Drive download endpoint (works when folder has "Anyone with the link" sharing)
  const directCandidates = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(cleanId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(cleanId)}&confirm=t`,
  ];

  for (const url of directCandidates) {
    const resp = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent': 'IAB-Library-Ebook-Reader/1.0',
      },
    });
    if (!resp.ok) continue;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const ab = await resp.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_STREAM_BYTES) continue;
    // Detect Google Sign-in HTML interstitial (means folder/file is private and needs Service Account or link sharing)
    if (ct.includes('text/html')) {
      const headText = Buffer.from(ab.slice(0, 1024)).toString('utf8').toLowerCase();
      if (headText.includes('accounts.google.com') || headText.includes('servicelogin')) {
        continue;
      }
    }
    return {
      buffer: Buffer.from(ab),
      contentType: ct || 'application/pdf',
    };
  }

  throw new Error(
    'ไม่สามารถดึงไฟล์ E-book จาก Google Drive ได้ กรุณาตรวจสอบสิทธิ์โฟลเดอร์ Google Drive (แชร์แบบ "ทุกคนที่มีลิงก์สามารถดูได้") หรือตั้งค่า GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON'
  );
}

async function fetchExternalEbookBytes(
  rawUrl: string
): Promise<{ buffer: Buffer; contentType: string }> {
  const safeUrl = validateSafeExternalUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('ลิงก์ปลายทาง E-book ไม่ผ่านเกณฑ์ความปลอดภัย');
  }

  // If external URL is itself a Google Drive link, fetch via Drive downloader so PDFs render cleanly
  const driveId = extractGoogleDriveFileIdFromUrl(safeUrl);
  if (driveId) {
    return fetchGoogleDriveFileBytes(driveId);
  }

  let currentUrl = safeUrl;
  for (let hops = 0; hops < 4; hops++) {
    const resp = await fetch(currentUrl, {
      redirect: 'manual',
      headers: {
        'User-Agent': 'IAB-Library-Ebook-Reader/1.0',
        Accept: 'application/pdf,image/*,text/plain,text/html;q=0.9,*/*;q=0.8',
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) break;
      const nextResolved = new URL(loc, currentUrl).toString();
      const validatedNext = validateSafeExternalUrl(nextResolved);
      if (!validatedNext) {
        throw new Error('ปลายทาง Redirect ไม่ผ่านเกณฑ์ความปลอดภัย');
      }
      currentUrl = validatedNext;
      continue;
    }

    if (!resp.ok) {
      throw new Error(`ไม่สามารถดึงเนื้อหา E-book จากแหล่งข้อมูลได้ (HTTP ${resp.status})`);
    }

    const ab = await resp.arrayBuffer();
    if (ab.byteLength > MAX_STREAM_BYTES) {
      throw new Error('ไฟล์ E-book มีขนาดใหญ่เกินกว่าที่ระบบรองรับ');
    }
    return {
      buffer: Buffer.from(ab),
      contentType: resp.headers.get('content-type') || 'application/octet-stream',
    };
  }

  throw new Error('ไม่สามารถเข้าถึงปลายทาง E-book ได้');
}

function detectContentKind(contentType: string, fileName: string, buf: Buffer): string {
  const ct = contentType.toLowerCase();
  const fn = fileName.toLowerCase();
  if (
    ct.includes('application/pdf') ||
    fn.endsWith('.pdf') ||
    (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF')
  ) {
    return 'pdf';
  }
  if (ct.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(fn)) {
    return 'image';
  }
  if (ct.includes('text/plain') || fn.endsWith('.txt')) {
    return 'text';
  }
  if (ct.includes('text/html')) {
    return 'html';
  }
  if (ct.includes('epub') || fn.endsWith('.epub')) {
    return 'epub';
  }
  return 'binary';
}

/**
 * Unified handler for all E-book API actions under `/api/auth/admin/ebook-*`.
 * Returns `true` if handled, `false` otherwise.
 */
async function handleEbookAction(
  action: string,
  req: any,
  res: any,
  ctx: EbookActionContext
): Promise<boolean> {
  const method = String(req?.method || 'GET').toUpperCase();
  const cleanAction = String(action || '').trim().toLowerCase();

  // 1. GET /api/auth/admin/ebook-public-index — Public safe metadata map (NO URLs or Drive IDs!)
  if (cleanAction === 'ebook-public-index' && method === 'GET') {
    try {
      const [map, activeCounts] = await Promise.all([
        loadAllEbookRecords(ctx.supabase),
        getActiveBorrowerCountsByBook(ctx.supabase),
      ]);
      const ebooks: Record<string, PublicEbookSummary> = {};
      for (const [bookId, rec] of map.entries()) {
        const pub = toPublicEbookSummary(rec, activeCounts.get(bookId) || 0);
        if (pub.has_ebook) {
          ebooks[bookId] = pub;
        }
      }
      res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');
      res.status(200).json({ success: true, ebooks });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 2. GET /api/auth/admin/ebook-admin-detail?bookId=... — Admin-only full metadata
  if (cleanAction === 'ebook-admin-detail' && method === 'GET') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดูรายละเอียด E-book' });
      return true;
    }
    const bookId = String(req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }
    try {
      const rec = await getEbookRecordByBookId(ctx.supabase, bookId);
      res.status(200).json({ success: true, ebook: rec });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดข้อมูลไม่สำเร็จ' });
      return true;
    }
  }

  // 3. POST /api/auth/admin/ebook-save — Admin-only save/update E-book (Tag 538 + Tag 856 / Drive file)
  if (cleanAction === 'ebook-save' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนบันทึกข้อมูล E-book' });
      return true;
    }
    try {
      const body = req?.body || {};
      const saved = await saveEbookRecord(ctx.supabase, {
        book_id: body.book_id || body.bookId,
        tag_538: body.tag_538,
        tag_856_url: body.tag_856_url,
        tag_856_label: body.tag_856_label,
        file_name: body.file_name,
        drive_file_id: body.drive_file_id,
        drive_folder_id: body.drive_folder_id,
        mime_type: body.mime_type,
        file_size: body.file_size,
        loan_days: body.loan_days,
        uploaded_by: body.uploaded_by,
      });
      res.status(200).json({
        success: true,
        ebook: saved,
        publicSummary: toPublicEbookSummary(saved),
      });
      return true;
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'บันทึกข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 4. POST or DELETE /api/auth/admin/ebook-delete — Admin-only remove E-book attachment
  if (cleanAction === 'ebook-delete' && (method === 'POST' || method === 'DELETE')) {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนลบข้อมูล E-book' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }
    try {
      await deleteEbookRecord(ctx.supabase, bookId);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'ลบข้อมูล E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 5. GET /api/auth/admin/ebook-member-loans — Logged-in library member's E-book loans
  if (cleanAction === 'ebook-member-loans' && method === 'GET') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนใช้งาน' });
      return true;
    }
    try {
      const [loans, ebooksMap] = await Promise.all([
        loadMemberEbookLoans(ctx.supabase, member.mbrid),
        loadAllEbookRecords(ctx.supabase),
      ]);
      const enriched = loans.map((l) => {
        const eb = ebooksMap.get(l.book_id);
        return {
          ...l,
          ebook: eb ? toPublicEbookSummary(eb) : null,
        };
      });
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).json({ success: true, loans: enriched });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดรายการยืม E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 6. POST /api/auth/admin/ebook-borrow — Logged-in member borrows an E-book (ONLY for books with E-book!)
  if (cleanAction === 'ebook-borrow' && method === 'POST') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำรายการยืม E-book' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรหัสหนังสือ' });
      return true;
    }
    try {
      const ebook = await getEbookRecordByBookId(ctx.supabase, bookId);
      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(400).json({
          success: false,
          error: 'หนังสือเล่มนี้ไม่มีไฟล์หรือลิงก์ E-book สำหรับยืมอ่านด้วยตนเอง',
        });
        return true;
      }
      const loan = await createMemberEbookLoan(ctx.supabase, member, ebook, 'ยืมผ่าน OPAC (ตนเอง)');
      const counts = await getActiveBorrowerCountsByBook(ctx.supabase);
      res.status(200).json({
        success: true,
        loan: {
          ...loan,
          ebook: toPublicEbookSummary(ebook, counts.get(ebook.book_id) || 1),
        },
      });
      return true;
    } catch (err: any) {
      if (err instanceof EbookConcurrentLimitError) {
        res.status(409).json({
          success: false,
          code: 'EBOOK_CONCURRENT_LIMIT_REACHED',
          activeCount: err.activeCount,
          maxCount: err.maxCount,
          error: err.message,
        });
        return true;
      }
      res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถทำรายการยืม E-book ได้' });
      return true;
    }
  }

  // 7. POST /api/auth/admin/ebook-return — Logged-in member returns an active E-book loan
  if (cleanAction === 'ebook-return' && method === 'POST') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนทำรายการ' });
      return true;
    }
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!bookId && !loanId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืมที่ต้องการคืน' });
      return true;
    }
    try {
      await returnMemberEbookLoan(ctx.supabase, member.mbrid, bookId || undefined, loanId || undefined);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7b. GET /api/auth/admin/ebook-admin-loans — Admin list all E-book loans (for Circulation History, Member Detail & Cataloging History)
  if (cleanAction === 'ebook-admin-loans' && method === 'GET') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนดูประวัติการยืม-คืน E-book' });
      return true;
    }
    try {
      const mbridParam = Number(req?.query?.mbrid || 0);
      const statusParam = String(req?.query?.status || 'all').trim().toLowerCase();
      const validStatus =
        statusParam === 'active' || statusParam === 'returned' || statusParam === 'expired'
          ? statusParam
          : 'all';

      const [loans, ebooksMap, activeCounts] = await Promise.all([
        loadAllEbookLoans(ctx.supabase, {
          mbrid: mbridParam > 0 ? mbridParam : undefined,
          status: validStatus,
        }),
        loadAllEbookRecords(ctx.supabase),
        getActiveBorrowerCountsByBook(ctx.supabase),
      ]);

      const enrichedLoans = loans.map((l) => {
        const eb = ebooksMap.get(l.book_id);
        return {
          ...l,
          fine_amount: 0,
          auto_return_note: 'คืนอัตโนมัติเมื่อครบกำหนด (ไม่มีค่าปรับ)',
          ebook: eb ? toPublicEbookSummary(eb, activeCounts.get(l.book_id) || 0) : null,
        };
      });

      const availableEbooks: PublicEbookSummary[] = [];
      for (const [bId, rec] of ebooksMap.entries()) {
        const pub = toPublicEbookSummary(rec, activeCounts.get(bId) || 0);
        if (pub.has_ebook) {
          availableEbooks.push(pub);
        }
      }

      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).json({
        success: true,
        loans: enrichedLoans,
        availableEbooks,
        maxConcurrentBorrowers: MAX_CONCURRENT_EBOOK_BORROWERS,
      });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'โหลดประวัติการยืม-คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7c. POST /api/auth/admin/ebook-admin-borrow — Staff checks out an E-book for a member (10 concurrent limit enforced)
  if (cleanAction === 'ebook-admin-borrow' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการยืม E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const memberBarcode = String(req?.body?.memberBarcode || req?.body?.member_barcode || '').trim();
    const memberName = String(req?.body?.memberName || req?.body?.member_name || '').trim();
    const operatorName = String(req?.body?.operatorName || req?.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด').trim();

    if (!mbrid || mbrid <= 0 || !bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุข้อมูลสมาชิกและ E-book ที่ต้องการยืม' });
      return true;
    }
    try {
      const ebook = await getEbookRecordByBookId(ctx.supabase, bookId);
      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(400).json({ success: false, error: 'หนังสือเล่มนี้ยังไม่ได้แนบไฟล์หรือลิงก์ E-book' });
        return true;
      }
      const loan = await createMemberEbookLoan(
        ctx.supabase,
        { mbrid, barcode: memberBarcode, fullName: memberName || `สมาชิก #${mbrid}` },
        ebook,
        operatorName
      );
      const counts = await getActiveBorrowerCountsByBook(ctx.supabase);
      res.status(200).json({
        success: true,
        loan: {
          ...loan,
          fine_amount: 0,
          ebook: toPublicEbookSummary(ebook, counts.get(ebook.book_id) || 1),
        },
      });
      return true;
    } catch (err: any) {
      if (err instanceof EbookConcurrentLimitError) {
        res.status(409).json({
          success: false,
          code: 'EBOOK_CONCURRENT_LIMIT_REACHED',
          activeCount: err.activeCount,
          maxCount: err.maxCount,
          error: err.message,
        });
        return true;
      }
      res.status(500).json({ success: false, error: err?.message || 'ทำรายการยืม E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7d. POST /api/auth/admin/ebook-admin-return — Staff returns a member's active E-book loan
  if (cleanAction === 'ebook-admin-return' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการคืน E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!mbrid || (!bookId && !loanId)) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืม E-book ที่ต้องการคืน' });
      return true;
    }
    try {
      await returnMemberEbookLoan(ctx.supabase, mbrid, bookId || undefined, loanId || undefined);
      res.status(200).json({ success: true });
      return true;
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'คืน E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 7e. POST /api/auth/admin/ebook-admin-renew — Staff renews an active E-book loan (no fines)
  if (cleanAction === 'ebook-admin-renew' && method === 'POST') {
    const isAdmin = await ctx.verifyAdmin(req);
    if (!isAdmin) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนทำรายการยืมต่อ E-book' });
      return true;
    }
    const mbrid = Number(req?.body?.mbrid || 0);
    const bookId = String(req?.body?.book_id || req?.body?.bookId || '').trim();
    const loanId = String(req?.body?.loan_id || req?.body?.loanId || '').trim();
    if (!mbrid || (!bookId && !loanId)) {
      res.status(400).json({ success: false, error: 'กรุณาระบุรายการยืม E-book ที่ต้องการยืมต่อ' });
      return true;
    }
    try {
      const ebook = bookId ? await getEbookRecordByBookId(ctx.supabase, bookId) : null;
      const renewed = await renewMemberEbookLoan(
        ctx.supabase,
        mbrid,
        bookId || undefined,
        loanId || undefined,
        ebook?.loan_days || 7
      );
      if (!renewed) {
        res.status(404).json({ success: false, error: 'ไม่พบรายการยืม E-book ที่กำลังยืมอยู่' });
        return true;
      }
      res.status(200).json({ success: true, loan: renewed });
      return true;
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'ยืมต่อ E-book ไม่สำเร็จ' });
      return true;
    }
  }

  // 8. GET /api/auth/admin/ebook-stream?bookId=... — Protected proxy stream (NEVER exposes raw URL or Drive link!)
  if (cleanAction === 'ebook-stream' && method === 'GET') {
    const member = ctx.verifyMember(req);
    if (!member) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกห้องสมุดก่อนเปิดอ่าน E-book' });
      return true;
    }
    const bookId = String(req?.query?.bookId || '').trim();
    if (!bookId) {
      res.status(400).json({ success: false, error: 'กรุณาระบุ bookId' });
      return true;
    }

    try {
      const [ebook, loans] = await Promise.all([
        getEbookRecordByBookId(ctx.supabase, bookId),
        loadMemberEbookLoans(ctx.supabase, member.mbrid),
      ]);

      if (!ebook || !toPublicEbookSummary(ebook).has_ebook) {
        res.status(404).json({ success: false, error: 'ไม่พบไฟล์หรือข้อมูล E-book ของหนังสือเล่มนี้' });
        return true;
      }

      const activeLoan = loans.find((l) => l.book_id === bookId && l.status === 'active');
      if (!activeLoan) {
        res.status(403).json({
          success: false,
          error: 'ท่านยังไม่ได้ทำรายการยืม E-book เล่มนี้ หรือรายการยืมหมดอายุแล้ว',
        });
        return true;
      }

      // Fetch bytes server-side without ever exposing original Google Drive or external URL to client
      let fetched: { buffer: Buffer; contentType: string };
      if (ebook.drive_file_id) {
        fetched = await fetchGoogleDriveFileBytes(ebook.drive_file_id);
      } else if (ebook.tag_856_url) {
        fetched = await fetchExternalEbookBytes(ebook.tag_856_url);
      } else {
        res.status(404).json({ success: false, error: 'ไม่พบต้นทางไฟล์ E-book' });
        return true;
      }

      void recordEbookReadHit(ctx.supabase, member.mbrid, activeLoan);

      const kind = detectContentKind(fetched.contentType, ebook.file_name, fetched.buffer);
      let safeContentType = fetched.contentType || ebook.mime_type || 'application/octet-stream';
      if (kind === 'pdf') safeContentType = 'application/pdf';

      res.setHeader('Content-Type', safeContentType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Ebook-Content-Kind', kind);
      res.setHeader('X-Ebook-Loan-Due', activeLoan.due_date);
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.status(200).send(fetched.buffer);
      return true;
    } catch (err: any) {
      res.status(502).json({
        success: false,
        error: err?.message || 'ไม่สามารถโหลดเนื้อหา E-book จากระบบจัดเก็บได้',
      });
      return true;
    }
  }

  return false;
}


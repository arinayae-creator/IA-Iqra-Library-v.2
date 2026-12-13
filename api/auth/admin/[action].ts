import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as webpushModule from 'web-push';
import { handlePrivateChatAction } from '../../../server/privateChatService.js';

const webpush: typeof webpushModule = (webpushModule as any).default || webpushModule;

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '2mb',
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
    urlPath === '/api/biblio-statuses' ||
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
    /^\/api\/books\/[^/]+\/history\/?$/i.test(urlPath)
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
    'Authorization, Content-Type, Accept, X-Requested-With'
  );

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (typeof req.body === 'string' && req.body.trim()) {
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

function opacAddDays(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return opacBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + Math.max(1, days));
  return dt.toISOString().slice(0, 10);
}

function opacShiftDays(baseYmd: string, days: number): string {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return opacBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function opacDbDatetime(isoOrDate?: string | null): string {
  if (!isoOrDate) return new Date().toISOString().slice(0, 19).replace('T', ' ');
  const s = String(isoOrDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00:00`;
  return s.slice(0, 19).replace('T', ' ');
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

function opacGetServerVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:library@iabs.ac.th').trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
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
  payload: { title: string; body: string; tag: string; url?: string }
): Promise<string[]> {
  const vapid = opacGetServerVapidConfig();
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
        const expired = await opacDispatchWebPush(nextSubs, {
          title: entry.title,
          body: entry.message,
          tag: id,
          url: '/opac',
        });
        if (expired.length > 0) {
          nextSubs = nextSubs.filter((s: any) => !expired.includes(s.endpoint));
        }
      }
      await opacSaveMemberNotificationStore(supabase, {
        ...store,
        [key]: { ...bucket, events: nextEvents, pushSubscriptions: nextSubs },
      });
      return;
    }

    const { data: stateRow, error: stateErr } = await supabase
      .from('member_notification_states')
      .select('push_subscriptions_json')
      .eq('mbrid', safeMbrid)
      .maybeSingle();
    if (!stateErr && Array.isArray(stateRow?.push_subscriptions_json) && stateRow.push_subscriptions_json.length > 0) {
      const subs = stateRow.push_subscriptions_json;
      const expired = await opacDispatchWebPush(subs, {
        title: entry.title,
        body: entry.message,
        tag: id,
        url: '/opac',
      });
      if (expired.length > 0) {
        await supabase
          .from('member_notification_states')
          .update({
            push_subscriptions_json: subs.filter((s: any) => !expired.includes(s.endpoint)),
            updated_at: nowIso,
          })
          .eq('mbrid', safeMbrid);
      }
    }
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

async function opacFetchPagedBooks(supabase: SupabaseClient, selectCols: string): Promise<any[]> {
  const now = Date.now();
  const cached = opacPagedBooksCache.get(selectCols);
  if (cached && now - cached.ts < OPAC_BOOKS_CACHE_TTL_MS) {
    return cached.rows;
  }
  const existingPromise = opacPagedBooksInFlight.get(selectCols);
  if (existingPromise) {
    return existingPromise;
  }

  const includesCover = selectCols.includes('cover_image');
  const customSelect = includesCover
    ? 'id, status, title, author, cover_image, call_number, category, resource_type, storage_location, accession_no, barcode'
    : 'id, status, title, author, call_number, category, resource_type, storage_location, accession_no, barcode';

  const task = (async () => {
    const all: any[] = [];
    const pageSize = 1000;
    const [customRes] = await Promise.all([
      supabase
        .from('book_customizations')
        .select(customSelect)
        .then((r) => r, () => ({ data: [], error: null })),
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

    const customRows = Array.isArray((customRes as any)?.data) ? (customRes as any).data : [];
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
          if (v !== null && v !== undefined && v !== '') {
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
            .in('config_key', ['copy_metadata', 'library_attendance_logs', 'computer_usage_logs', 'biblio_statuses', 'library_settings', 'acq_billing_pos_data']),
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

      const activeLoans = enrichedBooks
        .filter(({ book }) => opacIsCheckedOut(book.status, biblioStatuses) && opacLoanMatchesMember(book, member))
        .map(({ book, ids }) => {
          const priv = opacResolvePriv(member.classification, book, privRes.data || [], matRes.data || [], colRes.data || []);
          const dueDateYmd = opacNormalizeYmd(book.due_date) || '';
          const checkoutDateYmd = opacNormalizeYmd(book.checkout_date) || '';
          const daysRemaining = dueDateYmd ? opacDiffDays(todayYmd, dueDateYmd) : 0;
          const overdueDays = dueDateYmd && daysRemaining < 0 ? Math.abs(daysRemaining) : 0;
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
      const cycles: any[] = [];
      const openCycleByCopy = new Map<number, any>();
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
            existing.status_cd = code === 'lst' ? 'lst' : 'returned';
            existing.status_label = code === 'lst' ? 'แจ้งหาย/ชำรุด' : 'คืนแล้ว';
            openCycleByCopy.delete(copyid);
          } else if (code === 'crt' || code === 'lst') {
            const nextBorrowNum = (borrowCountByBookKey.get(bookKey) || 0) + 1;
            borrowCountByBookKey.set(bookKey, nextBorrowNum);
            const dueY = opacNormalizeYmd(row.due_back_dt);
            cycles.push({
              id: `ret_${copyid}_${row.status_begin_dt}_${i}`,
              book_id: matchedBook ? String(matchedBook.id) : '',
              bibid,
              copyid,
              title: bookTitle,
              author: matchedBook ? String(matchedBook.author || '') : '',
              call_number: matchedBook ? String(matchedBook.call_number || '') : '',
              barcode: matchedBook ? String(matchedBook.barcode || matchedBook.accession_no || '') : '',
              cover_image: matchedBook ? String(matchedBook.cover_image || '') : '',
              status_cd: code === 'lst' ? 'lst' : 'returned',
              status_label: code === 'lst' ? 'แจ้งหาย/ชำรุด' : 'คืนแล้ว',
              borrowed_at: dueY ? opacShiftDays(dueY, -7) : String(row.status_begin_dt || ''),
              due_date: dueY || '',
              returned_at: String(row.status_begin_dt || ''),
              renewal_count: Number(row.renewal_count || 0),
              borrow_times: nextBorrowNum,
            });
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

      // Load member-scoped POS/Billing Notices & Receipts (from system_admin_configs.acq_billing_pos_data & optional fin_* tables)
      const memberBarNorm = String(member.barcode_nmbr || '').trim().toLowerCase();
      const memberNameNorm = String(member.fullName || '').trim().toLowerCase();
      const memberClassDisplay = String(
        member.class_name || member.degree || member.classifyDescription || ''
      ).trim();

      const normalizePosNotice = (raw: any) => {
        if (!raw || typeof raw !== 'object') return null;
        const payload = raw.payload_json && typeof raw.payload_json === 'object' ? raw.payload_json : {};
        const books = Array.isArray(raw.books)
          ? raw.books
          : Array.isArray(raw.books_json)
            ? raw.books_json
            : Array.isArray(payload.books)
              ? payload.books
              : [];
        return {
          id: String(raw.id || ''),
          noticeNo: String(raw.noticeNo || raw.notice_no || ''),
          memberMbrid: raw.memberMbrid !== undefined ? Number(raw.memberMbrid) : raw.member_mbrid !== undefined ? Number(raw.member_mbrid) : undefined,
          memberBarcode: String(raw.memberBarcode || raw.member_barcode || '').trim(),
          memberName: String(raw.memberName || raw.member_name || '').trim(),
          memberClass: String(raw.memberClass || raw.member_class || '').trim(),
          reasonType: String(raw.reasonType || raw.reason_type || 'overdue_fine'),
          accountCategory: String(raw.accountCategory || raw.account_category || '').trim(),
          incidentSubtype: raw.incidentSubtype || raw.incident_subtype || undefined,
          bookTitle: String(raw.bookTitle || raw.book_title || '').trim(),
          books,
          overdueDays: Number(raw.overdueDays ?? raw.overdue_days ?? 0),
          overdueFineAmount: Number(raw.overdueFineAmount ?? raw.overdue_fine_amount ?? 0),
          bookReplacementAmount: Number(raw.bookReplacementAmount ?? raw.book_replacement_amount ?? 0),
          processingFee: Number(raw.processingFee ?? raw.processing_fee ?? 0),
          librarianName: String(raw.librarianName || raw.librarian_name || '').trim(),
          description: String(raw.description || '').trim(),
          originalAmount: Number(raw.originalAmount ?? raw.original_amount ?? 0),
          waivedAmount: Number(raw.waivedAmount ?? raw.waived_amount ?? 0),
          netAmount: Number(raw.netAmount ?? raw.net_amount ?? 0),
          status: String(raw.status || 'unpaid'),
          createdAt: String(raw.createdAt || raw.created_at || ''),
          dueDate: String(raw.dueDate || raw.due_date || ''),
          receiptNo: String(raw.receiptNo || raw.receipt_no || '').trim(),
          backendFineId: String(raw.backendFineId || raw.backend_fine_id || '').trim(),
          waiverReason: String(raw.waiverReason || raw.waiver_reason || '').trim(),
        };
      };

      const normalizePosReceipt = (raw: any) => {
        if (!raw || typeof raw !== 'object') return null;
        const items = Array.isArray(raw.items)
          ? raw.items
          : Array.isArray(raw.items_json)
            ? raw.items_json
            : [];
        const method = String(raw.paymentMethod || raw.payment_method || 'cash');
        const methodLabel =
          String(raw.paymentMethodLabel || raw.payment_method_label || '').trim() ||
          (method === 'qr' ? 'QR Payment' : method === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด');
        return {
          id: String(raw.id || ''),
          receiptNo: String(raw.receiptNo || raw.receipt_no || ''),
          noticeId: String(raw.noticeId || raw.notice_id || ''),
          noticeNo: String(raw.noticeNo || raw.notice_no || ''),
          payerName: String(raw.payerName || raw.payer_name || '').trim(),
          payerCode: String(raw.payerCode || raw.payer_code || '').trim(),
          payerClass: String(raw.payerClass || raw.payer_class || '').trim(),
          accountCategory: String(raw.accountCategory || raw.account_category || '').trim(),
          items: items.map((it: any) => ({
            description: String(it?.description || '').trim(),
            amount: Number(it?.amount || 0),
            quantity: it?.quantity !== undefined ? Number(it.quantity) : undefined,
            unitPrice: it?.unitPrice !== undefined ? Number(it.unitPrice) : undefined,
            unitLabel: it?.unitLabel ? String(it.unitLabel) : undefined,
          })),
          totalAmount: Number(raw.totalAmount ?? raw.total_amount ?? 0),
          paymentMethod: method,
          paymentMethodLabel: methodLabel,
          format: String(raw.format || raw.receipt_format || 'paper'),
          issuedAt: String(raw.issuedAt || raw.issued_at || ''),
          issuedBy: String(raw.issuedBy || raw.issued_by || 'บรรณารักษ์ห้องสมุด').trim(),
          status: String(raw.status || 'issued'),
          notes: String(raw.notes || '').trim(),
        };
      };

      const billingPosCfg =
        configMap.acq_billing_pos_data && typeof configMap.acq_billing_pos_data === 'object'
          ? configMap.acq_billing_pos_data
          : {};
      const allNoticesById = new Map<string, any>();
      for (const raw of [
        ...(Array.isArray(finNoticesRes?.data) ? finNoticesRes.data : []),
        ...(Array.isArray(billingPosCfg.notices) ? billingPosCfg.notices : []),
      ]) {
        const n = normalizePosNotice(raw);
        if (!n || !n.id) continue;
        const matchesMember =
          (n.memberMbrid && Number(n.memberMbrid) === member.mbrid) ||
          (memberBarNorm && n.memberBarcode.toLowerCase() === memberBarNorm) ||
          (memberNameNorm && !n.memberMbrid && !n.memberBarcode && n.memberName.toLowerCase() === memberNameNorm);
        if (matchesMember) allNoticesById.set(n.id, n);
      }
      const memberPosNotices = Array.from(allNoticesById.values());
      const memberNoticeIdSet = new Set(memberPosNotices.map((n) => n.id));
      const memberNoticeNoSet = new Set(memberPosNotices.map((n) => n.noticeNo).filter(Boolean));

      const allReceiptsById = new Map<string, any>();
      for (const raw of [
        ...(Array.isArray(finReceiptsRes?.data) ? finReceiptsRes.data : []),
        ...(Array.isArray(billingPosCfg.receipts) ? billingPosCfg.receipts : []),
      ]) {
        const r = normalizePosReceipt(raw);
        if (!r || !r.id || r.status === 'voided') continue;
        const matchesMember =
          (memberBarNorm && r.payerCode.toLowerCase() === memberBarNorm) ||
          (r.noticeId && memberNoticeIdSet.has(r.noticeId)) ||
          (r.noticeNo && memberNoticeNoSet.has(r.noticeNo)) ||
          (memberNameNorm && !r.payerCode && r.payerName.toLowerCase() === memberNameNorm);
        if (matchesMember) allReceiptsById.set(r.id, r);
      }
      const memberPosReceipts = Array.from(allReceiptsById.values()).sort((a, b) =>
        String(a.issuedAt || '').localeCompare(String(b.issuedAt || ''))
      );

      const usedPosNoticeIds = new Set<string>();
      const usedPosReceiptIds = new Set<string>();

      const buildNoticeLineItems = (notice: any, fallbackTitle: string, fallbackAmount: number, overdueDays: number) => {
        const lines: Array<{ description: string; amount: number; barcode?: string; dueDate?: string; overdueDays?: number }> = [];
        if (notice) {
          const books = Array.isArray(notice.books) ? notice.books : [];
          if (notice.reasonType === 'damaged_lost') {
            if (books.length > 0) {
              for (const b of books) {
                const price = Number(b.price || 0);
                if (price > 0) {
                  lines.push({
                    description: `ค่าชดใช้หนังสือ (${b.title || notice.bookTitle || fallbackTitle})`,
                    amount: price,
                    barcode: String(b.barcode || ''),
                    dueDate: b.dueDate ? String(b.dueDate) : undefined,
                  });
                }
              }
            } else if (Number(notice.bookReplacementAmount || 0) > 0) {
              lines.push({
                description: `ค่าชดใช้หนังสือ (${notice.bookTitle || fallbackTitle})`,
                amount: Number(notice.bookReplacementAmount),
              });
            }
            if (Number(notice.overdueFineAmount || 0) > 0) {
              lines.push({
                description: `ค่าปรับค้างส่งเกินกำหนด${notice.overdueDays ? ` (${notice.overdueDays} วัน)` : ''}`,
                amount: Number(notice.overdueFineAmount),
              });
            }
            if (Number(notice.processingFee || 0) > 0) {
              lines.push({
                description: 'ค่าดำเนินการจัดการทรัพยากร',
                amount: Number(notice.processingFee),
              });
            }
          } else if (notice.reasonType === 'overdue_fine' && books.length > 0) {
            for (const b of books) {
              const fineVal = Number(b.overdueFine || (books.length === 1 ? notice.originalAmount || notice.netAmount : 0));
              lines.push({
                description: `${b.title || notice.bookTitle || fallbackTitle}${b.overdueDays ? ` (เกินกำหนด ${b.overdueDays} วัน)` : ''}`,
                amount: fineVal,
                barcode: String(b.barcode || ''),
                dueDate: b.dueDate ? String(b.dueDate) : undefined,
                overdueDays: Number(b.overdueDays || 0),
              });
            }
          }
          if (lines.length === 0) {
            lines.push({
              description: notice.description || notice.bookTitle || fallbackTitle,
              amount: Number(notice.originalAmount || notice.netAmount || fallbackAmount),
            });
          }
          return lines;
        }
        lines.push({
          description: `${fallbackTitle}${overdueDays > 0 ? ` (เกินกำหนด ${overdueDays} วัน)` : ''}`,
          amount: Number(fallbackAmount || 0),
        });
        return lines;
      };

      const findLinkedReceiptsForNotice = (notice: any) => {
        if (!notice) return [];
        const matched = memberPosReceipts.filter(
          (r) =>
            (r.noticeId && r.noticeId === notice.id) ||
            (r.noticeNo && notice.noticeNo && r.noticeNo === notice.noticeNo) ||
            (notice.receiptNo && r.receiptNo === notice.receiptNo)
        );
        for (const r of matched) usedPosReceiptIds.add(r.id);
        return matched;
      };

      const formatReceiptSnapshot = (r: any, fallbackDueDate: string, fallbackNoticeNo: string) => ({
        id: r.id,
        receiptNo: r.receiptNo,
        noticeNo: r.noticeNo || fallbackNoticeNo || '',
        payerName: r.payerName || member.fullName,
        payerCode: r.payerCode || member.barcode_nmbr,
        payerClass: r.payerClass || memberClassDisplay,
        accountCategory: r.accountCategory || 'ค่าปรับห้องสมุด',
        items:
          Array.isArray(r.items) && r.items.length > 0
            ? r.items
            : [{ description: 'ชำระค่าปรับห้องสมุด', amount: Number(r.totalAmount || 0) }],
        totalAmount: Number(r.totalAmount || 0),
        paymentMethod: r.paymentMethod || 'cash',
        paymentMethodLabel: r.paymentMethodLabel || 'เงินสด',
        issuedAt: r.issuedAt,
        issuedBy: r.issuedBy || 'บรรณารักษ์ห้องสมุด',
        notes: r.notes || '',
        dueDate: fallbackDueDate || '',
      });

      // Overdue & Fine History (9 requested columns) with FIFO payment reconciliation & POS/Billing linkage
      const overdueHistory: any[] = [];
      const accountRows = Array.isArray(accRes.data) ? accRes.data : [];
      const paymentsPool = accountRows
        .filter((tx: any) => {
          const t = String(tx.transaction_type_cd || '').trim().toLowerCase();
          return t === '-p' || (Number(tx.amount || 0) < 0 && t !== '-c');
        })
        .map((tx: any) => ({
          transid: Number(tx.transid || 0),
          remaining: Math.abs(Number(tx.amount || 0)),
          paidAt: String(tx.create_dt || ''),
          description: String(tx.description || '').trim(),
        }));

      let fineBalance = 0;
      const recordedFineKeys = new Set<string>();
      const recordedFineBookIds = new Set<string>();

      for (const tx of accountRows) {
        const amt = Number(tx.amount || 0);
        fineBalance = Number((fineBalance + amt).toFixed(2));
        const txType = String(tx.transaction_type_cd || '').trim().toLowerCase();
        const desc = String(tx.description || '').trim();
        if (txType === '-p') continue;

        const barcodeHint = opacExtractBarcodeFromText(desc);
        const matchedBook =
          (barcodeHint
            ? bookByBarcode.get(barcodeHint.toLowerCase()) ||
              bookByBarcode.get(barcodeHint.replace(/^0+/, '').toLowerCase())
            : undefined) || null;
        const resolvedBarcode = String(
          barcodeHint || matchedBook?.barcode || matchedBook?.accession_no || ''
        ).trim();
        const titleHint = opacExtractTitleHintFromDesc(desc);
        const resolvedTitle = matchedBook ? String(matchedBook.title || '') : titleHint || desc || 'รายการค่าปรับห้องสมุด';
        const txYmd = opacNormalizeYmd(tx.create_dt) || '';
        const matchingCycle = matchedBook
          ? borrowingHistory.find(
              (c) =>
                c.book_id === String(matchedBook.id) &&
                Boolean(c.returned_at) &&
                opacNormalizeYmd(c.returned_at) === txYmd
            ) ||
            borrowingHistory.find(
              (c) =>
                c.book_id === String(matchedBook.id) &&
                Boolean(c.due_date) &&
                Boolean(txYmd) &&
                c.due_date <= txYmd
            )
          : undefined;
        const overdueDaysFromDesc = opacExtractOverdueDaysFromText(desc);
        const resolvedDueDate =
          matchingCycle?.due_date ||
          (txYmd && overdueDaysFromDesc > 0 ? opacShiftDays(txYmd, -overdueDaysFromDesc) : txYmd);
        const computedLateDays =
          overdueDaysFromDesc > 0
            ? overdueDaysFromDesc
            : resolvedDueDate && txYmd
              ? Math.max(0, opacDiffDays(resolvedDueDate, txYmd))
              : 0;

        let feeType: 'ค่าปรับ' | 'เครดิต' | 'ค่าปรับหนังสือหาย/ชำรุด' = 'ค่าปรับ';
        if (txType === '-c' || /เครดิต|credit|ลดหย่อน/i.test(desc)) feeType = 'เครดิต';
        else if (txType === '+n' || /หาย|ชำรุด|lost|damaged/i.test(desc)) feeType = 'ค่าปรับหนังสือหาย/ชำรุด';

        let paidAt = '';
        let paymentStatus: 'ชำระแล้ว' | 'ค้างชำระ' = 'ค้างชำระ';
        let paidAmount = 0;
        let remainingAmount = Number(Math.abs(amt).toFixed(2));
        const allocatedPayments: Array<{ transid: number; paidAt: string; amount: number; description: string }> = [];

        if (feeType === 'เครดิต' || amt <= 0) {
          paymentStatus = 'ชำระแล้ว';
          paidAt = String(tx.create_dt || '');
          paidAmount = Number(Math.abs(amt).toFixed(2));
          remainingAmount = 0;
        } else {
          let toCover = Math.abs(amt);
          let lastPayDt = '';
          for (const p of paymentsPool) {
            if (p.remaining <= 0 || toCover <= 0) continue;
            const take = Math.min(p.remaining, toCover);
            p.remaining = Number((p.remaining - take).toFixed(2));
            toCover = Number((toCover - take).toFixed(2));
            paidAmount = Number((paidAmount + take).toFixed(2));
            lastPayDt = p.paidAt;
            allocatedPayments.push({
              transid: p.transid,
              paidAt: p.paidAt,
              amount: Number(take.toFixed(2)),
              description: p.description,
            });
          }
          remainingAmount = Number(Math.max(0, toCover).toFixed(2));
          if (remainingAmount <= 0.009) {
            paymentStatus = 'ชำระแล้ว';
            paidAt = lastPayDt || String(tx.create_dt || '');
            remainingAmount = 0;
          }
        }

        // Match POS/Billing Notice for this transaction
        const fineAbs = Number(Math.abs(amt).toFixed(2));
        const matchedPosNotice =
          memberPosNotices.find((n) => {
            if (usedPosNoticeIds.has(n.id) || n.status === 'voided') return false;
            if (n.backendFineId && (n.backendFineId === `acc_${tx.transid}` || n.backendFineId === String(tx.transid))) {
              return true;
            }
            return false;
          }) ||
          memberPosNotices.find((n) => {
            if (usedPosNoticeIds.has(n.id) || n.status === 'voided') return false;
            const nBarcodes = (Array.isArray(n.books) ? n.books : [])
              .map((b: any) => String(b?.barcode || '').trim().toLowerCase())
              .filter(Boolean);
            const barMatched =
              Boolean(resolvedBarcode) &&
              (nBarcodes.includes(resolvedBarcode.toLowerCase()) ||
                n.description.toLowerCase().includes(resolvedBarcode.toLowerCase()));
            const titleMatched =
              Boolean(resolvedTitle) &&
              (n.bookTitle.toLowerCase() === resolvedTitle.toLowerCase() ||
                n.description.toLowerCase().includes(resolvedTitle.toLowerCase()));
            const amtMatched = Math.abs(Number(n.netAmount || n.originalAmount || 0) - fineAbs) < 0.02;
            return (barMatched || titleMatched) && amtMatched;
          }) ||
          null;

        if (matchedPosNotice) usedPosNoticeIds.add(matchedPosNotice.id);

        let linkedReceipts = findLinkedReceiptsForNotice(matchedPosNotice);
        if (linkedReceipts.length === 0 && paymentStatus === 'ชำระแล้ว' && fineAbs > 0) {
          const directReceipt = memberPosReceipts.find((r) => {
            if (usedPosReceiptIds.has(r.id)) return false;
            const amtClose = Math.abs(Number(r.totalAmount || 0) - fineAbs) < 0.02;
            const textMatch =
              (resolvedBarcode && r.items.some((it: any) => String(it.description || '').includes(resolvedBarcode))) ||
              (resolvedTitle && r.items.some((it: any) => String(it.description || '').toLowerCase().includes(resolvedTitle.toLowerCase())));
            const dateClose =
              paidAt && r.issuedAt && opacNormalizeYmd(paidAt) === opacNormalizeYmd(r.issuedAt);
            return (amtClose && textMatch) || (amtClose && dateClose);
          });
          if (directReceipt) {
            usedPosReceiptIds.add(directReceipt.id);
            linkedReceipts = [directReceipt];
          }
        }

        const effectiveDueDate = matchedPosNotice?.dueDate || resolvedDueDate || txYmd;
        const effectiveNoticeNo =
          matchedPosNotice?.noticeNo ||
          `INV-${(txYmd || todayYmd).replace(/-/g, '')}-${String(tx.transid || '').padStart(4, '0')}`;
        const invoiceItems = buildNoticeLineItems(matchedPosNotice, resolvedTitle, fineAbs, computedLateDays);
        const invoiceTotal = matchedPosNotice ? Number(matchedPosNotice.netAmount || fineAbs) : fineAbs;

        // Build payment history: ONLY show "ใบเสร็จ" (can_view_receipt: true) when payment is actually paid
        const paymentHistory: any[] = [];
        if (linkedReceipts.length > 0 && (paymentStatus === 'ชำระแล้ว' || matchedPosNotice?.status === 'paid')) {
          for (const r of linkedReceipts) {
            paymentHistory.push({
              id: r.id,
              paid_at: r.issuedAt || paidAt,
              amount: Number(r.totalAmount || 0),
              payment_method: r.paymentMethod,
              payment_method_label: r.paymentMethodLabel,
              receipt_no: r.receiptNo,
              can_view_receipt: true,
              receipt: formatReceiptSnapshot(r, effectiveDueDate, effectiveNoticeNo),
            });
          }
        } else if (paymentStatus === 'ชำระแล้ว' && fineAbs > 0) {
          const paySources =
            allocatedPayments.length > 0
              ? allocatedPayments
              : [{ transid: Number(tx.transid || 0), paidAt: paidAt || String(tx.create_dt || ''), amount: fineAbs, description: desc }];
          for (const p of paySources) {
            const pYmd = (opacNormalizeYmd(p.paidAt) || txYmd || todayYmd).replace(/-/g, '');
            const syntheticReceiptNo = `RE-${pYmd}-${String(p.transid || tx.transid || '0001').padStart(4, '0')}`;
            paymentHistory.push({
              id: `pay_${tx.transid}_${p.transid}`,
              paid_at: p.paidAt || paidAt,
              amount: Number(p.amount || fineAbs),
              payment_method: 'cash',
              payment_method_label: feeType === 'เครดิต' ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
              receipt_no: syntheticReceiptNo,
              can_view_receipt: true,
              receipt: {
                id: `rcp_acc_${tx.transid}_${p.transid}`,
                receiptNo: syntheticReceiptNo,
                noticeNo: effectiveNoticeNo,
                payerName: member.fullName,
                payerCode: member.barcode_nmbr,
                payerClass: memberClassDisplay,
                accountCategory: matchedPosNotice?.accountCategory || feeType,
                items: invoiceItems.map((ln) => ({
                  description: ln.description,
                  amount: paySources.length === 1 ? ln.amount : Number(p.amount || ln.amount),
                })),
                totalAmount: Number(p.amount || fineAbs),
                paymentMethod: 'cash',
                paymentMethodLabel: feeType === 'เครดิต' ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
                issuedAt: p.paidAt || paidAt,
                issuedBy: matchedPosNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
                notes: p.description || '',
                dueDate: effectiveDueDate,
              },
            });
          }
        }

        const effectivePaidTotal =
          paymentStatus === 'ชำระแล้ว'
            ? invoiceTotal
            : paymentHistory.reduce((s, p) => s + Number(p.amount || 0), 0);
        const effectiveRemaining =
          paymentStatus === 'ชำระแล้ว' ? 0 : Math.max(0, Number((invoiceTotal - effectivePaidTotal).toFixed(2)));

        const detailParts = [
          resolvedBarcode ? `บาร์โค้ด ${resolvedBarcode}` : '',
          matchedBook?.call_number ? `เลขเรียก ${matchedBook.call_number}` : '',
          desc,
        ].filter(Boolean);

        overdueHistory.push({
          id: `acc_${tx.transid}`,
          transid: Number(tx.transid || 0),
          source: 'fine_record',
          book_id: matchedBook ? String(matchedBook.id) : '',
          book_barcode: resolvedBarcode,
          paid_at: paidAt || (linkedReceipts[0]?.issuedAt ?? ''),
          fee_type: feeType,
          book_title: resolvedTitle,
          book_detail: detailParts.join(' · '),
          due_date: effectiveDueDate,
          overdue_days: computedLateDays,
          fine_amount: invoiceTotal,
          paid_amount: effectivePaidTotal,
          remaining_amount: effectiveRemaining,
          payment_status: paymentStatus,
          created_at: String(tx.create_dt || ''),
          invoice: {
            id: matchedPosNotice?.id || `inv_acc_${tx.transid}`,
            noticeNo: effectiveNoticeNo,
            reasonType: matchedPosNotice?.reasonType || (feeType === 'ค่าปรับหนังสือหาย/ชำรุด' ? 'damaged_lost' : 'overdue_fine'),
            accountCategory: matchedPosNotice?.accountCategory || feeType,
            description: matchedPosNotice?.description || desc || resolvedTitle,
            items: invoiceItems,
            originalAmount: matchedPosNotice ? Number(matchedPosNotice.originalAmount || invoiceTotal) : invoiceTotal,
            waivedAmount: matchedPosNotice ? Number(matchedPosNotice.waivedAmount || 0) : 0,
            netAmount: invoiceTotal,
            createdAt: matchedPosNotice?.createdAt || String(tx.create_dt || ''),
            dueDate: effectiveDueDate,
            librarianName: matchedPosNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
            status: paymentStatus === 'ชำระแล้ว' ? 'paid' : 'unpaid',
            fromPosBilling: Boolean(matchedPosNotice),
          },
          payment_history: paymentHistory,
        });
        if (matchedBook) {
          recordedFineKeys.add(`${matchedBook.id}_${txYmd}`);
          recordedFineBookIds.add(String(matchedBook.id));
        }
      }

      // Include any standalone POS/Billing Notices created in pos/billing for this member not already linked above
      for (const notice of memberPosNotices) {
        if (usedPosNoticeIds.has(notice.id) || notice.status === 'voided') continue;
        const linkedReceipts = findLinkedReceiptsForNotice(notice);
        const firstBook = Array.isArray(notice.books) && notice.books[0] ? notice.books[0] : null;
        const noticeBarcode = String(firstBook?.barcode || '').trim();
        const noticeBookTitle = String(
          notice.bookTitle || firstBook?.title || notice.description || notice.accountCategory || 'รายการแจ้งชำระค่าบริการ'
        ).trim();
        const matchedBook =
          (noticeBarcode
            ? bookByBarcode.get(noticeBarcode.toLowerCase()) ||
              bookByBarcode.get(noticeBarcode.replace(/^0+/, '').toLowerCase())
            : undefined) || null;
        const isNoticePaid = notice.status === 'paid' || notice.status === 'waived';
        const feeType: 'ค่าปรับ' | 'เครดิต' | 'ค่าปรับหนังสือหาย/ชำรุด' =
          notice.reasonType === 'damaged_lost'
            ? 'ค่าปรับหนังสือหาย/ชำรุด'
            : notice.status === 'waived'
              ? 'เครดิต'
              : 'ค่าปรับ';
        const invoiceItems = buildNoticeLineItems(
          notice,
          noticeBookTitle,
          Number(notice.netAmount || notice.originalAmount || 0),
          Number(notice.overdueDays || 0)
        );
        const noticeNetAmt = Number(notice.netAmount || notice.originalAmount || 0);
        const paymentHistory =
          isNoticePaid
            ? linkedReceipts.length > 0
              ? linkedReceipts.map((r) => ({
                  id: r.id,
                  paid_at: r.issuedAt,
                  amount: Number(r.totalAmount || 0),
                  payment_method: r.paymentMethod,
                  payment_method_label: r.paymentMethodLabel,
                  receipt_no: r.receiptNo,
                  can_view_receipt: true,
                  receipt: formatReceiptSnapshot(r, notice.dueDate || '', notice.noticeNo),
                }))
              : notice.receiptNo || noticeNetAmt > 0
                ? (() => {
                    const paidYmd = (opacNormalizeYmd(notice.createdAt) || todayYmd).replace(/-/g, '');
                    const resolvedReceiptNo =
                      notice.receiptNo || `RE-${paidYmd}-${String(notice.id || '0001').replace(/\D/g, '').slice(-4).padStart(4, '0')}`;
                    return [
                      {
                        id: `pay_ntc_${notice.id}`,
                        paid_at: notice.createdAt || todayYmd,
                        amount: noticeNetAmt,
                        payment_method: 'cash',
                        payment_method_label: notice.status === 'waived' ? 'เครดิต / ลดหย่อน' : 'เงินสด',
                        receipt_no: resolvedReceiptNo,
                        can_view_receipt: true,
                        receipt: {
                          id: `rcp_ntc_${notice.id}`,
                          receiptNo: resolvedReceiptNo,
                          noticeNo: notice.noticeNo,
                          payerName: notice.memberName || member.fullName,
                          payerCode: notice.memberBarcode || member.barcode_nmbr,
                          payerClass: notice.memberClass || memberClassDisplay,
                          accountCategory: notice.accountCategory || feeType,
                          items: invoiceItems.map((ln) => ({ description: ln.description, amount: ln.amount })),
                          totalAmount: noticeNetAmt,
                          paymentMethod: 'cash',
                          paymentMethodLabel: notice.status === 'waived' ? 'เครดิต / ลดหย่อน' : 'เงินสด',
                          issuedAt: notice.createdAt || todayYmd,
                          issuedBy: notice.librarianName || 'บรรณารักษ์ห้องสมุด',
                          notes: '',
                          dueDate: notice.dueDate || '',
                        },
                      },
                    ];
                  })()
                : []
            : [];
        const latestPaidAt = paymentHistory[paymentHistory.length - 1]?.paid_at || '';
        const paidSum = isNoticePaid
          ? Number(notice.netAmount || 0)
          : paymentHistory.reduce((s, p) => s + Number(p.amount || 0), 0);

        overdueHistory.push({
          id: `pos_ntc_${notice.id}`,
          transid: 0,
          source: 'billing_notice',
          book_id: matchedBook ? String(matchedBook.id) : String(firstBook?.bookId || ''),
          book_barcode: noticeBarcode,
          paid_at: latestPaidAt,
          fee_type: feeType,
          book_title: noticeBookTitle,
          book_detail: notice.description || notice.noticeNo,
          due_date: notice.dueDate || '',
          overdue_days: Number(notice.overdueDays || firstBook?.overdueDays || 0),
          fine_amount: Number(notice.netAmount || 0),
          paid_amount: paidSum,
          remaining_amount: isNoticePaid ? 0 : Math.max(0, Number((Number(notice.netAmount || 0) - paidSum).toFixed(2))),
          payment_status: isNoticePaid ? 'ชำระแล้ว' : 'ค้างชำระ',
          created_at: notice.createdAt || notice.dueDate || '',
          invoice: {
            id: notice.id,
            noticeNo: notice.noticeNo,
            reasonType: notice.reasonType,
            accountCategory: notice.accountCategory || feeType,
            description: notice.description || noticeBookTitle,
            items: invoiceItems,
            originalAmount: Number(notice.originalAmount || notice.netAmount || 0),
            waivedAmount: Number(notice.waivedAmount || 0),
            netAmount: Number(notice.netAmount || 0),
            createdAt: notice.createdAt || '',
            dueDate: notice.dueDate || '',
            librarianName: notice.librarianName || 'บรรณารักษ์ห้องสมุด',
            status: notice.status,
            fromPosBilling: true,
          },
          payment_history: paymentHistory,
        });
      }

      for (const loan of activeLoans) {
        if (loan.overdue_days > 0) {
          const activeBarcode = String(loan.barcode || loan.accession_no || '').trim();
          const estFine = Number(loan.estimated_fine || 0);
          overdueHistory.push({
            id: `active_ov_${loan.book_id}`,
            transid: 0,
            source: 'active_overdue',
            book_id: loan.book_id,
            book_barcode: activeBarcode,
            paid_at: '',
            fee_type: 'ค่าปรับ',
            book_title: loan.title,
            book_detail: [
              activeBarcode ? `บาร์โค้ด ${activeBarcode}` : '',
              loan.call_number ? `เลขเรียก ${loan.call_number}` : '',
              `กำลังค้างส่ง (อัตราค่าปรับ ฿${loan.daily_fine_rate}/วัน)`,
            ]
              .filter(Boolean)
              .join(' · '),
            due_date: loan.due_date,
            overdue_days: loan.overdue_days,
            fine_amount: estFine,
            paid_amount: 0,
            remaining_amount: estFine,
            payment_status: 'ค้างชำระ',
            created_at: todayYmd,
            invoice: {
              id: `inv_active_${loan.book_id}`,
              noticeNo: `EST-${(loan.due_date || todayYmd).replace(/-/g, '')}`,
              reasonType: 'overdue_fine',
              accountCategory: 'ค่าปรับเกินกำหนด',
              description: `ค่าปรับค้างส่งเกินกำหนด ${loan.overdue_days} วัน (${loan.title})`,
              items: [
                {
                  description: `${loan.title} (เกินกำหนด ${loan.overdue_days} วัน · ฿${loan.daily_fine_rate}/วัน)`,
                  amount: estFine,
                  barcode: activeBarcode,
                  dueDate: loan.due_date,
                  overdueDays: loan.overdue_days,
                },
              ],
              originalAmount: estFine,
              waivedAmount: 0,
              netAmount: estFine,
              createdAt: todayYmd,
              dueDate: loan.due_date,
              librarianName: 'บรรณารักษ์ห้องสมุด',
              status: 'unpaid',
              fromPosBilling: false,
            },
            payment_history: [],
          });
        }
      }

      for (const c of borrowingHistory) {
        if (!c.returned_at || !c.due_date) continue;
        const retYmd = opacNormalizeYmd(c.returned_at);
        if (!retYmd) continue;
        const lateDays = opacDiffDays(c.due_date, retYmd);
        if (lateDays > 0 && !recordedFineKeys.has(`${c.book_id}_${retYmd}`) && !recordedFineBookIds.has(String(c.book_id))) {
          const cycleBarcode = String(c.barcode || '').trim();
          // Check if there is an unallocated -p payment in paymentsPool matching this return date or book
          const matchedPoolPayment = paymentsPool.find(
            (p) =>
              p.remaining > 0.009 &&
              (opacNormalizeYmd(p.paidAt) === retYmd ||
                (cycleBarcode && p.description.includes(cycleBarcode)) ||
                (c.title && p.description.toLowerCase().includes(String(c.title).toLowerCase())))
          );
          const allocatedAmt = matchedPoolPayment ? Number(matchedPoolPayment.remaining.toFixed(2)) : 0;
          if (matchedPoolPayment) {
            matchedPoolPayment.remaining = 0;
          }
          const payDt = matchedPoolPayment?.paidAt || c.returned_at;
          const pYmd = (opacNormalizeYmd(payDt) || retYmd).replace(/-/g, '');
          const matchedPosReceipt =
            allocatedAmt > 0
              ? memberPosReceipts.find(
                  (r) =>
                    !usedPosReceiptIds.has(r.id) &&
                    Math.abs(Number(r.totalAmount || 0) - allocatedAmt) < 0.02
                )
              : undefined;
          if (matchedPosReceipt) usedPosReceiptIds.add(matchedPosReceipt.id);

          const latePaymentHistory =
            allocatedAmt > 0
              ? matchedPosReceipt
                ? [
                    {
                      id: matchedPosReceipt.id,
                      paid_at: matchedPosReceipt.issuedAt || payDt,
                      amount: Number(matchedPosReceipt.totalAmount || allocatedAmt),
                      payment_method: matchedPosReceipt.paymentMethod,
                      payment_method_label: matchedPosReceipt.paymentMethodLabel,
                      receipt_no: matchedPosReceipt.receiptNo,
                      can_view_receipt: true,
                      receipt: formatReceiptSnapshot(matchedPosReceipt, c.due_date, `RET-${retYmd.replace(/-/g, '')}`),
                    },
                  ]
                : [
                    {
                      id: `pay_late_${c.id}_${matchedPoolPayment?.transid || 0}`,
                      paid_at: payDt,
                      amount: allocatedAmt,
                      payment_method: 'cash',
                      payment_method_label: 'ชำระที่เคาน์เตอร์ห้องสมุด',
                      receipt_no: `RE-${pYmd}-${String(matchedPoolPayment?.transid || '0001').padStart(4, '0')}`,
                      can_view_receipt: true,
                      receipt: {
                        id: `rcp_late_${c.id}_${matchedPoolPayment?.transid || 0}`,
                        receiptNo: `RE-${pYmd}-${String(matchedPoolPayment?.transid || '0001').padStart(4, '0')}`,
                        noticeNo: `RET-${retYmd.replace(/-/g, '')}`,
                        payerName: member.fullName,
                        payerCode: member.barcode_nmbr,
                        payerClass: memberClassDisplay,
                        accountCategory: 'ค่าปรับเกินกำหนด',
                        items: [{ description: `${c.title} (ส่งคืนล่าช้า ${lateDays} วัน)`, amount: allocatedAmt }],
                        totalAmount: allocatedAmt,
                        paymentMethod: 'cash',
                        paymentMethodLabel: 'ชำระที่เคาน์เตอร์ห้องสมุด',
                        issuedAt: payDt,
                        issuedBy: 'บรรณารักษ์ห้องสมุด',
                        notes: matchedPoolPayment?.description || '',
                        dueDate: c.due_date,
                      },
                    },
                  ]
              : [];

          overdueHistory.push({
            id: `late_cycle_${c.id}`,
            transid: matchedPoolPayment?.transid || 0,
            source: 'returned_late',
            book_id: c.book_id,
            book_barcode: cycleBarcode,
            paid_at: allocatedAmt > 0 ? payDt : '',
            fee_type: 'ค่าปรับ',
            book_title: c.title,
            book_detail: [
              cycleBarcode ? `บาร์โค้ด ${cycleBarcode}` : '',
              c.call_number ? `เลขเรียก ${c.call_number}` : '',
              `ส่งคืนล่าช้า ${lateDays} วัน`,
            ]
              .filter(Boolean)
              .join(' · '),
            due_date: c.due_date,
            overdue_days: lateDays,
            fine_amount: allocatedAmt,
            paid_amount: allocatedAmt,
            remaining_amount: 0,
            payment_status: 'ชำระแล้ว',
            created_at: c.returned_at,
            invoice: {
              id: `inv_ret_${c.id}`,
              noticeNo: `RET-${retYmd.replace(/-/g, '')}`,
              reasonType: 'overdue_fine',
              accountCategory: 'ค่าปรับเกินกำหนด',
              description: allocatedAmt > 0 ? `ส่งคืนล่าช้า ${lateDays} วัน` : `ส่งคืนล่าช้า ${lateDays} วัน (ไม่มียอดค่าปรับ)`,
              items: [
                {
                  description: `${c.title} (ส่งคืนล่าช้า ${lateDays} วัน)`,
                  amount: allocatedAmt,
                  barcode: cycleBarcode,
                  dueDate: c.due_date,
                  overdueDays: lateDays,
                },
              ],
              originalAmount: allocatedAmt,
              waivedAmount: 0,
              netAmount: allocatedAmt,
              createdAt: c.returned_at,
              dueDate: c.due_date,
              librarianName: 'บรรณารักษ์ห้องสมุด',
              status: 'paid',
              fromPosBilling: false,
            },
            payment_history: latePaymentHistory,
          });
        }
      }

      // Include any remaining unallocated -p payments so direct payments without a prior + charge still show a receipt
      for (const p of paymentsPool) {
        if (p.remaining <= 0.009) continue;
        const payAmt = Number(p.remaining.toFixed(2));
        const pYmd = opacNormalizeYmd(p.paidAt) || todayYmd;
        const pYmdClean = pYmd.replace(/-/g, '');
        const matchedPosReceipt = memberPosReceipts.find(
          (r) => !usedPosReceiptIds.has(r.id) && Math.abs(Number(r.totalAmount || 0) - payAmt) < 0.02
        );
        if (matchedPosReceipt) usedPosReceiptIds.add(matchedPosReceipt.id);
        const receiptNo =
          matchedPosReceipt?.receiptNo || `RE-${pYmdClean}-${String(p.transid || '0001').padStart(4, '0')}`;
        const desc = p.description || 'ชำระค่าปรับห้องสมุด';
        const barcodeHint = opacExtractBarcodeFromText(desc);
        const matchedBook =
          (barcodeHint
            ? bookByBarcode.get(barcodeHint.toLowerCase()) ||
              bookByBarcode.get(barcodeHint.replace(/^0+/, '').toLowerCase())
            : undefined) || null;
        const resolvedBarcode = String(barcodeHint || matchedBook?.barcode || matchedBook?.accession_no || '').trim();
        const titleHint = opacExtractTitleHintFromDesc(desc);
        const resolvedTitle = matchedBook ? String(matchedBook.title || '') : titleHint || desc;
        overdueHistory.push({
          id: `pay_only_${p.transid}`,
          transid: p.transid,
          source: 'fine_record',
          book_id: matchedBook ? String(matchedBook.id) : '',
          book_barcode: resolvedBarcode,
          paid_at: p.paidAt || pYmd,
          fee_type: /หาย|ชำรุด|lost|damaged/i.test(desc) ? 'ค่าปรับหนังสือหาย/ชำรุด' : 'ค่าปรับ',
          book_title: resolvedTitle,
          book_detail: desc,
          due_date: pYmd,
          overdue_days: 0,
          fine_amount: payAmt,
          paid_amount: payAmt,
          remaining_amount: 0,
          payment_status: 'ชำระแล้ว',
          created_at: p.paidAt || pYmd,
          invoice: {
            id: `inv_pay_${p.transid}`,
            noticeNo: matchedPosReceipt?.noticeNo || `INV-${pYmdClean}-${String(p.transid || '0001').padStart(4, '0')}`,
            reasonType: /หาย|ชำรุด|lost|damaged/i.test(desc) ? 'damaged_lost' : 'overdue_fine',
            accountCategory: matchedPosReceipt?.accountCategory || 'ค่าปรับห้องสมุด',
            description: desc,
            items: [{ description: resolvedTitle, amount: payAmt, barcode: resolvedBarcode }],
            originalAmount: payAmt,
            waivedAmount: 0,
            netAmount: payAmt,
            createdAt: p.paidAt || pYmd,
            dueDate: pYmd,
            librarianName: matchedPosReceipt?.issuedBy || 'บรรณารักษ์ห้องสมุด',
            status: 'paid',
            fromPosBilling: Boolean(matchedPosReceipt),
          },
          payment_history: [
            matchedPosReceipt
              ? {
                  id: matchedPosReceipt.id,
                  paid_at: matchedPosReceipt.issuedAt || p.paidAt,
                  amount: Number(matchedPosReceipt.totalAmount || payAmt),
                  payment_method: matchedPosReceipt.paymentMethod,
                  payment_method_label: matchedPosReceipt.paymentMethodLabel,
                  receipt_no: matchedPosReceipt.receiptNo,
                  can_view_receipt: true,
                  receipt: formatReceiptSnapshot(matchedPosReceipt, pYmd, matchedPosReceipt.noticeNo || ''),
                }
              : {
                  id: `pay_direct_${p.transid}`,
                  paid_at: p.paidAt || pYmd,
                  amount: payAmt,
                  payment_method: 'cash',
                  payment_method_label: 'ชำระที่เคาน์เตอร์ห้องสมุด',
                  receipt_no: receiptNo,
                  can_view_receipt: true,
                  receipt: {
                    id: `rcp_direct_${p.transid}`,
                    receiptNo,
                    noticeNo: `INV-${pYmdClean}-${String(p.transid || '0001').padStart(4, '0')}`,
                    payerName: member.fullName,
                    payerCode: member.barcode_nmbr,
                    payerClass: memberClassDisplay,
                    accountCategory: 'ค่าปรับห้องสมุด',
                    items: [{ description: resolvedTitle, amount: payAmt }],
                    totalAmount: payAmt,
                    paymentMethod: 'cash',
                    paymentMethodLabel: 'ชำระที่เคาน์เตอร์ห้องสมุด',
                    issuedAt: p.paidAt || pYmd,
                    issuedBy: 'บรรณารักษ์ห้องสมุด',
                    notes: desc,
                    dueDate: pYmd,
                  },
                },
          ],
        });
      }

      // Sort strictly by latest fine/payment transaction first (most recent on top)
      const toOverdueSortEpoch = (row: any): number => {
        const candidates = [row.paid_at, row.created_at, row.due_date];
        for (const raw of candidates) {
          const s = String(raw || '').trim();
          if (!s) continue;
          const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T23:59:59` : s.replace(' ', 'T');
          const t = new Date(normalized).getTime();
          if (!Number.isNaN(t)) return t;
        }
        return 0;
      };
      overdueHistory.sort((a, b) => {
        const diff = toOverdueSortEpoch(b) - toOverdueSortEpoch(a);
        if (diff !== 0) return diff;
        return Number(b.transid || 0) - Number(a.transid || 0);
      });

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
          reservationsCount: reservations.length,
          fineBalance: Math.max(0, fineBalance),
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
        await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'hld',
          status_begin_dt: holdBeginDt,
          due_back_dt: `${expiresAt} 00:00:00`,
          mbrid: session.mbrid,
        });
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
        generatedAt: new Date().toISOString(),
      });
      return true;
    } catch {
      res.status(500).json({ success: false, error: 'ไม่สามารถโหลดรายการแจ้งเตือนเจ้าหน้าที่ได้' });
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
            .in('config_key', ['copy_metadata', 'biblio_statuses', 'library_settings', 'notification_settings']),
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

      for (const { book } of enrichedBooks) {
        if (!opacIsCheckedOut(book.status, biblioStatuses) || !opacLoanMatchesMember(book, member)) continue;
        const dueDateYmd = opacNormalizeYmd(book.due_date) || '';
        const daysRemaining = dueDateYmd ? opacDiffDays(todayYmd, dueDateYmd) : 0;
        const overdueDays = dueDateYmd && daysRemaining < 0 ? Math.abs(daysRemaining) : 0;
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
      const vapid = opacGetServerVapidConfig();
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
          expiredSet = new Set(await opacDispatchWebPush(allSubs, { title, body: message, tag: id, url: '/opac' }));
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
          const expired = await opacDispatchWebPush(allSubs, { title, body: message, tag: id, url: '/opac' });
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
        const vapid = opacGetServerVapidConfig();
        if (vapid && existingSubs.length > 0) {
          await opacDispatchWebPush(existingSubs, {
            title: 'ทดสอบการแจ้งเตือนห้องสมุด IAB IQRA LIBRARY',
            body: 'ระบบการแจ้งเตือนผ่านเบราว์เซอร์และมือถือพร้อมใช้งานแล้ว',
            tag: `test_push_${Date.now()}`,
            url: '/opac',
          });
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
  await supabase.from('system_admin_configs').upsert(
    {
      config_key: 'copy_metadata',
      config_value: copyMeta,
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
  if (p === '/api/recommended-books' && m === 'POST') return true;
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
  if (p.startsWith('/api/mysql/config/') && m !== 'GET') return true;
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
      res.status(200).json({ success: true, configured: false, connected: false, schemaReady: false, tableCount: 0 });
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
        { config_key: 'acq_procurement_data', config_value: req.body || {}, updated_at: new Date().toISOString() },
        { onConflict: 'config_key' }
      );
      res.status(error ? 500 : 200).json({ success: !error, configured: false, supabaseSynced: !error });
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
        await Promise.all([
          supabase.from('opac_search_keyword_logs').insert({ keyword: kw, created_at: nowIso }).then((r) => r, () => null),
          supabase.from('system_admin_configs').upsert(
            { config_key: 'opac_search_keyword_logs', config_value: next, updated_at: nowIso },
            { onConflict: 'config_key' }
          ),
        ]);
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
        await Promise.all([
          supabase
            .from('opac_bib_view_counts')
            .upsert({ book_id: bookId, view_count: map[bookId], updated_at: nowIso }, { onConflict: 'book_id' })
            .then((r) => r, () => null),
          supabase.from('system_admin_configs').upsert(
            { config_key: 'opac_bib_view_counts', config_value: map, updated_at: nowIso },
            { onConflict: 'config_key' }
          ),
        ]);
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
      await supabase.from('system_admin_configs').upsert({ config_key: cfgKey, config_value: next, updated_at: nowIso }, { onConflict: 'config_key' });
      res.status(200).json({ success: true });
      return;
    }
    if (routePath === '/api/mysql/catalog/damaged-notes' && method === 'PUT') {
      await supabase.from('system_admin_configs').upsert(
        { config_key: 'catalog_damaged_notes', config_value: req.body || {}, updated_at: new Date().toISOString() },
        { onConflict: 'config_key' }
      );
      res.status(200).json({ success: true });
      return;
    }
    if (routePath === '/api/mysql/marc21/sync' && method === 'POST') {
      res.status(200).json({ success: true, synced: 0 });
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
      const targetBookId = decodeURIComponent(bookHistMatch[1]).trim();
      const { data: bk } = await supabase.from('books').select('*').eq('id', targetBookId).maybeSingle();
      if (!bk) {
        res.status(200).json({ success: true, history: [] });
        return;
      }
      const { copyid } = opacResolveBookIds(bk);
      const [{ data: hist }, { data: members }, { data: statuses }] = await Promise.all([
        supabase.from('biblio_status_hist').select('*').eq('copyid', copyid).order('status_begin_dt', { ascending: false }).limit(100),
        supabase.from('member').select('mbrid, pre_name, first_name, last_name, barcode_nmbr'),
        supabase.from('biblio_status_dm').select('code, description'),
      ]);
      const memMap = new Map<number, any>();
      for (const m of members || []) memMap.set(Number(m.mbrid), m);
      const stMap = new Map<string, string>();
      for (const st of statuses || []) stMap.set(String(st.code || '').toLowerCase(), String(st.description || ''));
      const enriched = (hist || []).map((h: any) => {
        const m = h.mbrid ? memMap.get(Number(h.mbrid)) : null;
        const cd = String(h.status_cd || '').toLowerCase();
        return {
          ...h,
          status_description: cd === 'rnw' ? 'ยืมต่อ' : stMap.get(cd) || cd,
          member_name: m ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name || ''} ${m.last_name || ''}`.trim() : '-',
          member_barcode: m?.barcode_nmbr || '',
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
        const stationId = String(req.body?.stationId || 'PC-01').trim();
        const purpose = String(req.body?.purpose || 'สืบค้นข้อมูล / ทำรายงาน').trim();
        if (!rawCode) {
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
            String(m.barcode_nmbr || '').toLowerCase() === q ||
            String(m.mbrid || '') === rawCode ||
            String(m.username || '').toLowerCase() === q
        );
        const nowIso = new Date().toISOString();
        const entry = {
          id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          stationId,
          mbrid: Number(matched?.mbrid || 0),
          barcode: String(matched?.barcode_nmbr || rawCode),
          memberName: matched
            ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
            : rawCode,
          degree: String(matched?.degree || matched?.academy || 'นักเรียน/นักศึกษา'),
          purpose,
          startedAt: nowIso,
          endedAt: null,
          status: 'active',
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
        const [accRows, memRows, clsRes] = await Promise.all([
          vercelFetchAllRows(supabase, 'member_account'),
          vercelFetchAllRows(supabase, 'member'),
          supabase.from('mbr_classify_dm').select('code, description'),
        ]);
        const clsMap = new Map<number, string>();
        for (const c of clsRes.data || []) clsMap.set(Number(c.code), String(c.description || '').trim());
        const memMap = new Map<number, any>();
        for (const m of memRows) memMap.set(Number(m.mbrid), m);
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
        const totalOutstanding = Number(outstandingMembers.reduce((s, r) => s + r.outstanding_amount, 0).toFixed(2));
        res.status(200).json({ success: true, totalOutstanding, count: outstandingMembers.length, members: outstandingMembers, outstandingMembers });
        return;
      }

      // GET /api/fines/member-account-payments
      if (routePath === '/api/fines/member-account-payments' && method === 'GET') {
        const [accRows, memRows] = await Promise.all([
          vercelFetchAllRows(supabase, 'member_account'),
          vercelFetchAllRows(supabase, 'member', 'mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree'),
        ]);
        const memMap = new Map<number, any>();
        for (const m of memRows) memMap.set(Number(m.mbrid), m);
        const payments = accRows
          .filter((r) => Number(r.amount || 0) < 0 || String(r.transaction_type_cd || '').startsWith('-'))
          .sort((a, b) => String(b.create_dt || '').localeCompare(String(a.create_dt || '')))
          .slice(0, 500)
          .map((r) => {
            const m = memMap.get(Number(r.mbrid));
            return {
              ...r,
              amount: Math.abs(Number(r.amount || 0)),
              member_name: m ? `${m.first_name || ''} ${m.last_name || ''}`.trim() : `สมาชิก #${r.mbrid}`,
              member_barcode: m?.barcode_nmbr || String(r.mbrid),
              member_class: m?.class || '',
              member_degree: m?.degree || '',
            };
          });
        res.status(200).json({ success: true, payments });
        return;
      }

      // GET /api/fines/member-billing-candidates
      if (routePath === '/api/fines/member-billing-candidates' && method === 'GET') {
        const [memRows, accRows, booksRaw, copyMeta, statusRes] = await Promise.all([
          vercelFetchAllRows(supabase, 'member'),
          vercelFetchAllRows(supabase, 'member_account'),
          opacFetchPagedBooks(supabase, 'id, title, status, accession_no, barcode'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
        ]);
        const statuses = statusRes.data || [];
        const todayYmd = opacBangkokTodayYmd();
        const balByMbrid = new Map<number, number>();
        for (const r of accRows) {
          const mid = Number(r.mbrid || 0);
          balByMbrid.set(mid, Number(((balByMbrid.get(mid) || 0) + Number(r.amount || 0)).toFixed(2)));
        }
        const overdueByMemberKey = new Map<string, number>();
        for (const rawB of booksRaw) {
          if (!opacIsCheckedOut(rawB.status, statuses)) continue;
          const b = opacApplyCopyMeta(rawB, copyMeta);
          const dueYmd = opacNormalizeYmd(b.due_date) || '';
          if (dueYmd && todayYmd > dueYmd && b.borrower_id) {
            const k = String(b.borrower_id).trim().toLowerCase();
            overdueByMemberKey.set(k, (overdueByMemberKey.get(k) || 0) + 1);
          }
        }
        const candidates = memRows
          .map((raw) => {
            const m = vercelNormalizeMemberRecord(raw);
            const balance = balByMbrid.get(m.mbrid) || 0;
            const overdueCount = Math.max(
              overdueByMemberKey.get(String(m.mbrid)) || 0,
              m.barcode_nmbr ? overdueByMemberKey.get(m.barcode_nmbr.toLowerCase()) || 0 : 0
            );
            return {
              ...m,
              full_name: `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim(),
              fine_balance: balance,
              overdue_count: overdueCount,
              has_outstanding: balance > 0.009 || overdueCount > 0,
            };
          })
          .filter((c) => c.has_outstanding)
          .sort((a, b) => b.fine_balance - a.fine_balance || b.overdue_count - a.overdue_count);
        res.status(200).json({ success: true, candidates });
        return;
      }

      // GET /api/fines/member-billing-detail/:mbrid
      const billDetMatch = routePath.match(/^\/api\/fines\/member-billing-detail\/(\d+)$/);
      if (billDetMatch && method === 'GET') {
        const targetMbrid = parseInt(billDetMatch[1], 10);
        const [{ data: mData }, accRes, booksRaw, copyMeta, statusRes] = await Promise.all([
          supabase.from('member').select('*').eq('mbrid', targetMbrid).maybeSingle(),
          supabase.from('member_account').select('*').eq('mbrid', targetMbrid).order('transid', { ascending: false }),
          opacFetchPagedBooks(supabase, 'id, title, author, status, accession_no, barcode, cover_image, resource_type'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
        ]);
        if (!mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
          return;
        }
        const safeMem = opacSafeMember(mData);
        const statuses = statusRes.data || [];
        const todayYmd = opacBangkokTodayYmd();
        const activeOverdueLoans = booksRaw
          .map((b) => opacApplyCopyMeta(b, copyMeta))
          .filter((b) => opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem))
          .map((b) => {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            const overdueDays = dueYmd && todayYmd > dueYmd ? opacDiffDays(dueYmd, todayYmd) : 0;
            const rate = Number(b.fine_per_day ?? 1) || 1;
            return { ...b, overdue_days: overdueDays, daily_rate: rate, estimated_fine: Number((overdueDays * rate).toFixed(2)) };
          });
        const accounts = accRes.data || [];
        const fineBalance = Number(accounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
        res.status(200).json({
          success: true,
          member: vercelNormalizeMemberRecord(mData),
          accounts,
          fineBalance,
          activeLoans: activeOverdueLoans,
          overdueLoans: activeOverdueLoans.filter((l) => l.overdue_days > 0),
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
        const nowIso = new Date().toISOString();
        fines[idx] = { ...fines[idx], status: 'paid', paid_at: nowIso };
        await supabase.from('system_admin_configs').upsert({ config_key: 'member_fines', config_value: fines, updated_at: nowIso }, { onConflict: 'config_key' });
        res.status(200).json({ success: true, fine: fines[idx] });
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
      const [booksRaw, copyMeta, statusRes, histRes, memRows, accRows, holdsRes, scanRes, staffRes, clsRes] = await Promise.all([
        opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, category, resource_type, storage_location'),
        vercelLoadCopyMetadata(supabase),
        supabase.from('biblio_status_dm').select('code, description'),
        supabase.from('biblio_status_hist').select('*').order('status_begin_dt', { ascending: false }).limit(3000),
        vercelFetchAllRows(supabase, 'member'),
        vercelFetchAllRows(supabase, 'member_account'),
        supabase.from('biblio_hold').select('*').order('hold_begin_dt', { ascending: false }).limit(500),
        supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('staff').select('userid, username, first_name, last_name'),
        supabase.from('mbr_classify_dm').select('code, description'),
      ]);
      const statuses = statusRes.data || [];
      const clsMap = new Map<number, string>();
      for (const c of clsRes.data || []) clsMap.set(Number(c.code), String(c.description || '').trim());
      const staffMap = new Map<number, string>();
      for (const s of staffRes.data || []) staffMap.set(Number(s.userid), `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || ''));
      const bookByCopyId = new Map<number, any>();
      const loanCountMap = new Map<string, number>();
      for (const rawB of booksRaw) {
        const b = opacApplyCopyMeta(rawB, copyMeta);
        const { copyid } = opacResolveBookIds(b);
        if (!bookByCopyId.has(copyid)) bookByCopyId.set(copyid, b);
        if (opacIsCheckedOut(b.status, statuses) && b.borrower_id) {
          const k = String(b.borrower_id).trim().toLowerCase();
          loanCountMap.set(k, (loanCountMap.get(k) || 0) + 1);
        }
      }
      const memberById = new Map<number, any>();
      const enrichedMembers = memRows.map((raw) => {
        const m = vercelNormalizeMemberRecord(raw);
        const resolved = {
          ...m,
          class: String(m.class || '').trim() || clsMap.get(m.classification) || '',
          active_loans_count: Math.max(
            loanCountMap.get(String(m.mbrid)) || 0,
            m.barcode_nmbr ? loanCountMap.get(m.barcode_nmbr.toLowerCase()) || 0 : 0
          ),
        };
        memberById.set(m.mbrid, resolved);
        return resolved;
      });
      const stMap = new Map<string, string>();
      for (const st of statuses) stMap.set(String(st.code || '').toLowerCase(), String(st.description || ''));
      const history = (histRes.data || []).map((h: any) => {
        const b = bookByCopyId.get(Number(h.copyid));
        const m = h.mbrid ? memberById.get(Number(h.mbrid)) : null;
        const cd = String(h.status_cd || '').trim().toLowerCase();
        return {
          ...h,
          status_cd: cd,
          status_description: cd === 'rnw' ? 'ยืมต่อ' : stMap.get(cd) || cd,
          book_id: b?.id || '',
          book_title: b?.title || `รายการทรัพยากร #${h.copyid}`,
          book_barcode: b ? opacFormatAcc(b.accession_no || b.barcode) || b.id : String(h.copyid),
          resource_type: b?.resource_type || '-',
          category: b?.category || '-',
          member_name: m ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name} ${m.last_name}`.trim() : '-',
          member_barcode: m?.barcode_nmbr || '',
          member_class: m?.class || '',
          member_degree: m?.degree || '',
          operator_name: (h.user_id ? staffMap.get(Number(h.user_id)) : '') || b?.checked_out_by || '-',
        };
      });
      const accounts = accRows.map((a) => {
        const m = a.mbrid ? memberById.get(Number(a.mbrid)) : null;
        return {
          ...a,
          member_name: m ? `${m.first_name} ${m.last_name}`.trim() : `สมาชิก #${a.mbrid}`,
          member_barcode: m?.barcode_nmbr || '',
          member_class: m?.class || '',
        };
      });
      res.status(200).json({
        success: true,
        history,
        members: enrichedMembers,
        accounts,
        reservations: holdsRes.data || [],
        scans: scanRes.data || [],
        damageLostRecords: [],
      });
      return;
    }

    // 0o. Admin maintenance & test notification endpoints
    if (routePath === '/api/admin/cascade-rename' && method === 'POST') {
      res.status(200).json({ success: true, updatedCount: 0 });
      return;
    }
    if (routePath === '/api/admin/clean-dummy-books' && method === 'POST') {
      res.status(200).json({ success: true, deletedCount: 0 });
      return;
    }
    if (routePath === '/api/notifications/test-send' && method === 'POST') {
      res.status(200).json({ success: true, message: 'บันทึกคำสั่งทดสอบการแจ้งเตือนเรียบร้อยแล้ว' });
      return;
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

    // 2. GET /api/return-cart
    if (routePath === '/api/return-cart' && method === 'GET') {
      const { data } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'return_cart_logs')
        .maybeSingle();
      const logs = Array.isArray(data?.config_value) ? data.config_value : [];
      res.status(200).json({ success: true, logs });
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
      const [memRows, accRows, booksRaw, copyMeta, statusRes] = await Promise.all([
        vercelFetchAllRows(supabase, 'member'),
        vercelFetchAllRows(supabase, 'member_account', 'mbrid, amount'),
        opacFetchPagedBooks(supabase, 'id, status, accession_no, barcode'),
        vercelLoadCopyMetadata(supabase),
        supabase.from('biblio_status_dm').select('code, description'),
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
        const m = vercelNormalizeMemberRecord(raw);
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
          `${m.pre_name} ${m.first_name} ${m.last_name} ${m.nickname || ''} ${m.barcode_nmbr} ${m.username || ''} ${m.home_phone || ''} ${m.degree || ''} ${m.academy || ''} ${m.class || ''}`
            .toLowerCase()
            .includes(q)
        );
      }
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
      res.status(200).json({ success: true, member: vercelNormalizeMemberRecord(inserted) });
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

    // 10. POST /api/members/print-report
    if (routePath === '/api/members/print-report' && method === 'POST') {
      const rawIds: any[] = Array.isArray(req.body?.mbrids) ? req.body.mbrids : [];
      const cleanIds = Array.from(new Set(rawIds.map((v) => parseInt(String(v), 10)).filter((n) => !Number.isNaN(n) && n > 0))).slice(0, 200);
      if (cleanIds.length === 0) {
        res.status(400).json({ success: false, error: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการเพื่อพิมพ์เอกสาร' });
        return;
      }
      const [membersRes, histRes, accRes] = await Promise.all([
        supabase.from('member').select('*').in('mbrid', cleanIds),
        supabase.from('biblio_status_hist').select('*').in('mbrid', cleanIds).order('status_begin_dt', { ascending: false }).limit(2000),
        supabase.from('member_account').select('*').in('mbrid', cleanIds).order('transid', { ascending: false }).limit(2000),
      ]);
      const reports = (membersRes.data || []).map((rawM: any) => {
        const m = vercelNormalizeMemberRecord(rawM);
        const accounts = (accRes.data || []).filter((a: any) => Number(a.mbrid) === m.mbrid);
        const history = (histRes.data || []).filter((h: any) => Number(h.mbrid) === m.mbrid);
        const fineBalance = Number(accounts.reduce((s: number, a: any) => s + Number(a.amount || 0), 0).toFixed(2));
        return { member: m, history, accounts, fineBalance, activeLoans: [], damageLostReports: [] };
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
        const { data: mData, error: mErr } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
        if (mErr || !mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิกนี้ในระบบ' });
          return;
        }
        const member = vercelNormalizeMemberRecord(mData);
        const safeMem = opacSafeMember(mData);
        const [booksRaw, copyMeta, statusRes, histRes, accRes, holdsRes, staffRes, privConfig] = await Promise.all([
          opacFetchPagedBooks(supabase, 'id, title, author, accession_no, barcode, call_number, status, category, resource_type, storage_location, cover_image'),
          vercelLoadCopyMetadata(supabase),
          supabase.from('biblio_status_dm').select('code, description'),
          supabase.from('biblio_status_hist').select('*').eq('mbrid', mbrid).order('status_begin_dt', { ascending: false }).limit(200),
          supabase.from('member_account').select('*').eq('mbrid', mbrid).order('transid', { ascending: false }),
          supabase.from('biblio_hold').select('*').eq('mbrid', mbrid).order('hold_begin_dt', { ascending: false }),
          supabase.from('staff').select('userid, username, first_name, last_name'),
          vercelResolvePrivilege(supabase, member),
        ]);
        const statuses = statusRes.data || [];
        const todayYmd = opacBangkokTodayYmd();
        const copyIdBookMap = new Map<number, any>();
        const activeLoans: any[] = [];
        for (const rawB of booksRaw) {
          const b = opacApplyCopyMeta(rawB, copyMeta);
          const { copyid } = opacResolveBookIds(b);
          if (!copyIdBookMap.has(copyid)) copyIdBookMap.set(copyid, b);
          if (opacIsCheckedOut(b.status, statuses) && opacLoanMatchesMember(b, safeMem)) {
            const dueYmd = opacNormalizeYmd(b.due_date) || '';
            const overdueDays = dueYmd && todayYmd > dueYmd ? opacDiffDays(dueYmd, todayYmd) : 0;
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
        for (const s of staffRes.data || []) {
          staffMap.set(Number(s.userid), `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || ''));
        }
        const statusDescMap = new Map<string, string>();
        for (const st of statuses) {
          statusDescMap.set(String(st.code || '').trim().toLowerCase(), String(st.description || '').trim());
        }
        const history = (histRes.data || []).map((h: any) => {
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
        const accounts = accRes.data || [];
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
        res.status(200).json({ success: true, member: vercelNormalizeMemberRecord(updated) });
        return;
      }

      // 11c. DELETE /api/members/:mbrid
      if (!subAction && method === 'DELETE') {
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

      // 11d. POST /api/members/:mbrid/checkout
      if (subAction === 'checkout' && method === 'POST') {
        const { data: mData } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
        if (!mData) {
          res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
          return;
        }
        const member = vercelNormalizeMemberRecord(mData);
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
        const [statusRes, copyMeta, priv] = await Promise.all([
          supabase.from('biblio_status_dm').select('code, description'),
          vercelLoadCopyMetadata(supabase),
          vercelResolvePrivilege(supabase, member, targetBook),
        ]);
        const statuses = statusRes.data || [];
        if (opacIsCheckedOut(targetBook.status, statuses)) {
          res.status(400).json({ success: false, error: `หนังสือ "${targetBook.title}" มีสถานะถูกยืมออกอยู่` });
          return;
        }
        if (!overrideLimit && (priv.checkoutLimit <= 0 || priv.loanDays <= 0)) {
          res.status(400).json({ success: false, error: 'สมาชิกไม่มีสิทธิ์ยืมทรัพยากรประเภทนี้' });
          return;
        }
        const outRow = statuses.find((s: any) => String(s.code || '').trim().toLowerCase() === 'out');
        const outStatus = String(outRow?.description || 'ถูกยืมออก').trim();
        const todayYmd = opacBangkokTodayYmd();
        const normalizedDue = opacNormalizeYmd(dueDate) || opacAddDays(todayYmd, priv.loanDays);
        const rate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay)) ? Number(finePerDay) : priv.finePerDay;
        const fullName = opacSafeMember(mData).fullName;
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
        const { bibid, copyid } = opacResolveBookIds(targetBook);
        await Promise.all([
          vercelSaveCopyMetadata(supabase, copyMeta),
          supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', targetBook.id),
          supabase.from('book_customizations').upsert({ id: targetBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' }),
          supabase.from('biblio_hold').delete().eq('mbrid', mbrid).eq('copyid', copyid),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'out',
            status_begin_dt: opacDbDatetime(nowIso),
            due_back_dt: `${normalizedDue} 00:00:00`,
            mbrid,
          }),
          supabase.from('member').update({ last_activity_dt: opacDbDatetime(nowIso) }).eq('mbrid', mbrid),
        ]);
        void opacRecordMemberNotification(supabase, {
          mbrid,
          type: 'checkout',
          severity: 'info',
          title: 'แจ้งเตือนการยืมหนังสือออก',
          message: `ยืมหนังสือ "${targetBook.title || targetBook.id}" เรียบร้อยแล้ว กำหนดส่งคืน ${normalizedDue}`,
          bookId: targetBook.id,
          bookTitle: targetBook.title || '',
        }).catch(() => {});
        res.status(200).json({
          success: true,
          book: { ...targetBook, status: outStatus, ...metaEntry, updated_at: nowIso },
          appliedPrivilege: priv,
        });
        return;
      }

      // 11e. POST /api/members/:mbrid/renew
      if (subAction === 'renew' && method === 'POST') {
        const { bookId, newDueDate } = req.body || {};
        if (!bookId) {
          res.status(400).json({ success: false, error: 'ข้อมูลสำหรับยืมต่อไม่ครบถ้วน' });
          return;
        }
        const [{ data: bData }, { data: mData }, copyMeta] = await Promise.all([
          supabase.from('books').select('*').eq('id', String(bookId)).maybeSingle(),
          supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle(),
          vercelLoadCopyMetadata(supabase),
        ]);
        if (!bData) {
          res.status(404).json({ success: false, error: 'ไม่พบหนังสือรายการนี้' });
          return;
        }
        const existingBook = opacApplyCopyMeta(bData, copyMeta);
        const priv = await vercelResolvePrivilege(supabase, mData ? vercelNormalizeMemberRecord(mData) : { mbrid, classification: 1 }, existingBook);
        const currentRenewCount = Number(existingBook.renewal_count || 0);
        if (currentRenewCount >= priv.renewalLimit) {
          res.status(400).json({ success: false, error: `หนังสือเล่มนี้ยืมต่อครบสิทธิ์แล้ว (${currentRenewCount}/${priv.renewalLimit} ครั้ง)` });
          return;
        }
        const todayYmd = opacBangkokTodayYmd();
        const curDue = opacNormalizeYmd(existingBook.due_date) || todayYmd;
        const baseYmd = curDue > todayYmd ? curDue : todayYmd;
        const nextDue = opacNormalizeYmd(newDueDate) || opacAddDays(baseYmd, priv.loanDays);
        const nextRenewalCount = currentRenewCount + 1;
        const nowIso = new Date().toISOString();
        const accKey = opacFormatAcc(existingBook.accession_no || existingBook.barcode);
        const updatedMeta = { ...(copyMeta[existingBook.id] || {}), due_date: nextDue, renewal_count: nextRenewalCount };
        copyMeta[existingBook.id] = updatedMeta;
        if (accKey) copyMeta[`acc_${accKey}`] = updatedMeta;
        const { bibid, copyid } = opacResolveBookIds(existingBook);
        await Promise.all([
          vercelSaveCopyMetadata(supabase, copyMeta),
          supabase.from('biblio_status_hist').insert({
            bibid,
            copyid,
            status_cd: 'rnw',
            status_begin_dt: opacDbDatetime(nowIso),
            due_back_dt: `${nextDue} 00:00:00`,
            mbrid,
          }),
        ]);
        res.status(200).json({
          success: true,
          book: { ...existingBook, due_date: nextDue, renewal_count: nextRenewalCount },
          renewalCount: nextRenewalCount,
          dueDate: nextDue,
          appliedPrivilege: priv,
        });
        return;
      }

      // 11f. POST /api/members/:mbrid/reserve
      if (subAction === 'reserve' && method === 'POST') {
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
        const nowIso = new Date().toISOString();
        const holdBeginDt = opacDbDatetime(nowIso);
        const expiresAt = opacAddDays(opacBangkokTodayYmd(), 7);
        const { data: insertedHold, error: holdErr } = await supabase
          .from('biblio_hold')
          .insert({ bibid, copyid, hold_begin_dt: holdBeginDt, mbrid })
          .select('*')
          .single();
        if (holdErr || !insertedHold) {
          res.status(500).json({ success: false, error: holdErr?.message || 'ไม่สามารถบันทึกการจองได้' });
          return;
        }
        await supabase.from('biblio_status_hist').insert({
          bibid,
          copyid,
          status_cd: 'hld',
          status_begin_dt: holdBeginDt,
          due_back_dt: `${expiresAt} 00:00:00`,
          mbrid,
        });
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
            skip_cashflow_sync,
            skip_billing_sync,
          } = req.body || {};
          const txType = String(transaction_type_cd || '').trim();
          const numAmt = Number(amount);
          if (!txType || (!txType.startsWith('+') && !txType.startsWith('-')) || Number.isNaN(numAmt) || numAmt <= 0) {
            res.status(400).json({ success: false, error: 'ข้อมูลรายการบัญชีไม่ถูกต้อง' });
            return;
          }
          const isPaymentTx = txType.toLowerCase() === '-p';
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
          const baseDesc = String(
            description ||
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

          let syncedCashflowEntry: any = null;
          let issuedReceipt: any = null;
          const updatedNoticeIds: string[] = [];
          const maKey = `ma_${mbrid}_${nextTransId}`;

          if (isPaymentTx && !skip_cashflow_sync) {
            try {
              const [{ data: memberRow }, { data: classifyRows }] = await Promise.all([
                supabase
                  .from('member')
                  .select('mbrid, barcode_nmbr, pre_name, first_name, last_name, class, classification, degree')
                  .eq('mbrid', mbrid)
                  .maybeSingle(),
                supabase.from('mbr_classify_dm').select('code, description'),
              ]);
              const classifyMap = new Map<number, string>();
              for (const c of classifyRows || []) {
                classifyMap.set(Number(c.code), String(c.description || '').trim());
              }
              const memberCls =
                String(memberRow?.class || '').trim() ||
                classifyMap.get(Number(memberRow?.classification || 0)) ||
                '';
              const memberDeg = String(memberRow?.degree || '').trim();
              const deptParts = [memberCls, memberDeg].filter((p) => p && p !== '-' && p !== 'ไม่ระบุ');
              const memberDepartment = deptParts.length > 0 ? Array.from(new Set(deptParts)).join(', ') : '-';
              const memberName = memberRow
                ? `${String(memberRow.pre_name || '').trim()}${String(memberRow.first_name || '').trim()} ${String(memberRow.last_name || '').trim()}`.trim()
                : `รหัสสมาชิก #${mbrid}`;
              const memberBarcode = String(memberRow?.barcode_nmbr || '').trim();
              const memberCode = memberBarcode ? ` (${memberBarcode})` : '';
              const isoDate = String(createDt || new Date().toISOString()).slice(0, 10);
              const absAmt = Number(Math.abs(numAmt).toFixed(2));
              let syncedCategory = 'ค่าปรับเกินกำหนด';
              if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(finalDesc)) syncedCategory = 'ค่าปรับหนังสือหาย/ชำรุด';
              else if (/สมาชิก|ต่ออายุ/.test(finalDesc)) syncedCategory = 'ค่าสมัครและต่ออายุสมาชิก';
              else if (/ถ่ายเอกสาร|พิมพ์/.test(finalDesc)) syncedCategory = 'ค่าถ่ายเอกสาร/พิมพ์งาน';

              if (!skip_billing_sync) {
                const { data: posCfgRows } = await supabase
                  .from('system_admin_configs')
                  .select('config_key, config_value')
                  .in('config_key', ['acq_billing_pos_data', 'finance_report_settings']);
                const posCfgMap: Record<string, any> = {};
                for (const row of posCfgRows || []) {
                  posCfgMap[String(row.config_key)] = row.config_value;
                }
                const currentPos =
                  posCfgMap.acq_billing_pos_data && typeof posCfgMap.acq_billing_pos_data === 'object'
                    ? posCfgMap.acq_billing_pos_data
                    : { notices: [], receipts: [], auditLogs: [] };
                const existingNotices = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
                const existingReceipts = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
                const receiptPrefix = String(posCfgMap.finance_report_settings?.receiptPrefix || 'RCP').trim() || 'RCP';
                const fiscalYearTh = String(new Date().getFullYear() + 543);
                const prefixPattern = `${receiptPrefix}-${fiscalYearTh}-`;
                const maxSeq = existingReceipts.reduce((max: number, r: any) => {
                  const rNo = String(r?.receiptNo || '');
                  if (rNo.startsWith(prefixPattern)) {
                    const n = parseInt(rNo.slice(prefixPattern.length), 10);
                    if (!Number.isNaN(n) && n > max) return n;
                  }
                  return max;
                }, 0);
                const autoReceiptNo = `${prefixPattern}${String(maxSeq + 1).padStart(4, '0')}`;

                const memberBarLower = memberBarcode.toLowerCase();
                const memberUnpaidIndices: number[] = [];
                existingNotices.forEach((n: any, idx: number) => {
                  if (!n || n.status !== 'unpaid') return;
                  const matchMbrid = Number(n.memberMbrid || 0) === mbrid;
                  const matchBar = memberBarLower && String(n.memberBarcode || '').trim().toLowerCase() === memberBarLower;
                  if (matchMbrid || matchBar) memberUnpaidIndices.push(idx);
                });

                const matchedIndices: number[] = [];
                const exactIdx = memberUnpaidIndices.find(
                  (idx) => Math.abs(Number(existingNotices[idx]?.netAmount || 0) - absAmt) < 0.02
                );
                if (exactIdx !== undefined) {
                  matchedIndices.push(exactIdx);
                } else {
                  let remainingPay = absAmt;
                  for (const idx of [...memberUnpaidIndices].reverse()) {
                    const nAmt = Number(existingNotices[idx]?.netAmount || 0);
                    if (nAmt > 0 && remainingPay + 0.02 >= nAmt) {
                      matchedIndices.push(idx);
                      remainingPay = Number((remainingPay - nAmt).toFixed(2));
                    }
                  }
                }

                const primaryNotice = matchedIndices.length > 0 ? existingNotices[matchedIndices[0]] : null;
                for (const idx of matchedIndices) {
                  existingNotices[idx] = {
                    ...existingNotices[idx],
                    status: 'paid',
                    receiptNo: autoReceiptNo,
                  };
                  if (existingNotices[idx]?.id) updatedNoticeIds.push(String(existingNotices[idx].id));
                }

                const receiptId = `rcp_${maKey}`;
                if (!existingReceipts.some((r: any) => r && r.id === receiptId)) {
                  const receiptItems =
                    primaryNotice && Array.isArray(primaryNotice.books) && primaryNotice.books.length > 0
                      ? primaryNotice.books.map((bk: any) => ({
                          description: `${bk.title || primaryNotice.bookTitle || finalDesc}${bk.overdueDays ? ` (เกินกำหนด ${bk.overdueDays} วัน)` : ''}`,
                          amount:
                            primaryNotice.books.length === 1
                              ? absAmt
                              : Number(bk.overdueFine || bk.price || 0) || absAmt,
                          quantity: 1,
                          unitPrice:
                            primaryNotice.books.length === 1
                              ? absAmt
                              : Number(bk.overdueFine || bk.price || 0) || absAmt,
                          unitLabel: 'รายการ',
                        }))
                      : [{ description: finalDesc, amount: absAmt, quantity: 1, unitPrice: absAmt, unitLabel: 'รายการ' }];

                  issuedReceipt = {
                    id: receiptId,
                    receiptNo: autoReceiptNo,
                    noticeId: primaryNotice?.id,
                    noticeNo: primaryNotice?.noticeNo,
                    payerName: memberName,
                    payerCode: memberBarcode || String(mbrid),
                    payerClass: memberDepartment !== '-' ? memberDepartment : undefined,
                    accountCategory: syncedCategory,
                    items: receiptItems,
                    totalAmount: absAmt,
                    paymentMethod: validMethod,
                    paymentMethodLabel: methodLabel,
                    format: 'e_receipt',
                    issuedAt: new Date().toISOString(),
                    issuedBy: String(operator_name || 'บรรณารักษ์ห้องสมุด').trim(),
                    status: 'issued',
                    notes: `ออกใบเสร็จอัตโนมัติจากการรับชำระค่าปรับสมาชิก (${maKey})`,
                  };
                  existingReceipts.unshift(issuedReceipt);

                  await supabase.from('system_admin_configs').upsert(
                    {
                      config_key: 'acq_billing_pos_data',
                      config_value: {
                        ...currentPos,
                        notices: existingNotices,
                        receipts: existingReceipts,
                        auditLogs: Array.isArray(currentPos.auditLogs) ? currentPos.auditLogs : [],
                      },
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'config_key' }
                  );
                }
              }

              syncedCashflowEntry = {
                id: `cf_${maKey}`,
                type: 'income',
                date: isoDate,
                documentDate: isoDate,
                documentNo: issuedReceipt?.receiptNo || `MA-${mbrid}-${nextTransId}`,
                category: syncedCategory,
                title: `รับชำระค่าปรับสมาชิก: ${memberName}${memberCode} — ${finalDesc}`,
                referenceNo: issuedReceipt?.receiptNo || `MA-${mbrid}-${nextTransId}`,
                paymentMethod: validMethod,
                paymentMethodLabel: methodLabel,
                amount: absAmt,
                linkedReceiptId: issuedReceipt?.id,
                linkedMemberAccountKey: maKey,
                memberMbrid: mbrid,
                memberBarcode,
                memberName,
                memberDepartment,
                recordedBy: String(operator_name || 'ระบบค่าปรับสมาชิก').trim(),
                notes: `ดึงอัตโนมัติจากบัญชีค่าปรับสมาชิก (${methodLabel})`,
              };

              const { data: cfgRow } = await supabase
                .from('system_admin_configs')
                .select('config_value')
                .eq('config_key', 'acq_cashflow_data')
                .maybeSingle();
              const currentCf =
                cfgRow?.config_value && typeof cfgRow.config_value === 'object'
                  ? (cfgRow.config_value as { entries?: any[]; closings?: any[] })
                  : { entries: [], closings: [] };
              const existingEntries = Array.isArray(currentCf.entries) ? currentCf.entries : [];
              if (!existingEntries.some((e: any) => e.id === syncedCashflowEntry.id || e.linkedMemberAccountKey === maKey)) {
                await supabase.from('system_admin_configs').upsert(
                  {
                    config_key: 'acq_cashflow_data',
                    config_value: {
                      ...currentCf,
                      entries: [syncedCashflowEntry, ...existingEntries],
                    },
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: 'config_key' }
                );
              }
            } catch {}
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
            issuedReceipt,
            updatedNoticeIds,
          });
          return;
        }
        if (method === 'PUT' && subId) {
          const { transaction_type_cd, amount, description } = req.body || {};
          const txType = String(transaction_type_cd || '').trim();
          const numAmt = Number(amount);
          const signedAmt = txType.startsWith('-') ? -Math.abs(numAmt) : Math.abs(numAmt);
          const { error: updErr } = await supabase
            .from('member_account')
            .update({
              transaction_type_cd: txType,
              amount: signedAmt,
              description: String(description || '').trim(),
            })
            .eq('mbrid', mbrid)
            .eq('transid', subId);
          if (updErr) {
            res.status(400).json({ success: false, error: updErr.message });
            return;
          }
          const { data: accounts } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          const fineBalance = Number((accounts || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          res.status(200).json({ success: true, accounts: accounts || [], fineBalance });
          return;
        }
        if (method === 'DELETE' && subId) {
          const { error: delErr } = await supabase
            .from('member_account')
            .delete()
            .eq('mbrid', mbrid)
            .eq('transid', subId);
          if (delErr) {
            res.status(400).json({ success: false, error: delErr.message });
            return;
          }
          const { data: accounts } = await supabase
            .from('member_account')
            .select('*')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          const fineBalance = Number((accounts || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2));
          res.status(200).json({ success: true, accounts: accounts || [], fineBalance });
          return;
        }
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


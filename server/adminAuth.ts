import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { supabase } from '../supabaseClient';
import {
  supabaseGetConfigWithMeta,
  supabaseSaveConfigAndSync,
} from './supabaseSync';
import {
  ALL_CANONICAL_MENU_LABELS,
  normalizeMenuPermissions,
} from '../src/utils/menuPermissions';
import { handleOpacMemberAndAnalyticsAction } from './opacMemberPortal';

export type BookRenewedHook = (payload: {
  bookId: string;
  dueDate: string;
  renewalCount: number;
  updatedAt: string;
}) => void;

export type ChatUpdatedHook = (payload: {
  conversationId: string;
  mbrid: number;
  senderRole: 'member' | 'admin';
  updatedAt: string;
}) => void;

let registeredOnBookRenewed: BookRenewedHook | undefined;
let registeredOnChatUpdated: ChatUpdatedHook | undefined;

export type StaffRole = 'admin' | 'librarian';

export interface StaffGroupRecord {
  grp_id: number;
  code: string;
  name: string;
  adminFlg: boolean;
  suspended: boolean;
  permissions: string[];
  mappedRole: StaffRole;
}

export interface StaffAccountRecord {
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

export interface StaffProfileHistoryEntry {
  id: string;
  at: string;
  action: string;
  summary: string;
}

export interface StaffProfileExtra {
  avatarUrl?: string;
  address?: string;
  editHistory?: StaffProfileHistoryEntry[];
  loginHistory?: Array<{ id: string; at: string; detail: string }>;
}

export interface AdminSessionPayload {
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

const PRIVATE_AUTH_CONFIG_KEY = 'admin_auth_secret';
const PRIVATE_SIGNING_SECRET_KEY = 'admin_session_secret';
const PRIVATE_PROFILES_CONFIG_KEY = 'staff_profiles';
const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const MIN_CLAIM_PASSWORD_LENGTH = 8;
const MIN_STAFF_PASSWORD_LENGTH = 6;
const MAX_AVATAR_DATA_URL_LENGTH = 350_000;

let activeSigningSecret: string = process.env.SESSION_SIGNING_SECRET?.trim() || '';
let signingSecretPromise: Promise<string> | null = null;

/**
 * Ensures a single consistent 256-bit HMAC signing secret across all runtimes
 * (both Express and stateless Vercel Serverless containers).
 */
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
      const existing = await supabaseGetConfigWithMeta(PRIVATE_SIGNING_SECRET_KEY);
      const storedSecret =
        typeof existing?.value === 'string'
          ? existing.value.trim()
          : typeof (existing?.value as any)?.secret === 'string'
            ? String((existing?.value as any).secret).trim()
            : '';
      if (storedSecret.length >= 32) {
        activeSigningSecret = storedSecret;
        return activeSigningSecret;
      }

      const generated = crypto.randomBytes(32).toString('hex');
      await supabaseSaveConfigAndSync(PRIVATE_SIGNING_SECRET_KEY, {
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

const revokedTokenIds = new Set<string>();
let inMemoryCredential: StoredAdminCredential | null = null;
let inMemoryProfiles: Record<string, StaffProfileExtra> | null = null;
let claimInProgress = false;

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

export function hashPasswordScryptString(password: string): string {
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

  // Format 1: scrypt$<saltHex>$<hashHex>
  if (trimmedStored.startsWith('scrypt$')) {
    const parts = trimmedStored.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    return {
      valid: verifyScryptPassword(rawPassword, parts[1], parts[2]),
      needsRehash: false,
    };
  }

  // Format 2: Legacy 32-char MD5 hex (OpenBiblio migration) -> verify & auto-upgrade to scrypt
  if (/^[a-f0-9]{32}$/i.test(trimmedStored)) {
    const md5Hex = crypto.createHash('md5').update(rawPassword).digest('hex');
    const matched = timingSafeStringEqual(md5Hex.toLowerCase(), trimmedStored.toLowerCase());
    return { valid: matched, needsRehash: matched };
  }

  // Format 3: Legacy plaintext password previously saved by SystemAdminPanel -> verify & auto-upgrade to scrypt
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

async function loadStaffProfilesStore(): Promise<Record<string, StaffProfileExtra>> {
  try {
    const meta = await supabaseGetConfigWithMeta(PRIVATE_PROFILES_CONFIG_KEY);
    if (meta?.value && typeof meta.value === 'object' && !Array.isArray(meta.value)) {
      inMemoryProfiles = meta.value as Record<string, StaffProfileExtra>;
      return inMemoryProfiles;
    }
  } catch {
    if (inMemoryProfiles) return inMemoryProfiles;
  }
  return inMemoryProfiles || {};
}

async function saveStaffProfilesStore(store: Record<string, StaffProfileExtra>): Promise<void> {
  inMemoryProfiles = store;
  try {
    await supabaseSaveConfigAndSync(PRIVATE_PROFILES_CONFIG_KEY, store);
  } catch {
    // Kept in memory if remote store unavailable
  }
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

/**
 * Safely persists extended profile columns (avatar_url, address, login_history, edit_history)
 * directly to the `staff` table via parameterized Supabase updates.
 * If the database hasn't run the ALTER TABLE SQL yet, silently skips without breaking core flows.
 */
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
    const { error } = await supabase.from('staff').update(cols).eq('userid', userid);
    if (error) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Role mapping rule from กลุ่มผู้ใช้ / สิทธิ์ (staff_group):
 * - ยุวบรรณารักษ์ / อาสาสมัครห้องสมุด -> 'librarian' (บทบาทบรรณารักษ์)
 * - ผู้ดูแลระบบ (Super Administrator / Admin) -> 'admin' (บทบาทผู้ดูแลระบบ)
 * - บรรณารักษ์ (Librarian / Senior Librarian) -> 'admin' (บทบาทเดียวกันกับผู้ดูแลระบบ)
 * - เจ้าหน้าที่ห้องสมุด / กลุ่มอื่นที่ไม่มีสิทธิ์ดูแลระบบ -> 'librarian'
 */
export function resolveStaffRoleFromGroup(
  groupName: string,
  groupCode: string,
  adminFlg: boolean,
  permissions: string[]
): StaffRole {
  const nameLower = String(groupName || '').trim().toLowerCase();
  const codeUpper = String(groupCode || '').trim().toUpperCase();

  // 1. ยุวบรรณารักษ์ / อาสาสมัคร -> บทบาทบรรณารักษ์ (librarian)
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

  // 2. ผู้ดูแลระบบ หรือ บรรณารักษ์ -> บทบาทผู้ดูแลระบบ (admin)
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

  // 3. เจ้าหน้าที่ห้องสมุด / กลุ่มปฏิบัติการทั่วไป -> บทบาทบรรณารักษ์ (librarian)
  return 'librarian';
}

async function loadStaffDirectoryFromDb(): Promise<{
  groups: StaffGroupRecord[];
  staff: StaffAccountRecord[];
}> {
  const groups: StaffGroupRecord[] = [];
  const staff: StaffAccountRecord[] = [];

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
      // Fallback to system_admin_configs -> user_groups
      const grpMeta = await supabaseGetConfigWithMeta('user_groups').catch(() => null);
      const list = Array.isArray(grpMeta?.value) ? grpMeta.value : [];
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
        // Prefer live staff_group by grp_id first so edits in กลุ่มผู้ใช้ / สิทธิ์ take effect immediately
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
          loginHistory: parseJsonArrayField<{ id: string; at: string; detail: string }>(row.login_history),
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

function verifyRawBearerPayload(req: AuthHttpRequest | Request): Record<string, any> | null {
  const token = extractBearerToken(req);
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
    const parsed = JSON.parse(base64UrlDecode(body));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function signToken(payload: AdminSessionPayload): string {
  return signRawPayload(payload);
}

export function verifyTokenString(token: string): AdminSessionPayload | null {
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

export interface AuthHttpRequest {
  method?: string;
  headers: Record<string, any>;
  body?: any;
}

export interface AuthHttpResponse {
  setHeader: (name: string, value: string) => any;
  status: (code: number) => AuthHttpResponse;
  json: (payload: any) => any;
}

const ADMIN_SESSION_COOKIE_NAME = 'iab_admin_session';

function isHttpsRequest(req: AuthHttpRequest | Request): boolean {
  const headers: any = (req as any)?.headers || {};
  const proto = String(headers['x-forwarded-proto'] || headers['X-Forwarded-Proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  const origin = String(headers.origin || headers.Origin || '').toLowerCase();
  return origin.startsWith('https://');
}

function setAdminSessionCookie(req: AuthHttpRequest | Request, res: AuthHttpResponse, token: string): void {
  const secureAttrs = isHttpsRequest(req)
    ? '; Secure; SameSite=None; Partitioned'
    : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api; HttpOnly; Max-Age=${TOKEN_TTL_SECONDS}${secureAttrs}`
  );
}

function clearAdminSessionCookie(req: AuthHttpRequest | Request, res: AuthHttpResponse): void {
  const secureAttrs = isHttpsRequest(req)
    ? '; Secure; SameSite=None; Partitioned'
    : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; Max-Age=0${secureAttrs}`
  );
}

function isSameOriginOrNoOrigin(req: AuthHttpRequest | Request): boolean {
  const headers: any = (req as any)?.headers || {};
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

export function extractBearerToken(req: AuthHttpRequest | Request): string | null {
  const headers: any = (req as any)?.headers || {};
  const auth = headers.authorization || headers.Authorization;
  if (auth && typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match) return match[1].trim();
  }
  const cookieHeader = headers.cookie || headers.Cookie;
  if (cookieHeader && typeof cookieHeader === 'string' && isSameOriginOrNoOrigin(req)) {
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      if (key === ADMIN_SESSION_COOKIE_NAME) {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        if (val) return val;
      }
    }
  }
  return null;
}

export function verifyAdminBearerToken(req: AuthHttpRequest | Request): AdminSessionPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyTokenString(token);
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

async function loadStoredCredential(): Promise<StoredAdminCredential | null> {
  if (inMemoryCredential) return inMemoryCredential;
  try {
    const meta = await supabaseGetConfigWithMeta(PRIVATE_AUTH_CONFIG_KEY);
    const val = meta?.value as Partial<StoredAdminCredential> | null;
    if (
      val &&
      typeof val.username === 'string' &&
      typeof val.salt === 'string' &&
      typeof val.hash === 'string' &&
      val.username.trim() &&
      val.salt.trim() &&
      val.hash.trim()
    ) {
      const normalized: StoredAdminCredential = {
        username: val.username.trim(),
        role: val.role === 'librarian' ? 'librarian' : 'admin',
        salt: val.salt,
        hash: val.hash,
        claimedAt: String(val.claimedAt || new Date().toISOString()),
      };
      inMemoryCredential = normalized;
      return normalized;
    }
  } catch {
    // Fall back to in-memory only
  }
  return null;
}

async function persistStoredCredential(cred: StoredAdminCredential): Promise<void> {
  inMemoryCredential = cred;
  try {
    await supabaseSaveConfigAndSync(PRIVATE_AUTH_CONFIG_KEY, cred);
  } catch {
    // Kept in memory for current runtime if remote config store is unavailable
  }
}

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const trimmed = String(fullName || '').trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return { firstName: trimmed, lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export async function handleAdminAuthAction(
  action: string,
  req: AuthHttpRequest,
  res: AuthHttpResponse
): Promise<any> {
  res.setHeader('Cache-Control', 'no-store');
  await ensureSessionSigningSecret();
  const method = String(req.method || 'GET').toUpperCase();
  const cleanAction = String(action || '').trim().toLowerCase();

  if (cleanAction === 'status' && method === 'GET') {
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

      // Expose ONLY non-sensitive group role metadata (no emails, phones, passwords, or PII)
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

  // One-time atomic first-run admin setup when neither ADMIN_PASSCODE nor active staff users exist
  if (cleanAction === 'claim' && method === 'POST') {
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
      await persistStoredCredential(cred);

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

  // Server-verified login backed by บัญชีผู้ใช้งานระบบ (staff) & กลุ่มผู้ใช้ / สิทธิ์ (staff_group)
  if (cleanAction === 'login' && method === 'POST') {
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

      // 1. Primary authentication against บัญชีผู้ใช้งานระบบ (staff table)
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

        // Check server ADMIN_PASSCODE override first if configured
        if (envPasscode && timingSafeStringEqual(rawPassword, envPasscode)) {
          authenticated = true;
        }

        // Check staff.pwd (supports scrypt$, legacy MD5, and legacy plaintext with auto-upgrade to scrypt$)
        if (!authenticated) {
          const check = verifyStoredStaffPassword(rawPassword, matchedStaff.pwd);
          if (check.valid) {
            authenticated = true;
            shouldUpgradeHash = check.needsRehash;
          }
        }

        // Check claimed fallback credential if same username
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

        // Update last_change_dt and transparently upgrade legacy password format to scrypt$
        // Falls back to updating last_change_dt only if `pwd` column is still VARCHAR(64)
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
          // Non-fatal metadata update failure
        }

        // Record login entry in staff.login_history + staff_profiles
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
        updateStaffExtendedColumns(matchedStaff.userid, {
          login_history: nextLoginHistory,
        }).catch(() => {});
        const updatedProfiles = {
          ...profilesStore,
          [pKey]: {
            ...existingExtra,
            avatarUrl: matchedStaff.avatarUrl || existingExtra.avatarUrl || '',
            address: matchedStaff.address || existingExtra.address || '',
            loginHistory: nextLoginHistory,
          },
        };
        saveStaffProfilesStore(updatedProfiles).catch(() => {});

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

      // 2. Fallback: server ADMIN_PASSCODE override when username is not in staff table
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

      // 3. Fallback: previously claimed first-run admin credential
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

  // GET /api/auth/admin/profile — strictly scoped to authenticated session user
  if (cleanAction === 'profile' && method === 'GET') {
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

  // PUT /api/auth/admin/profile — strictly scoped to authenticated session user, synced to staff table + staff_profiles
  if (cleanAction === 'profile' && method === 'PUT') {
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

      // Track what changed for audit history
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

      // 1. Update live Supabase `staff` row so บัญชีผู้ใช้งานระบบ reflects edits immediately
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

        // Persist extended columns (avatar_url, address, edit_history, login_history) directly to staff table if columns exist
        await updateStaffExtendedColumns(matchedStaff.userid, {
          avatar_url: avatarCheck.value,
          address,
          edit_history: nextEditHistory,
          login_history: prevLoginHistory,
        });
      }

      // 2. Also keep system_admin_configs.system_users in sync if stored there
      try {
        const usersMeta = await supabaseGetConfigWithMeta('system_users');
        if (Array.isArray(usersMeta?.value)) {
          const nextUsers = (usersMeta.value as any[]).map((u: any) => {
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
          await supabaseSaveConfigAndSync('system_users', nextUsers);
        }
      } catch {
        // Non-fatal mirror sync
      }

      // 3. Persist mirror copy in private staff_profiles config as fallback before SQL migration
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
          loginHistory: Array.isArray(nextProfileExtra.loginHistory)
            ? nextProfileExtra.loginHistory
            : [],
        },
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลส่วนตัว',
      });
    }
  }

  // POST /api/auth/admin/change-password — self-service password change requiring currentPassword verification
  if (cleanAction === 'change-password' && method === 'POST') {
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
        // Handle claimed fallback admin account
        if (
          storedClaimed &&
          timingSafeStringEqual(session.sub.toLowerCase(), storedClaimed.username.toLowerCase())
        ) {
          if (!verifyScryptPassword(currentPassword, storedClaimed.salt, storedClaimed.hash)) {
            return res.status(401).json({ success: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
          }
          const { salt, hash } = hashPasswordScrypt(newPassword);
          await persistStoredCredential({ ...storedClaimed, salt, hash });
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
        const usersMeta = await supabaseGetConfigWithMeta('system_users');
        if (Array.isArray(usersMeta?.value)) {
          const nextUsers = (usersMeta.value as any[]).map((u: any) => {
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
          await supabaseSaveConfigAndSync('system_users', nextUsers);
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

  // GET /api/auth/admin/staff-profiles — authenticated staff avatar/address directory for บัญชีผู้ใช้งานระบบ
  if (cleanAction === 'staff-profiles' && method === 'GET') {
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

  // Authenticated server endpoint for setting/resetting a staff member's password with salted scrypt hash
  if (cleanAction === 'staff-password' && method === 'POST') {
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
        const usersMeta = await supabaseGetConfigWithMeta('system_users');
        if (Array.isArray(usersMeta?.value)) {
          const nextUsers = (usersMeta.value as any[]).map((u: any) => {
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
          await supabaseSaveConfigAndSync('system_users', nextUsers);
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

  if (cleanAction === 'logout' && method === 'POST') {
    const session = verifyAdminBearerToken(req);
    if (session?.jti) {
      revokedTokenIds.add(session.jti);
    }
    clearAdminSessionCookie(req, res);
    return res.json({ success: true });
  }

  // Front-end OPAC Member Portal & Public Scan/Search Analytics actions
  const handledByOpacPortal = await handleOpacMemberAndAnalyticsAction(cleanAction, req, res, {
    supabase,
    signPayload: signRawPayload,
    verifyRawBearer: verifyRawBearerPayload,
    verifyAdminBearer: verifyAdminBearerToken,
    timingSafeStringEqual,
    revokedTokenIds,
    onBookRenewed: registeredOnBookRenewed,
    onChatUpdated: registeredOnChatUpdated,
  });
  if (handledByOpacPortal) {
    return;
  }

  return res.status(404).json({ success: false, error: 'Auth endpoint not found' });
}

export function registerAdminAuthRoutes(
  app: Express,
  options?: { onBookRenewed?: BookRenewedHook; onChatUpdated?: ChatUpdatedHook }
): void {
  if (options?.onBookRenewed) {
    registeredOnBookRenewed = options.onBookRenewed;
  }
  if (options?.onChatUpdated) {
    registeredOnChatUpdated = options.onChatUpdated;
  }
  ensureSessionSigningSecret().catch(() => {});
  app.all('/api/auth/admin/:action', (req: Request, res: Response) => {
    handleAdminAuthAction(req.params.action, req, res);
  });
}


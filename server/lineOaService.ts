import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export const MEMBER_LINE_BINDINGS_CONFIG_KEY = 'member_line_bindings';
export const NOTIFICATION_SETTINGS_CONFIG_KEY = 'notification_settings';
export const LIBRARY_SETTINGS_CONFIG_KEY = 'library_settings';

export interface MemberLineBindingRecord {
  mbrid: number;
  barcode_nmbr: string;
  line_user_id: string;
  line_display_name?: string;
  line_picture_url?: string;
  linked_at: string;
  linked_via?: 'liff' | 'webhook_link' | 'chat' | 'admin';
}

export type MemberLineBindingsMap = Record<string, MemberLineBindingRecord>;

export interface LineOaRuntimeConfig {
  lineEnabled: boolean;
  lineProvider: 'messaging_api' | 'line_notify';
  lineChannelAccessToken: string;
  lineChannelSecret: string;
  lineLiffId: string;
  lineSenderName: string;
  lineTestRecipientId: string;
  lineRichMenuId: string;
  lineWelcomeTitle: string;
  lineWelcomeSubtitle: string;
  libraryName: string;
  opacUrl: string;
}

const LINE_USER_ID_RE = /^[UCR][0-9a-fA-F]{32}$/;
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function isValidLineUserId(value: unknown): boolean {
  return LINE_USER_ID_RE.test(String(value || '').trim());
}

export function normalizeLineUserId(value: unknown): string {
  const s = String(value || '').trim();
  return LINE_USER_ID_RE.test(s) ? s : '';
}

function getSigningKey(cfg?: Partial<LineOaRuntimeConfig>): string {
  const envSecret = String(
    process.env.LINE_CHANNEL_SECRET ||
      process.env.SESSION_SIGNING_SECRET ||
      ''
  ).trim();
  if (cfg?.lineChannelSecret && cfg.lineChannelSecret.trim().length >= 8) {
    return cfg.lineChannelSecret.trim();
  }
  if (envSecret.length >= 8) return envSecret;
  if (cfg?.lineChannelAccessToken && cfg.lineChannelAccessToken.trim().length >= 16) {
    return crypto.createHash('sha256').update(cfg.lineChannelAccessToken.trim()).digest('hex');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function createSignedLineLinkToken(
  lineUserId: string,
  cfg?: Partial<LineOaRuntimeConfig>,
  ttlSeconds = 24 * 60 * 60
): string {
  const cleanUid = normalizeLineUserId(lineUserId);
  if (!cleanUid) return '';
  const payload = Buffer.from(
    JSON.stringify({
      u: cleanUid,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningKey(cfg))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedLineLinkToken(
  token: string,
  cfg?: Partial<LineOaRuntimeConfig>
): { valid: boolean; lineUserId?: string; error?: string } {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'โทเค็นลิงก์ไม่ถูกต้อง' };
  }
  const [payloadB64, sigB64] = parts;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningKey(cfg))
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, error: 'ลายเซ็นลิงก์ยืนยันตัวตนไม่ถูกต้อง' };
    }
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const uid = normalizeLineUserId(decoded?.u);
    const exp = Number(decoded?.exp || 0);
    if (!uid) return { valid: false, error: 'ไม่พบ LINE User ID ในลิงก์' };
    if (exp > 0 && Math.floor(Date.now() / 1000) > exp) {
      return { valid: false, error: 'ลิงก์หมดอายุแล้ว กรุณาเปิดผ่านปุ่มใน LINE OA ใหม่อีกครั้ง' };
    }
    return { valid: true, lineUserId: uid };
  } catch {
    return { valid: false, error: 'ไม่สามารถตรวจสอบลิงก์ยืนยันตัวตนได้' };
  }
}

export function verifyLineWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  channelSecret: string
): boolean {
  const secret = String(channelSecret || '').trim();
  if (!secret) return true; // If admin hasn't configured Channel Secret yet, allow setup testing
  const sig = String(signatureHeader || '').trim();
  if (!sig) return false;
  try {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('base64');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function readPortalConfigJson<T>(
  supabase: SupabaseClient,
  configKey: string
): Promise<T | null> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', configKey)
      .maybeSingle();
    if (error || !data || data.config_value === undefined || data.config_value === null) {
      return null;
    }
    if (typeof data.config_value === 'string') {
      try {
        return JSON.parse(data.config_value) as T;
      } catch {
        return null;
      }
    }
    return data.config_value as T;
  } catch {
    return null;
  }
}

async function writePortalConfigJson(
  supabase: SupabaseClient,
  configKey: string,
  value: unknown
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('system_admin_configs')
      .upsert(
        {
          config_key: configKey,
          config_value: value,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
    return !error;
  } catch {
    return false;
  }
}

function extractOriginOnly(raw: unknown, fallback = 'https://iabslibrary.vercel.app'): string {
  const s = String(raw || '').trim();
  if (s && /^https?:\/\//i.test(s)) {
    try {
      return new URL(s).origin;
    } catch {
      // Fallback below
    }
  }
  return fallback.replace(/\/+$/, '');
}

export async function loadLineOaRuntimeConfig(
  supabase: SupabaseClient,
  requestOrigin?: string
): Promise<LineOaRuntimeConfig> {
  const [notif, libSettings, opacSettings] = await Promise.all([
    readPortalConfigJson<Record<string, any>>(supabase, NOTIFICATION_SETTINGS_CONFIG_KEY),
    readPortalConfigJson<Record<string, any>>(supabase, LIBRARY_SETTINGS_CONFIG_KEY),
    readPortalConfigJson<Record<string, any>>(supabase, 'opac_settings'),
  ]);

  const rawOrigin = extractOriginOnly(
    requestOrigin || opacSettings?.opacUrl || process.env.APP_URL,
    'https://iabslibrary.vercel.app'
  );

  return {
    lineEnabled: Boolean(notif?.lineEnabled ?? true),
    lineProvider: notif?.lineProvider === 'line_notify' ? 'line_notify' : 'messaging_api',
    lineChannelAccessToken: String(
      notif?.lineChannelAccessToken || process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
    ).trim(),
    lineChannelSecret: String(
      notif?.lineChannelSecret || process.env.LINE_CHANNEL_SECRET || ''
    ).trim(),
    lineLiffId: String(notif?.lineLiffId || process.env.LINE_LIFF_ID || '').trim(),
    lineSenderName: String(notif?.lineSenderName || 'IAB Library').trim(),
    lineTestRecipientId: String(notif?.lineTestRecipientId || '').trim(),
    lineRichMenuId: String(notif?.lineRichMenuId || '').trim(),
    lineWelcomeTitle: String(
      notif?.lineWelcomeTitle || 'ยินดีต้อนรับสู่ห้องสมุด'
    ).trim(),
    lineWelcomeSubtitle: String(
      notif?.lineWelcomeSubtitle ||
        'ผูกบัญชีสมาชิกด้วยรหัสสมาชิก เพื่อรับแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และสถานะการจองได้ทันทีผ่าน LINE'
    ).trim(),
    libraryName: String(
      libSettings?.libraryName || 'ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์'
    ).trim(),
    opacUrl: rawOrigin,
  };
}

export async function loadMemberLineBindings(
  supabase: SupabaseClient
): Promise<MemberLineBindingsMap> {
  const stored = await readPortalConfigJson<MemberLineBindingsMap>(
    supabase,
    MEMBER_LINE_BINDINGS_CONFIG_KEY
  );
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return {};
  }
  return stored;
}

export function hydrateMemberWithLineBinding<T extends Record<string, any>>(
  member: T,
  bindings: MemberLineBindingsMap
): T & {
  line_user_id: string;
  line_display_name: string;
  line_picture_url: string;
  line_linked_at: string;
} {
  const key = String(member?.mbrid ?? '');
  const bound = key ? bindings[key] : undefined;
  const colUid = String(member?.line_user_id || '').trim();
  const effectiveUid = colUid || String(bound?.line_user_id || '').trim();
  return {
    ...member,
    line_user_id: effectiveUid,
    line_display_name: String(
      member?.line_display_name || bound?.line_display_name || ''
    ).trim(),
    line_picture_url: String(
      member?.line_picture_url || bound?.line_picture_url || ''
    ).trim(),
    line_linked_at: String(
      member?.line_linked_at || bound?.linked_at || ''
    ).trim(),
  };
}

/**
 * Dual-persistence save for a member's LINE User ID:
 * 1) Always persists into portal_config['member_line_bindings'] (guaranteed zero-downtime persistence).
 * 2) Attempts to update native `member.line_user_id` column in Supabase (gracefully ignores missing column until SQL migration is applied).
 * Also ensures 1-to-1 binding: if another member previously held the same line_user_id, removes it from the old entry.
 */
export async function saveMemberLineBinding(
  supabase: SupabaseClient,
  params: {
    mbrid: number;
    barcode_nmbr: string;
    line_user_id: string;
    line_display_name?: string;
    line_picture_url?: string;
    linked_via?: 'liff' | 'webhook_link' | 'chat' | 'admin';
  }
): Promise<{ ok: boolean; nativeColumnUpdated: boolean; record: MemberLineBindingRecord | null }> {
  const mbrid = Number(params.mbrid);
  if (!Number.isFinite(mbrid) || mbrid <= 0) {
    return { ok: false, nativeColumnUpdated: false, record: null };
  }
  const cleanUid = String(params.line_user_id || '').trim();
  const bindings = await loadMemberLineBindings(supabase);

  // If clearing the LINE User ID
  if (!cleanUid) {
    delete bindings[String(mbrid)];
    const ok = await writePortalConfigJson(supabase, MEMBER_LINE_BINDINGS_CONFIG_KEY, bindings);
    let nativeUpdated = false;
    try {
      const { error } = await supabase
        .from('member')
        .update({ line_user_id: '' })
        .eq('mbrid', mbrid);
      if (!error) nativeUpdated = true;
    } catch {
      // Column may not exist yet in Supabase schema
    }
    return { ok, nativeColumnUpdated: nativeUpdated, record: null };
  }

  // Enforce 1-to-1: detach this line_user_id from any previous mbrid
  const detachedMbrids: number[] = [];
  for (const [k, rec] of Object.entries(bindings)) {
    if (String(rec?.line_user_id || '').trim() === cleanUid && Number(k) !== mbrid) {
      delete bindings[k];
      const oldId = Number(k);
      if (Number.isFinite(oldId) && oldId > 0) detachedMbrids.push(oldId);
    }
  }

  const nowIso = new Date().toISOString();
  const record: MemberLineBindingRecord = {
    mbrid,
    barcode_nmbr: String(params.barcode_nmbr || '').trim(),
    line_user_id: cleanUid,
    line_display_name: String(params.line_display_name || '').trim() || undefined,
    line_picture_url: String(params.line_picture_url || '').trim() || undefined,
    linked_at: nowIso,
    linked_via: params.linked_via || 'liff',
  };

  bindings[String(mbrid)] = record;
  const ok = await writePortalConfigJson(supabase, MEMBER_LINE_BINDINGS_CONFIG_KEY, bindings);

  let nativeUpdated = false;
  try {
    if (detachedMbrids.length > 0) {
      await supabase
        .from('member')
        .update({ line_user_id: '' })
        .in('mbrid', detachedMbrids);
    }
    const { error } = await supabase
      .from('member')
      .update({ line_user_id: cleanUid })
      .eq('mbrid', mbrid);
    if (!error) nativeUpdated = true;
  } catch {
    // Gracefully fallback to portal_config when member.line_user_id column hasn't been added yet
  }

  return { ok, nativeColumnUpdated: nativeUpdated, record };
}

export async function findMemberByLineUserId(
  supabase: SupabaseClient,
  lineUserId: string
): Promise<{ member: any; binding: MemberLineBindingRecord } | null> {
  const cleanUid = normalizeLineUserId(lineUserId);
  if (!cleanUid) return null;

  const bindings = await loadMemberLineBindings(supabase);
  let matchedBinding: MemberLineBindingRecord | null = null;
  for (const rec of Object.values(bindings)) {
    if (String(rec?.line_user_id || '').trim() === cleanUid) {
      matchedBinding = rec;
      break;
    }
  }

  if (matchedBinding) {
    const { data: memberRow } = await supabase
      .from('member')
      .select('*')
      .eq('mbrid', matchedBinding.mbrid)
      .maybeSingle();
    if (memberRow) {
      return {
        member: hydrateMemberWithLineBinding(memberRow, bindings),
        binding: matchedBinding,
      };
    }
  }

  // Also check native column directly in case admin updated SQL manually
  try {
    const { data: nativeRow, error } = await supabase
      .from('member')
      .select('*')
      .eq('line_user_id', cleanUid)
      .maybeSingle();
    if (!error && nativeRow) {
      const binding: MemberLineBindingRecord = {
        mbrid: Number(nativeRow.mbrid),
        barcode_nmbr: String(nativeRow.barcode_nmbr || ''),
        line_user_id: cleanUid,
        linked_at: String(nativeRow.last_change_dt || new Date().toISOString()),
        linked_via: 'admin',
      };
      return {
        member: hydrateMemberWithLineBinding(nativeRow, bindings),
        binding,
      };
    }
  } catch {
    // Ignore missing column
  }

  return null;
}

export function resolveBindUrlForLine(
  cfg: LineOaRuntimeConfig,
  lineUserId?: string
): string {
  const cleanLiffId = String(cfg.lineLiffId || '').trim();
  if (cleanLiffId) {
    // Opens directly inside the LINE app WebView without leaving LINE
    return `https://liff.line.me/${encodeURIComponent(cleanLiffId)}`;
  }
  const baseOrigin = extractOriginOnly(cfg.opacUrl, 'https://iabslibrary.vercel.app');
  if (lineUserId && isValidLineUserId(lineUserId)) {
    const signed = createSignedLineLinkToken(lineUserId, cfg);
    return `${baseOrigin}/line-link?t=${encodeURIComponent(signed)}`;
  }
  return `${baseOrigin}/line-link`;
}

export function buildLineWelcomeFlexMessage(
  cfg: LineOaRuntimeConfig,
  lineUserId?: string
): Record<string, any> {
  const bindUrl = resolveBindUrlForLine(cfg, lineUserId);
  const opacHomeUrl = `${extractOriginOnly(cfg.opacUrl, 'https://iabslibrary.vercel.app')}/opac/home`;
  const titleText = cfg.lineWelcomeTitle || 'ยินดีต้อนรับสู่ห้องสมุด';
  const libName = cfg.libraryName || 'ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์';
  const subtitleText =
    cfg.lineWelcomeSubtitle ||
    'ผูกบัญชีสมาชิกด้วยรหัสสมาชิก เพื่อรับแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และสถานะการจองได้ทันทีผ่าน LINE';

  return {
    type: 'flex',
    altText: `${titleText} - กดผูกบัญชีสมาชิก ${libName}`,
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0F172A',
        paddingAll: '20px',
        contents: [
          {
            type: 'text',
            text: cfg.lineSenderName || 'IAB Library',
            color: '#34D399',
            size: 'xs',
            weight: 'bold',
          },
          {
            type: 'text',
            text: titleText,
            color: '#FFFFFF',
            size: 'lg',
            weight: 'bold',
            wrap: true,
            margin: 'sm',
          },
          {
            type: 'text',
            text: libName,
            color: '#CBD5E1',
            size: 'xs',
            wrap: true,
            margin: 'xs',
          },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        paddingAll: '20px',
        contents: [
          {
            type: 'text',
            text: subtitleText,
            size: 'sm',
            color: '#334155',
            wrap: true,
            lineSpacing: '4px',
          },
          {
            type: 'separator',
            margin: 'md',
          },
          {
            type: 'box',
            layout: 'vertical',
            spacing: 'xs',
            margin: 'md',
            contents: [
              {
                type: 'text',
                text: 'สิทธิประโยชน์เมื่อผูกบัญชีแล้ว',
                size: 'xs',
                weight: 'bold',
                color: '#0F172A',
              },
              {
                type: 'text',
                text: '• แจ้งเตือนก่อนครบกำหนดคืนหนังสือและรายการค้างส่ง',
                size: 'xs',
                color: '#475569',
                wrap: true,
              },
              {
                type: 'text',
                text: '• แจ้งเตือนเมื่อหนังสือที่จองพร้อมรับและยอดค่าปรับ',
                size: 'xs',
                color: '#475569',
                wrap: true,
              },
              {
                type: 'text',
                text: '• พิมพ์คำว่า "สถานะ" ในแชตเพื่อตรวจสอบสิทธิ์ได้ทุกเวลา',
                size: 'xs',
                color: '#475569',
                wrap: true,
              },
            ],
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#06C755',
            height: 'md',
            action: {
              type: 'uri',
              label: 'ผูกบัญชีสมาชิกด้วยรหัสสมาชิก',
              uri: bindUrl,
            },
          },
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: {
              type: 'uri',
              label: 'สืบค้นหนังสือห้องสมุด (OPAC)',
              uri: opacHomeUrl,
            },
          },
        ],
      },
    },
  };
}

export async function replyLineMessages(
  channelAccessToken: string,
  replyToken: string,
  messages: Array<Record<string, any>>
): Promise<{ ok: boolean; status: number; error?: string }> {
  const token = String(channelAccessToken || '').trim();
  if (!token || !replyToken) {
    return { ok: false, status: 400, error: 'Missing LINE channel access token or replyToken' };
  }
  const resp = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      replyToken,
      messages: messages.slice(0, 5),
    }),
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    return { ok: false, status: resp.status, error: errTxt.slice(0, 300) };
  }
  return { ok: true, status: resp.status };
}

export async function pushLineMessages(
  channelAccessToken: string,
  toLineUserId: string,
  messages: Array<Record<string, any>>,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; error?: string }> {
  const token = String(channelAccessToken || '').trim();
  const cleanTo = normalizeLineUserId(toLineUserId);
  if (!token) {
    return { ok: false, status: 400, error: 'ยังไม่ได้ตั้งค่า LINE Channel Access Token' };
  }
  if (!cleanTo) {
    return {
      ok: false,
      status: 400,
      error: 'LINE User ID ไม่ถูกต้อง (ต้องขึ้นต้นด้วยตัว U ยาว 33 ตัวอักษร)',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1500, timeoutMs));
  try {
    const resp = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: cleanTo,
        messages: messages.slice(0, 5),
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, error: errTxt.slice(0, 300) };
    }
    return { ok: true, status: resp.status };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.name === 'AbortError' ? 'หมดเวลาเชื่อมต่อ LINE Messaging API' : String(err?.message || 'เชื่อมต่อ LINE ไม่สำเร็จ'),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Automatically pushes real-time LINE OA notifications to a member whenever a circulation/account event occurs
 * (checkout, return, renew, reserve, pickup_ready, fine, chat reply, etc.), matching OPAC Bell / Web Push behavior.
 * Safe & non-throwing: silently skips if LINE OA is disabled, token is missing, or the member hasn't bound LINE yet.
 */
export async function dispatchLinePushForMemberNotification(
  supabase: SupabaseClient,
  params: {
    mbrid: number;
    type?: string;
    title: string;
    message: string;
    skipLinePush?: boolean;
  }
): Promise<{ sent: boolean; reason?: string }> {
  if (params.skipLinePush) return { sent: false, reason: 'skipped' };
  const safeMbrid = Math.floor(Number(params.mbrid));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) {
    return { sent: false, reason: 'invalid_mbrid' };
  }

  try {
    const [cfg, bindings] = await Promise.all([
      loadLineOaRuntimeConfig(supabase),
      loadMemberLineBindings(supabase),
    ]);

    if (!cfg.lineEnabled || cfg.lineProvider !== 'messaging_api' || !cfg.lineChannelAccessToken) {
      return { sent: false, reason: 'line_not_configured' };
    }

    let lineUserId = normalizeLineUserId(bindings[String(safeMbrid)]?.line_user_id);
    if (!lineUserId) {
      try {
        const { data: memberRow } = await supabase
          .from('member')
          .select('line_user_id')
          .eq('mbrid', safeMbrid)
          .maybeSingle();
        lineUserId = normalizeLineUserId((memberRow as any)?.line_user_id);
      } catch {
        // Native member.line_user_id column might not exist yet
      }
    }

    if (!lineUserId) {
      return { sent: false, reason: 'not_bound' };
    }

    const senderPrefix = cfg.lineSenderName ? `[${cfg.lineSenderName}] ` : '';
    const titleStr = String(params.title || 'แจ้งเตือนจากห้องสมุด').trim();
    const messageStr = String(params.message || '').trim();
    const textBody = `${senderPrefix}${titleStr}${messageStr ? `\n\n${messageStr}` : ''}`.slice(0, 4500);

    const pushed = await pushLineMessages(
      cfg.lineChannelAccessToken,
      lineUserId,
      [{ type: 'text', text: textBody }],
      4500
    );
    return pushed.ok ? { sent: true } : { sent: false, reason: pushed.error || `http_${pushed.status}` };
  } catch (err: any) {
    return { sent: false, reason: String(err?.message || 'error') };
  }
}

/**
 * Verifies the LINE caller identity either via:
 * 1) LIFF accessToken (authoritative check against https://api.line.me/v2/profile), OR
 * 2) HMAC-signed linkToken generated by our Webhook.
 */
export async function verifyLineCallerIdentity(
  params: { accessToken?: string; linkToken?: string },
  cfg: LineOaRuntimeConfig
): Promise<
  | { ok: true; userId: string; displayName?: string; pictureUrl?: string; method: 'liff' | 'webhook_link' }
  | { ok: false; error: string }
> {
  const accessToken = String(params.accessToken || '').trim();
  if (accessToken) {
    try {
      const resp = await fetch('https://api.line.me/v2/profile', {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!resp.ok) {
        return {
          ok: false,
          error: 'ไม่สามารถยืนยันสิทธิ์บัญชี LINE ได้ กรุณาปิดและเปิดหน้านี้ผ่านแอป LINE อีกครั้ง',
        };
      }
      const profile: any = await resp.json();
      const uid = normalizeLineUserId(profile?.userId);
      if (!uid) {
        return { ok: false, error: 'ไม่พบ LINE User ID จากบัญชีของคุณ' };
      }
      return {
        ok: true,
        userId: uid,
        displayName: String(profile?.displayName || '').trim(),
        pictureUrl: String(profile?.pictureUrl || '').trim(),
        method: 'liff',
      };
    } catch {
      return { ok: false, error: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ LINE เพื่อยืนยันตัวตนได้' };
    }
  }

  const linkToken = String(params.linkToken || '').trim();
  if (linkToken) {
    const verified = verifySignedLineLinkToken(linkToken, cfg);
    if (verified.valid && verified.lineUserId) {
      // Optionally enrich displayName via Bot Profile API if token configured
      let displayName = '';
      let pictureUrl = '';
      if (cfg.lineChannelAccessToken) {
        try {
          const pRes = await fetch(
            `https://api.line.me/v2/bot/profile/${encodeURIComponent(verified.lineUserId)}`,
            { headers: { Authorization: `Bearer ${cfg.lineChannelAccessToken}` } }
          );
          if (pRes.ok) {
            const pJson: any = await pRes.json();
            displayName = String(pJson?.displayName || '').trim();
            pictureUrl = String(pJson?.pictureUrl || '').trim();
          }
        } catch {
          // Non-fatal
        }
      }
      return {
        ok: true,
        userId: verified.lineUserId,
        displayName,
        pictureUrl,
        method: 'webhook_link',
      };
    }
    return { ok: false, error: verified.error || 'ลิงก์ยืนยันตัวตนไม่ถูกต้องหรือหมดอายุแล้ว' };
  }

  return {
    ok: false,
    error: 'กรุณาเปิดหน้าผูกบัญชีผ่านปุ่มใน LINE OA หรือ Rich Menu เพื่อให้ระบบดึง LINE User ID อัตโนมัติ',
  };
}

function normalizeNameForMatch(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|ครู|อาจารย์|ผอ\.)\s*/i, '')
    .replace(/\s+/g, ' ');
}

export async function bindLineUserToMemberByBarcode(
  supabase: SupabaseClient,
  params: {
    lineUserId: string;
    displayName?: string;
    pictureUrl?: string;
    barcode: string;
    verifyName?: string;
    linkedVia: 'liff' | 'webhook_link' | 'chat';
  },
  cfg: LineOaRuntimeConfig
): Promise<
  | {
      ok: true;
      member: {
        mbrid: number;
        barcode_nmbr: string;
        full_name: string;
        member_class: string;
        line_user_id: string;
      };
      nativeColumnUpdated: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  const cleanBarcode = String(params.barcode || '').trim().slice(0, 64);
  if (!cleanBarcode) {
    return { ok: false, status: 400, error: 'กรุณากรอกรหัสสมาชิก (Member ID / Barcode)' };
  }
  const cleanUid = normalizeLineUserId(params.lineUserId);
  if (!cleanUid) {
    return { ok: false, status: 400, error: 'ไม่พบ LINE User ID ที่ถูกต้อง' };
  }

  // Parameterized lookup by exact barcode_nmbr
  const { data: rows, error } = await supabase
    .from('member')
    .select('mbrid, barcode_nmbr, pre_name, first_name, last_name, class, degree, is_active')
    .eq('barcode_nmbr', cleanBarcode)
    .limit(1);

  if (error) {
    return { ok: false, status: 500, error: 'ไม่สามารถค้นหาข้อมูลสมาชิกได้ในขณะนี้' };
  }
  const member = rows && rows[0];
  if (!member) {
    return {
      ok: false,
      status: 404,
      error: `ไม่พบรหัสสมาชิก "${cleanBarcode}" ในฐานข้อมูลห้องสมุด กรุณาตรวจสอบรหัสอีกครั้ง`,
    };
  }
  if (String(member.is_active || 'Y').toUpperCase() === 'N') {
    return {
      ok: false,
      status: 403,
      error: 'บัญชีสมาชิกนี้ถูกระงับการใช้งาน กรุณาติดต่อเจ้าหน้าที่ห้องสมุด',
    };
  }

  // Optional name verification (if provided, must match first_name or last_name)
  const rawVerify = normalizeNameForMatch(params.verifyName || '');
  if (rawVerify) {
    const first = normalizeNameForMatch(member.first_name || '');
    const last = normalizeNameForMatch(member.last_name || '');
    const full = `${first} ${last}`.trim();
    const matched =
      (first && (first.includes(rawVerify) || rawVerify.includes(first))) ||
      (last && (last.includes(rawVerify) || rawVerify.includes(last))) ||
      (full && full.includes(rawVerify));
    if (!matched) {
      return {
        ok: false,
        status: 400,
        error: 'ชื่อหรือนามสกุลไม่ตรงกับรหัสสมาชิกนี้ กรุณาตรวจสอบอีกครั้ง',
      };
    }
  }

  const saved = await saveMemberLineBinding(supabase, {
    mbrid: Number(member.mbrid),
    barcode_nmbr: String(member.barcode_nmbr || cleanBarcode),
    line_user_id: cleanUid,
    line_display_name: params.displayName,
    line_picture_url: params.pictureUrl,
    linked_via: params.linkedVia,
  });

  if (!saved.ok) {
    return { ok: false, status: 500, error: 'บันทึกการผูกบัญชีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' };
  }

  const fullName = `${String(member.pre_name || '').trim()} ${String(member.first_name || '').trim()} ${String(member.last_name || '').trim()}`
    .replace(/^ไม่ระบุ\s*/i, '')
    .trim();
  const memberClass = [member.class, member.degree].filter(Boolean).join(' · ').trim();

  // Send confirmation push via LINE Messaging API (non-blocking if token present)
  if (cfg.lineChannelAccessToken && params.linkedVia !== 'chat') {
    const confirmFlex = {
      type: 'text',
      text: `ผูกบัญชีสมาชิกห้องสมุดเรียบร้อยแล้ว\n\nชื่อสมาชิก: ${fullName}\nรหัสสมาชิก: ${member.barcode_nmbr}${memberClass ? `\nชั้น/กลุ่ม: ${memberClass}` : ''}\n\nระบบจะแจ้งเตือนกำหนดคืนหนังสือ ค่าปรับ และสถานะการจองให้คุณผ่าน LINE นี้อัตโนมัติ`,
    };
    void pushLineMessages(cfg.lineChannelAccessToken, cleanUid, [confirmFlex]).catch(() => {});
  }

  return {
    ok: true,
    member: {
      mbrid: Number(member.mbrid),
      barcode_nmbr: String(member.barcode_nmbr || cleanBarcode),
      full_name: fullName,
      member_class: memberClass,
      line_user_id: cleanUid,
    },
    nativeColumnUpdated: saved.nativeColumnUpdated,
  };
}

export async function handleLineWebhookEvents(
  supabase: SupabaseClient,
  payload: any,
  requestOrigin?: string
): Promise<{ processed: number; actions: string[] }> {
  const events: any[] = Array.isArray(payload?.events) ? payload.events : [];
  if (events.length === 0) {
    return { processed: 0, actions: [] };
  }

  const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
  const actions: string[] = [];

  for (const evt of events) {
    const type = String(evt?.type || '').toLowerCase();
    const replyToken = String(evt?.replyToken || '').trim();
    const lineUserId = normalizeLineUserId(evt?.source?.userId);

    // 1) Student/Parent adds Library LINE OA as friend -> immediately send Welcome Flex Message with "ผูกบัญชีสมาชิก" LIFF button
    if (type === 'follow') {
      if (replyToken && cfg.lineChannelAccessToken) {
        const flexMsg = buildLineWelcomeFlexMessage(cfg, lineUserId);
        await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [flexMsg]);
        actions.push(`follow:welcome_flex:${lineUserId || 'unknown'}`);
      }
      continue;
    }

    // 2) Message event: support quick chat commands & re-sending the Flex binding card
    if (type === 'message' && evt?.message?.type === 'text') {
      const text = String(evt?.message?.text || '').trim();
      const lower = text.toLowerCase();

      // Quick command: "ลงทะเบียน 691377" or "ผูกบัญชี 691377"
      const bindCmdMatch = text.match(/^(?:ลงทะเบียน|ผูกบัญชี|register|bind)\s+([A-Za-z0-9_-]{3,40})(?:\s+(.+))?$/i);
      if (bindCmdMatch && lineUserId) {
        const barcodeArg = bindCmdMatch[1].trim();
        const nameArg = (bindCmdMatch[2] || '').trim();
        const res = await bindLineUserToMemberByBarcode(
          supabase,
          {
            lineUserId,
            barcode: barcodeArg,
            verifyName: nameArg,
            linkedVia: 'chat',
          },
          cfg
        );
        if (replyToken && cfg.lineChannelAccessToken) {
          if (res.ok) {
            await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [
              {
                type: 'text',
                text: `ผูกบัญชีสมาชิกสำเร็จแล้ว\n\nชื่อ: ${res.member.full_name}\nรหัสสมาชิก: ${res.member.barcode_nmbr}${res.member.member_class ? `\nกลุ่ม/ชั้น: ${res.member.member_class}` : ''}\n\nต่อจากนี้ระบบจะแจ้งเตือนกำหนดคืนหนังสือและรายการสำคัญให้ผ่าน LINE นี้อัตโนมัติ`,
              },
            ]);
            actions.push(`chat:bound:${res.member.barcode_nmbr}`);
          } else {
            await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [
              { type: 'text', text: res.error },
              buildLineWelcomeFlexMessage(cfg, lineUserId),
            ]);
            actions.push(`chat:bind_failed:${barcodeArg}`);
          }
        }
        continue;
      }

      // Trigger Welcome Flex Message whenever user asks to link/register/menu
      if (
        /^(ผูกบัญชี|ลงทะเบียน|เชื่อมบัญชี|เชื่อมต่อ|เริ่มต้น|เมนู|menu|link|start|register)$/i.test(
          lower
        )
      ) {
        if (replyToken && cfg.lineChannelAccessToken) {
          const flexMsg = buildLineWelcomeFlexMessage(cfg, lineUserId);
          await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [flexMsg]);
          actions.push(`chat:welcome_flex:${lineUserId || 'unknown'}`);
        }
        continue;
      }

      // Status check: "สถานะ" / "เช็คสิทธิ์" / "ข้อมูลของฉัน"
      if (/^(สถานะ|เช็คสถานะ|เช็คสิทธิ์|ข้อมูลของฉัน|status|me)$/i.test(lower) && lineUserId) {
        const found = await findMemberByLineUserId(supabase, lineUserId);
        if (replyToken && cfg.lineChannelAccessToken) {
          if (found?.member) {
            const m = found.member;
            const fullName = `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`
              .replace(/^ไม่ระบุ\s*/i, '')
              .trim();
            await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [
              {
                type: 'text',
                text: `สถานะการผูกบัญชีห้องสมุด\n\nเชื่อมต่อแล้วกับ:\nชื่อ: ${fullName}\nรหัสสมาชิก: ${m.barcode_nmbr}\nกลุ่ม/ชั้น: ${[m.class, m.degree].filter(Boolean).join(' · ') || '-'}\n\nหากต้องการเปลี่ยนบัญชี กดปุ่ม "ผูกบัญชีสมาชิก" ที่ Rich Menu ด้านล่างได้ตลอดเวลา`,
              },
            ]);
          } else {
            await replyLineMessages(cfg.lineChannelAccessToken, replyToken, [
              {
                type: 'text',
                text: 'บัญชี LINE นี้ยังไม่ได้ผูกกับสมาชิกห้องสมุด กรุณากดปุ่มด้านล่างเพื่อผูกบัญชีด้วยรหัสสมาชิก',
              },
              buildLineWelcomeFlexMessage(cfg, lineUserId),
            ]);
          }
          actions.push(`chat:status:${lineUserId}`);
        }
      }
    }
  }

  return { processed: events.length, actions };
}

/**
 * Deploys a 3-button Rich Menu (2500 x 843 px) directly to the LINE OA:
 * - Left zone (0..833): "ผูกบัญชีสมาชิก" -> LIFF URL (opens inside LINE app!)
 * - Center zone (833..1666): "สืบค้นหนังสือ OPAC" -> /opac/home
 * - Right zone (1666..2500): "ประวัติการยืมของฉัน" -> /opac/my-library/loans
 */
export async function deployDefaultLineRichMenu(
  supabase: SupabaseClient,
  params: {
    imageBase64Png: string;
    channelAccessToken?: string;
    liffId?: string;
    opacUrl?: string;
  },
  requestOrigin?: string
): Promise<{ ok: boolean; richMenuId?: string; bindUrl?: string; error?: string }> {
  const cfg = await loadLineOaRuntimeConfig(supabase, requestOrigin);
  const token = String(params.channelAccessToken || cfg.lineChannelAccessToken || '').trim();
  if (!token) {
    return { ok: false, error: 'กรุณากรอก Channel Access Token (LINE OA) ก่อนสร้าง Rich Menu' };
  }

  const effectiveCfg: LineOaRuntimeConfig = {
    ...cfg,
    lineChannelAccessToken: token,
    lineLiffId: String(params.liffId ?? cfg.lineLiffId ?? '').trim(),
    opacUrl: extractOriginOnly(
      params.opacUrl || cfg.opacUrl || requestOrigin,
      'https://iabslibrary.vercel.app'
    ),
  };

  const bindUrl = resolveBindUrlForLine(effectiveCfg);
  const opacHomeUrl = `${effectiveCfg.opacUrl}/opac/home`;
  const myLibraryUrl = `${effectiveCfg.opacUrl}/opac/my-library/loans`;

  const rawB64 = String(params.imageBase64Png || '').replace(/^data:image\/png;base64,/i, '').trim();
  if (!rawB64) {
    return { ok: false, error: 'ไม่พบข้อมูลภาพ Rich Menu (PNG)' };
  }
  const pngBuffer = Buffer.from(rawB64, 'base64');
  if (pngBuffer.length < 100 || pngBuffer.length > 1024 * 1024) {
    return { ok: false, error: 'ขนาดไฟล์ภาพ Rich Menu ต้องไม่เกิน 1 MB' };
  }

  const richMenuPayload = {
    size: { width: 2500, height: 843 },
    selected: true,
    name: `${effectiveCfg.lineSenderName || 'IAB Library'} Main Menu`,
    chatBarText: 'เมนูห้องสมุด · ผูกบัญชีสมาชิก',
    areas: [
      {
        bounds: { x: 0, y: 0, width: 833, height: 843 },
        action: {
          type: 'uri',
          label: 'ผูกบัญชีสมาชิก',
          uri: bindUrl,
        },
      },
      {
        bounds: { x: 833, y: 0, width: 834, height: 843 },
        action: {
          type: 'uri',
          label: 'สืบค้นหนังสือ OPAC',
          uri: opacHomeUrl,
        },
      },
      {
        bounds: { x: 1667, y: 0, width: 833, height: 843 },
        action: {
          type: 'uri',
          label: 'ประวัติการยืมของฉัน',
          uri: myLibraryUrl,
        },
      },
    ],
  };

  // Step 1: Create Rich Menu object
  const createRes = await fetch('https://api.line.me/v2/bot/richmenu', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(richMenuPayload),
  });
  if (!createRes.ok) {
    const errTxt = await createRes.text().catch(() => '');
    return { ok: false, error: `สร้าง Rich Menu ไม่สำเร็จ (${createRes.status}): ${errTxt.slice(0, 220)}` };
  }
  const createJson: any = await createRes.json();
  const richMenuId = String(createJson?.richMenuId || '').trim();
  if (!richMenuId) {
    return { ok: false, error: 'ไม่ได้รับ richMenuId จาก LINE Messaging API' };
  }

  // Step 2: Upload Rich Menu PNG image
  const uploadRes = await fetch(
    `https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(richMenuId)}/content`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'image/png',
      },
      body: pngBuffer,
    }
  );
  if (!uploadRes.ok) {
    const errTxt = await uploadRes.text().catch(() => '');
    // Clean up orphan rich menu
    await fetch(`https://api.line.me/v2/bot/richmenu/${encodeURIComponent(richMenuId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
    return { ok: false, error: `อัปโหลดภาพ Rich Menu ไม่สำเร็จ (${uploadRes.status}): ${errTxt.slice(0, 220)}` };
  }

  // Step 3: Set as Default Rich Menu for all friends
  const defaultRes = await fetch(
    `https://api.line.me/v2/bot/user/all/richmenu/${encodeURIComponent(richMenuId)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!defaultRes.ok) {
    const errTxt = await defaultRes.text().catch(() => '');
    return { ok: false, error: `ตั้งค่า Default Rich Menu ไม่สำเร็จ (${defaultRes.status}): ${errTxt.slice(0, 220)}` };
  }

  // Save richMenuId into notification_settings so admin sees active menu status
  try {
    const existingNotif = (await readPortalConfigJson<Record<string, any>>(
      supabase,
      NOTIFICATION_SETTINGS_CONFIG_KEY
    )) || {};
    await writePortalConfigJson(supabase, NOTIFICATION_SETTINGS_CONFIG_KEY, {
      ...existingNotif,
      lineRichMenuId: richMenuId,
      ...(params.liffId !== undefined ? { lineLiffId: effectiveCfg.lineLiffId } : {}),
    });
  } catch {
    // Non-fatal
  }

  return { ok: true, richMenuId, bindUrl };
}

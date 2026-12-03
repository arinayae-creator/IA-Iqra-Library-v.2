import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
const config = {
  api: {
    bodyParser: {
      sizeLimit: "2mb"
    }
  }
};
const ALL_CANONICAL_MENU_LABELS = [
  "\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01",
  "\u0E22\u0E37\u0E21-\u0E04\u0E37\u0E19\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D",
  "\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01",
  "\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D",
  "\u0E07\u0E32\u0E19\u0E08\u0E31\u0E14\u0E2B\u0E32\u0E17\u0E23\u0E31\u0E1E\u0E22\u0E32\u0E01\u0E23\u0E2A\u0E32\u0E23\u0E2A\u0E19\u0E40\u0E17\u0E28",
  "\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A",
  "\u0E23\u0E32\u0E22\u0E07\u0E32\u0E19"
];
const CANONICAL_MENU_LABEL_SET = new Set(ALL_CANONICAL_MENU_LABELS);
const PRIVATE_AUTH_CONFIG_KEY = "admin_auth_secret";
const PRIVATE_SIGNING_SECRET_KEY = "admin_session_secret";
const PRIVATE_PROFILES_CONFIG_KEY = "staff_profiles";
const TOKEN_TTL_SECONDS = 12 * 60 * 60;
const MIN_CLAIM_PASSWORD_LENGTH = 8;
const MIN_STAFF_PASSWORD_LENGTH = 6;
const MAX_AVATAR_DATA_URL_LENGTH = 35e4;
let cachedSupabase = null;
let activeSigningSecret = "";
let signingSecretPromise = null;
const revokedTokenIds = /* @__PURE__ */ new Set();
let claimInProgress = false;
function getSupabase() {
  if (cachedSupabase) return cachedSupabase;
  const rawUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ""
  ).trim();
  const supabaseUrl = rawUrl.startsWith("http://") || rawUrl.startsWith("https://") ? rawUrl : "https://prfmtippvgarzelaiaol.supabase.co";
  const rawKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ""
  ).trim();
  const supabaseKey = rawKey && !rawKey.startsWith("http") ? rawKey : "sb_publishable_hMux2AAB-kBd2zRyJdNUNg_Hiqzba0r";
  cachedSupabase = createClient(supabaseUrl, supabaseKey);
  return cachedSupabase;
}
function getEnvAdminPasscode() {
  return process.env.ADMIN_PASSCODE?.trim() || "";
}
function isFlagYes(val) {
  if (typeof val === "boolean") return val;
  return String(val || "").trim().toUpperCase() === "Y";
}
function deriveMenuPermissionsFromFlags(flags) {
  const result = /* @__PURE__ */ new Set(["\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01"]);
  if (isFlagYes(flags.circ_flg)) result.add("\u0E22\u0E37\u0E21-\u0E04\u0E37\u0E19\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D");
  if (isFlagYes(flags.circ_mbr_flg)) result.add("\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01");
  if (isFlagYes(flags.catalog_flg)) result.add("\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D");
  if (isFlagYes(flags.admin_flg)) {
    result.add("\u0E07\u0E32\u0E19\u0E08\u0E31\u0E14\u0E2B\u0E32\u0E17\u0E23\u0E31\u0E1E\u0E22\u0E32\u0E01\u0E23\u0E2A\u0E32\u0E23\u0E2A\u0E19\u0E40\u0E17\u0E28");
    result.add("\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A");
  }
  if (isFlagYes(flags.reports_flg)) result.add("\u0E23\u0E32\u0E22\u0E07\u0E32\u0E19");
  return ALL_CANONICAL_MENU_LABELS.filter((label) => result.has(label));
}
function normalizeMenuPermissions(rawPermissions, legacyFlags) {
  if (Array.isArray(rawPermissions)) {
    const cleaned = rawPermissions.map((p) => String(p || "").trim()).filter(Boolean);
    if (cleaned.length === 0) {
      if (legacyFlags && (isFlagYes(legacyFlags.admin_flg) || isFlagYes(legacyFlags.circ_flg) || isFlagYes(legacyFlags.circ_mbr_flg) || isFlagYes(legacyFlags.catalog_flg) || isFlagYes(legacyFlags.reports_flg))) {
        return deriveMenuPermissionsFromFlags(legacyFlags);
      }
      return [];
    }
    const hasAnyLegacyLabel = cleaned.some((label) => !CANONICAL_MENU_LABEL_SET.has(label));
    if (!hasAnyLegacyLabel) {
      const chosen = new Set(cleaned);
      return ALL_CANONICAL_MENU_LABELS.filter((label) => chosen.has(label));
    }
    const migrated = /* @__PURE__ */ new Set(["\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01"]);
    for (const item of cleaned) {
      if (CANONICAL_MENU_LABEL_SET.has(item)) {
        migrated.add(item);
        continue;
      }
      if (item === "\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E22\u0E37\u0E21-\u0E04\u0E37\u0E19") {
        migrated.add("\u0E22\u0E37\u0E21-\u0E04\u0E37\u0E19\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D");
      } else if (item === "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E20\u0E32\u0E1E" || item === "\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01") {
        migrated.add("\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01");
      } else if (item === "\u0E2A\u0E23\u0E49\u0E32\u0E07 MARC 21" || item === "\u0E2A\u0E41\u0E01\u0E19\u0E2B\u0E19\u0E49\u0E32\u0E1B\u0E01" || item === "\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D") {
        migrated.add("\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E2B\u0E19\u0E31\u0E07\u0E2A\u0E37\u0E2D");
      } else if (item === "\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A" || item === "\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A") {
        migrated.add("\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A");
        migrated.add("\u0E07\u0E32\u0E19\u0E08\u0E31\u0E14\u0E2B\u0E32\u0E17\u0E23\u0E31\u0E1E\u0E22\u0E32\u0E01\u0E23\u0E2A\u0E32\u0E23\u0E2A\u0E19\u0E40\u0E17\u0E28");
      } else if (item === "\u0E23\u0E32\u0E22\u0E07\u0E32\u0E19\u0E2A\u0E16\u0E34\u0E15\u0E34" || item === "\u0E23\u0E32\u0E22\u0E07\u0E32\u0E19") {
        migrated.add("\u0E23\u0E32\u0E22\u0E07\u0E32\u0E19");
      } else if (item === "\u0E2A\u0E37\u0E1A\u0E04\u0E49\u0E19 OPAC") {
        migrated.add("\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01");
      } else if (item.includes("\u0E08\u0E31\u0E14\u0E2B\u0E32")) {
        migrated.add("\u0E07\u0E32\u0E19\u0E08\u0E31\u0E14\u0E2B\u0E32\u0E17\u0E23\u0E31\u0E1E\u0E22\u0E32\u0E01\u0E23\u0E2A\u0E32\u0E23\u0E2A\u0E19\u0E40\u0E17\u0E28");
      }
    }
    return ALL_CANONICAL_MENU_LABELS.filter((label) => migrated.has(label));
  }
  if (legacyFlags) {
    return deriveMenuPermissionsFromFlags(legacyFlags);
  }
  return ["\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01"];
}
async function getConfigValue(configKey) {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase.from("system_admin_configs").select("config_value").eq("config_key", configKey).maybeSingle();
    if (error || data?.config_value === void 0 || data?.config_value === null) return null;
    return data.config_value;
  } catch {
    return null;
  }
}
async function saveConfigValue(configKey, value) {
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from("system_admin_configs").upsert(
      [{ config_key: configKey, config_value: value, updated_at: (/* @__PURE__ */ new Date()).toISOString() }],
      { onConflict: "config_key" }
    );
    return !error;
  } catch {
    return false;
  }
}
async function ensureSessionSigningSecret() {
  if (activeSigningSecret) return activeSigningSecret;
  if (signingSecretPromise) return signingSecretPromise;
  signingSecretPromise = (async () => {
    const envSecret = process.env.SESSION_SIGNING_SECRET?.trim();
    if (envSecret) {
      activeSigningSecret = envSecret;
      return activeSigningSecret;
    }
    try {
      const existing = await getConfigValue(PRIVATE_SIGNING_SECRET_KEY);
      const storedSecret = typeof existing === "string" ? existing.trim() : typeof existing?.secret === "string" ? String(existing.secret).trim() : "";
      if (storedSecret.length >= 32) {
        activeSigningSecret = storedSecret;
        return activeSigningSecret;
      }
      const generated = crypto.randomBytes(32).toString("hex");
      await saveConfigValue(PRIVATE_SIGNING_SECRET_KEY, {
        secret: generated,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      activeSigningSecret = generated;
      return activeSigningSecret;
    } catch {
      activeSigningSecret = crypto.randomBytes(32).toString("hex");
      return activeSigningSecret;
    } finally {
      signingSecretPromise = null;
    }
  })();
  return signingSecretPromise;
}
function getCurrentSigningSecret() {
  if (!activeSigningSecret) {
    activeSigningSecret = process.env.SESSION_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
  }
  return activeSigningSecret;
}
function hashPasswordScryptString(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function hashPasswordScrypt(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt, hash: derived.toString("hex") };
}
function timingSafeStringEqual(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
function verifyScryptPassword(password, salt, expectedHashHex) {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, "hex");
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function verifyStoredStaffPassword(rawPassword, storedPwd) {
  const trimmedStored = String(storedPwd || "").trim();
  if (!rawPassword || !trimmedStored || trimmedStored === "!locked") {
    return { valid: false, needsRehash: false };
  }
  if (trimmedStored.startsWith("scrypt$")) {
    const parts = trimmedStored.split("$");
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    return {
      valid: verifyScryptPassword(rawPassword, parts[1], parts[2]),
      needsRehash: false
    };
  }
  if (/^[a-f0-9]{32}$/i.test(trimmedStored)) {
    const md5Hex = crypto.createHash("md5").update(rawPassword).digest("hex");
    const matched2 = timingSafeStringEqual(md5Hex.toLowerCase(), trimmedStored.toLowerCase());
    return { valid: matched2, needsRehash: matched2 };
  }
  const matched = timingSafeStringEqual(rawPassword, trimmedStored);
  return { valid: matched, needsRehash: matched };
}
function validateAvatarInput(raw) {
  const str = String(raw ?? "").trim();
  if (!str) return { valid: true, value: "" };
  if (/^preset:av_(0[1-9]|[12][0-9]|30)$/.test(str)) {
    return { valid: true, value: str };
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(str)) {
    if (str.length > MAX_AVATAR_DATA_URL_LENGTH) {
      return {
        valid: false,
        value: "",
        error: "\u0E02\u0E19\u0E32\u0E14\u0E44\u0E1F\u0E25\u0E4C\u0E23\u0E39\u0E1B\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E15\u0E31\u0E27\u0E43\u0E2B\u0E0D\u0E48\u0E40\u0E01\u0E34\u0E19\u0E44\u0E1B \u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E23\u0E39\u0E1B\u0E20\u0E32\u0E1E\u0E17\u0E35\u0E48\u0E21\u0E35\u0E02\u0E19\u0E32\u0E14\u0E40\u0E25\u0E47\u0E01\u0E25\u0E07 (\u0E44\u0E21\u0E48\u0E40\u0E01\u0E34\u0E19 250 KB)"
      };
    }
    return { valid: true, value: str };
  }
  try {
    const parsed = new URL(str);
    if (parsed.protocol === "https:" && str.length <= 1024) {
      return { valid: true, value: parsed.toString() };
    }
  } catch {
  }
  return {
    valid: false,
    value: "",
    error: "\u0E23\u0E39\u0E1B\u0E41\u0E1A\u0E1A\u0E23\u0E39\u0E1B\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E15\u0E31\u0E27\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07 \u0E23\u0E2D\u0E07\u0E23\u0E31\u0E1A\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E23\u0E39\u0E1B\u0E20\u0E32\u0E1E PNG, JPG, WebP \u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E39\u0E1B\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E15\u0E31\u0E27\u0E21\u0E32\u0E15\u0E23\u0E10\u0E32\u0E19\u0E43\u0E19\u0E23\u0E30\u0E1A\u0E1A"
  };
}
function getProfileKey(username) {
  return String(username || "").trim().toLowerCase();
}
function parseJsonArrayField(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}
async function updateStaffExtendedColumns(userid, cols) {
  if (!userid || Object.keys(cols).length === 0) return false;
  try {
    const supabase = getSupabase();
    const { error } = await supabase.from("staff").update(cols).eq("userid", userid);
    return !error;
  } catch {
    return false;
  }
}
function resolveStaffRoleFromGroup(groupName, groupCode, adminFlg, permissions) {
  const nameLower = String(groupName || "").trim().toLowerCase();
  const codeUpper = String(groupCode || "").trim().toUpperCase();
  if (nameLower.includes("\u0E22\u0E38\u0E27\u0E1A\u0E23\u0E23\u0E13\u0E32\u0E23\u0E31\u0E01\u0E29\u0E4C") || nameLower.includes("\u0E2D\u0E32\u0E2A\u0E32\u0E2A\u0E21\u0E31\u0E04\u0E23") || nameLower.includes("junior") || nameLower.includes("volunteer") || codeUpper.includes("STUDENT") || codeUpper.includes("JUNIOR") || codeUpper.includes("VOLUNTEER")) {
    return "librarian";
  }
  if (adminFlg || codeUpper.includes("ADMIN") || codeUpper.includes("LIB") || nameLower.includes("\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A") || nameLower.includes("admin") || nameLower.includes("\u0E1A\u0E23\u0E23\u0E13\u0E32\u0E23\u0E31\u0E01\u0E29\u0E4C") || nameLower.includes("librarian") || permissions.includes("\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A") || permissions.includes("\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A")) {
    return "admin";
  }
  return "librarian";
}
async function loadStaffDirectoryFromDb() {
  const groups = [];
  const staff = [];
  const supabase = getSupabase();
  try {
    const [grpRes, staffRes] = await Promise.all([
      supabase.from("staff_group").select("*").order("grp_id", { ascending: true }),
      supabase.from("staff").select("*").order("userid", { ascending: true })
    ]);
    if (!grpRes.error && Array.isArray(grpRes.data) && grpRes.data.length > 0) {
      for (let i = 0; i < grpRes.data.length; i++) {
        const row = grpRes.data[i];
        const grpId = Number(row.grp_id ?? i + 1);
        const code = String(row.group_code || `GRP-0${grpId}`).trim();
        const name = String(row.group_name || `\u0E01\u0E25\u0E38\u0E48\u0E21\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 ${grpId}`).trim();
        const perms = normalizeMenuPermissions(row.permissions, {
          admin_flg: row.admin_flg,
          circ_flg: row.circ_flg,
          circ_mbr_flg: row.circ_mbr_flg,
          catalog_flg: row.catalog_flg,
          reports_flg: row.reports_flg
        });
        const adminFlg = row.admin_flg === "Y" || perms.includes("\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A");
        const suspended = row.suspended_flg === "Y";
        groups.push({
          grp_id: grpId,
          code,
          name,
          adminFlg,
          suspended,
          permissions: perms,
          mappedRole: resolveStaffRoleFromGroup(name, code, adminFlg, perms)
        });
      }
    } else {
      const grpList = await getConfigValue("user_groups");
      const list = Array.isArray(grpList) ? grpList : [];
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        const grpId = Number(g.grp_id || (String(g.id || "").match(/^ug_(\d+)$/)?.[1] ?? i + 1));
        const code = String(g.code || `GRP-0${grpId}`).trim();
        const name = String(g.name || `\u0E01\u0E25\u0E38\u0E48\u0E21\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49 ${grpId}`).trim();
        const perms = normalizeMenuPermissions(g.permissions);
        const adminFlg = perms.includes("\u0E07\u0E32\u0E19\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A") || code.toUpperCase().includes("ADMIN");
        const suspended = Boolean(g.status && g.status !== "\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E1B\u0E01\u0E15\u0E34");
        groups.push({
          grp_id: grpId,
          code,
          name,
          adminFlg,
          suspended,
          permissions: perms,
          mappedRole: resolveStaffRoleFromGroup(name, code, adminFlg, perms)
        });
      }
    }
    const groupById = /* @__PURE__ */ new Map();
    const groupByName = /* @__PURE__ */ new Map();
    for (const g of groups) {
      groupById.set(g.grp_id, g);
      groupByName.set(g.name.toLowerCase(), g);
    }
    if (!staffRes.error && Array.isArray(staffRes.data) && staffRes.data.length > 0) {
      for (let i = 0; i < staffRes.data.length; i++) {
        const row = staffRes.data[i];
        const userid = Number(row.userid ?? i + 1);
        const username = String(row.username || "").trim();
        if (!username) continue;
        const firstName = String(row.first_name || "").trim();
        const lastName = String(row.last_name || "").trim();
        const fullName = `${firstName} ${lastName}`.trim() || username;
        const grpId = Number(row.grp_id || 0);
        const rawGroupName = String(row.group_name || "").trim();
        const matchedGroup = (grpId > 0 ? groupById.get(grpId) : void 0) || (rawGroupName ? groupByName.get(rawGroupName.toLowerCase()) : void 0);
        const effectiveGroupName = matchedGroup?.name || rawGroupName || "\u0E40\u0E08\u0E49\u0E32\u0E2B\u0E19\u0E49\u0E32\u0E17\u0E35\u0E48\u0E2B\u0E49\u0E2D\u0E07\u0E2A\u0E21\u0E38\u0E14";
        const effectiveGroupCode = matchedGroup?.code || "";
        const effectivePerms = matchedGroup ? matchedGroup.permissions : ["\u0E2B\u0E19\u0E49\u0E32\u0E41\u0E23\u0E01"];
        const effectiveAdminFlg = matchedGroup ? matchedGroup.adminFlg : row.admin_flg === "Y";
        const mappedRole = matchedGroup ? matchedGroup.mappedRole : resolveStaffRoleFromGroup(
          effectiveGroupName,
          effectiveGroupCode,
          effectiveAdminFlg,
          effectivePerms
        );
        staff.push({
          userid,
          username,
          fullName,
          email: String(row.email || "").trim(),
          phone: String(row.phone || "").trim(),
          address: String(row.address || "").trim(),
          avatarUrl: String(row.avatar_url || "").trim(),
          loginHistory: parseJsonArrayField(
            row.login_history
          ),
          editHistory: parseJsonArrayField(row.edit_history),
          lastLogin: String(row.last_change_dt || "").trim(),
          pwd: String(row.pwd || ""),
          suspended: row.suspended_flg === "Y" || Boolean(matchedGroup?.suspended),
          adminFlg: effectiveAdminFlg,
          grp_id: matchedGroup?.grp_id || grpId || 1,
          groupName: effectiveGroupName,
          groupCode: effectiveGroupCode,
          branch: String(row.branch || "\u0E17\u0E38\u0E01\u0E2A\u0E32\u0E02\u0E32").trim(),
          permissions: effectivePerms,
          mappedRole
        });
      }
    }
  } catch {
  }
  return { groups, staff };
}
async function loadStaffProfilesStore() {
  const val = await getConfigValue(PRIVATE_PROFILES_CONFIG_KEY);
  return val && typeof val === "object" && !Array.isArray(val) ? val : {};
}
async function saveStaffProfilesStore(store) {
  await saveConfigValue(PRIVATE_PROFILES_CONFIG_KEY, store);
}
async function loadStoredCredential() {
  const val = await getConfigValue(PRIVATE_AUTH_CONFIG_KEY);
  if (val && typeof val.username === "string" && typeof val.salt === "string" && typeof val.hash === "string" && val.username.trim() && val.salt.trim() && val.hash.trim()) {
    return {
      username: val.username.trim(),
      role: val.role === "librarian" ? "librarian" : "admin",
      salt: val.salt,
      hash: val.hash,
      claimedAt: String(val.claimedAt || (/* @__PURE__ */ new Date()).toISOString())
    };
  }
  return null;
}
function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(input) {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - normalized.length % 4);
  return Buffer.from(normalized + pad, "base64").toString("utf8");
}
function signToken(payload) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto.createHmac("sha256", getCurrentSigningSecret()).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}
function verifyTokenString(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const data = `${header}.${body}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", getCurrentSigningSecret()).update(data).digest()
  );
  if (!timingSafeStringEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    if (!parsed || typeof parsed.sub !== "string" || typeof parsed.exp !== "number" || !parsed.jti) {
      return null;
    }
    if (parsed.role !== "admin" && parsed.role !== "librarian") return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    if (Math.floor(Date.now() / 1e3) >= parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
function verifyAdminBearerToken(req) {
  const auth = req?.headers?.authorization || req?.headers?.Authorization;
  if (!auth || typeof auth !== "string") return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : null;
  if (!token) return null;
  return verifyTokenString(token);
}
function issueSessionToken(params) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const exp = nowSec + TOKEN_TTL_SECONDS;
  const payload = {
    sub: params.username,
    userid: params.userid,
    fullName: params.fullName,
    role: params.role,
    grp_id: params.grp_id,
    groupName: params.groupName,
    groupCode: params.groupCode,
    branch: params.branch,
    permissions: params.permissions,
    jti: crypto.randomBytes(16).toString("hex"),
    iat: nowSec,
    exp
  };
  return { token: signToken(payload), expiresAt: exp * 1e3 };
}
function splitFullName(fullName) {
  const trimmed = String(fullName || "").trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return { firstName: trimmed, lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}
function resolveActionFromRequest(req) {
  const qAction = req?.query?.action;
  if (typeof qAction === "string" && qAction.trim()) {
    return qAction.trim().toLowerCase();
  }
  if (Array.isArray(qAction) && qAction[0]) {
    return String(qAction[0]).trim().toLowerCase();
  }
  const urlPath = String(req?.url || "").split("?")[0];
  const match = urlPath.match(/\/api\/auth\/admin\/([^/]+)\/?$/i);
  return match ? decodeURIComponent(match[1]).trim().toLowerCase() : "";
}
async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, Accept, X-Requested-With"
  );
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      req.body = JSON.parse(req.body);
    } catch {
      req.body = {};
    }
  }
  await ensureSessionSigningSecret();
  const action = resolveActionFromRequest(req);
  const method = String(req.method || "GET").toUpperCase();
  const supabase = getSupabase();
  if (action === "status" && method === "GET") {
    try {
      const envPasscodeConfigured = Boolean(getEnvAdminPasscode());
      const [directory, stored, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        envPasscodeConfigured ? Promise.resolve(null) : loadStoredCredential(),
        loadStaffProfilesStore()
      ]);
      const activeStaffCount = directory.staff.filter((s) => !s.suspended).length;
      const hasSystemUsers = activeStaffCount > 0;
      const session = verifyAdminBearerToken(req);
      const roleGroups = directory.groups.filter((g) => !g.suspended).map((g) => ({
        grp_id: g.grp_id,
        code: g.code,
        name: g.name,
        mappedRole: g.mappedRole,
        permissionsCount: g.permissions.length
      }));
      let userResponse = null;
      if (session) {
        const liveStaff = directory.staff.find(
          (s) => session.userid && s.userid === session.userid || s.username.toLowerCase() === session.sub.toLowerCase()
        );
        const extra = profilesStore[getProfileKey(liveStaff?.username || session.sub)] || {};
        userResponse = {
          userid: liveStaff?.userid ?? session.userid,
          username: liveStaff?.username ?? session.sub,
          fullName: liveStaff?.fullName || session.fullName || session.sub,
          email: liveStaff?.email || "",
          phone: liveStaff?.phone || "",
          address: liveStaff?.address || extra.address || "",
          avatarUrl: liveStaff?.avatarUrl || extra.avatarUrl || "",
          role: liveStaff?.mappedRole || session.role,
          grp_id: liveStaff?.grp_id ?? session.grp_id,
          groupName: liveStaff?.groupName || session.groupName || "",
          groupCode: liveStaff?.groupCode || session.groupCode || "",
          branch: liveStaff?.branch || session.branch || "",
          permissions: liveStaff ? liveStaff.permissions : session.permissions || ALL_CANONICAL_MENU_LABELS
        };
      }
      return res.json({
        success: true,
        envPasscodeConfigured,
        hasSystemUsers,
        claimed: envPasscodeConfigured || hasSystemUsers || Boolean(stored),
        authenticated: Boolean(session),
        roleGroups,
        user: userResponse
      });
    } catch {
      return res.status(500).json({ success: false, error: "Failed to inspect admin auth status" });
    }
  }
  if (action === "claim" && method === "POST") {
    if (getEnvAdminPasscode()) {
      return res.status(409).json({
        success: false,
        error: "\u0E23\u0E30\u0E1A\u0E1A\u0E16\u0E39\u0E01\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C (ADMIN_PASSCODE) \u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E42\u0E14\u0E22\u0E15\u0E23\u0E07"
      });
    }
    if (claimInProgress) {
      return res.status(409).json({
        success: false,
        error: "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E14\u0E33\u0E40\u0E19\u0E34\u0E19\u0E01\u0E32\u0E23\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E2D\u0E22\u0E39\u0E48 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E2D\u0E2A\u0E31\u0E01\u0E04\u0E23\u0E39\u0E48"
      });
    }
    claimInProgress = true;
    try {
      const [directory, existing] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential()
      ]);
      if (existing || directory.staff.some((s) => !s.suspended)) {
        return res.status(409).json({
          success: false,
          error: "\u0E21\u0E35\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E23\u0E30\u0E1A\u0E1A\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E14\u0E49\u0E27\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E30\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13"
        });
      }
      const rawUsername = String(req.body?.username || "").trim();
      const rawPassword = String(req.body?.password || "");
      if (!rawUsername || rawUsername.length < 3 || rawUsername.length > 64) {
        return res.status(400).json({
          success: false,
          error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E30\u0E1A\u0E38\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E04\u0E27\u0E32\u0E21\u0E22\u0E32\u0E27 3\u201364 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23"
        });
      }
      if (!/^[a-zA-Z0-9._@-]+$/.test(rawUsername)) {
        return res.status(400).json({
          success: false,
          error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E43\u0E0A\u0E49\u0E44\u0E14\u0E49\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23\u0E20\u0E32\u0E29\u0E32\u0E2D\u0E31\u0E07\u0E01\u0E24\u0E29 \u0E15\u0E31\u0E27\u0E40\u0E25\u0E02 \u0E41\u0E25\u0E30 . _ @ - \u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19"
        });
      }
      if (rawPassword.length < MIN_CLAIM_PASSWORD_LENGTH || rawPassword.length > 128) {
        return res.status(400).json({
          success: false,
          error: `\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 ${MIN_CLAIM_PASSWORD_LENGTH} \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23`
        });
      }
      const { salt, hash } = hashPasswordScrypt(rawPassword);
      const cred = {
        username: rawUsername,
        role: "admin",
        salt,
        hash,
        claimedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await saveConfigValue(PRIVATE_AUTH_CONFIG_KEY, cred);
      const { token, expiresAt } = issueSessionToken({
        username: cred.username,
        fullName: cred.username,
        role: cred.role,
        groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Super Administrator)",
        permissions: ALL_CANONICAL_MENU_LABELS
      });
      return res.status(201).json({
        success: true,
        token,
        expiresAt,
        user: {
          username: cred.username,
          fullName: cred.username,
          role: cred.role,
          groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Super Administrator)",
          permissions: ALL_CANONICAL_MENU_LABELS
        }
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E44\u0E14\u0E49 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07"
      });
    } finally {
      claimInProgress = false;
    }
  }
  if (action === "login" && method === "POST") {
    try {
      const rawUsername = String(req.body?.username || "").trim();
      const rawPassword = String(req.body?.password || "");
      if (!rawUsername || !rawPassword) {
        return res.status(400).json({
          success: false,
          error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E41\u0E25\u0E30\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E43\u0E2B\u0E49\u0E04\u0E23\u0E1A\u0E16\u0E49\u0E27\u0E19"
        });
      }
      const envPasscode = getEnvAdminPasscode();
      const [directory, storedClaimed, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential(),
        loadStaffProfilesStore()
      ]);
      const matchedStaff = directory.staff.find(
        (u) => u.username.toLowerCase() === rawUsername.toLowerCase()
      );
      if (matchedStaff) {
        if (matchedStaff.suspended) {
          return res.status(403).json({
            success: false,
            error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E2B\u0E23\u0E37\u0E2D\u0E01\u0E25\u0E38\u0E48\u0E21\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E23\u0E30\u0E07\u0E31\u0E1A\u0E01\u0E32\u0E23\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E0A\u0E31\u0E48\u0E27\u0E04\u0E23\u0E32\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A"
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
        if (!authenticated && storedClaimed && timingSafeStringEqual(rawUsername.toLowerCase(), storedClaimed.username.toLowerCase()) && verifyScryptPassword(rawPassword, storedClaimed.salt, storedClaimed.hash)) {
          authenticated = true;
        }
        if (!authenticated) {
          return res.status(401).json({
            success: false,
            error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07"
          });
        }
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        try {
          if (shouldUpgradeHash) {
            const { error: upgradeErr } = await supabase.from("staff").update({
              pwd: hashPasswordScryptString(rawPassword),
              last_change_dt: nowIso
            }).eq("userid", matchedStaff.userid);
            if (upgradeErr) {
              await supabase.from("staff").update({ last_change_dt: nowIso }).eq("userid", matchedStaff.userid);
            }
          } else {
            await supabase.from("staff").update({ last_change_dt: nowIso }).eq("userid", matchedStaff.userid);
          }
        } catch {
        }
        const pKey = getProfileKey(matchedStaff.username);
        const existingExtra = profilesStore[pKey] || {};
        const prevLoginHistory = matchedStaff.loginHistory.length > 0 ? matchedStaff.loginHistory : Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : [];
        const nextLoginHistory = [
          {
            id: `login_${Date.now()}`,
            at: nowIso,
            detail: `\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E2B\u0E25\u0E31\u0E07\u0E1A\u0E49\u0E32\u0E19 (${matchedStaff.groupName})`
          },
          ...prevLoginHistory
        ].slice(0, 30);
        await Promise.allSettled([
          updateStaffExtendedColumns(matchedStaff.userid, {
            login_history: nextLoginHistory
          }),
          saveStaffProfilesStore({
            ...profilesStore,
            [pKey]: {
              ...existingExtra,
              avatarUrl: matchedStaff.avatarUrl || existingExtra.avatarUrl || "",
              address: matchedStaff.address || existingExtra.address || "",
              loginHistory: nextLoginHistory
            }
          })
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
          permissions: matchedStaff.permissions
        });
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
            address: matchedStaff.address || existingExtra.address || "",
            avatarUrl: matchedStaff.avatarUrl || existingExtra.avatarUrl || "",
            role: matchedStaff.mappedRole,
            grp_id: matchedStaff.grp_id,
            groupName: matchedStaff.groupName,
            groupCode: matchedStaff.groupCode,
            branch: matchedStaff.branch,
            permissions: matchedStaff.permissions
          }
        });
      }
      if (envPasscode && timingSafeStringEqual(rawPassword, envPasscode)) {
        const pKey = getProfileKey(rawUsername);
        const existingExtra = profilesStore[pKey] || {};
        const { token, expiresAt } = issueSessionToken({
          username: rawUsername,
          fullName: rawUsername,
          role: "admin",
          groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Server Passcode)",
          permissions: ALL_CANONICAL_MENU_LABELS
        });
        return res.json({
          success: true,
          token,
          expiresAt,
          user: {
            username: rawUsername,
            fullName: rawUsername,
            avatarUrl: existingExtra.avatarUrl || "",
            address: existingExtra.address || "",
            role: "admin",
            groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Server Passcode)",
            permissions: ALL_CANONICAL_MENU_LABELS
          }
        });
      }
      if (storedClaimed && timingSafeStringEqual(rawUsername.toLowerCase(), storedClaimed.username.toLowerCase()) && verifyScryptPassword(rawPassword, storedClaimed.salt, storedClaimed.hash)) {
        const pKey = getProfileKey(storedClaimed.username);
        const existingExtra = profilesStore[pKey] || {};
        const { token, expiresAt } = issueSessionToken({
          username: storedClaimed.username,
          fullName: storedClaimed.username,
          role: storedClaimed.role,
          groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Super Administrator)",
          permissions: ALL_CANONICAL_MENU_LABELS
        });
        return res.json({
          success: true,
          token,
          expiresAt,
          user: {
            username: storedClaimed.username,
            fullName: storedClaimed.username,
            avatarUrl: existingExtra.avatarUrl || "",
            address: existingExtra.address || "",
            role: storedClaimed.role,
            groupName: "\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A (Super Administrator)",
            permissions: ALL_CANONICAL_MENU_LABELS
          }
        });
      }
      if (!envPasscode && directory.staff.length === 0 && !storedClaimed) {
        return res.status(403).json({
          success: false,
          needsSetup: true,
          error: "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E04\u0E23\u0E31\u0E49\u0E07\u0E41\u0E23\u0E01 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E01\u0E48\u0E2D\u0E19\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A"
        });
      }
      return res.status(401).json({
        success: false,
        error: "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07"
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: "\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14\u0E43\u0E19\u0E01\u0E32\u0E23\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E23\u0E30\u0E1A\u0E1A"
      });
    }
  }
  if (action === "profile" && method === "GET") {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E14\u0E39\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27" });
    }
    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore()
      ]);
      const matchedStaff = directory.staff.find(
        (s) => session.userid && s.userid === session.userid || s.username.toLowerCase() === session.sub.toLowerCase()
      );
      const effectiveUsername = matchedStaff?.username || session.sub;
      const extra = profilesStore[getProfileKey(effectiveUsername)] || {};
      const resolvedEditHistory = matchedStaff && matchedStaff.editHistory.length > 0 ? matchedStaff.editHistory : Array.isArray(extra.editHistory) ? extra.editHistory : [];
      const resolvedLoginHistory = matchedStaff && matchedStaff.loginHistory.length > 0 ? matchedStaff.loginHistory : Array.isArray(extra.loginHistory) ? extra.loginHistory : [];
      return res.json({
        success: true,
        profile: {
          userid: matchedStaff?.userid ?? session.userid ?? 0,
          username: effectiveUsername,
          fullName: matchedStaff?.fullName || session.fullName || effectiveUsername,
          email: matchedStaff?.email || "",
          phone: matchedStaff?.phone || "",
          address: matchedStaff?.address || extra.address || "",
          avatarUrl: matchedStaff?.avatarUrl || extra.avatarUrl || "",
          role: matchedStaff?.mappedRole || session.role,
          grp_id: matchedStaff?.grp_id ?? session.grp_id,
          groupName: matchedStaff?.groupName || session.groupName || "",
          groupCode: matchedStaff?.groupCode || session.groupCode || "",
          branch: matchedStaff?.branch || session.branch || "\u0E17\u0E38\u0E01\u0E2A\u0E32\u0E02\u0E32",
          status: matchedStaff?.suspended ? "\u0E23\u0E30\u0E07\u0E31\u0E1A\u0E0A\u0E31\u0E48\u0E27\u0E04\u0E23\u0E32\u0E27" : "\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E1B\u0E01\u0E15\u0E34",
          suspended: Boolean(matchedStaff?.suspended),
          lastLogin: matchedStaff?.lastLogin || "",
          permissions: matchedStaff ? matchedStaff.permissions : session.permissions || ALL_CANONICAL_MENU_LABELS,
          editHistory: resolvedEditHistory,
          loginHistory: resolvedLoginHistory
        }
      });
    } catch {
      return res.status(500).json({ success: false, error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E42\u0E2B\u0E25\u0E14\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E1B\u0E23\u0E44\u0E1F\u0E25\u0E4C\u0E44\u0E14\u0E49" });
    }
  }
  if (action === "profile" && method === "PUT") {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E41\u0E01\u0E49\u0E44\u0E02\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27" });
    }
    const fullName = String(req.body?.fullName ?? "").trim();
    const phone = String(req.body?.phone ?? "").trim();
    const email = String(req.body?.email ?? "").trim();
    const address = String(req.body?.address ?? "").trim();
    const avatarCheck = validateAvatarInput(req.body?.avatarUrl);
    if (!fullName || fullName.length > 120) {
      return res.status(400).json({
        success: false,
        error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E30\u0E1A\u0E38\u0E0A\u0E37\u0E48\u0E2D-\u0E19\u0E32\u0E21\u0E2A\u0E01\u0E38\u0E25\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19 (1\u2013120 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23)"
      });
    }
    if (phone.length > 40) {
      return res.status(400).json({ success: false, error: "\u0E40\u0E1A\u0E2D\u0E23\u0E4C\u0E42\u0E17\u0E23\u0E28\u0E31\u0E1E\u0E17\u0E4C\u0E22\u0E32\u0E27\u0E40\u0E01\u0E34\u0E19\u0E01\u0E33\u0E2B\u0E19\u0E14" });
    }
    if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return res.status(400).json({ success: false, error: "\u0E23\u0E39\u0E1B\u0E41\u0E1A\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
    }
    if (address.length > 500) {
      return res.status(400).json({ success: false, error: "\u0E17\u0E35\u0E48\u0E2D\u0E22\u0E39\u0E48\u0E15\u0E49\u0E2D\u0E07\u0E44\u0E21\u0E48\u0E40\u0E01\u0E34\u0E19 500 \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23" });
    }
    if (!avatarCheck.valid) {
      return res.status(400).json({ success: false, error: avatarCheck.error });
    }
    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore()
      ]);
      const matchedStaff = directory.staff.find(
        (s) => session.userid && s.userid === session.userid || s.username.toLowerCase() === session.sub.toLowerCase()
      );
      const effectiveUsername = matchedStaff?.username || session.sub;
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const { firstName, lastName } = splitFullName(fullName);
      const changedFields = [];
      if (matchedStaff && matchedStaff.fullName !== fullName) changedFields.push("\u0E0A\u0E37\u0E48\u0E2D-\u0E19\u0E32\u0E21\u0E2A\u0E01\u0E38\u0E25");
      if (matchedStaff && matchedStaff.phone !== phone) changedFields.push("\u0E40\u0E1A\u0E2D\u0E23\u0E4C\u0E42\u0E17\u0E23");
      if (matchedStaff && matchedStaff.email !== email) changedFields.push("\u0E2D\u0E35\u0E40\u0E21\u0E25");
      const pKey = getProfileKey(effectiveUsername);
      const existingExtra = profilesStore[pKey] || {};
      const prevAddress = matchedStaff?.address || existingExtra.address || "";
      const prevAvatarUrl = matchedStaff?.avatarUrl || existingExtra.avatarUrl || "";
      if (prevAddress !== address) changedFields.push("\u0E17\u0E35\u0E48\u0E2D\u0E22\u0E39\u0E48");
      if (prevAvatarUrl !== avatarCheck.value) changedFields.push("\u0E23\u0E39\u0E1B\u0E1B\u0E23\u0E30\u0E08\u0E33\u0E15\u0E31\u0E27");
      const prevEditHistory = matchedStaff && matchedStaff.editHistory.length > 0 ? matchedStaff.editHistory : Array.isArray(existingExtra.editHistory) ? existingExtra.editHistory : [];
      const prevLoginHistory = matchedStaff && matchedStaff.loginHistory.length > 0 ? matchedStaff.loginHistory : Array.isArray(existingExtra.loginHistory) ? existingExtra.loginHistory : [];
      const nextEditHistory = [
        {
          id: `edit_${Date.now()}`,
          at: nowIso,
          action: "\u0E41\u0E01\u0E49\u0E44\u0E02\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27",
          summary: changedFields.length > 0 ? `\u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15 ${changedFields.join(", ")}` : "\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E1B\u0E23\u0E44\u0E1F\u0E25\u0E4C\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27"
        },
        ...prevEditHistory
      ].slice(0, 50);
      if (matchedStaff) {
        const { error: updateErr } = await supabase.from("staff").update({
          first_name: firstName,
          last_name: lastName,
          email,
          phone,
          last_change_dt: nowIso
        }).eq("userid", matchedStaff.userid);
        if (updateErr) {
          return res.status(500).json({
            success: false,
            error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E25\u0E07\u0E15\u0E32\u0E23\u0E32\u0E07\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E23\u0E30\u0E1A\u0E1A (staff) \u0E44\u0E14\u0E49"
          });
        }
        await updateStaffExtendedColumns(matchedStaff.userid, {
          avatar_url: avatarCheck.value,
          address,
          edit_history: nextEditHistory,
          login_history: prevLoginHistory
        });
      }
      try {
        const existingUsers = await getConfigValue("system_users");
        if (Array.isArray(existingUsers)) {
          const nextUsers = existingUsers.map((u) => {
            if (String(u?.username || "").trim().toLowerCase() === effectiveUsername.toLowerCase() || matchedStaff && Number(u?.userid) === matchedStaff.userid) {
              return {
                ...u,
                fullName,
                email,
                phone,
                address,
                avatarUrl: avatarCheck.value
              };
            }
            return u;
          });
          await saveConfigValue("system_users", nextUsers);
        }
      } catch {
      }
      const nextProfileExtra = {
        ...existingExtra,
        avatarUrl: avatarCheck.value,
        address,
        editHistory: nextEditHistory,
        loginHistory: prevLoginHistory
      };
      await saveStaffProfilesStore({
        ...profilesStore,
        [pKey]: nextProfileExtra
      });
      const effectivePerms = matchedStaff ? matchedStaff.permissions : session.permissions || ALL_CANONICAL_MENU_LABELS;
      const { token, expiresAt } = issueSessionToken({
        userid: matchedStaff?.userid ?? session.userid,
        username: effectiveUsername,
        fullName,
        role: matchedStaff?.mappedRole || session.role,
        grp_id: matchedStaff?.grp_id ?? session.grp_id,
        groupName: matchedStaff?.groupName || session.groupName || "",
        groupCode: matchedStaff?.groupCode || session.groupCode || "",
        branch: matchedStaff?.branch || session.branch || "\u0E17\u0E38\u0E01\u0E2A\u0E32\u0E02\u0E32",
        permissions: effectivePerms
      });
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
          groupName: matchedStaff?.groupName || session.groupName || "",
          groupCode: matchedStaff?.groupCode || session.groupCode || "",
          branch: matchedStaff?.branch || session.branch || "\u0E17\u0E38\u0E01\u0E2A\u0E32\u0E02\u0E32",
          status: matchedStaff?.suspended ? "\u0E23\u0E30\u0E07\u0E31\u0E1A\u0E0A\u0E31\u0E48\u0E27\u0E04\u0E23\u0E32\u0E27" : "\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E1B\u0E01\u0E15\u0E34",
          suspended: Boolean(matchedStaff?.suspended),
          lastLogin: nowIso,
          permissions: effectivePerms,
          editHistory: nextEditHistory,
          loginHistory: prevLoginHistory
        }
      });
    } catch {
      return res.status(500).json({
        success: false,
        error: "\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14\u0E43\u0E19\u0E01\u0E32\u0E23\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27"
      });
    }
  }
  if (action === "change-password" && method === "POST") {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19" });
    }
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    if (!currentPassword) {
      return res.status(400).json({ success: false, error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E23\u0E2D\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19" });
    }
    if (newPassword.length < MIN_STAFF_PASSWORD_LENGTH || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        error: `\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E43\u0E2B\u0E21\u0E48\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 ${MIN_STAFF_PASSWORD_LENGTH} \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23`
      });
    }
    try {
      const [directory, storedClaimed, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStoredCredential(),
        loadStaffProfilesStore()
      ]);
      const matchedStaff = directory.staff.find(
        (s) => session.userid && s.userid === session.userid || s.username.toLowerCase() === session.sub.toLowerCase()
      );
      if (!matchedStaff) {
        if (storedClaimed && timingSafeStringEqual(session.sub.toLowerCase(), storedClaimed.username.toLowerCase())) {
          if (!verifyScryptPassword(currentPassword, storedClaimed.salt, storedClaimed.hash)) {
            return res.status(401).json({ success: false, error: "\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07" });
          }
          const { salt, hash } = hashPasswordScrypt(newPassword);
          await saveConfigValue(PRIVATE_AUTH_CONFIG_KEY, { ...storedClaimed, salt, hash });
          return res.json({ success: true });
        }
        return res.status(400).json({
          success: false,
          error: "\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E19\u0E35\u0E49\u0E43\u0E0A\u0E49\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E08\u0E32\u0E01\u0E40\u0E0B\u0E34\u0E23\u0E4C\u0E1F\u0E40\u0E27\u0E2D\u0E23\u0E4C (ADMIN_PASSCODE) \u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E08\u0E32\u0E01\u0E2B\u0E19\u0E49\u0E32\u0E19\u0E35\u0E49\u0E44\u0E14\u0E49"
        });
      }
      const envPasscode = getEnvAdminPasscode();
      const verified = verifyStoredStaffPassword(currentPassword, matchedStaff.pwd).valid || Boolean(envPasscode && timingSafeStringEqual(currentPassword, envPasscode));
      if (!verified) {
        return res.status(401).json({
          success: false,
          error: "\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07"
        });
      }
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const hashedPwd = hashPasswordScryptString(newPassword);
      const { error } = await supabase.from("staff").update({ pwd: hashedPwd, last_change_dt: nowIso }).eq("userid", matchedStaff.userid);
      if (error) {
        const isTooLong = error.code === "22001" || String(error.message || "").toLowerCase().includes("too long");
        return res.status(500).json({
          success: false,
          error: isTooLong ? "\u0E04\u0E2D\u0E25\u0E31\u0E21\u0E19\u0E4C pwd \u0E43\u0E19\u0E15\u0E32\u0E23\u0E32\u0E07 staff \u0E2A\u0E31\u0E49\u0E19\u0E40\u0E01\u0E34\u0E19\u0E44\u0E1B \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E31\u0E19\u0E04\u0E33\u0E2A\u0E31\u0E48\u0E07 SQL: ALTER TABLE public.staff ALTER COLUMN pwd TYPE TEXT;" : "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E43\u0E2B\u0E21\u0E48\u0E25\u0E07\u0E10\u0E32\u0E19\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E44\u0E14\u0E49"
        });
      }
      const pKey = getProfileKey(matchedStaff.username);
      const existingExtra = profilesStore[pKey] || {};
      const prevEditHistory = matchedStaff.editHistory.length > 0 ? matchedStaff.editHistory : Array.isArray(existingExtra.editHistory) ? existingExtra.editHistory : [];
      const nextEditHistory = [
        {
          id: `pwd_${Date.now()}`,
          at: nowIso,
          action: "\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19",
          summary: "\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E14\u0E49\u0E27\u0E22\u0E15\u0E19\u0E40\u0E2D\u0E07 (\u0E40\u0E02\u0E49\u0E32\u0E23\u0E2B\u0E31\u0E2A scrypt)"
        },
        ...prevEditHistory
      ].slice(0, 50);
      await updateStaffExtendedColumns(matchedStaff.userid, {
        edit_history: nextEditHistory
      });
      await saveStaffProfilesStore({
        ...profilesStore,
        [pKey]: { ...existingExtra, editHistory: nextEditHistory }
      });
      return res.json({ success: true, editHistory: nextEditHistory });
    } catch {
      return res.status(500).json({
        success: false,
        error: "\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14\u0E43\u0E19\u0E01\u0E32\u0E23\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19"
      });
    }
  }
  if (action === "staff-profiles" && method === "GET") {
    const session = verifyAdminBearerToken(req);
    if (!session) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }
    try {
      const [directory, profilesStore] = await Promise.all([
        loadStaffDirectoryFromDb(),
        loadStaffProfilesStore()
      ]);
      const safeMap = {};
      for (const [k, v] of Object.entries(profilesStore)) {
        safeMap[k] = {
          avatarUrl: v?.avatarUrl || "",
          address: v?.address || ""
        };
      }
      for (const s of directory.staff) {
        const key = getProfileKey(s.username);
        const existing = safeMap[key] || {};
        safeMap[key] = {
          avatarUrl: s.avatarUrl || existing.avatarUrl || "",
          address: s.address || existing.address || ""
        };
      }
      return res.json({ success: true, profiles: safeMap });
    } catch {
      return res.status(500).json({ success: false, error: "Failed to load staff profiles" });
    }
  }
  if (action === "staff-password" && method === "POST") {
    const session = verifyAdminBearerToken(req);
    if (!session || session.role !== "admin") {
      return res.status(403).json({
        success: false,
        error: "\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E23\u0E30\u0E1A\u0E1A\u0E41\u0E25\u0E30\u0E1A\u0E23\u0E23\u0E13\u0E32\u0E23\u0E31\u0E01\u0E29\u0E4C\u0E17\u0E35\u0E48\u0E21\u0E35\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19\u0E08\u0E36\u0E07\u0E08\u0E30\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E23\u0E30\u0E1A\u0E1A\u0E44\u0E14\u0E49"
      });
    }
    const userid = Number(req.body?.userid || 0);
    const username = String(req.body?.username || "").trim();
    const newPassword = String(req.body?.newPassword || "");
    if (!userid && !username) {
      return res.status(400).json({
        success: false,
        error: "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E30\u0E1A\u0E38\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E17\u0E35\u0E48\u0E15\u0E49\u0E2D\u0E07\u0E01\u0E32\u0E23\u0E15\u0E31\u0E49\u0E07\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19"
      });
    }
    if (newPassword.length < MIN_STAFF_PASSWORD_LENGTH || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        error: `\u0E01\u0E23\u0E38\u0E13\u0E32\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E19\u0E49\u0E2D\u0E22 ${MIN_STAFF_PASSWORD_LENGTH} \u0E15\u0E31\u0E27\u0E2D\u0E31\u0E01\u0E29\u0E23`
      });
    }
    try {
      const hashedPwd = hashPasswordScryptString(newPassword);
      let query = supabase.from("staff").update({ pwd: hashedPwd, last_change_dt: (/* @__PURE__ */ new Date()).toISOString() });
      if (userid > 0) {
        query = query.eq("userid", userid);
      } else {
        query = query.ilike("username", username);
      }
      const { error } = await query;
      if (error) {
        const isTooLong = error.code === "22001" || String(error.message || "").toLowerCase().includes("too long");
        return res.status(500).json({
          success: false,
          error: isTooLong ? "\u0E04\u0E2D\u0E25\u0E31\u0E21\u0E19\u0E4C pwd \u0E43\u0E19\u0E15\u0E32\u0E23\u0E32\u0E07 staff \u0E2A\u0E31\u0E49\u0E19\u0E40\u0E01\u0E34\u0E19\u0E44\u0E1B \u0E01\u0E23\u0E38\u0E13\u0E32\u0E23\u0E31\u0E19\u0E04\u0E33\u0E2A\u0E31\u0E48\u0E07 SQL: ALTER TABLE public.staff ALTER COLUMN pwd TYPE TEXT;" : "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E17\u0E35\u0E48\u0E40\u0E02\u0E49\u0E32\u0E23\u0E2B\u0E31\u0E2A\u0E25\u0E07\u0E10\u0E32\u0E19\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E44\u0E14\u0E49"
        });
      }
      return res.json({ success: true });
    } catch {
      return res.status(500).json({
        success: false,
        error: "\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14\u0E43\u0E19\u0E01\u0E32\u0E23\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E23\u0E2B\u0E31\u0E2A\u0E1C\u0E48\u0E32\u0E19\u0E1C\u0E39\u0E49\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E23\u0E30\u0E1A\u0E1A"
      });
    }
  }
  if (action === "logout" && method === "POST") {
    const session = verifyAdminBearerToken(req);
    if (session?.jti) {
      revokedTokenIds.add(session.jti);
    }
    return res.json({ success: true });
  }
  return res.status(404).json({ success: false, error: "Auth endpoint not found" });
}
export {
  config,
  handler as default
};

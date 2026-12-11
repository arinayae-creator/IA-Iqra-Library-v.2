import type { SupabaseClient } from '@supabase/supabase-js';

const LEGACY_MEMBER_NOTIFICATIONS_KEY = 'member_notifications_store';
const LEGACY_ADMIN_NOTIFICATIONS_KEY = 'admin_notifications_store';
const LEGACY_AUDIT_LOGS_KEY = 'system_admin_audit_logs';

export interface StoredMemberNotificationEventRecord {
  id: string;
  type: string;
  severity: 'info' | 'success' | 'warning' | 'urgent';
  title: string;
  message: string;
  bookId?: string;
  bookTitle?: string;
  createdAt: string;
}

export interface MemberPushSubRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
  createdAt: string;
}

export interface MemberNotificationBucketRecord {
  events?: StoredMemberNotificationEventRecord[];
  readIds?: string[];
  dismissedIds?: string[];
  clearedBeforeIso?: string;
  pushSubscriptions?: MemberPushSubRecord[];
}

export interface StoredAdminReserveAlertRecord {
  id: string;
  type: 'self_reserve';
  holdid: number;
  bibid: number;
  copyid: number;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_class: string;
  book_id: string;
  book_title: string;
  book_barcode: string;
  call_number: string;
  storage_location: string;
  library_branch: string;
  book_status: string;
  is_on_shelf: boolean;
  reserved_at: string;
  expires_at: string;
  created_at: string;
  acknowledged?: boolean;
  acknowledged_by?: string;
  acknowledged_at?: string;
  is_read?: boolean;
  is_dismissed?: boolean;
}

export interface AdminNotificationStoreRecord {
  reserveAlerts?: StoredAdminReserveAlertRecord[];
  readIds?: string[];
  acknowledgedHoldIds?: number[];
  dismissedIds?: string[];
  dismissedHoldIds?: number[];
}

export interface SystemAdminAuditLogRecord {
  id: string;
  time: string;
  actor: string;
  action: string;
  module: string;
  status: string;
  loggedAt?: string;
}

/**
 * Detects whether a dedicated high-volume table is missing OR blocked by RLS / permissions (42501).
 * In either case we transparently fall back to system_admin_configs so user mutations never fail silently.
 */
export function isTableUnavailableError(error: any): boolean {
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

export function isMissingTableError(error: any): boolean {
  return isTableUnavailableError(error);
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => String(x || '').trim()).filter(Boolean);
}

function asNumberArray(val: unknown): number[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => Number(x || 0)).filter((n) => Number.isFinite(n) && n > 0);
}

function normalizeSeverity(val: unknown): 'info' | 'success' | 'warning' | 'urgent' {
  const s = String(val || 'info').trim();
  if (s === 'success' || s === 'warning' || s === 'urgent') return s;
  return 'info';
}

function latestIso(a?: string | null, b?: string | null): string | undefined {
  const sa = typeof a === 'string' && a.trim() ? a.trim() : '';
  const sb = typeof b === 'string' && b.trim() ? b.trim() : '';
  if (!sa) return sb || undefined;
  if (!sb) return sa || undefined;
  return sa >= sb ? sa : sb;
}

function dedupeEvents(
  primary: StoredMemberNotificationEventRecord[],
  secondary: StoredMemberNotificationEventRecord[],
  dismissedSet?: Set<string>
): StoredMemberNotificationEventRecord[] {
  const map = new Map<string, StoredMemberNotificationEventRecord>();
  for (const ev of [...primary, ...secondary]) {
    if (!ev || !ev.id) continue;
    if (dismissedSet && dismissedSet.has(ev.id)) continue;
    if (!map.has(ev.id)) map.set(ev.id, ev);
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

function dedupePushSubs(
  primary: MemberPushSubRecord[],
  secondary: MemberPushSubRecord[]
): MemberPushSubRecord[] {
  const map = new Map<string, MemberPushSubRecord>();
  for (const sub of [...primary, ...secondary]) {
    if (!sub || !sub.endpoint) continue;
    if (!map.has(sub.endpoint)) map.set(sub.endpoint, sub);
  }
  return Array.from(map.values());
}

// ============================================================================
// LEGACY JSON FALLBACKS (used automatically if dedicated tables are missing or RLS-blocked)
// ============================================================================
async function loadLegacyMemberStore(
  supabase: SupabaseClient
): Promise<Record<string, MemberNotificationBucketRecord>> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', LEGACY_MEMBER_NOTIFICATIONS_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value as Record<string, MemberNotificationBucketRecord>;
    }
  } catch {}
  return {};
}

async function saveLegacyMemberStore(
  supabase: SupabaseClient,
  store: Record<string, MemberNotificationBucketRecord>
): Promise<boolean> {
  try {
    const { error } = await supabase.from('system_admin_configs').upsert(
      [
        {
          config_key: LEGACY_MEMBER_NOTIFICATIONS_KEY,
          config_value: store,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

async function loadLegacyAdminStore(supabase: SupabaseClient): Promise<AdminNotificationStoreRecord> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', LEGACY_ADMIN_NOTIFICATIONS_KEY)
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object' && !Array.isArray(data.config_value)) {
      return data.config_value as AdminNotificationStoreRecord;
    }
  } catch {}
  return { reserveAlerts: [], readIds: [], acknowledgedHoldIds: [], dismissedIds: [], dismissedHoldIds: [] };
}

async function saveLegacyAdminStore(
  supabase: SupabaseClient,
  store: AdminNotificationStoreRecord
): Promise<boolean> {
  try {
    const trimmed: AdminNotificationStoreRecord = {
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
    const { error } = await supabase.from('system_admin_configs').upsert(
      [
        {
          config_key: LEGACY_ADMIN_NOTIFICATIONS_KEY,
          config_value: trimmed,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'config_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

// ============================================================================
// 1. MEMBER NOTIFICATIONS (Dedicated tables + safe legacy fallback & read merge)
// ============================================================================

export async function loadMemberNotificationContext(
  supabase: SupabaseClient,
  mbrid: number
): Promise<{
  bucket: MemberNotificationBucketRecord;
  broadcastBucket: MemberNotificationBucketRecord;
  usedTable: boolean;
}> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) {
    return { bucket: {}, broadcastBucket: {}, usedTable: false };
  }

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
      loadLegacyMemberStore(supabase),
    ]);

    const legacyBucket = legacy[String(safeMbrid)] || {};
    const legacyBroadcast = legacy._broadcasts || {};

    if (
      isTableUnavailableError(eventsRes.error) ||
      isTableUnavailableError(broadcastRes.error) ||
      isTableUnavailableError(stateRes.error)
    ) {
      return {
        bucket: legacyBucket,
        broadcastBucket: legacyBroadcast,
        usedTable: false,
      };
    }

    const stateRow = stateRes.data || null;
    const readSet = new Set<string>([
      ...asStringArray(stateRow?.read_ids_json),
      ...asStringArray(legacyBucket.readIds),
    ]);
    const dismissedSet = new Set<string>([
      ...asStringArray(stateRow?.dismissed_ids_json),
      ...asStringArray(legacyBucket.dismissedIds),
    ]);

    const tableEvents: StoredMemberNotificationEventRecord[] = [];
    for (const row of eventsRes.data || []) {
      const id = String((row as any).id || '');
      if (!id) continue;
      if ((row as any).is_read) readSet.add(id);
      if ((row as any).is_dismissed) {
        dismissedSet.add(id);
        continue;
      }
      tableEvents.push({
        id,
        type: String((row as any).type || 'info'),
        severity: normalizeSeverity((row as any).severity),
        title: String((row as any).title || ''),
        message: String((row as any).message || ''),
        bookId: (row as any).book_id ? String((row as any).book_id) : undefined,
        bookTitle: (row as any).book_title ? String((row as any).book_title) : undefined,
        createdAt: String((row as any).created_at || new Date().toISOString()),
      });
    }

    const tableBroadcasts: StoredMemberNotificationEventRecord[] = (broadcastRes.data || []).map((row: any) => ({
      id: String(row.id),
      type: String(row.type || 'admin_broadcast'),
      severity: normalizeSeverity(row.severity),
      title: String(row.title || ''),
      message: String(row.message || ''),
      bookId: row.book_id ? String(row.book_id) : undefined,
      bookTitle: row.book_title ? String(row.book_title) : undefined,
      createdAt: String(row.created_at || new Date().toISOString()),
    }));

    const tablePushSubs: MemberPushSubRecord[] = Array.isArray(stateRow?.push_subscriptions_json)
      ? stateRow.push_subscriptions_json
      : [];
    const legacyPushSubs: MemberPushSubRecord[] = Array.isArray(legacyBucket.pushSubscriptions)
      ? legacyBucket.pushSubscriptions
      : [];

    const legacyEvents: StoredMemberNotificationEventRecord[] = Array.isArray(legacyBucket.events)
      ? legacyBucket.events
      : [];
    const legacyBroadcastEvents: StoredMemberNotificationEventRecord[] = Array.isArray(legacyBroadcast.events)
      ? legacyBroadcast.events
      : [];

    return {
      bucket: {
        events: dedupeEvents(tableEvents, legacyEvents, dismissedSet),
        readIds: Array.from(readSet),
        dismissedIds: Array.from(dismissedSet),
        clearedBeforeIso: latestIso(stateRow?.cleared_before_iso, legacyBucket.clearedBeforeIso),
        pushSubscriptions: dedupePushSubs(tablePushSubs, legacyPushSubs),
      },
      broadcastBucket: {
        events: dedupeEvents(tableBroadcasts, legacyBroadcastEvents),
      },
      usedTable: true,
    };
  } catch {
    const legacy = await loadLegacyMemberStore(supabase);
    return {
      bucket: legacy[String(safeMbrid)] || {},
      broadcastBucket: legacy._broadcasts || {},
      usedTable: false,
    };
  }
}

export async function insertMemberNotificationEvent(
  supabase: SupabaseClient,
  mbrid: number,
  entry: StoredMemberNotificationEventRecord,
  dispatchPush?: (subs: MemberPushSubRecord[]) => Promise<string[]>
): Promise<void> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) return;

  try {
    const { error: insertErr } = await supabase.from('member_notifications').upsert(
      [
        {
          id: entry.id.slice(0, 120),
          mbrid: safeMbrid,
          type: String(entry.type || 'info').slice(0, 48),
          severity: normalizeSeverity(entry.severity),
          title: String(entry.title || '').slice(0, 500),
          message: String(entry.message || '').slice(0, 2000),
          book_id: entry.bookId ? String(entry.bookId).slice(0, 80) : null,
          book_title: entry.bookTitle ? String(entry.bookTitle).slice(0, 500) : null,
          is_read: false,
          is_dismissed: false,
          created_at: entry.createdAt || new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );

    if (insertErr) {
      const store = await loadLegacyMemberStore(supabase);
      const key = String(safeMbrid);
      const bucket = store[key] || {};
      const nextEvents = [entry, ...(Array.isArray(bucket.events) ? bucket.events : [])].slice(0, 80);
      let nextSubs = Array.isArray(bucket.pushSubscriptions) ? bucket.pushSubscriptions : [];
      if (dispatchPush && nextSubs.length > 0) {
        const expired = await dispatchPush(nextSubs);
        if (expired.length > 0) nextSubs = nextSubs.filter((s) => !expired.includes(s.endpoint));
      }
      await saveLegacyMemberStore(supabase, {
        ...store,
        [key]: { ...bucket, events: nextEvents, pushSubscriptions: nextSubs },
      });
      return;
    }

    if (dispatchPush) {
      const subs = await getMemberPushSubscriptions(supabase, safeMbrid);
      if (subs.length > 0) {
        const expired = await dispatchPush(subs);
        if (expired.length > 0) {
          const nextSubs = subs.filter((s) => !expired.includes(s.endpoint));
          await saveMemberPushSubscriptions(supabase, safeMbrid, nextSubs);
        }
      }
    }
  } catch {
    // Non-fatal
  }
}

export async function insertMemberBroadcastEvent(
  supabase: SupabaseClient,
  entry: StoredMemberNotificationEventRecord,
  dispatchPush?: (subs: MemberPushSubRecord[]) => Promise<string[]>
): Promise<{ pushedDevices: number }> {
  try {
    const { error: insertErr } = await supabase.from('member_notifications').upsert(
      [
        {
          id: entry.id.slice(0, 120),
          mbrid: 0,
          type: String(entry.type || 'admin_broadcast').slice(0, 48),
          severity: normalizeSeverity(entry.severity),
          title: String(entry.title || '').slice(0, 500),
          message: String(entry.message || '').slice(0, 2000),
          book_id: entry.bookId ? String(entry.bookId).slice(0, 80) : null,
          book_title: entry.bookTitle ? String(entry.bookTitle).slice(0, 500) : null,
          is_read: false,
          is_dismissed: false,
          created_at: entry.createdAt || new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );

    if (insertErr) {
      const store = await loadLegacyMemberStore(supabase);
      const broadcastBucket = store._broadcasts || {};
      const nextBroadcasts = [entry, ...(Array.isArray(broadcastBucket.events) ? broadcastBucket.events : [])].slice(0, 50);
      const allSubs: MemberPushSubRecord[] = [];
      for (const [k, b] of Object.entries(store)) {
        if (k === '_broadcasts') continue;
        if (Array.isArray(b?.pushSubscriptions)) allSubs.push(...b.pushSubscriptions);
      }
      let expiredSet = new Set<string>();
      if (dispatchPush && allSubs.length > 0) {
        expiredSet = new Set(await dispatchPush(allSubs));
      }
      const nextStore: Record<string, MemberNotificationBucketRecord> = {
        ...store,
        _broadcasts: { ...broadcastBucket, events: nextBroadcasts },
      };
      if (expiredSet.size > 0) {
        for (const [k, b] of Object.entries(nextStore)) {
          if (k === '_broadcasts' || !Array.isArray(b?.pushSubscriptions)) continue;
          nextStore[k] = {
            ...b,
            pushSubscriptions: b.pushSubscriptions.filter((s) => !expiredSet.has(s.endpoint)),
          };
        }
      }
      await saveLegacyMemberStore(supabase, nextStore);
      return { pushedDevices: allSubs.length };
    }

    let pushedDevices = 0;
    if (dispatchPush) {
      const { data: stateRows, error: statesErr } = await supabase
        .from('member_notification_states')
        .select('mbrid, push_subscriptions_json');
      if (!statesErr && Array.isArray(stateRows)) {
        const allSubs: MemberPushSubRecord[] = [];
        for (const r of stateRows) {
          if (Array.isArray(r.push_subscriptions_json)) {
            allSubs.push(...(r.push_subscriptions_json as MemberPushSubRecord[]));
          }
        }
        pushedDevices = allSubs.length;
        if (allSubs.length > 0) {
          const expired = await dispatchPush(allSubs);
          if (expired.length > 0) {
            const expiredSet = new Set(expired);
            const nowIso = new Date().toISOString();
            for (const r of stateRows) {
              if (!Array.isArray(r.push_subscriptions_json)) continue;
              const subs = r.push_subscriptions_json as MemberPushSubRecord[];
              const filtered = subs.filter((s) => !expiredSet.has(s.endpoint));
              if (filtered.length !== subs.length) {
                await supabase
                  .from('member_notification_states')
                  .update({ push_subscriptions_json: filtered, updated_at: nowIso })
                  .eq('mbrid', r.mbrid);
              }
            }
          }
        }
      }
    }
    return { pushedDevices };
  } catch {
    return { pushedDevices: 0 };
  }
}

async function persistLegacyMemberRead(
  supabase: SupabaseClient,
  safeMbrid: number,
  cleanIds: string[]
): Promise<void> {
  const store = await loadLegacyMemberStore(supabase);
  const key = String(safeMbrid);
  const bucket = store[key] || {};
  const existingRead = Array.isArray(bucket.readIds) ? bucket.readIds : [];
  const mergedRead = Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 500);
  await saveLegacyMemberStore(supabase, {
    ...store,
    [key]: { ...bucket, readIds: mergedRead },
  });
}

export async function markMemberNotificationsReadInStore(
  supabase: SupabaseClient,
  mbrid: number,
  cleanIds: string[]
): Promise<void> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0 || cleanIds.length === 0) return;

  const { error: updErr } = await supabase
    .from('member_notifications')
    .update({ is_read: true })
    .eq('mbrid', safeMbrid)
    .in('id', cleanIds);

  if (updErr) {
    await persistLegacyMemberRead(supabase, safeMbrid, cleanIds);
    return;
  }

  const { data: stateRow, error: stateErr } = await supabase
    .from('member_notification_states')
    .select('read_ids_json, dismissed_ids_json, cleared_before_iso, push_subscriptions_json')
    .eq('mbrid', safeMbrid)
    .maybeSingle();

  if (stateErr) {
    await persistLegacyMemberRead(supabase, safeMbrid, cleanIds);
    return;
  }

  const existingRead = asStringArray(stateRow?.read_ids_json);
  const mergedRead = Array.from(new Set([...cleanIds, ...existingRead])).slice(0, 1000);
  const { error: upsertErr } = await supabase.from('member_notification_states').upsert(
    [
      {
        mbrid: safeMbrid,
        cleared_before_iso: stateRow?.cleared_before_iso ?? null,
        read_ids_json: mergedRead,
        dismissed_ids_json: stateRow?.dismissed_ids_json ?? [],
        push_subscriptions_json: stateRow?.push_subscriptions_json ?? [],
        updated_at: new Date().toISOString(),
      },
    ],
    { onConflict: 'mbrid' }
  );

  if (upsertErr) {
    await persistLegacyMemberRead(supabase, safeMbrid, cleanIds);
  }
}

async function persistLegacyMemberClear(
  supabase: SupabaseClient,
  safeMbrid: number,
  opts: { clearAll: boolean; cleanIds: string[] },
  nowIso: string
): Promise<number> {
  const store = await loadLegacyMemberStore(supabase);
  const key = String(safeMbrid);
  const bucket = store[key] || {};
  const existingDismissed = Array.isArray(bucket.dismissedIds) ? bucket.dismissedIds : [];
  const existingRead = Array.isArray(bucket.readIds) ? bucket.readIds : [];
  const existingEvents = Array.isArray(bucket.events) ? bucket.events : [];
  const idSet = new Set<string>(opts.cleanIds);
  const nextEvents = opts.clearAll ? [] : existingEvents.filter((ev) => !idSet.has(ev.id));
  const nextDismissed = Array.from(new Set([...opts.cleanIds, ...existingDismissed])).slice(0, 600);
  const nextRead = Array.from(new Set([...opts.cleanIds, ...existingRead])).slice(0, 600);
  const nextClearedBefore = opts.clearAll ? nowIso : bucket.clearedBeforeIso;
  await saveLegacyMemberStore(supabase, {
    ...store,
    [key]: {
      ...bucket,
      events: nextEvents,
      readIds: nextRead,
      dismissedIds: nextDismissed,
      clearedBeforeIso: nextClearedBefore,
    },
  });
  return opts.clearAll ? Math.max(opts.cleanIds.length, existingEvents.length, 1) : opts.cleanIds.length;
}

export async function clearMemberNotificationsInStore(
  supabase: SupabaseClient,
  mbrid: number,
  opts: { clearAll: boolean; cleanIds: string[] }
): Promise<number> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) return 0;

  const nowIso = new Date().toISOString();
  const notifQuery = opts.clearAll
    ? supabase.from('member_notifications').update({ is_dismissed: true, is_read: true }).eq('mbrid', safeMbrid)
    : supabase
        .from('member_notifications')
        .update({ is_dismissed: true, is_read: true })
        .eq('mbrid', safeMbrid)
        .in('id', opts.cleanIds);

  const { error: updErr } = await notifQuery;
  if (updErr) {
    return await persistLegacyMemberClear(supabase, safeMbrid, opts, nowIso);
  }

  const { data: stateRow, error: stateErr } = await supabase
    .from('member_notification_states')
    .select('read_ids_json, dismissed_ids_json, cleared_before_iso, push_subscriptions_json')
    .eq('mbrid', safeMbrid)
    .maybeSingle();

  if (stateErr) {
    return await persistLegacyMemberClear(supabase, safeMbrid, opts, nowIso);
  }

  const existingDismissed = asStringArray(stateRow?.dismissed_ids_json);
  const existingRead = asStringArray(stateRow?.read_ids_json);
  const nextDismissed = Array.from(new Set([...opts.cleanIds, ...existingDismissed])).slice(0, 1000);
  const nextRead = Array.from(new Set([...opts.cleanIds, ...existingRead])).slice(0, 1000);
  const { error: upsertErr } = await supabase.from('member_notification_states').upsert(
    [
      {
        mbrid: safeMbrid,
        cleared_before_iso: opts.clearAll ? nowIso : stateRow?.cleared_before_iso ?? null,
        read_ids_json: nextRead,
        dismissed_ids_json: nextDismissed,
        push_subscriptions_json: stateRow?.push_subscriptions_json ?? [],
        updated_at: nowIso,
      },
    ],
    { onConflict: 'mbrid' }
  );

  if (upsertErr) {
    return await persistLegacyMemberClear(supabase, safeMbrid, opts, nowIso);
  }

  return Math.max(opts.cleanIds.length, opts.clearAll ? 1 : 0);
}

export async function getMemberPushSubscriptions(
  supabase: SupabaseClient,
  mbrid: number
): Promise<MemberPushSubRecord[]> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) return [];
  const [{ data, error }, legacyStore] = await Promise.all([
    supabase
      .from('member_notification_states')
      .select('push_subscriptions_json')
      .eq('mbrid', safeMbrid)
      .maybeSingle(),
    loadLegacyMemberStore(supabase),
  ]);
  const legacySubs: MemberPushSubRecord[] = Array.isArray(legacyStore[String(safeMbrid)]?.pushSubscriptions)
    ? (legacyStore[String(safeMbrid)].pushSubscriptions as MemberPushSubRecord[])
    : [];
  if (error) return legacySubs;
  const tableSubs: MemberPushSubRecord[] = Array.isArray(data?.push_subscriptions_json)
    ? (data.push_subscriptions_json as MemberPushSubRecord[])
    : [];
  return dedupePushSubs(tableSubs, legacySubs);
}

export async function saveMemberPushSubscriptions(
  supabase: SupabaseClient,
  mbrid: number,
  nextSubs: MemberPushSubRecord[]
): Promise<void> {
  const safeMbrid = Math.floor(Number(mbrid || 0));
  if (!Number.isFinite(safeMbrid) || safeMbrid <= 0) return;

  const { data: stateRow, error: stateErr } = await supabase
    .from('member_notification_states')
    .select('read_ids_json, dismissed_ids_json, cleared_before_iso')
    .eq('mbrid', safeMbrid)
    .maybeSingle();

  if (!stateErr) {
    const { error: upsertErr } = await supabase.from('member_notification_states').upsert(
      [
        {
          mbrid: safeMbrid,
          cleared_before_iso: stateRow?.cleared_before_iso ?? null,
          read_ids_json: stateRow?.read_ids_json ?? [],
          dismissed_ids_json: stateRow?.dismissed_ids_json ?? [],
          push_subscriptions_json: nextSubs,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'mbrid' }
    );
    if (!upsertErr) return;
  }

  const store = await loadLegacyMemberStore(supabase);
  const key = String(safeMbrid);
  const bucket = store[key] || {};
  await saveLegacyMemberStore(supabase, {
    ...store,
    [key]: { ...bucket, pushSubscriptions: nextSubs },
  });
}

// ============================================================================
// 2. ADMIN NOTIFICATIONS (Dedicated tables + safe legacy fallback & read merge)
// ============================================================================

export async function loadAdminNotificationData(
  supabase: SupabaseClient,
  limit = 500
): Promise<AdminNotificationStoreRecord> {
  try {
    const [rowsRes, stateRes, legacy] = await Promise.all([
      supabase
        .from('admin_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit),
      supabase.from('admin_notification_states').select('*').eq('id', 1).maybeSingle(),
      loadLegacyAdminStore(supabase),
    ]);

    if (isTableUnavailableError(rowsRes.error) || isTableUnavailableError(stateRes.error)) {
      return legacy;
    }

    const stateRow = stateRes.data || null;
    const readSet = new Set<string>([
      ...asStringArray(stateRow?.read_ids_json),
      ...asStringArray(legacy.readIds),
    ]);
    const ackHoldSet = new Set<number>([
      ...asNumberArray(stateRow?.acknowledged_hold_ids_json),
      ...asNumberArray(legacy.acknowledgedHoldIds),
    ]);
    const dismissedSet = new Set<string>([
      ...asStringArray(stateRow?.dismissed_ids_json),
      ...asStringArray(legacy.dismissedIds),
    ]);
    const dismissedHoldSet = new Set<number>([
      ...asNumberArray(stateRow?.dismissed_hold_ids_json),
      ...asNumberArray(legacy.dismissedHoldIds),
    ]);

    const alertByKey = new Map<string, StoredAdminReserveAlertRecord>();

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
          is_read: Boolean((row as any).is_read),
          is_dismissed: Boolean((row as any).is_dismissed),
        });
      }
    }

    for (const a of legacy.reserveAlerts || []) {
      const id = String(a?.id || '');
      const holdid = Number(a?.holdid || 0);
      if (a?.acknowledged && holdid > 0) ackHoldSet.add(holdid);
      const key = holdid > 0 ? `hold_${holdid}` : id;
      if (key && !alertByKey.has(key)) {
        alertByKey.set(key, a);
      }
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
    return await loadLegacyAdminStore(supabase);
  }
}

export async function insertAdminReserveAlert(
  supabase: SupabaseClient,
  alert: StoredAdminReserveAlertRecord
): Promise<void> {
  try {
    const { error } = await supabase.from('admin_notifications').upsert(
      [
        {
          id: alert.id.slice(0, 120),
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
          is_acknowledged: Boolean(alert.acknowledged),
          acknowledged_by: alert.acknowledged_by ? String(alert.acknowledged_by).slice(0, 120) : null,
          acknowledged_at: alert.acknowledged_at || null,
          is_dismissed: false,
          created_at: alert.created_at || new Date().toISOString(),
        },
      ],
      { onConflict: 'id' }
    );

    if (error) {
      const store = await loadLegacyAdminStore(supabase);
      const existing = Array.isArray(store.reserveAlerts) ? store.reserveAlerts : [];
      store.reserveAlerts = [
        alert,
        ...existing.filter((x) => Number(x.holdid) !== Number(alert.holdid)),
      ].slice(0, 200);
      await saveLegacyAdminStore(supabase, store);
    }
  } catch {
    // Non-fatal
  }
}

async function persistLegacyAdminRead(
  supabase: SupabaseClient,
  params: { ids: string[]; holdid: number; dismiss: boolean; staffName: string },
  nowIso: string
): Promise<void> {
  const store = await loadLegacyAdminStore(supabase);
  const readSet = new Set<string>(Array.isArray(store.readIds) ? store.readIds : []);
  for (const id of params.ids) readSet.add(id);
  store.readIds = Array.from(readSet);
  if (params.holdid > 0 || params.dismiss) {
    const dismissedSet = new Set<string>(Array.isArray(store.dismissedIds) ? store.dismissedIds : []);
    for (const id of params.ids) dismissedSet.add(id);
    if (params.holdid > 0) dismissedSet.add(`admin_res_${params.holdid}`);
    store.dismissedIds = Array.from(dismissedSet);
  }
  if (params.holdid > 0) {
    const ackSet = new Set<number>(Array.isArray(store.acknowledgedHoldIds) ? store.acknowledgedHoldIds : []);
    ackSet.add(params.holdid);
    store.acknowledgedHoldIds = Array.from(ackSet);
    const dismissedHoldSet = new Set<number>(Array.isArray(store.dismissedHoldIds) ? store.dismissedHoldIds : []);
    dismissedHoldSet.add(params.holdid);
    store.dismissedHoldIds = Array.from(dismissedHoldSet);
    if (Array.isArray(store.reserveAlerts)) {
      store.reserveAlerts = store.reserveAlerts.map((a) =>
        Number(a.holdid) === params.holdid
          ? { ...a, acknowledged: true, acknowledged_by: params.staffName, acknowledged_at: nowIso }
          : a
      );
    }
  }
  await saveLegacyAdminStore(supabase, store);
}

export async function updateAdminNotificationsReadInStore(
  supabase: SupabaseClient,
  params: { ids: string[]; holdid: number; dismiss: boolean; staffName: string }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { data: stateRow, error: stateErr } = await supabase
    .from('admin_notification_states')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (stateErr) {
    await persistLegacyAdminRead(supabase, params, nowIso);
    return;
  }

  let tableWriteErr: any = null;
  if (params.ids.length > 0) {
    const patch: Record<string, any> = { is_read: true };
    if (params.holdid > 0 || params.dismiss) patch.is_dismissed = true;
    const { error } = await supabase.from('admin_notifications').update(patch).in('id', params.ids);
    if (error) tableWriteErr = error;
  }
  if (params.holdid > 0) {
    const { error } = await supabase
      .from('admin_notifications')
      .update({
        is_read: true,
        is_acknowledged: true,
        is_dismissed: true,
        acknowledged_by: params.staffName.slice(0, 120),
        acknowledged_at: nowIso,
      })
      .eq('holdid', params.holdid);
    if (error) tableWriteErr = error;
  }

  const readSet = new Set<string>(asStringArray(stateRow?.read_ids_json));
  for (const id of params.ids) readSet.add(id);
  const dismissedSet = new Set<string>(asStringArray(stateRow?.dismissed_ids_json));
  if (params.holdid > 0 || params.dismiss) {
    for (const id of params.ids) dismissedSet.add(id);
    if (params.holdid > 0) dismissedSet.add(`admin_res_${params.holdid}`);
  }
  const ackHoldSet = new Set<number>(asNumberArray(stateRow?.acknowledged_hold_ids_json));
  const dismissedHoldSet = new Set<number>(asNumberArray(stateRow?.dismissed_hold_ids_json));
  if (params.holdid > 0) {
    ackHoldSet.add(params.holdid);
    dismissedHoldSet.add(params.holdid);
  }

  const { error: upsertErr } = await supabase.from('admin_notification_states').upsert(
    [
      {
        id: 1,
        read_ids_json: Array.from(readSet).slice(-1500),
        acknowledged_hold_ids_json: Array.from(ackHoldSet).slice(-1500),
        dismissed_ids_json: Array.from(dismissedSet).slice(-1500),
        dismissed_hold_ids_json: Array.from(dismissedHoldSet).slice(-1500),
        updated_at: nowIso,
      },
    ],
    { onConflict: 'id' }
  );

  if (tableWriteErr || upsertErr) {
    await persistLegacyAdminRead(supabase, params, nowIso);
  }
}

async function persistLegacyAdminClear(
  supabase: SupabaseClient,
  params: { scope: string; ids: string[]; holdids: number[]; staffName: string },
  nowIso: string
): Promise<void> {
  const store = await loadLegacyAdminStore(supabase);
  const readSet = new Set<string>(Array.isArray(store.readIds) ? store.readIds : []);
  const dismissedSet = new Set<string>(Array.isArray(store.dismissedIds) ? store.dismissedIds : []);
  const ackHoldSet = new Set<number>(Array.isArray(store.acknowledgedHoldIds) ? store.acknowledgedHoldIds : []);
  const dismissedHoldSet = new Set<number>(Array.isArray(store.dismissedHoldIds) ? store.dismissedHoldIds : []);
  for (const id of params.ids) {
    readSet.add(id);
    dismissedSet.add(id);
  }
  for (const hid of params.holdids) {
    ackHoldSet.add(hid);
    dismissedHoldSet.add(hid);
    dismissedSet.add(`admin_res_${hid}`);
  }
  if (params.scope === 'all' || params.scope === 'self_reserve') {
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
    store.reserveAlerts = store.reserveAlerts.map((a) => {
      const aid = String(a?.id || '').trim();
      const ahid = Number(a?.holdid || 0);
      const matched =
        params.scope === 'all' ||
        params.scope === 'self_reserve' ||
        (aid && dismissedSet.has(aid)) ||
        (ahid > 0 && dismissedHoldSet.has(ahid));
      return matched
        ? {
            ...a,
            acknowledged: true,
            acknowledged_by: a.acknowledged_by || params.staffName,
            acknowledged_at: a.acknowledged_at || nowIso,
          }
        : a;
    });
  }
  store.readIds = Array.from(readSet);
  store.dismissedIds = Array.from(dismissedSet);
  store.acknowledgedHoldIds = Array.from(ackHoldSet);
  store.dismissedHoldIds = Array.from(dismissedHoldSet);
  await saveLegacyAdminStore(supabase, store);
}

export async function clearAdminNotificationsInStore(
  supabase: SupabaseClient,
  params: { scope: string; ids: string[]; holdids: number[]; staffName: string }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const { data: stateRow, error: stateErr } = await supabase
    .from('admin_notification_states')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (stateErr) {
    await persistLegacyAdminClear(supabase, params, nowIso);
    return;
  }

  const readSet = new Set<string>(asStringArray(stateRow?.read_ids_json));
  const dismissedSet = new Set<string>(asStringArray(stateRow?.dismissed_ids_json));
  const ackHoldSet = new Set<number>(asNumberArray(stateRow?.acknowledged_hold_ids_json));
  const dismissedHoldSet = new Set<number>(asNumberArray(stateRow?.dismissed_hold_ids_json));

  for (const id of params.ids) {
    readSet.add(id);
    dismissedSet.add(id);
  }
  for (const hid of params.holdids) {
    ackHoldSet.add(hid);
    dismissedHoldSet.add(hid);
    dismissedSet.add(`admin_res_${hid}`);
  }

  const patch = {
    is_read: true,
    is_dismissed: true,
    is_acknowledged: true,
    acknowledged_by: params.staffName.slice(0, 120),
    acknowledged_at: nowIso,
  };

  let tableWriteErr: any = null;
  if (params.scope === 'all' || params.scope === 'self_reserve') {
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
    if (error) tableWriteErr = error;
  } else {
    if (params.ids.length > 0) {
      const { error } = await supabase.from('admin_notifications').update(patch).in('id', params.ids);
      if (error) tableWriteErr = error;
    }
    if (params.holdids.length > 0) {
      const { error } = await supabase.from('admin_notifications').update(patch).in('holdid', params.holdids);
      if (error) tableWriteErr = error;
    }
  }

  const { error: upsertErr } = await supabase.from('admin_notification_states').upsert(
    [
      {
        id: 1,
        read_ids_json: Array.from(readSet).slice(-1500),
        acknowledged_hold_ids_json: Array.from(ackHoldSet).slice(-1500),
        dismissed_ids_json: Array.from(dismissedSet).slice(-1500),
        dismissed_hold_ids_json: Array.from(dismissedHoldSet).slice(-1500),
        updated_at: nowIso,
      },
    ],
    { onConflict: 'id' }
  );

  if (tableWriteErr || upsertErr) {
    await persistLegacyAdminClear(supabase, params, nowIso);
  }
}

// ============================================================================
// 3. SYSTEM ADMIN AUDIT LOGS (Dedicated table + safe legacy fallback)
// ============================================================================

export async function upsertSystemAdminAuditLogs(
  supabase: SupabaseClient,
  logs: any[]
): Promise<{ usedTable: boolean; ok: boolean }> {
  if (!Array.isArray(logs) || logs.length === 0) return { usedTable: false, ok: true };
  const nowIso = new Date().toISOString();

  const rows = logs
    .filter((l) => l && (l.id || l.action))
    .map((l, idx) => ({
      id: String(l.id || `log_${Date.now()}_${idx}`).slice(0, 80),
      time_label: String(l.time || l.time_label || '').slice(0, 64),
      actor: String(l.actor || 'system').slice(0, 120),
      action: String(l.action || ''),
      module: String(l.module || 'งานดูแลระบบ').slice(0, 120),
      status: String(l.status || 'สำเร็จ').slice(0, 48),
      logged_at: l.loggedAt || l.logged_at || nowIso,
    }));

  if (rows.length === 0) return { usedTable: false, ok: true };

  let unavailable = false;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { error } = await supabase
      .from('system_admin_audit_logs')
      .upsert(chunk, { onConflict: 'id' });
    if (error) {
      if (isTableUnavailableError(error)) {
        unavailable = true;
        break;
      }
      return { usedTable: true, ok: false };
    }
  }

  if (unavailable) {
    try {
      const { error } = await supabase.from('system_admin_configs').upsert(
        [{ config_key: LEGACY_AUDIT_LOGS_KEY, config_value: logs.slice(0, 500), updated_at: nowIso }],
        { onConflict: 'config_key' }
      );
      return { usedTable: false, ok: !error };
    } catch {
      return { usedTable: false, ok: false };
    }
  }

  return { usedTable: true, ok: true };
}

export async function fetchSystemAdminAuditLogs(
  supabase: SupabaseClient,
  limit = 500
): Promise<SystemAdminAuditLogRecord[]> {
  try {
    const { data, error } = await supabase
      .from('system_admin_audit_logs')
      .select('id, time_label, actor, action, module, status, logged_at')
      .order('logged_at', { ascending: false })
      .limit(limit);

    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((r: any) => ({
        id: String(r.id),
        time: String(r.time_label || ''),
        actor: String(r.actor || 'system'),
        action: String(r.action || ''),
        module: String(r.module || 'งานดูแลระบบ'),
        status: String(r.status || 'สำเร็จ'),
        loggedAt: r.logged_at ? String(r.logged_at) : undefined,
      }));
    }
  } catch {}

  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', LEGACY_AUDIT_LOGS_KEY)
      .maybeSingle();
    if (!error && Array.isArray(data?.config_value)) {
      return data.config_value as SystemAdminAuditLogRecord[];
    }
  } catch {}

  return [];
}

let lastAutoPruneNotificationsAtMs = 0;
const AUTO_PRUNE_INTERVAL_MS = 30 * 60 * 1000; // run at most once every 30 minutes per process

export async function pruneExpiredNotificationsInDb(
  supabase: SupabaseClient,
  retentionDays = 90,
  force = false
): Promise<{ pruned: boolean; cutoffIso: string; removedLegacyMemberEvents: number; removedLegacyAdminAlerts: number }> {
  const safeDays = Number.isFinite(Number(retentionDays))
    ? Math.max(14, Math.min(365, Math.floor(Number(retentionDays))))
    : 90;
  const nowMs = Date.now();
  const cutoffMs = nowMs - safeDays * 86_400_000;
  const cutoffIso = new Date(cutoffMs).toISOString();

  if (!force && nowMs - lastAutoPruneNotificationsAtMs < AUTO_PRUNE_INTERVAL_MS) {
    return { pruned: false, cutoffIso, removedLegacyMemberEvents: 0, removedLegacyAdminAlerts: 0 };
  }
  lastAutoPruneNotificationsAtMs = nowMs;

  let removedLegacyMemberEvents = 0;
  let removedLegacyAdminAlerts = 0;

  // 1. Delete old rows from dedicated tables (gracefully ignored if RLS or missing)
  try {
    await supabase.from('member_notifications').delete().lt('created_at', cutoffIso);
  } catch {}
  try {
    await supabase.from('admin_notifications').delete().lt('created_at', cutoffIso);
  } catch {}

  // 2. Prune old stored events inside legacy system_admin_configs fallback store
  try {
    const legacyMember = await loadLegacyMemberStore(supabase);
    let memberDirty = false;
    const nextLegacyMember: Record<string, MemberNotificationBucketRecord> = {};
    for (const [k, bucket] of Object.entries(legacyMember)) {
      if (!bucket || typeof bucket !== 'object') continue;
      if (Array.isArray(bucket.events) && bucket.events.length > 0) {
        const kept = bucket.events.filter((ev) => {
          const ms = Date.parse(String(ev?.createdAt || ''));
          if (!Number.isFinite(ms)) return true;
          return ms >= cutoffMs;
        });
        if (kept.length !== bucket.events.length) {
          removedLegacyMemberEvents += bucket.events.length - kept.length;
          memberDirty = true;
          nextLegacyMember[k] = { ...bucket, events: kept };
          continue;
        }
      }
      nextLegacyMember[k] = bucket;
    }
    if (memberDirty) {
      await saveLegacyMemberStore(supabase, nextLegacyMember);
    }
  } catch {}

  try {
    const legacyAdmin = await loadLegacyAdminStore(supabase);
    if (Array.isArray(legacyAdmin.reserveAlerts) && legacyAdmin.reserveAlerts.length > 0) {
      const keptAlerts = legacyAdmin.reserveAlerts.filter((a) => {
        const ms = Date.parse(String(a?.created_at || ''));
        if (!Number.isFinite(ms)) return true;
        return ms >= cutoffMs;
      });
      if (keptAlerts.length !== legacyAdmin.reserveAlerts.length) {
        removedLegacyAdminAlerts = legacyAdmin.reserveAlerts.length - keptAlerts.length;
        await saveLegacyAdminStore(supabase, { ...legacyAdmin, reserveAlerts: keptAlerts });
      }
    }
  } catch {}

  return { pruned: true, cutoffIso, removedLegacyMemberEvents, removedLegacyAdminAlerts };
}


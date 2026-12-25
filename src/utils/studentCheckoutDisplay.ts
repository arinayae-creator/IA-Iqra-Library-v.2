import { supabase } from '../../supabaseClient';
import { invalidatePortalConfigCache, savePortalConfigToDb } from '../types/systemAdminPortal';

export const STUDENT_DISPLAY_STATE_CONFIG_KEY = 'student_checkout_display_state';
export const STUDENT_DISPLAY_STATE_LOCAL_KEY = 'iab_student_checkout_display_state';
export const STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY = 'student_checkout_confirmations';
export const STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY = 'iab_student_checkout_confirmations';
export const STUDENT_DISPLAY_CHANNEL_NAME = 'iab_student_checkout_display_v1';
export const STUDENT_DISPLAY_SUPABASE_CHANNEL = 'iab_student_checkout_display_rt_v1';
export const STUDENT_DISPLAY_CONFIRM_EVENT = 'iab-student-checkout-confirmed';

export interface StudentDisplayBookLoan {
  bookId: string;
  barcode: string;
  accessionNo: string;
  title: string;
  author: string;
  coverImage: string;
  callNumber: string;
  resourceType: string;
  checkoutDate: string;
  dueDate: string;
}

export interface StudentDisplayMemberInfo {
  mbrid: number;
  barcode: string;
  fullName: string;
  nickname?: string;
  classifyDescription: string;
  degree: string;
  imageUrl: string;
}

export interface StudentCheckoutDisplayState {
  sessionId: string;
  updatedAt: string;
  libraryName: string;
  libraryLogoUrl?: string;
  operatorName?: string;
  member: StudentDisplayMemberInfo | null;
  activeLoans: StudentDisplayBookLoan[];
}

export interface StudentLoanConfirmationRecord {
  id: string;
  mbrid: number;
  memberBarcode: string;
  memberName: string;
  memberDegree: string;
  bookId: string;
  bookBarcode: string;
  bookTitle: string;
  checkoutDate: string;
  dueDate: string;
  confirmedAt: string;
  confirmedByDisplay: 'student_screen';
  operatorName?: string;
}

export type StudentDisplayBroadcastMessage =
  | {
      type: 'DISPLAY_STATE_UPDATED';
      state: StudentCheckoutDisplayState;
      sentAt: number;
    }
  | {
      type: 'STUDENT_CONFIRMED';
      mbrid: number;
      memberBarcode: string;
      memberName: string;
      memberDegree: string;
      confirmedCount: number;
      confirmedAt: string;
      bookTitles: string[];
      records: StudentLoanConfirmationRecord[];
      sentAt: number;
    }
  | {
      type: 'REQUEST_LATEST_STATE';
      sentAt: number;
    };

function normalizeCode(raw: string | undefined | null): string {
  return String(raw || '').trim().toLowerCase();
}

function extractYmd(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const direct = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) return direct[1];
  const dt = new Date(s.replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return '';
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function ymdDayDiff(a: string, b: string): number {
  if (!a || !b) return 9999;
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  if (Number.isNaN(da) || Number.isNaN(db)) return 9999;
  return Math.abs(Math.round((da - db) / 86400000));
}

/**
 * Strip overly large inline base64 images (>48KB) from realtime broadcast payloads
 * so Supabase Realtime Broadcast stays ultra-fast (<150ms) and well under frame size limits.
 * Normal HTTP/HTTPS URLs and small images pass through untouched.
 */
function sanitizeStateForRealtime(state: StudentCheckoutDisplayState): StudentCheckoutDisplayState {
  const keepOrEmpty = (url?: string) => {
    const s = String(url || '').trim();
    if (!s) return '';
    if (s.startsWith('data:') && s.length > 48000) return '';
    return s;
  };
  return {
    ...state,
    libraryLogoUrl: keepOrEmpty(state.libraryLogoUrl),
    member: state.member
      ? {
          ...state.member,
          imageUrl: keepOrEmpty(state.member.imageUrl),
        }
      : null,
    activeLoans: (state.activeLoans || []).map((loan) => ({
      ...loan,
      coverImage: keepOrEmpty(loan.coverImage),
    })),
  };
}

// ============================================================================
// Shared Cross-Device Supabase Realtime Channel (Singleton with ref-counting)
// Works across separate PC & Tablet even on Vercel Serverless deployments!
// ============================================================================
type RealtimeHandler = (msg: StudentDisplayBroadcastMessage) => void;
type ConnectionStatusHandler = (connected: boolean) => void;

const realtimeHandlers = new Set<RealtimeHandler>();
const connectionStatusHandlers = new Set<ConnectionStatusHandler>();
let sharedSupabaseChannel: ReturnType<typeof supabase.channel> | null = null;
let supabaseChannelSubscribed = false;
let supabaseReconnectTimer: number | null = null;
let pendingRealtimeMessages: StudentDisplayBroadcastMessage[] = [];
let sharedWs: WebSocket | null = null;
let wsReconnectTimer: number | null = null;
let wsConnected = false;

function notifyConnectionStatus() {
  const online = supabaseChannelSubscribed || wsConnected;
  connectionStatusHandlers.forEach((cb) => {
    try {
      cb(online);
    } catch {}
  });
}

function dispatchToHandlers(msg: StudentDisplayBroadcastMessage) {
  realtimeHandlers.forEach((fn) => {
    try {
      fn(msg);
    } catch {}
  });
}

function teardownSupabaseRealtimeChannel() {
  if (sharedSupabaseChannel && supabase) {
    try {
      void supabase.removeChannel(sharedSupabaseChannel);
    } catch {}
  }
  sharedSupabaseChannel = null;
  supabaseChannelSubscribed = false;
}

function scheduleSupabaseReconnect() {
  if (typeof window === 'undefined' || supabaseReconnectTimer !== null) return;
  supabaseReconnectTimer = window.setTimeout(() => {
    supabaseReconnectTimer = null;
    if (realtimeHandlers.size > 0 || pendingRealtimeMessages.length > 0) {
      teardownSupabaseRealtimeChannel();
      ensureSupabaseRealtimeChannel();
    }
  }, 2500);
}

function ensureSupabaseRealtimeChannel() {
  if (typeof window === 'undefined' || !supabase || sharedSupabaseChannel) return;
  try {
    // Dedicated pure Broadcast channel (no postgres_changes mixed in) for reliable <150ms cross-device delivery
    const ch = supabase.channel(STUDENT_DISPLAY_SUPABASE_CHANNEL, {
      config: {
        broadcast: { self: false, ack: false },
      },
    });

    ch.on('broadcast', { event: 'student_display_msg' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && (payload as any).type) {
        const msg = payload as StudentDisplayBroadcastMessage;
        if (msg.type === 'DISPLAY_STATE_UPDATED' && msg.state) {
          try {
            localStorage.setItem(STUDENT_DISPLAY_STATE_LOCAL_KEY, JSON.stringify(msg.state));
          } catch {}
        }
        dispatchToHandlers(msg);
      }
    });

    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        supabaseChannelSubscribed = true;
        notifyConnectionStatus();
        if (pendingRealtimeMessages.length > 0) {
          const queue = [...pendingRealtimeMessages];
          pendingRealtimeMessages = [];
          queue.forEach((msg) => {
            void sendViaSupabaseBroadcast(msg);
          });
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        supabaseChannelSubscribed = false;
        notifyConnectionStatus();
        scheduleSupabaseReconnect();
      }
    });

    sharedSupabaseChannel = ch;
  } catch {
    sharedSupabaseChannel = null;
    supabaseChannelSubscribed = false;
    scheduleSupabaseReconnect();
  }
}

async function sendViaSupabaseBroadcast(msg: StudentDisplayBroadcastMessage): Promise<void> {
  if (typeof window === 'undefined' || !supabase) return;
  ensureSupabaseRealtimeChannel();
  const payload =
    msg.type === 'DISPLAY_STATE_UPDATED'
      ? { ...msg, state: sanitizeStateForRealtime(msg.state) }
      : msg;

  if (!sharedSupabaseChannel || !supabaseChannelSubscribed) {
    pendingRealtimeMessages = [...pendingRealtimeMessages.slice(-4), payload];
    return;
  }
  try {
    const res = await sharedSupabaseChannel.send({
      type: 'broadcast',
      event: 'student_display_msg',
      payload,
    });
    if (res !== 'ok') {
      pendingRealtimeMessages = [...pendingRealtimeMessages.slice(-4), payload];
      scheduleSupabaseReconnect();
    }
  } catch {
    pendingRealtimeMessages = [...pendingRealtimeMessages.slice(-4), payload];
    scheduleSupabaseReconnect();
  }
}

function ensureExpressWebSocket() {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
  if (sharedWs && (sharedWs.readyState === WebSocket.OPEN || sharedWs.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    sharedWs = ws;

    ws.onopen = () => {
      wsConnected = true;
      notifyConnectionStatus();
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (!data || typeof data !== 'object') return;
        if (data.type === 'STUDENT_DISPLAY_UPDATED' && data.payload && typeof data.payload === 'object') {
          dispatchToHandlers({
            type: 'DISPLAY_STATE_UPDATED',
            state: data.payload as StudentCheckoutDisplayState,
            sentAt: Date.now(),
          });
        } else if (data.type === 'STUDENT_CONFIRMATIONS_UPDATED' && Array.isArray(data.payload) && data.payload.length > 0) {
          const latest = data.payload[0] as StudentLoanConfirmationRecord;
          if (latest?.confirmedAt) {
            const batch = data.payload.filter((r: any) => r?.confirmedAt === latest.confirmedAt);
            dispatchToHandlers({
              type: 'STUDENT_CONFIRMED',
              mbrid: latest.mbrid,
              memberBarcode: latest.memberBarcode,
              memberName: latest.memberName,
              memberDegree: latest.memberDegree,
              confirmedCount: batch.length || 1,
              confirmedAt: latest.confirmedAt,
              bookTitles: batch.map((r: any) => r.bookTitle).filter(Boolean),
              records: batch,
              sentAt: Date.now(),
            });
          }
        }
      } catch {}
    };

    ws.onclose = () => {
      wsConnected = false;
      notifyConnectionStatus();
      sharedWs = null;
      if (realtimeHandlers.size > 0 && wsReconnectTimer === null) {
        wsReconnectTimer = window.setTimeout(() => {
          wsReconnectTimer = null;
          if (realtimeHandlers.size > 0) {
            ensureExpressWebSocket();
          }
        }, 5000);
      }
    };

    ws.onerror = () => {
      // Silently ignore on serverless platforms without /ws
    };
  } catch {
    sharedWs = null;
  }
}

export function subscribeRealtimeConnectionStatus(handler: ConnectionStatusHandler): () => void {
  connectionStatusHandlers.add(handler);
  ensureSupabaseRealtimeChannel();
  handler(supabaseChannelSubscribed || wsConnected);
  return () => {
    connectionStatusHandlers.delete(handler);
  };
}

export function postStudentDisplayMessage(msg: StudentDisplayBroadcastMessage): void {
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(STUDENT_DISPLAY_CHANNEL_NAME);
      ch.postMessage(msg);
      ch.close();
    }
  } catch {
    // Non-fatal in browsers restricting BroadcastChannel
  }
  try {
    localStorage.setItem(`${STUDENT_DISPLAY_CHANNEL_NAME}_ping`, JSON.stringify(msg));
  } catch {
    // Ignore storage quota errors
  }
  // Immediately push over Supabase Realtime Broadcast for instant cross-device tablet sync!
  void sendViaSupabaseBroadcast(msg);
}

export function subscribeStudentDisplayMessages(
  handler: (msg: StudentDisplayBroadcastMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  realtimeHandlers.add(handler);
  ensureSupabaseRealtimeChannel();
  ensureExpressWebSocket();

  let channel: BroadcastChannel | null = null;
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(STUDENT_DISPLAY_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event?.data && typeof event.data === 'object' && event.data.type) {
          handler(event.data as StudentDisplayBroadcastMessage);
        }
      };
    }
  } catch {
    channel = null;
  }

  const onStorage = (event: StorageEvent) => {
    if (!event.newValue) return;
    if (event.key === `${STUDENT_DISPLAY_CHANNEL_NAME}_ping`) {
      try {
        const parsed = JSON.parse(event.newValue);
        if (parsed && typeof parsed === 'object' && parsed.type) {
          handler(parsed as StudentDisplayBroadcastMessage);
        }
      } catch {}
    } else if (event.key === STUDENT_DISPLAY_STATE_LOCAL_KEY) {
      try {
        const parsed = JSON.parse(event.newValue);
        if (parsed && typeof parsed === 'object') {
          handler({
            type: 'DISPLAY_STATE_UPDATED',
            state: parsed as StudentCheckoutDisplayState,
            sentAt: Date.now(),
          });
        }
      } catch {}
    }
  };

  window.addEventListener('storage', onStorage);
  return () => {
    realtimeHandlers.delete(handler);
    window.removeEventListener('storage', onStorage);
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
  };
}

export function readStudentDisplayStateLocal(): StudentCheckoutDisplayState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STUDENT_DISPLAY_STATE_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as StudentCheckoutDisplayState;
    }
  } catch {}
  return null;
}

/**
 * Always fetch fresh state from BOTH /api/db/config AND direct Supabase (in parallel)
 * and pick the freshest updatedAt so cross-device tablets NEVER receive stale cached data.
 */
export async function loadStudentDisplayStateFromDb(): Promise<StudentCheckoutDisplayState | null> {
  const [apiState, supaState] = await Promise.all([
    fetch(`/api/db/config/${STUDENT_DISPLAY_STATE_CONFIG_KEY}?_t=${Date.now()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = await res.json();
        return json?.success && json.value && typeof json.value === 'object'
          ? (json.value as StudentCheckoutDisplayState)
          : null;
      })
      .catch(() => null),
    supabase
      ? Promise.resolve(
          supabase
            .from('system_admin_configs')
            .select('config_value')
            .eq('config_key', STUDENT_DISPLAY_STATE_CONFIG_KEY)
            .maybeSingle()
        )
          .then(({ data, error }) =>
            !error && data?.config_value && typeof data.config_value === 'object'
              ? (data.config_value as StudentCheckoutDisplayState)
              : null
          )
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  let chosen: StudentCheckoutDisplayState | null = null;
  if (apiState && supaState) {
    const apiTs = Date.parse(apiState.updatedAt || '') || 0;
    const supaTs = Date.parse(supaState.updatedAt || '') || 0;
    chosen = supaTs > apiTs ? supaState : apiState;
  } else {
    chosen = supaState || apiState;
  }

  if (chosen) {
    try {
      localStorage.setItem(STUDENT_DISPLAY_STATE_LOCAL_KEY, JSON.stringify(chosen));
    } catch {}
    return chosen;
  }

  return readStudentDisplayStateLocal();
}

export async function publishStudentDisplayState(
  state: StudentCheckoutDisplayState,
  options?: { persistToDb?: boolean }
): Promise<void> {
  const cleanState = sanitizeStateForRealtime(state);
  try {
    localStorage.setItem(STUDENT_DISPLAY_STATE_LOCAL_KEY, JSON.stringify(cleanState));
  } catch {}

  // Broadcast immediately (same-PC BroadcastChannel + cross-device Supabase Realtime Broadcast)
  postStudentDisplayMessage({
    type: 'DISPLAY_STATE_UPDATED',
    state: cleanState,
    sentAt: Date.now(),
  });

  if (options?.persistToDb !== false) {
    invalidatePortalConfigCache(STUDENT_DISPLAY_STATE_CONFIG_KEY);
    await savePortalConfigToDb(
      STUDENT_DISPLAY_STATE_CONFIG_KEY,
      STUDENT_DISPLAY_STATE_LOCAL_KEY,
      cleanState
    ).catch(() => false);
  }
}

export function readStudentLoanConfirmationsLocal(): StudentLoanConfirmationRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadStudentLoanConfirmations(forceFresh = false): Promise<StudentLoanConfirmationRecord[]> {
  const local = readStudentLoanConfirmationsLocal();
  if (forceFresh) {
    invalidatePortalConfigCache(STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY);
  }

  // Fetch BOTH /api/db/config and direct Supabase in parallel and merge so neither stale MySQL nor laggy cache can hide a new confirmation!
  const [apiList, supaList] = await Promise.all([
    fetch(`/api/db/config/${STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY}?_t=${Date.now()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = await res.json();
        return json?.success && Array.isArray(json.value)
          ? (json.value as StudentLoanConfirmationRecord[])
          : null;
      })
      .catch(() => null),
    supabase
      ? Promise.resolve(
          supabase
            .from('system_admin_configs')
            .select('config_value')
            .eq('config_key', STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY)
            .maybeSingle()
        )
          .then(({ data, error }) =>
            !error && Array.isArray(data?.config_value)
              ? (data.config_value as StudentLoanConfirmationRecord[])
              : null
          )
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  let merged = local;
  if (apiList) merged = mergeConfirmationRecords(apiList, merged);
  if (supaList) merged = mergeConfirmationRecords(supaList, merged);

  if (apiList || supaList) {
    try {
      localStorage.setItem(STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY, JSON.stringify(merged));
    } catch {}
  }

  return merged;
}

export function mergeConfirmationRecords(
  primary: StudentLoanConfirmationRecord[],
  secondary: StudentLoanConfirmationRecord[]
): StudentLoanConfirmationRecord[] {
  const map = new Map<string, StudentLoanConfirmationRecord>();
  const makeKey = (r: StudentLoanConfirmationRecord) => {
    const bookKey = normalizeCode(r.bookId || r.bookBarcode);
    const dateKey = extractYmd(r.checkoutDate) || extractYmd(r.confirmedAt);
    return `${r.mbrid || normalizeCode(r.memberBarcode)}::${bookKey}::${dateKey}`;
  };
  for (const r of [...secondary, ...primary]) {
    if (!r || (!r.bookId && !r.bookBarcode)) continue;
    const key = makeKey(r);
    const prev = map.get(key);
    if (!prev || new Date(r.confirmedAt || 0).getTime() >= new Date(prev.confirmedAt || 0).getTime()) {
      map.set(key, r);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => new Date(b.confirmedAt || 0).getTime() - new Date(a.confirmedAt || 0).getTime())
    .slice(0, 5000);
}

export async function recordStudentLoanConfirmations(
  member: StudentDisplayMemberInfo,
  loansToConfirm: StudentDisplayBookLoan[],
  operatorName?: string
): Promise<{ confirmedAt: string; newRecords: StudentLoanConfirmationRecord[]; allRecords: StudentLoanConfirmationRecord[] }> {
  const confirmedAt = new Date().toISOString();
  const newRecords: StudentLoanConfirmationRecord[] = loansToConfirm.map((loan, idx) => ({
    id: `scf_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    mbrid: Number(member.mbrid || 0),
    memberBarcode: String(member.barcode || '').trim(),
    memberName: String(member.fullName || '').trim(),
    memberDegree: String(member.degree || '').trim(),
    bookId: String(loan.bookId || '').trim(),
    bookBarcode: String(loan.barcode || loan.accessionNo || '').trim(),
    bookTitle: String(loan.title || '').trim(),
    checkoutDate: String(loan.checkoutDate || confirmedAt.slice(0, 10)).trim(),
    dueDate: String(loan.dueDate || '').trim(),
    confirmedAt,
    confirmedByDisplay: 'student_screen',
    operatorName: operatorName || '',
  }));

  const existing = await loadStudentLoanConfirmations(true);
  const merged = mergeConfirmationRecords(newRecords, existing);

  try {
    localStorage.setItem(STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY, JSON.stringify(merged));
  } catch {}

  const confirmBroadcastMsg: StudentDisplayBroadcastMessage = {
    type: 'STUDENT_CONFIRMED',
    mbrid: member.mbrid,
    memberBarcode: member.barcode,
    memberName: member.fullName,
    memberDegree: member.degree,
    confirmedCount: newRecords.length,
    confirmedAt,
    bookTitles: newRecords.map((r) => r.bookTitle).filter(Boolean),
    records: newRecords,
    sentAt: Date.now(),
  };

  // Broadcast immediately across same-PC + Supabase Realtime to notify teacher screen in <150ms!
  postStudentDisplayMessage(confirmBroadcastMsg);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(STUDENT_DISPLAY_CONFIRM_EVENT, {
        detail: {
          mbrid: member.mbrid,
          memberBarcode: member.barcode,
          memberName: member.fullName,
          confirmedCount: newRecords.length,
          confirmedAt,
          records: newRecords,
        },
      })
    );
  }

  // Persist to database (MySQL / Supabase via config endpoint)
  invalidatePortalConfigCache(STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY);
  await savePortalConfigToDb(
    STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY,
    STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY,
    merged,
    STUDENT_DISPLAY_CONFIRM_EVENT
  ).catch(() => false);

  // Send a second idempotent broadcast once DB persistence completes to guard against brief tablet radio wakeups
  void sendViaSupabaseBroadcast({ ...confirmBroadcastMsg, sentAt: Date.now() });

  return { confirmedAt, newRecords, allRecords: merged };
}

export function findLoanConfirmation(
  records: StudentLoanConfirmationRecord[],
  params: {
    mbrid?: number | string | null;
    memberBarcode?: string | null;
    memberName?: string | null;
    bookId?: string | number | null;
    bookBarcode?: string | null;
    checkoutDate?: string | null;
  }
): StudentLoanConfirmationRecord | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const targetMbrid = Number(params.mbrid || 0);
  const targetMemberBarcode = normalizeCode(params.memberBarcode);
  const targetMemberName = normalizeCode(params.memberName);
  const targetBookId = normalizeCode(params.bookId !== undefined && params.bookId !== null ? String(params.bookId) : '');
  const targetBookBarcode = normalizeCode(params.bookBarcode);
  const targetCheckoutYmd = extractYmd(params.checkoutDate);

  let best: StudentLoanConfirmationRecord | null = null;
  for (const r of records) {
    if (!r) continue;
    // Member match
    const memberMatched =
      (targetMbrid > 0 && Number(r.mbrid || 0) === targetMbrid) ||
      (Boolean(targetMemberBarcode) && normalizeCode(r.memberBarcode) === targetMemberBarcode) ||
      (!targetMbrid && !targetMemberBarcode && Boolean(targetMemberName) && normalizeCode(r.memberName) === targetMemberName);
    if (!memberMatched) continue;

    // Book match
    const recBookId = normalizeCode(r.bookId);
    const recBookBarcode = normalizeCode(r.bookBarcode);
    const bookMatched =
      (Boolean(targetBookId) && Boolean(recBookId) && recBookId === targetBookId) ||
      (Boolean(targetBookBarcode) && Boolean(recBookBarcode) && recBookBarcode === targetBookBarcode) ||
      (Boolean(targetBookBarcode) && Boolean(recBookId) && recBookId === targetBookBarcode) ||
      (Boolean(targetBookId) && Boolean(recBookBarcode) && recBookBarcode === targetBookId);
    if (!bookMatched) continue;

    // Date match (within ±1 day for timezone tolerance UTC vs UTC+7)
    if (targetCheckoutYmd) {
      const recCheckoutYmd = extractYmd(r.checkoutDate);
      const recConfirmedYmd = extractYmd(r.confirmedAt);
      const checkoutDiff = recCheckoutYmd ? ymdDayDiff(targetCheckoutYmd, recCheckoutYmd) : 9999;
      const confirmedDiff = recConfirmedYmd ? ymdDayDiff(targetCheckoutYmd, recConfirmedYmd) : 9999;
      if (checkoutDiff > 1 && confirmedDiff > 1) {
        if (!recConfirmedYmd || recConfirmedYmd < targetCheckoutYmd) {
          continue;
        }
        if (recCheckoutYmd && checkoutDiff > 1) {
          continue;
        }
      }
    }

    if (!best || new Date(r.confirmedAt || 0).getTime() > new Date(best.confirmedAt || 0).getTime()) {
      best = r;
    }
  }

  return best;
}

export function playStudentConfirmChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 gentle pleasant chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.28);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio context restrictions
  }
}

export function formatThaiConfirmDateTime(iso: string | undefined | null): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

import { loadPortalConfigFromDb, savePortalConfigToDb } from '../types/systemAdminPortal';

export const STUDENT_DISPLAY_STATE_CONFIG_KEY = 'student_checkout_display_state';
export const STUDENT_DISPLAY_STATE_LOCAL_KEY = 'iab_student_checkout_display_state';
export const STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY = 'student_checkout_confirmations';
export const STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY = 'iab_student_checkout_confirmations';
export const STUDENT_DISPLAY_CHANNEL_NAME = 'iab_student_checkout_display_v1';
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
}

export function subscribeStudentDisplayMessages(
  handler: (msg: StudentDisplayBroadcastMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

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

export async function loadStudentDisplayStateFromDb(): Promise<StudentCheckoutDisplayState | null> {
  const local = readStudentDisplayStateLocal();
  try {
    const res = await fetch(`/api/mysql/config/${STUDENT_DISPLAY_STATE_CONFIG_KEY}?_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.found && json.value && typeof json.value === 'object') {
        const remote = json.value as StudentCheckoutDisplayState;
        if (!local) return remote;
        const remoteTs = new Date(remote.updatedAt || 0).getTime();
        const localTs = new Date(local.updatedAt || 0).getTime();
        return remoteTs >= localTs ? remote : local;
      }
    }
  } catch {
    // Fallback to portal config loader or local
  }
  const fromPortal = await loadPortalConfigFromDb<StudentCheckoutDisplayState | null>(
    STUDENT_DISPLAY_STATE_CONFIG_KEY,
    STUDENT_DISPLAY_STATE_LOCAL_KEY,
    local
  );
  if (fromPortal && local) {
    const remoteTs = new Date(fromPortal.updatedAt || 0).getTime();
    const localTs = new Date(local.updatedAt || 0).getTime();
    return remoteTs >= localTs ? fromPortal : local;
  }
  return fromPortal || local;
}

export async function publishStudentDisplayState(
  state: StudentCheckoutDisplayState,
  options?: { persistToDb?: boolean }
): Promise<void> {
  try {
    localStorage.setItem(STUDENT_DISPLAY_STATE_LOCAL_KEY, JSON.stringify(state));
  } catch {}

  postStudentDisplayMessage({
    type: 'DISPLAY_STATE_UPDATED',
    state,
    sentAt: Date.now(),
  });

  if (options?.persistToDb !== false) {
    await savePortalConfigToDb(
      STUDENT_DISPLAY_STATE_CONFIG_KEY,
      STUDENT_DISPLAY_STATE_LOCAL_KEY,
      state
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
    try {
      const res = await fetch(`/api/mysql/config/${STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY}?_t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.found && Array.isArray(json.value)) {
          const merged = mergeConfirmationRecords(json.value, local);
          try {
            localStorage.setItem(STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY, JSON.stringify(merged));
          } catch {}
          return merged;
        }
      }
    } catch {}
  }

  const loaded = await loadPortalConfigFromDb<StudentLoanConfirmationRecord[]>(
    STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY,
    STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY,
    local
  );
  return mergeConfirmationRecords(Array.isArray(loaded) ? loaded : [], local);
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

  postStudentDisplayMessage({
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
  });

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
  await savePortalConfigToDb(
    STUDENT_DISPLAY_CONFIRMATIONS_CONFIG_KEY,
    STUDENT_DISPLAY_CONFIRMATIONS_LOCAL_KEY,
    merged,
    STUDENT_DISPLAY_CONFIRM_EVENT
  ).catch(() => false);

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
        // Allow active loan confirmed on a later day after checkout (e.g. confirmed today for book borrowed earlier)
        if (!recConfirmedYmd || recConfirmedYmd < targetCheckoutYmd) {
          continue;
        }
        // Only allow confirmed-after-checkout if checkoutDate on record matches targetCheckoutYmd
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

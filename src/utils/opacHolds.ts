import { formatAccessionNo } from '../components/Marc21Generator';
import { broadcastRealtimeNotificationRefresh } from './chatSound';

export interface OpacHoldsSummary {
  holdMaxDays: number;
  copyHoldCounts: Record<string, number>;
  bibHoldCounts: Record<string, number>;
  myHolds: Array<{
    holdid: number;
    bibid: number;
    copyid: number;
    hold_begin_dt: string;
  }>;
  memberMaxReservations: Record<string, number>;
  defaultMaxReservations: number;
}

export const EMPTY_OPAC_HOLDS_SUMMARY: OpacHoldsSummary = {
  holdMaxDays: 7,
  copyHoldCounts: {},
  bibHoldCounts: {},
  myHolds: [],
  memberMaxReservations: {},
  defaultMaxReservations: 3,
};

function hashStringToPositiveInt(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

/**
 * Mirrors server/opacMemberPortal.ts resolveBookNumericIds so OPAC UI can match
 * biblio_hold counts and member holds to exact copies with zero extra DB queries.
 */
export function computeClientBookNumericIds(book: any): { bibid: number; copyid: number } {
  const accRaw = formatAccessionNo(book?.accession_no) || String(book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = 0;
  if (digits.length > 0 && digits.length <= 8) {
    copyid = parseInt(digits, 10);
  }
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = hashStringToPositiveInt(String(book?.id || accRaw || '0'));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid)
    .trim()
    .toLowerCase();
  const bibid = book?.isbn || book?.title ? hashStringToPositiveInt(bibKey) : copyid;
  return { bibid, copyid };
}

export function getCopyActiveHoldCount(summary: OpacHoldsSummary, book: any): number {
  const { bibid, copyid } = computeClientBookNumericIds(book);
  const pairCount = summary.copyHoldCounts[`${bibid}_${copyid}`];
  if (typeof pairCount === 'number') return pairCount;
  const copyOnly = summary.copyHoldCounts[`c_${copyid}`];
  if (typeof copyOnly === 'number') return copyOnly;
  return 0;
}

export function isBookReservedByCurrentMember(summary: OpacHoldsSummary, book: any): boolean {
  if (!summary.myHolds || summary.myHolds.length === 0) return false;
  const { bibid, copyid } = computeClientBookNumericIds(book);
  return summary.myHolds.some(
    (h) => Number(h.copyid) === copyid || (bibid > 0 && Number(h.bibid) === bibid)
  );
}

export function isCopyReservedByCurrentMember(summary: OpacHoldsSummary, copy: any): boolean {
  if (!summary.myHolds || summary.myHolds.length === 0) return false;
  const { bibid, copyid } = computeClientBookNumericIds(copy);
  return summary.myHolds.some(
    (h) => Number(h.copyid) === copyid || (bibid > 0 && Number(h.bibid) === bibid)
  );
}

export function getMemberMaxReservationsForBook(summary: OpacHoldsSummary, book: any): number {
  const resType = String(book?.resource_type || 'หนังสือทั่วไป').trim().toLowerCase();
  if (resType && summary.memberMaxReservations[resType] !== undefined) {
    return summary.memberMaxReservations[resType];
  }
  for (const [k, v] of Object.entries(summary.memberMaxReservations || {})) {
    if (k && (resType.includes(k) || k.includes(resType))) {
      return v;
    }
  }
  return summary.defaultMaxReservations ?? 3;
}

export async function fetchOpacHoldsSummary(memberToken?: string | null): Promise<OpacHoldsSummary> {
  try {
    const headers: Record<string, string> = {};
    if (memberToken) {
      headers.Authorization = `Bearer ${memberToken}`;
    }
    const res = await fetch('/api/auth/admin/opac-holds-summary', { headers });
    if (!res.ok) return EMPTY_OPAC_HOLDS_SUMMARY;
    const json = await res.json();
    if (!json?.success) return EMPTY_OPAC_HOLDS_SUMMARY;
    return {
      holdMaxDays: Number(json.holdMaxDays || 7),
      copyHoldCounts: json.copyHoldCounts || {},
      bibHoldCounts: json.bibHoldCounts || {},
      myHolds: Array.isArray(json.myHolds) ? json.myHolds : [],
      memberMaxReservations: json.memberMaxReservations || {},
      defaultMaxReservations: Number(json.defaultMaxReservations ?? 3),
    };
  } catch {
    return EMPTY_OPAC_HOLDS_SUMMARY;
  }
}

export interface MemberReserveResult {
  ok: boolean;
  unauthorized?: boolean;
  isOnShelf?: boolean;
  holdMaxDays?: number;
  expiresAt?: string;
  error?: string;
  reservation?: any;
}

export async function requestMemberSelfReserve(
  memberToken: string,
  book: any
): Promise<MemberReserveResult> {
  try {
    const res = await fetch('/api/auth/admin/member-reserve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${memberToken}`,
      },
      body: JSON.stringify({
        bookId: String(book?.id || ''),
        barcode: String(book?.barcode || ''),
        accession_no: String(book?.accession_no || ''),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      return {
        ok: false,
        unauthorized: true,
        error: json.error || 'กรุณาเข้าสู่ระบบสมาชิกก่อนทำการจองหนังสือ',
      };
    }
    if (!res.ok || !json.success) {
      return {
        ok: false,
        error: json.error || 'ไม่สามารถจองหนังสือรายการนี้ได้',
      };
    }
    try {
      broadcastRealtimeNotificationRefresh('all');
      window.dispatchEvent(new CustomEvent('iab_opac_holds_updated'));
    } catch {}
    return {
      ok: true,
      isOnShelf: Boolean(json.is_on_shelf),
      holdMaxDays: Number(json.hold_max_days || 7),
      expiresAt: String(json.reservation?.expires_at || ''),
      reservation: json.reservation,
    };
  } catch {
    return {
      ok: false,
      error: 'เกิดข้อผิดพลาดในการเชื่อมต่อขณะทำการจองหนังสือ',
    };
  }
}

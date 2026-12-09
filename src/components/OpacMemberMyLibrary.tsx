import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookMarked,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Heart,
  History,
  Lock,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  RotateCw,
  Search,
  Trash2,
  User,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { resolveStaffAvatarSrc } from '../utils/staffAvatars';
import {
  OPAC_MY_LIST_EVENT,
  OpacMyListEntry,
  readOpacMyList,
  removeOpacMyListItem,
} from '../utils/opacMyList';
export interface OpacCatalogBook {
  id: string;
  title: string;
  author?: string;
  category?: string;
  call_number?: string;
  cover_image?: string;
  [key: string]: any;
}

export interface OpacMemberProfile {
  mbrid: number;
  barcode_nmbr: string;
  username: string;
  pre_name: string;
  first_name: string;
  last_name: string;
  nickname?: string;
  fullName: string;
  classification: number;
  classifyDescription: string;
  class_name: string;
  degree: string;
  academy: string;
  email: string;
  home_phone: string;
  address?: string;
  image_url: string;
  is_active: string;
  create_dt: string;
  last_activity_dt: string;
  expdate?: string;
  expired_dt: string;
}

export interface OpacMemberSession {
  token: string;
  expiresAt: number;
  member: OpacMemberProfile;
}

interface ActiveLoanItem {
  book_id: string;
  title: string;
  subtitle: string;
  author: string;
  isbn: string;
  call_number: string;
  barcode: string;
  accession_no: string;
  category: string;
  resource_type: string;
  cover_image: string;
  checkout_date: string;
  due_date: string;
  days_remaining: number;
  overdue_days: number;
  daily_fine_rate: number;
  estimated_fine: number;
  renewal_count: number;
  renewal_limit: number;
  loan_days: number;
  held_by_others: boolean;
  other_hold_count: number;
  can_renew: boolean;
  renew_blocked_reason: string;
}

interface ReservationItem {
  id?: string;
  holdid: number;
  bibid?: number;
  copyid?: number;
  book_id: string;
  barcode: string;
  title: string;
  author: string;
  call_number: string;
  cover_image: string;
  checkout_date: string;
  due_date: string;
  pickup_due_date?: string;
  pickup_days_remaining?: number;
  is_checked_out?: boolean;
  book_status?: string;
  hold_begin_dt: string;
  queue_position: number;
  total_in_queue: number;
}

interface BorrowingHistoryItem {
  id: string;
  book_id: string;
  bibid: number;
  copyid: number;
  title: string;
  author: string;
  call_number: string;
  barcode: string;
  cover_image: string;
  status_cd: string;
  status_label: string;
  borrowed_at: string;
  due_date: string;
  returned_at: string;
  renewal_count: number;
  borrow_times: number;
}

interface OverdueHistoryItem {
  id: string;
  source: 'active_overdue' | 'returned_late' | 'fine_record';
  book_id: string;
  paid_at: string;
  fee_type: 'ค่าปรับ' | 'เครดิต' | 'ค่าปรับหนังสือหาย/ชำรุด';
  book_title: string;
  book_detail: string;
  due_date: string;
  overdue_days: number;
  fine_amount: number;
  payment_status: 'ชำระแล้ว' | 'ค้างชำระ';
  created_at?: string;
}

interface UsageHistoryItem {
  id: string;
  type: 'attendance' | 'computer';
  timestamp: string;
  endedAt: string;
  stationId: string;
  purpose: string;
  status: string;
  durationMinutes: number | null;
}

interface MemberLibraryPayload {
  member: OpacMemberProfile;
  activeLoans: ActiveLoanItem[];
  reservations: ReservationItem[];
  borrowingHistory: BorrowingHistoryItem[];
  overdueHistory: OverdueHistoryItem[];
  usageHistory: UsageHistoryItem[];
  summary: {
    activeLoansCount: number;
    overdueActiveCount: number;
    totalBorrowingsCount: number;
    totalOverdueHistoryCount: number;
    totalUsageCount: number;
    reservationsCount: number;
    fineBalance: number;
  };
}

interface MemberEbookLoanSummary {
  id: string;
  book_id: string;
  due_date: string;
  borrowed_at: string;
  returned_at?: string | null;
  status: string;
  read_count: number;
  renewal_count?: number;
  ebook?: {
    file_name?: string;
    tag_856_label?: string;
  } | null;
}

interface OpacMemberMyLibraryProps {
  memberSession: OpacMemberSession | null;
  onLoginSuccess: (session: OpacMemberSession) => void;
  onLogout: () => void;
  books: OpacCatalogBook[];
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  onOpenBookDetail?: (book: any) => void;
  onRenewSuccess?: () => void;
  onOpenMemberProfile?: (tab?: 'personal' | 'id_card' | 'login_history' | 'edit_history') => void;
  ebookLoans?: MemberEbookLoanSummary[];
  onOpenEbookReader?: (item: { bookId: string; title: string; author?: string; dueDate?: string }) => void;
  onReturnEbook?: (bookId: string) => Promise<void>;
  activeSubTab?: MyLibraryTab | 'my_list';
  onChangeSubTab?: (tab: MyLibraryTab | 'my_list') => void;
}

type MyLibraryTab =
  | 'active_loans'
  | 'reservations'
  | 'borrowing_history'
  | 'overdue_history'
  | 'usage_history';

function formatDisplayDate(raw: string | undefined | null, isEn: boolean, includeTime = false): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return s.slice(0, 10);
  if (includeTime) {
    return dt.toLocaleString(isEn ? 'en-GB' : 'th-TH', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function getInitials(name: string): string {
  const cleaned = String(name || '').trim();
  if (!cleaned) return 'M';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export const OpacMemberMyLibrary: React.FC<OpacMemberMyLibraryProps> = ({
  memberSession,
  onLoginSuccess,
  onLogout,
  books,
  resolvedAccent,
  uiLang,
  onOpenBookDetail,
  onRenewSuccess,
  onOpenMemberProfile,
  ebookLoans = [],
  onOpenEbookReader,
  onReturnEbook,
  activeSubTab,
  onChangeSubTab,
}) => {
  const isEn = uiLang === 'en';

  // Login form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Logged-in My Library state
  const [activeTab, setActiveTab] = useState<MyLibraryTab>(
    activeSubTab && activeSubTab !== 'my_list' ? activeSubTab : 'active_loans'
  );
  const [libraryData, setLibraryData] = useState<MemberLibraryPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Renewal, reservation & My List state
  const [renewingBookId, setRenewingBookId] = useState<string | null>(null);
  const [confirmingHoldId, setConfirmingHoldId] = useState<number | null>(null);
  const [cancelingHoldId, setCancelingHoldId] = useState<number | null>(null);
  const [showMyListPanel, setShowMyListPanel] = useState<boolean>(activeSubTab === 'my_list');

  useEffect(() => {
    if (!activeSubTab) return;
    if (activeSubTab === 'my_list') {
      setShowMyListPanel(true);
    } else {
      setActiveTab(activeSubTab);
      setShowMyListPanel(false);
    }
  }, [activeSubTab]);
  const [myListEntries, setMyListEntries] = useState<OpacMyListEntry[]>(() => readOpacMyList());
  const [reservingBookKey, setReservingBookKey] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const syncList = () => setMyListEntries(readOpacMyList());
    syncList();
    window.addEventListener(OPAC_MY_LIST_EVENT, syncList);
    window.addEventListener('focus', syncList);
    return () => {
      window.removeEventListener(OPAC_MY_LIST_EVENT, syncList);
      window.removeEventListener('focus', syncList);
    };
  }, []);

  // Table filter states
  const [historySearch, setHistorySearch] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'all' | 'book' | 'ebook'>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all');
  const [usageTypeFilter, setUsageTypeFilter] = useState<'all' | 'attendance' | 'computer'>('all');

  const bookMapById = useMemo(() => {
    const map = new Map<string, OpacCatalogBook>();
    for (const b of books) {
      if (b?.id) map.set(String(b.id), b);
    }
    return map;
  }, [books]);

  const fetchMemberLibrary = useCallback(async () => {
    if (!memberSession?.token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/auth/admin/member-library', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${memberSession.token}`,
          Accept: 'application/json',
        },
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(
          json.error ||
            (isEn ? 'Unable to load My Library records.' : 'ไม่สามารถโหลดข้อมูลห้องสมุดของฉันได้')
        );
      }
      setLibraryData({
        member: json.member,
        activeLoans: Array.isArray(json.activeLoans) ? json.activeLoans : [],
        reservations: Array.isArray(json.reservations) ? json.reservations : [],
        borrowingHistory: Array.isArray(json.borrowingHistory) ? json.borrowingHistory : [],
        overdueHistory: Array.isArray(json.overdueHistory) ? json.overdueHistory : [],
        usageHistory: Array.isArray(json.usageHistory) ? json.usageHistory : [],
        summary: json.summary || {
          activeLoansCount: 0,
          overdueActiveCount: 0,
          totalBorrowingsCount: 0,
          totalOverdueHistoryCount: 0,
          totalUsageCount: 0,
          reservationsCount: 0,
          fineBalance: 0,
        },
      });
    } catch (err: any) {
      setLoadError(
        err?.message ||
          (isEn ? 'Failed to connect to the library server.' : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่')
      );
    } finally {
      setLoading(false);
    }
  }, [memberSession?.token, isEn, onLogout]);

  useEffect(() => {
    if (memberSession?.token) {
      fetchMemberLibrary();
    } else {
      setLibraryData(null);
      setActionBanner(null);
    }
  }, [memberSession?.token, fetchMemberLibrary]);

  const handleMemberLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      setLoginError(
        isEn
          ? 'Please enter both your Member ID / Barcode and password.'
          : 'กรุณากรอกรหัสสมาชิก (Barcode/รหัสนักเรียน) และรหัสผ่านให้ครบถ้วน'
      );
      return;
    }

    setLoginLoading(true);
    try {
      const res = await fetch('/api/auth/admin/member-login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ identifier: cleanId, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !json.token || !json.member) {
        setLoginError(
          json.error ||
            (res.status >= 500
              ? isEn
                ? `Authentication server temporarily unavailable (HTTP ${res.status}). Please try again.`
                : `เซิร์ฟเวอร์ตรวจสอบสิทธิ์ไม่พร้อมใช้งานชั่วคราว (HTTP ${res.status}) กรุณาลองใหม่อีกครั้ง`
              : isEn
                ? 'Invalid member credentials.'
                : 'รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง')
        );
        return;
      }
      setPassword('');
      onLoginSuccess({
        token: String(json.token),
        expiresAt: Number(json.expiresAt || Date.now() + 12 * 3600 * 1000),
        member: json.member,
      });
    } catch {
      setLoginError(
        isEn
          ? 'Unable to reach the server. Please try again.'
          : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setLoginLoading(false);
    }
  };

  const handleRequestRenewal = async (loan: ActiveLoanItem) => {
    if (!memberSession?.token || !loan.can_renew || renewingBookId) return;
    setRenewingBookId(loan.book_id);
    setActionBanner(null);
    try {
      const res = await fetch('/api/auth/admin/member-renew', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberSession.token}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ bookId: loan.book_id }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok || !json.success) {
        setActionBanner({
          type: 'error',
          message:
            json.error ||
            (isEn ? 'Could not renew this loan.' : 'ไม่สามารถยืมต่อหนังสือรายการนี้ได้'),
        });
        return;
      }

      const formattedNewDue = formatDisplayDate(json.dueDate, isEn);
      setActionBanner({
        type: 'success',
        message: isEn
          ? `Renewed "${loan.title}". New due date: ${formattedNewDue} (${json.renewalCount}/${json.renewalLimit} renewals).`
          : `ยืมต่อหนังสือ "${loan.title}" สำเร็จ กำหนดส่งคืนใหม่วันที่ ${formattedNewDue} (ยืมต่อครั้งที่ ${json.renewalCount}/${json.renewalLimit})`,
      });
      await fetchMemberLibrary();
      onRenewSuccess?.();
    } catch {
      setActionBanner({
        type: 'error',
        message: isEn
          ? 'Network error while requesting renewal.'
          : 'เกิดข้อผิดพลาดในการเชื่อมต่อขณะยืมต่อหนังสือ',
      });
    } finally {
      setRenewingBookId(null);
    }
  };

  const handleCancelReservation = async (reservation: ReservationItem) => {
    if (!memberSession?.token || cancelingHoldId) return;
    setCancelingHoldId(reservation.holdid);
    setActionBanner(null);
    try {
      const res = await fetch('/api/auth/admin/member-cancel-hold', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberSession.token}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          holdid: reservation.holdid,
          bibid: reservation.bibid ?? undefined,
          copyid: reservation.copyid ?? undefined,
          bookTitle: reservation.title,
          bookId: reservation.book_id,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok || !json.success) {
        setActionBanner({
          type: 'error',
          message:
            json.error ||
            (isEn ? 'Could not cancel this reservation.' : 'ไม่สามารถยกเลิกรายการจองหนังสือได้'),
        });
        return;
      }

      setConfirmingHoldId(null);
      setActionBanner({
        type: 'success',
        message: isEn
          ? `Cancelled reservation for "${reservation.title}".`
          : `ยกเลิกการจองหนังสือ "${reservation.title}" เรียบร้อยแล้ว`,
      });
      await fetchMemberLibrary();
      onRenewSuccess?.();
    } catch {
      setActionBanner({
        type: 'error',
        message: isEn
          ? 'Network error while cancelling reservation.'
          : 'เกิดข้อผิดพลาดในการเชื่อมต่อขณะยกเลิกการจองหนังสือ',
      });
    } finally {
      setCancelingHoldId(null);
    }
  };

  const handleReserveFromMyList = async (entry: OpacMyListEntry, matchedBook?: OpacCatalogBook) => {
    if (!memberSession || reservingBookKey) return;
    const targetBookId = String(matchedBook?.id || entry.bookId || entry.key || '').trim();
    const targetTitle = String(matchedBook?.title || entry.title || targetBookId).trim();
    if (!targetBookId) return;

    setReservingBookKey(entry.key);
    setActionBanner(null);
    try {
      const res = await fetch('/api/auth/admin/member-reserve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberSession.token}`,
        },
        body: JSON.stringify({
          bookId: targetBookId,
          barcode: matchedBook?.barcode || entry.barcode || '',
          accession_no: matchedBook?.accession_no || entry.accession_no || '',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok || !json.success) {
        setActionBanner({
          type: 'error',
          message:
            json.error ||
            (isEn ? 'Could not reserve this book.' : 'ไม่สามารถจองหนังสือรายการนี้ได้'),
        });
        return;
      }

      setActionBanner({
        type: 'success',
        message: isEn
          ? `Reserved "${targetTitle}" successfully.`
          : `จองหนังสือ "${targetTitle}" เรียบร้อยแล้ว (ตรวจสอบได้ที่แท็บการจองหนังสือ)`,
      });
      await fetchMemberLibrary();
      onRenewSuccess?.();
    } catch {
      setActionBanner({
        type: 'error',
        message: isEn
          ? 'Network error while reserving book.'
          : 'เกิดข้อผิดพลาดในการเชื่อมต่อขณะทำรายการจองหนังสือ',
      });
    } finally {
      setReservingBookKey(null);
    }
  };

  const resolvedMyListItems = useMemo(() => {
    const reservedIds = new Set(
      (libraryData?.reservations || []).map((r) => String(r.book_id || '').trim()).filter(Boolean)
    );
    const reservedTitles = new Set(
      (libraryData?.reservations || [])
        .map((r) => String(r.title || '').trim().toLowerCase())
        .filter(Boolean)
    );

    return myListEntries.map((entry) => {
      const matchedBook =
        bookMapById.get(entry.bookId) ||
        bookMapById.get(entry.key) ||
        books.find(
          (b) =>
            (entry.accession_no && String(b.accession_no || '') === entry.accession_no) ||
            (entry.barcode && String(b.barcode || '') === entry.barcode) ||
            (entry.title &&
              String(b.title || '').trim().toLowerCase() === entry.title.trim().toLowerCase())
        );

      const title = String(matchedBook?.title || entry.title || 'หนังสือในลิสต์ของฉัน').trim();
      const author = String(matchedBook?.author || entry.author || '-').trim();
      const cover = String(matchedBook?.cover_image || entry.cover_image || '').trim();
      const callNumber = String(matchedBook?.call_number || entry.call_number || '').trim();
      const storageLocation = String(
        matchedBook?.storage_location || matchedBook?.category || entry.storage_location || ''
      ).trim();
      const resolvedId = String(matchedBook?.id || entry.bookId || entry.key);
      const isAlreadyReserved =
        reservedIds.has(resolvedId) ||
        (title.length > 0 && reservedTitles.has(title.toLowerCase()));

      return {
        entry,
        matchedBook,
        title,
        author,
        cover,
        callNumber,
        storageLocation,
        resolvedId,
        isAlreadyReserved,
      };
    });
  }, [myListEntries, bookMapById, books, libraryData?.reservations]);

  const handleOpenBook = (bookId: string) => {
    if (!bookId || !onOpenBookDetail) return;
    const found = bookMapById.get(bookId);
    if (found) onOpenBookDetail(found);
  };

  type CombinedBorrowingHistoryRow = BorrowingHistoryItem & {
    item_kind: 'book' | 'ebook';
    ebook_status?: string;
  };

  const combinedBorrowingHistory = useMemo<CombinedBorrowingHistoryRow[]>(() => {
    const physicalRows: CombinedBorrowingHistoryRow[] = (libraryData?.borrowingHistory || []).map((item) => ({
      ...item,
      item_kind: 'book',
    }));

    const ebookBorrowCountByBook = new Map<string, number>();
    for (const eb of ebookLoans || []) {
      const bid = String(eb.book_id || '');
      ebookBorrowCountByBook.set(bid, (ebookBorrowCountByBook.get(bid) || 0) + 1);
    }

    const ebookRows: CombinedBorrowingHistoryRow[] = (ebookLoans || []).map((eb) => {
      const matchedBook = bookMapById.get(String(eb.book_id || ''));
      const statusLower = String(eb.status || '').toLowerCase();
      const isReturned = statusLower === 'returned' || statusLower === 'expired' || Boolean(eb.returned_at);
      return {
        id: `ebook_hist_${eb.id}`,
        book_id: eb.book_id,
        bibid: 0,
        copyid: 0,
        title:
          matchedBook?.title ||
          eb.ebook?.file_name?.replace(/\.pdf$/i, '') ||
          `E-book (${eb.book_id})`,
        author: matchedBook?.author || '',
        call_number: matchedBook?.call_number || '',
        barcode: String(matchedBook?.accession_no || matchedBook?.barcode || eb.book_id),
        cover_image: matchedBook?.cover_image || '',
        status_cd: isReturned ? 'returned' : Number(eb.renewal_count || 0) > 0 ? 'rnw' : 'out',
        status_label:
          statusLower === 'expired'
            ? isEn
              ? 'Auto-returned'
              : 'คืนอัตโนมัติ'
            : isReturned
              ? isEn
                ? 'Returned'
                : 'คืนแล้ว'
              : isEn
                ? 'Active'
                : 'กำลังยืม',
        borrowed_at: eb.borrowed_at || '',
        due_date: eb.due_date || '',
        returned_at: eb.returned_at || (statusLower === 'expired' ? eb.due_date || '' : ''),
        renewal_count: Number(eb.renewal_count || 0),
        borrow_times: ebookBorrowCountByBook.get(String(eb.book_id || '')) || 1,
        item_kind: 'ebook',
        ebook_status: statusLower,
      };
    });

    return [...physicalRows, ...ebookRows].sort((a, b) => {
      const ta = a.borrowed_at ? new Date(a.borrowed_at.replace(' ', 'T')).getTime() : 0;
      const tb = b.borrowed_at ? new Date(b.borrowed_at.replace(' ', 'T')).getTime() : 0;
      return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
    });
  }, [libraryData?.borrowingHistory, ebookLoans, bookMapById, isEn]);

  const filteredBorrowingHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return combinedBorrowingHistory.filter((item) => {
      if (historyTypeFilter !== 'all' && item.item_kind !== historyTypeFilter) {
        return false;
      }
      if (historyStatusFilter !== 'all') {
        if (historyStatusFilter === 'returned') {
          if (!item.returned_at && item.status_cd !== 'returned' && item.status_cd !== 'crt' && item.status_cd !== 'in') {
            return false;
          }
        } else if (historyStatusFilter === 'out') {
          if (item.returned_at || (item.status_cd !== 'out' && item.status_cd !== 'rnw')) return false;
        } else if (historyStatusFilter === 'rnw') {
          if (item.status_cd !== 'rnw' && Number(item.renewal_count || 0) <= 0) return false;
        } else if (item.status_cd !== historyStatusFilter) {
          return false;
        }
      }
      if (q) {
        const typeKeyword = item.item_kind === 'ebook' ? 'e-book ebook อีบุ๊ก หนังสืออิเล็กทรอนิกส์' : 'book หนังสือ หนังสือเล่ม';
        const hay = `${item.title} ${item.author} ${item.call_number} ${item.barcode} ${typeKeyword}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedBorrowingHistory, historySearch, historyTypeFilter, historyStatusFilter]);

  const filteredUsageHistory = useMemo(() => {
    const list = libraryData?.usageHistory || [];
    if (usageTypeFilter === 'all') return list;
    return list.filter((u) => u.type === usageTypeFilter);
  }, [libraryData?.usageHistory, usageTypeFilter]);

  // =========================================================================
  // LOGGED-OUT VIEW: Member Sign-In Gate
  // =========================================================================
  if (!memberSession) {
    return (
      <section className="max-w-4xl mx-auto py-4 sm:py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left Context Column */}
          <div className="lg:col-span-5 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-col justify-between gap-6">
            <div>
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center mb-5"
                style={{ backgroundColor: `${resolvedAccent}18`, color: resolvedAccent }}
              >
                <BookMarked className="w-5 h-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {isEn ? 'My Library' : 'ห้องสมุดของฉัน'}
              </h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {isEn
                  ? 'Sign in with your library member card to view active loans, request online renewals, and review your borrowing, overdue, and library usage records.'
                  : 'เข้าสู่ระบบด้วยบัตรสมาชิกห้องสมุด เพื่อตรวจสอบหนังสือที่กำลังยืม ขอยืมต่อออนไลน์ และดูประวัติการยืม-คืน ประวัติค้างส่ง และประวัติเข้าใช้บริการ'}
              </p>
            </div>

            <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <RotateCw className="w-4 h-4 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>
                  {isEn
                    ? 'Self-renew eligible loans when no other patron has placed a hold'
                    : 'ขอยืมต่อออนไลน์ได้ทันที สำหรับเล่มที่ไม่มีสมาชิกท่านอื่นจองต่อ'}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>
                  {isEn
                    ? 'Track due dates, overdue alerts, and past borrowing logs'
                    : 'ตรวจสอบวันครบกำหนดส่งคืน รายการค้างส่ง และประวัติการยืมทั้งหมด'}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Monitor className="w-4 h-4 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>
                  {isEn
                    ? 'Review library visit check-ins and computer station history'
                    : 'ดูประวัติการเข้าใช้บริการห้องสมุดและเครื่องคอมพิวเตอร์'}
                </span>
              </div>
            </div>
          </div>

          {/* Right Form Column */}
          <div className="lg:col-span-7 p-6 sm:p-8">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {isEn ? 'Member Sign In' : 'เข้าสู่ระบบสมาชิกห้องสมุด'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Use your library barcode / student ID and member password.'
                : 'ใช้รหัสบาร์โค้ดบัตรสมาชิก / รหัสนักเรียน และรหัสผ่านสมาชิก'}
            </p>

            <form onSubmit={handleMemberLogin} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="opac-member-identifier"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEn ? 'Member Barcode / ID / Email' : 'รหัสสมาชิก / บาร์โค้ดบัตร / อีเมล'}
                </label>
                <input
                  id="opac-member-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={isEn ? 'e.g. 10001 or member@school.ac.th' : 'เช่น 10001 หรือรหัสประจำตัวนักเรียน'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-offset-0 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor="opac-member-password"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEn ? 'Password' : 'รหัสผ่าน'}
                </label>
                <div className="relative">
                  <input
                    id="opac-member-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isEn ? 'Enter your password' : 'กรอกรหัสผ่านสมาชิก'}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-offset-0 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Tip: If you have not set a custom password, your default password is your Member Barcode.'
                    : 'หมายเหตุ: หากยังไม่เคยเปลี่ยนรหัสผ่าน รหัสผ่านเริ่มต้นคือรหัสบาร์โค้ดสมาชิกของท่าน'}
                </p>
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-2"
                >
                  <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loginLoading}
                className="w-full py-2.5 px-4 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                style={{ backgroundColor: resolvedAccent }}
              >
                {loginLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>
                  {loginLoading
                    ? isEn
                      ? 'Signing in...'
                      : 'กำลังตรวจสอบข้อมูล...'
                    : isEn
                      ? 'Sign In to My Library'
                      : 'เข้าสู่ห้องสมุดของฉัน'}
                </span>
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  // =========================================================================
  // LOGGED-IN VIEW: My Library Dashboard
  // =========================================================================
  const member = libraryData?.member || memberSession.member;
  const summary = libraryData?.summary || {
    activeLoansCount: 0,
    overdueActiveCount: 0,
    totalBorrowingsCount: 0,
    totalOverdueHistoryCount: 0,
    totalUsageCount: 0,
    reservationsCount: 0,
    fineBalance: 0,
  };

  const activeEbookCount = (ebookLoans || []).filter((l) => l.status === 'active').length;
  const totalEbookHistoryCount = (ebookLoans || []).length;

  const tabItems: Array<{ id: MyLibraryTab; label: string; count: number; icon: React.ReactNode }> = [
    {
      id: 'active_loans',
      label: isEn ? 'Active Loans & Renewals' : 'หนังสือที่กำลังยืม & ยืมต่อ',
      count: summary.activeLoansCount + activeEbookCount,
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: 'reservations',
      label: isEn ? 'My Reservations' : 'รายการจองหนังสือของฉัน',
      count: summary.reservationsCount,
      icon: <BookMarked className="w-4 h-4" />,
    },
    {
      id: 'borrowing_history',
      label: isEn ? 'Borrowing History' : 'ประวัติการยืม-คืน',
      count: summary.totalBorrowingsCount + totalEbookHistoryCount,
      icon: <History className="w-4 h-4" />,
    },
    {
      id: 'overdue_history',
      label: isEn ? 'Overdue History' : 'ประวัติค้างส่ง / เกินกำหนด',
      count: summary.totalOverdueHistoryCount,
      icon: <AlertTriangle className="w-4 h-4" />,
    },
    {
      id: 'usage_history',
      label: isEn ? 'Usage History' : 'ประวัติเข้าใช้บริการ',
      count: summary.totalUsageCount,
      icon: <UserCheck className="w-4 h-4" />,
    },
  ];

  const renderReservationRow = (r: ReservationItem) => {
    const clickableBook = Boolean(r.book_id && bookMapById.has(r.book_id));
    const hasCover = Boolean(r.cover_image && r.cover_image.trim() !== '' && r.cover_image !== '-');
    const isConfirming = confirmingHoldId === r.holdid;
    const isCanceling = cancelingHoldId === r.holdid;

    return (
      <div
        key={r.id || `hold_${r.holdid}`}
        className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="flex items-start gap-4 min-w-0">
          {hasCover ? (
            <img
              src={r.cover_image}
              alt={r.title}
              referrerPolicy="no-referrer"
              className="w-16 h-22 sm:w-[70px] sm:h-24 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
            />
          ) : (
            <div className="w-16 h-22 sm:w-[70px] sm:h-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
              <BookMarked className="w-6 h-6" />
            </div>
          )}

          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {clickableBook ? (
                <button
                  type="button"
                  onClick={() => handleOpenBook(r.book_id)}
                  className="text-left font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 hover:underline line-clamp-2 cursor-pointer"
                >
                  {r.title}
                </button>
              ) : (
                <h4 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 line-clamp-2">
                  {r.title}
                </h4>
              )}
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                <span className="text-slate-400 dark:text-slate-500">
                  {isEn ? 'Author' : 'ผู้แต่ง'}:{' '}
                </span>
                <span className="font-medium">{r.author || '-'}</span>
              </span>
              <span>
                <span className="text-slate-400 dark:text-slate-500">
                  {isEn ? 'Barcode' : 'บาร์โค้ด'}:{' '}
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  {r.barcode || '-'}
                </span>
              </span>
              <span>
                <span className="text-slate-400 dark:text-slate-500">
                  {isEn ? 'Call No.' : 'เลขเรียกหนังสือ'}:{' '}
                </span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {r.call_number || '-'}
                </span>
              </span>
            </div>

            <div className="pt-0.5 text-xs flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span className="text-slate-600 dark:text-slate-300">
                {isEn ? 'Pickup Deadline' : 'กำหนดรับหนังสือ'}:{' '}
                <strong className="font-semibold text-slate-800 dark:text-slate-100">
                  {r.pickup_due_date ? formatDisplayDate(r.pickup_due_date, isEn) : '-'}
                </strong>
              </span>
              {r.pickup_due_date && typeof r.pickup_days_remaining === 'number' && (
                <>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`font-semibold ${
                      r.pickup_days_remaining < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : r.pickup_days_remaining <= 2
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {r.pickup_days_remaining > 0
                      ? isEn
                        ? `${r.pickup_days_remaining} day${r.pickup_days_remaining === 1 ? '' : 's'} left to pick up`
                        : `เหลือเวลาอีก ${r.pickup_days_remaining} วัน`
                      : r.pickup_days_remaining === 0
                        ? isEn
                          ? 'Pickup due today'
                          : 'ครบกำหนดรับหนังสือวันนี้'
                        : isEn
                          ? `Pickup overdue by ${Math.abs(r.pickup_days_remaining)} day${Math.abs(r.pickup_days_remaining) === 1 ? '' : 's'}`
                          : `เกินกำหนดรับแล้ว ${Math.abs(r.pickup_days_remaining)} วัน`}
                  </span>
                </>
              )}
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                {isEn ? 'Reserved' : 'วันที่จอง'}:{' '}
                <strong className="font-semibold text-slate-800 dark:text-slate-100">
                  {formatDisplayDate(r.hold_begin_dt, isEn)}
                </strong>
              </span>
            </div>

            <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span className="font-semibold text-indigo-700 dark:text-indigo-400">
                {isEn
                  ? `Queue #${r.queue_position} of ${r.total_in_queue}`
                  : `ลำดับคิวที่ ${r.queue_position} / ${r.total_in_queue}`}
              </span>
              {r.book_status && (
                <>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`font-medium ${
                      r.is_checked_out
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {r.is_checked_out
                      ? isEn
                        ? 'Currently checked out'
                        : 'สถานะเล่ม: กำลังถูกยืม (รอคืน)'
                      : isEn
                        ? `Shelf status: ${r.book_status}`
                        : `สถานะเล่ม: ${r.book_status}`}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0">
          {isConfirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => handleCancelReservation(r)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {isCanceling ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <XCircle className="w-4 h-4" />
                )}
                <span>
                  {isCanceling
                    ? isEn
                      ? 'Cancelling...'
                      : 'กำลังยกเลิก...'
                    : isEn
                      ? 'Confirm Cancel'
                      : 'ยืนยันยกเลิกการจอง'}
                </span>
              </button>
              <button
                type="button"
                disabled={isCanceling}
                onClick={() => setConfirmingHoldId(null)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {isEn ? 'Keep' : 'ไม่ยกเลิก'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={Boolean(cancelingHoldId)}
              onClick={() => setConfirmingHoldId(r.holdid)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/40 hover:bg-rose-600 hover:border-rose-600 text-rose-700 dark:text-rose-300 hover:text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <XCircle className="w-4 h-4" />
              <span>{isEn ? 'Cancel Reservation' : 'ยกเลิกการจอง'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-6">
      {/* Compact Member Profile Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          {resolveStaffAvatarSrc(memberSession.member.image_url || member.image_url) ? (
            <img
              src={resolveStaffAvatarSrc(memberSession.member.image_url || member.image_url) || undefined}
              alt={memberSession.member.fullName || member.fullName}
              className="w-14 h-14 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center font-bold text-lg text-white shrink-0"
              style={{ backgroundColor: resolvedAccent }}
            >
              {getInitials(memberSession.member.fullName || member.fullName)}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 truncate">
              {memberSession.member.fullName || member.fullName}
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {member.barcode_nmbr || `#${member.mbrid}`}
              </span>
              <span aria-hidden="true">·</span>
              <span>{member.classifyDescription}</span>
              {member.degree && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{member.degree}</span>
                </>
              )}
              {(member.expdate || member.expired_dt) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {isEn ? 'Valid until' : 'หมดอายุ'} {formatDisplayDate(member.expdate || member.expired_dt, isEn)}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenMemberProfile && (
            <button
              type="button"
              onClick={() => onOpenMemberProfile('personal')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <User className="w-4 h-4" />
              <span>{isEn ? 'My Profile' : 'โปรไฟล์ของฉัน'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const next = !showMyListPanel;
              setShowMyListPanel(next);
              onChangeSubTab?.(next ? 'my_list' : activeTab);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              showMyListPanel
                ? 'text-white border-transparent'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
            style={showMyListPanel ? { backgroundColor: resolvedAccent } : undefined}
          >
            <Bookmark className={`w-4 h-4 ${showMyListPanel ? 'fill-current' : ''}`} />
            <span>{isEn ? 'My List' : 'ลิสต์ของฉัน'}</span>
            {resolvedMyListItems.length > 0 && (
              <span
                className={`text-xs font-bold tabular-nums px-1.5 py-0.5 rounded-md ${
                  showMyListPanel
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {resolvedMyListItems.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={fetchMemberLibrary}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Refresh' : 'รีเฟรช'}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{isEn ? 'Sign Out' : 'ออกจากระบบ'}</span>
          </button>
        </div>
      </div>

      {/* 4-Metric Hairline Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isEn ? 'Active Loans' : 'หนังสือที่กำลังยืมอยู่'}
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {summary.activeLoansCount + activeEbookCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activeEbookCount > 0
              ? isEn
                ? `${summary.activeLoansCount} book(s) · ${activeEbookCount} E-book(s)`
                : `หนังสือ ${summary.activeLoansCount} เล่ม · E-book ${activeEbookCount} เล่ม`
              : summary.reservationsCount > 0
                ? isEn
                  ? `${summary.reservationsCount} active hold(s)`
                  : `กำลังจองอยู่ ${summary.reservationsCount} รายการ`
                : isEn
                  ? 'Current checked-out items'
                  : 'รายการยืมที่ยังไม่ส่งคืน'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isEn ? 'Overdue & Fines' : 'เกินกำหนดส่ง / ค่าปรับค้าง'}
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold tabular-nums ${
              summary.overdueActiveCount > 0 || summary.fineBalance > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {summary.overdueActiveCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.fineBalance > 0
              ? `${isEn ? 'Account balance' : 'ยอดค่าปรับค้างชำระ'} ฿${summary.fineBalance.toFixed(2)}`
              : isEn
                ? 'No outstanding fine balance'
                : 'ไม่มียอดค่าปรับค้างชำระ'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isEn ? 'Borrowing Records' : 'ประวัติการยืม-คืนทั้งหมด'}
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {summary.totalBorrowingsCount + totalEbookHistoryCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {totalEbookHistoryCount > 0
              ? isEn
                ? `${summary.totalBorrowingsCount} book(s) · ${totalEbookHistoryCount} E-book(s)`
                : `หนังสือ ${summary.totalBorrowingsCount} · E-book ${totalEbookHistoryCount} รายการ`
              : isEn
                ? `${summary.totalOverdueHistoryCount} overdue log(s)`
                : `ประวัติค้างส่ง ${summary.totalOverdueHistoryCount} รายการ`}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isEn ? 'Library Visits & PC' : 'เข้าใช้บริการห้องสมุด'}
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {summary.totalUsageCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isEn ? 'Attendance & computer logs' : 'สถิติเช็กอินและใช้คอมพิวเตอร์'}
          </div>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {actionBanner && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-sm flex items-start justify-between gap-3 ${
            actionBanner.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2">
            {actionBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{actionBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            {isEn ? 'Dismiss' : 'ปิด'}
          </button>
        </div>
      )}

      {/* MY LIST PANEL (ลิสต์ของฉัน — แสดงรายการจากปุ่ม บันทึก และ ทรัพยากรของฉัน พร้อมปุ่มจองหนังสือ) */}
      {showMyListPanel && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bookmark className="w-4 h-4" style={{ color: resolvedAccent }} />
                <span>
                  {isEn ? 'My List' : 'ลิสต์ของฉัน'} ({resolvedMyListItems.length})
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn
                  ? 'Books saved from Save and My Resources buttons'
                  : 'รายการหนังสือที่ท่านบันทึกไว้จากปุ่ม บันทึก และ ทรัพยากรของฉัน'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowMyListPanel(false);
                onChangeSubTab?.(activeTab);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
            >
              {isEn ? 'Close' : 'ปิดหน้าต่าง'}
            </button>
          </div>

          {resolvedMyListItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Bookmark className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {isEn ? 'Your list is empty' : 'ยังไม่มีหนังสือในลิสต์ของฉัน'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Click Save or My List on any book page to bookmark it here.'
                  : 'กดปุ่ม "บันทึก" หรือ "ทรัพยากรของฉัน" ที่หน้ารายละเอียดหนังสือเพื่อเก็บไว้จองหรืออ่านภายหลัง'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {resolvedMyListItems.map(
                ({
                  entry,
                  matchedBook,
                  title,
                  author,
                  cover,
                  callNumber,
                  storageLocation,
                  isAlreadyReserved,
                }) => {
                  const hasValidCover =
                    Boolean(cover) && cover !== '-' && cover !== 'null' && cover !== 'undefined';
                  const isReserving = reservingBookKey === entry.key;

                  return (
                    <div
                      key={entry.key}
                      className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (matchedBook && onOpenBookDetail) onOpenBookDetail(matchedBook);
                          }}
                          className="w-16 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                        >
                          {hasValidCover ? (
                            <img
                              src={cover}
                              alt={title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-slate-700 to-slate-900 text-white p-1.5 flex flex-col justify-center text-center">
                              <span className="text-[10px] font-bold leading-tight line-clamp-3">
                                {title}
                              </span>
                            </div>
                          )}
                        </button>

                        <div className="min-w-0 space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (matchedBook && onOpenBookDetail) onOpenBookDetail(matchedBook);
                            }}
                            className="text-left text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 hover:underline line-clamp-2 cursor-pointer"
                          >
                            {title}
                          </button>
                          <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                            {isEn ? 'Author:' : 'ผู้แต่ง:'} {author}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {callNumber && (
                              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                {callNumber}
                              </span>
                            )}
                            {callNumber && storageLocation && <span aria-hidden="true">·</span>}
                            {storageLocation && <span>{storageLocation}</span>}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-semibold">
                            {entry.savedBookmark && (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <Bookmark className="w-3 h-3 fill-current" />
                                <span>{isEn ? 'Saved' : 'บันทึก'}</span>
                              </span>
                            )}
                            {entry.savedFavorite && (
                              <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                                <Heart className="w-3 h-3 fill-current" />
                                <span>{isEn ? 'My Resources' : 'ทรัพยากรของฉัน'}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 sm:self-center">
                        {isAlreadyReserved ? (
                          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold whitespace-nowrap">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>{isEn ? 'Reserved' : 'จองแล้ว'}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(reservingBookKey)}
                            onClick={() => handleReserveFromMyList(entry, matchedBook)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold transition-opacity hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            style={{ backgroundColor: resolvedAccent }}
                          >
                            <BookMarked className="w-4 h-4" />
                            <span>
                              {isReserving
                                ? isEn
                                  ? 'Reserving...'
                                  : 'กำลังจอง...'
                                : isEn
                                  ? 'Reserve Book'
                                  : 'จองหนังสือ'}
                            </span>
                          </button>
                        )}

                        {matchedBook && onOpenBookDetail && (
                          <button
                            type="button"
                            onClick={() => onOpenBookDetail(matchedBook)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>{isEn ? 'Details' : 'ดูรายละเอียด'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const updated = removeOpacMyListItem(entry.key);
                            setMyListEntries(updated);
                          }}
                          title={isEn ? 'Remove from My List' : 'ลบออกจากลิสต์'}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span className="sr-only sm:not-sr-only">
                            {isEn ? 'Remove' : 'ลบ'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Tabbed Workspace Surface */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {/* Interactive Segmented Tab Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 pt-3 flex items-center gap-1 overflow-x-auto">
          {tabItems.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setShowMyListPanel(false);
                  onChangeSubTab?.(tab.id);
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                style={active ? { borderBottomColor: resolvedAccent, color: resolvedAccent } : undefined}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span className="tabular-nums opacity-75">({tab.count})</span>
              </button>
            );
          })}
        </div>

        {/* Loading / Error Handling */}
        {loading && !libraryData ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 flex flex-col items-center gap-3">
            <RefreshCw className="w-5 h-5 animate-spin text-slate-400" />
            <span>{isEn ? 'Loading your library records...' : 'กำลังโหลดข้อมูลห้องสมุดของฉัน...'}</span>
          </div>
        ) : loadError ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-rose-600 dark:text-rose-400">{loadError}</p>
            <button
              type="button"
              onClick={fetchMemberLibrary}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-sm font-semibold cursor-pointer"
              style={{ backgroundColor: resolvedAccent }}
            >
              <RefreshCw className="w-4 h-4" />
              <span>{isEn ? 'Retry' : 'ลองใหม่อีกครั้ง'}</span>
            </button>
          </div>
        ) : (
          <div>
            {/* TAB 1: ACTIVE LOANS & ONLINE RENEWAL */}
            {activeTab === 'active_loans' && (
              <div>
                {/* Active E-Book Loans Section (Shown only when member has active E-book loans) */}
                {(() => {
                  const activeEbooks = (ebookLoans || []).filter((l) => l.status === 'active');
                  if (activeEbooks.length === 0) return null;
                  return (
                    <div className="p-4 sm:p-5 bg-teal-50/45 dark:bg-teal-950/25 border-b border-teal-200/80 dark:border-teal-800/70 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-extrabold text-teal-900 dark:text-teal-200">
                          <BookOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                          <span>
                            {isEn
                              ? `Borrowed E-Books (${activeEbooks.length})`
                              : `E-book ที่กำลังยืมอ่าน (${activeEbooks.length} รายการ)`}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                          <Lock className="w-3 h-3" />
                          {isEn ? 'Protected In-App Reader' : 'อ่านผ่านตัวอ่านปลอดภัยในระบบ'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {activeEbooks.map((ebLoan) => {
                          const matchedBook = bookMapById.get(ebLoan.book_id);
                          const title = matchedBook?.title || `E-book (${ebLoan.book_id})`;
                          const author = matchedBook?.author || '';
                          return (
                            <div
                              key={ebLoan.id}
                              className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-teal-200/80 dark:border-teal-800/70 flex items-center justify-between gap-3 shadow-2xs"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 line-clamp-1">
                                  {title}
                                </div>
                                {author && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {author}
                                  </div>
                                )}
                                <div className="text-[11px] text-teal-700 dark:text-teal-300 font-semibold">
                                  {isEn ? 'Due:' : 'กำหนดคืน:'} {formatDisplayDate(ebLoan.due_date, isEn)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {onOpenEbookReader && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenEbookReader({
                                        bookId: ebLoan.book_id,
                                        title,
                                        author,
                                        dueDate: ebLoan.due_date,
                                      })
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer transition"
                                  >
                                    {isEn ? 'Read' : 'เปิดอ่าน'}
                                  </button>
                                )}
                                {onReturnEbook && (
                                  <button
                                    type="button"
                                    onClick={() => onReturnEbook(ebLoan.book_id)}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold cursor-pointer transition"
                                  >
                                    {isEn ? 'Return' : 'คืน'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {(libraryData?.activeLoans || []).length === 0 && (ebookLoans || []).filter((l) => l.status === 'active').length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                    <BookOpen className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      {isEn ? 'You have no active loans right now.' : 'ขณะนี้ท่านไม่มีรายการหนังสือที่กำลังยืมอยู่'}
                    </p>
                    <p className="text-xs">
                      {isEn
                        ? 'Search the OPAC catalog to discover books available in the library.'
                        : 'ท่านสามารถสืบค้นทรัพยากรสารสนเทศที่สนใจได้จากหน้าสืบค้น OPAC'}
                    </p>
                  </div>
                ) : (libraryData?.activeLoans || []).length === 0 ? null : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(libraryData?.activeLoans || []).map((loan) => {
                      const isOverdue = loan.overdue_days > 0;
                      const isDueSoon = !isOverdue && loan.days_remaining <= 2;
                      const isRenewing = renewingBookId === loan.book_id;
                      const clickableBook = bookMapById.has(loan.book_id);

                      return (
                        <div
                          key={loan.book_id}
                          className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <div className="flex items-start gap-4 min-w-0">
                            {loan.cover_image ? (
                              <img
                                src={loan.cover_image}
                                alt={loan.title}
                                referrerPolicy="no-referrer"
                                className="w-16 h-22 sm:w-[70px] sm:h-24 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
                              />
                            ) : (
                              <div className="w-16 h-22 sm:w-[70px] sm:h-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                <BookOpen className="w-6 h-6" />
                              </div>
                            )}

                            <div className="min-w-0 space-y-1.5">
                              {clickableBook ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenBook(loan.book_id)}
                                  className="text-left font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 hover:underline line-clamp-2 cursor-pointer"
                                >
                                  {loan.title}
                                </button>
                              ) : (
                                <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 line-clamp-2">
                                  {loan.title}
                                </h3>
                              )}

                              <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>
                                  <span className="text-slate-400 dark:text-slate-500">
                                    {isEn ? 'Author' : 'ผู้แต่ง'}:{' '}
                                  </span>
                                  <span className="font-medium">{loan.author || '-'}</span>
                                </span>
                                <span>
                                  <span className="text-slate-400 dark:text-slate-500">
                                    {isEn ? 'Barcode' : 'บาร์โค้ด'}:{' '}
                                  </span>
                                  <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                    {loan.barcode || loan.accession_no || '-'}
                                  </span>
                                </span>
                                <span>
                                  <span className="text-slate-400 dark:text-slate-500">
                                    {isEn ? 'Call No.' : 'เลขเรียกหนังสือ'}:{' '}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                    {loan.call_number || '-'}
                                  </span>
                                </span>
                              </div>

                              <div className="pt-0.5 text-xs flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                                <span className="text-slate-600 dark:text-slate-300">
                                  {isEn ? 'Borrowed' : 'วันที่ยืม'}:{' '}
                                  <strong className="font-semibold text-slate-800 dark:text-slate-100">
                                    {formatDisplayDate(loan.checkout_date, isEn)}
                                  </strong>
                                </span>
                                <span className="text-slate-400" aria-hidden="true">
                                  ·
                                </span>
                                <span
                                  className={`font-semibold ${
                                    isOverdue
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : isDueSoon
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {isEn ? 'Due Date' : 'กำหนดการคืน'}: {formatDisplayDate(loan.due_date, isEn)}
                                </span>
                                <span className="text-slate-400" aria-hidden="true">
                                  ·
                                </span>
                                {isOverdue ? (
                                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                                    {isEn
                                      ? `Overdue ${loan.overdue_days}d (Est. ฿${loan.estimated_fine.toFixed(2)})`
                                      : `เกินกำหนด ${loan.overdue_days} วัน (ประมาณการค่าปรับ ฿${loan.estimated_fine.toFixed(2)})`}
                                  </span>
                                ) : loan.days_remaining === 0 ? (
                                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                                    {isEn ? 'Due today' : 'ครบกำหนดส่งวันนี้'}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    {isEn ? `${loan.days_remaining} day(s) left` : `เหลือเวลาอีก ${loan.days_remaining} วัน`}
                                  </span>
                                )}
                              </div>

                              <div className="text-xs flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500 dark:text-slate-400 tabular-nums">
                                <span>
                                  {isEn ? 'Renewals' : 'จำนวนครั้งที่ยืมต่อ'}:{' '}
                                  <strong className="font-semibold text-slate-700 dark:text-slate-200">
                                    {loan.renewal_count}/{loan.renewal_limit}
                                  </strong>{' '}
                                  {isEn ? 'time(s)' : 'ครั้ง'}
                                </span>
                                <span aria-hidden="true">·</span>
                                {loan.held_by_others ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                                    <Lock className="w-3.5 h-3.5" />
                                    {isEn
                                      ? `On hold by another patron (${loan.other_hold_count} in queue) — renewal locked`
                                      : `มีสมาชิกท่านอื่นจองต่อ (${loan.other_hold_count} คิว) — ไม่สามารถยืมต่อได้`}
                                  </span>
                                ) : (
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {isEn ? 'No holds by other patrons' : 'ไม่มีผู้จองต่อ'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={!loan.can_renew || isRenewing}
                              onClick={() => handleRequestRenewal(loan)}
                              title={loan.can_renew ? undefined : loan.renew_blocked_reason}
                              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                                loan.can_renew
                                  ? 'text-white hover:opacity-95 cursor-pointer'
                                  : 'border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                              }`}
                              style={loan.can_renew ? { backgroundColor: resolvedAccent } : undefined}
                            >
                              {isRenewing ? (
                                <RefreshCw className="w-4 h-4 animate-spin" />
                              ) : loan.held_by_others ? (
                                <Lock className="w-4 h-4" />
                              ) : (
                                <RotateCw className="w-4 h-4" />
                              )}
                              <span>
                                {isRenewing
                                  ? isEn
                                    ? 'Renewing...'
                                    : 'กำลังยืมต่อ...'
                                  : loan.held_by_others
                                    ? isEn
                                      ? 'On Hold'
                                      : 'ติดจองต่อ'
                                    : isEn
                                      ? `Request Renewal (+${loan.loan_days}d)`
                                      : `ขอยืมต่อ (+${loan.loan_days} วัน)`}
                              </span>
                            </button>
                            {!loan.can_renew && loan.renew_blocked_reason && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 md:text-right max-w-[240px]">
                                {loan.renew_blocked_reason}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Member's Own Reservations Section (with cover, metadata, queue & self-cancel) */}
                {(libraryData?.reservations || []).length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40">
                    <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <BookMarked className="w-4 h-4" style={{ color: resolvedAccent }} />
                        <span>
                          {isEn ? 'My Active Holds / Reservations' : 'รายการจองหนังสือของฉัน'}
                        </span>
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          ({(libraryData?.reservations || []).length})
                        </span>
                      </h3>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      {(libraryData?.reservations || []).map((r) => renderReservationRow(r))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 1B: MY RESERVATIONS (DEDICATED VIEW) */}
            {activeTab === 'reservations' && (
              <div>
                {(libraryData?.reservations || []).length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                    <BookMarked className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      {isEn
                        ? 'You have no active book reservations right now.'
                        : 'ขณะนี้ท่านไม่มีรายการจองหนังสือในระบบ'}
                    </p>
                    <p className="text-xs">
                      {isEn
                        ? 'You can reserve books directly from the OPAC catalog search.'
                        : 'ท่านสามารถสืบค้นและกดจองหนังสือที่สนใจได้จากหน้าสืบค้น OPAC'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(libraryData?.reservations || []).map((r) => renderReservationRow(r))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: BORROWING HISTORY LIST (Books + E-books) */}
            {activeTab === 'borrowing_history' && (
              <div>
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Filter by title, author, type, or call no...'
                          : 'ค้นหาชื่อหนังสือ ผู้แต่ง ประเภท (E-book/หนังสือ)...'
                      }
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
                      {[
                        { id: 'all' as const, label: isEn ? 'All Types' : 'ทุกประเภท' },
                        { id: 'book' as const, label: isEn ? 'Books' : 'หนังสือ' },
                        { id: 'ebook' as const, label: 'E-book' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setHistoryTypeFilter(t.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            historyTypeFilter === t.id
                              ? t.id === 'ebook'
                                ? 'bg-teal-600 text-white'
                                : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 overflow-x-auto">
                      {[
                        { id: 'all', label: isEn ? 'All' : 'ทั้งหมด' },
                        { id: 'out', label: isEn ? 'Active' : 'กำลังยืม' },
                        { id: 'rnw', label: isEn ? 'Renewed' : 'ยืมต่อ' },
                        { id: 'returned', label: isEn ? 'Returned' : 'คืนแล้ว' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setHistoryStatusFilter(f.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            historyStatusFilter === f.id
                              ? 'text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          style={
                            historyStatusFilter === f.id
                              ? { backgroundColor: resolvedAccent }
                              : undefined
                          }
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {filteredBorrowingHistory.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    {isEn ? 'No borrowing history records found.' : 'ไม่พบข้อมูลประวัติการยืม-คืน'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                          <th className="py-3 px-3 text-center w-12">{isEn ? '#' : 'ลำดับ'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Borrow Date' : 'วันที่ยืม'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Type' : 'ประเภท'}</th>
                          <th className="py-3 px-4">{isEn ? 'Title' : 'ชื่อหนังสือ / E-book'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Due Date' : 'กำหนดส่งคืน'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Return Date' : 'วันที่คืน'}</th>
                          <th className="py-3 px-3 text-center whitespace-nowrap">{isEn ? 'Renewals' : 'ยืมต่อ'}</th>
                          <th className="py-3 px-3 text-center whitespace-nowrap">{isEn ? 'Times Borrowed' : 'จำนวนครั้งที่ยืม'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                        {filteredBorrowingHistory.map((row, idx) => {
                          const canOpen = Boolean(row.book_id && bookMapById.has(row.book_id));
                          const isEbook = row.item_kind === 'ebook';
                          const isActiveEbook = isEbook && row.ebook_status === 'active';
                          return (
                            <tr
                              key={row.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-3 px-3 text-xs text-center text-slate-500 dark:text-slate-400 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                {row.borrowed_at ? formatDisplayDate(row.borrowed_at, isEn) : '-'}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                {isEbook ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                                    E-book
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    {isEn ? 'Book' : 'หนังสือ'}
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 min-w-[230px]">
                                {canOpen ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenBook(row.book_id)}
                                    className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                                  >
                                    {row.title}
                                  </button>
                                ) : (
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.title}
                                  </div>
                                )}
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {[row.author, row.call_number, row.barcode].filter(Boolean).join(' · ') || '-'}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                {row.due_date ? formatDisplayDate(row.due_date, isEn) : '-'}
                              </td>
                              <td className="py-3 px-3 text-xs whitespace-nowrap tabular-nums">
                                {row.returned_at ? (
                                  <div className="flex flex-col">
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                      {formatDisplayDate(row.returned_at, isEn)}
                                    </span>
                                    {isEbook && row.ebook_status === 'expired' && (
                                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {isEn ? 'Auto-returned' : 'คืนอัตโนมัติ'}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <span className="text-amber-700 dark:text-amber-400 font-medium">
                                      {isEn ? 'Not returned' : 'ยังไม่ส่งคืน'}
                                    </span>
                                    {isActiveEbook && onOpenEbookReader && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenEbookReader({
                                            bookId: row.book_id,
                                            title: row.title,
                                            author: row.author,
                                            dueDate: row.due_date,
                                          })
                                        }
                                        className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
                                      >
                                        {isEn ? 'Read' : 'เปิดอ่าน'}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 text-xs text-center text-slate-700 dark:text-slate-300 tabular-nums">
                                {row.renewal_count > 0
                                  ? isEn
                                    ? `${row.renewal_count}`
                                    : `${row.renewal_count} ครั้ง`
                                  : '0'}
                              </td>
                              <td className="py-3 px-3 text-xs text-center font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                {isEn ? `${row.borrow_times || 1}` : `${row.borrow_times || 1} ครั้ง`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: OVERDUE & FINE HISTORY LIST (9 Requested Columns) */}
            {activeTab === 'overdue_history' && (
              <div>
                {(libraryData?.overdueHistory || []).length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500" />
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {isEn
                        ? 'Clean record! No overdue loans or fine history.'
                        : 'ยอดเยี่ยม! ไม่มีประวัติการค้างส่งหรือค่าปรับเกินกำหนด'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                          <th className="py-3 px-3 text-center w-12">{isEn ? '#' : 'ลำดับ'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Paid Date' : 'วันที่ชำระ'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Type' : 'ประเภท'}</th>
                          <th className="py-3 px-3 min-w-[180px]">{isEn ? 'Book Title' : 'ชื่อหนังสือ'}</th>
                          <th className="py-3 px-3 min-w-[200px]">{isEn ? 'Book Details' : 'รายการหนังสือ'}</th>
                          <th className="py-3 px-3 whitespace-nowrap">{isEn ? 'Due Date' : 'กำหนดส่ง'}</th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">{isEn ? 'Overdue (Days)' : 'เกินกำหนด (วัน)'}</th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">{isEn ? 'Fine (฿)' : 'ค่าปรับ (บาท)'}</th>
                          <th className="py-3 px-3 text-center whitespace-nowrap">{isEn ? 'Status' : 'สถานะ'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                        {(libraryData?.overdueHistory || []).map((item, idx) => {
                          const canOpen = Boolean(item.book_id && bookMapById.has(item.book_id));
                          const isPaid = item.payment_status === 'ชำระแล้ว';
                          const feeTypeColor =
                            item.fee_type === 'เครดิต'
                              ? 'text-sky-700 dark:text-sky-400'
                              : item.fee_type === 'ค่าปรับหนังสือหาย/ชำรุด'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-700 dark:text-rose-400';
                          return (
                            <tr
                              key={item.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-3 px-3 text-xs text-center text-slate-500 dark:text-slate-400 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                {item.paid_at ? formatDisplayDate(item.paid_at, isEn) : '-'}
                              </td>
                              <td className={`py-3 px-3 text-xs font-semibold whitespace-nowrap ${feeTypeColor}`}>
                                {item.fee_type}
                              </td>
                              <td className="py-3 px-3 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {canOpen ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenBook(item.book_id)}
                                    className="text-left hover:underline cursor-pointer"
                                  >
                                    {item.book_title}
                                  </button>
                                ) : (
                                  <span>{item.book_title}</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400">
                                {item.book_detail || '-'}
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                {item.due_date ? formatDisplayDate(item.due_date, isEn) : '-'}
                              </td>
                              <td className="py-3 px-3 text-xs text-right font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                                {item.overdue_days > 0 ? item.overdue_days : '-'}
                              </td>
                              <td className="py-3 px-3 text-xs text-right font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                {item.fine_amount > 0 ? `฿${item.fine_amount.toFixed(2)}` : '-'}
                              </td>
                              <td className="py-3 px-3 text-xs text-center font-semibold whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                    isPaid
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                  }`}
                                >
                                  {item.payment_status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: USAGE HISTORY (ATTENDANCE + COMPUTER SESSIONS) */}
            {activeTab === 'usage_history' && (
              <div>
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Combined record of library check-ins and computer workstation usage'
                      : 'รวมประวัติการเข้าใช้บริการห้องสมุดและการใช้งานเครื่องคอมพิวเตอร์'}
                  </div>
                  <div className="flex items-center gap-1">
                    {[
                      { id: 'all' as const, label: isEn ? 'All' : 'ทั้งหมด' },
                      { id: 'attendance' as const, label: isEn ? 'Library Visits' : 'เข้าใช้ห้องสมุด' },
                      { id: 'computer' as const, label: isEn ? 'Computer Usage' : 'ใช้คอมพิวเตอร์' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setUsageTypeFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          usageTypeFilter === f.id
                            ? 'text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        style={
                          usageTypeFilter === f.id
                            ? { backgroundColor: resolvedAccent }
                            : undefined
                        }
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredUsageHistory.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                    <Clock className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                    <p>{isEn ? 'No library usage records found yet.' : 'ยังไม่มีประวัติการเข้าใช้บริการห้องสมุด'}</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                          <th className="py-3 px-4">{isEn ? 'Date / Time' : 'วัน-เวลาเข้าใช้'}</th>
                          <th className="py-3 px-4">{isEn ? 'Service Type' : 'ประเภทบริการ'}</th>
                          <th className="py-3 px-4">{isEn ? 'Purpose / Station' : 'วัตถุประสงค์ / เครื่อง'}</th>
                          <th className="py-3 px-4 text-right">{isEn ? 'Duration / Status' : 'ระยะเวลา / สถานะ'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                        {filteredUsageHistory.map((entry) => (
                          <tr
                            key={entry.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                              {formatDisplayDate(entry.timestamp, isEn, true)}
                            </td>
                            <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap text-slate-800 dark:text-slate-200">
                              {entry.type === 'computer'
                                ? isEn
                                  ? `Computer (${entry.stationId || 'PC'})`
                                  : `คอมพิวเตอร์ (${entry.stationId || 'PC'})`
                                : isEn
                                  ? 'Library Check-in'
                                  : 'เข้าใช้บริการห้องสมุด'}
                            </td>
                            <td className="py-3 px-4 text-sm text-slate-700 dark:text-slate-300">
                              {entry.purpose}
                            </td>
                            <td className="py-3 px-4 text-xs text-right whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">
                              {entry.durationMinutes !== null
                                ? isEn
                                  ? `${entry.durationMinutes} min`
                                  : `${entry.durationMinutes} นาที`
                                : entry.status === 'active'
                                  ? isEn
                                    ? 'In session'
                                    : 'กำลังใช้งาน'
                                  : entry.status === 'completed'
                                    ? isEn
                                      ? 'Completed'
                                      : 'เสร็จสิ้น'
                                    : entry.status}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

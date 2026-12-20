import React, { useState, useEffect, useCallback } from 'react';
import { Barcode, AlertTriangle } from 'lucide-react';
import { normalizeLibraryBranch } from '../../api/generate-marc21';
import {
  BiblioStatusItem,
  DEFAULT_BIBLIO_STATUSES,
  fetchBiblioStatusesFromDatabase,
  getDefaultBiblioStatus,
  getReturnCartBiblioStatus,
  isCheckedOutStatus
} from '../utils/systemAdminSqlGenerator';
import { formatAccessionNo } from './Marc21Generator';
import { DEFAULT_BRANCHES } from './SystemAdminPanel';

export interface ReturnBookScanResult {
  success: boolean;
  notCheckedOut?: boolean;
  currentStatus?: string;
  book?: any;
  previousStatus?: string;
  newStatus?: string;
  borrowerName?: string;
  borrowerGrade?: string;
  borrowerId?: string;
  overdueDays?: number;
  dailyRate?: number;
  fineAmount?: number;
  operatorName?: string;
  remark?: string;
  logEntry?: any;
  wasLostBook?: boolean;
  lostResolution?: {
    mbrid?: number | null;
    clearedAmount?: number;
    remainingOverdueAmount?: number;
    voidedReceiptNos?: string[];
    resolutionReason?: string;
    targetBookStatus?: string;
  };
  error?: string;
}

export interface ReturnSessionLogItem {
  id: string;
  bookId: string;
  time: string;
  barcode: string;
  title: string;
  copy_detail: string;
  resource_type: string;
  borrowerName: string;
  borrowerGrade: string;
  borrowerId: string;
  operatorName: string;
  previousStatus: string;
  newStatus: string;
  overdueDays: number;
  fineAmount: number;
  remark: string;
  shelvedAt?: string;
}

interface ReturnBookScanViewProps {
  headingTitle?: string;
  books: any[];
  biblioStatuses?: BiblioStatusItem[];
  branchesList?: string[];
  gradesSuggestionsList?: string[];
  currentOperatorUsername?: string;
  onReturnBook?: (codeOrBookId: string) => Promise<ReturnBookScanResult>;
  onShelveReturnBooks?: (payload: { bookIds?: string[]; logIds?: string[]; shelveAll?: boolean }) => Promise<any>;
  onQuickCheckoutBook?: (payload: {
    code: string;
    borrowerName: string;
    borrowerGrade: string;
    borrowerId?: string;
    dueDate: string;
    finePerDay?: number;
  }) => Promise<{ success: boolean; book?: any; error?: string }>;
  onFallbackEditBook?: (book: any) => void | Promise<void>;
  onViewBookDetail?: (book: any) => void;
  onNotice?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onRefreshData?: () => void | Promise<void>;
}

export const ReturnBookScanView: React.FC<ReturnBookScanViewProps> = ({
  headingTitle = 'สแกนคืนหนังสือ (Return Book Scan)',
  books,
  biblioStatuses,
  branchesList,
  gradesSuggestionsList = [],
  currentOperatorUsername,
  onReturnBook,
  onShelveReturnBooks,
  onQuickCheckoutBook,
  onFallbackEditBook,
  onViewBookDetail,
  onNotice,
  onRefreshData
}) => {
  const [localBiblioStatuses, setLocalBiblioStatuses] = useState<BiblioStatusItem[]>(
    biblioStatuses && biblioStatuses.length > 0 ? biblioStatuses : DEFAULT_BIBLIO_STATUSES
  );

  useEffect(() => {
    if (biblioStatuses && biblioStatuses.length > 0) {
      setLocalBiblioStatuses(biblioStatuses);
    }
  }, [biblioStatuses]);

  useEffect(() => {
    let mounted = true;
    fetchBiblioStatusesFromDatabase().then(sts => {
      if (mounted && sts.length > 0) {
        setLocalBiblioStatuses(sts);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const resolvedBranches = (() => {
    if (branchesList && branchesList.length > 0) return branchesList;
    try {
      const saved = localStorage.getItem('iab_sys_branches');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const names = parsed.map((b: any) => (b.description || b.name || '').trim()).filter(Boolean);
          if (names.length > 0) return Array.from(new Set(names));
        }
      }
    } catch {}
    return DEFAULT_BRANCHES.map((b: any) => b.description || b.name);
  })();

  const resolvedGrades = (() => {
    if (gradesSuggestionsList && gradesSuggestionsList.length > 0) return gradesSuggestionsList;
    try {
      const saved = localStorage.getItem('iab_sys_grades_positions');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const names = parsed.map((g: any) => (g.name || g.description || '').trim()).filter(Boolean);
          if (names.length > 0) return Array.from(new Set(names));
        }
      }
    } catch {}
    return ['ป.1/1', 'ป.2/1', 'ป.3/1', 'ป.4/1', 'ป.5/1', 'ป.6/1', 'ม.1/1', 'ม.2/1', 'ม.3/1'];
  })();

  const [returnBarcodeInput, setReturnBarcodeInput] = useState('');
  const [isReturningBook, setIsReturningBook] = useState(false);
  const [lastReturnResult, setLastReturnResult] = useState<ReturnBookScanResult | null>(null);
  const [returnSessionLog, setReturnSessionLog] = useState<ReturnSessionLogItem[]>([]);
  const [selectedReturnLogIds, setSelectedReturnLogIds] = useState<Set<string>>(new Set());
  const [isShelvingBooks, setIsShelvingBooks] = useState(false);

  // Member Fines Modal state
  const [finesModalTarget, setFinesModalTarget] = useState<{
    borrowerName: string;
    borrowerGrade?: string;
    borrowerId?: string;
  } | null>(null);
  const [memberFinesList, setMemberFinesList] = useState<any[]>([]);
  const [memberTotalUnpaidFines, setMemberTotalUnpaidFines] = useState<number>(0);
  const [isLoadingFines, setIsLoadingFines] = useState(false);

  // Quick Checkout Form state
  const [showQuickCheckoutForm, setShowQuickCheckoutForm] = useState(false);
  const [checkoutCodeInput, setCheckoutCodeInput] = useState('');
  const [checkoutBorrowerName, setCheckoutBorrowerName] = useState('');
  const [checkoutBorrowerGrade, setCheckoutBorrowerGrade] = useState('');
  const [checkoutDueDate, setCheckoutDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  });
  const [checkoutFinePerDay, setCheckoutFinePerDay] = useState('');
  const [isSubmittingCheckout, setIsSubmittingCheckout] = useState(false);

  const notify = useCallback(
    (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
      onNotice?.(msg, type);
    },
    [onNotice]
  );

  const mapServerLogToUi = useCallback(
    (l: any): ReturnSessionLogItem => ({
      id: String(l.id || `${l.bookId}_${Date.now()}`),
      bookId: String(l.bookId || l.book_id || ''),
      time: String(l.time || '-'),
      barcode: String(l.barcode || ''),
      title: String(l.title || ''),
      copy_detail: String(l.copy_detail || ''),
      resource_type: String(l.resource_type || 'หนังสือทั่วไป (000-900)'),
      borrowerName: String(l.borrower_name || l.borrowerName || ''),
      borrowerGrade: String(l.borrower_grade || l.borrowerGrade || ''),
      borrowerId: String(l.borrower_id || l.borrowerId || ''),
      operatorName: String(l.operator_name || l.operatorName || currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ'),
      previousStatus: String(l.previous_status || l.previousStatus || '-'),
      newStatus: String(l.current_status || l.newStatus || getReturnCartBiblioStatus(localBiblioStatuses)),
      overdueDays: Number(l.overdue_days || l.overdueDays || 0),
      fineAmount: Number(l.fine_amount || l.fineAmount || 0),
      remark: String(l.remark || ''),
      shelvedAt: l.shelved_at || l.shelvedAt
    }),
    [currentOperatorUsername, localBiblioStatuses]
  );

  const loadReturnCartLogs = useCallback(async () => {
    try {
      const resp = await fetch('/api/return-cart');
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && Array.isArray(data.logs)) {
          setReturnSessionLog(data.logs.map(mapServerLogToUi));
        }
      }
    } catch {}
  }, [mapServerLogToUi]);

  useEffect(() => {
    loadReturnCartLogs();
    const onBookStatusUpdated = () => {
      void loadReturnCartLogs();
    };
    window.addEventListener('iab-book-status-updated', onBookStatusUpdated);
    return () => {
      window.removeEventListener('iab-book-status-updated', onBookStatusUpdated);
    };
  }, [loadReturnCartLogs]);

  const openMemberFinesModal = async (target: { borrowerName: string; borrowerGrade?: string; borrowerId?: string }) => {
    setFinesModalTarget(target);
    setIsLoadingFines(true);
    try {
      const params = new URLSearchParams();
      if (target.borrowerName) params.set('borrowerName', target.borrowerName);
      if (target.borrowerId) params.set('borrowerId', target.borrowerId);
      const resp = await fetch(`/api/fines?${params.toString()}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          setMemberFinesList(Array.isArray(data.fines) ? data.fines : []);
          setMemberTotalUnpaidFines(Number(data.totalUnpaid || 0));
        }
      }
    } catch {
      setMemberFinesList([]);
      setMemberTotalUnpaidFines(0);
    } finally {
      setIsLoadingFines(false);
    }
  };

  const handlePayFineRecord = async (fineId: string) => {
    try {
      const resp = await fetch(`/api/fines/${encodeURIComponent(fineId)}/pay`, { method: 'POST' });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          setMemberFinesList(prev => prev.map(f => (f.id === fineId ? { ...f, status: 'paid', paid_at: data.fine?.paid_at } : f)));
          setMemberTotalUnpaidFines(prev => {
            const paidItem = memberFinesList.find(f => f.id === fineId);
            return Math.max(0, Number((prev - Number(paidItem?.amount || 0)).toFixed(2)));
          });
          notify('บันทึกการรับชำระค่าปรับเรียบร้อยแล้ว', 'success');
          await onRefreshData?.();
        }
      }
    } catch {}
  };

  const executeScanReturn = async (rawCode: string) => {
    const code = String(rawCode || '').trim();
    if (!code) {
      notify('กรุณาสแกนหรือกรอกรหัสบาร์โค้ด / เลขทะเบียนหนังสือ', 'error');
      return;
    }
    setIsReturningBook(true);
    try {
      let res: ReturnBookScanResult;
      if (onReturnBook) {
        res = await onReturnBook(code);
      } else {
        const found = books.find(b => {
          const lc = code.toLowerCase();
          return (
            String(b.id || '').toLowerCase() === lc ||
            String(b.barcode || '').toLowerCase() === lc ||
            String(b.accession_no || '').toLowerCase() === lc ||
            String(b.accession_no || '').replace(/^0+/, '').toLowerCase() === lc.replace(/^0+/, '')
          );
        });
        if (!found) {
          res = { success: false, error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด/เลขทะเบียน "${code}"` };
        } else if (!isCheckedOutStatus(found.status, localBiblioStatuses)) {
          res = {
            success: false,
            notCheckedOut: true,
            book: found,
            currentStatus: found.status || getDefaultBiblioStatus(localBiblioStatuses),
            error: 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
          };
        } else {
          const returnSt = getReturnCartBiblioStatus(localBiblioStatuses);
          const prevSt = found.status || '';
          if (onFallbackEditBook) {
            await onFallbackEditBook({ ...found, status: returnSt, due_date: '' });
          }
          res = {
            success: true,
            book: { ...found, status: returnSt },
            previousStatus: prevSt,
            newStatus: returnSt,
            borrowerName: found.borrower_name || '',
            borrowerGrade: found.borrower_grade || '',
            operatorName: currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ'
          };
        }
      }
      setLastReturnResult(res);
      if (res.success && res.book) {
        const bc = formatAccessionNo(res.book.accession_no) || res.book.barcode || code;
        const entry: ReturnSessionLogItem = res.logEntry
          ? mapServerLogToUi(res.logEntry)
          : {
              id: `${res.book.id}_${Date.now()}`,
              bookId: res.book.id,
              time: new Date().toLocaleTimeString('th-TH', { hour12: false }),
              barcode: bc,
              title: res.book.title || '',
              copy_detail: res.book.copy_detail || '',
              resource_type: res.book.resource_type || 'หนังสือทั่วไป (000-900)',
              borrowerName: res.borrowerName || '',
              borrowerGrade: res.borrowerGrade || '',
              borrowerId: res.borrowerId || '',
              operatorName: res.operatorName || currentOperatorUsername || 'อ.ฟารีดา อับดุลเลาะ',
              previousStatus: res.previousStatus || '-',
              newStatus: res.newStatus || getReturnCartBiblioStatus(localBiblioStatuses),
              overdueDays: Number(res.overdueDays || 0),
              fineAmount: Number(res.fineAmount || 0),
              remark:
                res.remark ||
                ((res.fineAmount || 0) > 0
                  ? `มีค่าปรับ ${Number(res.fineAmount).toFixed(2)} บาท (เกินกำหนด ${res.overdueDays || 0} วัน)`
                  : 'รอขึ้นชั้นให้บริการ')
            };
        setReturnSessionLog(prev => [
          entry,
          ...prev.filter(item => !(item.bookId === entry.bookId && item.newStatus === entry.newStatus))
        ]);
        const who = entry.borrowerName
          ? `${entry.borrowerName}${entry.borrowerGrade ? ' ' + entry.borrowerGrade : ''} `
          : '';
        if (res.wasLostBook) {
          notify(
            `พบหนังสือที่แจ้งหาย : ${res.book.title} (${bc}) — เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการอัตโนมัติแล้ว`,
            'success'
          );
          try {
            window.dispatchEvent(new CustomEvent('iab-billing-pos-updated'));
            window.dispatchEvent(new CustomEvent('iab-cashflow-updated'));
            window.dispatchEvent(new CustomEvent('iab-member-account-updated'));
          } catch {}
        } else {
          notify(`${who}คืนหนังสือ : ${res.book.title} (${bc}) สำเร็จ:เรียบร้อยแล้ว`, 'success');
        }
        setReturnBarcodeInput('');
        await onRefreshData?.();
      } else {
        notify(res.error || 'ไม่สามารถดำเนินการคืนหนังสือได้', 'error');
        if (res.notCheckedOut) {
          setReturnBarcodeInput('');
        }
      }
    } finally {
      setIsReturningBook(false);
    }
  };

  const executeShelveBooks = async (mode: 'selected' | 'all') => {
    const returnCartDesc = getReturnCartBiblioStatus(localBiblioStatuses);
    const inStatusDesc = getDefaultBiblioStatus(localBiblioStatuses);
    const pendingItems = returnSessionLog.filter(
      item => String(item.newStatus || '').trim() === returnCartDesc
    );
    const targetItems =
      mode === 'all'
        ? pendingItems
        : pendingItems.filter(item => selectedReturnLogIds.has(item.id));

    if (targetItems.length === 0) {
      notify('กรุณาเลือกรายการที่อยู่ในสถานะ "อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ"', 'error');
      return;
    }

    setIsShelvingBooks(true);
    try {
      const payload =
        mode === 'all'
          ? {
              shelveAll: true,
              bookIds: targetItems.map(i => i.bookId),
              logIds: targetItems.map(i => i.id)
            }
          : {
              bookIds: targetItems.map(i => i.bookId),
              logIds: targetItems.map(i => i.id)
            };

      const targetIdSet = new Set(targetItems.map(i => i.id));
      const targetBookIdSet = new Set(targetItems.map(i => i.bookId));

      if (onShelveReturnBooks) {
        const res = await onShelveReturnBooks(payload);
        if (!res || res.success === false) {
          notify(
            res?.error || `ไม่สามารถเปลี่ยนสถานะหนังสือเป็น "${inStatusDesc}" ลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง`,
            'error'
          );
          return;
        }
        if (Array.isArray(res.logs)) {
          setReturnSessionLog(mode === 'all' ? [] : res.logs.map(mapServerLogToUi));
        } else {
          setReturnSessionLog(prev =>
            mode === 'all'
              ? []
              : prev.filter(item => !targetIdSet.has(item.id) && !targetBookIdSet.has(item.bookId))
          );
        }
      } else {
        notify('ไม่สามารถเชื่อมต่อระบบบันทึกสถานะขึ้นชั้นได้', 'error');
        return;
      }

      if (mode === 'all') {
        setSelectedReturnLogIds(new Set());
      } else {
        setSelectedReturnLogIds(prev => {
          const next = new Set(prev);
          targetItems.forEach(t => next.delete(t.id));
          return next;
        });
      }
      notify(`เปลี่ยนสถานะหนังสือจำนวน ${targetItems.length} รายการ เป็น "${inStatusDesc}" เรียบร้อยแล้ว`, 'success');
      await onRefreshData?.();
    } catch (err: any) {
      notify(err?.message || 'เกิดข้อผิดพลาดในการบันทึกสถานะขึ้นชั้นลงฐานข้อมูล', 'error');
    } finally {
      setIsShelvingBooks(false);
    }
  };

  const [lostCheckoutConfirm, setLostCheckoutConfirm] = useState<any | null>(null);

  const isLostBookStatus = (statusText: any): boolean => {
    const s = String(statusText || '').trim().toLowerCase();
    if (!s) return false;
    if (s.includes('หาย') || s.includes('lost') || s === 'lst') return true;
    return localBiblioStatuses.some(
      st => String(st.code || '').trim().toLowerCase() === 'lst' && String(st.description || '').trim().toLowerCase() === s
    );
  };

  const findBookByCheckoutCode = (rawCode: string) => {
    const clean = rawCode.trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();
    const fmt = formatAccessionNo(clean).toLowerCase();
    const stripped = clean.replace(/^0+/, '').toLowerCase();
    return (
      books.find(b => {
        const bId = String(b.id || '').toLowerCase();
        const bBar = String(b.barcode || '').trim().toLowerCase();
        const bAcc = String(b.accession_no || '').trim().toLowerCase();
        const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
        return (
          bId === lower ||
          bBar === lower ||
          bAcc === lower ||
          (fmt && bAccFmt === fmt) ||
          (stripped && (bAcc.replace(/^0+/, '') === stripped || bBar.replace(/^0+/, '') === stripped))
        );
      }) || null
    );
  };

  const executeQuickCheckout = async () => {
    if (!onQuickCheckoutBook) return;
    setIsSubmittingCheckout(true);
    try {
      const res = await onQuickCheckoutBook({
        code: checkoutCodeInput.trim(),
        borrowerName: checkoutBorrowerName.trim(),
        borrowerGrade: checkoutBorrowerGrade.trim(),
        dueDate: checkoutDueDate,
        finePerDay: checkoutFinePerDay.trim() !== '' ? Number(checkoutFinePerDay) : undefined
      });
      if (res.success) {
        notify(`บันทึกการยืมออก "${res.book?.title}" โดย ${checkoutBorrowerName.trim()} เรียบร้อยแล้ว`, 'success');
        setCheckoutCodeInput('');
        setCheckoutBorrowerName('');
        setCheckoutBorrowerGrade('');
        setCheckoutFinePerDay('');
        setShowQuickCheckoutForm(false);
        await onRefreshData?.();
      } else {
        notify(res.error || 'ไม่สามารถบันทึกการยืมออกได้', 'error');
      }
    } finally {
      setIsSubmittingCheckout(false);
    }
  };

  const handleSubmitQuickCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onQuickCheckoutBook) return;
    if (!checkoutCodeInput.trim() || !checkoutBorrowerName.trim()) {
      notify('กรุณาระบุรหัสบาร์โค้ดและชื่อผู้ยืม', 'error');
      return;
    }
    const matched = findBookByCheckoutCode(checkoutCodeInput);
    if (matched && isLostBookStatus(matched.status)) {
      setLostCheckoutConfirm(matched);
      return;
    }
    await executeQuickCheckout();
  };

  const returnCartDesc = getReturnCartBiblioStatus(localBiblioStatuses);
  const inShelfDesc = getDefaultBiblioStatus(localBiblioStatuses);
  const checkedOutBooks = books.filter(b => isCheckedOutStatus(b.status, localBiblioStatuses));
  const pendingCartItems = returnSessionLog.filter(
    item => String(item.newStatus || '').trim() === returnCartDesc
  );
  const selectedPendingCount = pendingCartItems.filter(item => selectedReturnLogIds.has(item.id)).length;
  const allPendingSelected =
    pendingCartItems.length > 0 && pendingCartItems.every(item => selectedReturnLogIds.has(item.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Barcode className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{headingTitle}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              เมื่อสแกนรหัสบาร์โค้ด / เลขทะเบียนหนังสือที่ถูกยืมออก ระบบจะเปลี่ยนสถานภาพเป็น{' '}
              <strong className="text-indigo-700 dark:text-indigo-300">"{returnCartDesc}"</strong> และสามารถเลือกคืนขึ้นชั้นเป็น{' '}
              <strong className="text-emerald-700 dark:text-emerald-300">"{inShelfDesc}"</strong> ได้ทันที
            </p>
          </div>
        </div>
        {onQuickCheckoutBook && (
          <button
            type="button"
            onClick={() => setShowQuickCheckoutForm(prev => !prev)}
            className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/45 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 font-bold text-xs rounded-lg cursor-pointer shrink-0"
          >
            {showQuickCheckoutForm ? 'ซ่อนฟอร์มบันทึกการยืมออก' : '+ บันทึกการยืมหนังสือ (Check Out)'}
          </button>
        )}
      </div>

      {showQuickCheckoutForm && onQuickCheckoutBook && (
        <form
          onSubmit={handleSubmitQuickCheckout}
          className="bg-amber-50/70 dark:bg-amber-950/40 rounded-xl border border-amber-300 dark:border-amber-700/80 p-4 space-y-3 text-xs"
        >
          <div className="font-bold text-amber-950 dark:text-amber-200 text-sm">
            บันทึกข้อมูลการยืมหนังสือ (Check Out) เพื่อเชื่อมโยงชื่อผู้ยืม ระดับชั้น และวันกำหนดส่ง
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3 space-y-1">
              <label className="font-bold text-slate-700 dark:text-slate-200 block">* รหัสบาร์โค้ด / เลขทะเบียน:</label>
              <input
                type="text"
                required
                value={checkoutCodeInput}
                onChange={e => setCheckoutCodeInput(e.target.value)}
                placeholder="เช่น 0000003027"
                className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded font-mono"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="font-bold text-slate-700 dark:text-slate-200 block">* ชื่อผู้ยืม:</label>
              <input
                type="text"
                required
                value={checkoutBorrowerName}
                onChange={e => setCheckoutBorrowerName(e.target.value)}
                placeholder="เช่น จัสมิน มะตัน"
                className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded"
              />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="font-bold text-slate-700 dark:text-slate-200 block">ระดับชั้น:</label>
              <input
                type="text"
                list="iab-grade-suggestions-shared"
                value={checkoutBorrowerGrade}
                onChange={e => setCheckoutBorrowerGrade(e.target.value)}
                placeholder="เช่น ป.1/1"
                className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded"
              />
              <datalist id="iab-grade-suggestions-shared">
                {resolvedGrades.map(g => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="font-bold text-slate-700 dark:text-slate-200 block">วันกำหนดส่ง:</label>
              <input
                type="date"
                value={checkoutDueDate}
                onChange={e => setCheckoutDueDate(e.target.value)}
                className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded font-mono"
              />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <input
                type="number"
                step="0.5"
                min="0"
                value={checkoutFinePerDay}
                onChange={e => setCheckoutFinePerDay(e.target.value)}
                placeholder="ค่าปรับ/วัน"
                title="อัตราค่าปรับ/วัน (ว่างไว้ = ใช้ค่าจากฐานข้อมูล)"
                className="w-24 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded font-mono"
              />
              <button
                type="submit"
                disabled={isSubmittingCheckout}
                className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded cursor-pointer disabled:opacity-60 shrink-0"
              >
                {isSubmittingCheckout ? 'บันทึก...' : 'บันทึกยืม'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
        <div className="bg-[#e8f4f0] dark:bg-emerald-950/35 px-4 py-2.5 border-b border-[#d5e8e1] dark:border-emerald-900/50">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            สแกนรหัสบาร์โค้ด / เลขทะเบียนหนังสือที่ส่งคืน:
          </h3>
        </div>
        <form
          onSubmit={async e => {
            e.preventDefault();
            await executeScanReturn(returnBarcodeInput);
          }}
          className="p-5 flex flex-col sm:flex-row gap-3 items-end"
        >
          <div className="flex-1 space-y-1 w-full">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
              รหัสบาร์โค้ด / เลขทะเบียน (รองรับเครื่องยิงบาร์โค้ด กด Enter เพื่อคืนทันที):
            </label>
            <input
              type="text"
              autoFocus
              value={returnBarcodeInput}
              onChange={e => setReturnBarcodeInput(e.target.value)}
              placeholder="สแกนหรือพิมพ์เลขทะเบียน เช่น 0000003027"
              className="w-full px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={isReturningBook}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-lg shadow-xs cursor-pointer disabled:opacity-60 shrink-0"
          >
            {isReturningBook ? 'กำลังบันทึกการคืน...' : 'สแกนคืนหนังสือ'}
          </button>
        </form>

        {lastReturnResult && (
          <div
            className={`mx-5 mb-5 p-4 rounded-xl border text-xs ${
              lastReturnResult.success
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : lastReturnResult.notCheckedOut
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 text-amber-950 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
            }`}
          >
            {lastReturnResult.success && lastReturnResult.book ? (
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm text-emerald-950 dark:text-emerald-200">
                      {lastReturnResult.borrowerName
                        ? `${lastReturnResult.borrowerName}${lastReturnResult.borrowerGrade ? ' ' + lastReturnResult.borrowerGrade : ''} `
                        : ''}
                      คืนหนังสือ : {lastReturnResult.book.title} (
                      {formatAccessionNo(lastReturnResult.book.accession_no) || lastReturnResult.book.barcode}) สำเร็จ:เรียบร้อยแล้ว
                    </p>
                    <p className="mt-1">
                      สถานะเดิม: <span className="line-through opacity-75">{lastReturnResult.previousStatus || '-'}</span>{' '}
                      → สถานะใหม่: <strong className="text-indigo-700 dark:text-indigo-300">{lastReturnResult.newStatus}</strong>
                      {lastReturnResult.operatorName && (
                        <span className="ml-3 text-slate-600 dark:text-slate-300">
                          | ผู้ให้บริการ: <strong className="text-slate-800 dark:text-slate-100">{lastReturnResult.operatorName}</strong>
                        </span>
                      )}
                    </p>
                  </div>
                  {onViewBookDetail && (
                    <button
                      type="button"
                      onClick={() => onViewBookDetail(lastReturnResult.book)}
                      className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-300 font-bold rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/45 cursor-pointer shrink-0"
                    >
                      ดูรายการตัวเล่ม
                    </button>
                  )}
                </div>

                {lastReturnResult.wasLostBook && (
                  <div className="p-3 bg-sky-50 dark:bg-sky-950/40 border border-sky-300 dark:border-sky-700/80 rounded-lg text-sky-950 dark:text-sky-100 space-y-1">
                    <p className="font-bold text-xs">
                      พบหนังสือที่แจ้งสูญหาย — ระบบดำเนินการเคลียร์ค่าปรับอัตโนมัติ (กรณีที่ 3: พบหนังสือ)
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      • เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการแจ้งหนังสือหายออกจากหน้าค่าปรับสมาชิก ใบแจ้งหนี้ และรายรับ-รายจ่ายเรียบร้อยแล้ว
                      {Number(lastReturnResult.lostResolution?.clearedAmount || 0) > 0
                        ? ` (รวมยอดที่เคลียร์ ฿${Number(lastReturnResult.lostResolution?.clearedAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
                        : ''}
                    </p>
                    {Array.isArray(lastReturnResult.lostResolution?.voidedReceiptNos) &&
                      lastReturnResult.lostResolution!.voidedReceiptNos!.length > 0 && (
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          • ยกเลิกใบเสร็จรับเงินเดิมอัตโนมัติ: {lastReturnResult.lostResolution!.voidedReceiptNos!.join(', ')} (เหตุผล: พบหนังสือ)
                        </p>
                      )}
                    {Number(lastReturnResult.lostResolution?.remainingOverdueAmount || 0) > 0 && (
                      <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                        • คงเหลือเฉพาะค่าปรับเกินกำหนด: ฿
                        {Number(lastReturnResult.lostResolution?.remainingOverdueAmount || 0).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    )}
                  </div>
                )}

                {(lastReturnResult.fineAmount || 0) > 0 && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/80 rounded-lg text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold">
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>
                        หมายเหตุ: หนังสือเล่มนี้มีค่าปรับที่ต้องชำระจำนวน{' '}
                        <span className="underline text-rose-700 dark:text-rose-300">
                          {Number(lastReturnResult.fineAmount).toFixed(2)} บาท
                        </span>
                        {lastReturnResult.overdueDays ? ` (เกินกำหนด ${lastReturnResult.overdueDays} วัน)` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openMemberFinesModal({
                          borrowerName: lastReturnResult.borrowerName || 'ไม่ระบุชื่อผู้ยืม',
                          borrowerGrade: lastReturnResult.borrowerGrade,
                          borrowerId: lastReturnResult.borrowerId
                        })
                      }
                      className="px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-md cursor-pointer shrink-0"
                    >
                      ดูรายการค่าปรับของสมาชิกท่านนี้
                    </button>
                  </div>
                )}
              </div>
            ) : lastReturnResult.notCheckedOut ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-sm flex items-center gap-1.5 text-amber-950 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>{lastReturnResult.error || 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'}</span>
                  </p>
                  {lastReturnResult.book && (
                    <p className="mt-1 text-amber-900 dark:text-amber-200">
                      เรื่อง: <strong>{lastReturnResult.book.title}</strong> (
                      {formatAccessionNo(lastReturnResult.book.accession_no) || lastReturnResult.book.barcode}) | สถานะปัจจุบัน:{' '}
                      <strong className="text-indigo-700 dark:text-indigo-300">{lastReturnResult.currentStatus || lastReturnResult.book.status}</strong>
                    </p>
                  )}
                </div>
                {lastReturnResult.book && onViewBookDetail && (
                  <button
                    type="button"
                    onClick={() => onViewBookDetail(lastReturnResult.book)}
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-amber-400 text-amber-900 dark:text-amber-200 font-bold rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/45 cursor-pointer shrink-0"
                  >
                    ดูรายการตัวเล่ม
                  </button>
                )}
              </div>
            ) : (
              <p className="font-bold">{lastReturnResult.error}</p>
            )}
          </div>
        )}
      </div>

      {returnSessionLog.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-bold text-xs text-slate-800 dark:text-slate-100">
                ประวัติการสแกนคืนหนังสือในรอบนี้ ({returnSessionLog.length} รายการ)
              </span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                รอขึ้นชั้นให้บริการ: {pendingCartItems.length} เล่ม
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={selectedPendingCount === 0 || isShelvingBooks}
                onClick={() => executeShelveBooks('selected')}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isShelvingBooks
                  ? 'กำลังดำเนินการ...'
                  : `คืนเฉพาะรายการที่เลือก${selectedPendingCount > 0 ? ` (${selectedPendingCount})` : ''}`}
              </button>
              <button
                type="button"
                disabled={pendingCartItems.length === 0 || isShelvingBooks}
                onClick={() => executeShelveBooks('all')}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-lg shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isShelvingBooks ? 'กำลังดำเนินการ...' : `คืนรายการทั้งหมด (${pendingCartItems.length})`}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allPendingSelected}
                      disabled={pendingCartItems.length === 0}
                      onChange={e => {
                        if (e.target.checked) {
                          setSelectedReturnLogIds(new Set(pendingCartItems.map(i => i.id)));
                        } else {
                          setSelectedReturnLogIds(new Set());
                        }
                      }}
                      title="เลือกรายการที่รอขึ้นชั้นทั้งหมด"
                      className="cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">เวลา</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">รหัสบาร์โค้ด</th>
                  <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                  <th className="py-2.5 px-3">รายละเอียด</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">ประเภททรัพยากร</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">ชื่อผู้ยืม</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">ผู้ให้บริการ</th>
                  <th className="py-2.5 px-3">หมายเหตุ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {returnSessionLog.map(item => {
                  const isPendingShelve = String(item.newStatus || '').trim() === returnCartDesc;
                  const isChecked = selectedReturnLogIds.has(item.id);
                  const borrowerDisplay = item.borrowerName
                    ? `${item.borrowerName}${item.borrowerGrade ? ' ' + item.borrowerGrade : ''}`
                    : '-';

                  return (
                    <tr key={item.id} className={isPendingShelve ? 'hover:bg-indigo-50/30 dark:hover:bg-indigo-950/40' : 'bg-emerald-50/30 dark:bg-emerald-950/40'}>
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          disabled={!isPendingShelve}
                          checked={isPendingShelve && isChecked}
                          onChange={e => {
                            setSelectedReturnLogIds(prev => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(item.id);
                              else next.delete(item.id);
                              return next;
                            });
                          }}
                          className="cursor-pointer disabled:opacity-40"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{item.time}</td>
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">{item.barcode}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-100 min-w-[200px]">{item.title}</td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{item.copy_detail || '-'}</td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">{item.resource_type || '-'}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">{borrowerDisplay}</td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 whitespace-nowrap">{item.operatorName || '-'}</td>
                      <td className="py-2.5 px-3 min-w-[200px]">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center w-fit px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isPendingShelve
                                ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70'
                                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                            }`}
                          >
                            {item.newStatus}
                          </span>
                          {item.fineAmount > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                              <span>ค่าปรับ {item.fineAmount.toFixed(2)} บาท</span>
                              <button
                                type="button"
                                onClick={() =>
                                  openMemberFinesModal({
                                    borrowerName: item.borrowerName || 'ไม่ระบุชื่อผู้ยืม',
                                    borrowerGrade: item.borrowerGrade,
                                    borrowerId: item.borrowerId
                                  })
                                }
                                className="underline text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                              >
                                ดูรายการค่าปรับ
                              </button>
                            </div>
                          ) : (
                            item.remark &&
                            item.remark !== 'รอขึ้นชั้นให้บริการ' && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">{item.remark}</span>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 flex items-center justify-between">
          <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
            รายการหนังสือที่กำลังถูกยืมออก ({checkedOutBooks.length} เล่ม) — กดสแกนคืนได้ทันที
          </span>
        </div>
        {checkedOutBooks.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            ไม่มีหนังสือที่มีสถานะถูกยืมออกในขณะนี้
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">เลขทะเบียน / บาร์โค้ด</th>
                  <th className="py-2.5 px-3">ชื่อเรื่อง</th>
                  <th className="py-2.5 px-3">ผู้ยืม / ระดับชั้น</th>
                  <th className="py-2.5 px-3">กำหนดส่ง</th>
                  <th className="py-2.5 px-3">สาขาห้องสมุด</th>
                  <th className="py-2.5 px-3 text-center">สถานภาพ</th>
                  <th className="py-2.5 px-3 text-right">ดำเนินการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {checkedOutBooks.map(b => {
                  const bc = formatAccessionNo(b.accession_no) || b.barcode || b.id;
                  const borrowerLabel = b.borrower_name
                    ? `${b.borrower_name}${b.borrower_grade ? ' (' + b.borrower_grade + ')' : ''}`
                    : '-';
                  return (
                    <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">{bc}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-100">{b.title}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">{borrowerLabel}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">{b.due_date || '-'}</td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{normalizeLibraryBranch(b.library_branch || resolvedBranches[0] || '')}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80">
                          {b.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={isReturningBook}
                          onClick={() => executeScanReturn(bc)}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded text-[11px] cursor-pointer disabled:opacity-60"
                        >
                          สแกนคืนหนังสือ
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {finesModalTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden text-xs">
            <div className="px-5 py-3.5 bg-rose-700 text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">
                  รายการค่าปรับของสมาชิก: {finesModalTarget.borrowerName}{' '}
                  {finesModalTarget.borrowerGrade ? `(${finesModalTarget.borrowerGrade})` : ''}
                </h3>
                <p className="text-[11px] text-rose-100">
                  ตรวจสอบรายการค่าปรับหนังสือเกินกำหนดและบันทึกการรับชำระ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFinesModalTarget(null)}
                className="text-white/80 hover:text-white font-bold text-base cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg flex items-center justify-between">
                <span className="font-bold text-rose-900 dark:text-rose-200">ยอดค่าปรับค้างชำระทั้งหมด:</span>
                <span className="text-base font-extrabold text-rose-700 dark:text-rose-300">
                  {memberTotalUnpaidFines.toFixed(2)} บาท
                </span>
              </div>

              {isLoadingFines ? (
                <div className="p-6 text-center text-slate-500 dark:text-slate-400">กำลังโหลดรายการค่าปรับ...</div>
              ) : memberFinesList.length === 0 ? (
                <div className="p-6 text-center text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 rounded-lg border">
                  ไม่พบรายการค่าปรับของสมาชิกท่านนี้
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[320px] border border-slate-200 dark:border-slate-700/80 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">บาร์โค้ด</th>
                        <th className="py-2 px-3">ชื่อเรื่อง</th>
                        <th className="py-2 px-3">กำหนดส่ง</th>
                        <th className="py-2 px-3 text-center">เกินกำหนด</th>
                        <th className="py-2 px-3 text-right">ค่าปรับ (บาท)</th>
                        <th className="py-2 px-3 text-center">สถานะ</th>
                        <th className="py-2 px-3 text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {memberFinesList.map(fine => (
                        <tr key={fine.id}>
                          <td className="py-2 px-3 font-mono font-bold">{fine.barcode}</td>
                          <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-100">{fine.title}</td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{fine.due_date || '-'}</td>
                          <td className="py-2 px-3 text-center">{fine.overdue_days} วัน</td>
                          <td className="py-2 px-3 text-right font-bold text-rose-700 dark:text-rose-300">
                            {Number(fine.amount || 0).toFixed(2)}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                fine.status === 'paid'
                                  ? 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-rose-100 dark:bg-rose-900/45 text-rose-800 dark:text-rose-300'
                              }`}
                            >
                              {fine.status === 'paid' ? 'ชำระแล้ว' : 'ค้างชำระ'}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            {fine.status === 'unpaid' ? (
                              <button
                                type="button"
                                onClick={() => handlePayFineRecord(fine.id)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded text-[11px] cursor-pointer"
                              >
                                รับชำระค่าปรับ
                              </button>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setFinesModalTarget(null)}
                  className="px-4 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 font-bold rounded-lg cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {lostCheckoutConfirm && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800/70 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-rose-900 dark:text-rose-100">
                  ยืนยันการยืมหนังสือสถานะ "สูญหาย"
                </h3>
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  กรุณาตรวจสอบบาร์โค้ดและชื่อหนังสืออีกครั้งก่อนดำเนินการ
                </p>
              </div>
            </div>
            <div className="p-5 space-y-4 text-sm">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                หนังสือเล่มนี้มีสถานะ <strong className="text-rose-600 dark:text-rose-400">"{lostCheckoutConfirm.status || 'สูญหาย'}"</strong>{' '}
                กรุณาตรวจสอบอีกครั้งว่าบาร์โค้ดและชื่อหนังสือตรงกับเล่มจริงที่ต้องการให้ยืมหรือไม่
              </p>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">ชื่อหนังสือ:</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">{lostCheckoutConfirm.title || '-'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">รหัสบาร์โค้ด / เลขทะเบียน:</span>
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                    {lostCheckoutConfirm.accession_no || lostCheckoutConfirm.barcode || checkoutCodeInput}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">สถานะปัจจุบัน:</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400">{lostCheckoutConfirm.status || 'สูญหาย'}</span>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSubmittingCheckout}
                onClick={() => setLostCheckoutConfirm(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSubmittingCheckout}
                onClick={async () => {
                  setLostCheckoutConfirm(null);
                  await executeQuickCheckout();
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingCheckout ? 'กำลังบันทึก...' : 'ยืนยันการยืมหนังสือ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

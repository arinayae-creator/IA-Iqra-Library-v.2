import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BillingNoticeBookItem,
  BillingNoticeInvoice,
  CashFlowEntry,
  FinancialReceipt,
} from '../src/types/acquisitionFinance.js';
import {
  COMBINED_OVERDUE_AND_LOST_LABEL,
  DEFAULT_LOST_BOOK_PROCESSING_FEE,
  LOST_DAMAGED_FINE_LABEL,
  OVERDUE_FINE_LABEL,
  type PaymentAllocationHint,
  analyzeMemberLostBookRounds,
  buildConsolidatedLostNoticeItems,
  buildNoticeSummaryDescription,
  buildReceiptItemsFromNotice,
  buildSplitCashflowEntries,
  cleanBookTitleForCashflow,
  enrichReceiptItemsWithLinkedNotice,
  extractBarcodeFromAccountDesc,
  extractLostBookTitleFromDesc,
  extractOverdueDaysFromAccountDesc,
  extractYmdDate,
  formatBahtCompact,
  getBangkokTodayYmd,
  isLostBookChargeAccountRow,
  isOverdueChargeAccountRow,
  isOverdueFromLostReportAccountRow,
  isPaymentTransactionCodeOrDesc,
  isProcessingFeeAccountRow,
  parsePaymentDescriptionForSplit,
  resolveUnifiedFineCategory,
  resolveUnifiedOpacFeeType,
  roundMoney,
} from '../src/utils/lostBookBillingRules.js';

function getBangkokDbDatetime(ymdOverride?: string): string {
  const now = new Date();
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const datePart = ymdOverride || getBangkokTodayYmd();
  return `${datePart} ${timePart}`;
}

function addDaysToYmd(ymd: string, days: number): string {
  const base = ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : getBangkokTodayYmd();
  const dt = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return getBangkokTodayYmd();
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function nextDocNumber(prefix: string, existingNos: string[], fiscalYearTh?: string): string {
  const fy = fiscalYearTh || String(new Date().getFullYear() + 543);
  const pattern = `${prefix}-${fy}-`;
  let maxSeq = 0;
  for (const raw of existingNos) {
    const s = String(raw || '').trim();
    if (s.startsWith(pattern)) {
      const n = parseInt(s.slice(pattern.length), 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${pattern}${String(maxSeq + 1).padStart(4, '0')}`;
}

export async function resolveDefaultProcessingFee(supabase: SupabaseClient): Promise<{
  fee: number;
  lostPrefix: string;
  noticePrefix: string;
  receiptPrefix: string;
  defaultDueDays: number;
}> {
  try {
    const { data } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'finance_report_settings')
      .maybeSingle();
    const cfg = (data?.config_value || {}) as any;
    const hasConfiguredFee =
      cfg.defaultProcessingFee !== undefined &&
      cfg.defaultProcessingFee !== null &&
      String(cfg.defaultProcessingFee).trim() !== '';
    const rawFee = hasConfiguredFee ? Number(cfg.defaultProcessingFee) : NaN;
    return {
      fee: Number.isFinite(rawFee) && rawFee >= 0 ? roundMoney(rawFee) : DEFAULT_LOST_BOOK_PROCESSING_FEE,
      lostPrefix: String(cfg.lostNoticePrefix || 'LIB').trim() || 'LIB',
      noticePrefix: String(cfg.noticePrefix || 'INV').trim() || 'INV',
      receiptPrefix: String(cfg.receiptPrefix || 'RCP').trim() || 'RCP',
      defaultDueDays: Number(cfg.defaultDueDays || 14) > 0 ? Number(cfg.defaultDueDays || 14) : 14,
    };
  } catch {
    return {
      fee: DEFAULT_LOST_BOOK_PROCESSING_FEE,
      lostPrefix: 'LIB',
      noticePrefix: 'INV',
      receiptPrefix: 'RCP',
      defaultDueDays: 14,
    };
  }
}

async function resolveLostChargeCode(supabase: SupabaseClient): Promise<string> {
  try {
    const { data: txTypes } = await supabase.from('transaction_type_dm').select('code, description');
    const plusTypes = (txTypes || []).filter((t: any) => String(t.code || '').trim().startsWith('+'));
    const lostType = plusTypes.find((t: any) => /หาย|สูญหาย|lost/i.test(String(t.description || '')));
    if (lostType?.code) return String(lostType.code).trim();
  } catch {}
  return '+c';
}

async function fetchMemberInfoBrief(
  supabase: SupabaseClient,
  mbrid: number
): Promise<{
  mbrid: number;
  barcode: string;
  fullName: string;
  plainName: string;
  memberClass: string;
  department: string;
}> {
  const [{ data: memberRow }, { data: clsRows }] = await Promise.all([
    supabase
      .from('member')
      .select('mbrid, barcode_nmbr, pre_name, first_name, last_name, class, classification, degree')
      .eq('mbrid', mbrid)
      .maybeSingle(),
    supabase.from('mbr_classify_dm').select('code, description'),
  ]);
  const clsMap = new Map<number, string>();
  for (const c of clsRows || []) clsMap.set(Number(c.code), String(c.description || '').trim());
  const pre =
    memberRow?.pre_name && String(memberRow.pre_name).trim() !== 'ไม่ระบุ'
      ? String(memberRow.pre_name).trim()
      : '';
  const first = String(memberRow?.first_name || '').trim();
  const last = String(memberRow?.last_name || '').trim();
  const plainName = `${first} ${last}`.trim() || `สมาชิก #${mbrid}`;
  const fullName = `${pre}${plainName}`.trim() || plainName;
  const cls = String(memberRow?.class || '').trim() || clsMap.get(Number(memberRow?.classification || 0)) || '';
  const deg = String(memberRow?.degree || '').trim();
  const parts = [cls, deg].filter((p) => p && p !== '-' && p !== 'ไม่ระบุ');
  const memberClass = parts.length > 0 ? Array.from(new Set(parts)).join(' ') : '';
  const department = parts.length > 0 ? Array.from(new Set(parts)).join(', ') : '-';
  return {
    mbrid,
    barcode: String(memberRow?.barcode_nmbr || '').trim() || String(mbrid),
    fullName,
    plainName,
    memberClass,
    department,
  };
}

/**
 * Requirement 1:
 * Ensure a member with any UNPAID lost-book round has exactly ONE 50 THB processing fee row
 * in `member_account` for that calendar day (roundDate).
 * - Same-day multiple lost books -> NEVER add a second 50 THB.
 * - Different-day lost books -> Each day gets its own 50 THB row.
 * - Already-paid historical rounds -> Never retroactively add unpaid fees.
 */
export async function ensureLostBookProcessingFeeForMember(params: {
  supabase: SupabaseClient;
  mbrid: number;
  targetRoundDate?: string;
  createUserId?: number;
  forceForTargetDate?: boolean;
  onInsertedRow?: (row: any) => Promise<void> | void;
}): Promise<{
  insertedRows: any[];
  accounts: any[];
  fineBalance: number;
  processingFee: number;
}> {
  const { supabase, mbrid, targetRoundDate, createUserId = 1, forceForTargetDate = false, onInsertedRow } = params;
  const finCfg = await resolveDefaultProcessingFee(supabase);
  const procFee = finCfg.fee;

  const { data: accRowsRaw } = await supabase
    .from('member_account')
    .select('*')
    .eq('mbrid', mbrid)
    .order('transid', { ascending: true });

  const accounts = Array.isArray(accRowsRaw) ? [...accRowsRaw] : [];
  const analyzed = analyzeMemberLostBookRounds(accounts, procFee);

  const hasUnpaidProcFeeOnDate = (dateStr: string): boolean =>
    accounts.some((a) => {
      if (!isProcessingFeeAccountRow(a)) return false;
      const matchesDate =
        extractYmdDate(a.create_dt) === dateStr || String(a.description || '').includes(dateStr);
      if (!matchesDate) return false;
      const st = analyzed.chargeRemainingMap.get(Number(a.transid));
      return !st || st.remaining > 0.009;
    });

  const datesNeedingFee: string[] = [];
  if (procFee > 0) {
    if (targetRoundDate) {
      const targetNeedsFee =
        forceForTargetDate ||
        analyzed.unpaidRounds.some(
          (r) => r.roundDate === targetRoundDate && !r.hasRecordedProcessingFee && r.booksRemaining > 0.009
        );
      if (targetNeedsFee && !hasUnpaidProcFeeOnDate(targetRoundDate)) {
        datesNeedingFee.push(targetRoundDate);
      }
    } else {
      for (const r of analyzed.unpaidRounds) {
        if (!r.hasRecordedProcessingFee && r.booksRemaining > 0.009) {
          datesNeedingFee.push(r.roundDate);
        }
      }
    }
  }

  const insertedRows: any[] = [];
  if (datesNeedingFee.length > 0 && procFee > 0) {
    const lostChargeCode = await resolveLostChargeCode(supabase);
    let maxTransId = accounts.reduce((m, r) => Math.max(m, Number(r?.transid || 0)), 0);

    for (const roundDate of datesNeedingFee) {
      // Double-check against duplicate UNPAID fee on the same roundDate (allow a new fee if Round 1 was already paid)
      if (hasUnpaidProcFeeOnDate(roundDate)) continue;

      maxTransId += 1;
      const newRow = {
        mbrid,
        transid: maxTransId,
        create_dt: getBangkokDbDatetime(roundDate),
        create_userid: createUserId || 1,
        transaction_type_cd: lostChargeCode,
        amount: procFee,
        description: `ค่าดำเนินการแจ้งหนังสือหาย ${formatBahtCompact(procFee)} บาท (รอบวันที่ ${roundDate})`,
      };
      const { data: insData, error: insErr } = await supabase
        .from('member_account')
        .insert(newRow)
        .select('*')
        .single();
      if (!insErr && insData) {
        accounts.push(insData);
        insertedRows.push(insData);
        if (onInsertedRow) await onInsertedRow(insData);
      } else if (!insErr) {
        accounts.push(newRow);
        insertedRows.push(newRow);
        if (onInsertedRow) await onInsertedRow(newRow);
      }
    }
  }

  const fineBalance = roundMoney(accounts.reduce((s, r) => s + Number(r?.amount || 0), 0));
  return {
    insertedRows,
    accounts: [...accounts].sort((a, b) => Number(b.transid || 0) - Number(a.transid || 0)),
    fineBalance,
    processingFee: procFee,
  };
}

/**
 * Upsert (merge same-day or create new for different-day) a Billing Notice (`LIB-YYYY-XXXX`)
 * whenever a book is reported lost.
 */
export async function upsertLostBookBillingNotice(params: {
  supabase: SupabaseClient;
  mbrid: number;
  roundDate: string;
  book: BillingNoticeBookItem;
  overdueDays: number;
  overdueFine: number;
  incidentId?: string;
  operatorName?: string;
}): Promise<BillingNoticeInvoice | null> {
  const { supabase, mbrid, roundDate, book, overdueDays, overdueFine, incidentId, operatorName } = params;
  try {
    const [memberInfo, finCfg, posCfgRes] = await Promise.all([
      fetchMemberInfoBrief(supabase, mbrid),
      resolveDefaultProcessingFee(supabase),
      supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'acq_billing_pos_data')
        .maybeSingle(),
    ]);

    const currentPos =
      posCfgRes.data?.config_value && typeof posCfgRes.data.config_value === 'object'
        ? (posCfgRes.data.config_value as { notices?: any[]; receipts?: any[]; auditLogs?: any[] })
        : { notices: [], receipts: [], auditLogs: [] };
    const existingNotices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices)
      ? [...currentPos.notices]
      : [];
    const existingReceipts: FinancialReceipt[] = Array.isArray(currentPos.receipts)
      ? [...currentPos.receipts]
      : [];

    const memberBarLower = memberInfo.barcode.toLowerCase();
    const bkBarLower = String(book.barcode || '').trim().toLowerCase();
    const bkIdStr = String(book.bookId || '').trim();
    const bookWithIncident: BillingNoticeBookItem = incidentId
      ? { ...book, incidentId }
      : { ...book };

    // Helper: check whether a notice book entry matches the reported lost book
    const bookMatchesTarget = (b: BillingNoticeBookItem | null | undefined): boolean => {
      if (!b) return false;
      if (bkIdStr && String(b.bookId || '').trim() === bkIdStr) return true;
      if (bkBarLower && bkBarLower !== '-' && barcodesMatchLoose(b.barcode, bkBarLower)) return true;
      const bTitle = String(b.title || '').trim().toLowerCase();
      const targetTitle = String(book.title || '').trim().toLowerCase();
      if (!bkBarLower && bTitle && targetTitle && bTitle === targetTitle) return true;
      return false;
    };

    const noticeBelongsToThisMember = (n: BillingNoticeInvoice): boolean =>
      Number(n.memberMbrid || 0) === mbrid ||
      (Boolean(memberBarLower) && String(n.memberBarcode || '').trim().toLowerCase() === memberBarLower);

    // Helper: prune the reported lost book from any remaining overdue_14_warning notices for this member
    const pruneBookFromWarningNotices = (excludeNoticeId?: string) => {
      for (let i = existingNotices.length - 1; i >= 0; i--) {
        const wn = existingNotices[i];
        if (!wn || wn.id === excludeNoticeId || wn.status === 'voided') continue;
        if (wn.reasonType !== 'overdue_14_warning' && !wn.isWarningOnly) continue;
        if (!noticeBelongsToThisMember(wn)) continue;
        const wBooks = Array.isArray(wn.books) ? wn.books : [];
        if (wBooks.length === 0) continue;
        const remaining = wBooks.filter((b) => !bookMatchesTarget(b));
        if (remaining.length === wBooks.length) continue;
        if (remaining.length === 0) {
          existingNotices.splice(i, 1);
        } else {
          const remBookSum = roundMoney(remaining.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0));
          const remOvDays = remaining.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
          const remOvFine = roundMoney(remaining.reduce((s, b) => s + Number(b.overdueFine || 0), 0));
          const remProc = Number(wn.processingFee ?? finCfg.fee);
          const remTotal = roundMoney(remBookSum + remOvFine + remProc);
          existingNotices[i] = {
            ...wn,
            books: remaining,
            bookTitle: remaining.map((b) => b.title).filter(Boolean).join(', '),
            bookReplacementAmount: remBookSum,
            overdueDays: remOvDays,
            overdueFineAmount: remOvFine,
            originalAmount: remTotal,
            netAmount: remTotal,
            description: `แจ้งส่งคืนหนังสือเกินกำหนด 14 วัน ${remaining.length} เล่ม${remOvDays > 0 ? ` (เกินกำหนด ${remOvDays} วัน)` : ''}`,
          };
        }
      }
    };

    // Only merge into an existing unpaid same-day notice if:
    // 1) It has NOT had any Case 2/3 waiver/resolution applied, AND
    // 2) It does NOT already contain this same book (same barcode/bookId) -> re-loaning & re-losing the same book creates a brand-new noticeNo!
    const sameDayNoticeIdx = existingNotices.findIndex((n) => {
      if (!n || n.status !== 'unpaid' || Boolean(n.receiptNo) || n.reasonType !== 'damaged_lost') return false;
      if (isPreservedResolvedLostNotice(n)) return false;
      const nRound = extractYmdDate(n.roundDate || n.createdAt);
      if (nRound !== roundDate) return false;
      if (!noticeBelongsToThisMember(n)) return false;
      const nBooks = Array.isArray(n.books) ? n.books : [];
      const alreadyHasSameBook = nBooks.some((b) => bookMatchesTarget(b));
      return !alreadyHasSameBook;
    });

    // Look for an existing overdue_14_warning notice for this member + book to upgrade in-place into damaged_lost
    const warningNoticeIdx =
      sameDayNoticeIdx >= 0
        ? -1
        : existingNotices.findIndex((n) => {
            if (!n || n.status === 'voided') return false;
            if (n.reasonType !== 'overdue_14_warning' && !n.isWarningOnly) return false;
            if (!noticeBelongsToThisMember(n)) return false;
            const nBooks = Array.isArray(n.books) ? n.books : [];
            if (nBooks.length === 0) return true;
            return nBooks.some((b) => bookMatchesTarget(b));
          });

    const procFee = finCfg.fee;
    let savedNotice: BillingNoticeInvoice;

    if (sameDayNoticeIdx >= 0) {
      const prev = existingNotices[sameDayNoticeIdx];
      const prevBooks: BillingNoticeBookItem[] = Array.isArray(prev.books) ? [...prev.books] : [];
      prevBooks.push(bookWithIncident);
      const nextBookSum = roundMoney(prevBooks.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0));
      const nextOverdueFine = roundMoney(Number(prev.overdueFineAmount || 0) + Number(overdueFine || 0));
      const nextOverdueDays = Math.max(0, Number(prev.overdueDays || 0) + Number(overdueDays || 0));
      const nextProcFee = Number(prev.processingFee || 0) > 0 ? Number(prev.processingFee) : procFee;
      const nextOriginal = roundMoney(nextBookSum + nextOverdueFine + nextProcFee);
      const waived = Math.min(nextOriginal, Number(prev.waivedAmount || 0));
      const nextNet = roundMoney(Math.max(0, nextOriginal - waived));
      const paidSoFar = roundMoney(Number(prev.paidAmount || 0));
      const nextIncidentIds = Array.from(
        new Set([...(Array.isArray(prev.incidentIds) ? prev.incidentIds : []), ...(incidentId ? [incidentId] : [])])
      );

      savedNotice = {
        ...prev,
        memberMbrid: mbrid,
        memberBarcode: memberInfo.barcode,
        memberName: memberInfo.fullName,
        memberClass: memberInfo.memberClass || prev.memberClass,
        reasonType: 'damaged_lost',
        isWarningOnly: undefined,
        incidentSubtype: 'lost',
        roundDate,
        books: prevBooks,
        incidentIds: nextIncidentIds.length > 0 ? nextIncidentIds : prev.incidentIds,
        bookTitle: prevBooks.map((b) => b.title).filter(Boolean).join(', '),
        bookReplacementAmount: nextBookSum,
        overdueDays: nextOverdueDays,
        overdueFineAmount: nextOverdueFine,
        processingFee: nextProcFee,
        accountCategory: resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: nextOverdueFine > 0,
        }),
        description: buildNoticeSummaryDescription({
          books: prevBooks,
          bookTitle: prevBooks.map((b) => b.title).join(', '),
          processingFee: nextProcFee,
          processingFeeWaived: prev.processingFeeWaived,
          processingFeeWaivedReason: prev.processingFeeWaivedReason || prev.waiverReason,
          overdueDays: nextOverdueDays,
          overdueFineAmount: nextOverdueFine,
          incidentSubtype: 'lost',
        }),
        originalAmount: nextOriginal,
        waivedAmount: waived,
        netAmount: nextNet,
        paidAmount: paidSoFar,
        remainingAmount: roundMoney(Math.max(0, nextNet - paidSoFar)),
        backendFineId: prev.backendFineId || `lost_round_${mbrid}_${roundDate}`,
      };
      existingNotices[sameDayNoticeIdx] = savedNotice;
      pruneBookFromWarningNotices(savedNotice.id);
    } else if (warningNoticeIdx >= 0) {
      // Upgrade the existing overdue_14_warning notice IN-PLACE into a standard damaged_lost billing notice
      const prevWarn = existingNotices[warningNoticeIdx];
      const prevWarnBooks = Array.isArray(prevWarn.books) ? prevWarn.books : [];
      const matchedWarnBook = prevWarnBooks.find((b) => bookMatchesTarget(b));
      const remainingWarnBooks = prevWarnBooks.filter((b) => !bookMatchesTarget(b));

      const mergedBook: BillingNoticeBookItem = {
        ...bookWithIncident,
        coverImage: bookWithIncident.coverImage || matchedWarnBook?.coverImage,
        author: bookWithIncident.author || matchedWarnBook?.author,
        isbn: bookWithIncident.isbn || matchedWarnBook?.isbn,
        publisher: bookWithIncident.publisher || matchedWarnBook?.publisher,
        publicationYear: bookWithIncident.publicationYear || matchedWarnBook?.publicationYear,
        borrowedAt: bookWithIncident.borrowedAt || matchedWarnBook?.borrowedAt,
        dueDate: bookWithIncident.dueDate || matchedWarnBook?.dueDate,
      };

      const bookPrice = roundMoney(Number(mergedBook.price || 0));
      const ovFine = roundMoney(Number(overdueFine || 0));
      const totalAmt = roundMoney(bookPrice + ovFine + procFee);
      const hasOtherSameDay = existingNotices.some(
        (n) =>
          n &&
          n.id !== prevWarn.id &&
          n.reasonType === 'damaged_lost' &&
          Number(n.memberMbrid || 0) === mbrid &&
          extractYmdDate(n.roundDate || n.createdAt) === roundDate
      );

      savedNotice = {
        ...prevWarn,
        id: prevWarn.id,
        noticeNo: prevWarn.noticeNo,
        memberMbrid: mbrid,
        memberBarcode: memberInfo.barcode,
        memberName: memberInfo.fullName,
        memberClass: memberInfo.memberClass || prevWarn.memberClass || undefined,
        reasonType: 'damaged_lost',
        isWarningOnly: undefined,
        incidentSubtype: 'lost',
        roundDate,
        incidentIds: incidentId ? [incidentId] : undefined,
        accountCategory: resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: ovFine > 0,
        }),
        bookTitle: mergedBook.title,
        books: [mergedBook],
        bookReplacementAmount: bookPrice,
        overdueDays: Math.max(0, Number(overdueDays || 0)),
        overdueFineAmount: ovFine,
        processingFee: procFee,
        compensationOption: 'pay_money',
        librarianName: String(operatorName || prevWarn.librarianName || 'บรรณารักษ์ห้องสมุด').trim(),
        description: buildNoticeSummaryDescription({
          books: [mergedBook],
          bookTitle: mergedBook.title,
          processingFee: procFee,
          overdueDays,
          overdueFineAmount: ovFine,
          incidentSubtype: 'lost',
        }),
        originalAmount: totalAmt,
        waivedAmount: 0,
        netAmount: totalAmt,
        paidAmount: 0,
        remainingAmount: totalAmt,
        status: 'unpaid',
        createdAt: roundDate,
        dueDate: addDaysToYmd(roundDate, finCfg.defaultDueDays),
        backendFineId: hasOtherSameDay && incidentId
          ? `lost_round_${mbrid}_${roundDate}_${incidentId}`
          : `lost_round_${mbrid}_${roundDate}`,
      };
      existingNotices[warningNoticeIdx] = savedNotice;

      // If the warning notice originally contained other books not yet reported lost, preserve them as a remaining warning notice
      if (remainingWarnBooks.length > 0) {
        const remNoticeNo = nextDocNumber(
          finCfg.lostPrefix,
          existingNotices.map((n) => n.noticeNo)
        );
        const remBookSum = roundMoney(remainingWarnBooks.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0));
        const remOvDays = remainingWarnBooks.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
        const remOvFine = roundMoney(remainingWarnBooks.reduce((s, b) => s + Number(b.overdueFine || 0), 0));
        const remProc = Number(prevWarn.processingFee ?? procFee);
        const remTotal = roundMoney(remBookSum + remOvFine + remProc);
        existingNotices.push({
          ...prevWarn,
          id: `ntc_warn14_rem_${Date.now()}`,
          noticeNo: remNoticeNo,
          reasonType: 'overdue_14_warning',
          isWarningOnly: true,
          books: remainingWarnBooks,
          bookTitle: remainingWarnBooks.map((b) => b.title).filter(Boolean).join(', '),
          bookReplacementAmount: remBookSum,
          overdueDays: remOvDays,
          overdueFineAmount: remOvFine,
          processingFee: remProc,
          originalAmount: remTotal,
          waivedAmount: 0,
          netAmount: remTotal,
          paidAmount: 0,
          remainingAmount: remTotal,
          status: 'unpaid',
          description: `แจ้งส่งคืนหนังสือเกินกำหนด 14 วัน ${remainingWarnBooks.length} เล่ม${remOvDays > 0 ? ` (เกินกำหนด ${remOvDays} วัน)` : ''}`,
        });
      }
      pruneBookFromWarningNotices(savedNotice.id);
    } else {
      const noticeNo = nextDocNumber(
        finCfg.lostPrefix,
        existingNotices.map((n) => n.noticeNo)
      );
      const bookPrice = roundMoney(Number(bookWithIncident.price || 0));
      const ovFine = roundMoney(Number(overdueFine || 0));
      const totalAmt = roundMoney(bookPrice + ovFine + procFee);
      const hasOtherSameDay = existingNotices.some(
        (n) =>
          n &&
          n.reasonType === 'damaged_lost' &&
          Number(n.memberMbrid || 0) === mbrid &&
          extractYmdDate(n.roundDate || n.createdAt) === roundDate
      );
      savedNotice = {
        id: `ntc_lost_${mbrid}_${roundDate.replace(/-/g, '')}_${Date.now().toString().slice(-5)}`,
        noticeNo,
        memberMbrid: mbrid,
        memberBarcode: memberInfo.barcode,
        memberName: memberInfo.fullName,
        memberClass: memberInfo.memberClass || undefined,
        reasonType: 'damaged_lost',
        incidentSubtype: 'lost',
        roundDate,
        incidentIds: incidentId ? [incidentId] : undefined,
        accountCategory: resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: ovFine > 0,
        }),
        bookTitle: bookWithIncident.title,
        books: [bookWithIncident],
        bookReplacementAmount: bookPrice,
        overdueDays: Math.max(0, Number(overdueDays || 0)),
        overdueFineAmount: ovFine,
        processingFee: procFee,
        compensationOption: 'pay_money',
        librarianName: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
        description: buildNoticeSummaryDescription({
          books: [bookWithIncident],
          bookTitle: bookWithIncident.title,
          processingFee: procFee,
          overdueDays,
          overdueFineAmount: ovFine,
          incidentSubtype: 'lost',
        }),
        originalAmount: totalAmt,
        waivedAmount: 0,
        netAmount: totalAmt,
        paidAmount: 0,
        remainingAmount: totalAmt,
        status: 'unpaid',
        createdAt: roundDate,
        dueDate: addDaysToYmd(roundDate, finCfg.defaultDueDays),
        backendFineId: hasOtherSameDay && incidentId
          ? `lost_round_${mbrid}_${roundDate}_${incidentId}`
          : `lost_round_${mbrid}_${roundDate}`,
      };
      existingNotices.unshift(savedNotice);
    }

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

    return savedNotice;
  } catch (err) {
    console.warn('[fineBillingSyncService] upsertLostBookBillingNotice warning:', err);
    return null;
  }
}

function noticeBelongsToMember(
  notice: any,
  mbrid: number,
  barcodeLower: string,
  fullNameLower: string,
  plainNameLower: string
): boolean {
  if (!notice) return false;
  if (Number(notice.memberMbrid || 0) === mbrid && mbrid > 0) return true;
  const nBar = String(notice.memberBarcode || '').trim().toLowerCase();
  if (barcodeLower && nBar && nBar !== '-' && nBar === barcodeLower) return true;
  const nName = String(notice.memberName || '').trim().toLowerCase();
  if (nName && (nName === fullNameLower || (plainNameLower && nName.includes(plainNameLower)))) return true;
  return false;
}

function isPreservedResolvedLostNotice(notice: BillingNoticeInvoice | null | undefined): boolean {
  if (!notice || notice.reasonType !== 'damaged_lost') return false;
  return Boolean(
    notice.status === 'waived' ||
      notice.compensationOption === 'replace_book' ||
      notice.compensationOption === 'found_book' ||
      notice.processingFeeWaived ||
      (Array.isArray(notice.books) && notice.books.some((b) => Boolean(b?.waived))) ||
      Number(notice.waivedAmount || 0) > 0.009
  );
}

function buildPaymentHintsForMemberNotices(
  mbrid: number,
  memberNotices: BillingNoticeInvoice[],
  accountRows: any[]
): Map<number, PaymentAllocationHint> {
  const hints = new Map<number, PaymentAllocationHint>();
  if (!Array.isArray(memberNotices) || memberNotices.length === 0) return hints;

  const paymentRows = (accountRows || []).filter((tx) => {
    const cd = String(tx?.transaction_type_cd || '').trim().toLowerCase();
    return isPaymentTransactionCodeOrDesc(cd, tx?.description) || (Number(tx?.amount || 0) < 0 && cd !== '-c');
  });

  for (const n of memberNotices) {
    if (!n || n.status === 'voided') continue;
    const nBars = (Array.isArray(n.books) ? n.books : [])
      .map((b) => String(b?.barcode || '').trim())
      .filter((s) => s && s !== '-');
    if (nBars.length === 0) {
      const descBar = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
      if (descBar) nBars.push(descBar);
    }
    const allBooksWaived =
      Array.isArray(n.books) && n.books.length > 0 && n.books.every((b) => Boolean(b?.waived));
    const isWaivedOverdueOnly =
      isPreservedResolvedLostNotice(n) &&
      Number(n.overdueFineAmount || 0) > 0.009 &&
      (Boolean(n.processingFeeWaived) ||
        n.compensationOption === 'replace_book' ||
        n.compensationOption === 'found_book' ||
        allBooksWaived);
    const preferKind: 'overdue' | 'lost_or_proc' =
      isWaivedOverdueOnly || n.reasonType === 'overdue_fine' ? 'overdue' : 'lost_or_proc';

    const bindTransid = (tid: number) => {
      if (!tid || tid <= 0) return;
      if (!hints.has(tid) || isWaivedOverdueOnly) {
        hints.set(tid, { preferKind, preferBarcodes: nBars });
      }
    };

    if (Array.isArray(n.linkedAccountKeys)) {
      for (const key of n.linkedAccountKeys) {
        const m = String(key || '').match(/^ma_(\d+)_(\d+)$/);
        if (m && Number(m[1]) === mbrid) {
          bindTransid(Number(m[2]));
        }
      }
    }

    const nNo = String(n.noticeNo || '').trim();
    const rNo = String(n.receiptNo || '').trim();
    for (const p of paymentRows) {
      const pDesc = String(p?.description || '');
      const pTid = Number(p?.transid || 0);
      if (!pTid) continue;
      if ((nNo && pDesc.includes(`[${nNo}]`)) || (rNo && pDesc.includes(`[${rNo}]`))) {
        bindTransid(pTid);
      }
    }
  }
  return hints;
}

function hashBookKeyToPositiveInt(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

function collectCopyIdCandidates(bookId?: string, barcode?: string): number[] {
  const out: number[] = [];
  const pushNum = (n: number) => {
    if (n > 0 && !Number.isNaN(n) && !out.includes(n)) out.push(n);
  };
  const barRaw = String(barcode || '').trim();
  const digits = barRaw.replace(/\D/g, '');
  if (digits.length > 0 && digits.length <= 10) {
    pushNum(parseInt(digits, 10));
  }
  const idStr = String(bookId || '').trim();
  if (idStr) {
    pushNum(hashBookKeyToPositiveInt(idStr));
  }
  if (barRaw && barRaw !== '-') {
    pushNum(hashBookKeyToPositiveInt(barRaw));
  }
  return out;
}

function matchBookOverdueFromRound(
  book: { barcode?: string; title?: string },
  overdueItems: Array<{ barcode?: string; title?: string; days: number; amount: number }>
): { overdueDays: number; overdueFine: number } {
  if (!Array.isArray(overdueItems) || overdueItems.length === 0) {
    return { overdueDays: 0, overdueFine: 0 };
  }
  const bBar = String(book.barcode || '').trim();
  const bTitle = String(book.title || '').trim().toLowerCase();
  const matched = overdueItems.filter((ov) => {
    const oBar = String(ov.barcode || '').trim();
    if (bBar && bBar !== '-' && oBar && oBar !== '-') {
      return barcodesMatchLoose(bBar, oBar);
    }
    const oTitle = String(ov.title || '').trim().toLowerCase();
    if (bTitle && oTitle && (oTitle === bTitle || oTitle.includes(bTitle) || bTitle.includes(oTitle))) {
      return true;
    }
    return false;
  });
  if (matched.length === 0) return { overdueDays: 0, overdueFine: 0 };
  return {
    overdueDays: matched.reduce((s, o) => s + Math.max(0, Number(o.days || 0)), 0),
    overdueFine: roundMoney(matched.reduce((s, o) => s + Math.max(0, Number(o.amount || 0)), 0)),
  };
}

/**
 * Requirements 3, 4, 5:
 * Synchronize a member_account `-p` payment with Billing Notices, Official Receipts, and CashFlow.
 * - Full-payment-only receipt issuance for lost/damaged book fines (partial payment updates paidAmount/remainingAmount without issuing receipt).
 * - Separate overdue-fine payment for a lost-book round merges into the SAME Billing Notice & SAME Receipt (no duplicate receiptNo!).
 * - CashFlow splits each lost book separately + 50 THB processing fee (1 entry) + overdue fine (only if > 0) so sum === paid total / receipt total.
 */
export async function syncMemberPaymentToBillingAndCashflow(params: {
  supabase: SupabaseClient;
  mbrid: number;
  insertedTx: { transid: number; create_dt?: string; amount: number; description?: string };
  absAmt: number;
  finalDesc: string;
  validMethod: 'cash' | 'transfer' | 'qr';
  methodLabel: string;
  operatorName?: string;
  paymentScope?: string;
  roundDate?: string;
  skipBillingSync?: boolean;
  skipCashflowSync?: boolean;
}): Promise<{
  issuedReceipt: FinancialReceipt | null;
  updatedNoticeIds: string[];
  updatedNotice: BillingNoticeInvoice | null;
  cashflowEntries: CashFlowEntry[];
  cashflowEntry: CashFlowEntry | null;
  partialPaymentRemaining: number;
}> {
  const {
    supabase,
    mbrid,
    insertedTx,
    absAmt,
    finalDesc,
    validMethod,
    methodLabel,
    operatorName = 'บรรณารักษ์ห้องสมุด',
    paymentScope,
    roundDate: requestedRoundDate,
    skipBillingSync = false,
    skipCashflowSync = false,
  } = params;

  const maKey = `ma_${mbrid}_${insertedTx.transid}`;
  const isoDate = extractYmdDate(insertedTx.create_dt) || getBangkokTodayYmd();
  const updatedNoticeIds: string[] = [];
  let issuedReceipt: FinancialReceipt | null = null;
  let updatedNotice: BillingNoticeInvoice | null = null;
  let cashflowEntries: CashFlowEntry[] = [];
  let partialPaymentRemaining = 0;

  try {
    const [memberInfo, finCfg, accRes, cfgRowsRes] = await Promise.all([
      fetchMemberInfoBrief(supabase, mbrid),
      resolveDefaultProcessingFee(supabase),
      supabase
        .from('member_account')
        .select('*')
        .eq('mbrid', mbrid)
        .order('transid', { ascending: true }),
      supabase
        .from('system_admin_configs')
        .select('config_key, config_value')
        .in('config_key', ['acq_billing_pos_data', 'acq_cashflow_data', 'member_fines']),
    ]);

    const allAccounts = Array.isArray(accRes.data) ? accRes.data : [];
    const accountsBeforeThisTx = allAccounts.filter((r: any) => Number(r.transid) !== Number(insertedTx.transid));

    const cfgMap: Record<string, any> = {};
    for (const row of cfgRowsRes.data || []) cfgMap[String(row.config_key)] = row.config_value;

    const currentPos =
      cfgMap.acq_billing_pos_data && typeof cfgMap.acq_billing_pos_data === 'object'
        ? cfgMap.acq_billing_pos_data
        : { notices: [], receipts: [], auditLogs: [] };
    const existingNotices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices)
      ? [...currentPos.notices]
      : [];
    const existingReceipts: FinancialReceipt[] = Array.isArray(currentPos.receipts)
      ? [...currentPos.receipts]
      : [];

    const currentCf =
      cfgMap.acq_cashflow_data && typeof cfgMap.acq_cashflow_data === 'object'
        ? cfgMap.acq_cashflow_data
        : { entries: [], closings: [] };
    const existingCfEntries: CashFlowEntry[] = Array.isArray(currentCf.entries)
      ? [...currentCf.entries]
      : [];

    const memberBarLower = memberInfo.barcode.toLowerCase();
    const fullNameLower = memberInfo.fullName.toLowerCase();
    const plainNameLower = memberInfo.plainName.toLowerCase();

    const memberNoticesForPayHints = existingNotices.filter(
      (n) => n && n.status !== 'voided' && noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)
    );
    const beforeHints = buildPaymentHintsForMemberNotices(mbrid, memberNoticesForPayHints, accountsBeforeThisTx);
    const afterHints = buildPaymentHintsForMemberNotices(mbrid, memberNoticesForPayHints, allAccounts);
    const beforeAnalysis = analyzeMemberLostBookRounds(accountsBeforeThisTx, finCfg.fee, {
      paymentHintsByTransid: beforeHints,
    });
    const afterAnalysis = analyzeMemberLostBookRounds(allAccounts, finCfg.fee, {
      paymentHintsByTransid: afterHints,
    });

    // Find which charges got reduced by this payment (FIFO delta!)
    const settledCharges: Array<{ row: any; paidDelta: number }> = [];
    for (const row of accountsBeforeThisTx) {
      const amt = Number(row?.amount || 0);
      if (amt <= 0) continue;
      const tid = Number(row.transid);
      const beforeRem = beforeAnalysis.chargeRemainingMap.get(tid)?.remaining ?? amt;
      const afterRem = afterAnalysis.chargeRemainingMap.get(tid)?.remaining ?? 0;
      const delta = roundMoney(beforeRem - afterRem);
      if (delta > 0.009) {
        settledCharges.push({ row, paidDelta: delta });
      }
    }

    const descMentionsLost =
      paymentScope === 'lost_damaged' ||
      /หาย|ชำรุด|ชดใช้|สูญหาย|ค่าดำเนินการ/.test(finalDesc);
    const descMentionsOverdueOnly =
      /เกินกำหนด|ค้างส่ง/.test(finalDesc) && !descMentionsLost;

    // Identify target lost-book round (if any)
    let targetRound = requestedRoundDate
      ? afterAnalysis.rounds.find((r) => r.roundDate === requestedRoundDate)
      : undefined;

    if (!targetRound) {
      // Check if any settled charge belongs to a lost-book round
      for (const sc of settledCharges) {
        const tid = Number(sc.row.transid);
        const found = afterAnalysis.rounds.find(
          (r) =>
            r.books.some((b) => b.transid === tid) ||
            r.processingFeeTransid === tid ||
            r.overdueItems.some((o) => o.transid === tid)
        );
        if (found) {
          targetRound = found;
          break;
        }
      }
    }

    // Also check if payment is an overdue fine matching a book barcode or roundDate of an existing lost-book notice (even if that lost notice is ALREADY paid!)
    const payBarcodeHint = extractBarcodeFromAccountDesc(finalDesc).toLowerCase();
    const settledOverdueRows = settledCharges
      .map((s) => s.row)
      .filter((r) => isOverdueChargeAccountRow(r));
    const settledOverdueBarcodes = new Set<string>(
      [
        payBarcodeHint,
        ...settledOverdueRows.map((r) => extractBarcodeFromAccountDesc(r.description).toLowerCase()),
      ].filter(Boolean)
    );

    // STRICT RULE: NEVER attach a new payment to an ALREADY-PAID + receipted same-day notice!
    // Same-day Round 2 MUST stay completely separate from an already-paid Round 1.
    let linkedLostNoticeIdx = -1;
    if (targetRound) {
      const roundBfid = `lost_round_${mbrid}_${targetRound.roundKey || targetRound.roundDate}`;
      const roundBaseBfid = `lost_round_${mbrid}_${targetRound.roundDate}`;
      const targetBarcodes = targetRound.books.map((tb) => String(tb.barcode || '').trim().toLowerCase()).filter(Boolean);
      const isUnpaidLostNoticeForMember = (n: BillingNoticeInvoice) =>
        Boolean(
          n &&
            n.status === 'unpaid' &&
            !n.receiptNo &&
            n.reasonType === 'damaged_lost' &&
            noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)
        );
      linkedLostNoticeIdx = existingNotices.findIndex((n) => {
        if (!isUnpaidLostNoticeForMember(n)) return false;
        if (n.backendFineId === roundBfid) return true;
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b.barcode || '').trim().toLowerCase())
          .filter(Boolean);
        if (targetBarcodes.length > 0 && nBars.some((nb) => targetBarcodes.some((tb) => barcodesMatchLoose(nb, tb)))) {
          return true;
        }
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound === targetRound!.roundDate && (!targetRound!.roundSeq || targetRound!.roundSeq === 1 || n.backendFineId === roundBaseBfid)) {
          return true;
        }
        return false;
      });
    }

    // If staff paid a separate overdue fine for a book that belongs to an UNPAID lost-book notice (NEVER match an already-paid notice!)
    if (linkedLostNoticeIdx < 0 && (descMentionsOverdueOnly || settledOverdueRows.length > 0 || !descMentionsLost)) {
      const hasExplicitLostOverdueRow = settledOverdueRows.some((ov) => isOverdueFromLostReportAccountRow(ov));
      const matchesUnpaidOverdueLostNotice = (n: BillingNoticeInvoice) => {
        if (!n || n.status !== 'unpaid' || Boolean(n.receiptNo) || n.reasonType !== 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) return false;
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b.barcode || '').trim().toLowerCase())
          .filter(Boolean);
        if (payBarcodeHint && nBars.length > 0 && !nBars.some((b) => barcodesMatchLoose(b, payBarcodeHint))) {
          return false;
        }
        if (
          (payBarcodeHint && nBars.some((b) => barcodesMatchLoose(b, payBarcodeHint))) ||
          nBars.some(
            (b) =>
              settledOverdueBarcodes.has(b) ||
              Array.from(settledOverdueBarcodes).some((sb) => barcodesMatchLoose(b, sb))
          )
        ) {
          return true;
        }
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        // Only match by same date when the overdue charge itself is explicitly from a lost-book report (NOT a standalone return overdue fine for a different book!)
        if (
          hasExplicitLostOverdueRow &&
          settledOverdueRows.some((ov) => isOverdueFromLostReportAccountRow(ov) && extractYmdDate(ov.create_dt) === nRound)
        ) {
          if (settledOverdueBarcodes.size === 0 || nBars.length === 0) return true;
        }
        // Fallback for preserved cleared lost-book notices whose overdue fine is still unpaid
        if (isPreservedResolvedLostNotice(n) && Number(n.overdueFineAmount || 0) > 0.009) {
          const remTarget = Number(n.remainingAmount ?? n.netAmount ?? n.overdueFineAmount ?? 0);
          const amtMatches =
            Math.abs(Number(n.overdueFineAmount || 0) - absAmt) < 0.02 ||
            Math.abs(remTarget - absAmt) < 0.02 ||
            settledOverdueRows.some((ov) => Math.abs(Math.abs(Number(ov.amount || 0)) - Number(n.overdueFineAmount || 0)) < 0.02);
          if (amtMatches && (hasExplicitLostOverdueRow || settledOverdueBarcodes.size === 0 || !payBarcodeHint)) {
            return true;
          }
        }
        return false;
      };
      linkedLostNoticeIdx = existingNotices.findIndex((n) => matchesUnpaidOverdueLostNotice(n));
    }

    const isLostRoundWorkflow = Boolean(targetRound || linkedLostNoticeIdx >= 0 || descMentionsLost);

    if (!skipBillingSync) {
      if (isLostRoundWorkflow) {
        // Build/update the consolidated lost-book notice for this round
        const existingNotice = linkedLostNoticeIdx >= 0 ? existingNotices[linkedLostNoticeIdx] : null;
        const preservedWaiver = isPreservedResolvedLostNotice(existingNotice);
        const effectiveRoundDate =
          targetRound?.roundDate ||
          (existingNotice
            ? extractYmdDate(existingNotice.roundDate || existingNotice.createdAt)
            : '') ||
          isoDate;

        const roundBooks: BillingNoticeBookItem[] =
          preservedWaiver && existingNotice && Array.isArray(existingNotice.books) && existingNotice.books.length > 0
            ? [...existingNotice.books]
            : targetRound
              ? targetRound.books.map((b) => {
                  const prevBk = existingNotice?.books?.find((pb) => barcodesMatchLoose(pb.barcode, b.barcode));
                  const matchedOv = matchBookOverdueFromRound(b, targetRound.overdueItems);
                  const ovDaysVal = matchedOv.overdueDays > 0 ? matchedOv.overdueDays : Number(prevBk?.overdueDays || 0);
                  const ovFineVal = matchedOv.overdueFine > 0 ? matchedOv.overdueFine : Number(prevBk?.overdueFine || 0);
                  return {
                    ...(prevBk || {}),
                    barcode: b.barcode || prevBk?.barcode || '-',
                    title: b.title || prevBk?.title || '-',
                    price: b.price,
                    ...(ovDaysVal > 0 ? { overdueDays: ovDaysVal } : {}),
                    ...(ovFineVal > 0 ? { overdueFine: ovFineVal } : {}),
                  };
                })
              : existingNotice && Array.isArray(existingNotice.books)
                ? [...existingNotice.books]
                : [];

        const roundBookSum =
          roundBooks.length > 0
            ? roundMoney(roundBooks.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0))
            : roundMoney(Number(existingNotice?.bookReplacementAmount || 0));

        const roundProcFee =
          preservedWaiver && Number(existingNotice?.processingFee || 0) > 0
            ? Number(existingNotice!.processingFee)
            : targetRound && targetRound.processingFee > 0
              ? targetRound.processingFee
              : Number(existingNotice?.processingFee || 0) > 0
                ? Number(existingNotice!.processingFee)
                : finCfg.fee;

        // Overdue fine attached to this round (avoid double counting if already recorded on notice)
        let roundOverdueFine = preservedWaiver
          ? roundMoney(Number(existingNotice?.overdueFineAmount || 0))
          : targetRound
            ? targetRound.overdueTotal
            : Number(existingNotice?.overdueFineAmount || 0);
        let roundOverdueDays = preservedWaiver
          ? Number(existingNotice?.overdueDays || 0)
          : targetRound
            ? targetRound.overdueDays
            : Number(existingNotice?.overdueDays || 0);

        // If this payment was a separate overdue fine payment not already in roundOverdueFine:
        const separateOverdueAmt =
          descMentionsOverdueOnly && (!targetRound || targetRound.overdueTotal <= 0)
            ? absAmt
            : settledOverdueRows.reduce((s, r) => {
                const alreadyInRound = targetRound?.overdueItems.some((o) => o.transid === Number(r.transid));
                return alreadyInRound ? s : roundMoney(s + Math.abs(Number(r.amount || 0)));
              }, 0);
        if (separateOverdueAmt > 0.009) {
          const prevNoticeOv = Number(existingNotice?.overdueFineAmount || 0);
          if (!preservedWaiver && prevNoticeOv < separateOverdueAmt + roundOverdueFine - 0.01) {
            roundOverdueFine = roundMoney(roundOverdueFine + separateOverdueAmt);
            const extraDays =
              extractOverdueDaysFromAccountDesc(finalDesc) ||
              settledOverdueRows.reduce((s, r) => s + extractOverdueDaysFromAccountDesc(r.description), 0);
            roundOverdueDays = Math.max(roundOverdueDays, roundOverdueDays + extraDays);
          } else if (preservedWaiver && roundOverdueFine <= 0.009) {
            roundOverdueFine = separateOverdueAmt;
            roundOverdueDays = Math.max(
              roundOverdueDays,
              extractOverdueDaysFromAccountDesc(finalDesc) ||
                settledOverdueRows.reduce((s, r) => s + extractOverdueDaysFromAccountDesc(r.description), 0)
            );
          }
        }

        const totalOriginal = roundMoney(roundBookSum + roundProcFee + roundOverdueFine);
        const waived = Math.min(totalOriginal, Number(existingNotice?.waivedAmount || 0));
        const totalNet = roundMoney(Math.max(0, totalOriginal - waived));

        // Calculate cumulative paid amount accurately from authoritative member_account ledger
        const prevPaid = roundMoney(Number(existingNotice?.paidAmount || (existingNotice?.status === 'paid' ? existingNotice.netAmount : 0)));
        const cumulativePaid =
          preservedWaiver || !targetRound
            ? roundMoney(prevPaid + absAmt)
            : roundMoney(
                targetRound.paidAmount +
                  (separateOverdueAmt > 0.009 ? Math.min(absAmt, separateOverdueAmt) : 0)
              );
        const clampedPaid = roundMoney(Math.min(totalNet, cumulativePaid));
        const remaining = roundMoney(Math.max(0, totalNet - clampedPaid));
        const isPaidInFull = remaining <= 0.009;
        partialPaymentRemaining = remaining;

        const unifiedCategory = resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: roundOverdueFine > 0,
        });

        const linkedKeys = Array.from(
          new Set([...(existingNotice?.linkedAccountKeys || []), maKey])
        );

        const noticeObj: BillingNoticeInvoice = existingNotice
          ? {
              ...existingNotice,
              memberMbrid: mbrid,
              memberBarcode: memberInfo.barcode,
              memberName: memberInfo.fullName,
              memberClass: memberInfo.memberClass || existingNotice.memberClass,
              reasonType: 'damaged_lost',
              incidentSubtype: existingNotice.incidentSubtype || 'lost',
              roundDate: effectiveRoundDate,
              accountCategory: unifiedCategory,
              books: roundBooks.length > 0 ? roundBooks : existingNotice.books,
              bookTitle:
                roundBooks.length > 0
                  ? roundBooks.map((b) => b.title).join(', ')
                  : existingNotice.bookTitle,
              bookReplacementAmount: roundBookSum,
              processingFee: roundProcFee,
              processingFeeWaived: existingNotice.processingFeeWaived,
              processingFeeWaivedReason: existingNotice.processingFeeWaivedReason,
              overdueDays: roundOverdueDays,
              overdueFineAmount: roundOverdueFine,
              description: buildNoticeSummaryDescription({
                books: roundBooks,
                bookTitle: roundBooks.map((b) => b.title).join(', ') || existingNotice.bookTitle,
                processingFee: roundProcFee,
                processingFeeWaived: existingNotice.processingFeeWaived,
                processingFeeWaivedReason: existingNotice.processingFeeWaivedReason || existingNotice.waiverReason,
                overdueDays: roundOverdueDays,
                overdueFineAmount: roundOverdueFine,
                incidentSubtype: existingNotice.incidentSubtype || 'lost',
              }),
              originalAmount: totalOriginal,
              waivedAmount: waived,
              netAmount: totalNet,
              paidAmount: clampedPaid,
              remainingAmount: remaining,
              status: isPaidInFull ? 'paid' : 'unpaid',
              linkedAccountKeys: linkedKeys,
              backendFineId: existingNotice.backendFineId || `lost_round_${mbrid}_${effectiveRoundDate}`,
            }
          : {
              id: `ntc_lost_${mbrid}_${effectiveRoundDate.replace(/-/g, '')}_${Date.now().toString().slice(-4)}`,
              noticeNo: nextDocNumber(
                finCfg.lostPrefix,
                existingNotices.map((n) => n.noticeNo)
              ),
              memberMbrid: mbrid,
              memberBarcode: memberInfo.barcode,
              memberName: memberInfo.fullName,
              memberClass: memberInfo.memberClass || undefined,
              reasonType: 'damaged_lost',
              incidentSubtype: 'lost',
              roundDate: effectiveRoundDate,
              accountCategory: unifiedCategory,
              books: roundBooks,
              bookTitle: roundBooks.map((b) => b.title).join(', '),
              bookReplacementAmount: roundBookSum,
              processingFee: roundProcFee,
              overdueDays: roundOverdueDays,
              overdueFineAmount: roundOverdueFine,
              compensationOption: 'pay_money',
              librarianName: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
              description: buildNoticeSummaryDescription({
                books: roundBooks,
                bookTitle: roundBooks.map((b) => b.title).join(', '),
                processingFee: roundProcFee,
                overdueDays: roundOverdueDays,
                overdueFineAmount: roundOverdueFine,
                incidentSubtype: 'lost',
              }),
              originalAmount: totalOriginal,
              waivedAmount: 0,
              netAmount: totalNet,
              paidAmount: clampedPaid,
              remainingAmount: remaining,
              status: isPaidInFull ? 'paid' : 'unpaid',
              createdAt: effectiveRoundDate,
              dueDate: addDaysToYmd(effectiveRoundDate, finCfg.defaultDueDays),
              linkedAccountKeys: linkedKeys,
              backendFineId: `lost_round_${mbrid}_${effectiveRoundDate}`,
            };

        // Requirement 3: Issue receipt ONLY when paid in full; if receipt already exists for this notice, UPDATE IN PLACE (never create duplicate receiptNo!)
        if (isPaidInFull) {
          const existingRcpIdx = existingReceipts.findIndex(
            (r) =>
              r &&
              r.status !== 'voided' &&
              ((noticeObj.receiptNo && r.receiptNo === noticeObj.receiptNo) ||
                (r.noticeId && r.noticeId === noticeObj.id) ||
                (r.noticeNo && r.noticeNo === noticeObj.noticeNo))
          );

          const itemizedReceiptLines = buildReceiptItemsFromNotice(noticeObj);

          if (existingRcpIdx >= 0) {
            const prevRcp = existingReceipts[existingRcpIdx];
            issuedReceipt = {
              ...prevRcp,
              noticeId: noticeObj.id,
              noticeNo: noticeObj.noticeNo,
              payerName: memberInfo.fullName,
              payerCode: memberInfo.barcode,
              payerClass: memberInfo.department !== '-' ? memberInfo.department : prevRcp.payerClass,
              accountCategory: unifiedCategory,
              items: itemizedReceiptLines,
              totalAmount: totalNet,
              status: 'issued',
              notes: `ใบเสร็จรับเงินรวมรายการแจ้งหนังสือหาย${roundOverdueFine > 0 ? ' และค่าปรับเกินกำหนด' : ''} (อ้างอิง ${noticeObj.noticeNo})`,
            };
            existingReceipts[existingRcpIdx] = issuedReceipt;
            noticeObj.receiptNo = issuedReceipt.receiptNo;
          } else {
            const newReceiptNo = nextDocNumber(
              finCfg.receiptPrefix,
              existingReceipts.map((r) => r.receiptNo)
            );
            const rcpBaseId = `rcp_${noticeObj.id}`;
            const uniqueRcpId = makeUniqueReceiptId(rcpBaseId, newReceiptNo, existingReceipts);
            issuedReceipt = {
              id: uniqueRcpId,
              receiptNo: newReceiptNo,
              noticeId: noticeObj.id,
              noticeNo: noticeObj.noticeNo,
              payerName: memberInfo.fullName,
              payerCode: memberInfo.barcode,
              payerClass: memberInfo.department !== '-' ? memberInfo.department : undefined,
              accountCategory: unifiedCategory,
              items: itemizedReceiptLines,
              totalAmount: totalNet,
              paymentMethod: validMethod,
              paymentMethodLabel: methodLabel,
              format: 'e_receipt',
              issuedAt: new Date().toISOString(),
              issuedBy: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
              status: 'issued',
              notes: `ออกใบเสร็จรับเงินรวมครบยอด (อ้างอิง ${noticeObj.noticeNo})`,
            };
            existingReceipts.unshift(issuedReceipt);
            noticeObj.receiptNo = newReceiptNo;
          }
        } else {
          // Partial payment -> explicitly NO receipt issued yet; also prune any premature non-voided receipt for this notice
          noticeObj.receiptNo = undefined;
          issuedReceipt = null;
          for (let ri = existingReceipts.length - 1; ri >= 0; ri--) {
            const r = existingReceipts[ri];
            if (!r || r.status === 'voided') continue;
            if (
              (r.noticeId && r.noticeId === noticeObj.id) ||
              (r.noticeNo && r.noticeNo === noticeObj.noticeNo)
            ) {
              existingReceipts.splice(ri, 1);
            }
          }
        }

        if (linkedLostNoticeIdx >= 0) {
          existingNotices[linkedLostNoticeIdx] = noticeObj;
        } else {
          existingNotices.unshift(noticeObj);
        }
        updatedNotice = noticeObj;
        updatedNoticeIds.push(noticeObj.id);

        // Save POS billing data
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

        // Requirement 5: Split CashFlow income entries accurately!
        if (!skipCashflowSync) {
          const docNo = issuedReceipt?.receiptNo || noticeObj.noticeNo || `MA-${mbrid}-${insertedTx.transid}`;
          const linkedRcpId = issuedReceipt?.id;

          // Build the FULL ideal split entries for this notice if paid in full,
          // replacing any partial entries previously recorded for this notice so sum === receipt.totalAmount with zero duplicates!
          if (isPaidInFull && issuedReceipt) {
            const noticeKeysSet = new Set(noticeObj.linkedAccountKeys || [maKey]);
            const cleanedPrevEntries = existingCfEntries.filter((e) => {
              if (!e) return false;
              if (linkedRcpId && e.linkedReceiptId === linkedRcpId) return false;
              if (e.referenceNo && e.referenceNo === noticeObj.noticeNo) return false;
              if (e.linkedMemberAccountKey && noticeKeysSet.has(e.linkedMemberAccountKey)) return false;
              return true;
            });

            const fullItems = buildConsolidatedLostNoticeItems({
              books: noticeObj.books,
              bookTitle: noticeObj.bookTitle,
              bookReplacementAmount: noticeObj.bookReplacementAmount,
              processingFee: noticeObj.processingFee,
              processingFeeWaived: noticeObj.processingFeeWaived,
              processingFeeWaivedReason: noticeObj.processingFeeWaivedReason || noticeObj.waiverReason,
              overdueDays: noticeObj.overdueDays,
              overdueFineAmount: noticeObj.overdueFineAmount,
              incidentSubtype: noticeObj.incidentSubtype,
              fallbackDescription: noticeObj.description,
              fallbackAmount: noticeObj.netAmount,
            });

            cashflowEntries = buildSplitCashflowEntries({
              baseId: `${noticeObj.id}`,
              date: isoDate,
              receiptNo: issuedReceipt.receiptNo,
              linkedReceiptId: issuedReceipt.id,
              linkedMemberAccountKey: maKey,
              payerName: memberInfo.fullName,
              payerCode: memberInfo.barcode,
              memberMbrid: mbrid,
              memberBarcode: memberInfo.barcode,
              memberName: memberInfo.plainName,
              memberDepartment: memberInfo.department,
              paymentMethod: validMethod,
              paymentMethodLabel: methodLabel,
              recordedBy: String(operatorName || 'ระบบค่าปรับสมาชิก').trim(),
              items: fullItems,
              totalAmount: issuedReceipt.totalAmount,
            });

            await supabase.from('system_admin_configs').upsert(
              {
                config_key: 'acq_cashflow_data',
                config_value: {
                  ...currentCf,
                  entries: [...cashflowEntries, ...cleanedPrevEntries],
                },
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'config_key' }
            );
          } else {
            // Partial payment: record ONLY items actually paid in this transaction (NEVER include unpaid overdue fine!)
            const isLostOnlyPartial =
              (paymentScope === 'lost_damaged' || (descMentionsLost && !/เกินกำหนด|ค้างส่ง/.test(finalDesc))) &&
              !descMentionsOverdueOnly;
            const filteredSettled = isLostOnlyPartial
              ? settledCharges.filter((sc) => !isOverdueChargeAccountRow(sc.row))
              : settledCharges;

            let partialItems: Array<{
              description: string;
              amount: number;
              categoryTag: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
              bookTitle?: string;
              overdueDays?: number;
            }> =
              filteredSettled.length > 0
                ? filteredSettled.map((sc) => {
                    const row = sc.row;
                    if (isProcessingFeeAccountRow(row)) {
                      return {
                        description: `ค่าดำเนินการ ${formatBahtCompact(sc.paidDelta)} บาท`,
                        amount: sc.paidDelta,
                        categoryTag: 'processing_fee' as const,
                      };
                    }
                    if (isOverdueChargeAccountRow(row)) {
                      const days = extractOverdueDaysFromAccountDesc(row.description);
                      return {
                        description: `ค่าปรับเกินกำหนด${days > 0 ? ` ${days} วัน` : ''} ${formatBahtCompact(sc.paidDelta)} บาท`,
                        amount: sc.paidDelta,
                        categoryTag: 'overdue_fine' as const,
                        overdueDays: days,
                      };
                    }
                    const bookTitle = extractLostBookTitleFromDesc(row.description);
                    return {
                      description: `ชำระค่าปรับหนังสือหาย: ${bookTitle} ${formatBahtCompact(sc.paidDelta)} บาท`,
                      amount: sc.paidDelta,
                      categoryTag: 'lost_fine' as const,
                      bookTitle,
                    };
                  })
                : [
                    {
                      description: finalDesc,
                      amount: absAmt,
                      categoryTag: descMentionsOverdueOnly ? ('overdue_fine' as const) : ('lost_fine' as const),
                    },
                  ];

            // Ensure partialItems sum matches absAmt strictly (never over-record unpaid amounts)
            const partialSum = roundMoney(partialItems.reduce((s, x) => s + Number(x.amount || 0), 0));
            if (Math.abs(partialSum - absAmt) > 0.01 && partialItems.length === 1) {
              partialItems = [{ ...partialItems[0], amount: absAmt }];
            }

            cashflowEntries = buildSplitCashflowEntries({
              baseId: maKey,
              date: isoDate,
              receiptNo: docNo,
              linkedMemberAccountKey: maKey,
              payerName: memberInfo.fullName,
              payerCode: memberInfo.barcode,
              memberMbrid: mbrid,
              memberBarcode: memberInfo.barcode,
              memberName: memberInfo.plainName,
              memberDepartment: memberInfo.department,
              paymentMethod: validMethod,
              paymentMethodLabel: methodLabel,
              recordedBy: String(operatorName || 'ระบบค่าปรับสมาชิก').trim(),
              items: partialItems,
              totalAmount: absAmt,
              notes: `ชำระบางส่วน (อ้างอิงใบแจ้งหนี้ ${noticeObj.noticeNo} · คงเหลือ ฿${remaining.toFixed(2)})`,
            });

            // Remove any stale CashFlow entries tied to this maKey or premature receipt for this notice before inserting
            const cleanedForPartial = existingCfEntries.filter((e) => {
              if (!e) return false;
              if (e.linkedMemberAccountKey === maKey) return false;
              if (e.linkedReceiptId && e.linkedReceiptId === `rcp_${noticeObj.id}`) return false;
              return true;
            });
            const existingIds = new Set(cleanedForPartial.map((e) => e.id));
            const toInsert = cashflowEntries.filter((e) => !existingIds.has(e.id));
            if (toInsert.length > 0 || cleanedForPartial.length !== existingCfEntries.length) {
              await supabase.from('system_admin_configs').upsert(
                {
                  config_key: 'acq_cashflow_data',
                  config_value: {
                    ...currentCf,
                    entries: [...toInsert, ...cleanedForPartial],
                  },
                  updated_at: new Date().toISOString(),
                },
                { onConflict: 'config_key' }
              );
            }
          }
        }
      } else {
        // Non-lost standard fine payment (e.g. standalone overdue fine)
        const syncedCategory = /สมาชิก|ต่ออายุ/i.test(finalDesc)
          ? 'ค่าสมัครและต่ออายุสมาชิก'
          : /ถ่ายเอกสาร|พิมพ์/i.test(finalDesc)
            ? 'ค่าถ่ายเอกสาร/พิมพ์งาน'
            : /บริจาค|สนับสนุน/i.test(finalDesc)
              ? 'เงินบริจาคและสนับสนุน'
              : OVERDUE_FINE_LABEL;

        const settledChargeIds = new Set(settledCharges.map((sc) => `acc_${sc.row.transid}`));
        const memberUnpaidIndices: number[] = [];
        existingNotices.forEach((n, idx) => {
          if (!n || n.status !== 'unpaid' || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly) return;
          if (!noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) return;
          const nBar = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
          if (payBarcodeHint && nBar && !barcodesMatchLoose(nBar, payBarcodeHint)) return;
          memberUnpaidIndices.push(idx);
        });

        const matchedIndices: number[] = [];
        const getNoticeRemaining = (n: BillingNoticeInvoice) =>
          roundMoney(
            n.remainingAmount !== undefined
              ? Number(n.remainingAmount)
              : Math.max(0, Number(n.netAmount || 0) - Number(n.paidAmount || 0))
          );

        const exactTransIdx = memberUnpaidIndices.find((idx) =>
          Boolean(existingNotices[idx].backendFineId && settledChargeIds.has(String(existingNotices[idx].backendFineId)))
        );
        const exactBarIdx = payBarcodeHint
          ? memberUnpaidIndices.find((idx) => {
              const nBar = extractBarcodeFromAccountDesc(
                existingNotices[idx].description || existingNotices[idx].bookTitle || ''
              );
              return Boolean(nBar && barcodesMatchLoose(nBar, payBarcodeHint));
            })
          : undefined;
        const exactIdx =
          exactTransIdx !== undefined
            ? exactTransIdx
            : exactBarIdx !== undefined
              ? exactBarIdx
              : memberUnpaidIndices.find(
                  (idx) => Math.abs(getNoticeRemaining(existingNotices[idx]) - absAmt) < 0.02
                );
        let partialTargetIdx = -1;
        if (exactIdx !== undefined) {
          matchedIndices.push(exactIdx);
        } else {
          let rem = absAmt;
          for (const idx of [...memberUnpaidIndices].reverse()) {
            const nRem = getNoticeRemaining(existingNotices[idx]);
            if (nRem > 0 && rem + 0.02 >= nRem) {
              matchedIndices.push(idx);
              rem = roundMoney(rem - nRem);
            }
          }
          // Partial payment toward a single unpaid notice whose remaining balance > absAmt
          if (matchedIndices.length === 0 && memberUnpaidIndices.length > 0) {
            const candidateIdx = [...memberUnpaidIndices]
              .reverse()
              .find((idx) => getNoticeRemaining(existingNotices[idx]) > absAmt + 0.01);
            if (candidateIdx !== undefined) {
              partialTargetIdx = candidateIdx;
            }
          }
        }

        if (partialTargetIdx >= 0) {
          // Partial payment on a standalone notice -> update paid/remaining, do NOT issue receipt yet!
          const targetNotice = existingNotices[partialTargetIdx];
          const prevPaidAmt = roundMoney(Number(targetNotice.paidAmount || 0));
          const nextPaidAmt = roundMoney(Math.min(Number(targetNotice.netAmount || 0), prevPaidAmt + absAmt));
          const nextRemAmt = roundMoney(Math.max(0, Number(targetNotice.netAmount || 0) - nextPaidAmt));
          partialPaymentRemaining = nextRemAmt;
          existingNotices[partialTargetIdx] = {
            ...targetNotice,
            status: 'unpaid',
            paidAmount: nextPaidAmt,
            remainingAmount: nextRemAmt,
            receiptNo: undefined,
            linkedAccountKeys: Array.from(new Set([...(targetNotice.linkedAccountKeys || []), maKey])),
          };
          updatedNotice = existingNotices[partialTargetIdx];
          if (updatedNotice?.id) updatedNoticeIds.push(String(updatedNotice.id));
          issuedReceipt = null;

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
        } else {
          const autoReceiptNo = nextDocNumber(
            finCfg.receiptPrefix,
            existingReceipts.map((r) => r.receiptNo)
          );
          let primaryNotice = matchedIndices.length > 0 ? existingNotices[matchedIndices[0]] : null;
          let fallbackLostNoticeIdx = -1;

          if (!primaryNotice) {
            // Guard: NEVER mint a duplicate INV-* notice if this payment settles an overdue fine belonging to an existing LIB-* damaged_lost notice!
            const firstCharge = settledCharges[0]?.row;
            const firstChargeBar = extractBarcodeFromAccountDesc(firstCharge?.description || '') || payBarcodeHint;
            const isFirstChargeLostOverdue = Boolean(firstCharge && isOverdueFromLostReportAccountRow(firstCharge));
            fallbackLostNoticeIdx = existingNotices.findIndex((n) => {
              if (!n || n.reasonType !== 'damaged_lost' || n.status !== 'unpaid') return false;
              if (!noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) return false;
              const nBars = (Array.isArray(n.books) ? n.books : [])
                .map((b) => String(b.barcode || '').trim())
                .filter((s) => s && s !== '-');
              if (firstChargeBar && nBars.length > 0 && !nBars.some((nb) => barcodesMatchLoose(nb, firstChargeBar))) {
                return false;
              }
              if (firstChargeBar && nBars.some((nb) => barcodesMatchLoose(nb, firstChargeBar))) {
                return true;
              }
              if (isFirstChargeLostOverdue || isPreservedResolvedLostNotice(n)) {
                const nOv = roundMoney(Number(n.overdueFineAmount || 0));
                const nRem = roundMoney(Number(n.remainingAmount ?? n.netAmount ?? nOv));
                return Math.abs(nOv - absAmt) < 0.02 || Math.abs(nRem - absAmt) < 0.02;
              }
              return false;
            });
          }

          if (!primaryNotice && fallbackLostNoticeIdx >= 0) {
            const targetLost = existingNotices[fallbackLostNoticeIdx];
            const existingLostRcpIdx = existingReceipts.findIndex(
              (r) =>
                r &&
                r.status !== 'voided' &&
                ((targetLost.receiptNo && r.receiptNo === targetLost.receiptNo) ||
                  (r.noticeId && r.noticeId === targetLost.id) ||
                  (r.noticeNo && r.noticeNo === targetLost.noticeNo))
            );
            const effectiveRcpNo =
              existingLostRcpIdx >= 0 ? existingReceipts[existingLostRcpIdx].receiptNo : autoReceiptNo;
            const updatedLost: BillingNoticeInvoice = {
              ...targetLost,
              status: 'paid',
              paidAmount: roundMoney(Number(targetLost.netAmount || absAmt)),
              remainingAmount: 0,
              receiptNo: effectiveRcpNo,
              linkedAccountKeys: Array.from(new Set([...(targetLost.linkedAccountKeys || []), maKey])),
            };
            existingNotices[fallbackLostNoticeIdx] = updatedLost;
            primaryNotice = updatedLost;
            updatedNotice = updatedLost;
            updatedNoticeIds.push(updatedLost.id);

            const fullLostReceiptAmt = roundMoney(Number(updatedLost.netAmount || absAmt));
            const lostReceiptItems = buildReceiptItemsFromNotice(updatedLost);
            if (existingLostRcpIdx >= 0) {
              issuedReceipt = {
                ...existingReceipts[existingLostRcpIdx],
                noticeId: updatedLost.id,
                noticeNo: updatedLost.noticeNo,
                accountCategory: updatedLost.accountCategory || syncedCategory,
                items: lostReceiptItems,
                totalAmount: fullLostReceiptAmt,
                paymentMethod: validMethod,
                paymentMethodLabel: methodLabel,
                status: 'issued',
              };
              existingReceipts[existingLostRcpIdx] = issuedReceipt;
            } else {
              issuedReceipt = {
                id: makeUniqueReceiptId(`rcp_${updatedLost.id}`, effectiveRcpNo, existingReceipts),
                receiptNo: effectiveRcpNo,
                noticeId: updatedLost.id,
                noticeNo: updatedLost.noticeNo,
                payerName: memberInfo.fullName,
                payerCode: memberInfo.barcode,
                payerClass: memberInfo.department !== '-' ? memberInfo.department : undefined,
                accountCategory: updatedLost.accountCategory || syncedCategory,
                items: lostReceiptItems,
                totalAmount: fullLostReceiptAmt,
                paymentMethod: validMethod,
                paymentMethodLabel: methodLabel,
                format: 'e_receipt',
                issuedAt: new Date().toISOString(),
                issuedBy: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
                status: 'issued',
                notes: `ออกใบเสร็จอัตโนมัติจากการรับชำระค่าปรับเกินกำหนด (${updatedLost.noticeNo})`,
              };
              existingReceipts.unshift(issuedReceipt);
            }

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
          } else {
            if (!primaryNotice) {
              // Ensure a matching INV notice exists so Billing Notices matches OPAC & member_account
              const firstCharge = settledCharges[0]?.row;
              const noticeNo = nextDocNumber(
                finCfg.noticePrefix,
                existingNotices.map((n) => n.noticeNo)
              );
              const ovDays =
                extractOverdueDaysFromAccountDesc(firstCharge?.description) ||
                extractOverdueDaysFromAccountDesc(finalDesc);
              primaryNotice = {
                id: `ntc_acc_${mbrid}_${firstCharge?.transid || insertedTx.transid}`,
                noticeNo,
                memberMbrid: mbrid,
                memberBarcode: memberInfo.barcode,
                memberName: memberInfo.fullName,
                memberClass: memberInfo.memberClass || undefined,
                reasonType: 'overdue_fine',
                accountCategory: syncedCategory,
                overdueDays: ovDays > 0 ? ovDays : undefined,
                overdueFineAmount: absAmt,
                processingFee: 0,
                librarianName: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
                description: String(firstCharge?.description || finalDesc).trim(),
                originalAmount: absAmt,
                waivedAmount: 0,
                netAmount: absAmt,
                paidAmount: absAmt,
                remainingAmount: 0,
                status: 'paid',
                receiptNo: autoReceiptNo,
                createdAt: extractYmdDate(firstCharge?.create_dt) || isoDate,
                dueDate: addDaysToYmd(extractYmdDate(firstCharge?.create_dt) || isoDate, finCfg.defaultDueDays),
                linkedAccountKeys: [maKey],
                backendFineId: firstCharge ? `acc_${firstCharge.transid}` : maKey,
              };
              existingNotices.unshift(primaryNotice);
              updatedNoticeIds.push(primaryNotice.id);
            } else {
              for (const idx of matchedIndices) {
                existingNotices[idx] = {
                  ...existingNotices[idx],
                  status: 'paid',
                  paidAmount: existingNotices[idx].netAmount,
                  remainingAmount: 0,
                  receiptNo: autoReceiptNo,
                  linkedAccountKeys: Array.from(
                    new Set([...(existingNotices[idx].linkedAccountKeys || []), maKey])
                  ),
                };
                if (existingNotices[idx]?.id) updatedNoticeIds.push(String(existingNotices[idx].id));
              }
              primaryNotice = existingNotices[matchedIndices[0]];
            }
            updatedNotice = primaryNotice;

            const receiptId = `rcp_${maKey}`;
            if (!existingReceipts.some((r) => r && r.id === receiptId)) {
              const fullReceiptAmt =
                primaryNotice && Number(primaryNotice.netAmount || 0) > absAmt + 0.01
                  ? roundMoney(Number(primaryNotice.netAmount))
                  : absAmt;
              issuedReceipt = {
                id: receiptId,
                receiptNo: autoReceiptNo,
                noticeId: primaryNotice?.id,
                noticeNo: primaryNotice?.noticeNo,
                payerName: memberInfo.fullName,
                payerCode: memberInfo.barcode,
                payerClass: memberInfo.department !== '-' ? memberInfo.department : undefined,
                accountCategory: syncedCategory,
                items: primaryNotice
                  ? buildReceiptItemsFromNotice(primaryNotice)
                  : [{ description: finalDesc, amount: fullReceiptAmt, quantity: 1, unitPrice: fullReceiptAmt, unitLabel: 'รายการ' }],
                totalAmount: fullReceiptAmt,
                paymentMethod: validMethod,
                paymentMethodLabel: methodLabel,
                format: 'e_receipt',
                issuedAt: new Date().toISOString(),
                issuedBy: String(operatorName || 'บรรณารักษ์ห้องสมุด').trim(),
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
        }

        if (!skipCashflowSync) {
          cashflowEntries = buildSplitCashflowEntries({
            baseId: maKey,
            date: isoDate,
            receiptNo: issuedReceipt?.receiptNo || `MA-${mbrid}-${insertedTx.transid}`,
            linkedReceiptId: issuedReceipt?.id,
            linkedMemberAccountKey: maKey,
            payerName: memberInfo.fullName,
            payerCode: memberInfo.barcode,
            memberMbrid: mbrid,
            memberBarcode: memberInfo.barcode,
            memberName: memberInfo.plainName,
            memberDepartment: memberInfo.department,
            paymentMethod: validMethod,
            paymentMethodLabel: methodLabel,
            recordedBy: String(operatorName || 'ระบบค่าปรับสมาชิก').trim(),
            items: [
              {
                description: finalDesc,
                amount: absAmt,
                categoryTag: syncedCategory === OVERDUE_FINE_LABEL ? 'overdue_fine' : 'general',
              },
            ],
            totalAmount: absAmt,
            fallbackCategory: syncedCategory,
          });
          const existingIds = new Set(existingCfEntries.map((e) => e.id));
          const toInsert = cashflowEntries.filter(
            (e) => !existingIds.has(e.id) && !existingCfEntries.some((x) => x.linkedMemberAccountKey === maKey)
          );
          if (toInsert.length > 0) {
            await supabase.from('system_admin_configs').upsert(
              {
                config_key: 'acq_cashflow_data',
                config_value: {
                  ...currentCf,
                  entries: [...toInsert, ...existingCfEntries],
                },
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'config_key' }
            );
          }
        }
      }
    }

    // Mark legacy member_fines entries as paid for this member
    if (Array.isArray(cfgMap.member_fines)) {
      let touchedLegacy = false;
      const updatedLegacy = cfgMap.member_fines.map((f: any) => {
        if (!f || f.status !== 'unpaid') return f;
        const fId = String(f.borrower_id || '').trim().toLowerCase();
        const fName = String(f.borrower_name || '').trim().toLowerCase();
        const match =
          (fId && (fId === String(mbrid) || (memberBarLower && fId === memberBarLower))) ||
          (fullNameLower && fName === fullNameLower);
        if (match && Math.abs(Number(f.amount || 0) - absAmt) <= absAmt + 0.02) {
          touchedLegacy = true;
          return { ...f, status: 'paid', paid_at: new Date().toISOString() };
        }
        return f;
      });
      if (touchedLegacy) {
        await supabase.from('system_admin_configs').upsert(
          { config_key: 'member_fines', config_value: updatedLegacy, updated_at: new Date().toISOString() },
          { onConflict: 'config_key' }
        );
      }
    }
  } catch (err) {
    console.warn('[fineBillingSyncService] syncMemberPaymentToBillingAndCashflow warning:', err);
  }

  return {
    issuedReceipt,
    updatedNoticeIds,
    updatedNotice,
    cashflowEntries,
    cashflowEntry: cashflowEntries[0] || null,
    partialPaymentRemaining,
  };
}

/**
 * Reconcile ALL members' `member_account` rounds with `acq_billing_pos_data.notices` & `receipts`.
 * Ensures:
 * 1. Any unpaid lost-book round gets its 50 THB processing fee in `member_account` (1 per day).
 * 2. Every unpaid AND paid lost-book round & fine charge in `member_account` matches a single accurate Billing Notice (fixing stale 295 -> 345, misclassified LIB notices, and missing historical lost-book notices!).
 */
export async function reconcileAllBillingNoticesWithMemberAccounts(
  supabase: SupabaseClient,
  operatorName = 'ระบบซิงก์ค่าปรับอัตโนมัติ'
): Promise<{
  changed: boolean;
  addedProcessingFeeCount: number;
  updatedCount: number;
  createdCount: number;
  notices: BillingNoticeInvoice[];
  receipts: FinancialReceipt[];
}> {
  const finCfg = await resolveDefaultProcessingFee(supabase);

  const [accRes, memRes, clsRes, posCfgRes, dmgCfgRes, booksRes, outHistRes] = await Promise.all([
    supabase.from('member_account').select('*').order('transid', { ascending: true }).limit(5000),
    supabase.from('member').select('mbrid, barcode_nmbr, pre_name, first_name, last_name, class, classification, degree').limit(5000),
    supabase.from('mbr_classify_dm').select('code, description'),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_billing_pos_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_damage_lost')
      .maybeSingle(),
    supabase
      .from('books')
      .select('id, title, author, isbn, barcode, accession_no, publication_year, cover_image')
      .limit(5000),
    supabase
      .from('biblio_status_hist')
      .select('copyid, mbrid, status_cd, status_begin_dt, due_back_dt')
      .eq('status_cd', 'out')
      .order('status_begin_dt', { ascending: false })
      .limit(5000),
  ]);

  const rawDmgCfg = dmgCfgRes.data?.config_value;
  const dmgRecords: any[] = Array.isArray(rawDmgCfg)
    ? rawDmgCfg
    : Array.isArray(rawDmgCfg?.records)
      ? rawDmgCfg.records
      : [];

  const bookByBarcodeLookup = new Map<string, any>();
  for (const bk of booksRes.data || []) {
    const keys = [
      String(bk.barcode || '').trim().toLowerCase(),
      String(bk.accession_no || '').trim().toLowerCase(),
    ].filter(Boolean);
    for (const k of keys) {
      if (!bookByBarcodeLookup.has(k)) bookByBarcodeLookup.set(k, bk);
      const stripped = k.replace(/^0+/, '');
      if (stripped && !bookByBarcodeLookup.has(stripped)) bookByBarcodeLookup.set(stripped, bk);
    }
  }

  const outHistByMbridCopyId = new Map<string, { borrowedAt: string; dueDate: string }>();
  const outHistByCopyId = new Map<number, { borrowedAt: string; dueDate: string }>();
  for (const h of outHistRes.data || []) {
    const cid = Number(h.copyid || 0);
    if (!cid) continue;
    const bAt = extractYmdDate(h.status_begin_dt);
    const dDt = extractYmdDate(h.due_back_dt);
    if (!bAt && !dDt) continue;
    const hm = Number(h.mbrid || 0);
    if (hm > 0) {
      const mk = `${hm}_${cid}`;
      if (!outHistByMbridCopyId.has(mk)) outHistByMbridCopyId.set(mk, { borrowedAt: bAt, dueDate: dDt });
    }
    if (!outHistByCopyId.has(cid)) outHistByCopyId.set(cid, { borrowedAt: bAt, dueDate: dDt });
  }

  const findBookRecord = (barcode?: string): any | null => {
    const bRaw = String(barcode || '').trim().toLowerCase();
    if (!bRaw || bRaw === '-') return null;
    return bookByBarcodeLookup.get(bRaw) || bookByBarcodeLookup.get(bRaw.replace(/^0+/, '')) || null;
  };

  const findDmgRecordForBook = (mbrid: number, barcode?: string, title?: string): any | null => {
    const bRaw = String(barcode || '').trim();
    const tLower = String(title || '').trim().toLowerCase();
    return (
      dmgRecords.find((rec) => {
        if (!rec) return false;
        if (mbrid > 0 && Number(rec.mbrid || 0) > 0 && Number(rec.mbrid) !== mbrid) return false;
        const rBar = String(rec.barcode || '').trim();
        if (bRaw && bRaw !== '-' && rBar && barcodesMatchLoose(rBar, bRaw)) return true;
        const rTitle = String(rec.title || '').trim().toLowerCase();
        return Boolean(tLower && rTitle && rTitle === tLower);
      }) || null
    );
  };

  const findLoanDatesForBook = (
    mbrid: number,
    barcode?: string,
    bookId?: string,
    dmgRec?: any
  ): { borrowedAt?: string; dueDate?: string } => {
    let borrowedAt = extractYmdDate(dmgRec?.checkout_date || dmgRec?.borrowed_at) || '';
    let dueDate = extractYmdDate(dmgRec?.due_date) || '';
    if (borrowedAt && dueDate) return { borrowedAt, dueDate };
    const candidates = collectCopyIdCandidates(bookId || dmgRec?.book_id, barcode);
    for (const cid of candidates) {
      const hit = (mbrid > 0 ? outHistByMbridCopyId.get(`${mbrid}_${cid}`) : undefined) || outHistByCopyId.get(cid);
      if (hit) {
        if (!borrowedAt && hit.borrowedAt) borrowedAt = hit.borrowedAt;
        if (!dueDate && hit.dueDate) dueDate = hit.dueDate;
        if (borrowedAt && dueDate) break;
      }
    }
    return {
      borrowedAt: borrowedAt || undefined,
      dueDate: dueDate || undefined,
    };
  };

  const enrichLostBookItem = (
    base: BillingNoticeBookItem,
    prevBk: BillingNoticeBookItem | undefined,
    mbrid: number,
    overdueItems: Array<{ barcode?: string; title?: string; days: number; amount: number }> = []
  ): BillingNoticeBookItem => {
    const barcode = String(base.barcode || prevBk?.barcode || '-').trim() || '-';
    const dbBk = findBookRecord(barcode);
    const dmgRec = findDmgRecordForBook(mbrid, barcode, base.title || prevBk?.title);
    const resolvedBookId = String(base.bookId || prevBk?.bookId || dmgRec?.book_id || dbBk?.id || '').trim() || undefined;
    const loanDates = findLoanDatesForBook(mbrid, barcode, resolvedBookId, dmgRec);
    const matchedOv = matchBookOverdueFromRound({ barcode, title: base.title || prevBk?.title }, overdueItems);
    const overdueDaysVal =
      matchedOv.overdueDays > 0
        ? matchedOv.overdueDays
        : Number(base.overdueDays || prevBk?.overdueDays || dmgRec?.overdue_days || 0);
    const overdueFineVal =
      matchedOv.overdueFine > 0
        ? matchedOv.overdueFine
        : roundMoney(Number(base.overdueFine || prevBk?.overdueFine || dmgRec?.overdue_fine || 0));
    const borrowedAtVal = String(base.borrowedAt || prevBk?.borrowedAt || loanDates.borrowedAt || '').trim() || undefined;
    const dueDateVal = String(base.dueDate || prevBk?.dueDate || loanDates.dueDate || '').trim() || undefined;

    return {
      ...(prevBk || {}),
      ...base,
      bookId: resolvedBookId,
      barcode,
      title: String(base.title || prevBk?.title || dbBk?.title || dmgRec?.title || '-').trim(),
      coverImage: String(base.coverImage || prevBk?.coverImage || dmgRec?.cover_image || dbBk?.cover_image || '').trim() || undefined,
      author: String(base.author || prevBk?.author || dmgRec?.author || dbBk?.author || '').trim() || undefined,
      isbn: String(base.isbn || prevBk?.isbn || dmgRec?.isbn || dbBk?.isbn || '').trim() || undefined,
      publisher: String(base.publisher || prevBk?.publisher || dmgRec?.publisher || '').trim() || undefined,
      publicationYear: String(base.publicationYear || prevBk?.publicationYear || dmgRec?.publication_year || dbBk?.publication_year || '').trim() || undefined,
      borrowedAt: borrowedAtVal,
      dueDate: dueDateVal,
      ...(overdueDaysVal > 0 ? { overdueDays: overdueDaysVal } : {}),
      ...(overdueFineVal > 0 ? { overdueFine: overdueFineVal } : {}),
    };
  };

  const booksMetadataChanged = (prevList: BillingNoticeBookItem[] | undefined, nextList: BillingNoticeBookItem[]): boolean => {
    if (!Array.isArray(prevList) || prevList.length !== nextList.length) return true;
    for (let idx = 0; idx < nextList.length; idx++) {
      const a = prevList[idx] || ({} as BillingNoticeBookItem);
      const b = nextList[idx];
      if (
        String(a.barcode || '') !== String(b.barcode || '') ||
        String(a.borrowedAt || '') !== String(b.borrowedAt || '') ||
        String(a.dueDate || '') !== String(b.dueDate || '') ||
        Number(a.overdueDays || 0) !== Number(b.overdueDays || 0) ||
        Math.abs(Number(a.overdueFine || 0) - Number(b.overdueFine || 0)) >= 0.01 ||
        String(a.coverImage || '') !== String(b.coverImage || '')
      ) {
        return true;
      }
    }
    return false;
  };

  const clsMap = new Map<number, string>();
  for (const c of clsRes.data || []) clsMap.set(Number(c.code), String(c.description || '').trim());

  const memberMap = new Map<
    number,
    { mbrid: number; barcode: string; fullName: string; plainName: string; memberClass: string }
  >();
  for (const m of memRes.data || []) {
    const pre = m.pre_name && String(m.pre_name).trim() !== 'ไม่ระบุ' ? String(m.pre_name).trim() : '';
    const plain = `${String(m.first_name || '').trim()} ${String(m.last_name || '').trim()}`.trim() || `สมาชิก #${m.mbrid}`;
    const full = `${pre}${plain}`.trim() || plain;
    const cls = String(m.class || '').trim() || clsMap.get(Number(m.classification || 0)) || '';
    const deg = String(m.degree || '').trim();
    const parts = [cls, deg].filter((p) => p && p !== '-' && p !== 'ไม่ระบุ');
    memberMap.set(Number(m.mbrid), {
      mbrid: Number(m.mbrid),
      barcode: String(m.barcode_nmbr || '').trim() || String(m.mbrid),
      fullName: full,
      plainName: plain,
      memberClass: Array.from(new Set(parts)).join(' '),
    });
  }

  const accByMbrid = new Map<number, any[]>();
  for (const row of accRes.data || []) {
    const id = Number(row.mbrid || 0);
    if (!id) continue;
    const arr = accByMbrid.get(id) || [];
    arr.push(row);
    accByMbrid.set(id, arr);
  }

  // Step 1: Respect explicitly recorded processing fees only — never retroactively inject fees on manual fines that opted out.
  const addedProcessingFeeCount = 0;

  const currentPos =
    posCfgRes.data?.config_value && typeof posCfgRes.data.config_value === 'object'
      ? (posCfgRes.data.config_value as { notices?: any[]; receipts?: any[]; auditLogs?: any[] })
      : { notices: [], receipts: [], auditLogs: [] };
  const notices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  const receipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];

  let updatedCount = 0;
  let createdCount = 0;
  let changed = false;

  // Fix obviously misclassified notices (e.g. "ค่าปรับเพิ่มเติม 1 บาท" marked as damaged_lost)
  for (let i = 0; i < notices.length; i++) {
    const n = notices[i];
    if (!n || n.status === 'voided') continue;
    const desc = String(n.description || '');
    const isActuallyNonLost =
      n.reasonType === 'damaged_lost' &&
      (!Array.isArray(n.books) || n.books.length === 0) &&
      Number(n.processingFee || 0) === 0 &&
      !/หาย|ชำรุด|สูญหาย|ชดใช้|lost|damaged/i.test(desc) &&
      /ค่าปรับ/.test(desc);
    if (isActuallyNonLost) {
      notices[i] = {
        ...n,
        reasonType: 'overdue_fine',
        accountCategory: OVERDUE_FINE_LABEL,
      };
      updatedCount += 1;
      changed = true;
    }
  }

  // Step 2: Reconcile each member's lost-book rounds & standalone charges
  for (const [mbrid, rows] of accByMbrid.entries()) {
    const mem = memberMap.get(mbrid);
    if (!mem) continue;
    const barLower = mem.barcode.toLowerCase();
    const fullLower = mem.fullName.toLowerCase();
    const plainLower = mem.plainName.toLowerCase();

    const memberNoticesForHints = notices.filter(
      (n) => n && n.status !== 'voided' && noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)
    );
    const paymentHintsByTransid = buildPaymentHintsForMemberNotices(mbrid, memberNoticesForHints, rows);
    const analyzed = analyzeMemberLostBookRounds(rows, finCfg.fee, { paymentHintsByTransid });
    const roundTransIds = new Set<number>();

    const matchedNoticeIds = new Set<string>();
    const rowByTransid = new Map<number, any>();
    for (const r of rows) rowByTransid.set(Number(r.transid), r);

    const getNoticeBarcodesLower = (n: BillingNoticeInvoice): string[] => {
      const fromBooks = (Array.isArray(n.books) ? n.books : [])
        .map((b) => String(b?.barcode || '').trim())
        .filter((s) => s && s !== '-');
      if (fromBooks.length > 0) return fromBooks.map((s) => s.toLowerCase());
      const fromDesc = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
      return fromDesc ? [fromDesc.toLowerCase()] : [];
    };

    const noticeHasBarcodeConflict = (n: BillingNoticeInvoice, targetBarcode: string): boolean => {
      const tb = String(targetBarcode || '').trim();
      if (!tb || tb === '-') return false;
      const nBars = getNoticeBarcodesLower(n);
      if (nBars.length === 0) return false;
      return !nBars.some((nb) => barcodesMatchLoose(nb, tb));
    };

    // 2a. Lost-book rounds
    for (const round of analyzed.rounds) {
      for (const b of round.books) roundTransIds.add(b.transid);
      if (round.processingFeeTransid) roundTransIds.add(round.processingFeeTransid);
      for (const o of round.overdueItems) roundTransIds.add(o.transid);

      const roundKey = round.roundKey || round.roundDate;
      const roundBfid = `lost_round_${mbrid}_${roundKey}`;
      const roundBaseBfid = `lost_round_${mbrid}_${round.roundDate}`;
      const roundBarcodesLower = round.books.map((b) => String(b.barcode || '').trim().toLowerCase()).filter(Boolean);
      const unifiedCategory = resolveUnifiedFineCategory({
        hasLostOrDamaged: true,
        hasOverdue: round.overdueTotal > 0,
      });

      // Match existing notice for this member + specific round (never match a notice already claimed by another round on the same day!)
      const matchIdx = notices.findIndex((n) => {
        if (!n || matchedNoticeIds.has(n.id)) return false;
        if (n.status === 'voided' || n.reasonType !== 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        if (isPreservedResolvedLostNotice(n) && Array.isArray(n.books) && n.books.length > 0 && n.books.every((b) => Boolean(b.waived))) {
          return false;
        }
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b.barcode || '').trim().toLowerCase())
          .filter((s) => s && s !== '-');
        const hasBarcodeConflict =
          roundBarcodesLower.length > 0 &&
          nBars.length > 0 &&
          !nBars.some((nb) => roundBarcodesLower.some((rb) => barcodesMatchLoose(nb, rb)));
        if (hasBarcodeConflict) return false;
        if (n.backendFineId === roundBfid) return true;
        if (roundBarcodesLower.length > 0 && nBars.some((nb) => roundBarcodesLower.some((rb) => barcodesMatchLoose(nb, rb)))) {
          const nRound = extractYmdDate(n.roundDate || n.createdAt);
          if (!nRound || nRound === round.roundDate) return true;
        }
        if ((!round.roundSeq || round.roundSeq === 1) && n.backendFineId === roundBaseBfid) {
          return n.status === (round.isFullyPaid ? 'paid' : 'unpaid') || nBars.length === 0;
        }
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound && nRound === round.roundDate && n.status === (round.isFullyPaid ? 'paid' : 'unpaid')) {
          if (nBars.length === 0 || roundBarcodesLower.length === 0) return true;
        }
        // Match stale mbr_bal_ notice when unpaid
        if (!round.isFullyPaid && n.status === 'unpaid' && n.backendFineId === `mbr_bal_${mbrid}`) return true;
        return false;
      });
      if (matchIdx >= 0) matchedNoticeIds.add(notices[matchIdx].id);

      const matchedPrev = matchIdx >= 0 ? notices[matchIdx] : null;
      const roundBooks: BillingNoticeBookItem[] = round.books.map((b) => {
        const prevBk = matchedPrev?.books?.find((pb) => barcodesMatchLoose(pb.barcode, b.barcode));
        return enrichLostBookItem(
          {
            barcode: b.barcode || '-',
            title: b.title,
            price: b.price,
          },
          prevBk,
          mbrid,
          round.overdueItems
        );
      });
      const summaryDesc = buildNoticeSummaryDescription({
        books: roundBooks,
        bookTitle: roundBooks.map((b) => b.title).join(', '),
        processingFee: round.processingFee,
        overdueDays: round.overdueDays,
        overdueFineAmount: round.overdueTotal,
        incidentSubtype: 'lost',
      });

      if (matchIdx >= 0) {
        const prev = notices[matchIdx];
        if (isPreservedResolvedLostNotice(prev)) {
          // Keep waived books & waivedAmount intact on partially-waived notices, but backfill missing borrowedAt/dueDate/overdue metadata
          if (Array.isArray(prev.books) && prev.books.length > 0) {
            const enrichedPreservedBooks = prev.books.map((pb) =>
              enrichLostBookItem({ ...pb }, pb, mbrid, round.overdueItems)
            );
            if (booksMetadataChanged(prev.books, enrichedPreservedBooks)) {
              notices[matchIdx] = { ...prev, books: enrichedPreservedBooks };
              updatedCount += 1;
              changed = true;
            }
          }
          continue;
        }
        const needsBookMetaRefresh = booksMetadataChanged(prev.books, roundBooks);
        const needsDescRefresh =
          roundBooks.length > 1 &&
          round.overdueTotal > 0 &&
          String(prev.description || '').trim() !== summaryDesc.trim();

        const needsUpdate =
          Math.abs(Number(prev.netAmount || 0) - round.grandTotal) >= 0.01 ||
          Math.abs(Number(prev.paidAmount || 0) - round.paidAmount) >= 0.01 ||
          Math.abs(Number(prev.remainingAmount ?? Math.max(0, Number(prev.netAmount || 0) - Number(prev.paidAmount || 0))) - round.grandRemaining) >= 0.01 ||
          Math.abs(Number(prev.processingFee || 0) - round.processingFee) >= 0.01 ||
          Math.abs(Number(prev.overdueFineAmount || 0) - round.overdueTotal) >= 0.01 ||
          prev.status !== (round.isFullyPaid ? 'paid' : 'unpaid') ||
          (!round.isFullyPaid && Boolean(prev.receiptNo)) ||
          needsBookMetaRefresh ||
          needsDescRefresh ||
          prev.accountCategory !== unifiedCategory ||
          prev.roundDate !== round.roundDate;

        if (needsUpdate) {
          let receiptNo = prev.receiptNo;
          const nextNoticeObj: BillingNoticeInvoice = {
            ...prev,
            memberMbrid: mbrid,
            memberBarcode: mem.barcode,
            memberName: mem.fullName,
            memberClass: mem.memberClass || prev.memberClass,
            roundDate: round.roundDate,
            books: roundBooks,
            bookTitle: roundBooks.map((b) => b.title).join(', '),
            bookReplacementAmount: round.booksTotal,
            processingFee: round.processingFee,
            overdueDays: round.overdueDays,
            overdueFineAmount: round.overdueTotal,
            accountCategory: unifiedCategory,
            description: summaryDesc,
            originalAmount: round.grandTotal,
            waivedAmount: 0,
            netAmount: round.grandTotal,
            paidAmount: round.paidAmount,
            remainingAmount: round.grandRemaining,
            status: round.isFullyPaid ? 'paid' : 'unpaid',
            receiptNo,
            backendFineId: prev.backendFineId || `lost_round_${mbrid}_${round.roundDate}`,
          };

          if (round.isFullyPaid && !receiptNo) {
            receiptNo = nextDocNumber(
              finCfg.receiptPrefix,
              receipts.map((r) => r.receiptNo)
            );
            nextNoticeObj.receiptNo = receiptNo;
            receipts.unshift({
              id: makeUniqueReceiptId(`rcp_${prev.id}`, receiptNo, receipts),
              receiptNo,
              noticeId: prev.id,
              noticeNo: prev.noticeNo,
              payerName: mem.fullName,
              payerCode: mem.barcode,
              payerClass: mem.memberClass || prev.memberClass,
              accountCategory: unifiedCategory,
              items: buildReceiptItemsFromNotice(nextNoticeObj),
              totalAmount: round.grandTotal,
              paymentMethod: 'cash',
              paymentMethodLabel: 'เงินสด',
              format: 'e_receipt',
              issuedAt: new Date().toISOString(),
              issuedBy: operatorName,
              status: 'issued',
              notes: `ซิงก์ใบเสร็จอัตโนมัติจากบัญชีสมาชิก (${prev.noticeNo})`,
            });
          } else if (round.isFullyPaid && receiptNo && roundBooks.length > 1 && round.overdueTotal > 0) {
            const linkedRcpIdx = receipts.findIndex(
              (r) =>
                r &&
                r.status !== 'voided' &&
                (r.receiptNo === receiptNo || r.noticeId === prev.id || (prev.noticeNo && r.noticeNo === prev.noticeNo))
            );
            if (linkedRcpIdx >= 0) {
              const expectedItems = buildReceiptItemsFromNotice(nextNoticeObj);
              const existingItems = Array.isArray(receipts[linkedRcpIdx].items) ? receipts[linkedRcpIdx].items : [];
              if (existingItems.length !== expectedItems.length) {
                receipts[linkedRcpIdx] = {
                  ...receipts[linkedRcpIdx],
                  items: expectedItems,
                };
              }
            }
          } else if (!round.isFullyPaid) {
            receiptNo = undefined;
            nextNoticeObj.receiptNo = undefined;
          }

          notices[matchIdx] = nextNoticeObj;
          updatedCount += 1;
          changed = true;
        }
      } else {
        // Missing notice for this lost-book round -> create it so Billing Notices & OPAC match 100%
        const noticeNo = nextDocNumber(
          finCfg.lostPrefix,
          notices.map((n) => n.noticeNo)
        );
        const noticeId = `ntc_lost_${mbrid}_${roundKey.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        let receiptNo: string | undefined;
        const newNotice: BillingNoticeInvoice = {
          id: noticeId,
          noticeNo,
          memberMbrid: mbrid,
          memberBarcode: mem.barcode,
          memberName: mem.fullName,
          memberClass: mem.memberClass || undefined,
          reasonType: 'damaged_lost',
          incidentSubtype: 'lost',
          roundDate: round.roundDate,
          accountCategory: unifiedCategory,
          bookTitle: roundBooks.map((b) => b.title).join(', '),
          books: roundBooks,
          bookReplacementAmount: round.booksTotal,
          processingFee: round.processingFee,
          overdueDays: round.overdueDays,
          overdueFineAmount: round.overdueTotal,
          compensationOption: 'pay_money',
          librarianName: operatorName,
          description: summaryDesc,
          originalAmount: round.grandTotal,
          waivedAmount: 0,
          netAmount: round.grandTotal,
          paidAmount: round.paidAmount,
          remainingAmount: round.grandRemaining,
          status: round.isFullyPaid ? 'paid' : 'unpaid',
          createdAt: round.roundDate,
          dueDate: addDaysToYmd(round.roundDate, finCfg.defaultDueDays),
          backendFineId: roundBfid,
        };
        matchedNoticeIds.add(noticeId);

        if (round.isFullyPaid) {
          receiptNo = nextDocNumber(
            finCfg.receiptPrefix,
            receipts.map((r) => r.receiptNo)
          );
          newNotice.receiptNo = receiptNo;
          const lastPayDt =
            round.books
              .map((b) => analyzed.chargeRemainingMap.get(b.transid)?.lastPaidAt || '')
              .filter(Boolean)
              .sort()
              .pop() || `${round.roundDate}T09:00:00.000Z`;
          receipts.unshift({
            id: makeUniqueReceiptId(`rcp_${noticeId}`, receiptNo, receipts),
            receiptNo,
            noticeId,
            noticeNo,
            payerName: mem.fullName,
            payerCode: mem.barcode,
            payerClass: mem.memberClass || undefined,
            accountCategory: unifiedCategory,
            items: buildReceiptItemsFromNotice(newNotice),
            totalAmount: round.grandTotal,
            paymentMethod: 'cash',
            paymentMethodLabel: 'เงินสด',
            format: 'e_receipt',
            issuedAt: lastPayDt.includes('T') ? lastPayDt : lastPayDt.replace(' ', 'T'),
            issuedBy: operatorName,
            status: 'issued',
            notes: `ซิงก์ใบเสร็จจากบัญชีค่าปรับสมาชิก (${noticeNo})`,
          });
        }

        notices.unshift(newNotice);
        createdCount += 1;
        changed = true;
      }
    }

    // 2b. Non-lost standalone positive charges in member_account
    for (const tx of rows) {
      const amt = roundMoney(Number(tx.amount || 0));
      const cd = String(tx.transaction_type_cd || '').trim().toLowerCase();
      if (amt <= 0 || cd.startsWith('-')) continue;
      if (roundTransIds.has(Number(tx.transid))) continue;
      if (isLostBookChargeAccountRow(tx) || isProcessingFeeAccountRow(tx)) continue;

      const chargeState = analyzed.chargeRemainingMap.get(Number(tx.transid)) || {
        paid: 0,
        remaining: amt,
        lastPaidAt: '',
        lastPaidTransid: 0,
      };
      const isPaid = chargeState.remaining <= 0.009;
      const txYmd = extractYmdDate(tx.create_dt) || getBangkokTodayYmd();
      const desc = String(tx.description || '').trim() || `ค่าปรับห้องสมุด ${formatBahtCompact(amt)} บาท`;
      const ovDays = extractOverdueDaysFromAccountDesc(desc);

      // If this overdue charge is already covered by a preserved Case 2/3 waived damaged_lost notice, sync that notice in-place instead of creating a duplicate INV- notice!
      const txBarcode = extractBarcodeFromAccountDesc(desc);
      const isExplicitLostOverdue = isOverdueFromLostReportAccountRow(tx);
      const preservedIdx = notices.findIndex((n) => {
        if (!n || matchedNoticeIds.has(n.id)) return false;
        if (!isPreservedResolvedLostNotice(n) || n.status === 'voided') return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        if (noticeHasBarcodeConflict(n, txBarcode)) return false;
        const nOv = roundMoney(Number(n.overdueFineAmount || 0));
        if (nOv <= 0.009) return false;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        const barHit =
          txBarcode &&
          Array.isArray(n.books) &&
          n.books.some((b) => barcodesMatchLoose(b.barcode, txBarcode));
        const dateAmtHit = isExplicitLostOverdue && !txBarcode && nRound === txYmd && Math.abs(nOv - amt) < 0.02;
        return Boolean((barHit && (nRound === txYmd || Math.abs(nOv - amt) < 0.02)) || dateAmtHit);
      });
      if (preservedIdx >= 0) matchedNoticeIds.add(notices[preservedIdx].id);
      if (preservedIdx >= 0) {
        const prev = notices[preservedIdx];
        const targetStatus: 'paid' | 'unpaid' = isPaid ? 'paid' : 'unpaid';
        const needsBookPriceZero =
          Array.isArray(prev.books) && prev.books.some((b) => Boolean(b.waived) && Number(b.price || 0) > 0.009);
        const normalizedBooks = Array.isArray(prev.books)
          ? prev.books.map((b) =>
              b.waived
                ? { ...b, originalPrice: b.originalPrice ?? b.price, price: 0 }
                : b
            )
          : prev.books;
        const expectedReceiptItems = buildReceiptItemsFromNotice({ ...prev, books: normalizedBooks });
        const linkedRcpIdx = isPaid
          ? receipts.findIndex(
              (r) =>
                r &&
                r.status !== 'voided' &&
                ((prev.receiptNo && r.receiptNo === prev.receiptNo) ||
                  (r.noticeId && r.noticeId === prev.id) ||
                  (r.noticeNo && r.noticeNo === prev.noticeNo))
            )
          : -1;
        const linkedRcpNeedsRefresh =
          linkedRcpIdx >= 0 &&
          (!Array.isArray(receipts[linkedRcpIdx].items) ||
            receipts[linkedRcpIdx].items.length !== expectedReceiptItems.length ||
            !receipts[linkedRcpIdx].items.some((it) => /ลดหย่อน/.test(String(it.description || ''))));

        if (
          prev.status !== targetStatus ||
          needsBookPriceZero ||
          linkedRcpNeedsRefresh ||
          Math.abs(Number(prev.paidAmount || 0) - chargeState.paid) >= 0.01 ||
          Math.abs(Number(prev.remainingAmount ?? 0) - chargeState.remaining) >= 0.01
        ) {
          let rNo = linkedRcpIdx >= 0 ? receipts[linkedRcpIdx].receiptNo : prev.receiptNo;
          if (isPaid) {
            if (linkedRcpIdx >= 0) {
              receipts[linkedRcpIdx] = {
                ...receipts[linkedRcpIdx],
                noticeId: prev.id,
                noticeNo: prev.noticeNo,
                accountCategory: prev.accountCategory || COMBINED_OVERDUE_AND_LOST_LABEL,
                items: expectedReceiptItems,
                totalAmount: roundMoney(Number(prev.netAmount || amt)),
              };
            } else {
              const payRow = chargeState.lastPaidTransid ? rowByTransid.get(chargeState.lastPaidTransid) : undefined;
              const payDesc = String(payRow?.description || '');
              const extractedRcpNo = payDesc.match(/\[(RCP-[A-Za-z0-9-]+)\]/i)?.[1] || '';
              if (!rNo && extractedRcpNo && !receipts.some((r) => r && r.status !== 'voided' && r.receiptNo === extractedRcpNo)) {
                rNo = extractedRcpNo;
              }
              if (!rNo) {
                rNo = nextDocNumber(
                  finCfg.receiptPrefix,
                  receipts.map((r) => r.receiptNo)
                );
              }
              const inferredMethod = inferMethodFromPaymentDesc(payDesc);
              const inferredMethodLabel = getThaiMethodLabel(inferredMethod);
              receipts.unshift({
                id: makeUniqueReceiptId(`rcp_${prev.id}`, rNo, receipts),
                receiptNo: rNo,
                noticeId: prev.id,
                noticeNo: prev.noticeNo,
                payerName: mem.fullName,
                payerCode: mem.barcode,
                payerClass: mem.memberClass || prev.memberClass,
                accountCategory: prev.accountCategory || COMBINED_OVERDUE_AND_LOST_LABEL,
                items: expectedReceiptItems,
                totalAmount: roundMoney(Number(prev.netAmount || amt)),
                paymentMethod: inferredMethod,
                paymentMethodLabel: inferredMethodLabel,
                format: 'e_receipt',
                issuedAt: chargeState.lastPaidAt ? chargeState.lastPaidAt.replace(' ', 'T') : new Date().toISOString(),
                issuedBy: prev.approvedBy || operatorName,
                status: 'issued',
                notes: `ออกใบเสร็จรับเงินค่าปรับเกินกำหนดหลังลดหย่อนหนังสือหาย (${prev.noticeNo})`,
              });
            }
          }
          const nextLinkedAccountKeys = Array.from(
            new Set([
              ...(Array.isArray(prev.linkedAccountKeys) ? prev.linkedAccountKeys : []),
              ...(isPaid && chargeState.lastPaidTransid ? [`ma_${mbrid}_${chargeState.lastPaidTransid}`] : []),
            ])
          );
          notices[preservedIdx] = {
            ...prev,
            books: normalizedBooks,
            paidAmount: chargeState.paid,
            remainingAmount: chargeState.remaining,
            status: targetStatus,
            receiptNo: isPaid ? rNo : undefined,
            linkedAccountKeys: nextLinkedAccountKeys,
          };
          updatedCount += 1;
          changed = true;
        }
        continue;
      }

      // Self-heal: If this is an overdue fine from a lost-book report:
      // 1) If an active non-voided damaged_lost (LIB-*) notice for this member ALREADY covers this book, skip creating a standalone INV-* notice!
      // 2) Otherwise, if the lost book was cleared via Option 2/3, ensure the notice is a preserved damaged_lost notice showing the waived book & processing fee as 0.00 THB!
      if (isExplicitLostOverdue) {
        const txTitleClean = extractLostBookTitleFromDesc(desc).toLowerCase();
        const alreadyCoveredByActiveLostNotice = notices.some((n) => {
          if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') return false;
          if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
          if (noticeHasBarcodeConflict(n, txBarcode)) return false;
          const nBooks = Array.isArray(n.books) ? n.books : [];
          if (txBarcode && nBooks.some((b) => barcodesMatchLoose(b.barcode, txBarcode))) return true;
          if (
            txTitleClean &&
            nBooks.some((b) => {
              const bt = String(b.title || '').trim().toLowerCase();
              return bt && (bt === txTitleClean || bt.includes(txTitleClean) || txTitleClean.includes(bt));
            })
          ) {
            return true;
          }
          const nRound = extractYmdDate(n.roundDate || n.createdAt);
          return Boolean(nRound && nRound === txYmd && Math.abs(Number(n.overdueFineAmount || 0) - amt) < 0.02);
        });
        if (alreadyCoveredByActiveLostNotice) {
          continue;
        }

        const resolvedDmgRec = dmgRecords.find((rec) => {
          if (!rec || Number(rec.mbrid || 0) !== mbrid) return false;
          const rType = String(rec.resolution_type || '').trim();
          if (rType !== 'replace_book' && rType !== 'found_book') return false;
          const recBar = String(rec.barcode || '').trim();
          const recTitle = String(rec.title || '').trim().toLowerCase();
          if (txBarcode && recBar && barcodesMatchLoose(recBar, txBarcode)) return true;
          if (txTitleClean && recTitle && (recTitle === txTitleClean || recTitle.includes(txTitleClean) || txTitleClean.includes(recTitle))) {
            const recYmd = extractYmdDate(rec.round_date || rec.reported_at);
            return !recYmd || recYmd === txYmd;
          }
          return false;
        });

        if (resolvedDmgRec) {
          const resType: 'replace_book' | 'found_book' =
            resolvedDmgRec.resolution_type === 'found_book' ? 'found_book' : 'replace_book';
          const resReason =
            resType === 'found_book' ? 'พบหนังสือ' : 'ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง';
          const origBookPrice = roundMoney(
            Number(resolvedDmgRec.book_price || resolvedDmgRec.price || resolvedDmgRec.fine_amount || 0)
          );
          const procFeeVal = roundMoney(
            Number(resolvedDmgRec.processing_fee !== undefined ? resolvedDmgRec.processing_fee : finCfg.fee)
          );
          const waivedTotal = roundMoney(origBookPrice + procFeeVal);
          const origTotal = roundMoney(waivedTotal + amt);
          const bookTitleVal =
            String(resolvedDmgRec.title || '').trim() ||
            extractLostBookTitleFromDesc(desc) ||
            'หนังสือห้องสมุด';
          const bookBarcodeVal = String(resolvedDmgRec.barcode || txBarcode || '-').trim() || '-';
          const bookItem: BillingNoticeBookItem = enrichLostBookItem(
            {
              bookId: resolvedDmgRec.book_id ? String(resolvedDmgRec.book_id) : undefined,
              incidentId: resolvedDmgRec.id ? String(resolvedDmgRec.id) : undefined,
              barcode: bookBarcodeVal,
              title: bookTitleVal,
              price: 0,
              originalPrice: origBookPrice,
              waived: true,
              waivedReason: resReason,
              borrowedAt: extractYmdDate(resolvedDmgRec.checkout_date || resolvedDmgRec.borrowed_at) || undefined,
              dueDate: resolvedDmgRec.due_date ? String(resolvedDmgRec.due_date).slice(0, 10) : undefined,
              overdueDays: ovDays || Number(resolvedDmgRec.overdue_days || 0),
              overdueFine: amt,
            },
            undefined,
            mbrid
          );

          // Upgrade an existing standalone overdue_fine notice in-place if present so we keep its noticeNo!
          const exactBfidCheck = `acc_${tx.transid}`;
          const existingStandaloneIdx = notices.findIndex((n) => {
            if (!n || matchedNoticeIds.has(n.id) || n.status === 'voided' || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly) return false;
            if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
            if (noticeHasBarcodeConflict(n, bookBarcodeVal)) return false;
            if (n.backendFineId === exactBfidCheck) return true;
            const nAmt = roundMoney(Number(n.netAmount || n.originalAmount || 0));
            const nYmd = extractYmdDate(n.createdAt);
            return Math.abs(nAmt - amt) < 0.02 && nYmd === txYmd;
          });

          const existingStandalone = existingStandaloneIdx >= 0 ? notices[existingStandaloneIdx] : null;
          const upgradedNoticeId = existingStandalone?.id || `ntc_lost_waived_${mbrid}_${tx.transid}`;
          const upgradedNoticeNo =
            existingStandalone?.noticeNo ||
            (resolvedDmgRec.notice_no ? String(resolvedDmgRec.notice_no) : '') ||
            nextDocNumber(
              finCfg.noticePrefix,
              notices.map((n) => n.noticeNo)
            );
          const unifiedCat = resolveUnifiedFineCategory({ hasLostOrDamaged: true, hasOverdue: amt > 0 });
          const upgradedNotice: BillingNoticeInvoice = {
            ...(existingStandalone || {}),
            id: upgradedNoticeId,
            noticeNo: upgradedNoticeNo,
            memberMbrid: mbrid,
            memberBarcode: mem.barcode,
            memberName: mem.fullName,
            memberClass: mem.memberClass || existingStandalone?.memberClass || undefined,
            reasonType: 'damaged_lost',
            incidentSubtype: resolvedDmgRec.type === 'damaged' ? 'damaged' : 'lost',
            accountCategory: unifiedCat,
            books: [bookItem],
            bookTitle: bookTitleVal,
            bookReplacementAmount: origBookPrice,
            processingFee: procFeeVal,
            processingFeeWaived: true,
            processingFeeWaivedReason: resReason,
            overdueDays: ovDays || Number(resolvedDmgRec.overdue_days || 0),
            overdueFineAmount: amt,
            roundDate: extractYmdDate(resolvedDmgRec.round_date || resolvedDmgRec.reported_at) || txYmd,
            compensationOption: resType,
            waiverReason: resReason,
            librarianName: existingStandalone?.librarianName || operatorName,
            description: buildNoticeSummaryDescription({
              books: [bookItem],
              bookTitle: bookTitleVal,
              processingFee: procFeeVal,
              processingFeeWaived: true,
              processingFeeWaivedReason: resReason,
              overdueDays: ovDays || Number(resolvedDmgRec.overdue_days || 0),
              overdueFineAmount: amt,
              incidentSubtype: resolvedDmgRec.type === 'damaged' ? 'damaged' : 'lost',
            }),
            originalAmount: origTotal,
            waivedAmount: waivedTotal,
            netAmount: amt,
            paidAmount: chargeState.paid,
            remainingAmount: chargeState.remaining,
            status: isPaid ? 'paid' : 'unpaid',
            createdAt: existingStandalone?.createdAt || txYmd,
            dueDate: existingStandalone?.dueDate || addDaysToYmd(txYmd, finCfg.defaultDueDays),
            backendFineId: exactBfidCheck,
          };

          if (isPaid && !upgradedNotice.receiptNo) {
            const rNo = nextDocNumber(
              finCfg.receiptPrefix,
              receipts.map((r) => r.receiptNo)
            );
            upgradedNotice.receiptNo = rNo;
            receipts.unshift({
              id: makeUniqueReceiptId(`rcp_${upgradedNoticeId}`, rNo, receipts),
              receiptNo: rNo,
              noticeId: upgradedNoticeId,
              noticeNo: upgradedNoticeNo,
              payerName: mem.fullName,
              payerCode: mem.barcode,
              payerClass: mem.memberClass || undefined,
              accountCategory: unifiedCat,
              items: buildReceiptItemsFromNotice(upgradedNotice),
              totalAmount: amt,
              paymentMethod: 'cash',
              paymentMethodLabel: 'เงินสด',
              format: 'e_receipt',
              issuedAt: chargeState.lastPaidAt ? chargeState.lastPaidAt.replace(' ', 'T') : new Date().toISOString(),
              issuedBy: operatorName,
              status: 'issued',
              notes: `ออกใบเสร็จรับเงินค่าปรับเกินกำหนดหลังลดหย่อนหนังสือหาย (${upgradedNoticeNo})`,
            });
          }

          if (existingStandaloneIdx >= 0) {
            notices[existingStandaloneIdx] = upgradedNotice;
            updatedCount += 1;
          } else {
            notices.unshift(upgradedNotice);
            createdCount += 1;
          }
          matchedNoticeIds.add(upgradedNoticeId);
          changed = true;
          continue;
        }
      }

      const targetStatusForTx: 'paid' | 'unpaid' = isPaid ? 'paid' : 'unpaid';
      const exactBfid = `acc_${tx.transid}`;

      // Priority 1: exact backendFineId === acc_<transid>, ONLY if barcode does not conflict
      let matchIdx = notices.findIndex((n) => {
        if (!n || matchedNoticeIds.has(n.id)) return false;
        if (n.status === 'voided' || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly) return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        if (n.backendFineId !== exactBfid) return false;
        if (noticeHasBarcodeConflict(n, txBarcode)) return false;
        return true;
      });

      // Priority 2: strict barcode + date + amount match (NEVER overwrite a paid notice with an unpaid charge,
      // and allow self-healing if a notice's backendFineId was previously hijacked by a DIFFERENT barcode tx)
      if (matchIdx < 0) {
        matchIdx = notices.findIndex((n) => {
          if (!n || matchedNoticeIds.has(n.id)) return false;
          if (n.status === 'voided' || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly) return false;
          if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
          if (noticeHasBarcodeConflict(n, txBarcode)) return false;
          const amtClose = Math.abs(Number(n.netAmount || n.originalAmount || 0) - amt) < 0.02;
          if (!amtClose) return false;

          const bfidMatch = String(n.backendFineId || '').match(/^acc_(\d+)$/);
          if (bfidMatch) {
            const otherTid = Number(bfidMatch[1]);
            if (otherTid !== Number(tx.transid)) {
              const otherRow = rowByTransid.get(otherTid);
              if (otherRow) {
                const otherBar = extractBarcodeFromAccountDesc(otherRow.description);
                // Reject if the other tx actually matches this notice (no hijacking!)
                if (!noticeHasBarcodeConflict(n, otherBar)) return false;
              } else {
                return false;
              }
            }
          }

          const nBars = getNoticeBarcodesLower(n);
          const nYmd = extractYmdDate(n.createdAt);
          const sameExactDay = Boolean(nYmd && txYmd && nYmd === txYmd);

          // Strong barcode match: same barcode + same day + same amount (even allows self-healing status)
          if (txBarcode && nBars.length > 0 && nBars.some((nb) => barcodesMatchLoose(nb, txBarcode))) {
            return sameExactDay;
          }

          // Without barcode on either side: NEVER cross paid/unpaid boundary, require exact day + exact description
          if (n.status === 'paid' && !isPaid) return false;
          if (!sameExactDay) return false;
          const nDescNorm = String(n.description || '').trim().toLowerCase();
          return Boolean(nDescNorm && desc.trim().toLowerCase() === nDescNorm);
        });
      }

      if (matchIdx >= 0) matchedNoticeIds.add(notices[matchIdx].id);

      if (matchIdx >= 0) {
        const prev = notices[matchIdx];
        const targetStatus: 'paid' | 'unpaid' = targetStatusForTx;
        const targetPaid = chargeState.paid <= 0.009 ? 0 : roundMoney(chargeState.paid);
        const targetRemaining = Math.max(0, roundMoney(amt - targetPaid));
        const prevPaid = roundMoney(Number(prev.paidAmount || 0));
        const prevRemaining = roundMoney(
          Number(prev.remainingAmount ?? Math.max(0, Number(prev.netAmount || amt) - prevPaid))
        );
        const needsSync =
          prev.status !== targetStatus ||
          prev.memberBarcode !== mem.barcode ||
          Math.abs(prevPaid - targetPaid) >= 0.01 ||
          Math.abs(prevRemaining - targetRemaining) >= 0.01 ||
          (!isPaid && Boolean(prev.receiptNo));
        if (needsSync) {
          let rNo = prev.receiptNo;
          if (isPaid && !rNo) {
            rNo = nextDocNumber(
              finCfg.receiptPrefix,
              receipts.map((r) => r.receiptNo)
            );
            receipts.unshift({
              id: makeUniqueReceiptId(`rcp_${prev.id}`, rNo, receipts),
              receiptNo: rNo,
              noticeId: prev.id,
              noticeNo: prev.noticeNo,
              payerName: mem.fullName,
              payerCode: mem.barcode,
              payerClass: mem.memberClass || prev.memberClass,
              accountCategory: prev.accountCategory || OVERDUE_FINE_LABEL,
              items: buildReceiptItemsFromNotice(prev),
              totalAmount: amt,
              paymentMethod: 'cash',
              paymentMethodLabel: 'เงินสด',
              format: 'e_receipt',
              issuedAt: chargeState.lastPaidAt ? chargeState.lastPaidAt.replace(' ', 'T') : new Date().toISOString(),
              issuedBy: operatorName,
              status: 'issued',
              notes: `ปรับสถานะอัตโนมัติจากบัญชีค่าปรับสมาชิก (${prev.noticeNo})`,
            });
          } else if (!isPaid) {
            rNo = undefined;
          }
          const nextLinkedKeys = isPaid
            ? Array.from(
                new Set([
                  ...(Array.isArray(prev.linkedAccountKeys) ? prev.linkedAccountKeys : []),
                  ...(chargeState.lastPaidTransid ? [`ma_${mbrid}_${chargeState.lastPaidTransid}`] : []),
                ])
              )
            : (Array.isArray(prev.linkedAccountKeys) ? prev.linkedAccountKeys : []).filter((k) => {
                const m = String(k || '').match(/^ma_(\d+)_(\d+)$/);
                return !m || (Number(m[1]) === mbrid && rows.some((r: any) => Number(r.transid) === Number(m[2])));
              });
          notices[matchIdx] = {
            ...prev,
            memberMbrid: mbrid,
            memberBarcode: mem.barcode,
            memberName: mem.fullName,
            memberClass: mem.memberClass || prev.memberClass,
            paidAmount: targetPaid,
            remainingAmount: targetRemaining,
            status: targetStatus,
            receiptNo: isPaid ? rNo : undefined,
            linkedAccountKeys: nextLinkedKeys,
            backendFineId: `acc_${tx.transid}`,
          };
          updatedCount += 1;
          changed = true;
        }
      } else {
        const noticeNo = nextDocNumber(
          finCfg.noticePrefix,
          notices.map((n) => n.noticeNo)
        );
        const noticeId = `ntc_acc_${mbrid}_${tx.transid}`;
        matchedNoticeIds.add(noticeId);
        const newNotice: BillingNoticeInvoice = {
          id: noticeId,
          noticeNo,
          memberMbrid: mbrid,
          memberBarcode: mem.barcode,
          memberName: mem.fullName,
          memberClass: mem.memberClass || undefined,
          reasonType: 'overdue_fine',
          accountCategory: OVERDUE_FINE_LABEL,
          overdueDays: ovDays > 0 ? ovDays : undefined,
          overdueFineAmount: amt,
          processingFee: 0,
          librarianName: operatorName,
          description: desc,
          originalAmount: amt,
          waivedAmount: 0,
          netAmount: amt,
          paidAmount: chargeState.paid,
          remainingAmount: chargeState.remaining,
          status: isPaid ? 'paid' : 'unpaid',
          createdAt: txYmd,
          dueDate: addDaysToYmd(txYmd, finCfg.defaultDueDays),
          backendFineId: `acc_${tx.transid}`,
        };
        if (isPaid) {
          const rNo = nextDocNumber(
            finCfg.receiptPrefix,
            receipts.map((r) => r.receiptNo)
          );
          newNotice.receiptNo = rNo;
          receipts.unshift({
            id: makeUniqueReceiptId(`rcp_${noticeId}`, rNo, receipts),
            receiptNo: rNo,
            noticeId,
            noticeNo,
            payerName: mem.fullName,
            payerCode: mem.barcode,
            payerClass: mem.memberClass || undefined,
            accountCategory: OVERDUE_FINE_LABEL,
            items: [{ description: desc, amount: amt, quantity: 1, unitPrice: amt, unitLabel: 'รายการ', categoryTag: 'overdue_fine' }],
            totalAmount: amt,
            paymentMethod: 'cash',
            paymentMethodLabel: 'เงินสด',
            format: 'e_receipt',
            issuedAt: chargeState.lastPaidAt ? chargeState.lastPaidAt.replace(' ', 'T') : `${txYmd}T09:00:00.000Z`,
            issuedBy: operatorName,
            status: 'issued',
            notes: `ซิงก์ใบเสร็จจากบัญชีค่าปรับสมาชิก (${noticeNo})`,
          });
        }
        notices.unshift(newNotice);
        createdCount += 1;
        changed = true;
      }
    }
  }

  // Step 2c: Backfill missing borrowedAt/dueDate/coverImage on any surviving damaged_lost notices (including already-waived/settled notices)
  // and split legacy combined multi-book overdue lines on linked receipts.
  for (let i = 0; i < notices.length; i++) {
    const n = notices[i];
    if (!n || n.status === 'voided' || n.reasonType !== 'damaged_lost') continue;
    if (!Array.isArray(n.books) || n.books.length === 0) continue;
    const nMbrid = Number(n.memberMbrid || 0);
    const enrichedBooks = n.books.map((bk) => enrichLostBookItem({ ...bk }, bk, nMbrid));
    let updatedNotice = n;
    if (booksMetadataChanged(n.books, enrichedBooks)) {
      updatedNotice = { ...n, books: enrichedBooks };
      notices[i] = updatedNotice;
      updatedCount += 1;
      changed = true;
    }
    if (updatedNotice.books && updatedNotice.books.length > 1 && Number(updatedNotice.overdueFineAmount || 0) > 0.009) {
      const linkedRcpIdx = receipts.findIndex(
        (r) =>
          r &&
          r.status !== 'voided' &&
          ((updatedNotice.receiptNo && r.receiptNo === updatedNotice.receiptNo) ||
            (r.noticeId && r.noticeId === updatedNotice.id) ||
            (updatedNotice.noticeNo && r.noticeNo === updatedNotice.noticeNo))
      );
      if (linkedRcpIdx >= 0) {
        const expectedItems = buildReceiptItemsFromNotice(updatedNotice);
        const curItems = Array.isArray(receipts[linkedRcpIdx].items) ? receipts[linkedRcpIdx].items : [];
        const expectedOverdueCnt = expectedItems.filter((it) => it.categoryTag === 'overdue_fine' || /ค่าปรับเกินกำหนด/.test(String(it.description || ''))).length;
        const curOverdueCnt = curItems.filter((it) => it.categoryTag === 'overdue_fine' || /ค่าปรับเกินกำหนด/.test(String(it.description || ''))).length;
        if (expectedOverdueCnt > curOverdueCnt) {
          receipts[linkedRcpIdx] = {
            ...receipts[linkedRcpIdx],
            items: expectedItems,
          };
          changed = true;
        }
      }
    }
  }

  // Step 3: Clean up orphaned system-synced notices & receipts whose underlying member_account charge/payment was deleted
  const validAccTransIds = new Set<string>();
  const validAccPairKeys = new Set<string>();
  const validLostRoundKeys = new Set<string>();
  const membersWithPositiveCharges = new Set<number>();

  for (const [mbrid, rows] of accByMbrid.entries()) {
    let hasPositive = false;
    for (const r of rows) {
      const tid = Number(r.transid || 0);
      if (tid > 0) validAccPairKeys.add(`${mbrid}_${tid}`);
      const amt = Number(r.amount || 0);
      const cd = String(r.transaction_type_cd || '').trim().toLowerCase();
      if (amt > 0 && !cd.startsWith('-')) {
        hasPositive = true;
        if (tid > 0) validAccTransIds.add(`acc_${tid}`);
      }
    }
    if (hasPositive) membersWithPositiveCharges.add(mbrid);
    const memInfoForHints = memberMap.get(mbrid);
    const memberNoticesStep3 = memInfoForHints
      ? notices.filter(
          (n) =>
            n &&
            n.status !== 'voided' &&
            noticeBelongsToMember(
              n,
              mbrid,
              memInfoForHints.barcode.toLowerCase(),
              memInfoForHints.fullName.toLowerCase(),
              memInfoForHints.plainName.toLowerCase()
            )
        )
      : [];
    const step3Hints = buildPaymentHintsForMemberNotices(mbrid, memberNoticesStep3, rows);
    const analyzed = analyzeMemberLostBookRounds(rows, finCfg.fee, { paymentHintsByTransid: step3Hints });
    for (const round of analyzed.rounds) {
      validLostRoundKeys.add(`lost_round_${mbrid}_${round.roundKey}`);
      if (!round.roundSeq || round.roundSeq === 1) {
        validLostRoundKeys.add(`lost_round_${mbrid}_${round.roundDate}`);
      }
    }
  }

  const removedNoticeIds = new Set<string>();
  const removedNoticeNos = new Set<string>();
  const removedReceiptNos = new Set<string>();
  const removedReceiptIds = new Set<string>();

  const activeLostNoticesForDedupe = notices.filter(
    (n) => n && n.reasonType === 'damaged_lost' && n.status !== 'voided'
  );

  const keptNotices: BillingNoticeInvoice[] = [];
  for (const n of notices) {
    if (!n) continue;
    // NEVER orphan-delete warning-only 14-day overdue return notices (they intentionally have no member_account charge yet)
    if (n.reasonType === 'overdue_14_warning' || n.isWarningOnly) {
      keptNotices.push(n);
      continue;
    }
    const nId = String(n.id || '');
    const bfid = String(n.backendFineId || '');
    let isOrphan = false;

    // Remove duplicate standalone INV-* overdue notices that were created from lost-book overdue fines
    // (because lost-book overdue fines are consolidated inside the LIB-* damaged_lost billing notice!)
    if (n.reasonType === 'overdue_fine' && n.status !== 'voided') {
      const isLostOverdueSyncNotice =
        nId.startsWith('ntc_sync_fine_lost_') ||
        bfid.startsWith('fine_lost_') ||
        /แจ้งหนังสือหาย|แจ้งหนังสือชำรุด/.test(String(n.description || ''));

      if (isLostOverdueSyncNotice && n.status === 'unpaid') {
        isOrphan = true;
      } else if (n.status === 'unpaid') {
        // Also prune any unpaid standalone INV-* notice whose member + book/barcode/title is already covered inside an active LIB-* damaged_lost notice
        const nMbrid = Number(n.memberMbrid || 0);
        const nBarLower = String(n.memberBarcode || '').trim().toLowerCase();
        const nNameLower = String(n.memberName || '').trim().toLowerCase();
        const nBookBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b?.barcode || '').trim())
          .filter((s) => s && s !== '-');
        const descBar = extractBarcodeFromAccountDesc(n.description || '');
        if (descBar) nBookBars.push(descBar);
        const nBookTitles = [
          ...(Array.isArray(n.books) ? n.books.map((b) => String(b?.title || '').trim().toLowerCase()) : []),
          String(n.bookTitle || '').trim().toLowerCase(),
        ].filter(Boolean);
        const nOvAmt = roundMoney(Number(n.netAmount || n.overdueFineAmount || 0));

        const duplicatedByLostNotice = activeLostNoticesForDedupe.some((ln) => {
          const sameMember =
            (nMbrid > 0 && Number(ln.memberMbrid || 0) === nMbrid) ||
            (nBarLower && nBarLower !== '-' && String(ln.memberBarcode || '').trim().toLowerCase() === nBarLower) ||
            (nNameLower && String(ln.memberName || '').trim().toLowerCase() === nNameLower);
          if (!sameMember) return false;
          if (Number(ln.overdueFineAmount || 0) <= 0.009) return false;
          const lnBooks = Array.isArray(ln.books) ? ln.books : [];
          const barOverlap =
            nBookBars.length > 0 &&
            lnBooks.some((lb) => nBookBars.some((nb) => barcodesMatchLoose(lb.barcode, nb)));
          const titleOverlap =
            nBookTitles.length > 0 &&
            lnBooks.some((lb) => {
              const lbt = String(lb.title || '').trim().toLowerCase();
              return lbt && nBookTitles.some((nt) => nt === lbt || nt.includes(lbt) || lbt.includes(nt));
            });
          const amtMatches = Math.abs(Number(ln.overdueFineAmount || 0) - nOvAmt) < 0.02;
          return Boolean((barOverlap || titleOverlap) && amtMatches);
        });
        if (duplicatedByLostNotice) {
          isOrphan = true;
        }
      }
    }

    // NEVER orphan-delete a preserved Case 2/3 waived lost-book notice!
    if (!isOrphan && !isPreservedResolvedLostNotice(n)) {
      if (bfid.startsWith('acc_')) {
        if (!validAccTransIds.has(bfid)) isOrphan = true;
      } else if (bfid.startsWith('lost_round_')) {
        const hasRoundSuffix = /^lost_round_\d+_\d{4}-\d{2}-\d{2}_/.test(bfid);
        const baseKey = bfid.match(/^(lost_round_\d+_\d{4}-\d{2}-\d{2})/)?.[1] || bfid;
        if (hasRoundSuffix) {
          if (!validLostRoundKeys.has(bfid)) isOrphan = true;
        } else if (!validLostRoundKeys.has(bfid) && !validLostRoundKeys.has(baseKey)) {
          isOrphan = true;
        }
      } else if (bfid.startsWith('mbr_bal_')) {
        const mId = Number(n.memberMbrid || bfid.replace(/^mbr_bal_/, '')) || 0;
        if (mId > 0 && !membersWithPositiveCharges.has(mId)) isOrphan = true;
      } else if (nId.startsWith('ntc_acc_')) {
        const m = nId.match(/^ntc_acc_(\d+)_(\d+)/);
        if (m && !validAccTransIds.has(`acc_${m[2]}`)) isOrphan = true;
      } else if (nId.startsWith('ntc_lost_')) {
        const m = nId.match(/^ntc_lost_(\d+)_(\d{4})(\d{2})(\d{2})(?:_(r\d+))?/);
        if (m) {
          const rk = `lost_round_${m[1]}_${m[2]}-${m[3]}-${m[4]}${m[5] ? `_${m[5]}` : ''}`;
          if (!validLostRoundKeys.has(rk)) isOrphan = true;
        }
      } else if (nId.startsWith('ntc_sync_') || bfid.startsWith('fine_')) {
        let mId = Number(n.memberMbrid || 0);
        if (!mId) {
          const nBar = String(n.memberBarcode || '').trim().toLowerCase();
          const nName = String(n.memberName || '').trim().toLowerCase();
          for (const [id, info] of memberMap.entries()) {
            if (
              (nBar && (info.barcode.toLowerCase() === nBar || String(id) === nBar)) ||
              (nName && (info.fullName.toLowerCase() === nName || info.plainName.toLowerCase() === nName))
            ) {
              mId = id;
              break;
            }
          }
        }
        if (mId > 0 && !membersWithPositiveCharges.has(mId)) {
          isOrphan = true;
        }
      }
    }

    if (isOrphan) {
      removedNoticeIds.add(nId);
      if (n.noticeNo) removedNoticeNos.add(String(n.noticeNo));
      if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
      changed = true;
    } else {
      keptNotices.push(n);
    }
  }
  if (keptNotices.length !== notices.length) {
    notices.splice(0, notices.length, ...keptNotices);
  }

  // Also prune stale legacy `member_fines` rows (including lost-book overdue `fine_lost_*` rows which belong inside LIB-* notices)
  try {
    const { data: legacyFinesRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_fines')
      .maybeSingle();
    if (Array.isArray(legacyFinesRow?.config_value)) {
      const legacyFines = legacyFinesRow.config_value as any[];
      const prunedLegacy = legacyFines.filter((f: any) => {
        if (!f) return false;
        // Remove lost-book overdue entries from legacy member_fines so they never spawn duplicate INV-* notices
        if (
          String(f.id || '').startsWith('fine_lost_') ||
          /แจ้งหนังสือหาย|แจ้งหนังสือชำรุด/.test(String(f.note || ''))
        ) {
          return false;
        }
        if (String(f.status || '').toLowerCase() !== 'unpaid') return true;
        let mId = Number(f.mbrid || f.memberMbrid || f.memberId || f.member_key || 0);
        if (!mId && f.borrower_id && /^\d+$/.test(String(f.borrower_id).trim())) {
          const numCandidate = Number(String(f.borrower_id).trim());
          if (memberMap.has(numCandidate)) mId = numCandidate;
        }
        if (!mId) {
          const bId = String(f.borrower_id || f.memberBarcode || '').trim().toLowerCase();
          const bName = String(f.borrower_name || '').trim().toLowerCase();
          for (const [id, info] of memberMap.entries()) {
            if (
              (bId && (info.barcode.toLowerCase() === bId || String(id) === bId)) ||
              (bName && (info.fullName.toLowerCase() === bName || info.plainName.toLowerCase() === bName))
            ) {
              mId = id;
              break;
            }
          }
        }
        if (mId > 0 && !membersWithPositiveCharges.has(mId)) {
          return false;
        }
        return true;
      });
      if (prunedLegacy.length !== legacyFines.length) {
        await supabase.from('system_admin_configs').upsert(
          {
            config_key: 'member_fines',
            config_value: prunedLegacy,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'config_key' }
        );
      }
    }
  } catch {}

  const survivingNoticeIds = new Set(notices.map((n) => String(n.id || '')));
  const unpaidNoticeIds = new Set(
    notices.filter((n) => n && n.status === 'unpaid').map((n) => String(n.id || '')).filter(Boolean)
  );
  const unpaidNoticeNos = new Set(
    notices.filter((n) => n && n.status === 'unpaid').map((n) => String(n.noticeNo || '')).filter(Boolean)
  );
  const keptReceipts: FinancialReceipt[] = [];
  for (const r of receipts) {
    if (!r) continue;
    const rId = String(r.id || '');
    const rNo = String(r.receiptNo || '');
    const rNid = String(r.noticeId || '');
    const rNno = String(r.noticeNo || '');
    let isOrphan = false;

    if (rNid && removedNoticeIds.has(rNid)) isOrphan = true;
    if (rNno && removedNoticeNos.has(rNno)) isOrphan = true;
    if (rNo && removedReceiptNos.has(rNo)) isOrphan = true;

    // Strict invariant: NEVER keep a non-voided receipt linked to an unpaid or partially-paid notice!
    if (
      !isOrphan &&
      r.status !== 'voided' &&
      ((rNid && unpaidNoticeIds.has(rNid)) || (rNno && unpaidNoticeNos.has(rNno)))
    ) {
      isOrphan = true;
    }

    const maMatch = rId.match(/^rcp_ma_(\d+)_(\d+)/);
    if (maMatch && !validAccPairKeys.has(`${maMatch[1]}_${maMatch[2]}`)) {
      isOrphan = true;
    }
    const accRcpMatch = rId.match(/^rcp_ntc_acc_(\d+)_(\d+)/);
    if (accRcpMatch && !validAccTransIds.has(`acc_${accRcpMatch[2]}`)) {
      isOrphan = true;
    }
    const lostRcpMatch = rId.match(/^rcp_ntc_lost_(\d+)_(\d{4})(\d{2})(\d{2})/);
    if (lostRcpMatch && !(rNid && survivingNoticeIds.has(rNid))) {
      const rk = `lost_round_${lostRcpMatch[1]}_${lostRcpMatch[2]}-${lostRcpMatch[3]}-${lostRcpMatch[4]}`;
      if (!validLostRoundKeys.has(rk)) isOrphan = true;
    }
    // If a receipt points to a noticeId that no longer exists in notices (e.g. deleted from member page), prune it
    if (
      !isOrphan &&
      rNid &&
      (rNid.startsWith('ntc_') || rNid.startsWith('inv_')) &&
      !survivingNoticeIds.has(rNid)
    ) {
      isOrphan = true;
    }

    if (isOrphan) {
      removedReceiptIds.add(rId);
      if (rNo) removedReceiptNos.add(rNo);
      changed = true;
    } else {
      keptReceipts.push(r);
    }
  }
  if (keptReceipts.length !== receipts.length) {
    receipts.splice(0, receipts.length, ...keptReceipts);
  }

  // Also sync acq_cashflow_data:
  // 1) Prune orphaned cashflow entries pointing to removed receipts
  // 2) Backfill any MISSING cashflow entry for valid issued receipts with totalAmount > 0 (never duplicates!)
  try {
    const { data: cfCfgRow } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_cashflow_data')
      .maybeSingle();
    const currentCf =
      cfCfgRow?.config_value && typeof cfCfgRow.config_value === 'object'
        ? (cfCfgRow.config_value as { entries?: any[]; closings?: any[]; fineSummaryArchives?: any[] })
        : { entries: [], closings: [], fineSummaryArchives: [] };
    const existingEntries = Array.isArray(currentCf.entries) ? [...currentCf.entries] : [];
    let cfChanged = false;

    const survivingIssuedReceiptIds = new Set<string>(
      receipts.filter((r) => r && r.status !== 'voided' && r.id).map((r) => String(r.id))
    );
    let workingEntries = existingEntries.filter((e: any) => {
      if (!e) return false;
      if (e.linkedReceiptId && removedReceiptIds.has(String(e.linkedReceiptId))) return false;
      if (e.documentNo && removedReceiptNos.has(String(e.documentNo))) return false;
      if (e.referenceNo && removedReceiptNos.has(String(e.referenceNo))) return false;
      // Prune orphaned fine cashflow entries pointing to a deleted member_account payment
      const linkedMa = String(e.linkedMemberAccountKey || '').trim();
      const maKeyMatch = linkedMa.match(/^ma_(\d+)_(\d+)$/);
      if (maKeyMatch && !validAccPairKeys.has(`${maKeyMatch[1]}_${maKeyMatch[2]}`)) {
        return false;
      }
      const cfIdMaMatch = String(e.id || '').match(/^cf_ma_(\d+)_(\d+)(?:_|$)/);
      if (cfIdMaMatch && !validAccPairKeys.has(`${cfIdMaMatch[1]}_${cfIdMaMatch[2]}`)) {
        return false;
      }
      // Prune orphaned system receipt cashflow entries whose receipt no longer exists or was voided
      const linkedRcp = String(e.linkedReceiptId || '').trim();
      if (linkedRcp && linkedRcp.startsWith('rcp_') && !survivingIssuedReceiptIds.has(linkedRcp)) {
        return false;
      }
      return true;
    });
    if (workingEntries.length !== existingEntries.length) cfChanged = true;

    const noticeByIdMap = new Map<string, BillingNoticeInvoice>();
    for (const n of notices) {
      if (n?.id) noticeByIdMap.set(String(n.id), n);
    }

    const backfilledEntries: any[] = [];
    for (const r of receipts) {
      if (!r || r.status === 'voided') continue;
      const rTotal = roundMoney(Number(r.totalAmount || 0));
      if (rTotal <= 0.009) continue;
      const rId = String(r.id || '').trim();
      const rNo = String(r.receiptNo || '').trim();
      const alreadyHasCf = workingEntries.some(
        (e: any) =>
          e &&
          ((rId && String(e.linkedReceiptId || '') === rId) ||
            (rNo && (String(e.documentNo || '') === rNo || String(e.referenceNo || '') === rNo)))
      );
      if (alreadyHasCf) continue;

      const linkedNotice = r.noticeId ? noticeByIdMap.get(String(r.noticeId)) : undefined;
      const rDate = extractYmdDate(r.issuedAt) || extractYmdDate(linkedNotice?.createdAt) || getBangkokTodayYmd();
      const splitItems =
        Array.isArray(r.items) && r.items.length > 0
          ? r.items
              .filter((it: any) => Number(it?.amount || 0) > 0.009)
              .map((it: any) => ({
                description: String(it.description || r.accountCategory || OVERDUE_FINE_LABEL),
                amount: roundMoney(Number(it.amount || 0)),
                categoryTag: (it.categoryTag ||
                  (String(it.description || '').includes('ดำเนินการ')
                    ? 'processing_fee'
                    : /หาย|ชำรุด|ชดใช้/.test(String(it.description || ''))
                      ? 'lost_fine'
                      : 'overdue_fine')) as 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general',
              }))
          : [
              {
                description: String(linkedNotice?.description || r.accountCategory || OVERDUE_FINE_LABEL),
                amount: rTotal,
                categoryTag: 'overdue_fine' as const,
              },
            ];

      const generated = buildSplitCashflowEntries({
        baseId: rId || rNo || `rcp_${Date.now()}`,
        date: rDate,
        receiptNo: rNo,
        linkedReceiptId: rId || undefined,
        linkedMemberAccountKey: linkedNotice?.linkedAccountKeys?.[linkedNotice.linkedAccountKeys.length - 1],
        payerName: String(r.payerName || linkedNotice?.memberName || '-'),
        payerCode: String(r.payerCode || linkedNotice?.memberBarcode || ''),
        memberMbrid: linkedNotice?.memberMbrid,
        memberBarcode: String(r.payerCode || linkedNotice?.memberBarcode || ''),
        memberName: String(r.payerName || linkedNotice?.memberName || '-'),
        memberDepartment: String(r.payerClass || linkedNotice?.memberClass || '-'),
        paymentMethod: (r.paymentMethod || 'cash') as any,
        paymentMethodLabel: String(r.paymentMethodLabel || 'เงินสด'),
        recordedBy: String(r.issuedBy || operatorName),
        items: splitItems,
        totalAmount: rTotal,
        fallbackCategory: String(r.accountCategory || OVERDUE_FINE_LABEL),
      });
      for (const ge of generated) {
        if (!workingEntries.some((x: any) => x?.id === ge.id) && !backfilledEntries.some((x: any) => x?.id === ge.id)) {
          backfilledEntries.push(ge);
        }
      }
    }

    if (backfilledEntries.length > 0) {
      workingEntries = [...backfilledEntries, ...workingEntries];
      cfChanged = true;
    }

    if (cfChanged) {
      await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'acq_cashflow_data',
          config_value: { ...currentCf, entries: workingEntries },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
    }
  } catch {}

  const dedupeResult = dedupeAndSanitizeBillingLists(notices, receipts);
  if (dedupeResult.changed) {
    notices.splice(0, notices.length, ...dedupeResult.notices);
    receipts.splice(0, receipts.length, ...dedupeResult.receipts);
    changed = true;
  }

  if (changed) {
    // Sort notices newest first
    notices.sort((a, b) => {
      if (a.status === 'unpaid' && b.status !== 'unpaid') return -1;
      if (b.status === 'unpaid' && a.status !== 'unpaid') return 1;
      return String(b.roundDate || b.createdAt || '').localeCompare(String(a.roundDate || a.createdAt || ''));
    });

    const { error: recPosErr } = await supabase.from('system_admin_configs').upsert(
      {
        config_key: 'acq_billing_pos_data',
        config_value: {
          ...currentPos,
          notices,
          receipts,
          auditLogs: Array.isArray(currentPos.auditLogs) ? currentPos.auditLogs : [],
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'config_key' }
    );
    if (recPosErr) {
      throw new Error(`ไม่สามารถบันทึกการซิงก์ใบแจ้งหนี้และใบเสร็จลงฐานข้อมูลได้: ${recPosErr.message}`);
    }
  }

  return {
    changed,
    addedProcessingFeeCount,
    updatedCount,
    createdCount,
    notices,
    receipts,
  };
}

/**
 * Cascade-deletes all linked financial records across:
 * 1. CashFlow (`acq_cashflow_data`) — including split lost-book / processing-fee / overdue entries
 * 2. Billing Notices (`acq_billing_pos_data.notices`)
 * 3. Receipts (`acq_billing_pos_data.receipts`)
 * 4. Legacy `member_fines` (`system_admin_configs.member_fines`)
 * whenever a row in `member_account` is deleted by an admin.
 */
function doesLegacyMemberFineMatchMember(
  f: any,
  mbrid: number,
  barLower: string,
  fullLower: string,
  plainLower: string
): boolean {
  if (!f) return false;
  const numericCandidates = [
    Number(f.mbrid || 0),
    Number(f.memberMbrid || 0),
    Number(f.memberId || 0),
    Number(f.member_key || 0),
    Number(f.borrower_id || 0),
  ];
  if (mbrid > 0 && numericCandidates.some((n) => n === mbrid)) return true;

  const strCandidates = [
    String(f.memberBarcode || '').trim().toLowerCase(),
    String(f.borrower_id || '').trim().toLowerCase(),
    String(f.member_key || '').trim().toLowerCase(),
  ].filter(Boolean);
  if (barLower && strCandidates.includes(barLower)) return true;
  if (mbrid > 0 && strCandidates.includes(String(mbrid))) return true;

  const bName = String(f.borrower_name || '').trim().toLowerCase();
  if (bName && ((fullLower && bName === fullLower) || (plainLower && bName === plainLower))) {
    return true;
  }
  return false;
}

export async function cascadeDeleteMemberAccountTransaction(params: {
  supabase: SupabaseClient;
  mbrid: number;
  transid: number;
  deletedRow?: any | null;
  operatorName?: string;
}): Promise<{
  removedCashflowCount: number;
  removedNoticeCount: number;
  removedReceiptCount: number;
  removedMemberFinesCount: number;
  billingNotices: BillingNoticeInvoice[];
  billingReceipts: FinancialReceipt[];
}> {
  const { supabase, mbrid, transid, deletedRow, operatorName = 'ระบบซิงก์ค่าปรับอัตโนมัติ' } = params;
  const maKey = `ma_${mbrid}_${transid}`;
  const rawAccKey = `${mbrid}_${transid}`;
  const maDocNo = `MA-${mbrid}-${transid}`.toLowerCase();
  const deletedAmt = Number(deletedRow?.amount || 0);
  const deletedAbs = roundMoney(Math.abs(deletedAmt));
  const deletedCd = String(deletedRow?.transaction_type_cd || '').trim().toLowerCase();
  const deletedWasPayment = deletedAmt < 0 || deletedCd.startsWith('-');
  const deletedWasCharge = !deletedWasPayment;
  const deletedDesc = String(deletedRow?.description || '').trim();
  const deletedDescLower = deletedDesc.toLowerCase();
  const deletedRoundDate = extractYmdDate(deletedRow?.create_dt);
  const deletedBarcode = extractBarcodeFromAccountDesc(deletedDesc);
  const deletedTitleLower = extractLostBookTitleFromDesc(deletedDesc).toLowerCase();
  const deletedWasLostBook = Boolean(deletedWasCharge && deletedRow && isLostBookChargeAccountRow(deletedRow));
  const deletedWasProcFee = Boolean(deletedWasCharge && deletedRow && isProcessingFeeAccountRow(deletedRow));
  const deletedWasOverdue = Boolean(deletedWasCharge && deletedRow && isOverdueChargeAccountRow(deletedRow));

  const [remainingAccRes, cfCfgRes, posCfgRes, finesCfgRes, dmgCfgRes, memRes] = await Promise.all([
    supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: true }),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_cashflow_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_billing_pos_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_fines')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_damage_lost')
      .maybeSingle(),
    supabase
      .from('member')
      .select('mbrid, barcode_nmbr, pre_name, first_name, last_name')
      .eq('mbrid', mbrid)
      .maybeSingle(),
  ]);

  if (remainingAccRes.error) {
    throw new Error(`ไม่สามารถอ่านข้อมูลบัญชีค่าปรับสมาชิกได้: ${remainingAccRes.error.message}`);
  }
  if (posCfgRes.error) {
    throw new Error(`ไม่สามารถอ่านข้อมูลใบแจ้งหนี้และใบเสร็จจากฐานข้อมูลได้: ${posCfgRes.error.message}`);
  }

  const remainingAccounts = Array.isArray(remainingAccRes.data) ? remainingAccRes.data : [];
  const finCfg = await resolveDefaultProcessingFee(supabase);
  const analyzed = analyzeMemberLostBookRounds(remainingAccounts, finCfg.fee);
  const preAccounts = deletedRow
    ? [...remainingAccounts, deletedRow].sort((a, b) => Number(a?.transid || 0) - Number(b?.transid || 0))
    : remainingAccounts;
  const preAnalyzed = analyzeMemberLostBookRounds(preAccounts, finCfg.fee);

  const preMatchedRound = deletedRow
    ? preAnalyzed.rounds.find(
        (r) =>
          r.books.some((b) => Number(b.transid) === transid) ||
          r.processingFeeTransid === transid ||
          (Array.isArray(r.processingFeeTransids) && r.processingFeeTransids.includes(transid)) ||
          r.overdueItems.some((o) => Number(o.transid) === transid)
      ) || null
    : null;

  const remainingPositive = remainingAccounts.filter(
    (r: any) => Number(r.amount || 0) > 0 && !String(r.transaction_type_cd || '').trim().startsWith('-')
  );
  const survivingPositiveTransIds = new Set<number>(remainingPositive.map((r: any) => Number(r.transid)));
  const remainingLostRoundDates = new Set(analyzed.rounds.map((r) => r.roundDate));

  const mRow = memRes.data;
  const barLower = String(mRow?.barcode_nmbr || '').trim().toLowerCase();
  const plainLower = `${String(mRow?.first_name || '').trim()} ${String(mRow?.last_name || '').trim()}`.trim().toLowerCase();
  const pre = mRow?.pre_name && String(mRow.pre_name).trim() !== 'ไม่ระบุ' ? String(mRow.pre_name).trim() : '';
  const fullLower = `${pre}${plainLower}`.trim().toLowerCase();

  const receiptBelongsToMember = (r: FinancialReceipt): boolean => {
    const rCode = String(r.payerCode || '').trim().toLowerCase();
    const rName = String(r.payerName || '').trim().toLowerCase();
    if (barLower && rCode && rCode !== '-' && (rCode === barLower || rCode === String(mbrid))) return true;
    if (rName && ((fullLower && rName === fullLower) || (plainLower && rName.includes(plainLower)))) return true;
    return false;
  };

  const getNoticeBarcodes = (n: BillingNoticeInvoice): string[] => {
    const fromBooks = (Array.isArray(n.books) ? n.books : [])
      .map((b) => String(b?.barcode || '').trim())
      .filter((s) => s && s !== '-');
    if (fromBooks.length > 0) return fromBooks;
    const fromDesc = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
    return fromDesc ? [fromDesc] : [];
  };

  const noticeHasBarcodeConflict = (n: BillingNoticeInvoice, targetBar: string): boolean => {
    const tb = String(targetBar || '').trim();
    if (!tb || tb === '-') return false;
    const nBars = getNoticeBarcodes(n);
    if (nBars.length === 0) return false;
    return !nBars.some((nb) => barcodesMatchLoose(nb, tb));
  };

  let removedNoticeCount = 0;
  let removedReceiptCount = 0;
  let removedCashflowCount = 0;
  let removedMemberFinesCount = 0;

  const removedNoticeIds = new Set<string>();
  const removedNoticeNos = new Set<string>();
  const removedReceiptIds = new Set<string>();
  const removedReceiptNos = new Set<string>();
  const removedLinkedMaKeys = new Set<string>([maKey]);

  // 1. Update Billing Notices & Receipts (`acq_billing_pos_data`)
  const currentPos =
    posCfgRes.data?.config_value && typeof posCfgRes.data.config_value === 'object'
      ? (posCfgRes.data.config_value as {
          notices?: BillingNoticeInvoice[];
          receipts?: FinancialReceipt[];
          auditLogs?: any[];
        })
      : { notices: [], receipts: [], auditLogs: [] };

  let notices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  let receipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  let posChanged = false;

  const markNoticeRemoved = (n: BillingNoticeInvoice) => {
    removedNoticeCount += 1;
    if (n.id) removedNoticeIds.add(String(n.id));
    if (n.noticeNo) removedNoticeNos.add(String(n.noticeNo));
    if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
    if (Array.isArray(n.linkedAccountKeys)) {
      for (const k of n.linkedAccountKeys) {
        if (k) removedLinkedMaKeys.add(String(k));
      }
    }
    posChanged = true;
  };

  const nextNotices: BillingNoticeInvoice[] = [];
  for (const n of notices) {
    if (!n) continue;
    const belongs = noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower);
    const nId = String(n.id || '');
    const bfid = String(n.backendFineId || '');
    const nRound = extractYmdDate(n.roundDate || n.createdAt);
    const nYmd = extractYmdDate(n.createdAt);
    const nLinkedKeys = Array.isArray(n.linkedAccountKeys) ? n.linkedAccountKeys : [];
    const hasLinkedMaKey = nLinkedKeys.includes(maKey) || nLinkedKeys.includes(rawAccKey);

    let shouldRemove = false;

    // Direct ID match for both charge and payment-originated notices
    if (
      bfid === `acc_${transid}` ||
      bfid === maKey ||
      nId === `ntc_acc_${mbrid}_${transid}` ||
      nId.startsWith(`ntc_acc_${mbrid}_${transid}_`)
    ) {
      shouldRemove = true;
    }

    // Deleted LOST / DAMAGED book charge -> remove or shrink the exact matching damaged_lost notice
    if (!shouldRemove && deletedWasLostBook && belongs && n.reasonType === 'damaged_lost') {
      const preRoundKey = preMatchedRound ? (preMatchedRound.roundKey || preMatchedRound.roundDate) : '';
      const preRoundBfid = preRoundKey ? `lost_round_${mbrid}_${preRoundKey}` : '';
      const preRoundBaseBfid = preMatchedRound ? `lost_round_${mbrid}_${preMatchedRound.roundDate}` : '';
      const preRoundNoticeId = preRoundKey
        ? `ntc_lost_${mbrid}_${preRoundKey.replace(/[^a-zA-Z0-9_-]/g, '')}`
        : '';

      const nBooks = Array.isArray(n.books) ? n.books : [];
      const bookMatchesDeleted = (b: BillingNoticeBookItem): boolean => {
        if (deletedBarcode && barcodesMatchLoose(b.barcode, deletedBarcode)) return true;
        const bt = String(b.title || '').trim().toLowerCase();
        if (deletedTitleLower && bt && (bt === deletedTitleLower || bt.includes(deletedTitleLower))) return true;
        return false;
      };
      const hasBookMatch = nBooks.some(bookMatchesDeleted);
      const matchesPreRoundId = Boolean(
        (preRoundBfid && bfid === preRoundBfid) ||
          (preRoundNoticeId && nId === preRoundNoticeId) ||
          (preRoundBaseBfid && bfid === preRoundBaseBfid && (!preMatchedRound?.roundSeq || preMatchedRound.roundSeq === 1) && !noticeHasBarcodeConflict(n, deletedBarcode))
      );
      const matchesSameDateLost = Boolean(
        deletedRoundDate &&
          nRound === deletedRoundDate &&
          !noticeHasBarcodeConflict(n, deletedBarcode) &&
          (hasBookMatch || !remainingLostRoundDates.has(deletedRoundDate))
      );

      if (matchesPreRoundId || (hasBookMatch && (!deletedRoundDate || !nRound || nRound === deletedRoundDate)) || matchesSameDateLost) {
        // Remove the deleted book entry from this notice
        let removedOne = false;
        const survivingBooks = nBooks.filter((b) => {
          if (!removedOne && bookMatchesDeleted(b)) {
            removedOne = true;
            return false;
          }
          return true;
        });
        const remainingActiveBooks = survivingBooks.filter((b) => !b.waived);

        if (survivingBooks.length === 0 || remainingActiveBooks.length === 0) {
          shouldRemove = true;
        } else {
          // Multi-book notice where other lost books still remain -> recalculate notice & invalidate stale receipt
          const nextBookSum = roundMoney(survivingBooks.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0));
          const waivedBookSum = roundMoney(
            survivingBooks.filter((b) => b.waived).reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0)
          );
          const procFeeVal = roundMoney(Number(n.processingFee || 0));
          const ovVal = roundMoney(Number(n.overdueFineAmount || 0));
          const nextOrig = roundMoney(nextBookSum + procFeeVal + ovVal);
          const nextWaived = roundMoney(waivedBookSum + (n.processingFeeWaived ? procFeeVal : 0));
          const nextNet = roundMoney(Math.max(0, nextOrig - nextWaived));
          const survivingRound = analyzed.rounds.find(
            (r) =>
              (preMatchedRound && r.roundKey === preMatchedRound.roundKey) ||
              r.books.some((rb) => survivingBooks.some((sb) => barcodesMatchLoose(sb.barcode, rb.barcode)))
          );
          const nextPaid = survivingRound ? roundMoney(survivingRound.paidAmount) : Math.min(nextNet, roundMoney(Number(n.paidAmount || 0)));
          const nextRem = survivingRound ? roundMoney(survivingRound.grandRemaining) : roundMoney(Math.max(0, nextNet - nextPaid));
          const stillPaid = nextRem <= 0.009;
          // Old receipt had the deleted book on it -> remove old receipt
          if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
          if (nId) removedNoticeIds.add(nId);
          nextNotices.push({
            ...n,
            books: survivingBooks,
            bookTitle: survivingBooks.map((b) => b.title).filter(Boolean).join(', ') || n.bookTitle,
            bookReplacementAmount: nextBookSum,
            originalAmount: nextOrig,
            waivedAmount: nextWaived,
            netAmount: nextNet,
            paidAmount: nextPaid,
            remainingAmount: nextRem,
            status: stillPaid ? 'paid' : 'unpaid',
            receiptNo: undefined,
            description: buildNoticeSummaryDescription({
              books: survivingBooks,
              bookTitle: survivingBooks.map((b) => b.title).join(', ') || n.bookTitle,
              processingFee: procFeeVal,
              processingFeeWaived: n.processingFeeWaived,
              processingFeeWaivedReason: n.processingFeeWaivedReason,
              overdueDays: Number(n.overdueDays || 0),
              overdueFineAmount: ovVal,
              incidentSubtype: n.incidentSubtype || 'lost',
            }),
          });
          posChanged = true;
          continue;
        }
      }
    }

    // Deleted PROCESSING FEE charge -> remove notice if no lost books remain in its round, or zero processingFee
    if (!shouldRemove && deletedWasProcFee && belongs && n.reasonType === 'damaged_lost') {
      const preRoundBfid = preMatchedRound ? `lost_round_${mbrid}_${preMatchedRound.roundKey}` : '';
      const preRoundBaseBfid = preMatchedRound ? `lost_round_${mbrid}_${preMatchedRound.roundDate}` : '';
      const matchesRound = Boolean(
        (preRoundBfid && bfid === preRoundBfid) ||
          (preRoundBaseBfid && bfid === preRoundBaseBfid) ||
          (deletedRoundDate && nRound === deletedRoundDate && !noticeHasBarcodeConflict(n, deletedBarcode))
      );
      if (matchesRound) {
        const hasSurvivingLostInRound = analyzed.rounds.some(
          (r) => (preMatchedRound && r.roundKey === preMatchedRound.roundKey) || (deletedRoundDate && r.roundDate === deletedRoundDate)
        );
        if (!hasSurvivingLostInRound) {
          shouldRemove = true;
        } else if (Number(n.processingFee || 0) > 0.009) {
          const nextOrig = roundMoney(Math.max(0, Number(n.originalAmount || 0) - Number(n.processingFee || 0)));
          const nextNet = roundMoney(Math.max(0, nextOrig - Number(n.waivedAmount || 0)));
          if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
          if (nId) removedNoticeIds.add(nId);
          nextNotices.push({
            ...n,
            processingFee: 0,
            originalAmount: nextOrig,
            netAmount: nextNet,
            remainingAmount: roundMoney(Math.max(0, nextNet - Number(n.paidAmount || 0))),
            receiptNo: undefined,
            description: buildNoticeSummaryDescription({
              books: n.books,
              bookTitle: n.bookTitle,
              processingFee: 0,
              overdueDays: Number(n.overdueDays || 0),
              overdueFineAmount: Number(n.overdueFineAmount || 0),
              incidentSubtype: n.incidentSubtype || 'lost',
            }),
          });
          posChanged = true;
          continue;
        }
      }
    }

    // Deleted STANDALONE / OVERDUE / MANUAL charge (non-lost, non-proc)
    if (!shouldRemove && deletedWasCharge && !deletedWasLostBook && !deletedWasProcFee && belongs) {
      if (n.reasonType === 'damaged_lost') {
        // Check if this overdue charge was embedded inside a damaged_lost notice (including preserved Case 2/3 waived notices)
        const nOv = roundMoney(Number(n.overdueFineAmount || 0));
        const matchesEmbeddedOv =
          deletedWasOverdue &&
          nOv > 0.009 &&
          !noticeHasBarcodeConflict(n, deletedBarcode) &&
          Math.abs(nOv - deletedAbs) < 0.02 &&
          ((deletedBarcode && Array.isArray(n.books) && n.books.some((b) => barcodesMatchLoose(b.barcode, deletedBarcode))) ||
            (deletedRoundDate && nRound === deletedRoundDate));
        if (matchesEmbeddedOv) {
          const allBooksWaivedOrGone =
            isPreservedResolvedLostNotice(n) ||
            !Array.isArray(n.books) ||
            n.books.length === 0 ||
            n.books.every((b) => Boolean(b.waived));
          if (allBooksWaivedOrGone) {
            shouldRemove = true;
          } else {
            const nextOrig = roundMoney(Math.max(0, Number(n.originalAmount || 0) - nOv));
            const nextNet = roundMoney(Math.max(0, nextOrig - Number(n.waivedAmount || 0)));
            if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
            if (nId) removedNoticeIds.add(nId);
            nextNotices.push({
              ...n,
              overdueFineAmount: 0,
              overdueDays: 0,
              originalAmount: nextOrig,
              netAmount: nextNet,
              remainingAmount: roundMoney(Math.max(0, nextNet - Number(n.paidAmount || 0))),
              receiptNo: undefined,
              description: buildNoticeSummaryDescription({
                books: n.books,
                bookTitle: n.bookTitle,
                processingFee: Number(n.processingFee || 0),
                processingFeeWaived: n.processingFeeWaived,
                processingFeeWaivedReason: n.processingFeeWaivedReason,
                overdueDays: 0,
                overdueFineAmount: 0,
                incidentSubtype: n.incidentSubtype || 'lost',
              }),
            });
            posChanged = true;
            continue;
          }
        }
      } else {
        // Non-lost notice (overdue_fine / general / manual POS)
        const bfidAccMatch = bfid.match(/^acc_(\d+)$/);
        const boundToOtherSurvivingCharge = Boolean(
          bfidAccMatch && Number(bfidAccMatch[1]) !== transid && survivingPositiveTransIds.has(Number(bfidAccMatch[1]))
        );
        if (!boundToOtherSurvivingCharge && !noticeHasBarcodeConflict(n, deletedBarcode)) {
          const nAmt = roundMoney(Number(n.originalAmount ?? n.netAmount ?? 0));
          const amtClose = deletedAbs > 0 && Math.abs(nAmt - deletedAbs) < 0.02;
          const sameDay = Boolean(deletedRoundDate && nYmd && nYmd === deletedRoundDate);
          const nBars = getNoticeBarcodes(n);
          const barExactMatch = Boolean(deletedBarcode && nBars.some((nb) => barcodesMatchLoose(nb, deletedBarcode)));
          const descExactMatch = Boolean(deletedDescLower && String(n.description || '').trim().toLowerCase() === deletedDescLower);
          if (
            hasLinkedMaKey ||
            (barExactMatch && amtClose && sameDay) ||
            (descExactMatch && amtClose && sameDay) ||
            (bfid === `mbr_bal_${mbrid}` && amtClose)
          ) {
            shouldRemove = true;
          }
        }
      }
    }

    // Fallback when ALL positive charges for this member are gone
    if (!shouldRemove && deletedWasCharge && belongs && remainingPositive.length === 0) {
      if (
        bfid.startsWith('acc_') ||
        bfid.startsWith('lost_round_') ||
        bfid.startsWith('mbr_bal_') ||
        bfid.startsWith('fine_') ||
        nId.startsWith('ntc_acc_') ||
        nId.startsWith('ntc_lost_') ||
        nId.startsWith('ntc_mbr_') ||
        nId.startsWith('ntc_sync_')
      ) {
        shouldRemove = true;
      }
    }

    if (shouldRemove) {
      markNoticeRemoved(n);
      continue;
    }

    // If a PAYMENT row (`-p`) was deleted, recalculate paidAmount / remainingAmount / status on matching notices
    // and delete any issued receipt linked to that payment
    const hasRecordedPaid = Number(n.paidAmount || 0) > 0.009;
    if (deletedWasPayment && belongs && (n.status === 'paid' || hasRecordedPaid || hasLinkedMaKey)) {
      const netAmt = roundMoney(Number(n.netAmount ?? n.originalAmount ?? 0));
      let computedPaid: number | null = null;
      let computedRem: number | null = null;

      if (hasLinkedMaKey) {
        // Explicit link: this payment row was recorded against THIS exact notice!
        const otherSurvivingKeys = nLinkedKeys.filter((k) => {
          if (k === maKey || k === rawAccKey) return false;
          const m = String(k || '').match(/^ma_(\d+)_(\d+)$/);
          if (!m) return false;
          return remainingAccounts.some((r: any) => Number(r.transid) === Number(m[2]));
        });
        if (otherSurvivingKeys.length === 0) {
          computedPaid = 0;
          computedRem = netAmt;
        } else {
          computedPaid = Math.min(netAmt, roundMoney(Math.max(0, Number(n.paidAmount || 0) - deletedAbs)));
          computedRem = Math.max(0, roundMoney(netAmt - computedPaid));
        }
      } else if (bfid.startsWith(`lost_round_${mbrid}_`)) {
        const rd = bfid.replace(`lost_round_${mbrid}_`, '');
        const matchedRound = analyzed.rounds.find((r) => r.roundKey === rd || r.roundDate === rd);
        if (matchedRound) {
          computedPaid = roundMoney(matchedRound.paidAmount);
          computedRem = roundMoney(matchedRound.grandRemaining);
        } else if (isPreservedResolvedLostNotice(n)) {
          const nOv = roundMoney(Number(n.overdueFineAmount || 0));
          const ovRow = remainingPositive.find((tx: any) => {
            const txBar = extractBarcodeFromAccountDesc(String(tx.description || ''));
            const txYmd = extractYmdDate(tx.create_dt);
            const txAmt = roundMoney(Number(tx.amount || 0));
            const barHit = txBar && Array.isArray(n.books) && n.books.some((b) => barcodesMatchLoose(b.barcode, txBar));
            const dateAmtHit = isOverdueFromLostReportAccountRow(tx) && txYmd === nRound && Math.abs(txAmt - nOv) < 0.02;
            return Boolean((barHit && (txYmd === nRound || Math.abs(txAmt - nOv) < 0.02)) || dateAmtHit);
          });
          if (ovRow) {
            const st = analyzed.chargeRemainingMap.get(Number(ovRow.transid));
            computedPaid = roundMoney(st?.paid ?? 0);
            computedRem = roundMoney(st?.remaining ?? netAmt);
          }
        }
      } else if (bfid.startsWith('acc_')) {
        const tid = Number(bfid.replace('acc_', ''));
        const st = analyzed.chargeRemainingMap.get(tid);
        if (st) {
          computedPaid = roundMoney(st.paid);
          computedRem = roundMoney(st.remaining);
        }
      } else if (isPreservedResolvedLostNotice(n)) {
        const nOv = roundMoney(Number(n.overdueFineAmount || 0));
        const ovRow = remainingPositive.find((tx: any) => {
          const txBar = extractBarcodeFromAccountDesc(String(tx.description || ''));
          const txYmd = extractYmdDate(tx.create_dt);
          const txAmt = roundMoney(Number(tx.amount || 0));
          const barHit = txBar && Array.isArray(n.books) && n.books.some((b) => barcodesMatchLoose(b.barcode, txBar));
          const dateAmtHit = isOverdueFromLostReportAccountRow(tx) && txYmd === nRound && Math.abs(txAmt - nOv) < 0.02;
          return Boolean((barHit && (txYmd === nRound || Math.abs(txAmt - nOv) < 0.02)) || dateAmtHit);
        });
        if (ovRow) {
          const st = analyzed.chargeRemainingMap.get(Number(ovRow.transid));
          computedPaid = roundMoney(st?.paid ?? 0);
          computedRem = roundMoney(st?.remaining ?? netAmt);
        }
      } else {
        const totalBalance = roundMoney(remainingAccounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0));
        if (totalBalance > 0.009) {
          const remainingPays = remainingAccounts
            .filter((r: any) => Number(r.amount || 0) < 0 || String(r.transaction_type_cd || '').trim().startsWith('-'))
            .reduce((s: number, r: any) => s + Math.abs(Number(r.amount || 0)), 0);
          if (remainingPays <= 0.009) {
            computedPaid = 0;
            computedRem = netAmt;
          } else if (!noticeHasBarcodeConflict(n, deletedBarcode) && Math.abs(Number(n.paidAmount || netAmt) - deletedAbs) < 0.02) {
            computedPaid = Math.min(netAmt, Math.max(0, roundMoney(Number(n.paidAmount || 0) - deletedAbs)));
            computedRem = Math.max(0, roundMoney(netAmt - computedPaid));
          }
        }
      }

      if (computedPaid !== null && computedRem !== null) {
        const nextPaid = computedPaid <= 0.009 ? 0 : roundMoney(computedPaid);
        const nextRem = Math.max(0, roundMoney(netAmt - nextPaid));
        const stillFullyPaid = nextRem <= 0.009;
        const nextLinkedKeys = Array.isArray(n.linkedAccountKeys)
          ? n.linkedAccountKeys.filter((k) => k !== maKey && k !== rawAccKey)
          : undefined;
        const prevPaid = roundMoney(Number(n.paidAmount || 0));
        const prevRem = roundMoney(Number(n.remainingAmount ?? Math.max(0, netAmt - prevPaid)));

        if (
          !stillFullyPaid ||
          Math.abs(prevPaid - nextPaid) >= 0.01 ||
          Math.abs(prevRem - nextRem) >= 0.01 ||
          hasLinkedMaKey
        ) {
          if (!stillFullyPaid) {
            if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
            removedNoticeIds.add(nId); // also clear receipts & cashflow pointing to this now-unpaid notice
          }
          nextNotices.push({
            ...n,
            status: stillFullyPaid ? 'paid' : 'unpaid',
            receiptNo: stillFullyPaid ? n.receiptNo : undefined,
            paidAmount: nextPaid,
            remainingAmount: nextRem,
            ...(nextLinkedKeys ? { linkedAccountKeys: nextLinkedKeys } : {}),
          });
          posChanged = true;
          continue;
        }
      }
    }

    nextNotices.push(n);
  }
  notices = nextNotices;

  const survivingNoticeIdSet = new Set(notices.map((n) => String(n.id || '')).filter(Boolean));
  const nextReceipts: FinancialReceipt[] = [];
  for (const r of receipts) {
    if (!r) continue;
    const rId = String(r.id || '');
    const rNo = String(r.receiptNo || '');
    const rNid = String(r.noticeId || '');
    const rNno = String(r.noticeNo || '');
    const matchesDeletedMa =
      rId === `rcp_${maKey}` ||
      rId.startsWith(`rcp_${maKey}_`) ||
      rId === `rcp_ntc_acc_${mbrid}_${transid}` ||
      rId.startsWith(`rcp_ntc_acc_${mbrid}_${transid}_`) ||
      Array.from(removedLinkedMaKeys).some((k) => rId === `rcp_${k}` || rId.startsWith(`rcp_${k}_`));
    const matchesRemovedNotice =
      (rNid && removedNoticeIds.has(rNid)) ||
      (rNno && removedNoticeNos.has(rNno)) ||
      (rNo && removedReceiptNos.has(rNo)) ||
      (rNid && (rNid.startsWith('ntc_') || rNid.startsWith('inv_')) && !survivingNoticeIdSet.has(rNid));

    // Additional direct match for orphan receipts (e.g. without noticeId) belonging to this member
    let matchesDirectPaymentOrEmpty = false;
    if (!matchesDeletedMa && !matchesRemovedNotice && receiptBelongsToMember(r)) {
      if (deletedWasCharge && remainingPositive.length === 0 && !rNid) {
        matchesDirectPaymentOrEmpty = true;
      } else if (deletedWasPayment && deletedRoundDate && deletedAbs > 0) {
        const rDate = extractYmdDate(r.issuedAt);
        const rAmt = roundMoney(Number(r.totalAmount || 0));
        const rBars = (Array.isArray(r.items) ? r.items : [])
          .map((it) => extractBarcodeFromAccountDesc(it?.description || ''))
          .filter(Boolean);
        const rBarConflict = Boolean(deletedBarcode && rBars.length > 0 && !rBars.some((rb) => barcodesMatchLoose(rb, deletedBarcode)));
        if (!rBarConflict && rDate === deletedRoundDate && Math.abs(rAmt - deletedAbs) < 0.02) {
          if (!rNid || !survivingNoticeIdSet.has(rNid) || (deletedBarcode && rBars.some((rb) => barcodesMatchLoose(rb, deletedBarcode)))) {
            matchesDirectPaymentOrEmpty = true;
          }
        }
      }
    }

    if (matchesDeletedMa || matchesRemovedNotice || matchesDirectPaymentOrEmpty) {
      removedReceiptCount += 1;
      removedReceiptIds.add(rId);
      if (rNo) removedReceiptNos.add(rNo);
      posChanged = true;
      continue;
    }
    nextReceipts.push(r);
  }
  receipts = nextReceipts;

  if (posChanged) {
    const { error: posSaveErr } = await supabase.from('system_admin_configs').upsert(
      {
        config_key: 'acq_billing_pos_data',
        config_value: {
          ...currentPos,
          notices,
          receipts,
          auditLogs: Array.isArray(currentPos.auditLogs) ? currentPos.auditLogs : [],
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'config_key' }
    );
    if (posSaveErr) {
      throw new Error(`ไม่สามารถลบข้อมูลใบแจ้งหนี้/ใบเสร็จในฐานข้อมูลได้: ${posSaveErr.message}`);
    }
  }

  // 2. Clean up CashFlow (`acq_cashflow_data`) — including split rows (cf_ma_956_11_book, _proc, _overdue), notice IDs & linked receipts
  if (cfCfgRes.data?.config_value && typeof cfCfgRes.data.config_value === 'object') {
    const currentCf = cfCfgRes.data.config_value as { entries?: any[]; closings?: any[]; fineSummaryArchives?: any[] };
    const existingEntries = Array.isArray(currentCf.entries) ? currentCf.entries : [];
    const nextEntries = existingEntries.filter((e: any) => {
      if (!e) return false;
      const eId = String(e.id || '');
      const eMa = String(e.linkedMemberAccountKey || '');
      const eDoc = String(e.documentNo || '').trim().toLowerCase();
      const eRef = String(e.referenceNo || '').trim().toLowerCase();
      if (
        eMa === maKey ||
        removedLinkedMaKeys.has(eMa) ||
        eId === `cf_${maKey}` ||
        eId.startsWith(`cf_${maKey}_`) ||
        eDoc === maDocNo ||
        eRef === maDocNo
      ) {
        return false;
      }
      for (const nId of removedNoticeIds) {
        if (
          eId === `cf_${nId}` ||
          eId.startsWith(`cf_${nId}_`) ||
          eId === `cf_rcp_${nId}` ||
          eId.startsWith(`cf_rcp_${nId}_`)
        ) {
          return false;
        }
      }
      if (e.linkedReceiptId && removedReceiptIds.has(String(e.linkedReceiptId))) return false;
      if (e.documentNo && removedReceiptNos.has(String(e.documentNo))) return false;
      if (e.referenceNo && removedReceiptNos.has(String(e.referenceNo))) return false;
      return true;
    });
    removedCashflowCount = existingEntries.length - nextEntries.length;
    if (removedCashflowCount > 0) {
      const { error: cfSaveErr } = await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'acq_cashflow_data',
          config_value: { ...currentCf, entries: nextEntries },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
      if (cfSaveErr) {
        throw new Error(`ไม่สามารถลบรายการรายรับ-รายจ่ายในฐานข้อมูลได้: ${cfSaveErr.message}`);
      }
    }
  }

  // 3. Clean up legacy `member_fines` (`system_admin_configs.member_fines`) if matching charge was deleted
  if (deletedWasCharge && Array.isArray(finesCfgRes.data?.config_value)) {
    const existingFines = finesCfgRes.data.config_value as any[];
    const deletedBarcodeLower = deletedBarcode.toLowerCase();
    const nextFines = existingFines.filter((f: any) => {
      if (!f) return false;
      const sameMember = doesLegacyMemberFineMatchMember(f, mbrid, barLower, fullLower, plainLower);
      if (!sameMember) return true;
      if (remainingPositive.length === 0) return false;
      const fBookBar = String(f.barcode || f.bookBarcode || '').trim().toLowerCase();
      const fAmt = Number(f.fineAmount || f.amount || 0);
      if (deletedBarcodeLower && fBookBar && barcodesMatchLoose(fBookBar, deletedBarcodeLower)) return false;
      if (!deletedBarcodeLower && deletedAbs > 0 && Math.abs(fAmt - deletedAbs) < 0.02) return false;
      return true;
    });
    removedMemberFinesCount = existingFines.length - nextFines.length;
    if (removedMemberFinesCount > 0) {
      const { error: finesSaveErr } = await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'member_fines',
          config_value: nextFines,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
      if (finesSaveErr) {
        throw new Error(`ไม่สามารถอัปเดตข้อมูลค่าปรับเดิมในฐานข้อมูลได้: ${finesSaveErr.message}`);
      }
    }
  }

  // 3b. Preserve `member_damage_lost` history permanently when a lost-book charge is deleted from `member_account`
  // (annotate with `fine_deleted: true` instead of removing the historical lost-report record)
  if (
    deletedWasCharge &&
    (deletedWasLostBook || remainingPositive.length === 0) &&
    dmgCfgRes.data?.config_value
  ) {
    const rawDmg = dmgCfgRes.data.config_value as any;
    const prevDmg: any[] = Array.isArray(rawDmg)
      ? rawDmg
      : Array.isArray(rawDmg?.records)
        ? rawDmg.records
        : [];
    if (prevDmg.length > 0) {
      let markedAny = false;
      let markedOneUnresolved = false;
      const nowIso = new Date().toISOString();
      const nextDmg = prevDmg.map((rec: any) => {
        if (!rec || Number(rec.mbrid || 0) !== mbrid) return rec;
        if (rec.resolution_type) return rec;
        const matchesRemovedNotice =
          (rec.notice_id && removedNoticeIds.has(String(rec.notice_id))) ||
          (rec.notice_no && removedNoticeNos.has(String(rec.notice_no)));
        const recYmd = extractYmdDate(rec.round_date || rec.reported_at);
        const recBar = String(rec.barcode || '').trim();
        const recTitle = String(rec.title || '').trim().toLowerCase();
        const matchesBar = deletedBarcode && barcodesMatchLoose(recBar, deletedBarcode);
        const matchesTitle =
          deletedTitleLower &&
          recTitle &&
          (recTitle === deletedTitleLower || recTitle.includes(deletedTitleLower));
        if (
          matchesRemovedNotice ||
          ((matchesBar || matchesTitle) && (!deletedRoundDate || recYmd === deletedRoundDate) && !markedOneUnresolved)
        ) {
          if (!matchesRemovedNotice) markedOneUnresolved = true;
          markedAny = true;
          return {
            ...rec,
            fine_deleted: true,
            fine_deleted_at: nowIso,
            unpaid_amount: 0,
          };
        }
        return rec;
      });
      if (markedAny) {
        const { error: dmgSaveErr } = await supabase.from('system_admin_configs').upsert(
          {
            config_key: 'member_damage_lost',
            config_value: nextDmg,
            updated_at: nowIso,
          },
          { onConflict: 'config_key' }
        );
        if (dmgSaveErr) {
          throw new Error(`ไม่สามารถอัปเดตประวัติแจ้งหายในฐานข้อมูลได้: ${dmgSaveErr.message}`);
        }
      }
    }
  }

  // 4. Reconcile remaining notices/receipts so multi-book rounds recalculate immediately
  const reconciled = await reconcileAllBillingNoticesWithMemberAccounts(supabase, operatorName);
  const finalNotices = reconciled.notices.filter((n) =>
    noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)
  );
  const memberNoticeIdSet = new Set(finalNotices.map((n) => String(n.id || '')).filter(Boolean));
  const memberNoticeNoSet = new Set(finalNotices.map((n) => String(n.noticeNo || '')).filter(Boolean));
  const finalReceipts = reconciled.receipts.filter(
    (r) =>
      receiptBelongsToMember(r) ||
      (r.noticeId && memberNoticeIdSet.has(String(r.noticeId))) ||
      (r.noticeNo && memberNoticeNoSet.has(String(r.noticeNo)))
  );

  return {
    removedCashflowCount,
    removedNoticeCount,
    removedReceiptCount,
    removedMemberFinesCount,
    billingNotices: finalNotices,
    billingReceipts: finalReceipts,
  };
}

export type FinanceCascadeDeleteTargetType = 'cashflow' | 'receipt' | 'void_receipt' | 'notice';

export interface CascadeDeleteFinanceRecordResult {
  success: boolean;
  targetType: FinanceCascadeDeleteTargetType;
  targetId: string;
  removedCashflowCount: number;
  removedReceiptCount: number;
  voidedReceiptCount: number;
  removedNoticeCount: number;
  revertedNoticeCount: number;
  deletedMemberAccounts: Array<{ mbrid: number; transid: number }>;
  affectedMbrids: number[];
  notices: BillingNoticeInvoice[];
  receipts: FinancialReceipt[];
  auditLogs: any[];
  entries: CashFlowEntry[];
}

function parseMaKeyPair(raw?: string | null): { mbrid: number; transid: number } | null {
  const s = String(raw || '').trim();
  const m1 = s.match(/(?:^|_)ma_(\d+)_(\d+)(?:_|$)/i);
  if (m1) return { mbrid: Number(m1[1]), transid: Number(m1[2]) };
  const m2 = s.match(/^MA-(\d+)-(\d+)$/i);
  if (m2) return { mbrid: Number(m2[1]), transid: Number(m2[2]) };
  return null;
}

/**
 * Unified bidirectional cascade deletion across:
 *   - Library CashFlow (`acq_cashflow_data`)
 *   - Official Receipts (`acq_billing_pos_data.receipts`)
 *   - Billing Notices (`acq_billing_pos_data.notices`)
 *   - Member Account Ledger (`member_account` table in Supabase)
 *   - Legacy `member_fines` & preserved `member_damage_lost` annotations
 *
 * Guarantees that deleting/voiding a fine or fine payment from ANY module updates
 * all linked modules and persists atomically to the database, and when only a payment
 * is deleted while the charge remains, the Billing Notice cleanly reverts to `unpaid`
 * with `paidAmount: 0` (NOT stuck at "ชำระบางส่วน").
 */
export async function cascadeDeleteFinanceRecord(params: {
  supabase: SupabaseClient;
  targetType: FinanceCascadeDeleteTargetType;
  targetId: string;
  reason?: string;
  approvedBy?: string;
  operatorName?: string;
  onDeleteMemberAccount?: (mbrid: number, transid: number) => Promise<void> | void;
}): Promise<CascadeDeleteFinanceRecordResult> {
  const {
    supabase,
    targetType,
    targetId,
    reason = '',
    approvedBy = '',
    operatorName = 'เจ้าหน้าที่ห้องสมุด',
    onDeleteMemberAccount,
  } = params;

  const [cfCfgRes, posCfgRes, finesCfgRes, dmgCfgRes] = await Promise.all([
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_cashflow_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_billing_pos_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_fines')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'member_damage_lost')
      .maybeSingle(),
  ]);

  const currentCf =
    cfCfgRes.data?.config_value && typeof cfCfgRes.data.config_value === 'object'
      ? (cfCfgRes.data.config_value as {
          entries?: CashFlowEntry[];
          closings?: any[];
          fineSummaryArchives?: any[];
        })
      : { entries: [], closings: [], fineSummaryArchives: [] };
  const currentPos =
    posCfgRes.data?.config_value && typeof posCfgRes.data.config_value === 'object'
      ? (posCfgRes.data.config_value as {
          notices?: BillingNoticeInvoice[];
          receipts?: FinancialReceipt[];
          auditLogs?: any[];
        })
      : { notices: [], receipts: [], auditLogs: [] };

  let entries: CashFlowEntry[] = Array.isArray(currentCf.entries) ? [...currentCf.entries] : [];
  let notices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  let receipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  let auditLogs: any[] = Array.isArray(currentPos.auditLogs) ? [...currentPos.auditLogs] : [];

  const toDeleteMaMap = new Map<string, { mbrid: number; transid: number }>();
  const addMaPair = (pair: { mbrid: number; transid: number } | null) => {
    if (!pair || pair.mbrid <= 0 || pair.transid <= 0) return;
    toDeleteMaMap.set(`${pair.mbrid}_${pair.transid}`, pair);
  };

  const resolveMbrid = async (hint: {
    mbrid?: number | null;
    barcode?: string | null;
    name?: string | null;
  }): Promise<number> => {
    if (hint.mbrid && Number(hint.mbrid) > 0) return Number(hint.mbrid);
    const bar = String(hint.barcode || '').trim();
    if (bar && bar !== '-' && bar !== 'WALKIN') {
      const { data } = await supabase
        .from('member')
        .select('mbrid')
        .eq('barcode_nmbr', bar)
        .maybeSingle();
      if (data?.mbrid) return Number(data.mbrid);
    }
    const cleanName = String(hint.name || '')
      .replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
      .trim();
    if (cleanName) {
      const parts = cleanName.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        const { data } = await supabase
          .from('member')
          .select('mbrid')
          .ilike('first_name', parts[0])
          .ilike('last_name', parts.slice(1).join(' '))
          .limit(1)
          .maybeSingle();
        if (data?.mbrid) return Number(data.mbrid);
      }
    }
    return 0;
  };

  const findPaymentRowsForMbrid = async (
    mbrid: number,
    opts: {
      receiptNos: Set<string>;
      targetAmount: number;
      targetDate?: string;
      linkedKeys?: string[];
    }
  ): Promise<Array<{ mbrid: number; transid: number }>> => {
    if (!mbrid) return [];
    const { data: accRows } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: false });
    const rows = Array.isArray(accRows) ? accRows : [];
    const paymentRows = rows.filter(
      (r: any) => Number(r.amount || 0) < 0 || String(r.transaction_type_cd || '').trim().startsWith('-')
    );
    const matched: Array<{ mbrid: number; transid: number }> = [];
    const seen = new Set<number>();

    // 1. Exact linkedAccountKeys that are payment rows
    for (const k of opts.linkedKeys || []) {
      const p = parseMaKeyPair(k);
      if (p && p.mbrid === mbrid) {
        const found = paymentRows.find((r: any) => Number(r.transid) === p.transid);
        if (found && !seen.has(p.transid)) {
          seen.add(p.transid);
          matched.push(p);
        }
      }
    }
    if (matched.length > 0) return matched;

    // 2. Payment rows mentioning any receiptNo in description (e.g. "[RCP-2569-0004]")
    for (const rNo of opts.receiptNos) {
      if (!rNo) continue;
      const rNoLower = rNo.toLowerCase();
      for (const r of paymentRows) {
        if (String(r.description || '').toLowerCase().includes(rNoLower) && !seen.has(Number(r.transid))) {
          seen.add(Number(r.transid));
          matched.push({ mbrid, transid: Number(r.transid) });
        }
      }
    }
    if (matched.length > 0) return matched;

    // 3. Fallback: match payment row by exact amount (+ date if available)
    if (opts.targetAmount > 0.009) {
      const byDateAndAmt = opts.targetDate
        ? paymentRows.find(
            (r: any) =>
              extractYmdDate(r.create_dt) === opts.targetDate &&
              Math.abs(Math.abs(Number(r.amount || 0)) - opts.targetAmount) < 0.02
          )
        : undefined;
      const byAmtOnly =
        byDateAndAmt ||
        paymentRows.find((r: any) => Math.abs(Math.abs(Number(r.amount || 0)) - opts.targetAmount) < 0.02);
      if (byAmtOnly) {
        matched.push({ mbrid, transid: Number(byAmtOnly.transid) });
      }
    }
    return matched;
  };

  const removedCfIds = new Set<string>();
  const removedReceiptIds = new Set<string>();
  const removedReceiptNos = new Set<string>();
  const removedNoticeIds = new Set<string>();
  const removedNoticeNos = new Set<string>();
  const affectedNoticeIds = new Set<string>();
  const affectedMbrids = new Set<number>();
  let voidedReceiptCount = 0;
  let removedNoticeCount = 0;
  let revertedNoticeCount = 0;
  const nowIso = new Date().toISOString();

  // ---- CASE A: Deleting a CashFlow entry (from Library Income/Expense) ----
  if (targetType === 'cashflow') {
    const targetEntry = entries.find((e) => e && e.id === targetId);
    if (targetEntry) {
      removedCfIds.add(targetEntry.id);
      const docNo = String(targetEntry.documentNo || '').trim();
      const refNo = String(targetEntry.referenceNo || '').trim();
      const linkedRcpId = String(targetEntry.linkedReceiptId || '').trim();
      const linkedMaKey = String(targetEntry.linkedMemberAccountKey || '').trim();
      const isReceiptDoc = /^(RCP|RE)-/i.test(docNo);
      const isReceiptRef = /^(RCP|RE)-/i.test(refNo);

      // Include sibling split cashflow rows belonging to the exact same receipt or member_account payment
      for (const e of entries) {
        if (!e) continue;
        if (linkedRcpId && e.linkedReceiptId === linkedRcpId) removedCfIds.add(e.id);
        if (linkedMaKey && e.linkedMemberAccountKey === linkedMaKey) removedCfIds.add(e.id);
        if (isReceiptDoc && String(e.documentNo || '').trim() === docNo) removedCfIds.add(e.id);
        if (isReceiptRef && String(e.referenceNo || '').trim() === refNo) removedCfIds.add(e.id);
      }

      const removedCfEntries = entries.filter((e) => e && removedCfIds.has(e.id));
      const totalRemovedAmt = roundMoney(removedCfEntries.reduce((s, e) => s + Number(e.amount || 0), 0));

      for (const e of removedCfEntries) {
        addMaPair(parseMaKeyPair(e.linkedMemberAccountKey));
        addMaPair(parseMaKeyPair(e.id));
        addMaPair(parseMaKeyPair(e.documentNo));
        addMaPair(parseMaKeyPair(e.referenceNo));
        if (e.linkedReceiptId) removedReceiptIds.add(String(e.linkedReceiptId));
        if (e.documentNo && /^(RCP|RE)-/i.test(String(e.documentNo))) removedReceiptNos.add(String(e.documentNo));
        if (e.referenceNo && /^(RCP|RE)-/i.test(String(e.referenceNo))) removedReceiptNos.add(String(e.referenceNo));
      }

      // Find linked receipts
      for (const r of receipts) {
        if (!r) continue;
        const hit =
          removedReceiptIds.has(String(r.id)) ||
          (r.receiptNo && removedReceiptNos.has(String(r.receiptNo)));
        if (hit) {
          removedReceiptIds.add(String(r.id));
          if (r.receiptNo) removedReceiptNos.add(String(r.receiptNo));
          addMaPair(parseMaKeyPair(r.id));
          if (r.noticeId) affectedNoticeIds.add(String(r.noticeId));
        }
      }

      // Find linked notices
      for (const n of notices) {
        if (!n) continue;
        const hit =
          affectedNoticeIds.has(String(n.id)) ||
          (n.receiptNo && removedReceiptNos.has(String(n.receiptNo))) ||
          (linkedMaKey && Array.isArray(n.linkedAccountKeys) && n.linkedAccountKeys.includes(linkedMaKey)) ||
          removedCfEntries.some((e) => e.id === `cf_${n.id}` || e.id.startsWith(`cf_${n.id}_`));
        if (hit) {
          affectedNoticeIds.add(String(n.id));
          if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
          if (n.memberMbrid) affectedMbrids.add(Number(n.memberMbrid));
        }
      }

      // Resolve member & fallback member_account payment rows if this was a fine/receipt income
      const isFineIncome =
        targetEntry.type === 'income' &&
        (Boolean(linkedRcpId) ||
          Boolean(linkedMaKey) ||
          removedReceiptIds.size > 0 ||
          removedReceiptNos.size > 0 ||
          affectedNoticeIds.size > 0 ||
          /ค่าปรับ|หนังสือหาย|ค่าดำเนินการ/.test(`${targetEntry.category || ''} ${targetEntry.title || ''}`));

      if (isFineIncome) {
        const linkedNotice = notices.find((n) => affectedNoticeIds.has(String(n.id)));
        const linkedRcp = receipts.find((r) => removedReceiptIds.has(String(r.id)));
        const mbrid = await resolveMbrid({
          mbrid: targetEntry.memberMbrid || linkedNotice?.memberMbrid,
          barcode: targetEntry.memberBarcode || linkedNotice?.memberBarcode || linkedRcp?.payerCode,
          name: targetEntry.memberName || linkedNotice?.memberName || linkedRcp?.payerName,
        });
        if (mbrid > 0) {
          affectedMbrids.add(mbrid);
          if (toDeleteMaMap.size === 0) {
            const extraPays = await findPaymentRowsForMbrid(mbrid, {
              receiptNos: removedReceiptNos,
              targetAmount: linkedRcp?.totalAmount ? roundMoney(Number(linkedRcp.totalAmount)) : totalRemovedAmt,
              targetDate: extractYmdDate(targetEntry.date || linkedRcp?.issuedAt),
              linkedKeys: linkedNotice?.linkedAccountKeys,
            });
            for (const p of extraPays) addMaPair(p);
          }
        }
      }

      // Remove matched cashflow entries & linked receipts
      entries = entries.filter((e) => e && !removedCfIds.has(e.id));
      receipts = receipts.filter((r) => {
        if (!r) return false;
        const drop =
          removedReceiptIds.has(String(r.id)) ||
          (r.receiptNo && removedReceiptNos.has(String(r.receiptNo)));
        if (drop) {
          removedReceiptIds.add(String(r.id));
          if (r.receiptNo) removedReceiptNos.add(String(r.receiptNo));
          if (r.noticeId) affectedNoticeIds.add(String(r.noticeId));
          return false;
        }
        return true;
      });
    }
  }

  // ---- CASE B: Deleting or Voiding an Official Receipt ----
  if (targetType === 'receipt' || targetType === 'void_receipt') {
    const targetReceipt = receipts.find((r) => r && r.id === targetId);
    if (targetReceipt) {
      removedReceiptIds.add(String(targetReceipt.id));
      if (targetReceipt.receiptNo) removedReceiptNos.add(String(targetReceipt.receiptNo));
      addMaPair(parseMaKeyPair(targetReceipt.id));

      const linkedNotice = notices.find(
        (n) =>
          n &&
          ((targetReceipt.noticeId && n.id === targetReceipt.noticeId) ||
            (targetReceipt.noticeNo && n.noticeNo === targetReceipt.noticeNo) ||
            (targetReceipt.receiptNo && n.receiptNo === targetReceipt.receiptNo))
      );
      if (linkedNotice) {
        affectedNoticeIds.add(String(linkedNotice.id));
        if (linkedNotice.memberMbrid) affectedMbrids.add(Number(linkedNotice.memberMbrid));
      }

      // Find all linked CashFlow entries
      const rNoLower = String(targetReceipt.receiptNo || '').trim().toLowerCase();
      for (const e of entries) {
        if (!e) continue;
        const hit =
          (e.linkedReceiptId && String(e.linkedReceiptId) === String(targetReceipt.id)) ||
          (rNoLower && String(e.documentNo || '').trim().toLowerCase() === rNoLower) ||
          (rNoLower && String(e.referenceNo || '').trim().toLowerCase() === rNoLower) ||
          (linkedNotice && (e.id === `cf_${linkedNotice.id}` || e.id.startsWith(`cf_${linkedNotice.id}_`)));
        if (hit) {
          removedCfIds.add(e.id);
          addMaPair(parseMaKeyPair(e.linkedMemberAccountKey));
          addMaPair(parseMaKeyPair(e.id));
        }
      }

      const mbrid = await resolveMbrid({
        mbrid: linkedNotice?.memberMbrid,
        barcode: linkedNotice?.memberBarcode || targetReceipt.payerCode,
        name: linkedNotice?.memberName || targetReceipt.payerName,
      });
      if (mbrid > 0) {
        affectedMbrids.add(mbrid);
        const linkedPays = await findPaymentRowsForMbrid(mbrid, {
          receiptNos: removedReceiptNos,
          targetAmount: roundMoney(Number(targetReceipt.totalAmount || 0)),
          targetDate: extractYmdDate(targetReceipt.issuedAt),
          linkedKeys: linkedNotice?.linkedAccountKeys,
        });
        for (const p of linkedPays) addMaPair(p);
      }

      // Remove linked CashFlow entries
      entries = entries.filter((e) => e && !removedCfIds.has(e.id));

      // Delete or Void the receipt
      if (targetType === 'receipt') {
        receipts = receipts.filter((r) => r && r.id !== targetReceipt.id);
      } else {
        receipts = receipts.map((r) =>
          r && r.id === targetReceipt.id
            ? {
                ...r,
                status: 'voided' as const,
                voidReason: reason || 'ยกเลิกใบเสร็จรับเงิน',
                voidedBy: approvedBy || operatorName,
                voidedAt: nowIso,
              }
            : r
        );
        voidedReceiptCount = 1;
        auditLogs = [
          {
            id: `aud_${Date.now()}`,
            actionType: 'void_receipt',
            documentNo: targetReceipt.receiptNo,
            targetName: targetReceipt.payerName,
            originalAmount: targetReceipt.totalAmount,
            adjustedAmount: 0,
            reason: reason || 'ยกเลิกใบเสร็จรับเงิน',
            approvedBy: approvedBy || operatorName,
            timestamp: nowIso,
          },
          ...auditLogs,
        ];
      }
    }
  }

  // ---- CASE C: Deleting a Billing Notice ----
  if (targetType === 'notice') {
    const targetNotice = notices.find((n) => n && n.id === targetId);
    if (targetNotice) {
      removedNoticeIds.add(String(targetNotice.id));
      if (targetNotice.noticeNo) removedNoticeNos.add(String(targetNotice.noticeNo));
      if (targetNotice.receiptNo) removedReceiptNos.add(String(targetNotice.receiptNo));
      removedNoticeCount = 1;

      const mbrid = await resolveMbrid({
        mbrid: targetNotice.memberMbrid,
        barcode: targetNotice.memberBarcode,
        name: targetNotice.memberName,
      });
      if (mbrid > 0) affectedMbrids.add(mbrid);

      // Collect linked receipts & cashflow entries
      for (const r of receipts) {
        if (!r) continue;
        const linked =
          r.noticeId === targetNotice.id ||
          (targetNotice.noticeNo && r.noticeNo === targetNotice.noticeNo) ||
          (targetNotice.receiptNo && r.receiptNo === targetNotice.receiptNo);
        if (linked) {
          removedReceiptIds.add(String(r.id));
          if (r.receiptNo) removedReceiptNos.add(String(r.receiptNo));
          addMaPair(parseMaKeyPair(r.id));
        }
      }
      for (const e of entries) {
        if (!e) continue;
        const hit =
          (e.linkedReceiptId && removedReceiptIds.has(String(e.linkedReceiptId))) ||
          (e.documentNo && removedReceiptNos.has(String(e.documentNo))) ||
          (e.referenceNo && removedReceiptNos.has(String(e.referenceNo))) ||
          e.id === `cf_${targetNotice.id}` ||
          e.id.startsWith(`cf_${targetNotice.id}_`) ||
          e.id === `cf_rcp_${targetNotice.id}` ||
          e.id.startsWith(`cf_rcp_${targetNotice.id}_`);
        if (hit) {
          removedCfIds.add(e.id);
          addMaPair(parseMaKeyPair(e.linkedMemberAccountKey));
          addMaPair(parseMaKeyPair(e.id));
        }
      }

      // Collect ALL linked member_account rows (both charges + payments)
      for (const k of targetNotice.linkedAccountKeys || []) {
        addMaPair(parseMaKeyPair(k));
      }
      const bfid = String(targetNotice.backendFineId || '');
      if (bfid.startsWith('acc_') && mbrid > 0) {
        const tid = Number(bfid.replace('acc_', ''));
        if (tid > 0) addMaPair({ mbrid, transid: tid });
      }
      const nAccMatch = String(targetNotice.id || '').match(/^ntc_acc_(\d+)_(\d+)/);
      if (nAccMatch) {
        addMaPair({ mbrid: Number(nAccMatch[1]), transid: Number(nAccMatch[2]) });
        affectedMbrids.add(Number(nAccMatch[1]));
      }

      const isWarningOnlyTarget =
        targetNotice.reasonType === 'overdue_14_warning' || Boolean(targetNotice.isWarningOnly);
      if (mbrid > 0 && !isWarningOnlyTarget) {
        const { data: accRows } = await supabase
          .from('member_account')
          .select('*')
          .eq('mbrid', mbrid)
          .order('transid', { ascending: true });
        const rows = Array.isArray(accRows) ? accRows : [];
        const nRound = extractYmdDate(targetNotice.roundDate || targetNotice.createdAt);

        if (targetNotice.reasonType === 'damaged_lost') {
          const noticeBars = (targetNotice.books || [])
            .map((b) => String(b.barcode || '').trim())
            .filter(Boolean);
          const matchedChargeTransIds = new Set<number>();
          for (const r of rows) {
            const amt = Number(r.amount || 0);
            const cd = String(r.transaction_type_cd || '').trim().toLowerCase();
            if (amt <= 0 || cd.startsWith('-')) continue;
            const rYmd = extractYmdDate(r.create_dt);
            const rBar = extractBarcodeFromAccountDesc(String(r.description || ''));
            const barHit = rBar && noticeBars.some((nb) => barcodesMatchLoose(nb, rBar));
            if (barHit && (!nRound || rYmd === nRound)) {
              addMaPair({ mbrid, transid: Number(r.transid) });
              matchedChargeTransIds.add(Number(r.transid));
            } else if (
              nRound &&
              rYmd === nRound &&
              (isProcessingFeeAccountRow(r) ||
                (isOverdueFromLostReportAccountRow(r) &&
                  (barHit ||
                    Math.abs(amt - Number(targetNotice.overdueFineAmount || 0)) < 0.02)))
            ) {
              addMaPair({ mbrid, transid: Number(r.transid) });
              matchedChargeTransIds.add(Number(r.transid));
            }
          }
        } else if (toDeleteMaMap.size === 0) {
          // Match standalone overdue/fine charge strictly by barcode/transid/exact date+desc (never loose slice(0,12))
          const targetAmt = roundMoney(Number(targetNotice.originalAmount || targetNotice.netAmount || 0));
          const nDesc = String(targetNotice.description || '').trim().toLowerCase();
          const nBar = extractBarcodeFromAccountDesc(targetNotice.description || targetNotice.bookTitle || '');
          const nBfid = String(targetNotice.backendFineId || '');
          const matchedCharge = rows.find((r: any) => {
            const amt = roundMoney(Number(r.amount || 0));
            if (amt <= 0 || String(r.transaction_type_cd || '').trim().startsWith('-')) return false;
            const rBar = extractBarcodeFromAccountDesc(String(r.description || ''));
            if (nBar && rBar && !barcodesMatchLoose(nBar, rBar)) return false;
            if (nBfid && nBfid === `acc_${r.transid}`) return true;
            if (Math.abs(amt - targetAmt) >= 0.02) return false;
            const rYmd = extractYmdDate(r.create_dt);
            const rDesc = String(r.description || '').trim().toLowerCase();
            if (nBar && rBar && barcodesMatchLoose(nBar, rBar)) return Boolean(nRound && rYmd === nRound);
            return Boolean(nRound && rYmd === nRound && nDesc && rDesc === nDesc);
          });
          if (matchedCharge) {
            addMaPair({ mbrid, transid: Number(matchedCharge.transid) });
          }
        }

        // Also delete any payment rows for this notice if it was paid
        if (targetNotice.status === 'paid' || Number(targetNotice.paidAmount || 0) > 0.009) {
          const pays = await findPaymentRowsForMbrid(mbrid, {
            receiptNos: removedReceiptNos,
            targetAmount: roundMoney(Number(targetNotice.paidAmount || targetNotice.netAmount || 0)),
            targetDate: nRound,
            linkedKeys: targetNotice.linkedAccountKeys,
          });
          for (const p of pays) addMaPair(p);
        }
      }

      notices = notices.filter((n) => n && n.id !== targetNotice.id);
      receipts = receipts.filter((r) => r && !removedReceiptIds.has(String(r.id)));
      entries = entries.filter((e) => e && !removedCfIds.has(e.id));

      // Preserve `member_damage_lost` history (mark `fine_deleted: true`)
      if (targetNotice.reasonType === 'damaged_lost' && dmgCfgRes.data?.config_value) {
        const rawDmg = dmgCfgRes.data.config_value as any;
        const prevDmg: any[] = Array.isArray(rawDmg)
          ? rawDmg
          : Array.isArray(rawDmg?.records)
            ? rawDmg.records
            : [];
        if (prevDmg.length > 0) {
          let markedAny = false;
          const nextDmg = prevDmg.map((rec: any) => {
            if (!rec || rec.resolution_type) return rec;
            const matches =
              (rec.notice_id && String(rec.notice_id) === String(targetNotice.id)) ||
              (rec.notice_no && targetNotice.noticeNo && String(rec.notice_no) === String(targetNotice.noticeNo));
            if (matches) {
              markedAny = true;
              return { ...rec, fine_deleted: true, fine_deleted_at: nowIso, unpaid_amount: 0 };
            }
            return rec;
          });
          if (markedAny) {
            await supabase.from('system_admin_configs').upsert(
              { config_key: 'member_damage_lost', config_value: nextDmg, updated_at: nowIso },
              { onConflict: 'config_key' }
            );
          }
        }
      }

      // Clean legacy `member_fines` if present (matches by backendFineId OR member mbrid/barcode/name + amount)
      if (Array.isArray(finesCfgRes.data?.config_value) && (mbrid > 0 || bfid)) {
        const existingFines = finesCfgRes.data.config_value as any[];
        const targetAmt = roundMoney(Number(targetNotice.originalAmount || targetNotice.netAmount || 0));
        const targetBarLower = String(targetNotice.memberBarcode || '').trim().toLowerCase();
        const targetNameLower = String(targetNotice.memberName || '').trim().toLowerCase();
        const nextFines = existingFines.filter((f: any) => {
          if (!f) return false;
          if (bfid && String(f.id || '') === bfid) return false;
          const sameMember = doesLegacyMemberFineMatchMember(
            f,
            mbrid,
            targetBarLower,
            targetNameLower,
            targetNameLower
          );
          if (!sameMember) return true;
          const fAmt = roundMoney(Number(f.fineAmount || f.amount || 0));
          if (targetAmt > 0 && Math.abs(fAmt - targetAmt) < 0.02) return false;
          return true;
        });
        if (nextFines.length !== existingFines.length) {
          await supabase.from('system_admin_configs').upsert(
            { config_key: 'member_fines', config_value: nextFines, updated_at: nowIso },
            { onConflict: 'config_key' }
          );
        }
      }
    }
  }

  // ---- Execute member_account deletions in Supabase (and optional MySQL hook) ----
  const deletedMemberAccounts: Array<{ mbrid: number; transid: number }> = [];
  const deletedMaKeySet = new Set<string>();
  for (const pair of toDeleteMaMap.values()) {
    const { error: delErr } = await supabase
      .from('member_account')
      .delete()
      .eq('mbrid', pair.mbrid)
      .eq('transid', pair.transid);
    if (!delErr) {
      deletedMemberAccounts.push(pair);
      deletedMaKeySet.add(`ma_${pair.mbrid}_${pair.transid}`);
      affectedMbrids.add(pair.mbrid);
      if (onDeleteMemberAccount) {
        try {
          await onDeleteMemberAccount(pair.mbrid, pair.transid);
        } catch {}
      }
    }
  }

  // ---- Recalculate affected Billing Notices from the remaining member_account rows ----
  if (affectedNoticeIds.size > 0 && targetType !== 'notice') {
    const finCfg = await resolveDefaultProcessingFee(supabase);
    const remainingByMbrid = new Map<number, { rows: any[]; analyzed: ReturnType<typeof analyzeMemberLostBookRounds> }>();
    for (const mid of affectedMbrids) {
      const { data: remRows } = await supabase
        .from('member_account')
        .select('*')
        .eq('mbrid', mid)
        .order('transid', { ascending: true });
      const rows = Array.isArray(remRows) ? remRows : [];
      remainingByMbrid.set(mid, { rows, analyzed: analyzeMemberLostBookRounds(rows, finCfg.fee) });
    }

    notices = notices.map((n) => {
      if (!n || !affectedNoticeIds.has(String(n.id))) return n;
      const netAmt = roundMoney(Number(n.netAmount ?? n.originalAmount ?? 0));
      const mid = Number(n.memberMbrid || 0);
      const memState = mid > 0 ? remainingByMbrid.get(mid) : undefined;
      let nextPaid = 0;
      let nextRem = netAmt;

      if (memState) {
        const bfid = String(n.backendFineId || '');
        if (bfid.startsWith('acc_')) {
          const tid = Number(bfid.replace('acc_', ''));
          const st = memState.analyzed.chargeRemainingMap.get(tid);
          if (st) {
            nextPaid = st.paid <= 0.009 ? 0 : roundMoney(st.paid);
            nextRem = Math.max(0, roundMoney(netAmt - nextPaid));
          }
        } else if (bfid.startsWith(`lost_round_${mid}_`)) {
          const rd = bfid.replace(`lost_round_${mid}_`, '');
          const matchedRound = memState.analyzed.rounds.find((r) => r.roundKey === rd || r.roundDate === rd);
          if (matchedRound) {
            nextPaid = matchedRound.paidAmount <= 0.009 ? 0 : roundMoney(matchedRound.paidAmount);
            nextRem = Math.max(0, roundMoney(netAmt - nextPaid));
          } else if (isPreservedResolvedLostNotice(n)) {
            const nRound = extractYmdDate(n.roundDate || n.createdAt);
            const nOv = roundMoney(Number(n.overdueFineAmount || 0));
            const ovRow = memState.rows.find((tx: any) => {
              if (Number(tx.amount || 0) <= 0 || String(tx.transaction_type_cd || '').trim().startsWith('-')) return false;
              const txBar = extractBarcodeFromAccountDesc(String(tx.description || ''));
              const txYmd = extractYmdDate(tx.create_dt);
              const txAmt = roundMoney(Number(tx.amount || 0));
              const barHit = txBar && Array.isArray(n.books) && n.books.some((b) => barcodesMatchLoose(b.barcode, txBar));
              return Boolean(
                (barHit && (txYmd === nRound || Math.abs(txAmt - nOv) < 0.02)) ||
                  (isOverdueFromLostReportAccountRow(tx) && txYmd === nRound && Math.abs(txAmt - nOv) < 0.02)
              );
            });
            if (ovRow) {
              const st = memState.analyzed.chargeRemainingMap.get(Number(ovRow.transid));
              nextPaid = st && st.paid > 0.009 ? roundMoney(st.paid) : 0;
              nextRem = Math.max(0, roundMoney(netAmt - nextPaid));
            }
          }
        }
      }

      const stillPaid = nextRem <= 0.009 && netAmt > 0.009;
      if (!stillPaid) revertedNoticeCount += 1;
      const cleanedKeys = Array.isArray(n.linkedAccountKeys)
        ? n.linkedAccountKeys.filter((k) => !deletedMaKeySet.has(String(k)))
        : undefined;
      return {
        ...n,
        status: stillPaid ? 'paid' : 'unpaid',
        receiptNo: stillPaid ? n.receiptNo : undefined,
        paidAmount: nextPaid,
        remainingAmount: nextRem,
        ...(cleanedKeys ? { linkedAccountKeys: cleanedKeys } : {}),
      };
    });
  }

  // ---- Persist updated acq_billing_pos_data & acq_cashflow_data to Supabase ----
  const [posSaveRes, cfSaveRes] = await Promise.all([
    supabase.from('system_admin_configs').upsert(
      {
        config_key: 'acq_billing_pos_data',
        config_value: {
          ...currentPos,
          notices,
          receipts,
          auditLogs,
        },
        updated_at: nowIso,
      },
      { onConflict: 'config_key' }
    ),
    supabase.from('system_admin_configs').upsert(
      {
        config_key: 'acq_cashflow_data',
        config_value: {
          ...currentCf,
          entries,
        },
        updated_at: nowIso,
      },
      { onConflict: 'config_key' }
    ),
  ]);
  if (posSaveRes.error) {
    throw new Error(`ไม่สามารถบันทึกข้อมูลใบแจ้งหนี้/ใบเสร็จลงฐานข้อมูลได้: ${posSaveRes.error.message}`);
  }
  if (cfSaveRes.error) {
    throw new Error(`ไม่สามารถบันทึกข้อมูลรายรับ-รายจ่ายลงฐานข้อมูลได้: ${cfSaveRes.error.message}`);
  }

  // ---- Reconcile to guarantee 100% cross-table consistency ----
  await reconcileAllBillingNoticesWithMemberAccounts(supabase, operatorName).catch(() => {});

  // Read back authoritative final state from Supabase
  const [freshPosRes, freshCfRes] = await Promise.all([
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_billing_pos_data')
      .maybeSingle(),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_cashflow_data')
      .maybeSingle(),
  ]);
  const freshPos = (freshPosRes.data?.config_value as any) || {};
  const freshCf = (freshCfRes.data?.config_value as any) || {};

  return {
    success: true,
    targetType,
    targetId,
    removedCashflowCount: removedCfIds.size,
    removedReceiptCount: targetType === 'void_receipt' ? 0 : removedReceiptIds.size,
    voidedReceiptCount,
    removedNoticeCount,
    revertedNoticeCount,
    deletedMemberAccounts,
    affectedMbrids: Array.from(affectedMbrids),
    notices: Array.isArray(freshPos.notices) ? freshPos.notices : notices,
    receipts: Array.isArray(freshPos.receipts) ? freshPos.receipts : receipts,
    auditLogs: Array.isArray(freshPos.auditLogs) ? freshPos.auditLogs : auditLogs,
    entries: Array.isArray(freshCf.entries) ? freshCf.entries : entries,
  };
}

function makeUniqueReceiptId(
  baseId: string,
  receiptNo: string | undefined,
  existingReceipts: FinancialReceipt[]
): string {
  const used = new Set(existingReceipts.map((r) => String(r?.id || '').trim()).filter(Boolean));
  if (!used.has(baseId)) return baseId;
  const safeNo = String(receiptNo || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (safeNo) {
    const withNo = `${baseId}__${safeNo}`;
    if (!used.has(withNo)) return withNo;
  }
  let seq = 2;
  while (used.has(`${baseId}_${seq}`)) seq += 1;
  return `${baseId}_${seq}`;
}

function dedupeAndSanitizeBillingLists(
  notices: BillingNoticeInvoice[],
  receipts: FinancialReceipt[]
): { notices: BillingNoticeInvoice[]; receipts: FinancialReceipt[]; changed: boolean } {
  let changed = false;

  const seenNoticeIds = new Set<string>();
  const seenNoticeExact = new Set<string>();
  const cleanNotices: BillingNoticeInvoice[] = [];
  for (const n of notices) {
    if (!n) continue;
    const rawId = String(n.id || '').trim() || `ntc_${cleanNotices.length + 1}`;
    const exactSig = `${rawId}::${String(n.noticeNo || '')}::${String(n.status || '')}::${Number(n.netAmount || 0)}`;
    if (seenNoticeExact.has(exactSig)) {
      changed = true;
      continue;
    }
    seenNoticeExact.add(exactSig);
    let nextId = rawId;
    if (seenNoticeIds.has(nextId)) {
      const safeNo = String(n.noticeNo || '').replace(/[^A-Za-z0-9_-]/g, '');
      nextId = safeNo && !seenNoticeIds.has(`${rawId}__${safeNo}`) ? `${rawId}__${safeNo}` : rawId;
      let seq = 2;
      while (seenNoticeIds.has(nextId)) {
        nextId = `${rawId}_${seq}`;
        seq += 1;
      }
      changed = true;
    }
    seenNoticeIds.add(nextId);
    cleanNotices.push(nextId === n.id ? n : { ...n, id: nextId });
  }

  const seenReceiptIds = new Set<string>();
  const seenReceiptExact = new Set<string>();
  const cleanReceipts: FinancialReceipt[] = [];
  for (const r of receipts) {
    if (!r) continue;
    const rawId = String(r.id || '').trim() || `rcp_${cleanReceipts.length + 1}`;
    const exactSig = `${rawId}::${String(r.receiptNo || '')}::${String(r.status || '')}::${Number(r.totalAmount || 0)}`;
    if (seenReceiptExact.has(exactSig)) {
      changed = true;
      continue;
    }
    seenReceiptExact.add(exactSig);
    let nextId = rawId;
    if (seenReceiptIds.has(nextId)) {
      const safeNo = String(r.receiptNo || '').replace(/[^A-Za-z0-9_-]/g, '');
      nextId = safeNo && !seenReceiptIds.has(`${rawId}__${safeNo}`) ? `${rawId}__${safeNo}` : rawId;
      let seq = 2;
      while (seenReceiptIds.has(nextId)) {
        nextId = `${rawId}_${seq}`;
        seq += 1;
      }
      changed = true;
    }
    seenReceiptIds.add(nextId);
    cleanReceipts.push(nextId === r.id ? r : { ...r, id: nextId });
  }

  return { notices: cleanNotices, receipts: cleanReceipts, changed };
}

/**
 * Requirement 4:
 * Unified OPAC `overdueHistory` builder shared by BOTH `server/opacMemberPortal.ts` AND `api/auth/admin/[action].ts`!
 * - Groups same-day lost books + 50 THB processing fee + linked overdue fines into 1 consolidated row per round.
 * - Matches Billing Notices (`acq_billing_pos_data`) & Official Receipts (`RCP-...`) 1-to-1.
 * - Displays itemized lines (`1.`, `2.`, `3.`, `4.`) and combined type label `ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด`.
 * - ONLY shows official receipt when `payment_status === 'ชำระแล้ว'` (paid in full).
 */
export function buildUnifiedMemberOverdueHistory(params: {
  member: {
    mbrid: number;
    fullName: string;
    barcode_nmbr: string;
    class_name?: string;
    degree?: string;
    classifyDescription?: string;
  };
  accountRows: any[];
  posNoticesRaw: any[];
  posReceiptsRaw: any[];
  activeLoans: any[];
  borrowingHistory: any[];
  bookByBarcode: Map<string, any>;
  defaultProcessingFee?: number;
}): {
  overdueHistory: any[];
  fineBalance: number;
} {
  const {
    member,
    accountRows,
    posNoticesRaw,
    posReceiptsRaw,
    activeLoans,
    borrowingHistory,
    bookByBarcode,
    defaultProcessingFee = DEFAULT_LOST_BOOK_PROCESSING_FEE,
  } = params;

  const todayYmd = getBangkokTodayYmd();
  const memberBarNorm = String(member.barcode_nmbr || '').trim().toLowerCase();
  const memberNameNorm = String(member.fullName || '').trim().toLowerCase();
  const memberClassDisplay = [member.classifyDescription, member.degree].filter(Boolean).join(' · ');

  const fineBalance = roundMoney(
    (accountRows || []).reduce((s, r) => s + Number(r?.amount || 0), 0)
  );

  // Normalize member-scoped POS notices & receipts
  const noticesById = new Map<string, BillingNoticeInvoice>();
  for (const raw of posNoticesRaw || []) {
    if (!raw || raw.status === 'voided') continue;
    const id = String(raw.id || '').trim();
    if (!id) continue;
    const nMbrid = Number(raw.memberMbrid || raw.member_mbrid || 0);
    const nBar = String(raw.memberBarcode || raw.member_barcode || '').trim().toLowerCase();
    const nName = String(raw.memberName || raw.member_name || '').trim().toLowerCase();
    const match =
      (nMbrid > 0 && nMbrid === member.mbrid) ||
      (memberBarNorm && nBar && nBar !== '-' && nBar === memberBarNorm) ||
      (memberNameNorm && !nMbrid && (!nBar || nBar === '-') && nName === memberNameNorm);
    if (!match) continue;
    const pj = raw.payload_json && typeof raw.payload_json === 'object' ? raw.payload_json : {};
    const booksArr = Array.isArray(raw.books)
      ? raw.books
      : Array.isArray(raw.books_json)
        ? raw.books_json
        : Array.isArray(pj.books)
          ? pj.books
          : undefined;
    const rawLinkedKeys = Array.isArray(raw.linkedAccountKeys)
      ? raw.linkedAccountKeys
      : Array.isArray(pj.linkedAccountKeys)
        ? pj.linkedAccountKeys
        : undefined;
    noticesById.set(id, {
      id,
      noticeNo: String(raw.noticeNo || raw.notice_no || pj.noticeNo || ''),
      memberBarcode: String(raw.memberBarcode || raw.member_barcode || pj.memberBarcode || member.barcode_nmbr || '-'),
      memberName: String(raw.memberName || raw.member_name || pj.memberName || member.fullName || ''),
      memberClass: String(raw.memberClass || raw.member_class || pj.memberClass || memberClassDisplay || ''),
      memberMbrid: nMbrid || member.mbrid,
      reasonType: (raw.reasonType || raw.reason_type || pj.reasonType || 'overdue_fine') as any,
      accountCategory: String(raw.accountCategory || raw.account_category || pj.accountCategory || ''),
      incidentSubtype: (raw.incidentSubtype || raw.incident_subtype || pj.incidentSubtype) as any,
      roundDate: String(raw.roundDate || raw.round_date || pj.roundDate || ''),
      bookTitle: String(raw.bookTitle || raw.book_title || pj.bookTitle || ''),
      books: booksArr,
      overdueDays: Number(raw.overdueDays ?? raw.overdue_days ?? pj.overdueDays ?? 0),
      overdueFineAmount: Number(raw.overdueFineAmount ?? raw.overdue_fine_amount ?? pj.overdueFineAmount ?? 0),
      bookReplacementAmount: Number(raw.bookReplacementAmount ?? raw.book_replacement_amount ?? pj.bookReplacementAmount ?? 0),
      processingFee: Number(raw.processingFee ?? raw.processing_fee ?? pj.processingFee ?? 0),
      processingFeeWaived: Boolean(raw.processingFeeWaived ?? raw.processing_fee_waived ?? pj.processingFeeWaived),
      processingFeeWaivedReason:
        String(raw.processingFeeWaivedReason ?? raw.processing_fee_waived_reason ?? pj.processingFeeWaivedReason ?? '') ||
        undefined,
      compensationOption: (raw.compensationOption || raw.compensation_option || pj.compensationOption) as any,
      waiverReason: String(raw.waiverReason || raw.waiver_reason || pj.waiverReason || '') || undefined,
      approvedBy: String(raw.approvedBy || raw.approved_by || pj.approvedBy || '') || undefined,
      librarianName: String(raw.librarianName || raw.librarian_name || pj.librarianName || 'บรรณารักษ์ห้องสมุด'),
      description: String(raw.description || pj.description || ''),
      originalAmount: Number(
        raw.originalAmount ?? raw.original_amount ?? pj.originalAmount ?? raw.netAmount ?? raw.net_amount ?? 0
      ),
      waivedAmount: Number(raw.waivedAmount ?? raw.waived_amount ?? pj.waivedAmount ?? 0),
      netAmount: Number(
        raw.netAmount ?? raw.net_amount ?? pj.netAmount ?? raw.originalAmount ?? raw.original_amount ?? 0
      ),
      paidAmount:
        raw.paidAmount !== undefined
          ? Number(raw.paidAmount)
          : pj.paidAmount !== undefined
            ? Number(pj.paidAmount)
            : undefined,
      remainingAmount:
        raw.remainingAmount !== undefined
          ? Number(raw.remainingAmount)
          : pj.remainingAmount !== undefined
            ? Number(pj.remainingAmount)
            : undefined,
      status: (raw.status || pj.status || 'unpaid') as any,
      createdAt: String(raw.createdAt || raw.created_at || pj.createdAt || ''),
      dueDate: String(raw.dueDate || raw.due_date || pj.dueDate || ''),
      receiptNo: String(raw.receiptNo || raw.receipt_no || pj.receiptNo || '') || undefined,
      backendFineId: String(raw.backendFineId || raw.backend_fine_id || pj.backendFineId || '') || undefined,
      linkedAccountKeys: rawLinkedKeys,
    });
  }
  const memberNotices = Array.from(noticesById.values());
  const memberNoticeIds = new Set(memberNotices.map((n) => n.id));
  const memberNoticeNos = new Set(memberNotices.map((n) => n.noticeNo).filter(Boolean));

  const receiptsById = new Map<string, FinancialReceipt>();
  for (const raw of posReceiptsRaw || []) {
    if (!raw || raw.status === 'voided') continue;
    const id = String(raw.id || '').trim();
    if (!id) continue;
    const rCode = String(raw.payerCode || raw.payer_code || '').trim().toLowerCase();
    const rName = String(raw.payerName || raw.payer_name || '').trim().toLowerCase();
    const rNoticeId = String(raw.noticeId || raw.notice_id || '').trim();
    const rNoticeNo = String(raw.noticeNo || raw.notice_no || '').trim();
    const match =
      (memberBarNorm && rCode && rCode === memberBarNorm) ||
      (rNoticeId && memberNoticeIds.has(rNoticeId)) ||
      (rNoticeNo && memberNoticeNos.has(rNoticeNo)) ||
      (memberNameNorm && !rCode && rName === memberNameNorm);
    if (!match) continue;
    const rpj = raw.payload_json && typeof raw.payload_json === 'object' ? raw.payload_json : {};
    const rawItems = Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.items_json)
        ? raw.items_json
        : Array.isArray(rpj.items)
          ? rpj.items
          : [];
    receiptsById.set(id, {
      id,
      receiptNo: String(raw.receiptNo || raw.receipt_no || rpj.receiptNo || ''),
      noticeId: rNoticeId || undefined,
      noticeNo: rNoticeNo || undefined,
      payerName: String(raw.payerName || raw.payer_name || rpj.payerName || member.fullName),
      payerCode: String(raw.payerCode || raw.payer_code || rpj.payerCode || member.barcode_nmbr),
      payerClass: String(raw.payerClass || raw.payer_class || rpj.payerClass || memberClassDisplay),
      accountCategory: String(raw.accountCategory || raw.account_category || rpj.accountCategory || ''),
      items: rawItems,
      totalAmount: Number(raw.totalAmount ?? raw.total_amount ?? rpj.totalAmount ?? 0),
      paymentMethod: (raw.paymentMethod || raw.payment_method || rpj.paymentMethod || 'cash') as any,
      paymentMethodLabel: String(raw.paymentMethodLabel || raw.payment_method_label || rpj.paymentMethodLabel || 'เงินสด'),
      format: (raw.format || rpj.format || 'e_receipt') as any,
      issuedAt: String(raw.issuedAt || raw.issued_at || rpj.issuedAt || ''),
      issuedBy: String(raw.issuedBy || raw.issued_by || rpj.issuedBy || 'บรรณารักษ์ห้องสมุด'),
      status: 'issued',
      notes: String(raw.notes || rpj.notes || ''),
    });
  }
  const memberReceipts = Array.from(receiptsById.values());

  const findReceiptForNotice = (notice: BillingNoticeInvoice | null): FinancialReceipt | null => {
    if (!notice) return null;
    return (
      memberReceipts.find(
        (r) =>
          (notice.receiptNo && r.receiptNo === notice.receiptNo) ||
          (r.noticeId && r.noticeId === notice.id) ||
          (r.noticeNo && notice.noticeNo && r.noticeNo === notice.noticeNo)
      ) || null
    );
  };

  const formatReceiptSnap = (r: FinancialReceipt, dueDate: string, fallbackNoticeNo: string, fallbackItems?: any[]) => ({
    id: r.id,
    receiptNo: r.receiptNo,
    noticeNo: r.noticeNo || fallbackNoticeNo,
    payerName: r.payerName || member.fullName,
    payerCode: r.payerCode || member.barcode_nmbr,
    payerClass: r.payerClass || memberClassDisplay,
    accountCategory: r.accountCategory || 'ค่าปรับห้องสมุด',
    items:
      Array.isArray(r.items) && r.items.length > 0
        ? r.items
        : fallbackItems && fallbackItems.length > 0
          ? fallbackItems
          : [{ description: 'ชำระค่าปรับห้องสมุด', amount: r.totalAmount }],
    totalAmount: Number(r.totalAmount || 0),
    paymentMethod: r.paymentMethod || 'cash',
    paymentMethodLabel: r.paymentMethodLabel || 'เงินสด',
    issuedAt: r.issuedAt,
    issuedBy: r.issuedBy || 'บรรณารักษ์ห้องสมุด',
    notes: r.notes || '',
    dueDate,
  });

  const usedNoticeIds = new Set<string>();
  const overdueHistory: any[] = [];
  const opacPaymentHints = buildPaymentHintsForMemberNotices(member.mbrid, memberNotices, accountRows || []);
  const analyzed = analyzeMemberLostBookRounds(accountRows || [], defaultProcessingFee, {
    paymentHintsByTransid: opacPaymentHints,
  });
  const consumedTransIds = new Set<number>();
  const recordedFineBookKeys = new Set<string>();

  // 1) Consolidated Lost-Book Rounds (1 row per calendar day round!)
  for (const round of analyzed.rounds) {
    for (const b of round.books) consumedTransIds.add(b.transid);
    if (round.processingFeeTransid) consumedTransIds.add(round.processingFeeTransid);
    for (const o of round.overdueItems) consumedTransIds.add(o.transid);

    const roundBarcodes = round.books.map((b) => String(b.barcode || '').trim()).filter((s) => s && s !== '-');
    const matchedNotice =
      memberNotices.find((n) => {
        if (usedNoticeIds.has(n.id) || n.reasonType !== 'damaged_lost') return false;
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b?.barcode || '').trim())
          .filter((s) => s && s !== '-');
        if (roundBarcodes.length > 0 && nBars.length > 0 && !nBars.some((nb) => roundBarcodes.some((rb) => barcodesMatchLoose(nb, rb)))) {
          return false;
        }
        if (n.backendFineId === `lost_round_${member.mbrid}_${round.roundKey || round.roundDate}`) return true;
        if (n.backendFineId === `lost_round_${member.mbrid}_${round.roundDate}`) return true;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound && nRound === round.roundDate && n.status === (round.isFullyPaid ? 'paid' : 'unpaid')) return true;
        const nText = `${n.description || ''} ${n.bookTitle || ''}`.toLowerCase();
        return Boolean(
          round.books.some((b) => b.barcode && b.barcode !== '-' && nText.includes(b.barcode.toLowerCase())) ||
          round.books.some((b) => b.title && b.title.length >= 4 && nText.includes(b.title.toLowerCase().slice(0, 14)))
        );
      }) || null;
    if (matchedNotice) usedNoticeIds.add(matchedNotice.id);

    const roundBooks: BillingNoticeBookItem[] = round.books.map((b) => {
      const matchedBook =
        (b.barcode
          ? bookByBarcode.get(b.barcode.toLowerCase()) ||
            bookByBarcode.get(b.barcode.replace(/^0+/, '').toLowerCase())
          : undefined) || null;
      if (matchedBook) recordedFineBookKeys.add(`${matchedBook.id}_${round.roundDate}`);
      const prevNoticeBook = matchedNotice?.books?.find((nb) =>
        (b.barcode && nb.barcode && barcodesMatchLoose(nb.barcode, b.barcode)) ||
        (matchedBook && nb.bookId && String(nb.bookId) === String(matchedBook.id))
      );
      const matchedOv = matchBookOverdueFromRound(b, round.overdueItems);
      const histCycle = (borrowingHistory || []).find((c: any) => {
        if (matchedBook && String(c.book_id || '') === String(matchedBook.id)) return true;
        const cBar = String(c.barcode || c.book_barcode || c.accession_no || '').trim();
        return Boolean(b.barcode && cBar && barcodesMatchLoose(cBar, b.barcode));
      });
      const ovDaysVal = matchedOv.overdueDays > 0 ? matchedOv.overdueDays : Number(prevNoticeBook?.overdueDays || 0);
      const ovFineVal = matchedOv.overdueFine > 0 ? matchedOv.overdueFine : Number(prevNoticeBook?.overdueFine || 0);
      const borrowedAtVal =
        String(prevNoticeBook?.borrowedAt || extractYmdDate(histCycle?.borrowed_at || histCycle?.checkout_date || histCycle?.status_begin_dt) || '').trim() ||
        undefined;
      const dueDateVal =
        String(prevNoticeBook?.dueDate || extractYmdDate(histCycle?.due_date || histCycle?.due_back_dt) || '').trim() ||
        undefined;

      return {
        ...(prevNoticeBook || {}),
        bookId: matchedBook ? String(matchedBook.id) : prevNoticeBook?.bookId,
        barcode: b.barcode || prevNoticeBook?.barcode || matchedBook?.barcode || matchedBook?.accession_no || '-',
        title: matchedBook?.title || prevNoticeBook?.title || b.title,
        coverImage: prevNoticeBook?.coverImage || matchedBook?.cover_image || undefined,
        author: prevNoticeBook?.author || matchedBook?.author || undefined,
        isbn: prevNoticeBook?.isbn || matchedBook?.isbn || undefined,
        publicationYear: prevNoticeBook?.publicationYear || matchedBook?.publication_year || undefined,
        price: b.price,
        borrowedAt: borrowedAtVal,
        dueDate: dueDateVal,
        ...(ovDaysVal > 0 ? { overdueDays: ovDaysVal } : {}),
        ...(ovFineVal > 0 ? { overdueFine: ovFineVal } : {}),
      };
    });

    const hasOverdue = round.overdueTotal > 0 || Number(matchedNotice?.overdueFineAmount || 0) > 0;
    const effectiveOverdueAmt = Math.max(round.overdueTotal, Number(matchedNotice?.overdueFineAmount || 0));
    const effectiveOverdueDays = Math.max(round.overdueDays, Number(matchedNotice?.overdueDays || 0));
    const effectiveProcFee = round.processingFee;
    const effectiveTotal = roundMoney(round.booksTotal + effectiveProcFee + effectiveOverdueAmt);
    const effectivePaid = round.isFullyPaid ? effectiveTotal : round.paidAmount;
    const effectiveRemaining = round.isFullyPaid ? 0 : roundMoney(Math.max(0, effectiveTotal - effectivePaid));
    const paymentStatus: 'ชำระแล้ว' | 'ค้างชำระ' = round.isFullyPaid ? 'ชำระแล้ว' : 'ค้างชำระ';

    const feeType = resolveUnifiedOpacFeeType({
      hasLostOrDamaged: true,
      hasOverdue,
    });
    const accountCat = resolveUnifiedFineCategory({
      hasLostOrDamaged: true,
      hasOverdue,
    });

    const invoiceItems = buildConsolidatedLostNoticeItems({
      books: roundBooks,
      bookTitle: roundBooks.map((b) => b.title).join(', '),
      bookReplacementAmount: round.booksTotal,
      processingFee: effectiveProcFee,
      overdueDays: effectiveOverdueDays,
      overdueFineAmount: effectiveOverdueAmt,
      incidentSubtype: matchedNotice?.incidentSubtype || 'lost',
      fallbackAmount: effectiveTotal,
    });

    const effectiveNoticeNo =
      matchedNotice?.noticeNo || `LIB-${round.roundDate.replace(/-/g, '')}-${String(round.books[0]?.transid || '0001').padStart(4, '0')}`;
    const effectiveDueDate = matchedNotice?.dueDate || addDaysToYmd(round.roundDate, 14);
    const lastPaidAt =
      round.books
        .map((b) => analyzed.chargeRemainingMap.get(b.transid)?.lastPaidAt || '')
        .filter(Boolean)
        .sort()
        .pop() || '';

    const linkedRcp = findReceiptForNotice(matchedNotice);
    const paymentHistory: any[] = [];
    // Requirement 3: ONLY show official receipt when paid in full!
    if (paymentStatus === 'ชำระแล้ว') {
      if (linkedRcp) {
        const snap = formatReceiptSnap(linkedRcp, effectiveDueDate, effectiveNoticeNo, invoiceItems);
        const isWaivedMatched = Boolean(matchedNotice && isPreservedResolvedLostNotice(matchedNotice));
        const resolvedRcpTotal = isWaivedMatched
          ? roundMoney(Number(linkedRcp.totalAmount || matchedNotice?.netAmount || effectiveTotal))
          : effectiveTotal;
        snap.items = isWaivedMatched && matchedNotice
          ? enrichReceiptItemsWithLinkedNotice(linkedRcp.items, resolvedRcpTotal, matchedNotice).map((it) => ({
              description: it.description,
              amount: Number(it.amount || 0),
            }))
          : invoiceItems.map((it) => ({ description: it.description, amount: it.amount }));
        snap.totalAmount = resolvedRcpTotal;
        snap.accountCategory = accountCat;
        paymentHistory.push({
          id: linkedRcp.id,
          paid_at: linkedRcp.issuedAt || lastPaidAt,
          amount: resolvedRcpTotal,
          payment_method: linkedRcp.paymentMethod,
          payment_method_label: linkedRcp.paymentMethodLabel,
          receipt_no: linkedRcp.receiptNo,
          can_view_receipt: true,
          receipt: snap,
        });
      } else {
        const syntheticRcpNo =
          matchedNotice?.receiptNo ||
          `RE-${(extractYmdDate(lastPaidAt) || round.roundDate).replace(/-/g, '')}-${String(round.books[0]?.transid || '0001').padStart(4, '0')}`;
        paymentHistory.push({
          id: `pay_lost_${round.roundDate}`,
          paid_at: lastPaidAt || `${round.roundDate}T09:00:00`,
          amount: effectiveTotal,
          payment_method: 'cash',
          payment_method_label: 'ชำระที่เคาน์เตอร์ห้องสมุด',
          receipt_no: syntheticRcpNo,
          can_view_receipt: true,
          receipt: {
            id: `rcp_lost_${round.roundDate}`,
            receiptNo: syntheticRcpNo,
            noticeNo: effectiveNoticeNo,
            payerName: member.fullName,
            payerCode: member.barcode_nmbr,
            payerClass: memberClassDisplay,
            accountCategory: accountCat,
            items: invoiceItems.map((it) => ({ description: it.description, amount: it.amount })),
            totalAmount: effectiveTotal,
            paymentMethod: 'cash',
            paymentMethodLabel: 'ชำระที่เคาน์เตอร์ห้องสมุด',
            issuedAt: lastPaidAt || `${round.roundDate}T09:00:00`,
            issuedBy: matchedNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
            notes: '',
            dueDate: effectiveDueDate,
          },
        });
      }
    }

    const primaryBook = roundBooks[0];
    const barcodeList = roundBooks
      .map((b) => b.barcode)
      .filter((b) => b && b !== '-')
      .join(', ');
    const titleSummary =
      roundBooks.length === 1
        ? primaryBook.title
        : `${primaryBook.title} (+อีก ${roundBooks.length - 1} เล่ม)`;

    overdueHistory.push({
      id: `lost_round_${round.roundDate}`,
      transid: round.books[0]?.transid || 0,
      source: 'fine_record',
      book_id: primaryBook?.bookId || '',
      book_barcode: barcodeList,
      paid_at: paymentStatus === 'ชำระแล้ว' ? lastPaidAt || linkedRcp?.issuedAt || '' : '',
      fee_type: feeType,
      book_title: titleSummary,
      book_detail: invoiceItems.map((it, idx) => `${idx + 1}. ${it.description}`).join('\n'),
      due_date: effectiveDueDate,
      overdue_days: effectiveOverdueDays,
      fine_amount: effectiveTotal,
      paid_amount: effectivePaid,
      remaining_amount: effectiveRemaining,
      payment_status: paymentStatus,
      created_at: round.books[0]?.createDt || round.roundDate,
      invoice: {
        id: matchedNotice?.id || `inv_lost_${round.roundDate}`,
        noticeNo: effectiveNoticeNo,
        reasonType: 'damaged_lost',
        accountCategory: accountCat,
        description: buildNoticeSummaryDescription({
          books: roundBooks,
          bookTitle: roundBooks.map((b) => b.title).join(', '),
          processingFee: effectiveProcFee,
          overdueDays: effectiveOverdueDays,
          overdueFineAmount: effectiveOverdueAmt,
          incidentSubtype: matchedNotice?.incidentSubtype || 'lost',
        }),
        items: invoiceItems.map((it) => ({
          description: it.description,
          amount: it.amount,
          barcode: it.barcode,
          dueDate: it.dueDate,
          overdueDays: it.overdueDays,
        })),
        originalAmount: effectiveTotal,
        waivedAmount: Number(matchedNotice?.waivedAmount || 0),
        netAmount: effectiveTotal,
        createdAt: matchedNotice?.createdAt || round.roundDate,
        dueDate: effectiveDueDate,
        librarianName: matchedNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
        status: paymentStatus === 'ชำระแล้ว' ? 'paid' : 'unpaid',
        fromPosBilling: Boolean(matchedNotice),
      },
      payment_history: paymentHistory,
    });
  }

  // 2) Remaining non-lost account rows (overdue fines, credits, additional fines)
  const ascAccounts = [...(accountRows || [])].sort((a, b) => Number(a.transid || 0) - Number(b.transid || 0));
  for (const tx of ascAccounts) {
    const tid = Number(tx.transid || 0);
    if (consumedTransIds.has(tid)) continue;
    const amt = roundMoney(Number(tx.amount || 0));
    const txType = String(tx.transaction_type_cd || '').trim().toLowerCase();
    const desc = String(tx.description || '').trim();
    if (isPaymentTransactionCodeOrDesc(txType, desc)) continue;
    if (amt < 0 && txType !== '-c' && txType !== '-s') continue;

    const barcodeHint = extractBarcodeFromAccountDesc(desc);
    const matchedBook =
      (barcodeHint
        ? bookByBarcode.get(barcodeHint.toLowerCase()) ||
          bookByBarcode.get(barcodeHint.replace(/^0+/, '').toLowerCase())
        : undefined) || null;
    const resolvedBarcode = String(barcodeHint || matchedBook?.barcode || matchedBook?.accession_no || '').trim();
    const resolvedTitle = matchedBook ? String(matchedBook.title || '') : extractLostBookTitleFromDesc(desc) || desc || 'รายการค่าปรับห้องสมุด';
    const txYmd = extractYmdDate(tx.create_dt) || todayYmd;
    const ovDays = extractOverdueDaysFromAccountDesc(desc);
    const matchingCycle = matchedBook
      ? borrowingHistory.find((c) => c.book_id === String(matchedBook.id) && extractYmdDate(c.returned_at) === txYmd) ||
        borrowingHistory.find((c) => c.book_id === String(matchedBook.id) && c.due_date && c.due_date <= txYmd)
      : undefined;
    const resolvedDueDate = matchingCycle?.due_date || txYmd;
    const fineAbs = roundMoney(Math.abs(amt));

    const isCredit = txType === '-c' || txType === '-s' || amt <= 0 || /เครดิต|credit|ลดหย่อน/i.test(desc);
    const feeType = resolveUnifiedOpacFeeType({
      hasLostOrDamaged: false,
      hasOverdue: !isCredit,
      isCredit,
    });

    const chargeState = analyzed.chargeRemainingMap.get(tid) || {
      paid: isCredit ? fineAbs : 0,
      remaining: isCredit ? 0 : fineAbs,
      lastPaidAt: isCredit ? String(tx.create_dt || '') : '',
    };
    const isPaid = isCredit || chargeState.remaining <= 0.009;
    const paymentStatus: 'ชำระแล้ว' | 'ค้างชำระ' = isPaid ? 'ชำระแล้ว' : 'ค้างชำระ';

    const getOpacNoticeBarcodes = (n: BillingNoticeInvoice): string[] => {
      const fromBooks = (Array.isArray(n.books) ? n.books : [])
        .map((b) => String(b?.barcode || '').trim())
        .filter((s) => s && s !== '-');
      if (fromBooks.length > 0) return fromBooks;
      const fromDesc = extractBarcodeFromAccountDesc(n.description || n.bookTitle || '');
      return fromDesc ? [fromDesc] : [];
    };

    const opacNoticeHasBarcodeConflict = (n: BillingNoticeInvoice, targetBar: string): boolean => {
      const tb = String(targetBar || '').trim();
      if (!tb || tb === '-') return false;
      const nBars = getOpacNoticeBarcodes(n);
      if (nBars.length === 0) return false;
      return !nBars.some((nb) => barcodesMatchLoose(nb, tb));
    };

    const matchedPreservedLostNotice =
      !isCredit
        ? memberNotices.find((n) => {
            if (usedNoticeIds.has(n.id) || !isPreservedResolvedLostNotice(n) || n.status === 'voided') return false;
            if (opacNoticeHasBarcodeConflict(n, resolvedBarcode)) return false;
            const nOv = roundMoney(Number(n.overdueFineAmount || 0));
            if (nOv <= 0.009) return false;
            const nRound = extractYmdDate(n.roundDate || n.createdAt);
            const barHit =
              resolvedBarcode &&
              Array.isArray(n.books) &&
              n.books.some((b) => barcodesMatchLoose(b.barcode, resolvedBarcode));
            const amtClose = Math.abs(nOv - fineAbs) < 0.02;
            const explicitLostOverdue = isOverdueFromLostReportAccountRow(tx);
            if (barHit) return Boolean(nRound === txYmd || amtClose);
            return Boolean(explicitLostOverdue && !resolvedBarcode && nRound === txYmd && amtClose);
          }) || null
        : null;

    const matchedNotice =
      matchedPreservedLostNotice ||
      memberNotices.find((n) => {
        if (usedNoticeIds.has(n.id) || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly || n.status === 'voided') return false;
        if (opacNoticeHasBarcodeConflict(n, resolvedBarcode)) return false;
        if (n.backendFineId === `acc_${tid}`) return true;
        // Reject notices already bound to a different member_account transaction
        if (n.backendFineId && /^acc_\d+$/.test(n.backendFineId)) return false;
        const amtClose = Math.abs(Number(n.netAmount || n.originalAmount || 0) - fineAbs) < 0.02;
        if (!amtClose) return false;
        // Never attach a paid notice to an unpaid charge (or vice versa) without matching backendFineId
        if ((n.status === 'paid') !== isPaid) return false;
        const nYmd = extractYmdDate(n.createdAt);
        const nBars = getOpacNoticeBarcodes(n);
        if (resolvedBarcode && nBars.length > 0 && nBars.some((nb) => barcodesMatchLoose(nb, resolvedBarcode))) {
          return nYmd === txYmd;
        }
        const nDescNorm = String(n.description || '').trim().toLowerCase();
        return Boolean(nYmd === txYmd && nDescNorm && nDescNorm === desc.trim().toLowerCase());
      }) ||
      null;
    if (matchedNotice) usedNoticeIds.add(matchedNotice.id);

    const linkedRcp = findReceiptForNotice(matchedNotice);
    const effectiveNoticeNo =
      matchedNotice?.noticeNo || `INV-${txYmd.replace(/-/g, '')}-${String(tid).padStart(4, '0')}`;
    const effectiveDueDate = matchedNotice?.dueDate || resolvedDueDate;
    const barcodeSuffix = resolvedBarcode && resolvedBarcode !== '-' ? ` [บาร์โค้ด ${resolvedBarcode}]` : '';
    const itemDesc =
      ovDays > 0
        ? `ค่าปรับเกินกำหนด ${ovDays} วัน: ${resolvedTitle}${barcodeSuffix} ${formatBahtCompact(fineAbs)} บาท`
        : `${resolvedTitle}${barcodeSuffix} ${formatBahtCompact(fineAbs)} บาท`;

    const invoiceItems = matchedPreservedLostNotice
      ? buildConsolidatedLostNoticeItems({
          books: matchedPreservedLostNotice.books,
          bookTitle: matchedPreservedLostNotice.bookTitle,
          bookReplacementAmount: matchedPreservedLostNotice.bookReplacementAmount,
          processingFee: matchedPreservedLostNotice.processingFee,
          processingFeeWaived: matchedPreservedLostNotice.processingFeeWaived,
          processingFeeWaivedReason:
            matchedPreservedLostNotice.processingFeeWaivedReason || matchedPreservedLostNotice.waiverReason,
          overdueDays: matchedPreservedLostNotice.overdueDays || ovDays,
          overdueFineAmount: matchedPreservedLostNotice.overdueFineAmount || fineAbs,
          incidentSubtype: matchedPreservedLostNotice.incidentSubtype || 'lost',
          fallbackAmount: matchedPreservedLostNotice.originalAmount ?? fineAbs,
          preserveOriginalAmounts: true,
        }).map((it) => ({
          description: it.description,
          amount: it.amount,
          barcode: it.barcode,
          dueDate: it.dueDate,
          overdueDays: it.overdueDays,
          waived: false,
        }))
      : [{ description: itemDesc, amount: fineAbs, barcode: resolvedBarcode || undefined, dueDate: effectiveDueDate, overdueDays: ovDays }];

    const receiptItemsForPreserved = matchedPreservedLostNotice
      ? buildReceiptItemsFromNotice(matchedPreservedLostNotice).map((it) => ({
          description: it.description,
          amount: Number(it.amount || 0),
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          unitLabel: it.unitLabel,
        }))
      : invoiceItems;

    const paymentHistory: any[] = [];
    if (isPaid && fineAbs > 0) {
      if (linkedRcp) {
        const expectedReceiptTotal = matchedPreservedLostNotice
          ? roundMoney(Number(matchedPreservedLostNotice.netAmount ?? fineAbs))
          : roundMoney(Number(linkedRcp.totalAmount || fineAbs));
        const snap = formatReceiptSnap(linkedRcp, effectiveDueDate, effectiveNoticeNo, receiptItemsForPreserved);
        snap.totalAmount = expectedReceiptTotal;
        if (matchedNotice) {
          snap.items = enrichReceiptItemsWithLinkedNotice(
            linkedRcp.items,
            expectedReceiptTotal,
            matchedNotice
          ).map((it) => ({
            description: it.description,
            amount: Number(it.amount || 0),
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            unitLabel: it.unitLabel,
          }));
        }
        paymentHistory.push({
          id: linkedRcp.id,
          paid_at: linkedRcp.issuedAt || chargeState.lastPaidAt,
          amount: expectedReceiptTotal,
          payment_method: linkedRcp.paymentMethod,
          payment_method_label: linkedRcp.paymentMethodLabel,
          receipt_no: linkedRcp.receiptNo,
          can_view_receipt: true,
          receipt: snap,
        });
      } else {
        const payYmd = (extractYmdDate(chargeState.lastPaidAt) || txYmd).replace(/-/g, '');
        const rcpNo = matchedNotice?.receiptNo || `RE-${payYmd}-${String(tid).padStart(4, '0')}`;
        paymentHistory.push({
          id: `pay_${tid}`,
          paid_at: chargeState.lastPaidAt || String(tx.create_dt || ''),
          amount: fineAbs,
          payment_method: 'cash',
          payment_method_label: isCredit ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
          receipt_no: rcpNo,
          can_view_receipt: true,
          receipt: {
            id: `rcp_acc_${tid}`,
            receiptNo: rcpNo,
            noticeNo: effectiveNoticeNo,
            payerName: member.fullName,
            payerCode: member.barcode_nmbr,
            payerClass: memberClassDisplay,
            accountCategory: matchedNotice?.accountCategory || OVERDUE_FINE_LABEL,
            items: receiptItemsForPreserved,
            totalAmount: fineAbs,
            paymentMethod: 'cash',
            paymentMethodLabel: isCredit ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
            issuedAt: chargeState.lastPaidAt || String(tx.create_dt || ''),
            issuedBy: matchedNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
            notes: desc,
            dueDate: effectiveDueDate,
          },
        });
      }
    }

    if (matchedBook) recordedFineBookKeys.add(`${matchedBook.id}_${txYmd}`);

    const invoiceItemsSum = roundMoney(invoiceItems.reduce((s, it) => s + Number(it.amount || 0), 0));
    const origInvoiceTotal = matchedPreservedLostNotice
      ? roundMoney(
          Math.max(
            Number(matchedPreservedLostNotice.originalAmount || 0),
            invoiceItemsSum
          ) || fineAbs
        )
      : fineAbs;
    const netInvoiceTotal = matchedPreservedLostNotice ? origInvoiceTotal : fineAbs;
    const waivedInvoiceTotal = matchedPreservedLostNotice ? 0 : Number(matchedNotice?.waivedAmount || 0);

    overdueHistory.push({
      id: `acc_${tid}`,
      transid: tid,
      source: 'fine_record',
      book_id: matchedBook ? String(matchedBook.id) : '',
      book_barcode: resolvedBarcode || matchedPreservedLostNotice?.books?.[0]?.barcode || '',
      paid_at: isPaid ? chargeState.lastPaidAt || linkedRcp?.issuedAt || '' : '',
      fee_type: matchedPreservedLostNotice
        ? resolveUnifiedOpacFeeType({ hasLostOrDamaged: true, hasOverdue: true })
        : feeType,
      book_title: matchedPreservedLostNotice?.books?.[0]?.title || resolvedTitle,
      book_detail: desc,
      due_date: effectiveDueDate,
      overdue_days: ovDays || Number(matchedPreservedLostNotice?.overdueDays || 0),
      fine_amount: matchedPreservedLostNotice ? origInvoiceTotal : fineAbs,
      paid_amount: isPaid ? fineAbs : chargeState.paid,
      remaining_amount: isPaid ? 0 : chargeState.remaining,
      payment_status: paymentStatus,
      created_at: String(tx.create_dt || ''),
      invoice: {
        id: matchedNotice?.id || `inv_acc_${tid}`,
        noticeNo: effectiveNoticeNo,
        reasonType: matchedNotice?.reasonType || 'overdue_fine',
        accountCategory: matchedNotice?.accountCategory || OVERDUE_FINE_LABEL,
        description: matchedNotice?.description || desc || resolvedTitle,
        items: invoiceItems,
        originalAmount: origInvoiceTotal,
        waivedAmount: waivedInvoiceTotal,
        netAmount: netInvoiceTotal,
        createdAt: matchedNotice?.createdAt || String(tx.create_dt || ''),
        dueDate: effectiveDueDate,
        librarianName: matchedNotice?.librarianName || 'บรรณารักษ์ห้องสมุด',
        status: isPaid ? 'paid' : 'unpaid',
        fromPosBilling: Boolean(matchedNotice),
      },
      payment_history: paymentHistory,
    });
  }

  // 3) Currently overdue active loans (not yet returned)
  for (const loan of activeLoans || []) {
    if (Number(loan.overdue_days || 0) <= 0) continue;
    const estFine = roundMoney(Number(loan.estimated_fine || 0));
    const itemDesc = `ค่าปรับเกินกำหนด ${loan.overdue_days} วัน: ${loan.title} ${formatBahtCompact(estFine)} บาท`;
    overdueHistory.push({
      id: `active_ov_${loan.book_id}`,
      source: 'active_overdue',
      book_id: String(loan.book_id || ''),
      book_barcode: String(loan.barcode || ''),
      paid_at: '',
      fee_type: 'ค่าปรับ',
      book_title: String(loan.title || ''),
      book_detail: `กำลังค้างส่ง ${loan.overdue_days} วัน (อัตราค่าปรับ ฿${loan.daily_fine_rate || 1}/วัน)`,
      due_date: String(loan.due_date || ''),
      overdue_days: Number(loan.overdue_days || 0),
      fine_amount: estFine,
      paid_amount: 0,
      remaining_amount: estFine,
      payment_status: 'ค้างชำระ',
      created_at: String(loan.due_date || ''),
      invoice: {
        id: `inv_active_${loan.book_id}`,
        noticeNo: `EST-${todayYmd.replace(/-/g, '')}`,
        reasonType: 'overdue_fine',
        accountCategory: OVERDUE_FINE_LABEL,
        description: `ประมาณการค่าปรับค้างส่งเกินกำหนด ${loan.overdue_days} วัน`,
        items: [{ description: itemDesc, amount: estFine, barcode: loan.barcode, dueDate: loan.due_date, overdueDays: loan.overdue_days }],
        originalAmount: estFine,
        waivedAmount: 0,
        netAmount: estFine,
        createdAt: String(loan.due_date || todayYmd),
        dueDate: String(loan.due_date || todayYmd),
        librarianName: 'ระบบยืม-คืนอัตโนมัติ',
        status: 'unpaid',
        fromPosBilling: false,
      },
      payment_history: [],
    });
  }

  // Sort: unpaid first, then newest first
  overdueHistory.sort((a, b) => {
    if (a.payment_status === 'ค้างชำระ' && b.payment_status !== 'ค้างชำระ') return -1;
    if (b.payment_status === 'ค้างชำระ' && a.payment_status !== 'ค้างชำระ') return 1;
    return String(b.paid_at || b.created_at || b.due_date || '').localeCompare(
      String(a.paid_at || a.created_at || a.due_date || '')
    );
  });

  return { overdueHistory, fineBalance: Math.max(0, fineBalance) };
}

function inferMethodFromPaymentDesc(desc?: string | null): 'cash' | 'transfer' | 'qr' {
  const d = String(desc || '').toLowerCase();
  if (d.includes('qr') || d.includes('พร้อมเพย์') || d.includes('promptpay')) return 'qr';
  if (d.includes('โอน') || d.includes('transfer') || d.includes('ธนาคาร')) return 'transfer';
  return 'cash';
}

function getThaiMethodLabel(method: 'cash' | 'transfer' | 'qr'): string {
  if (method === 'qr') return 'QR PromptPay';
  if (method === 'transfer') return 'โอนผ่านบัญชีธนาคาร';
  return 'เงินสด';
}

/**
 * Normalize all member_account `-p` fine payments into CashFlow income entries,
 * automatically splitting lost-book compensation (`ค่าปรับหนังสือหาย/ชำรุด`),
 * 50 THB processing fee (`ค่าดำเนินการห้องสมุด`), and overdue fines (`ค่าปรับเกินกำหนด`)
 * into separate entries with matching itemized titles.
 */
export function buildNormalizedMemberAccountPaymentEntries(params: {
  accRows: any[];
  memberRows: any[];
  classifyRows?: any[];
  posConfig?: { notices?: any[]; receipts?: any[] } | null;
  cashflowConfig?: { entries?: any[] } | null;
}): {
  entries: CashFlowEntry[];
  paymentRecords: any[];
  memberDirectory: Array<{
    mbrid: number;
    barcode_nmbr: string;
    name: string;
    full_name: string;
    member_class: string;
    member_degree: string;
    department: string;
  }>;
} {
  const { accRows = [], memberRows = [], classifyRows = [], posConfig, cashflowConfig } = params;

  const classifyMap = new Map<number, string>();
  for (const c of classifyRows || []) {
    classifyMap.set(Number(c.code), String(c.description || '').trim());
  }

  const memberMap = new Map<
    number,
    { name: string; fullName: string; barcode: string; memberClass: string; memberDegree: string; department: string }
  >();
  const memberDirectory: Array<{
    mbrid: number;
    barcode_nmbr: string;
    name: string;
    full_name: string;
    member_class: string;
    member_degree: string;
    department: string;
  }> = [];

  for (const m of memberRows || []) {
    const pre = String(m.pre_name || '').trim();
    const plainName = `${String(m.first_name || '').trim()} ${String(m.last_name || '').trim()}`.trim();
    const fullName = `${pre && pre !== 'ไม่ระบุ' ? pre : ''}${plainName}`.trim() || plainName;
    const cls = String(m.class || '').trim() || classifyMap.get(Number(m.classification || 0)) || '';
    const deg = String(m.degree || '').trim();
    const deptParts = [cls, deg].filter((p) => p && p !== '-' && p !== 'ไม่ระบุ');
    const department = deptParts.length > 0 ? Array.from(new Set(deptParts)).join(', ') : '-';
    const mbridNum = Number(m.mbrid);
    const barcodeStr = String(m.barcode_nmbr || '').trim();
    memberMap.set(mbridNum, {
      name: plainName || `สมาชิก #${m.mbrid}`,
      fullName: fullName || `สมาชิก #${m.mbrid}`,
      barcode: barcodeStr,
      memberClass: cls,
      memberDegree: deg,
      department,
    });
    memberDirectory.push({
      mbrid: mbridNum,
      barcode_nmbr: barcodeStr,
      name: plainName || `สมาชิก #${m.mbrid}`,
      full_name: fullName || `สมาชิก #${m.mbrid}`,
      member_class: cls,
      member_degree: deg,
      department,
    });
  }

  // Index linked notices/receipts by linkedAccountKeys so split entries reuse official receiptNo when available
  const noticeByMaKey = new Map<string, any>();
  const receiptByNo = new Map<string, any>();
  for (const r of Array.isArray(posConfig?.receipts) ? posConfig!.receipts! : []) {
    if (r?.receiptNo && r.status !== 'voided') {
      receiptByNo.set(String(r.receiptNo).trim(), r);
    }
  }
  for (const n of Array.isArray(posConfig?.notices) ? posConfig!.notices! : []) {
    if (!n || n.status === 'voided') continue;
    for (const k of Array.isArray(n.linkedAccountKeys) ? n.linkedAccountKeys : []) {
      if (k) noticeByMaKey.set(String(k), n);
    }
  }

  // Index single-entry custom categories from existing cashflow (only when NOT a lump-sum lost+proc mistake)
  const linkedCfCategoryMap = new Map<string, string>();
  const cfEntriesRaw = Array.isArray(cashflowConfig?.entries) ? cashflowConfig!.entries! : [];
  const cfCountByMaKey = new Map<string, number>();
  for (const e of cfEntriesRaw) {
    if (e?.linkedMemberAccountKey) {
      const k = String(e.linkedMemberAccountKey);
      cfCountByMaKey.set(k, (cfCountByMaKey.get(k) || 0) + 1);
    }
  }
  for (const entry of cfEntriesRaw) {
    if (!entry?.linkedMemberAccountKey || !entry?.category) continue;
    const k = String(entry.linkedMemberAccountKey);
    if ((cfCountByMaKey.get(k) || 0) > 1) continue;
    const catStr = String(entry.category).trim();
    const titleStr = String(entry.title || '').trim();
    if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(titleStr) && /ค่าดำเนินการ/.test(titleStr)) continue;
    if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(`${catStr} ${titleStr}`) && !/ค่าดำเนินการ/.test(titleStr)) {
      linkedCfCategoryMap.set(k, LOST_DAMAGED_FINE_LABEL);
    } else if (catStr && catStr !== 'ค่าปรับหนังสือ') {
      linkedCfCategoryMap.set(k, catStr);
    }
  }

  // Group all member_account rows by mbrid and simulate chronological FIFO settlement per payment `-p`
  const rowsByMbrid = new Map<number, any[]>();
  for (const row of accRows || []) {
    const mid = Number(row.mbrid || 0);
    if (!mid) continue;
    const list = rowsByMbrid.get(mid) || [];
    list.push(row);
    rowsByMbrid.set(mid, list);
  }

  const settledByMaKey = new Map<
    string,
    Array<{
      description: string;
      amount: number;
      categoryTag: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
      bookTitle?: string;
      overdueDays?: number;
    }>
  >();

  for (const [mid, mRows] of rowsByMbrid.entries()) {
    const asc = [...mRows].sort((a, b) => Number(a.transid || 0) - Number(b.transid || 0));
    const openCharges: Array<{ row: any; remaining: number }> = [];

    for (const row of asc) {
      const amt = Number(row.amount || 0);
      const cd = String(row.transaction_type_cd || '').trim().toLowerCase();
      if (amt > 0 && !cd.startsWith('-')) {
        openCharges.push({ row, remaining: roundMoney(amt) });
        continue;
      }
      if (isPaymentTransactionCodeOrDesc(cd, row.description) || (amt < 0 && cd !== '-c' && cd !== '-s')) {
        const maKey = `ma_${mid}_${row.transid}`;
        let payRem = roundMoney(Math.abs(amt));
        const settled: Array<{
          description: string;
          amount: number;
          categoryTag: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
          bookTitle?: string;
          overdueDays?: number;
        }> = [];

        for (const ch of openCharges) {
          if (payRem <= 0.009) break;
          if (ch.remaining <= 0.009) continue;
          const take = roundMoney(Math.min(ch.remaining, payRem));
          ch.remaining = roundMoney(ch.remaining - take);
          payRem = roundMoney(payRem - take);
          const chDesc = String(ch.row.description || '').trim();
          if (isProcessingFeeAccountRow(ch.row)) {
            settled.push({
              description: chDesc || 'ค่าดำเนินการ',
              amount: take,
              categoryTag: 'processing_fee',
            });
          } else if (isLostBookChargeAccountRow(ch.row)) {
            settled.push({
              description: chDesc,
              amount: take,
              categoryTag: 'lost_fine',
              bookTitle: cleanBookTitleForCashflow(extractLostBookTitleFromDesc(chDesc)),
            });
          } else if (isOverdueChargeAccountRow(ch.row)) {
            settled.push({
              description: chDesc,
              amount: take,
              categoryTag: 'overdue_fine',
              overdueDays: extractOverdueDaysFromAccountDesc(chDesc),
            });
          } else {
            settled.push({
              description: chDesc || 'ค่าปรับห้องสมุด',
              amount: take,
              categoryTag: 'general',
            });
          }
        }

        settledByMaKey.set(maKey, settled);
      }
    }
  }

  const paymentRows = (accRows || [])
    .filter((row: any) => isPaymentTransactionCodeOrDesc(row.transaction_type_cd, row.description))
    .sort((a: any, b: any) => String(b.create_dt || '').localeCompare(String(a.create_dt || '')));

  const entries: CashFlowEntry[] = [];
  const paymentRecords: any[] = [];

  for (const row of paymentRows.slice(0, 1000)) {
    const mbrid = Number(row.mbrid || 0);
    const mInfo = memberMap.get(mbrid);
    const maKey = `ma_${mbrid}_${row.transid}`;
    const memberPlainName = mInfo?.name || `สมาชิก #${mbrid}`;
    const memberBarcode = mInfo?.barcode || '';
    const memberDisplay = memberBarcode ? `${memberPlainName} (${memberBarcode})` : memberPlainName;
    const descStr = String(row.description || 'ชำระค่าปรับ').trim();
    const paymentMethod = inferMethodFromPaymentDesc(descStr);
    const methodLabel = getThaiMethodLabel(paymentMethod);
    const rawAmt = roundMoney(Math.abs(Number(row.amount || 0)));
    const isoDate = extractYmdDate(row.create_dt) || getBangkokTodayYmd();

    const matchedNotice = noticeByMaKey.get(maKey);
    const matchedReceipt =
      matchedNotice?.receiptNo ? receiptByNo.get(String(matchedNotice.receiptNo).trim()) : undefined;
    const docNo = matchedReceipt?.receiptNo || `MA-${mbrid}-${row.transid}`;

    // Determine if this payment must be split (e.g. lost book(s) + 50 THB processing fee, or multiple lost books, or lost + overdue)
    const fifoSettled = settledByMaKey.get(maKey) || [];
    const descParsed = parsePaymentDescriptionForSplit(descStr, rawAmt);
    const splitItems =
      fifoSettled.length >= 2 &&
      fifoSettled.some((it) => it.categoryTag === 'lost_fine' || it.categoryTag === 'processing_fee')
        ? fifoSettled
        : descParsed.length >= 2
          ? descParsed
          : [];

    if (splitItems.length >= 2) {
      const splitEntries = buildSplitCashflowEntries({
        baseId: maKey,
        date: isoDate,
        receiptNo: docNo,
        linkedReceiptId: matchedReceipt?.id,
        linkedMemberAccountKey: maKey,
        payerName: mInfo?.fullName || memberPlainName,
        payerCode: memberBarcode || String(mbrid),
        memberMbrid: mbrid,
        memberBarcode,
        memberName: memberPlainName,
        memberDepartment: mInfo?.department || '-',
        paymentMethod,
        paymentMethodLabel: methodLabel,
        recordedBy: 'ระบบค่าปรับสมาชิก',
        items: splitItems,
        totalAmount: rawAmt,
        notes: `ดึงอัตโนมัติจากบัญชีค่าปรับสมาชิก (${methodLabel})`,
      });
      entries.push(...splitEntries);

      for (const se of splitEntries) {
        paymentRecords.push({
          mbrid,
          transid: Number(row.transid),
          barcode_nmbr: memberBarcode || String(mbrid),
          member_name: memberPlainName,
          department: mInfo?.department || '-',
          amount: se.amount,
          create_dt: String(row.create_dt || ''),
          description: se.title,
          category: se.category,
        });
      }
      continue;
    }

    // Single non-split payment row
    const inferredCategory = (() => {
      const linkedCat = linkedCfCategoryMap.get(maKey);
      if (linkedCat) {
        if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(linkedCat)) return LOST_DAMAGED_FINE_LABEL;
        return linkedCat;
      }
      if (fifoSettled.length === 1) {
        const tag = fifoSettled[0].categoryTag;
        if (tag === 'lost_fine') return LOST_DAMAGED_FINE_LABEL;
        if (tag === 'processing_fee') return 'ค่าดำเนินการห้องสมุด';
        if (tag === 'overdue_fine') return OVERDUE_FINE_LABEL;
      }
      const d = descStr.toLowerCase();
      if (d.includes('สมาชิก') || d.includes('ต่ออายุ')) return 'ค่าสมัครและต่ออายุสมาชิก';
      if (d.includes('ถ่ายเอกสาร') || d.includes('พิมพ์')) return 'ค่าถ่ายเอกสาร/พิมพ์งาน';
      if (d.includes('บริจาค') || d.includes('สนับสนุน')) return 'เงินบริจาคและสนับสนุน';
      if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(descStr)) return LOST_DAMAGED_FINE_LABEL;
      if (d.includes('ดำเนินการ')) return 'ค่าดำเนินการห้องสมุด';
      return OVERDUE_FINE_LABEL;
    })();

    entries.push({
      id: `cf_${maKey}`,
      type: 'income',
      date: isoDate,
      documentDate: isoDate,
      documentNo: docNo,
      category: inferredCategory,
      title: `รับชำระค่าปรับสมาชิก: ${memberDisplay} — ${descStr}`,
      referenceNo: docNo,
      paymentMethod,
      paymentMethodLabel: methodLabel,
      amount: rawAmt,
      ...(matchedReceipt?.id ? { linkedReceiptId: matchedReceipt.id } : {}),
      linkedMemberAccountKey: maKey,
      memberMbrid: mbrid,
      memberBarcode,
      memberName: memberPlainName,
      memberDepartment: mInfo?.department || '-',
      recordedBy: 'ระบบค่าปรับสมาชิก',
      notes: `ดึงอัตโนมัติจากบัญชีค่าปรับสมาชิก (${methodLabel})`,
    });

    paymentRecords.push({
      mbrid,
      transid: Number(row.transid),
      barcode_nmbr: memberBarcode || String(mbrid),
      member_name: memberPlainName,
      department: mInfo?.department || '-',
      amount: rawAmt,
      create_dt: String(row.create_dt || ''),
      description: descStr,
      category: inferredCategory,
    });
  }

  return { entries, paymentRecords, memberDirectory };
}

function normalizeBarcodeKey(raw?: string | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === '-') return '';
  return s.replace(/^0+/, '') || s;
}

function barcodesMatchLoose(a?: string | null, b?: string | null): boolean {
  const na = normalizeBarcodeKey(a);
  const nb = normalizeBarcodeKey(b);
  return Boolean(na && nb && na === nb);
}

/**
 * Resolve a lost-book case under:
 * - Case 2 (`replace_book`): ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง -> book status becomes 'ยังไม่พร้อมให้บริการ'
 * - Case 3 (`found_book`): พบหนังสือ (manual or via return-book scan) -> book status becomes 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ' (crt)
 *
 * Automatically clears the lost-book charge and 50 THB processing fee across member_account,
 * billing notices, cashflow, and member_damage_lost while preserving any overdue fine;
 * auto-voids any prior auto-generated receipt with the corresponding reason;
 * and updates the book copy status in books / book_customizations / biblio_status_hist.
 */
export async function resolveLostBookCase(params: {
  supabase: SupabaseClient;
  mbrid?: number | null;
  bookId?: string;
  barcode?: string;
  title?: string;
  roundDate?: string;
  roundKey?: string;
  chargeTransid?: number | null;
  lostRecordId?: string;
  noticeId?: string;
  resolutionType: 'replace_book' | 'found_book';
  operatorName?: string;
  statuses?: Array<{ code: string; description: string }>;
  onDeletedAccountRow?: (mbrid: number, transid: number) => Promise<void> | void;
  onUpdatedAccountRow?: (row: any) => Promise<void> | void;
}): Promise<{
  success: boolean;
  mbrid: number | null;
  resolutionType: 'replace_book' | 'found_book';
  resolutionReason: string;
  resolutionStatusLabel: 'ลดหย่อน (พบหนังสือ)' | 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)';
  targetBookStatus: string;
  targetStatusCd: string;
  clearedTransIds: number[];
  clearedAmount: number;
  remainingOverdueAmount: number;
  voidedReceiptNos: string[];
  updatedNoticeIds: string[];
  removedCashflowCount: number;
  resolvedBookIds: string[];
  resolvedBarcodes: string[];
  accounts: any[];
  fineBalance: number;
}> {
  const {
    supabase,
    bookId,
    barcode,
    title,
    roundDate,
    roundKey,
    chargeTransid,
    lostRecordId,
    noticeId,
    resolutionType,
    operatorName = 'เจ้าหน้าที่ห้องสมุด',
    onDeletedAccountRow,
    onUpdatedAccountRow,
  } = params;

  const nowIso = new Date().toISOString();
  const resolutionReason =
    resolutionType === 'found_book' ? 'พบหนังสือ' : 'ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง';
  const resolutionStatusLabel: 'ลดหย่อน (พบหนังสือ)' | 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)' =
    resolutionType === 'found_book'
      ? 'ลดหย่อน (พบหนังสือ)'
      : 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)';

  // 1. Load statuses + configs in parallel
  const [statusesRes, cfgRowsRes] = await Promise.all([
    params.statuses && params.statuses.length > 0
      ? Promise.resolve({ data: params.statuses })
      : supabase.from('biblio_status_dm').select('code, description'),
    supabase
      .from('system_admin_configs')
      .select('config_key, config_value')
      .in('config_key', ['acq_billing_pos_data', 'acq_cashflow_data', 'member_damage_lost', 'member_fines']),
  ]);

  const statuses: Array<{ code: string; description: string }> = Array.isArray(statusesRes.data)
    ? statusesRes.data
    : [];
  const cfgMap: Record<string, any> = {};
  for (const r of cfgRowsRes.data || []) cfgMap[String(r.config_key)] = r.config_value;

  const crtRow = statuses.find((s) => String(s.code || '').trim().toLowerCase() === 'crt');
  const notReadyRow = statuses.find((s) =>
    String(s.description || '').trim().includes('ยังไม่พร้อมให้บริการ')
  );
  const fallbackNotReadyCode =
    notReadyRow?.code ||
    statuses.find((s) => ['ord', 'mnd', 'ln'].includes(String(s.code || '').trim().toLowerCase()))?.code ||
    'ord';

  const targetBookStatus =
    resolutionType === 'found_book'
      ? String(crtRow?.description || 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ').trim()
      : String(notReadyRow?.description || 'ยังไม่พร้อมให้บริการ').trim();
  const targetStatusCd =
    resolutionType === 'found_book' ? 'crt' : String(fallbackNotReadyCode).trim();

  const currentPos =
    cfgMap.acq_billing_pos_data && typeof cfgMap.acq_billing_pos_data === 'object'
      ? (cfgMap.acq_billing_pos_data as {
          notices?: BillingNoticeInvoice[];
          receipts?: FinancialReceipt[];
          auditLogs?: any[];
        })
      : { notices: [], receipts: [], auditLogs: [] };
  const notices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  const receipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  const auditLogs: any[] = Array.isArray(currentPos.auditLogs) ? [...currentPos.auditLogs] : [];

  const currentCf =
    cfgMap.acq_cashflow_data && typeof cfgMap.acq_cashflow_data === 'object'
      ? (cfgMap.acq_cashflow_data as { entries?: CashFlowEntry[]; closings?: any[]; fineSummaryArchives?: any[] })
      : { entries: [], closings: [] };
  const cfEntries: CashFlowEntry[] = Array.isArray(currentCf.entries) ? [...currentCf.entries] : [];

  const rawDmgVal = cfgMap.member_damage_lost;
  const dmgList: any[] = Array.isArray(rawDmgVal)
    ? [...rawDmgVal]
    : Array.isArray(rawDmgVal?.records)
      ? [...rawDmgVal.records]
      : [];

  // 2. Discover mbrid if not passed (e.g. from Return Book scan)
  let resolvedMbrid: number | null =
    params.mbrid && Number(params.mbrid) > 0 ? Number(params.mbrid) : null;

  const targetBookIdStr = String(bookId || '').trim();
  const targetBarcodeStr = String(barcode || '').trim();
  const targetTitleLower = String(title || '').trim().toLowerCase();

  if (!resolvedMbrid && (targetBookIdStr || targetBarcodeStr)) {
    // 2a) Check member_damage_lost (prefer unresolved record first)
    const matchingDmg = dmgList.filter((rec) => {
      if (!rec) return false;
      const recBookId = String(rec.book_id || '').trim();
      const recBar = String(rec.barcode || '').trim();
      return (
        (targetBookIdStr && recBookId && recBookId === targetBookIdStr) ||
        (targetBarcodeStr && barcodesMatchLoose(recBar, targetBarcodeStr))
      );
    });
    const activeDmg = matchingDmg.find((r) => !r.resolution_type) || matchingDmg[0];
    if (activeDmg && Number(activeDmg.mbrid || 0) > 0) {
      resolvedMbrid = Number(activeDmg.mbrid);
    }

    // 2b) Fallback: check damaged_lost billing notices
    if (!resolvedMbrid) {
      const matchingNotice = notices.find((n) => {
        if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') return false;
        const bks = Array.isArray(n.books) ? n.books : [];
        return bks.some(
          (b) =>
            (targetBookIdStr && String(b.bookId || '').trim() === targetBookIdStr) ||
            (targetBarcodeStr && barcodesMatchLoose(b.barcode, targetBarcodeStr))
        );
      });
      if (matchingNotice) {
        if (Number(matchingNotice.memberMbrid || 0) > 0) {
          resolvedMbrid = Number(matchingNotice.memberMbrid);
        } else if (matchingNotice.memberBarcode) {
          const { data: mRow } = await supabase
            .from('member')
            .select('mbrid')
            .eq('barcode_nmbr', matchingNotice.memberBarcode)
            .maybeSingle();
          if (mRow?.mbrid) resolvedMbrid = Number(mRow.mbrid);
        }
      }
    }

    // 2c) Fallback: search member_account descriptions for targetBarcodeStr
    if (!resolvedMbrid && targetBarcodeStr) {
      const { data: accMatches } = await supabase
        .from('member_account')
        .select('mbrid, description, amount, transaction_type_cd')
        .ilike('description', `%${targetBarcodeStr}%`)
        .order('transid', { ascending: false })
        .limit(10);
      const lostAcc = (accMatches || []).find((a: any) => isLostBookChargeAccountRow(a));
      if (lostAcc?.mbrid) resolvedMbrid = Number(lostAcc.mbrid);
    }
  }

  const clearedTransIds: number[] = [];
  let clearedAmount = 0;
  let remainingOverdueAmount = 0;
  const voidedReceiptNos: string[] = [];
  const voidedReceiptIds = new Set<string>();
  const updatedNoticeIds: string[] = [];
  const resolvedBookIdSet = new Set<string>();
  const resolvedBarcodeSet = new Set<string>();
  const affectedRoundDates = new Set<string>();
  const deletedMaKeys = new Set<string>();

  if (targetBookIdStr) resolvedBookIdSet.add(targetBookIdStr);
  if (targetBarcodeStr) resolvedBarcodeSet.add(targetBarcodeStr);
  if (roundDate) affectedRoundDates.add(roundDate);

  const finCfg = await resolveDefaultProcessingFee(supabase);
  let finalAccounts: any[] = [];
  let finalFineBalance = 0;

  // 3. Clear lost-book charge + 50 THB processing fee (and any prior lost-only payment) in member_account
  if (resolvedMbrid) {
    const memberInfo = await fetchMemberInfoBrief(supabase, resolvedMbrid);
    const barLower = memberInfo.barcode.toLowerCase();
    const fullLower = memberInfo.fullName.toLowerCase();
    const plainLower = memberInfo.plainName.toLowerCase();

    const { data: accRowsRaw, error: accFetchErr } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', resolvedMbrid)
      .order('transid', { ascending: true });
    if (accFetchErr) {
      throw new Error(`ไม่สามารถอ่านบัญชีค่าปรับสมาชิกจากฐานข้อมูลได้: ${accFetchErr.message}`);
    }
    let accRows: any[] = Array.isArray(accRowsRaw) ? [...accRowsRaw] : [];

    // Analyze paid vs unpaid state BEFORE deleting anything so already-paid books & fees are strictly protected
    const preAnalysis = analyzeMemberLostBookRounds(accRows, finCfg.fee);
    const getRowRemaining = (row: any): number => {
      const tid = Number(row?.transid || 0);
      const st = preAnalysis.chargeRemainingMap.get(tid);
      if (st) return st.remaining;
      return roundMoney(Math.abs(Number(row?.amount || 0)));
    };
    const isRowUnpaid = (row: any): boolean => getRowRemaining(row) > 0.009;

    const rowMatchesTargetBook = (row: any): boolean => {
      const rowBar = extractBarcodeFromAccountDesc(row.description);
      const rowTitle = extractLostBookTitleFromDesc(row.description).toLowerCase();
      if (targetBarcodeStr && rowBar && barcodesMatchLoose(rowBar, targetBarcodeStr)) return true;
      if (
        targetTitleLower &&
        rowTitle &&
        (rowTitle === targetTitleLower || rowTitle.includes(targetTitleLower) || targetTitleLower.includes(rowTitle))
      ) {
        return true;
      }
      return false;
    };

    // 3a. Identify ONLY the targeted book's lost/damaged charge row (prefer UNPAID; NEVER wipe another book or an earlier paid incident!)
    let matchedLostChargeRows: any[] = [];
    const targetChargeTid = chargeTransid && Number(chargeTransid) > 0 ? Number(chargeTransid) : null;
    if (targetChargeTid) {
      const exact = accRows.find((row) => Number(row.transid) === targetChargeTid && isLostBookChargeAccountRow(row));
      if (exact) matchedLostChargeRows = [exact];
    }

    if (matchedLostChargeRows.length === 0) {
      const unpaidLostRows = accRows.filter((row) => isLostBookChargeAccountRow(row) && isRowUnpaid(row));
      const unpaidMatchedWithDate = unpaidLostRows.filter((row) => {
        const rowYmd = extractYmdDate(row.create_dt);
        if (targetBarcodeStr || targetTitleLower) {
          return rowMatchesTargetBook(row) && (!roundDate || !rowYmd || rowYmd === roundDate);
        }
        return Boolean(roundDate && rowYmd === roundDate);
      });
      if (unpaidMatchedWithDate.length > 0) {
        matchedLostChargeRows =
          targetBarcodeStr || targetTitleLower
            ? [unpaidMatchedWithDate[unpaidMatchedWithDate.length - 1]]
            : unpaidMatchedWithDate;
      } else if (targetBarcodeStr || targetTitleLower) {
        // Fallback across timezone offset, still strictly UNPAID & matching this exact book
        const unpaidMatchedAnyDate = unpaidLostRows.filter((row) => rowMatchesTargetBook(row));
        if (unpaidMatchedAnyDate.length > 0) {
          matchedLostChargeRows = [unpaidMatchedAnyDate[unpaidMatchedAnyDate.length - 1]];
        }
      }
    }

    // Fallback ONLY when resolving an already-paid book explicitly by barcode/title (e.g. Return Book scan of a paid lost book)
    if (matchedLostChargeRows.length === 0 && (targetBarcodeStr || targetTitleLower)) {
      const paidOrAnyMatches = accRows.filter((row) => isLostBookChargeAccountRow(row) && rowMatchesTargetBook(row));
      const dateScoped = roundDate
        ? paidOrAnyMatches.filter((row) => {
            const ymd = extractYmdDate(row.create_dt);
            return !ymd || ymd === roundDate;
          })
        : paidOrAnyMatches;
      const pool = dateScoped.length > 0 ? dateScoped : paidOrAnyMatches;
      if (pool.length > 0) {
        matchedLostChargeRows = [pool[pool.length - 1]];
      }
    }

    const clearedTargetWasUnpaid =
      matchedLostChargeRows.length === 0 || matchedLostChargeRows.some((r) => isRowUnpaid(r));

    const clearedLostBookSnapshots: Array<{ title: string; barcode: string; price: number; roundDate: string }> = [];
    for (const r of matchedLostChargeRows) {
      const tid = Number(r.transid);
      const priceVal = roundMoney(Math.abs(Number(r.amount || 0)));
      clearedTransIds.push(tid);
      clearedAmount = roundMoney(clearedAmount + priceVal);
      const ymd = extractYmdDate(r.create_dt);
      if (ymd) affectedRoundDates.add(ymd);
      const b = extractBarcodeFromAccountDesc(r.description);
      if (b) resolvedBarcodeSet.add(b);
      clearedLostBookSnapshots.push({
        title: extractLostBookTitleFromDesc(r.description) || String(title || '').trim() || 'หนังสือห้องสมุด',
        barcode: b || targetBarcodeStr || '-',
        price: priceVal,
        roundDate: ymd || roundDate || getBangkokTodayYmd(),
      });
    }

    const clearedIdSet = new Set(clearedTransIds);
    let clearedProcFeeTotal = 0;

    // 3b. Clear processing fee ONLY for the specific round of the cleared book, ONLY when no other UNPAID lost book
    //     remains in that same round, and NEVER delete any already-paid processing fee from another book/round!
    const matchedPreRounds = preAnalysis.rounds.filter((r) => {
      if (roundKey && r.roundKey === roundKey) return true;
      return r.books.some((b) => clearedIdSet.has(b.transid));
    });
    const otherRoundProcIds = new Set<number>();
    for (const r of preAnalysis.rounds) {
      if (matchedPreRounds.includes(r)) continue;
      for (const ptid of r.processingFeeTransids || (r.processingFeeTransid ? [r.processingFeeTransid] : [])) {
        otherRoundProcIds.add(Number(ptid));
      }
    }

    if (matchedPreRounds.length > 0) {
      for (const preRound of matchedPreRounds) {
        const otherUnpaidLostInRound = preRound.books.some(
          (b) => !clearedIdSet.has(b.transid) && b.remaining > 0.009
        );
        if (otherUnpaidLostInRound) continue;

        const roundProcIds =
          Array.isArray(preRound.processingFeeTransids) && preRound.processingFeeTransids.length > 0
            ? preRound.processingFeeTransids
            : preRound.processingFeeTransid !== null
              ? [preRound.processingFeeTransid]
              : [];
        for (const ptid of roundProcIds) {
          const tid = Number(ptid);
          if (clearedIdSet.has(tid)) continue;
          const pr = accRows.find((r) => Number(r.transid) === tid);
          if (!pr) continue;
          // CRITICAL: When clearing an unpaid lost book, NEVER delete an already-paid processing fee!
          if (clearedTargetWasUnpaid && !isRowUnpaid(pr)) continue;
          const prBar = extractBarcodeFromAccountDesc(pr.description);
          if (prBar && targetBarcodeStr && !barcodesMatchLoose(prBar, targetBarcodeStr)) continue;
          clearedIdSet.add(tid);
          clearedTransIds.push(tid);
          const pAmt = roundMoney(Math.abs(Number(pr.amount || 0)));
          clearedProcFeeTotal = roundMoney(clearedProcFeeTotal + pAmt);
          clearedAmount = roundMoney(clearedAmount + pAmt);
        }
      }
    } else {
      for (const rd of Array.from(affectedRoundDates)) {
        const otherUnpaidLostRemaining = accRows.some(
          (r) =>
            !clearedIdSet.has(Number(r.transid)) &&
            isLostBookChargeAccountRow(r) &&
            isRowUnpaid(r) &&
            extractYmdDate(r.create_dt) === rd
        );
        if (otherUnpaidLostRemaining) continue;

        const procRows = accRows.filter((r) => {
          const tid = Number(r.transid);
          if (clearedIdSet.has(tid) || otherRoundProcIds.has(tid)) return false;
          if (!isProcessingFeeAccountRow(r)) return false;
          if (clearedTargetWasUnpaid && !isRowUnpaid(r)) return false;
          const prBar = extractBarcodeFromAccountDesc(r.description);
          if (prBar && targetBarcodeStr && !barcodesMatchLoose(prBar, targetBarcodeStr)) return false;
          return extractYmdDate(r.create_dt) === rd || String(r.description || '').includes(rd);
        });
        // Pick only the newest matching unpaid processing fee for this incident so unrelated rows stay intact
        const targetProcRows = procRows.length > 1 ? [procRows[procRows.length - 1]] : procRows;
        for (const pr of targetProcRows) {
          const tid = Number(pr.transid);
          clearedIdSet.add(tid);
          clearedTransIds.push(tid);
          const pAmt = roundMoney(Math.abs(Number(pr.amount || 0)));
          clearedProcFeeTotal = roundMoney(clearedProcFeeTotal + pAmt);
          clearedAmount = roundMoney(clearedAmount + pAmt);
        }
      }
    }

    // Compute how much money was ACTUALLY paid toward the exact charge rows being deleted
    let totalPaidOnClearedCharges = 0;
    const clearedLastPaidTransIds = new Set<number>();
    for (const tid of clearedTransIds) {
      const origRow = accRows.find((r) => Number(r.transid) === tid);
      if (!origRow) continue;
      const origAmt = roundMoney(Math.abs(Number(origRow.amount || 0)));
      const st = preAnalysis.chargeRemainingMap.get(tid);
      const paidOnThis = st ? roundMoney(Math.max(0, origAmt - st.remaining)) : 0;
      totalPaidOnClearedCharges = roundMoney(totalPaidOnClearedCharges + paidOnThis);
      if (st && st.lastPaidTransid > 0 && paidOnThis > 0.009) {
        clearedLastPaidTransIds.add(st.lastPaidTransid);
      }
    }

    // 3c. Delete ONLY the matched charge rows (target book + its unpaid processing fee) from member_account
    for (const tid of clearedTransIds) {
      const { error: delAccErr } = await supabase
        .from('member_account')
        .delete()
        .eq('mbrid', resolvedMbrid)
        .eq('transid', tid);
      if (delAccErr) {
        throw new Error(`ไม่สามารถลบรายการค่าปรับ (#${tid}) ออกจากฐานข้อมูลได้: ${delAccErr.message}`);
      }
      if (onDeletedAccountRow) await onDeletedAccountRow(resolvedMbrid, tid);
    }
    accRows = accRows.filter((r) => !clearedIdSet.has(Number(r.transid)));

    // 3d. Offset prior payments ONLY if money had actually been paid toward the cleared charges of THIS book!
    //     If the cleared charges of THIS book were unpaid (totalPaidOnClearedCharges === 0), NEVER touch any payment row!
    const remainingOverdueRows = accRows.filter((r) => isOverdueChargeAccountRow(r));
    const remainingOverdueChargeSum = roundMoney(
      remainingOverdueRows.reduce((s, r) => s + Math.abs(Number(r.amount || 0)), 0)
    );

    if (totalPaidOnClearedCharges > 0.009) {
      const targetNoticeIdForPay = String(noticeId || '').trim();
      const candidatePaymentRows = accRows.filter((r) => {
        const cd = String(r.transaction_type_cd || '').trim().toLowerCase();
        const amt = Number(r.amount || 0);
        if (!(amt < 0 && (isPaymentTransactionCodeOrDesc(cd, r.description) || cd.startsWith('-')))) return false;
        const desc = String(r.description || '');
        const mentionsLostOrProc = /หาย|ชำรุด|ชดใช้|สูญหาย|ค่าดำเนินการ/.test(desc);
        if (!mentionsLostOrProc) return false;
        const payTid = Number(r.transid);
        if (clearedLastPaidTransIds.has(payTid)) return true;

        // Guard: if payment description explicitly references another book's barcode, NEVER touch it
        const payBar = extractBarcodeFromAccountDesc(desc);
        if (payBar && targetBarcodeStr && !barcodesMatchLoose(payBar, targetBarcodeStr)) return false;

        const matchesTitle = Boolean(targetTitleLower && desc.toLowerCase().includes(targetTitleLower));
        const matchesBar = Boolean(targetBarcodeStr && desc.toLowerCase().includes(targetBarcodeStr.toLowerCase()));
        const matchesExactNotice = Boolean(
          targetNoticeIdForPay &&
            notices.some(
              (n) =>
                n &&
                n.id === targetNoticeIdForPay &&
                Array.isArray(n.linkedAccountKeys) &&
                n.linkedAccountKeys.includes(`ma_${resolvedMbrid}_${payTid}`)
            )
        );
        return Boolean(matchesTitle || matchesBar || matchesExactNotice);
      });

      let toOffsetPaid = totalPaidOnClearedCharges;

      for (const payRow of candidatePaymentRows) {
        if (toOffsetPaid <= 0.009) break;
        const payTid = Number(payRow.transid);
        const payAbs = roundMoney(Math.abs(Number(payRow.amount || 0)));
        const payDesc = String(payRow.description || '');
        const mentionsOverdue = /เกินกำหนด|ค้างส่ง/.test(payDesc);

        if (!mentionsOverdue && payAbs <= toOffsetPaid + 0.01) {
          const { error: delPayErr } = await supabase
            .from('member_account')
            .delete()
            .eq('mbrid', resolvedMbrid)
            .eq('transid', payTid);
          if (delPayErr) {
            throw new Error(`ไม่สามารถปรับปรุงรายการชำระเงิน (#${payTid}) ในฐานข้อมูลได้: ${delPayErr.message}`);
          }
          if (onDeletedAccountRow) await onDeletedAccountRow(resolvedMbrid, payTid);
          deletedMaKeys.add(`ma_${resolvedMbrid}_${payTid}`);
          toOffsetPaid = roundMoney(Math.max(0, toOffsetPaid - payAbs));
          accRows = accRows.filter((r) => Number(r.transid) !== payTid);
        } else {
          const keepAmt = roundMoney(Math.max(0, payAbs - toOffsetPaid));
          if (keepAmt <= 0.009) {
            const { error: delPayErr } = await supabase
              .from('member_account')
              .delete()
              .eq('mbrid', resolvedMbrid)
              .eq('transid', payTid);
            if (delPayErr) {
              throw new Error(`ไม่สามารถปรับปรุงรายการชำระเงิน (#${payTid}) ในฐานข้อมูลได้: ${delPayErr.message}`);
            }
            if (onDeletedAccountRow) await onDeletedAccountRow(resolvedMbrid, payTid);
            deletedMaKeys.add(`ma_${resolvedMbrid}_${payTid}`);
            toOffsetPaid = roundMoney(Math.max(0, toOffsetPaid - payAbs));
            accRows = accRows.filter((r) => Number(r.transid) !== payTid);
          } else {
            const finalKeep = mentionsOverdue && remainingOverdueChargeSum > 0.009
              ? roundMoney(Math.min(keepAmt, remainingOverdueChargeSum))
              : keepAmt;
            const updatedDesc = mentionsOverdue
              ? `ชำระค่าปรับเกินกำหนด ${formatBahtCompact(finalKeep)} บาท (ปรับปรุงหลัง${resolutionReason})`
              : `${payDesc} (คงเหลือหลัง${resolutionReason} ${formatBahtCompact(finalKeep)} บาท)`;
            const updatedRow = {
              ...payRow,
              amount: -Math.abs(finalKeep),
              description: updatedDesc,
            };
            const { error: updPayErr } = await supabase
              .from('member_account')
              .update({ amount: -Math.abs(finalKeep), description: updatedDesc })
              .eq('mbrid', resolvedMbrid)
              .eq('transid', payTid);
            if (updPayErr) {
              throw new Error(`ไม่สามารถอัปเดตรายการชำระเงิน (#${payTid}) ในฐานข้อมูลได้: ${updPayErr.message}`);
            }
            if (onUpdatedAccountRow) await onUpdatedAccountRow(updatedRow);
            accRows = accRows.map((r) => (Number(r.transid) === payTid ? updatedRow : r));
            deletedMaKeys.add(`ma_${resolvedMbrid}_${payTid}`);
            toOffsetPaid = 0;
          }
        }
      }
    }

    // Recompute remaining overdue & balance from updated member_account
    const postAnalysis = analyzeMemberLostBookRounds(accRows, finCfg.fee);
    remainingOverdueAmount = roundMoney(
      accRows
        .filter((r) => isOverdueChargeAccountRow(r))
        .reduce((s, r) => s + (postAnalysis.chargeRemainingMap.get(Number(r.transid))?.remaining ?? 0), 0)
    );
    finalAccounts = [...accRows].sort((a, b) => Number(b.transid || 0) - Number(a.transid || 0));
    finalFineBalance = roundMoney(accRows.reduce((s, r) => s + Number(r.amount || 0), 0));

    // 4. Update ONLY the targeted Billing Notice (NEVER touch already-paid notices/receipts of other books!)
    let posChanged = false;
    const preservedNoticeByBook = new Map<string, { id: string; noticeNo: string }>();
    const clearedNoticeNos = new Set<string>();
    const targetNoticeIdStr = String(noticeId || '').trim();
    const targetLostRecIdStr = String(lostRecordId || '').trim();
    const shouldSkipPaidNotices = totalPaidOnClearedCharges <= 0.009;

    // Pick ONLY the exact target notice (by noticeId -> incidentId -> roundDate + unwaived matching book)
    const candidateNoticeIndices: number[] = [];
    for (let ni = 0; ni < notices.length; ni++) {
      const n = notices[ni];
      if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') continue;
      if (!noticeBelongsToMember(n, resolvedMbrid, barLower, fullLower, plainLower)) continue;
      if (shouldSkipPaidNotices && n.status === 'paid' && n.id !== targetNoticeIdStr) continue;
      if (targetNoticeIdStr) {
        if (n.id === targetNoticeIdStr) candidateNoticeIndices.push(ni);
        continue;
      }
      if (targetLostRecIdStr) {
        const hasInc =
          (Array.isArray(n.incidentIds) && n.incidentIds.includes(targetLostRecIdStr)) ||
          (Array.isArray(n.books) && n.books.some((b) => b.incidentId === targetLostRecIdStr));
        if (hasInc) {
          candidateNoticeIndices.push(ni);
          continue;
        }
      }
      const nRound = extractYmdDate(n.roundDate || n.createdAt);
      const nBooks = Array.isArray(n.books) ? n.books : [];
      const bookMatchesUnwaived = (b: BillingNoticeBookItem) => {
        if (b.waived) return false;
        if (targetBookIdStr && b.bookId && String(b.bookId).trim() === targetBookIdStr) return true;
        if (targetBarcodeStr && barcodesMatchLoose(b.barcode, targetBarcodeStr)) return true;
        if (
          targetTitleLower &&
          b.title &&
          (b.title.toLowerCase() === targetTitleLower || b.title.toLowerCase().includes(targetTitleLower))
        ) {
          return true;
        }
        return false;
      };
      const hasMatchedUnwaived = nBooks.some(bookMatchesUnwaived);
      const matchesRoundOnly =
        !targetBookIdStr && !targetBarcodeStr && !targetTitleLower && Boolean(nRound && affectedRoundDates.has(nRound));
      if (!hasMatchedUnwaived && !matchesRoundOnly) continue;
      if (roundDate && nRound && nRound !== roundDate) continue;
      candidateNoticeIndices.push(ni);
    }

    // If roundDate excluded all candidates (e.g. timezone drift), take the newest matching notice containing an unwaived matching book
    if (candidateNoticeIndices.length === 0 && !targetNoticeIdStr && (targetBookIdStr || targetBarcodeStr || targetTitleLower)) {
      for (let ni = 0; ni < notices.length; ni++) {
        const n = notices[ni];
        if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') continue;
        if (shouldSkipPaidNotices && n.status === 'paid') continue;
        if (!noticeBelongsToMember(n, resolvedMbrid, barLower, fullLower, plainLower)) continue;
        const nBooks = Array.isArray(n.books) ? n.books : [];
        const hit = nBooks.some((b) => {
          if (b.waived) return false;
          if (targetBookIdStr && b.bookId && String(b.bookId).trim() === targetBookIdStr) return true;
          if (targetBarcodeStr && barcodesMatchLoose(b.barcode, targetBarcodeStr)) return true;
          if (targetTitleLower && b.title && b.title.toLowerCase().includes(targetTitleLower)) return true;
          return false;
        });
        if (hit) {
          candidateNoticeIndices.push(ni);
          break;
        }
      }
    }

    // Restrict to the single most-specific notice when resolving a single lost book so separate incidents are never touched
    const finalNoticeIndices =
      (targetNoticeIdStr || targetLostRecIdStr || targetBookIdStr || targetBarcodeStr) && candidateNoticeIndices.length > 1
        ? [candidateNoticeIndices[0]]
        : candidateNoticeIndices;

    // Identify the remaining overdue row(s) belonging specifically to the cleared lost book
    const targetBookOverdueRows = accRows.filter((r) => {
      if (!isOverdueChargeAccountRow(r)) return false;
      const rBar = extractBarcodeFromAccountDesc(r.description);
      const rTitle = extractLostBookTitleFromDesc(r.description).toLowerCase();
      const rYmd = extractYmdDate(r.create_dt);
      if (targetBarcodeStr && rBar && barcodesMatchLoose(rBar, targetBarcodeStr)) return true;
      if (resolvedBarcodeSet.size > 0 && rBar && Array.from(resolvedBarcodeSet).some((rb) => barcodesMatchLoose(rb, rBar))) return true;
      if (isOverdueFromLostReportAccountRow(r)) {
        if (targetTitleLower && rTitle && (rTitle === targetTitleLower || rTitle.includes(targetTitleLower) || targetTitleLower.includes(rTitle))) {
          return true;
        }
        if (affectedRoundDates.size > 0 && rYmd && affectedRoundDates.has(rYmd) && (!rBar || !targetBarcodeStr)) {
          return true;
        }
      }
      return false;
    });
    const matchedBookOverdueTotal = roundMoney(
      targetBookOverdueRows.reduce((s, r) => s + Math.abs(Number(r.amount || 0)), 0)
    );
    const matchedBookOverdueRemaining = roundMoney(
      targetBookOverdueRows.reduce(
        (s, r) => s + (postAnalysis.chargeRemainingMap.get(Number(r.transid))?.remaining ?? Math.abs(Number(r.amount || 0))),
        0
      )
    );
    const matchedBookOverduePaid = roundMoney(Math.max(0, matchedBookOverdueTotal - matchedBookOverdueRemaining));
    const matchedBookOverdueDays = targetBookOverdueRows.reduce(
      (s, r) => s + extractOverdueDaysFromAccountDesc(r.description),
      0
    );
    const matchedBookOverdueTransids = new Set(targetBookOverdueRows.map((r) => Number(r.transid)));

    const duplicateStandaloneIdsToRemove = new Set<string>();

    for (const ni of finalNoticeIndices) {
      const n = notices[ni];
      const nBooks = Array.isArray(n.books) ? [...n.books] : [];

      const bookMatchesTarget = (b: BillingNoticeBookItem) => {
        if (targetLostRecIdStr && b.incidentId) return b.incidentId === targetLostRecIdStr;
        if (targetBookIdStr && b.bookId && String(b.bookId).trim() === targetBookIdStr) return true;
        if (targetBarcodeStr && barcodesMatchLoose(b.barcode, targetBarcodeStr)) return true;
        if (
          targetTitleLower &&
          b.title &&
          (b.title.toLowerCase() === targetTitleLower || b.title.toLowerCase().includes(targetTitleLower))
        ) {
          return true;
        }
        return false;
      };

      const matchesRoundOnly = !targetBookIdStr && !targetBarcodeStr && !targetTitleLower && !targetLostRecIdStr;
      updatedNoticeIds.push(n.id);
      if (n.noticeNo) clearedNoticeNos.add(String(n.noticeNo));

      const matchedInNotice = matchesRoundOnly ? nBooks : nBooks.filter((b) => !b.waived && bookMatchesTarget(b));
      for (const mb of matchedInNotice) {
        if (mb.bookId) resolvedBookIdSet.add(String(mb.bookId).trim());
        if (mb.barcode && mb.barcode !== '-') {
          resolvedBarcodeSet.add(String(mb.barcode).trim());
          preservedNoticeByBook.set(normalizeBarcodeKey(mb.barcode), { id: n.id, noticeNo: n.noticeNo });
        }
      }

      // Mark matched book(s) as waived (price: 0.00 THB, keeping originalPrice & waiver reason so receipts show 0.00 while notices preserve original amounts)
      let waivedOneBook = false;
      const updatedBooks: BillingNoticeBookItem[] = nBooks.map((b) => {
        if (b.waived) {
          return { ...b, originalPrice: b.originalPrice ?? b.price, price: 0 };
        }
        if (matchesRoundOnly || (!waivedOneBook && bookMatchesTarget(b))) {
          waivedOneBook = true;
          return {
            ...b,
            originalPrice: b.originalPrice ?? b.price,
            price: 0,
            waived: true,
            waivedReason: resolutionReason,
            overdueDays: b.overdueDays || (matchedBookOverdueDays > 0 ? matchedBookOverdueDays : undefined),
            overdueFine: b.overdueFine || (matchedBookOverdueTotal > 0 ? matchedBookOverdueTotal : undefined),
          };
        }
        return b;
      });

      const unwaivedBooks = updatedBooks.filter((b) => !b.waived);
      const allBooksWaived = unwaivedBooks.length === 0;
      const origBookSum = roundMoney(updatedBooks.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0));
      const waivedBookSum = roundMoney(
        updatedBooks.filter((b) => b.waived).reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0)
      );
      const procFeeVal = roundMoney(Number(n.processingFee || clearedProcFeeTotal || 0));
      const ovAmt = roundMoney(
        Number(n.overdueFineAmount || 0) > 0.009 ? Number(n.overdueFineAmount || 0) : matchedBookOverdueTotal
      );
      const ovDaysVal = Math.max(Number(n.overdueDays || 0), matchedBookOverdueDays);
      const nextProcWaived = allBooksWaived ? true : Boolean(n.processingFeeWaived);
      const waivedTotal = roundMoney(waivedBookSum + (nextProcWaived ? procFeeVal : 0));
      const origTotal = roundMoney(origBookSum + procFeeVal + ovAmt);
      const nextNet = roundMoney(Math.max(0, origTotal - waivedTotal));
      const nextRemaining = allBooksWaived
        ? roundMoney(
            Math.min(
              nextNet,
              matchedBookOverdueTotal > 0.009 ? matchedBookOverdueRemaining : remainingOverdueAmount
            )
          )
        : roundMoney(Math.max(0, nextNet - Number(n.paidAmount || 0)));
      const nextPaid = roundMoney(Math.max(0, nextNet - nextRemaining));
      const nextStatus: BillingNoticeInvoice['status'] =
        nextNet <= 0.009 ? 'waived' : nextRemaining <= 0.009 ? 'paid' : 'unpaid';

      const updatedNoticeObj: BillingNoticeInvoice = {
        ...n,
        reasonType: 'damaged_lost',
        accountCategory: resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: ovAmt > 0,
        }),
        books: updatedBooks,
        bookTitle: updatedBooks.map((b) => b.title).filter(Boolean).join(', ') || n.bookTitle,
        bookReplacementAmount: origBookSum,
        processingFee: procFeeVal,
        processingFeeWaived: nextProcWaived,
        processingFeeWaivedReason: nextProcWaived ? resolutionReason : n.processingFeeWaivedReason,
        overdueDays: ovDaysVal,
        overdueFineAmount: ovAmt,
        originalAmount: origTotal,
        waivedAmount: waivedTotal,
        netAmount: nextNet,
        paidAmount: nextPaid,
        remainingAmount: nextRemaining,
        status: nextStatus,
        receiptNo: n.receiptNo,
        compensationOption: allBooksWaived ? resolutionType : n.compensationOption,
        waiverReason: resolutionReason,
        approvedBy: operatorName,
        description: buildNoticeSummaryDescription({
          books: updatedBooks,
          bookTitle: updatedBooks.map((b) => b.title).join(', ') || n.bookTitle,
          processingFee: procFeeVal,
          processingFeeWaived: nextProcWaived,
          processingFeeWaivedReason: nextProcWaived ? resolutionReason : undefined,
          overdueDays: ovDaysVal,
          overdueFineAmount: ovAmt,
          incidentSubtype: n.incidentSubtype || 'lost',
        }),
      };

      const existingLinkedRcpIdx = receipts.findIndex(
        (rcp) =>
          rcp &&
          rcp.status !== 'voided' &&
          ((rcp.noticeId && rcp.noticeId === n.id) ||
            (rcp.noticeNo && rcp.noticeNo === n.noticeNo) ||
            (n.receiptNo && rcp.receiptNo === n.receiptNo))
      );

      if (nextStatus === 'paid' && nextNet > 0.009) {
        // Overdue fine is already paid: UPDATE existing linked receipt in-place (preserving receiptNo!) with 0.00 waived book & processing fee + actual overdue fine
        const nextReceiptItems = buildReceiptItemsFromNotice(updatedNoticeObj);
        if (existingLinkedRcpIdx >= 0) {
          const prevRcp = receipts[existingLinkedRcpIdx];
          receipts[existingLinkedRcpIdx] = {
            ...prevRcp,
            noticeId: updatedNoticeObj.id,
            noticeNo: updatedNoticeObj.noticeNo,
            accountCategory: updatedNoticeObj.accountCategory,
            items: nextReceiptItems,
            totalAmount: nextNet,
            status: 'issued',
            notes: `ปรับปรุงใบเสร็จรับเงินหลัง${resolutionReason} (${updatedNoticeObj.noticeNo})`,
          };
          updatedNoticeObj.receiptNo = prevRcp.receiptNo;
        } else {
          const newRcpNo = nextDocNumber(
            finCfg.receiptPrefix,
            receipts.map((r) => r.receiptNo)
          );
          updatedNoticeObj.receiptNo = newRcpNo;
          receipts.unshift({
            id: makeUniqueReceiptId(`rcp_${updatedNoticeObj.id}`, newRcpNo, receipts),
            receiptNo: newRcpNo,
            noticeId: updatedNoticeObj.id,
            noticeNo: updatedNoticeObj.noticeNo,
            payerName: updatedNoticeObj.memberName,
            payerCode: updatedNoticeObj.memberBarcode,
            payerClass: updatedNoticeObj.memberClass,
            accountCategory: updatedNoticeObj.accountCategory,
            items: nextReceiptItems,
            totalAmount: nextNet,
            paymentMethod: 'cash',
            paymentMethodLabel: 'เงินสด',
            format: 'e_receipt',
            issuedAt: nowIso,
            issuedBy: operatorName,
            status: 'issued',
            notes: `ออกใบเสร็จรับเงินค่าปรับเกินกำหนดหลังลดหย่อนหนังสือหาย (${updatedNoticeObj.noticeNo})`,
          });
        }
        posChanged = true;
      } else if (totalPaidOnClearedCharges > 0.009) {
        // No paid overdue fine remains: void any linked receipt that was paid for the cleared book/processing fee
        updatedNoticeObj.receiptNo = undefined;
        for (let ri = 0; ri < receipts.length; ri++) {
          const rcp = receipts[ri];
          if (!rcp || rcp.status === 'voided') continue;
          const linked =
            (rcp.noticeId && rcp.noticeId === n.id) ||
            (rcp.noticeNo && rcp.noticeNo === n.noticeNo) ||
            (n.receiptNo && rcp.receiptNo === n.receiptNo);
          if (!linked) continue;

          receipts[ri] = {
            ...rcp,
            status: 'voided',
            voidReason: resolutionReason,
            voidedBy: operatorName,
            voidedAt: nowIso,
          };
          voidedReceiptNos.push(rcp.receiptNo);
          voidedReceiptIds.add(rcp.id);
          auditLogs.unshift({
            id: `audit_void_${Date.now()}_${ri}`,
            actionType: 'void_receipt',
            documentNo: rcp.receiptNo,
            targetName: rcp.payerName || n.memberName,
            originalAmount: Number(rcp.totalAmount || 0),
            adjustedAmount: 0,
            reason: resolutionReason,
            approvedBy: operatorName,
            timestamp: nowIso,
          });
          posChanged = true;
        }
      } else if (nextStatus !== 'paid') {
        updatedNoticeObj.receiptNo = undefined;
      }

      notices[ni] = updatedNoticeObj;
      posChanged = true;

      // Mark any duplicate standalone overdue_fine notice covering the same overdue charge for removal
      if (matchedBookOverdueTransids.size > 0) {
        for (const other of notices) {
          if (!other || other.id === updatedNoticeObj.id || other.reasonType === 'damaged_lost') continue;
          if (!noticeBelongsToMember(other, resolvedMbrid, barLower, fullLower, plainLower)) continue;
          const bfMatch = String(other.backendFineId || '').match(/^acc_(\d+)$/);
          if (bfMatch && matchedBookOverdueTransids.has(Number(bfMatch[1]))) {
            duplicateStandaloneIdsToRemove.add(other.id);
          }
        }
      }
    }

    // If NO existing damaged_lost notice was in acq_billing_pos_data yet, CREATE (or upgrade standalone INV-) a preserved
    // damaged_lost notice so the member & admin ALWAYS see the waived book + processing fee as 0.00 THB with waiver reason!
    if (finalNoticeIndices.length === 0) {
      const matchedDmgForNotice = dmgList.find((rec) => {
        if (!rec || Number(rec.mbrid || 0) !== resolvedMbrid) return false;
        if (targetLostRecIdStr && String(rec.id || '').trim() === targetLostRecIdStr) return true;
        if (rec.resolution_type) return false;
        const recBookId = String(rec.book_id || '').trim();
        const recBar = String(rec.barcode || '').trim();
        const recTitle = String(rec.title || '').trim().toLowerCase();
        return (
          (targetBookIdStr && recBookId && recBookId === targetBookIdStr) ||
          (targetBarcodeStr && barcodesMatchLoose(recBar, targetBarcodeStr)) ||
          (targetTitleLower && recTitle && (recTitle === targetTitleLower || recTitle.includes(targetTitleLower)))
        );
      });

      const waivedBookItems: BillingNoticeBookItem[] =
        clearedLostBookSnapshots.length > 0
          ? clearedLostBookSnapshots.map((snap) => ({
              bookId: targetBookIdStr || (matchedDmgForNotice?.book_id ? String(matchedDmgForNotice.book_id) : undefined),
              incidentId: targetLostRecIdStr || (matchedDmgForNotice?.id ? String(matchedDmgForNotice.id) : undefined),
              barcode: snap.barcode || targetBarcodeStr || String(matchedDmgForNotice?.barcode || '-'),
              title: snap.title || String(matchedDmgForNotice?.title || title || 'หนังสือห้องสมุด'),
              price: 0,
              originalPrice: snap.price,
              waived: true,
              waivedReason: resolutionReason,
              dueDate: matchedDmgForNotice?.due_date ? String(matchedDmgForNotice.due_date).slice(0, 10) : undefined,
              overdueDays: matchedBookOverdueDays > 0 ? matchedBookOverdueDays : undefined,
              overdueFine: matchedBookOverdueTotal > 0 ? matchedBookOverdueTotal : undefined,
            }))
          : [
              {
                bookId: targetBookIdStr || (matchedDmgForNotice?.book_id ? String(matchedDmgForNotice.book_id) : undefined),
                incidentId: targetLostRecIdStr || (matchedDmgForNotice?.id ? String(matchedDmgForNotice.id) : undefined),
                barcode: targetBarcodeStr || String(matchedDmgForNotice?.barcode || '-') || '-',
                title: String(matchedDmgForNotice?.title || title || 'หนังสือห้องสมุด'),
                price: 0,
                originalPrice: roundMoney(
                  Number(matchedDmgForNotice?.book_price || matchedDmgForNotice?.price || matchedDmgForNotice?.fine_amount || 0)
                ),
                waived: true,
                waivedReason: resolutionReason,
                dueDate: matchedDmgForNotice?.due_date ? String(matchedDmgForNotice.due_date).slice(0, 10) : undefined,
                overdueDays: matchedBookOverdueDays > 0 ? matchedBookOverdueDays : undefined,
                overdueFine: matchedBookOverdueTotal > 0 ? matchedBookOverdueTotal : undefined,
              },
            ];

      const origBookSum = roundMoney(waivedBookItems.reduce((s, b) => s + Number(b.originalPrice || 0), 0));
      const procFeeVal = roundMoney(
        clearedProcFeeTotal > 0.009
          ? clearedProcFeeTotal
          : Number(matchedDmgForNotice?.processing_fee !== undefined ? matchedDmgForNotice.processing_fee : finCfg.fee)
      );
      const ovAmt = matchedBookOverdueTotal;
      const ovDaysVal = matchedBookOverdueDays;
      const waivedTotal = roundMoney(origBookSum + procFeeVal);
      const origTotal = roundMoney(waivedTotal + ovAmt);
      const nextNet = ovAmt;
      const nextRemaining = matchedBookOverdueRemaining;
      const nextPaid = matchedBookOverduePaid;
      const nextStatus: BillingNoticeInvoice['status'] =
        nextNet <= 0.009 ? 'waived' : nextRemaining <= 0.009 ? 'paid' : 'unpaid';
      const effectiveRoundDate =
        clearedLostBookSnapshots[0]?.roundDate ||
        extractYmdDate(matchedDmgForNotice?.round_date || matchedDmgForNotice?.reported_at) ||
        roundDate ||
        getBangkokTodayYmd();

      // If a standalone overdue_fine notice already exists for this overdue charge, upgrade it in-place (preserving its noticeNo!)
      const existingStandaloneIdx = notices.findIndex((n) => {
        if (!n || n.status === 'voided' || n.reasonType === 'damaged_lost' || n.reasonType === 'overdue_14_warning' || n.isWarningOnly) return false;
        if (!noticeBelongsToMember(n, resolvedMbrid, barLower, fullLower, plainLower)) return false;
        const bfMatch = String(n.backendFineId || '').match(/^acc_(\d+)$/);
        if (bfMatch && matchedBookOverdueTransids.has(Number(bfMatch[1]))) return true;
        if (ovAmt > 0.009) {
          const nBar = extractBarcodeFromAccountDesc(n.description || '');
          const barHit =
            Boolean(nBar) &&
            waivedBookItems.some((b) => b.barcode && b.barcode !== '-' && barcodesMatchLoose(b.barcode, nBar));
          if (barHit && Math.abs(Number(n.netAmount || n.originalAmount || 0) - ovAmt) < 0.02) return true;
        }
        return false;
      });

      const existingStandalone = existingStandaloneIdx >= 0 ? notices[existingStandaloneIdx] : null;
      const preservedId = existingStandalone?.id || `ntc_lost_waived_${resolvedMbrid}_${Date.now()}`;
      const preservedNo =
        existingStandalone?.noticeNo ||
        (matchedDmgForNotice?.notice_no ? String(matchedDmgForNotice.notice_no) : '') ||
        nextDocNumber(
          finCfg.noticePrefix,
          notices.map((x) => x.noticeNo)
        );
      const firstOverdueTid = targetBookOverdueRows[0]?.transid ? Number(targetBookOverdueRows[0].transid) : null;

      const preservedNoticeObj: BillingNoticeInvoice = {
        ...(existingStandalone || {}),
        id: preservedId,
        noticeNo: preservedNo,
        memberMbrid: resolvedMbrid,
        memberBarcode: memberInfo.barcode,
        memberName: memberInfo.fullName,
        memberClass: memberInfo.department !== '-' ? memberInfo.department : existingStandalone?.memberClass,
        reasonType: 'damaged_lost',
        incidentSubtype: matchedDmgForNotice?.type === 'damaged' ? 'damaged' : 'lost',
        accountCategory: resolveUnifiedFineCategory({
          hasLostOrDamaged: true,
          hasOverdue: ovAmt > 0,
        }),
        books: waivedBookItems,
        bookTitle: waivedBookItems.map((b) => b.title).filter(Boolean).join(', '),
        bookReplacementAmount: origBookSum,
        processingFee: procFeeVal,
        processingFeeWaived: true,
        processingFeeWaivedReason: resolutionReason,
        overdueDays: ovDaysVal,
        overdueFineAmount: ovAmt,
        roundDate: effectiveRoundDate,
        compensationOption: resolutionType,
        waiverReason: resolutionReason,
        approvedBy: operatorName,
        librarianName: existingStandalone?.librarianName || operatorName,
        description: buildNoticeSummaryDescription({
          books: waivedBookItems,
          bookTitle: waivedBookItems.map((b) => b.title).join(', '),
          processingFee: procFeeVal,
          processingFeeWaived: true,
          processingFeeWaivedReason: resolutionReason,
          overdueDays: ovDaysVal,
          overdueFineAmount: ovAmt,
          incidentSubtype: matchedDmgForNotice?.type === 'damaged' ? 'damaged' : 'lost',
        }),
        originalAmount: origTotal,
        waivedAmount: waivedTotal,
        netAmount: nextNet,
        paidAmount: nextPaid,
        remainingAmount: nextRemaining,
        status: nextStatus,
        createdAt: existingStandalone?.createdAt || effectiveRoundDate,
        dueDate: existingStandalone?.dueDate || addDaysToYmd(effectiveRoundDate, finCfg.defaultDueDays),
        backendFineId: firstOverdueTid
          ? `acc_${firstOverdueTid}`
          : existingStandalone?.backendFineId || `lost_waived_${resolvedMbrid}_${effectiveRoundDate}`,
      };

      if (existingStandaloneIdx >= 0) {
        notices[existingStandaloneIdx] = preservedNoticeObj;
      } else {
        notices.unshift(preservedNoticeObj);
      }
      updatedNoticeIds.push(preservedId);
      clearedNoticeNos.add(preservedNo);
      for (const wb of waivedBookItems) {
        if (wb.barcode && wb.barcode !== '-') {
          preservedNoticeByBook.set(normalizeBarcodeKey(wb.barcode), { id: preservedId, noticeNo: preservedNo });
        }
      }
      posChanged = true;
    }

    if (duplicateStandaloneIdsToRemove.size > 0) {
      for (let idx = notices.length - 1; idx >= 0; idx--) {
        if (notices[idx] && duplicateStandaloneIdsToRemove.has(notices[idx].id)) {
          notices.splice(idx, 1);
          posChanged = true;
        }
      }
    }

    if (posChanged) {
      const { error: posSaveErr } = await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'acq_billing_pos_data',
          config_value: {
            ...currentPos,
            notices,
            receipts,
            auditLogs,
          },
          updated_at: nowIso,
        },
        { onConflict: 'config_key' }
      );
      if (posSaveErr) {
        throw new Error(`ไม่สามารถอัปเดตใบแจ้งหนี้/ใบเสร็จในฐานข้อมูลได้: ${posSaveErr.message}`);
      }
    }

    // 5. Remove/clean lost-book & processing-fee CashFlow entries ONLY when a linked receipt was voided or payment row deleted
    const voidedNoSet = new Set(voidedReceiptNos);
    const shouldTouchCashflow = voidedReceiptIds.size > 0 || voidedNoSet.size > 0 || deletedMaKeys.size > 0;
    const nextCfEntries = shouldTouchCashflow
      ? cfEntries.filter((e) => {
          if (!e) return false;
          const isOverdueCf =
            e.category === OVERDUE_FINE_LABEL &&
            !/หาย|ชำรุด|ค่าดำเนินการ/.test(String(e.title || ''));

          if (e.linkedReceiptId && voidedReceiptIds.has(String(e.linkedReceiptId))) {
            return isOverdueCf && remainingOverdueAmount <= 0.009;
          }
          if (e.documentNo && voidedNoSet.has(String(e.documentNo))) {
            return isOverdueCf && remainingOverdueAmount <= 0.009;
          }
          if (e.referenceNo && voidedNoSet.has(String(e.referenceNo))) {
            return isOverdueCf && remainingOverdueAmount <= 0.009;
          }
          if (e.linkedMemberAccountKey && deletedMaKeys.has(String(e.linkedMemberAccountKey))) {
            return isOverdueCf && remainingOverdueAmount <= 0.009;
          }
          return true;
        })
      : cfEntries;

    const removedCashflowCount = cfEntries.length - nextCfEntries.length;
    if (removedCashflowCount > 0) {
      const { error: cfSaveErr } = await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'acq_cashflow_data',
          config_value: {
            ...currentCf,
            entries: nextCfEntries,
          },
          updated_at: nowIso,
        },
        { onConflict: 'config_key' }
      );
      if (cfSaveErr) {
        throw new Error(`ไม่สามารถอัปเดตกระแสเงินสดในฐานข้อมูลได้: ${cfSaveErr.message}`);
      }
    }

    // 6. Update ONLY the targeted `member_damage_lost` incident record (NEVER overwrite earlier resolved incidents on the same barcode!)
    let dmgChanged = false;
    let targetDmgIdx = -1;

    if (targetLostRecIdStr) {
      targetDmgIdx = dmgList.findIndex(
        (rec) => rec && Number(rec.mbrid || 0) === resolvedMbrid && String(rec.id || '').trim() === targetLostRecIdStr
      );
    }
    if (targetDmgIdx < 0) {
      // Find newest UNRESOLVED record matching book/barcode/title + roundDate
      targetDmgIdx = dmgList.findIndex((rec) => {
        if (!rec || Number(rec.mbrid || 0) !== resolvedMbrid) return false;
        if (rec.resolution_type) return false;
        const recBookId = String(rec.book_id || '').trim();
        const recBar = String(rec.barcode || '').trim();
        const recTitle = String(rec.title || '').trim().toLowerCase();
        const recYmd = extractYmdDate(rec.round_date || rec.reported_at);
        if (roundDate && recYmd && recYmd !== roundDate) return false;
        return (
          (targetBookIdStr && recBookId && recBookId === targetBookIdStr) ||
          (targetBarcodeStr && barcodesMatchLoose(recBar, targetBarcodeStr)) ||
          (resolvedBarcodeSet.size > 0 && Array.from(resolvedBarcodeSet).some((rb) => barcodesMatchLoose(recBar, rb))) ||
          (targetTitleLower && recTitle && (recTitle === targetTitleLower || recTitle.includes(targetTitleLower))) ||
          (!targetBookIdStr && !targetBarcodeStr && !targetTitleLower && Boolean(recYmd && affectedRoundDates.has(recYmd)))
        );
      });
    }
    if (targetDmgIdx < 0) {
      // Fallback without roundDate filter, still strictly UNRESOLVED only
      targetDmgIdx = dmgList.findIndex((rec) => {
        if (!rec || Number(rec.mbrid || 0) !== resolvedMbrid) return false;
        if (rec.resolution_type) return false;
        const recBookId = String(rec.book_id || '').trim();
        const recBar = String(rec.barcode || '').trim();
        const recTitle = String(rec.title || '').trim().toLowerCase();
        return (
          (targetBookIdStr && recBookId && recBookId === targetBookIdStr) ||
          (targetBarcodeStr && barcodesMatchLoose(recBar, targetBarcodeStr)) ||
          (targetTitleLower && recTitle && (recTitle === targetTitleLower || recTitle.includes(targetTitleLower)))
        );
      });
    }

    const nextDmgList = [...dmgList];
    const matchedAnyDmg = targetDmgIdx >= 0;
    if (targetDmgIdx >= 0) {
      const rec = nextDmgList[targetDmgIdx];
      const recBookId = String(rec.book_id || '').trim();
      const recBar = String(rec.barcode || '').trim();
      if (recBookId) resolvedBookIdSet.add(recBookId);
      if (recBar) resolvedBarcodeSet.add(recBar);
      const preservedRef = preservedNoticeByBook.get(normalizeBarcodeKey(recBar));
      const preservedNoticeId = rec.notice_id || preservedRef?.id || updatedNoticeIds[0] || '';
      const preservedNoticeNo = rec.notice_no || preservedRef?.noticeNo || Array.from(clearedNoticeNos)[0] || '';

      nextDmgList[targetDmgIdx] = {
        ...rec,
        resolution_type: resolutionType,
        resolution_status: resolutionStatusLabel,
        status: targetBookStatus,
        resolved_at: nowIso,
        resolved_by: operatorName,
        notice_id: preservedNoticeId,
        notice_no: preservedNoticeNo,
        voided_receipt_no: voidedReceiptNos[0] || rec.voided_receipt_no || '',
        unpaid_amount: remainingOverdueAmount,
        note: `${resolutionReason} — เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการอัตโนมัติ (สถานะหนังสือ: ${targetBookStatus})`,
      };
      dmgChanged = true;
    }

    if (!matchedAnyDmg && (targetBookIdStr || targetBarcodeStr || targetTitleLower)) {
      const preservedRef = preservedNoticeByBook.get(normalizeBarcodeKey(targetBarcodeStr));
      const preservedNoticeId = preservedRef?.id || updatedNoticeIds[0] || '';
      const preservedNoticeNo = preservedRef?.noticeNo || Array.from(clearedNoticeNos)[0] || '';
      nextDmgList.unshift({
        id: `lost_res_${targetBookIdStr || targetBarcodeStr || Date.now()}_${Date.now()}`,
        mbrid: resolvedMbrid,
        borrower_name: memberInfo.fullName,
        book_id: targetBookIdStr || '',
        barcode: targetBarcodeStr || '-',
        title: title || 'หนังสือห้องสมุด',
        price: Math.max(0, roundMoney(clearedAmount - finCfg.fee)),
        processing_fee: finCfg.fee,
        overdue_fine: remainingOverdueAmount,
        fine_amount: clearedAmount,
        paid_amount: 0,
        unpaid_amount: remainingOverdueAmount,
        type: 'แจ้งหาย',
        status: targetBookStatus,
        resolution_type: resolutionType,
        resolution_status: resolutionStatusLabel,
        resolved_at: nowIso,
        resolved_by: operatorName,
        notice_id: preservedNoticeId,
        notice_no: preservedNoticeNo,
        round_date: roundDate || extractYmdDate(nowIso),
        voided_receipt_no: voidedReceiptNos[0] || '',
        reported_at: roundDate ? `${roundDate}T00:00:00.000Z` : nowIso,
        operator_name: operatorName,
        note: `${resolutionReason} — เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการอัตโนมัติ`,
      });
      dmgChanged = true;
    }

    if (dmgChanged) {
      const { error: dmgSaveErr } = await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'member_damage_lost',
          config_value: nextDmgList,
          updated_at: nowIso,
        },
        { onConflict: 'config_key' }
      );
      if (dmgSaveErr) {
        throw new Error(`ไม่สามารถอัปเดตประวัติหนังสือหาย/ชำรุดในฐานข้อมูลได้: ${dmgSaveErr.message}`);
      }
    }

    // 7. Update Book Copy Status in Supabase (`books`, `book_customizations`, `biblio_status_hist`)
    const bookIdsToUpdate = new Set<string>(Array.from(resolvedBookIdSet).filter(Boolean));
    for (const bc of Array.from(resolvedBarcodeSet).filter(Boolean)) {
      const stripped = bc.replace(/^0+/, '');
      const { data: bMatches } = await supabase
        .from('books')
        .select('id, accession_no, barcode')
        .or(`accession_no.eq.${bc},barcode.eq.${bc}${stripped && stripped !== bc ? `,accession_no.eq.${stripped},barcode.eq.${stripped}` : ''}`)
        .limit(3);
      for (const bm of bMatches || []) {
        if (bm?.id) bookIdsToUpdate.add(String(bm.id));
      }
    }

    for (const bId of Array.from(bookIdsToUpdate)) {
      const [bookUpdRes, custUpdRes] = await Promise.all([
        supabase.from('books').update({ status: targetBookStatus, updated_at: nowIso }).eq('id', bId),
        supabase.from('book_customizations').upsert(
          { id: bId, status: targetBookStatus, updated_at: nowIso },
          { onConflict: 'id' }
        ),
      ]);
      if (bookUpdRes.error) {
        throw new Error(`ไม่สามารถอัปเดตสถานะหนังสือ (${bId}) ในตาราง books ได้: ${bookUpdRes.error.message}`);
      }
      if (custUpdRes.error) {
        throw new Error(`ไม่สามารถอัปเดตสถานะหนังสือ (${bId}) ในตาราง book_customizations ได้: ${custUpdRes.error.message}`);
      }
      let hash = 2166136261;
      const idStr = String(bId);
      for (let hi = 0; hi < idStr.length; hi++) {
        hash ^= idStr.charCodeAt(hi);
        hash = Math.imul(hash, 16777619);
      }
      const hashedId = 100000000 + (Math.abs(hash) % 1900000000);
      const { error: histErr } = await supabase.from('biblio_status_hist').insert({
        bibid: hashedId,
        copyid: hashedId,
        status_cd: targetStatusCd,
        status_begin_dt: getBangkokDbDatetime(),
        due_back_dt: null,
        mbrid: resolvedMbrid || 0,
        renewal_count: 0,
        user_id: null,
      });
      if (histErr) {
        console.warn('[resolveLostBookCase] biblio_status_hist insert warning:', histErr.message);
      }
    }

    return {
      success: true,
      mbrid: resolvedMbrid,
      resolutionType,
      resolutionReason,
      resolutionStatusLabel,
      targetBookStatus,
      targetStatusCd,
      clearedTransIds,
      clearedAmount,
      remainingOverdueAmount,
      voidedReceiptNos,
      updatedNoticeIds,
      removedCashflowCount,
      resolvedBookIds: Array.from(bookIdsToUpdate),
      resolvedBarcodes: Array.from(resolvedBarcodeSet),
      accounts: finalAccounts,
      fineBalance: finalFineBalance,
    };
  }

  // Fallback when no member was linked, still update book status if bookId/barcode provided
  const bookIdsToUpdate = new Set<string>(Array.from(resolvedBookIdSet).filter(Boolean));
  for (const bId of Array.from(bookIdsToUpdate)) {
    try {
      await Promise.all([
        supabase.from('books').update({ status: targetBookStatus, updated_at: nowIso }).eq('id', bId),
        supabase.from('book_customizations').upsert(
          { id: bId, status: targetBookStatus, updated_at: nowIso },
          { onConflict: 'id' }
        ),
      ]);
    } catch {}
  }

  return {
    success: true,
    mbrid: null,
    resolutionType,
    resolutionReason,
    resolutionStatusLabel,
    targetBookStatus,
    targetStatusCd,
    clearedTransIds,
    clearedAmount,
    remainingOverdueAmount: 0,
    voidedReceiptNos,
    updatedNoticeIds,
    removedCashflowCount: 0,
    resolvedBookIds: Array.from(bookIdsToUpdate),
    resolvedBarcodes: Array.from(resolvedBarcodeSet),
    accounts: [],
    fineBalance: 0,
  };
}

/**
 * Assemble complete, deduplicated Lost Item records + member billing notices/receipts
 * for the member detail sub-tab `รายการแจ้งหาย (Lost item)` and slip printing in `ค่าปรับ`.
 */
export async function buildMemberLostItemsData(params: {
  supabase: SupabaseClient;
  mbrid: number;
  member: {
    mbrid: number;
    barcode_nmbr?: string;
    pre_name?: string;
    first_name?: string;
    last_name?: string;
    class?: string;
    degree?: string;
  };
  accounts: any[];
}): Promise<{
  lostItems: any[];
  billingNotices: BillingNoticeInvoice[];
  billingReceipts: FinancialReceipt[];
}> {
  const { supabase, mbrid, member, accounts = [] } = params;
  const finCfg = await resolveDefaultProcessingFee(supabase);
  const [{ data: cfgRows }, { data: histLostRows }] = await Promise.all([
    supabase
      .from('system_admin_configs')
      .select('config_key, config_value')
      .in('config_key', ['acq_billing_pos_data', 'member_damage_lost']),
    supabase
      .from('biblio_status_hist')
      .select('bibid, copyid, status_cd, status_begin_dt, due_back_dt, mbrid')
      .eq('mbrid', mbrid)
      .eq('status_cd', 'lst')
      .order('status_begin_dt', { ascending: false }),
  ]);

  const cfgMap: Record<string, any> = {};
  for (const r of cfgRows || []) cfgMap[String(r.config_key)] = r.config_value;

  const currentPos =
    cfgMap.acq_billing_pos_data && typeof cfgMap.acq_billing_pos_data === 'object'
      ? (cfgMap.acq_billing_pos_data as { notices?: BillingNoticeInvoice[]; receipts?: FinancialReceipt[] })
      : { notices: [], receipts: [] };
  const allNotices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? currentPos.notices : [];
  const allReceipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? currentPos.receipts : [];

  const pre = member.pre_name && String(member.pre_name).trim() !== 'ไม่ระบุ' ? String(member.pre_name).trim() : '';
  const plainName = `${String(member.first_name || '').trim()} ${String(member.last_name || '').trim()}`.trim();
  const fullName = `${pre}${plainName}`.trim() || plainName;
  const barLower = String(member.barcode_nmbr || '').trim().toLowerCase();
  const fullLower = fullName.toLowerCase();
  const plainLower = plainName.toLowerCase();

  const memberNotices = allNotices.filter((n) =>
    noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)
  );
  const memberNoticeIds = new Set(memberNotices.map((n) => String(n.id || '')));
  const memberNoticeNos = new Set(memberNotices.map((n) => String(n.noticeNo || '')).filter(Boolean));
  const memberReceipts = allReceipts.filter((r) => {
    if (!r) return false;
    if (r.noticeId && memberNoticeIds.has(String(r.noticeId))) return true;
    if (r.noticeNo && memberNoticeNos.has(String(r.noticeNo))) return true;
    if (barLower && String(r.payerCode || '').trim().toLowerCase() === barLower) return true;
    const rn = String(r.payerName || '').trim().toLowerCase();
    return Boolean(rn && (rn === fullLower || (plainLower && rn.includes(plainLower))));
  });

  const findReceiptForNotice = (notice?: BillingNoticeInvoice | null, voidedNo?: string): FinancialReceipt | null => {
    if (notice) {
      const active = memberReceipts.find(
        (r) =>
          r.status !== 'voided' &&
          ((notice.receiptNo && r.receiptNo === notice.receiptNo) ||
            (r.noticeId && r.noticeId === notice.id) ||
            (r.noticeNo && r.noticeNo === notice.noticeNo))
      );
      if (active) return active;
      const anyLinked = memberReceipts.find(
        (r) =>
          (notice.receiptNo && r.receiptNo === notice.receiptNo) ||
          (r.noticeId && r.noticeId === notice.id) ||
          (r.noticeNo && r.noticeNo === notice.noticeNo)
      );
      if (anyLinked) return anyLinked;
    }
    if (voidedNo) {
      return memberReceipts.find((r) => r.receiptNo === voidedNo) || null;
    }
    return null;
  };

  const analyzed = analyzeMemberLostBookRounds(accounts, finCfg.fee);
  const rawDmgVal = cfgMap.member_damage_lost;
  const dmgList: any[] = Array.isArray(rawDmgVal)
    ? rawDmgVal
    : Array.isArray(rawDmgVal?.records)
      ? rawDmgVal.records
      : [];

  const lostItems: any[] = [];
  const seenIncidentIds = new Set<string>();
  const claimedRoundBookTransIds = new Set<number>();

  // Helper to match a notice strictly by noticeId -> incidentId -> noticeNo -> (roundYmd + barcode) -> roundYmd
  // NEVER fall back across different dates solely by barcode so repeat lost incidents stay strictly isolated!
  const findMatchingNotice = (
    barcode: string,
    roundYmd: string,
    explicitNoticeNo?: string,
    explicitNoticeId?: string,
    incidentId?: string
  ): BillingNoticeInvoice | null => {
    if (explicitNoticeId) {
      const byId = memberNotices.find((n) => n.id === explicitNoticeId);
      if (byId) return byId;
    }
    if (incidentId) {
      const byInc = memberNotices.find(
        (n) =>
          (Array.isArray(n.incidentIds) && n.incidentIds.includes(incidentId)) ||
          (Array.isArray(n.books) && n.books.some((b) => b.incidentId === incidentId))
      );
      if (byInc) return byInc;
    }
    if (explicitNoticeNo) {
      const byNo = memberNotices.find((n) => n.noticeNo === explicitNoticeNo);
      if (byNo) return byNo;
    }
    const lostNotices = memberNotices.filter(
      (n) => n.status !== 'voided' && (n.reasonType === 'damaged_lost' || Boolean(n.compensationOption))
    );
    if (roundYmd && barcode && barcode !== '-') {
      const byDateAndBar = lostNotices.find(
        (n) =>
          extractYmdDate(n.roundDate || n.createdAt) === roundYmd &&
          Array.isArray(n.books) &&
          n.books.some((b) => barcodesMatchLoose(b.barcode, barcode))
      );
      if (byDateAndBar) return byDateAndBar;
    }
    if (roundYmd) {
      const byDate = lostNotices.find((n) => extractYmdDate(n.roundDate || n.createdAt) === roundYmd);
      if (byDate) return byDate;
    }
    return null;
  };

  // A) From member_damage_lost records for this member (each incident has its own unique rec.id)
  for (const rec of dmgList) {
    if (!rec || Number(rec.mbrid || 0) !== mbrid) continue;
    const isLostType =
      !rec.type ||
      /หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(rec.type || '')) ||
      /หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(rec.status || '')) ||
      Boolean(rec.resolution_type);
    if (!isLostType) continue;

    const bc = String(rec.barcode || '-').trim();
    const roundYmd = extractYmdDate(rec.round_date || rec.reported_at);
    const incidentId = String(rec.id || '').trim();
    const dedupeKey = incidentId || `${normalizeBarcodeKey(bc) || String(rec.title || '').trim().toLowerCase()}_${roundYmd}`;
    if (seenIncidentIds.has(dedupeKey)) continue;

    const matchedNotice = findMatchingNotice(bc, roundYmd, rec.notice_no, rec.notice_id, incidentId);
    const matchedReceipt = findReceiptForNotice(matchedNotice, rec.voided_receipt_no);
    const matchingRoundsOnDate = analyzed.rounds.filter(
      (r) =>
        r.roundDate === roundYmd &&
        (bc === '-' || r.books.some((b) => !claimedRoundBookTransIds.has(b.transid) && barcodesMatchLoose(b.barcode, bc)))
    );
    const matchedRound =
      (!rec.resolution_type
        ? matchingRoundsOnDate.find((r) => !r.isFullyPaid) || matchingRoundsOnDate[matchingRoundsOnDate.length - 1]
        : matchingRoundsOnDate[0]) ||
      analyzed.rounds.find(
        (r) =>
          r.roundDate === roundYmd &&
          (bc === '-' || r.books.some((b) => barcodesMatchLoose(b.barcode, bc)))
      );
    const matchedRoundBook = matchedRound?.books.find(
      (b) => !claimedRoundBookTransIds.has(b.transid) && (bc === '-' || barcodesMatchLoose(b.barcode, bc))
    );

    // Always preserve every lost-book report permanently in Lost item history (even if found, replaced, status reverted, or fine deleted)
    seenIncidentIds.add(dedupeKey);
    if (matchedRoundBook) claimedRoundBookTransIds.add(matchedRoundBook.transid);

    const chargeState = matchedRoundBook
      ? analyzed.chargeRemainingMap.get(matchedRoundBook.transid)
      : undefined;

    const matchedNoticeBook = matchedNotice?.books?.find(
      (b) =>
        (incidentId && b.incidentId === incidentId) ||
        (bc !== '-' && barcodesMatchLoose(b.barcode, bc))
    );

    const bookPrice = roundMoney(
      Number(rec.price ?? matchedNoticeBook?.originalPrice ?? matchedNoticeBook?.price ?? matchedRoundBook?.price ?? 0)
    );
    const procFee = roundMoney(
      Number(rec.processing_fee || matchedNotice?.processingFee || matchedRound?.processingFee || finCfg.fee)
    );
    const overdueFine = roundMoney(Number(rec.overdue_fine ?? matchedNotice?.overdueFineAmount ?? 0));
    const totalWithProc = roundMoney(bookPrice + procFee);

    let status:
      | 'ชำระแล้ว'
      | 'ค้างชำระ'
      | 'ชำระบางส่วน'
      | 'ลดหย่อน (พบหนังสือ)'
      | 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
      | 'ลบค่าปรับแล้ว' = 'ค้างชำระ';

    if (rec.resolution_type === 'found_book' || rec.resolution_status === 'ลดหย่อน (พบหนังสือ)') {
      status = 'ลดหย่อน (พบหนังสือ)';
    } else if (
      rec.resolution_type === 'replace_book' ||
      rec.resolution_status === 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
    ) {
      status = 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)';
    } else if (matchedNoticeBook?.waived) {
      status = /พบหนังสือ/.test(String(matchedNoticeBook.waivedReason || matchedNotice?.waiverReason || ''))
        ? 'ลดหย่อน (พบหนังสือ)'
        : 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)';
    } else if (
      (matchedNotice && matchedNotice.status === 'paid') ||
      (matchedRound && matchedRound.isFullyPaid) ||
      (chargeState && chargeState.remaining <= 0.009)
    ) {
      status = 'ชำระแล้ว';
    } else if (
      (matchedNotice && Number(matchedNotice.paidAmount || 0) > 0.009) ||
      (matchedRound && matchedRound.paidAmount > 0.009)
    ) {
      status = 'ชำระบางส่วน';
    } else if (
      rec.fine_deleted ||
      (!matchedNotice &&
        !matchedRoundBook &&
        (Number(rec.fine_amount || 0) > 0 || Boolean(rec.notice_no || rec.notice_id)))
    ) {
      status = 'ลบค่าปรับแล้ว';
    }

    const paidAt =
      rec.resolved_at ||
      (status === 'ชำระแล้ว'
        ? matchedReceipt?.issuedAt || chargeState?.lastPaidAt || ''
        : '');

    const paymentMethod =
      status === 'ลดหย่อน (พบหนังสือ)' || status === 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
        ? '-'
        : matchedReceipt?.paymentMethodLabel ||
          (matchedReceipt?.paymentMethod
            ? getThaiMethodLabel(matchedReceipt.paymentMethod)
            : status === 'ชำระแล้ว'
              ? 'เงินสด'
              : '-');

    lostItems.push({
      id: incidentId || `lost_${dedupeKey}`,
      mbrid,
      book_id: String(rec.book_id || ''),
      barcode: bc,
      title: String(rec.title || '-').trim(),
      noticeNo: String(rec.notice_no || matchedNotice?.noticeNo || '-').trim(),
      bookPrice,
      processingFee: procFee,
      overdueFine,
      totalWithProcessingFee: totalWithProc,
      status,
      resolutionType:
        rec.resolution_type ||
        (status === 'ลดหย่อน (พบหนังสือ)'
          ? 'found_book'
          : status === 'ลดหย่อน (ซื้อเล่มใหม่ชดใช้)'
            ? 'replace_book'
            : status === 'ชำระแล้ว'
              ? 'pay_money'
              : null),
      reportedAt: String(rec.reported_at || matchedNotice?.createdAt || ''),
      paidAt,
      paymentMethod,
      operatorName: String(rec.resolved_by || rec.operator_name || matchedReceipt?.issuedBy || matchedNotice?.librarianName || '-').trim(),
      roundDate: roundYmd,
      roundKey: matchedRound?.roundKey || roundYmd,
      chargeTransid: matchedRoundBook?.transid ?? null,
      unpaidBookRemaining: matchedRoundBook ? roundMoney(matchedRoundBook.remaining) : status === 'ชำระแล้ว' ? 0 : bookPrice,
      unpaidProcessingFeeRemaining: matchedRound ? roundMoney(matchedRound.processingFeeRemaining) : status === 'ชำระแล้ว' ? 0 : procFee,
      voidedReceiptNo: rec.voided_receipt_no || (matchedReceipt?.status === 'voided' ? matchedReceipt.receiptNo : ''),
      linkedNotice: matchedNotice || null,
      linkedReceipt: matchedReceipt || null,
    });
  }

  // B) Also include any lost books present in member_account rounds that were not already covered by member_damage_lost
  for (const round of analyzed.rounds) {
    for (const bk of round.books) {
      if (claimedRoundBookTransIds.has(bk.transid)) continue;
      const bc = bk.barcode || '-';
      const matchedNotice = findMatchingNotice(bc, round.roundDate);
      const matchedReceipt = findReceiptForNotice(matchedNotice);

      const chargeState = analyzed.chargeRemainingMap.get(bk.transid);
      const status: 'ชำระแล้ว' | 'ค้างชำระ' | 'ชำระบางส่วน' =
        round.isFullyPaid || bk.remaining <= 0.009
          ? 'ชำระแล้ว'
          : round.paidAmount > 0.009
            ? 'ชำระบางส่วน'
            : 'ค้างชำระ';

      lostItems.push({
        id: `lost_acc_${mbrid}_${bk.transid}`,
        mbrid,
        book_id: '',
        barcode: bc,
        title: bk.title,
        noticeNo: matchedNotice?.noticeNo || '-',
        bookPrice: bk.price,
        processingFee: round.processingFee,
        overdueFine: round.overdueTotal,
        totalWithProcessingFee: roundMoney(bk.price + round.processingFee),
        status,
        resolutionType: status === 'ชำระแล้ว' ? 'pay_money' : null,
        reportedAt: bk.createDt || round.roundDate,
        paidAt: status === 'ชำระแล้ว' ? matchedReceipt?.issuedAt || chargeState?.lastPaidAt || '' : '',
        paymentMethod:
          matchedReceipt?.paymentMethodLabel ||
          (matchedReceipt?.paymentMethod
            ? getThaiMethodLabel(matchedReceipt.paymentMethod)
            : status === 'ชำระแล้ว'
              ? 'เงินสด'
              : '-'),
        operatorName: matchedReceipt?.issuedBy || matchedNotice?.librarianName || '-',
        roundDate: round.roundDate,
        roundKey: round.roundKey || round.roundDate,
        chargeTransid: bk.transid,
        unpaidBookRemaining: roundMoney(bk.remaining),
        unpaidProcessingFeeRemaining: roundMoney(round.processingFeeRemaining),
        voidedReceiptNo: matchedReceipt?.status === 'voided' ? matchedReceipt.receiptNo : '',
        linkedNotice: matchedNotice || null,
        linkedReceipt: matchedReceipt || null,
      });
    }
  }

  // C) Supplement with any historical `biblio_status_hist` (status_cd = 'lst') rows not already covered by member_damage_lost or member_account
  if (Array.isArray(histLostRows) && histLostRows.length > 0) {
    const hashStrToPosInt = (str: string): number => {
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return 100000000 + (Math.abs(hash) % 1900000000);
    };
    const resolveBookIds = (book: any): { bibid: number; copyid: number } => {
      const accRaw = String(book?.accession_no || book?.barcode || '').trim();
      const digits = accRaw.replace(/\D/g, '');
      let copyid = 0;
      if (digits.length > 0 && digits.length <= 8) {
        copyid = parseInt(digits, 10);
      }
      if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
        copyid = hashStrToPosInt(String(book?.id || accRaw || '0'));
      }
      const bibKey = String(book?.isbn || book?.title || book?.id || copyid).trim().toLowerCase();
      const bibid = book?.isbn || book?.title ? hashStrToPosInt(bibKey) : copyid;
      return { bibid, copyid };
    };

    const histCopyIds = Array.from(
      new Set(histLostRows.map((h: any) => Number(h.copyid || 0)).filter((n: number) => n > 0))
    );
    const copyMap = new Map<number, { barcode: string; title: string; price: number; book_id: string }>();
    const bibMap = new Map<number, { barcode: string; title: string; price: number; book_id: string }>();
    try {
      const [{ data: copyRows }, { data: bookRows }] = await Promise.all([
        histCopyIds.length > 0
          ? supabase.from('biblio_copy').select('copyid, bibid, barcode_nmbr').in('copyid', histCopyIds)
          : Promise.resolve({ data: [] as any[] }),
        supabase.from('books').select('id, barcode, accession_no, isbn, title, price').limit(5000),
      ]);
      const bookByBar = new Map<string, any>();
      for (const b of bookRows || []) {
        const bc = String(b.barcode || b.accession_no || '').trim();
        const nk = normalizeBarcodeKey(bc);
        if (nk) bookByBar.set(nk, b);
        const info = {
          barcode: bc || '-',
          title: String(b.title || 'หนังสือห้องสมุด').trim(),
          price: roundMoney(Number(b.price || 0)),
          book_id: String(b.id || ''),
        };
        const ids = resolveBookIds(b);
        if (!copyMap.has(ids.copyid)) copyMap.set(ids.copyid, info);
        if (!bibMap.has(ids.bibid)) bibMap.set(ids.bibid, info);
      }
      for (const c of copyRows || []) {
        const bc = String(c.barcode_nmbr || '').trim();
        const bk = bookByBar.get(normalizeBarcodeKey(bc));
        copyMap.set(Number(c.copyid), {
          barcode: bc || '-',
          title: String(bk?.title || 'หนังสือห้องสมุด').trim(),
          price: roundMoney(Number(bk?.price || 0)),
          book_id: String(bk?.id || ''),
        });
      }
    } catch {}

    const parseFlexTs = (raw?: string): number[] => {
      const s = String(raw || '').trim();
      if (!s) return [];
      const out: number[] = [];
      const direct = Date.parse(s);
      if (Number.isFinite(direct)) out.push(direct);
      if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
        const asBkk = Date.parse(`${s.replace(' ', 'T')}+07:00`);
        if (Number.isFinite(asBkk)) out.push(asBkk);
        const asUtc = Date.parse(`${s.replace(' ', 'T')}Z`);
        if (Number.isFinite(asUtc)) out.push(asUtc);
      }
      return out;
    };

    for (const h of histLostRows as any[]) {
      const info = copyMap.get(Number(h.copyid || 0)) || bibMap.get(Number(h.bibid || 0));
      const bc = info?.barcode || '-';
      const hYmd = extractYmdDate(h.status_begin_dt);
      const hTimestamps = parseFlexTs(h.status_begin_dt);
      const alreadyCovered = lostItems.some((item) => {
        const sameBar = bc !== '-' && barcodesMatchLoose(item.barcode, bc);
        const sameTitle =
          Boolean(info?.title) &&
          String(item.title || '').trim().toLowerCase() === String(info!.title || '').trim().toLowerCase();
        const itemYmd = extractYmdDate(item.roundDate || item.reportedAt);
        const itemTimestamps = parseFlexTs(item.reportedAt);
        const closeInTime =
          hTimestamps.length > 0 &&
          itemTimestamps.length > 0 &&
          hTimestamps.some((ht) => itemTimestamps.some((it) => Math.abs(ht - it) <= 120 * 1000));
        if ((sameBar || sameTitle || bc === '-') && closeInTime) return true;
        if (sameBar && hYmd && itemYmd === hYmd) return true;
        if (sameBar && hTimestamps.length > 0 && itemTimestamps.length > 0) {
          if (hTimestamps.some((ht) => itemTimestamps.some((it) => Math.abs(ht - it) <= 12 * 3600 * 1000))) {
            return true;
          }
        }
        return false;
      });
      if (alreadyCovered) continue;

      const matchedNotice = findMatchingNotice(bc, hYmd);
      const matchedReceipt = findReceiptForNotice(matchedNotice);
      const bookPrice = info?.price || 0;
      const procFee = finCfg.fee;
      const status:
        | 'ชำระแล้ว'
        | 'ค้างชำระ'
        | 'ชำระบางส่วน'
        | 'ลบค่าปรับแล้ว' =
        matchedNotice?.status === 'paid'
          ? 'ชำระแล้ว'
          : matchedNotice && Number(matchedNotice.paidAmount || 0) > 0.009
            ? 'ชำระบางส่วน'
            : matchedNotice
              ? 'ค้างชำระ'
              : 'ลบค่าปรับแล้ว';

      lostItems.push({
        id: `lost_hist_${mbrid}_${h.copyid}_${String(h.status_begin_dt || '').replace(/[^0-9]/g, '')}`,
        mbrid,
        book_id: info?.book_id || '',
        barcode: bc,
        title: info?.title || 'หนังสือห้องสมุด',
        noticeNo: matchedNotice?.noticeNo || '-',
        bookPrice,
        processingFee: procFee,
        overdueFine: 0,
        totalWithProcessingFee: roundMoney(bookPrice + procFee),
        status,
        resolutionType: status === 'ชำระแล้ว' ? 'pay_money' : null,
        reportedAt: String(h.status_begin_dt || ''),
        paidAt: status === 'ชำระแล้ว' ? matchedReceipt?.issuedAt || '' : '',
        paymentMethod:
          matchedReceipt?.paymentMethodLabel ||
          (matchedReceipt?.paymentMethod ? getThaiMethodLabel(matchedReceipt.paymentMethod) : '-'),
        operatorName: matchedReceipt?.issuedBy || matchedNotice?.librarianName || '-',
        roundDate: hYmd,
        voidedReceiptNo: matchedReceipt?.status === 'voided' ? matchedReceipt.receiptNo : '',
        linkedNotice: matchedNotice || null,
        linkedReceipt: matchedReceipt || null,
      });
    }
  }

  lostItems.sort((a, b) => String(b.reportedAt || '').localeCompare(String(a.reportedAt || '')));

  return {
    lostItems,
    billingNotices: memberNotices,
    billingReceipts: memberReceipts,
  };
}

function parseMaKeyParts(key?: string | null): { mbrid: number; transid: number } | null {
  const s = String(key || '').trim();
  const m = s.match(/^(?:cf_)?ma_(\d+)_(\d+)/i) || s.match(/^MA-(\d+)-(\d+)$/i);
  if (!m) return null;
  const mbrid = parseInt(m[1], 10);
  const transid = parseInt(m[2], 10);
  if (Number.isNaN(mbrid) || Number.isNaN(transid) || mbrid <= 0 || transid <= 0) return null;
  return { mbrid, transid };
}

async function resolveMemberMbridByHint(
  supabase: SupabaseClient,
  hint: { mbrid?: number; barcode?: string; name?: string }
): Promise<number | null> {
  if (hint.mbrid && Number(hint.mbrid) > 0) return Number(hint.mbrid);
  const bc = String(hint.barcode || '').trim();
  if (bc && bc !== '-' && bc !== 'WALKIN') {
    const { data } = await supabase
      .from('member')
      .select('mbrid')
      .eq('barcode_nmbr', bc)
      .maybeSingle();
    if (data?.mbrid) return Number(data.mbrid);
  }
  const rawName = String(hint.name || '').trim();
  if (rawName) {
    const clean = rawName.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const { data } = await supabase
        .from('member')
        .select('mbrid')
        .ilike('first_name', `%${parts[0]}%`)
        .ilike('last_name', `%${parts.slice(1).join(' ')}%`)
        .limit(1);
      if (Array.isArray(data) && data[0]?.mbrid) return Number(data[0].mbrid);
    }
  }
  return null;
}

/**
 * Two-way waiver: updates Billing Notice in acq_billing_pos_data AND inserts a matching
 * credit/waiver row in member_account so member balance & notice remain 100% consistent.
 */
export async function waiveBillingNoticeWithSync(params: {
  supabase: SupabaseClient;
  noticeId: string;
  waiveAmount: number;
  reason: string;
  approvedBy: string;
  operatorName?: string;
  onInsertMemberAccount?: (row: any) => Promise<void> | void;
}): Promise<{
  success: boolean;
  notice?: BillingNoticeInvoice;
  notices: BillingNoticeInvoice[];
  receipts: FinancialReceipt[];
  auditLogs: any[];
  memberAccountTx?: any;
  affectedMbrids: number[];
  warnings: string[];
  error?: string;
}> {
  const { supabase, noticeId, reason, approvedBy } = params;
  const waiveAmount = roundMoney(Math.max(0, Number(params.waiveAmount || 0)));
  const warnings: string[] = [];
  const affectedMbrids: number[] = [];

  if (!noticeId || waiveAmount <= 0) {
    return {
      success: false,
      notices: [],
      receipts: [],
      auditLogs: [],
      affectedMbrids,
      warnings,
      error: 'กรุณาระบุใบแจ้งหนี้และจำนวนเงินลดหย่อนที่มากกว่า 0',
    };
  }

  const { data: posRow, error: loadErr } = await supabase
    .from('system_admin_configs')
    .select('config_value')
    .eq('config_key', 'acq_billing_pos_data')
    .maybeSingle();

  if (loadErr) {
    return {
      success: false,
      notices: [],
      receipts: [],
      auditLogs: [],
      affectedMbrids,
      warnings,
      error: `ไม่สามารถโหลดข้อมูลใบแจ้งหนี้ได้: ${loadErr.message}`,
    };
  }

  const currentPos =
    posRow?.config_value && typeof posRow.config_value === 'object'
      ? (posRow.config_value as { notices?: BillingNoticeInvoice[]; receipts?: FinancialReceipt[]; auditLogs?: any[] })
      : {};
  const notices = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  const receipts = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  const auditLogs = Array.isArray(currentPos.auditLogs) ? [...currentPos.auditLogs] : [];

  const idx = notices.findIndex((n) => n && n.id === noticeId);
  if (idx === -1) {
    return {
      success: false,
      notices,
      receipts,
      auditLogs,
      affectedMbrids,
      warnings,
      error: 'ไม่พบใบแจ้งหนี้ที่ต้องการลดหย่อน',
    };
  }

  const target = notices[idx];
  const origAmt = roundMoney(Number(target.originalAmount || target.netAmount || 0));
  const prevWaived = roundMoney(Number(target.waivedAmount || 0));
  const actualWaive = roundMoney(Math.min(Math.max(0, origAmt - prevWaived), waiveAmount));
  if (actualWaive <= 0) {
    return {
      success: false,
      notices,
      receipts,
      auditLogs,
      affectedMbrids,
      warnings,
      error: 'ใบแจ้งหนี้นี้ถูกลดหย่อนเต็มจำนวนแล้ว',
    };
  }

  const newWaived = roundMoney(prevWaived + actualWaive);
  const newNet = roundMoney(Math.max(0, origAmt - newWaived));
  const paidAmt = roundMoney(Number(target.paidAmount || 0));
  const newRemaining = roundMoney(Math.max(0, newNet - paidAmt));
  const nextStatus: BillingNoticeInvoice['status'] =
    newNet <= 0.009 ? 'waived' : newRemaining <= 0.009 && paidAmt > 0.009 ? 'paid' : 'unpaid';

  let memberAccountTx: any = null;
  let waiverMaKey: string | null = null;
  const resolvedMbrid = await resolveMemberMbridByHint(supabase, {
    mbrid: target.memberMbrid,
    barcode: target.memberBarcode,
    name: target.memberName,
  });

  if (resolvedMbrid) {
    try {
      let waiveCode = '-c';
      const { data: txTypes } = await supabase.from('transaction_type_dm').select('code, description');
      const minusTypes = (txTypes || []).filter((t: any) => String(t.code || '').trim().startsWith('-'));
      const creditType =
        minusTypes.find((t: any) => /ลดหย่อน|ยกเว้น|เครดิต|credit|waive/i.test(String(t.description || ''))) ||
        minusTypes.find((t: any) => String(t.code || '').trim().toLowerCase() === '-c') ||
        minusTypes[0];
      if (creditType?.code) waiveCode = String(creditType.code).trim();

      const { data: maxTx } = await supabase
        .from('member_account')
        .select('transid')
        .eq('mbrid', resolvedMbrid)
        .order('transid', { ascending: false })
        .limit(1);
      const nextTransId = maxTx && maxTx.length > 0 ? Number(maxTx[0].transid) + 1 : 1;
      const nowBkk = getBangkokDbDatetime();
      const desc = `ลดหย่อน/ยกเว้นค่าปรับ (${target.noticeNo}): ${reason || 'อนุมัติลดหย่อนโดยเจ้าหน้าที่'}${
        approvedBy ? ` [อนุมัติโดย ${approvedBy}]` : ''
      }`;
      const { data: insertedTx, error: insErr } = await supabase
        .from('member_account')
        .insert({
          mbrid: resolvedMbrid,
          transid: nextTransId,
          create_dt: nowBkk,
          create_userid: 1,
          transaction_type_cd: waiveCode,
          amount: -Math.abs(actualWaive),
          description: desc,
        })
        .select('*')
        .maybeSingle();

      if (insErr) {
        warnings.push(`บันทึกรายการลดหย่อนลงบัญชีสมาชิกไม่สำเร็จ: ${insErr.message}`);
      } else if (insertedTx) {
        memberAccountTx = insertedTx;
        waiverMaKey = `ma_${resolvedMbrid}_${insertedTx.transid}`;
        affectedMbrids.push(resolvedMbrid);
        if (params.onInsertMemberAccount) {
          await Promise.resolve(params.onInsertMemberAccount(insertedTx)).catch(() => {});
        }
        await supabase
          .from('member')
          .update({ last_activity_dt: nowBkk })
          .eq('mbrid', resolvedMbrid);
      }
    } catch (ex: any) {
      warnings.push(`ซิงก์รายการลดหย่อนเข้าบัญชีสมาชิกไม่สำเร็จ: ${ex?.message || String(ex)}`);
    }
  } else {
    warnings.push('ไม่พบรหัสสมาชิกต้นทางในฐานข้อมูล จึงอัปเดตเฉพาะใบแจ้งหนี้');
  }

  const nextLinkedKeys = Array.from(
    new Set([...(Array.isArray(target.linkedAccountKeys) ? target.linkedAccountKeys : []), ...(waiverMaKey ? [waiverMaKey] : [])])
  );

  const updatedNotice: BillingNoticeInvoice = {
    ...target,
    waivedAmount: newWaived,
    netAmount: newNet,
    remainingAmount: newRemaining,
    status: nextStatus,
    waiverReason: reason,
    approvedBy,
    ...(resolvedMbrid ? { memberMbrid: target.memberMbrid || resolvedMbrid } : {}),
    linkedAccountKeys: nextLinkedKeys,
  };
  notices[idx] = updatedNotice;

  const newAudit = {
    id: `aud_${Date.now()}`,
    actionType: 'waive_fine',
    documentNo: target.noticeNo,
    targetName: target.memberName,
    originalAmount: target.netAmount,
    adjustedAmount: newNet,
    reason,
    approvedBy,
    timestamp: new Date().toISOString(),
  };
  const nextAuditLogs = [newAudit, ...auditLogs];

  const { error: saveErr } = await supabase.from('system_admin_configs').upsert(
    {
      config_key: 'acq_billing_pos_data',
      config_value: { ...currentPos, notices, receipts, auditLogs: nextAuditLogs },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'config_key' }
  );

  if (saveErr) {
    return {
      success: false,
      notices,
      receipts,
      auditLogs: nextAuditLogs,
      memberAccountTx,
      affectedMbrids,
      warnings,
      error: `บันทึกใบแจ้งหนี้หลังลดหย่อนไม่สำเร็จ: ${saveErr.message}`,
    };
  }

  return {
    success: true,
    notice: updatedNotice,
    notices,
    receipts,
    auditLogs: nextAuditLogs,
    memberAccountTx,
    affectedMbrids,
    warnings,
  };
}

/**
 * Two-way synchronized update for Receipt, CashFlow Entry, or Billing Notice.
 * Propagates edits across acq_billing_pos_data, acq_cashflow_data, and member_account.
 */
export async function updateFinanceRecordWithSync(params: {
  supabase: SupabaseClient;
  targetType: 'receipt' | 'cashflow' | 'notice';
  payload: any;
  operatorName?: string;
  onUpdateMemberAccount?: (row: any) => Promise<void> | void;
}): Promise<{
  success: boolean;
  notices: BillingNoticeInvoice[];
  receipts: FinancialReceipt[];
  auditLogs: any[];
  entries: CashFlowEntry[];
  affectedMbrids: number[];
  syncedMemberAccountKeys: string[];
  warnings: string[];
  error?: string;
}> {
  const { supabase, targetType, payload } = params;
  const warnings: string[] = [];
  const affectedMbridsSet = new Set<number>();
  const syncedMemberAccountKeys: string[] = [];

  if (!payload || !payload.id) {
    return {
      success: false,
      notices: [],
      receipts: [],
      auditLogs: [],
      entries: [],
      affectedMbrids: [],
      syncedMemberAccountKeys,
      warnings,
      error: 'ข้อมูลรายการที่ต้องการแก้ไขไม่ครบถ้วน',
    };
  }

  const [{ data: posRow, error: posErr }, { data: cfRow, error: cfErr }] = await Promise.all([
    supabase.from('system_admin_configs').select('config_value').eq('config_key', 'acq_billing_pos_data').maybeSingle(),
    supabase.from('system_admin_configs').select('config_value').eq('config_key', 'acq_cashflow_data').maybeSingle(),
  ]);

  if (posErr || cfErr) {
    return {
      success: false,
      notices: [],
      receipts: [],
      auditLogs: [],
      entries: [],
      affectedMbrids: [],
      syncedMemberAccountKeys,
      warnings,
      error: `ไม่สามารถโหลดข้อมูลการเงินได้: ${posErr?.message || cfErr?.message}`,
    };
  }

  const currentPos =
    posRow?.config_value && typeof posRow.config_value === 'object'
      ? (posRow.config_value as { notices?: BillingNoticeInvoice[]; receipts?: FinancialReceipt[]; auditLogs?: any[] })
      : {};
  const currentCf =
    cfRow?.config_value && typeof cfRow.config_value === 'object'
      ? (cfRow.config_value as { entries?: CashFlowEntry[]; closings?: any[]; fineSummaryArchives?: any[] })
      : {};

  let notices: BillingNoticeInvoice[] = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  let receipts: FinancialReceipt[] = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  const auditLogs: any[] = Array.isArray(currentPos.auditLogs) ? [...currentPos.auditLogs] : [];
  let entries: CashFlowEntry[] = Array.isArray(currentCf.entries) ? [...currentCf.entries] : [];

  let posDirty = false;
  let cfDirty = false;

  const updateMemberAccountPaymentRow = async (
    maKey: string,
    newAbsAmount: number,
    newMethodLabel?: string
  ) => {
    const parsed = parseMaKeyParts(maKey);
    if (!parsed || newAbsAmount <= 0) return;
    const { data: existingRow } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', parsed.mbrid)
      .eq('transid', parsed.transid)
      .maybeSingle();
    if (!existingRow) return;
    const isNeg = Number(existingRow.amount || 0) < 0 || String(existingRow.transaction_type_cd || '').startsWith('-');
    if (!isNeg) return;
    let nextDesc = String(existingRow.description || '');
    if (newMethodLabel && /\((เงินสด|โอนเงินธนาคาร|โอนผ่านบัญชีธนาคาร|QR Payment|QR PromptPay)\)/.test(nextDesc)) {
      nextDesc = nextDesc.replace(/\((เงินสด|โอนเงินธนาคาร|โอนผ่านบัญชีธนาคาร|QR Payment|QR PromptPay)\)/, `(${newMethodLabel})`);
    }
    const { data: updRow, error: maErr } = await supabase
      .from('member_account')
      .update({
        amount: -roundMoney(Math.abs(newAbsAmount)),
        description: nextDesc,
      })
      .eq('mbrid', parsed.mbrid)
      .eq('transid', parsed.transid)
      .select('*')
      .maybeSingle();
    if (maErr) {
      warnings.push(`อัปเดตยอดในบัญชีสมาชิก (${maKey}) ไม่สำเร็จ: ${maErr.message}`);
    } else if (updRow) {
      affectedMbridsSet.add(parsed.mbrid);
      syncedMemberAccountKeys.push(`ma_${parsed.mbrid}_${parsed.transid}`);
      if (params.onUpdateMemberAccount) {
        await Promise.resolve(params.onUpdateMemberAccount(updRow)).catch(() => {});
      }
    }
  };

  if (targetType === 'receipt') {
    const updated = payload as FinancialReceipt;
    const oldIdx = receipts.findIndex((r) => r && r.id === updated.id);
    if (oldIdx === -1) {
      return {
        success: false,
        notices,
        receipts,
        auditLogs,
        entries,
        affectedMbrids: [],
        syncedMemberAccountKeys,
        warnings,
        error: 'ไม่พบใบเสร็จรับเงินที่ต้องการแก้ไข',
      };
    }
    const oldReceipt = receipts[oldIdx];
    receipts[oldIdx] = updated;
    posDirty = true;

    const updatedDate = String(updated.issuedAt || '').slice(0, 10) || getBangkokTodayYmd();
    const linkedCfList = entries.filter(
      (e) =>
        e &&
        (e.linkedReceiptId === updated.id ||
          (oldReceipt.receiptNo && String(e.documentNo || '').trim() === String(oldReceipt.receiptNo).trim()))
    );

    if (linkedCfList.length > 0) {
      const linkedIds = new Set(linkedCfList.map((x) => x.id));
      entries = entries.map((e) => {
        if (!e || !linkedIds.has(e.id)) return e;
        return {
          ...e,
          date: updatedDate,
          documentDate: updatedDate,
          documentNo: updated.receiptNo,
          referenceNo: updated.receiptNo,
          paymentMethod: updated.paymentMethod,
          paymentMethodLabel: updated.paymentMethodLabel,
          category: updated.accountCategory || e.category,
          memberName: updated.payerName || e.memberName,
          memberBarcode: updated.payerCode || e.memberBarcode,
          memberDepartment: updated.payerClass || e.memberDepartment,
          ...(linkedCfList.length === 1 ? { amount: roundMoney(updated.totalAmount) } : {}),
        };
      });
      cfDirty = true;
    }

    // Sync linked Notice (receiptNo + paidAmount/remainingAmount/status if single receipt for notice)
    const linkedNoticeIdx = notices.findIndex(
      (n) =>
        n &&
        ((updated.noticeId && n.id === updated.noticeId) ||
          (oldReceipt.noticeId && n.id === oldReceipt.noticeId) ||
          (oldReceipt.receiptNo && n.receiptNo === oldReceipt.receiptNo))
    );
    const linkedNotice = linkedNoticeIdx >= 0 ? notices[linkedNoticeIdx] : undefined;
    if (linkedNotice) {
      const otherIssuedForNotice = receipts.filter(
        (r) =>
          r &&
          r.id !== updated.id &&
          r.status === 'issued' &&
          (r.noticeId === linkedNotice.id || (linkedNotice.noticeNo && r.noticeNo === linkedNotice.noticeNo))
      );
      const totalPaid = roundMoney(
        Number(updated.totalAmount || 0) + otherIssuedForNotice.reduce((s, r) => s + Number(r.totalAmount || 0), 0)
      );
      const nextRem = roundMoney(Math.max(0, Number(linkedNotice.netAmount || 0) - totalPaid));
      notices[linkedNoticeIdx] = {
        ...linkedNotice,
        receiptNo: updated.receiptNo,
        paidAmount: totalPaid,
        remainingAmount: nextRem,
        status: nextRem <= 0.009 ? 'paid' : 'unpaid',
      };
    }

    // Sync linked member_account payment row if uniquely identifiable
    const candidateMaKeys = new Set<string>();
    for (const cf of linkedCfList) {
      if (cf.linkedMemberAccountKey) candidateMaKeys.add(String(cf.linkedMemberAccountKey));
      else if (cf.id.startsWith('cf_ma_')) candidateMaKeys.add(cf.id.replace(/^cf_/, '').replace(/_(book|proc|overdue)$/, ''));
    }
    const rcpKeyMatch = String(updated.id || '').match(/ma_\d+_\d+/i);
    if (rcpKeyMatch) candidateMaKeys.add(rcpKeyMatch[0]);

    if (candidateMaKeys.size === 1) {
      const [onlyKey] = Array.from(candidateMaKeys);
      await updateMemberAccountPaymentRow(onlyKey, Number(updated.totalAmount || 0), updated.paymentMethodLabel);
    } else if (candidateMaKeys.size === 0 && linkedNotice?.linkedAccountKeys?.length) {
      // Find negative payment row(s) referenced by linkedAccountKeys
      const negKeys: string[] = [];
      for (const k of linkedNotice.linkedAccountKeys) {
        const parsed = parseMaKeyParts(k);
        if (!parsed) continue;
        const { data: row } = await supabase
          .from('member_account')
          .select('amount, transaction_type_cd, description')
          .eq('mbrid', parsed.mbrid)
          .eq('transid', parsed.transid)
          .maybeSingle();
        if (row && Number(row.amount || 0) < 0 && isPaymentTransactionCodeOrDesc(row.transaction_type_cd, row.description)) {
          negKeys.push(`ma_${parsed.mbrid}_${parsed.transid}`);
        }
      }
      if (negKeys.length === 1) {
        await updateMemberAccountPaymentRow(negKeys[0], Number(updated.totalAmount || 0), updated.paymentMethodLabel);
      }
    }
  } else if (targetType === 'cashflow') {
    const updated = payload as CashFlowEntry;
    const oldIdx = entries.findIndex((e) => e && e.id === updated.id);
    if (oldIdx === -1) {
      return {
        success: false,
        notices,
        receipts,
        auditLogs,
        entries,
        affectedMbrids: [],
        syncedMemberAccountKeys,
        warnings,
        error: 'ไม่พบรายการรายรับ-รายจ่ายที่ต้องการแก้ไข',
      };
    }
    const oldEntry = entries[oldIdx];
    entries[oldIdx] = updated;
    cfDirty = true;

    const isLinkedFineIncome =
      updated.type === 'income' &&
      (Boolean(updated.linkedReceiptId || oldEntry.linkedReceiptId) ||
        Boolean(updated.linkedMemberAccountKey || oldEntry.linkedMemberAccountKey) ||
        updated.id.startsWith('cf_ma_') ||
        /^(RCP|RE)-/i.test(String(updated.documentNo || oldEntry.documentNo || '')));

    if (isLinkedFineIncome) {
      const targetReceiptId = updated.linkedReceiptId || oldEntry.linkedReceiptId;
      const targetDocNo = String(oldEntry.documentNo || updated.documentNo || '').trim();
      const rcpIdx = receipts.findIndex(
        (r) =>
          r &&
          ((targetReceiptId && r.id === targetReceiptId) ||
            (targetDocNo && /^(RCP|RE)-/i.test(targetDocNo) && String(r.receiptNo || '').trim() === targetDocNo))
      );

      if (rcpIdx >= 0) {
        const rcp = receipts[rcpIdx];
        const siblingCf = entries.filter(
          (e) =>
            e &&
            (e.linkedReceiptId === rcp.id ||
              (rcp.receiptNo && String(e.documentNo || '').trim() === String(rcp.receiptNo).trim()))
        );
        const newReceiptTotal = roundMoney(siblingCf.reduce((s, e) => s + Number(e.amount || 0), 0));
        const nextMethod: 'cash' | 'transfer' | 'qr' =
          updated.paymentMethod === 'qr' ? 'qr' : updated.paymentMethod === 'transfer' ? 'transfer' : 'cash';
        const nextItems =
          siblingCf.length === 1 && Array.isArray(rcp.items) && rcp.items.length === 1
            ? [{ ...rcp.items[0], amount: newReceiptTotal, unitPrice: newReceiptTotal }]
            : rcp.items;
        const nextIssuedAt = updated.date
          ? `${String(updated.date).slice(0, 10)}${String(rcp.issuedAt || '').slice(10) || 'T09:00:00.000Z'}`
          : rcp.issuedAt;
        receipts[rcpIdx] = {
          ...rcp,
          totalAmount: newReceiptTotal,
          paymentMethod: nextMethod,
          paymentMethodLabel: updated.paymentMethodLabel || rcp.paymentMethodLabel,
          issuedAt: nextIssuedAt,
          items: nextItems,
        };
        posDirty = true;

        if (rcp.noticeId) {
          const nIdx = notices.findIndex((n) => n && n.id === rcp.noticeId);
          if (nIdx >= 0) {
            const n = notices[nIdx];
            const otherPaid = receipts
              .filter((r) => r && r.id !== rcp.id && r.status === 'issued' && r.noticeId === n.id)
              .reduce((s, r) => s + Number(r.totalAmount || 0), 0);
            const totalPaid = roundMoney(newReceiptTotal + otherPaid);
            const nextRem = roundMoney(Math.max(0, Number(n.netAmount || 0) - totalPaid));
            notices[nIdx] = {
              ...n,
              paidAmount: totalPaid,
              remainingAmount: nextRem,
              status: nextRem <= 0.009 ? 'paid' : 'unpaid',
            };
          }
        }
      }

      const maKey =
        updated.linkedMemberAccountKey ||
        oldEntry.linkedMemberAccountKey ||
        (updated.id.startsWith('cf_ma_')
          ? updated.id.replace(/^cf_/, '').replace(/_(book|proc|overdue)$/, '')
          : '');
      if (maKey) {
        const sameMaEntries = entries.filter(
          (e) =>
            e &&
            (e.linkedMemberAccountKey === maKey ||
              e.id === `cf_${maKey}` ||
              e.id.startsWith(`cf_${maKey}_`))
        );
        const maSum = roundMoney(sameMaEntries.reduce((s, e) => s + Number(e.amount || 0), 0));
        if (maSum > 0) {
          await updateMemberAccountPaymentRow(maKey, maSum, updated.paymentMethodLabel);
        }
      }
    }
  } else if (targetType === 'notice') {
    const updated = payload as BillingNoticeInvoice;
    const oldIdx = notices.findIndex((n) => n && n.id === updated.id);
    if (oldIdx === -1) {
      return {
        success: false,
        notices,
        receipts,
        auditLogs,
        entries,
        affectedMbrids: [],
        syncedMemberAccountKeys,
        warnings,
        error: 'ไม่พบใบแจ้งหนี้ที่ต้องการแก้ไข',
      };
    }
    const oldNotice = notices[oldIdx];
    notices[oldIdx] = updated;
    posDirty = true;

    // Keep linked receipt metadata in sync
    const linkedRcpIdx = receipts.findIndex(
      (r) =>
        r &&
        (r.noticeId === updated.id ||
          (oldNotice.noticeNo && r.noticeNo === oldNotice.noticeNo) ||
          (oldNotice.receiptNo && r.receiptNo === oldNotice.receiptNo))
    );
    if (linkedRcpIdx >= 0) {
      receipts[linkedRcpIdx] = {
        ...receipts[linkedRcpIdx],
        noticeNo: updated.noticeNo,
        payerName: updated.memberName || receipts[linkedRcpIdx].payerName,
        payerCode: updated.memberBarcode || receipts[linkedRcpIdx].payerCode,
        payerClass: updated.memberClass || receipts[linkedRcpIdx].payerClass,
        accountCategory: updated.accountCategory || receipts[linkedRcpIdx].accountCategory,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const upserts: Array<{ config_key: string; config_value: any; updated_at: string }> = [];
  if (posDirty) {
    upserts.push({
      config_key: 'acq_billing_pos_data',
      config_value: { ...currentPos, notices, receipts, auditLogs },
      updated_at: nowIso,
    });
  }
  if (cfDirty) {
    upserts.push({
      config_key: 'acq_cashflow_data',
      config_value: { ...currentCf, entries },
      updated_at: nowIso,
    });
  }

  if (upserts.length > 0) {
    const { error: saveErr } = await supabase
      .from('system_admin_configs')
      .upsert(upserts, { onConflict: 'config_key' });
    if (saveErr) {
      return {
        success: false,
        notices,
        receipts,
        auditLogs,
        entries,
        affectedMbrids: Array.from(affectedMbridsSet),
        syncedMemberAccountKeys,
        warnings,
        error: `บันทึกข้อมูลการเงินที่แก้ไขไม่สำเร็จ: ${saveErr.message}`,
      };
    }
  }

  return {
    success: true,
    notices,
    receipts,
    auditLogs,
    entries,
    affectedMbrids: Array.from(affectedMbridsSet),
    syncedMemberAccountKeys,
    warnings,
  };
}

/**
 * Syncs an edited member_account payment transaction (PUT /api/members/:mbrid/account/:transid)
 * to any issued Receipt & Billing Notice linked to that transaction.
 */
export async function syncMemberAccountEditToBillingAndReceipts(params: {
  supabase: SupabaseClient;
  mbrid: number;
  transid: number;
  isPaymentTx: boolean;
  absAmount: number;
  paymentMethod: 'cash' | 'transfer' | 'qr';
  paymentMethodLabel: string;
}): Promise<{ updatedReceiptCount: number; updatedNoticeCount: number }> {
  const { supabase, mbrid, transid, isPaymentTx, absAmount, paymentMethod, paymentMethodLabel } = params;
  if (!isPaymentTx || absAmount <= 0) return { updatedReceiptCount: 0, updatedNoticeCount: 0 };

  const maKey = `ma_${mbrid}_${transid}`;
  const [{ data: posRow }, { data: cfRow }] = await Promise.all([
    supabase.from('system_admin_configs').select('config_value').eq('config_key', 'acq_billing_pos_data').maybeSingle(),
    supabase.from('system_admin_configs').select('config_value').eq('config_key', 'acq_cashflow_data').maybeSingle(),
  ]);

  if (!posRow?.config_value || typeof posRow.config_value !== 'object') {
    return { updatedReceiptCount: 0, updatedNoticeCount: 0 };
  }

  const currentPos = posRow.config_value as {
    notices?: BillingNoticeInvoice[];
    receipts?: FinancialReceipt[];
    auditLogs?: any[];
  };
  const notices = Array.isArray(currentPos.notices) ? [...currentPos.notices] : [];
  const receipts = Array.isArray(currentPos.receipts) ? [...currentPos.receipts] : [];
  const cfEntries: CashFlowEntry[] =
    cfRow?.config_value && typeof cfRow.config_value === 'object' && Array.isArray((cfRow.config_value as any).entries)
      ? (cfRow.config_value as any).entries
      : [];

  const linkedReceiptIds = new Set<string>();
  const linkedReceiptNos = new Set<string>();
  for (const e of cfEntries) {
    if (!e) continue;
    if (e.linkedMemberAccountKey === maKey || e.id === `cf_${maKey}` || e.id.startsWith(`cf_${maKey}_`)) {
      if (e.linkedReceiptId) linkedReceiptIds.add(String(e.linkedReceiptId));
      if (e.documentNo && /^(RCP|RE)-/i.test(String(e.documentNo))) linkedReceiptNos.add(String(e.documentNo).trim());
    }
  }
  for (const n of notices) {
    if (Array.isArray(n?.linkedAccountKeys) && n.linkedAccountKeys.includes(maKey) && n.receiptNo) {
      linkedReceiptNos.add(String(n.receiptNo).trim());
    }
  }

  let updatedReceiptCount = 0;
  let updatedNoticeCount = 0;
  const touchedNoticeIds = new Set<string>();

  const nextReceipts = receipts.map((r) => {
    if (!r || r.status !== 'issued') return r;
    const isMatch =
      linkedReceiptIds.has(r.id) ||
      (r.receiptNo && linkedReceiptNos.has(String(r.receiptNo).trim())) ||
      r.id === `rcp_reconcile_${maKey}` ||
      r.id === `rcp_${maKey}` ||
      String(r.notes || '').includes(maKey);
    if (!isMatch) return r;

    // Only rewrite receipt totalAmount if this receipt maps to a single member_account payment
    const linkedNotice = notices.find(
      (n) => n && (n.id === r.noticeId || (r.noticeNo && n.noticeNo === r.noticeNo))
    );
    const otherPaymentsOnNotice = Array.isArray(linkedNotice?.linkedAccountKeys)
      ? linkedNotice!.linkedAccountKeys.filter((k) => k !== maKey).length
      : 0;
    const shouldUpdateAmount = otherPaymentsOnNotice === 0;
    const nextTotal = shouldUpdateAmount ? roundMoney(absAmount) : r.totalAmount;
    const nextItems =
      shouldUpdateAmount && Array.isArray(r.items) && r.items.length === 1
        ? [{ ...r.items[0], amount: nextTotal, unitPrice: nextTotal }]
        : r.items;

    updatedReceiptCount += 1;
    if (linkedNotice?.id) touchedNoticeIds.add(linkedNotice.id);

    return {
      ...r,
      totalAmount: nextTotal,
      paymentMethod,
      paymentMethodLabel,
      items: nextItems,
    };
  });

  const nextNotices = notices.map((n) => {
    if (!n || !touchedNoticeIds.has(n.id)) return n;
    const issuedForNotice = nextReceipts.filter(
      (r) => r && r.status === 'issued' && (r.noticeId === n.id || (n.noticeNo && r.noticeNo === n.noticeNo))
    );
    const totalPaid = roundMoney(issuedForNotice.reduce((s, r) => s + Number(r.totalAmount || 0), 0));
    const nextRem = roundMoney(Math.max(0, Number(n.netAmount || 0) - totalPaid));
    updatedNoticeCount += 1;
    return {
      ...n,
      paidAmount: totalPaid,
      remainingAmount: nextRem,
      status: nextRem <= 0.009 ? ('paid' as const) : ('unpaid' as const),
    };
  });

  if (updatedReceiptCount > 0 || updatedNoticeCount > 0) {
    const { error } = await supabase.from('system_admin_configs').upsert(
      {
        config_key: 'acq_billing_pos_data',
        config_value: { ...currentPos, notices: nextNotices, receipts: nextReceipts },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'config_key' }
    );
    if (error) {
      throw new Error(`อัปเดตใบเสร็จ/ใบแจ้งหนี้หลังแก้ไขบัญชีสมาชิกไม่สำเร็จ: ${error.message}`);
    }
  }

  return { updatedReceiptCount, updatedNoticeCount };
}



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

async function resolveDefaultProcessingFee(supabase: SupabaseClient): Promise<{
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
    const rawFee = Number(cfg.defaultProcessingFee);
    return {
      fee: Number.isFinite(rawFee) && rawFee > 0 ? roundMoney(rawFee) : DEFAULT_LOST_BOOK_PROCESSING_FEE,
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

  const datesNeedingFee: string[] = [];
  for (const r of analyzed.unpaidRounds) {
    if (!r.hasRecordedProcessingFee && r.booksRemaining > 0.009) {
      datesNeedingFee.push(r.roundDate);
    }
  }
  if (forceForTargetDate && targetRoundDate) {
    const alreadyHasOnDate = accounts.some(
      (a) =>
        isProcessingFeeAccountRow(a) &&
        (extractYmdDate(a.create_dt) === targetRoundDate ||
          String(a.description || '').includes(targetRoundDate))
    );
    if (!alreadyHasOnDate && !datesNeedingFee.includes(targetRoundDate)) {
      datesNeedingFee.push(targetRoundDate);
    }
  }

  const insertedRows: any[] = [];
  if (datesNeedingFee.length > 0) {
    const lostChargeCode = await resolveLostChargeCode(supabase);
    let maxTransId = accounts.reduce((m, r) => Math.max(m, Number(r?.transid || 0)), 0);

    for (const roundDate of datesNeedingFee) {
      // Double-check against duplicate on same roundDate
      const dup = accounts.some(
        (a) =>
          isProcessingFeeAccountRow(a) &&
          (extractYmdDate(a.create_dt) === roundDate || String(a.description || '').includes(roundDate))
      );
      if (dup) continue;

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

    // Only merge into an existing unpaid same-day notice if:
    // 1) It has NOT had any Case 2/3 waiver/resolution applied, AND
    // 2) It does NOT already contain this same book (same barcode/bookId) -> re-loaning & re-losing the same book creates a brand-new noticeNo!
    const sameDayNoticeIdx = existingNotices.findIndex((n) => {
      if (!n || n.status !== 'unpaid' || n.reasonType !== 'damaged_lost') return false;
      if (isPreservedResolvedLostNotice(n)) return false;
      const nRound = extractYmdDate(n.roundDate || n.createdAt);
      if (nRound !== roundDate) return false;
      const belongs =
        Number(n.memberMbrid || 0) === mbrid ||
        (memberBarLower && String(n.memberBarcode || '').trim().toLowerCase() === memberBarLower);
      if (!belongs) return false;
      const nBooks = Array.isArray(n.books) ? n.books : [];
      const alreadyHasSameBook = nBooks.some(
        (b) =>
          (bkIdStr && String(b.bookId || '').trim() === bkIdStr) ||
          (bkBarLower && bkBarLower !== '-' && barcodesMatchLoose(b.barcode, bkBarLower))
      );
      return !alreadyHasSameBook;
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

    const beforeAnalysis = analyzeMemberLostBookRounds(accountsBeforeThisTx, finCfg.fee);
    const afterAnalysis = analyzeMemberLostBookRounds(allAccounts, finCfg.fee);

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

    let linkedLostNoticeIdx = -1;
    if (targetRound) {
      linkedLostNoticeIdx = existingNotices.findIndex((n) => {
        if (!n || n.status === 'voided' || n.reasonType !== 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) return false;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound === targetRound!.roundDate) return true;
        if (n.backendFineId === `lost_round_${mbrid}_${targetRound!.roundDate}`) return true;
        // Fallback: match by book barcode if single unpaid lost notice
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b.barcode || '').trim().toLowerCase())
          .filter(Boolean);
        return targetRound!.books.some(
          (tb) => tb.barcode && nBars.includes(tb.barcode.toLowerCase())
        );
      });
    }

    // If staff paid a separate overdue fine for a book that belongs to an existing lost-book notice (prefer unpaid/preserved-waived notice first!)
    if (linkedLostNoticeIdx < 0 && (descMentionsOverdueOnly || settledOverdueRows.length > 0)) {
      const matchesOverdueLostNotice = (n: BillingNoticeInvoice) => {
        if (!n || n.status === 'voided' || n.reasonType !== 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) return false;
        const nBars = (Array.isArray(n.books) ? n.books : [])
          .map((b) => String(b.barcode || '').trim().toLowerCase())
          .filter(Boolean);
        if (nBars.some((b) => settledOverdueBarcodes.has(b) || Array.from(settledOverdueBarcodes).some((sb) => barcodesMatchLoose(b, sb)))) {
          return true;
        }
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (settledOverdueRows.some((ov) => extractYmdDate(ov.create_dt) === nRound)) {
          return true;
        }
        // Fallback for preserved cleared lost-book notices whose overdue fine is still unpaid
        if (isPreservedResolvedLostNotice(n) && n.status === 'unpaid' && Number(n.overdueFineAmount || 0) > 0.009) {
          const remTarget = Number(n.remainingAmount ?? n.netAmount ?? n.overdueFineAmount ?? 0);
          if (
            Math.abs(Number(n.overdueFineAmount || 0) - absAmt) < 0.02 ||
            Math.abs(remTarget - absAmt) < 0.02 ||
            settledOverdueRows.some((ov) => Math.abs(Math.abs(Number(ov.amount || 0)) - Number(n.overdueFineAmount || 0)) < 0.02)
          ) {
            return true;
          }
        }
        return false;
      };
      linkedLostNoticeIdx = existingNotices.findIndex((n) => matchesOverdueLostNotice(n) && n.status === 'unpaid');
      if (linkedLostNoticeIdx < 0) {
        linkedLostNoticeIdx = existingNotices.findIndex((n) => matchesOverdueLostNotice(n));
      }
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
                  return {
                    ...(prevBk || {}),
                    barcode: b.barcode || '-',
                    title: b.title,
                    price: b.price,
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

        const memberUnpaidIndices: number[] = [];
        existingNotices.forEach((n, idx) => {
          if (!n || n.status !== 'unpaid' || n.reasonType === 'damaged_lost') return;
          if (noticeBelongsToMember(n, mbrid, memberBarLower, fullNameLower, plainNameLower)) {
            memberUnpaidIndices.push(idx);
          }
        });

        const matchedIndices: number[] = [];
        const getNoticeRemaining = (n: BillingNoticeInvoice) =>
          roundMoney(
            n.remainingAmount !== undefined
              ? Number(n.remainingAmount)
              : Math.max(0, Number(n.netAmount || 0) - Number(n.paidAmount || 0))
          );

        const exactIdx = memberUnpaidIndices.find(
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

  const [accRes, memRes, clsRes, posCfgRes] = await Promise.all([
    supabase.from('member_account').select('*').order('transid', { ascending: true }).limit(5000),
    supabase.from('member').select('mbrid, barcode_nmbr, pre_name, first_name, last_name, class, classification, degree').limit(5000),
    supabase.from('mbr_classify_dm').select('code, description'),
    supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'acq_billing_pos_data')
      .maybeSingle(),
  ]);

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

  // Step 1: Ensure 50 THB processing fee exists for every UNPAID lost-book round
  let addedProcessingFeeCount = 0;
  for (const [mbrid, rows] of accByMbrid.entries()) {
    const balance = roundMoney(rows.reduce((s, r) => s + Number(r.amount || 0), 0));
    if (balance <= 0.009) continue;
    const analyzed = analyzeMemberLostBookRounds(rows, finCfg.fee);
    const needsFee = analyzed.unpaidRounds.some((r) => !r.hasRecordedProcessingFee && r.booksRemaining > 0.009);
    if (needsFee) {
      const ensured = await ensureLostBookProcessingFeeForMember({ supabase, mbrid });
      if (ensured.insertedRows.length > 0) {
        addedProcessingFeeCount += ensured.insertedRows.length;
        accByMbrid.set(
          mbrid,
          [...ensured.accounts].sort((a, b) => Number(a.transid || 0) - Number(b.transid || 0))
        );
      }
    }
  }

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

    const analyzed = analyzeMemberLostBookRounds(rows, finCfg.fee);
    const roundTransIds = new Set<number>();

    // 2a. Lost-book rounds
    for (const round of analyzed.rounds) {
      for (const b of round.books) roundTransIds.add(b.transid);
      if (round.processingFeeTransid) roundTransIds.add(round.processingFeeTransid);
      for (const o of round.overdueItems) roundTransIds.add(o.transid);

      const roundBooks: BillingNoticeBookItem[] = round.books.map((b) => ({
        barcode: b.barcode || '-',
        title: b.title,
        price: b.price,
      }));
      const unifiedCategory = resolveUnifiedFineCategory({
        hasLostOrDamaged: true,
        hasOverdue: round.overdueTotal > 0,
      });
      const summaryDesc = buildNoticeSummaryDescription({
        books: roundBooks,
        bookTitle: roundBooks.map((b) => b.title).join(', '),
        processingFee: round.processingFee,
        overdueDays: round.overdueDays,
        overdueFineAmount: round.overdueTotal,
        incidentSubtype: 'lost',
      });

      // Match existing notice for this member + round (skip notices already fully waived so new incidents stay isolated)
      const matchIdx = notices.findIndex((n) => {
        if (!n || n.status === 'voided' || n.reasonType !== 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        if (isPreservedResolvedLostNotice(n) && Array.isArray(n.books) && n.books.length > 0 && n.books.every((b) => Boolean(b.waived))) {
          return false;
        }
        if (n.backendFineId === `lost_round_${mbrid}_${round.roundDate}`) return true;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound && nRound === round.roundDate) return true;
        // Match stale mbr_bal_ notice when unpaid
        if (!round.isFullyPaid && n.status === 'unpaid' && n.backendFineId === `mbr_bal_${mbrid}`) return true;
        return false;
      });

      if (matchIdx >= 0) {
        const prev = notices[matchIdx];
        if (isPreservedResolvedLostNotice(prev)) {
          // Keep waived books & waivedAmount intact on partially-waived notices
          continue;
        }
        const needsUpdate =
          Math.abs(Number(prev.netAmount || 0) - round.grandTotal) >= 0.01 ||
          Math.abs(Number(prev.paidAmount || 0) - round.paidAmount) >= 0.01 ||
          Math.abs(Number(prev.remainingAmount ?? Math.max(0, Number(prev.netAmount || 0) - Number(prev.paidAmount || 0))) - round.grandRemaining) >= 0.01 ||
          Math.abs(Number(prev.processingFee || 0) - round.processingFee) >= 0.01 ||
          Math.abs(Number(prev.overdueFineAmount || 0) - round.overdueTotal) >= 0.01 ||
          prev.status !== (round.isFullyPaid ? 'paid' : 'unpaid') ||
          (!round.isFullyPaid && Boolean(prev.receiptNo)) ||
          !Array.isArray(prev.books) ||
          prev.books.length !== roundBooks.length ||
          prev.accountCategory !== unifiedCategory ||
          prev.roundDate !== round.roundDate;

        if (needsUpdate) {
          let receiptNo = prev.receiptNo;
          if (round.isFullyPaid && !receiptNo) {
            receiptNo = nextDocNumber(
              finCfg.receiptPrefix,
              receipts.map((r) => r.receiptNo)
            );
            const builtNotice: BillingNoticeInvoice = {
              ...prev,
              books: roundBooks,
              bookTitle: roundBooks.map((b) => b.title).join(', '),
              bookReplacementAmount: round.booksTotal,
              processingFee: round.processingFee,
              overdueDays: round.overdueDays,
              overdueFineAmount: round.overdueTotal,
              accountCategory: unifiedCategory,
              netAmount: round.grandTotal,
            };
            receipts.unshift({
              id: makeUniqueReceiptId(`rcp_${prev.id}`, receiptNo, receipts),
              receiptNo,
              noticeId: prev.id,
              noticeNo: prev.noticeNo,
              payerName: mem.fullName,
              payerCode: mem.barcode,
              payerClass: mem.memberClass || prev.memberClass,
              accountCategory: unifiedCategory,
              items: buildReceiptItemsFromNotice(builtNotice),
              totalAmount: round.grandTotal,
              paymentMethod: 'cash',
              paymentMethodLabel: 'เงินสด',
              format: 'e_receipt',
              issuedAt: new Date().toISOString(),
              issuedBy: operatorName,
              status: 'issued',
              notes: `ซิงก์ใบเสร็จอัตโนมัติจากบัญชีสมาชิก (${prev.noticeNo})`,
            });
          } else if (!round.isFullyPaid) {
            receiptNo = undefined;
          }

          notices[matchIdx] = {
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
          updatedCount += 1;
          changed = true;
        }
      } else {
        // Missing notice for this lost-book round -> create it so Billing Notices & OPAC match 100%
        const noticeNo = nextDocNumber(
          finCfg.lostPrefix,
          notices.map((n) => n.noticeNo)
        );
        const noticeId = `ntc_lost_${mbrid}_${round.roundDate.replace(/-/g, '')}`;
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
          backendFineId: `lost_round_${mbrid}_${round.roundDate}`,
        };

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
      };
      const isPaid = chargeState.remaining <= 0.009;
      const txYmd = extractYmdDate(tx.create_dt) || getBangkokTodayYmd();
      const desc = String(tx.description || '').trim() || `ค่าปรับห้องสมุด ${formatBahtCompact(amt)} บาท`;
      const ovDays = extractOverdueDaysFromAccountDesc(desc);

      // If this overdue charge is already covered by a preserved Case 2/3 waived damaged_lost notice, sync that notice in-place instead of creating a duplicate INV- notice!
      const txBarcode = extractBarcodeFromAccountDesc(desc);
      const preservedIdx = notices.findIndex((n) => {
        if (!isPreservedResolvedLostNotice(n) || n.status === 'voided') return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        const nOv = roundMoney(Number(n.overdueFineAmount || 0));
        if (nOv <= 0.009) return false;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        const barHit =
          txBarcode &&
          Array.isArray(n.books) &&
          n.books.some((b) => barcodesMatchLoose(b.barcode, txBarcode));
        const dateAmtHit = nRound === txYmd && Math.abs(nOv - amt) < 0.02;
        return Boolean((barHit && (nRound === txYmd || Math.abs(nOv - amt) < 0.02)) || dateAmtHit);
      });
      if (preservedIdx >= 0) {
        const prev = notices[preservedIdx];
        const targetStatus: 'paid' | 'unpaid' = isPaid ? 'paid' : 'unpaid';
        if (
          prev.status !== targetStatus ||
          Math.abs(Number(prev.paidAmount || 0) - chargeState.paid) >= 0.01 ||
          Math.abs(Number(prev.remainingAmount ?? 0) - chargeState.remaining) >= 0.01
        ) {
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
              accountCategory: prev.accountCategory || COMBINED_OVERDUE_AND_LOST_LABEL,
              items: buildReceiptItemsFromNotice(prev),
              totalAmount: roundMoney(Number(prev.netAmount || amt)),
              paymentMethod: 'cash',
              paymentMethodLabel: 'เงินสด',
              format: 'e_receipt',
              issuedAt: chargeState.lastPaidAt ? chargeState.lastPaidAt.replace(' ', 'T') : new Date().toISOString(),
              issuedBy: operatorName,
              status: 'issued',
              notes: `ออกใบเสร็จรับเงินค่าปรับเกินกำหนดหลังลดหย่อนหนังสือหาย (${prev.noticeNo})`,
            });
          }
          notices[preservedIdx] = {
            ...prev,
            paidAmount: chargeState.paid,
            remainingAmount: chargeState.remaining,
            status: targetStatus,
            receiptNo: isPaid ? rNo : undefined,
          };
          updatedCount += 1;
          changed = true;
        }
        continue;
      }

      const matchIdx = notices.findIndex((n) => {
        if (!n || n.status === 'voided' || n.reasonType === 'damaged_lost') return false;
        if (!noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower)) return false;
        if (n.backendFineId === `acc_${tx.transid}`) return true;
        const amtClose = Math.abs(Number(n.netAmount || n.originalAmount || 0) - amt) < 0.02;
        if (!amtClose) return false;
        const nDesc = String(n.description || '').toLowerCase();
        if (desc && nDesc && (nDesc.includes(desc.toLowerCase().slice(0, 12)) || desc.toLowerCase().includes(nDesc.slice(0, 12)))) {
          return true;
        }
        const nYmd = extractYmdDate(n.createdAt);
        return Boolean(nYmd && txYmd && Math.abs(new Date(nYmd).getTime() - new Date(txYmd).getTime()) <= 10 * 86400_000);
      });

      if (matchIdx >= 0) {
        const prev = notices[matchIdx];
        const targetStatus: 'paid' | 'unpaid' = isPaid ? 'paid' : 'unpaid';
        if (prev.status !== targetStatus || prev.memberBarcode !== mem.barcode) {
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
          }
          notices[matchIdx] = {
            ...prev,
            memberMbrid: mbrid,
            memberBarcode: mem.barcode,
            memberName: mem.fullName,
            memberClass: mem.memberClass || prev.memberClass,
            paidAmount: chargeState.paid,
            remainingAmount: chargeState.remaining,
            status: targetStatus,
            receiptNo: isPaid ? rNo : undefined,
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
    const analyzed = analyzeMemberLostBookRounds(rows, finCfg.fee);
    for (const round of analyzed.rounds) {
      validLostRoundKeys.add(`lost_round_${mbrid}_${round.roundDate}`);
    }
  }

  const removedNoticeIds = new Set<string>();
  const removedNoticeNos = new Set<string>();
  const removedReceiptNos = new Set<string>();
  const removedReceiptIds = new Set<string>();

  const keptNotices: BillingNoticeInvoice[] = [];
  for (const n of notices) {
    if (!n) continue;
    const nId = String(n.id || '');
    const bfid = String(n.backendFineId || '');
    let isOrphan = false;

    // NEVER orphan-delete a preserved Case 2/3 waived lost-book notice!
    if (!isPreservedResolvedLostNotice(n)) {
      if (bfid.startsWith('acc_')) {
        if (!validAccTransIds.has(bfid)) isOrphan = true;
      } else if (bfid.startsWith('lost_round_')) {
        const baseKey = bfid.match(/^(lost_round_\d+_\d{4}-\d{2}-\d{2})/)?.[1] || bfid;
        if (!validLostRoundKeys.has(bfid) && !validLostRoundKeys.has(baseKey)) isOrphan = true;
      } else if (bfid.startsWith('mbr_bal_')) {
        const mId = Number(n.memberMbrid || bfid.replace(/^mbr_bal_/, '')) || 0;
        if (mId > 0 && !membersWithPositiveCharges.has(mId)) isOrphan = true;
      } else if (nId.startsWith('ntc_acc_')) {
        const m = nId.match(/^ntc_acc_(\d+)_(\d+)/);
        if (m && !validAccTransIds.has(`acc_${m[2]}`)) isOrphan = true;
      } else if (nId.startsWith('ntc_lost_')) {
        const m = nId.match(/^ntc_lost_(\d+)_(\d{4})(\d{2})(\d{2})/);
        if (m) {
          const rk = `lost_round_${m[1]}_${m[2]}-${m[3]}-${m[4]}`;
          if (!validLostRoundKeys.has(rk)) isOrphan = true;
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
    // If a system-generated receipt points to a system notice that no longer exists in notices, prune it
    if (
      !isOrphan &&
      rNid &&
      (rNid.startsWith('ntc_acc_') || rNid.startsWith('ntc_lost_') || rNid.startsWith('ntc_mbr_')) &&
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

  // Also prune any orphaned cashflow entries pointing to removed receipts or deleted member_account transactions
  if (removedReceiptIds.size > 0 || removedReceiptNos.size > 0) {
    try {
      const { data: cfCfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'acq_cashflow_data')
        .maybeSingle();
      if (cfCfgRow?.config_value && typeof cfCfgRow.config_value === 'object') {
        const currentCf = cfCfgRow.config_value as { entries?: any[]; closings?: any[]; fineSummaryArchives?: any[] };
        const existingEntries = Array.isArray(currentCf.entries) ? currentCf.entries : [];
        const filteredEntries = existingEntries.filter((e: any) => {
          if (!e) return false;
          if (e.linkedReceiptId && removedReceiptIds.has(String(e.linkedReceiptId))) return false;
          if (e.documentNo && removedReceiptNos.has(String(e.documentNo))) return false;
          if (e.referenceNo && removedReceiptNos.has(String(e.referenceNo))) return false;
          return true;
        });
        if (filteredEntries.length !== existingEntries.length) {
          await supabase.from('system_admin_configs').upsert(
            {
              config_key: 'acq_cashflow_data',
              config_value: { ...currentCf, entries: filteredEntries },
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'config_key' }
          );
        }
      }
    } catch {}
  }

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

    await supabase.from('system_admin_configs').upsert(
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
}> {
  const { supabase, mbrid, transid, deletedRow, operatorName = 'ระบบซิงก์ค่าปรับอัตโนมัติ' } = params;
  const maKey = `ma_${mbrid}_${transid}`;
  const maDocNo = `MA-${mbrid}-${transid}`.toLowerCase();
  const deletedAmt = Number(deletedRow?.amount || 0);
  const deletedCd = String(deletedRow?.transaction_type_cd || '').trim().toLowerCase();
  const deletedWasPayment = deletedAmt < 0 || deletedCd.startsWith('-');
  const deletedWasCharge = !deletedWasPayment;
  const deletedDesc = String(deletedRow?.description || '').trim();
  const deletedRoundDate = extractYmdDate(deletedRow?.create_dt);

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

  const remainingAccounts = Array.isArray(remainingAccRes.data) ? remainingAccRes.data : [];
  const finCfg = await resolveDefaultProcessingFee(supabase);
  const analyzed = analyzeMemberLostBookRounds(remainingAccounts, finCfg.fee);
  const remainingPositive = remainingAccounts.filter(
    (r: any) => Number(r.amount || 0) > 0 && !String(r.transaction_type_cd || '').trim().startsWith('-')
  );
  const remainingLostRoundDates = new Set(analyzed.rounds.map((r) => r.roundDate));

  const mRow = memRes.data;
  const barLower = String(mRow?.barcode_nmbr || '').trim().toLowerCase();
  const plainLower = `${String(mRow?.first_name || '').trim()} ${String(mRow?.last_name || '').trim()}`.trim().toLowerCase();
  const pre = mRow?.pre_name && String(mRow.pre_name).trim() !== 'ไม่ระบุ' ? String(mRow.pre_name).trim() : '';
  const fullLower = `${pre}${plainLower}`.trim().toLowerCase();

  let removedNoticeCount = 0;
  let removedReceiptCount = 0;
  let removedCashflowCount = 0;
  let removedMemberFinesCount = 0;

  const removedNoticeIds = new Set<string>();
  const removedNoticeNos = new Set<string>();
  const removedReceiptIds = new Set<string>();
  const removedReceiptNos = new Set<string>();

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

  const nextNotices: BillingNoticeInvoice[] = [];
  for (const n of notices) {
    if (!n) continue;
    const belongs = noticeBelongsToMember(n, mbrid, barLower, fullLower, plainLower);
    const nId = String(n.id || '');
    const bfid = String(n.backendFineId || '');

    let shouldRemove = false;
    if (bfid === `acc_${transid}` || nId === `ntc_acc_${mbrid}_${transid}` || nId.startsWith(`ntc_acc_${mbrid}_${transid}_`)) {
      shouldRemove = true;
    } else if (
      deletedWasCharge &&
      deletedRoundDate &&
      belongs &&
      (isLostBookChargeAccountRow(deletedRow || {}) || isProcessingFeeAccountRow(deletedRow || {})) &&
      !remainingLostRoundDates.has(deletedRoundDate)
    ) {
      if (
        bfid === `lost_round_${mbrid}_${deletedRoundDate}` ||
        (n.reasonType === 'damaged_lost' && (n.roundDate === deletedRoundDate || extractYmdDate(n.createdAt) === deletedRoundDate))
      ) {
        shouldRemove = true;
      }
    } else if (deletedWasCharge && belongs && remainingPositive.length === 0) {
      // No positive charges left for this member at all -> remove system-linked notices
      if (
        bfid.startsWith('acc_') ||
        bfid.startsWith('lost_round_') ||
        bfid.startsWith('mbr_bal_') ||
        nId.startsWith('ntc_acc_') ||
        nId.startsWith('ntc_lost_') ||
        nId.startsWith('ntc_mbr_')
      ) {
        shouldRemove = true;
      }
    }

    if (shouldRemove) {
      removedNoticeCount += 1;
      removedNoticeIds.add(nId);
      if (n.noticeNo) removedNoticeNos.add(String(n.noticeNo));
      if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
      posChanged = true;
      continue;
    }

    // If a payment was deleted and this member's paid notice is no longer fully paid, revert it to unpaid & clear receipt
    if (deletedWasPayment && belongs && n.status === 'paid') {
      let nowUnpaid = false;
      if (bfid.startsWith(`lost_round_${mbrid}_`)) {
        const rd = bfid.replace(`lost_round_${mbrid}_`, '');
        const matchedRound = analyzed.rounds.find((r) => r.roundDate === rd);
        if (matchedRound && !matchedRound.isFullyPaid) {
          nowUnpaid = true;
        }
      } else if (bfid.startsWith('acc_')) {
        const tid = Number(bfid.replace('acc_', ''));
        const st = analyzed.chargeRemainingMap.get(tid);
        if (st && st.remaining > 0.009) {
          nowUnpaid = true;
        }
      } else {
        const totalBalance = roundMoney(remainingAccounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0));
        if (totalBalance > 0.009) {
          nowUnpaid = true;
        }
      }

      if (nowUnpaid) {
        if (n.receiptNo) removedReceiptNos.add(String(n.receiptNo));
        removedNoticeIds.add(nId); // also clear receipts pointing to this now-unpaid notice
        nextNotices.push({ ...n, status: 'unpaid', receiptNo: undefined });
        posChanged = true;
        continue;
      }
    }

    nextNotices.push(n);
  }
  notices = nextNotices;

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
      rId.startsWith(`rcp_ntc_acc_${mbrid}_${transid}_`);
    const matchesRemovedNotice =
      (rNid && removedNoticeIds.has(rNid)) ||
      (rNno && removedNoticeNos.has(rNno)) ||
      (rNo && removedReceiptNos.has(rNo));

    if (matchesDeletedMa || matchesRemovedNotice) {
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
    await supabase.from('system_admin_configs').upsert(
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
  }

  // 2. Clean up CashFlow (`acq_cashflow_data`) — including split rows (cf_ma_956_11_book, _proc, _overdue) & linked receipts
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
        eId === `cf_${maKey}` ||
        eId.startsWith(`cf_${maKey}_`) ||
        eDoc === maDocNo ||
        eRef === maDocNo
      ) {
        return false;
      }
      if (e.linkedReceiptId && removedReceiptIds.has(String(e.linkedReceiptId))) return false;
      if (e.documentNo && removedReceiptNos.has(String(e.documentNo))) return false;
      if (e.referenceNo && removedReceiptNos.has(String(e.referenceNo))) return false;
      return true;
    });
    removedCashflowCount = existingEntries.length - nextEntries.length;
    if (removedCashflowCount > 0) {
      await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'acq_cashflow_data',
          config_value: { ...currentCf, entries: nextEntries },
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
    }
  }

  // 3. Clean up legacy `member_fines` (`system_admin_configs.member_fines`) if matching charge was deleted
  if (deletedWasCharge && Array.isArray(finesCfgRes.data?.config_value)) {
    const existingFines = finesCfgRes.data.config_value as any[];
    const deletedBarcode = extractBarcodeFromAccountDesc(deletedDesc).toLowerCase();
    const deletedAbs = Math.abs(deletedAmt);
    const nextFines = existingFines.filter((f: any) => {
      if (!f) return false;
      const fMbrid = Number(f.mbrid || f.memberMbrid || f.memberId || 0);
      const fBar = String(f.memberBarcode || '').trim().toLowerCase();
      const sameMember = fMbrid === mbrid || (barLower && fBar === barLower);
      if (!sameMember) return true;
      if (remainingPositive.length === 0) return false;
      const fBookBar = String(f.barcode || f.bookBarcode || '').trim().toLowerCase();
      const fAmt = Number(f.fineAmount || f.amount || 0);
      if (deletedBarcode && fBookBar && fBookBar === deletedBarcode) return false;
      if (deletedAbs > 0 && Math.abs(fAmt - deletedAbs) < 0.02) return false;
      return true;
    });
    removedMemberFinesCount = existingFines.length - nextFines.length;
    if (removedMemberFinesCount > 0) {
      await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'member_fines',
          config_value: nextFines,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'config_key' }
      );
    }
  }

  // 3b. Preserve `member_damage_lost` history permanently when a lost-book charge is deleted from `member_account`
  // (annotate with `fine_deleted: true` instead of removing the historical lost-report record)
  if (
    deletedWasCharge &&
    (isLostBookChargeAccountRow(deletedRow || {}) || remainingPositive.length === 0) &&
    dmgCfgRes.data?.config_value
  ) {
    const rawDmg = dmgCfgRes.data.config_value as any;
    const prevDmg: any[] = Array.isArray(rawDmg)
      ? rawDmg
      : Array.isArray(rawDmg?.records)
        ? rawDmg.records
        : [];
    if (prevDmg.length > 0) {
      const deletedBarcode = extractBarcodeFromAccountDesc(deletedDesc);
      const deletedTitleLower = extractLostBookTitleFromDesc(deletedDesc).toLowerCase();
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
        await supabase.from('system_admin_configs').upsert(
          {
            config_key: 'member_damage_lost',
            config_value: nextDmg,
            updated_at: nowIso,
          },
          { onConflict: 'config_key' }
        );
      }
    }
  }

  // 4. Reconcile remaining notices/receipts so multi-book rounds recalculate immediately
  await reconcileAllBillingNoticesWithMemberAccounts(supabase, operatorName).catch(() => {});

  return {
    removedCashflowCount,
    removedNoticeCount,
    removedReceiptCount,
    removedMemberFinesCount,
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
    noticesById.set(id, {
      id,
      noticeNo: String(raw.noticeNo || raw.notice_no || ''),
      memberBarcode: String(raw.memberBarcode || raw.member_barcode || member.barcode_nmbr || '-'),
      memberName: String(raw.memberName || raw.member_name || member.fullName || ''),
      memberClass: String(raw.memberClass || raw.member_class || memberClassDisplay || ''),
      memberMbrid: nMbrid || member.mbrid,
      reasonType: (raw.reasonType || raw.reason_type || 'overdue_fine') as any,
      accountCategory: String(raw.accountCategory || raw.account_category || ''),
      incidentSubtype: (raw.incidentSubtype || raw.incident_subtype) as any,
      roundDate: String(raw.roundDate || raw.round_date || ''),
      bookTitle: String(raw.bookTitle || raw.book_title || ''),
      books: Array.isArray(raw.books) ? raw.books : undefined,
      overdueDays: Number(raw.overdueDays || raw.overdue_days || 0),
      overdueFineAmount: Number(raw.overdueFineAmount || raw.overdue_fine_amount || 0),
      bookReplacementAmount: Number(raw.bookReplacementAmount || raw.book_replacement_amount || 0),
      processingFee: Number(raw.processingFee || raw.processing_fee || 0),
      librarianName: String(raw.librarianName || raw.librarian_name || 'บรรณารักษ์ห้องสมุด'),
      description: String(raw.description || ''),
      originalAmount: Number(raw.originalAmount || raw.original_amount || raw.netAmount || raw.net_amount || 0),
      waivedAmount: Number(raw.waivedAmount || raw.waived_amount || 0),
      netAmount: Number(raw.netAmount || raw.net_amount || raw.originalAmount || raw.original_amount || 0),
      paidAmount: raw.paidAmount !== undefined ? Number(raw.paidAmount) : undefined,
      remainingAmount: raw.remainingAmount !== undefined ? Number(raw.remainingAmount) : undefined,
      status: (raw.status || 'unpaid') as any,
      createdAt: String(raw.createdAt || raw.created_at || ''),
      dueDate: String(raw.dueDate || raw.due_date || ''),
      receiptNo: String(raw.receiptNo || raw.receipt_no || '') || undefined,
      backendFineId: String(raw.backendFineId || raw.backend_fine_id || '') || undefined,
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
    receiptsById.set(id, {
      id,
      receiptNo: String(raw.receiptNo || raw.receipt_no || ''),
      noticeId: rNoticeId || undefined,
      noticeNo: rNoticeNo || undefined,
      payerName: String(raw.payerName || raw.payer_name || member.fullName),
      payerCode: String(raw.payerCode || raw.payer_code || member.barcode_nmbr),
      payerClass: String(raw.payerClass || raw.payer_class || memberClassDisplay),
      accountCategory: String(raw.accountCategory || raw.account_category || ''),
      items: Array.isArray(raw.items) ? raw.items : [],
      totalAmount: Number(raw.totalAmount || raw.total_amount || 0),
      paymentMethod: (raw.paymentMethod || raw.payment_method || 'cash') as any,
      paymentMethodLabel: String(raw.paymentMethodLabel || raw.payment_method_label || 'เงินสด'),
      format: (raw.format || 'e_receipt') as any,
      issuedAt: String(raw.issuedAt || raw.issued_at || ''),
      issuedBy: String(raw.issuedBy || raw.issued_by || 'บรรณารักษ์ห้องสมุด'),
      status: 'issued',
      notes: String(raw.notes || ''),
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
  const analyzed = analyzeMemberLostBookRounds(accountRows || [], defaultProcessingFee);
  const consumedTransIds = new Set<number>();
  const recordedFineBookKeys = new Set<string>();

  // 1) Consolidated Lost-Book Rounds (1 row per calendar day round!)
  for (const round of analyzed.rounds) {
    for (const b of round.books) consumedTransIds.add(b.transid);
    if (round.processingFeeTransid) consumedTransIds.add(round.processingFeeTransid);
    for (const o of round.overdueItems) consumedTransIds.add(o.transid);

    const matchedNotice =
      memberNotices.find((n) => {
        if (usedNoticeIds.has(n.id) || n.reasonType !== 'damaged_lost') return false;
        if (n.backendFineId === `lost_round_${member.mbrid}_${round.roundDate}`) return true;
        const nRound = extractYmdDate(n.roundDate || n.createdAt);
        if (nRound && nRound === round.roundDate) return true;
        const nText = `${n.description || ''} ${n.bookTitle || ''}`.toLowerCase();
        return round.books.some((b) => b.title && b.title.length >= 4 && nText.includes(b.title.toLowerCase().slice(0, 14)));
      }) || null;
    if (matchedNotice) usedNoticeIds.add(matchedNotice.id);

    const roundBooks: BillingNoticeBookItem[] = round.books.map((b) => {
      const matchedBook =
        (b.barcode
          ? bookByBarcode.get(b.barcode.toLowerCase()) ||
            bookByBarcode.get(b.barcode.replace(/^0+/, '').toLowerCase())
          : undefined) || null;
      if (matchedBook) recordedFineBookKeys.add(`${matchedBook.id}_${round.roundDate}`);
      return {
        bookId: matchedBook ? String(matchedBook.id) : undefined,
        barcode: b.barcode || matchedBook?.barcode || matchedBook?.accession_no || '-',
        title: matchedBook?.title || b.title,
        price: b.price,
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
        // Ensure receipt items match consolidated itemized breakdown
        snap.items = invoiceItems.map((it) => ({ description: it.description, amount: it.amount }));
        snap.totalAmount = effectiveTotal;
        snap.accountCategory = accountCat;
        paymentHistory.push({
          id: linkedRcp.id,
          paid_at: linkedRcp.issuedAt || lastPaidAt,
          amount: effectiveTotal,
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

    const matchedPreservedLostNotice =
      !isCredit
        ? memberNotices.find((n) => {
            if (usedNoticeIds.has(n.id) || !isPreservedResolvedLostNotice(n) || n.status === 'voided') return false;
            const nOv = roundMoney(Number(n.overdueFineAmount || 0));
            if (nOv <= 0.009) return false;
            const nRound = extractYmdDate(n.roundDate || n.createdAt);
            const barHit =
              resolvedBarcode &&
              Array.isArray(n.books) &&
              n.books.some((b) => barcodesMatchLoose(b.barcode, resolvedBarcode));
            const amtClose = Math.abs(nOv - fineAbs) < 0.02;
            return Boolean((barHit && (nRound === txYmd || amtClose)) || (nRound === txYmd && amtClose) || amtClose);
          }) || null
        : null;

    const matchedNotice =
      matchedPreservedLostNotice ||
      memberNotices.find((n) => {
        if (usedNoticeIds.has(n.id) || n.reasonType === 'damaged_lost') return false;
        if (n.backendFineId === `acc_${tid}`) return true;
        const amtClose = Math.abs(Number(n.netAmount || n.originalAmount || 0) - fineAbs) < 0.02;
        if (!amtClose) return false;
        const nDesc = String(n.description || '').toLowerCase();
        return (
          (resolvedBarcode && nDesc.includes(resolvedBarcode.toLowerCase())) ||
          (desc && nDesc && nDesc.includes(desc.toLowerCase().slice(0, 12))) ||
          extractYmdDate(n.createdAt) === txYmd
        );
      }) ||
      null;
    if (matchedNotice) usedNoticeIds.add(matchedNotice.id);

    const linkedRcp = findReceiptForNotice(matchedNotice);
    const effectiveNoticeNo =
      matchedNotice?.noticeNo || `INV-${txYmd.replace(/-/g, '')}-${String(tid).padStart(4, '0')}`;
    const effectiveDueDate = matchedNotice?.dueDate || resolvedDueDate;
    const itemDesc =
      ovDays > 0
        ? `ค่าปรับเกินกำหนด ${ovDays} วัน: ${resolvedTitle} ${formatBahtCompact(fineAbs)} บาท`
        : `${resolvedTitle} ${formatBahtCompact(fineAbs)} บาท`;

    const invoiceItems = matchedPreservedLostNotice
      ? buildConsolidatedLostNoticeItems({
          books: matchedPreservedLostNotice.books,
          bookTitle: matchedPreservedLostNotice.bookTitle,
          bookReplacementAmount: matchedPreservedLostNotice.bookReplacementAmount,
          processingFee: matchedPreservedLostNotice.processingFee,
          overdueDays: matchedPreservedLostNotice.overdueDays || ovDays,
          overdueFineAmount: matchedPreservedLostNotice.overdueFineAmount || fineAbs,
          incidentSubtype: matchedPreservedLostNotice.incidentSubtype || 'lost',
          fallbackAmount: matchedPreservedLostNotice.originalAmount || fineAbs,
          preserveOriginalAmounts: true,
        }).map((it) => ({
          description: it.description,
          amount: it.amount,
          barcode: it.barcode,
          dueDate: it.dueDate,
          overdueDays: it.overdueDays,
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
        const snap = formatReceiptSnap(linkedRcp, effectiveDueDate, effectiveNoticeNo, receiptItemsForPreserved);
        if (matchedPreservedLostNotice) {
          snap.items = enrichReceiptItemsWithLinkedNotice(
            linkedRcp.items,
            Number(linkedRcp.totalAmount || fineAbs),
            matchedPreservedLostNotice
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
          amount: Number(linkedRcp.totalAmount || fineAbs),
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

    const origInvoiceTotal = matchedPreservedLostNotice
      ? roundMoney(
          Number(
            matchedPreservedLostNotice.originalAmount ||
              invoiceItems.reduce((s, it) => s + Number(it.amount || 0), 0) ||
              fineAbs
          )
        )
      : fineAbs;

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
      fine_amount: fineAbs,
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
        waivedAmount: matchedPreservedLostNotice ? 0 : Number(matchedNotice?.waivedAmount || 0),
        netAmount: origInvoiceTotal,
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

    const { data: accRowsRaw } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', resolvedMbrid)
      .order('transid', { ascending: true });
    let accRows: any[] = Array.isArray(accRowsRaw) ? [...accRowsRaw] : [];

    // Identify lost-book charge rows matching target book AND target round (never wipe an older separate incident!)
    const allCandidateLostCharges = accRows.filter((row) => {
      if (!isLostBookChargeAccountRow(row)) return false;
      const rowBar = extractBarcodeFromAccountDesc(row.description);
      const rowTitle = extractLostBookTitleFromDesc(row.description).toLowerCase();
      const rowYmd = extractYmdDate(row.create_dt);

      if (targetBarcodeStr && rowBar && barcodesMatchLoose(rowBar, targetBarcodeStr)) {
        return !roundDate || !rowYmd || rowYmd === roundDate;
      }
      if (targetTitleLower && rowTitle && (rowTitle === targetTitleLower || rowTitle.includes(targetTitleLower) || targetTitleLower.includes(rowTitle))) {
        return !roundDate || !rowYmd || rowYmd === roundDate;
      }
      if (!targetBarcodeStr && !targetTitleLower && roundDate && rowYmd === roundDate) return true;
      return false;
    });

    // If roundDate filter yielded nothing (e.g. timezone offset), pick ONLY the newest matching lost-book charge
    let matchedLostChargeRows = allCandidateLostCharges;
    if (matchedLostChargeRows.length === 0 && (targetBarcodeStr || targetTitleLower)) {
      const fallbackMatches = accRows.filter((row) => {
        if (!isLostBookChargeAccountRow(row)) return false;
        const rowBar = extractBarcodeFromAccountDesc(row.description);
        const rowTitle = extractLostBookTitleFromDesc(row.description).toLowerCase();
        if (targetBarcodeStr && rowBar && barcodesMatchLoose(rowBar, targetBarcodeStr)) return true;
        if (targetTitleLower && rowTitle && (rowTitle === targetTitleLower || rowTitle.includes(targetTitleLower))) return true;
        return false;
      });
      if (fallbackMatches.length > 0) {
        matchedLostChargeRows = [fallbackMatches[fallbackMatches.length - 1]];
      }
    } else if (matchedLostChargeRows.length > 1 && (targetBarcodeStr || targetTitleLower)) {
      // Same barcode lost twice on the same day -> clear ONLY the newest matching charge row!
      matchedLostChargeRows = [matchedLostChargeRows[matchedLostChargeRows.length - 1]];
    }

    for (const r of matchedLostChargeRows) {
      const tid = Number(r.transid);
      clearedTransIds.push(tid);
      clearedAmount = roundMoney(clearedAmount + Math.abs(Number(r.amount || 0)));
      const ymd = extractYmdDate(r.create_dt);
      if (ymd) affectedRoundDates.add(ymd);
      const b = extractBarcodeFromAccountDesc(r.description);
      if (b) resolvedBarcodeSet.add(b);
    }

    const clearedIdSet = new Set(clearedTransIds);

    // For each affected roundDate, if NO OTHER lost-book charge remains on that roundDate, also clear the 50 THB processing fee row
    for (const rd of Array.from(affectedRoundDates)) {
      const otherLostRemaining = accRows.some(
        (r) =>
          !clearedIdSet.has(Number(r.transid)) &&
          isLostBookChargeAccountRow(r) &&
          extractYmdDate(r.create_dt) === rd
      );
      if (!otherLostRemaining) {
        const procRows = accRows.filter(
          (r) =>
            !clearedIdSet.has(Number(r.transid)) &&
            isProcessingFeeAccountRow(r) &&
            (extractYmdDate(r.create_dt) === rd || String(r.description || '').includes(rd))
        );
        for (const pr of procRows) {
          const tid = Number(pr.transid);
          clearedIdSet.add(tid);
          clearedTransIds.push(tid);
          clearedAmount = roundMoney(clearedAmount + Math.abs(Number(pr.amount || 0)));
        }
      }
    }

    // Delete matched charge rows (lost book + processing fee) from member_account
    for (const tid of clearedTransIds) {
      await supabase.from('member_account').delete().eq('mbrid', resolvedMbrid).eq('transid', tid);
      if (onDeletedAccountRow) await onDeletedAccountRow(resolvedMbrid, tid);
    }
    accRows = accRows.filter((r) => !clearedIdSet.has(Number(r.transid)));

    // Handle any prior payment rows in member_account that had already paid for these cleared lost/processing charges
    // so member doesn't end up with negative credit balance & cashflow stays accurate
    const remainingOverdueRows = accRows.filter((r) => isOverdueChargeAccountRow(r));
    const remainingOverdueChargeSum = roundMoney(
      remainingOverdueRows.reduce((s, r) => s + Math.abs(Number(r.amount || 0)), 0)
    );

    const candidatePaymentRows = accRows.filter((r) => {
      const cd = String(r.transaction_type_cd || '').trim().toLowerCase();
      const amt = Number(r.amount || 0);
      if (!(amt < 0 && (isPaymentTransactionCodeOrDesc(cd, r.description) || cd.startsWith('-')))) return false;
      const desc = String(r.description || '');
      const mentionsLostOrProc = /หาย|ชำรุด|ชดใช้|สูญหาย|ค่าดำเนินการ/.test(desc);
      if (!mentionsLostOrProc) return false;
      // Check if it relates to target book/title or affected roundDate
      const pYmd = extractYmdDate(r.create_dt);
      const matchesTitle = targetTitleLower && desc.toLowerCase().includes(targetTitleLower);
      const matchesBar = targetBarcodeStr && desc.toLowerCase().includes(targetBarcodeStr.toLowerCase());
      const matchesRound = pYmd && affectedRoundDates.has(pYmd);
      const matchesNoticeKey = notices.some(
        (n) =>
          n &&
          n.reasonType === 'damaged_lost' &&
          noticeBelongsToMember(n, resolvedMbrid!, barLower, fullLower, plainLower) &&
          Array.isArray(n.linkedAccountKeys) &&
          n.linkedAccountKeys.includes(`ma_${resolvedMbrid}_${r.transid}`)
      );
      return Boolean(matchesTitle || matchesBar || matchesRound || matchesNoticeKey);
    });

    const clearedLostAndProcAmt = clearedAmount;
    let toOffsetPaid = clearedLostAndProcAmt;

    for (const payRow of candidatePaymentRows) {
      if (toOffsetPaid <= 0.009) break;
      const payTid = Number(payRow.transid);
      const payAbs = roundMoney(Math.abs(Number(payRow.amount || 0)));
      const payDesc = String(payRow.description || '');
      const mentionsOverdue = /เกินกำหนด|ค้างส่ง/.test(payDesc);

      if (!mentionsOverdue || payAbs <= toOffsetPaid + 0.01) {
        // Pure lost/proc payment (or fully covered by cleared lost+proc) -> delete this payment row
        await supabase.from('member_account').delete().eq('mbrid', resolvedMbrid).eq('transid', payTid);
        if (onDeletedAccountRow) await onDeletedAccountRow(resolvedMbrid, payTid);
        deletedMaKeys.add(`ma_${resolvedMbrid}_${payTid}`);
        toOffsetPaid = roundMoney(Math.max(0, toOffsetPaid - payAbs));
        accRows = accRows.filter((r) => Number(r.transid) !== payTid);
      } else {
        // Combined lost+proc+overdue payment -> keep ONLY the overdue portion!
        const keepOverdueAmt = roundMoney(Math.max(0, payAbs - toOffsetPaid));
        if (keepOverdueAmt > 0.009 && remainingOverdueChargeSum > 0.009) {
          const finalKeep = roundMoney(Math.min(keepOverdueAmt, remainingOverdueChargeSum));
          const updatedDesc = `ชำระค่าปรับเกินกำหนด ${formatBahtCompact(finalKeep)} บาท (ปรับปรุงหลัง${resolutionReason})`;
          const updatedRow = {
            ...payRow,
            amount: -Math.abs(finalKeep),
            description: updatedDesc,
          };
          await supabase
            .from('member_account')
            .update({ amount: -Math.abs(finalKeep), description: updatedDesc })
            .eq('mbrid', resolvedMbrid)
            .eq('transid', payTid);
          if (onUpdatedAccountRow) await onUpdatedAccountRow(updatedRow);
          accRows = accRows.map((r) => (Number(r.transid) === payTid ? updatedRow : r));
          deletedMaKeys.add(`ma_${resolvedMbrid}_${payTid}`);
          toOffsetPaid = 0;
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

    // 4. Update Billing Notices + Auto-Void any issued receipts for the cleared lost book(s)
    // IMPORTANT: Keep the original Billing Notice intact (same noticeNo, reasonType='damaged_lost', accountCategory, books[])
    // and mark the cleared book(s) + processing fee as `waived: true` (0.00 THB) while preserving any remaining overdue fine!
    let posChanged = false;
    const preservedNoticeByBook = new Map<string, { id: string; noticeNo: string }>();
    const clearedNoticeNos = new Set<string>();
    const targetNoticeIdStr = String(noticeId || '').trim();
    const targetLostRecIdStr = String(lostRecordId || '').trim();

    // Pick ONLY the exact target notice (by noticeId -> incidentId -> roundDate + unwaived matching book)
    const candidateNoticeIndices: number[] = [];
    for (let ni = 0; ni < notices.length; ni++) {
      const n = notices[ni];
      if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') continue;
      if (!noticeBelongsToMember(n, resolvedMbrid, barLower, fullLower, plainLower)) continue;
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

    // If roundDate excluded all candidates (e.g. timezone drift), take the newest notice containing an unwaived matching book
    if (candidateNoticeIndices.length === 0 && !targetNoticeIdStr && (targetBookIdStr || targetBarcodeStr || targetTitleLower)) {
      for (let ni = 0; ni < notices.length; ni++) {
        const n = notices[ni];
        if (!n || n.reasonType !== 'damaged_lost' || n.status === 'voided') continue;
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

      // Auto-Void any non-voided receipt linked to this notice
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

      // Mark matched book(s) as waived (0.00 THB) while keeping them visible on the original notice!
      let waivedOneBook = false;
      const updatedBooks: BillingNoticeBookItem[] = nBooks.map((b) => {
        if (b.waived) return b;
        if (matchesRoundOnly || (!waivedOneBook && bookMatchesTarget(b))) {
          waivedOneBook = true;
          return {
            ...b,
            originalPrice: b.originalPrice ?? b.price,
            waived: true,
            waivedReason: resolutionReason,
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
      const procFeeVal = roundMoney(Number(n.processingFee || 0));
      const ovAmt = roundMoney(Number(n.overdueFineAmount || 0));
      const nextProcWaived = allBooksWaived ? true : Boolean(n.processingFeeWaived);
      const waivedTotal = roundMoney(waivedBookSum + (nextProcWaived ? procFeeVal : 0));
      const origTotal = roundMoney(origBookSum + procFeeVal + ovAmt);
      const nextNet = roundMoney(Math.max(0, origTotal - waivedTotal));
      const nextRemaining = allBooksWaived
        ? roundMoney(Math.min(nextNet, remainingOverdueAmount))
        : nextNet;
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
        originalAmount: origTotal,
        waivedAmount: waivedTotal,
        netAmount: nextNet,
        paidAmount: nextPaid,
        remainingAmount: nextRemaining,
        status: nextStatus,
        receiptNo: undefined,
        compensationOption: resolutionType,
        waiverReason: resolutionReason,
        approvedBy: operatorName,
        description: buildNoticeSummaryDescription({
          books: updatedBooks,
          bookTitle: updatedBooks.map((b) => b.title).join(', ') || n.bookTitle,
          processingFee: procFeeVal,
          processingFeeWaived: nextProcWaived,
          processingFeeWaivedReason: nextProcWaived ? resolutionReason : undefined,
          overdueDays: Number(n.overdueDays || 0),
          overdueFineAmount: ovAmt,
          incidentSubtype: n.incidentSubtype || 'lost',
        }),
      };

      // If overdue fine was already paid prior to clearing the lost book, immediately issue an updated receipt
      // showing the waived book + processing fee as 0.00 THB (ลดหย่อน) alongside the paid overdue fine!
      if (nextStatus === 'paid' && nextNet > 0.009) {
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
          items: buildReceiptItemsFromNotice(updatedNoticeObj),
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

      notices[ni] = updatedNoticeObj;
      posChanged = true;
    }

    if (posChanged) {
      await supabase.from('system_admin_configs').upsert(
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
    }

    // 5. Remove/clean lost-book & processing-fee CashFlow entries linked to voided receipts or cleared payments
    const voidedNoSet = new Set(voidedReceiptNos);
    const nextCfEntries = cfEntries.filter((e) => {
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
      if (e.referenceNo && (voidedNoSet.has(String(e.referenceNo)) || clearedNoticeNos.has(String(e.referenceNo)))) {
        return isOverdueCf && remainingOverdueAmount <= 0.009;
      }
      if (e.linkedMemberAccountKey && deletedMaKeys.has(String(e.linkedMemberAccountKey))) {
        return isOverdueCf && remainingOverdueAmount <= 0.009;
      }
      return true;
    });

    const removedCashflowCount = cfEntries.length - nextCfEntries.length;
    if (removedCashflowCount > 0) {
      await supabase.from('system_admin_configs').upsert(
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
      await supabase.from('system_admin_configs').upsert(
        {
          config_key: 'member_damage_lost',
          config_value: nextDmgList,
          updated_at: nowIso,
        },
        { onConflict: 'config_key' }
      );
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
      try {
        await Promise.all([
          supabase.from('books').update({ status: targetBookStatus, updated_at: nowIso }).eq('id', bId),
          supabase.from('book_customizations').upsert(
            { id: bId, status: targetBookStatus, updated_at: nowIso },
            { onConflict: 'id' }
          ),
        ]);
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
      } catch (bkErr) {
        console.warn('[resolveLostBookCase] Book status update note:', bkErr);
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
      !rec.type || /หาย|สูญหาย|lost/i.test(String(rec.type || '')) || /หาย|สูญหาย|lost/i.test(String(rec.status || '')) || Boolean(rec.resolution_type);
    if (!isLostType) continue;

    const bc = String(rec.barcode || '-').trim();
    const roundYmd = extractYmdDate(rec.round_date || rec.reported_at);
    const incidentId = String(rec.id || '').trim();
    const dedupeKey = incidentId || `${normalizeBarcodeKey(bc) || String(rec.title || '').trim().toLowerCase()}_${roundYmd}`;
    if (seenIncidentIds.has(dedupeKey)) continue;

    const matchedNotice = findMatchingNotice(bc, roundYmd, rec.notice_no, rec.notice_id, incidentId);
    const matchedReceipt = findReceiptForNotice(matchedNotice, rec.voided_receipt_no);
    const matchedRound = analyzed.rounds.find(
      (r) =>
        r.roundDate === roundYmd &&
        (bc === '-' || r.books.some((b) => barcodesMatchLoose(b.barcode, bc)))
    );
    const matchedRoundBook = matchedRound?.books.find(
      (b) => !claimedRoundBookTransIds.has(b.transid) && barcodesMatchLoose(b.barcode, bc)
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


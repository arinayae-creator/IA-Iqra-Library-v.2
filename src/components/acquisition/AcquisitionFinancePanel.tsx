import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AcquisitionProcurementState,
  BillingNoticeInvoice,
  BillingPosState,
  BudgetDocumentItem,
  BudgetDocumentsState,
  CashFlowBudgetState,
  CashFlowEntry,
  DailyCashClosing,
  DEFAULT_BILLING_POS_STATE,
  DEFAULT_BUDGET_DOCUMENTS_STATE,
  DEFAULT_CASHFLOW_STATE,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  EMPTY_PROCUREMENT_STATE,
  FinancialReceipt,
  FineSummaryArchiveDoc,
  FiscalFundBudget,
  GoodsReceipt,
  PaymentVoucher,
  ProcurementMasterSettings,
  PurchaseOrder,
  PurchaseOrderStatus,
  SubstituteReceipt,
  VendorInvoice,
  getTodayIsoDate,
  getTotalAnnualBudgetCapForYear,
  loadBillingPosData,
  loadBudgetDocumentsData,
  loadCashFlowData,
  loadProcurementData,
  loadProcurementDataSync,
  loadProcurementMasterSettings,
  loadProcurementMasterSettingsSync,
  mapPaymentMethodCodeToChannel,
  nextRunningNumber,
  normalizeCashFlowIncomeCategory,
  normalizeFundProjectCategory,
  saveBillingPosData,
  saveBudgetDocumentsData,
  saveCashFlowData,
  saveProcurementData
} from '../../types/acquisitionFinance';
import { ProcurementModule } from './ProcurementModule';
import { CashFlowBudgetModule } from './CashFlowBudgetModule';
import {
  buildConsolidatedLostNoticeItems,
  buildSplitCashflowEntries,
  getNoticeDisplayTypeLabel
} from '../../utils/lostBookBillingRules';
import {
  broadcastLibrarySync,
  subscribeLibrarySync,
  subscribeVisibilityRefresh
} from '../../utils/crossTabSync';
import { BillingPosModule } from './BillingPosModule';
import { BudgetDocumentsModule } from './BudgetDocumentsModule';
import { ProjectManagementModule } from './ProjectManagementModule';
import { loadFinanceReportSettingsSync } from '../../types/financeReportSettings';
import { getLastPortalConfigSaveError, getPortalAdminAuthToken, invalidatePortalConfigCache } from '../../types/systemAdminPortal';
import {
  BookSuggestionItem,
  LIBRARY_MANAGEMENT_SQL,
  LM_CONFIG_KEYS,
  loadLmData,
  saveLmData
} from '../../types/libraryManagement';
import { BookSuggestionsModule } from '../library-mgmt/BookSuggestionsModule';
import { TechnicalConservationModule } from '../library-mgmt/TechnicalConservationModule';
import { PrintingSupportModule } from '../library-mgmt/PrintingSupportModule';
import { ReadingPromotionModule } from '../library-mgmt/ReadingPromotionModule';
import { LibraryServicesModule } from '../library-mgmt/LibraryServicesModule';
import { DocumentsAdminModule } from '../library-mgmt/DocumentsAdminModule';
import { AlertTriangle, Check, CheckCircle2, Copy, Database, Loader2, RefreshCw, X } from 'lucide-react';

interface AcquisitionFinancePanelProps {
  activeSubItemId: string;
  onSelectSubItemId: (id: string) => void;
  currentOperator: string;
  onOpenMemberProfile?: (target: { mbrid?: number; barcode?: string; name?: string }) => void | Promise<void>;
  books?: any[];
  storageLocations?: any[];
  librarySettings?: any;
  resolvedAccent?: string;
}

const FINANCE_CONFIG_KEYS = new Set([
  'acq_procurement_data',
  'acq_cashflow_data',
  'acq_billing_pos_data',
  'acq_budget_documents_data',
  'acq_master_settings'
]);

export const AcquisitionFinancePanel: React.FC<AcquisitionFinancePanelProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  currentOperator,
  onOpenMemberProfile,
  books = [],
  storageLocations = [],
  librarySettings,
  resolvedAccent = '#2563eb'
}) => {
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const initialCachedProcurementRef = useRef<AcquisitionProcurementState | null>(loadProcurementDataSync());
  const [procurement, setProcurement] = useState<AcquisitionProcurementState>(
    () => initialCachedProcurementRef.current || EMPTY_PROCUREMENT_STATE
  );
  const [isLoadingProcurement, setIsLoadingProcurement] = useState<boolean>(
    () => !initialCachedProcurementRef.current
  );
  const [cashflow, setCashflow] = useState<CashFlowBudgetState>(DEFAULT_CASHFLOW_STATE);
  const [billing, setBilling] = useState<BillingPosState>(DEFAULT_BILLING_POS_STATE);
  const [budgetDocs, setBudgetDocs] = useState<BudgetDocumentsState>(DEFAULT_BUDGET_DOCUMENTS_STATE);
  const [masterSettings, setMasterSettings] = useState<ProcurementMasterSettings>(() =>
    loadProcurementMasterSettingsSync()
  );
  const [toastMsg, setToastMsg] = useState<string>('');
  const [toastVariant, setToastVariant] = useState<'success' | 'warning' | 'error'>('success');
  const [dbSaveError, setDbSaveError] = useState<{
    configKey: string;
    label: string;
    message: string;
    retry: () => void;
  } | null>(null);
  const [isRetryingSave, setIsRetryingSave] = useState(false);
  const [usingCacheFallback, setUsingCacheFallback] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cashflowRef = useRef<CashFlowBudgetState>(cashflow);
  const billingRef = useRef<BillingPosState>(billing);
  const reconcileInFlightRef = useRef<Promise<number> | null>(null);
  const activeSubItemIdRef = useRef<string>(activeSubItemId);

  useEffect(() => {
    activeSubItemIdRef.current = activeSubItemId;
  }, [activeSubItemId]);

  useEffect(() => {
    cashflowRef.current = cashflow;
  }, [cashflow]);

  useEffect(() => {
    billingRef.current = billing;
  }, [billing]);

  const notify = useCallback((msg: string, variant?: 'success' | 'warning' | 'error') => {
    const inferred: 'success' | 'warning' | 'error' =
      variant ||
      (/ไม่สำเร็จ|ผิดพลาด|ล้มเหลว|ยกเลิกการออกใบเสร็จ|ไม่สามารถ/.test(msg)
        ? 'error'
        : /คำเตือน|แคชชั่วคราว|บางส่วน/.test(msg)
          ? 'warning'
          : 'success');
    setToastVariant(inferred);
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), inferred === 'error' ? 7000 : 4500);
  }, []);

  const persistWithVerification = useCallback(
    async (
      configKey: string,
      label: string,
      saveFn: () => Promise<boolean>
    ): Promise<boolean> => {
      try {
        const ok = await saveFn();
        if (ok) {
          setDbSaveError(prev => (prev?.configKey === configKey ? null : prev));
          setUsingCacheFallback(false);
          if (configKey === 'acq_cashflow_data') broadcastLibrarySync('cashflow', { source: 'acquisition_finance' });
          else if (configKey === 'acq_billing_pos_data') broadcastLibrarySync('billing_pos', { source: 'acquisition_finance' });
          else if (configKey === 'acq_procurement_data') broadcastLibrarySync('procurement', { source: 'acquisition_finance' });
          else if (configKey === 'acq_budget_documents_data') broadcastLibrarySync('budget_documents', { source: 'acquisition_finance' });
          return true;
        }
        const reason =
          getLastPortalConfigSaveError(configKey) || 'ไม่สามารถยืนยันการบันทึกลงฐานข้อมูลได้';
        setDbSaveError({
          configKey,
          label,
          message: reason,
          retry: () => {
            setIsRetryingSave(true);
            void persistWithVerification(configKey, label, saveFn).finally(() =>
              setIsRetryingSave(false)
            );
          }
        });
        notify(`บันทึกข้อมูล${label}ลงฐานข้อมูลไม่สำเร็จ: ${reason}`, 'error');
        return false;
      } catch (err: any) {
        const reason = err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล';
        setDbSaveError({
          configKey,
          label,
          message: reason,
          retry: () => {
            setIsRetryingSave(true);
            void persistWithVerification(configKey, label, saveFn).finally(() =>
              setIsRetryingSave(false)
            );
          }
        });
        notify(`บันทึกข้อมูล${label}ลงฐานข้อมูลไม่สำเร็จ: ${reason}`, 'error');
        return false;
      }
    },
    [notify]
  );

  const updateProcurement = useCallback(
    (next: AcquisitionProcurementState) => {
      setProcurement(next);
      return persistWithVerification('acq_procurement_data', 'จัดซื้อจัดจ้างและงบประมาณ', () =>
        saveProcurementData(next)
      );
    },
    [persistWithVerification]
  );

  const updateCashflow = useCallback(
    (next: CashFlowBudgetState) => {
      cashflowRef.current = next;
      setCashflow(next);
      return persistWithVerification('acq_cashflow_data', 'รายรับ-รายจ่าย', () =>
        saveCashFlowData(next)
      );
    },
    [persistWithVerification]
  );

  const sanitizeUniqueBillingState = useCallback((state: BillingPosState): BillingPosState => {
    const seenNoticeIds = new Set<string>();
    const seenNoticeExact = new Set<string>();
    const notices = (Array.isArray(state?.notices) ? state.notices : []).reduce<BillingNoticeInvoice[]>((acc, n) => {
      if (!n) return acc;
      const rawId = String(n.id || '').trim() || `ntc_${acc.length + 1}`;
      const exactSig = `${rawId}::${String(n.noticeNo || '')}::${String(n.status || '')}::${Number(n.netAmount || 0)}`;
      if (seenNoticeExact.has(exactSig)) return acc;
      seenNoticeExact.add(exactSig);
      let nextId = rawId;
      if (seenNoticeIds.has(nextId)) {
        const safeNo = String(n.noticeNo || '').replace(/[^A-Za-z0-9_-]/g, '');
        nextId = safeNo && !seenNoticeIds.has(`${rawId}__${safeNo}`) ? `${rawId}__${safeNo}` : rawId;
        let seq = 2;
        while (seenNoticeIds.has(nextId)) {
          nextId = `${rawId}_${seq++}`;
        }
      }
      seenNoticeIds.add(nextId);
      acc.push(nextId === n.id ? n : { ...n, id: nextId });
      return acc;
    }, []);

    const seenReceiptIds = new Set<string>();
    const seenReceiptExact = new Set<string>();
    const receipts = (Array.isArray(state?.receipts) ? state.receipts : []).reduce<FinancialReceipt[]>((acc, r) => {
      if (!r) return acc;
      const rawId = String(r.id || '').trim() || `rcp_${acc.length + 1}`;
      const exactSig = `${rawId}::${String(r.receiptNo || '')}::${String(r.status || '')}::${Number(r.totalAmount || 0)}`;
      if (seenReceiptExact.has(exactSig)) return acc;
      seenReceiptExact.add(exactSig);
      let nextId = rawId;
      if (seenReceiptIds.has(nextId)) {
        const safeNo = String(r.receiptNo || '').replace(/[^A-Za-z0-9_-]/g, '');
        nextId = safeNo && !seenReceiptIds.has(`${rawId}__${safeNo}`) ? `${rawId}__${safeNo}` : rawId;
        let seq = 2;
        while (seenReceiptIds.has(nextId)) {
          nextId = `${rawId}_${seq++}`;
        }
      }
      seenReceiptIds.add(nextId);
      acc.push(nextId === r.id ? r : { ...r, id: nextId });
      return acc;
    }, []);

    const seenLogIds = new Set<string>();
    const auditLogs = (Array.isArray(state?.auditLogs) ? state.auditLogs : []).reduce<typeof state.auditLogs>((acc, log) => {
      if (!log) return acc;
      const rawId = String(log.id || '').trim() || `log_${acc.length + 1}`;
      let nextId = rawId;
      let seq = 2;
      while (seenLogIds.has(nextId)) {
        nextId = `${rawId}_${seq++}`;
      }
      seenLogIds.add(nextId);
      acc.push(nextId === log.id ? log : { ...log, id: nextId });
      return acc;
    }, []);

    return { ...state, notices, receipts, auditLogs };
  }, []);

  const updateBilling = useCallback(
    (next: BillingPosState) => {
      const clean = sanitizeUniqueBillingState(next);
      billingRef.current = clean;
      setBilling(clean);
      return persistWithVerification('acq_billing_pos_data', 'ใบแจ้งหนี้และใบเสร็จ', () =>
        saveBillingPosData(clean)
      );
    },
    [sanitizeUniqueBillingState, persistWithVerification]
  );

  const updateBudgetDocs = useCallback(
    (next: BudgetDocumentsState) => {
      setBudgetDocs(next);
      return persistWithVerification('acq_budget_documents_data', 'เอกสารงบประมาณ', () =>
        saveBudgetDocumentsData(next)
      );
    },
    [persistWithVerification]
  );

  const syncMemberFinePayments = useCallback(
    async (baseState?: CashFlowBudgetState): Promise<number> => {
      try {
        const authToken = getPortalAdminAuthToken();
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const resp = await fetch('/api/fines/member-account-payments', {
          headers,
          credentials: 'include',
          cache: 'no-store'
        });
        if (!resp.ok) {
          notify(`ไม่สามารถดึงข้อมูลชำระค่าปรับสมาชิกได้ (รหัส ${resp.status})`, 'error');
          return 0;
        }
        const data = await resp.json();
        if (!data?.success || !Array.isArray(data.entries)) {
          notify(data?.error || 'ไม่สามารถอ่านข้อมูลการชำระค่าปรับจากฐานข้อมูลได้', 'error');
          return 0;
        }

        const targetState = baseState || cashflowRef.current;
        const serverEntries = data.entries as CashFlowEntry[];
        const serverByKey = new Map<string, CashFlowEntry>();
        const serverGroupsByMaKey = new Map<string, CashFlowEntry[]>();
        for (const row of serverEntries) {
          serverByKey.set(row.id, row);
          if (row.linkedMemberAccountKey) {
            const k = String(row.linkedMemberAccountKey);
            if (!serverByKey.has(k)) serverByKey.set(k, row);
            const list = serverGroupsByMaKey.get(k) || [];
            list.push(row);
            serverGroupsByMaKey.set(k, list);
          }
        }

        // Count existing entries per linkedMemberAccountKey so we detect legacy un-split lump-sum rows (e.g. MA-956-11 = 345 THB)
        const existingCountByMaKey = new Map<string, number>();
        for (const e of targetState.entries) {
          if (e?.linkedMemberAccountKey) {
            const k = String(e.linkedMemberAccountKey);
            existingCountByMaKey.set(k, (existingCountByMaKey.get(k) || 0) + 1);
          }
        }

        const existingKeys = new Set<string>();
        const existingReceiptNos = new Set<string>();
        let updatedExisting = false;
        const upgradedMaKeys = new Set<string>();

        const refreshedExisting: CashFlowEntry[] = targetState.entries.flatMap(e => {
          existingKeys.add(e.id);
          if (e.linkedMemberAccountKey) existingKeys.add(e.linkedMemberAccountKey);
          if (e.documentNo && /^(RCP|RE)-/i.test(String(e.documentNo))) {
            existingReceiptNos.add(String(e.documentNo).trim().toLowerCase());
          }
          if (e.type !== 'income') return [e];

          // Resolve maKey from linkedMemberAccountKey or legacy id/referenceNo ("cf_ma_956_11" / "MA-956-11")
          const inferredMaKey =
            e.linkedMemberAccountKey ||
            (e.id.startsWith('cf_ma_')
              ? e.id.replace(/^cf_/, '').replace(/_(book|proc|overdue)$/, '')
              : '') ||
            (/^MA-(\d+)-(\d+)$/i.test(String(e.referenceNo || ''))
              ? `ma_${String(e.referenceNo).replace(/^MA-/i, '').replace('-', '_')}`
              : '');

          // If this cashflow entry was synced from a member_account row that has since been DELETED, prune it automatically
          if (inferredMaKey && !serverGroupsByMaKey.has(inferredMaKey)) {
            updatedExisting = true;
            return [];
          }

          // Auto-upgrade a single un-split lump-sum entry into separate itemized rows (lost book + 50 THB processing fee + overdue)
          if (inferredMaKey && !upgradedMaKeys.has(inferredMaKey)) {
            const serverGroup = serverGroupsByMaKey.get(inferredMaKey);
            const existingCount = existingCountByMaKey.get(inferredMaKey) || 1;
            if (serverGroup && serverGroup.length > 1 && existingCount === 1) {
              upgradedMaKeys.add(inferredMaKey);
              updatedExisting = true;
              const keepDocNo = e.documentNo && /^(RCP|RE)-/i.test(String(e.documentNo)) ? e.documentNo : undefined;
              const keepRefNo = e.referenceNo && /^(RCP|RE)-/i.test(String(e.referenceNo)) ? e.referenceNo : undefined;
              const keepRecorder =
                e.recordedBy && e.recordedBy !== 'ระบบค่าปรับสมาชิก' ? e.recordedBy : undefined;
              return serverGroup.map(sr => {
                existingKeys.add(sr.id);
                if (sr.linkedMemberAccountKey) existingKeys.add(sr.linkedMemberAccountKey);
                if (keepDocNo) existingReceiptNos.add(String(keepDocNo).trim().toLowerCase());
                return {
                  ...sr,
                  date: e.date || sr.date,
                  documentDate: e.documentDate || e.date || sr.documentDate,
                  ...(keepDocNo ? { documentNo: keepDocNo } : {}),
                  ...(keepRefNo ? { referenceNo: keepRefNo } : {}),
                  ...(e.linkedReceiptId ? { linkedReceiptId: e.linkedReceiptId } : {}),
                  ...(keepRecorder ? { recordedBy: keepRecorder } : {}),
                };
              });
            }
          }

          const matchedServer =
            (e.linkedMemberAccountKey ? serverByKey.get(e.linkedMemberAccountKey) : undefined) ||
            serverByKey.get(e.id);

          let nextCat = e.category;
          if (e.category === 'ค่าปรับหนังสือ') {
            nextCat =
              matchedServer?.category && matchedServer.category !== 'ค่าปรับหนังสือ'
                ? matchedServer.category
                : normalizeCashFlowIncomeCategory(e.category, e.title, e.notes);
          }

          const nextMemberDept = e.memberDepartment || matchedServer?.memberDepartment;
          const nextMemberMbrid = e.memberMbrid || matchedServer?.memberMbrid;
          const nextMemberBarcode = e.memberBarcode || matchedServer?.memberBarcode;
          const nextMemberName = e.memberName || matchedServer?.memberName;

          if (
            nextCat !== e.category ||
            nextMemberDept !== e.memberDepartment ||
            nextMemberMbrid !== e.memberMbrid ||
            nextMemberBarcode !== e.memberBarcode ||
            nextMemberName !== e.memberName
          ) {
            updatedExisting = true;
            return [
              {
                ...e,
                category: nextCat,
                ...(nextMemberMbrid ? { memberMbrid: nextMemberMbrid } : {}),
                ...(nextMemberBarcode ? { memberBarcode: nextMemberBarcode } : {}),
                ...(nextMemberName ? { memberName: nextMemberName } : {}),
                ...(nextMemberDept ? { memberDepartment: nextMemberDept } : {})
              }
            ];
          }
          return [e];
        });

        // Also check linkedAccountKeys on current billing notices so already-split receipts never re-insert lump sums
        const splitCoveredAccountKeys = new Set<string>();
        for (const n of billingRef.current?.notices || []) {
          if (n.status === 'paid' && n.receiptNo && existingReceiptNos.has(String(n.receiptNo).trim().toLowerCase())) {
            for (const k of n.linkedAccountKeys || []) {
              splitCoveredAccountKeys.add(String(k));
            }
          }
        }

        const missing: CashFlowEntry[] = [];
        for (const row of serverEntries) {
          const docNoLower = String(row.documentNo || '').trim().toLowerCase();
          const alreadyCoveredBySplit =
            (row.linkedMemberAccountKey && splitCoveredAccountKeys.has(row.linkedMemberAccountKey)) ||
            (docNoLower && /^(rcp|re)-/i.test(docNoLower) && existingReceiptNos.has(docNoLower));
          if (
            !alreadyCoveredBySplit &&
            !existingKeys.has(row.id) &&
            !(row.linkedMemberAccountKey && existingKeys.has(row.linkedMemberAccountKey))
          ) {
            missing.push(row);
          }
        }

        if (missing.length > 0 || updatedExisting) {
          const nextState: CashFlowBudgetState = {
            ...targetState,
            entries: [...missing, ...refreshedExisting]
          };
          const saved = await updateCashflow(nextState);
          if (!saved) return 0;
          return missing.length + upgradedMaKeys.size;
        }
        return 0;
      } catch (err: any) {
        notify(`ซิงก์รายรับค่าปรับสมาชิกไม่สำเร็จ: ${err?.message || 'เชื่อมต่อฐานข้อมูลไม่สำเร็จ'}`, 'error');
        return 0;
      }
    },
    [updateCashflow, notify]
  );

  const reconcilePaidNoticesFromMemberAccounts = useCallback(
    async (baseBilling?: BillingPosState, options?: { silent?: boolean }): Promise<number> => {
      if (reconcileInFlightRef.current) {
        return reconcileInFlightRef.current;
      }
      const silent = Boolean(options?.silent);
      const runPromise = (async (): Promise<number> => {
      try {
        const authToken = getPortalAdminAuthToken();
        const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (authToken) authHeaders.Authorization = `Bearer ${authToken}`;

        // Authoritative server-side reconciliation
        const syncResp = await fetch('/api/fines/sync-billing-notices', {
          method: 'POST',
          headers: authHeaders,
          credentials: 'include',
          body: JSON.stringify({ operatorName: currentOperator || 'บรรณารักษ์ห้องสมุด' })
        });
        if (syncResp.ok) {
          const syncJson = await syncResp.json().catch(() => null);
          if (syncJson?.success && Array.isArray(syncJson.notices) && Array.isArray(syncJson.receipts)) {
            const current = baseBilling || billingRef.current;
            const nextState: BillingPosState = sanitizeUniqueBillingState({
              notices: syncJson.notices,
              receipts: syncJson.receipts,
              auditLogs: Array.isArray(current?.auditLogs) ? current.auditLogs : []
            });
            billingRef.current = nextState;
            setBilling(nextState);
            invalidatePortalConfigCache('acq_billing_pos_data');
            try {
              localStorage.setItem('iab_acq_billing_pos_data', JSON.stringify(nextState));
            } catch {}
            return Number(syncJson.updatedCount || 0) + Number(syncJson.createdCount || 0);
          }
        } else {
          if (!silent) {
            const errJson = await syncResp.json().catch(() => null);
            notify(
              errJson?.error || `ซิงก์ใบแจ้งหนี้กับบัญชีสมาชิกไม่สำเร็จ (รหัส ${syncResp.status})`,
              'error'
            );
          }
          return 0;
        }
        const current = baseBilling || billingRef.current;
        if (!current || !Array.isArray(current.notices) || current.notices.length === 0) return 0;
        const hasUnpaid = current.notices.some(n => n.status === 'unpaid');
        if (!hasUnpaid) return 0;

        const getHeaders: Record<string, string> = {};
        if (authToken) getHeaders.Authorization = `Bearer ${authToken}`;
        const [payResp, candResp] = await Promise.all([
          fetch('/api/fines/member-account-payments', { headers: getHeaders, credentials: 'include' }).catch(() => null),
          fetch('/api/fines/member-billing-candidates', { headers: getHeaders, credentials: 'include' }).catch(() => null)
        ]);
        const payJson = payResp && payResp.ok ? await payResp.json().catch(() => null) : null;
        const candJson = candResp && candResp.ok ? await candResp.json().catch(() => null) : null;
        if (!payJson?.success && !candJson?.success) return 0;

        const paymentEntries: CashFlowEntry[] = Array.isArray(payJson?.entries) ? payJson.entries : [];
        const liveCandidates: any[] = Array.isArray(candJson?.candidates) ? candJson.candidates : [];

        // Members who still owe a positive fine_balance in member_account
        const stillOwingMbrids = new Set<number>();
        const stillOwingBarcodes = new Set<string>();
        const stillOwingNames = new Set<string>();
        for (const c of liveCandidates) {
          if (Number(c?.fine_balance || 0) > 0.009) {
            if (Number(c?.mbrid || 0) > 0) stillOwingMbrids.add(Number(c.mbrid));
            const b = String(c?.barcode_nmbr || '').trim().toLowerCase();
            if (b && b !== '-') stillOwingBarcodes.add(b);
            const nm = String(c?.full_name || '').trim().toLowerCase();
            if (nm) stillOwingNames.add(nm);
          }
        }

        const normStr = (v?: string | null) => String(v || '').trim().toLowerCase();
        const findMatchingPayments = (notice: BillingNoticeInvoice) => {
          const nMbrid = Number(notice.memberMbrid || 0);
          const nBar = normStr(notice.memberBarcode);
          const nName = normStr(notice.memberName);
          return paymentEntries.filter(p => {
            const pMbrid = Number(p.memberMbrid || 0);
            const pBar = normStr(p.memberBarcode);
            const pName = normStr(p.memberName);
            if (nMbrid > 0 && pMbrid > 0 && nMbrid === pMbrid) return true;
            if (nBar && nBar !== '-' && pBar && pBar === nBar) return true;
            if (nName && pName && (pName === nName || pName.includes(nName) || nName.includes(pName))) return true;
            return false;
          });
        };

        const isStillOwing = (notice: BillingNoticeInvoice) => {
          const nMbrid = Number(notice.memberMbrid || 0);
          const nBar = normStr(notice.memberBarcode);
          const nName = normStr(notice.memberName);
          if (nMbrid > 0 && stillOwingMbrids.has(nMbrid)) return true;
          if (nBar && nBar !== '-' && stillOwingBarcodes.has(nBar)) return true;
          if (nName && stillOwingNames.has(nName)) return true;
          return false;
        };

        const nextReceipts = [...(current.receipts || [])];
        const receiptPrefix = loadFinanceReportSettingsSync().receiptPrefix || 'RCP';
        const fiscalYearTh = String(new Date().getFullYear() + 543);
        const existingReceiptNos = nextReceipts.map(r => r.receiptNo);
        let reconciledCount = 0;

        const nextNotices = current.notices.map(notice => {
          if (notice.status !== 'unpaid') return notice;
          const isFineNotice =
            notice.reasonType === 'overdue_fine' ||
            notice.reasonType === 'damaged_lost' ||
            Boolean(notice.backendFineId);
          if (!isFineNotice) return notice;

          const nBar = normStr(notice.memberBarcode);
          const nName = normStr(notice.memberName);
          const nAmt = Number(notice.netAmount || notice.originalAmount || 0);

          // 1) Check if an issued receipt already exists for this notice or this member+amount
          const existingReceipt = nextReceipts.find(r => {
            if (r.status !== 'issued') return false;
            if (r.noticeId && r.noticeId === notice.id) return true;
            if (r.noticeNo && r.noticeNo === notice.noticeNo) return true;
            const rCode = normStr(r.payerCode);
            const rName = normStr(r.payerName);
            const sameMember =
              (nBar && nBar !== '-' && rCode && rCode === nBar) ||
              (nName && rName && rName === nName);
            if (!sameMember) return false;
            return Math.abs(Number(r.totalAmount || 0) - nAmt) < 0.02 && !isStillOwing(notice);
          });

          if (existingReceipt) {
            reconciledCount += 1;
            return {
              ...notice,
              status: 'paid' as const,
              receiptNo: existingReceipt.receiptNo
            };
          }

          // 2) Check member_account payment history + zero remaining fine balance
          if (isStillOwing(notice)) return notice;
          const memberPayments = findMatchingPayments(notice);
          if (memberPayments.length === 0) return notice;

          const matchedPay =
            memberPayments.find(p => Math.abs(Number(p.amount || 0) - nAmt) < 0.02) ||
            memberPayments[0];
          const receiptNo = nextRunningNumber(receiptPrefix, existingReceiptNos, fiscalYearTh);
          existingReceiptNos.push(receiptNo);

          const maKey = matchedPay.linkedMemberAccountKey || matchedPay.id || `${notice.id}`;
          const receiptId = `rcp_reconcile_${maKey}`;
          if (!nextReceipts.some(r => r.id === receiptId)) {
            const payMethod: 'cash' | 'transfer' | 'qr' = /qr|พร้อมเพย์/i.test(String(matchedPay.paymentMethod || matchedPay.notes || ''))
              ? 'qr'
              : /โอน|transfer/i.test(String(matchedPay.paymentMethod || matchedPay.notes || ''))
              ? 'transfer'
              : 'cash';
            const payMethodLabel =
              payMethod === 'qr' ? 'QR Payment' : payMethod === 'transfer' ? 'โอนเงินธนาคาร' : 'เงินสด';

            nextReceipts.unshift({
              id: receiptId,
              receiptNo,
              noticeId: notice.id,
              noticeNo: notice.noticeNo,
              payerName: notice.memberName,
              payerCode: notice.memberBarcode || (notice.memberMbrid ? String(notice.memberMbrid) : '-'),
              payerClass: notice.memberClass,
              accountCategory: notice.accountCategory || matchedPay.category || 'ค่าปรับเกินกำหนด',
              items:
                Array.isArray(notice.books) && notice.books.length > 0
                  ? notice.books.map(bk => ({
                      description: `${bk.title || notice.bookTitle || notice.description}${bk.overdueDays ? ` (เกินกำหนด ${bk.overdueDays} วัน)` : ''}`,
                      amount: notice.books && notice.books.length === 1 ? nAmt : Number(bk.overdueFine || bk.price || 0) || nAmt,
                      quantity: 1,
                      unitPrice: notice.books && notice.books.length === 1 ? nAmt : Number(bk.overdueFine || bk.price || 0) || nAmt,
                      unitLabel: 'รายการ'
                    }))
                  : [
                      {
                        description: notice.description || matchedPay.title || 'ชำระค่าปรับห้องสมุด',
                        amount: nAmt,
                        quantity: 1,
                        unitPrice: nAmt,
                        unitLabel: 'รายการ'
                      }
                    ],
              totalAmount: nAmt,
              paymentMethod: payMethod,
              paymentMethodLabel: payMethodLabel,
              format: 'e_receipt',
              issuedAt: matchedPay.date ? `${String(matchedPay.date).slice(0, 10)}T09:00:00.000Z` : new Date().toISOString(),
              issuedBy: matchedPay.recordedBy || currentOperator || 'บรรณารักษ์ห้องสมุด',
              status: 'issued',
              notes: `ปรับสถานะอัตโนมัติจากการชำระค่าปรับในบัญชีสมาชิก (${maKey})`
            });
          }

          reconciledCount += 1;
          return {
            ...notice,
            status: 'paid' as const,
            receiptNo
          };
        });

        if (reconciledCount > 0) {
          const saved = await updateBilling({
            ...current,
            notices: nextNotices,
            receipts: nextReceipts
          });
          if (!saved) return 0;
        }
        return reconciledCount;
      } catch (err: any) {
        if (!silent) {
          notify(`ซิงก์ใบแจ้งหนี้กับบัญชีสมาชิกไม่สำเร็จ: ${err?.message || 'เชื่อมต่อฐานข้อมูลไม่สำเร็จ'}`, 'error');
        }
        return 0;
      } finally {
        reconcileInFlightRef.current = null;
      }
      })();
      reconcileInFlightRef.current = runPromise;
      return runPromise;
    },
    [currentOperator, updateBilling, sanitizeUniqueBillingState, notify]
  );

  const reloadFinanceDatasetsFromDb = useCallback(async () => {
    invalidatePortalConfigCache('acq_procurement_data');
    invalidatePortalConfigCache('acq_cashflow_data');
    invalidatePortalConfigCache('acq_billing_pos_data');
    invalidatePortalConfigCache('acq_budget_documents_data');
    const [p, c, b, bd] = await Promise.all([
      loadProcurementData({ forceRefresh: true }).catch(() => null),
      loadCashFlowData({ forceRefresh: true }).catch(() => null),
      loadBillingPosData({ forceRefresh: true }).catch(() => null),
      loadBudgetDocumentsData({ forceRefresh: true }).catch(() => null)
    ]);
    if (p) setProcurement(p);
    if (c) {
      cashflowRef.current = c;
      setCashflow(c);
    }
    if (b) {
      const clean = sanitizeUniqueBillingState(b);
      billingRef.current = clean;
      setBilling(clean);
    }
    if (bd) setBudgetDocs(bd);
  }, [sanitizeUniqueBillingState]);

  useEffect(() => {
    let mounted = true;

    // Read-only initial load from DB (no silent background mutations on mount)
    loadProcurementData()
      .then((p) => {
        if (!mounted) return;
        if (p) setProcurement(p);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setIsLoadingProcurement(false);
      });

    loadCashFlowData()
      .then((c) => {
        if (!mounted || !c) return;
        cashflowRef.current = c;
        setCashflow(c);
      })
      .catch(() => {});

    loadBillingPosData()
      .then((b) => {
        if (!mounted || !b) return;
        const clean = sanitizeUniqueBillingState(b);
        billingRef.current = clean;
        setBilling(clean);
      })
      .catch(() => {});

    loadProcurementMasterSettings()
      .then((ms) => {
        if (mounted && ms) setMasterSettings(ms);
      })
      .catch(() => {});

    loadBudgetDocumentsData()
      .then((bd) => {
        if (mounted && bd) setBudgetDocs(bd);
      })
      .catch(() => {});

    const handleExternalUpdate = (evt?: Event) => {
      if ((evt as CustomEvent)?.detail?.source === 'acquisition_finance') return;
      invalidatePortalConfigCache('acq_cashflow_data');
      loadCashFlowData({ forceRefresh: true })
        .then(c => {
          if (!mounted || !c) return;
          cashflowRef.current = c;
          setCashflow(c);
        })
        .catch(() => {});
    };
    const handleBillingExternalUpdate = (evt?: Event) => {
      if ((evt as CustomEvent)?.detail?.source === 'acquisition_finance') return;
      invalidatePortalConfigCache('acq_billing_pos_data');
      const isPosTab =
        activeSubItemIdRef.current === 'pos_notices' ||
        activeSubItemIdRef.current === 'pos_overdue_14' ||
        activeSubItemIdRef.current === 'pos_receipts' ||
        activeSubItemIdRef.current === 'pos_void_waiver';
      if (isPosTab || evt?.type === 'iab-member-account-updated') {
        void reconcilePaidNoticesFromMemberAccounts(undefined, { silent: true });
        return;
      }
      loadBillingPosData({ forceRefresh: true })
        .then(b => {
          if (!mounted || !b) return;
          const clean = sanitizeUniqueBillingState(b);
          billingRef.current = clean;
          setBilling(clean);
        })
        .catch(() => {});
    };
    const handleMasterSettingsUpdate = (evt?: Event) => {
      const detail = (evt as CustomEvent)?.detail as ProcurementMasterSettings | undefined;
      if (detail) {
        setMasterSettings(detail);
      } else {
        setMasterSettings(loadProcurementMasterSettingsSync());
      }
    };
    const handleCacheFallback = (evt: Event) => {
      const key = String((evt as CustomEvent)?.detail?.configKey || '');
      if (FINANCE_CONFIG_KEYS.has(key)) {
        setUsingCacheFallback(true);
      }
    };
    const handleDbOnline = (evt: Event) => {
      const key = String((evt as CustomEvent)?.detail?.configKey || '');
      if (FINANCE_CONFIG_KEYS.has(key)) {
        setUsingCacheFallback(false);
      }
    };

    window.addEventListener('iab-cashflow-updated', handleExternalUpdate);
    window.addEventListener('iab-billing-pos-updated', handleBillingExternalUpdate);
    window.addEventListener('iab-member-account-updated', handleBillingExternalUpdate);
    window.addEventListener('iab_acq_master_settings_updated', handleMasterSettingsUpdate);
    window.addEventListener('storage', handleMasterSettingsUpdate);
    window.addEventListener('iab-portal-config-cache-fallback', handleCacheFallback);
    window.addEventListener('iab-portal-config-db-online', handleDbOnline);

    const refreshProcurementReadOnly = () => {
      invalidatePortalConfigCache('acq_procurement_data');
      loadProcurementData({ forceRefresh: true })
        .then((p) => {
          if (mounted && p) setProcurement(p);
        })
        .catch(() => {});
    };
    const refreshBudgetDocsReadOnly = () => {
      invalidatePortalConfigCache('acq_budget_documents_data');
      loadBudgetDocumentsData({ forceRefresh: true })
        .then((bd) => {
          if (mounted && bd) setBudgetDocs(bd);
        })
        .catch(() => {});
    };

    const unsubscribeCrossTab = subscribeLibrarySync((topic) => {
      if (!mounted) return;
      if (topic === 'cashflow') handleExternalUpdate();
      else if (topic === 'billing_pos' || topic === 'member_account') {
        void reconcilePaidNoticesFromMemberAccounts(undefined, { silent: true });
        handleExternalUpdate();
      } else if (topic === 'procurement') {
        refreshProcurementReadOnly();
      } else if (topic === 'budget_documents') {
        refreshBudgetDocsReadOnly();
      }
    });

    const unsubscribeVisibility = subscribeVisibilityRefresh(() => {
      if (!mounted) return;
      handleExternalUpdate();
      handleBillingExternalUpdate();
      refreshProcurementReadOnly();
    }, 15000);

    return () => {
      mounted = false;
      unsubscribeCrossTab();
      unsubscribeVisibility();
      window.removeEventListener('iab-cashflow-updated', handleExternalUpdate);
      window.removeEventListener('iab-billing-pos-updated', handleBillingExternalUpdate);
      window.removeEventListener('iab-member-account-updated', handleBillingExternalUpdate);
      window.removeEventListener('iab_acq_master_settings_updated', handleMasterSettingsUpdate);
      window.removeEventListener('storage', handleMasterSettingsUpdate);
      window.removeEventListener('iab-portal-config-cache-fallback', handleCacheFallback);
      window.removeEventListener('iab-portal-config-db-online', handleDbOnline);
    };
  }, [sanitizeUniqueBillingState, reconcilePaidNoticesFromMemberAccounts]);

  useEffect(() => {
    if (
      activeSubItemId === 'fin_cashflow' ||
      activeSubItemId === 'fin_daily_closing' ||
      activeSubItemId === 'fin_history'
    ) {
      let active = true;
      invalidatePortalConfigCache('acq_cashflow_data');
      loadCashFlowData({ forceRefresh: true })
        .then(c => {
          if (!active || !c) return;
          cashflowRef.current = c;
          setCashflow(c);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
    if (
      activeSubItemId === 'pos_notices' ||
      activeSubItemId === 'pos_overdue_14' ||
      activeSubItemId === 'pos_receipts' ||
      activeSubItemId === 'pos_void_waiver'
    ) {
      let active = true;
      invalidatePortalConfigCache('acq_billing_pos_data');
      loadBillingPosData({ forceRefresh: true })
        .then(b => {
          if (!active) return;
          if (b) {
            const clean = sanitizeUniqueBillingState(b);
            billingRef.current = clean;
            setBilling(clean);
          }
          // Automatically reconcile latest notices & receipts with member accounts (no manual sync click needed)
          void reconcilePaidNoticesFromMemberAccounts(b || undefined, { silent: true });
        })
        .catch(() => {
          if (active) {
            void reconcilePaidNoticesFromMemberAccounts(undefined, { silent: true });
          }
        });
      return () => {
        active = false;
      };
    }
    if (
      activeSubItemId === 'fin_budgets' ||
      activeSubItemId === 'acq_po' ||
      activeSubItemId === 'acq_receipt_invoice' ||
      activeSubItemId === 'acq_reports' ||
      activeSubItemId === 'acq_project_management'
    ) {
      let active = true;
      loadProcurementData()
        .then((p) => {
          if (active && p) setProcurement(p);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setIsLoadingProcurement(false);
        });
      return () => {
        active = false;
      };
    }
  }, [activeSubItemId, sanitizeUniqueBillingState]);

  // --- Auto-Sync Helpers: Book Suggestions <-> Purchase Orders <-> Goods Receipt ---
  const collectPoLinkedSuggestionIds = (po?: PurchaseOrder | null): Set<string> => {
    const ids = new Set<string>();
    if (!po) return ids;
    (po.linkedSuggestionIds || []).forEach(id => {
      if (id) ids.add(id);
    });
    (po.items || []).forEach(it => {
      if (it?.linkedSuggestionId) ids.add(it.linkedSuggestionId);
    });
    return ids;
  };

  const syncLinkedSuggestionsForPo = useCallback(
    async (
      po: PurchaseOrder | undefined,
      action: 'link_ordered' | 'mark_received' | 'unlink_deleted' | 'revert_ordered'
    ) => {
      if (!po) return;
      try {
        const linkedIds = collectPoLinkedSuggestionIds(po);
        const existing = await loadLmData<BookSuggestionItem[]>(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, []);
        if (!Array.isArray(existing) || existing.length === 0) return;

        let changed = false;
        const nowIso = new Date().toISOString();
        const next = existing.map(item => {
          const isMatch =
            linkedIds.has(item.id) ||
            (Boolean(po.poNumber) && item.linkedPoNumber === po.poNumber);
          if (!isMatch) return item;

          if (action === 'link_ordered') {
            const nextStatus = item.status === 'received' ? 'received' : 'ordered';
            if (item.linkedPoNumber !== po.poNumber || item.status !== nextStatus) {
              changed = true;
              return {
                ...item,
                linkedPoNumber: po.poNumber,
                status: nextStatus,
                updatedAt: nowIso
              };
            }
          } else if (action === 'mark_received') {
            if (item.status !== 'received' || item.linkedPoNumber !== po.poNumber) {
              changed = true;
              return {
                ...item,
                linkedPoNumber: po.poNumber,
                status: 'received' as const,
                updatedAt: nowIso
              };
            }
          } else if (action === 'unlink_deleted') {
            changed = true;
            return {
              ...item,
              linkedPoNumber: undefined,
              status: item.status === 'ordered' ? ('approved' as const) : item.status,
              updatedAt: nowIso
            };
          } else if (action === 'revert_ordered') {
            if (item.status === 'received') {
              changed = true;
              return {
                ...item,
                status: 'ordered' as const,
                updatedAt: nowIso
              };
            }
          }
          return item;
        });

        if (changed) {
          await saveLmData(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, next);
        }
      } catch {
        // Non-blocking sync
      }
    },
    []
  );

  // --- Procurement & Budget Handlers ---

  const handleCreatePurchaseOrder = (po: PurchaseOrder) => {
    const nextFunds =
      po.status === 'ordered'
        ? procurement.funds.map(f =>
            f.id === po.fundId ? { ...f, committedAmount: Number((f.committedAmount + po.netTotal).toFixed(2)) } : f
          )
        : procurement.funds;

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      purchaseOrders: [po, ...procurement.purchaseOrders]
    });

    if (collectPoLinkedSuggestionIds(po).size > 0) {
      void syncLinkedSuggestionsForPo(po, 'link_ordered');
    }
  };

  const handleUpdatePurchaseOrder = (updatedPo: PurchaseOrder) => {
    const oldPo = procurement.purchaseOrders.find(p => p.id === updatedPo.id);
    if (!oldPo) return;

    let nextFunds = [...procurement.funds];
    const isPaidPo = procurement.paymentVouchers.some(v => v.poId === oldPo.id);

    if (!isPaidPo) {
      if (oldPo.status === 'ordered' || oldPo.status === 'received') {
        nextFunds = nextFunds.map(f =>
          f.id === oldPo.fundId
            ? { ...f, committedAmount: Math.max(0, Number((f.committedAmount - oldPo.netTotal).toFixed(2))) }
            : f
        );
      }
      if (updatedPo.status === 'ordered' || updatedPo.status === 'received') {
        nextFunds = nextFunds.map(f =>
          f.id === updatedPo.fundId
            ? { ...f, committedAmount: Number((f.committedAmount + updatedPo.netTotal).toFixed(2)) }
            : f
        );
      }
    }

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      purchaseOrders: procurement.purchaseOrders.map(p => (p.id === updatedPo.id ? updatedPo : p)),
      goodsReceipts: procurement.goodsReceipts.map(g =>
        g.poId === updatedPo.id ? { ...g, vendorName: updatedPo.vendorName, poNumber: updatedPo.poNumber } : g
      ),
      vendorInvoices: procurement.vendorInvoices.map(i =>
        i.poId === updatedPo.id ? { ...i, vendorName: updatedPo.vendorName, poNumber: updatedPo.poNumber } : i
      )
    });

    if (collectPoLinkedSuggestionIds(updatedPo).size > 0) {
      void syncLinkedSuggestionsForPo(updatedPo, updatedPo.status === 'received' ? 'mark_received' : 'link_ordered');
    }
  };

  const handleDeletePurchaseOrder = (poId: string) => {
    const targetPo = procurement.purchaseOrders.find(p => p.id === poId);
    if (!targetPo) return;

    const linkedPvAmounts = procurement.paymentVouchers
      .filter(v => v.poId === poId)
      .reduce((s, v) => s + v.amount, 0);

    const committedToReverse =
      targetPo.status === 'ordered' || targetPo.status === 'received'
        ? Math.max(0, targetPo.netTotal - linkedPvAmounts)
        : 0;

    const nextFunds = procurement.funds.map(f =>
      f.id === targetPo.fundId
        ? {
            ...f,
            committedAmount: Math.max(0, Number((f.committedAmount - committedToReverse).toFixed(2))),
            spentAmount: Math.max(0, Number((f.spentAmount - linkedPvAmounts).toFixed(2)))
          }
        : f
    );

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      purchaseOrders: procurement.purchaseOrders.filter(p => p.id !== poId),
      goodsReceipts: procurement.goodsReceipts.filter(g => g.poId !== poId),
      vendorInvoices: procurement.vendorInvoices.filter(i => i.poId !== poId),
      paymentVouchers: procurement.paymentVouchers.filter(v => v.poId !== poId),
      substituteReceipts: (procurement.substituteReceipts || []).filter(sr => sr.poId !== poId)
    });

    if (cashflow.entries.some(e => e.linkedPoId === poId)) {
      updateCashflow({
        ...cashflow,
        entries: cashflow.entries.filter(e => e.linkedPoId !== poId)
      });
    }

    void syncLinkedSuggestionsForPo(targetPo, 'unlink_deleted');

    notify(`ลบใบสั่งซื้อ ${targetPo.poNumber} และรายการที่เกี่ยวข้องเรียบร้อยแล้ว`);
  };

  const handleUpdatePoStatus = (poId: string, nextStatus: PurchaseOrderStatus) => {
    const target = procurement.purchaseOrders.find(p => p.id === poId);
    if (!target) return;

    let nextFunds = [...procurement.funds];
    if (target.status !== 'ordered' && target.status !== 'received' && nextStatus === 'ordered') {
      const targetFund = procurement.funds.find(f => f.id === target.fundId);
      if (targetFund) {
        const availableBudget = Math.max(0, targetFund.allocatedAmount - targetFund.committedAmount - targetFund.spentAmount);
        if (target.netTotal > availableBudget) {
          notify(`งบประมาณคงเหลือในหมวด "${targetFund.name}" ไม่เพียงพอ (คงเหลือ ${availableBudget.toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท)`);
          return;
        }
      }
      nextFunds = nextFunds.map(f =>
        f.id === target.fundId ? { ...f, committedAmount: Number((f.committedAmount + target.netTotal).toFixed(2)) } : f
      );
    } else if (target.status === 'ordered' && nextStatus === 'cancelled') {
      nextFunds = nextFunds.map(f =>
        f.id === target.fundId
          ? { ...f, committedAmount: Math.max(0, Number((f.committedAmount - target.netTotal).toFixed(2))) }
          : f
      );
    }

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      purchaseOrders: procurement.purchaseOrders.map(p =>
        p.id === poId
          ? {
              ...p,
              status: nextStatus,
              ...(nextStatus === 'approved' || nextStatus === 'ordered'
                ? {
                    approvedBy: p.approvedBy?.trim() || 'มายิด เจ๊ะเล๊าะ',
                    approvedAt: p.approvedAt || new Date().toISOString()
                  }
                : {})
            }
          : p
      )
    });
    if (nextStatus === 'approved') {
      notify(`อนุมัติใบสั่งซื้อ ${target.poNumber} เรียบร้อยแล้ว (รอดำเนินการสั่งซื้อ/ชำระเงินเพื่อตัดยอดงบประมาณ)`);
    } else if (nextStatus === 'ordered') {
      notify(`ดำเนินการสั่งซื้อ/ชำระเงิน และตัดยอดงบประมาณใบสั่งซื้อ ${target.poNumber} เรียบร้อยแล้ว`);
    } else if (nextStatus === 'cancelled' && target.status === 'ordered') {
      notify(`ยกเลิกใบสั่งซื้อ ${target.poNumber} และคืนยอดงบประมาณผูกพันแล้ว`);
    } else {
      notify(`อัปเดตสถานะ ${target.poNumber} เรียบร้อย`);
    }
  };

  const handleCreateGoodsReceiptWithSync = (gr: GoodsReceipt, markPoReceived: boolean) => {
    const targetPo = procurement.purchaseOrders.find(p => p.id === gr.poId);
    updateProcurement({
      ...procurement,
      goodsReceipts: [gr, ...procurement.goodsReceipts],
      purchaseOrders: procurement.purchaseOrders.map(p => {
        if (p.id !== gr.poId) return p;
        return {
          ...p,
          ...(markPoReceived ? { status: 'received' as const } : {}),
          ...(gr.receiptImageDataUrl
            ? {
                receiptImageName: gr.receiptImageName,
                receiptImageMimeType: gr.receiptImageMimeType,
                receiptImageDataUrl: gr.receiptImageDataUrl
              }
            : {})
        };
      })
    });
    if (targetPo) {
      void syncLinkedSuggestionsForPo(targetPo, markPoReceived ? 'mark_received' : 'link_ordered');
    }
  };

  const handleUpdateGoodsReceipt = (updatedGr: GoodsReceipt, markPoReceived: boolean) => {
    const targetPo = procurement.purchaseOrders.find(p => p.id === updatedGr.poId);
    updateProcurement({
      ...procurement,
      goodsReceipts: procurement.goodsReceipts.map(g => (g.id === updatedGr.id ? updatedGr : g)),
      purchaseOrders: procurement.purchaseOrders.map(p => {
        if (p.id !== updatedGr.poId) return p;
        return {
          ...p,
          ...(markPoReceived ? { status: 'received' as const } : {}),
          ...(updatedGr.receiptImageDataUrl
            ? {
                receiptImageName: updatedGr.receiptImageName,
                receiptImageMimeType: updatedGr.receiptImageMimeType,
                receiptImageDataUrl: updatedGr.receiptImageDataUrl
              }
            : {})
        };
      })
    });
    if (targetPo && markPoReceived) {
      void syncLinkedSuggestionsForPo(targetPo, 'mark_received');
    }
  };

  const handleDeleteGoodsReceipt = (grId: string) => {
    const targetGr = procurement.goodsReceipts.find(g => g.id === grId);
    if (!targetGr) return;
    const targetPo = procurement.purchaseOrders.find(p => p.id === targetGr.poId);
    const remainingGrs = procurement.goodsReceipts.filter(g => g.id !== grId);
    const hasOtherComplete = remainingGrs.some(g => g.poId === targetGr.poId && g.condition === 'complete');

    updateProcurement({
      ...procurement,
      goodsReceipts: remainingGrs,
      purchaseOrders: procurement.purchaseOrders.map(p =>
        p.id === targetGr.poId && p.status === 'received' && !hasOtherComplete
          ? { ...p, status: 'ordered' }
          : p
      )
    });
    if (targetPo && !hasOtherComplete) {
      void syncLinkedSuggestionsForPo(targetPo, 'revert_ordered');
    }
    notify(`ลบรายการใบตรวจรับ / ใบส่งของ ${targetGr.receiptNo} เรียบร้อยแล้ว`);
  };

  const handleCreateVendorInvoice = (inv: VendorInvoice) => {
    updateProcurement({
      ...procurement,
      vendorInvoices: [inv, ...procurement.vendorInvoices]
    });
  };

  const handleUpdateVendorInvoice = (updatedInv: VendorInvoice) => {
    updateProcurement({
      ...procurement,
      vendorInvoices: procurement.vendorInvoices.map(i => (i.id === updatedInv.id ? updatedInv : i))
    });
  };

  const handleDeleteVendorInvoice = (invId: string) => {
    const target = procurement.vendorInvoices.find(i => i.id === invId);
    if (!target) return;
    updateProcurement({
      ...procurement,
      vendorInvoices: procurement.vendorInvoices.filter(i => i.id !== invId)
    });
    notify(`ลบใบแจ้งหนี้ ${target.invoiceNo} เรียบร้อยแล้ว`);
  };

  const handleCreatePaymentVoucher = (pv: PaymentVoucher) => {
    const linkedPo = procurement.purchaseOrders.find(p => p.id === pv.poId);
    const wasCommitted = linkedPo ? linkedPo.status === 'ordered' || linkedPo.status === 'received' : false;
    const nextFunds = linkedPo
      ? procurement.funds.map(f =>
          f.id === linkedPo.fundId
            ? {
                ...f,
                committedAmount: wasCommitted
                  ? Math.max(0, Number((f.committedAmount - pv.amount).toFixed(2)))
                  : f.committedAmount,
                spentAmount: Number((f.spentAmount + pv.amount).toFixed(2))
              }
            : f
        )
      : procurement.funds;

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      vendorInvoices: procurement.vendorInvoices.map(i => (i.id === pv.invoiceId ? { ...i, status: 'paid' } : i)),
      paymentVouchers: [pv, ...procurement.paymentVouchers]
    });

    const cfEntry: CashFlowEntry = {
      id: `cf_pv_${pv.id}`,
      type: 'expense',
      date: pv.paymentDate,
      category: 'ค่าจัดซื้อหนังสือและทรัพยากร',
      title: `ชำระค่าจัดซื้อตาม ${pv.poNumber} (${pv.vendorName})`,
      referenceNo: pv.voucherNo,
      paymentMethod: pv.method === 'cash' ? 'cash' : pv.method === 'cheque' ? 'cheque' : 'transfer',
      amount: pv.amount,
      fundId: linkedPo?.fundId,
      linkedPoId: pv.poId,
      recordedBy: currentOperator
    };
    updateCashflow({
      ...cashflow,
      entries: [cfEntry, ...cashflow.entries]
    });
  };

  const handleUpdatePaymentVoucher = (updatedPv: PaymentVoucher) => {
    const oldPv = procurement.paymentVouchers.find(v => v.id === updatedPv.id);
    const amountDiff = oldPv ? Number((updatedPv.amount - oldPv.amount).toFixed(2)) : 0;
    const linkedPo = procurement.purchaseOrders.find(p => p.id === updatedPv.poId);
    const nextFunds =
      linkedPo && Math.abs(amountDiff) > 0.0001
        ? procurement.funds.map(f =>
            f.id === linkedPo.fundId
              ? {
                  ...f,
                  spentAmount: Math.max(0, Number((f.spentAmount + amountDiff).toFixed(2))),
                  committedAmount: Math.max(0, Number((f.committedAmount - amountDiff).toFixed(2)))
                }
              : f
          )
        : procurement.funds;

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      paymentVouchers: procurement.paymentVouchers.map(v => (v.id === updatedPv.id ? updatedPv : v))
    });
    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.map(e => {
        const isMatch =
          e.id === `cf_pv_${updatedPv.id}` ||
          e.referenceNo === updatedPv.voucherNo ||
          (oldPv?.voucherNo && e.referenceNo === oldPv.voucherNo);
        if (!isMatch) return e;
        return {
          ...e,
          date: updatedPv.paymentDate,
          documentDate: updatedPv.paymentDate,
          documentNo: updatedPv.voucherNo,
          referenceNo: updatedPv.voucherNo,
          amount: updatedPv.amount,
          paymentMethod:
            updatedPv.method === 'cash' ? 'cash' : updatedPv.method === 'cheque' ? 'cheque' : 'transfer'
        };
      })
    });
  };

  const handleDeletePaymentVoucher = (pvId: string) => {
    const targetPv = procurement.paymentVouchers.find(v => v.id === pvId);
    if (!targetPv) return;
    const linkedPo = procurement.purchaseOrders.find(p => p.id === targetPv.poId);
    const nextFunds = linkedPo
      ? procurement.funds.map(f =>
          f.id === linkedPo.fundId
            ? {
                ...f,
                spentAmount: Math.max(0, Number((f.spentAmount - targetPv.amount).toFixed(2))),
                committedAmount: Number((f.committedAmount + targetPv.amount).toFixed(2))
              }
            : f
        )
      : procurement.funds;

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      vendorInvoices: procurement.vendorInvoices.map(i =>
        i.id === targetPv.invoiceId ? { ...i, status: 'unpaid' } : i
      ),
      paymentVouchers: procurement.paymentVouchers.filter(v => v.id !== pvId)
    });

    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.filter(
        e => e.id !== `cf_pv_${pvId}` && e.referenceNo !== targetPv.voucherNo
      )
    });

    notify(`ลบหลักฐานการจ่าย ${targetPv.voucherNo} เรียบร้อยแล้ว`);
  };

  const handleCompletePoReceiveAndPay = (payload: {
    poId: string;
    goodsReceipt?: GoodsReceipt;
    markPoReceived?: boolean;
    vendorInvoice?: VendorInvoice;
    paymentVoucher?: PaymentVoucher;
    substituteReceipt?: SubstituteReceipt;
  }) => {
    const targetPo = procurement.purchaseOrders.find(p => p.id === payload.poId);
    if (!targetPo) return;

    let nextFunds = [...procurement.funds];
    const nextGoodsReceipts = payload.goodsReceipt
      ? procurement.goodsReceipts.some(g => g.id === payload.goodsReceipt!.id)
        ? procurement.goodsReceipts.map(g => (g.id === payload.goodsReceipt!.id ? payload.goodsReceipt! : g))
        : [payload.goodsReceipt, ...procurement.goodsReceipts]
      : procurement.goodsReceipts;

    let nextVendorInvoices = [...procurement.vendorInvoices];
    if (payload.vendorInvoice) {
      const existsInv = nextVendorInvoices.some(i => i.id === payload.vendorInvoice!.id);
      nextVendorInvoices = existsInv
        ? nextVendorInvoices.map(i => (i.id === payload.vendorInvoice!.id ? payload.vendorInvoice! : i))
        : [payload.vendorInvoice, ...nextVendorInvoices];
    } else if (payload.paymentVoucher?.invoiceId) {
      nextVendorInvoices = nextVendorInvoices.map(i =>
        i.id === payload.paymentVoucher!.invoiceId ? { ...i, status: 'paid' as const } : i
      );
    }

    const nextPaymentVouchers = payload.paymentVoucher
      ? [payload.paymentVoucher, ...procurement.paymentVouchers]
      : procurement.paymentVouchers;

    const existingSubs = procurement.substituteReceipts || [];
    const nextSubstituteReceipts = payload.substituteReceipt
      ? [payload.substituteReceipt, ...existingSubs.filter(s => s.id !== payload.substituteReceipt!.id)]
      : existingSubs;

    if (payload.paymentVoucher) {
      const paidAmt = payload.paymentVoucher.amount;
      const wasCommitted = targetPo.status === 'ordered' || targetPo.status === 'received';
      nextFunds = nextFunds.map(f =>
        f.id === targetPo.fundId
          ? {
              ...f,
              committedAmount: wasCommitted
                ? Math.max(0, Number((f.committedAmount - paidAmt).toFixed(2)))
                : f.committedAmount,
              spentAmount: Number((f.spentAmount + paidAmt).toFixed(2))
            }
          : f
      );
    }

    const nextPurchaseOrders = procurement.purchaseOrders.map(p => {
      if (p.id !== targetPo.id) return p;
      return {
        ...p,
        ...(payload.markPoReceived ? { status: 'received' as const } : {}),
        ...(payload.goodsReceipt?.receiptImageDataUrl || payload.goodsReceipt?.receiptStoragePath
          ? {
              receiptImageName: payload.goodsReceipt.receiptImageName,
              receiptImageMimeType: payload.goodsReceipt.receiptImageMimeType,
              receiptImageDataUrl:
                payload.goodsReceipt.receiptStoragePath || payload.goodsReceipt.receiptImageDataUrl,
              receiptStoragePath: payload.goodsReceipt.receiptStoragePath,
              receiptFileSizeBytes: payload.goodsReceipt.receiptFileSizeBytes,
            }
          : {}),
        ...(payload.substituteReceipt
          ? {
              substituteReceiptId: payload.substituteReceipt.id,
              substituteReceiptNo: payload.substituteReceipt.receiptNo
            }
          : {})
      };
    });

    updateProcurement({
      ...procurement,
      funds: nextFunds,
      purchaseOrders: nextPurchaseOrders,
      goodsReceipts: nextGoodsReceipts,
      vendorInvoices: nextVendorInvoices,
      paymentVouchers: nextPaymentVouchers,
      substituteReceipts: nextSubstituteReceipts
    });

    if (payload.markPoReceived || payload.goodsReceipt) {
      void syncLinkedSuggestionsForPo(targetPo, 'mark_received');
    }

    if (payload.paymentVoucher) {
      const pv = payload.paymentVoucher;
      const cfEntry: CashFlowEntry = {
        id: `cf_pv_${pv.id}`,
        type: 'expense',
        date: pv.paymentDate,
        documentDate: pv.paymentDate,
        documentNo: payload.substituteReceipt?.receiptNo || pv.voucherNo,
        category: 'ค่าจัดซื้อหนังสือและทรัพยากร',
        title: `ชำระค่าจัดซื้อตาม ${pv.poNumber} (${pv.vendorName})${
          payload.substituteReceipt ? ` · บิลเงินสด ${payload.substituteReceipt.receiptNo}` : ''
        }`,
        referenceNo: pv.voucherNo,
        paymentMethod: mapPaymentMethodCodeToChannel(pv.method),
        amount: pv.amount,
        fundId: targetPo.fundId,
        linkedPoId: pv.poId,
        recordedBy: currentOperator
      };
      updateCashflow({
        ...cashflowRef.current,
        entries: [cfEntry, ...cashflowRef.current.entries]
      });
    }
  };

  const handleSaveSubstituteReceipt = (receipt: SubstituteReceipt) => {
    const existingSubs = procurement.substituteReceipts || [];
    const exists = existingSubs.some(s => s.id === receipt.id);
    const nextSubs = exists
      ? existingSubs.map(s => (s.id === receipt.id ? receipt : s))
      : [receipt, ...existingSubs];

    const nextPurchaseOrders = receipt.poId
      ? procurement.purchaseOrders.map(p =>
          p.id === receipt.poId
            ? { ...p, substituteReceiptId: receipt.id, substituteReceiptNo: receipt.receiptNo }
            : p
        )
      : procurement.purchaseOrders;

    const nextPaymentVouchers = receipt.paymentVoucherId
      ? procurement.paymentVouchers.map(v =>
          v.id === receipt.paymentVoucherId
            ? { ...v, substituteReceiptId: receipt.id, substituteReceiptNo: receipt.receiptNo }
            : v
        )
      : receipt.poId
        ? procurement.paymentVouchers.map(v =>
            v.poId === receipt.poId && !v.substituteReceiptId
              ? { ...v, substituteReceiptId: receipt.id, substituteReceiptNo: receipt.receiptNo }
              : v
          )
        : procurement.paymentVouchers;

    updateProcurement({
      ...procurement,
      purchaseOrders: nextPurchaseOrders,
      paymentVouchers: nextPaymentVouchers,
      substituteReceipts: nextSubs
    });
  };

  const handleDeleteSubstituteReceipt = (receiptId: string) => {
    const existingSubs = procurement.substituteReceipts || [];
    const target = existingSubs.find(s => s.id === receiptId);
    if (!target) return;

    updateProcurement({
      ...procurement,
      substituteReceipts: existingSubs.filter(s => s.id !== receiptId),
      purchaseOrders: procurement.purchaseOrders.map(p =>
        p.substituteReceiptId === receiptId
          ? { ...p, substituteReceiptId: undefined, substituteReceiptNo: undefined }
          : p
      ),
      paymentVouchers: procurement.paymentVouchers.map(v =>
        v.substituteReceiptId === receiptId
          ? { ...v, substituteReceiptId: undefined, substituteReceiptNo: undefined }
          : v
      )
    });
    notify(`ลบบิลเงินสด / ใบเสร็จรับเงิน ${target.receiptNo} เรียบร้อยแล้ว`);
  };

  const handleAddCashFlowEntry = (entry: CashFlowEntry) => {
    updateCashflow({
      ...cashflow,
      entries: [entry, ...cashflow.entries]
    });

    if (entry.type === 'expense' && entry.fundId) {
      updateProcurement({
        ...procurement,
        funds: procurement.funds.map(f =>
          f.id === entry.fundId ? { ...f, spentAmount: Number((f.spentAmount + entry.amount).toFixed(2)) } : f
        )
      });
    }
  };

  const handleUpdateCashFlowEntry = async (updated: CashFlowEntry) => {
    const oldEntry = cashflowRef.current.entries.find(e => e.id === updated.id);

    // Sync procurement fund spentAmount delta for expense entries linked to a fund
    if (oldEntry) {
      const oldWasFundExpense = oldEntry.type === 'expense' && Boolean(oldEntry.fundId);
      const newIsFundExpense = updated.type === 'expense' && Boolean(updated.fundId);
      if (oldWasFundExpense || newIsFundExpense) {
        const nextFunds = procurement.funds.map(f => {
          let spent = f.spentAmount;
          if (oldWasFundExpense && f.id === oldEntry.fundId) {
            spent = Math.max(0, Number((spent - oldEntry.amount).toFixed(2)));
          }
          if (newIsFundExpense && f.id === updated.fundId) {
            spent = Number((spent + updated.amount).toFixed(2));
          }
          return spent !== f.spentAmount ? { ...f, spentAmount: spent } : f;
        });
        updateProcurement({
          ...procurement,
          funds: nextFunds
        });
      }
    }

    const isLinkedFineIncome =
      updated.type === 'income' &&
      (Boolean(updated.linkedReceiptId || oldEntry?.linkedReceiptId) ||
        Boolean(updated.linkedMemberAccountKey || oldEntry?.linkedMemberAccountKey) ||
        updated.id.startsWith('cf_ma_') ||
        /^(RCP|RE)-/i.test(String(updated.documentNo || oldEntry?.documentNo || '')));

    if (isLinkedFineIncome) {
      try {
        const authToken = getPortalAdminAuthToken();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const resp = await fetch('/api/fines/sync-update', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            targetType: 'cashflow',
            payload: updated,
            operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
          })
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data?.success) {
          applyServerCascadeDeleteState(data);
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            notify(`บันทึกการแก้ไขแล้ว แต่มีคำเตือนการซิงก์: ${data.warnings.join(' | ')}`);
          } else {
            notify('แก้ไขรายการรายรับ-รายจ่าย และซิงก์ใบเสร็จ/บัญชีสมาชิกเรียบร้อยแล้ว');
          }
          return;
        }
        notify(`ไม่สามารถบันทึกการแก้ไขแบบเชื่อมโยงได้: ${data?.error || `รหัส ${resp.status}`}`);
        return;
      } catch (err: any) {
        notify(`เชื่อมต่อเซิร์ฟเวอร์เพื่อแก้ไขรายการไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`);
        return;
      }
    }

    updateCashflow({
      ...cashflowRef.current,
      entries: cashflowRef.current.entries.map(e => (e.id === updated.id ? updated : e))
    });
  };

  const applyServerCascadeDeleteState = useCallback(
    (data: any) => {
      if (!data) return;
      if (Array.isArray(data.notices) && Array.isArray(data.receipts)) {
        const cleanBilling = sanitizeUniqueBillingState({
          notices: data.notices,
          receipts: data.receipts,
          auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : billingRef.current.auditLogs
        });
        billingRef.current = cleanBilling;
        setBilling(cleanBilling);
        invalidatePortalConfigCache('acq_billing_pos_data');
        try {
          localStorage.setItem('iab_acq_billing_pos_data', JSON.stringify(cleanBilling));
        } catch {}
      }
      if (Array.isArray(data.entries)) {
        const nextCf: CashFlowBudgetState = {
          ...cashflowRef.current,
          entries: data.entries
        };
        cashflowRef.current = nextCf;
        setCashflow(nextCf);
        invalidatePortalConfigCache('acq_cashflow_data');
        try {
          localStorage.setItem('iab_acq_cashflow_data', JSON.stringify(nextCf));
        } catch {}
      }
      const detail = {
        source: 'acquisition_finance',
        affectedMbrids: Array.isArray(data.affectedMbrids) ? data.affectedMbrids : []
      };
      window.dispatchEvent(new CustomEvent('iab-billing-pos-updated', { detail }));
      window.dispatchEvent(new CustomEvent('iab-cashflow-updated', { detail }));
      window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail }));
      broadcastLibrarySync('billing_pos', detail);
      broadcastLibrarySync('cashflow', detail);
      broadcastLibrarySync('member_account', detail);
    },
    [sanitizeUniqueBillingState]
  );

  const handleDeleteCashFlowEntry = async (entryId: string) => {
    const target = cashflowRef.current.entries.find(e => e.id === entryId);
    if (!target) return;

    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/fines/cascade-delete', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'cashflow',
          targetId: entryId,
          operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        if (target.type === 'expense' && target.fundId) {
          updateProcurement({
            ...procurement,
            funds: procurement.funds.map(f =>
              f.id === target.fundId
                ? { ...f, spentAmount: Math.max(0, Number((f.spentAmount - target.amount).toFixed(2))) }
                : f
            )
          });
        }
        applyServerCascadeDeleteState(data);
        const linkedSummary: string[] = [];
        if (Array.isArray(data.deletedMemberAccounts) && data.deletedMemberAccounts.length > 0) {
          linkedSummary.push('ลบรายการชำระค่าปรับในบัญชีสมาชิก');
        }
        if (Number(data.removedReceiptCount || 0) > 0) {
          linkedSummary.push('ลบใบเสร็จที่เชื่อมโยง');
        }
        if (Number(data.revertedNoticeCount || 0) > 0) {
          linkedSummary.push('ปรับใบแจ้งหนี้กลับเป็นค้างชำระ');
        }
        notify(
          linkedSummary.length > 0
            ? `ลบรายการรายรับ-รายจ่าย และ${linkedSummary.join(' / ')} เรียบร้อยแล้ว`
            : 'ลบรายการรายรับ-รายจ่ายและบันทึกฐานข้อมูลเรียบร้อยแล้ว'
        );
        return;
      }
      const errMsg =
        resp.status === 401
          ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่ก่อนลบรายการ'
          : data?.error || `เซิร์ฟเวอร์ตอบกลับรหัส ${resp.status}`;
      notify(`ไม่สามารถลบรายการรายรับ-รายจ่ายได้: ${errMsg}`, 'error');
    } catch (err: any) {
      notify(
        `เชื่อมต่อเซิร์ฟเวอร์เพื่อลบรายการรายรับ-รายจ่ายไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`,
        'error'
      );
    }
  };

  const handleSaveAnnualBudgetCap = (fiscalYear: string, projectName: string, capAmount: number) => {
    const cleanProject = normalizeFundProjectCategory(projectName);
    const nextProjectCaps: Record<string, Record<string, number>> = {
      ...(procurement.projectAnnualBudgetCaps || {}),
      [fiscalYear]: {
        ...(procurement.projectAnnualBudgetCaps?.[fiscalYear] || {}),
        [cleanProject]: capAmount
      }
    };
    const nextTotalForYear = getTotalAnnualBudgetCapForYear(
      {
        funds: procurement.funds,
        annualBudgetCaps: procurement.annualBudgetCaps,
        projectAnnualBudgetCaps: nextProjectCaps
      },
      fiscalYear
    );
    updateProcurement({
      ...procurement,
      activeFiscalYear: fiscalYear,
      projectAnnualBudgetCaps: nextProjectCaps,
      annualBudgetCaps: {
        ...(procurement.annualBudgetCaps || {}),
        [fiscalYear]: nextTotalForYear
      }
    });
  };

  const handleSaveFund = (fund: FiscalFundBudget) => {
    const exists = procurement.funds.some(f => f.id === fund.id);
    updateProcurement({
      ...procurement,
      funds: exists ? procurement.funds.map(f => (f.id === fund.id ? fund : f)) : [...procurement.funds, fund]
    });
  };

  const handleDeleteFund = (fundId: string) => {
    updateProcurement({
      ...procurement,
      funds: procurement.funds.filter(f => f.id !== fundId)
    });
    notify('ลบหมวดงบประมาณเรียบร้อยแล้ว');
  };

  const handleAttachPoReceiptImage = (
    poId: string,
    file: { fileName: string; mimeType: string; dataUrl: string; storagePath?: string; sizeBytes?: number }
  ) => {
    const storedRef = file.storagePath || file.dataUrl;
    updateProcurement({
      ...procurement,
      purchaseOrders: procurement.purchaseOrders.map(p =>
        p.id === poId
          ? {
              ...p,
              receiptImageName: file.fileName,
              receiptImageMimeType: file.mimeType,
              receiptImageDataUrl: storedRef,
              receiptStoragePath: file.storagePath,
              receiptFileSizeBytes: file.sizeBytes,
            }
          : p
      ),
      goodsReceipts: procurement.goodsReceipts.map(g =>
        g.poId === poId && !g.receiptImageDataUrl && !g.receiptStoragePath
          ? {
              ...g,
              receiptImageName: file.fileName,
              receiptImageMimeType: file.mimeType,
              receiptImageDataUrl: storedRef,
              receiptStoragePath: file.storagePath,
              receiptFileSizeBytes: file.sizeBytes,
            }
          : g
      )
    });
  };

  const handleAttachGrReceiptImage = (
    grId: string,
    file: { fileName: string; mimeType: string; dataUrl: string; storagePath?: string; sizeBytes?: number }
  ) => {
    const storedRef = file.storagePath || file.dataUrl;
    const targetGr = procurement.goodsReceipts.find(g => g.id === grId);
    updateProcurement({
      ...procurement,
      goodsReceipts: procurement.goodsReceipts.map(g =>
        g.id === grId
          ? {
              ...g,
              receiptImageName: file.fileName,
              receiptImageMimeType: file.mimeType,
              receiptImageDataUrl: storedRef,
              receiptStoragePath: file.storagePath,
              receiptFileSizeBytes: file.sizeBytes,
            }
          : g
      ),
      purchaseOrders: targetGr
        ? procurement.purchaseOrders.map(p =>
            p.id === targetGr.poId
              ? {
                  ...p,
                  receiptImageName: file.fileName,
                  receiptImageMimeType: file.mimeType,
                  receiptImageDataUrl: storedRef,
                  receiptStoragePath: file.storagePath,
                  receiptFileSizeBytes: file.sizeBytes,
                }
              : p
          )
        : procurement.purchaseOrders
    });
  };

  const handleAttachPvSlip = (
    pvId: string,
    file: { fileName: string; mimeType: string; dataUrl: string; storagePath?: string; sizeBytes?: number }
  ) => {
    const storedRef = file.storagePath || file.dataUrl;
    updateProcurement({
      ...procurement,
      paymentVouchers: procurement.paymentVouchers.map(v =>
        v.id === pvId
          ? {
              ...v,
              proofFileName: file.fileName,
              proofMimeType: file.mimeType,
              proofDataUrl: storedRef,
              proofStoragePath: file.storagePath,
              proofFileSizeBytes: file.sizeBytes,
            }
          : v
      )
    });
  };

  const handleSaveDailyClosing = (closing: DailyCashClosing) => {
    updateCashflow({
      ...cashflow,
      closings: [closing, ...cashflow.closings]
    });
  };

  const handleDeleteDailyClosing = (closingId: string) => {
    updateCashflow({
      ...cashflow,
      closings: cashflow.closings.filter(c => c.id !== closingId)
    });
  };

  const handleSaveFineSummaryArchive = (doc: FineSummaryArchiveDoc) => {
    updateCashflow({
      ...cashflow,
      fineSummaryArchives: [doc, ...(cashflow.fineSummaryArchives || [])]
    });
  };

  const handleDeleteFineSummaryArchive = (docId: string) => {
    updateCashflow({
      ...cashflow,
      fineSummaryArchives: (cashflow.fineSummaryArchives || []).filter(d => d.id !== docId)
    });
  };

  const handleAddBudgetDocument = (doc: BudgetDocumentItem) => {
    updateBudgetDocs({
      ...budgetDocs,
      documents: [doc, ...budgetDocs.documents]
    });
  };

  const handleUpdateBudgetDocument = (doc: BudgetDocumentItem) => {
    updateBudgetDocs({
      ...budgetDocs,
      documents: budgetDocs.documents.map(d => (d.id === doc.id ? doc : d))
    });
  };

  const handleDeleteBudgetDocument = (docId: string) => {
    updateBudgetDocs({
      ...budgetDocs,
      documents: budgetDocs.documents.filter(d => d.id !== docId)
    });
  };

  const handleIssueReceipt = async (receipt: FinancialReceipt, noticeId?: string, backendFineId?: string) => {
    const linkedNotice = noticeId ? billingRef.current.notices.find(n => n.id === noticeId) : undefined;
    const normalizedReceipt: FinancialReceipt = linkedNotice
      ? {
          ...receipt,
          accountCategory: receipt.accountCategory || getNoticeDisplayTypeLabel(linkedNotice)
        }
      : receipt;

    const authToken = getPortalAdminAuthToken();
    const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) authHeaders.Authorization = `Bearer ${authToken}`;

    const today = getTodayIsoDate();

    // Detect whether this receipt includes a lost/damaged book fine + processing fee split
    const procItems = receipt.items.filter(
      it => it.categoryTag === 'processing_fee' || /ค่าดำเนินการ/.test(it.description)
    );
    const nonProcItems = receipt.items.filter(
      it => it.categoryTag !== 'processing_fee' && !/ค่าดำเนินการ/.test(it.description)
    );
    const hasExplicitSplit = procItems.length > 0 && nonProcItems.length > 0;
    const isLostNoticeWithFee =
      linkedNotice?.reasonType === 'damaged_lost' &&
      Number(linkedNotice.processingFee || 0) > 0 &&
      receipt.totalAmount > Number(linkedNotice.processingFee || 0);

    let lostFineAmount = 0;
    let processingFeeAmount = 0;
    if (hasExplicitSplit) {
      processingFeeAmount = Number(procItems.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2));
      lostFineAmount = Number(nonProcItems.reduce((s, i) => s + Number(i.amount || 0), 0).toFixed(2));
    } else if (isLostNoticeWithFee) {
      processingFeeAmount = Number(linkedNotice!.processingFee || 0);
      lostFineAmount = Number((receipt.totalAmount - processingFeeAmount).toFixed(2));
    }
    const shouldSplitLostBook = lostFineAmount > 0 && processingFeeAmount > 0;

    // Resolve member info (mbrid, barcode, name, department from class & degree) reliably
    let memberLookupError = '';
    const resolveTargetMemberInfo = async (): Promise<
      { mbrid: number; barcode?: string; name?: string; department?: string } | undefined
    > => {
      const formatDept = (m: any): string | undefined => {
        const cls = String(m?.class || '').trim();
        const deg = String(m?.degree || '').trim();
        const parts = [cls, deg].filter(p => p && p !== '-' && p !== 'ไม่ระบุ');
        return parts.length > 0 ? Array.from(new Set(parts)).join(', ') : undefined;
      };

      if (linkedNotice?.memberMbrid && linkedNotice.memberMbrid > 0) {
        try {
          const resp = await fetch(`/api/members/${linkedNotice.memberMbrid}`, {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
            credentials: 'include'
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data?.member) {
              const m = data.member;
              return {
                mbrid: Number(m.mbrid),
                barcode: String(m.barcode_nmbr || linkedNotice.memberBarcode || ''),
                name: `${String(m.first_name || '').trim()} ${String(m.last_name || '').trim()}`.trim() || linkedNotice.memberName,
                department: formatDept(m) || linkedNotice.memberClass
              };
            }
          } else {
            memberLookupError = `ดึงข้อมูลสมาชิกรหัส ${linkedNotice.memberMbrid} ตอบกลับ ${resp.status}`;
          }
        } catch (lookupErr: any) {
          memberLookupError = lookupErr?.message || 'เชื่อมต่อฐานข้อมูลสมาชิกไม่สำเร็จ';
        }
        return {
          mbrid: linkedNotice.memberMbrid,
          barcode: linkedNotice.memberBarcode,
          name: linkedNotice.memberName,
          department: linkedNotice.memberClass
        };
      }
      const barcodeCandidate = String(linkedNotice?.memberBarcode || receipt.payerCode || '').trim();
      const nameCandidate = String(linkedNotice?.memberName || receipt.payerName || '').trim();
      const cleanName = nameCandidate
        .replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
        .trim();
      const queries: string[] = [];
      if (barcodeCandidate && barcodeCandidate !== '-' && barcodeCandidate !== 'WALKIN') {
        queries.push(barcodeCandidate);
      }
      if (cleanName) queries.push(cleanName);

      for (const q of queries) {
        try {
          const resp = await fetch(`/api/members?q=${encodeURIComponent(q)}`, {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
            credentials: 'include'
          });
          if (!resp.ok) {
            memberLookupError = `ค้นหาสมาชิกตอบกลับรหัส ${resp.status}`;
            continue;
          }
          const data = await resp.json();
          const list = Array.isArray(data?.members) ? data.members : [];
          if (list.length === 0) continue;
          const matched =
            (barcodeCandidate && barcodeCandidate !== '-' && barcodeCandidate !== 'WALKIN'
              ? list.find(
                  (m: any) =>
                    String(m.barcode_nmbr || '').trim().toLowerCase() === barcodeCandidate.toLowerCase()
                )
              : undefined) ||
            list.find((m: any) => {
              const full = `${m.pre_name || ''}${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
              const plain = `${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
              return full === nameCandidate.toLowerCase() || plain === cleanName.toLowerCase();
            }) ||
            (list.length === 1 ? list[0] : undefined);

          if (matched?.mbrid) {
            return {
              mbrid: Number(matched.mbrid),
              barcode: String(matched.barcode_nmbr || ''),
              name: `${String(matched.first_name || '').trim()} ${String(matched.last_name || '').trim()}`.trim(),
              department: formatDept(matched)
            };
          }
        } catch (lookupErr: any) {
          memberLookupError = lookupErr?.message || 'เชื่อมต่อฐานข้อมูลสมาชิกไม่สำเร็จ';
        }
      }
      return undefined;
    };

    const isFineRelatedPayment =
      linkedNotice?.reasonType === 'overdue_fine' ||
      linkedNotice?.reasonType === 'damaged_lost' ||
      receipt.items.some(
        it =>
          it.categoryTag === 'overdue_fine' ||
          it.categoryTag === 'lost_fine' ||
          /ค่าปรับ|เกินกำหนด|ค้างส่ง|หนังสือหาย|หนังสือชำรุด|ชดใช้/.test(it.description)
      ) ||
      /ค่าปรับ|หาย|ชำรุด/.test(String(receipt.accountCategory || linkedNotice?.accountCategory || ''));

    // Step 1: Settle member_account FIRST so we never issue a dangling receipt when DB payment fails
    let linkedMemberAccountKey: string | undefined;
    const issueWarnings: string[] = [];
    const resolvedMember = await resolveTargetMemberInfo();
    const targetMbrid = isFineRelatedPayment ? resolvedMember?.mbrid : undefined;

    if (
      isFineRelatedPayment &&
      !targetMbrid &&
      String(linkedNotice?.memberBarcode || receipt.payerCode || '').trim().toUpperCase() !== 'WALKIN'
    ) {
      issueWarnings.push(
        `ไม่พบข้อมูลสมาชิกสำหรับตัดยอดบัญชีค่าปรับอัตโนมัติ${memberLookupError ? ` (${memberLookupError})` : ''}`
      );
    }

    if (targetMbrid) {
      try {
        const priorPaidOnNotice = linkedNotice ? Number(linkedNotice.paidAmount || 0) : 0;
        const settleAmt =
          priorPaidOnNotice > 0.009 && linkedNotice && linkedNotice.netAmount > priorPaidOnNotice
            ? Number((linkedNotice.netAmount - priorPaidOnNotice).toFixed(2))
            : receipt.totalAmount;
        const amtText = Number.isInteger(settleAmt) ? String(settleAmt) : settleAmt.toFixed(2);
        const payLabel =
          receipt.paymentMethodLabel ||
          (receipt.paymentMethod === 'cash'
            ? 'เงินสด'
            : receipt.paymentMethod === 'qr'
            ? 'QR Payment'
            : 'โอนเงินธนาคาร');
        const allNoticeBooksWaived = Boolean(
          linkedNotice &&
            Array.isArray(linkedNotice.books) &&
            linkedNotice.books.length > 0 &&
            linkedNotice.books.every(b => Boolean(b.waived))
        );
        const isWaivedLostCollectingOverdueOnly = Boolean(
          linkedNotice &&
            linkedNotice.reasonType === 'damaged_lost' &&
            Number(linkedNotice.overdueFineAmount || 0) > 0.009 &&
            (Boolean(linkedNotice.processingFeeWaived) ||
              linkedNotice.compensationOption === 'replace_book' ||
              linkedNotice.compensationOption === 'found_book' ||
              allNoticeBooksWaived) &&
            Math.abs(settleAmt - Number(linkedNotice.overdueFineAmount || 0)) < 0.02
        );
        const isSettlingRemainingOverdue =
          isWaivedLostCollectingOverdueOnly ||
          (priorPaidOnNotice > 0.009 &&
            Boolean(linkedNotice) &&
            Number(linkedNotice?.overdueFineAmount || 0) > 0 &&
            Math.abs(settleAmt - Number(linkedNotice?.overdueFineAmount || 0)) < 0.02);
        const isLostOrProcPayment =
          !isSettlingRemainingOverdue &&
          (linkedNotice?.reasonType === 'damaged_lost' ||
            shouldSplitLostBook ||
            receipt.items.some(
              it =>
                Number(it.amount || 0) > 0.009 &&
                (it.categoryTag === 'lost_fine' ||
                  it.categoryTag === 'processing_fee' ||
                  /หนังสือหาย|หนังสือชำรุด|สูญหาย|ชำรุด|ชดใช้|ค่าดำเนินการ/i.test(it.description))
            ));
        const noticeBarcodes = Array.isArray(linkedNotice?.books)
          ? linkedNotice!.books
              .map(b => String(b?.barcode || '').trim())
              .filter(s => s && s !== '-')
          : [];
        const fallbackDescForBarcode = `${linkedNotice?.description || ''} ${receipt.items.map(i => i.description).join(' ')}`;
        const extractedDescBarcode =
          fallbackDescForBarcode.match(/(?:barcode\s*=\s*|บาร์โค้ด\s+)([A-Za-z0-9_-]+)/i)?.[1] || '';
        const primaryBarcode = noticeBarcodes[0] || extractedDescBarcode;
        const barcodeDescPart = primaryBarcode ? ` (บาร์โค้ด ${primaryBarcode})` : '';
        const noticeRefPart = linkedNotice?.noticeNo ? ` [${linkedNotice.noticeNo}]` : '';
        const posAccountDesc = isSettlingRemainingOverdue
          ? `ชำระค่าปรับเกินกำหนด${Number(linkedNotice?.overdueDays || 0) > 0 ? ` ${linkedNotice!.overdueDays} วัน` : ''}${linkedNotice?.bookTitle ? ` : ${linkedNotice.bookTitle}` : ''}${barcodeDescPart} (${payLabel})${noticeRefPart} [${receipt.receiptNo}]`
          : isLostOrProcPayment
            ? `ชำระค่าปรับหนังสือหาย/ชำรุด ${amtText} บาท${barcodeDescPart} (${payLabel})${noticeRefPart} [${receipt.receiptNo}]`
            : `ชำระค่าปรับเกินกำหนด ${amtText} บาท${barcodeDescPart} (${payLabel})${noticeRefPart} [${receipt.receiptNo}]`;
        const payResp = await fetch(`/api/members/${targetMbrid}/account`, {
          method: 'POST',
          headers: authHeaders,
          credentials: 'include',
          body: JSON.stringify({
            transaction_type_cd: isLostOrProcPayment ? '-r' : '-p',
            amount: settleAmt,
            description: posAccountDesc,
            payment_method: receipt.paymentMethod,
            payment_method_label: payLabel,
            operator_name: currentOperator,
            skip_cashflow_sync: true,
            skip_billing_sync: true
          })
        });
        const payJson = await payResp.json().catch(() => null);
        if (!payResp.ok || !payJson?.success) {
          const errMsg = payJson?.error || `เซิร์ฟเวอร์ตอบกลับสถานะ ${payResp.status}`;
          notify(
            `ไม่สามารถบันทึกรับชำระในบัญชีสมาชิกได้ (${errMsg}) — ยกเลิกการออกใบเสร็จเพื่อป้องกันข้อมูลไม่ตรงกัน`,
            'error'
          );
          return false;
        }
        if (payJson?.linkedMemberAccountKey) {
          linkedMemberAccountKey = String(payJson.linkedMemberAccountKey);
        }
        if (Array.isArray(payJson?.warnings) && payJson.warnings.length > 0) {
          issueWarnings.push(...payJson.warnings);
        }
      } catch (payErr: any) {
        notify(
          `ไม่สามารถบันทึกรับชำระในบัญชีสมาชิกได้ (${payErr?.message || 'เชื่อมต่อฐานข้อมูลไม่สำเร็จ'}) — ยกเลิกการออกใบเสร็จเพื่อป้องกันข้อมูลไม่ตรงกัน`,
          'error'
        );
        return false;
      }
    }

    const isLegacyMemberFineId = Boolean(
      backendFineId &&
        !/^(?:lost_round_|acc_|mbr_bal_)/i.test(String(backendFineId).trim())
    );
    if (isLegacyMemberFineId && backendFineId) {
      try {
        const fineResp = await fetch(`/api/fines/${encodeURIComponent(backendFineId)}/pay`, {
          method: 'POST',
          headers: authHeaders,
          credentials: 'include',
          body: JSON.stringify({
            skipMemberAccountSync: true,
            operator_name: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
          })
        });
        if (!fineResp.ok) {
          const fineErrJson = await fineResp.json().catch(() => null);
          issueWarnings.push(
            `อัปเดตสถานะค่าปรับยืม-คืนไม่สำเร็จ: ${fineErrJson?.error || `รหัส ${fineResp.status}`}`
          );
        }
      } catch (fineErr: any) {
        issueWarnings.push(`อัปเดตสถานะค่าปรับยืม-คืนไม่สำเร็จ: ${fineErr?.message || 'เชื่อมต่อไม่สำเร็จ'}`);
      }
    }

    // Step 2: Persist updated Billing Notice & Receipt
    const nextLinkedKeys =
      noticeId && linkedNotice
        ? Array.from(
            new Set([
              ...(linkedNotice.linkedAccountKeys || []),
              ...(linkedMemberAccountKey ? [linkedMemberAccountKey] : [])
            ])
          )
        : undefined;

    await updateBilling({
      ...billingRef.current,
      receipts: [normalizedReceipt, ...billingRef.current.receipts],
      notices: noticeId
        ? billingRef.current.notices.map(n =>
            n.id === noticeId
              ? {
                  ...n,
                  status: 'paid',
                  paidAmount: n.netAmount,
                  remainingAmount: 0,
                  receiptNo: normalizedReceipt.receiptNo,
                  ...(targetMbrid ? { memberMbrid: n.memberMbrid || targetMbrid } : {}),
                  ...(nextLinkedKeys ? { linkedAccountKeys: nextLinkedKeys } : {})
                }
              : n
          )
        : billingRef.current.notices
    });

    if (issueWarnings.length > 0) {
      notify(`ออกใบเสร็จ ${normalizedReceipt.receiptNo} แล้ว (คำเตือน: ${issueWarnings.join(' · ')})`, 'warning');
    } else {
      notify(`ออกใบเสร็จรับเงิน ${normalizedReceipt.receiptNo} เรียบร้อย และบันทึกเข้ารายรับประจำวันแล้ว`);
    }

    const baseCashflow = cashflowRef.current;
    const nowTs = Date.now();
    const hasSplitItems =
      shouldSplitLostBook ||
      linkedNotice?.reasonType === 'damaged_lost' ||
      receipt.items.length > 1 ||
      receipt.items.some(
        it =>
          it.categoryTag === 'lost_fine' ||
          it.categoryTag === 'processing_fee' ||
          /หาย|ชำรุด|ค่าดำเนินการ/.test(it.description)
      );

    // Requirement 5: Split CashFlow into separate income sub-entries (each book + 50 THB proc fee + overdue fine if > 0)
    // whose sum strictly equals receipt.totalAmount
    const itemsForCashflow =
      linkedNotice?.reasonType === 'damaged_lost' && receipt.items.length <= 1
        ? buildConsolidatedLostNoticeItems({
            books: linkedNotice.books,
            bookTitle: linkedNotice.bookTitle,
            bookReplacementAmount: linkedNotice.bookReplacementAmount,
            processingFee: linkedNotice.processingFee,
            processingFeeWaived: linkedNotice.processingFeeWaived,
            processingFeeWaivedReason: linkedNotice.processingFeeWaivedReason || linkedNotice.waiverReason,
            overdueDays: linkedNotice.overdueDays,
            overdueFineAmount: linkedNotice.overdueFineAmount,
            incidentSubtype: linkedNotice.incidentSubtype,
            fallbackDescription: linkedNotice.description,
            fallbackAmount: receipt.totalAmount
          })
        : receipt.items.map(it => ({
            description: it.description,
            amount: Number(it.amount || 0),
            categoryTag:
              it.categoryTag ||
              (/ค่าดำเนินการ/.test(it.description)
                ? ('processing_fee' as const)
                : /เกินกำหนด|ค้างส่ง/.test(it.description)
                  ? ('overdue_fine' as const)
                  : /หาย|ชำรุด|ชดใช้/.test(it.description)
                    ? ('lost_fine' as const)
                    : ('general' as const))
          }));

    if (hasSplitItems && itemsForCashflow.length > 0) {
      const splitEntries = buildSplitCashflowEntries({
        baseId: `rcp_${nowTs}`,
        date: today,
        receiptNo: receipt.receiptNo,
        linkedReceiptId: receipt.id,
        linkedMemberAccountKey,
        payerName: receipt.payerName,
        payerCode: resolvedMember?.barcode || receipt.payerCode,
        memberMbrid: resolvedMember?.mbrid,
        memberBarcode: resolvedMember?.barcode || receipt.payerCode,
        memberName: resolvedMember?.name || receipt.payerName,
        memberDepartment: resolvedMember?.department || linkedNotice?.memberClass || receipt.payerClass,
        paymentMethod: receipt.paymentMethod,
        paymentMethodLabel:
          receipt.paymentMethodLabel ||
          (receipt.paymentMethod === 'qr'
            ? 'QR PromptPay'
            : receipt.paymentMethod === 'transfer'
              ? 'โอนผ่านบัญชีธนาคาร'
              : 'เงินสด'),
        recordedBy: currentOperator,
        items: itemsForCashflow,
        totalAmount: receipt.totalAmount,
        notes: linkedNotice ? `อ้างอิงใบแจ้งหนี้ ${linkedNotice.noticeNo}` : undefined
      });

      const noticeKeysSet = new Set<string>([
        ...(linkedNotice?.linkedAccountKeys || []),
        ...(linkedMemberAccountKey ? [linkedMemberAccountKey] : [])
      ]);
      const cleanedBaseEntries = baseCashflow.entries.filter(e => {
        if (!e) return false;
        if (e.linkedReceiptId === receipt.id) return false;
        if (linkedNotice?.noticeNo && e.referenceNo === linkedNotice.noticeNo) return false;
        if (e.linkedMemberAccountKey && noticeKeysSet.has(e.linkedMemberAccountKey)) return false;
        return true;
      });

      await updateCashflow({
        ...baseCashflow,
        entries: [...splitEntries, ...cleanedBaseEntries]
      });
    } else {
      const memberMeta = {
        ...(resolvedMember?.mbrid ? { memberMbrid: resolvedMember.mbrid } : {}),
        ...(resolvedMember?.barcode || receipt.payerCode
          ? { memberBarcode: resolvedMember?.barcode || receipt.payerCode }
          : {}),
        ...(resolvedMember?.name || receipt.payerName
          ? { memberName: resolvedMember?.name || receipt.payerName }
          : {}),
        ...(resolvedMember?.department || linkedNotice?.memberClass || receipt.payerClass
          ? { memberDepartment: resolvedMember?.department || linkedNotice?.memberClass || receipt.payerClass }
          : {})
      };
      const rawSelectedCat = receipt.accountCategory || linkedNotice?.accountCategory;
      const inferredCategory = normalizeCashFlowIncomeCategory(
        rawSelectedCat ||
          (receipt.items[0]?.description.includes('สมาชิก')
            ? 'ค่าสมัครและต่ออายุสมาชิก'
            : receipt.items[0]?.description.includes('ถ่ายเอกสาร') || receipt.items[0]?.description.includes('พิมพ์')
            ? 'ค่าถ่ายเอกสาร/พิมพ์งาน'
            : 'ค่าปรับเกินกำหนด'),
        receipt.items.map(i => i.description).join(' ')
      );

      const cfEntry: CashFlowEntry = {
        id: `cf_rcp_${nowTs}`,
        type: 'income',
        date: today,
        documentDate: today,
        documentNo: receipt.receiptNo,
        category: inferredCategory,
        title: `รับชำระตามใบเสร็จ ${receipt.receiptNo} (${receipt.payerName})`,
        referenceNo: receipt.receiptNo,
        paymentMethod: receipt.paymentMethod,
        paymentMethodLabel: receipt.paymentMethodLabel,
        amount: receipt.totalAmount,
        linkedReceiptId: receipt.id,
        linkedMemberAccountKey,
        ...memberMeta,
        recordedBy: currentOperator
      };
      await updateCashflow({
        ...baseCashflow,
        entries: [cfEntry, ...baseCashflow.entries]
      });
    }
    // Notify other panels ONLY AFTER billing notices, receipt, and cashflow have been persisted to Supabase
    if (targetMbrid) {
      window.dispatchEvent(
        new CustomEvent('iab-member-account-updated', {
          detail: { mbrid: targetMbrid, source: 'acquisition_finance' }
        })
      );
      broadcastLibrarySync('member_account', { mbrid: targetMbrid });
    }
    return true;
  };

  const handleWaiveNotice = async (noticeId: string, waiveAmount: number, reason: string, approvedBy: string): Promise<boolean> => {
    const target = billingRef.current.notices.find(n => n.id === noticeId);
    if (!target) return false;
    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/fines/waive-notice', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          noticeId,
          waiveAmount,
          reason,
          approvedBy,
          operatorName: currentOperator || approvedBy || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        applyServerCascadeDeleteState(data);
        if (Array.isArray(data.warnings) && data.warnings.length > 0) {
          notify(`บันทึกลดหย่อนใบแจ้งหนี้ ${target.noticeNo} แล้ว แต่มีคำเตือน: ${data.warnings.join(' | ')}`, 'warning');
        } else {
          notify(`ลดหย่อนค่าปรับใบแจ้งหนี้ ${target.noticeNo} และปรับยอดบัญชีสมาชิกเรียบร้อยแล้ว`);
        }
        return true;
      }
      const errMsg =
        resp.status === 401
          ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่'
          : data?.error || `รหัส ${resp.status}`;
      notify(`ไม่สามารถบันทึกรายการลดหย่อนได้: ${errMsg}`, 'error');
      return false;
    } catch (err: any) {
      notify(`เชื่อมต่อเซิร์ฟเวอร์เพื่อลดหย่อนค่าปรับไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`, 'error');
      return false;
    }
  };

  const handleUpdateReceipt = async (updated: FinancialReceipt): Promise<boolean> => {
    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/fines/sync-update', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'receipt',
          payload: updated,
          operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        applyServerCascadeDeleteState(data);
        if (Array.isArray(data.warnings) && data.warnings.length > 0) {
          notify(`แก้ไขใบเสร็จ ${updated.receiptNo} แล้ว แต่มีคำเตือนการซิงก์: ${data.warnings.join(' | ')}`, 'warning');
        } else {
          notify(`แก้ไขใบเสร็จ ${updated.receiptNo} และซิงก์รายรับ-รายจ่าย/บัญชีสมาชิกเรียบร้อยแล้ว`);
        }
        return true;
      }
      const errMsg =
        resp.status === 401
          ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่'
          : data?.error || `รหัส ${resp.status}`;
      notify(`ไม่สามารถแก้ไขใบเสร็จแบบเชื่อมโยงได้: ${errMsg}`, 'error');
      return false;
    } catch (err: any) {
      notify(`เชื่อมต่อเซิร์ฟเวอร์เพื่อแก้ไขใบเสร็จไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`, 'error');
      return false;
    }
  };

  const handleVoidReceipt = async (receiptId: string, reason: string, approvedBy: string): Promise<boolean> => {
    const target = billingRef.current.receipts.find(r => r.id === receiptId);
    if (!target || target.status === 'voided') return false;

    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/fines/cascade-delete', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'void_receipt',
          targetId: receiptId,
          reason,
          approvedBy,
          operatorName: currentOperator || approvedBy || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        applyServerCascadeDeleteState(data);
        notify(`ยกเลิกใบเสร็จรับเงิน ${target.receiptNo} และอัปเดตใบแจ้งหนี้/บัญชีสมาชิก/รายรับ-รายจ่ายเรียบร้อยแล้ว`);
        return true;
      }
      const errMsg =
        resp.status === 401
          ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่ก่อนยกเลิกใบเสร็จ'
          : data?.error || `เซิร์ฟเวอร์ตอบกลับรหัส ${resp.status}`;
      notify(`ไม่สามารถยกเลิกใบเสร็จ ${target.receiptNo} ได้: ${errMsg}`, 'error');
      return false;
    } catch (err: any) {
      notify(
        `เชื่อมต่อเซิร์ฟเวอร์เพื่อยกเลิกใบเสร็จไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`,
        'error'
      );
      return false;
    }
  };

  const handleDeleteReceipt = async (receiptId: string): Promise<boolean> => {
    const target = billingRef.current.receipts.find(r => r.id === receiptId);
    if (!target) return false;

    try {
      const authToken = getPortalAdminAuthToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const resp = await fetch('/api/fines/cascade-delete', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          targetType: 'receipt',
          targetId: receiptId,
          operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
        })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success) {
        applyServerCascadeDeleteState(data);
        notify(`ลบใบเสร็จรับเงิน ${target.receiptNo} และอัปเดตใบแจ้งหนี้/บัญชีสมาชิก/รายรับ-รายจ่ายเรียบร้อยแล้ว`);
        return true;
      }
      const errMsg =
        resp.status === 401
          ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่ก่อนลบใบเสร็จ'
          : data?.error || `เซิร์ฟเวอร์ตอบกลับรหัส ${resp.status}`;
      notify(`ไม่สามารถลบใบเสร็จ ${target.receiptNo} ได้: ${errMsg}`, 'error');
      return false;
    } catch (err: any) {
      notify(
        `เชื่อมต่อเซิร์ฟเวอร์เพื่อลบใบเสร็จไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`,
        'error'
      );
      return false;
    }
  };

  const handleCreateNotice = async (notice: BillingNoticeInvoice): Promise<BillingNoticeInvoice | null> => {
    const authToken = getPortalAdminAuthToken();
    const authHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) authHeaders.Authorization = `Bearer ${authToken}`;

    let targetMbrid: number | undefined =
      notice.memberMbrid && notice.memberMbrid > 0 ? Number(notice.memberMbrid) : undefined;

    // Try resolving member mbrid by barcode or name if not explicitly selected from dropdown
    if (!targetMbrid) {
      const bar = String(notice.memberBarcode || '').trim();
      const name = String(notice.memberName || '').trim();
      const cleanName = name.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim();
      const queries: string[] = [];
      if (bar && bar !== '-' && bar.toUpperCase() !== 'WALKIN') queries.push(bar);
      if (cleanName) queries.push(cleanName);
      for (const q of queries) {
        try {
          const resp = await fetch(`/api/members?q=${encodeURIComponent(q)}`, {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
            credentials: 'include'
          });
          if (!resp.ok) continue;
          const data = await resp.json().catch(() => null);
          const list = Array.isArray(data?.members) ? data.members : [];
          const hit =
            (bar && bar !== '-'
              ? list.find((m: any) => String(m.barcode_nmbr || '').trim().toLowerCase() === bar.toLowerCase())
              : undefined) ||
            list.find((m: any) => {
              const full = `${m.pre_name || ''}${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
              const plain = `${m.first_name || ''} ${m.last_name || ''}`.trim().toLowerCase();
              return full === name.toLowerCase() || plain === cleanName.toLowerCase();
            }) ||
            (list.length === 1 ? list[0] : undefined);
          if (hit?.mbrid) {
            targetMbrid = Number(hit.mbrid);
            break;
          }
        } catch {
          // ignore and try next query
        }
      }
    }

    let enrichedNotice: BillingNoticeInvoice = {
      ...notice,
      ...(targetMbrid ? { memberMbrid: targetMbrid } : {})
    };
    let syncedToMemberAccount = false;

    const isWarningOnlyNotice =
      notice.reasonType === 'overdue_14_warning' || Boolean(notice.isWarningOnly);
    const netAmt = Number(notice.netAmount || notice.originalAmount || 0);
    if (!isWarningOnlyNotice && targetMbrid && netAmt > 0.009) {
      try {
        let currentMemberFineBalance = 0;
        const mResp = await fetch(`/api/members/${targetMbrid}`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          credentials: 'include'
        });
        if (mResp.ok) {
          const mJson = await mResp.json().catch(() => null);
          if (typeof mJson?.fineBalance === 'number') {
            currentMemberFineBalance = Number(mJson.fineBalance);
          } else if (Array.isArray(mJson?.accounts)) {
            currentMemberFineBalance = Number(
              mJson.accounts.reduce((s: number, r: any) => s + Number(r.amount || 0), 0).toFixed(2)
            );
          }
        }

        const existingUnpaidForMember = billingRef.current.notices
          .filter(
            n =>
              n.status === 'unpaid' &&
              n.reasonType !== 'overdue_14_warning' &&
              !n.isWarningOnly &&
              Number(n.memberMbrid || 0) === targetMbrid
          )
          .reduce(
            (sum, n) =>
              sum +
              Math.max(
                0,
                Number(n.remainingAmount ?? Math.max(0, Number(n.netAmount || 0) - Number(n.paidAmount || 0)))
              ),
            0
          );

        const uncoveredBalance = Math.max(0, Number((currentMemberFineBalance - existingUnpaidForMember).toFixed(2)));
        const chargeToPost = Number((netAmt - uncoveredBalance).toFixed(2));

        if (chargeToPost > 0.009) {
          const baseDesc = String(notice.description || 'ค่าปรับห้องสมุด').trim();
          const descWithNo =
            notice.noticeNo && !baseDesc.includes(notice.noticeNo)
              ? `${baseDesc} [${notice.noticeNo}]`
              : baseDesc;
          const isLostOrProcCharge =
            notice.reasonType === 'damaged_lost' ||
            Number(notice.processingFee || 0) > 0 ||
            (/หนังสือหาย|หนังสือชำรุด|สูญหาย|ชำรุด|ชดใช้|ค่าดำเนินการ/i.test(baseDesc) &&
              !/^(?:ค่าปรับ)?เกินกำหนด/.test(baseDesc));
          const postResp = await fetch(`/api/members/${targetMbrid}/account`, {
            method: 'POST',
            headers: authHeaders,
            credentials: 'include',
            body: JSON.stringify({
              transaction_type_cd: isLostOrProcCharge ? '+n' : '+c',
              amount: chargeToPost,
              description: descWithNo,
              operator_name: currentOperator || 'เจ้าหน้าที่ห้องสมุด',
              include_processing_fee: false,
              skip_billing_sync: true
            })
          });
          const postJson = await postResp.json().catch(() => null);
          if (!postResp.ok || !postJson?.success) {
            const errMsg =
              postResp.status === 401
                ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่'
                : postJson?.error || `เซิร์ฟเวอร์ตอบกลับรหัส ${postResp.status}`;
            notify(
              `ไม่สามารถบันทึกรายการค่าปรับเข้าบัญชีสมาชิกได้ (${errMsg}) — ยกเลิกการสร้างใบแจ้งหนี้เพื่อป้องกันข้อมูลไม่ตรงกัน`,
              'error'
            );
            return null;
          }
          const transid = postJson?.transaction?.transid;
          const linkedKey = postJson?.linkedMemberAccountKey;
          enrichedNotice = {
            ...enrichedNotice,
            backendFineId: transid ? `acc_${transid}` : `mbr_bal_${targetMbrid}`,
            linkedAccountKeys: linkedKey
              ? Array.from(new Set([...(enrichedNotice.linkedAccountKeys || []), String(linkedKey)]))
              : enrichedNotice.linkedAccountKeys
          };
          syncedToMemberAccount = true;
        } else {
          enrichedNotice = {
            ...enrichedNotice,
            backendFineId: enrichedNotice.backendFineId || `mbr_bal_${targetMbrid}`
          };
        }
      } catch (err: any) {
        notify(
          `เชื่อมต่อเซิร์ฟเวอร์เพื่อบันทึกค่าปรับเข้าบัญชีสมาชิกไม่สำเร็จ (${err?.message || 'เครือข่ายขัดข้อง'}) — ยกเลิกการสร้างใบแจ้งหนี้เพื่อป้องกันข้อมูลไม่ตรงกัน`,
          'error'
        );
        return null;
      }
    }

    const saved = await updateBilling({
      ...billingRef.current,
      notices: [enrichedNotice, ...billingRef.current.notices]
    });
    if (syncedToMemberAccount && targetMbrid) {
      window.dispatchEvent(
        new CustomEvent('iab-member-account-updated', {
          detail: { mbrid: targetMbrid, source: 'acquisition_finance' }
        })
      );
      broadcastLibrarySync('member_account', { mbrid: targetMbrid });
    }
    if (!saved) return null;

    broadcastLibrarySync('billing_pos', { noticeId: enrichedNotice.id });
    notify(
      isWarningOnlyNotice
        ? `สร้างใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน เลขที่ ${enrichedNotice.noticeNo} เรียบร้อยแล้ว (ยังไม่ตั้งค่าปรับในบัญชีสมาชิก)`
        : syncedToMemberAccount
        ? `ออกใบแจ้งหนี้เลขที่ ${enrichedNotice.noticeNo} และบันทึกรายการค่าปรับเข้าบัญชีสมาชิกเรียบร้อยแล้ว`
        : `ออกใบแจ้งหนี้เลขที่ ${enrichedNotice.noticeNo} เรียบร้อยแล้ว`
    );
    return enrichedNotice;
  };

  const receiptsCountByDate = (dateStr: string) =>
    billing.receipts.filter(r => r.status === 'issued' && r.issuedAt.slice(0, 10) === dateStr).length;

  return (
    <div className="space-y-4">
      {dbSaveError && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-100 px-4 py-3 rounded-xl text-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">บันทึกข้อมูล{dbSaveError.label}ลงฐานข้อมูลไม่สำเร็จ</div>
              <div className="text-rose-700 dark:text-rose-300 mt-0.5">{dbSaveError.message}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={dbSaveError.retry}
              disabled={isRetryingSave}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-semibold transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRetryingSave ? 'animate-spin' : ''}`} />
              <span>{isRetryingSave ? 'กำลังบันทึกซ้ำ...' : 'ลองบันทึกใหม่'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDbSaveError(null)}
              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {usingCacheFallback && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100 px-4 py-2.5 rounded-xl text-xs flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-medium">
              กำลังแสดงข้อมูลแคชชั่วคราวในเครื่อง (ไม่สามารถเชื่อมต่อฐานข้อมูลได้ในขณะนี้)
            </span>
          </div>
          <button
            type="button"
            onClick={() => void reloadFinanceDatasetsFromDb()}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>โหลดใหม่จากฐานข้อมูล</span>
          </button>
        </div>
      )}

      {toastMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 print:hidden border ${
            toastVariant === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
              : toastVariant === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          {toastVariant === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                toastVariant === 'error'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            />
          )}
          <span>{toastMsg}</span>
        </div>
      )}

      {(activeSubItemId === 'acq_po' ||
        activeSubItemId === 'fin_budgets' ||
        activeSubItemId === 'acq_receipt_invoice' ||
        activeSubItemId === 'acq_reports') && (
        isLoadingProcurement ? (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
            <div className="text-xs font-medium">กำลังโหลดข้อมูลทะเบียนคุมงบประมาณและการจัดซื้อจากฐานข้อมูล...</div>
          </div>
        ) : (
        <ProcurementModule
          mode={activeSubItemId}
          procurement={procurement}
          masterSettings={masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS}
          currentOperator={currentOperator}
          onChangeFiscalYear={(fy) => updateProcurement({ ...procurement, activeFiscalYear: fy })}
          onSaveAnnualBudgetCap={handleSaveAnnualBudgetCap}
          onSaveFund={handleSaveFund}
          onDeleteFund={handleDeleteFund}
          onCreatePurchaseOrder={handleCreatePurchaseOrder}
          onUpdatePurchaseOrder={handleUpdatePurchaseOrder}
          onDeletePurchaseOrder={handleDeletePurchaseOrder}
          onUpdatePoStatus={handleUpdatePoStatus}
          onAttachPoReceiptImage={handleAttachPoReceiptImage}
          onCreateGoodsReceipt={handleCreateGoodsReceiptWithSync}
          onUpdateGoodsReceipt={handleUpdateGoodsReceipt}
          onDeleteGoodsReceipt={handleDeleteGoodsReceipt}
          onAttachGrReceiptImage={handleAttachGrReceiptImage}
          onCreateVendorInvoice={handleCreateVendorInvoice}
          onUpdateVendorInvoice={handleUpdateVendorInvoice}
          onDeleteVendorInvoice={handleDeleteVendorInvoice}
          onCreatePaymentVoucher={handleCreatePaymentVoucher}
          onUpdatePaymentVoucher={handleUpdatePaymentVoucher}
          onDeletePaymentVoucher={handleDeletePaymentVoucher}
          onAttachPvSlip={handleAttachPvSlip}
          onCompletePoReceiveAndPay={handleCompletePoReceiveAndPay}
          onSaveSubstituteReceipt={handleSaveSubstituteReceipt}
          onDeleteSubstituteReceipt={handleDeleteSubstituteReceipt}
          onNotify={notify}
        />
        )
      )}

      {activeSubItemId === 'acq_project_management' && (
        <ProjectManagementModule
          funds={procurement.funds}
          purchaseOrders={procurement.purchaseOrders}
          paymentVouchers={procurement.paymentVouchers}
          annualBudgetCaps={procurement.annualBudgetCaps}
          projectAnnualBudgetCaps={procurement.projectAnnualBudgetCaps}
          activeFiscalYear={procurement.activeFiscalYear}
          currentOperator={currentOperator}
          onNotify={notify}
        />
      )}

      {activeSubItemId === 'acq_budget_docs' && (
        <BudgetDocumentsModule
          documents={budgetDocs.documents}
          activeFiscalYear={procurement.activeFiscalYear}
          currentOperator={currentOperator}
          onAddDocument={handleAddBudgetDocument}
          onUpdateDocument={handleUpdateBudgetDocument}
          onDeleteDocument={handleDeleteBudgetDocument}
          onNotify={notify}
        />
      )}

      {(activeSubItemId === 'fin_cashflow' ||
        activeSubItemId === 'fin_daily_closing' ||
        activeSubItemId === 'fin_history') && (
        <CashFlowBudgetModule
          mode={activeSubItemId}
          cashflow={cashflow}
          funds={procurement.funds}
          masterSettings={masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS}
          activeFiscalYear={procurement.activeFiscalYear}
          receiptsCountByDate={receiptsCountByDate}
          currentOperator={currentOperator}
          onAddCashFlowEntry={handleAddCashFlowEntry}
          onUpdateCashFlowEntry={handleUpdateCashFlowEntry}
          onDeleteCashFlowEntry={handleDeleteCashFlowEntry}
          onSaveDailyClosing={handleSaveDailyClosing}
          onDeleteDailyClosing={handleDeleteDailyClosing}
          onSaveFineSummaryArchive={handleSaveFineSummaryArchive}
          onDeleteFineSummaryArchive={handleDeleteFineSummaryArchive}
          onSyncMemberFinePayments={() => syncMemberFinePayments()}
          onNotify={notify}
        />
      )}

      {(activeSubItemId === 'pos_notices' ||
        activeSubItemId === 'pos_overdue_14' ||
        activeSubItemId === 'pos_receipts' ||
        activeSubItemId === 'pos_void_waiver') && (
        <BillingPosModule
          mode={activeSubItemId}
          billing={billing}
          masterSettings={masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS}
          activeFiscalYear={procurement.activeFiscalYear}
          currentOperator={currentOperator}
          onCreateNotice={handleCreateNotice}
          onUpdateNotice={async (updated) => {
            try {
              const authToken = getPortalAdminAuthToken();
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              if (authToken) headers.Authorization = `Bearer ${authToken}`;
              const resp = await fetch('/api/fines/sync-update', {
                method: 'POST',
                headers,
                credentials: 'include',
                body: JSON.stringify({
                  targetType: 'notice',
                  payload: updated,
                  operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
                })
              });
              const data = await resp.json().catch(() => null);
              if (resp.ok && data?.success) {
                applyServerCascadeDeleteState(data);
                notify(`บันทึกการแก้ไขใบแจ้งหนี้ ${updated.noticeNo} เรียบร้อยแล้ว`);
                return true;
              }
              const errMsg =
                resp.status === 401
                  ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่'
                  : data?.error || `รหัส ${resp.status}`;
              notify(`ไม่สามารถแก้ไขใบแจ้งหนี้ได้: ${errMsg}`, 'error');
              return false;
            } catch (err: any) {
              notify(`เชื่อมต่อเซิร์ฟเวอร์เพื่อแก้ไขใบแจ้งหนี้ไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`, 'error');
              return false;
            }
          }}
          onDeleteNotice={async (noticeId) => {
            const targetNotice = billingRef.current.notices.find(n => n.id === noticeId);
            try {
              const authToken = getPortalAdminAuthToken();
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              if (authToken) headers.Authorization = `Bearer ${authToken}`;
              const resp = await fetch('/api/fines/cascade-delete', {
                method: 'POST',
                headers,
                credentials: 'include',
                body: JSON.stringify({
                  targetType: 'notice',
                  targetId: noticeId,
                  operatorName: currentOperator || 'เจ้าหน้าที่ห้องสมุด'
                })
              });
              const data = await resp.json().catch(() => null);
              if (resp.ok && data?.success) {
                applyServerCascadeDeleteState(data);
                notify(
                  `ลบใบแจ้งหนี้ ${targetNotice?.noticeNo || ''} พร้อมอัปเดตบัญชีสมาชิก/ใบเสร็จ/รายรับ-รายจ่ายเรียบร้อยแล้ว`
                );
                return true;
              }
              const errMsg =
                resp.status === 401
                  ? 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่ก่อนลบใบแจ้งหนี้'
                  : data?.error || `เซิร์ฟเวอร์ตอบกลับรหัส ${resp.status}`;
              notify(`ไม่สามารถลบใบแจ้งหนี้ ${targetNotice?.noticeNo || ''} ได้: ${errMsg}`, 'error');
              return false;
            } catch (err: any) {
              notify(
                `เชื่อมต่อเซิร์ฟเวอร์เพื่อลบใบแจ้งหนี้ไม่สำเร็จ: ${err?.message || 'เครือข่ายขัดข้อง'}`,
                'error'
              );
              return false;
            }
          }}
          onSyncBackendFines={(list) => updateBilling({ ...billing, notices: [...list, ...billing.notices] })}
          onReconcilePaidNotices={() => reconcilePaidNoticesFromMemberAccounts()}
          onIssueReceipt={handleIssueReceipt}
          onUpdateReceipt={handleUpdateReceipt}
          onDeleteReceipt={handleDeleteReceipt}
          onWaiveNotice={handleWaiveNotice}
          onVoidReceipt={handleVoidReceipt}
          onNavigateToReceipts={() => onSelectSubItemId('pos_receipts')}
          onOpenMemberProfile={onOpenMemberProfile}
          onNotify={notify}
        />
      )}

      {/* Group 1 (Suggestions) & Group 5 (Book Suggestions Intake) */}
      {(activeSubItemId === 'acq_suggestions' || activeSubItemId === 'svc_book_suggestions') && (
        <BookSuggestionsModule
          mode={activeSubItemId === 'acq_suggestions' ? 'selection' : 'intake'}
          books={books}
          currentOperator={currentOperator}
          activeFiscalYear={procurement.activeFiscalYear}
          onChangeFiscalYear={(fy) => updateProcurement({ ...procurement, activeFiscalYear: fy })}
          funds={procurement.funds}
          annualBudgetCaps={procurement.annualBudgetCaps}
          projectAnnualBudgetCaps={procurement.projectAnnualBudgetCaps}
          masterSettings={masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS}
          onNotify={notify}
          onNavigateToPo={() => onSelectSubItemId('acq_po')}
        />
      )}

      {/* Group 2: Technical & Conservation */}
      {(activeSubItemId === 'tech_repair_weeding' ||
        activeSubItemId === 'tech_cover_design' ||
        activeSubItemId === 'tech_stocktaking') && (
        <TechnicalConservationModule
          mode={activeSubItemId}
          books={books}
          storageLocations={storageLocations}
          currentOperator={currentOperator}
          onNotify={notify}
        />
      )}

      {/* Group 3: Printing & Support (Spine/Barcodes, Member Cards, Shelf Guides) */}
      {(activeSubItemId === 'prt_spine_barcodes' ||
        activeSubItemId.startsWith('rpt_bcd_') ||
        activeSubItemId === 'prt_member_cards' ||
        activeSubItemId === 'prt_shelf_guides') && (
        <PrintingSupportModule
          activeSubItemId={activeSubItemId}
          books={books}
          storageLocations={storageLocations}
          librarySettings={librarySettings}
          resolvedAccent={resolvedAccent}
          onNotify={notify}
        />
      )}

      {/* Group 4: Reading Promotion */}
      {(activeSubItemId === 'promo_activities' ||
        activeSubItemId === 'promo_reading_points' ||
        activeSubItemId === 'promo_leaderboard' ||
        activeSubItemId === 'promo_certificates') && (
        <ReadingPromotionModule
          activeSubItemId={activeSubItemId}
          onSelectSubItemId={onSelectSubItemId}
          currentOperator={currentOperator}
          librarySettings={librarySettings}
          onNotify={notify}
        />
      )}

      {/* Group 5: Library Services (OPAC CMS, Room Booking, PC Logs, Gate Counter) */}
      {(activeSubItemId === 'svc_opac_cms' ||
        activeSubItemId === 'svc_room_booking' ||
        activeSubItemId === 'svc_pc_logs' ||
        activeSubItemId === 'svc_gate_counter') && (
        <LibraryServicesModule
          activeSubItemId={activeSubItemId}
          currentOperator={currentOperator}
          onNotify={notify}
        />
      )}

      {/* Group 6: Documents & Administration */}
      {(activeSubItemId === 'doc_registry' ||
        activeSubItemId === 'doc_templates' ||
        activeSubItemId === 'doc_inventory') && (
        <DocumentsAdminModule
          activeSubItemId={activeSubItemId}
          onSelectSubItemId={onSelectSubItemId}
          currentOperator={currentOperator}
          librarySettings={librarySettings}
          onNotify={notify}
        />
      )}

      {/* Utility Footer Bar: Database SQL Schema Copy Helper */}
      {(activeSubItemId.startsWith('acq_suggestions') ||
        activeSubItemId.startsWith('tech_') ||
        activeSubItemId.startsWith('prt_') ||
        activeSubItemId.startsWith('promo_') ||
        activeSubItemId.startsWith('svc_') ||
        activeSubItemId.startsWith('doc_')) && (
        <div className="flex justify-end pt-2 print:hidden">
          <button
            type="button"
            onClick={() => setShowSqlModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Database className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            ดูคำสั่ง SQL สร้างตารางฐานข้อมูล (Supabase / PostgreSQL)
          </button>
        </div>
      )}

      {showSqlModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                คำสั่ง SQL สร้างตารางฐานข้อมูลระบบบริหารงานห้องสมุด (19 ตาราง)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(LIBRARY_MANAGEMENT_SQL);
                    setCopiedSql(true);
                    notify('คัดลอกคำสั่ง SQL ลงคลิปบอร์ดแล้ว', 'success');
                    setTimeout(() => setCopiedSql(false), 2500);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql ? 'คัดลอกแล้ว' : 'คัดลอก SQL ทั้งหมด'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSqlModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex-1 bg-slate-950 text-slate-100">
              <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap">{LIBRARY_MANAGEMENT_SQL}</pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

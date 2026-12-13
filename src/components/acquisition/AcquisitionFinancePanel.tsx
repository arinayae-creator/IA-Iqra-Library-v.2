import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AcquisitionProcurementState,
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
  normalizeCashFlowIncomeCategory,
  normalizeFundProjectCategory,
  saveBillingPosData,
  saveBudgetDocumentsData,
  saveCashFlowData,
  saveProcurementData
} from '../../types/acquisitionFinance';
import { ProcurementModule } from './ProcurementModule';
import { CashFlowBudgetModule } from './CashFlowBudgetModule';
import { BillingPosModule } from './BillingPosModule';
import { BudgetDocumentsModule } from './BudgetDocumentsModule';
import { ProjectManagementModule } from './ProjectManagementModule';
import { loadFinanceReportSettingsSync } from '../../types/financeReportSettings';
import { CheckCircle2, Loader2 } from 'lucide-react';

interface AcquisitionFinancePanelProps {
  activeSubItemId: string;
  onSelectSubItemId: (id: string) => void;
  currentOperator: string;
  onOpenMemberProfile?: (target: { mbrid?: number; barcode?: string; name?: string }) => void | Promise<void>;
}

export const AcquisitionFinancePanel: React.FC<AcquisitionFinancePanelProps> = ({
  activeSubItemId,
  onSelectSubItemId,
  currentOperator,
  onOpenMemberProfile
}) => {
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
  const cashflowRef = useRef<CashFlowBudgetState>(cashflow);

  useEffect(() => {
    cashflowRef.current = cashflow;
  }, [cashflow]);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4000);
  };

  const updateProcurement = (next: AcquisitionProcurementState) => {
    setProcurement(next);
    saveProcurementData(next);
  };

  const updateCashflow = useCallback((next: CashFlowBudgetState) => {
    cashflowRef.current = next;
    setCashflow(next);
    saveCashFlowData(next);
  }, []);

  const updateBilling = (next: BillingPosState) => {
    setBilling(next);
    saveBillingPosData(next);
  };

  const updateBudgetDocs = (next: BudgetDocumentsState) => {
    setBudgetDocs(next);
    saveBudgetDocumentsData(next);
  };

  const syncMemberFinePayments = useCallback(
    async (baseState?: CashFlowBudgetState): Promise<number> => {
      try {
        const resp = await fetch('/api/fines/member-account-payments');
        if (!resp.ok) return 0;
        const data = await resp.json();
        if (!data?.success || !Array.isArray(data.entries)) return 0;

        const targetState = baseState || cashflowRef.current;
        const serverByKey = new Map<string, CashFlowEntry>();
        for (const row of data.entries as CashFlowEntry[]) {
          serverByKey.set(row.id, row);
          if (row.linkedMemberAccountKey) serverByKey.set(row.linkedMemberAccountKey, row);
        }

        const existingKeys = new Set<string>();
        let updatedExisting = false;
        const refreshedExisting = targetState.entries.map(e => {
          existingKeys.add(e.id);
          if (e.linkedMemberAccountKey) existingKeys.add(e.linkedMemberAccountKey);
          if (e.type !== 'income') return e;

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
            return {
              ...e,
              category: nextCat,
              ...(nextMemberMbrid ? { memberMbrid: nextMemberMbrid } : {}),
              ...(nextMemberBarcode ? { memberBarcode: nextMemberBarcode } : {}),
              ...(nextMemberName ? { memberName: nextMemberName } : {}),
              ...(nextMemberDept ? { memberDepartment: nextMemberDept } : {})
            };
          }
          return e;
        });

        const missing: CashFlowEntry[] = [];
        for (const row of data.entries as CashFlowEntry[]) {
          if (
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
          updateCashflow(nextState);
          return missing.length;
        }
        return 0;
      } catch {
        return 0;
      }
    },
    [updateCashflow]
  );

  useEffect(() => {
    let mounted = true;

    // Load each dataset independently so procurement data updates immediately from DB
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
      .then(async (c) => {
        if (!mounted || !c) return;
        cashflowRef.current = c;
        setCashflow(c);
        if (loadFinanceReportSettingsSync().autoSyncMemberFines) {
          await syncMemberFinePayments(c);
        }
      })
      .catch(() => {});

    loadBillingPosData()
      .then((b) => {
        if (mounted && b) setBilling(b);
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

    const handleExternalUpdate = () => {
      loadCashFlowData().then(c => {
        if (!mounted || !c) return;
        cashflowRef.current = c;
        setCashflow(c);
        syncMemberFinePayments(c);
      });
    };
    const handleBillingExternalUpdate = () => {
      loadBillingPosData()
        .then(b => {
          if (mounted && b) setBilling(b);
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

    window.addEventListener('iab-cashflow-updated', handleExternalUpdate);
    window.addEventListener('iab-billing-pos-updated', handleBillingExternalUpdate);
    window.addEventListener('iab_acq_master_settings_updated', handleMasterSettingsUpdate);
    window.addEventListener('storage', handleMasterSettingsUpdate);

    return () => {
      mounted = false;
      window.removeEventListener('iab-cashflow-updated', handleExternalUpdate);
      window.removeEventListener('iab-billing-pos-updated', handleBillingExternalUpdate);
      window.removeEventListener('iab_acq_master_settings_updated', handleMasterSettingsUpdate);
      window.removeEventListener('storage', handleMasterSettingsUpdate);
    };
  }, [syncMemberFinePayments]);

  useEffect(() => {
    if (
      activeSubItemId === 'fin_cashflow' ||
      activeSubItemId === 'fin_daily_closing' ||
      activeSubItemId === 'fin_history'
    ) {
      syncMemberFinePayments();
    }
    if (
      activeSubItemId === 'pos_notices' ||
      activeSubItemId === 'pos_receipts' ||
      activeSubItemId === 'pos_void_waiver'
    ) {
      let active = true;
      loadBillingPosData()
        .then(b => {
          if (active && b) setBilling(b);
        })
        .catch(() => {});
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
  }, [activeSubItemId, syncMemberFinePayments]);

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
  };

  const handleUpdateGoodsReceipt = (updatedGr: GoodsReceipt, markPoReceived: boolean) => {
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
  };

  const handleDeleteGoodsReceipt = (grId: string) => {
    const targetGr = procurement.goodsReceipts.find(g => g.id === grId);
    if (!targetGr) return;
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
    updateProcurement({
      ...procurement,
      paymentVouchers: procurement.paymentVouchers.map(v => (v.id === updatedPv.id ? updatedPv : v))
    });
    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.map(e =>
        e.referenceNo === updatedPv.voucherNo
          ? {
              ...e,
              date: updatedPv.paymentDate,
              paymentMethod:
                updatedPv.method === 'cash' ? 'cash' : updatedPv.method === 'cheque' ? 'cheque' : 'transfer'
            }
          : e
      )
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

  const handleUpdateCashFlowEntry = (updated: CashFlowEntry) => {
    const oldEntry = cashflow.entries.find(e => e.id === updated.id);
    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.map(e => (e.id === updated.id ? updated : e))
    });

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
  };

  const handleDeleteCashFlowEntry = (entryId: string) => {
    const target = cashflow.entries.find(e => e.id === entryId);
    if (!target) return;
    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.filter(e => e.id !== entryId)
    });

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
    const linkedNotice = noticeId ? billing.notices.find(n => n.id === noticeId) : undefined;
    updateBilling({
      ...billing,
      receipts: [receipt, ...billing.receipts],
      notices: noticeId
        ? billing.notices.map(n => (n.id === noticeId ? { ...n, status: 'paid', receiptNo: receipt.receiptNo } : n))
        : billing.notices
    });

    if (backendFineId) {
      try {
        await fetch(`/api/fines/${encodeURIComponent(backendFineId)}/pay`, { method: 'POST' });
      } catch {}
    }

    const activeMaster = masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS;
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
          const resp = await fetch(`/api/members/${linkedNotice.memberMbrid}`);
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
          }
        } catch {}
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
          const resp = await fetch(`/api/members?q=${encodeURIComponent(q)}`);
          if (!resp.ok) continue;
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
        } catch {}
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

    // Settle member_account in backend so member's fine page records "ชำระค่าปรับ" (e.g. "ชำระค่าปรับ 1 บาท (เงินสด)")
    let linkedMemberAccountKey: string | undefined;
    const resolvedMember = await resolveTargetMemberInfo();
    const targetMbrid = isFineRelatedPayment ? resolvedMember?.mbrid : undefined;
    if (targetMbrid) {
      try {
        const settleAmt = shouldSplitLostBook ? lostFineAmount : receipt.totalAmount;
        const amtText = Number.isInteger(settleAmt) ? String(settleAmt) : settleAmt.toFixed(2);
        const payLabel =
          receipt.paymentMethodLabel ||
          (receipt.paymentMethod === 'cash'
            ? 'เงินสด'
            : receipt.paymentMethod === 'qr'
            ? 'QR Payment'
            : 'โอนเงินธนาคาร');
        const payResp = await fetch(`/api/members/${targetMbrid}/account`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transaction_type_cd: '-p',
            amount: settleAmt,
            description: `ชำระค่าปรับ ${amtText} บาท (${payLabel})`,
            payment_method: receipt.paymentMethod,
            payment_method_label: payLabel,
            operator_name: currentOperator,
            skip_cashflow_sync: true,
            skip_billing_sync: true
          })
        });
        if (payResp.ok) {
          const payJson = await payResp.json();
          if (payJson?.linkedMemberAccountKey) {
            linkedMemberAccountKey = String(payJson.linkedMemberAccountKey);
          }
          window.dispatchEvent(new CustomEvent('iab-member-account-updated', { detail: { mbrid: targetMbrid } }));
        }
        if (noticeId && linkedNotice && !linkedNotice.memberMbrid) {
          updateBilling({
            ...billing,
            receipts: [receipt, ...billing.receipts],
            notices: billing.notices.map(n =>
              n.id === noticeId ? { ...n, status: 'paid', receiptNo: receipt.receiptNo, memberMbrid: targetMbrid } : n
            )
          });
        }
      } catch {}
    }

    const baseCashflow = cashflowRef.current;
    const nowTs = Date.now();
    const bookSummary = linkedNotice?.bookTitle ? ` (${linkedNotice.bookTitle})` : '';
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

    if (shouldSplitLostBook) {
      const explicitLostCat =
        [receipt.accountCategory, linkedNotice?.accountCategory].find(
          c => c && /หาย|ชำรุด|ชดใช้/.test(c)
        );
      const lostFineCategory =
        explicitLostCat ||
        activeMaster.accountCategories.find(c => /หาย|ชำรุด|ชดใช้/.test(c)) ||
        'ค่าปรับหนังสือหาย/ชำรุด';
      const processingFeeCategory =
        activeMaster.accountCategories.find(c => /ดำเนินการ|ค่าธรรมเนียม|บริการ/.test(c)) ||
        'ค่าดำเนินการห้องสมุด';

      const fineEntry: CashFlowEntry = {
        id: `cf_rcp_${nowTs}_fine`,
        type: 'income',
        date: today,
        documentDate: today,
        documentNo: receipt.receiptNo,
        category: lostFineCategory,
        title: `ค่าปรับหนังสือหาย/ชำรุด — ${receipt.payerName}${bookSummary} (${receipt.receiptNo})`,
        referenceNo: receipt.receiptNo,
        paymentMethod: receipt.paymentMethod,
        paymentMethodLabel: receipt.paymentMethodLabel,
        amount: lostFineAmount,
        linkedReceiptId: receipt.id,
        linkedMemberAccountKey,
        ...memberMeta,
        recordedBy: currentOperator
      };

      const processingEntry: CashFlowEntry = {
        id: `cf_rcp_${nowTs}_proc`,
        type: 'income',
        date: today,
        documentDate: today,
        documentNo: receipt.receiptNo,
        category: processingFeeCategory,
        title: `ค่าดำเนินการแจ้งหนังสือหาย/ชำรุด — ${receipt.payerName} (${receipt.receiptNo})`,
        referenceNo: receipt.receiptNo,
        paymentMethod: receipt.paymentMethod,
        paymentMethodLabel: receipt.paymentMethodLabel,
        amount: processingFeeAmount,
        linkedReceiptId: receipt.id,
        ...memberMeta,
        recordedBy: currentOperator
      };

      updateCashflow({
        ...baseCashflow,
        entries: [fineEntry, processingEntry, ...baseCashflow.entries]
      });
    } else {
      const isLostOrDamagedReceipt =
        linkedNotice?.reasonType === 'damaged_lost' ||
        receipt.items.some(
          it => it.categoryTag === 'lost_fine' || /หาย|ชำรุด|ชดใช้|สูญหาย/.test(it.description)
        );
      const rawSelectedCat = receipt.accountCategory || linkedNotice?.accountCategory;
      const inferredCategory = isLostOrDamagedReceipt
        ? (rawSelectedCat && /หาย|ชำรุด|ชดใช้/.test(rawSelectedCat)
            ? rawSelectedCat
            : activeMaster.accountCategories.find(c => /หาย|ชำรุด|ชดใช้/.test(c)) || 'ค่าปรับหนังสือหาย/ชำรุด')
        : normalizeCashFlowIncomeCategory(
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
      updateCashflow({
        ...baseCashflow,
        entries: [cfEntry, ...baseCashflow.entries]
      });
    }
  };

  const handleWaiveNotice = (noticeId: string, waiveAmount: number, reason: string, approvedBy: string) => {
    const target = billing.notices.find(n => n.id === noticeId);
    if (!target) return;
    const newWaived = Math.min(target.originalAmount, target.waivedAmount + waiveAmount);
    const newNet = Math.max(0, Number((target.originalAmount - newWaived).toFixed(2)));
    const nextStatus = newNet === 0 ? 'waived' : 'unpaid';

    updateBilling({
      ...billing,
      notices: billing.notices.map(n =>
        n.id === noticeId
          ? { ...n, waivedAmount: newWaived, netAmount: newNet, status: nextStatus, waiverReason: reason, approvedBy }
          : n
      ),
      auditLogs: [
        {
          id: `aud_${Date.now()}`,
          actionType: 'waive_fine',
          documentNo: target.noticeNo,
          targetName: target.memberName,
          originalAmount: target.netAmount,
          adjustedAmount: newNet,
          reason,
          approvedBy,
          timestamp: new Date().toISOString()
        },
        ...billing.auditLogs
      ]
    });
  };

  const handleUpdateReceipt = (updated: FinancialReceipt) => {
    updateBilling({
      ...billing,
      receipts: billing.receipts.map(r => (r.id === updated.id ? updated : r)),
      notices: updated.noticeId
        ? billing.notices.map(n =>
            n.id === updated.noticeId ? { ...n, receiptNo: updated.receiptNo } : n
          )
        : billing.notices
    });

    const baseCf = cashflowRef.current;
    const hasLinkedCf = baseCf.entries.some(e => e.linkedReceiptId === updated.id);
    if (hasLinkedCf) {
      const updatedDate = String(updated.issuedAt || '').slice(0, 10) || getTodayIsoDate();
      const linkedEntriesCount = baseCf.entries.filter(e => e.linkedReceiptId === updated.id).length;
      updateCashflow({
        ...baseCf,
        entries: baseCf.entries.map(e => {
          if (e.linkedReceiptId !== updated.id) return e;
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
            ...(linkedEntriesCount === 1 ? { amount: updated.totalAmount } : {})
          };
        })
      });
    }
  };

  const handleVoidReceipt = (receiptId: string, reason: string, approvedBy: string) => {
    const target = billing.receipts.find(r => r.id === receiptId);
    if (!target || target.status === 'voided') return;

    updateBilling({
      ...billing,
      receipts: billing.receipts.map(r =>
        r.id === receiptId
          ? { ...r, status: 'voided', voidReason: reason, voidedBy: approvedBy, voidedAt: new Date().toISOString() }
          : r
      ),
      notices: target.noticeId
        ? billing.notices.map(n => (n.id === target.noticeId ? { ...n, status: 'unpaid', receiptNo: undefined } : n))
        : billing.notices,
      auditLogs: [
        {
          id: `aud_${Date.now()}`,
          actionType: 'void_receipt',
          documentNo: target.receiptNo,
          targetName: target.payerName,
          originalAmount: target.totalAmount,
          adjustedAmount: 0,
          reason,
          approvedBy,
          timestamp: new Date().toISOString()
        },
        ...billing.auditLogs
      ]
    });

    updateCashflow({
      ...cashflow,
      entries: cashflow.entries.map(e => (e.linkedReceiptId === receiptId ? { ...e, isVoided: true } : e))
    });
  };

  const receiptsCountByDate = (dateStr: string) =>
    billing.receipts.filter(r => r.status === 'issued' && r.issuedAt.slice(0, 10) === dateStr).length;

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 print:hidden">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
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
        activeSubItemId === 'pos_receipts' ||
        activeSubItemId === 'pos_void_waiver') && (
        <BillingPosModule
          mode={activeSubItemId}
          billing={billing}
          masterSettings={masterSettings || DEFAULT_PROCUREMENT_MASTER_SETTINGS}
          activeFiscalYear={procurement.activeFiscalYear}
          currentOperator={currentOperator}
          onCreateNotice={(n) => updateBilling({ ...billing, notices: [n, ...billing.notices] })}
          onUpdateNotice={(updated) =>
            updateBilling({
              ...billing,
              notices: billing.notices.map(n => (n.id === updated.id ? updated : n))
            })
          }
          onDeleteNotice={(noticeId) =>
            updateBilling({
              ...billing,
              notices: billing.notices.filter(n => n.id !== noticeId)
            })
          }
          onSyncBackendFines={(list) => updateBilling({ ...billing, notices: [...list, ...billing.notices] })}
          onIssueReceipt={handleIssueReceipt}
          onUpdateReceipt={handleUpdateReceipt}
          onWaiveNotice={handleWaiveNotice}
          onVoidReceipt={handleVoidReceipt}
          onNavigateToReceipts={() => onSelectSubItemId('pos_receipts')}
          onOpenMemberProfile={onOpenMemberProfile}
          onNotify={notify}
        />
      )}
    </div>
  );
};

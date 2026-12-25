import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Printer,
  FileSpreadsheet,
  FileDown,
  PackageCheck,
  Receipt,
  Upload,
  FileText,
  X,
  Search,
  Trash2,
  ShieldCheck,
  AlertCircle,
  Eye,
  SlidersHorizontal,
  AlertTriangle,
  Image as ImageIcon,
  Pencil,
  ChevronDown,
  ChevronUp,
  Loader2,
  BookPlus,
  CheckSquare,
  Square
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  AcquisitionProcurementState,
  DEFAULT_LIBRARY_PROJECT_NAME,
  DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  EXPENSE_CATEGORIES,
  FiscalFundBudget,
  GoodsReceipt,
  PaymentVoucher,
  ProcurementMasterSettings,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  SCHOOL_PLAN_PROJECT_NAMES_2569_2571,
  SubstituteReceipt,
  VendorInvoice,
  formatThb,
  getProjectAnnualBudgetCap,
  getTodayIsoDate,
  getTotalAnnualBudgetCapForYear,
  nextRunningNumber,
  normalizeFundProjectCategory
} from '../../types/acquisitionFinance';
import {
  BookSuggestionItem,
  LM_CONFIG_KEYS,
  loadLmData
} from '../../types/libraryManagement';
import { TablePagination, useTablePagination } from './TablePagination';
import {
  buildLibraryContactLine,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../../utils/libraryDocumentSettings';
import { BudgetControlRegister } from './BudgetControlRegister';
import { QuickReceivePayModal } from './QuickReceivePayModal';
import {
  SubstituteReceiptEditorModal,
  SubstituteReceiptPreviewModal
} from './SubstituteReceiptModal';
import {
  PROOF_FILE_INPUT_ACCEPT,
  PdfBlobFrame,
  SignedProofViewer,
  isPdfProofFile,
  normalizeDataUrlForMime,
  triggerPdfBlobPrint
} from './ProofFilePreview';
import {
  buildPurchaseOrderPrintHtml,
  buildPurchaseReceiptEvidencePrintHtml,
  triggerProcurementIframePrint
} from '../../utils/procurementDocumentPrint';
import {
  PreparedProofFile,
  UploadedProofMeta,
  fetchSignedProofUrl,
  formatFileSizeKb,
  isProofStoragePath,
  prepareAcquisitionProofFile,
  resolveProofForPrint,
  uploadPreparedAcquisitionProof
} from '../../utils/acquisitionProofStorage';

interface UploadedFileMeta extends UploadedProofMeta {
  prepared?: PreparedProofFile;
}

interface ProcurementModuleProps {
  mode: 'acq_po' | 'fin_budgets' | 'acq_receipt_invoice' | 'acq_reports';
  procurement: AcquisitionProcurementState;
  masterSettings?: ProcurementMasterSettings;
  currentOperator: string;
  onChangeFiscalYear: (fy: string) => void;
  onSaveAnnualBudgetCap: (fiscalYear: string, projectName: string, capAmount: number) => void;
  onSaveFund: (fund: FiscalFundBudget) => void;
  onDeleteFund: (fundId: string) => void;
  onCreatePurchaseOrder: (po: PurchaseOrder) => void;
  onUpdatePurchaseOrder: (po: PurchaseOrder) => void;
  onDeletePurchaseOrder: (poId: string) => void;
  onUpdatePoStatus: (poId: string, nextStatus: PurchaseOrderStatus) => void;
  onAttachPoReceiptImage: (poId: string, file: UploadedFileMeta) => void;
  onCreateGoodsReceipt: (gr: GoodsReceipt, markPoReceived: boolean) => void;
  onUpdateGoodsReceipt: (gr: GoodsReceipt, markPoReceived: boolean) => void;
  onDeleteGoodsReceipt: (grId: string) => void;
  onAttachGrReceiptImage: (grId: string, file: UploadedFileMeta) => void;
  onCreateVendorInvoice: (inv: VendorInvoice) => void;
  onUpdateVendorInvoice: (inv: VendorInvoice) => void;
  onDeleteVendorInvoice: (invId: string) => void;
  onCreatePaymentVoucher: (pv: PaymentVoucher) => void;
  onUpdatePaymentVoucher: (pv: PaymentVoucher) => void;
  onDeletePaymentVoucher: (pvId: string) => void;
  onAttachPvSlip: (pvId: string, file: UploadedFileMeta) => void;
  onCompletePoReceiveAndPay: (payload: {
    poId: string;
    goodsReceipt?: GoodsReceipt;
    markPoReceived?: boolean;
    vendorInvoice?: VendorInvoice;
    paymentVoucher?: PaymentVoucher;
    substituteReceipt?: SubstituteReceipt;
  }) => void;
  onSaveSubstituteReceipt: (receipt: SubstituteReceipt) => void;
  onDeleteSubstituteReceipt: (receiptId: string) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_PO_PURCHASER = 'อารีนา แยนา';
const DEFAULT_PO_APPROVER = 'มายิด เจ๊ะเล๊าะ';

const PO_STATUS_LABEL: Record<PurchaseOrderStatus, { text: string; tone: string }> = {
  draft: { text: 'ฉบับร่าง', tone: 'text-slate-600 dark:text-slate-300' },
  pending_approval: { text: 'รออนุมัติ', tone: 'text-amber-700 dark:text-amber-300' },
  approved: { text: 'อนุมัติแล้ว', tone: 'text-sky-700 dark:text-sky-300' },
  ordered: { text: 'ดำเนินการสั่งซื้อ/ชำระเงิน (ตัดยอดแล้ว)', tone: 'text-indigo-700 dark:text-indigo-300' },
  received: { text: 'ตรวจรับ/ออกใบเสร็จแล้ว', tone: 'text-emerald-700 dark:text-emerald-300' },
  cancelled: { text: 'ยกเลิกแล้ว', tone: 'text-rose-600 dark:text-rose-400' }
};

export const ProcurementModule: React.FC<ProcurementModuleProps> = ({
  mode,
  procurement,
  masterSettings = DEFAULT_PROCUREMENT_MASTER_SETTINGS,
  currentOperator,
  onChangeFiscalYear,
  onSaveAnnualBudgetCap,
  onSaveFund,
  onDeleteFund,
  onCreatePurchaseOrder,
  onUpdatePurchaseOrder,
  onDeletePurchaseOrder,
  onUpdatePoStatus,
  onAttachPoReceiptImage,
  onCreateGoodsReceipt,
  onUpdateGoodsReceipt,
  onDeleteGoodsReceipt,
  onAttachGrReceiptImage,
  onCreateVendorInvoice,
  onUpdateVendorInvoice,
  onDeleteVendorInvoice,
  onCreatePaymentVoucher,
  onUpdatePaymentVoucher,
  onDeletePaymentVoucher,
  onAttachPvSlip,
  onCompletePoReceiveAndPay,
  onSaveSubstituteReceipt,
  onDeleteSubstituteReceipt,
  onNotify
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PurchaseOrderStatus>('all');
  const [workflowTab, setWorkflowTab] = useState<'pipeline' | 'substitute' | 'records'>('pipeline');
  const [subSection, setSubSection] = useState<'receipt' | 'invoice' | 'payment'>('receipt');

  // Streamlined 1-Stop Receive & Pay + Substitute Receipt Modals
  const [quickReceivePayPo, setQuickReceivePayPo] = useState<PurchaseOrder | null>(null);
  const [showSubstituteEditor, setShowSubstituteEditor] = useState(false);
  const [editingSubstituteReceipt, setEditingSubstituteReceipt] = useState<SubstituteReceipt | null>(null);
  const [preselectedSubPo, setPreselectedSubPo] = useState<PurchaseOrder | null>(null);
  const [previewSubstituteReceipt, setPreviewSubstituteReceipt] = useState<SubstituteReceipt | null>(null);

  // Modals: Print PO, Preview Slip, View/Print Retroactive Purchase Receipt
  const [printingPo, setPrintingPo] = useState<PurchaseOrder | null>(null);
  const [previewProof, setPreviewProof] = useState<PaymentVoucher | null>(null);
  const [viewingPurchaseReceiptPo, setViewingPurchaseReceiptPo] = useState<PurchaseOrder | null>(null);

  // Annual Budget Cap Config Modal
  const [showAnnualCapModal, setShowAnnualCapModal] = useState(false);
  const [capYearInput, setCapYearInput] = useState(procurement.activeFiscalYear);
  const [capProjectInput, setCapProjectInput] = useState(DEFAULT_LIBRARY_PROJECT_NAME);
  const [capAmountInput, setCapAmountInput] = useState(315000);

  // Add / Edit Fund Modal
  const [showFundModal, setShowFundModal] = useState(false);
  const [editingFund, setEditingFund] = useState<FiscalFundBudget | null>(null);
  const [fundCode, setFundCode] = useState('');
  const [fundName, setFundName] = useState('');
  const [fundCategory, setFundCategory] = useState<FiscalFundBudget['category']>(DEFAULT_LIBRARY_PROJECT_NAME);
  const [isCustomFundName, setIsCustomFundName] = useState(false);
  const [fundAllocated, setFundAllocated] = useState(50000);
  const [fundNotes, setFundNotes] = useState('');
  const [showAuditDocsTable, setShowAuditDocsTable] = useState(true);
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(DEFAULT_LIBRARY_PROJECT_NAME);

  // Quick Upload Modal (for attaching receipt image to PO/GR or slip to PV)
  const [attachTarget, setAttachTarget] = useState<{
    kind: 'po_receipt' | 'gr_receipt' | 'pv_slip';
    id: string;
    title: string;
    existing?: UploadedFileMeta;
  } | null>(null);
  const [attachDraft, setAttachDraft] = useState<UploadedFileMeta | null>(null);
  const [isCompressingProof, setIsCompressingProof] = useState(false);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [isPrintingReceipt, setIsPrintingReceipt] = useState(false);

  // Delete Confirmation Modal
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    kind: 'po' | 'gr' | 'inv' | 'pv' | 'sr';
    id: string;
    title: string;
    detail: string;
  } | null>(null);

  // Create / Edit PO Modal State
  const [showPoModal, setShowPoModal] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [poVendorName, setPoVendorName] = useState('');
  const [poVendorContact, setPoVendorContact] = useState('');
  const [poVendorLogoDataUrl, setPoVendorLogoDataUrl] = useState('');
  const [poVendorHeaderName, setPoVendorHeaderName] = useState('');
  const [poVendorHeaderAddress, setPoVendorHeaderAddress] = useState('');
  const [poVendorHeaderContact, setPoVendorHeaderContact] = useState('');
  const [poFundId, setPoFundId] = useState(procurement.funds[0]?.id || '');
  const [poOrderDate, setPoOrderDate] = useState(getTodayIsoDate());
  const [poExpectedDate, setPoExpectedDate] = useState(getTodayIsoDate());
  const [poNotes, setPoNotes] = useState('');
  const [poCreatedBy, setPoCreatedBy] = useState(DEFAULT_PO_PURCHASER);
  const [poApproverName, setPoApproverName] = useState(DEFAULT_PO_APPROVER);
  const [poApproveImmediately, setPoApproveImmediately] = useState(false);
  const [poItems, setPoItems] = useState<PurchaseOrderItem[]>([
    { id: 'item_1', title: '', author: '', isbn: '', quantity: 1, unitPrice: 250, discountPercent: 0, lineTotal: 250 }
  ]);
  const [approvedSuggestions, setApprovedSuggestions] = useState<BookSuggestionItem[]>([]);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [showSuggestionPicker, setShowSuggestionPicker] = useState(false);
  const [suggestionPickerSearch, setSuggestionPickerSearch] = useState('');
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!showPoModal) {
      setShowSuggestionPicker(false);
      setSelectedSuggestionIds(new Set());
      setSuggestionPickerSearch('');
      return;
    }
    let active = true;
    setIsLoadingSuggestions(true);
    loadLmData<BookSuggestionItem[]>(LM_CONFIG_KEYS.BOOK_SUGGESTIONS, [])
      .then((list) => {
        if (!active) return;
        const approved = (Array.isArray(list) ? list : []).filter(
          (item) => item.status === 'approved'
        );
        setApprovedSuggestions(approved);
      })
      .catch(() => {
        if (active) setApprovedSuggestions([]);
      })
      .finally(() => {
        if (active) setIsLoadingSuggestions(false);
      });
    return () => {
      active = false;
    };
  }, [showPoModal]);

  const availableApprovedSuggestions = useMemo(() => {
    const alreadyInPo = new Set(
      poItems.map((it) => it.linkedSuggestionId).filter(Boolean) as string[]
    );
    const q = suggestionPickerSearch.trim().toLowerCase();
    return approvedSuggestions.filter((s) => {
      if (alreadyInPo.has(s.id)) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.isbn.toLowerCase().includes(q) ||
        s.author.toLowerCase().includes(q) ||
        s.requesterName.toLowerCase().includes(q)
      );
    });
  }, [approvedSuggestions, poItems, suggestionPickerSearch]);

  const handleImportSelectedSuggestions = () => {
    if (selectedSuggestionIds.size === 0) return;
    const picked = approvedSuggestions.filter((s) => selectedSuggestionIds.has(s.id));
    if (picked.length === 0) return;

    const newRows: PurchaseOrderItem[] = picked.map((s, idx) => {
      const qty = Math.max(1, Math.floor(Number(s.quantity) || 1));
      const price = Math.max(0, Number(s.estimatedPrice) || 0);
      return {
        id: `poi_sug_${Date.now()}_${idx}`,
        title: s.title,
        author: s.author || '',
        isbn: s.isbn || '',
        quantity: qty,
        unitPrice: price,
        discountPercent: 0,
        lineTotal: Number((qty * price).toFixed(2)),
        linkedSuggestionId: s.id
      };
    });

    setPoItems((prev) => {
      const existingIds = new Set(prev.map((r) => r.linkedSuggestionId).filter(Boolean));
      const dedupedNew = newRows.filter((r) => !r.linkedSuggestionId || !existingIds.has(r.linkedSuggestionId));
      const hasOnlyBlankRow =
        prev.length === 1 && !prev[0].title.trim() && !prev[0].isbn.trim() && !prev[0].linkedSuggestionId;
      return hasOnlyBlankRow ? dedupedNew : [...prev, ...dedupedNew];
    });
    setSelectedSuggestionIds(new Set());
    setShowSuggestionPicker(false);
    onNotify(`ดึงรายการเสนอซื้อที่อนุมัติเข้าใบสั่งซื้อ ${picked.length} รายการเรียบร้อยแล้ว`);
  };

  // Goods Receipt Modal State
  const [showGrModal, setShowGrModal] = useState(false);
  const [editingGr, setEditingGr] = useState<GoodsReceipt | null>(null);
  const [grPoId, setGrPoId] = useState('');
  const [grDeliveryNoteNo, setGrDeliveryNoteNo] = useState('');
  const [grDate, setGrDate] = useState(getTodayIsoDate());
  const [grCondition, setGrCondition] = useState<string>('complete');
  const [grSummary, setGrSummary] = useState('');
  const [grQty, setGrQty] = useState(1);
  const [grReceiptFile, setGrReceiptFile] = useState<UploadedFileMeta | null>(null);

  // Vendor Invoice Modal State
  const [showInvModal, setShowInvModal] = useState(false);
  const [editingInv, setEditingInv] = useState<VendorInvoice | null>(null);
  const [invPoId, setInvPoId] = useState('');
  const [invNo, setInvNo] = useState('');
  const [invDeliveryNote, setInvDeliveryNote] = useState('');
  const [invDate, setInvDate] = useState(getTodayIsoDate());
  const [invDueDate, setInvDueDate] = useState(getTodayIsoDate());
  const [invAmountBeforeVat, setInvAmountBeforeVat] = useState(0);
  const [invVatAmount, setInvVatAmount] = useState(0);

  // Payment Voucher Modal State
  const [showPvModal, setShowPvModal] = useState(false);
  const [editingPv, setEditingPv] = useState<PaymentVoucher | null>(null);
  const [pvInvoiceId, setPvInvoiceId] = useState('');
  const [pvDate, setPvDate] = useState(getTodayIsoDate());
  const [pvMethod, setPvMethod] = useState<string>('bank_transfer');
  const [pvRefNo, setPvRefNo] = useState('');
  const [pvNotes, setPvNotes] = useState('');
  const [pvSlipFile, setPvSlipFile] = useState<UploadedFileMeta | null>(null);

  const fiscalYears = useMemo(() => {
    const capKeys = Object.keys(procurement.annualBudgetCaps || {});
    const projCapKeys = Object.keys(procurement.projectAnnualBudgetCaps || {});
    const set = new Set<string>([
      '2568',
      '2569',
      '2570',
      ...capKeys,
      ...projCapKeys,
      ...procurement.funds.map(f => f.fiscalYear)
    ]);
    return Array.from(set).sort();
  }, [procurement.funds, procurement.annualBudgetCaps, procurement.projectAnnualBudgetCaps]);

  const projectOptions = useMemo(() => {
    const base =
      masterSettings.budgetCategories?.length > 0
        ? masterSettings.budgetCategories
        : SCHOOL_PLAN_PROJECT_NAMES_2569_2571;
    const fromFunds = procurement.funds
      .map(f => normalizeFundProjectCategory(f.category))
      .filter(Boolean);
    return Array.from(new Set([DEFAULT_LIBRARY_PROJECT_NAME, ...base, ...fromFunds]));
  }, [masterSettings.budgetCategories, procurement.funds]);

  const libraryExpenseOptions = useMemo(() => {
    const configured =
      masterSettings.expenseCategories?.length > 0
        ? masterSettings.expenseCategories
        : [...EXPENSE_CATEGORIES];
    return Array.from(new Set(configured.map(c => c.trim()).filter(Boolean)));
  }, [masterSettings.expenseCategories]);

  const allFyFunds = useMemo(
    () => procurement.funds.filter(f => f.fiscalYear === procurement.activeFiscalYear),
    [procurement.funds, procurement.activeFiscalYear]
  );

  const fyFunds = useMemo(
    () =>
      allFyFunds.filter(f => {
        if (selectedProjectFilter === 'all') return true;
        return normalizeFundProjectCategory(f.category) === selectedProjectFilter;
      }),
    [allFyFunds, selectedProjectFilter]
  );

  const matchingFundIdSet = useMemo(() => new Set(fyFunds.map(f => f.id)), [fyFunds]);

  const fyPos = useMemo(
    () =>
      procurement.purchaseOrders.filter(po => {
        if (po.fiscalYear !== procurement.activeFiscalYear) return false;
        if (selectedProjectFilter !== 'all' && !matchingFundIdSet.has(po.fundId)) return false;
        if (statusFilter !== 'all' && po.status !== statusFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            po.poNumber.toLowerCase().includes(q) ||
            po.vendorName.toLowerCase().includes(q) ||
            po.fundName.toLowerCase().includes(q) ||
            po.items.some(i => i.title.toLowerCase().includes(q) || i.isbn.toLowerCase().includes(q))
          );
        }
        return true;
      }),
    [procurement.purchaseOrders, procurement.activeFiscalYear, selectedProjectFilter, matchingFundIdSet, statusFilter, searchQuery]
  );

  const fundSummary = useMemo(() => {
    const allocated = fyFunds.reduce((s, f) => s + f.allocatedAmount, 0);
    const committed = fyFunds.reduce((s, f) => s + f.committedAmount, 0);
    const spent = fyFunds.reduce((s, f) => s + f.spentAmount, 0);
    const annualCap =
      selectedProjectFilter === 'all'
        ? getTotalAnnualBudgetCapForYear(procurement, procurement.activeFiscalYear)
        : getProjectAnnualBudgetCap(procurement, procurement.activeFiscalYear, selectedProjectFilter);
    return {
      annualCap,
      allocated,
      unallocated: annualCap - allocated,
      committed,
      spent,
      remaining: Math.max(0, allocated - committed - spent)
    };
  }, [
    fyFunds,
    procurement,
    selectedProjectFilter
  ]);

  const substituteReceipts = useMemo(
    () => procurement.substituteReceipts || [],
    [procurement.substituteReceipts]
  );

  const pipelinePos = useMemo(
    () =>
      procurement.purchaseOrders.filter(
        po =>
          po.fiscalYear === procurement.activeFiscalYear &&
          po.status !== 'cancelled' &&
          (selectedProjectFilter === 'all' || matchingFundIdSet.has(po.fundId))
      ),
    [procurement.purchaseOrders, procurement.activeFiscalYear, selectedProjectFilter, matchingFundIdSet]
  );

  const matchingPoIdSet = useMemo(() => new Set(pipelinePos.map(po => po.id)), [pipelinePos]);

  const fySubstituteReceipts = useMemo(
    () =>
      substituteReceipts.filter(sr => {
        if (sr.fiscalYear !== procurement.activeFiscalYear) return false;
        if (selectedProjectFilter === 'all') return true;
        if (!sr.poId) return selectedProjectFilter === DEFAULT_LIBRARY_PROJECT_NAME;
        return matchingPoIdSet.has(sr.poId);
      }),
    [substituteReceipts, procurement.activeFiscalYear, selectedProjectFilter, matchingPoIdSet]
  );

  const fyGoodsReceipts = useMemo(
    () =>
      selectedProjectFilter === 'all'
        ? procurement.goodsReceipts
        : procurement.goodsReceipts.filter(gr => matchingPoIdSet.has(gr.poId)),
    [procurement.goodsReceipts, selectedProjectFilter, matchingPoIdSet]
  );

  const fyVendorInvoices = useMemo(
    () =>
      selectedProjectFilter === 'all'
        ? procurement.vendorInvoices
        : procurement.vendorInvoices.filter(inv => matchingPoIdSet.has(inv.poId)),
    [procurement.vendorInvoices, selectedProjectFilter, matchingPoIdSet]
  );

  const fyPaymentVouchers = useMemo(
    () =>
      selectedProjectFilter === 'all'
        ? procurement.paymentVouchers
        : procurement.paymentVouchers.filter(pv => matchingPoIdSet.has(pv.poId)),
    [procurement.paymentVouchers, selectedProjectFilter, matchingPoIdSet]
  );

  const findSubstituteReceiptForPo = (po: PurchaseOrder): SubstituteReceipt | undefined => {
    if (po.substituteReceiptId) {
      const direct = substituteReceipts.find(s => s.id === po.substituteReceiptId);
      if (direct) return direct;
    }
    return substituteReceipts.find(s => s.poId === po.id);
  };

  const openSubstituteEditor = (opts?: { receipt?: SubstituteReceipt; po?: PurchaseOrder }) => {
    setEditingSubstituteReceipt(opts?.receipt || null);
    setPreselectedSubPo(opts?.po || null);
    setShowSubstituteEditor(true);
  };

  const poPagination = useTablePagination(fyPos, 10);
  const pipelinePagination = useTablePagination(pipelinePos, 10);
  const subReceiptPagination = useTablePagination(fySubstituteReceipts, 10);
  const grPagination = useTablePagination(fyGoodsReceipts, 10);
  const invPagination = useTablePagination(fyVendorInvoices, 10);
  const pvPagination = useTablePagination(fyPaymentVouchers, 10);
  const reportPoPagination = useTablePagination(fyPos, 10);

  const validateAndReadFile = async (
    file: File,
    kind: 'slip' | 'receipt',
    onLoaded: (meta: UploadedFileMeta) => void
  ) => {
    setIsCompressingProof(true);
    try {
      const prepared = await prepareAcquisitionProofFile(file, kind);
      onLoaded({
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        dataUrl: prepared.previewUrl,
        sizeBytes: prepared.compressedSizeBytes,
        prepared,
      });
      if (!prepared.isPdf) {
        onNotify(
          `บีบอัดภาพ ${prepared.fileName} เรียบร้อย (${formatFileSizeKb(prepared.originalSizeBytes)} → ${formatFileSizeKb(prepared.compressedSizeBytes)})`
        );
      }
    } catch (err: any) {
      onNotify(err?.message || 'ไม่สามารถอ่านหรือบีบอัดไฟล์ได้');
    } finally {
      setIsCompressingProof(false);
    }
  };

  const getReceiptMetaForPo = (po: PurchaseOrder): UploadedFileMeta | null => {
    const poRef = po.receiptStoragePath || po.receiptImageDataUrl;
    if (poRef) {
      const fileName = po.receiptImageName || `ใบเสร็จสินค้า_${po.poNumber}`;
      const inferredMime =
        po.receiptImageMimeType ||
        (poRef.startsWith('data:application/pdf') ||
        poRef.toLowerCase().endsWith('.pdf') ||
        fileName.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : poRef.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/png');
      return {
        fileName,
        mimeType: inferredMime,
        dataUrl: isProofStoragePath(poRef) ? poRef : normalizeDataUrlForMime(poRef, inferredMime),
        storagePath: po.receiptStoragePath || (isProofStoragePath(poRef) ? poRef : undefined),
        sizeBytes: po.receiptFileSizeBytes,
      };
    }
    const gr = procurement.goodsReceipts.find(
      g => g.poId === po.id && (g.receiptStoragePath || g.receiptImageDataUrl)
    );
    const grRef = gr?.receiptStoragePath || gr?.receiptImageDataUrl;
    if (gr && grRef) {
      const fileName = gr.receiptImageName || `ใบเสร็จสินค้า_${gr.receiptNo}`;
      const inferredMime =
        gr.receiptImageMimeType ||
        (grRef.startsWith('data:application/pdf') ||
        grRef.toLowerCase().endsWith('.pdf') ||
        fileName.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : grRef.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/png');
      return {
        fileName,
        mimeType: inferredMime,
        dataUrl: isProofStoragePath(grRef) ? grRef : normalizeDataUrlForMime(grRef, inferredMime),
        storagePath: gr.receiptStoragePath || (isProofStoragePath(grRef) ? grRef : undefined),
        sizeBytes: gr.receiptFileSizeBytes,
      };
    }
    return null;
  };

  const recalcItem = (item: PurchaseOrderItem): PurchaseOrderItem => {
    const qty = Math.max(1, Number(item.quantity || 1));
    const price = Math.max(0, Number(item.unitPrice || 0));
    const disc = Math.min(100, Math.max(0, Number(item.discountPercent || 0)));
    const lineTotal = Number((qty * price * (1 - disc / 100)).toFixed(2));
    return { ...item, quantity: qty, unitPrice: price, discountPercent: disc, lineTotal };
  };

  const handleOpenAnnualCapModal = () => {
    const initialProj =
      selectedProjectFilter !== 'all' ? selectedProjectFilter : DEFAULT_LIBRARY_PROJECT_NAME;
    setCapYearInput(procurement.activeFiscalYear);
    setCapProjectInput(initialProj);
    setCapAmountInput(
      getProjectAnnualBudgetCap(procurement, procurement.activeFiscalYear, initialProj)
    );
    setShowAnnualCapModal(true);
  };

  const handleSaveAnnualCapSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanYear = capYearInput.trim();
    if (!cleanYear || !/^\d{4}$/.test(cleanYear)) {
      onNotify('กรุณาระบุปีงบประมาณ พ.ศ. เป็นตัวเลข 4 หลัก เช่น 2569');
      return;
    }
    const cleanProject = normalizeFundProjectCategory(capProjectInput);
    const cleanAmount = Math.max(0, Number(capAmountInput || 0));
    onSaveAnnualBudgetCap(cleanYear, cleanProject, cleanAmount);
    if (selectedProjectFilter !== 'all' && selectedProjectFilter !== cleanProject) {
      setSelectedProjectFilter(cleanProject);
    }
    setShowAnnualCapModal(false);
    onNotify(
      `บันทึกเพดานงบประมาณประจำปี พ.ศ. ${cleanYear} (${cleanProject}) จำนวน ฿${formatThb(cleanAmount)} เรียบร้อย`
    );
  };

  const openFundModal = (fund?: FiscalFundBudget) => {
    if (fund) {
      const resolvedProj = normalizeFundProjectCategory(fund.category);
      setEditingFund(fund);
      setFundCode(fund.code);
      setFundName(fund.name);
      setFundCategory(resolvedProj);
      setIsCustomFundName(
        resolvedProj !== DEFAULT_LIBRARY_PROJECT_NAME || !libraryExpenseOptions.includes(fund.name)
      );
      setFundAllocated(fund.allocatedAmount);
      setFundNotes(fund.notes || '');
    } else {
      const defaultProj =
        selectedProjectFilter !== 'all' ? selectedProjectFilter : DEFAULT_LIBRARY_PROJECT_NAME;
      const isLibraryProj = defaultProj === DEFAULT_LIBRARY_PROJECT_NAME;
      setEditingFund(null);
      setFundCode(`BGT-${procurement.activeFiscalYear}-${String(allFyFunds.length + 1).padStart(2, '0')}`);
      setFundCategory(defaultProj);
      setFundName(isLibraryProj ? libraryExpenseOptions[0] || '' : '');
      setIsCustomFundName(!isLibraryProj);
      setFundAllocated(50000);
      setFundNotes('');
    }
    setShowFundModal(true);
  };

  const handleSaveFundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundCode.trim() || !fundName.trim()) {
      onNotify('กรุณาระบุรหัสงบประมาณและชื่อหมวดงบประมาณ/ประเภทค่าใช้จ่าย');
      return;
    }
    const nextFund: FiscalFundBudget = {
      id: editingFund?.id || `fund_${Date.now()}`,
      fiscalYear: editingFund?.fiscalYear || procurement.activeFiscalYear,
      code: fundCode.trim(),
      name: fundName.trim(),
      category: normalizeFundProjectCategory(fundCategory),
      allocatedAmount: Math.max(0, Number(fundAllocated || 0)),
      committedAmount: editingFund?.committedAmount || 0,
      spentAmount: editingFund?.spentAmount || 0,
      notes: fundNotes.trim()
    };
    onSaveFund(nextFund);
    setShowFundModal(false);
    onNotify('บันทึกวงเงินหมวดงบประมาณ/ประเภทค่าใช้จ่ายเรียบร้อย');
  };

  const handleUploadPoLogo = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) {
      if (file) onNotify('รองรับเฉพาะไฟล์รูปภาพโลโก้ (PNG, JPG, WEBP, SVG)');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      onNotify('ขนาดไฟล์โลโก้ต้องไม่เกิน 3 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPoVendorLogoDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const getSystemPoHeaderDefaults = () => {
    const docCfg = getLibraryDocumentSettings();
    return {
      logo: docCfg.headerLogoUrl || '',
      name: docCfg.libraryDisplayLine
        ? `${docCfg.institutionName} (${docCfg.libraryDisplayLine})`
        : docCfg.institutionName,
      address: docCfg.address || '',
      contact: buildLibraryContactLine(docCfg, { includeTaxId: true }) || ''
    };
  };

  const applySystemPoHeaderDefaults = () => {
    const sys = getSystemPoHeaderDefaults();
    setPoVendorLogoDataUrl(sys.logo);
    setPoVendorHeaderName(sys.name);
    setPoVendorHeaderAddress(sys.address);
    setPoVendorHeaderContact(sys.contact);
  };

  const handleOpenPoModal = (poToEdit?: PurchaseOrder) => {
    const sys = getSystemPoHeaderDefaults();
    if (poToEdit) {
      const hasCustomHeader = Boolean(
        poToEdit.vendorLogoDataUrl ||
          poToEdit.vendorHeaderName?.trim() ||
          poToEdit.vendorHeaderAddress?.trim() ||
          poToEdit.vendorHeaderContact?.trim()
      );
      setEditingPo(poToEdit);
      setPoVendorName(poToEdit.vendorName);
      setPoVendorContact(poToEdit.vendorContact || '');
      setPoVendorLogoDataUrl(hasCustomHeader ? poToEdit.vendorLogoDataUrl || '' : sys.logo);
      setPoVendorHeaderName(hasCustomHeader ? poToEdit.vendorHeaderName || '' : sys.name);
      setPoVendorHeaderAddress(hasCustomHeader ? poToEdit.vendorHeaderAddress || '' : sys.address);
      setPoVendorHeaderContact(hasCustomHeader ? poToEdit.vendorHeaderContact || '' : sys.contact);
      setPoFundId(poToEdit.fundId);
      setPoOrderDate(poToEdit.orderDate);
      setPoExpectedDate(poToEdit.expectedDate);
      setPoNotes(poToEdit.notes || '');
      setPoCreatedBy(poToEdit.createdBy?.trim() || DEFAULT_PO_PURCHASER);
      setPoApproverName(poToEdit.approvedBy?.trim() || DEFAULT_PO_APPROVER);
      setPoApproveImmediately(
        poToEdit.status === 'approved' || poToEdit.status === 'ordered' || poToEdit.status === 'received'
      );
      setPoItems(poToEdit.items.length > 0 ? poToEdit.items.map(i => ({ ...i })) : [
        { id: `poi_${Date.now()}`, title: '', author: '', isbn: '', quantity: 1, unitPrice: 350, discountPercent: 10, lineTotal: 315 }
      ]);
    } else {
      setEditingPo(null);
      setPoVendorName('');
      setPoVendorContact('');
      setPoVendorLogoDataUrl(sys.logo);
      setPoVendorHeaderName(sys.name);
      setPoVendorHeaderAddress(sys.address);
      setPoVendorHeaderContact(sys.contact);
      setPoFundId(fyFunds[0]?.id || procurement.funds[0]?.id || '');
      setPoOrderDate(getTodayIsoDate());
      setPoExpectedDate(getTodayIsoDate());
      setPoNotes('');
      setPoCreatedBy(DEFAULT_PO_PURCHASER);
      setPoApproverName(DEFAULT_PO_APPROVER);
      setPoApproveImmediately(false);
      setPoItems([
        { id: `poi_${Date.now()}`, title: '', author: '', isbn: '', quantity: 1, unitPrice: 350, discountPercent: 10, lineTotal: 315 }
      ]);
    }
    setShowPoModal(true);
  };

  const handleSavePo = (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = poItems.filter(i => i.title.trim() !== '').map(recalcItem);
    if (!poVendorName.trim() || validItems.length === 0) {
      onNotify('กรุณาระบุชื่อผู้ขาย/สำนักพิมพ์ และรายการหนังสืออย่างน้อย 1 รายการ');
      return;
    }
    const chosenFund = procurement.funds.find(f => f.id === poFundId) || fyFunds[0];
    if (!chosenFund) {
      onNotify('กรุณาเลือกหรือสร้างหมวดงบประมาณในปีนี้ก่อนสร้างใบสั่งซื้อ');
      return;
    }

    const subtotal = validItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    const netTotal = validItems.reduce((s, i) => s + i.lineTotal, 0);
    const discountTotal = Math.max(0, subtotal - netTotal);

    const sys = getSystemPoHeaderDefaults();
    const isUsingSystemDefaultHeader =
      poVendorLogoDataUrl === sys.logo &&
      poVendorHeaderName.trim() === sys.name.trim() &&
      poVendorHeaderAddress.trim() === sys.address.trim() &&
      poVendorHeaderContact.trim() === sys.contact.trim();

    const customHeaderPayload = isUsingSystemDefaultHeader
      ? {
          vendorLogoDataUrl: undefined,
          vendorHeaderName: undefined,
          vendorHeaderAddress: undefined,
          vendorHeaderContact: undefined
        }
      : {
          vendorLogoDataUrl: poVendorLogoDataUrl || undefined,
          vendorHeaderName: poVendorHeaderName.trim() || undefined,
          vendorHeaderAddress: poVendorHeaderAddress.trim() || undefined,
          vendorHeaderContact: poVendorHeaderContact.trim() || undefined
        };

    const resolvedCreatedBy = poCreatedBy.trim() || DEFAULT_PO_PURCHASER;
    const resolvedApprovedBy = poApproverName.trim() || DEFAULT_PO_APPROVER;

    if (editingPo) {
      const nextStatus: PurchaseOrderStatus =
        editingPo.status === 'received'
          ? 'received'
          : editingPo.status === 'ordered'
          ? 'ordered'
          : editingPo.status === 'cancelled'
          ? 'cancelled'
          : poApproveImmediately
          ? 'approved'
          : 'pending_approval';

      const linkedIds = Array.from(
        new Set(validItems.map(i => i.linkedSuggestionId).filter(Boolean) as string[])
      );

      const updatedPo: PurchaseOrder = {
        ...editingPo,
        vendorName: poVendorName.trim(),
        vendorContact: poVendorContact.trim(),
        ...customHeaderPayload,
        fundId: chosenFund.id,
        fundName: chosenFund.name,
        orderDate: poOrderDate,
        expectedDate: poExpectedDate,
        status: nextStatus,
        items: validItems,
        subtotal: Number(subtotal.toFixed(2)),
        discountTotal: Number(discountTotal.toFixed(2)),
        netTotal: Number(netTotal.toFixed(2)),
        notes: poNotes.trim(),
        createdBy: resolvedCreatedBy,
        approvedBy: resolvedApprovedBy,
        linkedSuggestionIds: linkedIds.length > 0 ? linkedIds : editingPo.linkedSuggestionIds,
        ...((nextStatus === 'approved' || nextStatus === 'ordered') && !editingPo.approvedAt
          ? { approvedAt: new Date().toISOString() }
          : {})
      };
      onUpdatePurchaseOrder(updatedPo);
      setShowPoModal(false);
      setEditingPo(null);
      onNotify(`แก้ไขใบสั่งซื้อ ${updatedPo.poNumber} เรียบร้อยแล้ว`);
      return;
    }

    const poNumber = nextRunningNumber(
      'PO',
      procurement.purchaseOrders.map(p => p.poNumber),
      procurement.activeFiscalYear
    );

    const linkedIds = Array.from(
      new Set(validItems.map(i => i.linkedSuggestionId).filter(Boolean) as string[])
    );

    const newPo: PurchaseOrder = {
      id: `po_${Date.now()}`,
      poNumber,
      fiscalYear: procurement.activeFiscalYear,
      vendorName: poVendorName.trim(),
      vendorContact: poVendorContact.trim(),
      ...customHeaderPayload,
      fundId: chosenFund.id,
      fundName: chosenFund.name,
      orderDate: poOrderDate,
      expectedDate: poExpectedDate,
      status: poApproveImmediately ? 'approved' : 'pending_approval',
      items: validItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountTotal: Number(discountTotal.toFixed(2)),
      netTotal: Number(netTotal.toFixed(2)),
      notes: poNotes.trim(),
      createdBy: resolvedCreatedBy,
      approvedBy: resolvedApprovedBy,
      ...(linkedIds.length > 0 ? { linkedSuggestionIds: linkedIds } : {}),
      ...(poApproveImmediately ? { approvedAt: new Date().toISOString() } : {})
    };

    onCreatePurchaseOrder(newPo);
    setShowPoModal(false);
    onNotify(
      `สร้างใบสั่งซื้อ ${poNumber} เรียบร้อย${
        poApproveImmediately ? ' (อนุมัติแล้ว รอดำเนินการสั่งซื้อ/ชำระเงินเพื่อตัดยอดงบประมาณ)' : ''
      }`
    );
  };

  const handleOpenGrModal = (preselectedPo?: PurchaseOrder, grToEdit?: GoodsReceipt) => {
    if (grToEdit) {
      setEditingGr(grToEdit);
      setGrPoId(grToEdit.poId);
      setGrDeliveryNoteNo(grToEdit.deliveryNoteNo);
      setGrDate(grToEdit.receivedDate);
      setGrCondition(grToEdit.condition);
      setGrQty(grToEdit.totalQtyReceived);
      setGrSummary(grToEdit.itemsSummary);
      const existingGrRef = grToEdit.receiptStoragePath || grToEdit.receiptImageDataUrl;
      setGrReceiptFile(
        existingGrRef
          ? {
              fileName: grToEdit.receiptImageName || `${grToEdit.receiptNo}.webp`,
              mimeType:
                grToEdit.receiptImageMimeType ||
                (existingGrRef.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/webp'),
              dataUrl: existingGrRef,
              storagePath: grToEdit.receiptStoragePath,
              sizeBytes: grToEdit.receiptFileSizeBytes,
            }
          : null
      );
      setShowGrModal(true);
      return;
    }

    setEditingGr(null);
    const eligiblePos = procurement.purchaseOrders.filter(p => p.status === 'ordered' || p.status === 'received');
    const targetPo = preselectedPo || eligiblePos[0];
    setGrPoId(targetPo?.id || '');
    setGrDeliveryNoteNo('');
    setGrDate(getTodayIsoDate());
    setGrCondition(masterSettings.receiptConditions[0]?.code || 'complete');
    const totalQty = targetPo ? targetPo.items.reduce((s, i) => s + i.quantity, 0) : 1;
    setGrQty(totalQty);
    setGrSummary(
      targetPo ? `ตรวจรับหนังสือตาม ${targetPo.poNumber} จำนวน ${targetPo.items.length} รายการ` : ''
    );
    setGrReceiptFile(null);
    setShowGrModal(true);
  };

  const handleSaveGr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploadingProof || isCompressingProof) return;
    const targetPo = procurement.purchaseOrders.find(p => p.id === grPoId);
    if (!targetPo || !grDeliveryNoteNo.trim()) {
      onNotify('กรุณาเลือกใบสั่งซื้อและกรอกเลขที่ใบส่งของ');
      return;
    }

    setIsUploadingProof(true);
    try {
      let resolvedReceipt: UploadedFileMeta | null = grReceiptFile;
      if (grReceiptFile?.prepared) {
        resolvedReceipt = await uploadPreparedAcquisitionProof(grReceiptFile.prepared, currentOperator);
      }

      if (editingGr) {
        const updatedGr: GoodsReceipt = {
          ...editingGr,
          poId: targetPo.id,
          poNumber: targetPo.poNumber,
          deliveryNoteNo: grDeliveryNoteNo.trim(),
          vendorName: targetPo.vendorName,
          receivedDate: grDate,
          totalQtyReceived: Math.max(1, Number(grQty || 1)),
          condition: grCondition,
          itemsSummary: grSummary.trim() || `ตรวจรับตาม ${targetPo.poNumber}`,
          receiptImageName: resolvedReceipt?.fileName,
          receiptImageMimeType: resolvedReceipt?.mimeType,
          receiptImageDataUrl: resolvedReceipt?.storagePath || resolvedReceipt?.dataUrl,
          receiptStoragePath: resolvedReceipt?.storagePath,
          receiptFileSizeBytes: resolvedReceipt?.sizeBytes,
        };
        onUpdateGoodsReceipt(updatedGr, grCondition === 'complete');
        setShowGrModal(false);
        setEditingGr(null);
        onNotify(`แก้ไขรายการใบตรวจรับ ${updatedGr.receiptNo} เรียบร้อยแล้ว`);
        return;
      }

      const receiptNo = nextRunningNumber(
        'GR',
        procurement.goodsReceipts.map(g => g.receiptNo),
        procurement.activeFiscalYear
      );
      const gr: GoodsReceipt = {
        id: `gr_${Date.now()}`,
        receiptNo,
        poId: targetPo.id,
        poNumber: targetPo.poNumber,
        deliveryNoteNo: grDeliveryNoteNo.trim(),
        vendorName: targetPo.vendorName,
        receivedDate: grDate,
        receivedBy: currentOperator,
        totalQtyReceived: Math.max(1, Number(grQty || 1)),
        condition: grCondition,
        itemsSummary: grSummary.trim() || `ตรวจรับตาม ${targetPo.poNumber}`,
        receiptImageName: resolvedReceipt?.fileName,
        receiptImageMimeType: resolvedReceipt?.mimeType,
        receiptImageDataUrl: resolvedReceipt?.storagePath || resolvedReceipt?.dataUrl,
        receiptStoragePath: resolvedReceipt?.storagePath,
        receiptFileSizeBytes: resolvedReceipt?.sizeBytes,
      };
      onCreateGoodsReceipt(gr, grCondition === 'complete');
      setShowGrModal(false);
      onNotify(`ลงรายการตรวจรับ ${receiptNo} (ใบส่งของ ${gr.deliveryNoteNo}) เรียบร้อย`);
    } catch (err: any) {
      onNotify(err?.message || 'อัปโหลดไฟล์ใบเสร็จไม่สำเร็จ');
    } finally {
      setIsUploadingProof(false);
    }
  };

  const handleOpenInvModal = (preselectedPo?: PurchaseOrder, invToEdit?: VendorInvoice) => {
    if (invToEdit) {
      setEditingInv(invToEdit);
      setInvPoId(invToEdit.poId);
      setInvNo(invToEdit.invoiceNo);
      setInvDeliveryNote(invToEdit.deliveryNoteNo);
      setInvDate(invToEdit.invoiceDate);
      setInvDueDate(invToEdit.dueDate);
      setInvAmountBeforeVat(invToEdit.amountBeforeVat);
      setInvVatAmount(invToEdit.vatAmount);
      setShowInvModal(true);
      return;
    }
    setEditingInv(null);
    const eligible = procurement.purchaseOrders.filter(p => p.status === 'ordered' || p.status === 'received');
    const target = preselectedPo || eligible[0];
    const matchingGr = target ? procurement.goodsReceipts.find(g => g.poId === target.id) : undefined;
    setInvPoId(target?.id || '');
    setInvNo('');
    setInvDeliveryNote(matchingGr?.deliveryNoteNo || '');
    setInvDate(getTodayIsoDate());
    setInvDueDate(getTodayIsoDate());
    setInvAmountBeforeVat(target?.netTotal || 0);
    setInvVatAmount(0);
    setShowInvModal(true);
  };

  const handleSaveInv = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPo = procurement.purchaseOrders.find(p => p.id === invPoId);
    if (!targetPo || !invNo.trim()) {
      onNotify('กรุณาเลือกใบสั่งซื้อและระบุเลขที่ใบแจ้งหนี้ (Invoice No.)');
      return;
    }
    const beforeVat = Math.max(0, Number(invAmountBeforeVat || 0));
    const vat = Math.max(0, Number(invVatAmount || 0));

    if (editingInv) {
      const updatedInv: VendorInvoice = {
        ...editingInv,
        invoiceNo: invNo.trim(),
        poId: targetPo.id,
        poNumber: targetPo.poNumber,
        deliveryNoteNo: invDeliveryNote.trim() || '-',
        vendorName: targetPo.vendorName,
        invoiceDate: invDate,
        dueDate: invDueDate,
        amountBeforeVat: beforeVat,
        vatAmount: vat,
        netAmount: Number((beforeVat + vat).toFixed(2))
      };
      onUpdateVendorInvoice(updatedInv);
      setShowInvModal(false);
      setEditingInv(null);
      onNotify(`แก้ไขใบแจ้งหนี้ ${updatedInv.invoiceNo} เรียบร้อยแล้ว`);
      return;
    }

    const inv: VendorInvoice = {
      id: `vinv_${Date.now()}`,
      invoiceNo: invNo.trim(),
      poId: targetPo.id,
      poNumber: targetPo.poNumber,
      deliveryNoteNo: invDeliveryNote.trim() || '-',
      vendorName: targetPo.vendorName,
      invoiceDate: invDate,
      dueDate: invDueDate,
      amountBeforeVat: beforeVat,
      vatAmount: vat,
      netAmount: Number((beforeVat + vat).toFixed(2)),
      status: 'unpaid'
    };
    onCreateVendorInvoice(inv);
    setShowInvModal(false);
    onNotify(`บันทึกใบแจ้งหนี้ ${inv.invoiceNo} เรียบร้อย`);
  };

  const handleOpenPvModal = (preselectedInv?: VendorInvoice, pvToEdit?: PaymentVoucher) => {
    if (pvToEdit) {
      setEditingPv(pvToEdit);
      setPvInvoiceId(pvToEdit.invoiceId);
      setPvDate(pvToEdit.paymentDate);
      setPvMethod(pvToEdit.method);
      setPvRefNo(pvToEdit.referenceNo);
      setPvNotes(pvToEdit.notes || '');
      const existingPvRef = pvToEdit.proofStoragePath || pvToEdit.proofDataUrl;
      setPvSlipFile(
        existingPvRef
          ? {
              fileName: pvToEdit.proofFileName || `${pvToEdit.voucherNo}.webp`,
              mimeType:
                pvToEdit.proofMimeType ||
                (existingPvRef.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/webp'),
              dataUrl: existingPvRef,
              storagePath: pvToEdit.proofStoragePath,
              sizeBytes: pvToEdit.proofFileSizeBytes,
            }
          : null
      );
      setShowPvModal(true);
      return;
    }
    setEditingPv(null);
    const unpaid = procurement.vendorInvoices.filter(i => i.status === 'unpaid');
    const target = preselectedInv || unpaid[0];
    setPvInvoiceId(target?.id || '');
    setPvDate(getTodayIsoDate());
    setPvMethod(masterSettings.paymentMethods[0]?.code || 'bank_transfer');
    setPvRefNo('');
    setPvNotes('');
    setPvSlipFile(null);
    setShowPvModal(true);
  };

  const handleSavePv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploadingProof || isCompressingProof) return;

    if (editingPv) {
      if (!pvRefNo.trim()) {
        onNotify('กรุณากรอกเลขที่อ้างอิงสลิป / เลขที่เช็ค');
        return;
      }
      setIsUploadingProof(true);
      try {
        let resolvedSlip: UploadedFileMeta | null = pvSlipFile;
        if (pvSlipFile?.prepared) {
          resolvedSlip = await uploadPreparedAcquisitionProof(pvSlipFile.prepared, currentOperator);
        }
        const updatedPv: PaymentVoucher = {
          ...editingPv,
          paymentDate: pvDate,
          method: pvMethod,
          referenceNo: pvRefNo.trim(),
          proofFileName: resolvedSlip?.fileName,
          proofMimeType: resolvedSlip?.mimeType,
          proofDataUrl: resolvedSlip?.storagePath || resolvedSlip?.dataUrl,
          proofStoragePath: resolvedSlip?.storagePath,
          proofFileSizeBytes: resolvedSlip?.sizeBytes,
          notes: pvNotes.trim() || undefined
        };
        onUpdatePaymentVoucher(updatedPv);
        setShowPvModal(false);
        setEditingPv(null);
        onNotify(`แก้ไขหลักฐานการจ่าย ${updatedPv.voucherNo} เรียบร้อยแล้ว`);
      } catch (err: any) {
        onNotify(err?.message || 'อัปโหลดสลิปไม่สำเร็จ');
      } finally {
        setIsUploadingProof(false);
      }
      return;
    }

    const inv = procurement.vendorInvoices.find(i => i.id === pvInvoiceId);
    if (!inv || !pvRefNo.trim()) {
      onNotify('กรุณาเลือกใบแจ้งหนี้ที่ยังไม่ชำระและกรอกเลขที่อ้างอิงการโอน/เช็ค');
      return;
    }

    setIsUploadingProof(true);
    try {
      let resolvedSlip: UploadedFileMeta | null = pvSlipFile;
      if (pvSlipFile?.prepared) {
        resolvedSlip = await uploadPreparedAcquisitionProof(pvSlipFile.prepared, currentOperator);
      }
      const voucherNo = nextRunningNumber(
        'PV',
        procurement.paymentVouchers.map(v => v.voucherNo),
        procurement.activeFiscalYear
      );
      const pv: PaymentVoucher = {
        id: `pv_${Date.now()}`,
        voucherNo,
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        poId: inv.poId,
        poNumber: inv.poNumber,
        vendorName: inv.vendorName,
        paymentDate: pvDate,
        method: pvMethod,
        referenceNo: pvRefNo.trim(),
        amount: inv.netAmount,
        paidBy: currentOperator,
        proofFileName: resolvedSlip?.fileName,
        proofMimeType: resolvedSlip?.mimeType,
        proofDataUrl: resolvedSlip?.storagePath || resolvedSlip?.dataUrl,
        proofStoragePath: resolvedSlip?.storagePath,
        proofFileSizeBytes: resolvedSlip?.sizeBytes,
        notes: pvNotes.trim() || undefined
      };
      onCreatePaymentVoucher(pv);
      setShowPvModal(false);
      onNotify(`บันทึกหลักฐานการจ่าย ${voucherNo} พร้อมตัดจ่ายงบประมาณและลงรายจ่ายอัตโนมัติเรียบร้อย`);
    } catch (err: any) {
      onNotify(err?.message || 'อัปโหลดสลิปไม่สำเร็จ');
    } finally {
      setIsUploadingProof(false);
    }
  };

  const handleExportAcquisitionExcel = (format: 'xlsx' | 'csv') => {
    const rows = fyPos.map(po => {
      const gr = procurement.goodsReceipts.find(g => g.poId === po.id);
      const inv = procurement.vendorInvoices.find(i => i.poId === po.id);
      const pv = procurement.paymentVouchers.find(v => v.poId === po.id);
      const sr = findSubstituteReceiptForPo(po);
      const receiptMeta = getReceiptMetaForPo(po);
      return {
        ปีงบประมาณ: po.fiscalYear,
        เลขที่ใบสั่งซื้อ_PO: po.poNumber,
        วันที่สั่งซื้อ: po.orderDate,
        ผู้ขาย_สำนักพิมพ์: po.vendorName,
        หมวดงบประมาณ: po.fundName,
        จำนวนรายการ: po.items.length,
        จำนวนเล่มรวม: po.items.reduce((s, i) => s + i.quantity, 0),
        ยอดสุทธิ_บาท: po.netTotal,
        สถานะ_PO: PO_STATUS_LABEL[po.status].text,
        เลขที่ใบส่งของ: gr?.deliveryNoteNo || '-',
        เลขที่ใบตรวจรับ: gr?.receiptNo || '-',
        ภาพใบเสร็จสินค้าที่แนบ: receiptMeta?.fileName || (sr ? `บิลเงินสด / ใบเสร็จรับเงิน (${sr.receiptNo})` : 'ยังไม่แนบ'),
        เลขที่บิลเงินสด_ใบเสร็จรับเงิน: sr?.receiptNo || '-',
        เลขที่ใบแจ้งหนี้_Invoice: inv?.invoiceNo || '-',
        เลขที่หลักฐานการจ่าย_PV: pv?.voucherNo || '-',
        วันที่จ่ายเงิน: pv?.paymentDate || '-',
        สลิปหลักฐานการจ่าย: pv?.proofFileName || (sr ? sr.receiptNo : 'ไม่มีไฟล์แนบ')
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Acquisition_${procurement.activeFiscalYear}`);
    if (format === 'xlsx') {
      XLSX.writeFile(wb, `รายงานการจัดหาทรัพยากร_ปีงบ${procurement.activeFiscalYear}.xlsx`);
    } else {
      XLSX.writeFile(wb, `รายงานการจัดหาทรัพยากร_ปีงบ${procurement.activeFiscalYear}.csv`, { bookType: 'csv' });
    }
    onNotify(`ส่งออกรายงานการจัดหา (${format.toUpperCase()}) เรียบร้อย`);
  };

  const renderInlineFilePreview = (file: UploadedFileMeta) => {
    const isPdf = isPdfProofFile(file);
    const isStoredPath = isProofStoragePath(file.storagePath || file.dataUrl);
    return (
      <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 p-2">
        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 mb-1.5 px-1 gap-2">
          <span className="font-medium truncate max-w-[230px]">{file.fileName}</span>
          <span className="text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap">
            {file.prepared && !isPdf
              ? `${formatFileSizeKb(file.prepared.originalSizeBytes)} → ${formatFileSizeKb(file.prepared.compressedSizeBytes)} (WebP)`
              : file.sizeBytes
                ? `${formatFileSizeKb(file.sizeBytes)} · ${isPdf ? 'PDF' : 'WebP'}`
                : isPdf
                  ? 'PDF พร้อมดูตัวอย่าง'
                  : 'พร้อมดูตัวอย่าง'}
          </span>
        </div>
        {isStoredPath ? (
          <SignedProofViewer
            pathOrUrl={file.storagePath || file.dataUrl}
            fileName={file.fileName}
            mimeType={file.mimeType}
            operatorName={currentOperator}
            imageClassName="max-h-48 mx-auto object-contain rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
            pdfClassName="w-full h-56 rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
          />
        ) : isPdf ? (
          <PdfBlobFrame
            dataUrl={file.dataUrl}
            fileName={file.fileName}
            className="w-full h-56 rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
          />
        ) : (
          <img src={file.dataUrl} alt={file.fileName} className="max-h-48 mx-auto object-contain rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900" />
        )}
      </div>
    );
  };

  const hasPrintModalOpen = Boolean(printingPo || viewingPurchaseReceiptPo || previewProof);

  return (
    <>
      <div className={`space-y-6 ${hasPrintModalOpen ? 'print:hidden' : ''}`}>
        {/* Top Toolbar */}
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {mode === 'acq_po' && 'จัดซื้อและใบสั่งซื้อ (Purchase Orders)'}
              {mode === 'fin_budgets' && `ทะเบียนคุมวงเงินงบประมาณประจำปี (พ.ศ. ${procurement.activeFiscalYear})`}
              {mode === 'acq_receipt_invoice' && 'ตรวจรับทรัพยากร การชำระเงิน และบิลเงินสด / ใบเสร็จรับเงิน'}
              {mode === 'acq_reports' && 'รายงานการจัดหาทรัพยากรสารสนเทศและเอกสารหลักฐาน'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'fin_budgets'
                ? 'ทะเบียนคุมวงเงินงบประมาณประจำปีตามมาตรฐานระบบการเงิน ตรวจสอบยอดจัดสรร ผูกพัน เบิกจ่ายจริง และคงเหลือสุทธิรายหมวด'
                : 'จัดการใบสั่งซื้อ อนุมัติ ดำเนินการสั่งซื้อ/ชำระเงิน (ตัดยอด) ตรวจรับ/ออกใบเสร็จ และออกบิลเงินสดกรณีร้านค้าไม่มีใบเสร็จ'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">ปีงบประมาณ</span>
              <select
                value={procurement.activeFiscalYear}
                onChange={(e) => onChangeFiscalYear(e.target.value)}
                className="text-xs font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer tabular-nums"
              >
                {fiscalYears.map(fy => (
                  <option key={fy} value={fy}>พ.ศ. {fy}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg px-3 py-1.5 max-w-[320px]">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">โครงการ</span>
              <select
                value={selectedProjectFilter}
                onChange={(e) => setSelectedProjectFilter(e.target.value)}
                title={selectedProjectFilter === 'all' ? 'ทุกโครงการ' : selectedProjectFilter}
                className="text-xs font-bold text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none cursor-pointer truncate max-w-[230px]"
              >
                <option value="all">ทุกโครงการ</option>
                {projectOptions.map(proj => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>
            </div>

            {(mode === 'acq_po' || mode === 'fin_budgets') && (
              <button
                type="button"
                onClick={handleOpenAnnualCapModal}
                className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>ตั้งค่างบประจำปี</span>
              </button>
            )}

            {mode === 'fin_budgets' && (
              <button
                type="button"
                onClick={() => openFundModal()}
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>เพิ่มหมวดงบประมาณ / ประเภทค่าใช้จ่าย</span>
              </button>
            )}

            {mode === 'acq_po' && (
              <>
                <button
                  type="button"
                  onClick={() => openSubstituteEditor()}
                  className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>สร้างบิลเงินสด / ใบเสร็จรับเงิน</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPoModal()}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>สร้างใบสั่งซื้อ (PO)</span>
                </button>
              </>
            )}

            {mode === 'acq_receipt_invoice' && (
              <button
                type="button"
                onClick={() => openSubstituteEditor()}
                className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" />
                <span>สร้างบิลเงินสด / ใบเสร็จรับเงิน</span>
              </button>
            )}

            {mode === 'acq_reports' && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" />
                  <span>พิมพ์รายงาน</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportAcquisitionExcel('xlsx')}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>ส่งออก Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportAcquisitionExcel('csv')}
                  className="px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-4 h-4" />
                  <span>CSV</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* KPI Strip (Single Elevation Hairline Cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                เพดานงบประจำปี {procurement.activeFiscalYear}
              </span>
              <button
                type="button"
                onClick={handleOpenAnnualCapModal}
                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
              >
                ปรับตั้งค่า
              </button>
            </div>
            <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
              ฿{formatThb(fundSummary.annualCap)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate" title={selectedProjectFilter === 'all' ? 'รวมทุกโครงการ' : selectedProjectFilter}>
              {selectedProjectFilter === 'all' ? 'รวมทุกโครงการ' : selectedProjectFilter} · จัดสรรแล้ว ฿{formatThb(fundSummary.allocated)} ({fyFunds.length} หมวด)
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">งบผูกพันรอตรวจรับ/จ่าย (PO)</div>
            <div className="mt-1.5 text-2xl font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
              ฿{formatThb(fundSummary.committed)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">ตัดยอดเมื่อดำเนินการสั่งซื้อ/ชำระเงิน</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">เบิกจ่ายจริงแล้ว (Paid)</div>
            <div className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
              ฿{formatThb(fundSummary.spent)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">มีหลักฐานการจ่ายยืนยันแล้ว</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">คงเหลือสุทธิในหมวดงบ</div>
            <div className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-300 font-mono tabular-nums">
              ฿{formatThb(fundSummary.remaining)}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              ใช้ไป {fundSummary.allocated > 0 ? Math.round(((fundSummary.committed + fundSummary.spent) / fundSummary.allocated) * 100) : 0}% ของงบจัดสรร
            </div>
          </div>
        </div>

        {/* MODE: ANNUAL BUDGET CONTROL REGISTER */}
        {mode === 'fin_budgets' && (
          <div className="space-y-6">
            <BudgetControlRegister
              fiscalYear={procurement.activeFiscalYear}
              annualCap={fundSummary.annualCap}
              projectLabel={selectedProjectFilter === 'all' ? 'รวมทุกโครงการ' : selectedProjectFilter}
              funds={fyFunds}
              purchaseOrders={procurement.purchaseOrders}
              paymentVouchers={procurement.paymentVouchers}
              operatorName={currentOperator}
              onAddFund={() => openFundModal()}
              onEditFund={(fund) => openFundModal(fund)}
              onDeleteFund={onDeleteFund}
              onNotify={onNotify}
            />

            {/* COLLAPSIBLE FULL PROCUREMENT DOCUMENT AUDIT TABLE */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      ตารางตรวจสอบเอกสารจัดซื้อจัดจ้างครบวงจร ปีงบประมาณ {procurement.activeFiscalYear}
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      ({fyPos.length} รายการ)
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    เชื่อมโยงข้อมูล PO → หมวดหมู่ / รายการงบประมาณ → ใบส่งของ/ใบเสร็จสินค้า → ใบแจ้งหนี้ → สลิปหลักฐานการจ่ายเงิน
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportAcquisitionExcel('xlsx')}
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAuditDocsTable(prev => !prev)}
                    className="px-3.5 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    {showAuditDocsTable ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>ซ่อนตาราง</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        <span>แสดงตาราง</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {showAuditDocsTable && (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <th className="py-3 px-4">ใบสั่งซื้อ (PO)</th>
                          <th className="py-3 px-4">ประเภทโครงการ / รายการงบประมาณ</th>
                          <th className="py-3 px-4">ผู้ขาย</th>
                          <th className="py-3 px-4 text-right">มูลค่าสุทธิ (฿)</th>
                          <th className="py-3 px-4">ใบส่งของ / ใบเสร็จสินค้า</th>
                          <th className="py-3 px-4">Invoice ผู้ขาย</th>
                          <th className="py-3 px-4">สลิปจ่ายเงิน (PV)</th>
                          <th className="py-3 px-4">ความสมบูรณ์</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {reportPoPagination.paginatedItems.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-10 px-4 text-center text-slate-400">
                              ยังไม่มีรายการจัดซื้อจัดจ้างในปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                            </td>
                          </tr>
                        ) : (
                          reportPoPagination.paginatedItems.map(po => {
                            const linkedFund = procurement.funds.find(f => f.id === po.fundId);
                            const gr = procurement.goodsReceipts.find(g => g.poId === po.id);
                            const inv = procurement.vendorInvoices.find(i => i.poId === po.id);
                            const pv = procurement.paymentVouchers.find(v => v.poId === po.id);
                            const sr = findSubstituteReceiptForPo(po);
                            const receiptMeta = getReceiptMetaForPo(po);
                            const isComplete = Boolean(gr && (inv || sr) && pv);
                            return (
                              <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                <td className="py-3 px-4 align-top">
                                  <div className="font-mono font-bold text-slate-900 dark:text-slate-100">{po.poNumber}</div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{po.orderDate}</div>
                                </td>
                                <td className="py-3 px-4 align-top">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    {linkedFund?.name || po.fundName || '-'}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {linkedFund?.code && <span className="font-mono">{linkedFund.code} · </span>}
                                    {linkedFund?.category || 'หมวดงบประมาณจัดซื้อ'}
                                  </div>
                                </td>
                                <td className="py-3 px-4 align-top font-medium text-slate-800 dark:text-slate-100">{po.vendorName}</td>
                                <td className="py-3 px-4 align-top text-right font-mono font-bold tabular-nums">{formatThb(po.netTotal)}</td>
                                <td className="py-3 px-4 align-top font-mono text-[11px]">
                                  {gr ? (
                                    <div className="space-y-0.5">
                                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold block">{gr.receiptNo} ({gr.deliveryNoteNo})</span>
                                      {sr ? (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewSubstituteReceipt(sr)}
                                          className="font-sans text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                                        >
                                          พิมพ์บิลเงินสด ({sr.receiptNo})
                                        </button>
                                      ) : receiptMeta ? (
                                        <button
                                          type="button"
                                          onClick={() => setViewingPurchaseReceiptPo(po)}
                                          className="font-sans text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                                        >
                                          ดู / พิมพ์ใบเสร็จย้อนหลัง
                                        </button>
                                      ) : null}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">รอรับสินค้า</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 align-top font-mono text-[11px]">
                                  {sr ? (
                                    <span className="text-indigo-700 dark:text-indigo-300 font-semibold">บิลเงินสด {sr.receiptNo}</span>
                                  ) : inv ? (
                                    <span className="text-slate-800 dark:text-slate-100 font-semibold">{inv.invoiceNo}</span>
                                  ) : (
                                    <span className="text-slate-400">ยังไม่ลงบัญชี</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 align-top font-mono text-[11px]">
                                  {pv ? (
                                    <div className="space-y-0.5">
                                      <span className="text-indigo-700 dark:text-indigo-300 font-semibold block">{pv.voucherNo}</span>
                                      {(pv.proofStoragePath || pv.proofDataUrl) && (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewProof(pv)}
                                          className="font-sans text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                                        >
                                          ดูตัวอย่างสลิป
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400">รอจ่าย</span>
                                  )}
                                </td>
                                <td className="py-3 px-4 align-top">
                                  {isComplete ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                                      <ShieldCheck className="w-3.5 h-3.5" /> เอกสารครบชุด
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-medium">
                                      <AlertCircle className="w-3.5 h-3.5" /> รอดำเนินการต่อ
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    totalItems={reportPoPagination.totalItems}
                    currentPage={reportPoPagination.currentPage}
                    pageSize={reportPoPagination.pageSize}
                    onPageChange={reportPoPagination.setCurrentPage}
                    onPageSizeChange={reportPoPagination.setPageSize}
                  />
                </>
              )}
            </div>
          </div>
        )}

        {/* MODE 1: PURCHASE ORDERS & BUDGET ALLOCATION */}
        {mode === 'acq_po' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาเลขที่ PO, ชื่อผู้ขาย, ชื่อเรื่องหนังสือ, ISBN..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['all', 'pending_approval', 'approved', 'ordered', 'received', 'cancelled'] as const).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                      statusFilter === st
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {st === 'all' ? 'ทั้งหมด' : PO_STATUS_LABEL[st].text}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  รายการใบสั่งซื้อทรัพยากร (Purchase Orders — {fyPos.length} รายการ)
                </span>
              </div>

              {fyPos.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-sm">
                  ยังไม่มีใบสั่งซื้อในปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                </div>
              ) : (
                <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">เลขที่ PO / วันที่</th>
                        <th className="py-3 px-4">ผู้ขาย / สำนักพิมพ์</th>
                        <th className="py-3 px-4">หมวดงบประมาณ & รายการ</th>
                        <th className="py-3 px-4 text-right">จำนวนเล่ม</th>
                        <th className="py-3 px-4 text-right">ยอดสุทธิ (฿)</th>
                        <th className="py-3 px-4">สถานะ</th>
                        <th className="py-3 px-4 text-right">ดำเนินการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {poPagination.paginatedItems.map(po => {
                        const totalBooks = po.items.reduce((s, i) => s + i.quantity, 0);
                        const statusMeta = PO_STATUS_LABEL[po.status];
                        const linkedPv = procurement.paymentVouchers.find(v => v.poId === po.id);
                        return (
                          <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition">
                            <td className="py-3.5 px-4 align-top">
                              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{po.poNumber}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">{po.orderDate}</div>
                            </td>
                            <td className="py-3.5 px-4 align-top">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{po.vendorName}</div>
                              {po.vendorContact && <div className="text-[11px] text-slate-500 dark:text-slate-400">{po.vendorContact}</div>}
                            </td>
                            <td className="py-3.5 px-4 align-top max-w-xs">
                              <div className="text-slate-800 dark:text-slate-100 font-medium">{po.fundName}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {po.items.map(i => i.title).join(', ')}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right align-top font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {totalBooks.toLocaleString()}
                            </td>
                            <td className="py-3.5 px-4 text-right align-top font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                              {formatThb(po.netTotal)}
                            </td>
                            <td className="py-3.5 px-4 align-top">
                              <span className={`font-semibold ${linkedPv ? 'text-emerald-700 dark:text-emerald-300' : statusMeta.tone}`}>
                                {linkedPv ? 'ตรวจรับและชำระเงินแล้ว' : statusMeta.text}
                              </span>
                              {linkedPv ? (
                                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">{linkedPv.voucherNo}</div>
                              ) : (po.status === 'approved' || po.status === 'ordered' || po.status === 'received') && po.approvedBy ? (
                                <div className="text-[10px] text-slate-400 mt-0.5">โดย {po.approvedBy}</div>
                              ) : null}
                            </td>
                              <td className="py-3.5 px-4 align-top text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {(po.status === 'draft' || po.status === 'pending_approval') && (
                                    <button
                                      type="button"
                                      onClick={() => onUpdatePoStatus(po.id, 'approved')}
                                      className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      อนุมัติ
                                    </button>
                                  )}
                                  {po.status === 'approved' && (
                                    <button
                                      type="button"
                                      onClick={() => onUpdatePoStatus(po.id, 'ordered')}
                                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      ดำเนินการสั่งซื้อ/ชำระเงิน
                                    </button>
                                  )}
                                  {(po.status === 'ordered' || (po.status === 'received' && !linkedPv)) && (
                                    <button
                                      type="button"
                                      onClick={() => setQuickReceivePayPo(po)}
                                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      ตรวจรับ/ออกใบเสร็จ
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setPrintingPo(po)}
                                    className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Printer className="w-3 h-3" /> พิมพ์ PO
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPoModal(po)}
                                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer shrink-0 transition"
                                    title="แก้ไขใบสั่งซื้อ"
                                    aria-label="แก้ไขใบสั่งซื้อ"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {po.status !== 'received' && po.status !== 'cancelled' && (
                                    <button
                                      type="button"
                                      onClick={() => onUpdatePoStatus(po.id, 'cancelled')}
                                      className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md font-medium text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      ยกเลิก
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteConfirmTarget({
                                        kind: 'po',
                                        id: po.id,
                                        title: `ลบใบสั่งซื้อ ${po.poNumber}`,
                                        detail: `ยืนยันการลบใบสั่งซื้อ ${po.poNumber} (${po.vendorName}) และคืนยอดงบประมาณที่เกี่ยวข้องหรือไม่?`
                                      })
                                    }
                                    className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer shrink-0"
                                    title="ลบใบสั่งซื้อ"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={poPagination.totalItems}
                  currentPage={poPagination.currentPage}
                  pageSize={poPagination.pageSize}
                  onPageChange={poPagination.setCurrentPage}
                  onPageSizeChange={poPagination.setPageSize}
                />
                </>
              )}
            </div>
          </div>
        )}

        {/* MODE 2: STREAMLINED RECEIVING, PAYMENT & SUBSTITUTE RECEIPT */}
        {mode === 'acq_receipt_invoice' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setWorkflowTab('pipeline')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition ${
                    workflowTab === 'pipeline'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <PackageCheck className="w-4 h-4" />
                  <span>ติดตามตรวจรับและชำระเงิน ({pipelinePos.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkflowTab('substitute')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition ${
                    workflowTab === 'substitute'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>บิลเงินสด / ใบเสร็จรับเงิน ({fySubstituteReceipts.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkflowTab('records')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition ${
                    workflowTab === 'records'
                      ? 'bg-slate-900 dark:bg-slate-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <Receipt className="w-4 h-4" />
                  <span>ทะเบียนเอกสารย่อย (ตรวจรับ / Invoice / PV)</span>
                </button>
              </div>

              {workflowTab === 'records' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSubSection('receipt')}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      subSection === 'receipt'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    ใบตรวจรับ ({procurement.goodsReceipts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubSection('invoice')}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      subSection === 'invoice'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    ใบแจ้งหนี้ ({procurement.vendorInvoices.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubSection('payment')}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      subSection === 'payment'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    สำคัญจ่าย ({procurement.paymentVouchers.length})
                  </button>
                </div>
              )}
            </div>

            {/* UNIFIED PIPELINE VIEW (1-STEP STREAMLINED WORKFLOW) */}
            {workflowTab === 'pipeline' && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      ศูนย์ตรวจรับและชำระเงินแบบรวบรัด ปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      กดปุ่มเดียวเพื่ออนุมัติ/ตัดยอด บันทึกชำระเงิน และสร้างบิลเงินสด / ใบเสร็จรับเงินกรณีร้านค้าไม่มีใบเสร็จโดยไม่ต้องกรอกซ้ำหลายหน้าจอ
                    </div>
                  </div>
                </div>
                {pipelinePos.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 text-sm">
                    ยังไม่มีใบสั่งซื้อที่ดำเนินการในปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4">ใบสั่งซื้อ (PO)</th>
                            <th className="py-3 px-4">ผู้ขาย / หมวดงบประมาณ</th>
                            <th className="py-3 px-4 text-right">ยอดสุทธิ (฿)</th>
                            <th className="py-3 px-4">1. ตรวจรับทรัพยากร</th>
                            <th className="py-3 px-4">2. ชำระเงิน & ใบเสร็จ</th>
                            <th className="py-3 px-4 text-right">ดำเนินการ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {pipelinePagination.paginatedItems.map(po => {
                            const gr = procurement.goodsReceipts.find(g => g.poId === po.id);
                            const pv = procurement.paymentVouchers.find(v => v.poId === po.id);
                            const sr = findSubstituteReceiptForPo(po);
                            const receiptMeta = getReceiptMetaForPo(po);
                            return (
                              <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                <td className="py-3.5 px-4 align-top">
                                  <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{po.poNumber}</div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">{po.orderDate}</div>
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">{po.vendorName}</div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{po.fundName}</div>
                                </td>
                                <td className="py-3.5 px-4 text-right align-top font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                  {formatThb(po.netTotal)}
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  {gr ? (
                                    <div>
                                      <div className="font-semibold text-emerald-700 dark:text-emerald-300 font-mono">{gr.receiptNo}</div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                        รับแล้ว {gr.totalQtyReceived} เล่ม · {gr.receivedDate}
                                      </div>
                                    </div>
                                  ) : po.status === 'pending_approval' || po.status === 'draft' ? (
                                    <span className="text-amber-700 dark:text-amber-300 font-medium">รออนุมัติ PO</span>
                                  ) : po.status === 'approved' ? (
                                    <span className="text-sky-700 dark:text-sky-300 font-medium">อนุมัติแล้ว (รอสั่งซื้อ/ตัดยอด)</span>
                                  ) : (
                                    <span className="text-slate-500 dark:text-slate-400">รอตรวจรับ</span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  {pv ? (
                                    <div className="space-y-0.5">
                                      <div className="font-semibold text-emerald-700 dark:text-emerald-300 font-mono">
                                        ชำระแล้ว · {pv.voucherNo}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {pv.paymentDate}
                                        {sr
                                          ? ` · บิลเงินสด ${sr.receiptNo}`
                                          : receiptMeta
                                            ? ' · แนบใบเสร็จแล้ว'
                                            : ''}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="text-slate-500 dark:text-slate-400">รอชำระเงิน</span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right align-top">
                                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    {(po.status === 'draft' || po.status === 'pending_approval') && (
                                      <button
                                        type="button"
                                        onClick={() => onUpdatePoStatus(po.id, 'approved')}
                                        className="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                                      >
                                        อนุมัติ
                                      </button>
                                    )}
                                    {po.status === 'approved' && (
                                      <button
                                        type="button"
                                        onClick={() => onUpdatePoStatus(po.id, 'ordered')}
                                        className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                                      >
                                        ดำเนินการสั่งซื้อ/ชำระเงิน
                                      </button>
                                    )}
                                    {(po.status === 'ordered' || (po.status === 'received' && !pv)) && (
                                      <button
                                        type="button"
                                        onClick={() => setQuickReceivePayPo(po)}
                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap"
                                      >
                                        {gr ? 'ชำระเงิน / ออกใบเสร็จ' : 'ตรวจรับ/ออกใบเสร็จ'}
                                      </button>
                                    )}
                                    {!pv && receiptMeta && (
                                      <button
                                        type="button"
                                        onClick={() => setViewingPurchaseReceiptPo(po)}
                                        title="ดูใบเสร็จสินค้า"
                                        aria-label="ดูใบเสร็จสินค้า"
                                        className="p-1.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition cursor-pointer inline-flex items-center justify-center"
                                      >
                                        <Receipt className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {pv && (
                                      <>
                                        {sr ? (
                                          <button
                                            type="button"
                                            onClick={() => setPreviewSubstituteReceipt(sr)}
                                            title={`พิมพ์บิลเงินสด / ใบเสร็จรับเงิน (${sr.receiptNo})`}
                                            aria-label={`พิมพ์บิลเงินสด / ใบเสร็จรับเงิน (${sr.receiptNo})`}
                                            className="p-1.5 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition cursor-pointer inline-flex items-center justify-center"
                                          >
                                            <Printer className="w-3.5 h-3.5" />
                                          </button>
                                        ) : receiptMeta ? (
                                          <button
                                            type="button"
                                            onClick={() => setViewingPurchaseReceiptPo(po)}
                                            title="ดูใบเสร็จสินค้า"
                                            aria-label="ดูใบเสร็จสินค้า"
                                            className="p-1.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition cursor-pointer inline-flex items-center justify-center"
                                          >
                                            <Receipt className="w-3.5 h-3.5" />
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => openSubstituteEditor({ po })}
                                            title="ออกบิลเงินสด / ใบเสร็จรับเงิน"
                                            aria-label="ออกบิลเงินสด / ใบเสร็จรับเงิน"
                                            className="p-1.5 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition cursor-pointer inline-flex items-center justify-center"
                                          >
                                            <FileText className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                        {(pv.proofStoragePath || pv.proofDataUrl) && (
                                          <button
                                            type="button"
                                            onClick={() => setPreviewProof(pv)}
                                            title="ดูสลิปโอนเงิน"
                                            aria-label="ดูสลิปโอนเงิน"
                                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer inline-flex items-center justify-center"
                                          >
                                            <ImageIcon className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      totalItems={pipelinePagination.totalItems}
                      currentPage={pipelinePagination.currentPage}
                      pageSize={pipelinePagination.pageSize}
                      onPageChange={pipelinePagination.setCurrentPage}
                      onPageSizeChange={pipelinePagination.setPageSize}
                    />
                  </>
                )}
              </div>
            )}

            {/* SUBSTITUTE RECEIPT REGISTER TAB */}
            {workflowTab === 'substitute' && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      ทะเบียนบิลเงินสด / ใบเสร็จรับเงิน (กรณีร้านค้าไม่มีใบเสร็จ — {fySubstituteReceipts.length} ฉบับ)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      สามารถกำหนดหัวกระดาษ โลโก้ ชื่อ ที่อยู่ และช่องทางติดต่อร้านค้าเองได้ จัดหน้าพอดีกระดาษ A4 และใช้ฟอนต์ PDF ตามหน้างานดูแลระบบ
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSubstituteEditor()}
                    className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> ออกบิลเงินสด / ใบเสร็จรับเงินใหม่
                  </button>
                </div>

                {fySubstituteReceipts.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      ยังไม่มีบิลเงินสด / ใบเสร็จรับเงินในปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                    </p>
                    <button
                      type="button"
                      onClick={() => openSubstituteEditor()}
                      className="px-4 py-2 bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" /> สร้างบิลเงินสด / ใบเสร็จรับเงินฉบับแรก
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            <th className="py-3 px-4">เลขที่เอกสาร / วันที่</th>
                            <th className="py-3 px-4">ผู้รับเงิน / ร้านค้า</th>
                            <th className="py-3 px-4">อ้างอิงใบสั่งซื้อ (PO)</th>
                            <th className="py-3 px-4">รายการสินค้า</th>
                            <th className="py-3 px-4 text-right">จำนวนเงิน (฿)</th>
                            <th className="py-3 px-4 text-right">จัดการ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                          {subReceiptPagination.paginatedItems.map(sr => (
                            <tr key={sr.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                              <td className="py-3 px-4 align-top">
                                <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{sr.receiptNo}</div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">{sr.receiptDate}</div>
                              </td>
                              <td className="py-3 px-4 align-top">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">{sr.vendorHeaderName || sr.payeeName}</div>
                                {sr.payeeIdCard && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                    เลขบัตร/ผู้เสียภาษี: {sr.payeeIdCard}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 align-top font-mono text-[11px]">
                                {sr.poNumber ? (
                                  <div className="text-indigo-700 dark:text-indigo-300 font-semibold">{sr.poNumber}</div>
                                ) : (
                                  <span className="text-slate-400">จัดทำอิสระ</span>
                                )}
                              </td>
                              <td className="py-3 px-4 align-top max-w-xs">
                                <div className="text-slate-700 dark:text-slate-200 truncate">
                                  {sr.items.map(i => i.description).join(', ')}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {sr.items.length} รายการ · {sr.paymentMethodLabel || sr.paymentMethod}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right align-top font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                {formatThb(sr.totalAmount)}
                              </td>
                              <td className="py-3 px-4 text-right align-top">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewSubstituteReceipt(sr)}
                                    className="px-2.5 py-1 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-md font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Printer className="w-3 h-3" /> ดู / พิมพ์ A4
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openSubstituteEditor({ receipt: sr })}
                                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer"
                                    title="แก้ไขบิลเงินสด / ใบเสร็จรับเงิน"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteConfirmTarget({
                                        kind: 'sr',
                                        id: sr.id,
                                        title: `ลบบิลเงินสด / ใบเสร็จรับเงิน ${sr.receiptNo}`,
                                        detail: `ยืนยันการลบบิลเงินสด / ใบเสร็จรับเงิน ${sr.receiptNo} (${sr.vendorHeaderName || sr.payeeName}) ออกจากระบบหรือไม่?`
                                      })
                                    }
                                    className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                                    title="ลบบิลเงินสด / ใบเสร็จรับเงิน"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <TablePagination
                      totalItems={subReceiptPagination.totalItems}
                      currentPage={subReceiptPagination.currentPage}
                      pageSize={subReceiptPagination.pageSize}
                      onPageChange={subReceiptPagination.setCurrentPage}
                      onPageSizeChange={subReceiptPagination.setPageSize}
                    />
                  </>
                )}
              </div>
            )}

            {/* INDIVIDUAL ARCHIVE TABLES (FOR AUDITING / EDITING LEGACY RECORDS) */}
            {workflowTab === 'records' && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  {subSection === 'receipt' && (
                    <button
                      type="button"
                      onClick={() => handleOpenGrModal()}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> เพิ่มใบตรวจรับแยก
                    </button>
                  )}
                  {subSection === 'invoice' && (
                    <button
                      type="button"
                      onClick={() => handleOpenInvModal()}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> เพิ่ม Invoice แยก
                    </button>
                  )}
                  {subSection === 'payment' && (
                    <button
                      type="button"
                      onClick={() => handleOpenPvModal()}
                      className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" /> เพิ่มหลักฐานการจ่ายแยก
                    </button>
                  )}
                </div>

            {/* 1. Goods Receipts Table */}
            {subSection === 'receipt' && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-200">
                  ทะเบียนตรวจรับทรัพยากรและภาพใบเสร็จสินค้า ({procurement.goodsReceipts.length} รายการ)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">เลขที่ใบตรวจรับ</th>
                        <th className="py-3 px-4">อ้างอิง PO / ใบส่งของ</th>
                        <th className="py-3 px-4">ผู้ขาย</th>
                        <th className="py-3 px-4">วันที่รับ / ผู้ตรวจรับ</th>
                        <th className="py-3 px-4 text-right">จำนวนรับ</th>
                        <th className="py-3 px-4">สภาพการตรวจรับ</th>
                        <th className="py-3 px-4">ภาพใบเสร็จสินค้าที่สั่งซื้อ</th>
                        <th className="py-3 px-4 text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {grPagination.paginatedItems.map(gr => {
                        const parentPo = procurement.purchaseOrders.find(p => p.id === gr.poId);
                        const hasImage = Boolean(
                          gr.receiptStoragePath ||
                            gr.receiptImageDataUrl ||
                            parentPo?.receiptStoragePath ||
                            parentPo?.receiptImageDataUrl
                        );
                        return (
                          <tr key={gr.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                            <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{gr.receiptNo}</td>
                            <td className="py-3 px-4 font-mono">
                              <div className="text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">{gr.poNumber}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">DN: {gr.deliveryNoteNo}</div>
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{gr.vendorName}</td>
                            <td className="py-3 px-4">
                              <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">{gr.receivedDate}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{gr.receivedBy}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">{gr.totalQtyReceived}</td>
                            <td className="py-3 px-4">
                              {(() => {
                                const condOpt = masterSettings.receiptConditions.find(c => c.code === gr.condition);
                                const toneClass =
                                  condOpt?.tone === 'emerald'
                                    ? 'text-emerald-700 dark:text-emerald-300'
                                    : condOpt?.tone === 'amber'
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : condOpt?.tone === 'rose'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : condOpt?.tone === 'indigo'
                                          ? 'text-indigo-700 dark:text-indigo-300'
                                          : condOpt?.tone === 'slate'
                                            ? 'text-slate-700 dark:text-slate-200'
                                            : gr.condition === 'complete'
                                              ? 'text-emerald-700 dark:text-emerald-300'
                                              : gr.condition === 'partial'
                                                ? 'text-amber-700 dark:text-amber-300'
                                                : 'text-rose-600 dark:text-rose-400';
                                const labelText =
                                  condOpt?.label ||
                                  (gr.condition === 'complete'
                                    ? 'ครบถ้วนสมบูรณ์'
                                    : gr.condition === 'partial'
                                      ? 'รับบางส่วน'
                                      : gr.condition === 'damaged_note'
                                        ? 'พบหนังสือชำรุด'
                                        : gr.condition);
                                return <span className={`font-semibold ${toneClass}`}>{labelText}</span>;
                              })()}
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">{gr.itemsSummary}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex flex-col items-start gap-1">
                                {hasImage && parentPo && (
                                  <button
                                    type="button"
                                    onClick={() => setViewingPurchaseReceiptPo(parentPo)}
                                    className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-md font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Printer className="w-3 h-3" /> ดู / พิมพ์ใบเสร็จย้อนหลัง
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const existingGrRef = gr.receiptStoragePath || gr.receiptImageDataUrl;
                                    const existing = existingGrRef
                                      ? {
                                          fileName: gr.receiptImageName || `${gr.receiptNo}.webp`,
                                          mimeType:
                                            gr.receiptImageMimeType ||
                                            (existingGrRef.toLowerCase().endsWith('.pdf')
                                              ? 'application/pdf'
                                              : 'image/webp'),
                                          dataUrl: existingGrRef,
                                          storagePath: gr.receiptStoragePath,
                                          sizeBytes: gr.receiptFileSizeBytes,
                                        }
                                      : undefined;
                                    setAttachDraft(existing || null);
                                    setAttachTarget({
                                      kind: 'gr_receipt',
                                      id: gr.id,
                                      title: `แนบภาพใบเสร็จสินค้า (${gr.receiptNo} / ${gr.poNumber})`,
                                      existing
                                    });
                                  }}
                                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Upload className="w-3 h-3" /> {hasImage ? 'เปลี่ยนภาพใบเสร็จ' : 'แนบภาพใบเสร็จสินค้า'}
                                </button>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenGrModal(parentPo, gr)}
                                  className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                  title="แก้ไขใบตรวจรับ / ใบส่งของ"
                                  aria-label="แก้ไขใบตรวจรับ / ใบส่งของ"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteConfirmTarget({
                                      kind: 'gr',
                                      id: gr.id,
                                      title: `ลบใบตรวจรับ / ใบส่งของ ${gr.receiptNo}`,
                                      detail: `ยืนยันการลบรายการตรวจรับ ${gr.receiptNo} (ใบส่งของ ${gr.deliveryNoteNo}) ออกจากระบบหรือไม่?`
                                    })
                                  }
                                  className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                                  title="ลบใบตรวจรับ / ใบส่งของ"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={grPagination.totalItems}
                  currentPage={grPagination.currentPage}
                  pageSize={grPagination.pageSize}
                  onPageChange={grPagination.setCurrentPage}
                  onPageSizeChange={grPagination.setPageSize}
                />
              </div>
            )}

            {/* 2. Vendor Invoices Table */}
            {subSection === 'invoice' && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-200">
                  ทะเบียนใบแจ้งหนี้จากผู้ขาย (Vendor Invoices — {procurement.vendorInvoices.length} รายการ)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">เลขที่ Invoice</th>
                        <th className="py-3 px-4">อ้างอิง PO / ใบส่งของ</th>
                        <th className="py-3 px-4">ผู้ขาย</th>
                        <th className="py-3 px-4">วันที่เอกสาร / ครบกำหนด</th>
                        <th className="py-3 px-4 text-right">ยอดสุทธิ (฿)</th>
                        <th className="py-3 px-4">สถานะการชำระ</th>
                        <th className="py-3 px-4 text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {invPagination.paginatedItems.map(inv => (
                        <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{inv.invoiceNo}</td>
                          <td className="py-3 px-4">
                            <div className="font-mono text-indigo-700 dark:text-indigo-300 tabular-nums">{inv.poNumber}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">DN: {inv.deliveryNoteNo}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{inv.vendorName}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            <div>ออก: {inv.invoiceDate}</div>
                            <div className="text-[11px] text-slate-400">กำหนด: {inv.dueDate}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                            {formatThb(inv.netAmount)}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`font-semibold ${inv.status === 'paid' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                              {inv.status === 'paid' ? 'ชำระแล้ว' : 'รอชำระเงิน'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {inv.status === 'unpaid' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSubSection('payment');
                                    handleOpenPvModal(inv);
                                  }}
                                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-md font-semibold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  บันทึกการจ่ายเงิน
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenInvModal(undefined, inv)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                title="แก้ไขใบแจ้งหนี้"
                                aria-label="แก้ไขใบแจ้งหนี้"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteConfirmTarget({
                                    kind: 'inv',
                                    id: inv.id,
                                    title: `ลบใบแจ้งหนี้ ${inv.invoiceNo}`,
                                    detail: `ยืนยันการลบใบแจ้งหนี้ ${inv.invoiceNo} ออกจากระบบหรือไม่?`
                                  })
                                }
                                className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                                title="ลบ Invoice"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={invPagination.totalItems}
                  currentPage={invPagination.currentPage}
                  pageSize={invPagination.pageSize}
                  onPageChange={invPagination.setCurrentPage}
                  onPageSizeChange={invPagination.setPageSize}
                />
              </div>
            )}

            {/* 3. Payment Vouchers Table */}
            {subSection === 'payment' && (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-200">
                  ทะเบียนหลักฐานการจ่ายเงินและตัวอย่างสลิป ({procurement.paymentVouchers.length} รายการ)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-4">เลขที่สำคัญจ่าย</th>
                        <th className="py-3 px-4">อ้างอิง Invoice / PO</th>
                        <th className="py-3 px-4">ผู้ขาย</th>
                        <th className="py-3 px-4">วันที่จ่าย / ช่องทาง</th>
                        <th className="py-3 px-4 text-right">จำนวนจ่าย (฿)</th>
                        <th className="py-3 px-4">ตัวอย่างสลิป / หลักฐาน</th>
                        <th className="py-3 px-4 text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {pvPagination.paginatedItems.map(pv => (
                        <tr key={pv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{pv.voucherNo}</td>
                          <td className="py-3 px-4 font-mono">
                            <div className="text-slate-900 dark:text-slate-100 font-semibold">{pv.invoiceNo}</div>
                            <div className="text-[11px] text-indigo-600 dark:text-indigo-400">{pv.poNumber}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{pv.vendorName}</td>
                          <td className="py-3 px-4">
                            <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">{pv.paymentDate}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {(masterSettings.paymentMethods.find(m => m.code === pv.method)?.label ||
                                (pv.method === 'bank_transfer'
                                  ? 'โอนธนาคาร'
                                  : pv.method === 'cheque'
                                    ? 'เช็ค'
                                    : pv.method === 'cash'
                                      ? 'เงินสด'
                                      : pv.method === 'e_payment'
                                        ? 'e-Payment'
                                        : pv.method))}{' '}
                              · {pv.referenceNo}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {formatThb(pv.amount)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-2">
                              {(pv.proofStoragePath || pv.proofDataUrl) ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewProof(pv)}
                                  className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/45 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-md font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" /> ดูตัวอย่างสลิป
                                </button>
                              ) : (
                                <span className="text-slate-400">ยังไม่มีไฟล์สลิป</span>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const existingPvRef = pv.proofStoragePath || pv.proofDataUrl;
                                  const existing = existingPvRef
                                    ? {
                                        fileName: pv.proofFileName || `${pv.voucherNo}.webp`,
                                        mimeType:
                                          pv.proofMimeType ||
                                          (existingPvRef.toLowerCase().endsWith('.pdf')
                                            ? 'application/pdf'
                                            : 'image/webp'),
                                        dataUrl: existingPvRef,
                                        storagePath: pv.proofStoragePath,
                                        sizeBytes: pv.proofFileSizeBytes,
                                      }
                                    : undefined;
                                  setAttachDraft(existing || null);
                                  setAttachTarget({
                                    kind: 'pv_slip',
                                    id: pv.id,
                                    title: `แนบ / เปลี่ยนสลิปการจ่ายเงิน (${pv.voucherNo})`,
                                    existing
                                  });
                                }}
                                className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:underline cursor-pointer whitespace-nowrap"
                              >
                                {(pv.proofStoragePath || pv.proofDataUrl) ? 'เปลี่ยนสลิป' : 'แนบสลิป'}
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenPvModal(undefined, pv)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-md cursor-pointer transition"
                                title="แก้ไขหลักฐานการจ่ายเงิน"
                                aria-label="แก้ไขหลักฐานการจ่ายเงิน"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteConfirmTarget({
                                    kind: 'pv',
                                    id: pv.id,
                                    title: `ลบหลักฐานการจ่ายเงิน ${pv.voucherNo}`,
                                    detail: `ยืนยันการลบ ${pv.voucherNo} (จำนวน ฿${formatThb(pv.amount)}) และคืนสถานะใบแจ้งหนี้กลับเป็นรอชำระหรือไม่?`
                                  })
                                }
                                className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                                title="ลบหลักฐานการจ่ายเงิน"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  totalItems={pvPagination.totalItems}
                  currentPage={pvPagination.currentPage}
                  pageSize={pvPagination.pageSize}
                  onPageChange={pvPagination.setCurrentPage}
                  onPageSizeChange={pvPagination.setPageSize}
                />
              </div>
            )}
              </div>
            )}
          </div>
        )}

        {/* MODE 3: ACQUISITION REPORTS */}
        {mode === 'acq_reports' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    สรุปผลการจัดหาทรัพยากรตามหมวดงบประมาณ ปีงบประมาณ {procurement.activeFiscalYear}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    สรุปจำนวนใบสั่งซื้อ ยอดจัดสรร ผูกพัน และเบิกจ่ายจริงรายหมวดงบประมาณ (ตารางตรวจสอบเอกสารครบวงจรอยู่ที่หน้าทะเบียนคุมวงเงินงบประมาณประจำปี)
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">รหัสงบประมาณ</th>
                      <th className="py-3 px-4">ประเภทโครงการ / รายการงบประมาณ</th>
                      <th className="py-3 px-4 text-right">จำนวน PO</th>
                      <th className="py-3 px-4 text-right">วงเงินจัดสรร (฿)</th>
                      <th className="py-3 px-4 text-right">ผูกพัน PO (฿)</th>
                      <th className="py-3 px-4 text-right">เบิกจ่ายจริง (฿)</th>
                      <th className="py-3 px-4 text-right">คงเหลือสุทธิ (฿)</th>
                      <th className="py-3 px-4 text-right">เบิกจ่าย (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {fyFunds.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 px-4 text-center text-slate-400">
                          ยังไม่มีข้อมูลหมวดงบประมาณในปีงบประมาณ พ.ศ. {procurement.activeFiscalYear}
                        </td>
                      </tr>
                    ) : (
                      fyFunds.map(fund => {
                        const fundPos = fyPos.filter(p => p.fundId === fund.id && p.status !== 'cancelled');
                        const used = fund.committedAmount + fund.spentAmount;
                        const remaining = Math.max(0, fund.allocatedAmount - used);
                        const spentPct = fund.allocatedAmount > 0 ? (fund.spentAmount / fund.allocatedAmount) * 100 : 0;
                        return (
                          <tr key={fund.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                            <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">{fund.code}</td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">{fund.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{fund.category}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{fundPos.length}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{formatThb(fund.allocatedAmount)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">{formatThb(fund.committedAmount)}</td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{formatThb(fund.spentAmount)}</td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">{formatThb(remaining)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{spentPct.toFixed(1)}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ANNUAL BUDGET CAP SETUP */}
      {showAnnualCapModal && (() => {
        const cleanTargetYear = capYearInput.trim();
        const allocatedForProjectYear = procurement.funds
          .filter(
            f =>
              f.fiscalYear === cleanTargetYear &&
              normalizeFundProjectCategory(f.category) === normalizeFundProjectCategory(capProjectInput)
          )
          .reduce((sum, f) => sum + Number(f.allocatedAmount || 0), 0);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-xl">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">ตั้งค่างบประมาณประจำปี (Annual Budget)</h3>
                <button type="button" onClick={() => setShowAnnualCapModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveAnnualCapSubmit} className="p-6 space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ปีงบประมาณ (พ.ศ.) *</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={capYearInput}
                    onChange={(e) => {
                      const y = e.target.value;
                      setCapYearInput(y);
                      if (/^\d{4}$/.test(y.trim())) {
                        setCapAmountInput(
                          getProjectAnnualBudgetCap(procurement, y.trim(), capProjectInput)
                        );
                      }
                    }}
                    placeholder="เช่น 2569 หรือ 2570"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono font-bold bg-white dark:bg-slate-900"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">สามารถระบุปีงบประมาณใหม่เพื่อเปิดวงเงินล่วงหน้าได้</p>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">โครงการ *</label>
                  <select
                    value={capProjectInput}
                    onChange={(e) => {
                      const nextProj = e.target.value;
                      setCapProjectInput(nextProj);
                      setCapAmountInput(
                        getProjectAnnualBudgetCap(procurement, capYearInput.trim() || procurement.activeFiscalYear, nextProj)
                      );
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {projectOptions.map(proj => (
                      <option key={proj} value={proj}>
                        {proj}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    กำหนดเพดานงบประมาณประจำปีแยกตามแต่ละโครงการ
                  </p>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เพดานงบประมาณประจำปีของโครงการ (฿) *</label>
                  <input
                    type="number"
                    min={0}
                    step="100"
                    required
                    value={capAmountInput}
                    onChange={(e) => setCapAmountInput(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold text-base bg-white dark:bg-slate-900"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    ยอดจัดสรรเข้าหมวดงบของโครงการนี้ในปี พ.ศ. {cleanTargetYear || procurement.activeFiscalYear}:{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      ฿{formatThb(allocatedForProjectYear)}
                    </span>
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setShowAnnualCapModal(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                    ยกเลิก
                  </button>
                  <button type="submit" className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold cursor-pointer">
                    บันทึกงบประจำปี
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: ADD / EDIT FUND BUDGET */}
      {showFundModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingFund
                  ? 'ปรับปรุงหมวดงบประมาณ / ประเภทค่าใช้จ่าย'
                  : `เพิ่มหมวดงบประมาณ / ประเภทค่าใช้จ่าย (พ.ศ. ${procurement.activeFiscalYear})`}
              </h3>
              <button type="button" onClick={() => setShowFundModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveFundSubmit} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">รหัสงบประมาณ *</label>
                  <input
                    type="text"
                    required
                    value={fundCode}
                    onChange={(e) => setFundCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="sm:col-span-8">
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">โครงการ *</label>
                  <select
                    value={fundCategory}
                    onChange={(e) => {
                      const nextProject = e.target.value;
                      setFundCategory(nextProject);
                      if (nextProject === DEFAULT_LIBRARY_PROJECT_NAME) {
                        if (!fundName || !libraryExpenseOptions.includes(fundName)) {
                          setFundName(libraryExpenseOptions[0] || '');
                          setIsCustomFundName(false);
                        }
                      } else {
                        setIsCustomFundName(true);
                        if (libraryExpenseOptions.includes(fundName)) {
                          setFundName('');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  >
                    {Array.from(
                      new Set([
                        ...projectOptions,
                        ...(fundCategory ? [fundCategory] : [])
                      ])
                    ).map(proj => (
                      <option key={proj} value={proj}>
                        {proj}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  ชื่อหมวดงบประมาณ/ประเภทค่าใช้จ่าย *
                </label>
                {fundCategory === DEFAULT_LIBRARY_PROJECT_NAME ? (
                  <>
                    <select
                      value={isCustomFundName ? '__custom__' : fundName}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__custom__') {
                          setIsCustomFundName(true);
                          if (libraryExpenseOptions.includes(fundName)) {
                            setFundName('');
                          }
                        } else {
                          setIsCustomFundName(false);
                          setFundName(val);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {libraryExpenseOptions.map(exp => (
                        <option key={exp} value={exp}>
                          {exp}
                        </option>
                      ))}
                      <option value="__custom__">+ ระบุชื่อหมวดงบประมาณ / ประเภทค่าใช้จ่ายเอง...</option>
                    </select>
                    {isCustomFundName && (
                      <input
                        type="text"
                        required
                        value={fundName}
                        onChange={(e) => setFundName(e.target.value)}
                        placeholder="ระบุชื่อหมวดงบประมาณ / ประเภทค่าใช้จ่ายเพิ่มเติม"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                      />
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      ดึงตัวเลือกค่าใช้จ่ายห้องสมุดจากการตั้งค่าหน้างานดูแลระบบ (ประเภทค่าใช้จ่าย)
                    </p>
                  </>
                ) : (
                  <input
                    type="text"
                    required
                    value={fundName}
                    onChange={(e) => setFundName(e.target.value)}
                    placeholder="ระบุชื่อหมวดงบประมาณ หรือประเภทค่าใช้จ่ายของโครงการ"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วงเงินจัดสรรประจำปี (฿) *</label>
                <input
                  type="number"
                  min={0}
                  step="100"
                  required
                  value={fundAllocated}
                  onChange={(e) => setFundAllocated(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right font-bold bg-white dark:bg-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">หมายเหตุเพิ่มเติม (ไม่บังคับ)</label>
                <input
                  type="text"
                  value={fundNotes}
                  onChange={(e) => setFundNotes(e.target.value)}
                  placeholder="รายละเอียดเพิ่มเติมหรือเงื่อนไขการเบิกจ่าย"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowFundModal(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold cursor-pointer">
                  บันทึกงบประมาณ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ATTACH / REPLACE RECEIPT IMAGE OR SLIP */}
      {attachTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{attachTarget.title}</h3>
              <button type="button" onClick={() => setAttachTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <label className="flex flex-col items-center justify-center gap-2 p-5 border border-dashed border-slate-300 dark:border-slate-600 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium text-center">
                {isCompressingProof ? (
                  <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                ) : (
                  <Upload className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                )}
                <span>
                  {isCompressingProof
                    ? 'กำลังบีบอัดรูปภาพให้ไม่เกิน 100 KB (WebP)...'
                    : attachDraft?.fileName || 'เลือกไฟล์ภาพ (บีบอัด WebP ≤ 100 KB อัตโนมัติ) หรือ PDF ไม่เกิน 10MB'}
                </span>
                <input
                  type="file"
                  accept={PROOF_FILE_INPUT_ACCEPT}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      validateAndReadFile(
                        file,
                        attachTarget.kind === 'pv_slip' ? 'slip' : 'receipt',
                        setAttachDraft
                      );
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>

              {attachDraft && renderInlineFilePreview(attachDraft)}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAttachTarget(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={!attachDraft || isCompressingProof || isUploadingProof}
                  onClick={async () => {
                    if (!attachDraft) return;
                    setIsUploadingProof(true);
                    try {
                      const uploaded = attachDraft.prepared
                        ? await uploadPreparedAcquisitionProof(attachDraft.prepared, currentOperator)
                        : attachDraft;
                      if (attachTarget.kind === 'po_receipt') {
                        onAttachPoReceiptImage(attachTarget.id, uploaded);
                        onNotify(`บันทึกใบเสร็จ (${uploaded.storagePath || uploaded.fileName}) เรียบร้อย`);
                      } else if (attachTarget.kind === 'gr_receipt') {
                        onAttachGrReceiptImage(attachTarget.id, uploaded);
                        onNotify(`บันทึกใบเสร็จในใบตรวจรับ (${uploaded.storagePath || uploaded.fileName}) เรียบร้อย`);
                      } else {
                        onAttachPvSlip(attachTarget.id, uploaded);
                        onNotify(`บันทึกสลิป (${uploaded.storagePath || uploaded.fileName}) เรียบร้อย`);
                      }
                      setAttachTarget(null);
                    } catch (err: any) {
                      onNotify(err?.message || 'อัปโหลดไฟล์ไม่สำเร็จ');
                    } finally {
                      setIsUploadingProof(false);
                    }
                  }}
                  className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {isUploadingProof && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isUploadingProof ? 'กำลังอัปโหลด...' : 'บันทึกไฟล์แนบ'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT PURCHASE ORDER */}
      {showPoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingPo ? `แก้ไขใบสั่งซื้อ (${editingPo.poNumber})` : 'สร้างใบสั่งซื้อ (Purchase Order)'}
              </h3>
              <button type="button" onClick={() => { setShowPoModal(false); setEditingPo(null); }} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePo} className="p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ชื่อผู้ขาย / สำนักพิมพ์ *</label>
                  <input
                    type="text"
                    required
                    value={poVendorName}
                    onChange={(e) => setPoVendorName(e.target.value)}
                    placeholder="เช่น ศูนย์หนังสือจุฬาฯ, บมจ.ซีเอ็ดยูเคชั่น"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ข้อมูลติดต่อผู้ขาย</label>
                  <input
                    type="text"
                    value={poVendorContact}
                    onChange={(e) => setPoVendorContact(e.target.value)}
                    placeholder="เบอร์โทร / อีเมล"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ตัดยอดจากหมวดงบประมาณ *</label>
                  <select
                    value={poFundId}
                    onChange={(e) => setPoFundId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {fyFunds.map(f => {
                      const rem = Math.max(0, f.allocatedAmount - f.committedAmount - f.spentAmount);
                      return (
                        <option key={f.id} value={f.id}>
                          {f.name} (คงเหลือ ฿{formatThb(rem)})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่สั่งซื้อ</label>
                    <input
                      type="date"
                      value={poOrderDate}
                      onChange={(e) => setPoOrderDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">กำหนดส่งมอบ</label>
                    <input
                      type="date"
                      value={poExpectedDate}
                      onChange={(e) => setPoExpectedDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Custom Header for PO A4 Print (Defaulting to System Admin Header Settings) */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-100">
                      หัวกระดาษใบสั่งซื้อ (ค่าเริ่มต้นตามการตั้งค่าหัวกระดาษเอกสาร หน้างานดูแลระบบ)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      ดึงโลโก้ ชื่อ ที่อยู่ และช่องทางการติดต่อจากระบบให้อัตโนมัติ และสามารถปรับแก้ไขเฉพาะใบสั่งซื้อนี้ได้
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={applySystemPoHeaderDefaults}
                    className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    ใช้ค่าเริ่มต้นจากระบบ
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  <div className="shrink-0 flex flex-col items-center gap-1.5">
                    <div className="w-18 h-18 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                      {poVendorLogoDataUrl ? (
                        <img src={poVendorLogoDataUrl} alt="Shop Logo" className="w-full h-full object-contain p-1" />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" /> โลโก้
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={(e) => handleUploadPoLogo(e.target.files?.[0])}
                          className="hidden"
                        />
                      </label>
                      {poVendorLogoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPoVendorLogoDataUrl('')}
                          className="px-1 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          ลบ
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        ชื่อร้านค้า / หัวกระดาษ
                      </label>
                      <input
                        type="text"
                        value={poVendorHeaderName}
                        onChange={(e) => setPoVendorHeaderName(e.target.value)}
                        placeholder="เช่น ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย"
                        className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        ที่อยู่ร้านค้า
                      </label>
                      <input
                        type="text"
                        value={poVendorHeaderAddress}
                        onChange={(e) => setPoVendorHeaderAddress(e.target.value)}
                        placeholder="บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์"
                        className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        ช่องทางการติดต่อร้านค้า (โทร. / LINE / อีเมล / เลขผู้เสียภาษี)
                      </label>
                      <input
                        type="text"
                        value={poVendorHeaderContact}
                        onChange={(e) => setPoVendorHeaderContact(e.target.value)}
                        placeholder="เช่น โทร. 02-123-4567 · LINE: @bookshop"
                        className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 dark:text-slate-100">รายการทรัพยากรที่สั่งซื้อ</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSuggestionPicker((v) => !v)}
                      className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 rounded-md font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookPlus className="w-3.5 h-3.5" />
                      <span>
                        เลือกรายการที่อนุมัติ
                        {availableApprovedSuggestions.length > 0 ? ` (${availableApprovedSuggestions.length})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPoItems(prev => [
                          ...prev,
                          { id: `poi_${Date.now()}`, title: '', author: '', isbn: '', quantity: 1, unitPrice: 200, discountPercent: 0, lineTotal: 200 }
                        ])
                      }
                      className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> เพิ่มแถว
                    </button>
                  </div>
                </div>

                {showSuggestionPicker && (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                          ดึงรายการหนังสือจากหน้าเสนอซื้อที่อนุมัติแล้ว
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          เลือกหนังสือที่ต้องการสั่งซื้อ ระบบจะดึงชื่อเรื่อง ISBN จำนวน และราคาเข้าใบ PO และผูกเลข PO อัตโนมัติเมื่อบันทึก
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSuggestionPicker(false)}
                        className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={suggestionPickerSearch}
                          onChange={(e) => setSuggestionPickerSearch(e.target.value)}
                          placeholder="ค้นหาชื่อหนังสือ, ISBN, ผู้แต่ง หรือผู้เสนอซื้อ..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      {availableApprovedSuggestions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const allPicked = availableApprovedSuggestions.every((s) => selectedSuggestionIds.has(s.id));
                            if (allPicked) {
                              setSelectedSuggestionIds(new Set());
                            } else {
                              setSelectedSuggestionIds(new Set(availableApprovedSuggestions.map((s) => s.id)));
                            }
                          }}
                          className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                        >
                          {availableApprovedSuggestions.every((s) => selectedSuggestionIds.has(s.id))
                            ? 'ยกเลิกเลือกทั้งหมด'
                            : `เลือกทั้งหมด (${availableApprovedSuggestions.length})`}
                        </button>
                      )}
                    </div>

                    <div className="max-h-48 overflow-y-auto bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                      {isLoadingSuggestions ? (
                        <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> กำลังโหลดรายการที่อนุมัติ...
                        </div>
                      ) : availableApprovedSuggestions.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                          ไม่มีรายการเสนอซื้อสถานะ &quot;อนุมัติจัดซื้อ&quot; ที่รอออกใบสั่งซื้อ
                        </div>
                      ) : (
                        availableApprovedSuggestions.map((s) => {
                          const checked = selectedSuggestionIds.has(s.id);
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                setSelectedSuggestionIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(s.id)) next.delete(s.id);
                                  else next.add(s.id);
                                  return next;
                                });
                              }}
                              className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition cursor-pointer ${
                                checked
                                  ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                              }`}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {s.title}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {s.isbn ? `ISBN: ${s.isbn} · ` : ''}
                                  {s.author ? `ผู้แต่ง: ${s.author} · ` : ''}
                                  ผู้เสนอ: {s.requesterName}
                                  {s.fiscalYear ? ` · ปีงบ ${s.fiscalYear}` : ''}
                                  {s.projectName ? ` · ${s.projectName}` : ''}
                                </div>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                  {s.quantity} เล่ม × ฿{s.estimatedPrice.toLocaleString('th-TH')}
                                </div>
                                <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">
                                  รวม ฿{(s.quantity * s.estimatedPrice).toLocaleString('th-TH')}
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSuggestionPicker(false)}
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        ปิด
                      </button>
                      <button
                        type="button"
                        disabled={selectedSuggestionIds.size === 0}
                        onClick={handleImportSelectedSuggestions}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white cursor-pointer"
                      >
                        นำเข้าใบสั่งซื้อ ({selectedSuggestionIds.size} รายการ)
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {poItems.map((it, idx) => (
                    <div key={it.id} className="grid grid-cols-12 gap-2 items-center bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80">
                      <div className="col-span-4 space-y-0.5">
                        <input
                          type="text"
                          placeholder="ชื่อเรื่องหนังสือ *"
                          value={it.title}
                          onChange={(e) =>
                            setPoItems(prev => prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))
                          }
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md"
                        />
                        {it.linkedSuggestionId && (
                          <div className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 pl-0.5">
                            ดึงจากรายการเสนอซื้อที่อนุมัติ (ผูกเลข PO อัตโนมัติ)
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="ISBN"
                        value={it.isbn}
                        onChange={(e) =>
                          setPoItems(prev => prev.map((r, i) => (i === idx ? { ...r, isbn: e.target.value } : r)))
                        }
                        className="col-span-2 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono"
                      />
                      <input
                        type="number"
                        min={1}
                        placeholder="จำนวน"
                        value={it.quantity}
                        onChange={(e) =>
                          setPoItems(prev =>
                            prev.map((r, i) => (i === idx ? recalcItem({ ...r, quantity: Number(e.target.value) }) : r))
                          )
                        }
                        className="col-span-1 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-right"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="ราคา"
                        value={it.unitPrice}
                        onChange={(e) =>
                          setPoItems(prev =>
                            prev.map((r, i) => (i === idx ? recalcItem({ ...r, unitPrice: Number(e.target.value) }) : r))
                          )
                        }
                        className="col-span-2 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-right"
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="ลด%"
                        value={it.discountPercent}
                        onChange={(e) =>
                          setPoItems(prev =>
                            prev.map((r, i) => (i === idx ? recalcItem({ ...r, discountPercent: Number(e.target.value) }) : r))
                          )
                        }
                        className="col-span-1 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md font-mono text-right"
                      />
                      <div className="col-span-1 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatThb(it.lineTotal)}
                      </div>
                      <div className="col-span-1 text-right">
                        {poItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setPoItems(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    เจ้าหน้าที่จัดซื้อ / ผู้สั่งซื้อ
                  </label>
                  <input
                    type="text"
                    value={poCreatedBy}
                    onChange={(e) => setPoCreatedBy(e.target.value)}
                    placeholder={DEFAULT_PO_PURCHASER}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ผู้อนุมัติสั่งซื้อ
                  </label>
                  <input
                    type="text"
                    value={poApproverName}
                    onChange={(e) => setPoApproverName(e.target.value)}
                    placeholder={DEFAULT_PO_APPROVER}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                {editingPo && (editingPo.status === 'ordered' || editingPo.status === 'received') ? (
                  <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    สถานะปัจจุบัน: {PO_STATUS_LABEL[editingPo.status].text}
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={poApproveImmediately}
                      onChange={(e) => setPoApproveImmediately(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-amber-600 dark:text-amber-400 focus:ring-amber-500"
                    />
                    <span>อนุมัติใบสั่งซื้อทันทีเมื่อบันทึก (ตัดยอดในขั้นตอนดำเนินการสั่งซื้อ/ชำระเงิน)</span>
                  </label>
                )}
                <div className="text-right">
                  <span className="text-slate-500 dark:text-slate-400 mr-2">ยอดรวมสุทธิ:</span>
                  <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                    ฿{formatThb(poItems.reduce((s, i) => s + i.lineTotal, 0))}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setShowPoModal(false); setEditingPo(null); }} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-semibold cursor-pointer">
                  {editingPo ? 'บันทึกการแก้ไข PO' : 'บันทึกใบสั่งซื้อ (PO)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: GOODS RECEIPT (CREATE / EDIT WITH PURCHASE RECEIPT IMAGE UPLOAD & PREVIEW) */}
      {showGrModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingGr ? `แก้ไขรายการตรวจรับ / ใบส่งของ (${editingGr.receiptNo})` : 'ลงรายการตรวจรับทรัพยากร (Goods Receipt)'}
              </h3>
              <button type="button" onClick={() => { setShowGrModal(false); setEditingGr(null); }} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveGr} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">อ้างอิงใบสั่งซื้อ (PO) *</label>
                <select
                  value={grPoId}
                  onChange={(e) => {
                    setGrPoId(e.target.value);
                    const p = procurement.purchaseOrders.find(x => x.id === e.target.value);
                    if (p) setGrQty(p.items.reduce((s, i) => s + i.quantity, 0));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                >
                  {procurement.purchaseOrders
                    .filter(p => p.status === 'ordered' || p.status === 'received')
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.poNumber} · {p.vendorName} (฿{formatThb(p.netTotal)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่ใบส่งของ *</label>
                  <input
                    type="text"
                    required
                    value={grDeliveryNoteNo}
                    onChange={(e) => setGrDeliveryNoteNo(e.target.value)}
                    placeholder="เช่น DN-691121"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่ตรวจรับ</label>
                  <input
                    type="date"
                    value={grDate}
                    onChange={(e) => setGrDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนเล่มที่ได้รับ</label>
                  <input
                    type="number"
                    min={1}
                    value={grQty}
                    onChange={(e) => setGrQty(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">สภาพทรัพยากร</label>
                  <select
                    value={grCondition}
                    onChange={(e) => setGrCondition(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  >
                    {masterSettings.receiptConditions.map(cond => (
                      <option key={cond.id || cond.code} value={cond.code}>
                        {cond.label}
                      </option>
                    ))}
                    {!masterSettings.receiptConditions.some(c => c.code === grCondition) && grCondition && (
                      <option value={grCondition}>{grCondition}</option>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">สรุปรายการตรวจรับ</label>
                <textarea
                  rows={2}
                  value={grSummary}
                  onChange={(e) => setGrSummary(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">แนบภาพ / ไฟล์ PDF ใบเสร็จสินค้าที่สั่งซื้อ (บีบอัด WebP ≤ 100 KB อัตโนมัติ)</label>
                <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                  {isCompressingProof ? <Loader2 className="w-4 h-4 animate-spin text-indigo-600" /> : <Upload className="w-4 h-4" />}
                  <span>
                    {isCompressingProof
                      ? 'กำลังบีบอัดรูปภาพ...'
                      : grReceiptFile?.fileName || 'เลือกไฟล์ใบเสร็จสินค้า (ย่อ WebP ≤ 100 KB / PDF)'}
                  </span>
                  <input
                    type="file"
                    accept={PROOF_FILE_INPUT_ACCEPT}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) validateAndReadFile(file, 'receipt', setGrReceiptFile);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {grReceiptFile && renderInlineFilePreview(grReceiptFile)}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setShowGrModal(false); setEditingGr(null); }} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isUploadingProof || isCompressingProof}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {isUploadingProof && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isUploadingProof ? 'กำลังอัปโหลด...' : editingGr ? 'บันทึกการแก้ไขใบตรวจรับ' : 'บันทึกใบตรวจรับ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VENDOR INVOICE */}
      {showInvModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingInv ? `แก้ไขใบแจ้งหนี้ผู้ขาย (${editingInv.invoiceNo})` : 'ลงรายการใบแจ้งหนี้จากผู้ขาย (Vendor Invoice)'}
              </h3>
              <button type="button" onClick={() => { setShowInvModal(false); setEditingInv(null); }} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveInv} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">อ้างอิงใบสั่งซื้อ (PO) *</label>
                <select
                  value={invPoId}
                  onChange={(e) => {
                    setInvPoId(e.target.value);
                    const p = procurement.purchaseOrders.find(x => x.id === e.target.value);
                    if (p) setInvAmountBeforeVat(p.netTotal);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                >
                  {procurement.purchaseOrders
                    .filter(p => p.status === 'ordered' || p.status === 'received')
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.poNumber} · {p.vendorName} (฿{formatThb(p.netTotal)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่ Invoice ผู้ขาย *</label>
                  <input
                    type="text"
                    required
                    value={invNo}
                    onChange={(e) => setInvNo(e.target.value)}
                    placeholder="เช่น INV-69-0981"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">อ้างอิงเลขที่ใบส่งของ</label>
                  <input
                    type="text"
                    value={invDeliveryNote}
                    onChange={(e) => setInvDeliveryNote(e.target.value)}
                    placeholder="DN-..."
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่ใบแจ้งหนี้</label>
                  <input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันครบกำหนดชำระ</label>
                  <input type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">จำนวนเงินก่อน VAT (฿)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={invAmountBeforeVat}
                    onChange={(e) => setInvAmountBeforeVat(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">ภาษีมูลค่าเพิ่ม VAT (฿)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={invVatAmount}
                    onChange={(e) => setInvVatAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-right"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setShowInvModal(false); setEditingInv(null); }} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-semibold cursor-pointer">
                  {editingInv ? 'บันทึกการแก้ไข Invoice' : 'บันทึก Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PAYMENT VOUCHER (WITH INLINE SLIP PREVIEW BEFORE SAVE) */}
      {showPvModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingPv ? `แก้ไขหลักฐานการจ่ายเงิน (${editingPv.voucherNo})` : 'ลงรายการหลักฐานการจ่ายเงิน (Payment Voucher)'}
              </h3>
              <button type="button" onClick={() => { setShowPvModal(false); setEditingPv(null); }} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePv} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {editingPv ? 'ใบแจ้งหนี้ที่ชำระ' : 'เลือกใบแจ้งหนี้ที่รอชำระ *'}
                </label>
                {editingPv ? (
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-lg font-mono text-slate-800 dark:text-slate-100">
                    {editingPv.invoiceNo} · {editingPv.vendorName} (฿{formatThb(editingPv.amount)})
                  </div>
                ) : (
                  <select
                    value={pvInvoiceId}
                    onChange={(e) => setPvInvoiceId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg"
                  >
                    {procurement.vendorInvoices.filter(i => i.status === 'unpaid').length === 0 ? (
                      <option value="">ไม่มีใบแจ้งหนี้ค้างชำระ</option>
                    ) : (
                      procurement.vendorInvoices
                        .filter(i => i.status === 'unpaid')
                        .map(i => (
                          <option key={i.id} value={i.id}>
                            {i.invoiceNo} · {i.vendorName} (฿{formatThb(i.netAmount)})
                          </option>
                        ))
                    )}
                  </select>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วันที่จ่ายเงิน</label>
                  <input type="date" value={pvDate} onChange={(e) => setPvDate(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">วิธีชำระเงิน</label>
                  <select value={pvMethod} onChange={(e) => setPvMethod(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg">
                    {masterSettings.paymentMethods.map(m => (
                      <option key={m.id || m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                    {!masterSettings.paymentMethods.some(m => m.code === pvMethod) && pvMethod && (
                      <option value={pvMethod}>{pvMethod}</option>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">เลขที่อ้างอิงสลิป / เลขที่เช็ค *</label>
                <input
                  type="text"
                  required
                  value={pvRefNo}
                  onChange={(e) => setPvRefNo(e.target.value)}
                  placeholder="เช่น KTB-TR-20261121-0092"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">แนบสลิปโอน / หลักฐานการจ่าย (บีบอัด WebP ≤ 100 KB อัตโนมัติ หรือ PDF)</label>
                <label className="flex items-center justify-center gap-2 p-3 border border-dashed border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-medium">
                  {isCompressingProof ? <Loader2 className="w-4 h-4 animate-spin text-indigo-600" /> : <Upload className="w-4 h-4" />}
                  <span>
                    {isCompressingProof
                      ? 'กำลังบีบอัดสลิป...'
                      : pvSlipFile?.fileName || 'เลือกไฟล์สลิปหลักฐานการจ่ายเงิน (ย่อ WebP ≤ 100 KB / PDF)'}
                  </span>
                  <input
                    type="file"
                    accept={PROOF_FILE_INPUT_ACCEPT}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) validateAndReadFile(file, 'slip', setPvSlipFile);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {pvSlipFile && renderInlineFilePreview(pvSlipFile)}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setShowPvModal(false); setEditingPv(null); }} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg font-semibold cursor-pointer">
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={(!editingPv && !pvInvoiceId) || isUploadingProof || isCompressingProof}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {isUploadingProof && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {isUploadingProof ? 'กำลังอัปโหลด...' : editingPv ? 'บันทึกการแก้ไขหลักฐาน' : 'บันทึกหลักฐาน & ตัดจ่ายงบ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PRINTABLE PO (LIVE A4 PREVIEW WITHOUT BACKGROUND FILLS) */}
      {printingPo && (() => {
        const docCfg = getLibraryDocumentSettings();
        const poHtml = buildPurchaseOrderPrintHtml(printingPo);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-4xl w-full h-[90vh] flex flex-col shadow-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/60 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      ใบสั่งซื้อ (Purchase Order): {printingPo.poNumber}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {printingPo.vendorHeaderName || docCfg.institutionName} · ยอดสุทธิ ฿{formatThb(printingPo.netTotal)} · ฟอนต์ระบบ: {docCfg.pdfFontFamily} {docCfg.pdfFontSize} pt
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const targetPo = printingPo;
                      setPrintingPo(null);
                      handleOpenPoModal(targetPo);
                    }}
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" /> แก้ไขหัวกระดาษ / ข้อมูล PO
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerProcurementIframePrint(poHtml, 'iab-po-print-frame')}
                    className="px-4 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4" /> สั่งพิมพ์ / บันทึก PDF (A4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintingPo(null)}
                    className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-4 overflow-hidden">
                <iframe
                  title={`Purchase Order ${printingPo.poNumber}`}
                  srcDoc={poHtml}
                  className="w-full h-full bg-white rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-sm"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: VIEW & RETROACTIVE PRINT PURCHASE RECEIPT IMAGE + ORDER DETAILS (WITH 60S SIGNED URLS) */}
      {viewingPurchaseReceiptPo && (() => {
        const po = viewingPurchaseReceiptPo;
        const docCfg = getLibraryDocumentSettings();
        const contactLine = buildLibraryContactLine(docCfg, { includeEnglishName: true });
        const receiptMeta = getReceiptMetaForPo(po);
        const gr = procurement.goodsReceipts.find(g => g.poId === po.id);
        const inv = procurement.vendorInvoices.find(i => i.poId === po.id);
        const pv = procurement.paymentVouchers.find(v => v.poId === po.id);
        const slipRef = pv?.proofStoragePath || pv?.proofDataUrl || '';
        const isPdf = isPdfProofFile(receiptMeta);
        const isSlipPdf = slipRef
          ? isPdfProofFile({
              fileName: pv?.proofFileName,
              mimeType: pv?.proofMimeType,
              dataUrl: slipRef
            })
          : false;

        const handleDownloadProtectedFile = async (refVal: string, fileName: string) => {
          try {
            const access = await fetchSignedProofUrl(refVal, currentOperator, 60);
            const a = document.createElement('a');
            a.href = access.url;
            a.download = fileName;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
          } catch (err: any) {
            onNotify(err?.message || 'ไม่สามารถสร้างลิงก์ดาวน์โหลดชั่วคราวได้');
          }
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 print:bg-white print:static print:p-0 flex items-center justify-center p-4">
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full p-7 space-y-5 shadow-2xl print:shadow-none print:max-w-none max-h-[92vh] overflow-y-auto print:overflow-visible"
              style={{ fontFamily: resolvePdfFontStack(docCfg.pdfFontFamily) }}
            >
              <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-700/80 pb-4 gap-4">
                <div className="flex items-start gap-3">
                  {docCfg.headerLogoUrl && (
                    <img src={docCfg.headerLogoUrl} alt="Logo" className="w-12 h-12 object-contain shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase">หลักฐานใบเสร็จสินค้าที่สั่งซื้อ (พิมพ์ย้อนหลังได้)</div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {po.poNumber} · {po.vendorName}
                    </h3>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-0.5">
                      {docCfg.institutionName} · {docCfg.libraryDisplayLine} · ปีงบประมาณ พ.ศ. {po.fiscalYear}
                    </p>
                    {docCfg.address && <p className="text-[11px] text-slate-500 dark:text-slate-400">{docCfg.address}</p>}
                    {contactLine && <p className="text-[11px] text-slate-500 dark:text-slate-400">{contactLine}</p>}
                  </div>
                </div>
                <button type="button" onClick={() => setViewingPurchaseReceiptPo(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 print:hidden cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left: Attached Receipt File (Image or PDF via 60s Signed URL) */}
                <div className="lg:col-span-6 space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    ใบเสร็จสินค้าที่แนบ ({receiptMeta?.fileName || 'ไม่มีไฟล์แนบ'})
                  </div>
                  <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 print:bg-white p-3 flex items-center justify-center min-h-[280px]">
                    {receiptMeta ? (
                      <SignedProofViewer
                        pathOrUrl={receiptMeta.dataUrl}
                        fileName={receiptMeta.fileName}
                        mimeType={receiptMeta.mimeType}
                        operatorName={currentOperator}
                        alt={receiptMeta.fileName}
                        imageClassName="max-h-[460px] w-auto object-contain rounded-lg"
                        pdfClassName="w-full h-[460px] rounded-lg bg-white dark:bg-slate-900"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">ยังไม่มีใบเสร็จสินค้าที่แนบ</span>
                    )}
                  </div>
                </div>

                {/* Right: Order & Receipt Metadata + Payment Slip Preview via 60s Signed URL */}
                <div className="lg:col-span-6 space-y-4 text-xs">
                  <div className="bg-white dark:bg-slate-900 print:bg-white rounded-xl border border-slate-200 dark:border-slate-700/80 p-4 space-y-2">
                    <div className="font-bold text-slate-900 dark:text-slate-100">ข้อมูลการสั่งซื้อและการตรวจรับ</div>
                    <div className="grid grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
                      <div>วันที่สั่งซื้อ: <strong className="font-mono text-slate-900 dark:text-slate-100">{po.orderDate}</strong></div>
                      <div>หมวดงบ: <strong className="text-slate-900 dark:text-slate-100">{po.fundName}</strong></div>
                      <div>ใบตรวจรับ: <strong className="font-mono text-slate-900 dark:text-slate-100">{gr?.receiptNo || '-'}</strong></div>
                      <div>ใบส่งของ: <strong className="font-mono text-slate-900 dark:text-slate-100">{gr?.deliveryNoteNo || '-'}</strong></div>
                      <div>Invoice: <strong className="font-mono text-slate-900 dark:text-slate-100">{inv?.invoiceNo || '-'}</strong></div>
                      <div>สำคัญจ่าย: <strong className="font-mono text-slate-900 dark:text-slate-100">{pv?.voucherNo || '-'}</strong></div>
                      <div>วันที่ชำระเงิน: <strong className="font-mono text-slate-900 dark:text-slate-100">{pv?.paymentDate || '-'}</strong></div>
                      <div>ยอดสุทธิ: <strong className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">฿{formatThb(po.netTotal)}</strong></div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                        ตัวอย่างสลิป / หลักฐานการจ่ายเงิน ({pv?.proofFileName || (slipRef ? pv?.voucherNo : 'ไม่มีไฟล์แนบ')})
                      </div>
                      {slipRef && (
                        <button
                          type="button"
                          onClick={() => handleDownloadProtectedFile(slipRef, pv?.proofFileName || `${pv?.voucherNo || 'slip'}`)}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap print:hidden cursor-pointer"
                        >
                          ดาวน์โหลดสลิป
                        </button>
                      )}
                    </div>
                    <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-900 print:bg-white p-3 flex items-center justify-center min-h-[260px]">
                      {slipRef ? (
                        <SignedProofViewer
                          pathOrUrl={slipRef}
                          fileName={pv?.proofFileName || pv?.voucherNo}
                          mimeType={pv?.proofMimeType}
                          operatorName={currentOperator}
                          alt={pv?.proofFileName || 'Payment slip preview'}
                          imageClassName="max-h-[340px] w-auto object-contain rounded-lg"
                          pdfClassName="w-full h-[340px] rounded-lg bg-white dark:bg-slate-900"
                        />
                      ) : (
                        <span className="text-xs text-slate-400">ยังไม่มีสลิป / หลักฐานการจ่ายเงินที่แนบ</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80 print:hidden">
                {receiptMeta && (
                  <button
                    type="button"
                    onClick={() => handleDownloadProtectedFile(receiptMeta.dataUrl, receiptMeta.fileName)}
                    className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileDown className="w-4 h-4" /> {isPdf ? 'ดาวน์โหลดไฟล์ PDF' : 'ดาวน์โหลดไฟล์ภาพ'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewingPurchaseReceiptPo(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  ปิด
                </button>
                {receiptMeta && isPdf && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerPdfBlobPrint(
                        receiptMeta.dataUrl,
                        'iab-purchase-receipt-pdf-print-frame',
                        currentOperator
                      )
                    }
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" /> พิมพ์ไฟล์ PDF ต้นฉบับ
                  </button>
                )}
                <button
                  type="button"
                  disabled={isPrintingReceipt}
                  onClick={async () => {
                    setIsPrintingReceipt(true);
                    try {
                      const [resolvedReceiptDataUrl, resolvedSlipDataUrl] = await Promise.all([
                        receiptMeta
                          ? resolveProofForPrint(receiptMeta.dataUrl, currentOperator)
                          : Promise.resolve(''),
                        slipRef && !isSlipPdf
                          ? resolveProofForPrint(slipRef, currentOperator)
                          : Promise.resolve(slipRef),
                      ]);
                      triggerProcurementIframePrint(
                        buildPurchaseReceiptEvidencePrintHtml({
                          po,
                          receiptFile: receiptMeta
                            ? { ...receiptMeta, dataUrl: resolvedReceiptDataUrl }
                            : null,
                          goodsReceipt: gr,
                          vendorInvoice: inv,
                          paymentVoucher: pv
                            ? { ...pv, proofDataUrl: resolvedSlipDataUrl }
                            : undefined,
                        }),
                        'iab-purchase-receipt-evidence-print-frame'
                      );
                    } catch (err: any) {
                      onNotify(err?.message || 'ไม่สามารถโหลดหลักฐานเพื่อสั่งพิมพ์ได้');
                    } finally {
                      setIsPrintingReceipt(false);
                    }
                  }}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-50 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isPrintingReceipt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                  {isPdf ? 'พิมพ์ใบสรุปหลักฐาน (A4)' : 'สั่งพิมพ์ใบเสร็จย้อนหลัง (A4)'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: PREVIEW PAYMENT SLIP WITH 60-SECOND SIGNED URL (IMAGES, WEBP & PDF) */}
      {previewProof && (previewProof.proofStoragePath || previewProof.proofDataUrl) && (() => {
        const slipRef = previewProof.proofStoragePath || previewProof.proofDataUrl || '';
        const isPdf = isPdfProofFile({
          fileName: previewProof.proofFileName,
          mimeType: previewProof.proofMimeType,
          dataUrl: slipRef
        });
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 print:bg-white print:static print:p-0 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl print:shadow-none print:max-w-none">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ตัวอย่างสลิป / หลักฐานการจ่ายเงิน: {previewProof.voucherNo}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {previewProof.vendorName} · ยอดชำระ ฿{formatThb(previewProof.amount)} · {previewProof.proofFileName}
                  </p>
                </div>
                <button type="button" onClick={() => setPreviewProof(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 print:hidden cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="max-h-[70vh] overflow-auto bg-white dark:bg-slate-900 print:bg-white print:max-h-none print:overflow-visible rounded-xl p-3 flex items-center justify-center border border-slate-200 dark:border-slate-700/80">
                <SignedProofViewer
                  pathOrUrl={slipRef}
                  fileName={previewProof.proofFileName || previewProof.voucherNo}
                  mimeType={previewProof.proofMimeType}
                  operatorName={currentOperator}
                  alt={previewProof.proofFileName || 'Payment slip preview'}
                  imageClassName="max-h-[58vh] object-contain rounded-lg"
                  pdfClassName="w-full h-[58vh] rounded-lg bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/80 print:hidden">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const access = await fetchSignedProofUrl(slipRef, currentOperator, 60);
                      const a = document.createElement('a');
                      a.href = access.url;
                      a.download = previewProof.proofFileName || `${previewProof.voucherNo}`;
                      a.target = '_blank';
                      a.rel = 'noopener noreferrer';
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                    } catch (err: any) {
                      onNotify(err?.message || 'ไม่สามารถดาวน์โหลดสลิปได้');
                    }
                  }}
                  className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown className="w-4 h-4" /> ดาวน์โหลดสลิป
                </button>
                <button
                  type="button"
                  onClick={() =>
                    isPdf && slipRef
                      ? triggerPdfBlobPrint(slipRef, 'iab-payment-slip-pdf-print-frame', currentOperator)
                      : window.print()
                  }
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" /> พิมพ์หลักฐาน
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: DELETE CONFIRMATION (PO / GR / INVOICE / PV) */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 max-w-md w-full shadow-xl p-6 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{deleteConfirmTarget.title}</h3>
                <p className="text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{deleteConfirmTarget.detail}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  if (deleteConfirmTarget.kind === 'po') {
                    onDeletePurchaseOrder(deleteConfirmTarget.id);
                  } else if (deleteConfirmTarget.kind === 'gr') {
                    onDeleteGoodsReceipt(deleteConfirmTarget.id);
                  } else if (deleteConfirmTarget.kind === 'inv') {
                    onDeleteVendorInvoice(deleteConfirmTarget.id);
                  } else if (deleteConfirmTarget.kind === 'pv') {
                    onDeletePaymentVoucher(deleteConfirmTarget.id);
                  } else if (deleteConfirmTarget.kind === 'sr') {
                    onDeleteSubstituteReceipt(deleteConfirmTarget.id);
                  }
                  setDeleteConfirmTarget(null);
                }}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-semibold cursor-pointer"
              >
                ยืนยันการลบ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: 1-STEP QUICK RECEIVE & PAY */}
      <QuickReceivePayModal
        po={quickReceivePayPo}
        existingGr={quickReceivePayPo ? procurement.goodsReceipts.find(g => g.poId === quickReceivePayPo.id) : undefined}
        existingInv={quickReceivePayPo ? procurement.vendorInvoices.find(i => i.poId === quickReceivePayPo.id) : undefined}
        existingPv={quickReceivePayPo ? procurement.paymentVouchers.find(v => v.poId === quickReceivePayPo.id) : undefined}
        existingGrNumbers={procurement.goodsReceipts.map(g => g.receiptNo)}
        existingPvNumbers={procurement.paymentVouchers.map(v => v.voucherNo)}
        existingSrNumbers={substituteReceipts.map(s => s.receiptNo)}
        masterSettings={masterSettings}
        currentOperator={currentOperator}
        onClose={() => setQuickReceivePayPo(null)}
        onNotify={onNotify}
        onComplete={(payload, createdSr) => {
          onCompletePoReceiveAndPay(payload);
          setQuickReceivePayPo(null);
          if (createdSr) {
            setPreviewSubstituteReceipt(createdSr);
            onNotify(`อนุมัติ/ตัดยอด และสร้างบิลเงินสด / ใบเสร็จรับเงิน ${createdSr.receiptNo} เรียบร้อยแล้ว`);
          } else if (payload.paymentVoucher) {
            onNotify(`บันทึกอนุมัติ/ตัดยอด (${payload.paymentVoucher.voucherNo}) ครบถ้วนเรียบร้อยแล้ว`);
          } else {
            onNotify('บันทึกการตรวจรับทรัพยากรเรียบร้อยแล้ว');
          }
        }}
      />

      {/* MODAL: CREATE / EDIT SUBSTITUTE RECEIPT */}
      <SubstituteReceiptEditorModal
        open={showSubstituteEditor}
        fiscalYear={procurement.activeFiscalYear}
        currentOperator={currentOperator}
        existingReceipts={substituteReceipts}
        purchaseOrders={procurement.purchaseOrders}
        masterSettings={masterSettings}
        editingReceipt={editingSubstituteReceipt}
        preselectedPo={preselectedSubPo}
        onClose={() => {
          setShowSubstituteEditor(false);
          setEditingSubstituteReceipt(null);
          setPreselectedSubPo(null);
        }}
        onSave={(receipt, openPreviewAfterSave) => {
          onSaveSubstituteReceipt(receipt);
          setShowSubstituteEditor(false);
          setEditingSubstituteReceipt(null);
          setPreselectedSubPo(null);
          onNotify(`บันทึกบิลเงินสด / ใบเสร็จรับเงิน ${receipt.receiptNo} เรียบร้อยแล้ว`);
          if (openPreviewAfterSave) {
            setPreviewSubstituteReceipt(receipt);
          }
        }}
      />

      {/* MODAL: LIVE A4 PREVIEW & PRINT SUBSTITUTE RECEIPT */}
      <SubstituteReceiptPreviewModal
        receipt={previewSubstituteReceipt}
        onClose={() => setPreviewSubstituteReceipt(null)}
        onEdit={(receipt) => {
          setPreviewSubstituteReceipt(null);
          openSubstituteEditor({ receipt });
        }}
      />
    </>
  );
};

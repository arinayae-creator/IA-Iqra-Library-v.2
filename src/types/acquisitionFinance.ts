import { loadPortalConfigFromDb, savePortalConfigToDb } from './systemAdminPortal';
import { SCHOOL_PLAN_PROJECTS_2569_2571 } from '../data/schoolPlanData';

export const DEFAULT_LIBRARY_PROJECT_NAME = 'โครงการส่งเสริมการอ่านห้องสมุดมีชีวิต';

export const LEGACY_BUDGET_CATEGORIES = [
  'จัดซื้อหนังสือใหม่',
  'วารสารและสิ่งพิมพ์ต่อเนื่อง',
  'สื่อดิจิทัลและฐานข้อมูล',
  'ซ่อมแซมและดำเนินงาน'
] as const;

export const SCHOOL_PLAN_PROJECT_NAMES_2569_2571: string[] = (() => {
  const seen = new Set<string>();
  const ordered: string[] = [DEFAULT_LIBRARY_PROJECT_NAME];
  seen.add(DEFAULT_LIBRARY_PROJECT_NAME);
  for (const item of SCHOOL_PLAN_PROJECTS_2569_2571) {
    const clean = item.name.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  }
  return ordered;
})();

export function normalizeFundProjectCategory(category?: string): string {
  const trimmed = (category || '').trim();
  if (!trimmed || (LEGACY_BUDGET_CATEGORIES as readonly string[]).includes(trimmed)) {
    return DEFAULT_LIBRARY_PROJECT_NAME;
  }
  return trimmed;
}

export function normalizeProjectCategoryList(list?: string[]): string[] {
  if (!Array.isArray(list) || list.length === 0) {
    return [...SCHOOL_PLAN_PROJECT_NAMES_2569_2571];
  }
  const cleaned = list.map(s => String(s || '').trim()).filter(Boolean);
  const hasAnyPlanProject = cleaned.some(
    c => c.startsWith('โครงการ') || SCHOOL_PLAN_PROJECT_NAMES_2569_2571.includes(c)
  );
  if (!hasAnyPlanProject) {
    return [...SCHOOL_PLAN_PROJECT_NAMES_2569_2571];
  }
  const merged: string[] = [];
  const seen = new Set<string>();
  if (!cleaned.includes(DEFAULT_LIBRARY_PROJECT_NAME)) {
    merged.push(DEFAULT_LIBRARY_PROJECT_NAME);
    seen.add(DEFAULT_LIBRARY_PROJECT_NAME);
  }
  for (const item of cleaned) {
    if ((LEGACY_BUDGET_CATEGORIES as readonly string[]).includes(item)) continue;
    if (!seen.has(item)) {
      seen.add(item);
      merged.push(item);
    }
  }
  return merged.length > 0 ? merged : [...SCHOOL_PLAN_PROJECT_NAMES_2569_2571];
}

export type PurchaseOrderStatus = 'draft' | 'pending_approval' | 'approved' | 'ordered' | 'received' | 'cancelled';

export interface FiscalFundBudget {
  id: string;
  fiscalYear: string;
  code: string;
  name: string;
  category: string;
  allocatedAmount: number;
  committedAmount: number;
  spentAmount: number;
  notes?: string;
}

export interface PurchaseOrderItem {
  id: string;
  title: string;
  author: string;
  isbn: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  fiscalYear: string;
  vendorName: string;
  vendorContact: string;
  fundId: string;
  fundName: string;
  orderDate: string;
  expectedDate: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  subtotal: number;
  discountTotal: number;
  netTotal: number;
  notes?: string;
  createdBy: string;
  approvedBy?: string;
  approvedAt?: string;
  receiptImageName?: string;
  receiptImageMimeType?: string;
  receiptImageDataUrl?: string;
  receiptStoragePath?: string;
  receiptFileSizeBytes?: number;
  vendorLogoDataUrl?: string;
  vendorHeaderName?: string;
  vendorHeaderAddress?: string;
  vendorHeaderContact?: string;
  substituteReceiptId?: string;
  substituteReceiptNo?: string;
}

export interface GoodsReceipt {
  id: string;
  receiptNo: string;
  poId: string;
  poNumber: string;
  deliveryNoteNo: string;
  vendorName: string;
  receivedDate: string;
  receivedBy: string;
  totalQtyReceived: number;
  condition: string;
  itemsSummary: string;
  notes?: string;
  receiptImageName?: string;
  receiptImageMimeType?: string;
  receiptImageDataUrl?: string;
  receiptStoragePath?: string;
  receiptFileSizeBytes?: number;
}

export interface VendorInvoice {
  id: string;
  invoiceNo: string;
  poId: string;
  poNumber: string;
  deliveryNoteNo: string;
  vendorName: string;
  invoiceDate: string;
  dueDate: string;
  amountBeforeVat: number;
  vatAmount: number;
  netAmount: number;
  status: 'unpaid' | 'paid';
  notes?: string;
}

export interface PaymentVoucher {
  id: string;
  voucherNo: string;
  invoiceId: string;
  invoiceNo: string;
  poId: string;
  poNumber: string;
  vendorName: string;
  paymentDate: string;
  method: string;
  referenceNo: string;
  amount: number;
  paidBy: string;
  proofFileName?: string;
  proofMimeType?: string;
  proofDataUrl?: string;
  proofStoragePath?: string;
  proofFileSizeBytes?: number;
  substituteReceiptId?: string;
  substituteReceiptNo?: string;
  notes?: string;
}

export interface SubstituteReceiptItem {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

export interface SubstituteReceipt {
  id: string;
  receiptNo: string;
  fiscalYear: string;
  poId?: string;
  poNumber?: string;
  paymentVoucherId?: string;
  paymentVoucherNo?: string;
  receiptDate: string;
  vendorLogoDataUrl?: string;
  vendorHeaderName?: string;
  vendorHeaderAddress?: string;
  vendorHeaderContact?: string;
  payeeName: string;
  payeeIdCard: string;
  payeeAddress: string;
  payeePhone?: string;
  paymentMethod: string;
  paymentMethodLabel?: string;
  items: SubstituteReceiptItem[];
  totalAmount: number;
  reason: string;
  payerName: string;
  approverName?: string;
  notes?: string;
  createdAt: string;
}

export interface AcquisitionProcurementState {
  activeFiscalYear: string;
  annualBudgetCaps?: Record<string, number>;
  projectAnnualBudgetCaps?: Record<string, Record<string, number>>;
  funds: FiscalFundBudget[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  vendorInvoices: VendorInvoice[];
  paymentVouchers: PaymentVoucher[];
  substituteReceipts?: SubstituteReceipt[];
}

export function getProjectAnnualBudgetCap(
  state: Pick<AcquisitionProcurementState, 'annualBudgetCaps' | 'projectAnnualBudgetCaps' | 'funds'>,
  fiscalYear: string,
  projectName: string
): number {
  const cleanProject = normalizeFundProjectCategory(projectName);
  const direct = state.projectAnnualBudgetCaps?.[fiscalYear]?.[cleanProject];
  if (typeof direct === 'number' && Number.isFinite(direct)) {
    return direct;
  }
  if (
    cleanProject === DEFAULT_LIBRARY_PROJECT_NAME &&
    typeof state.annualBudgetCaps?.[fiscalYear] === 'number' &&
    Number.isFinite(state.annualBudgetCaps[fiscalYear])
  ) {
    return state.annualBudgetCaps[fiscalYear];
  }
  const projectFunds = (state.funds || []).filter(
    f => f.fiscalYear === fiscalYear && normalizeFundProjectCategory(f.category) === cleanProject
  );
  return projectFunds.reduce((sum, f) => sum + Number(f.allocatedAmount || 0), 0);
}

export function getTotalAnnualBudgetCapForYear(
  state: Pick<AcquisitionProcurementState, 'annualBudgetCaps' | 'projectAnnualBudgetCaps' | 'funds'>,
  fiscalYear: string
): number {
  const projectSet = new Set<string>();
  const yearCaps = state.projectAnnualBudgetCaps?.[fiscalYear];
  if (yearCaps) {
    Object.keys(yearCaps).forEach(p => {
      if (p.trim()) projectSet.add(p.trim());
    });
  }
  for (const f of state.funds || []) {
    if (f.fiscalYear === fiscalYear) {
      projectSet.add(normalizeFundProjectCategory(f.category));
    }
  }
  if (
    typeof state.annualBudgetCaps?.[fiscalYear] === 'number' &&
    Number.isFinite(state.annualBudgetCaps[fiscalYear]) &&
    !projectSet.has(DEFAULT_LIBRARY_PROJECT_NAME)
  ) {
    projectSet.add(DEFAULT_LIBRARY_PROJECT_NAME);
  }
  if (projectSet.size === 0) {
    return Number(state.annualBudgetCaps?.[fiscalYear] ?? 0);
  }
  let total = 0;
  projectSet.forEach(proj => {
    total += getProjectAnnualBudgetCap(state, fiscalYear, proj);
  });
  return Number(total.toFixed(2));
}

export type CashFlowType = 'income' | 'expense';
export type PaymentChannel = 'cash' | 'transfer' | 'qr' | 'cheque';

export interface CashFlowEntry {
  id: string;
  type: CashFlowType;
  date: string; // YYYY-MM-DD
  documentDate?: string; // วันที่เอกสาร YYYY-MM-DD
  documentNo?: string; // เลขที่เอกสาร / ใบสำคัญ
  category: string;
  itemType?: string; // ประเภทรายการ (ดึงจากตั้งค่าประเภทค่าใช้จ่าย)
  title: string;
  referenceNo: string;
  paymentMethod: PaymentChannel;
  paymentMethodLabel?: string;
  amount: number;
  fundId?: string;
  linkedReceiptId?: string;
  linkedPoId?: string;
  linkedMemberAccountKey?: string;
  memberMbrid?: number;
  memberBarcode?: string;
  memberName?: string;
  memberDepartment?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentDataUrl?: string;
  recordedBy: string;
  notes?: string;
  isVoided?: boolean;
}

export interface DailyCashClosing {
  id: string;
  closingDate: string; // YYYY-MM-DD
  openingFloat: number;
  expectedCashIncome: number;
  expectedCashExpense?: number;
  expectedTransferIncome: number;
  expectedTransferExpense?: number;
  expectedNetTransfer?: number;
  expectedExpense: number;
  countedDrawerCash: number;
  countedBankTransfer: number;
  cashVariance?: number;
  transferVariance?: number;
  variance: number;
  receiptCount: number;
  closedBy: string;
  closedAt: string;
  notes?: string;
}

export interface FineSummaryRecord {
  mbrid: number;
  transid: number;
  barcode_nmbr: string;
  member_name: string;
  department: string;
  amount: number;
  create_dt: string;
  description: string;
  category?: string;
}

export interface FineSummaryArchiveDoc {
  id: string;
  docNo: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  categoryFilter?: string;
  createdAt: string; // ISO
  createdBy: string;
  totalAmount: number;
  recordCount: number;
  notes?: string;
  records: FineSummaryRecord[];
}

export interface CashFlowBudgetState {
  entries: CashFlowEntry[];
  closings: DailyCashClosing[];
  fineSummaryArchives?: FineSummaryArchiveDoc[];
}

export type BudgetDocumentCategory =
  | 'budget_doc'
  | 'approval_letter'
  | 'receipt_voucher'
  | 'official_receipt'
  | 'procurement_doc'
  | 'project_report';

export interface BudgetDocumentItem {
  id: string;
  fiscalYear: string;
  category: BudgetDocumentCategory;
  documentNo: string;
  documentDate: string; // YYYY-MM-DD
  title: string;
  department?: string;
  referenceNo?: string;
  amount?: number;
  notes?: string;
  fileName?: string;
  fileMimeType?: string;
  fileDataUrl?: string;
  fileSize?: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface BudgetDocumentsState {
  documents: BudgetDocumentItem[];
}

export const BUDGET_DOCUMENT_CATEGORIES: Array<{
  id: BudgetDocumentCategory;
  label: string;
  shortLabel: string;
  prefix: string;
}> = [
  { id: 'budget_doc', label: 'เอกสารงบประมาณ', shortLabel: 'เอกสารงบประมาณ', prefix: 'BGT-DOC' },
  { id: 'approval_letter', label: 'หนังสือขออนุมัติ', shortLabel: 'หนังสือขออนุมัติ', prefix: 'APR' },
  { id: 'receipt_voucher', label: 'ใบสำคัญรับเงิน', shortLabel: 'ใบสำคัญรับเงิน', prefix: 'RV' },
  { id: 'official_receipt', label: 'ใบเสร็จรับเงิน', shortLabel: 'ใบเสร็จรับเงิน', prefix: 'RCP-DOC' },
  { id: 'procurement_doc', label: 'เอกสารจัดซื้อ/จัดหา', shortLabel: 'เอกสารจัดซื้อ/จัดหา', prefix: 'PRC' },
  { id: 'project_report', label: 'รายงานโครงการ', shortLabel: 'รายงานโครงการ', prefix: 'PRJ' }
];

export const DEFAULT_BUDGET_DOCUMENTS_STATE: BudgetDocumentsState = {
  documents: []
};

export function mapPaymentMethodCodeToChannel(code?: string, label?: string): PaymentChannel {
  const c = String(code || '').toLowerCase().trim();
  const l = String(label || '').toLowerCase().trim();
  if (c === 'transfer' || c === 'bank_transfer' || l.includes('โอน') || l.includes('ธนาคาร')) return 'transfer';
  if (c === 'qr' || c === 'e_payment' || l.includes('qr') || l.includes('พร้อมเพย์') || l.includes('e-payment')) return 'qr';
  if (c === 'cheque' || l.includes('เช็ค')) return 'cheque';
  return 'cash';
}

export type BillingReasonType =
  | 'overdue_fine'
  | 'damaged_lost'
  | 'membership_fee'
  | 'printing_service'
  | 'other';

export interface BillingNoticeBookItem {
  bookId?: string;
  barcode: string;
  coverImage?: string;
  title: string;
  author?: string;
  isbn?: string;
  publisher?: string;
  publicationYear?: string;
  price: number;
  dueDate?: string;
  overdueDays?: number;
  overdueFine?: number;
}

export interface BillingNoticeInvoice {
  id: string;
  noticeNo: string;
  memberBarcode: string;
  memberName: string;
  memberClass?: string;
  memberMbrid?: number;
  reasonType: BillingReasonType;
  accountCategory?: string; // หมวดหมู่บัญชี (รายรับ) จากการตั้งค่าระบบ
  incidentSubtype?: 'lost' | 'damaged';
  bookTitle?: string;
  books?: BillingNoticeBookItem[];
  overdueDays?: number;
  overdueFineAmount?: number;
  bookReplacementAmount?: number;
  processingFee?: number;
  compensationOption?: 'pay_money' | 'replace_book' | 'undecided';
  librarianName?: string;
  serviceQuantity?: number;
  serviceUnitPrice?: number;
  serviceUnitLabel?: string;
  membershipPeriodLabel?: string;
  description: string;
  originalAmount: number;
  waivedAmount: number;
  netAmount: number;
  status: 'unpaid' | 'paid' | 'waived' | 'voided';
  createdAt: string;
  dueDate: string;
  receiptNo?: string;
  backendFineId?: string;
  waiverReason?: string;
  approvedBy?: string;
}

export interface ReceiptLineItem {
  description: string;
  amount: number;
  quantity?: number;
  unitPrice?: number;
  unitLabel?: string;
  categoryTag?: 'lost_fine' | 'processing_fee' | 'overdue_fine' | 'general';
}

export interface FinancialReceipt {
  id: string;
  receiptNo: string;
  noticeId?: string;
  noticeNo?: string;
  payerName: string;
  payerCode: string;
  payerClass?: string;
  accountCategory?: string;
  items: ReceiptLineItem[];
  totalAmount: number;
  paymentMethod: 'cash' | 'transfer' | 'qr';
  paymentMethodLabel?: string;
  format: 'paper' | 'e_receipt';
  issuedAt: string;
  issuedBy: string;
  status: 'issued' | 'voided';
  notes?: string;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
}

export interface VoidWaiverAuditLog {
  id: string;
  actionType: 'void_receipt' | 'waive_fine' | 'void_notice';
  documentNo: string;
  targetName: string;
  originalAmount: number;
  adjustedAmount: number;
  reason: string;
  approvedBy: string;
  timestamp: string;
}

export interface BillingPosState {
  notices: BillingNoticeInvoice[];
  receipts: FinancialReceipt[];
  auditLogs: VoidWaiverAuditLog[];
}

export const INCOME_CATEGORIES = [
  'ค่าปรับเกินกำหนด',
  'ค่าปรับหนังสือหาย/ชำรุด',
  'ค่าสมัครและต่ออายุสมาชิก',
  'ค่าถ่ายเอกสาร/พิมพ์งาน',
  'เงินบริจาคและสนับสนุน',
  'รายได้เบ็ดเตล็ดอื่นๆ'
] as const;

export function normalizeIncomeCategoryList(categories?: string[]): string[] {
  const source =
    Array.isArray(categories) && categories.length > 0 ? categories : [...INCOME_CATEGORIES];
  const result: string[] = [];
  const addUnique = (val: string) => {
    const trimmed = String(val || '').trim();
    if (trimmed && !result.includes(trimmed)) {
      result.push(trimmed);
    }
  };

  for (const raw of source) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    if (trimmed === 'ค่าปรับหนังสือ') {
      addUnique('ค่าปรับเกินกำหนด');
      addUnique('ค่าปรับหนังสือหาย/ชำรุด');
    } else {
      addUnique(trimmed);
    }
  }

  if (!result.some(c => /เกินกำหนด|ค้างส่ง/.test(c))) {
    result.unshift('ค่าปรับเกินกำหนด');
  }
  if (!result.some(c => /หาย|ชำรุด/.test(c))) {
    const overdueIdx = result.findIndex(c => /เกินกำหนด|ค้างส่ง/.test(c));
    if (overdueIdx >= 0) {
      result.splice(overdueIdx + 1, 0, 'ค่าปรับหนังสือหาย/ชำรุด');
    } else {
      result.unshift('ค่าปรับหนังสือหาย/ชำรุด');
    }
  }
  return result;
}

export function normalizeCashFlowIncomeCategory(
  category?: string,
  title?: string,
  description?: string
): string {
  const raw = String(category || '').trim();
  const titleStr = String(title || '').trim();
  const descStr = String(description || '').trim();
  const combined = `${raw} ${titleStr} ${descStr}`;

  if (raw === 'ค่าปรับหนังสือหาย/ชำรุด') return 'ค่าปรับหนังสือหาย/ชำรุด';
  if (raw === 'ค่าปรับเกินกำหนด') return 'ค่าปรับเกินกำหนด';
  if (raw && /ดำเนินการ/.test(raw)) return raw;

  if (raw === 'ค่าปรับหนังสือ' || !raw) {
    if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(combined) && !/ค่าดำเนินการ/.test(titleStr)) {
      return 'ค่าปรับหนังสือหาย/ชำรุด';
    }
    return 'ค่าปรับเกินกำหนด';
  }

  if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(raw) && !/ค่าดำเนินการ/.test(raw)) {
    return 'ค่าปรับหนังสือหาย/ชำรุด';
  }
  return raw;
}

export const EXPENSE_CATEGORIES = [
  'ค่าจัดซื้อหนังสือและทรัพยากร',
  'ค่าบอกรับวารสารและฐานข้อมูลรายปี',
  'ค่าซ่อมแซมและบำรุงรักษาหนังสือ',
  'ค่าวัสดุอุปกรณ์สำนักงาน',
  'ค่าใช้จ่ายดำเนินงานอื่นๆ'
] as const;

export const ALLOWED_PROOF_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
];

export const MAX_PROOF_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export function formatThb(value: number): string {
  const num = Number(value || 0);
  return num.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function nextRunningNumber(prefix: string, existingNumbers: string[], fiscalYear = '2569'): string {
  const fullPrefix = `${prefix}-${fiscalYear}-`;
  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (String(num).startsWith(fullPrefix)) {
      const tail = String(num).slice(fullPrefix.length);
      const parsed = parseInt(tail, 10);
      if (!isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
  }
  return `${fullPrefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export const SAMPLE_TRANSFER_SLIP_DATA_URL =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="680" viewBox="0 0 520 680">
      <rect width="520" height="680" fill="#f8fafc"/>
      <rect x="24" y="24" width="472" height="632" rx="16" fill="#ffffff" stroke="#e2e8f0" stroke-width="2"/>
      <rect x="24" y="24" width="472" height="88" rx="16" fill="#0284c7"/>
      <text x="260" y="64" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="20" font-weight="bold">สลิปโอนเงินสำเร็จ (Payment Slip)</text>
      <text x="260" y="90" text-anchor="middle" fill="#e0f2fe" font-family="monospace" font-size="13">REF: KTB-TR-20261024-8821</text>
      <circle cx="260" cy="156" r="24" fill="#10b981"/>
      <path d="M249 156 l7 7 l15 -15" stroke="#ffffff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="260" y="206" text-anchor="middle" fill="#0f172a" font-family="sans-serif" font-size="15" font-weight="bold">โอนเงินชำระค่าจัดซื้อหนังสือสำเร็จ</text>
      <text x="260" y="248" text-anchor="middle" fill="#047857" font-family="monospace" font-size="34" font-weight="bold">24,600.00 THB</text>
      <line x1="56" y1="280" x2="464" y2="280" stroke="#e2e8f0" stroke-dasharray="6 4"/>
      <text x="56" y="318" fill="#64748b" font-family="sans-serif" font-size="13">วันที่ / เวลาทำรายการ</text>
      <text x="464" y="318" text-anchor="end" fill="#0f172a" font-family="monospace" font-size="13" font-weight="bold">2026-10-24 14:22:08</text>
      <text x="56" y="356" fill="#64748b" font-family="sans-serif" font-size="13">ผู้โอน (From)</text>
      <text x="464" y="356" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="13" font-weight="bold">ห้องสมุดสถาบันการศึกษาอิบนุอับบาส</text>
      <text x="56" y="394" fill="#64748b" font-family="sans-serif" font-size="13">ผู้รับเงิน (To)</text>
      <text x="464" y="394" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="13" font-weight="bold">ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย</text>
      <text x="56" y="432" fill="#64748b" font-family="sans-serif" font-size="13">เลขที่อ้างอิงเอกสาร</text>
      <text x="464" y="432" text-anchor="end" fill="#1e293b" font-family="monospace" font-size="13" font-weight="bold">PO-2569-0001 / INV-CHULA-69/0412</text>
      <line x1="56" y1="472" x2="464" y2="472" stroke="#e2e8f0" stroke-dasharray="6 4"/>
      <rect x="56" y="500" width="408" height="110" rx="10" fill="#f1f5f9"/>
      <text x="260" y="542" text-anchor="middle" fill="#334155" font-family="sans-serif" font-size="13" font-weight="bold">เอกสารสำคัญจ่ายยืนยันโดยฝ่ายการเงิน</text>
      <text x="260" y="570" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="12">Voucher: PV-2569-0001</text>
    </svg>`
  );

export const SAMPLE_PURCHASE_RECEIPT_DATA_URL =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="720" viewBox="0 0 560 720">
      <rect width="560" height="720" fill="#f8fafc"/>
      <rect x="24" y="24" width="512" height="672" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>
      <text x="280" y="72" text-anchor="middle" fill="#0f172a" font-family="sans-serif" font-size="19" font-weight="bold">ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย</text>
      <text x="280" y="96" text-anchor="middle" fill="#475569" font-family="sans-serif" font-size="13">ใบเสร็จรับเงิน / ใบกำกับสินค้า (Purchase Receipt)</text>
      <line x1="48" y1="118" x2="512" y2="118" stroke="#cbd5e1"/>
      <text x="48" y="146" fill="#475569" font-family="sans-serif" font-size="12">เลขที่ใบเสร็จ: INV-CHULA-69/0412</text>
      <text x="512" y="146" text-anchor="end" fill="#475569" font-family="monospace" font-size="12">วันที่: 2026-10-19</text>
      <text x="48" y="170" fill="#475569" font-family="sans-serif" font-size="12">ผู้ซื้อ: ห้องสมุดสถาบันการศึกษาอิบนุอับบาส (PO-2569-0001)</text>
      <line x1="48" y1="190" x2="512" y2="190" stroke="#e2e8f0"/>
      <text x="48" y="218" fill="#0f172a" font-family="sans-serif" font-size="12" font-weight="bold">รายการหนังสือ</text>
      <text x="360" y="218" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="12" font-weight="bold">จำนวน</text>
      <text x="512" y="218" text-anchor="end" fill="#0f172a" font-family="sans-serif" font-size="12" font-weight="bold">จำนวนเงิน</text>
      <line x1="48" y1="230" x2="512" y2="230" stroke="#e2e8f0"/>
      <text x="48" y="262" fill="#1e293b" font-family="sans-serif" font-size="12">1. ประวัติศาสตร์อิสลามร่วมสมัยฯ</text>
      <text x="360" y="262" text-anchor="end" fill="#1e293b" font-family="monospace" font-size="12">30 เล่ม</text>
      <text x="512" y="262" text-anchor="end" fill="#1e293b" font-family="monospace" font-size="12">12,960.00</text>
      <text x="48" y="296" fill="#1e293b" font-family="sans-serif" font-size="12">2. คู่มือการจัดหมวดหมู่ระบบทศนิยมดิวอี้</text>
      <text x="360" y="296" text-anchor="end" fill="#1e293b" font-family="monospace" font-size="12">20 เล่ม</text>
      <text x="512" y="296" text-anchor="end" fill="#1e293b" font-family="monospace" font-size="12">11,640.00</text>
      <line x1="48" y1="336" x2="512" y2="336" stroke="#cbd5e1" stroke-dasharray="5 4"/>
      <text x="48" y="372" fill="#0f172a" font-family="sans-serif" font-size="14" font-weight="bold">ยอดรวมสุทธิ (รวมส่วนลด 10%)</text>
      <text x="512" y="372" text-anchor="end" fill="#047857" font-family="monospace" font-size="18" font-weight="bold">24,600.00 บาท</text>
      <rect x="48" y="420" width="464" height="90" rx="8" fill="#ecfdf5" stroke="#a7f3d0"/>
      <text x="280" y="458" text-anchor="middle" fill="#065f46" font-family="sans-serif" font-size="14" font-weight="bold">PAID / ชำระเงินเรียบร้อยแล้ว</text>
      <text x="280" y="484" text-anchor="middle" fill="#047857" font-family="monospace" font-size="12">ใบส่งของ: DN-CHULA-691019 · ใบตรวจรับ: GR-2569-0001</text>
      <text x="280" y="640" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="11">ลงชื่อผู้รับเงิน .................................................. ศูนย์หนังสือจุฬาฯ</text>
    </svg>`
  );

export const DEFAULT_PROCUREMENT_STATE: AcquisitionProcurementState = {
  activeFiscalYear: '2569',
  annualBudgetCaps: {
    '2568': 280000,
    '2569': 315000,
    '2570': 350000
  },
  projectAnnualBudgetCaps: {
    '2568': { [DEFAULT_LIBRARY_PROJECT_NAME]: 280000 },
    '2569': { [DEFAULT_LIBRARY_PROJECT_NAME]: 315000 },
    '2570': { [DEFAULT_LIBRARY_PROJECT_NAME]: 350000 }
  },
  funds: [
    {
      id: 'fund_2569_books',
      fiscalYear: '2569',
      code: 'BGT-2569-01',
      name: 'ค่าจัดซื้อหนังสือและทรัพยากร',
      category: DEFAULT_LIBRARY_PROJECT_NAME,
      allocatedAmount: 180000,
      committedAmount: 18500,
      spentAmount: 24600,
      notes: 'งบประมาณประจำปีการศึกษา 2569 หมวดตำราเรียนและวิชาการ'
    },
    {
      id: 'fund_2569_journals',
      fiscalYear: '2569',
      code: 'BGT-2569-02',
      name: 'ค่าบอกรับวารสารและฐานข้อมูลรายปี',
      category: DEFAULT_LIBRARY_PROJECT_NAME,
      allocatedAmount: 45000,
      committedAmount: 0,
      spentAmount: 12000,
      notes: 'ต่ออายุวารสารรายปีและนิตยสารความรู้'
    },
    {
      id: 'fund_2569_digital',
      fiscalYear: '2569',
      code: 'BGT-2569-03',
      name: 'ค่าวัสดุอุปกรณ์สำนักงาน',
      category: DEFAULT_LIBRARY_PROJECT_NAME,
      allocatedAmount: 60000,
      committedAmount: 0,
      spentAmount: 0,
      notes: 'E-Books และระบบสืบค้นสารสนเทศ'
    },
    {
      id: 'fund_2569_ops',
      fiscalYear: '2569',
      code: 'BGT-2569-04',
      name: 'ค่าซ่อมแซมและบำรุงรักษาหนังสือ',
      category: DEFAULT_LIBRARY_PROJECT_NAME,
      allocatedAmount: 30000,
      committedAmount: 0,
      spentAmount: 3850,
      notes: 'สันปก สติ๊กเกอร์บาร์โค้ด และอุปกรณ์ห้องสมุด'
    }
  ],
  purchaseOrders: [
    {
      id: 'po_2569_001',
      poNumber: 'PO-2569-0001',
      fiscalYear: '2569',
      vendorName: 'ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย',
      vendorContact: '02-255-4433 / order@chulabook.com',
      fundId: 'fund_2569_books',
      fundName: 'งบจัดซื้อหนังสือวิชาการและอ้างอิง',
      orderDate: '2026-10-08',
      expectedDate: '2026-10-22',
      status: 'received',
      items: [
        {
          id: 'poi_1',
          title: 'ประวัติศาสตร์อิสลามร่วมสมัยในเอเชียตะวันออกเฉียงใต้',
          author: 'รศ.ดร.อับดุลเลาะ',
          isbn: '9786160045123',
          quantity: 30,
          unitPrice: 480,
          discountPercent: 10,
          lineTotal: 12960
        },
        {
          id: 'poi_2',
          title: 'คู่มือการจัดหมวดหมู่ระบบทศนิยมดิวอี้ ฉบับปรับปรุง',
          author: 'สำนักหอสมุดแห่งชาติ',
          isbn: '9789744178812',
          quantity: 20,
          unitPrice: 646.67,
          discountPercent: 10,
          lineTotal: 11640
        }
      ],
      subtotal: 27333.4,
      discountTotal: 2733.4,
      netTotal: 24600,
      notes: 'จัดส่งพร้อมห่อปกพลาสติกและติดแถบแม่เหล็ก',
      createdBy: 'admin.fosiiz',
      approvedBy: 'อ.ฟารีดา อับดุลเลาะ',
      approvedAt: '2026-10-09T09:15:00.000Z',
      receiptImageName: 'ใบเสร็จสินค้า_PO-2569-0001.svg',
      receiptImageMimeType: 'image/svg+xml',
      receiptImageDataUrl: SAMPLE_PURCHASE_RECEIPT_DATA_URL
    },
    {
      id: 'po_2569_002',
      poNumber: 'PO-2569-0002',
      fiscalYear: '2569',
      vendorName: 'บริษัท ซีเอ็ดยูเคชั่น จำกัด (มหาชน)',
      vendorContact: '02-826-8000 / library@se-ed.com',
      fundId: 'fund_2569_books',
      fundName: 'งบจัดซื้อหนังสือวิชาการและอ้างอิง',
      orderDate: '2026-11-12',
      expectedDate: '2026-11-28',
      status: 'ordered',
      items: [
        {
          id: 'poi_3',
          title: 'ทักษะการคิดเชิงคำนวณและ AI สำหรับผู้เรียนยุคใหม่',
          author: 'ดร.สุรชัย กิจสวัสดิ์',
          isbn: '9786160852341',
          quantity: 50,
          unitPrice: 411.11,
          discountPercent: 10,
          lineTotal: 18500
        }
      ],
      subtotal: 20555.5,
      discountTotal: 2055.5,
      netTotal: 18500,
      notes: 'รอผู้ขายจัดส่งตามกำหนด',
      createdBy: 'admin.fosiiz',
      approvedBy: 'อ.ฟารีดา อับดุลเลาะ',
      approvedAt: '2026-11-13T10:30:00.000Z'
    }
  ],
  goodsReceipts: [
    {
      id: 'gr_2569_001',
      receiptNo: 'GR-2569-0001',
      poId: 'po_2569_001',
      poNumber: 'PO-2569-0001',
      deliveryNoteNo: 'DN-CHULA-691019',
      vendorName: 'ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย',
      receivedDate: '2026-10-19',
      receivedBy: 'บรรณารักษ์ฝ่ายจัดหา',
      totalQtyReceived: 50,
      condition: 'complete',
      itemsSummary: 'ตรวจรับหนังสือ 2 รายการ จำนวน 50 เล่ม สภาพสมบูรณ์ครบถ้วน',
      notes: 'ส่งต่อฝ่ายวิเคราะห์ทรัพยากรลงทะเบียน MARC 21',
      receiptImageName: 'ใบเสร็จสินค้า_PO-2569-0001.svg',
      receiptImageMimeType: 'image/svg+xml',
      receiptImageDataUrl: SAMPLE_PURCHASE_RECEIPT_DATA_URL
    }
  ],
  vendorInvoices: [
    {
      id: 'vinv_2569_001',
      invoiceNo: 'INV-CHULA-69/0412',
      poId: 'po_2569_001',
      poNumber: 'PO-2569-0001',
      deliveryNoteNo: 'DN-CHULA-691019',
      vendorName: 'ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย',
      invoiceDate: '2026-10-19',
      dueDate: '2026-11-18',
      amountBeforeVat: 24600,
      vatAmount: 0,
      netAmount: 24600,
      status: 'paid',
      notes: 'หนังสือเรียนและสิ่งพิมพ์ยกเว้นภาษีมูลค่าเพิ่ม'
    }
  ],
  paymentVouchers: [
    {
      id: 'pv_2569_001',
      voucherNo: 'PV-2569-0001',
      invoiceId: 'vinv_2569_001',
      invoiceNo: 'INV-CHULA-69/0412',
      poId: 'po_2569_001',
      poNumber: 'PO-2569-0001',
      vendorName: 'ศูนย์หนังสือจุฬาลงกรณ์มหาวิทยาลัย',
      paymentDate: '2026-10-24',
      method: 'bank_transfer',
      referenceNo: 'KTB-TR-20261024-8821',
      amount: 24600,
      paidBy: 'ฝ่ายการเงินสถาบันฯ',
      proofFileName: 'สลิปโอนเงิน_PO-2569-0001.svg',
      proofMimeType: 'image/svg+xml',
      proofDataUrl: SAMPLE_TRANSFER_SLIP_DATA_URL,
      notes: 'โอนชำระเรียบร้อยตามใบแจ้งหนี้'
    }
  ],
  substituteReceipts: []
};

export const DEFAULT_CASHFLOW_STATE: CashFlowBudgetState = {
  entries: [
    {
      id: 'cf_1',
      type: 'expense',
      date: '2026-10-24',
      category: 'ค่าจัดซื้อหนังสือและทรัพยากร',
      title: 'ชำระค่าจัดซื้อหนังสือตาม PO-2569-0001 (ศูนย์หนังสือจุฬาฯ)',
      referenceNo: 'PV-2569-0001',
      paymentMethod: 'transfer',
      amount: 24600,
      fundId: 'fund_2569_books',
      linkedPoId: 'po_2569_001',
      recordedBy: 'admin.fosiiz'
    },
    {
      id: 'cf_2',
      type: 'expense',
      date: '2026-11-02',
      category: 'ค่าบอกรับวารสารและฐานข้อมูลรายปี',
      title: 'ค่าบอกรับวารสารวิชาการประจำปี 2569 (ชุดภาษาไทย-อาหรับ)',
      referenceNo: 'EXP-2569-011',
      paymentMethod: 'transfer',
      amount: 12000,
      fundId: 'fund_2569_journals',
      recordedBy: 'admin.fosiiz'
    },
    {
      id: 'cf_3',
      type: 'expense',
      date: '2026-11-10',
      category: 'ค่าซ่อมแซมและบำรุงรักษาหนังสือ',
      title: 'ค่าวัสดุซ่อมสันปกหนังสือ กาว และสติ๊กเกอร์บาร์โค้ด',
      referenceNo: 'EXP-2569-018',
      paymentMethod: 'cash',
      amount: 3850,
      fundId: 'fund_2569_ops',
      recordedBy: 'admin.fosiiz'
    },
    {
      id: 'cf_4',
      type: 'income',
      date: getTodayIsoDate(),
      category: 'ค่าปรับเกินกำหนด',
      title: 'รับชำระค่าปรับเกินกำหนดคืน (RCP-2569-0001)',
      referenceNo: 'RCP-2569-0001',
      paymentMethod: 'cash',
      amount: 35,
      linkedReceiptId: 'rcp_2569_001',
      recordedBy: 'admin.fosiiz'
    },
    {
      id: 'cf_5',
      type: 'income',
      date: getTodayIsoDate(),
      category: 'ค่าถ่ายเอกสาร/พิมพ์งาน',
      title: 'ค่าบริการถ่ายเอกสารและพิมพ์รายงานนักเรียน (RCP-2569-0002)',
      referenceNo: 'RCP-2569-0002',
      paymentMethod: 'qr',
      amount: 120,
      linkedReceiptId: 'rcp_2569_002',
      recordedBy: 'admin.fosiiz'
    },
    {
      id: 'cf_6',
      type: 'income',
      date: '2026-11-15',
      category: 'เงินบริจาคและสนับสนุน',
      title: 'เงินบริจาคสมทบทุนซื้อหนังสือเข้าห้องสมุด (ผู้ปกครอง)',
      referenceNo: 'DON-2569-003',
      paymentMethod: 'transfer',
      amount: 5000,
      recordedBy: 'อ.ฟารีดา อับดุลเลาะ'
    }
  ],
  closings: [
    {
      id: 'cls_2569_001',
      closingDate: '2026-11-20',
      openingFloat: 1000,
      expectedCashIncome: 185,
      expectedTransferIncome: 250,
      expectedExpense: 0,
      countedDrawerCash: 1185,
      countedBankTransfer: 250,
      variance: 0,
      receiptCount: 4,
      closedBy: 'admin.fosiiz',
      closedAt: '2026-11-20T17:05:00.000Z',
      notes: 'ปิดรอบตรงตามยอดใบเสร็จครบถ้วน'
    }
  ]
};

export const DEFAULT_BILLING_POS_STATE: BillingPosState = {
  notices: [
    {
      id: 'ntc_2569_001',
      noticeNo: 'INV-2569-0001',
      memberBarcode: '691377',
      memberName: 'เด็กหญิงซุลฮา หะยีดาราโอะ',
      reasonType: 'overdue_fine',
      bookTitle: '46 วิธี ฝึกวันละนิด ฉลาดคิด ฉลาดพูด',
      description: 'ค่าปรับส่งหนังสือเกินกำหนด 7 วัน (วันละ 5 บาท)',
      originalAmount: 35,
      waivedAmount: 0,
      netAmount: 35,
      status: 'paid',
      createdAt: getTodayIsoDate(),
      dueDate: getTodayIsoDate(),
      receiptNo: 'RCP-2569-0001'
    },
    {
      id: 'ntc_2569_002',
      noticeNo: 'INV-2569-0002',
      memberBarcode: '691402',
      memberName: 'เด็กชายมูฮัมหมัด อามีน',
      reasonType: 'damaged_lost',
      bookTitle: 'วิทยาศาสตร์น่ารู้รอบตัว',
      description: 'ค่าชดใช้หนังสือชำรุด (ปกฉีกขาดและคราบน้ำ)',
      originalAmount: 180,
      waivedAmount: 0,
      netAmount: 180,
      status: 'unpaid',
      createdAt: getTodayIsoDate(),
      dueDate: '2026-11-30'
    }
  ],
  receipts: [
    {
      id: 'rcp_2569_001',
      receiptNo: 'RCP-2569-0001',
      noticeId: 'ntc_2569_001',
      noticeNo: 'INV-2569-0001',
      payerName: 'เด็กหญิงซุลฮา หะยีดาราโอะ',
      payerCode: '691377',
      items: [{ description: 'ค่าปรับส่งหนังสือเกินกำหนด 7 วัน (46 วิธี ฝึกวันละนิด ฉลาดคิด ฉลาดพูด)', amount: 35 }],
      totalAmount: 35,
      paymentMethod: 'cash',
      format: 'paper',
      issuedAt: new Date().toISOString(),
      issuedBy: 'admin.fosiiz',
      status: 'issued'
    },
    {
      id: 'rcp_2569_002',
      receiptNo: 'RCP-2569-0002',
      payerName: 'บุคคลทั่วไป / นักเรียน',
      payerCode: 'WALKIN',
      items: [{ description: 'ค่าบริการถ่ายเอกสารและพิมพ์งาน 24 แผ่น', amount: 120 }],
      totalAmount: 120,
      paymentMethod: 'qr',
      format: 'e_receipt',
      issuedAt: new Date().toISOString(),
      issuedBy: 'admin.fosiiz',
      status: 'issued'
    }
  ],
  auditLogs: []
};

export const EMPTY_PROCUREMENT_STATE: AcquisitionProcurementState = {
  activeFiscalYear: '2569',
  annualBudgetCaps: {},
  projectAnnualBudgetCaps: {},
  funds: [],
  purchaseOrders: [],
  goodsReceipts: [],
  vendorInvoices: [],
  paymentVouchers: [],
  substituteReceipts: []
};

function normalizeLoadedProcurementState(
  loaded: Partial<AcquisitionProcurementState> | null | undefined,
  useDefaultFallback: boolean
): AcquisitionProcurementState {
  const base = useDefaultFallback ? DEFAULT_PROCUREMENT_STATE : EMPTY_PROCUREMENT_STATE;
  const rawFunds = Array.isArray(loaded?.funds) ? loaded.funds : base.funds;
  const hasExplicitCaps =
    (loaded?.projectAnnualBudgetCaps && Object.keys(loaded.projectAnnualBudgetCaps).length > 0) ||
    (loaded?.annualBudgetCaps && Object.keys(loaded.annualBudgetCaps).length > 0);
  const mergedProjectCaps: Record<string, Record<string, number>> = hasExplicitCaps
    ? {}
    : { ...(base.projectAnnualBudgetCaps || {}) };

  if (loaded?.annualBudgetCaps && typeof loaded.annualBudgetCaps === 'object') {
    for (const [fy, amount] of Object.entries(loaded.annualBudgetCaps)) {
      if (typeof amount === 'number' && Number.isFinite(amount)) {
        mergedProjectCaps[fy] = {
          ...(mergedProjectCaps[fy] || {}),
          [DEFAULT_LIBRARY_PROJECT_NAME]: amount
        };
      }
    }
  }
  if (loaded?.projectAnnualBudgetCaps && typeof loaded.projectAnnualBudgetCaps === 'object') {
    for (const [fy, byProject] of Object.entries(loaded.projectAnnualBudgetCaps)) {
      if (byProject && typeof byProject === 'object') {
        mergedProjectCaps[fy] = {
          ...(mergedProjectCaps[fy] || {}),
          ...byProject
        };
      }
    }
  }
  return {
    ...base,
    ...(loaded || {}),
    projectAnnualBudgetCaps: mergedProjectCaps,
    funds: rawFunds.map(f => ({
      ...f,
      category: normalizeFundProjectCategory(f.category)
    })),
    purchaseOrders: Array.isArray(loaded?.purchaseOrders) ? loaded.purchaseOrders : base.purchaseOrders,
    goodsReceipts: Array.isArray(loaded?.goodsReceipts) ? loaded.goodsReceipts : base.goodsReceipts,
    vendorInvoices: Array.isArray(loaded?.vendorInvoices) ? loaded.vendorInvoices : base.vendorInvoices,
    paymentVouchers: Array.isArray(loaded?.paymentVouchers) ? loaded.paymentVouchers : base.paymentVouchers,
    substituteReceipts: Array.isArray(loaded?.substituteReceipts) ? loaded.substituteReceipts : []
  };
}

export function loadProcurementDataSync(): AcquisitionProcurementState | null {
  try {
    const raw = localStorage.getItem('iab_acq_procurement_data');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AcquisitionProcurementState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeLoadedProcurementState(parsed, false);
  } catch {
    return null;
  }
}

export async function loadProcurementData(): Promise<AcquisitionProcurementState> {
  const loaded = await loadPortalConfigFromDb<AcquisitionProcurementState>(
    'acq_procurement_data',
    'iab_acq_procurement_data',
    DEFAULT_PROCUREMENT_STATE
  );
  return normalizeLoadedProcurementState(loaded, loaded === DEFAULT_PROCUREMENT_STATE);
}

export async function saveProcurementData(data: AcquisitionProcurementState): Promise<boolean> {
  return savePortalConfigToDb('acq_procurement_data', 'iab_acq_procurement_data', data);
}

export async function loadCashFlowData(): Promise<CashFlowBudgetState> {
  return loadPortalConfigFromDb<CashFlowBudgetState>(
    'acq_cashflow_data',
    'iab_acq_cashflow_data',
    DEFAULT_CASHFLOW_STATE
  );
}

export async function saveCashFlowData(data: CashFlowBudgetState): Promise<boolean> {
  return savePortalConfigToDb('acq_cashflow_data', 'iab_acq_cashflow_data', data);
}

export async function loadBillingPosData(): Promise<BillingPosState> {
  return loadPortalConfigFromDb<BillingPosState>(
    'acq_billing_pos_data',
    'iab_acq_billing_pos_data',
    DEFAULT_BILLING_POS_STATE
  );
}

export async function saveBillingPosData(data: BillingPosState): Promise<boolean> {
  return savePortalConfigToDb('acq_billing_pos_data', 'iab_acq_billing_pos_data', data);
}

export async function loadBudgetDocumentsData(): Promise<BudgetDocumentsState> {
  const loaded = await loadPortalConfigFromDb<BudgetDocumentsState>(
    'acq_budget_documents',
    'iab_acq_budget_documents',
    DEFAULT_BUDGET_DOCUMENTS_STATE
  );
  return {
    documents: Array.isArray(loaded?.documents) ? loaded.documents : []
  };
}

export async function saveBudgetDocumentsData(data: BudgetDocumentsState): Promise<boolean> {
  return savePortalConfigToDb('acq_budget_documents', 'iab_acq_budget_documents', data);
}

export interface ReceiptConditionOption {
  id: string;
  code: string;
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
  description?: string;
}

export interface PaymentMethodOption {
  id: string;
  code: string;
  label: string;
}

export interface ProcurementMasterSettings {
  receiptConditions: ReceiptConditionOption[];
  accountCategories: string[];
  expenseCategories: string[];
  budgetCategories: string[];
  paymentMethods: PaymentMethodOption[];
}

export const DEFAULT_PROCUREMENT_MASTER_SETTINGS: ProcurementMasterSettings = {
  receiptConditions: [
    {
      id: 'cond_complete',
      code: 'complete',
      label: 'ครบถ้วนสมบูรณ์',
      tone: 'emerald',
      description: 'ได้รับหนังสือและสื่อครบตามใบสั่งซื้อและสภาพสมบูรณ์'
    },
    {
      id: 'cond_partial',
      code: 'partial',
      label: 'ส่งมอบบางส่วน (รอค้างส่ง)',
      tone: 'amber',
      description: 'ได้รับทรัพยากรบางส่วนและรอผู้ขายจัดส่งที่เหลือ'
    },
    {
      id: 'cond_damaged',
      code: 'damaged_note',
      label: 'พบหนังสือชำรุด/รอเคลม',
      tone: 'rose',
      description: 'พบชำรุดหรือความเสียหายระหว่างขนส่ง ต้องแจ้งเคลม'
    }
  ],
  accountCategories: [...INCOME_CATEGORIES],
  expenseCategories: [...EXPENSE_CATEGORIES],
  budgetCategories: [...SCHOOL_PLAN_PROJECT_NAMES_2569_2571],
  paymentMethods: [
    { id: 'pm_bank_transfer', code: 'bank_transfer', label: 'โอนเงินผ่านธนาคาร' },
    { id: 'pm_cheque', code: 'cheque', label: 'สั่งจ่ายเช็ค' },
    { id: 'pm_cash', code: 'cash', label: 'เงินสดย่อย' },
    { id: 'pm_e_payment', code: 'e_payment', label: 'e-Payment / QR' }
  ]
};

export function loadProcurementMasterSettingsSync(): ProcurementMasterSettings {
  try {
    const raw = localStorage.getItem('iab_acq_master_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        receiptConditions:
          Array.isArray(parsed?.receiptConditions) && parsed.receiptConditions.length > 0
            ? parsed.receiptConditions
            : DEFAULT_PROCUREMENT_MASTER_SETTINGS.receiptConditions,
        accountCategories: normalizeIncomeCategoryList(
          Array.isArray(parsed?.accountCategories) && parsed.accountCategories.length > 0
            ? parsed.accountCategories
            : DEFAULT_PROCUREMENT_MASTER_SETTINGS.accountCategories
        ),
        expenseCategories:
          Array.isArray(parsed?.expenseCategories) && parsed.expenseCategories.length > 0
            ? parsed.expenseCategories
            : DEFAULT_PROCUREMENT_MASTER_SETTINGS.expenseCategories,
        budgetCategories: normalizeProjectCategoryList(parsed?.budgetCategories),
        paymentMethods:
          Array.isArray(parsed?.paymentMethods) && parsed.paymentMethods.length > 0
            ? parsed.paymentMethods
            : DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods
      };
    }
  } catch {}
  return DEFAULT_PROCUREMENT_MASTER_SETTINGS;
}

export async function loadProcurementMasterSettings(): Promise<ProcurementMasterSettings> {
  const loaded = await loadPortalConfigFromDb<ProcurementMasterSettings>(
    'acq_master_settings',
    'iab_acq_master_settings',
    DEFAULT_PROCUREMENT_MASTER_SETTINGS
  );
  return {
    receiptConditions:
      Array.isArray(loaded?.receiptConditions) && loaded.receiptConditions.length > 0
        ? loaded.receiptConditions
        : DEFAULT_PROCUREMENT_MASTER_SETTINGS.receiptConditions,
    accountCategories: normalizeIncomeCategoryList(
      Array.isArray(loaded?.accountCategories) && loaded.accountCategories.length > 0
        ? loaded.accountCategories
        : DEFAULT_PROCUREMENT_MASTER_SETTINGS.accountCategories
    ),
    expenseCategories:
      Array.isArray(loaded?.expenseCategories) && loaded.expenseCategories.length > 0
        ? loaded.expenseCategories
        : DEFAULT_PROCUREMENT_MASTER_SETTINGS.expenseCategories,
    budgetCategories: normalizeProjectCategoryList(loaded?.budgetCategories),
    paymentMethods:
      Array.isArray(loaded?.paymentMethods) && loaded.paymentMethods.length > 0
        ? loaded.paymentMethods
        : DEFAULT_PROCUREMENT_MASTER_SETTINGS.paymentMethods
  };
}

export async function saveProcurementMasterSettings(
  settings: ProcurementMasterSettings
): Promise<boolean> {
  return savePortalConfigToDb(
    'acq_master_settings',
    'iab_acq_master_settings',
    settings,
    'iab_acq_master_settings_updated'
  );
}

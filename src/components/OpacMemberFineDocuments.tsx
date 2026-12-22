import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Building2, ChevronRight, Printer, X } from 'lucide-react';
import { buildPdfGoogleFontsLinks, getLibraryDocumentSettings } from '../utils/libraryDocumentSettings';

export interface OpacDocumentSettings {
  institutionName?: string;
  libraryNameTh?: string;
  libraryNameEn?: string;
  taxId?: string;
  headerLogoUrl?: string;
  address?: string;
  phone?: string;
  lineId?: string;
  email?: string;
}

export interface OpacFineInvoiceLineItem {
  description: string;
  amount: number;
  barcode?: string;
  dueDate?: string;
  overdueDays?: number;
}

export interface OpacFineReceiptSnapshot {
  id: string;
  receiptNo: string;
  noticeNo?: string;
  payerName: string;
  payerCode: string;
  payerClass?: string;
  accountCategory?: string;
  items: Array<{
    description: string;
    amount: number;
    quantity?: number;
    unitPrice?: number;
    unitLabel?: string;
  }>;
  totalAmount: number;
  paymentMethod: string;
  paymentMethodLabel: string;
  issuedAt: string;
  issuedBy: string;
  notes?: string;
  dueDate?: string;
}

export interface OpacFinePaymentHistoryEntry {
  id: string;
  paid_at: string;
  amount: number;
  payment_method?: string;
  payment_method_label?: string;
  receipt_no?: string;
  can_view_receipt: boolean;
  receipt?: OpacFineReceiptSnapshot;
}

export interface OpacFineInvoiceData {
  id: string;
  noticeNo: string;
  reasonType?: string;
  accountCategory?: string;
  description?: string;
  items: OpacFineInvoiceLineItem[];
  originalAmount: number;
  waivedAmount: number;
  netAmount: number;
  createdAt: string;
  dueDate: string;
  librarianName?: string;
  status?: string;
  fromPosBilling?: boolean;
}

export interface OpacOverdueFineRecord {
  id: string;
  transid?: number;
  source: 'active_overdue' | 'returned_late' | 'fine_record' | 'billing_notice';
  book_id: string;
  book_barcode?: string;
  paid_at: string;
  fee_type:
    | 'ค่าปรับ'
    | 'เครดิต'
    | 'ค่าปรับหนังสือหาย/ชำรุด'
    | 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด';
  book_title: string;
  book_detail: string;
  due_date: string;
  overdue_days: number;
  fine_amount: number;
  paid_amount?: number;
  remaining_amount?: number;
  payment_status: 'ชำระแล้ว' | 'ค้างชำระ';
  created_at?: string;
  invoice?: OpacFineInvoiceData;
  payment_history?: OpacFinePaymentHistoryEntry[];
}

export interface OpacFineMemberSummary {
  fullName: string;
  barcode_nmbr: string;
  class_name?: string;
  degree?: string;
  classifyDescription?: string;
}

function formatSlashDateAD(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return s.slice(0, 10);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatAmountNumber(val: number | undefined | null): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function resolveLetterhead(override?: OpacDocumentSettings | null) {
  const local = getLibraryDocumentSettings(override || undefined);
  return {
    logoUrl: String(override?.headerLogoUrl || local.headerLogoUrl || '').trim(),
    institutionName: String(override?.institutionName || local.institutionName || 'ห้องสมุด').trim(),
    libraryNameTh: String(override?.libraryNameTh || local.libraryNameTh || '').trim(),
    libraryNameEn: String(override?.libraryNameEn || local.libraryNameEn || '').trim(),
    taxId: String(override?.taxId ?? local.taxId ?? '').trim(),
    phone: String(override?.phone ?? local.phone ?? '').trim(),
    address: String(override?.address ?? local.address ?? '').trim(),
  };
}

function escapeSlipHtml(raw?: string | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function triggerSlipHiddenIframePrint(html: string, frameId: string): void {
  if (typeof document === 'undefined' || !document.body) return;
  const existing = document.getElementById(frameId);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
  const iframe = document.createElement('iframe');
  iframe.id = frameId;
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {}
  };

  iframe.onload = () => setTimeout(doPrint, 320);
  setTimeout(doPrint, 1100);
}

function getBaseSlipCss(): string {
  return `
    @page { size: 80mm auto; margin: 6mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Sarabun', 'Noto Sans Thai', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .slip-wrap {
      width: 100%;
      max-width: 380px;
      margin: 0 auto;
      padding: 14px 12px 18px;
      background: #ffffff;
    }
    .center { text-align: center; }
    .logo { width: 52px; height: 52px; object-fit: contain; margin: 0 auto 8px; display: block; }
    .inst { font-size: 16px; font-weight: 700; line-height: 1.3; margin: 0; }
    .sub { font-size: 11px; color: #475569; margin: 3px 0 0; }
    .doc-title { font-size: 15px; font-weight: 700; margin: 12px 0 8px; text-align: center; }
    .meta-right { font-size: 11.5px; margin-top: 8px; }
    .meta-right-row { display: flex; justify-content: flex-end; gap: 10px; margin-bottom: 3px; }
    .kv { display: grid; grid-template-columns: 104px 1fr; gap: 6px; font-size: 12px; margin-bottom: 4px; }
    .kv-k { font-weight: 700; color: #1e293b; }
    .kv-v { color: #334155; word-break: break-word; }
    .mono { font-family: 'JetBrains Mono', ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    hr { border: 0; border-top: 1px solid #334155; margin: 11px 0; }
    .sec-head { font-size: 13px; font-weight: 700; text-align: center; margin: 0 0 8px; }
    .item-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; font-size: 12px; margin-bottom: 6px; }
    .item-desc { flex: 1; line-height: 1.45; word-break: break-word; }
    .item-amt { font-weight: 600; white-space: nowrap; }
    .tot-row { display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 700; margin: 4px 0; }
    .pay-row { display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-bottom: 4px; }
    .emerald { color: #059669; }
    .rose { color: #e11d48; }
    .amber { color: #d97706; }
    .note-box { margin-top: 10px; padding: 7px 10px; border: 1px solid #fde68a; background: #fffbeb; border-radius: 8px; font-size: 11px; color: #92400e; text-align: center; }
    .void-banner { margin: 8px 0; padding: 6px 10px; border: 1.5px solid #dc2626; background: #fef2f2; color: #b91c1c; font-weight: 700; font-size: 12px; text-align: center; border-radius: 6px; }
    .due-line { margin-top: 10px; text-align: center; font-size: 11px; color: #64748b; }
  `;
}

function buildSlipLetterheadHtml(settings?: OpacDocumentSettings | null, isEn = false): string {
  const lh = resolveLetterhead(settings);
  const subTitle =
    lh.libraryNameEn && lh.libraryNameEn !== lh.institutionName
      ? lh.libraryNameEn
      : lh.libraryNameTh && lh.libraryNameTh !== lh.institutionName
        ? lh.libraryNameTh
        : '';
  return `
    <div class="center">
      ${lh.logoUrl ? `<img src="${escapeSlipHtml(lh.logoUrl)}" alt="" class="logo" onerror="this.style.display='none'" />` : ''}
      <h3 class="inst">${escapeSlipHtml(lh.institutionName)}</h3>
      ${subTitle ? `<p class="sub">${escapeSlipHtml(subTitle)}</p>` : ''}
      ${lh.taxId ? `<p class="sub mono">${isEn ? 'Tax ID:' : 'หมายเลขประจำตัวผู้เสียภาษี:'} ${escapeSlipHtml(lh.taxId)}</p>` : ''}
      ${lh.phone ? `<p class="sub mono">${escapeSlipHtml(lh.phone)}</p>` : lh.address ? `<p class="sub">${escapeSlipHtml(lh.address)}</p>` : ''}
    </div>
  `;
}

export function printOpacFineReceiptSlip(
  receipt: OpacFineReceiptSnapshot & { status?: 'issued' | 'voided'; voidReason?: string },
  documentSettings?: OpacDocumentSettings | null,
  isEn = false
): void {
  const lineItems =
    Array.isArray(receipt.items) && receipt.items.length > 0
      ? receipt.items
      : [{ description: receipt.accountCategory || 'ชำระค่าปรับห้องสมุด', amount: receipt.totalAmount }];
  const isVoided = receipt.status === 'voided';

  const itemsHtml = lineItems
    .map((ln, idx) => {
      const desc = String(ln.description || (isEn ? 'Library Fine' : 'ค่าปรับห้องสมุด')).trim();
      const prefix = lineItems.length > 1 && !/^\d+\.\s/.test(desc) ? `${idx + 1}. ` : '';
      const isWaivedZero = Number(ln.amount || 0) <= 0 && /ลดหย่อน/.test(desc);
      return `
        <div class="item-row${isWaivedZero ? ' emerald' : ''}">
          <div class="item-desc">${escapeSlipHtml(prefix + desc)}</div>
          <div class="item-amt mono">${formatAmountNumber(ln.amount)}</div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${isEn ? 'Receipt Slip' : 'สลิปใบเสร็จรับเงิน'} - ${escapeSlipHtml(receipt.receiptNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>${getBaseSlipCss()}</style>
</head>
<body>
  <div class="slip-wrap">
    ${buildSlipLetterheadHtml(documentSettings, isEn)}
    <div class="doc-title">${isEn ? 'Receipt' : 'สลิปใบเสร็จรับเงิน (Receipt)'}</div>
    ${isVoided ? `<div class="void-banner">ยกเลิกใบเสร็จ (VOID)${receipt.voidReason ? ` — ${escapeSlipHtml(receipt.voidReason)}` : ''}</div>` : ''}
    <div class="meta-right">
      <div class="meta-right-row">
        <strong>${isEn ? 'Receipt No.' : 'เลขที่ใบเสร็จ'}</strong>
        <span class="mono">${escapeSlipHtml(receipt.receiptNo || '-')}</span>
      </div>
      <div class="meta-right-row">
        <strong>${isEn ? 'Date' : 'วันที่'}</strong>
        <span class="mono">${escapeSlipHtml(formatSlashDateAD(receipt.issuedAt))}</span>
      </div>
    </div>
    <hr />
    <div class="kv"><span class="kv-k">${isEn ? 'Full Name' : 'ชื่อ-สกุล'}</span><span class="kv-v">${escapeSlipHtml(receipt.payerName || '-')}</span></div>
    <div class="kv"><span class="kv-k">${isEn ? 'Member ID' : 'รหัสสมาชิก'}</span><span class="kv-v mono">${escapeSlipHtml(receipt.payerCode || '-')}</span></div>
    <div class="kv"><span class="kv-k">${isEn ? 'Class / Group' : 'ระดับชั้น / สังกัด'}</span><span class="kv-v">${escapeSlipHtml(receipt.payerClass || '-')}</span></div>
    ${receipt.accountCategory ? `<div class="kv"><span class="kv-k">${isEn ? 'Type' : 'ประเภท'}</span><span class="kv-v">${escapeSlipHtml(receipt.accountCategory)}</span></div>` : ''}
    <div class="kv"><span class="kv-k">${isEn ? 'Payment Method' : 'ช่องทางชำระ'}</span><span class="kv-v">${escapeSlipHtml(receipt.paymentMethodLabel || (isEn ? 'Cash' : 'เงินสด'))}</span></div>
    ${receipt.issuedBy ? `<div class="kv"><span class="kv-k">${isEn ? 'Received By' : 'ผู้รับเงิน'}</span><span class="kv-v">${escapeSlipHtml(receipt.issuedBy)}</span></div>` : ''}
    <hr />
    <div class="sec-head">${isEn ? 'Items' : 'รายการ'}</div>
    ${itemsHtml}
    <hr />
    <div class="tot-row">
      <span>${isEn ? 'Total' : 'ทั้งหมด'}</span>
      <span class="mono ${isVoided ? 'rose' : 'emerald'}">${formatAmountNumber(receipt.totalAmount)}</span>
    </div>
  </div>
</body>
</html>`;

  triggerSlipHiddenIframePrint(html, 'iab-opac-receipt-slip-print-frame');
}

export function printOpacFineInvoiceSlip(
  fine: OpacOverdueFineRecord,
  member: OpacFineMemberSummary,
  documentSettings?: OpacDocumentSettings | null,
  isEn = false
): void {
  const isPaid = fine.payment_status === 'ชำระแล้ว';
  const invoice = fine.invoice;
  const lineItems: OpacFineInvoiceLineItem[] =
    invoice && Array.isArray(invoice.items) && invoice.items.length > 0
      ? invoice.items
      : [
          {
            description: `${fine.fee_type}: ${fine.book_title}${
              fine.overdue_days > 0 ? ` (${isEn ? `${fine.overdue_days}d overdue` : `เกินกำหนด ${fine.overdue_days} วัน`})` : ''
            }`,
            amount: fine.fine_amount,
            barcode: fine.book_barcode,
            dueDate: fine.due_date,
            overdueDays: fine.overdue_days,
          },
        ];

  const waivedAmount = Number(invoice?.waivedAmount || 0);
  const netTotal = Number(invoice?.netAmount ?? fine.fine_amount ?? 0);
  const remainingAmount =
    fine.remaining_amount !== undefined ? Number(fine.remaining_amount) : isPaid ? 0 : netTotal;
  const paidAmountValue = Number(fine.paid_amount ?? (isPaid ? netTotal : 0) ?? 0);
  const isFullyPaid = isPaid && remainingAmount <= 0.009;
  const isPartiallyPaid = !isFullyPaid && paidAmountValue > 0.009 && remainingAmount > 0.009;
  const dueDateDisplay = invoice?.dueDate || fine.due_date || fine.created_at;
  const memberClassDisplay = member?.class_name || member?.degree || member?.classifyDescription || '-';

  const itemsHtml = lineItems
    .map((ln, idx) => {
      const desc = String(ln.description || '').trim();
      const prefix = lineItems.length > 1 && !/^\d+\.\s/.test(desc) ? `${idx + 1}. ` : '';
      const isWaivedZero = Number(ln.amount || 0) <= 0.009 && /ลดหย่อน|ยกเว้น/.test(desc);
      return `
        <div class="item-row${isWaivedZero ? ' emerald' : ''}">
          <div class="item-desc">
            <div>${escapeSlipHtml(prefix + desc)}</div>
            ${ln.barcode && ln.barcode !== '-' ? `<div class="mono" style="font-size:10px;color:#64748b;">${isEn ? 'Barcode:' : 'บาร์โค้ด:'} ${escapeSlipHtml(ln.barcode)}</div>` : ''}
          </div>
          <div class="item-amt mono">${formatAmountNumber(ln.amount)}</div>
        </div>
      `;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${isEn ? 'Library Fine Invoice' : 'สลิปใบแจ้งชำระค่าปรับ'} - ${escapeSlipHtml(invoice?.noticeNo || fine.id)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>${getBaseSlipCss()}</style>
</head>
<body>
  <div class="slip-wrap">
    ${buildSlipLetterheadHtml(documentSettings, isEn)}
    <div class="doc-title">${isEn ? 'Library Fine Invoice' : 'ใบแจ้งชำระค่าปรับ'}</div>
    ${invoice?.noticeNo ? `<div class="kv"><span class="kv-k">${isEn ? 'Invoice No.' : 'เลขที่ใบแจ้งหนี้'}</span><span class="kv-v mono">${escapeSlipHtml(invoice.noticeNo)}</span></div>` : ''}
    <div class="kv"><span class="kv-k">${isEn ? 'Full Name' : 'ชื่อ-สกุล'}</span><span class="kv-v">${escapeSlipHtml(member.fullName || '-')}</span></div>
    <div class="kv"><span class="kv-k">${isEn ? 'Member ID' : 'รหัสสมาชิก'}</span><span class="kv-v mono">${escapeSlipHtml(member.barcode_nmbr || '-')}</span></div>
    <div class="kv"><span class="kv-k">${isEn ? 'Class / Group' : 'ระดับชั้น / สังกัด'}</span><span class="kv-v">${escapeSlipHtml(memberClassDisplay)}</span></div>
    <div class="kv"><span class="kv-k">${isEn ? 'Type' : 'ประเภท'}</span><span class="kv-v">${escapeSlipHtml(invoice?.accountCategory || fine.fee_type)}</span></div>
    <hr />
    <div class="sec-head">${isEn ? 'Items' : 'รายการ'}</div>
    ${itemsHtml}
    ${waivedAmount > 0 ? `<div class="item-row emerald"><span>${isEn ? 'Total Discount / Waiver' : 'รวมยอดยกเว้น / ลดหย่อนค่าปรับ'}</span><span class="mono">-${formatAmountNumber(waivedAmount)}</span></div>` : ''}
    <hr />
    <div class="tot-row">
      <span>${isEn ? 'Total' : 'ทั้งหมด'}</span>
      <span class="mono ${isFullyPaid ? 'emerald' : 'rose'}">${formatAmountNumber(netTotal)}</span>
    </div>
    ${isPartiallyPaid ? `<div class="pay-row amber" style="margin-top:6px;"><strong>${isEn ? 'Paid Amount' : 'ยอดชำระแล้ว'}</strong><strong class="mono">${formatAmountNumber(paidAmountValue)}</strong></div>` : ''}
    <div class="tot-row">
      <span>${isEn ? 'Remaining Balance' : 'ยอดคงเหลือ'}</span>
      <span class="mono ${remainingAmount <= 0 ? 'emerald' : 'rose'}">${formatAmountNumber(remainingAmount)}</span>
    </div>
    ${dueDateDisplay ? `<p class="due-line mono">${isEn ? 'Payment Due Date:' : 'วันครบกำหนดชำระ:'} ${escapeSlipHtml(formatSlashDateAD(dueDateDisplay))}</p>` : ''}
  </div>
</body>
</html>`;

  triggerSlipHiddenIframePrint(html, 'iab-opac-invoice-slip-print-frame');
}

const DocumentLetterhead: React.FC<{
  settings?: OpacDocumentSettings | null;
  isEn?: boolean;
}> = ({ settings, isEn }) => {
  const lh = resolveLetterhead(settings);
  const [logoFailed, setLogoFailed] = useState(false);

  const subTitle =
    lh.libraryNameEn && lh.libraryNameEn !== lh.institutionName
      ? lh.libraryNameEn
      : lh.libraryNameTh && lh.libraryNameTh !== lh.institutionName
        ? lh.libraryNameTh
        : '';

  return (
    <div className="text-center">
      {lh.logoUrl && !logoFailed ? (
        <img
          src={lh.logoUrl}
          alt={lh.institutionName}
          referrerPolicy="no-referrer"
          onError={() => setLogoFailed(true)}
          className="w-16 h-16 object-contain mx-auto mb-2.5"
        />
      ) : (
        <div className="w-14 h-14 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 mx-auto mb-2.5 flex items-center justify-center text-slate-500 dark:text-slate-300">
          <Building2 className="w-7 h-7" />
        </div>
      )}

      <h3 className="text-[19px] font-bold text-slate-900 dark:text-white leading-snug">
        {lh.institutionName}
      </h3>
      {subTitle && (
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1 tracking-wide">
          {subTitle}
        </p>
      )}
      {lh.taxId && (
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
          {isEn ? `Tax ID: ${lh.taxId}` : `หมายเลขประจำตัวผู้เสียภาษี: ${lh.taxId}`}
        </p>
      )}
      {lh.phone && (
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
          {lh.phone}
        </p>
      )}
      {!lh.phone && lh.address && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
          {lh.address}
        </p>
      )}
    </div>
  );
};

interface OpacMemberFineMobileListProps {
  items: OpacOverdueFineRecord[];
  startIndex: number;
  resolvedAccent: string;
  isEn: boolean;
  onSelectFine: (item: OpacOverdueFineRecord) => void;
}

export const OpacMemberFineMobileList: React.FC<OpacMemberFineMobileListProps> = ({
  items,
  startIndex,
  resolvedAccent,
  isEn,
  onSelectFine,
}) => {
  return (
    <div className="md:hidden bg-[#f5f6fa] dark:bg-slate-950/60 px-3.5 py-3.5 space-y-3">
      {items.map((item, idx) => {
        const isPaid = item.payment_status === 'ชำระแล้ว';
        const isActiveOverdueUnreturned = !isPaid && item.source === 'active_overdue';
        const paidAmt = Number(item.paid_amount || 0);
        const remaining =
          item.remaining_amount !== undefined
            ? Number(item.remaining_amount)
            : isPaid
              ? 0
              : Math.max(0, Number(item.fine_amount || 0) - paidAmt);
        const isPartial = !isPaid && !isActiveOverdueUnreturned && paidAmt > 0.009 && remaining > 0.009;
        const indicatorClass =
          item.fee_type === 'เครดิต'
            ? 'bg-sky-500'
            : isPaid
              ? 'bg-emerald-500'
              : isActiveOverdueUnreturned
                ? 'bg-orange-500'
                : isPartial
                  ? 'bg-amber-500'
                  : 'bg-rose-500';
        const statusDisplayText = isPaid
          ? isEn
            ? 'Paid'
            : 'ชำระแล้ว'
          : isActiveOverdueUnreturned
            ? isEn
              ? 'Not Returned & Overdue Fine'
              : 'ยังไม่คืน และมีค่าปรับ'
            : isPartial
              ? isEn
                ? 'Partial Paid'
                : 'ชำระบางส่วน'
              : isEn
                ? 'Unpaid'
                : 'ค้างชำระ';
        const headerDate = item.paid_at || item.created_at || item.due_date;
        const cardTitle =
          item.fee_type === 'ค่าปรับเกินกำหนด และค่าปรับหนังสือหาย/ชำรุด'
            ? isEn
              ? 'Overdue & Lost/Damaged Book Fine'
              : 'แจ้งชำระค่าปรับเกินกำหนด และหนังสือหาย/ชำรุด'
            : item.fee_type === 'ค่าปรับหนังสือหาย/ชำรุด'
              ? isEn
                ? 'Lost / Damaged Book Fine'
                : 'แจ้งชำระค่าปรับหนังสือหาย/ชำรุด'
              : item.fee_type === 'เครดิต'
                ? isEn
                  ? 'Credit / Waiver'
                  : 'รายการเครดิต / ลดหย่อน'
                : isEn
                  ? 'Library Overdue Fine'
                  : 'แจ้งชำระค่าปรับห้องสมุด';
        const itemizedLines =
          Array.isArray(item.invoice?.items) && item.invoice.items.length > 1
            ? item.invoice.items
            : [];

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectFine(item)}
            className="w-full text-left relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-[0_2px_12px_rgba(15,23,42,0.06)] border border-slate-100/90 dark:border-slate-800 p-4 pl-5 active:scale-[0.99] transition-transform cursor-pointer"
          >
            {/* Slim rounded left status bar matching Image 1 */}
            <span
              aria-hidden="true"
              className={`absolute left-1.5 top-3.5 bottom-3.5 w-1.5 rounded-full ${indicatorClass}`}
            />

            {/* Top Row: Title + Date & Status */}
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-bold text-slate-900 dark:text-white leading-snug">
                  {cardTitle}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {isEn ? `#${startIndex + idx + 1}` : `ลำดับที่ ${startIndex + idx + 1}`} · {item.fee_type}
                </p>
              </div>
              <div className="shrink-0 text-right leading-tight">
                <p className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                  {formatSlashDateAD(headerDate)}
                </p>
                <p
                  className={`mt-1 text-[13px] font-semibold ${
                    isPaid
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isActiveOverdueUnreturned
                        ? 'text-orange-600 dark:text-orange-400'
                        : isPartial
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  ({statusDisplayText})
                </p>
              </div>
            </div>

            {/* Detail Key-Value Lines (all original columns, with บาร์โค้ดหนังสือ replacing รายการหนังสือ) */}
            <div className="mt-3 space-y-1.5 text-[13px] text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                  {isEn ? 'Book Title' : 'ชื่อหนังสือ'}
                </span>
                <span className="font-medium text-slate-800 dark:text-slate-100 line-clamp-2 flex-1">
                  {item.book_title || '-'}
                </span>
              </div>

              {itemizedLines.length > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 px-3 py-2 space-y-1 text-[12px]">
                  {itemizedLines.map((ln, lineIdx) => {
                    const desc = String(ln.description || '').trim();
                    const prefix = /^\d+\.\s/.test(desc) ? '' : `${lineIdx + 1}. `;
                    return (
                      <div key={`${ln.description}_${lineIdx}`} className="flex items-start justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300 leading-snug flex-1 break-words">
                          {prefix}{desc}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums shrink-0">
                          ฿{formatAmountNumber(ln.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                  {isEn ? 'Book Barcode' : 'บาร์โค้ดหนังสือ'}
                </span>
                <span className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                  {item.book_barcode || '-'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                  {isEn ? 'Due Date' : 'กำหนดส่ง'}
                </span>
                <span className="tabular-nums text-slate-700 dark:text-slate-200">
                  {formatSlashDateAD(item.due_date)}
                  {item.overdue_days > 0 && (
                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                      {' '}
                      · {isEn ? `${item.overdue_days}d overdue` : `เกินกำหนด ${item.overdue_days} วัน`}
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                  {isEn ? 'Paid Date' : 'วันที่ชำระ'}
                </span>
                <span className="tabular-nums text-slate-700 dark:text-slate-200">
                  {item.paid_at ? formatSlashDateAD(item.paid_at) : '-'}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                  {isEn ? 'Fine Amount' : 'ยอดชำระ (บาท)'}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatAmountNumber(item.fine_amount)}
                </span>
              </div>

              {isPartial && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                    {isEn ? 'Paid So Far' : 'ชำระแล้ว (บาท)'}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatAmountNumber(paidAmt)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0 min-w-[96px]">
                    {isEn ? 'Remaining' : 'ยอดเงินคงเหลือ'}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      remaining <= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatAmountNumber(remaining)}
                  </span>
                </div>
                <span
                  className="inline-flex items-center gap-0.5 text-xs font-semibold shrink-0"
                  style={{ color: resolvedAccent }}
                >
                  <span>{isEn ? 'Invoice' : 'ดูใบแจ้งหนี้'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

interface OpacMemberFineReceiptModalProps {
  receipt: (OpacFineReceiptSnapshot & { status?: 'issued' | 'voided'; voidReason?: string }) | null;
  documentSettings?: OpacDocumentSettings | null;
  resolvedAccent: string;
  isEn: boolean;
  showPrintButton?: boolean;
  onClose: () => void;
}

export const OpacMemberFineReceiptModal: React.FC<OpacMemberFineReceiptModalProps> = ({
  receipt,
  documentSettings,
  resolvedAccent,
  isEn,
  showPrintButton = false,
  onClose,
}) => {
  useEffect(() => {
    if (!receipt) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [receipt, onClose]);

  if (!receipt || typeof document === 'undefined' || !document.body) return null;

  const lineItems =
    Array.isArray(receipt.items) && receipt.items.length > 0
      ? receipt.items
      : [{ description: receipt.accountCategory || 'ชำระค่าปรับห้องสมุด', amount: receipt.totalAmount }];

  const itemsSum = Number(lineItems.reduce((s, ln) => s + Number(ln.amount || 0), 0).toFixed(2));
  const hasWaivedZeroLine = lineItems.some(
    (ln) => Number(ln.amount || 0) <= 0 && /ลดหย่อน/.test(String(ln.description || ''))
  );
  const displayTotalAmount =
    hasWaivedZeroLine && Math.abs(itemsSum - Number(receipt.totalAmount || 0)) >= 0.01
      ? itemsSum
      : Number(receipt.totalAmount || 0);
  const effectiveReceiptForPrint =
    Math.abs(displayTotalAmount - Number(receipt.totalAmount || 0)) >= 0.01
      ? { ...receipt, totalAmount: displayTotalAmount }
      : receipt;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Receipt' : 'ใบเสร็จรับเงิน'}
      onClick={onClose}
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[400px] max-h-[88dvh] bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-100 dark:border-slate-800 flex flex-col overflow-hidden text-slate-800 dark:text-slate-100"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={isEn ? 'Close receipt' : 'ปิดใบเสร็จ'}
          className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Scrollable Receipt Sheet matching Image 3 */}
        <div className="flex-1 overflow-y-auto px-5 pt-6 pb-5">
          <DocumentLetterhead settings={documentSettings} isEn={isEn} />

          <h4 className="text-lg font-semibold text-slate-900 dark:text-white text-center mt-4">
            Receipt
          </h4>

          {/* Right-aligned Receipt Number & Date */}
          <div className="mt-3.5 space-y-1 text-[13px]">
            <div className="flex items-center justify-end gap-3">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Receipt No.' : 'เลขที่ใบเสร็จ'}
              </span>
              <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                {receipt.receiptNo || '-'}
              </span>
            </div>
            <div className="flex items-center justify-end gap-3">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Date' : 'วันที่'}
              </span>
              <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                {formatSlashDateAD(receipt.issuedAt)}
              </span>
            </div>
          </div>

          <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

          {/* Member Details */}
          <div className="space-y-1.5 text-[13.5px]">
            <div className="grid grid-cols-[118px_1fr] gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Full Name' : 'ชื่อ-สกุล'}
              </span>
              <span className="text-slate-700 dark:text-slate-200 break-words">
                {receipt.payerName || '-'}
              </span>
            </div>
            <div className="grid grid-cols-[118px_1fr] gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Member ID' : 'รหัสสมาชิก'}
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                {receipt.payerCode || '-'}
              </span>
            </div>
            <div className="grid grid-cols-[118px_1fr] gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Class / Group' : 'ระดับชั้น / สังกัด'}
              </span>
              <span className="text-slate-700 dark:text-slate-200 break-words">
                {receipt.payerClass || '-'}
              </span>
            </div>
            {receipt.accountCategory && (
              <div className="grid grid-cols-[118px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Type' : 'ประเภท'}
                </span>
                <span className="text-slate-700 dark:text-slate-200 break-words">
                  {receipt.accountCategory}
                </span>
              </div>
            )}
            <div className="grid grid-cols-[118px_1fr] gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {isEn ? 'Payment Method' : 'ช่องทางชำระ'}
              </span>
              <span className="text-slate-700 dark:text-slate-200">
                {receipt.paymentMethodLabel || (isEn ? 'Cash' : 'เงินสด')}
              </span>
            </div>
            {receipt.issuedBy && (
              <div className="grid grid-cols-[118px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Received By' : 'ผู้รับเงิน'}
                </span>
                <span className="text-slate-700 dark:text-slate-200">{receipt.issuedBy}</span>
              </div>
            )}
          </div>

          <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

          {/* Items */}
          <h5 className="text-base font-bold text-slate-900 dark:text-white text-center mb-3">
            {isEn ? 'Items' : 'รายการ'}
          </h5>
          <div className="space-y-2.5 text-[13.5px]">
            {lineItems.map((ln, idx) => {
              const desc = String(ln.description || (isEn ? 'Library Fine' : 'ค่าปรับห้องสมุด')).trim();
              const prefix = lineItems.length > 1 && !/^\d+\.\s/.test(desc) ? `${idx + 1}. ` : '';
              const isWaivedZero = Number(ln.amount || 0) <= 0 && /ลดหย่อน/.test(desc);
              return (
                <div key={`${ln.description}_${idx}`} className="flex items-start justify-between gap-3">
                  <span className={`leading-relaxed flex-1 break-words ${isWaivedZero ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200'}`}>
                    {prefix}{desc}
                  </span>
                  <span className={`font-medium tabular-nums shrink-0 ${isWaivedZero ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-100'}`}>
                    {formatAmountNumber(ln.amount)}
                  </span>
                </div>
              );
            })}
          </div>

          <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

          {/* Total */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-bold text-slate-900 dark:text-white">
              {isEn ? 'Total' : 'ทั้งหมด'}
            </span>
            <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatAmountNumber(displayTotalAmount)}
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center gap-2.5">
          {showPrintButton && (
            <button
              type="button"
              onClick={() => printOpacFineReceiptSlip(effectiveReceiptForPrint, documentSettings, isEn)}
              className="flex-1 h-11 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>{isEn ? 'Print Slip' : 'พิมพ์สลิปใบเสร็จ'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${showPrintButton ? 'px-5' : 'w-full'} h-11 rounded-xl text-sm font-bold text-white transition-opacity active:opacity-90 cursor-pointer`}
            style={{ backgroundColor: resolvedAccent }}
          >
            {isEn ? 'Close' : 'ปิดใบเสร็จ'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface OpacMemberFineInvoicePageProps {
  fine: OpacOverdueFineRecord | null;
  member: OpacFineMemberSummary;
  documentSettings?: OpacDocumentSettings | null;
  resolvedAccent: string;
  isEn: boolean;
  showPrintButton?: boolean;
  onClose: () => void;
}

export const OpacMemberFineInvoicePage: React.FC<OpacMemberFineInvoicePageProps> = ({
  fine,
  member,
  documentSettings,
  resolvedAccent,
  isEn,
  showPrintButton = false,
  onClose,
}) => {
  const [selectedReceipt, setSelectedReceipt] = useState<OpacFineReceiptSnapshot | null>(null);

  useEffect(() => {
    setSelectedReceipt(null);
  }, [fine?.id]);

  useEffect(() => {
    if (!fine) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedReceipt) setSelectedReceipt(null);
        else onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleEsc);
    };
  }, [fine, selectedReceipt, onClose]);

  if (!fine || typeof document === 'undefined') return null;

  const isPaid = fine.payment_status === 'ชำระแล้ว';
  const invoice = fine.invoice;
  const lineItems: OpacFineInvoiceLineItem[] =
    invoice && Array.isArray(invoice.items) && invoice.items.length > 0
      ? invoice.items
      : [
          {
            description: `${fine.fee_type}: ${fine.book_title}${
              fine.overdue_days > 0 ? ` (${isEn ? `${fine.overdue_days}d overdue` : `เกินกำหนด ${fine.overdue_days} วัน`})` : ''
            }`,
            amount: fine.fine_amount,
            barcode: fine.book_barcode,
            dueDate: fine.due_date,
            overdueDays: fine.overdue_days,
          },
        ];

  const waivedAmount = Number(invoice?.waivedAmount || 0);
  const netTotal = Number(invoice?.netAmount ?? fine.fine_amount ?? 0);
  const remainingAmount =
    fine.remaining_amount !== undefined
      ? Number(fine.remaining_amount)
      : isPaid
        ? 0
        : netTotal;
  const dueDateDisplay = invoice?.dueDate || fine.due_date || fine.created_at;
  const memberClassDisplay =
    member?.class_name || member?.degree || member?.classifyDescription || '-';

  const paidAmountValue = Number(fine.paid_amount ?? (isPaid ? netTotal : 0) ?? 0);
  const isFullyPaid = isPaid && remainingAmount <= 0.009;
  const isPartiallyPaid = !isFullyPaid && paidAmountValue > 0.009 && remainingAmount > 0.009;

  // Strict rule: Only show "ใบเสร็จ" in payment history when paid in full
  const rawPaidEntries = isFullyPaid
    ? (Array.isArray(fine.payment_history) ? fine.payment_history : []).filter(
        (p) => p.can_view_receipt && Boolean(p.receipt)
      )
    : [];

  const paidPaymentEntries: OpacFinePaymentHistoryEntry[] =
    rawPaidEntries.length > 0
      ? rawPaidEntries
      : isFullyPaid && (netTotal > 0 || paidAmountValue > 0)
        ? (() => {
            const effectiveAmt = paidAmountValue > 0 ? paidAmountValue : netTotal;
            const paidDateRaw = fine.paid_at || fine.created_at || dueDateDisplay || new Date().toISOString();
            const ymdClean = String(paidDateRaw).slice(0, 10).replace(/-/g, '') || '00000000';
            const fallbackReceiptNo =
              invoice?.noticeNo && /^RCP|^RE-/i.test(invoice.noticeNo)
                ? invoice.noticeNo
                : `RE-${ymdClean}-${String(fine.transid || String(fine.id || '').replace(/\D/g, '').slice(-4) || '0001').padStart(4, '0')}`;
            return [
              {
                id: `pay_fallback_${String(fine.id || '')}`,
                paid_at: paidDateRaw,
                amount: effectiveAmt,
                payment_method: 'cash',
                payment_method_label: fine.fee_type === 'เครดิต' ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
                receipt_no: fallbackReceiptNo,
                can_view_receipt: true,
                receipt: {
                  id: `rcp_fallback_${String(fine.id || '')}`,
                  receiptNo: fallbackReceiptNo,
                  noticeNo: invoice?.noticeNo || '',
                  payerName: member?.fullName || '-',
                  payerCode: member?.barcode_nmbr || '-',
                  payerClass: memberClassDisplay,
                  accountCategory: invoice?.accountCategory || fine.fee_type || 'ค่าปรับห้องสมุด',
                  items: (() => {
                    const mappedLines = lineItems.map((ln) => ({
                      description: ln.description,
                      amount: ln.amount !== undefined && ln.amount !== null ? Number(ln.amount) : effectiveAmt,
                    }));
                    const sumMapped = mappedLines.reduce((s, x) => s + Number(x.amount || 0), 0);
                    if (mappedLines.length > 0 && Math.abs(sumMapped - effectiveAmt) < 0.02) {
                      return mappedLines;
                    }
                    const paidLines = mappedLines.filter((ln) => Number(ln.amount || 0) > 0.009);
                    if (paidLines.length > 0 && Math.abs(paidLines.reduce((s, x) => s + x.amount, 0) - effectiveAmt) < 0.02) {
                      return paidLines;
                    }
                    const bcPart = fine.book_barcode && fine.book_barcode !== '-' ? ` [บาร์โค้ด ${fine.book_barcode}]` : '';
                    const dayPart = Number(fine.overdue_days || 0) > 0 ? ` ${fine.overdue_days} วัน` : '';
                    return [
                      {
                        description: `ค่าปรับเกินกำหนด${dayPart}: ${fine.book_title || 'หนังสือห้องสมุด'}${bcPart} ${effectiveAmt} บาท`,
                        amount: effectiveAmt,
                      },
                    ];
                  })(),
                  totalAmount: effectiveAmt,
                  paymentMethod: 'cash',
                  paymentMethodLabel: fine.fee_type === 'เครดิต' ? 'เครดิต / ลดหย่อน' : 'ชำระที่เคาน์เตอร์ห้องสมุด',
                  issuedAt: paidDateRaw,
                  issuedBy: invoice?.librarianName || 'บรรณารักษ์ห้องสมุด',
                  notes: invoice?.description || fine.book_detail || '',
                  dueDate: dueDateDisplay || '',
                },
              },
            ];
          })()
        : [];

  if (typeof document === 'undefined' || !document.body) return null;

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Fine Invoice' : 'ใบแจ้งหนี้ค่าปรับ'}
        className="fixed inset-0 z-[105] bg-[#f5f6fa] dark:bg-slate-950 flex flex-col text-slate-800 dark:text-slate-100"
      >
        {/* Top App Bar matching Image 2 */}
        <header
          className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 px-3"
          style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
        >
          <div className="h-12 max-w-2xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Back' : 'ย้อนกลับ'}
              className="w-10 h-10 rounded-full flex items-center justify-center active:bg-slate-100 dark:active:bg-slate-800 transition-colors cursor-pointer"
              style={{ color: resolvedAccent }}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2
              className="text-[17px] font-bold tracking-tight text-center truncate"
              style={{ color: resolvedAccent }}
            >
              {isEn ? 'Library Fine Invoice' : 'ใบแจ้งชำระค่าปรับ'}
            </h2>
            {showPrintButton ? (
              <button
                type="button"
                onClick={() => printOpacFineInvoiceSlip(fine, member, documentSettings, isEn)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isEn ? 'Print Slip' : 'พิมพ์สลิป'}</span>
              </button>
            ) : (
              <span className="w-10 h-10 shrink-0" aria-hidden="true" />
            )}
          </div>
        </header>

        {/* Centered Paper Invoice Card matching Image 2 */}
        <div
          className="flex-1 overflow-y-auto px-4 pt-4"
          style={{ paddingBottom: 'max(2rem, env(safe-area-inset-bottom))' }}
        >
          <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 rounded-2xl shadow-[0_4px_20px_rgba(15,23,42,0.06)] border border-slate-100 dark:border-slate-800 px-5 sm:px-6 py-6">
            <DocumentLetterhead settings={documentSettings} isEn={isEn} />

            {/* Member & Invoice Metadata */}
            <div className="mt-5 space-y-1.5 text-[13.5px]">
              {invoice?.noticeNo && (
                <div className="grid grid-cols-[124px_1fr] gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {isEn ? 'Invoice No.' : 'เลขที่ใบแจ้งหนี้'}
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                    {invoice.noticeNo}
                  </span>
                </div>
              )}
              <div className="grid grid-cols-[124px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Full Name' : 'ชื่อ-สกุล'}
                </span>
                <span className="text-slate-700 dark:text-slate-200 break-words">
                  {member.fullName || '-'}
                </span>
              </div>
              <div className="grid grid-cols-[124px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Member ID' : 'รหัสสมาชิก'}
                </span>
                <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                  {member.barcode_nmbr || '-'}
                </span>
              </div>
              <div className="grid grid-cols-[124px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Class / Group' : 'ระดับชั้น / สังกัด'}
                </span>
                <span className="text-slate-700 dark:text-slate-200 break-words">
                  {memberClassDisplay}
                </span>
              </div>
              <div className="grid grid-cols-[124px_1fr] gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {isEn ? 'Type' : 'ประเภท'}
                </span>
                <span className="text-slate-700 dark:text-slate-200">
                  {invoice?.accountCategory || fine.fee_type}
                </span>
              </div>
            </div>

            <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

            {/* Items Section */}
            <h4 className="text-base font-bold text-slate-900 dark:text-white text-center mb-3.5">
              {isEn ? 'Items' : 'รายการ'}
            </h4>
            <div className="space-y-2.5 text-[14px]">
              {lineItems.map((ln, idx) => {
                const desc = String(ln.description || '').trim();
                const prefix = lineItems.length > 1 && !/^\d+\.\s/.test(desc) ? `${idx + 1}. ` : '';
                const isWaivedZero = Number(ln.amount || 0) <= 0.009 && /ลดหย่อน|ยกเว้น/.test(desc);
                return (
                  <div key={`${ln.description}_${idx}`} className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p
                        className={`leading-relaxed break-words ${
                          isWaivedZero
                            ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {prefix}{desc}
                      </p>
                      {ln.barcode && ln.barcode !== '-' && (
                        <p className="text-[11.5px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                          {isEn ? 'Barcode:' : 'บาร์โค้ด:'} {ln.barcode}
                        </p>
                      )}
                    </div>
                    <span
                      className={`font-medium tabular-nums shrink-0 ${
                        isWaivedZero
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {formatAmountNumber(ln.amount)}
                    </span>
                  </div>
                );
              })}

              {waivedAmount > 0 && (
                <div className="flex items-center justify-between gap-3 text-emerald-600 dark:text-emerald-400">
                  <span>{isEn ? 'Total Discount / Waiver' : 'รวมยอดยกเว้น / ลดหย่อนค่าปรับ'}</span>
                  <span className="font-medium tabular-nums">
                    -{formatAmountNumber(waivedAmount)}
                  </span>
                </div>
              )}
            </div>

            {/* Grand Total Row */}
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-[17px] font-bold text-slate-900 dark:text-white">
                {isEn ? 'Total' : 'ทั้งหมด'}
              </span>
              <span
                className={`text-[18px] font-bold tabular-nums ${
                  isFullyPaid
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatAmountNumber(netTotal)}
              </span>
            </div>

            <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

            {/* Payment History Section (Strict: "ใบเสร็จ" appears ONLY when paid in full) */}
            <h4 className="text-base font-bold text-slate-900 dark:text-white text-center mb-3">
              {isEn ? 'Payment History' : 'ประวัติการชำระเงิน'}
            </h4>

            {paidPaymentEntries.length > 0 ? (
              <div className="space-y-1">
                {paidPaymentEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="grid grid-cols-3 items-center gap-2 text-[14px] py-0.5"
                  >
                    <span className="text-slate-700 dark:text-slate-200 tabular-nums">
                      {formatSlashDateAD(entry.paid_at)}
                    </span>
                    <span className="text-center font-medium text-slate-800 dark:text-slate-100 tabular-nums">
                      {formatAmountNumber(entry.amount)}
                    </span>
                    <div className="text-right">
                      {entry.can_view_receipt && entry.receipt && (
                        <button
                          type="button"
                          onClick={() => setSelectedReceipt(entry.receipt || null)}
                          className="inline-flex items-center justify-end min-h-[44px] px-1 text-[14px] font-semibold underline underline-offset-4 cursor-pointer transition-opacity active:opacity-70"
                          style={{ color: resolvedAccent }}
                        >
                          {isEn ? 'Receipt' : 'ใบเสร็จ'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : isPartiallyPaid ? (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 px-3.5 py-2.5 text-center space-y-1">
                <p className="text-[13px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                  {isEn
                    ? `Partially paid: ${formatAmountNumber(paidAmountValue)} THB`
                    : `ชำระแล้วบางส่วน: ${formatAmountNumber(paidAmountValue)} บาท`}
                </p>
                <p className="text-[11.5px] text-amber-700/90 dark:text-amber-400/90">
                  {isEn
                    ? 'Official receipt will be issued once the full balance is paid.'
                    : 'ใบเสร็จรับเงินจะออกให้เมื่อชำระครบเต็มจำนวนตามใบแจ้งหนี้นี้'}
                </p>
              </div>
            ) : (
              <p className="py-2 text-center text-xs text-slate-400 dark:text-slate-500">
                {isFullyPaid
                  ? isEn
                    ? 'No receipt document required (0.00 balance)'
                    : 'ไม่มียอดชำระเงิน (ค่าปรับ 0.00 บาท)'
                  : isEn
                    ? 'No payment recorded yet — receipt will be available after payment'
                    : 'ยังไม่มีประวัติการชำระเงิน (ใบเสร็จจะแสดงเมื่อชำระเงินเรียบร้อยแล้ว)'}
              </p>
            )}

            <hr className="border-t border-slate-800/80 dark:border-slate-600 my-4" />

            {/* Paid So Far (when partially paid) */}
            {isPartiallyPaid && (
              <div className="flex items-center justify-between gap-2 mb-2 text-[14px]">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {isEn ? 'Paid Amount' : 'ยอดชำระแล้ว'}
                </span>
                <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                  {formatAmountNumber(paidAmountValue)}
                </span>
              </div>
            )}

            {/* Remaining Balance */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[17px] font-bold text-slate-900 dark:text-white">
                {isEn ? 'Remaining Balance' : 'ยอดคงเหลือ'}
              </span>
              <span
                className={`text-[18px] font-bold tabular-nums ${
                  remainingAmount <= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatAmountNumber(remainingAmount)}
              </span>
            </div>

            {dueDateDisplay && (
              <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {isEn ? 'Payment Due Date:' : 'วันครบกำหนดชำระ:'}{' '}
                {formatSlashDateAD(dueDateDisplay)}
              </p>
            )}

            {!isFullyPaid && fine.source === 'active_overdue' && (() => {
              const rateMatch = String(fine.book_detail || '').match(/฿\s*([\d,]+(?:\.\d+)?)\s*\/\s*วัน/);
              const dailyRateText = rateMatch?.[1] || '1';
              return (
                <div className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3.5 py-2.5 text-center">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300 leading-relaxed">
                    {isEn
                      ? `Note: The overdue fine will increase by ${dailyRateText} THB per book per day until the book is returned.`
                      : `หมายเหตุ: ค่าปรับจะเพิ่มวันละ ${dailyRateText} บาทต่อเล่ม จนกว่าจะทำการคืนหนังสือ`}
                  </p>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Receipt Popup Modal (Image 3) */}
      <OpacMemberFineReceiptModal
        receipt={selectedReceipt}
        documentSettings={documentSettings}
        resolvedAccent={resolvedAccent}
        isEn={isEn}
        onClose={() => setSelectedReceipt(null)}
      />
    </>,
    document.body
  );
};

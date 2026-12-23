import {
  BillingNoticeBookItem,
  BillingNoticeInvoice,
  BillingReasonType,
  FinancialReceipt,
  formatThb
} from '../../types/acquisitionFinance';
import {
  buildLibraryContactLine,
  buildPdfGoogleFontsLinks,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from '../../utils/libraryDocumentSettings';
import { loadFinanceReportSettingsSync } from '../../types/financeReportSettings';
import {
  enrichReceiptItemsWithLinkedNotice,
  extractBarcodeFromAccountDesc,
  getNoticeDisplayTypeLabel
} from '../../utils/lostBookBillingRules';

const THAI_DIGITS = ['๐', '๑', '๒', '๓', '๔', '๕', '๖', '๗', '๘', '๙'];

export function toThaiDigits(val: string | number | undefined | null): string {
  return String(val ?? '').replace(/\d/g, d => THAI_DIGITS[Number(d)] ?? d);
}

export function escapeHtml(raw: string | number | undefined | null): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = isoDate ? new Date(isoDate) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSlashDate(iso?: string, useThaiDigits = false): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return useThaiDigits ? toThaiDigits(iso) : iso;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear() + 543;
  const str = `${day}/${month}/${year}`;
  return useThaiDigits ? toThaiDigits(str) : str;
}

export function formatThaiDateLong(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const months = [
    'มกราคม',
    'กุมภาพันธ์',
    'มีนาคม',
    'เมษายน',
    'พฤษภาคม',
    'มิถุนายน',
    'กรกฎาคม',
    'สิงหาคม',
    'กันยายน',
    'ตุลาคม',
    'พฤศจิกายน',
    'ธันวาคม'
  ];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543}`;
}

export function formatThaiDateShort(iso?: string, useThaiDigits = true): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return useThaiDigits ? toThaiDigits(iso) : iso;
  const shortMonths = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.'
  ];
  const raw = `${d.getDate()} ${shortMonths[d.getMonth()]} ${d.getFullYear() + 543}`;
  return useThaiDigits ? toThaiDigits(raw) : raw;
}

function getBaseHrefTag(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `<base href="${escapeHtml(window.location.origin)}/" />`;
  }
  return '';
}

export function formatThaiDateTimeLong(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatThaiDateLong(iso)} เวลา ${hh}:${mm} น.`;
}

export function numberToThaiBahtText(amount: number): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return 'ศูนย์บาทถ้วน';
  const units = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];
  const digits = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];

  const readSection = (n: number): string => {
    const s = String(n);
    let out = '';
    const len = s.length;
    for (let i = 0; i < len; i++) {
      const d = Number(s[i]);
      const pos = len - 1 - i;
      if (d === 0) continue;
      if (pos === 1 && d === 2) {
        out += 'ยี่สิบ';
      } else if (pos === 1 && d === 1) {
        out += 'สิบ';
      } else if (pos === 0 && d === 1 && len > 1) {
        out += 'เอ็ด';
      } else {
        out += digits[d] + units[pos];
      }
    }
    return out;
  };

  const fixed = num.toFixed(2);
  const [intPartStr, decPartStr] = fixed.split('.');
  const intPart = parseInt(intPartStr, 10);
  const decPart = parseInt(decPartStr, 10);

  let bahtText = '';
  if (intPart === 0) {
    bahtText = 'ศูนย์บาท';
  } else {
    const millions = Math.floor(intPart / 1000000);
    const remainder = intPart % 1000000;
    if (millions > 0) {
      bahtText += `${readSection(millions)}ล้าน`;
    }
    if (remainder > 0) {
      bahtText += readSection(remainder);
    }
    bahtText += 'บาท';
  }

  if (decPart === 0) {
    return `${bahtText}ถ้วน`;
  }
  return `${bahtText}${readSection(decPart)}สตางค์`;
}

export function getLibraryBrandingInfo(): {
  schoolThai: string;
  addressThai: string;
  taxId: string;
  libraryTitle: string;
  logoUrl: string;
  phone: string;
  lineId: string;
  email: string;
  contactLine: string;
  taxOrInstId: string;
  pdfFontFamily: string;
  pdfFontSize: number;
} {
  const s = getLibraryDocumentSettings();
  return {
    schoolThai: s.institutionName,
    addressThai: s.address,
    taxId: s.taxId,
    libraryTitle: s.libraryDisplayLine,
    logoUrl: s.headerLogoUrl,
    phone: s.phone,
    lineId: s.lineId,
    email: s.email,
    contactLine: buildLibraryContactLine(s, { includeTaxId: true }),
    taxOrInstId: s.taxOrInstId,
    pdfFontFamily: s.pdfFontFamily,
    pdfFontSize: s.pdfFontSize
  };
}

export interface NoticeTemplateMeta {
  docTitle: string;
  docTitleEn: string;
  docSubtitle: string;
  topNotice: string;
  shortLabel: string;
}

export const NOTICE_TEMPLATE_META: Record<BillingReasonType, NoticeTemplateMeta> = {
  damaged_lost: {
    docTitle: 'ใบแจ้งหนังสือสูญหายหรือชำรุด',
    docTitleEn: 'LOST / DAMAGED RESOURCE NOTICE',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'โปรดตรวจสอบรายละเอียด เลือกแนวทางชดใช้ และส่งคืนเอกสารพร้อมชำระเงินที่เคาน์เตอร์ห้องสมุด',
    shortLabel: 'ใบแจ้งหนังสือสูญหายหรือชำรุด'
  },
  overdue_14_warning: {
    docTitle: 'ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน',
    docTitleEn: 'OVERDUE RETURN NOTICE (OVER 14 DAYS)',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'โปรดนำทรัพยากรสารสนเทศมาส่งคืนห้องสมุดภายในกำหนด หรือติดต่อเคาน์เตอร์ห้องสมุดเพื่อดำเนินการตามระเบียบ',
    shortLabel: 'ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน'
  },
  overdue_fine: {
    docTitle: 'ใบแจ้งค่าปรับค้างส่งทรัพยากรสารสนเทศเกินกำหนด',
    docTitleEn: 'OVERDUE FINE BILLING NOTICE',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'กรุณานำใบแจ้งค่าปรับฉบับนี้มาติดต่อชำระเงินที่เคาน์เตอร์บริการห้องสมุด (ไม่มีค่าดำเนินการเพิ่มเติม)',
    shortLabel: 'ใบแจ้งค่าปรับค้างส่งเกินกำหนด'
  },
  membership_fee: {
    docTitle: 'ใบแจ้งชำระค่าธรรมเนียมสมัคร / ต่ออายุสมาชิกห้องสมุด',
    docTitleEn: 'MEMBERSHIP FEE INVOICE',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'กรุณานำใบแจ้งฉบับนี้มาชำระค่าธรรมเนียมที่เคาน์เตอร์งานทะเบียนสมาชิกห้องสมุด',
    shortLabel: 'ใบแจ้งค่าธรรมเนียมสมาชิก'
  },
  printing_service: {
    docTitle: 'ใบแจ้งค่าบริการถ่ายเอกสาร / พิมพ์งานสารสนเทศ',
    docTitleEn: 'LIBRARY SERVICE INVOICE',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'กรุณาชำระค่าบริการที่เคาน์เตอร์ห้องสมุดและขอรับใบเสร็จรับเงินไว้เป็นหลักฐาน',
    shortLabel: 'ใบแจ้งค่าบริการถ่ายเอกสาร/พิมพ์งาน'
  },
  other: {
    docTitle: 'ใบแจ้งหนี้ / ใบแจ้งค่าบริการห้องสมุด',
    docTitleEn: 'LIBRARY BILLING INVOICE',
    docSubtitle: 'ห้องสมุดอิกเราะอุ (IAB Iqra Library)',
    topNotice: 'กรุณานำใบแจ้งหนี้ฉบับนี้มาติดต่อชำระเงินที่เคาน์เตอร์บริการห้องสมุดภายในวันครบกำหนด',
    shortLabel: 'ใบแจ้งหนี้ / ค่าบริการห้องสมุด'
  }
};

function getEffectiveBooks(notice: BillingNoticeInvoice): BillingNoticeBookItem[] {
  if (Array.isArray(notice.books) && notice.books.length > 0) {
    return notice.books;
  }
  if (
    notice.bookTitle ||
    notice.reasonType === 'damaged_lost' ||
    notice.reasonType === 'overdue_14_warning' ||
    notice.reasonType === 'overdue_fine'
  ) {
    const fallbackPrice =
      notice.bookReplacementAmount !== undefined
        ? Number(notice.bookReplacementAmount)
        : notice.reasonType === 'damaged_lost' || notice.reasonType === 'overdue_14_warning'
        ? Math.max(
            0,
            Number(notice.originalAmount || 0) -
              Number(notice.overdueFineAmount || 0) -
              Number(notice.processingFee ?? loadFinanceReportSettingsSync().defaultProcessingFee)
          )
        : 0;
    return [
      {
        barcode: '-',
        title: notice.bookTitle || notice.description || 'ทรัพยากรสารสนเทศห้องสมุด',
        author: '',
        isbn: '-',
        publisher: '-',
        publicationYear: '-',
        price: fallbackPrice,
        dueDate: notice.dueDate,
        overdueDays: Number(notice.overdueDays || 0),
        overdueFine: Number(
          notice.overdueFineAmount || (notice.reasonType === 'overdue_fine' ? notice.netAmount : 0)
        )
      }
    ];
  }
  return [];
}

function getModernDocumentBaseCss(): string {
  const s = getLibraryDocumentSettings();
  const fontStack = resolvePdfFontStack(s.pdfFontFamily);
  const m = computeDocumentFontMetrics(s.pdfFontSize);
  return `
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 12mm 14mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: ${fontStack};
      color: #0f172a;
      background: #ffffff;
      font-size: ${m.bodyPx}px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page-a4 {
      width: 100%;
      max-width: 182mm;
      margin: 0 auto;
      position: relative;
    }
    .accent-bar {
      height: 5px;
      background: linear-gradient(90deg, #0f172a 0%, #1e40af 55%, #0ea5e9 100%);
      border-radius: 3px;
      margin-bottom: 14px;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 1.5px solid #e2e8f0;
    }
    .org-block {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      flex: 1;
    }
    .org-logo {
      width: 58px;
      height: 58px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .org-name-th {
      font-size: ${m.institutionPx}px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.25;
    }
    .org-lib {
      font-size: ${m.libraryPx}px;
      font-weight: 600;
      color: #1e40af;
      margin-top: 1px;
    }
    .org-sub {
      font-size: ${m.subPx}px;
      color: #475569;
      margin-top: 2px;
      line-height: 1.4;
    }
    .doc-title-block {
      text-align: right;
      min-width: 215px;
    }
    .doc-badge {
      display: inline-block;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 2px 9px;
      border-radius: 4px;
      background: #eff6ff;
      color: #1d4ed8;
      border: 1px solid #bfdbfe;
      margin-bottom: 5px;
    }
    .doc-badge-official {
      background: #0f172a;
      color: #ffffff;
      border-color: #0f172a;
    }
    .doc-badge-void {
      background: #fef2f2;
      color: #dc2626;
      border-color: #fecaca;
    }
    .doc-title-th {
      font-size: 17px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.25;
    }
    .doc-title-en {
      font-size: 10px;
      font-weight: 600;
      color: #64748b;
      letter-spacing: 0.06em;
      margin-top: 2px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1.35fr 1fr;
      gap: 12px;
      margin-top: 14px;
    }
    .card-box {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 11px 14px;
      background: #f8fafc;
    }
    .card-box-white {
      background: #ffffff;
    }
    .card-label {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      margin-bottom: 7px;
    }
    .kv-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 12.2px;
      margin-bottom: 3px;
    }
    .kv-row:last-child { margin-bottom: 0; }
    .kv-key { color: #64748b; white-space: nowrap; }
    .kv-val { color: #0f172a; font-weight: 600; text-align: right; }
    .kv-val-mono { font-family: 'JetBrains Mono', 'Consolas', monospace; font-variant-numeric: tabular-nums; }
    .bill-to-name {
      font-size: 14.5px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .bill-to-line {
      font-size: 12.2px;
      color: #334155;
      margin-bottom: 2px;
    }
    .section-title {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      margin: 14px 0 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .section-title-sub {
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
    }
    table.std-tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
    }
    table.std-tbl th {
      background: #f1f5f9;
      color: #1e293b;
      font-weight: 700;
      padding: 8px 8px;
      border-bottom: 1.5px solid #94a3b8;
      border-right: 1px solid #e2e8f0;
      text-align: center;
      font-size: 11.5px;
    }
    table.std-tbl th:last-child, table.std-tbl td:last-child { border-right: none; }
    table.std-tbl td {
      padding: 7px 8px;
      border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    table.std-tbl tbody tr:nth-child(even) { background: #fafcff; }
    table.std-tbl td.c { text-align: center; }
    table.std-tbl td.l { text-align: left; }
    table.std-tbl td.r { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: 'JetBrains Mono', 'Consolas', monospace; font-variant-numeric: tabular-nums; }
    .book-thumb {
      width: 36px;
      height: 50px;
      object-fit: cover;
      border-radius: 3px;
      border: 1px solid #cbd5e1;
      display: block;
      margin: 0 auto;
    }
    .book-thumb-empty {
      width: 36px;
      height: 50px;
      border-radius: 3px;
      border: 1px dashed #cbd5e1;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 8.5px;
      color: #94a3b8;
      margin: 0 auto;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
      gap: 14px;
      margin-top: 12px;
      align-items: start;
    }
    .bahttext-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #1e40af;
      border-radius: 6px;
      padding: 9px 12px;
      font-size: 12.2px;
    }
    .bahttext-label {
      font-size: 10.5px;
      color: #64748b;
      font-weight: 700;
      margin-bottom: 2px;
    }
    .bahttext-val {
      font-weight: 700;
      color: #0f172a;
      font-size: 13px;
    }
    .totals-box {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 12px;
      font-size: 12.2px;
      border-bottom: 1px solid #f1f5f9;
    }
    .tot-row:last-child { border-bottom: none; }
    .tot-grand {
      background: #0f172a;
      color: #ffffff;
      padding: 9px 12px;
      font-size: 14px;
      font-weight: 700;
    }
    .options-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 9px;
      margin-top: 10px;
    }
    .option-card {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 9px 10px;
      background: #ffffff;
      font-size: 11.2px;
      line-height: 1.5;
    }
    .option-card-head {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 5px;
      font-size: 12px;
      line-height: 1.35;
    }
    .chk-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 15px;
      height: 15px;
      margin-top: 1px;
      border: 1.5px solid #0f172a;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 700;
      flex-shrink: 0;
      background: #ffffff;
    }
    .policy-box {
      margin-top: 11px;
      padding: 9px 13px;
      border-radius: 7px;
      background: #fffbeb;
      border: 1px solid #fde68a;
      font-size: 11.5px;
      color: #78350f;
      line-height: 1.55;
    }
    .policy-box-neutral {
      background: #f8fafc;
      border-color: #cbd5e1;
      color: #334155;
    }
    .sig-row-3 {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 14px;
      margin-top: 24px;
      text-align: center;
      font-size: 12px;
    }
    .sig-row-2 {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 32px;
      margin-top: 28px;
      text-align: center;
      font-size: 12.2px;
    }
    .sig-line {
      border-bottom: 1px dotted #64748b;
      height: 28px;
      margin: 0 12px 5px;
    }
    .sig-name { font-weight: 600; color: #0f172a; }
    .sig-role { font-size: 11px; color: #64748b; margin-top: 1px; }
    .doc-footer-note {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #64748b;
    }
    .void-watermark {
      position: absolute;
      top: 38%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: 56px;
      font-weight: 800;
      color: rgba(220, 38, 38, 0.14);
      border: 6px solid rgba(220, 38, 38, 0.22);
      padding: 8px 32px;
      border-radius: 12px;
      pointer-events: none;
      letter-spacing: 0.14em;
    }
    .pay-channel-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 8px;
      font-size: 11.8px;
      color: #1e293b;
    }
    .pay-channel-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
    }
  `;
}

function renderModernHeaderHtml(params: {
  badgeText: string;
  badgeClass?: string;
  titleTh: string;
  titleEn: string;
  showTaxInfo?: boolean;
}): string {
  const brand = getLibraryBrandingInfo();
  return `
    <div class="accent-bar"></div>
    <div class="doc-header">
      <div class="org-block">
        ${brand.logoUrl ? `<img src="${escapeHtml(brand.logoUrl)}" alt="Logo" class="org-logo" />` : ''}
        <div>
          <div class="org-name-th">${escapeHtml(brand.schoolThai)}</div>
          <div class="org-lib">${escapeHtml(brand.libraryTitle)}</div>
          <div class="org-sub">
            ${brand.addressThai ? `${escapeHtml(brand.addressThai)}<br/>` : ''}
            ${brand.contactLine ? escapeHtml(brand.contactLine) : ''}
            ${params.showTaxInfo && !brand.taxId ? `<br/>เลขทะเบียน/สถานะภาษี: ${escapeHtml(brand.taxOrInstId)}` : ''}
          </div>
        </div>
      </div>
      <div class="doc-title-block">
        <div class="doc-badge ${params.badgeClass || ''}">${escapeHtml(params.badgeText)}</div>
        <div class="doc-title-th">${escapeHtml(params.titleTh)}</div>
        <div class="doc-title-en">${escapeHtml(params.titleEn)}</div>
      </div>
    </div>
  `;
}

function renderDamagedLostModernBody(notice: BillingNoticeInvoice): string {
  const books = getEffectiveBooks(notice);
  const bookCount = Math.max(1, books.length);
  const isLost = (notice.incidentSubtype || 'lost') === 'lost';
  const overdueDays = Number(
    notice.overdueDays ?? books.reduce((s, b) => s + Number(b.overdueDays || 0), 0)
  );
  const overdueFine = Number(
    notice.overdueFineAmount ?? books.reduce((s, b) => s + Number(b.overdueFine || 0), 0)
  );
  const bookPriceSum =
    notice.bookReplacementAmount !== undefined && Number(notice.bookReplacementAmount) > 0
      ? Number(notice.bookReplacementAmount)
      : Number(books.reduce((s, b) => s + Number(b.originalPrice ?? b.price ?? 0), 0).toFixed(2));
  const processingFee =
    notice.processingFee !== undefined
      ? Number(notice.processingFee)
      : loadFinanceReportSettingsSync().defaultProcessingFee;
  const isLostClearWaiver =
    notice.compensationOption === 'replace_book' ||
    notice.compensationOption === 'found_book' ||
    Boolean(notice.processingFeeWaived) ||
    books.some((b) => Boolean(b.waived));

  const waived = isLostClearWaiver ? 0 : Number(notice.waivedAmount || 0);
  const cashTotal =
    bookPriceSum > 0 || processingFee > 0 || overdueFine > 0
      ? Number(Math.max(0, bookPriceSum + overdueFine + processingFee - waived).toFixed(2))
      : Number(notice.originalAmount ?? notice.netAmount ?? 0);

  const isOverdue14Warning = notice.reasonType === 'overdue_14_warning';
  const createdIso = notice.createdAt || new Date().toISOString().slice(0, 10);
  const due3Days = addDaysIso(createdIso, 3);
  const due7Days = addDaysIso(createdIso, 7);
  const due14Days = notice.dueDate || addDaysIso(createdIso, 14);
  const librarian = notice.librarianName || 'บรรณารักษ์ห้องสมุด';
  const categoryLabel = getNoticeDisplayTypeLabel(notice);

  const hasAnyPerBookOverdue = books.some((b) => Number(b.overdueDays || 0) > 0 || Number(b.overdueFine || 0) > 0.009);
  const fallbackSplitBaseDays =
    !hasAnyPerBookOverdue && overdueDays > 0 && books.length > 0 ? Math.floor(overdueDays / books.length) : 0;
  const fallbackSplitExtraDays =
    !hasAnyPerBookOverdue && overdueDays > 0 && books.length > 0
      ? overdueDays - fallbackSplitBaseDays * books.length
      : 0;

  const rowsHtml = books
    .map((b, idx) => {
      const hasCover = Boolean(b.coverImage && String(b.coverImage).trim() && String(b.coverImage).trim() !== '-');
      const thumb = hasCover
        ? `<img src="${escapeHtml(b.coverImage)}" alt="cover" class="book-thumb" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" /><div class="book-thumb-empty" style="display:none;">ไม่มีปก</div>`
        : `<div class="book-thumb-empty">ไม่มีปก</div>`;
      const metaParts = [
        b.author ? `ผู้แต่ง: ${b.author}` : '',
        b.isbn && b.isbn !== '-' ? `ISBN: ${b.isbn}` : '',
        b.publisher && b.publisher !== '-' ? `สนพ. ${b.publisher}` : '',
        b.publicationYear && b.publicationYear !== '-' ? `ปี ${b.publicationYear}` : ''
      ]
        .filter(Boolean)
        .join(' · ');
      const origBookPrice = Number(b.originalPrice ?? b.price ?? 0);
      const bookOverdueDays = hasAnyPerBookOverdue
        ? Math.max(0, Math.floor(Number(b.overdueDays || 0)))
        : books.length === 1
          ? overdueDays
          : fallbackSplitBaseDays + (idx < fallbackSplitExtraDays ? 1 : 0);
      return `
        <tr>
          <td class="c mono">${idx + 1}</td>
          <td class="c">${thumb}</td>
          <td class="c mono" style="font-size:10.5px;">${escapeHtml(b.barcode || '-')}</td>
          <td class="l">
            <div style="font-weight:700;color:#0f172a;">
              ${escapeHtml(b.title)}
            </div>
            ${metaParts ? `<div style="font-size:10px;color:#64748b;margin-top:2px;">${escapeHtml(metaParts)}</div>` : ''}
          </td>
          <td class="c mono" style="font-size:10.5px;">${b.borrowedAt ? escapeHtml(formatSlashDate(b.borrowedAt, false)) : '-'}</td>
          <td class="c mono" style="font-size:10.5px;">${b.dueDate ? escapeHtml(formatSlashDate(b.dueDate, false)) : '-'}</td>
          <td class="c mono" style="font-size:10.5px;${bookOverdueDays > 0 ? 'color:#b91c1c;font-weight:600;' : 'color:#64748b;'}">${bookOverdueDays > 0 ? `${bookOverdueDays} วัน` : '-'}</td>
          <td class="r mono" style="font-weight:700;">
            ${formatThb(origBookPrice)}
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="meta-grid">
      <div class="card-box">
        <div class="card-label">${isOverdue14Warning ? 'ข้อมูลสมาชิกผู้ยืม / Bill To' : 'ข้อมูลสมาชิกผู้แจ้ง / Bill To'}</div>
        <div class="bill-to-name">${escapeHtml(notice.memberName)}</div>
        <div class="bill-to-line">
          รหัสประจำตัวสมาชิก: <strong class="mono">${escapeHtml(notice.memberBarcode)}</strong>
          &nbsp;·&nbsp; ระดับชั้น/หน่วยงาน: <strong>${escapeHtml(notice.memberClass || '-')}</strong>
        </div>
        <div class="bill-to-line">
          ลักษณะเหตุการณ์: <strong>${
            isOverdue14Warning
              ? 'ไม่สามารถนำตัวเล่มมาส่งคืนห้องสมุดภายในวันที่กำหนด เกิน 14 วัน'
              : isLost
              ? 'หนังสือสูญหาย'
              : 'หนังสือชำรุดไม่สามารถคืนในสภาพเดิมได้'
          }</strong> (จำนวน ${bookCount} เล่ม)
        </div>
      </div>

      <div class="card-box card-box-white">
        <div class="card-label">ข้อมูลเอกสาร / Document Info</div>
        <div class="kv-row">
          <span class="kv-key">เลขที่ใบแจ้งหนี้:</span>
          <span class="kv-val kv-val-mono">${escapeHtml(notice.noticeNo)}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">วันที่ออกเอกสาร:</span>
          <span class="kv-val">${escapeHtml(formatThaiDateLong(createdIso))}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">ครบกำหนดชำระ (14 วัน):</span>
          <span class="kv-val" style="color:#b91c1c;">${escapeHtml(formatThaiDateLong(due14Days))}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">หมวดบัญชีรายรับ:</span>
          <span class="kv-val">${escapeHtml(categoryLabel)}</span>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>${
        isOverdue14Warning
          ? '1. รายการทรัพยากรสารสนเทศที่ค้างส่งเกินกำหนด 14 วัน'
          : `1. รายการทรัพยากรสารสนเทศที่${isLost ? 'สูญหาย' : 'ชำรุด'}`
      }</span>
      <span class="section-title-sub">จำนวนทั้งสิ้น ${bookCount} เล่ม</span>
    </div>
    <table class="std-tbl">
      <thead>
        <tr>
          <th style="width:5%;">ลำดับ</th>
          <th style="width:8%;">ปก</th>
          <th style="width:13%;">รหัสบาร์โค้ด</th>
          <th style="width:32%;">ชื่อเรื่อง / รายละเอียดบรรณานุกรม</th>
          <th style="width:11%;">วันที่ยืม</th>
          <th style="width:11%;">วันกำหนดส่ง</th>
          <th style="width:9%;">เกินกำหนด</th>
          <th style="width:11%;">ราคาหนังสือ (฿)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-grid">
      <div class="bahttext-box">
        <div class="bahttext-label">ยอดชดใช้เป็นเงินสุทธิ (ตัวอักษร)</div>
        <div class="bahttext-val">(${escapeHtml(numberToThaiBahtText(cashTotal))})</div>
      </div>

      <div class="totals-box">
        <div class="tot-row">
          <span>รวมราคาหนังสือ (${bookCount} เล่ม)</span>
          <span class="mono" style="font-weight:600;">฿${formatThb(bookPriceSum)}</span>
        </div>
        <div class="tot-row">
          <span>ค่าปรับค้างส่งเกินกำหนด</span>
          <span class="mono" style="font-weight:600;">฿${formatThb(overdueFine)}</span>
        </div>
        <div class="tot-row">
          <span>ค่าดำเนินการจัดการ (กรณีชดใช้เป็นเงิน)</span>
          <span class="mono" style="font-weight:600;">฿${formatThb(processingFee)}</span>
        </div>
        ${
          waived > 0
            ? `<div class="tot-row" style="color:#047857;">
                <span>ส่วนลด / ลดหย่อนค่าปรับ</span>
                <span class="mono" style="font-weight:600;">-฿${formatThb(waived)}</span>
              </div>`
            : ''
        }
        <div class="tot-row tot-grand">
          <span>ยอดชำระสุทธิ</span>
          <span class="mono">฿${formatThb(cashTotal)}</span>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>2. แนวทางการชดใช้ตามระเบียบห้องสมุด</span>
    </div>
    ${
      isOverdue14Warning
        ? `
    <div class="options-grid">
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 1: ต้องการคืนหนังสือเล่มเดิมภายใน 3 วัน ตามกำหนด</span>
        </div>
        <div>
          นำทรัพยากรสารสนเทศมาส่งคืนห้องสมุดในสภาพสมบูรณ์ภายใน 3 วัน
          (<strong>ภายในวันที่ ${escapeHtml(formatThaiDateLong(due3Days))}</strong>)
          พร้อมชำระค่าปรับเกินกำหนด <strong>฿${formatThb(overdueFine)}</strong>
        </div>
      </div>
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 2: หนังสือหาย/ชำรุด ต้องการชำระเงินชดใช้ตามราคาหนังสือ</span>
        </div>
        <div>
          ชำระค่าราคาทรัพยากร (${bookCount} เล่ม) รวมค่าปรับค้างส่งและค่าดำเนินการ ${formatThb(processingFee)} บาท
          เป็นเงินรวมทั้งสิ้น <strong>฿${formatThb(Number((bookPriceSum + overdueFine + processingFee).toFixed(2)))}</strong>
          ภายใน 7 วัน (<strong>ภายในวันที่ ${escapeHtml(formatThaiDateLong(due7Days))}</strong>)
        </div>
      </div>
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 3: หนังสือหาย/ชำรุด ต้องการซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง</span>
        </div>
        <div>
          จัดหาหนังสือชื่อเรื่องเดิมในสภาพสมบูรณ์มาทดแทนจำนวน ${bookCount} เล่ม
          พร้อมชำระค่าปรับเกินกำหนด <strong>฿${formatThb(overdueFine)}</strong>
          ภายใน 14 วัน (<strong>ภายในวันที่ ${escapeHtml(formatThaiDateLong(due14Days))}</strong>)
        </div>
      </div>
    </div>`
        : `
    <div class="options-grid">
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 1: ชำระเงินชดใช้ตามราคาหนังสือ</span>
        </div>
        <div>
          ชำระค่าราคาทรัพยากร (${bookCount} เล่ม) รวมค่าปรับค้างส่งและค่าดำเนินการ ${formatThb(processingFee)} บาท
          เป็นเงินรวมทั้งสิ้น <strong>฿${formatThb(Number((bookPriceSum + overdueFine + processingFee).toFixed(2)))}</strong>
          ภายใน 7 วัน (<strong>ภายในวันที่ ${escapeHtml(formatThaiDateLong(due7Days))}</strong>)
        </div>
      </div>
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 2: ซื้อหนังสือเล่มใหม่มาทดแทนด้วยตนเอง</span>
        </div>
        <div>
          จัดหาหนังสือชื่อเรื่องเดิมในสภาพสมบูรณ์มาทดแทนจำนวน ${bookCount} เล่ม
          พร้อมชำระค่าปรับเกินกำหนด <strong>฿${formatThb(overdueFine)}</strong>
          ภายใน 14 วัน (<strong>ภายในวันที่ ${escapeHtml(formatThaiDateLong(due14Days))}</strong>)
        </div>
      </div>
      <div class="option-card">
        <div class="option-card-head">
          <span class="chk-box"></span>
          <span>กรณีที่ 3: พบหนังสือ</span>
        </div>
        <div>
          นำหนังสือที่แจ้งหายมาส่งคืนห้องสมุดในสภาพสมบูรณ์
          พร้อมชำระค่าปรับเกินกำหนด <strong>฿${formatThb(overdueFine)}</strong>
        </div>
      </div>
    </div>`
    }

    <div class="policy-box">
      <strong>หมายเหตุและเงื่อนไขระเบียบห้องสมุด:</strong>
      ${
        isOverdue14Warning
          ? 'นับจากวันที่ออกเอกสารแจ้งชดใช้ หากไม่นำหนังสือเล่มเดิมมาคืนภายใน 3 วัน หนังสือเล่มดังกล่าวจะถูกปรับสถานะเป็นสูญหาย ผู้ใช้บริการจะต้องดำเนินการซื้อหนังสือเล่มใหม่มาทดแทน หรือชำระเงินชดใช้ตามราคาหนังสือ ทั้งนี้ หากพ้นกำหนด 14 วันแล้ว ยังไม่มีการดำเนินการชดใช้ ห้องสมุดขอสงวนสิทธิ์ระงับสิทธิ์การยืมทรัพยากรทุกประเภท พร้อมคิดค่าปรับล่าช้าวันละ 2.00 บาท จนกว่าจะดำเนินการเสร็จสิ้น'
          : 'นับจากวันที่ออกเอกสารแจ้งชดใช้ครบ 14 วัน หากยังไม่มีการชำระเงินหรือนำหนังสือมาทดแทน ห้องสมุดขอสงวนสิทธิ์งดการยืมทรัพยากรทุกประเภท พร้อมคิดค่าปรับชดใช้ล่าช้าวันละ 2.00 บาท จนกว่าจะดำเนินการเสร็จสิ้น'
      }
    </div>

    <div class="sig-row-3">
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( .................................................. )</div>
        <div class="sig-role">ผู้ปกครอง / ผู้รับทราบ</div>
      </div>
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(notice.memberName)} )</div>
        <div class="sig-role">${
          isOverdue14Warning
            ? 'ผู้ยืมทรัพยากรสารสนเทศ'
            : isLost
            ? 'ผู้แจ้งหนังสือหาย'
            : 'ผู้แจ้งหนังสือชำรุด'
        }</div>
      </div>
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(librarian)} )</div>
        <div class="sig-role">บรรณารักษ์ / เจ้าหน้าที่ห้องสมุด</div>
      </div>
    </div>
  `;
}

function renderStandardInvoiceModernBody(notice: BillingNoticeInvoice): string {
  const createdIso = notice.createdAt || new Date().toISOString().slice(0, 10);
  const librarian = notice.librarianName || 'บรรณารักษ์ห้องสมุด';
  const categoryLabel =
    notice.accountCategory ||
    NOTICE_TEMPLATE_META[notice.reasonType]?.shortLabel ||
    'ค่าบริการห้องสมุด';
  const books = notice.reasonType === 'overdue_fine' ? getEffectiveBooks(notice) : [];
  const totalDays = Number(
    notice.overdueDays ?? books.reduce((s, b) => s + Number(b.overdueDays || 0), 0)
  );

  let tableHeadHtml = '';
  let tableRowsHtml = '';

  if (notice.reasonType === 'overdue_fine') {
    tableHeadHtml = `
      <tr>
        <th style="width:6%;">ลำดับ</th>
        <th style="width:9%;">ปก</th>
        <th style="width:15%;">รหัสบาร์โค้ด</th>
        <th style="width:34%;">ชื่อเรื่อง / รายละเอียดค่าปรับ</th>
        <th style="width:13%;">กำหนดส่ง</th>
        <th style="width:10%;">เกินกำหนด</th>
        <th style="width:13%;">จำนวนเงิน (฿)</th>
      </tr>
    `;
    tableRowsHtml =
      books.length > 0
        ? books
            .map((b, idx) => {
              const titleAuthor = b.author ? `${b.title} / ${b.author}` : b.title;
              const fineVal = Number(b.overdueFine || (books.length === 1 ? notice.originalAmount : 0));
              const hasCover = Boolean(b.coverImage && String(b.coverImage).trim() && String(b.coverImage).trim() !== '-');
              const thumb = hasCover
                ? `<img src="${escapeHtml(b.coverImage)}" alt="cover" class="book-thumb" onerror="this.style.display='none';if(this.nextElementSibling){this.nextElementSibling.style.display='flex';}" /><div class="book-thumb-empty" style="display:none;">ไม่มีปก</div>`
                : `<div class="book-thumb-empty">ไม่มีปก</div>`;
              return `
                <tr>
                  <td class="c mono">${idx + 1}</td>
                  <td class="c">${thumb}</td>
                  <td class="c mono" style="font-size:11px;">${escapeHtml(b.barcode || '-')}</td>
                  <td class="l" style="font-weight:600;">${escapeHtml(titleAuthor)}</td>
                  <td class="c mono" style="font-size:11px;">${b.dueDate ? escapeHtml(formatSlashDate(b.dueDate, false)) : '-'}</td>
                  <td class="c mono">${Number(b.overdueDays || (books.length === 1 ? totalDays : 0))} วัน</td>
                  <td class="r mono" style="font-weight:700;">${formatThb(fineVal)}</td>
                </tr>
              `;
            })
            .join('')
        : `
          <tr>
            <td class="c mono">1</td>
            <td class="c"><div class="book-thumb-empty">ไม่มีปก</div></td>
            <td class="c mono" style="font-size:11px;">${escapeHtml(extractBarcodeFromAccountDesc(notice.description || '') || '-')}</td>
            <td class="l" style="font-weight:600;">${escapeHtml(notice.description)}</td>
            <td class="c mono">${escapeHtml(formatSlashDate(notice.dueDate, false))}</td>
            <td class="c mono">${totalDays} วัน</td>
            <td class="r mono" style="font-weight:700;">${formatThb(notice.originalAmount)}</td>
          </tr>
        `;
  } else if (notice.reasonType === 'printing_service') {
    const qty = Number(notice.serviceQuantity || 1);
    const unitLabel = notice.serviceUnitLabel || 'แผ่น';
    const unitPrice =
      notice.serviceUnitPrice !== undefined && Number(notice.serviceUnitPrice) > 0
        ? Number(notice.serviceUnitPrice)
        : Number((Number(notice.originalAmount || 0) / Math.max(1, qty)).toFixed(2));
    tableHeadHtml = `
      <tr>
        <th style="width:8%;">ลำดับ</th>
        <th style="width:46%;">รายการค่าบริการ</th>
        <th style="width:15%;">จำนวน</th>
        <th style="width:15%;">ราคา/หน่วย (฿)</th>
        <th style="width:16%;">จำนวนเงิน (฿)</th>
      </tr>
    `;
    tableRowsHtml = `
      <tr>
        <td class="c mono">1</td>
        <td class="l">
          <div style="font-weight:600;">${escapeHtml(notice.description || 'ค่าบริการถ่ายเอกสาร / พิมพ์งาน')}</div>
          ${notice.bookTitle ? `<div style="font-size:10.5px;color:#64748b;">อ้างอิง: ${escapeHtml(notice.bookTitle)}</div>` : ''}
        </td>
        <td class="c mono">${qty} ${escapeHtml(unitLabel)}</td>
        <td class="r mono">${formatThb(unitPrice)}</td>
        <td class="r mono" style="font-weight:700;">${formatThb(notice.originalAmount)}</td>
      </tr>
    `;
  } else {
    const extraColLabel =
      notice.reasonType === 'membership_fee' ? 'รอบระยะเวลาสมาชิก' : 'หมวดหมู่บัญชี';
    const extraColVal =
      notice.reasonType === 'membership_fee'
        ? notice.membershipPeriodLabel || `ปีการศึกษา ${new Date(createdIso).getFullYear() + 543}`
        : categoryLabel;
    tableHeadHtml = `
      <tr>
        <th style="width:8%;">ลำดับ</th>
        <th style="width:48%;">รายละเอียดรายการ</th>
        <th style="width:26%;">${escapeHtml(extraColLabel)}</th>
        <th style="width:18%;">จำนวนเงิน (฿)</th>
      </tr>
    `;
    tableRowsHtml = `
      <tr>
        <td class="c mono">1</td>
        <td class="l">
          <div style="font-weight:600;">${escapeHtml(notice.description || categoryLabel)}</div>
          ${notice.bookTitle ? `<div style="font-size:10.5px;color:#64748b;">อ้างอิง: ${escapeHtml(notice.bookTitle)}</div>` : ''}
        </td>
        <td class="c">${escapeHtml(extraColVal)}</td>
        <td class="r mono" style="font-weight:700;">${formatThb(notice.originalAmount)}</td>
      </tr>
    `;
  }

  const noteText =
    notice.reasonType === 'overdue_fine'
      ? `ค่าปรับค้างส่งเกินกำหนดไม่มีค่าดำเนินการเพิ่มเติม กรุณาติดต่อชำระเงินได้ที่เคาน์เตอร์ห้องสมุด (รองรับเงินสด โอนเงิน และ QR Payment) ภายในวันที่ ${formatThaiDateLong(notice.dueDate)} หากพ้นกำหนดห้องสมุดขอสงวนสิทธิ์ระงับการยืมชั่วคราว`
      : notice.reasonType === 'membership_fee'
      ? 'เมื่อชำระค่าธรรมเนียมเรียบร้อยแล้ว สมาชิกสามารถใช้สิทธิ์ยืม-คืนทรัพยากรสารสนเทศและบริการห้องสมุดได้ทันที กรุณาขอรับใบเสร็จรับเงินไว้เป็นหลักฐาน'
      : `กรุณานำใบแจ้งหนี้ฉบับนี้มาชำระเงินที่เคาน์เตอร์บริการห้องสมุด (เงินสด / โอนธนาคาร / QR Payment) ภายในวันที่ ${formatThaiDateLong(notice.dueDate)}`;

  return `
    <div class="meta-grid">
      <div class="card-box">
        <div class="card-label">ข้อมูลผู้รับใบแจ้งหนี้ / Bill To</div>
        <div class="bill-to-name">${escapeHtml(notice.memberName)}</div>
        <div class="bill-to-line">
          รหัสสมาชิก / อ้างอิง: <strong class="mono">${escapeHtml(notice.memberBarcode)}</strong>
        </div>
        <div class="bill-to-line">
          ระดับชั้น / หน่วยงาน: <strong>${escapeHtml(notice.memberClass || '-')}</strong>
        </div>
        <div class="bill-to-line">
          หมวดหมู่บัญชี (รายรับ): <strong>${escapeHtml(categoryLabel)}</strong>
        </div>
      </div>

      <div class="card-box card-box-white">
        <div class="card-label">รายละเอียดเอกสาร / Invoice Details</div>
        <div class="kv-row">
          <span class="kv-key">เลขที่ใบแจ้งหนี้:</span>
          <span class="kv-val kv-val-mono">${escapeHtml(notice.noticeNo)}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">วันที่ออกเอกสาร:</span>
          <span class="kv-val">${escapeHtml(formatThaiDateLong(createdIso))}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">ครบกำหนดชำระ (14 วัน):</span>
          <span class="kv-val" style="color:#b91c1c;">${escapeHtml(formatThaiDateLong(notice.dueDate || addDaysIso(createdIso, 14)))}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">สถานะการชำระ:</span>
          <span class="kv-val">${notice.status === 'paid' ? 'ชำระแล้ว' : notice.status === 'waived' ? 'ยกเว้นแล้ว' : 'รอชำระเงิน'}</span>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>รายการแจ้งชำระเงิน</span>
      <span class="section-title-sub">สกุลเงิน: บาท (THB)</span>
    </div>
    <table class="std-tbl">
      <thead>${tableHeadHtml}</thead>
      <tbody>${tableRowsHtml}</tbody>
    </table>

    <div class="summary-grid">
      <div class="bahttext-box">
        <div class="bahttext-label">จำนวนเงินสุทธิ (ตัวอักษร / Amount in Words)</div>
        <div class="bahttext-val">(${escapeHtml(numberToThaiBahtText(notice.netAmount))})</div>
        <div style="font-size:11px;color:#475569;margin-top:5px;">
          ช่องทางรับชำระ: เงินสด · โอนเงินธนาคาร · QR Payment ณ เคาน์เตอร์ห้องสมุด
          ${(() => {
            const fs = loadFinanceReportSettingsSync();
            const parts: string[] = [];
            if (fs.bankName) parts.push(`ธนาคาร: ${escapeHtml(fs.bankName)}`);
            if (fs.bankAccountNo) parts.push(`เลขบัญชี: ${escapeHtml(fs.bankAccountNo)}`);
            if (fs.bankAccountName) parts.push(`ชื่อบัญชี: ${escapeHtml(fs.bankAccountName)}`);
            if (fs.promptPayId) parts.push(`พร้อมเพย์: ${escapeHtml(fs.promptPayId)}`);
            return parts.length > 0 ? `<br/><strong>ข้อมูลโอนชำระ:</strong> ${parts.join(' · ')}` : '';
          })()}
        </div>
      </div>

      <div class="totals-box">
        <div class="tot-row">
          <span>รวมเป็นเงิน (Subtotal)</span>
          <span class="mono" style="font-weight:600;">฿${formatThb(notice.originalAmount)}</span>
        </div>
        ${
          Number(notice.waivedAmount || 0) > 0
            ? `<div class="tot-row" style="color:#047857;">
                <span>ส่วนลด / ลดหย่อน (${escapeHtml(notice.waiverReason || 'อนุมัติลดหย่อน')})</span>
                <span class="mono" style="font-weight:600;">-฿${formatThb(notice.waivedAmount)}</span>
              </div>`
            : ''
        }
        <div class="tot-row">
          <span>ค่าดำเนินการเพิ่มเติม</span>
          <span class="mono">฿0.00</span>
        </div>
        <div class="tot-row tot-grand">
          <span>ยอดชำระสุทธิ (Total Due)</span>
          <span class="mono">฿${formatThb(notice.netAmount)}</span>
        </div>
      </div>
    </div>

    <div class="policy-box policy-box-neutral">
      <strong>เงื่อนไขและคำแนะนำในการชำระเงิน:</strong> ${escapeHtml(noteText)}
    </div>

    <div class="sig-row-2">
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(notice.memberName)} )</div>
        <div class="sig-role">ผู้รับใบแจ้งหนี้ / ผู้ปกครอง</div>
      </div>
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(librarian)} )</div>
        <div class="sig-role">บรรณารักษ์ / เจ้าหน้าที่ผู้จัดทำเอกสาร</div>
      </div>
    </div>
  `;
}

export function buildBillingNoticeA4Html(notice: BillingNoticeInvoice): string {
  const meta = NOTICE_TEMPLATE_META[notice.reasonType] || NOTICE_TEMPLATE_META.other;
  const bodyContent =
    notice.reasonType === 'damaged_lost' || notice.reasonType === 'overdue_14_warning'
      ? renderDamagedLostModernBody(notice)
      : renderStandardInvoiceModernBody(notice);

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>${escapeHtml(meta.docTitle)} - ${escapeHtml(notice.noticeNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>${getModernDocumentBaseCss()}</style>
</head>
<body>
  <div class="page-a4">
    ${renderModernHeaderHtml({
      badgeText: notice.accountCategory || meta.shortLabel,
      titleTh: meta.docTitle,
      titleEn: meta.docTitleEn,
      showTaxInfo: false
    })}
    ${bodyContent}
    <div class="doc-footer-note">
      <span>${escapeHtml(loadFinanceReportSettingsSync().noticeFooterNote || meta.topNotice)}</span>
      <span>พิมพ์เมื่อ ${escapeHtml(formatThaiDateLong(new Date().toISOString()))}</span>
    </div>
  </div>
</body>
</html>`;
}

export function buildBillingNoticesBatchA4Html(notices: BillingNoticeInvoice[]): string {
  const validNotices = Array.isArray(notices) ? notices.filter(Boolean) : [];
  const printedAtLabel = formatThaiDateLong(new Date().toISOString());
  const defaultFooter = loadFinanceReportSettingsSync().noticeFooterNote;

  const pagesHtml = validNotices
    .map((notice) => {
      const meta = NOTICE_TEMPLATE_META[notice.reasonType] || NOTICE_TEMPLATE_META.other;
      const bodyContent =
        notice.reasonType === 'damaged_lost' || notice.reasonType === 'overdue_14_warning'
          ? renderDamagedLostModernBody(notice)
          : renderStandardInvoiceModernBody(notice);
      return `
  <div class="page-a4 batch-notice-page">
    ${renderModernHeaderHtml({
      badgeText: notice.accountCategory || meta.shortLabel,
      titleTh: meta.docTitle,
      titleEn: meta.docTitleEn,
      showTaxInfo: false
    })}
    ${bodyContent}
    <div class="doc-footer-note">
      <span>${escapeHtml(defaultFooter || meta.topNotice)}</span>
      <span>พิมพ์เมื่อ ${escapeHtml(printedAtLabel)}</span>
    </div>
  </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>พิมพ์ใบแจ้งส่งคืนหนังสือเกินกำหนด 14 วัน (${validNotices.length} ฉบับ)</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    ${getModernDocumentBaseCss()}
    .batch-notice-page {
      page-break-after: always;
      break-after: page;
    }
    .batch-notice-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    @media screen {
      .batch-notice-page {
        margin-bottom: 18px;
      }
    }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}

function getEnvelopeSubjectText(notice: BillingNoticeInvoice): string {
  if (notice.reasonType === 'overdue_14_warning') {
    return 'แจ้งส่งคืนหนังสือเกินกำหนด 14 วัน';
  }
  if (notice.reasonType === 'damaged_lost') {
    return notice.incidentSubtype === 'damaged'
      ? 'แจ้งชดใช้ค่าปรับหนังสือชำรุด'
      : 'แจ้งชดใช้ค่าปรับหนังสือหาย';
  }
  if (notice.reasonType === 'overdue_fine') {
    return 'แจ้งชำระค่าปรับค้างส่งเกินกำหนด';
  }
  if (notice.reasonType === 'membership_fee') {
    return 'แจ้งชำระค่าธรรมเนียมสมาชิกห้องสมุด';
  }
  if (notice.reasonType === 'printing_service') {
    return 'แจ้งชำระค่าบริการถ่ายเอกสาร / พิมพ์งาน';
  }
  return notice.accountCategory ? `แจ้งชำระ${notice.accountCategory}` : 'แจ้งชำระค่าบริการห้องสมุด';
}

function getEnvelopeSalutationText(notice: BillingNoticeInvoice): string {
  const cls = String(notice.memberClass || '');
  const name = String(notice.memberName || '').trim();
  const isStaffOrTeacher = /ครู|อาจารย์|บุคลากร|เจ้าหน้าที่|ผู้บริหาร|ภายนอก/.test(cls);
  if (isStaffOrTeacher) {
    return name;
  }
  return `ผู้ปกครอง${name}`;
}

function renderEnvelopeInnerHtml(notice: BillingNoticeInvoice): string {
  const brand = getLibraryBrandingInfo();
  const createdIso = notice.createdAt || new Date().toISOString().slice(0, 10);
  const dueIso = notice.dueDate || addDaysIso(createdIso, 14);
  const salutation = getEnvelopeSalutationText(notice);
  const subject = getEnvelopeSubjectText(notice);
  const dueThaiShort = formatThaiDateShort(dueIso, true);
  const memberSubLine = [
    notice.memberClass ? notice.memberClass : '',
    notice.memberBarcode && notice.memberBarcode !== '-' ? `รหัสประจำตัว ${notice.memberBarcode}` : ''
  ]
    .filter(Boolean)
    .join(' · ');

  return `
    <div class="env-sheet">
      <div class="env-card">
        <div class="env-top-row">
          <div class="env-brand">
            <img src="${escapeHtml(brand.logoUrl)}" alt="Library Logo" class="env-logo" />
            <div class="env-sender">
              <div class="env-sender-title">${escapeHtml(brand.libraryTitle)}</div>
              <div class="env-sender-sub">${escapeHtml(brand.schoolThai)}</div>
              ${brand.addressThai ? `<div class="env-sender-addr">${escapeHtml(brand.addressThai)}</div>` : ''}
              ${brand.contactLine ? `<div class="env-sender-addr">${escapeHtml(brand.contactLine)}</div>` : ''}
            </div>
          </div>
          <div class="env-ref-box">
            <div class="env-ref-label">เลขที่เอกสารอ้างอิง</div>
            <div class="env-ref-no">${escapeHtml(notice.noticeNo)}</div>
          </div>
        </div>

        <div class="env-center">
          <div class="env-field-row">
            <span class="env-field-label">เรียน</span>
            <div class="env-field-val">
              <div class="env-recipient">${escapeHtml(salutation)}</div>
              ${memberSubLine ? `<div class="env-recipient-sub">${escapeHtml(memberSubLine)}</div>` : ''}
            </div>
          </div>
          <div class="env-field-row" style="margin-top: 10px;">
            <span class="env-field-label">เรื่อง</span>
            <div class="env-field-val">
              <div class="env-subject">${escapeHtml(subject)}</div>
            </div>
          </div>
        </div>

        <div class="env-bottom">
          <div class="env-deadline">(กรุณาดำเนินการภายในวันที่ ${escapeHtml(dueThaiShort)} )</div>
        </div>
      </div>
    </div>
  `;
}

function getEnvelopeCss(): string {
  const s = getLibraryDocumentSettings();
  const fontStack = resolvePdfFontStack(s.pdfFontFamily);
  const m = computeDocumentFontMetrics(s.pdfFontSize);
  return `
    @page {
      size: A4 portrait;
      margin: 14mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: ${fontStack};
      font-size: ${m.bodyPx}px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .env-sheet {
      width: 100%;
      min-height: 258mm;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8mm 0;
    }
    .env-card {
      width: 100%;
      max-width: 182mm;
      min-height: 112mm;
      border: 1px dashed #cbd5e1;
      border-radius: 6px;
      padding: 12mm 14mm 10mm 14mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      background: #ffffff;
    }
    .env-top-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 14px;
    }
    .env-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .env-logo {
      height: 54px;
      width: auto;
      object-fit: contain;
      flex-shrink: 0;
    }
    .env-sender-title {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
    }
    .env-sender-sub {
      font-size: 12px;
      font-weight: 600;
      color: #334155;
      line-height: 1.3;
    }
    .env-sender-addr {
      font-size: 10.5px;
      color: #64748b;
      line-height: 1.3;
    }
    .env-ref-box {
      text-align: right;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      border-radius: 6px;
      padding: 5px 10px;
      flex-shrink: 0;
    }
    .env-ref-label {
      font-size: 9.5px;
      color: #64748b;
      font-weight: 600;
    }
    .env-ref-no {
      font-size: 12px;
      font-weight: 700;
      color: #1e3a8a;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .env-center {
      margin: 12mm 0 10mm 28mm;
    }
    .env-field-row {
      display: flex;
      align-items: flex-start;
      gap: 14px;
    }
    .env-field-label {
      width: 44px;
      font-size: 17px;
      font-weight: 700;
      color: #0f172a;
      flex-shrink: 0;
      line-height: 1.5;
    }
    .env-field-val {
      flex: 1;
      min-width: 0;
    }
    .env-recipient {
      font-size: 18px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.45;
    }
    .env-recipient-sub {
      font-size: 13px;
      color: #475569;
      margin-top: 2px;
    }
    .env-subject {
      font-size: 17px;
      font-weight: 600;
      color: #1e293b;
      line-height: 1.45;
    }
    .env-bottom {
      display: flex;
      justify-content: flex-end;
      padding-top: 8px;
    }
    .env-deadline {
      font-size: 14px;
      font-weight: 600;
      color: #0f172a;
    }
    @media print {
      .env-card {
        border-color: transparent;
      }
    }
  `;
}

export function buildBillingEnvelopeHtml(notice: BillingNoticeInvoice): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>ใบจ่าหน้าซอง - ${escapeHtml(notice.noticeNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>${getEnvelopeCss()}</style>
</head>
<body>
  ${renderEnvelopeInnerHtml(notice)}
</body>
</html>`;
}

export function buildBillingNoticeWithEnvelopeHtml(notice: BillingNoticeInvoice): string {
  const meta = NOTICE_TEMPLATE_META[notice.reasonType] || NOTICE_TEMPLATE_META.other;
  const bodyContent =
    notice.reasonType === 'damaged_lost'
      ? renderDamagedLostModernBody(notice)
      : renderStandardInvoiceModernBody(notice);

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>${escapeHtml(meta.docTitle)} + ใบจ่าหน้าซอง - ${escapeHtml(notice.noticeNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    ${getModernDocumentBaseCss()}
    ${getEnvelopeCss()}
    .page-break { page-break-before: always; break-before: page; }
  </style>
</head>
<body>
  <div class="page-a4">
    ${renderModernHeaderHtml({
      badgeText: notice.accountCategory || meta.shortLabel,
      titleTh: meta.docTitle,
      titleEn: meta.docTitleEn,
      showTaxInfo: false
    })}
    ${bodyContent}
    <div class="doc-footer-note">
      <span>${escapeHtml(meta.topNotice)}</span>
      <span>พิมพ์เมื่อ ${escapeHtml(formatThaiDateLong(new Date().toISOString()))}</span>
    </div>
  </div>
  <div class="page-break">
    ${renderEnvelopeInnerHtml(notice)}
  </div>
</body>
</html>`;
}

export function buildOfficialReceiptA4Html(
  receipt: FinancialReceipt,
  linkedNotice?: BillingNoticeInvoice
): string {
  const isVoided = receipt.status === 'voided';
  const isEReceipt = receipt.format === 'e_receipt';
  const titleTh = isEReceipt ? 'ใบเสร็จรับเงินอิเล็กทรอนิกส์' : 'ใบเสร็จรับเงิน';
  const titleEn = isEReceipt ? 'OFFICIAL e-RECEIPT' : 'OFFICIAL RECEIPT';
  const payerClass = receipt.payerClass || linkedNotice?.memberClass || '-';
  const accountCategory =
    receipt.accountCategory ||
    linkedNotice?.accountCategory ||
    'รายได้ค่าปรับและค่าบริการห้องสมุด';
  const paymentMethodText =
    receipt.paymentMethodLabel ||
    (receipt.paymentMethod === 'cash'
      ? 'เงินสด (Cash)'
      : receipt.paymentMethod === 'qr'
      ? 'QR Payment / พร้อมเพย์'
      : 'โอนเงินผ่านธนาคาร (Bank Transfer)');

  const displayItems = enrichReceiptItemsWithLinkedNotice(
    receipt.items,
    receipt.totalAmount,
    linkedNotice
  );

  const rowsHtml = displayItems
    .map((item, idx) => {
      const qty = Number(item.quantity || 1);
      const unitLabel = item.unitLabel || 'รายการ';
      const amt = Number(item.amount || 0);
      const unitPrice =
        amt <= 0
          ? 0
          : item.unitPrice !== undefined && item.unitPrice > 0
            ? Number(item.unitPrice)
            : Number((amt / Math.max(1, qty)).toFixed(2));
      const isWaivedZeroRow = amt <= 0 && /ลดหย่อน/.test(String(item.description || ''));
      return `
        <tr>
          <td class="c mono">${idx + 1}</td>
          <td class="l" style="font-weight:600;color:${isWaivedZeroRow ? '#047857' : '#0f172a'};">${escapeHtml(item.description)}</td>
          <td class="c mono">${qty} ${escapeHtml(unitLabel)}</td>
          <td class="r mono"${isWaivedZeroRow ? ' style="color:#047857;"' : ''}>${formatThb(unitPrice)}</td>
          <td class="r mono" style="font-weight:700;${isWaivedZeroRow ? 'color:#047857;' : ''}">${formatThb(amt)}</td>
        </tr>
      `;
    })
    .join('');

  const subtotal = Number(
    displayItems.reduce((s, it) => s + Number(it.amount || 0), 0).toFixed(2)
  );
  const discount = Math.max(0, Number((subtotal - Number(receipt.totalAmount || 0)).toFixed(2)));

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>${escapeHtml(titleTh)} - ${escapeHtml(receipt.receiptNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>${getModernDocumentBaseCss()}</style>
</head>
<body>
  <div class="page-a4">
    ${isVoided ? `<div class="void-watermark">ยกเลิก / VOID</div>` : ''}
    ${renderModernHeaderHtml({
      badgeText: isVoided ? 'ยกเลิกเอกสาร (VOID)' : 'ต้นฉบับ / ORIGINAL',
      badgeClass: isVoided ? 'doc-badge-void' : 'doc-badge-official',
      titleTh,
      titleEn,
      showTaxInfo: true
    })}

    <div class="meta-grid">
      <div class="card-box">
        <div class="card-label">ได้รับเงินจาก / Received From</div>
        <div class="bill-to-name">${escapeHtml(receipt.payerName)}</div>
        <div class="bill-to-line">
          รหัสประจำตัวสมาชิก / อ้างอิง: <strong class="mono">${escapeHtml(receipt.payerCode || '-')}</strong>
        </div>
        <div class="bill-to-line">
          ระดับชั้น / หน่วยงาน: <strong>${escapeHtml(payerClass)}</strong>
        </div>
        <div class="bill-to-line">
          หมวดหมู่บัญชี (รายรับ): <strong>${escapeHtml(accountCategory)}</strong>
        </div>
      </div>

      <div class="card-box card-box-white">
        <div class="card-label">ข้อมูลใบเสร็จรับเงิน / Receipt Info</div>
        <div class="kv-row">
          <span class="kv-key">เลขที่ใบเสร็จ (Receipt No.):</span>
          <span class="kv-val kv-val-mono" style="color:#1e40af;font-size:13px;">${escapeHtml(receipt.receiptNo)}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">วันที่ / เวลาออกใบเสร็จ:</span>
          <span class="kv-val">${escapeHtml(formatThaiDateTimeLong(receipt.issuedAt))}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">อ้างอิงใบแจ้งหนี้ (Ref.):</span>
          <span class="kv-val kv-val-mono">${escapeHtml(receipt.noticeNo || '-')}</span>
        </div>
        <div class="kv-row">
          <span class="kv-key">ช่องทางการชำระเงิน:</span>
          <span class="kv-val">${escapeHtml(paymentMethodText)}</span>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>รายการรับชำระเงิน (Itemized Payment Details)</span>
      <span class="section-title-sub">จำนวน ${displayItems.length} รายการ · สกุลเงินบาท (THB)</span>
    </div>
    <table class="std-tbl">
      <thead>
        <tr>
          <th style="width:7%;">ลำดับ</th>
          <th style="width:49%;">รายการ (Description)</th>
          <th style="width:14%;">จำนวน (Qty)</th>
          <th style="width:15%;">ราคา/หน่วย (฿)</th>
          <th style="width:15%;">จำนวนเงิน (฿)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-grid">
      <div>
        <div class="bahttext-box">
          <div class="bahttext-label">จำนวนเงินรวมทั้งสิ้น (ตัวอักษร / Amount in Words)</div>
          <div class="bahttext-val">(${escapeHtml(numberToThaiBahtText(receipt.totalAmount))})</div>
        </div>
        <div class="pay-channel-strip">
          <span class="pay-channel-item">
            <span class="chk-box">${receipt.paymentMethod === 'cash' ? '✓' : '&nbsp;'}</span> เงินสด
          </span>
          <span class="pay-channel-item">
            <span class="chk-box">${receipt.paymentMethod === 'transfer' ? '✓' : '&nbsp;'}</span> โอนเงินผ่านธนาคาร
          </span>
          <span class="pay-channel-item">
            <span class="chk-box">${receipt.paymentMethod === 'qr' ? '✓' : '&nbsp;'}</span> QR Payment
          </span>
        </div>
        <div style="font-size:11px;color:#64748b;margin-top:6px;">
          สถานศึกษาได้รับการยกเว้นภาษีมูลค่าเพิ่ม (VAT Exempt) ตามมาตรา 81 แห่งประมวลรัษฎากร
          ${receipt.notes ? `<br/>หมายเหตุ: ${escapeHtml(receipt.notes)}` : ''}
          ${isVoided && receipt.voidReason ? `<br/><strong style="color:#dc2626;">เหตุผลการยกเลิก: ${escapeHtml(receipt.voidReason)} (อนุมัติโดย ${escapeHtml(receipt.voidedBy || '-')})</strong>` : ''}
        </div>
      </div>

      <div class="totals-box">
        <div class="tot-row">
          <span>รวมเป็นเงิน (Subtotal)</span>
          <span class="mono" style="font-weight:600;">฿${formatThb(subtotal)}</span>
        </div>
        <div class="tot-row">
          <span>ส่วนลด (Discount)</span>
          <span class="mono">฿${formatThb(discount)}</span>
        </div>
        <div class="tot-row">
          <span>ภาษีมูลค่าเพิ่ม (VAT 0% / ยกเว้น)</span>
          <span class="mono">฿0.00</span>
        </div>
        <div class="tot-row tot-grand">
          <span>ยอดรับชำระสุทธิ (Grand Total)</span>
          <span class="mono">฿${formatThb(receipt.totalAmount)}</span>
        </div>
      </div>
    </div>

    <div class="sig-row-2" style="margin-top:36px;">
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(receipt.payerName)} )</div>
        <div class="sig-role">ผู้ชำระเงิน (Payer)</div>
        <div class="sig-role">วันที่ ${escapeHtml(formatThaiDateLong(receipt.issuedAt))}</div>
      </div>
      <div>
        <div class="sig-line"></div>
        <div class="sig-name">( ${escapeHtml(receipt.issuedBy)} )</div>
        <div class="sig-role">ผู้รับเงิน</div>
        <div class="sig-role">วันที่ ${escapeHtml(formatThaiDateLong(receipt.issuedAt))}</div>
      </div>
    </div>

    <div class="doc-footer-note">
      <span>${escapeHtml(loadFinanceReportSettingsSync().receiptFooterNote)}</span>
      <span>Ref: ${escapeHtml(receipt.receiptNo)}</span>
    </div>
  </div>
</body>
</html>`;
}

function triggerHiddenIframePrint(html: string, frameId: string): void {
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

  iframe.onload = () => {
    setTimeout(doPrint, 350);
  };
  setTimeout(doPrint, 1200);
}

export function printBillingNoticeA4(notice: BillingNoticeInvoice): void {
  triggerHiddenIframePrint(buildBillingNoticeA4Html(notice), 'iab-billing-notice-print-frame');
}

export function printBillingNoticesBatchA4(notices: BillingNoticeInvoice[]): void {
  if (!Array.isArray(notices) || notices.length === 0) return;
  if (notices.length === 1) {
    printBillingNoticeA4(notices[0]);
    return;
  }
  triggerHiddenIframePrint(
    buildBillingNoticesBatchA4Html(notices),
    'iab-billing-notice-batch-print-frame'
  );
}

export function printBillingEnvelope(notice: BillingNoticeInvoice): void {
  triggerHiddenIframePrint(buildBillingEnvelopeHtml(notice), 'iab-billing-envelope-print-frame');
}

export function printBillingNoticeWithEnvelope(notice: BillingNoticeInvoice): void {
  triggerHiddenIframePrint(
    buildBillingNoticeWithEnvelopeHtml(notice),
    'iab-billing-notice-envelope-print-frame'
  );
}

export function printOfficialReceiptA4(
  receipt: FinancialReceipt,
  linkedNotice?: BillingNoticeInvoice
): void {
  triggerHiddenIframePrint(
    buildOfficialReceiptA4Html(receipt, linkedNotice),
    'iab-official-receipt-print-frame'
  );
}

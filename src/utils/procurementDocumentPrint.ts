import {
  FiscalFundBudget,
  GoodsReceipt,
  PaymentVoucher,
  PurchaseOrder,
  SubstituteReceipt,
  VendorInvoice,
  formatThb
} from '../types/acquisitionFinance';
import {
  buildLibraryContactLine,
  buildPdfGoogleFontsLinks,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from './libraryDocumentSettings';
import {
  escapeHtml,
  formatThaiDateLong,
  numberToThaiBahtText
} from '../components/acquisition/billingNoticePrint';

function getBaseHrefTag(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `<base href="${escapeHtml(window.location.origin)}/" />`;
  }
  return '';
}

function buildAdminDocumentHeaderHtml(): {
  headerHtml: string;
  fontStack: string;
  metrics: ReturnType<typeof computeDocumentFontMetrics>;
  docCfg: ReturnType<typeof getLibraryDocumentSettings>;
} {
  const docCfg = getLibraryDocumentSettings();
  const fontStack = resolvePdfFontStack(docCfg.pdfFontFamily);
  const metrics = computeDocumentFontMetrics(docCfg.pdfFontSize);
  const contactLine = buildLibraryContactLine(docCfg, { includeTaxId: true });

  const logoHtml = docCfg.headerLogoUrl
    ? `<img src="${escapeHtml(docCfg.headerLogoUrl)}" alt="Logo" style="width:58px;height:58px;object-fit:contain;flex-shrink:0;" />`
    : '';

  const headerHtml = `
    <div style="display:flex;align-items:flex-start;gap:14px;padding-bottom:10px;border-bottom:1.5px solid #0f172a;background:transparent;">
      ${logoHtml}
      <div style="flex:1;min-width:0;">
        <div style="font-size:${metrics.institutionPx}px;font-weight:700;color:#0f172a;line-height:1.25;">
          ${escapeHtml(docCfg.institutionName)}
        </div>
        <div style="font-size:${metrics.libraryPx}px;font-weight:600;color:#0f172a;line-height:1.3;margin-top:2px;">
          ${escapeHtml(docCfg.libraryDisplayLine)}
        </div>
        ${
          docCfg.address
            ? `<div style="font-size:${metrics.subPx}px;color:#334155;line-height:1.35;margin-top:2px;">${escapeHtml(docCfg.address)}</div>`
            : ''
        }
        ${
          contactLine
            ? `<div style="font-size:${metrics.subPx}px;color:#475569;line-height:1.35;margin-top:1px;">${escapeHtml(contactLine)}</div>`
            : ''
        }
      </div>
    </div>
  `;

  return { headerHtml, fontStack, metrics, docCfg };
}

export function buildSubstituteReceiptPrintHtml(receipt: SubstituteReceipt): string {
  const docCfg = getLibraryDocumentSettings();
  const fontStack = resolvePdfFontStack(docCfg.pdfFontFamily);
  const metrics = computeDocumentFontMetrics(docCfg.pdfFontSize);
  const bahtText = numberToThaiBahtText(receipt.totalAmount);

  const headerName = (receipt.vendorHeaderName || receipt.payeeName || '').trim();
  const headerAddress = (receipt.vendorHeaderAddress || receipt.payeeAddress || '').trim();
  const headerContact = (receipt.vendorHeaderContact || receipt.payeePhone || '').trim();
  const headerLogoHtml = receipt.vendorLogoDataUrl
    ? `<img src="${escapeHtml(receipt.vendorLogoDataUrl)}" alt="Shop Logo" style="width:58px;height:58px;object-fit:contain;flex-shrink:0;" />`
    : '';

  const vendorHeaderHtml = `
    <div style="display:flex;align-items:flex-start;gap:14px;padding-bottom:10px;border-bottom:1.5px solid #0f172a;background:transparent;">
      ${headerLogoHtml}
      <div style="flex:1;min-width:0;">
        <div style="font-size:${metrics.institutionPx}px;font-weight:700;color:#0f172a;line-height:1.25;">
          ${escapeHtml(headerName || 'ร้านค้า / ผู้จำหน่าย')}
        </div>
        ${
          headerAddress
            ? `<div style="font-size:${metrics.subPx}px;color:#1e293b;line-height:1.35;margin-top:2px;">${escapeHtml(headerAddress)}</div>`
            : ''
        }
        ${
          headerContact
            ? `<div style="font-size:${metrics.subPx}px;color:#334155;line-height:1.35;margin-top:2px;">${escapeHtml(headerContact)}</div>`
            : ''
        }
      </div>
    </div>
  `;

  const paymentLabel =
    receipt.paymentMethodLabel ||
    (receipt.paymentMethod === 'cash'
      ? 'เงินสด'
      : receipt.paymentMethod === 'bank_transfer' || receipt.paymentMethod === 'transfer'
        ? 'โอนเงินผ่านธนาคาร'
        : receipt.paymentMethod === 'cheque'
          ? 'เช็ค'
          : receipt.paymentMethod === 'e_payment' || receipt.paymentMethod === 'qr'
            ? 'e-Payment / QR'
            : receipt.paymentMethod || 'เงินสด');

  const itemRowsHtml = receipt.items
    .map(
      (item, index) => `
      <tr>
        <td style="text-align:center;font-variant-numeric:tabular-nums;">${index + 1}</td>
        <td>${escapeHtml(item.description)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${item.quantity.toLocaleString('th-TH')}</td>
        <td style="text-align:center;">${escapeHtml(item.unit || 'รายการ')}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(item.unitPrice)}</td>
        <td style="text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${formatThb(item.amount)}</td>
      </tr>
    `
    )
    .join('');

  const minBlankRows = Math.max(0, 5 - receipt.items.length);
  const fillerRowsHtml = Array.from({ length: minBlankRows })
    .map(
      () => `
      <tr>
        <td style="height:22px;">&nbsp;</td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
      </tr>
    `
    )
    .join('');

  const poRefLabel = receipt.poNumber ? `ใบสั่งซื้อ ${receipt.poNumber}` : '-';

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>บิลเงินสด / ใบเสร็จรับเงิน ${escapeHtml(receipt.receiptNo)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: ${fontStack};
      font-size: ${metrics.bodyPx}px;
      line-height: 1.42;
    }
    body {
      padding: 12px 14px;
    }
    @media print {
      body { padding: 0; }
    }
    .sheet {
      width: 100%;
      max-width: 182mm;
      margin: 0 auto;
      background: #ffffff;
    }
    .doc-title-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      margin-top: 12px;
      margin-bottom: 10px;
    }
    .doc-title {
      font-size: ${Math.round(metrics.docTitlePx * 1.15)}px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.25;
    }
    .doc-subtitle {
      font-size: ${metrics.subPx}px;
      color: #475569;
      margin-top: 2px;
    }
    .meta-box {
      border: 1px solid #475569;
      border-radius: 4px;
      padding: 7px 11px;
      min-width: 230px;
      font-size: ${metrics.subPx}px;
      background: transparent;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 2px;
    }
    .meta-row:last-child { margin-bottom: 0; }
    .info-box {
      border: 1px solid #64748b;
      border-radius: 4px;
      padding: 9px 12px;
      margin-bottom: 12px;
      background: transparent;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 5px 14px;
    }
    .info-full {
      grid-column: 1 / -1;
    }
    .label {
      color: #334155;
      font-weight: 600;
    }
    table.items {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 9px;
      font-size: ${metrics.reportBodyPx}px;
      background: transparent;
    }
    table.items th, table.items td {
      border: 1px solid #475569;
      padding: 5px 7px;
      vertical-align: top;
      background: transparent;
    }
    table.items thead th {
      font-weight: 700;
      color: #0f172a;
      text-align: center;
      border-bottom: 1.5px solid #0f172a;
    }
    .total-row td {
      font-weight: 700;
      border-top: 1.5px solid #0f172a;
    }
    .baht-text-box {
      border: 1px solid #64748b;
      border-radius: 4px;
      padding: 6px 11px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: transparent;
    }
    .sig-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 36px;
      margin-top: 28px;
      page-break-inside: avoid;
    }
    .sig-col {
      text-align: center;
      font-size: ${metrics.subPx}px;
    }
    .sig-line {
      border-bottom: 1px dotted #475569;
      height: 40px;
      margin: 0 20px 6px;
    }
    .sig-role {
      color: #334155;
      margin-top: 2px;
    }
  </style>
</head>
<body>
  <div class="sheet">
    ${vendorHeaderHtml}

    <div class="doc-title-bar">
      <div>
        <div class="doc-title">บิลเงินสด / ใบเสร็จรับเงิน</div>
        <div class="doc-subtitle">Cash Bill / Receipt</div>
      </div>
      <div class="meta-box">
        <div class="meta-row">
          <span class="label">เลขที่เอกสาร:</span>
          <strong style="font-variant-numeric:tabular-nums;">${escapeHtml(receipt.receiptNo)}</strong>
        </div>
        <div class="meta-row">
          <span class="label">วันที่:</span>
          <span>${escapeHtml(formatThaiDateLong(receipt.receiptDate))}</span>
        </div>
        <div class="meta-row">
          <span class="label">อ้างอิงเอกสาร:</span>
          <span style="font-variant-numeric:tabular-nums;">${escapeHtml(poRefLabel)}</span>
        </div>
      </div>
    </div>

    <div class="info-box">
      <div class="info-grid">
        <div>
          <span class="label">นาม: </span>
          <strong>${escapeHtml(receipt.payeeName)}</strong>
        </div>
        <div>
          <span class="label">เลขบัตรประชาชน / เลขผู้เสียภาษี: </span>
          <span style="font-variant-numeric:tabular-nums;">${escapeHtml(receipt.payeeIdCard || '-')}</span>
        </div>
        <div class="info-full">
          <span class="label">ที่อยู่: </span>
          <span>${escapeHtml(receipt.payeeAddress || '-')}</span>
          ${receipt.payeePhone ? ` · <span class="label">โทร.</span> ${escapeHtml(receipt.payeePhone)}` : ''}
        </div>
      </div>
    </div>

    <table class="items">
      <thead>
        <tr>
          <th style="width:42px;">ลำดับ</th>
          <th>รายการสินค้า / ทรัพยากรสารสนเทศ</th>
          <th style="width:62px;">จำนวน</th>
          <th style="width:62px;">หน่วย</th>
          <th style="width:94px;">ราคา/หน่วย (฿)</th>
          <th style="width:104px;">จำนวนเงิน (฿)</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        ${fillerRowsHtml}
        <tr class="total-row">
          <td colspan="5" style="text-align:right;">รวมเป็นเงินทั้งสิ้น (บาท)</td>
          <td style="text-align:right;font-size:${metrics.bodyPx}px;font-variant-numeric:tabular-nums;">${formatThb(receipt.totalAmount)}</td>
        </tr>
      </tbody>
    </table>

    <div class="baht-text-box">
      <div><span class="label">จำนวนเงิน (ตัวอักษร): </span><strong>(${escapeHtml(bahtText)})</strong></div>
      <div><span class="label">วิธีรับชำระ: </span><strong>${escapeHtml(paymentLabel)}</strong></div>
    </div>

    <div class="sig-grid">
      <div class="sig-col">
        <div class="sig-line"></div>
        <div class="sig-role">ผู้รับเงิน</div>
        <div class="sig-role">วันที่ ${escapeHtml(formatThaiDateLong(receipt.receiptDate))}</div>
      </div>
      <div class="sig-col">
        <div class="sig-line"></div>
        <div class="sig-role">ผู้ตรวจสอบ / ผู้อนุมัติ</div>
        <div class="sig-role">วันที่ ........../........../..........</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildBudgetRegisterPrintHtml(params: {
  fiscalYear: string;
  annualCap: number;
  funds: FiscalFundBudget[];
  purchaseOrders: PurchaseOrder[];
  paymentVouchers: PaymentVoucher[];
  operatorName: string;
}): string {
  const { fiscalYear, annualCap, funds, purchaseOrders, operatorName } = params;
  const { headerHtml, fontStack, metrics, docCfg } = buildAdminDocumentHeaderHtml();

  const sortedFunds = [...funds].sort((a, b) => a.code.localeCompare(b.code, 'th', { numeric: true }));
  const totalAllocated = sortedFunds.reduce((s, f) => s + f.allocatedAmount, 0);
  const totalCommitted = sortedFunds.reduce((s, f) => s + f.committedAmount, 0);
  const totalSpent = sortedFunds.reduce((s, f) => s + f.spentAmount, 0);
  const totalUsed = totalCommitted + totalSpent;
  const totalRemaining = Math.max(0, totalAllocated - totalUsed);
  const totalUsedPct = totalAllocated > 0 ? (totalUsed / totalAllocated) * 100 : 0;
  const unallocated = annualCap - totalAllocated;

  const rowsHtml = sortedFunds
    .map((fund, idx) => {
      const used = fund.committedAmount + fund.spentAmount;
      const remaining = Math.max(0, fund.allocatedAmount - used);
      const pct = fund.allocatedAmount > 0 ? (used / fund.allocatedAmount) * 100 : 0;
      const poCount = purchaseOrders.filter(p => p.fundId === fund.id && p.status !== 'cancelled').length;
      const statusText =
        used > fund.allocatedAmount
          ? 'เกินวงเงิน'
          : pct >= 95
            ? 'เต็มวงเงิน'
            : pct >= 80
              ? 'ใกล้เต็มวงเงิน'
              : 'ปกติ';
      const statusColor =
        used > fund.allocatedAmount || pct >= 95
          ? '#be123c'
          : pct >= 80
            ? '#b45309'
            : '#047857';
      return `
        <tr>
          <td style="text-align:center;font-variant-numeric:tabular-nums;">${idx + 1}</td>
          <td style="font-family:monospace;font-weight:700;white-space:nowrap;">${escapeHtml(fund.code)}</td>
          <td>
            <div style="font-weight:600;color:#0f172a;">${escapeHtml(fund.name)}</div>
            <div style="font-size:${Math.max(9.5, Number((metrics.reportTableLandscapePx - 1).toFixed(1)))}px;color:#475569;">
              โครงการ: ${escapeHtml(fund.category)}${poCount > 0 ? ` · ${poCount} ใบสั่งซื้อ` : ''}${fund.notes ? ` · ${escapeHtml(fund.notes)}` : ''}
            </div>
          </td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:600;">${formatThb(fund.allocatedAmount)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(fund.committedAmount)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:600;">${formatThb(fund.spentAmount)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:700;">${formatThb(remaining)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${pct.toFixed(1)}%</td>
          <td style="text-align:center;font-weight:600;color:${statusColor};white-space:nowrap;">${statusText}</td>
        </tr>
      `;
    })
    .join('');

  const todayIso = new Date().toISOString().slice(0, 10);

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>ทะเบียนคุมวงเงินงบประมาณประจำปี พ.ศ. ${escapeHtml(fiscalYear)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    @page { size: A4 landscape; margin: 12mm 13mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      font-family: ${fontStack};
      font-size: ${metrics.reportBodyPx}px;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.42;
    }
    @media print { body { padding: 0; } }
    .title-block {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin: 12px 0 10px;
    }
    .doc-title {
      font-size: ${metrics.docTitlePx}px;
      font-weight: 700;
      color: #0f172a;
    }
    .doc-sub {
      font-size: ${metrics.subPx}px;
      color: #475569;
    }
    table.ledger {
      width: 100%;
      border-collapse: collapse;
      font-size: ${metrics.reportTableLandscapePx}px;
      background: transparent;
    }
    table.ledger th, table.ledger td {
      border: 1px solid #475569;
      padding: 6px 8px;
      vertical-align: top;
      background: transparent;
    }
    table.ledger thead th {
      color: #0f172a;
      font-weight: 700;
      text-align: center;
      border-bottom: 1.5px solid #0f172a;
    }
    table.ledger tfoot td {
      font-weight: 700;
      border-top: 1.5px solid #0f172a;
    }
    .reconcile-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-top: 12px;
      padding: 10px 12px;
      border: 1px solid #475569;
      border-radius: 4px;
      background: transparent;
      font-size: ${metrics.subPx}px;
    }
    .sig-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 48px;
      margin-top: 24px;
      page-break-inside: avoid;
      font-size: ${metrics.subPx}px;
      text-align: center;
    }
    .sig-line {
      border-bottom: 1px dotted #475569;
      height: 30px;
      max-width: 240px;
      margin: 0 auto 6px;
    }
  </style>
</head>
<body>
  ${headerHtml}
  <div class="title-block">
    <div>
      <div class="doc-title">ทะเบียนคุมวงเงินงบประมาณประจำปี พ.ศ. ${escapeHtml(fiscalYear)}</div>
      <div class="doc-sub">Annual Budget Control Register · ${escapeHtml(docCfg.libraryDisplayLine)}</div>
    </div>
    <div style="text-align:right;font-size:${metrics.subPx}px;color:#475569;">
      <div>วันที่พิมพ์รายงาน: ${escapeHtml(formatThaiDateLong(todayIso))}</div>
      <div>หน่วย: บาท (THB)</div>
    </div>
  </div>

  <table class="ledger">
    <thead>
      <tr>
        <th style="width:42px;">ลำดับ</th>
        <th style="width:105px;">รหัสงบประมาณ</th>
        <th>ประเภทโครงการ / รายการงบประมาณ</th>
        <th style="width:112px;text-align:right;">วงเงินจัดสรร (฿)</th>
        <th style="width:106px;text-align:right;">ผูกพัน PO (฿)</th>
        <th style="width:106px;text-align:right;">เบิกจ่ายจริง (฿)</th>
        <th style="width:112px;text-align:right;">คงเหลือสุทธิ (฿)</th>
        <th style="width:68px;text-align:right;">ใช้ไป (%)</th>
        <th style="width:88px;">สถานะ</th>
      </tr>
    </thead>
    <tbody>
      ${
        rowsHtml ||
        `<tr><td colspan="9" style="text-align:center;padding:18px;color:#64748b;">ยังไม่มีรายการหมวดงบประมาณในปีงบประมาณ พ.ศ. ${escapeHtml(fiscalYear)}</td></tr>`
      }
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3" style="text-align:right;">รวมทั้งสิ้น (${sortedFunds.length} รายการ)</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(totalAllocated)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(totalCommitted)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(totalSpent)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(totalRemaining)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${totalUsedPct.toFixed(1)}%</td>
        <td style="text-align:center;">-</td>
      </tr>
    </tfoot>
  </table>

  <div class="reconcile-grid">
    <div>
      <div style="color:#475569;">เพดานงบประมาณประจำปี</div>
      <div style="font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px;">฿${formatThb(annualCap)}</div>
    </div>
    <div>
      <div style="color:#475569;">ยอดจัดสรรเข้าหมวดรวม</div>
      <div style="font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px;">฿${formatThb(totalAllocated)}</div>
    </div>
    <div>
      <div style="color:#475569;">วงเงินคงเหลือรอจัดสรร</div>
      <div style="font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px;">฿${formatThb(unallocated)}</div>
    </div>
    <div>
      <div style="color:#475569;">คงเหลือสุทธิพร้อมเบิกจ่าย</div>
      <div style="font-weight:700;font-variant-numeric:tabular-nums;margin-top:2px;">฿${formatThb(totalRemaining)}</div>
    </div>
  </div>

  <div class="sig-row">
    <div>
      <div class="sig-line"></div>
      <div style="font-weight:600;">(${escapeHtml(operatorName || 'เจ้าหน้าที่การเงิน/บรรณารักษ์')})</div>
      <div style="color:#475569;">ผู้จัดทำทะเบียนคุมงบประมาณ</div>
    </div>
    <div>
      <div class="sig-line"></div>
      <div style="font-weight:600;">(......................................................)</div>
      <div style="color:#475569;">ผู้ตรวจสอบ / ผู้อนุมัติ</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildPurchaseOrderPrintHtml(po: PurchaseOrder): string {
  const { headerHtml: adminHeaderHtml, fontStack, metrics } = buildAdminDocumentHeaderHtml();
  const bahtText = numberToThaiBahtText(po.netTotal);

  const hasCustomVendorHeader = Boolean(
    po.vendorLogoDataUrl ||
      po.vendorHeaderName?.trim() ||
      po.vendorHeaderAddress?.trim() ||
      po.vendorHeaderContact?.trim()
  );

  const customHeaderLogoHtml = po.vendorLogoDataUrl
    ? `<img src="${escapeHtml(po.vendorLogoDataUrl)}" alt="Shop Logo" style="width:56px;height:56px;object-fit:contain;flex-shrink:0;" />`
    : '';

  const headerHtml = hasCustomVendorHeader
    ? `
      <div style="display:flex;align-items:flex-start;gap:14px;padding-bottom:10px;border-bottom:1.5px solid #0f172a;background:transparent;">
        ${customHeaderLogoHtml}
        <div style="flex:1;min-width:0;">
          <div style="font-size:${metrics.institutionPx}px;font-weight:700;color:#0f172a;line-height:1.25;">
            ${escapeHtml(po.vendorHeaderName?.trim() || po.vendorName)}
          </div>
          ${
            po.vendorHeaderAddress?.trim()
              ? `<div style="font-size:${metrics.subPx}px;color:#1e293b;line-height:1.35;margin-top:2px;">${escapeHtml(po.vendorHeaderAddress.trim())}</div>`
              : ''
          }
          ${
            po.vendorHeaderContact?.trim()
              ? `<div style="font-size:${metrics.subPx}px;color:#334155;line-height:1.35;margin-top:2px;">${escapeHtml(po.vendorHeaderContact.trim())}</div>`
              : ''
          }
        </div>
      </div>
    `
    : adminHeaderHtml;

  const rowsHtml = po.items
    .map(
      (it, idx) => `
      <tr>
        <td style="text-align:center;font-variant-numeric:tabular-nums;">${idx + 1}</td>
        <td>
          <div style="font-weight:600;">${escapeHtml(it.title)}</div>
          ${it.isbn ? `<div style="font-size:${Math.max(9.5, Number((metrics.subPx - 1).toFixed(1)))}px;color:#475569;font-family:monospace;">ISBN: ${escapeHtml(it.isbn)}</div>` : ''}
        </td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${it.quantity.toLocaleString('th-TH')}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${formatThb(it.unitPrice)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${it.discountPercent}%</td>
        <td style="text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${formatThb(it.lineTotal)}</td>
      </tr>
    `
    )
    .join('');

  const minBlankRows = Math.max(0, 4 - po.items.length);
  const fillerRowsHtml = Array.from({ length: minBlankRows })
    .map(
      () => `
      <tr>
        <td style="height:22px;">&nbsp;</td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
      </tr>
    `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>ใบสั่งซื้อ (Purchase Order) ${escapeHtml(po.poNumber)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: ${fontStack};
      font-size: ${metrics.bodyPx}px;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.42;
    }
    body { padding: 12px 14px; }
    @media print { body { padding: 0; } }
    .sheet {
      width: 100%;
      max-width: 182mm;
      margin: 0 auto;
      background: #ffffff;
    }
    table { width: 100%; border-collapse: collapse; font-size: ${metrics.reportBodyPx}px; margin-top: 10px; background: transparent; }
    th, td { border: 1px solid #475569; padding: 5px 7px; vertical-align: top; background: transparent; }
    thead th { font-weight: 700; text-align: center; border-bottom: 1.5px solid #0f172a; }
  </style>
</head>
<body>
  <div class="sheet">
    ${headerHtml}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-top:12px;gap:14px;">
      <div>
        <div style="font-size:${Math.round(metrics.docTitlePx * 1.1)}px;font-weight:700;">ใบสั่งซื้อ (Purchase Order)</div>
        <div style="font-size:${metrics.subPx}px;color:#475569;">ปีงบประมาณ พ.ศ. ${escapeHtml(po.fiscalYear)} · หมวดงบ: ${escapeHtml(po.fundName)}</div>
      </div>
      <div style="border:1px solid #475569;border-radius:4px;padding:7px 11px;background:transparent;font-size:${metrics.subPx}px;min-width:210px;">
        <div><strong>เลขที่ PO:</strong> <span style="font-family:monospace;">${escapeHtml(po.poNumber)}</span></div>
        <div><strong>วันที่สั่งซื้อ:</strong> ${escapeHtml(formatThaiDateLong(po.orderDate))}</div>
        <div><strong>กำหนดส่งมอบ:</strong> ${escapeHtml(formatThaiDateLong(po.expectedDate))}</div>
      </div>
    </div>

    <div style="margin-top:10px;border:1px solid #64748b;border-radius:4px;padding:8px 12px;font-size:${metrics.reportBodyPx}px;background:transparent;">
      <div><strong>ผู้ขาย / สำนักพิมพ์:</strong> ${escapeHtml(po.vendorName)}</div>
      <div><strong>ข้อมูลติดต่อ:</strong> ${escapeHtml(po.vendorContact || '-')}</div>
      ${po.notes ? `<div style="margin-top:3px;"><strong>หมายเหตุ:</strong> ${escapeHtml(po.notes)}</div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:42px;">ลำดับ</th>
          <th>รายการทรัพยากร</th>
          <th style="width:62px;">จำนวน</th>
          <th style="width:92px;">ราคา/หน่วย</th>
          <th style="width:60px;">ส่วนลด</th>
          <th style="width:102px;">จำนวนเงิน (฿)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        ${fillerRowsHtml}
        <tr style="font-weight:700;">
          <td colspan="5" style="text-align:right;border-top:1.5px solid #0f172a;">ยอดสั่งซื้อสุทธิ (บาท)</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;border-top:1.5px solid #0f172a;">${formatThb(po.netTotal)}</td>
        </tr>
      </tbody>
    </table>

    <div style="margin-top:10px;padding:6px 11px;border:1px solid #64748b;border-radius:4px;background:transparent;font-size:${metrics.subPx}px;">
      <strong>จำนวนเงิน (ตัวอักษร):</strong> (${escapeHtml(bahtText)})
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:26px;text-align:center;font-size:${metrics.subPx}px;page-break-inside:avoid;">
      <div>
        <div style="border-bottom:1px dotted #475569;height:32px;margin:0 24px 6px;"></div>
        <div style="font-weight:600;">(${escapeHtml(po.createdBy?.trim() || 'อารีนา แยนา')})</div>
        <div style="color:#475569;">เจ้าหน้าที่จัดซื้อ / ผู้สั่งซื้อ</div>
      </div>
      <div>
        <div style="border-bottom:1px dotted #475569;height:32px;margin:0 24px 6px;"></div>
        <div style="font-weight:600;">(${escapeHtml(po.approvedBy?.trim() || 'มายิด เจ๊ะเล๊าะ')})</div>
        <div style="color:#475569;">ผู้อนุมัติสั่งซื้อ</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildPurchaseReceiptEvidencePrintHtml(params: {
  po: PurchaseOrder;
  receiptFile: { fileName: string; mimeType: string; dataUrl: string } | null;
  goodsReceipt?: GoodsReceipt;
  vendorInvoice?: VendorInvoice;
  paymentVoucher?: PaymentVoucher;
}): string {
  const { po, receiptFile, goodsReceipt, vendorInvoice, paymentVoucher } = params;
  const { headerHtml, fontStack, metrics } = buildAdminDocumentHeaderHtml();
  const isReceiptPdf =
    receiptFile?.mimeType === 'application/pdf' ||
    receiptFile?.dataUrl?.startsWith('data:application/pdf') ||
    Boolean(receiptFile?.fileName?.toLowerCase().endsWith('.pdf'));

  const slipDataUrl = paymentVoucher?.proofDataUrl || '';
  const slipFileName = paymentVoucher?.proofFileName || (paymentVoucher ? `สลิป_${paymentVoucher.voucherNo}` : '');
  const isSlipPdf =
    paymentVoucher?.proofMimeType === 'application/pdf' ||
    slipDataUrl.startsWith('data:application/pdf') ||
    Boolean(slipFileName.toLowerCase().endsWith('.pdf'));

  const receiptBodyHtml = receiptFile
    ? isReceiptPdf
      ? `<div style="text-align:center;padding:18px;color:#334155;background:transparent;">ไฟล์แนบเป็นเอกสาร PDF:<br/><strong>${escapeHtml(receiptFile.fileName)}</strong><br/><span style="font-size:${Math.max(9.5, Number((metrics.subPx - 1).toFixed(1)))}px;color:#64748b;">(กดปุ่ม "พิมพ์ไฟล์ PDF ต้นฉบับ" เพื่อพิมพ์หน้า PDF โดยตรง)</span></div>`
      : `<img src="${escapeHtml(receiptFile.dataUrl)}" alt="${escapeHtml(receiptFile.fileName)}" style="max-width:100%;max-height:158mm;width:auto;height:auto;object-fit:contain;display:block;margin:0 auto;background:transparent;" />`
    : `<div style="text-align:center;padding:18px;color:#64748b;background:transparent;">ยังไม่มีใบเสร็จสินค้าที่แนบ</div>`;

  const slipBodyHtml = slipDataUrl
    ? isSlipPdf
      ? `<div style="text-align:center;padding:18px;color:#334155;background:transparent;">ไฟล์แนบเป็นเอกสาร PDF:<br/><strong>${escapeHtml(slipFileName)}</strong><br/><span style="font-size:${Math.max(9.5, Number((metrics.subPx - 1).toFixed(1)))}px;color:#64748b;">(เปิดดูหรือพิมพ์ไฟล์ PDF ต้นฉบับได้จากระบบ)</span></div>`
      : `<img src="${escapeHtml(slipDataUrl)}" alt="${escapeHtml(slipFileName)}" style="max-width:100%;max-height:158mm;width:auto;height:auto;object-fit:contain;display:block;margin:0 auto;background:transparent;" />`
    : `<div style="text-align:center;padding:18px;color:#64748b;background:transparent;">ยังไม่มีสลิป / หลักฐานการจ่ายเงินที่แนบ</div>`;

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${getBaseHrefTag()}
  <title>หลักฐานใบเสร็จสินค้า ${escapeHtml(po.poNumber)}</title>
  ${buildPdfGoogleFontsLinks()}
  <style>
    @page { size: A4 portrait; margin: 10mm 12mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: ${fontStack};
      font-size: ${metrics.bodyPx}px;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.38;
    }
    body { padding: 10px 12px; }
    @media print { body { padding: 0; } }
    .sheet {
      width: 100%;
      max-width: 186mm;
      margin: 0 auto;
      background: #ffffff;
    }
    .meta-box {
      border: 1px solid #475569;
      border-radius: 4px;
      padding: 8px 11px;
      margin-top: 9px;
      font-size: ${metrics.subPx}px;
      background: transparent;
    }
    .meta-title {
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 5px;
      padding-bottom: 4px;
      border-bottom: 1px solid #cbd5e1;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px 12px;
      background: transparent;
    }
    .evidence-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 10px;
      page-break-inside: avoid;
      background: transparent;
    }
    .evidence-frame {
      border: 1px solid #475569;
      border-radius: 4px;
      padding: 8px;
      background: transparent;
      display: flex;
      flex-direction: column;
      page-break-inside: avoid;
    }
    .evidence-label {
      font-size: ${metrics.subPx}px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 6px;
      padding-bottom: 4px;
      border-bottom: 1px solid #cbd5e1;
      background: transparent;
    }
    .evidence-file {
      font-weight: 400;
      color: #475569;
      font-size: ${Math.max(9, Number((metrics.subPx - 1).toFixed(1)))}px;
    }
    .evidence-body {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 110mm;
      background: transparent;
    }
  </style>
</head>
<body>
  <div class="sheet">
    ${headerHtml}

    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:9px;gap:12px;background:transparent;">
      <div>
        <div style="font-size:${Math.round(metrics.docTitlePx * 1.05)}px;font-weight:700;">หลักฐานใบเสร็จสินค้าที่สั่งซื้อ</div>
        <div style="font-size:${metrics.subPx}px;color:#334155;">ผู้ขาย / สำนักพิมพ์: <strong>${escapeHtml(po.vendorName)}</strong> · ปีงบประมาณ พ.ศ. ${escapeHtml(po.fiscalYear)}</div>
      </div>
      <div style="text-align:right;font-size:${metrics.subPx}px;font-variant-numeric:tabular-nums;">
        <div><strong>เลขที่ PO:</strong> ${escapeHtml(po.poNumber)}</div>
        <div><strong>วันที่สั่งซื้อ:</strong> ${escapeHtml(formatThaiDateLong(po.orderDate))}</div>
      </div>
    </div>

    <div class="meta-box">
      <div class="meta-title">ข้อมูลการสั่งซื้อและการตรวจรับ</div>
      <div class="meta-grid">
        <div><strong>หมวดงบ:</strong> ${escapeHtml(po.fundName)}</div>
        <div><strong>ใบตรวจรับ:</strong> ${escapeHtml(goodsReceipt?.receiptNo || '-')}</div>
        <div><strong>วันที่ตรวจรับ:</strong> ${escapeHtml(goodsReceipt?.receivedDate ? formatThaiDateLong(goodsReceipt.receivedDate) : '-')}</div>
        <div><strong>ใบส่งของ:</strong> ${escapeHtml(goodsReceipt?.deliveryNoteNo || '-')}</div>
        <div><strong>Invoice:</strong> ${escapeHtml(vendorInvoice?.invoiceNo || '-')}</div>
        <div><strong>สำคัญจ่าย:</strong> ${escapeHtml(paymentVoucher?.voucherNo || '-')}</div>
        <div><strong>วันที่ชำระเงิน:</strong> ${escapeHtml(paymentVoucher?.paymentDate ? formatThaiDateLong(paymentVoucher.paymentDate) : '-')}</div>
        <div><strong>เลขอ้างอิงชำระ:</strong> ${escapeHtml(paymentVoucher?.referenceNo || '-')}</div>
        <div><strong>ยอดสุทธิ:</strong> <strong>฿${formatThb(po.netTotal)}</strong></div>
      </div>
    </div>

    <div class="evidence-grid">
      <div class="evidence-frame">
        <div class="evidence-label">
          ใบเสร็จสินค้าที่แนบ
          <div class="evidence-file">${escapeHtml(receiptFile?.fileName || 'ไม่มีไฟล์แนบ')}</div>
        </div>
        <div class="evidence-body">
          ${receiptBodyHtml}
        </div>
      </div>
      <div class="evidence-frame">
        <div class="evidence-label">
          สลิป / หลักฐานการจ่ายเงิน
          <div class="evidence-file">${escapeHtml(slipDataUrl ? slipFileName : 'ไม่มีไฟล์แนบ')}</div>
        </div>
        <div class="evidence-body">
          ${slipBodyHtml}
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function triggerProcurementIframePrint(html: string, frameId: string): void {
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

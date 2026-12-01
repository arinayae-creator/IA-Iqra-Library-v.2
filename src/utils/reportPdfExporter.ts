import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import {
  THAILAND_TIMEZONE,
  formatThailandClock,
  formatThailandFullDate,
  getThailandDateISO,
  getThailandNow
} from './thailandTime';
import {
  LibraryDocumentSettings,
  buildLibraryContactLine,
  buildPdfGoogleFontsLinks,
  computeDocumentFontMetrics,
  getLibraryDocumentSettings,
  resolvePdfFontStack
} from './libraryDocumentSettings';

export interface ReportExportColumn {
  label: string;
  align?: 'left' | 'center' | 'right';
}

export interface ReportExportPayload {
  reportId: string;
  title: string;
  group?: string;
  institutionName?: string;
  taxId?: string;
  libraryName?: string;
  librarySubtitle?: string;
  branchName: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  lineId?: string;
  email?: string;
  pdfFontFamily?: string;
  pdfFontSize?: number;
  filterSummary: string[];
  columns: ReportExportColumn[];
  rows: string[][];
}

function resolvePayloadDocSettings(payload: ReportExportPayload): LibraryDocumentSettings {
  return getLibraryDocumentSettings({
    ...(payload.institutionName !== undefined ? { institutionName: payload.institutionName } : {}),
    ...(payload.taxId !== undefined ? { taxId: payload.taxId } : {}),
    ...(payload.libraryName !== undefined ? { libraryNameTh: payload.libraryName } : {}),
    ...(payload.librarySubtitle !== undefined ? { libraryNameEn: payload.librarySubtitle } : {}),
    ...(payload.logoUrl !== undefined ? { headerLogoUrl: payload.logoUrl } : {}),
    ...(payload.address !== undefined ? { address: payload.address } : {}),
    ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
    ...(payload.lineId !== undefined ? { lineId: payload.lineId } : {}),
    ...(payload.email !== undefined ? { email: payload.email } : {}),
    ...(payload.pdfFontFamily !== undefined ? { pdfFontFamily: payload.pdfFontFamily } : {}),
    ...(payload.pdfFontSize !== undefined ? { pdfFontSize: payload.pdfFontSize } : {})
  });
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanColumnHeader(label: string): string {
  return String(label || '')
    .replace(/\s*\(คลิก[^)]*\)/g, '')
    .trim();
}

function getThaiPrintedStamp(): { dateLine: string; timeLine: string; isoDate: string } {
  const now = getThailandNow();
  const fullDate = formatThailandFullDate(now, 'th');
  const clock = formatThailandClock(now);
  return {
    dateLine: fullDate,
    timeLine: `${clock.slice(0, 5)} น.`,
    isoDate: getThailandDateISO(now)
  };
}

function buildStandardHeaderHtml(
  payload: ReportExportPayload,
  docSettings: LibraryDocumentSettings,
  stamp: { dateLine: string; timeLine: string },
  pageInfo?: { pageNo: number; totalPages: number }
): string {
  const logoSrc = docSettings.headerLogoUrl;
  const contactLine = buildLibraryContactLine(docSettings, { includeEnglishName: true });
  const filtersHtml =
    payload.filterSummary.length > 0
      ? `<div class="rpt-filter-bar"><strong>เงื่อนไขการกรอง:</strong> ${payload.filterSummary
          .map(f => `<span class="rpt-filter-chip">${escapeHtml(f)}</span>`)
          .join(' · ')}</div>`
      : '';

  return `
    <header class="rpt-header">
      <div class="rpt-header-top">
        <div class="rpt-brand">
          <img
            src="${escapeHtml(logoSrc)}"
            alt="Logo"
            class="rpt-logo"
            crossorigin="anonymous"
            onerror="this.style.display='none'"
          />
          <div class="rpt-org">
            <div class="rpt-institution">${escapeHtml(docSettings.institutionName)}</div>
            <div class="rpt-library">${escapeHtml(docSettings.libraryDisplayLine)}</div>
            ${docSettings.address ? `<div class="rpt-sub">${escapeHtml(docSettings.address)}</div>` : ''}
            ${contactLine ? `<div class="rpt-sub">${escapeHtml(contactLine)}</div>` : ''}
            <div class="rpt-group">สาขา: ${escapeHtml(payload.branchName || 'ห้องสมุดกลาง')}${payload.group ? ` · หมวดรายงาน: ${escapeHtml(payload.group)}` : ''}</div>
          </div>
        </div>
        <div class="rpt-meta">
          <div><strong>วันที่พิมพ์:</strong> ${escapeHtml(stamp.dateLine)}</div>
          <div><strong>เวลา:</strong> ${escapeHtml(stamp.timeLine)} (เวลาประเทศไทย)</div>
          <div><strong>จำนวนข้อมูล:</strong> ${payload.rows.length.toLocaleString('th-TH')} รายการ</div>
          ${
            pageInfo
              ? `<div class="rpt-page-badge">หน้า ${pageInfo.pageNo} / ${pageInfo.totalPages}</div>`
              : ''
          }
        </div>
      </div>
      <div class="rpt-title-band">
        <h1 class="rpt-title">${escapeHtml(payload.title)}</h1>
      </div>
      ${filtersHtml}
    </header>
  `;
}

function buildTableHeadHtml(columns: ReportExportColumn[]): string {
  const thCells = columns
    .map(col => {
      const alignClass =
        col.align === 'right'
          ? 'text-right'
          : col.align === 'center'
            ? 'text-center'
            : 'text-left';
      return `<th class="${alignClass}">${escapeHtml(cleanColumnHeader(col.label))}</th>`;
    })
    .join('');
  return `
    <thead>
      <tr>
        <th class="col-seq text-center">ลำดับ</th>
        ${thCells}
      </tr>
    </thead>
  `;
}

function buildRowHtml(row: string[], rowIndex: number, columns: ReportExportColumn[]): string {
  const tdCells = columns
    .map((col, ci) => {
      const alignClass =
        col.align === 'right'
          ? 'text-right num'
          : col.align === 'center'
            ? 'text-center'
            : 'text-left';
      const val = String(row[ci] ?? '-').trim() || '-';
      return `<td class="${alignClass}">${escapeHtml(val)}</td>`;
    })
    .join('');

  return `
    <tr class="${rowIndex % 2 === 1 ? 'row-alt' : ''}">
      <td class="col-seq text-center num">${(rowIndex + 1).toLocaleString('th-TH')}</td>
      ${tdCells}
    </tr>
  `;
}

function buildSignatureFooterHtml(
  payload: ReportExportPayload,
  stamp: { dateLine: string; timeLine: string }
): string {
  return `
    <footer class="rpt-footer">
      <div class="rpt-summary-line">
        รวมรายการที่แสดงในรายงานทั้งหมด <strong>${payload.rows.length.toLocaleString('th-TH')}</strong> รายการ
        · ออกเอกสารเมื่อ ${escapeHtml(stamp.dateLine)} เวลา ${escapeHtml(stamp.timeLine)} (${THAILAND_TIMEZONE})
      </div>
      <div class="rpt-sign-grid">
        <div class="rpt-sign-box">
          <div class="rpt-sign-line">ลงชื่อ ............................................................</div>
          <div class="rpt-sign-paren">( ............................................................ )</div>
          <div class="rpt-sign-role">ผู้จัดทำรายงาน / บรรณารักษ์</div>
          <div class="rpt-sign-date">วันที่ ......... / ......................... / .............</div>
        </div>
        <div class="rpt-sign-box">
          <div class="rpt-sign-line">ลงชื่อ ............................................................</div>
          <div class="rpt-sign-paren">( ............................................................ )</div>
          <div class="rpt-sign-role">ผู้ตรวจสอบ / หัวหน้างานห้องสมุด</div>
          <div class="rpt-sign-date">วันที่ ......... / ......................... / .............</div>
        </div>
      </div>
    </footer>
  `;
}

function buildBaseStyles(isLandscape: boolean, docSettings: LibraryDocumentSettings): string {
  const pageW = isLandscape ? '1123px' : '794px';
  const pageH = isLandscape ? '794px' : '1123px';
  const fontStack = resolvePdfFontStack(docSettings.pdfFontFamily);
  const m = computeDocumentFontMetrics(docSettings.pdfFontSize);
  const tableFontPx = isLandscape ? m.reportTableLandscapePx : m.reportTablePortraitPx;

  return `
    ${buildPdfGoogleFontsLinks()}
    <style>
      @page {
        size: A4 ${isLandscape ? 'landscape' : 'portrait'};
        margin: 11mm 10mm 12mm 10mm;
      }
      * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #0f172a;
        font-family: ${fontStack};
        font-size: ${m.reportBodyPx}px;
        line-height: 1.45;
      }
      .print-sheet {
        width: 100%;
        background: #ffffff;
        color: #0f172a;
      }
      .pdf-page {
        width: ${pageW};
        min-height: ${pageH};
        height: ${pageH};
        padding: 36px 34px 32px 34px;
        background: #ffffff;
        color: #0f172a;
        display: flex;
        flex-direction: column;
        position: relative;
        overflow: hidden;
      }
      .measure-container {
        width: ${isLandscape ? '1055px' : '726px'};
        padding: 0;
        background: #ffffff;
      }
      .rpt-header {
        margin-bottom: 10px;
      }
      .rpt-header-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        padding-bottom: 8px;
        border-bottom: 2px solid #0f172a;
      }
      .rpt-brand {
        display: flex;
        align-items: flex-start;
        gap: 12px;
        min-width: 0;
      }
      .rpt-logo {
        width: 54px;
        height: 54px;
        object-fit: contain;
        flex-shrink: 0;
        margin-top: 2px;
      }
      .rpt-org {
        min-width: 0;
      }
      .rpt-institution {
        font-size: ${m.institutionPx}px;
        font-weight: 700;
        color: #0f172a;
        line-height: 1.25;
      }
      .rpt-library {
        font-size: ${m.libraryPx}px;
        font-weight: 600;
        color: #1d4ed8;
        margin-top: 2px;
        line-height: 1.3;
      }
      .rpt-sub {
        font-size: ${m.subPx}px;
        color: #475569;
        margin-top: 1px;
        line-height: 1.35;
      }
      .rpt-group {
        font-size: ${Number((10.5 * m.scale).toFixed(1))}px;
        color: #64748b;
        margin-top: 2px;
      }
      .rpt-meta {
        text-align: right;
        font-size: ${m.subPx}px;
        color: #334155;
        line-height: 1.5;
        flex-shrink: 0;
      }
      .rpt-meta strong {
        color: #0f172a;
        font-weight: 700;
      }
      .rpt-page-badge {
        margin-top: 2px;
        font-weight: 700;
        color: #1e293b;
      }
      .rpt-title-band {
        text-align: center;
        padding: 8px 10px 6px 10px;
        border-bottom: 1px solid #cbd5e1;
        background: #f8fafc;
      }
      .rpt-title {
        margin: 0;
        font-size: ${m.docTitlePx}px;
        font-weight: 700;
        color: #0f172a;
        letter-spacing: 0.01em;
      }
      .rpt-filter-bar {
        margin-top: 6px;
        padding: 5px 10px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 4px;
        font-size: ${m.subPx}px;
        color: #334155;
      }
      .rpt-filter-bar strong {
        color: #0f172a;
      }
      .rpt-table {
        width: 100%;
        border-collapse: collapse;
        table-layout: auto;
        font-size: ${tableFontPx}px;
        margin-top: 2px;
      }
      .rpt-table thead {
        display: table-header-group;
      }
      .rpt-table tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .rpt-table th {
        background: #eef2f6;
        color: #0f172a;
        font-weight: 700;
        padding: 7px 7px;
        border: 1px solid #64748b;
        vertical-align: middle;
        line-height: 1.3;
      }
      .rpt-table td {
        padding: 6px 7px;
        border: 1px solid #cbd5e1;
        color: #0f172a;
        vertical-align: top;
        word-break: break-word;
        line-height: 1.38;
      }
      .rpt-table tr.row-alt td {
        background: #f8fafc;
      }
      .col-seq {
        width: 40px;
        white-space: nowrap;
      }
      .text-left { text-align: left; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .num { font-variant-numeric: tabular-nums; }
      .empty-row {
        text-align: center;
        color: #64748b;
        padding: 24px 12px !important;
      }
      .rpt-footer {
        margin-top: 14px;
        padding-top: 10px;
        border-top: 1px solid #94a3b8;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .rpt-summary-line {
        font-size: 11px;
        color: #334155;
        margin-bottom: 18px;
      }
      .rpt-sign-grid {
        display: flex;
        justify-content: space-around;
        gap: 32px;
        margin-top: 8px;
      }
      .rpt-sign-box {
        text-align: center;
        font-size: 11.5px;
        color: #0f172a;
        line-height: 1.75;
        min-width: 220px;
      }
      .rpt-sign-role {
        font-weight: 700;
      }
      .rpt-sign-date {
        font-size: 11px;
        color: #475569;
      }
      .pdf-page-foot {
        margin-top: auto;
        padding-top: 8px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: space-between;
        font-size: 10px;
        color: #64748b;
      }
    </style>
  `;
}

async function waitForIframeReady(iframe: HTMLIFrameElement): Promise<void> {
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) return;

  try {
    if ((doc as any).fonts?.ready) {
      await Promise.race([
        (doc as any).fonts.ready,
        new Promise(resolve => setTimeout(resolve, 1800))
      ]);
    }
  } catch {}

  const imgs = Array.from(doc.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      img =>
        new Promise<void>(resolve => {
          if (img.complete) return resolve();
          const timer = setTimeout(() => resolve(), 1800);
          img.addEventListener(
            'load',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
          img.addEventListener(
            'error',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        })
    )
  );
  await new Promise(resolve => setTimeout(resolve, 60));
}

function createHiddenIframe(widthPx: number): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = `${widthPx}px`;
  iframe.style.height = '1200px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);
  return iframe;
}

/**
 * Opens the browser print dialog for a clean, table-only standardized A4 report
 * inside an isolated hidden iframe (no charts, no KPIs, no sidebar, no window.open).
 */
export async function printReportTableA4(payload: ReportExportPayload): Promise<void> {
  const docSettings = resolvePayloadDocSettings(payload);
  const isLandscape = payload.columns.length >= 8;
  const stamp = getThaiPrintedStamp();
  const tbodyHtml =
    payload.rows.length === 0
      ? `<tr><td colspan="${payload.columns.length + 1}" class="empty-row">ไม่พบข้อมูลในเงื่อนไขที่เลือก</td></tr>`
      : payload.rows.map((row, idx) => buildRowHtml(row, idx, payload.columns)).join('');

  const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(payload.title)}</title>
  ${buildBaseStyles(isLandscape, docSettings)}
</head>
<body>
  <div class="print-sheet">
    ${buildStandardHeaderHtml(payload, docSettings, stamp)}
    <table class="rpt-table">
      ${buildTableHeadHtml(payload.columns)}
      <tbody>
        ${tbodyHtml}
      </tbody>
    </table>
    ${buildSignatureFooterHtml(payload, stamp)}
  </div>
</body>
</html>`;

  const iframe = createHiddenIframe(isLandscape ? 1123 : 794);
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(html);
    doc.close();
    await waitForIframeReady(iframe);

    const win = iframe.contentWindow;
    if (!win) return;

    await new Promise<void>(resolve => {
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        setTimeout(() => {
          iframe.remove();
          resolve();
        }, 400);
      };
      win.addEventListener('afterprint', cleanup, { once: true });
      win.focus();
      win.print();
      // Fallback cleanup in case afterprint does not fire in embedded iframe
      setTimeout(cleanup, 60000);
    });
  } catch {
    iframe.remove();
  }
}

/**
 * Generates and downloads a real multi-page A4 PDF file containing ONLY the
 * standardized institutional report header, formatted table data currently
 * displayed in the table, and official sign-off footer.
 */
export async function downloadReportTablePdf(payload: ReportExportPayload): Promise<void> {
  const docSettings = resolvePayloadDocSettings(payload);
  const isLandscape = payload.columns.length >= 8;
  const pageWidthPx = isLandscape ? 1123 : 794;
  const pageHeightPx = isLandscape ? 794 : 1123;
  const usableHeightPx = pageHeightPx - 68; // top 36 + bottom 32 padding
  const stamp = getThaiPrintedStamp();

  // Step 1: Measure actual rendered heights of header, thead, every row, and footer
  const measureIframe = createHiddenIframe(pageWidthPx);
  let rowGroups: number[][] = [];

  try {
    const mDoc = measureIframe.contentDocument;
    if (!mDoc) throw new Error('Unable to initialize PDF document renderer');

    const measureTbody =
      payload.rows.length === 0
        ? `<tr><td colspan="${payload.columns.length + 1}" class="empty-row">ไม่พบข้อมูลในเงื่อนไขที่เลือก</td></tr>`
        : payload.rows.map((row, idx) => buildRowHtml(row, idx, payload.columns)).join('');

    mDoc.open();
    mDoc.write(`<!doctype html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  ${buildBaseStyles(isLandscape, docSettings)}
</head>
<body>
  <div class="measure-container">
    <div id="m-header">${buildStandardHeaderHtml(payload, docSettings, stamp, { pageNo: 1, totalPages: 1 })}</div>
    <table class="rpt-table" id="m-table">
      ${buildTableHeadHtml(payload.columns)}
      <tbody>${measureTbody}</tbody>
    </table>
    <div id="m-footer">${buildSignatureFooterHtml(payload, stamp)}</div>
  </div>
</body>
</html>`);
    mDoc.close();

    await waitForIframeReady(measureIframe);

    const headerHeight = Math.ceil((mDoc.getElementById('m-header')?.offsetHeight || 135) + 10);
    const theadHeight = Math.ceil((mDoc.querySelector('#m-table thead')?.getBoundingClientRect().height || 34) + 4);
    const footerHeight = Math.ceil((mDoc.getElementById('m-footer')?.offsetHeight || 145) + 16);
    const pageFootHeight = 26;

    const rowEls = Array.from(mDoc.querySelectorAll('#m-table tbody tr'));
    const rowHeights = rowEls.map(tr => Math.ceil(tr.getBoundingClientRect().height || 26));

    if (payload.rows.length === 0) {
      rowGroups = [[]];
    } else {
      const maxBodyHeightPerPage = Math.max(180, usableHeightPx - headerHeight - theadHeight - pageFootHeight);
      let currentGroup: number[] = [];
      let currentSum = 0;

      for (let i = 0; i < payload.rows.length; i++) {
        const rh = rowHeights[i] || 26;
        if (currentGroup.length > 0 && currentSum + rh > maxBodyHeightPerPage) {
          rowGroups.push(currentGroup);
          currentGroup = [i];
          currentSum = rh;
        } else {
          currentGroup.push(i);
          currentSum += rh;
        }
      }
      if (currentGroup.length > 0) {
        rowGroups.push(currentGroup);
      }

      // Verify if signature footer fits on the last page; if not, push an extra sign-off page
      const lastGroup = rowGroups[rowGroups.length - 1];
      const lastGroupHeight = lastGroup.reduce((s, idx) => s + (rowHeights[idx] || 26), 0);
      if (headerHeight + theadHeight + lastGroupHeight + footerHeight + pageFootHeight > usableHeightPx) {
        // Move a few trailing rows to a new last page if possible so footer isn't alone
        if (lastGroup.length > 3) {
          const moved = lastGroup.splice(lastGroup.length - 3);
          rowGroups.push(moved);
        } else {
          rowGroups.push([]);
        }
      }
    }
  } finally {
    measureIframe.remove();
  }

  // Step 2: Render paginated discrete A4 pages and capture to crisp PDF
  const totalPages = rowGroups.length;
  const pagesHtml = rowGroups
    .map((indices, pageIdx) => {
      const pageNo = pageIdx + 1;
      const isLastPage = pageNo === totalPages;
      const rowsHtml =
        payload.rows.length === 0
          ? `<tr><td colspan="${payload.columns.length + 1}" class="empty-row">ไม่พบข้อมูลในเงื่อนไขที่เลือก</td></tr>`
          : indices.map(rIdx => buildRowHtml(payload.rows[rIdx], rIdx, payload.columns)).join('');

      const tableSection =
        indices.length > 0 || payload.rows.length === 0
          ? `<table class="rpt-table">
              ${buildTableHeadHtml(payload.columns)}
              <tbody>${rowsHtml}</tbody>
            </table>`
          : '';

      return `
        <section class="pdf-page" data-page="${pageNo}">
          ${buildStandardHeaderHtml(payload, docSettings, stamp, { pageNo, totalPages })}
          ${tableSection}
          ${isLastPage ? buildSignatureFooterHtml(payload, stamp) : ''}
          <div class="pdf-page-foot">
            <span>${escapeHtml(docSettings.institutionName)} · ${escapeHtml(docSettings.libraryDisplayLine)}</span>
            <span>หน้า ${pageNo} จาก ${totalPages}</span>
          </div>
        </section>
      `;
    })
    .join('');

  const renderIframe = createHiddenIframe(pageWidthPx);
  try {
    const rDoc = renderIframe.contentDocument;
    if (!rDoc) throw new Error('Unable to initialize PDF canvas renderer');

    rDoc.open();
    rDoc.write(`<!doctype html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(payload.title)}</title>
  ${buildBaseStyles(isLandscape, docSettings)}
</head>
<body>
  ${pagesHtml}
</body>
</html>`);
    rDoc.close();

    await waitForIframeReady(renderIframe);

    const pdf = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true
    });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    const pageEls = Array.from(rDoc.querySelectorAll('.pdf-page')) as HTMLElement[];
    for (let i = 0; i < pageEls.length; i++) {
      const canvas = await html2canvas(pageEls[i], {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        width: pageWidthPx,
        height: pageHeightPx,
        windowWidth: pageWidthPx,
        windowHeight: pageHeightPx,
        logging: false
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
    }

    const safeFilePrefix = String(payload.reportId || 'library_report').replace(/[^a-zA-Z0-9_-]/g, '_');
    pdf.save(`${safeFilePrefix}_${stamp.isoDate}.pdf`);
  } finally {
    renderIframe.remove();
  }
}

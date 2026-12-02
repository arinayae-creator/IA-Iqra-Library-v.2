import {
  ProjectEvaluationReport,
  ProjectProposal,
  computeActivityAveragePercent,
  computeEvaluationOutcomeOverall,
  computeObjectiveTargetPercent,
  computeOutcomeRowAverage,
  computeProposalGrandAveragePercent,
  computeProposalTotalExpense,
  computeProposalTotalIncome
} from '../types/projectManagement';
import {
  IAB_CHARACTERS,
  SCHOOL_INFO,
  numberToThaiBahtText
} from '../data/schoolPlanData';

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nl2br(raw: unknown): string {
  return esc(raw).replace(/\n/g, '<br/>');
}

function fmtMoney(val: number): string {
  return Number(val || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function fmtPct(val: number): string {
  return Number(val || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatThaiDate(iso?: string): string {
  if (!iso) return '...............................................';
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

function chk(checked: boolean): string {
  return checked
    ? '<span class="chk-box checked">&#10003;</span>'
    : '<span class="chk-box">&nbsp;</span>';
}

function buildSharedPrintStyles(): { htmlHeadLinks: string; css: string } {
  const htmlHeadLinks = `
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Sarabun:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet" />
  `;

  // มาตรฐานเอกสารราชการโรงเรียนอิบนูอัฟฟานบูรณวิทย์:
  // ฟอนต์: TH SarabunIT๙ ขนาด 16 pt
  // ระยะขอบกระดาษ A4 แนวตั้ง: บน 1.5 ซม., ล่าง 1.5 ซม., ซ้าย 2.5 ซม., ขวา 2 ซม., เย็บกระดาษ 0 ซม.
  // ระยะหัวกระดาษและท้ายกระดาษ: 2 ซม. (จัดพื้นที่หัวกระดาษ/ท้ายกระดาษ 0.5 ซม. เพิ่มจากขอบ 1.5 ซม. รวม 2 ซม.)
  const css = `
    @page {
      size: A4 portrait;
      margin: 1.5cm 2cm 1.5cm 2.5cm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: 'TH SarabunIT๙', 'TH SarabunPSK', 'TH Sarabun New', 'Sarabun', sans-serif;
      font-size: 16pt;
      line-height: 1.32;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* Preview Mode: แสดงกระดาษ A4 แยกแผ่นชัดเจนบนพื้นหลังเทา */
    @media screen {
      body {
        background: #cbd5e1;
        padding: 20px 14px 36px 14px;
      }
      .a4-document {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 20px;
      }
      .a4-page {
        position: relative;
        width: 210mm;
        min-height: 297mm;
        background: #ffffff;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16), 0 1px 3px rgba(15, 23, 42, 0.12);
        border: 1px solid #94a3b8;
        /* ขอบกระดาษ บน 1.5 ซม. ขวา 2 ซม. ล่าง 1.5 ซม. ซ้าย 2.5 ซม. */
        padding: 1.5cm 2cm 1.5cm 2.5cm;
        display: flex;
        flex-direction: column;
      }
      .a4-page-header {
        min-height: 0.5cm;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        font-size: 12pt;
        color: #475569;
        padding-bottom: 2mm;
      }
      .a4-page-body {
        flex: 1;
      }
      .a4-page-footer {
        min-height: 0.5cm;
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        font-size: 12pt;
        color: #64748b;
        padding-top: 2mm;
        border-top: 0.5px dashed #e2e8f0;
        margin-top: 4mm;
      }
    }

    /* Print Mode: พิมพ์กระดาษ A4 จริง ไร้เงา แบ่งหน้าชัดเจนตาม .a4-page */
    @media print {
      body {
        background: #ffffff !important;
        padding: 0 !important;
      }
      .a4-document {
        display: block;
      }
      .a4-page {
        width: auto;
        min-height: 267mm; /* 297mm - 15mm top - 15mm bottom */
        padding: 0;
        margin: 0;
        box-shadow: none;
        border: none;
        display: flex;
        flex-direction: column;
        page-break-after: always;
        break-after: page;
      }
      .a4-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .a4-page-header {
        min-height: 0.5cm;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        font-size: 12pt;
        color: #334155;
        padding-bottom: 2mm;
      }
      .a4-page-body {
        flex: 1;
      }
      .a4-page-footer {
        min-height: 0.5cm;
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        font-size: 12pt;
        color: #475569;
        padding-top: 2mm;
      }
    }

    .avoid-break {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .double-rule {
      border-top: 1.8px solid #0f172a;
      border-bottom: 0.8px solid #0f172a;
      height: 4px;
      margin: 8px 0 12px 0;
    }
    .sec-title {
      font-weight: 700;
      font-size: 16pt;
      margin: 10px 0 4px 0;
    }
    .indent-para {
      text-indent: 2cm;
      text-align: justify;
      margin: 0 0 6px 0;
    }
    .chk-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 12px;
      height: 12px;
      border: 1.1px solid #0f172a;
      margin-right: 4px;
      font-size: 9pt;
      font-weight: 700;
      line-height: 1;
      vertical-align: middle;
    }
    .chk-box.checked {
      background: #0f172a;
      color: #ffffff;
    }
    table.doc-tbl {
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 10px 0;
      font-size: 15pt;
      line-height: 1.28;
    }
    table.doc-tbl th, table.doc-tbl td {
      border: 1px solid #1e293b;
      padding: 4px 7px;
      vertical-align: top;
    }
    table.doc-tbl th {
      background: #e2ecf7;
      font-weight: 700;
      text-align: center;
    }
    table.doc-tbl tr.subhead-row td {
      background: #eef4fb;
      font-weight: 700;
    }
    table.doc-tbl tr.total-row td {
      background: #f8fafc;
      font-weight: 700;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .sig-grid {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      margin-top: 6px;
      font-size: 15pt;
      line-height: 1.3;
    }
    .sig-grid td {
      border: 1px solid #0f172a;
      padding: 10px 12px;
      vertical-align: top;
      width: 50%;
    }
    .sig-line {
      text-align: center;
      margin-top: 18px;
      line-height: 1.38;
    }
    .cover-page {
      min-height: 240mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      text-align: center;
      padding: 20mm 6mm 22mm 6mm;
    }
    .cover-title {
      font-size: 22pt;
      font-weight: 700;
      line-height: 1.5;
    }
    .cover-school {
      font-size: 20pt;
      font-weight: 700;
      line-height: 1.55;
    }
    .appendix-divider {
      min-height: 235mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
    }
    .photo-slot {
      border: 1px solid #cbd5e1;
      padding: 6px;
      margin-bottom: 12px;
      text-align: center;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .photo-slot img {
      max-width: 100%;
      max-height: 92mm;
      object-fit: contain;
      display: block;
      margin: 0 auto 4px auto;
    }
    .dot-fill {
      border-bottom: 1px dotted #334155;
      display: inline-block;
      padding: 0 5px;
    }
    .reason-dot-line {
      width: 100%;
      margin-top: 2px;
      overflow: hidden;
      white-space: nowrap;
      line-height: 1.25;
    }
    .reason-dot-line.has-text {
      white-space: normal;
      overflow: visible;
      border-bottom: 1px dotted #334155;
      padding-bottom: 1px;
    }
    .toc-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin: 6px 0;
    }
    .toc-dots {
      flex: 1;
      border-bottom: 1px dotted #475569;
      margin: 0 8px;
    }
  `;

  return { htmlHeadLinks, css };
}

function wrapA4Sheet(opts: {
  sheetIndex: number;
  totalSheets: number;
  headerLeft?: string;
  headerRight?: string;
  footerLeft?: string;
  footerRight?: string;
  hideHeaderFooter?: boolean;
  bodyHtml: string;
}): string {
  const headerHtml = opts.hideHeaderFooter
    ? '<div class="a4-page-header"></div>'
    : `<div class="a4-page-header">
        <span>${opts.headerLeft || ''}</span>
        <span>${opts.headerRight || ''}</span>
      </div>`;
  const footerHtml = opts.hideHeaderFooter
    ? '<div class="a4-page-footer" style="border-top:none;"></div>'
    : `<div class="a4-page-footer">
        <span>${opts.footerLeft || ''}</span>
        <span>${opts.footerRight || ''}</span>
      </div>`;

  return `
    <section class="a4-page">
      ${headerHtml}
      <div class="a4-page-body">
        ${opts.bodyHtml}
      </div>
      ${footerHtml}
    </section>
  `;
}

export function buildProposalPrintHtml(proposal: ProjectProposal): string {
  const { htmlHeadLinks, css } = buildSharedPrintStyles();
  const totalIncome = computeProposalTotalIncome(proposal);
  const totalExpense = computeProposalTotalExpense(proposal);
  const grandAvg = computeProposalGrandAveragePercent(proposal);

  const selectedIabLetters = (proposal.iabCharacterIds || [])
    .map((id) => IAB_CHARACTERS.find((c) => c.id === id)?.letter || id)
    .join(', ');

  const formatJoin = (arr: string[], prefix = 'ข้อที่ ') =>
    arr && arr.length > 0 ? `${prefix}${arr.join(', ')}` : '-';

  const rationaleParagraphs = (proposal.rationale || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p class="indent-para">${esc(p)}</p>`)
    .join('');

  // Section 2: Objectives & O/KR tables per activity
  const activitiesObjHtml = (proposal.activities || [])
    .map((act) => {
      const rows = (act.objectives || [])
        .map((obj, oIdx) => {
          const objAvg = computeObjectiveTargetPercent(obj);
          const krHtml = (obj.krLinks || [])
            .map(
              (link) =>
                `<div style="margin-bottom:3px;">
                  <div class="bold">${esc(link.objectiveCode)} - ${esc(link.objectiveTitle)}</div>
                  <div>${esc(link.krCode)} ${esc(link.krDescription)}</div>
                </div>`
            )
            .join('');
          return `
            <tr>
              <td style="width:38%;">${oIdx + 1}. ${esc(obj.text)}</td>
              <td style="width:62%;">${krHtml || '-'}</td>
            </tr>
            <tr class="total-row">
              <td class="center">ค่าเฉลี่ยรวมของวัตถุประสงค์ที่ ${oIdx + 1}</td>
              <td class="center num">${fmtPct(objAvg)}</td>
            </tr>
          `;
        })
        .join('');
      return `
        <table class="doc-tbl avoid-break">
          <thead>
            <tr>
              <th colspan="2" style="text-align:left; background:#dce8f6;">
                กิจกรรมที่ ${act.activityNo} ${esc(act.title)}
              </th>
            </tr>
            <tr>
              <th style="width:38%;">วัตถุประสงค์</th>
              <th style="width:62%;">สอดคล้องกับวัตถุประสงค์ (O) และผลลัพธ์ที่ต้องการ (Key Result, KR) ในแผนพัฒนาการศึกษาของโรงเรียน</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="2" class="center">-</td></tr>'}
          </tbody>
        </table>
      `;
    })
    .join('');

  // Section 3: Activity success table
  const successRowsHtml = (proposal.activities || [])
    .map((act) => {
      const objs = act.objectives || [];
      const actAvg = computeActivityAveragePercent(act);
      if (objs.length === 0) return '';
      const first = objs[0];
      const rest = objs.slice(1);
      return `
        <tr>
          <td rowspan="${objs.length}" class="center" style="width:6%;">${act.activityNo}</td>
          <td rowspan="${objs.length}" style="width:24%;">${esc(act.title)}</td>
          <td style="width:38%;">1. ${esc(first.text)}</td>
          <td class="num center" style="width:11%;">${fmtPct(computeObjectiveTargetPercent(first))}</td>
          <td rowspan="${objs.length}" style="width:21%;">${nl2br(act.evaluationTools)}</td>
        </tr>
        ${rest
          .map(
            (obj, rIdx) => `
          <tr>
            <td>${rIdx + 2}. ${esc(obj.text)}</td>
            <td class="num center">${fmtPct(computeObjectiveTargetPercent(obj))}</td>
          </tr>
        `
          )
          .join('')}
        <tr class="total-row">
          <td colspan="3" class="center">ร้อยละโดยเฉลี่ยของกิจกรรมที่ ${act.activityNo}</td>
          <td class="num center">${fmtPct(actAvg)}</td>
          <td></td>
        </tr>
      `;
    })
    .join('');

  // Section 4: PDCA table
  const pdcaRowsHtml = (proposal.pdcaPhases || [])
    .map((phase, idx) => {
      const steps = phase.steps && phase.steps.length > 0 ? phase.steps : ['-'];
      return `
        <tr class="subhead-row">
          <td class="center" style="width:8%;">${idx + 1}</td>
          <td colspan="2">${esc(phase.phaseTitle)}</td>
        </tr>
        ${steps
          .map(
            (st, sIdx) => `
          <tr>
            <td></td>
            <td style="width:66%;">${esc(st)}</td>
            ${
              sIdx === 0
                ? `<td rowspan="${steps.length}" class="center" style="width:26%; vertical-align:middle;">${esc(phase.scheduleText)}</td>`
                : ''
            }
          </tr>
        `
          )
          .join('')}
      `;
    })
    .join('');

  // Section 5.1 Income
  const incomeRowsHtml = (proposal.incomeItems || [])
    .map(
      (inc, idx) => `
      <tr>
        <td class="center" style="width:10%;">${idx + 1}.</td>
        <td>${esc(inc.sourceLabel)}</td>
        <td class="num" style="width:22%;">${fmtMoney(inc.amount)}</td>
      </tr>
    `
    )
    .join('');

  // Section 5.2 Expense groups
  const expenseTablesHtml = (proposal.expenseGroups || [])
    .map((grp) => {
      const cleanedSubHeading = (grp.subHeading || '')
        .replace(/รหัสงบ\s*[^\s·]+\s*(?:·\s*)?/g, '')
        .replace(/^·\s*|\s*·$/g, '')
        .trim();
      const itemRows = (grp.items || [])
        .map(
          (item) => `
          <tr>
            <td>- ${esc(item.description)}${item.quantityText ? ` <span style="color:#475569;">(${esc(item.quantityText)})</span>` : ''}</td>
            <td class="num" style="width:22%;">${fmtMoney(item.amount)}</td>
          </tr>
        `
        )
        .join('');
      return `
        <table class="doc-tbl avoid-break" style="margin-bottom:6px;">
          <thead>
            <tr>
              <th style="text-align:left;">${esc(grp.groupTitle)}</th>
              <th style="width:22%;">งบประมาณ (บาท)</th>
            </tr>
          </thead>
          <tbody>
            ${
              cleanedSubHeading
                ? `<tr class="subhead-row"><td colspan="2">${esc(cleanedSubHeading)}</td></tr>`
                : ''
            }
            ${itemRows || '<tr><td colspan="2" class="center">-</td></tr>'}
          </tbody>
        </table>
      `;
    })
    .join('');

  // Section 8 Executives (uses edited roleLabel, fullName, position)
  const execByRole = (role: string) =>
    (proposal.executiveApprovals || []).find((a) => a.roleKey === role);
  const revProj = execByRole('project_reviewer');
  const revBgt = execByRole('budget_reviewer');
  const deputy = execByRole('approver_deputy');
  const director = execByRole('director');
  const manager = execByRole('manager');

  const docHeaderLeft = esc(`${proposal.title} ปีการศึกษา ${proposal.fiscalYear}`);
  const docFooterLeft = esc(SCHOOL_INFO.schoolNameTh);

  const pageBodies: string[] = [
    // Sheet 1: Header + Policy Alignment + Section 1 Rationale
    `
      <div style="line-height:1.42;">
        <div class="bold" style="font-size:17pt;">
          ลำดับที่ ${esc(proposal.sequenceNo || '-')} &nbsp; ${esc(proposal.title)} ประจำปีการศึกษา ${esc(proposal.fiscalYear)}
        </div>
        <div>
          <span class="bold">ชื่อผู้รับผิดชอบโครงการ</span> &nbsp; ${esc(proposal.responsibleName)}
          ${proposal.responsiblePosition ? ` &nbsp; <span class="bold">ตำแหน่ง</span> ${esc(proposal.responsiblePosition)}` : ''}
        </div>
        <div>
          <span class="bold" style="display:inline-block; min-width:95px;">แผนก</span>
          <span style="margin-right:14px;">${chk(proposal.department === 'เตรียมอนุบาล')} เตรียมอนุบาล</span>
          <span style="margin-right:14px;">${chk(proposal.department === 'อนุบาล')} อนุบาล</span>
          <span style="margin-right:14px;">${chk(proposal.department === 'ประถมศึกษา')} ประถมศึกษา</span>
          <span>${chk(proposal.department === 'งานสนับสนุน')} งานสนับสนุน</span>
        </div>
        <div>
          <span class="bold" style="display:inline-block; min-width:95px;">ลักษณะโครงการ</span>
          <span style="margin-right:20px;">${chk(proposal.nature === 'โครงการใหม่')} โครงการใหม่</span>
          <span>${chk(proposal.nature === 'โครงการต่อเนื่อง')} โครงการต่อเนื่อง</span>
        </div>
        <div class="bold" style="margin-top:4px;">มีความสอดคล้องกับ</div>
        <div style="padding-left:1.2cm;">
          <div>พันธกิจระดับองค์กรตามแผนพัฒนาคุณภาพการศึกษา${esc(SCHOOL_INFO.schoolNameTh)} พ.ศ. 2569 – 2571 พันธกิจ ${esc(formatJoin(proposal.missionIds))}</div>
          <div>มาตรฐานการประกันคุณภาพภายในสถานศึกษา (${esc(proposal.planLevel)}) ตามแผนพัฒนาคุณภาพการศึกษา${esc(SCHOOL_INFO.schoolNameTh)} พ.ศ. 2569 – 2571: ${esc(proposal.internalStandardsSummary || '-')}</div>
          <div>คุณลักษณะอันพึงประสงค์ของผู้เรียน ตาม IAB Character "GROW" to be "SMART" ข้อ ${esc(selectedIabLetters || '-')}</div>
          <div>ยุทธศาสตร์สำนักงานการศึกษาเอกชนจังหวัดปัตตานี ตามแผนพัฒนาการศึกษาจังหวัดปัตตานี พ.ศ. 2566 – 2570 ยุทธศาสตร์ ${esc(formatJoin(proposal.pattaniOpecStrategyIds))}</div>
          <div>ยุทธศาสตร์สำนักงานคณะกรรมการส่งเสริมการศึกษาเอกชน ตามแผนพัฒนาการศึกษาเอกชน พ.ศ. 2566 – 2570 ยุทธศาสตร์ ${esc(formatJoin(proposal.opecStrategyIds))}</div>
          <div>ยุทธศาสตร์สำนักงานศึกษาธิการจังหวัดปัตตานี ตามแผนพัฒนาการศึกษาจังหวัดปัตตานี พ.ศ. 2566 – 2570 ยุทธศาสตร์ ${esc(formatJoin(proposal.pattaniMoeStrategyIds))}</div>
          <div>มาตรฐานการประกันคุณภาพภายนอกสถานศึกษา คณะกรรมการสำนักงานรับรองมาตรฐานและประเมินคุณภาพการศึกษา (สมศ.) พ.ศ. 2567 – 2571 ฉบับปรับปรุงเพิ่มเติม ลงวันที่ 1 ธันวาคม พ.ศ. 2566 มาตรฐาน ${esc(formatJoin(proposal.onesqaStandardIds))}</div>
        </div>
      </div>

      <div class="double-rule"></div>

      <div class="sec-title">1. หลักการและเหตุผล</div>
      ${rationaleParagraphs || '<p class="indent-para">-</p>'}
    `,
    // Sheet 2: Section 2 Objectives (O/KR)
    `
      <div class="sec-title" style="margin-top:0;">2. วัตถุประสงค์การดำเนินงาน</div>
      ${activitiesObjHtml}
    `,
    // Sheet 3: Section 3 Activity Success Table + Section 4 PDCA
    `
      <div class="sec-title" style="margin-top:0;">3. ผลลัพธ์ความสำเร็จระดับกิจกรรม</div>
      <table class="doc-tbl">
        <thead>
          <tr>
            <th style="width:6%;">ลำดับ</th>
            <th style="width:24%;">กิจกรรม</th>
            <th style="width:38%;">เงื่อนไขความสำเร็จ</th>
            <th style="width:11%;">ร้อยละ</th>
            <th style="width:21%;">เครื่องมือประเมินความสำเร็จ</th>
          </tr>
        </thead>
        <tbody>
          ${successRowsHtml || '<tr><td colspan="5" class="center">-</td></tr>'}
          <tr class="total-row">
            <td colspan="3" class="center">
              ความสำเร็จของกิจกรรมทั้ง ${(proposal.activities || []).length} กิจกรรม มีค่าเฉลี่ยความสำเร็จรวมกันไม่น้อยกว่า
            </td>
            <td class="num center">${fmtPct(grandAvg)}</td>
            <td></td>
          </tr>
        </tbody>
      </table>

      <div class="sec-title">4. ขั้นตอนการดำเนินงาน</div>
      <table class="doc-tbl">
        <thead>
          <tr>
            <th style="width:8%;">ลำดับ</th>
            <th style="width:66%;">ขั้นตอนการดำเนินงาน (PDCA)</th>
            <th style="width:26%;">ระยะเวลาดำเนินการ</th>
          </tr>
        </thead>
        <tbody>
          ${pdcaRowsHtml}
        </tbody>
      </table>
    `,
    // Sheet 4: Section 5 Budget
    `
      <div class="sec-title" style="margin-top:0;">
        5. ข้อมูลงบประมาณ
      </div>
      <div class="bold" style="margin:2px 0;">5.1 งบประมาณรายรับ</div>
      <table class="doc-tbl avoid-break">
        <thead>
          <tr>
            <th style="width:10%;">ข้อที่</th>
            <th>รายการ</th>
            <th style="width:22%;">จำนวนเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody>
          ${incomeRowsHtml}
          <tr class="total-row">
            <td colspan="2" class="center">รวมงบประมาณรายรับ (${esc(numberToThaiBahtText(totalIncome))})</td>
            <td class="num">${fmtMoney(totalIncome)}</td>
          </tr>
        </tbody>
      </table>

      <div class="bold" style="margin:6px 0 2px 0;">5.2 งบประมาณรายจ่าย</div>
      ${expenseTablesHtml}
      <table class="doc-tbl avoid-break">
        <tbody>
          <tr class="total-row">
            <td class="center">รวมงบประมาณรายจ่ายทั้งสิ้น (${esc(numberToThaiBahtText(totalExpense))})</td>
            <td class="num" style="width:22%;">${fmtMoney(totalExpense)}</td>
          </tr>
        </tbody>
      </table>
    `,
    // Sheet 5: Section 6 Support Info + Section 7 Expected Benefits + Proposer Sign
    `
      <div class="sec-title" style="margin-top:0;">6. ข้อมูลสนับสนุนการดำเนินงาน</div>
      <table class="doc-tbl avoid-break">
        <tbody>
          <tr>
            <td class="bold center" style="width:24%; background:#eef4fb;">กลุ่มเป้าหมาย (เชิงปริมาณ)</td>
            <td>${nl2br(proposal.supportQuantitative)}</td>
          </tr>
          <tr>
            <td class="bold center" style="background:#eef4fb;">กลุ่มเป้าหมาย (เชิงคุณภาพ)</td>
            <td>${nl2br(proposal.supportQualitative)}</td>
          </tr>
          <tr>
            <td class="bold center" style="background:#eef4fb;">สถานที่</td>
            <td>${nl2br(proposal.supportLocation)}</td>
          </tr>
          <tr>
            <td class="bold center" style="background:#eef4fb;">ระยะเวลา</td>
            <td>${nl2br(proposal.supportDuration)}</td>
          </tr>
        </tbody>
      </table>

      <div class="sec-title">7. ประโยชน์ที่คาดว่าจะได้รับ</div>
      <div style="padding-left:1cm;">
        ${(proposal.expectedBenefits || [])
          .filter((b) => b.trim().length > 0)
          .map((b, idx) => `<div style="margin-bottom:3px;">${idx + 1}. ${esc(b)}</div>`)
          .join('') || '<div>-</div>'}
      </div>

      <div class="sig-line avoid-break" style="margin-top:28px;">
        <div>ลงชื่อ...........................................................</div>
        <div>(${esc(proposal.responsibleName)})</div>
        <div>ผู้รับผิดชอบโครงการ</div>
        <div>วันที่ ${esc(formatThaiDate(proposal.proposerSignedDate))}</div>
      </div>
    `,
    // Sheet 6: Section 8 Executive Approvals (5 Executives)
    `
      <div class="sec-title" style="margin-top:0;">8. ความคิดเห็นคณะผู้บริหาร</div>
      <table class="sig-grid avoid-break">
        <tr>
          <td>
            <div class="bold">ได้ตรวจสอบรายละเอียดโครงการเรียบร้อยแล้ว</div>
            <div style="margin-top:4px;">${chk(revProj?.decision === 'approved')} เห็นควรอนุมัติ</div>
            <div style="margin-top:3px;">${chk(revProj?.decision === 'rejected')} เห็นควรไม่อนุมัติ เนื่องจาก</div>
            <div class="reason-dot-line${revProj?.reason ? ' has-text' : ''}">${revProj?.reason ? esc(revProj.reason) : '................................................................................................................................................'}</div>
            <div class="sig-line">
              <div>ลงชื่อ......................................................</div>
              <div>(${esc(revProj?.fullName || 'นายรุสดี แวนาแซ')})</div>
              <div>${esc(revProj?.position || 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม')}</div>
              <div class="bold">${esc(revProj?.roleLabel || 'ผู้ตรวจสอบโครงการ')}</div>
              <div>วันที่ ${esc(formatThaiDate(revProj?.signedDate))}</div>
            </div>
          </td>
          <td>
            <div class="bold">ได้ตรวจสอบงบประมาณโครงการเรียบร้อยแล้ว</div>
            <div style="margin-top:4px;">${chk(revBgt?.decision === 'approved')} เห็นควรอนุมัติ</div>
            <div style="margin-top:3px;">${chk(revBgt?.decision === 'rejected')} เห็นควรไม่อนุมัติ เนื่องจาก</div>
            <div class="reason-dot-line${revBgt?.reason ? ' has-text' : ''}">${revBgt?.reason ? esc(revBgt.reason) : '................................................................................................................................................'}</div>
            <div class="sig-line">
              <div>ลงชื่อ......................................................</div>
              <div>(${esc(revBgt?.fullName || 'นางสาวนูรอีมาน ระนี')})</div>
              <div>${esc(revBgt?.position || 'หัวหน้าสำนักงานบริหารโรงเรียน')}</div>
              <div class="bold">${esc(revBgt?.roleLabel || 'ผู้ตรวจสอบงบประมาณ')}</div>
              <div>วันที่ ${esc(formatThaiDate(revBgt?.signedDate))}</div>
            </div>
          </td>
        </tr>
        <tr>
          <td>
            <div class="sig-line" style="margin-top:14px;">
              <div>ลงชื่อ......................................................</div>
              <div>(${esc(deputy?.fullName || 'นายอับดุลฮากีม ตานอ')})</div>
              <div>${esc(deputy?.position || 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์')}</div>
              <div class="bold">${esc(deputy?.roleLabel || 'ผู้เห็นชอบโครงการ')}</div>
              <div>วันที่ ${esc(formatThaiDate(deputy?.signedDate))}</div>
            </div>
          </td>
          <td>
            <div class="sig-line" style="margin-top:14px;">
              <div>ลงชื่อ......................................................</div>
              <div>(${esc(director?.fullName || 'นางอรชร สะอะ')})</div>
              <div>${esc(director?.position || 'ผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์')}</div>
              <div class="bold">${esc(director?.roleLabel || 'ผู้อนุมัติโครงการ')}</div>
              <div>วันที่ ${esc(formatThaiDate(director?.signedDate))}</div>
            </div>
          </td>
        </tr>
        <tr>
          <td colspan="2">
            <div class="sig-line" style="margin-top:12px;">
              <div>ลงชื่อ......................................................</div>
              <div>(${esc(manager?.fullName || 'นายมายิด เจ๊ะเล๊าะ')})</div>
              <div>${esc(manager?.position || 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์')}</div>
              <div class="bold">${esc(manager?.roleLabel || 'ผู้อนุมัติงบประมาณ')}</div>
              <div>วันที่ ${esc(formatThaiDate(manager?.signedDate))}</div>
            </div>
          </td>
        </tr>
      </table>
    `
  ];

  const sheetsHtml = pageBodies
    .map((body, idx) =>
      wrapA4Sheet({
        sheetIndex: idx + 1,
        totalSheets: pageBodies.length,
        headerLeft: docHeaderLeft,
        headerRight: `หน้า ${idx + 1}`,
        footerLeft: docFooterLeft,
        footerRight: `ปีการศึกษา ${esc(proposal.fiscalYear)}`,
        bodyHtml: body
      })
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>แบบเสนอ${esc(proposal.title)} ปีการศึกษา ${esc(proposal.fiscalYear)}</title>
  ${htmlHeadLinks}
  <style>${css}</style>
</head>
<body>
  <div class="a4-document">
    ${sheetsHtml}
  </div>
</body>
</html>`;
}

export function buildEvaluationPrintHtml(
  proposal: ProjectProposal,
  ev: ProjectEvaluationReport
): string {
  const { htmlHeadLinks, css } = buildSharedPrintStyles();

  const plannedIncomeTotal = (ev.incomeRows || []).reduce((s, r) => s + Number(r.plannedAmount || 0), 0);
  const actualIncomeTotal = (ev.incomeRows || []).reduce((s, r) => s + Number(r.actualAmount || 0), 0);
  const incomeDiff = Number((actualIncomeTotal - plannedIncomeTotal).toFixed(2));

  const plannedExpenseTotal = (ev.expenseRows || []).reduce((s, r) => s + Number(r.plannedAmount || 0), 0);
  const actualExpenseTotal = (ev.expenseRows || []).reduce((s, r) => s + Number(r.actualAmount || 0), 0);
  const expenseDiff = Number((actualExpenseTotal - plannedExpenseTotal).toFixed(2));
  const remainingBudget = Number((actualIncomeTotal - actualExpenseTotal).toFixed(2));

  const { targetAvg, actualAvg, opecQuality } = computeEvaluationOutcomeOverall(ev);

  // Split photos into pages of 2 photos each (max 5 pages)
  const photoPages: Array<typeof ev.photos> = [];
  const photos = (ev.photos || []).slice(0, 10);
  for (let i = 0; i < photos.length; i += 2) {
    photoPages.push(photos.slice(i, i + 2));
  }

  const appendixDividerPages: string[] = [];
  if (ev.attachments?.committeeOrder) {
    appendixDividerPages.push('คำสั่งแต่งตั้งคณะกรรมการดำเนินโครงการ/กิจกรรม');
  }
  if (ev.attachments?.satisfactionTool || ev.attachments?.questionnaireTool || ev.attachments?.observationTool) {
    const subItems = [
      ev.attachments?.satisfactionTool ? '- ประเมินความพึงพอใจ' : '',
      ev.attachments?.questionnaireTool ? '- แบบสอบถาม' : '',
      ev.attachments?.observationTool ? '- แบบสังเกต' : ''
    ]
      .filter(Boolean)
      .join('<br/>');
    appendixDividerPages.push(
      `ตัวอย่างเครื่องมือวัดและประเมินผล<div style="text-align:left; font-weight:400; font-size:16pt; margin-top:14px;">${subItems}</div>`
    );
  }
  if (ev.attachments?.participantList) {
    appendixDividerPages.push('รายชื่อผู้เข้าร่วมกิจกรรม (ถ้ามี)');
  }
  if (ev.attachments?.speakerInvitation) {
    appendixDividerPages.push('หนังสือเชิญเป็นวิทยากร (ถ้ามี)');
  }
  if (ev.attachments?.supportRequestLetter) {
    appendixDividerPages.push('หนังสือขอความอนุเคราะห์ต่าง ๆ (ถ้ามี)');
  }
  if (ev.attachments?.otherDocuments) {
    appendixDividerPages.push(
      `เอกสารอื่น ๆ (ถ้ามี)${ev.attachments.otherDocumentsNote ? `<div style="font-weight:400; font-size:16pt; margin-top:12px;">${esc(ev.attachments.otherDocumentsNote)}</div>` : ''}`
    );
  }

  interface EvalPageSpec {
    headerLeft?: string;
    headerRight?: string;
    footerLeft?: string;
    footerRight?: string;
    hideHeaderFooter?: boolean;
    bodyHtml: string;
  }

  const evalHeaderLeft = esc(`รายงานผลการดำเนิน${ev.projectTitle}`);
  const evalFooterLeft = esc(SCHOOL_INFO.schoolNameTh);

  const pages: EvalPageSpec[] = [
    // 1. หน้าปก
    {
      hideHeaderFooter: true,
      bodyHtml: `
        <div class="cover-page">
          <div style="width:100%;">
            <div class="cover-title">รายงานผลการดำเนินโครงการ</div>
            <div class="cover-title">ตามแผนปฏิบัติงานประจำปีการศึกษา ${esc(ev.fiscalYear)}</div>
            <div style="margin-top:24px; font-size:18pt;">
              <span class="bold">โครงการ</span> &nbsp; <span class="dot-fill" style="min-width:68%;">${esc(ev.projectTitle)}</span>
            </div>
            <div style="margin-top:10px; font-size:16pt; color:#334155;">
              ผู้รับผิดชอบโครงการ: ${esc(ev.responsibleName)} (${esc(proposal.department)})
            </div>
          </div>

          <div class="cover-school">
            <div>${esc(SCHOOL_INFO.schoolNameTh)}</div>
            <div>${esc(SCHOOL_INFO.district)} ${esc(SCHOOL_INFO.province)}</div>
            <div>${esc(SCHOOL_INFO.affiliation)}</div>
          </div>
        </div>
      `
    },
    // 2. บันทึกข้อความ (หน้า ก)
    {
      headerLeft: '',
      headerRight: 'ก',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="center bold" style="font-size:20pt; margin-bottom:8px;">บันทึกข้อความ</div>
        <div style="line-height:1.5;">
          <div><span class="bold">ฝ่าย</span> <span class="dot-fill" style="min-width:34%;">${esc(ev.memoDepartment)}</span> &nbsp; ${esc(SCHOOL_INFO.schoolNameTh)} ${esc(SCHOOL_INFO.district)} ${esc(SCHOOL_INFO.province)}</div>
          <div><span class="bold">ที่</span> <span class="dot-fill" style="min-width:34%;">${esc(ev.memoDocNo)}</span> &nbsp; <span class="bold">วันที่</span> <span class="dot-fill" style="min-width:34%;">${esc(formatThaiDate(ev.memoDate))}</span></div>
          <div><span class="bold">เรียน</span> &nbsp; ผู้อำนวยการ${esc(SCHOOL_INFO.schoolNameTh)}</div>
          <div><span class="bold">เรื่อง</span> &nbsp; รายงานสรุปผลประเมินโครงการ/กิจกรรม ประจำปีการศึกษา ${esc(ev.fiscalYear)}</div>
        </div>
        <div class="double-rule" style="margin:6px 0 10px 0;"></div>

        <p class="indent-para">
          ตามที่ข้าพเจ้า <span class="dot-fill">${esc(ev.responsibleName)}</span> ตำแหน่ง <span class="dot-fill">${esc(proposal.responsiblePosition || 'ผู้รับผิดชอบโครงการ')}</span> ได้รับมอบหมายให้รับผิดชอบ <span class="bold">${esc(ev.projectTitle)}</span> ตามแผนปฏิบัติการประจำปีการศึกษา ${esc(ev.fiscalYear)} เพื่อดำเนินการบริหารโครงการให้เป็นไปตามวัตถุประสงค์ของโครงการตามที่ได้เสนอจัดโครงการไปแล้วนั้น
        </p>
        <p class="indent-para">
          บัดนี้ การดำเนิน<span class="bold">${esc(ev.projectTitle)}</span> ได้ดำเนินการเสร็จสิ้นเรียบร้อยแล้ว ตามเอกสารดังแนบ
        </p>
        <p class="indent-para">จึงเรียนมาเพื่อโปรดทราบ</p>

        <div class="sig-line" style="margin:10px 0 14px 0; text-align:right; padding-right:20px;">
          <div>ลงชื่อ......................................................ผู้รับผิดชอบโครงการ</div>
          <div style="padding-right:42px;">(${esc(ev.responsibleName)})</div>
        </div>

        <table class="sig-grid avoid-break">
          <tr>
            <td>
              <div class="bold">${esc(ev.memoDeptHead.roleLabel)}</div>
              <div style="min-height:22px; margin-top:3px;">${esc(ev.memoDeptHead.comment || '...................................................................')}</div>
              <div class="sig-line" style="margin-top:8px;">
                <div>ลงชื่อ...................................................</div>
                <div>(${esc(ev.memoDeptHead.fullName || '........................................')})</div>
                <div>ตำแหน่ง ${esc(ev.memoDeptHead.position || '........................................')}</div>
              </div>
            </td>
            <td>
              <div class="bold">${esc(ev.memoOfficeHead.roleLabel)}</div>
              <div style="min-height:22px; margin-top:3px;">${esc(ev.memoOfficeHead.comment || '...................................................................')}</div>
              <div class="sig-line" style="margin-top:8px;">
                <div>ลงชื่อ...................................................</div>
                <div>(${esc(ev.memoOfficeHead.fullName || 'นายรุสดี แวนาแซ')})</div>
                <div>ตำแหน่ง ${esc(ev.memoOfficeHead.position || 'หัวหน้าสำนักงานผู้อำนวยการและนวัตกรรม')}</div>
              </div>
            </td>
          </tr>
          <tr>
            <td>
              <div class="bold">${esc(ev.memoDeputyDirector.roleLabel)}</div>
              <div style="min-height:22px; margin-top:3px;">${esc(ev.memoDeputyDirector.comment || '...................................................................')}</div>
              <div class="sig-line" style="margin-top:8px;">
                <div>ลงชื่อ...................................................</div>
                <div>(${esc(ev.memoDeputyDirector.fullName || 'นายอับดุลฮากีม ตานอ')})</div>
                <div>ตำแหน่ง ${esc(ev.memoDeputyDirector.position || 'รองผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์')}</div>
              </div>
            </td>
            <td>
              <div class="bold">${esc(ev.memoManager.roleLabel)}</div>
              <div style="min-height:22px; margin-top:3px;">${esc(ev.memoManager.comment || '...................................................................')}</div>
              <div class="sig-line" style="margin-top:8px;">
                <div>ลงชื่อ...................................................</div>
                <div>(${esc(ev.memoManager.fullName || 'นายมายิด เจ๊ะเล๊าะ')})</div>
                <div>ตำแหน่ง ${esc(ev.memoManager.position || 'ผู้จัดการโรงเรียนอิบนูอัฟฟานบูรณวิทย์')}</div>
              </div>
            </td>
          </tr>
          <tr>
            <td colspan="2">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:14px;">
                <div style="flex:1;">
                  <div class="bold">ความคิดเห็นของผู้อำนวยการ</div>
                  <div style="margin-top:4px;">${chk(ev.memoDirectorDecision === 'certified')} รับรองผลการดำเนินงานโครงการ</div>
                  <div style="margin-top:4px;">${chk(ev.memoDirectorDecision === 'revise')} เห็นควรแก้ไข ดังนี้ ${ev.memoDirectorReviseNote ? `<span class="dot-fill">${esc(ev.memoDirectorReviseNote)}</span>` : '.......................................'}</div>
                </div>
                <div class="sig-line" style="width:48%; margin-top:4px;">
                  <div>ลงชื่อ...................................................</div>
                  <div>(นางอรชร สะอะ)</div>
                  <div>ตำแหน่ง ผู้อำนวยการโรงเรียนอิบนูอัฟฟานบูรณวิทย์</div>
                </div>
              </div>
            </td>
          </tr>
        </table>
      `
    },
    // 3. คำนำ
    {
      headerLeft: '',
      headerRight: 'ข',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="center bold" style="font-size:20pt; margin-bottom:18px;">คำนำ</div>
        <p class="indent-para">
          รายงานผลการดำเนิน<span class="bold">${esc(ev.projectTitle)}</span> ฉบับนี้ จัดทำขึ้นเพื่อรวบรวมหลักฐานเอกสารต่าง ๆ ที่เกี่ยวข้องกับการดำเนินงานของโครงการ รูปแบบการจัดกิจกรรมที่ส่งเสริมให้ผู้เรียนมีศักยภาพ การดำเนินงานที่ส่งเสริมการมีส่วนร่วมของชุมชนและหน่วยงานภายนอก รายงานฉบับนี้ได้รวบรวมผลการดำเนินงาน การวิเคราะห์ผลการดำเนินงานตามตัวชี้วัดความสำเร็จของโครงการ การสรุปผลความสำเร็จและความพึงพอใจของผู้ที่มีส่วนร่วมในการดำเนินงาน ประมวลภาพการจัดกิจกรรมและหลักฐานที่เกี่ยวข้อง ทั้งนี้เพื่อเป็นส่วนหนึ่งในการนำข้อมูลสำหรับการวางแผนการดำเนินงานตามแผนปฏิบัติการประจำปีของ${esc(SCHOOL_INFO.schoolNameTh)} เป็นข้อมูลพื้นฐานประกอบการตัดสินใจต่าง ๆ ของผู้บริหารในการพัฒนาคุณภาพการศึกษาของ${esc(SCHOOL_INFO.schoolNameTh)} ให้มีคุณภาพ สามารถพัฒนานักเรียนให้มีมาตรฐานทางการศึกษา เป็นข้อมูลสำหรับบุคลากรและผู้ที่เกี่ยวข้องสำหรับการจัดกิจกรรมต่าง ๆ เพื่อยกระดับคุณภาพการศึกษาของนักเรียน สร้างความเชื่อมั่นต่อผู้ปกครองนักเรียนต่อไป อินชาอัลลอฮฺ
        </p>
        <div class="sig-line" style="margin-top:36px; text-align:right; padding-right:28px;">
          <div>ลงชื่อ......................................................ประธานโครงการ</div>
          <div style="padding-right:42px;">(${esc(ev.prefaceChairName || ev.responsibleName)})</div>
          <div style="padding-right:24px;">วันที่ ${esc(formatThaiDate(ev.prefaceDate))}</div>
        </div>
      `
    },
    // 4. สารบัญ
    {
      headerLeft: '',
      headerRight: 'ค',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="center bold" style="font-size:20pt; margin-bottom:16px;">สารบัญ</div>
        <div style="text-align:right; font-weight:700; margin-bottom:6px;">หน้า</div>
        <div class="toc-row">
          <span>บันทึกข้อความรายงานผลการดำเนินโครงการ</span>
          <span class="toc-dots"></span>
          <span>ก</span>
        </div>
        <div class="toc-row">
          <span>คำนำ</span>
          <span class="toc-dots"></span>
          <span>ข</span>
        </div>
        <div class="toc-row">
          <span>แบบรายงานการดำเนินงานโครงการ</span>
          <span class="toc-dots"></span>
          <span>1</span>
        </div>
        <div style="margin-top:12px;">
          <div class="bold">ภาคผนวก</div>
          <div style="padding-left:20px; line-height:1.55;">
            ${ev.attachments?.activityPhotos ? '<div>- ประมวลภาพการดำเนินงานโครงการ/กิจกรรม</div>' : ''}
            ${ev.attachments?.committeeOrder ? '<div>- คำสั่งแต่งตั้งคณะกรรมการดำเนินโครงการ/กิจกรรม</div>' : ''}
            ${ev.attachments?.satisfactionTool || ev.attachments?.questionnaireTool || ev.attachments?.observationTool ? '<div>- ตัวอย่างเครื่องมือวัดและประเมินผล (แบบประเมินความพึงพอใจ / แบบสอบถาม / แบบสังเกต)</div>' : ''}
            ${ev.attachments?.participantList ? '<div>- รายชื่อผู้เข้าร่วมกิจกรรม (ถ้ามี)</div>' : ''}
            ${ev.attachments?.speakerInvitation ? '<div>- จดหมายเชิญเป็นวิทยากร (ถ้ามี)</div>' : ''}
            ${ev.attachments?.supportRequestLetter ? '<div>- หนังสือขอความอนุเคราะห์ต่าง ๆ (ถ้ามี)</div>' : ''}
            ${ev.attachments?.otherDocuments ? `<div>- เอกสารอื่น ๆ ${ev.attachments.otherDocumentsNote ? `(${esc(ev.attachments.otherDocumentsNote)})` : '(ถ้ามี)'}</div>` : ''}
          </div>
        </div>
      `
    },
    // 5. รายงานผลหน้า 1 (ข้อ 1–7.1)
    {
      headerLeft: evalHeaderLeft,
      headerRight: '1',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="center bold" style="font-size:18pt;">${esc(SCHOOL_INFO.schoolNameTh)}</div>
        <div class="center bold" style="font-size:17pt;">แบบรายงานผลการดำเนินงานตามแผนปฏิบัติการ ประจำปีการศึกษา ${esc(ev.fiscalYear)}</div>
        <div class="double-rule" style="margin:6px 0 10px 0;"></div>

        <div style="line-height:1.45;">
          <div><span class="bold">1. ชื่อโครงการ</span> &nbsp; ${esc(ev.projectTitle)}</div>
          <div>
            <span class="bold">2. สอดคล้องประเด็นยุทธศาสตร์โรงเรียน ระดับ</span> &nbsp;
            <span style="margin-right:16px;">${chk(ev.strategyLevelKindergarten)} ปฐมวัย</span>
            <span>${chk(ev.strategyLevelBasic)} ขั้นพื้นฐาน</span>
          </div>
          <div style="padding-left:1cm;">วัตถุประสงค์ประเด็นยุทธศาสตร์โรงเรียนที่ (O): ${esc(ev.strategyObjectiveText || '-')}</div>
          <div style="padding-left:1cm;">ผลลัพธ์ที่สำคัญของวัตถุประสงค์ O ข้อที่ (KR): ${esc(ev.strategyKrText || '-')}</div>
          <div><span class="bold">3. สนองมาตรฐานการศึกษา</span></div>
          <div style="padding-left:1cm;">${esc(ev.educationStandard1 || '-')}</div>
          ${ev.educationStandard2 ? `<div style="padding-left:1cm;">${esc(ev.educationStandard2)}</div>` : ''}
          <div><span class="bold">4. ผู้รับผิดชอบ</span> &nbsp; ${esc(ev.responsibleName)}</div>
          <div><span class="bold">5. วัตถุประสงค์</span></div>
          <div style="padding-left:1cm;">
            ${(ev.objectivesList || [])
              .map((o, i) => `<div>${i + 1}. ${esc(o)}</div>`)
              .join('')}
            <div style="margin-top:3px;">
              <span class="bold">ผลการดำเนินโครงการ</span> &nbsp;
              <span style="margin-right:18px;">${chk(ev.objectiveAchieved === 'achieved')} บรรลุวัตถุประสงค์</span>
              <span>${chk(ev.objectiveAchieved === 'not_achieved')} ไม่บรรลุวัตถุประสงค์</span>
            </div>
          </div>
          <div><span class="bold">6. ระยะเวลาดำเนินการ</span></div>
          <div style="padding-left:1cm;">
            <span style="margin-right:24px;">${chk(ev.scheduleStatus === 'on_time')} เป็นไปตามแผนที่กำหนด</span>
            <span>${chk(ev.scheduleStatus === 'delayed')} ล่าช้ากว่ากำหนด</span>
          </div>
        </div>

        <div class="sec-title">7. สรุปงบประมาณ</div>
        <div class="bold" style="margin:2px 0;">7.1 รายละเอียดรายรับ (งบจากโรงเรียน / งบจากขอความอนุเคราะห์ / อื่น ๆ)</div>
        <table class="doc-tbl avoid-break">
          <thead>
            <tr>
              <th rowspan="2" style="width:62%; vertical-align:middle;">รายการ</th>
              <th colspan="2">จำนวนเงิน (บาท)</th>
            </tr>
            <tr>
              <th style="width:19%;">ตามแผนโครงการ</th>
              <th style="width:19%;">เกิดขึ้นจริง</th>
            </tr>
          </thead>
          <tbody>
            ${(ev.incomeRows || [])
              .map(
                (r, i) => `
              <tr>
                <td>${i + 1}. ${esc(r.itemName)}</td>
                <td class="num">${fmtMoney(r.plannedAmount)}</td>
                <td class="num">${fmtMoney(r.actualAmount)}</td>
              </tr>
            `
              )
              .join('')}
            <tr class="total-row">
              <td class="center">รวมรายรับ</td>
              <td class="num">${fmtMoney(plannedIncomeTotal)}</td>
              <td class="num">${fmtMoney(actualIncomeTotal)}</td>
            </tr>
          </tbody>
        </table>
        <div style="padding-left:0.8cm;">
          <span class="bold">สรุปงบประมาณรายรับ</span> &nbsp;
          <span style="margin-right:12px;">${chk(incomeDiff > 0)} เกิดขึ้นจริงมากกว่าแผน ${incomeDiff > 0 ? fmtMoney(incomeDiff) : '.........'} บาท</span>
          <span>${chk(incomeDiff < 0)} เกิดขึ้นจริงน้อยกว่าแผน ${incomeDiff < 0 ? fmtMoney(Math.abs(incomeDiff)) : '.........'} บาท</span>
          ${incomeDiff === 0 ? ' <span>(ตรงตามแผนที่กำหนด)</span>' : ''}
        </div>
      `
    },
    // 6. รายงานผลหน้า 2 (ข้อ 7.2 – 8.2)
    {
      headerLeft: evalHeaderLeft,
      headerRight: '2',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="bold" style="margin:0 0 3px 0;">7.2 รายละเอียดรายจ่าย</div>
        <table class="doc-tbl">
          <thead>
            <tr>
              <th rowspan="2" style="width:62%; vertical-align:middle;">รายการ</th>
              <th colspan="2">จำนวนเงิน (บาท)</th>
            </tr>
            <tr>
              <th style="width:19%;">ตามแผนโครงการ</th>
              <th style="width:19%;">เกิดขึ้นจริง</th>
            </tr>
          </thead>
          <tbody>
            ${(ev.expenseRows || [])
              .map(
                (r, i) => `
              <tr>
                <td>${i + 1}. ${esc(r.itemName)}</td>
                <td class="num">${fmtMoney(r.plannedAmount)}</td>
                <td class="num">${fmtMoney(r.actualAmount)}</td>
              </tr>
            `
              )
              .join('')}
            <tr class="total-row">
              <td class="center">รวมรายจ่าย</td>
              <td class="num">${fmtMoney(plannedExpenseTotal)}</td>
              <td class="num">${fmtMoney(actualExpenseTotal)}</td>
            </tr>
          </tbody>
        </table>
        <div style="padding-left:0.8cm; margin-bottom:8px; line-height:1.45;">
          <div>
            <span class="bold">รายจ่าย</span> &nbsp;
            <span style="margin-right:12px;">${chk(expenseDiff > 0)} งบที่เกิดขึ้นจริงมากกว่าแผน จำนวน ${expenseDiff > 0 ? fmtMoney(expenseDiff) : '.............'} บาท</span>
            <span>${chk(expenseDiff < 0)} งบที่เกิดขึ้นจริงน้อยกว่าแผน จำนวน ${expenseDiff < 0 ? fmtMoney(Math.abs(expenseDiff)) : '.............'} บาท</span>
          </div>
          <div>
            <span class="bold">งบประมาณคงเหลือสุทธิ (รายรับจริง - รายจ่ายจริง):</span> &nbsp;
            <span class="bold">${fmtMoney(remainingBudget)} บาท</span> (${esc(numberToThaiBahtText(remainingBudget))})
          </div>
        </div>

        <div class="sec-title">8. ผลสำเร็จของโครงการ</div>
        <div class="bold" style="margin:2px 0;">8.1 ผลสำเร็จตามตัวชี้วัดความสำเร็จ มุมมองด้านผลผลิต (Out Put)</div>
        <table class="doc-tbl avoid-break">
          <thead>
            <tr>
              <th rowspan="2" style="width:68%; vertical-align:middle;">ตัวชี้วัดความสำเร็จ</th>
              <th colspan="2">ผลสำเร็จ</th>
            </tr>
            <tr>
              <th style="width:16%;">เป้าหมาย</th>
              <th style="width:16%;">ผลการดำเนิน</th>
            </tr>
          </thead>
          <tbody>
            ${(ev.outputRows || [])
              .map(
                (r, i) => `
              <tr>
                <td>${i + 1}. ${esc(r.indicator)}</td>
                <td class="num center">${fmtPct(r.targetValue)}</td>
                <td class="num center">${fmtPct(r.actualValue)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
        <div style="padding-left:0.8cm; margin-bottom:8px;">
          <div class="bold">สรุปด้านปริมาณ / ด้านผลผลิต (Out Put)</div>
          <div>
            <span style="margin-right:20px;">${chk(ev.outputSummaryStatus === 'above')} สูงกว่าเป้าหมาย</span>
            <span style="margin-right:20px;">${chk(ev.outputSummaryStatus === 'equal')} เท่ากับเป้าหมาย</span>
            <span>${chk(ev.outputSummaryStatus === 'below')} ต่ำกว่าเป้าหมาย</span>
          </div>
          <div><span class="bold">คำอธิบาย:</span> ${nl2br(ev.outputSummaryNote || '-')}</div>
        </div>

        <div class="bold" style="margin:6px 0 3px 0;">8.2 ผลสำเร็จตามตัวชี้วัดความสำเร็จ มุมมองด้านผลลัพธ์หรือคุณค่า (Out Come / Value)</div>
        <table class="doc-tbl avoid-break">
          <thead>
            <tr>
              <th rowspan="2" style="width:52%; vertical-align:middle;">ตัวชี้วัดความสำเร็จ</th>
              <th colspan="4">ร้อยละของผลสำเร็จจากผลการดำเนิน</th>
            </tr>
            <tr>
              <th style="width:12%;">เป้าหมาย</th>
              <th style="width:12%;">โรงเรียน</th>
              <th style="width:12%;">ผู้ปกครอง</th>
              <th style="width:12%;">เฉลี่ย</th>
            </tr>
          </thead>
          <tbody>
            ${(ev.outcomeRows || [])
              .map(
                (r, i) => `
              <tr>
                <td>${i + 1}. ${esc(r.indicator)}</td>
                <td class="num center">${fmtPct(r.targetPercent)}</td>
                <td class="num center">${fmtPct(r.schoolPercent)}</td>
                <td class="num center">${fmtPct(r.parentPercent)}</td>
                <td class="num center bold">${fmtPct(computeOutcomeRowAverage(r))}</td>
              </tr>
            `
              )
              .join('')}
            <tr class="total-row">
              <td class="center">เฉลี่ยรวม (ระดับคุณภาพ สช.: ระดับ ${opecQuality.level} — ${esc(opecQuality.label)})</td>
              <td class="num center">${fmtPct(targetAvg)}</td>
              <td colspan="2" class="center">เกณฑ์ ${esc(opecQuality.rangeText)}%</td>
              <td class="num center">${fmtPct(actualAvg)}</td>
            </tr>
          </tbody>
        </table>
        <div style="padding-left:0.8cm;">
          <div class="bold">สรุปด้านคุณภาพ / ผลลัพธ์หรือคุณค่า (Out Come / Value)</div>
          <div>
            <span style="margin-right:20px;">${chk(ev.outcomeSummaryStatus === 'very_satisfied')} พอใจมาก</span>
            <span style="margin-right:20px;">${chk(ev.outcomeSummaryStatus === 'satisfied')} น่าพอใจ</span>
            <span>${chk(ev.outcomeSummaryStatus === 'needs_improvement')} ต้องปรับปรุง</span>
          </div>
          <div><span class="bold">คำอธิบาย:</span> ${nl2br(ev.outcomeSummaryNote || '-')}</div>
        </div>
      `
    },
    // 7. รายงานผลหน้า 3 (ข้อ 9–10 + ลงชื่อ)
    {
      headerLeft: evalHeaderLeft,
      headerRight: '3',
      footerLeft: evalFooterLeft,
      footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
      bodyHtml: `
        <div class="sec-title" style="margin-top:0;">9. การมีส่วนร่วมของหน่วยงานภายนอกหรือชุมชน</div>
        <p class="indent-para" style="margin-bottom:4px;">
          การดำเนินงานของ<span class="bold">${esc(ev.projectTitle)}</span> ได้มีหน่วยงานภายนอกและชุมชนเข้ามามีส่วนร่วมในการดำเนินงานในด้านต่าง ๆ ดังนี้
        </p>
        <div style="padding-left:1.2cm;">
          ${(ev.communityParticipation || [])
            .filter(Boolean)
            .map((item, idx) => `<div>${idx + 1}) ${esc(item)}</div>`)
            .join('') || '<div>-</div>'}
        </div>

        <div class="sec-title">10. สรุปในภาพรวม</div>
        <div style="padding-left:0.8cm; line-height:1.45;">
          <div class="bold">10.1 จุดเด่นของโครงการ/กิจกรรม</div>
          <div style="padding-left:0.8cm; margin-bottom:8px;">${nl2br(ev.strengths || '-')}</div>

          <div class="bold">10.2 จุดควรพัฒนาของโครงการ/กิจกรรม</div>
          <div style="padding-left:0.8cm; margin-bottom:8px;">${nl2br(ev.improvements || '-')}</div>

          <div class="bold">10.3 ข้อเสนอแนะเพื่อการพัฒนางานโครงการ/กิจกรรม (จากแบบประเมินทั้งผู้ร่วมงาน - ผู้ปกครอง - อื่น ๆ)</div>
          <div style="padding-left:0.8cm; margin-bottom:8px;">${nl2br(ev.recommendations || '-')}</div>
        </div>

        <div class="sig-line avoid-break" style="margin-top:26px; text-align:right; padding-right:24px;">
          <div>ลงชื่อ......................................................</div>
          <div style="padding-right:16px;">(${esc(ev.responsibleName)})</div>
          <div style="padding-right:36px;">ผู้รับผิดชอบโครงการ</div>
        </div>
      `
    },
    // 8. หน้าคั่นภาคผนวก
    {
      hideHeaderFooter: true,
      bodyHtml: `
        <div class="appendix-divider">
          <div style="font-size:28pt; font-weight:700;">ภาคผนวก</div>
        </div>
      `
    }
  ];

  // ประมวลภาพ (หน้าละ 2 รูป)
  if (ev.attachments?.activityPhotos) {
    if (photoPages.length > 0) {
      photoPages.forEach((pair, pageIdx) => {
        pages.push({
          headerLeft: evalHeaderLeft,
          headerRight: `ภาคผนวก (ภาพ ${pageIdx + 1}/${photoPages.length})`,
          footerLeft: evalFooterLeft,
          footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
          bodyHtml: `
            <div class="center bold" style="font-size:17pt; margin-bottom:12px;">
              ประมวลภาพการดำเนินงานโครงการ/กิจกรรม (แผ่นที่ ${pageIdx + 1}/${photoPages.length})
            </div>
            ${pair
              .map(
                (photo, pIdx) => `
              <div class="photo-slot">
                <img src="${esc(photo.dataUrl)}" alt="${esc(photo.caption || `ภาพกิจกรรม ${pageIdx * 2 + pIdx + 1}`)}" />
                <div style="font-size:15pt; font-weight:600; color:#1e293b;">
                  ภาพที่ ${pageIdx * 2 + pIdx + 1}: ${esc(photo.caption || 'ภาพกิจกรรมการดำเนินโครงการ')}
                </div>
              </div>
            `
              )
              .join('')}
          `
        });
      });
    } else {
      pages.push({
        headerLeft: evalHeaderLeft,
        headerRight: 'ภาคผนวก',
        footerLeft: evalFooterLeft,
        footerRight: `ปีการศึกษา ${esc(ev.fiscalYear)}`,
        bodyHtml: `
          <div class="appendix-divider">
            <div style="font-size:20pt; font-weight:700;">ประมวลภาพการดำเนินงานโครงการ/กิจกรรม</div>
            <div style="color:#64748b; margin-top:6px;">(หน้าละ 2 รูป จำนวนสูงสุด 5 หน้า)</div>
          </div>
        `
      });
    }
  }

  // หน้าคั่นเอกสารแนบภาคผนวก
  appendixDividerPages.forEach((heading) => {
    pages.push({
      hideHeaderFooter: true,
      bodyHtml: `
        <div class="appendix-divider">
          <div style="font-size:20pt; font-weight:700;">${heading}</div>
        </div>
      `
    });
  });

  const sheetsHtml = pages
    .map((p, idx) =>
      wrapA4Sheet({
        sheetIndex: idx + 1,
        totalSheets: pages.length,
        headerLeft: p.headerLeft,
        headerRight: p.headerRight,
        footerLeft: p.footerLeft,
        footerRight: p.footerRight,
        hideHeaderFooter: p.hideHeaderFooter,
        bodyHtml: p.bodyHtml
      })
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>รายงานผลการดำเนินโครงการ - ${esc(ev.projectTitle)} ปีการศึกษา ${esc(ev.fiscalYear)}</title>
  ${htmlHeadLinks}
  <style>${css}</style>
</head>
<body>
  <div class="a4-document">
    ${sheetsHtml}
  </div>
</body>
</html>`;
}

export function printProjectHtmlDocument(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1800);
    }
  }, 450);
}
